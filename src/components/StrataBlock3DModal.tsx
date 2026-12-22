import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Layers,
  RotateCcw,
  Tag,
  X,
} from 'lucide-react';
import { StrataLayer } from '../types/extensometer';
import { saveOrShareFile } from '../utils/fileExport';

export type StrataBoreholeKind = 'magex' | 'vwp' | 'inclinometer';

export interface StrataBlockMarker {
  id: string;
  label: string;
  depth: number;
  kind: 'datum' | 'magnet' | 'vwp_tip' | 'ipi_sensor' | 'socket';
  color?: string;
}

export interface StrataBlockZone {
  id: string;
  fromDepth: number;
  toDepth: number;
  kind: 'sand' | 'bentonite' | 'grout' | 'socket';
  label?: string;
}

export interface StrataBlock3DModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  projectName?: string | null;
  boreholeType: StrataBoreholeKind;
  unit: 'm' | 'ft';
  boreholeDepth: number | null;
  casingBottomDepth?: number | null;
  tocStickup?: number | null;
  groundLevelMaod?: number | null;
  sectionLength?: number | null;
  casingOuterDiameterMm?: number | null;
  boreholeDiameterMm?: number | null;
  socketDepth?: number | null;
  grooveAzimuthADeg?: number | null;
  waterTableDepth?: number | null;
  strata: StrataLayer[];
  markers?: StrataBlockMarker[];
  zones?: StrataBlockZone[];
  onNotify?: (message: string) => void;
}

type CutawayMode = 'wedge' | 'half' | 'ghost' | 'solid';
type CameraPreset = 'iso' | 'front' | 'top';

type LithologyKind =
  | 'topsoil'
  | 'made_ground'
  | 'clay'
  | 'silt'
  | 'sand'
  | 'gravel'
  | 'chalk'
  | 'sandstone'
  | 'mudstone'
  | 'rock'
  | 'peat'
  | 'unlogged'
  | 'generic';

interface NormalizedLayer {
  id: string;
  fromDepth: number;
  toDepth: number;
  thickness: number;
  description: string;
  color: string;
  lithology: LithologyKind;
}

interface LabelTarget {
  id: string;
  label: string;
  sublabel: string;
  worldPos: THREE.Vector3;
  baseWorldPos: THREE.Vector3;
  layerIdx: number | null;
  color: string;
  side: 'left' | 'right';
}

interface ProjectedLabel {
  id: string;
  label: string;
  sublabel: string;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  color: string;
  side: 'left' | 'right';
  visible: boolean;
}

const _projVec = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetCtrlTarget = new THREE.Vector3();
const EMPTY_MARKERS: StrataBlockMarker[] = [];
const EMPTY_ZONES: StrataBlockZone[] = [];

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function classifyLithology(description: string): LithologyKind {
  const d = description.toLowerCase();
  if (/topsoil|grass|turf|soil\s*cover|vegetation/.test(d)) return 'topsoil';
  if (/peat|organic|bog/.test(d)) return 'peat';
  if (/made\s*ground|fill|rubble|brick|asphalt|tarmac|concrete|subbase/.test(d))
    return 'made_ground';
  if (/gravel|cobble|boulder|shingle|ballast/.test(d)) return 'gravel';
  if (/chalk|limestone|marl|calcite/.test(d)) return 'chalk';
  if (/sandstone|gritstone/.test(d)) return 'sandstone';
  if (/mudstone|shale|slate|siltstone/.test(d)) return 'mudstone';
  if (/granite|basalt|bedrock|rock|gneiss|schist|quartz/.test(d)) return 'rock';
  if (/sand\b|sandy/.test(d)) return 'sand';
  if (/silt\b|loam/.test(d)) return 'silt';
  if (/clay|till|alluvium|glacio/.test(d)) return 'clay';
  return 'generic';
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function seededRand(seed: number): () => number {
  let s = (seed % 2147483647) || 1;
  return () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const c = new THREE.Color(hex || '#94a3b8');
  return {
    r: Math.round(c.r * 255),
    g: Math.round(c.g * 255),
    b: Math.round(c.b * 255),
  };
}

function shadeHex(hex: string, factor: number): string {
  const { r, g, b } = hexToRgb(hex);
  const cl = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgb(${cl(r)}, ${cl(g)}, ${cl(b)})`;
}

function createStrataSideTextures(
  baseHex: string,
  lithology: LithologyKind,
  seed: number,
  anisotropy: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 256;
  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const ctx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = w;
  bump.height = h;
  const bCtx = bump.getContext('2d')!;

  const rand = seededRand(seed);

  // Clean neutral drafting-block texture for unlogged ground (zero fake soil/rock motifs)
  if (lithology === 'unlogged') {
    const uGrad = ctx.createLinearGradient(0, 0, 0, h);
    uGrad.addColorStop(0, '#dde4ec');
    uGrad.addColorStop(0.5, '#d2dbe5');
    uGrad.addColorStop(1, '#c5d0dc');
    ctx.fillStyle = uGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle horizontal engineering depth-grid ticks
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.14)';
    ctx.lineWidth = 1;
    for (let y = 32; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    // Very faint 45-degree technical hatching to clearly denote unlogged interval
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.08)';
    ctx.lineWidth = 1;
    for (let x = -h; x < w + h; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + h, h);
      ctx.stroke();
    }

    bCtx.fillStyle = 'rgb(128,128,128)';
    bCtx.fillRect(0, 0, w, h);

    const map = new THREE.CanvasTexture(albedo);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.ClampToEdgeWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = anisotropy;

    const bumpMap = new THREE.CanvasTexture(bump);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.ClampToEdgeWrapping;
    bumpMap.anisotropy = anisotropy;

    return { map, bumpMap };
  }

  // Base fill with subtle vertical sedimentary gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, shadeHex(baseHex, 1.07));
  grad.addColorStop(0.5, shadeHex(baseHex, 0.98));
  grad.addColorStop(1, shadeHex(baseHex, 0.84));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, w, h);

  // Subtle sedimentary bedding bands across every layer
  const bandCount =
    lithology === 'mudstone' || lithology === 'clay'
      ? 26
      : lithology === 'sandstone' || lithology === 'chalk'
      ? 18
      : 14;
  for (let i = 0; i < bandCount; i++) {
    const by = (i / bandCount) * h + (rand() - 0.5) * 10;
    const bh = 2 + rand() * (lithology === 'mudstone' ? 5 : 14);
    const bright = rand() > 0.45 ? 1.12 : 0.86;
    ctx.fillStyle = shadeHex(baseHex, bright);
    ctx.globalAlpha = 0.22 + rand() * 0.24;
    ctx.beginPath();
    ctx.moveTo(0, by);
    const amp = lithology === 'rock' ? 6 : lithology === 'mudstone' ? 3 : 4;
    for (let x = 0; x <= w; x += 32) {
      const wave = Math.sin((x / w) * Math.PI * 4 + i * 1.1) * amp;
      ctx.lineTo(x, by + wave);
    }
    ctx.lineTo(w, by + bh);
    for (let x = w; x >= 0; x -= 32) {
      const wave = Math.sin((x / w) * Math.PI * 4 + i * 1.1) * amp;
      ctx.lineTo(x, by + bh + wave);
    }
    ctx.closePath();
    ctx.fill();

    const bv = Math.round(90 + rand() * 80);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.globalAlpha = 0.35;
    bCtx.fillRect(0, by, w, bh);
  }

  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;

  // Lithology-specific geological detail
  if (lithology === 'gravel' || lithology === 'made_ground') {
    const count = lithology === 'gravel' ? 220 : 120;
    for (let i = 0; i < count; i++) {
      const cx = rand() * w;
      const cy = rand() * h;
      const rx = 3 + rand() * (lithology === 'gravel' ? 9 : 13);
      const ry = 2 + rand() * (lithology === 'gravel' ? 6 : 8);
      const ang = rand() * Math.PI;
      const shade =
        lithology === 'made_ground' && rand() > 0.72
          ? '#a15a43' // brick fragment
          : shadeHex(baseHex, 0.65 + rand() * 0.62);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.fillStyle = shade;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,20,20,0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      bCtx.save();
      bCtx.translate(cx, cy);
      bCtx.rotate(ang);
      bCtx.fillStyle = `rgb(${Math.round(170 + rand() * 75)},${Math.round(
        170 + rand() * 75
      )},${Math.round(170 + rand() * 75)})`;
      bCtx.beginPath();
      bCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      bCtx.fill();
      bCtx.restore();
    }
  } else if (lithology === 'sand' || lithology === 'sandstone' || lithology === 'silt') {
    const grains = lithology === 'sand' ? 2400 : 1500;
    for (let i = 0; i < grains; i++) {
      const gx = rand() * w;
      const gy = rand() * h;
      const gs = 1 + rand() * (lithology === 'silt' ? 1.5 : 2.3);
      ctx.fillStyle = shadeHex(baseHex, 0.72 + rand() * 0.52);
      ctx.globalAlpha = 0.48;
      ctx.fillRect(gx, gy, gs, gs);
      const bv = Math.round(90 + rand() * 90);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.globalAlpha = 0.45;
      bCtx.fillRect(gx, gy, gs, gs);
    }
  } else if (lithology === 'chalk' || lithology === 'rock' || lithology === 'mudstone') {
    // Fracture / joint fissures
    const cracks = lithology === 'rock' ? 36 : lithology === 'mudstone' ? 42 : 22;
    for (let i = 0; i < cracks; i++) {
      let x = rand() * w;
      let y = rand() * h;
      ctx.strokeStyle = 'rgba(20,24,28,0.34)';
      ctx.lineWidth = lithology === 'rock' ? 1.6 : 1;
      bCtx.strokeStyle = 'rgb(40,40,40)';
      bCtx.lineWidth = 2;
      ctx.beginPath();
      bCtx.beginPath();
      ctx.moveTo(x, y);
      bCtx.moveTo(x, y);
      const segs = 3 + Math.floor(rand() * 4);
      for (let s = 0; s < segs; s++) {
        x += (rand() - 0.5) * (lithology === 'mudstone' ? 54 : 28);
        y += (rand() - 0.15) * (lithology === 'mudstone' ? 8 : 30);
        ctx.lineTo(x, y);
        bCtx.lineTo(x, y);
      }
      ctx.stroke();
      bCtx.stroke();
    }
    // Mineral speckles
    for (let i = 0; i < 650; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = 1 + rand() * 2.5;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.16)';
      ctx.fillRect(x, y, r, r);
    }
  } else if (lithology === 'topsoil' || lithology === 'peat') {
    // Roots & fibrous organic streaks
    for (let i = 0; i < 110; i++) {
      const x = rand() * w;
      const y = rand() * (lithology === 'topsoil' ? h * 0.65 : h);
      ctx.strokeStyle =
        lithology === 'topsoil'
          ? `rgba(218, 200, 160, ${0.18 + rand() * 0.25})`
          : `rgba(38, 24, 14, ${0.3 + rand() * 0.35})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(
        x + (rand() - 0.5) * 18,
        y + 14 + rand() * 24,
        x + (rand() - 0.5) * 28,
        y + 28 + rand() * 44
      );
      ctx.stroke();
    }
  } else {
    // Fine clay mottling & vertical desiccation streaks
    for (let i = 0; i < 420; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const rx = 2 + rand() * 8;
      const ry = 1 + rand() * 3;
      ctx.fillStyle = shadeHex(baseHex, 0.8 + rand() * 0.35);
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Crisp bedding seam darken at top & bottom borders
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.fillRect(0, 0, w, 3);
  ctx.fillRect(0, h - 4, w, 4);

  const map = new THREE.CanvasTexture(albedo);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = anisotropy;

  return { map, bumpMap };
}

function createGrassTopTextures(
  anisotropy: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bCtx = bc.getContext('2d')!;

  ctx.fillStyle = '#6c913b';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(118,118,118)';
  bCtx.fillRect(0, 0, size, size);

  const rand = seededRand(90210);
  // Broad organic turf patches (inspired by reference grass block)
  for (let i = 0; i < 140; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 18 + rand() * 54;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    const tone =
      rand() > 0.55
        ? 'rgba(132, 166, 67, 0.36)'
        : rand() > 0.35
        ? 'rgba(84, 118, 42, 0.34)'
        : 'rgba(145, 134, 82, 0.20)';
    g.addColorStop(0, tone);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine grass blades
  for (let i = 0; i < 3800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 6;
    const ang = -Math.PI * 0.5 + (rand() - 0.5) * 1.1;
    ctx.strokeStyle =
      rand() > 0.5
        ? `rgba(155, 189, 82, ${0.42 + rand() * 0.38})`
        : `rgba(65, 96, 30, ${0.42 + rand() * 0.35})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();

    const bv = Math.round(115 + rand() * 115);
    bCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.lineWidth = 1.2;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bCtx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = anisotropy;

  return { map, bumpMap };
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.08,
    size * 0.5,
    size * 0.5,
    size * 0.49
  );
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.30)');
  grad.addColorStop(0.58, 'rgba(15, 23, 42, 0.14)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWaterTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#1d7e9e');
  grad.addColorStop(0.5, '#0e7490');
  grad.addColorStop(1, '#155e75');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const rand = seededRand(4411);
  for (let i = 0; i < 90; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 18 + rand() * 36;
    ctx.strokeStyle = 'rgba(207, 250, 254, 0.25)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + w * 0.5, y - 3 + rand() * 6, x + w, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createSandPackTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e7c97a';
  ctx.fillRect(0, 0, size, size);
  const rand = seededRand(777);
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 1.8;
    ctx.fillStyle = rand() > 0.5 ? '#c69e4a' : '#f7e5ad';
    ctx.fillRect(x, y, r, r);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Generates an organic undulating height offset for bedding planes between strata.
 */
function beddingOffset(x: number, z: number, seed: number, amp = 0.08): number {
  const s = seed * 0.71;
  return (
    (Math.sin(x * 0.92 + s) * Math.cos(z * 0.85 - s * 0.6) * 0.55 +
      Math.sin((x + z) * 1.65 + s * 1.3) * 0.25 +
      Math.cos((x - z) * 2.15 - s) * 0.2) *
    amp
  );
}

/**
 * Builds a single solid rectangular strata box (sub-quadrant) with organic
 * undulating top/bottom bedding planes and subtle side wall rock relief.
 */
function buildStratumBlockGeometry(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  topY: number,
  botY: number,
  topSeed: number,
  botSeed: number,
  topAmp: number,
  botAmp: number,
  isTopSurface: boolean,
  cutHoleRadius: number,
  cutHoleCorner?: 'inner-pp' | 'inner-pm' | 'inner-mp' | 'inner-mm'
): THREE.BufferGeometry {
  const sx = 14;
  const sy = 4;
  const sz = 14;
  const width = Math.max(0.05, x1 - x0);
  const height = Math.max(0.06, topY - botY);
  const depth = Math.max(0.05, z1 - z0);

  const geo = new THREE.BoxGeometry(width, height, depth, sx, sy, sz);
  geo.translate((x0 + x1) * 0.5, (topY + botY) * 0.5, (z0 + z1) * 0.5);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const halfH = height * 0.5;
  const midY = (topY + botY) * 0.5;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const t = Math.max(0, Math.min(1, (y - (midY - halfH)) / height)); // 0=bottom, 1=top
    const topOff = beddingOffset(x, z, topSeed, isTopSurface ? topAmp * 1.15 : topAmp);
    const botOff = beddingOffset(x, z, botSeed, botAmp);
    // Keep top ground surface slightly higher at edges with organic turf bumps
    const extraTop = isTopSurface
      ? Math.sin(x * 2.2) * Math.cos(z * 2.4) * 0.045
      : 0;
    y += botOff * (1 - t) + (topOff + extraTop) * t;

    // Gentle rough geological relief on outer exposed faces only
    const onOuterX = Math.abs(Math.abs(x) - 2.6) < 0.02;
    const onOuterZ = Math.abs(Math.abs(z) - 2.6) < 0.02;
    if (onOuterX || onOuterZ) {
      const n =
        Math.sin(y * 3.8 + topSeed) * 0.025 +
        Math.cos((x + z) * 3.1 + botSeed) * 0.018;
      if (onOuterX) x += Math.sign(x) * n;
      if (onOuterZ) z += Math.sign(z) * n;
    }

    // Carve cylindrical borehole quarter-recess along internal cut edges
    if (cutHoleRadius > 0 && cutHoleCorner) {
      const r = Math.hypot(x, z);
      const insideAngle =
        (cutHoleCorner === 'inner-pp' && x >= -0.001 && z >= -0.001) ||
        (cutHoleCorner === 'inner-pm' && x >= -0.001 && z <= 0.001) ||
        (cutHoleCorner === 'inner-mp' && x <= 0.001 && z >= -0.001) ||
        (cutHoleCorner === 'inner-mm' && x <= 0.001 && z <= 0.001);
      if (insideAngle && r < cutHoleRadius && r > 0.0001) {
        const push = cutHoleRadius / r;
        x *= push;
        z *= push;
      }
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

function disposeObject3D(root: THREE.Object3D): void {
  const disposedMats = new Set<THREE.Material>();
  const disposedTex = new Set<THREE.Texture>();
  root.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh ||
      obj instanceof THREE.Line ||
      obj instanceof THREE.LineSegments ||
      obj instanceof THREE.Points
    ) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m || disposedMats.has(m)) continue;
        disposedMats.add(m);
        for (const key of ['map', 'bumpMap', 'roughnessMap', 'normalMap'] as const) {
          const val = (m as unknown as Record<string, unknown>)[key];
          if (val instanceof THREE.Texture && !disposedTex.has(val)) {
            disposedTex.add(val);
            val.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

function round1(val: number): string {
  return Number.isFinite(val) ? val.toFixed(1) : '—';
}

export function StrataBlock3DModal({
  open,
  onClose,
  title,
  projectName,
  boreholeType,
  unit,
  boreholeDepth,
  casingBottomDepth,
  tocStickup,
  groundLevelMaod,
  sectionLength,
  casingOuterDiameterMm,
  boreholeDiameterMm,
  socketDepth,
  grooveAzimuthADeg,
  waterTableDepth,
  strata,
  markers = EMPTY_MARKERS,
  zones = EMPTY_ZONES,
  onNotify,
}: StrataBlock3DModalProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [cutawayMode, setCutawayMode] = useState<CutawayMode>('wedge');
  const [explodeFactor, setExplodeFactor] = useState<number>(0);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showCasing, setShowCasing] = useState<boolean>(true);
  const [showGrout, setShowGrout] = useState<boolean>(true);
  const [controlsOpen, setControlsOpen] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [projectedLabels, setProjectedLabels] = useState<ProjectedLabel[]>([]);
  const [webglError, setWebglError] = useState<string | null>(null);

  const sceneApiRef = useRef<{
    setCameraPreset: (preset: CameraPreset) => void;
    capturePng: () => string | null;
    requestRender: () => void;
    updateVisuals: (opts: {
      cutawayMode: CutawayMode;
      explodeFactor: number;
      showCasing: boolean;
      showGrout: boolean;
      showLabels: boolean;
    }) => void;
  } | null>(null);

  const normalized = useMemo(() => {
    const validStrata = [...strata]
      .filter(
        (s) =>
          Number.isFinite(s.fromDepth) &&
          Number.isFinite(s.toDepth) &&
          s.toDepth > s.fromDepth
      )
      .sort((a, b) => a.fromDepth - b.fromDepth);

    const maxDepth = Math.max(
      boreholeDepth ?? 0,
      casingBottomDepth ?? 0,
      ...validStrata.map((s) => s.toDepth),
      ...markers.map((m) => m.depth),
      ...zones.map((z) => z.toDepth),
      10
    );

    const layers: NormalizedLayer[] = [];
    if (validStrata.length === 0) {
      // No strata entered: show a single clean neutral unlogged block rather than inventing geological layers
      layers.push({
        id: 'unlogged-full',
        fromDepth: 0,
        toDepth: maxDepth,
        thickness: maxDepth,
        description: 'No Strata Logged',
        color: '#cbd5e1',
        lithology: 'unlogged',
      });
    } else {
      let cursor = 0;
      for (const s of validStrata) {
        if (s.fromDepth > cursor + 0.05) {
          layers.push({
            id: `gap-${cursor.toFixed(2)}`,
            fromDepth: cursor,
            toDepth: s.fromDepth,
            thickness: s.fromDepth - cursor,
            description: 'Unlogged Ground',
            color: '#cbd5e1',
            lithology: 'unlogged',
          });
        }
        const from = Math.max(cursor, s.fromDepth);
        if (s.toDepth > from + 0.01) {
          layers.push({
            id: s.id,
            fromDepth: from,
            toDepth: s.toDepth,
            thickness: s.toDepth - from,
            description: s.description?.trim() || 'Stratum',
            color: s.color || '#94a3b8',
            lithology: classifyLithology(s.description || ''),
          });
          cursor = s.toDepth;
        }
      }
      if (cursor < maxDepth - 0.05) {
        layers.push({
          id: 'gap-bottom',
          fromDepth: cursor,
          toDepth: maxDepth,
          thickness: maxDepth - cursor,
          description: 'Unlogged Ground',
          color: '#cbd5e1',
          lithology: 'unlogged',
        });
      }
    }

    return {
      layers,
      maxDepth,
      casingBottom: Math.min(maxDepth, casingBottomDepth ?? maxDepth),
      stickup: Math.max(0.2, Math.min(2.2, tocStickup ?? 0.6)),
      hasLoggedStrata: validStrata.length > 0,
      loggedLayerCount: validStrata.length,
    };
  }, [strata, boreholeDepth, casingBottomDepth, tocStickup, markers, zones]);

  // Keep latest UI options inside refs for smooth animation callbacks
  const uiStateRef = useRef({
    cutawayMode,
    explodeFactor,
    showCasing,
    showGrout,
    showLabels,
  });
  useEffect(() => {
    uiStateRef.current = {
      cutawayMode,
      explodeFactor,
      showCasing,
      showGrout,
      showLabels,
    };
    sceneApiRef.current?.updateVisuals(uiStateRef.current);
  }, [cutawayMode, explodeFactor, showCasing, showGrout, showLabels]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const container = mountRef.current;
    if (!container) return;

    setWebglError(null);
    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(320, container.clientWidth || 800);
    const height = Math.max(280, container.clientHeight || 520);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL 3D view is unavailable on this device.');
      return;
    }

    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy() || 1);

    // Scene & Studio backdrop matching the reference image
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef2f6');
    scene.fog = new THREE.Fog('#eef2f6', 24, 52);

    // Image-based lighting via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();

    // Camera
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 120);
    const blockHalf = 2.6;
    const blockTotalH = 4.6;
    const topY = blockTotalH * 0.5;
    const botY = -blockTotalH * 0.5;
    const depthToY = (d: number) =>
      topY - (Math.max(0, Math.min(normalized.maxDepth, d)) / normalized.maxDepth) * blockTotalH;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 4.2;
    controls.maxDistance = 24;
    controls.maxPolarAngle = Math.PI * 0.58;
    controls.target.set(0, -0.1, 0);

    const setPresetImmediate = (preset: CameraPreset) => {
      if (preset === 'iso') {
        _targetCamPos.set(8.6, 5.4, 8.8);
        _targetCtrlTarget.set(0, 0.05, 0);
      } else if (preset === 'front') {
        _targetCamPos.set(0.2, 0.9, 11.4);
        _targetCtrlTarget.set(0, 0.0, 0);
      } else {
        _targetCamPos.set(0.01, 11.8, 0.2);
        _targetCtrlTarget.set(0, 0.1, 0);
      }
    };
    setPresetImmediate('iso');
    camera.position.copy(_targetCamPos);
    controls.target.copy(_targetCtrlTarget);
    controls.update();

    // Lighting — soft studio daylight
    const hemi = new THREE.HemisphereLight('#f8fafc', '#94a3b8', 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff8eb', 2.0);
    keyLight.position.set(9, 14, 10);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 36;
      const d = 6.5;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.03;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#cbd5e1', 0.65);
    rimLight.position.set(-10, 6, -8);
    scene.add(rimLight);

    // Contact shadow plane under the floating block
    const contactTex = createContactShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(10.8, 10.8),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.9,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = botY - 0.55;
    scene.add(shadowPlane);

    // Subtle ground shadow receiver on GPU
    if (!isSoftwareGl) {
      const floorCatcher = new THREE.Mesh(
        new THREE.PlaneGeometry(36, 36),
        new THREE.ShadowMaterial({ opacity: 0.14 })
      );
      floorCatcher.rotation.x = -Math.PI / 2;
      floorCatcher.position.y = botY - 0.54;
      floorCatcher.receiveShadow = true;
      scene.add(floorCatcher);
    }

    // Shared procedural textures
    const grassTex = createGrassTopTextures(maxAniso);
    const sandTex = createSandPackTexture(maxAniso);
    const waterTex = createWaterTexture(maxAniso);

    // Build Geological Strata Layers split into quadrants so Wedge/Half/Ghost/Solid toggle seamlessly!
    // Quadrant layout looking from +X,+Z:
    //   qMM (-X, -Z) back-left  -> ALWAYS visible
    //   qPM (+X, -Z) back-right -> hidden in 'half'
    //   qMP (-X, +Z) front-left -> hidden in 'half'
    //   qPP (+X, +Z) front-right -> hidden in 'wedge' and 'half'
    const bhHoleRadius = 0.34;
    const strataGroup = new THREE.Group();
    scene.add(strataGroup);

    const layerGroups: THREE.Group[] = [];
    const layerMaterials: THREE.MeshStandardMaterial[] = [];
    const sideMaterialsPerLayer: THREE.MeshStandardMaterial[][] = [];
    const qPPObjects: THREE.Object3D[] = [];
    const qPMObjects: THREE.Object3D[] = [];
    const qMPObjects: THREE.Object3D[] = [];

    const totalLayers = normalized.layers.length;
    const labelTargets: LabelTarget[] = [];

    normalized.layers.forEach((layer, idx) => {
      const group = new THREE.Group();
      const lTopY = depthToY(layer.fromDepth);
      const lBotY = depthToY(layer.toDepth);
      const isTop = idx === 0;
      const isUnlogged = layer.lithology === 'unlogged';
      const topSeed = hashSeed(`seam-${idx}-${layer.fromDepth}`);
      const botSeed = hashSeed(`seam-${idx + 1}-${layer.toDepth}`);
      const topAmp = isTop && isUnlogged ? 0 : isTop ? 0.05 : 0.065;
      const botAmp =
        idx === totalLayers - 1 && isUnlogged ? 0 : idx === totalLayers - 1 ? 0.02 : 0.065;

      const sideTex = createStrataSideTextures(
        layer.color,
        layer.lithology,
        hashSeed(layer.id + layer.description),
        maxAniso
      );
      const sideMat = new THREE.MeshStandardMaterial({
        map: sideTex.map,
        bumpMap: sideTex.bumpMap,
        bumpScale: isUnlogged
          ? 0.005
          : layer.lithology === 'rock' || layer.lithology === 'gravel'
          ? 0.055
          : layer.lithology === 'clay'
          ? 0.02
          : 0.035,
        roughness: isUnlogged
          ? 0.92
          : layer.lithology === 'clay'
          ? 0.78
          : layer.lithology === 'chalk'
          ? 0.92
          : layer.lithology === 'rock'
          ? 0.84
          : 0.88,
        metalness: 0.02,
      });

      const topMat =
        isTop && !isUnlogged
          ? new THREE.MeshStandardMaterial({
              map: grassTex.map,
              bumpMap: grassTex.bumpMap,
              bumpScale: 0.055,
              roughness: 0.94,
              metalness: 0.0,
            })
          : isTop && isUnlogged
          ? new THREE.MeshStandardMaterial({
              color: new THREE.Color('#dce3ec'),
              roughness: 0.92,
              metalness: 0.0,
            })
          : new THREE.MeshStandardMaterial({
              color: new THREE.Color(layer.color).multiplyScalar(1.04),
              bumpMap: sideTex.bumpMap,
              bumpScale: isUnlogged ? 0.005 : 0.025,
              roughness: 0.9,
              metalness: 0.0,
            });

      const botMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(layer.color).multiplyScalar(isUnlogged ? 0.9 : 0.84),
        roughness: 0.92,
        metalness: 0.0,
      });

      // BoxGeometry material order: +x, -x, +y, -y, +z, -z
      const faceMats = [sideMat, sideMat, topMat, botMat, sideMat, sideMat];
      layerMaterials.push(sideMat, topMat, botMat);
      sideMaterialsPerLayer.push(faceMats);

      const addQuad = (
        x0: number,
        x1: number,
        z0: number,
        z1: number,
        corner: 'inner-pp' | 'inner-pm' | 'inner-mp' | 'inner-mm',
        bucket?: THREE.Object3D[]
      ) => {
        const geo = buildStratumBlockGeometry(
          x0,
          x1,
          z0,
          z1,
          lTopY,
          lBotY,
          topSeed,
          botSeed,
          topAmp,
          botAmp,
          isTop,
          bhHoleRadius,
          corner
        );
        const mesh = new THREE.Mesh(geo, faceMats);
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = !isSoftwareGl;
        group.add(mesh);
        if (bucket) bucket.push(mesh);
      };

      // Back-left (always kept)
      addQuad(-blockHalf, 0, -blockHalf, 0, 'inner-pp');
      // Back-right
      addQuad(0, blockHalf, -blockHalf, 0, 'inner-mp', qPMObjects);
      // Front-left
      addQuad(-blockHalf, 0, 0, blockHalf, 'inner-pm', qMPObjects);
      // Front-right (removed in wedge cutaway to expose borehole casing!)
      addQuad(0, blockHalf, 0, blockHalf, 'inner-mm', qPPObjects);

      // Subtle dark bedding seam border lines on cutaway faces
      const midY = (lTopY + lBotY) * 0.5;
      labelTargets.push({
        id: `strata-${layer.id}`,
        label: layer.description,
        sublabel: `${round1(layer.fromDepth)}–${round1(layer.toDepth)} ${unit}`,
        worldPos: new THREE.Vector3(-blockHalf - 0.15, midY, blockHalf * 0.15),
        baseWorldPos: new THREE.Vector3(-blockHalf - 0.15, midY, blockHalf * 0.15),
        layerIdx: idx,
        color: layer.color,
        side: 'left',
      });

      strataGroup.add(group);
      layerGroups.push(group);
    });

    // Optional translucent groundwater table plane (if configured)
    if (
      typeof waterTableDepth === 'number' &&
      Number.isFinite(waterTableDepth) &&
      waterTableDepth >= 0 &&
      waterTableDepth <= normalized.maxDepth
    ) {
      const wtY = depthToY(waterTableDepth);
      const wtMat = new THREE.MeshPhysicalMaterial({
        map: waterTex,
        color: '#38bdf8',
        transparent: true,
        opacity: 0.42,
        roughness: 0.12,
        metalness: 0.05,
        depthWrite: false,
      });
      const wtMesh = new THREE.Mesh(
        new THREE.BoxGeometry(blockHalf * 2 + 0.06, 0.06, blockHalf * 2 + 0.06),
        wtMat
      );
      wtMesh.position.set(0, wtY, 0);
      scene.add(wtMesh);

      labelTargets.push({
        id: 'water-table',
        label: 'Groundwater Table',
        sublabel: `${round1(waterTableDepth)} ${unit} BGL`,
        worldPos: new THREE.Vector3(blockHalf + 0.16, wtY, -blockHalf * 0.2),
        baseWorldPos: new THREE.Vector3(blockHalf + 0.16, wtY, -blockHalf * 0.2),
        layerIdx: null,
        color: '#0284c7',
        side: 'right',
      });
    }

    // Small surface turf collar / concrete pad around borehole headworks
    const padY = topY + 0.03;
    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.85,
      metalness: 0.04,
    });
    const padMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.74, 0.12, 32),
      concreteMat
    );
    padMesh.position.set(0, padY + 0.03, 0);
    padMesh.castShadow = !isSoftwareGl;
    padMesh.receiveShadow = !isSoftwareGl;
    scene.add(padMesh);

    // Build Grout / Filter Pack / Bentonite Annulus Group
    const groutGroup = new THREE.Group();
    scene.add(groutGroup);

    const bhRadiusWorld = Math.max(
      0.24,
      Math.min(0.32, ((boreholeDiameterMm ?? 150) / 150) * 0.29)
    );
    const casingBottomY = depthToY(normalized.casingBottom);
    const casingRadiusWorld = Math.max(
      0.11,
      Math.min(
        bhRadiusWorld * 0.64,
        ((casingOuterDiameterMm ?? (boreholeType === 'inclinometer' ? 70 : 48)) / 70) * 0.15
      )
    );

    const groutMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      roughness: 0.88,
      metalness: 0.04,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });

    // Cutaway grout cylinder (270 deg shell so casing inside stays crystal clear!)
    const groutHeight = Math.max(0.2, topY - depthToY(normalized.maxDepth));
    const groutArc = new THREE.Mesh(
      new THREE.CylinderGeometry(
        bhRadiusWorld,
        bhRadiusWorld,
        groutHeight,
        32,
        1,
        false,
        Math.PI * 0.5,
        Math.PI * 1.5
      ),
      groutMat
    );
    groutArc.position.y = (topY + depthToY(normalized.maxDepth)) * 0.5;
    groutGroup.add(groutArc);

    // Dedicated filter zones (VWP sand filter / bentonite pellets / rock socket)
    zones.forEach((zone) => {
      const zTop = depthToY(Math.max(0, zone.fromDepth));
      const zBot = depthToY(Math.min(normalized.maxDepth, zone.toDepth));
      const zH = Math.max(0.08, zTop - zBot);
      let zMat: THREE.MeshStandardMaterial;
      if (zone.kind === 'sand') {
        zMat = new THREE.MeshStandardMaterial({
          map: sandTex,
          roughness: 0.96,
          metalness: 0,
          transparent: true,
          opacity: 0.88,
        });
      } else if (zone.kind === 'bentonite') {
        zMat = new THREE.MeshStandardMaterial({
          color: '#6b705c',
          roughness: 0.9,
          metalness: 0.04,
          transparent: true,
          opacity: 0.86,
        });
      } else if (zone.kind === 'socket') {
        zMat = new THREE.MeshStandardMaterial({
          color: '#475569',
          roughness: 0.85,
          metalness: 0.06,
          transparent: true,
          opacity: 0.78,
        });
      } else {
        zMat = groutMat;
      }

      const zMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(
          bhRadiusWorld + 0.015,
          bhRadiusWorld + 0.015,
          zH,
          28,
          1,
          false,
          Math.PI * 0.5,
          Math.PI * 1.5
        ),
        zMat
      );
      zMesh.position.y = (zTop + zBot) * 0.5;
      groutGroup.add(zMesh);
    });

    // Optional base fixity socket highlight for inclinometer
    if (
      boreholeType === 'inclinometer' &&
      typeof socketDepth === 'number' &&
      socketDepth > 0
    ) {
      const sockTop = depthToY(Math.max(0, normalized.casingBottom - socketDepth));
      const sockBot = casingBottomY;
      const sockH = Math.max(0.12, sockTop - sockBot);
      const sockMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(
          bhRadiusWorld + 0.02,
          bhRadiusWorld + 0.02,
          sockH,
          28,
          1,
          false,
          Math.PI * 0.5,
          Math.PI * 1.5
        ),
        new THREE.MeshStandardMaterial({
          color: '#334155',
          roughness: 0.8,
          transparent: true,
          opacity: 0.75,
        })
      );
      sockMesh.position.y = (sockTop + sockBot) * 0.5;
      groutGroup.add(sockMesh);
    }

    // Build Composite Multi-Part Casing & Sensors Group
    const casingGroup = new THREE.Group();
    scene.add(casingGroup);

    const stickupWorld = Math.max(0.42, Math.min(0.95, normalized.stickup * 0.65));
    const casingTopY = topY + stickupWorld;
    const casingLen = Math.max(0.4, casingTopY - casingBottomY);

    const casingColor =
      boreholeType === 'inclinometer'
        ? '#0284c7' // signature sky-blue ABS inclinometer pipe
        : boreholeType === 'magex'
        ? '#f59e0b' // high-vis amber/yellow telescopic access pipe
        : '#64748b'; // slate conduit / multi-core bundle for VWP

    const pipeMat = new THREE.MeshStandardMaterial({
      color: casingColor,
      roughness: boreholeType === 'vwp' ? 0.58 : 0.34,
      metalness: boreholeType === 'vwp' ? 0.35 : 0.14,
    });

    const steelMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.32,
      metalness: 0.82,
    });

    const brassMat = new THREE.MeshStandardMaterial({
      color: '#d97706',
      roughness: 0.28,
      metalness: 0.85,
    });

    // Main vertical casing pipe (VWP uses slender cable bundle / centralizer pipe)
    const pipeR = boreholeType === 'vwp' ? casingRadiusWorld * 0.55 : casingRadiusWorld;
    const pipeMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(pipeR, pipeR, casingLen, 28),
      pipeMat
    );
    pipeMesh.position.y = (casingTopY + casingBottomY) * 0.5;
    pipeMesh.castShadow = !isSoftwareGl;
    casingGroup.add(pipeMesh);

    // Pipe coupling joints every sectionLength
    const secLen = Math.max(1, sectionLength ?? 3);
    if (boreholeType !== 'vwp') {
      const couplingMat = new THREE.MeshStandardMaterial({
        color: boreholeType === 'inclinometer' ? '#0369a1' : '#b45309',
        roughness: 0.38,
        metalness: 0.22,
      });
      for (let d = secLen; d < normalized.casingBottom - 0.3; d += secLen) {
        const cy = depthToY(d);
        const coupling = new THREE.Mesh(
          new THREE.CylinderGeometry(pipeR * 1.18, pipeR * 1.18, 0.1, 24),
          couplingMat
        );
        coupling.position.y = cy;
        casingGroup.add(coupling);
      }
    }

    // Inclinometer orthogonal groove ribs & A+ compass azimuth arrow on top collar
    if (boreholeType === 'inclinometer') {
      const grooveMat = new THREE.MeshStandardMaterial({
        color: '#0f172a',
        roughness: 0.5,
        metalness: 0.4,
      });
      const azRad = ((grooveAzimuthADeg ?? 0) * Math.PI) / 180;
      for (let g = 0; g < 4; g++) {
        const ang = azRad + (g * Math.PI) / 2;
        const rib = new THREE.Mesh(
          new THREE.BoxGeometry(0.025, casingLen + 0.01, 0.04),
          grooveMat
        );
        rib.position.set(
          Math.sin(ang) * (pipeR + 0.008),
          (casingTopY + casingBottomY) * 0.5,
          Math.cos(ang) * (pipeR + 0.008)
        );
        rib.rotation.y = ang;
        casingGroup.add(rib);
      }

      // Red A+ orientation arrow on top of casing
      const arrowMat = new THREE.MeshStandardMaterial({
        color: '#dc2626',
        roughness: 0.4,
        metalness: 0.2,
      });
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 12), arrowMat);
      arrow.position.set(
        Math.sin(azRad) * (pipeR + 0.2),
        casingTopY + 0.09,
        Math.cos(azRad) * (pipeR + 0.2)
      );
      arrow.rotation.x = Math.PI / 2;
      arrow.rotation.z = -azRad;
      casingGroup.add(arrow);
    }

    // Bottom end cap / grout plug shoe
    const shoe = new THREE.Mesh(
      new THREE.CylinderGeometry(pipeR * 1.15, pipeR * 0.65, 0.14, 24),
      steelMat
    );
    shoe.position.y = casingBottomY - 0.06;
    casingGroup.add(shoe);

    // Protective Headworks Standpipe / Collar & Bolted Cap
    const collarMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(pipeR * 1.48, pipeR * 1.56, 0.18, 28),
      steelMat
    );
    collarMesh.position.y = casingTopY - 0.05;
    collarMesh.castShadow = !isSoftwareGl;
    casingGroup.add(collarMesh);

    const capMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(pipeR * 1.62, pipeR * 1.62, 0.07, 28),
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.35,
        metalness: 0.78,
      })
    );
    capMesh.position.y = casingTopY + 0.07;
    casingGroup.add(capMesh);

    // Instrument markers (MagEx spider magnets/datum, VWP sensor tips, IPI tilt sensors)
    markers.forEach((m) => {
      const my = depthToY(m.depth);
      if (m.kind === 'magnet' || m.kind === 'datum') {
        const ringColor = m.kind === 'datum' ? '#16a34a' : '#ef4444';
        const ringMat = new THREE.MeshStandardMaterial({
          color: m.color || ringColor,
          roughness: 0.28,
          metalness: 0.68,
        });
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(pipeR + 0.055, 0.032, 12, 24),
          ringMat
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = my;
        casingGroup.add(ring);

        // Spider legs (3 angled spring prongs)
        if (m.kind === 'magnet') {
          for (let leg = 0; leg < 3; leg++) {
            const ang = (leg * Math.PI * 2) / 3 + 0.4;
            const prong = new THREE.Mesh(
              new THREE.BoxGeometry(0.02, 0.22, 0.015),
              steelMat
            );
            prong.position.set(
              Math.sin(ang) * (pipeR + 0.12),
              my - 0.07,
              Math.cos(ang) * (pipeR + 0.12)
            );
            prong.rotation.y = ang;
            prong.rotation.z = -0.35;
            casingGroup.add(prong);
          }
        }
      } else if (m.kind === 'vwp_tip') {
        const tip = new THREE.Mesh(
          new THREE.CylinderGeometry(0.065, 0.065, 0.24, 18),
          brassMat
        );
        tip.position.set(0.09, my, 0.09);
        casingGroup.add(tip);
        const capTip = new THREE.Mesh(
          new THREE.CylinderGeometry(0.04, 0.06, 0.08, 16),
          steelMat
        );
        capTip.position.set(0.09, my - 0.15, 0.09);
        casingGroup.add(capTip);

        // Cable running from tip up to top collar
        const cableH = Math.max(0.1, casingTopY - (my + 0.12));
        const cable = new THREE.Mesh(
          new THREE.CylinderGeometry(0.016, 0.016, cableH, 8),
          new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.65 })
        );
        cable.position.set(0.09, my + 0.12 + cableH * 0.5, 0.09);
        casingGroup.add(cable);
      } else if (m.kind === 'ipi_sensor') {
        const sensor = new THREE.Mesh(
          new THREE.CylinderGeometry(pipeR * 0.62, pipeR * 0.62, 0.22, 16),
          new THREE.MeshStandardMaterial({
            color: '#22c55e',
            roughness: 0.3,
            metalness: 0.6,
          })
        );
        sensor.position.set(0, my, pipeR + 0.04);
        casingGroup.add(sensor);
      }
    });

    // Elevation & casing reference callouts on the right side
    labelTargets.push({
      id: 'ref-toc',
      label: 'TOC Headworks',
      sublabel: `+${round1(tocStickup ?? 0.6)} ${unit} stick-up`,
      worldPos: new THREE.Vector3(0.32, casingTopY + 0.06, 0.25),
      baseWorldPos: new THREE.Vector3(0.32, casingTopY + 0.06, 0.25),
      layerIdx: null,
      color: '#0f172a',
      side: 'right',
    });

    labelTargets.push({
      id: 'ref-gl',
      label: 'Ground Level',
      sublabel:
        typeof groundLevelMaod === 'number' && Number.isFinite(groundLevelMaod)
          ? `${groundLevelMaod.toFixed(2)} ${unit}AOD`
          : `0.0 ${unit} BGL`,
      worldPos: new THREE.Vector3(blockHalf + 0.12, topY + 0.02, 0.15),
      baseWorldPos: new THREE.Vector3(blockHalf + 0.12, topY + 0.02, 0.15),
      layerIdx: 0,
      color: normalized.hasLoggedStrata ? '#4d7c0f' : '#475569',
      side: 'right',
    });

    labelTargets.push({
      id: 'ref-bot',
      label: 'Casing Base',
      sublabel: `${round1(normalized.casingBottom)} ${unit} BGL`,
      worldPos: new THREE.Vector3(0.3, casingBottomY, 0.25),
      baseWorldPos: new THREE.Vector3(0.3, casingBottomY, 0.25),
      layerIdx: totalLayers - 1,
      color: '#0369a1',
      side: 'right',
    });

    // Smooth visual state interpolation
    let currentExplode = 0;
    let rafId: number | null = null;
    let needsRender = true;
    let animatingCamera = false;
    let disposed = false;

    const applyVisualModes = (opts: typeof uiStateRef.current) => {
      const showPP = opts.cutawayMode === 'ghost' || opts.cutawayMode === 'solid';
      const showPM = opts.cutawayMode !== 'half';
      const showMP = opts.cutawayMode !== 'half';
      qPPObjects.forEach((o) => (o.visible = showPP));
      qPMObjects.forEach((o) => (o.visible = showPM));
      qMPObjects.forEach((o) => (o.visible = showMP));

      const isGhost = opts.cutawayMode === 'ghost';
      layerMaterials.forEach((m) => {
        m.transparent = isGhost;
        m.opacity = isGhost ? 0.3 : 1.0;
        m.depthWrite = !isGhost;
        m.needsUpdate = true;
      });

      casingGroup.visible = opts.showCasing;
      groutGroup.visible = opts.showGrout;
    };

    const projectLabelsNow = () => {
      if (!uiStateRef.current.showLabels) {
        setProjectedLabels([]);
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      const w = rect.width || width;
      const h = rect.height || height;
      const raw: ProjectedLabel[] = [];

      for (const lt of labelTargets) {
        _projVec.copy(lt.worldPos).project(camera);
        const visible = _projVec.z >= -1 && _projVec.z <= 1;
        const px = (_projVec.x * 0.5 + 0.5) * w;
        const py = (-_projVec.y * 0.5 + 0.5) * h;
        raw.push({
          id: lt.id,
          label: lt.label,
          sublabel: lt.sublabel,
          anchorX: px,
          anchorY: py,
          x: lt.side === 'left' ? Math.max(14, Math.min(px - 18, w * 0.28)) : Math.min(w - 14, Math.max(px + 18, w * 0.72)),
          y: Math.max(24, Math.min(h - 92, py)),
          color: lt.color,
          side: lt.side,
          visible,
        });
      }

      // Simple vertical de-overlap per side so labels never collide
      const spreadSide = (side: 'left' | 'right') => {
        const items = raw
          .filter((r) => r.side === side && r.visible)
          .sort((a, b) => a.y - b.y);
        const minGap = 38;
        for (let i = 1; i < items.length; i++) {
          if (items[i].y - items[i - 1].y < minGap) {
            items[i].y = items[i - 1].y + minGap;
          }
        }
        // Pull back inside bottom bound
        const maxAllowedY = h - 98;
        if (items.length > 0 && items[items.length - 1].y > maxAllowedY) {
          const shift = items[items.length - 1].y - maxAllowedY;
          for (let i = items.length - 1; i >= 0; i--) {
            items[i].y = Math.max(26, items[i].y - shift);
            if (i < items.length - 1 && items[i + 1].y - items[i].y < minGap) {
              items[i].y = Math.max(26, items[i + 1].y - minGap);
            }
          }
        }
      };
      spreadSide('left');
      spreadSide('right');

      setProjectedLabels(raw);
    };

    const requestRender = () => {
      needsRender = true;
      if (rafId !== null || disposed) return;
      rafId = window.requestAnimationFrame(tick);
    };

    const tick = () => {
      rafId = null;
      if (disposed) return;

      let keepGoing = false;
      const targetEx = uiStateRef.current.explodeFactor;
      if (Math.abs(currentExplode - targetEx) > 0.002) {
        currentExplode = isSoftwareGl
          ? targetEx
          : THREE.MathUtils.damp(currentExplode, targetEx, 10, 1 / 60);
        keepGoing = true;
      }

      // Position exploded strata layers smoothly
      const midIdx = (totalLayers - 1) * 0.5;
      layerGroups.forEach((g, idx) => {
        g.position.y = (midIdx - idx) * currentExplode * 0.62;
      });
      padMesh.position.y = topY + 0.03 + midIdx * currentExplode * 0.62;

      // Sync label target world Y positions with exploded layers
      labelTargets.forEach((lt) => {
        if (lt.layerIdx !== null) {
          lt.worldPos.y = lt.baseWorldPos.y + (midIdx - lt.layerIdx) * currentExplode * 0.62;
        }
      });

      if (animatingCamera) {
        if (isSoftwareGl) {
          camera.position.copy(_targetCamPos);
          controls.target.copy(_targetCtrlTarget);
          animatingCamera = false;
        } else {
          camera.position.lerp(_targetCamPos, 0.16);
          controls.target.lerp(_targetCtrlTarget, 0.16);
          if (
            camera.position.distanceTo(_targetCamPos) < 0.03 &&
            controls.target.distanceTo(_targetCtrlTarget) < 0.03
          ) {
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetCtrlTarget);
            animatingCamera = false;
          } else {
            keepGoing = true;
          }
        }
      }

      const dampingChanged = controls.update();
      if (dampingChanged) keepGoing = true;

      if (needsRender || keepGoing) {
        renderer.render(scene, camera);
        projectLabelsNow();
        needsRender = false;
      }

      if (keepGoing) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    applyVisualModes(uiStateRef.current);
    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => {
      animatingCamera = false;
    });

    const handleResize = () => {
      if (disposed || !container) return;
      const w = Math.max(300, container.clientWidth);
      const h = Math.max(260, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    const capturePng = (): string | null => {
      try {
        renderer.render(scene, camera);
        const src = renderer.domElement;
        const out = document.createElement('canvas');
        out.width = src.width;
        out.height = src.height;
        const ctx = out.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(src, 0, 0);

        // Stamp crisp title header & strata legend bar onto exported PNG
        const pad = Math.round(out.width * 0.025);
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.fillRect(0, 0, out.width, Math.max(58, Math.round(out.height * 0.095)));
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.beginPath();
        const barH = Math.max(58, Math.round(out.height * 0.095));
        ctx.moveTo(0, barH);
        ctx.lineTo(out.width, barH);
        ctx.stroke();

        ctx.fillStyle = '#0f172a';
        ctx.font = `bold ${Math.max(16, Math.round(out.width * 0.02))}px sans-serif`;
        ctx.fillText(`3D Strata Cross-Section — ${title}`, pad, Math.round(barH * 0.44));
        ctx.fillStyle = '#475569';
        ctx.font = `${Math.max(12, Math.round(out.width * 0.013))}px sans-serif`;
        ctx.fillText(
          `${projectName ? projectName + '  |  ' : ''}Max Depth: ${round1(normalized.maxDepth)} ${unit}  |  Casing Base: ${round1(normalized.casingBottom)} ${unit}`,
          pad,
          Math.round(barH * 0.78)
        );

        // Bottom legend chips
        const lxStart = pad;
        let lx = lxStart;
        const ly = out.height - 22;
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.fillRect(0, out.height - 38, out.width, 38);
        if (!normalized.hasLoggedStrata) {
          ctx.fillStyle = '#cbd5e1';
          ctx.fillRect(lx, ly - 10, 12, 12);
          ctx.fillStyle = '#475569';
          ctx.font = `bold ${Math.max(10, Math.round(out.width * 0.01))}px sans-serif`;
          ctx.fillText(
            `No strata logged (0–${round1(normalized.maxDepth)}${unit}) — showing borehole installation & sensors only`,
            lx + 16,
            ly
          );
        } else {
          normalized.layers.slice(0, 6).forEach((l) => {
            const text = `${l.description.slice(0, 18)} (${round1(l.fromDepth)}–${round1(l.toDepth)}${unit})`;
            ctx.fillStyle = l.color;
            ctx.fillRect(lx, ly - 10, 12, 12);
            ctx.fillStyle = '#1e293b';
            ctx.font = `bold ${Math.max(10, Math.round(out.width * 0.01))}px sans-serif`;
            ctx.fillText(text, lx + 16, ly);
            lx += ctx.measureText(text).width + 32;
          });
        }

        return out.toDataURL('image/png');
      } catch {
        return null;
      }
    };

    sceneApiRef.current = {
      setCameraPreset: (preset) => {
        setPresetImmediate(preset);
        animatingCamera = true;
        requestRender();
      },
      capturePng,
      requestRender,
      updateVisuals: (opts) => {
        applyVisualModes(opts);
        requestRender();
      },
    };

    requestRender();

    return () => {
      disposed = true;
      sceneApiRef.current = null;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      envTarget.dispose();
      contactTex.dispose();
      grassTex.map.dispose();
      grassTex.bumpMap.dispose();
      sandTex.dispose();
      waterTex.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [
    open,
    normalized,
    title,
    projectName,
    boreholeType,
    unit,
    tocStickup,
    groundLevelMaod,
    sectionLength,
    casingOuterDiameterMm,
    boreholeDiameterMm,
    socketDepth,
    grooveAzimuthADeg,
    waterTableDepth,
    markers,
    zones,
  ]);

  const handleExportPng = useCallback(async () => {
    const api = sceneApiRef.current;
    if (!api) return;
    setIsExporting(true);
    try {
      const dataUrl = api.capturePng();
      if (!dataUrl) {
        onNotify?.('Could not capture 3D strata image.');
        return;
      }
      const bin = atob(dataUrl.split(',')[1] || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const safeName = title.replace(/[^a-zA-Z0-9_-]+/g, '_');
      const result = await saveOrShareFile(
        bytes,
        `${safeName}_3D_Strata.png`,
        'image/png',
        {
          category: 'schematic',
          boreholeName: title,
          projectName: projectName ?? undefined,
        }
      );
      onNotify?.(
        result.ok
          ? `Saved ${safeName}_3D_Strata.png`
          : result.message || 'Export cancelled'
      );
    } finally {
      setIsExporting(false);
    }
  }, [title, projectName, onNotify]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`3D Strata Cross-Section for ${title}`}
    >
      <div className="relative flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Clean Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 shrink-0 text-sky-700" aria-hidden="true" />
              <h2 className="truncate text-base font-bold text-slate-900">
                3D Geological Strata Block — {title}
              </h2>
            </div>
            <p className="truncate text-xs text-slate-500">
              {projectName ? `${projectName} · ` : ''}
              {normalized.hasLoggedStrata
                ? `${normalized.loggedLayerCount} logged strat${normalized.loggedLayerCount === 1 ? 'um' : 'a'}`
                : 'No strata logged (showing borehole casing & sensors only)'}{' '}
              · Depth {round1(normalized.maxDepth)} {unit} · Casing base{' '}
              {round1(normalized.casingBottom)} {unit}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportPng()}
              disabled={isExporting || Boolean(webglError)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>{isExporting ? 'Exporting...' : 'Export 3D PNG'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close 3D strata view"
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* WebGL Canvas Container */}
        <div className="relative flex-1 overflow-hidden bg-[#eef2f6]">
          <div ref={mountRef} className="h-full w-full" />

          {webglError && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-50 p-6 text-center">
              <div className="max-w-sm space-y-2 rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-bold text-slate-900">{webglError}</p>
                <p className="text-xs text-slate-600">
                  Hardware or browser WebGL support is required to render the interactive 3D cutaway block.
                </p>
              </div>
            </div>
          )}

          {!webglError && !normalized.hasLoggedStrata && (
            <div className="pointer-events-none absolute top-3 left-3 max-w-xs rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 shadow-xs">
              <p className="text-[11px] font-bold text-amber-900">
                No geological strata entered
              </p>
              <p className="mt-0.5 text-[10px] leading-snug text-amber-800">
                Showing unlogged ground with actual borehole casing, grout zones, and sensors. Add strata rows to display real layers.
              </p>
            </div>
          )}

          {/* Crisp non-overlapping projected SVG leader labels (opaque, no backdrop-filter over WebGL) */}
          {!webglError && showLabels && projectedLabels.length > 0 && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <svg className="h-full w-full">
                {projectedLabels
                  .filter((l) => l.visible)
                  .map((l) => (
                    <g key={`line-${l.id}`}>
                      <line
                        x1={l.anchorX}
                        y1={l.anchorY}
                        x2={l.side === 'left' ? l.x + 6 : l.x - 6}
                        y2={l.y}
                        stroke="#475569"
                        strokeWidth={1.1}
                        strokeDasharray="3 2"
                        opacity={0.7}
                      />
                      <circle
                        cx={l.anchorX}
                        cy={l.anchorY}
                        r={3}
                        fill={l.color}
                        stroke="#ffffff"
                        strokeWidth={1}
                      />
                    </g>
                  ))}
              </svg>
              {projectedLabels
                .filter((l) => l.visible)
                .map((l) => (
                  <div
                    key={l.id}
                    style={{
                      position: 'absolute',
                      top: `${Math.round(l.y)}px`,
                      left: l.side === 'left' ? `${Math.round(l.x)}px` : undefined,
                      right: l.side === 'right' ? `calc(100% - ${Math.round(l.x)}px)` : undefined,
                      transform: 'translateY(-50%)',
                    }}
                    className="max-w-[185px] rounded-md border border-slate-300 bg-white px-2 py-1 shadow-xs"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-[2px] border border-slate-400/40"
                        style={{ backgroundColor: l.color }}
                      />
                      <span className="truncate text-[11px] font-bold text-slate-900">
                        {l.label}
                      </span>
                    </div>
                    <p className="truncate pl-4 font-mono text-[10px] font-medium text-slate-600">
                      {l.sublabel}
                    </p>
                  </div>
                ))}
            </div>
          )}

          {/* Collapsible Bottom Control Dock (opaque, zero backdrop-blur over WebGL) */}
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col items-center px-3">
            <button
              type="button"
              onClick={() => setControlsOpen((v) => !v)}
              className="pointer-events-auto mb-1 inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              {controlsOpen ? (
                <>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hide Controls</span>
                </>
              ) : (
                <>
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Show Controls</span>
                </>
              )}
            </button>

            {controlsOpen && (
              <div className="pointer-events-auto flex w-full max-w-4xl flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 shadow-md">
                {/* Cutaway Mode */}
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                  {(
                    [
                      ['wedge', 'Cutaway'],
                      ['half', 'Section'],
                      ['ghost', 'X-Ray'],
                      ['solid', 'Solid'],
                    ] as Array<[CutawayMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setCutawayMode(mode)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        cutawayMode === mode
                          ? 'bg-sky-700 text-white'
                          : 'text-slate-700 hover:bg-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Explode Slider */}
                <label
                  className={`flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 ${
                    normalized.layers.length <= 1 ? 'opacity-50' : ''
                  }`}
                >
                  <span>Explode</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    disabled={normalized.layers.length <= 1}
                    value={normalized.layers.length <= 1 ? 0 : explodeFactor}
                    onChange={(e) => setExplodeFactor(Number(e.target.value))}
                    className="h-1.5 w-20 accent-sky-700 disabled:cursor-not-allowed"
                  />
                </label>

                {/* Visibility Toggles */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowCasing((v) => !v)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      showCasing
                        ? 'border-sky-600 bg-sky-50 text-sky-900'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    Casing
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowGrout((v) => !v)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      showGrout
                        ? 'border-sky-600 bg-sky-50 text-sky-900'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    Grout
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLabels((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      showLabels
                        ? 'border-sky-600 bg-sky-50 text-sky-900'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    <Tag className="h-3 w-3" aria-hidden="true" />
                    <span>Labels</span>
                  </button>
                </div>

                {/* Camera Presets */}
                <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
                  <button
                    type="button"
                    onClick={() => sceneApiRef.current?.setCameraPreset('iso')}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Iso
                  </button>
                  <button
                    type="button"
                    onClick={() => sceneApiRef.current?.setCameraPreset('front')}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Front
                  </button>
                  <button
                    type="button"
                    onClick={() => sceneApiRef.current?.setCameraPreset('top')}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Top
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCutawayMode('wedge');
                      setExplodeFactor(0);
                      setShowCasing(true);
                      setShowGrout(true);
                      sceneApiRef.current?.setCameraPreset('iso');
                    }}
                    title="Reset view"
                    className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from 'lucide-react';
import {
  TunnelInstrumentationFilter,
  TunnelTube,
} from '../types/extensometer';
import { ComputedTunnelSectionState } from '../utils/tunnelUtils';

interface Tunnel3DViewerProps {
  projectName: string;
  tunnels: TunnelTube[];
  sectionStates: ComputedTunnelSectionState[];
  visibleTunnelIds: string[];
  onSelectTunnelFilter?: (tunnelIdOrAll: string) => void;
  selectedSectionId: string | null;
  onSelectSectionId: (sectionId: string) => void;
  instrumentationFilter: TunnelInstrumentationFilter;
  epochLabel: string;
  onExportPng: (dataUrl: string) => void;
  onRegisterCaptureFn?: (fn: (() => string | null) | null) => void;
}

interface TunnelLabelRecord {
  id: string;
  sectionCode: string;
  tunnelHeader: string;
  worldPos: THREE.Vector3;
  maxDispText: string;
  alertColor: string;
}

interface Tunnel3DObjectEntry {
  tunnelId: string;
  group: THREE.Group;
  pickTargets: THREE.Object3D[];
  labels: TunnelLabelRecord[];
  ringMeshesBySectionId: Map<
    string,
    { mesh: THREE.Mesh; baseColor: string; isFullRing: boolean }
  >;
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  };
}

interface ProjectedSectionLabel {
  id: string;
  sectionCode: string;
  tunnelHeader: string;
  x: number;
  y: number;
  maxDispText: string;
  alertColor: string;
  visible: boolean;
}

type CameraPreset = 'iso' | 'top' | 'along' | 'front';

const _projVec = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetCtrlTarget = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return true;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param) || '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

function disposeObject3D(root: THREE.Object3D): void {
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
        if (!m) continue;
        if ('map' in m && m.map instanceof THREE.Texture) {
          m.map.dispose();
        }
        m.dispose();
      }
    }
  });
}

function slotPercentToLocal3D(
  xPct: number,
  yPct: number,
  radiusM: number
): { x: number; y: number } {
  // Center of arch on 1000x760 cross-section SVG is ~ x=50%, y=58%
  const nx = (xPct - 50) / 36;
  const ny = (58 - yPct) / 32;
  return {
    x: nx * radiusM,
    y: ny * radiusM,
  };
}

export function Tunnel3DViewer({
  projectName,
  tunnels,
  sectionStates,
  visibleTunnelIds,
  onSelectTunnelFilter,
  selectedSectionId,
  onSelectSectionId,
  instrumentationFilter,
  epochLabel,
  onExportPng,
  onRegisterCaptureFn,
}: Tunnel3DViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [showSectionLabels, setShowSectionLabels] = useState(true);
  const [showLiningShell, setShowLiningShell] = useState(true);
  const [shellOpacity, setShellOpacity] = useState(0.32);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [projectedLabels, setProjectedLabels] = useState<ProjectedSectionLabel[]>(
    []
  );
  const [hoveredSectionId, setHoveredSectionId] = useState<string | null>(null);

  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    dynamicGroup: THREE.Group;
    gridGroup: THREE.Group;
    tunnelObjects: Map<string, Tunnel3DObjectEntry>;
    pickTargets: THREE.Object3D[];
    isSoftwareGl: boolean;
    sceneSpan: number;
    requestRender: () => void;
    animatingPreset: boolean;
    presetCamPos: THREE.Vector3;
    presetTarget: THREE.Vector3;
  } | null>(null);

  const labelsDataRef = useRef<TunnelLabelRecord[]>([]);

  const onSelectSectionRef = useRef(onSelectSectionId);
  onSelectSectionRef.current = onSelectSectionId;

  const visibleTunnelSet = useMemo(
    () => new Set(visibleTunnelIds),
    [visibleTunnelIds]
  );
  const visibleTunnelSetRef = useRef(visibleTunnelSet);
  visibleTunnelSetRef.current = visibleTunnelSet;

  const selectedSectionIdRef = useRef(selectedSectionId);
  selectedSectionIdRef.current = selectedSectionId;
  const hoveredSectionIdRef = useRef(hoveredSectionId);
  hoveredSectionIdRef.current = hoveredSectionId;

  const visibleSectionStates = useMemo(
    () => sectionStates.filter((ss) => visibleTunnelSet.has(ss.section.tunnelId)),
    [sectionStates, visibleTunnelSet]
  );

  const siteBounds = useMemo(() => {
    const targetList =
      visibleSectionStates.length > 0 ? visibleSectionStates : sectionStates;
    if (targetList.length === 0) {
      return { cx: 0, cy: 0, cz: 0, span: 28 };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const ss of targetList) {
      const r = ss.section.radiusM || 2.5;
      minX = Math.min(minX, ss.worldCenter.x - r);
      maxX = Math.max(maxX, ss.worldCenter.x + r);
      minY = Math.min(minY, ss.worldCenter.y - r);
      maxY = Math.max(maxY, ss.worldCenter.y + r);
      minZ = Math.min(minZ, ss.worldCenter.z - r);
      maxZ = Math.max(maxZ, ss.worldCenter.z + r);
    }
    const span = Math.max(18, maxX - minX, maxY - minY, maxZ - minZ);
    return {
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
      cz: (minZ + maxZ) / 2,
      span,
    };
  }, [visibleSectionStates, sectionStates]);

  const updateProjectedLabels = useCallback(() => {
    const engine = engineRef.current;
    const container = mountRef.current;
    if (!engine || !container) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w <= 0 || h <= 0) return;

    const next: ProjectedSectionLabel[] = [];
    for (const item of labelsDataRef.current) {
      _projVec.copy(item.worldPos).project(engine.camera);
      const inFront = _projVec.z >= -1 && _projVec.z <= 1;
      const x = ((_projVec.x + 1) / 2) * w;
      const y = ((-_projVec.y + 1) / 2) * h;
      const inside = x >= -24 && x <= w + 24 && y >= -24 && y <= h + 24;
      next.push({
        id: item.id,
        sectionCode: item.sectionCode,
        tunnelHeader: item.tunnelHeader,
        x,
        y,
        maxDispText: item.maxDispText,
        alertColor: item.alertColor,
        visible: inFront && inside,
      });
    }
    setProjectedLabels(next);
  }, []);

  // Initialize Three.js WebGL stage once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL 3D rendering is unavailable on this browser/device.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f5f9);
    scene.fog = new THREE.Fog(0xf1f5f9, 140, 800);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    renderer.setSize(width, height, false);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 2400);
    camera.position.set(22, 16, 26);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 4;
    controls.maxDistance = 420;

    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0xcbd5e1, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.3);
    keyLight.position.set(35, 50, 35);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.55);
    rimLight.position.set(-35, 20, -30);
    scene.add(rimLight);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);
    const gridGroup = new THREE.Group();
    gridGroup.name = 'site-grid-helper';
    scene.add(gridGroup);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const engineState = {
      renderer,
      scene,
      camera,
      controls,
      dynamicGroup,
      gridGroup,
      tunnelObjects: new Map<string, Tunnel3DObjectEntry>(),
      pickTargets: [] as THREE.Object3D[],
      isSoftwareGl,
      sceneSpan: 28,
      requestRender: () => {},
      animatingPreset: false,
      presetCamPos: new THREE.Vector3(22, 16, 26),
      presetTarget: new THREE.Vector3(0, 0, 0),
    };

    let lastFrame = performance.now();

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.1, Math.max(0.001, (now - lastFrame) / 1000));
        lastFrame = now;

        let keepAnimating = false;
        if (engineState.animatingPreset) {
          const lambda = isSoftwareGl ? 100 : 10;
          camera.position.x = THREE.MathUtils.damp(
            camera.position.x,
            engineState.presetCamPos.x,
            lambda,
            dt
          );
          camera.position.y = THREE.MathUtils.damp(
            camera.position.y,
            engineState.presetCamPos.y,
            lambda,
            dt
          );
          camera.position.z = THREE.MathUtils.damp(
            camera.position.z,
            engineState.presetCamPos.z,
            lambda,
            dt
          );
          controls.target.x = THREE.MathUtils.damp(
            controls.target.x,
            engineState.presetTarget.x,
            lambda,
            dt
          );
          controls.target.y = THREE.MathUtils.damp(
            controls.target.y,
            engineState.presetTarget.y,
            lambda,
            dt
          );
          controls.target.z = THREE.MathUtils.damp(
            controls.target.z,
            engineState.presetTarget.z,
            lambda,
            dt
          );
          const posDist = camera.position.distanceTo(engineState.presetCamPos);
          const tgtDist = controls.target.distanceTo(engineState.presetTarget);
          if (posDist < 0.05 && tgtDist < 0.05) {
            camera.position.copy(engineState.presetCamPos);
            controls.target.copy(engineState.presetTarget);
            engineState.animatingPreset = false;
          } else {
            keepAnimating = true;
          }
        }

        const moved = controls.update();
        renderer.render(scene, camera);
        updateProjectedLabels();

        const done = () => {
          renderBusy = false;
          if (renderDirty || keepAnimating || (moved && !isSoftwareGl)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    engineState.requestRender = requestRender;
    engineRef.current = engineState;

    controls.addEventListener('start', () => {
      engineState.animatingPreset = false;
    });
    controls.addEventListener('change', () => {
      requestRender();
    });

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(engineState.pickTargets, false);
      if (hits.length > 0 && hits[0].object.userData.sectionId) {
        onSelectSectionRef.current(String(hits[0].object.userData.sectionId));
      }
    };

    let lastHover = 0;
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHover < 50) return;
      lastHover = now;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(engineState.pickTargets, false);
      if (hits.length > 0 && hits[0].object.userData.sectionId) {
        renderer.domElement.style.cursor = 'pointer';
        setHoveredSectionId(String(hits[0].object.userData.sectionId));
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoveredSectionId(null);
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('3D graphics context paused. Reload or reset camera.');
    };
    const onContextRestored = () => {
      setWebglError(null);
      requestRender();
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObs = new ResizeObserver(() => {
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRender();
    });
    resizeObs.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        onContextRestored
      );
      controls.dispose();
      disposeObject3D(scene);
      envTarget.dispose();
      renderer.dispose();
      engineRef.current = null;
    };
  }, [updateProjectedLabels]);

  // Build each tunnel bore as its own separate Three.js object (THREE.Group)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    disposeObject3D(engine.dynamicGroup);
    for (const entry of engine.tunnelObjects.values()) {
      disposeObject3D(entry.group);
    }
    engine.dynamicGroup.clear();
    engine.tunnelObjects.clear();

    const byTunnel = new Map<string, ComputedTunnelSectionState[]>();
    for (const ss of sectionStates) {
      const list = byTunnel.get(ss.section.tunnelId) ?? [];
      list.push(ss);
      byTunnel.set(ss.section.tunnelId, list);
    }

    for (const [tunnelId, secList] of byTunnel.entries()) {
      const ordered = [...secList].sort(
        (a, b) =>
          a.trackRef.alongBoreM - b.trackRef.alongBoreM ||
          a.section.chainageM - b.section.chainageM ||
          a.section.sectionCode.localeCompare(b.section.sectionCode)
      );
      const tube = tunnels.find((t) => t.id === tunnelId);
      const tubeColorHex = tube?.color || '#0284C7';

      const tunnelGroup = new THREE.Group();
      tunnelGroup.name = `tunnel-object-${tunnelId}`;
      tunnelGroup.userData = {
        tunnelId,
        tunnelName: tube?.headerTitle || tube?.name || 'Tunnel',
        isTunnelObject: true,
      };
      // Strictly honor current tunnel filter immediately on creation
      tunnelGroup.visible = visibleTunnelSetRef.current.has(tunnelId);

      const tunnelPickTargets: THREE.Object3D[] = [];
      const tunnelLabels: TunnelLabelRecord[] = [];
      const ringMeshesBySectionId = new Map<
        string,
        { mesh: THREE.Mesh; baseColor: string; isFullRing: boolean }
      >();
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;

      // 1) Track Prisms (F & G) Reference Line & Continuous Rails along the bore
      const trackPts = ordered.map(
        (ss) => new THREE.Vector3(ss.trackRef.x, ss.trackRef.y, ss.trackRef.z)
      );
      if (trackPts.length === 1) {
        const c = trackPts[0];
        const yaw = ordered[0].trackRef.yawRad;
        const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(5);
        trackPts.unshift(c.clone().sub(dir));
        trackPts.push(c.clone().add(dir));
      } else if (trackPts.length >= 2) {
        const firstDir = trackPts[0]
          .clone()
          .sub(trackPts[1])
          .normalize()
          .multiplyScalar(3.2);
        const lastDir = trackPts[trackPts.length - 1]
          .clone()
          .sub(trackPts[trackPts.length - 2])
          .normalize()
          .multiplyScalar(3.2);
        trackPts.unshift(trackPts[0].clone().add(firstDir));
        trackPts.push(trackPts[trackPts.length - 1].clone().add(lastDir));
      }

      if (trackPts.length >= 2) {
        const trackCurve = new THREE.CatmullRomCurve3(trackPts);
        const samples = Math.max(24, ordered.length * 10);
        const sampledTrack = trackCurve.getPoints(samples);

        // Bright F-G Track Reference Line centered between track prisms
        const refLinePts = sampledTrack.map(
          (p) => new THREE.Vector3(p.x, p.y + 0.04, p.z)
        );
        const refLineGeo = new THREE.BufferGeometry().setFromPoints(refLinePts);
        const refLineMat = new THREE.LineBasicMaterial({
          color: 0x10b981,
          transparent: true,
          opacity: 0.95,
        });
        tunnelGroup.add(new THREE.Line(refLineGeo, refLineMat));

        // Left & Right steel rails offset ±0.72m perpendicular to the F-G reference line
        const leftRailPts: THREE.Vector3[] = [];
        const rightRailPts: THREE.Vector3[] = [];
        const bedPts: THREE.Vector3[] = [];
        const upVec = new THREE.Vector3(0, 1, 0);

        for (let i = 0; i <= samples; i++) {
          const u = i / samples;
          const pt = trackCurve.getPointAt(u);
          const tan = trackCurve.getTangentAt(u).normalize();
          const right = new THREE.Vector3().crossVectors(upVec, tan).normalize();
          leftRailPts.push(
            pt
              .clone()
              .addScaledVector(right, -0.72)
              .add(new THREE.Vector3(0, 0.05, 0))
          );
          rightRailPts.push(
            pt
              .clone()
              .addScaledVector(right, 0.72)
              .add(new THREE.Vector3(0, 0.05, 0))
          );
          bedPts.push(pt.clone().add(new THREE.Vector3(0, -0.1, 0)));
        }

        const railMat = new THREE.MeshStandardMaterial({
          color: 0x94a3b8,
          roughness: 0.3,
          metalness: 0.78,
        });
        const leftRailGeo = new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3(leftRailPts),
          samples,
          0.055,
          6,
          false
        );
        const rightRailGeo = new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3(rightRailPts),
          samples,
          0.055,
          6,
          false
        );
        tunnelGroup.add(new THREE.Mesh(leftRailGeo, railMat));
        tunnelGroup.add(new THREE.Mesh(rightRailGeo, railMat));

        const bedCurve = new THREE.CatmullRomCurve3(bedPts);
        const bedStripGeo = new THREE.TubeGeometry(bedCurve, samples, 0.24, 6, false);
        bedStripGeo.scale(2.8, 0.32, 1);
        const bedStripMat = new THREE.MeshStandardMaterial({
          color: 0x334155,
          roughness: 0.88,
          transparent: true,
          opacity: 0.55,
        });
        tunnelGroup.add(new THREE.Mesh(bedStripGeo, bedStripMat));

        // 2) Tunnel Lining Shell & Ribs anchored above the F-G reference line
        const fullSecs = ordered.filter((s) => s.sectionKind === 'full');
        const avgRadius =
          (fullSecs.length > 0 ? fullSecs : ordered).reduce(
            (s, x) => s + (x.section.radiusM || 2.3),
            0
          ) / Math.max(1, (fullSecs.length > 0 ? fullSecs : ordered).length);

        const archPts = ordered.map((ss) => {
          if (ss.sectionKind === 'full') {
            return new THREE.Vector3(
              ss.worldCenter.x,
              ss.worldCenter.y,
              ss.worldCenter.z
            );
          }
          return new THREE.Vector3(
            ss.trackRef.x,
            ss.trackRef.y + avgRadius * 0.76,
            ss.trackRef.z
          );
        });
        if (archPts.length === 1) {
          const c = archPts[0];
          const yaw = ordered[0].worldCenter.yawRad;
          const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(5);
          archPts.unshift(c.clone().sub(dir));
          archPts.push(c.clone().add(dir));
        } else if (archPts.length >= 2) {
          const firstDir = archPts[0]
            .clone()
            .sub(archPts[1])
            .normalize()
            .multiplyScalar(3.2);
          const lastDir = archPts[archPts.length - 1]
            .clone()
            .sub(archPts[archPts.length - 2])
            .normalize()
            .multiplyScalar(3.2);
          archPts.unshift(archPts[0].clone().add(firstDir));
          archPts.push(archPts[archPts.length - 1].clone().add(lastDir));
        }

        const centerline = new THREE.CatmullRomCurve3(archPts);

        if (showLiningShell) {
          const tubeGeo = new THREE.TubeGeometry(
            centerline,
            Math.max(18, ordered.length * 8),
            avgRadius,
            24,
            false
          );
          const shellMat = new THREE.MeshStandardMaterial({
            color: 0x64748b,
            roughness: 0.72,
            metalness: 0.12,
            transparent: true,
            opacity: shellOpacity,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
          tunnelGroup.add(new THREE.Mesh(tubeGeo, shellMat));

          const ribCount = Math.min(
            36,
            Math.max(8, Math.round(centerline.getLength() / 1.4))
          );
          const ribMat = new THREE.MeshStandardMaterial({
            color: 0x475569,
            roughness: 0.5,
            metalness: 0.25,
            transparent: true,
            opacity: Math.min(0.65, shellOpacity + 0.18),
          });
          const ribGeo = new THREE.TorusGeometry(avgRadius * 0.995, 0.045, 6, 28);
          for (let i = 0; i <= ribCount; i++) {
            const u = i / ribCount;
            const pos = centerline.getPointAt(u);
            const tan = centerline.getTangentAt(u);
            const rib = new THREE.Mesh(ribGeo, ribMat);
            rib.position.copy(pos);
            rib.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan);
            tunnelGroup.add(rib);
          }
        }

        const axisPts = centerline.getPoints(40);
        const axisGeo = new THREE.BufferGeometry().setFromPoints(axisPts);
        const axisMat = new THREE.LineBasicMaterial({
          color: new THREE.Color(tubeColorHex),
          transparent: true,
          opacity: 0.55,
        });
        tunnelGroup.add(new THREE.Line(axisGeo, axisMat));
      }

      // 3) Plot Rings (Full Sections) & Track-Level Markers (Track-Only Sections)
      for (const ss of ordered) {
        const { section, sectionKind, trackRef, worldCenter, worstAlert } = ss;
        const r = section.radiusM || 2.3;
        minX = Math.min(minX, worldCenter.x - r, trackRef.x - 1.5);
        maxX = Math.max(maxX, worldCenter.x + r, trackRef.x + 1.5);
        minY = Math.min(minY, worldCenter.y - r, trackRef.y - 0.8);
        maxY = Math.max(maxY, worldCenter.y + r, trackRef.y + 1.5);
        minZ = Math.min(minZ, worldCenter.z - r, trackRef.z - 1.5);
        maxZ = Math.max(maxZ, worldCenter.z + r, trackRef.z + 1.5);

        const isSel =
          section.id === selectedSectionIdRef.current ||
          section.id === hoveredSectionIdRef.current;

        const secGroup = new THREE.Group();
        secGroup.position.set(worldCenter.x, worldCenter.y, worldCenter.z);
        secGroup.rotation.y = worldCenter.yawRad;

        if (sectionKind === 'full') {
          const ringGeo = new THREE.TorusGeometry(r * 1.03, 0.11, 10, 36);
          const ringColor = isSel
            ? new THREE.Color('#0284C7')
            : new THREE.Color(worstAlert.color);
          const ringMat = new THREE.MeshStandardMaterial({
            color: ringColor,
            emissive: isSel ? new THREE.Color('#0284C7') : new THREE.Color(0x000000),
            emissiveIntensity: isSel ? 0.38 : 0,
            roughness: 0.3,
            metalness: 0.35,
          });
          const ringMesh = new THREE.Mesh(ringGeo, ringMat);
          ringMesh.userData.sectionId = section.id;
          secGroup.add(ringMesh);
          tunnelPickTargets.push(ringMesh);
          ringMeshesBySectionId.set(section.id, {
            mesh: ringMesh,
            baseColor: worstAlert.color,
            isFullRing: true,
          });

          const ringHitGeo = new THREE.TorusGeometry(r * 1.03, 0.45, 6, 20);
          const ringHitMat = new THREE.MeshBasicMaterial({ visible: false });
          const ringHit = new THREE.Mesh(ringHitGeo, ringHitMat);
          ringHit.userData.sectionId = section.id;
          secGroup.add(ringHit);
          tunnelPickTargets.push(ringHit);

          if (
            section.profileType === 'platform_left' ||
            section.profileType === 'platform_right'
          ) {
            const segmentLen = 3.2;
            const isLeft = section.profileType === 'platform_left';
            const platW = r * 0.92;
            const platX = isLeft ? -r * 0.5 : r * 0.5;
            const platGeo = new THREE.BoxGeometry(platW, 0.35, segmentLen);
            const platMat = new THREE.MeshStandardMaterial({
              color: 0x64748b,
              roughness: 0.75,
            });
            const platMesh = new THREE.Mesh(platGeo, platMat);
            platMesh.position.set(platX, -r * 0.5, 0);
            secGroup.add(platMesh);

            const yellowGeo = new THREE.BoxGeometry(0.1, 0.04, segmentLen);
            const yellowMat = new THREE.MeshStandardMaterial({
              color: 0xfacc15,
              roughness: 0.4,
            });
            const yellowStrip = new THREE.Mesh(yellowGeo, yellowMat);
            yellowStrip.position.set(
              isLeft ? platX + platW / 2 - 0.12 : platX - platW / 2 + 0.12,
              -r * 0.31,
              0
            );
            secGroup.add(yellowStrip);
          }
        } else {
          // Track-prisms-only section: compact rail sleeper tie marker right on F-G track reference line
          const tieGeo = new THREE.BoxGeometry(1.9, 0.14, 0.28);
          const tieMat = new THREE.MeshStandardMaterial({
            color: isSel
              ? new THREE.Color('#0284C7')
              : new THREE.Color(worstAlert.color),
            emissive: isSel ? new THREE.Color('#0284C7') : new THREE.Color(0x000000),
            emissiveIntensity: isSel ? 0.35 : 0,
            roughness: 0.35,
            metalness: 0.3,
          });
          const tieMesh = new THREE.Mesh(tieGeo, tieMat);
          tieMesh.userData.sectionId = section.id;
          secGroup.add(tieMesh);
          tunnelPickTargets.push(tieMesh);
          ringMeshesBySectionId.set(section.id, {
            mesh: tieMesh,
            baseColor: worstAlert.color,
            isFullRing: false,
          });

          const tieHitGeo = new THREE.BoxGeometry(2.3, 0.85, 0.85);
          const tieHitMat = new THREE.MeshBasicMaterial({ visible: false });
          const tieHit = new THREE.Mesh(tieHitGeo, tieHitMat);
          tieHit.userData.sectionId = section.id;
          secGroup.add(tieHit);
          tunnelPickTargets.push(tieHit);
        }

        // Prisms & Tiltmeters
        for (const slot of section.slots) {
          if (
            instrumentationFilter === 'prisms' &&
            slot.instrumentType !== 'prism'
          ) {
            continue;
          }
          if (
            instrumentationFilter === 'tiltmeters' &&
            slot.instrumentType !== 'tiltmeter'
          ) {
            continue;
          }

          const stat = slot.instrumentId
            ? ss.instrumentStatusById.get(slot.instrumentId)
            : undefined;
          const colorHex = stat?.alert.color ?? '#94A3B8';
          const useRealWorld = Boolean(stat?.worldPos);

          if (slot.instrumentType === 'prism') {
            const pGeo = new THREE.OctahedronGeometry(0.24, 1);
            const pMat = new THREE.MeshStandardMaterial({
              color: new THREE.Color(colorHex),
              roughness: 0.25,
              metalness: 0.55,
            });
            const pMesh = new THREE.Mesh(pGeo, pMat);
            pMesh.userData.sectionId = section.id;
            if (useRealWorld && stat?.worldPos) {
              pMesh.position.set(stat.worldPos.x, stat.worldPos.y, stat.worldPos.z);
              tunnelGroup.add(pMesh);
            } else {
              const local = slotPercentToLocal3D(slot.xPct, slot.yPct, r);
              pMesh.position.set(
                local.x,
                sectionKind === 'track_only' ? 0.14 : local.y,
                0.06
              );
              secGroup.add(pMesh);
            }
            tunnelPickTargets.push(pMesh);
          } else {
            const tGeo = new THREE.BoxGeometry(0.32, 0.22, 0.18);
            const tMat = new THREE.MeshStandardMaterial({
              color: new THREE.Color(colorHex),
              roughness: 0.35,
              metalness: 0.3,
            });
            const tMesh = new THREE.Mesh(tGeo, tMat);
            tMesh.userData.sectionId = section.id;
            const local = slotPercentToLocal3D(slot.xPct, slot.yPct, r);
            tMesh.position.set(local.x, local.y, 0.18);
            secGroup.add(tMesh);
            tunnelPickTargets.push(tMesh);
          }
        }

        tunnelGroup.add(secGroup);

        tunnelLabels.push({
          id: section.id,
          sectionCode: section.sectionCode,
          tunnelHeader: tube?.headerTitle || tube?.name || 'Tunnel',
          worldPos: new THREE.Vector3(
            worldCenter.x,
            sectionKind === 'full' ? worldCenter.y + r * 1.24 : trackRef.y + 0.9,
            worldCenter.z
          ),
          maxDispText:
            ss.maxSectionDispMm !== null
              ? `${ss.maxSectionDispMm.toFixed(1)} mm`
              : 'No data',
          alertColor: worstAlert.color,
        });
      }

      if (tunnelGroup.visible) {
        engine.dynamicGroup.add(tunnelGroup);
      }
      engine.tunnelObjects.set(tunnelId, {
        tunnelId,
        group: tunnelGroup,
        pickTargets: tunnelPickTargets,
        labels: tunnelLabels,
        ringMeshesBySectionId,
        bounds: { minX, maxX, minY, maxY, minZ, maxZ },
      });
    }
  }, [
    sectionStates,
    tunnels,
    instrumentationFilter,
    showLiningShell,
    shellOpacity,
  ]);

  // Lightweight highlight update on selection/hover without rebuilding tunnel objects or resetting visibility
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    for (const entry of engine.tunnelObjects.values()) {
      for (const [secId, info] of entry.ringMeshesBySectionId.entries()) {
        const isSel = secId === selectedSectionId || secId === hoveredSectionId;
        const mat = info.mesh.material as THREE.MeshStandardMaterial;
        mat.color.set(isSel ? '#0284C7' : info.baseColor);
        mat.emissive.set(isSel ? '#0284C7' : '#000000');
        mat.emissiveIntensity = isSel ? 0.38 : 0;
        info.mesh.scale.setScalar(isSel ? 1.04 : 1.0);
      }
    }
    engine.requestRender();
  }, [selectedSectionId, hoveredSectionId]);

  const applyCameraPreset = useCallback(
    (preset: CameraPreset) => {
      const engine = engineRef.current;
      if (!engine) return;
      const span = Math.max(16, siteBounds.span);
      _targetCtrlTarget.set(siteBounds.cx, siteBounds.cy, siteBounds.cz);
      if (preset === 'top') {
        _targetCamPos.set(
          siteBounds.cx,
          siteBounds.cy + span * 1.35,
          siteBounds.cz + 0.05
        );
      } else if (preset === 'along') {
        _targetCamPos.set(
          siteBounds.cx + span * 0.22,
          siteBounds.cy + span * 0.16,
          siteBounds.cz + span * 1.1
        );
      } else if (preset === 'front') {
        _targetCamPos.set(
          siteBounds.cx + span * 1.15,
          siteBounds.cy + span * 0.22,
          siteBounds.cz
        );
      } else {
        _targetCamPos.set(
          siteBounds.cx + span * 0.85,
          siteBounds.cy + span * 0.58,
          siteBounds.cz + span * 0.88
        );
      }
      engine.presetCamPos.copy(_targetCamPos);
      engine.presetTarget.copy(_targetCtrlTarget);
      engine.animatingPreset = true;
      engine.requestRender();
    },
    [siteBounds]
  );

  // Toggle visibility per independent tunnel 3D object & refit grid/labels/camera
  const lastVisibilityKeyRef = useRef('');
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    const nextPickTargets: THREE.Object3D[] = [];
    const nextLabels: TunnelLabelRecord[] = [];

    for (const [tunnelId, entry] of engine.tunnelObjects.entries()) {
      const isVisible = visibleTunnelSet.has(tunnelId);
      entry.group.visible = isVisible;
      if (isVisible) {
        if (!entry.group.parent) {
          engine.dynamicGroup.add(entry.group);
        }
        nextPickTargets.push(...entry.pickTargets);
        nextLabels.push(...entry.labels);
      } else if (entry.group.parent) {
        engine.dynamicGroup.remove(entry.group);
      }
    }
    for (const child of engine.dynamicGroup.children) {
      if (child.userData?.isTunnelObject) {
        child.visible = visibleTunnelSet.has(String(child.userData.tunnelId));
      }
    }

    engine.pickTargets = nextPickTargets;
    labelsDataRef.current = nextLabels;
    engine.sceneSpan = siteBounds.span;

    // Refresh ground grid centered under active tunnel(s)
    disposeObject3D(engine.gridGroup);
    engine.gridGroup.clear();
    const gridSize = Math.ceil((siteBounds.span * 1.6) / 5) * 5;
    const gridHelper = new THREE.GridHelper(
      gridSize,
      Math.min(36, Math.max(10, Math.round(gridSize / 2))),
      0x94a3b8,
      0xdce4ee
    );
    gridHelper.position.set(siteBounds.cx, siteBounds.cy - 3.6, siteBounds.cz);
    engine.gridGroup.add(gridHelper);

    const visKey = `${visibleTunnelIds.join('|')}-${visibleSectionStates.length}-${Math.round(
      siteBounds.span
    )}`;
    if (visibleSectionStates.length > 0 && lastVisibilityKeyRef.current !== visKey) {
      lastVisibilityKeyRef.current = visKey;
      applyCameraPreset('iso');
    } else {
      updateProjectedLabels();
      engine.requestRender();
    }
  }, [
    visibleTunnelIds,
    visibleTunnelSet,
    visibleSectionStates.length,
    sectionStates,
    tunnels,
    instrumentationFilter,
    showLiningShell,
    shellOpacity,
    siteBounds,
    applyCameraPreset,
    updateProjectedLabels,
  ]);

  const capturePng = useCallback((): string | null => {
    const engine = engineRef.current;
    if (!engine) return null;
    engine.renderer.render(engine.scene, engine.camera);
    const glCanvas = engine.renderer.domElement;
    const w = glCanvas.width;
    const h = glCanvas.height;
    if (w <= 0 || h <= 0) return null;

    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (!ctx) return glCanvas.toDataURL('image/png');
    ctx.drawImage(glCanvas, 0, 0);

    const sxFactor = w / (glCanvas.clientWidth || w);
    const syFactor = h / (glCanvas.clientHeight || h);

    if (showSectionLabels) {
      ctx.save();
      ctx.font = `700 ${Math.round(12 * sxFactor)}px "Segoe UI", sans-serif`;
      for (const lbl of labelsDataRef.current) {
        _projVec.copy(lbl.worldPos).project(engine.camera);
        if (_projVec.z < -1 || _projVec.z > 1) continue;
        const px = ((_projVec.x + 1) / 2) * w;
        const py = ((-_projVec.y + 1) / 2) * h;
        const text = `${lbl.sectionCode} (${lbl.maxDispText})`;
        const tw = ctx.measureText(text).width;
        const padX = 7 * sxFactor;
        const bh = 20 * syFactor;
        ctx.fillStyle = 'rgba(255,255,255,0.94)';
        ctx.strokeStyle = lbl.alertColor;
        ctx.lineWidth = 1.6 * sxFactor;
        ctx.fillRect(px - tw / 2 - padX, py - bh / 2, tw + padX * 2, bh);
        ctx.strokeRect(px - tw / 2 - padX, py - bh / 2, tw + padX * 2, bh);
        ctx.fillStyle = '#0F172A';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, px, py);
      }
      ctx.restore();
    }

    const bannerH = 44 * syFactor;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(0, 0, w, bannerH);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(14 * sxFactor)}px "Segoe UI", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `${projectName} — 3D Tunnel Deformation & Instrumentation View`,
      14 * sxFactor,
      bannerH * 0.36
    );
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 ${Math.round(11 * sxFactor)}px "Segoe UI", sans-serif`;
    ctx.fillText(
      `Epoch: ${epochLabel}  |  Sections: ${visibleSectionStates.length}  |  Filter: ${instrumentationFilter}`,
      14 * sxFactor,
      bannerH * 0.74
    );

    return out.toDataURL('image/png');
  }, [
    epochLabel,
    instrumentationFilter,
    projectName,
    visibleSectionStates.length,
    showSectionLabels,
  ]);

  useEffect(() => {
    onRegisterCaptureFn?.(capturePng);
    return () => onRegisterCaptureFn?.(null);
  }, [capturePng, onRegisterCaptureFn]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden select-none">
      {/* Header strip strictly outside WebGL viewport */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5 bg-white">
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
            3D Tunnel Instrumentation Model ({visibleSectionStates.length} section
            {visibleSectionStates.length === 1 ? '' : 's'}
            {tunnels.length > 1
              ? ` · ${visibleTunnelIds.length}/${tunnels.length} tunnel${
                  visibleTunnelIds.length === 1 ? '' : 's'
                }`
              : ''}
            )
          </div>
          <div className="text-[11px] font-mono text-slate-500 truncate">
            Click any section ring or sensor to open its cross-section profile · Drag to orbit
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tunnels.length > 1 && onSelectTunnelFilter && (
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => onSelectTunnelFilter('all')}
                className={`min-h-[30px] rounded-md px-2 text-xs font-semibold transition-colors ${
                  visibleTunnelIds.length === tunnels.length
                    ? 'bg-white text-sky-900 shadow-2xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Both
              </button>
              {tunnels.map((tube) => {
                const onlyThis =
                  visibleTunnelIds.length === 1 && visibleTunnelIds[0] === tube.id;
                return (
                  <button
                    key={tube.id}
                    type="button"
                    onClick={() => onSelectTunnelFilter(tube.id)}
                    className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2 text-xs font-semibold transition-colors ${
                      onlyThis
                        ? 'bg-white text-sky-900 shadow-2xs border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: tube.color || '#0284C7' }}
                    />
                    <span className="max-w-[140px] truncate">
                      {tube.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              const url = capturePng();
              if (url) onExportPng(url);
            }}
            disabled={visibleSectionStates.length === 0}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <Camera className="w-4 h-4 text-sky-700" aria-hidden="true" />
            <span>Export 3D PNG</span>
          </button>
        </div>
      </div>

      {/* Unobstructed WebGL Canvas */}
      <div className="relative w-full h-[360px] sm:h-[440px] bg-slate-100 overflow-hidden">
        <div ref={mountRef} className="w-full h-full" />

        {webglError && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-100 p-6 text-center">
            <div className="max-w-md rounded-xl border border-slate-300 bg-white p-5 space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                3D Tunnel Viewport Unavailable
              </p>
              <p className="text-xs text-slate-600">{webglError}</p>
            </div>
          </div>
        )}

        {showSectionLabels && !webglError && (
          <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
            {projectedLabels.map((lbl) => {
              if (!lbl.visible) return null;
              const isSel =
                lbl.id === selectedSectionId || lbl.id === hoveredSectionId;
              return (
                <button
                  key={lbl.id}
                  type="button"
                  onClick={() => onSelectSectionId(lbl.id)}
                  style={{
                    transform: `translate(${lbl.x.toFixed(1)}px, ${lbl.y.toFixed(
                      1
                    )}px) translate(-50%, -100%)`,
                    borderColor: isSel ? '#0284C7' : lbl.alertColor,
                  }}
                  className={`pointer-events-auto absolute top-0 left-0 rounded border bg-white/95 px-2 py-0.5 text-[11px] leading-tight whitespace-nowrap shadow-xs transition-transform ${
                    isSel ? 'ring-2 ring-sky-600 font-bold z-20' : 'font-semibold'
                  }`}
                >
                  <span className="text-slate-900">{lbl.sectionCode}</span>{' '}
                  <span className="font-mono tabular-nums text-slate-600">
                    {lbl.maxDispText}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Collapsible Bottom Control Dock (below canvas — zero occlusion) */}
      <div className="border-t border-slate-200 bg-slate-50 px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'iso', label: '3D Iso' },
                { id: 'top', label: 'Top Plan' },
                { id: 'along', label: 'Along Bore' },
                { id: 'front', label: 'Side' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyCameraPreset(preset.id)}
                className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => applyCameraPreset('iso')}
              title="Reset view"
              className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Controls</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Hide</span>
              </>
            )}
          </button>
        </div>

        {!dockCollapsed && (
          <div className="mt-2 pt-2 border-t border-slate-200 flex flex-wrap items-center gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={showSectionLabels}
                onChange={(e) => setShowSectionLabels(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-600"
              />
              <span>Section Tags</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={showLiningShell}
                onChange={(e) => setShowLiningShell(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-600"
              />
              <span>Tunnel Lining &amp; Ribs</span>
            </label>
            {showLiningShell && (
              <label className="inline-flex items-center gap-2 font-medium">
                <span>Shell Opacity</span>
                <input
                  type="range"
                  min={0.1}
                  max={0.8}
                  step={0.05}
                  value={shellOpacity}
                  onChange={(e) => setShellOpacity(Number(e.target.value))}
                  className="w-24 accent-sky-600"
                />
                <span className="font-mono tabular-nums text-slate-600 w-9">
                  {Math.round(shellOpacity * 100)}%
                </span>
              </label>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

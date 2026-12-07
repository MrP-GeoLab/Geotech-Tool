import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  RotateCcw,
} from 'lucide-react';
import {
  LevellingBackgroundMap,
  LevellingHeatmapConfig,
  LevellingPoint,
  LevellingReferenceLine,
  LevellingSurveyEpoch,
} from '../types/extensometer';
import {
  computeConvexHull2D,
  evaluateDisplacementColor,
  interpolateIdwDeltaMm,
  isPointInsideExpandedHull,
  PointSurveyDisplacement,
} from '../utils/levellingUtils';
import { formatDateTimeShort } from '../utils/calculations';

interface Levelling3DViewerProps {
  projectName: string;
  points: LevellingPoint[];
  rows: PointSurveyDisplacement[];
  sortedSurveys: LevellingSurveyEpoch[];
  selectedSurveyId: string;
  onSelectSurveyId: (id: string) => void;
  baselineLabel: string;
  backgroundMap?: LevellingBackgroundMap;
  backgroundMaps?: LevellingBackgroundMap[];
  activeBackgroundMapId?: string | null;
  onSelectBackgroundMapId?: (id: string | null) => void;
  heatmap: LevellingHeatmapConfig;
  verticalExaggeration: number;
  surfaceOpacity?: number;
  show3dSurface: boolean;
  showZeroPlane: boolean;
  showWireframe: boolean;
  showPointLabels: boolean;
  hiddenPointIds: Set<string>;
  referenceLines?: LevellingReferenceLine[];
  connectSetLines?: boolean;
  selectedPointId: string | null;
  onSelectPointId: (id: string | null) => void;
  onChangeViewSetting: (patch: {
    verticalExaggeration?: number;
    surfaceOpacity?: number;
    show3dSurface?: boolean;
    showZeroPlane?: boolean;
    showWireframe?: boolean;
    showPointLabels?: boolean;
    heatmapEnabled?: boolean;
  }) => void;
  onExportPng: (dataUrl: string) => void;
  onRegisterCaptureFn?: (fn: (() => string | null) | null) => void;
}

interface ProjectedLabel {
  id: string;
  pointId: string;
  setName: string;
  x: number;
  y: number;
  deltaText: string;
  colorHex: string;
  visible: boolean;
}

type CameraPreset = 'iso' | 'top' | 'south' | 'east';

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

export function Levelling3DViewer({
  projectName,
  points,
  rows,
  sortedSurveys,
  selectedSurveyId,
  onSelectSurveyId,
  baselineLabel,
  backgroundMap,
  backgroundMaps = [],
  activeBackgroundMapId,
  onSelectBackgroundMapId,
  heatmap,
  verticalExaggeration,
  surfaceOpacity,
  show3dSurface,
  showZeroPlane,
  showWireframe,
  showPointLabels,
  hiddenPointIds,
  referenceLines = [],
  connectSetLines = true,
  selectedPointId,
  onSelectPointId,
  onChangeViewSetting,
  onExportPng,
  onRegisterCaptureFn,
}: Levelling3DViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [showBgMapLayer, setShowBgMapLayer] = useState(true);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [projectedLabels, setProjectedLabels] = useState<ProjectedLabel[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    keyLight: THREE.DirectionalLight;
    dynamicGroup: THREE.Group;
    mapGroup: THREE.Group;
    pickTargets: THREE.Object3D[];
    isSoftwareGl: boolean;
    siteSpan: number;
    requestRender: () => void;
    animatingPreset: boolean;
    presetCamPos: THREE.Vector3;
    presetTarget: THREE.Vector3;
  } | null>(null);

  const visibleRows = useMemo(
    () => rows.filter((r) => !hiddenPointIds.has(r.point.id)),
    [rows, hiddenPointIds]
  );

  // Local coordinate origin centered around site bounds (prevents 32-bit float jitter)
  const siteFrame = useMemo(() => {
    let minE = Infinity;
    let maxE = -Infinity;
    let minN = Infinity;
    let maxN = -Infinity;
    for (const pt of points) {
      if (pt.easting < minE) minE = pt.easting;
      if (pt.easting > maxE) maxE = pt.easting;
      if (pt.northing < minN) minN = pt.northing;
      if (pt.northing > maxN) maxN = pt.northing;
    }
    if (backgroundMap) {
      minE = Math.min(minE, backgroundMap.minEasting);
      maxE = Math.max(maxE, backgroundMap.maxEasting);
      minN = Math.min(minN, backgroundMap.minNorthing);
      maxN = Math.max(maxN, backgroundMap.maxNorthing);
    }
    for (const rl of referenceLines) {
      minE = Math.min(minE, rl.startE, rl.endE);
      maxE = Math.max(maxE, rl.startE, rl.endE);
      minN = Math.min(minN, rl.startN, rl.endN);
      maxN = Math.max(maxN, rl.startN, rl.endN);
    }
    if (!Number.isFinite(minE)) {
      minE = 0;
      maxE = 40;
      minN = 0;
      maxN = 40;
    }
    const spanE = Math.max(10, maxE - minE);
    const spanN = Math.max(10, maxN - minN);
    const span = Math.max(spanE, spanN);
    return {
      centerE: (minE + maxE) / 2,
      centerN: (minN + maxN) / 2,
      minE,
      maxE,
      minN,
      maxN,
      span,
    };
  }, [points, backgroundMap, referenceLines]);

  const labelsDataRef = useRef<
    Array<{
      id: string;
      pointId: string;
      setName: string;
      worldPos: THREE.Vector3;
      deltaText: string;
      colorHex: string;
    }>
  >([]);

  const onSelectPointRef = useRef(onSelectPointId);
  onSelectPointRef.current = onSelectPointId;

  const updateProjectedLabels = useCallback(() => {
    const engine = engineRef.current;
    const container = mountRef.current;
    if (!engine || !container) return;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return;

    const next: ProjectedLabel[] = [];
    for (const item of labelsDataRef.current) {
      _projVec.copy(item.worldPos).project(engine.camera);
      const inFront = _projVec.z >= -1 && _projVec.z <= 1;
      const x = ((_projVec.x + 1) / 2) * width;
      const y = ((-_projVec.y + 1) / 2) * height;
      const inside = x >= -20 && x <= width + 20 && y >= -20 && y <= height + 20;
      next.push({
        id: item.id,
        pointId: item.pointId,
        setName: item.setName,
        x,
        y,
        deltaText: item.deltaText,
        colorHex: item.colorHex,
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
      setWebglError('WebGL 3D rendering is unavailable in this browser/device.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f5f9);
    scene.fog = new THREE.Fog(0xf1f5f9, 450, 2200);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    renderer.setSize(width, height, false);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 4000);
    camera.position.set(0, 62, 0.01);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 4;
    controls.maxDistance = 450;

    // 3-point warm/cool lighting rig
    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0xcbd5e1, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    keyLight.position.set(45, 75, 40);
    keyLight.castShadow = !isSoftwareGl;
    if (keyLight.castShadow) {
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -45;
      keyLight.shadow.camera.right = 45;
      keyLight.shadow.camera.top = 45;
      keyLight.shadow.camera.bottom = -45;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.45);
    rimLight.position.set(-40, 28, -40);
    scene.add(rimLight);

    const mapGroup = new THREE.Group();
    const dynamicGroup = new THREE.Group();
    scene.add(mapGroup);
    scene.add(dynamicGroup);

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
      keyLight,
      dynamicGroup,
      mapGroup,
      pickTargets: [] as THREE.Object3D[],
      isSoftwareGl,
      siteSpan: 45,
      requestRender: () => {},
      animatingPreset: false,
      presetCamPos: new THREE.Vector3(0, 62, 0.01),
      presetTarget: new THREE.Vector3(0, 0, 0),
    };

    let lastFrameTime = performance.now();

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
        const dt = Math.min(0.1, Math.max(0.001, (now - lastFrameTime) / 1000));
        lastFrameTime = now;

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

        const controlsMoved = controls.update();
        renderer.render(scene, camera);
        updateProjectedLabels();

        const done = () => {
          renderBusy = false;
          if (renderDirty || keepAnimating || (controlsMoved && !isSoftwareGl)) {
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

    // Raycast click & hover on levelling pins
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
      if (hits.length > 0 && hits[0].object.userData.pointInternalId) {
        onSelectPointRef.current(String(hits[0].object.userData.pointInternalId));
      } else {
        onSelectPointRef.current(null);
      }
    };

    let lastHoverCheck = 0;
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(engineState.pickTargets, false);
      if (hits.length > 0 && hits[0].object.userData.pointInternalId) {
        renderer.domElement.style.cursor = 'pointer';
        setHoveredId(String(hits[0].object.userData.pointInternalId));
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoveredId(null);
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('3D graphics context paused. Reload or reset view to restore.');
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
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      disposeObject3D(scene);
      envTarget.dispose();
      renderer.dispose();
      engineRef.current = null;
    };
  }, [updateProjectedLabels]);

  // Update background map layer independently when map/bounds/opacity/contrast change
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    disposeObject3D(engine.mapGroup);
    engine.mapGroup.clear();

    if (!backgroundMap?.dataUrl || !showBgMapLayer) {
      engine.requestRender();
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;

      let texture: THREE.Texture;
      if (backgroundMap.contrastBoost) {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || backgroundMap.widthPx || 1024;
        c.height = img.naturalHeight || backgroundMap.heightPx || 1024;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          try {
            const imgData = ctx.getImageData(0, 0, c.width, c.height);
            const d = imgData.data;
            // Boost thin faint CAD lines/text against light backgrounds
            for (let i = 0; i < d.length; i += 4) {
              const r = d[i];
              const g = d[i + 1];
              const b = d[i + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              if (lum < 244) {
                const factor = lum > 175 ? 0.38 : 0.62;
                d[i] = Math.max(0, Math.round(r * factor));
                d[i + 1] = Math.max(0, Math.round(g * factor));
                d[i + 2] = Math.max(0, Math.round(b * factor));
              }
            }
            ctx.putImageData(imgData, 0, 0);
          } catch {
            // fallback cleanly if canvas pixels restricted
          }
          texture = new THREE.CanvasTexture(c);
        } else {
          texture = new THREE.Texture(img);
        }
      } else {
        texture = new THREE.Texture(img);
      }

      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = engine.renderer.capabilities.getMaxAnisotropy();
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.needsUpdate = true;

      const widthM = Math.max(
        1,
        backgroundMap.worldWidthM ??
          Math.abs(backgroundMap.maxEasting - backgroundMap.minEasting)
      );
      const heightM = Math.max(
        1,
        backgroundMap.worldHeightM ??
          Math.abs(backgroundMap.maxNorthing - backgroundMap.minNorthing)
      );
      const geo = new THREE.PlaneGeometry(widthM, heightM);
      // Use unlit MeshBasicMaterial with toneMapped:false so CAD plans stay crisp and never wash out
      const mat = new THREE.MeshBasicMaterial({
        map: texture,
        toneMapped: false,
        transparent: backgroundMap.opacity < 0.99,
        opacity: Math.max(0.05, Math.min(1, backgroundMap.opacity)),
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;

      const centerE =
        backgroundMap.centerEasting ??
        (backgroundMap.minEasting + backgroundMap.maxEasting) / 2;
      const centerN =
        backgroundMap.centerNorthing ??
        (backgroundMap.minNorthing + backgroundMap.maxNorthing) / 2;
      const rotationRad = ((backgroundMap.rotationDeg ?? 0) * Math.PI) / 180;

      const holder = new THREE.Group();
      holder.position.set(
        centerE - siteFrame.centerE,
        -0.02,
        -(centerN - siteFrame.centerN)
      );
      holder.rotation.y = rotationRad;
      holder.add(mesh);
      engine.mapGroup.add(holder);
      engine.requestRender();
    };
    img.src = backgroundMap.dataUrl;

    return () => {
      cancelled = true;
    };
  }, [backgroundMap, showBgMapLayer, siteFrame.centerE, siteFrame.centerN]);

  // Rebuild dynamic 3D ground surface, reference grid, and composite survey pins
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    disposeObject3D(engine.dynamicGroup);
    engine.dynamicGroup.clear();
    engine.pickTargets = [];
    engine.siteSpan = siteFrame.span;

    const span = siteFrame.span;
    // Dynamically scale fog, camera far clipping & orbit limits so wide CAD maps never fog out
    engine.camera.near = Math.max(0.1, span * 0.002);
    engine.camera.far = Math.max(2400, span * 18);
    engine.camera.updateProjectionMatrix();
    engine.controls.maxDistance = Math.max(500, span * 6);
    engine.controls.minDistance = Math.max(2, span * 0.04);
    engine.scene.fog = new THREE.Fog(
      0xf1f5f9,
      Math.max(450, span * 5),
      Math.max(1600, span * 15)
    );
    if (engine.keyLight.castShadow) {
      const shSpan = Math.max(45, span * 0.75);
      engine.keyLight.shadow.camera.left = -shSpan;
      engine.keyLight.shadow.camera.right = shSpan;
      engine.keyLight.shadow.camera.top = shSpan;
      engine.keyLight.shadow.camera.bottom = -shSpan;
      engine.keyLight.shadow.camera.far = Math.max(300, span * 4);
      engine.keyLight.shadow.camera.updateProjectionMatrix();
    }

    const gridSize = Math.ceil((span * 1.35) / 5) * 5;
    const divisions = Math.min(40, Math.max(10, Math.round(gridSize / 2.5)));
    const hasActiveBgMap = Boolean(backgroundMap?.dataUrl && showBgMapLayer);

    // Reference Zero Datum Grid (Y = 0)
    if (showZeroPlane) {
      const gridHelper = new THREE.GridHelper(
        gridSize,
        divisions,
        0x64748b,
        0xcbd5e1
      );
      gridHelper.position.y = 0;
      const mats = Array.isArray(gridHelper.material)
        ? gridHelper.material
        : [gridHelper.material];
      mats.forEach((m) => {
        m.transparent = true;
        m.opacity = hasActiveBgMap ? 0.28 : 0.55;
      });
      engine.dynamicGroup.add(gridHelper);

      // Avoid putting a grey translucent veil over uploaded CAD/photo maps
      if (!hasActiveBgMap) {
        const zeroPlateGeo = new THREE.PlaneGeometry(gridSize, gridSize);
        const zeroPlateMat = new THREE.MeshBasicMaterial({
          color: 0xe2e8f0,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const zeroPlate = new THREE.Mesh(zeroPlateGeo, zeroPlateMat);
        zeroPlate.rotation.x = -Math.PI / 2;
        zeroPlate.position.y = -0.005;
        engine.dynamicGroup.add(zeroPlate);
      }
    }

    // North Arrow indicator on -Z (Northing+) edge
    const northZ = -gridSize * 0.48;
    const northX = gridSize * 0.44;
    const northShape = new THREE.ConeGeometry(span * 0.028, span * 0.08, 4);
    northShape.rotateX(-Math.PI / 2);
    const northMesh = new THREE.Mesh(
      northShape,
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.2 })
    );
    northMesh.position.set(northX, 0.08, northZ);
    engine.dynamicGroup.add(northMesh);

    // Build 3D Ground Deformation Surface (IDW across convex hull + margin)
    const measuredSamples = visibleRows
      .filter((r) => r.deltaBaseMm !== null)
      .map((r) => ({
        easting: r.point.easting,
        northing: r.point.northing,
        deltaMm: r.deltaBaseMm as number,
      }));

    if (show3dSurface && measuredSamples.length >= 3) {
      const hull = computeConvexHull2D(
        measuredSamples.map((s) => ({ x: s.easting, y: s.northing }))
      );

      let sMinE = Infinity;
      let sMaxE = -Infinity;
      let sMinN = Infinity;
      let sMaxN = -Infinity;
      for (const s of measuredSamples) {
        if (s.easting < sMinE) sMinE = s.easting;
        if (s.easting > sMaxE) sMaxE = s.easting;
        if (s.northing < sMinN) sMinN = s.northing;
        if (s.northing > sMaxN) sMaxN = s.northing;
      }
      const pad = Math.max(1.5, Math.max(sMaxE - sMinE, sMaxN - sMinN) * 0.06);
      sMinE -= pad;
      sMaxE += pad;
      sMinN -= pad;
      sMaxN += pad;

      const nx = 52;
      const nz = 52;
      const positions: number[] = [];
      const colors: number[] = [];
      const indices: number[] = [];
      const vertIndexGrid: number[][] = Array.from({ length: nz + 1 }, () =>
        new Array<number>(nx + 1).fill(-1)
      );

      for (let j = 0; j <= nz; j++) {
        const tz = j / nz;
        const northing = sMinN + (sMaxN - sMinN) * tz;
        for (let i = 0; i <= nx; i++) {
          const tx = i / nx;
          const easting = sMinE + (sMaxE - sMinE) * tx;
          if (!isPointInsideExpandedHull(easting, northing, hull, pad * 0.9)) {
            continue;
          }
          const deltaMm = interpolateIdwDeltaMm(easting, northing, measuredSamples, 2.3);
          const wx = easting - siteFrame.centerE;
          const wz = -(northing - siteFrame.centerN);
          const wy = (deltaMm / 1000) * verticalExaggeration;

          const { rgb } = evaluateDisplacementColor(deltaMm, heatmap);
          const idx = positions.length / 3;
          vertIndexGrid[j][i] = idx;
          positions.push(wx, wy, wz);
          colors.push(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
        }
      }

      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const v00 = vertIndexGrid[j][i];
          const v10 = vertIndexGrid[j][i + 1];
          const v01 = vertIndexGrid[j + 1][i];
          const v11 = vertIndexGrid[j + 1][i + 1];
          if (v00 >= 0 && v10 >= 0 && v11 >= 0) {
            indices.push(v00, v10, v11);
          }
          if (v00 >= 0 && v11 >= 0 && v01 >= 0) {
            indices.push(v00, v11, v01);
          }
        }
      }

      if (indices.length > 0) {
        const surfGeo = new THREE.BufferGeometry();
        surfGeo.setAttribute(
          'position',
          new THREE.Float32BufferAttribute(positions, 3)
        );
        surfGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        surfGeo.setIndex(indices);
        surfGeo.computeVertexNormals();

        const activeSurfaceOpacity = Math.max(
          0.15,
          Math.min(1, surfaceOpacity ?? (hasActiveBgMap ? 0.56 : 0.88))
        );
        const surfMat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.58,
          metalness: 0.06,
          transparent: true,
          opacity: activeSurfaceOpacity,
          depthWrite: activeSurfaceOpacity >= 0.9,
          side: THREE.DoubleSide,
        });
        const surfMesh = new THREE.Mesh(surfGeo, surfMat);
        surfMesh.receiveShadow = true;
        engine.dynamicGroup.add(surfMesh);

        if (showWireframe) {
          const wireMat = new THREE.MeshBasicMaterial({
            color: 0x0f172a,
            wireframe: true,
            transparent: true,
            opacity: 0.14,
          });
          const wireMesh = new THREE.Mesh(surfGeo.clone(), wireMat);
          wireMesh.position.y = 0.004;
          engine.dynamicGroup.add(wireMesh);
        }
      }
    }

    // Composite 3-part Levelling Markers (Base Pad + Displacement Stem + Survey Target Prism)
    const pinScale = Math.max(0.32, Math.min(1.4, span / 48));
    const newLabels: typeof labelsDataRef.current = [];

    for (const row of visibleRows) {
      const wx = row.point.easting - siteFrame.centerE;
      const wz = -(row.point.northing - siteFrame.centerN);
      const deltaMm = row.deltaBaseMm;
      const wy =
        deltaMm !== null ? (deltaMm / 1000) * verticalExaggeration : 0;

      const { hex } = evaluateDisplacementColor(deltaMm, heatmap);
      const isSelected =
        row.point.id === selectedPointId || row.point.id === hoveredId;

      const pinGroup = new THREE.Group();
      pinGroup.position.set(wx, 0, wz);

      // 1) Ground Reference Base Ring (at Y = 0)
      const baseGeo = new THREE.CylinderGeometry(
        0.55 * pinScale,
        0.72 * pinScale,
        0.12 * pinScale,
        16
      );
      const baseMat = new THREE.MeshStandardMaterial({
        color: isSelected ? 0x0f172a : 0x475569,
        roughness: 0.5,
        metalness: 0.4,
      });
      const baseMesh = new THREE.Mesh(baseGeo, baseMat);
      baseMesh.position.y = 0.06 * pinScale;
      baseMesh.castShadow = !engine.isSoftwareGl;
      pinGroup.add(baseMesh);

      // 2) Vertical Displacement Stem (connects Zero Reference Y=0 to Deformed Y=wy)
      const stemLen = Math.max(0.2 * pinScale, Math.abs(wy));
      const stemGeo = new THREE.CylinderGeometry(
        0.13 * pinScale,
        0.13 * pinScale,
        stemLen,
        10
      );
      const stemMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(hex),
        roughness: 0.35,
        metalness: 0.15,
      });
      const stemMesh = new THREE.Mesh(stemGeo, stemMat);
      stemMesh.position.y = wy >= 0 ? stemLen / 2 : -stemLen / 2;
      pinGroup.add(stemMesh);

      // 3) Survey Prism / Target Head at Deformed Elevation (Y = wy)
      const headGeo = new THREE.OctahedronGeometry(
        (isSelected ? 0.72 : 0.56) * pinScale,
        1
      );
      const headMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(hex),
        emissive: isSelected ? new THREE.Color(hex) : new THREE.Color(0x000000),
        emissiveIntensity: isSelected ? 0.3 : 0,
        roughness: 0.25,
        metalness: 0.55,
      });
      const headMesh = new THREE.Mesh(headGeo, headMat);
      headMesh.position.y = wy + (wy >= 0 ? 0.4 * pinScale : -0.4 * pinScale);
      headMesh.castShadow = !engine.isSoftwareGl;
      headMesh.userData.pointInternalId = row.point.id;
      pinGroup.add(headMesh);
      engine.pickTargets.push(headMesh);

      // Invisible enlarged hit sphere for effortless finger/mouse selection
      const hitGeo = new THREE.SphereGeometry(1.1 * pinScale, 8, 8);
      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.copy(headMesh.position);
      hitMesh.userData.pointInternalId = row.point.id;
      pinGroup.add(hitMesh);
      engine.pickTargets.push(hitMesh);

      engine.dynamicGroup.add(pinGroup);

      const deltaText =
        deltaMm === null
          ? 'No lvl'
          : `${deltaMm > 0 ? '+' : ''}${deltaMm.toFixed(1)} mm`;

      newLabels.push({
        id: row.point.id,
        pointId: row.point.pointId,
        setName: row.point.setName,
        worldPos: new THREE.Vector3(
          wx,
          headMesh.position.y + 0.7 * pinScale,
          wz
        ),
        deltaText,
        colorHex: hex,
      });
    }

    // Site Reference Lines (Walls, Tunnel Axes, Excavation Edges)
    for (const rl of referenceLines) {
      const x1 = rl.startE - siteFrame.centerE;
      const z1 = -(rl.startN - siteFrame.centerN);
      const x2 = rl.endE - siteFrame.centerE;
      const z2 = -(rl.endN - siteFrame.centerN);
      const p1 = new THREE.Vector3(x1, 0.04, z1);
      const p2 = new THREE.Vector3(x2, 0.04, z2);
      const lineLen = p1.distanceTo(p2);
      if (lineLen < 0.01) continue;

      const lineColor = new THREE.Color(rl.color || '#0F172A');
      const tubeGeo = new THREE.CylinderGeometry(
        0.1 * pinScale,
        0.1 * pinScale,
        lineLen,
        8
      );
      const tubeMat = new THREE.MeshStandardMaterial({
        color: lineColor,
        roughness: 0.4,
        metalness: 0.25,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.position.copy(p1).add(p2).multiplyScalar(0.5);
      tube.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        p2.clone().sub(p1).normalize()
      );
      engine.dynamicGroup.add(tube);

      const postGeo = new THREE.CylinderGeometry(
        0.22 * pinScale,
        0.22 * pinScale,
        0.35 * pinScale,
        10
      );
      [p1, p2].forEach((ptPos) => {
        const post = new THREE.Mesh(postGeo.clone(), tubeMat.clone());
        post.position.set(ptPos.x, 0.175 * pinScale, ptPos.z);
        engine.dynamicGroup.add(post);
      });
    }

    // Connect points within each Set (deformed polyline profile)
    if (connectSetLines && visibleRows.length >= 2) {
      const bySet = new Map<string, typeof visibleRows>();
      for (const r of visibleRows) {
        const key = r.point.setName || 'Default Set';
        if (!bySet.has(key)) bySet.set(key, []);
        bySet.get(key)!.push(r);
      }
      for (const setRows of bySet.values()) {
        if (setRows.length < 2) continue;
        const linePts = setRows.map((r) => {
          const wx = r.point.easting - siteFrame.centerE;
          const wz = -(r.point.northing - siteFrame.centerN);
          const wy =
            r.deltaBaseMm !== null
              ? (r.deltaBaseMm / 1000) * verticalExaggeration + 0.05
              : 0.05;
          return new THREE.Vector3(wx, wy, wz);
        });
        const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
        const lineMat = new THREE.LineBasicMaterial({
          color: 0x1e293b,
          transparent: true,
          opacity: 0.65,
        });
        const poly = new THREE.Line(lineGeo, lineMat);
        engine.dynamicGroup.add(poly);
      }
    }

    labelsDataRef.current = newLabels;
    engine.requestRender();
  }, [
    visibleRows,
    siteFrame,
    backgroundMap?.dataUrl,
    showBgMapLayer,
    heatmap,
    verticalExaggeration,
    surfaceOpacity,
    show3dSurface,
    showZeroPlane,
    showWireframe,
    referenceLines,
    connectSetLines,
    selectedPointId,
    hoveredId,
  ]);

  const applyCameraPreset = useCallback((preset: CameraPreset) => {
    const engine = engineRef.current;
    if (!engine) return;
    const span = Math.max(16, engine.siteSpan);
    _targetCtrlTarget.set(0, 0, 0);
    if (preset === 'top') {
      _targetCamPos.set(0, span * 1.42, 0.01);
    } else if (preset === 'south') {
      _targetCamPos.set(0, span * 0.25, span * 1.35);
    } else if (preset === 'east') {
      _targetCamPos.set(span * 1.35, span * 0.25, 0);
    } else {
      _targetCamPos.set(span * 0.92, span * 0.78, span * 0.96);
    }
    engine.presetCamPos.copy(_targetCamPos);
    engine.presetTarget.copy(_targetCtrlTarget);
    engine.animatingPreset = true;
    engine.requestRender();
  }, []);

  // Snap to Top Plan view when site span changes significantly on initial load
  const lastCenteredKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${Math.round(siteFrame.centerE)}-${Math.round(siteFrame.centerN)}-${Math.round(siteFrame.span)}`;
    const hasContent =
      points.length > 0 || Boolean(backgroundMap?.dataUrl) || referenceLines.length > 0;
    if (hasContent && lastCenteredKeyRef.current !== key) {
      lastCenteredKeyRef.current = key;
      applyCameraPreset('top');
    }
  }, [points.length, backgroundMap?.dataUrl, referenceLines.length, siteFrame, applyCameraPreset]);

  const captureCompositePng = useCallback((): string | null => {
    const engine = engineRef.current;
    if (!engine) return null;

    // Render synchronously right before reading drawing buffer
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

    // Draw crisp vector point labels & displacement values onto exported image
    const scaleX = w / (glCanvas.clientWidth || w);
    const scaleY = h / (glCanvas.clientHeight || h);

    if (showPointLabels) {
      ctx.save();
      ctx.font = `700 ${Math.round(12 * scaleX)}px "Segoe UI", sans-serif`;
      for (const item of labelsDataRef.current) {
        _projVec.copy(item.worldPos).project(engine.camera);
        if (_projVec.z < -1 || _projVec.z > 1) continue;
        const sx = ((_projVec.x + 1) / 2) * w;
        const sy = ((-_projVec.y + 1) / 2) * h;
        const text = `${item.pointId} (${item.deltaText})`;
        const tw = ctx.measureText(text).width;
        const padX = 6 * scaleX;
        const boxH = 18 * scaleY;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.strokeStyle = item.colorHex;
        ctx.lineWidth = 1.5 * scaleX;
        ctx.fillRect(sx - tw / 2 - padX, sy - boxH / 2, tw + padX * 2, boxH);
        ctx.strokeRect(sx - tw / 2 - padX, sy - boxH / 2, tw + padX * 2, boxH);
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, sx, sy);
      }
      ctx.restore();
    }

    // Title Banner & Legend overlay on exported image
    const activeSurvey = sortedSurveys.find((s) => s.id === selectedSurveyId);
    const titleH = 44 * scaleY;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(0, 0, w, titleH);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(14 * scaleX)}px "Segoe UI", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(
      `${projectName} — Levelling 3D Deformation & Heatmap`,
      16 * scaleX,
      titleH * 0.38
    );
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `500 ${Math.round(11 * scaleX)}px "Segoe UI", sans-serif`;
    ctx.fillText(
      `Epoch: ${
        activeSurvey
          ? activeSurvey.label || formatDateTimeShort(activeSurvey.timestamp)
          : '—'
      }  |  Baseline: ${baselineLabel}  |  Vertical Scale: ×${verticalExaggeration}`,
      16 * scaleX,
      titleH * 0.74
    );

    // Trigger legend bar bottom-right
    if (heatmap.enabled && heatmap.triggers.length > 0) {
      const sortedTrigs = [...heatmap.triggers].sort(
        (a, b) => a.thresholdMm - b.thresholdMm
      );
      const boxW = 160 * scaleX;
      const rowH = 18 * scaleY;
      const boxH = (sortedTrigs.length + 1) * rowH + 10 * scaleY;
      const bx = w - boxW - 14 * scaleX;
      const by = h - boxH - 14 * scaleY;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeRect(bx, by, boxW, boxH);
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 ${Math.round(11 * scaleX)}px "Segoe UI", sans-serif`;
      ctx.fillText('Triggers (mm)', bx + 10 * scaleX, by + 13 * scaleY);
      ctx.font = `500 ${Math.round(10.5 * scaleX)}px "Segoe UI", sans-serif`;
      sortedTrigs.forEach((t, idx) => {
        const ry = by + (idx + 1) * rowH + 12 * scaleY;
        ctx.fillStyle = t.color;
        ctx.fillRect(bx + 10 * scaleX, ry - 5 * scaleY, 12 * scaleX, 10 * scaleY);
        ctx.fillStyle = '#334155';
        ctx.fillText(
          `${t.label} (≥ ${t.thresholdMm} mm)`,
          bx + 28 * scaleX,
          ry
        );
      });
    }

    return out.toDataURL('image/png');
  }, [
    baselineLabel,
    heatmap,
    projectName,
    selectedSurveyId,
    showPointLabels,
    sortedSurveys,
    verticalExaggeration,
  ]);

  useEffect(() => {
    onRegisterCaptureFn?.(captureCompositePng);
    return () => onRegisterCaptureFn?.(null);
  }, [captureCompositePng, onRegisterCaptureFn]);

  const activeSurveyIdx = sortedSurveys.findIndex((s) => s.id === selectedSurveyId);
  const activeSurvey = activeSurveyIdx >= 0 ? sortedSurveys[activeSurveyIdx] : null;
  const sortedTriggers = useMemo(
    () => [...heatmap.triggers].sort((a, b) => a.thresholdMm - b.thresholdMm),
    [heatmap.triggers]
  );

  return (
    <div className="w-full rounded-xl border border-slate-200 bg-white overflow-hidden select-none">
      {/* Top Info & Export Bar (Above 3D Map — zero canvas overlap) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
            {points.length === 0
              ? 'No levelling points loaded'
              : `${visibleRows.length}/${points.length} Points · ${
                  activeSurvey
                    ? activeSurvey.label || formatDateTimeShort(activeSurvey.timestamp)
                    : 'Coordinates Only'
                }`}
          </div>
          <div className="font-mono tabular-nums text-[11px] text-slate-500 truncate">
            Drag to orbit · Scroll/pinch to zoom · Vertical ×{verticalExaggeration}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            const url = captureCompositePng();
            if (url) onExportPng(url);
          }}
          disabled={points.length === 0}
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50 disabled:opacity-50"
        >
          <Camera className="w-4 h-4 text-sky-700" aria-hidden="true" />
          <span>Export 3D PNG</span>
        </button>
      </div>

      {/* Unobstructed 3D WebGL Map Viewport */}
      <div className="relative w-full h-[360px] sm:h-[460px] lg:h-[520px] bg-slate-100 overflow-hidden">
        {/* Isolated WebGL Mount */}
        <div ref={mountRef} className="w-full h-full" />

        {webglError && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-100 p-6 text-center">
            <div className="max-w-md rounded-xl border border-slate-300 bg-white p-5 space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                3D Viewport Unavailable
              </p>
              <p className="text-xs text-slate-600">{webglError}</p>
            </div>
          </div>
        )}

        {/* Projected Point Labels (DOM Overlay, zero backdrop-blur) */}
        {showPointLabels && !webglError && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
            {projectedLabels.map((lbl) => {
              if (!lbl.visible) return null;
              const isSel = lbl.id === selectedPointId || lbl.id === hoveredId;
              return (
                <div
                  key={lbl.id}
                  style={{
                    transform: `translate(${lbl.x.toFixed(1)}px, ${lbl.y.toFixed(1)}px) translate(-50%, -100%)`,
                    borderColor: lbl.colorHex,
                  }}
                  className={`absolute top-0 left-0 rounded border bg-white/95 px-1.5 py-0.5 text-[11px] leading-tight whitespace-nowrap shadow-xs ${
                    isSel ? 'ring-2 ring-sky-600 font-bold z-20' : 'font-medium'
                  }`}
                >
                  <span className="text-slate-900 font-semibold">{lbl.pointId}</span>{' '}
                  <span className="font-mono tabular-nums text-slate-600">
                    {lbl.deltaText}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Tablet/Desktop Corner Trigger Legend (Top-right, isolated from controls) */}
        {heatmap.enabled && sortedTriggers.length > 0 && (
          <div className="hidden sm:block pointer-events-none absolute top-3 right-3 z-20 max-w-[210px] rounded-lg border border-slate-300/90 bg-white/95 px-2.5 py-2 text-[11px] shadow-xs space-y-1">
            <div className="font-semibold text-slate-800">
              {heatmap.mode === 'signed' ? 'Settlement / Heave' : 'Heatmap |Δ|'}
            </div>
            {sortedTriggers.map((t) => (
              <div key={t.id} className="flex items-center gap-1.5 text-slate-700">
                <span
                  className="inline-block h-2.5 w-3 rounded-[2px] border border-slate-300 shrink-0"
                  style={{ backgroundColor: t.color }}
                />
                <span className="truncate">{t.label}</span>
                <span className="font-mono tabular-nums text-slate-500 ml-auto">
                  ≥{t.thresholdMm}mm
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Mobile Compact Trigger Legend Strip (Below map so phone canvas stays 100% clear) */}
      {heatmap.enabled && sortedTriggers.length > 0 && (
        <div className="sm:hidden border-t border-slate-200 bg-slate-50/70 px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
          <span className="font-semibold text-slate-800">
            {heatmap.mode === 'signed' ? 'Settlement / Heave:' : 'Heatmap |Δ|:'}
          </span>
          {sortedTriggers.map((t) => (
            <div key={t.id} className="inline-flex items-center gap-1 text-slate-700">
              <span
                className="inline-block h-2.5 w-3 rounded-[2px] border border-slate-300 shrink-0"
                style={{ backgroundColor: t.color }}
              />
              <span>{t.label}</span>
              <span className="font-mono tabular-nums text-slate-500">
                ≥{t.thresholdMm}mm
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Controls Bar Below Map (Zero Map Overlap on Phone, Tablet, and Desktop) */}
      <div className="border-t border-slate-200 bg-slate-50/90">
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-3.5 h-3.5 text-sky-700 shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-slate-700 truncate">
              3D View &amp; Layer Controls
            </span>
          </div>

          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Show 3D Controls</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Hide Controls</span>
              </>
            )}
          </button>
        </div>

        {!dockCollapsed && (
          <div className="border-t border-slate-200 bg-white px-3 py-2.5 space-y-2.5">
            {/* Row 1: Camera Presets + Time / Epoch Scrubber */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'top', label: 'Top Plan' },
                    { id: 'iso', label: '3D Iso' },
                    { id: 'south', label: 'Front' },
                    { id: 'east', label: 'Side' },
                  ] as const
                ).map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => applyCameraPreset(cam.id)}
                    className="min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    {cam.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => applyCameraPreset('top')}
                  title="Reset to Top Plan view"
                  aria-label="Reset to Top Plan view"
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              {sortedSurveys.length > 0 && (
                <div className="flex items-center gap-1.5 w-full sm:w-auto sm:flex-1 sm:min-w-[200px] sm:max-w-md">
                  <button
                    type="button"
                    disabled={activeSurveyIdx <= 0}
                    onClick={() =>
                      activeSurveyIdx > 0 &&
                      onSelectSurveyId(sortedSurveys[activeSurveyIdx - 1].id)
                    }
                    aria-label="Previous survey"
                    className="min-h-[34px] min-w-[34px] shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, sortedSurveys.length - 1)}
                    value={Math.max(0, activeSurveyIdx)}
                    onChange={(e) => {
                      const s = sortedSurveys[Number(e.target.value)];
                      if (s) onSelectSurveyId(s.id);
                    }}
                    aria-label="Survey epoch timeline"
                    className="flex-1 min-w-0 accent-sky-600"
                  />
                  <button
                    type="button"
                    disabled={
                      activeSurveyIdx < 0 ||
                      activeSurveyIdx >= sortedSurveys.length - 1
                    }
                    onClick={() =>
                      activeSurveyIdx >= 0 &&
                      activeSurveyIdx < sortedSurveys.length - 1 &&
                      onSelectSurveyId(sortedSurveys[activeSurveyIdx + 1].id)
                    }
                    aria-label="Next survey"
                    className="min-h-[34px] min-w-[34px] shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Row 2: Layer Toggles + Vertical Exaggeration */}
            <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2.5 pt-2 border-t border-slate-200">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 mr-0.5">
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Layers:</span>
                </span>
                {backgroundMaps.length > 1 && onSelectBackgroundMapId ? (
                  <div className="flex flex-wrap items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 gap-1 max-w-full">
                    <button
                      type="button"
                      onClick={() => {
                        setShowBgMapLayer(false);
                        onSelectBackgroundMapId(null);
                      }}
                      className={`min-h-[28px] rounded px-2 text-xs font-semibold transition-colors ${
                        !showBgMapLayer || activeBackgroundMapId === null
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      No BG
                    </button>
                    {backgroundMaps.map((bm, idx) => {
                      const bmId = bm.id || `bg-${idx}`;
                      const isSelectedBg =
                        showBgMapLayer &&
                        activeBackgroundMapId !== null &&
                        (backgroundMap?.id === bmId ||
                          activeBackgroundMapId === bmId ||
                          (!activeBackgroundMapId && idx === 0));
                      return (
                        <button
                          key={bmId}
                          type="button"
                          onClick={() => {
                            setShowBgMapLayer(true);
                            onSelectBackgroundMapId(bmId);
                          }}
                          title={bm.fileName}
                          className={`min-h-[28px] max-w-[140px] truncate rounded px-2 text-xs font-semibold transition-colors ${
                            isSelectedBg
                              ? 'bg-sky-600 text-white'
                              : 'text-slate-700 hover:bg-white'
                          }`}
                        >
                          {bm.name || bm.fileName}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  backgroundMap?.dataUrl && (
                    <button
                      type="button"
                      onClick={() => setShowBgMapLayer((v) => !v)}
                      className={`min-h-[32px] rounded-md border px-2.5 text-xs font-semibold transition-colors ${
                        showBgMapLayer
                          ? 'border-sky-600 bg-sky-50 text-sky-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      BG Map
                    </button>
                  )
                )}
                {(
                  [
                    {
                      label: 'Heatmap',
                      active: heatmap.enabled,
                      onClick: () =>
                        onChangeViewSetting({ heatmapEnabled: !heatmap.enabled }),
                    },
                    {
                      label: '3D Ground',
                      active: show3dSurface,
                      onClick: () =>
                        onChangeViewSetting({ show3dSurface: !show3dSurface }),
                    },
                    {
                      label: 'Zero Plane',
                      active: showZeroPlane,
                      onClick: () =>
                        onChangeViewSetting({ showZeroPlane: !showZeroPlane }),
                    },
                    {
                      label: 'Mesh Lines',
                      active: showWireframe,
                      onClick: () =>
                        onChangeViewSetting({ showWireframe: !showWireframe }),
                    },
                    {
                      label: 'Labels',
                      active: showPointLabels,
                      onClick: () =>
                        onChangeViewSetting({ showPointLabels: !showPointLabels }),
                    },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.label}
                    type="button"
                    onClick={btn.onClick}
                    className={`min-h-[32px] rounded-md border px-2.5 text-xs font-semibold transition-colors ${
                      btn.active
                        ? 'border-sky-600 bg-sky-50 text-sky-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                {show3dSurface && (
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="levelling-surf-opacity"
                      className="font-medium text-slate-600"
                    >
                      Ground{' '}
                      {Math.round(
                        (surfaceOpacity ?? (backgroundMap?.dataUrl ? 0.56 : 0.88)) *
                          100
                      )}
                      %:
                    </label>
                    <input
                      id="levelling-surf-opacity"
                      type="range"
                      min={20}
                      max={95}
                      value={Math.round(
                        (surfaceOpacity ?? (backgroundMap?.dataUrl ? 0.56 : 0.88)) *
                          100
                      )}
                      onChange={(e) =>
                        onChangeViewSetting({
                          surfaceOpacity: Number(e.target.value) / 100,
                        })
                      }
                      className="w-20 accent-sky-600"
                    />
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor="levelling-exag-select"
                    className="font-medium text-slate-600"
                  >
                    Vertical:
                  </label>
                  <select
                    id="levelling-exag-select"
                    value={verticalExaggeration}
                    onChange={(e) =>
                      onChangeViewSetting({
                        verticalExaggeration: Number(e.target.value),
                      })
                    }
                    className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900"
                  >
                    <option value={25}>×25</option>
                    <option value={50}>×50</option>
                    <option value={100}>×100</option>
                    <option value={150}>×150</option>
                    <option value={200}>×200</option>
                    <option value={400}>×400</option>
                    <option value={750}>×750</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

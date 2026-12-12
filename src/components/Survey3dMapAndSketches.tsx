import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Compass,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Link2,
  MapPin,
  Maximize2,
  MoveUpRight,
  Pencil,
  Plus,
  RotateCcw,
  Ruler,
  Sparkles,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  LevellingBackgroundMap,
  LevellingPoint,
  LevellingReferenceLine,
  ProjectSurvey3dData,
  Survey3dPoint,
  Survey3dSetup,
  Survey3dSketch,
  Survey3dStructureLine,
} from '../types/extensometer';
import {
  Survey3dPointDisplacementRow,
  computeStructureLineVectors,
  processSurvey3dSketchFile,
  resolvePointStructureLine,
} from '../utils/survey3dUtils';
import { roundPrecision } from '../utils/calculations';
import { exportSvgAsPng } from '../utils/schematicExport';
import { BackgroundMapAlignerModal } from './BackgroundMapAlignerModal';

interface Survey3dMapAndSketchesProps {
  projectName: string;
  data: ProjectSurvey3dData;
  rows: Survey3dPointDisplacementRow[];
  hiddenPointIds: Set<string>;
  selectedPointId: string | null;
  onSelectPointId: (pointId: string | null) => void;
  onUpdateData: (updater: (prev: ProjectSurvey3dData) => ProjectSurvey3dData) => void;
  onRegisterMapCaptureFn?: (fn: (() => Promise<string | null>) | null) => void;
  onOpenSetupCreator?: () => void;
  onNotify: (message: string) => void;
}

type ViewMode = 'map' | 'sketches';

async function svgToPngDataUrl(svg: SVGSVGElement): Promise<string | null> {
  try {
    const cloned = svg.cloneNode(true) as SVGSVGElement;
    if (!cloned.getAttribute('xmlns')) {
      cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    const vb = svg.viewBox?.baseVal;
    const w = vb && vb.width > 0 ? vb.width : svg.clientWidth || 1000;
    const h = vb && vb.height > 0 ? vb.height : svg.clientHeight || 660;
    cloned.setAttribute('width', String(w));
    cloned.setAttribute('height', String(h));

    const serializer = new XMLSerializer();
    const svgText = serializer.serializeToString(cloned);
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('SVG snapshot error'));
        im.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = w * 2;
      canvas.height = h * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/png');
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

export function Survey3dMapAndSketches({
  projectName,
  data,
  rows,
  hiddenPointIds,
  selectedPointId,
  onSelectPointId,
  onUpdateData,
  onRegisterMapCaptureFn,
  onOpenSetupCreator,
  onNotify,
}: Survey3dMapAndSketchesProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('map');
  const [mapZoomFactor, setMapZoomFactor] = useState<number>(1);
  const [customCenter, setCustomCenter] = useState<{ e: number; n: number } | null>(
    null
  );
  const [sketchZoomPct, setSketchZoomPct] = useState(100);
  const [filterSetupId, setFilterSetupId] = useState<string>('ALL');
  const [activeAssignSetupId, setActiveAssignSetupId] = useState<string>(
    () => data.setups[0]?.id || ''
  );
  const [batchSetName, setBatchSetName] = useState<string>('ALL');
  const [uploadingSketch, setUploadingSketch] = useState(false);
  const [editingSketchId, setEditingSketchId] = useState<string | null>(null);
  const [editSketchName, setEditSketchName] = useState('');
  const [aligningSketchId, setAligningSketchId] = useState<string | null>(null);

  // Structure / Wall Line state
  const [isPickingWallPts, setIsPickingWallPts] = useState(false);
  const [pickWallStep1, setPickWallStep1] = useState<{
    e: number;
    n: number;
    label?: string;
  } | null>(null);
  const [showWallForm, setShowWallForm] = useState(false);
  const [editingWallId, setEditingWallId] = useState<string | null>(null);
  const [wallName, setWallName] = useState('');
  const [wallStartE, setWallStartE] = useState('');
  const [wallStartN, setWallStartN] = useState('');
  const [wallEndE, setWallEndE] = useState('');
  const [wallEndN, setWallEndN] = useState('');
  const [wallColor, setWallColor] = useState('#7C3AED');
  const [wallFlipNormal, setWallFlipNormal] = useState(false);
  const [wallPosLabel, setWallPosLabel] = useState('Into Excavation');
  const [wallNegLabel, setWallNegLabel] = useState('Away from Wall');
  const [wallAssignedSets, setWallAssignedSets] = useState<string[]>([]);
  const [wallAssignedPoints, setWallAssignedPoints] = useState<string[]>([]);

  const sketchInputRef = useRef<HTMLInputElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const suppressNextClickRef = useRef<boolean>(false);
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    baseScale: number;
    startMidWorldE: number;
    startMidWorldN: number;
  } | null>(null);
  const sketchPinchRef = useRef<{
    startDist: number;
    startZoomPct: number;
  } | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCenterE: number;
    startCenterN: number;
    moved: boolean;
  } | null>(null);

  const [svgClientWidth, setSvgClientWidth] = useState<number>(0);

  useEffect(() => {
    const el = svgRef.current;
    if (!el || viewMode !== 'map') return;
    const updateWidth = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setSvgClientWidth(w);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode, data.points.length, data.setups.length]);

  useEffect(() => {
    if (
      activeAssignSetupId &&
      data.setups.some((s) => s.id === activeAssignSetupId)
    ) {
      return;
    }
    setActiveAssignSetupId(data.setups[0]?.id || '');
  }, [data.setups, activeAssignSetupId]);

  useEffect(() => {
    if (!onRegisterMapCaptureFn) return;
    onRegisterMapCaptureFn(async () => {
      if (!svgRef.current) return null;
      return svgToPngDataUrl(svgRef.current);
    });
    return () => onRegisterMapCaptureFn(null);
  }, [onRegisterMapCaptureFn]);

  const setupById = useMemo(() => {
    const m = new Map<string, Survey3dSetup>();
    for (const s of data.setups) m.set(s.id, s);
    return m;
  }, [data.setups]);

  const rowByPointId = useMemo(() => {
    const m = new Map<string, Survey3dPointDisplacementRow>();
    for (const r of rows) m.set(r.point.id, r);
    return m;
  }, [rows]);

  const visiblePoints = useMemo(
    () => data.points.filter((p) => !hiddenPointIds.has(p.id)),
    [data.points, hiddenPointIds]
  );

  const setNames = useMemo(() => {
    const s = new Set<string>();
    for (const p of data.points) s.add(p.setName || 'Prism Group');
    return Array.from(s);
  }, [data.points]);

  const activeSketch: Survey3dSketch | null = useMemo(() => {
    if (data.sketches.length === 0) return null;
    if (data.activeSketchId) {
      const found = data.sketches.find((sk) => sk.id === data.activeSketchId);
      if (found) return found;
    }
    return data.sketches[0];
  }, [data.sketches, data.activeSketchId]);

  const showSketchBackground = data.showSketchBackground ?? true;

  const activeBgSketch: Survey3dSketch | null = useMemo(() => {
    if (!showSketchBackground) return null;
    if (
      activeSketch &&
      activeSketch.georeferenced &&
      activeSketch.worldWidthM &&
      activeSketch.worldHeightM
    ) {
      return activeSketch;
    }
    return null;
  }, [showSketchBackground, activeSketch]);

  const aligningSketch: Survey3dSketch | null = useMemo(
    () =>
      aligningSketchId
        ? data.sketches.find((sk) => sk.id === aligningSketchId) ?? null
        : null,
    [aligningSketchId, data.sketches]
  );

  const structureLines = useMemo(
    () => data.structureLines ?? [],
    [data.structureLines]
  );
  const showStructureLines = data.showStructureLines ?? true;
  const showLateralVectors = data.showLateralVectors ?? true;

  const sketchToBgMap = (sk: Survey3dSketch): LevellingBackgroundMap => ({
    id: sk.id,
    name: sk.name,
    dataUrl: sk.dataUrl,
    fileName: sk.fileName,
    widthPx: sk.widthPx,
    heightPx: sk.heightPx,
    sizeKb: sk.sizeKb,
    minEasting: sk.minEasting ?? 0,
    maxEasting: sk.maxEasting ?? 50,
    minNorthing: sk.minNorthing ?? 0,
    maxNorthing: sk.maxNorthing ?? 50,
    centerEasting: sk.centerEasting,
    centerNorthing: sk.centerNorthing,
    worldWidthM: sk.worldWidthM,
    worldHeightM: sk.worldHeightM,
    rotationDeg: sk.rotationDeg,
    opacity: sk.opacity ?? 0.85,
    contrastBoost: sk.contrastBoost,
    georeferenced: Boolean(sk.georeferenced),
  });

  const alignerPoints: LevellingPoint[] = useMemo(() => {
    const out: LevellingPoint[] = [];
    for (const pt of data.points) {
      const r = rowByPointId.get(pt.id);
      const e = r?.current?.easting ?? pt.baseEasting;
      const n = r?.current?.northing ?? pt.baseNorthing;
      if (e !== null && n !== null && Number.isFinite(e) && Number.isFinite(n)) {
        out.push({
          id: pt.id,
          pointId: pt.pointId,
          setName: pt.setName || 'Prism Group',
          easting: e,
          northing: n,
          initialLevelM: r?.current?.elevation ?? pt.baseElevation,
        });
      }
    }
    for (const st of data.setups) {
      if (Number.isFinite(st.easting) && Number.isFinite(st.northing)) {
        out.push({
          id: `setup-${st.id}`,
          pointId: `▲ ${st.name}`,
          setName: 'Setup Station',
          easting: st.easting,
          northing: st.northing,
          initialLevelM: st.elevation ?? null,
        });
      }
    }
    return out;
  }, [data.points, data.setups, rowByPointId]);

  const alignerRefLines: LevellingReferenceLine[] = useMemo(
    () =>
      structureLines.map((ln) => ({
        id: ln.id,
        label: ln.name,
        startE: ln.startE,
        startN: ln.startN,
        endE: ln.endE,
        endN: ln.endN,
        color: ln.color || '#7C3AED',
      })),
    [structureLines]
  );

  const alignerReferenceMaps: LevellingBackgroundMap[] = useMemo(
    () =>
      data.sketches
        .filter((sk) => sk.georeferenced && sk.worldWidthM && sk.worldHeightM)
        .map(sketchToBgMap),
    [data.sketches]
  );

  const openWallForm = (line?: Survey3dStructureLine) => {
    if (line) {
      setEditingWallId(line.id);
      setWallName(line.name);
      setWallStartE(String(line.startE));
      setWallStartN(String(line.startN));
      setWallEndE(String(line.endE));
      setWallEndN(String(line.endN));
      setWallColor(line.color || '#7C3AED');
      setWallFlipNormal(Boolean(line.flipNormal));
      setWallPosLabel(line.positiveLabel || 'Into Excavation');
      setWallNegLabel(line.negativeLabel || 'Away from Wall');
      setWallAssignedSets(line.assignedSetNames ?? []);
      setWallAssignedPoints(line.assignedPointIds ?? []);
    } else {
      setEditingWallId(null);
      setWallName(`Wall ${structureLines.length + 1}`);
      setWallStartE('');
      setWallStartN('');
      setWallEndE('');
      setWallEndN('');
      setWallColor('#7C3AED');
      setWallFlipNormal(false);
      setWallPosLabel('Into Excavation');
      setWallNegLabel('Away from Wall');
      setWallAssignedSets([]);
      setWallAssignedPoints([]);
    }
    setShowWallForm(true);
  };

  const handlePickWorldCoordForWall = (eVal: number, nVal: number, snapLabel?: string) => {
    const eRounded = roundPrecision(eVal, 3);
    const nRounded = roundPrecision(nVal, 3);
    if (!pickWallStep1) {
      setPickWallStep1({ e: eRounded, n: nRounded, label: snapLabel });
      onNotify(
        snapLabel
          ? `Wall Start snapped to ${snapLabel}. Now tap the End point on the map.`
          : 'Wall Start placed. Now tap the End point on the map.'
      );
      return;
    }
    setEditingWallId(null);
    setWallName(`Wall ${structureLines.length + 1}`);
    setWallStartE(String(pickWallStep1.e));
    setWallStartN(String(pickWallStep1.n));
    setWallEndE(String(eRounded));
    setWallEndN(String(nRounded));
    setWallColor('#7C3AED');
    setWallFlipNormal(false);
    setWallPosLabel('Into Excavation');
    setWallNegLabel('Away from Wall');
    setWallAssignedSets([]);
    setWallAssignedPoints([]);
    setShowWallForm(true);
    setIsPickingWallPts(false);
    setPickWallStep1(null);
    onNotify('Wall endpoints captured — name the wall, assign sets/prisms, and check the +/− direction.');
  };

  const handleSaveWallLine = (ev: React.FormEvent) => {
    ev.preventDefault();
    const sE = Number(wallStartE);
    const sN = Number(wallStartN);
    const eE = Number(wallEndE);
    const eN = Number(wallEndN);
    if (
      !Number.isFinite(sE) ||
      !Number.isFinite(sN) ||
      !Number.isFinite(eE) ||
      !Number.isFinite(eN)
    ) {
      onNotify('Enter valid Start and End Easting/Northing coordinates.');
      return;
    }
    if (Math.hypot(eE - sE, eN - sN) < 0.01) {
      onNotify('Start and End points must be separated by at least 0.01 m.');
      return;
    }

    const nextLine: Survey3dStructureLine = {
      id: editingWallId || `s3d-wall-${Date.now()}`,
      name: wallName.trim() || `Wall ${structureLines.length + 1}`,
      startE: roundPrecision(sE, 4),
      startN: roundPrecision(sN, 4),
      endE: roundPrecision(eE, 4),
      endN: roundPrecision(eN, 4),
      color: wallColor,
      flipNormal: wallFlipNormal,
      positiveLabel: wallPosLabel.trim() || '+ Normal',
      negativeLabel: wallNegLabel.trim() || '− Normal',
      assignedSetNames: wallAssignedSets,
      assignedPointIds: wallAssignedPoints,
    };

    onUpdateData((prev) => {
      const prevLines = prev.structureLines ?? [];
      const updated = editingWallId
        ? prevLines.map((l) => (l.id === editingWallId ? nextLine : l))
        : [...prevLines, nextLine];
      return {
        ...prev,
        structureLines: updated,
        showStructureLines: true,
      };
    });
    setShowWallForm(false);
    setEditingWallId(null);
    onNotify(
      editingWallId
        ? `Updated wall line "${nextLine.name}"`
        : `Added wall line "${nextLine.name}"`
    );
  };

  const toggleWallFlip = (lineId: string) => {
    onUpdateData((prev) => ({
      ...prev,
      structureLines: (prev.structureLines ?? []).map((l) =>
        l.id === lineId ? { ...l, flipNormal: !l.flipNormal } : l
      ),
    }));
  };

  // Helper to resolve assignedSetupIds supporting either setup.id or legacy setup.name matches
  const getPointAssignedSetups = (pt: Survey3dPoint): Survey3dSetup[] => {
    const raw = pt.assignedSetupIds ?? [];
    const matched: Survey3dSetup[] = [];
    const seen = new Set<string>();
    for (const token of raw) {
      const byId = setupById.get(token);
      if (byId && !seen.has(byId.id)) {
        matched.push(byId);
        seen.add(byId.id);
        continue;
      }
      const norm = token.trim().toLowerCase();
      const byName = data.setups.find((s) => s.name.trim().toLowerCase() === norm);
      if (byName && !seen.has(byName.id)) {
        matched.push(byName);
        seen.add(byName.id);
      }
    }
    return matched;
  };

  const togglePointSetup = (pointId: string, setupId: string) => {
    onUpdateData((prev) => ({
      ...prev,
      points: prev.points.map((pt) => {
        if (pt.id !== pointId) return pt;
        const cur = new Set(pt.assignedSetupIds ?? []);
        if (cur.has(setupId)) {
          cur.delete(setupId);
        } else {
          cur.add(setupId);
        }
        return {
          ...pt,
          assignedSetupIds: Array.from(cur),
        };
      }),
    }));
  };

  const handleBatchAssignSetToSetup = (assign: boolean) => {
    if (!activeAssignSetupId) return;
    const setup = setupById.get(activeAssignSetupId);
    if (!setup) return;

    let touched = 0;
    onUpdateData((prev) => ({
      ...prev,
      points: prev.points.map((pt) => {
        if (
          batchSetName !== 'ALL' &&
          (pt.setName || 'Prism Group') !== batchSetName
        ) {
          return pt;
        }
        const cur = new Set(pt.assignedSetupIds ?? []);
        if (assign) {
          if (!cur.has(activeAssignSetupId)) touched++;
          cur.add(activeAssignSetupId);
        } else {
          if (cur.has(activeAssignSetupId)) touched++;
          cur.delete(activeAssignSetupId);
        }
        return {
          ...pt,
          assignedSetupIds: Array.from(cur),
        };
      }),
    }));
    onNotify(
      assign
        ? `Assigned ${touched} prism(s) to ${setup.name}`
        : `Unassigned ${touched} prism(s) from ${setup.name}`
    );
  };

  const handleUploadSketches = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;

    setUploadingSketch(true);
    try {
      const added: Survey3dSketch[] = [];
      for (const file of files) {
        const sk = await processSurvey3dSketchFile(file);
        added.push(sk);
      }
      onUpdateData((prev) => ({
        ...prev,
        sketches: [...prev.sketches, ...added],
        activeSketchId: added[added.length - 1]?.id ?? prev.activeSketchId,
      }));
      setViewMode('sketches');
      onNotify(
        added.length === 1
          ? `Uploaded sketch "${added[0].name}"`
          : `Uploaded ${added.length} survey sketches`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not read sketch file.');
    } finally {
      setUploadingSketch(false);
    }
  };

  // Compute Coordinate Plan Geometry (equal aspect ratio)
  const uiScale =
    svgClientWidth > 0 && svgClientWidth < 760
      ? Math.min(2.2, Math.max(1, 760 / svgClientWidth))
      : 1;
  const markerScale = Math.min(1.65, uiScale);
  const svgW = 960;
  const svgH = 600;
  const pad = { left: 84, right: 34, top: 34, bottom: 58 };
  const innerW = svgW - pad.left - pad.right;
  const innerH = svgH - pad.top - pad.bottom;

  const mapProjection = useMemo(() => {
    const coords: Array<{ e: number; n: number }> = [];
    for (const s of data.setups) {
      if (Number.isFinite(s.easting) && Number.isFinite(s.northing)) {
        coords.push({ e: s.easting, n: s.northing });
      }
    }
    for (const p of visiblePoints) {
      const r = rowByPointId.get(p.id);
      const e = r?.current?.easting ?? p.baseEasting;
      const n = r?.current?.northing ?? p.baseNorthing;
      if (e !== null && n !== null && Number.isFinite(e) && Number.isFinite(n)) {
        coords.push({ e, n });
      }
    }
    if (showStructureLines) {
      for (const ln of structureLines) {
        if (Number.isFinite(ln.startE) && Number.isFinite(ln.startN)) {
          coords.push({ e: ln.startE, n: ln.startN });
        }
        if (Number.isFinite(ln.endE) && Number.isFinite(ln.endN)) {
          coords.push({ e: ln.endE, n: ln.endN });
        }
      }
    }

    if (
      coords.length === 0 &&
      activeBgSketch &&
      activeBgSketch.minEasting !== undefined &&
      activeBgSketch.maxEasting !== undefined &&
      activeBgSketch.minNorthing !== undefined &&
      activeBgSketch.maxNorthing !== undefined
    ) {
      coords.push(
        { e: activeBgSketch.minEasting, n: activeBgSketch.minNorthing },
        { e: activeBgSketch.maxEasting, n: activeBgSketch.maxNorthing }
      );
    }

    if (coords.length === 0) {
      return null;
    }

    let minE = Infinity;
    let maxE = -Infinity;
    let minN = Infinity;
    let maxN = -Infinity;
    for (const c of coords) {
      if (c.e < minE) minE = c.e;
      if (c.e > maxE) maxE = c.e;
      if (c.n < minN) minN = c.n;
      if (c.n > maxN) maxN = c.n;
    }

    const rawSpanE = Math.max(4, maxE - minE);
    const rawSpanN = Math.max(4, maxN - minN);
    const fitMidE = (minE + maxE) / 2;
    const fitMidN = (minN + maxN) / 2;

    const paddedSpanE = rawSpanE * 1.24;
    const paddedSpanN = rawSpanN * 1.24;
    const baseScale = Math.min(innerW / paddedSpanE, innerH / paddedSpanN);
    const scale = baseScale * mapZoomFactor;

    const centerE = customCenter ? customCenter.e : fitMidE;
    const centerN = customCenter ? customCenter.n : fitMidN;

    const viewSpanE = innerW / scale;
    const viewSpanN = innerH / scale;
    const worldMinE = centerE - viewSpanE / 2;
    const worldMaxE = centerE + viewSpanE / 2;
    const worldMinN = centerN - viewSpanN / 2;
    const worldMaxN = centerN + viewSpanN / 2;

    const toPx = (e: number, n: number) => ({
      x: pad.left + (e - worldMinE) * scale,
      y: pad.top + (worldMaxN - n) * scale,
    });

    // Nice scale bar length in metres
    const targetBarM = viewSpanE * 0.18;
    const niceSteps = [0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 250, 500, 1000];
    const scaleBarM =
      niceSteps.find((s) => s >= targetBarM) ?? niceSteps[niceSteps.length - 1];
    const scaleBarPx = scaleBarM * scale;

    return {
      centerE,
      centerN,
      baseScale,
      scale,
      worldMinE,
      worldMaxE,
      worldMinN,
      worldMaxN,
      toPx,
      scaleBarM,
      scaleBarPx,
    };
  }, [
    data.setups,
    visiblePoints,
    rowByPointId,
    structureLines,
    showStructureLines,
    innerW,
    innerH,
    pad.left,
    pad.top,
    mapZoomFactor,
    customCenter,
    activeBgSketch,
  ]);

  const lateralVectorScalePxPerMm = useMemo(() => {
    let maxLat = 0;
    for (const pt of visiblePoints) {
      const r = rowByPointId.get(pt.id);
      if (r?.deltaBaseLateralMm && r.deltaBaseLateralMm > maxLat) {
        maxLat = r.deltaBaseLateralMm;
      }
    }
    if (maxLat < 0.2) return 4;
    return Math.min(8, Math.max(2.2, 42 / maxLat));
  }, [visiblePoints, rowByPointId]);

  // Determine if exactly one setup is selected / isolated for "Fit to View" option
  const singleSelectedSetup: Survey3dSetup | null = useMemo(() => {
    if (filterSetupId !== 'ALL') {
      return setupById.get(filterSetupId) ?? null;
    }
    if (data.setups.length === 1) {
      return data.setups[0];
    }
    return null;
  }, [filterSetupId, setupById, data.setups]);

  const handleFitSetupToView = (setup: Survey3dSetup) => {
    if (!mapProjection) return;
    const targetCoords: Array<{ e: number; n: number }> = [];
    if (Number.isFinite(setup.easting) && Number.isFinite(setup.northing)) {
      targetCoords.push({ e: setup.easting, n: setup.northing });
    }

    const assignedCoords: Array<{ e: number; n: number }> = [];
    for (const pt of visiblePoints) {
      const assigned = getPointAssignedSetups(pt).some((s) => s.id === setup.id);
      if (!assigned) continue;
      const r = rowByPointId.get(pt.id);
      const e = r?.current?.easting ?? pt.baseEasting;
      const n = r?.current?.northing ?? pt.baseNorthing;
      if (e !== null && n !== null && Number.isFinite(e) && Number.isFinite(n)) {
        assignedCoords.push({ e, n });
      }
    }

    if (assignedCoords.length > 0) {
      targetCoords.push(...assignedCoords);
    } else {
      // Fallback: if no prisms are assigned to this setup yet, include all visible prisms
      for (const pt of visiblePoints) {
        const r = rowByPointId.get(pt.id);
        const e = r?.current?.easting ?? pt.baseEasting;
        const n = r?.current?.northing ?? pt.baseNorthing;
        if (e !== null && n !== null && Number.isFinite(e) && Number.isFinite(n)) {
          targetCoords.push({ e, n });
        }
      }
    }

    if (targetCoords.length === 0) return;

    let minE = Infinity;
    let maxE = -Infinity;
    let minN = Infinity;
    let maxN = -Infinity;
    for (const c of targetCoords) {
      if (c.e < minE) minE = c.e;
      if (c.e > maxE) maxE = c.e;
      if (c.n < minN) minN = c.n;
      if (c.n > maxN) maxN = c.n;
    }

    const spanE = Math.max(4, maxE - minE);
    const spanN = Math.max(4, maxN - minN);
    const midE = (minE + maxE) / 2;
    const midN = (minN + maxN) / 2;

    const targetScale = Math.min(innerW / (spanE * 1.24), innerH / (spanN * 1.24));
    const nextZoom = Math.min(
      25,
      Math.max(0.2, targetScale / mapProjection.baseScale)
    );

    setCustomCenter({ e: midE, n: midN });
    setMapZoomFactor(roundPrecision(nextZoom, 3));
    onNotify(
      assignedCoords.length > 0
        ? `Fitted ${setup.name} and ${assignedCoords.length} assigned prism(s) to view`
        : `Fitted ${setup.name} and visible prisms to view`
    );
  };

  const handleFitAlignedSketchToView = (sk: Survey3dSketch) => {
    if (
      !mapProjection ||
      sk.minEasting === undefined ||
      sk.maxEasting === undefined ||
      sk.minNorthing === undefined ||
      sk.maxNorthing === undefined
    ) {
      return;
    }
    const spanE = Math.max(4, sk.maxEasting - sk.minEasting);
    const spanN = Math.max(4, sk.maxNorthing - sk.minNorthing);
    const midE = sk.centerEasting ?? (sk.minEasting + sk.maxEasting) / 2;
    const midN = sk.centerNorthing ?? (sk.minNorthing + sk.maxNorthing) / 2;
    const targetScale = Math.min(innerW / (spanE * 1.12), innerH / (spanN * 1.12));
    const nextZoom = Math.min(
      25,
      Math.max(0.1, targetScale / mapProjection.baseScale)
    );
    setCustomCenter({ e: midE, n: midN });
    setMapZoomFactor(roundPrecision(nextZoom, 3));
  };

  // Attach smooth non-passive mouse wheel zoom on the SVG element
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !mapProjection || viewMode !== 'map') return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const step = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
      setMapZoomFactor((z) => {
        const nextZ = Math.min(25, Math.max(0.2, z * step));
        return roundPrecision(nextZ, 3);
      });
    };
    svgEl.addEventListener('wheel', onWheel, { passive: false });
    return () => svgEl.removeEventListener('wheel', onWheel);
  }, [mapProjection, viewMode]);

  const selectedPoint =
    data.points.find((p) => p.id === selectedPointId) ?? data.points[0] ?? null;

  return (
    <div className="space-y-4">
      <input
        ref={sketchInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.svg,.pdf,image/*,application/pdf"
        multiple
        onChange={handleUploadSketches}
        className="hidden"
      />

      {/* Top Mode & Sketch Upload Bar — Clean, Wrapping, Non-Overlapping */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold transition-colors ${
                viewMode === 'map'
                  ? 'bg-white text-sky-900 border border-sky-200 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Compass className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Point &amp; Setup Map</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('sketches')}
              className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold transition-colors ${
                viewMode === 'sketches'
                  ? 'bg-white text-sky-900 border border-sky-200 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ImageIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Sketches ({data.sketches.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={uploadingSketch}
              onClick={() => sketchInputRef.current?.click()}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3.5 text-xs sm:text-sm font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-60"
            >
              <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {uploadingSketch ? 'Processing Sketch...' : 'Upload Survey Sketch(es)'}
              </span>
            </button>
          </div>
        </div>

        {/* Map View Controls */}
        {viewMode === 'map' && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateData((prev) => ({ ...prev, showPointIds: !prev.showPointIds }))
                }
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  data.showPointIds
                    ? 'border-sky-300 bg-sky-50 text-sky-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {data.showPointIds ? (
                  <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>Point IDs</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateData((prev) => ({ ...prev, showSetupIds: !prev.showSetupIds }))
                }
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  data.showSetupIds
                    ? 'border-sky-300 bg-sky-50 text-sky-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {data.showSetupIds ? (
                  <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>Setup IDs</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateData((prev) => ({
                    ...prev,
                    showSightLines: !prev.showSightLines,
                  }))
                }
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  data.showSightLines
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Sight Lines</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateData((prev) => ({
                    ...prev,
                    showStructureLines: !(prev.showStructureLines ?? true),
                  }))
                }
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  showStructureLines
                    ? 'border-violet-300 bg-violet-50 text-violet-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Ruler className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Wall Lines ({structureLines.length})</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateData((prev) => ({
                    ...prev,
                    showLateralVectors: !(prev.showLateralVectors ?? true),
                  }))
                }
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  showLateralVectors
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <MoveUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Lateral Vectors</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isPickingWallPts) {
                    setIsPickingWallPts(false);
                    setPickWallStep1(null);
                  } else {
                    setIsPickingWallPts(true);
                    setPickWallStep1(null);
                    onNotify('Tap Start point (or prism) on the map for the wall line.');
                  }
                }}
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  isPickingWallPts
                    ? 'border-violet-600 bg-violet-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {isPickingWallPts
                    ? pickWallStep1
                      ? 'Tap End Pt (Cancel)'
                      : 'Tap Start Pt (Cancel)'
                    : 'Draw Wall Line'}
                </span>
              </button>

              {data.setups.length > 0 && (
                <select
                  aria-label="Highlight setup sight lines"
                  value={filterSetupId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setFilterSetupId(nextId);
                    if (nextId !== 'ALL') {
                      setActiveAssignSetupId(nextId);
                    }
                  }}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-sky-600 focus:outline-none"
                >
                  <option value="ALL">All Setups ({data.setups.length})</option>
                  {data.setups.map((st) => (
                    <option key={st.id} value={st.id}>
                      Focus: {st.name}
                    </option>
                  ))}
                </select>
              )}

              {singleSelectedSetup && (
                <button
                  type="button"
                  onClick={() => handleFitSetupToView(singleSelectedSetup)}
                  title={`Fit ${singleSelectedSetup.name} and its prisms to view`}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-sky-400 bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                >
                  <Maximize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Fit {singleSelectedSetup.name} to View</span>
                </button>
              )}

              {data.sketches.length > 0 && (
                <div className="inline-flex items-center gap-1.5">
                  <select
                    aria-label="Background sketch on Point and Setup Map"
                    value={showSketchBackground && activeSketch ? activeSketch.id : '__NONE__'}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__NONE__') {
                        onUpdateData((prev) => ({
                          ...prev,
                          showSketchBackground: false,
                        }));
                        return;
                      }
                      const chosen = data.sketches.find((sk) => sk.id === val);
                      if (!chosen) return;
                      onUpdateData((prev) => ({
                        ...prev,
                        activeSketchId: chosen.id,
                        showSketchBackground: true,
                      }));
                      if (!chosen.georeferenced) {
                        setAligningSketchId(chosen.id);
                      }
                    }}
                    className="min-h-[38px] max-w-[200px] rounded-lg border border-indigo-300 bg-indigo-50/70 px-2.5 text-xs font-semibold text-indigo-950 focus:border-indigo-600 focus:outline-none"
                  >
                    <option value="__NONE__">BG Sketch: Off</option>
                    {data.sketches.map((sk) => (
                      <option key={sk.id} value={sk.id}>
                        BG: {sk.name} {sk.georeferenced ? '(Aligned)' : '(Align 2-Pt)'}
                      </option>
                    ))}
                  </select>

                  {activeSketch && (
                    <button
                      type="button"
                      onClick={() => setAligningSketchId(activeSketch.id)}
                      title="Align sketch to survey points/coordinates using 2 matching points"
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-2.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50"
                    >
                      <Crosshair className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {activeSketch.georeferenced ? 'Re-Align BG' : 'Align Sketch (2-Pt)'}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setMapZoomFactor((z) =>
                    roundPrecision(Math.max(0.2, z / 1.25), 3)
                  )
                }
                title="Zoom out map"
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <ZoomOut className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="text-xs font-mono font-semibold text-slate-600 px-1.5 min-w-[44px] text-center">
                {Math.round(mapZoomFactor * 100)}%
              </span>
              <button
                type="button"
                onClick={() =>
                  setMapZoomFactor((z) =>
                    roundPrecision(Math.min(25, z * 1.25), 3)
                  )
                }
                title="Zoom in map"
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <ZoomIn className="w-4 h-4" aria-hidden="true" />
              </button>
              {(mapZoomFactor !== 1 || customCenter !== null) && (
                <button
                  type="button"
                  onClick={() => {
                    setMapZoomFactor(1);
                    setCustomCenter(null);
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Fit All</span>
                </button>
              )}
              <button
                type="button"
                disabled={!svgRef.current}
                onClick={async () => {
                  if (!svgRef.current) return;
                  const safe = `${projectName}-3D_Surveys_Map`
                    .replace(/[^a-zA-Z0-9_-]+/g, '_')
                    .replace(/_+/g, '_');
                  const res = await exportSvgAsPng(svgRef.current, `${safe}.png`);
                  onNotify(res.message);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Map PNG</span>
              </button>
            </div>

            {activeBgSketch && (
              <div className="w-full flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-indigo-100 bg-indigo-50/40 rounded-lg px-2.5 py-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-indigo-950">
                  <Layers className="w-3.5 h-3.5 text-indigo-700 shrink-0" aria-hidden="true" />
                  <span className="font-bold">{activeBgSketch.name}</span>
                  {activeBgSketch.worldWidthM && activeBgSketch.worldHeightM && (
                    <span className="font-mono text-[11px] text-indigo-700">
                      {activeBgSketch.worldWidthM.toFixed(1)}×{activeBgSketch.worldHeightM.toFixed(1)}m · Rot{' '}
                      {(activeBgSketch.rotationDeg ?? 0) >= 0 ? '+' : ''}
                      {(activeBgSketch.rotationDeg ?? 0).toFixed(1)}°
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                    <span>Opacity {Math.round((activeBgSketch.opacity ?? 0.85) * 100)}%</span>
                    <input
                      type="range"
                      min={15}
                      max={100}
                      step={5}
                      value={Math.round((activeBgSketch.opacity ?? 0.85) * 100)}
                      onChange={(e) => {
                        const pct = Number(e.target.value) / 100;
                        onUpdateData((prev) => ({
                          ...prev,
                          sketches: prev.sketches.map((s) =>
                            s.id === activeBgSketch.id ? { ...s, opacity: pct } : s
                          ),
                        }));
                      }}
                      className="w-20 accent-indigo-600"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateData((prev) => ({
                        ...prev,
                        sketches: prev.sketches.map((s) =>
                          s.id === activeBgSketch.id
                            ? { ...s, contrastBoost: !s.contrastBoost }
                            : s
                        ),
                      }))
                    }
                    className={`min-h-[30px] inline-flex items-center gap-1 rounded-md border px-2 text-[11px] font-semibold ${
                      activeBgSketch.contrastBoost
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                    <span>Boost CAD</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleFitAlignedSketchToView(activeBgSketch)}
                    className="min-h-[30px] inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Maximize2 className="w-3 h-3" aria-hidden="true" />
                    <span>Fit Sketch</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* MODE A: Interactive Coordinate Plan + Easy Point-to-Setup Assignment */}
      {viewMode === 'map' ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {!mapProjection ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-800">
                  No prism coordinates or setup stations added yet.
                </p>
                <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                  Upload a Points coordinates Excel sheet, add Setups &amp; Points in
                  Points, Setups &amp; Data, or load the Example Job above.
                </p>
              </div>
            ) : (
              <div className="bg-slate-50/40" data-no-swipe="true">
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className={`w-full h-auto block select-none bg-white touch-none ${
                    isPickingWallPts
                      ? 'cursor-crosshair'
                      : 'cursor-grab active:cursor-grabbing'
                  }`}
                  role="img"
                  aria-label="3D Surveys Prism and Setup Plan"
                  onClickCapture={(e) => {
                    if (suppressNextClickRef.current) {
                      e.stopPropagation();
                      suppressNextClickRef.current = false;
                    }
                  }}
                  onClick={(e) => {
                    if (!isPickingWallPts || !mapProjection) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width <= 0 || rect.height <= 0) return;
                    const svgX = (e.clientX - rect.left) * (svgW / rect.width);
                    const svgY = (e.clientY - rect.top) * (svgH / rect.height);
                    const worldE =
                      mapProjection.worldMinE + (svgX - pad.left) / mapProjection.scale;
                    const worldN =
                      mapProjection.worldMaxN - (svgY - pad.top) / mapProjection.scale;
                    handlePickWorldCoordForWall(worldE, worldN);
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0 && e.pointerType === 'mouse') return;
                    activePointersRef.current.set(e.pointerId, {
                      x: e.clientX,
                      y: e.clientY,
                    });
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // ignore if unsupported
                    }

                    if (activePointersRef.current.size === 1) {
                      pinchRef.current = null;
                      dragRef.current = {
                        pointerId: e.pointerId,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        startCenterE: mapProjection.centerE,
                        startCenterN: mapProjection.centerN,
                        moved: false,
                      };
                    } else if (activePointersRef.current.size >= 2) {
                      dragRef.current = null;
                      suppressNextClickRef.current = true;
                      const pts = Array.from(activePointersRef.current.values());
                      const p1 = pts[0];
                      const p2 = pts[1];
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.width > 0 && rect.height > 0) {
                        const midClientX = (p1.x + p2.x) / 2;
                        const midClientY = (p1.y + p2.y) / 2;
                        const svgMidX = (midClientX - rect.left) * (svgW / rect.width);
                        const svgMidY = (midClientY - rect.top) * (svgH / rect.height);
                        const startMidWorldE =
                          mapProjection.worldMinE +
                          (svgMidX - pad.left) / mapProjection.scale;
                        const startMidWorldN =
                          mapProjection.worldMaxN -
                          (svgMidY - pad.top) / mapProjection.scale;
                        pinchRef.current = {
                          startDist: Math.max(8, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
                          startZoom: mapZoomFactor,
                          baseScale: mapProjection.baseScale,
                          startMidWorldE,
                          startMidWorldN,
                        };
                      }
                    }
                  }}
                  onPointerMove={(e) => {
                    if (activePointersRef.current.has(e.pointerId)) {
                      activePointersRef.current.set(e.pointerId, {
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }

                    if (activePointersRef.current.size >= 2 && pinchRef.current) {
                      const pts = Array.from(activePointersRef.current.values());
                      const p1 = pts[0];
                      const p2 = pts[1];
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.width <= 0 || rect.height <= 0) return;

                      const curDist = Math.max(8, Math.hypot(p2.x - p1.x, p2.y - p1.y));
                      const nextZoom = Math.min(
                        25,
                        Math.max(
                          0.2,
                          pinchRef.current.startZoom * (curDist / pinchRef.current.startDist)
                        )
                      );
                      const nextScale = pinchRef.current.baseScale * nextZoom;

                      const midClientX = (p1.x + p2.x) / 2;
                      const midClientY = (p1.y + p2.y) / 2;
                      const svgMidX = (midClientX - rect.left) * (svgW / rect.width);
                      const svgMidY = (midClientY - rect.top) * (svgH / rect.height);
                      const offsetFromCenterSvgX = svgMidX - (pad.left + innerW / 2);
                      const offsetFromCenterSvgY = svgMidY - (pad.top + innerH / 2);

                      setMapZoomFactor(roundPrecision(nextZoom, 3));
                      setCustomCenter({
                        e:
                          pinchRef.current.startMidWorldE -
                          offsetFromCenterSvgX / nextScale,
                        n:
                          pinchRef.current.startMidWorldN +
                          offsetFromCenterSvgY / nextScale,
                      });
                      suppressNextClickRef.current = true;
                      return;
                    }

                    const drag = dragRef.current;
                    if (!drag || drag.pointerId !== e.pointerId) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width <= 0 || rect.height <= 0) return;
                    const dxPx = e.clientX - drag.startClientX;
                    const dyPx = e.clientY - drag.startClientY;
                    if (!drag.moved && Math.hypot(dxPx, dyPx) < 5) return;
                    drag.moved = true;
                    suppressNextClickRef.current = true;
                    const svgDx = dxPx * (svgW / rect.width);
                    const svgDy = dyPx * (svgH / rect.height);
                    setCustomCenter({
                      e: drag.startCenterE - svgDx / mapProjection.scale,
                      n: drag.startCenterN + svgDy / mapProjection.scale,
                    });
                  }}
                  onPointerUp={(e) => {
                    activePointersRef.current.delete(e.pointerId);
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }

                    if (activePointersRef.current.size < 2) {
                      pinchRef.current = null;
                    }
                    if (activePointersRef.current.size === 1) {
                      const [remId, remPos] = Array.from(
                        activePointersRef.current.entries()
                      )[0];
                      dragRef.current = {
                        pointerId: remId,
                        startClientX: remPos.x,
                        startClientY: remPos.y,
                        startCenterE: mapProjection.centerE,
                        startCenterN: mapProjection.centerN,
                        moved: true,
                      };
                    } else {
                      dragRef.current = null;
                      window.setTimeout(() => {
                        suppressNextClickRef.current = false;
                      }, 0);
                    }
                  }}
                  onPointerCancel={(e) => {
                    activePointersRef.current.delete(e.pointerId);
                    pinchRef.current = null;
                    dragRef.current = null;
                    suppressNextClickRef.current = false;
                  }}
                >
                  <defs>
                    <clipPath id="s3d-map-plot-clip">
                      <rect
                        x={pad.left}
                        y={pad.top}
                        width={innerW}
                        height={innerH}
                      />
                    </clipPath>
                    <filter id="s3d-cad-contrast">
                      <feComponentTransfer>
                        <feFuncR type="gamma" amplitude="1" exponent="2.2" offset="0" />
                        <feFuncG type="gamma" amplitude="1" exponent="2.2" offset="0" />
                        <feFuncB type="gamma" amplitude="1" exponent="2.2" offset="0" />
                      </feComponentTransfer>
                    </filter>
                  </defs>
                  <rect x={0} y={0} width={svgW} height={svgH} fill="#FFFFFF" />
                  <rect
                    x={pad.left}
                    y={pad.top}
                    width={innerW}
                    height={innerH}
                    fill="#F8FAFC"
                    stroke="#CBD5E1"
                    strokeWidth={1.2}
                  />

                  {/* Aligned Background Sketch clipped to plot frame */}
                  {activeBgSketch &&
                    activeBgSketch.worldWidthM &&
                    activeBgSketch.worldHeightM &&
                    (() => {
                      const cx =
                        activeBgSketch.centerEasting ??
                        ((activeBgSketch.minEasting ?? 0) +
                          (activeBgSketch.maxEasting ?? 0)) /
                          2;
                      const cy =
                        activeBgSketch.centerNorthing ??
                        ((activeBgSketch.minNorthing ?? 0) +
                          (activeBgSketch.maxNorthing ?? 0)) /
                          2;
                      const centerPx = mapProjection.toPx(cx, cy);
                      const imgW = activeBgSketch.worldWidthM * mapProjection.scale;
                      const imgH = activeBgSketch.worldHeightM * mapProjection.scale;
                      const rotDeg = activeBgSketch.rotationDeg ?? 0;
                      const op = activeBgSketch.opacity ?? 0.85;
                      return (
                        <g clipPath="url(#s3d-map-plot-clip)">
                          <image
                            href={activeBgSketch.dataUrl}
                            x={centerPx.x - imgW / 2}
                            y={centerPx.y - imgH / 2}
                            width={imgW}
                            height={imgH}
                            preserveAspectRatio="none"
                            opacity={op}
                            filter={
                              activeBgSketch.contrastBoost
                                ? 'url(#s3d-cad-contrast)'
                                : undefined
                            }
                            transform={
                              Math.abs(rotDeg) > 0.001
                                ? `rotate(${-rotDeg} ${centerPx.x} ${centerPx.y})`
                                : undefined
                            }
                          />
                        </g>
                      );
                    })()}

                    {/* Grid Lines & Axis Coordinates */}
                    {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
                      const gx = pad.left + frac * innerW;
                      const gy = pad.top + frac * innerH;
                      const eVal =
                        mapProjection.worldMinE +
                        frac * (mapProjection.worldMaxE - mapProjection.worldMinE);
                      const nVal =
                        mapProjection.worldMaxN -
                        frac * (mapProjection.worldMaxN - mapProjection.worldMinN);
                      return (
                        <g key={idx}>
                          <line
                            x1={gx}
                            y1={pad.top}
                            x2={gx}
                            y2={pad.top + innerH}
                            stroke="#E2E8F0"
                            strokeOpacity={activeBgSketch ? 0.55 : 1}
                            strokeWidth={1}
                          />
                          <text
                            x={gx}
                            y={pad.top + innerH + 20}
                            textAnchor="middle"
                            fontSize={11 * Math.min(1.5, uiScale)}
                            fill="#475569"
                            fontFamily="ui-monospace, monospace"
                          >
                            {roundPrecision(eVal, 1)}
                          </text>
                          <line
                            x1={pad.left}
                            y1={gy}
                            x2={pad.left + innerW}
                            y2={gy}
                            stroke="#E2E8F0"
                            strokeOpacity={activeBgSketch ? 0.55 : 1}
                            strokeWidth={1}
                          />
                          <text
                            x={pad.left - 8}
                            y={gy + 4}
                            textAnchor="end"
                            fontSize={11 * Math.min(1.5, uiScale)}
                            fill="#475569"
                            fontFamily="ui-monospace, monospace"
                          >
                            {roundPrecision(nVal, 1)}
                          </text>
                        </g>
                      );
                    })}

                    <text
                      x={pad.left + innerW / 2}
                      y={svgH - 12}
                      textAnchor="middle"
                      fontSize={12 * Math.min(1.4, uiScale)}
                      fontWeight={700}
                      fill="#334155"
                    >
                      Easting (m)
                    </text>
                    <text
                      x={18}
                      y={pad.top + innerH / 2}
                      textAnchor="middle"
                      fontSize={12 * Math.min(1.4, uiScale)}
                      fontWeight={700}
                      fill="#334155"
                      transform={`rotate(-90 18 ${pad.top + innerH / 2})`}
                    >
                      Northing (m)
                    </text>

                    {/* North Arrow & Scale Bar (top-right inside plot) */}
                    <g transform={`translate(${pad.left + innerW - 72}, ${pad.top + 16})`}>
                      <rect
                        x={-8}
                        y={-6}
                        width={70}
                        height={58}
                        rx={8}
                        fill="#FFFFFF"
                        fillOpacity={0.92}
                        stroke="#CBD5E1"
                      />
                      <polygon points="27,4 20,22 27,17 34,22" fill="#0F172A" />
                      <text
                        x={27}
                        y={34}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={800}
                        fill="#0F172A"
                      >
                        N
                      </text>
                    </g>

                    {/* Scale Bar bottom-left inside plot */}
                    <g transform={`translate(${pad.left + 14}, ${pad.top + innerH - 26})`}>
                      <rect
                        x={-6}
                        y={-12}
                        width={Math.max(76, mapProjection.scaleBarPx + 14)}
                        height={28}
                        rx={6}
                        fill="#FFFFFF"
                        fillOpacity={0.9}
                        stroke="#CBD5E1"
                      />
                      <line
                        x1={2}
                        y1={6}
                        x2={2 + mapProjection.scaleBarPx}
                        y2={6}
                        stroke="#0F172A"
                        strokeWidth={2.5}
                      />
                      <line x1={2} y1={1} x2={2} y2={11} stroke="#0F172A" strokeWidth={2} />
                      <line
                        x1={2 + mapProjection.scaleBarPx}
                        y1={1}
                        x2={2 + mapProjection.scaleBarPx}
                        y2={11}
                        stroke="#0F172A"
                        strokeWidth={2}
                      />
                      <text
                        x={2 + mapProjection.scaleBarPx / 2}
                        y={-1}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={700}
                        fill="#0F172A"
                      >
                        {mapProjection.scaleBarM} m
                      </text>
                    </g>

                    {/* Sight Lines, Structure Lines, Lateral Vectors, Prisms & Setups clipped inside plot frame */}
                    <g clipPath="url(#s3d-map-plot-clip)">
                      {/* Wall / Structure Reference Lines + (+/-) Normal Direction Indicator */}
                      {showStructureLines &&
                        structureLines.map((line) => {
                          const vec = computeStructureLineVectors(line);
                          if (!vec) return null;
                          const p1 = mapProjection.toPx(line.startE, line.startN);
                          const p2 = mapProjection.toPx(line.endE, line.endN);
                          const midX = (p1.x + p2.x) / 2;
                          const midY = (p1.y + p2.y) / 2;
                          // Normal vector in SVG px (remember SVG Y is inverted relative to Northing)
                          const nxSvg = vec.normalE;
                          const nySvg = -vec.normalN;
                          const arrowLen = 30 * markerScale;
                          const tipX = midX + nxSvg * arrowLen;
                          const tipY = midY + nySvg * arrowLen;
                          // Arrowhead wing vectors
                          const headLen = 8 * markerScale;
                          const ux = -nxSvg;
                          const uy = -nySvg;
                          const px = -nySvg;
                          const py = nxSvg;
                          const ahPts = `${tipX},${tipY} ${tipX + ux * headLen + px * (headLen * 0.55)},${tipY + uy * headLen + py * (headLen * 0.55)} ${tipX + ux * headLen - px * (headLen * 0.55)},${tipY + uy * headLen - py * (headLen * 0.55)}`;

                          const negStubLen = 16 * markerScale;
                          const negX = midX - nxSvg * negStubLen;
                          const negY = midY - nySvg * negStubLen;

                          return (
                            <g key={line.id}>
                              <line
                                x1={p1.x}
                                y1={p1.y}
                                x2={p2.x}
                                y2={p2.y}
                                stroke={line.color || '#7C3AED'}
                                strokeWidth={3.6 * markerScale}
                                strokeLinecap="round"
                                strokeOpacity={0.9}
                              />
                              <circle
                                cx={p1.x}
                                cy={p1.y}
                                r={3.5 * markerScale}
                                fill={line.color || '#7C3AED'}
                                stroke="#FFFFFF"
                                strokeWidth={1.2}
                              />
                              <circle
                                cx={p2.x}
                                cy={p2.y}
                                r={3.5 * markerScale}
                                fill={line.color || '#7C3AED'}
                                stroke="#FFFFFF"
                                strokeWidth={1.2}
                              />
                              {/* Negative side dashed indicator */}
                              <line
                                x1={midX}
                                y1={midY}
                                x2={negX}
                                y2={negY}
                                stroke={line.color || '#7C3AED'}
                                strokeWidth={1.8 * markerScale}
                                strokeDasharray="3 3"
                              />
                              <text
                                x={negX - nxSvg * 9 * uiScale}
                                y={negY - nySvg * 9 * uiScale + 4}
                                textAnchor="middle"
                                fontSize={11 * uiScale}
                                fontWeight={800}
                                stroke="#FFFFFF"
                                strokeWidth={3.5 * uiScale}
                                paintOrder="stroke"
                                fill="#64748B"
                              >
                                −
                              </text>
                              {/* Positive side solid arrow */}
                              <line
                                x1={midX}
                                y1={midY}
                                x2={tipX}
                                y2={tipY}
                                stroke={line.color || '#7C3AED'}
                                strokeWidth={2.4 * markerScale}
                              />
                              <polygon points={ahPts} fill={line.color || '#7C3AED'} />
                              <text
                                x={tipX + nxSvg * 11 * uiScale}
                                y={tipY + nySvg * 11 * uiScale + 4}
                                textAnchor="middle"
                                fontSize={12 * uiScale}
                                fontWeight={900}
                                stroke="#FFFFFF"
                                strokeWidth={3.8 * uiScale}
                                paintOrder="stroke"
                                fill={line.color || '#7C3AED'}
                              >
                                +
                              </text>
                              {/* Wall Name Badge */}
                              <text
                                x={midX}
                                y={midY - 7 * uiScale}
                                textAnchor="middle"
                                fontSize={11.5 * uiScale}
                                fontWeight={800}
                                stroke="#FFFFFF"
                                strokeWidth={4 * uiScale}
                                paintOrder="stroke"
                                fill={line.color || '#7C3AED'}
                              >
                                {line.name}
                              </text>
                            </g>
                          );
                        })}

                      {/* Draft Start Point for 2-tap Wall Picking */}
                      {isPickingWallPts && pickWallStep1 && (() => {
                        const dp = mapProjection.toPx(pickWallStep1.e, pickWallStep1.n);
                        return (
                          <g>
                            <circle
                              cx={dp.x}
                              cy={dp.y}
                              r={10 * markerScale}
                              fill="#7C3AED"
                              fillOpacity={0.25}
                              stroke="#7C3AED"
                              strokeWidth={2 * markerScale}
                            />
                            <text
                              x={dp.x}
                              y={dp.y - 14 * markerScale}
                              textAnchor="middle"
                              fontSize={11.5 * uiScale}
                              fontWeight={800}
                              stroke="#FFFFFF"
                              strokeWidth={3.5 * uiScale}
                              paintOrder="stroke"
                              fill="#7C3AED"
                            >
                              Wall Start
                            </text>
                          </g>
                        );
                      })()}

                      {/* Sight Lines: Setup -> Assigned Prism Points */}
                      {data.showSightLines &&
                        visiblePoints.map((pt) => {
                          const row = rowByPointId.get(pt.id);
                          const ptE = row?.current?.easting ?? pt.baseEasting;
                          const ptN = row?.current?.northing ?? pt.baseNorthing;
                          if (ptE === null || ptN === null) return null;
                          const pPos = mapProjection.toPx(ptE, ptN);
                          const assigned = getPointAssignedSetups(pt);

                          return assigned.map((st) => {
                            if (filterSetupId !== 'ALL' && st.id !== filterSetupId) {
                              return null;
                            }
                            const sPos = mapProjection.toPx(st.easting, st.northing);
                            const isHighlighted =
                              selectedPointId === pt.id || activeAssignSetupId === st.id;
                            return (
                              <line
                                key={`sight-${st.id}-${pt.id}`}
                                x1={sPos.x}
                                y1={sPos.y}
                                x2={pPos.x}
                                y2={pPos.y}
                                stroke={st.color || '#0284C7'}
                                strokeWidth={isHighlighted ? 2.2 : 1.5}
                                strokeDasharray="6 4"
                                strokeOpacity={isHighlighted ? 0.85 : 0.55}
                              />
                            );
                          });
                        })}

                      {/* Lateral Horizontal Displacement Vectors */}
                      {showLateralVectors &&
                        visiblePoints.map((pt) => {
                          const row = rowByPointId.get(pt.id);
                          if (
                            !row ||
                            row.deltaBaseEastingMm === null ||
                            row.deltaBaseNorthingMm === null ||
                            row.deltaBaseLateralMm === null ||
                            row.deltaBaseLateralMm < 0.2
                          ) {
                            return null;
                          }
                          const ptE = row.current?.easting ?? pt.baseEasting;
                          const ptN = row.current?.northing ?? pt.baseNorthing;
                          if (ptE === null || ptN === null) return null;
                          const pos = mapProjection.toPx(ptE, ptN);
                          const dxPx = row.deltaBaseEastingMm * lateralVectorScalePxPerMm;
                          const dyPx = -row.deltaBaseNorthingMm * lateralVectorScalePxPerMm;
                          const len = Math.hypot(dxPx, dyPx);
                          if (len < 3) return null;
                          const ex = pos.x + dxPx;
                          const ey = pos.y + dyPx;
                          const ux = -dxPx / len;
                          const uy = -dyPx / len;
                          const px = -dyPx / len;
                          const py = dxPx / len;
                          const head = 7.5 * markerScale;
                          const tipPts = `${ex},${ey} ${ex + ux * head + px * (head * 0.5)},${ey + uy * head + py * (head * 0.5)} ${ex + ux * head - px * (head * 0.5)},${ey + uy * head - py * (head * 0.5)}`;
                          const vecColor = row.triggerHex || '#D97706';

                          return (
                            <g key={`latvec-${pt.id}`}>
                              <line
                                x1={pos.x}
                                y1={pos.y}
                                x2={ex}
                                y2={ey}
                                stroke={vecColor}
                                strokeWidth={2.5 * markerScale}
                                strokeLinecap="round"
                              />
                              <polygon points={tipPts} fill={vecColor} />
                            </g>
                          );
                        })}

                      {/* Prism Points */}
                      {visiblePoints.map((pt) => {
                        const row = rowByPointId.get(pt.id);
                        const ptE = row?.current?.easting ?? pt.baseEasting;
                        const ptN = row?.current?.northing ?? pt.baseNorthing;
                        if (ptE === null || ptN === null) return null;
                        const pos = mapProjection.toPx(ptE, ptN);
                        const assigned = getPointAssignedSetups(pt);
                        const matchesFilter =
                          filterSetupId === 'ALL' ||
                          assigned.some((s) => s.id === filterSetupId);
                        const isSelected = selectedPointId === pt.id;
                        const color = row?.triggerHex || '#0284C7';
                        const assignedToActiveSetup =
                          Boolean(activeAssignSetupId) &&
                          assigned.some((s) => s.id === activeAssignSetupId);

                        return (
                          <g
                            key={pt.id}
                            style={{ cursor: 'pointer' }}
                            opacity={matchesFilter ? 1 : 0.28}
                            onClick={(e) => {
                              if (isPickingWallPts) {
                                e.stopPropagation();
                                handlePickWorldCoordForWall(ptE, ptN, pt.pointId);
                                return;
                              }
                              onSelectPointId(pt.id);
                            }}
                          >
                            {isSelected && (
                              <circle
                                cx={pos.x}
                                cy={pos.y}
                                r={13 * markerScale}
                                fill="none"
                                stroke="#0F172A"
                                strokeWidth={2.2 * markerScale}
                              />
                            )}
                            {assignedToActiveSetup && !isSelected && (
                              <circle
                                cx={pos.x}
                                cy={pos.y}
                                r={10.5 * markerScale}
                                fill="none"
                                stroke={
                                  setupById.get(activeAssignSetupId)?.color || '#0284C7'
                                }
                                strokeWidth={2 * markerScale}
                              />
                            )}
                            <circle
                              cx={pos.x}
                              cy={pos.y}
                              r={6.5 * markerScale}
                              fill={color}
                              stroke="#FFFFFF"
                              strokeWidth={2 * markerScale}
                            />
                            {data.showPointIds && (
                              <g>
                                <text
                                  x={pos.x + 11 * markerScale}
                                  y={pos.y + 4.5 * markerScale}
                                  fontSize={12.5 * uiScale}
                                  fontWeight={700}
                                  stroke="#FFFFFF"
                                  strokeWidth={4 * uiScale}
                                  paintOrder="stroke"
                                  fill="#0F172A"
                                >
                                  {pt.pointId}
                                </text>
                              </g>
                            )}
                          </g>
                        );
                      })}

                      {/* Total Station Setups (Triangles) */}
                      {data.setups.map((st) => {
                        const pos = mapProjection.toPx(st.easting, st.northing);
                        const dimmed =
                          filterSetupId !== 'ALL' && filterSetupId !== st.id;
                        const isActive = activeAssignSetupId === st.id;
                        const triH = 11 * markerScale;
                        const triW = 10 * markerScale;
                        const tri = `${pos.x},${pos.y - triH} ${pos.x - triW},${
                          pos.y + 8 * markerScale
                        } ${pos.x + triW},${pos.y + 8 * markerScale}`;

                        return (
                          <g
                            key={st.id}
                            style={{ cursor: 'pointer' }}
                            opacity={dimmed ? 0.35 : 1}
                            onClick={() => setActiveAssignSetupId(st.id)}
                          >
                            {isActive && (
                              <circle
                                cx={pos.x}
                                cy={pos.y}
                                r={16 * markerScale}
                                fill="none"
                                stroke={st.color}
                                strokeWidth={2 * markerScale}
                                strokeDasharray="3 2"
                              />
                            )}
                            <polygon
                              points={tri}
                              fill={st.color || '#0284C7'}
                              stroke="#FFFFFF"
                              strokeWidth={2 * markerScale}
                              strokeLinejoin="round"
                            />
                            {data.showSetupIds && (
                              <text
                                x={pos.x}
                                y={pos.y - 16 * markerScale}
                                textAnchor="middle"
                                fontSize={12.5 * uiScale}
                                fontWeight={800}
                                stroke="#FFFFFF"
                                strokeWidth={4 * uiScale}
                                paintOrder="stroke"
                                fill={st.color || '#0F172A'}
                              >
                                {st.name}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </g>
                  </svg>
              </div>
            )}

            {/* Map Legend Strip cleanly underneath SVG */}
            <div className="border-t border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                  <span className="text-sky-600 text-sm leading-none">▲</span>
                  <span>Setup Station ({data.setups.length})</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  <span>Prism Point ({visiblePoints.length} visible)</span>
                </span>
                {data.showSightLines && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-5 border-t-2 border-dashed border-sky-600" />
                    <span>Setup Sight Line</span>
                  </span>
                )}
                {showStructureLines && structureLines.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-violet-900">
                    <span className="inline-block w-5 border-t-[3px] border-violet-600" />
                    <span>Wall Line (+ arrow = +Perp)</span>
                  </span>
                )}
                {showLateralVectors && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
                    <MoveUpRight className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                    <span>Lateral Vector</span>
                  </span>
                )}
              </div>
              <span>
                {isPickingWallPts
                  ? pickWallStep1
                    ? 'Drawing Wall: Tap End point (or prism) on map.'
                    : 'Drawing Wall: Tap Start point (or prism) on map.'
                  : 'Tap any Setup ▲ or Prism ● on the map to assign links below.'}
              </span>
            </div>
          </div>

          {/* Wall / Structure Reference Lines & (+/-) Sign Convention Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <Ruler className="w-4 h-4 text-violet-700" aria-hidden="true" />
                  <span>Structure / Wall Reference Lines ({structureLines.length})</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Define wall/structure directions on the plan, assign Sets or Prisms, and set which side is{' '}
                  <strong>+</strong> vs <strong>−</strong> for perpendicular movement.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPickingWallPts(true);
                    setPickWallStep1(null);
                    onNotify('Tap Start point (or prism) on the map above.');
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-violet-300 bg-violet-50 px-3 text-xs font-semibold text-violet-900 hover:bg-violet-100"
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pick 2 Points on Map</span>
                </button>
                <button
                  type="button"
                  onClick={() => openWallForm()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-700"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Wall Line</span>
                </button>
              </div>
            </div>

            {showWallForm && (
              <form
                onSubmit={handleSaveWallLine}
                className="rounded-xl border border-violet-200 bg-violet-50/40 p-3.5 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Structure / Wall Name
                    </label>
                    <input
                      type="text"
                      value={wallName}
                      onChange={(e) => setWallName(e.target.value)}
                      required
                      placeholder="e.g. North Wall"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Start E (m)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={wallStartE}
                      onChange={(e) => setWallStartE(e.target.value)}
                      required
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Start N (m)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={wallStartN}
                      onChange={(e) => setWallStartN(e.target.value)}
                      required
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      End E (m)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={wallEndE}
                      onChange={(e) => setWallEndE(e.target.value)}
                      required
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      End N (m)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={wallEndN}
                      onChange={(e) => setWallEndN(e.target.value)}
                      required
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                </div>

                {/* User-Defined + / - Sign Convention Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-violet-200/70">
                  <div>
                    <label className="block text-[11px] font-semibold text-emerald-900 mb-1">
                      + Positive Sign Meaning
                    </label>
                    <input
                      type="text"
                      value={wallPosLabel}
                      onChange={(e) => setWallPosLabel(e.target.value)}
                      placeholder="e.g. Into Excavation"
                      className="w-full min-h-[38px] rounded-lg border border-emerald-300 bg-white px-2.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-rose-900 mb-1">
                      − Negative Sign Meaning
                    </label>
                    <input
                      type="text"
                      value={wallNegLabel}
                      onChange={(e) => setWallNegLabel(e.target.value)}
                      placeholder="e.g. Away from Wall"
                      className="w-full min-h-[38px] rounded-lg border border-rose-300 bg-white px-2.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Perpendicular + Direction
                    </label>
                    <button
                      type="button"
                      onClick={() => setWallFlipNormal((v) => !v)}
                      className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-violet-300 bg-white px-2.5 text-xs font-semibold text-violet-900 hover:bg-violet-50"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {wallFlipNormal ? 'Flipped (Left of Start→End)' : 'Default (Right of Start→End)'}
                      </span>
                    </button>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Line Colour
                    </label>
                    <input
                      type="color"
                      value={wallColor}
                      onChange={(e) => setWallColor(e.target.value)}
                      className="w-full h-[38px] rounded-lg border border-slate-300 bg-white p-1"
                    />
                  </div>
                </div>

                {/* Assign Sets / Groups */}
                {setNames.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-xs font-semibold text-slate-700 mr-1">
                      Assign Whole Set(s):
                    </span>
                    {setNames.map((sn) => {
                      const active = wallAssignedSets.includes(sn);
                      return (
                        <button
                          key={sn}
                          type="button"
                          onClick={() =>
                            setWallAssignedSets((prev) =>
                              prev.includes(sn)
                                ? prev.filter((x) => x !== sn)
                                : [...prev, sn]
                            )
                          }
                          className={`min-h-[32px] inline-flex items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${
                            active
                              ? 'border-violet-600 bg-violet-600 text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" aria-hidden="true" />}
                          <span>{sn}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Assign Individual Points */}
                {data.points.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-700 mr-1">
                      Or Specific Prism(s):
                    </span>
                    {data.points.map((pt) => {
                      const active = wallAssignedPoints.includes(pt.id);
                      return (
                        <button
                          key={pt.id}
                          type="button"
                          onClick={() =>
                            setWallAssignedPoints((prev) =>
                              prev.includes(pt.id)
                                ? prev.filter((x) => x !== pt.id)
                                : [...prev, pt.id]
                            )
                          }
                          className={`min-h-[30px] inline-flex items-center gap-1 rounded-lg border px-2 text-xs font-mono font-semibold ${
                            active
                              ? 'border-violet-600 bg-violet-600 text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" aria-hidden="true" />}
                          <span>{pt.pointId}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowWallForm(false);
                      setEditingWallId(null);
                    }}
                    className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[38px] rounded-lg bg-violet-600 px-4 text-xs font-semibold text-white hover:bg-violet-700"
                  >
                    {editingWallId ? 'Update Wall Line' : 'Save Wall Line'}
                  </button>
                </div>
              </form>
            )}

            {structureLines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center text-xs text-slate-600">
                No structure/wall lines yet. Click &ldquo;Pick 2 Points on Map&rdquo; or &ldquo;Add Wall Line&rdquo; to calculate perpendicular movement relative to retaining walls.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {structureLines.map((line) => {
                  const vec = computeStructureLineVectors(line);
                  const linkedPts = data.points.filter(
                    (pt) => resolvePointStructureLine(pt, [line]) !== null
                  );
                  return (
                    <div
                      key={line.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className="inline-block w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: line.color }}
                            />
                            <span className="text-sm font-bold text-slate-900 truncate">
                              {line.name}
                            </span>
                            {vec && (
                              <span className="text-[11px] font-mono text-slate-500">
                                {vec.lengthM}m · +Az {vec.normalAzimuthDeg}°
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-600 mt-0.5">
                            ({line.startE.toFixed(2)}, {line.startN.toFixed(2)}) → ({line.endE.toFixed(2)}, {line.endN.toFixed(2)})
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleWallFlip(line.id)}
                            title="Flip + / − perpendicular direction"
                            className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-white px-2 text-[11px] font-semibold text-violet-900 hover:bg-violet-50"
                          >
                            <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                            <span>Flip +/−</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openWallForm(line)}
                            className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateData((prev) => ({
                                ...prev,
                                structureLines: (prev.structureLines ?? []).filter(
                                  (l) => l.id !== line.id
                                ),
                              }));
                              onNotify(`Removed wall line "${line.name}"`);
                            }}
                            className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-semibold text-emerald-900">
                          + = {line.positiveLabel || '+ Normal'}
                        </span>
                        <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 font-semibold text-rose-900">
                          − = {line.negativeLabel || '− Normal'}
                        </span>
                        <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 text-slate-700 font-semibold">
                          {linkedPts.length} prism(s)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Simple Point-to-Setup Assignment Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  <span>Assign Prisms to Total Station Setups</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tap a prism below (or on the map) and toggle which setups read it, or
                  assign a full Set in one click.
                </p>
              </div>
              {data.setups.length === 0 && onOpenSetupCreator && (
                <button
                  type="button"
                  onClick={onOpenSetupCreator}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add Setup Station</span>
                </button>
              )}
            </div>

            {data.setups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center text-xs sm:text-sm text-slate-600">
                No Setup Stations defined yet. Add your Total Station setups (e.g.
                STN-01, STN-02) in &ldquo;Points, Setups &amp; Data&rdquo; to draw sight
                lines and assign points.
              </div>
            ) : data.points.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center text-xs sm:text-sm text-slate-600">
                Add or upload Prism Points first to assign them to Setups.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Left: Active Setup + Quick Batch Set Assignment */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1.5">
                      1. Select Active Setup
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {data.setups.map((st) => {
                        const count = data.points.filter((pt) =>
                          getPointAssignedSetups(pt).some((s) => s.id === st.id)
                        ).length;
                        const active = activeAssignSetupId === st.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setActiveAssignSetupId(st.id)}
                            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                              active
                                ? 'border-slate-900 bg-white text-slate-900 shadow-2xs'
                                : 'border-slate-200 bg-white/80 text-slate-700 hover:bg-white'
                            }`}
                          >
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: st.color }}
                            />
                            <span>{st.name}</span>
                            <span className="font-mono text-[11px] text-slate-500">
                              ({count})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quick Batch Set -> Active Setup */}
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Quick Batch Assign by Set
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={batchSetName}
                        onChange={(e) => setBatchSetName(e.target.value)}
                        className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800"
                      >
                        <option value="ALL">All Points ({data.points.length})</option>
                        {setNames.map((sn) => (
                          <option key={sn} value={sn}>
                            Set: {sn}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleBatchAssignSetToSetup(true)}
                        className="min-h-[38px] inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Assign to Selected Setup</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBatchAssignSetToSetup(false)}
                        className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>

                  {/* Quick single-tap matrix for Active Setup */}
                  {activeAssignSetupId && (
                    <div className="pt-2 border-t border-slate-200 space-y-1.5">
                      <div className="text-xs font-semibold text-slate-700">
                        Tap prisms read from{' '}
                        <span className="font-bold text-slate-900">
                          {setupById.get(activeAssignSetupId)?.name}
                        </span>
                        :
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {data.points.map((pt) => {
                          const assigned = getPointAssignedSetups(pt).some(
                            (s) => s.id === activeAssignSetupId
                          );
                          return (
                            <button
                              key={pt.id}
                              type="button"
                              onClick={() => togglePointSetup(pt.id, activeAssignSetupId)}
                              className={`min-h-[34px] inline-flex items-center gap-1 rounded-lg border px-2.5 text-xs font-mono font-semibold transition-colors ${
                                assigned
                                  ? 'border-sky-600 bg-sky-600 text-white'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {assigned && <Check className="w-3 h-3" aria-hidden="true" />}
                              <span>{pt.pointId}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right: Selected Prism Point Inspector */}
                {selectedPoint && (
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                          Selected Prism Point
                        </div>
                        <div className="text-sm font-bold text-slate-900 flex items-center gap-2 mt-0.5">
                          <MapPin className="w-4 h-4 text-sky-600" aria-hidden="true" />
                          <span className="font-mono">{selectedPoint.pointId}</span>
                          <span className="text-xs font-normal text-slate-500">
                            ({selectedPoint.setName})
                          </span>
                        </div>
                      </div>
                      <select
                        aria-label="Pick prism point"
                        value={selectedPoint.id}
                        onChange={(e) => onSelectPointId(e.target.value)}
                        className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800"
                      >
                        {data.points.map((pt) => (
                          <option key={pt.id} value={pt.id}>
                            {pt.pointId} · {pt.setName}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-mono">
                      <div>
                        <span className="text-slate-500 block font-sans">Base E</span>
                        <span className="font-semibold text-slate-900">
                          {selectedPoint.baseEasting?.toFixed(4) ?? '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block font-sans">Base N</span>
                        <span className="font-semibold text-slate-900">
                          {selectedPoint.baseNorthing?.toFixed(4) ?? '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block font-sans">Base Elev</span>
                        <span className="font-semibold text-slate-900">
                          {selectedPoint.baseElevation?.toFixed(4) ?? '—'}
                        </span>
                      </div>
                    </div>

                    {(() => {
                      const selRow = rowByPointId.get(selectedPoint.id);
                      if (!selRow) return null;
                      return (
                        <div className="grid grid-cols-2 gap-2 rounded-lg bg-violet-50/50 border border-violet-200 px-3 py-2 text-xs">
                          <div>
                            <span className="text-slate-500 block">Lateral Δ (mm)</span>
                            <span className="font-mono font-bold text-slate-900">
                              {selRow.deltaBaseLateralMm !== null
                                ? `${selRow.deltaBaseLateralMm.toFixed(1)} mm${
                                    selRow.deltaBaseLateralBearingDeg !== null
                                      ? ` @ ${selRow.deltaBaseLateralBearingDeg}°`
                                      : ''
                                  }`
                                : '—'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">
                              Perp Δ{selRow.assignedStructureLine ? ` (${selRow.assignedStructureLine.name})` : ''}
                            </span>
                            <span className="font-mono font-bold text-violet-950">
                              {selRow.deltaBasePerpMm !== null
                                ? `${selRow.deltaBasePerpMm >= 0 ? '+' : ''}${selRow.deltaBasePerpMm.toFixed(1)} mm`
                                : 'Not assigned to wall'}
                            </span>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-slate-700">
                        Setups reading {selectedPoint.pointId}:
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {data.setups.map((st) => {
                          const assigned = getPointAssignedSetups(selectedPoint).some(
                            (s) => s.id === st.id
                          );
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => togglePointSetup(selectedPoint.id, st.id)}
                              className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                                assigned
                                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                                  : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              <span
                                className="inline-block w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: st.color }}
                              />
                              <span>{st.name}</span>
                              {assigned && (
                                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* MODE B: Uploaded Survey Sketches (Multiple Sketches + Optional 2-Point Map Alignment) */
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
          {data.sketches.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center space-y-3">
              <ImageIcon className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
              <div className="text-sm font-bold text-slate-900">
                No previous survey sketches uploaded yet
              </div>
              <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
                Upload hand sketches, total station setup sheets, or previous PDF/photo
                markups (PNG, JPG, WebP, SVG, or Page-1 PDF). View them as-is or align
                any sketch by tapping 2 points/coordinates to show it as a background on
                the Point &amp; Setup Map.
              </p>
              <button
                type="button"
                onClick={() => sketchInputRef.current?.click()}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>Upload Survey Sketch(es)</span>
              </button>
            </div>
          ) : (
            <>
              {/* Sketch Switcher Pills */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Saved Survey Sketches ({data.sketches.length})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSketchZoomPct((z) => Math.max(50, z - 50))}
                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      title="Zoom out sketch"
                    >
                      <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <span className="text-xs font-mono font-semibold text-slate-600 px-1">
                      {sketchZoomPct}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setSketchZoomPct((z) => Math.min(800, z + 50))}
                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      title="Zoom in sketch"
                    >
                      <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    {sketchZoomPct !== 100 && (
                      <button
                        type="button"
                        onClick={() => setSketchZoomPct(100)}
                        className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Fit
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {data.sketches.map((sk) => {
                    const isActive = activeSketch?.id === sk.id;
                    const isEditing = editingSketchId === sk.id;
                    return (
                      <div
                        key={sk.id}
                        className={`inline-flex items-center gap-1 rounded-xl border p-1 transition-colors ${
                          isActive
                            ? 'border-sky-600 bg-sky-50'
                            : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                        }`}
                      >
                        {isEditing ? (
                          <div className="flex items-center gap-1 px-1">
                            <input
                              type="text"
                              value={editSketchName}
                              onChange={(e) => setEditSketchName(e.target.value)}
                              className="min-h-[32px] w-36 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const trimmed = editSketchName.trim();
                                if (trimmed) {
                                  onUpdateData((prev) => ({
                                    ...prev,
                                    sketches: prev.sketches.map((s) =>
                                      s.id === sk.id ? { ...s, name: trimmed } : s
                                    ),
                                  }));
                                }
                                setEditingSketchId(null);
                              }}
                              className="min-h-[32px] rounded-lg bg-sky-600 px-2 text-xs font-semibold text-white"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateData((prev) => ({
                                  ...prev,
                                  activeSketchId: sk.id,
                                }))
                              }
                              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-left ${
                                isActive ? 'text-sky-900' : 'text-slate-700'
                              }`}
                            >
                              <span>{sk.name}</span>
                              {sk.georeferenced && (
                                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                  Aligned
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              title="Rename sketch"
                              onClick={() => {
                                setEditingSketchId(sk.id);
                                setEditSketchName(sk.name);
                              }}
                              className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              title="Delete sketch"
                              onClick={() => {
                                onUpdateData((prev) => {
                                  const remaining = prev.sketches.filter(
                                    (s) => s.id !== sk.id
                                  );
                                  return {
                                    ...prev,
                                    sketches: remaining,
                                    activeSketchId:
                                      prev.activeSketchId === sk.id
                                        ? remaining[0]?.id ?? null
                                        : prev.activeSketchId,
                                  };
                                });
                                onNotify(`Removed sketch "${sk.name}"`);
                              }}
                              className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Active Sketch Viewer */}
              {activeSketch && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
                  <div className="border-b border-slate-200 bg-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <div>
                      <span className="font-bold text-slate-900">{activeSketch.name}</span>{' '}
                      <span className="text-slate-400">·</span>{' '}
                      <span>
                        {activeSketch.widthPx}×{activeSketch.heightPx}px (
                        {activeSketch.sizeKb} KB)
                      </span>
                      {activeSketch.georeferenced && activeSketch.worldWidthM && (
                        <span className="ml-2 font-mono text-[11px] font-semibold text-emerald-700">
                          · Aligned ({activeSketch.worldWidthM.toFixed(1)}×
                          {(activeSketch.worldHeightM ?? 0).toFixed(1)}m, Rot{' '}
                          {(activeSketch.rotationDeg ?? 0) >= 0 ? '+' : ''}
                          {(activeSketch.rotationDeg ?? 0).toFixed(1)}°)
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setAligningSketchId(activeSketch.id)}
                        className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 text-xs font-semibold text-indigo-900 hover:bg-indigo-100"
                      >
                        <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {activeSketch.georeferenced
                            ? 'Re-Align on Map (2-Pt)'
                            : 'Align & Use as Map Background (2-Pt)'}
                        </span>
                      </button>

                      {activeSketch.georeferenced && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateData((prev) => ({
                              ...prev,
                              activeSketchId: activeSketch.id,
                              showSketchBackground: true,
                            }));
                            setViewMode('map');
                          }}
                          className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Show on Point &amp; Setup Map</span>
                        </button>
                      )}

                      <a
                        href={activeSketch.dataUrl}
                        download={`${activeSketch.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.jpg`}
                        className="min-h-[34px] inline-flex items-center gap-1 px-2 font-semibold text-sky-700 hover:text-sky-900"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </a>
                    </div>
                  </div>
                  <div
                    className={`overflow-auto p-3 bg-slate-100/70 max-h-[620px] touch-pan-x touch-pan-y ${
                      sketchZoomPct <= 100 ? 'flex justify-center' : 'block'
                    }`}
                    data-no-swipe="true"
                    onTouchStart={(e) => {
                      if (e.touches.length === 2) {
                        const dx = e.touches[0].clientX - e.touches[1].clientX;
                        const dy = e.touches[0].clientY - e.touches[1].clientY;
                        sketchPinchRef.current = {
                          startDist: Math.max(8, Math.hypot(dx, dy)),
                          startZoomPct: sketchZoomPct,
                        };
                      }
                    }}
                    onTouchMove={(e) => {
                      if (e.touches.length === 2 && sketchPinchRef.current) {
                        const dx = e.touches[0].clientX - e.touches[1].clientX;
                        const dy = e.touches[0].clientY - e.touches[1].clientY;
                        const dist = Math.max(8, Math.hypot(dx, dy));
                        const nextPct = Math.round(
                          Math.min(
                            800,
                            Math.max(
                              50,
                              sketchPinchRef.current.startZoomPct *
                                (dist / sketchPinchRef.current.startDist)
                            )
                          )
                        );
                        setSketchZoomPct(nextPct);
                      }
                    }}
                    onTouchEnd={() => {
                      sketchPinchRef.current = null;
                    }}
                    onTouchCancel={() => {
                      sketchPinchRef.current = null;
                    }}
                  >
                    <img
                      src={activeSketch.dataUrl}
                      alt={activeSketch.name}
                      style={{
                        width: `${sketchZoomPct}%`,
                        maxWidth: sketchZoomPct <= 100 ? '100%' : 'none',
                      }}
                      className="h-auto object-contain rounded-lg border border-slate-200 bg-white shadow-xs"
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {aligningSketch && (
        <BackgroundMapAlignerModal
          key={aligningSketch.id}
          isOpen={true}
          targetMap={sketchToBgMap(aligningSketch)}
          referenceMaps={alignerReferenceMaps}
          points={alignerPoints}
          referenceLines={alignerRefLines}
          title="2-Point Survey Coordinates / Points → Sketch Aligner"
          subtitle="Tap 2 points (or enter Easting/Northing coordinates) on the Survey Grid and tap the matching 2 points on the sketch"
          applyButtonLabel="Apply Alignment & Show on Map"
          onClose={() => setAligningSketchId(null)}
          onApply={(patch, updatedName) => {
            onUpdateData((prev) => ({
              ...prev,
              sketches: prev.sketches.map((sk) =>
                sk.id === aligningSketch.id
                  ? {
                      ...sk,
                      name: updatedName || sk.name,
                      minEasting: patch.minEasting ?? sk.minEasting,
                      maxEasting: patch.maxEasting ?? sk.maxEasting,
                      minNorthing: patch.minNorthing ?? sk.minNorthing,
                      maxNorthing: patch.maxNorthing ?? sk.maxNorthing,
                      centerEasting: patch.centerEasting ?? sk.centerEasting,
                      centerNorthing: patch.centerNorthing ?? sk.centerNorthing,
                      worldWidthM: patch.worldWidthM ?? sk.worldWidthM,
                      worldHeightM: patch.worldHeightM ?? sk.worldHeightM,
                      rotationDeg: patch.rotationDeg ?? sk.rotationDeg,
                      georeferenced: true,
                      opacity: sk.opacity ?? 0.85,
                    }
                  : sk
              ),
              activeSketchId: aligningSketch.id,
              showSketchBackground: true,
            }));
            setAligningSketchId(null);
            setViewMode('map');
            setCustomCenter(null);
            setMapZoomFactor(1);
            onNotify(
              `Aligned "${updatedName || aligningSketch.name}" (${(patch.rotationDeg ?? 0).toFixed(1)}°) onto Point & Setup Map.`
            );
          }}
        />
      )}
    </div>
  );
}

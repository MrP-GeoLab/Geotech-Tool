import { PointerEvent, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crosshair,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  LevellingBackgroundMap,
  LevellingPoint,
  LevellingReferenceLine,
} from '../types/extensometer';
import {
  computeTwoPointMapAlignment,
  mapNormPixelToSiteCoord,
  siteCoordToMapNormPixel,
} from '../utils/levellingUtils';
import { roundPrecision } from '../utils/calculations';

interface BackgroundMapAlignerModalProps {
  isOpen: boolean;
  targetMap: LevellingBackgroundMap;
  referenceMaps: LevellingBackgroundMap[];
  points: LevellingPoint[];
  referenceLines: LevellingReferenceLine[];
  onApply: (patch: Partial<LevellingBackgroundMap>, updatedName?: string) => void;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  applyButtonLabel?: string;
}

type ActiveMarker = 'refA' | 'photoA' | 'refB' | 'photoB';

interface ZoomPanState {
  scale: number;
  tx: number;
  ty: number;
}

const DEFAULT_ZP: ZoomPanState = { scale: 1, tx: 0, ty: 0 };

export function BackgroundMapAlignerModal({
  isOpen,
  targetMap,
  referenceMaps,
  points,
  referenceLines,
  onApply,
  onClose,
  title = '2-Point CAD / Survey Grid → Photo Aligner',
  subtitle = 'Click 2 matching corners (e.g. building corners or road junctions) on both sides — scales uniformly & rotates with zero stretching',
  applyButtonLabel = 'Apply Alignment & Show on 3D Sketch',
}: BackgroundMapAlignerModalProps) {
  const usableReferenceMaps = useMemo(
    () => referenceMaps.filter((m) => m.id !== targetMap.id),
    [referenceMaps, targetMap.id]
  );

  const [layerName, setLayerName] = useState(
    () => targetMap.name || targetMap.fileName.replace(/\.[^/.]+$/, '') || 'Satellite Map'
  );
  const [refSourceId, setRefSourceId] = useState<string>(
    () => usableReferenceMaps[0]?.id || '__grid__'
  );
  const [activeMarker, setActiveMarker] = useState<ActiveMarker>('refA');

  const [refAStrE, setRefAStrE] = useState('');
  const [refAStrN, setRefAStrN] = useState('');
  const [refBStrE, setRefBStrE] = useState('');
  const [refBStrN, setRefBStrN] = useState('');

  const [photoA, setPhotoA] = useState<{ x: number; y: number } | null>(null);
  const [photoB, setPhotoB] = useState<{ x: number; y: number } | null>(null);

  const [refZP, setRefZP] = useState<ZoomPanState>(DEFAULT_ZP);
  const [photoZP, setPhotoZP] = useState<ZoomPanState>(DEFAULT_ZP);

  const refViewportRef = useRef<HTMLDivElement | null>(null);
  const photoViewportRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pane: 'ref' | 'photo';
    startClientX: number;
    startClientY: number;
    startTx: number;
    startTy: number;
    moved: boolean;
  } | null>(null);

  const activeRefMap = useMemo(
    () =>
      refSourceId === '__grid__'
        ? undefined
        : usableReferenceMaps.find((m) => m.id === refSourceId) ?? usableReferenceMaps[0],
    [refSourceId, usableReferenceMaps]
  );

  // Build synthetic bounds if aligning purely against survey points/lines (no CAD background)
  const gridFrameMap = useMemo<LevellingBackgroundMap>(() => {
    if (activeRefMap) return activeRefMap;
    let minE = Infinity;
    let maxE = -Infinity;
    let minN = Infinity;
    let maxN = -Infinity;
    for (const p of points) {
      if (p.easting < minE) minE = p.easting;
      if (p.easting > maxE) maxE = p.easting;
      if (p.northing < minN) minN = p.northing;
      if (p.northing > maxN) maxN = p.northing;
    }
    for (const l of referenceLines) {
      minE = Math.min(minE, l.startE, l.endE);
      maxE = Math.max(maxE, l.startE, l.endE);
      minN = Math.min(minN, l.startN, l.endN);
      maxN = Math.max(maxN, l.startN, l.endN);
    }
    if (!Number.isFinite(minE)) {
      minE = 0;
      maxE = 50;
      minN = 0;
      maxN = 50;
    }
    const span = Math.max(10, maxE - minE, maxN - minN);
    const pad = span * 0.16;
    return {
      id: '__grid__',
      name: 'Survey Grid',
      dataUrl: '',
      fileName: 'Survey Grid',
      widthPx: 800,
      heightPx: 800,
      sizeKb: 0,
      minEasting: minE - pad,
      maxEasting: maxE + pad,
      minNorthing: minN - pad,
      maxNorthing: maxN + pad,
      opacity: 1,
      georeferenced: true,
    };
  }, [activeRefMap, points, referenceLines]);

  const refSiteA = useMemo(() => {
    const e = Number(refAStrE.trim().replace(',', '.'));
    const n = Number(refAStrN.trim().replace(',', '.'));
    return Number.isFinite(e) && Number.isFinite(n) && refAStrE.trim() !== '' && refAStrN.trim() !== ''
      ? { easting: e, northing: n }
      : null;
  }, [refAStrE, refAStrN]);

  const refSiteB = useMemo(() => {
    const e = Number(refBStrE.trim().replace(',', '.'));
    const n = Number(refBStrN.trim().replace(',', '.'));
    return Number.isFinite(e) && Number.isFinite(n) && refBStrE.trim() !== '' && refBStrN.trim() !== ''
      ? { easting: e, northing: n }
      : null;
  }, [refBStrE, refBStrN]);

  const refNormA = useMemo(
    () =>
      refSiteA
        ? siteCoordToMapNormPixel(gridFrameMap, refSiteA.easting, refSiteA.northing)
        : null,
    [gridFrameMap, refSiteA]
  );

  const refNormB = useMemo(
    () =>
      refSiteB
        ? siteCoordToMapNormPixel(gridFrameMap, refSiteB.easting, refSiteB.northing)
        : null,
    [gridFrameMap, refSiteB]
  );

  const alignmentResult = useMemo(() => {
    if (!refSiteA || !refSiteB || !photoA || !photoB) return null;
    return computeTwoPointMapAlignment(
      targetMap,
      photoA,
      refSiteA,
      photoB,
      refSiteB
    );
  }, [targetMap, photoA, photoB, refSiteA, refSiteB]);

  if (!isOpen) return null;

  const refAspect =
    (gridFrameMap.worldWidthM ?? Math.abs(gridFrameMap.maxEasting - gridFrameMap.minEasting)) /
    Math.max(
      0.01,
      gridFrameMap.worldHeightM ?? Math.abs(gridFrameMap.maxNorthing - gridFrameMap.minNorthing)
    );
  const photoAspect = Math.max(1, targetMap.widthPx) / Math.max(1, targetMap.heightPx);

  const updateZoom = (
    setter: React.Dispatch<React.SetStateAction<ZoomPanState>>,
    factor: number
  ) => {
    setter((prev) => {
      const nextScale = Math.max(1, Math.min(6, Number((prev.scale * factor).toFixed(2))));
      if (nextScale === 1) return DEFAULT_ZP;
      return { ...prev, scale: nextScale };
    });
  };

  const handlePanePointerDown = (
    pane: 'ref' | 'photo',
    e: PointerEvent<HTMLDivElement>
  ) => {
    if (e.button !== 0) return;
    const zp = pane === 'ref' ? refZP : photoZP;
    dragStateRef.current = {
      pane,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startTx: zp.tx,
      startTy: zp.ty,
      moved: false,
    };
  };

  const handlePanePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragStateRef.current;
    if (!d) return;
    const dx = e.clientX - d.startClientX;
    const dy = e.clientY - d.startClientY;
    if (Math.hypot(dx, dy) > 5) {
      d.moved = true;
      const setter = d.pane === 'ref' ? setRefZP : setPhotoZP;
      setter((prev) => ({
        ...prev,
        tx: d.startTx + dx,
        ty: d.startTy + dy,
      }));
    }
  };

  const handleSurfaceClick = (
    pane: 'ref' | 'photo',
    e: PointerEvent<HTMLDivElement>,
    surfaceEl: HTMLDivElement | null
  ) => {
    const d = dragStateRef.current;
    dragStateRef.current = null;
    if (d && d.moved) return;
    if (!surfaceEl) return;

    const rect = surfaceEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    if (pane === 'ref') {
      // Snap to nearest point if clicked within ~14px on screen
      let picked: { easting: number; northing: number } | null = null;
      let bestDistPx = 14;
      for (const pt of points) {
        const pn = siteCoordToMapNormPixel(gridFrameMap, pt.easting, pt.northing);
        if (!pn) continue;
        const distPx = Math.hypot(
          (pn.normX - normX) * rect.width,
          (pn.normY - normY) * rect.height
        );
        if (distPx < bestDistPx) {
          bestDistPx = distPx;
          picked = { easting: pt.easting, northing: pt.northing };
        }
      }
      if (!picked) {
        picked = mapNormPixelToSiteCoord(gridFrameMap, normX, normY);
      }
      const eStr = String(roundPrecision(picked.easting, 3));
      const nStr = String(roundPrecision(picked.northing, 3));

      if (activeMarker === 'refB' || activeMarker === 'photoB') {
        setRefBStrE(eStr);
        setRefBStrN(nStr);
        setActiveMarker('photoB');
      } else {
        setRefAStrE(eStr);
        setRefAStrN(nStr);
        setActiveMarker('photoA');
      }
    } else {
      if (activeMarker === 'refB' || activeMarker === 'photoB') {
        setPhotoB({ x: normX, y: normY });
        setActiveMarker(refSiteA ? 'refB' : 'refA');
      } else {
        setPhotoA({ x: normX, y: normY });
        setActiveMarker(refSiteB ? 'photoB' : 'refB');
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-2 sm:p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="two-point-aligner-title"
    >
      <div className="w-full max-w-6xl max-h-[94vh] rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 shrink-0 bg-slate-50">
          <div className="flex items-center gap-2.5 min-w-0">
            <Crosshair className="w-5 h-5 text-sky-700 shrink-0" />
            <div className="min-w-0">
              <h2
                id="two-point-aligner-title"
                className="text-sm sm:text-base font-bold text-slate-900 truncate"
              >
                {title}
              </h2>
              <p className="text-[11px] text-slate-600 truncate">
                {subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="hidden sm:inline text-xs font-semibold text-slate-600">
              Layer Name:
            </label>
            <input
              type="text"
              value={layerName}
              onChange={(e) => setLayerName(e.target.value)}
              placeholder="Google Satellite"
              className="min-h-[36px] w-40 sm:w-48 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close aligner"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Active Step Selector Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  id: 'refA',
                  label: '1. Reference A',
                  done: Boolean(refSiteA),
                  color: 'rose',
                },
                {
                  id: 'photoA',
                  label: '2. Photo A',
                  done: Boolean(photoA),
                  color: 'rose',
                },
                {
                  id: 'refB',
                  label: '3. Reference B',
                  done: Boolean(refSiteB),
                  color: 'sky',
                },
                {
                  id: 'photoB',
                  label: '4. Photo B',
                  done: Boolean(photoB),
                  color: 'sky',
                },
              ] as const
            ).map((step) => {
              const isActive = activeMarker === step.id;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setActiveMarker(step.id)}
                  className={`min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border px-2.5 font-semibold transition-colors ${
                    isActive
                      ? step.color === 'rose'
                        ? 'border-rose-600 bg-rose-50 text-rose-900 ring-1 ring-rose-500'
                        : 'border-sky-600 bg-sky-50 text-sky-900 ring-1 ring-sky-500'
                      : step.done
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      step.color === 'rose' ? 'bg-rose-600' : 'bg-sky-600'
                    }`}
                  />
                  <span>{step.label}</span>
                  {step.done && <Check className="w-3 h-3 text-emerald-700" />}
                </button>
              );
            })}
          </div>

          <span className="text-[11px] font-medium text-slate-500">
            Tip: Zoom in on either view and drag to pan; single tap/click places the active marker.
          </span>
        </div>

        {/* Two-Pane Interactive Canvas Area */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 bg-slate-100/70">
          {/* LEFT PANE: SITE REFERENCE (CAD / SURVEY GRID) */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Site Reference
                </span>
                <select
                  aria-label="Choose coordinate reference source"
                  value={refSourceId}
                  onChange={(e) => {
                    setRefSourceId(e.target.value);
                    setRefZP(DEFAULT_ZP);
                  }}
                  className="min-h-[30px] max-w-[190px] rounded-md border border-slate-300 bg-slate-50 px-2 text-xs font-semibold text-slate-800"
                >
                  {usableReferenceMaps.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name || m.fileName}
                    </option>
                  ))}
                  <option value="__grid__">Survey Points &amp; Lines Only</option>
                </select>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateZoom(setRefZP, 1 / 1.4)}
                  title="Zoom out reference"
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono w-10 text-center text-slate-600">
                  {refZP.scale.toFixed(1)}×
                </span>
                <button
                  type="button"
                  onClick={() => updateZoom(setRefZP, 1.4)}
                  title="Zoom in reference"
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setRefZP(DEFAULT_ZP)}
                  title="Reset zoom"
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div
              onPointerDown={(e) => handlePanePointerDown('ref', e)}
              onPointerMove={handlePanePointerMove}
              onPointerUp={(e) => handleSurfaceClick('ref', e, refViewportRef.current)}
              onPointerCancel={() => {
                dragStateRef.current = null;
              }}
              className="relative h-[300px] sm:h-[360px] w-full overflow-hidden rounded-lg border border-slate-300 bg-slate-50 flex items-center justify-center cursor-crosshair touch-none select-none"
            >
              <div
                ref={refViewportRef}
                style={{
                  aspectRatio: `${Math.max(0.25, Math.min(4, refAspect))}`,
                  maxWidth: '100%',
                  maxHeight: '100%',
                  width: refAspect >= 1 ? '100%' : 'auto',
                  height: refAspect < 1 ? '100%' : 'auto',
                  transform: `translate(${refZP.tx}px, ${refZP.ty}px) scale(${refZP.scale})`,
                  transformOrigin: 'center center',
                }}
                className="relative bg-white border border-slate-200 shadow-2xs"
              >
                {activeRefMap?.dataUrl && (
                  <img
                    src={activeRefMap.dataUrl}
                    alt={activeRefMap.name || 'CAD Reference'}
                    draggable={false}
                    className="w-full h-full object-fill pointer-events-none select-none"
                  />
                )}

                {/* Site Lines + Points SVG Overlay */}
                <svg
                  viewBox="0 0 1000 1000"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  {referenceLines.map((rl) => {
                    const p1 = siteCoordToMapNormPixel(
                      gridFrameMap,
                      rl.startE,
                      rl.startN
                    );
                    const p2 = siteCoordToMapNormPixel(gridFrameMap, rl.endE, rl.endN);
                    if (!p1 || !p2) return null;
                    return (
                      <line
                        key={rl.id}
                        x1={p1.normX * 1000}
                        y1={p1.normY * 1000}
                        x2={p2.normX * 1000}
                        y2={p2.normY * 1000}
                        stroke={rl.color || '#0284C7'}
                        strokeWidth={4 / refZP.scale}
                        strokeOpacity={0.85}
                      />
                    );
                  })}
                  {points.map((pt) => {
                    const pos = siteCoordToMapNormPixel(
                      gridFrameMap,
                      pt.easting,
                      pt.northing
                    );
                    if (!pos) return null;
                    const cx = pos.normX * 1000;
                    const cy = pos.normY * 1000;
                    if (cx < -50 || cx > 1050 || cy < -50 || cy > 1050) return null;
                    return (
                      <g key={pt.id}>
                        <circle
                          cx={cx}
                          cy={cy}
                          r={8 / Math.sqrt(refZP.scale)}
                          fill="#0EA5E9"
                          stroke="#ffffff"
                          strokeWidth={2 / Math.sqrt(refZP.scale)}
                        />
                        <text
                          x={cx + 10 / Math.sqrt(refZP.scale)}
                          y={cy - 8 / Math.sqrt(refZP.scale)}
                          fontSize={22 / Math.sqrt(refZP.scale)}
                          fontWeight="700"
                          fill="#0F172A"
                          stroke="#ffffff"
                          strokeWidth={4 / Math.sqrt(refZP.scale)}
                          paintOrder="stroke"
                        >
                          {pt.pointId}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {/* Marker A */}
                {refNormA && (
                  <div
                    style={{
                      left: `${refNormA.normX * 100}%`,
                      top: `${refNormA.normY * 100}%`,
                      transform: `translate(-50%, -50%) scale(${1 / refZP.scale})`,
                    }}
                    className="pointer-events-none absolute flex items-center justify-center"
                  >
                    <div className="h-5 w-5 rounded-full border-2 border-white bg-rose-600 text-[10px] font-bold text-white flex items-center justify-center shadow-md">
                      A
                    </div>
                  </div>
                )}

                {/* Marker B */}
                {refNormB && (
                  <div
                    style={{
                      left: `${refNormB.normX * 100}%`,
                      top: `${refNormB.normY * 100}%`,
                      transform: `translate(-50%, -50%) scale(${1 / refZP.scale})`,
                    }}
                    className="pointer-events-none absolute flex items-center justify-center"
                  >
                    <div className="h-5 w-5 rounded-full border-2 border-white bg-sky-600 text-[10px] font-bold text-white flex items-center justify-center shadow-md">
                      B
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Reference A & B E/N Inputs + Snap to Point */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-rose-900">Point A Coords</span>
                  {points.length > 0 && (
                    <select
                      aria-label="Snap Reference A to point"
                      value=""
                      onChange={(e) => {
                        const pt = points.find((p) => p.id === e.target.value);
                        if (!pt) return;
                        setRefAStrE(String(pt.easting));
                        setRefAStrN(String(pt.northing));
                      }}
                      className="rounded border border-rose-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-rose-900"
                    >
                      <option value="">Snap to Point...</option>
                      {points.map((pt) => (
                        <option key={pt.id} value={pt.id}>
                          {pt.pointId}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={refAStrE}
                    onChange={(e) => setRefAStrE(e.target.value)}
                    placeholder="Easting A"
                    className="w-full min-h-[30px] rounded border border-rose-200 bg-white px-2 text-[11px] font-mono"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={refAStrN}
                    onChange={(e) => setRefAStrN(e.target.value)}
                    placeholder="Northing A"
                    className="w-full min-h-[30px] rounded border border-rose-200 bg-white px-2 text-[11px] font-mono"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-sky-900">Point B Coords</span>
                  {points.length > 0 && (
                    <select
                      aria-label="Snap Reference B to point"
                      value=""
                      onChange={(e) => {
                        const pt = points.find((p) => p.id === e.target.value);
                        if (!pt) return;
                        setRefBStrE(String(pt.easting));
                        setRefBStrN(String(pt.northing));
                      }}
                      className="rounded border border-sky-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-sky-900"
                    >
                      <option value="">Snap to Point...</option>
                      {points.map((pt) => (
                        <option key={pt.id} value={pt.id}>
                          {pt.pointId}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={refBStrE}
                    onChange={(e) => setRefBStrE(e.target.value)}
                    placeholder="Easting B"
                    className="w-full min-h-[30px] rounded border border-sky-200 bg-white px-2 text-[11px] font-mono"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={refBStrN}
                    onChange={(e) => setRefBStrN(e.target.value)}
                    placeholder="Northing B"
                    className="w-full min-h-[30px] rounded border border-sky-200 bg-white px-2 text-[11px] font-mono"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT PANE: PHOTO / GOOGLE MAPS TO ALIGN */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Target Photo / Map
                </span>
                <span className="ml-2 text-[11px] font-mono text-slate-500 truncate">
                  {targetMap.fileName} ({targetMap.widthPx}×{targetMap.heightPx})
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateZoom(setPhotoZP, 1 / 1.4)}
                  title="Zoom out photo"
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono w-10 text-center text-slate-600">
                  {photoZP.scale.toFixed(1)}×
                </span>
                <button
                  type="button"
                  onClick={() => updateZoom(setPhotoZP, 1.4)}
                  title="Zoom in photo"
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoZP(DEFAULT_ZP)}
                  title="Reset zoom"
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div
              onPointerDown={(e) => handlePanePointerDown('photo', e)}
              onPointerMove={handlePanePointerMove}
              onPointerUp={(e) => handleSurfaceClick('photo', e, photoViewportRef.current)}
              onPointerCancel={() => {
                dragStateRef.current = null;
              }}
              className="relative h-[300px] sm:h-[360px] w-full overflow-hidden rounded-lg border border-slate-300 bg-slate-900/5 flex items-center justify-center cursor-crosshair touch-none select-none"
            >
              <div
                ref={photoViewportRef}
                style={{
                  aspectRatio: `${photoAspect}`,
                  maxWidth: '100%',
                  maxHeight: '100%',
                  width: photoAspect >= 1 ? '100%' : 'auto',
                  height: photoAspect < 1 ? '100%' : 'auto',
                  transform: `translate(${photoZP.tx}px, ${photoZP.ty}px) scale(${photoZP.scale})`,
                  transformOrigin: 'center center',
                }}
                className="relative bg-white shadow-2xs"
              >
                <img
                  src={targetMap.dataUrl}
                  alt={targetMap.fileName}
                  draggable={false}
                  className="w-full h-full object-fill pointer-events-none select-none"
                />

                {photoA && (
                  <div
                    style={{
                      left: `${photoA.x * 100}%`,
                      top: `${photoA.y * 100}%`,
                      transform: `translate(-50%, -50%) scale(${1 / photoZP.scale})`,
                    }}
                    className="pointer-events-none absolute flex items-center justify-center"
                  >
                    <div className="h-5 w-5 rounded-full border-2 border-white bg-rose-600 text-[10px] font-bold text-white flex items-center justify-center shadow-md">
                      A
                    </div>
                  </div>
                )}

                {photoB && (
                  <div
                    style={{
                      left: `${photoB.x * 100}%`,
                      top: `${photoB.y * 100}%`,
                      transform: `translate(-50%, -50%) scale(${1 / photoZP.scale})`,
                    }}
                    className="pointer-events-none absolute flex items-center justify-center"
                  >
                    <div className="h-5 w-5 rounded-full border-2 border-white bg-sky-600 text-[10px] font-bold text-white flex items-center justify-center shadow-md">
                      B
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Alignment Live Readout */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              {alignmentResult ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-900">
                  <span className="font-bold">Alignment Computed (0% Stretch):</span>
                  <span className="font-mono text-[11px]">
                    {alignmentResult.worldWidthM.toFixed(1)} m ×{' '}
                    {alignmentResult.worldHeightM.toFixed(1)} m · Rot{' '}
                    {alignmentResult.rotationDeg >= 0 ? '+' : ''}
                    {alignmentResult.rotationDeg.toFixed(2)}° ·{' '}
                    {alignmentResult.scaleMPerPx.toFixed(3)} m/px
                  </span>
                </div>
              ) : (
                <p className="text-slate-600">
                  Pick matching <strong>Point A</strong> and <strong>Point B</strong> on
                  both panes (spread apart across the site for highest accuracy).
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setRefAStrE('');
              setRefAStrN('');
              setRefBStrE('');
              setRefBStrN('');
              setPhotoA(null);
              setPhotoB(null);
              setActiveMarker('refA');
            }}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Clear Points</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!alignmentResult}
              onClick={() => {
                if (!alignmentResult) return;
                onApply(alignmentResult.patch, layerName.trim() || undefined);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 disabled:bg-slate-300"
            >
              <Check className="w-4 h-4" />
              <span>{applyButtonLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

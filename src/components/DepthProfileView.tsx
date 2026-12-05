import { useEffect, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import {
  Borehole,
  DeltaUnit,
  ReadingUnit,
} from '../types/extensometer';
import {
  computePointDelta,
  computeSessionOffsets,
  findMagnetValue,
  formatDateTimeShort,
  formatDelta,
  formatReadingNumber,
  getAdjustedPointValue,
  getUnifiedMagnetLabels,
  roundPrecision,
  sortReadingsChronologically,
} from '../utils/calculations';
import {
  MAX_SCHEMATIC_ZOOM,
  MIN_SCHEMATIC_ZOOM,
  usePinchZoom,
} from '../hooks/usePinchZoom';

interface DepthProfileViewProps {
  borehole: Borehole;
  unit: ReadingUnit;
  deltaUnit: DeltaUnit;
}

export function DepthProfileView({
  borehole,
  unit,
  deltaUnit,
}: DepthProfileViewProps) {
  const sorted = sortReadingsChronologically(borehole.readings);
  const [selectedSurveyIdx, setSelectedSurveyIdx] = useState<number>(() =>
    Math.max(0, sorted.length - 1)
  );
  const [compareMode, setCompareMode] = useState<'prev' | 'base'>('prev');
  const [rangeMode, setRangeMode] = useState<'surface' | 'focus'>('surface');
  const [hoveredPoint, setHoveredPoint] = useState<string | null>(null);

  useEffect(() => {
    setSelectedSurveyIdx(Math.max(0, sorted.length - 1));
  }, [borehole.id, sorted.length]);

  const { zoom, setZoom, resetZoom, viewportRef } = usePinchZoom(sorted.length > 0);

  if (sorted.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center">
        <h3 className="text-base font-semibold text-slate-900">
          No depth profile data available
        </h3>
        <p className="mt-1.5 text-sm text-slate-600">
          Log or import at least one reading for {borehole.name} to visualize the borehole
          casing and magnet depth profile.
        </p>
      </div>
    );
  }

  const inst = borehole.installation;
  const tocAboveGl = inst?.tocAboveGl ?? 0;
  const hasTocAboveGround = tocAboveGl > 0;
  const glMaod = inst?.groundLevelMaod ?? null;
  const installedCasingLengthFromToc =
    inst?.casingBottomDepth !== null && inst?.casingBottomDepth !== undefined
      ? inst.casingBottomDepth + tocAboveGl
      : null;

  const offsets = computeSessionOffsets(sorted);
  const safeIdx = Math.min(selectedSurveyIdx, sorted.length - 1);
  const activeSurvey = sorted[safeIdx];
  const prevSurvey = safeIdx > 0 ? sorted[safeIdx - 1] : undefined;
  const baseSurvey = sorted[0];

  const activeOff = offsets.get(activeSurvey.id)?.cumulativeOffset ?? 0;
  const prevOff = prevSurvey ? offsets.get(prevSurvey.id)?.cumulativeOffset ?? 0 : 0;
  const baseOff = offsets.get(baseSurvey.id)?.cumulativeOffset ?? 0;

  const magnetLabels = getUnifiedMagnetLabels(sorted);
  const points: {
    key: string;
    label: string;
    kind: 'casing' | 'datum' | 'magnet';
    depth: number | null;
    delta: number | null;
  }[] = [];

  if (sorted.some((r) => r.casingDepth !== null)) {
    const curAdj = getAdjustedPointValue(activeSurvey.casingDepth, activeOff);
    const prvAdj = getAdjustedPointValue(prevSurvey?.casingDepth ?? null, prevOff);
    const basAdj = getAdjustedPointValue(baseSurvey.casingDepth, baseOff);
    const d = computePointDelta(curAdj, prvAdj, basAdj);
    points.push({
      key: 'casing',
      label: 'Casing Depth',
      kind: 'casing',
      depth: curAdj ?? prvAdj ?? basAdj,
      delta: compareMode === 'prev' ? d.deltaPrev : d.deltaBase,
    });
  }

  if (sorted.some((r) => (r.datum ?? null) !== null)) {
    const curAdj = getAdjustedPointValue(activeSurvey.datum ?? null, activeOff);
    const prvAdj = getAdjustedPointValue(prevSurvey?.datum ?? null, prevOff);
    const basAdj = getAdjustedPointValue(baseSurvey.datum ?? null, baseOff);
    const d = computePointDelta(curAdj, prvAdj, basAdj);
    points.push({
      key: 'datum',
      label: 'Datum',
      kind: 'datum',
      depth: curAdj ?? prvAdj ?? basAdj,
      delta: compareMode === 'prev' ? d.deltaPrev : d.deltaBase,
    });
  }

  for (const label of magnetLabels) {
    const curAdj = getAdjustedPointValue(findMagnetValue(activeSurvey, label), activeOff);
    const prvAdj = getAdjustedPointValue(findMagnetValue(prevSurvey, label), prevOff);
    const basAdj = getAdjustedPointValue(findMagnetValue(baseSurvey, label), baseOff);
    const d = computePointDelta(curAdj, prvAdj, basAdj);
    points.push({
      key: `mag-${label}`,
      label,
      kind: 'magnet',
      depth: curAdj ?? prvAdj ?? basAdj,
      delta: compareMode === 'prev' ? d.deltaPrev : d.deltaBase,
    });
  }

  const validPoints = points
    .filter((p): p is typeof p & { depth: number } => p.depth !== null)
    .sort((a, b) => a.depth - b.depth);

  const datumPoint = validPoints.find((p) => p.kind === 'datum') ?? null;
  const casingPoint = validPoints.find((p) => p.kind === 'casing') ?? null;
  const magnetDepths = validPoints
    .filter((p) => p.kind === 'magnet')
    .map((p) => p.depth);
  const maxMagnetDepth = magnetDepths.length > 0 ? Math.max(...magnetDepths) : 0;
  const defaultCasingMargin =
    unit === 'm' ? 0.5 : roundPrecision(0.5 / 0.3048, 3);

  let effectiveCasingBottom: number | null = null;
  let isDefaultedCasingBottom = false;

  if (installedCasingLengthFromToc !== null) {
    effectiveCasingBottom = installedCasingLengthFromToc;
  } else if (
    borehole.importedCasingBottomDepth !== null &&
    borehole.importedCasingBottomDepth !== undefined &&
    borehole.importedCasingBottomDepth > 0
  ) {
    effectiveCasingBottom = borehole.importedCasingBottomDepth;
  } else if (
    casingPoint &&
    casingPoint.depth > 0 &&
    (datumPoint === null || casingPoint.depth >= datumPoint.depth)
  ) {
    effectiveCasingBottom = casingPoint.depth;
  } else if (datumPoint && datumPoint.depth > 0) {
    effectiveCasingBottom = roundPrecision(
      datumPoint.depth + defaultCasingMargin,
      3
    );
    isDefaultedCasingBottom = true;
  } else if (maxMagnetDepth > 0) {
    effectiveCasingBottom = roundPrecision(
      maxMagnetDepth + defaultCasingMargin,
      3
    );
    isDefaultedCasingBottom = true;
  }

  const validDepths = validPoints.map((p) => p.depth);
  const rawMin = validDepths.length > 0 ? Math.min(...validDepths) : 0;
  const rawMax = Math.max(
    validDepths.length > 0 ? Math.max(...validDepths) : 10,
    effectiveCasingBottom ?? 0,
    1
  );
  const span = Math.max(rawMax - rawMin, 1);

  const minDepth =
    rangeMode === 'focus' ? Math.max(0, roundPrecision(rawMin - span * 0.12, 2)) : 0;
  const maxDepth =
    rangeMode === 'focus'
      ? roundPrecision(Math.max(rawMax, effectiveCasingBottom ?? rawMax) + span * 0.12, 2)
      : Math.max(rawMax * 1.1, 1);
  const depthSpan = Math.max(maxDepth - minDepth, 0.5);

  const validDeltas = points.map((p) => (p.delta !== null ? Math.abs(p.delta) : 0));
  const maxAbsDelta = Math.max(...validDeltas, unit === 'm' ? 0.001 : 0.005);

  // Reserve a visible above-ground stick-up header band in From 0 surface mode
  // even when TOC stick-up height is unspecified, so casing visually rises above GL
  const showAboveGroundCasing = rangeMode === 'surface';
  const stickupBannerHeight = showAboveGroundCasing ? 32 : 0;
  const svgWidth = 860;
  const topPad = 46 + stickupBannerHeight;
  const bottomPad = 44;
  const baseUsableHeight = 360;
  const usableHeight = baseUsableHeight * zoom;
  const svgHeight = topPad + bottomPad + usableHeight;

  const boreholeX = 165;
  const zeroBarX = 560;
  const barHalfWidth = 165;

  const depthToY = (depth: number) =>
    topPad + ((depth - minDepth) / depthSpan) * usableHeight;

  // Ground Level line sits at depth = tocAboveGl when specified, or at topPad when unspecified
  // Either way, draw the PVC casing pipe extending above GL for visual clarity
  const rawGlY = hasTocAboveGround ? depthToY(tocAboveGl) : topPad;
  const tocPipeTopY = showAboveGroundCasing
    ? hasTocAboveGround
      ? Math.min(topPad, rawGlY - Math.max(26, rawGlY - topPad))
      : topPad - 26
    : topPad;
  const glLineY = showAboveGroundCasing
    ? hasTocAboveGround
      ? Math.max(rawGlY, tocPipeTopY + 26)
      : topPad
    : topPad;

  const plotHeaderY = Math.min(topPad, tocPipeTopY) - 12;

  const casingBottomY =
    effectiveCasingBottom !== null
      ? Math.min(depthToY(effectiveCasingBottom), topPad + usableHeight)
      : topPad + usableHeight;

  const deltaToBarWidth = (delta: number) => (delta / maxAbsDelta) * barHalfWidth;

  // Anti-overlap vertical relaxation so closely spaced magnets never collide
  const minLabelGap = 19;
  const positionedPoints: Array<
    (typeof validPoints)[number] & { trueY: number; displayY: number }
  > = [];

  for (const pt of validPoints) {
    const trueY = depthToY(pt.depth);
    let displayY = trueY;
    if (positionedPoints.length > 0) {
      const prev = positionedPoints[positionedPoints.length - 1];
      if (displayY - prev.displayY < minLabelGap) {
        displayY = prev.displayY + minLabelGap;
      }
    }
    positionedPoints.push({ ...pt, trueY, displayY });
  }

  const lastDisplayY =
    positionedPoints.length > 0
      ? positionedPoints[positionedPoints.length - 1].displayY
      : 0;

  // If a "Casing Depth" survey point already sits at the casing bottom, don't draw a duplicate "Casing Bottom" label
  const casingPointMatchesBottom = Boolean(
    casingPoint &&
      effectiveCasingBottom !== null &&
      Math.abs(effectiveCasingBottom - casingPoint.depth) <= 0.1
  );
  const showSeparateCasingBottomLabel =
    effectiveCasingBottom !== null && !casingPointMatchesBottom;

  const casingBottomLabelY = showSeparateCasingBottomLabel
    ? Math.max(
        casingBottomY + 12,
        lastDisplayY > 0 ? lastDisplayY + minLabelGap : casingBottomY + 12
      )
    : casingBottomY;

  const effectiveSvgHeight = Math.max(
    svgHeight,
    lastDisplayY + bottomPad,
    casingBottomLabelY + bottomPad
  );

  // Choose clean grid step based on zoomed height
  const targetTickCount = Math.min(24, Math.max(4, Math.round(5 * zoom)));
  const rawStep = depthSpan / targetTickCount;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceStep =
    norm <= 1.5 ? mag : norm <= 3.5 ? 2 * mag : norm <= 7.5 ? 5 * mag : 10 * mag;

  const gridDepths: number[] = [];
  const firstTick = Math.ceil(minDepth / niceStep) * niceStep;
  for (let d = firstTick; d <= maxDepth + 1e-6; d += niceStep) {
    if (showAboveGroundCasing && d < tocAboveGl + 0.05) {
      continue;
    }
    gridDepths.push(roundPrecision(d, 3));
  }

  return (
    <div className="space-y-4">
      {/* Survey & Comparison Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <label className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-600">
            Survey
          </label>
          <select
            value={safeIdx}
            onChange={(e) => setSelectedSurveyIdx(Number(e.target.value))}
            className="min-h-[44px] flex-1 sm:flex-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none"
          >
            {sorted.map((s, idx) => (
              <option key={s.id} value={idx}>
                #{idx + 1} · {formatDateTimeShort(s.timestamp)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setCompareMode('prev')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                compareMode === 'prev'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Δ vs Previous
            </button>
            <button
              type="button"
              onClick={() => setCompareMode('base')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                compareMode === 'base'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Δ vs Baseline (#1)
            </button>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setRangeMode('surface')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                rangeMode === 'surface'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              From 0 {unit}
            </button>
            <button
              type="button"
              onClick={() => setRangeMode('focus')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                rangeMode === 'focus'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Focus Magnets
            </button>
          </div>
        </div>
      </div>

      {/* Main Schematic + Displacement Chart */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Borehole Depth &amp; Displacement Profile · {borehole.name}
            </h3>
            <p className="text-sm text-slate-600 mt-0.5">
              {sorted.length === 1
                ? 'Baseline survey (#1) — add or import a 2nd survey to plot Δ displacement bars'
                : `${compareMode === 'prev' ? 'Incremental' : 'Cumulative'} displacement bars · Scale max ±${formatDelta(maxAbsDelta, unit, deltaUnit).replace('+', '')}`}
              {effectiveCasingBottom !== null &&
                ` · Casing bottom ${effectiveCasingBottom.toFixed(3)} ${unit}${
                  isDefaultedCasingBottom
                    ? datumPoint
                      ? ` (default Datum + 0.5m)`
                      : ' (default)'
                    : ''
                }`}
              {hasTocAboveGround &&
                ` · Casing stick-up +${tocAboveGl.toFixed(3)} ${unit} above GL (from MagEx Installation)`}
              {glMaod !== null && ` · GL ${glMaod.toFixed(2)} ${unit === 'm' ? 'mAOD' : 'ftAOD'}`}
            </p>
          </div>

          {/* Zoom Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setZoom((z) => z - 0.5)}
              disabled={zoom <= MIN_SCHEMATIC_ZOOM}
              aria-label="Zoom out depth profile"
              title="Zoom out"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ZoomOut className="w-4 h-4" />
            </button>

            <input
              type="range"
              min={MIN_SCHEMATIC_ZOOM}
              max={MAX_SCHEMATIC_ZOOM}
              step={0.25}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              aria-label="Depth zoom level"
              className="w-28 sm:w-32 accent-sky-600 cursor-pointer"
            />

            <span className="w-12 text-center text-sm font-mono tabular-nums font-medium text-slate-700">
              {Math.round(zoom * 100)}%
            </span>

            <button
              type="button"
              onClick={() => setZoom((z) => z + 0.5)}
              disabled={zoom >= MAX_SCHEMATIC_ZOOM}
              aria-label="Zoom in depth profile"
              title="Zoom in"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ZoomIn className="w-4 h-4" />
            </button>

            {zoom > 1 && (
              <button
                type="button"
                onClick={resetZoom}
                title="Reset zoom"
                aria-label="Reset zoom"
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Scrollable & Pinch-Zoomable Chart Viewport */}
        <div
          ref={viewportRef}
          data-no-swipe="true"
          style={{ touchAction: 'pan-x pan-y' }}
          className="max-h-[540px] overflow-auto rounded-md border border-slate-100 bg-slate-50/30"
        >
          <svg
            viewBox={`0 0 ${svgWidth} ${effectiveSvgHeight}`}
            className="w-full min-w-[660px] h-auto select-none"
            role="img"
            aria-label={`Borehole depth and displacement diagram for ${borehole.name}`}
          >
            {/* Above-ground sky/air strip & Ground shading in surface mode */}
            {showAboveGroundCasing ? (
              <>
                <rect
                  x={60}
                  y={tocPipeTopY}
                  width={svgWidth - 90}
                  height={Math.max(glLineY - tocPipeTopY, 12)}
                  fill="#F0F9FF"
                  fillOpacity="0.65"
                />
                <rect
                  x={60}
                  y={glLineY}
                  width={svgWidth - 90}
                  height={Math.max(effectiveSvgHeight - glLineY - bottomPad, 20)}
                  fill="#F8FAFC"
                  fillOpacity="0.4"
                />
                {/* Top of Casing Line */}
                <line
                  x1={boreholeX - 16}
                  y1={tocPipeTopY}
                  x2={boreholeX + 48}
                  y2={tocPipeTopY}
                  stroke="#0F172A"
                  strokeWidth="1.5"
                />
                <text
                  x={boreholeX - 22}
                  y={tocPipeTopY + 4}
                  textAnchor="end"
                  fill="#0F172A"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="IBM Plex Mono, ui-monospace, monospace"
                >
                  {hasTocAboveGround
                    ? `TOC 0.00 ${unit} (+${tocAboveGl.toFixed(2)}${unit})`
                    : `TOC 0.00 ${unit}`}
                </text>

                {/* Green Ground Level Line */}
                <line
                  x1={60}
                  y1={glLineY}
                  x2={svgWidth - 30}
                  y2={glLineY}
                  stroke="#059669"
                  strokeWidth="1.8"
                />
                <text
                  x={boreholeX - 22}
                  y={glLineY - 5}
                  textAnchor="end"
                  fill="#065F46"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="IBM Plex Mono, ui-monospace, monospace"
                >
                  {hasTocAboveGround
                    ? `GL ${tocAboveGl.toFixed(2)} ${unit}${
                        glMaod !== null ? ` (${glMaod.toFixed(1)})` : ''
                      }`
                    : `GL${glMaod !== null ? ` (${glMaod.toFixed(1)})` : ''}`}
                </text>
              </>
            ) : (
              <>
                <line
                  x1={60}
                  y1={topPad}
                  x2={svgWidth - 30}
                  y2={topPad}
                  stroke="#94A3B8"
                  strokeWidth="1.5"
                />
                <text
                  x={60}
                  y={topPad - 12}
                  fill="#64748B"
                  fontSize="11"
                  fontFamily="IBM Plex Mono, ui-monospace, monospace"
                >
                  {minDepth.toFixed(1)} {unit} (Window Top)
                </text>
              </>
            )}

            {/* Dynamic Depth Axis Grid Lines */}
            {gridDepths.map((d) => {
              const y = depthToY(d);
              return (
                <g key={d}>
                  <line
                    x1={60}
                    y1={y}
                    x2={svgWidth - 30}
                    y2={y}
                    stroke="#E2E8F0"
                    strokeOpacity="0.6"
                    strokeWidth="1"
                  />
                  <text
                    x={54}
                    y={y + 4}
                    textAnchor="end"
                    fill="#94A3B8"
                    fontSize="10"
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  >
                    {d.toFixed(niceStep < 1 ? 1 : 0)}
                    {unit}
                  </text>
                </g>
              );
            })}

            {/* Borehole PVC Casing Tube (extends above Ground Level!) */}
            <rect
              x={boreholeX - 8}
              y={tocPipeTopY}
              width={16}
              height={Math.max(casingBottomY - tocPipeTopY, 20)}
              fill="#FFFFFF"
              stroke="#475569"
              strokeWidth="1.6"
              rx="2"
            />
            {showAboveGroundCasing && (
              /* Solid cap at top of casing sticking up above ground */
              <rect
                x={boreholeX - 10}
                y={tocPipeTopY - 3}
                width={20}
                height={5}
                fill="#0F172A"
                rx="1"
              />
            )}
            {effectiveCasingBottom !== null && (
              <>
                <rect
                  x={boreholeX - 10}
                  y={casingBottomY - 2}
                  width={20}
                  height={5}
                  fill="#334155"
                  rx="1"
                />
                {showSeparateCasingBottomLabel && (
                  <>
                    <polyline
                      points={`${boreholeX + 10},${casingBottomY} ${boreholeX + 20},${casingBottomLabelY - 4}`}
                      fill="none"
                      stroke="#64748B"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                    />
                    <text
                      x={boreholeX + 24}
                      y={casingBottomLabelY}
                      textAnchor="start"
                      fill="#475569"
                      fontSize="10.5"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    >
                      Casing Bottom · {effectiveCasingBottom.toFixed(3)} {unit}
                      {isDefaultedCasingBottom && datumPoint ? ' (Datum + 0.5m)' : ''}
                    </text>
                  </>
                )}
              </>
            )}

            {/* Negative (Left) & Positive (Right) Displacement Plot Zones */}
            <rect
              x={zeroBarX - barHalfWidth}
              y={topPad}
              width={barHalfWidth}
              height={Math.max(effectiveSvgHeight - topPad - bottomPad, 20)}
              fill="#EFF6FF"
              fillOpacity="0.45"
            />
            <rect
              x={zeroBarX}
              y={topPad}
              width={barHalfWidth}
              height={Math.max(effectiveSvgHeight - topPad - bottomPad, 20)}
              fill="#FFFBEB"
              fillOpacity="0.45"
            />
            <line
              x1={zeroBarX - barHalfWidth}
              y1={topPad}
              x2={zeroBarX - barHalfWidth}
              y2={effectiveSvgHeight - bottomPad}
              stroke="#BFDBFE"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <line
              x1={zeroBarX + barHalfWidth}
              y1={topPad}
              x2={zeroBarX + barHalfWidth}
              y2={effectiveSvgHeight - bottomPad}
              stroke="#FDE68A"
              strokeWidth="1"
              strokeDasharray="3 3"
            />

            {/* Zero Delta Center Axis */}
            <line
              x1={zeroBarX}
              y1={topPad}
              x2={zeroBarX}
              y2={effectiveSvgHeight - bottomPad}
              stroke="#64748B"
              strokeWidth="1.6"
              strokeDasharray="4 3"
            />
            <text
              x={zeroBarX}
              y={plotHeaderY}
              textAnchor="middle"
              fill="#475569"
              fontSize="11"
              fontWeight="700"
              fontFamily="IBM Plex Mono, ui-monospace, monospace"
            >
              0 Δ
            </text>
            <text
              x={zeroBarX - barHalfWidth}
              y={plotHeaderY}
              textAnchor="start"
              fill="#0369A1"
              fontSize="10.5"
              fontWeight="600"
              fontFamily="IBM Plex Mono, ui-monospace, monospace"
            >
              ← Negative Δ (-{formatDelta(maxAbsDelta, unit, deltaUnit).replace('+', '')})
            </text>
            <text
              x={zeroBarX + barHalfWidth}
              y={plotHeaderY}
              textAnchor="end"
              fill="#B45309"
              fontSize="10.5"
              fontWeight="600"
              fontFamily="IBM Plex Mono, ui-monospace, monospace"
            >
              (+{formatDelta(maxAbsDelta, unit, deltaUnit).replace('+', '')}) Positive Δ →
            </text>

            {/* Points (Casing + Datum + M01..N) with anti-overlap leader lines */}
            {positionedPoints.map((pt) => {
              const { trueY, displayY } = pt;
              const isHovered = hoveredPoint === pt.key;
              const deltaVal = pt.delta ?? 0;
              const isNegative = pt.delta !== null && safeIdx > 0 && deltaVal < -0.00005;
              const isPositive = pt.delta !== null && safeIdx > 0 && deltaVal > 0.00005;

              const rawBarW =
                pt.delta !== null && safeIdx > 0 ? Math.abs(deltaToBarWidth(deltaVal)) : 0;
              const absBarW =
                isNegative || isPositive ? Math.max(rawBarW, 4) : 2;
              const barX = isNegative
                ? zeroBarX - absBarW
                : isPositive
                ? zeroBarX
                : zeroBarX - 1;

              const fillColor =
                pt.delta === null
                  ? '#94A3B8'
                  : isPositive
                  ? '#D97706'
                  : isNegative
                  ? '#0284C7'
                  : '#64748B';

              const valueText =
                safeIdx === 0
                  ? 'Baseline'
                  : formatDelta(pt.delta, unit, deltaUnit);

              return (
                <g
                  key={pt.key}
                  onMouseEnter={() => setHoveredPoint(pt.key)}
                  onMouseLeave={() => setHoveredPoint(null)}
                  className="cursor-crosshair"
                >
                  {/* Clean leader from borehole marker to label without crossing text */}
                  <polyline
                    points={`${boreholeX + 12},${trueY} ${boreholeX + 20},${displayY}`}
                    fill="none"
                    stroke={isHovered ? '#0284C7' : '#94A3B8'}
                    strokeWidth={isHovered ? '1.5' : '1'}
                  />
                  <line
                    x1={zeroBarX - barHalfWidth}
                    y1={displayY}
                    x2={zeroBarX + barHalfWidth}
                    y2={displayY}
                    stroke={isHovered ? '#BAE6FD' : '#E2E8F0'}
                    strokeOpacity={isHovered ? '0.9' : '0.45'}
                    strokeWidth="1"
                  />

                  {pt.kind === 'casing' ? (
                    <rect
                      x={boreholeX - 13}
                      y={trueY - 4}
                      width={26}
                      height={8}
                      fill="#334155"
                      rx="1.5"
                    />
                  ) : pt.kind === 'datum' ? (
                    <polygon
                      points={`${boreholeX},${trueY - 7} ${boreholeX + 14},${trueY} ${boreholeX},${
                        trueY + 7
                      } ${boreholeX - 14},${trueY}`}
                      fill={isHovered ? '#0369A1' : '#0F766E'}
                    />
                  ) : (
                    <rect
                      x={boreholeX - 14}
                      y={trueY - 5}
                      width={28}
                      height={10}
                      fill={isHovered ? '#0284C7' : '#0F172A'}
                      rx="2"
                    />
                  )}

                  <text
                    x={boreholeX + 24}
                    y={displayY + 4}
                    fill={isHovered ? '#075985' : '#1E293B'}
                    fontSize="11"
                    fontWeight={isHovered ? '600' : '500'}
                    fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                  >
                    {pt.label} · {formatReadingNumber(pt.depth)} {unit}
                  </text>

                  {pt.delta !== null && safeIdx > 0 && (
                    <rect
                      x={barX}
                      y={displayY - 7}
                      width={absBarW}
                      height={14}
                      fill={fillColor}
                      opacity={isHovered ? 0.95 : 0.82}
                      rx="2"
                    />
                  )}

                  {/* Place negative values to the LEFT of the bar, positive values to the RIGHT of the bar */}
                  {isNegative ? (
                    <text
                      x={barX - 6}
                      y={displayY + 4}
                      textAnchor="end"
                      fill="#0369A1"
                      fontSize="10.5"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    >
                      {valueText}
                    </text>
                  ) : isPositive ? (
                    <text
                      x={barX + absBarW + 6}
                      y={displayY + 4}
                      textAnchor="start"
                      fill="#B45309"
                      fontSize="10.5"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    >
                      {valueText}
                    </text>
                  ) : (
                    <text
                      x={zeroBarX + 8}
                      y={displayY + 4}
                      textAnchor="start"
                      fill="#64748B"
                      fontSize="10"
                      fontWeight="500"
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    >
                      {valueText}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-slate-600">
          <span>
            Use +/- buttons, slider, or pinch-to-zoom to separate closely spaced magnets
          </span>
          <span className="font-mono tabular-nums font-medium">
            {validPoints.length} {validPoints.length === 1 ? 'point' : 'points'} plotted
          </span>
        </div>
      </div>
    </div>
  );
}

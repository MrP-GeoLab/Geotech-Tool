import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Download,
  FileDown,
  Check,
} from 'lucide-react';
import {
  Borehole,
  DeltaUnit,
  ReadingSession,
  ReadingUnit,
} from '../types/extensometer';
import {
  computePointDelta,
  computeSessionOffsets,
  findMagnetValue,
  formatDateTimeShort,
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
import {
  exportMagExGraphPdf,
  exportSvgAsPng,
  MagExGraphSummaryRow,
} from '../utils/schematicExport';

interface MagExGraphsViewProps {
  projectName?: string;
  projectClient?: string;
  borehole: Borehole;
  unit: ReadingUnit;
  deltaUnit: DeltaUnit;
  onChangeDeltaUnit: (u: DeltaUnit) => void;
  onNotify?: (message: string) => void;
}

type GraphMetricMode = 'delta_base' | 'delta_prev' | 'depth';
type XScaleMode = 'equal' | 'time';
type MarkerShape =
  | 'circle'
  | 'square'
  | 'triangleUp'
  | 'diamond'
  | 'triangleDown'
  | 'cross';

const SERIES_COLORS = [
  '#0284C7', // Sky cobalt
  '#D97706', // Telemetry amber
  '#059669', // Emerald
  '#DC2626', // Crimson
  '#7C3AED', // Violet
  '#0891B2', // Teal cyan
  '#DB2777', // Magenta rose
  '#334155', // Slate ink
] as const;

const MARKER_SHAPES: MarkerShape[] = [
  'circle',
  'square',
  'triangleUp',
  'diamond',
  'triangleDown',
  'cross',
];

function getDisplayUnitLabel(
  mode: GraphMetricMode,
  unit: ReadingUnit,
  deltaUnit: DeltaUnit
): string {
  if (mode === 'depth') return unit;
  if (deltaUnit === 'mm') return unit === 'm' ? 'mm' : 'in';
  return unit;
}

function toDisplayDelta(
  rawDelta: number | null,
  unit: ReadingUnit,
  deltaUnit: DeltaUnit
): number | null {
  if (rawDelta === null || Number.isNaN(rawDelta)) return null;
  if (deltaUnit === 'mm') {
    return unit === 'm'
      ? roundPrecision(rawDelta * 1000, 2)
      : roundPrecision(rawDelta * 12, 3);
  }
  return roundPrecision(rawDelta, 4);
}

function formatPlottedValue(
  val: number | null,
  mode: GraphMetricMode,
  unit: ReadingUnit,
  deltaUnit: DeltaUnit,
  withUnit = true
): string {
  if (val === null || Number.isNaN(val)) return '—';
  const unitLabel = getDisplayUnitLabel(mode, unit, deltaUnit);
  const decimals =
    mode === 'depth'
      ? 3
      : deltaUnit === 'mm'
      ? unit === 'm'
        ? 1
        : 2
      : 3;

  if (mode === 'depth') {
    return withUnit ? `${val.toFixed(decimals)} ${unitLabel}` : val.toFixed(decimals);
  }

  const zeroThresh = decimals === 1 ? 0.05 : decimals === 2 ? 0.005 : 0.0005;
  if (Math.abs(val) < zeroThresh) {
    const zeroText = (0).toFixed(decimals);
    return withUnit ? `${zeroText} ${unitLabel}` : zeroText;
  }
  const sign = val > 0 ? '+' : '';
  const numText = `${sign}${val.toFixed(decimals)}`;
  return withUnit ? `${numText} ${unitLabel}` : numText;
}

function formatAxisDateLabel(iso: string, includeTime: boolean): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  if (includeTime) {
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return d.toLocaleDateString(undefined, {
    year: '2-digit',
    month: 'short',
    day: 'numeric',
  });
}

function formatDateButtonLabel(iso: string, includeTime: boolean): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  if (includeTime) {
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function renderSvgMarker(
  shape: MarkerShape,
  cx: number,
  cy: number,
  r: number,
  color: string,
  highlighted: boolean
) {
  const radius = highlighted ? r + 1.8 : r;
  const stroke = '#FFFFFF';
  const strokeWidth = highlighted ? 2 : 1.4;

  switch (shape) {
    case 'square':
      return (
        <rect
          x={cx - radius}
          y={cy - radius}
          width={radius * 2}
          height={radius * 2}
          rx={1.5}
          fill={color}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      );
    case 'triangleUp': {
      const h = radius * 1.15;
      const pts = `${cx},${cy - h - 0.5} ${cx - radius - 0.5},${cy + h * 0.85} ${cx + radius + 0.5},${cy + h * 0.85}`;
      return (
        <polygon
          points={pts}
          fill={color}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    }
    case 'triangleDown': {
      const h = radius * 1.15;
      const pts = `${cx - radius - 0.5},${cy - h * 0.85} ${cx + radius + 0.5},${cy - h * 0.85} ${cx},${cy + h + 0.5}`;
      return (
        <polygon
          points={pts}
          fill={color}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    }
    case 'diamond': {
      const d = radius * 1.2;
      const pts = `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`;
      return (
        <polygon
          points={pts}
          fill={color}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    }
    case 'cross': {
      const s = radius * 0.95;
      return (
        <g>
          <circle cx={cx} cy={cy} r={radius + 1.2} fill="#FFFFFF" opacity={0.9} />
          <path
            d={`M ${cx - s} ${cy - s} L ${cx + s} ${cy + s} M ${cx + s} ${cy - s} L ${cx - s} ${cy + s}`}
            stroke={color}
            strokeWidth={highlighted ? 2.8 : 2.2}
            strokeLinecap="round"
          />
        </g>
      );
    }
    case 'circle':
    default:
      return (
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill={color}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      );
  }
}

function LegendShapeIcon({
  shape,
  color,
}: {
  shape: MarkerShape;
  color: string;
}) {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" className="shrink-0" aria-hidden="true">
      <line x1={0.5} y1={7} x2={13.5} y2={7} stroke={color} strokeWidth={2} />
      {renderSvgMarker(shape, 7, 7, 3.6, color, false)}
    </svg>
  );
}

interface ComputedSurveyPoint {
  reading: ReadingSession;
  surveyIndex: number;
  byMagnet: Map<
    string,
    {
      adjDepth: number | null;
      deltaBase: number | null;
      deltaPrev: number | null;
    }
  >;
}

interface ActiveSeriesConfig {
  label: string;
  color: string;
  shape: MarkerShape;
}

export function MagExGraphsView({
  projectName = 'MagEx Project',
  projectClient,
  borehole,
  unit,
  deltaUnit,
  onChangeDeltaUnit,
  onNotify,
}: MagExGraphsViewProps) {
  const sorted = useMemo(
    () => sortReadingsChronologically(borehole.readings),
    [borehole.readings]
  );
  const magnetLabels = useMemo(() => getUnifiedMagnetLabels(sorted), [sorted]);

  const [metricMode, setMetricMode] = useState<GraphMetricMode>('delta_base');
  const [xScaleMode, setXScaleMode] = useState<XScaleMode>('equal');
  const [depthInvertY, setDepthInvertY] = useState<boolean>(true);

  const [visibleMagnets, setVisibleMagnets] = useState<string[]>(() => magnetLabels);
  const [visibleDateIds, setVisibleDateIds] = useState<string[]>(() =>
    sorted.map((r) => r.id)
  );
  const [inspectedSurveyId, setInspectedSurveyId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const prevBoreholeIdRef = useRef<string>(borehole.id);
  const prevKnownMagnetKeysRef = useRef<Set<string>>(new Set(magnetLabels));
  const prevKnownDateIdsRef = useRef<Set<string>>(new Set(sorted.map((r) => r.id)));
  const svgRef = useRef<SVGSVGElement | null>(null);
  const printSvgRef = useRef<SVGSVGElement | null>(null);

  // Sync filters cleanly on borehole switch or newly added readings/magnets
  useEffect(() => {
    if (prevBoreholeIdRef.current !== borehole.id) {
      prevBoreholeIdRef.current = borehole.id;
      prevKnownMagnetKeysRef.current = new Set(magnetLabels);
      prevKnownDateIdsRef.current = new Set(sorted.map((r) => r.id));
      setVisibleMagnets(magnetLabels);
      setVisibleDateIds(sorted.map((r) => r.id));
      setInspectedSurveyId(null);
      return;
    }

    const newlyAddedMagnets = magnetLabels.filter(
      (lbl) => !prevKnownMagnetKeysRef.current.has(lbl)
    );
    if (newlyAddedMagnets.length > 0) {
      setVisibleMagnets((prev) => {
        const next = new Set(prev.filter((m) => magnetLabels.includes(m)));
        newlyAddedMagnets.forEach((m) => next.add(m));
        return magnetLabels.filter((m) => next.has(m));
      });
    } else {
      setVisibleMagnets((prev) => prev.filter((m) => magnetLabels.includes(m)));
    }
    prevKnownMagnetKeysRef.current = new Set(magnetLabels);

    const allIds = sorted.map((r) => r.id);
    const newlyAddedDates = allIds.filter((id) => !prevKnownDateIdsRef.current.has(id));
    if (newlyAddedDates.length > 0) {
      setVisibleDateIds((prev) => {
        const next = new Set(prev.filter((id) => allIds.includes(id)));
        newlyAddedDates.forEach((id) => next.add(id));
        return allIds.filter((id) => next.has(id));
      });
    } else {
      setVisibleDateIds((prev) => prev.filter((id) => allIds.includes(id)));
    }
    prevKnownDateIdsRef.current = new Set(allIds);
  }, [borehole.id, magnetLabels, sorted]);

  const { zoom, setZoom, resetZoom, viewportRef } = usePinchZoom(sorted.length > 0);

  // Detect duplicate calendar days so date chips/ticks disambiguate with HH:mm
  const hasSameCalendarDayReadings = useMemo(() => {
    const dayKeys = new Set<string>();
    for (const r of sorted) {
      const d = new Date(r.timestamp);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (dayKeys.has(key)) return true;
      dayKeys.add(key);
    }
    return false;
  }, [sorted]);

  // Precompute full-survey adjusted values and deltas matching ReadingsTable 100%
  const surveyComputed = useMemo<ComputedSurveyPoint[]>(() => {
    const offsets = computeSessionOffsets(sorted);
    const baseline = sorted[0];
    const baseOffset = baseline ? offsets.get(baseline.id)?.cumulativeOffset ?? 0 : 0;

    return sorted.map((reading, idx) => {
      const prevReading = idx > 0 ? sorted[idx - 1] : undefined;
      const curOff = offsets.get(reading.id)?.cumulativeOffset ?? 0;
      const prevOff = prevReading
        ? offsets.get(prevReading.id)?.cumulativeOffset ?? 0
        : 0;

      const byMagnet = new Map<
        string,
        {
          adjDepth: number | null;
          deltaBase: number | null;
          deltaPrev: number | null;
        }
      >();

      for (const label of magnetLabels) {
        const curAdj = getAdjustedPointValue(findMagnetValue(reading, label), curOff);
        const prevAdj = prevReading
          ? getAdjustedPointValue(findMagnetValue(prevReading, label), prevOff)
          : null;
        const baseAdj = baseline
          ? getAdjustedPointValue(findMagnetValue(baseline, label), baseOffset)
          : null;
        const d = computePointDelta(curAdj, prevAdj, baseAdj);

        byMagnet.set(label, {
          adjDepth: curAdj,
          deltaBase: toDisplayDelta(d.deltaBase, unit, deltaUnit),
          deltaPrev: toDisplayDelta(d.deltaPrev, unit, deltaUnit),
        });
      }

      return {
        reading,
        surveyIndex: idx + 1,
        byMagnet,
      };
    });
  }, [sorted, magnetLabels, unit, deltaUnit]);

  const visibleDateSet = useMemo(() => new Set(visibleDateIds), [visibleDateIds]);
  const visibleMagnetSet = useMemo(() => new Set(visibleMagnets), [visibleMagnets]);

  const activeSurveys = useMemo(
    () => surveyComputed.filter((s) => visibleDateSet.has(s.reading.id)),
    [surveyComputed, visibleDateSet]
  );

  const activeMagnetSeries = useMemo<ActiveSeriesConfig[]>(
    () =>
      magnetLabels
        .map((label, idx) => ({
          label,
          color: SERIES_COLORS[idx % SERIES_COLORS.length],
          shape: MARKER_SHAPES[idx % MARKER_SHAPES.length],
        }))
        .filter((s) => visibleMagnetSet.has(s.label)),
    [magnetLabels, visibleMagnetSet]
  );

  const inspectedSurvey = useMemo(() => {
    if (activeSurveys.length === 0) return null;
    if (inspectedSurveyId) {
      const found = activeSurveys.find((s) => s.reading.id === inspectedSurveyId);
      if (found) return found;
    }
    return activeSurveys[activeSurveys.length - 1];
  }, [activeSurveys, inspectedSurveyId]);

  if (sorted.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center">
        <h3 className="text-base font-semibold text-slate-900">
          No reading data available for graphs
        </h3>
        <p className="mt-1.5 text-sm text-slate-600">
          Log or import at least one reading for {borehole.name} to plot all magnets over
          survey dates.
        </p>
      </div>
    );
  }

  if (magnetLabels.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center">
        <h3 className="text-base font-semibold text-slate-900">
          No magnets found in logged readings
        </h3>
        <p className="mt-1.5 text-sm text-slate-600">
          Add magnet readings (M01, M02, ...) to {borehole.name} to plot displacement
          curves.
        </p>
      </div>
    );
  }

  const getMetricValue = (
    survey: ComputedSurveyPoint,
    magnetLabel: string
  ): number | null => {
    const entry = survey.byMagnet.get(magnetLabel);
    if (!entry) return null;
    if (metricMode === 'delta_base') return entry.deltaBase;
    if (metricMode === 'delta_prev') return entry.deltaPrev;
    return entry.adjDepth;
  };

  // Compute Y-axis bounds across visible magnets & visible dates
  const plottedValues: number[] = [];
  for (const s of activeSurveys) {
    for (const m of activeMagnetSeries) {
      const v = getMetricValue(s, m.label);
      if (v !== null && Number.isFinite(v)) {
        plottedValues.push(v);
      }
    }
  }

  const isDeltaMode = metricMode !== 'depth';
  const unitLabel = getDisplayUnitLabel(metricMode, unit, deltaUnit);
  const minNonZeroSpan =
    metricMode === 'depth'
      ? unit === 'm'
        ? 1
        : 3
      : deltaUnit === 'mm'
      ? unit === 'm'
        ? 2
        : 0.1
      : 0.005;

  let rawYMin = plottedValues.length > 0 ? Math.min(...plottedValues) : 0;
  let rawYMax = plottedValues.length > 0 ? Math.max(...plottedValues) : 0;
  if (isDeltaMode) {
    rawYMin = Math.min(rawYMin, 0);
    rawYMax = Math.max(rawYMax, 0);
  }
  const rawSpan = rawYMax - rawYMin;
  const effectiveSpan = Math.max(rawSpan, minNonZeroSpan);
  const padVal =
    rawSpan < 1e-6 ? minNonZeroSpan * 0.5 : effectiveSpan * 0.14;
  const yMin = rawYMin - padVal;
  const yMax = rawYMax + padVal;
  const ySpan = Math.max(yMax - yMin, 1e-6);

  const metricHeading =
    metricMode === 'delta_base'
      ? `Cumulative Displacement vs Baseline (#1) (${unitLabel})`
      : metricMode === 'delta_prev'
      ? `Incremental Displacement vs Previous Survey (${unitLabel})`
      : `Adjusted Magnet Depth (${unit})`;

  // X timestamps
  const surveyTimestamps = activeSurveys.map((s) => {
    const ms = new Date(s.reading.timestamp).getTime();
    return Number.isFinite(ms) ? ms : 0;
  });
  const minTime = surveyTimestamps.length > 0 ? Math.min(...surveyTimestamps) : 0;
  const maxTime = surveyTimestamps.length > 0 ? Math.max(...surveyTimestamps) : 0;
  const timeSpan = maxTime - minTime;
  const useProportionalTime = xScaleMode === 'time' && timeSpan > 0;

  // Build non-overlapping SVG chart for either interactive zoom or crisp print/PDF output
  const buildChartLayout = (targetZoom: number, interactive: boolean) => {
    const padLeft = 88;
    const padRight = 52;
    const padBottom = 74;

    const basePlotWidth = 820;
    const basePlotHeight = 330;
    const plotWidth = basePlotWidth * targetZoom;
    const plotHeight = basePlotHeight * (1 + (targetZoom - 1) * 0.42);
    const svgWidth = padLeft + plotWidth + padRight;

    const maxLabelLen = Math.max(
      4,
      ...activeMagnetSeries.map((s) => s.label.length)
    );
    const legendColWidth = Math.max(118, Math.ceil(maxLabelLen * 7.6 + 46));
    const legendCols = Math.max(
      1,
      Math.floor((svgWidth - padLeft - padRight) / legendColWidth)
    );
    const legendRows =
      activeMagnetSeries.length > 0
        ? Math.ceil(activeMagnetSeries.length / legendCols)
        : 1;
    const legendBandHeight = 28 + legendRows * 22;
    const padTop = legendBandHeight + 16;
    const svgHeight = padTop + plotHeight + padBottom;

    const valueToY = (val: number): number => {
      const ratio = (val - yMin) / ySpan;
      if (metricMode === 'depth' && depthInvertY) {
        return padTop + ratio * plotHeight;
      }
      return padTop + (1 - ratio) * plotHeight;
    };

    const xPadInset = Math.min(48, Math.max(28, plotWidth * 0.045));
    const usablePlotWidth = Math.max(plotWidth - xPadInset * 2, 40);

    const indexToX = (idx: number): number => {
      if (activeSurveys.length <= 1) {
        return padLeft + plotWidth / 2;
      }
      if (useProportionalTime) {
        return (
          padLeft +
          xPadInset +
          ((surveyTimestamps[idx] - minTime) / timeSpan) * usablePlotWidth
        );
      }
      return (
        padLeft +
        xPadInset +
        (idx / (activeSurveys.length - 1)) * usablePlotWidth
      );
    };

    // Y-axis ticks guaranteed non-overlapping vertically (>= 28px gap)
    const targetYTicks = Math.min(12, Math.max(5, Math.round(plotHeight / 52)));
    const rawYStep = ySpan / targetYTicks;
    const yMag = Math.pow(10, Math.floor(Math.log10(rawYStep)));
    const yNorm = rawYStep / yMag;
    const niceYStep =
      yNorm <= 1.5
        ? yMag
        : yNorm <= 2.5
        ? 2 * yMag
        : yNorm <= 5
        ? 5 * yMag
        : 10 * yMag;

    const rawYTicks: number[] = [];
    const firstYTick = Math.ceil(yMin / niceYStep) * niceYStep;
    for (let v = firstYTick; v <= yMax + niceYStep * 0.001; v += niceYStep) {
      rawYTicks.push(roundPrecision(v, 4));
    }

    const yTicksWithFlag: Array<{ val: number; showLabel: boolean }> = [];
    let lastLabelY = -Infinity;
    for (const val of rawYTicks) {
      const py = valueToY(val);
      if (py < padTop - 1 || py > padTop + plotHeight + 1) continue;
      const canLabel = Math.abs(py - lastLabelY) >= 26;
      if (canLabel) {
        lastLabelY = py;
      }
      yTicksWithFlag.push({ val, showLabel: canLabel });
    }

    // X-axis ticks guaranteed non-overlapping horizontally
    const minTickPxGap = hasSameCalendarDayReadings ? 124 : 104;
    const xTickIndices: number[] = [];
    for (let idx = 0; idx < activeSurveys.length; idx++) {
      const x = indexToX(idx);
      if (xTickIndices.length === 0) {
        xTickIndices.push(idx);
      } else {
        const prevIdx = xTickIndices[xTickIndices.length - 1];
        const prevX = indexToX(prevIdx);
        if (x - prevX >= minTickPxGap) {
          xTickIndices.push(idx);
        } else if (idx === activeSurveys.length - 1 && xTickIndices.length > 1) {
          xTickIndices[xTickIndices.length - 1] = idx;
        }
      }
    }
    const xTickSet = new Set(xTickIndices);

    return (
      <>
        {/* Clean white background */}
        <rect x={0} y={0} width={svgWidth} height={svgHeight} fill="#FFFFFF" />

        {/* Top Inline SVG Legend Bar */}
        <g>
          <text
            x={padLeft}
            y={18}
            fontSize={11}
            fontWeight={700}
            fill="#334155"
            letterSpacing="0.04em"
          >
            {metricHeading.toUpperCase()}
          </text>
          {activeMagnetSeries.map((series, idx) => {
            const col = idx % legendCols;
            const row = Math.floor(idx / legendCols);
            const lx = padLeft + col * legendColWidth;
            const ly = 37 + row * 22;
            return (
              <g key={`leg-${series.label}`}>
                <line
                  x1={lx}
                  y1={ly}
                  x2={lx + 20}
                  y2={ly}
                  stroke={series.color}
                  strokeWidth={2.3}
                />
                {renderSvgMarker(
                  series.shape,
                  lx + 10,
                  ly,
                  3.8,
                  series.color,
                  false
                )}
                <text
                  x={lx + 26}
                  y={ly + 3.8}
                  fontSize={11}
                  fontWeight={600}
                  fill="#0F172A"
                  className="font-mono"
                >
                  {series.label}
                </text>
              </g>
            );
          })}
        </g>

        {/* Plot Frame */}
        <rect
          x={padLeft}
          y={padTop}
          width={plotWidth}
          height={plotHeight}
          fill="#F8FAFC"
          fillOpacity={0.35}
          stroke="#CBD5E1"
          strokeWidth={1}
        />

        {/* Horizontal Gridlines & Y-Axis Ticks */}
        {yTicksWithFlag.map(({ val, showLabel }) => {
          const y = valueToY(val);
          const isZero = isDeltaMode && Math.abs(val) < 1e-6;
          return (
            <g key={`ytick-${val}`}>
              <line
                x1={padLeft}
                y1={y}
                x2={padLeft + plotWidth}
                y2={y}
                stroke={isZero ? '#64748B' : '#E2E8F0'}
                strokeWidth={isZero ? 1.3 : 1}
                strokeDasharray={isZero ? '5 4' : undefined}
              />
              {showLabel && (
                <text
                  x={padLeft - 10}
                  y={y + 3.8}
                  textAnchor="end"
                  fontSize={10.5}
                  fontWeight={isZero ? 700 : 500}
                  fill={isZero ? '#0F172A' : '#475569'}
                  className="font-mono"
                >
                  {formatPlottedValue(val, metricMode, unit, deltaUnit, false)}
                </text>
              )}
            </g>
          );
        })}

        {/* Y-Axis Unit Title */}
        <text
          x={18}
          y={padTop + plotHeight / 2}
          textAnchor="middle"
          fontSize={11}
          fontWeight={600}
          fill="#475569"
          transform={`rotate(-90 18 ${padTop + plotHeight / 2})`}
        >
          {metricMode === 'depth'
            ? `Depth (${unit})`
            : `Displacement (${unitLabel})`}
        </text>

        {/* Vertical Survey Gridlines & X-Axis Date Ticks */}
        {activeSurveys.map((survey, idx) => {
          const x = indexToX(idx);
          const isInspected =
            interactive && inspectedSurvey?.reading.id === survey.reading.id;
          const showTickLabel = xTickSet.has(idx);
          const dateStr = formatAxisDateLabel(
            survey.reading.timestamp,
            hasSameCalendarDayReadings
          );
          return (
            <g key={`xtick-${survey.reading.id}`}>
              <line
                x1={x}
                y1={padTop}
                x2={x}
                y2={padTop + plotHeight}
                stroke={isInspected ? '#0284C7' : '#E2E8F0'}
                strokeWidth={isInspected ? 1.4 : 0.85}
                strokeDasharray={isInspected ? '3 3' : undefined}
                opacity={isInspected ? 0.9 : 0.7}
              />
              {showTickLabel && (
                <>
                  <line
                    x1={x}
                    y1={padTop + plotHeight}
                    x2={x}
                    y2={padTop + plotHeight + 5}
                    stroke="#94A3B8"
                    strokeWidth={1}
                  />
                  <text
                    x={x}
                    y={padTop + plotHeight + 19}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={isInspected ? 700 : 600}
                    fill={isInspected ? '#0369A1' : '#334155'}
                    className="font-mono"
                  >
                    #{survey.surveyIndex}
                  </text>
                  <text
                    x={x}
                    y={padTop + plotHeight + 34}
                    textAnchor="middle"
                    fontSize={9.5}
                    fill={isInspected ? '#0369A1' : '#64748B'}
                    className="font-mono"
                  >
                    {dateStr}
                  </text>
                </>
              )}
            </g>
          );
        })}

        {/* X-Axis Footer Label (clear gap below tick dates) */}
        <text
          x={padLeft + plotWidth / 2}
          y={svgHeight - 12}
          textAnchor="middle"
          fontSize={11}
          fontWeight={600}
          fill="#475569"
        >
          {useProportionalTime
            ? 'Survey Date & Time (Time Scale)'
            : 'Survey Date & Sequence'}
        </text>

        {/* Magnet Curves & Markers */}
        {activeMagnetSeries.map((series) => {
          const coords: Array<{
            x: number;
            y: number;
            val: number;
            readingId: string;
          }> = [];

          activeSurveys.forEach((survey, idx) => {
            const v = getMetricValue(survey, series.label);
            if (v === null || !Number.isFinite(v)) return;
            coords.push({
              x: indexToX(idx),
              y: valueToY(v),
              val: v,
              readingId: survey.reading.id,
            });
          });

          if (coords.length === 0) return null;

          const pathD = coords
            .map(
              (pt, idx) =>
                `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`
            )
            .join(' ');

          return (
            <g key={`series-${series.label}`}>
              {coords.length >= 2 && (
                <path
                  d={pathD}
                  fill="none"
                  stroke={series.color}
                  strokeWidth={2.2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {coords.map((pt) => {
                const isInspected =
                  interactive && inspectedSurvey?.reading.id === pt.readingId;
                return (
                  <g key={`pt-${series.label}-${pt.readingId}`}>
                    {renderSvgMarker(
                      series.shape,
                      pt.x,
                      pt.y,
                      4.2,
                      series.color,
                      isInspected
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* Transparent Column Hit Targets for Hover & Tap Inspection */}
        {interactive &&
          activeSurveys.map((survey, idx) => {
            const x = indexToX(idx);
            const prevX = idx > 0 ? indexToX(idx - 1) : padLeft;
            const nextX =
              idx < activeSurveys.length - 1
                ? indexToX(idx + 1)
                : padLeft + plotWidth;
            const leftEdge = idx === 0 ? padLeft : (prevX + x) / 2;
            const rightEdge =
              idx === activeSurveys.length - 1
                ? padLeft + plotWidth
                : (x + nextX) / 2;
            const colWidth = Math.max(rightEdge - leftEdge, 14);

            return (
              <rect
                key={`hit-${survey.reading.id}`}
                x={leftEdge}
                y={padTop}
                width={colWidth}
                height={plotHeight}
                fill="transparent"
                onMouseEnter={() => setInspectedSurveyId(survey.reading.id)}
                onClick={() => setInspectedSurveyId(survey.reading.id)}
              />
            );
          })}
      </>
    );
  };

  // Precompute layout sizes for interactive SVG & crisp print SVG
  const computeSvgDimensions = (targetZoom: number) => {
    const padLeft = 88;
    const padRight = 52;
    const padBottom = 74;
    const plotWidth = 820 * targetZoom;
    const plotHeight = 330 * (1 + (targetZoom - 1) * 0.42);
    const svgWidth = padLeft + plotWidth + padRight;
    const maxLabelLen = Math.max(
      4,
      ...activeMagnetSeries.map((s) => s.label.length)
    );
    const legendColWidth = Math.max(118, Math.ceil(maxLabelLen * 7.6 + 46));
    const legendCols = Math.max(
      1,
      Math.floor((svgWidth - padLeft - padRight) / legendColWidth)
    );
    const legendRows =
      activeMagnetSeries.length > 0
        ? Math.ceil(activeMagnetSeries.length / legendCols)
        : 1;
    const padTop = 28 + legendRows * 22 + 16;
    const svgHeight = padTop + plotHeight + padBottom;
    return { svgWidth, svgHeight };
  };

  const screenDims = computeSvgDimensions(zoom);
  const printZoom = 1.1;
  const printDims = computeSvgDimensions(printZoom);

  // Precompute summary rows for both UI table and PDF export
  const summaryRows: Array<
    MagExGraphSummaryRow & {
      color: string;
      shape: MarkerShape;
      latestNum: number | null;
    }
  > = activeMagnetSeries.map((series) => {
    const vals = activeSurveys
      .map((s) => getMetricValue(s, series.label))
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const firstNum = vals.length > 0 ? vals[0] : null;
    const latestNum = vals.length > 0 ? vals[vals.length - 1] : null;
    const minNum = vals.length > 0 ? Math.min(...vals) : null;
    const maxNum = vals.length > 0 ? Math.max(...vals) : null;
    const spreadNum =
      minNum !== null && maxNum !== null
        ? roundPrecision(maxNum - minNum, 4)
        : null;

    const spreadStr =
      spreadNum !== null
        ? `${spreadNum.toFixed(
            metricMode === 'depth'
              ? 3
              : deltaUnit === 'mm'
              ? unit === 'm'
                ? 1
                : 2
              : 3
          )} ${unitLabel}`
        : '—';

    return {
      magnet: series.label,
      color: series.color,
      shape: series.shape,
      latestNum,
      firstVal: formatPlottedValue(firstNum, metricMode, unit, deltaUnit),
      latestVal: formatPlottedValue(latestNum, metricMode, unit, deltaUnit),
      minVal: formatPlottedValue(minNum, metricMode, unit, deltaUnit),
      maxVal: formatPlottedValue(maxNum, metricMode, unit, deltaUnit),
      spreadVal: spreadStr,
    };
  });

  const allMagnetsSelected = visibleMagnets.length === magnetLabels.length;
  const allDatesSelected = visibleDateIds.length === sorted.length;

  const toggleMagnet = (label: string) => {
    setVisibleMagnets((prev) => {
      const exists = prev.includes(label);
      const next = exists ? prev.filter((m) => m !== label) : [...prev, label];
      return magnetLabels.filter((m) => next.includes(m));
    });
  };

  const toggleDate = (readingId: string) => {
    setVisibleDateIds((prev) => {
      const exists = prev.includes(readingId);
      const next = exists ? prev.filter((id) => id !== readingId) : [...prev, readingId];
      return sorted.map((r) => r.id).filter((id) => next.includes(id));
    });
  };

  const handleExportPng = async () => {
    const targetSvg = printSvgRef.current ?? svgRef.current;
    if (!targetSvg) return;
    setIsExporting(true);
    try {
      const safeName = borehole.name.replace(/[^a-z0-9-_]+/gi, '_');
      const res = await exportSvgAsPng(targetSvg, `${safeName}_MagEx_Graph.png`);
      onNotify?.(res.message);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPdf = async () => {
    const targetSvg = printSvgRef.current ?? svgRef.current;
    if (!targetSvg) return;
    setIsExporting(true);
    try {
      const safeName = borehole.name.replace(/[^a-z0-9-_]+/gi, '_');
      const firstDate = activeSurveys[0]
        ? formatDateTimeShort(activeSurveys[0].reading.timestamp)
        : '-';
      const lastDate = activeSurveys[activeSurveys.length - 1]
        ? formatDateTimeShort(activeSurveys[activeSurveys.length - 1].reading.timestamp)
        : '-';
      const metricTitle =
        metricMode === 'delta_base'
          ? `Cumulative Displacement vs Baseline (#1) (${unitLabel})`
          : metricMode === 'delta_prev'
          ? `Incremental Displacement vs Previous (${unitLabel})`
          : `Adjusted Reading Depth (${unit})`;

      const res = await exportMagExGraphPdf({
        svgElement: targetSvg,
        projectName,
        client: projectClient,
        boreholeName: borehole.name,
        location: borehole.location,
        metricTitle,
        leftMetadata: [
          ['Borehole', borehole.name],
          [
            'Visible Magnets',
            allMagnetsSelected
              ? `All (${magnetLabels.length})`
              : `${activeMagnetSeries.length} of ${magnetLabels.length}: ${activeMagnetSeries
                  .map((s) => s.label)
                  .join(', ')}`,
          ],
          [
            'Visible Surveys',
            allDatesSelected
              ? `All (${sorted.length})`
              : `${activeSurveys.length} of ${sorted.length}`,
          ],
        ],
        rightMetadata: [
          ['Metric Mode', metricTitle],
          ['Date Range', `${firstDate} to ${lastDate}`],
          ['X-Axis Scale', useProportionalTime ? 'Time Scale' : 'Equal Survey Steps'],
        ],
        summaryRows: summaryRows.map(({ magnet, firstVal, latestVal, minVal, maxVal, spreadVal }) => ({
          magnet,
          firstVal,
          latestVal,
          minVal,
          maxVal,
          spreadVal,
        })),
        filename: `${safeName}_MagEx_Graph.pdf`,
      });
      onNotify?.(res.message);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Graph Mode & Axis Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setMetricMode('delta_base')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                metricMode === 'delta_base'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Δ vs Baseline (#1)
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('delta_prev')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                metricMode === 'delta_prev'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Δ vs Previous
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('depth')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                metricMode === 'depth'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Depth ({unit})
            </button>
          </div>

          {isDeltaMode ? (
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => onChangeDeltaUnit('mm')}
                className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-mono font-medium transition-colors whitespace-nowrap ${
                  deltaUnit === 'mm'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {unit === 'm' ? 'mm' : 'in'}
              </button>
              <button
                type="button"
                onClick={() => onChangeDeltaUnit('native')}
                className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-mono font-medium transition-colors whitespace-nowrap ${
                  deltaUnit === 'native'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {unit}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setDepthInvertY((v) => !v)}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {depthInvertY ? 'Y-Axis: Depth Down ↓' : 'Y-Axis: Depth Up ↑'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setXScaleMode('equal')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                xScaleMode === 'equal'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Equal Steps
            </button>
            <button
              type="button"
              onClick={() => setXScaleMode('time')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                xScaleMode === 'time'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Time Scale
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportPng}
            disabled={isExporting || activeSurveys.length === 0 || activeMagnetSeries.length === 0}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>PNG</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExporting || activeSurveys.length === 0 || activeMagnetSeries.length === 0}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300 whitespace-nowrap"
          >
            <FileDown className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Magnet & Date Visibility Filters */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Magnets Filter */}
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Magnets Visible
              </span>
              <span className="ml-2 text-xs font-mono tabular-nums text-slate-500">
                {activeMagnetSeries.length}/{magnetLabels.length}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setVisibleMagnets(magnetLabels)}
                className={`min-h-[34px] rounded-md border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  allMagnetsSelected
                    ? 'border-sky-600 bg-sky-50 text-sky-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                All Magnets
              </button>
              {visibleMagnets.length > 0 && (
                <button
                  type="button"
                  onClick={() => setVisibleMagnets([])}
                  className="min-h-[34px] rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
            {magnetLabels.map((label, idx) => {
              const isSelected = visibleMagnetSet.has(label);
              const color = SERIES_COLORS[idx % SERIES_COLORS.length];
              const shape = MARKER_SHAPES[idx % MARKER_SHAPES.length];
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => toggleMagnet(label)}
                  aria-pressed={isSelected}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-mono font-semibold transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'border-slate-300 bg-slate-50 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <LegendShapeIcon
                    shape={shape}
                    color={isSelected ? color : '#CBD5E1'}
                  />
                  <span>{label}</span>
                  {isSelected && (
                    <Check className="w-3 h-3 text-sky-700 shrink-0" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dates Filter */}
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Survey Dates Visible
              </span>
              <span className="ml-2 text-xs font-mono tabular-nums text-slate-500">
                {activeSurveys.length}/{sorted.length}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setVisibleDateIds(sorted.map((r) => r.id))}
                className={`min-h-[34px] rounded-md border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  allDatesSelected
                    ? 'border-sky-600 bg-sky-50 text-sky-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                All Dates
              </button>
              {visibleDateIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setVisibleDateIds([])}
                  className="min-h-[34px] rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
            {sorted.map((r, idx) => {
              const isSelected = visibleDateSet.has(r.id);
              const dateText = formatDateButtonLabel(
                r.timestamp,
                hasSameCalendarDayReadings
              );
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => toggleDate(r.id)}
                  aria-pressed={isSelected}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-mono tabular-nums transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'border-sky-300 bg-sky-50/70 font-semibold text-sky-950'
                      : 'border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>
                    #{idx + 1} · {dateText}
                  </span>
                  {isSelected && (
                    <Check className="w-3 h-3 text-sky-700 shrink-0" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Zoomable Multi-Magnet Graph */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {metricHeading} · {borehole.name}
            </h3>
            <p className="text-sm text-slate-600 mt-0.5">
              Showing {activeMagnetSeries.length} of {magnetLabels.length} magnet
              {magnetLabels.length === 1 ? '' : 's'} across {activeSurveys.length} of{' '}
              {sorted.length} survey date{sorted.length === 1 ? '' : 's'}
              {!allDatesSelected && activeSurveys.length > 0
                ? ' (calculations remain anchored to full survey sequence)'
                : ''}
            </p>
          </div>

          {/* Zoom Controls (identical pattern to schematics) */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setZoom((z) => z - 0.5)}
              disabled={zoom <= MIN_SCHEMATIC_ZOOM}
              aria-label="Zoom out graph"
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
              aria-label="Graph zoom level"
              className="w-28 sm:w-32 accent-sky-600 cursor-pointer"
            />

            <span className="w-12 text-center text-sm font-mono tabular-nums font-medium text-slate-700">
              {Math.round(zoom * 100)}%
            </span>

            <button
              type="button"
              onClick={() => setZoom((z) => z + 0.5)}
              disabled={zoom >= MAX_SCHEMATIC_ZOOM}
              aria-label="Zoom in graph"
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

        {/* Active Survey Probe / Crosshair Readout */}
        {inspectedSurvey && activeMagnetSeries.length > 0 && (
          <div className="rounded-md border border-slate-200 bg-slate-50/80 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-mono font-semibold text-slate-800 whitespace-nowrap">
              Survey #{inspectedSurvey.surveyIndex} ·{' '}
              {formatDateTimeShort(inspectedSurvey.reading.timestamp)}
            </div>
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 font-mono tabular-nums">
              {activeMagnetSeries.map((series) => {
                const val = getMetricValue(inspectedSurvey, series.label);
                return (
                  <span
                    key={series.label}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <LegendShapeIcon shape={series.shape} color={series.color} />
                    <span className="font-semibold text-slate-700">{series.label}:</span>
                    <span className="font-bold text-slate-900">
                      {formatPlottedValue(val, metricMode, unit, deltaUnit)}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* Scrollable & Pinch-Zoomable SVG Graph Viewport */}
        {activeMagnetSeries.length === 0 || activeSurveys.length === 0 ? (
          <div className="rounded-md border border-dashed border-slate-300 bg-slate-50/50 p-8 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700">
              {activeMagnetSeries.length === 0 && activeSurveys.length === 0
                ? 'Select at least one magnet and one survey date to display the graph.'
                : activeMagnetSeries.length === 0
                ? 'No magnets are currently visible. Select one or more magnets above.'
                : 'No survey dates are currently visible. Select one or more dates above.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setVisibleMagnets(magnetLabels);
                setVisibleDateIds(sorted.map((r) => r.id));
              }}
              className="min-h-[40px] rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
            >
              Show All Magnets &amp; Dates
            </button>
          </div>
        ) : (
          <div
            ref={viewportRef}
            data-no-swipe="true"
            style={{ touchAction: 'pan-x pan-y' }}
            className="max-h-[580px] overflow-auto rounded-md border border-slate-100 bg-white"
          >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${screenDims.svgWidth} ${screenDims.svgHeight}`}
              style={{
                width: `${Math.round(screenDims.svgWidth)}px`,
                minWidth: '100%',
                height: 'auto',
              }}
              className="block select-none cursor-crosshair"
              role="img"
              aria-label={`Multi-magnet displacement graph for ${borehole.name}`}
            >
              {buildChartLayout(zoom, true)}
            </svg>
          </div>
        )}

        {/* Dedicated Print-Scale SVG (offscreen) for crisp, non-overlapping PDF & PNG export regardless of zoom */}
        {activeMagnetSeries.length > 0 && activeSurveys.length > 0 && (
          <div
            aria-hidden="true"
            className="fixed -left-[9999px] top-0 pointer-events-none opacity-0"
          >
            <svg
              ref={printSvgRef}
              viewBox={`0 0 ${printDims.svgWidth} ${printDims.svgHeight}`}
              width={printDims.svgWidth}
              height={printDims.svgHeight}
            >
              {buildChartLayout(printZoom, false)}
            </svg>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Tip: Hover or tap any survey column to inspect exact magnet values · Pinch or
            use the zoom slider to separate closely spaced dates or curves.
          </span>
          {isDeltaMode && (
            <span className="font-mono">
              + downward / deeper &nbsp;·&nbsp; − upward / shallower
            </span>
          )}
        </div>
      </div>

      {/* Visible Magnets Summary Statistics Table */}
      {summaryRows.length > 0 && activeSurveys.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 flex items-center justify-between">
            <h4 className="text-sm font-semibold text-slate-900">
              Visible Magnets Summary ({metricHeading})
            </h4>
            <span className="text-xs font-mono text-slate-500">
              {activeSurveys.length} survey{activeSurveys.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/40 text-xs uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-2.5 font-semibold">Magnet</th>
                  <th className="px-4 py-2.5 font-semibold text-right">
                    First Visible
                  </th>
                  <th className="px-4 py-2.5 font-semibold text-right">
                    Latest Visible
                  </th>
                  <th className="px-4 py-2.5 font-semibold text-right">Min</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Max</th>
                  <th className="px-4 py-2.5 font-semibold text-right">
                    Spread (Max − Min)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summaryRows.map((row) => {
                  const latestColorClass =
                    row.latestNum === null
                      ? 'text-slate-400'
                      : isDeltaMode
                      ? row.latestNum > 0.0004
                        ? 'text-amber-700'
                        : row.latestNum < -0.0004
                        ? 'text-sky-700'
                        : 'text-slate-700'
                      : 'text-slate-900';

                  return (
                    <tr key={`sum-${row.magnet}`} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2">
                          <LegendShapeIcon shape={row.shape} color={row.color} />
                          <span>{row.magnet}</span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.firstVal}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${latestColorClass}`}
                      >
                        {row.latestVal}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.minVal}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.maxVal}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.spreadVal}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

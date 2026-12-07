import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  LevellingPoint,
  LevellingProjectData,
  LevellingSurveyEpoch,
  Project,
} from '../types/extensometer';
import {
  getEffectiveBaselineSurvey,
  getPointLevelFromSurvey,
  sortSurveysChronologically,
} from '../utils/levellingUtils';
import { formatDateTimeShort, roundPrecision } from '../utils/calculations';
import { exportSvgAsPng } from '../utils/schematicExport';

interface LevellingGraphsViewProps {
  project: Project;
  levelling: LevellingProjectData;
  hiddenSetNames: Set<string>;
  hiddenPointIds: Set<string>;
  hiddenSurveyIds?: Set<string>;
  onToggleSet: (setName: string) => void;
  onTogglePoint: (pointId: string) => void;
  onToggleSurveyId?: (surveyId: string) => void;
  onShowAllPoints: () => void;
  onHideAllPoints: () => void;
  onNotify?: (message: string) => void;
}

type LevellingMetricMode = 'delta_base' | 'delta_prev' | 'level';
type XScaleMode = 'equal' | 'time';
type MarkerShape =
  | 'circle'
  | 'square'
  | 'triangleUp'
  | 'diamond'
  | 'triangleDown'
  | 'cross';

const SERIES_COLORS = [
  '#0284C7',
  '#D97706',
  '#059669',
  '#DC2626',
  '#7C3AED',
  '#0891B2',
  '#DB2777',
  '#334155',
  '#4F46E5',
  '#0D9488',
  '#EA580C',
  '#65A30D',
] as const;

const MARKER_SHAPES: MarkerShape[] = [
  'circle',
  'square',
  'triangleUp',
  'diamond',
  'triangleDown',
  'cross',
];

function renderMarker(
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
      const pts = `${cx},${cy - h - 0.5} ${cx - radius - 0.5},${cy + h * 0.85} ${
        cx + radius + 0.5
      },${cy + h * 0.85}`;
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
      const pts = `${cx - radius - 0.5},${cy - h * 0.85} ${
        cx + radius + 0.5
      },${cy - h * 0.85} ${cx},${cy + h + 0.5}`;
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
            d={`M ${cx - s} ${cy - s} L ${cx + s} ${cy + s} M ${cx + s} ${
              cy - s
            } L ${cx - s} ${cy + s}`}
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
      {renderMarker(shape, 7, 7, 3.5, color, false)}
    </svg>
  );
}

function formatAxisDate(iso: string, includeTime: boolean): string {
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

function formatMetricValue(
  val: number | null,
  mode: LevellingMetricMode,
  withUnit = true
): string {
  if (val === null || !Number.isFinite(val)) return '—';
  if (mode === 'level') {
    return withUnit ? `${val.toFixed(4)} m` : val.toFixed(4);
  }
  const sign = val > 0.005 ? '+' : '';
  const text = Math.abs(val) < 0.05 ? '0.0' : `${sign}${val.toFixed(1)}`;
  return withUnit ? `${text} mm` : text;
}

interface EpochComputed {
  survey: LevellingSurveyEpoch;
  valuesByPointId: Map<
    string,
    {
      levelM: number | null;
      deltaBaseMm: number | null;
      deltaPrevMm: number | null;
    }
  >;
}

export function LevellingGraphsView({
  project,
  levelling,
  hiddenSetNames,
  hiddenPointIds,
  hiddenSurveyIds: controlledHiddenSurveyIds,
  onToggleSet,
  onTogglePoint,
  onToggleSurveyId,
  onShowAllPoints,
  onHideAllPoints,
  onNotify,
}: LevellingGraphsViewProps) {
  const [metricMode, setMetricMode] = useState<LevellingMetricMode>('delta_base');
  const [xScaleMode, setXScaleMode] = useState<XScaleMode>('equal');
  const [showTriggerLines, setShowTriggerLines] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);
  const [hoveredSurveyId, setHoveredSurveyId] = useState<string | null>(null);
  const [localHiddenSurveyIds, setLocalHiddenSurveyIds] = useState<Set<string>>(() => new Set());
  const hiddenSurveyIds = controlledHiddenSurveyIds ?? localHiddenSurveyIds;
  const [isExporting, setIsExporting] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const sortedSurveys = useMemo(
    () => sortSurveysChronologically(levelling.surveys),
    [levelling.surveys]
  );

  const baselineSurvey = useMemo(
    () => getEffectiveBaselineSurvey(levelling),
    [levelling]
  );

  const setNames = useMemo(() => {
    const unique = new Set<string>();
    for (const p of levelling.points) {
      unique.add(p.setName || 'Default Set');
    }
    return Array.from(unique);
  }, [levelling.points]);

  const seriesList = useMemo(
    () =>
      levelling.points.map((pt, idx) => {
        const isHidden =
          hiddenSetNames.has(pt.setName || 'Default Set') ||
          hiddenPointIds.has(pt.id);
        return {
          point: pt,
          visible: !isHidden,
          color: SERIES_COLORS[idx % SERIES_COLORS.length],
          shape: MARKER_SHAPES[idx % MARKER_SHAPES.length],
        };
      }),
    [levelling.points, hiddenSetNames, hiddenPointIds]
  );

  const visibleSeries = useMemo(
    () => seriesList.filter((s) => s.visible),
    [seriesList]
  );

  const hasDuplicateDay = useMemo(() => {
    const seen = new Set<string>();
    for (const s of sortedSurveys) {
      const d = new Date(s.timestamp);
      if (Number.isNaN(d.getTime())) continue;
      const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (seen.has(k)) return true;
      seen.add(k);
    }
    return false;
  }, [sortedSurveys]);

  const computedEpochs = useMemo<EpochComputed[]>(() => {
    return sortedSurveys.map((survey, idx) => {
      const prevSurvey = idx > 0 ? sortedSurveys[idx - 1] : null;
      const valuesByPointId = new Map<
        string,
        {
          levelM: number | null;
          deltaBaseMm: number | null;
          deltaPrevMm: number | null;
        }
      >();

      for (const pt of levelling.points) {
        const levelM = getPointLevelFromSurvey(survey, pt);
        const baseM =
          getPointLevelFromSurvey(baselineSurvey, pt) ?? pt.initialLevelM;
        const prevM = getPointLevelFromSurvey(prevSurvey, pt);

        valuesByPointId.set(pt.id, {
          levelM,
          deltaBaseMm:
            levelM !== null && baseM !== null
              ? roundPrecision((levelM - baseM) * 1000, 2)
              : null,
          deltaPrevMm:
            levelM !== null && prevM !== null
              ? roundPrecision((levelM - prevM) * 1000, 2)
              : null,
        });
      }

      return { survey, valuesByPointId };
    });
  }, [sortedSurveys, levelling.points, baselineSurvey]);

  const activeEpochs = useMemo(
    () => computedEpochs.filter((e) => !hiddenSurveyIds.has(e.survey.id)),
    [computedEpochs, hiddenSurveyIds]
  );

  const inspectedEpoch = useMemo(() => {
    if (activeEpochs.length === 0) return null;
    if (hoveredSurveyId) {
      const found = activeEpochs.find((e) => e.survey.id === hoveredSurveyId);
      if (found) return found;
    }
    return activeEpochs[activeEpochs.length - 1];
  }, [activeEpochs, hoveredSurveyId]);

  const nonZeroTriggers = useMemo(
    () =>
      levelling.heatmap.triggers
        .filter((t) => t.thresholdMm > 0)
        .sort((a, b) => a.thresholdMm - b.thresholdMm),
    [levelling.heatmap.triggers]
  );

  if (levelling.points.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <h3 className="text-base font-semibold text-slate-900">
          No levelling points configured yet
        </h3>
        <p className="mt-1.5 text-sm text-slate-600">
          Upload a coordinates spreadsheet or load the sample 18-point grid to view
          displacement time-series graphs.
        </p>
      </div>
    );
  }

  if (sortedSurveys.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <h3 className="text-base font-semibold text-slate-900">
          No level surveys uploaded yet
        </h3>
        <p className="mt-1.5 text-sm text-slate-600">
          Upload an Excel sheet with Point ID &amp; Level (height) to plot movement curves
          against your baseline.
        </p>
      </div>
    );
  }

  const getVal = (ep: EpochComputed, pt: LevellingPoint): number | null => {
    const entry = ep.valuesByPointId.get(pt.id);
    if (!entry) return null;
    if (metricMode === 'delta_base') return entry.deltaBaseMm;
    if (metricMode === 'delta_prev') return entry.deltaPrevMm;
    return entry.levelM;
  };

  // Y Bounds
  const plotted: number[] = [];
  for (const ep of activeEpochs) {
    for (const s of visibleSeries) {
      const v = getVal(ep, s.point);
      if (v !== null && Number.isFinite(v)) plotted.push(v);
    }
  }

  if (showTriggerLines && metricMode !== 'level') {
    for (const t of nonZeroTriggers) {
      plotted.push(-t.thresholdMm);
      if (metricMode === 'delta_base') {
        // Keep symmetric or settlement-oriented if negative only
        if (plotted.some((v) => v > 0.5)) {
          plotted.push(t.thresholdMm);
        }
      }
    }
  }

  let yMin = plotted.length > 0 ? Math.min(...plotted) : -5;
  let yMax = plotted.length > 0 ? Math.max(...plotted) : 5;
  if (metricMode !== 'level') {
    yMin = Math.min(yMin, 0);
    yMax = Math.max(yMax, 0);
  }
  const rawSpan = yMax - yMin;
  const minSpan = metricMode === 'level' ? 0.05 : 2;
  const span = Math.max(rawSpan, minSpan);
  const pad = span * 0.14;
  yMin -= pad;
  yMax += pad;

  const width = 940;
  const height = 470;
  const margin = { top: 28, right: 92, bottom: 72, left: 74 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const yToPx = (val: number) =>
    margin.top + ((yMax - val) / Math.max(1e-9, yMax - yMin)) * plotH;

  // Compute X positions
  const timestamps = activeEpochs.map((e) => new Date(e.survey.timestamp).getTime());
  const validTs = timestamps.every((t) => Number.isFinite(t));
  const minT = validTs && timestamps.length > 0 ? Math.min(...timestamps) : 0;
  const maxT = validTs && timestamps.length > 0 ? Math.max(...timestamps) : 1;

  const xPosBySurveyId = new Map<string, number>();
  activeEpochs.forEach((ep, idx) => {
    let xPx: number;
    if (activeEpochs.length <= 1) {
      xPx = margin.left + plotW * 0.5;
    } else if (xScaleMode === 'time' && validTs && maxT > minT) {
      const t = timestamps[idx];
      xPx = margin.left + ((t - minT) / (maxT - minT)) * plotW;
    } else {
      xPx = margin.left + (idx / (activeEpochs.length - 1)) * plotW;
    }
    xPosBySurveyId.set(ep.survey.id, xPx);
  });

  // Nice Y ticks
  const yTickCount = 6;
  const yStep = (yMax - yMin) / yTickCount;
  const yTicks: number[] = [];
  for (let i = 0; i <= yTickCount; i++) {
    yTicks.push(yMin + yStep * i);
  }

  const handleExportPng = async () => {
    if (!svgRef.current || isExporting) return;
    setIsExporting(true);
    try {
      const safeName = `${project.name}-Levelling-Graph-${metricMode}`
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/_+/g, '_');
      const res = await exportSvgAsPng(svgRef.current, `${safeName}.png`);
      onNotify?.(res.message);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Controls Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Metric Segmented Switch */}
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto rounded-lg border border-slate-200 bg-slate-50 p-0.5 gap-0.5">
              {(
                [
                  { id: 'delta_base', label: 'Δ vs Baseline (mm)' },
                  { id: 'delta_prev', label: 'Δ vs Previous (mm)' },
                  { id: 'level', label: 'Reduced Level (m)' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMetricMode(m.id)}
                  className={`min-h-[38px] rounded-md px-2 sm:px-3 py-1 text-center text-[11px] sm:text-xs leading-tight font-semibold transition-colors ${
                    metricMode === m.id
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setXScaleMode('equal')}
                className={`min-h-[36px] rounded-md px-2.5 text-xs font-semibold transition-colors ${
                  xScaleMode === 'equal'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Equal Steps
              </button>
              <button
                type="button"
                onClick={() => setXScaleMode('time')}
                className={`min-h-[36px] rounded-md px-2.5 text-xs font-semibold transition-colors ${
                  xScaleMode === 'time'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Time Scale
              </button>
            </div>

            {metricMode !== 'level' && (
              <label className="inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showTriggerLines}
                  onChange={(e) => setShowTriggerLines(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-600"
                />
                <span>Trigger Lines</span>
              </label>
            )}
          </div>

          {/* Zoom + Export */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, roundPrecision(z - 0.15, 2)))}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-600 hover:text-slate-900"
                title="Zoom Out"
                aria-label="Zoom out graph"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="px-1.5 text-xs font-mono tabular-nums text-slate-600">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.2, roundPrecision(z + 0.15, 2)))}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-600 hover:text-slate-900"
                title="Zoom In"
                aria-label="Zoom in graph"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center border-l border-slate-200 text-slate-500 hover:text-slate-900"
                title="Reset Zoom"
                aria-label="Reset zoom"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportPng}
              disabled={isExporting}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-400"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Export Graph PNG</span>
            </button>
          </div>
        </div>

        {/* Set / Group Toggles */}
        <div className="pt-2 border-t border-slate-100 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 mr-1">
              Sets ({setNames.length}):
            </span>
            {setNames.map((setName) => {
              const setPoints = levelling.points.filter(
                (p) => (p.setName || 'Default Set') === setName
              );
              const isSetHidden = hiddenSetNames.has(setName);
              return (
                <button
                  key={setName}
                  type="button"
                  onClick={() => onToggleSet(setName)}
                  className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    !isSetHidden
                      ? 'border-sky-300 bg-sky-50 text-sky-900'
                      : 'border-slate-200 bg-slate-50 text-slate-400 line-through'
                  }`}
                >
                  <Check
                    className={`w-3.5 h-3.5 ${
                      !isSetHidden ? 'text-sky-700' : 'opacity-30'
                    }`}
                  />
                  <span>{setName}</span>
                  <span className="font-mono text-[11px] opacity-75">
                    ({setPoints.length})
                  </span>
                </button>
              );
            })}

            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={onShowAllPoints}
                className="min-h-[30px] rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                All On
              </button>
              <button
                type="button"
                onClick={onHideAllPoints}
                className="min-h-[30px] rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                All Off
              </button>
            </div>
          </div>

          {/* Individual Point Toggles */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 mr-1">
              Points ({visibleSeries.length}/{seriesList.length}):
            </span>
            {seriesList.map((s) => {
              const setOff = hiddenSetNames.has(s.point.setName || 'Default Set');
              return (
                <button
                  key={s.point.id}
                  type="button"
                  onClick={() => onTogglePoint(s.point.id)}
                  title={`${s.point.pointId} (${s.point.setName}) — click to toggle`}
                  className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border px-2 text-xs font-mono font-semibold transition-colors ${
                    s.visible
                      ? 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
                      : 'border-slate-200 bg-slate-50 text-slate-400 opacity-65'
                  }`}
                >
                  <LegendShapeIcon shape={s.shape} color={s.visible ? s.color : '#94A3B8'} />
                  <span className={s.visible ? '' : 'line-through'}>{s.point.pointId}</span>
                  {setOff && (
                    <span className="text-[10px] font-sans text-slate-400">(set off)</span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Survey Dates Filter */}
          {sortedSurveys.length > 2 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 mr-1">
                Epochs:
              </span>
              {sortedSurveys.map((ep) => {
                const isOff = hiddenSurveyIds.has(ep.id);
                const isBase = baselineSurvey?.id === ep.id;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => {
                      if (onToggleSurveyId) {
                        onToggleSurveyId(ep.id);
                      } else {
                        setLocalHiddenSurveyIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(ep.id)) next.delete(ep.id);
                          else next.add(ep.id);
                          return next;
                        });
                      }
                    }}
                    className={`min-h-[28px] rounded-md border px-2 text-[11px] font-mono transition-colors ${
                      !isOff
                        ? 'border-slate-300 bg-slate-50 text-slate-800'
                        : 'border-slate-200 bg-white text-slate-400 line-through'
                    }`}
                  >
                    {formatAxisDate(ep.timestamp, hasDuplicateDay)}
                    {isBase ? ' ★' : ''}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main SVG Plot */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 overflow-x-auto">
        {visibleSeries.length === 0 || activeEpochs.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500">
            Turn on at least one Point / Set and one Survey Epoch to display curves.
          </div>
        ) : (
          <div style={{ minWidth: `${Math.round(760 * zoom)}px` }}>
            <svg
              ref={svgRef}
              viewBox={`0 0 ${width} ${height}`}
              className="w-full h-auto select-none"
              role="img"
              aria-label="Levelling point displacement curves"
            >
              <rect x={0} y={0} width={width} height={height} fill="#FFFFFF" />

              {/* Chart Header inside SVG for clean PNG export */}
              <text
                x={margin.left}
                y={17}
                fontSize={12}
                fontWeight="bold"
                fill="#0F172A"
              >
                {project.name} — Levelling{' '}
                {metricMode === 'delta_base'
                  ? 'Displacement vs Baseline (mm)'
                  : metricMode === 'delta_prev'
                  ? 'Incremental Movement vs Previous (mm)'
                  : 'Reduced Level (m)'}
              </text>

              {/* Horizontal Grid + Y Axis Labels */}
              {yTicks.map((tick, idx) => {
                const y = yToPx(tick);
                return (
                  <g key={`yt-${idx}`}>
                    <line
                      x1={margin.left}
                      y1={y}
                      x2={margin.left + plotW}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeWidth={1}
                    />
                    <text
                      x={margin.left - 8}
                      y={y + 4}
                      textAnchor="end"
                      fontSize={10.5}
                      fontFamily="monospace"
                      fill="#475569"
                    >
                      {metricMode === 'level' ? tick.toFixed(3) : tick.toFixed(1)}
                    </text>
                  </g>
                );
              })}

              {/* Zero Baseline Reference */}
              {metricMode !== 'level' && yMin <= 0 && yMax >= 0 && (
                <line
                  x1={margin.left}
                  y1={yToPx(0)}
                  x2={margin.left + plotW}
                  y2={yToPx(0)}
                  stroke="#334155"
                  strokeWidth={1.4}
                />
              )}

              {/* Trigger Threshold Lines */}
              {showTriggerLines &&
                metricMode !== 'level' &&
                nonZeroTriggers.map((trig) => {
                  const lines: number[] = [-trig.thresholdMm];
                  if (plotted.some((v) => v > 0.5)) {
                    lines.push(trig.thresholdMm);
                  }
                  return lines.map((val, lineIdx) => {
                    if (val < yMin || val > yMax) return null;
                    const y = yToPx(val);
                    return (
                      <g key={`${trig.id}-${lineIdx}`}>
                        <line
                          x1={margin.left}
                          y1={y}
                          x2={margin.left + plotW}
                          y2={y}
                          stroke={trig.color}
                          strokeWidth={1.4}
                          strokeDasharray="6 4"
                          opacity={0.88}
                        />
                        <text
                          x={margin.left + plotW + 6}
                          y={y + 3.5}
                          fontSize={9.5}
                          fontWeight="bold"
                          fill={trig.color}
                        >
                          {trig.label} ({val > 0 ? '+' : ''}
                          {val} mm)
                        </text>
                      </g>
                    );
                  });
                })}

              {/* Vertical X Grid + Date Labels */}
              {activeEpochs.map((ep, idx) => {
                const x = xPosBySurveyId.get(ep.survey.id) ?? margin.left;
                const isHovered = inspectedEpoch?.survey.id === ep.survey.id;
                const showLabel =
                  activeEpochs.length <= 10 ||
                  idx === 0 ||
                  idx === activeEpochs.length - 1 ||
                  idx % Math.ceil(activeEpochs.length / 8) === 0;

                return (
                  <g key={`x-${ep.survey.id}`}>
                    <line
                      x1={x}
                      y1={margin.top}
                      x2={x}
                      y2={margin.top + plotH}
                      stroke={isHovered ? '#0284C7' : '#F1F5F9'}
                      strokeWidth={isHovered ? 1.5 : 1}
                    />
                    {showLabel && (
                      <text
                        x={x}
                        y={margin.top + plotH + 16}
                        textAnchor="middle"
                        fontSize={10}
                        fontFamily="monospace"
                        fill={isHovered ? '#0284C7' : '#475569'}
                        fontWeight={isHovered ? 'bold' : 'normal'}
                      >
                        {formatAxisDate(ep.survey.timestamp, hasDuplicateDay)}
                      </text>
                    )}
                    {ep.survey.label && showLabel && (
                      <text
                        x={x}
                        y={margin.top + plotH + 30}
                        textAnchor="middle"
                        fontSize={9}
                        fill="#64748B"
                      >
                        {ep.survey.label.slice(0, 18)}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Plot Frame */}
              <rect
                x={margin.left}
                y={margin.top}
                width={plotW}
                height={plotH}
                fill="none"
                stroke="#CBD5E1"
                strokeWidth={1.2}
              />

              {/* Y Axis Title */}
              <text
                x={18}
                y={margin.top + plotH / 2}
                transform={`rotate(-90, 18, ${margin.top + plotH / 2})`}
                textAnchor="middle"
                fontSize={11}
                fontWeight="bold"
                fill="#334155"
              >
                {metricMode === 'level' ? 'Reduced Level (m)' : 'Displacement (mm)'}
              </text>

              {/* Polylines & Markers per Point */}
              {visibleSeries.map((series) => {
                const coords: Array<{ x: number; y: number; val: number; surveyId: string }> = [];
                for (const ep of activeEpochs) {
                  const v = getVal(ep, series.point);
                  if (v === null || !Number.isFinite(v)) continue;
                  const x = xPosBySurveyId.get(ep.survey.id) ?? margin.left;
                  const y = yToPx(v);
                  coords.push({ x, y, val: v, surveyId: ep.survey.id });
                }
                if (coords.length === 0) return null;

                const dPath = coords
                  .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
                  .join(' ');

                return (
                  <g key={series.point.id}>
                    {coords.length >= 2 && (
                      <path
                        d={dPath}
                        fill="none"
                        stroke={series.color}
                        strokeWidth={2.1}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    )}
                    {coords.map((c) => {
                      const highlighted = inspectedEpoch?.survey.id === c.surveyId;
                      return (
                        <g key={`${series.point.id}-${c.surveyId}`}>
                          {renderMarker(
                            series.shape,
                            c.x,
                            c.y,
                            3.9,
                            series.color,
                            highlighted
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              })}

              {/* Interactive Hover / Click Bands per Epoch */}
              {activeEpochs.map((ep, idx) => {
                const x = xPosBySurveyId.get(ep.survey.id) ?? margin.left;
                const prevX =
                  idx > 0
                    ? xPosBySurveyId.get(activeEpochs[idx - 1].survey.id) ?? margin.left
                    : margin.left;
                const nextX =
                  idx < activeEpochs.length - 1
                    ? xPosBySurveyId.get(activeEpochs[idx + 1].survey.id) ??
                      margin.left + plotW
                    : margin.left + plotW;
                const leftEdge = idx === 0 ? margin.left : (prevX + x) / 2;
                const rightEdge =
                  idx === activeEpochs.length - 1 ? margin.left + plotW : (x + nextX) / 2;

                return (
                  <rect
                    key={`hit-${ep.survey.id}`}
                    x={leftEdge}
                    y={margin.top}
                    width={Math.max(8, rightEdge - leftEdge)}
                    height={plotH}
                    fill="transparent"
                    className="cursor-crosshair"
                    onMouseEnter={() => setHoveredSurveyId(ep.survey.id)}
                    onClick={() => setHoveredSurveyId(ep.survey.id)}
                  />
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Inspected Survey Summary Readout Strip */}
      {inspectedEpoch && visibleSeries.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Inspected Survey
              </span>
              <h4 className="text-sm font-bold text-slate-900">
                {formatDateTimeShort(inspectedEpoch.survey.timestamp)}
                {inspectedEpoch.survey.label ? ` · ${inspectedEpoch.survey.label}` : ''}
              </h4>
            </div>
            {baselineSurvey && (
              <span className="text-xs font-mono text-slate-500">
                Baseline: {formatDateTimeShort(baselineSurvey.timestamp)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
            {visibleSeries.map((s) => {
              const v = getVal(inspectedEpoch, s.point);
              return (
                <div
                  key={s.point.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <LegendShapeIcon shape={s.shape} color={s.color} />
                    <span className="text-xs font-mono font-bold text-slate-800 truncate">
                      {s.point.pointId}
                    </span>
                  </div>
                  <span className="text-xs font-mono tabular-nums font-bold text-slate-900 shrink-0">
                    {formatMetricValue(v, metricMode)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

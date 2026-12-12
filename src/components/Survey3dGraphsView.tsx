import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Image as ImageIcon,
  Layers,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  LevellingTriggerLevel,
  Project,
  ProjectSurvey3dData,
  Survey3dEpoch,
  Survey3dGraphSettings,
  Survey3dPoint,
} from '../types/extensometer';
import {
  DEFAULT_SURVEY3D_TRIGGERS,
  computeLateralMovementMm,
  computePointPerpendicularMm,
  getEffectiveBaselineSurvey3d,
  getPointCoordFromEpoch,
  resolvePointStructureLine,
  sortSurvey3dEpochsChronologically,
} from '../utils/survey3dUtils';
import { formatDateTimeShort, roundPrecision } from '../utils/calculations';
import {
  Survey3dGraphAxis,
  exportSvgAsPng,
} from '../utils/schematicExport';

interface Survey3dGraphsViewProps {
  project: Project;
  survey3d: ProjectSurvey3dData;
  hiddenSetNames: Set<string>;
  hiddenPointIds: Set<string>;
  hiddenSurveyIds: Set<string>;
  onToggleSet: (setName: string) => void;
  onTogglePoint: (pointId: string) => void;
  onToggleSurveyId: (surveyId: string) => void;
  onShowAllPoints: () => void;
  onHideAllPoints: () => void;
  onUpdateTriggers?: (triggers: LevellingTriggerLevel[]) => void;
  onUpdateGraphSettings?: (settings: Survey3dGraphSettings) => void;
  onNotify?: (message: string) => void;
}

type AxisMode = 'ene' | 'all5' | Survey3dGraphAxis;
type MetricMode = 'delta_base' | 'delta_prev' | 'coord';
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

const DEFAULT_AXIS_TITLES: Record<Survey3dGraphAxis, string> = {
  easting: 'Easting Movement (E)',
  northing: 'Northing Movement (N)',
  elevation: 'Elevation Movement (Z / RL)',
  lateral: 'Lateral Movement (Horizontal Resultant)',
  perpendicular: 'Perpendicular Movement (to Wall)',
};

const DEFAULT_Y_AXIS_LABELS: Record<Survey3dGraphAxis, string> = {
  easting: 'Easting Displacement',
  northing: 'Northing Displacement',
  elevation: 'Elevation Displacement',
  lateral: 'Lateral Displacement',
  perpendicular: 'Perpendicular Displacement',
};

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

interface AxisChartCardProps {
  axis: Survey3dGraphAxis;
  structureName: string;
  customTitleTemplate: string;
  customXAxisText: string;
  customYAxisText: string;
  showLogo: boolean;
  logoDataUrl: string | null;
  projectName: string;
  survey3d: ProjectSurvey3dData;
  visiblePoints: Array<{
    point: Survey3dPoint;
    color: string;
    shape: MarkerShape;
  }>;
  sortedSurveys: Survey3dEpoch[];
  baselineSurvey: Survey3dEpoch | null;
  metricMode: MetricMode;
  xScaleMode: XScaleMode;
  showTriggers: boolean;
  triggers: LevellingTriggerLevel[];
  zoomPct: number;
  onPinchZoomPct?: (next: number) => void;
  onNotify?: (message: string) => void;
}

function AxisChartCard({
  axis,
  structureName,
  customTitleTemplate,
  customXAxisText,
  customYAxisText,
  showLogo,
  logoDataUrl,
  projectName,
  survey3d,
  visiblePoints,
  sortedSurveys,
  baselineSurvey,
  metricMode,
  xScaleMode,
  showTriggers,
  triggers,
  zoomPct,
  onPinchZoomPct,
  onNotify,
}: AxisChartCardProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pinchRef = useRef<{ startDist: number; startZoomPct: number } | null>(null);
  const [hovered, setHovered] = useState<{
    pointId: string;
    surveyIdx: number;
    value: number;
  } | null>(null);

  const isDerivedVectorAxis = axis === 'lateral' || axis === 'perpendicular';
  const effectiveMetric: MetricMode =
    isDerivedVectorAxis && metricMode === 'coord' ? 'delta_base' : metricMode;

  const series = useMemo(() => {
    const lines = survey3d.structureLines ?? [];
    return visiblePoints.map((vp) => {
      const pt = vp.point;
      const baseEpochCoord = getPointCoordFromEpoch(baselineSurvey, pt);
      const baseE = baseEpochCoord?.easting ?? pt.baseEasting;
      const baseN = baseEpochCoord?.northing ?? pt.baseNorthing;
      const baseZ = baseEpochCoord?.elevation ?? pt.baseElevation;
      const assignedLine = resolvePointStructureLine(pt, lines);

      let prevCoord: { easting: number; northing: number; elevation: number } | null = null;
      const values = sortedSurveys.map((sv) => {
        const cur = getPointCoordFromEpoch(sv, pt);
        if (!cur) return null;

        let out: number | null = null;
        if (axis === 'lateral') {
          const refE = effectiveMetric === 'delta_base' ? baseE : prevCoord?.easting ?? null;
          const refN = effectiveMetric === 'delta_base' ? baseN : prevCoord?.northing ?? null;
          if (refE !== null && refN !== null) {
            const dE = (cur.easting - refE) * 1000;
            const dN = (cur.northing - refN) * 1000;
            out = computeLateralMovementMm(dE, dN).lateralMm;
          } else if (effectiveMetric === 'delta_prev') {
            out = 0;
          }
        } else if (axis === 'perpendicular') {
          if (assignedLine) {
            const refE = effectiveMetric === 'delta_base' ? baseE : prevCoord?.easting ?? null;
            const refN = effectiveMetric === 'delta_base' ? baseN : prevCoord?.northing ?? null;
            if (refE !== null && refN !== null) {
              const dE = (cur.easting - refE) * 1000;
              const dN = (cur.northing - refN) * 1000;
              out = computePointPerpendicularMm(dE, dN, assignedLine).perpMm;
            } else if (effectiveMetric === 'delta_prev') {
              out = 0;
            }
          }
        } else {
          const curVal = cur[axis];
          const baseVal =
            axis === 'easting' ? baseE : axis === 'northing' ? baseN : baseZ;
          const prevVal = prevCoord ? prevCoord[axis] : null;
          if (effectiveMetric === 'coord') {
            out = roundPrecision(curVal, 4);
          } else if (effectiveMetric === 'delta_base') {
            out =
              baseVal !== null
                ? roundPrecision((curVal - baseVal) * 1000, 2)
                : null;
          } else {
            out =
              prevVal !== null ? roundPrecision((curVal - prevVal) * 1000, 2) : 0;
          }
        }

        prevCoord = cur;
        return out;
      });

      return { ...vp, assignedLine, values };
    });
  }, [
    visiblePoints,
    sortedSurveys,
    baselineSurvey,
    axis,
    effectiveMetric,
    survey3d.structureLines,
  ]);

  const numericVals = useMemo(() => {
    const arr: number[] = [];
    for (const s of series) {
      for (const v of s.values) {
        if (v !== null && Number.isFinite(v)) arr.push(v);
      }
    }
    return arr;
  }, [series]);

  const yDomain = useMemo(() => {
    if (numericVals.length === 0) {
      return effectiveMetric === 'coord'
        ? { min: 0, max: 1 }
        : axis === 'lateral'
        ? { min: 0, max: 10 }
        : { min: -10, max: 10 };
    }
    let min = Math.min(...numericVals);
    let max = Math.max(...numericVals);
    if (effectiveMetric !== 'coord') {
      min = axis === 'lateral' ? 0 : Math.min(min, 0);
      max = Math.max(max, 0);
      if (showTriggers) {
        const pos = triggers
          .filter((t) => t.thresholdMm > 0)
          .map((t) => t.thresholdMm);
        if (pos.length > 0) {
          const maxTrig = Math.max(...pos);
          if (max > 0.5 || axis === 'lateral') max = Math.max(max, maxTrig * 0.5);
          if (axis !== 'lateral' && min < -0.5) min = Math.min(min, -maxTrig * 0.5);
        }
      }
    }
    const span = Math.max(effectiveMetric === 'coord' ? 0.01 : 4, max - min);
    return {
      min: axis === 'lateral' && effectiveMetric !== 'coord' ? 0 : min - span * 0.14,
      max: max + span * 0.14,
    };
  }, [numericVals, effectiveMetric, axis, showTriggers, triggers]);

  const svgW = 940;
  const svgH = 385;
  const pad = { left: 74, right: 118, top: 64, bottom: 68 };
  const plotW = svgW - pad.left - pad.right;
  const plotH = svgH - pad.top - pad.bottom;

  const xPositions = useMemo(() => {
    if (sortedSurveys.length <= 1) return [pad.left + plotW / 2];
    if (xScaleMode === 'time') {
      const times = sortedSurveys.map((s) => new Date(s.timestamp).getTime());
      const minT = Math.min(...times);
      const maxT = Math.max(...times);
      const span = Math.max(1, maxT - minT);
      return times.map((t) => pad.left + ((t - minT) / span) * plotW);
    }
    return sortedSurveys.map(
      (_, i) => pad.left + (i / (sortedSurveys.length - 1)) * plotW
    );
  }, [sortedSurveys, xScaleMode, pad.left, plotW]);

  const yToPx = (val: number) => {
    const span = Math.max(1e-6, yDomain.max - yDomain.min);
    return pad.top + ((yDomain.max - val) / span) * plotH;
  };

  const hoveredPoint = hovered
    ? series.find((s) => s.point.pointId === hovered.pointId)
    : null;
  const hoveredSurvey = hovered ? sortedSurveys[hovered.surveyIdx] : null;

  const unitLabel = effectiveMetric === 'coord' ? 'm' : 'mm';
  const defaultTitle =
    structureName && structureName !== 'All Structures'
      ? `${structureName} — ${DEFAULT_AXIS_TITLES[axis]}`
      : DEFAULT_AXIS_TITLES[axis];

  const resolvedChartTitle = useMemo(() => {
    const tpl = customTitleTemplate.trim();
    if (!tpl) return defaultTitle;
    return tpl
      .replace(/\{structure\}/gi, structureName || projectName)
      .replace(/\{axis\}/gi, DEFAULT_AXIS_TITLES[axis])
      .replace(/\{project\}/gi, projectName);
  }, [customTitleTemplate, defaultTitle, structureName, axis, projectName]);

  const resolvedYAxisLabel = useMemo(() => {
    const tpl = customYAxisText.trim();
    if (!tpl) {
      return effectiveMetric === 'coord'
        ? `${DEFAULT_Y_AXIS_LABELS[axis]} (m)`
        : `${DEFAULT_Y_AXIS_LABELS[axis]} (${unitLabel})`;
    }
    return tpl
      .replace(/\{axis\}/gi, DEFAULT_Y_AXIS_LABELS[axis])
      .replace(/\{unit\}/gi, unitLabel);
  }, [customYAxisText, axis, effectiveMetric, unitLabel]);

  const resolvedXAxisLabel = customXAxisText.trim() || 'Monitoring Date';

  const perpConventionNote = useMemo(() => {
    if (axis !== 'perpendicular') return '';
    const uniqueLines = Array.from(
      new Map(
        series
          .map((s) => s.assignedLine)
          .filter((l): l is NonNullable<typeof l> => Boolean(l))
          .map((l) => [l.id, l])
      ).values()
    );
    if (uniqueLines.length === 0) return 'No points assigned to a Wall Line yet';
    if (uniqueLines.length === 1) {
      const l = uniqueLines[0];
      return `${l.name}: + = ${l.positiveLabel || '+ Normal'} | − = ${
        l.negativeLabel || '− Normal'
      }`;
    }
    return `${uniqueLines.length} wall lines active (+ / − per wall convention)`;
  }, [axis, series]);

  const metricSubtitle =
    axis === 'perpendicular' && perpConventionNote
      ? perpConventionNote
      : effectiveMetric === 'delta_base'
      ? 'Displacement vs Baseline (mm)'
      : effectiveMetric === 'delta_prev'
      ? 'Incremental Shift vs Previous (mm)'
      : 'Absolute Coordinate (m)';

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      {/* Header strip */}
      <div className="border-b border-slate-200 bg-slate-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">{resolvedChartTitle}</h3>
          <p className="text-xs text-slate-500">{metricSubtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hovered && hoveredSurvey && hoveredPoint && (
            <div className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-mono text-sky-950">
              <span className="font-bold">{hovered.pointId}</span> ·{' '}
              <span>{formatDateTimeShort(hoveredSurvey.timestamp)}</span> ·{' '}
              <span className="font-bold">
                {effectiveMetric === 'coord'
                  ? `${hovered.value.toFixed(4)} m`
                  : axis === 'lateral'
                  ? `${hovered.value.toFixed(2)} mm`
                  : `${hovered.value >= 0 ? '+' : ''}${hovered.value.toFixed(2)} mm`}
              </span>
            </div>
          )}
          <button
            type="button"
            disabled={numericVals.length === 0 || sortedSurveys.length === 0}
            onClick={async () => {
              if (!svgRef.current) return;
              const safe = `${projectName}-${structureName}-3D_${axis}_Graph`
                .replace(/[^a-zA-Z0-9_-]+/g, '_')
                .replace(/_+/g, '_');
              const res = await exportSvgAsPng(svgRef.current, `${safe}.png`);
              onNotify?.(res.message);
            }}
            className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      {/* Plot area */}
      {series.length === 0 || sortedSurveys.length === 0 || numericVals.length === 0 ? (
        <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
          {sortedSurveys.length === 0
            ? 'Add or import at least one survey set to plot movement.'
            : axis === 'perpendicular'
            ? 'No visible prism points are assigned to a Wall / Structure Line yet. Assign points or sets in Map & Sketches.'
            : 'All prism points are hidden or have no coordinate data.'}
        </div>
      ) : (
        <div
          className="overflow-x-auto bg-white touch-pan-x touch-pan-y"
          data-no-swipe="true"
          onTouchStart={(e) => {
            if (e.touches.length === 2 && onPinchZoomPct) {
              const dx = e.touches[0].clientX - e.touches[1].clientX;
              const dy = e.touches[0].clientY - e.touches[1].clientY;
              pinchRef.current = {
                startDist: Math.max(8, Math.hypot(dx, dy)),
                startZoomPct: zoomPct,
              };
            }
          }}
          onTouchMove={(e) => {
            if (e.touches.length === 2 && pinchRef.current && onPinchZoomPct) {
              const dx = e.touches[0].clientX - e.touches[1].clientX;
              const dy = e.touches[0].clientY - e.touches[1].clientY;
              const dist = Math.max(8, Math.hypot(dx, dy));
              const nextPct = Math.round(
                Math.min(
                  250,
                  Math.max(
                    100,
                    pinchRef.current.startZoomPct * (dist / pinchRef.current.startDist)
                  )
                )
              );
              onPinchZoomPct(nextPct);
            }
          }}
          onTouchEnd={() => {
            pinchRef.current = null;
          }}
          onTouchCancel={() => {
            pinchRef.current = null;
          }}
        >
          <div
            style={{ width: `${zoomPct}%`, minWidth: '100%' }}
            className="transition-[width] duration-150"
          >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto block select-none bg-white"
              role="img"
              aria-label={`${resolvedChartTitle} chart`}
            >
              <rect x={0} y={0} width={svgW} height={svgH} fill="#FFFFFF" />

              {/* Chart Header inside SVG: Title at top + Company Logo top-right */}
              <text
                x={pad.left}
                y={26}
                fontSize={16}
                fontWeight={800}
                fill="#0F172A"
              >
                {resolvedChartTitle.slice(0, 74)}
              </text>
              <text x={pad.left} y={44} fontSize={11} fontWeight={500} fill="#64748B">
                {`${projectName} · ${metricSubtitle}`.slice(0, 92)}
              </text>

              {showLogo && logoDataUrl && (
                <image
                  href={logoDataUrl}
                  x={svgW - 154}
                  y={10}
                  width={136}
                  height={42}
                  preserveAspectRatio="xMaxYMid meet"
                />
              )}

              {/* Plot Frame */}
              <rect
                x={pad.left}
                y={pad.top}
                width={plotW}
                height={plotH}
                fill="#F8FAFC"
                stroke="#CBD5E1"
                strokeWidth={1}
              />

              {/* Horizontal grid + Y ticks */}
              {[0, 0.25, 0.5, 0.75, 1].map((f, idx) => {
                const v = yDomain.min + (yDomain.max - yDomain.min) * (1 - f);
                const py = pad.top + f * plotH;
                return (
                  <g key={idx}>
                    <line
                      x1={pad.left}
                      y1={py}
                      x2={pad.left + plotW}
                      y2={py}
                      stroke="#E2E8F0"
                      strokeWidth={1}
                    />
                    <text
                      x={pad.left - 8}
                      y={py + 4}
                      textAnchor="end"
                      fontSize={11}
                      fill="#475569"
                      fontFamily="ui-monospace, monospace"
                    >
                      {effectiveMetric === 'coord'
                        ? v.toFixed(3)
                        : axis === 'lateral'
                        ? v.toFixed(1)
                        : `${v >= 0 ? '+' : ''}${v.toFixed(1)}`}
                    </text>
                  </g>
                );
              })}

              {/* Editable Vertical (Y) Axis Label */}
              <text
                x={18}
                y={pad.top + plotH / 2}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={700}
                fill="#334155"
                transform={`rotate(-90 18 ${pad.top + plotH / 2})`}
              >
                {resolvedYAxisLabel}
              </text>

              {/* Zero reference line */}
              {effectiveMetric !== 'coord' &&
                yDomain.min <= 0 &&
                yDomain.max >= 0 && (
                  <line
                    x1={pad.left}
                    y1={yToPx(0)}
                    x2={pad.left + plotW}
                    y2={yToPx(0)}
                    stroke="#475569"
                    strokeWidth={1.3}
                  />
                )}

              {/* Trigger reference lines */}
              {effectiveMetric !== 'coord' &&
                showTriggers &&
                triggers
                  .filter((t) => t.thresholdMm > 0)
                  .map((trig) => {
                    const posIn =
                      trig.thresholdMm >= yDomain.min &&
                      trig.thresholdMm <= yDomain.max;
                    const negIn =
                      axis !== 'lateral' &&
                      -trig.thresholdMm >= yDomain.min &&
                      -trig.thresholdMm <= yDomain.max;
                    return (
                      <g key={trig.id}>
                        {posIn && (
                          <g>
                            <line
                              x1={pad.left}
                              y1={yToPx(trig.thresholdMm)}
                              x2={pad.left + plotW}
                              y2={yToPx(trig.thresholdMm)}
                              stroke={trig.color}
                              strokeWidth={1.5}
                              strokeDasharray="6 4"
                            />
                            <text
                              x={pad.left + plotW + 6}
                              y={yToPx(trig.thresholdMm) + 4}
                              fontSize={10}
                              fontWeight={700}
                              fill={trig.color}
                            >
                              {axis === 'lateral' ? '' : '+'}
                              {trig.thresholdMm} {trig.label}
                            </text>
                          </g>
                        )}
                        {negIn && (
                          <g>
                            <line
                              x1={pad.left}
                              y1={yToPx(-trig.thresholdMm)}
                              x2={pad.left + plotW}
                              y2={yToPx(-trig.thresholdMm)}
                              stroke={trig.color}
                              strokeWidth={1.5}
                              strokeDasharray="6 4"
                            />
                            <text
                              x={pad.left + plotW + 6}
                              y={yToPx(-trig.thresholdMm) + 4}
                              fontSize={10}
                              fontWeight={700}
                              fill={trig.color}
                            >
                              -{trig.thresholdMm} {trig.label}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}

              {/* X-axis vertical lines & date labels */}
              {sortedSurveys.map((sv, idx) => {
                const px = xPositions[idx];
                const step = Math.max(1, Math.ceil(sortedSurveys.length / 8));
                const showLbl =
                  idx % step === 0 || idx === sortedSurveys.length - 1;
                const d = new Date(sv.timestamp);
                const dateShort = Number.isNaN(d.getTime())
                  ? sv.timestamp.slice(0, 10)
                  : d.toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    });

                return (
                  <g key={sv.id}>
                    <line
                      x1={px}
                      y1={pad.top}
                      x2={px}
                      y2={pad.top + plotH}
                      stroke="#E2E8F0"
                      strokeWidth={1}
                    />
                    {showLbl && (
                      <g>
                        <text
                          x={px}
                          y={pad.top + plotH + 17}
                          textAnchor="middle"
                          fontSize={10.5}
                          fontWeight={600}
                          fill="#334155"
                        >
                          {dateShort}
                        </text>
                        {sv.label && (
                          <text
                            x={px}
                            y={pad.top + plotH + 31}
                            textAnchor="middle"
                            fontSize={9.5}
                            fill="#64748B"
                          >
                            {sv.label.slice(0, 14)}
                          </text>
                        )}
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Editable Horizontal (X) Axis Label */}
              <text
                x={pad.left + plotW / 2}
                y={svgH - 12}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={700}
                fill="#334155"
              >
                {resolvedXAxisLabel}
              </text>

              {/* Series polylines & markers */}
              {series.map((s) => {
                const segs: string[] = [];
                let cur: string[] = [];
                s.values.forEach((v, idx) => {
                  if (v === null) {
                    if (cur.length > 0) {
                      segs.push(cur.join(' '));
                      cur = [];
                    }
                    return;
                  }
                  const cmd = cur.length === 0 ? 'M' : 'L';
                  cur.push(`${cmd} ${xPositions[idx].toFixed(1)} ${yToPx(v).toFixed(1)}`);
                });
                if (cur.length > 0) segs.push(cur.join(' '));

                return (
                  <g key={s.point.id}>
                    {segs.map((d, si) => (
                      <path
                        key={si}
                        d={d}
                        fill="none"
                        stroke={s.color}
                        strokeWidth={
                          hovered?.pointId === s.point.pointId ? 3.2 : 2.1
                        }
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ))}
                    {s.values.map((v, idx) => {
                      if (v === null) return null;
                      const isHov =
                        hovered?.pointId === s.point.pointId &&
                        hovered?.surveyIdx === idx;
                      return (
                        <g
                          key={idx}
                          style={{ cursor: 'pointer' }}
                          onMouseEnter={() =>
                            setHovered({
                              pointId: s.point.pointId,
                              surveyIdx: idx,
                              value: v,
                            })
                          }
                          onClick={() =>
                            setHovered({
                              pointId: s.point.pointId,
                              surveyIdx: idx,
                              value: v,
                            })
                          }
                          onMouseLeave={() => setHovered(null)}
                        >
                          {renderMarker(
                            s.shape,
                            xPositions[idx],
                            yToPx(v),
                            4.5,
                            s.color,
                            isHov
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}

      {/* Legend cleanly placed below chart */}
      {series.length > 0 && (
        <div className="border-t border-slate-100 bg-slate-50/70 px-3.5 py-2.5 flex flex-wrap gap-2">
          {series.map((s) => {
            const lastVal = [...s.values].reverse().find((v) => v !== null) ?? null;
            return (
              <span
                key={s.point.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
              >
                <span
                  className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <span className="font-mono font-bold text-slate-900">
                  {s.point.pointId}
                </span>
                {lastVal !== null && (
                  <span className="font-mono text-slate-600">
                    {effectiveMetric === 'coord'
                      ? `${lastVal.toFixed(4)}m`
                      : axis === 'lateral'
                      ? `${lastVal.toFixed(1)}mm`
                      : `${lastVal >= 0 ? '+' : ''}${lastVal.toFixed(1)}mm`}
                  </span>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Survey3dGraphsView({
  project,
  survey3d,
  hiddenSetNames,
  hiddenPointIds,
  hiddenSurveyIds,
  onToggleSet,
  onTogglePoint,
  onToggleSurveyId,
  onShowAllPoints,
  onHideAllPoints,
  onUpdateTriggers,
  onUpdateGraphSettings,
  onNotify,
}: Survey3dGraphsViewProps) {
  const [axisMode, setAxisMode] = useState<AxisMode>('ene');
  const [metricMode, setMetricMode] = useState<MetricMode>('delta_base');
  const [xScaleMode, setXScaleMode] = useState<XScaleMode>('equal');
  const [showTriggers, setShowTriggers] = useState(true);
  const [showTriggerSetup, setShowTriggerSetup] = useState(false);
  const [showLabelsPanel, setShowLabelsPanel] = useState(false);
  const [selectedStructureFilter, setSelectedStructureFilter] = useState<string>('ALL');
  const [newTrigLabel, setNewTrigLabel] = useState('');
  const [newTrigMm, setNewTrigMm] = useState('18');
  const [newTrigColor, setNewTrigColor] = useState('#9333EA');
  const [zoomPct, setZoomPct] = useState(100);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);

  const [localGraphSettings, setLocalGraphSettings] = useState<Survey3dGraphSettings>(() => ({
    customTitle: survey3d.graphSettings?.customTitle ?? '',
    xAxisLabel: survey3d.graphSettings?.xAxisLabel ?? 'Monitoring Date',
    yAxisLabel: survey3d.graphSettings?.yAxisLabel ?? '',
    showLogo: survey3d.graphSettings?.showLogo ?? true,
    groupByStructure: survey3d.graphSettings?.groupByStructure ?? false,
  }));

  const graphSettings: Survey3dGraphSettings = survey3d.graphSettings
    ? {
        customTitle: survey3d.graphSettings.customTitle ?? '',
        xAxisLabel: survey3d.graphSettings.xAxisLabel ?? 'Monitoring Date',
        yAxisLabel: survey3d.graphSettings.yAxisLabel ?? '',
        showLogo: survey3d.graphSettings.showLogo ?? true,
        groupByStructure: survey3d.graphSettings.groupByStructure ?? false,
      }
    : localGraphSettings;

  const updateGraphSettings = (patch: Partial<Survey3dGraphSettings>) => {
    const next: Survey3dGraphSettings = { ...graphSettings, ...patch };
    setLocalGraphSettings(next);
    onUpdateGraphSettings?.(next);
  };

  // Pre-load & cache company logo as inline white-backed PNG data URL so SVG + PNG export render reliably
  useEffect(() => {
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        setLogoDataUrl(canvas.toDataURL('image/png'));
      } catch {
        // ignore canvas errors
      }
    };
    img.src = '/assets/aistudio/image_59022db4.png';
    return () => {
      active = false;
    };
  }, []);

  const allSortedSurveys = useMemo(
    () => sortSurvey3dEpochsChronologically(survey3d.surveys),
    [survey3d.surveys]
  );

  const sortedSurveys = useMemo(
    () => allSortedSurveys.filter((sv) => !hiddenSurveyIds.has(sv.id)),
    [allSortedSurveys, hiddenSurveyIds]
  );

  const baselineSurvey = useMemo(
    () => getEffectiveBaselineSurvey3d(survey3d),
    [survey3d]
  );

  const setNames = useMemo(() => {
    const uniq = new Set<string>();
    for (const p of survey3d.points) uniq.add(p.setName || 'Prism Group');
    return Array.from(uniq);
  }, [survey3d.points]);

  const pointMeta = useMemo(() => {
    return survey3d.points.map((pt, idx) => ({
      point: pt,
      color: SERIES_COLORS[idx % SERIES_COLORS.length],
      shape: MARKER_SHAPES[idx % MARKER_SHAPES.length],
    }));
  }, [survey3d.points]);

  const visiblePoints = useMemo(() => {
    return pointMeta.filter(
      (pm) =>
        !hiddenSetNames.has(pm.point.setName || 'Prism Group') &&
        !hiddenPointIds.has(pm.point.id)
    );
  }, [pointMeta, hiddenSetNames, hiddenPointIds]);

  // Structure / Area groups: prefer assigned wall line name, fallback to point.setName
  const structureGroups = useMemo(() => {
    const map = new Map<string, typeof visiblePoints>();
    const lines = survey3d.structureLines ?? [];
    for (const vp of visiblePoints) {
      const wall = resolvePointStructureLine(vp.point, lines);
      const groupName = wall?.name || vp.point.setName || 'Prism Group';
      const arr = map.get(groupName) ?? [];
      arr.push(vp);
      map.set(groupName, arr);
    }
    return Array.from(map.entries()).map(([name, points]) => ({ name, points }));
  }, [visiblePoints, survey3d.structureLines]);

  const axesToShow: Survey3dGraphAxis[] = useMemo(() => {
    if (axisMode === 'ene') return ['easting', 'northing', 'elevation'];
    if (axisMode === 'all5') {
      return ['easting', 'northing', 'elevation', 'lateral', 'perpendicular'];
    }
    return [axisMode];
  }, [axisMode]);

  const renderedGroups = useMemo(() => {
    if (!graphSettings.groupByStructure) {
      return [{ name: 'All Structures', points: visiblePoints }];
    }
    if (selectedStructureFilter !== 'ALL') {
      const found = structureGroups.find((g) => g.name === selectedStructureFilter);
      return found ? [found] : structureGroups;
    }
    return structureGroups;
  }, [
    graphSettings.groupByStructure,
    selectedStructureFilter,
    structureGroups,
    visiblePoints,
  ]);

  return (
    <div className="space-y-4">
      {/* Controls Card — Wrapping Flex/Grid, Non-Overlapping */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2.5">
          {/* Axis Switcher */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
            {(
              [
                { id: 'ene', label: 'E, N & Elev' },
                { id: 'all5', label: 'All 5 Axes' },
                { id: 'easting', label: 'Easting (E)' },
                { id: 'northing', label: 'Northing (N)' },
                { id: 'elevation', label: 'Elevation (Z)' },
                { id: 'lateral', label: 'Lateral' },
                { id: 'perpendicular', label: 'Perpendicular' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAxisMode(opt.id)}
                className={`min-h-[38px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                  axisMode === opt.id
                    ? 'bg-white text-sky-900 border border-sky-200 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Metric Switcher */}
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1 shrink-0">
            {(
              [
                { id: 'delta_base', label: 'Δ Base (mm)' },
                { id: 'delta_prev', label: 'Δ Prev (mm)' },
                { id: 'coord', label: 'Coord (m)' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMetricMode(m.id)}
                className={`min-h-[38px] rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                  metricMode === m.id
                    ? 'bg-white text-sky-900 border border-sky-200 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Grouping, Labels/Logo, Scale, Triggers & Zoom */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                updateGraphSettings({
                  groupByStructure: !graphSettings.groupByStructure,
                })
              }
              className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                graphSettings.groupByStructure
                  ? 'border-violet-400 bg-violet-50 text-violet-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {graphSettings.groupByStructure
                  ? `By Structure (${structureGroups.length})`
                  : 'Combined Graph'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowLabelsPanel((v) => !v)}
              className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                showLabelsPanel
                  ? 'border-sky-400 bg-sky-50 text-sky-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Type className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Title, Axes &amp; Logo</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setXScaleMode((m) => (m === 'equal' ? 'time' : 'equal'))
              }
              className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              X-Axis: {xScaleMode === 'equal' ? 'Equal Steps' : 'Time Scale'}
            </button>

            {metricMode !== 'coord' && (
              <button
                type="button"
                onClick={() => setShowTriggers((v) => !v)}
                className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  showTriggers
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                Trigger Lines: {showTriggers ? 'On' : 'Off'}
              </button>
            )}

            {onUpdateTriggers && (
              <button
                type="button"
                onClick={() => {
                  const next = !showTriggerSetup;
                  setShowTriggerSetup(next);
                  if (next && !showTriggers) setShowTriggers(true);
                }}
                className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  showTriggerSetup
                    ? 'border-sky-400 bg-sky-50 text-sky-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Setup Triggers</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoomPct((z) => Math.max(100, z - 25))}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              title="Zoom out graphs"
            >
              <ZoomOut className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="text-xs font-mono font-semibold text-slate-600 px-1.5">
              {zoomPct}%
            </span>
            <button
              type="button"
              onClick={() => setZoomPct((z) => Math.min(250, z + 25))}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              title="Zoom in graphs"
            >
              <ZoomIn className="w-4 h-4" aria-hidden="true" />
            </button>
            {zoomPct !== 100 && (
              <button
                type="button"
                onClick={() => setZoomPct(100)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Fit</span>
              </button>
            )}
          </div>
        </div>

        {/* Separate Structure Selector when grouped by Structure */}
        {graphSettings.groupByStructure && structureGroups.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <span className="text-xs font-bold text-violet-900 mr-1">
              Structure / Area:
            </span>
            <button
              type="button"
              onClick={() => setSelectedStructureFilter('ALL')}
              className={`min-h-[32px] rounded-lg border px-2.5 text-xs font-semibold ${
                selectedStructureFilter === 'ALL'
                  ? 'border-violet-600 bg-violet-600 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              All Structures ({structureGroups.length})
            </button>
            {structureGroups.map((sg) => (
              <button
                key={sg.name}
                type="button"
                onClick={() => setSelectedStructureFilter(sg.name)}
                className={`min-h-[32px] rounded-lg border px-2.5 text-xs font-semibold ${
                  selectedStructureFilter === sg.name
                    ? 'border-violet-600 bg-violet-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {sg.name} ({sg.points.length})
              </button>
            ))}
          </div>
        )}

        {/* Report Graph Title, Axis Labels & Top-Right Logo Editor */}
        {showLabelsPanel && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Monitoring Report Chart Title, Axis Labels &amp; Logo
                </div>
                <div className="text-[11px] text-slate-600">
                  Tip: Use <code className="font-mono">{'{structure}'}</code> and{' '}
                  <code className="font-mono">{'{axis}'}</code> in the Title so each wall &amp;
                  direction graph auto-labels cleanly for reports and PNG exports.
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateGraphSettings({
                    customTitle: '',
                    xAxisLabel: 'Monitoring Date',
                    yAxisLabel: '',
                    showLogo: true,
                  })
                }
                className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Reset Labels
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Graph Title (Top of Chart)
                </label>
                <input
                  type="text"
                  value={graphSettings.customTitle ?? ''}
                  onChange={(e) =>
                    updateGraphSettings({ customTitle: e.target.value })
                  }
                  placeholder="Default: {structure} — {axis}"
                  className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Vertical (Y) Axis Text
                </label>
                <input
                  type="text"
                  value={graphSettings.yAxisLabel ?? ''}
                  onChange={(e) =>
                    updateGraphSettings({ yAxisLabel: e.target.value })
                  }
                  placeholder="Default: {axis} ({unit})"
                  className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Horizontal (X) Axis Text
                </label>
                <input
                  type="text"
                  value={graphSettings.xAxisLabel ?? ''}
                  onChange={(e) =>
                    updateGraphSettings({ xAxisLabel: e.target.value })
                  }
                  placeholder="Monitoring Date"
                  className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  updateGraphSettings({ showLogo: !(graphSettings.showLogo ?? true) })
                }
                className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                  graphSettings.showLogo ?? true
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  Company Logo (Top-Right): {graphSettings.showLogo ?? true ? 'Shown' : 'Hidden'}
                </span>
              </button>
              {logoDataUrl && (graphSettings.showLogo ?? true) && (
                <img
                  src={logoDataUrl}
                  alt="Company logo preview"
                  className="h-7 w-auto rounded border border-slate-200 bg-white px-1.5 py-0.5 object-contain"
                />
              )}
            </div>
          </div>
        )}

        {/* Inline Trigger Thresholds Setup Panel */}
        {showTriggerSetup && onUpdateTriggers && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Trigger Thresholds (± mm)
                </div>
                <div className="text-[11px] text-slate-600">
                  Changes update the dashed trigger lines on E, N, Elevation, Lateral, and
                  Perpendicular graphs immediately.
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onUpdateTriggers(
                    DEFAULT_SURVEY3D_TRIGGERS.map((t) => ({ ...t }))
                  );
                  onNotify?.('Reset trigger thresholds to defaults');
                }}
                className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Reset Defaults
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {survey3d.triggers.map((trig) => (
                <div
                  key={trig.id}
                  className="rounded-lg border border-slate-200 bg-white p-2.5 flex items-center gap-1.5"
                >
                  <input
                    type="color"
                    aria-label={`${trig.label} colour`}
                    value={trig.color}
                    onChange={(e) => {
                      const color = e.target.value;
                      onUpdateTriggers(
                        survey3d.triggers.map((t) =>
                          t.id === trig.id ? { ...t, color } : t
                        )
                      );
                    }}
                    className="w-7 h-7 rounded border border-slate-300 bg-white shrink-0 cursor-pointer"
                  />
                  <input
                    type="text"
                    aria-label="Trigger name"
                    value={trig.label}
                    onChange={(e) => {
                      const label = e.target.value;
                      onUpdateTriggers(
                        survey3d.triggers.map((t) =>
                          t.id === trig.id ? { ...t, label } : t
                        )
                      );
                    }}
                    className="min-w-0 flex-1 min-h-[32px] rounded-md border border-slate-200 px-2 text-xs font-semibold text-slate-900"
                  />
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    aria-label={`${trig.label} threshold mm`}
                    value={trig.thresholdMm}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      const updated = survey3d.triggers
                        .map((t) =>
                          t.id === trig.id ? { ...t, thresholdMm: val } : t
                        )
                        .sort((a, b) => a.thresholdMm - b.thresholdMm);
                      onUpdateTriggers(updated);
                    }}
                    className="w-16 min-h-[32px] rounded-md border border-slate-300 px-1.5 text-xs font-mono font-bold text-right"
                  />
                  <span className="text-[11px] text-slate-500">mm</span>
                  {survey3d.triggers.length > 1 && trig.thresholdMm > 0 && (
                    <button
                      type="button"
                      title={`Delete ${trig.label}`}
                      onClick={() => {
                        onUpdateTriggers(
                          survey3d.triggers.filter((t) => t.id !== trig.id)
                        );
                      }}
                      className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTrigLabel.trim()) return;
                const mm = Math.max(0.5, Number(newTrigMm) || 15);
                const nextTrig: LevellingTriggerLevel = {
                  id: `s3d-trig-${Date.now()}`,
                  label: newTrigLabel.trim(),
                  thresholdMm: mm,
                  color: newTrigColor,
                };
                onUpdateTriggers(
                  [...survey3d.triggers, nextTrig].sort(
                    (a, b) => a.thresholdMm - b.thresholdMm
                  )
                );
                setNewTrigLabel('');
                onNotify?.(`Added trigger "${nextTrig.label}" (±${mm} mm)`);
              }}
              className="flex flex-wrap items-center gap-2 pt-2 border-t border-amber-200/70"
            >
              <input
                type="text"
                value={newTrigLabel}
                onChange={(e) => setNewTrigLabel(e.target.value)}
                placeholder="New trigger name..."
                className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              />
              <input
                type="number"
                min={0.5}
                step={0.5}
                value={newTrigMm}
                onChange={(e) => setNewTrigMm(e.target.value)}
                className="w-20 min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono"
              />
              <span className="text-xs text-slate-600">mm</span>
              <input
                type="color"
                value={newTrigColor}
                onChange={(e) => setNewTrigColor(e.target.value)}
                className="w-9 h-[34px] rounded-lg border border-slate-300 bg-white p-0.5 cursor-pointer"
              />
              <button
                type="submit"
                className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Trigger</span>
              </button>
            </form>
          </div>
        )}

        {/* Toggle Sets, Individual Points & Survey Sets */}
        <div className="pt-2 border-t border-slate-100 space-y-2.5">
          {setNames.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-500 mr-1">Sets:</span>
              {setNames.map((sn) => {
                const visible = !hiddenSetNames.has(sn);
                return (
                  <button
                    key={sn}
                    type="button"
                    onClick={() => onToggleSet(sn)}
                    className={`min-h-[32px] inline-flex items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                      visible
                        ? 'border-sky-300 bg-sky-50 text-sky-900'
                        : 'border-slate-200 bg-slate-50 text-slate-400 line-through'
                    }`}
                  >
                    {visible && <Check className="w-3 h-3" aria-hidden="true" />}
                    <span>{sn}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={onShowAllPoints}
                className="min-h-[32px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 ml-auto"
              >
                All On
              </button>
              <button
                type="button"
                onClick={onHideAllPoints}
                className="min-h-[32px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                All Off
              </button>
            </div>
          )}

          {pointMeta.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-500 mr-1">Points:</span>
              {pointMeta.map((pm) => {
                const setVisible = !hiddenSetNames.has(
                  pm.point.setName || 'Prism Group'
                );
                const ptVisible = setVisible && !hiddenPointIds.has(pm.point.id);
                return (
                  <button
                    key={pm.point.id}
                    type="button"
                    onClick={() => onTogglePoint(pm.point.id)}
                    className={`min-h-[30px] inline-flex items-center gap-1.5 rounded-lg border px-2 text-xs font-mono font-semibold transition-colors ${
                      ptVisible
                        ? 'border-slate-300 bg-white text-slate-900'
                        : 'border-slate-200 bg-slate-50 text-slate-400 line-through'
                    }`}
                  >
                    <span
                      className="inline-block w-2 h-2 rounded-full"
                      style={{
                        backgroundColor: ptVisible ? pm.color : '#CBD5E1',
                      }}
                    />
                    <span>{pm.point.pointId}</span>
                  </button>
                );
              })}
            </div>
          )}

          {allSortedSurveys.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-500 mr-1">
                Survey Sets:
              </span>
              {allSortedSurveys.map((sv) => {
                const visible = !hiddenSurveyIds.has(sv.id);
                const d = new Date(sv.timestamp);
                const shortD = Number.isNaN(d.getTime())
                  ? sv.timestamp.slice(0, 10)
                  : d.toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    });
                return (
                  <button
                    key={sv.id}
                    type="button"
                    onClick={() => onToggleSurveyId(sv.id)}
                    className={`min-h-[30px] inline-flex items-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors ${
                      visible
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-slate-50 text-slate-400 line-through'
                    }`}
                  >
                    {visible && <Check className="w-3 h-3" aria-hidden="true" />}
                    <span>{sv.label ? `${shortD} · ${sv.label}` : shortD}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Stacked Charts per Structure / Direction */}
      <div className="space-y-6">
        {renderedGroups.map((grp) => (
          <div key={grp.name} className="space-y-3">
            {graphSettings.groupByStructure && (
              <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-violet-600" />
                  <span>{grp.name}</span>
                  <span className="text-xs font-normal text-slate-500">
                    ({grp.points.length} prism{grp.points.length === 1 ? '' : 's'})
                  </span>
                </h2>
              </div>
            )}

            <div className="space-y-4">
              {axesToShow.map((ax) => (
                <AxisChartCard
                  key={`${grp.name}-${ax}`}
                  axis={ax}
                  structureName={grp.name}
                  customTitleTemplate={graphSettings.customTitle ?? ''}
                  customXAxisText={graphSettings.xAxisLabel ?? 'Monitoring Date'}
                  customYAxisText={graphSettings.yAxisLabel ?? ''}
                  showLogo={graphSettings.showLogo ?? true}
                  logoDataUrl={logoDataUrl}
                  projectName={project.name}
                  survey3d={survey3d}
                  visiblePoints={grp.points}
                  sortedSurveys={sortedSurveys}
                  baselineSurvey={baselineSurvey}
                  metricMode={metricMode}
                  xScaleMode={xScaleMode}
                  showTriggers={showTriggers}
                  triggers={survey3d.triggers}
                  zoomPct={zoomPct}
                  onPinchZoomPct={setZoomPct}
                  onNotify={onNotify}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

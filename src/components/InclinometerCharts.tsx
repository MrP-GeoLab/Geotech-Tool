import React from 'react';
import { InclinometerAlertThreshold } from '../types/extensometer';
import {
  ComputedSurveyProfile,
  createDefaultInclinometerAlerts,
  getEnabledInclinometerAlerts,
  getGrooveBearings,
  INCLINOMETER_SERIES_COLORS,
} from '../utils/inclinometerUtils';

interface InclinometerChartsProps {
  profiles: ComputedSurveyProfile[];
  totalSurveyCount?: number;
  selectedSurveyId: string | null;
  mode: 'cumulative_delta' | 'incremental_delta' | 'checksum_qa' | 'polar';
  warningMm?: number;
  actionMm?: number;
  alerts?: InclinometerAlertThreshold[];
  showAlerts?: boolean;
  colorBySurveyId?: Record<string, string>;
  aPlusAzimuthDeg?: number;
  unit: 'm' | 'ft';
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

export function InclinometerCharts({
  profiles,
  totalSurveyCount,
  selectedSurveyId,
  mode,
  warningMm = 15,
  actionMm = 25,
  alerts,
  showAlerts = true,
  colorBySurveyId,
  aPlusAzimuthDeg = 0,
  unit,
  svgRef,
}: InclinometerChartsProps) {
  const effectiveAlerts = getEnabledInclinometerAlerts(
    alerts ?? createDefaultInclinometerAlerts(warningMm, actionMm)
  );
  const activeAlerts = showAlerts ? effectiveAlerts : [];
  const maxAlertMm =
    activeAlerts.length > 0
      ? Math.max(...activeAlerts.map((a) => a.thresholdMm))
      : 0;
  const minAlertMm =
    activeAlerts.length > 0
      ? Math.min(...activeAlerts.map((a) => a.thresholdMm))
      : 0;

  const getSeriesColor = (surveyId: string, fallbackIndex: number): string =>
    colorBySurveyId?.[surveyId] ??
    INCLINOMETER_SERIES_COLORS[fallbackIndex % INCLINOMETER_SERIES_COLORS.length];

  if (profiles.length === 0) {
    const allHidden = (totalSurveyCount ?? 0) > 0;
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-600">
        {allHidden
          ? 'All reading sets are currently turned off. Enable one or more sets above to display displacement profiles.'
          : 'Upload or add at least one manual inclinometer survey to view displacement profiles.'}
      </div>
    );
  }

  const allDepths = profiles.flatMap((p) => p.rows.map((r) => r.depthM));
  const maxDepth = Math.max(2, ...allDepths);
  const minDepth = 0;

  if (mode === 'polar') {
    const activeProfile =
      profiles.find((p) => p.survey.id === selectedSurveyId) ??
      profiles[profiles.length - 1];
    const pts = activeProfile.rows
      .filter((r) => r.deltaCumAMm !== null && r.deltaCumBMm !== null)
      .map((r) => ({
        depthM: r.depthM,
        a: r.deltaCumAMm ?? 0,
        b: r.deltaCumBMm ?? 0,
      }));
    const maxR = Math.max(
      5,
      minAlertMm,
      ...pts.map((p) => Math.hypot(p.a, p.b))
    ) * 1.15;

    const w = 680;
    const h = 420;
    const cx = 240;
    const cy = 215;
    const radius = 155;
    const bearings = getGrooveBearings(aPlusAzimuthDeg);

    // Project (a along A+, b along B+) onto screen (North = up, East = right)
    const aRad = ((bearings.aPlus - 90) * Math.PI) / 180;
    const bRad = ((bearings.bPlus - 90) * Math.PI) / 180;
    const toScreen = (aVal: number, bVal: number) => {
      const dx = aVal * Math.cos(aRad) + bVal * Math.cos(bRad);
      const dy = aVal * Math.sin(aRad) + bVal * Math.sin(bRad);
      return {
        x: cx + (dx / maxR) * radius,
        y: cy + (dy / maxR) * radius,
      };
    };

    const polyPoints = pts
      .map((p) => {
        const s = toScreen(p.a, p.b);
        return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
      })
      .join(' ');

    const surfacePt = pts[0] ? toScreen(pts[0].a, pts[0].b) : null;

    return (
      <svg
        ref={svgRef}
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-auto bg-white rounded-lg border border-slate-200"
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect x={0} y={0} width={w} height={h} fill="#ffffff" />
        <text x={20} y={26} fontSize={13.5} fontWeight={700} fill="#0f172a">
          Plan Polar Displacement Trajectory — {activeProfile.survey.label}
        </text>
        <text x={20} y={42} fontSize={10.5} fill="#64748b">
          Rotated to True/Grid North using A+ groove azimuth = {bearings.aPlus.toFixed(0)} deg
        </text>

        {/* Concentric rings */}
        {[0.25, 0.5, 0.75, 1].map((frac, idx) => (
          <g key={idx}>
            <circle
              cx={cx}
              cy={cy}
              r={radius * frac}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth={1}
            />
            <text
              x={cx + 4}
              y={cy - radius * frac + 11}
              fontSize={9.5}
              fill="#64748b"
              fontFamily="monospace"
            >
              {(maxR * frac).toFixed(1)} mm
            </text>
          </g>
        ))}

        {/* Custom Alert Trigger Circles */}
        {activeAlerts.map((alert) =>
          alert.thresholdMm > 0 && alert.thresholdMm <= maxR ? (
            <circle
              key={alert.id}
              cx={cx}
              cy={cy}
              r={(alert.thresholdMm / maxR) * radius}
              fill="none"
              stroke={alert.color}
              strokeWidth={1.35}
              strokeDasharray="4 3"
            />
          ) : null
        )}

        {/* Compass axes */}
        <line x1={cx} y1={cy - radius - 8} x2={cx} y2={cy + radius + 8} stroke="#cbd5e1" strokeWidth={1} />
        <line x1={cx - radius - 8} y1={cy} x2={cx + radius + 8} y2={cy} stroke="#cbd5e1" strokeWidth={1} />
        <text x={cx} y={cy - radius - 12} textAnchor="middle" fontSize={11} fontWeight={700} fill="#334155">N</text>
        <text x={cx + radius + 14} y={cy + 4} textAnchor="middle" fontSize={10} fill="#64748b">E</text>
        <text x={cx} y={cy + radius + 20} textAnchor="middle" fontSize={10} fill="#64748b">S</text>
        <text x={cx - radius - 14} y={cy + 4} textAnchor="middle" fontSize={10} fill="#64748b">W</text>

        {/* A+ and B+ groove reference rays */}
        <line
          x1={cx}
          y1={cy}
          x2={cx + Math.cos(aRad) * radius}
          y2={cy + Math.sin(aRad) * radius}
          stroke="#0284c7"
          strokeWidth={1.4}
          strokeDasharray="3 3"
        />
        <text
          x={cx + Math.cos(aRad) * (radius + 14)}
          y={cy + Math.sin(aRad) * (radius + 14)}
          textAnchor="middle"
          fontSize={10}
          fontWeight={700}
          fill="#0284c7"
        >
          A+
        </text>
        <line
          x1={cx}
          y1={cy}
          x2={cx + Math.cos(bRad) * radius}
          y2={cy + Math.sin(bRad) * radius}
          stroke="#0f766e"
          strokeWidth={1.2}
          strokeDasharray="3 3"
        />
        <text
          x={cx + Math.cos(bRad) * (radius + 14)}
          y={cy + Math.sin(bRad) * (radius + 14)}
          textAnchor="middle"
          fontSize={10}
          fontWeight={700}
          fill="#0f766e"
        >
          B+
        </text>

        {/* Trajectory polyline (bottom to top) */}
        {polyPoints && (
          <polyline
            fill="none"
            stroke="#0284c7"
            strokeWidth={2.4}
            points={polyPoints}
          />
        )}
        {pts.map((p, i) => {
          const s = toScreen(p.a, p.b);
          return (
            <circle
              key={i}
              cx={s.x}
              cy={s.y}
              r={i === 0 ? 5 : 2.5}
              fill={i === 0 ? '#dc2626' : '#0284c7'}
            />
          );
        })}
        {surfacePt && (
          <text
            x={surfacePt.x + 8}
            y={surfacePt.y - 6}
            fontSize={10}
            fontWeight={700}
            fill="#b91c1c"
          >
            Top ({pts[0].depthM.toFixed(1)}{unit})
          </text>
        )}

        {/* Right Summary Panel */}
        <rect x={445} y={70} width={215} height={290} rx={8} fill="#f8fafc" stroke="#e2e8f0" />
        <text x={460} y={95} fontSize={11.5} fontWeight={700} fill="#0f172a">
          VECTOR SUMMARY
        </text>
        <text x={460} y={120} fontSize={10.5} fill="#334155" fontFamily="monospace">
          Max Resultant: {activeProfile.maxResultantDeltaMm.toFixed(2)} mm
        </text>
        <text x={460} y={140} fontSize={10.5} fill="#334155" fontFamily="monospace">
          At Depth: {activeProfile.maxResultantDepthM !== null ? `${activeProfile.maxResultantDepthM.toFixed(1)} ${unit}` : '—'}
        </text>
        <text x={460} y={164} fontSize={10.5} fill="#0369a1" fontFamily="monospace">
          Top ΔA: {activeProfile.surfaceDeltaAMm !== null ? `${activeProfile.surfaceDeltaAMm.toFixed(2)} mm` : '—'}
        </text>
        <text x={460} y={184} fontSize={10.5} fill="#0f766e" fontFamily="monospace">
          Top ΔB: {activeProfile.surfaceDeltaBMm !== null ? `${activeProfile.surfaceDeltaBMm.toFixed(2)} mm` : '—'}
        </text>
        <line x1={460} y1={206} x2={644} y2={206} stroke="#e2e8f0" />
        <text x={460} y={228} fontSize={10} fill="#64748b">
          A+ Groove: {bearings.aPlus.toFixed(0)} deg
        </text>
        <text x={460} y={246} fontSize={10} fill="#64748b">
          B+ Groove: {bearings.bPlus.toFixed(0)} deg
        </text>
        {activeAlerts.slice(0, 4).map((alert, idx) => (
          <text
            key={alert.id}
            x={460}
            y={272 + idx * 16}
            fontSize={10}
            fill={alert.color}
            fontWeight={600}
          >
            --- {alert.label.slice(0, 14)}: {alert.thresholdMm} mm
          </text>
        ))}
        {!showAlerts && (
          <text x={460} y={272} fontSize={10} fill="#94a3b8">
            Alert rings hidden
          </text>
        )}
        <circle cx={466} cy={Math.max(318, 282 + Math.min(activeAlerts.length, 4) * 16)} r={4.5} fill="#dc2626" />
        <text x={478} y={Math.max(322, 286 + Math.min(activeAlerts.length, 4) * 16)} fontSize={10} fill="#334155">
          Top of Casing / Surface
        </text>
      </svg>
    );
  }

  // Dual side-by-side Depth Profiles (Axis A Left, Axis B Right)
  const width = 820;
  const height = 470;
  const marginTop = 62;
  const marginBottom = 48;
  const plotH = height - marginTop - marginBottom;

  const leftPlotX = 64;
  const rightPlotX = 446;
  const plotW = 320;

  const getValA = (p: ComputedSurveyProfile, rIdx: number): number => {
    const r = p.rows[rIdx];
    if (mode === 'cumulative_delta') return r.deltaCumAMm ?? r.cumAMm;
    if (mode === 'incremental_delta') return r.deltaIncAMm ?? r.incAMm;
    return r.checksumA;
  };
  const getValB = (p: ComputedSurveyProfile, rIdx: number): number => {
    const r = p.rows[rIdx];
    if (mode === 'cumulative_delta') return r.deltaCumBMm ?? r.cumBMm;
    if (mode === 'incremental_delta') return r.deltaIncBMm ?? r.incBMm;
    return r.checksumB;
  };

  const valsA = profiles.flatMap((p) => p.rows.map((_, idx) => Math.abs(getValA(p, idx))));
  const valsB = profiles.flatMap((p) => p.rows.map((_, idx) => Math.abs(getValB(p, idx))));
  const minBound =
    mode === 'cumulative_delta'
      ? Math.max(5, maxAlertMm > 0 ? Math.min(maxAlertMm, minAlertMm * 1.15 || maxAlertMm) : 5)
      : mode === 'incremental_delta'
      ? 2
      : 10;
  const maxAbsA = Math.max(minBound, ...valsA) * 1.15;
  const maxAbsB = Math.max(minBound, ...valsB) * 1.15;

  const yForDepth = (d: number) =>
    marginTop + ((d - minDepth) / Math.max(0.1, maxDepth - minDepth)) * plotH;

  const xForVal = (val: number, maxAbs: number, originX: number) =>
    originX + plotW / 2 + (val / maxAbs) * (plotW / 2);

  const titlePrefix =
    mode === 'cumulative_delta'
      ? 'Cumulative Displacement vs Baseline (mm)'
      : mode === 'incremental_delta'
      ? 'Incremental Displacement vs Baseline (mm)'
      : 'QA/QC Probe Checksum (A0+A180 & B0+B180)';

  const renderPanel = (
    originX: number,
    axisLabel: string,
    maxAbs: number,
    getter: (p: ComputedSurveyProfile, idx: number) => number
  ) => {
    const ticks = [-maxAbs, -maxAbs / 2, 0, maxAbs / 2, maxAbs];
    return (
      <g>
        <text
          x={originX + plotW / 2}
          y={46}
          textAnchor="middle"
          fontSize={12}
          fontWeight={700}
          fill="#0f172a"
        >
          {axisLabel}
        </text>
        <rect
          x={originX}
          y={marginTop}
          width={plotW}
          height={plotH}
          fill="#f8fafc"
          stroke="#cbd5e1"
          strokeWidth={1}
        />

        {/* Vertical gridlines */}
        {ticks.map((t, i) => {
          const x = xForVal(t, maxAbs, originX);
          return (
            <g key={i}>
              <line
                x1={x}
                y1={marginTop}
                x2={x}
                y2={marginTop + plotH}
                stroke={t === 0 ? '#475569' : '#e2e8f0'}
                strokeWidth={t === 0 ? 1.4 : 1}
              />
              <text
                x={x}
                y={marginTop + plotH + 15}
                textAnchor="middle"
                fontSize={9.5}
                fill="#475569"
                fontFamily="monospace"
              >
                {t.toFixed(maxAbs >= 20 ? 0 : 1)}
              </text>
            </g>
          );
        })}

        {/* Custom trigger threshold vertical dashed lines on cumulative delta */}
        {mode === 'cumulative_delta' &&
          activeAlerts.map((alert) => {
            if (alert.thresholdMm <= 0 || alert.thresholdMm > maxAbs) return null;
            const posX = xForVal(alert.thresholdMm, maxAbs, originX);
            const negX = xForVal(-alert.thresholdMm, maxAbs, originX);
            return (
              <g key={alert.id}>
                <line
                  x1={posX}
                  y1={marginTop}
                  x2={posX}
                  y2={marginTop + plotH}
                  stroke={alert.color}
                  strokeWidth={1.25}
                  strokeDasharray="4 3"
                />
                <line
                  x1={negX}
                  y1={marginTop}
                  x2={negX}
                  y2={marginTop + plotH}
                  stroke={alert.color}
                  strokeWidth={1.25}
                  strokeDasharray="4 3"
                />
                <text
                  x={posX}
                  y={marginTop - 4}
                  textAnchor="middle"
                  fontSize={8}
                  fontWeight={700}
                  fill={alert.color}
                  fontFamily="monospace"
                >
                  +{alert.thresholdMm}
                </text>
                <text
                  x={negX}
                  y={marginTop - 4}
                  textAnchor="middle"
                  fontSize={8}
                  fontWeight={700}
                  fill={alert.color}
                  fontFamily="monospace"
                >
                  -{alert.thresholdMm}
                </text>
              </g>
            );
          })}

        {/* Horizontal depth gridlines */}
        {Array.from({ length: 6 }, (_, i) => {
          const d = (maxDepth * i) / 5;
          const y = yForDepth(d);
          return (
            <g key={i}>
              <line
                x1={originX}
                y1={y}
                x2={originX + plotW}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth={0.9}
              />
              {originX === leftPlotX && (
                <text
                  x={originX - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize={9.5}
                  fill="#475569"
                  fontFamily="monospace"
                >
                  {d.toFixed(1)}
                </text>
              )}
            </g>
          );
        })}

        {/* Survey series polylines */}
        {profiles.map((prof, pIdx) => {
          const isSelected = prof.survey.id === selectedSurveyId;
          const color = getSeriesColor(prof.survey.id, pIdx);
          const points = prof.rows
            .map((r, rIdx) => {
              const x = xForVal(getter(prof, rIdx), maxAbs, originX);
              const y = yForDepth(r.depthM);
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <g key={prof.survey.id}>
              <polyline
                fill="none"
                stroke={color}
                strokeWidth={isSelected ? 2.8 : 1.7}
                strokeOpacity={isSelected || !selectedSurveyId ? 1 : 0.55}
                points={points}
              />
              {isSelected &&
                prof.rows.map((r, rIdx) => (
                  <circle
                    key={rIdx}
                    cx={xForVal(getter(prof, rIdx), maxAbs, originX)}
                    cy={yForDepth(r.depthM)}
                    r={2.4}
                    fill={color}
                  />
                ))}
            </g>
          );
        })}
      </g>
    );
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto bg-white rounded-lg border border-slate-200"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x={0} y={0} width={width} height={height} fill="#ffffff" />
      <text x={20} y={24} fontSize={13.5} fontWeight={700} fill="#0f172a">
        {titlePrefix}
      </text>
      <text
        x={18}
        y={marginTop + plotH / 2}
        transform={`rotate(-90 18 ${marginTop + plotH / 2})`}
        textAnchor="middle"
        fontSize={10.5}
        fontWeight={600}
        fill="#475569"
      >
        Depth ({unit} bgl)
      </text>

      {renderPanel(leftPlotX, 'A-Axis (Primary Direction)', maxAbsA, getValA)}
      {renderPanel(rightPlotX, 'B-Axis (Perpendicular +90 deg)', maxAbsB, getValB)}

      {/* Legend Footer */}
      {profiles.slice(0, 6).map((prof, idx) => {
        const lx = 24 + idx * 130;
        const color = getSeriesColor(prof.survey.id, idx);
        return (
          <g key={prof.survey.id}>
            <line x1={lx} y1={height - 14} x2={lx + 16} y2={height - 14} stroke={color} strokeWidth={2.5} />
            <text x={lx + 21} y={height - 10} fontSize={9.5} fill="#334155">
              {prof.survey.label.slice(0, 17)}
            </text>
          </g>
        );
      })}
      {profiles.length > 6 && (
        <text x={width - 20} y={height - 10} textAnchor="end" fontSize={9} fill="#64748b">
          +{profiles.length - 6} more sets
        </text>
      )}
    </svg>
  );
}

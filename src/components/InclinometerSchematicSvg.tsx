import React, { useId } from 'react';
import {
  InclinometerBorehole,
  ReadingUnit,
} from '../types/extensometer';
import {
  formatCompassCardinal,
  getGrooveBearings,
  INCLINOMETER_COUPLING_LABELS,
} from '../utils/inclinometerUtils';
import { computeGroutSummary } from '../utils/calculations';

interface InclinometerSchematicSvgProps {
  borehole: InclinometerBorehole;
  unit: ReadingUnit;
  svgRef?: React.RefObject<SVGSVGElement | null>;
  showIpiOverlay?: boolean;
  /** Visual zoom multiplier inside isolated scroll container (1 = 100%) */
  zoom?: number;
  /** Independent text scale multiplier (default 1) */
  textScale?: number;
}

interface RightCalloutItem {
  id: string;
  naturalY: number;
  anchorX: number;
  text: string;
  color: string;
  lineColor: string;
  fontSize: number;
  fontWeight: number;
  dashed?: boolean;
  fontFamily: string;
}

/**
 * Deterministic vertical collision avoidance for right-side borehole callouts.
 * Guarantees a minimum vertical gap between labels while keeping them inside [minY, maxY].
 */
function resolveVerticalCalloutPositions(
  items: RightCalloutItem[],
  minGap: number,
  minY: number,
  maxY: number
): Array<RightCalloutItem & { resolvedY: number }> {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => a.naturalY - b.naturalY);
  const ys = sorted.map((it) => Math.max(minY, Math.min(maxY, it.naturalY)));

  // Forward pass: push overlapping labels downward
  for (let i = 1; i < ys.length; i++) {
    if (ys[i] < ys[i - 1] + minGap) {
      ys[i] = ys[i - 1] + minGap;
    }
  }

  // Backward pass: if last label exceeded maxY, shift upward within bounds
  if (ys[ys.length - 1] > maxY) {
    ys[ys.length - 1] = maxY;
    for (let i = ys.length - 2; i >= 0; i--) {
      if (ys[i] > ys[i + 1] - minGap) {
        ys[i] = ys[i + 1] - minGap;
      }
    }
  }

  // Final clamp from top if still slightly tight
  if (ys[0] < minY) {
    ys[0] = minY;
    for (let i = 1; i < ys.length; i++) {
      if (ys[i] < ys[i - 1] + minGap) {
        ys[i] = ys[i - 1] + minGap;
      }
    }
  }

  return sorted.map((item, idx) => ({ ...item, resolvedY: ys[idx] }));
}

export function InclinometerSchematicSvg({
  borehole,
  unit,
  svgRef,
  showIpiOverlay = true,
  zoom = 1,
  textScale = 1,
}: InclinometerSchematicSvgProps) {
  const uid = useId().replace(/:/g, '');
  const inst = borehole.installation;
  const bhDepth = Math.max(inst.boreholeDepth ?? 20, inst.casingBottomDepth ?? 18, 2);
  const casingBottom = Math.min(inst.casingBottomDepth ?? bhDepth, bhDepth);
  const toc = Math.max(0, inst.tocAboveGl ?? 0.4);
  const glMaod = inst.groundLevelMaod;
  const socketLen = Math.max(0, inst.socketDepthM ?? 0);
  const secLen = Math.max(0.5, inst.sectionLength || 3.0);

  // Clamp textScale cleanly so labels stay legible without blowing up layout
  const ts = Math.max(0.8, Math.min(1.5, textScale));
  const cardTs = Math.max(0.85, Math.min(1.25, ts));
  const safeZoom = Math.max(0.5, Math.min(3, zoom));

  const grout = computeGroutSummary(inst, unit);
  const designCasingSections = Math.ceil((casingBottom + toc) / secLen);
  const couplingsCount = Math.max(0, designCasingSections - 1);

  const bearings = getGrooveBearings(inst.grooveAzimuthADeg);
  const ipiSensors =
    showIpiOverlay && borehole.ipiConfig.enabled
      ? [...borehole.ipiConfig.sensors].sort((a, b) => a.depthM - b.depthM)
      : [];

  // Count how many right-side callouts exist so we can expand drawing height cleanly if dense
  const estimatedCallouts =
    2 + // TOC + Casing Base
    ipiSensors.length +
    (socketLen > 0 ? 1 : 0) +
    (Math.abs(bhDepth - casingBottom) > 0.1 ? 1 : 0);

  const calloutMinGap = Math.max(15, Math.ceil(13.5 * ts));
  const minUsableForCallouts = Math.max(460, estimatedCallouts * calloutMinGap + 44);

  const width = 760;
  const topY = 96;
  const bottomY = topY + minUsableForCallouts;
  const usableH = bottomY - topY;
  const totalVerticalSpan = bhDepth + Math.max(toc, 0.6);
  const pxPerUnit = usableH / totalVerticalSpan;

  const glY = topY + Math.max(toc, 0.6) * pxPerUnit;
  const tocY = glY - toc * pxPerUnit;
  const bhBottomY = glY + bhDepth * pxPerUnit;
  const casingBottomY = glY + casingBottom * pxPerUnit;
  const socketTopY =
    socketLen > 0 ? glY + Math.max(0, casingBottom - socketLen) * pxPerUnit : null;

  const centerX = 320;
  const bhHalfW = 44;
  const casingHalfW = inst.casingOuterDiameterMm >= 80 ? 21 : 17;

  // Coupling joints from bottom upward
  const joints: number[] = [];
  for (let d = casingBottom - secLen; d > 0.2; d -= secLen) {
    joints.push(d);
  }

  const fmtElev = (depthBgl: number) =>
    glMaod !== null && Number.isFinite(glMaod)
      ? `${(glMaod - depthBgl).toFixed(2)} ${unit}AOD`
      : '';

  // Build right-side callout items and resolve vertical collisions
  const rawCallouts: RightCalloutItem[] = [];
  const calloutFont = Number((9.8 * Math.min(ts, 1.3)).toFixed(1));
  const calloutFontSub = Number((9.1 * Math.min(ts, 1.25)).toFixed(1));

  rawCallouts.push({
    id: 'toc',
    naturalY: tocY,
    anchorX: centerX + casingHalfW,
    text: `TOC +${toc.toFixed(2)}${unit}${glMaod !== null ? ` (${(glMaod + toc).toFixed(2)})` : ''}`,
    color: '#0f172a',
    lineColor: '#0f172a',
    fontSize: calloutFont,
    fontWeight: 700,
    fontFamily: 'monospace',
  });

  ipiSensors.forEach((s) => {
    const sy = glY + Math.min(casingBottom, s.depthM) * pxPerUnit;
    rawCallouts.push({
      id: `ipi-${s.id}`,
      naturalY: sy,
      anchorX: centerX + casingHalfW,
      text: `${s.label} @ ${s.depthM.toFixed(1)}${unit} (L=${s.gaugeLengthM})`,
      color: '#0f766e',
      lineColor: '#0f766e',
      fontSize: calloutFontSub,
      fontWeight: 600,
      dashed: true,
      fontFamily: 'monospace',
    });
  });

  if (socketTopY !== null && socketTopY < casingBottomY) {
    rawCallouts.push({
      id: 'fixity-socket',
      naturalY: (socketTopY + casingBottomY) / 2,
      anchorX: centerX + bhHalfW,
      text: `Fixity Socket (${socketLen.toFixed(1)} ${unit})`,
      color: '#0369a1',
      lineColor: '#0369a1',
      fontSize: calloutFontSub,
      fontWeight: 700,
      dashed: true,
      fontFamily: 'system-ui, sans-serif',
    });
  }

  rawCallouts.push({
    id: 'casing-base',
    naturalY: casingBottomY,
    anchorX: centerX + casingHalfW,
    text: `Casing: ${casingBottom.toFixed(2)}${unit}${fmtElev(casingBottom) ? ` (${(glMaod! - casingBottom).toFixed(1)})` : ''}`,
    color: '#0f172a',
    lineColor: '#0f172a',
    fontSize: calloutFont,
    fontWeight: 700,
    fontFamily: 'monospace',
  });

  if (Math.abs(bhBottomY - casingBottomY) > 6) {
    rawCallouts.push({
      id: 'bh-base',
      naturalY: bhBottomY,
      anchorX: centerX + bhHalfW,
      text: `BH Base: ${bhDepth.toFixed(2)}${unit}${fmtElev(bhDepth) ? ` (${(glMaod! - bhDepth).toFixed(1)})` : ''}`,
      color: '#475569',
      lineColor: '#64748b',
      fontSize: calloutFontSub,
      fontWeight: 600,
      fontFamily: 'monospace',
    });
  }

  const resolvedCallouts = resolveVerticalCalloutPositions(
    rawCallouts,
    calloutMinGap,
    topY - 14,
    bottomY + 18
  );

  // Right-side cards geometry (x=538..744)
  const cardX = 538;
  const cardW = 206;
  const cx = cardX + cardW / 2;
  const cy = 160;
  const cr = 50;
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const aPlusRad = toRad(bearings.aPlus);
  const aMinusRad = toRad(bearings.aMinus);
  const bPlusRad = toRad(bearings.bPlus);
  const bMinusRad = toRad(bearings.bMinus);

  const compassLegendLineH = Math.round(15 * cardTs);
  const compassLegendStartY = cy + cr + 26;
  const compassCardY = 74;
  const compassHasDir = Boolean(inst.aPlusDescription);
  const compassCardH =
    compassLegendStartY -
    compassCardY +
    compassLegendLineH * (compassHasDir ? 3 : 2) +
    6;

  const detailLines = [
    `Borehole Depth: ${bhDepth.toFixed(2)} ${unit}`,
    `Casing Base: ${casingBottom.toFixed(2)} ${unit}`,
    `TOC Stick-up: +${toc.toFixed(2)} ${unit}`,
    `Casing OD/ID: ${inst.casingOuterDiameterMm}/${inst.casingInnerDiameterMm ?? '—'} mm`,
    `Casings: ${designCasingSections} pcs × ${secLen.toFixed(1)}${unit}`,
    `Couplings/Caps: ${couplingsCount} / 2`,
    grout.totalCasingSections > 0
      ? `Diary Casings: ${grout.totalCasingSections} pcs (${grout.totalCasingLength.toFixed(1)}${unit})`
      : '',
    `BH Dia: ${inst.groutMix?.boreholeDiameterMm ?? 110} mm`,
    `Grout Ratio: ${(inst.groutMix?.waterRatio ?? 2.5).toFixed(1)}:${inst.groutMix?.cementRatio ?? 1}:${(inst.groutMix?.bentoniteRatio ?? 0.3).toFixed(2)}`,
    grout.totalGroutPumpedL > 0
      ? `Grout Pumped: ${grout.totalGroutPumpedL.toFixed(0)} L (${grout.totalMixesDone} mix)`
      : `Est. Grout: ${grout.designVolumeL.toFixed(0)} L (${grout.estimatedMixesCeil} mix)`,
    `IPI String: ${borehole.ipiConfig.enabled ? `${borehole.ipiConfig.sensors.length} sensors` : 'Manual Only'}`,
    borehole.ipiConfig.enabled && (borehole.ipiConfig.nodeSerialNumber || borehole.ipiConfig.nodeChannelNumber)
      ? `Node: ${borehole.ipiConfig.nodeSerialNumber || '-'} (${borehole.ipiConfig.nodeChannelNumber || '-'})`
      : '',
    borehole.ipiConfig.enabled && borehole.ipiConfig.gatewaySerialNumber
      ? `GW: ${borehole.ipiConfig.gatewaySerialNumber}`
      : '',
    borehole.ipiConfig.enabled && borehole.ipiConfig.nodeLocation
      ? `Loc: ${borehole.ipiConfig.nodeLocation}`
      : '',
    inst.easting && inst.northing ? `E: ${inst.easting}` : '',
    inst.easting && inst.northing ? `N: ${inst.northing}` : '',
    inst.what3words ? `W3W: ///${inst.what3words}` : '',
  ].filter(Boolean);

  const detailsCardY = compassCardY + compassCardH + 14;
  const detailsLineH = Math.round(15.5 * cardTs);
  const detailsCardH = 38 + detailLines.length * detailsLineH + 10;

  const twoRowLegend = ts > 1.18;
  const legendH = twoRowLegend ? 60 : 48;
  const maxCalloutY =
    resolvedCallouts.length > 0
      ? resolvedCallouts[resolvedCallouts.length - 1].resolvedY
      : bottomY;
  const legendY = Math.max(
    592,
    Math.ceil(Math.max(bottomY + 34, maxCalloutY + 22, detailsCardY + detailsCardH + 14))
  );
  const height = legendY + legendH;

  const headerTitleSize = Number((15.5 * Math.min(ts, 1.15)).toFixed(1));
  const headerSubSize = Number((11 * Math.min(ts, 1.15)).toFixed(1));
  const depthFontSize = Number((9.8 * Math.min(ts, 1.2)).toFixed(1));
  const glFontSize = Number((10 * Math.min(ts, 1.2)).toFixed(1));
  const cardTitleSize = Number((10.5 * cardTs).toFixed(1));
  const cardBodySize = Number((9.2 * cardTs).toFixed(1));
  const legendFontSize = Number((10 * Math.min(ts, 1.22)).toFixed(1));

  // Leader line x-coordinates
  const elbowX = centerX + bhHalfW + 10;
  const labelStartX = centerX + bhHalfW + 18;
  const calloutMaxW = cardX - labelStartX - 6;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      style={{
        width: `${Math.round(safeZoom * 100)}%`,
        minWidth: '100%',
        height: 'auto',
        display: 'block',
      }}
      className="bg-white rounded-lg select-none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        {/* Clip right-side callouts cleanly before the right-hand cards */}
        <clipPath id={`callouts-clip-${uid}`}>
          <rect x={labelStartX - 2} y={62} width={calloutMaxW + 4} height={legendY - 62} />
        </clipPath>
        {/* Clip card interiors so scaled text never bleeds outside card edges */}
        <clipPath id={`compass-clip-${uid}`}>
          <rect x={cardX + 4} y={compassCardY + 2} width={cardW - 8} height={compassCardH - 4} />
        </clipPath>
        <clipPath id={`details-clip-${uid}`}>
          <rect x={cardX + 4} y={detailsCardY + 2} width={cardW - 8} height={detailsCardH - 4} />
        </clipPath>
        {/* Clip geological strata column */}
        <clipPath id={`strata-clip-${uid}`}>
          <rect x={74} y={glY} width={190} height={Math.max(4, bhBottomY - glY)} />
        </clipPath>
      </defs>

      {/* Background & Header Strip */}
      <rect x={0} y={0} width={width} height={height} fill="#ffffff" />
      <rect x={0} y={0} width={width} height={58} fill="#0f172a" />
      <text
        x={20}
        y={25}
        fill="#ffffff"
        fontSize={headerTitleSize}
        fontWeight={700}
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        INCLINOMETER INSTALLATION SCHEMATIC — {borehole.name}
      </text>
      <text
        x={20}
        y={45}
        fill="#cbd5e1"
        fontSize={headerSubSize}
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        {inst.casingOuterDiameterMm} mm OD {inst.casingMaterial} Grooved Casing ({INCLINOMETER_COUPLING_LABELS[inst.couplingType]})
        {borehole.location ? `  |  ${borehole.location}` : ''}
      </text>

      {/* Depth Scale Axis (Left) */}
      <line x1={62} y1={glY} x2={62} y2={bhBottomY} stroke="#64748b" strokeWidth={1.2} />
      <text
        x={60}
        y={Math.max(72, glY - 14)}
        textAnchor="end"
        fontSize={depthFontSize}
        fontWeight={600}
        fill="#475569"
        fontFamily="monospace"
      >
        Depth ({unit})
      </text>
      {Array.from({ length: 6 }, (_, i) => {
        const d = (bhDepth * i) / 5;
        const y = glY + d * pxPerUnit;
        return (
          <g key={i}>
            <line x1={56} y1={y} x2={64} y2={y} stroke="#475569" strokeWidth={1} />
            <text
              x={52}
              y={y + depthFontSize * 0.35}
              textAnchor="end"
              fontSize={depthFontSize}
              fill="#334155"
              fontFamily="monospace"
            >
              {d.toFixed(1)}
            </text>
          </g>
        );
      })}

      {/* Geological Strata Column (Left of Borehole) */}
      <g clipPath={`url(#strata-clip-${uid})`}>
        {inst.strata.map((layer) => {
          const y1 = glY + Math.max(0, Math.min(layer.fromDepth, bhDepth)) * pxPerUnit;
          const y2 = glY + Math.max(0, Math.min(layer.toDepth, bhDepth)) * pxPerUnit;
          const h = Math.max(0, y2 - y1);
          if (h < 2) return null;
          const titleFont = Number((10 * Math.min(ts, 1.25)).toFixed(1));
          const rangeFont = Number((9 * Math.min(ts, 1.2)).toFixed(1));
          const canShowTitle = h >= titleFont + 5;
          const canShowRange = h >= titleFont + rangeFont + 11;
          const maxChars = Math.max(14, Math.floor(172 / (titleFont * 0.58)));
          const descText =
            layer.description.length > maxChars
              ? `${layer.description.slice(0, maxChars - 1)}…`
              : layer.description;

          return (
            <g key={layer.id}>
              <rect
                x={74}
                y={y1}
                width={190}
                height={h}
                fill={layer.color || '#e2e8f0'}
                fillOpacity={0.55}
                stroke="#94a3b8"
                strokeWidth={0.8}
              />
              {canShowTitle && (
                <text
                  x={82}
                  y={canShowRange ? y1 + titleFont + 4 : y1 + h / 2 + titleFont * 0.35}
                  fontSize={titleFont}
                  fontWeight={600}
                  fill="#1e293b"
                  fontFamily="system-ui, sans-serif"
                >
                  {descText}
                </text>
              )}
              {canShowRange && (
                <text
                  x={82}
                  y={y1 + titleFont + rangeFont + 8}
                  fontSize={rangeFont}
                  fill="#475569"
                  fontFamily="monospace"
                >
                  {layer.fromDepth.toFixed(1)}–{layer.toDepth.toFixed(1)} {unit}
                </text>
              )}
            </g>
          );
        })}
      </g>

      {/* Ground Level Line */}
      <line
        x1={66}
        y1={glY}
        x2={528}
        y2={glY}
        stroke="#15803d"
        strokeWidth={2}
        strokeDasharray="6 3"
      />
      <text
        x={76}
        y={glY - 6}
        fontSize={glFontSize}
        fontWeight={700}
        fill="#15803d"
        fontFamily="system-ui, sans-serif"
      >
        GL 0.00 {unit} {glMaod !== null ? `(${glMaod.toFixed(2)} ${unit}AOD)` : ''}
      </text>

      {/* Borehole Annulus (Cement-Bentonite Grout Backfill) */}
      <rect
        x={centerX - bhHalfW}
        y={glY}
        width={bhHalfW * 2}
        height={Math.max(4, bhBottomY - glY)}
        fill="#cbd5e1"
        stroke="#475569"
        strokeWidth={1.4}
      />

      {/* Base Fixity Socket Shading */}
      {socketTopY !== null && socketTopY < casingBottomY && (
        <rect
          x={centerX - bhHalfW}
          y={socketTopY}
          width={bhHalfW * 2}
          height={casingBottomY - socketTopY}
          fill="#0284c7"
          fillOpacity={0.14}
          stroke="#0369a1"
          strokeWidth={1}
          strokeDasharray="4 2"
        />
      )}

      {/* Protective Surface Headworks Collar */}
      <rect
        x={centerX - 28}
        y={glY - 12}
        width={56}
        height={18}
        rx={2}
        fill="#475569"
        stroke="#1e293b"
        strokeWidth={1.2}
      />

      {/* Grooved ABS Inclinometer Casing */}
      <rect
        x={centerX - casingHalfW}
        y={tocY}
        width={casingHalfW * 2}
        height={Math.max(10, casingBottomY - tocY)}
        fill="#f8fafc"
        stroke="#0f172a"
        strokeWidth={1.8}
      />
      {/* Internal Groove Lines (A+/A- track visualization) */}
      <line
        x1={centerX - casingHalfW + 5}
        y1={tocY}
        x2={centerX - casingHalfW + 5}
        y2={casingBottomY}
        stroke="#0284c7"
        strokeWidth={1.2}
        strokeDasharray="3 2"
      />
      <line
        x1={centerX + casingHalfW - 5}
        y1={tocY}
        x2={centerX + casingHalfW - 5}
        y2={casingBottomY}
        stroke="#0284c7"
        strokeWidth={1.2}
        strokeDasharray="3 2"
      />
      {/* Bottom End Cap */}
      <rect
        x={centerX - casingHalfW - 2}
        y={casingBottomY - 5}
        width={casingHalfW * 2 + 4}
        height={7}
        rx={2}
        fill="#0f172a"
      />

      {/* Casing Coupling Joints */}
      {joints.map((jd, idx) => {
        const y = glY + jd * pxPerUnit;
        return (
          <rect
            key={idx}
            x={centerX - casingHalfW - 4}
            y={y - 2.5}
            width={casingHalfW * 2 + 8}
            height={5}
            fill="#334155"
          />
        );
      })}

      {/* Optional IPI Sensor Chain Geometry (labels are handled by collision-free callout list) */}
      {ipiSensors.length > 0 && (
        <g>
          <line
            x1={centerX}
            y1={tocY + 4}
            x2={centerX}
            y2={
              glY +
              Math.min(
                casingBottom,
                ipiSensors[ipiSensors.length - 1].depthM
              ) *
                pxPerUnit
            }
            stroke="#0f766e"
            strokeWidth={2}
          />
          {ipiSensors.map((s) => {
            const sy = glY + Math.min(casingBottom, s.depthM) * pxPerUnit;
            return (
              <rect
                key={s.id}
                x={centerX - 7}
                y={sy - 6}
                width={14}
                height={12}
                rx={2}
                fill="#0d9488"
                stroke="#ffffff"
                strokeWidth={1.2}
              />
            );
          })}
        </g>
      )}

      {/* Collision-Free Right-Side Borehole Callouts with Stepped Leader Lines */}
      <g>
        {resolvedCallouts.map((c) => {
          const isOffset = Math.abs(c.resolvedY - c.naturalY) > 1.5;
          const pathD = isOffset
            ? `M ${c.anchorX} ${c.naturalY} L ${elbowX} ${c.naturalY} L ${labelStartX - 4} ${c.resolvedY}`
            : `M ${c.anchorX} ${c.naturalY} L ${labelStartX - 4} ${c.resolvedY}`;
          return (
            <path
              key={`line-${c.id}`}
              d={pathD}
              fill="none"
              stroke={c.lineColor}
              strokeWidth={c.dashed ? 0.95 : 1.05}
              strokeDasharray={c.dashed ? '2.5 2' : undefined}
            />
          );
        })}
        <g clipPath={`url(#callouts-clip-${uid})`}>
          {resolvedCallouts.map((c) => (
            <text
              key={`txt-${c.id}`}
              x={labelStartX}
              y={c.resolvedY + c.fontSize * 0.34}
              fontSize={c.fontSize}
              fontWeight={c.fontWeight}
              fill={c.color}
              fontFamily={c.fontFamily}
            >
              {c.text}
            </text>
          ))}
        </g>
      </g>

      {/* Groove Orientation Compass Rosette Panel (Top Right) */}
      <rect
        x={cardX}
        y={compassCardY}
        width={cardW}
        height={compassCardH}
        rx={8}
        fill="#f8fafc"
        stroke="#cbd5e1"
        strokeWidth={1.2}
      />
      <g clipPath={`url(#compass-clip-${uid})`}>
        <text
          x={cx}
          y={compassCardY + 19}
          textAnchor="middle"
          fontSize={cardTitleSize}
          fontWeight={700}
          fill="#0f172a"
          fontFamily="system-ui, sans-serif"
        >
          GROOVE ORIENTATION (PLAN)
        </text>

        {/* Compass outer circle */}
        <circle cx={cx} cy={cy} r={cr} fill="#ffffff" stroke="#94a3b8" strokeWidth={1.4} />
        <circle cx={cx} cy={cy} r={17} fill="#f1f5f9" stroke="#334155" strokeWidth={1.6} />

        {/* Cardinal ticks */}
        <text
          x={cx}
          y={cy - cr - 5}
          textAnchor="middle"
          fontSize={Number((9.5 * cardTs).toFixed(1))}
          fontWeight={700}
          fill="#334155"
        >
          N (0°)
        </text>
        <text
          x={cx + cr + 11}
          y={cy + 3}
          textAnchor="middle"
          fontSize={Number((8.8 * cardTs).toFixed(1))}
          fill="#64748b"
        >
          E
        </text>
        <text
          x={cx}
          y={cy + cr + 12}
          textAnchor="middle"
          fontSize={Number((8.8 * cardTs).toFixed(1))}
          fill="#64748b"
        >
          S
        </text>
        <text
          x={cx - cr - 11}
          y={cy + 3}
          textAnchor="middle"
          fontSize={Number((8.8 * cardTs).toFixed(1))}
          fill="#64748b"
        >
          W
        </text>

        {/* B-Axis line */}
        <line
          x1={cx + Math.cos(bMinusRad) * (cr - 9)}
          y1={cy + Math.sin(bMinusRad) * (cr - 9)}
          x2={cx + Math.cos(bPlusRad) * (cr - 9)}
          y2={cy + Math.sin(bPlusRad) * (cr - 9)}
          stroke="#0f766e"
          strokeWidth={2}
        />
        {/* A-Axis primary vector */}
        <line
          x1={cx + Math.cos(aMinusRad) * (cr - 7)}
          y1={cy + Math.sin(aMinusRad) * (cr - 7)}
          x2={cx + Math.cos(aPlusRad) * (cr - 5)}
          y2={cy + Math.sin(aPlusRad) * (cr - 5)}
          stroke="#0284c7"
          strokeWidth={3}
        />
        {/* A+ arrow head dot */}
        <circle
          cx={cx + Math.cos(aPlusRad) * (cr - 5)}
          cy={cy + Math.sin(aPlusRad) * (cr - 5)}
          r={4.2}
          fill="#0284c7"
        />
        <text
          x={cx + Math.cos(aPlusRad) * (cr - 19)}
          y={cy + Math.sin(aPlusRad) * (cr - 19) + 3}
          textAnchor="middle"
          fontSize={9.5}
          fontWeight={800}
          fill="#0369a1"
        >
          A+
        </text>
        <text
          x={cx + Math.cos(bPlusRad) * (cr - 19)}
          y={cy + Math.sin(bPlusRad) * (cr - 19) + 3}
          textAnchor="middle"
          fontSize={9}
          fontWeight={700}
          fill="#0f766e"
        >
          B+
        </text>

        {/* Bearings legend inside compass card */}
        <text
          x={cardX + 10}
          y={compassLegendStartY}
          fontSize={cardBodySize}
          fontWeight={700}
          fill="#0369a1"
          fontFamily="monospace"
        >
          A+: {bearings.aPlus.toFixed(0)}° ({formatCompassCardinal(bearings.aPlus)})
        </text>
        <text
          x={cardX + 122}
          y={compassLegendStartY}
          fontSize={cardBodySize}
          fill="#475569"
          fontFamily="monospace"
        >
          A-: {bearings.aMinus.toFixed(0)}°
        </text>
        <text
          x={cardX + 10}
          y={compassLegendStartY + compassLegendLineH}
          fontSize={cardBodySize}
          fontWeight={700}
          fill="#0f766e"
          fontFamily="monospace"
        >
          B+: {bearings.bPlus.toFixed(0)}° ({formatCompassCardinal(bearings.bPlus)})
        </text>
        <text
          x={cardX + 122}
          y={compassLegendStartY + compassLegendLineH}
          fontSize={cardBodySize}
          fill="#475569"
          fontFamily="monospace"
        >
          B-: {bearings.bMinus.toFixed(0)}°
        </text>
        {inst.aPlusDescription && (
          <text
            x={cardX + 10}
            y={compassLegendStartY + compassLegendLineH * 2}
            fontSize={cardBodySize}
            fill="#334155"
            fontFamily="system-ui, sans-serif"
          >
            A+ Dir: {inst.aPlusDescription.slice(0, 24)}
          </text>
        )}
      </g>

      {/* Technical Summary Card (Bottom Right) */}
      <rect
        x={cardX}
        y={detailsCardY}
        width={cardW}
        height={detailsCardH}
        rx={8}
        fill="#f8fafc"
        stroke="#cbd5e1"
        strokeWidth={1.2}
      />
      <g clipPath={`url(#details-clip-${uid})`}>
        <text
          x={cardX + 12}
          y={detailsCardY + 21}
          fontSize={cardTitleSize}
          fontWeight={700}
          fill="#0f172a"
          fontFamily="system-ui, sans-serif"
        >
          INSTALLATION DETAILS
        </text>
        <line
          x1={cardX + 12}
          y1={detailsCardY + 28}
          x2={cardX + cardW - 12}
          y2={detailsCardY + 28}
          stroke="#cbd5e1"
          strokeWidth={1}
        />
        {detailLines.map((line, i) => (
          <text
            key={i}
            x={cardX + 12}
            y={detailsCardY + 44 + i * detailsLineH}
            fontSize={cardBodySize}
            fill="#334155"
            fontFamily="monospace"
          >
            {line.slice(0, 32)}
          </text>
        ))}
      </g>

      {/* Bottom Legend Bar */}
      <rect x={0} y={legendY} width={width} height={legendH} fill="#f8fafc" />
      <line x1={0} y1={legendY} x2={width} y2={legendY} stroke="#e2e8f0" strokeWidth={1} />
      {twoRowLegend ? (
        <>
          <rect x={24} y={legendY + 10} width={14} height={14} fill="#cbd5e1" stroke="#475569" strokeWidth={1} />
          <text x={44} y={legendY + 21} fontSize={legendFontSize} fill="#334155" fontFamily="system-ui, sans-serif">
            Cement-Bentonite Grout
          </text>
          <rect x={360} y={legendY + 10} width={14} height={14} fill="#f8fafc" stroke="#0f172a" strokeWidth={1.4} />
          <text x={380} y={legendY + 21} fontSize={legendFontSize} fill="#334155" fontFamily="system-ui, sans-serif">
            Grooved {inst.casingMaterial} Casing
          </text>
          <rect x={24} y={legendY + 36} width={14} height={14} fill="#0284c7" fillOpacity={0.2} stroke="#0369a1" strokeDasharray="3 1" />
          <text x={44} y={legendY + 47} fontSize={legendFontSize} fill="#334155" fontFamily="system-ui, sans-serif">
            Base Fixity Socket
          </text>
          <rect x={360} y={legendY + 36} width={14} height={14} rx={2} fill="#0d9488" />
          <text x={380} y={legendY + 47} fontSize={legendFontSize} fill="#334155" fontFamily="system-ui, sans-serif">
            IPI Tilt Sensor (if automated)
          </text>
        </>
      ) : (
        <>
          <rect x={24} y={legendY + 17} width={14} height={14} fill="#cbd5e1" stroke="#475569" strokeWidth={1} />
          <text x={44} y={legendY + 28} fontSize={legendFontSize} fill="#334155" fontFamily="system-ui, sans-serif">
            Cement-Bentonite Grout
          </text>
          <rect x={198} y={legendY + 17} width={14} height={14} fill="#f8fafc" stroke="#0f172a" strokeWidth={1.4} />
          <text x={218} y={legendY + 28} fontSize={legendFontSize} fill="#334155" fontFamily="system-ui, sans-serif">
            Grooved {inst.casingMaterial} Casing
          </text>
          <rect x={364} y={legendY + 17} width={14} height={14} fill="#0284c7" fillOpacity={0.2} stroke="#0369a1" strokeDasharray="3 1" />
          <text x={384} y={legendY + 28} fontSize={legendFontSize} fill="#334155" fontFamily="system-ui, sans-serif">
            Base Fixity Socket
          </text>
          <rect x={516} y={legendY + 17} width={14} height={14} rx={2} fill="#0d9488" />
          <text x={536} y={legendY + 28} fontSize={legendFontSize} fill="#334155" fontFamily="system-ui, sans-serif">
            IPI Tilt Sensor (if automated)
          </text>
        </>
      )}
    </svg>
  );
}

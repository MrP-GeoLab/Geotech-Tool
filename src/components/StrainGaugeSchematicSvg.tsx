import React from 'react';
import {
  StrainGaugeRecord,
  StrainGaugeSketchKind,
} from '../types/extensometer';
import {
  STRAIN_GAUGE_CATALOG,
  STRAIN_ORIENTATION_LABELS,
  STRAIN_SUBSTRATE_SPECS,
} from '../utils/strainGaugeUtils';

export interface SketchSlotDefinition {
  id: string;
  label: string;
  shortLabel: string;
  x: number;
  y: number;
}

export const SKETCH_KIND_OPTIONS: Array<{
  id: StrainGaugeSketchKind;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'mounting_detail',
    label: 'Mounting Detail',
    shortLabel: 'Detail',
    description: 'Close-up fixing, bonding, welding & cable protection detail',
  },
  {
    id: 'pile_cage_profile',
    label: 'Pile Cage Profile',
    shortLabel: 'Pile Cage',
    description: 'Circular bored pile reinforcement cage plan & elevation',
  },
  {
    id: 'dwall_cage_profile',
    label: 'D-Wall Cage Profile',
    shortLabel: 'D-Wall Cage',
    description: 'Diaphragm wall panel cage plan & elevation',
  },
  {
    id: 'steel_prop_section',
    label: 'Steel H-Beam / Prop',
    shortLabel: 'Steel Section',
    description: 'H-pile, I-beam strut or flange/web cross-section',
  },
  {
    id: 'concrete_slab_section',
    label: 'Concrete Slab / Lining',
    shortLabel: 'Slab / Lining',
    description: 'Reinforced concrete slab or tunnel lining cross-section',
  },
  {
    id: 'sheet_pile_profile',
    label: 'Sheet Pile Profile',
    shortLabel: 'Sheet Pile',
    description: 'U/Z-section steel sheet pile pan & web cross-section',
  },
];

export function getDefaultSketchKindForGauge(
  gaugeType: StrainGaugeRecord['gaugeType']
): StrainGaugeSketchKind {
  switch (gaugeType) {
    case 'sister_bar_vw':
      return 'pile_cage_profile';
    case 'arc_weldable_vw':
    case 'spot_weldable_vw':
      return 'steel_prop_section';
    case 'embedment_vw':
    case 'surface_mount_vw':
      return 'concrete_slab_section';
    default:
      return 'mounting_detail';
  }
}

export function getSketchSlots(kind: StrainGaugeSketchKind): SketchSlotDefinition[] {
  switch (kind) {
    case 'pile_cage_profile': {
      const cx = 230;
      const cy = 212;
      const r = 68;
      const defs = [
        { id: 'bar_n', label: 'North Bar (0°)', shortLabel: 'N (0°)', deg: -90 },
        { id: 'bar_ne', label: 'North-East Bar (45°)', shortLabel: 'NE (45°)', deg: -45 },
        { id: 'bar_e', label: 'East Bar (90°)', shortLabel: 'E (90°)', deg: 0 },
        { id: 'bar_se', label: 'South-East Bar (135°)', shortLabel: 'SE (135°)', deg: 45 },
        { id: 'bar_s', label: 'South Bar (180°)', shortLabel: 'S (180°)', deg: 90 },
        { id: 'bar_sw', label: 'South-West Bar (225°)', shortLabel: 'SW (225°)', deg: 135 },
        { id: 'bar_w', label: 'West Bar (270°)', shortLabel: 'W (270°)', deg: 180 },
        { id: 'bar_nw', label: 'North-West Bar (315°)', shortLabel: 'NW (315°)', deg: -135 },
      ];
      return defs.map((d) => {
        const rad = (d.deg * Math.PI) / 180;
        return {
          id: d.id,
          label: d.label,
          shortLabel: d.shortLabel,
          x: cx + Math.cos(rad) * r,
          y: cy + Math.sin(rad) * r,
        };
      });
    }
    case 'dwall_cage_profile':
      return [
        { id: 'exc_l', label: 'Excavation Face — Left', shortLabel: 'EXC-L', x: 132, y: 168 },
        { id: 'exc_c', label: 'Excavation Face — Center', shortLabel: 'EXC-C', x: 230, y: 168 },
        { id: 'exc_r', label: 'Excavation Face — Right', shortLabel: 'EXC-R', x: 328, y: 168 },
        { id: 'ret_l', label: 'Retained Face — Left', shortLabel: 'RET-L', x: 132, y: 248 },
        { id: 'ret_c', label: 'Retained Face — Center', shortLabel: 'RET-C', x: 230, y: 248 },
        { id: 'ret_r', label: 'Retained Face — Right', shortLabel: 'RET-R', x: 328, y: 248 },
        { id: 'end_l', label: 'End Stop Bar — Left', shortLabel: 'END-L', x: 112, y: 208 },
        { id: 'end_r', label: 'End Stop Bar — Right', shortLabel: 'END-R', x: 348, y: 208 },
      ];
    case 'steel_prop_section':
      return [
        { id: 'tf_l', label: 'Top Flange — Left Tip', shortLabel: 'TF-L', x: 146, y: 120 },
        { id: 'tf_c', label: 'Top Flange — Center', shortLabel: 'TF-C', x: 230, y: 120 },
        { id: 'tf_r', label: 'Top Flange — Right Tip', shortLabel: 'TF-R', x: 314, y: 120 },
        { id: 'web_c', label: 'Web — Neutral Axis', shortLabel: 'WEB', x: 230, y: 206 },
        { id: 'bf_l', label: 'Bottom Flange — Left Tip', shortLabel: 'BF-L', x: 146, y: 292 },
        { id: 'bf_c', label: 'Bottom Flange — Center', shortLabel: 'BF-C', x: 230, y: 292 },
        { id: 'bf_r', label: 'Bottom Flange — Right Tip', shortLabel: 'BF-R', x: 314, y: 292 },
        { id: 'tube_t', label: 'Tube Crown (Top / 12 o’clock)', shortLabel: 'T-12', x: 585, y: 120 },
        { id: 'tube_r', label: 'Tube East (3 o’clock)', shortLabel: 'T-3', x: 671, y: 206 },
        { id: 'tube_b', label: 'Tube Invert (Bottom / 6 o’clock)', shortLabel: 'T-6', x: 585, y: 292 },
        { id: 'tube_l', label: 'Tube West (9 o’clock)', shortLabel: 'T-9', x: 499, y: 206 },
      ];
    case 'concrete_slab_section':
      return [
        { id: 'top_surf', label: 'Top Surface (Surface-Mount)', shortLabel: 'TOP-S', x: 290, y: 112 },
        { id: 'top_mat', label: 'Top Rebar Mat (Tension)', shortLabel: 'TOP-R', x: 495, y: 148 },
        { id: 'mid_core', label: 'Mid-Depth Core (Axial)', shortLabel: 'MID', x: 395, y: 208 },
        { id: 'bot_mat', label: 'Bottom Rebar Mat (Compression)', shortLabel: 'BOT-R', x: 495, y: 268 },
        { id: 'bot_surf', label: 'Bottom Soffit / Intrados', shortLabel: 'SOFFIT', x: 290, y: 304 },
        { id: 'joint', label: 'Construction Joint / Edge', shortLabel: 'JOINT', x: 162, y: 208 },
      ];
    case 'sheet_pile_profile':
      return [
        { id: 'outer_pan', label: 'Outer Pan (Retained Face)', shortLabel: 'OUT-PAN', x: 262, y: 132 },
        { id: 'web_l', label: 'Left Inclined Web', shortLabel: 'WEB-L', x: 170, y: 208 },
        { id: 'inner_pan', label: 'Inner Pan (Excavation Face)', shortLabel: 'IN-PAN', x: 518, y: 286 },
        { id: 'web_r', label: 'Right Inclined Web', shortLabel: 'WEB-R', x: 390, y: 208 },
        { id: 'clutch_l', label: 'Left Interlock / Clutch', shortLabel: 'CLU-L', x: 112, y: 286 },
        { id: 'clutch_r', label: 'Right Interlock / Clutch', shortLabel: 'CLU-R', x: 668, y: 132 },
      ];
    default:
      return [];
  }
}

function truncateText(text: string, maxChars: number): string {
  const clean = (text || '').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

interface StrainGaugeSchematicSvgProps {
  gauge: StrainGaugeRecord;
  sketchKind?: StrainGaugeSketchKind;
  allGauges?: StrainGaugeRecord[];
  onAssignSlot?: (slotId: string, slotLabel: string) => void;
  onSelectGaugeId?: (gaugeId: string) => void;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

export const StrainGaugeSchematicSvg: React.FC<StrainGaugeSchematicSvgProps> = ({
  gauge,
  sketchKind,
  allGauges = [],
  onAssignSlot,
  onSelectGaugeId,
  svgRef,
}) => {
  const spec = STRAIN_GAUGE_CATALOG[gauge.gaugeType];
  const subSpec = STRAIN_SUBSTRATE_SPECS[gauge.substrateMaterial];
  const gaugeLen = gauge.gaugeLengthMm || spec.defaultGaugeLengthMm;
  const rebarDia = gauge.rebarDiameterMm || 16;

  const activeKind: StrainGaugeSketchKind =
    sketchKind ?? gauge.sketchPlacement?.sketchKind ?? 'mounting_detail';
  const activeSlotId =
    gauge.sketchPlacement?.sketchKind === activeKind
      ? gauge.sketchPlacement.slotId
      : undefined;

  const slots = getSketchSlots(activeKind);

  // Other gauges assigned to this same sketch profile
  const siblingGauges = allGauges.filter(
    (g) =>
      g.id !== gauge.id &&
      g.sketchPlacement?.sketchKind === activeKind &&
      Boolean(g.sketchPlacement?.slotId)
  );

  const cageDepthM = gauge.sketchPlacement?.cageDepthOrLengthM ?? 20;
  const gaugeDepthM = gauge.sketchPlacement?.depthOrStationM ?? null;
  const cageDiaMm = gauge.sketchPlacement?.cageDiameterOrWidthMm ?? (activeKind === 'dwall_cage_profile' ? 2800 : 1000);

  const renderInteractiveSlots = () => {
    return slots.map((slot) => {
      const isSelected = activeSlotId === slot.id;
      const siblingsHere = siblingGauges.filter(
        (g) => g.sketchPlacement?.slotId === slot.id
      );
      const hasSibling = siblingsHere.length > 0;
      const interactive = Boolean(onAssignSlot);

      // Compute clean, non-overlapping direction label & badge pill coordinates
      let labelX = slot.x;
      let labelY = slot.y > 235 ? slot.y + 21 : slot.y - 14;
      let labelAnchor: 'start' | 'middle' | 'end' = 'middle';
      let pillCenterX = slot.x;
      let pillCenterY = slot.y > 250 ? slot.y - 24 : slot.y + 18;
      let leaderStart: { x: number; y: number } | null = null;
      let leaderEnd: { x: number; y: number } | null = null;

      if (activeKind === 'pile_cage_profile') {
        const cx = 230;
        const cy = 212;
        const vx = slot.x - cx;
        const vy = slot.y - cy;
        const len = Math.hypot(vx, vy) || 1;
        const ux = vx / len;
        const uy = vy / len;

        // Place direction text strictly OUTSIDE the concrete pile circle (r=86)
        const isTop = Math.abs(ux) < 0.25 && uy < 0;
        const isBottom = Math.abs(ux) < 0.25 && uy > 0;
        const labelR = isTop ? 102 : isBottom ? 106 : 98;
        labelX = cx + ux * labelR;
        labelY = cy + uy * labelR + (isTop ? 0 : isBottom ? 5 : 3);
        if (ux > 0.25) {
          labelAnchor = 'start';
        } else if (ux < -0.25) {
          labelAnchor = 'end';
        } else {
          labelAnchor = 'middle';
        }

        // Small tick line connecting concrete outer edge toward direction label
        leaderStart = { x: cx + ux * 87, y: cy + uy * 87 };
        leaderEnd = { x: cx + ux * 94, y: cy + uy * 94 };

        // Place Gauge ID / count pill radially INSIDE the cage ring (zero overlap with labels or neighbors)
        const pillR = 49;
        pillCenterX = cx + ux * pillR;
        pillCenterY = cy + uy * pillR;
      } else if (activeKind === 'dwall_cage_profile') {
        if (slot.id.startsWith('exc_')) {
          labelX = slot.x;
          labelY = 138;
          labelAnchor = 'middle';
          pillCenterX = slot.x;
          pillCenterY = 190;
        } else if (slot.id.startsWith('ret_')) {
          labelX = slot.x;
          labelY = 285;
          labelAnchor = 'middle';
          pillCenterX = slot.x;
          pillCenterY = 226;
        } else if (slot.id === 'end_l') {
          labelX = 86;
          labelY = slot.y + 3;
          labelAnchor = 'end';
          pillCenterX = 148;
          pillCenterY = slot.y;
        } else if (slot.id === 'end_r') {
          labelX = 374;
          labelY = slot.y + 3;
          labelAnchor = 'start';
          pillCenterX = 312;
          pillCenterY = slot.y;
        }
      }

      const selectedPillText =
        siblingsHere.length > 0
          ? `${siblingsHere.length + 1} SG`
          : truncateText(gauge.gaugeId, 7);
      const siblingPillText =
        siblingsHere.length > 1
          ? `${siblingsHere.length} SG`
          : truncateText(siblingsHere[0]?.gaugeId ?? '', 7);

      return (
        <g
          key={slot.id}
          onClick={() => onAssignSlot?.(slot.id, slot.label)}
          style={interactive ? { cursor: 'pointer' } : undefined}
          role={interactive ? 'button' : undefined}
          aria-label={interactive ? `Assign ${gauge.gaugeId} to ${slot.label}` : undefined}
        >
          {/* Invisible larger hit target for easy touch tapping */}
          <circle cx={slot.x} cy={slot.y} r="16" fill="transparent" />

          {leaderStart && leaderEnd && (
            <line
              x1={leaderStart.x}
              y1={leaderStart.y}
              x2={leaderEnd.x}
              y2={leaderEnd.y}
              stroke={isSelected ? '#0284C7' : '#94A3B8'}
              strokeWidth="1"
            />
          )}

          {isSelected && (
            <circle
              cx={slot.x}
              cy={slot.y}
              r="14"
              fill="#0284C7"
              fillOpacity="0.18"
              stroke="#0284C7"
              strokeWidth="1.5"
              strokeDasharray="3 2"
            />
          )}

          <circle
            cx={slot.x}
            cy={slot.y}
            r={isSelected ? 8.5 : hasSibling ? 7.5 : 6}
            fill={isSelected ? '#0284C7' : hasSibling ? '#0F766E' : '#FFFFFF'}
            stroke={isSelected ? '#0C4A6E' : hasSibling ? '#115E59' : '#475569'}
            strokeWidth={isSelected ? 2 : 1.5}
          />

          {/* Selected dot core */}
          {isSelected && <circle cx={slot.x} cy={slot.y} r="2.6" fill="#FFFFFF" />}

          {/* Slot short code label cleanly outside concrete/hatch */}
          <text
            x={labelX}
            y={labelY}
            textAnchor={labelAnchor}
            fill={isSelected ? '#0369A1' : hasSibling ? '#0F766E' : '#334155'}
            fontSize="8.8"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            {slot.shortLabel}
          </text>

          {/* Compact Gauge ID / count pill inside cage or cleanly offset */}
          {isSelected && (
            <g>
              <line
                x1={slot.x}
                y1={slot.y}
                x2={pillCenterX}
                y2={pillCenterY}
                stroke="#0284C7"
                strokeWidth="0.9"
                strokeOpacity="0.6"
              />
              <rect
                x={pillCenterX - 20}
                y={pillCenterY - 5.5}
                width="40"
                height="11"
                rx="3"
                fill="#0C4A6E"
              />
              <text
                x={pillCenterX}
                y={pillCenterY + 2.3}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="6.4"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {selectedPillText}
              </text>
            </g>
          )}
          {!isSelected && hasSibling && (
            <g
              onClick={(e) => {
                if (onSelectGaugeId) {
                  e.stopPropagation();
                  onSelectGaugeId(siblingsHere[0].id);
                }
              }}
            >
              <line
                x1={slot.x}
                y1={slot.y}
                x2={pillCenterX}
                y2={pillCenterY}
                stroke="#0F766E"
                strokeWidth="0.8"
                strokeOpacity="0.55"
              />
              <rect
                x={pillCenterX - 19}
                y={pillCenterY - 5.5}
                width="38"
                height="11"
                rx="3"
                fill="#CCFBF1"
                stroke="#0F766E"
                strokeWidth="0.7"
              />
              <text
                x={pillCenterX}
                y={pillCenterY + 2.2}
                textAnchor="middle"
                fill="#115E59"
                fontSize="6.2"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {siblingPillText}
              </text>
            </g>
          )}
        </g>
      );
    });
  };

  const renderCageElevation = (title: string) => {
    const topY = 102;
    const botY = 328;
    const h = botY - topY;
    const clampDepth = (d: number) => Math.max(0, Math.min(d, cageDepthM));
    const yForDepth = (d: number) => topY + (clampDepth(d) / Math.max(1, cageDepthM)) * h;

    const assignedOnElevation = [
      ...(gaugeDepthM !== null && Number.isFinite(gaugeDepthM)
        ? [{ g: gauge, depth: gaugeDepthM, isCurrent: true }]
        : []),
      ...siblingGauges
        .filter(
          (g) =>
            g.sketchPlacement?.depthOrStationM !== null &&
            g.sketchPlacement?.depthOrStationM !== undefined
        )
        .map((g) => ({
          g,
          depth: g.sketchPlacement!.depthOrStationM as number,
          isCurrent: false,
        })),
    ].sort((a, b) => a.depth - b.depth);

    return (
      <g>
        <rect
          x="458"
          y="60"
          width="320"
          height="304"
          rx="6"
          fill="#F8FAFC"
          stroke="#CBD5E1"
          strokeWidth="1.2"
        />
        <text
          x="618"
          y="80"
          textAnchor="middle"
          fill="#0F172A"
          fontSize="10.5"
          fontWeight="700"
        >
          {title}
        </text>
        <line x1="472" y1="88" x2="764" y2="88" stroke="#E2E8F0" strokeWidth="1" />

        {/* Ground Line */}
        <line x1="490" y1={topY} x2="660" y2={topY} stroke="#15803D" strokeWidth="1.8" strokeDasharray="5 3" />
        <text x="665" y={topY + 3} fill="#15803D" fontSize="8.5" fontWeight="700" fontFamily="ui-monospace, monospace">
          GL 0.0m
        </text>

        {/* Concrete Shaft / Panel */}
        <rect
          x="528"
          y={topY}
          width="84"
          height={h}
          fill="url(#sg-concrete-hatch)"
          stroke="#475569"
          strokeWidth="1.3"
        />

        {/* Longitudinal Main Rebars */}
        {[540, 560, 580, 600].map((x) => (
          <line key={x} x1={x} y1={topY + 4} x2={x} y2={botY - 6} stroke="#334155" strokeWidth="2.2" />
        ))}

        {/* Horizontal Links / Helical Shear Stirrups */}
        {Array.from({ length: 12 }, (_, i) => {
          const ly = topY + 14 + (i * (h - 24)) / 11;
          return (
            <line
              key={i}
              x1="538"
              y1={ly}
              x2="602"
              y2={ly}
              stroke="#64748B"
              strokeWidth="1"
            />
          );
        })}

        {/* Depth Ticks on Left */}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const d = cageDepthM * f;
          const dy = yForDepth(d);
          return (
            <g key={f}>
              <line x1="518" y1={dy} x2="526" y2={dy} stroke="#64748B" strokeWidth="1" />
              <text
                x="514"
                y={dy + 3}
                textAnchor="end"
                fill="#475569"
                fontSize="8.5"
                fontFamily="ui-monospace, monospace"
              >
                {d.toFixed(1)}m
              </text>
            </g>
          );
        })}

        {/* Assigned Gauge Depth Markers (grouped per elevation so multiple bars never overlap) */}
        {(() => {
          const grouped = new Map<
            string,
            { depth: number; items: Array<{ g: StrainGaugeRecord; isCurrent: boolean }> }
          >();
          for (const item of assignedOnElevation) {
            const key = item.depth.toFixed(1);
            const existing = grouped.get(key);
            if (existing) {
              existing.items.push({ g: item.g, isCurrent: item.isCurrent });
            } else {
              grouped.set(key, {
                depth: item.depth,
                items: [{ g: item.g, isCurrent: item.isCurrent }],
              });
            }
          }
          const levels = [...grouped.values()].sort((a, b) => a.depth - b.depth);
          const placedYs: number[] = [];

          return levels.map((lvl) => {
            const py = yForDepth(lvl.depth);
            let labelY = py;
            if (placedYs.length > 0 && labelY - placedYs[placedYs.length - 1] < 19) {
              labelY = placedYs[placedYs.length - 1] + 19;
            }
            labelY = Math.min(botY + 2, labelY);
            placedYs.push(labelY);

            const hasCurrent = lvl.items.some((x) => x.isCurrent);
            const color = hasCurrent ? '#0284C7' : '#0F766E';
            const bg = hasCurrent ? '#E0F2FE' : '#CCFBF1';
            const slotShort = (g: StrainGaugeRecord) => {
              const s = slots.find((sl) => sl.id === g.sketchPlacement?.slotId);
              return s ? s.shortLabel.split(' ')[0] : g.gaugeId;
            };
            const text =
              lvl.items.length === 1
                ? `${truncateText(lvl.items[0].g.gaugeId, 10)} @ ${lvl.depth.toFixed(1)}m`
                : `${lvl.depth.toFixed(1)}m: ${lvl.items.length}× (${lvl.items
                    .slice(0, 4)
                    .map((x) => slotShort(x.g))
                    .join(',')}${lvl.items.length > 4 ? '…' : ''})`;

            return (
              <g key={lvl.depth.toFixed(1)}>
                <line
                  x1="538"
                  y1={py}
                  x2="626"
                  y2={labelY}
                  stroke={color}
                  strokeWidth={hasCurrent ? 1.8 : 1.2}
                  strokeDasharray={hasCurrent ? undefined : '2 2'}
                />
                <rect
                  x="534"
                  y={py - 4}
                  width="10"
                  height="8"
                  rx="2"
                  fill={color}
                  stroke="#FFFFFF"
                  strokeWidth="0.9"
                />
                <rect
                  x="626"
                  y={labelY - 8}
                  width="142"
                  height="16"
                  rx="3"
                  fill={bg}
                  stroke={color}
                  strokeWidth="0.9"
                />
                <text
                  x="632"
                  y={labelY + 3}
                  fill="#0F172A"
                  fontSize="7.6"
                  fontWeight="700"
                  fontFamily="ui-monospace, monospace"
                >
                  {truncateText(text, 24)}
                </text>
              </g>
            );
          });
        })()}

        {assignedOnElevation.length === 0 && (
          <text
            x="698"
            y="214"
            textAnchor="middle"
            fill="#64748B"
            fontSize="8.5"
          >
            Set Depth (m) below
          </text>
        )}

        <text
          x="618"
          y="349"
          textAnchor="middle"
          fill="#64748B"
          fontSize="8.5"
        >
          Cage Length: {cageDepthM.toFixed(1)} m · Click any bar slot on left to assign
        </text>
      </g>
    );
  };

  const titleLabel =
    activeKind === 'mounting_detail'
      ? `INSTALLATION DETAIL — ${truncateText(spec.label.toUpperCase(), 38)}`
      : `${SKETCH_KIND_OPTIONS.find((k) => k.id === activeKind)?.label.toUpperCase()} — GAUGE PLACEMENT`;

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 800 480"
      className="w-full h-auto rounded-lg border border-slate-200 bg-white select-none"
      role="img"
      aria-label={`${spec.label} technical drawing for ${gauge.gaugeId}`}
    >
      <defs>
        <pattern
          id="sg-concrete-hatch"
          width="14"
          height="14"
          patternUnits="userSpaceOnUse"
        >
          <rect width="14" height="14" fill="#E2E8F0" />
          <circle cx="3" cy="4" r="1.2" fill="#94A3B8" />
          <polygon points="9,2 12,5 8,7" fill="#CBD5E1" stroke="#94A3B8" strokeWidth="0.5" />
          <circle cx="10" cy="11" r="0.9" fill="#64748B" />
          <circle cx="4" cy="11" r="0.7" fill="#94A3B8" />
        </pattern>
        <pattern
          id="sg-steel-hatch"
          width="10"
          height="10"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="10" height="10" fill="#CBD5E1" />
          <line x1="0" y1="0" x2="0" y2="10" stroke="#94A3B8" strokeWidth="1.2" />
        </pattern>
        <marker
          id="sg-arrow-end"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F172A" />
        </marker>
        <marker
          id="sg-arrow-sky"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284C7" />
        </marker>
        {/* Strict Clip Paths for the 6 Bottom Title Block Cells */}
        <clipPath id="sg-tb-col1">
          <rect x="20" y="384" width="244" height="82" />
        </clipPath>
        <clipPath id="sg-tb-col2">
          <rect x="276" y="384" width="248" height="82" />
        </clipPath>
        <clipPath id="sg-tb-col3">
          <rect x="536" y="384" width="244" height="82" />
        </clipPath>
      </defs>

      {/* Outer Frame */}
      <rect x="6" y="6" width="788" height="468" rx="6" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.2" />

      {/* Top Engineering Header (Generous Split — Zero Overlap) */}
      <rect x="6" y="6" width="788" height="42" rx="6" fill="#0F172A" />
      <rect x="6" y="36" width="788" height="12" fill="#0F172A" />
      <text
        x="20"
        y="31"
        fill="#FFFFFF"
        fontSize="12"
        fontWeight="700"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {titleLabel}
      </text>
      <text
        x="778"
        y="31"
        textAnchor="end"
        fill="#7DD3FC"
        fontSize="10.5"
        fontWeight="600"
        fontFamily="ui-monospace, monospace"
      >
        {truncateText(gauge.gaugeId, 16)} · {truncateText(spec.sensingPrinciple, 18)}
      </text>

      {/* ================================================================== */}
      {/* MODE 1: STRUCTURAL PROFILE — CIRCULAR PILE CAGE                    */}
      {/* ================================================================== */}
      {activeKind === 'pile_cage_profile' && (
        <g>
          {/* Left Plan Card */}
          <rect
            x="22"
            y="60"
            width="416"
            height="304"
            rx="6"
            fill="#F8FAFC"
            stroke="#CBD5E1"
            strokeWidth="1.2"
          />
          <text x="230" y="80" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700">
            BORED PILE CAGE — CROSS-SECTION PLAN (Ø{cageDiaMm} mm)
          </text>
          <line x1="36" y1="88" x2="424" y2="88" stroke="#E2E8F0" strokeWidth="1" />

          {/* Concrete Pile Outer Circle (sized for full radial label clearance) */}
          <circle cx="230" cy="212" r="86" fill="url(#sg-concrete-hatch)" stroke="#475569" strokeWidth="1.8" />
          {/* Helical Shear Link Ring */}
          <circle cx="230" cy="212" r="68" fill="none" stroke="#334155" strokeWidth="3.2" />
          {/* Inner Cage Void */}
          <circle cx="230" cy="212" r="64" fill="#F8FAFC" fillOpacity="0.82" />

          {/* Subtle crosshair axes inside concrete */}
          <line x1="144" y1="212" x2="316" y2="212" stroke="#94A3B8" strokeWidth="0.8" strokeDasharray="4 4" />
          <line x1="230" y1="126" x2="230" y2="298" stroke="#94A3B8" strokeWidth="0.8" strokeDasharray="4 4" />

          {/* Compact center reference label */}
          <text x="230" y="209" textAnchor="middle" fill="#475569" fontSize="8.5" fontWeight="700">
            Ø{cageDiaMm}
          </text>
          <text x="230" y="220" textAnchor="middle" fill="#64748B" fontSize="7.5" fontFamily="ui-monospace, monospace">
            T{rebarDia} bar
          </text>

          {/* Interactive Rebar Slot Pins */}
          {renderInteractiveSlots()}

          {/* Legend along bottom of Plan Card */}
          <g>
            <circle cx="54" cy="348" r="4.5" fill="#0284C7" />
            <text x="64" y="351" fill="#334155" fontSize="8.5">Selected Gauge</text>
            <circle cx="152" cy="348" r="4.5" fill="#0F766E" />
            <text x="162" y="351" fill="#334155" fontSize="8.5">Other Assigned</text>
            <circle cx="250" cy="348" r="4.5" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <text x="260" y="351" fill="#334155" fontSize="8.5">Available Bar Position</text>
          </g>

          {/* Right Elevation Profile */}
          {renderCageElevation('CAGE ELEVATION & GAUGE DEPTH')}
        </g>
      )}

      {/* ================================================================== */}
      {/* MODE 2: STRUCTURAL PROFILE — DIAPHRAGM WALL CAGE                   */}
      {/* ================================================================== */}
      {activeKind === 'dwall_cage_profile' && (
        <g>
          <rect
            x="22"
            y="60"
            width="416"
            height="304"
            rx="6"
            fill="#F8FAFC"
            stroke="#CBD5E1"
            strokeWidth="1.2"
          />
          <text x="230" y="80" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700">
            D-WALL PANEL CAGE — PLAN ({cageDiaMm} mm Width)
          </text>
          <line x1="36" y1="88" x2="424" y2="88" stroke="#E2E8F0" strokeWidth="1" />

          {/* Face Labels (well clear of slot labels) */}
          <text x="230" y="112" textAnchor="middle" fill="#0369A1" fontSize="9.2" fontWeight="700">
            ▲ EXCAVATION FACE (ACTIVE SIDE) ▲
          </text>
          <text x="230" y="310" textAnchor="middle" fill="#475569" fontSize="9.2" fontWeight="700">
            ▼ RETAINED GROUND FACE (PASSIVE SIDE) ▼
          </text>

          {/* Concrete D-Wall Panel */}
          <rect x="96" y="148" width="268" height="120" rx="4" fill="url(#sg-concrete-hatch)" stroke="#475569" strokeWidth="1.8" />
          {/* Reinforcement Cage Perimeter */}
          <rect x="112" y="168" width="236" height="80" rx="3" fill="#F8FAFC" fillOpacity="0.82" stroke="#334155" strokeWidth="3" />
          {/* Internal Cross Ties */}
          {[171, 230, 289].map((x) => (
            <line key={x} x1={x} y1="168" x2={x} y2="248" stroke="#64748B" strokeWidth="1.1" strokeDasharray="4 3" />
          ))}

          {renderInteractiveSlots()}

          <g>
            <circle cx="54" cy="348" r="4.5" fill="#0284C7" />
            <text x="64" y="351" fill="#334155" fontSize="8.5">Selected Gauge</text>
            <circle cx="152" cy="348" r="4.5" fill="#0F766E" />
            <text x="162" y="351" fill="#334155" fontSize="8.5">Other Assigned</text>
            <circle cx="250" cy="348" r="4.5" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <text x="260" y="351" fill="#334155" fontSize="8.5">Available Cage Bar</text>
          </g>

          {renderCageElevation('PANEL ELEVATION & GAUGE DEPTH')}
        </g>
      )}

      {/* ================================================================== */}
      {/* MODE 3: STRUCTURAL PROFILE — STEEL H-BEAM / TUBULAR PROP           */}
      {/* ================================================================== */}
      {activeKind === 'steel_prop_section' && (
        <g>
          <rect
            x="22"
            y="60"
            width="756"
            height="304"
            rx="6"
            fill="#F8FAFC"
            stroke="#CBD5E1"
            strokeWidth="1.2"
          />
          <text x="400" y="80" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700">
            STRUCTURAL STEEL CROSS-SECTIONS — CLICK FLANGE, WEB OR TUBE POSITION TO ASSIGN
          </text>
          <line x1="36" y1="88" x2="764" y2="88" stroke="#E2E8F0" strokeWidth="1" />

          {/* Left: H-Beam / I-Section */}
          <text x="230" y="106" textAnchor="middle" fill="#334155" fontSize="9.5" fontWeight="700">
            A. H-PILE / I-BEAM STRUT
          </text>
          {/* Top Flange */}
          <rect x="122" y="120" width="216" height="22" fill="url(#sg-steel-hatch)" stroke="#0F172A" strokeWidth="1.6" />
          {/* Web */}
          <rect x="218" y="142" width="24" height="128" fill="url(#sg-steel-hatch)" stroke="#0F172A" strokeWidth="1.6" />
          {/* Bottom Flange */}
          <rect x="122" y="270" width="216" height="22" fill="url(#sg-steel-hatch)" stroke="#0F172A" strokeWidth="1.6" />

          {/* Divider */}
          <line x1="408" y1="98" x2="408" y2="332" stroke="#CBD5E1" strokeWidth="1" strokeDasharray="4 4" />

          {/* Right: Circular Tubular Prop */}
          <text x="585" y="106" textAnchor="middle" fill="#334155" fontSize="9.5" fontWeight="700">
            B. CIRCULAR TUBULAR PROP (STRUT)
          </text>
          <circle cx="585" cy="206" r="86" fill="url(#sg-steel-hatch)" stroke="#0F172A" strokeWidth="2" />
          <circle cx="585" cy="206" r="68" fill="#FFFFFF" stroke="#475569" strokeWidth="1.5" />
          <text x="585" y="203" textAnchor="middle" fill="#475569" fontSize="9" fontWeight="700">
            HOLLOW
          </text>
          <text x="585" y="216" textAnchor="middle" fill="#64748B" fontSize="8">
            CHS / PROP
          </text>

          {renderInteractiveSlots()}

          <text x="400" y="349" textAnchor="middle" fill="#64748B" fontSize="8.5">
            Tip: Place opposite pairs (TF/BF or T-12/T-6) to separate axial load from bending moment.
          </text>
        </g>
      )}

      {/* ================================================================== */}
      {/* MODE 4: STRUCTURAL PROFILE — CONCRETE SLAB / TUNNEL LINING         */}
      {/* ================================================================== */}
      {activeKind === 'concrete_slab_section' && (
        <g>
          <rect
            x="22"
            y="60"
            width="756"
            height="304"
            rx="6"
            fill="#F8FAFC"
            stroke="#CBD5E1"
            strokeWidth="1.2"
          />
          <text x="400" y="80" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700">
            CONCRETE SLAB / TUNNEL LINING SEGMENT — CLICK EMBEDMENT OR SURFACE POSITION
          </text>
          <line x1="36" y1="88" x2="764" y2="88" stroke="#E2E8F0" strokeWidth="1" />

          {/* Concrete Section */}
          <rect x="112" y="112" width="576" height="192" rx="4" fill="url(#sg-concrete-hatch)" stroke="#475569" strokeWidth="1.8" />
          {/* Construction Joint Line on Left */}
          <line x1="162" y1="112" x2="162" y2="304" stroke="#B45309" strokeWidth="2.5" strokeDasharray="6 4" />
          {/* Top & Bottom Rebar Mats */}
          <rect x="130" y="143" width="540" height="10" rx="3" fill="#334155" />
          <rect x="130" y="263" width="540" height="10" rx="3" fill="#334155" />
          {/* Transverse Links */}
          {[220, 395, 570].map((x) => (
            <line key={x} x1={x} y1="143" x2={x} y2="273" stroke="#64748B" strokeWidth="2" />
          ))}

          <text x="162" y="104" textAnchor="middle" fill="#B45309" fontSize="8.5" fontWeight="700">
            Construction Joint
          </text>
          <text x="640" y="138" textAnchor="end" fill="#1E293B" fontSize="8.5" fontWeight="700">
            Top Reinforcement Mat
          </text>
          <text x="640" y="287" textAnchor="end" fill="#1E293B" fontSize="8.5" fontWeight="700">
            Bottom Reinforcement Mat
          </text>

          {renderInteractiveSlots()}

          <text x="400" y="349" textAnchor="middle" fill="#64748B" fontSize="8.5">
            Paired top &amp; bottom gauges capture curvature, bending strain, and thermal gradient through thickness.
          </text>
        </g>
      )}

      {/* ================================================================== */}
      {/* MODE 5: STRUCTURAL PROFILE — SHEET PILE (LARSSEN / U-Z PROFILE)    */}
      {/* ================================================================== */}
      {activeKind === 'sheet_pile_profile' && (
        <g>
          <rect
            x="22"
            y="60"
            width="756"
            height="304"
            rx="6"
            fill="#F8FAFC"
            stroke="#CBD5E1"
            strokeWidth="1.2"
          />
          <text x="400" y="80" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700">
            STEEL SHEET PILE PROFILE (U / Z SECTION) — CLICK PAN, WEB OR CLUTCH POSITION
          </text>
          <line x1="36" y1="88" x2="764" y2="88" stroke="#E2E8F0" strokeWidth="1" />

          <text x="400" y="108" textAnchor="middle" fill="#475569" fontSize="9.5" fontWeight="700">
            ▲ RETAINED SOIL SIDE (ACTIVE) ▲
          </text>
          <text x="400" y="324" textAnchor="middle" fill="#0369A1" fontSize="9.5" fontWeight="700">
            ▼ EXCAVATION SIDE (EXPOSED FOR MOUNTING) ▼
          </text>

          {/* Sheet Pile Steel Path */}
          <path
            d="M 80 286 L 136 286 L 204 132 L 356 132 L 424 286 L 612 286 L 656 132 L 712 132"
            fill="none"
            stroke="#334155"
            strokeWidth="18"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 80 286 L 136 286 L 204 132 L 356 132 L 424 286 L 612 286 L 656 132 L 712 132"
            fill="none"
            stroke="#CBD5E1"
            strokeWidth="12"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {renderInteractiveSlots()}

          <text x="400" y="349" textAnchor="middle" fill="#64748B" fontSize="8.5">
            Avoid placing gauges directly in weld heat-affected zones or damaged interlock clutches.
          </text>
        </g>
      )}

      {/* ================================================================== */}
      {/* MODE 6: CLOSE-UP MOUNTING DETAIL (ALL 7 TYPES — ZERO OVERLAP!)     */}
      {/* ================================================================== */}
      {activeKind === 'mounting_detail' && (
        <g>
          {gauge.gaugeType === 'arc_weldable_vw' && (
            <g>
              {/* Steel Member Base */}
              <rect x="44" y="256" width="712" height="58" fill="url(#sg-steel-hatch)" stroke="#475569" strokeWidth="1.5" />
              <text x="400" y="289" textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="700">
                STRUCTURAL STEEL MEMBER (Flange / Prop / Pile) — Ground to Bright Metal
              </text>
              <rect x="176" y="251" width="448" height="5" fill="#F8FAFC" stroke="#64748B" strokeWidth="0.8" />

              {/* Protective Shroud Outline */}
              <path d="M 190 251 L 190 138 L 570 138 L 570 251" fill="none" stroke="#64748B" strokeWidth="1.5" strokeDasharray="6 4" />
              <text x="582" y="148" fill="#475569" fontSize="10" fontWeight="700">
                Protective Steel Shroud
              </text>
              <text x="582" y="162" fill="#64748B" fontSize="9">
                (mechanical + solar cover)
              </text>

              {/* Fillet Welds */}
              <polygon points="208,251 226,251 226,232" fill="#F97316" stroke="#C2410C" strokeWidth="1" />
              <polygon points="274,251 292,251 274,232" fill="#F97316" stroke="#C2410C" strokeWidth="1" />
              <polygon points="468,251 486,251 486,232" fill="#F97316" stroke="#C2410C" strokeWidth="1" />
              <polygon points="534,251 552,251 534,232" fill="#F97316" stroke="#C2410C" strokeWidth="1" />

              {/* End Mounting Blocks */}
              <rect x="226" y="196" width="48" height="55" rx="2" fill="#475569" stroke="#0F172A" strokeWidth="1.4" />
              <rect x="486" y="196" width="48" height="55" rx="2" fill="#475569" stroke="#0F172A" strokeWidth="1.4" />
              <rect x="244" y="184" width="12" height="12" fill="#94A3B8" stroke="#0F172A" strokeWidth="1" />
              <rect x="504" y="184" width="12" height="12" fill="#94A3B8" stroke="#0F172A" strokeWidth="1" />

              {/* VW Gauge Tube */}
              <rect x="250" y="211" width="260" height="20" rx="3" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.6" />
              <line x1="262" y1="221" x2="498" y2="221" stroke="#0369A1" strokeWidth="1.6" strokeDasharray="3 1" />

              {/* Plucking Coil Housing */}
              <rect x="332" y="166" width="96" height="45" rx="4" fill="#0284C7" stroke="#0C4A6E" strokeWidth="1.5" />
              <text x="380" y="186" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="700">
                PLUCK COIL
              </text>
              <text x="380" y="200" textAnchor="middle" fill="#BAE6FD" fontSize="8.8">
                + Thermistor
              </text>

              {/* Cable Routing */}
              <path d="M 428 188 L 598 188 L 620 206 L 732 206" fill="none" stroke="#0F172A" strokeWidth="2.4" />
              <rect x="618" y="198" width="18" height="16" rx="2" fill="#334155" />
              <text x="642" y="198" fill="#0F172A" fontSize="9.2" fontWeight="700">
                Strain Relief
              </text>
              <text x="642" y="224" fill="#475569" fontSize="8.8" fontFamily="ui-monospace, monospace">
                To {truncateText(gauge.nodeSerialNumber || 'VW-Node', 14)}
              </text>

              {/* Dimension Line */}
              <line x1="250" y1="98" x2="510" y2="98" stroke="#0F172A" strokeWidth="1.2" markerStart="url(#sg-arrow-end)" markerEnd="url(#sg-arrow-end)" />
              <line x1="250" y1="90" x2="250" y2="180" stroke="#94A3B8" strokeWidth="0.9" strokeDasharray="3 3" />
              <line x1="510" y1="90" x2="510" y2="180" stroke="#94A3B8" strokeWidth="0.9" strokeDasharray="3 3" />
              <rect x="298" y="86" width="164" height="22" rx="4" fill="#F8FAFC" stroke="#CBD5E1" />
              <text x="380" y="101" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700" fontFamily="ui-monospace, monospace">
                Gauge Length L = {gaugeLen} mm
              </text>

              {/* Left Callout */}
              <text x="44" y="156" fill="#C2410C" fontSize="9.8" fontWeight="700">
                Stitch Fillet Welds
              </text>
              <text x="44" y="170" fill="#64748B" fontSize="8.8">
                Weld with spacer bar;
              </text>
              <text x="44" y="182" fill="#64748B" fontSize="8.8">
                cool before fitting tube
              </text>
              <line x1="158" y1="176" x2="215" y2="238" stroke="#C2410C" strokeWidth="1" />
            </g>
          )}

          {gauge.gaugeType === 'spot_weldable_vw' && (
            <g>
              <rect x="48" y="264" width="704" height="48" fill="url(#sg-steel-hatch)" stroke="#475569" strokeWidth="1.5" />
              <text x="400" y="292" textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="700">
                STEEL PLATE / SHEET PILE / FLANGE — Degreased &amp; Sanded Smooth
              </text>

              <rect x="210" y="252" width="380" height="12" rx="2" fill="#94A3B8" stroke="#334155" strokeWidth="1.2" />
              {[224, 240, 256, 272, 288, 512, 528, 544, 560, 576].map((cx, i) => (
                <circle key={cx} cx={cx} cy={i % 2 === 0 ? 256 : 260} r="2.4" fill="#F97316" stroke="#9A3412" strokeWidth="0.7" />
              ))}

              <rect x="290" y="226" width="220" height="26" rx="4" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.6" />
              <line x1="302" y1="239" x2="498" y2="239" stroke="#0369A1" strokeWidth="1.5" strokeDasharray="3 1" />

              <rect x="350" y="180" width="100" height="46" rx="4" fill="#0284C7" stroke="#0C4A6E" strokeWidth="1.5" />
              <text x="400" y="200" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="700">
                CLIP-ON COIL
              </text>
              <text x="400" y="214" textAnchor="middle" fill="#BAE6FD" fontSize="8.8">
                Magnetic / Epoxy
              </text>

              <path d="M 200 264 Q 206 248 222 252" fill="none" stroke="#14B8A6" strokeWidth="4" strokeLinecap="round" />
              <path d="M 600 264 Q 594 248 578 252" fill="none" stroke="#14B8A6" strokeWidth="4" strokeLinecap="round" />

              <path d="M 450 202 L 606 202 L 626 222 L 732 222" fill="none" stroke="#0F172A" strokeWidth="2.4" />
              <text x="614" y="194" fill="#0F172A" fontSize="9.2" fontWeight="700">
                Lead Cable
              </text>
              <text x="614" y="240" fill="#475569" fontSize="8.8" fontFamily="ui-monospace, monospace">
                → {truncateText(gauge.nodeSerialNumber || 'CH', 14)}
              </text>

              <line x1="290" y1="108" x2="510" y2="108" stroke="#0F172A" strokeWidth="1.2" markerStart="url(#sg-arrow-end)" markerEnd="url(#sg-arrow-end)" />
              <line x1="290" y1="100" x2="290" y2="222" stroke="#94A3B8" strokeWidth="0.9" strokeDasharray="3 3" />
              <line x1="510" y1="100" x2="510" y2="222" stroke="#94A3B8" strokeWidth="0.9" strokeDasharray="3 3" />
              <rect x="318" y="96" width="164" height="22" rx="4" fill="#F8FAFC" stroke="#CBD5E1" />
              <text x="400" y="111" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700" fontFamily="ui-monospace, monospace">
                Gauge Length L = {gaugeLen} mm
              </text>

              <text x="48" y="156" fill="#C2410C" fontSize="9.8" fontWeight="700">
                Capacitive-Discharge Welds
              </text>
              <text x="48" y="170" fill="#64748B" fontSize="8.8">
                40–60 J · 2 staggered rows
              </text>
              <line x1="184" y1="174" x2="236" y2="250" stroke="#C2410C" strokeWidth="1" />

              <text x="48" y="222" fill="#0F766E" fontSize="9.5" fontWeight="700">
                Silicone / Mastic Seal
              </text>
              <line x1="168" y1="220" x2="202" y2="252" stroke="#0F766E" strokeWidth="1" />
            </g>
          )}

          {gauge.gaugeType === 'embedment_vw' && (
            <g>
              <rect x="44" y="102" width="712" height="226" rx="4" fill="url(#sg-concrete-hatch)" stroke="#64748B" strokeWidth="1.5" />
              <text x="400" y="124" textAnchor="middle" fill="#1E293B" fontSize="10.5" fontWeight="700">
                REINFORCED CONCRETE MASS / SLAB / TUNNEL LINING (Screened Aggregate Zone)
              </text>

              <rect x="68" y="144" width="664" height="10" rx="4" fill="#475569" stroke="#1E293B" strokeWidth="1" />
              <rect x="68" y="294" width="664" height="10" rx="4" fill="#475569" stroke="#1E293B" strokeWidth="1" />
              {[150, 400, 650].map((x) => (
                <rect key={x} x={x} y="142" width="8" height="164" rx="3" fill="#64748B" stroke="#1E293B" strokeWidth="0.9" />
              ))}

              <rect x="252" y="198" width="16" height="48" rx="3" fill="#0F172A" />
              <rect x="532" y="198" width="16" height="48" rx="3" fill="#0F172A" />
              <rect x="268" y="212" width="264" height="20" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.8" />
              <line x1="272" y1="222" x2="528" y2="222" stroke="#0369A1" strokeWidth="1.5" strokeDasharray="3 1" />
              <rect x="362" y="204" width="76" height="36" rx="6" fill="#0284C7" stroke="#0C4A6E" strokeWidth="1.5" />
              <text x="400" y="225" textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight="700">
                VW COIL
              </text>

              <line x1="260" y1="154" x2="260" y2="198" stroke="#D97706" strokeWidth="1.8" strokeDasharray="4 2" />
              <line x1="540" y1="154" x2="540" y2="198" stroke="#D97706" strokeWidth="1.8" strokeDasharray="4 2" />
              <line x1="260" y1="246" x2="260" y2="294" stroke="#D97706" strokeWidth="1.8" strokeDasharray="4 2" />
              <line x1="540" y1="246" x2="540" y2="294" stroke="#D97706" strokeWidth="1.8" strokeDasharray="4 2" />

              <path d="M 438 214 C 500 184, 595 170, 622 140 L 664 78" fill="none" stroke="#0F172A" strokeWidth="2.5" />
              <rect x="478" y="64" width="248" height="22" rx="4" fill="#F8FAFC" stroke="#CBD5E1" />
              <text x="602" y="79" textAnchor="middle" fill="#0F172A" fontSize="9.5" fontWeight="700">
                Armoured Cable → Breakout Box / Node
              </text>

              <line x1="260" y1="270" x2="540" y2="270" stroke="#0F172A" strokeWidth="1.2" markerStart="url(#sg-arrow-end)" markerEnd="url(#sg-arrow-end)" />
              <rect x="330" y="259" width="140" height="20" rx="4" fill="#FFFFFF" stroke="#CBD5E1" />
              <text x="400" y="273" textAnchor="middle" fill="#0F172A" fontSize="10" fontWeight="700" fontFamily="ui-monospace, monospace">
                L = {gaugeLen} mm
              </text>

              <rect x="68" y="176" width="160" height="38" rx="4" fill="#FEF3C7" stroke="#F59E0B" />
              <text x="78" y="192" fill="#92400E" fontSize="9.2" fontWeight="700">
                Tie End Flanges Only
              </text>
              <text x="78" y="206" fill="#78350F" fontSize="8.4">
                Keep central VW tube free
              </text>
            </g>
          )}

          {gauge.gaugeType === 'sister_bar_vw' && (
            <g>
              <rect x="44" y="102" width="712" height="226" rx="4" fill="url(#sg-concrete-hatch)" stroke="#64748B" strokeWidth="1.5" />
              <text x="400" y="124" textAnchor="middle" fill="#1E293B" fontSize="10.5" fontWeight="700">
                SISTER BAR BOND TRANSFER DETAIL — PARALLEL TO MAIN REBAR (≥ 40d LAP EACH SIDE)
              </text>

              {/* Main Longitudinal Rebar */}
              <rect x="74" y="164" width="652" height="18" rx="6" fill="#334155" stroke="#0F172A" strokeWidth="1.2" />
              <text x="400" y="177" textAnchor="middle" fill="#F8FAFC" fontSize="9.5" fontWeight="700">
                MAIN LONGITUDINAL REINFORCEMENT BAR (T25 / T32 / T40)
              </text>

              {/* Sister Bar Legs + Sensor */}
              <rect x="96" y="210" width="234" height="12" rx="4" fill="#0369A1" stroke="#0C4A6E" strokeWidth="1" />
              <rect x="470" y="210" width="234" height="12" rx="4" fill="#0369A1" stroke="#0C4A6E" strokeWidth="1" />
              <rect x="330" y="197" width="140" height="38" rx="5" fill="#0284C7" stroke="#0C4A6E" strokeWidth="1.6" />
              <text x="400" y="213" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="700">
                VW SISTER BAR
              </text>
              <text x="400" y="227" textAnchor="middle" fill="#BAE6FD" fontSize="8.8">
                Ø{rebarDia} mm · L={gaugeLen} mm
              </text>

              {/* Tie Wires */}
              {[124, 184, 244, 304, 496, 556, 616, 676].map((x) => (
                <rect key={x} x={x} y="160" width="5" height="66" rx="2" fill="#F59E0B" stroke="#B45309" strokeWidth="0.7" />
              ))}

              {/* 40d Lap Dimensions */}
              <line x1="96" y1="264" x2="330" y2="264" stroke="#0F172A" strokeWidth="1.2" markerStart="url(#sg-arrow-end)" markerEnd="url(#sg-arrow-end)" />
              <rect x="135" y="253" width="156" height="22" rx="4" fill="#FFFFFF" stroke="#CBD5E1" />
              <text x="213" y="268" textAnchor="middle" fill="#0F172A" fontSize="9.2" fontWeight="700">
                Bond Leg ≥ 40d ({rebarDia * 40} mm)
              </text>

              <line x1="470" y1="264" x2="704" y2="264" stroke="#0F172A" strokeWidth="1.2" markerStart="url(#sg-arrow-end)" markerEnd="url(#sg-arrow-end)" />
              <rect x="509" y="253" width="156" height="22" rx="4" fill="#FFFFFF" stroke="#CBD5E1" />
              <text x="587" y="268" textAnchor="middle" fill="#0F172A" fontSize="9.2" fontWeight="700">
                Bond Leg ≥ 40d ({rebarDia * 40} mm)
              </text>

              <path d="M 400 235 C 400 292, 540 296, 720 294" fill="none" stroke="#0F172A" strokeWidth="2.4" />
              <rect x="272" y="294" width="320" height="20" rx="4" fill="#FFFFFF" stroke="#CBD5E1" />
              <text x="432" y="308" textAnchor="middle" fill="#0F172A" fontSize="9" fontWeight="600">
                Armoured Cable Tied Along Cage → Headworks Box
              </text>
            </g>
          )}

          {gauge.gaugeType === 'surface_mount_vw' && (
            <g>
              <rect x="44" y="254" width="712" height="68" fill="url(#sg-concrete-hatch)" stroke="#475569" strokeWidth="1.5" />
              <text x="400" y="306" textAnchor="middle" fill="#1E293B" fontSize="10.5" fontWeight="700">
                EXISTING CONCRETE / MASONRY / TUNNEL SEGMENT SUBSTRATE
              </text>

              <rect x="242" y="254" width="24" height="40" rx="2" fill="#FEF08A" stroke="#CA8A04" strokeWidth="1" />
              <rect x="534" y="254" width="24" height="40" rx="2" fill="#FEF08A" stroke="#CA8A04" strokeWidth="1" />
              <rect x="249" y="196" width="10" height="86" fill="#64748B" stroke="#0F172A" strokeWidth="1" />
              <rect x="541" y="196" width="10" height="86" fill="#64748B" stroke="#0F172A" strokeWidth="1" />

              <rect x="232" y="202" width="44" height="52" rx="2" fill="#475569" stroke="#0F172A" strokeWidth="1.4" />
              <rect x="524" y="202" width="44" height="52" rx="2" fill="#475569" stroke="#0F172A" strokeWidth="1.4" />

              <rect x="254" y="216" width="292" height="20" rx="3" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.6" />
              <line x1="266" y1="226" x2="534" y2="226" stroke="#0369A1" strokeWidth="1.5" strokeDasharray="3 1" />
              <rect x="352" y="170" width="96" height="46" rx="4" fill="#0284C7" stroke="#0C4A6E" strokeWidth="1.5" />
              <text x="400" y="191" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="700">
                PLUCK COIL
              </text>
              <text x="400" y="204" textAnchor="middle" fill="#BAE6FD" fontSize="8.8">
                + Thermistor
              </text>

              <path d="M 190 254 L 190 138 L 604 138 L 604 254" fill="none" stroke="#0F766E" strokeWidth="1.8" strokeDasharray="6 3" />
              <text x="616" y="154" fill="#0F766E" fontSize="9.8" fontWeight="700">
                Sunshield Cover
              </text>
              <text x="616" y="168" fill="#64748B" fontSize="8.8">
                (reduces solar drift)
              </text>

              <line x1="254" y1="100" x2="546" y2="100" stroke="#0F172A" strokeWidth="1.2" markerStart="url(#sg-arrow-end)" markerEnd="url(#sg-arrow-end)" />
              <rect x="318" y="88" width="164" height="22" rx="4" fill="#F8FAFC" stroke="#CBD5E1" />
              <text x="400" y="103" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700" fontFamily="ui-monospace, monospace">
                Anchor Pitch L = {gaugeLen} mm
              </text>

              <text x="48" y="228" fill="#A16207" fontSize="9.5" fontWeight="700">
                Epoxy-Grouted Studs
              </text>
              <line x1="168" y1="226" x2="242" y2="268" stroke="#A16207" strokeWidth="1" />
            </g>
          )}

          {gauge.gaugeType === 'foil_resistance' && (
            <g>
              {/* Left Panel: Bonding Stack */}
              <rect x="26" y="64" width="420" height="288" rx="6" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.2" />
              <text x="236" y="86" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700">
                A. BONDING &amp; MOISTURE-BARRIER STACK
              </text>
              <rect x="44" y="266" width="384" height="52" fill="url(#sg-steel-hatch)" stroke="#475569" strokeWidth="1.4" />
              <text x="236" y="296" textAnchor="middle" fill="#0F172A" fontSize="9.2" fontWeight="700">
                PREPARED SUBSTRATE (Degreased · 320-Grit)
              </text>
              <rect x="86" y="256" width="300" height="10" fill="#FEF08A" stroke="#CA8A04" strokeWidth="0.9" />
              <rect x="108" y="238" width="178" height="18" rx="2" fill="#FDBA74" stroke="#C2410C" strokeWidth="1.2" />
              <path d="M 120 247 L 274 247" stroke="#9A3412" strokeWidth="2.5" strokeDasharray="6 3" />
              <rect x="296" y="238" width="64" height="18" rx="2" fill="#E2E8F0" stroke="#475569" strokeWidth="1" />
              <circle cx="312" cy="247" r="2.6" fill="#0F172A" />
              <circle cx="328" cy="247" r="2.6" fill="#0F172A" />
              <circle cx="344" cy="247" r="2.6" fill="#0F172A" />

              <path
                d="M 64 266 C 72 178, 400 178, 408 266"
                fill="#0EA5E9"
                fillOpacity="0.14"
                stroke="#0284C7"
                strokeWidth="1.6"
                strokeDasharray="5 3"
              />
              <text x="236" y="142" textAnchor="middle" fill="#0369A1" fontSize="9.2" fontWeight="700">
                3-Layer Environmental Seal
              </text>
              <text x="236" y="156" textAnchor="middle" fill="#475569" fontSize="8.5">
                Polyurethane → Butyl Rubber → Al Foil Tape
              </text>
              <text x="236" y="220" textAnchor="middle" fill="#9A3412" fontSize="9.2" fontWeight="700">
                Foil Grid ({gauge.resistanceOhms || 120} Ω · GF = {gauge.gaugeFactor})
              </text>

              {/* Right Panel: Wheatstone Bridge */}
              <rect x="466" y="64" width="308" height="288" rx="6" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.2" />
              <text x="620" y="86" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700">
                B. WHEATSTONE BRIDGE ({(gauge.bridgeConfig || 'quarter').toUpperCase()})
              </text>
              <polygon points="620,126 700,198 620,270 540,198" fill="none" stroke="#334155" strokeWidth="2" />
              <line x1="620" y1="126" x2="700" y2="198" stroke="#EA580C" strokeWidth="4" />
              {gauge.bridgeConfig === 'half' && (
                <line x1="700" y1="198" x2="620" y2="270" stroke="#EA580C" strokeWidth="4" />
              )}
              {gauge.bridgeConfig === 'full' && (
                <>
                  <line x1="700" y1="198" x2="620" y2="270" stroke="#EA580C" strokeWidth="4" />
                  <line x1="620" y1="270" x2="540" y2="198" stroke="#EA580C" strokeWidth="4" />
                  <line x1="540" y1="198" x2="620" y2="126" stroke="#EA580C" strokeWidth="4" />
                </>
              )}
              <circle cx="620" cy="126" r="4" fill="#0284C7" />
              <circle cx="620" cy="270" r="4" fill="#0284C7" />
              <circle cx="540" cy="198" r="4" fill="#0F172A" />
              <circle cx="700" cy="198" r="4" fill="#0F172A" />

              <text x="620" y="116" textAnchor="middle" fill="#0284C7" fontSize="9.5" fontWeight="700">
                V_ex (+)
              </text>
              <text x="620" y="290" textAnchor="middle" fill="#0284C7" fontSize="9.5" fontWeight="700">
                V_ex (−)
              </text>
              <text x="512" y="201" textAnchor="middle" fill="#0F172A" fontSize="9.2" fontWeight="700">
                V_out−
              </text>
              <text x="730" y="201" textAnchor="middle" fill="#0F172A" fontSize="9.2" fontWeight="700">
                V_out+
              </text>
              <text x="674" y="150" fill="#C2410C" fontSize="9" fontWeight="700">
                R1 Active
              </text>
              <text x="620" y="324" textAnchor="middle" fill="#475569" fontSize="8.8">
                {gauge.bridgeConfig === 'quarter'
                  ? '3-Wire Quarter Bridge (Lead Temp Comp)'
                  : gauge.bridgeConfig === 'half'
                    ? '2 Active Arms — Bending / Axial Comp'
                    : '4 Active Arms — Full Thermal Comp'}
              </text>
            </g>
          )}

          {gauge.gaugeType === 'fiber_optic_fbg' && (
            <g>
              <rect x="44" y="254" width="712" height="58" fill="url(#sg-concrete-hatch)" stroke="#475569" strokeWidth="1.4" />
              <text x="400" y="287" textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700">
                STRUCTURAL SUBSTRATE (EMI-Immune Tunnel / Bridge / Rail Infrastructure)
              </text>

              <rect x="176" y="218" width="236" height="36" rx="4" fill="#0F172A" stroke="#0284C7" strokeWidth="1.6" />
              <rect x="196" y="230" width="196" height="12" rx="3" fill="#0EA5E9" />
              {[240, 252, 264, 276, 288, 300, 312, 324, 336, 348].map((x) => (
                <line key={x} x1={x} y1="230" x2={x} y2="242" stroke="#FEF08A" strokeWidth="2" />
              ))}
              <text x="294" y="206" textAnchor="middle" fill="#0F172A" fontSize="9.5" fontWeight="700">
                STRAIN FBG (λ₀ = {gauge.zeroWavelengthNm ?? 1545.2} nm)
              </text>

              <rect x="478" y="218" width="160" height="36" rx="4" fill="#0F766E" stroke="#115E59" strokeWidth="1.5" />
              <text x="558" y="234" textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight="700">
                UNSTRAINED TEMP FBG
              </text>
              <text x="558" y="247" textAnchor="middle" fill="#CCFBF1" fontSize="8.5">
                Thermal Compensation
              </text>

              <path d="M 164 128 C 142 128, 128 236, 176 236" fill="none" stroke="#EAB308" strokeWidth="3" />
              <line x1="412" y1="236" x2="478" y2="236" stroke="#EAB308" strokeWidth="3" />
              <path d="M 638 236 C 696 236, 696 154, 650 154" fill="none" stroke="#EAB308" strokeWidth="3" />

              <rect x="44" y="96" width="132" height="52" rx="5" fill="#1E293B" stroke="#0284C7" strokeWidth="1.5" />
              <text x="110" y="119" textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight="700">
                OPTICAL
              </text>
              <text x="110" y="133" textAnchor="middle" fill="#7DD3FC" fontSize="9">
                INTERROGATOR
              </text>

              <line x1="204" y1="122" x2="486" y2="122" stroke="#0284C7" strokeWidth="1.5" markerEnd="url(#sg-arrow-sky)" />
              <text x="345" y="112" textAnchor="middle" fill="#0284C7" fontSize="9.3" fontWeight="700">
                Broadband Light → Bragg Shift Δλ (~1.2 pm/με)
              </text>

              <rect x="518" y="96" width="236" height="46" rx="4" fill="#FEF3C7" stroke="#F59E0B" />
              <text x="530" y="115" fill="#92400E" fontSize="9.5" fontWeight="700">
                Min Bend Radius R ≥ 30 mm
              </text>
              <text x="530" y="130" fill="#78350F" fontSize="8.6">
                Clean FC/APC connector end-faces
              </text>
            </g>
          )}
        </g>
      )}

      {/* ================================================================== */}
      {/* BOTTOM ENGINEERING TITLE BLOCK — STRICT CLIPPED 3-COLUMN LAYOUT     */}
      {/* ================================================================== */}
      <rect x="16" y="382" width="768" height="82" rx="4" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
      <line x1="270" y1="382" x2="270" y2="464" stroke="#CBD5E1" strokeWidth="1" />
      <line x1="530" y1="382" x2="530" y2="464" stroke="#CBD5E1" strokeWidth="1" />
      <line x1="16" y1="423" x2="784" y2="423" stroke="#CBD5E1" strokeWidth="1" />

      {/* Column 1 */}
      <g clipPath="url(#sg-tb-col1)">
        <text x="26" y="397" fill="#64748B" fontSize="7.8" fontWeight="700">
          STRUCTURAL ELEMENT &amp; ORIENTATION
        </text>
        <text x="26" y="413" fill="#0F172A" fontSize="9.5" fontWeight="600">
          {truncateText(gauge.structuralElement || 'Unassigned', 22)} ·{' '}
          {truncateText(STRAIN_ORIENTATION_LABELS[gauge.orientation].split(' ')[0], 10)}
        </text>

        <text x="26" y="438" fill="#64748B" fontSize="7.8" fontWeight="700">
          MODEL &amp; SERIAL
        </text>
        <text x="26" y="454" fill="#0F172A" fontSize="9.5" fontWeight="600">
          {truncateText(
            `${gauge.manufacturer} ${gauge.model}${gauge.serialNumber ? ` (${gauge.serialNumber})` : ''}`,
            34
          )}
        </text>
      </g>

      {/* Column 2 */}
      <g clipPath="url(#sg-tb-col2)">
        <text x="280" y="397" fill="#64748B" fontSize="7.8" fontWeight="700">
          SUBSTRATE &amp; THERMAL COEFF (ppm/°C)
        </text>
        <text x="280" y="413" fill="#0F172A" fontSize="9.2" fontWeight="600" fontFamily="ui-monospace, monospace">
          {truncateText(subSpec.label.split('(')[0].trim(), 16)} · αg={gauge.thermalCoeffGauge} αs={gauge.thermalCoeffSubstrate}
        </text>

        <text x="280" y="438" fill="#64748B" fontSize="7.8" fontWeight="700">
          CALIBRATION &amp; MODULUS
        </text>
        <text x="280" y="454" fill="#0F172A" fontSize="9.2" fontWeight="600" fontFamily="ui-monospace, monospace">
          G={gauge.gaugeFactor} · B={gauge.batchFactor} · E={gauge.youngsModulusGpa ?? '—'} GPa
        </text>
      </g>

      {/* Column 3 */}
      <g clipPath="url(#sg-tb-col3)">
        <text x="540" y="397" fill="#64748B" fontSize="7.8" fontWeight="700">
          WIRELESS NODE / CH / GATEWAY
        </text>
        <text x="540" y="413" fill="#0F172A" fontSize="9.2" fontWeight="600" fontFamily="ui-monospace, monospace">
          {truncateText(
            `${gauge.nodeSerialNumber || '—'}/${gauge.nodeChannelNumber || '—'} · GW:${gauge.gatewaySerialNumber || '—'}`,
            30
          )}
        </text>

        <text x="540" y="438" fill="#64748B" fontSize="7.8" fontWeight="700">
          {activeKind !== 'mounting_detail' && gauge.sketchPlacement?.slotLabel
            ? 'ASSIGNED PROFILE LOCATION'
            : 'ZERO BASELINE & TRIGGERS'}
        </text>
        <text x="540" y="454" fill="#0F172A" fontSize="9.2" fontWeight="600" fontFamily="ui-monospace, monospace">
          {activeKind !== 'mounting_detail' && gauge.sketchPlacement?.slotLabel
            ? truncateText(
                `${gauge.sketchPlacement.slotLabel}${gaugeDepthM !== null ? ` @ ${gaugeDepthM.toFixed(1)}m` : ''}`,
                30
              )
            : `T0=${gauge.zeroTempC ?? '—'}°C · W±${gauge.warningMicrostrain ?? '—'}/A±${gauge.actionMicrostrain ?? '—'}`}
        </text>
      </g>
    </svg>
  );
};

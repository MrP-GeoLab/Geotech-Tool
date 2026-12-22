import { useMemo, useRef, useState } from 'react';
import {
  TunnelCrossSectionSlot,
  TunnelInstrumentationFilter,
  TunnelSection,
  TunnelTube,
} from '../types/extensometer';
import {
  ComputedChordDelta,
  ComputedInstrumentStatus,
} from '../utils/tunnelUtils';

interface TunnelCrossSectionSvgProps {
  svgId?: string;
  section: TunnelSection;
  tunnel: TunnelTube | null;
  instrumentStatusById: Map<string, ComputedInstrumentStatus>;
  chordDeltas: ComputedChordDelta[];
  instrumentationFilter: TunnelInstrumentationFilter;
  showDeltaValues: boolean;
  showConvergenceBoxes: boolean;
  selectedSlotId: string | null;
  placeMode: 'prism' | 'tiltmeter' | null;
  logoDataUrl?: string | null;
  onSelectSlot?: (slotId: string) => void;
  onPlaceSlotAt?: (xPct: number, yPct: number) => void;
  onMoveSlot?: (slotId: string, xPct: number, yPct: number) => void;
}

interface PlacedCalloutBox {
  id: string;
  slotId: string;
  anchorX: number;
  anchorY: number;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  lines: string[];
  fill: string;
  stroke: string;
  isTiltmeter: boolean;
  isSelected: boolean;
}

function getBoxFillFromAlertColor(hex: string, assigned: boolean): string {
  if (!assigned) return '#F1F5F9';
  const low = hex.toLowerCase();
  if (low === '#22c55e' || low === '#16a34a' || low === '#4ade80') {
    return '#4ADE80';
  }
  if (low === '#f59e0b' || low === '#eab308' || low === '#fbbf24') {
    return '#FCD34D';
  }
  if (low === '#ef4444' || low === '#dc2626') {
    return '#FCA5A5';
  }
  return hex;
}

function formatMm(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `${val.toFixed(2)} mm`;
}

function formatTilt(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(2)}`;
}

/**
 * Serializes a rendered <svg> element into a crisp white-background PNG dataUrl
 * for PNG downloads and PDF embedding.
 */
export async function renderTunnelSvgToPngDataUrl(
  svgEl: SVGSVGElement,
  scale = 2
): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', '1000');
  clone.setAttribute('height', '810');

  const serialized = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([serialized], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const url = URL.createObjectURL(svgBlob);

  try {
    return await new Promise<string | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 1000 * scale;
        canvas.height = 810 * scale;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface PlacedChordBox {
  id: string;
  label: string;
  subLabel: string;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  fill: string;
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  pad: number
): { ox: number; oy: number } {
  const ox = Math.min(ax + aw + pad, bx + bw + pad) - Math.max(ax - pad, bx - pad);
  const oy = Math.min(ay + ah + pad, by + bh + pad) - Math.max(ay - pad, by - pad);
  return { ox, oy };
}

export function TunnelCrossSectionSvg({
  svgId,
  section,
  tunnel,
  instrumentStatusById,
  chordDeltas,
  instrumentationFilter,
  showDeltaValues,
  showConvergenceBoxes,
  selectedSlotId,
  placeMode,
  logoDataUrl,
  onSelectSlot,
  onPlaceSlotAt,
  onMoveSlot,
}: TunnelCrossSectionSvgProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingSlotId, setDraggingSlotId] = useState<string | null>(null);
  const dragMovedRef = useRef(false);

  const visibleSlots = useMemo(() => {
    return section.slots.filter((slot) => {
      if (instrumentationFilter === 'prisms') return slot.instrumentType === 'prism';
      if (instrumentationFilter === 'tiltmeters') {
        return slot.instrumentType === 'tiltmeter';
      }
      return true;
    });
  }, [section.slots, instrumentationFilter]);

  const slotCoordsPx = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    for (const s of section.slots) {
      map.set(s.id, {
        x: (s.xPct / 100) * 1000,
        y: (s.yPct / 100) * 760,
      });
    }
    return map;
  }, [section.slots]);

  // Rail positions matching canonical 24.5/37.5, 62.5/74.5, 42/58 in tunnelUtils
  const railCenterXs = useMemo(
    () =>
      section.profileType === 'platform_right'
        ? [245, 375]
        : section.profileType === 'platform_left'
        ? [625, 745]
        : [420, 580],
    [section.profileType]
  );

  // Lay out convergence / DiffX / Cant chord boxes first so callout solver treats them as keep-out zones
  const chordBoxes = useMemo<PlacedChordBox[]>(() => {
    if (!showConvergenceBoxes) return [];
    const avgRailX = (railCenterXs[0] + railCenterXs[1]) / 2;
    const boxes: PlacedChordBox[] = [];

    section.chords.forEach((chord, idx) => {
      const p1 = slotCoordsPx.get(chord.fromSlotId);
      const p2 = slotCoordsPx.get(chord.toSlotId);
      if (!p1 || !p2) return;

      const computed = chordDeltas.find((c) => c.chord.id === chord.id);
      const valStr =
        computed?.deltaMm !== null && computed?.deltaMm !== undefined
          ? `${computed.deltaMm.toFixed(2)} mm`
          : '— mm';

      const boxW = 136;
      const boxH = 32;
      let cx = (p1.x + p2.x) / 2;
      let cy = (p1.y + p2.y) / 2;
      const upperLabel = chord.label.toUpperCase();

      if (chord.mode === 'cant' || upperLabel.startsWith('CA_')) {
        cx = (p1.x + p2.x) / 2;
        cy = Math.max(p1.y, p2.y) + 150;
      } else if (upperLabel.includes('B-C')) {
        cx = p1.x < 500 ? 316 : 684;
        cy = 180;
      } else if (upperLabel.includes('D-C')) {
        cx = p1.x > 500 ? 684 : 316;
        cy = 180;
      } else if (upperLabel.includes('B-D')) {
        cx = 500;
        cy = 282;
      } else if (upperLabel.includes('G-C') || upperLabel.includes('F-C')) {
        const isLeftRail = p1.x <= avgRailX;
        if (avgRailX < 400) {
          cx = isLeftRail ? 286 : 458;
        } else if (avgRailX > 600) {
          cx = isLeftRail ? 542 : 714;
        } else {
          cx = isLeftRail ? 392 : 608;
        }
        cy = 382;
      } else if (upperLabel.includes('A-E')) {
        cx = 500;
        cy = 446;
      } else {
        cy += (idx % 2 === 0 ? -1 : 1) * 18;
      }

      const boxX = Math.max(12, Math.min(1000 - boxW - 12, cx - boxW / 2));
      const boxY = Math.max(110, Math.min(728 - boxH, cy - boxH / 2));

      boxes.push({
        id: chord.id,
        label: chord.label,
        subLabel:
          chord.mode === 'diffX'
            ? `DiffX: ${valStr}`
            : chord.mode === 'cant'
            ? `Cant: ${valStr}`
            : valStr,
        boxX,
        boxY,
        boxW,
        boxH,
        fill: getBoxFillFromAlertColor(
          computed?.alert.color ?? '#22C55E',
          computed?.deltaMm !== null && computed?.deltaMm !== undefined
        ),
      });
    });

    // Separate any custom/remaining overlapping chord boxes cleanly
    for (let pass = 0; pass < 12; pass++) {
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const { ox, oy } = rectsOverlap(
            a.boxX,
            a.boxY,
            a.boxW,
            a.boxH,
            b.boxX,
            b.boxY,
            b.boxW,
            b.boxH,
            8
          );
          if (ox > 0 && oy > 0) {
            if (ox <= oy) {
              const push = ox / 2 + 2;
              if (a.boxX <= b.boxX) {
                a.boxX = Math.max(12, a.boxX - push);
                b.boxX = Math.min(1000 - b.boxW - 12, b.boxX + push);
              } else {
                b.boxX = Math.max(12, b.boxX - push);
                a.boxX = Math.min(1000 - a.boxW - 12, a.boxX + push);
              }
            } else {
              const push = oy / 2 + 2;
              if (a.boxY <= b.boxY) {
                a.boxY = Math.max(110, a.boxY - push);
                b.boxY = Math.min(728 - b.boxH, b.boxY + push);
              } else {
                b.boxY = Math.max(110, b.boxY - push);
                a.boxY = Math.min(728 - a.boxH, a.boxY + push);
              }
            }
          }
        }
      }
    }

    return boxes;
  }, [section.chords, slotCoordsPx, chordDeltas, showConvergenceBoxes, railCenterXs]);

  // Compute callout boxes with 28-pass obstacle-aware collision solver (callouts + chordBoxes + icon circles)
  const calloutBoxes = useMemo(() => {
    const boxes: PlacedCalloutBox[] = [];
    const avgRailX = (railCenterXs[0] + railCenterXs[1]) / 2;

    for (const slot of visibleSlots) {
      const pos = slotCoordsPx.get(slot.id);
      if (!pos) continue;
      const stat = slot.instrumentId
        ? instrumentStatusById.get(slot.instrumentId)
        : undefined;
      const title =
        stat?.instrument.pointId ||
        slot.label ||
        (slot.instrumentType === 'prism' ? 'Unassigned Prism' : 'Unassigned Tilt');

      const lines: string[] = [title];
      if (showDeltaValues && stat) {
        if (stat.missingNote) {
          lines.push(stat.missingNote);
        } else if (slot.instrumentType === 'prism') {
          lines.push(`X: ${formatMm(stat.dxMm)}`);
          lines.push(`Y: ${formatMm(stat.dyMm)}`);
          lines.push(`Z: ${formatMm(stat.dzMm)}`);
        } else {
          lines.push(`TiltA: ${formatTilt(stat.dTiltAMmPerM)} mm/m`);
          lines.push(`TiltB: ${formatTilt(stat.dTiltBMmPerM)} mm/m`);
          lines.push(`Disp: ${formatMm(stat.tiltEquivMm)}`);
        }
      } else if (!stat) {
        lines.push('Click to assign');
      }

      const boxW = slot.instrumentType === 'tiltmeter' ? 132 : 114;
      const boxH = lines.length * 15.5 + 10;

      let boxX = pos.x - boxW / 2;
      let boxY = pos.y - boxH - 24;

      if (slot.instrumentType === 'tiltmeter') {
        if (pos.x < 400) {
          boxX = Math.max(10, pos.x - boxW + 24);
          boxY = pos.y + 26;
        } else if (pos.x > 600) {
          boxX = Math.min(1000 - boxW - 10, pos.x - 24);
          boxY = pos.y + 26;
        } else {
          boxX = pos.x + 28;
          boxY = pos.y - boxH / 2;
        }
      } else if (slot.role === 'C' || pos.y < 235) {
        boxX = pos.x - boxW / 2;
        boxY = Math.max(108, pos.y - boxH - 26);
      } else if (slot.role === 'G' || slot.role === 'F' || pos.y > 495) {
        // Spread lower rail callouts horizontally outward so -G & -F sit cleanly side-by-side above CA_ box
        const railSpread = pos.x <= avgRailX ? -18 : 18;
        boxX = pos.x - boxW / 2 + railSpread;
        boxY = pos.y + 28;
      } else if (pos.x < 460) {
        boxX = Math.max(8, pos.x - boxW - 26);
        boxY = pos.y - boxH / 2;
      } else {
        boxX = Math.min(1000 - boxW - 8, pos.x + 26);
        boxY = pos.y - boxH / 2;
      }

      boxX = Math.max(6, Math.min(1000 - boxW - 6, boxX));
      boxY = Math.max(108, Math.min(730 - boxH, boxY));

      const alertHex = stat?.alert.color ?? '#94A3B8';
      boxes.push({
        id: `box-${slot.id}`,
        slotId: slot.id,
        anchorX: pos.x,
        anchorY: pos.y,
        boxX,
        boxY,
        boxW,
        boxH,
        lines,
        fill: getBoxFillFromAlertColor(alertHex, Boolean(stat)),
        stroke: slot.id === selectedSlotId ? '#0284C7' : '#0F172A',
        isTiltmeter: slot.instrumentType === 'tiltmeter',
        isSelected: slot.id === selectedSlotId,
      });
    }

    const iconObstacles = visibleSlots
      .map((s) => slotCoordsPx.get(s.id))
      .filter((p): p is { x: number; y: number } => Boolean(p))
      .map((p) => ({
        x: p.x - 24,
        y: p.y - 24,
        w: 48,
        h: 48,
      }));

    const clampBox = (b: PlacedCalloutBox) => {
      b.boxX = Math.max(6, Math.min(1000 - b.boxW - 6, b.boxX));
      b.boxY = Math.max(108, Math.min(730 - b.boxH, b.boxY));
    };

    // 28-pass obstacle-aware 2D collision solver
    for (let pass = 0; pass < 28; pass++) {
      // 1) Push apart callout-vs-callout
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const { ox, oy } = rectsOverlap(
            a.boxX,
            a.boxY,
            a.boxW,
            a.boxH,
            b.boxX,
            b.boxY,
            b.boxW,
            b.boxH,
            7
          );
          if (ox > 0 && oy > 0) {
            if (oy <= ox) {
              const push = oy / 2 + 2;
              if (a.boxY <= b.boxY) {
                a.boxY -= push;
                b.boxY += push;
              } else {
                b.boxY -= push;
                a.boxY += push;
              }
            } else {
              const push = ox / 2 + 2;
              if (a.boxX <= b.boxX) {
                a.boxX -= push;
                b.boxX += push;
              } else {
                b.boxX -= push;
                a.boxX += push;
              }
            }
            clampBox(a);
            clampBox(b);
          }
        }
      }

      // 2) Push callouts cleanly out of fixed chord/convergence/cant boxes
      for (const a of boxes) {
        for (const c of chordBoxes) {
          const { ox, oy } = rectsOverlap(
            a.boxX,
            a.boxY,
            a.boxW,
            a.boxH,
            c.boxX,
            c.boxY,
            c.boxW,
            c.boxH,
            7
          );
          if (ox > 0 && oy > 0) {
            if (oy <= ox) {
              const aCenterY = a.boxY + a.boxH / 2;
              const cCenterY = c.boxY + c.boxH / 2;
              a.boxY += aCenterY <= cCenterY ? -(oy + 3) : oy + 3;
            } else {
              const aCenterX = a.boxX + a.boxW / 2;
              const cCenterX = c.boxX + c.boxW / 2;
              a.boxX += aCenterX <= cCenterX ? -(ox + 3) : ox + 3;
            }
            clampBox(a);
          }
        }

        // 3) Push callouts off prism target circles & tiltmeter housings
        for (const ic of iconObstacles) {
          const { ox, oy } = rectsOverlap(
            a.boxX,
            a.boxY,
            a.boxW,
            a.boxH,
            ic.x,
            ic.y,
            ic.w,
            ic.h,
            3
          );
          if (ox > 0 && oy > 0) {
            if (oy <= ox) {
              const aCenterY = a.boxY + a.boxH / 2;
              const iCenterY = ic.y + ic.h / 2;
              a.boxY += aCenterY <= iCenterY ? -(oy + 2) : oy + 2;
            } else {
              const aCenterX = a.boxX + a.boxW / 2;
              const iCenterX = ic.x + ic.w / 2;
              a.boxX += aCenterX <= iCenterX ? -(ox + 2) : ox + 2;
            }
            clampBox(a);
          }
        }
      }
    }

    return boxes;
  }, [
    visibleSlots,
    slotCoordsPx,
    instrumentStatusById,
    showDeltaValues,
    selectedSlotId,
    chordBoxes,
    railCenterXs,
  ]);

  const clientToPercent = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const xPct = Math.max(4, Math.min(96, ((clientX - rect.left) / rect.width) * 100));
    // Map vertical click against the 760px cross-section coordinate basis inside the 810px viewBox
    const svgY = ((clientY - rect.top) / rect.height) * 810;
    const yPct = Math.max(15, Math.min(88, (svgY / 760) * 100));
    return { xPct, yPct };
  };

  const tunnelHeader =
    tunnel?.headerTitle?.trim() || tunnel?.name || 'Tunnel Bore';

  return (
    <div className="w-full rounded-xl border border-slate-200 bg-white overflow-hidden">
      <svg
        ref={svgRef}
        id={svgId}
        viewBox="0 0 1000 810"
        className={`w-full h-auto block select-none ${
          placeMode ? 'cursor-crosshair' : draggingSlotId ? 'cursor-grabbing' : 'cursor-default'
        }`}
        onPointerMove={(e) => {
          if (!draggingSlotId || !onMoveSlot) return;
          dragMovedRef.current = true;
          const pt = clientToPercent(e.clientX, e.clientY);
          if (pt) onMoveSlot(draggingSlotId, pt.xPct, pt.yPct);
        }}
        onPointerUp={(e) => {
          if (draggingSlotId) {
            setDraggingSlotId(null);
            return;
          }
          if (placeMode && onPlaceSlotAt) {
            const pt = clientToPercent(e.clientX, e.clientY);
            if (pt) onPlaceSlotAt(pt.xPct, pt.yPct);
          }
        }}
        onPointerLeave={() => {
          if (draggingSlotId) setDraggingSlotId(null);
        }}
      >
        {/* Clean paper white background */}
        <rect x={0} y={0} width={1000} height={810} fill="#FFFFFF" />

        {/* Optional Company Logo top-right */}
        {logoDataUrl && (
          <image
            href={logoDataUrl}
            x={820}
            y={14}
            width={160}
            height={56}
            preserveAspectRatio="xMaxYMin meet"
          />
        )}

        {/* Editable Tunnel Header + Chainage + View Direction */}
        <text
          x={500}
          y={34}
          textAnchor="middle"
          fill="#0F296B"
          fontSize="24"
          fontWeight="700"
          textDecoration="underline"
          fontFamily="Segoe UI, Arial, sans-serif"
        >
          {tunnelHeader}
        </text>
        <text
          x={500}
          y={62}
          textAnchor="middle"
          fill="#0F296B"
          fontSize="22"
          fontWeight="700"
          textDecoration="underline"
          fontFamily="Segoe UI, Arial, sans-serif"
        >
          {section.chainageLabel}
        </text>
        <text
          x={500}
          y={94}
          textAnchor="middle"
          fill="#1E293B"
          fontSize="17.5"
          fontWeight="500"
          fontFamily="Segoe UI, Arial, sans-serif"
        >
          {section.viewDirection || 'Viewed Looking South'}
          {section.sideADirection === 'right' ? ' · Side A Right' : ''}
        </text>

        {/* Outer Cast-Iron / Segmental Tunnel Lining Ring */}
        <g>
          {/* Outer concrete/cast-iron shell */}
          <path
            d="M 118 552 A 382 355 0 1 1 882 552 L 882 586 L 118 586 Z"
            fill="#64748B"
            stroke="#475569"
            strokeWidth="2"
          />
          {/* Inner segmental rings */}
          <path
            d="M 142 542 A 358 332 0 1 1 858 542 L 858 566 L 142 566 Z"
            fill="#94A3B8"
            stroke="#475569"
            strokeWidth="1.5"
          />
          {/* Inner white tunnel bore opening */}
          <path
            d="M 178 525 A 322 294 0 1 1 822 525 L 822 548 L 178 548 Z"
            fill="#FFFFFF"
            stroke="#64748B"
            strokeWidth="2"
          />

          {/* Subtle radial segment lines along arch */}
          {[25, 50, 75, 105, 130, 155].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            const cx = 500;
            const cy = 485;
            const x1 = cx - Math.cos(rad) * 322;
            const y1 = cy - Math.sin(rad) * 294;
            const x2 = cx - Math.cos(rad) * 380;
            const y2 = cy - Math.sin(rad) * 352;
            return (
              <line
                key={deg}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="#475569"
                strokeWidth="1.2"
                opacity="0.55"
              />
            );
          })}

          {/* Invert base concrete slab */}
          <rect
            x={section.profileType === 'tunnel' ? 275 : 142}
            y={522}
            width={section.profileType === 'tunnel' ? 450 : 716}
            height={66}
            fill="#78716C"
            stroke="#44403C"
            strokeWidth="1.5"
          />

          {/* Trackbed / Sleepers & Steel Rails */}
          <rect
            x={railCenterXs[0] - 58}
            y={520}
            width={railCenterXs[1] - railCenterXs[0] + 116}
            height={28}
            fill="#475569"
          />
          {railCenterXs.map((rx, idx) => (
            <g key={idx}>
              {/* Ballast/sleeper shoulder */}
              <rect
                x={rx - 22}
                y={524}
                width={44}
                height={18}
                fill="#334155"
              />
              {/* Steel Rail T-profile */}
              <rect x={rx - 6} y={508} width={12} height={22} fill="#CBD5E1" stroke="#334155" strokeWidth="1" />
              <rect x={rx - 10} y={505} width={20} height={5} fill="#E2E8F0" stroke="#334155" strokeWidth="1" />
            </g>
          ))}

          {/* Platform Right Deck (matching image_d35db62e) */}
          {section.profileType === 'platform_right' && (
            <g>
              <rect
                x={418}
                y={476}
                width={422}
                height={48}
                fill="#57534E"
                stroke="#292524"
                strokeWidth="1.5"
              />
              <polygon
                points="418,476 446,456 842,456 842,476"
                fill="#78716C"
                stroke="#44403C"
                strokeWidth="1.5"
              />
              {/* Yellow safety tactile strip */}
              <polygon
                points="428,476 454,456 468,456 442,476"
                fill="#FACC15"
              />
            </g>
          )}

          {/* Platform Left Deck (matching image_65525bf0) */}
          {section.profileType === 'platform_left' && (
            <g>
              <rect
                x={160}
                y={476}
                width={422}
                height={48}
                fill="#57534E"
                stroke="#292524"
                strokeWidth="1.5"
              />
              <polygon
                points="158,476 158,456 554,456 582,476"
                fill="#78716C"
                stroke="#44403C"
                strokeWidth="1.5"
              />
              {/* Yellow safety tactile strip */}
              <polygon
                points="558,476 532,456 546,456 572,476"
                fill="#FACC15"
              />
            </g>
          )}
        </g>

        {/* Convergence Chord Lines */}
        {section.chords.map((chord) => {
          const p1 = slotCoordsPx.get(chord.fromSlotId);
          const p2 = slotCoordsPx.get(chord.toSlotId);
          if (!p1 || !p2) return null;

          return (
            <line
              key={chord.id}
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke="#6D28D9"
              strokeWidth={chord.mode === 'cant' ? 1.2 : 1.15}
              strokeDasharray={chord.mode === 'cant' ? '3 2' : undefined}
              opacity="0.72"
            />
          );
        })}

        {/* Collision-free Convergence / DiffX / Cant Boxes */}
        {showConvergenceBoxes &&
          chordBoxes.map((cb) => {
            const cx = cb.boxX + cb.boxW / 2;
            const cy = cb.boxY + cb.boxH / 2;
            return (
              <g key={`cbox-${cb.id}`}>
                <rect
                  x={cb.boxX}
                  y={cb.boxY}
                  width={cb.boxW}
                  height={cb.boxH}
                  fill={cb.fill}
                  stroke="#0F172A"
                  strokeWidth="1"
                  rx="2"
                />
                <text
                  x={cx}
                  y={cy - 3}
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize="11"
                  fontWeight="700"
                  fontFamily="Segoe UI, Arial, sans-serif"
                >
                  {cb.label}
                </text>
                <text
                  x={cx}
                  y={cy + 10.5}
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="Consolas, monospace"
                >
                  {cb.subLabel}
                </text>
              </g>
            );
          })}

        {/* Leader lines from Slots to non-overlapping Callout Boxes */}
        {calloutBoxes.map((b) => (
          <line
            key={`ldr-${b.id}`}
            x1={b.anchorX}
            y1={b.anchorY}
            x2={b.boxX + b.boxW / 2}
            y2={b.boxY + b.boxH / 2}
            stroke={b.isTiltmeter ? '#0284C7' : '#64748B'}
            strokeWidth="1"
            strokeDasharray={b.isTiltmeter ? '3 2' : undefined}
            opacity="0.55"
          />
        ))}

        {/* Instrument Icons (Prism vs Tiltmeter DISTINCT graphics) */}
        {visibleSlots.map((slot) => {
          const pos = slotCoordsPx.get(slot.id);
          if (!pos) return null;
          const stat = slot.instrumentId
            ? instrumentStatusById.get(slot.instrumentId)
            : undefined;
          const alertColor = stat?.alert.color ?? '#94A3B8';
          const isSel = slot.id === selectedSlotId;

          const startDrag = (e: React.PointerEvent) => {
            e.stopPropagation();
            dragMovedRef.current = false;
            if (onMoveSlot) {
              setDraggingSlotId(slot.id);
            }
          };

          const handleClick = (e: React.MouseEvent) => {
            e.stopPropagation();
            if (!dragMovedRef.current && onSelectSlot) {
              onSelectSlot(slot.id);
            }
          };

          if (slot.instrumentType === 'prism') {
            return (
              <g
                key={slot.id}
                transform={`translate(${pos.x}, ${pos.y})`}
                className="cursor-pointer"
                onPointerDown={startDrag}
                onClick={handleClick}
              >
                {/* Red / Selection target circle */}
                <circle
                  r={isSel ? 23 : 20}
                  fill="none"
                  stroke={isSel ? '#0284C7' : '#DC2626'}
                  strokeWidth={isSel ? 3.2 : 2.4}
                />
                {/* Optical Prism dot */}
                <circle
                  r={8.5}
                  fill={alertColor}
                  stroke="#0F172A"
                  strokeWidth="1.8"
                />
                <circle r={2.5} fill="#FFFFFF" opacity="0.7" cx={-2} cy={-2} />
              </g>
            );
          }

          // Tiltmeter DISTINCT rectangular MEMS tilt sensor icon
          return (
            <g
              key={slot.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              className="cursor-pointer"
              onPointerDown={startDrag}
              onClick={handleClick}
            >
              {/* Sensor mounting halo when selected */}
              {isSel && (
                <rect
                  x={-18}
                  y={-15}
                  width={36}
                  height={30}
                  rx="6"
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth="3"
                />
              )}
              {/* Top lug */}
              <rect
                x={-5}
                y={-14}
                width={10}
                height={5}
                rx="1.5"
                fill="#1E293B"
              />
              {/* MEMS Tilt Sensor Housing */}
              <rect
                x={-13}
                y={-10}
                width={26}
                height={20}
                rx="4"
                fill={alertColor}
                stroke="#0F172A"
                strokeWidth="2"
              />
              {/* Spirit-level tilt bar inside housing */}
              <line
                x1={-8}
                y1={0}
                x2={8}
                y2={0}
                stroke="#0F172A"
                strokeWidth="2"
              />
              <circle cx={0} cy={0} r={2.5} fill="#FFFFFF" stroke="#0F172A" strokeWidth="1" />
            </g>
          );
        })}

        {/* Non-Overlapping Instrument Callout Boxes */}
        {calloutBoxes.map((b) => (
          <g
            key={b.id}
            className="cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onSelectSlot?.(b.slotId);
            }}
          >
            <rect
              x={b.boxX}
              y={b.boxY}
              width={b.boxW}
              height={b.boxH}
              fill={b.fill}
              stroke={b.stroke}
              strokeWidth={b.isSelected ? 2.4 : 1.1}
              rx={b.isTiltmeter ? 5 : 2}
            />
            {b.isTiltmeter && (
              <rect
                x={b.boxX}
                y={b.boxY}
                width={b.boxW}
                height={4}
                fill="#0284C7"
                rx="2"
              />
            )}
            {b.lines.map((line, i) => (
              <text
                key={i}
                x={b.boxX + 6}
                y={b.boxY + 14.5 + i * 15.5}
                fill="#0F172A"
                fontSize={i === 0 ? '11.5' : '11'}
                fontWeight={i === 0 ? '700' : '600'}
                fontFamily={i === 0 ? 'Segoe UI, Arial, sans-serif' : 'Consolas, monospace'}
              >
                {line}
              </text>
            ))}
          </g>
        ))}

        {/* Bottom Legend & Coordinate Triad */}
        <g>
          <text
            x={500}
            y={766}
            textAnchor="middle"
            fill="#1E293B"
            fontSize="14"
            fontWeight="600"
            textDecoration="underline"
            fontFamily="Segoe UI, Arial, sans-serif"
          >
            Differential/Convergence Movement:
          </text>
          <text
            x={500}
            y={792}
            textAnchor="middle"
            fill="#1E293B"
            fontSize="14"
            fontWeight="500"
            fontFamily="Segoe UI, Arial, sans-serif"
          >
            +ve = expansion , -ve = contraction
          </text>
        </g>

        {/* Bottom-Right Coordinate System Triad (+Z up, +X left, +Y out) */}
        <g transform="translate(955, 742)">
          {/* +Z Up */}
          <line x1={0} y1={0} x2={0} y2={-62} stroke="#0F172A" strokeWidth="1.5" />
          <polygon points="0,-68 -4,-58 4,-58" fill="#0F172A" />
          <text x={-18} y={-56} fontSize="14" fontWeight="700" fill="#0F172A">
            +Z
          </text>

          {/* +X Left */}
          <line x1={0} y1={0} x2={-66} y2={0} stroke="#0F172A" strokeWidth="1.5" />
          <polygon points="-72,0 -62,-4 -62,4" fill="#0F172A" />
          <text x={-96} y={4} fontSize="14" fontWeight="700" fill="#0F172A">
            +X
          </text>

          {/* +Y Forward/South */}
          <line x1={0} y1={0} x2={-34} y2={46} stroke="#0F172A" strokeWidth="1.5" />
          <polygon points="-38,51 -35,40 -28,45" fill="#0F172A" />
          <text x={-62} y={56} fontSize="14" fontWeight="700" fill="#0F172A">
            +Y
          </text>
        </g>
      </svg>
    </div>
  );
}

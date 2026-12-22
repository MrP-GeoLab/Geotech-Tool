import * as XLSX from 'xlsx';
import {
  TunnelAlertThreshold,
  TunnelConvergenceChord,
  TunnelCrossSectionSlot,
  TunnelInstrument,
  TunnelInstrumentType,
  TunnelMonitoringProjectData,
  TunnelProfileType,
  TunnelReadingValue,
  TunnelSection,
  TunnelSectionRole,
  TunnelSurveyEpoch,
  TunnelTube,
} from '../types/extensometer';
import { roundPrecision } from './calculations';
import { ExportResult, saveOrShareFile } from './fileExport';

function sortEpochsChronologically(
  epochs: TunnelSurveyEpoch[]
): TunnelSurveyEpoch[] {
  return [...epochs].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
}

export const DEFAULT_TUNNEL_ALERTS: TunnelAlertThreshold[] = [
  {
    id: 'trig-nominal',
    label: 'Nominal (Green)',
    thresholdMm: 0,
    tiltThresholdMmPerM: 0,
    color: '#22C55E',
  },
  {
    id: 'trig-amber',
    label: 'Amber Trigger',
    thresholdMm: 2.0,
    tiltThresholdMmPerM: 0.3,
    color: '#F59E0B',
  },
  {
    id: 'trig-red',
    label: 'Red Action',
    thresholdMm: 5.0,
    tiltThresholdMmPerM: 0.8,
    color: '#EF4444',
  },
];

export const TUNNEL_TUBE_COLORS = [
  '#0284C7',
  '#7C3AED',
  '#0D9488',
  '#EA580C',
  '#DB2777',
];

export function createDefaultTunnelData(): TunnelMonitoringProjectData {
  return {
    tunnels: [],
    sections: [],
    instruments: [],
    epochs: [],
    instrumentationFilter: 'both',
    alerts: DEFAULT_TUNNEL_ALERTS.map((a) => ({ ...a })),
    showDeltaValuesOnSketch: true,
    showConvergenceBoxesOnSketch: true,
    useCustomLogo: true,
    customLogoDataUrl: null,
  };
}

export interface ParsedPointRoleResult {
  sectionCode: string;
  role: TunnelSectionRole;
  instrumentType: TunnelInstrumentType;
  linkedPrismRole?: TunnelSectionRole;
  chainageM: number;
  inferredProfileType: TunnelProfileType;
}

const VALID_ROLES = new Set<string>(['A', 'B', 'C', 'D', 'E', 'F', 'G']);

/**
 * Recognizes point IDs such as:
 * - "N2PP050-A" .. "N2PP050-G" -> sectionCode="N2PP050", role="A".."G", prism
 * - "CH058_C" or "SEC120-B" -> sectionCode, role
 * - "N2PP050-A-T1" / "N2PP050-TA" / "N2PP050-T1" -> tiltmeter
 */
export function parseTunnelPointRole(rawPointId: string): ParsedPointRoleResult | null {
  const clean = rawPointId.trim().toUpperCase();
  if (!clean) return null;

  const extractChainage = (code: string): number => {
    const m = code.match(/(\d+(?:\.\d+)?)\s*$/);
    if (m) return Number(m[1]);
    const anyNum = code.match(/(\d+(?:\.\d+)?)/g);
    if (anyNum && anyNum.length > 0) return Number(anyNum[anyNum.length - 1]);
    return 0;
  };

  const inferProfile = (code: string): TunnelProfileType => {
    if (/PP|PLAT/i.test(code)) {
      // N2PP... northbound vs N1PP... southbound convention, user can adjust anytime
      if (/^N2/i.test(code) || /R$/i.test(code)) return 'platform_right';
      return 'platform_left';
    }
    return 'tunnel';
  };

  // Pattern 1: <SECTION>-<ROLE>-T<N> (e.g. N2PP050-A-T1)
  const prismLinkedTilt = clean.match(/^(.+?)[-_]([A-G])[-_](T\d*|TILT\d*)$/i);
  if (prismLinkedTilt) {
    const sectionCode = prismLinkedTilt[1];
    const role = prismLinkedTilt[2].toUpperCase() as TunnelSectionRole;
    return {
      sectionCode,
      role,
      instrumentType: 'tiltmeter',
      linkedPrismRole: role,
      chainageM: extractChainage(sectionCode),
      inferredProfileType: inferProfile(sectionCode),
    };
  }

  // Pattern 2: <SECTION>-T<ROLE or N> (e.g. N2PP050-TA or N2PP050-T1)
  const tiltSuffix = clean.match(/^(.+?)[-_](?:TILT[-_]?)?T([A-G]|\d+)$/i);
  if (tiltSuffix) {
    const sectionCode = tiltSuffix[1];
    const tail = tiltSuffix[2].toUpperCase();
    const role: TunnelSectionRole = VALID_ROLES.has(tail)
      ? (tail as TunnelSectionRole)
      : tail === '1'
      ? 'A'
      : tail === '2'
      ? 'E'
      : 'CUSTOM';
    return {
      sectionCode,
      role,
      instrumentType: 'tiltmeter',
      linkedPrismRole: role !== 'CUSTOM' ? role : undefined,
      chainageM: extractChainage(sectionCode),
      inferredProfileType: inferProfile(sectionCode),
    };
  }

  // Pattern 3: <SECTION>-<A..G> (e.g. N2PP050-A, CH050-G, S100_C)
  const prismMatch = clean.match(/^(.+?)[-_]([A-G])$/i);
  if (prismMatch) {
    const sectionCode = prismMatch[1];
    const role = prismMatch[2].toUpperCase() as TunnelSectionRole;
    return {
      sectionCode,
      role,
      instrumentType: 'prism',
      chainageM: extractChainage(sectionCode),
      inferredProfileType: inferProfile(sectionCode),
    };
  }

  return null;
}

/**
 * Canonical cross-section SVG placement in % (0..100 across 1000x760 canvas)
 * modeled directly on Northern Line Platform Right / Platform Left / Running Tunnel sketches.
 */
export function getCanonicalSlotCoords(
  role: TunnelSectionRole,
  profileType: TunnelProfileType,
  instrumentType: TunnelInstrumentType,
  existingSlots: TunnelCrossSectionSlot[] = [],
  sideADirection: 'left' | 'right' = 'left'
): { xPct: number; yPct: number } {
  const railLeft =
    profileType === 'platform_right'
      ? { xPct: 24.5, yPct: 68.0 }
      : profileType === 'platform_left'
      ? { xPct: 62.5, yPct: 68.0 }
      : { xPct: 42.0, yPct: 68.0 };
  const railRight =
    profileType === 'platform_right'
      ? { xPct: 37.5, yPct: 68.0 }
      : profileType === 'platform_left'
      ? { xPct: 74.5, yPct: 68.0 }
      : { xPct: 58.0, yPct: 68.0 };

  const prismPositionsLeft: Record<TunnelSectionRole, { xPct: number; yPct: number }> = {
    C: { xPct: 50.0, yPct: 27.6 },
    B: { xPct: 25.4, yPct: 37.4 },
    D: { xPct: 73.6, yPct: 37.4 },
    A: { xPct: 14.8, yPct: 59.0 },
    E: { xPct: 83.2, yPct: 59.0 },
    G: railLeft,
    F: railRight,
    CUSTOM: { xPct: 50.0, yPct: 50.0 },
  };

  const prismPositionsRight: Record<TunnelSectionRole, { xPct: number; yPct: number }> = {
    C: { xPct: 50.0, yPct: 27.6 },
    B: { xPct: 73.6, yPct: 37.4 },
    D: { xPct: 25.4, yPct: 37.4 },
    A: { xPct: 83.2, yPct: 59.0 },
    E: { xPct: 14.8, yPct: 59.0 },
    G: railRight,
    F: railLeft,
    CUSTOM: { xPct: 50.0, yPct: 50.0 },
  };

  const map = sideADirection === 'right' ? prismPositionsRight : prismPositionsLeft;
  const base = map[role] ?? map.CUSTOM;
  let xPct = base.xPct;
  let yPct = base.yPct;

  // Offset tiltmeter clearly beside its matching prism so icons & callouts never overlap
  if (instrumentType === 'tiltmeter') {
    const isLeftSide = xPct < 45;
    const isRightSide = xPct > 55;
    const dx = isLeftSide ? 4.4 : isRightSide ? -4.4 : 6.2;
    const dy = yPct < 45 ? 5.2 : -6.2;
    xPct = Math.max(8, Math.min(92, xPct + dx));
    yPct = Math.max(14, Math.min(82, yPct + dy));
  }

  // Anti-overlap check against existing slots on the same section
  const isNearExisting = (cx: number, cy: number) =>
    existingSlots.some((s) => Math.hypot(s.xPct - cx, s.yPct - cy) < 4.8);

  if (isNearExisting(xPct, yPct)) {
    const nudges = [
      { dx: 5.2, dy: 0 },
      { dx: -5.2, dy: 0 },
      { dx: 0, dy: -5.5 },
      { dx: 0, dy: 5.5 },
      { dx: 6.5, dy: -5.5 },
      { dx: -6.5, dy: 5.5 },
    ];
    for (const n of nudges) {
      const tx = Math.max(8, Math.min(92, xPct + n.dx));
      const ty = Math.max(14, Math.min(82, yPct + n.dy));
      if (!isNearExisting(tx, ty)) {
        xPct = tx;
        yPct = ty;
        break;
      }
    }
  }

  return { xPct, yPct };
}

export function buildDefaultChordsForSection(
  sectionCode: string,
  slots: TunnelCrossSectionSlot[]
): TunnelConvergenceChord[] {
  const prismSlotByRole = new Map<TunnelSectionRole, TunnelCrossSectionSlot>();
  for (const s of slots) {
    if (s.instrumentType === 'prism' && s.role && s.role !== 'CUSTOM') {
      prismSlotByRole.set(s.role, s);
    }
  }

  const pairs: Array<{
    from: TunnelSectionRole;
    to: TunnelSectionRole;
    mode: TunnelConvergenceChord['mode'];
    label: string;
  }> = [
    { from: 'B', to: 'C', mode: 'diffX', label: `Diff_${sectionCode}_B-C` },
    { from: 'D', to: 'C', mode: 'diffX', label: `Diff_${sectionCode}_D-C` },
    { from: 'B', to: 'D', mode: 'diffX', label: `Diff_${sectionCode}_B-D` },
    { from: 'A', to: 'E', mode: 'diffX', label: `Diff_${sectionCode}_A-E` },
    { from: 'G', to: 'C', mode: 'chord3d', label: `${sectionCode}_G-C` },
    { from: 'F', to: 'C', mode: 'chord3d', label: `${sectionCode}_F-C` },
    { from: 'G', to: 'F', mode: 'cant', label: `CA_${sectionCode}` },
  ];

  const chords: TunnelConvergenceChord[] = [];
  for (const p of pairs) {
    const sFrom = prismSlotByRole.get(p.from);
    const sTo = prismSlotByRole.get(p.to);
    if (sFrom && sTo) {
      chords.push({
        id: `chord-${sectionCode}-${p.from}-${p.to}-${p.mode}`,
        label: p.label,
        fromSlotId: sFrom.id,
        toSlotId: sTo.id,
        mode: p.mode,
      });
    }
  }
  return chords;
}

/**
 * Re-aligns canonical A-G prism/tiltmeter slot coordinates when profileType or sideADirection changes
 * while preserving instrument links.
 */
export function applyProfileLayoutToSection(
  section: TunnelSection,
  nextProfile: TunnelProfileType,
  nextSideA: 'left' | 'right' = section.sideADirection ?? 'left'
): TunnelSection {
  const placed: TunnelCrossSectionSlot[] = [];
  const nextSlots = section.slots.map((slot) => {
    if (slot.role && slot.role !== 'CUSTOM') {
      const coords = getCanonicalSlotCoords(
        slot.role,
        nextProfile,
        slot.instrumentType,
        placed,
        nextSideA
      );
      const updated: TunnelCrossSectionSlot = {
        ...slot,
        xPct: coords.xPct,
        yPct: coords.yPct,
      };
      placed.push(updated);
      return updated;
    }
    // Mirror manual CUSTOM slots horizontally if sideADirection flipped
    const flippedX =
      nextSideA !== (section.sideADirection ?? 'left')
        ? roundPrecision(100 - slot.xPct, 1)
        : slot.xPct;
    const updated = { ...slot, xPct: flippedX };
    placed.push(updated);
    return updated;
  });

  return {
    ...section,
    profileType: nextProfile,
    sideADirection: nextSideA,
    slots: nextSlots,
  };
}

/**
 * Generates standard A..G prism template slots (and auto-links unassigned prisms if provided)
 * in the chosen direction (Side A Left or Side A Right).
 */
export function autoPopulateSectionSlotsByDirection(
  section: TunnelSection,
  sideADirection: 'left' | 'right',
  availablePrisms: TunnelInstrument[]
): TunnelSection {
  const rolesOrder: TunnelSectionRole[] = ['A', 'B', 'C', 'D', 'E', 'G', 'F'];
  const existingByRole = new Map<TunnelSectionRole, TunnelCrossSectionSlot>();
  for (const sl of section.slots) {
    if (sl.instrumentType === 'prism' && sl.role && sl.role !== 'CUSTOM') {
      existingByRole.set(sl.role, sl);
    }
  }

  const placed: TunnelCrossSectionSlot[] = section.slots.filter(
    (s) => s.instrumentType === 'tiltmeter'
  );
  let prismCursor = 0;

  for (const role of rolesOrder) {
    const existing = existingByRole.get(role);
    const coords = getCanonicalSlotCoords(
      role,
      section.profileType,
      'prism',
      placed,
      sideADirection
    );
    if (existing) {
      placed.push({ ...existing, xPct: coords.xPct, yPct: coords.yPct });
    } else {
      const inst = availablePrisms[prismCursor];
      if (inst) prismCursor++;
      placed.push({
        id: `slot-${crypto.randomUUID().slice(0, 8)}`,
        instrumentType: 'prism',
        instrumentId: inst?.id,
        role,
        xPct: coords.xPct,
        yPct: coords.yPct,
        label: inst?.pointId ?? `${section.sectionCode}-${role}`,
      });
    }
  }

  const chords =
    section.chords.length > 0
      ? section.chords
      : buildDefaultChordsForSection(section.sectionCode, placed);

  return {
    ...section,
    sideADirection,
    slots: placed,
    chords,
  };
}

export interface TunnelAlertEvaluation {
  label: string;
  color: string;
  severityIndex: number; // 0 = nominal/green, 1 = amber, 2+ = red/alarm
}

export function evaluateTunnelAlert(
  absMaxMm: number | null,
  absTiltMmPerM: number | null,
  alerts: TunnelAlertThreshold[]
): TunnelAlertEvaluation {
  const sorted = [...(alerts.length > 0 ? alerts : DEFAULT_TUNNEL_ALERTS)].sort(
    (a, b) => a.thresholdMm - b.thresholdMm
  );
  let matched = sorted[0];
  let matchedIdx = 0;

  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];
    const hitDisp = absMaxMm !== null && absMaxMm >= t.thresholdMm;
    const hitTilt =
      absTiltMmPerM !== null &&
      t.tiltThresholdMmPerM !== undefined &&
      absTiltMmPerM >= t.tiltThresholdMmPerM;
    if (hitDisp || hitTilt) {
      matched = t;
      matchedIdx = i;
    }
  }

  return {
    label: matched.label,
    color: matched.color,
    severityIndex: matchedIdx,
  };
}

export type TunnelSectionKind = 'full' | 'track_only';

export function getTunnelSectionKind(
  section: TunnelSection,
  instruments: TunnelInstrument[] = []
): TunnelSectionKind {
  const instMap = new Map<string, TunnelInstrument>();
  for (const inst of instruments) instMap.set(inst.id, inst);

  const rolesSeen = new Set<TunnelSectionRole>();
  let hasTiltmeter = false;

  for (const slot of section.slots) {
    if (slot.instrumentType === 'tiltmeter') {
      hasTiltmeter = true;
    }
    const inst = slot.instrumentId ? instMap.get(slot.instrumentId) : undefined;
    const role = slot.role ?? inst?.role ?? 'CUSTOM';
    if (inst?.instrumentType === 'tiltmeter') hasTiltmeter = true;
    rolesSeen.add(role);
  }

  for (const inst of instruments) {
    if (inst.sectionId === section.id) {
      if (inst.instrumentType === 'tiltmeter') hasTiltmeter = true;
      if (inst.role) rolesSeen.add(inst.role);
    }
  }

  if (hasTiltmeter) return 'full';
  if (
    rolesSeen.has('A') ||
    rolesSeen.has('B') ||
    rolesSeen.has('C') ||
    rolesSeen.has('D') ||
    rolesSeen.has('E') ||
    rolesSeen.has('CUSTOM')
  ) {
    return 'full';
  }
  if (rolesSeen.has('F') || rolesSeen.has('G')) {
    return 'track_only';
  }
  return 'full';
}

export interface ComputedInstrumentStatus {
  instrument: TunnelInstrument;
  base: TunnelReadingValue | null;
  current: TunnelReadingValue | null;
  previous: TunnelReadingValue | null;
  missingNote?: string;
  /** Local 3D world position relative to project origin if base coordinates exist */
  worldPos?: { x: number; y: number; z: number } | null;
  dxMm: number | null;
  dyMm: number | null;
  dzMm: number | null;
  disp3dMm: number | null;
  dTiltAMmPerM: number | null;
  dTiltBMmPerM: number | null;
  tiltEquivMm: number | null;
  alert: TunnelAlertEvaluation;
}

export interface ComputedChordDelta {
  chord: TunnelConvergenceChord;
  fromPointId: string;
  toPointId: string;
  deltaMm: number | null;
  alert: TunnelAlertEvaluation;
}

export interface ComputedTunnelSectionState {
  section: TunnelSection;
  tunnel: TunnelTube | null;
  sectionKind: TunnelSectionKind;
  /** Reference line point derived from track prisms F & G (midpoint of F & G) */
  trackRef: {
    x: number;
    y: number;
    z: number;
    yawRad: number;
    alongBoreM: number;
    hasTrackPrisms: boolean;
    hasCoords: boolean;
  };
  /** Resolved local 3D ring center placement derived from the F & G reference line */
  worldCenter: { x: number; y: number; z: number; yawRad: number };
  instrumentStatusById: Map<string, ComputedInstrumentStatus>;
  chordDeltas: ComputedChordDelta[];
  maxSectionDispMm: number | null;
  worstAlert: TunnelAlertEvaluation;
}

export interface TunnelMonitoringComputedState {
  sortedEpochs: TunnelSurveyEpoch[];
  baselineEpoch: TunnelSurveyEpoch | null;
  selectedEpoch: TunnelSurveyEpoch | null;
  previousEpoch: TunnelSurveyEpoch | null;
  instrumentStatusById: Map<string, ComputedInstrumentStatus>;
  sectionStates: ComputedTunnelSectionState[];
}

export function computeTunnelMonitoringState(
  data: TunnelMonitoringProjectData,
  selectedEpochId?: string | null
): TunnelMonitoringComputedState {
  const sortedEpochs = sortEpochsChronologically(data.epochs);
  const baselineEpoch =
    sortedEpochs.find((e) => e.id === data.baselineEpochId) ??
    sortedEpochs[0] ??
    null;

  const selectedEpoch =
    (selectedEpochId
      ? sortedEpochs.find((e) => e.id === selectedEpochId)
      : null) ??
    sortedEpochs[sortedEpochs.length - 1] ??
    null;

  const selectedIdx = selectedEpoch
    ? sortedEpochs.findIndex((e) => e.id === selectedEpoch.id)
    : -1;
  const previousEpoch =
    selectedIdx > 0 ? sortedEpochs[selectedIdx - 1] : null;

  const alerts =
    data.alerts && data.alerts.length > 0 ? data.alerts : DEFAULT_TUNNEL_ALERTS;

  const instrumentStatusById = new Map<string, ComputedInstrumentStatus>();

  for (const inst of data.instruments) {
    const baseEpochRead = baselineEpoch
      ? baselineEpoch.readingsByInstrumentId[inst.id] ?? null
      : null;

    const base: TunnelReadingValue | null = {
      x: baseEpochRead?.x ?? inst.baseX ?? null,
      y: baseEpochRead?.y ?? inst.baseY ?? null,
      z: baseEpochRead?.z ?? inst.baseZ ?? null,
      tiltA: baseEpochRead?.tiltA ?? inst.baseTiltA ?? null,
      tiltB: baseEpochRead?.tiltB ?? inst.baseTiltB ?? null,
    };

    const current = selectedEpoch
      ? selectedEpoch.readingsByInstrumentId[inst.id] ?? null
      : null;
    const previous = previousEpoch
      ? previousEpoch.readingsByInstrumentId[inst.id] ?? null
      : null;
    const missingNote = selectedEpoch?.missingNotesByInstrumentId?.[inst.id];

    const dxMm =
      current?.x !== undefined &&
      current?.x !== null &&
      base?.x !== undefined &&
      base?.x !== null
        ? roundPrecision((current.x - base.x) * 1000, 2)
        : null;
    const dyMm =
      current?.y !== undefined &&
      current?.y !== null &&
      base?.y !== undefined &&
      base?.y !== null
        ? roundPrecision((current.y - base.y) * 1000, 2)
        : null;
    const dzMm =
      current?.z !== undefined &&
      current?.z !== null &&
      base?.z !== undefined &&
      base?.z !== null
        ? roundPrecision((current.z - base.z) * 1000, 2)
        : null;

    const disp3dMm =
      dxMm !== null && dyMm !== null && dzMm !== null
        ? roundPrecision(Math.hypot(dxMm, dyMm, dzMm), 2)
        : dxMm !== null || dzMm !== null
        ? roundPrecision(Math.hypot(dxMm ?? 0, dyMm ?? 0, dzMm ?? 0), 2)
        : null;

    const dTiltAMmPerM =
      current?.tiltA !== undefined &&
      current?.tiltA !== null &&
      base?.tiltA !== undefined &&
      base?.tiltA !== null
        ? roundPrecision(current.tiltA - base.tiltA, 3)
        : null;
    const dTiltBMmPerM =
      current?.tiltB !== undefined &&
      current?.tiltB !== null &&
      base?.tiltB !== undefined &&
      base?.tiltB !== null
        ? roundPrecision(current.tiltB - base.tiltB, 3)
        : null;

    const gaugeM = inst.gaugeLengthM && inst.gaugeLengthM > 0 ? inst.gaugeLengthM : 1.0;
    const maxTiltAbs =
      dTiltAMmPerM !== null || dTiltBMmPerM !== null
        ? Math.max(Math.abs(dTiltAMmPerM ?? 0), Math.abs(dTiltBMmPerM ?? 0))
        : null;
    const tiltEquivMm =
      maxTiltAbs !== null ? roundPrecision(maxTiltAbs * gaugeM, 2) : null;

    const absMaxDisp =
      inst.instrumentType === 'prism'
        ? disp3dMm !== null
          ? Math.max(Math.abs(dxMm ?? 0), Math.abs(dyMm ?? 0), Math.abs(dzMm ?? 0))
          : null
        : tiltEquivMm;

    const alert = evaluateTunnelAlert(absMaxDisp, maxTiltAbs, alerts);

    instrumentStatusById.set(inst.id, {
      instrument: inst,
      base,
      current,
      previous,
      missingNote,
      dxMm,
      dyMm,
      dzMm,
      disp3dMm,
      dTiltAMmPerM,
      dTiltBMmPerM,
      tiltEquivMm,
      alert,
    });
  }

  // Build section reference points using Track Prisms F & G as primary reference line
  const tunnelOrderMap = new Map<string, number>();
  data.tunnels.forEach((t, idx) => tunnelOrderMap.set(t.id, idx));

  const instById = new Map<string, TunnelInstrument>();
  for (const inst of data.instruments) instById.set(inst.id, inst);

  interface RawTrackRef {
    refE: number | null;
    refN: number | null;
    refRL: number | null;
    fgDE: number | null;
    fgDN: number | null;
    hasTrackPrisms: boolean;
    hasCoords: boolean;
  }

  const rawRefBySectionId = new Map<string, RawTrackRef>();

  for (const sec of data.sections) {
    const linkedList: Array<{ inst: TunnelInstrument; role: TunnelSectionRole }> = [];
    const seenInst = new Set<string>();

    for (const sl of sec.slots) {
      if (sl.instrumentId) {
        const inst = instById.get(sl.instrumentId);
        if (inst && !seenInst.has(inst.id)) {
          seenInst.add(inst.id);
          linkedList.push({ inst, role: sl.role ?? inst.role ?? 'CUSTOM' });
        }
      }
    }
    for (const inst of data.instruments) {
      if (inst.sectionId === sec.id && !seenInst.has(inst.id)) {
        seenInst.add(inst.id);
        linkedList.push({ inst, role: inst.role ?? 'CUSTOM' });
      }
    }

    const withCoords = linkedList.filter(
      (x) => x.inst.baseX !== null && x.inst.baseY !== null
    );
    const prismF = withCoords.find((x) => x.role === 'F')?.inst ?? null;
    const prismG = withCoords.find((x) => x.role === 'G')?.inst ?? null;

    if (prismF && prismG) {
      rawRefBySectionId.set(sec.id, {
        refE: (prismF.baseX! + prismG.baseX!) / 2,
        refN: (prismF.baseY! + prismG.baseY!) / 2,
        refRL:
          prismF.baseZ !== null && prismG.baseZ !== null
            ? (prismF.baseZ + prismG.baseZ) / 2
            : prismF.baseZ ?? prismG.baseZ ?? sec.centerRL ?? 0,
        fgDE: prismF.baseX! - prismG.baseX!,
        fgDN: prismF.baseY! - prismG.baseY!,
        hasTrackPrisms: true,
        hasCoords: true,
      });
    } else if (prismF || prismG) {
      const p = (prismF ?? prismG)!;
      rawRefBySectionId.set(sec.id, {
        refE: p.baseX!,
        refN: p.baseY!,
        refRL: p.baseZ ?? sec.centerRL ?? 0,
        fgDE: null,
        fgDN: null,
        hasTrackPrisms: true,
        hasCoords: true,
      });
    } else if (withCoords.length > 0) {
      const avgArchE =
        withCoords.reduce((s, x) => s + (x.inst.baseX ?? 0), 0) / withCoords.length;
      const avgArchN =
        withCoords.reduce((s, x) => s + (x.inst.baseY ?? 0), 0) / withCoords.length;
      const zVals = withCoords
        .map((x) => x.inst.baseZ)
        .filter((z): z is number => z !== null);
      const avgArchRL =
        zVals.length > 0
          ? zVals.reduce((s, z) => s + z, 0) / zVals.length
          : sec.centerRL ?? 0;
      const r = sec.radiusM || 2.3;
      rawRefBySectionId.set(sec.id, {
        refE: avgArchE,
        refN: avgArchN,
        refRL: avgArchRL - r * 0.55,
        fgDE: null,
        fgDN: null,
        hasTrackPrisms: false,
        hasCoords: true,
      });
    } else if (sec.centerE !== null && sec.centerN !== null) {
      const r = sec.radiusM || 2.3;
      rawRefBySectionId.set(sec.id, {
        refE: sec.centerE,
        refN: sec.centerN,
        refRL: (sec.centerRL ?? 0) - r * 0.76,
        fgDE: null,
        fgDN: null,
        hasTrackPrisms: false,
        hasCoords: true,
      });
    } else {
      rawRefBySectionId.set(sec.id, {
        refE: null,
        refN: null,
        refRL: null,
        fgDE: null,
        fgDN: null,
        hasTrackPrisms: false,
        hasCoords: false,
      });
    }
  }

  const validRefs = Array.from(rawRefBySectionId.values()).filter((r) => r.hasCoords);
  const avgE =
    validRefs.length > 0
      ? validRefs.reduce((s, r) => s + (r.refE ?? 0), 0) / validRefs.length
      : 0;
  const avgN =
    validRefs.length > 0
      ? validRefs.reduce((s, r) => s + (r.refN ?? 0), 0) / validRefs.length
      : 0;
  const avgRL =
    validRefs.length > 0
      ? validRefs.reduce((s, r) => s + (r.refRL ?? 0), 0) / validRefs.length
      : 0;

  if (validRefs.length > 0) {
    for (const st of instrumentStatusById.values()) {
      const inst = st.instrument;
      if (inst.baseX !== null && inst.baseY !== null) {
        st.worldPos = {
          x: inst.baseX - avgE,
          y: (inst.baseZ ?? avgRL) - avgRL,
          z: -(inst.baseY - avgN),
        };
      }
    }
  }

  // Resolve world trackRef per section and tangent yaw along each tunnel's F-G reference line
  const rawTrackWorldBySectionId = new Map<
    string,
    { x: number; y: number; z: number; hasTrackPrisms: boolean; hasCoords: boolean; fgDE: number | null; fgDN: number | null }
  >();
  for (const sec of data.sections) {
    const raw = rawRefBySectionId.get(sec.id)!;
    const tIdx = tunnelOrderMap.get(sec.tunnelId) ?? 0;
    if (raw.hasCoords && raw.refE !== null && raw.refN !== null) {
      rawTrackWorldBySectionId.set(sec.id, {
        x: raw.refE - avgE,
        y: (raw.refRL ?? avgRL) - avgRL,
        z: -(raw.refN - avgN),
        hasTrackPrisms: raw.hasTrackPrisms,
        hasCoords: true,
        fgDE: raw.fgDE,
        fgDN: raw.fgDN,
      });
    } else {
      rawTrackWorldBySectionId.set(sec.id, {
        x: (tIdx - (Math.max(1, data.tunnels.length) - 1) / 2) * 14,
        y: 0,
        z: -sec.chainageM * 0.45,
        hasTrackPrisms: raw.hasTrackPrisms,
        hasCoords: false,
        fgDE: null,
        fgDN: null,
      });
    }
  }

  // Compute site-wide dominant horizontal axis (PCA) from sections with survey coords
  // so 2D and 3D plans follow true physical (Easting, Northing) bore order instead of raw chainage numbers
  const coordTrackPts = Array.from(rawTrackWorldBySectionId.values()).filter(
    (p) => p.hasCoords
  );
  let siteUx = 0;
  let siteUz = -1; // Default South -> North
  if (coordTrackPts.length >= 2) {
    const mX =
      coordTrackPts.reduce((s, p) => s + p.x, 0) / coordTrackPts.length;
    const mZ =
      coordTrackPts.reduce((s, p) => s + p.z, 0) / coordTrackPts.length;
    let cxx = 0;
    let czz = 0;
    let cxz = 0;
    for (const p of coordTrackPts) {
      const dx = p.x - mX;
      const dz = p.z - mZ;
      cxx += dx * dx;
      czz += dz * dz;
      cxz += dx * dz;
    }
    if (cxx + czz > 0.05) {
      const theta = 0.5 * Math.atan2(2 * cxz, cxx - czz);
      let ux = Math.cos(theta);
      let uz = Math.sin(theta);
      // Orient consistently with 3D Iso horizontal screen-right (+East, -South = +North)
      const isoDot = ux * 0.88 - uz * 0.85;
      if (Math.abs(isoDot) > 1e-3 ? isoDot < 0 : ux < 0) {
        ux = -ux;
        uz = -uz;
      }
      siteUx = ux;
      siteUz = uz;
    }
  }

  const alongBoreBySectionId = new Map<string, number>();
  for (const sec of data.sections) {
    const pt = rawTrackWorldBySectionId.get(sec.id)!;
    alongBoreBySectionId.set(
      sec.id,
      pt.hasCoords ? pt.x * siteUx + pt.z * siteUz : sec.chainageM
    );
  }

  const yawBySectionId = new Map<string, number>();
  const sectionsByTunnel = new Map<string, TunnelSection[]>();
  for (const sec of data.sections) {
    const arr = sectionsByTunnel.get(sec.tunnelId) ?? [];
    arr.push(sec);
    sectionsByTunnel.set(sec.tunnelId, arr);
  }
  for (const list of sectionsByTunnel.values()) {
    const ordered = [...list].sort(
      (a, b) =>
        (alongBoreBySectionId.get(a.id) ?? a.chainageM) -
          (alongBoreBySectionId.get(b.id) ?? b.chainageM) ||
        a.chainageM - b.chainageM ||
        a.sectionCode.localeCompare(b.sectionCode)
    );
    for (let i = 0; i < ordered.length; i++) {
      const sec = ordered[i];
      const curPt = rawTrackWorldBySectionId.get(sec.id)!;
      if (ordered.length >= 2) {
        const prevPt = rawTrackWorldBySectionId.get(
          ordered[Math.max(0, i - 1)].id
        )!;
        const nextPt = rawTrackWorldBySectionId.get(
          ordered[Math.min(ordered.length - 1, i + 1)].id
        )!;
        const dx = nextPt.x - prevPt.x;
        const dz = nextPt.z - prevPt.z;
        if (Math.hypot(dx, dz) > 0.05) {
          yawBySectionId.set(sec.id, Math.atan2(dx, dz));
          continue;
        }
      }
      if (
        curPt.fgDE !== null &&
        curPt.fgDN !== null &&
        Math.hypot(curPt.fgDE, curPt.fgDN) > 0.05
      ) {
        const rightX = curPt.fgDE;
        const rightZ = -curPt.fgDN;
        yawBySectionId.set(sec.id, Math.atan2(-rightZ, rightX));
      } else {
        yawBySectionId.set(sec.id, ((sec.bearingDeg ?? 0) * Math.PI) / 180);
      }
    }
  }

  const sectionStates: ComputedTunnelSectionState[] = data.sections.map(
    (section) => {
      const tunnel =
        data.tunnels.find((t) => t.id === section.tunnelId) ?? null;
      const sectionKind = getTunnelSectionKind(section, data.instruments);
      const tInfo = rawTrackWorldBySectionId.get(section.id)!;
      const yawRad = yawBySectionId.get(section.id) ?? 0;

      const trackRef = {
        x: tInfo.x,
        y: tInfo.y,
        z: tInfo.z,
        yawRad,
        alongBoreM: alongBoreBySectionId.get(section.id) ?? section.chainageM,
        hasTrackPrisms: tInfo.hasTrackPrisms,
        hasCoords: tInfo.hasCoords,
      };

      const r = section.radiusM || 2.3;
      const trackOffsetX =
        section.profileType === 'platform_right'
          ? -r * 0.4
          : section.profileType === 'platform_left'
          ? r * 0.4
          : 0;
      const ringLiftY = sectionKind === 'track_only' ? 0 : r * 0.76;
      const ringShiftRight = sectionKind === 'track_only' ? 0 : -trackOffsetX;

      const worldCenter = {
        x: trackRef.x + ringShiftRight * Math.cos(yawRad),
        y: trackRef.y + ringLiftY,
        z: trackRef.z - ringShiftRight * Math.sin(yawRad),
        yawRad,
      };

      const slotMap = new Map<string, TunnelCrossSectionSlot>();
      for (const s of section.slots) slotMap.set(s.id, s);

      const chordDeltas: ComputedChordDelta[] = section.chords.map((chord) => {
        const fromSlot = slotMap.get(chord.fromSlotId);
        const toSlot = slotMap.get(chord.toSlotId);
        const fromStat = fromSlot?.instrumentId
          ? instrumentStatusById.get(fromSlot.instrumentId)
          : undefined;
        const toStat = toSlot?.instrumentId
          ? instrumentStatusById.get(toSlot.instrumentId)
          : undefined;

        let deltaMm: number | null = null;
        if (fromStat && toStat) {
          const b1 = fromStat.base;
          const b2 = toStat.base;
          const c1 = fromStat.current;
          const c2 = toStat.current;

          if (chord.mode === 'cant') {
            if (
              b1?.z != null &&
              b2?.z != null &&
              c1?.z != null &&
              c2?.z != null
            ) {
              deltaMm = roundPrecision(
                ((c2.z - c1.z) - (b2.z - b1.z)) * 1000,
                2
              );
            } else if (fromStat.dzMm !== null && toStat.dzMm !== null) {
              deltaMm = roundPrecision(toStat.dzMm - fromStat.dzMm, 2);
            }
          } else if (chord.mode === 'diffX') {
            if (
              b1?.x != null &&
              b2?.x != null &&
              c1?.x != null &&
              c2?.x != null
            ) {
              const baseSpan = Math.abs(b2.x - b1.x);
              const currSpan = Math.abs(c2.x - c1.x);
              if (baseSpan > 0.01) {
                deltaMm = roundPrecision((currSpan - baseSpan) * 1000, 2);
              } else {
                // Local coordinate fallback using horizontal sketch order (+ve = expansion)
                const dir = (toSlot?.xPct ?? 50) >= (fromSlot?.xPct ?? 50) ? 1 : -1;
                deltaMm = roundPrecision(
                  ((toStat.dxMm ?? 0) - (fromStat.dxMm ?? 0)) * dir,
                  2
                );
              }
            }
          } else if (chord.mode === 'diffZ') {
            if (
              b1?.z != null &&
              b2?.z != null &&
              c1?.z != null &&
              c2?.z != null
            ) {
              const baseSpan = Math.abs(b2.z - b1.z);
              const currSpan = Math.abs(c2.z - c1.z);
              deltaMm = roundPrecision((currSpan - baseSpan) * 1000, 2);
            }
          } else if (chord.mode === 'chord3d') {
            if (
              b1?.x != null &&
              b1?.y != null &&
              b1?.z != null &&
              b2?.x != null &&
              b2?.y != null &&
              b2?.z != null &&
              c1?.x != null &&
              c1?.y != null &&
              c1?.z != null &&
              c2?.x != null &&
              c2?.y != null &&
              c2?.z != null
            ) {
              const baseLen = Math.hypot(
                b2.x - b1.x,
                b2.y - b1.y,
                b2.z - b1.z
              );
              const currLen = Math.hypot(
                c2.x - c1.x,
                c2.y - c1.y,
                c2.z - c1.z
              );
              if (baseLen > 0.05) {
                deltaMm = roundPrecision((currLen - baseLen) * 1000, 2);
              } else {
                deltaMm = roundPrecision(
                  ((toStat.dzMm ?? 0) - (fromStat.dzMm ?? 0)),
                  2
                );
              }
            }
          }
        }

        return {
          chord,
          fromPointId: fromStat?.instrument.pointId ?? fromSlot?.label ?? '—',
          toPointId: toStat?.instrument.pointId ?? toSlot?.label ?? '—',
          deltaMm,
          alert: evaluateTunnelAlert(
            deltaMm !== null ? Math.abs(deltaMm) : null,
            null,
            alerts
          ),
        };
      });

      let maxSectionDispMm: number | null = null;
      let worstAlert = evaluateTunnelAlert(0, 0, alerts);
      for (const slot of section.slots) {
        if (!slot.instrumentId) continue;
        const st = instrumentStatusById.get(slot.instrumentId);
        if (!st) continue;
        const v =
          st.instrument.instrumentType === 'prism'
            ? st.disp3dMm
            : st.tiltEquivMm;
        if (v !== null && (maxSectionDispMm === null || v > maxSectionDispMm)) {
          maxSectionDispMm = v;
        }
        if (st.alert.severityIndex > worstAlert.severityIndex) {
          worstAlert = st.alert;
        }
      }
      for (const c of chordDeltas) {
        if (c.alert.severityIndex > worstAlert.severityIndex) {
          worstAlert = c.alert;
        }
      }

      return {
        section,
        tunnel,
        sectionKind,
        trackRef,
        worldCenter,
        instrumentStatusById,
        chordDeltas,
        maxSectionDispMm,
        worstAlert,
      };
    }
  );

  return {
    sortedEpochs,
    baselineEpoch,
    selectedEpoch,
    previousEpoch,
    instrumentStatusById,
    sectionStates,
  };
}

/**
 * Rich realistic Northern Line sample dataset featuring:
 * - Northern Line - Northbound (Platform Right N2PP050 + tiltmeters beside -A and -E)
 * - Northern Line - Southbound (Platform Left N1PP058 + Running Tunnel N1RP060)
 */
export function createSampleTunnelData(): TunnelMonitoringProjectData {
  const tunnelNBId = 'tun-nl-nb';
  const tunnelSBId = 'tun-nl-sb';

  const tunnels: TunnelTube[] = [
    {
      id: tunnelNBId,
      name: 'Northbound',
      headerTitle: 'Northern Line - Northbound',
      defaultViewDirection: 'Viewed Looking South',
      color: '#0284C7',
      notes: 'Northbound platform & running bore ring monitoring',
    },
    {
      id: tunnelSBId,
      name: 'Southbound',
      headerTitle: 'Northern Line - Southbound',
      defaultViewDirection: 'Viewed Looking South',
      color: '#7C3AED',
      notes: 'Southbound platform & running bore ring monitoring',
    },
  ];

  // Canonical local ring coordinates relative to the track (F & G) reference line
  const ringOffsetForRole = (
    role: TunnelSectionRole,
    r: number,
    profileType: TunnelProfileType
  ) => {
    const trackOffX =
      profileType === 'platform_right'
        ? -r * 0.4
        : profileType === 'platform_left'
        ? r * 0.4
        : 0;
    switch (role) {
      case 'A':
        return { x: -r * 0.96, z: -r * 0.25 };
      case 'B':
        return { x: -r * 0.68, z: r * 0.72 };
      case 'C':
        return { x: 0, z: r * 0.96 };
      case 'D':
        return { x: r * 0.68, z: r * 0.72 };
      case 'E':
        return { x: r * 0.96, z: -r * 0.25 };
      case 'G':
        return { x: trackOffX - 0.72, z: -r * 0.76 };
      case 'F':
        return { x: trackOffX + 0.72, z: -r * 0.76 };
      default:
        return { x: 0, z: 0 };
    }
  };

  const fullRoles: TunnelSectionRole[] = ['A', 'B', 'C', 'D', 'E', 'G', 'F'];
  const trackOnlyRoles: TunnelSectionRole[] = ['G', 'F'];
  const instruments: TunnelInstrument[] = [];
  const sections: TunnelSection[] = [];

  const epochBaseId = 'tun-ep-base';
  const epochMidId = 'tun-ep-mid';
  const epochLatestId = 'tun-ep-latest';

  const baseReadings: Record<string, TunnelReadingValue | null> = {};
  const midReadings: Record<string, TunnelReadingValue | null> = {};
  const latestReadings: Record<string, TunnelReadingValue | null> = {};

  const buildSectionWithInstruments = (cfg: {
    id: string;
    sectionCode: string;
    tunnelId: string;
    chainageLabel: string;
    chainageM: number;
    profileType: TunnelProfileType;
    trackE: number;
    trackN: number;
    trackRL: number;
    radiusM: number;
    latestDeltasMm: Record<string, { dx: number; dy: number; dz: number }>;
    includeTiltmeters?: boolean;
    trackOnly?: boolean;
  }) => {
    const slots: TunnelCrossSectionSlot[] = [];
    const rolesToUse = cfg.trackOnly ? trackOnlyRoles : fullRoles;
    const trackOffX =
      cfg.profileType === 'platform_right'
        ? -cfg.radiusM * 0.4
        : cfg.profileType === 'platform_left'
        ? cfg.radiusM * 0.4
        : 0;
    const archCenterE = cfg.trackOnly ? cfg.trackE : cfg.trackE - trackOffX;
    const archCenterRL = cfg.trackOnly
      ? cfg.trackRL
      : cfg.trackRL + cfg.radiusM * 0.76;

    for (const role of rolesToUse) {
      const off = ringOffsetForRole(role, cfg.radiusM, cfg.profileType);
      const baseX = roundPrecision(archCenterE + off.x, 4);
      const baseY = roundPrecision(cfg.trackN, 4);
      const baseZ = roundPrecision(
        cfg.trackOnly ? cfg.trackRL : archCenterRL + off.z,
        4
      );
      const instId = `inst-${cfg.sectionCode}-${role}`;
      const slotId = `slot-${cfg.sectionCode}-${role}`;

      instruments.push({
        id: instId,
        pointId: `${cfg.sectionCode}-${role}`,
        instrumentType: 'prism',
        tunnelId: cfg.tunnelId,
        sectionId: cfg.id,
        role,
        baseX,
        baseY,
        baseZ,
      });

      const d = cfg.latestDeltasMm[role] ?? { dx: 0.2, dy: -0.1, dz: -0.2 };
      baseReadings[instId] = { x: baseX, y: baseY, z: baseZ };
      midReadings[instId] = {
        x: roundPrecision(baseX + (d.dx * 0.45) / 1000, 4),
        y: roundPrecision(baseY + (d.dy * 0.45) / 1000, 4),
        z: roundPrecision(baseZ + (d.dz * 0.45) / 1000, 4),
      };
      latestReadings[instId] = {
        x: roundPrecision(baseX + d.dx / 1000, 4),
        y: roundPrecision(baseY + d.dy / 1000, 4),
        z: roundPrecision(baseZ + d.dz / 1000, 4),
      };

      const coords = getCanonicalSlotCoords(
        role,
        cfg.profileType,
        'prism',
        slots
      );
      slots.push({
        id: slotId,
        instrumentType: 'prism',
        instrumentId: instId,
        role,
        xPct: coords.xPct,
        yPct: coords.yPct,
        label: `${cfg.sectionCode}-${role}`,
      });
    }

    if (cfg.includeTiltmeters && !cfg.trackOnly) {
      const tiltSpecs: Array<{
        suffix: string;
        role: TunnelSectionRole;
        dA: number;
        dB: number;
      }> = [
        { suffix: 'T1', role: 'A', dA: 0.34, dB: -0.12 },
        { suffix: 'T2', role: 'E', dA: -0.18, dB: 0.21 },
      ];
      for (const ts of tiltSpecs) {
        const tInstId = `inst-${cfg.sectionCode}-${ts.suffix}`;
        const tSlotId = `slot-${cfg.sectionCode}-${ts.suffix}`;
        instruments.push({
          id: tInstId,
          pointId: `${cfg.sectionCode}-${ts.suffix}`,
          instrumentType: 'tiltmeter',
          tunnelId: cfg.tunnelId,
          sectionId: cfg.id,
          role: ts.role,
          baseX: null,
          baseY: null,
          baseZ: null,
          baseTiltA: 0.0,
          baseTiltB: 0.0,
          gaugeLengthM: 1.0,
          linkedPrismId: `inst-${cfg.sectionCode}-${ts.role}`,
        });
        baseReadings[tInstId] = { tiltA: 0.0, tiltB: 0.0 };
        midReadings[tInstId] = {
          tiltA: roundPrecision(ts.dA * 0.5, 3),
          tiltB: roundPrecision(ts.dB * 0.5, 3),
        };
        latestReadings[tInstId] = {
          tiltA: ts.dA,
          tiltB: ts.dB,
        };

        const tCoords = getCanonicalSlotCoords(
          ts.role,
          cfg.profileType,
          'tiltmeter',
          slots
        );
        slots.push({
          id: tSlotId,
          instrumentType: 'tiltmeter',
          instrumentId: tInstId,
          role: ts.role,
          xPct: tCoords.xPct,
          yPct: tCoords.yPct,
          label: `${cfg.sectionCode}-${ts.suffix}`,
        });
      }
    }

    sections.push({
      id: cfg.id,
      sectionCode: cfg.sectionCode,
      tunnelId: cfg.tunnelId,
      chainageLabel: cfg.chainageLabel,
      chainageM: cfg.chainageM,
      profileType: cfg.profileType,
      viewDirection: 'Viewed Looking South',
      centerE: roundPrecision(archCenterE, 3),
      centerN: roundPrecision(cfg.trackN, 3),
      centerRL: roundPrecision(archCenterRL, 3),
      radiusM: cfg.radiusM,
      bearingDeg: 0,
      slots,
      chords: buildDefaultChordsForSection(cfg.sectionCode, slots),
    });
  };

  buildSectionWithInstruments({
    id: 'sec-n2pp050',
    sectionCode: 'N2PP050',
    tunnelId: tunnelNBId,
    chainageLabel: 'Platform Chainage 050m',
    chainageM: 50,
    profileType: 'platform_right',
    trackE: 531214.0,
    trackN: 180450.0,
    trackRL: 81.73,
    radiusM: 3.25,
    includeTiltmeters: true,
    latestDeltasMm: {
      A: { dx: 0.81, dy: 3.65, dz: 3.56 },
      B: { dx: 0.31, dy: -0.55, dz: 0.26 },
      C: { dx: -1.59, dy: -0.03, dz: 0.92 },
      D: { dx: -0.02, dy: -0.47, dz: 0.31 },
      E: { dx: 0.23, dy: -1.19, dz: 0.26 },
      G: { dx: 0.14, dy: -0.34, dz: 0.51 },
      F: { dx: 0.15, dy: -0.18, dz: 0.71 },
    },
  });

  buildSectionWithInstruments({
    id: 'sec-n2tp057',
    sectionCode: 'N2TP057',
    tunnelId: tunnelNBId,
    chainageLabel: 'Track Chainage 057m',
    chainageM: 57,
    profileType: 'tunnel',
    trackE: 531214.0,
    trackN: 180443.0,
    trackRL: 81.7,
    radiusM: 2.15,
    trackOnly: true,
    latestDeltasMm: {
      G: { dx: 0.22, dy: -0.15, dz: 0.35 },
      F: { dx: 0.19, dy: -0.12, dz: 0.42 },
    },
  });

  buildSectionWithInstruments({
    id: 'sec-n2rp065',
    sectionCode: 'N2RP065',
    tunnelId: tunnelNBId,
    chainageLabel: 'Chainage 065m',
    chainageM: 65,
    profileType: 'tunnel',
    trackE: 531214.0,
    trackN: 180435.0,
    trackRL: 81.68,
    radiusM: 2.15,
    latestDeltasMm: {
      A: { dx: 1.4, dy: 0.2, dz: -0.6 },
      B: { dx: 0.9, dy: -0.3, dz: -1.2 },
      C: { dx: 0.1, dy: 0.4, dz: -1.8 },
      D: { dx: -1.1, dy: 0.1, dz: -1.1 },
      E: { dx: -1.3, dy: -0.2, dz: -0.5 },
      G: { dx: 0.3, dy: 0.0, dz: 0.4 },
      F: { dx: 0.2, dy: 0.1, dz: -0.3 },
    },
  });

  buildSectionWithInstruments({
    id: 'sec-n1pp058',
    sectionCode: 'N1PP058',
    tunnelId: tunnelSBId,
    chainageLabel: 'Platform Chainage 058m',
    chainageM: 58,
    profileType: 'platform_left',
    trackE: 531228.5,
    trackN: 180442.0,
    trackRL: 81.63,
    radiusM: 3.25,
    includeTiltmeters: true,
    latestDeltasMm: {
      A: { dx: -1.93, dy: -0.31, dz: -0.44 },
      B: { dx: 1.09, dy: 0.37, dz: -1.61 },
      C: { dx: 1.24, dy: -0.73, dz: -1.03 },
      D: { dx: 1.49, dy: 1.34, dz: -1.54 },
      E: { dx: 0.16, dy: -3.48, dz: 1.31 },
      G: { dx: -0.51, dy: -1.18, dz: -3.01 },
      F: { dx: -1.67, dy: -0.22, dz: -0.95 },
    },
  });

  buildSectionWithInstruments({
    id: 'sec-n1tp059',
    sectionCode: 'N1TP059',
    tunnelId: tunnelSBId,
    chainageLabel: 'Track Chainage 059m',
    chainageM: 59,
    profileType: 'tunnel',
    trackE: 531228.5,
    trackN: 180436.0,
    trackRL: 81.61,
    radiusM: 2.15,
    trackOnly: true,
    latestDeltasMm: {
      G: { dx: -0.95, dy: -0.4, dz: -1.4 },
      F: { dx: -1.1, dy: -0.1, dz: -0.75 },
    },
  });

  buildSectionWithInstruments({
    id: 'sec-n1rp060',
    sectionCode: 'N1RP060',
    tunnelId: tunnelSBId,
    chainageLabel: 'Chainage 060m',
    chainageM: 60,
    profileType: 'tunnel',
    trackE: 531228.5,
    trackN: 180430.0,
    trackRL: 81.6,
    radiusM: 2.15,
    latestDeltasMm: {
      A: { dx: -1.26, dy: 0.5, dz: -1.42 },
      B: { dx: -1.91, dy: -0.08, dz: -1.65 },
      C: { dx: -1.29, dy: 0.15, dz: -0.82 },
      D: { dx: -1.8, dy: 0.27, dz: -1.0 },
      E: { dx: -1.57, dy: 0.18, dz: -0.91 },
      G: { dx: -1.47, dy: -0.46, dz: -1.26 },
      F: { dx: -1.14, dy: 0.0, dz: 0.82 },
    },
  });

  const epochs: TunnelSurveyEpoch[] = [
    {
      id: epochBaseId,
      timestamp: '2026-11-04T09:00',
      label: 'Base Survey',
      operator: 'A. Patel',
      readingsByInstrumentId: baseReadings,
    },
    {
      id: epochMidId,
      timestamp: '2026-11-24T10:30',
      label: 'Epoch 2',
      operator: 'A. Patel',
      readingsByInstrumentId: midReadings,
    },
    {
      id: epochLatestId,
      timestamp: '2026-12-10T11:15',
      label: 'Current Survey',
      operator: 'M. Kovacs',
      readingsByInstrumentId: latestReadings,
    },
  ];

  return {
    tunnels,
    sections,
    instruments,
    epochs,
    baselineEpochId: epochBaseId,
    instrumentationFilter: 'both',
    alerts: DEFAULT_TUNNEL_ALERTS.map((a) => ({ ...a })),
    showDeltaValuesOnSketch: true,
    showConvergenceBoxesOnSketch: true,
    useCustomLogo: true,
    customLogoDataUrl: null,
  };
}

function toNumOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const parsed = Number(String(val).trim().replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeTimestampStr(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    const dt = new Date(excelEpoch + raw * 86400000);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 16);
    }
  }
  const s = String(raw ?? '').trim();
  if (!s) return new Date().toISOString().slice(0, 16);
  const uk = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (uk) {
    const day = uk[1].padStart(2, '0');
    const mon = uk[2].padStart(2, '0');
    const yr = uk[3].length === 2 ? `20${uk[3]}` : uk[3];
    const hr = (uk[4] ?? '09').padStart(2, '0');
    const min = (uk[5] ?? '00').padStart(2, '0');
    return `${yr}-${mon}-${day}T${hr}:${min}`;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return d.toISOString().slice(0, 16);
  }
  return new Date().toISOString().slice(0, 16);
}

/**
 * Merges newly imported tunnel coordinates/epochs into existing TunnelMonitoringProjectData.
 * Automatically recognizes point IDs with chainage + "-A" .. "-G" (and "-T1" tiltmeters)
 * and builds or updates sections, canonical cross-section slots, and convergence chords.
 */
export function parseAndMergeTunnelExcel(
  fileBuffer: ArrayBuffer,
  existing: TunnelMonitoringProjectData
): {
  nextData: TunnelMonitoringProjectData;
  addedSections: number;
  addedInstruments: number;
  addedEpochs: number;
} {
  const wb = XLSX.read(fileBuffer, { type: 'array' });
  const sheetName =
    wb.SheetNames.find((n) => /reading|survey|tunnel|data/i.test(n)) ??
    wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  if (!sheet) {
    return {
      nextData: existing,
      addedSections: 0,
      addedInstruments: 0,
      addedEpochs: 0,
    };
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
  });
  if (rows.length === 0) {
    return {
      nextData: existing,
      addedSections: 0,
      addedInstruments: 0,
      addedEpochs: 0,
    };
  }

  const nextTunnels = [...existing.tunnels];
  const nextSections = existing.sections.map((s) => ({
    ...s,
    slots: [...s.slots],
    chords: [...s.chords],
  }));
  const nextInstruments = [...existing.instruments];
  const nextEpochs = existing.epochs.map((e) => ({
    ...e,
    readingsByInstrumentId: { ...e.readingsByInstrumentId },
    missingNotesByInstrumentId: { ...(e.missingNotesByInstrumentId ?? {}) },
  }));

  let addedSections = 0;
  let addedInstruments = 0;
  let addedEpochs = 0;

  const findVal = (row: Record<string, unknown>, patterns: RegExp[]) => {
    for (const [k, v] of Object.entries(row)) {
      if (patterns.some((p) => p.test(k.trim()))) return v;
    }
    return undefined;
  };

  const ensureTunnel = (tunnelLabelRaw?: string): TunnelTube => {
    const label = tunnelLabelRaw?.trim() || 'Tunnel 1';
    const match = nextTunnels.find(
      (t) =>
        t.name.toLowerCase() === label.toLowerCase() ||
        t.headerTitle.toLowerCase() === label.toLowerCase()
    );
    if (match) return match;
    const created: TunnelTube = {
      id: `tun-${crypto.randomUUID().slice(0, 8)}`,
      name: label,
      headerTitle: label,
      defaultViewDirection: 'Viewed Looking South',
      color: TUNNEL_TUBE_COLORS[nextTunnels.length % TUNNEL_TUBE_COLORS.length],
    };
    nextTunnels.push(created);
    return created;
  };

  for (const row of rows) {
    const pointIdRaw = String(
      findVal(row, [/^point/i, /^prism/i, /^id$/i, /instrument/i]) ?? ''
    ).trim();
    if (!pointIdRaw) continue;

    const tunnelStr = String(
      findVal(row, [/^tunnel/i, /^line/i, /^bore$/i]) ?? ''
    ).trim();
    const profileRaw = String(
      findVal(row, [/^profile/i, /^layout/i, /^type/i]) ?? ''
    )
      .trim()
      .toLowerCase();
    const instTypeRaw = String(
      findVal(row, [/^sensor/i, /^inst.*type/i]) ?? ''
    )
      .trim()
      .toLowerCase();

    const parsed = parseTunnelPointRole(pointIdRaw);
    const tube = ensureTunnel(
      tunnelStr ||
        (parsed?.sectionCode.startsWith('N2')
          ? 'Northern Line - Northbound'
          : parsed?.sectionCode.startsWith('N1')
          ? 'Northern Line - Southbound'
          : 'Main Tunnel')
    );

    const x = toNumOrNull(findVal(row, [/^easting/i, /^x(\s|\(|$)/i, /^e$/i]));
    const y = toNumOrNull(findVal(row, [/^northing/i, /^y(\s|\(|$)/i, /^n$/i]));
    const z = toNumOrNull(
      findVal(row, [/^rl/i, /^elev/i, /^level/i, /^z(\s|\(|$)/i])
    );
    const tiltA = toNumOrNull(findVal(row, [/tilt\s*a/i, /^ta$/i]));
    const tiltB = toNumOrNull(findVal(row, [/tilt\s*b/i, /^tb$/i]));
    const note = String(findVal(row, [/^note/i, /^comment/i, /^status/i]) ?? '').trim();

    const inferredType: TunnelInstrumentType =
      instTypeRaw.includes('tilt') || (tiltA !== null && x === null)
        ? 'tiltmeter'
        : parsed?.instrumentType ?? 'prism';

    let section: TunnelSection | undefined;
    if (parsed) {
      section =
        nextSections.find(
          (s) =>
            s.tunnelId === tube.id &&
            s.sectionCode.toUpperCase() === parsed.sectionCode.toUpperCase()
        ) ??
        (!tunnelStr
          ? nextSections.find(
              (s) =>
                s.sectionCode.toUpperCase() === parsed.sectionCode.toUpperCase()
            )
          : undefined);
      if (!section) {
        const profileType: TunnelProfileType = profileRaw.includes('left')
          ? 'platform_left'
          : profileRaw.includes('right')
          ? 'platform_right'
          : profileRaw.includes('tunnel')
          ? 'tunnel'
          : parsed.inferredProfileType;
        section = {
          id: `sec-${crypto.randomUUID().slice(0, 8)}`,
          sectionCode: parsed.sectionCode,
          tunnelId: tube.id,
          chainageLabel: `${
            profileType === 'tunnel' ? 'Chainage' : 'Platform Chainage'
          } ${String(parsed.chainageM).padStart(3, '0')}m`,
          chainageM: parsed.chainageM,
          profileType,
          viewDirection: tube.defaultViewDirection || 'Viewed Looking South',
          centerE: null,
          centerN: null,
          centerRL: null,
          radiusM: profileType === 'tunnel' ? 2.15 : 3.25,
          bearingDeg: 0,
          slots: [],
          chords: [],
        };
        nextSections.push(section);
        addedSections += 1;
      }
    }

    let inst = nextInstruments.find(
      (i) => i.pointId.trim().toLowerCase() === pointIdRaw.toLowerCase()
    );
    if (!inst) {
      inst = {
        id: `inst-${crypto.randomUUID().slice(0, 8)}`,
        pointId: pointIdRaw,
        instrumentType: inferredType,
        tunnelId: tube.id,
        sectionId: section?.id,
        role: parsed?.role ?? 'CUSTOM',
        baseX: x,
        baseY: y,
        baseZ: z,
        baseTiltA: tiltA,
        baseTiltB: tiltB,
        gaugeLengthM: 1.0,
      };
      nextInstruments.push(inst);
      addedInstruments += 1;

      if (section && parsed && parsed.role !== 'CUSTOM') {
        const existingSlot = section.slots.find(
          (s) =>
            s.instrumentId === inst!.id ||
            (s.role === parsed.role && s.instrumentType === inferredType && !s.instrumentId)
        );
        if (existingSlot) {
          existingSlot.instrumentId = inst.id;
          existingSlot.label = inst.pointId;
        } else {
          const coords = getCanonicalSlotCoords(
            parsed.role,
            section.profileType,
            inferredType,
            section.slots
          );
          section.slots.push({
            id: `slot-${crypto.randomUUID().slice(0, 8)}`,
            instrumentType: inferredType,
            instrumentId: inst.id,
            role: parsed.role,
            xPct: coords.xPct,
            yPct: coords.yPct,
            label: inst.pointId,
          });
        }
        if (section.chords.length === 0) {
          section.chords = buildDefaultChordsForSection(
            section.sectionCode,
            section.slots
          );
        } else {
          // Ensure missing canonical chords are topped up when all needed roles arrive
          const autoChords = buildDefaultChordsForSection(
            section.sectionCode,
            section.slots
          );
          const existingLabels = new Set(section.chords.map((c) => c.label));
          for (const ac of autoChords) {
            if (!existingLabels.has(ac.label)) {
              section.chords.push(ac);
            }
          }
        }
      }
    }

    const epochRaw = findVal(row, [/^date/i, /^time/i, /^epoch/i, /^survey/i]);
    const ts = normalizeTimestampStr(epochRaw);
    const epochLabel = String(
      findVal(row, [/^epoch$/i, /^survey\s*name/i, /^set$/i]) ?? ''
    ).trim();

    let epoch = nextEpochs.find(
      (e) =>
        e.timestamp === ts ||
        (epochLabel && e.label?.toLowerCase() === epochLabel.toLowerCase())
    );
    if (!epoch) {
      epoch = {
        id: `tun-ep-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: ts,
        label: epochLabel || undefined,
        readingsByInstrumentId: {},
        missingNotesByInstrumentId: {},
      };
      nextEpochs.push(epoch);
      addedEpochs += 1;
    }

    if (note && x === null && y === null && z === null && tiltA === null && tiltB === null) {
      epoch.readingsByInstrumentId[inst.id] = null;
      epoch.missingNotesByInstrumentId = {
        ...(epoch.missingNotesByInstrumentId ?? {}),
        [inst.id]: note,
      };
    } else if (x !== null || y !== null || z !== null || tiltA !== null || tiltB !== null) {
      epoch.readingsByInstrumentId[inst.id] = { x, y, z, tiltA, tiltB };
      if (inst.baseX === null && x !== null) inst.baseX = x;
      if (inst.baseY === null && y !== null) inst.baseY = y;
      if (inst.baseZ === null && z !== null) inst.baseZ = z;
      if (inst.baseTiltA == null && tiltA !== null) inst.baseTiltA = tiltA;
      if (inst.baseTiltB == null && tiltB !== null) inst.baseTiltB = tiltB;
    }
  }

  // Update section reference coordinates using track prisms F & G first (or all assigned prisms if F/G absent)
  for (const sec of nextSections) {
    const linked = nextInstruments.filter(
      (i) => i.sectionId === sec.id && i.baseX !== null && i.baseY !== null
    );
    const trackPrisms = linked.filter((i) => i.role === 'F' || i.role === 'G');
    const refPool = trackPrisms.length > 0 ? trackPrisms : linked;
    if (refPool.length > 0 && (sec.centerE === null || sec.centerN === null)) {
      sec.centerE = roundPrecision(
        refPool.reduce((s, i) => s + (i.baseX ?? 0), 0) / refPool.length,
        3
      );
      sec.centerN = roundPrecision(
        refPool.reduce((s, i) => s + (i.baseY ?? 0), 0) / refPool.length,
        3
      );
      sec.centerRL = roundPrecision(
        refPool.reduce((s, i) => s + (i.baseZ ?? 0), 0) / refPool.length,
        3
      );
    }
  }

  const sortedEpochs = sortEpochsChronologically(nextEpochs);
  return {
    nextData: {
      ...existing,
      tunnels: nextTunnels,
      sections: nextSections,
      instruments: nextInstruments,
      epochs: sortedEpochs,
      baselineEpochId: existing.baselineEpochId ?? sortedEpochs[0]?.id,
    },
    addedSections,
    addedInstruments,
    addedEpochs,
  };
}

export async function downloadTunnelTemplateExcel(): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();
  const sampleRows = [
    {
      Tunnel: 'Northern Line - Northbound',
      Profile_Type: 'platform_right',
      Point_ID: 'N2PP050-A',
      Sensor_Type: 'prism',
      Date_Time: '2026-12-01 09:00',
      Epoch: 'Base Survey',
      Easting_X_m: 531210.88,
      Northing_Y_m: 180450.0,
      RL_Z_m: 83.29,
      TiltA_mm_m: '',
      TiltB_mm_m: '',
      Notes: '',
    },
    {
      Tunnel: 'Northern Line - Northbound',
      Profile_Type: 'platform_right',
      Point_ID: 'N2PP050-B',
      Sensor_Type: 'prism',
      Date_Time: '2026-12-01 09:00',
      Epoch: 'Base Survey',
      Easting_X_m: 531211.79,
      Northing_Y_m: 180450.0,
      RL_Z_m: 86.54,
      TiltA_mm_m: '',
      TiltB_mm_m: '',
      Notes: '',
    },
    {
      Tunnel: 'Northern Line - Northbound',
      Profile_Type: 'platform_right',
      Point_ID: 'N2PP050-C',
      Sensor_Type: 'prism',
      Date_Time: '2026-12-01 09:00',
      Epoch: 'Base Survey',
      Easting_X_m: 531214.0,
      Northing_Y_m: 180450.0,
      RL_Z_m: 87.42,
      TiltA_mm_m: '',
      TiltB_mm_m: '',
      Notes: '',
    },
    {
      Tunnel: 'Northern Line - Northbound',
      Profile_Type: 'platform_right',
      Point_ID: 'N2PP050-D',
      Sensor_Type: 'prism',
      Date_Time: '2026-12-01 09:00',
      Epoch: 'Base Survey',
      Easting_X_m: 531216.21,
      Northing_Y_m: 180450.0,
      RL_Z_m: 86.54,
      TiltA_mm_m: '',
      TiltB_mm_m: '',
      Notes: '',
    },
    {
      Tunnel: 'Northern Line - Northbound',
      Profile_Type: 'platform_right',
      Point_ID: 'N2PP050-E',
      Sensor_Type: 'prism',
      Date_Time: '2026-12-01 09:00',
      Epoch: 'Base Survey',
      Easting_X_m: 531217.12,
      Northing_Y_m: 180450.0,
      RL_Z_m: 83.29,
      TiltA_mm_m: '',
      TiltB_mm_m: '',
      Notes: '',
    },
    {
      Tunnel: 'Northern Line - Northbound',
      Profile_Type: 'platform_right',
      Point_ID: 'N2PP050-G',
      Sensor_Type: 'prism',
      Date_Time: '2026-12-01 09:00',
      Epoch: 'Base Survey',
      Easting_X_m: 531213.28,
      Northing_Y_m: 180450.0,
      RL_Z_m: 81.44,
      TiltA_mm_m: '',
      TiltB_mm_m: '',
      Notes: '',
    },
    {
      Tunnel: 'Northern Line - Northbound',
      Profile_Type: 'platform_right',
      Point_ID: 'N2PP050-F',
      Sensor_Type: 'prism',
      Date_Time: '2026-12-01 09:00',
      Epoch: 'Base Survey',
      Easting_X_m: 531214.72,
      Northing_Y_m: 180450.0,
      RL_Z_m: 81.44,
      TiltA_mm_m: '',
      TiltB_mm_m: '',
      Notes: '',
    },
    {
      Tunnel: 'Northern Line - Northbound',
      Profile_Type: 'platform_right',
      Point_ID: 'N2PP050-T1',
      Sensor_Type: 'tiltmeter',
      Date_Time: '2026-12-01 09:00',
      Epoch: 'Base Survey',
      Easting_X_m: '',
      Northing_Y_m: '',
      RL_Z_m: '',
      TiltA_mm_m: 0.0,
      TiltB_mm_m: 0.0,
      Notes: 'MEMS Tiltmeter beside N2PP050-A',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(sampleRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Tunnel_Monitoring_Readings');
  const bytes = new Uint8Array(
    XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  );
  return saveOrShareFile(
    bytes,
    'Tunnel_Monitoring_Template.xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    { skipArchive: true }
  );
}

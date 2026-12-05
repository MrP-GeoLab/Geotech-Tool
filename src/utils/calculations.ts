import {
  Borehole,
  DeltaUnit,
  DiaryEntryMaterials,
  GroutBaseMaterial,
  GroutInputMode,
  GroutMixConfig,
  GroutStartEstimate,
  InstallationMagnet,
  MagExInstallationData,
  MagnetReading,
  PointDelta,
  ReadingSession,
  ReadingUnit,
  SiteDiaryEntry,
  VwpInstallationType,
  VwpSensorEntry,
} from '../types/extensometer';

export function roundPrecision(val: number, decimals = 4): number {
  const factor = Math.pow(10, decimals);
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

export function sortReadingsChronologically(readings: ReadingSession[]): ReadingSession[] {
  return [...readings].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
}

export function normalizePointLabel(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getPointKey(label: string): string {
  return normalizePointLabel(label);
}

export function getUnifiedMagnetLabels(readings: ReadingSession[]): string[] {
  const seen = new Map<string, string>();
  for (const r of readings) {
    for (const m of r.magnets) {
      const key = normalizePointLabel(m.label);
      if (key && !seen.has(key)) {
        seen.set(key, m.label.trim());
      }
    }
  }
  return Array.from(seen.values());
}

export function findMagnetValue(
  reading: ReadingSession | undefined,
  label: string
): number | null {
  if (!reading) return null;
  const target = normalizePointLabel(label);
  const found = reading.magnets.find((m) => normalizePointLabel(m.label) === target);
  return found ? found.value : null;
}

export function computePointDelta(
  currentVal: number | null,
  previousVal: number | null,
  baselineVal: number | null
): PointDelta {
  const deltaPrev =
    currentVal !== null && previousVal !== null
      ? roundPrecision(currentVal - previousVal, 4)
      : null;

  const deltaBase =
    currentVal !== null && baselineVal !== null
      ? roundPrecision(currentVal - baselineVal, 4)
      : null;

  return {
    current: currentVal,
    previous: previousVal,
    baseline: baselineVal,
    deltaPrev,
    deltaBase,
  };
}

export function formatReadingValue(val: number | null, unit: ReadingUnit): string {
  if (val === null || Number.isNaN(val)) return '—';
  return `${val.toFixed(3)} ${unit}`;
}

export function formatReadingNumber(val: number | null): string {
  if (val === null || Number.isNaN(val)) return '—';
  return val.toFixed(3);
}

export function formatDelta(
  delta: number | null,
  unit: ReadingUnit,
  deltaUnit: DeltaUnit = 'mm'
): string {
  if (delta === null || Number.isNaN(delta)) return '—';

  if (deltaUnit === 'mm' && unit === 'm') {
    const mm = roundPrecision(delta * 1000, 1);
    if (Math.abs(mm) < 0.05) return '0.0 mm';
    const sign = mm > 0 ? '+' : '';
    return `${sign}${mm.toFixed(1)} mm`;
  }

  if (deltaUnit === 'mm' && unit === 'ft') {
    const inches = roundPrecision(delta * 12, 2);
    if (Math.abs(inches) < 0.005) return '0.00 in';
    const sign = inches > 0 ? '+' : '';
    return `${sign}${inches.toFixed(2)} in`;
  }

  if (Math.abs(delta) < 0.0005) return `0.000 ${unit}`;
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(3)} ${unit}`;
}

export function getDeltaDirection(delta: number | null): 'positive' | 'negative' | 'zero' | 'none' {
  if (delta === null || Number.isNaN(delta)) return 'none';
  if (Math.abs(delta) < 0.0004) return 'zero';
  return delta > 0 ? 'positive' : 'negative';
}

export function formatDateTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function toLocalDateTimeInputValue(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export interface SessionOffsetInfo {
  eventOffset: number;
  cumulativeOffset: number;
  type: 'none' | 'extension' | 'reduction';
  eventAmount: number;
}

export function computeSessionOffsets(
  sortedReadings: ReadingSession[]
): Map<string, SessionOffsetInfo> {
  const map = new Map<string, SessionOffsetInfo>();
  let cumulative = 0;

  for (const r of sortedReadings) {
    const adj = r.casingAdjustment;
    let eventOffset = 0;
    let type: 'none' | 'extension' | 'reduction' = 'none';
    let eventAmount = 0;

    if (adj && adj.type !== 'none' && Number.isFinite(adj.amount) && adj.amount > 0) {
      eventAmount = roundPrecision(adj.amount, 4);
      type = adj.type;
      eventOffset = adj.type === 'extension' ? eventAmount : -eventAmount;
      cumulative = roundPrecision(cumulative + eventOffset, 4);
    }

    map.set(r.id, {
      eventOffset,
      cumulativeOffset: cumulative,
      type,
      eventAmount,
    });
  }

  return map;
}

export function getAdjustedPointValue(
  rawValue: number | null,
  cumulativeOffset: number
): number | null {
  if (rawValue === null || Number.isNaN(rawValue)) return null;
  if (Math.abs(cumulativeOffset) < 1e-6) return rawValue;
  return roundPrecision(rawValue - cumulativeOffset, 4);
}

export function getBoreholeStats(borehole: Borehole, unit: ReadingUnit): {
  readingCount: number;
  magnetCount: number;
  latestTimestamp: string | null;
  maxAbsDeltaText: string;
} {
  const sorted = sortReadingsChronologically(borehole.readings);
  const offsets = computeSessionOffsets(sorted);
  const labels = getUnifiedMagnetLabels(sorted);
  let maxAbsDelta = 0;
  let signedMaxDelta: number | null = null;

  if (sorted.length >= 2) {
    const latest = sorted[sorted.length - 1];
    const prev = sorted[sorted.length - 2];
    const latestOff = offsets.get(latest.id)?.cumulativeOffset ?? 0;
    const prevOff = offsets.get(prev.id)?.cumulativeOffset ?? 0;

    const latestCasing = getAdjustedPointValue(latest.casingDepth, latestOff);
    const prevCasing = getAdjustedPointValue(prev.casingDepth, prevOff);
    if (latestCasing !== null && prevCasing !== null) {
      const d = roundPrecision(latestCasing - prevCasing, 4);
      if (Math.abs(d) > maxAbsDelta) {
        maxAbsDelta = Math.abs(d);
        signedMaxDelta = d;
      }
    }

    const latestDatum = getAdjustedPointValue(latest.datum ?? null, latestOff);
    const prevDatum = getAdjustedPointValue(prev.datum ?? null, prevOff);
    if (latestDatum !== null && prevDatum !== null) {
      const d = roundPrecision(latestDatum - prevDatum, 4);
      if (Math.abs(d) > maxAbsDelta) {
        maxAbsDelta = Math.abs(d);
        signedMaxDelta = d;
      }
    }

    for (const label of labels) {
      const cur = getAdjustedPointValue(findMagnetValue(latest, label), latestOff);
      const prv = getAdjustedPointValue(findMagnetValue(prev, label), prevOff);
      if (cur !== null && prv !== null) {
        const d = roundPrecision(cur - prv, 4);
        if (Math.abs(d) > maxAbsDelta) {
          maxAbsDelta = Math.abs(d);
          signedMaxDelta = d;
        }
      }
    }
  }

  return {
    readingCount: sorted.length,
    magnetCount: labels.length,
    latestTimestamp: sorted.length > 0 ? sorted[sorted.length - 1].timestamp : null,
    maxAbsDeltaText:
      signedMaxDelta !== null ? formatDelta(signedMaxDelta, unit, 'mm') : '—',
  };
}

export function formatMagnetCode(index: number): string {
  return `M${String(index + 1).padStart(2, '0')}`;
}

export function isVwpBorehole(bh: Borehole): boolean {
  return Boolean(bh.vwpInstallation);
}

export function isImportOnlyBorehole(bh: Borehole): boolean {
  if (bh.installation) return false;
  if (bh.isExcelImported) return true;
  return (
    bh.readings.length > 0 &&
    bh.readings.every((r) => r.inputMethod === 'excel')
  );
}

export function isInstallationBorehole(bh: Borehole): boolean {
  if (isVwpBorehole(bh)) {
    return false;
  }
  return !isImportOnlyBorehole(bh);
}

export function isReadingsBorehole(bh: Borehole): boolean {
  if (isVwpBorehole(bh)) {
    return false;
  }
  return true;
}

export function buildDefaultMagnetsFromPrevious(
  sortedReadings: ReadingSession[],
  installation?: MagExInstallationData
): MagnetReading[] {
  if (sortedReadings.length === 0) {
    if (installation && installation.magnets.length > 0) {
      return installation.magnets.map((m, idx) => ({
        id: crypto.randomUUID(),
        label: m.label.trim() || formatMagnetCode(idx),
        value: null,
      }));
    }
    return [
      { id: crypto.randomUUID(), label: 'M01', value: null },
      { id: crypto.randomUUID(), label: 'M02', value: null },
      { id: crypto.randomUUID(), label: 'M03', value: null },
    ];
  }

  const labels = getUnifiedMagnetLabels(sortedReadings);
  if (labels.length === 0) {
    return [{ id: crypto.randomUUID(), label: 'M01', value: null }];
  }

  return labels.map((label) => ({
    id: crypto.randomUUID(),
    label,
    value: null,
  }));
}

export const INSTALL_BASELINE_ID_PREFIX = 'install-baseline-';

export function isInstallationBaselineReading(reading: ReadingSession): boolean {
  return reading.id.startsWith(INSTALL_BASELINE_ID_PREFIX);
}

export function resolveInstallationTocPoints(inst: MagExInstallationData): {
  casingBottomToc: number | null;
  datumToc: number | null;
  magnets: Array<{ label: string; value: number | null }>;
} {
  const tocStickup = inst.tocAboveGl ?? 0;
  const casingBottomBgl = inst.casingBottomDepth ?? inst.boreholeDepth ?? null;
  const casingBottomToc =
    casingBottomBgl !== null ? roundPrecision(casingBottomBgl + tocStickup, 3) : null;

  let datumBgl: number | null = inst.datumDepthBgl ?? null;
  let magnetDepths: Array<{ label: string; depthBgl: number | null }> = [];

  if (inst.planningMode === 'from_base') {
    const baseRef = casingBottomBgl ?? 20;
    const datumDistUp =
      inst.datumSpacingFromBase ??
      (inst.datumDepthBgl !== null
        ? roundPrecision(baseRef - inst.datumDepthBgl, 3)
        : null);
    datumBgl = datumDistUp !== null ? roundPrecision(baseRef - datumDistUp, 3) : null;
    magnetDepths = inst.magnets.map((m) => {
      const distUp =
        m.distanceFromBase ??
        (m.depthBgl !== null ? roundPrecision(baseRef - m.depthBgl, 3) : null);
      return {
        label: m.label.trim(),
        depthBgl: distUp !== null ? roundPrecision(baseRef - distUp, 3) : null,
      };
    });
  } else if (inst.planningMode === 'between_points') {
    const baseRef = casingBottomBgl ?? 20;
    const baseToDatum =
      inst.datumSpacingFromBase ??
      (inst.datumDepthBgl !== null
        ? roundPrecision(baseRef - inst.datumDepthBgl, 3)
        : null);
    let cursor = baseToDatum !== null ? roundPrecision(baseRef - baseToDatum, 3) : null;
    datumBgl = cursor;
    magnetDepths = inst.magnets.map((m) => {
      if (cursor !== null && m.spacingFromPrev !== null) {
        cursor = roundPrecision(cursor - m.spacingFromPrev, 3);
      } else {
        cursor = null;
      }
      return {
        label: m.label.trim(),
        depthBgl: cursor,
      };
    });
  } else {
    magnetDepths = inst.magnets.map((m) => ({
      label: m.label.trim(),
      depthBgl: m.depthBgl ?? null,
    }));
  }

  return {
    casingBottomToc,
    datumToc: datumBgl !== null ? roundPrecision(datumBgl + tocStickup, 3) : null,
    magnets: magnetDepths.map((m) => ({
      label: m.label,
      value: m.depthBgl !== null ? roundPrecision(m.depthBgl + tocStickup, 3) : null,
    })),
  };
}

export function validateInstallationDateAgainstReadings(
  installationDate: string | undefined,
  readings: ReadingSession[]
): {
  valid: boolean;
  error?: string;
  earliestReading?: ReadingSession;
  shouldActAsBaseline: boolean;
} {
  const nonBaseline = sortReadingsChronologically(
    readings.filter((r) => !isInstallationBaselineReading(r))
  );
  if (!installationDate?.trim() || nonBaseline.length === 0) {
    return { valid: true, shouldActAsBaseline: false };
  }

  const installMs = new Date(installationDate).getTime();
  if (Number.isNaN(installMs)) {
    return {
      valid: false,
      error: 'Please enter a valid installation date and time.',
      shouldActAsBaseline: false,
    };
  }

  const earliest = nonBaseline[0];
  const earliestMs = new Date(earliest.timestamp).getTime();
  if (!Number.isNaN(earliestMs) && installMs >= earliestMs) {
    return {
      valid: false,
      error: `Installation date (${formatDateTimeShort(
        installationDate
      )}) cannot be on or after the first existing reading (${formatDateTimeShort(
        earliest.timestamp
      )}).`,
      earliestReading: earliest,
      shouldActAsBaseline: false,
    };
  }

  return {
    valid: true,
    earliestReading: earliest,
    shouldActAsBaseline: true,
  };
}

export function syncInstallationBaselineReadings(
  boreholeId: string,
  readings: ReadingSession[],
  inst: MagExInstallationData
): ReadingSession[] {
  const nonBaseline = sortReadingsChronologically(
    readings.filter((r) => !isInstallationBaselineReading(r))
  );
  const check = validateInstallationDateAgainstReadings(
    inst.installationDate,
    nonBaseline
  );

  if (!check.valid || !check.shouldActAsBaseline || !inst.installationDate) {
    return nonBaseline;
  }

  const tocPts = resolveInstallationTocPoints(inst);
  const hasCasingReadings = nonBaseline.some((r) => r.casingDepth !== null);
  const baselineSession: ReadingSession = {
    id: `${INSTALL_BASELINE_ID_PREFIX}${boreholeId}`,
    timestamp: inst.installationDate,
    notes: 'MagEx Installation baseline',
    inputMethod: 'manual',
    casingDepth: hasCasingReadings ? tocPts.casingBottomToc : null,
    datum: tocPts.datumToc,
    magnets: tocPts.magnets.map((m, idx) => ({
      id: `install-mag-${idx + 1}`,
      label: m.label || formatMagnetCode(idx),
      value: m.value,
    })),
  };

  return sortReadingsChronologically([baselineSession, ...nonBaseline]);
}

export function syncInstallationMeasurements(
  inst: MagExInstallationData
): MagExInstallationData {
  const baseDepth = inst.casingBottomDepth ?? inst.boreholeDepth ?? 20;

  if (inst.planningMode === 'from_base') {
    const datumFromBase =
      inst.datumSpacingFromBase !== undefined
        ? inst.datumSpacingFromBase
        : inst.datumDepthBgl !== null
        ? roundPrecision(baseDepth - inst.datumDepthBgl, 3)
        : null;
    const datumDepthBgl =
      datumFromBase !== null ? roundPrecision(baseDepth - datumFromBase, 3) : null;

    let prevDistFromBase: number | null = datumFromBase;
    const magnets: InstallationMagnet[] = inst.magnets.map((m) => {
      const distFromBase =
        m.distanceFromBase !== undefined
          ? m.distanceFromBase
          : m.depthBgl !== null
          ? roundPrecision(baseDepth - m.depthBgl, 3)
          : null;
      const depthBgl =
        distFromBase !== null ? roundPrecision(baseDepth - distFromBase, 3) : null;
      const spacingFromPrev =
        distFromBase !== null && prevDistFromBase !== null
          ? roundPrecision(distFromBase - prevDistFromBase, 3)
          : null;
      prevDistFromBase = distFromBase;

      return {
        ...m,
        depthBgl,
        distanceFromBase: distFromBase,
        spacingFromPrev,
      };
    });

    return {
      ...inst,
      datumDepthBgl,
      datumSpacingFromBase: datumFromBase,
      magnets,
    };
  }

  if (inst.planningMode === 'between_points') {
    const datumFromBase =
      inst.datumSpacingFromBase !== undefined
        ? inst.datumSpacingFromBase
        : inst.datumDepthBgl !== null
        ? roundPrecision(baseDepth - inst.datumDepthBgl, 3)
        : null;
    const datumDepthBgl =
      datumFromBase !== null ? roundPrecision(baseDepth - datumFromBase, 3) : null;

    let cursorFromBase: number | null = datumFromBase;
    const magnets: InstallationMagnet[] = inst.magnets.map((m) => {
      const step = m.spacingFromPrev ?? null;
      if (cursorFromBase !== null && step !== null) {
        const distFromBase = roundPrecision(cursorFromBase + step, 3);
        const depthBgl = roundPrecision(baseDepth - distFromBase, 3);
        cursorFromBase = distFromBase;
        return {
          ...m,
          depthBgl,
          distanceFromBase: distFromBase,
          spacingFromPrev: step,
        };
      }
      cursorFromBase = null;
      return {
        ...m,
        depthBgl: null,
        distanceFromBase: null,
        spacingFromPrev: step,
      };
    });

    return {
      ...inst,
      datumDepthBgl,
      datumSpacingFromBase: datumFromBase,
      magnets,
    };
  }

  // 'depths' mode (source of truth: datumDepthBgl & m.depthBgl)
  const datumDepthBgl = inst.datumDepthBgl ?? null;
  const datumSpacingFromBase =
    datumDepthBgl !== null ? roundPrecision(baseDepth - datumDepthBgl, 3) : null;

  let prevDepth: number | null = datumDepthBgl;
  const magnets: InstallationMagnet[] = inst.magnets.map((m) => {
    const depthBgl = m.depthBgl ?? null;
    const distanceFromBase =
      depthBgl !== null ? roundPrecision(baseDepth - depthBgl, 3) : null;
    const spacingFromPrev =
      depthBgl !== null && prevDepth !== null
        ? roundPrecision(prevDepth - depthBgl, 3)
        : null;
    prevDepth = depthBgl;

    return {
      ...m,
      depthBgl,
      distanceFromBase,
      spacingFromPrev,
    };
  });

  return {
    ...inst,
    datumDepthBgl,
    datumSpacingFromBase,
    magnets,
  };
}

export function createDefaultGroutMixConfig(): GroutMixConfig {
  return {
    boreholeDiameterMm: 100,
    casingOuterDiameterMm: 34,
    wastagePercent: 15,
    cementBagWeightKg: 25,
    bentoniteBagWeightKg: 25,
    waterRatio: 2.5,
    cementRatio: 1,
    bentoniteRatio: 0.2,
    cementBagsPerMix: 1,
    inputMode: 'ratio',
    manualBaseMaterial: 'water',
    manualBaseAmount: 10,
    manualWaterRatio: 2.5,
    manualCementRatio: 1,
    manualBentoniteRatio: 0.2,
    topUpRemainingDepth: null,
    batchWaterL: 62.5,
    batchCementKg: 25,
    batchBentoniteKg: 5,
  };
}

export interface GroutPreset {
  id: string;
  label: string;
  description: string;
  waterRatio: number;
  cementRatio: number;
  bentoniteRatio: number;
}

export const GROUT_PRESETS: GroutPreset[] = [
  {
    id: 'standard',
    label: 'Standard Clay/Soil (2.5 : 1 : 0.2)',
    description: 'General-purpose PVC extensometer backfill',
    waterRatio: 2.5,
    cementRatio: 1,
    bentoniteRatio: 0.2,
  },
  {
    id: 'soft-clay',
    label: 'Soft Clay / Flexible (3.0 : 1 : 0.25)',
    description: 'Lower stiffness mix matching soft cohesive soils',
    waterRatio: 3.0,
    cementRatio: 1,
    bentoniteRatio: 0.25,
  },
  {
    id: 'stiff-rock',
    label: 'Stiff Ground / Dense (2.0 : 1 : 0.15)',
    description: 'Higher strength mix for stiff soils & weathered rock',
    waterRatio: 2.0,
    cementRatio: 1,
    bentoniteRatio: 0.15,
  },
];

export interface CasingUsageTotal {
  dimension: string;
  totalSections: number;
  totalLength: number;
}

export interface GroutSummary {
  config: GroutMixConfig;
  groutedLengthM: number;
  casedLengthM: number;
  openPocketLengthM: number;
  annularAreaM2: number;
  neatVolumeL: number;
  designVolumeL: number;
  cementPerMixKg: number;
  bentonitePerMixKg: number;
  waterPerMixL: number;
  yieldPerMixL: number;
  slurryDensityKgPerL: number;
  estimatedMixesExact: number;
  estimatedMixesCeil: number;
  estimatedCementKg: number;
  estimatedCementBagsExact: number;
  estimatedCementBagsCeil: number;
  estimatedBentoniteKg: number;
  estimatedBentoniteBagsExact: number;
  estimatedBentoniteBagsCeil: number;
  estimatedWaterL: number;
  diaryEntries: SiteDiaryEntry[];
  totalMixesDone: number;
  totalGroutPumpedL: number;
  volumeDiffVsNeatL: number;
  totalCementKg: number;
  totalCementBagsExact: number;
  totalCementBagsCeil: number;
  totalBentoniteKg: number;
  totalBentoniteBagsExact: number;
  totalBentoniteBagsCeil: number;
  totalWaterL: number;
  casingUsageTotals: CasingUsageTotal[];
  totalCasingSections: number;
  totalCasingLength: number;
  /** Baseline borehole design estimate used for Report & Diary comparison (unaffected by Manual Top-up or later batch edits) */
  startEstimate: GroutStartEstimate;
  /** True when startEstimate was explicitly captured/locked onto groutMix */
  hasLockedStartEstimate: boolean;
  manualTopUp: {
    waterRatio: number;
    cementRatio: number;
    bentoniteRatio: number;
    waterPerBatchL: number;
    cementPerBatchKg: number;
    bentonitePerBatchKg: number;
    yieldPerBatchL: number;
    slurryDensityKgPerL: number;
    remainingDepthM: number | null;
    neatVolumeL: number | null;
    designVolumeL: number | null;
    totalWaterL: number | null;
    totalCementKg: number | null;
    cementBagsExact: number | null;
    cementBagsCeil: number | null;
    totalBentoniteKg: number | null;
    bentoniteBagsExact: number | null;
    bentoniteBagsCeil: number | null;
    batchesExact: number | null;
    batchesCeil: number | null;
  };
}

export function computeGroutYieldL(
  waterL: number,
  cementKg: number,
  bentoniteKg: number
): number {
  const w = Number.isFinite(waterL) ? Math.max(0, waterL) : 0;
  const c = Number.isFinite(cementKg) ? Math.max(0, cementKg) : 0;
  const b = Number.isFinite(bentoniteKg) ? Math.max(0, bentoniteKg) : 0;
  return w + c / 3.15 + b / 2.65;
}

function parseLocalizedFloat(raw: string): number {
  const num = Number(raw.replace(/,/g, '.'));
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

function sumRegexCaptures(text: string, regex: RegExp): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const match of text.matchAll(regex)) {
    const rawNum = match.slice(1).find((g) => Boolean(g)) ?? '';
    if (!rawNum) continue;
    total += parseLocalizedFloat(rawNum);
    count += 1;
  }
  return { total, count };
}

export function isAutoGeneratedMixNote(notes: string | undefined): boolean {
  if (!notes) return false;
  const trimmed = notes.trim();
  return /^(?:Batch mix #\d+|(?:Top-up |Custom )?\d+(?:[.,]\d+)?\s+mix(?:es)?)\s*\([^)]*L\):\s*[\d.,]+\s*kg\s*cement,\s*[\d.,]+\s*kg\s*bentonite,\s*[\d.,]+\s*L\s*water(?:\s*\|\s*Casing used:.*)?$/i.test(
    trimmed
  );
}

export function parseDiaryMaterialsFromNotes(
  notes: string | undefined
): DiaryEntryMaterials | null {
  if (!notes) return null;
  const cem = sumRegexCaptures(
    notes,
    /(\d+(?:[.,]\d+)?)\s*kg\s*(?:of\s+)?cem(?:ent)?\b|\bcem(?:ent)?\s*[:=]\s*(\d+(?:[.,]\d+)?)(?:\s*kg\b)?(?![a-zA-Z%/:])|\bc\s*[:=]\s*(\d+(?:[.,]\d+)?)(?:\s*kg\b)?(?![a-zA-Z%/:])|\bcem(?:ent)?\s+(\d+(?:[.,]\d+)?)\s*kg\b(?!\s*(?:of\s+)?(?:bent|water|cem))/gi
  );
  const bent = sumRegexCaptures(
    notes,
    /(\d+(?:[.,]\d+)?)\s*kg\s*(?:of\s+)?bent(?:onite)?\b|\bbent(?:onite)?\s*[:=]\s*(\d+(?:[.,]\d+)?)(?:\s*kg\b)?(?![a-zA-Z%/:])|\bb\s*[:=]\s*(\d+(?:[.,]\d+)?)(?:\s*kg\b)?(?![a-zA-Z%/:])|\bbent(?:onite)?\s+(\d+(?:[.,]\d+)?)\s*kg\b(?!\s*(?:of\s+)?(?:cem|water|bent))/gi
  );
  let wat = sumRegexCaptures(
    notes,
    /(\d+(?:[.,]\d+)?)\s*(?:L|l|litres?|liters?)\s*(?:of\s+)?water\b|\bwater\s*[:=]\s*(\d+(?:[.,]\d+)?)(?:\s*(?:L|l|litres?|liters?)\b)?(?![a-zA-Z%/:])|\bw\s*[:=]\s*(\d+(?:[.,]\d+)?)(?:\s*(?:L|l|litres?|liters?)\b)?(?![a-zA-Z%/:])|\bwater\s+(\d+(?:[.,]\d+)?)\s*(?:L|l|litres?|liters?)\b/gi
  );

  // If cement or bentonite is explicitly specified in the note and water wasn't labeled "water",
  // pick up standalone litre amounts outside the leading "(vol L):" batch header.
  if (wat.count === 0 && (cem.count > 0 || bent.count > 0)) {
    const withoutVolHeader = notes.replace(
      /(?:\(|\[)\s*\d+(?:[.,]\d+)?\s*(?:L|l)\s*(?:\)\s*:|:)/gi,
      ' '
    );
    const standaloneLitres = sumRegexCaptures(
      withoutVolHeader,
      /(\d+(?:[.,]\d+)?)\s*(?:L|l|litres?|liters?)\b/gi
    );
    if (standaloneLitres.count > 0) {
      wat = standaloneLitres;
    }
  }

  if (wat.count === 0 && cem.count === 0 && bent.count === 0) {
    return null;
  }
  // Ignore plain water notes without cement/bentonite only? Keep water-only mentions when mixes > 0
  // (filtered by caller for 0-mix flushing notes).

  const cementKg = cem.total;
  const bentoniteKg = bent.total;
  const waterL = wat.total;

  const vol = sumRegexCaptures(
    notes,
    /(?:\(|\[)\s*(\d+(?:[.,]\d+)?)\s*(?:L|l)\s*(?:\)\s*:|:)/gi
  );
  const volumeL =
    vol.count > 0 ? vol.total : computeGroutYieldL(waterL, cementKg, bentoniteKg);

  return {
    waterL: roundPrecision(waterL, 3),
    cementKg: roundPrecision(cementKg, 3),
    bentoniteKg: roundPrecision(bentoniteKg, 3),
    volumeL: roundPrecision(volumeL, 3),
  };
}

export type DiaryMaterialResolutionSource = 'saved' | 'note' | 'fallback' | 'none';

export function resolveDiaryEntryMaterialsWithSource(
  entry: SiteDiaryEntry,
  fallbackPerMix: {
    waterL: number;
    cementKg: number;
    bentoniteKg: number;
    volumeL: number;
  }
): {
  materials: DiaryEntryMaterials;
  resolutionSource: DiaryMaterialResolutionSource;
} {
  const m = entry.materials;
  if (
    m &&
    Number.isFinite(m.waterL) &&
    Number.isFinite(m.cementKg) &&
    Number.isFinite(m.bentoniteKg) &&
    Number.isFinite(m.volumeL)
  ) {
    return {
      materials: {
        waterL: Math.max(0, m.waterL),
        cementKg: Math.max(0, m.cementKg),
        bentoniteKg: Math.max(0, m.bentoniteKg),
        volumeL: Math.max(0, m.volumeL),
        source: m.source,
      },
      resolutionSource: 'saved',
    };
  }

  const mixes = Number.isFinite(entry.mixesCount)
    ? Math.max(0, entry.mixesCount)
    : 0;
  const parsed = parseDiaryMaterialsFromNotes(entry.notes);

  if (mixes <= 0) {
    // Allow 0-mix legacy notes that explicitly record grout batch solids (cement/bentonite),
    // while still ignoring 0-mix drilling/flushing notes that only mention water.
    if (parsed && (parsed.cementKg > 0 || parsed.bentoniteKg > 0)) {
      return {
        materials: parsed,
        resolutionSource: 'note',
      };
    }
    return {
      materials: { waterL: 0, cementKg: 0, bentoniteKg: 0, volumeL: 0 },
      resolutionSource: 'none',
    };
  }

  if (parsed) {
    return {
      materials: parsed,
      resolutionSource: 'note',
    };
  }

  return {
    materials: {
      waterL: Math.max(0, mixes * fallbackPerMix.waterL),
      cementKg: Math.max(0, mixes * fallbackPerMix.cementKg),
      bentoniteKg: Math.max(0, mixes * fallbackPerMix.bentoniteKg),
      volumeL: Math.max(0, mixes * fallbackPerMix.volumeL),
    },
    resolutionSource: 'fallback',
  };
}

export function resolveDiaryEntryMaterials(
  entry: SiteDiaryEntry,
  fallbackPerMix: {
    waterL: number;
    cementKg: number;
    bentoniteKg: number;
    volumeL: number;
  }
): DiaryEntryMaterials {
  return resolveDiaryEntryMaterialsWithSource(entry, fallbackPerMix).materials;
}

export function buildStartEstimateSnapshot(
  summary: Pick<
    GroutSummary,
    | 'config'
    | 'groutedLengthM'
    | 'casedLengthM'
    | 'openPocketLengthM'
    | 'neatVolumeL'
    | 'designVolumeL'
    | 'cementPerMixKg'
    | 'bentonitePerMixKg'
    | 'waterPerMixL'
    | 'yieldPerMixL'
    | 'slurryDensityKgPerL'
    | 'estimatedMixesExact'
    | 'estimatedMixesCeil'
    | 'estimatedCementKg'
    | 'estimatedCementBagsExact'
    | 'estimatedCementBagsCeil'
    | 'estimatedBentoniteKg'
    | 'estimatedBentoniteBagsExact'
    | 'estimatedBentoniteBagsCeil'
    | 'estimatedWaterL'
  >,
  capturedAt = new Date().toISOString()
): GroutStartEstimate {
  return {
    capturedAt,
    boreholeDiameterMm: summary.config.boreholeDiameterMm,
    casingOuterDiameterMm: summary.config.casingOuterDiameterMm,
    wastagePercent: summary.config.wastagePercent,
    cementBagWeightKg: summary.config.cementBagWeightKg,
    bentoniteBagWeightKg: summary.config.bentoniteBagWeightKg,
    waterRatio: summary.config.waterRatio,
    cementRatio: summary.config.cementRatio,
    bentoniteRatio: summary.config.bentoniteRatio,
    cementBagsPerMix: summary.config.cementBagsPerMix,
    groutedLengthM: summary.groutedLengthM,
    casedLengthM: summary.casedLengthM,
    openPocketLengthM: summary.openPocketLengthM,
    neatVolumeL: summary.neatVolumeL,
    designVolumeL: summary.designVolumeL,
    cementPerMixKg: summary.cementPerMixKg,
    bentonitePerMixKg: summary.bentonitePerMixKg,
    waterPerMixL: summary.waterPerMixL,
    yieldPerMixL: summary.yieldPerMixL,
    slurryDensityKgPerL: summary.slurryDensityKgPerL,
    estimatedMixesExact: summary.estimatedMixesExact,
    estimatedMixesCeil: summary.estimatedMixesCeil,
    estimatedCementKg: summary.estimatedCementKg,
    estimatedCementBagsExact: summary.estimatedCementBagsExact,
    estimatedCementBagsCeil: summary.estimatedCementBagsCeil,
    estimatedBentoniteKg: summary.estimatedBentoniteKg,
    estimatedBentoniteBagsExact: summary.estimatedBentoniteBagsExact,
    estimatedBentoniteBagsCeil: summary.estimatedBentoniteBagsCeil,
    estimatedWaterL: summary.estimatedWaterL,
  };
}

export type GroutHostInstallation = Pick<
  MagExInstallationData,
  'boreholeDepth' | 'casingBottomDepth' | 'groutMix' | 'siteDiary'
>;

export function computeGroutSummary(
  inst: GroutHostInstallation,
  unit: ReadingUnit
): GroutSummary {
  const defaults = createDefaultGroutMixConfig();
  const raw = inst.groutMix;
  const inputMode: GroutInputMode =
    raw?.inputMode === 'amounts' ? 'amounts' : 'ratio';
  const manualBaseMaterial: GroutBaseMaterial =
    raw?.manualBaseMaterial === 'cement'
      ? 'cement'
      : raw?.manualBaseMaterial === 'bentonite'
      ? 'bentonite'
      : 'water';
  const manualBaseAmount: number | null =
    raw?.manualBaseAmount === undefined
      ? defaults.manualBaseAmount ?? 10
      : raw.manualBaseAmount === null
      ? null
      : Math.max(0, raw.manualBaseAmount);

  const cementBagWeightKg =
    raw?.cementBagWeightKg && raw.cementBagWeightKg > 0
      ? raw.cementBagWeightKg
      : defaults.cementBagWeightKg;
  const bentoniteBagWeightKg =
    raw?.bentoniteBagWeightKg && raw.bentoniteBagWeightKg > 0
      ? raw.bentoniteBagWeightKg
      : defaults.bentoniteBagWeightKg;

  let waterRatio =
    raw?.waterRatio !== undefined && Number.isFinite(raw.waterRatio)
      ? Math.max(0, raw.waterRatio)
      : defaults.waterRatio;
  let cementRatio =
    raw?.cementRatio !== undefined && Number.isFinite(raw.cementRatio)
      ? Math.max(0, raw.cementRatio)
      : defaults.cementRatio;
  let bentoniteRatio =
    raw?.bentoniteRatio !== undefined && Number.isFinite(raw.bentoniteRatio)
      ? Math.max(0, raw.bentoniteRatio)
      : defaults.bentoniteRatio;
  let cementBagsPerMix =
    raw?.cementBagsPerMix && raw.cementBagsPerMix > 0
      ? raw.cementBagsPerMix
      : defaults.cementBagsPerMix;

  const manualWaterRatio =
    raw?.manualWaterRatio !== undefined && Number.isFinite(raw.manualWaterRatio)
      ? Math.max(0, raw.manualWaterRatio)
      : defaults.manualWaterRatio ?? 2.5;
  const manualCementRatio =
    raw?.manualCementRatio !== undefined && Number.isFinite(raw.manualCementRatio)
      ? Math.max(0, raw.manualCementRatio)
      : defaults.manualCementRatio ?? 1;
  const manualBentoniteRatio =
    raw?.manualBentoniteRatio !== undefined && Number.isFinite(raw.manualBentoniteRatio)
      ? Math.max(0, raw.manualBentoniteRatio)
      : defaults.manualBentoniteRatio ?? 0.2;

  let cementPerMixKg: number;
  let waterPerMixL: number;
  let bentonitePerMixKg: number;
  let batchWaterL: number | null;
  let batchCementKg: number | null;
  let batchBentoniteKg: number | null;

  if (inputMode === 'amounts') {
    batchWaterL = raw?.batchWaterL === null ? null : Math.max(0, raw?.batchWaterL ?? 0);
    batchCementKg = raw?.batchCementKg === null ? null : Math.max(0, raw?.batchCementKg ?? 0);
    batchBentoniteKg =
      raw?.batchBentoniteKg === null ? null : Math.max(0, raw?.batchBentoniteKg ?? 0);

    waterPerMixL = batchWaterL ?? 0;
    cementPerMixKg = batchCementKg ?? 0;
    bentonitePerMixKg = batchBentoniteKg ?? 0;

    if (cementPerMixKg > 0) {
      waterRatio = roundPrecision(waterPerMixL / cementPerMixKg, 3);
      cementRatio = 1;
      bentoniteRatio = roundPrecision(bentonitePerMixKg / cementPerMixKg, 3);
    } else {
      waterRatio = roundPrecision(waterPerMixL, 2);
      cementRatio = 0;
      bentoniteRatio = roundPrecision(bentonitePerMixKg, 2);
    }

    cementBagsPerMix =
      cementBagWeightKg > 0
        ? roundPrecision(cementPerMixKg / cementBagWeightKg, 3)
        : 0;
  } else {
    cementPerMixKg = cementBagsPerMix * cementBagWeightKg;
    waterPerMixL =
      cementRatio > 0 ? cementPerMixKg * (waterRatio / cementRatio) : 0;
    bentonitePerMixKg =
      cementRatio > 0 ? cementPerMixKg * (bentoniteRatio / cementRatio) : 0;

    // Preserve any user-entered Amounts tab values if stored; otherwise derive sensible defaults
    batchWaterL =
      raw?.batchWaterL !== undefined
        ? raw.batchWaterL
        : roundPrecision(waterPerMixL, 2);
    batchCementKg =
      raw?.batchCementKg !== undefined
        ? raw.batchCementKg
        : roundPrecision(cementPerMixKg, 2);
    batchBentoniteKg =
      raw?.batchBentoniteKg !== undefined
        ? raw.batchBentoniteKg
        : roundPrecision(bentonitePerMixKg, 2);
  }

  const topUpRemainingDepth =
    raw?.topUpRemainingDepth !== undefined &&
    raw.topUpRemainingDepth !== null &&
    Number.isFinite(raw.topUpRemainingDepth)
      ? Math.max(0, raw.topUpRemainingDepth)
      : null;

  const config: GroutMixConfig = {
    boreholeDiameterMm: raw?.boreholeDiameterMm ?? defaults.boreholeDiameterMm,
    casingOuterDiameterMm:
      raw?.casingOuterDiameterMm ?? defaults.casingOuterDiameterMm,
    wastagePercent:
      raw?.wastagePercent !== undefined && Number.isFinite(raw.wastagePercent)
        ? Math.max(0, raw.wastagePercent)
        : defaults.wastagePercent,
    cementBagWeightKg,
    bentoniteBagWeightKg,
    waterRatio,
    cementRatio,
    bentoniteRatio,
    cementBagsPerMix,
    inputMode,
    manualBaseMaterial,
    manualBaseAmount,
    manualWaterRatio,
    manualCementRatio,
    manualBentoniteRatio,
    topUpRemainingDepth,
    batchWaterL,
    batchCementKg,
    batchBentoniteKg,
    ...(raw?.startEstimate ? { startEstimate: raw.startEstimate } : {}),
    ...(raw?.legacyAutoRecalcSnapshot
      ? { legacyAutoRecalcSnapshot: raw.legacyAutoRecalcSnapshot }
      : {}),
  };

  const toMetres = (val: number) => (unit === 'ft' ? val * 0.3048 : val);
  const boreholeDepthM =
    inst.boreholeDepth !== null && inst.boreholeDepth !== undefined
      ? toMetres(Math.max(0, inst.boreholeDepth))
      : null;
  const casingBottomM =
    inst.casingBottomDepth !== null && inst.casingBottomDepth !== undefined
      ? toMetres(Math.max(0, inst.casingBottomDepth))
      : null;

  const groutedLengthM = boreholeDepthM ?? casingBottomM ?? 0;
  const casedLengthM =
    casingBottomM !== null
      ? Math.min(groutedLengthM, casingBottomM)
      : groutedLengthM;
  const openPocketLengthM = Math.max(0, groutedLengthM - casedLengthM);

  const bhRadiusM = Math.max(0, (config.boreholeDiameterMm ?? 0) / 2000);
  const casingRadiusM = Math.max(0, (config.casingOuterDiameterMm ?? 0) / 2000);
  const boreholeAreaM2 = Math.PI * bhRadiusM * bhRadiusM;
  const casingAreaM2 = Math.PI * casingRadiusM * casingRadiusM;
  const annularAreaM2 = Math.max(0, boreholeAreaM2 - casingAreaM2);
  const neatVolumeL =
    (annularAreaM2 * casedLengthM + boreholeAreaM2 * openPocketLengthM) * 1000;
  const designVolumeL = neatVolumeL * (1 + config.wastagePercent / 100);

  // Absolute volume yield using standard specific gravities (Cement 3.15, Bentonite 2.65, Water 1.00)
  const yieldPerMixL =
    waterPerMixL + cementPerMixKg / 3.15 + bentonitePerMixKg / 2.65;

  // Isolated Manual Top-up Calculation (does NOT affect main borehole recipe or other tabs)
  const baseAmt = manualBaseAmount ?? 0;
  let manualWaterL = 0;
  let manualCementKg = 0;
  let manualBentoniteKg = 0;

  if (manualBaseMaterial === 'water') {
    manualWaterL = baseAmt;
    if (manualWaterRatio > 0) {
      manualCementKg = baseAmt * (manualCementRatio / manualWaterRatio);
      manualBentoniteKg = baseAmt * (manualBentoniteRatio / manualWaterRatio);
    }
  } else if (manualBaseMaterial === 'cement') {
    manualCementKg = baseAmt;
    if (manualCementRatio > 0) {
      manualWaterL = baseAmt * (manualWaterRatio / manualCementRatio);
      manualBentoniteKg = baseAmt * (manualBentoniteRatio / manualCementRatio);
    }
  } else {
    manualBentoniteKg = baseAmt;
    if (manualBentoniteRatio > 0) {
      manualWaterL = baseAmt * (manualWaterRatio / manualBentoniteRatio);
      manualCementKg = baseAmt * (manualCementRatio / manualBentoniteRatio);
    }
  }

  const manualYieldPerBatchL =
    manualWaterL + manualCementKg / 3.15 + manualBentoniteKg / 2.65;
  const manualTotalMassKg = manualWaterL + manualCementKg + manualBentoniteKg;
  const manualSlurryDensityKgPerL =
    manualYieldPerBatchL > 0 ? manualTotalMassKg / manualYieldPerBatchL : 0;

  let topUpRemainingDepthM: number | null = null;
  let topUpNeatVolumeL: number | null = null;
  let topUpDesignVolumeL: number | null = null;
  let topUpWaterL: number | null = null;
  let topUpCementKg: number | null = null;
  let topUpBentoniteKg: number | null = null;
  let topUpCementBagsExact: number | null = null;
  let topUpCementBagsCeil: number | null = null;
  let topUpBentoniteBagsExact: number | null = null;
  let topUpBentoniteBagsCeil: number | null = null;
  let topUpBatchesExact: number | null = null;
  let topUpBatchesCeil: number | null = null;

  if (topUpRemainingDepth !== null && topUpRemainingDepth > 0) {
    topUpRemainingDepthM = toMetres(topUpRemainingDepth);
    const topUpCasedM =
      casingBottomM !== null
        ? Math.min(topUpRemainingDepthM, casingBottomM)
        : topUpRemainingDepthM;
    const topUpOpenM = Math.max(0, topUpRemainingDepthM - topUpCasedM);
    topUpNeatVolumeL =
      (annularAreaM2 * topUpCasedM + boreholeAreaM2 * topUpOpenM) * 1000;
    topUpDesignVolumeL = topUpNeatVolumeL * (1 + config.wastagePercent / 100);

    const ratioUnitYieldL =
      manualWaterRatio + manualCementRatio / 3.15 + manualBentoniteRatio / 2.65;
    if (ratioUnitYieldL > 0) {
      const scale = topUpDesignVolumeL / ratioUnitYieldL;
      topUpWaterL = scale * manualWaterRatio;
      topUpCementKg = scale * manualCementRatio;
      topUpBentoniteKg = scale * manualBentoniteRatio;
    } else {
      topUpWaterL = 0;
      topUpCementKg = 0;
      topUpBentoniteKg = 0;
    }

    topUpCementBagsExact =
      config.cementBagWeightKg > 0 ? topUpCementKg / config.cementBagWeightKg : 0;
    topUpCementBagsCeil =
      topUpCementBagsExact > 0 ? Math.ceil(topUpCementBagsExact) : 0;

    topUpBentoniteBagsExact =
      config.bentoniteBagWeightKg > 0
        ? topUpBentoniteKg / config.bentoniteBagWeightKg
        : 0;
    topUpBentoniteBagsCeil =
      topUpBentoniteBagsExact > 0 ? Math.ceil(topUpBentoniteBagsExact) : 0;

    topUpBatchesExact =
      manualYieldPerBatchL > 0
        ? topUpDesignVolumeL / manualYieldPerBatchL
        : null;
    topUpBatchesCeil =
      topUpBatchesExact !== null && topUpBatchesExact > 0
        ? Math.ceil(topUpBatchesExact)
        : topUpBatchesExact === 0
        ? 0
        : null;
  }
  const totalMassPerMixKg = waterPerMixL + cementPerMixKg + bentonitePerMixKg;
  const slurryDensityKgPerL =
    yieldPerMixL > 0 ? totalMassPerMixKg / yieldPerMixL : 0;

  const estimatedMixesExact =
    yieldPerMixL > 0 ? designVolumeL / yieldPerMixL : 0;
  const estimatedMixesCeil =
    estimatedMixesExact > 0 ? Math.ceil(estimatedMixesExact) : 0;
  const estimatedCementKg = estimatedMixesExact * cementPerMixKg;
  const estimatedCementBagsExact =
    config.cementBagWeightKg > 0
      ? estimatedCementKg / config.cementBagWeightKg
      : 0;
  const estimatedCementBagsCeil =
    estimatedCementBagsExact > 0 ? Math.ceil(estimatedCementBagsExact) : 0;
  const estimatedBentoniteKg = estimatedMixesExact * bentonitePerMixKg;
  const estimatedBentoniteBagsExact =
    config.bentoniteBagWeightKg > 0
      ? estimatedBentoniteKg / config.bentoniteBagWeightKg
      : 0;
  const estimatedBentoniteBagsCeil =
    estimatedBentoniteBagsExact > 0 ? Math.ceil(estimatedBentoniteBagsExact) : 0;
  const estimatedWaterL = estimatedMixesExact * waterPerMixL;

  const diaryEntries = [...(inst.siteDiary ?? [])].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  const totalMixesDone = diaryEntries.reduce(
    (sum, entry) =>
      sum + (Number.isFinite(entry.mixesCount) ? Math.max(0, entry.mixesCount) : 0),
    0
  );

  const fallbackPerMix = {
    waterL: waterPerMixL,
    cementKg: cementPerMixKg,
    bentoniteKg: bentonitePerMixKg,
    volumeL: yieldPerMixL,
  };

  let totalGroutPumpedL = 0;
  let totalCementKg = 0;
  let totalBentoniteKg = 0;
  let totalWaterL = 0;

  for (const entry of diaryEntries) {
    const resolved = resolveDiaryEntryMaterials(entry, fallbackPerMix);
    totalGroutPumpedL += resolved.volumeL;
    totalCementKg += resolved.cementKg;
    totalBentoniteKg += resolved.bentoniteKg;
    totalWaterL += resolved.waterL;
  }

  const liveStartEstimate: GroutStartEstimate = {
    capturedAt: '',
    boreholeDiameterMm: config.boreholeDiameterMm,
    casingOuterDiameterMm: config.casingOuterDiameterMm,
    wastagePercent: config.wastagePercent,
    cementBagWeightKg: config.cementBagWeightKg,
    bentoniteBagWeightKg: config.bentoniteBagWeightKg,
    waterRatio: config.waterRatio,
    cementRatio: config.cementRatio,
    bentoniteRatio: config.bentoniteRatio,
    cementBagsPerMix: config.cementBagsPerMix,
    groutedLengthM: roundPrecision(groutedLengthM, 2),
    casedLengthM: roundPrecision(casedLengthM, 2),
    openPocketLengthM: roundPrecision(openPocketLengthM, 2),
    neatVolumeL: roundPrecision(neatVolumeL, 1),
    designVolumeL: roundPrecision(designVolumeL, 1),
    cementPerMixKg: roundPrecision(cementPerMixKg, 2),
    bentonitePerMixKg: roundPrecision(bentonitePerMixKg, 2),
    waterPerMixL: roundPrecision(waterPerMixL, 2),
    yieldPerMixL: roundPrecision(yieldPerMixL, 2),
    slurryDensityKgPerL: roundPrecision(slurryDensityKgPerL, 3),
    estimatedMixesExact: roundPrecision(estimatedMixesExact, 2),
    estimatedMixesCeil,
    estimatedCementKg: roundPrecision(estimatedCementKg, 2),
    estimatedCementBagsExact: roundPrecision(estimatedCementBagsExact, 2),
    estimatedCementBagsCeil,
    estimatedBentoniteKg: roundPrecision(estimatedBentoniteKg, 2),
    estimatedBentoniteBagsExact: roundPrecision(estimatedBentoniteBagsExact, 2),
    estimatedBentoniteBagsCeil,
    estimatedWaterL: roundPrecision(estimatedWaterL, 2),
  };

  const hasLockedStartEstimate = Boolean(
    raw?.startEstimate &&
      Number.isFinite(raw.startEstimate.designVolumeL) &&
      Number.isFinite(raw.startEstimate.estimatedCementKg)
  );

  const startEstimate: GroutStartEstimate = hasLockedStartEstimate
    ? raw!.startEstimate!
    : liveStartEstimate;

  const volumeDiffVsNeatL = totalGroutPumpedL - startEstimate.neatVolumeL;

  const cemBagWeight =
    startEstimate.cementBagWeightKg > 0
      ? startEstimate.cementBagWeightKg
      : config.cementBagWeightKg;
  const bentBagWeight =
    startEstimate.bentoniteBagWeightKg > 0
      ? startEstimate.bentoniteBagWeightKg
      : config.bentoniteBagWeightKg;

  const totalCementBagsExact =
    cemBagWeight > 0 ? totalCementKg / cemBagWeight : 0;
  const totalCementBagsCeil =
    totalCementBagsExact > 0 ? Math.ceil(totalCementBagsExact) : 0;

  const totalBentoniteBagsExact =
    bentBagWeight > 0 ? totalBentoniteKg / bentBagWeight : 0;
  const totalBentoniteBagsCeil =
    totalBentoniteBagsExact > 0 ? Math.ceil(totalBentoniteBagsExact) : 0;

  // Aggregate casing sections and total lengths grouped by dimension
  const casingMap = new Map<string, CasingUsageTotal>();
  let totalCasingSections = 0;
  let totalCasingLength = 0;

  for (const entry of diaryEntries) {
    const cu = entry.casingUsage;
    if (!cu) continue;
    const dimLabel = (cu.dimension || '').trim();
    const secLen =
      cu.sectionLength !== null &&
      cu.sectionLength !== undefined &&
      Number.isFinite(cu.sectionLength)
        ? Math.max(0, cu.sectionLength)
        : 0;
    const secCnt =
      cu.sectionsCount !== null &&
      cu.sectionsCount !== undefined &&
      Number.isFinite(cu.sectionsCount)
        ? Math.max(0, cu.sectionsCount)
        : 0;
    if (!dimLabel && secLen <= 0 && secCnt <= 0) continue;

    const displayDim = dimLabel || 'Unspecified Casing';
    const key = displayDim.toLowerCase();
    const entryLen = secLen * secCnt;
    totalCasingSections += secCnt;
    totalCasingLength += entryLen;

    const prev = casingMap.get(key);
    if (prev) {
      prev.totalSections = roundPrecision(prev.totalSections + secCnt, 2);
      prev.totalLength = roundPrecision(prev.totalLength + entryLen, 2);
    } else {
      casingMap.set(key, {
        dimension: displayDim,
        totalSections: roundPrecision(secCnt, 2),
        totalLength: roundPrecision(entryLen, 2),
      });
    }
  }

  return {
    config,
    groutedLengthM: roundPrecision(groutedLengthM, 2),
    casedLengthM: roundPrecision(casedLengthM, 2),
    openPocketLengthM: roundPrecision(openPocketLengthM, 2),
    annularAreaM2: roundPrecision(annularAreaM2, 5),
    neatVolumeL: roundPrecision(neatVolumeL, 1),
    designVolumeL: roundPrecision(designVolumeL, 1),
    cementPerMixKg: roundPrecision(cementPerMixKg, 2),
    bentonitePerMixKg: roundPrecision(bentonitePerMixKg, 2),
    waterPerMixL: roundPrecision(waterPerMixL, 2),
    yieldPerMixL: roundPrecision(yieldPerMixL, 2),
    slurryDensityKgPerL: roundPrecision(slurryDensityKgPerL, 3),
    estimatedMixesExact: roundPrecision(estimatedMixesExact, 2),
    estimatedMixesCeil,
    estimatedCementKg: roundPrecision(estimatedCementKg, 2),
    estimatedCementBagsExact: roundPrecision(estimatedCementBagsExact, 2),
    estimatedCementBagsCeil,
    estimatedBentoniteKg: roundPrecision(estimatedBentoniteKg, 2),
    estimatedBentoniteBagsExact: roundPrecision(estimatedBentoniteBagsExact, 2),
    estimatedBentoniteBagsCeil,
    estimatedWaterL: roundPrecision(estimatedWaterL, 2),
    diaryEntries,
    totalMixesDone: roundPrecision(totalMixesDone, 2),
    totalGroutPumpedL: roundPrecision(totalGroutPumpedL, 2),
    volumeDiffVsNeatL: roundPrecision(volumeDiffVsNeatL, 1),
    totalCementKg: roundPrecision(totalCementKg, 2),
    totalCementBagsExact: roundPrecision(totalCementBagsExact, 2),
    totalCementBagsCeil,
    totalBentoniteKg: roundPrecision(totalBentoniteKg, 2),
    totalBentoniteBagsExact: roundPrecision(totalBentoniteBagsExact, 2),
    totalBentoniteBagsCeil,
    totalWaterL: roundPrecision(totalWaterL, 2),
    casingUsageTotals: Array.from(casingMap.values()),
    totalCasingSections: roundPrecision(totalCasingSections, 2),
    totalCasingLength: roundPrecision(totalCasingLength, 2),
    startEstimate,
    hasLockedStartEstimate,
    manualTopUp: {
      waterRatio: manualWaterRatio,
      cementRatio: manualCementRatio,
      bentoniteRatio: manualBentoniteRatio,
      waterPerBatchL: roundPrecision(manualWaterL, 2),
      cementPerBatchKg: roundPrecision(manualCementKg, 2),
      bentonitePerBatchKg: roundPrecision(manualBentoniteKg, 2),
      yieldPerBatchL: roundPrecision(manualYieldPerBatchL, 2),
      slurryDensityKgPerL: roundPrecision(manualSlurryDensityKgPerL, 3),
      remainingDepthM:
        topUpRemainingDepthM !== null ? roundPrecision(topUpRemainingDepthM, 2) : null,
      neatVolumeL:
        topUpNeatVolumeL !== null ? roundPrecision(topUpNeatVolumeL, 2) : null,
      designVolumeL:
        topUpDesignVolumeL !== null ? roundPrecision(topUpDesignVolumeL, 2) : null,
      totalWaterL:
        topUpWaterL !== null ? roundPrecision(topUpWaterL, 2) : null,
      totalCementKg:
        topUpCementKg !== null ? roundPrecision(topUpCementKg, 2) : null,
      cementBagsExact:
        topUpCementBagsExact !== null
          ? roundPrecision(topUpCementBagsExact, 2)
          : null,
      cementBagsCeil: topUpCementBagsCeil,
      totalBentoniteKg:
        topUpBentoniteKg !== null ? roundPrecision(topUpBentoniteKg, 2) : null,
      bentoniteBagsExact:
        topUpBentoniteBagsExact !== null
          ? roundPrecision(topUpBentoniteBagsExact, 2)
          : null,
      bentoniteBagsCeil: topUpBentoniteBagsCeil,
      batchesExact:
        topUpBatchesExact !== null ? roundPrecision(topUpBatchesExact, 2) : null,
      batchesCeil: topUpBatchesCeil,
    },
  };
}

// ---------- Vibrating Wire Piezometer (VWP) Helpers ----------

export const KPA_PER_MH2O = 9.80665;
export const KPA_TO_MH2O_MULTIPLIER = 0.101972;

/**
 * Parses standard numbers and scientific notation such as "-1.03095E-1",
 * "-1.03095e-01", or "-1.03095 x 10^-1".
 */
export function parseScientificNumber(raw: string): number | null {
  let cleaned = raw.trim();
  if (!cleaned) return null;

  // Handle "x 10^n" or "* 10^n" format
  cleaned = cleaned
    .replace(/\u2212|−/g, '-')
    .replace(/\s*[xX×*]\s*10\^?\s*([+-]?\d+)/, 'e$1')
    .replace(/\s+/g, '');

  // Support European decimal comma when no dot is present
  if (cleaned.includes(',') && !cleaned.includes('.')) {
    cleaned = cleaned.replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }

  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Formats any finite number fully in decimal digits without scientific "e"/"E" notation.
 * Example: -1.03095E-1 -> "-0.103095"
 */
export function formatFullDecimalDigits(
  val: number | null | undefined,
  maxDecimals = 10
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  if (Object.is(val, -0) || val === 0) return '0';

  const fixed = val.toFixed(maxDecimals);
  // Trim trailing zeros after decimal point cleanly
  const trimmed = fixed.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  return trimmed === '-0' ? '0' : trimmed;
}

/**
 * Converts Vibrating Wire frequency (Hz) to B-scale Digits:
 * Digits = Hz^2 * 10^(-3)
 */
export function hzToDigits(hz: number | null | undefined): number | null {
  if (hz === null || hz === undefined || !Number.isFinite(hz) || hz < 0) {
    return null;
  }
  return roundPrecision(hz * hz * 1e-3, 3);
}

/**
 * Converts B-scale Digits back to Vibrating Wire frequency (Hz):
 * Hz = sqrt(Digits * 1000)
 */
export function digitsToHz(digits: number | null | undefined): number | null {
  if (digits === null || digits === undefined || !Number.isFinite(digits) || digits < 0) {
    return null;
  }
  return roundPrecision(Math.sqrt(digits * 1000), 2);
}

export function kpaFactorToMh2o(
  kpaPerDigit: number | null | undefined
): number | null {
  if (kpaPerDigit === null || kpaPerDigit === undefined || !Number.isFinite(kpaPerDigit)) {
    return null;
  }
  return roundPrecision(kpaPerDigit * KPA_TO_MH2O_MULTIPLIER, 10);
}

export function mh2oFactorToKpa(
  mh2oPerDigit: number | null | undefined
): number | null {
  if (
    mh2oPerDigit === null ||
    mh2oPerDigit === undefined ||
    !Number.isFinite(mh2oPerDigit)
  ) {
    return null;
  }
  return roundPrecision(mh2oPerDigit / KPA_TO_MH2O_MULTIPLIER, 9);
}

export function resolveVwpInstallationType(
  sensor: VwpSensorEntry
): VwpInstallationType {
  if (
    sensor.installationType === 'fully_grouted' ||
    sensor.installationType === 'sand_filter'
  ) {
    return sensor.installationType;
  }
  const hasLegacyFilterOrSeal =
    (sensor.sandFromDepth !== null && sensor.sandFromDepth !== undefined) ||
    (sensor.sandToDepth !== null && sensor.sandToDepth !== undefined) ||
    (sensor.sandFromMaod !== null && sensor.sandFromMaod !== undefined) ||
    (sensor.sandToMaod !== null && sensor.sandToMaod !== undefined) ||
    Boolean(sensor.bentoniteAboveEnabled) ||
    (sensor.bentoniteAboveFromDepth !== null &&
      sensor.bentoniteAboveFromDepth !== undefined) ||
    (sensor.bentoniteAboveToDepth !== null &&
      sensor.bentoniteAboveToDepth !== undefined) ||
    Boolean(sensor.bentoniteBelowEnabled) ||
    (sensor.bentoniteBelowFromDepth !== null &&
      sensor.bentoniteBelowFromDepth !== undefined) ||
    (sensor.bentoniteBelowToDepth !== null &&
      sensor.bentoniteBelowToDepth !== undefined);
  return hasLegacyFilterOrSeal ? 'sand_filter' : 'fully_grouted';
}

export interface ResolvedVwpZoneInterval {
  fromBgl: number | null;
  toBgl: number | null;
  topElev: number | null;
  bottomElev: number | null;
}

export function resolveVwpZoneInterval(
  fromDepth: number | null | undefined,
  toDepth: number | null | undefined,
  fromMaod: number | null | undefined,
  toMaod: number | null | undefined,
  glVal: number | null
): ResolvedVwpZoneInterval {
  const rawFromBgl =
    fromDepth !== null && fromDepth !== undefined && Number.isFinite(fromDepth)
      ? fromDepth
      : glVal !== null &&
          fromMaod !== null &&
          fromMaod !== undefined &&
          Number.isFinite(fromMaod)
        ? roundPrecision(Math.max(0, glVal - fromMaod), 3)
        : null;
  const rawToBgl =
    toDepth !== null && toDepth !== undefined && Number.isFinite(toDepth)
      ? toDepth
      : glVal !== null &&
          toMaod !== null &&
          toMaod !== undefined &&
          Number.isFinite(toMaod)
        ? roundPrecision(Math.max(0, glVal - toMaod), 3)
        : null;

  const fromBgl =
    rawFromBgl !== null && rawToBgl !== null
      ? Math.min(rawFromBgl, rawToBgl)
      : rawFromBgl;
  const toBgl =
    rawFromBgl !== null && rawToBgl !== null
      ? Math.max(rawFromBgl, rawToBgl)
      : rawToBgl;

  const rawTopElev =
    fromMaod !== null && fromMaod !== undefined && Number.isFinite(fromMaod)
      ? fromMaod
      : glVal !== null && fromBgl !== null
        ? roundPrecision(glVal - fromBgl, 3)
        : null;
  const rawBottomElev =
    toMaod !== null && toMaod !== undefined && Number.isFinite(toMaod)
      ? toMaod
      : glVal !== null && toBgl !== null
        ? roundPrecision(glVal - toBgl, 3)
        : null;

  const topElev =
    rawTopElev !== null && rawBottomElev !== null
      ? Math.max(rawTopElev, rawBottomElev)
      : rawTopElev;
  const bottomElev =
    rawTopElev !== null && rawBottomElev !== null
      ? Math.min(rawTopElev, rawBottomElev)
      : rawBottomElev;

  return { fromBgl, toBgl, topElev, bottomElev };
}

export function resolveVwpInitialReading(sensor: VwpSensorEntry): {
  usedMode: 'bucket';
  digits: number | null;
  hz: number | null;
} {
  const bucketDigits =
    sensor.bucketBaseReading.digits ?? hzToDigits(sensor.bucketBaseReading.hz);

  return {
    usedMode: 'bucket',
    digits: bucketDigits,
    hz: sensor.bucketBaseReading.hz ?? digitsToHz(bucketDigits),
  };
}

export function computeVwpHeadMh2o(
  initialDigits: number | null | undefined,
  installedDigits: number | null | undefined,
  linearMh2oFactor: number | null | undefined
): {
  deltaDigits: number | null;
  headMh2o: number | null;
  equivalentKpa: number | null;
} {
  if (
    initialDigits === null ||
    initialDigits === undefined ||
    installedDigits === null ||
    installedDigits === undefined ||
    linearMh2oFactor === null ||
    linearMh2oFactor === undefined ||
    !Number.isFinite(initialDigits) ||
    !Number.isFinite(installedDigits) ||
    !Number.isFinite(linearMh2oFactor)
  ) {
    return { deltaDigits: null, headMh2o: null, equivalentKpa: null };
  }

  // Exact user formula:
  // (Installed readings - Base readings) * Linear mH2O factor
  const deltaDigits = roundPrecision(installedDigits - initialDigits, 3);
  const headMh2o = roundPrecision(deltaDigits * linearMh2oFactor, 4);
  const equivalentKpa = roundPrecision(headMh2o / KPA_TO_MH2O_MULTIPLIER, 3);
  return { deltaDigits, headMh2o, equivalentKpa };
}

export const VWP_THERMISTOR_C1 = 0.00140416;
export const VWP_THERMISTOR_C2 = 0.000237094;
export const VWP_THERMISTOR_C3 = 0.000000101;

/**
 * Converts VWP thermistor resistance (Ohms) to °C:
 * ((1 / (C1 + C2*ln(raw + 0.0001) + C3*(ln(raw + 0.0001)^3))) - 273.15)
 */
export function thermistorOhmsToCelsius(
  ohms: number | null | undefined
): number | null {
  if (ohms === null || ohms === undefined || !Number.isFinite(ohms) || ohms < 0) {
    return null;
  }
  const lnR = Math.log(ohms + 0.0001);
  const denom =
    VWP_THERMISTOR_C1 +
    VWP_THERMISTOR_C2 * lnR +
    VWP_THERMISTOR_C3 * Math.pow(lnR, 3);
  if (!Number.isFinite(denom) || denom <= 0) {
    return null;
  }
  return roundPrecision(1 / denom - 273.15, 2);
}

// ---------- Schematic Text Scale & SVG Multiline Helpers ----------

export const SCHEMATIC_TEXT_SCALE_KEY = 'geotech_schematic_text_scale';
export const DEFAULT_SCHEMATIC_TEXT_SCALE = 1.2;
export const MIN_SCHEMATIC_TEXT_SCALE = 0.8;
export const MAX_SCHEMATIC_TEXT_SCALE = 1.6;

export function loadSchematicTextScale(): number {
  try {
    const raw = localStorage.getItem(SCHEMATIC_TEXT_SCALE_KEY);
    if (!raw) return DEFAULT_SCHEMATIC_TEXT_SCALE;
    const num = Number(raw);
    if (Number.isFinite(num)) {
      return roundPrecision(
        Math.min(MAX_SCHEMATIC_TEXT_SCALE, Math.max(MIN_SCHEMATIC_TEXT_SCALE, num)),
        2
      );
    }
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_SCHEMATIC_TEXT_SCALE;
}

export function saveSchematicTextScale(scale: number): void {
  try {
    const clamped = roundPrecision(
      Math.min(MAX_SCHEMATIC_TEXT_SCALE, Math.max(MIN_SCHEMATIC_TEXT_SCALE, scale)),
      2
    );
    localStorage.setItem(SCHEMATIC_TEXT_SCALE_KEY, String(clamped));
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Wraps multiline text into lines <= maxChars while preserving user Enter line breaks.
 */
export function wrapSvgText(text: string, maxChars: number): string[] {
  const safeMax = Math.max(8, Math.floor(maxChars));
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    const words = trimmed.split(/\s+/);
    let current = '';

    for (const word of words) {
      if (word.length > safeMax) {
        if (current) {
          out.push(current);
          current = '';
        }
        for (let i = 0; i < word.length; i += safeMax) {
          out.push(word.slice(i, i + safeMax));
        }
        continue;
      }
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length <= safeMax) {
        current = candidate;
      } else {
        if (current) out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
  }

  return out;
}

/**
 * Fits a geological stratum description + depth range into a schematic box,
 * automatically wrapping across multiple lines and stepping font size down slightly
 * only when needed so detailed strata text remains legible without overlapping adjacent layers.
 */
export function fitStrataSvgLabels(params: {
  fromDepth: number;
  toDepth: number;
  unit: ReadingUnit;
  description: string;
  boxWidth: number;
  boxHeight: number;
  baseFontSize: number;
}): { lines: string[]; fontSize: number; lineHeight: number } {
  const { fromDepth, toDepth, unit, description, boxWidth, boxHeight, baseFontSize } = params;
  const depthTag = `(${fromDepth}-${toDepth}${unit})`;
  const desc = (description || '').trim();
  const fullText = desc ? `${desc}\n${depthTag}` : depthTag;

  if (boxHeight < 11) {
    return { lines: [], fontSize: baseFontSize, lineHeight: baseFontSize * 1.2 };
  }

  const candidateScales = [1, 0.9, 0.8, 0.72];
  let bestLines: string[] = [];
  let bestFontSize = baseFontSize;
  let bestLineH = baseFontSize * 1.22;

  for (const s of candidateScales) {
    const fs = Math.max(7.5, roundPrecision(baseFontSize * s, 2));
    const lineH = fs * 1.22;
    const availW = Math.max(40, boxWidth - 12);
    const maxChars = Math.max(12, Math.floor(availW / (fs * 0.52)));

    // Try putting depthTag inline on the last line if short enough; otherwise wrap with depthTag on final line
    const descLines = desc ? wrapSvgText(desc, maxChars) : [];
    let combined: string[];
    if (descLines.length === 0) {
      combined = [depthTag];
    } else {
      const last = descLines[descLines.length - 1];
      if (last.length + 1 + depthTag.length <= maxChars) {
        combined = [...descLines.slice(0, -1), `${last} ${depthTag}`];
      } else {
        combined = [...descLines, depthTag];
      }
    }

    bestLines = combined;
    bestFontSize = fs;
    bestLineH = lineH;

    if (combined.length * lineH + 4 <= boxHeight) {
      return { lines: combined, fontSize: fs, lineHeight: lineH };
    }
  }

  // Fallback for very thin stratum boxes: fit as many lines as vertically fit without bleeding out
  const maxVisibleLines = Math.max(1, Math.floor((boxHeight - 3) / bestLineH));
  if (bestLines.length <= maxVisibleLines) {
    return { lines: bestLines, fontSize: bestFontSize, lineHeight: bestLineH };
  }

  if (maxVisibleLines === 1) {
    const availW = Math.max(40, boxWidth - 12);
    const maxChars = Math.max(12, Math.floor(availW / (bestFontSize * 0.52)));
    const compact = desc ? `${desc} ${depthTag}` : depthTag;
    const single =
      compact.length <= maxChars
        ? compact
        : `${compact.slice(0, Math.max(4, maxChars - 1))}…`;
    return { lines: [single], fontSize: bestFontSize, lineHeight: bestLineH };
  }

  const sliced = bestLines.slice(0, maxVisibleLines);
  // Keep depth tag on the last visible line if possible
  const lastIdx = sliced.length - 1;
  if (!sliced[lastIdx].includes(depthTag)) {
    const lineText = sliced[lastIdx];
    sliced[lastIdx] =
      lineText.length > 3 ? `${lineText.slice(0, lineText.length - 1)}…` : lineText;
  }
  // Ensure fullText fallback unused warning doesn't happen
  void fullText;
  return { lines: sliced, fontSize: bestFontSize, lineHeight: bestLineH };
}






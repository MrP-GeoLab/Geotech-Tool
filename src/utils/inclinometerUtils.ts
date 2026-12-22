import {
  InclinometerAlertThreshold,
  InclinometerBorehole,
  InclinometerInstallationData,
  InclinometerIpiConfig,
  InclinometerManualSurvey,
  InclinometerProbeRow,
  InclinometerReadingUnitType,
  IpiReadingEpoch,
  IpiSensorNode,
} from '../types/extensometer';
import { createDefaultGroutMixConfig, GroutPreset, roundPrecision, toLocalDateTimeInputValue } from './calculations';

// ============================================================================
// Verified Geotechnical Inclinometer Grout Mix Presets (Mikkelsen / RST / Geokon)
// Always mix Water + Cement first, then add Bentonite slowly while circulating!
// ============================================================================

export const INCLINOMETER_GROUT_PRESETS: GroutPreset[] = [
  {
    id: 'inc-stiff-medium',
    label: 'Inclinometer: Stiff / Medium Soil (2.5 : 1 : 0.30)',
    description:
      'Mikkelsen/RST standard for stiff-to-medium clay & dense sand (~2.5 L water : 1 kg cement : 0.30 kg bentonite; 28-day UCS ~350 kPa)',
    waterRatio: 2.5,
    cementRatio: 1,
    bentoniteRatio: 0.3,
  },
  {
    id: 'inc-soft-soil',
    label: 'Inclinometer: Soft / Compressible Soil (5.5 : 1 : 0.45)',
    description:
      'High-flexibility mix for soft clay/peat (~275 L water : 50 kg cement : 22.5 kg bentonite) so casing moves freely with ground',
    waterRatio: 5.5,
    cementRatio: 1,
    bentoniteRatio: 0.45,
  },
  {
    id: 'inc-hard-rock',
    label: 'Inclinometer: Rock / Retaining Wall (1.8 : 1 : 0.15)',
    description:
      'Higher stiffness mix for rock sockets, concrete diaphragm walls, or bored piles',
    waterRatio: 1.8,
    cementRatio: 1,
    bentoniteRatio: 0.15,
  },
];

export const INCLINOMETER_CASING_SPECS = [
  {
    odMm: 70,
    idMm: 59,
    label: '70 mm OD (59 mm ID) — Standard Manual & IPI',
    recommendedHoleMm: 100,
  },
  {
    odMm: 85,
    idMm: 73,
    label: '85 mm OD (73 mm ID) — Deep / High-Deflection / Large IPI',
    recommendedHoleMm: 125,
  },
];

export const INCLINOMETER_COUPLING_LABELS: Record<
  InclinometerInstallationData['couplingType'],
  string
> = {
  quick_lock: 'Quick-Lock / Snap-Seal (Self-Aligning)',
  snap_seal: 'Snap-Seal Watertight O-Ring',
  flush_threaded: 'Flush-Threaded Coupling',
  telescopic: 'Telescopic Settlement Coupling (±150 mm)',
};

// ============================================================================
// Compass Azimuth & Groove Orientation Helpers
// ============================================================================

export function normalizeAzimuth(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

export function getGrooveBearings(aPlusDeg: number): {
  aPlus: number;
  aMinus: number;
  bPlus: number;
  bMinus: number;
} {
  const aPlus = normalizeAzimuth(aPlusDeg);
  return {
    aPlus,
    aMinus: normalizeAzimuth(aPlus + 180),
    bPlus: normalizeAzimuth(aPlus + 90),
    bMinus: normalizeAzimuth(aPlus + 270),
  };
}

export function formatCompassCardinal(deg: number): string {
  const d = normalizeAzimuth(deg);
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(d / 22.5) % 16];
}

// ============================================================================
// Manual Survey Visibility & Custom Alert Threshold Helpers
// ============================================================================

export const INCLINOMETER_ALERT_COLORS = [
  '#eab308', // Yellow / Amber-light
  '#d97706', // Amber
  '#ea580c', // Orange
  '#dc2626', // Red
  '#9333ea', // Purple
  '#0284c7', // Sky
];

export const INCLINOMETER_SERIES_COLORS = [
  '#0284c7',
  '#0f766e',
  '#ea580c',
  '#4f46e5',
  '#be123c',
  '#ca8a04',
  '#334155',
];

export function isManualSurveyVisible(survey: InclinometerManualSurvey): boolean {
  return survey.visible !== false;
}

export function createDefaultInclinometerAlerts(
  warningMm = 15,
  actionMm = 25
): InclinometerAlertThreshold[] {
  return [
    {
      id: 'inc-alert-warning',
      label: 'Warning',
      thresholdMm: warningMm,
      color: '#d97706',
      enabled: true,
    },
    {
      id: 'inc-alert-action',
      label: 'Action',
      thresholdMm: actionMm,
      color: '#dc2626',
      enabled: true,
    },
  ];
}

export function getEffectiveInclinometerAlerts(
  borehole: InclinometerBorehole
): InclinometerAlertThreshold[] {
  if (Array.isArray(borehole.manualAlerts)) {
    return borehole.manualAlerts;
  }
  return createDefaultInclinometerAlerts(
    borehole.warningDisplacementMm ?? 15,
    borehole.actionDisplacementMm ?? 25
  );
}

export function getEnabledInclinometerAlerts(
  alerts: InclinometerAlertThreshold[]
): InclinometerAlertThreshold[] {
  return alerts
    .filter((a) => a.enabled !== false && Number.isFinite(a.thresholdMm) && a.thresholdMm > 0)
    .sort((a, b) => a.thresholdMm - b.thresholdMm);
}

/**
 * Returns the highest enabled alert threshold breached by `absDisplacementMm`,
 * or null when within safe limits.
 */
export function evaluateInclinometerAlert(
  absDisplacementMm: number,
  alerts: InclinometerAlertThreshold[]
): InclinometerAlertThreshold | null {
  const enabledDesc = getEnabledInclinometerAlerts(alerts).reverse();
  for (const alert of enabledDesc) {
    if (absDisplacementMm >= alert.thresholdMm) {
      return alert;
    }
  }
  return null;
}

/**
 * Keeps legacy warningDisplacementMm / actionDisplacementMm fields aligned
 * with custom manualAlerts so existing reports and exports stay consistent.
 */
export function syncLegacyAlertFields(
  alerts: InclinometerAlertThreshold[]
): { warningDisplacementMm?: number; actionDisplacementMm?: number } {
  const enabled = getEnabledInclinometerAlerts(alerts);
  if (enabled.length === 0) {
    return { warningDisplacementMm: 0, actionDisplacementMm: 0 };
  }
  if (enabled.length === 1) {
    return {
      warningDisplacementMm: enabled[0].thresholdMm,
      actionDisplacementMm: enabled[0].thresholdMm,
    };
  }
  return {
    warningDisplacementMm: enabled[0].thresholdMm,
    actionDisplacementMm: enabled[enabled.length - 1].thresholdMm,
  };
}

// ============================================================================
// Manual Probe Displacement & Checksum QA/QC Computation Engine
// ============================================================================

export interface ComputedInclinometerRow {
  depthM: number;
  a0: number;
  a180: number;
  b0: number;
  b180: number;
  tempC: number | null;
  /** Checksum = A0 + A180 (constant near 0 for healthy sensor/cable) */
  checksumA: number;
  checksumB: number;
  /** Bias-corrected difference = (A0 - A180) / 2 */
  aDiff: number;
  bDiff: number;
  /** Incremental displacement across gauge length L in mm */
  incAMm: number;
  incBMm: number;
  /** Bottom-up cumulative profile (absolute casing shape) in mm */
  cumAMm: number;
  cumBMm: number;
  /** Change vs Baseline (current - baseline) in mm */
  deltaIncAMm: number | null;
  deltaIncBMm: number | null;
  deltaCumAMm: number | null;
  deltaCumBMm: number | null;
  /** Horizontal resultant magnitude sqrt(dA^2 + dB^2) in mm */
  resultantDeltaMm: number | null;
  /** Bearing of resultant movement in degrees clockwise from North */
  resultantBearingDeg: number | null;
  /** QA/QC checksum flag */
  checksumFlagA: boolean;
  checksumFlagB: boolean;
}

export interface ComputedSurveyProfile {
  survey: InclinometerManualSurvey;
  rows: ComputedInclinometerRow[];
  meanChecksumA: number;
  meanChecksumB: number;
  stdChecksumA: number;
  stdChecksumB: number;
  flaggedChecksumCount: number;
  maxAbsCumDeltaAMm: number;
  maxAbsCumDeltaBMm: number;
  maxResultantDeltaMm: number;
  maxResultantDepthM: number | null;
  surfaceDeltaAMm: number | null;
  surfaceDeltaBMm: number | null;
}

/**
 * Converts a bias-corrected difference value into incremental displacement (mm) over gaugeLengthM.
 * Verified formulas:
 * - raw_units:  inc_mm = (L_m * 1000 / K) * diff   (standard RST / Geokon / Digitilt K = 25000 metric, 20000 imperial)
 * - sin_theta:  inc_mm = L_m * 1000 * diff
 * - degrees:    inc_mm = L_m * 1000 * sin(diff * pi / 180)
 * - mm_per_m:   inc_mm = L_m * diff
 */
export function diffToIncrementalMm(
  diff: number,
  gaugeLengthM: number,
  unitType: InclinometerReadingUnitType,
  scaleFactor: number
): number {
  const L = Number.isFinite(gaugeLengthM) && gaugeLengthM > 0 ? gaugeLengthM : 0.5;
  const K = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 25000;
  switch (unitType) {
    case 'raw_units':
      return ((L * 1000) / K) * diff;
    case 'sin_theta':
      return L * 1000 * diff;
    case 'degrees':
      return L * 1000 * Math.sin((diff * Math.PI) / 180);
    case 'mm_per_m':
      return L * diff;
    default:
      return ((L * 1000) / K) * diff;
  }
}

export function sortManualSurveysChronologically(
  surveys: InclinometerManualSurvey[]
): InclinometerManualSurvey[] {
  return [...surveys].sort((a, b) => {
    const ta = new Date(a.timestamp).getTime();
    const tb = new Date(b.timestamp).getTime();
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
      return ta - tb;
    }
    return a.label.localeCompare(b.label);
  });
}

export function computeSingleSurveyProfile(
  survey: InclinometerManualSurvey,
  baselineSurvey: InclinometerManualSurvey | null,
  aPlusAzimuthDeg = 0
): ComputedSurveyProfile {
  // Sort rows from shallowest to deepest for display, accumulate bottom-up (deepest = 0 fixity)
  const sortedRows = [...survey.rows].sort((a, b) => a.depthM - b.depthM);
  const n = sortedRows.length;

  const checksumAs = sortedRows.map((r) => r.a0 + r.a180);
  const checksumBs = sortedRows.map((r) => r.b0 + r.b180);
  const meanChecksumA =
    n > 0 ? checksumAs.reduce((s, v) => s + v, 0) / n : 0;
  const meanChecksumB =
    n > 0 ? checksumBs.reduce((s, v) => s + v, 0) / n : 0;

  const stdChecksumA =
    n > 1
      ? Math.sqrt(
          checksumAs.reduce((s, v) => s + (v - meanChecksumA) ** 2, 0) / n
        )
      : 0;
  const stdChecksumB =
    n > 1
      ? Math.sqrt(
          checksumBs.reduce((s, v) => s + (v - meanChecksumB) ** 2, 0) / n
        )
      : 0;

  // Tolerance default: raw_units -> 30 units (~0.6mm at K=25000, L=0.5m); sin_theta -> 0.0012; degrees -> 0.08; mm_per_m -> 1.2
  const defaultTol =
    survey.readingUnitType === 'raw_units'
      ? 30
      : survey.readingUnitType === 'sin_theta'
      ? 0.0012
      : survey.readingUnitType === 'degrees'
      ? 0.08
      : 1.2;
  const tol =
    survey.checksumTolerance !== undefined && survey.checksumTolerance > 0
      ? survey.checksumTolerance
      : defaultTol;

  // Compute baseline map if provided
  const baseByDepth = new Map<
    string,
    { incAMm: number; incBMm: number; cumAMm: number; cumBMm: number }
  >();
  if (baselineSurvey) {
    const baseSorted = [...baselineSurvey.rows].sort((a, b) => a.depthM - b.depthM);
    const baseIncA: number[] = baseSorted.map((r) =>
      diffToIncrementalMm(
        (r.a0 - r.a180) / 2,
        baselineSurvey.gaugeLengthM,
        baselineSurvey.readingUnitType,
        baselineSurvey.probeScaleFactor
      )
    );
    const baseIncB: number[] = baseSorted.map((r) =>
      diffToIncrementalMm(
        (r.b0 - r.b180) / 2,
        baselineSurvey.gaugeLengthM,
        baselineSurvey.readingUnitType,
        baselineSurvey.probeScaleFactor
      )
    );
    let runA = 0;
    let runB = 0;
    for (let i = baseSorted.length - 1; i >= 0; i -= 1) {
      runA += baseIncA[i];
      runB += baseIncB[i];
      baseByDepth.set(baseSorted[i].depthM.toFixed(3), {
        incAMm: baseIncA[i],
        incBMm: baseIncB[i],
        cumAMm: runA,
        cumBMm: runB,
      });
    }
  }

  const incAs = sortedRows.map((r) =>
    diffToIncrementalMm(
      (r.a0 - r.a180) / 2,
      survey.gaugeLengthM,
      survey.readingUnitType,
      survey.probeScaleFactor
    )
  );
  const incBs = sortedRows.map((r) =>
    diffToIncrementalMm(
      (r.b0 - r.b180) / 2,
      survey.gaugeLengthM,
      survey.readingUnitType,
      survey.probeScaleFactor
    )
  );

  // Bottom-up cumulative sum
  const cumAs = new Array<number>(n).fill(0);
  const cumBs = new Array<number>(n).fill(0);
  let sumA = 0;
  let sumB = 0;
  for (let i = n - 1; i >= 0; i -= 1) {
    sumA += incAs[i];
    sumB += incBs[i];
    cumAs[i] = sumA;
    cumBs[i] = sumB;
  }

  let flaggedChecksumCount = 0;
  let maxAbsCumDeltaAMm = 0;
  let maxAbsCumDeltaBMm = 0;
  let maxResultantDeltaMm = 0;
  let maxResultantDepthM: number | null = null;

  const computedRows: ComputedInclinometerRow[] = sortedRows.map((r, i) => {
    const checksumA = checksumAs[i];
    const checksumB = checksumBs[i];
    const checksumFlagA = Math.abs(checksumA - meanChecksumA) > tol;
    const checksumFlagB = Math.abs(checksumB - meanChecksumB) > tol;
    if (checksumFlagA || checksumFlagB) flaggedChecksumCount += 1;

    const base = baseByDepth.get(r.depthM.toFixed(3));
    const deltaIncAMm = base ? roundPrecision(incAs[i] - base.incAMm, 3) : null;
    const deltaIncBMm = base ? roundPrecision(incBs[i] - base.incBMm, 3) : null;
    const deltaCumAMm = base ? roundPrecision(cumAs[i] - base.cumAMm, 2) : null;
    const deltaCumBMm = base ? roundPrecision(cumBs[i] - base.cumBMm, 2) : null;

    let resultantDeltaMm: number | null = null;
    let resultantBearingDeg: number | null = null;
    if (deltaCumAMm !== null && deltaCumBMm !== null) {
      resultantDeltaMm = roundPrecision(
        Math.hypot(deltaCumAMm, deltaCumBMm),
        2
      );
      if (resultantDeltaMm > 0.05) {
        // Angle relative to A+ axis (clockwise towards B+ which is A+ + 90 deg)
        const relDeg = (Math.atan2(deltaCumBMm, deltaCumAMm) * 180) / Math.PI;
        resultantBearingDeg = roundPrecision(
          normalizeAzimuth(aPlusAzimuthDeg + relDeg),
          1
        );
      }
      if (Math.abs(deltaCumAMm) > maxAbsCumDeltaAMm) {
        maxAbsCumDeltaAMm = Math.abs(deltaCumAMm);
      }
      if (Math.abs(deltaCumBMm) > maxAbsCumDeltaBMm) {
        maxAbsCumDeltaBMm = Math.abs(deltaCumBMm);
      }
      if (resultantDeltaMm > maxResultantDeltaMm) {
        maxResultantDeltaMm = resultantDeltaMm;
        maxResultantDepthM = r.depthM;
      }
    }

    return {
      depthM: r.depthM,
      a0: r.a0,
      a180: r.a180,
      b0: r.b0,
      b180: r.b180,
      tempC: r.tempC ?? null,
      checksumA: roundPrecision(checksumA, 3),
      checksumB: roundPrecision(checksumB, 3),
      aDiff: roundPrecision((r.a0 - r.a180) / 2, 4),
      bDiff: roundPrecision((r.b0 - r.b180) / 2, 4),
      incAMm: roundPrecision(incAs[i], 3),
      incBMm: roundPrecision(incBs[i], 3),
      cumAMm: roundPrecision(cumAs[i], 2),
      cumBMm: roundPrecision(cumBs[i], 2),
      deltaIncAMm,
      deltaIncBMm,
      deltaCumAMm,
      deltaCumBMm,
      resultantDeltaMm,
      resultantBearingDeg,
      checksumFlagA,
      checksumFlagB,
    };
  });

  const topRow = computedRows[0];

  return {
    survey,
    rows: computedRows,
    meanChecksumA: roundPrecision(meanChecksumA, 3),
    meanChecksumB: roundPrecision(meanChecksumB, 3),
    stdChecksumA: roundPrecision(stdChecksumA, 3),
    stdChecksumB: roundPrecision(stdChecksumB, 3),
    flaggedChecksumCount,
    maxAbsCumDeltaAMm: roundPrecision(maxAbsCumDeltaAMm, 2),
    maxAbsCumDeltaBMm: roundPrecision(maxAbsCumDeltaBMm, 2),
    maxResultantDeltaMm: roundPrecision(maxResultantDeltaMm, 2),
    maxResultantDepthM,
    surfaceDeltaAMm: topRow?.deltaCumAMm ?? null,
    surfaceDeltaBMm: topRow?.deltaCumBMm ?? null,
  };
}

// ============================================================================
// Robust Manual Probe CSV Parser (RST / Geokon / Digitilt / Sisgeo / Generic)
// ============================================================================

export interface ParsedInclinometerCsv {
  rows: InclinometerProbeRow[];
  detectedManufacturer: InclinometerManualSurvey['probeManufacturer'];
  detectedProbeSerial?: string;
  detectedTimestamp?: string;
  detectedGaugeLengthM: number;
  detectedUnitType: InclinometerReadingUnitType;
  detectedScaleFactor: number;
  detectedOperator?: string;
  warnings: string[];
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseNumericCell(val: string | undefined): number | null {
  if (!val) return null;
  const cleaned = val.trim().replace(/^["']|["']$/g, '').replace(/,/g, '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function parseInclinometerProbeCsv(
  rawText: string,
  fileName?: string
): ParsedInclinometerCsv {
  const warnings: string[] = [];
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return {
      rows: [],
      detectedManufacturer: 'Generic',
      detectedGaugeLengthM: 0.5,
      detectedUnitType: 'raw_units',
      detectedScaleFactor: 25000,
      warnings: ['CSV file is empty.'],
    };
  }

  // Detect delimiter from lines that have 4+ separators
  let delimiter = ',';
  const sampleForDelim = lines.slice(0, 30);
  const tabCount = sampleForDelim.filter((l) => l.split('\t').length >= 5).length;
  const semiCount = sampleForDelim.filter((l) => l.split(';').length >= 5).length;
  const commaCount = sampleForDelim.filter((l) => l.split(',').length >= 5).length;
  if (tabCount > commaCount && tabCount >= semiCount) delimiter = '\t';
  else if (semiCount > commaCount) delimiter = ';';

  let detectedManufacturer: InclinometerManualSurvey['probeManufacturer'] = 'Generic';
  let detectedProbeSerial: string | undefined;
  let detectedTimestamp: string | undefined;
  let detectedGaugeLengthM = 0.5;
  let detectedScaleFactor = 25000;
  let detectedOperator: string | undefined;
  let explicitUnitType: InclinometerReadingUnitType | null = null;

  // Scan metadata header lines
  let headerRowIdx = -1;
  let colDepth = -1;
  let colA0 = -1;
  let colA180 = -1;
  let colB0 = -1;
  let colB180 = -1;
  let colTemp = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lower = line.toLowerCase();

    if (/rst|inclinalysis|digital\s*mems/i.test(line)) {
      detectedManufacturer = 'RST';
    } else if (/geokon|gk-?604/i.test(line)) {
      detectedManufacturer = 'Geokon';
    } else if (/digitilt|slope\s*indicator|dmm|datamate/i.test(line)) {
      detectedManufacturer = 'Slope Indicator';
    } else if (/sisgeo|archimede|klion/i.test(line)) {
      detectedManufacturer = 'Sisgeo';
    }

    const cols = splitCsvLine(line, delimiter);

    // Check key-value metadata lines before data table
    if (cols.length >= 2 && headerRowIdx === -1) {
      const k = cols[0].toLowerCase();
      const v = cols[1];
      if (/probe\s*(serial|s\/n|id|#)/i.test(k) && v) {
        detectedProbeSerial = v;
      } else if (/operator|surveyor|engineer/i.test(k) && v) {
        detectedOperator = v;
      } else if (/^(date|survey\s*date|timestamp)/i.test(k) && v) {
        const parsedDate = new Date(v);
        if (!Number.isNaN(parsedDate.getTime())) {
          detectedTimestamp = toLocalDateTimeInputValue(parsedDate);
        }
      } else if (/(gauge|reading|step|interval)\s*(length|spacing|interval)?/i.test(k)) {
        const num = parseNumericCell(v.replace(/[a-zA-Z\s]+$/, ''));
        if (num !== null && num > 0.1 && num <= 5) {
          detectedGaugeLengthM = /ft/i.test(v) ? roundPrecision(num * 0.3048, 4) : num;
        }
      } else if (/(instrument|probe|scale)\s*(constant|factor|k)/i.test(k)) {
        const num = parseNumericCell(v);
        if (num !== null && num > 0) {
          detectedScaleFactor = num;
        }
      } else if (/unit/i.test(k) && v) {
        if (/sin/i.test(v)) explicitUnitType = 'sin_theta';
        else if (/deg/i.test(v)) explicitUnitType = 'degrees';
        else if (/mm\/m/i.test(v)) explicitUnitType = 'mm_per_m';
      }
    }

    // Check if this line is the column header row
    const normCols = cols.map((c) => c.toLowerCase().replace(/[^a-z0-9+_-]/g, ''));
    const dIdx = normCols.findIndex((c) =>
      ['depth', 'depthm', 'depthft', 'elevation', 'level', 'z'].includes(c) || c.startsWith('depth')
    );
    const a0Idx = normCols.findIndex((c) =>
      ['a0', 'a+', 'aplus', 'a0deg', 'a0raw', 'a0reading', 'a_0'].includes(c)
    );
    const a180Idx = normCols.findIndex((c) =>
      ['a180', 'a-', 'aminus', 'a180deg', 'a180raw', 'a180reading', 'a_180'].includes(c)
    );
    const b0Idx = normCols.findIndex((c) =>
      ['b0', 'b+', 'bplus', 'b0deg', 'b0raw', 'b0reading', 'b_0'].includes(c)
    );
    const b180Idx = normCols.findIndex((c) =>
      ['b180', 'b-', 'bminus', 'b180deg', 'b180raw', 'b180reading', 'b_180'].includes(c)
    );
    const tIdx = normCols.findIndex((c) => c.startsWith('temp'));

    if (dIdx >= 0 && a0Idx >= 0 && a180Idx >= 0 && b0Idx >= 0 && b180Idx >= 0) {
      headerRowIdx = i;
      colDepth = dIdx;
      colA0 = a0Idx;
      colA180 = a180Idx;
      colB0 = b0Idx;
      colB180 = b180Idx;
      colTemp = tIdx;
      if (lower.includes('sin')) explicitUnitType = 'sin_theta';
      else if (lower.includes('deg')) explicitUnitType = 'degrees';
      else if (lower.includes('mm/m')) explicitUnitType = 'mm_per_m';
      break;
    }
  }

  // Fallback if no header found: look for first row with 5 numeric columns (Depth, A0, A180, B0, B180)
  const startDataIdx = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
  if (headerRowIdx === -1) {
    colDepth = 0;
    colA0 = 1;
    colA180 = 2;
    colB0 = 3;
    colB180 = 4;
    colTemp = 5;
    warnings.push(
      'No explicit "Depth, A0, A180, B0, B180" header row detected; parsed first 5 numeric columns.'
    );
  }

  const rows: InclinometerProbeRow[] = [];
  for (let i = startDataIdx; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i], delimiter);
    if (cols.length < 5) continue;
    const depth = parseNumericCell(cols[colDepth]);
    const a0 = parseNumericCell(cols[colA0]);
    const a180 = parseNumericCell(cols[colA180]);
    const b0 = parseNumericCell(cols[colB0]);
    const b180 = parseNumericCell(cols[colB180]);
    if (
      depth === null ||
      a0 === null ||
      a180 === null ||
      b0 === null ||
      b180 === null
    ) {
      continue;
    }
    const temp = colTemp >= 0 ? parseNumericCell(cols[colTemp]) : null;
    rows.push({
      depthM: Math.abs(depth),
      a0,
      a180,
      b0,
      b180,
      tempC: temp,
    });
  }

  // Infer gauge length from depth step if not explicitly specified
  if (rows.length >= 2) {
    const sortedDepths = [...rows].map((r) => r.depthM).sort((a, b) => a - b);
    const diffs: number[] = [];
    for (let i = 1; i < sortedDepths.length; i += 1) {
      const d = roundPrecision(sortedDepths[i] - sortedDepths[i - 1], 4);
      if (d > 0.05 && d <= 3) diffs.push(d);
    }
    if (diffs.length > 0) {
      diffs.sort((a, b) => a - b);
      const medianStep = diffs[Math.floor(diffs.length / 2)];
      if (medianStep > 0) {
        detectedGaugeLengthM = medianStep;
      }
    }
  }

  // Auto-detect reading unit type from magnitude if not explicit
  let detectedUnitType: InclinometerReadingUnitType = explicitUnitType ?? 'raw_units';
  if (!explicitUnitType && rows.length > 0) {
    const maxAbs = Math.max(
      ...rows.flatMap((r) => [Math.abs(r.a0), Math.abs(r.a180), Math.abs(r.b0), Math.abs(r.b180)])
    );
    if (maxAbs > 0 && maxAbs < 0.5) {
      detectedUnitType = 'sin_theta';
      detectedScaleFactor = 1;
    } else if (maxAbs >= 0.5 && maxAbs <= 35) {
      // Could be degrees or mm/m; default to raw_units only if > 35
      detectedUnitType = 'mm_per_m';
      detectedScaleFactor = 1;
    } else {
      detectedUnitType = 'raw_units';
    }
  }

  if (rows.length === 0) {
    warnings.push(
      `Could not parse probe rows from ${fileName || 'file'}. Expected columns: Depth, A0, A180, B0, B180.`
    );
  }

  return {
    rows: rows.sort((a, b) => a.depthM - b.depthM),
    detectedManufacturer,
    detectedProbeSerial,
    detectedTimestamp,
    detectedGaugeLengthM,
    detectedUnitType,
    detectedScaleFactor,
    detectedOperator,
    warnings,
  };
}

export function generateSampleInclinometerCsv(boreholeName = 'BH-INC-01'): string {
  const lines = [
    `Borehole,${boreholeName}`,
    `Probe Manufacturer,RST Digital MEMS`,
    `Probe Serial,RST-MEMS-4821`,
    `Operator,Field Engineer`,
    `Date,${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
    `Gauge Length (m),0.5`,
    `Instrument Constant,25000`,
    `Depth (m),A0,A180,B0,B180,Temp (C)`,
  ];

  // Realistic 18 m retaining wall / slope profile showing deep-seated movement around 6.5–10.5 m
  for (let d = 0.5; d <= 18.0; d += 0.5) {
    const shearZone = Math.exp(-(((d - 8.5) / 2.2) ** 2));
    const aDiff = Math.round(65 * shearZone + 12 * Math.sin(d * 0.45));
    const bDiff = Math.round(18 * shearZone - 8 * Math.cos(d * 0.35));
    const aBias = 4;
    const bBias = -3;
    const a0 = aDiff + aBias;
    const a180 = -aDiff + aBias;
    const b0 = bDiff + bBias;
    const b180 = -bDiff + bBias;
    const temp = (12.4 + (d / 18) * 1.1).toFixed(1);
    lines.push(`${d.toFixed(1)},${a0},${a180},${b0},${b180},${temp}`);
  }

  return lines.join('\n');
}

// ============================================================================
// IPI (In-Place Inclinometer) Automation Calculation Engine
// ============================================================================

export interface ComputedIpiSensorPoint {
  sensor: IpiSensorNode;
  tiltAMmPerM: number | null;
  tiltBMmPerM: number | null;
  tempC: number | null;
  deltaTiltAMmPerM: number | null;
  deltaTiltBMmPerM: number | null;
  incDeltaAMm: number | null;
  incDeltaBMm: number | null;
  cumDeltaAMm: number;
  cumDeltaBMm: number;
  resultantMm: number;
  status: 'normal' | 'warning' | 'action';
}

export function computeIpiProfile(
  ipiConfig: InclinometerIpiConfig,
  epoch: IpiReadingEpoch | null
): {
  points: ComputedIpiSensorPoint[];
  maxResultantMm: number;
  maxDepthM: number | null;
  alertCount: number;
  warningCount: number;
} {
  const sortedSensors = [...ipiConfig.sensors].sort((a, b) => a.depthM - b.depthM);
  const baselineEpoch =
    ipiConfig.epochs.find((e) => e.id === ipiConfig.baselineEpochId) ?? null;

  const warnMm = ipiConfig.warningDisplacementMm ?? 10;
  const actMm = ipiConfig.actionDisplacementMm ?? 20;

  const incAs: Array<number | null> = [];
  const incBs: Array<number | null> = [];
  const tiltAs: Array<number | null> = [];
  const tiltBs: Array<number | null> = [];
  const dTiltAs: Array<number | null> = [];
  const dTiltBs: Array<number | null> = [];
  const temps: Array<number | null> = [];

  for (const s of sortedSensors) {
    const r = epoch?.readingsBySensorId[s.id];
    const baseR = baselineEpoch?.readingsBySensorId[s.id];
    const zeroA = baseR?.tiltAMmPerM ?? s.zeroTiltAMmPerM;
    const zeroB = baseR?.tiltBMmPerM ?? s.zeroTiltBMmPerM;

    const tA = r?.tiltAMmPerM ?? null;
    const tB = r?.tiltBMmPerM ?? null;
    tiltAs.push(tA);
    tiltBs.push(tB);
    temps.push(r?.tempC ?? null);

    if (tA !== null && tB !== null) {
      const dtA = tA - zeroA;
      const dtB = tB - zeroB;
      dTiltAs.push(roundPrecision(dtA, 3));
      dTiltBs.push(roundPrecision(dtB, 3));
      // delta displacement (mm) = L (m) * deltaTilt (mm/m)
      incAs.push(roundPrecision(s.gaugeLengthM * dtA, 3));
      incBs.push(roundPrecision(s.gaugeLengthM * dtB, 3));
    } else {
      dTiltAs.push(null);
      dTiltBs.push(null);
      incAs.push(null);
      incBs.push(null);
    }
  }

  const n = sortedSensors.length;
  const cumAs = new Array<number>(n).fill(0);
  const cumBs = new Array<number>(n).fill(0);

  if (ipiConfig.referenceFixity === 'top') {
    let runA = 0;
    let runB = 0;
    for (let i = 0; i < n; i += 1) {
      runA += incAs[i] ?? 0;
      runB += incBs[i] ?? 0;
      cumAs[i] = roundPrecision(runA, 2);
      cumBs[i] = roundPrecision(runB, 2);
    }
  } else {
    // Standard geotechnical bottom-up fixity (deepest sensor anchored in stable stratum)
    let runA = 0;
    let runB = 0;
    for (let i = n - 1; i >= 0; i -= 1) {
      runA += incAs[i] ?? 0;
      runB += incBs[i] ?? 0;
      cumAs[i] = roundPrecision(runA, 2);
      cumBs[i] = roundPrecision(runB, 2);
    }
  }

  let maxResultantMm = 0;
  let maxDepthM: number | null = null;
  let alertCount = 0;
  let warningCount = 0;

  const points: ComputedIpiSensorPoint[] = sortedSensors.map((sensor, i) => {
    const res = roundPrecision(Math.hypot(cumAs[i], cumBs[i]), 2);
    const status: 'normal' | 'warning' | 'action' =
      res >= actMm ? 'action' : res >= warnMm ? 'warning' : 'normal';
    if (status === 'action') alertCount += 1;
    else if (status === 'warning') warningCount += 1;
    if (res > maxResultantMm) {
      maxResultantMm = res;
      maxDepthM = sensor.depthM;
    }
    return {
      sensor,
      tiltAMmPerM: tiltAs[i],
      tiltBMmPerM: tiltBs[i],
      tempC: temps[i],
      deltaTiltAMmPerM: dTiltAs[i],
      deltaTiltBMmPerM: dTiltBs[i],
      incDeltaAMm: incAs[i],
      incDeltaBMm: incBs[i],
      cumDeltaAMm: cumAs[i],
      cumDeltaBMm: cumBs[i],
      resultantMm: res,
      status,
    };
  });

  return {
    points,
    maxResultantMm,
    maxDepthM,
    alertCount,
    warningCount,
  };
}

// ============================================================================
// Factory & Starter Data
// ============================================================================

export function createDefaultInclinometerBorehole(
  name = 'BH-INC-01',
  location = ''
): InclinometerBorehole {
  const nowIso = new Date().toISOString();
  const baseGrout = createDefaultGroutMixConfig();
  return {
    id: crypto.randomUUID(),
    name,
    location,
    createdAt: nowIso,
    updatedAt: nowIso,
    warningDisplacementMm: 15,
    actionDisplacementMm: 25,
    manualAlerts: createDefaultInclinometerAlerts(15, 25),
    showAlertLines: true,
    installation: {
      installationDate: toLocalDateTimeInputValue(),
      boreholeDepth: 20,
      groundLevelMaod: 48.5,
      tocAboveGl: 0.4,
      casingBottomDepth: 19.5,
      socketDepthM: 3.0,
      casingOuterDiameterMm: 70,
      casingInnerDiameterMm: 59,
      sectionLength: 3.0,
      couplingType: 'quick_lock',
      casingMaterial: 'ABS',
      grooveAzimuthADeg: 90,
      aPlusDescription: 'Towards Excavation',
      coordinateMode: 'en',
      easting: '',
      northing: '',
      latitude: '',
      longitude: '',
      what3words: '',
      strata: [
        {
          id: crypto.randomUUID(),
          fromDepth: 0,
          toDepth: 3.0,
          description: 'Made Ground',
          color: '#D6C7B2',
        },
        {
          id: crypto.randomUUID(),
          fromDepth: 3.0,
          toDepth: 14.5,
          description: 'Firm to Stiff Clay',
          color: '#B5A68E',
        },
        {
          id: crypto.randomUUID(),
          fromDepth: 14.5,
          toDepth: 20.0,
          description: 'Dense Sand / Weathered Bedrock (Socket)',
          color: '#94A3B8',
        },
      ],
      photos: [],
      groutMix: {
        ...baseGrout,
        boreholeDiameterMm: 110,
        casingOuterDiameterMm: 70,
        wastagePercent: 20,
        waterRatio: 2.5,
        cementRatio: 1,
        bentoniteRatio: 0.3,
        batchWaterL: 62.5,
        batchCementKg: 25,
        batchBentoniteKg: 7.5,
      },
      siteDiary: [],
      notes: '',
      updatedAt: nowIso,
    },
    manualSurveys: [],
    ipiConfig: {
      enabled: false,
      systemType: 'mems_bus',
      manufacturer: 'RST Digital MEMS IPI',
      busProtocol: 'RS-485 Modbus',
      nodeSerialNumber: '',
      nodeChannelNumber: '',
      nodeModel: '',
      nodeLocation: 'Flush Roadbox',
      nodePowerType: '3.6V Li-SOCl2 Battery',
      nodeAntennaSignal: '',
      nodeInstalledDate: '',
      nodeNotes: '',
      gatewaySerialNumber: '',
      loggerSerialNumber: '',
      samplingIntervalMin: 15,
      suspensionDepthM: 1.0,
      referenceFixity: 'bottom',
      warningDisplacementMm: 15,
      actionDisplacementMm: 25,
      sensors: [],
      epochs: [],
    },
  };
}

export function createStarterInclinometerBoreholes(): InclinometerBorehole[] {
  const baseRows: InclinometerProbeRow[] = [];
  const survey1Rows: InclinometerProbeRow[] = [];
  const survey2Rows: InclinometerProbeRow[] = [];

  for (let d = 0.5; d <= 18.0; d += 0.5) {
    const initA = Math.round(18 * Math.sin(d * 0.25));
    const initB = Math.round(-12 * Math.cos(d * 0.2));
    baseRows.push({
      depthM: d,
      a0: initA + 3,
      a180: -initA + 3,
      b0: initB - 2,
      b180: -initB - 2,
      tempC: roundPrecision(12.2 + d * 0.05, 1),
    });

    // Excavation stage 1: moderate shear band at 7–11 m
    const shear1 = Math.exp(-(((d - 8.5) / 2.6) ** 2));
    const a1 = initA + Math.round(135 * shear1);
    const b1 = initB + Math.round(35 * shear1);
    survey1Rows.push({
      depthM: d,
      a0: a1 + 4,
      a180: -a1 + 4,
      b0: b1 - 2,
      b180: -b1 - 2,
      tempC: roundPrecision(12.0 + d * 0.05, 1),
    });

    // Excavation stage 2: increased lateral movement peaking ~11.8 mm at surface
    const shear2 = Math.exp(-(((d - 8.0) / 2.8) ** 2));
    const a2 = initA + Math.round(290 * shear2);
    const b2 = initB + Math.round(70 * shear2);
    survey2Rows.push({
      depthM: d,
      a0: a2 + 5,
      a180: -a2 + 5,
      b0: b2 - 3,
      b180: -b2 - 3,
      tempC: roundPrecision(11.8 + d * 0.05, 1),
    });
  }

  const baseId = 'inc-surv-base';
  const s1Id = 'inc-surv-1';
  const s2Id = 'inc-surv-2';

  const ipiSensors: IpiSensorNode[] = [
    { id: 'ipi-s1', label: 'IPI-01 (Top)', sensorSerialNumber: 'IPI-MEMS-101', depthM: 2.0, gaugeLengthM: 2.0, busAddress: '01', nodeSerialNumber: 'WV-NODE-301', nodeChannelNumber: 'CH1', zeroTiltAMmPerM: 0.12, zeroTiltBMmPerM: -0.05, zeroTempC: 12.1 },
    { id: 'ipi-s2', label: 'IPI-02', sensorSerialNumber: 'IPI-MEMS-102', depthM: 4.0, gaugeLengthM: 2.0, busAddress: '02', nodeSerialNumber: 'WV-NODE-301', nodeChannelNumber: 'CH2', zeroTiltAMmPerM: -0.08, zeroTiltBMmPerM: 0.04, zeroTempC: 12.3 },
    { id: 'ipi-s3', label: 'IPI-03', sensorSerialNumber: 'IPI-MEMS-103', depthM: 6.0, gaugeLengthM: 2.0, busAddress: '03', nodeSerialNumber: 'WV-NODE-301', nodeChannelNumber: 'CH3', zeroTiltAMmPerM: 0.05, zeroTiltBMmPerM: 0.02, zeroTempC: 12.5 },
    { id: 'ipi-s4', label: 'IPI-04 (Shear Zone)', sensorSerialNumber: 'IPI-MEMS-104', depthM: 8.0, gaugeLengthM: 2.0, busAddress: '04', nodeSerialNumber: 'WV-NODE-301', nodeChannelNumber: 'CH4', zeroTiltAMmPerM: 0.02, zeroTiltBMmPerM: -0.03, zeroTempC: 12.7 },
    { id: 'ipi-s5', label: 'IPI-05', sensorSerialNumber: 'IPI-MEMS-105', depthM: 10.0, gaugeLengthM: 2.0, busAddress: '05', nodeSerialNumber: 'WV-NODE-302', nodeChannelNumber: 'CH1', zeroTiltAMmPerM: -0.04, zeroTiltBMmPerM: 0.01, zeroTempC: 12.9 },
    { id: 'ipi-s6', label: 'IPI-06', sensorSerialNumber: 'IPI-MEMS-106', depthM: 12.0, gaugeLengthM: 2.0, busAddress: '06', nodeSerialNumber: 'WV-NODE-302', nodeChannelNumber: 'CH2', zeroTiltAMmPerM: 0.01, zeroTiltBMmPerM: 0.0, zeroTempC: 13.0 },
    { id: 'ipi-s7', label: 'IPI-07 (Base Socket)', sensorSerialNumber: 'IPI-MEMS-107', depthM: 15.0, gaugeLengthM: 3.0, busAddress: '07', nodeSerialNumber: 'WV-NODE-302', nodeChannelNumber: 'CH3', zeroTiltAMmPerM: 0.0, zeroTiltBMmPerM: 0.0, zeroTempC: 13.1 },
  ];

  const baseGrout = createDefaultGroutMixConfig();

  return [
    {
      id: 'bh-inc-01-sample',
      name: 'BH-INC-01',
      location: 'West Secant Wall · Ch 0+120',
      createdAt: '2026-11-10T09:00:00.000Z',
      updatedAt: '2026-12-02T14:30:00.000Z',
      warningDisplacementMm: 15,
      actionDisplacementMm: 25,
      manualAlerts: createDefaultInclinometerAlerts(15, 25),
      showAlertLines: true,
      baselineSurveyId: baseId,
      installation: {
        installationDate: '2026-11-10T10:00',
        boreholeDepth: 19.0,
        groundLevelMaod: 47.6,
        tocAboveGl: 0.45,
        casingBottomDepth: 18.5,
        socketDepthM: 3.5,
        casingOuterDiameterMm: 70,
        casingInnerDiameterMm: 59,
        sectionLength: 3.0,
        couplingType: 'quick_lock',
        casingMaterial: 'ABS',
        grooveAzimuthADeg: 95,
        aPlusDescription: 'Towards Excavation (East)',
        coordinateMode: 'en',
        easting: '532395.80',
        northing: '181892.40',
        latitude: '',
        longitude: '',
        what3words: 'slope.groove.depth',
        strata: [
          { id: 'inc1-s1', fromDepth: 0, toDepth: 2.5, description: 'Made Ground & Concrete Slab', color: '#D6C7B2' },
          { id: 'inc1-s2', fromDepth: 2.5, toDepth: 6.0, description: 'River Terrace Gravel', color: '#E8D6A4' },
          { id: 'inc1-s3', fromDepth: 6.0, toDepth: 15.0, description: 'Firm to Stiff London Clay', color: '#B5A68E' },
          { id: 'inc1-s4', fromDepth: 15.0, toDepth: 19.0, description: 'Dense Lambeth Clay / Base Socket', color: '#94A3B8' },
        ],
        photos: [],
        groutMix: {
          ...baseGrout,
          boreholeDiameterMm: 110,
          casingOuterDiameterMm: 70,
          wastagePercent: 20,
          waterRatio: 2.5,
          cementRatio: 1,
          bentoniteRatio: 0.3,
          cementBagsPerMix: 1,
          batchWaterL: 62.5,
          batchCementKg: 25,
          batchBentoniteKg: 7.5,
        },
        siteDiary: [
          {
            id: 'inc1-d1',
            timestamp: '2026-11-10T09:30',
            author: 'M. Kowalski',
            stage: 'Casing & Grooves Alignment',
            mixesCount: 0,
            casingUsage: { dimension: '70mm ABS Grooved', sectionLength: 3, sectionsCount: 6 },
            notes: 'Installed 6 x 3.0 m Quick-Lock 70 mm ABS casing sections; A+ groove aligned at 095 deg towards excavation.',
          },
          {
            id: 'inc1-d2',
            timestamp: '2026-11-10T12:15',
            author: 'M. Kowalski',
            stage: 'Tremie Grouting',
            mixesCount: 2,
            notes: 'Water + cement mixed first, then bentonite added. Pumped via external 25 mm tremie; casing filled with clean water to prevent flotation.',
          },
        ],
        notes: 'Flush protective cast-iron roadbox cover installed. Base fixed 3.5 m into competent Lambeth stratum.',
        updatedAt: '2026-11-10T15:00:00.000Z',
      },
      manualSurveys: [
        {
          id: baseId,
          label: 'Baseline (Set 0)',
          timestamp: '2026-11-14T08:30',
          operator: 'M. Kowalski',
          probeManufacturer: 'RST',
          probeSerialNumber: 'RST-MEMS-4821',
          gaugeLengthM: 0.5,
          readingUnitType: 'raw_units',
          probeScaleFactor: 25000,
          checksumTolerance: 30,
          notes: 'Initial zero survey after 96h grout cure prior to bulk dig.',
          rows: baseRows,
        },
        {
          id: s1Id,
          label: 'Survey #1 (Dig -4.5m)',
          timestamp: '2026-11-24T09:10',
          operator: 'A. Novak',
          probeManufacturer: 'RST',
          probeSerialNumber: 'RST-MEMS-4821',
          gaugeLengthM: 0.5,
          readingUnitType: 'raw_units',
          probeScaleFactor: 25000,
          checksumTolerance: 30,
          notes: 'Following excavation to -4.5 m bgl before prop level 1 preload.',
          rows: survey1Rows,
        },
        {
          id: s2Id,
          label: 'Survey #2 (Dig -8.0m)',
          timestamp: '2026-12-02T08:50',
          operator: 'M. Kowalski',
          probeManufacturer: 'RST',
          probeSerialNumber: 'RST-MEMS-4821',
          gaugeLengthM: 0.5,
          readingUnitType: 'raw_units',
          probeScaleFactor: 25000,
          checksumTolerance: 30,
          notes: 'Max lateral deflection developing at 7-9 m shear horizon; within green/amber trigger.',
          rows: survey2Rows,
        },
      ],
      ipiConfig: {
        enabled: true,
        systemType: 'mems_bus',
        manufacturer: 'RST Digital MEMS IPI',
        busProtocol: 'RS-485 Modbus',
        nodeSerialNumber: 'WV-NODE-301',
        nodeChannelNumber: 'CH1-CH4 (Bus)',
        nodeModel: 'Loadsensing Digital LS-G6-DIG',
        nodeLocation: 'Protective Steel Roadbox @ TOC',
        nodePowerType: '2x 3.6V D-Cell Li-SOCl2',
        nodeAntennaSignal: '-74 dBm (External Whip)',
        nodeInstalledDate: '2026-11-15T05:30',
        nodeNotes: 'RS-485 daisy chain sealed with IP68 cable glands; desiccant pack fitted.',
        gatewaySerialNumber: 'GW-SITE-0094',
        loggerSerialNumber: 'RST-DT2485-771',
        samplingIntervalMin: 15,
        suspensionDepthM: 1.0,
        referenceFixity: 'bottom',
        warningDisplacementMm: 15,
        actionDisplacementMm: 25,
        sensors: ipiSensors,
        baselineEpochId: 'ipi-ep-0',
        epochs: [
          {
            id: 'ipi-ep-0',
            timestamp: '2026-11-15T06:00',
            label: 'IPI Baseline',
            readingsBySensorId: {
              'ipi-s1': { tiltAMmPerM: 0.12, tiltBMmPerM: -0.05, tempC: 12.1 },
              'ipi-s2': { tiltAMmPerM: -0.08, tiltBMmPerM: 0.04, tempC: 12.3 },
              'ipi-s3': { tiltAMmPerM: 0.05, tiltBMmPerM: 0.02, tempC: 12.5 },
              'ipi-s4': { tiltAMmPerM: 0.02, tiltBMmPerM: -0.03, tempC: 12.7 },
              'ipi-s5': { tiltAMmPerM: -0.04, tiltBMmPerM: 0.01, tempC: 12.9 },
              'ipi-s6': { tiltAMmPerM: 0.01, tiltBMmPerM: 0.0, tempC: 13.0 },
              'ipi-s7': { tiltAMmPerM: 0.0, tiltBMmPerM: 0.0, tempC: 13.1 },
            },
          },
          {
            id: 'ipi-ep-1',
            timestamp: '2026-12-02T09:00',
            label: 'Automated Reading (Dig -8.0m)',
            readingsBySensorId: {
              'ipi-s1': { tiltAMmPerM: 0.52, tiltBMmPerM: 0.05, tempC: 11.7 },
              'ipi-s2': { tiltAMmPerM: 0.85, tiltBMmPerM: 0.25, tempC: 11.9 },
              'ipi-s3': { tiltAMmPerM: 2.15, tiltBMmPerM: 0.48, tempC: 12.2 },
              'ipi-s4': { tiltAMmPerM: 3.12, tiltBMmPerM: 0.65, tempC: 12.5 },
              'ipi-s5': { tiltAMmPerM: 1.05, tiltBMmPerM: 0.22, tempC: 12.8 },
              'ipi-s6': { tiltAMmPerM: 0.21, tiltBMmPerM: 0.04, tempC: 13.0 },
              'ipi-s7': { tiltAMmPerM: 0.02, tiltBMmPerM: 0.01, tempC: 13.1 },
            },
          },
        ],
      },
    },
  ];
}

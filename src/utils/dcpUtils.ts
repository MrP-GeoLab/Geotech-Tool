import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import {
  DcpFormulaId,
  DcpReadingRow,
  DcpTestRecord,
} from '../types/extensometer';
import { roundPrecision } from './calculations';
import { ExportResult, saveOrShareFile } from './fileExport';

export interface DcpFormulaSpec {
  id: DcpFormulaId;
  name: string;
  shortName: string;
  equationText: string;
  reference: string;
  applicability: string;
  computeCbr: (dnMmPerBlow: number) => number;
}

export const DCP_FORMULAS: Record<DcpFormulaId, DcpFormulaSpec> = {
  trl_road_note_31: {
    id: 'trl_road_note_31',
    name: 'TRL Road Note 31 / UK DCP (General)',
    shortName: 'TRL RN31',
    equationText: 'log10(CBR) = 2.48 - 1.057 * log10(DN)   [CBR = 302.0 / DN^1.057]',
    reference: 'TRL Overseas Road Note 8 / Road Note 31 (60° cone, 8 kg hammer)',
    applicability: 'General cohesive & granular pavement layers and subgrades',
    computeCbr: (dn) => {
      const safeDn = Math.max(0.5, dn);
      return Math.pow(10, 2.48 - 1.057 * Math.log10(safeDn));
    },
  },
  usace_astm_d6951: {
    id: 'usace_astm_d6951',
    name: 'ASTM D6951 / USACE (General Soils)',
    shortName: 'ASTM D6951',
    equationText: 'CBR = 292 / (DN ^ 1.12)',
    reference: 'ASTM D6951-18 / Webster, Grau & Williams (1992)',
    applicability: 'All soils except low-plasticity CL (<10% CBR) and CH clays',
    computeCbr: (dn) => {
      const safeDn = Math.max(0.5, dn);
      return 292 / Math.pow(safeDn, 1.12);
    },
  },
  astm_d6951_cl_clay: {
    id: 'astm_d6951_cl_clay',
    name: 'ASTM D6951 — CL Clay (CBR < 10%)',
    shortName: 'ASTM CL Clay',
    equationText: 'CBR = 1 / (0.017019 * DN)^2',
    reference: 'ASTM D6951-18 Section 8.2 (Low-plasticity Clay CL)',
    applicability: 'Soft low-plasticity clays where CBR < 10%',
    computeCbr: (dn) => {
      const safeDn = Math.max(0.5, dn);
      return 1 / Math.pow(0.017019 * safeDn, 2);
    },
  },
  astm_d6951_ch_clay: {
    id: 'astm_d6951_ch_clay',
    name: 'ASTM D6951 — CH High-Plasticity Clay',
    shortName: 'ASTM CH Clay',
    equationText: 'CBR = 1 / (0.002871 * DN)',
    reference: 'ASTM D6951-18 Section 8.2 (Fat / High-plasticity Clay CH)',
    applicability: 'High-plasticity heavy clays (CH)',
    computeCbr: (dn) => {
      const safeDn = Math.max(0.5, dn);
      return 1 / (0.002871 * safeDn);
    },
  },
  kleyn_1975_csir: {
    id: 'kleyn_1975_csir',
    name: 'Kleyn (1975) / CSIR South Africa',
    shortName: 'Kleyn 1975',
    equationText: 'log10(CBR) = 2.632 - 1.28 * log10(DN)',
    reference: 'Kleyn (1975), Transvaal Roads Dept. / CSIR',
    applicability: 'Unbound granular bases, subbases & compacted subgrades',
    computeCbr: (dn) => {
      const safeDn = Math.max(0.5, dn);
      return Math.pow(10, 2.632 - 1.28 * Math.log10(safeDn));
    },
  },
  kleyn_van_heerden_1983: {
    id: 'kleyn_van_heerden_1983',
    name: 'Kleyn & van Heerden (1983) TMH6',
    shortName: 'TMH6 1983',
    equationText: 'CBR = 410 / (DN ^ 1.27)   [capped at 100% for DN <= 2 mm/blow]',
    reference: 'Kleyn & van Heerden (1983), CSIR Technical Methods for Highways',
    applicability: 'Pavement layer evaluation (DN > 2 mm/blow)',
    computeCbr: (dn) => {
      const safeDn = Math.max(0.5, dn);
      return 410 / Math.pow(safeDn, 1.27);
    },
  },
};

export interface DcpIntervalResult {
  index: number;
  rowId: string;
  startBlows: number;
  endBlows: number;
  deltaBlows: number;
  fromDepthMm: number;
  toDepthMm: number;
  midDepthMm: number;
  deltaDepthMm: number;
  dnMmPerBlow: number;
  rawCbrPct: number;
  cbrPct: number; // capped at 100% for pavement reporting
  modulusMpa: number;
  strengthLabel: string;
  strengthColor: string;
  notes?: string;
}

export interface DcpLayerResult {
  layerNumber: number;
  fromDepthMm: number;
  toDepthMm: number;
  thicknessMm: number;
  startBlows: number;
  endBlows: number;
  blowsCount: number;
  meanDnMmPerBlow: number;
  cbrPct: number;
  modulusMpa: number;
  strengthLabel: string;
  strengthColor: string;
  isManualBoundary: boolean;
  isSoftPocket: boolean;
  isBelowTarget: boolean;
}

export interface DcpAnalysisResult {
  formula: DcpFormulaSpec;
  sortedReadings: DcpReadingRow[];
  intervals: DcpIntervalResult[];
  layers: DcpLayerResult[];
  breakpointDepthsMm: number[];
  totalBlows: number;
  totalDepthMm: number;
  maxPenetrationMm: number;
  dsn800Blows: number | null;
  weightedMeanCbrPct: number | null;
  minIntervalCbrPct: number | null;
  maxIntervalCbrPct: number | null;
  softPocketLayers: DcpLayerResult[];
}

export function classifyCbrStrength(cbrPct: number): {
  label: string;
  color: string;
} {
  if (cbrPct < 2) return { label: 'Very Soft', color: '#DC2626' };
  if (cbrPct < 5) return { label: 'Soft', color: '#EA580C' };
  if (cbrPct < 10) return { label: 'Firm', color: '#D97706' };
  if (cbrPct < 20) return { label: 'Stiff', color: '#0284C7' };
  if (cbrPct < 50) return { label: 'Very Stiff / Subbase', color: '#0D9488' };
  return { label: 'Granular Base / Hard', color: '#16A34A' };
}

/** Powell et al. (1984) / TRL LR1132 Resilient Modulus correlation: E = 17.6 * CBR^0.64 (MPa) */
export function estimateModulusMpaFromCbr(cbrPct: number): number {
  if (cbrPct <= 0) return 0;
  return roundPrecision(17.6 * Math.pow(cbrPct, 0.64), 1);
}

/**
 * Automatic piecewise linear breakpoint detection on the (Cumulative Blows, Depth) curve
 * following WinDCP / UK DCP slope-change methodology.
 */
function detectBreakpointIndices(
  readings: DcpReadingRow[],
  sensitivity: number
): number[] {
  const n = readings.length;
  if (n < 5) return [];

  // Map sensitivity (1.0 .. 3.0, default 1.6) to minimum slope-ratio & SSE gain
  const clampedSens = Math.max(0.8, Math.min(3.0, sensitivity || 1.6));
  const minSlopeRatio = Math.max(1.22, 2.2 - (clampedSens - 1.0) * 0.42);
  const minR2Gain = Math.max(0.32, 0.72 - (clampedSens - 1.0) * 0.16);
  const minThicknessMm = 50;

  const lineSse = (a: number, b: number): number => {
    const x1 = readings[a].cumulativeBlows;
    const y1 = readings[a].depthMm;
    const x2 = readings[b].cumulativeBlows;
    const y2 = readings[b].depthMm;
    const dx = x2 - x1;
    let sse = 0;
    for (let i = a; i <= b; i++) {
      const pred =
        dx > 0
          ? y1 + ((readings[i].cumulativeBlows - x1) / dx) * (y2 - y1)
          : (y1 + y2) / 2;
      const err = readings[i].depthMm - pred;
      sse += err * err;
    }
    return sse;
  };

  const splitIndices = new Set<number>();

  const findBestSplit = (a: number, b: number, depth: number) => {
    if (depth >= 4 || b - a < 3) return;
    if (readings[b].depthMm - readings[a].depthMm < minThicknessMm * 2) return;

    const wholeSse = lineSse(a, b);
    if (wholeSse <= 1e-6) return;

    let bestK = -1;
    let bestCombinedSse = wholeSse;

    for (let k = a + 2; k <= b - 2; k++) {
      const t1 = readings[k].depthMm - readings[a].depthMm;
      const t2 = readings[b].depthMm - readings[k].depthMm;
      if (t1 < minThicknessMm || t2 < minThicknessMm) continue;
      const b1 = readings[k].cumulativeBlows - readings[a].cumulativeBlows;
      const b2 = readings[b].cumulativeBlows - readings[k].cumulativeBlows;
      if (b1 <= 0 || b2 <= 0) continue;

      const sse = lineSse(a, k) + lineSse(k, b);
      if (sse < bestCombinedSse) {
        bestCombinedSse = sse;
        bestK = k;
      }
    }

    if (bestK === -1) return;

    const dn1 =
      (readings[bestK].depthMm - readings[a].depthMm) /
      Math.max(1, readings[bestK].cumulativeBlows - readings[a].cumulativeBlows);
    const dn2 =
      (readings[b].depthMm - readings[bestK].depthMm) /
      Math.max(1, readings[b].cumulativeBlows - readings[bestK].cumulativeBlows);
    const ratio =
      dn1 > 0 && dn2 > 0 ? Math.max(dn1 / dn2, dn2 / dn1) : 1;
    const sseReduction = (wholeSse - bestCombinedSse) / wholeSse;

    if (ratio >= minSlopeRatio && sseReduction >= minR2Gain) {
      splitIndices.add(bestK);
      findBestSplit(a, bestK, depth + 1);
      findBestSplit(bestK, b, depth + 1);
    }
  };

  findBestSplit(0, n - 1, 0);
  return Array.from(splitIndices).sort((a, b) => a - b);
}

export function computeDcpAnalysis(test: DcpTestRecord): DcpAnalysisResult {
  const formula = DCP_FORMULAS[test.formulaId] ?? DCP_FORMULAS.trl_road_note_31;

  const sortedReadings = [...test.readings].sort((a, b) => {
    if (a.cumulativeBlows !== b.cumulativeBlows) {
      return a.cumulativeBlows - b.cumulativeBlows;
    }
    return a.depthMm - b.depthMm;
  });

  const coneFactor = test.coneAngleDeg === 30 ? 2.0 : 1.0; // standard 60° cone = 1.0

  const intervals: DcpIntervalResult[] = [];
  for (let i = 1; i < sortedReadings.length; i++) {
    const prev = sortedReadings[i - 1];
    const cur = sortedReadings[i];
    const deltaBlows = cur.cumulativeBlows - prev.cumulativeBlows;
    const deltaDepthMm = cur.depthMm - prev.depthMm;
    if (deltaBlows <= 0 || deltaDepthMm < 0) continue;

    const dnRaw = Math.max(0.25, deltaDepthMm / deltaBlows);
    const dnEffective = dnRaw * coneFactor;
    const rawCbr = formula.computeCbr(dnEffective);
    const cappedCbr = Math.min(100, Math.max(0.1, rawCbr));
    const cls = classifyCbrStrength(cappedCbr);

    intervals.push({
      index: intervals.length + 1,
      rowId: cur.id,
      startBlows: prev.cumulativeBlows,
      endBlows: cur.cumulativeBlows,
      deltaBlows,
      fromDepthMm: roundPrecision(prev.depthMm, 1),
      toDepthMm: roundPrecision(cur.depthMm, 1),
      midDepthMm: roundPrecision((prev.depthMm + cur.depthMm) / 2, 1),
      deltaDepthMm: roundPrecision(deltaDepthMm, 1),
      dnMmPerBlow: roundPrecision(dnRaw, 2),
      rawCbrPct: roundPrecision(rawCbr, 1),
      cbrPct: roundPrecision(cappedCbr, 1),
      modulusMpa: estimateModulusMpaFromCbr(cappedCbr),
      strengthLabel: cls.label,
      strengthColor: cls.color,
      notes: cur.notes,
    });
  }

  // Layer breakpoints (automatic + manual)
  const autoSplitIndices = test.autoDetectLayers
    ? detectBreakpointIndices(sortedReadings, test.layerSensitivity)
    : [];
  const manualSet = new Set<number>(
    (test.manualLayerDepthsMm ?? []).map((d) => Math.round(d))
  );

  const boundaryDepthSet = new Set<number>();
  for (const idx of autoSplitIndices) {
    boundaryDepthSet.add(Math.round(sortedReadings[idx].depthMm));
  }
  for (const d of manualSet) {
    if (
      sortedReadings.length >= 2 &&
      d > sortedReadings[0].depthMm + 10 &&
      d < sortedReadings[sortedReadings.length - 1].depthMm - 10
    ) {
      boundaryDepthSet.add(d);
    }
  }

  const breakpointDepthsMm = Array.from(boundaryDepthSet).sort((a, b) => a - b);

  // Build layers from boundaries
  const layers: DcpLayerResult[] = [];
  if (sortedReadings.length >= 2) {
    const startDepth = sortedReadings[0].depthMm;
    const endDepth = sortedReadings[sortedReadings.length - 1].depthMm;
    const cuts = [startDepth, ...breakpointDepthsMm, endDepth];

    const interpBlowsAtDepth = (targetD: number): number => {
      if (targetD <= sortedReadings[0].depthMm) {
        return sortedReadings[0].cumulativeBlows;
      }
      for (let i = 1; i < sortedReadings.length; i++) {
        const p = sortedReadings[i - 1];
        const c = sortedReadings[i];
        if (targetD <= c.depthMm) {
          const span = c.depthMm - p.depthMm;
          if (span <= 0) return c.cumulativeBlows;
          const frac = (targetD - p.depthMm) / span;
          return p.cumulativeBlows + frac * (c.cumulativeBlows - p.cumulativeBlows);
        }
      }
      return sortedReadings[sortedReadings.length - 1].cumulativeBlows;
    };

    for (let i = 0; i < cuts.length - 1; i++) {
      const dFrom = roundPrecision(cuts[i], 1);
      const dTo = roundPrecision(cuts[i + 1], 1);
      const thick = roundPrecision(dTo - dFrom, 1);
      if (thick <= 0) continue;

      const bFrom = roundPrecision(interpBlowsAtDepth(dFrom), 1);
      const bTo = roundPrecision(interpBlowsAtDepth(dTo), 1);
      const blows = Math.max(0.5, roundPrecision(bTo - bFrom, 1));
      const meanDn = Math.max(0.25, thick / blows);
      const rawCbr = formula.computeCbr(meanDn * coneFactor);
      const cbr = roundPrecision(Math.min(100, Math.max(0.1, rawCbr)), 1);
      const cls = classifyCbrStrength(cbr);

      layers.push({
        layerNumber: layers.length + 1,
        fromDepthMm: dFrom,
        toDepthMm: dTo,
        thicknessMm: thick,
        startBlows: bFrom,
        endBlows: bTo,
        blowsCount: blows,
        meanDnMmPerBlow: roundPrecision(meanDn, 2),
        cbrPct: cbr,
        modulusMpa: estimateModulusMpaFromCbr(cbr),
        strengthLabel: cls.label,
        strengthColor: cls.color,
        isManualBoundary: i > 0 && manualSet.has(Math.round(dFrom)),
        isSoftPocket: false,
        isBelowTarget: cbr < (test.targetCbrPct || 0),
      });
    }

    // Mark soft pockets (e.g., layer substantially weaker than layer directly above OR below target CBR beneath stiff crust)
    for (let i = 1; i < layers.length; i++) {
      const above = layers[i - 1];
      const cur = layers[i];
      if (
        (above.cbrPct >= 10 && cur.cbrPct <= above.cbrPct * 0.45) ||
        (above.cbrPct >= (test.targetCbrPct || 5) &&
          cur.cbrPct < (test.targetCbrPct || 5))
      ) {
        cur.isSoftPocket = true;
      }
    }
  }

  // DSN800 (Cumulative blows at 800 mm penetration from surface)
  let dsn800Blows: number | null = null;
  if (sortedReadings.length >= 2) {
    const first = sortedReadings[0];
    const last = sortedReadings[sortedReadings.length - 1];
    if (last.depthMm >= 800) {
      for (let i = 1; i < sortedReadings.length; i++) {
        const p = sortedReadings[i - 1];
        const c = sortedReadings[i];
        if (800 >= p.depthMm && 800 <= c.depthMm) {
          const span = c.depthMm - p.depthMm;
          const frac = span > 0 ? (800 - p.depthMm) / span : 0;
          dsn800Blows = roundPrecision(
            p.cumulativeBlows + frac * (c.cumulativeBlows - p.cumulativeBlows),
            1
          );
          break;
        }
      }
    } else if (first.depthMm < 800) {
      dsn800Blows = null;
    }
  }

  let weightedCbrSum = 0;
  let totalThick = 0;
  let minCbr = Infinity;
  let maxCbr = -Infinity;
  for (const iv of intervals) {
    weightedCbrSum += iv.cbrPct * iv.deltaDepthMm;
    totalThick += iv.deltaDepthMm;
    if (iv.cbrPct < minCbr) minCbr = iv.cbrPct;
    if (iv.cbrPct > maxCbr) maxCbr = iv.cbrPct;
  }

  const startD = sortedReadings[0]?.depthMm ?? 0;
  const endD = sortedReadings[sortedReadings.length - 1]?.depthMm ?? 0;

  return {
    formula,
    sortedReadings,
    intervals,
    layers,
    breakpointDepthsMm,
    totalBlows: sortedReadings[sortedReadings.length - 1]?.cumulativeBlows ?? 0,
    totalDepthMm: endD,
    maxPenetrationMm: Math.max(0, roundPrecision(endD - startD, 1)),
    dsn800Blows,
    weightedMeanCbrPct:
      totalThick > 0 ? roundPrecision(weightedCbrSum / totalThick, 1) : null,
    minIntervalCbrPct: Number.isFinite(minCbr) ? roundPrecision(minCbr, 1) : null,
    maxIntervalCbrPct: Number.isFinite(maxCbr) ? roundPrecision(maxCbr, 1) : null,
    softPocketLayers: layers.filter((l) => l.isSoftPocket),
  };
}

export function buildDcpLookupTable(
  formulaId: DcpFormulaId
): Array<{
  dn: number;
  blowsPer100mm: number;
  cbr: number;
  modulusMpa: number;
  strength: string;
}> {
  const spec = DCP_FORMULAS[formulaId] ?? DCP_FORMULAS.trl_road_note_31;
  const dns = [2, 3, 4, 5, 7, 10, 12, 15, 20, 25, 30, 40, 50, 65, 80, 100];
  return dns.map((dn) => {
    const cbr = roundPrecision(Math.min(100, Math.max(0.1, spec.computeCbr(dn))), 1);
    return {
      dn,
      blowsPer100mm: roundPrecision(100 / dn, 1),
      cbr,
      modulusMpa: estimateModulusMpaFromCbr(cbr),
      strength: classifyCbrStrength(cbr).label,
    };
  });
}

export function createDefaultDcpTest(index = 1): DcpTestRecord {
  const now = new Date().toISOString().slice(0, 10);
  return {
    id: `dcp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    testId: `DCP-${String(index).padStart(2, '0')}`,
    location: '',
    chainage: '',
    testDate: now,
    operator: '',
    surfaceType: 'Pavement Subgrade',
    hammerMassKg: 8,
    coneAngleDeg: 60,
    seatingDepthMm: 0,
    formulaId: 'trl_road_note_31',
    targetCbrPct: 5,
    autoDetectLayers: true,
    layerSensitivity: 1.6,
    manualLayerDepthsMm: [],
    useDefaultLogo: true,
    readings: [
      { id: `dr-${Date.now()}-0`, cumulativeBlows: 0, depthMm: 0, notes: 'Zero / seating' },
    ],
  };
}

export function createSampleDcpTest(): DcpTestRecord {
  const pairs: Array<[number, number, string?]> = [
    [0, 0, 'Seating datum'],
    [5, 22, 'Granular Type-1 subbase'],
    [10, 44],
    [15, 68],
    [20, 92],
    [25, 118],
    [30, 145],
    [35, 175, 'Base of stiff crust'],
    [37, 265, 'Sudden drop into soft clay pocket'],
    [39, 360],
    [41, 450, 'Base of soft pocket'],
    [45, 515, 'Natural firm-stiff clay subgrade'],
    [50, 585],
    [55, 650],
    [60, 720],
    [65, 790],
    [70, 855, 'Test termination'],
  ];
  return {
    id: `dcp-sample-${Date.now()}`,
    testId: 'DCP-01 (Demo)',
    location: 'Access Haul Road · Trial Pit TP-04',
    chainage: 'Ch 0+240m',
    testDate: new Date().toISOString().slice(0, 10),
    operator: 'Site Geotech Eng.',
    surfaceType: 'Compacted Granular Crust over Clay Subgrade',
    groundwaterNotes: 'Damp pocket encountered 180–450 mm BGL',
    hammerMassKg: 8,
    coneAngleDeg: 60,
    seatingDepthMm: 0,
    formulaId: 'trl_road_note_31',
    targetCbrPct: 5,
    autoDetectLayers: true,
    layerSensitivity: 1.6,
    manualLayerDepthsMm: [],
    useDefaultLogo: true,
    notes:
      'Stiff granular surface crust (~52–59% CBR) underlain by a soft clay pocket (~3.6% CBR) from 175–450 mm.',
    readings: pairs.map(([cumulativeBlows, depthMm, notes], idx) => ({
      id: `dcp-sr-${idx}-${Date.now()}`,
      cumulativeBlows,
      depthMm,
      notes,
    })),
  };
}

export async function parseDcpReadingsExcel(
  file: File
): Promise<DcpReadingRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
  });
  if (rows.length === 0) {
    throw new Error('The uploaded DCP spreadsheet appears to be empty.');
  }

  const parsed: DcpReadingRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const entries = Object.entries(r).map(([k, v]) => [
      k.trim().toLowerCase(),
      v,
    ] as const);

    const findVal = (patterns: RegExp[]): unknown => {
      for (const p of patterns) {
        const match = entries.find(([k]) => p.test(k));
        if (match) return match[1];
      }
      return undefined;
    };

    const blowsRaw = findVal([
      /cum.*blow/i,
      /^blows?$/i,
      /hammer.*blow/i,
      /^n$/i,
    ]);
    const depthRaw = findVal([
      /depth/i,
      /penetration/i,
      /reading.*mm/i,
      /^mm$/i,
    ]);
    const noteRaw = findVal([/note/i, /comment/i, /remark/i, /layer/i]);

    const blows = Number(blowsRaw);
    const depth = Number(depthRaw);
    if (!Number.isFinite(blows) || !Number.isFinite(depth)) continue;

    parsed.push({
      id: `dcp-imp-${Date.now()}-${i}`,
      cumulativeBlows: Math.max(0, blows),
      depthMm: Math.max(0, depth),
      notes: noteRaw ? String(noteRaw).trim() || undefined : undefined,
    });
  }

  if (parsed.length < 2) {
    throw new Error(
      'Could not find at least 2 valid rows with "Cumulative Blows" and "Depth (mm)" columns.'
    );
  }
  return parsed.sort((a, b) => a.cumulativeBlows - b.cumulativeBlows);
}

export async function downloadDcpTemplateExcel(): Promise<ExportResult> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Geotechnical Installation Tool';
  const ws = wb.addWorksheet('DCP Readings');
  ws.addRow(['Cumulative Blows', 'Depth (mm)', 'Notes']);
  const sample = createSampleDcpTest().readings;
  for (const row of sample) {
    ws.addRow([row.cumulativeBlows, row.depthMm, row.notes || '']);
  }
  ws.columns = [{ width: 20 }, { width: 16 }, { width: 32 }];
  ws.getRow(1).font = { bold: true };
  const buf = await wb.xlsx.writeBuffer();
  return saveOrShareFile(
    new Uint8Array(buf),
    'DCP_to_CBR_Template.xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    { category: 'excel', boreholeName: 'DCP Template' }
  );
}

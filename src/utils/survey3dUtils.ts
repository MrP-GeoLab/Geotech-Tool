import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  LevellingTriggerLevel,
  ProjectSurvey3dData,
  Survey3dCoordValue,
  Survey3dEpoch,
  Survey3dPoint,
  Survey3dSetup,
  Survey3dSketch,
  Survey3dStructureLine,
} from '../types/extensometer';
import { roundPrecision } from './calculations';
import { evaluateDisplacementColor, normalizePointKey } from './levellingUtils';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export const SURVEY3D_SETUP_PALETTE = [
  '#0284C7',
  '#D97706',
  '#7C3AED',
  '#059669',
  '#DB2777',
  '#0F766E',
];

export const DEFAULT_SURVEY3D_TRIGGERS: LevellingTriggerLevel[] = [
  { id: 's3d-trig-normal', label: 'Normal', thresholdMm: 0, color: '#10B981' },
  { id: 's3d-trig-alert', label: 'Alert', thresholdMm: 3, color: '#F59E0B' },
  { id: 's3d-trig-action', label: 'Action', thresholdMm: 7, color: '#F97316' },
  { id: 's3d-trig-alarm', label: 'Alarm', thresholdMm: 12, color: '#EF4444' },
];

export function createDefaultSurvey3dData(): ProjectSurvey3dData {
  return {
    setups: [],
    points: [],
    surveys: [],
    sketches: [],
    structureLines: [],
    activeSketchId: null,
    showSketchBackground: true,
    showPointIds: true,
    showSetupIds: true,
    showSightLines: true,
    showStructureLines: true,
    showLateralVectors: true,
    graphSettings: {
      customTitle: '',
      xAxisLabel: 'Monitoring Date',
      yAxisLabel: '',
      showLogo: true,
      groupByStructure: false,
    },
    triggers: DEFAULT_SURVEY3D_TRIGGERS.map((t) => ({ ...t })),
  };
}

export function sortSurvey3dEpochsChronologically(
  surveys: Survey3dEpoch[]
): Survey3dEpoch[] {
  return [...surveys].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
}

export function getEffectiveBaselineSurvey3d(
  data: ProjectSurvey3dData
): Survey3dEpoch | null {
  const sorted = sortSurvey3dEpochsChronologically(data.surveys);
  if (sorted.length === 0) return null;
  if (data.baselineSurveyId) {
    const found = sorted.find((s) => s.id === data.baselineSurveyId);
    if (found) return found;
  }
  return sorted[0];
}

export function getPointCoordFromEpoch(
  epoch: Survey3dEpoch | null | undefined,
  point: Survey3dPoint
): Survey3dCoordValue | null {
  if (!epoch) return null;
  if (point.pointId in epoch.coordsByPointId) {
    return epoch.coordsByPointId[point.pointId] ?? null;
  }
  const key = normalizePointKey(point.pointId);
  for (const [k, v] of Object.entries(epoch.coordsByPointId)) {
    if (normalizePointKey(k) === key) return v ?? null;
  }
  return null;
}

export const MISSING_READING_PRESETS = [
  'Prism obstructed',
  'Scaffold / hoardings',
  'Access restricted',
  'Damaged / missing',
  'Vehicle / plant blocking',
] as const;

export function getPointMissingNoteFromEpoch(
  epoch: Survey3dEpoch | null | undefined,
  point: Survey3dPoint
): string | null {
  if (!epoch?.missingNotesByPointId) return null;
  if (point.pointId in epoch.missingNotesByPointId) {
    const val = (epoch.missingNotesByPointId[point.pointId] || '').trim();
    return val || null;
  }
  const key = normalizePointKey(point.pointId);
  for (const [k, v] of Object.entries(epoch.missingNotesByPointId)) {
    if (normalizePointKey(k) === key) {
      const val = (v || '').trim();
      return val || null;
    }
  }
  return null;
}

export function getIntegerPrefixWithDot(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  if (value < 0 && Math.trunc(value) === 0) {
    return '-0.';
  }
  return `${Math.trunc(value)}.`;
}

export interface StructureLineVectors {
  lengthM: number;
  /** Unit vector along wall line Start -> End */
  tangentE: number;
  tangentN: number;
  /** Unit normal vector representing + perpendicular direction */
  normalE: number;
  normalN: number;
  azimuthDeg: number;
  normalAzimuthDeg: number;
}

export function computeStructureLineVectors(
  line: Pick<Survey3dStructureLine, 'startE' | 'startN' | 'endE' | 'endN' | 'flipNormal'>
): StructureLineVectors | null {
  const dE = line.endE - line.startE;
  const dN = line.endN - line.startN;
  const lengthM = Math.hypot(dE, dN);
  if (!Number.isFinite(lengthM) || lengthM < 1e-6) return null;

  const tangentE = dE / lengthM;
  const tangentN = dN / lengthM;
  // Base +90° clockwise normal (looking Start -> End, + is to the right side)
  const sign = line.flipNormal ? -1 : 1;
  const normalE = sign * tangentN;
  const normalN = sign * -tangentE;

  const rawAz = (Math.atan2(tangentE, tangentN) * 180) / Math.PI;
  const azimuthDeg = roundPrecision(((rawAz % 360) + 360) % 360, 1);
  const rawNormAz = (Math.atan2(normalE, normalN) * 180) / Math.PI;
  const normalAzimuthDeg = roundPrecision(((rawNormAz % 360) + 360) % 360, 1);

  return {
    lengthM: roundPrecision(lengthM, 3),
    tangentE,
    tangentN,
    normalE,
    normalN,
    azimuthDeg,
    normalAzimuthDeg,
  };
}

export function resolvePointStructureLine(
  point: Survey3dPoint,
  structureLines: Survey3dStructureLine[] | undefined
): Survey3dStructureLine | null {
  if (!structureLines || structureLines.length === 0) return null;

  // 1. Direct individual point assignment takes priority
  for (const line of structureLines) {
    if (line.assignedPointIds?.includes(point.id)) {
      return line;
    }
  }

  // 2. Otherwise fall back to Set/Group assignment
  const setKey = (point.setName || '').trim().toLowerCase();
  if (setKey) {
    for (const line of structureLines) {
      if (
        line.assignedSetNames?.some(
          (s) => s.trim().toLowerCase() === setKey
        )
      ) {
        return line;
      }
    }
  }

  return null;
}

export function computePointPerpendicularMm(
  deltaEMm: number | null,
  deltaNMm: number | null,
  line: Survey3dStructureLine | null
): { perpMm: number | null; parallelMm: number | null } {
  if (deltaEMm === null || deltaNMm === null || !line) {
    return { perpMm: null, parallelMm: null };
  }
  const vec = computeStructureLineVectors(line);
  if (!vec) return { perpMm: null, parallelMm: null };
  const perpMm = roundPrecision(deltaEMm * vec.normalE + deltaNMm * vec.normalN, 2);
  const parallelMm = roundPrecision(deltaEMm * vec.tangentE + deltaNMm * vec.tangentN, 2);
  return { perpMm, parallelMm };
}

export function computeLateralMovementMm(
  deltaEMm: number | null,
  deltaNMm: number | null
): { lateralMm: number | null; bearingDeg: number | null } {
  if (deltaEMm === null || deltaNMm === null) {
    return { lateralMm: null, bearingDeg: null };
  }
  const lateralMm = roundPrecision(Math.hypot(deltaEMm, deltaNMm), 2);
  if (lateralMm < 0.05) {
    return { lateralMm, bearingDeg: null };
  }
  const rawDeg = (Math.atan2(deltaEMm, deltaNMm) * 180) / Math.PI;
  const bearingDeg = roundPrecision(((rawDeg % 360) + 360) % 360, 0);
  return { lateralMm, bearingDeg };
}

export interface Survey3dPointDisplacementRow {
  point: Survey3dPoint;
  current: Survey3dCoordValue | null;
  baseline: Survey3dCoordValue | null;
  previous: Survey3dCoordValue | null;
  deltaBaseEastingMm: number | null;
  deltaBaseNorthingMm: number | null;
  deltaBaseElevMm: number | null;
  deltaBaseLateralMm: number | null;
  deltaBaseLateralBearingDeg: number | null;
  deltaBase3dMm: number | null;
  deltaPrevEastingMm: number | null;
  deltaPrevNorthingMm: number | null;
  deltaPrevElevMm: number | null;
  deltaPrevLateralMm: number | null;
  deltaPrev3dMm: number | null;
  assignedStructureLine: Survey3dStructureLine | null;
  deltaBasePerpMm: number | null;
  deltaPrevPerpMm: number | null;
  deltaBaseParallelMm: number | null;
  maxAbsBaseMm: number | null;
  triggerHex: string;
  triggerLabel: string;
}

export function computeSurvey3dDisplacements(
  data: ProjectSurvey3dData,
  targetSurveyId?: string
): {
  sortedSurveys: Survey3dEpoch[];
  targetSurvey: Survey3dEpoch | null;
  baselineSurvey: Survey3dEpoch | null;
  previousSurvey: Survey3dEpoch | null;
  rows: Survey3dPointDisplacementRow[];
} {
  const sortedSurveys = sortSurvey3dEpochsChronologically(data.surveys);
  const baselineSurvey = getEffectiveBaselineSurvey3d(data);

  const targetSurvey =
    (targetSurveyId
      ? sortedSurveys.find((s) => s.id === targetSurveyId)
      : sortedSurveys[sortedSurveys.length - 1]) ?? null;

  const targetIdx = targetSurvey
    ? sortedSurveys.findIndex((s) => s.id === targetSurvey.id)
    : -1;
  const previousSurvey = targetIdx > 0 ? sortedSurveys[targetIdx - 1] : null;
  const structureLines = data.structureLines ?? [];

  const hmConfig = {
    enabled: true,
    mode: 'abs' as const,
    smoothGradient: false,
    triggers: data.triggers.length > 0 ? data.triggers : DEFAULT_SURVEY3D_TRIGGERS,
  };

  const rows: Survey3dPointDisplacementRow[] = data.points.map((point) => {
    const current = getPointCoordFromEpoch(targetSurvey, point);
    const fromBaseEpoch = getPointCoordFromEpoch(baselineSurvey, point);
    const baseline: Survey3dCoordValue | null =
      fromBaseEpoch ??
      (point.baseEasting !== null &&
      point.baseNorthing !== null &&
      point.baseElevation !== null
        ? {
            easting: point.baseEasting,
            northing: point.baseNorthing,
            elevation: point.baseElevation,
          }
        : null);
    const previous = getPointCoordFromEpoch(previousSurvey, point);

    const dBaseE =
      current && baseline
        ? roundPrecision((current.easting - baseline.easting) * 1000, 2)
        : null;
    const dBaseN =
      current && baseline
        ? roundPrecision((current.northing - baseline.northing) * 1000, 2)
        : null;
    const dBaseZ =
      current && baseline
        ? roundPrecision((current.elevation - baseline.elevation) * 1000, 2)
        : null;
    const baseLat = computeLateralMovementMm(dBaseE, dBaseN);
    const dBase3d =
      dBaseE !== null && dBaseN !== null && dBaseZ !== null
        ? roundPrecision(Math.hypot(dBaseE, dBaseN, dBaseZ), 2)
        : null;

    const dPrevE =
      current && previous
        ? roundPrecision((current.easting - previous.easting) * 1000, 2)
        : null;
    const dPrevN =
      current && previous
        ? roundPrecision((current.northing - previous.northing) * 1000, 2)
        : null;
    const dPrevZ =
      current && previous
        ? roundPrecision((current.elevation - previous.elevation) * 1000, 2)
        : null;
    const prevLat = computeLateralMovementMm(dPrevE, dPrevN);
    const dPrev3d =
      dPrevE !== null && dPrevN !== null && dPrevZ !== null
        ? roundPrecision(Math.hypot(dPrevE, dPrevN, dPrevZ), 2)
        : null;

    const assignedStructureLine = resolvePointStructureLine(point, structureLines);
    const basePerp = computePointPerpendicularMm(dBaseE, dBaseN, assignedStructureLine);
    const prevPerp = computePointPerpendicularMm(dPrevE, dPrevN, assignedStructureLine);

    const maxAbsBaseMm =
      dBaseE !== null && dBaseN !== null && dBaseZ !== null
        ? roundPrecision(Math.max(Math.abs(dBaseE), Math.abs(dBaseN), Math.abs(dBaseZ)), 2)
        : null;

    const trig = evaluateDisplacementColor(maxAbsBaseMm, hmConfig);

    return {
      point,
      current,
      baseline,
      previous,
      deltaBaseEastingMm: dBaseE,
      deltaBaseNorthingMm: dBaseN,
      deltaBaseElevMm: dBaseZ,
      deltaBaseLateralMm: baseLat.lateralMm,
      deltaBaseLateralBearingDeg: baseLat.bearingDeg,
      deltaBase3dMm: dBase3d,
      deltaPrevEastingMm: dPrevE,
      deltaPrevNorthingMm: dPrevN,
      deltaPrevElevMm: dPrevZ,
      deltaPrevLateralMm: prevLat.lateralMm,
      deltaPrev3dMm: dPrev3d,
      assignedStructureLine,
      deltaBasePerpMm: basePerp.perpMm,
      deltaPrevPerpMm: prevPerp.perpMm,
      deltaBaseParallelMm: basePerp.parallelMm,
      maxAbsBaseMm,
      triggerHex: trig.hex,
      triggerLabel: trig.triggerLabel,
    };
  });

  return {
    sortedSurveys,
    targetSurvey,
    baselineSurvey,
    previousSurvey,
    rows,
  };
}

function normalizeHeader(v: unknown): string {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseExcelNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const cleaned = v.trim().replace(/,/g, '');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parseExcelDateCell(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 16);
  }
  if (typeof raw === 'number' && raw > 25000 && raw < 80000) {
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 16);
    }
  }
  const str = String(raw ?? '').trim();
  if (!str) return null;
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 16);
  }
  return null;
}

export async function processSurvey3dSketchFile(
  file: File,
  customName?: string
): Promise<Survey3dSketch> {
  let sourceCanvas: HTMLCanvasElement;
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const page = await pdf.getPage(1);
    const baseVp = page.getViewport({ scale: 1 });
    const targetScale = Math.min(4, Math.max(2, 2400 / Math.max(1, baseVp.width)));
    const vp = page.getViewport({ scale: targetScale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize canvas for PDF sketch.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    sourceCanvas = canvas;
  } else {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Unsupported or unreadable image file.'));
        image.src = url;
      });
      sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = img.naturalWidth || img.width || 1200;
      sourceCanvas.height = img.naturalHeight || img.height || 900;
      const ctx = sourceCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.drawImage(img, 0, 0);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const maxSide = 2600;
  const scale = Math.min(1, maxSide / Math.max(sourceCanvas.width, sourceCanvas.height));
  const outW = Math.max(1, Math.round(sourceCanvas.width * scale));
  const outH = Math.max(1, Math.round(sourceCanvas.height * scale));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('Canvas 2D context unavailable.');
  outCtx.fillStyle = '#FFFFFF';
  outCtx.fillRect(0, 0, outW, outH);
  outCtx.drawImage(sourceCanvas, 0, 0, outW, outH);

  let dataUrl = outCanvas.toDataURL('image/jpeg', 0.86);
  if (dataUrl.length > 900 * 1024) {
    dataUrl = outCanvas.toDataURL('image/jpeg', 0.72);
  }
  const sizeKb = Math.round((dataUrl.length * 0.75) / 1024);

  const cleanName =
    customName?.trim() ||
    file.name.replace(/\.[^/.]+$/, '').trim() ||
    'Survey Sketch';

  return {
    id: `s3d-sk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    fileName: file.name,
    dataUrl,
    widthPx: outW,
    heightPx: outH,
    sizeKb,
    uploadedAt: new Date().toISOString().slice(0, 16),
  };
}

export async function parseSurvey3dCoordinatesExcel(file: File): Promise<{
  points: Survey3dPoint[];
  setupNamesFound: string[];
  warnings: string[];
}> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (rows.length < 2) {
    throw new Error('Spreadsheet is empty or missing a header row.');
  }

  let headerRowIdx = 0;
  for (let r = 0; r < Math.min(8, rows.length); r++) {
    const norms = rows[r].map(normalizeHeader);
    if (
      norms.some((h) => h.includes('point') || h === 'id' || h === 'prism') &&
      norms.some((h) => h.includes('east') || h === 'e' || h === 'x')
    ) {
      headerRowIdx = r;
      break;
    }
  }

  const norms = rows[headerRowIdx].map(normalizeHeader);
  const findCol = (preds: Array<(h: string) => boolean>): number => {
    for (const p of preds) {
      const idx = norms.findIndex(p);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idIdx = findCol([
    (h) => h === 'pointid' || h === 'prismid' || h === 'ptid' || h === 'id' || h === 'point' || h === 'prism',
    (h) => h.includes('point') || h.includes('prism'),
  ]);
  const setIdx = findCol([
    (h) => h === 'set' || h === 'setname' || h === 'group' || h === 'wall' || h === 'zone',
    (h) => h.includes('set') || h.includes('group'),
  ]);
  const setupIdx = findCol([
    (h) => h === 'setup' || h === 'station' || h === 'setupid' || h === 'stn',
    (h) => h.includes('setup') || h.includes('station'),
  ]);
  const eIdx = findCol([
    (h) => h === 'easting' || h === 'east' || h === 'e' || h === 'x' || h === 'eastingm' || h === 'baseeasting',
    (h) => h.includes('easting'),
  ]);
  const nIdx = findCol([
    (h) => h === 'northing' || h === 'north' || h === 'n' || h === 'y' || h === 'northingm' || h === 'basenorthing',
    (h) => h.includes('northing'),
  ]);
  const zIdx = findCol([
    (h) =>
      h === 'elevation' ||
      h === 'elev' ||
      h === 'rl' ||
      h === 'level' ||
      h === 'z' ||
      h === 'height' ||
      h === 'elevationm' ||
      h === 'baseelevation',
    (h) => h.includes('elev') || h.includes('level') || h.includes('height'),
  ]);

  if (idIdx === -1 || eIdx === -1 || nIdx === -1) {
    throw new Error('Could not find Point ID, Easting, and Northing columns.');
  }

  const points: Survey3dPoint[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  const setupNameSet = new Set<string>();

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    const pointId = String(row[idIdx] ?? '').trim();
    if (!pointId) continue;
    const e = parseExcelNumber(row[eIdx]);
    const n = parseExcelNumber(row[nIdx]);
    const z = zIdx !== -1 ? parseExcelNumber(row[zIdx]) : null;

    if (e === null || n === null) {
      warnings.push(`Row ${r + 1} (${pointId}): skipped due to missing E/N coordinates.`);
      continue;
    }

    const key = normalizePointKey(pointId);
    if (seen.has(key)) {
      warnings.push(`Duplicate Point ID "${pointId}" ignored.`);
      continue;
    }
    seen.add(key);

    const setName =
      setIdx !== -1 && String(row[setIdx] ?? '').trim()
        ? String(row[setIdx]).trim()
        : 'Prism Group';
    const setupRaw =
      setupIdx !== -1 && String(row[setupIdx] ?? '').trim()
        ? String(row[setupIdx]).trim()
        : '';
    if (setupRaw) {
      setupRaw
        .split(/[,;/]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => setupNameSet.add(s));
    }

    points.push({
      id: `s3d-pt-${Date.now()}-${r}-${Math.random().toString(36).slice(2, 6)}`,
      pointId,
      setName,
      assignedSetupIds: setupRaw
        ? setupRaw
            .split(/[,;/]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined,
      baseEasting: roundPrecision(e, 4),
      baseNorthing: roundPrecision(n, 4),
      baseElevation: z !== null ? roundPrecision(z, 4) : null,
    });
  }

  if (points.length === 0) {
    throw new Error('No valid 3D point rows were found in the file.');
  }

  return {
    points,
    setupNamesFound: Array.from(setupNameSet),
    warnings,
  };
}

export interface ParsedSurvey3dEpochCandidate {
  suggestedLabel: string;
  suggestedTimestamp: string;
  coordsByPointId: Record<string, Survey3dCoordValue>;
  missingNotesByPointId?: Record<string, string>;
}

export interface ParsedSurvey3dUploadResult {
  epochs: ParsedSurvey3dEpochCandidate[];
  rawPointIds: string[];
}

function extractMissingNoteText(
  noteCell: unknown,
  eCell: unknown,
  nCell: unknown,
  zCell: unknown
): string | null {
  const fromNote = String(noteCell ?? '').trim();
  if (fromNote) return fromNote;
  for (const cell of [eCell, nCell, zCell]) {
    const s = String(cell ?? '').trim();
    if (!s || s === '-' || s === '—' || s === '–') continue;
    // Ignore numeric-looking strings
    const cleaned = s.replace(/,/g, '');
    if (Number.isFinite(Number(cleaned))) continue;
    return s;
  }
  return null;
}

export async function parseSurvey3dEpochsExcel(
  file: File
): Promise<ParsedSurvey3dUploadResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (rows.length < 2) {
    throw new Error('Survey spreadsheet must have a header row and measurement rows.');
  }

  let headerRowIdx = 0;
  for (let r = 0; r < Math.min(8, rows.length); r++) {
    const norms = rows[r].map(normalizeHeader);
    if (norms.some((h) => h.includes('point') || h === 'id' || h === 'prism')) {
      headerRowIdx = r;
      break;
    }
  }

  const rawHeaders = rows[headerRowIdx];
  const norms = rawHeaders.map(normalizeHeader);
  const idIdx = norms.findIndex(
    (h) =>
      h === 'pointid' ||
      h === 'prismid' ||
      h === 'ptid' ||
      h === 'id' ||
      h === 'point' ||
      h === 'prism' ||
      h.includes('pointid')
  );
  if (idIdx === -1) {
    throw new Error('Could not find a "Point ID" column in the survey spreadsheet.');
  }

  const dateIdx = norms.findIndex(
    (h) =>
      h === 'date' ||
      h === 'datetime' ||
      h === 'timestamp' ||
      h === 'surveydate' ||
      h === 'epoch' ||
      h === 'survey' ||
      h === 'surveyset'
  );
  const eIdx = norms.findIndex(
    (h) => h === 'easting' || h === 'eastingm' || h === 'east' || h === 'e' || h === 'x'
  );
  const nIdx = norms.findIndex(
    (h) => h === 'northing' || h === 'northingm' || h === 'north' || h === 'n' || h === 'y'
  );
  const zIdx = norms.findIndex(
    (h) =>
      h === 'elevation' ||
      h === 'elevationm' ||
      h === 'elev' ||
      h === 'elevm' ||
      h === 'z' ||
      h === 'rl' ||
      h === 'level' ||
      h === 'height'
  );
  const noteIdx = norms.findIndex(
    (h) =>
      h === 'note' ||
      h === 'notes' ||
      h === 'reason' ||
      h === 'comment' ||
      h === 'comments' ||
      h === 'remark' ||
      h === 'remarks' ||
      h === 'missingnote'
  );

  const nowIso = new Date().toISOString().slice(0, 16);
  const rawPointIdSet = new Set<string>();

  // 1. Long format: Point ID | Date/Survey | Easting | Northing | Elevation
  if (dateIdx !== -1 && eIdx !== -1 && nIdx !== -1 && zIdx !== -1) {
    const grouped = new Map<
      string,
      {
        label: string;
        ts: string;
        coords: Record<string, Survey3dCoordValue>;
        missingNotes: Record<string, string>;
      }
    >();

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      const pt = String(row[idIdx] ?? '').trim();
      if (!pt) continue;
      const e = parseExcelNumber(row[eIdx]);
      const n = parseExcelNumber(row[nIdx]);
      const z = parseExcelNumber(row[zIdx]);
      const missingText =
        e === null || n === null || z === null
          ? extractMissingNoteText(
              noteIdx !== -1 ? row[noteIdx] : '',
              row[eIdx],
              row[nIdx],
              row[zIdx]
            )
          : null;
      if ((e === null || n === null || z === null) && !missingText) continue;

      rawPointIdSet.add(pt);
      const rawDateVal = row[dateIdx];
      const parsedTs = parseExcelDateCell(rawDateVal);
      const rawText = String(rawDateVal ?? '').trim();
      const key = parsedTs || rawText || nowIso;
      if (!grouped.has(key)) {
        grouped.set(key, {
          label: rawText || (parsedTs ? parsedTs.slice(0, 10) : 'Survey Set'),
          ts: parsedTs || nowIso,
          coords: {},
          missingNotes: {},
        });
      }
      if (e !== null && n !== null && z !== null) {
        grouped.get(key)!.coords[pt] = {
          easting: roundPrecision(e, 4),
          northing: roundPrecision(n, 4),
          elevation: roundPrecision(z, 4),
        };
      } else if (missingText) {
        grouped.get(key)!.missingNotes[pt] = missingText;
      }
    }

    const epochs: ParsedSurvey3dEpochCandidate[] = Array.from(grouped.values()).map((g) => ({
      suggestedLabel: g.label,
      suggestedTimestamp: g.ts,
      coordsByPointId: g.coords,
      missingNotesByPointId:
        Object.keys(g.missingNotes).length > 0 ? g.missingNotes : undefined,
    }));
    if (epochs.length === 0) {
      throw new Error('No valid Point ID + Easting + Northing + Elevation rows found.');
    }
    return { epochs, rawPointIds: Array.from(rawPointIdSet) };
  }

  // 2. Single survey epoch: Point ID | Easting | Northing | Elevation
  if (eIdx !== -1 && nIdx !== -1 && zIdx !== -1) {
    const coordsByPointId: Record<string, Survey3dCoordValue> = {};
    const missingNotesByPointId: Record<string, string> = {};
    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      const pt = String(row[idIdx] ?? '').trim();
      if (!pt) continue;
      const e = parseExcelNumber(row[eIdx]);
      const n = parseExcelNumber(row[nIdx]);
      const z = parseExcelNumber(row[zIdx]);
      if (e !== null && n !== null && z !== null) {
        rawPointIdSet.add(pt);
        coordsByPointId[pt] = {
          easting: roundPrecision(e, 4),
          northing: roundPrecision(n, 4),
          elevation: roundPrecision(z, 4),
        };
      } else {
        const missingText = extractMissingNoteText(
          noteIdx !== -1 ? row[noteIdx] : '',
          row[eIdx],
          row[nIdx],
          row[zIdx]
        );
        if (missingText) {
          rawPointIdSet.add(pt);
          missingNotesByPointId[pt] = missingText;
        }
      }
    }
    if (
      Object.keys(coordsByPointId).length === 0 &&
      Object.keys(missingNotesByPointId).length === 0
    ) {
      throw new Error('No valid 3D coordinate measurements were found.');
    }
    const baseName = file.name.replace(/\.[^.]+$/, '');
    return {
      epochs: [
        {
          suggestedLabel: baseName || '3D Survey Upload',
          suggestedTimestamp: nowIso,
          coordsByPointId,
          missingNotesByPointId:
            Object.keys(missingNotesByPointId).length > 0
              ? missingNotesByPointId
              : undefined,
        },
      ],
      rawPointIds: Array.from(rawPointIdSet),
    };
  }

  // 3. Wide multi-epoch format: columns named like "2026-11-01 E", "2026-11-01 N", "2026-11-01 Elev"
  const groups = new Map<
    string,
    { label: string; ts: string; eCol?: number; nCol?: number; zCol?: number }
  >();
  for (let c = 0; c < rawHeaders.length; c++) {
    if (c === idIdx) continue;
    const hRaw = String(rawHeaders[c] ?? '').trim();
    if (!hRaw) continue;
    const axisMatch = hRaw.match(
      /^(.*?)(?:[\s_-]+)(easting|northing|elevation|elev|rl|e|n|z|x|y)(?:\s*\(m\))?$/i
    );
    if (!axisMatch) continue;
    const prefix = axisMatch[1].trim();
    const axis = axisMatch[2].toLowerCase();
    if (!prefix) continue;
    if (!groups.has(prefix)) {
      groups.set(prefix, {
        label: prefix,
        ts: parseExcelDateCell(prefix) || nowIso,
      });
    }
    const g = groups.get(prefix)!;
    if (axis === 'e' || axis === 'x' || axis === 'easting') g.eCol = c;
    else if (axis === 'n' || axis === 'y' || axis === 'northing') g.nCol = c;
    else g.zCol = c;
  }

  const completeGroups = Array.from(groups.values()).filter(
    (g) => g.eCol !== undefined && g.nCol !== undefined && g.zCol !== undefined
  );
  if (completeGroups.length === 0) {
    throw new Error(
      'Could not find Easting, Northing, and Elevation columns (or Date-prefixed E/N/Elev sets).'
    );
  }

  const epochs: ParsedSurvey3dEpochCandidate[] = completeGroups.map((g, idx) => {
    const coords: Record<string, Survey3dCoordValue> = {};
    const missingNotes: Record<string, string> = {};
    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      const pt = String(row[idIdx] ?? '').trim();
      if (!pt) continue;
      const e = parseExcelNumber(row[g.eCol!]);
      const n = parseExcelNumber(row[g.nCol!]);
      const z = parseExcelNumber(row[g.zCol!]);
      if (e !== null && n !== null && z !== null) {
        rawPointIdSet.add(pt);
        coords[pt] = {
          easting: roundPrecision(e, 4),
          northing: roundPrecision(n, 4),
          elevation: roundPrecision(z, 4),
        };
      } else {
        const missingText = extractMissingNoteText(
          '',
          row[g.eCol!],
          row[g.nCol!],
          row[g.zCol!]
        );
        if (missingText) {
          rawPointIdSet.add(pt);
          missingNotes[pt] = missingText;
        }
      }
    }
    const fallbackTs = new Date(Date.now() + idx * 86400 * 1000)
      .toISOString()
      .slice(0, 16);
    return {
      suggestedLabel: g.label,
      suggestedTimestamp: g.ts || fallbackTs,
      coordsByPointId: coords,
      missingNotesByPointId:
        Object.keys(missingNotes).length > 0 ? missingNotes : undefined,
    };
  });

  return { epochs, rawPointIds: Array.from(rawPointIdSet) };
}

/** Generate a realistic 2-setup Total Station 3D monitoring job across 4 epochs */
export function createSampleSurvey3dData(): ProjectSurvey3dData {
  const baseE = 532400;
  const baseN = 181900;

  const setups: Survey3dSetup[] = [
    {
      id: 'stn-01',
      name: 'STN-01 (West Pillar)',
      easting: baseE - 18,
      northing: baseN + 12,
      elevation: 28.45,
      color: SURVEY3D_SETUP_PALETTE[0],
      notes: 'Main west control station',
    },
    {
      id: 'stn-02',
      name: 'STN-02 (South Reference)',
      easting: baseE + 18,
      northing: baseN - 14,
      elevation: 27.9,
      color: SURVEY3D_SETUP_PALETTE[1],
      notes: 'South wall control setup',
    },
  ];

  const pointDefs: Array<{
    pointId: string;
    setName: string;
    setupIds: string[];
    e: number;
    n: number;
    z: number;
    driftE: number;
    driftN: number;
    driftZ: number;
  }> = [
    { pointId: 'MP-01', setName: 'North Wall', setupIds: ['stn-01'], e: baseE + 2, n: baseN + 28, z: 25.412, driftE: 1.5, driftN: -4.2, driftZ: -2.1 },
    { pointId: 'MP-02', setName: 'North Wall', setupIds: ['stn-01'], e: baseE + 12, n: baseN + 28, z: 25.425, driftE: 2.2, driftN: -7.6, driftZ: -3.8 },
    { pointId: 'MP-03', setName: 'North Wall', setupIds: ['stn-01', 'stn-02'], e: baseE + 22, n: baseN + 28, z: 25.398, driftE: 1.8, driftN: -9.4, driftZ: -5.2 },
    { pointId: 'MP-04', setName: 'North Wall', setupIds: ['stn-02'], e: baseE + 32, n: baseN + 28, z: 25.43, driftE: -0.9, driftN: -5.5, driftZ: -2.6 },
    { pointId: 'MP-05', setName: 'East Pile Cap', setupIds: ['stn-02'], e: baseE + 34, n: baseN + 16, z: 24.85, driftE: -6.8, driftN: 1.2, driftZ: -4.4 },
    { pointId: 'MP-06', setName: 'East Pile Cap', setupIds: ['stn-02'], e: baseE + 34, n: baseN + 6, z: 24.875, driftE: -10.5, driftN: 1.9, driftZ: -6.9 },
    { pointId: 'MP-07', setName: 'East Pile Cap', setupIds: ['stn-02'], e: baseE + 34, n: baseN - 2, z: 24.892, driftE: -4.1, driftN: 0.6, driftZ: -2.8 },
    { pointId: 'MP-08', setName: 'West Structure', setupIds: ['stn-01'], e: baseE - 2, n: baseN + 20, z: 26.115, driftE: 2.9, driftN: -1.1, driftZ: -1.9 },
    { pointId: 'MP-09', setName: 'West Structure', setupIds: ['stn-01'], e: baseE - 2, n: baseN + 8, z: 26.104, driftE: 3.4, driftN: 0.4, driftZ: -2.2 },
  ];

  const points: Survey3dPoint[] = pointDefs.map((d, idx) => ({
    id: `sample-s3d-${idx + 1}`,
    pointId: d.pointId,
    setName: d.setName,
    assignedSetupIds: d.setupIds,
    baseEasting: d.e,
    baseNorthing: d.n,
    baseElevation: d.z,
  }));

  const epochsSpec = [
    { id: 's3d-ep-0', ts: '2026-11-01T08:00', label: 'Baseline 3D', factor: 0 },
    { id: 's3d-ep-1', ts: '2026-11-08T08:30', label: 'Survey Set 1', factor: 0.35 },
    { id: 's3d-ep-2', ts: '2026-11-15T09:00', label: 'Survey Set 2', factor: 0.72 },
    { id: 's3d-ep-3', ts: '2026-11-22T08:45', label: 'Survey Set 3 (Latest)', factor: 1.0 },
  ];

  const surveys: Survey3dEpoch[] = epochsSpec.map((ep) => {
    const coordsByPointId: Record<string, Survey3dCoordValue> = {};
    for (const d of pointDefs) {
      coordsByPointId[d.pointId] = {
        easting: roundPrecision(d.e + (d.driftE * ep.factor) / 1000, 4),
        northing: roundPrecision(d.n + (d.driftN * ep.factor) / 1000, 4),
        elevation: roundPrecision(d.z + (d.driftZ * ep.factor) / 1000, 4),
      };
    }
    return {
      id: ep.id,
      timestamp: ep.ts,
      label: ep.label,
      operator: 'Total Station Survey',
      coordsByPointId,
    };
  });

  const structureLines: Survey3dStructureLine[] = [
    {
      id: 's3d-wall-north',
      name: 'North Retaining Wall',
      startE: baseE,
      startN: baseN + 28,
      endE: baseE + 34,
      endN: baseN + 28,
      color: '#7C3AED',
      flipNormal: false, // Looking E->+34, right-hand normal points South (0, -1), i.e. into excavation
      positiveLabel: 'Into Excavation (South)',
      negativeLabel: 'Behind Wall (North)',
      assignedSetNames: ['North Wall'],
    },
    {
      id: 's3d-wall-east',
      name: 'East Pile Cap Wall',
      startE: baseE + 34,
      startN: baseN + 18,
      endE: baseE + 34,
      endN: baseN - 4,
      color: '#0D9488',
      flipNormal: false, // Looking N->S, right-hand normal points West (-1, 0), i.e. into excavation
      positiveLabel: 'Into Excavation (West)',
      negativeLabel: 'Behind Wall (East)',
      assignedSetNames: ['East Pile Cap'],
    },
  ];

  return {
    ...createDefaultSurvey3dData(),
    setups,
    points,
    surveys,
    structureLines,
    baselineSurveyId: 's3d-ep-0',
  };
}

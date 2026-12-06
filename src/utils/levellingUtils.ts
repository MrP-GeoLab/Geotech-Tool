import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  LevellingBackgroundMap,
  LevellingHeatmapConfig,
  LevellingPoint,
  LevellingProjectData,
  LevellingSurveyEpoch,
  LevellingTriggerLevel,
} from '../types/extensometer';
import { roundPrecision } from './calculations';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export const DEFAULT_LEVELLING_TRIGGERS: LevellingTriggerLevel[] = [
  { id: 'trig-normal', label: 'Normal', thresholdMm: 0, color: '#10B981' },
  { id: 'trig-green', label: 'Alert', thresholdMm: 2, color: '#F59E0B' },
  { id: 'trig-amber', label: 'Action', thresholdMm: 5, color: '#F97316' },
  { id: 'trig-red', label: 'Alarm', thresholdMm: 10, color: '#EF4444' },
];

export function createDefaultLevellingHeatmap(): LevellingHeatmapConfig {
  return {
    enabled: true,
    mode: 'abs',
    smoothGradient: true,
    triggers: DEFAULT_LEVELLING_TRIGGERS.map((t) => ({ ...t })),
  };
}

export function createDefaultLevellingData(): LevellingProjectData {
  return {
    points: [],
    surveys: [],
    referenceLines: [],
    connectSetLines: true,
    heatmap: createDefaultLevellingHeatmap(),
    verticalExaggeration: 150,
    show3dSurface: true,
    showZeroPlane: true,
    showWireframe: true,
    showPointLabels: true,
  };
}

export function normalizePointKey(pointId: string): string {
  return pointId.trim().toLowerCase();
}

export function sortSurveysChronologically(
  surveys: LevellingSurveyEpoch[]
): LevellingSurveyEpoch[] {
  return [...surveys].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
}

export function getEffectiveBaselineSurvey(
  data: LevellingProjectData
): LevellingSurveyEpoch | null {
  const sorted = sortSurveysChronologically(data.surveys);
  if (sorted.length === 0) return null;
  if (data.baselineSurveyId) {
    const found = sorted.find((s) => s.id === data.baselineSurveyId);
    if (found) return found;
  }
  return sorted[0];
}

export interface PointSurveyDisplacement {
  point: LevellingPoint;
  currentLevelM: number | null;
  baselineLevelM: number | null;
  previousLevelM: number | null;
  deltaBaseMm: number | null;
  deltaPrevMm: number | null;
}

export function getPointLevelFromSurvey(
  survey: LevellingSurveyEpoch | null | undefined,
  point: LevellingPoint
): number | null {
  if (!survey) return null;
  if (point.pointId in survey.levelsByPointId) {
    return survey.levelsByPointId[point.pointId] ?? null;
  }
  const key = normalizePointKey(point.pointId);
  for (const [k, v] of Object.entries(survey.levelsByPointId)) {
    if (normalizePointKey(k) === key) return v ?? null;
  }
  return null;
}

export function computeSurveyDisplacements(
  data: LevellingProjectData,
  targetSurveyId?: string
): {
  sortedSurveys: LevellingSurveyEpoch[];
  targetSurvey: LevellingSurveyEpoch | null;
  baselineSurvey: LevellingSurveyEpoch | null;
  previousSurvey: LevellingSurveyEpoch | null;
  rows: PointSurveyDisplacement[];
} {
  const sortedSurveys = sortSurveysChronologically(data.surveys);
  const baselineSurvey = getEffectiveBaselineSurvey(data);

  const targetSurvey =
    (targetSurveyId
      ? sortedSurveys.find((s) => s.id === targetSurveyId)
      : sortedSurveys[sortedSurveys.length - 1]) ?? null;

  const targetIdx = targetSurvey
    ? sortedSurveys.findIndex((s) => s.id === targetSurvey.id)
    : -1;
  const previousSurvey = targetIdx > 0 ? sortedSurveys[targetIdx - 1] : null;

  const rows: PointSurveyDisplacement[] = data.points.map((point) => {
    const currentLevelM = getPointLevelFromSurvey(targetSurvey, point);
    const baselineLevelM =
      getPointLevelFromSurvey(baselineSurvey, point) ?? point.initialLevelM;
    const previousLevelM = getPointLevelFromSurvey(previousSurvey, point);

    const deltaBaseMm =
      currentLevelM !== null && baselineLevelM !== null
        ? roundPrecision((currentLevelM - baselineLevelM) * 1000, 2)
        : null;
    const deltaPrevMm =
      currentLevelM !== null && previousLevelM !== null
        ? roundPrecision((currentLevelM - previousLevelM) * 1000, 2)
        : null;

    return {
      point,
      currentLevelM,
      baselineLevelM,
      previousLevelM,
      deltaBaseMm,
      deltaPrevMm,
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [148, 163, 184];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function evaluateDisplacementColor(
  deltaMm: number | null,
  heatmap: LevellingHeatmapConfig
): { hex: string; rgb: [number, number, number]; triggerLabel: string } {
  if (deltaMm === null || Number.isNaN(deltaMm)) {
    return { hex: '#94A3B8', rgb: [148, 163, 184], triggerLabel: 'No data' };
  }

  const sorted = [...heatmap.triggers].sort(
    (a, b) => a.thresholdMm - b.thresholdMm
  );
  if (sorted.length === 0) {
    return { hex: '#0284C7', rgb: [2, 132, 199], triggerLabel: 'Measured' };
  }

  if (!heatmap.enabled) {
    return { hex: '#0284C7', rgb: [2, 132, 199], triggerLabel: 'Heatmap off' };
  }

  if (heatmap.mode === 'signed') {
    const maxMag = Math.max(
      1,
      sorted[sorted.length - 1]?.thresholdMm || 10
    );
    if (deltaMm < 0) {
      // Settlement -> cool cyan to deep red-amber or user triggers; use blue->cyan->green->amber->red symmetric
      const mag = Math.abs(deltaMm);
      return evaluateMagnitudeStops(mag, sorted, heatmap.smoothGradient);
    }
    const mag = Math.min(maxMag, Math.abs(deltaMm));
    // Positive heave: emerald -> sky -> indigo
    if (mag < (sorted[1]?.thresholdMm ?? 2)) {
      return { hex: sorted[0].color, rgb: hexToRgb(sorted[0].color), triggerLabel: sorted[0].label };
    }
    const t = Math.min(1, mag / maxMag);
    const r = 14 + (99 - 14) * t;
    const g = 165 + (102 - 165) * t;
    const b = 233 + (241 - 233) * t;
    return {
      hex: rgbToHex(r, g, b),
      rgb: [r, g, b],
      triggerLabel: `Heave +${deltaMm.toFixed(1)} mm`,
    };
  }

  return evaluateMagnitudeStops(Math.abs(deltaMm), sorted, heatmap.smoothGradient);
}

function evaluateMagnitudeStops(
  mag: number,
  sorted: LevellingTriggerLevel[],
  smoothGradient: boolean
): { hex: string; rgb: [number, number, number]; triggerLabel: string } {
  let matched = sorted[0];
  for (const t of sorted) {
    if (mag >= t.thresholdMm) {
      matched = t;
    }
  }

  if (!smoothGradient || sorted.length === 1) {
    return {
      hex: matched.color,
      rgb: hexToRgb(matched.color),
      triggerLabel: matched.label,
    };
  }

  if (mag <= sorted[0].thresholdMm) {
    return {
      hex: sorted[0].color,
      rgb: hexToRgb(sorted[0].color),
      triggerLabel: matched.label,
    };
  }
  const last = sorted[sorted.length - 1];
  if (mag >= last.thresholdMm) {
    return {
      hex: last.color,
      rgb: hexToRgb(last.color),
      triggerLabel: last.label,
    };
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (mag >= a.thresholdMm && mag <= b.thresholdMm) {
      const span = Math.max(1e-6, b.thresholdMm - a.thresholdMm);
      const ratio = (mag - a.thresholdMm) / span;
      const ca = hexToRgb(a.color);
      const cb = hexToRgb(b.color);
      const rgb: [number, number, number] = [
        ca[0] + (cb[0] - ca[0]) * ratio,
        ca[1] + (cb[1] - ca[1]) * ratio,
        ca[2] + (cb[2] - ca[2]) * ratio,
      ];
      return {
        hex: rgbToHex(rgb[0], rgb[1], rgb[2]),
        rgb,
        triggerLabel: matched.label,
      };
    }
  }

  return {
    hex: matched.color,
    rgb: hexToRgb(matched.color),
    triggerLabel: matched.label,
  };
}

/** Compute 2D convex hull (Monotone Chain) for clipping interpolated ground mesh cleanly */
export function computeConvexHull2D(
  pts: Array<{ x: number; y: number }>
): Array<{ x: number; y: number }> {
  if (pts.length <= 2) return pts;
  const sorted = [...pts].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (
    o: { x: number; y: number },
    a: { x: number; y: number },
    b: { x: number; y: number }
  ) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Array<{ x: number; y: number }> = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Array<{ x: number; y: number }> = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

export function distanceToSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function isPointInsideExpandedHull(
  px: number,
  py: number,
  hull: Array<{ x: number; y: number }>,
  marginMeters: number
): boolean {
  if (hull.length < 3) return false;
  let inside = false;
  for (let i = 0, j = hull.length - 1; i < hull.length; j = i++) {
    const xi = hull[i].x;
    const yi = hull[i].y;
    const xj = hull[j].x;
    const yj = hull[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  if (inside) return true;
  if (marginMeters <= 0) return false;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    if (distanceToSegment2D(px, py, a.x, a.y, b.x, b.y) <= marginMeters) {
      return true;
    }
  }
  return false;
}

/** Inverse Distance Weighting (IDW) interpolation at (easting, northing) returning mm */
export function interpolateIdwDeltaMm(
  easting: number,
  northing: number,
  samples: Array<{ easting: number; northing: number; deltaMm: number }>,
  power = 2.2
): number {
  let num = 0;
  let den = 0;
  for (const s of samples) {
    const dist = Math.hypot(easting - s.easting, northing - s.northing);
    if (dist < 1e-4) return s.deltaMm;
    const w = 1 / Math.pow(dist, power);
    num += w * s.deltaMm;
    den += w;
  }
  return den > 0 ? num / den : 0;
}

export interface ParsedWorldFile {
  pixelWidthM: number;
  pixelHeightM: number;
  topLeftEasting: number;
  topLeftNorthing: number;
}

/** Parse ESRI World File (.pgw / .jgw / .wld) 6-line affine parameters */
export function parseWorldFileText(text: string): ParsedWorldFile | null {
  const nums = text
    .trim()
    .split(/\r?\n/)
    .map((line) => Number(line.trim()))
    .filter((n) => !Number.isNaN(n));
  if (nums.length < 6) return null;
  return {
    pixelWidthM: nums[0],
    pixelHeightM: nums[3],
    topLeftEasting: nums[4],
    topLeftNorthing: nums[5],
  };
}

export async function processBackgroundMapFile(
  file: File,
  fallbackBounds: {
    minEasting: number;
    maxEasting: number;
    minNorthing: number;
    maxNorthing: number;
  },
  worldFile?: File | null
): Promise<LevellingBackgroundMap> {
  let sourceCanvas: HTMLCanvasElement;
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.pdf')) {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const page = await pdf.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const targetMax = 2400;
    const scale = Math.min(
      3,
      Math.max(1, targetMax / Math.max(baseViewport.width, baseViewport.height))
    );
    const viewport = page.getViewport({ scale });
    sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = Math.round(viewport.width);
    sourceCanvas.height = Math.round(viewport.height);
    const ctx = sourceCanvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create canvas for PDF drawing.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sourceCanvas.width, sourceCanvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas: sourceCanvas }).promise;
    } else {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode drawing image.'));
        el.src = url;
      });
      const maxDim = 2560;
      const ratio = Math.min(
        1,
        maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1)
      );
      sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
      sourceCanvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
      const ctx = sourceCanvas.getContext('2d');
      if (!ctx) throw new Error('Unable to create canvas for image.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sourceCanvas.width, sourceCanvas.height);
      ctx.drawImage(img, 0, 0, sourceCanvas.width, sourceCanvas.height);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const preferPng = lower.endsWith('.png') || lower.endsWith('.svg') || lower.endsWith('.pdf');
  let dataUrl = preferPng
    ? sourceCanvas.toDataURL('image/png')
    : sourceCanvas.toDataURL('image/jpeg', 0.92);
  if (dataUrl.length > 1_450_000) {
    dataUrl = sourceCanvas.toDataURL('image/jpeg', 0.9);
  }
  if (dataUrl.length > 1_450_000) {
    dataUrl = sourceCanvas.toDataURL('image/jpeg', 0.82);
  }
  const sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);

  let bounds = { ...fallbackBounds };
  let georeferenced = false;

  if (worldFile) {
    const wfText = await worldFile.text();
    const wf = parseWorldFileText(wfText);
    if (wf) {
      const origW = sourceCanvas.width;
      const origH = sourceCanvas.height;
      let naturalW = origW;
      let naturalH = origH;
      if (!lower.endsWith('.pdf')) {
        const tmpUrl = URL.createObjectURL(file);
        try {
          const im = await new Promise<HTMLImageElement>((res, rej) => {
            const i = new Image();
            i.onload = () => res(i);
            i.onerror = rej;
            i.src = tmpUrl;
          });
          naturalW = im.naturalWidth || origW;
          naturalH = im.naturalHeight || origH;
        } catch {
          // ignore
        } finally {
          URL.revokeObjectURL(tmpUrl);
        }
      }
      const x0 = wf.topLeftEasting;
      const x1 = wf.topLeftEasting + wf.pixelWidthM * naturalW;
      const y0 = wf.topLeftNorthing;
      const y1 = wf.topLeftNorthing + wf.pixelHeightM * naturalH;
      bounds = {
        minEasting: Math.min(x0, x1),
        maxEasting: Math.max(x0, x1),
        minNorthing: Math.min(y0, y1),
        maxNorthing: Math.max(y0, y1),
      };
      georeferenced = true;
    }
  }

  const cleanBaseName = file.name.replace(/\.[^/.]+$/, '').trim() || file.name;

  return {
    id: `bg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanBaseName,
    dataUrl,
    fileName: file.name,
    widthPx: sourceCanvas.width,
    heightPx: sourceCanvas.height,
    sizeKb,
    ...bounds,
    opacity: 1,
    contrastBoost: false,
    georeferenced,
  };
}

function parseExcelNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export interface ParsedCoordinatesResult {
  points: LevellingPoint[];
  warnings: string[];
}

export async function parseLevellingCoordinatesExcel(
  file: File
): Promise<ParsedCoordinatesResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
  });
  if (rows.length < 2) {
    throw new Error('Spreadsheet must include a header row and at least one point row.');
  }

  let headerRowIdx = 0;
  for (let r = 0; r < Math.min(10, rows.length); r++) {
    const norms = rows[r].map(normalizeHeader);
    if (
      norms.some((h) => h.includes('point') || h === 'id' || h === 'ref' || h === 'name') &&
      norms.some((h) => h.includes('east') || h === 'e' || h === 'x')
    ) {
      headerRowIdx = r;
      break;
    }
  }

  const headers = rows[headerRowIdx].map(normalizeHeader);
  const findCol = (preds: Array<(h: string) => boolean>) =>
    headers.findIndex((h) => preds.some((fn) => fn(h)));

  const idIdx = findCol([
    (h) => h === 'pointid' || h === 'ptid' || h === 'id' || h === 'point' || h === 'name' || h === 'ref',
    (h) => h.includes('pointid') || h.includes('pointname'),
  ]);
  const setIdx = findCol([
    (h) => h === 'set' || h === 'setname' || h === 'group' || h === 'zone' || h === 'area',
  ]);
  const eIdx = findCol([
    (h) => h === 'easting' || h === 'east' || h === 'e' || h === 'x' || h === 'eastingm',
    (h) => h.includes('easting'),
  ]);
  const nIdx = findCol([
    (h) => h === 'northing' || h === 'north' || h === 'n' || h === 'y' || h === 'northingm',
    (h) => h.includes('northing'),
  ]);
  const zIdx = findCol([
    (h) =>
      h === 'initiallevel' ||
      h === 'initiallevelm' ||
      h === 'level' ||
      h === 'rl' ||
      h === 'elevation' ||
      h === 'z' ||
      h === 'baseline' ||
      h === 'height',
    (h) => h.includes('level') || h.includes('elev'),
  ]);

  if (idIdx === -1 || eIdx === -1 || nIdx === -1) {
    throw new Error(
      'Could not find required columns: Point ID, Easting (X), and Northing (Y).'
    );
  }

  const points: LevellingPoint[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    const pointId = String(row[idIdx] ?? '').trim();
    if (!pointId) continue;
    const easting = parseExcelNumber(row[eIdx]);
    const northing = parseExcelNumber(row[nIdx]);
    if (easting === null || northing === null) {
      warnings.push(`Row ${r + 1} (${pointId}): skipped due to missing Easting/Northing.`);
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
        : 'Default Set';
    const initialLevelM = zIdx !== -1 ? parseExcelNumber(row[zIdx]) : null;

    points.push({
      id: `lpt-${Date.now()}-${r}-${Math.random().toString(36).slice(2, 6)}`,
      pointId,
      setName,
      easting: roundPrecision(easting, 4),
      northing: roundPrecision(northing, 4),
      initialLevelM: initialLevelM !== null ? roundPrecision(initialLevelM, 5) : null,
    });
  }

  if (points.length === 0) {
    throw new Error('No valid coordinate rows were found in the file.');
  }

  return { points, warnings };
}

export interface ParsedLevelEpochCandidate {
  suggestedLabel: string;
  suggestedTimestamp: string;
  levelsByPointId: Record<string, number>;
}

export interface ParsedLevelsUploadResult {
  epochs: ParsedLevelEpochCandidate[];
  rawPointIds: string[];
}

function parseExcelDateCell(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 16);
  }
  if (typeof raw === 'number' && raw > 25000 && raw < 80000) {
    // Excel serial date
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

export async function parseLevellingLevelsExcel(
  file: File
): Promise<ParsedLevelsUploadResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
  });
  if (rows.length < 2) {
    throw new Error('Levels spreadsheet must have a header row and measurement rows.');
  }

  let headerRowIdx = 0;
  for (let r = 0; r < Math.min(8, rows.length); r++) {
    const norms = rows[r].map(normalizeHeader);
    if (
      norms.some((h) => h.includes('point') || h === 'id' || h === 'ref' || h === 'name')
    ) {
      headerRowIdx = r;
      break;
    }
  }

  const rawHeaders = rows[headerRowIdx];
  const norms = rawHeaders.map(normalizeHeader);

  const idIdx = norms.findIndex(
    (h) =>
      h === 'pointid' ||
      h === 'ptid' ||
      h === 'id' ||
      h === 'point' ||
      h === 'name' ||
      h === 'ref' ||
      h.includes('pointid')
  );
  if (idIdx === -1) {
    throw new Error('Could not find a "Point ID" column in the levels spreadsheet.');
  }

  const dateIdx = norms.findIndex(
    (h) => h === 'date' || h === 'datetime' || h === 'timestamp' || h === 'surveydate'
  );
  const levelIdx = norms.findIndex(
    (h) =>
      h === 'level' ||
      h === 'levelm' ||
      h === 'height' ||
      h === 'heightm' ||
      h === 'rl' ||
      h === 'elevation' ||
      h === 'z' ||
      h.includes('level') ||
      h.includes('height') ||
      h.includes('elev')
  );

  const nowIso = new Date().toISOString().slice(0, 16);
  const rawPointIdSet = new Set<string>();

  // Long format with explicit Date column + Level column
  if (dateIdx !== -1 && levelIdx !== -1) {
    const byDate = new Map<string, Record<string, number>>();
    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      const pt = String(row[idIdx] ?? '').trim();
      const val = parseExcelNumber(row[levelIdx]);
      if (!pt || val === null) continue;
      rawPointIdSet.add(pt);
      const ts = parseExcelDateCell(row[dateIdx]) ?? nowIso;
      if (!byDate.has(ts)) byDate.set(ts, {});
      byDate.get(ts)![pt] = roundPrecision(val, 5);
    }
    const epochs: ParsedLevelEpochCandidate[] = Array.from(byDate.entries()).map(
      ([ts, map]) => ({
        suggestedLabel: ts.slice(0, 10),
        suggestedTimestamp: ts,
        levelsByPointId: map,
      })
    );
    if (epochs.length === 0) {
      throw new Error('No valid Point ID + Level values were found.');
    }
    return { epochs, rawPointIds: Array.from(rawPointIdSet) };
  }

  // Single level column (Point ID + Level)
  if (levelIdx !== -1) {
    const levelsByPointId: Record<string, number> = {};
    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      const pt = String(row[idIdx] ?? '').trim();
      const val = parseExcelNumber(row[levelIdx]);
      if (!pt || val === null) continue;
      rawPointIdSet.add(pt);
      levelsByPointId[pt] = roundPrecision(val, 5);
    }
    if (Object.keys(levelsByPointId).length === 0) {
      throw new Error('No valid Point ID + Level values were found.');
    }
    const baseName = file.name.replace(/\.[^.]+$/, '');
    return {
      epochs: [
        {
          suggestedLabel: baseName || 'Survey Upload',
          suggestedTimestamp: nowIso,
          levelsByPointId,
        },
      ],
      rawPointIds: Array.from(rawPointIdSet),
    };
  }

  // Wide multi-date format: Point ID | 2026-11-01 | 2026-11-08 | ...
  const valueCols: Array<{ idx: number; label: string; ts: string }> = [];
  for (let c = 0; c < rawHeaders.length; c++) {
    if (c === idIdx) continue;
    const norm = norms[c];
    if (
      norm === 'set' ||
      norm === 'setname' ||
      norm === 'easting' ||
      norm === 'northing' ||
      norm === 'notes'
    ) {
      continue;
    }
    const parsedTs = parseExcelDateCell(rawHeaders[c]);
    const label = String(rawHeaders[c] ?? '').trim() || `Survey ${valueCols.length + 1}`;
    // Check if column actually holds numbers
    let hasNum = false;
    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      if (parseExcelNumber(rows[r][c]) !== null) {
        hasNum = true;
        break;
      }
    }
    if (hasNum) {
      valueCols.push({
        idx: c,
        label,
        ts: parsedTs ?? nowIso,
      });
    }
  }

  if (valueCols.length === 0) {
    throw new Error(
      'Could not find a Level / Height column or survey date columns.'
    );
  }

  const epochs: ParsedLevelEpochCandidate[] = valueCols.map((col, idx) => {
    const map: Record<string, number> = {};
    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const pt = String(rows[r][idIdx] ?? '').trim();
      const val = parseExcelNumber(rows[r][col.idx]);
      if (!pt || val === null) continue;
      rawPointIdSet.add(pt);
      map[pt] = roundPrecision(val, 5);
    }
    const offsetDate = new Date(Date.now() + idx * 86400 * 1000)
      .toISOString()
      .slice(0, 16);
    return {
      suggestedLabel: col.label,
      suggestedTimestamp: col.ts || offsetDate,
      levelsByPointId: map,
    };
  });

  return { epochs, rawPointIds: Array.from(rawPointIdSet) };
}

/** Generate a realistic 4x4 grid + 2 retaining wall reference points across 4 survey epochs */
export function createSampleLevellingData(): LevellingProjectData {
  const baseE = 532400;
  const baseN = 181900;
  const points: LevellingPoint[] = [];

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const num = row * 4 + col + 1;
      points.push({
        id: `sample-lp-${num}`,
        pointId: `LP-${String(num).padStart(2, '0')}`,
        setName: row < 2 ? 'Ground Grid North' : 'Ground Grid South',
        easting: baseE + col * 10,
        northing: baseN + row * 10,
        initialLevelM: roundPrecision(24.5 + row * 0.04 - col * 0.02, 4),
      });
    }
  }
  points.push(
    {
      id: 'sample-lp-w1',
      pointId: 'WALL-01',
      setName: 'Retaining Wall',
      easting: baseE - 4,
      northing: baseN + 12,
      initialLevelM: 25.12,
    },
    {
      id: 'sample-lp-w2',
      pointId: 'WALL-02',
      setName: 'Retaining Wall',
      easting: baseE - 4,
      northing: baseN + 22,
      initialLevelM: 25.145,
    }
  );

  // Settlement bowl centered near (baseE + 17, baseN + 14)
  const cx = baseE + 17;
  const cy = baseN + 14;
  const epochSpecs = [
    { id: 'ep-base', ts: '2026-11-01T08:30', label: 'Baseline Survey', factor: 0 },
    { id: 'ep-wk1', ts: '2026-11-08T09:00', label: 'Week 1 (Excavation Stage 1)', factor: 0.35 },
    { id: 'ep-wk2', ts: '2026-11-15T09:15', label: 'Week 2 (Tunnelling Pass)', factor: 0.78 },
    { id: 'ep-wk3', ts: '2026-11-22T08:45', label: 'Week 3 (Current)', factor: 1.0 },
  ];

  const surveys: LevellingSurveyEpoch[] = epochSpecs.map((ep) => {
    const levelsByPointId: Record<string, number> = {};
    for (const pt of points) {
      const base = pt.initialLevelM ?? 24.5;
      const dist = Math.hypot(pt.easting - cx, pt.northing - cy);
      // Max settlement ~ -12.5 mm near center, slight heave/stability at outer corners
      const maxSettlementM = -0.0128 * Math.exp(-(dist * dist) / (2 * 11 * 11));
      const wallDriftM =
        pt.setName === 'Retaining Wall' ? -0.0024 : 0;
      const deltaM = (maxSettlementM + wallDriftM) * ep.factor;
      levelsByPointId[pt.pointId] = roundPrecision(base + deltaM, 5);
    }
    return {
      id: ep.id,
      timestamp: ep.ts,
      label: ep.label,
      operator: 'Field Survey',
      levelsByPointId,
    };
  });

  return {
    ...createDefaultLevellingData(),
    points,
    surveys,
    referenceLines: [
      {
        id: 'sample-line-wall',
        label: 'Sheet Pile Retaining Wall',
        startE: baseE - 4,
        startN: baseN - 2,
        endE: baseE - 4,
        endN: baseN + 32,
        color: '#0F172A',
      },
      {
        id: 'sample-line-tunnel',
        label: 'Tunnel Axis (CL)',
        startE: baseE - 8,
        startN: baseN + 14,
        endE: baseE + 36,
        endN: baseN + 14,
        color: '#0284C7',
      },
    ],
    connectSetLines: true,
    baselineSurveyId: 'ep-base',
    verticalExaggeration: 200,
  };
}

export function normalizeBackgroundMapEntry(
  map: LevellingBackgroundMap,
  fallbackIndex = 0
): LevellingBackgroundMap {
  return {
    ...map,
    id: map.id || `bg-legacy-${fallbackIndex}`,
    name:
      map.name?.trim() ||
      map.fileName.replace(/\.[^/.]+$/, '').trim() ||
      `Map ${fallbackIndex + 1}`,
  };
}

export function getLevellingBackgroundMaps(data: LevellingProjectData): {
  maps: LevellingBackgroundMap[];
  activeMap: LevellingBackgroundMap | undefined;
} {
  const rawList =
    Array.isArray(data.backgroundMaps) && data.backgroundMaps.length > 0
      ? data.backgroundMaps
      : data.backgroundMap
      ? [data.backgroundMap]
      : [];

  const maps = rawList.map((m, idx) => normalizeBackgroundMapEntry(m, idx));
  if (maps.length === 0 || data.activeBackgroundMapId === null) {
    return { maps, activeMap: undefined };
  }
  const activeMap =
    (data.activeBackgroundMapId
      ? maps.find((m) => m.id === data.activeBackgroundMapId)
      : undefined) ?? maps[0];

  return { maps, activeMap };
}

export function withUpdatedBackgroundMaps(
  data: LevellingProjectData,
  nextMaps: LevellingBackgroundMap[],
  nextActiveId: string | null | undefined
): LevellingProjectData {
  const normalized = nextMaps.map((m, idx) => normalizeBackgroundMapEntry(m, idx));
  if (normalized.length === 0) {
    return {
      ...data,
      backgroundMaps: [],
      activeBackgroundMapId: null,
      backgroundMap: undefined,
    };
  }
  const resolvedActive =
    nextActiveId === null
      ? undefined
      : normalized.find((m) => m.id === nextActiveId) ?? normalized[0];
  return {
    ...data,
    backgroundMaps: normalized,
    activeBackgroundMapId: nextActiveId === null ? null : resolvedActive?.id ?? null,
    backgroundMap: resolvedActive,
  };
}

export function mapNormPixelToSiteCoord(
  map: LevellingBackgroundMap,
  normX: number,
  normY: number
): { easting: number; northing: number } {
  const cx = map.centerEasting ?? (map.minEasting + map.maxEasting) / 2;
  const cy = map.centerNorthing ?? (map.minNorthing + map.maxNorthing) / 2;
  const wM = map.worldWidthM ?? Math.abs(map.maxEasting - map.minEasting);
  const hM = map.worldHeightM ?? Math.abs(map.maxNorthing - map.minNorthing);
  const rad = ((map.rotationDeg ?? 0) * Math.PI) / 180;
  const lx = (normX - 0.5) * wM;
  const ly = (0.5 - normY) * hM;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    easting: cx + lx * cos - ly * sin,
    northing: cy + lx * sin + ly * cos,
  };
}

export function siteCoordToMapNormPixel(
  map: LevellingBackgroundMap,
  easting: number,
  northing: number
): { normX: number; normY: number } | null {
  const wM = map.worldWidthM ?? Math.abs(map.maxEasting - map.minEasting);
  const hM = map.worldHeightM ?? Math.abs(map.maxNorthing - map.minNorthing);
  if (wM <= 1e-6 || hM <= 1e-6) return null;
  const cx = map.centerEasting ?? (map.minEasting + map.maxEasting) / 2;
  const cy = map.centerNorthing ?? (map.minNorthing + map.maxNorthing) / 2;
  const rad = -(((map.rotationDeg ?? 0) * Math.PI) / 180);
  const dx = easting - cx;
  const dy = northing - cy;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return {
    normX: lx / wM + 0.5,
    normY: 0.5 - ly / hM,
  };
}

export interface TwoPointAlignmentResult {
  patch: Partial<LevellingBackgroundMap>;
  scaleMPerPx: number;
  rotationDeg: number;
  worldWidthM: number;
  worldHeightM: number;
}

export function computeTwoPointMapAlignment(
  map: Pick<LevellingBackgroundMap, 'widthPx' | 'heightPx'>,
  p1Norm: { x: number; y: number },
  p1Site: { easting: number; northing: number },
  p2Norm: { x: number; y: number },
  p2Site: { easting: number; northing: number }
): TwoPointAlignmentResult | null {
  const wPx = Math.max(1, map.widthPx);
  const hPx = Math.max(1, map.heightPx);

  const px1 = p1Norm.x * wPx;
  const py1 = p1Norm.y * hPx;
  const px2 = p2Norm.x * wPx;
  const py2 = p2Norm.y * hPx;

  const dxPx = px2 - px1;
  const dyPx = -(py2 - py1); // image Up = +Northing
  const distPx = Math.hypot(dxPx, dyPx);

  const dE = p2Site.easting - p1Site.easting;
  const dN = p2Site.northing - p1Site.northing;
  const distM = Math.hypot(dE, dN);

  if (distPx < 4 || distM < 0.05) {
    return null;
  }

  const scaleMPerPx = distM / distPx;
  const worldWidthM = roundPrecision(wPx * scaleMPerPx, 3);
  const worldHeightM = roundPrecision(hPx * scaleMPerPx, 3);
  const rad = Math.atan2(dN, dE) - Math.atan2(dyPx, dxPx);
  let rotationDeg = (rad * 180) / Math.PI;
  while (rotationDeg > 180) rotationDeg -= 360;
  while (rotationDeg < -180) rotationDeg += 360;

  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const local1E = (px1 - wPx / 2) * scaleMPerPx;
  const local1N = (hPx / 2 - py1) * scaleMPerPx;
  const off1E = local1E * cos - local1N * sin;
  const off1N = local1E * sin + local1N * cos;

  const centerEasting = roundPrecision(p1Site.easting - off1E, 3);
  const centerNorthing = roundPrecision(p1Site.northing - off1N, 3);

  const halfW = worldWidthM / 2;
  const halfH = worldHeightM / 2;
  const corners = [
    [-halfW, -halfH],
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH],
  ];
  let minE = Infinity;
  let maxE = -Infinity;
  let minN = Infinity;
  let maxN = -Infinity;
  for (const [cx, cy] of corners) {
    const e = centerEasting + cx * cos - cy * sin;
    const n = centerNorthing + cx * sin + cy * cos;
    if (e < minE) minE = e;
    if (e > maxE) maxE = e;
    if (n < minN) minN = n;
    if (n > maxN) maxN = n;
  }

  return {
    scaleMPerPx,
    rotationDeg: roundPrecision(rotationDeg, 2),
    worldWidthM,
    worldHeightM,
    patch: {
      centerEasting,
      centerNorthing,
      worldWidthM,
      worldHeightM,
      rotationDeg: roundPrecision(rotationDeg, 2),
      minEasting: roundPrecision(minE, 3),
      maxEasting: roundPrecision(maxE, 3),
      minNorthing: roundPrecision(minN, 3),
      maxNorthing: roundPrecision(maxN, 3),
      georeferenced: true,
    },
  };
}


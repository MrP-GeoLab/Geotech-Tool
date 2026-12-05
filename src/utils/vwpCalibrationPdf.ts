import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { kpaFactorToMh2o, parseScientificNumber } from './calculations';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedVwpCalibrationPdf {
  ok: boolean;
  fileName: string;
  serialNumber: string | null;
  model: string | null;
  linearFactorKpa: number | null;
  linearFactorMh2o: number | null;
  mh2oDerivedFromKpa: boolean;
  calibrationZeroDigits: number | null;
  calibrationTempC: number | null;
  rawTextPreview: string;
  warning?: string;
  error?: string;
}

interface TextChunk {
  str: string;
  x: number;
  y: number;
  w: number;
}

interface ExtractedPdfContent {
  lines: string[];
  rows: TextChunk[][];
}

async function extractLinesFromPdfBytes(
  bytes: Uint8Array
): Promise<ExtractedPdfContent> {
  let pdfDoc: pdfjsLib.PDFDocumentProxy;
  try {
    pdfDoc = await pdfjsLib.getDocument({ data: bytes }).promise;
  } catch {
    // Fallback for restricted WebViews where Web Worker URL loading is blocked
    pdfDoc = await pdfjsLib.getDocument({
      data: bytes.slice(),
      useWorkerFetch: false,
    }).promise;
  }

  const allLines: string[] = [];
  const allRows: TextChunk[][] = [];
  const maxPages = Math.min(pdfDoc.numPages, 4);

  for (let p = 1; p <= maxPages; p++) {
    const page = await pdfDoc.getPage(p);
    const textContent = await page.getTextContent();
    const chunks: TextChunk[] = [];

    for (const item of textContent.items) {
      if ('str' in item && typeof item.str === 'string' && item.str.trim()) {
        const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
        const width = 'width' in item && typeof item.width === 'number' ? item.width : 0;
        chunks.push({
          str: item.str,
          x: Number(transform[4] ?? 0),
          y: Number(transform[5] ?? 0),
          w: width,
        });
      }
    }

    // Group chunks into visual lines by Y-coordinate tolerance
    chunks.sort((a, b) => {
      if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
      return a.x - b.x;
    });

    const rows: TextChunk[][] = [];
    for (const chunk of chunks) {
      const lastRow = rows[rows.length - 1];
      if (!lastRow || Math.abs(lastRow[0].y - chunk.y) > 3.5) {
        rows.push([chunk]);
      } else {
        lastRow.push(chunk);
      }
    }

    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      const line = row
        .map((c) => c.str.trim())
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (line) {
        allLines.push(line);
        allRows.push(row);
      }
    }
  }

  return { lines: allLines, rows: allRows };
}

const SCI_NUM_PATTERN =
  '[+-]?\\d+(?:[.,]\\d+)?(?:\\s*(?:[eE]|[xX×*]\\s*10\\^?)\\s*[+-]?\\d+)?';

function extractNumberWithRegexList(
  lines: string[],
  fullText: string,
  patterns: RegExp[]
): number | null {
  for (const rx of patterns) {
    for (const line of lines) {
      const m = line.match(rx);
      if (m && m[1]) {
        const parsed = parseScientificNumber(m[1]);
        if (parsed !== null) return parsed;
      }
    }
    const fm = fullText.match(rx);
    if (fm && fm[1]) {
      const parsed = parseScientificNumber(fm[1]);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

/**
 * Extracts the Avg. digits value from the 0 PSI / 0 kPa row in a calibration table.
 * Handles multi-column tables (e.g. PSI | kPa | Run 1 | Run 2 | Avg. | Linear Error)
 * using header X-coordinate alignment as well as text-row pattern fallbacks.
 */
function extractZeroPressureAvgDigits(
  rows: TextChunk[][],
  lines: string[]
): number | null {
  const isZeroToken = (token: string): boolean => {
    const cleaned = token.replace(/[,]/g, '').trim();
    return /^0+(?:\.0+)?$/.test(cleaned);
  };

  // Strategy 1: Find header row with "Avg" / "Average" (and pressure/reading context)
  // and match the numeric cell aligned under the Avg column in the 0 PSI / 0 kPa row.
  for (let i = 0; i < rows.length; i++) {
    const rowText = lines[i] || '';
    const hasAvgWord = /\b(avg\.?|average|mean)\b/i.test(rowText);
    const hasCalTableContext =
      /\b(psi|kpa|pressure|run|reading|digits|trial|cycle|step)\b/i.test(rowText) ||
      (i > 0 && /\b(psi|kpa|pressure|applied|reading|digits)\b/i.test(lines[i - 1] || '')) ||
      (i + 1 < rows.length &&
        /\b(psi|kpa|pressure|run|reading|digits)\b/i.test(lines[i + 1] || ''));

    if (!hasAvgWord || !hasCalTableContext) continue;

    // Locate the chunk containing "Avg" / "Average"
    const avgChunk = rows[i].find((c) => /\b(avg\.?|average|mean)\b/i.test(c.str));
    if (!avgChunk) continue;
    const avgCenterX = avgChunk.x + avgChunk.w / 2;

    // Inspect the next few rows for a 0 PSI / 0 kPa row
    for (let j = i + 1; j < Math.min(i + 12, rows.length); j++) {
      const dataRow = rows[j];
      const numericChunks = dataRow
        .map((c) => {
          const val = parseScientificNumber(c.str);
          return val !== null ? { chunk: c, val, cx: c.x + c.w / 2 } : null;
        })
        .filter((x): x is { chunk: TextChunk; val: number; cx: number } => x !== null);

      if (numericChunks.length < 2) continue;

      // Check if one of the leftmost columns is 0 (0 PSI and/or 0 kPa)
      const firstIsZero = Math.abs(numericChunks[0].val) < 1e-9;
      if (!firstIsZero) continue;

      // Prefer a non-zero digits reading aligned closest to avgCenterX (within reasonable X tolerance)
      const candidates = numericChunks.filter((nc) => Math.abs(nc.val) > 50);
      if (candidates.length === 0) continue;

      let best = candidates[0];
      let bestDist = Math.abs(best.cx - avgCenterX);
      for (const c of candidates.slice(1)) {
        const d = Math.abs(c.cx - avgCenterX);
        if (d < bestDist) {
          best = c;
          bestDist = d;
        }
      }
      if (bestDist <= 90) {
        return best.val;
      }
    }
  }

  // Strategy 2: Text-line scan for lines starting with 0 (or 0.0 / 0.00), e.g.:
  // "0.00  0.00  8912.3  8912.5  8912.4  0.02" or "0  8912.3  8912.5  8912.4"
  for (const line of lines) {
    const tokens = line.split(/\s+/).filter(Boolean);
    if (tokens.length < 3) continue;
    if (!isZeroToken(tokens[0])) continue;

    // Gather numeric tokens after the leading zero column(s)
    let idx = 1;
    if (idx < tokens.length && isZeroToken(tokens[idx])) {
      idx++; // second zero column (e.g. 0 PSI and 0 kPa)
    }

    const nums: number[] = [];
    for (; idx < tokens.length; idx++) {
      const n = parseScientificNumber(tokens[idx]);
      if (n !== null) {
        nums.push(n);
      }
    }

    // Typical VWP digits readings are in the hundreds to tens-of-thousands (e.g. 500..20000)
    const digitCandidates = nums.filter((n) => n >= 400 && n <= 25000);
    if (digitCandidates.length >= 3) {
      // Often: [Run1, Run2, Avg] — check if 3rd matches average of first two
      const avgOfTwo = (digitCandidates[0] + digitCandidates[1]) / 2;
      if (Math.abs(avgOfTwo - digitCandidates[2]) <= 15) {
        return digitCandidates[2];
      }
      return digitCandidates[digitCandidates.length - 1];
    }
    if (digitCandidates.length === 2) {
      return digitCandidates[1];
    }
  }

  return null;
}

export async function parseVwpCalibrationPdfFile(
  file: File
): Promise<ParsedVwpCalibrationPdf> {
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const { lines, rows } = await extractLinesFromPdfBytes(bytes);
    const fullText = lines.join('\n');

    if (!fullText.trim()) {
      return {
        ok: false,
        fileName: file.name,
        serialNumber: null,
        model: null,
        linearFactorKpa: null,
        linearFactorMh2o: null,
        mh2oDerivedFromKpa: false,
        calibrationZeroDigits: null,
        calibrationTempC: null,
        rawTextPreview: '',
        warning:
          'No selectable text found in PDF (it may be a scanned image). Please enter values manually.',
      };
    }

    // 1. Serial Number extraction
    let serialNumber: string | null = null;
    const snPatterns: RegExp[] = [
      /(?:Gauge|Gage|Transducer|Sensor|Piezometer)?\s*Serial\s*(?:No\.?|Number|Num|#)?\s*[:=\-#]?\s*([A-Z0-9][A-Z0-9\-/]{2,20})/i,
      /\bS\s*\/\s*N\s*[:=\-#]?\s*([A-Z0-9][A-Z0-9\-/]{2,20})/i,
      /\bSerial\s*[:=]\s*([A-Z0-9][A-Z0-9\-/]{2,20})/i,
    ];
    for (const rx of snPatterns) {
      for (const line of lines) {
        const m = line.match(rx);
        if (m && m[1] && !/^(no|number|date|sheet|page|calib)/i.test(m[1])) {
          serialNumber = m[1].trim();
          break;
        }
      }
      if (serialNumber) break;
    }

    // 2. Model extraction
    let model: string | null = null;
    const modelPatterns: RegExp[] = [
      /(?:Model|Type|Instrument)\s*(?:No\.?|Number)?\s*[:=\-]?\s*([A-Z0-9][A-Z0-9\-/ ]{1,24})/i,
      /\b(4500[A-Z]{0,3}|VW2100[A-Z0-9-]*|VWP[- ]?\d+|PWS[- ]?\d+|EP[- ]?\d+)\b/i,
    ];
    for (const rx of modelPatterns) {
      for (const line of lines) {
        const m = line.match(rx);
        if (m && m[1]) {
          model = m[1].trim().split(/\s{2,}|\s+(?:Serial|S\/N|Date|Range)/i)[0].trim();
          if (model.length >= 2) break;
          model = null;
        }
      }
      if (model) break;
    }

    // 3. Linear Factor (K) in kPa/digit
    const linearFactorKpa = extractNumberWithRegexList(lines, fullText, [
      new RegExp(
        `Linear\\s*(?:Gage|Gauge|Calibration)?\\s*Factor[^\\n]*?(${SCI_NUM_PATTERN})\\s*kPa\\s*\\/\\s*(?:digit|dig|dg)`,
        'i'
      ),
      new RegExp(
        `(${SCI_NUM_PATTERN})\\s*kPa\\s*\\/?\\s*(?:per\\s*)?(?:digit|dig|dg)`,
        'i'
      ),
      new RegExp(
        `(?:Linear\\s*(?:Gage|Gauge)?\\s*Factor|Gage\\s*Factor|Calibration\\s*Factor|K\\s*(?:Factor|\\(kPa))[^\\d+-]{0,28}(${SCI_NUM_PATTERN})`,
        'i'
      ),
    ]);

    // 4. Linear Factor in mH2O/digit (direct from PDF or derived from kPa * 0.101972)
    let linearFactorMh2o = extractNumberWithRegexList(lines, fullText, [
      new RegExp(
        `(${SCI_NUM_PATTERN})\\s*m\\s*H2[O0]\\s*\\/?\\s*(?:per\\s*)?(?:digit|dig|dg)`,
        'i'
      ),
      new RegExp(
        `(?:m\\s*H2[O0]|mH2[O0]|m\\s*head)\\s*\\/\\s*(?:digit|dig|dg)[^\\d+-]{0,20}(${SCI_NUM_PATTERN})`,
        'i'
      ),
    ]);

    let mh2oDerivedFromKpa = false;
    if (linearFactorMh2o === null && linearFactorKpa !== null) {
      linearFactorMh2o = kpaFactorToMh2o(linearFactorKpa);
      mh2oDerivedFromKpa = linearFactorMh2o !== null;
    }

    // 5. Calibration Zero Reading from 0 PSI / 0 kPa Avg. column (or Zero Reading label) & Temp
    const calibrationZeroDigits =
      extractZeroPressureAvgDigits(rows, lines) ??
      extractNumberWithRegexList(lines, fullText, [
        new RegExp(
          `(?:Zero\\s*Reading|Initial\\s*Reading|Atm\\.?\\s*Zero|Baro\\.?\\s*Zero)[^\\d+-]{0,25}(${SCI_NUM_PATTERN})`,
          'i'
        ),
      ]);

    const calibrationTempC = extractNumberWithRegexList(lines, fullText, [
      new RegExp(
        `(?:Calibration\\s*)?Temp(?:erature)?[^\\d+-]{0,20}(${SCI_NUM_PATTERN})\\s*°?\\s*C\\b`,
        'i'
      ),
    ]);

    const foundAny =
      serialNumber !== null ||
      linearFactorKpa !== null ||
      linearFactorMh2o !== null ||
      calibrationZeroDigits !== null;

    return {
      ok: foundAny,
      fileName: file.name,
      serialNumber,
      model,
      linearFactorKpa,
      linearFactorMh2o,
      mh2oDerivedFromKpa,
      calibrationZeroDigits,
      calibrationTempC,
      rawTextPreview: fullText.slice(0, 1200),
      warning: foundAny
        ? undefined
        : 'PDF text extracted, but standard calibration labels were not matched automatically. Inspect preview below and enter fields manually.',
    };
  } catch (err) {
    return {
      ok: false,
      fileName: file.name,
      serialNumber: null,
      model: null,
      linearFactorKpa: null,
      linearFactorMh2o: null,
      mh2oDerivedFromKpa: false,
      calibrationZeroDigits: null,
      calibrationTempC: null,
      rawTextPreview: '',
      error:
        err instanceof Error
          ? `Could not read PDF: ${err.message}`
          : 'Could not read calibration certificate PDF.',
    };
  }
}

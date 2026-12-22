import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const MAX_IMAGE_BASE64_BYTES = 10 * 1024 * 1024; // ~10 MB raw base64 string limit
const MAX_CERT_BASE64_BYTES = 14 * 1024 * 1024; // ~14 MB base64 (~10.5 MB PDF/photo)
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const ALLOWED_CERT_MIME_TYPES = new Set([
  ...ALLOWED_MIME_TYPES,
  'application/pdf',
]);

interface VwScanResponse {
  digits: number | null;
  frequencyHz: number | null;
  temperatureC: number | null;
  thermistorOhms: number | null;
  detectedReadingUnit: 'digits' | 'hz' | 'both' | 'unknown';
  confidence: 'high' | 'medium' | 'low';
  rawDisplayText: string;
  notes: string;
}

const VW_SCAN_SCHEMA = {
  type: 'object',
  properties: {
    digits: {
      type: 'number',
      description:
        'Vibrating wire reading in B units / Digits (Hz^2 x 10^-3, often labeled B, DIG, DIGITS, DGT, R, or Hz^2/1000). Omit if not displayed.',
    },
    frequencyHz: {
      type: 'number',
      description:
        'Vibrating wire resonant frequency in Hertz (Hz). Omit if not displayed.',
    },
    temperatureC: {
      type: 'number',
      description:
        'Temperature reading in degrees Celsius (°C). If shown in °F, convert to °C and note conversion in notes. Omit if not displayed.',
    },
    thermistorOhms: {
      type: 'number',
      description:
        'Thermistor electrical resistance in Ohms (Ω). If displayed in kΩ, multiply by 1000 to return Ohms. Omit if not displayed.',
    },
    detectedReadingUnit: {
      type: 'string',
      enum: ['digits', 'hz', 'both', 'unknown'],
      description:
        'Which primary vibrating wire readout unit(s) are explicitly shown on the readout screen.',
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'Confidence in accurately reading the numeric digits from the photo.',
    },
    rawDisplayText: {
      type: 'string',
      description:
        'Short verbatim transcription of the text and numbers visible on the readout display.',
    },
    notes: {
      type: 'string',
      description:
        'Brief helpful note (e.g. reader model if recognizable, glare/blur warnings, channel number, or °F-to-°C conversion).',
    },
  },
  required: [
    'detectedReadingUnit',
    'confidence',
    'rawDisplayText',
    'notes',
  ],
};

function getGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function parseErrorStatus(
  err: unknown,
  contextLabel = 'processing the request'
): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  const statusMatch =
    (err as { status?: number })?.status ??
    (err as { statusCode?: number })?.statusCode ??
    (err as { response?: { status?: number } })?.response?.status;

  if (
    statusMatch === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return {
      status: 403,
      message:
        'The Gemini API key could not be verified. Please check your API key in Settings > Secrets.',
    };
  }
  if (statusMatch === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message: `API rate limit or quota reached while ${contextLabel}. Please wait a moment and retry, or check your key quota in Settings > Secrets.`,
    };
  }
  if (statusMatch === 404 || lower.includes('not_found')) {
    return {
      status: 502,
      message: `The service model is temporarily unavailable while ${contextLabel}. Please try again.`,
    };
  }
  if (statusMatch === 503 || statusMatch === 504 || lower.includes('unavailable')) {
    return {
      status: 503,
      message: `The service is temporarily busy while ${contextLabel}. Please try again in a moment.`,
    };
  }
  return {
    status: 502,
    message: rawMessage || `Failed while ${contextLabel}.`,
  };
}

async function runScanWithRetry(mimeType: string, base64Data: string): Promise<VwScanResponse> {
  const ai = getGeminiClient();
  const maxAttempts = 3;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction: [
          'You are an expert geotechnical field instrumentation reader.',
          'Examine the photo of a vibrating wire (VW) readout box display (e.g., Geokon GK-404/GK-405/GK-406, RST VW2106, Sisgeo CRD-400, Soil Instruments VW3000, Slope Indicator, or similar LCD/OLED screen).',
          'Extract ONLY values that are actually visible on the readout screen:',
          '- digits: B units / Digits (Hz^2 x 10^-3), often labeled B, DIG, DIGITS, DGT, R, or B-scale (e.g. 8865.0, 743.9, 2540.3). Do NOT invent digits if only Hz is shown.',
          '- frequencyHz: Frequency in Hertz (Hz), e.g. 2977.4, 862.5, 1650.2. Do NOT invent Hz if only B units / digits are shown.',
          '- temperatureC: Temperature in °C (may be negative, e.g. -2.1 or 11.4). If displayed in °F, convert to °C and explain in notes.',
          '- thermistorOhms: Thermistor resistance in Ohms (Ω). If shown in kΩ (e.g. 3.12 kΩ), convert to Ohms (3120).',
          'Be careful not to confuse decimal points, minus signs, channel numbers (e.g. CH 1, POS A/B/C/D/E/F), battery icons, or timestamps with sensor readings.',
          'If no readable VW readout screen is present or digits are obscured by glare/blur, return nulls and confidence "low" with an explanation in notes.',
          'Keep notes concise (1-2 short sentences max).',
        ].join(' '),
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: base64Data,
          },
          {
            type: 'text',
            text: 'Read the vibrating wire readout display in this photo and return the extracted readings as JSON.',
          },
        ],
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: VW_SCAN_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('The model returned an empty response for this photo.');
      }

      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const allowedUnits = new Set(['digits', 'hz', 'both', 'unknown']);
      const allowedConf = new Set(['high', 'medium', 'low']);

      const detectedReadingUnit = allowedUnits.has(String(parsed.detectedReadingUnit))
        ? (String(parsed.detectedReadingUnit) as VwScanResponse['detectedReadingUnit'])
        : 'unknown';
      const confidence = allowedConf.has(String(parsed.confidence))
        ? (String(parsed.confidence) as VwScanResponse['confidence'])
        : 'low';

      return {
        digits: normalizeFiniteNumber(parsed.digits),
        frequencyHz: normalizeFiniteNumber(parsed.frequencyHz),
        temperatureC: normalizeFiniteNumber(parsed.temperatureC),
        thermistorOhms: normalizeFiniteNumber(parsed.thermistorOhms),
        detectedReadingUnit,
        confidence,
        rawDisplayText: typeof parsed.rawDisplayText === 'string' ? parsed.rawDisplayText : '',
        notes: typeof parsed.notes === 'string' ? parsed.notes : '',
      };
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const isTransient =
        status === 429 ||
        status === 503 ||
        status === 504 ||
        msg.includes('unavailable') ||
        msg.includes('timeout');

      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt - 1)));
    }
  }

  throw lastError ?? new Error('VW reader scan failed.');
}

interface StrainGaugeCertScanResponse {
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  certificateNumber: string | null;
  calibrationDate: string | null;
  gaugeFactor: number | null;
  batchFactor: number | null;
  gaugeLengthMm: number | null;
  thermalCoeffGauge: number | null;
  thermalCoeffSubstrate: number | null;
  resistanceOhms: number | null;
  zeroFrequencyHz: number | null;
  zeroDigits: number | null;
  zeroWavelengthNm: number | null;
  zeroTempC: number | null;
  confidence: 'high' | 'medium' | 'low';
  rawSummary: string;
  notes: string;
}

const STRAIN_CERT_SCHEMA = {
  type: 'object',
  properties: {
    manufacturer: {
      type: 'string',
      description: 'Manufacturer name (e.g., Geokon, RST, Sisgeo, Soil Instruments, Roctest, Vishay). Omit if absent.',
    },
    model: {
      type: 'string',
      description: 'Gauge model number (e.g., 4200, 4911, VWSG-E, SM-5A). Omit if absent.',
    },
    serialNumber: {
      type: 'string',
      description: 'Sensor serial number shown on the certificate. Omit if absent.',
    },
    certificateNumber: {
      type: 'string',
      description: 'Calibration certificate / report / job number if shown. Omit if absent.',
    },
    calibrationDate: {
      type: 'string',
      description: 'Calibration date formatted as YYYY-MM-DD if visible. Omit if absent.',
    },
    gaugeFactor: {
      type: 'number',
      description:
        'Primary calibration / gauge factor G (VW: microstrain/digit or ue/digit; foil: GF ~2.0; FBG: pm/ue). Omit if absent.',
    },
    batchFactor: {
      type: 'number',
      description:
        'VW batch factor B (typically 0.90 to 1.10). Omit if not listed on the certificate.',
    },
    gaugeLengthMm: {
      type: 'number',
      description:
        'Active gauge length in millimetres (mm). Convert inches to mm only if explicitly in inches (x25.4). Omit if absent.',
    },
    thermalCoeffGauge: {
      type: 'number',
      description:
        'Thermal expansion coefficient of the gauge element (ppm/°C, e.g., 12.2 for steel VW wire). Omit if absent.',
    },
    thermalCoeffSubstrate: {
      type: 'number',
      description:
        'Thermal expansion coefficient of host material if explicitly stated (ppm/°C). Omit if absent.',
    },
    resistanceOhms: {
      type: 'number',
      description:
        'Nominal bridge resistance in Ohms (e.g., 120, 350, 1000) for foil gauges if listed. Omit if absent.',
    },
    zeroFrequencyHz: {
      type: 'number',
      description:
        'Zero / initial / factory frequency f0 in Hertz (Hz). Do NOT invent if only Digits/B units are listed.',
    },
    zeroDigits: {
      type: 'number',
      description:
        'Zero / initial / factory reading R0 in Digits / B units (Hz^2 x 10^-3). Do NOT invent if only Hz is listed.',
    },
    zeroWavelengthNm: {
      type: 'number',
      description:
        'Zero / baseline Bragg wavelength lambda0 in nm for FBG fiber optic gauges. Omit if absent.',
    },
    zeroTempC: {
      type: 'number',
      description:
        'Calibration / initial zero temperature T0 in °C. Convert °F to °C if shown in °F and note in notes.',
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'Confidence in accurately extracting the calibration values.',
    },
    rawSummary: {
      type: 'string',
      description:
        'Concise verbatim summary of the key labeled calibration values found on the certificate.',
    },
    notes: {
      type: 'string',
      description:
        'Brief helpful notes (e.g., unit conversions, glare/blur warnings, or other serial numbers if this is a multi-gauge batch sheet).',
    },
  },
  required: ['confidence', 'rawSummary', 'notes'],
};

function normalizeNonEmptyString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function runCertScanWithRetry(
  mimeType: string,
  base64Data: string,
  hintSerialNumber?: string,
  hintGaugeId?: string
): Promise<StrainGaugeCertScanResponse> {
  const ai = getGeminiClient();
  const maxAttempts = 3;
  let lastError: unknown = null;

  const isPdf = mimeType === 'application/pdf';
  const hintLine =
    hintSerialNumber || hintGaugeId
      ? `Target sensor context — Gauge ID: "${hintGaugeId || 'unknown'}", Serial Number: "${hintSerialNumber || 'unknown'}". If the certificate is a multi-gauge batch table, extract values for the matching serial number if present; otherwise extract the first row and list the other serial numbers in notes.`
      : 'If the certificate is a multi-gauge batch table, extract the first row and list the other serial numbers found in notes.';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const mediaBlock = isPdf
        ? { type: 'document' as const, mime_type: mimeType, data: base64Data }
        : { type: 'image' as const, mime_type: mimeType, data: base64Data };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction: [
          'You are an expert geotechnical instrumentation engineer reading factory calibration certificates for strain gauges (vibrating wire arc-weldable/spot-weldable/embedment/sister bar, foil resistance, or fiber optic FBG).',
          'Extract ONLY values explicitly visible on the certificate. Never guess or fabricate missing factors or zero readings.',
          'Common vibrating wire labels: Gauge Factor / Calibration Factor (G, K, microstrain/digit, ue/B-unit), Batch Factor (B), Zero Reading / Factory Zero / Initial Reading (R0 in digits/B-units or f0 in Hz), Zero Temp (T0 in °C), Thermal Coeff (alpha / TCT in ppm/°C).',
          'If a gauge factor is shown as both Linear (ue/digit) and Batch-adjusted, put the unadjusted/nominal gauge factor in gaugeFactor and the batch multiplier in batchFactor.',
          'For calibrationDate, return YYYY-MM-DD when unambiguous.',
          hintLine,
          'Keep notes concise (1-2 short sentences).',
        ].join(' '),
        input: [
          mediaBlock,
          {
            type: 'text',
            text: 'Extract the strain gauge calibration certificate fields and factory zero readings as JSON.',
          },
        ],
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: STRAIN_CERT_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('The model returned an empty response for this certificate.');
      }

      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const allowedConf = new Set(['high', 'medium', 'low']);
      const confidence = allowedConf.has(String(parsed.confidence))
        ? (String(parsed.confidence) as StrainGaugeCertScanResponse['confidence'])
        : 'low';

      return {
        manufacturer: normalizeNonEmptyString(parsed.manufacturer),
        model: normalizeNonEmptyString(parsed.model),
        serialNumber: normalizeNonEmptyString(parsed.serialNumber),
        certificateNumber: normalizeNonEmptyString(parsed.certificateNumber),
        calibrationDate: normalizeNonEmptyString(parsed.calibrationDate),
        gaugeFactor: normalizeFiniteNumber(parsed.gaugeFactor),
        batchFactor: normalizeFiniteNumber(parsed.batchFactor),
        gaugeLengthMm: normalizeFiniteNumber(parsed.gaugeLengthMm),
        thermalCoeffGauge: normalizeFiniteNumber(parsed.thermalCoeffGauge),
        thermalCoeffSubstrate: normalizeFiniteNumber(parsed.thermalCoeffSubstrate),
        resistanceOhms: normalizeFiniteNumber(parsed.resistanceOhms),
        zeroFrequencyHz: normalizeFiniteNumber(parsed.zeroFrequencyHz),
        zeroDigits: normalizeFiniteNumber(parsed.zeroDigits),
        zeroWavelengthNm: normalizeFiniteNumber(parsed.zeroWavelengthNm),
        zeroTempC: normalizeFiniteNumber(parsed.zeroTempC),
        confidence,
        rawSummary: typeof parsed.rawSummary === 'string' ? parsed.rawSummary : '',
        notes: typeof parsed.notes === 'string' ? parsed.notes : '',
      };
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const isTransient =
        status === 429 ||
        status === 503 ||
        status === 504 ||
        msg.includes('unavailable') ||
        msg.includes('timeout');

      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt - 1)));
    }
  }

  throw lastError ?? new Error('Calibration certificate scan failed.');
}

type MaterialSearchRegion = 'UK' | 'EU' | 'US' | 'Global';
type SupplierCategoryType = 'distributor' | 'geotechnical_specialist' | 'trade_retailer';
type StockStatusType =
  | 'in_stock'
  | 'low_stock'
  | 'check_supplier'
  | 'quote_required'
  | 'out_of_stock';

type MaterialCurrencyCode = 'GBP' | 'EUR' | 'USD';

interface MaterialSupplierOffer {
  id: string;
  supplier: string;
  supplierType: SupplierCategoryType;
  productTitle: string;
  partNumber: string | null;
  priceText: string;
  priceNumeric: number | null;
  currency: string | null;
  originalPriceText?: string | null;
  convertedFromCurrency?: string | null;
  unitInfo: string;
  stockStatus: StockStatusType;
  stockNote: string;
  url: string | null;
  notes: string;
}

interface GroundedSourceLink {
  title: string;
  url: string;
}

interface MaterialSearchResponse {
  query: string;
  region: MaterialSearchRegion;
  targetCurrency: MaterialCurrencyCode;
  fxDate: string | null;
  summary: string;
  items: MaterialSupplierOffer[];
  sources: GroundedSourceLink[];
  searchedAt: string;
}

// Live ECB FX cache (units per 1 GBP)
let cachedFxRates: {
  fetchedAt: number;
  date: string | null;
  perGbp: Record<string, number>;
} | null = null;

const FALLBACK_PER_GBP: Record<string, number> = {
  GBP: 1,
  EUR: 1.19,
  USD: 1.28,
  PLN: 5.1,
  CAD: 1.78,
  AUD: 1.98,
  CHF: 1.12,
  JPY: 196,
};

function currencySymbolToCode(raw: string | null | undefined): string {
  const s = String(raw || '').trim().toUpperCase();
  if (s === '£' || s === 'GBP' || s === 'UKP') return 'GBP';
  if (s === '€' || s === 'EUR') return 'EUR';
  if (s === '$' || s === 'USD' || s === 'US$') return 'USD';
  if (s === 'PLN' || s === 'ZŁ' || s === 'ZL') return 'PLN';
  if (s === 'CAD' || s === 'CA$' || s === 'C$') return 'CAD';
  if (s === 'AUD' || s === 'A$') return 'AUD';
  if (s === 'CHF') return 'CHF';
  if (s === 'JPY' || s === '¥') return 'JPY';
  return s;
}

function currencyCodeToSymbol(code: string): string {
  const c = currencySymbolToCode(code);
  if (c === 'GBP') return '£';
  if (c === 'EUR') return '€';
  if (c === 'USD') return '$';
  if (c === 'PLN') return 'PLN ';
  if (c === 'CAD') return 'C$';
  if (c === 'AUD') return 'A$';
  if (c === 'CHF') return 'CHF ';
  if (c === 'JPY') return '¥';
  return c ? `${c} ` : '';
}

function regionToTargetCurrency(region: MaterialSearchRegion): MaterialCurrencyCode {
  if (region === 'EU') return 'EUR';
  if (region === 'US') return 'USD';
  return 'GBP';
}

async function getLiveFxRates(): Promise<{ perGbp: Record<string, number>; date: string | null }> {
  const TWELVE_HOURS = 12 * 60 * 60 * 1000;
  if (cachedFxRates && Date.now() - cachedFxRates.fetchedAt < TWELVE_HOURS) {
    return { perGbp: cachedFxRates.perGbp, date: cachedFxRates.date };
  }
  try {
    const res = await fetchWithTimeout(
      'https://api.frankfurter.dev/v1/latest?base=GBP&symbols=EUR,USD,PLN,CAD,AUD,CHF,JPY',
      3500
    );
    if (res.ok) {
      const json = (await res.json()) as {
        date?: string;
        rates?: Record<string, number>;
      };
      if (json && json.rates && typeof json.rates.EUR === 'number' && typeof json.rates.USD === 'number') {
        const perGbp: Record<string, number> = { GBP: 1, ...json.rates };
        cachedFxRates = {
          fetchedAt: Date.now(),
          date: typeof json.date === 'string' ? json.date : null,
          perGbp,
        };
        return { perGbp, date: cachedFxRates.date };
      }
    }
  } catch {
    // Use cached or fallback rates below
  }
  return {
    perGbp: cachedFxRates?.perGbp ?? FALLBACK_PER_GBP,
    date: cachedFxRates?.date ?? null,
  };
}

function convertAmount(
  amount: number,
  fromRaw: string | null | undefined,
  toCode: MaterialCurrencyCode,
  perGbp: Record<string, number>
): number | null {
  const fromCode = currencySymbolToCode(fromRaw);
  if (!fromCode || !Number.isFinite(amount)) return null;
  if (fromCode === toCode) return amount;
  const fromRate = perGbp[fromCode];
  const toRate = perGbp[toCode];
  if (!fromRate || !toRate || fromRate <= 0) return null;
  return (amount / fromRate) * toRate;
}

function normalizeOfferCurrency(
  offer: MaterialSupplierOffer,
  targetCurrency: MaterialCurrencyCode,
  perGbp: Record<string, number>
): MaterialSupplierOffer {
  const targetSym = currencyCodeToSymbol(targetCurrency);
  if (offer.priceNumeric === null || !Number.isFinite(offer.priceNumeric)) {
    return { ...offer, currency: offer.currency ?? targetSym };
  }
  const sourceCode = currencySymbolToCode(offer.currency || targetCurrency);
  if (sourceCode === targetCurrency) {
    return {
      ...offer,
      currency: targetSym,
      convertedFromCurrency: offer.convertedFromCurrency ?? null,
      originalPriceText: offer.originalPriceText ?? null,
    };
  }
  const converted = convertAmount(offer.priceNumeric, sourceCode, targetCurrency, perGbp);
  if (converted === null) {
    return offer;
  }
  const rounded = Math.round(converted * 100) / 100;
  const hasExVat = /ex\s*vat/i.test(offer.priceText);
  return {
    ...offer,
    originalPriceText: offer.originalPriceText ?? offer.priceText,
    convertedFromCurrency: sourceCode,
    priceNumeric: rounded,
    currency: targetSym,
    priceText: `≈ ${targetSym}${rounded.toFixed(2)}${hasExVat ? ' ex VAT' : ''}`,
  };
}

function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function parsePriceNumber(priceText: string): { numeric: number | null; currency: string | null } {
  const currencyMatch = priceText.match(/(£|€|\$|GBP|EUR|USD)/i);
  const currency = currencyMatch
    ? currencyMatch[1].toUpperCase().replace('GBP', '£').replace('EUR', '€').replace('USD', '$')
    : null;
  const numMatch = priceText.replace(/,/g, '').match(/(\d+(?:\.\d{1,2})?)/);
  if (!numMatch) return { numeric: null, currency };
  const n = Number(numMatch[1]);
  return { numeric: Number.isFinite(n) ? n : null, currency };
}

function extractJsonObjectFromText(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1. Direct parse
  try {
    const direct = JSON.parse(trimmed);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // continue
  }

  // 2. Fenced code block ```json ... ```
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      const fenced = JSON.parse(fenceMatch[1].trim());
      if (fenced && typeof fenced === 'object' && !Array.isArray(fenced)) {
        return fenced as Record<string, unknown>;
      }
    } catch {
      // continue
    }
  }

  // 3. Outermost { ... }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const sliced = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
        return sliced as Record<string, unknown>;
      }
    } catch {
      // continue
    }
  }

  return null;
}

function matchSourceUrlForSupplier(
  supplierName: string,
  sources: GroundedSourceLink[]
): string | null {
  const tokens = supplierName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !['ltd', 'inc', 'plc', 'uk', 'eu', 'usa', 'the', 'and'].includes(t));
  if (tokens.length === 0) return null;

  for (const src of sources) {
    const hay = `${src.title} ${src.url}`.toLowerCase();
    if (tokens.some((tok) => hay.includes(tok))) {
      return src.url;
    }
  }
  return null;
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&pound;/g, '£')
    .replace(/&euro;/g, '€');
}

function extractPartQueryForDistributors(rawQuery: string): string {
  // Prefer explicit manufacturer part numbers like LS14500, LSH20, LS33600, LS14250, ER14505, CR123A, M20, IP67
  const partMatch = rawQuery.match(
    /\b((?:LS|LSH|LST|ER|TL|SL|CR|LM|GK|VW|SG|NGM|DE)\s?-?\d{2,6}[A-Z0-9/-]{0,6})\b/i
  );
  if (partMatch) {
    return partMatch[1].replace(/\s+/g, '');
  }
  // Otherwise strip noisy filler words to give distributor search a crisp query
  const cleaned = rawQuery
    .replace(/\b(3\.6v|lithium|battery|batteries|cell|aa|d\s+size|1\/2\s+aa|uk|eu|us|price|stock|buy|geotechnical|borehole)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 3 ? cleaned : rawQuery.trim();
}

async function fetchWithTimeout(url: string, timeoutMs = 5500): Promise<globalThis.Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'en-GB,en;q=0.9',
      },
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFindchipsLiveOffers(
  query: string,
  targetCurrency: MaterialCurrencyCode,
  perGbp: Record<string, number>
): Promise<{ offers: MaterialSupplierOffer[]; sources: GroundedSourceLink[] }> {
  const partTerm = extractPartQueryForDistributors(query);
  // Skip Findchips for pure bulk civil/grout terms that are not electronic/industrial catalog SKUs
  if (/bentonite|tremie|inclinometer\s+casing|cement|grout|sand\s+pack/i.test(query)) {
    return { offers: [], sources: [] };
  }

  const searchUrl = `https://www.findchips.com/search/${encodeURIComponent(partTerm)}`;
  try {
    const res = await fetchWithTimeout(searchUrl, 6000);
    if (!res.ok) return { offers: [], sources: [] };
    const html = await res.text();

    const trMatches = [
      ...html.matchAll(/<tr\s+([^>]*data-distributor_name="[^"]+"[^>]*)>([\s\S]*?)<\/tr>/g),
    ];
    if (trMatches.length === 0) return { offers: [], sources: [] };

    const queryLower = query.toLowerCase();
    const wantsSaft = queryLower.includes('saft');

    interface RawDistRow {
      dist: string;
      mfr: string;
      pn: string;
      stockQty: number;
      priceNum: number | null;
      currencySym: string;
      minQty: number;
      buyUrl: string | null;
      score: number;
    }

    const candidates: RawDistRow[] = [];

    for (const m of trMatches) {
      const attrs = m[1];
      const body = m[2];
      const distRaw = decodeHtmlEntities(
        attrs.match(/data-distributor_name="([^"]+)"/)?.[1] ?? ''
      ).trim();
      const mfr = decodeHtmlEntities(attrs.match(/data-mfr="([^"]+)"/)?.[1] ?? '').trim();
      const pn = decodeHtmlEntities(
        attrs.match(/data-mfrpartnumber="([^"]+)"/)?.[1] ?? ''
      ).trim();
      const stockRaw = decodeHtmlEntities(attrs.match(/data-stock="([^"]*)"/)?.[1] ?? '');
      const priceAttrRaw = decodeHtmlEntities(attrs.match(/data-price="([^"]*)"/)?.[1] ?? '');

      if (!distRaw || !pn) continue;

      // Parse live stock count (handles plain integer or HTML stock breakdown like "Stock DE - 16500")
      let stockQty = 0;
      if (/^\d+$/.test(stockRaw.trim())) {
        stockQty = Number.parseInt(stockRaw.trim(), 10);
      } else {
        const nums = [...stockRaw.replace(/<[^>]+>/g, ' ').matchAll(/\b(\d{1,7})\b/g)].map(
          (x) => Number.parseInt(x[1], 10)
        );
        stockQty = nums.reduce((acc, n) => acc + n, 0);
      }

      // Parse live tiered price JSON array: [[qty, "EUR", "12.9500"], ...]
      let priceNum: number | null = null;
      let currencySym = '';
      let minQty = 1;
      try {
        const tiers = JSON.parse(priceAttrRaw) as unknown;
        if (Array.isArray(tiers) && tiers.length > 0) {
          const validTiers = tiers
            .filter(
              (t): t is [number, string, string] =>
                Array.isArray(t) && t.length >= 3 && Number.isFinite(Number(t[2]))
            )
            .map((t) => ({
              qty: Math.max(1, Number(t[0]) || 1),
              cur: currencyCodeToSymbol(String(t[1])),
              val: Number(t[2]),
            }))
            .sort((a, b) => a.qty - b.qty);

          if (validTiers.length > 0) {
            minQty = validTiers[0].qty;
            currencySym = validTiers[0].cur;
            priceNum = validTiers[0].val;
          }
        }
      } catch {
        // ignore unparseable price tier
      }

      const rawHref =
        body.match(/class="td-buy[^"]*"[^>]*>[\s\S]*?href="([^"]+)"/)?.[1] ??
        body.match(/class="td-part[^"]*"[^>]*>[\s\S]*?href="([^"]+)"/)?.[1] ??
        null;
      const buyUrl = rawHref ? sanitizeHttpUrl(decodeHtmlEntities(rawHref)) : null;

      // Normalize major distributor display names
      const distName =
        distRaw === 'RS'
          ? 'RS Components'
          : distRaw === 'TME'
          ? 'TME Electronics'
          : distRaw;

      const convertedPreview =
        priceNum !== null && currencySym
          ? convertAmount(priceNum, currencySym, targetCurrency, perGbp)
          : null;

      // Demote multi-cell battery packs (e.g. 2S1P/3S1P) unless explicitly requested
      const isMultiCellPack = /\b[2-9]s[1-9]p\b/i.test(pn) && !/\b[2-9]s[1-9]p\b/i.test(queryLower);

      // Score relevance: exact brand + single cell + in-stock + lower converted price
      let score = 0;
      if (wantsSaft && /saft/i.test(mfr)) score += 45;
      else if (wantsSaft && !/saft/i.test(mfr)) score -= 30;
      if (isMultiCellPack) score -= 50;
      if (pn.toLowerCase().replace(/[^a-z0-9]/g, '') === partTerm.toLowerCase().replace(/[^a-z0-9]/g, '')) {
        score += 32;
      }
      if (stockQty > 0) score += 28;
      if (priceNum !== null) score += 22;
      if (minQty === 1) score += 16;
      if (convertedPreview !== null && convertedPreview > 0) {
        // Reward lower real unit prices strongly so cheaper verified suppliers surface!
        score += Math.max(0, 35 - Math.min(35, convertedPreview * 0.6));
      }
      if (/rs components|farnell|digikey|mouser|tme|newark|schukat/i.test(distName)) {
        score += 12;
      }

      candidates.push({
        dist: distName,
        mfr,
        pn,
        stockQty,
        priceNum,
        currencySym,
        minQty,
        buyUrl,
        score,
      });
    }

    candidates.sort((a, b) => b.score - a.score);

    // Keep up to 3 top variants per distributor, max 12 total from Findchips
    const perDistCount = new Map<string, number>();
    const selected: RawDistRow[] = [];
    for (const c of candidates) {
      if (wantsSaft && !/saft/i.test(c.mfr) && selected.length >= 4) continue;
      if (c.stockQty === 0 && c.priceNum === null) continue;
      const key = c.dist.toLowerCase();
      const cnt = perDistCount.get(key) ?? 0;
      if (cnt >= 3) continue;
      perDistCount.set(key, cnt + 1);
      selected.push(c);
      if (selected.length >= 12) break;
    }

    const offers: MaterialSupplierOffer[] = selected.map((row, idx) => {
      const priceText =
        row.priceNum !== null
          ? `${row.currencySym}${row.priceNum.toFixed(2)}`
          : 'Check supplier page';
      const unitInfo = row.minQty > 1 ? `Each (min qty ${row.minQty})` : 'Each (1+)';
      const stockStatus: StockStatusType =
        row.stockQty >= 20
          ? 'in_stock'
          : row.stockQty > 0
          ? 'low_stock'
          : 'out_of_stock';
      const stockNote =
        row.stockQty > 0
          ? `${row.stockQty.toLocaleString('en-GB')} in stock (live distributor feed)`
          : 'Currently 0 in stock — check lead time';

      const baseOffer: MaterialSupplierOffer = {
        id: `fc-${Date.now()}-${idx}`,
        supplier: row.dist,
        supplierType: 'distributor',
        productTitle: row.mfr ? `${row.mfr} ${row.pn}` : row.pn,
        partNumber: row.pn,
        priceText,
        priceNumeric: row.priceNum,
        currency: row.currencySym || null,
        unitInfo,
        stockStatus,
        stockNote,
        url: row.buyUrl,
        notes: `Authorized distributor stock & price verified live via distributor feed.`,
      };
      return normalizeOfferCurrency(baseOffer, targetCurrency, perGbp);
    });

    const sources: GroundedSourceLink[] = [];
    for (const o of offers) {
      if (o.url) {
        sources.push({ title: `${o.supplier} — ${o.productTitle}`, url: o.url });
      }
    }

    return { offers, sources };
  } catch {
    return { offers: [], sources: [] };
  }
}

async function fetchRapidElectronicsLiveOffers(
  query: string
): Promise<{ offers: MaterialSupplierOffer[]; sources: GroundedSourceLink[] }> {
  if (/bentonite|tremie|inclinometer\s+casing|cement|grout|sand\s+pack/i.test(query)) {
    return { offers: [], sources: [] };
  }

  // Build concise search term for Rapid Electronics UK
  const cleaned = query
    .replace(/\b(3\.6v|aa|d|1\/2|lithium|polycarbonate|twisted|vibrating wire|uk|eu|us)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const primaryTerm = cleaned.length >= 3 ? cleaned : query.trim();
  const words = primaryTerm.split(/\s+/).filter(Boolean);
  const termsToTry =
    words.length > 2 ? [primaryTerm, words.slice(0, 2).join(' ')] : [primaryTerm];

  try {
    for (const rapidTerm of termsToTry) {
      const searchUrl = `https://www.rapidonline.com/Catalogue/Search?Query=${encodeURIComponent(rapidTerm)}`;
      const res = await fetchWithTimeout(searchUrl, 5000);
      if (!res.ok) continue;
      const html = await res.text();

      const prodMatches = [
        ...html.matchAll(
          /\{"ProductCode":"([^"]+)","Description":"([^"]+)"[\s\S]*?"ManuPartNo":(?:"([^"]*)"|null)[\s\S]*?"Url":"([^"]+)"[\s\S]*?"IsDiscontinued":(true|false)[\s\S]*?"FirstPriceBreak":\{"Quantity":(\d+),"Price":"([^"]+)"\}[\s\S]*?"AvailableStock":(\d+)/g
        ),
      ];

      const offers: MaterialSupplierOffer[] = [];
      const sources: GroundedSourceLink[] = [];

      for (let i = 0; i < prodMatches.length; i++) {
        const m = prodMatches[i];
        const code = decodeHtmlEntities(m[1]);
        const desc = decodeHtmlEntities(m[2]);
        const mpn = m[3] ? decodeHtmlEntities(m[3]) : null;
        const relUrl = m[4];
        const isDiscontinued = m[5] === 'true';
        const qtyBreak = Number.parseInt(m[6], 10) || 1;
        const priceRaw = decodeHtmlEntities(m[7]);
        const availStock = Number.parseInt(m[8], 10) || 0;

        if (isDiscontinued) continue;

        const parsedPrice = parsePriceNumber(priceRaw);
        const fullUrl = sanitizeHttpUrl(`https://www.rapidonline.com${relUrl}`);
        const stockStatus: StockStatusType =
          availStock >= 10
            ? 'in_stock'
            : availStock > 0
            ? 'low_stock'
            : 'check_supplier';

        const stockNote =
          availStock > 0
            ? `${availStock.toLocaleString('en-GB')} in UK stock — same-day despatch`
            : 'Check UK lead time on Rapid Electronics';

        offers.push({
          id: `rapid-${Date.now()}-${i}`,
          supplier: 'Rapid Electronics UK',
          supplierType: 'distributor',
          productTitle: desc,
          partNumber: mpn ? `${mpn} (Rapid ${code})` : `Rapid ${code}`,
          priceText: `${priceRaw} ex VAT`,
          priceNumeric: parsedPrice.numeric,
          currency: parsedPrice.currency ?? '£',
          unitInfo: qtyBreak > 1 ? `Each (${qtyBreak}+)` : 'Each (1+)',
          stockStatus,
          stockNote,
          url: fullUrl,
          notes: 'UK verified distributor — live GBP ex-VAT pricing & UK warehouse stock.',
        });

        if (fullUrl) {
          sources.push({ title: `Rapid Electronics UK — ${desc}`, url: fullUrl });
        }
        if (offers.length >= 3) break;
      }

      if (offers.length > 0) {
        return { offers, sources };
      }

      // Handle single-product redirect case only if not discontinued and on final term
      if (
        rapidTerm === termsToTry[termsToTry.length - 1] &&
        res.url &&
        res.url.includes('rapidonline.com/') &&
        !res.url.toLowerCase().includes('/catalogue/search')
      ) {
        const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
        const cleanTitle = titleMatch
          ? decodeHtmlEntities(titleMatch[1]).replace(/\s*\|\s*Rapid Electronics.*$/i, '').trim()
          : null;
        const safePageUrl = sanitizeHttpUrl(res.url);
        const isDisc = /discontinued/i.test(html);
        if (cleanTitle && safePageUrl && !/search/i.test(cleanTitle) && !isDisc) {
          offers.push({
            id: `rapid-single-${Date.now()}`,
            supplier: 'Rapid Electronics UK',
            supplierType: 'distributor',
            productTitle: cleanTitle,
            partNumber: extractPartQueryForDistributors(query),
            priceText: 'Check UK price on page',
            priceNumeric: null,
            currency: '£',
            unitInfo: 'Each',
            stockStatus: 'check_supplier',
            stockNote: 'Check live UK stock on Rapid Electronics',
            url: safePageUrl,
            notes: 'Direct Rapid Electronics UK product listing.',
          });
          sources.push({ title: `Rapid Electronics UK — ${cleanTitle}`, url: safePageUrl });
          return { offers, sources };
        }
      }
    }

    return { offers: [], sources: [] };
  } catch {
    return { offers: [], sources: [] };
  }
}

interface VerifiedPortalEntry {
  supplier: string;
  supplierType: SupplierCategoryType;
  regions: MaterialSearchRegion[];
  categories: string[];
  keywords: RegExp;
  productTitle: (query: string) => string;
  buildUrl: (query: string) => string;
  priceText: string;
  unitInfo: string;
  stockStatus: StockStatusType;
  stockNote: string;
  notes: string;
}

const VERIFIED_SUPPLIER_DIRECTORY: VerifiedPortalEntry[] = [
  // Geotechnical Instrumentation & Borehole Consumables Specialists
  {
    supplier: 'Geosense (UK)',
    supplierType: 'geotechnical_specialist',
    regions: ['UK', 'EU', 'Global'],
    categories: ['Borehole Casing', 'Grout & Seals', 'Cables & Telemetry', 'Borehole Consumables'],
    keywords: /inclinometer|casing|abs|piezometer|vwp|strain|vibrating\s*wire|instrumentation\s*cable|bentonite|tremie|grout|crack|tiltmeter|magnet|extensometer/i,
    productTitle: (q) => `Geosense Geotechnical Supply — ${q}`,
    buildUrl: (q) =>
      /inclinometer|casing/i.test(q)
        ? 'https://www.geosense.co.uk/products/inclinometer-casing/'
        : /cable/i.test(q)
        ? 'https://www.geosense.co.uk/products/vibrating-wire-piezometers/'
        : 'https://www.geosense.co.uk/products/',
    priceText: 'Quote required',
    unitInfo: 'Project / Box qty',
    stockStatus: 'quote_required',
    stockNote: 'UK geotechnical manufacturer — request trade quote & stock lead time',
    notes: 'Verified UK geotechnical instrumentation & ABS inclinometer casing supplier.',
  },
  {
    supplier: 'Soil Instruments (UK)',
    supplierType: 'geotechnical_specialist',
    regions: ['UK', 'EU', 'Global'],
    categories: ['Borehole Casing', 'Cables & Telemetry', 'Borehole Consumables'],
    keywords: /inclinometer|casing|abs|piezometer|vwp|strain|vibrating\s*wire|instrumentation\s*cable|extensometer|crack|tiltmeter|readout/i,
    productTitle: (q) => `Soil Instruments — ${q}`,
    buildUrl: () => 'https://www.soilinstruments.com/products/',
    priceText: 'Quote required',
    unitInfo: 'Project / 3 m lengths',
    stockStatus: 'quote_required',
    stockNote: 'UK geotechnical supplier — request formal quote & UK dispatch',
    notes: 'Verified UK specialist for inclinometer casing, VW sensors, and monitoring cables.',
  },
  {
    supplier: 'Van Walt (UK)',
    supplierType: 'geotechnical_specialist',
    regions: ['UK', 'EU', 'Global'],
    categories: ['Grout & Seals', 'Borehole Consumables', 'Borehole Casing'],
    keywords: /bentonite|pellet|grout|tremie|pipe|hdpe|piezometer|borehole|well|casing|sand/i,
    productTitle: (q) => `Van Walt Borehole Consumables — ${q}`,
    buildUrl: (q) => `https://www.vanwalt.com/?s=${encodeURIComponent(q)}`,
    priceText: 'Quote required',
    unitInfo: '25 kg bag / Pipe length',
    stockStatus: 'quote_required',
    stockNote: 'UK borehole & groundwater specialist — check stock & trade pricing',
    notes: 'Verified UK supplier of bentonite pellets, HDPE piezometer/tremie pipe, and borehole consumables.',
  },
  {
    supplier: 'RST Instruments',
    supplierType: 'geotechnical_specialist',
    regions: ['UK', 'EU', 'US', 'Global'],
    categories: ['Borehole Casing', 'Cables & Telemetry', 'Borehole Consumables'],
    keywords: /inclinometer|casing|abs|piezometer|vwp|strain|vibrating\s*wire|instrumentation\s*cable|extensometer|tiltmeter|readout|logger/i,
    productTitle: (q) => `RST Instruments — ${q}`,
    buildUrl: (q) =>
      /inclinometer|casing/i.test(q)
        ? 'https://rstinstruments.com/product/inclinometer-casing/'
        : 'https://rstinstruments.com/products/',
    priceText: 'Quote required',
    unitInfo: '3 m lengths / Reel / Unit',
    stockStatus: 'quote_required',
    stockNote: 'Global geotechnical OEM — request regional distributor quote',
    notes: 'Leading geotechnical instrumentation manufacturer (ABS inclinometer casing, VW piezometers, strain gauges).',
  },
  {
    supplier: 'Geokon',
    supplierType: 'geotechnical_specialist',
    regions: ['US', 'UK', 'EU', 'Global'],
    categories: ['Borehole Casing', 'Cables & Telemetry', 'Borehole Consumables'],
    keywords: /inclinometer|casing|piezometer|vwp|strain|vibrating\s*wire|instrumentation\s*cable|extensometer|readout|logger|4200|4911|4500/i,
    productTitle: (q) => `Geokon Instrumentation — ${q}`,
    buildUrl: (q) =>
      /inclinometer|casing/i.test(q)
        ? 'https://www.geokon.com/Inclinometers'
        : /piezometer|vwp/i.test(q)
        ? 'https://www.geokon.com/Piezometers'
        : /strain/i.test(q)
        ? 'https://www.geokon.com/Strain-Gages'
        : 'https://www.geokon.com/Products',
    priceText: 'Quote required',
    unitInfo: 'Per unit / Cable reel',
    stockStatus: 'quote_required',
    stockNote: 'Verified OEM — request quote & lead time',
    notes: 'Global geotechnical instrumentation OEM (VW sensors, readout boxes, cable, inclinometer casing).',
  },
  {
    supplier: 'Solinst',
    supplierType: 'geotechnical_specialist',
    regions: ['UK', 'EU', 'US', 'Global'],
    categories: ['Grout & Seals', 'Borehole Consumables'],
    keywords: /bentonite|pellet|grout|tremie|pipe|piezometer|water|dip|level|borehole/i,
    productTitle: (q) => `Solinst Groundwater & Borehole Supply — ${q}`,
    buildUrl: () => 'https://www.solinst.com/products/',
    priceText: 'Quote required',
    unitInfo: 'Bag / Kit',
    stockStatus: 'quote_required',
    stockNote: 'Verified groundwater & borehole supplier — check distributor pricing',
    notes: 'Verified groundwater instrumentation, standpipe, and borehole sealing supplier.',
  },
  {
    supplier: 'Sisgeo (EU)',
    supplierType: 'geotechnical_specialist',
    regions: ['EU', 'UK', 'Global'],
    categories: ['Borehole Casing', 'Cables & Telemetry'],
    keywords: /inclinometer|casing|abs|piezometer|vwp|strain|vibrating\s*wire|instrumentation\s*cable|extensometer|tiltmeter/i,
    productTitle: (q) => `Sisgeo Geotechnical Systems — ${q}`,
    buildUrl: () => 'https://www.sisgeo.com/products/',
    priceText: 'Quote required',
    unitInfo: 'Project / Box qty',
    stockStatus: 'quote_required',
    stockNote: 'European geotechnical OEM — request quote',
    notes: 'Verified European manufacturer of inclinometer casing, IPIs, VW piezometers, and strain gauges.',
  },
  // Verified Direct Industrial & Trade Portals (when live feeds didn't cover a regional store)
  {
    supplier: 'RS Components UK',
    supplierType: 'distributor',
    regions: ['UK', 'Global'],
    categories: ['Logger Batteries', 'Enclosures & Hardware', 'Cables & Telemetry'],
    keywords: /saft|ls14500|lsh20|ls33600|ls14250|battery|enclosure|ip67|gland|m20|cable|connector|adhesive|epoxy/i,
    productTitle: (q) => `Search RS Components UK for "${q}"`,
    buildUrl: (q) =>
      `https://uk.rs-online.com/web/c/?searchTerm=${encodeURIComponent(extractPartQueryForDistributors(q))}`,
    priceText: 'Check live UK price',
    unitInfo: 'Each / Pack',
    stockStatus: 'check_supplier',
    stockNote: 'Open RS UK page for live GBP price & next-day UK stock',
    notes: 'Verified UK authorized industrial & electronics distributor.',
  },
  {
    supplier: 'Farnell UK',
    supplierType: 'distributor',
    regions: ['UK', 'Global'],
    categories: ['Logger Batteries', 'Enclosures & Hardware', 'Cables & Telemetry'],
    keywords: /saft|ls14500|lsh20|ls33600|ls14250|battery|enclosure|ip67|gland|m20|cable|connector/i,
    productTitle: (q) => `Search Farnell UK for "${q}"`,
    buildUrl: (q) =>
      `https://uk.farnell.com/search?st=${encodeURIComponent(extractPartQueryForDistributors(q))}`,
    priceText: 'Check live UK price',
    unitInfo: 'Each / Pack',
    stockStatus: 'check_supplier',
    stockNote: 'Open Farnell UK for live GBP price breaks & stock count',
    notes: 'Verified UK authorized distributor for Saft lithium cells, IP67 enclosures & cable.',
  },
  {
    supplier: 'DigiKey',
    supplierType: 'distributor',
    regions: ['US', 'UK', 'EU', 'Global'],
    categories: ['Logger Batteries', 'Enclosures & Hardware', 'Cables & Telemetry'],
    keywords: /saft|ls14500|lsh20|ls33600|ls14250|battery|enclosure|ip67|gland|m20|cable|connector/i,
    productTitle: (q) => `Search DigiKey for "${q}"`,
    buildUrl: (q) =>
      `https://www.digikey.co.uk/en/products/result?keywords=${encodeURIComponent(extractPartQueryForDistributors(q))}`,
    priceText: 'Check live price',
    unitInfo: 'Each / Pack',
    stockStatus: 'check_supplier',
    stockNote: 'Open DigiKey for real-time global stock & quantity breaks',
    notes: 'Authorized global distributor with full datasheet & live reel/unit stock.',
  },
  {
    supplier: 'Mouser Electronics',
    supplierType: 'distributor',
    regions: ['US', 'UK', 'EU', 'Global'],
    categories: ['Logger Batteries', 'Enclosures & Hardware', 'Cables & Telemetry'],
    keywords: /saft|ls14500|lsh20|ls33600|ls14250|battery|enclosure|ip67|gland|m20|cable|connector/i,
    productTitle: (q) => `Search Mouser Electronics for "${q}"`,
    buildUrl: (q) =>
      `https://www.mouser.co.uk/c/?q=${encodeURIComponent(extractPartQueryForDistributors(q))}`,
    priceText: 'Check live price',
    unitInfo: 'Each / Pack',
    stockStatus: 'check_supplier',
    stockNote: 'Open Mouser for real-time stock & factory-fresh batch dates',
    notes: 'Authorized distributor for Saft batteries, enclosures, glands & instrumentation cable.',
  },
  {
    supplier: 'Toolstation UK',
    supplierType: 'trade_retailer',
    regions: ['UK'],
    categories: ['Enclosures & Hardware'],
    keywords: /enclosure|ip67|gland|m20|cement|adhesive|epoxy|conduit|bolt|anchor/i,
    productTitle: (q) => `Search Toolstation UK for "${q}"`,
    buildUrl: (q) =>
      `https://www.toolstation.com/search?q=${encodeURIComponent(q)}`,
    priceText: 'Check UK trade price',
    unitInfo: 'Each / Pack',
    stockStatus: 'check_supplier',
    stockNote: 'Click & Collect across UK branches — check local branch stock',
    notes: 'UK trade counter for enclosures, glands, fixings, adhesives, and site consumables.',
  },
  {
    supplier: 'Screwfix UK',
    supplierType: 'trade_retailer',
    regions: ['UK'],
    categories: ['Enclosures & Hardware'],
    keywords: /enclosure|ip67|gland|m20|cement|adhesive|epoxy|conduit|bolt|anchor/i,
    productTitle: (q) => `Search Screwfix UK for "${q}"`,
    buildUrl: (q) =>
      `https://www.screwfix.com/search?search=${encodeURIComponent(q)}`,
    priceText: 'Check UK trade price',
    unitInfo: 'Each / Pack',
    stockStatus: 'check_supplier',
    stockNote: 'Click & Collect UK — check branch availability on page',
    notes: 'UK trade supplier for electrical enclosures, M20 glands, adhesives & site hardware.',
  },
];

function getMatchedVerifiedDirectoryOffers(
  query: string,
  region: MaterialSearchRegion,
  category: string | undefined,
  existingSuppliers: Set<string>
): { offers: MaterialSupplierOffer[]; sources: GroundedSourceLink[] } {
  const offers: MaterialSupplierOffer[] = [];
  const sources: GroundedSourceLink[] = [];

  for (let i = 0; i < VERIFIED_SUPPLIER_DIRECTORY.length; i++) {
    const entry = VERIFIED_SUPPLIER_DIRECTORY[i];
    if (!entry.regions.includes(region) && region !== 'Global') continue;

    const matchesKeyword = entry.keywords.test(query);
    const matchesCategory = category ? entry.categories.includes(category) : false;
    if (!matchesKeyword && !matchesCategory) continue;

    // Avoid duplicating RS Components or Farnell if Findchips already returned live priced offers from them
    const norm = entry.supplier.toLowerCase().replace(/\s*\(?(uk|eu|us)\)?/g, '').trim();
    const alreadyCovered = Array.from(existingSuppliers).some((s) => {
      const sn = s.toLowerCase().replace(/\s*\(?(uk|eu|us)\)?/g, '').trim();
      return sn === norm || sn.includes(norm) || norm.includes(sn);
    });
    if (alreadyCovered && entry.supplierType === 'distributor') continue;

    const url = sanitizeHttpUrl(entry.buildUrl(query));
    offers.push({
      id: `dir-${Date.now()}-${i}`,
      supplier: entry.supplier,
      supplierType: entry.supplierType,
      productTitle: entry.productTitle(query),
      partNumber: null,
      priceText: entry.priceText,
      priceNumeric: null,
      currency: region === 'EU' ? '€' : region === 'US' ? '$' : '£',
      unitInfo: entry.unitInfo,
      stockStatus: entry.stockStatus,
      stockNote: entry.stockNote,
      url,
      notes: entry.notes,
    });
    if (url) {
      sources.push({ title: `${entry.supplier}`, url });
    }
    if (offers.length >= 5) break;
  }

  return { offers, sources };
}

let googleSearchCooldownUntil = 0;

async function tryGeminiGoogleSearchOffers(
  query: string,
  region: MaterialSearchRegion,
  targetCurrency: MaterialCurrencyCode,
  category?: string
): Promise<{
  summary: string | null;
  offers: MaterialSupplierOffer[];
  sources: GroundedSourceLink[];
}> {
  if (!process.env.GEMINI_API_KEY?.trim() || Date.now() < googleSearchCooldownUntil) {
    return { summary: null, offers: [], sources: [] };
  }
  const ai = getGeminiClient();
  const sym = currencyCodeToSymbol(targetCurrency);
  const regionHint =
    region === 'UK'
      ? 'UK suppliers priced in GBP (£) (include specialist UK battery/trade shops like BatteryStation, Small Battery Company, CPC Farnell, Rapid Electronics, RS UK, Farnell UK, Component-Shop, Powercell, and verified retailers alongside Mouser/DigiKey/TME)'
      : region === 'EU'
      ? 'EU suppliers priced in EUR (€) (include TME, Farnell EU, RS EU, Reichelt, Conrad, Mouser, DigiKey, and regional specialists)'
      : region === 'US'
      ? 'US suppliers priced in USD ($) (include DigiKey, Mouser, Newark, BatteryJunction, Arrow, and US specialists)'
      : `verified suppliers priced in ${targetCurrency} (${sym})`;

  const prompt = [
    `Search Google for the LOWEST REAL ONLINE PRICES currently available for "${query}"${category ? ` (${category})` : ''} in ${regionHint}.`,
    `Prioritize single-unit best prices in ${targetCurrency} (${sym}) from real, currently active product listings — do NOT skip cheaper specialist retailers in favor of expensive catalog distributors.`,
    'Exclude multi-cell packs (e.g. 2S1P/3S1P) unless the query asks for a pack. Never guess prices or URLs. If no online price is listed, use "Quote required".',
    'Return up to 10 best-priced verified listings sorted LOWEST PRICE FIRST as ONLY a single valid JSON object:',
    `{"summary":"1-2 sentence buying/spec overview noting the lowest real price found","items":[{"supplier":"Name","supplierType":"distributor|geotechnical_specialist|trade_retailer","productTitle":"Exact title","partNumber":"SKU or null","priceText":"e.g. ${sym}14.95 ex VAT or Quote required","priceNumeric":14.95,"currency":"${sym}","unitInfo":"Each","stockStatus":"in_stock|low_stock|check_supplier|quote_required|out_of_stock","stockNote":"Short note","url":"https://... or null","notes":"1 sentence max"}]}`,
  ].join('\n');

  try {
    const interactionPromise = ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are a geotechnical procurement price-comparison researcher. Use Google Search to locate the lowest verified real online prices in the requested currency and region. Never fabricate prices or URLs. Output strictly valid JSON.',
      input: prompt,
      tools: [{ type: 'google_search' }],
      generation_config: { thinking_level: 'low' },
    });

    const timeoutPromise = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), 8000)
    );

    const interaction = await Promise.race([
      interactionPromise.catch((err: unknown) => {
        const status = (err as { status?: number; statusCode?: number })?.status ??
          (err as { statusCode?: number })?.statusCode;
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (status === 429 || msg.includes('quota') || msg.includes('too_many_requests')) {
          googleSearchCooldownUntil = Date.now() + 5 * 60_000;
        }
        return null;
      }),
      timeoutPromise,
    ]);

    if (!interaction) {
      return { summary: null, offers: [], sources: [] };
    }

    const sourcesByUrl = new Map<string, GroundedSourceLink>();
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                const safeUrl = sanitizeHttpUrl(ann.url);
                if (safeUrl && !sourcesByUrl.has(safeUrl)) {
                  let fallbackTitle = safeUrl;
                  try {
                    fallbackTitle = new URL(safeUrl).hostname.replace(/^www\./, '');
                  } catch {
                    // ignore
                  }
                  sourcesByUrl.set(safeUrl, {
                    title: normalizeNonEmptyString(ann.title) ?? fallbackTitle,
                    url: safeUrl,
                  });
                }
              }
            }
          }
        }
      }
    }
    const sources = Array.from(sourcesByUrl.values());
    const parsed = extractJsonObjectFromText(interaction.output_text?.trim() ?? '');

    const allowedTypes = new Set<SupplierCategoryType>([
      'distributor',
      'geotechnical_specialist',
      'trade_retailer',
    ]);
    const allowedStock = new Set<StockStatusType>([
      'in_stock',
      'low_stock',
      'check_supplier',
      'quote_required',
      'out_of_stock',
    ]);

    const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
    const offers: MaterialSupplierOffer[] = [];
    for (let i = 0; i < rawItems.length; i++) {
      const entry = rawItems[i];
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const supplier = normalizeNonEmptyString(rec.supplier);
      const productTitle = normalizeNonEmptyString(rec.productTitle);
      if (!supplier || !productTitle) continue;

      const supplierType = allowedTypes.has(rec.supplierType as SupplierCategoryType)
        ? (rec.supplierType as SupplierCategoryType)
        : 'distributor';
      const stockStatus = allowedStock.has(rec.stockStatus as StockStatusType)
        ? (rec.stockStatus as StockStatusType)
        : 'check_supplier';
      const priceText = normalizeNonEmptyString(rec.priceText) ?? 'Check supplier page';
      const parsedPrice = parsePriceNumber(priceText);
      const priceNumeric = normalizeFiniteNumber(rec.priceNumeric) ?? parsedPrice.numeric;
      const currency = normalizeNonEmptyString(rec.currency) ?? parsedPrice.currency;
      const safeUrl =
        sanitizeHttpUrl(rec.url) ?? matchSourceUrlForSupplier(supplier, sources);

      offers.push({
        id: `gs-${Date.now()}-${i}`,
        supplier,
        supplierType,
        productTitle,
        partNumber: normalizeNonEmptyString(rec.partNumber),
        priceText,
        priceNumeric,
        currency,
        unitInfo: normalizeNonEmptyString(rec.unitInfo) ?? 'Each',
        stockStatus,
        stockNote: normalizeNonEmptyString(rec.stockNote) ?? 'Check supplier page',
        url: safeUrl,
        notes: normalizeNonEmptyString(rec.notes) ?? '',
      });
    }

    return {
      summary: normalizeNonEmptyString(parsed?.summary),
      offers,
      sources,
    };
  } catch {
    return { summary: null, offers: [], sources: [] };
  }
}

async function generateSpecSummaryWithGemini(
  query: string,
  region: MaterialSearchRegion,
  offers: MaterialSupplierOffer[]
): Promise<string | null> {
  if (!process.env.GEMINI_API_KEY?.trim()) return null;
  try {
    const ai = getGeminiClient();
    const pricedOffers = offers
      .filter((o) => o.priceNumeric !== null)
      .slice(0, 5)
      .map((o) => `${o.supplier}: ${o.priceText} (${o.stockNote})`)
      .join('; ');

    const interactionPromise = ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are a concise geotechnical instrumentation procurement engineer. Write 1-2 short plain-English sentences covering the key technical spec to check before ordering (e.g. terminal type, casing diameter/couplings, bag weight, IP rating) and briefly note the live distributor prices found if provided. Never invent prices.',
      input: `Material searched: "${query}" (Region: ${region}). Live distributor offers found: ${
        pricedOffers || 'Specialist quote-only suppliers listed'
      }.`,
      generation_config: { thinking_level: 'low' },
    });
    const timeoutPromise = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), 4000)
    );
    const interaction = await Promise.race([
      interactionPromise.catch(() => null),
      timeoutPromise,
    ]);
    return interaction ? normalizeNonEmptyString(interaction.output_text) : null;
  } catch {
    return null;
  }
}

async function runMaterialsSearchWithRetry(
  query: string,
  region: MaterialSearchRegion,
  category?: string
): Promise<MaterialSearchResponse> {
  const targetCurrency = regionToTargetCurrency(region);
  const { perGbp, date: fxDate } = await getLiveFxRates();

  // Run live authorized distributor feeds + Rapid Electronics UK + Gemini Google Search grounding in parallel
  const [fcRes, rapidRes, gsRes] = await Promise.all([
    fetchFindchipsLiveOffers(query, targetCurrency, perGbp),
    fetchRapidElectronicsLiveOffers(query),
    tryGeminiGoogleSearchOffers(query, region, targetCurrency, category),
  ]);

  // Combine & normalize ALL priced offers into the selected target currency
  const combinedOffers: MaterialSupplierOffer[] = [];
  const seenKeys = new Set<string>();
  const existingSuppliers = new Set<string>();

  const addOffer = (rawOffer: MaterialSupplierOffer) => {
    const offer = normalizeOfferCurrency(rawOffer, targetCurrency, perGbp);
    const dedupeKey = `${offer.supplier.toLowerCase()}::${(offer.partNumber ?? offer.productTitle).toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    existingSuppliers.add(offer.supplier);
    combinedOffers.push(offer);
  };

  if (region === 'UK') {
    for (const o of gsRes.offers) addOffer(o);
    for (const o of rapidRes.offers) addOffer(o);
    for (const o of fcRes.offers) addOffer(o);
  } else {
    for (const o of gsRes.offers) addOffer(o);
    for (const o of fcRes.offers) addOffer(o);
    for (const o of rapidRes.offers) addOffer(o);
  }

  // Add verified geotechnical specialist & regional distributor portals (honest quote/check links, never fake prices)
  const dirRes = getMatchedVerifiedDirectoryOffers(
    query,
    region,
    category,
    existingSuppliers
  );
  for (const o of dirRes.offers) addOffer(o);

  // Rank in-stock & priced live offers FIRST, sorted LOWEST CONVERTED PRICE FIRST!
  const statusRank: Record<StockStatusType, number> = {
    in_stock: 0,
    low_stock: 1,
    check_supplier: 2,
    quote_required: 3,
    out_of_stock: 4,
  };
  combinedOffers.sort((a, b) => {
    const aLivePriced = a.priceNumeric !== null && a.stockStatus !== 'out_of_stock' ? 0 : 1;
    const bLivePriced = b.priceNumeric !== null && b.stockStatus !== 'out_of_stock' ? 0 : 1;
    if (aLivePriced !== bLivePriced) return aLivePriced - bLivePriced;
    if (aLivePriced === 0 && bLivePriced === 0 && a.priceNumeric !== null && b.priceNumeric !== null) {
      if (a.priceNumeric !== b.priceNumeric) return a.priceNumeric - b.priceNumeric;
    }
    return statusRank[a.stockStatus] - statusRank[b.stockStatus];
  });

  // Merge unique verified source links
  const sourcesMap = new Map<string, GroundedSourceLink>();
  for (const s of [...gsRes.sources, ...rapidRes.sources, ...fcRes.sources, ...dirRes.sources]) {
    if (s.url && !sourcesMap.has(s.url)) {
      sourcesMap.set(s.url, s);
    }
  }
  const sources = Array.from(sourcesMap.values());

  // Generate helpful concise technical spec summary (fast gemini-helium call)
  const summary =
    gsRes.summary ??
    (await generateSpecSummaryWithGemini(query, region, combinedOffers)) ??
    (combinedOffers.length > 0
      ? `Found ${combinedOffers.length} verified supplier listing${combinedOffers.length === 1 ? '' : 's'} for "${query}" (${region}, normalized to ${targetCurrency}).`
      : `No live supplier listings matched "${query}". Try searching by exact part number (e.g. LS14500, LSH20, LS33600) or material name.`);

  return {
    query,
    region,
    targetCurrency,
    fxDate,
    summary,
    items: combinedOffers,
    sources,
    searchedAt: new Date().toISOString(),
  };
}

async function startServer() {
  const app = express();
  const ALLOWED_APP_ORIGINS = new Set([
    'app://localhost',
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'http://localhost:3000',
  ]);
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_APP_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/vw-reader/scan', async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error:
          'Photo reading is not configured because GEMINI_API_KEY is missing. Please check Settings > Secrets.',
      });
      return;
    }

    const imageDataUrl =
      req.body && typeof req.body.imageDataUrl === 'string' ? req.body.imageDataUrl.trim() : '';

    if (!imageDataUrl) {
      res.status(400).json({ error: 'Missing imageDataUrl in request body.' });
      return;
    }

    const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) {
      res.status(400).json({
        error: 'Invalid image format. Please provide a valid JPEG, PNG, or WebP photo.',
      });
      return;
    }

    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const base64Data = match[2];

    if (!ALLOWED_MIME_TYPES.has(rawMime)) {
      res.status(400).json({
        error: `Unsupported image type "${rawMime}". Use JPEG, PNG, WebP, or GIF.`,
      });
      return;
    }

    if (base64Data.length > MAX_IMAGE_BASE64_BYTES) {
      res.status(413).json({
        error: 'Photo is too large to analyze. Please use a smaller or more compressed image.',
      });
      return;
    }

    try {
      const result = await runScanWithRetry(mimeType, base64Data);
      res.json(result);
    } catch (err) {
      const { status, message } = parseErrorStatus(err);
      console.error('[vw-reader/scan] Error:', err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/strain-gauge/scan-cert', async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error:
          'Certificate reading is not configured because GEMINI_API_KEY is missing. Please check Settings > Secrets.',
      });
      return;
    }

    const fileDataUrl =
      req.body && typeof req.body.fileDataUrl === 'string' ? req.body.fileDataUrl.trim() : '';
    const hintSerialNumber =
      req.body && typeof req.body.hintSerialNumber === 'string'
        ? req.body.hintSerialNumber.trim()
        : undefined;
    const hintGaugeId =
      req.body && typeof req.body.hintGaugeId === 'string'
        ? req.body.hintGaugeId.trim()
        : undefined;

    if (!fileDataUrl) {
      res.status(400).json({ error: 'Missing fileDataUrl in request body.' });
      return;
    }

    const match = fileDataUrl.match(/^data:([a-zA-Z0-9.+/-]+);base64,(.+)$/);
    if (!match) {
      res.status(400).json({
        error: 'Invalid file format. Please upload a PDF calibration certificate or a JPEG/PNG/WebP photo.',
      });
      return;
    }

    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const base64Data = match[2];

    if (!ALLOWED_CERT_MIME_TYPES.has(rawMime)) {
      res.status(400).json({
        error: `Unsupported file type "${rawMime}". Upload a PDF, JPEG, PNG, WebP, or GIF file.`,
      });
      return;
    }

    if (base64Data.length > MAX_CERT_BASE64_BYTES) {
      res.status(413).json({
        error: 'Certificate file is too large (max ~10 MB). Please upload a smaller PDF or compressed photo.',
      });
      return;
    }

    try {
      const result = await runCertScanWithRetry(mimeType, base64Data, hintSerialNumber, hintGaugeId);
      res.json(result);
    } catch (err) {
      const { status, message } = parseErrorStatus(err);
      console.error('[strain-gauge/scan-cert] Error:', err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/materials/search', async (req: Request, res: Response) => {
    const rawQuery =
      req.body && typeof req.body.query === 'string' ? req.body.query.trim() : '';
    if (!rawQuery) {
      res.status(400).json({ error: 'Please enter a material or part name to search.' });
      return;
    }
    if (rawQuery.length > 200) {
      res.status(400).json({ error: 'Search query is too long (max 200 characters).' });
      return;
    }

    const allowedRegions = new Set(['UK', 'EU', 'US', 'Global']);
    const rawRegion =
      req.body && typeof req.body.region === 'string' ? req.body.region.trim() : 'UK';
    const region = (allowedRegions.has(rawRegion) ? rawRegion : 'UK') as MaterialSearchRegion;

    const rawCategory =
      req.body && typeof req.body.category === 'string'
        ? req.body.category.trim().slice(0, 80)
        : undefined;

    try {
      const result = await runMaterialsSearchWithRetry(rawQuery, region, rawCategory);
      res.json(result);
    } catch (err) {
      const { status, message } = parseErrorStatus(err, 'searching verified suppliers');
      console.error('[materials/search] Error:', err);
      res.status(status).json({ error: message });
    }
  });

  // Unknown API routes return JSON 404 instead of SPA HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const isProduction = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(import.meta.dirname, 'dist');
  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: { server: httpServer },
        ws: { server: httpServer },
        port: PORT,
        host: '0.0.0.0',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader(
              'Cache-Control',
              'no-cache, no-store, must-revalidate'
            );
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('*', (_req: Request, res: Response) => {
      res.status(500).send('Production build not found. Run npm run build first.');
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

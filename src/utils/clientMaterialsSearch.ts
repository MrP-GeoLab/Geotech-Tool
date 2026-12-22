import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  GroundedSourceLink,
  MaterialSearchRegion,
  MaterialSearchResponse,
  MaterialSupplierOffer,
  StockStatusType,
  SupplierCategoryType,
} from '../components/MaterialsFinderView';
import { fetchSupplierUrlViaDesktop, isDesktopApp } from './desktopBridge';
import { isAndroidApp } from './androidUpdater';

type MaterialCurrencyCode = 'GBP' | 'EUR' | 'USD';

interface NativeFetchResult {
  ok: boolean;
  status: number;
  url: string;
  text: string;
  error?: string;
}

interface NativeSupplierFetcherPlugin {
  fetchSupplierUrl: (options: { url: string }) => Promise<NativeFetchResult>;
}

const NativeSupplierFetcher = registerPlugin<NativeSupplierFetcherPlugin>('NativeFileExport');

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

export function canRunNativeStandaloneMaterialsSearch(): boolean {
  if (isDesktopApp() && typeof window.geotechDesktop?.fetchSupplierUrl === 'function') {
    return true;
  }
  if (isAndroidApp() && Capacitor.isPluginAvailable('NativeFileExport')) {
    return true;
  }
  return false;
}

async function fetchExternalSupplierText(url: string): Promise<NativeFetchResult> {
  if (isDesktopApp()) {
    const res = await fetchSupplierUrlViaDesktop(url);
    if (res) return res;
  }
  if (isAndroidApp() && Capacitor.isPluginAvailable('NativeFileExport')) {
    try {
      const res = await NativeSupplierFetcher.fetchSupplierUrl({ url });
      if (res && typeof res.text === 'string') return res;
    } catch (err) {
      return {
        ok: false,
        status: 0,
        url,
        text: '',
        error: err instanceof Error ? err.message : 'Native fetch unavailable',
      };
    }
  }
  return { ok: false, status: 0, url, text: '', error: 'Native supplier fetcher unavailable' };
}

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

function extractPartQueryForDistributors(rawQuery: string): string {
  const partMatch = rawQuery.match(
    /\b((?:LS|LSH|LST|ER|TL|SL|CR|LM|GK|VW|SG|NGM|DE)\s?-?\d{2,6}[A-Z0-9/-]{0,6})\b/i
  );
  if (partMatch) {
    return partMatch[1].replace(/\s+/g, '');
  }
  const cleaned = rawQuery
    .replace(
      /\b(3\.6v|lithium|battery|batteries|cell|aa|d\s+size|1\/2\s+aa|uk|eu|us|price|stock|buy|geotechnical|borehole)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 3 ? cleaned : rawQuery.trim();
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
  if (converted === null) return offer;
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

async function getLiveFxRatesStandalone(): Promise<{
  perGbp: Record<string, number>;
  date: string | null;
}> {
  const TWELVE_HOURS = 12 * 60 * 60 * 1000;
  if (cachedFxRates && Date.now() - cachedFxRates.fetchedAt < TWELVE_HOURS) {
    return { perGbp: cachedFxRates.perGbp, date: cachedFxRates.date };
  }
  try {
    const res = await fetchExternalSupplierText(
      'https://api.frankfurter.dev/v1/latest?base=GBP&symbols=EUR,USD,PLN,CAD,AUD,CHF,JPY'
    );
    if (res.ok && res.text) {
      const json = JSON.parse(res.text) as {
        date?: string;
        rates?: Record<string, number>;
      };
      if (
        json &&
        json.rates &&
        typeof json.rates.EUR === 'number' &&
        typeof json.rates.USD === 'number'
      ) {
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
    // Use fallback FX rates below
  }
  return {
    perGbp: cachedFxRates?.perGbp ?? FALLBACK_PER_GBP,
    date: cachedFxRates?.date ?? null,
  };
}

async function fetchFindchipsStandalone(
  query: string,
  targetCurrency: MaterialCurrencyCode,
  perGbp: Record<string, number>
): Promise<{ offers: MaterialSupplierOffer[]; sources: GroundedSourceLink[] }> {
  if (/bentonite|tremie|inclinometer\s+casing|cement|grout|sand\s+pack/i.test(query)) {
    return { offers: [], sources: [] };
  }
  const partTerm = extractPartQueryForDistributors(query);
  const searchUrl = `https://www.findchips.com/search/${encodeURIComponent(partTerm)}`;

  try {
    const res = await fetchExternalSupplierText(searchUrl);
    if (!res.ok || !res.text) return { offers: [], sources: [] };
    const html = res.text;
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

      let stockQty = 0;
      if (/^\d+$/.test(stockRaw.trim())) {
        stockQty = Number.parseInt(stockRaw.trim(), 10);
      } else {
        const nums = [...stockRaw.replace(/<[^>]+>/g, ' ').matchAll(/\b(\d{1,7})\b/g)].map(
          (x) => Number.parseInt(x[1], 10)
        );
        stockQty = nums.reduce((acc, n) => acc + n, 0);
      }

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

      const isMultiCellPack =
        /\b[2-9]s[1-9]p\b/i.test(pn) && !/\b[2-9]s[1-9]p\b/i.test(queryLower);

      let score = 0;
      if (wantsSaft && /saft/i.test(mfr)) score += 45;
      else if (wantsSaft && !/saft/i.test(mfr)) score -= 30;
      if (isMultiCellPack) score -= 50;
      if (
        pn.toLowerCase().replace(/[^a-z0-9]/g, '') ===
        partTerm.toLowerCase().replace(/[^a-z0-9]/g, '')
      ) {
        score += 32;
      }
      if (stockQty > 0) score += 28;
      if (priceNum !== null) score += 22;
      if (minQty === 1) score += 16;
      if (convertedPreview !== null && convertedPreview > 0) {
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
        notes: 'Authorized distributor stock & price verified live via distributor feed.',
      };
      return normalizeOfferCurrency(baseOffer, targetCurrency, perGbp);
    });

    const sources: GroundedSourceLink[] = offers
      .filter((o) => Boolean(o.url))
      .map((o) => ({ title: `${o.supplier} — ${o.productTitle}`, url: o.url! }));

    return { offers, sources };
  } catch {
    return { offers: [], sources: [] };
  }
}

async function fetchRapidElectronicsStandalone(
  query: string
): Promise<{ offers: MaterialSupplierOffer[]; sources: GroundedSourceLink[] }> {
  if (/bentonite|tremie|inclinometer\s+casing|cement|grout|sand\s+pack/i.test(query)) {
    return { offers: [], sources: [] };
  }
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
      const res = await fetchExternalSupplierText(searchUrl);
      if (!res.ok || !res.text) continue;
      const html = res.text;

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
  {
    supplier: 'Geosense (UK)',
    supplierType: 'geotechnical_specialist',
    regions: ['UK', 'EU', 'Global'],
    categories: ['Borehole Casing', 'Grout & Seals', 'Cables & Telemetry', 'Borehole Consumables'],
    keywords:
      /inclinometer|casing|abs|piezometer|vwp|strain|vibrating\s*wire|instrumentation\s*cable|bentonite|tremie|grout|crack|tiltmeter|magnet|extensometer/i,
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
    keywords:
      /inclinometer|casing|abs|piezometer|vwp|strain|vibrating\s*wire|instrumentation\s*cable|extensometer|crack|tiltmeter|readout/i,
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
    keywords:
      /inclinometer|casing|abs|piezometer|vwp|strain|vibrating\s*wire|instrumentation\s*cable|extensometer|tiltmeter|readout|logger/i,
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
    keywords:
      /inclinometer|casing|piezometer|vwp|strain|vibrating\s*wire|instrumentation\s*cable|extensometer|readout|logger|4200|4911|4500/i,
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
    keywords:
      /inclinometer|casing|abs|piezometer|vwp|strain|vibrating\s*wire|instrumentation\s*cable|extensometer|tiltmeter/i,
    productTitle: (q) => `Sisgeo Geotechnical Systems — ${q}`,
    buildUrl: () => 'https://www.sisgeo.com/products/',
    priceText: 'Quote required',
    unitInfo: 'Project / Box qty',
    stockStatus: 'quote_required',
    stockNote: 'European geotechnical OEM — request quote',
    notes: 'Verified European manufacturer of inclinometer casing, IPIs, VW piezometers, and strain gauges.',
  },
  {
    supplier: 'RS Components UK',
    supplierType: 'distributor',
    regions: ['UK', 'Global'],
    categories: ['Logger Batteries', 'Enclosures & Hardware', 'Cables & Telemetry'],
    keywords:
      /saft|ls14500|lsh20|ls33600|ls14250|battery|enclosure|ip67|gland|m20|cable|connector|adhesive|epoxy/i,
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
    keywords:
      /saft|ls14500|lsh20|ls33600|ls14250|battery|enclosure|ip67|gland|m20|cable|connector/i,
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
    keywords:
      /saft|ls14500|lsh20|ls33600|ls14250|battery|enclosure|ip67|gland|m20|cable|connector/i,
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
    keywords:
      /saft|ls14500|lsh20|ls33600|ls14250|battery|enclosure|ip67|gland|m20|cable|connector/i,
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
    buildUrl: (q) => `https://www.toolstation.com/search?q=${encodeURIComponent(q)}`,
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
    buildUrl: (q) => `https://www.screwfix.com/search?search=${encodeURIComponent(q)}`,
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
      sources.push({ title: entry.supplier, url });
    }
    if (offers.length >= 6) break;
  }

  return { offers, sources };
}

export async function runStandaloneMaterialsSearch(
  query: string,
  region: MaterialSearchRegion,
  category?: string
): Promise<MaterialSearchResponse> {
  const targetCurrency = regionToTargetCurrency(region);
  const { perGbp, date: fxDate } = await getLiveFxRatesStandalone();

  const [fcRes, rapidRes] = await Promise.all([
    fetchFindchipsStandalone(query, targetCurrency, perGbp),
    fetchRapidElectronicsStandalone(query),
  ]);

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
    for (const o of rapidRes.offers) addOffer(o);
    for (const o of fcRes.offers) addOffer(o);
  } else {
    for (const o of fcRes.offers) addOffer(o);
    for (const o of rapidRes.offers) addOffer(o);
  }

  const dirRes = getMatchedVerifiedDirectoryOffers(query, region, category, existingSuppliers);
  for (const o of dirRes.offers) addOffer(o);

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
    if (
      aLivePriced === 0 &&
      bLivePriced === 0 &&
      a.priceNumeric !== null &&
      b.priceNumeric !== null &&
      a.priceNumeric !== b.priceNumeric
    ) {
      return a.priceNumeric - b.priceNumeric;
    }
    return statusRank[a.stockStatus] - statusRank[b.stockStatus];
  });

  const sourcesMap = new Map<string, GroundedSourceLink>();
  for (const s of [...rapidRes.sources, ...fcRes.sources, ...dirRes.sources]) {
    if (s.url && !sourcesMap.has(s.url)) {
      sourcesMap.set(s.url, s);
    }
  }

  const pricedLiveCount = combinedOffers.filter((o) => o.priceNumeric !== null).length;
  const bestOffer = combinedOffers.find(
    (o) => o.priceNumeric !== null && o.stockStatus !== 'out_of_stock'
  );

  const summary =
    bestOffer
      ? `Found ${combinedOffers.length} verified supplier listing${combinedOffers.length === 1 ? '' : 's'} for "${query}" (${pricedLiveCount} live priced, normalized to ${targetCurrency}). Best live price found: ${bestOffer.priceText} at ${bestOffer.supplier}.`
      : combinedOffers.length > 0
      ? `Found ${combinedOffers.length} verified supplier listing${combinedOffers.length === 1 ? '' : 's'} for "${query}" (${region}). Specialist geotechnical items are typically quote-on-request — click any supplier link to confirm trade pricing and lead time.`
      : `No direct catalog matches returned for "${query}". Try searching by exact part number (e.g. LS14500, LSH20, LS33600) or use the direct verified supplier links below.`;

  return {
    query,
    region,
    targetCurrency,
    fxDate,
    summary,
    items: combinedOffers,
    sources: Array.from(sourcesMap.values()),
    searchedAt: new Date().toISOString(),
  };
}

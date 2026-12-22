import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  Globe,
  LayoutGrid,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Table2,
  Trash2,
} from 'lucide-react';
import { saveOrShareFile } from '../utils/fileExport';
import {
  canRunNativeStandaloneMaterialsSearch,
  runStandaloneMaterialsSearch,
} from '../utils/clientMaterialsSearch';

export type MaterialSearchRegion = 'UK' | 'EU' | 'US' | 'Global';
export type SupplierCategoryType =
  | 'distributor'
  | 'geotechnical_specialist'
  | 'trade_retailer';
export type StockStatusType =
  | 'in_stock'
  | 'low_stock'
  | 'check_supplier'
  | 'quote_required'
  | 'out_of_stock';

export interface MaterialSupplierOffer {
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

export interface GroundedSourceLink {
  title: string;
  url: string;
}

export interface MaterialSearchResponse {
  query: string;
  region: MaterialSearchRegion;
  targetCurrency?: 'GBP' | 'EUR' | 'USD';
  fxDate?: string | null;
  summary: string;
  items: MaterialSupplierOffer[];
  sources: GroundedSourceLink[];
  searchedAt: string;
}

export interface ReorderListItem {
  id: string;
  productTitle: string;
  supplier: string;
  partNumber: string;
  priceText: string;
  priceNumeric: number | null;
  currency: string;
  unitInfo: string;
  quantity: number;
  projectName: string;
  url: string | null;
  status: 'needed' | 'ordered';
  notes: string;
  addedAt: string;
}

interface MaterialsFinderViewProps {
  activeProjectName: string | null;
  onNotify?: (message: string) => void;
}

const REORDER_STORAGE_KEY = 'geotech_materials_reorder_v1';
const RECENT_SEARCHES_KEY = 'geotech_materials_recent_v1';
const REGION_STORAGE_KEY = 'geotech_materials_region_v1';
const API_BASE_STORAGE_KEY = 'geotech_materials_api_base_v1';

function buildDirectSupplierLinks(
  query: string,
  region: MaterialSearchRegion
): Array<{ name: string; url: string; note: string }> {
  const q = encodeURIComponent(query.trim() || 'Saft LS14500');
  const rsDomain =
    region === 'US'
      ? 'us.rs-online.com'
      : region === 'EU'
      ? 'eu.rs-online.com'
      : 'uk.rs-online.com';
  const farnellDomain =
    region === 'US'
      ? 'www.newark.com'
      : region === 'EU'
      ? 'fr.farnell.com'
      : 'uk.farnell.com';
  return [
    {
      name: 'RS Components',
      url: `https://${rsDomain}/web/c/?searchTerm=${q}`,
      note: 'Industrial distributor · live stock & pricing',
    },
    {
      name: 'Farnell / Newark',
      url: `https://${farnellDomain}/search?st=${q}`,
      note: 'Batteries, enclosures & cable glands',
    },
    {
      name: 'Mouser Electronics',
      url: `https://www.mouser.com/c/?q=${q}`,
      note: 'Global stock & datasheet links',
    },
    {
      name: 'DigiKey',
      url: `https://www.digikey.com/en/products?keywords=${q}`,
      note: 'Lithium cells & connector stock',
    },
    {
      name: 'Google Shopping',
      url: `https://www.google.com/search?tbm=shop&q=${q}`,
      note: 'Compare live prices across UK/EU/US',
    },
  ];
}

interface QuickPreset {
  label: string;
  query: string;
  category: string;
}

const QUICK_PRESETS: QuickPreset[] = [
  {
    label: 'Saft LS14500 (AA 3.6V)',
    query: 'Saft LS14500 3.6V AA lithium battery',
    category: 'Logger Batteries',
  },
  {
    label: 'Saft LSH20 (D 3.6V)',
    query: 'Saft LSH20 3.6V D lithium battery',
    category: 'Logger Batteries',
  },
  {
    label: 'Saft LS33600 (D 3.6V)',
    query: 'Saft LS33600 3.6V D lithium battery',
    category: 'Logger Batteries',
  },
  {
    label: 'Saft LS14250 (1/2 AA)',
    query: 'Saft LS14250 3.6V 1/2 AA lithium battery',
    category: 'Logger Batteries',
  },
  {
    label: '70mm ABS Inclinometer Casing',
    query: '70mm ABS inclinometer casing 3m',
    category: 'Borehole Casing',
  },
  {
    label: 'Bentonite Pellets 25kg',
    query: 'bentonite pellets 25kg borehole sealing',
    category: 'Grout & Seals',
  },
  {
    label: 'Bentonite Powder 25kg',
    query: 'bentonite powder 25kg geotechnical grout',
    category: 'Grout & Seals',
  },
  {
    label: 'Tremie Pipe 25mm',
    query: 'HDPE grout tremie pipe 25mm borehole',
    category: 'Borehole Consumables',
  },
  {
    label: 'IP67 Logger Enclosure',
    query: 'IP67 polycarbonate enclosure',
    category: 'Enclosures & Hardware',
  },
  {
    label: 'M20 Cable Glands',
    query: 'M20 cable gland',
    category: 'Enclosures & Hardware',
  },
  {
    label: 'VW Instrumentation Cable',
    query: '2 pair twisted shielded vibrating wire instrumentation cable',
    category: 'Cables & Telemetry',
  },
];

function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function loadReorderList(): ReorderListItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(REORDER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

function loadSavedRegion(): MaterialSearchRegion {
  if (typeof window === 'undefined') return 'UK';
  try {
    const val = window.localStorage.getItem(REGION_STORAGE_KEY);
    if (val === 'UK' || val === 'EU' || val === 'US' || val === 'Global') {
      return val;
    }
  } catch {
    // ignore
  }
  return 'UK';
}

function getStockBadge(status: StockStatusType): { label: string; className: string } {
  switch (status) {
    case 'in_stock':
      return {
        label: 'In Stock',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'low_stock':
      return {
        label: 'Low Stock',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'quote_required':
      return {
        label: 'Quote Required',
        className: 'bg-sky-50 text-sky-800 border-sky-200',
      };
    case 'out_of_stock':
      return {
        label: 'Out of Stock',
        className: 'bg-rose-50 text-rose-800 border-rose-200',
      };
    default:
      return {
        label: 'Check Supplier',
        className: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

function getSupplierTypeLabel(type: SupplierCategoryType): {
  label: string;
  className: string;
} {
  switch (type) {
    case 'geotechnical_specialist':
      return {
        label: 'Geotech Specialist',
        className: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      };
    case 'trade_retailer':
      return {
        label: 'Trade Supplier',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    default:
      return {
        label: 'Verified Distributor',
        className: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

function formatSearchTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function csvEscape(value: string | number | null | undefined): string {
  const s = value == null ? '' : String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function MaterialsFinderView({
  activeProjectName,
  onNotify,
}: MaterialsFinderViewProps) {
  const [activeTab, setActiveTab] = useState<'search' | 'reorder'>('search');
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState<MaterialSearchRegion>(() => loadSavedRegion());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MaterialSearchResponse | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadRecentSearches()
  );

  // Filters & view state for results
  const [supplierTypeFilter, setSupplierTypeFilter] = useState<
    'all' | SupplierCategoryType
  >('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'priced'>('all');
  const [sortBy, setSortBy] = useState<'relevance' | 'price_asc' | 'stock'>('price_asc');
  const [displayMode, setDisplayMode] = useState<'table' | 'cards'>('table');

  // Reorder list state
  const [reorderList, setReorderList] = useState<ReorderListItem[]>(() =>
    loadReorderList()
  );
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customSupplier, setCustomSupplier] = useState('');
  const [customPartNo, setCustomPartNo] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [customQty, setCustomQty] = useState('1');
  const [customNotes, setCustomNotes] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(REORDER_STORAGE_KEY, JSON.stringify(reorderList));
    } catch {
      // ignore storage errors
    }
  }, [reorderList]);

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(recentSearches));
    } catch {
      // ignore
    }
  }, [recentSearches]);

  useEffect(() => {
    try {
      window.localStorage.setItem(REGION_STORAGE_KEY, region);
    } catch {
      // ignore
    }
  }, [region]);

  const runSearch = async (
    searchText: string,
    searchRegion: MaterialSearchRegion = region,
    category?: string
  ) => {
    const cleaned = searchText.trim();
    if (!cleaned) {
      setError('Enter a material, battery model, or part number to search.');
      return;
    }

    setQuery(cleaned);
    setActiveTab('search');
    setLoading(true);
    setError(null);
    setSupplierTypeFilter('all');
    setStockFilter('all');

    try {
      let apiBase = '';
      try {
        const storedBase = window.localStorage.getItem(API_BASE_STORAGE_KEY) || '';
        const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';
        apiBase = (storedBase || envBase).trim().replace(/\/+$/, '');
      } catch {
        apiBase = '';
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error(
          'You are currently offline. Reconnect to the internet to run live supplier searches — your saved Reorder List remains available offline.'
        );
      }

      let payload: MaterialSearchResponse | null = null;

      // In standalone Windows (.exe) and Android (.apk) apps, run live distributor search
      // natively through the app's allowlisted HTTPS bridge (zero CORS, no web server needed).
      if (!apiBase && canRunNativeStandaloneMaterialsSearch()) {
        payload = await runStandaloneMaterialsSearch(cleaned, searchRegion, category);
      } else {
        const endpoint = apiBase
          ? `${apiBase}/api/materials/search`
          : '/api/materials/search';

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: cleaned,
            region: searchRegion,
            category,
          }),
        });

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          if (canRunNativeStandaloneMaterialsSearch()) {
            payload = await runStandaloneMaterialsSearch(cleaned, searchRegion, category);
          } else {
            throw new Error(
              'Live price search requires the hosted web server or the latest Windows/Android app build. Use the direct verified supplier links below to open live stock & prices in your browser.'
            );
          }
        } else {
          const serverPayload = (await response.json()) as MaterialSearchResponse & {
            error?: string;
          };
          if (!response.ok) {
            throw new Error(
              serverPayload.error || 'Could not retrieve supplier listings right now.'
            );
          }
          payload = serverPayload;
        }
      }

      if (!payload) {
        throw new Error('Could not retrieve supplier listings right now.');
      }

      setResult(payload);
      setRecentSearches((prev) => {
        const next = [
          cleaned,
          ...prev.filter((item) => item.toLowerCase() !== cleaned.toLowerCase()),
        ];
        return next.slice(0, 6);
      });
    } catch (err) {
      const rawMsg =
        err instanceof Error ? err.message : '';
      const friendly =
        /failed to fetch|networkerror|load failed|unexpected token/i.test(rawMsg)
          ? 'Could not reach supplier servers right now (offline or blocked network). Use the direct supplier links below to check real prices and stock in your browser.'
          : rawMsg || 'Supplier search failed. Check your connection and try again.';
      setError(friendly);
    } finally {
      setLoading(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query, region);
  };

  const filteredItems = useMemo(() => {
    if (!result) return [];
    let list = [...result.items];

    if (supplierTypeFilter !== 'all') {
      list = list.filter((item) => item.supplierType === supplierTypeFilter);
    }

    if (stockFilter === 'in_stock') {
      list = list.filter(
        (item) => item.stockStatus === 'in_stock' || item.stockStatus === 'low_stock'
      );
    } else if (stockFilter === 'priced') {
      list = list.filter((item) => item.priceNumeric !== null);
    }

    if (sortBy === 'price_asc') {
      list.sort((a, b) => {
        if (a.priceNumeric === null && b.priceNumeric === null) return 0;
        if (a.priceNumeric === null) return 1;
        if (b.priceNumeric === null) return -1;
        return a.priceNumeric - b.priceNumeric;
      });
    } else if (sortBy === 'stock') {
      const rank: Record<StockStatusType, number> = {
        in_stock: 0,
        low_stock: 1,
        check_supplier: 2,
        quote_required: 3,
        out_of_stock: 4,
      };
      list.sort((a, b) => rank[a.stockStatus] - rank[b.stockStatus]);
    }

    return list;
  }, [result, supplierTypeFilter, stockFilter, sortBy]);

  const isOfferInReorder = (offer: MaterialSupplierOffer): boolean => {
    return reorderList.some(
      (r) =>
        r.supplier.toLowerCase() === offer.supplier.toLowerCase() &&
        r.productTitle.toLowerCase() === offer.productTitle.toLowerCase()
    );
  };

  const handleAddOfferToReorder = (offer: MaterialSupplierOffer) => {
    if (isOfferInReorder(offer)) {
      onNotify?.(`${offer.productTitle} is already in your Reorder List`);
      return;
    }

    const item: ReorderListItem = {
      id: `ro-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      productTitle: offer.productTitle,
      supplier: offer.supplier,
      partNumber: offer.partNumber ?? '',
      priceText: offer.priceText,
      priceNumeric: offer.priceNumeric,
      currency: offer.currency ?? (region === 'EU' ? '€' : region === 'US' ? '$' : '£'),
      unitInfo: offer.unitInfo,
      quantity: 1,
      projectName: activeProjectName ?? 'General Stock',
      url: safeExternalUrl(offer.url),
      status: 'needed',
      notes: offer.notes,
      addedAt: new Date().toISOString(),
    };

    setReorderList((prev) => [item, ...prev]);
    onNotify?.(`Added "${offer.productTitle}" (${offer.supplier}) to Reorder List`);
  };

  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim()) return;
    const qtyNum = Math.max(1, Number.parseInt(customQty, 10) || 1);
    const cleanedPrice = customPrice.trim();
    const numericMatch = cleanedPrice.replace(/,/g, '').match(/(\d+(?:\.\d{1,2})?)/);
    const priceNum = numericMatch ? Number(numericMatch[1]) : null;
    const currency =
      cleanedPrice.includes('€')
        ? '€'
        : cleanedPrice.includes('$')
        ? '$'
        : region === 'EU'
        ? '€'
        : region === 'US'
        ? '$'
        : '£';

    const newItem: ReorderListItem = {
      id: `ro-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      productTitle: customTitle.trim(),
      supplier: customSupplier.trim() || 'Preferred Supplier',
      partNumber: customPartNo.trim(),
      priceText: cleanedPrice || 'TBC',
      priceNumeric: Number.isFinite(priceNum) ? priceNum : null,
      currency,
      unitInfo: 'Each',
      quantity: qtyNum,
      projectName: activeProjectName ?? 'General Stock',
      url: null,
      status: 'needed',
      notes: customNotes.trim(),
      addedAt: new Date().toISOString(),
    };

    setReorderList((prev) => [newItem, ...prev]);
    setCustomTitle('');
    setCustomSupplier('');
    setCustomPartNo('');
    setCustomPrice('');
    setCustomQty('1');
    setCustomNotes('');
    setShowCustomForm(false);
    onNotify?.(`Added "${newItem.productTitle}" to Reorder List`);
  };

  const handleUpdateReorderQty = (id: string, delta: number) => {
    setReorderList((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, quantity: Math.max(1, item.quantity + delta) }
          : item
      )
    );
  };

  const handleToggleReorderStatus = (id: string) => {
    setReorderList((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, status: item.status === 'needed' ? 'ordered' : 'needed' }
          : item
      )
    );
  };

  const handleRemoveReorderItem = (id: string) => {
    setReorderList((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearOrdered = () => {
    setReorderList((prev) => prev.filter((item) => item.status !== 'ordered'));
    onNotify?.('Cleared ordered items from Reorder List');
  };

  const reorderSummary = useMemo(() => {
    const neededCount = reorderList.filter((i) => i.status === 'needed').length;
    const orderedCount = reorderList.filter((i) => i.status === 'ordered').length;
    const totalsByCurrency = new Map<string, number>();
    for (const item of reorderList) {
      if (item.status === 'needed' && item.priceNumeric !== null) {
        const cur = item.currency || '£';
        totalsByCurrency.set(
          cur,
          (totalsByCurrency.get(cur) ?? 0) + item.priceNumeric * item.quantity
        );
      }
    }
    const estText =
      totalsByCurrency.size === 0
        ? '—'
        : Array.from(totalsByCurrency.entries())
            .map(([cur, val]) => `${cur}${val.toFixed(2)}`)
            .join(' + ');
    return { neededCount, orderedCount, estText };
  }, [reorderList]);

  const handleCopyReorderList = async () => {
    if (reorderList.length === 0) return;
    const lines = [
      'GEOTECHNICAL MATERIALS REORDER LIST',
      `Generated: ${new Date().toLocaleDateString()}`,
      '',
      ...reorderList.map((item, idx) => {
        const part = item.partNumber ? ` | Part: ${item.partNumber}` : '';
        const link = item.url ? ` | ${item.url}` : '';
        return `${idx + 1}. [${item.status.toUpperCase()}] ${item.quantity}x ${item.productTitle} — ${item.supplier}${part} | Est: ${item.priceText} (${item.unitInfo}) | Project: ${item.projectName}${link}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedId(true);
      onNotify?.('Reorder list copied to clipboard');
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      onNotify?.('Could not access clipboard. Use Export CSV instead.');
    }
  };

  const handleExportReorderCsv = () => {
    if (reorderList.length === 0) return;
    const headers = [
      'Status',
      'Project',
      'Quantity',
      'Product',
      'Supplier',
      'Part Number',
      'Listed Price',
      'Unit',
      'Notes',
      'Supplier URL',
    ];
    const rows = reorderList.map((item) =>
      [
        item.status,
        item.projectName,
        item.quantity,
        item.productTitle,
        item.supplier,
        item.partNumber,
        item.priceText,
        item.unitInfo,
        item.notes,
        item.url ?? '',
      ]
        .map(csvEscape)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const filename = `materials-reorder-${new Date().toISOString().slice(0, 10)}.csv`;
    void saveOrShareFile(csv, filename, 'text/csv;charset=utf-8', {
      category: 'other',
    }).then((res) => {
      onNotify?.(res.message);
    });
  };

  const pricedCount = result?.items.filter((i) => i.priceNumeric !== null).length ?? 0;
  const inStockCount =
    result?.items.filter(
      (i) => i.stockStatus === 'in_stock' || i.stockStatus === 'low_stock'
    ).length ?? 0;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header & Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Materials &amp; Suppliers
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Find Saft batteries, borehole casing, bentonite, and instrumentation parts from verified suppliers.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('search')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-colors ${
              activeTab === 'search'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Find Materials</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reorder')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-colors ${
              activeTab === 'reorder'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <ShoppingCart className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Reorder List</span>
            <span
              className={`rounded-md px-1.5 py-0.5 font-mono text-xs font-bold leading-none ${
                activeTab === 'reorder'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {reorderList.length}
            </span>
          </button>
        </div>
      </div>

      {activeTab === 'search' ? (
        <>
          {/* Search Bar & Quick Presets */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col md:flex-row gap-2.5"
            >
              <div className="relative flex-1 min-w-0">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Saft LS14500, LSH20, 70mm ABS casing, bentonite pellets 25kg..."
                  aria-label="Material or part number search"
                  className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div className="flex gap-2">
                <div className="relative">
                  <Globe
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
                    aria-hidden="true"
                  />
                  <select
                    aria-label="Supplier region"
                    value={region}
                    onChange={(e) => setRegion(e.target.value as MaterialSearchRegion)}
                    className="min-h-[46px] rounded-xl border border-slate-300 bg-white pl-9 pr-8 text-sm font-semibold text-slate-800 focus:border-sky-600 focus:outline-none"
                  >
                    <option value="UK">UK (£ GBP)</option>
                    <option value="EU">EU (€ EUR)</option>
                    <option value="US">US ($ USD)</option>
                    <option value="Global">Global</option>
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 md:flex-none inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-sky-700 disabled:bg-slate-400 whitespace-nowrap"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Searching…</span>
                    </>
                  ) : (
                    <>
                      <Search className="w-4 h-4" aria-hidden="true" />
                      <span>Search Suppliers</span>
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Quick 1-Tap Presets */}
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Common Site Materials (Tap to Search)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PRESETS.map((preset) => {
                  const isActive =
                    result?.query.toLowerCase() === preset.query.toLowerCase();
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={loading}
                      onClick={() => void runSearch(preset.query, region, preset.category)}
                      className={`min-h-[36px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                        isActive
                          ? 'border-sky-600 bg-sky-50 text-sky-900'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-900'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {recentSearches.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                <span className="text-xs font-semibold text-slate-400 mr-1">
                  Recent:
                </span>
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    disabled={loading}
                    onClick={() => void runSearch(term, region)}
                    className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  >
                    {term}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Error State with Direct Verified Supplier Fallback (Windows / Android / Offline friendly) */}
          {error && (
            <div className="space-y-3">
              <div
                role="alert"
                className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 text-sm text-amber-950">
                  <AlertCircle
                    className="w-5 h-5 text-amber-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{error}</span>
                </div>
                {query.trim() && (
                  <button
                    type="button"
                    onClick={() => void runSearch(query, region)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Open Direct Verified Supplier Search ({region})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {buildDirectSupplierLinks(query, region).map((sup) => (
                    <a
                      key={sup.name}
                      href={sup.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 hover:border-sky-500 hover:bg-sky-50 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {sup.name}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {sup.note}
                        </div>
                      </div>
                      <ExternalLink
                        className="w-4 h-4 text-sky-700 shrink-0"
                        aria-hidden="true"
                      />
                    </a>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Loading State */}
          {loading && (
            <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center space-y-3">
              <Loader2
                className="w-8 h-8 text-sky-600 animate-spin mx-auto"
                aria-hidden="true"
              />
              <div className="text-base font-bold text-slate-900">
                Checking verified suppliers for &ldquo;{query}&rdquo;…
              </div>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Looking up live supplier pages, published prices, part numbers, and stock notes for {region}.
              </p>
            </div>
          )}

          {/* Empty Initial State */}
          {!loading && !result && !error && (
            <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center space-y-3">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-sky-50 text-sky-700 border border-sky-200">
                <Package className="w-6 h-6" aria-hidden="true" />
              </div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Search verified suppliers in one place
              </h2>
              <p className="text-sm text-slate-600 max-w-lg mx-auto">
                Tap any quick material preset above (like <strong>Saft LS14500</strong> or{' '}
                <strong>Bentonite Pellets</strong>) or type a specific part number to compare live distributor listings, pricing, and availability.
              </p>
            </div>
          )}

          {/* Search Results */}
          {!loading && result && (
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-sky-800">
                      Live Web Results · {result.region}
                    </span>
                    <span className="text-xs text-slate-500 font-mono">
                      Updated {formatSearchTime(result.searchedAt)}
                    </span>
                  </div>
                  <p className="text-sm text-slate-800 leading-relaxed">
                    {result.summary}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-center">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Suppliers
                    </div>
                    <div className="text-base font-mono font-bold text-slate-900">
                      {result.items.length}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-center">
                    <div className="text-[11px] font-semibold text-slate-500">
                      In Stock
                    </div>
                    <div className="text-base font-mono font-bold text-emerald-700">
                      {inStockCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-center">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Priced
                    </div>
                    <div className="text-base font-mono font-bold text-sky-700">
                      {pricedCount}
                    </div>
                  </div>
                </div>
              </div>

              {/* Filter & Sort Controls */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter by supplier type"
                    value={supplierTypeFilter}
                    onChange={(e) =>
                      setSupplierTypeFilter(
                        e.target.value as 'all' | SupplierCategoryType
                      )
                    }
                    className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 focus:border-sky-600 focus:outline-none"
                  >
                    <option value="all">All Suppliers</option>
                    <option value="distributor">Verified Distributors</option>
                    <option value="geotechnical_specialist">Geotech Specialists</option>
                    <option value="trade_retailer">Trade Suppliers</option>
                  </select>

                  <select
                    aria-label="Filter by availability"
                    value={stockFilter}
                    onChange={(e) =>
                      setStockFilter(
                        e.target.value as 'all' | 'in_stock' | 'priced'
                      )
                    }
                    className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 focus:border-sky-600 focus:outline-none"
                  >
                    <option value="all">All Stock Statuses</option>
                    <option value="in_stock">In Stock / Low Stock Only</option>
                    <option value="priced">Published Price Only</option>
                  </select>

                  <select
                    aria-label="Sort results"
                    value={sortBy}
                    onChange={(e) =>
                      setSortBy(
                        e.target.value as 'relevance' | 'price_asc' | 'stock'
                      )
                    }
                    className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 focus:border-sky-600 focus:outline-none"
                  >
                    <option value="relevance">Sort: Best Match</option>
                    <option value="price_asc">Sort: Lowest Price</option>
                    <option value="stock">Sort: In Stock First</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {result.targetCurrency && (
                    <span
                      className="inline-flex min-h-[38px] items-center rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-[11px] font-bold text-sky-900"
                      title={
                        result.fxDate
                          ? `Converted using ECB daily rates (${result.fxDate})`
                          : 'Normalized to selected currency'
                      }
                    >
                      {result.targetCurrency}
                      {result.fxDate ? ` · FX ${result.fxDate}` : ''}
                    </span>
                  )}

                  <a
                    href={`https://www.google.com/search?tbm=shop&q=${encodeURIComponent(
                      result.query
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-sky-400 hover:bg-sky-50"
                    title="Compare live retail prices on Google Shopping"
                  >
                    <span>Google Shopping</span>
                    <ExternalLink className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                  </a>

                  <button
                    type="button"
                    onClick={() => void runSearch(result.query, region)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    title="Refresh live search"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Refresh</span>
                  </button>

                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    <button
                      type="button"
                      onClick={() => setDisplayMode('table')}
                      aria-label="Table view"
                      className={`inline-flex min-h-[34px] items-center gap-1 rounded-md px-2.5 text-xs font-semibold ${
                        displayMode === 'table'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Table</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDisplayMode('cards')}
                      aria-label="Card view"
                      className={`inline-flex min-h-[34px] items-center gap-1 rounded-md px-2.5 text-xs font-semibold ${
                        displayMode === 'cards'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Cards</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Offers Display */}
              {filteredItems.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-800">
                    No listings match the current filters.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSupplierTypeFilter('all');
                      setStockFilter('all');
                    }}
                    className="text-xs font-semibold text-sky-700 hover:underline"
                  >
                    Reset filters
                  </button>
                </div>
              ) : displayMode === 'table' ? (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                      <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-4 py-3">Supplier</th>
                          <th className="px-4 py-3">Product &amp; Part No.</th>
                          <th className="px-4 py-3 whitespace-nowrap">Listed Price</th>
                          <th className="px-4 py-3 whitespace-nowrap">Stock / Availability</th>
                          <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredItems.map((offer) => {
                          const stockBadge = getStockBadge(offer.stockStatus);
                          const typeBadge = getSupplierTypeLabel(offer.supplierType);
                          const safeUrl = safeExternalUrl(offer.url);
                          const added = isOfferInReorder(offer);

                          return (
                            <tr key={offer.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3.5 align-top whitespace-nowrap">
                                <div className="font-bold text-slate-900">
                                  {offer.supplier}
                                </div>
                                <span
                                  className={`mt-1 inline-block rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${typeBadge.className}`}
                                >
                                  {typeBadge.label}
                                </span>
                              </td>

                              <td className="px-4 py-3.5 align-top min-w-[240px] max-w-[380px]">
                                <div className="font-semibold text-slate-900 leading-snug">
                                  {offer.productTitle}
                                </div>
                                {offer.partNumber && (
                                  <div className="mt-1 text-xs font-mono text-slate-600">
                                    Part / SKU:{' '}
                                    <span className="font-semibold text-slate-800">
                                      {offer.partNumber}
                                    </span>
                                  </div>
                                )}
                                {offer.notes && (
                                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                                    {offer.notes}
                                  </p>
                                )}
                              </td>

                              <td className="px-4 py-3.5 align-top whitespace-nowrap">
                                <div className="font-mono tabular-nums font-bold text-slate-900">
                                  {offer.priceText}
                                </div>
                                {offer.originalPriceText && (
                                  <div className="text-[11px] font-mono text-slate-400">
                                    orig. {offer.originalPriceText}
                                  </div>
                                )}
                                <div className="text-xs text-slate-500 mt-0.5">
                                  {offer.unitInfo}
                                </div>
                              </td>

                              <td className="px-4 py-3.5 align-top min-w-[165px]">
                                <span
                                  className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${stockBadge.className}`}
                                >
                                  {stockBadge.label}
                                </span>
                                <div className="mt-1 text-xs text-slate-600 leading-snug">
                                  {offer.stockNote}
                                </div>
                              </td>

                              <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                                <div className="inline-flex flex-col sm:flex-row items-end sm:items-center justify-end gap-1.5">
                                  {safeUrl && (
                                    <a
                                      href={safeUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                                    >
                                      <span>Supplier Page</span>
                                      <ExternalLink
                                        className="w-3.5 h-3.5 text-slate-500"
                                        aria-hidden="true"
                                      />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleAddOfferToReorder(offer)}
                                    className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs font-semibold transition-colors ${
                                      added
                                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                                        : 'bg-sky-600 text-white hover:bg-sky-700'
                                    }`}
                                  >
                                    {added ? (
                                      <>
                                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>In List</span>
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Reorder</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredItems.map((offer) => {
                    const stockBadge = getStockBadge(offer.stockStatus);
                    const typeBadge = getSupplierTypeLabel(offer.supplierType);
                    const safeUrl = safeExternalUrl(offer.url);
                    const added = isOfferInReorder(offer);

                    return (
                      <div
                        key={offer.id}
                        className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-bold text-slate-900">
                                {offer.supplier}
                              </div>
                              <span
                                className={`mt-1 inline-block rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${typeBadge.className}`}
                              >
                                {typeBadge.label}
                              </span>
                            </div>
                            <span
                              className={`rounded-md border px-2 py-0.5 text-xs font-semibold shrink-0 ${stockBadge.className}`}
                            >
                              {stockBadge.label}
                            </span>
                          </div>

                          <div className="text-sm font-semibold text-slate-900 leading-snug">
                            {offer.productTitle}
                          </div>

                          {offer.partNumber && (
                            <div className="text-xs font-mono text-slate-600">
                              SKU: <span className="font-semibold">{offer.partNumber}</span>
                            </div>
                          )}

                          <div className="flex items-baseline justify-between gap-2 rounded-lg bg-slate-50 border border-slate-100 px-3 py-2">
                            <div>
                              <span className="text-base font-mono tabular-nums font-bold text-slate-900">
                                {offer.priceText}
                              </span>
                              {offer.originalPriceText && (
                                <span className="ml-2 text-[11px] font-mono text-slate-400">
                                  orig. {offer.originalPriceText}
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-medium text-slate-500">
                              {offer.unitInfo}
                            </span>
                          </div>

                          <p className="text-xs text-slate-600">{offer.stockNote}</p>
                          {offer.notes && (
                            <p className="text-xs text-slate-500">{offer.notes}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                          {safeUrl && (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                            >
                              <span>Open Supplier Page</span>
                              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleAddOfferToReorder(offer)}
                            className={`flex-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${
                              added
                                ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'bg-sky-600 text-white hover:bg-sky-700'
                            }`}
                          >
                            {added ? (
                              <>
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Added to List</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Add to Reorder</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Grounded Web Source Links */}
              {result.sources.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Verified Web Sources ({result.sources.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {result.sources.map((src) => {
                      const valid = safeExternalUrl(src.url);
                      if (!valid) return null;
                      return (
                        <a
                          key={valid}
                          href={valid}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-sky-800 hover:border-sky-300 hover:bg-sky-50 max-w-xs"
                        >
                          <span className="truncate">{src.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Verification Disclaimer */}
              <p className="text-xs text-slate-500 px-1">
                Prices and stock notes come from live web listings found at search time. Always confirm current stock, VAT, delivery lead time, and final pricing directly on the supplier&apos;s website before raising a purchase order.
              </p>
            </div>
          )}
        </>
      ) : (
        /* Reorder List Tab */
        <div className="space-y-4">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">Items Needed</div>
              <div className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-900">
                {reorderSummary.neededCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">Marked Ordered</div>
              <div className="mt-1 text-xl font-mono tabular-nums font-bold text-emerald-700">
                {reorderSummary.orderedCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">
                Est. Needed Total
              </div>
              <div className="mt-1 text-lg sm:text-xl font-mono tabular-nums font-bold text-sky-700 truncate">
                {reorderSummary.estText}
              </div>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowCustomForm((v) => !v)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add Custom Item</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {reorderSummary.orderedCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearOrdered}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <span>Clear Ordered</span>
                </button>
              )}
              <button
                type="button"
                disabled={reorderList.length === 0}
                onClick={() => void handleCopyReorderList()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
              >
                {copiedId ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="w-4 h-4" aria-hidden="true" />
                    <span>Copy Order List</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={reorderList.length === 0}
                onClick={handleExportReorderCsv}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {/* Add Custom Item Form */}
          {showCustomForm && (
            <form
              onSubmit={handleAddCustomItem}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="text-sm font-bold text-slate-900">
                Add Custom Site Material
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Material / Item name *"
                  className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                />
                <input
                  type="text"
                  value={customSupplier}
                  onChange={(e) => setCustomSupplier(e.target.value)}
                  placeholder="Supplier (e.g. RS, Marton)"
                  className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                />
                <input
                  type="text"
                  value={customPartNo}
                  onChange={(e) => setCustomPartNo(e.target.value)}
                  placeholder="Part / SKU (optional)"
                  className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={customPrice}
                    onChange={(e) => setCustomPrice(e.target.value)}
                    placeholder="Price (e.g. £9.50)"
                    className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                  />
                  <input
                    type="number"
                    min={1}
                    value={customQty}
                    onChange={(e) => setCustomQty(e.target.value)}
                    placeholder="Qty"
                    className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 justify-between">
                <input
                  type="text"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="Delivery or spec notes (optional)"
                  className="flex-1 min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCustomForm(false)}
                    className="min-h-[42px] rounded-lg px-3.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[42px] rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
                  >
                    Save Item
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Reorder List Table */}
          {reorderList.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center space-y-3">
              <ShoppingCart
                className="w-8 h-8 text-slate-300 mx-auto"
                aria-hidden="true"
              />
              <h2 className="text-base font-bold text-slate-900">
                Your Reorder List is empty
              </h2>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Search for materials in Find Materials and click <strong>+ Reorder</strong>, or add custom site consumables above.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('search')}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
              >
                <Search className="w-4 h-4" aria-hidden="true" />
                <span>Search Suppliers</span>
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Material &amp; Supplier</th>
                      <th className="px-4 py-3">Project</th>
                      <th className="px-4 py-3 text-center">Qty</th>
                      <th className="px-4 py-3 whitespace-nowrap">Est. Unit Price</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reorderList.map((item) => {
                      const validUrl = safeExternalUrl(item.url);
                      return (
                        <tr
                          key={item.id}
                          className={
                            item.status === 'ordered'
                              ? 'bg-slate-50/70 opacity-75'
                              : 'hover:bg-slate-50/50'
                          }
                        >
                          <td className="px-4 py-3 align-middle whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleToggleReorderStatus(item.id)}
                              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${
                                item.status === 'ordered'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  : 'border-amber-200 bg-amber-50 text-amber-800'
                              }`}
                            >
                              {item.status === 'ordered' ? (
                                <>
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Ordered</span>
                                </>
                              ) : (
                                <span>Needed</span>
                              )}
                            </button>
                          </td>

                          <td className="px-4 py-3 align-middle min-w-[220px]">
                            <div
                              className={`font-semibold text-slate-900 ${
                                item.status === 'ordered' ? 'line-through' : ''
                              }`}
                            >
                              {item.productTitle}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              {item.supplier}
                              {item.partNumber && (
                                <span className="ml-2 font-mono text-slate-500">
                                  SKU: {item.partNumber}
                                </span>
                              )}
                            </div>
                            {item.notes && (
                              <div className="text-xs text-slate-500 mt-0.5">
                                {item.notes}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3 align-middle whitespace-nowrap text-xs font-medium text-slate-700">
                            {item.projectName}
                          </td>

                          <td className="px-4 py-3 align-middle whitespace-nowrap">
                            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                              <button
                                type="button"
                                aria-label="Decrease quantity"
                                onClick={() => handleUpdateReorderQty(item.id, -1)}
                                className="min-h-[34px] min-w-[32px] text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-l-lg"
                              >
                                −
                              </button>
                              <span className="px-2.5 font-mono text-sm font-bold text-slate-900">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                aria-label="Increase quantity"
                                onClick={() => handleUpdateReorderQty(item.id, 1)}
                                className="min-h-[34px] min-w-[32px] text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-r-lg"
                              >
                                +
                              </button>
                            </div>
                          </td>

                          <td className="px-4 py-3 align-middle whitespace-nowrap">
                            <div className="font-mono text-sm font-bold text-slate-900">
                              {item.priceText}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {item.unitInfo}
                            </div>
                          </td>

                          <td className="px-4 py-3 align-middle text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {validUrl && (
                                <a
                                  href={validUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                                >
                                  <span>Buy</span>
                                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                </a>
                              )}
                              <button
                                type="button"
                                aria-label={`Remove ${item.productTitle}`}
                                onClick={() => handleRemoveReorderItem(item.id)}
                                className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

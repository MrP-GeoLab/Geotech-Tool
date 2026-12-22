import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateTimeShort } from '../utils/calculations';
import { saveOrShareFile } from '../utils/fileExport';
import {
  clearArchivedReports,
  deleteArchivedReport,
  getArchivedReportById,
  listArchivedReports,
  StoredReportCategory,
  StoredReportMeta,
  subscribeReportsArchive,
} from '../utils/reportsDb';

interface SavedReportsViewProps {
  onNotify: (message: string) => void;
}

const CATEGORY_OPTIONS: Array<{
  id: 'all' | StoredReportCategory;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'shift_report', label: 'Shift Reports' },
  { id: 'vwp_report', label: 'VWP Reports' },
  { id: 'magex_report', label: 'MagEx Reports' },
  { id: 'inclinometer_report', label: 'Inclinometers' },
  { id: 'strain_gauge_report', label: 'Strain Gauges' },
  { id: 'schematic', label: 'Schematics' },
  { id: 'graph', label: 'Graphs' },
  { id: 'excel', label: 'Excel / CSV' },
  { id: 'backup', label: 'Backups' },
];

const CATEGORY_LABELS: Record<StoredReportCategory, string> = {
  shift_report: 'Shift Report',
  vwp_report: 'VWP Report',
  magex_report: 'MagEx Report',
  inclinometer_report: 'Inclinometer Report',
  strain_gauge_report: 'Strain Gauge Report',
  schematic: 'Schematic',
  graph: 'Graph',
  excel: 'Excel / CSV',
  backup: 'JSON Backup',
  other: 'Export',
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function getFileExtensionBadge(filename: string): string {
  const parts = filename.split('.');
  if (parts.length < 2) return 'FILE';
  return parts[parts.length - 1].toUpperCase();
}

export function SavedReportsView({ onNotify }: SavedReportsViewProps) {
  const [reports, setReports] = useState<StoredReportMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<
    'all' | StoredReportCategory
  >('all');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [previewState, setPreviewState] = useState<{
    meta: StoredReportMeta;
    url: string;
    kind: 'image' | 'pdf';
  } | null>(null);

  const refreshList = async () => {
    const items = await listArchivedReports();
    setReports(items);
    setLoading(false);
  };

  useEffect(() => {
    void refreshList();
    return subscribeReportsArchive(() => {
      void refreshList();
    });
  }, []);

  useEffect(() => {
    return () => {
      if (previewState?.url) {
        URL.revokeObjectURL(previewState.url);
      }
    };
  }, [previewState]);

  const totalBytes = useMemo(
    () => reports.reduce((sum, item) => sum + (item.sizeBytes || 0), 0),
    [reports]
  );

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((item) => {
      if (activeCategory !== 'all' && item.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.filename,
        item.projectName ?? '',
        item.boreholeName ?? '',
        CATEGORY_LABELS[item.category],
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [reports, activeCategory, searchQuery]);

  const canPreview = (meta: StoredReportMeta) =>
    meta.mimeType === 'application/pdf' ||
    meta.mimeType.startsWith('image/') ||
    meta.filename.toLowerCase().endsWith('.pdf') ||
    meta.filename.toLowerCase().endsWith('.png');

  const handlePreview = async (meta: StoredReportMeta) => {
    setBusyId(meta.id);
    try {
      const record = await getArchivedReportById(meta.id);
      if (!record) {
        onNotify('Could not load saved file from device archive.');
        return;
      }
      const blob = new Blob([record.data], { type: record.mimeType });
      const url = URL.createObjectURL(blob);
      const isImage =
        record.mimeType.startsWith('image/') ||
        record.filename.toLowerCase().endsWith('.png');
      setPreviewState((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return {
          meta,
          url,
          kind: isImage ? 'image' : 'pdf',
        };
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveOrShare = async (meta: StoredReportMeta) => {
    setBusyId(meta.id);
    try {
      const record = await getArchivedReportById(meta.id);
      if (!record) {
        onNotify('Could not load saved file from device archive.');
        return;
      }
      const res = await saveOrShareFile(
        new Uint8Array(record.data),
        record.filename,
        record.mimeType,
        { skipArchive: true, skipPrompt: true }
      );
      onNotify(res.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (meta: StoredReportMeta) => {
    await deleteArchivedReport(meta.id);
    setConfirmDeleteId(null);
    if (previewState?.meta.id === meta.id) {
      setPreviewState(null);
    }
    onNotify(`Deleted ${meta.filename} from Saved Reports`);
  };

  const handleClearAll = async () => {
    await clearArchivedReports();
    setConfirmClearAll(false);
    setPreviewState(null);
    onNotify('Cleared Saved Reports archive');
  };

  const renderIcon = (meta: StoredReportMeta) => {
    if (meta.mimeType.startsWith('image/') || meta.category === 'schematic') {
      return <ImageIcon className="w-5 h-5 text-sky-700" aria-hidden="true" />;
    }
    if (meta.category === 'excel') {
      return (
        <FileSpreadsheet
          className="w-5 h-5 text-emerald-700"
          aria-hidden="true"
        />
      );
    }
    return <FileText className="w-5 h-5 text-slate-700" aria-hidden="true" />;
  };

  return (
    <div className="space-y-4">
      {/* Header & Search */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
              <Archive className="w-6 h-6 text-sky-700 shrink-0" aria-hidden="true" />
              <span>Saved Reports Archive</span>
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Every saved Shift Report and exported PDF, Word, Schematic, Graph, and Excel file is stored locally offline in IndexedDB for instant access.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-mono font-semibold text-slate-700">
              {reports.length} file{reports.length === 1 ? '' : 's'} ·{' '}
              {formatBytes(totalBytes)}
            </span>
            {reports.length > 0 &&
              (!confirmClearAll ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="min-h-[38px] rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                >
                  Clear All
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClearAll()}
                    className="min-h-[38px] rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    Confirm Clear
                  </button>
                </div>
              ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by file name, project, or borehole..."
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORY_OPTIONS.map((cat) => {
            const active = activeCategory === cat.id;
            const count =
              cat.id === 'all'
                ? reports.length
                : reports.filter((r) => r.category === cat.id).length;
            if (cat.id !== 'all' && count === 0) return null;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`min-h-[36px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-sky-600 bg-sky-50 text-sky-900'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>
      </section>

      {/* Report List */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        {loading ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            Loading saved reports…
          </p>
        ) : filteredReports.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <Archive
              className="w-10 h-10 text-slate-300 mx-auto"
              aria-hidden="true"
            />
            <h2 className="text-base font-semibold text-slate-800">
              {reports.length === 0
                ? 'No saved reports archived yet'
                : 'No reports match your filter'}
            </h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              {reports.length === 0
                ? 'Whenever you tap Save Shift Report or export a PDF, Word (.docx), Schematic, Graph, or Excel file, a copy is automatically stored here.'
                : 'Try clearing the search box or choosing "All" above.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredReports.map((meta) => {
              const ext = getFileExtensionBadge(meta.filename);
              const isBusy = busyId === meta.id;
              return (
                <div
                  key={meta.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white">
                      {renderIcon(meta)}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-900 break-all">
                          {meta.filename}
                        </span>
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-mono font-bold text-slate-700">
                          {ext}
                        </span>
                        <span className="rounded bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                          {CATEGORY_LABELS[meta.category]}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600 font-mono">
                        <span>{formatDateTimeShort(meta.createdAt)}</span>
                        <span>{formatBytes(meta.sizeBytes)}</span>
                        {meta.projectName && (
                          <span className="font-sans text-slate-700">
                            Project: <strong>{meta.projectName}</strong>
                          </span>
                        )}
                        {meta.boreholeName && (
                          <span className="font-sans text-slate-700">
                            BH: <strong>{meta.boreholeName}</strong>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canPreview(meta) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handlePreview(meta)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <Eye className="w-4 h-4" aria-hidden="true" />
                        <span>Preview</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSaveOrShare(meta)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <FileDown className="w-4 h-4" aria-hidden="true" />
                      <span>Save / Share</span>
                    </button>

                    {confirmDeleteId === meta.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-600"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(meta)}
                          className="min-h-[40px] rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700"
                        >
                          Delete
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(meta.id)}
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
                        aria-label={`Delete ${meta.filename}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Preview Modal */}
      {previewState && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/75 p-3 sm:p-6"
          onClick={() => setPreviewState(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col w-full max-w-5xl h-[88vh] rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label={`Preview ${previewState.meta.filename}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 truncate">
                  {previewState.meta.filename}
                </h2>
                <p className="text-xs text-slate-500 font-mono">
                  {formatBytes(previewState.meta.sizeBytes)} ·{' '}
                  {formatDateTimeShort(previewState.meta.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveOrShare(previewState.meta)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <FileDown className="w-4 h-4" aria-hidden="true" />
                  <span>Save / Share</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewState(null)}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  aria-label="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-100 overflow-auto flex items-center justify-center p-2 sm:p-4">
              {previewState.kind === 'image' ? (
                <img
                  src={previewState.url}
                  alt={previewState.meta.filename}
                  className="max-w-full max-h-full object-contain rounded-lg shadow-sm bg-white"
                />
              ) : (
                <div className="w-full h-full flex flex-col gap-2">
                  <iframe
                    src={previewState.url}
                    title={previewState.meta.filename}
                    className="w-full flex-1 rounded-lg border border-slate-300 bg-white"
                  />
                  <p className="text-xs text-slate-500 text-center">
                    If the inline PDF viewer does not display on your mobile device, tap{' '}
                    <strong>Save / Share</strong> above to open it in your PDF reader.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

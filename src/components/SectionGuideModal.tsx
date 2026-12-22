import { createContext, useContext, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  HelpCircle,
  Lightbulb,
  Loader2,
  X,
} from 'lucide-react';
import {
  GuideTopicId,
  SECTION_GUIDES,
  getGuideSpec,
} from '../constants/sectionGuides';
import {
  exportUserGuideToDocx,
  exportUserGuideToPdf,
} from '../utils/userGuideExport';

export interface GuideContextValue {
  openGuide: (topicId: GuideTopicId, subTopicId?: string) => void;
}

const GuideContext = createContext<GuideContextValue>({
  openGuide: () => {},
});

export const GuideProvider = GuideContext.Provider;

export function useSectionGuide(): GuideContextValue {
  return useContext(GuideContext);
}

interface SectionGuideButtonProps {
  topicId: GuideTopicId;
  subTopicId?: string;
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function SectionGuideButton({
  topicId,
  subTopicId,
  label = 'Guide',
  size = 'md',
  className = '',
}: SectionGuideButtonProps) {
  const { openGuide } = useSectionGuide();

  const sizeClasses =
    size === 'sm'
      ? 'min-h-[36px] px-2.5 text-xs rounded-lg'
      : 'min-h-[40px] sm:min-h-[42px] px-3 text-xs sm:text-sm rounded-xl';

  return (
    <button
      type="button"
      onClick={() => openGuide(topicId, subTopicId)}
      title={`Open step-by-step guide and options reference`}
      aria-label={`Open ${label}`}
      className={`inline-flex items-center justify-center gap-1.5 border border-sky-200 bg-sky-50/80 font-semibold text-sky-900 hover:bg-sky-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${sizeClasses} ${className}`}
    >
      <BookOpen className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

interface SectionGuideModalProps {
  isOpen: boolean;
  topicId: GuideTopicId;
  subTopicId?: string;
  onSelectTopic: (topicId: GuideTopicId, subTopicId?: string) => void;
  onClose: () => void;
}

export function SectionGuideModal({
  isOpen,
  topicId,
  subTopicId,
  onSelectTopic,
  onClose,
}: SectionGuideModalProps) {
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'docx' | null>(
    null
  );
  const [exportCurrentOnly, setExportCurrentOnly] = useState(false);
  const [exportNotice, setExportNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setExportNotice(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const spec = getGuideSpec(topicId);
  const activeSub =
    spec.subTopics && spec.subTopics.length > 0
      ? spec.subTopics.find((s) => s.id === subTopicId) ?? spec.subTopics[0]
      : null;

  const handleDownloadGuide = async (format: 'pdf' | 'docx') => {
    setExportingFormat(format);
    setExportNotice(null);
    try {
      const targetTopic = exportCurrentOnly ? spec.id : undefined;
      const res =
        format === 'pdf'
          ? await exportUserGuideToPdf(targetTopic)
          : await exportUserGuideToDocx(targetTopic);
      setExportNotice({ ok: res.ok, text: res.message });
    } catch (err) {
      setExportNotice({
        ok: false,
        text:
          err instanceof Error
            ? `Could not generate User Guide: ${err.message}`
            : 'Could not generate User Guide.',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="section-guide-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-600 text-white">
              <HelpCircle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="section-guide-title"
                className="text-base sm:text-lg font-bold text-slate-900 truncate"
              >
                {spec.title} · Tool Guide &amp; Options Reference
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {spec.category} · How options, formulas &amp; workflows operate
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>

        {/* Download User Guide Bar (PDF & Word .docx) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-white px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="font-semibold text-slate-900">
              Download User Guide:
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={exportCurrentOnly}
                onChange={(e) => setExportCurrentOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span>Only &ldquo;{spec.title}&rdquo; section</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadGuide('pdf')}
              disabled={exportingFormat !== null}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-400"
            >
              {exportingFormat === 'pdf' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {exportingFormat === 'pdf'
                  ? 'Building PDF…'
                  : exportCurrentOnly
                    ? 'Section PDF'
                    : 'Full Guide (PDF)'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadGuide('docx')}
              disabled={exportingFormat !== null}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
            >
              {exportingFormat === 'docx' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
              )}
              <span>
                {exportingFormat === 'docx'
                  ? 'Building Word…'
                  : exportCurrentOnly
                    ? 'Section Word (.docx)'
                    : 'Full Guide (Word .docx)'}
              </span>
            </button>
          </div>

          {exportNotice && (
            <div
              className={`w-full rounded-lg border px-3 py-1.5 text-xs ${
                exportNotice.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {exportNotice.text}
            </div>
          )}
        </div>

        {/* Body: Left Topic Navigation + Right Guide Content */}
        <div className="flex flex-1 flex-col md:flex-row min-h-0 overflow-hidden">
          {/* Mobile Section Picker */}
          <div className="border-b border-slate-200 bg-white p-3 md:hidden">
            <label
              htmlFor="mobile-guide-topic"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Jump to Section Guide
            </label>
            <select
              id="mobile-guide-topic"
              value={spec.id}
              onChange={(e) => onSelectTopic(e.target.value as GuideTopicId)}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
            >
              {SECTION_GUIDES.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.category} — {g.title}
                </option>
              ))}
            </select>
          </div>

          {/* Desktop Section Sidebar */}
          <aside
            aria-label="Guide Sections"
            className="hidden md:block w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-slate-50/70 p-3 space-y-1"
          >
            <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              All Workspace Sections
            </div>
            {SECTION_GUIDES.map((item) => {
              const active = item.id === spec.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTopic(item.id, item.subTopics?.[0]?.id)}
                  className={`flex w-full flex-col rounded-lg px-3 py-2 text-left transition-colors ${
                    active
                      ? 'bg-sky-600 text-white shadow-2xs'
                      : 'text-slate-700 hover:bg-slate-200/60'
                  }`}
                >
                  <span className="text-xs font-semibold leading-snug truncate">
                    {item.title}
                  </span>
                  <span
                    className={`text-[11px] truncate ${
                      active ? 'text-sky-100' : 'text-slate-500'
                    }`}
                  >
                    {item.category}
                  </span>
                </button>
              );
            })}
          </aside>

          {/* Main Guide Article */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
            {/* Overview */}
            <section className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                <span>{spec.category}</span>
                <span aria-hidden="true">·</span>
                <span>Interactive Tool Reference</span>
              </div>
              <p className="text-sm sm:text-base leading-relaxed text-slate-700">
                {spec.overview}
              </p>
            </section>

            {/* Sub-Topic Switcher & Focused Details */}
            {spec.subTopics && spec.subTopics.length > 0 && activeSub && (
              <section className="rounded-xl border border-sky-200 bg-sky-50/40 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Sub-Tab / View Guide
                  </h3>
                  <div className="flex flex-wrap gap-1.5 rounded-lg bg-white p-1 border border-slate-200">
                    {spec.subTopics.map((sub) => {
                      const isCurrent = sub.id === activeSub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => onSelectTopic(spec.id, sub.id)}
                          className={`min-h-[34px] rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            isCurrent
                              ? 'bg-sky-600 text-white'
                              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          {sub.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-3">
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {activeSub.summary}
                  </p>

                  {activeSub.steps.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        Steps in {activeSub.label}
                      </div>
                      <ol className="space-y-1.5">
                        {activeSub.steps.map((step, idx) => (
                          <li
                            key={step}
                            className="flex items-start gap-2.5 text-sm text-slate-800"
                          >
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[11px] font-bold text-white tabular-nums">
                              {idx + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {activeSub.options.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      {activeSub.options.map((opt) => (
                        <div
                          key={opt.name}
                          className="rounded-lg border border-slate-200 bg-white p-3 space-y-1"
                        >
                          <div className="text-xs font-bold text-slate-900">
                            {opt.name}
                          </div>
                          <p className="text-xs leading-relaxed text-slate-600">
                            {opt.details}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Overall Workflow */}
            <section className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
                How the Tool Works (Step-by-Step)
              </h3>
              <ol className="space-y-2">
                {spec.workflow.map((step, idx) => (
                  <li
                    key={step}
                    className="flex items-start gap-3 text-sm text-slate-700"
                  >
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 font-mono text-xs font-bold text-slate-800 tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </section>

            {/* Key Options & Controls */}
            <section className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
                Options &amp; Controls Explained
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {spec.options.map((opt) => (
                  <div
                    key={opt.name}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-1"
                  >
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      <CheckCircle2
                        className="w-4 h-4 text-sky-700 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{opt.name}</span>
                    </div>
                    <p className="text-xs sm:text-sm leading-relaxed text-slate-600">
                      {opt.details}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Formulas & Rules (when applicable) */}
            {spec.formulasOrRules && spec.formulasOrRules.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
                  Formulas &amp; Engineering Rules
                </h3>
                <div className="rounded-xl border border-slate-200 bg-slate-900 p-3.5 space-y-1.5 text-xs sm:text-sm font-mono text-slate-100">
                  {spec.formulasOrRules.map((line) => (
                    <div key={line} className="leading-relaxed">
                      {line}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Field Tips */}
            <section className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5 flex items-center gap-1.5">
                <Lightbulb className="w-4 h-4 text-amber-600" aria-hidden="true" />
                <span>Practical Field Tips</span>
              </h3>
              <ul className="space-y-1.5 list-disc pl-5 text-sm text-slate-700">
                {spec.tips.map((tip) => (
                  <li key={tip} className="leading-relaxed">
                    {tip}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

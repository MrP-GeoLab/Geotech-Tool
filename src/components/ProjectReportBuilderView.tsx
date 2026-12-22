import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Project } from '../types/extensometer';
import {
  ProjectReportCadence,
  ProjectReportContentFlags,
  ProjectReportDraft,
  ProjectReportSectionKey,
  ReportChartSpec,
  ReportLocationPlanSpec,
  ReportTemplateStyle,
  Survey3dChartMode,
  TellTaleCrosshairGaugeSpec,
} from '../types/projectReport';
import {
  buildProjectReportDraft,
  createDefaultCoverConfig,
  formatCadenceLabel,
  getSuggestedPeriodForCadence,
  inspectProjectReportAvailability,
  synthesizeExecutiveContent,
} from '../utils/projectReportEngine';
import {
  exportProjectReportToDocx,
  exportProjectReportToPdf,
  renderLocationPlanToPng,
  renderReportChartToPng,
  renderTellTaleCrosshairRowToPng,
} from '../utils/projectReportExport';

interface ProjectReportBuilderViewProps {
  project: Project;
  onNotify?: (message: string) => void;
}

type BuilderStep = 'configure' | 'review' | 'export';

function ChartPreviewCard({
  chart,
  unearthedStyle,
}: {
  chart: ReportChartSpec;
  unearthedStyle: boolean;
}) {
  const pngUrl = useMemo(
    () => renderReportChartToPng(chart, { unearthedStyle }),
    [chart, unearthedStyle]
  );
  if (!pngUrl) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <img src={pngUrl} alt={chart.title} className="w-full h-auto block" />
    </div>
  );
}

function LocationPlanPreviewCard({ plan }: { plan: ReportLocationPlanSpec }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void renderLocationPlanToPng(plan, null).then((res) => {
      if (active) setUrl(res);
    });
    return () => {
      active = false;
    };
  }, [plan]);
  if (!url) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <img src={url} alt={plan.title} className="w-full h-auto block" />
    </div>
  );
}

function TellTaleCrosshairPreviewCard({
  gauge,
}: {
  gauge: TellTaleCrosshairGaugeSpec;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void renderTellTaleCrosshairRowToPng(gauge).then((res) => {
      if (active) setUrl(res);
    });
    return () => {
      active = false;
    };
  }, [gauge]);
  if (!url) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <img src={url} alt={gauge.displayTitle} className="w-full h-auto block" />
    </div>
  );
}

export function ProjectReportBuilderView({
  project,
  onNotify,
}: ProjectReportBuilderViewProps) {
  const availability = useMemo(
    () => inspectProjectReportAvailability(project),
    [project]
  );

  const [step, setStep] = useState<BuilderStep>('configure');
  const [draft, setDraft] = useState<ProjectReportDraft>(() =>
    buildProjectReportDraft(project)
  );
  const [expandedSectionKey, setExpandedSectionKey] =
    useState<ProjectReportSectionKey | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'docx' | null>(
    null
  );
  const [exportNotice, setExportNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [summaryRegeneratedHint, setSummaryRegeneratedHint] = useState(false);

  useEffect(() => {
    const next = buildProjectReportDraft(project);
    setDraft(next);
    setExpandedSectionKey(next.sections[0]?.key ?? null);
    setExportNotice(null);
    setStep('configure');
  }, [project.id]);

  const isManualTemplate = draft.cover.templateStyle === 'manual_survey';

  const selectedAvailableCount = availability.filter(
    (item) => item.available && draft.selectedSectionKeys[item.key]
  ).length;

  const rebuildFromLiveData = (
    nextCover = draft.cover,
    nextFlags = draft.flags,
    nextSelected = draft.selectedSectionKeys
  ) => {
    const rebuilt = buildProjectReportDraft(project, {
      cover: nextCover,
      flags: nextFlags,
      selectedSectionKeys: nextSelected,
    });
    setDraft(rebuilt);
    if (!expandedSectionKey && rebuilt.sections.length > 0) {
      setExpandedSectionKey(rebuilt.sections[0].key);
    }
    return rebuilt;
  };

  const handleTemplateStyleChange = (templateStyle: ReportTemplateStyle) => {
    const nextCover = { ...draft.cover, templateStyle };
    const nextFlags: ProjectReportContentFlags =
      templateStyle === 'manual_survey'
        ? {
            ...draft.flags,
            includeSurveySchedule: true,
            includeTriggerLimits: true,
            includeEquipmentSpecs: true,
            includeLocationPlans: true,
            includeBaselineImages: true,
            includeTableOfContents: false,
            includeKpiSummary: false,
          }
        : {
            ...draft.flags,
            includeTableOfContents: true,
            includeKpiSummary: true,
            includeRecommendations: true,
            includeSignOff: true,
          };
    rebuildFromLiveData(nextCover, nextFlags, draft.selectedSectionKeys);
  };

  const handleCadenceChange = (cadence: ProjectReportCadence) => {
    const freshDefaults = createDefaultCoverConfig(project, cadence);
    const suggested = getSuggestedPeriodForCadence(project, cadence);
    const nextCover = {
      ...draft.cover,
      cadence,
      title:
        draft.cover.templateStyle === 'manual_survey'
          ? draft.cover.title
          : freshDefaults.title,
      subtitle:
        draft.cover.templateStyle === 'manual_survey'
          ? draft.cover.subtitle
          : freshDefaults.subtitle,
      periodFrom: suggested.periodFrom,
      periodTo: suggested.periodTo,
    };
    rebuildFromLiveData(nextCover, draft.flags, draft.selectedSectionKeys);
  };

  const handleChartModeChange = (survey3dChartMode: Survey3dChartMode) => {
    const nextCover = { ...draft.cover, survey3dChartMode };
    rebuildFromLiveData(nextCover, draft.flags, draft.selectedSectionKeys);
  };

  const handleToggleSectionSelection = (key: ProjectReportSectionKey) => {
    const nextSelected = {
      ...draft.selectedSectionKeys,
      [key]: !draft.selectedSectionKeys[key],
    };
    rebuildFromLiveData(draft.cover, draft.flags, nextSelected);
  };

  const handleToggleContentFlag = (flag: keyof ProjectReportContentFlags) => {
    const nextFlags = {
      ...draft.flags,
      [flag]: !draft.flags[flag],
    };
    setDraft((prev) => ({
      ...prev,
      flags: nextFlags,
      sections:
        flag === 'includeDataTables'
          ? prev.sections.map((s) => ({
              ...s,
              includeTables: nextFlags.includeDataTables,
            }))
          : flag === 'includeGraphs'
            ? prev.sections.map((s) => ({
                ...s,
                includeGraphs: nextFlags.includeGraphs && s.charts.length > 0,
              }))
            : prev.sections,
    }));
  };

  const handleRegenerateExecutiveSummary = () => {
    const synth = synthesizeExecutiveContent(
      project.name,
      draft.cover,
      draft.sections
    );
    setDraft((prev) => ({
      ...prev,
      executiveSummary: synth.executiveSummary,
      keyFindings: synth.keyFindings,
      recommendations: synth.recommendations,
      kpis: synth.kpis,
    }));
    setSummaryRegeneratedHint(true);
    window.setTimeout(() => setSummaryRegeneratedHint(false), 2500);
  };

  const handleUpdateTableCell = (
    sectionKey: ProjectReportSectionKey,
    tableId: string,
    rowId: string,
    cellIndex: number,
    value: string
  ) => {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((sec) => {
        if (sec.key !== sectionKey) return sec;
        return {
          ...sec,
          tables: sec.tables.map((tbl) => {
            if (tbl.id !== tableId) return tbl;
            return {
              ...tbl,
              rows: tbl.rows.map((row) => {
                if (row.id !== rowId) return row;
                const nextCells = [...row.cells];
                nextCells[cellIndex] = value;
                return { ...row, cells: nextCells };
              }),
            };
          }),
        };
      }),
    }));
  };

  const handleToggleTableRow = (
    sectionKey: ProjectReportSectionKey,
    tableId: string,
    rowId: string
  ) => {
    setDraft((prev) => {
      const nextSections = prev.sections.map((sec) => {
        if (sec.key !== sectionKey) return sec;
        return {
          ...sec,
          tables: sec.tables.map((tbl) => {
            if (tbl.id !== tableId) return tbl;
            return {
              ...tbl,
              rows: tbl.rows.map((row) =>
                row.id === rowId ? { ...row, included: !row.included } : row
              ),
            };
          }),
        };
      });
      const synth = synthesizeExecutiveContent(
        project.name,
        prev.cover,
        nextSections
      );
      return {
        ...prev,
        sections: nextSections,
        kpis: synth.kpis,
      };
    });
  };

  const handleFileDataUrl = (file: File, onLoad: (url: string) => void) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') onLoad(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleExport = async (format: 'pdf' | 'docx') => {
    setExportingFormat(format);
    setExportNotice(null);
    try {
      const res =
        format === 'pdf'
          ? await exportProjectReportToPdf(draft)
          : await exportProjectReportToDocx(draft);
      setExportNotice({ ok: res.ok, text: res.message });
      onNotify?.(res.message);
    } catch (err) {
      const msg =
        err instanceof Error
          ? `Could not export report: ${err.message}`
          : 'Could not export report.';
      setExportNotice({ ok: false, text: msg });
      onNotify?.(msg);
    } finally {
      setExportingFormat(null);
    }
  };

  const activeSections = draft.sections.filter((s) => s.included);

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            Project Report Builder
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {project.name} · Offline PDF &amp; Word monitoring deliverables
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              rebuildFromLiveData(
                draft.cover,
                draft.flags,
                draft.selectedSectionKeys
              );
              onNotify?.('Refreshed report draft from latest live project data');
            }}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Sync Live Data</span>
          </button>
        </div>
      </div>

      {/* 3-Step Segmented Workflow Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-2">
        <div className="grid grid-cols-3 gap-1 w-full sm:w-auto sm:flex p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'configure', label: '1. Scope & Cover' },
              { id: 'review', label: '2. Review & Amend Data' },
              { id: 'export', label: '3. Preview & Export' },
            ] as Array<{ id: BuilderStep; label: string }>
          ).map((tab) => {
            const active = step === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStep(tab.id)}
                className={`min-h-[40px] rounded-md px-3 sm:px-4 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="px-2 text-xs font-mono tabular-nums text-slate-600">
          {selectedAvailableCount} module(s) · {draft.scheduleRows.length} visit(s) ·{' '}
          {isManualTemplate ? 'Manual Survey Template' : 'Standard Multi-Module'}
        </div>
      </div>

      {/* STEP 1: CONFIGURE & SELECT */}
      {step === 'configure' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left: Template Style & Cover Details */}
          <section className="xl:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            {/* Template Style Selector */}
            <div className="space-y-2">
              <h2 className="text-base font-bold text-slate-900">
                Report Template Layout
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleTemplateStyleChange('manual_survey')}
                  className={`min-h-[54px] rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                    isManualTemplate
                      ? 'border-teal-600 bg-teal-50/70 text-teal-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-sm font-bold">
                    Manual Survey Report Template
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Teal cover, Document History, Schedule, Triggers, Landscape 3D table, Plans &amp; Tell-Tale crosshairs
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleTemplateStyleChange('standard')}
                  className={`min-h-[54px] rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                    !isManualTemplate
                      ? 'border-sky-600 bg-sky-50 text-sky-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-sm font-bold">
                    Standard Multi-Module Report
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Contents page, KPI summary strip, weekly/monthly multi-instrument review chapters
                  </div>
                </button>
              </div>
            </div>

            {/* Report Cadence */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Reporting Frequency
              </h3>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'weekly', label: 'Weekly' },
                    { id: 'monthly', label: 'Monthly' },
                    { id: 'post_survey', label: 'After Survey' },
                  ] as Array<{ id: ProjectReportCadence; label: string }>
                ).map((c) => {
                  const active = draft.cover.cadence === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleCadenceChange(c.id)}
                      className={`min-h-[40px] rounded-lg border px-3 text-sm font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-teal-600 bg-teal-50 text-teal-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cover Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Client Name
                </span>
                <input
                  type="text"
                  value={draft.cover.clientName}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cover: { ...prev.cover, clientName: e.target.value },
                    }))
                  }
                  placeholder="e.g. Vistry Group"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Site / Location Name
                </span>
                <input
                  type="text"
                  value={draft.cover.siteLocation}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cover: { ...prev.cover, siteLocation: e.target.value },
                    }))
                  }
                  placeholder="e.g. Tovil Quarry, Farleigh Hill"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="sm:col-span-2 block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Report Title
                </span>
                <input
                  type="text"
                  value={draft.cover.title}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cover: { ...prev.cover, title: e.target.value },
                    }))
                  }
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Document Reference Number
                </span>
                <input
                  type="text"
                  value={draft.cover.reportRef}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cover: { ...prev.cover, reportRef: e.target.value },
                    }))
                  }
                  placeholder="021-SUR-REP-08-00"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Job No.
                  </span>
                  <input
                    type="text"
                    value={draft.cover.jobNumber}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cover: { ...prev.cover, jobNumber: e.target.value },
                      }))
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Revision
                  </span>
                  <input
                    type="text"
                    value={draft.cover.revision}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cover: { ...prev.cover, revision: e.target.value },
                      }))
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Prepared By
                </span>
                <input
                  type="text"
                  value={draft.cover.preparedBy}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cover: {
                        ...prev.cover,
                        preparedBy: e.target.value,
                        documentHistory: prev.cover.documentHistory.map((h, i) =>
                          i === 0 ? { ...h, preparedBy: e.target.value } : h
                        ),
                      },
                    }))
                  }
                  placeholder="Surveyor / engineer name"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Issue Status
                </span>
                <input
                  type="text"
                  value={draft.cover.documentStatus}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cover: {
                        ...prev.cover,
                        documentStatus: e.target.value,
                        documentHistory: prev.cover.documentHistory.map((h, i) =>
                          i === 0 ? { ...h, status: e.target.value } : h
                        ),
                      },
                    }))
                  }
                  placeholder="Issued following Survey 08"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Issue Date
                </span>
                <input
                  type="date"
                  value={draft.cover.issueDate}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cover: { ...prev.cover, issueDate: e.target.value },
                    }))
                  }
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Company Name (Header)
                </span>
                <input
                  type="text"
                  value={draft.cover.companyName}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cover: { ...prev.cover, companyName: e.target.value },
                    }))
                  }
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>

              {/* Trigger Limits (Green / Amber / Red) */}
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-lime-700">
                    Green Trigger Limit
                  </span>
                  <input
                    type="text"
                    value={draft.cover.triggerLimits.green}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cover: {
                          ...prev.cover,
                          triggerLimits: {
                            ...prev.cover.triggerLimits,
                            green: e.target.value,
                          },
                        },
                      }))
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-amber-700">
                    Amber Trigger Limit
                  </span>
                  <input
                    type="text"
                    value={draft.cover.triggerLimits.amber}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cover: {
                          ...prev.cover,
                          triggerLimits: {
                            ...prev.cover.triggerLimits,
                            amber: e.target.value,
                          },
                        },
                      }))
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-rose-700">
                    Red Trigger Limit
                  </span>
                  <input
                    type="text"
                    value={draft.cover.triggerLimits.red}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cover: {
                          ...prev.cover,
                          triggerLimits: {
                            ...prev.cover.triggerLimits,
                            red: e.target.value,
                          },
                        },
                      }))
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </label>
              </div>

              {/* Custom Logo & Signature Uploads */}
              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-700 block">
                  Cover Logo (defaults to UnEarthed teal banner)
                </span>
                <div className="flex items-center gap-2">
                  <label className="min-h-[40px] flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-700 cursor-pointer hover:bg-slate-100">
                    <ImagePlus className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {draft.cover.customLogoDataUrl
                        ? 'Change Custom Logo'
                        : 'Upload Custom Logo'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          handleFileDataUrl(f, (url) =>
                            setDraft((prev) => ({
                              ...prev,
                              cover: {
                                ...prev.cover,
                                customLogoDataUrl: url,
                                useDefaultLogo: false,
                              },
                            }))
                          );
                        }
                      }}
                    />
                  </label>
                  {draft.cover.customLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          cover: {
                            ...prev.cover,
                            customLogoDataUrl: null,
                            useDefaultLogo: true,
                          },
                        }))
                      }
                      className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-700 block">
                  Prepared By Signature (for cover table)
                </span>
                <div className="flex items-center gap-2">
                  <label className="min-h-[40px] flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-700 cursor-pointer hover:bg-slate-100">
                    <ImagePlus className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {draft.cover.preparedBySignatureDataUrl
                        ? 'Replace Signature'
                        : 'Upload Signature'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          handleFileDataUrl(f, (url) =>
                            setDraft((prev) => ({
                              ...prev,
                              cover: {
                                ...prev.cover,
                                preparedBySignatureDataUrl: url,
                              },
                            }))
                          );
                        }
                      }}
                    />
                  </label>
                  {draft.cover.preparedBySignatureDataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          cover: {
                            ...prev.cover,
                            preparedBySignatureDataUrl: null,
                          },
                        }))
                      }
                      className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 3D Prism Graph Layout Option */}
            {draft.selectedSectionKeys.surveys_3d && (
              <div className="space-y-2 pt-3 border-t border-slate-100">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  3D Prism Graph Layout
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'by_group', label: 'By Group (Settlement)' },
                      { id: 'split_components', label: 'Split dE / dN / dElev' },
                      { id: 'both', label: 'Include Both' },
                    ] as Array<{ id: Survey3dChartMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleChartModeChange(m.id)}
                      className={`min-h-[40px] rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                        draft.cover.survey3dChartMode === m.id
                          ? 'border-teal-600 bg-teal-50 text-teal-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Right: Modules & Components */}
          <div className="xl:col-span-5 space-y-5">
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Included Project Modules
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    const allAvail = availability.reduce(
                      (acc, item) => {
                        acc[item.key] = item.available;
                        return acc;
                      },
                      {} as Record<ProjectReportSectionKey, boolean>
                    );
                    rebuildFromLiveData(draft.cover, draft.flags, allAvail);
                  }}
                  className="text-xs font-semibold text-teal-700 hover:text-teal-900"
                >
                  Select All Populated
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {availability.map((item) => {
                  const checked =
                    item.available &&
                    Boolean(draft.selectedSectionKeys[item.key]);
                  return (
                    <label
                      key={item.key}
                      className={`flex items-start gap-3 py-2.5 ${
                        item.available
                          ? 'cursor-pointer'
                          : 'opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!item.available}
                        onChange={() => handleToggleSectionSelection(item.key)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-900">
                          {item.label}
                        </div>
                        <div className="text-xs text-slate-500">
                          {item.category} · {item.summaryHint}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">
                Document Components
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    ['includeFrontCover', 'Front Cover Page'],
                    ['includeSurveySchedule', 'Survey Schedule & Notes'],
                    ['includeExecutiveSummary', 'Executive Summary'],
                    ['includeTriggerLimits', 'Green / Amber / Red Triggers'],
                    ['includeEquipmentSpecs', 'Instrumentation Equipment'],
                    ['includeDataTables', 'Data Tables'],
                    ['includeGraphs', 'Displacement Graphs'],
                    ['includeLocationPlans', 'Location Plans'],
                    ['includeBaselineImages', 'Tell-Tale Baseline Photos'],
                    ['includeTableOfContents', 'List of Contents'],
                    ['includeKpiSummary', 'KPI Summary Strip'],
                    ['includeSitePhotos', 'Site Photographs'],
                    ['includeRecommendations', 'Recommendations'],
                    ['includeSignOff', 'Sign-Off Block'],
                  ] as Array<[keyof ProjectReportContentFlags, string]>
                ).map(([flag, label]) => (
                  <label
                    key={flag}
                    className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-700 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={draft.flags[flag]}
                      onChange={() => handleToggleContentFlag(flag)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <div className="pt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep('review')}
                  className="min-h-[44px] rounded-xl bg-teal-600 px-5 text-sm font-semibold text-white hover:bg-teal-700"
                >
                  Continue to Review &amp; Amend Data
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* STEP 2: REVIEW & AMEND */}
      {step === 'review' && (
        <div className="space-y-5">
          {/* Survey Schedule Editor */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Survey Schedule &amp; Notes
                </h2>
                <p className="text-xs text-slate-500">
                  Edit weather conditions, survey titles, or surveyor names shown on Page 2.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    scheduleRows: [
                      ...prev.scheduleRows,
                      {
                        id: `sched-${Date.now()}`,
                        included: true,
                        date: '',
                        survey: `Monitoring Survey Set ${String(prev.scheduleRows.length).padStart(2, '0')}`,
                        weather: '',
                        surveyor: prev.cover.preparedBy || '',
                      },
                    ],
                  }))
                }
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Visit</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="px-2 py-2 text-center w-10">Inc</th>
                    <th className="px-2 py-2 text-left">Date</th>
                    <th className="px-2 py-2 text-left">Survey</th>
                    <th className="px-2 py-2 text-left">Weather</th>
                    <th className="px-2 py-2 text-left">Surveyor(s)</th>
                    <th className="px-2 py-2 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {draft.scheduleRows.map((row) => (
                    <tr key={row.id} className={!row.included ? 'opacity-50 bg-slate-50' : ''}>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={row.included}
                          onChange={() =>
                            setDraft((prev) => ({
                              ...prev,
                              scheduleRows: prev.scheduleRows.map((r) =>
                                r.id === row.id ? { ...r, included: !r.included } : r
                              ),
                            }))
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                        />
                      </td>
                      {(['date', 'survey', 'weather', 'surveyor'] as const).map((field) => (
                        <td key={field} className="px-1.5 py-1">
                          <input
                            type="text"
                            value={row[field]}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                scheduleRows: prev.scheduleRows.map((r) =>
                                  r.id === row.id ? { ...r, [field]: e.target.value } : r
                                ),
                              }))
                            }
                            className="w-full min-w-[90px] rounded border border-transparent px-1.5 py-1 text-xs text-slate-900 hover:border-slate-300 focus:border-teal-600 focus:bg-white focus:outline-none"
                          />
                        </td>
                      ))}
                      <td className="px-1.5 py-1 text-center">
                        <button
                          type="button"
                          aria-label="Remove schedule row"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              scheduleRows: prev.scheduleRows.filter((r) => r.id !== row.id),
                            }))
                          }
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Executive Summary Editor */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Executive Summary &amp; Group Results
                </h2>
                <p className="text-xs text-slate-500">
                  Amend any summary lines, installed notes, or equipment specs before final export.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRegenerateExecutiveSummary}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-900 hover:bg-teal-100"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {summaryRegeneratedHint ? 'Updated' : 'Regenerate Summary'}
                </span>
              </button>
            </div>

            {isManualTemplate ? (
              <div className="space-y-4">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Summary of Results Heading
                  </span>
                  <input
                    type="text"
                    value={draft.cover.summarySetHeading}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cover: { ...prev.cover, summarySetHeading: e.target.value },
                      }))
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Instrumentation Installed Notes (one bullet per line)
                  </span>
                  <textarea
                    rows={4}
                    value={draft.cover.instrumentationInstalledNotes.join('\n')}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cover: {
                          ...prev.cover,
                          instrumentationInstalledNotes: e.target.value.split('\n'),
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 p-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </label>

                {draft.groupSummaries.map((gs) => (
                  <div key={gs.id} className="space-y-1">
                    <input
                      type="text"
                      value={gs.heading}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          groupSummaries: prev.groupSummaries.map((g) =>
                            g.id === gs.id ? { ...g, heading: e.target.value } : g
                          ),
                        }))
                      }
                      className="text-xs font-bold text-slate-900 border-b border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none"
                    />
                    <textarea
                      rows={2}
                      value={gs.text}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          groupSummaries: prev.groupSummaries.map((g) =>
                            g.id === gs.id ? { ...g, text: e.target.value } : g
                          ),
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 p-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <textarea
                rows={4}
                value={draft.executiveSummary}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    executiveSummary: e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm leading-relaxed text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            )}
          </section>

          {/* Per-Section Data Review & Amendments */}
          <section className="space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Review &amp; Amend Section Data
            </h2>

            {draft.sections.map((sec) => {
              const isOpen = expandedSectionKey === sec.key;
              return (
                <div
                  key={sec.key}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSectionKey(isOpen ? null : sec.key)
                    }
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {sec.title}
                        </div>
                        <div className="text-xs text-slate-500">
                          {sec.category} · {sec.charts.length} chart(s)
                          {sec.locationPlans?.length
                            ? ` · ${sec.locationPlans.length} plan(s)`
                            : ''}
                        </div>
                      </div>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-slate-200 p-4 sm:p-5 space-y-5">
                      {/* Grouped 3D Position Table Quick Amendments */}
                      {sec.groupedPositionTable && (
                        <div className="space-y-2">
                          <div className="text-xs font-bold text-slate-800">
                            3D Position Monitoring — Groups &amp; Point Status Notes
                          </div>
                          {sec.groupedPositionTable.groups.map((grp) => (
                            <div key={grp.id} className="rounded-lg border border-slate-200 overflow-hidden">
                              <div className="bg-slate-50 px-3 py-2 flex items-center gap-2 text-xs font-bold text-slate-900">
                                <input
                                  type="checkbox"
                                  checked={grp.included}
                                  onChange={() =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      sections: prev.sections.map((s) =>
                                        s.key !== sec.key || !s.groupedPositionTable
                                          ? s
                                          : {
                                              ...s,
                                              groupedPositionTable: {
                                                ...s.groupedPositionTable,
                                                groups: s.groupedPositionTable.groups.map((g) =>
                                                  g.id === grp.id ? { ...g, included: !g.included } : g
                                                ),
                                              },
                                            }
                                      ),
                                    }))
                                  }
                                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                                />
                                <span>{grp.title}</span>
                              </div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                  <tbody className="divide-y divide-slate-100">
                                    {grp.rows.map((r) => {
                                      const latestCell = r.epochs[r.epochs.length - 1];
                                      return (
                                        <tr key={r.id}>
                                          <td className="px-2.5 py-1.5 w-8">
                                            <input
                                              type="checkbox"
                                              checked={r.included}
                                              onChange={() =>
                                                setDraft((prev) => ({
                                                  ...prev,
                                                  sections: prev.sections.map((s) =>
                                                    s.key !== sec.key || !s.groupedPositionTable
                                                      ? s
                                                      : {
                                                          ...s,
                                                          groupedPositionTable: {
                                                            ...s.groupedPositionTable,
                                                            groups: s.groupedPositionTable.groups.map((g) =>
                                                              g.id !== grp.id
                                                                ? g
                                                                : {
                                                                    ...g,
                                                                    rows: g.rows.map((row) =>
                                                                      row.id === r.id
                                                                        ? { ...row, included: !row.included }
                                                                        : row
                                                                    ),
                                                                  }
                                                            ),
                                                          },
                                                        }
                                                  ),
                                                }))
                                              }
                                              className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                                            />
                                          </td>
                                          <td className="px-2 py-1.5 font-mono font-semibold text-slate-900 w-24">
                                            {r.pointId}
                                          </td>
                                          <td className="px-2 py-1.5 font-mono tabular-nums text-slate-600">
                                            Base: {r.baseEasting}, {r.baseNorthing}, {r.baseLevel}
                                          </td>
                                          <td className="px-2 py-1.5 font-mono tabular-nums text-slate-700">
                                            {latestCell && !latestCell.statusText
                                              ? `dE ${latestCell.dEBase} · dN ${latestCell.dNBase} · dElev ${latestCell.dElevBase} mm`
                                              : ''}
                                          </td>
                                          <td className="px-2 py-1.5 min-w-[160px]">
                                            <input
                                              type="text"
                                              placeholder="Status note (e.g. Prism Destroyed)"
                                              value={latestCell?.statusText || ''}
                                              onChange={(e) => {
                                                if (!latestCell) return;
                                                setDraft((prev) => ({
                                                  ...prev,
                                                  sections: prev.sections.map((s) =>
                                                    s.key !== sec.key || !s.groupedPositionTable
                                                      ? s
                                                      : {
                                                          ...s,
                                                          groupedPositionTable: {
                                                            ...s.groupedPositionTable,
                                                            groups: s.groupedPositionTable.groups.map((g) =>
                                                              g.id !== grp.id
                                                                ? g
                                                                : {
                                                                    ...g,
                                                                    rows: g.rows.map((row) =>
                                                                      row.id !== r.id
                                                                        ? row
                                                                        : {
                                                                            ...row,
                                                                            epochs: row.epochs.map((ec, i) =>
                                                                              i === row.epochs.length - 1
                                                                                ? { ...ec, statusText: e.target.value }
                                                                                : ec
                                                                            ),
                                                                          }
                                                                    ),
                                                                  }
                                                            ),
                                                          },
                                                        }
                                                  ),
                                                }));
                                              }}
                                              className="w-full rounded border border-slate-200 px-2 py-1 text-xs focus:border-teal-600 focus:outline-none"
                                            />
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Tell-Tale Crosshair Epoch Editor (Temp & 4-axis readings) */}
                      {sec.tellTaleCrosshairGauges && sec.tellTaleCrosshairGauges.length > 0 && (
                        <div className="space-y-3">
                          <div className="text-xs font-bold text-slate-800">
                            Tell-Tale Crosshair Readings &amp; Temperature (Sheet Page)
                          </div>
                          {sec.tellTaleCrosshairGauges.map((g) => (
                            <div key={g.id} className="rounded-lg border border-slate-200 p-3 space-y-2">
                              <div className="text-xs font-bold text-slate-900">
                                {g.displayTitle}
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2">
                                {g.epochs.map((ep) => (
                                  <div key={ep.id} className="rounded border border-slate-200 bg-slate-50/60 p-2 space-y-1.5 text-[11px]">
                                    <div className="font-bold text-slate-800">{ep.label}</div>
                                    <div className="grid grid-cols-2 gap-1">
                                      <input
                                        type="text"
                                        placeholder="Date"
                                        value={ep.dateText}
                                        onChange={(e) =>
                                          setDraft((prev) => ({
                                            ...prev,
                                            sections: prev.sections.map((s) =>
                                              s.key !== sec.key
                                                ? s
                                                : {
                                                    ...s,
                                                    tellTaleCrosshairGauges: s.tellTaleCrosshairGauges?.map((tg) =>
                                                      tg.id !== g.id
                                                        ? tg
                                                        : {
                                                            ...tg,
                                                            epochs: tg.epochs.map((x) =>
                                                              x.id === ep.id ? { ...x, dateText: e.target.value } : x
                                                            ),
                                                          }
                                                    ),
                                                  }
                                            ),
                                          }))
                                        }
                                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                                      />
                                      <input
                                        type="text"
                                        placeholder="Temp (e.g. 10°C)"
                                        value={ep.tempText}
                                        onChange={(e) =>
                                          setDraft((prev) => ({
                                            ...prev,
                                            sections: prev.sections.map((s) =>
                                              s.key !== sec.key
                                                ? s
                                                : {
                                                    ...s,
                                                    tellTaleCrosshairGauges: s.tellTaleCrosshairGauges?.map((tg) =>
                                                      tg.id !== g.id
                                                        ? tg
                                                        : {
                                                            ...tg,
                                                            epochs: tg.epochs.map((x) =>
                                                              x.id === ep.id ? { ...x, tempText: e.target.value } : x
                                                            ),
                                                          }
                                                    ),
                                                  }
                                            ),
                                          }))
                                        }
                                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                                      />
                                    </div>
                                    <div className="grid grid-cols-4 gap-1">
                                      {(['topMm', 'bottomMm', 'leftMm', 'rightMm'] as const).map((axis) => (
                                        <label key={axis} className="block">
                                          <span className="text-[10px] text-slate-500 uppercase">
                                            {axis.replace('Mm', '')}
                                          </span>
                                          <input
                                            type="text"
                                            value={ep[axis]}
                                            onChange={(e) =>
                                              setDraft((prev) => ({
                                                ...prev,
                                                sections: prev.sections.map((s) =>
                                                  s.key !== sec.key
                                                    ? s
                                                    : {
                                                        ...s,
                                                        tellTaleCrosshairGauges: s.tellTaleCrosshairGauges?.map((tg) =>
                                                          tg.id !== g.id
                                                            ? tg
                                                            : {
                                                                ...tg,
                                                                epochs: tg.epochs.map((x) =>
                                                                  x.id === ep.id ? { ...x, [axis]: e.target.value } : x
                                                                ),
                                                              }
                                                        ),
                                                      }
                                                ),
                                              }))
                                            }
                                            className="w-full rounded border border-slate-300 bg-white px-1 py-0.5 font-mono text-[11px]"
                                          />
                                        </label>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Standard Editable Tables */}
                      {!isManualTemplate &&
                        sec.tables.map((tbl) => (
                          <div key={tbl.id} className="space-y-2">
                            <div className="text-xs font-bold text-slate-800">
                              {tbl.title}
                            </div>
                            <div className="overflow-x-auto rounded-lg border border-slate-200">
                              <table className="w-full text-xs">
                                <thead className="bg-slate-900 text-white">
                                  <tr>
                                    <th className="px-2 py-1.5 w-10">Inc</th>
                                    {tbl.columns.map((c) => (
                                      <th key={c} className="px-2 py-1.5 text-left">
                                        {c}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200">
                                  {tbl.rows.map((row) => (
                                    <tr key={row.id} className={!row.included ? 'opacity-50' : ''}>
                                      <td className="px-2 py-1 text-center">
                                        <input
                                          type="checkbox"
                                          checked={row.included}
                                          onChange={() =>
                                            handleToggleTableRow(sec.key, tbl.id, row.id)
                                          }
                                        />
                                      </td>
                                      {row.cells.map((cell, ci) => (
                                        <td key={ci} className="px-1 py-1">
                                          <input
                                            type="text"
                                            value={cell}
                                            onChange={(e) =>
                                              handleUpdateTableCell(
                                                sec.key,
                                                tbl.id,
                                                row.id,
                                                ci,
                                                e.target.value
                                              )
                                            }
                                            className="w-full min-w-[72px] rounded border border-transparent px-1 py-0.5 text-xs focus:border-teal-600 focus:outline-none"
                                          />
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              );
            })}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep('configure')}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Back to Scope &amp; Cover
              </button>
              <button
                type="button"
                onClick={() => setStep('export')}
                className="min-h-[44px] rounded-xl bg-teal-600 px-5 text-sm font-semibold text-white hover:bg-teal-700"
              >
                Preview &amp; Export Deliverable
              </button>
            </div>
          </section>
        </div>
      )}

      {/* STEP 3: PREVIEW & EXPORT */}
      {step === 'export' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">
                Export Final Deliverable
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                Exports generate fully offline with mixed Portrait &amp; Landscape pages and archive to <strong>Saved Reports</strong>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={exportingFormat !== null || activeSections.length === 0}
                onClick={() => void handleExport('pdf')}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300"
              >
                {exportingFormat === 'pdf' ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {exportingFormat === 'pdf'
                    ? 'Generating PDF…'
                    : 'Download PDF Report'}
                </span>
              </button>

              <button
                type="button"
                disabled={exportingFormat !== null || activeSections.length === 0}
                onClick={() => void handleExport('docx')}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-teal-300 bg-teal-50 px-5 text-sm font-semibold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
              >
                {exportingFormat === 'docx' ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileText className="w-4 h-4 text-teal-700" aria-hidden="true" />
                )}
                <span>
                  {exportingFormat === 'docx'
                    ? 'Generating Word…'
                    : 'Download Word (.docx)'}
                </span>
              </button>
            </div>

            {exportNotice && (
              <div
                className={`w-full flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-sm ${
                  exportNotice.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                {exportNotice.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>{exportNotice.text}</span>
              </div>
            )}
          </section>

          {/* Document Preview Sheet */}
          <article className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white overflow-hidden">
            {draft.flags.includeFrontCover && isManualTemplate && (
              <div className="p-8 sm:p-12 border-b border-slate-200 space-y-6">
                <div className="mx-auto max-w-xl bg-[#009EA3] px-6 py-5 flex items-center gap-5">
                  <img
                    src={
                      draft.cover.customLogoDataUrl ||
                      '/assets/aistudio/Logo2_6e3aa37c.jpg'
                    }
                    alt="Company logo"
                    className="h-20 w-auto object-contain shrink-0"
                  />
                  {!draft.cover.customLogoDataUrl && (
                    <div className="leading-none">
                      <div className="text-3xl sm:text-4xl font-black tracking-tight text-neutral-950">
                        UNEARTHED
                      </div>
                      <div className="text-sm sm:text-base font-bold tracking-wider text-neutral-900 mt-1">
                        GEOTECHNICAL
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 text-[#009EA3] font-bold">
                  {draft.cover.clientName && (
                    <div className="text-base">{draft.cover.clientName}</div>
                  )}
                  <div className="text-lg">
                    {draft.cover.siteLocation || draft.projectName}
                  </div>
                  <div className="text-lg">{draft.cover.title}</div>
                </div>

                <div className="space-y-2 text-xs text-slate-900">
                  <div className="font-bold">
                    Document Reference Number : {draft.cover.reportRef}
                  </div>
                  <div className="font-bold pt-1">Document History:</div>
                  <table className="w-full max-w-md border border-slate-900 text-xs">
                    <thead>
                      <tr className="border-b border-slate-900">
                        <th className="border-r border-slate-900 px-2 py-1">Revision</th>
                        <th className="border-r border-slate-900 px-2 py-1">Date</th>
                        <th className="border-r border-slate-900 px-2 py-1">Prepared by</th>
                        <th className="px-2 py-1">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draft.cover.documentHistory.map((h) => (
                        <tr key={h.id}>
                          <td className="border-r border-slate-900 px-2 py-2 text-center">{h.revision}</td>
                          <td className="border-r border-slate-900 px-2 py-2 text-center">{h.date}</td>
                          <td className="border-r border-slate-900 px-2 py-2 text-center">
                            <div>{draft.cover.preparedBy || h.preparedBy}</div>
                            {draft.cover.preparedBySignatureDataUrl && (
                              <img
                                src={draft.cover.preparedBySignatureDataUrl}
                                alt="Signature"
                                className="h-7 mx-auto mt-1 object-contain"
                              />
                            )}
                          </td>
                          <td className="px-2 py-2 text-center">{draft.cover.documentStatus || h.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {draft.flags.includeFrontCover && !isManualTemplate && (
              <div className="bg-slate-900 px-6 py-8 sm:px-10 text-white border-b-4 border-teal-600 space-y-2">
                <div className="text-xs font-semibold tracking-wider text-teal-300 uppercase">
                  {formatCadenceLabel(draft.cover.cadence)}
                </div>
                <h3 className="text-2xl font-bold">{draft.cover.title}</h3>
                <p className="text-sm text-slate-300">{draft.cover.subtitle}</p>
              </div>
            )}

            <div className="p-6 sm:p-10 space-y-8">
              {/* Trigger Limits Preview */}
              {draft.flags.includeExecutiveSummary && draft.flags.includeTriggerLimits && (
                <section className="space-y-3">
                  <h4 className="text-base font-bold text-slate-900 border-b border-slate-200 pb-1.5">
                    Executive Summary — {draft.cover.summarySetHeading}
                  </h4>
                  <div className="grid grid-cols-1 gap-1 text-xs max-w-md">
                    <div>
                      <span className="font-bold text-lime-700 inline-block w-36 text-right mr-4">
                        Green Trigger Limit
                      </span>
                      <span className="text-slate-700">{draft.cover.triggerLimits.green}</span>
                    </div>
                    <div>
                      <span className="font-bold text-amber-700 inline-block w-36 text-right mr-4">
                        Amber Trigger Limit
                      </span>
                      <span className="text-slate-700">{draft.cover.triggerLimits.amber}</span>
                    </div>
                    <div>
                      <span className="font-bold text-rose-700 inline-block w-36 text-right mr-4">
                        Red Trigger Limit
                      </span>
                      <span className="text-slate-700">{draft.cover.triggerLimits.red}</span>
                    </div>
                  </div>
                </section>
              )}

              {/* Charts, Plans & Crosshairs Preview */}
              {activeSections.map((sec) => (
                <section key={sec.key} className="space-y-4">
                  <h4 className="text-base font-bold text-slate-900 border-b border-slate-200 pb-1.5">
                    {sec.title}
                  </h4>
                  {draft.flags.includeGraphs &&
                    sec.includeGraphs &&
                    sec.charts.slice(0, 3).map((chart) => (
                      <ChartPreviewCard
                        key={chart.id}
                        chart={chart}
                        unearthedStyle={isManualTemplate}
                      />
                    ))}
                  {draft.flags.includeLocationPlans &&
                    sec.locationPlans?.filter((p) => p.included).slice(0, 2).map((plan) => (
                      <LocationPlanPreviewCard key={plan.id} plan={plan} />
                    ))}
                  {sec.tellTaleCrosshairGauges?.filter((g) => g.included).map((g) => (
                    <TellTaleCrosshairPreviewCard key={g.id} gauge={g} />
                  ))}
                </section>
              ))}
            </div>
          </article>

          <div className="flex justify-start">
            <button
              type="button"
              onClick={() => setStep('review')}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Back to Review &amp; Amend Data
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

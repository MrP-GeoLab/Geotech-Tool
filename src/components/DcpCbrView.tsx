import { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calculator,
  FileDown,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderPlus,
  ImagePlus,
  Layers,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DcpFormulaId,
  DcpReadingRow,
  DcpTestRecord,
  Project,
  ReadingUnit,
} from '../types/extensometer';
import {
  DCP_FORMULAS,
  buildDcpLookupTable,
  computeDcpAnalysis,
  createDefaultDcpTest,
  createSampleDcpTest,
  downloadDcpTemplateExcel,
  estimateModulusMpaFromCbr,
  parseDcpReadingsExcel,
} from '../utils/dcpUtils';
import {
  exportDcpReportToDocx,
  exportDcpReportToExcel,
  exportDcpReportToPdf,
} from '../utils/dcpExport';
import { roundPrecision } from '../utils/calculations';

interface DcpCbrViewProps {
  project: Project;
  projects: Project[];
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string, unit: ReadingUnit, client?: string) => void;
  onDeleteProject: (projectId: string) => void;
  onSaveDcpTests: (projectId: string, tests: DcpTestRecord[]) => void;
  onNotify: (message: string) => void;
}

export function DcpCbrView({
  project,
  projects,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onSaveDcpTests,
  onNotify,
}: DcpCbrViewProps) {
  const tests = useMemo(() => project.dcpTests ?? [], [project.dcpTests]);
  const [selectedTestId, setSelectedTestId] = useState<string>(
    () => tests[0]?.id ?? ''
  );
  const [useLogCbrScale, setUseLogCbrScale] = useState(false);
  const [showLookupChart, setShowLookupChart] = useState(false);
  const [showLogoConfig, setShowLogoConfig] = useState(false);

  // Inline Project Selector / New Project state (matching 3D Surveys, Levelling & Tunnel Monitoring)
  const [showNewProjForm, setShowNewProjForm] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjClient, setNewProjClient] = useState('');
  const [confirmClearData, setConfirmClearData] = useState(false);
  const [confirmDeleteProj, setConfirmDeleteProj] = useState(false);

  // Quick single-reading converter
  const [quickDeltaDepthMm, setQuickDeltaDepthMm] = useState('45');
  const [quickBlows, setQuickBlows] = useState('3');

  // New reading input row
  const [newBlows, setNewBlows] = useState('');
  const [newDepth, setNewDepth] = useState('');
  const [newNote, setNewNote] = useState('');

  // Interactive chart hover state
  const [hoverIntervalIdx, setHoverIntervalIdx] = useState<number | null>(null);
  const [hoverReadingIdx, setHoverReadingIdx] = useState<number | null>(null);

  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const activeTest = useMemo(
    () => tests.find((t) => t.id === selectedTestId) ?? tests[0] ?? null,
    [tests, selectedTestId]
  );

  const analysis = useMemo(
    () => (activeTest ? computeDcpAnalysis(activeTest) : null),
    [activeTest]
  );

  const lookupRows = useMemo(
    () =>
      buildDcpLookupTable(activeTest?.formulaId ?? 'trl_road_note_31'),
    [activeTest?.formulaId]
  );

  const quickCalc = useMemo(() => {
    const d = Number(quickDeltaDepthMm);
    const b = Number(quickBlows);
    const formula =
      DCP_FORMULAS[activeTest?.formulaId ?? 'trl_road_note_31'];
    if (!Number.isFinite(d) || !Number.isFinite(b) || b <= 0 || d <= 0) {
      return null;
    }
    const dn = d / b;
    const raw = formula.computeCbr(dn);
    const cbr = roundPrecision(Math.min(100, Math.max(0.1, raw)), 1);
    return {
      dn: roundPrecision(dn, 2),
      cbr,
      modulusMpa: estimateModulusMpaFromCbr(cbr),
    };
  }, [quickDeltaDepthMm, quickBlows, activeTest?.formulaId]);

  const updateTest = (updater: (cur: DcpTestRecord) => DcpTestRecord) => {
    if (!activeTest) return;
    const next = tests.map((t) => (t.id === activeTest.id ? updater(t) : t));
    onSaveDcpTests(project.id, next);
  };

  const handleCreateTest = () => {
    const created = createDefaultDcpTest(tests.length + 1);
    onSaveDcpTests(project.id, [...tests, created]);
    setSelectedTestId(created.id);
    onNotify(`Created ${created.testId}`);
  };

  const handleLoadSample = () => {
    const sample = createSampleDcpTest();
    onSaveDcpTests(project.id, [...tests, sample]);
    setSelectedTestId(sample.id);
    onNotify('Loaded demo multi-layer DCP test with soft clay pocket');
  };

  const handleDeleteActiveTest = () => {
    if (!activeTest) return;
    const remaining = tests.filter((t) => t.id !== activeTest.id);
    onSaveDcpTests(project.id, remaining);
    setSelectedTestId(remaining[0]?.id ?? '');
    onNotify(`Deleted ${activeTest.testId}`);
  };

  const handleImportExcel = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const rows = await parseDcpReadingsExcel(file);
      if (activeTest) {
        updateTest((cur) => ({ ...cur, readings: rows }));
        onNotify(`Imported ${rows.length} DCP readings into ${activeTest.testId}`);
      } else {
        const created: DcpTestRecord = {
          ...createDefaultDcpTest(tests.length + 1),
          testId: file.name.replace(/\.[^.]+$/, '').slice(0, 28) || 'DCP-01',
          readings: rows,
        };
        onSaveDcpTests(project.id, [...tests, created]);
        setSelectedTestId(created.id);
        onNotify(`Created ${created.testId} with ${rows.length} imported readings`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to parse DCP Excel.');
    }
  };

  const handleLogoFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeTest) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateTest((cur) => ({
          ...cur,
          companyLogoDataUrl: reader.result as string,
          useDefaultLogo: true,
        }));
        onNotify('Updated company logo for DCP reports');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddReadingRow = () => {
    if (!activeTest || !analysis) return;
    const last = analysis.sortedReadings[analysis.sortedReadings.length - 1];
    const bVal = newBlows.trim()
      ? Number(newBlows)
      : (last?.cumulativeBlows ?? 0) + 5;
    const dVal = Number(newDepth);
    if (!Number.isFinite(bVal) || !Number.isFinite(dVal) || dVal < 0) {
      onNotify('Enter a valid depth in mm.');
      return;
    }
    const nextRow: DcpReadingRow = {
      id: `dcp-r-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      cumulativeBlows: Math.max(0, bVal),
      depthMm: roundPrecision(dVal, 1),
      notes: newNote.trim() || undefined,
    };
    updateTest((cur) => ({
      ...cur,
      readings: [...cur.readings, nextRow],
    }));
    setNewBlows(String(Math.max(0, bVal) + 5));
    setNewDepth('');
    setNewNote('');
  };

  const toggleManualBoundary = (depthMm: number) => {
    if (!activeTest) return;
    const target = Math.round(depthMm);
    const curManual = activeTest.manualLayerDepthsMm ?? [];
    const exists = curManual.some((d) => Math.abs(d - target) < 2);
    updateTest((cur) => ({
      ...cur,
      manualLayerDepthsMm: exists
        ? (cur.manualLayerDepthsMm ?? []).filter((d) => Math.abs(d - target) >= 2)
        : [...(cur.manualLayerDepthsMm ?? []), target],
    }));
  };

  // Chart geometry helpers
  const chartData = useMemo(() => {
    if (!analysis || analysis.sortedReadings.length < 2) return null;
    const minDepth = analysis.sortedReadings[0].depthMm;
    const maxDepthRaw =
      analysis.sortedReadings[analysis.sortedReadings.length - 1].depthMm;
    const maxDepth = Math.max(
      minDepth + 100,
      Math.ceil(maxDepthRaw / 100) * 100
    );
    const maxBlowsRaw = Math.max(
      10,
      ...analysis.sortedReadings.map((r) => r.cumulativeBlows)
    );
    const maxBlows = Math.ceil(maxBlowsRaw / 10) * 10;

    const W = 560;
    const H = 400;
    const padL = 62;
    const padR = 24;
    const padT = 24;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const yOfDepth = (d: number) =>
      padT + ((d - minDepth) / Math.max(1, maxDepth - minDepth)) * plotH;
    const xOfBlows = (b: number) =>
      padL + (b / Math.max(1, maxBlows)) * plotW;
    const xOfCbr = (cbr: number) => {
      const safe = Math.max(0.5, Math.min(100, cbr));
      if (useLogCbrScale) {
        const minLog = Math.log10(1);
        const maxLog = Math.log10(100);
        const valLog = Math.log10(Math.max(1, safe));
        return padL + ((valLog - minLog) / (maxLog - minLog)) * plotW;
      }
      return padL + (safe / 100) * plotW;
    };

    const depthStep = maxDepth > 1200 ? 200 : 100;
    const depthTicks: number[] = [];
    for (
      let d = Math.ceil(minDepth / depthStep) * depthStep;
      d <= maxDepth;
      d += depthStep
    ) {
      depthTicks.push(d);
    }

    const blowStep = maxBlows <= 40 ? 5 : maxBlows <= 100 ? 10 : 20;
    const blowTicks: number[] = [];
    for (let b = 0; b <= maxBlows; b += blowStep) {
      blowTicks.push(b);
    }

    const cbrTicks = useLogCbrScale
      ? [1, 2, 5, 10, 20, 50, 100]
      : [0, 20, 40, 60, 80, 100];

    const blowsPath = analysis.sortedReadings
      .map(
        (r, idx) =>
          `${idx === 0 ? 'M' : 'L'} ${xOfBlows(r.cumulativeBlows).toFixed(1)} ${yOfDepth(r.depthMm).toFixed(1)}`
      )
      .join(' ');

    const steppedCbrPath = analysis.intervals
      .map((iv, idx) => {
        const x = xOfCbr(iv.cbrPct).toFixed(1);
        const y1 = yOfDepth(iv.fromDepthMm).toFixed(1);
        const y2 = yOfDepth(iv.toDepthMm).toFixed(1);
        return idx === 0
          ? `M ${padL} ${y1} L ${x} ${y1} L ${x} ${y2}`
          : `L ${x} ${y1} L ${x} ${y2}`;
      })
      .join(' ');

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      minDepth,
      maxDepth,
      maxBlows,
      depthTicks,
      blowTicks,
      cbrTicks,
      yOfDepth,
      xOfBlows,
      xOfCbr,
      blowsPath,
      steppedCbrPath,
    };
  }, [analysis, useLogCbrScale]);

  const activeLogoPreviewSrc = useMemo(() => {
    if (!activeTest) return '/assets/aistudio/image_59022db4.png';
    if (activeTest.companyLogoDataUrl) return activeTest.companyLogoDataUrl;
    if (activeTest.useDefaultLogo !== false) {
      return '/assets/aistudio/image_59022db4.png';
    }
    return null;
  }, [activeTest]);

  return (
    <div className="space-y-4">
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleImportExcel}
        className="hidden"
      />
      <input
        ref={logoInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        onChange={handleLogoFileChange}
        className="hidden"
      />

      {/* Project Selector & New Project Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="dcp-project-select"
              className="text-xs font-bold uppercase tracking-wide text-slate-500"
            >
              Project:
            </label>
            <select
              id="dcp-project-select"
              value={project.id}
              onChange={(e) => {
                setConfirmDeleteProj(false);
                setConfirmClearData(false);
                onSelectProject(e.target.value);
              }}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.dcpTests?.length
                    ? ` (${p.dcpTests.length} DCP test${p.dcpTests.length === 1 ? '' : 's'})`
                    : ''}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowNewProjForm((v) => !v)}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <FolderPlus className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>New Project</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tests.length > 0 &&
              (!confirmClearData ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearData(true)}
                  className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Trash2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Clear DCP Tests</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1">
                  <span className="text-xs font-semibold text-amber-900">
                    Clear all DCP tests?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onSaveDcpTests(project.id, []);
                      setSelectedTestId('');
                      setConfirmClearData(false);
                      onNotify('Cleared DCP tests for this project');
                    }}
                    className="rounded-lg bg-amber-700 px-2.5 py-1 text-xs font-bold text-white"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearData(false)}
                    className="rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-700"
                  >
                    No
                  </button>
                </div>
              ))}

            {projects.length > 1 &&
              (!confirmDeleteProj ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteProj(true)}
                  className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Remove Project</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1">
                  <span className="text-xs font-semibold text-rose-900">
                    Delete project?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteProject(project.id);
                      setConfirmDeleteProj(false);
                    }}
                    className="rounded-lg bg-rose-700 px-2.5 py-1 text-xs font-bold text-white"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteProj(false)}
                    className="rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              ))}
          </div>
        </div>

        {showNewProjForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newProjName.trim()) return;
              onCreateProject(
                newProjName.trim(),
                'm',
                newProjClient.trim() || undefined
              );
              setNewProjName('');
              setNewProjClient('');
              setShowNewProjForm(false);
            }}
            className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 border-t border-slate-100"
          >
            <input
              type="text"
              value={newProjName}
              onChange={(e) => setNewProjName(e.target.value)}
              placeholder="New project name..."
              required
              autoFocus
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
            />
            <input
              type="text"
              value={newProjClient}
              onChange={(e) => setNewProjClient(e.target.value)}
              placeholder="Client (optional)"
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="min-h-[40px] flex-1 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
              >
                Create Project
              </button>
              <button
                type="button"
                onClick={() => setShowNewProjForm(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Top Workspace Header + Exports + Logo Selector */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              {project.name} · DCP to CBR Converter
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Dynamic Cone Penetrometer analysis · TRL Road Note 31 / ASTM D6951 / CSIR · Breakpoint layer detection
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCreateTest}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>New DCP Test</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSample}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs sm:text-sm font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>Load Demo Profile</span>
            </button>
            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileUp className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />
              <span>Import Excel</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await downloadDcpTemplateExcel();
                onNotify(res.message);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Template</span>
            </button>
          </div>
        </div>

        {/* Test selector + Report Export Bar (Excel / PDF / Word + Company Logo) */}
        {activeTest && (
          <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="dcp-test-select"
                className="text-xs font-semibold text-slate-600"
              >
                Active Test:
              </label>
              <select
                id="dcp-test-select"
                value={activeTest.id}
                onChange={(e) => setSelectedTestId(e.target.value)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
              >
                {tests.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.testId}
                    {t.location ? ` · ${t.location}` : ''} ({t.readings.length} pts)
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleDeleteActiveTest}
                title="Delete active DCP test"
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowLogoConfig((v) => !v)}
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap ${
                  showLogoConfig
                    ? 'border-sky-300 bg-sky-50 text-sky-900'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <ImagePlus className="w-3.5 h-3.5 text-sky-700 shrink-0" aria-hidden="true" />
                <span>Company Logo</span>
              </button>
              <button
                type="button"
                disabled={!analysis || analysis.intervals.length === 0}
                onClick={async () => {
                  const res = await exportDcpReportToExcel(
                    project,
                    activeTest,
                    useLogCbrScale
                  );
                  onNotify(res.message);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>Export Excel</span>
              </button>
              <button
                type="button"
                disabled={!analysis || analysis.intervals.length === 0}
                onClick={async () => {
                  const res = await exportDcpReportToPdf(
                    project,
                    activeTest,
                    useLogCbrScale
                  );
                  onNotify(res.message);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300 whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Export PDF</span>
              </button>
              <button
                type="button"
                disabled={!analysis || analysis.intervals.length === 0}
                onClick={async () => {
                  const res = await exportDcpReportToDocx(
                    project,
                    activeTest,
                    useLogCbrScale
                  );
                  onNotify(res.message);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300 whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Export Word (.docx)</span>
              </button>
            </div>
          </div>
        )}

        {/* Company Logo Inserter Drawer (Before Export) */}
        {activeTest && showLogoConfig && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {activeLogoPreviewSrc ? (
                <img
                  src={activeLogoPreviewSrc}
                  alt="Company report logo"
                  referrerPolicy="no-referrer"
                  className="h-12 max-w-[160px] rounded-lg border border-slate-200 bg-white object-contain p-1"
                />
              ) : (
                <div className="h-12 w-28 rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center text-[11px] text-slate-400">
                  No logo
                </div>
              )}
              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-900">
                  Report Header Logo &amp; Company Name
                </div>
                <input
                  type="text"
                  value={activeTest.companyName ?? ''}
                  onChange={(e) =>
                    updateTest((cur) => ({ ...cur, companyName: e.target.value }))
                  }
                  placeholder="Optional Company / Client Name"
                  className="min-h-[34px] w-60 max-w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
              >
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Upload Logo Image</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  updateTest((cur) => ({
                    ...cur,
                    companyLogoDataUrl: null,
                    useDefaultLogo: true,
                  }))
                }
                className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Use Default Logo
              </button>
              <button
                type="button"
                onClick={() =>
                  updateTest((cur) => ({
                    ...cur,
                    companyLogoDataUrl: null,
                    useDefaultLogo: false,
                  }))
                }
                className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Hide Logo
              </button>
            </div>
          </div>
        )}
      </div>

      {!activeTest || !analysis ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <h2 className="text-lg font-bold text-slate-900">
            No DCP-to-CBR Tests Yet
          </h2>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Create a new DCP test, import field blows &amp; penetration depths from Excel, or load the multi-layer demo profile to generate Cumulative Blows vs. Depth &amp; CBR profiles.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleLoadSample}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              <span>Load Demo Profile</span>
            </button>
            <button
              type="button"
              onClick={handleCreateTest}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Start Blank Test</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Engineering KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">
                Max Depth / Total Blows
              </div>
              <div className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-900">
                {analysis.totalDepthMm} <span className="text-xs font-normal text-slate-500">mm</span>
                {' · '}
                {analysis.totalBlows} <span className="text-xs font-normal text-slate-500">bl</span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">
                Weighted Mean CBR
              </div>
              <div className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-900">
                {analysis.weightedMeanCbrPct !== null
                  ? `${analysis.weightedMeanCbrPct.toFixed(1)}%`
                  : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">
                Minimum Interval CBR
              </div>
              <div
                className={`mt-1 text-xl font-mono tabular-nums font-bold ${
                  analysis.minIntervalCbrPct !== null &&
                  analysis.minIntervalCbrPct < activeTest.targetCbrPct
                    ? 'text-rose-600'
                    : 'text-slate-900'
                }`}
              >
                {analysis.minIntervalCbrPct !== null
                  ? `${analysis.minIntervalCbrPct.toFixed(1)}%`
                  : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">
                DSN800 / Detected Layers
              </div>
              <div className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-900">
                {analysis.dsn800Blows !== null ? `${analysis.dsn800Blows} bl` : 'N/A'}
                {' · '}
                {analysis.layers.length} layers
              </div>
            </div>
          </div>

          {/* Soft-Pocket Engineering Alert (text-first, explicit label) */}
          {analysis.softPocketLayers.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 flex items-start gap-2.5 text-xs sm:text-sm text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="font-bold">Soft Pocket Detected Beneath Stiffer Crust: </span>
                {analysis.softPocketLayers
                  .map(
                    (l) =>
                      `Layer ${l.layerNumber} (${l.fromDepthMm}–${l.toDepthMm} mm): ${l.cbrPct}% CBR [${l.strengthLabel}]`
                  )
                  .join(' · ')}
              </div>
            </div>
          )}

          {/* Two Side-by-Side Graphical Plots */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Side-by-Side Penetration &amp; CBR Depth Profiles
                </h2>
                <p className="text-xs text-slate-500">
                  Breakpoints where the Blows vs. Depth curve bends sharply mark pavement layer boundaries. Click any interval depth in the table below to pin/unpin a manual boundary.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeTest.autoDetectLayers}
                    onChange={(e) =>
                      updateTest((cur) => ({
                        ...cur,
                        autoDetectLayers: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300"
                  />
                  <span>Auto Breakpoints</span>
                </label>
                {activeTest.autoDetectLayers && (
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <span>Sensitivity</span>
                    <input
                      type="range"
                      min={1.0}
                      max={2.6}
                      step={0.1}
                      value={activeTest.layerSensitivity}
                      onChange={(e) =>
                        updateTest((cur) => ({
                          ...cur,
                          layerSensitivity: Number(e.target.value),
                        }))
                      }
                      className="w-20"
                    />
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => setUseLogCbrScale((v) => !v)}
                  className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-semibold ${
                    useLogCbrScale
                      ? 'border-sky-300 bg-sky-50 text-sky-900'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {useLogCbrScale ? 'CBR Scale: Log' : 'CBR Scale: Linear'}
                </button>
              </div>
            </div>

            {chartData ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Chart 1: Cumulative Blows vs Depth */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900">
                      1. Cumulative Blows vs. Depth (mm)
                    </span>
                    <span className="font-mono text-slate-500">
                      Slope = ΔDepth / ΔBlows (DN)
                    </span>
                  </div>
                  <svg
                    viewBox={`0 0 ${chartData.W} ${chartData.H}`}
                    className="w-full h-auto bg-white rounded border border-slate-200"
                  >
                    {/* Depth gridlines */}
                    {chartData.depthTicks.map((d) => {
                      const y = chartData.yOfDepth(d);
                      return (
                        <g key={`d1-${d}`}>
                          <line
                            x1={chartData.padL}
                            y1={y}
                            x2={chartData.W - chartData.padR}
                            y2={y}
                            stroke="#E2E8F0"
                            strokeWidth={1}
                          />
                          <text
                            x={chartData.padL - 8}
                            y={y + 4}
                            textAnchor="end"
                            fontSize={10}
                            fontFamily="monospace"
                            fill="#475569"
                          >
                            {d}
                          </text>
                        </g>
                      );
                    })}
                    {/* Blows gridlines */}
                    {chartData.blowTicks.map((b) => {
                      const x = chartData.xOfBlows(b);
                      return (
                        <g key={`b1-${b}`}>
                          <line
                            x1={x}
                            y1={chartData.padT}
                            x2={x}
                            y2={chartData.H - chartData.padB}
                            stroke="#E2E8F0"
                            strokeWidth={1}
                          />
                          <text
                            x={x}
                            y={chartData.H - chartData.padB + 15}
                            textAnchor="middle"
                            fontSize={10}
                            fontFamily="monospace"
                            fill="#475569"
                          >
                            {b}
                          </text>
                        </g>
                      );
                    })}

                    {/* Breakpoint lines */}
                    {analysis.breakpointDepthsMm.map((bpD) => {
                      const y = chartData.yOfDepth(bpD);
                      return (
                        <g key={`bp1-${bpD}`}>
                          <line
                            x1={chartData.padL}
                            y1={y}
                            x2={chartData.W - chartData.padR}
                            y2={y}
                            stroke="#D97706"
                            strokeWidth={1.6}
                            strokeDasharray="5 4"
                          />
                          <text
                            x={chartData.W - chartData.padR - 4}
                            y={y - 4}
                            textAnchor="end"
                            fontSize={10}
                            fontWeight="bold"
                            fill="#B45309"
                          >
                            Breakpoint {bpD} mm
                          </text>
                        </g>
                      );
                    })}

                    {/* Main blows vs depth line */}
                    <path
                      d={chartData.blowsPath}
                      fill="none"
                      stroke="#0284C7"
                      strokeWidth={2.5}
                    />

                    {/* Data vertices */}
                    {analysis.sortedReadings.map((r, idx) => {
                      const cx = chartData.xOfBlows(r.cumulativeBlows);
                      const cy = chartData.yOfDepth(r.depthMm);
                      const isBp = analysis.breakpointDepthsMm.some(
                        (bp) => Math.abs(bp - r.depthMm) < 1.5
                      );
                      return (
                        <circle
                          key={r.id}
                          cx={cx}
                          cy={cy}
                          r={isBp ? 5 : hoverReadingIdx === idx ? 5 : 3.2}
                          fill={isBp ? '#D97706' : '#0284C7'}
                          stroke="#FFFFFF"
                          strokeWidth={1.2}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoverReadingIdx(idx)}
                          onMouseLeave={() => setHoverReadingIdx(null)}
                        />
                      );
                    })}

                    {/* Plot frame & axis titles */}
                    <rect
                      x={chartData.padL}
                      y={chartData.padT}
                      width={chartData.plotW}
                      height={chartData.plotH}
                      fill="none"
                      stroke="#334155"
                      strokeWidth={1.2}
                    />
                    <text
                      x={chartData.padL + chartData.plotW / 2}
                      y={chartData.H - 6}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight="600"
                      fill="#0F172A"
                    >
                      Cumulative Blows (N)
                    </text>
                    <text
                      x={16}
                      y={chartData.padT + chartData.plotH / 2}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight="600"
                      fill="#0F172A"
                      transform={`rotate(-90 16 ${chartData.padT + chartData.plotH / 2})`}
                    >
                      Depth (mm)
                    </text>
                  </svg>
                  <div className="min-h-[20px] text-[11px] font-mono text-slate-600">
                    {hoverReadingIdx !== null && analysis.sortedReadings[hoverReadingIdx]
                      ? `Blows: ${analysis.sortedReadings[hoverReadingIdx].cumulativeBlows} · Depth: ${analysis.sortedReadings[hoverReadingIdx].depthMm} mm`
                      : 'Hover curve nodes to inspect cumulative blows & depth'}
                  </div>
                </div>

                {/* Chart 2: Estimated CBR (%) vs Depth */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900">
                      2. Estimated CBR (%) vs. Depth Profile
                    </span>
                    <span className="font-mono text-slate-500">
                      {analysis.formula.shortName} · Target {activeTest.targetCbrPct}%
                    </span>
                  </div>
                  <svg
                    viewBox={`0 0 ${chartData.W} ${chartData.H}`}
                    className="w-full h-auto bg-white rounded border border-slate-200"
                  >
                    {/* Depth gridlines */}
                    {chartData.depthTicks.map((d) => {
                      const y = chartData.yOfDepth(d);
                      return (
                        <g key={`d2-${d}`}>
                          <line
                            x1={chartData.padL}
                            y1={y}
                            x2={chartData.W - chartData.padR}
                            y2={y}
                            stroke="#E2E8F0"
                            strokeWidth={1}
                          />
                          <text
                            x={chartData.padL - 8}
                            y={y + 4}
                            textAnchor="end"
                            fontSize={10}
                            fontFamily="monospace"
                            fill="#475569"
                          >
                            {d}
                          </text>
                        </g>
                      );
                    })}
                    {/* CBR gridlines */}
                    {chartData.cbrTicks.map((c) => {
                      const x = chartData.xOfCbr(c);
                      return (
                        <g key={`c2-${c}`}>
                          <line
                            x1={x}
                            y1={chartData.padT}
                            x2={x}
                            y2={chartData.H - chartData.padB}
                            stroke="#E2E8F0"
                            strokeWidth={1}
                          />
                          <text
                            x={x}
                            y={chartData.H - chartData.padB + 15}
                            textAnchor="middle"
                            fontSize={10}
                            fontFamily="monospace"
                            fill="#475569"
                          >
                            {c}%
                          </text>
                        </g>
                      );
                    })}

                    {/* Stepped CBR bars */}
                    {analysis.intervals.map((iv, idx) => {
                      const y1 = chartData.yOfDepth(iv.fromDepthMm);
                      const y2 = chartData.yOfDepth(iv.toDepthMm);
                      const xRight = chartData.xOfCbr(iv.cbrPct);
                      const isLow = iv.cbrPct < activeTest.targetCbrPct;
                      return (
                        <rect
                          key={iv.rowId}
                          x={chartData.padL}
                          y={y1}
                          width={Math.max(2, xRight - chartData.padL)}
                          height={Math.max(1, y2 - y1)}
                          fill={
                            hoverIntervalIdx === idx
                              ? isLow
                                ? 'rgba(220, 38, 38, 0.45)'
                                : 'rgba(13, 148, 136, 0.4)'
                              : isLow
                              ? 'rgba(239, 68, 68, 0.25)'
                              : 'rgba(13, 148, 136, 0.2)'
                          }
                          className="cursor-pointer"
                          onMouseEnter={() => setHoverIntervalIdx(idx)}
                          onMouseLeave={() => setHoverIntervalIdx(null)}
                        />
                      );
                    })}

                    {/* Breakpoint lines */}
                    {analysis.breakpointDepthsMm.map((bpD) => {
                      const y = chartData.yOfDepth(bpD);
                      return (
                        <line
                          key={`bp2-${bpD}`}
                          x1={chartData.padL}
                          y1={y}
                          x2={chartData.W - chartData.padR}
                          y2={y}
                          stroke="#D97706"
                          strokeWidth={1.5}
                          strokeDasharray="5 4"
                        />
                      );
                    })}

                    {/* Target CBR vertical line */}
                    {activeTest.targetCbrPct > 0 && (
                      <g>
                        <line
                          x1={chartData.xOfCbr(activeTest.targetCbrPct)}
                          y1={chartData.padT}
                          x2={chartData.xOfCbr(activeTest.targetCbrPct)}
                          y2={chartData.H - chartData.padB}
                          stroke="#DC2626"
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                        />
                        <text
                          x={chartData.xOfCbr(activeTest.targetCbrPct) + 4}
                          y={chartData.padT + 14}
                          fontSize={10}
                          fontWeight="bold"
                          fill="#DC2626"
                        >
                          Target {activeTest.targetCbrPct}%
                        </text>
                      </g>
                    )}

                    {/* Stepped CBR outline */}
                    {chartData.steppedCbrPath && (
                      <path
                        d={chartData.steppedCbrPath}
                        fill="none"
                        stroke="#0F766E"
                        strokeWidth={2.2}
                      />
                    )}

                    <rect
                      x={chartData.padL}
                      y={chartData.padT}
                      width={chartData.plotW}
                      height={chartData.plotH}
                      fill="none"
                      stroke="#334155"
                      strokeWidth={1.2}
                    />
                    <text
                      x={chartData.padL + chartData.plotW / 2}
                      y={chartData.H - 6}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight="600"
                      fill="#0F172A"
                    >
                      Estimated CBR (%)
                    </text>
                    <text
                      x={16}
                      y={chartData.padT + chartData.plotH / 2}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight="600"
                      fill="#0F172A"
                      transform={`rotate(-90 16 ${chartData.padT + chartData.plotH / 2})`}
                    >
                      Depth (mm)
                    </text>
                  </svg>
                  <div className="min-h-[20px] text-[11px] font-mono text-slate-600">
                    {hoverIntervalIdx !== null && analysis.intervals[hoverIntervalIdx]
                      ? `${analysis.intervals[hoverIntervalIdx].fromDepthMm}–${analysis.intervals[hoverIntervalIdx].toDepthMm} mm · DN ${analysis.intervals[hoverIntervalIdx].dnMmPerBlow} mm/bl · CBR ${analysis.intervals[hoverIntervalIdx].cbrPct}% (${analysis.intervals[hoverIntervalIdx].strengthLabel})`
                      : 'Hover stepped depth intervals to inspect CBR (%) & soil class'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                Add at least 2 reading rows (e.g. 0 blows at 0 mm and first penetration increment) to plot the graphs.
              </div>
            )}
          </div>

          {/* Test Metadata, Formula Verification & Quick Calculator */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-2 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <SlidersHorizontal className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  <span>Test Details &amp; Correlation Equation</span>
                </h2>
                <button
                  type="button"
                  onClick={() => setShowLookupChart((v) => !v)}
                  className="text-xs font-semibold text-sky-700 hover:underline"
                >
                  {showLookupChart ? 'Hide Lookup Chart' : 'View DN → CBR Lookup Chart'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Test ID</label>
                  <input
                    type="text"
                    value={activeTest.testId}
                    onChange={(e) => updateTest((cur) => ({ ...cur, testId: e.target.value }))}
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Location / Chainage</label>
                  <input
                    type="text"
                    value={activeTest.location}
                    onChange={(e) => updateTest((cur) => ({ ...cur, location: e.target.value }))}
                    placeholder="e.g. Haul Road TP-04"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Test Date</label>
                  <input
                    type="date"
                    value={activeTest.testDate}
                    onChange={(e) => updateTest((cur) => ({ ...cur, testDate: e.target.value }))}
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Operator</label>
                  <input
                    type="text"
                    value={activeTest.operator ?? ''}
                    onChange={(e) => updateTest((cur) => ({ ...cur, operator: e.target.value }))}
                    placeholder="Engineer name"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Verified DCP-to-CBR Correlation Formula
                  </label>
                  <select
                    value={activeTest.formulaId}
                    onChange={(e) =>
                      updateTest((cur) => ({
                        ...cur,
                        formulaId: e.target.value as DcpFormulaId,
                      }))
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 font-semibold"
                  >
                    {Object.values(DCP_FORMULAS).map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Cone Angle / Mass
                  </label>
                  <select
                    value={String(activeTest.coneAngleDeg)}
                    onChange={(e) =>
                      updateTest((cur) => ({
                        ...cur,
                        coneAngleDeg: Number(e.target.value) === 30 ? 30 : 60,
                      }))
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5"
                  >
                    <option value="60">60° Cone · 8 kg</option>
                    <option value="30">30° Cone · 8 kg</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Target Design CBR (%)
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    value={activeTest.targetCbrPct}
                    onChange={(e) =>
                      updateTest((cur) => ({
                        ...cur,
                        targetCbrPct: Math.max(0.5, Number(e.target.value) || 5),
                      }))
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono"
                  />
                </div>
              </div>

              {/* Verified Formula Display */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-1">
                <div className="font-mono font-semibold text-slate-900">
                  {analysis.formula.equationText}
                </div>
                <div className="text-slate-600">
                  {analysis.formula.reference} · {analysis.formula.applicability} ·{' '}
                  <span className="font-mono">Mr = 17.6 · CBR^0.64 MPa</span> (Powell et al. / TRL)
                </div>
              </div>
            </div>

            {/* Instant Single-Interval Converter */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Calculator className="w-4 h-4 text-sky-700" aria-hidden="true" />
                <span>Quick DN → CBR Calculator</span>
              </h2>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    ΔDepth (mm)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={quickDeltaDepthMm}
                    onChange={(e) => setQuickDeltaDepthMm(e.target.value)}
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Blows (ΔN)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={quickBlows}
                    onChange={(e) => setQuickBlows(e.target.value)}
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono"
                  />
                </div>
              </div>
              {quickCalc ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Calculated Result ({analysis.formula.shortName})
                  </div>
                  <div className="text-2xl font-mono tabular-nums font-bold text-slate-900">
                    {quickCalc.cbr.toFixed(1)}% <span className="text-xs font-normal text-slate-500">CBR</span>
                  </div>
                  <div className="text-xs font-mono text-slate-600">
                    DN: {quickCalc.dn} mm/blow · Est. Mr: {quickCalc.modulusMpa} MPa
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Enter positive depth and blows.</p>
              )}
            </div>
          </div>

          {/* Optional DN -> CBR Reference Lookup Chart */}
          {showLookupChart && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
              <h2 className="text-sm font-bold text-slate-900">
                DN (mm/blow) → Estimated CBR (%) Lookup Chart ({analysis.formula.shortName})
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800">
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">DN (mm/blow)</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">Blows / 100mm</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">Est. CBR (%)</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">Est. Mr (MPa)</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-left">Classification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lookupRows.map((lr) => (
                      <tr key={lr.dn} className="hover:bg-slate-50">
                        <td className="border border-slate-200 px-2.5 py-1 text-center font-mono tabular-nums">{lr.dn}</td>
                        <td className="border border-slate-200 px-2.5 py-1 text-center font-mono tabular-nums">{lr.blowsPer100mm}</td>
                        <td className="border border-slate-200 px-2.5 py-1 text-center font-mono tabular-nums font-bold">{lr.cbr.toFixed(1)}%</td>
                        <td className="border border-slate-200 px-2.5 py-1 text-center font-mono tabular-nums">{lr.modulusMpa}</td>
                        <td className="border border-slate-200 px-2.5 py-1">{lr.strength}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Interpreted Layers Summary */}
          {analysis.layers.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-amber-600" aria-hidden="true" />
                  <span>Interpreted Pavement / Soil Layers ({analysis.layers.length})</span>
                </h2>
                <span className="text-xs text-slate-500">
                  Breakpoints detected automatically from slope changes
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800">
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">Layer</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">Depth Range (mm)</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">Thickness (mm)</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">Blows</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">Mean DN (mm/bl)</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">Layer CBR (%)</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-center">Est. Mr (MPa)</th>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-left">Classification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.layers.map((l) => (
                      <tr
                        key={l.layerNumber}
                        className={l.isSoftPocket ? 'bg-rose-50/70' : 'hover:bg-slate-50'}
                      >
                        <td className="border border-slate-200 px-2.5 py-1.5 text-center font-mono font-bold">
                          L{l.layerNumber}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-center font-mono tabular-nums">
                          {l.fromDepthMm} – {l.toDepthMm}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-center font-mono tabular-nums">
                          {l.thicknessMm}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-center font-mono tabular-nums">
                          {l.blowsCount}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-center font-mono tabular-nums">
                          {l.meanDnMmPerBlow.toFixed(2)}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-center font-mono tabular-nums font-bold">
                          {l.cbrPct.toFixed(1)}%
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-center font-mono tabular-nums">
                          {l.modulusMpa}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5 font-medium">
                          {l.strengthLabel}
                          {l.isSoftPocket ? ' · Soft pocket beneath crust' : ''}
                          {l.isManualBoundary ? ' · Pinned boundary' : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Field Readings Entry & Interval Calculation Table */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              Field Blows &amp; Penetration Log ({analysis.sortedReadings.length} rows)
            </h2>

            <div className="flex flex-wrap items-end gap-2 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Cum. Blows
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={newBlows}
                  onChange={(e) => setNewBlows(e.target.value)}
                  placeholder={String(
                    (analysis.sortedReadings[analysis.sortedReadings.length - 1]
                      ?.cumulativeBlows ?? 0) + 5
                  )}
                  className="w-28 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Depth (mm)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={newDepth}
                  onChange={(e) => setNewDepth(e.target.value)}
                  placeholder="e.g. 210"
                  className="w-28 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 font-mono"
                />
              </div>
              <div className="flex-1 min-w-[160px]">
                <label className="block font-semibold text-slate-700 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="Layer change, refusal, wet..."
                  className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5"
                />
              </div>
              <button
                type="button"
                onClick={handleAddReadingRow}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3.5 font-semibold text-white hover:bg-sky-700"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Reading</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-800">
                    <th className="border border-slate-200 px-2 py-1.5 text-center">Cum. Blows</th>
                    <th className="border border-slate-200 px-2 py-1.5 text-center">Depth (mm)</th>
                    <th className="border border-slate-200 px-2 py-1.5 text-center">ΔDepth (mm)</th>
                    <th className="border border-slate-200 px-2 py-1.5 text-center">DN (mm/bl)</th>
                    <th className="border border-slate-200 px-2 py-1.5 text-center">Est. CBR (%)</th>
                    <th className="border border-slate-200 px-2 py-1.5 text-center">Mr (MPa)</th>
                    <th className="border border-slate-200 px-2 py-1.5 text-center">Boundary</th>
                    <th className="border border-slate-200 px-2 py-1.5 text-left">Notes</th>
                    <th className="border border-slate-200 px-2 py-1.5 text-center">Remove</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.sortedReadings.map((r, idx) => {
                    const iv = analysis.intervals.find((i) => i.rowId === r.id);
                    const isPinned = (activeTest.manualLayerDepthsMm ?? []).some(
                      (d) => Math.abs(d - r.depthMm) < 2
                    );
                    const isBreak = analysis.breakpointDepthsMm.some(
                      (d) => Math.abs(d - r.depthMm) < 2
                    );
                    return (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="border border-slate-200 px-2 py-1 text-center font-mono tabular-nums">
                          <input
                            type="number"
                            value={r.cumulativeBlows}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              updateTest((cur) => ({
                                ...cur,
                                readings: cur.readings.map((row) =>
                                  row.id === r.id ? { ...row, cumulativeBlows: val } : row
                                ),
                              }));
                            }}
                            className="w-16 rounded border border-slate-200 px-1.5 py-0.5 text-center font-mono"
                          />
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-center font-mono tabular-nums">
                          <input
                            type="number"
                            value={r.depthMm}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              updateTest((cur) => ({
                                ...cur,
                                readings: cur.readings.map((row) =>
                                  row.id === r.id ? { ...row, depthMm: val } : row
                                ),
                              }));
                            }}
                            className="w-20 rounded border border-slate-200 px-1.5 py-0.5 text-center font-mono"
                          />
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-center font-mono tabular-nums">
                          {iv ? iv.deltaDepthMm : '—'}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-center font-mono tabular-nums">
                          {iv ? iv.dnMmPerBlow.toFixed(2) : '—'}
                        </td>
                        <td
                          className={`border border-slate-200 px-2 py-1 text-center font-mono tabular-nums font-bold ${
                            iv && iv.cbrPct < activeTest.targetCbrPct
                              ? 'text-rose-600'
                              : 'text-slate-900'
                          }`}
                        >
                          {iv ? `${iv.cbrPct.toFixed(1)}%` : '—'}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-center font-mono tabular-nums">
                          {iv ? iv.modulusMpa : '—'}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-center">
                          {idx > 0 && idx < analysis.sortedReadings.length - 1 ? (
                            <button
                              type="button"
                              onClick={() => toggleManualBoundary(r.depthMm)}
                              className={`rounded px-2 py-0.5 text-[11px] font-semibold border ${
                                isPinned
                                  ? 'border-amber-400 bg-amber-100 text-amber-900'
                                  : isBreak
                                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                                  : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900'
                              }`}
                            >
                              {isPinned ? 'Pinned' : isBreak ? 'Auto' : 'Pin'}
                            </button>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="border border-slate-200 px-2 py-1">
                          <input
                            type="text"
                            value={r.notes ?? ''}
                            onChange={(e) => {
                              const notes = e.target.value;
                              updateTest((cur) => ({
                                ...cur,
                                readings: cur.readings.map((row) =>
                                  row.id === r.id ? { ...row, notes } : row
                                ),
                              }));
                            }}
                            placeholder="—"
                            className="w-full min-w-[120px] rounded border border-transparent hover:border-slate-200 focus:border-slate-300 px-1.5 py-0.5 text-xs"
                          />
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              updateTest((cur) => ({
                                ...cur,
                                readings: cur.readings.filter((row) => row.id !== r.id),
                              }))
                            }
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                            aria-label="Delete DCP row"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

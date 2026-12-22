import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileSpreadsheet,
  FolderPlus,
  Layers,
  Upload,
  Download,
} from 'lucide-react';
import { Project, ReadingSession, ReadingUnit } from '../types/extensometer';
import {
  BatchExcelImportItem,
  downloadSampleExcelTemplate,
  extractReadingsFromSheet,
  ParsedExcelSheet,
  parseExcelWorkbook,
  SheetOrientation,
} from '../utils/excel';
import {
  computePointDelta,
  findMagnetValue,
  formatDateTimeShort,
  formatDelta,
  formatReadingNumber,
  isReadingsBorehole,
} from '../utils/calculations';

interface ExcelImportViewProps {
  projects: Project[];
  activeProjectId: string | null;
  onImportReadings: (params: {
    targetProjectId: string | 'new';
    newProjectName?: string;
    targetBoreholeId: string | 'new';
    newBoreholeName?: string;
    location?: string;
    unit?: ReadingUnit;
    casingBottomDepth?: number;
    readings: ReadingSession[];
  }) => void;
  onBatchImport: (items: BatchExcelImportItem[]) => void;
}

interface SheetDraft {
  sheet: ParsedExcelSheet;
  include: boolean;
  orientation: SheetOrientation;
  projectName: string;
  boreholeName: string;
  extraction: ReturnType<typeof extractReadingsFromSheet>;
}

export function ExcelImportView({
  projects,
  activeProjectId,
  onImportReadings,
  onBatchImport,
}: ExcelImportViewProps) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<SheetDraft[]>([]);
  const [importScope, setImportScope] = useState<'all' | 'single'>('all');
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [parseError, setParseError] = useState<string | null>(null);

  const [fallbackProjectId, setFallbackProjectId] = useState<string>(
    activeProjectId || (projects.length > 0 ? projects[0].id : 'new')
  );

  // Single-sheet destination controls
  const [targetProjectId, setTargetProjectId] = useState<string>(
    activeProjectId || (projects.length > 0 ? projects[0].id : 'new')
  );
  const [newProjectName, setNewProjectName] = useState('');
  const [targetBoreholeId, setTargetBoreholeId] = useState<string>('new');
  const [newBoreholeName, setNewBoreholeName] = useState('');
  const [importSuccessMsg, setImportSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const defaultProjId =
      activeProjectId || (projects.length > 0 ? projects[0].id : 'new');
    if (
      drafts.length === 0 ||
      (fallbackProjectId !== 'new' &&
        !projects.some((p) => p.id === fallbackProjectId))
    ) {
      setFallbackProjectId(defaultProjId);
    }
    if (
      drafts.length === 0 ||
      (targetProjectId !== 'new' &&
        !projects.some((p) => p.id === targetProjectId))
    ) {
      setTargetProjectId(defaultProjId);
      setTargetBoreholeId('new');
    }
  }, [activeProjectId, projects, drafts.length, fallbackProjectId, targetProjectId]);

  const syncSingleSheetTarget = (draft: SheetDraft, fallbackName: string) => {
    const detectedProj = draft.projectName.trim();
    if (detectedProj) {
      const matched = projects.find(
        (p) => p.name.trim().toLowerCase() === detectedProj.toLowerCase()
      );
      if (matched) {
        setTargetProjectId(matched.id);
        setNewProjectName('');
      } else {
        setTargetProjectId('new');
        setNewProjectName(detectedProj);
      }
    } else {
      setTargetProjectId(
        activeProjectId || (projects.length > 0 ? projects[0].id : 'new')
      );
      setNewProjectName('');
    }
    setTargetBoreholeId('new');
    setNewBoreholeName(draft.boreholeName || fallbackName);
  };

  const handleFileSelected = async (file: File) => {
    setParseError(null);
    setImportSuccessMsg(null);
    setFileName(file.name);

    try {
      const parsedSheets = await parseExcelWorkbook(file);
      if (parsedSheets.length === 0) {
        setDrafts([]);
        setParseError(
          'No readable tabular sheets found in this workbook. Check the template format and try again.'
        );
        return;
      }

      const cleanFile = file.name.replace(/\.(xlsx|xls|csv)$/i, '');
      const nextDrafts: SheetDraft[] = parsedSheets.map((sh) => {
        const orientation = sh.recommendedOrientation;
        const extraction = extractReadingsFromSheet(sh, orientation);
        const bhName =
          sh.detectedBoreholeName ||
          (sh.sheetName !== 'Readings' ? sh.sheetName : cleanFile);

        return {
          sheet: sh,
          include: extraction.readings.length > 0,
          orientation,
          projectName: sh.detectedProjectName || '',
          boreholeName: bhName,
          extraction,
        };
      });

      setDrafts(nextDrafts);
      setSelectedSheetIdx(0);

      const readableTabs = nextDrafts.filter((d) => d.extraction.readings.length > 0);
      setImportScope(readableTabs.length > 1 ? 'all' : 'single');
      syncSingleSheetTarget(nextDrafts[0], cleanFile);
    } catch (err) {
      setParseError(
        err instanceof Error
          ? `Failed to parse spreadsheet: ${err.message}`
          : 'Could not read Excel file.'
      );
      setDrafts([]);
    }
  };

  const updateDraft = (idx: number, patch: Partial<SheetDraft>) => {
    setDrafts((prev) =>
      prev.map((d, i) => {
        if (i !== idx) return d;
        const nextOrientation = patch.orientation ?? d.orientation;
        const nextExtraction =
          patch.orientation && patch.orientation !== d.orientation
            ? extractReadingsFromSheet(d.sheet, nextOrientation)
            : d.extraction;
        const nextInclude =
          patch.include !== undefined
            ? patch.include
            : patch.orientation && nextExtraction.readings.length > 0
            ? true
            : d.include;

        return {
          ...d,
          ...patch,
          orientation: nextOrientation,
          extraction: nextExtraction,
          include: nextInclude,
        };
      })
    );
  };

  const handleSheetChange = (idx: number) => {
    setSelectedSheetIdx(idx);
    const d = drafts[idx];
    if (d) {
      syncSingleSheetTarget(d, d.sheet.sheetName);
    }
  };

  const activeDraft = drafts[selectedSheetIdx] ?? null;
  const selectedProject =
    targetProjectId !== 'new'
      ? projects.find((p) => p.id === targetProjectId) ?? null
      : null;

  const includedDrafts = drafts.filter(
    (d) => d.include && d.extraction.readings.length > 0
  );

  const handleConfirmBatchImport = () => {
    if (includedDrafts.length === 0) return;

    const items: BatchExcelImportItem[] = includedDrafts.map((d) => ({
      projectName: d.projectName.trim() || undefined,
      fallbackProjectId,
      boreholeName: d.boreholeName.trim() || d.sheet.sheetName,
      location: d.sheet.detectedLocation,
      unit: d.sheet.detectedUnit,
      casingBottomDepth: d.sheet.detectedCasingBottomDepth,
      readings: d.extraction.readings,
    }));

    const totalReadings = items.reduce((sum, it) => sum + it.readings.length, 0);
    onBatchImport(items);
    setImportSuccessMsg(
      `Imported ${items.length} borehole${items.length === 1 ? '' : 's'} (${totalReadings} readings).`
    );
  };

  const handleConfirmSingleImport = () => {
    if (!activeDraft || activeDraft.extraction.readings.length === 0) return;

    const projName =
      newProjectName.trim() ||
      activeDraft.projectName.trim() ||
      'Imported Extensometer Project';
    const bhName =
      newBoreholeName.trim() ||
      activeDraft.boreholeName.trim() ||
      activeDraft.sheet.sheetName ||
      'BH-Imported';

    onImportReadings({
      targetProjectId: targetProjectId === 'new' ? 'new' : targetProjectId,
      newProjectName: projName,
      targetBoreholeId:
        targetProjectId === 'new' || targetBoreholeId === 'new'
          ? 'new'
          : targetBoreholeId,
      newBoreholeName: bhName,
      location: activeDraft.sheet.detectedLocation,
      unit: activeDraft.sheet.detectedUnit,
      casingBottomDepth: activeDraft.sheet.detectedCasingBottomDepth,
      readings: activeDraft.extraction.readings,
    });

    setImportSuccessMsg(
      `Imported ${activeDraft.extraction.readings.length} readings into "${bhName}".`
    );
  };

  const resolveProjectBadge = (projName: string) => {
    const clean = projName.trim();
    if (!clean) {
      const fb =
        fallbackProjectId !== 'new'
          ? projects.find((p) => p.id === fallbackProjectId)?.name
          : null;
      return fb
        ? { text: `Fallback: ${fb}`, tone: 'text-slate-600' }
        : { text: 'Creates "Imported Extensometer Project"', tone: 'text-emerald-700' };
    }
    const existing = projects.find(
      (p) => p.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (existing) {
      return { text: `Matches existing "${existing.name}"`, tone: 'text-sky-700' };
    }
    return { text: `+ Creates new project "${clean}"`, tone: 'text-emerald-700' };
  };

  return (
    <div className="space-y-5">
      {/* Header & Upload Dropzone */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Import Readings from Excel
            </h2>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl">
              Upload an <span className="font-mono text-xs">.xlsx</span>,{' '}
              <span className="font-mono text-xs">.xls</span>, or{' '}
              <span className="font-mono text-xs">.csv</span> workbook. Multi-tab workbooks
              automatically treat each tab as a new borehole and assign or create the
              project specified at the top of each sheet.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={downloadSampleExcelTemplate}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Download Sample Template</span>
            </button>
          </div>
        </div>

        <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-6 py-8 text-center cursor-pointer hover:border-sky-500 hover:bg-sky-50/30 transition-colors">
          <Upload className="w-7 h-7 text-slate-400 mb-2" aria-hidden="true" />
          <span className="text-base font-semibold text-slate-900">
            {fileName ? `Selected: ${fileName}` : 'Choose Excel or CSV file to import'}
          </span>
          <span className="text-sm text-slate-600 mt-1">
            Supports single sheets or multi-tab project workbooks (one borehole per tab)
          </span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,text/comma-separated-values,application/octet-stream"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileSelected(f);
              e.target.value = '';
            }}
          />
        </label>

        {parseError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{parseError}</span>
          </div>
        )}

        {importSuccessMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
            <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{importSuccessMsg}</span>
          </div>
        )}
      </div>

      {/* Mapping & Preview Panel */}
      {drafts.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50/70 px-4 sm:px-5 py-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-sky-700" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-900">
                  {importScope === 'all'
                    ? `Multi-Tab Project Import (${drafts.length} tabs detected)`
                    : 'Import Mapping & Preview'}
                </h3>
              </div>

              {drafts.length > 1 && (
                <div className="flex items-center gap-1 rounded-xl bg-slate-200/70 p-1">
                  <button
                    type="button"
                    onClick={() => setImportScope('all')}
                    className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ${
                      importScope === 'all'
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-600'
                    }`}
                  >
                    <Layers className="w-4 h-4" aria-hidden="true" />
                    <span>All Tabs ({includedDrafts.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportScope('single')}
                    className={`min-h-[40px] rounded-lg px-3 py-1.5 text-sm font-medium ${
                      importScope === 'single'
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-600'
                    }`}
                  >
                    Single Sheet Preview
                  </button>
                </div>
              )}
            </div>

            {importScope === 'all' ? (
              <div className="space-y-3">
                <p className="text-sm text-slate-600">
                  Each checked tab will be created as a <strong>new borehole</strong> under
                  the project shown (matching an existing project by name, or creating a new
                  project automatically when the name is different).
                </p>

                {drafts.some((d) => d.include && !d.projectName.trim()) && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
                    <label className="text-sm font-medium text-slate-700 shrink-0">
                      Fallback project for tabs without a Project row:
                    </label>
                    <select
                      value={fallbackProjectId}
                      onChange={(e) => setFallbackProjectId(e.target.value)}
                      className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-medium text-slate-900"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                      <option value="new">+ Create New Project</option>
                    </select>
                  </div>
                )}
              </div>
            ) : (
              activeDraft && (
                <>
                  <div className="flex flex-wrap items-center gap-3">
                    {drafts.length > 1 && (
                      <div className="flex items-center gap-2">
                        <label className="text-sm font-medium text-slate-700">Sheet:</label>
                        <select
                          value={selectedSheetIdx}
                          onChange={(e) => handleSheetChange(Number(e.target.value))}
                          className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base sm:text-sm font-medium text-slate-900"
                        >
                          {drafts.map((d, idx) => (
                            <option key={d.sheet.sheetName} value={idx}>
                              {d.sheet.sheetName} ({d.extraction.readings.length} readings)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="flex items-center gap-1 rounded-xl bg-slate-200/70 p-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft(selectedSheetIdx, { orientation: 'points-as-rows' })
                        }
                        className={`min-h-[40px] rounded-lg px-3 py-1.5 text-sm font-medium ${
                          activeDraft.orientation === 'points-as-rows'
                            ? 'bg-white text-slate-900 shadow-xs font-semibold'
                            : 'text-slate-600'
                        }`}
                      >
                        Points as Rows
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft(selectedSheetIdx, { orientation: 'dates-as-rows' })
                        }
                        className={`min-h-[40px] rounded-lg px-3 py-1.5 text-sm font-medium ${
                          activeDraft.orientation === 'dates-as-rows'
                            ? 'bg-white text-slate-900 shadow-xs font-semibold'
                            : 'text-slate-600'
                        }`}
                      >
                        Dates as Rows
                      </button>
                    </div>
                  </div>

                  {/* Single-sheet Target Destination */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">
                        Target Project
                      </label>
                      <select
                        value={targetProjectId}
                        onChange={(e) => {
                          setTargetProjectId(e.target.value);
                          setTargetBoreholeId('new');
                        }}
                        className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-medium text-slate-900"
                      >
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                        <option value="new">+ Create New Project</option>
                      </select>
                    </div>

                    {targetProjectId === 'new' && (
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1.5">
                          New Project Name
                        </label>
                        <input
                          type="text"
                          value={newProjectName}
                          onChange={(e) => setNewProjectName(e.target.value)}
                          placeholder={
                            activeDraft.projectName || 'Imported Project'
                          }
                          className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">
                        Target Borehole
                      </label>
                      <select
                        value={targetProjectId === 'new' ? 'new' : targetBoreholeId}
                        onChange={(e) => setTargetBoreholeId(e.target.value)}
                        disabled={targetProjectId === 'new'}
                        className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-medium text-slate-900 disabled:bg-slate-100"
                      >
                        <option value="new">+ Create New Borehole</option>
                        {selectedProject?.boreholes
                          .filter(isReadingsBorehole)
                          .map((bh) => (
                            <option key={bh.id} value={bh.id}>
                              {bh.name} ({bh.readings.length} existing)
                            </option>
                          ))}
                      </select>
                    </div>

                    {(targetProjectId === 'new' || targetBoreholeId === 'new') && (
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1.5">
                          New Borehole Name
                        </label>
                        <input
                          type="text"
                          value={newBoreholeName}
                          onChange={(e) => setNewBoreholeName(e.target.value)}
                          placeholder={
                            activeDraft.boreholeName || activeDraft.sheet.sheetName
                          }
                          className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900"
                        />
                      </div>
                    )}
                  </div>
                </>
              )
            )}
          </div>

          {/* Multi-Tab Batch Review Cards */}
          {importScope === 'all' ? (
            <>
              <div className="divide-y divide-slate-200">
                {drafts.map((d, idx) => {
                  const hasReadings = d.extraction.readings.length > 0;
                  const projStatus = resolveProjectBadge(d.projectName);

                  return (
                    <div
                      key={`${d.sheet.sheetName}-${idx}`}
                      className={`p-4 sm:px-5 space-y-3 ${
                        !hasReadings ? 'bg-slate-50/70 opacity-70' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="flex items-center gap-3 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={d.include && hasReadings}
                            disabled={!hasReadings}
                            onChange={(e) =>
                              updateDraft(idx, { include: e.target.checked })
                            }
                            className="h-5 w-5 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                          />
                          <div>
                            <div className="text-base font-bold text-slate-900">
                              Tab: {d.sheet.sheetName}
                            </div>
                            <div className="text-xs sm:text-sm font-mono tabular-nums text-slate-600">
                              {hasReadings
                                ? `${d.extraction.readings.length} readings · ${d.extraction.pointLabels.length} magnets${
                                    d.extraction.hasCasing ? ' + Casing' : ''
                                  }${d.extraction.hasDatum ? ' + Datum' : ''}`
                                : 'No raw numeric readings found (skipped)'}
                            </div>
                          </div>
                        </label>

                        {hasReadings && (
                          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft(idx, { orientation: 'points-as-rows' })
                              }
                              className={`min-h-[36px] rounded-lg px-2.5 text-xs font-medium ${
                                d.orientation === 'points-as-rows'
                                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                                  : 'text-slate-600'
                              }`}
                            >
                              Points as Rows
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft(idx, { orientation: 'dates-as-rows' })
                              }
                              className={`min-h-[36px] rounded-lg px-2.5 text-xs font-medium ${
                                d.orientation === 'dates-as-rows'
                                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                                  : 'text-slate-600'
                              }`}
                            >
                              Dates as Rows
                            </button>
                          </div>
                        )}
                      </div>

                      {hasReadings && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-0 sm:pl-8">
                          <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">
                              Project Name (from sheet)
                            </label>
                            <input
                              type="text"
                              value={d.projectName}
                              onChange={(e) =>
                                updateDraft(idx, { projectName: e.target.value })
                              }
                              placeholder="Use fallback project"
                              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900"
                            />
                            <p className={`mt-1 text-xs font-semibold ${projStatus.tone}`}>
                              {projStatus.text}
                            </p>
                          </div>

                          <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">
                              New Borehole Name
                            </label>
                            <input
                              type="text"
                              value={d.boreholeName}
                              onChange={(e) =>
                                updateDraft(idx, { boreholeName: e.target.value })
                              }
                              placeholder={d.sheet.sheetName}
                              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm font-semibold text-slate-900"
                            />
                            <p className="mt-1 text-xs font-medium text-slate-500">
                              Will be added as a new borehole in this project
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 sm:px-5 py-4">
                <span className="text-sm text-slate-700 font-mono tabular-nums">
                  Ready to import {includedDrafts.length} borehole
                  {includedDrafts.length === 1 ? '' : 's'} (
                  {includedDrafts.reduce((s, d) => s + d.extraction.readings.length, 0)}{' '}
                  total readings)
                </span>
                <button
                  type="button"
                  disabled={includedDrafts.length === 0}
                  onClick={handleConfirmBatchImport}
                  className="min-h-[46px] inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300 disabled:cursor-not-allowed"
                >
                  <FolderPlus className="w-4 h-4" aria-hidden="true" />
                  <span>
                    Import {includedDrafts.length} Borehole
                    {includedDrafts.length === 1 ? '' : 's'}
                  </span>
                </button>
              </div>
            </>
          ) : (
            /* Single-Sheet Full Preview Table */
            activeDraft &&
            (activeDraft.extraction.readings.length === 0 ? (
              <div className="p-6 text-sm text-amber-800 bg-amber-50">
                Could not extract numeric readings using "{activeDraft.orientation}". Try
                switching the orientation toggle above.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50">
                        <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Point
                        </th>
                        {activeDraft.extraction.readings.map((r, idx) => (
                          <th
                            key={r.id}
                            className="px-4 py-2.5 text-right text-xs font-mono font-semibold text-slate-700 whitespace-nowrap"
                          >
                            #{idx + 1} · {formatDateTimeShort(r.timestamp)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {activeDraft.extraction.hasCasing && (
                        <tr className="border-b border-slate-100 bg-slate-50/40">
                          <th className="px-4 py-2.5 text-xs font-semibold text-slate-900">
                            Casing Depth (optional)
                          </th>
                          {activeDraft.extraction.readings.map((r, idx) => {
                            const prv =
                              idx > 0
                                ? activeDraft.extraction.readings[idx - 1].casingDepth
                                : null;
                            const d = computePointDelta(r.casingDepth, prv, null);
                            return (
                              <td
                                key={r.id}
                                className="px-4 py-2 text-right font-mono tabular-nums text-xs"
                              >
                                <div className="text-slate-900 font-medium">
                                  {formatReadingNumber(r.casingDepth)}
                                </div>
                                {idx > 0 && d.deltaPrev !== null && (
                                  <div className="text-[11px] text-slate-500">
                                    {formatDelta(d.deltaPrev, 'm', 'mm')}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      )}
                      {activeDraft.extraction.hasDatum && (
                        <tr className="border-b border-slate-100 bg-slate-50/30">
                          <th className="px-4 py-2.5 text-xs font-semibold text-slate-900">
                            Datum
                          </th>
                          {activeDraft.extraction.readings.map((r, idx) => {
                            const prv =
                              idx > 0
                                ? activeDraft.extraction.readings[idx - 1].datum ?? null
                                : null;
                            const d = computePointDelta(r.datum ?? null, prv, null);
                            return (
                              <td
                                key={r.id}
                                className="px-4 py-2 text-right font-mono tabular-nums text-xs"
                              >
                                <div className="text-slate-900 font-medium">
                                  {formatReadingNumber(r.datum ?? null)}
                                </div>
                                {idx > 0 && d.deltaPrev !== null && (
                                  <div className="text-[11px] text-slate-500">
                                    {formatDelta(d.deltaPrev, 'm', 'mm')}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      )}
                      {activeDraft.extraction.pointLabels.map((label) => (
                        <tr key={label} className="border-b border-slate-100">
                          <th className="px-4 py-2.5 text-xs font-semibold text-slate-900">
                            {label}
                          </th>
                          {activeDraft.extraction.readings.map((r, idx) => {
                            const cur = findMagnetValue(r, label);
                            const prv =
                              idx > 0
                                ? findMagnetValue(
                                    activeDraft.extraction.readings[idx - 1],
                                    label
                                  )
                                : null;
                            const d = computePointDelta(cur, prv, null);
                            return (
                              <td
                                key={r.id}
                                className="px-4 py-2 text-right font-mono tabular-nums text-xs"
                              >
                                <div className="text-slate-900 font-medium">
                                  {formatReadingNumber(cur)}
                                </div>
                                {idx > 0 && d.deltaPrev !== null && (
                                  <div className="text-[11px] text-slate-500">
                                    {formatDelta(d.deltaPrev, 'm', 'mm')}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 sm:px-5 py-4">
                  <span className="text-sm text-slate-700 font-mono tabular-nums">
                    Ready to import {activeDraft.extraction.readings.length} readings ·{' '}
                    {activeDraft.extraction.pointLabels.length} magnets
                    {activeDraft.extraction.hasCasing ? ' + Casing Depth' : ''}
                    {activeDraft.extraction.hasDatum ? ' + Datum' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleConfirmSingleImport}
                    className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                    <span>Import Readings into Borehole</span>
                  </button>
                </div>
              </>
            ))
          )}
        </div>
      )}
    </div>
  );
}

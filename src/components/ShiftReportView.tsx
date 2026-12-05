import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Camera,
  Check,
  Copy,
  FileDown,
  FileText,
  ImagePlus,
  Plus,
  Trash2,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  Sparkles,
  PenTool,
  X,
} from 'lucide-react';
import {
  CompressedPhoto,
  Project,
  SheqAnswer,
  ShiftReport,
  ShiftWorkType,
} from '../types/extensometer';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { CameraCaptureModal } from './CameraCaptureModal';
import { SignaturePadModal } from './SignaturePadModal';
import { compressImageFile } from '../utils/photoCompression';
import { saveReportToArchive } from '../utils/reportsDb';
import {
  buildShiftReportPdfBytes,
  exportShiftReportPdf,
} from '../utils/schematicExport';
import { exportShiftReportDocx } from '../utils/shiftReportDocx';

interface ShiftReportViewProps {
  project: Project;
  projects: Project[];
  onSaveShiftReports: (projectId: string, reports: ShiftReport[]) => void;
  onMoveShiftReport?: (
    report: ShiftReport,
    fromProjectId: string,
    toProjectId: string
  ) => void;
  onNotify: (message: string) => void;
  onOpenSavedReports?: () => void;
}

const WORK_TYPE_OPTIONS: Array<{ id: ShiftWorkType; label: string }> = [
  { id: 'inspection', label: 'Inspection' },
  { id: 'installation', label: 'Installation' },
  { id: 'maintenance', label: 'Maintenance/Remedial' },
  { id: 'monitoring', label: 'Monitoring Survey' },
  { id: 'ground_investigations', label: 'Ground Investigations' },
  { id: 'geophysical', label: 'Geophysical Survey' },
  { id: 'utilities_drainage', label: 'Utilities / Drainage Survey' },
  { id: 'topographical', label: 'Topographical Survey / Setting Out' },
];

const SHEQ_QUESTIONS: Array<{
  key:
    | 'q1Briefing'
    | 'q2Tidy'
    | 'q3QualityIssues'
    | 'q4HealthSafetyIssues'
    | 'q5EnvironmentalIssues';
  num: number;
  label: string;
}> = [
  {
    key: 'q1Briefing',
    num: 1,
    label: 'Have all personnel received a Pre-Shift Briefing and signed the register? *',
  },
  {
    key: 'q2Tidy',
    num: 2,
    label: 'Have the relevant work areas been left tidy and fit for purpose? *',
  },
  {
    key: 'q3QualityIssues',
    num: 3,
    label: 'Quality issues/observations? *',
  },
  {
    key: 'q4HealthSafetyIssues',
    num: 4,
    label: 'Health & Safety issues/observations/near miss? *',
  },
  {
    key: 'q5EnvironmentalIssues',
    num: 5,
    label: 'Environmental issues/observations/near miss? *',
  },
];

function getTodayDateInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function calculateHoursDiff(start: string, end: string): string {
  if (!start || !end) return '';
  const m1 = start.match(/^(\d{1,2}):(\d{2})$/);
  const m2 = end.match(/^(\d{1,2}):(\d{2})$/);
  if (!m1 || !m2) return '';
  const min1 = Number(m1[1]) * 60 + Number(m1[2]);
  let min2 = Number(m2[1]) * 60 + Number(m2[2]);
  if (min2 < min1) {
    min2 += 24 * 60; // Overnight shift
  }
  const diffHrs = (min2 - min1) / 60;
  return diffHrs > 0 ? diffHrs.toFixed(2) : '0.00';
}

function createEmptyShiftReport(project: Project): ShiftReport {
  const today = getTodayDateInput();
  return {
    id: crypto.randomUUID(),
    date: today,
    jobNumber: '',
    siteName: project.name || '',
    clientAndContact: project.client || '',
    siteSupervisorNames: '',
    siteConditions: '',
    weather: '',
    shiftStartTime: '',
    shiftEndTime: '',
    shiftTotalHours: '',
    workStartTime: '',
    workEndTime: '',
    workTotalHours: '',
    workTypes: [],
    operativeNames: '',
    tasks: [
      { id: crypto.randomUUID(), from: '', to: '', description: '' },
      { id: crypto.randomUUID(), from: '', to: '', description: '' },
      { id: crypto.randomUUID(), from: '', to: '', description: '' },
    ],
    delaysStandingTime: 'No',
    allEquipmentForNextShift: 'yes',
    equipmentNeededNextShift: '',
    equipmentUsedList: '',
    instructionsReceivedGiven: '',
    agencyStaff: {
      ts: '',
      tfl: '',
      coss: '',
      t002: '',
      labour: '',
      pwtEh: '',
      other: '',
    },
    installedQuantities: [
      { id: crypto.randomUUID(), item: '', quantity: '' },
      { id: crypto.randomUUID(), item: '', quantity: '' },
    ],
    sheq: {
      q1Briefing: 'yes',
      q2Tidy: 'yes',
      q3QualityIssues: 'no',
      q4HealthSafetyIssues: 'no',
      q5EnvironmentalIssues: 'no',
      details: '',
    },
    completedBy: '',
    sign: '',
    signDate: today,
    photos: [],
    updatedAt: new Date().toISOString(),
  };
}

export function ShiftReportView({
  project,
  projects,
  onSaveShiftReports,
  onMoveShiftReport,
  onNotify,
  onOpenSavedReports,
}: ShiftReportViewProps) {
  const otherProjects = useMemo(
    () => projects.filter((p) => p.id !== project.id),
    [projects, project.id]
  );

  const savedReports = useMemo(
    () =>
      [...(project.shiftReports ?? [])].sort((a, b) =>
        (b.date || '').localeCompare(a.date || '') ||
        (b.updatedAt || '').localeCompare(a.updatedAt || '')
      ),
    [project.shiftReports]
  );

  const [selectedId, setSelectedId] = useState<string>(
    () => savedReports[0]?.id ?? ''
  );
  const [draftReport, setDraftReport] = useState<ShiftReport>(() =>
    savedReports[0] ? savedReports[0] : createEmptyShiftReport(project)
  );
  const [isSavedInProject, setIsSavedInProject] = useState<boolean>(
    () => savedReports.length > 0
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isMoveOpen, setIsMoveOpen] = useState(false);
  const [moveTargetProjectId, setMoveTargetProjectId] = useState<string>('');
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isSignaturePadOpen, setIsSignaturePadOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingDocx, setIsExportingDocx] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Sync when active project changes
  useEffect(() => {
    const first = savedReports[0];
    if (first) {
      setSelectedId(first.id);
      setDraftReport(first);
      setIsSavedInProject(true);
    } else {
      const fresh = createEmptyShiftReport(project);
      setSelectedId(fresh.id);
      setDraftReport(fresh);
      setIsSavedInProject(false);
    }
    setConfirmDelete(false);
    setIsMoveOpen(false);
    setMoveTargetProjectId('');
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const commitReport = (updated: ShiftReport): ShiftReport => {
    const withTs: ShiftReport = {
      ...updated,
      updatedAt: new Date().toISOString(),
    };
    setSelectedId(withTs.id);
    setDraftReport(withTs);
    setConfirmDelete(false);

    const existingList = project.shiftReports ?? [];
    const exists = existingList.some((r) => r.id === withTs.id);
    const nextList = exists
      ? existingList.map((r) => (r.id === withTs.id ? withTs : r))
      : [withTs, ...existingList];

    setIsSavedInProject(true);
    onSaveShiftReports(project.id, nextList);
    return withTs;
  };

  const handleSelectReport = (id: string) => {
    const found = (project.shiftReports ?? []).find((r) => r.id === id);
    if (found) {
      setSelectedId(found.id);
      setDraftReport(found);
      setIsSavedInProject(true);
      setConfirmDelete(false);
    }
  };

  const handleCreateNew = () => {
    const fresh = createEmptyShiftReport(project);
    setSelectedId(fresh.id);
    commitReport(fresh);
    onNotify('Created new Shift Report');
  };

  const handleDuplicateCurrent = () => {
    const today = getTodayDateInput();
    const cloned: ShiftReport = {
      ...draftReport,
      id: crypto.randomUUID(),
      date: today,
      signDate: today,
      tasks: [
        { id: crypto.randomUUID(), from: '', to: '', description: '' },
        { id: crypto.randomUUID(), from: '', to: '', description: '' },
        { id: crypto.randomUUID(), from: '', to: '', description: '' },
      ],
      delaysStandingTime: 'No',
      installedQuantities: [
        { id: crypto.randomUUID(), item: '', quantity: '' },
        { id: crypto.randomUUID(), item: '', quantity: '' },
      ],
      photos: [],
      updatedAt: new Date().toISOString(),
    };
    setSelectedId(cloned.id);
    commitReport(cloned);
    onNotify('Duplicated shift details into new report for today');
  };

  const handleDeleteCurrent = () => {
    if (!isSavedInProject) {
      const fresh = createEmptyShiftReport(project);
      setSelectedId(fresh.id);
      setDraftReport(fresh);
      setConfirmDelete(false);
      return;
    }
    const remaining = (project.shiftReports ?? []).filter(
      (r) => r.id !== draftReport.id
    );
    onSaveShiftReports(project.id, remaining);
    if (remaining.length > 0) {
      setSelectedId(remaining[0].id);
      setDraftReport(remaining[0]);
      setIsSavedInProject(true);
    } else {
      const fresh = createEmptyShiftReport(project);
      setSelectedId(fresh.id);
      setDraftReport(fresh);
      setIsSavedInProject(false);
    }
    setConfirmDelete(false);
    onNotify('Deleted shift report');
  };

  const handleConfirmMove = () => {
    if (!onMoveShiftReport) return;
    const targetId = moveTargetProjectId || otherProjects[0]?.id;
    const targetProj = otherProjects.find((p) => p.id === targetId);
    if (!targetProj) return;

    onMoveShiftReport(draftReport, project.id, targetProj.id);

    const remaining = (project.shiftReports ?? []).filter(
      (r) => r.id !== draftReport.id
    );
    if (remaining.length > 0) {
      setSelectedId(remaining[0].id);
      setDraftReport(remaining[0]);
      setIsSavedInProject(true);
    } else {
      const fresh = createEmptyShiftReport(project);
      setSelectedId(fresh.id);
      setDraftReport(fresh);
      setIsSavedInProject(false);
    }
    setIsMoveOpen(false);
    setMoveTargetProjectId('');
    setConfirmDelete(false);
    onNotify(`Moved Shift Report to "${targetProj.name}"`);
  };

  const toggleWorkType = (wt: ShiftWorkType) => {
    const exists = draftReport.workTypes.includes(wt);
    const next = exists
      ? draftReport.workTypes.filter((t) => t !== wt)
      : [...draftReport.workTypes, wt];
    commitReport({ ...draftReport, workTypes: next });
  };

  const handleTimeChange = (
    field: 'shiftStartTime' | 'shiftEndTime' | 'workStartTime' | 'workEndTime',
    value: string
  ) => {
    const next = { ...draftReport, [field]: value };
    if (field === 'shiftStartTime' || field === 'shiftEndTime') {
      const calc = calculateHoursDiff(next.shiftStartTime, next.shiftEndTime);
      if (calc) next.shiftTotalHours = calc;
    } else {
      const calc = calculateHoursDiff(next.workStartTime, next.workEndTime);
      if (calc) next.workTotalHours = calc;
    }
    commitReport(next);
  };

  const handlePullSiteDiary = () => {
    const dateKey = draftReport.date;
    const matchedTasks: Array<{ from: string; to: string; description: string }> = [];

    for (const bh of project.boreholes) {
      const entries = [
        ...(bh.installation?.siteDiary ?? []),
        ...(bh.vwpInstallation?.siteDiary ?? []),
      ];
      for (const e of entries) {
        if (!dateKey || e.timestamp.startsWith(dateKey)) {
          const timePart = e.timestamp.includes('T')
            ? e.timestamp.split('T')[1].slice(0, 5)
            : '';
          const mixText = e.mixesCount > 0 ? ` (${e.mixesCount} mix)` : '';
          const cu = e.casingUsage;
          const casingText =
            cu && !/casing used:/i.test(e.notes)
              ? ` [Casing: ${cu.dimension}${
                  cu.sectionsCount !== null ? ` · ${cu.sectionsCount} sec` : ''
                }${
                  cu.sectionLength !== null
                    ? ` × ${cu.sectionLength.toFixed(2)} ${project.unit}`
                    : ''
                }]`
              : '';
          const stagePart = e.stage ? `${e.stage}: ` : '';
          matchedTasks.push({
            from: timePart,
            to: '',
            description: `${bh.name} — ${stagePart}${e.notes}${mixText}${casingText}`.trim(),
          });
        }
      }
    }

    if (matchedTasks.length === 0) {
      onNotify(
        `No Site Diary entries found for ${dateKey || 'this date'} across project boreholes.`
      );
      return;
    }

    const existingNonEmpty = draftReport.tasks.filter(
      (t) => t.from.trim() || t.to.trim() || t.description.trim()
    );
    const merged = [
      ...existingNonEmpty,
      ...matchedTasks.map((t) => ({ id: crypto.randomUUID(), ...t })),
    ];
    commitReport({ ...draftReport, tasks: merged });
    onNotify(`Added ${matchedTasks.length} task(s) from borehole Site Diary`);
  };

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const newPhotos: CompressedPhoto[] = [];
    for (const file of Array.from(files)) {
      try {
        const compressed = await compressImageFile(file, 1280, 0.78);
        newPhotos.push({
          id: crypto.randomUUID(),
          dataUrl: compressed.dataUrl,
          sizeKb: compressed.sizeKb,
          caption: '',
          takenAt: new Date().toISOString(),
        });
      } catch {
        // Ignore unreadable image file
      }
    }
    if (newPhotos.length > 0) {
      commitReport({
        ...draftReport,
        photos: [...draftReport.photos, ...newPhotos],
      });
      onNotify(`Added ${newPhotos.length} photo${newPhotos.length === 1 ? '' : 's'}`);
    }
  };

  const handleSignaturePhotoUpload = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 600, 0.85);
      commitReport({
        ...draftReport,
        signatureImageDataUrl: compressed.dataUrl,
      });
      onNotify('Signature photo added');
    } catch {
      onNotify('Could not read the selected signature image');
    }
  };

  const movePhoto = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draftReport.photos.length) return;
    const next = [...draftReport.photos];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    commitReport({ ...draftReport, photos: next });
  };

  const buildExportFilename = (ext: 'pdf' | 'docx') => {
    const yyyymmdd = (draftReport.date || getTodayDateInput()).replace(/-/g, '');
    const siteSlug = (
      draftReport.siteName ||
      draftReport.jobNumber ||
      project.name ||
      'Site'
    )
      .trim()
      .replace(/[^a-z0-9-_]+/gi, '_');
    return `${yyyymmdd}_-_Shift_Report_-_${siteSlug}.${ext}`;
  };

  const handleSaveShiftReport = async () => {
    setIsSaving(true);
    try {
      const saved = commitReport(draftReport);
      let archived = false;
      try {
        const pdfBytes = await buildShiftReportPdfBytes(saved);
        const archivedMeta = await saveReportToArchive(pdfBytes, {
          id: `shift-report-${saved.id}`,
          filename: buildExportFilename('pdf'),
          mimeType: 'application/pdf',
          category: 'shift_report',
          projectId: project.id,
          projectName: saved.siteName || project.name,
        });
        archived = Boolean(archivedMeta);
      } catch {
        // Editable shift report is still saved in project even if PDF snapshot fails
      }
      const label = saved.date || saved.siteName || 'Shift Report';
      onNotify(
        archived
          ? `Saved Shift Report (${label}) to Project & Saved Reports`
          : `Saved Shift Report (${label}) to Project`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportPdf = async () => {
    setIsExporting(true);
    try {
      const res = await exportShiftReportPdf(draftReport, buildExportFilename('pdf'));
      onNotify(res.message);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportDocx = async () => {
    setIsExportingDocx(true);
    try {
      const res = await exportShiftReportDocx(draftReport, buildExportFilename('docx'));
      onNotify(res.message);
    } finally {
      setIsExportingDocx(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Report Selector Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3.5 min-w-0">
            <img
              src="/assets/aistudio/image_59022db4.png"
              alt="Unearthed Geotechnical"
              className="h-9 sm:h-10 w-auto object-contain shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Shift Report · {project.name}
              </h1>
              <p className="text-sm text-slate-600 mt-0.5">
                Fill out daily shift details, tasks, SHEQ checklist, and site photos, then
                save inside the app or export directly to PDF or editable Word (.docx).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenSavedReports && (
              <button
                type="button"
                onClick={onOpenSavedReports}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <Archive className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />
                <span>Saved Reports</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportDocx}
              disabled={isExportingDocx || isExporting || isSaving}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-sky-700 bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:bg-slate-400 disabled:border-slate-400 whitespace-nowrap"
            >
              <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isExportingDocx ? 'Generating Word…' : 'Export Word (.docx)'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExporting || isExportingDocx || isSaving}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-400 whitespace-nowrap"
            >
              <FileDown className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isExporting ? 'Generating PDF…' : 'Export Shift Report PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveShiftReport()}
              disabled={isSaving || isExporting || isExportingDocx}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-400 whitespace-nowrap"
            >
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isSaving ? 'Saving…' : 'Save Shift Report'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">
              Shift Reports ({savedReports.length})
            </label>
            {savedReports.length > 0 ? (
              <select
                value={selectedId}
                onChange={(e) => handleSelectReport(e.target.value)}
                className="min-h-[42px] flex-1 max-w-md rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
              >
                {savedReports.map((rep) => (
                  <option key={rep.id} value={rep.id}>
                    {rep.date || 'No date'} · {rep.jobNumber || 'No Job#'} ·{' '}
                    {rep.siteName || 'Untitled'}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs font-mono text-slate-500">
                Draft ready — tap Save Shift Report or start typing to store
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCreateNew}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New Shift</span>
            </button>

            <button
              type="button"
              onClick={handleDuplicateCurrent}
              title="Copy job, site, crew, and equipment into a new shift for today"
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 text-sm font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
            >
              <Copy className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>Duplicate for Today</span>
            </button>

            {otherProjects.length > 0 && onMoveShiftReport && (
              <button
                type="button"
                onClick={() => {
                  setIsMoveOpen((prev) => {
                    const next = !prev;
                    if (next && !moveTargetProjectId && otherProjects[0]) {
                      setMoveTargetProjectId(otherProjects[0].id);
                    }
                    return next;
                  });
                  setConfirmDelete(false);
                }}
                title="Move this shift report to another project"
                className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold whitespace-nowrap transition-colors ${
                  isMoveOpen
                    ? 'border-sky-600 bg-sky-50 text-sky-900'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <ArrowRightLeft className="w-4 h-4 text-sky-700" aria-hidden="true" />
                <span>Move to Project</span>
              </button>
            )}

            {isSavedInProject &&
              (!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  aria-label="Delete shift report"
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDeleteCurrent}
                    className="min-h-[42px] rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              ))}
          </div>
        </div>

        {isMoveOpen && otherProjects.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-sky-200 bg-sky-50/70 p-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <span className="text-xs font-semibold uppercase tracking-wider text-sky-900 whitespace-nowrap">
                Move report to:
              </span>
              <select
                aria-label="Target project for moving shift report"
                value={moveTargetProjectId || otherProjects[0]?.id || ''}
                onChange={(e) => setMoveTargetProjectId(e.target.value)}
                className="min-h-[40px] flex-1 max-w-md rounded-lg border border-sky-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
              >
                {otherProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsMoveOpen(false)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmMove}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 text-xs font-semibold text-white hover:bg-sky-700"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Confirm Move</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Section 1: Job Details, Conditions & Hours */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <h2 className="text-base font-bold text-slate-900">
            1. Job Details &amp; Shift Hours
          </h2>
          <button
            type="button"
            onClick={() =>
              commitReport({
                ...draftReport,
                siteName: project.name,
                clientAndContact: project.client || draftReport.clientAndContact,
              })
            }
            className="text-xs font-semibold text-sky-700 hover:text-sky-900"
          >
            Fill Site &amp; Client from Active Project
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Job Number
            </label>
            <input
              type="text"
              value={draftReport.jobNumber}
              onChange={(e) =>
                commitReport({ ...draftReport, jobNumber: e.target.value })
              }
              placeholder="e.g. UG-2026-041"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Date
            </label>
            <input
              type="date"
              value={draftReport.date}
              onChange={(e) => {
                const nextDate = e.target.value;
                commitReport({
                  ...draftReport,
                  date: nextDate,
                  signDate:
                    !draftReport.signDate || draftReport.signDate === draftReport.date
                      ? nextDate
                      : draftReport.signDate,
                });
              }}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Site Name
            </label>
            <input
              type="text"
              value={draftReport.siteName}
              onChange={(e) =>
                commitReport({ ...draftReport, siteName: e.target.value })
              }
              placeholder="Project / Site name"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Client and Contact
            </label>
            <input
              type="text"
              value={draftReport.clientAndContact}
              onChange={(e) =>
                commitReport({ ...draftReport, clientAndContact: e.target.value })
              }
              placeholder="Client name / phone"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Site Supervisor Names
            </label>
            <input
              type="text"
              value={draftReport.siteSupervisorNames}
              onChange={(e) =>
                commitReport({
                  ...draftReport,
                  siteSupervisorNames: e.target.value,
                })
              }
              placeholder="Lead engineer / supervisor(s)"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Site Conditions
            </label>
            <input
              type="text"
              value={draftReport.siteConditions}
              onChange={(e) =>
                commitReport({ ...draftReport, siteConditions: e.target.value })
              }
              placeholder="e.g. Dry firm ground, clear access"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Weather
            </label>
            <input
              type="text"
              value={draftReport.weather}
              onChange={(e) =>
                commitReport({ ...draftReport, weather: e.target.value })
              }
              placeholder="e.g. Overcast, 11°C, light wind"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
        </div>

        {/* Shift & Work Times */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Shift Time
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Shift Start</label>
                <input
                  type="time"
                  value={draftReport.shiftStartTime}
                  onChange={(e) => handleTimeChange('shiftStartTime', e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Shift End</label>
                <input
                  type="time"
                  value={draftReport.shiftEndTime}
                  onChange={(e) => handleTimeChange('shiftEndTime', e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Total Hours</label>
                <input
                  type="text"
                  value={draftReport.shiftTotalHours}
                  onChange={(e) =>
                    commitReport({ ...draftReport, shiftTotalHours: e.target.value })
                  }
                  placeholder="0.00"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Work Time
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Work Start</label>
                <input
                  type="time"
                  value={draftReport.workStartTime}
                  onChange={(e) => handleTimeChange('workStartTime', e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Work End</label>
                <input
                  type="time"
                  value={draftReport.workEndTime}
                  onChange={(e) => handleTimeChange('workEndTime', e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Total Hours</label>
                <input
                  type="text"
                  value={draftReport.workTotalHours}
                  onChange={(e) =>
                    commitReport({ ...draftReport, workTotalHours: e.target.value })
                  }
                  placeholder="0.00"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Work Type & Operatives */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-2.5">
          2. Work Type (X) &amp; Operatives
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {WORK_TYPE_OPTIONS.map((opt) => {
            const active = draftReport.workTypes.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => toggleWorkType(opt.id)}
                aria-pressed={active}
                className={`min-h-[48px] flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs sm:text-sm font-semibold transition-colors ${
                  active
                    ? 'border-sky-600 bg-sky-50 text-sky-950'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="leading-snug">{opt.label}</span>
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded border text-xs font-mono shrink-0 ${
                    active
                      ? 'border-sky-600 bg-sky-600 text-white'
                      : 'border-slate-300 bg-slate-50 text-transparent'
                  }`}
                  aria-hidden="true"
                >
                  X
                </span>
              </button>
            );
          })}
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
            Operative Names (press Enter for new line)
          </label>
          <AutoResizeTextarea
            value={draftReport.operativeNames}
            onChange={(val) =>
              commitReport({ ...draftReport, operativeNames: val })
            }
            placeholder="Enter operative names on shift (comma-separated or one per line)..."
            className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </div>
      </section>

      {/* Section 3: Tasks */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <h2 className="text-base font-bold text-slate-900">3. Tasks</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePullSiteDiary}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
              <span>Pull from Site Diary ({draftReport.date || 'Date'})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const lastTask = draftReport.tasks[draftReport.tasks.length - 1];
                commitReport({
                  ...draftReport,
                  tasks: [
                    ...draftReport.tasks,
                    {
                      id: crypto.randomUUID(),
                      from: lastTask?.to || '',
                      to: '',
                      description: '',
                    },
                  ],
                });
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Task Row</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {draftReport.tasks.map((task, idx) => (
            <div
              key={task.id}
              className="grid grid-cols-12 gap-2 items-start rounded-lg border border-slate-200 bg-slate-50/50 p-2.5"
            >
              <div className="col-span-5 sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">
                  From
                </label>
                <input
                  type="time"
                  value={task.from}
                  onChange={(e) => {
                    const next = draftReport.tasks.map((t) =>
                      t.id === task.id ? { ...t, from: e.target.value } : t
                    );
                    commitReport({ ...draftReport, tasks: next });
                  }}
                  className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2 text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div className="col-span-5 sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">
                  To
                </label>
                <input
                  type="time"
                  value={task.to}
                  onChange={(e) => {
                    const prevTo = task.to;
                    const newTo = e.target.value;
                    const next = draftReport.tasks.map((t, rowIdx) => {
                      if (rowIdx === idx) {
                        return { ...t, to: newTo };
                      }
                      if (
                        rowIdx === idx + 1 &&
                        (!t.from.trim() || t.from === prevTo)
                      ) {
                        return { ...t, from: newTo };
                      }
                      return t;
                    });
                    commitReport({ ...draftReport, tasks: next });
                  }}
                  className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2 text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div className="col-span-2 sm:hidden flex justify-end pt-4">
                <button
                  type="button"
                  onClick={() => {
                    const next = draftReport.tasks.filter((t) => t.id !== task.id);
                    commitReport({
                      ...draftReport,
                      tasks:
                        next.length > 0
                          ? next
                          : [{ id: crypto.randomUUID(), from: '', to: '', description: '' }],
                    });
                  }}
                  aria-label={`Remove task row ${idx + 1}`}
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:text-rose-700"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="col-span-12 sm:col-span-7">
                <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">
                  Description (include borehole / serial numbers · press Enter for new line)
                </label>
                <AutoResizeTextarea
                  value={task.description}
                  onChange={(val) => {
                    const next = draftReport.tasks.map((t) =>
                      t.id === task.id ? { ...t, description: val } : t
                    );
                    commitReport({ ...draftReport, tasks: next });
                  }}
                  placeholder="Describe work carried out..."
                  className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div className="hidden sm:flex sm:col-span-1 justify-end pt-5">
                <button
                  type="button"
                  onClick={() => {
                    const next = draftReport.tasks.filter((t) => t.id !== task.id);
                    commitReport({
                      ...draftReport,
                      tasks:
                        next.length > 0
                          ? next
                          : [{ id: crypto.randomUUID(), from: '', to: '', description: '' }],
                    });
                  }}
                  aria-label={`Remove task row ${idx + 1}`}
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:text-rose-700"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section 4: Delays, Equipment & Instructions */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-2.5">
          4. Delays, Equipment &amp; Instructions
        </h2>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
              Delays / Frustrated Access / Standing Time, etc.
            </label>
            <button
              type="button"
              onClick={() => commitReport({ ...draftReport, delaysStandingTime: 'No' })}
              className="text-xs font-semibold text-sky-700 hover:text-sky-900"
            >
              Set &ldquo;No&rdquo;
            </button>
          </div>
          <textarea
            rows={2}
            value={draftReport.delaysStandingTime}
            onChange={(e) =>
              commitReport({ ...draftReport, delaysStandingTime: e.target.value })
            }
            placeholder="No"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-900">
              Do you have all equipment for the next shift?{' '}
              <span className="text-rose-600">*</span>
            </span>
            <div className="flex items-center gap-1.5 rounded-lg bg-slate-200/70 p-1">
              <button
                type="button"
                onClick={() =>
                  commitReport({ ...draftReport, allEquipmentForNextShift: 'yes' })
                }
                className={`min-h-[38px] min-w-[70px] rounded-md px-3 text-sm font-bold transition-colors ${
                  draftReport.allEquipmentForNextShift === 'yes'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                YES
              </button>
              <button
                type="button"
                onClick={() =>
                  commitReport({ ...draftReport, allEquipmentForNextShift: 'no' })
                }
                className={`min-h-[38px] min-w-[70px] rounded-md px-3 text-sm font-bold transition-colors ${
                  draftReport.allEquipmentForNextShift === 'no'
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                NO
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              If &ldquo;No&rdquo; what else do you need?
            </label>
            <input
              type="text"
              value={draftReport.equipmentNeededNextShift}
              onChange={(e) =>
                commitReport({
                  ...draftReport,
                  equipmentNeededNextShift: e.target.value,
                })
              }
              placeholder="List missing equipment or consumables required for next shift..."
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Equipment Used List
            </label>
            <textarea
              rows={3}
              value={draftReport.equipmentUsedList}
              onChange={(e) =>
                commitReport({ ...draftReport, equipmentUsedList: e.target.value })
              }
              placeholder="e.g. MagEx reel #2, grout mixer, VW readout box..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Instructions Received/Given
            </label>
            <textarea
              rows={3}
              value={draftReport.instructionsReceivedGiven}
              onChange={(e) =>
                commitReport({
                  ...draftReport,
                  instructionsReceivedGiven: e.target.value,
                })
              }
              placeholder="Site instructions, permits, or handover notes..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Section 5: Agency Staff Numbers & Installed Quantities */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-2.5">
          5. Agency Staff Numbers &amp; Quantities Installed
        </h2>

        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-600 mb-2">
            Agency Staff Numbers
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {(
              [
                { key: 'ts', label: 'TS' },
                { key: 'tfl', label: 'TFL' },
                { key: 'coss', label: 'COSS' },
                { key: 't002', label: 'T002' },
                { key: 'labour', label: 'Labour' },
                { key: 'pwtEh', label: 'PWT-EH' },
                { key: 'other', label: 'Other' },
              ] as const
            ).map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {field.label}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={draftReport.agencyStaff[field.key]}
                  onChange={(e) =>
                    commitReport({
                      ...draftReport,
                      agencyStaff: {
                        ...draftReport.agencyStaff,
                        [field.key]: e.target.value,
                      },
                    })
                  }
                  placeholder="0"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-center text-base sm:text-sm font-mono tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Quantities installed during shift
              </div>
              <p className="text-xs text-slate-500">
                Note completed items only (list serial numbers in Tasks above).
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                commitReport({
                  ...draftReport,
                  installedQuantities: [
                    ...draftReport.installedQuantities,
                    { id: crypto.randomUUID(), item: '', quantity: '' },
                  ],
                })
              }
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Item</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {draftReport.installedQuantities.map((row, idx) => (
              <div
                key={row.id}
                className="flex items-end gap-2 rounded-lg border border-slate-200 bg-slate-50/50 p-2.5"
              >
                <div className="flex-1 min-w-0">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">
                    Item #{idx + 1}
                  </label>
                  <input
                    type="text"
                    value={row.item}
                    onChange={(e) => {
                      const next = draftReport.installedQuantities.map((q) =>
                        q.id === row.id ? { ...q, item: e.target.value } : q
                      );
                      commitReport({ ...draftReport, installedQuantities: next });
                    }}
                    placeholder="e.g. MagEx BH-EX-01 / VWP"
                    className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>
                <div className="w-28 shrink-0">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">
                    Quantities
                  </label>
                  <input
                    type="text"
                    value={row.quantity}
                    onChange={(e) => {
                      const next = draftReport.installedQuantities.map((q) =>
                        q.id === row.id ? { ...q, quantity: e.target.value } : q
                      );
                      commitReport({ ...draftReport, installedQuantities: next });
                    }}
                    placeholder="e.g. 1 no / 18m"
                    className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 text-base sm:text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = draftReport.installedQuantities.filter(
                      (q) => q.id !== row.id
                    );
                    commitReport({
                      ...draftReport,
                      installedQuantities:
                        next.length > 0
                          ? next
                          : [{ id: crypto.randomUUID(), item: '', quantity: '' }],
                    });
                  }}
                  aria-label={`Remove item ${idx + 1}`}
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:text-rose-700 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 6: SHEQ Check List & Sign-off */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-2.5">
          6. SHEQ Check List &amp; Sign-Off
        </h2>

        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 overflow-hidden">
          {SHEQ_QUESTIONS.map((q) => {
            const val = draftReport.sheq[q.key];
            return (
              <div
                key={q.key}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-3 bg-white hover:bg-slate-50/50"
              >
                <div className="text-sm text-slate-800">
                  <span className="font-mono font-semibold text-slate-500 mr-2">
                    {q.num}.
                  </span>
                  <span>{q.label}</span>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 shrink-0 self-start sm:self-auto">
                  {(['yes', 'no', 'na'] as SheqAnswer[]).map((ans) => (
                    <button
                      key={ans}
                      type="button"
                      onClick={() =>
                        commitReport({
                          ...draftReport,
                          sheq: { ...draftReport.sheq, [q.key]: ans },
                        })
                      }
                      className={`min-h-[36px] min-w-[54px] inline-flex items-center justify-center gap-1 rounded-md px-2.5 text-xs font-bold uppercase transition-colors ${
                        val === ans
                          ? ans === 'yes'
                            ? 'bg-emerald-600 text-white'
                            : ans === 'no'
                            ? 'bg-slate-800 text-white'
                            : 'bg-sky-600 text-white'
                          : 'text-slate-600 hover:bg-white'
                      }`}
                    >
                      {val === ans && <Check className="w-3 h-3" aria-hidden="true" />}
                      <span>{ans === 'na' ? 'N/A' : ans.toUpperCase()}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
            Details of any issues/observations/near miss identified above
          </label>
          <textarea
            rows={2}
            value={draftReport.sheq.details}
            onChange={(e) =>
              commitReport({
                ...draftReport,
                sheq: { ...draftReport.sheq, details: e.target.value },
              })
            }
            placeholder="Record details if any Quality, H&S, or Environmental issues were noted..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Completed by
            </label>
            <input
              type="text"
              value={draftReport.completedBy}
              onChange={(e) =>
                commitReport({ ...draftReport, completedBy: e.target.value })
              }
              placeholder="Full name"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Sign
            </label>
            <input
              type="text"
              value={draftReport.sign}
              onChange={(e) => commitReport({ ...draftReport, sign: e.target.value })}
              placeholder="Signature name / initials"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm italic text-slate-900 focus:border-sky-600 focus:outline-none"
            />

            {draftReport.signatureImageDataUrl ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 space-y-2">
                <div className="relative rounded-md border border-slate-200 bg-white h-16 flex items-center justify-center p-1.5">
                  <img
                    src={draftReport.signatureImageDataUrl}
                    alt="Shift report signature"
                    className="max-h-full max-w-full object-contain"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      commitReport({
                        ...draftReport,
                        signatureImageDataUrl: undefined,
                      })
                    }
                    title="Remove signature"
                    aria-label="Remove signature"
                    className="absolute top-1 right-1 h-6 w-6 inline-flex items-center justify-center rounded border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsSignaturePadOpen(true)}
                    className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <PenTool className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                    <span>Re-draw</span>
                  </button>
                  <label className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                    <ImagePlus className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                    <span>Replace Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        handleSignaturePhotoUpload(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsSignaturePadOpen(true)}
                  className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
                >
                  <PenTool className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                  <span>Handwrite</span>
                </button>
                <label className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                  <ImagePlus className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                  <span>Upload Photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      handleSignaturePhotoUpload(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Date
            </label>
            <input
              type="date"
              value={draftReport.signDate}
              onChange={(e) =>
                commitReport({ ...draftReport, signDate: e.target.value })
              }
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Section 7: Picture Records */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              7. Picture Records ({draftReport.photos.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Attach site photos and enter a description for each picture (exported 2 per
              row in the PDF).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCameraOpen(true)}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 text-sm font-semibold text-white hover:bg-sky-700 whitespace-nowrap"
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
              <span>Take Photo</span>
            </button>

            <label className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap">
              <ImagePlus className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>Upload Photos</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={(e) => {
                  handlePhotoUpload(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        {draftReport.photos.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-8 text-center text-sm text-slate-500">
            No pictures attached yet. Tap <strong>Take Photo</strong> or{' '}
            <strong>Upload Photos</strong> to add Picture Records and descriptions.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {draftReport.photos.map((photo, idx) => (
              <div
                key={photo.id}
                className="rounded-lg border border-slate-200 bg-slate-50/40 overflow-hidden flex flex-col"
              >
                <div className="relative bg-slate-100 h-56 flex items-center justify-center p-2">
                  <img
                    src={photo.dataUrl}
                    alt={photo.caption || `Shift photo ${idx + 1}`}
                    className="max-h-full max-w-full object-contain rounded"
                  />
                  <div className="absolute top-2 right-2 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => movePhoto(idx, -1)}
                      disabled={idx === 0}
                      title="Move earlier"
                      aria-label="Move photo earlier"
                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white/95 text-slate-700 hover:bg-white disabled:opacity-40"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => movePhoto(idx, 1)}
                      disabled={idx === draftReport.photos.length - 1}
                      title="Move later"
                      aria-label="Move photo later"
                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white/95 text-slate-700 hover:bg-white disabled:opacity-40"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitReport({
                          ...draftReport,
                          photos: draftReport.photos.filter((p) => p.id !== photo.id),
                        })
                      }
                      title="Remove photo"
                      aria-label="Remove photo"
                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md border border-rose-200 bg-white/95 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-3 bg-white border-t border-slate-200 space-y-1">
                  <label className="block text-xs font-semibold text-slate-600">
                    Photo #{idx + 1} Description
                  </label>
                  <AutoResizeTextarea
                    value={photo.caption || ''}
                    onChange={(val) => {
                      const nextPhotos = draftReport.photos.map((p) =>
                        p.id === photo.id ? { ...p, caption: val } : p
                      );
                      commitReport({ ...draftReport, photos: nextPhotos });
                    }}
                    placeholder="Enter description shown under picture in PDF / Word..."
                    className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Bottom Quick Save & Export Bar */}
      <div className="flex flex-wrap justify-end gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => void handleSaveShiftReport()}
          disabled={isSaving || isExporting || isExportingDocx}
          className="min-h-[46px] inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-400"
        >
          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{isSaving ? 'Saving…' : 'Save Shift Report'}</span>
        </button>

        <button
          type="button"
          onClick={handleExportDocx}
          disabled={isExportingDocx || isExporting || isSaving}
          className="min-h-[46px] inline-flex items-center gap-2 rounded-xl border border-sky-700 bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:bg-slate-400 disabled:border-slate-400"
        >
          <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{isExportingDocx ? 'Generating Word…' : 'Export Word (.docx)'}</span>
        </button>

        <button
          type="button"
          onClick={handleExportPdf}
          disabled={isExporting || isExportingDocx || isSaving}
          className="min-h-[46px] inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-400"
        >
          <FileDown className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{isExporting ? 'Generating PDF…' : 'Export Shift Report PDF'}</span>
        </button>
      </div>

      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCaptured={({ dataUrl, sizeKb, caption }) => {
          const newPhoto: CompressedPhoto = {
            id: crypto.randomUUID(),
            dataUrl,
            sizeKb,
            caption: caption || '',
            takenAt: new Date().toISOString(),
          };
          commitReport({
            ...draftReport,
            photos: [...draftReport.photos, newPhoto],
          });
          setIsCameraOpen(false);
          onNotify('Captured photo added to Picture Records');
        }}
      />

      <SignaturePadModal
        isOpen={isSignaturePadOpen}
        initialName={draftReport.sign || draftReport.completedBy}
        onClose={() => setIsSignaturePadOpen(false)}
        onSave={(dataUrl) => {
          commitReport({
            ...draftReport,
            signatureImageDataUrl: dataUrl,
          });
          setIsSignaturePadOpen(false);
          onNotify('Handwritten signature saved');
        }}
      />
    </div>
  );
}

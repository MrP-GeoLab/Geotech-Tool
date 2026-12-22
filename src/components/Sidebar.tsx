import { useEffect, useState } from 'react';
import {
  Archive,
  BookOpen,
  Download,
  FolderPlus,
  Loader2,
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  Wrench,
  ClipboardList,
  Ruler,
  History,
  ChevronRight,
  ChevronDown,
  Activity,
  FileBarChart2,
  FileText,
  HardDriveDownload,
  Crosshair,
  Compass,
  Gauge,
  Layers,
  Settings2,
  ShoppingCart,
  TrendingUp,
  Cpu,
} from 'lucide-react';
import { collectInstalledSensors } from './SensorRegisterView';
import {
  exportUserGuideToDocx,
  exportUserGuideToPdf,
} from '../utils/userGuideExport';
import {
  listArchivedReports,
  subscribeReportsArchive,
} from '../utils/reportsDb';
import {
  AppSection,
  AppView,
  Borehole,
  CrackMeterSubView,
  InclinometerSubView,
  InstallationSubView,
  ManualMonitoringSubView,
  Project,
  ReadingUnit,
} from '../types/extensometer';
import {
  formatDateTimeShort,
  getBoreholeStats,
  isImportOnlyBorehole,
  isInstallationBorehole,
  isReadingsBorehole,
  isVwpBorehole,
  toLocalDateTimeInputValue,
} from '../utils/calculations';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeSection: AppSection;
  activeInstallationView: InstallationSubView;
  activeVwpView: InstallationSubView;
  activeInclinometerView: InclinometerSubView;
  activeCrackMeterView: CrackMeterSubView;
  activeManualMonitoringView: ManualMonitoringSubView;
  activeView: AppView;
  onSelectSection: (section: AppSection) => void;
  onSelectInstallationView: (view: InstallationSubView) => void;
  onSelectVwpView: (view: InstallationSubView) => void;
  onSelectInclinometerView: (view: InclinometerSubView) => void;
  onSelectCrackMeterView: (view: CrackMeterSubView) => void;
  onSelectManualMonitoringView: (view: ManualMonitoringSubView) => void;
  onSelectView: (view: AppView) => void;
  projects: Project[];
  activeProjectId: string | null;
  activeBoreholeId: string | null;
  onSelectProject: (projectId: string) => void;
  onSelectBorehole: (boreholeId: string) => void;
  onCreateProject: (name: string, unit: ReadingUnit, client?: string) => void;
  onRenameProject: (projectId: string, name: string, unit: ReadingUnit) => void;
  onDeleteProject: (projectId: string) => void;
  onCreateBorehole: (
    name: string,
    location?: string,
    installationDate?: string
  ) => { ok: boolean; error?: string } | void;
  onRenameBorehole: (boreholeId: string, name: string, location?: string) => void;
  onDeleteBorehole: (boreholeId: string) => void;
  onLoadStarterVwpRecords: () => void;
  hiddenSections: Set<AppSection>;
  onOpenTabSettings: () => void;
  onOpenUserGuide?: () => void;
  onNotify?: (message: string) => void;
}

export function Sidebar({
  isOpen,
  onClose,
  activeSection,
  activeInstallationView,
  activeVwpView,
  activeInclinometerView,
  activeCrackMeterView,
  activeManualMonitoringView,
  activeView,
  onSelectSection,
  onSelectInstallationView,
  onSelectVwpView,
  onSelectInclinometerView,
  onSelectCrackMeterView,
  onSelectManualMonitoringView,
  onSelectView,
  projects,
  activeProjectId,
  activeBoreholeId,
  onSelectProject,
  onSelectBorehole,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  onCreateBorehole,
  onRenameBorehole,
  onDeleteBorehole,
  onLoadStarterVwpRecords,
  hiddenSections,
  onOpenTabSettings,
  onOpenUserGuide,
  onNotify,
}: SidebarProps) {
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const visibleBoreholes = activeProject
    ? activeSection === 'installation'
      ? activeProject.boreholes.filter(isInstallationBorehole)
      : activeSection === 'vwp'
      ? activeProject.boreholes.filter(isVwpBorehole)
      : activeSection === 'readings'
      ? activeProject.boreholes.filter(isReadingsBorehole)
      : activeSection === 'ipx'
      ? activeProject.boreholes.filter((b) => !isVwpBorehole(b))
      : activeProject.boreholes
    : [];

  const [projectTreeExpanded, setProjectTreeExpanded] = useState(true);
  const [boreholesExpanded, setBoreholesExpanded] = useState(true);
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjClient, setNewProjClient] = useState('');
  const [newProjUnit, setNewProjUnit] = useState<ReadingUnit>('m');

  const [editingProjId, setEditingProjId] = useState<string | null>(null);
  const [editProjName, setEditProjName] = useState('');
  const [editProjUnit, setEditProjUnit] = useState<ReadingUnit>('m');

  const [showNewBorehole, setShowNewBorehole] = useState(false);
  const [newBhName, setNewBhName] = useState('');
  const [newBhLocation, setNewBhLocation] = useState('');
  const [newBhInstallDate, setNewBhInstallDate] = useState(() =>
    toLocalDateTimeInputValue()
  );
  const [newBhError, setNewBhError] = useState<string | null>(null);

  const [editingBhId, setEditingBhId] = useState<string | null>(null);
  const [editBhName, setEditBhName] = useState('');
  const [editBhLocation, setEditBhLocation] = useState('');

  const [confirmDeleteProjId, setConfirmDeleteProjId] = useState<string | null>(null);
  const [confirmDeleteBhId, setConfirmDeleteBhId] = useState<string | null>(null);
  const [savedReportsCount, setSavedReportsCount] = useState<number>(0);
  const [downloadingGuide, setDownloadingGuide] = useState<'pdf' | 'docx' | null>(null);

  useEffect(() => {
    let active = true;
    const loadCount = async () => {
      const items = await listArchivedReports();
      if (active) setSavedReportsCount(items.length);
    };
    void loadCount();
    const unsub = subscribeReportsArchive(() => {
      void loadCount();
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    setEditingProjId(null);
    setEditingBhId(null);
    setConfirmDeleteProjId(null);
    setConfirmDeleteBhId(null);
    setNewBhError(null);
  }, [activeProjectId]);

  if (!isOpen) return null;

  const closeOnMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      onClose();
    }
  };

  const handleCreateProjectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    onCreateProject(newProjName.trim(), newProjUnit, newProjClient.trim() || undefined);
    setNewProjName('');
    setNewProjClient('');
    setNewProjUnit('m');
    setShowNewProject(false);
  };

  const handleCreateBoreholeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBhName.trim()) return;
    const res = onCreateBorehole(
      newBhName.trim(),
      newBhLocation.trim() || undefined,
      activeSection === 'installation' || activeSection === 'vwp'
        ? newBhInstallDate
        : undefined
    );
    if (res && res.ok === false) {
      setNewBhError(res.error || 'Could not add borehole.');
      return;
    }
    setNewBhError(null);
    setNewBhName('');
    setNewBhLocation('');
    setNewBhInstallDate(toLocalDateTimeInputValue());
    setShowNewBorehole(false);
    closeOnMobile();
  };

  const startEditProject = (p: Project) => {
    setEditingProjId(p.id);
    setEditProjName(p.name);
    setEditProjUnit(p.unit);
  };

  const saveEditProject = (projectId: string) => {
    if (!editProjName.trim()) return;
    onRenameProject(projectId, editProjName.trim(), editProjUnit);
    setEditingProjId(null);
  };

  const startEditBorehole = (bh: Borehole) => {
    setEditingBhId(bh.id);
    setEditBhName(bh.name);
    setEditBhLocation(bh.location || '');
  };

  const saveEditBorehole = (bhId: string) => {
    if (!editBhName.trim()) return;
    onRenameBorehole(bhId, editBhName.trim(), editBhLocation.trim() || undefined);
    setEditingBhId(null);
  };

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-xs lg:hidden"
      />

      <aside
        aria-label="Workspace navigation drawer"
        className="fixed inset-y-0 left-0 z-50 w-[88vw] max-w-[340px] overflow-y-auto bg-white shadow-2xl lg:static lg:z-auto lg:w-[320px] lg:shrink-0 lg:border-r lg:border-slate-200 lg:shadow-none"
      >
        <div className="p-4 sm:p-5 space-y-6">
          {/* Drawer Header */}
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <span className="text-sm font-bold uppercase tracking-wider text-slate-600">
              Menu &amp; Projects
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close menu"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              <X className="w-4 h-4" aria-hidden="true" />
              <span>Close</span>
            </button>
          </div>

          {/* 1. Project & Boreholes Branch (Top) */}
          <section
            aria-labelledby="tree-project-heading"
            className="space-y-3"
          >
            <button
              type="button"
              onClick={() => setProjectTreeExpanded((v) => !v)}
              className="flex min-h-[44px] w-full items-center justify-between text-left px-1 text-xs font-bold uppercase tracking-wider text-slate-600 hover:text-slate-900"
            >
              <span id="tree-project-heading">Project &amp; Borehole</span>
              {projectTreeExpanded ? (
                <ChevronDown className="w-5 h-5 text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronRight className="w-5 h-5 text-slate-400" aria-hidden="true" />
              )}
            </button>

            {projectTreeExpanded && (
              <div className="space-y-5">
                {/* Project Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-700">Project</span>
                    <button
                      type="button"
                      onClick={() => setShowNewProject((v) => !v)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-sky-700 hover:bg-sky-50 whitespace-nowrap"
                    >
                      <FolderPlus className="w-4 h-4" aria-hidden="true" />
                      <span>New Project</span>
                    </button>
                  </div>

                  {showNewProject && (
                    <form
                      onSubmit={handleCreateProjectSubmit}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3"
                    >
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">
                          Project Name
                        </label>
                        <input
                          type="text"
                          value={newProjName}
                          onChange={(e) => setNewProjName(e.target.value)}
                          placeholder="e.g. South Tunnel Portal"
                          required
                          autoFocus
                          className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-sm font-medium text-slate-700 mb-1">
                            Client
                          </label>
                          <input
                            type="text"
                            value={newProjClient}
                            onChange={(e) => setNewProjClient(e.target.value)}
                            placeholder="Optional"
                            className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-700 mb-1">
                            Unit
                          </label>
                          <select
                            value={newProjUnit}
                            onChange={(e) => setNewProjUnit(e.target.value as ReadingUnit)}
                            className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                          >
                            <option value="m">Meters (m)</option>
                            <option value="ft">Feet (ft)</option>
                          </select>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowNewProject(false)}
                          className="min-h-[44px] rounded-lg px-3.5 text-sm font-medium text-slate-600 hover:bg-slate-200"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="min-h-[44px] rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
                        >
                          Create
                        </button>
                      </div>
                    </form>
                  )}

                  {projects.length === 0 ? (
                    <p className="text-sm text-slate-500 py-1">
                      No projects yet. Create one to begin.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label="Select project"
                          value={activeProjectId ?? ''}
                          onChange={(e) => onSelectProject(e.target.value)}
                          className="w-full min-h-[44px] min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
                        >
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.unit})
                            </option>
                          ))}
                        </select>
                        {activeProject && (
                          <>
                            <button
                              type="button"
                              onClick={() => startEditProject(activeProject)}
                              title="Edit project"
                              aria-label="Edit active project"
                              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 shrink-0"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProjId(activeProject.id)}
                              title="Delete project"
                              aria-label="Delete active project"
                              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:text-rose-700 hover:bg-rose-50 shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>

                      {activeProject && editingProjId === activeProject.id && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                          <input
                            type="text"
                            value={editProjName}
                            onChange={(e) => setEditProjName(e.target.value)}
                            className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <select
                              value={editProjUnit}
                              onChange={(e) =>
                                setEditProjUnit(e.target.value as ReadingUnit)
                              }
                              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm"
                            >
                              <option value="m">Meters (m)</option>
                              <option value="ft">Feet (ft)</option>
                            </select>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setEditingProjId(null)}
                                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-800"
                                aria-label="Cancel project edit"
                              >
                                <X className="w-5 h-5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => saveEditProject(activeProject.id)}
                                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-sky-700 hover:text-sky-900"
                                aria-label="Save project edit"
                              >
                                <Check className="w-5 h-5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {activeProject && confirmDeleteProjId === activeProject.id && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 space-y-2.5">
                          <p>
                            Delete <strong>{activeProject.name}</strong> and all its boreholes?
                          </p>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProjId(null)}
                              className="min-h-[40px] px-3 rounded-lg bg-white text-slate-700 border border-slate-200 font-medium"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteProject(activeProject.id);
                                setConfirmDeleteProjId(null);
                              }}
                              className="min-h-[40px] px-3.5 rounded-lg bg-rose-600 font-semibold text-white hover:bg-rose-700"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Boreholes inside Project (Foldable) */}
                {activeProject && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setBoreholesExpanded((v) => !v)}
                        aria-expanded={boreholesExpanded}
                        className="inline-flex min-h-[40px] min-w-0 items-center gap-1.5 rounded-lg px-1 text-left text-sm font-semibold text-slate-700 hover:text-slate-900"
                      >
                        {boreholesExpanded ? (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate">
                          {activeSection === 'installation' || activeSection === 'readings'
                            ? `MagEx Boreholes (${visibleBoreholes.length})`
                            : activeSection === 'vwp'
                            ? `VWP Boreholes (${visibleBoreholes.length})`
                            : `Boreholes (${visibleBoreholes.length})`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBoreholesExpanded(true);
                          setShowNewBorehole((v) => !v);
                          setNewBhError(null);
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-sm font-semibold text-sky-700 hover:bg-sky-50 whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        <span>Add Borehole</span>
                      </button>
                    </div>

                    {!boreholesExpanded ? (
                      visibleBoreholes.length > 0 && activeBoreholeId ? (
                        <div className="px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-center justify-between gap-2">
                          <span className="truncate">
                            Selected:{' '}
                            <strong className="text-slate-900">
                              {visibleBoreholes.find((b) => b.id === activeBoreholeId)?.name ??
                                visibleBoreholes[0].name}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => setBoreholesExpanded(true)}
                            className="text-sky-700 font-semibold hover:underline shrink-0"
                          >
                            Show list
                          </button>
                        </div>
                      ) : null
                    ) : (
                      <>
                        {showNewBorehole && (
                          <form
                            onSubmit={handleCreateBoreholeSubmit}
                            className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5"
                          >
                            <input
                              type="text"
                              value={newBhName}
                              onChange={(e) => {
                                setNewBhName(e.target.value);
                                setNewBhError(null);
                              }}
                              placeholder={
                                activeSection === 'vwp'
                                  ? 'Borehole name (e.g. BH-PZ-03)'
                                  : 'Borehole name (e.g. BH-EX-03)'
                              }
                              required
                              autoFocus
                              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                            />
                            {(activeSection === 'installation' ||
                              activeSection === 'vwp') && (
                              <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                  Installation Date &amp; Time
                                </label>
                                <input
                                  type="datetime-local"
                                  value={newBhInstallDate}
                                  onChange={(e) => {
                                    setNewBhInstallDate(e.target.value);
                                    setNewBhError(null);
                                  }}
                                  required
                                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                                />
                              </div>
                            )}
                            <input
                              type="text"
                              value={newBhLocation}
                              onChange={(e) => setNewBhLocation(e.target.value)}
                              placeholder="Location / Chainage (optional)"
                              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                            />
                            {newBhError && (
                              <div
                                role="alert"
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-900"
                              >
                                {newBhError}
                              </div>
                            )}
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setShowNewBorehole(false);
                                  setNewBhError(null);
                                }}
                                className="min-h-[40px] px-3 text-sm font-medium text-slate-600"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="min-h-[40px] rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
                              >
                                Add
                              </button>
                            </div>
                          </form>
                        )}

                        {visibleBoreholes.length === 0 ? (
                          <div className="space-y-2">
                            <p className="text-xs sm:text-sm text-slate-500">
                              {activeSection === 'installation'
                                ? 'No MagEx installation boreholes yet. Add one above (Excel-imported boreholes stay separate in MagEx Readings).'
                                : activeSection === 'vwp'
                                ? 'No VWP installation boreholes in this project yet.'
                                : activeSection === 'readings'
                                ? 'No MagEx boreholes in this project yet. MagEx Readings is only available for MagEx boreholes.'
                                : 'No boreholes yet.'}
                            </p>
                            {activeSection === 'vwp' && (
                              <button
                                type="button"
                                onClick={() => {
                                  onLoadStarterVwpRecords();
                                  closeOnMobile();
                                }}
                                className="min-h-[38px] w-full rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                              >
                                Load Sample VWP Records
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {visibleBoreholes.map((bh) => {
                              const isActive = bh.id === activeBoreholeId;
                              const stats = getBoreholeStats(bh, activeProject.unit);
                              const isExcelOnly = isImportOnlyBorehole(bh);

                              if (editingBhId === bh.id) {
                                return (
                                  <div
                                    key={bh.id}
                                    className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5"
                                  >
                                    <input
                                      type="text"
                                      value={editBhName}
                                      onChange={(e) => setEditBhName(e.target.value)}
                                      className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-medium"
                                    />
                                    <input
                                      type="text"
                                      value={editBhLocation}
                                      onChange={(e) => setEditBhLocation(e.target.value)}
                                      placeholder="Location"
                                      className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm"
                                    />
                                    <div className="flex justify-end gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setEditingBhId(null)}
                                        className="min-h-[40px] px-3 text-sm font-medium text-slate-600"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => saveEditBorehole(bh.id)}
                                        className="min-h-[40px] px-3.5 rounded-lg bg-sky-600 text-sm font-semibold text-white"
                                      >
                                        Save
                                      </button>
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div key={bh.id} className="space-y-1.5">
                                  <div
                                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                                      isActive
                                        ? 'border-sky-600 bg-sky-50/75'
                                        : 'border-slate-200 bg-white hover:bg-slate-50'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onSelectBorehole(bh.id);
                                        closeOnMobile();
                                      }}
                                      className="flex-1 min-w-0 min-h-[44px] flex flex-col justify-center text-left focus-visible:outline-none"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span
                                          className={`text-sm font-semibold truncate ${
                                            isActive ? 'text-sky-950' : 'text-slate-900'
                                          }`}
                                        >
                                          {bh.name}
                                        </span>
                                        <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                                          {isVwpBorehole(bh) && bh.vwpInstallation
                                            ? `${bh.vwpInstallation.sensors.length} VWP`
                                            : `${stats.readingCount}r`}
                                        </span>
                                      </div>
                                      <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums truncate">
                                        {isVwpBorehole(bh) && bh.vwpInstallation
                                          ? bh.vwpInstallation.installationDate
                                            ? formatDateTimeShort(
                                                bh.vwpInstallation.installationDate
                                              )
                                            : `${bh.vwpInstallation.sensors.length} sensor(s)`
                                          : stats.latestTimestamp
                                          ? formatDateTimeShort(stats.latestTimestamp)
                                          : 'No readings'}
                                        {activeSection !== 'vwp' && isVwpBorehole(bh)
                                          ? ' · VWP'
                                          : activeSection !== 'installation' &&
                                            activeSection !== 'vwp' &&
                                            isExcelOnly
                                          ? ' · Excel'
                                          : activeSection !== 'installation' &&
                                            activeSection !== 'vwp' &&
                                            bh.installation
                                          ? ' · Installed'
                                          : ''}
                                      </p>
                                    </button>

                                    <div className="flex items-center gap-0.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => startEditBorehole(bh)}
                                        title="Rename borehole"
                                        aria-label={`Edit ${bh.name}`}
                                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white"
                                      >
                                        <Pencil className="w-4 h-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteBhId(bh.id)}
                                        title="Delete borehole"
                                        aria-label={`Delete ${bh.name}`}
                                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </div>

                                  {confirmDeleteBhId === bh.id && (
                                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 space-y-2">
                                      <p>
                                        Delete <strong>{bh.name}</strong>?
                                      </p>
                                      <div className="flex justify-end gap-2">
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteBhId(null)}
                                          className="min-h-[38px] px-3 rounded-lg bg-white text-slate-700 border border-slate-200 font-medium"
                                        >
                                          Cancel
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            onDeleteBorehole(bh.id);
                                            setConfirmDeleteBhId(null);
                                          }}
                                          className="min-h-[38px] px-3 rounded-lg bg-rose-600 text-white font-semibold"
                                        >
                                          Delete
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 2. Module Navigation */}
          <nav
            aria-label="App Modules"
            className="pt-4 border-t border-slate-200 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Workspace Mode
              </div>
              <button
                type="button"
                onClick={onOpenTabSettings}
                title="Show or hide sections in the menu tree"
                aria-label="Show or hide sections in menu tree"
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                  hiddenSections.size > 0
                    ? 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Show / Hide Tabs</span>
                {hiddenSections.size > 0 && (
                  <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold text-white leading-none">
                    {hiddenSections.size} off
                  </span>
                )}
              </button>
            </div>

            {!hiddenSections.has('vwp') && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  onSelectSection('vwp');
                }}
                className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                  activeSection === 'vwp'
                    ? 'border-sky-600 bg-sky-50 text-sky-950'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <Activity
                  className={`w-5 h-5 shrink-0 ${
                    activeSection === 'vwp' ? 'text-sky-700' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">VWP Installation</span>
              </button>

              {activeSection === 'vwp' && (
                <div className="ml-4 pl-3 border-l-2 border-slate-200 space-y-1 py-1">
                  {(
                    [
                      { id: 'schematic', label: 'Design & Schematic' },
                      { id: 'grout', label: 'Grout Calculator' },
                      { id: 'diary', label: 'Site Diary' },
                    ] as const
                  ).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        onSelectVwpView(sub.id);
                        closeOnMobile();
                      }}
                      className={`flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm transition-colors ${
                        activeVwpView === sub.id
                          ? 'bg-slate-100 font-semibold text-sky-800'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      {sub.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            )}

            {!hiddenSections.has('installation') && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  onSelectSection('installation');
                }}
                className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                  activeSection === 'installation'
                    ? 'border-sky-600 bg-sky-50 text-sky-950'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <Wrench
                  className={`w-5 h-5 shrink-0 ${
                    activeSection === 'installation' ? 'text-sky-700' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">MagEx Installation</span>
              </button>

              {activeSection === 'installation' && (
                <div className="ml-4 pl-3 border-l-2 border-slate-200 space-y-1 py-1">
                  {(
                    [
                      { id: 'schematic', label: 'Design & Schematic' },
                      { id: 'grout', label: 'Grout Calculator' },
                      { id: 'diary', label: 'Site Diary' },
                    ] as const
                  ).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        onSelectInstallationView(sub.id);
                        closeOnMobile();
                      }}
                      className={`flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm transition-colors ${
                        activeInstallationView === sub.id
                          ? 'bg-slate-100 font-semibold text-sky-800'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      {sub.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            )}

            {!hiddenSections.has('readings') && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  onSelectSection('readings');
                }}
                className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                  activeSection === 'readings'
                    ? 'border-sky-600 bg-sky-50 text-sky-950'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <ClipboardList
                  className={`w-5 h-5 shrink-0 ${
                    activeSection === 'readings' ? 'text-sky-700' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate">MagEx Readings</div>
                  <div className="text-[11px] font-normal text-slate-500 truncate">
                    MagEx boreholes only
                  </div>
                </div>
              </button>

              {activeSection === 'readings' && (
                <div className="ml-4 pl-3 border-l-2 border-slate-200 space-y-1 py-1">
                  {(
                    [
                      { id: 'readings', label: 'Readings Log' },
                      { id: 'profile', label: 'Depth Profile' },
                      { id: 'graphs', label: 'Graphs' },
                      { id: 'import', label: 'Import Excel' },
                    ] as const
                  ).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        onSelectView(sub.id);
                        closeOnMobile();
                      }}
                      className={`flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm transition-colors ${
                        activeView === sub.id
                          ? 'bg-slate-100 font-semibold text-sky-800'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      {sub.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            )}

            {!hiddenSections.has('ipx') && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('ipx');
                closeOnMobile();
              }}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeSection === 'ipx'
                  ? 'border-sky-600 bg-sky-50 text-sky-950'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Ruler
                className={`w-5 h-5 shrink-0 ${
                  activeSection === 'ipx' ? 'text-sky-700' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">IPX Installation</span>
            </button>
            )}

            {!hiddenSections.has('inclinometers') && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  onSelectSection('inclinometers');
                }}
                className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                  activeSection === 'inclinometers'
                    ? 'border-sky-600 bg-sky-50 text-sky-950'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <TrendingUp
                    className={`w-5 h-5 shrink-0 ${
                      activeSection === 'inclinometers'
                        ? 'text-sky-700'
                        : 'text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate">Inclinometers</span>
                </span>
                {(activeProject?.inclinometers?.length ?? 0) > 0 && (
                  <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs font-mono font-semibold text-slate-700 shrink-0">
                    {activeProject?.inclinometers?.length}
                  </span>
                )}
              </button>

              {activeSection === 'inclinometers' && (
                <div className="ml-4 pl-3 border-l-2 border-slate-200 space-y-1 py-1">
                  {(
                    [
                      { id: 'installation', label: 'Installation & Grout' },
                      { id: 'manual_surveys', label: 'Manual Probe & CSV' },
                      { id: 'ipi_automation', label: 'IPI Automation' },
                    ] as const
                  ).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        onSelectInclinometerView(sub.id);
                        closeOnMobile();
                      }}
                      className={`flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm transition-colors ${
                        activeInclinometerView === sub.id
                          ? 'bg-slate-100 font-semibold text-sky-800'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      {sub.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            )}

            {!hiddenSections.has('strain_gauges') && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('strain_gauges');
                closeOnMobile();
              }}
              className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeSection === 'strain_gauges'
                  ? 'border-sky-600 bg-sky-50 text-sky-950'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Cpu
                  className={`w-5 h-5 shrink-0 ${
                    activeSection === 'strain_gauges'
                      ? 'text-sky-700'
                      : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">Strain Gauges</span>
              </span>
              {(activeProject?.strainGauges?.length ?? 0) > 0 && (
                <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs font-mono font-semibold text-slate-700 shrink-0">
                  {activeProject?.strainGauges?.length}
                </span>
              )}
            </button>
            )}

            {!hiddenSections.has('crack_meters') && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  onSelectSection('crack_meters');
                }}
                className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                  activeSection === 'crack_meters'
                    ? 'border-sky-600 bg-sky-50 text-sky-950'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <Crosshair
                  className={`w-5 h-5 shrink-0 ${
                    activeSection === 'crack_meters'
                      ? 'text-sky-700'
                      : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">Crack Meters</span>
              </button>

              {activeSection === 'crack_meters' && (
                <div className="ml-4 pl-3 border-l-2 border-slate-200 space-y-1 py-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCrackMeterView('tell_tale');
                      closeOnMobile();
                    }}
                    className={`flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm transition-colors ${
                      activeCrackMeterView === 'tell_tale'
                        ? 'bg-slate-100 font-semibold text-sky-800'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    Tell Tale Cracks
                  </button>
                </div>
              )}
            </div>
            )}

            {!hiddenSections.has('manual_monitoring') && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  onSelectSection('manual_monitoring');
                }}
                className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                  activeSection === 'manual_monitoring'
                    ? 'border-sky-600 bg-sky-50 text-sky-950'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <Compass
                  className={`w-5 h-5 shrink-0 ${
                    activeSection === 'manual_monitoring'
                      ? 'text-sky-700'
                      : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">Manual Monitoring</span>
              </button>

              {activeSection === 'manual_monitoring' && (
                <div className="ml-4 pl-3 border-l-2 border-slate-200 space-y-1 py-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectManualMonitoringView('levelling');
                      closeOnMobile();
                    }}
                    className={`flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm transition-colors ${
                      activeManualMonitoringView === 'levelling'
                        ? 'bg-slate-100 font-semibold text-sky-800'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    Levelling
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectManualMonitoringView('surveys_3d');
                      closeOnMobile();
                    }}
                    className={`flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm transition-colors ${
                      activeManualMonitoringView === 'surveys_3d'
                        ? 'bg-slate-100 font-semibold text-sky-800'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    3D Surveys
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectManualMonitoringView('tunnel_monitoring');
                      closeOnMobile();
                    }}
                    className={`flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm transition-colors ${
                      activeManualMonitoringView === 'tunnel_monitoring'
                        ? 'bg-slate-100 font-semibold text-sky-800'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    Tunnel Monitoring
                  </button>
                </div>
              )}
            </div>
            )}

            {!hiddenSections.has('dcp_cbr') && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('dcp_cbr');
                closeOnMobile();
              }}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeSection === 'dcp_cbr'
                  ? 'border-sky-600 bg-sky-50 text-sky-950'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Gauge
                className={`w-5 h-5 shrink-0 ${
                  activeSection === 'dcp_cbr' ? 'text-sky-700' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">DCP to CBR</span>
            </button>
            )}

            {!hiddenSections.has('shift_report') && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('shift_report');
                closeOnMobile();
              }}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeSection === 'shift_report'
                  ? 'border-sky-600 bg-sky-50 text-sky-950'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <FileText
                className={`w-5 h-5 shrink-0 ${
                  activeSection === 'shift_report' ? 'text-sky-700' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">Shift Report</span>
            </button>
            )}

            {!hiddenSections.has('project_reports') && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('project_reports');
                closeOnMobile();
              }}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeSection === 'project_reports'
                  ? 'border-sky-600 bg-sky-50 text-sky-950'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <FileBarChart2
                className={`w-5 h-5 shrink-0 ${
                  activeSection === 'project_reports' ? 'text-sky-700' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">Project Reports</span>
            </button>
            )}

            {!hiddenSections.has('reports') && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('reports');
                closeOnMobile();
              }}
              className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeSection === 'reports'
                  ? 'border-sky-600 bg-sky-50 text-sky-950'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Archive
                  className={`w-5 h-5 shrink-0 ${
                    activeSection === 'reports' ? 'text-sky-700' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">Saved Reports</span>
              </span>
              {savedReportsCount > 0 && (
                <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs font-mono font-semibold text-slate-700 shrink-0">
                  {savedReportsCount}
                </span>
              )}
            </button>
            )}

            {!hiddenSections.has('sensor_register') && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('sensor_register');
                closeOnMobile();
              }}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeSection === 'sensor_register'
                  ? 'border-sky-600 bg-sky-50 text-sky-950'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Layers
                className={`w-5 h-5 shrink-0 ${
                  activeSection === 'sensor_register' ? 'text-sky-700' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate flex-1">Installed Sensors</span>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                  activeSection === 'sensor_register'
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {collectInstalledSensors(projects).length}
              </span>
            </button>
            )}

            {!hiddenSections.has('materials') && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('materials');
                closeOnMobile();
              }}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeSection === 'materials'
                  ? 'border-sky-600 bg-sky-50 text-sky-950'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <ShoppingCart
                className={`w-5 h-5 shrink-0 ${
                  activeSection === 'materials' ? 'text-sky-700' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate flex-1">Materials &amp; Suppliers</span>
            </button>
            )}

            {!hiddenSections.has('backup') && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('backup');
                closeOnMobile();
              }}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeSection === 'backup'
                  ? 'border-sky-600 bg-sky-50 text-sky-950'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <HardDriveDownload
                className={`w-5 h-5 shrink-0 ${
                  activeSection === 'backup' ? 'text-sky-700' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">Backup &amp; Sync</span>
            </button>
            )}

            {!hiddenSections.has('changelog') && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('changelog');
                closeOnMobile();
              }}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeSection === 'changelog'
                  ? 'border-sky-600 bg-sky-50 text-sky-950'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <History
                className={`w-5 h-5 shrink-0 ${
                  activeSection === 'changelog' ? 'text-sky-700' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">Changelog</span>
            </button>
            )}

            {/* Complete User Guide Manual (Interactive + PDF & Word downloads) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  onOpenUserGuide?.();
                  closeOnMobile();
                }}
                className="flex w-full items-center gap-2.5 text-left group"
              >
                <BookOpen
                  className="w-4 h-4 text-sky-700 shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 group-hover:text-sky-700 truncate">
                    App User Guide &amp; Manual
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    Open interactive guide or download offline copy
                  </div>
                </div>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={downloadingGuide !== null}
                  onClick={async () => {
                    setDownloadingGuide('pdf');
                    try {
                      const res = await exportUserGuideToPdf();
                      onNotify?.(res.message);
                    } finally {
                      setDownloadingGuide(null);
                    }
                  }}
                  className="min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {downloadingGuide === 'pdf' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{downloadingGuide === 'pdf' ? 'PDF…' : 'PDF Guide'}</span>
                </button>

                <button
                  type="button"
                  disabled={downloadingGuide !== null}
                  onClick={async () => {
                    setDownloadingGuide('docx');
                    try {
                      const res = await exportUserGuideToDocx();
                      onNotify?.(res.message);
                    } finally {
                      setDownloadingGuide(null);
                    }
                  }}
                  className="min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-50 disabled:opacity-50"
                >
                  {downloadingGuide === 'docx' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                  )}
                  <span>
                    {downloadingGuide === 'docx' ? 'Word…' : 'Word (.docx)'}
                  </span>
                </button>
              </div>
            </div>
          </nav>
        </div>
      </aside>
    </>
  );
}

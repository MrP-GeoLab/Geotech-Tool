import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  FileSpreadsheet,
  Mic,
  Plus,
} from 'lucide-react';
import {
  AppDatabase,
  AppSection,
  AppView,
  Borehole,
  CrackMeterSubView,
  DcpTestRecord,
  DeltaUnit,
  InclinometerBorehole,
  InclinometerSubView,
  InstallationSubView,
  IpxInstallationData,
  LevellingProjectData,
  MagExInstallationData,
  ManualMonitoringSubView,
  Project,
  ProjectSurvey3dData,
  ReadingSession,
  ReadingUnit,
  ShiftReport,
  StrainGaugeRecord,
  TellTaleCrackMeter,
  TunnelMonitoringProjectData,
  VwpInstallationData,
} from './types/extensometer';
import {
  createEmptyDatabase,
  createStarterDatabase,
  createStarterVwpBoreholes,
  loadDatabase,
  mergeDatabases,
  saveDatabase,
} from './utils/storage';
import {
  createDefaultGroutMixConfig,
  formatDateTimeShort,
  formatMagnetCode,
  getBoreholeStats,
  isInstallationBaselineReading,
  isInstallationBorehole,
  isReadingsBorehole,
  isVwpBorehole,
  roundPrecision,
  sortReadingsChronologically,
  syncInstallationBaselineReadings,
  toLocalDateTimeInputValue,
  validateInstallationDateAgainstReadings,
} from './utils/calculations';
import { BatchExcelImportItem, exportBoreholeToExcel } from './utils/excel';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { ReadingEntryPanel } from './components/ReadingEntryPanel';
import { ReadingsTable } from './components/ReadingsTable';
import { DepthProfileView } from './components/DepthProfileView';
import { MagExGraphsView } from './components/MagExGraphsView';
import { ExcelImportView } from './components/ExcelImportView';
import { BackupSyncView } from './components/BackupSyncView';
import { MagExInstallationView } from './components/MagExInstallationView';
import {
  createEmptyVwpSensor,
  VwpInstallationView,
} from './components/VwpInstallationView';
import { IpxInstallationView } from './components/IpxInstallationView';
import { InclinometerView } from './components/InclinometerView';
import { StrainGaugeView } from './components/StrainGaugeView';
import { CrackMetersView } from './components/CrackMetersView';
import { LevellingView } from './components/LevellingView';
import { Survey3dView } from './components/Survey3dView';
import { TunnelMonitoringView } from './components/TunnelMonitoringView';
import { DcpCbrView } from './components/DcpCbrView';
import { ShiftReportView } from './components/ShiftReportView';
import { ProjectReportBuilderView } from './components/ProjectReportBuilderView';
import { SavedReportsView } from './components/SavedReportsView';
import {
  SensorNavigationTarget,
  SensorRegisterView,
} from './components/SensorRegisterView';
import { MaterialsFinderView } from './components/MaterialsFinderView';
import { ChangelogView } from './components/ChangelogView';
import { ExportFilenameModal } from './components/ExportFilenameModal';
import { DesktopUpdateModal } from './components/DesktopUpdateModal';
import { AndroidUpdateModal } from './components/AndroidUpdateModal';
import { WorkspaceTabsSettingsModal } from './components/WorkspaceTabsSettingsModal';
import {
  GuideProvider,
  SectionGuideButton,
  SectionGuideModal,
} from './components/SectionGuideModal';
import { GuideTopicId } from './constants/sectionGuides';
import { OfflineBanner, PWAInstallBanner } from './components/PWAInstallPanel';
import { FirebaseProvider } from './contexts/FirebaseContext';
import { setActiveExportContext } from './utils/fileExport';
import { createDefaultLevellingData } from './utils/levellingUtils';
import { createDefaultSurvey3dData } from './utils/survey3dUtils';
import { createDefaultTunnelData } from './utils/tunnelUtils';
import {
  WORKSPACE_TABS,
  getFirstVisibleSection,
  loadHiddenSections,
  saveHiddenSections,
} from './constants/workspaceTabs';
import {
  DesktopUpdateStatus,
  getDesktopUpdateStatus,
  isDesktopApp,
  subscribeDesktopUpdates,
  subscribeOpenDesktopUpdatesModal,
} from './utils/desktopBridge';
import {
  AndroidGithubRepoConfig,
  AndroidUpdateStatus,
  checkForAndroidUpdates,
  createInitialAndroidUpdateStatus,
  isAndroidApp,
} from './utils/androidUpdater';

const VIEW_ORDER: AppView[] = ['readings', 'profile', 'graphs', 'import'];

function isTouchInsideHorizontalScroller(target: EventTarget | null): boolean {
  let node = target instanceof Element ? target : null;
  while (node) {
    if (node.hasAttribute('data-no-swipe')) {
      return true;
    }
    const tag = node.tagName.toUpperCase();
    if (
      tag === 'INPUT' ||
      tag === 'SELECT' ||
      tag === 'TEXTAREA' ||
      tag === 'SVG'
    ) {
      return true;
    }
    if (node instanceof HTMLElement) {
      const style = window.getComputedStyle(node);
      const canScrollX =
        (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
        node.scrollWidth > node.clientWidth + 4;
      if (canScrollX) {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

export default function App() {
  const [database, setDatabase] = useState<AppDatabase>(() => loadDatabase());
  const [hiddenSections, setHiddenSections] = useState<Set<AppSection>>(() =>
    loadHiddenSections()
  );
  const [tabSettingsOpen, setTabSettingsOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<AppSection>(() =>
    getFirstVisibleSection(loadHiddenSections(), 'readings')
  );
  const [activeInstallationView, setActiveInstallationView] =
    useState<InstallationSubView>('schematic');
  const [activeVwpView, setActiveVwpView] =
    useState<InstallationSubView>('schematic');
  const [activeInclinometerView, setActiveInclinometerView] =
    useState<InclinometerSubView>('installation');
  const [activeCrackMeterView, setActiveCrackMeterView] =
    useState<CrackMeterSubView>('tell_tale');
  const [activeManualMonitoringView, setActiveManualMonitoringView] =
    useState<ManualMonitoringSubView>('levelling');
  const [activeView, setActiveView] = useState<AppView>('readings');
  const [sensorFocus, setSensorFocus] = useState<{
    id: string;
    nonce: number;
  } | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [deltaUnit, setDeltaUnit] = useState<DeltaUnit>('mm');

  // Reading Entry / Edit panel state
  const [isEntryOpen, setIsEntryOpen] = useState(false);
  const [entryInitialMode, setEntryInitialMode] = useState<'manual' | 'voice'>(
    'manual'
  );
  const [editingReading, setEditingReading] = useState<ReadingSession | null>(
    null
  );
  const [newInstallBhName, setNewInstallBhName] = useState('');
  const [newInstallBhDate, setNewInstallBhDate] = useState(() =>
    toLocalDateTimeInputValue()
  );
  const [newInstallBhLocation, setNewInstallBhLocation] = useState('');
  const [newInstallBhError, setNewInstallBhError] = useState<string | null>(null);
  const [newVwpBhName, setNewVwpBhName] = useState('');
  const [newVwpBhDate, setNewVwpBhDate] = useState(() =>
    toLocalDateTimeInputValue()
  );
  const [newVwpBhLocation, setNewVwpBhLocation] = useState('');
  const [newVwpBhError, setNewVwpBhError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [desktopUpdateModalOpen, setDesktopUpdateModalOpen] = useState(false);
  const [desktopUpdateStatus, setDesktopUpdateStatus] =
    useState<DesktopUpdateStatus | null>(null);
  const [androidUpdateModalOpen, setAndroidUpdateModalOpen] = useState(false);
  const [androidUpdateStatus, setAndroidUpdateStatus] =
    useState<AndroidUpdateStatus>(() => createInitialAndroidUpdateStatus());
  const [guideState, setGuideState] = useState<{
    open: boolean;
    topicId: GuideTopicId;
    subTopicId?: string;
  }>({ open: false, topicId: 'readings', subTopicId: 'readings' });

  const openGuide = (topicId: GuideTopicId, subTopicId?: string) => {
    setGuideState({ open: true, topicId, subTopicId });
  };

  const lastBoreholeSectionRef = useRef<'readings' | 'installation' | 'ipx' | 'vwp'>('readings');
  useEffect(() => {
    if (
      activeSection === 'readings' ||
      activeSection === 'installation' ||
      activeSection === 'ipx' ||
      activeSection === 'vwp'
    ) {
      lastBoreholeSectionRef.current = activeSection;
    }
  }, [activeSection]);

  const swipeStartRef = useRef<{
    x: number;
    y: number;
    ignored: boolean;
  } | null>(null);

  useEffect(() => {
    if (!isDesktopApp()) return;
    let active = true;
    void getDesktopUpdateStatus().then((initial) => {
      if (active && initial) {
        setDesktopUpdateStatus(initial);
      }
    });
    const unsubStatus = subscribeDesktopUpdates((next) => {
      setDesktopUpdateStatus(next);
      if (next.state === 'available') {
        setToast(
          `Update v${next.availableVersion || 'new'} available — click Updates to download`
        );
      } else if (next.state === 'downloaded') {
        setDesktopUpdateModalOpen(true);
      }
    });
    const unsubOpen = subscribeOpenDesktopUpdatesModal(() => {
      setDesktopUpdateModalOpen(true);
    });
    return () => {
      active = false;
      unsubStatus();
      unsubOpen();
    };
  }, []);

  useEffect(() => {
    if (!isAndroidApp()) return;
    let active = true;
    void checkForAndroidUpdates().then((next) => {
      if (!active) return;
      setAndroidUpdateStatus(next);
      if (next.state === 'available') {
        setToast(
          `Android update v${next.availableVersion || 'new'} available — tap Updates to download APK`
        );
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const saved = saveDatabase(database);
    if (!saved) {
      setToast(
        'Storage nearly full — export a .json backup or remove excess photos'
      );
    }
  }, [database]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activeProject: Project | null =
    database.projects.find((p) => p.id === database.activeProjectId) ??
    database.projects[0] ??
    null;

  const activeBorehole: Borehole | null = activeProject
    ? activeProject.boreholes.find((b) => b.id === database.activeBoreholeId) ??
      activeProject.boreholes[0] ??
      null
    : null;

  const installationBorehole: Borehole | null = activeProject
    ? activeBorehole && isInstallationBorehole(activeBorehole)
      ? activeBorehole
      : activeProject.boreholes.find(isInstallationBorehole) ?? null
    : null;

  const vwpBorehole: Borehole | null = activeProject
    ? activeBorehole && isVwpBorehole(activeBorehole)
      ? activeBorehole
      : activeProject.boreholes.find(isVwpBorehole) ?? null
    : null;

  const readingsBorehole: Borehole | null = activeProject
    ? activeBorehole && isReadingsBorehole(activeBorehole)
      ? activeBorehole
      : activeProject.boreholes.find(isReadingsBorehole) ?? null
    : null;

  const ipxBorehole: Borehole | null = activeProject
    ? activeBorehole && !isVwpBorehole(activeBorehole)
      ? activeBorehole
      : activeProject.boreholes.find((b) => !isVwpBorehole(b)) ?? null
    : null;

  const headerContextBorehole =
    activeSection === 'installation'
      ? installationBorehole
      : activeSection === 'vwp'
      ? vwpBorehole
      : activeSection === 'readings'
      ? readingsBorehole
      : activeSection === 'ipx'
      ? ipxBorehole
      : activeSection === 'sensor_register' ||
        activeSection === 'materials' ||
        activeSection === 'inclinometers' ||
        activeSection === 'strain_gauges' ||
        activeSection === 'crack_meters' ||
        activeSection === 'manual_monitoring' ||
        activeSection === 'dcp_cbr' ||
        activeSection === 'shift_report' ||
        activeSection === 'project_reports' ||
        activeSection === 'reports' ||
        activeSection === 'backup' ||
        activeSection === 'changelog'
      ? null
      : activeBorehole;

  useEffect(() => {
    setActiveExportContext({
      projectId: activeProject?.id,
      projectName: activeProject?.name,
      boreholeName: headerContextBorehole?.name,
    });
  }, [activeProject?.id, activeProject?.name, headerContextBorehole?.name]);

  const sortedReadings = readingsBorehole
    ? sortReadingsChronologically(readingsBorehole.readings)
    : [];

  const showToast = (msg: string) => setToast(msg);

  const handleToggleSectionVisibility = (section: AppSection) => {
    const nextHidden = new Set(hiddenSections);
    if (nextHidden.has(section)) {
      nextHidden.delete(section);
    } else {
      if (WORKSPACE_TABS.length - nextHidden.size <= 1) {
        showToast('At least one Workspace tab must stay visible.');
        return;
      }
      nextHidden.add(section);
    }
    setHiddenSections(nextHidden);
    saveHiddenSections(nextHidden);
    if (nextHidden.has(activeSection)) {
      const fallback = getFirstVisibleSection(nextHidden, 'readings');
      setActiveSection(fallback);
      if (fallback !== 'readings') {
        setIsEntryOpen(false);
        setEditingReading(null);
      }
    }
  };

  const handleShowAllSections = () => {
    const empty = new Set<AppSection>();
    setHiddenSections(empty);
    saveHiddenSections(empty);
    showToast('All Workspace Mode tabs restored');
  };

  const handleCheckAndroidUpdates = async (
    repoOverride?: AndroidGithubRepoConfig
  ) => {
    setAndroidUpdateStatus((prev) => ({
      ...prev,
      state: 'checking',
      message: 'Checking GitHub Releases for latest Android APK...',
    }));
    const result = await checkForAndroidUpdates(repoOverride);
    setAndroidUpdateStatus(result);
  };

  const handleSelectSection = (section: AppSection) => {
    setActiveSection(section);
    setSensorFocus(null);
    if (section !== 'readings') {
      setIsEntryOpen(false);
      setEditingReading(null);
    }
  };

  const handleSelectView = (view: AppView) => {
    setActiveSection('readings');
    setActiveView(view);
    setSensorFocus(null);
  };

  const handleSelectInstallationView = (view: InstallationSubView) => {
    setActiveSection('installation');
    setActiveInstallationView(view);
    setIsEntryOpen(false);
    setEditingReading(null);
    setSensorFocus(null);
  };

  const handleSelectVwpView = (view: InstallationSubView) => {
    setActiveSection('vwp');
    setActiveVwpView(view);
    setIsEntryOpen(false);
    setEditingReading(null);
    setSensorFocus(null);
  };

  const handleSelectInclinometerView = (view: InclinometerSubView) => {
    setActiveSection('inclinometers');
    setActiveInclinometerView(view);
    setIsEntryOpen(false);
    setEditingReading(null);
    setSensorFocus(null);
  };

  const handleSelectCrackMeterView = (view: CrackMeterSubView) => {
    setActiveSection('crack_meters');
    setActiveCrackMeterView(view);
    setIsEntryOpen(false);
    setEditingReading(null);
    setSensorFocus(null);
  };

  const handleSelectManualMonitoringView = (view: ManualMonitoringSubView) => {
    setActiveSection('manual_monitoring');
    setActiveManualMonitoringView(view);
    setIsEntryOpen(false);
    setEditingReading(null);
    setSensorFocus(null);
  };

  const handleOpenSensorFromRegister = (target: SensorNavigationTarget) => {
    const proj = database.projects.find((p) => p.id === target.projectId);
    if (!proj) return;
    setDatabase((prev) => ({
      ...prev,
      activeProjectId: proj.id,
      activeBoreholeId:
        target.boreholeId ??
        (prev.activeProjectId === proj.id
          ? prev.activeBoreholeId
          : proj.boreholes[0]?.id ?? null),
    }));
    setActiveSection(target.section);
    if (target.vwpSubView) setActiveVwpView(target.vwpSubView);
    if (target.installationSubView)
      setActiveInstallationView(target.installationSubView);
    if (target.inclinometerSubView)
      setActiveInclinometerView(target.inclinometerSubView);
    if (target.readingsView) setActiveView(target.readingsView);
    setIsEntryOpen(false);
    setEditingReading(null);
    if (target.itemId) {
      setSensorFocus({ id: target.itemId, nonce: Date.now() });
    } else {
      setSensorFocus(null);
    }
  };

  // Project CRUD
  const handleSelectProject = (projectId: string) => {
    const proj = database.projects.find((p) => p.id === projectId);
    setDatabase((prev) => ({
      ...prev,
      activeProjectId: projectId,
      activeBoreholeId: proj?.boreholes[0]?.id ?? null,
    }));
    setIsEntryOpen(false);
    setEditingReading(null);
    setSensorFocus(null);
  };

  const handleCreateProject = (
    name: string,
    unit: ReadingUnit,
    client?: string
  ) => {
    const newProj: Project = {
      id: crypto.randomUUID(),
      name,
      client,
      unit,
      createdAt: new Date().toISOString(),
      boreholes: [],
    };
    setDatabase((prev) => ({
      ...prev,
      projects: [...prev.projects, newProj],
      activeProjectId: newProj.id,
      activeBoreholeId: null,
    }));
    setIsEntryOpen(false);
    setEditingReading(null);
    showToast(`Created project "${name}"`);
  };

  const handleRenameProject = (
    projectId: string,
    name: string,
    unit: ReadingUnit
  ) => {
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, name, unit } : p
      ),
    }));
    showToast(`Updated project "${name}"`);
  };

  const handleDeleteProject = (projectId: string) => {
    setDatabase((prev) => {
      const remaining = prev.projects.filter((p) => p.id !== projectId);
      const nextProj = remaining[0] ?? null;
      return {
        ...prev,
        projects: remaining,
        activeProjectId: nextProj?.id ?? null,
        activeBoreholeId: nextProj?.boreholes[0]?.id ?? null,
      };
    });
    setIsEntryOpen(false);
    setEditingReading(null);
    showToast('Project deleted');
  };

  // Borehole CRUD
  const handleSelectBorehole = (boreholeId: string) => {
    const clickedBh =
      activeProject?.boreholes.find((b) => b.id === boreholeId) ?? null;

    setDatabase((prev) => ({
      ...prev,
      activeBoreholeId: boreholeId,
    }));
    setIsEntryOpen(false);
    setEditingReading(null);
    setSensorFocus(null);

    if (!clickedBh) return;

    // Keep the current borehole workspace if it already displays this borehole type
    if (activeSection === 'vwp' && isVwpBorehole(clickedBh)) {
      return;
    }
    if (activeSection === 'installation' && isInstallationBorehole(clickedBh)) {
      return;
    }
    if (activeSection === 'ipx' && !isVwpBorehole(clickedBh)) {
      return;
    }
    if (activeSection === 'readings' && isReadingsBorehole(clickedBh)) {
      if (activeView === 'import') {
        setActiveView('readings');
      }
      return;
    }

    // Clicked a borehole while on a non-borehole section (e.g. Tell Tale, Inclinometers,
    // Strain Gauges, Backup) or clicked a different borehole type -> open its workspace.
    if (isVwpBorehole(clickedBh)) {
      setActiveSection('vwp');
      return;
    }

    const lastBhSec = lastBoreholeSectionRef.current;
    if (
      lastBhSec === 'installation' &&
      isInstallationBorehole(clickedBh) &&
      !hiddenSections.has('installation')
    ) {
      setActiveSection('installation');
    } else if (lastBhSec === 'ipx' && !hiddenSections.has('ipx')) {
      setActiveSection('ipx');
    } else if (
      clickedBh.ipxInstallation &&
      !clickedBh.installation &&
      clickedBh.readings.length === 0 &&
      !hiddenSections.has('ipx')
    ) {
      setActiveSection('ipx');
    } else if (
      clickedBh.installation &&
      clickedBh.readings.length === 0 &&
      !hiddenSections.has('installation')
    ) {
      setActiveSection('installation');
    } else if (!hiddenSections.has('readings')) {
      setActiveSection('readings');
      if (activeView === 'import') {
        setActiveView('readings');
      }
    } else if (
      isInstallationBorehole(clickedBh) &&
      !hiddenSections.has('installation')
    ) {
      setActiveSection('installation');
    } else if (!hiddenSections.has('ipx')) {
      setActiveSection('ipx');
    } else {
      setActiveSection('readings');
      setActiveView('readings');
    }
  };

  const buildLinkedInstallation = (
    existingBh: Borehole | null,
    installationDate: string
  ): MagExInstallationData => {
    if (existingBh?.installation) {
      return {
        ...existingBh.installation,
        installationDate,
      };
    }

    const nonBaseline = existingBh
      ? sortReadingsChronologically(
          existingBh.readings.filter((r) => !isInstallationBaselineReading(r))
        )
      : [];

    if (nonBaseline.length > 0 && existingBh) {
      const earliest = nonBaseline[0];
      const datumVal = earliest.datum ?? null;
      const casingBottomVal =
        existingBh.importedCasingBottomDepth ??
        (earliest.casingDepth !== null &&
        (datumVal === null || earliest.casingDepth >= datumVal)
          ? earliest.casingDepth
          : datumVal !== null
          ? roundPrecision(datumVal + 0.5, 3)
          : 24.5);
      const bhDepthVal = roundPrecision(casingBottomVal + 0.5, 3);
      const srcMagnets =
        earliest.magnets.length > 0
          ? earliest.magnets
          : [{ id: crypto.randomUUID(), label: 'M01', value: null }];
      const magnets = srcMagnets.map((m, idx) => {
        const d = m.value;
        const distBase = d !== null ? roundPrecision(casingBottomVal - d, 3) : null;
        const prevD = idx === 0 ? datumVal : srcMagnets[idx - 1].value;
        const spacingPrev =
          d !== null && prevD !== null ? roundPrecision(prevD - d, 3) : null;
        return {
          id: crypto.randomUUID(),
          label: m.label || formatMagnetCode(idx),
          depthBgl: d,
          distanceFromBase: distBase,
          spacingFromPrev: spacingPrev,
        };
      });

      return {
        installationDate,
        boreholeDepth: bhDepthVal,
        groundLevelMaod: null,
        tocAboveGl: 0,
        casingBottomDepth: casingBottomVal,
        sectionLength: 3.0,
        planningMode: 'depths',
        datumSpacingFromBase:
          datumVal !== null ? roundPrecision(casingBottomVal - datumVal, 3) : 1.5,
        coordinateMode: 'en',
        easting: '',
        northing: '',
        latitude: '',
        longitude: '',
        coordinates: '',
        what3words: '',
        datumDepthBgl: datumVal,
        magnets,
        strata: [],
        photos: [],
        notes: '',
      };
    }

    return {
      installationDate,
      boreholeDepth: 25,
      groundLevelMaod: 50,
      tocAboveGl: 0.5,
      casingBottomDepth: 24.5,
      sectionLength: 3.0,
      planningMode: 'depths',
      datumSpacingFromBase: 1.5,
      coordinateMode: 'en',
      easting: '',
      northing: '',
      latitude: '',
      longitude: '',
      coordinates: '',
      what3words: '',
      datumDepthBgl: 23.0,
      magnets: [
        {
          id: crypto.randomUUID(),
          label: 'M01',
          depthBgl: 17.0,
          distanceFromBase: 7.5,
          spacingFromPrev: 6.0,
        },
        {
          id: crypto.randomUUID(),
          label: 'M02',
          depthBgl: 11.0,
          distanceFromBase: 13.5,
          spacingFromPrev: 6.0,
        },
        {
          id: crypto.randomUUID(),
          label: 'M03',
          depthBgl: 5.0,
          distanceFromBase: 19.5,
          spacingFromPrev: 6.0,
        },
      ],
      strata: [
        {
          id: crypto.randomUUID(),
          fromDepth: 0,
          toDepth: 3.5,
          description: 'Made Ground',
          color: '#D6C7B2',
        },
        {
          id: crypto.randomUUID(),
          fromDepth: 3.5,
          toDepth: 14.0,
          description: 'Firm to Stiff Clay',
          color: '#B5A68E',
        },
        {
          id: crypto.randomUUID(),
          fromDepth: 14.0,
          toDepth: 25.0,
          description: 'Weathered Mudstone',
          color: '#94A3B8',
        },
      ],
      photos: [],
      notes: '',
    };
  };

  const buildDefaultVwpInstallation = (
    installationDate: string
  ): VwpInstallationData => ({
    installationDate,
    boreholeDepth: 20,
    groundLevelMaod: 50,
    tocAboveGl: 0.25,
    casingBottomDepth: null,
    coordinateMode: 'en',
    easting: '',
    northing: '',
    latitude: '',
    longitude: '',
    what3words: '',
    sensors: [createEmptyVwpSensor(0)],
    strata: [],
    photos: [],
    groutMix: {
      ...createDefaultGroutMixConfig(),
      casingOuterDiameterMm: 25,
    },
    siteDiary: [],
    notes: '',
    updatedAt: new Date().toISOString(),
  });

  const handleCreateBorehole = (
    name: string,
    location?: string,
    installationDate?: string,
    contextOverride?: 'installation' | 'vwp'
  ): { ok: boolean; error?: string } => {
    if (!activeProject) {
      return { ok: false, error: 'Select or create a project first.' };
    }
    const trimmedName = name.trim();
    if (!trimmedName) {
      return { ok: false, error: 'Please enter a borehole name.' };
    }

    const isVwpCtx =
      contextOverride === 'vwp' ||
      (contextOverride !== 'installation' && activeSection === 'vwp');
    const isInstallCtx =
      !isVwpCtx &&
      (contextOverride === 'installation' ||
        activeSection === 'installation' ||
        installationDate !== undefined);

    const existingBh = activeProject.boreholes.find(
      (b) => b.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );

    if (existingBh) {
      if (isVwpCtx) {
        if (!isVwpBorehole(existingBh)) {
          return {
            ok: false,
            error: `"${existingBh.name}" is a MagEx borehole. Use a separate borehole name for VWP Installation.`,
          };
        }

        const chosenDate =
          installationDate?.trim() ||
          existingBh.vwpInstallation?.installationDate ||
          toLocalDateTimeInputValue();
        const nextVwp =
          existingBh.vwpInstallation ?? buildDefaultVwpInstallation(chosenDate);

        setDatabase((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === activeProject.id
              ? {
                  ...p,
                  boreholes: p.boreholes.map((b) =>
                    b.id === existingBh.id
                      ? {
                          ...b,
                          location: location?.trim() || b.location,
                          vwpInstallation: nextVwp,
                        }
                      : b
                  ),
                }
              : p
          ),
          activeBoreholeId: existingBh.id,
        }));
        setIsEntryOpen(false);
        setEditingReading(null);
        showToast(`Linked "${existingBh.name}" to VWP Installation`);
        return { ok: true };
      }

      if (isVwpBorehole(existingBh)) {
        return {
          ok: false,
          error: `"${existingBh.name}" is a VWP borehole. Manual readings and MagEx installation are only available for MagEx boreholes.`,
        };
      }

      if (isInstallCtx) {
        const chosenDate =
          installationDate?.trim() ||
          existingBh.installation?.installationDate ||
          toLocalDateTimeInputValue();
        const check = validateInstallationDateAgainstReadings(
          chosenDate,
          existingBh.readings
        );
        if (!check.valid) {
          return {
            ok: false,
            error:
              check.error ||
              'Installation date cannot be on or after existing readings.',
          };
        }

        const nextInst = buildLinkedInstallation(existingBh, chosenDate);
        const syncedReadings = syncInstallationBaselineReadings(
          existingBh.id,
          existingBh.readings,
          nextInst
        );

        setDatabase((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === activeProject.id
              ? {
                  ...p,
                  boreholes: p.boreholes.map((b) =>
                    b.id === existingBh.id
                      ? {
                          ...b,
                          location: location?.trim() || b.location,
                          isExcelImported: false,
                          installation: {
                            ...nextInst,
                            updatedAt: new Date().toISOString(),
                          },
                          readings: syncedReadings,
                        }
                      : b
                  ),
                }
              : p
          ),
          activeBoreholeId: existingBh.id,
        }));
        setIsEntryOpen(false);
        setEditingReading(null);
        showToast(
          check.shouldActAsBaseline
            ? `Linked "${existingBh.name}" to MagEx Installation & set as Baseline (#1)`
            : `Linked "${existingBh.name}" to MagEx Installation`
        );
        return { ok: true };
      }

      setDatabase((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === activeProject.id
            ? {
                ...p,
                boreholes: p.boreholes.map((b) =>
                  b.id === existingBh.id
                    ? { ...b, location: location?.trim() || b.location }
                    : b
                ),
              }
            : p
        ),
        activeBoreholeId: existingBh.id,
      }));
      setIsEntryOpen(false);
      setEditingReading(null);
      showToast(`Switched to existing borehole "${existingBh.name}"`);
      return { ok: true };
    }

    const chosenDate = installationDate?.trim() || toLocalDateTimeInputValue();
    const newBh: Borehole = {
      id: crypto.randomUUID(),
      name: trimmedName,
      location: location?.trim() || undefined,
      createdAt: new Date().toISOString(),
      readings: [],
      ...(isVwpCtx
        ? { vwpInstallation: buildDefaultVwpInstallation(chosenDate) }
        : isInstallCtx
        ? {
            installation: {
              ...buildLinkedInstallation(null, chosenDate),
              updatedAt: new Date().toISOString(),
            },
          }
        : {}),
    };
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === activeProject.id
          ? { ...p, boreholes: [...p.boreholes, newBh] }
          : p
      ),
      activeBoreholeId: newBh.id,
    }));
    setIsEntryOpen(false);
    setEditingReading(null);
    setSensorFocus(null);
    if (
      activeSection !== 'vwp' &&
      activeSection !== 'installation' &&
      activeSection !== 'readings' &&
      activeSection !== 'ipx'
    ) {
      setActiveSection(isVwpCtx ? 'vwp' : isInstallCtx ? 'installation' : 'readings');
      if (!isVwpCtx && !isInstallCtx) {
        setActiveView('readings');
      }
    } else if (activeSection === 'readings' && activeView === 'import') {
      setActiveView('readings');
    }
    showToast(`Added borehole "${trimmedName}"`);
    return { ok: true };
  };

  const handleRenameBorehole = (
    boreholeId: string,
    name: string,
    location?: string
  ) => {
    if (!activeProject) return;
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === activeProject.id
          ? {
              ...p,
              boreholes: p.boreholes.map((b) =>
                b.id === boreholeId ? { ...b, name, location } : b
              ),
            }
          : p
      ),
    }));
    showToast(`Updated borehole "${name}"`);
  };

  const handleDeleteBorehole = (boreholeId: string) => {
    if (!activeProject) return;
    setDatabase((prev) => {
      const updatedProjects = prev.projects.map((p) => {
        if (p.id !== activeProject.id) return p;
        const remainingBh = p.boreholes.filter((b) => b.id !== boreholeId);
        return { ...p, boreholes: remainingBh };
      });
      const updatedActiveProj = updatedProjects.find(
        (p) => p.id === activeProject.id
      );
      return {
        ...prev,
        projects: updatedProjects,
        activeBoreholeId:
          prev.activeBoreholeId === boreholeId
            ? updatedActiveProj?.boreholes[0]?.id ?? null
            : prev.activeBoreholeId,
      };
    });
    setIsEntryOpen(false);
    setEditingReading(null);
    showToast('Borehole deleted');
  };

  // MagEx Installation save handler
  const handleSaveInstallation = (
    boreholeId: string,
    data: MagExInstallationData,
    updatedBoreholeName?: string
  ) => {
    if (!activeProject) return;
    const targetBh = activeProject.boreholes.find((b) => b.id === boreholeId);
    if (targetBh) {
      const check = validateInstallationDateAgainstReadings(
        data.installationDate,
        targetBh.readings
      );
      if (!check.valid) {
        showToast(
          check.error || 'Installation date cannot be on or after existing readings.'
        );
        return;
      }
    }

    const trimmedName = updatedBoreholeName?.trim();
    const stampedInst: MagExInstallationData = {
      ...data,
      updatedAt: new Date().toISOString(),
    };
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== activeProject.id) return p;
        return {
          ...p,
          boreholes: p.boreholes.map((b) =>
            b.id === boreholeId
              ? {
                  ...b,
                  name: trimmedName || b.name,
                  isExcelImported: false,
                  installation: stampedInst,
                  readings: syncInstallationBaselineReadings(
                    b.id,
                    b.readings,
                    stampedInst
                  ),
                }
              : b
          ),
        };
      }),
    }));
    showToast('MagEx installation saved');
  };

  // Shift Reports save handler
  const handleSaveShiftReports = (projectId: string, reports: ShiftReport[]) => {
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, shiftReports: reports } : p
      ),
    }));
  };

  // Crack Meters save handler
  const handleUpdateProjectCrackMeters = (
    projectId: string,
    crackMeters: TellTaleCrackMeter[]
  ) => {
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, tellTaleCrackMeters: crackMeters } : p
      ),
    }));
  };

  // Manual Monitoring -> Levelling save handler
  const handleSaveLevellingData = (
    projectId: string,
    levellingData: LevellingProjectData
  ) => {
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, levellingData } : p
      ),
    }));
  };

  // Move Levelling dataset between projects
  const handleMoveLevellingData = (
    fromProjectId: string,
    toProjectId: string,
    mode: 'replace' | 'merge'
  ) => {
    if (fromProjectId === toProjectId) return;
    const targetProj = database.projects.find((p) => p.id === toProjectId);
    if (!targetProj) return;

    setDatabase((prev) => {
      const srcProj = prev.projects.find((p) => p.id === fromProjectId);
      const dstProj = prev.projects.find((p) => p.id === toProjectId);
      if (!srcProj || !dstProj) return prev;

      const srcData = srcProj.levellingData ?? createDefaultLevellingData();
      const dstData = dstProj.levellingData ?? createDefaultLevellingData();

      let nextTargetData: LevellingProjectData;
      if (mode === 'replace') {
        nextTargetData = {
          ...srcData,
        };
      } else {
        const existingPtKeys = new Set(
          dstData.points.map((pt) => pt.pointId.trim().toLowerCase())
        );
        const pointIdRemap = new Map<string, string>();
        const mergedPoints = [...dstData.points];

        for (const pt of srcData.points) {
          const normKey = pt.pointId.trim().toLowerCase();
          if (existingPtKeys.has(normKey)) {
            const match = dstData.points.find(
              (d) => d.pointId.trim().toLowerCase() === normKey
            );
            if (match) {
              pointIdRemap.set(pt.id, match.id);
              continue;
            }
          }
          pointIdRemap.set(pt.id, pt.id);
          mergedPoints.push(pt);
        }

        const existingSurveyIds = new Set(dstData.surveys.map((s) => s.id));
        const mergedSurveys = [
          ...dstData.surveys,
          ...srcData.surveys.map((s) => {
            const remappedLevels: Record<string, number | null> = {};
            for (const [oldPid, lvl] of Object.entries(s.levelsByPointId)) {
              const targetPid = pointIdRemap.get(oldPid) ?? oldPid;
              remappedLevels[targetPid] = lvl;
            }
            return {
              ...s,
              id: existingSurveyIds.has(s.id) ? crypto.randomUUID() : s.id,
              levelsByPointId: remappedLevels,
            };
          }),
        ];

        const mergedLines = [
          ...(dstData.referenceLines ?? []),
          ...(srcData.referenceLines ?? []),
        ];

        const srcMaps =
          srcData.backgroundMaps && srcData.backgroundMaps.length > 0
            ? srcData.backgroundMaps
            : srcData.backgroundMap
            ? [srcData.backgroundMap]
            : [];
        const dstMaps =
          dstData.backgroundMaps && dstData.backgroundMaps.length > 0
            ? dstData.backgroundMaps
            : dstData.backgroundMap
            ? [dstData.backgroundMap]
            : [];
        const existingMapIds = new Set(dstMaps.map((m) => m.id).filter(Boolean));
        const mergedMaps = [
          ...dstMaps,
          ...srcMaps.map((m) =>
            m.id && existingMapIds.has(m.id)
              ? { ...m, id: `bg-${crypto.randomUUID()}` }
              : m
          ),
        ];

        nextTargetData = {
          ...dstData,
          points: mergedPoints,
          surveys: mergedSurveys,
          referenceLines: mergedLines,
          baselineSurveyId: dstData.baselineSurveyId ?? srcData.baselineSurveyId,
          backgroundMaps: mergedMaps,
          activeBackgroundMapId:
            dstData.activeBackgroundMapId !== undefined
              ? dstData.activeBackgroundMapId
              : srcData.activeBackgroundMapId ?? mergedMaps[0]?.id ?? null,
          backgroundMap: dstData.backgroundMap ?? srcData.backgroundMap,
        };
      }

      const updatedProjects = prev.projects.map((p) => {
        if (p.id === fromProjectId) {
          return {
            ...p,
            levellingData: createDefaultLevellingData(),
          };
        }
        if (p.id === toProjectId) {
          return {
            ...p,
            levellingData: nextTargetData,
          };
        }
        return p;
      });

      return {
        ...prev,
        projects: updatedProjects,
        activeProjectId: toProjectId,
        activeBoreholeId: dstProj.boreholes[0]?.id ?? null,
      };
    });

    showToast(
      mode === 'merge'
        ? `Merged levelling data into "${targetProj.name}"`
        : `Moved levelling data to "${targetProj.name}"`
    );
  };

  // Manual Monitoring -> 3D Surveys save handler
  const handleSaveSurvey3dData = (
    projectId: string,
    survey3dData: ProjectSurvey3dData
  ) => {
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, survey3dData } : p
      ),
    }));
  };

  // Move 3D Surveys dataset between projects
  const handleMoveSurvey3dData = (
    fromProjectId: string,
    toProjectId: string,
    mode: 'replace' | 'merge'
  ) => {
    if (fromProjectId === toProjectId) return;
    const targetProj = database.projects.find((p) => p.id === toProjectId);
    if (!targetProj) return;

    setDatabase((prev) => {
      const srcProj = prev.projects.find((p) => p.id === fromProjectId);
      const dstProj = prev.projects.find((p) => p.id === toProjectId);
      if (!srcProj || !dstProj) return prev;

      const srcData = srcProj.survey3dData ?? createDefaultSurvey3dData();
      const dstData = dstProj.survey3dData ?? createDefaultSurvey3dData();

      let nextTargetData: ProjectSurvey3dData;
      if (mode === 'replace') {
        nextTargetData = { ...srcData };
      } else {
        const setupIdRemap = new Map<string, string>();
        const mergedSetups = [...dstData.setups];
        for (const st of srcData.setups) {
          const match = dstData.setups.find(
            (d) => d.name.trim().toLowerCase() === st.name.trim().toLowerCase()
          );
          if (match) {
            setupIdRemap.set(st.id, match.id);
          } else {
            const existingIds = new Set(mergedSetups.map((d) => d.id));
            const nextId = existingIds.has(st.id)
              ? `stn-${crypto.randomUUID()}`
              : st.id;
            setupIdRemap.set(st.id, nextId);
            mergedSetups.push({ ...st, id: nextId });
          }
        }

        const existingPtKeys = new Set(
          dstData.points.map((pt) => pt.pointId.trim().toLowerCase())
        );
        const mergedPoints = [...dstData.points];
        for (const pt of srcData.points) {
          const remappedSetups = (pt.assignedSetupIds ?? []).map(
            (id) => setupIdRemap.get(id) ?? id
          );
          const normKey = pt.pointId.trim().toLowerCase();
          if (existingPtKeys.has(normKey)) {
            const match = mergedPoints.find(
              (d) => d.pointId.trim().toLowerCase() === normKey
            );
            if (match && remappedSetups.length > 0) {
              const combined = new Set([
                ...(match.assignedSetupIds ?? []),
                ...remappedSetups,
              ]);
              match.assignedSetupIds = Array.from(combined);
            }
            continue;
          }
          mergedPoints.push({
            ...pt,
            assignedSetupIds: remappedSetups,
          });
          existingPtKeys.add(normKey);
        }

        const existingSurveyIds = new Set(dstData.surveys.map((s) => s.id));
        const mergedSurveys = [
          ...dstData.surveys,
          ...srcData.surveys.map((s) => ({
            ...s,
            id: existingSurveyIds.has(s.id) ? crypto.randomUUID() : s.id,
            setupId: s.setupId ? setupIdRemap.get(s.setupId) ?? s.setupId : undefined,
          })),
        ];

        const existingSketchIds = new Set(dstData.sketches.map((sk) => sk.id));
        const mergedSketches = [
          ...dstData.sketches,
          ...srcData.sketches.map((sk) => ({
            ...sk,
            id: existingSketchIds.has(sk.id)
              ? `s3d-sk-${crypto.randomUUID()}`
              : sk.id,
          })),
        ];

        const dstLines = dstData.structureLines ?? [];
        const existingLineIds = new Set(dstLines.map((l) => l.id));
        const mergedStructureLines = [
          ...dstLines,
          ...(srcData.structureLines ?? []).map((l) => ({
            ...l,
            id: existingLineIds.has(l.id) ? `s3d-wall-${crypto.randomUUID()}` : l.id,
          })),
        ];

        nextTargetData = {
          ...dstData,
          setups: mergedSetups,
          points: mergedPoints,
          surveys: mergedSurveys,
          sketches: mergedSketches,
          structureLines: mergedStructureLines,
          activeSketchId:
            dstData.activeSketchId ??
            srcData.activeSketchId ??
            mergedSketches[0]?.id ??
            null,
          baselineSurveyId: dstData.baselineSurveyId ?? srcData.baselineSurveyId,
        };
      }

      const updatedProjects = prev.projects.map((p) => {
        if (p.id === fromProjectId) {
          return { ...p, survey3dData: createDefaultSurvey3dData() };
        }
        if (p.id === toProjectId) {
          return { ...p, survey3dData: nextTargetData };
        }
        return p;
      });

      return {
        ...prev,
        projects: updatedProjects,
        activeProjectId: toProjectId,
        activeBoreholeId: dstProj.boreholes[0]?.id ?? null,
      };
    });

    showToast(
      mode === 'merge'
        ? `Merged 3D Surveys data into "${targetProj.name}"`
        : `Moved 3D Surveys data to "${targetProj.name}"`
    );
  };

  // Manual Monitoring -> Tunnel Monitoring save & move handlers
  const handleSaveTunnelData = (
    projectId: string,
    tunnelData: TunnelMonitoringProjectData
  ) => {
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, tunnelData } : p
      ),
    }));
  };

  const handleMoveTunnelData = (
    fromProjectId: string,
    toProjectId: string,
    mode: 'replace' | 'merge'
  ) => {
    if (fromProjectId === toProjectId) return;
    const targetProj = database.projects.find((p) => p.id === toProjectId);
    if (!targetProj) return;

    setDatabase((prev) => {
      const srcProj = prev.projects.find((p) => p.id === fromProjectId);
      const dstProj = prev.projects.find((p) => p.id === toProjectId);
      if (!srcProj || !dstProj) return prev;

      const srcData = srcProj.tunnelData ?? createDefaultTunnelData();
      const dstData = dstProj.tunnelData ?? createDefaultTunnelData();

      let nextTargetData: TunnelMonitoringProjectData;
      if (mode === 'replace') {
        nextTargetData = { ...srcData };
      } else {
        const existingTunnelIds = new Set(dstData.tunnels.map((t) => t.id));
        const existingSectionIds = new Set(dstData.sections.map((s) => s.id));
        const existingInstIds = new Set(dstData.instruments.map((i) => i.id));
        const existingEpochIds = new Set(dstData.epochs.map((e) => e.id));
        nextTargetData = {
          ...dstData,
          tunnels: [
            ...dstData.tunnels,
            ...srcData.tunnels.filter((t) => !existingTunnelIds.has(t.id)),
          ],
          sections: [
            ...dstData.sections,
            ...srcData.sections.filter((s) => !existingSectionIds.has(s.id)),
          ],
          instruments: [
            ...dstData.instruments,
            ...srcData.instruments.filter((i) => !existingInstIds.has(i.id)),
          ],
          epochs: [
            ...dstData.epochs,
            ...srcData.epochs.filter((e) => !existingEpochIds.has(e.id)),
          ],
        };
      }

      const updatedProjects = prev.projects.map((p) => {
        if (p.id === fromProjectId) {
          return { ...p, tunnelData: createDefaultTunnelData() };
        }
        if (p.id === toProjectId) {
          return { ...p, tunnelData: nextTargetData };
        }
        return p;
      });

      return {
        ...prev,
        projects: updatedProjects,
        activeProjectId: toProjectId,
        activeBoreholeId: dstProj.boreholes[0]?.id ?? null,
      };
    });

    showToast(
      mode === 'merge'
        ? `Merged tunnel data into "${targetProj.name}"`
        : `Moved tunnel data to "${targetProj.name}"`
    );
  };

  // DCP-to-CBR save handler
  const handleSaveDcpTests = (projectId: string, dcpTests: DcpTestRecord[]) => {
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, dcpTests } : p
      ),
    }));
  };

  // Inclinometers save handler
  const handleSaveInclinometers = (
    projectId: string,
    inclinometers: InclinometerBorehole[]
  ) => {
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, inclinometers } : p
      ),
    }));
  };

  // Strain Gauges save handler
  const handleSaveStrainGauges = (
    projectId: string,
    strainGauges: StrainGaugeRecord[]
  ) => {
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, strainGauges } : p
      ),
    }));
  };

  // Move Shift Report between projects
  const handleMoveShiftReport = (
    report: ShiftReport,
    fromProjectId: string,
    toProjectId: string
  ) => {
    if (fromProjectId === toProjectId) return;
    const stamped: ShiftReport = {
      ...report,
      updatedAt: new Date().toISOString(),
    };
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id === fromProjectId) {
          return {
            ...p,
            shiftReports: (p.shiftReports ?? []).filter((r) => r.id !== stamped.id),
          };
        }
        if (p.id === toProjectId) {
          const existing = p.shiftReports ?? [];
          const hasSame = existing.some((r) => r.id === stamped.id);
          return {
            ...p,
            shiftReports: hasSame
              ? existing.map((r) => (r.id === stamped.id ? stamped : r))
              : [stamped, ...existing],
          };
        }
        return p;
      }),
    }));
  };

  // VWP Installation save handler
  const handleSaveVwpInstallation = (
    boreholeId: string,
    data: VwpInstallationData,
    updatedBoreholeName?: string
  ) => {
    if (!activeProject) return;
    const trimmedName = updatedBoreholeName?.trim();
    const stampedVwp: VwpInstallationData = {
      ...data,
      updatedAt: new Date().toISOString(),
    };
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== activeProject.id) return p;
        return {
          ...p,
          boreholes: p.boreholes.map((b) =>
            b.id === boreholeId
              ? {
                  ...b,
                  name: trimmedName || b.name,
                  vwpInstallation: stampedVwp,
                }
              : b
          ),
        };
      }),
    }));
    showToast('VWP installation saved');
  };

  const handleLoadStarterVwpRecords = () => {
    if (!activeProject) return;
    const samples = createStarterVwpBoreholes();
    let addedCount = 0;
    let firstAddedId: string | null = null;

    setDatabase((prev) => {
      const nextProjects = prev.projects.map((p) => {
        if (p.id !== activeProject.id) return p;
        const existingNames = new Set(
          p.boreholes.map((b) => b.name.trim().toLowerCase())
        );
        const toAdd: Borehole[] = [];
        for (const s of samples) {
          if (!existingNames.has(s.name.trim().toLowerCase())) {
            const cloned: Borehole = {
              ...structuredClone(s),
              id: crypto.randomUUID(),
            };
            if (!firstAddedId) firstAddedId = cloned.id;
            toAdd.push(cloned);
          }
        }
        addedCount = toAdd.length;
        return {
          ...p,
          boreholes: [...p.boreholes, ...toAdd],
        };
      });

      return {
        ...prev,
        projects: nextProjects,
        activeBoreholeId: firstAddedId ?? prev.activeBoreholeId,
      };
    });

    if (addedCount > 0) {
      showToast(`Loaded ${addedCount} sample VWP installation record(s)`);
    } else {
      showToast('Sample VWP boreholes already exist in this project');
    }
  };

  // IPX Installation save handler
  const handleSaveIpx = (boreholeId: string, data: IpxInstallationData) => {
    if (!activeProject) return;
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== activeProject.id) return p;
        return {
          ...p,
          boreholes: p.boreholes.map((b) =>
            b.id === boreholeId
              ? {
                  ...b,
                  ipxInstallation: {
                    ...data,
                    updatedAt: new Date().toISOString(),
                  },
                }
              : b
          ),
        };
      }),
    }));
    showToast('IPX installation saved');
  };

  // Reading CRUD (MagEx boreholes only — VWP boreholes do not use manual readings)
  const openNewReading = (mode: 'manual' | 'voice' = 'manual') => {
    if (!readingsBorehole) {
      showToast('Manual readings are only available for MagEx boreholes.');
      return;
    }
    setEditingReading(null);
    setEntryInitialMode(mode);
    setIsEntryOpen(true);
    setActiveSection('readings');
    setActiveView('readings');
  };

  const handleEditReading = (reading: ReadingSession) => {
    if (!readingsBorehole) {
      showToast('Manual readings are only available for MagEx boreholes.');
      return;
    }
    setEditingReading(reading);
    setEntryInitialMode('manual');
    setIsEntryOpen(true);
    setActiveSection('readings');
    setActiveView('readings');
  };

  const handleSaveReading = (reading: ReadingSession, isEdit: boolean) => {
    if (!activeProject || !readingsBorehole) return;

    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== activeProject.id) return p;
        return {
          ...p,
          boreholes: p.boreholes.map((b) => {
            if (b.id !== readingsBorehole.id || isVwpBorehole(b)) return b;
            const updatedReadings = isEdit
              ? b.readings.map((r) => (r.id === reading.id ? reading : r))
              : [...b.readings, reading];
            return {
              ...b,
              readings: sortReadingsChronologically(updatedReadings),
            };
          }),
        };
      }),
    }));

    setIsEntryOpen(false);
    setEditingReading(null);
    showToast(isEdit ? 'Reading updated' : 'Reading saved');
  };

  const handleDeleteReading = (readingId: string) => {
    if (!activeProject || !readingsBorehole) return;
    setDatabase((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== activeProject.id) return p;
        return {
          ...p,
          boreholes: p.boreholes.map((b) => {
            if (b.id !== readingsBorehole.id || isVwpBorehole(b)) return b;
            return {
              ...b,
              readings: b.readings.filter((r) => r.id !== readingId),
            };
          }),
        };
      }),
    }));
    showToast('Reading removed');
  };

  // Excel import handler (single sheet)
  const handleImportExcelReadings = (params: {
    targetProjectId: string | 'new';
    newProjectName?: string;
    targetBoreholeId: string | 'new';
    newBoreholeName?: string;
    location?: string;
    unit?: ReadingUnit;
    casingBottomDepth?: number;
    readings: ReadingSession[];
  }) => {
    let destProjId = params.targetProjectId;
    let destBhId = params.targetBoreholeId;

    setDatabase((prev) => {
      let nextProjects = [...prev.projects];

      // If creating a new project by name, match case-insensitively if a project with that name already exists
      if (destProjId === 'new' && params.newProjectName?.trim()) {
        const match = nextProjects.find(
          (p) =>
            p.name.trim().toLowerCase() === params.newProjectName!.trim().toLowerCase()
        );
        if (match) {
          destProjId = match.id;
        }
      }

      if (destProjId === 'new') {
        const createdProjId = crypto.randomUUID();
        const createdBhId = crypto.randomUUID();
        const newProj: Project = {
          id: createdProjId,
          name: params.newProjectName?.trim() || 'Imported Project',
          unit: params.unit || 'm',
          createdAt: new Date().toISOString(),
          boreholes: [
            {
              id: createdBhId,
              name: params.newBoreholeName?.trim() || 'BH-Imported',
              location: params.location?.trim() || undefined,
              createdAt: new Date().toISOString(),
              isExcelImported: true,
              importedCasingBottomDepth: params.casingBottomDepth ?? null,
              readings: sortReadingsChronologically(params.readings),
            },
          ],
        };
        nextProjects.push(newProj);
        destProjId = createdProjId;
        destBhId = createdBhId;
      } else {
        if (destBhId === 'new') {
          const createdBhId = crypto.randomUUID();
          const newBh: Borehole = {
            id: createdBhId,
            name: params.newBoreholeName?.trim() || 'BH-Imported',
            location: params.location?.trim() || undefined,
            createdAt: new Date().toISOString(),
            isExcelImported: true,
            importedCasingBottomDepth: params.casingBottomDepth ?? null,
            readings: sortReadingsChronologically(params.readings),
          };
          nextProjects = nextProjects.map((p) =>
            p.id === destProjId
              ? { ...p, boreholes: [...p.boreholes, newBh] }
              : p
          );
          destBhId = createdBhId;
        } else {
          nextProjects = nextProjects.map((p) => {
            if (p.id !== destProjId) return p;
            return {
              ...p,
              boreholes: p.boreholes.map((b) =>
                b.id === destBhId
                  ? {
                      ...b,
                      importedCasingBottomDepth:
                        params.casingBottomDepth ?? b.importedCasingBottomDepth ?? null,
                      readings: sortReadingsChronologically([
                        ...b.readings,
                        ...params.readings,
                      ]),
                    }
                  : b
              ),
            };
          });
        }
      }

      return {
        ...prev,
        projects: nextProjects,
        activeProjectId: destProjId,
        activeBoreholeId: destBhId,
      };
    });

    setActiveSection('readings');
    setActiveView('readings');
    showToast(`Imported ${params.readings.length} readings from Excel`);
  };

  // Multi-tab Excel batch import handler: creates a new borehole per tab and matches/creates project by name
  const handleBatchImportExcel = (items: BatchExcelImportItem[]) => {
    if (items.length === 0) return;

    let totalReadings = 0;
    const touchedProjectNames = new Set<string>();

    setDatabase((prev) => {
      const nextProjects: Project[] = prev.projects.map((p) => ({
        ...p,
        boreholes: [...p.boreholes],
      }));

      let lastProjectId = prev.activeProjectId;
      let lastBoreholeId = prev.activeBoreholeId;

      for (const item of items) {
        let destProj: Project | undefined;
        const cleanProjName = item.projectName?.trim();

        if (cleanProjName) {
          destProj = nextProjects.find(
            (p) => p.name.trim().toLowerCase() === cleanProjName.toLowerCase()
          );
          if (!destProj) {
            destProj = {
              id: crypto.randomUUID(),
              name: cleanProjName,
              unit: item.unit || 'm',
              createdAt: new Date().toISOString(),
              boreholes: [],
            };
            nextProjects.push(destProj);
          }
        } else if (item.fallbackProjectId && item.fallbackProjectId !== 'new') {
          destProj = nextProjects.find((p) => p.id === item.fallbackProjectId);
        }

        if (!destProj) {
          const fallbackName = 'Imported Extensometer Project';
          destProj = nextProjects.find(
            (p) => p.name.trim().toLowerCase() === fallbackName.toLowerCase()
          );
          if (!destProj) {
            destProj = {
              id: crypto.randomUUID(),
              name: fallbackName,
              unit: item.unit || 'm',
              createdAt: new Date().toISOString(),
              boreholes: [],
            };
            nextProjects.push(destProj);
          }
        }

        const newBh: Borehole = {
          id: crypto.randomUUID(),
          name: item.boreholeName.trim() || 'BH-Imported',
          location: item.location?.trim() || undefined,
          createdAt: new Date().toISOString(),
          isExcelImported: true,
          importedCasingBottomDepth: item.casingBottomDepth ?? null,
          readings: sortReadingsChronologically(item.readings),
        };

        destProj.boreholes.push(newBh);
        lastProjectId = destProj.id;
        lastBoreholeId = newBh.id;
        totalReadings += item.readings.length;
        touchedProjectNames.add(destProj.name);
      }

      return {
        ...prev,
        projects: nextProjects,
        activeProjectId: lastProjectId,
        activeBoreholeId: lastBoreholeId,
      };
    });

    setActiveSection('readings');
    setActiveView('readings');
    const projSummary =
      touchedProjectNames.size === 1
        ? `"${Array.from(touchedProjectNames)[0]}"`
        : `${touchedProjectNames.size} projects`;
    showToast(
      `Imported ${items.length} borehole${items.length === 1 ? '' : 's'} (${totalReadings} readings) into ${projSummary}`
    );
  };

  // Cross-device backup import
  const handleImportDatabase = (
    incoming: AppDatabase,
    mode: 'merge' | 'replace'
  ) => {
    if (mode === 'replace') {
      setDatabase(incoming);
    } else {
      setDatabase((prev) => mergeDatabases(prev, incoming));
    }
    setActiveSection('readings');
    setActiveView('readings');
    showToast('Backup data imported');
  };

  const boreholeStats =
    activeProject && readingsBorehole
      ? getBoreholeStats(readingsBorehole, activeProject.unit)
      : null;

  const activeGuideTarget: { topicId: GuideTopicId; subTopicId?: string } =
    activeSection === 'sensor_register'
      ? { topicId: 'sensor_register' }
      : activeSection === 'materials'
      ? { topicId: 'materials' }
      : activeSection === 'vwp'
      ? { topicId: 'vwp', subTopicId: activeVwpView }
      : activeSection === 'installation'
      ? { topicId: 'installation', subTopicId: activeInstallationView }
      : activeSection === 'readings'
      ? { topicId: 'readings', subTopicId: activeView }
      : activeSection === 'ipx'
      ? { topicId: 'ipx' }
      : activeSection === 'inclinometers'
      ? { topicId: 'inclinometers', subTopicId: activeInclinometerView }
      : activeSection === 'strain_gauges'
      ? { topicId: 'strain_gauges' }
      : activeSection === 'crack_meters'
      ? { topicId: 'crack_meters' }
      : activeSection === 'manual_monitoring'
      ? activeManualMonitoringView === 'surveys_3d'
        ? { topicId: 'surveys_3d' }
        : activeManualMonitoringView === 'tunnel_monitoring'
        ? { topicId: 'tunnel_monitoring' }
        : { topicId: 'levelling' }
      : activeSection === 'dcp_cbr'
      ? { topicId: 'dcp_cbr' }
      : activeSection === 'shift_report'
      ? { topicId: 'shift_report' }
      : activeSection === 'project_reports'
      ? { topicId: 'project_reports' }
      : activeSection === 'reports'
      ? { topicId: 'reports' }
      : activeSection === 'backup'
      ? { topicId: 'backup' }
      : { topicId: 'changelog' };

  return (
    <FirebaseProvider projects={database.projects}>
    <GuideProvider value={{ openGuide }}>
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Header
        activeSection={activeSection}
        activeView={activeView}
        activeManualMonitoringView={activeManualMonitoringView}
        activeInclinometerView={activeInclinometerView}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen((v) => !v)}
        hiddenSections={hiddenSections}
        onSelectSection={handleSelectSection}
        onSelectView={handleSelectView}
        onStartNewReading={() => openNewReading('manual')}
        hasActiveBorehole={Boolean(readingsBorehole)}
        desktopUpdateStatus={desktopUpdateStatus}
        onOpenDesktopUpdates={() => setDesktopUpdateModalOpen(true)}
        androidUpdateStatus={androidUpdateStatus}
        onOpenAndroidUpdates={() => setAndroidUpdateModalOpen(true)}
      />

      <div className="mx-auto w-full max-w-[1440px] flex-1 flex flex-col lg:flex-row">
        <Sidebar
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
          activeSection={activeSection}
          activeInstallationView={activeInstallationView}
          activeVwpView={activeVwpView}
          activeInclinometerView={activeInclinometerView}
          activeCrackMeterView={activeCrackMeterView}
          activeManualMonitoringView={activeManualMonitoringView}
          activeView={activeView}
          onSelectSection={handleSelectSection}
          onSelectInstallationView={handleSelectInstallationView}
          onSelectVwpView={handleSelectVwpView}
          onSelectInclinometerView={handleSelectInclinometerView}
          onSelectCrackMeterView={handleSelectCrackMeterView}
          onSelectManualMonitoringView={handleSelectManualMonitoringView}
          onSelectView={handleSelectView}
          projects={database.projects}
          activeProjectId={activeProject?.id ?? null}
          activeBoreholeId={headerContextBorehole?.id ?? null}
          onSelectProject={handleSelectProject}
          onSelectBorehole={handleSelectBorehole}
          onCreateProject={handleCreateProject}
          onRenameProject={handleRenameProject}
          onDeleteProject={handleDeleteProject}
          onCreateBorehole={handleCreateBorehole}
          onRenameBorehole={handleRenameBorehole}
          onDeleteBorehole={handleDeleteBorehole}
          onLoadStarterVwpRecords={handleLoadStarterVwpRecords}
          hiddenSections={hiddenSections}
          onOpenTabSettings={() => setTabSettingsOpen(true)}
          onOpenUserGuide={() =>
            openGuide(activeGuideTarget.topicId, activeGuideTarget.subTopicId)
          }
          onNotify={showToast}
        />

        <main
          onTouchStart={(e) => {
            if (activeSection !== 'readings' || e.touches.length !== 1) {
              swipeStartRef.current = null;
              return;
            }
            const t = e.touches[0];
            swipeStartRef.current = {
              x: t.clientX,
              y: t.clientY,
              ignored: isTouchInsideHorizontalScroller(e.target),
            };
          }}
          onTouchMove={(e) => {
            if (e.touches.length > 1) {
              swipeStartRef.current = null;
            }
          }}
          onTouchEnd={(e) => {
            const start = swipeStartRef.current;
            swipeStartRef.current = null;
            if (
              activeSection !== 'readings' ||
              !start ||
              start.ignored ||
              e.changedTouches.length !== 1
            ) {
              return;
            }

            const t = e.changedTouches[0];
            const dx = t.clientX - start.x;
            const dy = t.clientY - start.y;

            if (Math.abs(dx) < 95 || Math.abs(dx) < Math.abs(dy) * 2) {
              return;
            }

            const curIdx = VIEW_ORDER.indexOf(activeView);
            if (dx < 0 && curIdx < VIEW_ORDER.length - 1) {
              setActiveView(VIEW_ORDER[curIdx + 1]);
            } else if (dx > 0 && curIdx > 0) {
              setActiveView(VIEW_ORDER[curIdx - 1]);
            }
          }}
          className="flex-1 min-w-0 p-3.5 sm:p-6 space-y-4 sm:space-y-5"
        >
          {/* Straightforward Top Context & Mode Bar (scrolls naturally) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className="inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-left text-sm shadow-2xs hover:bg-slate-50"
              >
                <span className="truncate text-slate-500 font-medium">
                  {activeProject ? activeProject.name : 'No project'}
                </span>
                {headerContextBorehole && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">/</span>
                    <span className="font-bold text-slate-900 truncate">
                      {headerContextBorehole.name}
                    </span>
                  </>
                )}
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <SectionGuideButton
                  topicId={activeGuideTarget.topicId}
                  subTopicId={activeGuideTarget.subTopicId}
                  label="Section Guide"
                />

                {(activeSection === 'changelog' ||
                  activeSection === 'reports' ||
                  activeSection === 'backup') && (
                  <button
                    type="button"
                    onClick={() =>
                      handleSelectSection(
                        getFirstVisibleSection(
                          hiddenSections,
                          !readingsBorehole && vwpBorehole ? 'vwp' : 'readings'
                        )
                      )
                    }
                    className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-sky-700 hover:bg-slate-50"
                  >
                    Back to Workspace
                  </button>
                )}
              </div>
            </div>

            {activeSection === 'readings' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
                {(
                  [
                    { id: 'readings', label: 'Readings Log' },
                    { id: 'profile', label: 'Depth Profile' },
                    { id: 'graphs', label: 'Graphs' },
                    { id: 'import', label: 'Import Excel' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveView(tab.id)}
                    className={`min-h-[42px] rounded-lg px-2.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                      activeView === tab.id
                        ? 'bg-sky-50 text-sky-900 border border-sky-200'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <OfflineBanner />
          <PWAInstallBanner />

          {toast && (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
            >
              <CheckCircle2
                className="w-5 h-5 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <span>{toast}</span>
            </div>
          )}

          {/* Installed Sensors Register (Cross-Project) */}
          {activeSection === 'sensor_register' && (
            <SensorRegisterView
              projects={database.projects}
              activeProjectId={activeProject?.id ?? null}
              onOpenSensor={handleOpenSensorFromRegister}
              onNotify={showToast}
            />
          )}

          {/* Materials & Verified Suppliers Finder */}
          {activeSection === 'materials' && (
            <MaterialsFinderView
              activeProjectName={activeProject?.name ?? null}
              onNotify={showToast}
            />
          )}

          {/* Changelog */}
          {activeSection === 'changelog' && <ChangelogView />}

          {/* Project Report Builder */}
          {activeSection === 'project_reports' && (
            activeProject ? (
              <ProjectReportBuilderView
                project={activeProject}
                onNotify={showToast}
              />
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                <h1 className="text-lg font-bold text-slate-900">
                  Select or create a project
                </h1>
                <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto">
                  Open Menu &amp; Projects to choose a project before generating
                  weekly, monthly, or post-survey deliverable reports.
                </p>
                <div className="mt-5">
                  <button
                    type="button"
                    onClick={() => setIsSidebarOpen(true)}
                    className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                  >
                    Open Menu &amp; Projects
                  </button>
                </div>
              </div>
            )
          )}

          {/* Saved Reports Archive (IndexedDB) */}
          {activeSection === 'reports' && (
            <SavedReportsView onNotify={showToast} />
          )}

          {/* Backup & Sync */}
          {activeSection === 'backup' && (
            <BackupSyncView
              database={database}
              activeProject={activeProject}
              deltaUnit={deltaUnit}
              onImportDatabase={handleImportDatabase}
              onResetToSample={() => {
                setDatabase(createStarterDatabase());
                setActiveSection('readings');
                setActiveView('readings');
                showToast('Loaded sample extensometer survey');
              }}
              onClearAll={() => {
                setDatabase(createEmptyDatabase());
                showToast('Cleared local workspace data');
              }}
            />
          )}

          {/* Shift Report */}
          {activeSection === 'shift_report' && (
            <>
              {!activeProject ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                  <h1 className="text-lg font-bold text-slate-900">
                    Select or create a project
                  </h1>
                  <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto">
                    Open Menu &amp; Projects to select or create a project for daily
                    Shift Reports, photos, and PDF exports.
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(true)}
                      className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                    >
                      Open Menu &amp; Projects
                    </button>
                  </div>
                </div>
              ) : (
                <ShiftReportView
                  key={`shift-${activeProject.id}`}
                  project={activeProject}
                  projects={database.projects}
                  onSaveShiftReports={handleSaveShiftReports}
                  onMoveShiftReport={handleMoveShiftReport}
                  onNotify={showToast}
                  onOpenSavedReports={() => handleSelectSection('reports')}
                />
              )}
            </>
          )}

          {/* Inclinometers (Installation, Manual Probe CSV & IPI Automation) */}
          {activeSection === 'inclinometers' && (
            <>
              {!activeProject ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                  <h1 className="text-lg font-bold text-slate-900">
                    Select or create a project
                  </h1>
                  <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto">
                    Open Menu &amp; Projects to select or create a project for Inclinometer installations, grout logs, manual probe CSV surveys, and IPI automation strings.
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(true)}
                      className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                    >
                      Open Menu &amp; Projects
                    </button>
                  </div>
                </div>
              ) : (
                <InclinometerView
                  key={`inc-${activeProject.id}`}
                  project={activeProject}
                  activeSubView={activeInclinometerView}
                  onSelectSubView={setActiveInclinometerView}
                  onSaveInclinometers={handleSaveInclinometers}
                  onNotify={showToast}
                  focusBoreholeId={sensorFocus?.id ?? null}
                  focusNonce={sensorFocus?.nonce ?? 0}
                />
              )}
            </>
          )}

          {/* Strain Gauges (All 7 Types, Schematics, Photos & Drawings) */}
          {activeSection === 'strain_gauges' && (
            <>
              {!activeProject ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                  <h1 className="text-lg font-bold text-slate-900">
                    Select or create a project
                  </h1>
                  <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto">
                    Open Menu &amp; Projects to select or create a project for Strain Gauge installations, technical drawings, site photos, and microstrain logs.
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(true)}
                      className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                    >
                      Open Menu &amp; Projects
                    </button>
                  </div>
                </div>
              ) : (
                <StrainGaugeView
                  key={`sg-${activeProject.id}`}
                  project={activeProject}
                  onSaveStrainGauges={handleSaveStrainGauges}
                  onNotify={showToast}
                  focusGaugeId={sensorFocus?.id ?? null}
                  focusNonce={sensorFocus?.nonce ?? 0}
                />
              )}
            </>
          )}

          {/* Crack Meters (Tell Tale Cracks) */}
          {activeSection === 'crack_meters' && (
            <>
              {!activeProject ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                  <h1 className="text-lg font-bold text-slate-900">
                    Select or create a project
                  </h1>
                  <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto">
                    Open Menu &amp; Projects to select or create a project for Crack Meters and Tell-Tale photo readings.
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(true)}
                      className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                    >
                      Open Menu &amp; Projects
                    </button>
                  </div>
                </div>
              ) : (
                <CrackMetersView
                  key={`crack-${activeProject.id}`}
                  project={activeProject}
                  activeSubView={activeCrackMeterView}
                  onSelectSubView={setActiveCrackMeterView}
                  onUpdateProjectCrackMeters={handleUpdateProjectCrackMeters}
                  onShowToast={showToast}
                  focusMeterId={sensorFocus?.id ?? null}
                  focusNonce={sensorFocus?.nonce ?? 0}
                />
              )}
            </>
          )}

          {/* Manual Monitoring (Levelling & 3D Surveys) */}
          {activeSection === 'manual_monitoring' && (
            <>
              {!activeProject ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                  <h1 className="text-lg font-bold text-slate-900">
                    Select or create a project
                  </h1>
                  <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto">
                    Open Menu &amp; Projects to select or create a project for Manual
                    Monitoring, Levelling, and 3D Surveys.
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(true)}
                      className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                    >
                      Open Menu &amp; Projects
                    </button>
                  </div>
                </div>
              ) : activeManualMonitoringView === 'surveys_3d' ? (
                <Survey3dView
                  key={`survey3d-${activeProject.id}`}
                  project={activeProject}
                  projects={database.projects}
                  onSelectProject={handleSelectProject}
                  onCreateProject={handleCreateProject}
                  onDeleteProject={handleDeleteProject}
                  onSaveSurvey3dData={handleSaveSurvey3dData}
                  onMoveSurvey3dData={handleMoveSurvey3dData}
                  onNotify={showToast}
                />
              ) : activeManualMonitoringView === 'tunnel_monitoring' ? (
                <TunnelMonitoringView
                  key={`tunnel-${activeProject.id}`}
                  project={activeProject}
                  projects={database.projects}
                  onSelectProject={handleSelectProject}
                  onCreateProject={handleCreateProject}
                  onDeleteProject={handleDeleteProject}
                  onSaveTunnelData={handleSaveTunnelData}
                  onMoveTunnelData={handleMoveTunnelData}
                  onNotify={showToast}
                />
              ) : (
                <LevellingView
                  key={`levelling-${activeProject.id}`}
                  project={activeProject}
                  projects={database.projects}
                  onSelectProject={handleSelectProject}
                  onCreateProject={handleCreateProject}
                  onDeleteProject={handleDeleteProject}
                  onSaveLevellingData={handleSaveLevellingData}
                  onMoveLevellingData={handleMoveLevellingData}
                  onNotify={showToast}
                />
              )}
            </>
          )}

          {/* DCP to CBR Converter */}
          {activeSection === 'dcp_cbr' && (
            <>
              {!activeProject ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                  <h1 className="text-lg font-bold text-slate-900">
                    Select or create a project
                  </h1>
                  <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto">
                    Open Menu &amp; Projects to select or create a project for DCP-to-CBR logs, layer boundary detection, and engineering reports.
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(true)}
                      className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                    >
                      Open Menu &amp; Projects
                    </button>
                  </div>
                </div>
              ) : (
                <DcpCbrView
                  key={`dcp-${activeProject.id}`}
                  project={activeProject}
                  projects={database.projects}
                  onSelectProject={handleSelectProject}
                  onCreateProject={handleCreateProject}
                  onDeleteProject={handleDeleteProject}
                  onSaveDcpTests={handleSaveDcpTests}
                  onNotify={showToast}
                />
              )}
            </>
          )}

          {/* MagEx Installation */}
          {activeSection === 'installation' && (
            <>
              {!activeProject ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                  <h1 className="text-lg font-bold text-slate-900">
                    Select or create a project
                  </h1>
                  <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto">
                    Open Menu &amp; Projects to select or create a project for MagEx
                    installation schematics and photos.
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(true)}
                      className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                    >
                      Open Menu &amp; Projects
                    </button>
                  </div>
                </div>
              ) : !installationBorehole ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5">
                  <div className="text-center max-w-lg mx-auto">
                    <h1 className="text-lg font-bold text-slate-900">
                      Add a MagEx Installation borehole to {activeProject.name}
                    </h1>
                    <p className="mt-2 text-sm text-slate-600">
                      Enter a new borehole name or an existing borehole ID (such as an
                      imported borehole) to attach installation details. If the
                      installation date is before the first recorded reading, it will be
                      used as the Baseline (#1).
                    </p>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newInstallBhName.trim()) return;
                      const res = handleCreateBorehole(
                        newInstallBhName.trim(),
                        newInstallBhLocation.trim() || undefined,
                        newInstallBhDate
                      );
                      if (!res.ok) {
                        setNewInstallBhError(
                          res.error || 'Could not add installation borehole.'
                        );
                        return;
                      }
                      setNewInstallBhError(null);
                      setNewInstallBhName('');
                      setNewInstallBhDate(toLocalDateTimeInputValue());
                      setNewInstallBhLocation('');
                    }}
                    className="mx-auto max-w-md rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                  >
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        Borehole Name
                      </label>
                      <input
                        type="text"
                        value={newInstallBhName}
                        onChange={(e) => {
                          setNewInstallBhName(e.target.value);
                          setNewInstallBhError(null);
                        }}
                        placeholder="e.g. BH-EX-01"
                        required
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        Installation Date &amp; Time
                      </label>
                      <input
                        type="datetime-local"
                        value={newInstallBhDate}
                        onChange={(e) => {
                          setNewInstallBhDate(e.target.value);
                          setNewInstallBhError(null);
                        }}
                        required
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        Location / Chainage (optional)
                      </label>
                      <input
                        type="text"
                        value={newInstallBhLocation}
                        onChange={(e) => setNewInstallBhLocation(e.target.value)}
                        placeholder="e.g. North Shaft"
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                    {newInstallBhError && (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900"
                      >
                        {newInstallBhError}
                      </div>
                    )}
                    <div className="flex justify-end pt-1">
                      <button
                        type="submit"
                        className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        <span>Add Installation Borehole</span>
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                <MagExInstallationView
                  key={`install-${installationBorehole.id}`}
                  project={activeProject}
                  borehole={installationBorehole}
                  activeSubTab={activeInstallationView}
                  onSelectSubTab={setActiveInstallationView}
                  onSaveInstallation={handleSaveInstallation}
                  onNotify={showToast}
                />
              )}
            </>
          )}

          {/* VWP Installation */}
          {activeSection === 'vwp' && (
            <>
              {!activeProject ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                  <h1 className="text-lg font-bold text-slate-900">
                    Select or create a project
                  </h1>
                  <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto">
                    Open Menu &amp; Projects to select or create a project for VWP
                    calibration, base readings, grout mix, and site diary records.
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(true)}
                      className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                    >
                      Open Menu &amp; Projects
                    </button>
                  </div>
                </div>
              ) : !vwpBorehole ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5">
                  <div className="text-center max-w-lg mx-auto">
                    <h1 className="text-lg font-bold text-slate-900">
                      Add a VWP Installation borehole to {activeProject.name}
                    </h1>
                    <p className="mt-2 text-sm text-slate-600">
                      Create a new piezometer borehole or load the pre-populated sample VWP installation records (BH-PZ-01 &amp; BH-PZ-02) to get started immediately.
                    </p>
                    <div className="mt-4">
                      <button
                        type="button"
                        onClick={handleLoadStarterVwpRecords}
                        className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-5 text-sm font-semibold text-sky-900 hover:bg-sky-100"
                      >
                        <Plus className="w-4 h-4 text-sky-700" aria-hidden="true" />
                        <span>Load Sample VWP Installation Records</span>
                      </button>
                    </div>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newVwpBhName.trim()) return;
                      const res = handleCreateBorehole(
                        newVwpBhName.trim(),
                        newVwpBhLocation.trim() || undefined,
                        newVwpBhDate,
                        'vwp'
                      );
                      if (!res.ok) {
                        setNewVwpBhError(res.error || 'Could not add VWP borehole.');
                        return;
                      }
                      setNewVwpBhError(null);
                      setNewVwpBhName('');
                      setNewVwpBhDate(toLocalDateTimeInputValue());
                      setNewVwpBhLocation('');
                    }}
                    className="mx-auto max-w-md rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                  >
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        VWP Borehole Name
                      </label>
                      <input
                        type="text"
                        value={newVwpBhName}
                        onChange={(e) => {
                          setNewVwpBhName(e.target.value);
                          setNewVwpBhError(null);
                        }}
                        placeholder="e.g. BH-PZ-03"
                        required
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        Installation Date &amp; Time
                      </label>
                      <input
                        type="datetime-local"
                        value={newVwpBhDate}
                        onChange={(e) => setNewVwpBhDate(e.target.value)}
                        required
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        Location / Chainage (optional)
                      </label>
                      <input
                        type="text"
                        value={newVwpBhLocation}
                        onChange={(e) => setNewVwpBhLocation(e.target.value)}
                        placeholder="e.g. West Retaining Wall"
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                    {newVwpBhError && (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900"
                      >
                        {newVwpBhError}
                      </div>
                    )}
                    <div className="flex justify-end pt-1">
                      <button
                        type="submit"
                        className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        <span>Add VWP Borehole</span>
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                <VwpInstallationView
                  key={`vwp-${vwpBorehole.id}`}
                  project={activeProject}
                  borehole={vwpBorehole}
                  activeSubTab={activeVwpView}
                  onSelectSubTab={setActiveVwpView}
                  onSaveVwpInstallation={handleSaveVwpInstallation}
                  onNotify={showToast}
                  focusSensorId={sensorFocus?.id ?? null}
                  focusNonce={sensorFocus?.nonce ?? 0}
                />
              )}
            </>
          )}

          {/* IPX Installation */}
          {activeSection === 'ipx' && (
            <>
              {!activeProject || !ipxBorehole ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                  <h1 className="text-lg font-bold text-slate-900">
                    {!activeProject
                      ? 'Select or create a project'
                      : `Add a MagEx / IPX borehole to ${activeProject.name}`}
                  </h1>
                  <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto">
                    Open Menu &amp; Projects to select or create a project and borehole
                    to record IPX magnet Top/Bottom checks and spacing sketches.
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(true)}
                      className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                    >
                      Open Menu &amp; Projects
                    </button>
                  </div>
                </div>
              ) : (
                <IpxInstallationView
                  key={`ipx-${ipxBorehole.id}`}
                  project={activeProject}
                  borehole={ipxBorehole}
                  onSaveIpx={handleSaveIpx}
                  onNotify={showToast}
                />
              )}
            </>
          )}

          {/* Manual Readings Workspace (MagEx boreholes only) */}
          {activeSection === 'readings' && (
            <>
              {activeView !== 'import' && (
                <>
                  {!activeProject || !readingsBorehole ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
                      <h1 className="text-lg font-bold text-slate-900">
                        {!activeProject
                          ? 'Select or create a project'
                          : `No MagEx borehole selected in ${activeProject.name}`}
                      </h1>
                      <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-lg mx-auto">
                        {activeProject && activeProject.boreholes.some(isVwpBorehole)
                          ? 'MagEx Readings is only available for MagEx extensometer boreholes. VWP boreholes do not use MagEx readings and are managed under VWP Installation.'
                          : 'Open Menu & Projects to create a MagEx project and borehole, or import an existing Excel extensometer sheet directly.'}
                      </p>
                      <div className="mt-5 flex flex-wrap justify-center gap-3">
                        <button
                          type="button"
                          onClick={() => setIsSidebarOpen(true)}
                          className="min-h-[44px] rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
                        >
                          Open Menu &amp; Projects
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveView('import')}
                          className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Import Excel
                        </button>
                        {activeProject && activeProject.boreholes.some(isVwpBorehole) && (
                          <button
                            type="button"
                            onClick={() => handleSelectSection('vwp')}
                            className="min-h-[44px] rounded-xl border border-sky-300 bg-sky-50 px-5 text-sm font-semibold text-sky-900 hover:bg-sky-100"
                          >
                            Go to VWP Installation
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Borehole Header & Actions */}
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div>
                          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                            {activeView === 'profile'
                              ? `${readingsBorehole.name} · Depth Profile`
                              : activeView === 'graphs'
                              ? `${readingsBorehole.name} · Graphs`
                              : `${readingsBorehole.name} · Readings`}
                          </h1>
                          {readingsBorehole.location && (
                            <p className="text-sm text-slate-500 mt-0.5">
                              {readingsBorehole.location}
                            </p>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openNewReading('manual')}
                            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Manual</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openNewReading('voice')}
                            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 text-sm font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
                          >
                            <Mic
                              className="w-4 h-4 text-sky-700 shrink-0"
                              aria-hidden="true"
                            />
                            <span>Voice Log</span>
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              const res = await exportBoreholeToExcel(
                                activeProject,
                                readingsBorehole,
                                deltaUnit
                              );
                              showToast(res.message);
                            }}
                            disabled={readingsBorehole.readings.length === 0}
                            className="col-span-2 sm:col-span-1 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300 whitespace-nowrap"
                          >
                            <FileSpreadsheet
                              className="w-4 h-4 shrink-0"
                              aria-hidden="true"
                            />
                            <span>Export Excel</span>
                          </button>
                        </div>
                      </div>

                      {/* Clean Borehole Summary Strip */}
                      {boreholeStats && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                            <div className="text-xs sm:text-sm font-medium text-slate-500">
                              Total Surveys
                            </div>
                            <div className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-900">
                              {boreholeStats.readingCount}
                            </div>
                          </div>
                          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                            <div className="text-xs sm:text-sm font-medium text-slate-500">
                              Magnets
                            </div>
                            <div className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-900">
                              {boreholeStats.magnetCount}
                            </div>
                          </div>
                          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                            <div className="text-xs sm:text-sm font-medium text-slate-500">
                              Max Δ vs Prev
                            </div>
                            <div className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-900">
                              {boreholeStats.maxAbsDeltaText}
                            </div>
                          </div>
                          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                            <div className="text-xs sm:text-sm font-medium text-slate-500">
                              Last Survey
                            </div>
                            <div className="mt-1 text-sm sm:text-base font-mono tabular-nums font-semibold text-slate-900 truncate">
                              {boreholeStats.latestTimestamp
                                ? formatDateTimeShort(
                                    boreholeStats.latestTimestamp
                                  )
                                : '—'}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Entry / Edit Panel */}
                      {isEntryOpen && activeView === 'readings' && (
                        <ReadingEntryPanel
                          key={
                            editingReading
                              ? editingReading.id
                              : `new-${entryInitialMode}-${readingsBorehole.id}`
                          }
                          boreholeName={readingsBorehole.name}
                          unit={activeProject.unit}
                          deltaUnit={deltaUnit}
                          sortedReadings={sortedReadings}
                          installation={readingsBorehole.installation}
                          editingReading={editingReading}
                          initialMode={entryInitialMode}
                          onSave={handleSaveReading}
                          onCancel={() => {
                            setIsEntryOpen(false);
                            setEditingReading(null);
                          }}
                        />
                      )}

                      {/* Main Borehole Content */}
                      {activeView === 'readings' ? (
                        <ReadingsTable
                          key={`readings-table-${readingsBorehole.id}`}
                          sortedReadings={sortedReadings}
                          unit={activeProject.unit}
                          deltaUnit={deltaUnit}
                          installation={readingsBorehole.installation}
                          onChangeDeltaUnit={setDeltaUnit}
                          onEditReading={handleEditReading}
                          onDeleteReading={handleDeleteReading}
                          onStartNewReading={() => openNewReading('manual')}
                        />
                      ) : activeView === 'profile' ? (
                        <DepthProfileView
                          key={readingsBorehole.id}
                          borehole={readingsBorehole}
                          unit={activeProject.unit}
                          deltaUnit={deltaUnit}
                        />
                      ) : (
                        <MagExGraphsView
                          key={`graphs-${readingsBorehole.id}`}
                          projectName={activeProject.name}
                          projectClient={activeProject.client}
                          borehole={readingsBorehole}
                          unit={activeProject.unit}
                          deltaUnit={deltaUnit}
                          onChangeDeltaUnit={setDeltaUnit}
                          onNotify={showToast}
                        />
                      )}
                    </>
                  )}
                </>
              )}

              {activeView === 'import' && (
                <ExcelImportView
                  projects={database.projects}
                  activeProjectId={activeProject?.id ?? null}
                  onImportReadings={handleImportExcelReadings}
                  onBatchImport={handleBatchImportExcel}
                />
              )}
            </>
          )}
        </main>
      </div>
      <ExportFilenameModal />
      <WorkspaceTabsSettingsModal
        isOpen={tabSettingsOpen}
        hiddenSections={hiddenSections}
        onToggleSection={handleToggleSectionVisibility}
        onShowAllSections={handleShowAllSections}
        onClose={() => setTabSettingsOpen(false)}
      />
      {desktopUpdateStatus && (
        <DesktopUpdateModal
          isOpen={desktopUpdateModalOpen}
          status={desktopUpdateStatus}
          onClose={() => setDesktopUpdateModalOpen(false)}
        />
      )}
      <AndroidUpdateModal
        isOpen={androidUpdateModalOpen}
        status={androidUpdateStatus}
        onStatusChange={setAndroidUpdateStatus}
        onCheckUpdates={handleCheckAndroidUpdates}
        onClose={() => setAndroidUpdateModalOpen(false)}
      />
      <SectionGuideModal
        isOpen={guideState.open}
        topicId={guideState.topicId}
        subTopicId={guideState.subTopicId}
        onSelectTopic={(topicId, subTopicId) =>
          setGuideState({ open: true, topicId, subTopicId })
        }
        onClose={() => setGuideState((prev) => ({ ...prev, open: false }))}
      />
    </div>
    </GuideProvider>
    </FirebaseProvider>
  );
}

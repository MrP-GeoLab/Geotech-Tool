import { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  Camera,
  Check,
  Crosshair,
  FileDown,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderInput,
  FolderPlus,
  ImagePlus,
  Layers,
  Pencil,
  Plus,
  Sparkles,
  Square,
  Trash2,
  CircleDot,
} from 'lucide-react';
import {
  Project,
  ReadingUnit,
  TunnelAlertThreshold,
  TunnelConvergenceChord,
  TunnelCrossSectionSlot,
  TunnelInstrument,
  TunnelInstrumentType,
  TunnelInstrumentationFilter,
  TunnelMonitoringProjectData,
  TunnelProfileType,
  TunnelSection,
  TunnelSectionRole,
  TunnelTube,
} from '../types/extensometer';
import { formatDateTimeShort, roundPrecision } from '../utils/calculations';
import { saveOrShareFile } from '../utils/fileExport';
import {
  applyProfileLayoutToSection,
  autoPopulateSectionSlotsByDirection,
  buildDefaultChordsForSection,
  computeTunnelMonitoringState,
  createDefaultTunnelData,
  createSampleTunnelData,
  downloadTunnelTemplateExcel,
  getCanonicalSlotCoords,
  parseAndMergeTunnelExcel,
  parseTunnelPointRole,
  TUNNEL_TUBE_COLORS,
} from '../utils/tunnelUtils';
import {
  exportTunnelMonitoringPdfReport,
  exportTunnelMonitoringToExcel,
} from '../utils/tunnelExport';
import { Tunnel3DViewer } from './Tunnel3DViewer';
import {
  renderTunnelSvgToPngDataUrl,
  TunnelCrossSectionSvg,
} from './TunnelCrossSectionSvg';
import { SectionGuideButton } from './SectionGuideModal';

interface TunnelMonitoringViewProps {
  project: Project;
  projects: Project[];
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string, unit: ReadingUnit, client?: string) => void;
  onDeleteProject: (projectId: string) => void;
  onSaveTunnelData: (
    projectId: string,
    tunnelData: TunnelMonitoringProjectData
  ) => void;
  onMoveTunnelData: (
    fromProjectId: string,
    toProjectId: string,
    mode: 'replace' | 'merge'
  ) => void;
  onNotify: (message: string) => void;
}

type TunnelSubTab = 'overview_3d_2d' | 'cross_section' | 'graphs' | 'data_alerts';

const DEFAULT_LOGO_PATH = '/assets/aistudio/image_59022db4.png';

export function TunnelMonitoringView({
  project,
  projects,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onSaveTunnelData,
  onMoveTunnelData,
  onNotify,
}: TunnelMonitoringViewProps) {
  const data = useMemo(
    () => project.tunnelData ?? createDefaultTunnelData(),
    [project.tunnelData]
  );

  const [subTab, setSubTab] = useState<TunnelSubTab>('overview_3d_2d');
  const [selectedEpochId, setSelectedEpochId] = useState<string>(
    () => data.epochs[data.epochs.length - 1]?.id ?? ''
  );
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    () => data.sections[0]?.id ?? ''
  );
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [placeMode, setPlaceMode] = useState<'prism' | 'tiltmeter' | null>(null);
  const [hideAlreadyAssigned, setHideAlreadyAssigned] = useState(true);
  const [drawingTunnelFilter, setDrawingTunnelFilter] = useState<string>('all');
  const [plan2dMode, setPlan2dMode] = useState<'strip' | 'top_map'>('strip');
  const [flipPlanDirection, setFlipPlanDirection] = useState(false);

  // Inline Project Selector / New Project state (matching 3D Surveys & Levelling)
  const [showNewProjForm, setShowNewProjForm] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjClient, setNewProjClient] = useState('');
  const [confirmClearData, setConfirmClearData] = useState(false);
  const [confirmDeleteProj, setConfirmDeleteProj] = useState(false);

  // Move to project modal
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [moveTargetProjectId, setMoveTargetProjectId] = useState<string>('');
  const [moveMode, setMoveMode] = useState<'replace' | 'merge'>('merge');

  // Graph controls
  const [graphTunnelId, setGraphTunnelId] = useState<string>(
    () => data.tunnels[0]?.id ?? ''
  );
  const [graphMetric, setGraphMetric] = useState<
    'prism_xyz' | 'convergence' | 'tiltmeter'
  >('convergence');
  const [graphAxis, setGraphAxis] = useState<'disp3d' | 'dx' | 'dy' | 'dz'>('dz');

  // New instrument quick-add form
  const [newInstPointId, setNewInstPointId] = useState('');
  const [newInstType, setNewInstType] = useState<TunnelInstrumentType>('prism');
  const [newInstTunnelId, setNewInstTunnelId] = useState('');

  // New chord builder
  const [newChordFromId, setNewChordFromId] = useState('');
  const [newChordToId, setNewChordToId] = useState('');
  const [newChordMode, setNewChordMode] = useState<TunnelConvergenceChord['mode']>('diffX');
  const [newChordLabel, setNewChordLabel] = useState('');

  // Editing tunnel header inline
  const [editingTunnelHeaderId, setEditingTunnelHeaderId] = useState<string | null>(null);
  const [editingTunnelHeaderText, setEditingTunnelHeaderText] = useState('');

  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const capture3dRef = useRef<(() => string | null) | null>(null);

  const computed = useMemo(
    () => computeTunnelMonitoringState(data, selectedEpochId),
    [data, selectedEpochId]
  );

  const visibleTunnels = useMemo(() => {
    if (
      drawingTunnelFilter === 'all' ||
      !data.tunnels.some((t) => t.id === drawingTunnelFilter)
    ) {
      return data.tunnels;
    }
    return data.tunnels.filter((t) => t.id === drawingTunnelFilter);
  }, [data.tunnels, drawingTunnelFilter]);

  const visibleTunnelIds = useMemo(
    () => visibleTunnels.map((t) => t.id),
    [visibleTunnels]
  );

  const visibleSectionStates = useMemo(() => {
    if (
      drawingTunnelFilter === 'all' ||
      !data.tunnels.some((t) => t.id === drawingTunnelFilter)
    ) {
      return computed.sectionStates;
    }
    return computed.sectionStates.filter(
      (s) => s.section.tunnelId === drawingTunnelFilter
    );
  }, [computed.sectionStates, data.tunnels, drawingTunnelFilter]);

  const filteredDataForActiveTunnels = useMemo(() => {
    if (visibleTunnels.length >= data.tunnels.length) return data;
    const activeIds = new Set(visibleTunnelIds);
    return {
      ...data,
      tunnels: data.tunnels.filter((t) => activeIds.has(t.id)),
      sections: data.sections.filter((s) => activeIds.has(s.tunnelId)),
      instruments: data.instruments.filter(
        (i) => !i.tunnelId || activeIds.has(i.tunnelId)
      ),
    };
  }, [data, visibleTunnels.length, visibleTunnelIds]);

  const activeSectionState = useMemo(
    () =>
      visibleSectionStates.find((s) => s.section.id === selectedSectionId) ??
      visibleSectionStates[0] ??
      computed.sectionStates.find((s) => s.section.id === selectedSectionId) ??
      computed.sectionStates[0] ??
      null,
    [visibleSectionStates, computed.sectionStates, selectedSectionId]
  );

  const activeSection = activeSectionState?.section ?? null;
  const activeTunnel = activeSectionState?.tunnel ?? null;

  const activeLogoSrc = data.customLogoDataUrl
    ? data.customLogoDataUrl
    : data.useCustomLogo !== false
    ? DEFAULT_LOGO_PATH
    : null;

  const hasPrisms = data.instruments.some((i) => i.instrumentType === 'prism');
  const hasTiltmeters = data.instruments.some(
    (i) => i.instrumentType === 'tiltmeter'
  );

  const updateData = (patch: Partial<TunnelMonitoringProjectData>) => {
    onSaveTunnelData(project.id, { ...data, ...patch });
  };

  const handleLoadSample = () => {
    const sample = createSampleTunnelData();
    onSaveTunnelData(project.id, sample);
    setSelectedSectionId(sample.sections[0]?.id ?? '');
    setSelectedEpochId(sample.epochs[sample.epochs.length - 1]?.id ?? '');
    setGraphTunnelId(sample.tunnels[0]?.id ?? '');
    setSelectedSlotId(null);
    onNotify('Loaded sample Northern Line Tunnel Monitoring job (Prisms + Tiltmeters)');
  };

  const handleExcelUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const res = parseAndMergeTunnelExcel(buf, data);
      onSaveTunnelData(project.id, res.nextData);
      if (res.nextData.sections.length > 0 && !selectedSectionId) {
        setSelectedSectionId(res.nextData.sections[0].id);
      }
      if (res.nextData.epochs.length > 0) {
        setSelectedEpochId(
          res.nextData.epochs[res.nextData.epochs.length - 1].id
        );
      }
      onNotify(
        `Imported tunnel data: +${res.addedSections} sections, +${res.addedInstruments} instruments, +${res.addedEpochs} survey epochs`
      );
    } catch (err) {
      onNotify(
        `Import error: ${err instanceof Error ? err.message : 'Invalid workbook'}`
      );
    }
  };

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateData({
          customLogoDataUrl: reader.result,
          useCustomLogo: true,
        });
        onNotify('Company logo updated for Tunnel sketches, graphs & reports');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUpdateSection = (
    sectionId: string,
    updater: (sec: TunnelSection) => TunnelSection
  ) => {
    updateData({
      sections: data.sections.map((s) => (s.id === sectionId ? updater(s) : s)),
    });
  };

  const handleChangeProfileType = (
    section: TunnelSection,
    nextProfile: TunnelProfileType,
    nextSideA?: 'left' | 'right'
  ) => {
    const dir = nextSideA ?? section.sideADirection ?? 'left';
    const updated = applyProfileLayoutToSection(section, nextProfile, dir);
    handleUpdateSection(section.id, () => updated);
    onNotify(
      `Updated ${section.sectionCode} layout to ${
        nextProfile === 'tunnel'
          ? 'Running Tunnel'
          : nextProfile === 'platform_left'
          ? 'Platform (Left)'
          : 'Platform (Right)'
      }`
    );
  };

  const handleChangeSideADirection = (
    section: TunnelSection,
    nextSideA: 'left' | 'right'
  ) => {
    const updated = applyProfileLayoutToSection(
      section,
      section.profileType,
      nextSideA
    );
    handleUpdateSection(section.id, () => updated);
    onNotify(
      `Updated ${section.sectionCode} direction: Side A on ${
        nextSideA === 'left' ? 'Left Wall' : 'Right Wall'
      }`
    );
  };

  const handleAutoPlaceByDirection = () => {
    if (!activeSection) return;
    const dir = activeSection.sideADirection ?? 'left';
    const availablePrisms = data.instruments
      .filter(
        (i) =>
          i.instrumentType === 'prism' && !assignedInstrumentIds.has(i.id)
      )
      .sort((a, b) => {
        const aInTunnel = a.tunnelId === activeSection.tunnelId ? 0 : 1;
        const bInTunnel = b.tunnelId === activeSection.tunnelId ? 0 : 1;
        if (aInTunnel !== bInTunnel) return aInTunnel - bInTunnel;
        return a.pointId.localeCompare(b.pointId);
      });

    const updated = autoPopulateSectionSlotsByDirection(
      activeSection,
      dir,
      availablePrisms
    );
    handleUpdateSection(activeSection.id, () => updated);
    setPlaceMode(null);
    onNotify(
      `Placed A–G ring template on ${activeSection.sectionCode} (Side A ${
        dir === 'left' ? 'Left' : 'Right'
      }). Drag or click any icon to adjust or assign points.`
    );
  };

  const handlePlaceSlotAt = (xPct: number, yPct: number) => {
    if (!activeSection || !placeMode) return;
    const slotId = `slot-${crypto.randomUUID().slice(0, 8)}`;
    const newSlot: TunnelCrossSectionSlot = {
      id: slotId,
      instrumentType: placeMode,
      role: 'CUSTOM',
      xPct: roundPrecision(xPct, 1),
      yPct: roundPrecision(yPct, 1),
      label:
        placeMode === 'prism'
          ? `Prism ${activeSection.slots.filter((s) => s.instrumentType === 'prism').length + 1}`
          : `Tilt ${activeSection.slots.filter((s) => s.instrumentType === 'tiltmeter').length + 1}`,
    };
    handleUpdateSection(activeSection.id, (sec) => ({
      ...sec,
      slots: [...sec.slots, newSlot],
    }));
    setSelectedSlotId(slotId);
    setPlaceMode(null);
    onNotify(
      `Placed ${placeMode === 'prism' ? 'Prism' : 'Tiltmeter'} icon — pick an instrument from the list`
    );
  };

  const handleMoveSlot = (slotId: string, xPct: number, yPct: number) => {
    if (!activeSection) return;
    handleUpdateSection(activeSection.id, (sec) => ({
      ...sec,
      slots: sec.slots.map((sl) =>
        sl.id === slotId
          ? { ...sl, xPct: roundPrecision(xPct, 1), yPct: roundPrecision(yPct, 1) }
          : sl
      ),
    }));
  };

  // Already assigned instrument IDs across ALL sections in the project
  const assignedInstrumentIds = useMemo(() => {
    const set = new Set<string>();
    for (const sec of data.sections) {
      for (const sl of sec.slots) {
        if (sl.instrumentId) set.add(sl.instrumentId);
      }
    }
    return set;
  }, [data.sections]);

  const selectedSlot = useMemo(
    () => activeSection?.slots.find((s) => s.id === selectedSlotId) ?? null,
    [activeSection, selectedSlotId]
  );

  // Filtered & grouped instrument picker when user clicks a Prism or Tiltmeter slot icon
  const groupedPickerInstruments = useMemo(() => {
    if (!selectedSlot) return [];
    const requiredType = selectedSlot.instrumentType; // Strict: Prism -> prisms only, Tiltmeter -> tiltmeters only
    const groups = new Map<string, { tunnelName: string; items: TunnelInstrument[] }>();

    for (const inst of data.instruments) {
      if (inst.instrumentType !== requiredType) continue;
      if (
        hideAlreadyAssigned &&
        assignedInstrumentIds.has(inst.id) &&
        inst.id !== selectedSlot.instrumentId
      ) {
        continue;
      }
      const tube = data.tunnels.find((t) => t.id === inst.tunnelId);
      const tKey = tube?.id ?? 'unassigned';
      const tLabel = tube?.headerTitle || tube?.name || 'Unassigned Tunnel';
      if (!groups.has(tKey)) {
        groups.set(tKey, { tunnelName: tLabel, items: [] });
      }
      groups.get(tKey)!.items.push(inst);
    }

    return Array.from(groups.entries()).map(([tunnelId, g]) => ({
      tunnelId,
      tunnelName: g.tunnelName,
      items: g.items.sort((a, b) => a.pointId.localeCompare(b.pointId)),
    }));
  }, [
    selectedSlot,
    data.instruments,
    data.tunnels,
    hideAlreadyAssigned,
    assignedInstrumentIds,
  ]);

  const handleAssignInstrumentToSlot = (instrumentId: string | undefined) => {
    if (!activeSection || !selectedSlot) return;
    const inst = instrumentId
      ? data.instruments.find((i) => i.id === instrumentId)
      : undefined;
    handleUpdateSection(activeSection.id, (sec) => ({
      ...sec,
      slots: sec.slots.map((sl) =>
        sl.id === selectedSlot.id
          ? {
              ...sl,
              instrumentId,
              label: inst ? inst.pointId : sl.label,
            }
          : sl
      ),
    }));
    onNotify(
      inst
        ? `Assigned ${inst.pointId} to ${activeSection.sectionCode}`
        : 'Cleared slot assignment'
    );
  };

  const handleDeleteSlot = (slotId: string) => {
    if (!activeSection) return;
    handleUpdateSection(activeSection.id, (sec) => ({
      ...sec,
      slots: sec.slots.filter((s) => s.id !== slotId),
      chords: sec.chords.filter(
        (c) => c.fromSlotId !== slotId && c.toSlotId !== slotId
      ),
    }));
    if (selectedSlotId === slotId) setSelectedSlotId(null);
  };

  const handleAddChord = () => {
    if (!activeSection || !newChordFromId || !newChordToId || newChordFromId === newChordToId) {
      onNotify('Select two different prism slots for the chord.');
      return;
    }
    const s1 = activeSection.slots.find((s) => s.id === newChordFromId);
    const s2 = activeSection.slots.find((s) => s.id === newChordToId);
    const defaultName =
      newChordMode === 'cant'
        ? `CA_${activeSection.sectionCode}`
        : `${activeSection.sectionCode}_${s1?.role || 'P1'}-${s2?.role || 'P2'}`;

    const chord: TunnelConvergenceChord = {
      id: `chord-${crypto.randomUUID().slice(0, 8)}`,
      label: newChordLabel.trim() || defaultName,
      fromSlotId: newChordFromId,
      toSlotId: newChordToId,
      mode: newChordMode,
    };
    handleUpdateSection(activeSection.id, (sec) => ({
      ...sec,
      chords: [...sec.chords, chord],
    }));
    setNewChordLabel('');
    onNotify(`Added chord ${chord.label}`);
  };

  const handleAddSection = () => {
    const defaultTunnel =
      visibleTunnels[0] ??
      data.tunnels[0] ?? {
        id: `tun-${crypto.randomUUID().slice(0, 8)}`,
        name: 'Tunnel 1',
        headerTitle: 'Tunnel 1',
        defaultViewDirection: 'Viewed Looking South',
        color: TUNNEL_TUBE_COLORS[0],
      };
    const nextTunnels = data.tunnels.length > 0 ? data.tunnels : [defaultTunnel];
    const nextIdx = data.sections.length + 1;
    const chM = nextIdx * 20;
    const code = `SEC${String(chM).padStart(3, '0')}`;
    const newSec: TunnelSection = {
      id: `sec-${crypto.randomUUID().slice(0, 8)}`,
      sectionCode: code,
      tunnelId: defaultTunnel.id,
      chainageLabel: `Chainage ${String(chM).padStart(3, '0')}m`,
      chainageM: chM,
      profileType: 'tunnel',
      viewDirection: defaultTunnel.defaultViewDirection || 'Viewed Looking South',
      centerE: null,
      centerN: null,
      centerRL: null,
      radiusM: 2.3,
      bearingDeg: 0,
      slots: [],
      chords: [],
    };
    updateData({
      tunnels: nextTunnels,
      sections: [...data.sections, newSec],
    });
    setSelectedSectionId(newSec.id);
    setSubTab('cross_section');
    onNotify(`Created section ${code}`);
  };

  const handleAddInstrumentManual = () => {
    const pid = newInstPointId.trim();
    if (!pid) return;
    const parsed = parseTunnelPointRole(pid);
    const chosenTunnelId =
      newInstTunnelId || data.tunnels[0]?.id || undefined;
    const newInst: TunnelInstrument = {
      id: `inst-${crypto.randomUUID().slice(0, 8)}`,
      pointId: pid,
      instrumentType: parsed?.instrumentType ?? newInstType,
      tunnelId: chosenTunnelId,
      role: parsed?.role ?? 'CUSTOM',
      baseX: null,
      baseY: null,
      baseZ: null,
      baseTiltA: newInstType === 'tiltmeter' ? 0 : undefined,
      baseTiltB: newInstType === 'tiltmeter' ? 0 : undefined,
      gaugeLengthM: 1.0,
    };

    const nextSections = data.sections.map((sec) => ({
      ...sec,
      slots: [...sec.slots],
      chords: [...sec.chords],
    }));

    // Auto-place onto matching section if -A..-G recognized!
    if (parsed && parsed.role !== 'CUSTOM') {
      const targetSec =
        nextSections.find(
          (s) =>
            (!chosenTunnelId || s.tunnelId === chosenTunnelId) &&
            s.sectionCode.toUpperCase() === parsed.sectionCode.toUpperCase()
        ) ??
        nextSections.find(
          (s) => s.sectionCode.toUpperCase() === parsed.sectionCode.toUpperCase()
        );
      if (targetSec) {
        newInst.sectionId = targetSec.id;
        newInst.tunnelId = targetSec.tunnelId;
        const coords = getCanonicalSlotCoords(
          parsed.role,
          targetSec.profileType,
          newInst.instrumentType,
          targetSec.slots,
          targetSec.sideADirection ?? 'left'
        );
        targetSec.slots.push({
          id: `slot-${crypto.randomUUID().slice(0, 8)}`,
          instrumentType: newInst.instrumentType,
          instrumentId: newInst.id,
          role: parsed.role,
          xPct: coords.xPct,
          yPct: coords.yPct,
          label: newInst.pointId,
        });
        targetSec.chords = buildDefaultChordsForSection(
          targetSec.sectionCode,
          targetSec.slots
        );
      }
    }

    updateData({
      instruments: [...data.instruments, newInst],
      sections: nextSections,
    });
    setNewInstPointId('');
    onNotify(`Added ${newInst.instrumentType} ${pid}`);
  };

  const handleSaveTunnelHeader = (tunnelId: string) => {
    const text = editingTunnelHeaderText.trim();
    if (!text) return;
    updateData({
      tunnels: data.tunnels.map((t) =>
        t.id === tunnelId ? { ...t, headerTitle: text } : t
      ),
    });
    setEditingTunnelHeaderId(null);
    onNotify(`Updated tunnel header to "${text}"`);
  };

  const handleDownloadActiveSketchPng = async () => {
    const svgEl = document.getElementById(
      'tunnel-active-cross-section-svg'
    ) as SVGSVGElement | null;
    if (!svgEl || !activeSection) return;
    const dataUrl = await renderTunnelSvgToPngDataUrl(svgEl, 2);
    if (!dataUrl) return;
    const base64 = dataUrl.split(',')[1] || '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const res = await saveOrShareFile(
      bytes,
      `${activeSection.sectionCode}_CrossSection.png`,
      'image/png',
      { category: 'schematic', projectId: project.id, projectName: project.name }
    );
    onNotify(res.message);
  };

  const handleExportPdfReport = async () => {
    const view3dPng = capture3dRef.current ? capture3dRef.current() : null;
    const sketchPngs: Array<{
      sectionCode: string;
      tunnelHeader: string;
      chainageLabel: string;
      pngDataUrl: string;
    }> = [];

    const activeSvg = document.getElementById(
      'tunnel-active-cross-section-svg'
    ) as SVGSVGElement | null;
    if (activeSvg && activeSection) {
      const png = await renderTunnelSvgToPngDataUrl(activeSvg, 2);
      if (png) {
        sketchPngs.push({
          sectionCode: activeSection.sectionCode,
          tunnelHeader: activeTunnel?.headerTitle || activeTunnel?.name || 'Tunnel',
          chainageLabel: activeSection.chainageLabel,
          pngDataUrl: png,
        });
      }
    }

    const res = await exportTunnelMonitoringPdfReport({
      project,
      data: filteredDataForActiveTunnels,
      selectedEpochId: computed.selectedEpoch?.id ?? '',
      view3dPng,
      sectionSketchPngs: sketchPngs,
    });
    onNotify(res.message);
  };

  // Time-series points for Graphs tab
  const activeGraphTunnel =
    visibleTunnels.length === 1
      ? visibleTunnels[0]
      : data.tunnels.find((t) => t.id === graphTunnelId) ??
        visibleTunnels[0] ??
        data.tunnels[0] ??
        null;

  const graphSeries = useMemo(() => {
    if (!activeGraphTunnel || computed.sortedEpochs.length === 0) return [];
    const epochs = computed.sortedEpochs;
    const palette = [
      '#0284C7',
      '#7C3AED',
      '#0D9488',
      '#EA580C',
      '#DB2777',
      '#16A34A',
      '#CA8A04',
      '#475569',
    ];

    if (graphMetric === 'convergence') {
      const secStatesInTunnel = data.sections.filter(
        (s) => s.tunnelId === activeGraphTunnel.id
      );
      const chordSeries: Array<{
        id: string;
        label: string;
        color: string;
        points: Array<{ epochIdx: number; value: number | null }>;
      }> = [];

      let colorIdx = 0;
      for (const sec of secStatesInTunnel) {
        for (const ch of sec.chords) {
          const pts = epochs.map((ep, idx) => {
            const st = computeTunnelMonitoringState(data, ep.id);
            const ss = st.sectionStates.find((x) => x.section.id === sec.id);
            const cd = ss?.chordDeltas.find((c) => c.chord.id === ch.id);
            return { epochIdx: idx, value: cd?.deltaMm ?? null };
          });
          chordSeries.push({
            id: ch.id,
            label: ch.label,
            color: palette[colorIdx++ % palette.length],
            points: pts,
          });
        }
      }
      return chordSeries;
    }

    const wantedType: TunnelInstrumentType =
      graphMetric === 'tiltmeter' ? 'tiltmeter' : 'prism';
    const insts = data.instruments.filter(
      (i) => i.tunnelId === activeGraphTunnel.id && i.instrumentType === wantedType
    );

    return insts.map((inst, idx) => {
      const pts = epochs.map((ep, epIdx) => {
        const st = computeTunnelMonitoringState(data, ep.id);
        const isVal = st.instrumentStatusById.get(inst.id);
        let value: number | null = null;
        if (isVal) {
          if (wantedType === 'tiltmeter') {
            value = isVal.tiltEquivMm;
          } else if (graphAxis === 'dx') value = isVal.dxMm;
          else if (graphAxis === 'dy') value = isVal.dyMm;
          else if (graphAxis === 'dz') value = isVal.dzMm;
          else value = isVal.disp3dMm;
        }
        return { epochIdx: epIdx, value };
      });
      return {
        id: inst.id,
        label: inst.pointId,
        color: palette[idx % palette.length],
        points: pts,
      };
    });
  }, [activeGraphTunnel, computed.sortedEpochs, data, graphMetric, graphAxis]);

  const otherProjects = projects.filter((p) => p.id !== project.id);

  return (
    <div className="space-y-4">
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={handleExcelUpload}
      />
      <input
        ref={logoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleLogoUpload}
      />

      {/* Project Selector & New Project Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="tunnel-project-select"
              className="text-xs font-bold uppercase tracking-wide text-slate-500"
            >
              Project:
            </label>
            <select
              id="tunnel-project-select"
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
                  {p.tunnelData?.sections.length
                    ? ` (${p.tunnelData.sections.length} sections)`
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
            {(data.sections.length > 0 || data.instruments.length > 0) &&
              (!confirmClearData ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearData(true)}
                  className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Trash2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Clear Tunnel Data</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1">
                  <span className="text-xs font-semibold text-amber-900">
                    Clear tunnel job?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onSaveTunnelData(project.id, createDefaultTunnelData());
                      setSelectedSectionId('');
                      setSelectedEpochId('');
                      setSelectedSlotId(null);
                      setConfirmClearData(false);
                      onNotify('Cleared Tunnel Monitoring data for this project');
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
              placeholder="New tunnel project name..."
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

      {/* Top Action & Filter Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">
              Tunnel Monitoring — 3D Bore, Cross-Sections &amp; Convergence
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Auto-recognizes chainage + <span className="font-mono">-A..-G</span> prisms &amp; tiltmeters · Editable tunnel headers · Platform Left / Right &amp; Running profiles
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SectionGuideButton
              topicId="tunnel_monitoring"
              subTopicId={subTab}
              size="sm"
            />
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100"
            >
              <Sparkles className="w-4 h-4 text-sky-700" />
              <span>Load Northern Line Sample</span>
            </button>
            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <FileUp className="w-4 h-4 text-sky-700" />
              <span>Upload Excel</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const r = await downloadTunnelTemplateExcel();
                onNotify(r.message);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FileDown className="w-4 h-4" />
              <span>Template</span>
            </button>
            {data.sections.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await exportTunnelMonitoringToExcel(
                      project,
                      filteredDataForActiveTunnels,
                      computed.selectedEpoch?.id ?? ''
                    );
                    onNotify(res.message);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPdfReport}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <FileText className="w-4 h-4" />
                  <span>PDF Report</span>
                </button>
              </>
            )}
            {otherProjects.length > 0 && data.sections.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMoveTargetProjectId(otherProjects[0].id);
                  setShowMoveModal(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FolderInput className="w-4 h-4" />
                <span>Move</span>
              </button>
            )}
          </div>
        </div>

        {/* Epoch & Instrumentation Filter Bar */}
        {data.sections.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <span>Survey Epoch:</span>
                <select
                  value={computed.selectedEpoch?.id ?? ''}
                  onChange={(e) => setSelectedEpochId(e.target.value)}
                  className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono text-slate-900"
                >
                  {computed.sortedEpochs.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      {ep.label || formatDateTimeShort(ep.timestamp)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <span>Baseline:</span>
                <select
                  value={computed.baselineEpoch?.id ?? ''}
                  onChange={(e) => updateData({ baselineEpochId: e.target.value })}
                  className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono text-slate-900"
                >
                  {computed.sortedEpochs.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      {ep.label || formatDateTimeShort(ep.timestamp)}
                    </option>
                  ))}
                </select>
              </label>
              {data.tunnels.length > 1 && (
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <span>Show Tunnel Drawing:</span>
                  <select
                    value={
                      drawingTunnelFilter === 'all' ||
                      data.tunnels.some((t) => t.id === drawingTunnelFilter)
                        ? drawingTunnelFilter
                        : 'all'
                    }
                    onChange={(e) => setDrawingTunnelFilter(e.target.value)}
                    className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                  >
                    <option value="all">
                      Both / All Tunnels ({data.tunnels.length})
                    </option>
                    {data.tunnels.map((tube) => (
                      <option key={tube.id} value={tube.id}>
                        {tube.headerTitle || tube.name} Only
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {/* Dual Instrumentation Toggle: Both / Prisms Only / Tiltmeters Only */}
            {(hasPrisms || hasTiltmeters) && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
                {(
                  [
                    { id: 'both', label: 'Both (Prisms & Tilts)' },
                    { id: 'prisms', label: 'Prisms Only' },
                    { id: 'tiltmeters', label: 'Tiltmeters Only' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updateData({
                        instrumentationFilter: opt.id as TunnelInstrumentationFilter,
                      })
                    }
                    className={`min-h-[30px] rounded-md px-2.5 transition-colors ${
                      data.instrumentationFilter === opt.id
                        ? 'bg-white text-sky-900 shadow-2xs border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Empty State */}
      {data.sections.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-10 text-center space-y-4">
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            No Tunnel Sections Loaded Yet
          </h2>
          <p className="text-sm text-slate-600 max-w-xl mx-auto">
            Upload an Excel survey workbook (point IDs ending in <span className="font-mono">-A</span> through <span className="font-mono">-G</span> are auto-detected and placed onto tunnel or platform cross-sections), load the Northern Line sample dataset, or create sections manually.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleLoadSample}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Sparkles className="w-4 h-4" />
              <span>Load Northern Line Sample</span>
            </button>
            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <FileUp className="w-4 h-4 text-sky-700" />
              <span>Upload Tunnel Excel</span>
            </button>
            <button
              type="button"
              onClick={handleAddSection}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Plus className="w-4 h-4" />
              <span>Create Manual Section</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Workspace Sub-Tab Navigation */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
            {(
              [
                { id: 'overview_3d_2d', label: '3D & 2D Tunnel View' },
                { id: 'cross_section', label: 'Cross-Section & Setup' },
                { id: 'graphs', label: 'Convergence Graphs' },
                { id: 'data_alerts', label: 'Data, Alerts & Settings' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`min-h-[42px] rounded-lg px-2.5 text-xs sm:text-sm font-semibold transition-colors ${
                  subTab === tab.id
                    ? 'bg-sky-50 text-sky-900 border border-sky-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* TAB 1: 3D & 2D TUNNEL OVERVIEW */}
          {subTab === 'overview_3d_2d' && (
            <div className="space-y-4">
              {data.tunnels.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
                  <span className="text-xs font-semibold text-slate-700">
                    Drawing Bore Filter (3D &amp; 2D Plan):
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDrawingTunnelFilter('all')}
                      className={`min-h-[32px] rounded-lg border px-3 text-xs font-semibold transition-colors ${
                        drawingTunnelFilter === 'all' ||
                        !data.tunnels.some((t) => t.id === drawingTunnelFilter)
                          ? 'border-sky-600 bg-sky-50 text-sky-950'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Both / All ({data.tunnels.length})
                    </button>
                    {data.tunnels.map((tube) => {
                      const active = drawingTunnelFilter === tube.id;
                      return (
                        <button
                          key={tube.id}
                          type="button"
                          onClick={() => setDrawingTunnelFilter(tube.id)}
                          className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-sky-600 bg-sky-50 text-sky-950'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: tube.color || '#0284C7' }}
                          />
                          <span>{tube.headerTitle || tube.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <Tunnel3DViewer
                projectName={project.name}
                tunnels={data.tunnels}
                sectionStates={computed.sectionStates}
                visibleTunnelIds={visibleTunnelIds}
                onSelectTunnelFilter={(id) => setDrawingTunnelFilter(id)}
                selectedSectionId={activeSection?.id ?? null}
                onSelectSectionId={(secId) => {
                  setSelectedSectionId(secId);
                  setSelectedSlotId(null);
                  setSubTab('cross_section');
                }}
                instrumentationFilter={data.instrumentationFilter}
                epochLabel={
                  computed.selectedEpoch
                    ? computed.selectedEpoch.label ||
                      formatDateTimeShort(computed.selectedEpoch.timestamp)
                    : 'Base'
                }
                onExportPng={async (url) => {
                  const base64 = url.split(',')[1] || '';
                  const bin = atob(base64);
                  const bytes = new Uint8Array(bin.length);
                  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                  const res = await saveOrShareFile(
                    bytes,
                    `${project.name.replace(/[^a-z0-9]+/gi, '_')}_3D_Tunnel.png`,
                    'image/png',
                    { category: 'schematic', projectId: project.id, projectName: project.name }
                  );
                  onNotify(res.message);
                }}
                onRegisterCaptureFn={(fn) => {
                  capture3dRef.current = fn;
                }}
              />

              {/* Synchronized 2D Plan & Clickable Sections */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">
                      2D Tunnel Plan &amp; Clickable Sections ({visibleSectionStates.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Ordered spatially from survey coordinates (matching 3D Plan) · Click any marker to open its cross-section
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setPlan2dMode('strip')}
                        className={`min-h-[30px] rounded-md px-2.5 transition-colors ${
                          plan2dMode === 'strip'
                            ? 'bg-white text-sky-900 shadow-2xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Aligned Strip
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlan2dMode('top_map')}
                        className={`min-h-[30px] rounded-md px-2.5 transition-colors ${
                          plan2dMode === 'top_map'
                            ? 'bg-white text-sky-900 shadow-2xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        True 2D Plan (E/N)
                      </button>
                    </div>
                    {plan2dMode === 'strip' && (
                      <button
                        type="button"
                        onClick={() => setFlipPlanDirection((v) => !v)}
                        className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {flipPlanDirection ? 'Direction: Reversed ↔' : 'Flip L ↔ R'}
                      </button>
                    )}
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-4 w-1.5 rounded-full bg-green-600" />
                        <span>Full Section</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-2 w-1.5 rounded-xs bg-sky-600" />
                        <span>Track Prisms Only (F/G)</span>
                      </span>
                    </div>
                    {activeSection && (
                      <button
                        type="button"
                        onClick={() => setSubTab('cross_section')}
                        className="min-h-[36px] rounded-lg bg-sky-600 px-3.5 text-xs font-semibold text-white hover:bg-sky-700"
                      >
                        Open {activeSection.sectionCode} Cross-Section →
                      </button>
                    )}
                  </div>
                </div>

                {plan2dMode === 'strip' ? (
                  <div className="w-full overflow-x-auto pb-1">
                    {(() => {
                      const boreCoords = visibleSectionStates.map(
                        (s) => s.trackRef.alongBoreM
                      );
                      const minBore =
                        boreCoords.length > 0 ? Math.min(...boreCoords) : 0;
                      const maxBore =
                        boreCoords.length > 0 ? Math.max(...boreCoords) : 100;
                      const spanBore = Math.max(0.5, maxBore - minBore);
                      const maxSecsInTube = Math.max(
                        1,
                        ...visibleTunnels.map(
                          (tube) =>
                            visibleSectionStates.filter(
                              (s) => s.section.tunnelId === tube.id
                            ).length
                        )
                      );
                      const minGap = 114;
                      const svgW = Math.max(960, 190 + maxSecsInTube * minGap);
                      const leftPad = 115;
                      const rightPad = svgW - 75;
                      const trackSpanW = Math.max(200, rightPad - leftPad);
                      const rowPitch = 128;
                      const svgH = Math.max(
                        160,
                        48 + visibleTunnels.length * rowPitch
                      );

                      return (
                        <svg
                          viewBox={`0 0 ${svgW} ${svgH}`}
                          width={svgW}
                          height={svgH}
                          style={{ minWidth: '100%' }}
                          className="h-auto rounded-lg border border-slate-200 bg-slate-50"
                        >
                          {visibleTunnels.map((tube, tIdx) => {
                            const dirSign = flipPlanDirection ? -1 : 1;
                            const secs = visibleSectionStates
                              .filter((s) => s.section.tunnelId === tube.id)
                              .sort(
                                (a, b) =>
                                  (a.trackRef.alongBoreM - b.trackRef.alongBoreM) *
                                    dirSign ||
                                  (a.section.chainageM - b.section.chainageM) *
                                    dirSign ||
                                  a.section.sectionCode.localeCompare(
                                    b.section.sectionCode
                                  )
                              );
                            const rowY = 66 + tIdx * rowPitch;

                            // Position along bore by true spatial coordinate matching 3D Plan
                            const rawXs = secs.map((ss) => {
                              const norm =
                                secs.length === 1 || spanBore < 0.51
                                  ? 0.5
                                  : flipPlanDirection
                                  ? (maxBore - ss.trackRef.alongBoreM) / spanBore
                                  : (ss.trackRef.alongBoreM - minBore) / spanBore;
                              return leftPad + norm * trackSpanW;
                            });
                            const displayXs = [...rawXs];
                            for (let i = 1; i < displayXs.length; i++) {
                              if (displayXs[i] - displayXs[i - 1] < minGap) {
                                displayXs[i] = displayXs[i - 1] + minGap;
                              }
                            }
                            if (
                              displayXs.length > 0 &&
                              displayXs[displayXs.length - 1] > rightPad
                            ) {
                              displayXs[displayXs.length - 1] = rightPad;
                              for (let i = displayXs.length - 2; i >= 0; i--) {
                                if (displayXs[i + 1] - displayXs[i] < minGap) {
                                  displayXs[i] = displayXs[i + 1] - minGap;
                                }
                              }
                            }
                            for (let i = 0; i < displayXs.length; i++) {
                              displayXs[i] = Math.max(
                                85,
                                Math.min(rightPad, displayXs[i])
                              );
                            }

                            return (
                              <g key={tube.id}>
                                <text
                                  x={18}
                                  y={rowY - 32}
                                  fontSize="13"
                                  fontWeight="700"
                                  fill="#0F172A"
                                >
                                  {tube.headerTitle || tube.name} ({secs.length}{' '}
                                  sections)
                                </text>
                                <line
                                  x1={70}
                                  y1={rowY}
                                  x2={svgW - 40}
                                  y2={rowY}
                                  stroke={tube.color || '#0284C7'}
                                  strokeWidth="22"
                                  strokeLinecap="round"
                                  opacity="0.16"
                                />
                                <line
                                  x1={70}
                                  y1={rowY}
                                  x2={svgW - 40}
                                  y2={rowY}
                                  stroke={tube.color || '#0284C7'}
                                  strokeWidth="2"
                                  strokeDasharray="8 6"
                                />

                                {secs.map((ss, idx) => {
                                  const rawX = rawXs[idx];
                                  const x = displayXs[idx];
                                  const isSel =
                                    ss.section.id === activeSection?.id;
                                  const shifted = Math.abs(x - rawX) > 4;
                                  const isFull = ss.sectionKind === 'full';
                                  const typeTag = isFull
                                    ? ss.section.profileType === 'tunnel'
                                      ? 'Full'
                                      : ss.section.profileType === 'platform_left'
                                      ? 'Plat-L'
                                      : 'Plat-R'
                                    : 'Track F/G';
                                  const dispStr =
                                    ss.maxSectionDispMm !== null
                                      ? `${ss.maxSectionDispMm.toFixed(1)}mm`
                                      : '—';

                                  return (
                                    <g key={ss.section.id}>
                                      {shifted && (
                                        <g opacity="0.65">
                                          <circle
                                            cx={rawX}
                                            cy={rowY}
                                            r={3}
                                            fill={tube.color || '#0284C7'}
                                          />
                                          <line
                                            x1={rawX}
                                            y1={rowY}
                                            x2={x}
                                            y2={rowY}
                                            stroke={tube.color || '#0284C7'}
                                            strokeWidth="1.2"
                                            strokeDasharray="2 2"
                                          />
                                        </g>
                                      )}
                                      <g
                                        transform={`translate(${x}, ${rowY})`}
                                        className="cursor-pointer"
                                        onClick={() => {
                                          setSelectedSectionId(ss.section.id);
                                          setSelectedSlotId(null);
                                          setSubTab('cross_section');
                                        }}
                                      >
                                        {isFull ? (
                                          <>
                                            {isSel && (
                                              <rect
                                                x={-8}
                                                y={-28}
                                                width={16}
                                                height={56}
                                                rx="5"
                                                fill="none"
                                                stroke="#0284C7"
                                                strokeWidth={2.5}
                                              />
                                            )}
                                            <line
                                              x1={0}
                                              y1={-25}
                                              x2={0}
                                              y2={25}
                                              stroke="#16A34A"
                                              strokeWidth={6}
                                              strokeLinecap="round"
                                            />
                                            <line
                                              x1={-5}
                                              y1={-25}
                                              x2={5}
                                              y2={-25}
                                              stroke="#16A34A"
                                              strokeWidth={2.5}
                                              strokeLinecap="round"
                                            />
                                            <line
                                              x1={-5}
                                              y1={25}
                                              x2={5}
                                              y2={25}
                                              stroke="#16A34A"
                                              strokeWidth={2.5}
                                              strokeLinecap="round"
                                            />
                                            {ss.worstAlert.severityIndex > 0 && (
                                              <circle
                                                cx={0}
                                                cy={-28}
                                                r={4.5}
                                                fill={ss.worstAlert.color}
                                                stroke="#0F172A"
                                                strokeWidth={1.2}
                                              />
                                            )}
                                          </>
                                        ) : (
                                          <>
                                            {isSel && (
                                              <rect
                                                x={-9}
                                                y={-13}
                                                width={18}
                                                height={26}
                                                rx="4"
                                                fill="none"
                                                stroke="#0284C7"
                                                strokeWidth={2}
                                              />
                                            )}
                                            <line
                                              x1={0}
                                              y1={-9}
                                              x2={0}
                                              y2={9}
                                              stroke={
                                                ss.worstAlert.severityIndex > 0
                                                  ? ss.worstAlert.color
                                                  : '#0284C7'
                                              }
                                              strokeWidth={3.5}
                                              strokeLinecap="round"
                                            />
                                            <circle
                                              cx={0}
                                              cy={-7}
                                              r={3.2}
                                              fill={
                                                ss.worstAlert.severityIndex > 0
                                                  ? ss.worstAlert.color
                                                  : '#0284C7'
                                              }
                                              stroke="#FFFFFF"
                                              strokeWidth={1}
                                            />
                                            <circle
                                              cx={0}
                                              cy={7}
                                              r={3.2}
                                              fill={
                                                ss.worstAlert.severityIndex > 0
                                                  ? ss.worstAlert.color
                                                  : '#0284C7'
                                              }
                                              stroke="#FFFFFF"
                                              strokeWidth={1}
                                            />
                                          </>
                                        )}

                                        <rect
                                          x={-51}
                                          y={29}
                                          width={102}
                                          height={31}
                                          rx="4"
                                          fill="#FFFFFF"
                                          stroke={isSel ? '#0284C7' : '#E2E8F0'}
                                          strokeWidth={isSel ? 1.5 : 1}
                                          opacity="0.96"
                                        />
                                        <text
                                          x={0}
                                          y={42}
                                          textAnchor="middle"
                                          fontSize="11"
                                          fontWeight="700"
                                          fill="#0F172A"
                                        >
                                          {ss.section.sectionCode}
                                        </text>
                                        <text
                                          x={0}
                                          y={55}
                                          textAnchor="middle"
                                          fontSize="9.5"
                                          fill="#475569"
                                          fontFamily="Consolas, monospace"
                                        >
                                          {typeTag} · {dispStr}
                                        </text>
                                      </g>
                                    </g>
                                  );
                                })}
                              </g>
                            );
                          })}
                        </svg>
                      );
                    })()}
                  </div>
                ) : (
                  /* True 2D Easting / Northing Plan View matching 3D Top Plan */
                  <div className="w-full overflow-x-auto">
                    {(() => {
                      const W = 960;
                      const H = 480;
                      const pad = 76;
                      const xs = visibleSectionStates.map((s) => s.trackRef.x);
                      const zs = visibleSectionStates.map((s) => s.trackRef.z);
                      const minX = xs.length ? Math.min(...xs) : -10;
                      const maxX = xs.length ? Math.max(...xs) : 10;
                      const minZ = zs.length ? Math.min(...zs) : -10;
                      const maxZ = zs.length ? Math.max(...zs) : 10;
                      const spanX = Math.max(8, maxX - minX);
                      const spanZ = Math.max(8, maxZ - minZ);
                      const scale = Math.min(
                        (W - pad * 2) / spanX,
                        (H - pad * 2) / spanZ
                      );
                      const cxW = (minX + maxX) / 2;
                      const czW = (minZ + maxZ) / 2;
                      const toPx = (wx: number, wz: number) => ({
                        x: W / 2 + (wx - cxW) * scale,
                        y: H / 2 + (wz - czW) * scale,
                      });

                      // Precompute non-overlapping label positions across all bores
                      const labelPosById = new Map<string, { lx: number; ly: number }>();
                      const allLabels: Array<{ id: string; lx: number; ly: number }> = [];
                      for (const tube of visibleTunnels) {
                        const secs = visibleSectionStates
                          .filter((s) => s.section.tunnelId === tube.id)
                          .sort(
                            (a, b) =>
                              a.trackRef.alongBoreM - b.trackRef.alongBoreM ||
                              a.section.chainageM - b.section.chainageM
                          );
                        secs.forEach((ss, idx) => {
                          const p = toPx(ss.trackRef.x, ss.trackRef.z);
                          const yaw = ss.trackRef.yawRad;
                          const nx = Math.cos(yaw);
                          const ny = -Math.sin(yaw);
                          const lblSide = idx % 2 === 0 ? 1 : -1;
                          const dist = ss.sectionKind === 'full' ? 54 : 38;
                          allLabels.push({
                            id: ss.section.id,
                            lx: Math.max(50, Math.min(W - 50, p.x + nx * dist * lblSide)),
                            ly: Math.max(20, Math.min(H - 20, p.y + ny * dist * lblSide)),
                          });
                        });
                      }
                      for (let pass = 0; pass < 16; pass++) {
                        for (let i = 0; i < allLabels.length; i++) {
                          for (let j = i + 1; j < allLabels.length; j++) {
                            const a = allLabels[i];
                            const b = allLabels[j];
                            const dx = b.lx - a.lx;
                            const dy = b.ly - a.ly;
                            const minW = 88;
                            const minH = 26;
                            if (Math.abs(dx) < minW && Math.abs(dy) < minH) {
                              const pushY = (minH - Math.abs(dy)) * 0.55;
                              const pushX = (minW - Math.abs(dx)) * 0.25;
                              const sy = dy >= 0 ? 1 : -1;
                              const sx = dx >= 0 ? 1 : -1;
                              a.ly = Math.max(20, Math.min(H - 20, a.ly - sy * pushY));
                              b.ly = Math.max(20, Math.min(H - 20, b.ly + sy * pushY));
                              a.lx = Math.max(50, Math.min(W - 50, a.lx - sx * pushX));
                              b.lx = Math.max(50, Math.min(W - 50, b.lx + sx * pushX));
                            }
                          }
                        }
                      }
                      for (const l of allLabels) {
                        labelPosById.set(l.id, { lx: l.lx, ly: l.ly });
                      }

                      return (
                        <svg
                          viewBox={`0 0 ${W} ${H}`}
                          className="w-full h-auto rounded-lg border border-slate-200 bg-slate-50"
                        >
                          {/* North Arrow */}
                          <g transform="translate(918, 42)">
                            <circle
                              r={20}
                              fill="#FFFFFF"
                              stroke="#CBD5E1"
                              strokeWidth="1.2"
                            />
                            <path
                              d="M 0 -13 L 5 5 L 0 1 L -5 5 Z"
                              fill="#0F172A"
                            />
                            <text
                              x={0}
                              y={16}
                              textAnchor="middle"
                              fontSize="9"
                              fontWeight="700"
                              fill="#334155"
                            >
                              N
                            </text>
                          </g>

                          {visibleTunnels.map((tube) => {
                            const secs = visibleSectionStates
                              .filter((s) => s.section.tunnelId === tube.id)
                              .sort(
                                (a, b) =>
                                  a.trackRef.alongBoreM - b.trackRef.alongBoreM ||
                                  a.section.chainageM - b.section.chainageM
                              );
                            const pts = secs.map((s) =>
                              toPx(s.trackRef.x, s.trackRef.z)
                            );
                            const polyStr = pts
                              .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                              .join(' ');

                            return (
                              <g key={tube.id}>
                                {pts.length >= 2 && (
                                  <>
                                    <polyline
                                      points={polyStr}
                                      fill="none"
                                      stroke={tube.color || '#0284C7'}
                                      strokeWidth="16"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      opacity="0.16"
                                    />
                                    <polyline
                                      points={polyStr}
                                      fill="none"
                                      stroke={tube.color || '#0284C7'}
                                      strokeWidth="2.5"
                                      strokeDasharray="7 5"
                                    />
                                  </>
                                )}
                                {secs.map((ss, idx) => {
                                  const p = pts[idx];
                                  const isSel =
                                    ss.section.id === activeSection?.id;
                                  const isFull = ss.sectionKind === 'full';
                                  const yaw = ss.trackRef.yawRad;
                                  const nx = Math.cos(yaw);
                                  const ny = -Math.sin(yaw);
                                  const halfLen = isFull ? 20 : 8;
                                  const lPos = labelPosById.get(ss.section.id) ?? {
                                    lx: p.x,
                                    ly: p.y - 28,
                                  };
                                  const { lx, ly } = lPos;
                                  return (
                                    <g
                                      key={ss.section.id}
                                      className="cursor-pointer"
                                      onClick={() => {
                                        setSelectedSectionId(ss.section.id);
                                        setSelectedSlotId(null);
                                        setSubTab('cross_section');
                                      }}
                                    >
                                      <line
                                        x1={p.x - nx * halfLen}
                                        y1={p.y - ny * halfLen}
                                        x2={p.x + nx * halfLen}
                                        y2={p.y + ny * halfLen}
                                        stroke={
                                          isFull
                                            ? '#16A34A'
                                            : ss.worstAlert.severityIndex > 0
                                            ? ss.worstAlert.color
                                            : '#0284C7'
                                        }
                                        strokeWidth={isFull ? 5.5 : 3.5}
                                        strokeLinecap="round"
                                      />
                                      {isSel && (
                                        <circle
                                          cx={p.x}
                                          cy={p.y}
                                          r={isFull ? 14 : 9}
                                          fill="none"
                                          stroke="#0284C7"
                                          strokeWidth="2.2"
                                        />
                                      )}
                                      <line
                                        x1={p.x}
                                        y1={p.y}
                                        x2={lx}
                                        y2={ly}
                                        stroke="#94A3B8"
                                        strokeWidth="1"
                                        strokeDasharray="2 2"
                                      />
                                      <rect
                                        x={lx - 42}
                                        y={ly - 12}
                                        width={84}
                                        height={24}
                                        rx="4"
                                        fill="#FFFFFF"
                                        stroke={
                                          isSel
                                            ? '#0284C7'
                                            : ss.worstAlert.color
                                        }
                                        strokeWidth={isSel ? 1.8 : 1.1}
                                      />
                                      <text
                                        x={lx}
                                        y={ly + 3}
                                        textAnchor="middle"
                                        fontSize="10.5"
                                        fontWeight="700"
                                        fill="#0F172A"
                                      >
                                        {ss.section.sectionCode}
                                      </text>
                                    </g>
                                  );
                                })}
                              </g>
                            );
                          })}
                        </svg>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: SECTION CROSS-SECTION & SETUP */}
          {subTab === 'cross_section' && activeSection && activeSectionState && (
            <div className="space-y-4">
              {/* Section Switcher Strip */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {visibleSectionStates.map((ss) => {
                      const isSel = ss.section.id === activeSection.id;
                      return (
                        <button
                          key={ss.section.id}
                          type="button"
                          onClick={() => {
                            setSelectedSectionId(ss.section.id);
                            setSelectedSlotId(null);
                          }}
                          className={`inline-flex min-h-[36px] items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                            isSel
                              ? 'border-sky-600 bg-sky-50 text-sky-950'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: ss.worstAlert.color }}
                          />
                          <span>{ss.section.sectionCode}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={handleAddSection}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-dashed border-slate-300 px-3 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Section</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadActiveSketchPng}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Camera className="w-4 h-4 text-sky-700" />
                    <span>Download Sketch PNG</span>
                  </button>
                </div>

                {/* Section & Editable Tunnel Header Controls */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                  {data.tunnels.length > 1 && (
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                        Tunnel Bore (Separate Object)
                      </label>
                      <select
                        value={activeSection.tunnelId}
                        onChange={(e) => {
                          const nextTunnelId = e.target.value;
                          const slotInstIds = new Set(
                            activeSection.slots
                              .map((s) => s.instrumentId)
                              .filter((id): id is string => Boolean(id))
                          );
                          updateData({
                            sections: data.sections.map((sec) =>
                              sec.id === activeSection.id
                                ? { ...sec, tunnelId: nextTunnelId }
                                : sec
                            ),
                            instruments: data.instruments.map((inst) =>
                              inst.sectionId === activeSection.id ||
                              slotInstIds.has(inst.id)
                                ? { ...inst, tunnelId: nextTunnelId }
                                : inst
                            ),
                          });
                        }}
                        className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                      >
                        {data.tunnels.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.headerTitle || t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                      Tunnel Sketch Header
                    </label>
                    {activeTunnel && editingTunnelHeaderId === activeTunnel.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={editingTunnelHeaderText}
                          onChange={(e) => setEditingTunnelHeaderText(e.target.value)}
                          className="w-full min-h-[36px] rounded-lg border border-sky-500 px-2.5 text-xs font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveTunnelHeader(activeTunnel.id)}
                          className="min-h-[36px] px-2.5 rounded-lg bg-sky-600 text-white"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <div className="flex-1 min-h-[36px] flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-900 truncate">
                          {activeTunnel?.headerTitle || activeTunnel?.name || 'Tunnel'}
                        </div>
                        {activeTunnel && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTunnelHeaderId(activeTunnel.id);
                              setEditingTunnelHeaderText(
                                activeTunnel.headerTitle || activeTunnel.name
                              );
                            }}
                            title="Edit Tunnel Header"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                      Profile Type (Tunnel / Platform Side)
                    </label>
                    <select
                      value={activeSection.profileType}
                      onChange={(e) =>
                        handleChangeProfileType(
                          activeSection,
                          e.target.value as TunnelProfileType
                        )
                      }
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="tunnel">Running Tunnel (Track Centered)</option>
                      <option value="platform_left">Platform — Left Side (Track Right)</option>
                      <option value="platform_right">Platform — Right Side (Track Left)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                      Profile Direction (Side A)
                    </label>
                    <select
                      value={activeSection.sideADirection ?? 'left'}
                      onChange={(e) =>
                        handleChangeSideADirection(
                          activeSection,
                          e.target.value as 'left' | 'right'
                        )
                      }
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="left">A on Left Wall (A → E Left-to-Right)</option>
                      <option value="right">A on Right Wall (A → E Right-to-Left)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                      Chainage Subtitle
                    </label>
                    <input
                      type="text"
                      value={activeSection.chainageLabel}
                      onChange={(e) =>
                        handleUpdateSection(activeSection.id, (sec) => ({
                          ...sec,
                          chainageLabel: e.target.value,
                        }))
                      }
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 text-xs font-medium text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                      View Direction
                    </label>
                    <input
                      type="text"
                      value={activeSection.viewDirection}
                      onChange={(e) =>
                        handleUpdateSection(activeSection.id, (sec) => ({
                          ...sec,
                          viewDirection: e.target.value,
                        }))
                      }
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 text-xs font-medium text-slate-900"
                    />
                  </div>
                </div>

                {/* Manual Placement & Sketch Overlays Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPlaceMode((m) => (m === 'prism' ? null : 'prism'))
                      }
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                        placeMode === 'prism'
                          ? 'border-rose-600 bg-rose-50 text-rose-900'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <CircleDot className="w-4 h-4 text-rose-600" />
                      <span>
                        {placeMode === 'prism'
                          ? 'Click on Sketch to Place Prism...'
                          : '+ Place Prism Icon'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setPlaceMode((m) =>
                          m === 'tiltmeter' ? null : 'tiltmeter'
                        )
                      }
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                        placeMode === 'tiltmeter'
                          ? 'border-sky-600 bg-sky-50 text-sky-900'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <Square className="w-4 h-4 text-sky-700" />
                      <span>
                        {placeMode === 'tiltmeter'
                          ? 'Click on Sketch to Place Tiltmeter...'
                          : '+ Place Tiltmeter Icon'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleAutoPlaceByDirection}
                      title="Places standard A–G prism ring slots in your chosen Left/Right direction when points lack coordinates or -A..-G names"
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                    >
                      <Crosshair className="w-4 h-4 text-sky-700" />
                      <span>
                        Auto-Place A–G ({(activeSection.sideADirection ?? 'left') === 'left' ? 'A Left' : 'A Right'})
                      </span>
                    </button>

                    {placeMode && (
                      <button
                        type="button"
                        onClick={() => setPlaceMode(null)}
                        className="text-xs font-semibold text-slate-500 hover:text-slate-900 px-2"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-700">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.showDeltaValuesOnSketch}
                        onChange={(e) =>
                          updateData({ showDeltaValuesOnSketch: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-slate-300 text-sky-600"
                      />
                      <span>Show Diff to Base</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.showConvergenceBoxesOnSketch}
                        onChange={(e) =>
                          updateData({
                            showConvergenceBoxesOnSketch: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-slate-300 text-sky-600"
                      />
                      <span>Show Convergence Boxes</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Cross-Section Canvas + Filtered Assignment Side Panel */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                <div className="xl:col-span-8">
                  <TunnelCrossSectionSvg
                    svgId="tunnel-active-cross-section-svg"
                    section={activeSection}
                    tunnel={activeTunnel}
                    instrumentStatusById={computed.instrumentStatusById}
                    chordDeltas={activeSectionState.chordDeltas}
                    instrumentationFilter={data.instrumentationFilter}
                    showDeltaValues={data.showDeltaValuesOnSketch}
                    showConvergenceBoxes={data.showConvergenceBoxesOnSketch}
                    selectedSlotId={selectedSlotId}
                    placeMode={placeMode}
                    logoDataUrl={activeLogoSrc}
                    onSelectSlot={(slotId) => {
                      setSelectedSlotId(slotId);
                      setPlaceMode(null);
                    }}
                    onPlaceSlotAt={handlePlaceSlotAt}
                    onMoveSlot={handleMoveSlot}
                  />
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Tip: Drag any Prism (circle target) or Tiltmeter (MEMS rectangle) icon on the sketch to reposition it. Click an icon to assign or swap its instrument.
                  </p>
                </div>

                {/* Right Column: Filtered Instrument Picker & Convergence Builder */}
                <div className="xl:col-span-4 space-y-4">
                  {/* Filtered Assignment Panel */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        {selectedSlot
                          ? selectedSlot.instrumentType === 'prism'
                            ? 'Assign Prism Icon (Prisms Only)'
                            : 'Assign Tiltmeter Icon (Tiltmeters Only)'
                          : 'Click an Icon on Sketch to Assign'}
                      </h3>
                      {selectedSlot && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSlot(selectedSlot.id)}
                          title="Remove icon from sketch"
                          className="text-xs font-semibold text-rose-600 hover:text-rose-800 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    {!selectedSlot ? (
                      <p className="text-xs text-slate-600">
                        Place a Prism or Tiltmeter icon on the cross-section sketch, or click any existing icon to assign an instrument grouped by tunnel.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-700">
                              Icon Type:
                            </span>
                            <span className="font-bold text-slate-900">
                              {selectedSlot.instrumentType === 'prism'
                                ? 'Prism Target'
                                : 'MEMS Tiltmeter'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-700">
                              Assigned Point:
                            </span>
                            <span className="font-mono font-bold text-sky-800">
                              {selectedSlot.instrumentId
                                ? data.instruments.find(
                                    (i) => i.id === selectedSlot.instrumentId
                                  )?.pointId ?? '—'
                                : 'Unassigned'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <span className="font-semibold text-slate-700">
                              Role:
                            </span>
                            <select
                              value={selectedSlot.role ?? 'CUSTOM'}
                              onChange={(e) => {
                                const role = e.target.value as TunnelSectionRole;
                                handleUpdateSection(activeSection.id, (sec) => ({
                                  ...sec,
                                  slots: sec.slots.map((s) =>
                                    s.id === selectedSlot.id ? { ...s, role } : s
                                  ),
                                }));
                              }}
                              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-mono"
                            >
                              {(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'CUSTOM'] as const).map(
                                (r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                )
                              )}
                            </select>
                          </div>
                        </div>

                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={hideAlreadyAssigned}
                            onChange={(e) =>
                              setHideAlreadyAssigned(e.target.checked)
                            }
                            className="h-4 w-4 rounded border-slate-300 text-sky-600"
                          />
                          <span>
                            {selectedSlot.instrumentType === 'prism'
                              ? 'Hide already assigned prisms'
                              : 'Hide already assigned tiltmeters'}
                          </span>
                        </label>

                        {selectedSlot.instrumentId && (
                          <button
                            type="button"
                            onClick={() => handleAssignInstrumentToSlot(undefined)}
                            className="w-full min-h-[34px] rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Clear Assignment
                          </button>
                        )}

                        <div className="max-h-[260px] overflow-y-auto space-y-2.5 pr-1">
                          {groupedPickerInstruments.length === 0 ? (
                            <p className="text-xs text-slate-500 py-2">
                              No unassigned{' '}
                              {selectedSlot.instrumentType === 'prism'
                                ? 'prisms'
                                : 'tiltmeters'}{' '}
                              available. Uncheck "Hide already assigned" or add one in Data &amp; Alerts.
                            </p>
                          ) : (
                            groupedPickerInstruments.map((grp) => (
                              <div key={grp.tunnelId} className="space-y-1">
                                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1">
                                  {grp.tunnelName}
                                </div>
                                <div className="space-y-1">
                                  {grp.items.map((inst) => {
                                    const isCurrent =
                                      inst.id === selectedSlot.instrumentId;
                                    const isElsewhere =
                                      assignedInstrumentIds.has(inst.id) &&
                                      !isCurrent;
                                    return (
                                      <button
                                        key={inst.id}
                                        type="button"
                                        onClick={() =>
                                          handleAssignInstrumentToSlot(inst.id)
                                        }
                                        className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                                          isCurrent
                                            ? 'border-sky-600 bg-sky-50 font-bold text-sky-950'
                                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                                        }`}
                                      >
                                        <span className="font-mono font-semibold">
                                          {inst.pointId}
                                        </span>
                                        <span className="text-[11px] text-slate-500">
                                          {isCurrent
                                            ? 'Assigned here'
                                            : isElsewhere
                                            ? 'Re-assign'
                                            : 'Available'}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Convergence Chords & Cant Summary */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                    <h3 className="text-sm font-bold text-slate-900">
                      Convergence &amp; Track Cant ({activeSectionState.chordDeltas.length})
                    </h3>
                    <div className="space-y-1.5 max-h-[220px] overflow-y-auto">
                      {activeSectionState.chordDeltas.map((c) => (
                        <div
                          key={c.chord.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              {c.chord.label}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 truncate">
                              {c.fromPointId} → {c.toPointId} ({c.chord.mode})
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className="rounded px-1.5 py-0.5 font-mono tabular-nums font-bold text-slate-950"
                              style={{ backgroundColor: c.alert.color + '33' }}
                            >
                              {c.deltaMm !== null ? `${c.deltaMm.toFixed(2)} mm` : '—'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateSection(activeSection.id, (sec) => ({
                                  ...sec,
                                  chords: sec.chords.filter(
                                    (x) => x.id !== c.chord.id
                                  ),
                                }))
                              }
                              className="text-slate-400 hover:text-rose-600"
                              aria-label={`Delete chord ${c.chord.label}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Add Convergence Chord */}
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                        Add Convergence / Cant Chord
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={newChordFromId}
                          onChange={(e) => setNewChordFromId(e.target.value)}
                          className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs"
                        >
                          <option value="">From Prism...</option>
                          {activeSection.slots
                            .filter((s) => s.instrumentType === 'prism')
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label || s.role || s.id}
                              </option>
                            ))}
                        </select>
                        <select
                          value={newChordToId}
                          onChange={(e) => setNewChordToId(e.target.value)}
                          className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs"
                        >
                          <option value="">To Prism...</option>
                          {activeSection.slots
                            .filter((s) => s.instrumentType === 'prism')
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label || s.role || s.id}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={newChordMode}
                          onChange={(e) =>
                            setNewChordMode(
                              e.target.value as TunnelConvergenceChord['mode']
                            )
                          }
                          className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs"
                        >
                          <option value="diffX">Horizontal DiffX</option>
                          <option value="chord3d">3D Chord Length</option>
                          <option value="diffZ">Vertical DiffZ</option>
                          <option value="cant">Track Cant (ΔZ)</option>
                        </select>
                        <input
                          type="text"
                          value={newChordLabel}
                          onChange={(e) => setNewChordLabel(e.target.value)}
                          placeholder="Label (optional)"
                          className="min-h-[34px] rounded-lg border border-slate-300 px-2 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleAddChord}
                        className="w-full min-h-[36px] rounded-lg bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        + Add Chord
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: CONVERGENCE & MOVEMENT GRAPHS */}
          {subTab === 'graphs' && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <span>Tunnel:</span>
                    <select
                      value={activeGraphTunnel?.id ?? ''}
                      onChange={(e) => {
                        setGraphTunnelId(e.target.value);
                        if (visibleTunnels.length === 1) {
                          setDrawingTunnelFilter(e.target.value);
                        }
                      }}
                      className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                    >
                      {data.tunnels.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.headerTitle || t.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <span>Metric:</span>
                    <select
                      value={graphMetric}
                      onChange={(e) =>
                        setGraphMetric(
                          e.target.value as 'prism_xyz' | 'convergence' | 'tiltmeter'
                        )
                      }
                      className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                    >
                      <option value="convergence">Convergence &amp; Cant Chords (mm)</option>
                      <option value="prism_xyz">Prism Displacements (mm)</option>
                      <option value="tiltmeter">Tiltmeter Movement (Eq. mm)</option>
                    </select>
                  </label>

                  {graphMetric === 'prism_xyz' && (
                    <select
                      value={graphAxis}
                      onChange={(e) =>
                        setGraphAxis(e.target.value as 'disp3d' | 'dx' | 'dy' | 'dz')
                      }
                      className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                    >
                      <option value="dz">ΔZ (Vertical mm)</option>
                      <option value="dx">ΔX (Lateral mm)</option>
                      <option value="dy">ΔY (Longitudinal mm)</option>
                      <option value="disp3d">3D Resultant (mm)</option>
                    </select>
                  )}
                </div>

                {activeLogoSrc && (
                  <img
                    src={activeLogoSrc}
                    alt="Company logo"
                    className="h-9 max-w-[140px] object-contain"
                  />
                )}
              </div>

              {/* Editable Tunnel Header Banner on Graph */}
              <div className="text-center space-y-0.5">
                <div className="text-base sm:text-lg font-bold text-sky-950 underline">
                  {activeGraphTunnel?.headerTitle || activeGraphTunnel?.name || 'Tunnel'}
                </div>
                <div className="text-xs text-slate-500">
                  {graphMetric === 'convergence'
                    ? 'Tunnel Convergence & Track Cant vs Baseline (mm · +ve expansion, -ve contraction)'
                    : graphMetric === 'tiltmeter'
                    ? 'MEMS Tiltmeter Equivalent Displacement vs Baseline (mm)'
                    : `Prism Displacement (${graphAxis.toUpperCase()}) vs Baseline (mm)`}
                </div>
              </div>

              {computed.sortedEpochs.length < 2 || graphSeries.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Need at least 2 survey epochs and matching instruments/chords to plot trends.
                </div>
              ) : (
                (() => {
                  const vals = graphSeries.flatMap((s) =>
                    s.points.map((p) => p.value).filter((v): v is number => v !== null)
                  );
                  const minV = Math.min(-3, ...(vals.length ? vals : [0]));
                  const maxV = Math.max(3, ...(vals.length ? vals : [0]));
                  const spanV = Math.max(2, maxV - minV);
                  const padL = 62;
                  const padR = 24;
                  const padT = 20;
                  const padB = 46;
                  const W = 900;
                  const H = 360;
                  const plotW = W - padL - padR;
                  const plotH = H - padT - padB;
                  const epCount = computed.sortedEpochs.length;
                  const xFor = (idx: number) =>
                    padL + (epCount === 1 ? plotW / 2 : (idx / (epCount - 1)) * plotW);
                  const yFor = (v: number) =>
                    padT + ((maxV - v) / spanV) * plotH;

                  return (
                    <div className="space-y-3">
                      <svg
                        viewBox={`0 0 ${W} ${H}`}
                        className="w-full h-auto rounded-lg border border-slate-200 bg-white"
                      >
                        {/* Zero reference line */}
                        <line
                          x1={padL}
                          y1={yFor(0)}
                          x2={W - padR}
                          y2={yFor(0)}
                          stroke="#94A3B8"
                          strokeWidth="1.2"
                        />

                        {/* Trigger threshold dashed lines */}
                        {data.alerts
                          .filter((a) => a.thresholdMm > 0)
                          .map((al) => (
                            <g key={al.id}>
                              {[al.thresholdMm, -al.thresholdMm].map((tv) =>
                                tv >= minV && tv <= maxV ? (
                                  <line
                                    key={tv}
                                    x1={padL}
                                    y1={yFor(tv)}
                                    x2={W - padR}
                                    y2={yFor(tv)}
                                    stroke={al.color}
                                    strokeWidth="1.3"
                                    strokeDasharray="5 4"
                                  />
                                ) : null
                              )}
                            </g>
                          ))}

                        {/* Horizontal grid lines */}
                        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                          const v = maxV - t * spanV;
                          const yy = yFor(v);
                          return (
                            <g key={t}>
                              <line
                                x1={padL}
                                y1={yy}
                                x2={W - padR}
                                y2={yy}
                                stroke="#E2E8F0"
                                strokeWidth="1"
                              />
                              <text
                                x={padL - 8}
                                y={yy + 4}
                                textAnchor="end"
                                fontSize="11"
                                fill="#475569"
                                fontFamily="Consolas, monospace"
                              >
                                {v.toFixed(1)}
                              </text>
                            </g>
                          );
                        })}

                        {/* Series polylines & points */}
                        {graphSeries.map((ser) => {
                          const valid = ser.points.filter((p) => p.value !== null);
                          if (valid.length === 0) return null;
                          const dStr = valid
                            .map(
                              (p, idx) =>
                                `${idx === 0 ? 'M' : 'L'} ${xFor(p.epochIdx)} ${yFor(
                                  p.value as number
                                )}`
                            )
                            .join(' ');
                          return (
                            <g key={ser.id}>
                              <path
                                d={dStr}
                                fill="none"
                                stroke={ser.color}
                                strokeWidth="2.2"
                              />
                              {valid.map((p) => (
                                <circle
                                  key={p.epochIdx}
                                  cx={xFor(p.epochIdx)}
                                  cy={yFor(p.value as number)}
                                  r={3.5}
                                  fill={ser.color}
                                  stroke="#FFFFFF"
                                  strokeWidth="1"
                                />
                              ))}
                            </g>
                          );
                        })}

                        {/* Epoch X-axis labels */}
                        {computed.sortedEpochs.map((ep, idx) => (
                          <text
                            key={ep.id}
                            x={xFor(idx)}
                            y={H - 16}
                            textAnchor="middle"
                            fontSize="11"
                            fill="#334155"
                          >
                            {ep.label || formatDateTimeShort(ep.timestamp)}
                          </text>
                        ))}
                      </svg>

                      <div className="flex flex-wrap gap-2">
                        {graphSeries.map((ser) => (
                          <span
                            key={ser.id}
                            className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-mono text-slate-800"
                          >
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: ser.color }}
                            />
                            {ser.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()
              )}
            </div>
          )}

          {/* TAB 4: DATA, ALERTS & SETTINGS */}
          {subTab === 'data_alerts' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Tunnels & Headers Manager */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    Tunnel Bores &amp; Sketch Headers
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      const created: TunnelTube = {
                        id: `tun-${crypto.randomUUID().slice(0, 8)}`,
                        name: `Tunnel ${data.tunnels.length + 1}`,
                        headerTitle: `Tunnel ${data.tunnels.length + 1}`,
                        defaultViewDirection: 'Viewed Looking South',
                        color:
                          TUNNEL_TUBE_COLORS[
                            data.tunnels.length % TUNNEL_TUBE_COLORS.length
                          ],
                      };
                      updateData({ tunnels: [...data.tunnels, created] });
                    }}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Tunnel</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {data.tunnels.map((t) => (
                    <div
                      key={t.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500">
                            Tunnel Short Name
                          </label>
                          <input
                            type="text"
                            value={t.name}
                            onChange={(e) =>
                              updateData({
                                tunnels: data.tunnels.map((x) =>
                                  x.id === t.id ? { ...x, name: e.target.value } : x
                                ),
                              })
                            }
                            className="w-full min-h-[34px] rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500">
                            Sketch &amp; Graph Header Title
                          </label>
                          <input
                            type="text"
                            value={t.headerTitle}
                            onChange={(e) =>
                              updateData({
                                tunnels: data.tunnels.map((x) =>
                                  x.id === t.id
                                    ? { ...x, headerTitle: e.target.value }
                                    : x
                                ),
                              })
                            }
                            className="w-full min-h-[34px] rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Alert Thresholds & Company Logo */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                <div className="space-y-2.5">
                  <h3 className="text-sm font-bold text-slate-900">
                    Alert Thresholds (Sketch Icon &amp; Box Colours)
                  </h3>
                  {data.alerts.map((al) => (
                    <div
                      key={al.id}
                      className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 p-2 text-xs"
                    >
                      <input
                        type="color"
                        value={al.color}
                        onChange={(e) =>
                          updateData({
                            alerts: data.alerts.map((x) =>
                              x.id === al.id ? { ...x, color: e.target.value } : x
                            ),
                          })
                        }
                        className="col-span-2 h-8 w-full rounded border border-slate-300 cursor-pointer"
                      />
                      <input
                        type="text"
                        value={al.label}
                        onChange={(e) =>
                          updateData({
                            alerts: data.alerts.map((x) =>
                              x.id === al.id ? { ...x, label: e.target.value } : x
                            ),
                          })
                        }
                        className="col-span-4 min-h-[32px] rounded border border-slate-300 px-2 font-semibold"
                      />
                      <label className="col-span-3 flex items-center gap-1">
                        <span className="text-slate-500">mm:</span>
                        <input
                          type="number"
                          step="0.5"
                          value={al.thresholdMm}
                          onChange={(e) =>
                            updateData({
                              alerts: data.alerts.map((x) =>
                                x.id === al.id
                                  ? { ...x, thresholdMm: Number(e.target.value) || 0 }
                                  : x
                              ),
                            })
                          }
                          className="w-full min-h-[32px] rounded border border-slate-300 px-1.5 font-mono"
                        />
                      </label>
                      <label className="col-span-3 flex items-center gap-1">
                        <span className="text-slate-500">mm/m:</span>
                        <input
                          type="number"
                          step="0.1"
                          value={al.tiltThresholdMmPerM ?? 0}
                          onChange={(e) =>
                            updateData({
                              alerts: data.alerts.map((x) =>
                                x.id === al.id
                                  ? {
                                      ...x,
                                      tiltThresholdMmPerM:
                                        Number(e.target.value) || 0,
                                    }
                                  : x
                              ),
                            })
                          }
                          className="w-full min-h-[32px] rounded border border-slate-300 px-1.5 font-mono"
                        />
                      </label>
                    </div>
                  ))}
                </div>

                {/* Company Logo Controls */}
                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Building2 className="w-4 h-4 text-sky-700" />
                      <span>Company Logo for Sketches, Graphs &amp; Reports</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-sky-700" />
                      <span>Upload Logo</span>
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={data.useCustomLogo !== false}
                        onChange={(e) =>
                          updateData({ useCustomLogo: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-slate-300 text-sky-600"
                      />
                      <span>Include logo on sketches, graphs &amp; exports</span>
                    </label>
                    {activeLogoSrc && (
                      <img
                        src={activeLogoSrc}
                        alt="Logo preview"
                        className="h-10 max-w-[140px] object-contain border border-slate-200 rounded p-1 bg-white"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Instrument Register & Add Prism / Tiltmeter */}
              <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Prisms &amp; Tiltmeters Register ({data.instruments.length})
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={newInstPointId}
                      onChange={(e) => setNewInstPointId(e.target.value)}
                      placeholder="Point ID (e.g. N2PP050-A or N2PP050-T1)"
                      className="min-h-[36px] w-60 rounded-lg border border-slate-300 px-2.5 text-xs font-mono"
                    />
                    <select
                      value={newInstType}
                      onChange={(e) =>
                        setNewInstType(e.target.value as TunnelInstrumentType)
                      }
                      className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold"
                    >
                      <option value="prism">Prism</option>
                      <option value="tiltmeter">Tiltmeter</option>
                    </select>
                    <select
                      value={newInstTunnelId || data.tunnels[0]?.id || ''}
                      onChange={(e) => setNewInstTunnelId(e.target.value)}
                      className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold"
                    >
                      {data.tunnels.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.headerTitle || t.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleAddInstrumentManual}
                      className="min-h-[36px] rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                    >
                      + Add Instrument
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="py-2 px-2.5 font-semibold">Point ID</th>
                        <th className="py-2 px-2.5 font-semibold">Type</th>
                        <th className="py-2 px-2.5 font-semibold">Tunnel</th>
                        <th className="py-2 px-2.5 font-semibold">Section</th>
                        <th className="py-2 px-2.5 font-semibold text-right">ΔX / TiltA</th>
                        <th className="py-2 px-2.5 font-semibold text-right">ΔY / TiltB</th>
                        <th className="py-2 px-2.5 font-semibold text-right">ΔZ / Disp</th>
                        <th className="py-2 px-2.5 font-semibold">Alert</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.instruments.map((inst) => {
                        const st = computed.instrumentStatusById.get(inst.id);
                        const tube = data.tunnels.find((t) => t.id === inst.tunnelId);
                        const sec = data.sections.find((s) => s.id === inst.sectionId);
                        return (
                          <tr key={inst.id} className="hover:bg-slate-50/70">
                            <td className="py-2 px-2.5 font-mono font-semibold text-slate-900">
                              {inst.pointId}
                            </td>
                            <td className="py-2 px-2.5 capitalize text-slate-700">
                              {inst.instrumentType}
                            </td>
                            <td className="py-2 px-2.5 text-slate-700">
                              {tube?.headerTitle || tube?.name || '—'}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-slate-700">
                              {sec?.sectionCode || 'Unassigned'}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono tabular-nums">
                              {inst.instrumentType === 'prism'
                                ? st?.dxMm !== null && st?.dxMm !== undefined
                                  ? `${st.dxMm.toFixed(2)} mm`
                                  : '—'
                                : st?.dTiltAMmPerM !== null && st?.dTiltAMmPerM !== undefined
                                ? `${st.dTiltAMmPerM.toFixed(2)} mm/m`
                                : '—'}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono tabular-nums">
                              {inst.instrumentType === 'prism'
                                ? st?.dyMm !== null && st?.dyMm !== undefined
                                  ? `${st.dyMm.toFixed(2)} mm`
                                  : '—'
                                : st?.dTiltBMmPerM !== null && st?.dTiltBMmPerM !== undefined
                                ? `${st.dTiltBMmPerM.toFixed(2)} mm/m`
                                : '—'}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono tabular-nums">
                              {inst.instrumentType === 'prism'
                                ? st?.dzMm !== null && st?.dzMm !== undefined
                                  ? `${st.dzMm.toFixed(2)} mm`
                                  : '—'
                                : st?.tiltEquivMm !== null && st?.tiltEquivMm !== undefined
                                ? `${st.tiltEquivMm.toFixed(2)} mm`
                                : '—'}
                            </td>
                            <td className="py-2 px-2.5">
                              <span
                                className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold text-slate-950"
                                style={{
                                  backgroundColor:
                                    (st?.alert.color ?? '#22C55E') + '33',
                                }}
                              >
                                {st?.alert.label ?? 'Nominal'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Move Tunnel Data Modal */}
      {showMoveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Move Tunnel Monitoring Data to Another Project
            </h3>
            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Destination Project
                </label>
                <select
                  value={moveTargetProjectId}
                  onChange={(e) => setMoveTargetProjectId(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3"
                >
                  {otherProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-3">
                <label className="flex items-center gap-1.5 text-xs font-semibold">
                  <input
                    type="radio"
                    checked={moveMode === 'merge'}
                    onChange={() => setMoveMode('merge')}
                  />
                  <span>Merge with existing</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs font-semibold">
                  <input
                    type="radio"
                    checked={moveMode === 'replace'}
                    onChange={() => setMoveMode('replace')}
                  />
                  <span>Replace target tunnel data</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowMoveModal(false)}
                className="min-h-[38px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onMoveTunnelData(project.id, moveTargetProjectId, moveMode);
                  setShowMoveModal(false);
                }}
                className="min-h-[38px] rounded-lg bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
              >
                Move Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

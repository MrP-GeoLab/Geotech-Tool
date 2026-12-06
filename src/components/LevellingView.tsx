import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Box,
  Check,
  CheckCircle2,
  Crosshair,
  Download,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileUp,
  Flame,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  LineChart,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  LevellingBackgroundMap,
  LevellingHeatmapConfig,
  LevellingPoint,
  LevellingProjectData,
  LevellingReferenceLine,
  LevellingSurveyEpoch,
  LevellingTriggerLevel,
  Project,
  ReadingUnit,
} from '../types/extensometer';
import {
  computeSurveyDisplacements,
  createDefaultLevellingData,
  createSampleLevellingData,
  evaluateDisplacementColor,
  getLevellingBackgroundMaps,
  normalizePointKey,
  ParsedLevelsUploadResult,
  parseLevellingCoordinatesExcel,
  parseLevellingLevelsExcel,
  parseWorldFileText,
  processBackgroundMapFile,
  sortSurveysChronologically,
  withUpdatedBackgroundMaps,
} from '../utils/levellingUtils';
import { formatDateTimeShort, roundPrecision, toLocalDateTimeInputValue } from '../utils/calculations';
import {
  downloadLevellingCoordinatesTemplateExcel,
  downloadLevellingLevelsTemplateExcel,
  exportLevellingToExcel,
} from '../utils/excel';
import {
  exportLevellingReportPdf,
  exportLevellingSnapshotPng,
} from '../utils/schematicExport';
import { BackgroundMapAlignerModal } from './BackgroundMapAlignerModal';
import { Levelling3DViewer } from './Levelling3DViewer';
import { LevellingGraphsView } from './LevellingGraphsView';

interface LevellingViewProps {
  project: Project;
  projects: Project[];
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string, unit: ReadingUnit, client?: string) => void;
  onDeleteProject: (projectId: string) => void;
  onSaveLevellingData: (projectId: string, data: LevellingProjectData) => void;
  onMoveLevellingData?: (
    fromProjectId: string,
    toProjectId: string,
    mode: 'replace' | 'merge'
  ) => void;
  onNotify: (message: string) => void;
}

type LevellingTab = 'view3d' | 'graphs' | 'data' | 'map_triggers';

export function LevellingView({
  project,
  projects,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onSaveLevellingData,
  onMoveLevellingData,
  onNotify,
}: LevellingViewProps) {
  const data = useMemo<LevellingProjectData>(
    () => project.levellingData ?? createDefaultLevellingData(),
    [project.levellingData]
  );

  const [activeTab, setActiveTab] = useState<LevellingTab>('view3d');
  const [selectedSurveyId, setSelectedSurveyId] = useState<string>('');
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [hiddenSetNames, setHiddenSetNames] = useState<Set<string>>(() => new Set());
  const [hiddenSinglePointIds, setHiddenSinglePointIds] = useState<Set<string>>(
    () => new Set()
  );
  const [hiddenSurveyIds, setHiddenSurveyIds] = useState<Set<string>>(() => new Set());

  // Project Switcher & CRUD
  const [showNewProjForm, setShowNewProjForm] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjClient, setNewProjClient] = useState('');
  const [confirmDeleteProj, setConfirmDeleteProj] = useState(false);
  const [confirmClearLevelling, setConfirmClearLevelling] = useState(false);
  const [showMoveProjPanel, setShowMoveProjPanel] = useState(false);
  const [moveTargetProjId, setMoveTargetProjId] = useState('');

  // Import state
  const coordInputRef = useRef<HTMLInputElement | null>(null);
  const levelInputRef = useRef<HTMLInputElement | null>(null);
  const mapInputRef = useRef<HTMLInputElement | null>(null);
  const worldFileInputRef = useRef<HTMLInputElement | null>(null);
  const capture3dFnRef = useRef<(() => string | null) | null>(null);
  const last3dSnapshotRef = useRef<string | null>(null);

  const [pendingMapFile, setPendingMapFile] = useState<File | null>(null);
  const [stagedMap, setStagedMap] = useState<LevellingBackgroundMap | null>(null);
  const [editingMapId, setEditingMapId] = useState<string | null>(null);
  const [replaceTargetMapId, setReplaceTargetMapId] = useState<string | null>(null);
  const [mapLoading, setMapLoading] = useState(false);
  const [mapNameStr, setMapNameStr] = useState('');
  const [minEStr, setMinEStr] = useState('0');
  const [maxEStr, setMaxEStr] = useState('50');
  const [minNStr, setMinNStr] = useState('0');
  const [maxNStr, setMaxNStr] = useState('50');
  const [mapOpacityPct, setMapOpacityPct] = useState(100);
  const [mapContrastBoost, setMapContrastBoost] = useState(false);
  const [alignerOpen, setAlignerOpen] = useState(false);

  const [levelsModal, setLevelsModal] = useState<{
    parsed: ParsedLevelsUploadResult;
    fileName: string;
    singleLabel: string;
    singleTimestamp: string;
    operator: string;
  } | null>(null);

  // Manual Add/Edit Point form
  const [showAddPoint, setShowAddPoint] = useState(false);
  const [editingPointId, setEditingPointId] = useState<string | null>(null);
  const [newPtId, setNewPtId] = useState('');
  const [newPtSet, setNewPtSet] = useState('Ground Grid');
  const [newPtE, setNewPtE] = useState('');
  const [newPtN, setNewPtN] = useState('');
  const [newPtZ, setNewPtZ] = useState('');
  const [newPtNotes, setNewPtNotes] = useState('');

  // Site Reference Line form ("Add Line")
  const [showAddLine, setShowAddLine] = useState(false);
  const [lineLabel, setLineLabel] = useState('');
  const [lineStartE, setLineStartE] = useState('');
  const [lineStartN, setLineStartN] = useState('');
  const [lineEndE, setLineEndE] = useState('');
  const [lineEndN, setLineEndN] = useState('');
  const [lineColor, setLineColor] = useState('#0F172A');

  // Manual Survey Epoch entry
  const [showManualSurvey, setShowManualSurvey] = useState(false);
  const [manualSurveyLabel, setManualSurveyLabel] = useState('');
  const [manualSurveyTs, setManualSurveyTs] = useState(() => toLocalDateTimeInputValue());
  const [manualSurveyOperator, setManualSurveyOperator] = useState('');
  const [manualSurveyValues, setManualSurveyValues] = useState<Record<string, string>>({});

  // Custom new trigger form
  const [newTrigLabel, setNewTrigLabel] = useState('');
  const [newTrigMm, setNewTrigMm] = useState('15');
  const [newTrigColor, setNewTrigColor] = useState('#9333EA');

  const updateData = (updater: (prev: LevellingProjectData) => LevellingProjectData) => {
    const next = updater(data);
    onSaveLevellingData(project.id, next);
  };

  const sortedSurveys = useMemo(
    () => sortSurveysChronologically(data.surveys),
    [data.surveys]
  );

  const effectiveSelectedSurveyId = useMemo(() => {
    if (selectedSurveyId && sortedSurveys.some((s) => s.id === selectedSurveyId)) {
      return selectedSurveyId;
    }
    return sortedSurveys[sortedSurveys.length - 1]?.id ?? '';
  }, [selectedSurveyId, sortedSurveys]);

  const computed = useMemo(
    () => computeSurveyDisplacements(data, effectiveSelectedSurveyId || undefined),
    [data, effectiveSelectedSurveyId]
  );

  const effectiveHiddenPointIds = useMemo(() => {
    const set = new Set<string>(hiddenSinglePointIds);
    for (const pt of data.points) {
      if (hiddenSetNames.has(pt.setName || 'Default Set')) {
        set.add(pt.id);
      }
    }
    return set;
  }, [data.points, hiddenSetNames, hiddenSinglePointIds]);

  const setNames = useMemo(() => {
    const uniq = new Set<string>();
    for (const p of data.points) {
      uniq.add(p.setName || 'Default Set');
    }
    return Array.from(uniq);
  }, [data.points]);

  const referenceLines = data.referenceLines ?? [];
  const connectSetLines = data.connectSetLines ?? true;

  const pointBounds = useMemo(() => {
    let minE = Infinity;
    let maxE = -Infinity;
    let minN = Infinity;
    let maxN = -Infinity;
    for (const p of data.points) {
      if (p.easting < minE) minE = p.easting;
      if (p.easting > maxE) maxE = p.easting;
      if (p.northing < minN) minN = p.northing;
      if (p.northing > maxN) maxN = p.northing;
    }
    for (const rl of referenceLines) {
      minE = Math.min(minE, rl.startE, rl.endE);
      maxE = Math.max(maxE, rl.startE, rl.endE);
      minN = Math.min(minN, rl.startN, rl.endN);
      maxN = Math.max(maxN, rl.startN, rl.endN);
    }
    if (!Number.isFinite(minE)) {
      return { minEasting: 0, maxEasting: 50, minNorthing: 0, maxNorthing: 50 };
    }
    const padE = Math.max(4, (maxE - minE) * 0.15);
    const padN = Math.max(4, (maxN - minN) * 0.15);
    return {
      minEasting: roundPrecision(minE - padE, 2),
      maxEasting: roundPrecision(maxE + padE, 2),
      minNorthing: roundPrecision(minN - padN, 2),
      maxNorthing: roundPrecision(maxN + padN, 2),
    };
  }, [data.points, referenceLines]);

  const maxAbsMovementMm = useMemo(() => {
    let maxVal = 0;
    for (const r of computed.rows) {
      if (effectiveHiddenPointIds.has(r.point.id)) continue;
      if (r.deltaBaseMm !== null) {
        maxVal = Math.max(maxVal, Math.abs(r.deltaBaseMm));
      }
    }
    return roundPrecision(maxVal, 1);
  }, [computed.rows, effectiveHiddenPointIds]);

  const selectedRow = useMemo(
    () => computed.rows.find((r) => r.point.id === selectedPointId) ?? null,
    [computed.rows, selectedPointId]
  );

  const { maps: savedBgMaps, activeMap: activeBgMap } = useMemo(
    () => getLevellingBackgroundMaps(data),
    [data]
  );

  const editingBgMap = useMemo(() => {
    if (savedBgMaps.length === 0) return undefined;
    if (editingMapId) {
      const found = savedBgMaps.find((m) => m.id === editingMapId);
      if (found) return found;
    }
    return activeBgMap ?? savedBgMaps[0];
  }, [savedBgMaps, editingMapId, activeBgMap]);

  const hasAnyLevellingContent =
    data.points.length > 0 ||
    data.surveys.length > 0 ||
    savedBgMaps.length > 0 ||
    referenceLines.length > 0;

  useEffect(() => {
    setHiddenSetNames(new Set());
    setHiddenSinglePointIds(new Set());
    setHiddenSurveyIds(new Set());
    setStagedMap(null);
    setPendingMapFile(null);
    setReplaceTargetMapId(null);
    setAlignerOpen(false);
    last3dSnapshotRef.current = null;
    setEditingMapId(activeBgMap?.id ?? savedBgMaps[0]?.id ?? null);
    // Reset selection state only when switching active project
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  // Populate editor fields from selected saved map whenever not actively staging a new upload
  useEffect(() => {
    if (stagedMap) return;
    if (editingBgMap) {
      setMapNameStr(
        editingBgMap.name || editingBgMap.fileName.replace(/\.[^/.]+$/, '') || 'Site Map'
      );
      setMinEStr(String(editingBgMap.minEasting));
      setMaxEStr(String(editingBgMap.maxEasting));
      setMinNStr(String(editingBgMap.minNorthing));
      setMaxNStr(String(editingBgMap.maxNorthing));
      setMapOpacityPct(Math.round((editingBgMap.opacity ?? 1) * 100));
      setMapContrastBoost(Boolean(editingBgMap.contrastBoost));
    } else {
      setMapNameStr('');
      setMinEStr(String(pointBounds.minEasting));
      setMaxEStr(String(pointBounds.maxEasting));
      setMinNStr(String(pointBounds.minNorthing));
      setMaxNStr(String(pointBounds.maxNorthing));
      setMapOpacityPct(100);
      setMapContrastBoost(false);
    }
  }, [stagedMap, editingBgMap, pointBounds]);

  const draftPreviewMap = stagedMap ?? editingBgMap ?? null;

  const hasUnappliedMapChanges = useMemo(() => {
    if (stagedMap) return true;
    if (!editingBgMap) return false;
    const e0 = Number(minEStr);
    const e1 = Number(maxEStr);
    const n0 = Number(minNStr);
    const n1 = Number(maxNStr);
    if (![e0, e1, n0, n1].every(Number.isFinite)) return true;
    const nMinE = Math.min(e0, e1);
    const nMaxE = Math.max(e0, e1);
    const nMinN = Math.min(n0, n1);
    const nMaxN = Math.max(n0, n1);
    const currentName =
      editingBgMap.name || editingBgMap.fileName.replace(/\.[^/.]+$/, '');
    const draftName = mapNameStr.trim() || currentName;
    return (
      draftName !== currentName ||
      Math.abs(nMinE - editingBgMap.minEasting) > 1e-6 ||
      Math.abs(nMaxE - editingBgMap.maxEasting) > 1e-6 ||
      Math.abs(nMinN - editingBgMap.minNorthing) > 1e-6 ||
      Math.abs(nMaxN - editingBgMap.maxNorthing) > 1e-6 ||
      Math.abs(mapOpacityPct / 100 - editingBgMap.opacity) > 0.015 ||
      mapContrastBoost !== Boolean(editingBgMap.contrastBoost)
    );
  }, [
    stagedMap,
    editingBgMap,
    mapNameStr,
    minEStr,
    maxEStr,
    minNStr,
    maxNStr,
    mapOpacityPct,
    mapContrastBoost,
  ]);

  const switchLevellingTab = (nextTab: LevellingTab) => {
    if (activeTab === 'view3d' && nextTab !== 'view3d') {
      const snap = capture3dFnRef.current?.();
      if (snap) last3dSnapshotRef.current = snap;
    }
    setActiveTab(nextTab);
  };

  // Handlers
  const handleCreateLevellingProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    onCreateProject(newProjName.trim(), 'm', newProjClient.trim() || undefined);
    setNewProjName('');
    setNewProjClient('');
    setShowNewProjForm(false);
    setConfirmDeleteProj(false);
    setConfirmClearLevelling(false);
    setActiveTab('map_triggers');
  };

  const handleLoadSample = () => {
    const sample = createSampleLevellingData();
    onSaveLevellingData(project.id, sample);
    const latestId = sample.surveys[sample.surveys.length - 1]?.id ?? '';
    setSelectedSurveyId(latestId);
    setHiddenSetNames(new Set());
    setHiddenSinglePointIds(new Set());
    setSelectedPointId(sample.points[5]?.id ?? null);
    setActiveTab('view3d');
    onNotify('Loaded 18-point example levelling project with 4 survey epochs & site lines');
  };

  const handleClearLevellingData = () => {
    onSaveLevellingData(project.id, createDefaultLevellingData());
    setSelectedSurveyId('');
    setSelectedPointId(null);
    setConfirmClearLevelling(false);
    onNotify(`Cleared levelling data for "${project.name}"`);
  };

  const handleCoordinatesUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { points, warnings } = await parseLevellingCoordinatesExcel(file);
      updateData((prev) => {
        const existingByKey = new Map(
          prev.points.map((p) => [normalizePointKey(p.pointId), p])
        );
        const merged = [...prev.points];
        let added = 0;
        let updated = 0;
        for (const incoming of points) {
          const key = normalizePointKey(incoming.pointId);
          const match = existingByKey.get(key);
          if (match) {
            const idx = merged.findIndex((m) => m.id === match.id);
            if (idx !== -1) {
              merged[idx] = {
                ...match,
                setName: incoming.setName || match.setName,
                easting: incoming.easting,
                northing: incoming.northing,
                initialLevelM: incoming.initialLevelM ?? match.initialLevelM,
              };
              updated++;
            }
          } else {
            merged.push(incoming);
            added++;
          }
        }

        let nextSurveys = prev.surveys;
        let nextBaselineId = prev.baselineSurveyId;
        const hasInitial = merged.some((p) => p.initialLevelM !== null);
        if (prev.surveys.length === 0 && hasInitial) {
          const baseLevels: Record<string, number | null> = {};
          for (const p of merged) {
            if (p.initialLevelM !== null) {
              baseLevels[p.pointId] = p.initialLevelM;
            }
          }
          const baseEpoch: LevellingSurveyEpoch = {
            id: `lvs-base-${Date.now()}`,
            timestamp: toLocalDateTimeInputValue(),
            label: 'Initial / Baseline',
            levelsByPointId: baseLevels,
          };
          nextSurveys = [baseEpoch];
          nextBaselineId = baseEpoch.id;
        }

        onNotify(
          `Coordinates loaded: ${added} added, ${updated} updated${
            warnings.length > 0 ? ` (${warnings.length} warnings)` : ''
          }`
        );

        return {
          ...prev,
          points: merged,
          surveys: nextSurveys,
          baselineSurveyId: nextBaselineId,
        };
      });
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to read coordinates Excel file.'
      );
    }
  };

  const handleLevelsFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (data.points.length === 0) {
      onNotify('Add or upload point coordinates first so levels can match Point IDs.');
      return;
    }
    try {
      const parsed = await parseLevellingLevelsExcel(file);
      setLevelsModal({
        parsed,
        fileName: file.name,
        singleLabel: parsed.epochs[0]?.suggestedLabel || file.name.replace(/\.[^.]+$/, ''),
        singleTimestamp: parsed.epochs[0]?.suggestedTimestamp || toLocalDateTimeInputValue(),
        operator: '',
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to parse levels Excel.');
    }
  };

  const handleConfirmLevelsImport = () => {
    if (!levelsModal) return;
    const { parsed, singleLabel, singleTimestamp, operator } = levelsModal;
    const existingKeys = new Map(
      data.points.map((p) => [normalizePointKey(p.pointId), p.pointId])
    );

    const newEpochs: LevellingSurveyEpoch[] = [];
    parsed.epochs.forEach((cand, idx) => {
      const matchedMap: Record<string, number | null> = {};
      for (const [rawId, val] of Object.entries(cand.levelsByPointId)) {
        const canonicalId = existingKeys.get(normalizePointKey(rawId));
        if (canonicalId) {
          matchedMap[canonicalId] = val;
        }
      }
      if (Object.keys(matchedMap).length > 0) {
        newEpochs.push({
          id: `lvs-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp:
            parsed.epochs.length === 1 ? singleTimestamp : cand.suggestedTimestamp,
          label: parsed.epochs.length === 1 ? singleLabel.trim() : cand.suggestedLabel,
          operator: operator.trim() || undefined,
          levelsByPointId: matchedMap,
        });
      }
    });

    if (newEpochs.length === 0) {
      onNotify('No Point IDs in the file matched your existing coordinate points.');
      return;
    }

    updateData((prev) => {
      const combined = sortSurveysChronologically([...prev.surveys, ...newEpochs]);
      return {
        ...prev,
        surveys: combined,
        baselineSurveyId: prev.baselineSurveyId ?? combined[0]?.id,
      };
    });
    setSelectedSurveyId(newEpochs[newEpochs.length - 1].id);
    setLevelsModal(null);
    onNotify(
      `Imported ${newEpochs.length} survey epoch${
        newEpochs.length === 1 ? '' : 's'
      } matched by Point ID`
    );
  };

  const handleUploadBackgroundMap = async (
    file: File,
    worldFile?: File | null,
    targetReplaceId?: string | null
  ) => {
    setMapLoading(true);
    try {
      const processed = await processBackgroundMapFile(file, pointBounds, worldFile);
      const replaceTarget =
        targetReplaceId !== undefined ? targetReplaceId : replaceTargetMapId;
      const existingTarget = replaceTarget
        ? savedBgMaps.find((m) => m.id === replaceTarget)
        : undefined;
      const bg: LevellingBackgroundMap = existingTarget
        ? {
            ...processed,
            id: existingTarget.id,
            name: existingTarget.name || processed.name,
          }
        : processed;

      setStagedMap(bg);
      setMapNameStr(
        bg.name || bg.fileName.replace(/\.[^/.]+$/, '') || 'Background Map'
      );
      setMinEStr(String(bg.minEasting));
      setMaxEStr(String(bg.maxEasting));
      setMinNStr(String(bg.minNorthing));
      setMaxNStr(String(bg.maxNorthing));
      setMapOpacityPct(Math.round((bg.opacity ?? 1) * 100));
      setMapContrastBoost(Boolean(bg.contrastBoost));
      onNotify(
        bg.georeferenced
          ? `Prepared "${bg.fileName}" with World File bounds — click Accept & Show on 3D Sketch`
          : `Prepared "${bg.fileName}" — enter bounds or click "Align by 2 Points (CAD / Survey Grid)"`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not load background drawing.'
      );
    } finally {
      setMapLoading(false);
    }
  };

  const handleAcceptBackgroundMap = (goTo3d: boolean) => {
    const sourceMap = stagedMap ?? editingBgMap;
    if (!sourceMap) return;

    const e0 = Number(minEStr.trim().replace(',', '.'));
    const e1 = Number(maxEStr.trim().replace(',', '.'));
    const n0 = Number(minNStr.trim().replace(',', '.'));
    const n1 = Number(maxNStr.trim().replace(',', '.'));
    if (![e0, e1, n0, n1].every(Number.isFinite)) {
      onNotify('Enter valid numeric Easting and Northing min/max coordinates.');
      return;
    }
    if (Math.abs(e1 - e0) < 0.01 || Math.abs(n1 - n0) < 0.01) {
      onNotify('Min and Max coordinates must span at least 0.01 m.');
      return;
    }

    const nMinE = Math.min(e0, e1);
    const nMaxE = Math.max(e0, e1);
    const nMinN = Math.min(n0, n1);
    const nMaxN = Math.max(n0, n1);
    const boundsUnchanged =
      Math.abs(nMinE - sourceMap.minEasting) < 1e-4 &&
      Math.abs(nMaxE - sourceMap.maxEasting) < 1e-4 &&
      Math.abs(nMinN - sourceMap.minNorthing) < 1e-4 &&
      Math.abs(nMaxN - sourceMap.maxNorthing) < 1e-4;

    const layerId = sourceMap.id || `bg-${Date.now()}`;
    const layerName =
      mapNameStr.trim() ||
      sourceMap.name ||
      sourceMap.fileName.replace(/\.[^/.]+$/, '') ||
      'Site Map';

    const accepted: LevellingBackgroundMap = {
      ...sourceMap,
      id: layerId,
      name: layerName,
      minEasting: nMinE,
      maxEasting: nMaxE,
      minNorthing: nMinN,
      maxNorthing: nMaxN,
      centerEasting: boundsUnchanged ? sourceMap.centerEasting : undefined,
      centerNorthing: boundsUnchanged ? sourceMap.centerNorthing : undefined,
      worldWidthM: boundsUnchanged ? sourceMap.worldWidthM : undefined,
      worldHeightM: boundsUnchanged ? sourceMap.worldHeightM : undefined,
      rotationDeg: boundsUnchanged ? sourceMap.rotationDeg : undefined,
      opacity: Math.max(0.15, Math.min(1, mapOpacityPct / 100)),
      contrastBoost: mapContrastBoost,
    };

    const nextList = savedBgMaps.some((m) => m.id === layerId)
      ? savedBgMaps.map((m) => (m.id === layerId ? accepted : m))
      : [...savedBgMaps, accepted];

    updateData((prev) => withUpdatedBackgroundMaps(prev, nextList, layerId));
    setEditingMapId(layerId);
    setStagedMap(null);
    setPendingMapFile(null);
    setReplaceTargetMapId(null);
    if (goTo3d) {
      setActiveTab('view3d');
      onNotify(`Accepted "${layerName}" on 3D Site Sketch`);
    } else {
      onNotify(`Saved background layer "${layerName}"`);
    }
  };

  const handleToggleSet = (setName: string) => {
    setHiddenSetNames((prev) => {
      const next = new Set(prev);
      if (next.has(setName)) next.delete(setName);
      else next.add(setName);
      return next;
    });
  };

  const handleTogglePoint = (pointId: string) => {
    const pt = data.points.find((p) => p.id === pointId);
    if (pt && hiddenSetNames.has(pt.setName || 'Default Set')) {
      setHiddenSetNames((prev) => {
        const next = new Set(prev);
        next.delete(pt.setName || 'Default Set');
        return next;
      });
      setHiddenSinglePointIds((prev) => {
        const next = new Set(prev);
        next.delete(pointId);
        return next;
      });
      return;
    }
    setHiddenSinglePointIds((prev) => {
      const next = new Set(prev);
      if (next.has(pointId)) next.delete(pointId);
      else next.add(pointId);
      return next;
    });
  };

  const handleToggleSurveyId = (surveyId: string) => {
    setHiddenSurveyIds((prev) => {
      const next = new Set(prev);
      if (next.has(surveyId)) next.delete(surveyId);
      else next.add(surveyId);
      return next;
    });
  };

  const handleShowAllPoints = () => {
    setHiddenSetNames(new Set());
    setHiddenSinglePointIds(new Set());
    setHiddenSurveyIds(new Set());
  };

  const handleHideAllPoints = () => {
    setHiddenSinglePointIds(new Set(data.points.map((p) => p.id)));
  };

  const resetPointForm = () => {
    setEditingPointId(null);
    setNewPtId('');
    setNewPtSet('Ground Grid');
    setNewPtE('');
    setNewPtN('');
    setNewPtZ('');
    setNewPtNotes('');
    setShowAddPoint(false);
  };

  const handleSaveManualPoint = (e: React.FormEvent) => {
    e.preventDefault();
    const idTrim = newPtId.trim();
    const eNum = Number(newPtE);
    const nNum = Number(newPtN);
    const zNum = newPtZ.trim() ? Number(newPtZ) : null;
    if (!idTrim || !Number.isFinite(eNum) || !Number.isFinite(nNum)) {
      onNotify('Enter a valid Point ID, Easting, and Northing.');
      return;
    }

    if (editingPointId) {
      updateData((prev) => ({
        ...prev,
        points: prev.points.map((p) =>
          p.id === editingPointId
            ? {
                ...p,
                pointId: idTrim,
                setName: newPtSet.trim() || 'Default Set',
                easting: roundPrecision(eNum, 4),
                northing: roundPrecision(nNum, 4),
                initialLevelM:
                  zNum !== null && Number.isFinite(zNum)
                    ? roundPrecision(zNum, 5)
                    : null,
                notes: newPtNotes.trim() || undefined,
              }
            : p
        ),
      }));
      onNotify(`Updated point ${idTrim}`);
      resetPointForm();
      return;
    }

    if (
      data.points.some(
        (p) => normalizePointKey(p.pointId) === normalizePointKey(idTrim)
      )
    ) {
      onNotify(`Point ID "${idTrim}" already exists.`);
      return;
    }
    const pt: LevellingPoint = {
      id: `lpt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      pointId: idTrim,
      setName: newPtSet.trim() || 'Default Set',
      easting: roundPrecision(eNum, 4),
      northing: roundPrecision(nNum, 4),
      initialLevelM:
        zNum !== null && Number.isFinite(zNum) ? roundPrecision(zNum, 5) : null,
      notes: newPtNotes.trim() || undefined,
    };
    updateData((prev) => ({
      ...prev,
      points: [...prev.points, pt],
    }));
    resetPointForm();
    onNotify(`Added levelling point ${pt.pointId}`);
  };

  const handleAddReferenceLine = (e: React.FormEvent) => {
    e.preventDefault();
    const sE = Number(lineStartE);
    const sN = Number(lineStartN);
    const eE = Number(lineEndE);
    const eN = Number(lineEndN);
    if (
      !lineLabel.trim() ||
      !Number.isFinite(sE) ||
      !Number.isFinite(sN) ||
      !Number.isFinite(eE) ||
      !Number.isFinite(eN)
    ) {
      onNotify('Enter a line label and valid Start/End Easting & Northing coordinates.');
      return;
    }
    const newLine: LevellingReferenceLine = {
      id: `lrl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: lineLabel.trim(),
      startE: roundPrecision(sE, 4),
      startN: roundPrecision(sN, 4),
      endE: roundPrecision(eE, 4),
      endN: roundPrecision(eN, 4),
      color: lineColor,
    };
    updateData((prev) => ({
      ...prev,
      referenceLines: [...(prev.referenceLines ?? []), newLine],
    }));
    setLineLabel('');
    setLineStartE('');
    setLineStartN('');
    setLineEndE('');
    setLineEndN('');
    setShowAddLine(false);
    onNotify(`Added site line "${newLine.label}"`);
  };

  const handleSaveManualSurvey = (e: React.FormEvent) => {
    e.preventDefault();
    const levelsByPointId: Record<string, number | null> = {};
    let count = 0;
    for (const pt of data.points) {
      const raw = manualSurveyValues[pt.pointId];
      if (raw !== undefined && raw.trim() !== '') {
        const val = Number(raw.replace(',', '.'));
        if (Number.isFinite(val)) {
          levelsByPointId[pt.pointId] = roundPrecision(val, 5);
          count++;
        }
      }
    }
    if (count === 0) {
      onNotify('Enter at least one level measurement before saving.');
      return;
    }
    const epoch: LevellingSurveyEpoch = {
      id: `lvs-${Date.now()}`,
      timestamp: manualSurveyTs || toLocalDateTimeInputValue(),
      label: manualSurveyLabel.trim() || 'Manual Field Survey',
      operator: manualSurveyOperator.trim() || undefined,
      levelsByPointId,
    };
    updateData((prev) => {
      const sorted = sortSurveysChronologically([...prev.surveys, epoch]);
      return {
        ...prev,
        surveys: sorted,
        baselineSurveyId: prev.baselineSurveyId ?? sorted[0]?.id,
      };
    });
    setSelectedSurveyId(epoch.id);
    setShowManualSurvey(false);
    setManualSurveyLabel('');
    setManualSurveyValues({});
    onNotify(`Saved manual survey with ${count} point levels`);
  };

  const updateHeatmap = (updater: (hm: LevellingHeatmapConfig) => LevellingHeatmapConfig) => {
    updateData((prev) => ({
      ...prev,
      heatmap: updater(prev.heatmap),
    }));
  };

  const handleUpdateTrigger = (
    trigId: string,
    patch: Partial<LevellingTriggerLevel>
  ) => {
    updateHeatmap((hm) => ({
      ...hm,
      triggers: hm.triggers.map((t) => (t.id === trigId ? { ...t, ...patch } : t)),
    }));
  };

  const handleAddTrigger = () => {
    const mm = Number(newTrigMm);
    if (!newTrigLabel.trim() || !Number.isFinite(mm) || mm < 0) return;
    const item: LevellingTriggerLevel = {
      id: `trig-${Date.now()}`,
      label: newTrigLabel.trim(),
      thresholdMm: roundPrecision(mm, 2),
      color: newTrigColor,
    };
    updateHeatmap((hm) => ({
      ...hm,
      triggers: [...hm.triggers, item].sort((a, b) => a.thresholdMm - b.thresholdMm),
    }));
    setNewTrigLabel('');
  };

  const handleExportPdf = async () => {
    const liveSnapshot = capture3dFnRef.current?.() ?? null;
    if (liveSnapshot) {
      last3dSnapshotRef.current = liveSnapshot;
    }
    const snapshot = liveSnapshot ?? last3dSnapshotRef.current;
    const res = await exportLevellingReportPdf({
      projectId: project.id,
      projectName: project.name,
      client: project.client,
      levelling: data,
      selectedSurveyId: effectiveSelectedSurveyId || undefined,
      snapshotDataUrl: snapshot,
      hiddenPointIds: effectiveHiddenPointIds,
      hiddenSurveyIds,
    });
    onNotify(res.message);
  };

  const levelsMatchPreview = useMemo(() => {
    if (!levelsModal) return null;
    const knownKeys = new Map(
      data.points.map((p) => [normalizePointKey(p.pointId), p])
    );
    const matched: string[] = [];
    const unmatched: string[] = [];
    for (const rawId of levelsModal.parsed.rawPointIds) {
      if (knownKeys.has(normalizePointKey(rawId))) matched.push(rawId);
      else unmatched.push(rawId);
    }
    return { matched, unmatched };
  }, [levelsModal, data.points]);

  return (
    <div className="space-y-4">
      {/* Hidden File Inputs */}
      <input
        ref={coordInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={handleCoordinatesUpload}
      />
      <input
        ref={levelInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={handleLevelsFileSelect}
      />
      <input
        ref={mapInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf,.png,.jpg,.jpeg,.webp,.svg,.pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) {
            setPendingMapFile(f);
            void handleUploadBackgroundMap(f);
          }
        }}
      />
      <input
        ref={worldFileInputRef}
        type="file"
        accept=".pgw,.jgw,.wld,.bpw,.tfw,.txt"
        className="hidden"
        onChange={(e) => {
          const wf = e.target.files?.[0];
          e.target.value = '';
          if (wf && pendingMapFile) {
            void handleUploadBackgroundMap(pendingMapFile, wf, replaceTargetMapId);
          } else if (wf && draftPreviewMap) {
            void wf.text().then((txt) => {
              const parsed = parseWorldFileText(txt);
              if (!parsed) {
                onNotify('Could not read 6-line World File values.');
                return;
              }
              const x0 = parsed.topLeftEasting;
              const x1 = parsed.topLeftEasting + parsed.pixelWidthM * draftPreviewMap.widthPx;
              const y0 = parsed.topLeftNorthing;
              const y1 = parsed.topLeftNorthing + parsed.pixelHeightM * draftPreviewMap.heightPx;
              const nMinE = Math.min(x0, x1);
              const nMaxE = Math.max(x0, x1);
              const nMinN = Math.min(y0, y1);
              const nMaxN = Math.max(y0, y1);
              setMinEStr(String(nMinE));
              setMaxEStr(String(nMaxE));
              setMinNStr(String(nMinN));
              setMaxNStr(String(nMaxN));
              setStagedMap({
                ...draftPreviewMap,
                minEasting: nMinE,
                maxEasting: nMaxE,
                minNorthing: nMinN,
                maxNorthing: nMaxN,
                centerEasting: undefined,
                centerNorthing: undefined,
                worldWidthM: undefined,
                worldHeightM: undefined,
                rotationDeg: undefined,
                georeferenced: true,
              });
              onNotify(
                'Loaded World File bounds into draft — click Accept & Show on 3D Sketch to apply'
              );
            });
          }
        }}
      />

      {/* Module Header & Primary Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Manual Monitoring · Levelling
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            3D coordinate site sketch, background plan alignment, trigger heatmap,
            displacement graphs &amp; 3D ground deformation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => coordInputRef.current?.click()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileUp className="w-4 h-4 text-sky-700" />
            <span>Upload Coordinates</span>
          </button>

          <button
            type="button"
            onClick={() => levelInputRef.current?.click()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Upload Levels</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              const res = await exportLevellingToExcel(
                project,
                data,
                effectiveSelectedSurveyId || undefined
              );
              onNotify(res.message);
            }}
            disabled={data.points.length === 0}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45"
          >
            <Download className="w-4 h-4" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={data.points.length === 0}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300"
          >
            <FileDown className="w-4 h-4" />
            <span>PDF Report</span>
          </button>
        </div>
      </div>

      {/* Direct Levelling Project Bar: Switch, + New Project, Clear Levelling, Delete Project */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 shrink-0">
              Project:
            </span>
            <select
              aria-label="Select levelling project"
              value={project.id}
              onChange={(e) => {
                onSelectProject(e.target.value);
                setConfirmDeleteProj(false);
                setConfirmClearLevelling(false);
                setShowMoveProjPanel(false);
              }}
              className="min-h-[38px] max-w-xs rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              {projects.map((p) => {
                const ptCount = p.levellingData?.points.length ?? 0;
                return (
                  <option key={p.id} value={p.id}>
                    {p.name} ({ptCount} pts)
                  </option>
                );
              })}
            </select>

            <button
              type="button"
              onClick={() => {
                setShowNewProjForm((v) => !v);
                setConfirmDeleteProj(false);
                setShowMoveProjPanel(false);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs sm:text-sm font-semibold text-sky-900 hover:bg-sky-100"
            >
              <FolderPlus className="w-4 h-4 text-sky-700" />
              <span>New Project</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!hasAnyLevellingContent ? (
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-sky-700" />
                <span>Load Example Grid</span>
              </button>
            ) : (
              <>
                {projects.length > 1 && onMoveLevellingData && (
                  <button
                    type="button"
                    onClick={() => {
                      const others = projects.filter((p) => p.id !== project.id);
                      setShowMoveProjPanel((prev) => {
                        const next = !prev;
                        if (next && (!moveTargetProjId || moveTargetProjId === project.id) && others[0]) {
                          setMoveTargetProjId(others[0].id);
                        }
                        return next;
                      });
                      setConfirmClearLevelling(false);
                      setConfirmDeleteProj(false);
                    }}
                    title="Move this levelling dataset to another project"
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                      showMoveProjPanel
                        ? 'border-sky-600 bg-sky-50 text-sky-900'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5 text-sky-700" />
                    <span>Move to Project</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearLevelling((v) => !v);
                    setConfirmDeleteProj(false);
                    setShowMoveProjPanel(false);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Clear Levelling Data</span>
                </button>
              </>
            )}

            {projects.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteProj((v) => !v);
                  setConfirmClearLevelling(false);
                  setShowMoveProjPanel(false);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove Project</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline + New Project Form */}
        {showNewProjForm && (
          <form
            onSubmit={handleCreateLevellingProject}
            className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 flex flex-wrap items-end gap-2.5"
          >
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                New Project Name *
              </label>
              <input
                type="text"
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="e.g. Victoria Station Box Settlement"
                required
                autoFocus
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
            </div>
            <div className="w-full sm:w-52">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Client (optional)
              </label>
              <input
                type="text"
                value={newProjClient}
                onChange={(e) => setNewProjClient(e.target.value)}
                placeholder="Optional"
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowNewProjForm(false)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] rounded-lg bg-sky-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700"
              >
                Create &amp; Open Project
              </button>
            </div>
          </form>
        )}

        {/* Inline Clear Levelling Confirm */}
        {confirmClearLevelling && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
            <span>
              Clear all levelling points, lines, surveys, and map from{' '}
              <strong>{project.name}</strong>? (Other MagEx/VWP boreholes stay untouched.)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearLevelling(false)}
                className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-3 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearLevellingData}
                className="min-h-[34px] rounded-lg bg-amber-600 px-3 font-semibold text-white hover:bg-amber-700"
              >
                Confirm Clear
              </button>
            </div>
          </div>
        )}

        {/* Inline Delete Project Confirm */}
        {confirmDeleteProj && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-950">
            <span>
              Delete the entire project <strong>{project.name}</strong> permanently?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteProj(false)}
                className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-3 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteProject(project.id);
                  setConfirmDeleteProj(false);
                }}
                className="min-h-[34px] rounded-lg bg-rose-600 px-3 font-semibold text-white hover:bg-rose-700"
              >
                Delete Project
              </button>
            </div>
          </div>
        )}

        {/* Inline Move Levelling Data to Project */}
        {showMoveProjPanel &&
          onMoveLevellingData &&
          (() => {
            const otherProjects = projects.filter((p) => p.id !== project.id);
            if (otherProjects.length === 0) return null;
            const targetProj =
              otherProjects.find((p) => p.id === moveTargetProjId) ??
              otherProjects[0];
            const targetPtCount = targetProj.levellingData?.points.length ?? 0;
            const targetSurveyCount = targetProj.levellingData?.surveys.length ?? 0;
            const targetHasExisting =
              targetPtCount > 0 ||
              targetSurveyCount > 0 ||
              Boolean(targetProj.levellingData?.backgroundMap) ||
              (targetProj.levellingData?.backgroundMaps?.length ?? 0) > 0;

            return (
              <div className="rounded-xl border border-sky-200 bg-sky-50/75 p-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                    <span className="font-bold uppercase tracking-wider text-sky-950 whitespace-nowrap">
                      Move levelling data to:
                    </span>
                    <select
                      aria-label="Target project for moving levelling data"
                      value={targetProj.id}
                      onChange={(e) => setMoveTargetProjId(e.target.value)}
                      className="min-h-[36px] flex-1 max-w-sm rounded-lg border border-sky-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
                    >
                      {otherProjects.map((p) => {
                        const pts = p.levellingData?.points.length ?? 0;
                        return (
                          <option key={p.id} value={p.id}>
                            {p.name} ({pts} pts)
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowMoveProjPanel(false)}
                      className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>

                    {!targetHasExisting ? (
                      <button
                        type="button"
                        onClick={() => {
                          onMoveLevellingData(project.id, targetProj.id, 'replace');
                          setShowMoveProjPanel(false);
                        }}
                        className="min-h-[36px] rounded-lg bg-sky-600 px-3.5 font-semibold text-white hover:bg-sky-700"
                      >
                        Move to {targetProj.name}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onMoveLevellingData(project.id, targetProj.id, 'merge');
                            setShowMoveProjPanel(false);
                          }}
                          className="min-h-[36px] rounded-lg border border-sky-300 bg-white px-3 font-semibold text-sky-900 hover:bg-sky-100"
                        >
                          Merge Points &amp; Surveys
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onMoveLevellingData(project.id, targetProj.id, 'replace');
                            setShowMoveProjPanel(false);
                          }}
                          className="min-h-[36px] rounded-lg bg-amber-600 px-3 font-semibold text-white hover:bg-amber-700"
                        >
                          Replace Target Data
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-slate-600">
                  {targetHasExisting ? (
                    <span className="text-amber-900 font-medium">
                      {targetProj.name} already has {targetPtCount} point(s) and{' '}
                      {targetSurveyCount} survey epoch(s). Choose Merge or Replace.
                    </span>
                  ) : (
                    <>
                      Moves all levelling points, surveys, reference lines, heatmap
                      triggers, and background map out of{' '}
                      <strong>{project.name}</strong> (MagEx/VWP/Shift Reports stay
                      untouched).
                    </>
                  )}
                </p>
              </div>
            );
          })()}
      </div>

      {/* Telemetry Summary Strip (always visible) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Points &amp; Lines</div>
          <div className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-900">
            {data.points.length}
            <span className="ml-1.5 text-xs font-sans font-normal text-slate-500">
              pts · {referenceLines.length} lines
            </span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Survey Epochs</div>
          <div className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-900">
            {sortedSurveys.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Max |Δ vs Base|</div>
          <div className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-900">
            {maxAbsMovementMm.toFixed(1)} mm
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">
            Background Layers ({savedBgMaps.length})
          </div>
          <div className="mt-1 text-sm font-mono font-semibold text-slate-900 truncate">
            {activeBgMap
              ? activeBgMap.name || activeBgMap.fileName
              : savedBgMaps.length > 0
              ? `Hidden (${savedBgMaps.length} saved)`
              : 'None loaded'}
          </div>
        </div>
      </div>

      {/* ALWAYS-VISIBLE Sub-Tabs (works even on brand-new 0-point projects!) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
        {(
          [
            { id: 'view3d', label: '3D Site & Ground', icon: Box },
            { id: 'graphs', label: 'Displacement Graphs', icon: LineChart },
            { id: 'data', label: 'Points, Lines & Data', icon: Table2 },
            { id: 'map_triggers', label: 'Map & Triggers', icon: Flame },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => switchLevellingTab(tab.id)}
              className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-2.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-sky-50 text-sky-900 border border-sky-200'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: 3D SITE SKETCH & GROUND PRESENTATION */}
      {activeTab === 'view3d' && (
        <div className="space-y-3">
          {!hasAnyLevellingContent ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5">
              <div className="max-w-2xl space-y-2">
                <h2 className="text-lg font-bold text-slate-900">
                  Set up Levelling for {project.name}
                </h2>
                <p className="text-sm text-slate-600">
                  Start by uploading your background site drawing, adding points or site
                  lines, importing an Excel coordinates sheet, or loading the example
                  project to explore the 3D ground deformation view.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('map_triggers')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>Add Background Map / Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('data');
                    setShowAddPoint(true);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Points &amp; Lines</span>
                </button>
                <button
                  type="button"
                  onClick={() => coordInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <FileUp className="w-4 h-4" />
                  <span>Import Coordinates (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 text-sm font-semibold text-sky-900 hover:bg-sky-100"
                >
                  <Sparkles className="w-4 h-4 text-sky-700" />
                  <span>Load Example Project</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Quick Set & Line Filter Strip */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-wrap items-center gap-2">
                {setNames.length > 0 && (
                  <>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5" />
                      Sets:
                    </span>
                    {setNames.map((setName) => {
                      const off = hiddenSetNames.has(setName);
                      return (
                        <button
                          key={setName}
                          type="button"
                          onClick={() => handleToggleSet(setName)}
                          className={`min-h-[30px] rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                            !off
                              ? 'border-sky-300 bg-sky-50 text-sky-900'
                              : 'border-slate-200 bg-slate-50 text-slate-400 line-through'
                          }`}
                        >
                          {setName}
                        </button>
                      );
                    })}
                  </>
                )}

                <label className="inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={connectSetLines}
                    onChange={(e) =>
                      updateData((prev) => ({
                        ...prev,
                        connectSetLines: e.target.checked,
                      }))
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                  />
                  <span>Connect Set Lines</span>
                </label>

                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {sortedSurveys.length > 0 && (
                    <select
                      aria-label="Select survey epoch"
                      value={effectiveSelectedSurveyId}
                      onChange={(e) => setSelectedSurveyId(e.target.value)}
                      className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono text-slate-800"
                    >
                      {sortedSurveys.map((s) => (
                        <option key={s.id} value={s.id}>
                          {formatDateTimeShort(s.timestamp)}
                          {s.label ? ` — ${s.label}` : ''}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      switchLevellingTab('data');
                      setShowAddLine(true);
                    }}
                    className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    + Add Line / Point
                  </button>

                  <button
                    type="button"
                    onClick={() => switchLevellingTab('map_triggers')}
                    className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Edit Map / Triggers
                  </button>
                </div>
              </div>

              <Levelling3DViewer
                projectName={project.name}
                points={data.points}
                rows={computed.rows}
                sortedSurveys={sortedSurveys}
                selectedSurveyId={effectiveSelectedSurveyId}
                onSelectSurveyId={setSelectedSurveyId}
                baselineLabel={
                  computed.baselineSurvey
                    ? formatDateTimeShort(computed.baselineSurvey.timestamp)
                    : 'Initial Level'
                }
                backgroundMap={activeBgMap}
                backgroundMaps={savedBgMaps}
                activeBackgroundMapId={data.activeBackgroundMapId}
                onSelectBackgroundMapId={(mapId) => {
                  updateData((prev) =>
                    withUpdatedBackgroundMaps(prev, savedBgMaps, mapId)
                  );
                }}
                heatmap={data.heatmap}
                verticalExaggeration={data.verticalExaggeration}
                surfaceOpacity={data.surfaceOpacity}
                show3dSurface={data.show3dSurface}
                showZeroPlane={data.showZeroPlane}
                showWireframe={data.showWireframe}
                showPointLabels={data.showPointLabels}
                hiddenPointIds={effectiveHiddenPointIds}
                referenceLines={referenceLines}
                connectSetLines={connectSetLines}
                selectedPointId={selectedPointId}
                onSelectPointId={setSelectedPointId}
                onChangeViewSetting={(patch) => {
                  updateData((prev) => ({
                    ...prev,
                    verticalExaggeration:
                      patch.verticalExaggeration ?? prev.verticalExaggeration,
                    surfaceOpacity: patch.surfaceOpacity ?? prev.surfaceOpacity,
                    show3dSurface: patch.show3dSurface ?? prev.show3dSurface,
                    showZeroPlane: patch.showZeroPlane ?? prev.showZeroPlane,
                    showWireframe: patch.showWireframe ?? prev.showWireframe,
                    showPointLabels: patch.showPointLabels ?? prev.showPointLabels,
                    heatmap:
                      patch.heatmapEnabled !== undefined
                        ? { ...prev.heatmap, enabled: patch.heatmapEnabled }
                        : prev.heatmap,
                  }));
                }}
                onExportPng={async (dataUrl) => {
                  const res = await exportLevellingSnapshotPng({
                    dataUrl,
                    projectId: project.id,
                    projectName: project.name,
                    surveyLabel: computed.targetSurvey?.label || undefined,
                  });
                  onNotify(res.message);
                }}
                onRegisterCaptureFn={(fn) => {
                  capture3dFnRef.current = fn;
                }}
              />

              {/* Selected Point Readout */}
              {selectedRow && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <MapPin className="w-5 h-5 text-sky-700 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        {selectedRow.point.pointId}
                        <span className="ml-2 text-xs font-medium text-slate-500">
                          ({selectedRow.point.setName})
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-500">
                        E {selectedRow.point.easting.toFixed(3)} · N{' '}
                        {selectedRow.point.northing.toFixed(3)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                    <div>
                      <span className="text-slate-500 block">Baseline (m)</span>
                      <span className="font-bold text-slate-900">
                        {selectedRow.baselineLevelM !== null
                          ? selectedRow.baselineLevelM.toFixed(4)
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Current (m)</span>
                      <span className="font-bold text-slate-900">
                        {selectedRow.currentLevelM !== null
                          ? selectedRow.currentLevelM.toFixed(4)
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Δ vs Baseline</span>
                      <span className="font-bold text-slate-900">
                        {selectedRow.deltaBaseMm !== null
                          ? `${selectedRow.deltaBaseMm >= 0 ? '+' : ''}${selectedRow.deltaBaseMm.toFixed(1)} mm`
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Δ vs Previous</span>
                      <span className="font-bold text-slate-900">
                        {selectedRow.deltaPrevMm !== null
                          ? `${selectedRow.deltaPrevMm >= 0 ? '+' : ''}${selectedRow.deltaPrevMm.toFixed(1)} mm`
                          : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: DISPLACEMENT GRAPHS */}
      {activeTab === 'graphs' && (
        <LevellingGraphsView
          project={project}
          levelling={data}
          hiddenSetNames={hiddenSetNames}
          hiddenPointIds={hiddenSinglePointIds}
          hiddenSurveyIds={hiddenSurveyIds}
          onToggleSet={handleToggleSet}
          onTogglePoint={handleTogglePoint}
          onToggleSurveyId={handleToggleSurveyId}
          onShowAllPoints={handleShowAllPoints}
          onHideAllPoints={handleHideAllPoints}
          onNotify={onNotify}
        />
      )}

      {/* TAB 3: POINTS, SITE LINES & SURVEY DATA */}
      {activeTab === 'data' && (
        <div className="space-y-4">
          {/* Site Reference Lines (Walls, Tunnel Axis, Boundaries) */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">
                  Site Reference Lines ({referenceLines.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Draw retaining walls, tunnel centrelines, or excavation edges directly on
                  the 3D site sketch using Easting &amp; Northing endpoints.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddLine((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Site Line</span>
              </button>
            </div>

            {showAddLine && (
              <form
                onSubmit={handleAddReferenceLine}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3 grid grid-cols-2 sm:grid-cols-7 gap-2 items-end"
              >
                <div className="col-span-2 sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Line Label *
                  </label>
                  <input
                    type="text"
                    value={lineLabel}
                    onChange={(e) => setLineLabel(e.target.value)}
                    placeholder="e.g. North Wall / Tunnel CL"
                    required
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Start E (m) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={lineStartE}
                    onChange={(e) => setLineStartE(e.target.value)}
                    required
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Start N (m) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={lineStartN}
                    onChange={(e) => setLineStartN(e.target.value)}
                    required
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    End E (m) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={lineEndE}
                    onChange={(e) => setLineEndE(e.target.value)}
                    required
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    End N (m) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={lineEndN}
                    onChange={(e) => setLineEndN(e.target.value)}
                    required
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={lineColor}
                    onChange={(e) => setLineColor(e.target.value)}
                    aria-label="Line color"
                    className="h-9 w-9 rounded border border-slate-300 bg-white p-0.5 shrink-0"
                  />
                  <button
                    type="submit"
                    className="flex-1 min-h-[36px] rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    Add
                  </button>
                </div>
              </form>
            )}

            {referenceLines.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {referenceLines.map((rl) => (
                  <div
                    key={rl.id}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
                  >
                    <span
                      className="h-2.5 w-4 rounded-xs shrink-0"
                      style={{ backgroundColor: rl.color }}
                    />
                    <span className="font-semibold text-slate-900">{rl.label}</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      ({rl.startE}, {rl.startN}) → ({rl.endE}, {rl.endN})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateData((prev) => ({
                          ...prev,
                          referenceLines: (prev.referenceLines ?? []).filter(
                            (x) => x.id !== rl.id
                          ),
                        }))
                      }
                      aria-label={`Remove ${rl.label}`}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Surveys Management */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">
                Survey Epochs ({sortedSurveys.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadLevellingLevelsTemplateExcel(data.points)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Levels Template</span>
                </button>
                <button
                  type="button"
                  disabled={data.points.length === 0}
                  onClick={() => {
                    const initVals: Record<string, string> = {};
                    for (const r of computed.rows) {
                      const fallback = r.currentLevelM ?? r.baselineLevelM;
                      initVals[r.point.pointId] =
                        fallback !== null ? fallback.toFixed(4) : '';
                    }
                    setManualSurveyValues(initVals);
                    setManualSurveyTs(toLocalDateTimeInputValue());
                    setShowManualSurvey((v) => !v);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log Manual Survey</span>
                </button>
              </div>
            </div>

            {showManualSurvey && data.points.length > 0 && (
              <form
                onSubmit={handleSaveManualSurvey}
                className="rounded-xl border border-sky-200 bg-sky-50/40 p-3.5 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Survey Date &amp; Time
                    </label>
                    <input
                      type="datetime-local"
                      value={manualSurveyTs}
                      onChange={(e) => setManualSurveyTs(e.target.value)}
                      required
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Label / Stage
                    </label>
                    <input
                      type="text"
                      value={manualSurveyLabel}
                      onChange={(e) => setManualSurveyLabel(e.target.value)}
                      placeholder="e.g. Week 4 Survey"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Surveyor (optional)
                    </label>
                    <input
                      type="text"
                      value={manualSurveyOperator}
                      onChange={(e) => setManualSurveyOperator(e.target.value)}
                      placeholder="Name"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 max-h-56 overflow-y-auto pr-1">
                  {data.points.map((pt) => (
                    <div key={pt.id}>
                      <label className="block text-[11px] font-mono font-bold text-slate-700 mb-0.5 truncate">
                        {pt.pointId}
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={manualSurveyValues[pt.pointId] ?? ''}
                        onChange={(e) =>
                          setManualSurveyValues((prev) => ({
                            ...prev,
                            [pt.pointId]: e.target.value,
                          }))
                        }
                        placeholder="Level (m)"
                        className="w-full min-h-[34px] rounded-md border border-slate-300 bg-white px-2 text-xs font-mono"
                      />
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowManualSurvey(false)}
                    className="min-h-[36px] px-3 text-xs font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[36px] rounded-lg bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    Save Survey Levels
                  </button>
                </div>
              </form>
            )}

            {sortedSurveys.length === 0 ? (
              <p className="text-xs text-slate-500">
                No survey level epochs logged yet. Upload levels or click &ldquo;Log Manual
                Survey&rdquo; after adding points.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {sortedSurveys.map((ep) => {
                  const isActive = ep.id === effectiveSelectedSurveyId;
                  const isBase = computed.baselineSurvey?.id === ep.id;
                  const count = Object.keys(ep.levelsByPointId).length;
                  return (
                    <div
                      key={ep.id}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                        isActive
                          ? 'border-sky-600 bg-sky-50'
                          : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSurveyId(ep.id)}
                        className="text-left"
                      >
                        <div className="font-mono font-bold text-slate-900">
                          {formatDateTimeShort(ep.timestamp)}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {ep.label || 'Survey'} · {count} pts
                          {isBase ? ' · Baseline' : ''}
                        </div>
                      </button>

                      {!isBase && (
                        <button
                          type="button"
                          onClick={() =>
                            updateData((prev) => ({
                              ...prev,
                              baselineSurveyId: ep.id,
                            }))
                          }
                          title="Set as baseline reference"
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Set Base
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          updateData((prev) => ({
                            ...prev,
                            surveys: prev.surveys.filter((s) => s.id !== ep.id),
                            baselineSurveyId:
                              prev.baselineSurveyId === ep.id
                                ? undefined
                                : prev.baselineSurveyId,
                          }))
                        }
                        title="Delete survey epoch"
                        aria-label="Delete survey epoch"
                        className="p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Points Coordinates & Displacements Table */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">
                Points Coordinates &amp; Displacements ({computed.rows.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadLevellingCoordinatesTemplateExcel()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Coords Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (showAddPoint && !editingPointId) {
                      resetPointForm();
                    } else {
                      resetPointForm();
                      setShowAddPoint(true);
                    }
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Point Row</span>
                </button>
              </div>
            </div>

            {showAddPoint && (
              <form
                onSubmit={handleSaveManualPoint}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3 grid grid-cols-2 sm:grid-cols-6 gap-2 items-end"
              >
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Point ID *
                  </label>
                  <input
                    type="text"
                    value={newPtId}
                    onChange={(e) => setNewPtId(e.target.value)}
                    placeholder="LP-01"
                    required
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Set / Group
                  </label>
                  <input
                    type="text"
                    value={newPtSet}
                    onChange={(e) => setNewPtSet(e.target.value)}
                    placeholder="Ground Grid"
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Easting (m) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={newPtE}
                    onChange={(e) => setNewPtE(e.target.value)}
                    required
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Northing (m) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={newPtN}
                    onChange={(e) => setNewPtN(e.target.value)}
                    required
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Initial Level (m)
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={newPtZ}
                    onChange={(e) => setNewPtZ(e.target.value)}
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                  />
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="submit"
                    className="flex-1 min-h-[36px] rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    {editingPointId ? 'Save' : 'Add'}
                  </button>
                  <button
                    type="button"
                    onClick={resetPointForm}
                    className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-600"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {computed.rows.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No points added yet. Click &ldquo;Add Point Row&rdquo; above or upload a
                Coordinates Excel file.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      <th className="py-2.5 px-3">Point ID</th>
                      <th className="py-2.5 px-3">Set</th>
                      <th className="py-2.5 px-3 text-right">Easting</th>
                      <th className="py-2.5 px-3 text-right">Northing</th>
                      <th className="py-2.5 px-3 text-right">Base (m)</th>
                      <th className="py-2.5 px-3 text-right">Level (m)</th>
                      <th className="py-2.5 px-3 text-right">Δ Base (mm)</th>
                      <th className="py-2.5 px-3 text-right">Δ Prev (mm)</th>
                      <th className="py-2.5 px-3">Trigger Status</th>
                      <th className="py-2.5 px-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {computed.rows.map((r) => {
                      const trig = evaluateDisplacementColor(r.deltaBaseMm, data.heatmap);
                      return (
                        <tr key={r.point.id} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 font-mono font-bold text-slate-900">
                            {r.point.pointId}
                          </td>
                          <td className="py-2 px-3 text-slate-700">{r.point.setName}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                            {r.point.easting.toFixed(3)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                            {r.point.northing.toFixed(3)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                            {r.baselineLevelM !== null ? r.baselineLevelM.toFixed(4) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {r.currentLevelM !== null ? r.currentLevelM.toFixed(4) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {r.deltaBaseMm !== null
                              ? `${r.deltaBaseMm >= 0 ? '+' : ''}${r.deltaBaseMm.toFixed(1)}`
                              : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                            {r.deltaPrevMm !== null
                              ? `${r.deltaPrevMm >= 0 ? '+' : ''}${r.deltaPrevMm.toFixed(1)}`
                              : '—'}
                          </td>
                          <td className="py-2 px-3">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                              <span
                                className="h-2.5 w-2.5 rounded-xs shrink-0"
                                style={{ backgroundColor: trig.hex }}
                              />
                              <span>{trig.triggerLabel}</span>
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPointId(r.point.id);
                                setNewPtId(r.point.pointId);
                                setNewPtSet(r.point.setName);
                                setNewPtE(String(r.point.easting));
                                setNewPtN(String(r.point.northing));
                                setNewPtZ(
                                  r.point.initialLevelM !== null
                                    ? String(r.point.initialLevelM)
                                    : ''
                                );
                                setNewPtNotes(r.point.notes || '');
                                setShowAddPoint(true);
                              }}
                              aria-label={`Edit ${r.point.pointId}`}
                              className="p-1 text-slate-400 hover:text-sky-700 mr-1"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateData((prev) => ({
                                  ...prev,
                                  points: prev.points.filter((p) => p.id !== r.point.id),
                                }))
                              }
                              aria-label={`Delete ${r.point.pointId}`}
                              className="p-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: BACKGROUND MAP ALIGNMENT & HEATMAP TRIGGERS */}
      {activeTab === 'map_triggers' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Background Drawing / Photo Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-sky-700" />
                  <span>Background Map or Site Photo</span>
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Align your CAD plan or aerial photo to the same Easting / Northing
                  coordinate system so levelling points sit in their true positions.
                </p>
              </div>
            </div>

            {/* Format & Size Guide */}
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs text-sky-950 space-y-1.5">
              <div className="font-bold">Recommended File Formats &amp; Size Guide</div>
              <ul className="list-disc pl-4 space-y-1 text-sky-900">
                <li>
                  <strong>Supported formats:</strong> <code className="font-mono">PNG</code>,{' '}
                  <code className="font-mono">JPG/JPEG</code>,{' '}
                  <code className="font-mono">WebP</code>,{' '}
                  <code className="font-mono">SVG</code>, or{' '}
                  <code className="font-mono">PDF</code> (Page 1 vector drawing).
                </li>
                <li>
                  <strong>Optimal resolution:</strong> <code className="font-mono">1500–4096 px</code>{' '}
                  wide (automatically downsampled to max <code className="font-mono">2048 px</code>{' '}
                  and &lt;900 KB for smooth 3D rendering &amp; offline backup storage).
                </li>
                <li>
                  <strong>Exact Coordinate Alignment:</strong> Upload an ESRI World File (
                  <code className="font-mono">.pgw / .jgw / .wld</code>) exported from QGIS /
                  Civil 3D, or enter the bottom-left and top-right Easting/Northing corner
                  coordinates below.
                </li>
                <li>
                  <strong>AutoCAD (.dwg / .dxf):</strong> Native <code className="font-mono">.dwg</code>{' '}
                  CAD binaries cannot be parsed offline; plot a top-down{' '}
                  <strong>PNG or PDF</strong> from AutoCAD (<code className="font-mono">PublishToWeb PNG.pc3</code>)
                  and enter its corner Easting/Northing window.
                </li>
              </ul>
            </div>

            {/* Saved Background Layers Switcher */}
            {savedBgMaps.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-sky-700" />
                    Saved Background Layers ({savedBgMaps.length})
                  </span>
                  {activeBgMap && (
                    <button
                      type="button"
                      onClick={() =>
                        updateData((prev) =>
                          withUpdatedBackgroundMaps(prev, savedBgMaps, null)
                        )
                      }
                      className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline"
                    >
                      Hide BG on 3D
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {savedBgMaps.map((bm) => {
                    const isEditing = !stagedMap && editingBgMap?.id === bm.id;
                    const isActive3d = activeBgMap?.id === bm.id;
                    const label = bm.name || bm.fileName;
                    return (
                      <div
                        key={bm.id}
                        className={`inline-flex items-center rounded-lg border text-xs transition-colors ${
                          isEditing
                            ? 'border-sky-500 bg-sky-50 text-sky-950'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setStagedMap(null);
                            setPendingMapFile(null);
                            setReplaceTargetMapId(null);
                            setEditingMapId(bm.id ?? null);
                          }}
                          className="min-h-[32px] px-2.5 font-semibold flex items-center gap-1.5"
                          title="Edit this background layer"
                        >
                          <span className="max-w-[140px] truncate">{label}</span>
                          {bm.rotationDeg !== undefined &&
                            Math.abs(bm.rotationDeg) > 0.05 && (
                              <span className="rounded bg-indigo-100 px-1 py-0.5 text-[10px] font-mono text-indigo-800">
                                {bm.rotationDeg.toFixed(1)}°
                              </span>
                            )}
                        </button>

                        {!isActive3d ? (
                          <button
                            type="button"
                            onClick={() =>
                              updateData((prev) =>
                                withUpdatedBackgroundMaps(prev, savedBgMaps, bm.id ?? null)
                              )
                            }
                            className="min-h-[32px] border-l border-slate-200 px-2 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
                            title="Show this layer on 3D Site & Ground"
                          >
                            Show
                          </button>
                        ) : (
                          <span className="border-l border-slate-200 px-2 py-1 text-[10px] font-bold uppercase text-emerald-700">
                            3D On
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            const remaining = savedBgMaps.filter((m) => m.id !== bm.id);
                            const nextActive =
                              activeBgMap?.id === bm.id
                                ? remaining[0]?.id ?? null
                                : data.activeBackgroundMapId;
                            updateData((prev) =>
                              withUpdatedBackgroundMaps(prev, remaining, nextActive)
                            );
                            if (editingMapId === bm.id) {
                              setEditingMapId(remaining[0]?.id ?? null);
                            }
                            onNotify(`Removed background layer "${label}"`);
                          }}
                          className="min-h-[32px] border-l border-slate-200 px-2 text-rose-600 hover:bg-rose-50"
                          title="Delete layer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={mapLoading}
                onClick={() => {
                  setReplaceTargetMapId(null);
                  mapInputRef.current?.click();
                }}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-sky-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {mapLoading
                    ? 'Processing Drawing...'
                    : savedBgMaps.length > 0
                    ? 'Add Another Map / Photo Layer'
                    : 'Upload Map / Photo'}
                </span>
              </button>

              {draftPreviewMap && (
                <>
                  <button
                    type="button"
                    disabled={mapLoading}
                    onClick={() => {
                      setReplaceTargetMapId(editingBgMap?.id ?? null);
                      mapInputRef.current?.click();
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    <span>Replace File</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => worldFileInputRef.current?.click()}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <span>World File (.pgw/.jgw/.wld)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (stagedMap) {
                        setStagedMap(null);
                        setPendingMapFile(null);
                        setReplaceTargetMapId(null);
                      } else if (editingBgMap) {
                        const remaining = savedBgMaps.filter(
                          (m) => m.id !== editingBgMap.id
                        );
                        const nextActive =
                          activeBgMap?.id === editingBgMap.id
                            ? remaining[0]?.id ?? null
                            : data.activeBackgroundMapId;
                        updateData((prev) =>
                          withUpdatedBackgroundMaps(prev, remaining, nextActive)
                        );
                        setEditingMapId(remaining[0]?.id ?? null);
                      }
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{stagedMap ? 'Discard Draft' : 'Delete Layer'}</span>
                  </button>
                </>
              )}
            </div>

            {draftPreviewMap && (
              <div className="space-y-3 pt-3 border-t border-slate-100">
                {/* 2-Point Photo / CAD Aligner Trigger Banner */}
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/75 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                      <Crosshair className="w-3.5 h-3.5 text-indigo-700" />
                      <span>Align Photo / Google Maps to CAD or Survey Points</span>
                    </div>
                    <p className="text-[11px] text-indigo-900">
                      Click 2 matching corners (A &amp; B) on your CAD plan or survey grid and on this photo — automatically shifts, scales (0% stretch), and rotates to match True North.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAlignerOpen(true)}
                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-bold text-white hover:bg-indigo-700 shadow-xs"
                  >
                    <Crosshair className="w-4 h-4" />
                    <span>Align by 2 Points</span>
                  </button>
                </div>

                {/* Status & Thumbnail Preview */}
                <div
                  className={`rounded-xl border p-3 flex flex-col sm:flex-row gap-3 items-start sm:items-center ${
                    hasUnappliedMapChanges
                      ? 'border-amber-300 bg-amber-50/70'
                      : 'border-emerald-200 bg-emerald-50/60'
                  }`}
                >
                  <img
                    src={draftPreviewMap.dataUrl}
                    alt="Background map preview"
                    className="w-28 h-20 object-contain rounded-lg border border-slate-300 bg-white shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          hasUnappliedMapChanges
                            ? 'bg-amber-200/80 text-amber-950'
                            : activeBgMap?.id === draftPreviewMap.id
                            ? 'bg-emerald-200/80 text-emerald-950'
                            : 'bg-slate-200 text-slate-800'
                        }`}
                      >
                        {hasUnappliedMapChanges
                          ? 'Review Settings & Accept Below'
                          : activeBgMap?.id === draftPreviewMap.id
                          ? 'Active on 3D Sketch'
                          : 'Saved Layer (Hidden on 3D)'}
                      </span>
                      {draftPreviewMap.rotationDeg !== undefined &&
                        Math.abs(draftPreviewMap.rotationDeg) > 0.05 && (
                          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-900">
                            2-Pt Rotated {draftPreviewMap.rotationDeg.toFixed(2)}°
                          </span>
                        )}
                      {draftPreviewMap.georeferenced && (
                        <span className="text-[11px] font-semibold text-sky-800">
                          Georeferenced
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {draftPreviewMap.fileName}
                    </div>
                    <div className="text-[11px] font-mono text-slate-600">
                      {draftPreviewMap.widthPx}×{draftPreviewMap.heightPx} px ·{' '}
                      {draftPreviewMap.sizeKb} KB
                    </div>
                  </div>
                </div>

                {/* Layer Name */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Layer Name (shown in 3D layer switcher)
                  </label>
                  <input
                    type="text"
                    value={mapNameStr}
                    onChange={(e) => setMapNameStr(e.target.value)}
                    placeholder="e.g. CAD Site Plan or Google Maps Aerial"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-semibold focus:border-sky-600 focus:outline-none"
                  />
                </div>

                {/* Coordinate Bounds Inputs (allow free editing without snapping to 0) */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      West Edge Min Easting (m)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={minEStr}
                      onChange={(e) => setMinEStr(e.target.value)}
                      placeholder="e.g. 532380"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-mono focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      East Edge Max Easting (m)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={maxEStr}
                      onChange={(e) => setMaxEStr(e.target.value)}
                      placeholder="e.g. 532450"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-mono focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      South Edge Min Northing (m)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={minNStr}
                      onChange={(e) => setMinNStr(e.target.value)}
                      placeholder="e.g. 181890"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-mono focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      North Edge Max Northing (m)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={maxNStr}
                      onChange={(e) => setMaxNStr(e.target.value)}
                      placeholder="e.g. 181950"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-mono focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Visibility & Contrast Controls */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                      <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                        Map Opacity {mapOpacityPct}%
                      </span>
                      <input
                        type="range"
                        min={15}
                        max={100}
                        value={mapOpacityPct}
                        onChange={(e) => setMapOpacityPct(Number(e.target.value))}
                        className="flex-1 accent-sky-600"
                      />
                    </div>

                    {data.points.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMinEStr(String(pointBounds.minEasting));
                          setMaxEStr(String(pointBounds.maxEasting));
                          setMinNStr(String(pointBounds.minNorthing));
                          setMaxNStr(String(pointBounds.maxNorthing));
                        }}
                        className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Fit to Points Extent
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-200/80">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={mapContrastBoost}
                        onChange={(e) => setMapContrastBoost(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-sky-600"
                      />
                      <span>Boost CAD Line Contrast (darken thin lines)</span>
                    </label>

                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-medium text-slate-600 whitespace-nowrap">
                        3D Ground Opacity {Math.round((data.surfaceOpacity ?? 0.56) * 100)}%
                      </span>
                      <input
                        type="range"
                        min={20}
                        max={95}
                        value={Math.round((data.surfaceOpacity ?? 0.56) * 100)}
                        onChange={(e) =>
                          updateData((prev) => ({
                            ...prev,
                            surfaceOpacity: Number(e.target.value) / 100,
                          }))
                        }
                        className="w-24 accent-sky-600"
                      />
                    </div>
                  </div>
                </div>

                {/* Explicit Accept / Apply Action Bar */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleAcceptBackgroundMap(true)}
                    className="inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 shadow-xs"
                  >
                    <Check className="w-4 h-4" />
                    <span>Accept &amp; Show on 3D Sketch</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAcceptBackgroundMap(false)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Eye className="w-4 h-4 text-sky-700" />
                    <span>Accept (Stay Here)</span>
                  </button>

                  {stagedMap && editingBgMap && (
                    <button
                      type="button"
                      onClick={() => {
                        setStagedMap(null);
                        setPendingMapFile(null);
                        setReplaceTargetMapId(null);
                      }}
                      className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel Draft
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Heatmap & Trigger Configurator Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Flame className="w-4 h-4 text-amber-600" />
                  <span>Heatmap &amp; Trigger Thresholds</span>
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Configure movement thresholds (mm) and colours displayed on the 3D sketch,
                  ground surface mesh, and displacement graphs.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={data.heatmap.enabled}
                  onChange={(e) =>
                    updateHeatmap((hm) => ({ ...hm, enabled: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-sky-600"
                />
                <span className="text-xs font-bold text-slate-800">Heatmap On</span>
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => updateHeatmap((hm) => ({ ...hm, mode: 'abs' }))}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-semibold ${
                    data.heatmap.mode === 'abs'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Magnitude |Δ| (mm)
                </button>
                <button
                  type="button"
                  onClick={() => updateHeatmap((hm) => ({ ...hm, mode: 'signed' }))}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-semibold ${
                    data.heatmap.mode === 'signed'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Signed (Settle vs Heave)
                </button>
              </div>

              <label className="inline-flex min-h-[34px] items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={data.heatmap.smoothGradient}
                  onChange={(e) =>
                    updateHeatmap((hm) => ({ ...hm, smoothGradient: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-sky-600"
                />
                <span>Smooth Colour Blend</span>
              </label>
            </div>

            <div className="space-y-2">
              {[...data.heatmap.triggers]
                .sort((a, b) => a.thresholdMm - b.thresholdMm)
                .map((trig) => (
                  <div
                    key={trig.id}
                    className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2"
                  >
                    <input
                      type="color"
                      value={trig.color}
                      onChange={(e) =>
                        handleUpdateTrigger(trig.id, { color: e.target.value })
                      }
                      aria-label={`Color for ${trig.label}`}
                      className="h-9 w-10 rounded border border-slate-300 bg-white cursor-pointer p-0.5 shrink-0"
                    />
                    <input
                      type="text"
                      value={trig.label}
                      onChange={(e) =>
                        handleUpdateTrigger(trig.id, { label: e.target.value })
                      }
                      placeholder="Trigger name"
                      className="flex-1 min-w-0 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-xs text-slate-500">≥</span>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={trig.thresholdMm}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= 0) {
                            handleUpdateTrigger(trig.id, { thresholdMm: v });
                          }
                        }}
                        className="w-16 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono text-right"
                      />
                      <span className="text-xs font-mono text-slate-600">mm</span>
                    </div>
                    {data.heatmap.triggers.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateHeatmap((hm) => ({
                            ...hm,
                            triggers: hm.triggers.filter((t) => t.id !== trig.id),
                          }))
                        }
                        aria-label={`Remove ${trig.label}`}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
            </div>

            {/* Add Trigger Row */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
              <input
                type="color"
                value={newTrigColor}
                onChange={(e) => setNewTrigColor(e.target.value)}
                aria-label="New trigger color"
                className="h-9 w-10 rounded border border-slate-300 bg-white cursor-pointer p-0.5"
              />
              <input
                type="text"
                value={newTrigLabel}
                onChange={(e) => setNewTrigLabel(e.target.value)}
                placeholder="New trigger label (e.g. Critical)"
                className="flex-1 min-w-[140px] min-h-[36px] rounded-lg border border-slate-300 px-2.5 text-xs"
              />
              <input
                type="number"
                step="0.5"
                min="0"
                value={newTrigMm}
                onChange={(e) => setNewTrigMm(e.target.value)}
                className="w-16 min-h-[36px] rounded-lg border border-slate-300 px-2 text-xs font-mono text-right"
              />
              <span className="text-xs text-slate-500">mm</span>
              <button
                type="button"
                onClick={handleAddTrigger}
                className="min-h-[36px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Add Trigger
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Levels Upload Match Preview Modal */}
      {levelsModal && levelsMatchPreview && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Match Levels Upload by Point ID
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                File: {levelsModal.fileName} ({levelsModal.parsed.epochs.length} survey{' '}
                {levelsModal.parsed.epochs.length === 1 ? 'column' : 'epochs'} detected)
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  <span>Matched Point IDs ({levelsMatchPreview.matched.length})</span>
                </div>
                <p className="mt-1 font-mono text-emerald-800 break-words">
                  {levelsMatchPreview.matched.slice(0, 12).join(', ')}
                  {levelsMatchPreview.matched.length > 12 ? '…' : ''}
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <div className="font-bold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  <span>Unmatched ({levelsMatchPreview.unmatched.length})</span>
                </div>
                <p className="mt-1 font-mono text-amber-800 break-words">
                  {levelsMatchPreview.unmatched.length === 0
                    ? 'None — all IDs match!'
                    : levelsMatchPreview.unmatched.slice(0, 10).join(', ')}
                </p>
              </div>
            </div>

            {levelsModal.parsed.epochs.length === 1 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Survey Date &amp; Time
                  </label>
                  <input
                    type="datetime-local"
                    value={levelsModal.singleTimestamp}
                    onChange={(e) =>
                      setLevelsModal((prev) =>
                        prev ? { ...prev, singleTimestamp: e.target.value } : null
                      )
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Survey Label
                  </label>
                  <input
                    type="text"
                    value={levelsModal.singleLabel}
                    onChange={(e) =>
                      setLevelsModal((prev) =>
                        prev ? { ...prev, singleLabel: e.target.value } : null
                      )
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Operator / Surveyor (optional)
              </label>
              <input
                type="text"
                value={levelsModal.operator}
                onChange={(e) =>
                  setLevelsModal((prev) =>
                    prev ? { ...prev, operator: e.target.value } : null
                  )
                }
                placeholder="e.g. Site Survey Team"
                className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLevelsModal(null)}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={levelsMatchPreview.matched.length === 0}
                onClick={handleConfirmLevelsImport}
                className="min-h-[40px] rounded-xl bg-sky-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300"
              >
                Import Matched Levels
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2-Point CAD / Survey Grid -> Photo Aligner Modal */}
      {alignerOpen && draftPreviewMap && (
        <BackgroundMapAlignerModal
          isOpen={alignerOpen}
          targetMap={{
            ...draftPreviewMap,
            name:
              mapNameStr.trim() ||
              draftPreviewMap.name ||
              draftPreviewMap.fileName.replace(/\.[^/.]+$/, ''),
          }}
          referenceMaps={savedBgMaps}
          points={data.points}
          referenceLines={referenceLines}
          onClose={() => setAlignerOpen(false)}
          onApply={(patch, updatedName) => {
            const base = stagedMap ?? editingBgMap;
            if (!base) return;
            const layerId = base.id || `bg-${Date.now()}`;
            const layerName =
              updatedName?.trim() ||
              mapNameStr.trim() ||
              base.name ||
              base.fileName.replace(/\.[^/.]+$/, '') ||
              'Aligned Photo';
            const aligned: LevellingBackgroundMap = {
              ...base,
              ...patch,
              id: layerId,
              name: layerName,
              opacity: Math.max(0.15, Math.min(1, mapOpacityPct / 100)),
              contrastBoost: mapContrastBoost,
            };
            const nextList = savedBgMaps.some((m) => m.id === layerId)
              ? savedBgMaps.map((m) => (m.id === layerId ? aligned : m))
              : [...savedBgMaps, aligned];
            updateData((prev) => withUpdatedBackgroundMaps(prev, nextList, layerId));
            setEditingMapId(layerId);
            setStagedMap(null);
            setPendingMapFile(null);
            setReplaceTargetMapId(null);
            setAlignerOpen(false);
            setActiveTab('view3d');
            onNotify(
              `Aligned "${layerName}" by 2 points (${(aligned.rotationDeg ?? 0).toFixed(
                1
              )}°) & displayed on 3D Sketch`
            );
          }}
        />
      )}
    </div>
  );
}

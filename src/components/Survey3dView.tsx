import { ChangeEvent, Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Eye,
  EyeOff,
  FileDown,
  FileSpreadsheet,
  FileUp,
  FolderPlus,
  Info,
  LineChart,
  MapPin,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  LevellingTriggerLevel,
  Project,
  ProjectSurvey3dData,
  ReadingUnit,
  Survey3dEpoch,
  Survey3dPoint,
  Survey3dSetup,
} from '../types/extensometer';
import {
  MISSING_READING_PRESETS,
  ParsedSurvey3dUploadResult,
  SURVEY3D_SETUP_PALETTE,
  computeLateralMovementMm,
  computePointPerpendicularMm,
  computeSurvey3dDisplacements,
  createDefaultSurvey3dData,
  createSampleSurvey3dData,
  getPointCoordFromEpoch,
  getPointMissingNoteFromEpoch,
  parseSurvey3dCoordinatesExcel,
  parseSurvey3dEpochsExcel,
  resolvePointStructureLine,
  sortSurvey3dEpochsChronologically,
} from '../utils/survey3dUtils';
import { normalizePointKey } from '../utils/levellingUtils';
import { formatDateTimeShort, roundPrecision } from '../utils/calculations';
import {
  downloadSurvey3dCoordinatesTemplateExcel,
  downloadSurvey3dEpochsTemplateExcel,
  exportSurvey3dPositionTableToExcel,
  exportSurvey3dToExcel,
} from '../utils/excel';
import {
  Survey3dGraphAxis,
  Survey3dPdfReportSections,
  exportSurvey3dReportPdf,
} from '../utils/schematicExport';
import { Survey3dMapAndSketches } from './Survey3dMapAndSketches';
import { Survey3dGraphsView } from './Survey3dGraphsView';
import { Survey3dCheckPanel } from './Survey3dCheckPanel';
import { FormulaTopic, Survey3dFormulaModal } from './Survey3dFormulaModal';
import { SectionGuideButton } from './SectionGuideModal';

interface Survey3dViewProps {
  project: Project;
  projects: Project[];
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string, unit: ReadingUnit, client?: string) => void;
  onDeleteProject: (projectId: string) => void;
  onSaveSurvey3dData: (projectId: string, data: ProjectSurvey3dData) => void;
  onMoveSurvey3dData?: (
    fromProjectId: string,
    toProjectId: string,
    mode: 'replace' | 'merge'
  ) => void;
  onNotify: (message: string) => void;
}

type Survey3dTab = 'map_sketches' | 'check' | 'graphs' | 'data';

function fmtMm(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
}

function fmtMatrixDiffMm(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '—';
  if (Math.abs(v - Math.round(v)) < 0.05) {
    const rounded = Math.round(v);
    return rounded === 0 ? '0' : String(rounded);
  }
  return v.toFixed(1);
}

function formatDotDate(timestamp: string | undefined, includeTime = false): string {
  if (!timestamp) return '—';
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return timestamp;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  if (!includeTime) return `${dd}.${mm}.${yyyy}`;
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
}

export function Survey3dView({
  project,
  projects,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onSaveSurvey3dData,
  onMoveSurvey3dData,
  onNotify,
}: Survey3dViewProps) {
  const data = useMemo<ProjectSurvey3dData>(
    () => project.survey3dData ?? createDefaultSurvey3dData(),
    [project.survey3dData]
  );

  const [activeTab, setActiveTab] = useState<Survey3dTab>('map_sketches');
  const [selectedSurveyId, setSelectedSurveyId] = useState<string>('');
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [resumeEpochId, setResumeEpochId] = useState<string | null>(null);
  const [formulaModalTopic, setFormulaModalTopic] = useState<FormulaTopic | null>(null);

  const [hiddenSetNames, setHiddenSetNames] = useState<Set<string>>(() => new Set());
  const [hiddenSinglePointIds, setHiddenSinglePointIds] = useState<Set<string>>(
    () => new Set()
  );
  const [hiddenSurveyIds, setHiddenSurveyIds] = useState<Set<string>>(() => new Set());
  const [showTableCoords, setShowTableCoords] = useState<boolean>(true);
  const [showLateralMovement, setShowLateralMovement] = useState<boolean>(false);
  const [showPerpMovement, setShowPerpMovement] = useState<boolean>(false);

  // Missing-reading note inline editor modal state
  const [editingMissingNote, setEditingMissingNote] = useState<{
    epochId: string;
    pointId: string;
    pointLabel: string;
    setLabel: string;
    note: string;
  } | null>(null);

  // PDF Report section chooser modal state
  const [pdfOptionsModalOpen, setPdfOptionsModalOpen] = useState<boolean>(false);
  const [pdfExporting, setPdfExporting] = useState<boolean>(false);
  const [pdfSections, setPdfSections] = useState<Survey3dPdfReportSections>({
    includeMetadataSummary: true,
    includeMapSnapshot: true,
    includeGraphs: true,
    graphAxes: ['easting', 'northing', 'elevation', 'lateral'],
    includeDisplacementsSummary: true,
    includeFormulasReference: true,
    includePositionMonitoringTable: true,
    includePositionTableCoords: true,
    includePositionTableLateral: false,
    includePositionTablePerp: false,
    includeChronologicalHistory: true,
  });

  // Project controls
  const [showNewProjForm, setShowNewProjForm] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjClient, setNewProjClient] = useState('');
  const [confirmDeleteProj, setConfirmDeleteProj] = useState(false);
  const [confirmClearData, setConfirmClearData] = useState(false);
  const [showMoveProjPanel, setShowMoveProjPanel] = useState(false);
  const [moveTargetProjId, setMoveTargetProjId] = useState('');

  // Excel import refs & modal
  const coordInputRef = useRef<HTMLInputElement | null>(null);
  const epochsInputRef = useRef<HTMLInputElement | null>(null);
  const mapCaptureFnRef = useRef<(() => Promise<string | null>) | null>(null);
  const lastMapSnapshotRef = useRef<string | null>(null);

  const [epochsModal, setEpochsModal] = useState<{
    parsed: ParsedSurvey3dUploadResult;
    fileName: string;
    singleLabel: string;
    singleTimestamp: string;
    operator: string;
  } | null>(null);

  // Setup Add/Edit form
  const [showAddSetup, setShowAddSetup] = useState(false);
  const [editingSetupId, setEditingSetupId] = useState<string | null>(null);
  const [setupName, setSetupName] = useState('');
  const [setupE, setSetupE] = useState('');
  const [setupN, setSetupN] = useState('');
  const [setupZ, setSetupZ] = useState('');
  const [setupColor, setSetupColor] = useState(SURVEY3D_SETUP_PALETTE[0]);
  const [setupNotes, setSetupNotes] = useState('');

  // Point Add/Edit form
  const [showAddPoint, setShowAddPoint] = useState(false);
  const [editingPointId, setEditingPointId] = useState<string | null>(null);
  const [ptIdStr, setPtIdStr] = useState('');
  const [ptSetStr, setPtSetStr] = useState('Prism Group');
  const [ptE, setPtE] = useState('');
  const [ptN, setPtN] = useState('');
  const [ptZ, setPtZ] = useState('');
  const [ptSetupIds, setPtSetupIds] = useState<string[]>([]);
  const [ptNotes, setPtNotes] = useState('');

  // Trigger custom form
  const [newTrigLabel, setNewTrigLabel] = useState('');
  const [newTrigMm, setNewTrigMm] = useState('18');
  const [newTrigColor, setNewTrigColor] = useState('#9333EA');

  const updateData = (updater: (prev: ProjectSurvey3dData) => ProjectSurvey3dData) => {
    const next = updater(data);
    onSaveSurvey3dData(project.id, next);
  };

  const sortedSurveys = useMemo(
    () => sortSurvey3dEpochsChronologically(data.surveys),
    [data.surveys]
  );

  const effectiveSelectedSurveyId = useMemo(() => {
    if (selectedSurveyId && sortedSurveys.some((s) => s.id === selectedSurveyId)) {
      return selectedSurveyId;
    }
    return sortedSurveys[sortedSurveys.length - 1]?.id ?? '';
  }, [selectedSurveyId, sortedSurveys]);

  const computed = useMemo(
    () => computeSurvey3dDisplacements(data, effectiveSelectedSurveyId || undefined),
    [data, effectiveSelectedSurveyId]
  );

  const hasDuplicateSurveyDay = useMemo(() => {
    const seen = new Set<string>();
    for (const s of sortedSurveys) {
      const d = new Date(s.timestamp);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (seen.has(key)) return true;
      seen.add(key);
    }
    return false;
  }, [sortedSurveys]);

  const matrixTargetSets = useMemo(() => {
    const visibleTimeline = sortedSurveys.filter((s) => !hiddenSurveyIds.has(s.id));
    const idxSelected = effectiveSelectedSurveyId
      ? visibleTimeline.findIndex((s) => s.id === effectiveSelectedSurveyId)
      : -1;
    const timeline =
      idxSelected >= 0 ? visibleTimeline.slice(0, idxSelected + 1) : visibleTimeline;
    const nonBase = timeline.filter((s) => s.id !== computed.baselineSurvey?.id);
    return nonBase.slice(-3).map((epoch) => {
      const idx = timeline.findIndex((s) => s.id === epoch.id);
      const prevEpoch =
        idx > 0
          ? timeline[idx - 1]
          : computed.baselineSurvey && computed.baselineSurvey.id !== epoch.id
          ? computed.baselineSurvey
          : null;
      const showPrev = Boolean(
        prevEpoch && prevEpoch.id !== computed.baselineSurvey?.id
      );
      return { epoch, prevEpoch, showPrev };
    });
  }, [sortedSurveys, hiddenSurveyIds, effectiveSelectedSurveyId, computed.baselineSurvey]);

  const effectiveHiddenPointIds = useMemo(() => {
    const set = new Set<string>(hiddenSinglePointIds);
    for (const pt of data.points) {
      if (hiddenSetNames.has(pt.setName || 'Prism Group')) {
        set.add(pt.id);
      }
    }
    return set;
  }, [data.points, hiddenSetNames, hiddenSinglePointIds]);

  const maxAbsMovementMm = useMemo(() => {
    let maxAbs = 0;
    for (const r of computed.rows) {
      if (effectiveHiddenPointIds.has(r.point.id)) continue;
      if (r.maxAbsBaseMm !== null && r.maxAbsBaseMm > maxAbs) {
        maxAbs = r.maxAbsBaseMm;
      }
    }
    return roundPrecision(maxAbs, 1);
  }, [computed.rows, effectiveHiddenPointIds]);

  // Keep fresh map snapshot cached whenever user is on Map tab
  useEffect(() => {
    if (activeTab !== 'map_sketches') return;
    const t = setTimeout(async () => {
      const snap = await mapCaptureFnRef.current?.();
      if (snap) lastMapSnapshotRef.current = snap;
    }, 350);
    return () => clearTimeout(t);
  }, [activeTab, data]);

  // Visibility toggles
  const toggleSet = (setName: string) => {
    setHiddenSetNames((prev) => {
      const next = new Set(prev);
      if (next.has(setName)) next.delete(setName);
      else next.add(setName);
      return next;
    });
  };

  const togglePoint = (ptId: string) => {
    setHiddenSinglePointIds((prev) => {
      const next = new Set(prev);
      if (next.has(ptId)) next.delete(ptId);
      else next.add(ptId);
      return next;
    });
  };

  const toggleSurveyId = (surveyId: string) => {
    setHiddenSurveyIds((prev) => {
      const next = new Set(prev);
      if (next.has(surveyId)) next.delete(surveyId);
      else next.add(surveyId);
      return next;
    });
  };

  const showAllPoints = () => {
    setHiddenSetNames(new Set());
    setHiddenSinglePointIds(new Set());
  };

  const hideAllPoints = () => {
    setHiddenSinglePointIds(new Set(data.points.map((p) => p.id)));
  };

  // Upload Prism Coordinates Excel
  const handleCoordFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await parseSurvey3dCoordinatesExcel(file);
      updateData((prev) => {
        const existingSetups = [...prev.setups];
        const setupNameToId = new Map<string, string>();
        for (const s of existingSetups) {
          setupNameToId.set(s.name.trim().toLowerCase(), s.id);
        }

        // Compute rough centroid of imported points for auto-created setups
        const avgE =
          res.points.reduce((acc, p) => acc + (p.baseEasting ?? 0), 0) /
          Math.max(1, res.points.length);
        const avgN =
          res.points.reduce((acc, p) => acc + (p.baseNorthing ?? 0), 0) /
          Math.max(1, res.points.length);

        res.setupNamesFound.forEach((rawName, idx) => {
          const norm = rawName.trim().toLowerCase();
          if (!setupNameToId.has(norm)) {
            const newId = `stn-${Date.now()}-${idx}`;
            setupNameToId.set(norm, newId);
            existingSetups.push({
              id: newId,
              name: rawName,
              easting: roundPrecision(avgE - 12 + idx * 14, 2),
              northing: roundPrecision(avgN - 12, 2),
              elevation: res.points[0]?.baseElevation ?? null,
              color: SURVEY3D_SETUP_PALETTE[existingSetups.length % SURVEY3D_SETUP_PALETTE.length],
              notes: 'Auto-created from Excel Setup column (update station coordinates if needed)',
            });
          }
        });

        const byKey = new Map<string, Survey3dPoint>();
        const merged = [...prev.points];
        for (const p of merged) byKey.set(normalizePointKey(p.pointId), p);

        for (const inc of res.points) {
          const resolvedSetupIds = (inc.assignedSetupIds ?? [])
            .map((tok) => setupNameToId.get(tok.trim().toLowerCase()) ?? tok)
            .filter(Boolean);
          const cleanInc: Survey3dPoint = {
            ...inc,
            assignedSetupIds: resolvedSetupIds.length > 0 ? resolvedSetupIds : undefined,
          };
          const key = normalizePointKey(inc.pointId);
          const existing = byKey.get(key);
          if (existing) {
            existing.setName = cleanInc.setName || existing.setName;
            existing.baseEasting = cleanInc.baseEasting;
            existing.baseNorthing = cleanInc.baseNorthing;
            existing.baseElevation = cleanInc.baseElevation;
            if (cleanInc.assignedSetupIds) {
              existing.assignedSetupIds = cleanInc.assignedSetupIds;
            }
          } else {
            merged.push(cleanInc);
            byKey.set(key, cleanInc);
          }
        }
        return {
          ...prev,
          setups: existingSetups,
          points: merged,
        };
      });
      onNotify(
        `Imported ${res.points.length} 3D prism point(s)${
          res.setupNamesFound.length > 0
            ? ` and linked ${res.setupNamesFound.length} setup(s)`
            : ''
        }.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not parse coordinates Excel.');
    }
  };

  // Upload Survey Sets Excel (opens preview modal)
  const handleEpochsFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseSurvey3dEpochsExcel(file);
      setEpochsModal({
        parsed,
        fileName: file.name,
        singleLabel: parsed.epochs[0]?.suggestedLabel || 'Imported 3D Set',
        singleTimestamp:
          parsed.epochs[0]?.suggestedTimestamp || new Date().toISOString().slice(0, 16),
        operator: '',
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not parse 3D survey Excel.');
    }
  };

  const epochsPreviewStats = useMemo(() => {
    if (!epochsModal) return null;
    const knownKeys = new Set(data.points.map((p) => normalizePointKey(p.pointId)));
    const matchedIds: string[] = [];
    const unmatchedIds: string[] = [];
    for (const rawId of epochsModal.parsed.rawPointIds) {
      if (knownKeys.has(normalizePointKey(rawId))) {
        matchedIds.push(rawId);
      } else {
        unmatchedIds.push(rawId);
      }
    }
    return { matchedIds, unmatchedIds };
  }, [epochsModal, data.points]);

  const confirmImportEpochsModal = (alsoCreateUnmatchedPoints: boolean) => {
    if (!epochsModal) return;
    const { parsed, singleLabel, singleTimestamp, operator } = epochsModal;

    const newSurveys: Survey3dEpoch[] = parsed.epochs.map((ep, idx) => ({
      id: `s3d-ep-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp:
        parsed.epochs.length === 1 ? singleTimestamp : ep.suggestedTimestamp,
      label: parsed.epochs.length === 1 ? singleLabel : ep.suggestedLabel,
      operator: operator.trim() || undefined,
      coordsByPointId: { ...ep.coordsByPointId },
      missingNotesByPointId:
        ep.missingNotesByPointId && Object.keys(ep.missingNotesByPointId).length > 0
          ? { ...ep.missingNotesByPointId }
          : undefined,
    }));

    updateData((prev) => {
      const nextPoints = [...prev.points];
      if (alsoCreateUnmatchedPoints) {
        const known = new Set(nextPoints.map((p) => normalizePointKey(p.pointId)));
        const firstEp = newSurveys[0];
        for (const rawId of parsed.rawPointIds) {
          const k = normalizePointKey(rawId);
          if (known.has(k)) continue;
          const firstCoord = firstEp?.coordsByPointId[rawId];
          nextPoints.push({
            id: `s3d-pt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            pointId: rawId,
            setName: 'Imported Prisms',
            baseEasting: firstCoord?.easting ?? null,
            baseNorthing: firstCoord?.northing ?? null,
            baseElevation: firstCoord?.elevation ?? null,
          });
          known.add(k);
        }
      }
      const combined = sortSurvey3dEpochsChronologically([
        ...prev.surveys,
        ...newSurveys,
      ]);
      return {
        ...prev,
        points: nextPoints,
        surveys: combined,
        baselineSurveyId: prev.baselineSurveyId ?? combined[0]?.id,
      };
    });

    if (newSurveys.length > 0) {
      setSelectedSurveyId(newSurveys[newSurveys.length - 1].id);
    }
    setEpochsModal(null);
    onNotify(`Imported ${newSurveys.length} 3D survey epoch(s).`);
  };

  // Setup CRUD
  const openAddSetupForm = (st?: Survey3dSetup) => {
    if (st) {
      setEditingSetupId(st.id);
      setSetupName(st.name);
      setSetupE(String(st.easting));
      setSetupN(String(st.northing));
      setSetupZ(st.elevation !== null && st.elevation !== undefined ? String(st.elevation) : '');
      setSetupColor(st.color);
      setSetupNotes(st.notes || '');
    } else {
      setEditingSetupId(null);
      setSetupName(`STN-0${data.setups.length + 1}`);
      const refPt = data.points[0];
      setSetupE(refPt?.baseEasting !== null && refPt?.baseEasting !== undefined ? String(roundPrecision(refPt.baseEasting - 15, 2)) : '532385');
      setSetupN(refPt?.baseNorthing !== null && refPt?.baseNorthing !== undefined ? String(roundPrecision(refPt.baseNorthing + 10, 2)) : '181910');
      setSetupZ(refPt?.baseElevation !== null && refPt?.baseElevation !== undefined ? String(refPt.baseElevation) : '');
      setSetupColor(
        SURVEY3D_SETUP_PALETTE[data.setups.length % SURVEY3D_SETUP_PALETTE.length]
      );
      setSetupNotes('');
    }
    setShowAddSetup(true);
  };

  const handleSaveSetup = (e: React.FormEvent) => {
    e.preventDefault();
    const name = setupName.trim();
    const ev = Number(setupE);
    const nv = Number(setupN);
    const zv = setupZ.trim() ? Number(setupZ) : null;
    if (!name || !Number.isFinite(ev) || !Number.isFinite(nv)) {
      onNotify('Enter valid Setup Name, Easting, and Northing.');
      return;
    }

    updateData((prev) => {
      if (editingSetupId) {
        return {
          ...prev,
          setups: prev.setups.map((s) =>
            s.id === editingSetupId
              ? {
                  ...s,
                  name,
                  easting: roundPrecision(ev, 4),
                  northing: roundPrecision(nv, 4),
                  elevation: zv !== null && Number.isFinite(zv) ? roundPrecision(zv, 4) : null,
                  color: setupColor,
                  notes: setupNotes.trim() || undefined,
                }
              : s
          ),
        };
      }
      const created: Survey3dSetup = {
        id: `stn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name,
        easting: roundPrecision(ev, 4),
        northing: roundPrecision(nv, 4),
        elevation: zv !== null && Number.isFinite(zv) ? roundPrecision(zv, 4) : null,
        color: setupColor,
        notes: setupNotes.trim() || undefined,
      };
      return {
        ...prev,
        setups: [...prev.setups, created],
      };
    });
    setShowAddSetup(false);
    setEditingSetupId(null);
    onNotify(editingSetupId ? `Updated setup "${name}"` : `Added setup "${name}"`);
  };

  // Point CRUD
  const openAddPointForm = (pt?: Survey3dPoint) => {
    if (pt) {
      setEditingPointId(pt.id);
      setPtIdStr(pt.pointId);
      setPtSetStr(pt.setName || 'Prism Group');
      setPtE(pt.baseEasting !== null ? String(pt.baseEasting) : '');
      setPtN(pt.baseNorthing !== null ? String(pt.baseNorthing) : '');
      setPtZ(pt.baseElevation !== null ? String(pt.baseElevation) : '');
      setPtSetupIds(pt.assignedSetupIds ?? []);
      setPtNotes(pt.notes || '');
    } else {
      setEditingPointId(null);
      setPtIdStr(`MP-${String(data.points.length + 1).padStart(2, '0')}`);
      setPtSetStr(data.points[0]?.setName || 'Prism Group');
      setPtE('');
      setPtN('');
      setPtZ('');
      setPtSetupIds(data.setups[0] ? [data.setups[0].id] : []);
      setPtNotes('');
    }
    setShowAddPoint(true);
  };

  const handleSavePoint = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = ptIdStr.trim();
    const eVal = Number(ptE);
    const nVal = Number(ptN);
    const zVal = ptZ.trim() ? Number(ptZ) : null;
    if (!cleanId || !Number.isFinite(eVal) || !Number.isFinite(nVal)) {
      onNotify('Enter valid Point ID, Easting, and Northing.');
      return;
    }

    updateData((prev) => {
      if (editingPointId) {
        return {
          ...prev,
          points: prev.points.map((p) =>
            p.id === editingPointId
              ? {
                  ...p,
                  pointId: cleanId,
                  setName: ptSetStr.trim() || 'Prism Group',
                  assignedSetupIds: ptSetupIds,
                  baseEasting: roundPrecision(eVal, 4),
                  baseNorthing: roundPrecision(nVal, 4),
                  baseElevation:
                    zVal !== null && Number.isFinite(zVal)
                      ? roundPrecision(zVal, 4)
                      : null,
                  notes: ptNotes.trim() || undefined,
                }
              : p
          ),
        };
      }
      const created: Survey3dPoint = {
        id: `s3d-pt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        pointId: cleanId,
        setName: ptSetStr.trim() || 'Prism Group',
        assignedSetupIds: ptSetupIds,
        baseEasting: roundPrecision(eVal, 4),
        baseNorthing: roundPrecision(nVal, 4),
        baseElevation:
          zVal !== null && Number.isFinite(zVal) ? roundPrecision(zVal, 4) : null,
        notes: ptNotes.trim() || undefined,
      };
      return {
        ...prev,
        points: [...prev.points, created],
      };
    });
    setShowAddPoint(false);
    setEditingPointId(null);
    onNotify(editingPointId ? `Updated prism ${cleanId}` : `Added prism ${cleanId}`);
  };

  const handleSaveRunEpoch = (epoch: Survey3dEpoch) => {
    updateData((prev) => {
      const exists = prev.surveys.some((s) => s.id === epoch.id);
      const nextSurveys = exists
        ? prev.surveys.map((s) => (s.id === epoch.id ? epoch : s))
        : [...prev.surveys, epoch];
      const sorted = sortSurvey3dEpochsChronologically(nextSurveys);
      return {
        ...prev,
        surveys: sorted,
        baselineSurveyId: prev.baselineSurveyId ?? sorted[0]?.id,
      };
    });
  };

  const saveMissingNoteForEpochPoint = (
    epochId: string,
    pointId: string,
    noteText: string
  ) => {
    const trimmed = noteText.trim();
    const normTarget = normalizePointKey(pointId);
    updateData((prev) => ({
      ...prev,
      surveys: prev.surveys.map((sv) => {
        if (sv.id !== epochId) return sv;
        const nextNotes: Record<string, string> = {
          ...(sv.missingNotesByPointId ?? {}),
        };
        for (const k of Object.keys(nextNotes)) {
          if (normalizePointKey(k) === normTarget && k !== pointId) {
            delete nextNotes[k];
          }
        }
        if (trimmed) {
          nextNotes[pointId] = trimmed;
        } else {
          delete nextNotes[pointId];
        }
        return {
          ...sv,
          missingNotesByPointId:
            Object.keys(nextNotes).length > 0 ? nextNotes : undefined,
        };
      }),
    }));
    onNotify(
      trimmed
        ? `Saved note "${trimmed}" for ${pointId}`
        : `Cleared no-reading note for ${pointId}`
    );
  };

  const openPdfChooserModal = () => {
    const hasWalls = (data.structureLines ?? []).length > 0;
    setPdfSections((prev) => ({
      ...prev,
      graphAxes:
        prev.graphAxes && prev.graphAxes.length > 0
          ? hasWalls
            ? prev.graphAxes
            : prev.graphAxes.filter((ax) => ax !== 'perpendicular')
          : [
              'easting',
              'northing',
              'elevation',
              'lateral',
              ...(hasWalls ? (['perpendicular'] as const) : []),
            ],
      includePositionTableCoords: showTableCoords,
      includePositionTableLateral: showLateralMovement,
      includePositionTablePerp: showPerpMovement,
    }));
    setPdfOptionsModalOpen(true);
  };

  const handleConfirmPdfExport = async () => {
    setPdfExporting(true);
    try {
      const freshSnap = pdfSections.includeMapSnapshot
        ? await mapCaptureFnRef.current?.()
        : null;
      const snap = pdfSections.includeMapSnapshot
        ? freshSnap || lastMapSnapshotRef.current
        : null;
      const res = await exportSurvey3dReportPdf({
        projectId: project.id,
        projectName: project.name,
        client: project.client,
        survey3d: data,
        selectedSurveyId: effectiveSelectedSurveyId,
        mapSnapshotDataUrl: snap,
        hiddenPointIds: effectiveHiddenPointIds,
        hiddenSurveyIds,
        includeTableCoords:
          pdfSections.includePositionTableCoords ?? showTableCoords,
        includeTableLateral:
          pdfSections.includePositionTableLateral ?? showLateralMovement,
        includeTablePerp:
          pdfSections.includePositionTablePerp ?? showPerpMovement,
        sections: pdfSections,
      });
      setPdfOptionsModalOpen(false);
      onNotify(res.message);
    } finally {
      setPdfExporting(false);
    }
  };

  const otherProjects = projects.filter((p) => p.id !== project.id);

  return (
    <div className="space-y-4">
      <input
        ref={coordInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleCoordFileChange}
        className="hidden"
      />
      <input
        ref={epochsInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleEpochsFileChange}
        className="hidden"
      />

      {/* Project Bar (with Move to Project if accidentally created in wrong project) */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="s3d-project-select"
              className="text-xs font-bold uppercase tracking-wide text-slate-500"
            >
              Project:
            </label>
            <select
              id="s3d-project-select"
              value={project.id}
              onChange={(e) => {
                setConfirmDeleteProj(false);
                setConfirmClearData(false);
                setShowMoveProjPanel(false);
                onSelectProject(e.target.value);
              }}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.survey3dData?.points.length
                    ? ` (${p.survey3dData.points.length} prisms)`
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

            <button
              type="button"
              onClick={() => {
                const sample = createSampleSurvey3dData();
                onSaveSurvey3dData(project.id, sample);
                setSelectedSurveyId(
                  sample.surveys[sample.surveys.length - 1]?.id ?? ''
                );
                onNotify('Loaded 2-setup 3D Surveys example job (9 prisms, 4 epochs)');
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <Sparkles className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              <span>Load Example Job</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {otherProjects.length > 0 &&
              onMoveSurvey3dData &&
              (data.points.length > 0 ||
                data.surveys.length > 0 ||
                data.setups.length > 0 ||
                data.sketches.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setMoveTargetProjId((cur) => cur || otherProjects[0].id);
                    setShowMoveProjPanel((v) => !v);
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-900 hover:bg-indigo-100"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Move to Project</span>
                </button>
              )}

            {(data.points.length > 0 ||
              data.surveys.length > 0 ||
              data.sketches.length > 0) &&
              (!confirmClearData ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearData(true)}
                  className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Trash2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Clear 3D Data</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1">
                  <span className="text-xs font-semibold text-amber-900">
                    Clear 3D job?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onSaveSurvey3dData(project.id, createDefaultSurvey3dData());
                      setConfirmClearData(false);
                      onNotify('Cleared 3D Surveys data for this project');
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

        {/* New Project Form */}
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
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Move 3D Surveys Job to Another Project */}
        {showMoveProjPanel && otherProjects.length > 0 && onMoveSurvey3dData && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-indigo-950">
                  Move 3D Surveys Job to Another Project
                </div>
                <div className="text-xs text-indigo-800">
                  Moves all setups, prisms, survey epochs, and sketches out of &ldquo;
                  {project.name}&rdquo; without touching MagEx, VWP, or Levelling data.
                </div>
              </div>
              <select
                value={moveTargetProjId}
                onChange={(e) => setMoveTargetProjId(e.target.value)}
                className="min-h-[38px] rounded-lg border border-indigo-300 bg-white px-3 text-xs font-semibold text-slate-900"
              >
                {otherProjects.map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.name}
                    {op.survey3dData?.points.length
                      ? ` (has ${op.survey3dData.points.length} pts)`
                      : ' (empty)'}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onMoveSurvey3dData(project.id, moveTargetProjId, 'merge');
                  setShowMoveProjPanel(false);
                }}
                className="min-h-[36px] rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Move &amp; Merge with Target
              </button>
              <button
                type="button"
                onClick={() => {
                  onMoveSurvey3dData(project.id, moveTargetProjId, 'replace');
                  setShowMoveProjPanel(false);
                }}
                className="min-h-[36px] rounded-lg border border-indigo-300 bg-white px-3 text-xs font-semibold text-indigo-900 hover:bg-indigo-50"
              >
                Move &amp; Replace Target
              </button>
              <button
                type="button"
                onClick={() => setShowMoveProjPanel(false)}
                className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Title + Quick Actions (Excel Import/Export, PDF Report, Quality Check) */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            {project.name} · 3D Surveys
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {data.setups.length} setup(s) · {data.points.length} prism(s) ·{' '}
            {sortedSurveys.length} survey epoch(s) · {data.sketches.length} sketch(es)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SectionGuideButton topicId="surveys_3d" subTopicId={activeTab} />

          <button
            type="button"
            onClick={() => coordInputRef.current?.click()}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileUp className="w-4 h-4 text-sky-700" aria-hidden="true" />
            <span>Upload Points (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={() => epochsInputRef.current?.click()}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3 text-xs sm:text-sm font-semibold text-sky-900 hover:bg-sky-100"
          >
            <FileUp className="w-4 h-4 text-sky-700" aria-hidden="true" />
            <span>Import Survey Sets (.xlsx)</span>
          </button>

          <button
            type="button"
            disabled={data.points.length === 0}
            onClick={async () => {
              const res = await exportSurvey3dToExcel(
                project,
                data,
                'recent',
                effectiveSelectedSurveyId,
                {
                  includeTableCoords: showTableCoords,
                  includeTableLateral: showLateralMovement,
                  includeTablePerp: showPerpMovement,
                }
              );
              onNotify(res.message);
            }}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <span>Export Recent (.xlsx)</span>
          </button>

          <button
            type="button"
            disabled={data.points.length === 0}
            onClick={async () => {
              const res = await exportSurvey3dToExcel(
                project,
                data,
                'all',
                effectiveSelectedSurveyId,
                {
                  includeTableCoords: showTableCoords,
                  includeTableLateral: showLateralMovement,
                  includeTablePerp: showPerpMovement,
                }
              );
              onNotify(res.message);
            }}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300"
          >
            <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            <span>Export All (.xlsx)</span>
          </button>

          <button
            type="button"
            disabled={data.points.length === 0}
            onClick={openPdfChooserModal}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            <FileDown className="w-4 h-4" aria-hidden="true" />
            <span>PDF Report</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Prisms &amp; Setups</div>
          <div className="mt-1 text-lg sm:text-xl font-mono font-bold text-slate-900">
            {data.points.length} pts · {data.setups.length} stns
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Survey Epochs</div>
          <div className="mt-1 text-lg sm:text-xl font-mono font-bold text-slate-900">
            {sortedSurveys.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Max |Δ| vs Base</div>
          <div className="mt-1 text-lg sm:text-xl font-mono font-bold text-slate-900">
            {maxAbsMovementMm.toFixed(1)} mm
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Active Survey Epoch</div>
          {sortedSurveys.length > 0 ? (
            <select
              aria-label="Active survey epoch"
              value={effectiveSelectedSurveyId}
              onChange={(e) => setSelectedSurveyId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-mono font-semibold text-slate-900"
            >
              {sortedSurveys.map((sv) => (
                <option key={sv.id} value={sv.id}>
                  {formatDateTimeShort(sv.timestamp)}
                  {sv.label ? ` · ${sv.label}` : ''}
                </option>
              ))}
            </select>
          ) : (
            <div className="mt-1 text-sm font-semibold text-slate-400">None</div>
          )}
        </div>
      </div>

      {/* 4 Clean Non-Overlapping Workspace Tabs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5">
        {(
          [
            {
              id: 'map_sketches',
              label: 'Map & Sketches',
              icon: Compass,
            },
            {
              id: 'check',
              label: 'Quality Check / Entry',
              icon: ClipboardCheck,
            },
            {
              id: 'graphs',
              label: 'E / N / Elev Graphs',
              icon: LineChart,
            },
            {
              id: 'data',
              label: 'Points, Setups & Data',
              icon: Table2,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg px-2.5 text-xs sm:text-sm font-semibold transition-colors ${
                active
                  ? 'bg-sky-50 text-sky-900 border border-sky-200'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Map & Sketches */}
      {activeTab === 'map_sketches' && (
        <Survey3dMapAndSketches
          projectName={project.name}
          data={data}
          rows={computed.rows}
          hiddenPointIds={effectiveHiddenPointIds}
          selectedPointId={selectedPointId}
          onSelectPointId={setSelectedPointId}
          onUpdateData={updateData}
          onRegisterMapCaptureFn={(fn) => {
            mapCaptureFnRef.current = fn;
          }}
          onOpenSetupCreator={() => {
            setActiveTab('data');
            openAddSetupForm();
          }}
          onNotify={onNotify}
        />
      )}

      {/* TAB 2: Field Quality Check / Manual Entry (Prefix up to dot) */}
      {activeTab === 'check' && (
        <Survey3dCheckPanel
          data={data}
          sortedSurveys={sortedSurveys}
          initialResumeEpochId={resumeEpochId}
          selectedPointId={selectedPointId}
          onSelectPointId={setSelectedPointId}
          onSelectSurveyId={setSelectedSurveyId}
          onSaveRunEpoch={handleSaveRunEpoch}
          onNotify={onNotify}
        />
      )}

      {/* TAB 3: E, N, Elevation, Lateral & Perpendicular Displacement Graphs */}
      {activeTab === 'graphs' && (
        <Survey3dGraphsView
          project={project}
          survey3d={data}
          hiddenSetNames={hiddenSetNames}
          hiddenPointIds={hiddenSinglePointIds}
          hiddenSurveyIds={hiddenSurveyIds}
          onToggleSet={toggleSet}
          onTogglePoint={togglePoint}
          onToggleSurveyId={toggleSurveyId}
          onShowAllPoints={showAllPoints}
          onHideAllPoints={hideAllPoints}
          onUpdateTriggers={(triggers) =>
            updateData((prev) => ({ ...prev, triggers }))
          }
          onUpdateGraphSettings={(graphSettings) =>
            updateData((prev) => ({ ...prev, graphSettings }))
          }
          onNotify={onNotify}
        />
      )}

      {/* TAB 4: Setups, Prism Points, Survey Sets & Displacements Table */}
      {activeTab === 'data' && (
        <div className="space-y-4">
          {/* 4A. Total Station Setups */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Total Station Setups ({data.setups.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Add instrument setup positions to show Sight Lines and assign prisms.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openAddSetupForm()}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add Setup</span>
              </button>
            </div>

            {showAddSetup && (
              <form
                onSubmit={handleSaveSetup}
                className="rounded-xl border border-sky-200 bg-sky-50/40 p-3.5 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Setup ID / Name
                    </label>
                    <input
                      type="text"
                      value={setupName}
                      onChange={(e) => setSetupName(e.target.value)}
                      required
                      placeholder="e.g. STN-01"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Easting (m)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={setupE}
                      onChange={(e) => setSetupE(e.target.value)}
                      required
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Northing (m)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={setupN}
                      onChange={(e) => setSetupN(e.target.value)}
                      required
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Elev (m, opt)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={setupZ}
                      onChange={(e) => setSetupZ(e.target.value)}
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Colour
                    </label>
                    <input
                      type="color"
                      value={setupColor}
                      onChange={(e) => setSetupColor(e.target.value)}
                      className="w-full h-[38px] rounded-lg border border-slate-300 bg-white p-1"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={setupNotes}
                    onChange={(e) => setSetupNotes(e.target.value)}
                    placeholder="Notes (optional)"
                    className="flex-1 min-w-[200px] min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="min-h-[38px] rounded-lg bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                    >
                      {editingSetupId ? 'Update Setup' : 'Save Setup'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddSetup(false);
                        setEditingSetupId(null);
                      }}
                      className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </form>
            )}

            {data.setups.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {data.setups.map((st) => {
                  const linkedCount = data.points.filter((p) =>
                    (p.assignedSetupIds ?? []).some(
                      (id) =>
                        id === st.id ||
                        id.trim().toLowerCase() === st.name.trim().toLowerCase()
                    )
                  ).length;
                  return (
                    <div
                      key={st.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-block w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: st.color }}
                          />
                          <span className="text-sm font-bold text-slate-900 truncate">
                            {st.name}
                          </span>
                        </div>
                        <div className="text-xs font-mono text-slate-600 mt-1">
                          E {st.easting.toFixed(2)} · N {st.northing.toFixed(2)}
                          {st.elevation !== null && st.elevation !== undefined
                            ? ` · Z ${st.elevation.toFixed(2)}`
                            : ''}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {linkedCount} assigned prism(s)
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openAddSetupForm(st)}
                          className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            updateData((prev) => ({
                              ...prev,
                              setups: prev.setups.filter((s) => s.id !== st.id),
                              points: prev.points.map((p) => ({
                                ...p,
                                assignedSetupIds: (p.assignedSetupIds ?? []).filter(
                                  (id) => id !== st.id
                                ),
                              })),
                            }));
                            onNotify(`Removed setup "${st.name}"`);
                          }}
                          className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4B. Prism Points Database & Excel Templates */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Prism Points ({data.points.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Manage base E/N/Elev coordinates and assigned Setup Stations.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowTableCoords((v) => !v)}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    showTableCoords
                      ? 'border-sky-300 bg-sky-50 text-sky-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {showTableCoords ? (
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{showTableCoords ? 'Hide Coordinates' : 'Show Coordinates'}</span>
                </button>
                <div className="inline-flex items-center rounded-lg border border-slate-300 overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => setShowLateralMovement((v) => !v)}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-2.5 text-xs font-semibold transition-colors ${
                      showLateralMovement
                        ? 'bg-sky-50 text-sky-900'
                        : 'bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {showLateralMovement ? (
                      <Eye className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    )}
                    <span>Lateral Movement: {showLateralMovement ? 'ON' : 'OFF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormulaModalTopic('lateral')}
                    title="View Lateral movement formula"
                    aria-label="View Lateral movement formula"
                    className="min-h-[36px] inline-flex items-center justify-center border-l border-slate-200 px-2 text-sky-700 hover:bg-sky-50"
                  >
                    <Info className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                <div className="inline-flex items-center rounded-lg border border-slate-300 overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => setShowPerpMovement((v) => !v)}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-2.5 text-xs font-semibold transition-colors ${
                      showPerpMovement
                        ? 'bg-violet-50 text-violet-900'
                        : 'bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {showPerpMovement ? (
                      <Eye className="w-3.5 h-3.5 text-violet-700" aria-hidden="true" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    )}
                    <span>Perpendicular: {showPerpMovement ? 'ON' : 'OFF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormulaModalTopic('perpendicular')}
                    title="View Perpendicular movement formula & sign convention"
                    aria-label="View Perpendicular movement formula"
                    className="min-h-[36px] inline-flex items-center justify-center border-l border-slate-200 px-2 text-violet-700 hover:bg-violet-50"
                  >
                    <Info className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await downloadSurvey3dCoordinatesTemplateExcel();
                    onNotify(res.message);
                  }}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Points Template</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await downloadSurvey3dEpochsTemplateExcel(data.points);
                    onNotify(res.message);
                  }}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sets Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => openAddPointForm()}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add Prism</span>
                </button>
              </div>
            </div>

            {showAddPoint && (
              <form
                onSubmit={handleSavePoint}
                className="rounded-xl border border-sky-200 bg-sky-50/40 p-3.5 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Point ID
                    </label>
                    <input
                      type="text"
                      value={ptIdStr}
                      onChange={(e) => setPtIdStr(e.target.value)}
                      required
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Set / Group
                    </label>
                    <input
                      type="text"
                      value={ptSetStr}
                      onChange={(e) => setPtSetStr(e.target.value)}
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Base Easting (m)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={ptE}
                      onChange={(e) => setPtE(e.target.value)}
                      required
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Base Northing (m)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={ptN}
                      onChange={(e) => setPtN(e.target.value)}
                      required
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Base Elev (m)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={ptZ}
                      onChange={(e) => setPtZ(e.target.value)}
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                </div>

                {data.setups.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Assigned Setups:
                    </span>
                    {data.setups.map((st) => {
                      const active = ptSetupIds.includes(st.id);
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() =>
                            setPtSetupIds((prev) =>
                              prev.includes(st.id)
                                ? prev.filter((id) => id !== st.id)
                                : [...prev, st.id]
                            )
                          }
                          className={`min-h-[32px] inline-flex items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${
                            active
                              ? 'border-sky-600 bg-sky-600 text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" aria-hidden="true" />}
                          <span>{st.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={ptNotes}
                    onChange={(e) => setPtNotes(e.target.value)}
                    placeholder="Notes (optional)"
                    className="flex-1 min-w-[200px] min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="min-h-[38px] rounded-lg bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                    >
                      {editingPointId ? 'Update Prism' : 'Save Prism'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddPoint(false);
                        setEditingPointId(null);
                      }}
                      className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </form>
            )}

            {computed.rows.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                      3D Position Monitoring
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Showing Base readings
                      {matrixTargetSets.length > 0
                        ? ` + last ${matrixTargetSets.length} set${
                            matrixTargetSets.length === 1 ? '' : 's'
                          }`
                        : ''}
                      {!showTableCoords ? ' (coordinates hidden)' : ''} · Click missing cells to add/edit no-reading notes
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await exportSurvey3dPositionTableToExcel(
                        project,
                        data,
                        effectiveSelectedSurveyId,
                        {
                          includeTableCoords: showTableCoords,
                          includeTableLateral: showLateralMovement,
                          includeTablePerp: showPerpMovement,
                        }
                      );
                      onNotify(res.message);
                    }}
                    className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    <span>Export Table (.xlsx)</span>
                  </button>
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-300">
                  <table className="w-full text-[11px] border-collapse bg-white">
                    <thead>
                      {/* Tier 1: Section Groups */}
                      <tr className="bg-slate-100 text-slate-900 font-bold">
                        <th
                          rowSpan={3}
                          className="border border-slate-700 px-2.5 py-2 text-center align-middle whitespace-nowrap"
                        >
                          Monitoring Point ID
                        </th>
                        <th
                          rowSpan={3}
                          className="border border-slate-700 px-2.5 py-2 text-center align-middle whitespace-nowrap"
                        >
                          Description
                        </th>
                        {showTableCoords && (
                          <th
                            colSpan={3}
                            className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap bg-slate-50"
                          >
                            Average Base readings
                          </th>
                        )}
                        {matrixTargetSets.map((ts) => {
                          const baseDiffSpan =
                            3 +
                            (showLateralMovement ? 1 : 0) +
                            (showPerpMovement ? 1 : 0);
                          return (
                            <Fragment key={`t1-${ts.epoch.id}`}>
                              {showTableCoords && (
                                <th
                                  colSpan={3}
                                  className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap bg-slate-50"
                                >
                                  Target Readings
                                </th>
                              )}
                              <th
                                colSpan={baseDiffSpan}
                                className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap bg-slate-50"
                              >
                                Diff to base (mm)
                              </th>
                              {ts.showPrev && (
                                <th
                                  colSpan={3}
                                  className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap bg-slate-50"
                                >
                                  Diff to previous (mm)
                                </th>
                              )}
                            </Fragment>
                          );
                        })}
                        <th
                          rowSpan={3}
                          className="border border-slate-700 px-2 py-2 text-center align-middle whitespace-nowrap"
                        >
                          Status
                        </th>
                        <th
                          rowSpan={3}
                          className="border border-slate-700 px-2 py-2 text-center align-middle whitespace-nowrap"
                        >
                          Actions
                        </th>
                      </tr>

                      {/* Tier 2: Survey Dates */}
                      <tr className="bg-white text-slate-900 font-bold">
                        {showTableCoords && (
                          <th
                            colSpan={3}
                            className="border border-slate-700 px-2 py-1 text-center whitespace-nowrap"
                          >
                            {computed.baselineSurvey
                              ? formatDotDate(
                                  computed.baselineSurvey.timestamp,
                                  hasDuplicateSurveyDay
                                )
                              : 'Base Coords'}
                          </th>
                        )}
                        {matrixTargetSets.map((ts) => {
                          const baseDiffSpan =
                            3 +
                            (showLateralMovement ? 1 : 0) +
                            (showPerpMovement ? 1 : 0);
                          const span =
                            (showTableCoords ? 3 : 0) +
                            baseDiffSpan +
                            (ts.showPrev ? 3 : 0);
                          return (
                            <th
                              key={`t2-${ts.epoch.id}`}
                              colSpan={span}
                              className="border border-slate-700 px-2 py-1 text-center whitespace-nowrap"
                            >
                              {formatDotDate(
                                ts.epoch.timestamp,
                                hasDuplicateSurveyDay
                              )}
                            </th>
                          );
                        })}
                      </tr>

                      {/* Tier 3: Sub-column Headers */}
                      <tr className="bg-slate-50 text-slate-900 font-semibold">
                        {showTableCoords && (
                          <>
                            <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                              Easting (m)
                            </th>
                            <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                              Northing (m)
                            </th>
                            <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                              Level (m)
                            </th>
                          </>
                        )}
                        {matrixTargetSets.map((ts) => (
                          <Fragment key={`t3-${ts.epoch.id}`}>
                            {showTableCoords && (
                              <>
                                <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                                  Easting
                                </th>
                                <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                                  Northing
                                </th>
                                <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                                  Level
                                </th>
                              </>
                            )}
                            <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                              dE
                            </th>
                            <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                              dN
                            </th>
                            <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                              dElev
                            </th>
                            {showLateralMovement && (
                              <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                                <span className="inline-flex items-center gap-1">
                                  <span>Lat</span>
                                  <button
                                    type="button"
                                    onClick={() => setFormulaModalTopic('lateral')}
                                    title="View Lateral movement formula"
                                    className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-sky-100 text-sky-800 hover:bg-sky-200"
                                  >
                                    <Info className="w-2.5 h-2.5" aria-hidden="true" />
                                  </button>
                                </span>
                              </th>
                            )}
                            {showPerpMovement && (
                              <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                                <span className="inline-flex items-center gap-1">
                                  <span>Perp</span>
                                  <button
                                    type="button"
                                    onClick={() => setFormulaModalTopic('perpendicular')}
                                    title="View Perpendicular movement formula"
                                    className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-violet-100 text-violet-800 hover:bg-violet-200"
                                  >
                                    <Info className="w-2.5 h-2.5" aria-hidden="true" />
                                  </button>
                                </span>
                              </th>
                            )}
                            {ts.showPrev && (
                              <>
                                <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                                  dE
                                </th>
                                <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                                  dN
                                </th>
                                <th className="border border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">
                                  dElev
                                </th>
                              </>
                            )}
                          </Fragment>
                        ))}
                      </tr>
                    </thead>

                    <tbody>
                      {computed.rows.map((r) => {
                        const baseCoord = getPointCoordFromEpoch(
                          computed.baselineSurvey,
                          r.point
                        );
                        const baseE =
                          baseCoord?.easting ?? r.point.baseEasting ?? null;
                        const baseN =
                          baseCoord?.northing ?? r.point.baseNorthing ?? null;
                        const baseZ =
                          baseCoord?.elevation ?? r.point.baseElevation ?? null;
                        const descText =
                          (r.point.notes || '').trim() ||
                          (r.point.setName || '').trim() ||
                          '—';
                        const wallLine = resolvePointStructureLine(
                          r.point,
                          data.structureLines
                        );
                        const baseMissing =
                          baseE === null || baseN === null || baseZ === null;
                        const baseMissingNote = baseMissing
                          ? getPointMissingNoteFromEpoch(
                              computed.baselineSurvey,
                              r.point
                            )
                          : null;

                        return (
                          <tr key={r.point.id} className="hover:bg-slate-50">
                            <td className="border border-slate-300 px-2.5 py-1.5 text-center font-mono font-bold text-slate-900 whitespace-nowrap">
                              {r.point.pointId}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-center text-slate-800 whitespace-nowrap">
                              {descText}
                            </td>

                            {showTableCoords &&
                              (baseMissing && (baseMissingNote || computed.baselineSurvey) ? (
                                <td
                                  colSpan={3}
                                  className={`border border-slate-300 px-2 py-1.5 text-center whitespace-nowrap ${
                                    baseMissingNote
                                      ? 'bg-amber-50/90 text-amber-900'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {computed.baselineSurvey ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingMissingNote({
                                          epochId: computed.baselineSurvey!.id,
                                          pointId: r.point.pointId,
                                          pointLabel: r.point.pointId,
                                          setLabel: `Base (${formatDotDate(
                                            computed.baselineSurvey!.timestamp,
                                            hasDuplicateSurveyDay
                                          )})`,
                                          note: baseMissingNote || '',
                                        })
                                      }
                                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${
                                        baseMissingNote
                                          ? 'italic font-medium text-amber-900 hover:bg-amber-100'
                                          : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                                      }`}
                                      title="Add or edit missing reading note"
                                    >
                                      <span>{baseMissingNote || '+ Add note'}</span>
                                      {baseMissingNote && (
                                        <Pencil className="w-2.5 h-2.5 opacity-60" aria-hidden="true" />
                                      )}
                                    </button>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              ) : (
                                <>
                                  <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                    {baseE !== null ? baseE.toFixed(3) : '—'}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                    {baseN !== null ? baseN.toFixed(3) : '—'}
                                  </td>
                                  <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                    {baseZ !== null ? baseZ.toFixed(3) : '—'}
                                  </td>
                                </>
                              ))}

                            {matrixTargetSets.map((ts) => {
                              const cur = getPointCoordFromEpoch(ts.epoch, r.point);
                              const curE = cur?.easting ?? null;
                              const curN = cur?.northing ?? null;
                              const curZ = cur?.elevation ?? null;
                              const isMissing =
                                curE === null || curN === null || curZ === null;
                              const curMissingNote = isMissing
                                ? getPointMissingNoteFromEpoch(ts.epoch, r.point)
                                : null;
                              const baseDiffSpan =
                                3 +
                                (showLateralMovement ? 1 : 0) +
                                (showPerpMovement ? 1 : 0);

                              const dEB =
                                curE !== null && baseE !== null
                                  ? roundPrecision((curE - baseE) * 1000, 1)
                                  : null;
                              const dNB =
                                curN !== null && baseN !== null
                                  ? roundPrecision((curN - baseN) * 1000, 1)
                                  : null;
                              const dZB =
                                curZ !== null && baseZ !== null
                                  ? roundPrecision((curZ - baseZ) * 1000, 1)
                                  : null;

                              const latB = showLateralMovement
                                ? computeLateralMovementMm(dEB, dNB).lateralMm
                                : null;
                              const perpB =
                                showPerpMovement && wallLine
                                  ? computePointPerpendicularMm(dEB, dNB, wallLine).perpMm
                                  : null;

                              let dEP: number | null = null;
                              let dNP: number | null = null;
                              let dZP: number | null = null;
                              if (ts.showPrev && ts.prevEpoch) {
                                const prevC = getPointCoordFromEpoch(
                                  ts.prevEpoch,
                                  r.point
                                );
                                const pE =
                                  prevC?.easting ?? r.point.baseEasting ?? null;
                                const pN =
                                  prevC?.northing ?? r.point.baseNorthing ?? null;
                                const pZ =
                                  prevC?.elevation ?? r.point.baseElevation ?? null;
                                if (curE !== null && pE !== null) {
                                  dEP = roundPrecision((curE - pE) * 1000, 1);
                                }
                                if (curN !== null && pN !== null) {
                                  dNP = roundPrecision((curN - pN) * 1000, 1);
                                }
                                if (curZ !== null && pZ !== null) {
                                  dZP = roundPrecision((curZ - pZ) * 1000, 1);
                                }
                              }

                              const openTargetNoteEditor = () =>
                                setEditingMissingNote({
                                  epochId: ts.epoch.id,
                                  pointId: r.point.pointId,
                                  pointLabel: r.point.pointId,
                                  setLabel: formatDotDate(
                                    ts.epoch.timestamp,
                                    hasDuplicateSurveyDay
                                  ),
                                  note: curMissingNote || '',
                                });

                              return (
                                <Fragment key={`c-${r.point.id}-${ts.epoch.id}`}>
                                  {showTableCoords &&
                                    (isMissing ? (
                                      <td
                                        colSpan={3}
                                        className={`border border-slate-300 px-2 py-1.5 text-center whitespace-nowrap ${
                                          curMissingNote
                                            ? 'bg-amber-50/90 text-amber-900'
                                            : 'text-slate-400'
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          onClick={openTargetNoteEditor}
                                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${
                                            curMissingNote
                                              ? 'italic font-medium text-amber-900 hover:bg-amber-100'
                                              : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                                          }`}
                                          title="Add or edit missing reading note"
                                        >
                                          <span>{curMissingNote || '+ Add note'}</span>
                                          {curMissingNote && (
                                            <Pencil className="w-2.5 h-2.5 opacity-60" aria-hidden="true" />
                                          )}
                                        </button>
                                      </td>
                                    ) : (
                                      <>
                                        <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                          {curE !== null ? curE.toFixed(3) : '—'}
                                        </td>
                                        <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                          {curN !== null ? curN.toFixed(3) : '—'}
                                        </td>
                                        <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                          {curZ !== null ? curZ.toFixed(3) : '—'}
                                        </td>
                                      </>
                                    ))}
                                  {!showTableCoords && isMissing ? (
                                    <td
                                      colSpan={baseDiffSpan}
                                      className={`border border-slate-300 px-2 py-1.5 text-center whitespace-nowrap ${
                                        curMissingNote
                                          ? 'bg-amber-50/90 text-amber-900'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        onClick={openTargetNoteEditor}
                                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${
                                          curMissingNote
                                            ? 'italic font-medium text-amber-900 hover:bg-amber-100'
                                            : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                                        }`}
                                        title="Add or edit missing reading note"
                                      >
                                        <span>{curMissingNote || '+ Add note'}</span>
                                        {curMissingNote && (
                                          <Pencil className="w-2.5 h-2.5 opacity-60" aria-hidden="true" />
                                        )}
                                      </button>
                                    </td>
                                  ) : (
                                    <>
                                      <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                        {fmtMatrixDiffMm(dEB)}
                                      </td>
                                      <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                        {fmtMatrixDiffMm(dNB)}
                                      </td>
                                      <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                        {fmtMatrixDiffMm(dZB)}
                                      </td>
                                      {showLateralMovement && (
                                        <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-sky-900 whitespace-nowrap">
                                          {latB !== null ? latB.toFixed(1) : '—'}
                                        </td>
                                      )}
                                      {showPerpMovement && (
                                        <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-violet-950 whitespace-nowrap">
                                          {perpB !== null ? fmtMm(perpB) : '—'}
                                        </td>
                                      )}
                                    </>
                                  )}
                                  {ts.showPrev && (
                                    <>
                                      <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                        {fmtMatrixDiffMm(dEP)}
                                      </td>
                                      <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                        {fmtMatrixDiffMm(dNP)}
                                      </td>
                                      <td className="border border-slate-300 px-2 py-1.5 text-center font-mono text-slate-900 whitespace-nowrap">
                                        {fmtMatrixDiffMm(dZP)}
                                      </td>
                                    </>
                                  )}
                                </Fragment>
                              );
                            })}

                            <td className="border border-slate-300 px-2 py-1.5 text-center whitespace-nowrap">
                              <span
                                className="inline-block rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                                style={{ backgroundColor: r.triggerHex }}
                              >
                                {r.triggerLabel}
                              </span>
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openAddPointForm(r.point)}
                                  className="min-h-[26px] min-w-[26px] inline-flex items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                                >
                                  <Pencil className="w-3 h-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateData((prev) => ({
                                      ...prev,
                                      points: prev.points.filter(
                                        (p) => p.id !== r.point.id
                                      ),
                                    }));
                                    onNotify(`Removed prism ${r.point.pointId}`);
                                  }}
                                  className="min-h-[26px] min-w-[26px] inline-flex items-center justify-center rounded border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                                >
                                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* 4C. Survey Epochs History */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Survey Epochs ({sortedSurveys.length})
              </h2>
              <button
                type="button"
                onClick={() => {
                  setResumeEpochId(null);
                  setActiveTab('check');
                }}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Start New Quality Check Run</span>
              </button>
            </div>

            {sortedSurveys.length === 0 ? (
              <p className="text-xs text-slate-500">
                No survey epochs recorded yet. Import previous sets from Excel or run a
                Quality Check entry.
              </p>
            ) : (
              <div className="space-y-2">
                {sortedSurveys.map((sv) => {
                  const isBase = computed.baselineSurvey?.id === sv.id;
                  const count = Object.values(sv.coordsByPointId).filter(Boolean).length;
                  return (
                    <div
                      key={sv.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900">
                            {formatDateTimeShort(sv.timestamp)}
                          </span>
                          {sv.label && (
                            <span className="text-xs font-semibold text-slate-700">
                              {sv.label}
                            </span>
                          )}
                          {isBase && (
                            <span className="rounded-md bg-sky-100 border border-sky-300 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                              BASELINE
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {count} prism(s) recorded
                          {sv.operator ? ` · ${sv.operator}` : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {!isBase && (
                          <button
                            type="button"
                            onClick={() => {
                              updateData((prev) => ({
                                ...prev,
                                baselineSurveyId: sv.id,
                              }));
                              onNotify('Updated 3D Surveys baseline epoch');
                            }}
                            className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Set Base
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setResumeEpochId(sv.id);
                            setActiveTab('check');
                          }}
                          className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                        >
                          <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Continue / Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            updateData((prev) => ({
                              ...prev,
                              surveys: prev.surveys.filter((s) => s.id !== sv.id),
                              baselineSurveyId:
                                prev.baselineSurveyId === sv.id
                                  ? undefined
                                  : prev.baselineSurveyId,
                            }));
                            onNotify('Deleted survey epoch');
                          }}
                          className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4D. Displacement Trigger Levels */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Movement Trigger Thresholds (mm)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {data.triggers.map((trig) => (
                <div
                  key={trig.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="color"
                      value={trig.color}
                      onChange={(e) => {
                        const color = e.target.value;
                        updateData((prev) => ({
                          ...prev,
                          triggers: prev.triggers.map((t) =>
                            t.id === trig.id ? { ...t, color } : t
                          ),
                        }));
                      }}
                      className="w-7 h-7 rounded border border-slate-300 bg-white shrink-0"
                    />
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {trig.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={trig.thresholdMm}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        updateData((prev) => ({
                          ...prev,
                          triggers: prev.triggers.map((t) =>
                            t.id === trig.id ? { ...t, thresholdMm: val } : t
                          ),
                        }));
                      }}
                      className="w-16 min-h-[32px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono font-bold text-right"
                    />
                    <span className="text-xs text-slate-500">mm</span>
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTrigLabel.trim()) return;
                const mm = Math.max(0.5, Number(newTrigMm) || 15);
                const nextTrig: LevellingTriggerLevel = {
                  id: `s3d-trig-${Date.now()}`,
                  label: newTrigLabel.trim(),
                  thresholdMm: mm,
                  color: newTrigColor,
                };
                updateData((prev) => ({
                  ...prev,
                  triggers: [...prev.triggers, nextTrig].sort(
                    (a, b) => a.thresholdMm - b.thresholdMm
                  ),
                }));
                setNewTrigLabel('');
                onNotify(`Added trigger level "${nextTrig.label}"`);
              }}
              className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"
            >
              <input
                type="text"
                value={newTrigLabel}
                onChange={(e) => setNewTrigLabel(e.target.value)}
                placeholder="Custom trigger name..."
                className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              />
              <input
                type="number"
                min={0.5}
                step={0.5}
                value={newTrigMm}
                onChange={(e) => setNewTrigMm(e.target.value)}
                className="w-20 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
              />
              <input
                type="color"
                value={newTrigColor}
                onChange={(e) => setNewTrigColor(e.target.value)}
                className="w-10 h-[36px] rounded-lg border border-slate-300 bg-white p-1"
              />
              <button
                type="submit"
                className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                + Add Trigger
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Excel Survey Sets Import Preview Modal */}
      {epochsModal && epochsPreviewStats && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Import 3D Survey Set(s)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  File: {epochsModal.fileName} · Detected{' '}
                  <strong>{epochsModal.parsed.epochs.length}</strong> survey epoch(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEpochsModal(null)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            {epochsModal.parsed.epochs.length === 1 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Survey Date &amp; Time
                  </label>
                  <input
                    type="datetime-local"
                    value={epochsModal.singleTimestamp}
                    onChange={(e) =>
                      setEpochsModal((prev) =>
                        prev ? { ...prev, singleTimestamp: e.target.value } : prev
                      )
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Survey Set Label
                  </label>
                  <input
                    type="text"
                    value={epochsModal.singleLabel}
                    onChange={(e) =>
                      setEpochsModal((prev) =>
                        prev ? { ...prev, singleLabel: e.target.value } : prev
                      )
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs"
                  />
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  Matched Point IDs: {epochsPreviewStats.matchedIds.length}
                </span>
              </div>
              {epochsPreviewStats.unmatchedIds.length > 0 && (
                <div className="flex items-start gap-1.5 text-amber-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {epochsPreviewStats.unmatchedIds.length} new Point ID(s) not yet in
                    database:{' '}
                    <span className="font-mono">
                      {epochsPreviewStats.unmatchedIds.slice(0, 8).join(', ')}
                      {epochsPreviewStats.unmatchedIds.length > 8 ? '…' : ''}
                    </span>
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setEpochsModal(null)}
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              {epochsPreviewStats.matchedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => confirmImportEpochsModal(false)}
                  className="min-h-[38px] rounded-xl border border-sky-300 bg-sky-50 px-3.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                >
                  Import Matched Only
                </button>
              )}
              <button
                type="button"
                onClick={() => confirmImportEpochsModal(true)}
                className="min-h-[38px] rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
              >
                {epochsPreviewStats.unmatchedIds.length > 0
                  ? 'Import & Auto-Add New Points'
                  : 'Confirm Import'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Missing Reading Reason Modal */}
      {editingMissingNote && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveMissingNoteForEpochPoint(
                editingMissingNote.epochId,
                editingMissingNote.pointId,
                editingMissingNote.note
              );
              setEditingMissingNote(null);
            }}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  No-Reading Reason — {editingMissingNote.pointLabel}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Survey set: <span className="font-semibold">{editingMissingNote.setLabel}</span>. Displayed instead of coordinates in the table, Excel &amp; PDF.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMissingNote(null)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reason / Note
              </label>
              <input
                type="text"
                autoFocus
                value={editingMissingNote.note}
                onChange={(e) =>
                  setEditingMissingNote((prev) =>
                    prev ? { ...prev, note: e.target.value } : prev
                  )
                }
                placeholder="e.g. Prism obstructed"
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {MISSING_READING_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() =>
                    setEditingMissingNote((prev) =>
                      prev ? { ...prev, note: preset } : prev
                    )
                  }
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    editingMissingNote.note === preset
                      ? 'border-amber-400 bg-amber-100 text-amber-950'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              {editingMissingNote.note ? (
                <button
                  type="button"
                  onClick={() => {
                    saveMissingNoteForEpochPoint(
                      editingMissingNote.epochId,
                      editingMissingNote.pointId,
                      ''
                    );
                    setEditingMissingNote(null);
                  }}
                  className="min-h-[38px] rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Remove Note
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingMissingNote(null)}
                  className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[38px] rounded-xl bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  Save Note
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* PDF Report Section Chooser Modal */}
      {pdfOptionsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Customize 3D Surveys PDF Report
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Choose which sections, tables, and graphs to include in the exported PDF.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPdfOptionsModalOpen(false)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700 uppercase tracking-wide text-[11px]">
                  Report Sections
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const hasWalls = (data.structureLines ?? []).length > 0;
                    setPdfSections({
                      includeMetadataSummary: true,
                      includeMapSnapshot: true,
                      includeGraphs: true,
                      graphAxes: [
                        'easting',
                        'northing',
                        'elevation',
                        'lateral',
                        ...(hasWalls ? (['perpendicular'] as const) : []),
                      ],
                      includeDisplacementsSummary: true,
                      includeFormulasReference: true,
                      includePositionMonitoringTable: true,
                      includePositionTableCoords: showTableCoords,
                      includePositionTableLateral: showLateralMovement,
                      includePositionTablePerp: showPerpMovement,
                      includeChronologicalHistory: true,
                    });
                  }}
                  className="text-xs font-semibold text-sky-700 hover:underline"
                >
                  Select All
                </button>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(pdfSections.includeMetadataSummary)}
                  onChange={(e) =>
                    setPdfSections((p) => ({
                      ...p,
                      includeMetadataSummary: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-slate-300"
                />
                <div>
                  <div className="font-semibold text-slate-900">
                    Survey Summary &amp; Setup Metadata
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Active survey date, base date, included sets, visible prism count &amp; station names
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(pdfSections.includeMapSnapshot)}
                  onChange={(e) =>
                    setPdfSections((p) => ({
                      ...p,
                      includeMapSnapshot: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-slate-300"
                />
                <div>
                  <div className="font-semibold text-slate-900">
                    Prism Network &amp; Setups Map / Sketch
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Site coordinates plan, setups, sight lines, wall lines &amp; sketch background
                  </div>
                </div>
              </label>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(pdfSections.includeGraphs)}
                    onChange={(e) =>
                      setPdfSections((p) => ({
                        ...p,
                        includeGraphs: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <div>
                    <div className="font-semibold text-slate-900">
                      Displacement Graphs
                    </div>
                    <div className="text-[11px] text-slate-500">
                      High-DPI time-series charts (grouped by structure if enabled in Graphs tab)
                    </div>
                  </div>
                </label>
                {pdfSections.includeGraphs && (
                  <div className="pl-6 flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'easting', label: 'Easting' },
                        { id: 'northing', label: 'Northing' },
                        { id: 'elevation', label: 'Elevation' },
                        { id: 'lateral', label: 'Lateral' },
                        { id: 'perpendicular', label: 'Perpendicular' },
                      ] as Array<{ id: Survey3dGraphAxis; label: string }>
                    ).map((ax) => {
                      const noWalls =
                        ax.id === 'perpendicular' &&
                        (data.structureLines ?? []).length === 0;
                      const activeAxes = pdfSections.graphAxes ?? [];
                      const checked = !noWalls && activeAxes.includes(ax.id);
                      return (
                        <label
                          key={ax.id}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                            noWalls
                              ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                              : checked
                              ? 'border-sky-300 bg-sky-50 text-sky-900 cursor-pointer'
                              : 'border-slate-200 bg-white text-slate-700 cursor-pointer'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={noWalls}
                            checked={checked}
                            onChange={(e) => {
                              setPdfSections((p) => {
                                const cur = new Set<Survey3dGraphAxis>(
                                  p.graphAxes ?? []
                                );
                                if (e.target.checked) cur.add(ax.id);
                                else cur.delete(ax.id);
                                return { ...p, graphAxes: Array.from(cur) };
                              });
                            }}
                            className="rounded border-slate-300"
                          />
                          <span>{ax.label}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(pdfSections.includeDisplacementsSummary)}
                  onChange={(e) =>
                    setPdfSections((p) => ({
                      ...p,
                      includeDisplacementsSummary: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-slate-300"
                />
                <div>
                  <div className="font-semibold text-slate-900">
                    3D Prism Displacements Summary Table
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Compact point-by-point ΔE, ΔN, ΔElev, Lateral, Perp, 3D vector &amp; trigger status
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(pdfSections.includeFormulasReference)}
                  onChange={(e) =>
                    setPdfSections((p) => ({
                      ...p,
                      includeFormulasReference: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-slate-300"
                />
                <div>
                  <div className="font-semibold text-slate-900">
                    Lateral &amp; Perpendicular Formula Reference
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Verification equations, wall normal vectors (nE, nN) &amp; + / − sign conventions
                  </div>
                </div>
              </label>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(pdfSections.includePositionMonitoringTable)}
                    onChange={(e) =>
                      setPdfSections((p) => ({
                        ...p,
                        includePositionMonitoringTable: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <div>
                    <div className="font-semibold text-slate-900">
                      3D Position Monitoring Matrix (Base + Last 3 Sets, Landscape)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Multi-tier spreadsheet matrix with missing-reading notes &amp; trigger status
                    </div>
                  </div>
                </label>
                {pdfSections.includePositionMonitoringTable && (
                  <div className="pl-6 flex flex-wrap gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(pdfSections.includePositionTableCoords)}
                        onChange={(e) =>
                          setPdfSections((p) => ({
                            ...p,
                            includePositionTableCoords: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-300"
                      />
                      <span>Include Coordinates</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(pdfSections.includePositionTableLateral)}
                        onChange={(e) =>
                          setPdfSections((p) => ({
                            ...p,
                            includePositionTableLateral: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-300"
                      />
                      <span>Include Lateral (Lat)</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(pdfSections.includePositionTablePerp)}
                        onChange={(e) =>
                          setPdfSections((p) => ({
                            ...p,
                            includePositionTablePerp: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-300"
                      />
                      <span>Include Perpendicular (Perp)</span>
                    </label>
                  </div>
                )}
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(pdfSections.includeChronologicalHistory)}
                  onChange={(e) =>
                    setPdfSections((p) => ({
                      ...p,
                      includeChronologicalHistory: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-slate-300"
                />
                <div>
                  <div className="font-semibold text-slate-900">
                    Chronological Survey Dates History Matrices (E, N, Elev)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    All visible survey epochs sorted chronologically vs Base (mm)
                  </div>
                </div>
              </label>
            </div>

            {(() => {
              const anySelected = Boolean(
                pdfSections.includeMetadataSummary ||
                  pdfSections.includeMapSnapshot ||
                  (pdfSections.includeGraphs &&
                    (pdfSections.graphAxes?.length ?? 0) > 0) ||
                  pdfSections.includeDisplacementsSummary ||
                  pdfSections.includeFormulasReference ||
                  pdfSections.includePositionMonitoringTable ||
                  pdfSections.includeChronologicalHistory
              );
              return (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setPdfOptionsModalOpen(false)}
                    className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!anySelected || pdfExporting}
                    onClick={handleConfirmPdfExport}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300"
                  >
                    <FileDown className="w-4 h-4" aria-hidden="true" />
                    <span>{pdfExporting ? 'Generating PDF…' : 'Export PDF Report'}</span>
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Formula Info Modal */}
      {formulaModalTopic && (
        <Survey3dFormulaModal
          topic={formulaModalTopic}
          structureLines={data.structureLines ?? []}
          onClose={() => setFormulaModalTopic(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

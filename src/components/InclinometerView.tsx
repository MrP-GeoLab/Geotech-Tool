import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Beaker,
  Bell,
  Camera,
  CheckCircle2,
  ClipboardList,
  Compass,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FileSpreadsheet,
  FileText,
  Layers,
  Package,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CompressedPhoto,
  InclinometerAlertThreshold,
  InclinometerBorehole,
  InclinometerCouplingType,
  InclinometerInstallationData,
  InclinometerIpiConfig,
  InclinometerManualSurvey,
  InclinometerReadingUnitType,
  InclinometerSubView,
  InstallationSubView,
  IpiReadingEpoch,
  IpiSensorNode,
  Project,
  StrataLayer,
} from '../types/extensometer';
import {
  computeIpiProfile,
  computeSingleSurveyProfile,
  createDefaultInclinometerAlerts,
  createDefaultInclinometerBorehole,
  createStarterInclinometerBoreholes,
  evaluateInclinometerAlert,
  formatCompassCardinal,
  generateSampleInclinometerCsv,
  getEffectiveInclinometerAlerts,
  getEnabledInclinometerAlerts,
  getGrooveBearings,
  INCLINOMETER_ALERT_COLORS,
  INCLINOMETER_CASING_SPECS,
  INCLINOMETER_COUPLING_LABELS,
  INCLINOMETER_GROUT_PRESETS,
  INCLINOMETER_SERIES_COLORS,
  isManualSurveyVisible,
  normalizeAzimuth,
  parseInclinometerProbeCsv,
  sortManualSurveysChronologically,
  syncLegacyAlertFields,
} from '../utils/inclinometerUtils';
import {
  StrataBlock3DModal,
  StrataBlockMarker,
} from './StrataBlock3DModal';
import {
  computeGroutSummary,
  formatDateTimeShort,
  loadSchematicTextScale,
  MAX_SCHEMATIC_TEXT_SCALE,
  MIN_SCHEMATIC_TEXT_SCALE,
  roundPrecision,
  saveSchematicTextScale,
  toLocalDateTimeInputValue,
} from '../utils/calculations';
import {
  MAX_SCHEMATIC_ZOOM,
  MIN_SCHEMATIC_ZOOM,
  usePinchZoom,
} from '../hooks/usePinchZoom';
import { compressImageFile } from '../utils/photoCompression';
import { saveOrShareFile } from '../utils/fileExport';
import {
  exportInclinometerReportDocx,
  exportInclinometerReportPdf,
} from '../utils/inclinometerExport';
import { DecimalInput } from './DecimalInput';
import { MagExGroutDiaryPanel } from './MagExGroutDiaryPanel';
import { InclinometerSchematicSvg } from './InclinometerSchematicSvg';
import { InclinometerCharts } from './InclinometerCharts';
import { CameraCaptureModal } from './CameraCaptureModal';

interface InclinometerViewProps {
  project: Project;
  activeSubView: InclinometerSubView;
  onSelectSubView: (view: InclinometerSubView) => void;
  onSaveInclinometers: (projectId: string, boreholes: InclinometerBorehole[]) => void;
  onNotify: (msg: string) => void;
  focusBoreholeId?: string | null;
  focusNonce?: number;
}

const STRATA_COLORS = [
  '#D6C7B2',
  '#E8D6A4',
  '#B5A68E',
  '#94A3B8',
  '#C5CED4',
  '#CBD5E1',
  '#A7F3D0',
];

export function InclinometerView({
  project,
  activeSubView,
  onSelectSubView,
  onSaveInclinometers,
  onNotify,
  focusBoreholeId,
  focusNonce,
}: InclinometerViewProps) {
  const boreholes = project.inclinometers ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(
    focusBoreholeId && boreholes.some((b) => b.id === focusBoreholeId)
      ? focusBoreholeId
      : boreholes[0]?.id ?? null
  );
  const [installSubTab, setInstallSubTab] =
    useState<InstallationSubView>('schematic');
  const [newBhName, setNewBhName] = useState('');
  const [newBhLoc, setNewBhLoc] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [is3dStrataOpen, setIs3dStrataOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // Isolated schematic zoom & text scale (does not affect surrounding form fields)
  const {
    viewportRef: schematicViewportRef,
    zoom: schematicZoom,
    setZoom: setSchematicZoom,
    resetZoom: resetSchematicZoom,
  } = usePinchZoom(true);
  const [schematicTextScale, setSchematicTextScale] = useState<number>(() =>
    loadSchematicTextScale()
  );

  const adjustSchematicTextScale = (delta: number) => {
    setSchematicTextScale((prev) => {
      const next = Math.max(
        MIN_SCHEMATIC_TEXT_SCALE,
        Math.min(MAX_SCHEMATIC_TEXT_SCALE, roundPrecision(prev + delta, 2))
      );
      saveSchematicTextScale(next);
      return next;
    });
  };

  useEffect(() => {
    if (focusBoreholeId && boreholes.some((b) => b.id === focusBoreholeId)) {
      setSelectedId(focusBoreholeId);
    }
  }, [focusBoreholeId, focusNonce, boreholes]);

  // Manual survey state
  const [selectedSurveyId, setSelectedSurveyId] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<
    'cumulative_delta' | 'incremental_delta' | 'checksum_qa' | 'polar'
  >('cumulative_delta');
  const [csvImportNotes, setCsvImportNotes] = useState<string[]>([]);
  const [showAlertsEditor, setShowAlertsEditor] = useState(false);

  // IPI epoch state
  const [selectedIpiEpochId, setSelectedIpiEpochId] = useState<string | null>(null);

  const schematicSvgRef = useRef<SVGSVGElement | null>(null);
  const chartSvgRef = useRef<SVGSVGElement | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const activeBh = useMemo(() => {
    if (boreholes.length === 0) return null;
    return boreholes.find((b) => b.id === selectedId) ?? boreholes[0];
  }, [boreholes, selectedId]);

  const activeMaterialsSummary = useMemo(() => {
    if (!activeBh) return null;
    const inst = activeBh.installation;
    const grout = computeGroutSummary(inst, project.unit);
    const casingBottom = inst.casingBottomDepth ?? inst.boreholeDepth ?? 0;
    const toc = Math.max(0, inst.tocAboveGl ?? 0);
    const totalInstalledCasingLen = Math.max(0, casingBottom + toc);
    const secLen = Math.max(0.5, inst.sectionLength || 3.0);
    const designSections =
      totalInstalledCasingLen > 0
        ? Math.ceil(totalInstalledCasingLen / secLen)
        : 0;
    const couplings = Math.max(0, designSections - 1);
    return {
      grout,
      totalInstalledCasingLen,
      secLen,
      designSections,
      couplings,
    };
  }, [activeBh, project.unit]);

  const updateActiveBh = (updater: (bh: InclinometerBorehole) => InclinometerBorehole) => {
    if (!activeBh) return;
    const next = boreholes.map((b) =>
      b.id === activeBh.id
        ? { ...updater(b), updatedAt: new Date().toISOString() }
        : b
    );
    onSaveInclinometers(project.id, next);
  };

  const updateInstallation = (nextInst: InclinometerInstallationData) => {
    updateActiveBh((bh) => ({
      ...bh,
      installation: {
        ...nextInst,
        updatedAt: new Date().toISOString(),
      },
    }));
  };

  const updateIpiConfig = (nextIpi: InclinometerIpiConfig) => {
    updateActiveBh((bh) => ({
      ...bh,
      ipiConfig: nextIpi,
    }));
  };

  const handleCreateBorehole = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newBhName.trim();
    if (!clean) return;
    const created = createDefaultInclinometerBorehole(clean, newBhLoc.trim());
    onSaveInclinometers(project.id, [...boreholes, created]);
    setSelectedId(created.id);
    setNewBhName('');
    setNewBhLoc('');
    setShowAddForm(false);
    onNotify(`Added inclinometer borehole "${clean}"`);
  };

  const handleLoadStarterSample = () => {
    const samples = createStarterInclinometerBoreholes();
    const existingNames = new Set(boreholes.map((b) => b.name.toLowerCase()));
    const toAdd = samples.filter((s) => !existingNames.has(s.name.toLowerCase()));
    if (toAdd.length === 0) {
      onNotify('Sample inclinometer BH-INC-01 is already loaded.');
      return;
    }
    const next = [...boreholes, ...toAdd];
    onSaveInclinometers(project.id, next);
    setSelectedId(toAdd[0].id);
    onNotify('Loaded sample inclinometer BH-INC-01 (Installation + 3 Surveys + 7-Sensor IPI)');
  };

  const handleDeleteBorehole = (bhId: string) => {
    const remaining = boreholes.filter((b) => b.id !== bhId);
    onSaveInclinometers(project.id, remaining);
    if (selectedId === bhId) {
      setSelectedId(remaining[0]?.id ?? null);
    }
    onNotify('Deleted inclinometer borehole');
  };

  // Manual surveys computations
  const sortedSurveys = useMemo(
    () => (activeBh ? sortManualSurveysChronologically(activeBh.manualSurveys) : []),
    [activeBh]
  );

  const baselineSurvey = useMemo(() => {
    if (!activeBh || sortedSurveys.length === 0) return null;
    return (
      sortedSurveys.find((s) => s.id === activeBh.baselineSurveyId) ??
      sortedSurveys[0]
    );
  }, [activeBh, sortedSurveys]);

  const computedProfiles = useMemo(() => {
    if (!activeBh) return [];
    return sortedSurveys.map((s) =>
      computeSingleSurveyProfile(
        s,
        baselineSurvey && s.id !== baselineSurvey.id ? baselineSurvey : null,
        activeBh.installation.grooveAzimuthADeg
      )
    );
  }, [activeBh, sortedSurveys, baselineSurvey]);

  const colorBySurveyId = useMemo(() => {
    const map: Record<string, string> = {};
    sortedSurveys.forEach((s, idx) => {
      map[s.id] =
        INCLINOMETER_SERIES_COLORS[idx % INCLINOMETER_SERIES_COLORS.length];
    });
    return map;
  }, [sortedSurveys]);

  const visibleComputedProfiles = useMemo(
    () => computedProfiles.filter((p) => isManualSurveyVisible(p.survey)),
    [computedProfiles]
  );

  const visibleSurveyCount = visibleComputedProfiles.length;
  const hiddenSurveyCount = computedProfiles.length - visibleSurveyCount;

  const manualAlerts = useMemo(
    () => (activeBh ? getEffectiveInclinometerAlerts(activeBh) : []),
    [activeBh]
  );
  const enabledManualAlerts = useMemo(
    () => getEnabledInclinometerAlerts(manualAlerts),
    [manualAlerts]
  );
  const showAlertLines = activeBh?.showAlertLines !== false;

  const updateManualAlerts = (nextAlerts: InclinometerAlertThreshold[]) => {
    const legacy = syncLegacyAlertFields(nextAlerts);
    updateActiveBh((bh) => ({
      ...bh,
      manualAlerts: nextAlerts,
      warningDisplacementMm: legacy.warningDisplacementMm,
      actionDisplacementMm: legacy.actionDisplacementMm,
    }));
  };

  const handleToggleSurveyVisibility = (surveyId: string) => {
    updateActiveBh((bh) => ({
      ...bh,
      manualSurveys: bh.manualSurveys.map((s) =>
        s.id === surveyId ? { ...s, visible: s.visible === false ? true : false } : s
      ),
    }));
  };

  const handleSetAllSurveysVisible = (visible: boolean) => {
    updateActiveBh((bh) => ({
      ...bh,
      manualSurveys: bh.manualSurveys.map((s) => ({ ...s, visible })),
    }));
  };

  const handleShowBaseAndLatestOnly = () => {
    if (!activeBh || sortedSurveys.length === 0) return;
    const baseId = baselineSurvey?.id;
    const latestId = sortedSurveys[sortedSurveys.length - 1].id;
    updateActiveBh((bh) => ({
      ...bh,
      manualSurveys: bh.manualSurveys.map((s) => ({
        ...s,
        visible: s.id === baseId || s.id === latestId,
      })),
    }));
    onNotify('Showing baseline and latest reading sets only');
  };

  const activeProfile = useMemo(() => {
    if (computedProfiles.length === 0) return null;
    return (
      computedProfiles.find((p) => p.survey.id === selectedSurveyId) ??
      visibleComputedProfiles[visibleComputedProfiles.length - 1] ??
      computedProfiles[computedProfiles.length - 1]
    );
  }, [computedProfiles, visibleComputedProfiles, selectedSurveyId]);

  const activeProfileAlert = useMemo(() => {
    if (!activeProfile) return null;
    return evaluateInclinometerAlert(activeProfile.maxResultantDeltaMm, manualAlerts);
  }, [activeProfile, manualAlerts]);

  // CSV probe upload handler
  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeBh) return;

    try {
      const text = await file.text();
      const parsed = parseInclinometerProbeCsv(text, file.name);
      setCsvImportNotes(parsed.warnings);
      if (parsed.rows.length === 0) {
        onNotify(parsed.warnings[0] || 'No valid inclinometer probe rows found in CSV.');
        return;
      }

      const surveyNum = activeBh.manualSurveys.length;
      const newSurvey: InclinometerManualSurvey = {
        id: crypto.randomUUID(),
        label:
          surveyNum === 0
            ? 'Baseline (CSV)'
            : `Survey #${surveyNum} (${file.name.replace(/\.csv$/i, '').slice(0, 18)})`,
        timestamp: parsed.detectedTimestamp || toLocalDateTimeInputValue(),
        operator: parsed.detectedOperator || '',
        probeManufacturer: parsed.detectedManufacturer,
        probeSerialNumber: parsed.detectedProbeSerial || '',
        gaugeLengthM: parsed.detectedGaugeLengthM,
        readingUnitType: parsed.detectedUnitType,
        probeScaleFactor: parsed.detectedScaleFactor,
        checksumTolerance: parsed.detectedUnitType === 'raw_units' ? 30 : 1.0,
        sourceFileName: file.name,
        notes: `Imported from ${file.name} (${parsed.rows.length} depths)`,
        rows: parsed.rows,
      };

      updateActiveBh((bh) => ({
        ...bh,
        baselineSurveyId: bh.baselineSurveyId ?? newSurvey.id,
        manualSurveys: [...bh.manualSurveys, newSurvey],
      }));
      setSelectedSurveyId(newSurvey.id);
      onNotify(
        `Imported ${parsed.rows.length} depth rows from ${file.name} (${parsed.detectedManufacturer})`
      );
    } catch {
      onNotify('Failed to read CSV file.');
    }
  };

  const handleDownloadSampleCsv = async () => {
    const csv = generateSampleInclinometerCsv(activeBh?.name || 'BH-INC-01');
    const res = await saveOrShareFile(
      csv,
      `${(activeBh?.name || 'BH-INC-01').replace(/[^a-zA-Z0-9_-]+/g, '_')}_Probe_Sample.csv`,
      'text/csv;charset=utf-8',
      { category: 'other' }
    );
    onNotify(res.message);
  };

  const handleExportActiveSurveyCsv = async () => {
    if (!activeBh || !activeProfile) return;
    const header =
      'Depth_m,A0,A180,ChecksumA,ADiff,IncA_mm,CumA_mm,DeltaCumA_mm,B0,B180,ChecksumB,BDiff,IncB_mm,CumB_mm,DeltaCumB_mm,Resultant_mm,Bearing_deg';
    const rows = activeProfile.rows.map((r) =>
      [
        r.depthM.toFixed(2),
        r.a0,
        r.a180,
        r.checksumA,
        r.aDiff,
        r.incAMm,
        r.cumAMm,
        r.deltaCumAMm ?? '',
        r.b0,
        r.b180,
        r.checksumB,
        r.bDiff,
        r.incBMm,
        r.cumBMm,
        r.deltaCumBMm ?? '',
        r.resultantDeltaMm ?? '',
        r.resultantBearingDeg ?? '',
      ].join(',')
    );
    const res = await saveOrShareFile(
      [header, ...rows].join('\n'),
      `${activeBh.name}_${activeProfile.survey.label.replace(/[^a-zA-Z0-9_-]+/g, '_')}_Processed.csv`,
      'text/csv;charset=utf-8',
      { category: 'other' }
    );
    onNotify(res.message);
  };

  const handleAddManualSurveyTemplate = () => {
    if (!activeBh) return;
    const maxD = Math.max(
      2,
      Math.floor((activeBh.installation.casingBottomDepth ?? 15) * 2) / 2
    );
    const rows = [];
    for (let d = 0.5; d <= maxD; d += 0.5) {
      rows.push({ depthM: d, a0: 0, a180: 0, b0: 0, b180: 0, tempC: 12.0 });
    }
    const newSurvey: InclinometerManualSurvey = {
      id: crypto.randomUUID(),
      label:
        activeBh.manualSurveys.length === 0
          ? 'Baseline (Manual)'
          : `Survey #${activeBh.manualSurveys.length}`,
      timestamp: toLocalDateTimeInputValue(),
      operator: '',
      probeManufacturer: 'RST',
      probeSerialNumber: '',
      gaugeLengthM: 0.5,
      readingUnitType: 'raw_units',
      probeScaleFactor: 25000,
      checksumTolerance: 30,
      rows,
    };
    updateActiveBh((bh) => ({
      ...bh,
      baselineSurveyId: bh.baselineSurveyId ?? newSurvey.id,
      manualSurveys: [...bh.manualSurveys, newSurvey],
    }));
    setSelectedSurveyId(newSurvey.id);
    onNotify(`Created blank manual survey (${rows.length} depths)`);
  };

  // Photo handlers
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !activeBh) return;
    const added: CompressedPhoto[] = [];
    for (const file of Array.from(files)) {
      try {
        const comp = await compressImageFile(file);
        added.push({
          id: crypto.randomUUID(),
          dataUrl: comp.dataUrl,
          sizeKb: comp.sizeKb,
          caption: file.name.replace(/\.[^.]+$/, ''),
          takenAt: new Date().toISOString(),
        });
      } catch {
        // skip
      }
    }
    e.target.value = '';
    if (added.length > 0) {
      updateInstallation({
        ...activeBh.installation,
        photos: [...activeBh.installation.photos, ...added],
      });
      onNotify(`Added ${added.length} installation photo(s)`);
    }
  };

  const handleExportPdf = async () => {
    if (!activeBh) return;
    setIsExporting(true);
    try {
      const res = await exportInclinometerReportPdf(
        project,
        activeBh,
        schematicSvgRef.current,
        chartSvgRef.current
      );
      onNotify(res.message);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportDocx = async () => {
    if (!activeBh) return;
    setIsExporting(true);
    try {
      const res = await exportInclinometerReportDocx(project, activeBh);
      onNotify(res.message);
    } finally {
      setIsExporting(false);
    }
  };

  // IPI helpers
  const activeIpiEpoch: IpiReadingEpoch | null = useMemo(() => {
    if (!activeBh || activeBh.ipiConfig.epochs.length === 0) return null;
    return (
      activeBh.ipiConfig.epochs.find((e) => e.id === selectedIpiEpochId) ??
      activeBh.ipiConfig.epochs[activeBh.ipiConfig.epochs.length - 1]
    );
  }, [activeBh, selectedIpiEpochId]);

  const ipiComputed = useMemo(() => {
    if (!activeBh) return null;
    return computeIpiProfile(activeBh.ipiConfig, activeIpiEpoch);
  }, [activeBh, activeIpiEpoch]);

  const handleAutoBuildIpiChain = () => {
    if (!activeBh) return;
    const maxDepth = Math.max(
      4,
      Math.floor(activeBh.installation.casingBottomDepth ?? 18)
    );
    const step = 2.0;
    const sensors: IpiSensorNode[] = [];
    let idx = 1;
    for (let d = step; d <= maxDepth - 1; d += step) {
      const nodeNum = Math.ceil(idx / 4);
      const chNum = ((idx - 1) % 4) + 1;
      sensors.push({
        id: crypto.randomUUID(),
        label: `IPI-${String(idx).padStart(2, '0')}`,
        sensorSerialNumber: `IPI-${100 + idx}`,
        depthM: roundPrecision(d, 2),
        gaugeLengthM: step,
        busAddress: String(idx).padStart(2, '0'),
        nodeSerialNumber:
          activeBh.ipiConfig.nodeSerialNumber?.trim() || `WV-NODE-${300 + nodeNum}`,
        nodeChannelNumber:
          activeBh.ipiConfig.nodeChannelNumber?.trim() || `CH${chNum}`,
        zeroTiltAMmPerM: 0,
        zeroTiltBMmPerM: 0,
        zeroTempC: 12.0,
      });
      idx += 1;
    }
    updateIpiConfig({
      ...activeBh.ipiConfig,
      enabled: true,
      sensors,
    });
    onNotify(`Auto-generated ${sensors.length}-sensor IPI chain (${step} m spacing)`);
  };

  const handleAddIpiEpoch = () => {
    if (!activeBh) return;
    const readingsBySensorId: IpiReadingEpoch['readingsBySensorId'] = {};
    for (const s of activeBh.ipiConfig.sensors) {
      const prevR = activeIpiEpoch?.readingsBySensorId[s.id];
      readingsBySensorId[s.id] = {
        tiltAMmPerM: prevR?.tiltAMmPerM ?? s.zeroTiltAMmPerM,
        tiltBMmPerM: prevR?.tiltBMmPerM ?? s.zeroTiltBMmPerM,
        tempC: prevR?.tempC ?? s.zeroTempC ?? 12.0,
      };
    }
    const newEpoch: IpiReadingEpoch = {
      id: crypto.randomUUID(),
      timestamp: toLocalDateTimeInputValue(),
      label:
        activeBh.ipiConfig.epochs.length === 0
          ? 'IPI Baseline'
          : `IPI Epoch #${activeBh.ipiConfig.epochs.length}`,
      readingsBySensorId,
    };
    updateIpiConfig({
      ...activeBh.ipiConfig,
      baselineEpochId: activeBh.ipiConfig.baselineEpochId ?? newEpoch.id,
      epochs: [...activeBh.ipiConfig.epochs, newEpoch],
    });
    setSelectedIpiEpochId(newEpoch.id);
    onNotify('Added new IPI reading epoch');
  };

  const bearings = activeBh
    ? getGrooveBearings(activeBh.installation.grooveAzimuthADeg)
    : getGrooveBearings(0);

  return (
    <div className="space-y-5">
      {/* Top Header & Borehole Switcher Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <Compass className="w-5 h-5 text-sky-700" aria-hidden="true" />
              <span>Inclinometers · {project.name}</span>
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Grooved casing installation, grout calculator &amp; site diary, manual digital probe CSV analysis, and In-Place Inclinometer (IPI) automation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeBh && (
              <>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={isExporting}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300"
                >
                  <FileDown className="w-4 h-4" aria-hidden="true" />
                  <span>Report PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportDocx}
                  disabled={isExporting}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <FileText className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  <span>Word (.docx)</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Borehole selector strip */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          {boreholes.map((bh) => {
            const isSel = bh.id === activeBh?.id;
            return (
              <div
                key={bh.id}
                className={`inline-flex items-center rounded-lg border text-sm ${
                  isSel
                    ? 'border-sky-600 bg-sky-50 text-sky-950 font-semibold'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(bh.id);
                    setSelectedSurveyId(null);
                    setSelectedIpiEpochId(null);
                  }}
                  className="min-h-[40px] px-3 py-1.5 text-left"
                >
                  {bh.name}
                  <span className="ml-1.5 text-xs font-mono text-slate-500">
                    ({bh.installation.casingOuterDiameterMm}mm)
                  </span>
                </button>
                {boreholes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteBorehole(bh.id)}
                    title={`Delete ${bh.name}`}
                    className="px-2 py-1.5 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-3 text-sm font-semibold text-sky-800 hover:bg-sky-50"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Borehole</span>
          </button>

          <button
            type="button"
            onClick={handleLoadStarterSample}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            <span>Load Sample BH-INC-01</span>
          </button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleCreateBorehole}
            className="grid grid-cols-1 sm:grid-cols-12 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 items-end"
          >
            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Inclinometer Borehole ID
              </label>
              <input
                type="text"
                required
                value={newBhName}
                onChange={(e) => setNewBhName(e.target.value)}
                placeholder="e.g. BH-INC-02"
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Location / Chainage (optional)
              </label>
              <input
                type="text"
                value={newBhLoc}
                onChange={(e) => setNewBhLoc(e.target.value)}
                placeholder="e.g. South Wall Ch 0+240"
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
            </div>
            <div className="sm:col-span-3 flex gap-2">
              <button
                type="submit"
                className="min-h-[42px] flex-1 rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
              >
                Create
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Primary 3-Tab Sub-Navigation */}
        {activeBh && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
            {(
              [
                {
                  id: 'installation',
                  label: '1. Installation, Grout & Diary',
                  icon: Wrench,
                },
                {
                  id: 'manual_surveys',
                  label: `2. Manual Probe & CSV (${activeBh.manualSurveys.length})`,
                  icon: Activity,
                },
                {
                  id: 'ipi_automation',
                  label: `3. IPI Automation (${activeBh.ipiConfig.sensors.length})`,
                  icon: Cpu,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isAct = activeSubView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectSubView(tab.id)}
                  className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                    isAct
                      ? 'bg-white text-sky-900 shadow-2xs border border-sky-200'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {!activeBh ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-4">
          <h2 className="text-lg font-bold text-slate-900">
            No inclinometer boreholes in {project.name} yet
          </h2>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Create an inclinometer borehole to design grooved ABS casing installations, compute cement-bentonite grout mixes, upload manual digital probe CSV files, or configure automated In-Place Inclinometer (IPI) strings.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add Inclinometer Borehole</span>
            </button>
            <button
              type="button"
              onClick={handleLoadStarterSample}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-5 text-sm font-semibold text-sky-900 hover:bg-sky-100"
            >
              <span>Load Sample BH-INC-01</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* ============================================================== */}
          {/* SUB-VIEW 1: INSTALLATION, GROUT CALCULATOR & SITE DIARY        */}
          {/* ============================================================== */}
          {activeSubView === 'installation' && (
            <div className="space-y-4">
              {/* Sub-tabs matching VWP / MagEx */}
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
                {(
                  [
                    { id: 'schematic', label: 'Design & Schematic', icon: Layers },
                    { id: 'grout', label: 'Grout Calculator', icon: Beaker },
                    { id: 'diary', label: 'Site Diary', icon: ClipboardList },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setInstallSubTab(t.id)}
                      className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg px-3 text-xs sm:text-sm font-semibold transition-colors ${
                        installSubTab === t.id
                          ? 'bg-sky-50 text-sky-900 border border-sky-200'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {installSubTab === 'schematic' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                  {/* Left Form Column */}
                  <div className="xl:col-span-6 space-y-4">
                    {/* Geometry & Casing Spec */}
                    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                      <h2 className="text-base font-bold text-slate-900">
                        Borehole Geometry &amp; Grooved Casing Specification
                      </h2>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Installation Date &amp; Time
                          </label>
                          <input
                            type="datetime-local"
                            value={activeBh.installation.installationDate || ''}
                            onChange={(e) =>
                              updateInstallation({
                                ...activeBh.installation,
                                installationDate: e.target.value,
                              })
                            }
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Location / Chainage
                          </label>
                          <input
                            type="text"
                            value={activeBh.location || ''}
                            onChange={(e) =>
                              updateActiveBh((bh) => ({
                                ...bh,
                                location: e.target.value,
                              }))
                            }
                            placeholder="e.g. West Secant Wall Ch 0+120"
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            BH Depth ({project.unit})
                          </label>
                          <DecimalInput
                            value={activeBh.installation.boreholeDepth}
                            min={0}
                            onCommit={(val) =>
                              updateInstallation({
                                ...activeBh.installation,
                                boreholeDepth: val,
                              })
                            }
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-2.5 text-sm font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Casing Base ({project.unit})
                          </label>
                          <DecimalInput
                            value={activeBh.installation.casingBottomDepth}
                            min={0}
                            onCommit={(val) =>
                              updateInstallation({
                                ...activeBh.installation,
                                casingBottomDepth: val,
                              })
                            }
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-2.5 text-sm font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            GL ({project.unit}AOD)
                          </label>
                          <DecimalInput
                            value={activeBh.installation.groundLevelMaod}
                            onCommit={(val) =>
                              updateInstallation({
                                ...activeBh.installation,
                                groundLevelMaod: val,
                              })
                            }
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-2.5 text-sm font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            TOC Stick-up ({project.unit})
                          </label>
                          <DecimalInput
                            value={activeBh.installation.tocAboveGl}
                            min={0}
                            onCommit={(val) =>
                              updateInstallation({
                                ...activeBh.installation,
                                tocAboveGl: val,
                              })
                            }
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-2.5 text-sm font-mono tabular-nums"
                          />
                        </div>
                      </div>

                      {/* Casing OD quick selector */}
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-slate-700">
                          Standard Grooved Casing Size (auto-syncs Grout Calculator OD)
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {INCLINOMETER_CASING_SPECS.map((spec) => {
                            const active =
                              activeBh.installation.casingOuterDiameterMm === spec.odMm;
                            return (
                              <button
                                key={spec.odMm}
                                type="button"
                                onClick={() =>
                                  updateInstallation({
                                    ...activeBh.installation,
                                    casingOuterDiameterMm: spec.odMm,
                                    casingInnerDiameterMm: spec.idMm,
                                    groutMix: {
                                      ...(activeBh.installation.groutMix ??
                                        createDefaultInclinometerBorehole().installation
                                          .groutMix!),
                                      casingOuterDiameterMm: spec.odMm,
                                    },
                                  })
                                }
                                className={`min-h-[42px] rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                                  active
                                    ? 'border-sky-600 bg-sky-50 text-sky-950 font-semibold'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {spec.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Coupling Type
                          </label>
                          <select
                            value={activeBh.installation.couplingType}
                            onChange={(e) =>
                              updateInstallation({
                                ...activeBh.installation,
                                couplingType: e.target
                                  .value as InclinometerCouplingType,
                              })
                            }
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                          >
                            {Object.entries(INCLINOMETER_COUPLING_LABELS).map(
                              ([k, lbl]) => (
                                <option key={k} value={k}>
                                  {lbl}
                                </option>
                              )
                            )}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Section Length ({project.unit})
                          </label>
                          <DecimalInput
                            value={activeBh.installation.sectionLength}
                            min={0.5}
                            emptyFallback={3}
                            onCommit={(val) =>
                              updateInstallation({
                                ...activeBh.installation,
                                sectionLength: val ?? 3,
                              })
                            }
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Base Fixity Socket ({project.unit})
                          </label>
                          <DecimalInput
                            value={activeBh.installation.socketDepthM ?? 0}
                            min={0}
                            onCommit={(val) =>
                              updateInstallation({
                                ...activeBh.installation,
                                socketDepthM: val,
                              })
                            }
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                          />
                        </div>
                      </div>

                      {/* A+ Groove Azimuth */}
                      <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-bold uppercase tracking-wide text-sky-950">
                            A+ Groove Compass Azimuth (0°–359° clockwise from North)
                          </label>
                          <span className="text-xs font-mono font-semibold text-sky-900">
                            A+: {bearings.aPlus.toFixed(0)}° ({formatCompassCardinal(bearings.aPlus)}) · B+: {bearings.bPlus.toFixed(0)}° ({formatCompassCardinal(bearings.bPlus)})
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                          <div className="sm:col-span-4">
                            <DecimalInput
                              value={activeBh.installation.grooveAzimuthADeg}
                              min={0}
                              emptyFallback={0}
                              onCommit={(val) =>
                                updateInstallation({
                                  ...activeBh.installation,
                                  grooveAzimuthADeg: normalizeAzimuth(val ?? 0),
                                })
                              }
                              className="min-h-[42px] w-full rounded-lg border border-sky-300 bg-white px-3 text-sm font-mono font-bold tabular-nums"
                            />
                          </div>
                          <div className="sm:col-span-8">
                            <input
                              type="text"
                              value={activeBh.installation.aPlusDescription || ''}
                              onChange={(e) =>
                                updateInstallation({
                                  ...activeBh.installation,
                                  aPlusDescription: e.target.value,
                                })
                              }
                              placeholder="A+ Direction Note (e.g. Towards Excavation / Downslope)"
                              className="min-h-[42px] w-full rounded-lg border border-sky-200 bg-white px-3 text-sm"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Coordinates */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Easting (m)
                          </label>
                          <input
                            type="text"
                            value={activeBh.installation.easting || ''}
                            onChange={(e) =>
                              updateInstallation({
                                ...activeBh.installation,
                                easting: e.target.value,
                              })
                            }
                            placeholder="532395.80"
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Northing (m)
                          </label>
                          <input
                            type="text"
                            value={activeBh.installation.northing || ''}
                            onChange={(e) =>
                              updateInstallation({
                                ...activeBh.installation,
                                northing: e.target.value,
                              })
                            }
                            placeholder="181892.40"
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            what3words
                          </label>
                          <input
                            type="text"
                            value={activeBh.installation.what3words || ''}
                            onChange={(e) =>
                              updateInstallation({
                                ...activeBh.installation,
                                what3words: e.target.value,
                              })
                            }
                            placeholder="slope.groove.depth"
                            className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                          />
                        </div>
                      </div>
                    </section>

                    {/* Geological Strata Editor */}
                    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900">
                          Geological Strata Log
                        </h3>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setIs3dStrataOpen(true)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-sky-600 bg-sky-50 px-2.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                          >
                            <Layers className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                            <span>3D Strata View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const lastTo =
                                activeBh.installation.strata[
                                  activeBh.installation.strata.length - 1
                                ]?.toDepth ?? 0;
                              const nextLayer: StrataLayer = {
                                id: crypto.randomUUID(),
                                fromDepth: lastTo,
                                toDepth: roundPrecision(lastTo + 4, 2),
                                description: 'Clay / Sand Stratum',
                                color:
                                  STRATA_COLORS[
                                    activeBh.installation.strata.length %
                                      STRATA_COLORS.length
                                  ],
                              };
                              updateInstallation({
                                ...activeBh.installation,
                                strata: [...activeBh.installation.strata, nextLayer],
                              });
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Add Stratum</span>
                          </button>
                        </div>
                      </div>

                      {activeBh.installation.strata.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No geological strata logged yet.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {activeBh.installation.strata.map((st, idx) => (
                            <div
                              key={st.id}
                              className="grid grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 bg-slate-50/70 p-2"
                            >
                              <div className="col-span-2">
                                <DecimalInput
                                  value={st.fromDepth}
                                  min={0}
                                  emptyFallback={0}
                                  onCommit={(val) => {
                                    const next = [...activeBh.installation.strata];
                                    next[idx] = { ...st, fromDepth: val ?? 0 };
                                    updateInstallation({
                                      ...activeBh.installation,
                                      strata: next,
                                    });
                                  }}
                                  className="min-h-[38px] w-full rounded border border-slate-300 bg-white px-2 text-xs font-mono"
                                />
                              </div>
                              <div className="col-span-2">
                                <DecimalInput
                                  value={st.toDepth}
                                  min={0}
                                  emptyFallback={0}
                                  onCommit={(val) => {
                                    const next = [...activeBh.installation.strata];
                                    next[idx] = { ...st, toDepth: val ?? 0 };
                                    updateInstallation({
                                      ...activeBh.installation,
                                      strata: next,
                                    });
                                  }}
                                  className="min-h-[38px] w-full rounded border border-slate-300 bg-white px-2 text-xs font-mono"
                                />
                              </div>
                              <div className="col-span-6">
                                <input
                                  type="text"
                                  value={st.description}
                                  onChange={(e) => {
                                    const next = [...activeBh.installation.strata];
                                    next[idx] = { ...st, description: e.target.value };
                                    updateInstallation({
                                      ...activeBh.installation,
                                      strata: next,
                                    });
                                  }}
                                  className="min-h-[38px] w-full rounded border border-slate-300 bg-white px-2 text-xs"
                                />
                              </div>
                              <div className="col-span-1 flex justify-center">
                                <input
                                  type="color"
                                  value={st.color}
                                  onChange={(e) => {
                                    const next = [...activeBh.installation.strata];
                                    next[idx] = { ...st, color: e.target.value };
                                    updateInstallation({
                                      ...activeBh.installation,
                                      strata: next,
                                    });
                                  }}
                                  className="h-7 w-7 rounded border border-slate-300 cursor-pointer"
                                />
                              </div>
                              <div className="col-span-1 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateInstallation({
                                      ...activeBh.installation,
                                      strata: activeBh.installation.strata.filter(
                                        (x) => x.id !== st.id
                                      ),
                                    })
                                  }
                                  className="p-1.5 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Installation Photos & Notes */}
                    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">
                          Site Photos &amp; Installation Notes
                        </h3>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setCameraOpen(true)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                          >
                            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Take Photo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => photoInputRef.current?.click()}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Upload Photo</span>
                          </button>
                          <input
                            ref={photoInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            onChange={handlePhotoUpload}
                            className="hidden"
                          />
                        </div>
                      </div>

                      {activeBh.installation.photos.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          {activeBh.installation.photos.map((ph) => (
                            <div
                              key={ph.id}
                              className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50"
                            >
                              <img
                                src={ph.dataUrl}
                                alt={ph.caption || 'Installation photo'}
                                className="h-28 w-full object-cover"
                              />
                              <div className="p-2 flex items-center gap-1">
                                <input
                                  type="text"
                                  value={ph.caption || ''}
                                  onChange={(e) =>
                                    updateInstallation({
                                      ...activeBh.installation,
                                      photos: activeBh.installation.photos.map((x) =>
                                        x.id === ph.id
                                          ? { ...x, caption: e.target.value }
                                          : x
                                      ),
                                    })
                                  }
                                  placeholder="Caption..."
                                  className="min-h-[30px] flex-1 rounded border border-slate-200 bg-white px-2 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateInstallation({
                                      ...activeBh.installation,
                                      photos: activeBh.installation.photos.filter(
                                        (x) => x.id !== ph.id
                                      ),
                                    })
                                  }
                                  className="p-1 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <textarea
                        rows={3}
                        value={activeBh.installation.notes || ''}
                        onChange={(e) =>
                          updateInstallation({
                            ...activeBh.installation,
                            notes: e.target.value,
                          })
                        }
                        placeholder="Headworks protection, buoyancy water-fill verification, tremie grouting observations..."
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </section>
                  </div>

                  {/* Right Live Schematic Column (Isolated Zoom & Materials Summary) */}
                  <div className="xl:col-span-6 space-y-3">
                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                          <Compass className="w-4 h-4 text-sky-700" aria-hidden="true" />
                          <span>Live Borehole Schematic</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5">
                            <span className="px-1.5 text-[11px] font-medium text-slate-500">
                              Text
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustSchematicTextScale(-0.1)}
                              disabled={schematicTextScale <= MIN_SCHEMATIC_TEXT_SCALE}
                              title="Decrease schematic text size"
                              className="inline-flex h-7 items-center justify-center rounded-md px-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                            >
                              A−
                            </button>
                            <span className="min-w-[40px] text-center font-mono text-[11px] font-semibold text-slate-800">
                              {Math.round(schematicTextScale * 100)}%
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustSchematicTextScale(0.1)}
                              disabled={schematicTextScale >= MAX_SCHEMATIC_TEXT_SCALE}
                              title="Increase schematic text size"
                              className="inline-flex h-7 items-center justify-center rounded-md px-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                            >
                              A+
                            </button>
                          </div>

                          <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                setSchematicZoom((z) =>
                                  Math.max(MIN_SCHEMATIC_ZOOM, Number((z - 0.25).toFixed(2)))
                                )
                              }
                              disabled={schematicZoom <= MIN_SCHEMATIC_ZOOM}
                              title="Zoom out schematic"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                            >
                              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <span className="min-w-[44px] text-center font-mono text-[11px] font-semibold text-slate-800">
                              {Math.round(schematicZoom * 100)}%
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setSchematicZoom((z) =>
                                  Math.min(MAX_SCHEMATIC_ZOOM, Number((z + 0.25).toFixed(2)))
                                )
                              }
                              disabled={schematicZoom >= MAX_SCHEMATIC_ZOOM}
                              title="Zoom in schematic"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                            >
                              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            {schematicZoom !== 1 && (
                              <button
                                type="button"
                                onClick={resetSchematicZoom}
                                title="Reset zoom to 100%"
                                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-sky-700 hover:bg-sky-50"
                              >
                                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                <span>Reset</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div
                        ref={schematicViewportRef}
                        data-no-swipe="true"
                        className="w-full max-h-[720px] overflow-auto bg-slate-50/40 p-2 touch-pan-x touch-pan-y"
                      >
                        <InclinometerSchematicSvg
                          borehole={activeBh}
                          unit={project.unit}
                          svgRef={schematicSvgRef}
                          zoom={schematicZoom}
                          textScale={schematicTextScale}
                        />
                      </div>

                      <div className="border-t border-slate-100 bg-slate-50/70 px-3 py-1.5 text-[11px] text-slate-500">
                        Tip: Pinch, use Ctrl + Scroll, or click +/- to zoom only the schematic. Drag/scroll inside the frame to pan.
                      </div>
                    </div>

                    {/* Casings & Materials Used Live Summary */}
                    {activeMaterialsSummary && (
                      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                            <Package className="w-4 h-4 text-sky-700" aria-hidden="true" />
                            Casings &amp; Materials Used (Included in Reports)
                          </h3>
                          <button
                            type="button"
                            onClick={() => setInstallSubTab('diary')}
                            className="text-xs font-semibold text-sky-700 hover:text-sky-900 underline"
                          >
                            Log casings / mixes in Site Diary →
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                            <div className="text-slate-500 font-medium">Installed Casings</div>
                            <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                              {activeMaterialsSummary.designSections} pcs
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {activeMaterialsSummary.totalInstalledCasingLen.toFixed(2)} {project.unit} @ {activeMaterialsSummary.secLen.toFixed(1)} {project.unit}/pc
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                            <div className="text-slate-500 font-medium">Couplings &amp; Caps</div>
                            <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                              {activeMaterialsSummary.couplings} coupl. / 2 caps
                            </div>
                            <div className="text-[11px] text-slate-500">
                              1 bottom cap + 1 top lockable cap
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                            <div className="text-slate-500 font-medium">
                              {activeMaterialsSummary.grout.totalGroutPumpedL > 0
                                ? 'Grout Pumped (Actual)'
                                : 'Grout Estimate'}
                            </div>
                            <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                              {activeMaterialsSummary.grout.totalGroutPumpedL > 0
                                ? `${activeMaterialsSummary.grout.totalGroutPumpedL.toFixed(0)} L`
                                : `${activeMaterialsSummary.grout.designVolumeL.toFixed(0)} L`}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {activeMaterialsSummary.grout.totalGroutPumpedL > 0
                                ? `${activeMaterialsSummary.grout.totalMixesDone} mixes (Est. ${activeMaterialsSummary.grout.designVolumeL.toFixed(0)} L)`
                                : `Est. ${activeMaterialsSummary.grout.estimatedMixesCeil} mixes`}
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                            <div className="text-slate-500 font-medium">Cement / Bentonite</div>
                            <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                              {activeMaterialsSummary.grout.totalMixesDone > 0
                                ? `${activeMaterialsSummary.grout.totalCementBagsCeil}c / ${activeMaterialsSummary.grout.totalBentoniteBagsCeil}b bags`
                                : `${activeMaterialsSummary.grout.estimatedCementBagsCeil}c / ${activeMaterialsSummary.grout.estimatedBentoniteBagsCeil}b bags`}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {activeMaterialsSummary.grout.totalMixesDone > 0
                                ? `${activeMaterialsSummary.grout.totalCementKg.toFixed(0)} kg C · ${activeMaterialsSummary.grout.totalBentoniteKg.toFixed(0)} kg B · ${activeMaterialsSummary.grout.totalWaterL.toFixed(0)} L W`
                                : `Est. ${activeMaterialsSummary.grout.estimatedCementKg.toFixed(0)} kg C · ${activeMaterialsSummary.grout.estimatedBentoniteKg.toFixed(0)} kg B`}
                            </div>
                          </div>
                        </div>

                        {activeMaterialsSummary.grout.casingUsageTotals.length > 0 && (
                          <div className="rounded-lg border border-sky-200 bg-sky-50/60 px-3 py-2 text-xs text-sky-950">
                            <span className="font-bold">Site Diary Logged Casings: </span>
                            {activeMaterialsSummary.grout.casingUsageTotals
                              .map(
                                (c) =>
                                  `${c.dimension}: ${c.totalSections} pcs (${c.totalLength.toFixed(1)} ${project.unit})`
                              )
                              .join(' · ')}
                          </div>
                        )}
                      </section>
                    )}
                  </div>
                </div>
              )}

              {installSubTab === 'grout' && (
                <MagExGroutDiaryPanel
                  mode="grout"
                  project={project}
                  boreholeName={activeBh.name}
                  data={activeBh.installation}
                  onChange={updateInstallation}
                  onExportReport={handleExportPdf}
                  isExporting={isExporting}
                  onNotify={onNotify}
                  presets={INCLINOMETER_GROUT_PRESETS}
                  mixingGuidanceNote="Verified Mixing Sequence (Mikkelsen / RST / Geokon): Always mix Water + Cement thoroughly FIRST, then add Bentonite slowly while circulating until creamy. Fill the grooved casing with clean water during grouting to counter buoyancy flotation."
                />
              )}

              {installSubTab === 'diary' && (
                <MagExGroutDiaryPanel
                  mode="diary"
                  project={project}
                  boreholeName={activeBh.name}
                  data={activeBh.installation}
                  onChange={updateInstallation}
                  onExportReport={handleExportPdf}
                  isExporting={isExporting}
                  onNotify={onNotify}
                  presets={INCLINOMETER_GROUT_PRESETS}
                />
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* SUB-VIEW 2: MANUAL PROBE SURVEYS & CSV UPLOAD                  */}
          {/* ============================================================== */}
          {activeSubView === 'manual_surveys' && (
            <div className="space-y-4">
              {/* Upload & Actions Toolbar */}
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Manual Digital Probe Surveys &amp; CSV Upload
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600">
                      Upload biaxial probe CSV files (RST Digital MEMS, Geokon GK-604D, Slope Indicator Digitilt, Sisgeo — Depth, A0, A180, B0, B180). Auto-calculates Checksums, Bias-Corrected Δ, and Bottom-Up Cumulative Profiles.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => csvInputRef.current?.click()}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
                    >
                      <Upload className="w-4 h-4" aria-hidden="true" />
                      <span>Upload Probe CSV</span>
                    </button>
                    <input
                      ref={csvInputRef}
                      type="file"
                      accept=".csv,.txt,.dat"
                      onChange={handleCsvFileUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={handleDownloadSampleCsv}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" />
                      <span>Sample CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAddManualSurveyTemplate}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>Blank Survey</span>
                    </button>
                    {activeProfile && (
                      <button
                        type="button"
                        onClick={handleExportActiveSurveyCsv}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                        <span>Export Processed CSV</span>
                      </button>
                    )}
                  </div>
                </div>

                {csvImportNotes.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    {csvImportNotes.join(' ')}
                  </div>
                )}

                {/* Custom Alert Thresholds Bar & Collapsible Editor */}
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                        <Bell className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                        Alert Triggers:
                      </span>
                      {enabledManualAlerts.length === 0 ? (
                        <span className="text-xs text-slate-500">None active</span>
                      ) : (
                        enabledManualAlerts.map((alert) => {
                          const breachedSets = visibleComputedProfiles.filter(
                            (p) =>
                              p.survey.id !== baselineSurvey?.id &&
                              p.maxResultantDeltaMm >= alert.thresholdMm
                          ).length;
                          return (
                            <span
                              key={alert.id}
                              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-mono"
                            >
                              <span
                                className="inline-block w-2 h-2 rounded-full"
                                style={{ backgroundColor: alert.color }}
                              />
                              <span className="font-sans font-semibold text-slate-700">
                                {alert.label}:
                              </span>
                              <span className="text-slate-900">
                                ±{alert.thresholdMm} mm
                              </span>
                              {breachedSets > 0 && (
                                <span
                                  className="ml-0.5 font-sans font-bold"
                                  style={{ color: alert.color }}
                                >
                                  ({breachedSets} hit)
                                </span>
                              )}
                            </span>
                          );
                        })
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveBh((bh) => ({
                            ...bh,
                            showAlertLines: bh.showAlertLines === false ? true : false,
                          }))
                        }
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${
                          showAlertLines
                            ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {showAlertLines ? (
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{showAlertLines ? 'Lines On' : 'Lines Off'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAlertsEditor((v) => !v)}
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                          showAlertsEditor
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{showAlertsEditor ? 'Done Editing' : 'Set Alerts'}</span>
                      </button>
                    </div>
                  </div>

                  {showAlertsEditor && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-slate-600">
                          Configure displacement trigger levels (mm) for cumulative Δ charts, polar plot rings, tables, and reports.
                        </p>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateManualAlerts([
                                ...manualAlerts,
                                {
                                  id: crypto.randomUUID(),
                                  label:
                                    manualAlerts.length === 0
                                      ? 'Alert'
                                      : manualAlerts.length === 1
                                      ? 'Action'
                                      : `Level ${manualAlerts.length + 1}`,
                                  thresholdMm:
                                    manualAlerts.length > 0
                                      ? Math.max(...manualAlerts.map((a) => a.thresholdMm)) + 10
                                      : 15,
                                  color:
                                    INCLINOMETER_ALERT_COLORS[
                                      manualAlerts.length % INCLINOMETER_ALERT_COLORS.length
                                    ],
                                  enabled: true,
                                },
                              ])
                            }
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-md bg-sky-600 px-2.5 text-xs font-semibold text-white hover:bg-sky-700"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Add Alert</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateManualAlerts(createDefaultInclinometerAlerts(15, 25))
                            }
                            className="inline-flex min-h-[32px] items-center rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Reset Defaults
                          </button>
                        </div>
                      </div>

                      {manualAlerts.length === 0 ? (
                        <div className="rounded-md border border-dashed border-slate-300 bg-white px-3 py-3 text-center text-xs text-slate-500">
                          No alert thresholds defined. Click &ldquo;Add Alert&rdquo; to create one.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {manualAlerts.map((alert) => (
                            <div
                              key={alert.id}
                              className={`flex flex-wrap items-center gap-2 rounded-lg border bg-white p-2 ${
                                alert.enabled === false
                                  ? 'border-slate-200 opacity-60'
                                  : 'border-slate-200'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  updateManualAlerts(
                                    manualAlerts.map((a) =>
                                      a.id === alert.id
                                        ? { ...a, enabled: a.enabled === false ? true : false }
                                        : a
                                    )
                                  )
                                }
                                title={
                                  alert.enabled === false
                                    ? 'Enable this alert'
                                    : 'Disable this alert'
                                }
                                className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${
                                  alert.enabled === false
                                    ? 'border-slate-200 bg-slate-50 text-slate-400'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {alert.enabled === false ? (
                                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>

                              <input
                                type="text"
                                value={alert.label}
                                onChange={(e) =>
                                  updateManualAlerts(
                                    manualAlerts.map((a) =>
                                      a.id === alert.id
                                        ? { ...a, label: e.target.value }
                                        : a
                                    )
                                  )
                                }
                                placeholder="Alert label"
                                className="min-h-[34px] flex-1 min-w-[120px] rounded-md border border-slate-300 px-2 text-xs font-semibold"
                              />

                              <div className="flex items-center gap-1">
                                <span className="text-xs text-slate-500">±</span>
                                <DecimalInput
                                  value={alert.thresholdMm}
                                  min={0.1}
                                  emptyFallback={10}
                                  onCommit={(val) =>
                                    updateManualAlerts(
                                      manualAlerts.map((a) =>
                                        a.id === alert.id
                                          ? { ...a, thresholdMm: val ?? 10 }
                                          : a
                                      )
                                    )
                                  }
                                  className="min-h-[34px] w-20 rounded-md border border-slate-300 px-2 text-xs font-mono text-right"
                                />
                                <span className="text-xs font-mono text-slate-500">mm</span>
                              </div>

                              <div className="flex items-center gap-1">
                                {INCLINOMETER_ALERT_COLORS.map((hex) => (
                                  <button
                                    key={hex}
                                    type="button"
                                    onClick={() =>
                                      updateManualAlerts(
                                        manualAlerts.map((a) =>
                                          a.id === alert.id ? { ...a, color: hex } : a
                                        )
                                      )
                                    }
                                    aria-label={`Set color ${hex}`}
                                    className={`h-5 w-5 rounded-full border-2 ${
                                      alert.color === hex
                                        ? 'border-slate-900 scale-110'
                                        : 'border-white'
                                    }`}
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  updateManualAlerts(
                                    manualAlerts.filter((a) => a.id !== alert.id)
                                  )
                                }
                                title="Delete alert level"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Survey reading sets selector with On/Off toggles */}
                {sortedSurveys.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs text-slate-600">
                        Reading Sets:{' '}
                        <strong className="text-slate-900 font-mono">
                          {visibleSurveyCount} of {sortedSurveys.length}
                        </strong>{' '}
                        on · Baseline:{' '}
                        <strong className="text-slate-900">
                          {baselineSurvey?.label ?? 'None'}
                        </strong>
                      </div>
                      {sortedSurveys.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSetAllSurveysVisible(true)}
                            className="min-h-[30px] rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            All On
                          </button>
                          <button
                            type="button"
                            onClick={handleShowBaseAndLatestOnly}
                            className="min-h-[30px] rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Base + Latest
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetAllSurveysVisible(false)}
                            className="min-h-[30px] rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            All Off
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {sortedSurveys.map((s) => {
                        const isSel = activeProfile?.survey.id === s.id;
                        const isBase = baselineSurvey?.id === s.id;
                        const isVis = isManualSurveyVisible(s);
                        const seriesColor = colorBySurveyId[s.id] ?? '#0284c7';
                        return (
                          <div
                            key={s.id}
                            className={`inline-flex items-center rounded-lg border text-xs sm:text-sm transition-opacity ${
                              isSel
                                ? 'border-sky-600 bg-sky-50 text-sky-950 font-semibold'
                                : isVis
                                ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                : 'border-dashed border-slate-300 bg-slate-50 text-slate-400'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleSurveyVisibility(s.id)}
                              title={
                                isVis
                                  ? `Turn off "${s.label}" from charts & reports`
                                  : `Turn on "${s.label}" in charts & reports`
                              }
                              aria-label={isVis ? `Hide ${s.label}` : `Show ${s.label}`}
                              aria-pressed={isVis}
                              className={`inline-flex min-h-[38px] items-center justify-center pl-2.5 pr-1.5 ${
                                isVis
                                  ? 'text-slate-700 hover:text-slate-900'
                                  : 'text-slate-400 hover:text-sky-700'
                              }`}
                            >
                              {isVis ? (
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedSurveyId(s.id)}
                              className={`inline-flex items-center gap-1.5 min-h-[38px] pr-2.5 py-1.5 text-left ${
                                !isVis ? 'line-through decoration-slate-400' : ''
                              }`}
                            >
                              <span
                                className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                                style={{
                                  backgroundColor: isVis ? seriesColor : '#cbd5e1',
                                }}
                              />
                              <span>{s.label}</span>
                              {isBase && (
                                <span className="ml-1 font-mono text-[11px] text-emerald-700 font-bold no-underline">
                                  [BASE]
                                </span>
                              )}
                            </button>
                            {!isBase && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateActiveBh((bh) => ({
                                    ...bh,
                                    baselineSurveyId: s.id,
                                  }));
                                  onNotify(`Set "${s.label}" as Baseline`);
                                }}
                                title="Set as Baseline"
                                className="px-2 py-1 text-[11px] font-medium text-sky-700 hover:underline"
                              >
                                Base
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                updateActiveBh((bh) => ({
                                  ...bh,
                                  manualSurveys: bh.manualSurveys.filter(
                                    (x) => x.id !== s.id
                                  ),
                                }));
                                onNotify(`Deleted survey "${s.label}"`);
                              }}
                              title="Delete survey"
                              className="px-2 py-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* KPI Strip for Active Survey */}
              {activeProfile && (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div
                      className="rounded-xl border bg-white p-3.5"
                      style={{
                        borderColor: activeProfileAlert ? activeProfileAlert.color : '#e2e8f0',
                      }}
                    >
                      <div className="flex items-center justify-between gap-1 text-xs font-medium text-slate-500">
                        <span>Max Resultant Δ vs Base</span>
                        {activeProfileAlert && (
                          <span
                            className="font-bold uppercase tracking-wide text-[10px]"
                            style={{ color: activeProfileAlert.color }}
                          >
                            {activeProfileAlert.label}
                          </span>
                        )}
                      </div>
                      <div
                        className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900"
                        style={
                          activeProfileAlert
                            ? { color: activeProfileAlert.color }
                            : undefined
                        }
                      >
                        {activeProfile.maxResultantDeltaMm.toFixed(2)} mm
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        {activeProfile.maxResultantDepthM !== null
                          ? `at ${activeProfile.maxResultantDepthM.toFixed(1)} ${project.unit} bgl`
                          : 'Baseline epoch'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="text-xs font-medium text-slate-500">
                        Top ΔA / ΔB vs Base
                      </div>
                      <div className="mt-1 text-lg font-bold font-mono tabular-nums text-sky-900">
                        {activeProfile.surfaceDeltaAMm !== null
                          ? `${activeProfile.surfaceDeltaAMm.toFixed(2)} / ${(activeProfile.surfaceDeltaBMm ?? 0).toFixed(2)} mm`
                          : '0.00 / 0.00 mm'}
                      </div>
                      <div className="text-xs text-slate-500">
                        A+ = {bearings.aPlus.toFixed(0)}° · B+ = {bearings.bPlus.toFixed(0)}°
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="text-xs font-medium text-slate-500">
                        Probe Checksum QA (A0+A180)
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-lg font-bold font-mono">
                        {activeProfile.flaggedChecksumCount === 0 ? (
                          <>
                            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                            <span className="text-emerald-800">PASS</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-5 h-5 text-amber-600" />
                            <span className="text-amber-800">
                              {activeProfile.flaggedChecksumCount} Flag(s)
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        Mean A:{activeProfile.meanChecksumA} · B:{activeProfile.meanChecksumB}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="text-xs font-medium text-slate-500">
                        Probe Config
                      </div>
                      <div className="mt-1 text-sm font-bold text-slate-900 truncate">
                        {activeProfile.survey.probeManufacturer || 'Digital Probe'} · L=
                        {activeProfile.survey.gaugeLengthM} m
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        K={activeProfile.survey.probeScaleFactor} ({activeProfile.survey.readingUnitType})
                      </div>
                    </div>
                  </div>

                  {/* Survey Metadata Quick Editor */}
                  <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                      <div className="col-span-2">
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Survey Label
                        </label>
                        <input
                          type="text"
                          value={activeProfile.survey.label}
                          onChange={(e) =>
                            updateActiveBh((bh) => ({
                              ...bh,
                              manualSurveys: bh.manualSurveys.map((s) =>
                                s.id === activeProfile.survey.id
                                  ? { ...s, label: e.target.value }
                                  : s
                              ),
                            }))
                          }
                          className="min-h-[38px] w-full rounded-lg border border-slate-300 px-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Reading Unit
                        </label>
                        <select
                          value={activeProfile.survey.readingUnitType}
                          onChange={(e) =>
                            updateActiveBh((bh) => ({
                              ...bh,
                              manualSurveys: bh.manualSurveys.map((s) =>
                                s.id === activeProfile.survey.id
                                  ? {
                                      ...s,
                                      readingUnitType: e.target
                                        .value as InclinometerReadingUnitType,
                                    }
                                  : s
                              ),
                            }))
                          }
                          className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs sm:text-sm"
                        >
                          <option value="raw_units">Raw Units (K=25000)</option>
                          <option value="sin_theta">sin(θ)</option>
                          <option value="degrees">Degrees (°)</option>
                          <option value="mm_per_m">mm/m</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Gauge L (m)
                        </label>
                        <DecimalInput
                          value={activeProfile.survey.gaugeLengthM}
                          min={0.1}
                          emptyFallback={0.5}
                          onCommit={(val) =>
                            updateActiveBh((bh) => ({
                              ...bh,
                              manualSurveys: bh.manualSurveys.map((s) =>
                                s.id === activeProfile.survey.id
                                  ? { ...s, gaugeLengthM: val ?? 0.5 }
                                  : s
                              ),
                            }))
                          }
                          className="min-h-[38px] w-full rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Scale Factor K
                        </label>
                        <DecimalInput
                          value={activeProfile.survey.probeScaleFactor}
                          min={1}
                          emptyFallback={25000}
                          onCommit={(val) =>
                            updateActiveBh((bh) => ({
                              ...bh,
                              manualSurveys: bh.manualSurveys.map((s) =>
                                s.id === activeProfile.survey.id
                                  ? { ...s, probeScaleFactor: val ?? 25000 }
                                  : s
                              ),
                            }))
                          }
                          className="min-h-[38px] w-full rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Probe S/N
                        </label>
                        <input
                          type="text"
                          value={activeProfile.survey.probeSerialNumber || ''}
                          onChange={(e) =>
                            updateActiveBh((bh) => ({
                              ...bh,
                              manualSurveys: bh.manualSurveys.map((s) =>
                                s.id === activeProfile.survey.id
                                  ? { ...s, probeSerialNumber: e.target.value }
                                  : s
                              ),
                            }))
                          }
                          placeholder="RST-MEMS-4821"
                          className="min-h-[38px] w-full rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                        />
                      </div>
                    </div>
                  </section>

                  {/* Interactive Profile Charts */}
                  <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        Displacement &amp; QA/QC Plots
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'cumulative_delta', label: 'Cumulative Δ (A & B)' },
                            { id: 'incremental_delta', label: 'Incremental (Shear Zone)' },
                            { id: 'checksum_qa', label: 'Checksum QA' },
                            { id: 'polar', label: 'Polar Vector Plan' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setChartMode(m.id)}
                            className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold ${
                              chartMode === m.id
                                ? 'border-sky-600 bg-sky-50 text-sky-900'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <InclinometerCharts
                      profiles={visibleComputedProfiles}
                      totalSurveyCount={computedProfiles.length}
                      selectedSurveyId={
                        isManualSurveyVisible(activeProfile.survey)
                          ? activeProfile.survey.id
                          : null
                      }
                      mode={chartMode}
                      alerts={manualAlerts}
                      showAlerts={showAlertLines}
                      colorBySurveyId={colorBySurveyId}
                      aPlusAzimuthDeg={activeBh.installation.grooveAzimuthADeg}
                      unit={project.unit}
                      svgRef={chartSvgRef}
                    />
                    {!isManualSurveyVisible(activeProfile.survey) &&
                      visibleComputedProfiles.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                          <span>
                            Currently inspecting <strong>{activeProfile.survey.label}</strong>, which is turned off on the plot.
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleToggleSurveyVisibility(activeProfile.survey.id)
                            }
                            className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Turn On</span>
                          </button>
                        </div>
                      )}
                  </section>

                  {/* Reading Sets Comparison & On/Off Summary Table */}
                  {computedProfiles.length > 0 && (
                    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">
                          Reading Sets &amp; Alert Summary
                        </h3>
                        <span className="text-xs text-slate-500">
                          {visibleSurveyCount} active · {hiddenSurveyCount} hidden
                        </span>
                      </div>
                      <div className="overflow-x-auto" data-no-swipe="true">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-900 text-white text-left">
                              <th className="px-2.5 py-2 text-center w-14">Show</th>
                              <th className="px-2.5 py-2">Survey Set</th>
                              <th className="px-2 py-2">Date</th>
                              <th className="px-2 py-2 text-right font-mono">Max |ΔA|</th>
                              <th className="px-2 py-2 text-right font-mono">Max |ΔB|</th>
                              <th className="px-2 py-2 text-right font-mono">Max Resultant</th>
                              <th className="px-2 py-2 text-center">QA Flags</th>
                              <th className="px-2.5 py-2 text-center">Alert Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {computedProfiles.map((prof) => {
                              const s = prof.survey;
                              const isVis = isManualSurveyVisible(s);
                              const isBase = baselineSurvey?.id === s.id;
                              const isSel = activeProfile.survey.id === s.id;
                              const breached = evaluateInclinometerAlert(
                                prof.maxResultantDeltaMm,
                                manualAlerts
                              );
                              return (
                                <tr
                                  key={s.id}
                                  className={`border-b border-slate-100 ${
                                    isSel ? 'bg-sky-50/70' : isVis ? 'hover:bg-slate-50' : 'bg-slate-50/70 text-slate-400'
                                  }`}
                                >
                                  <td className="px-2.5 py-1.5 text-center">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleSurveyVisibility(s.id)}
                                      aria-label={isVis ? `Hide ${s.label}` : `Show ${s.label}`}
                                      aria-pressed={isVis}
                                      className={`inline-flex h-7 w-7 items-center justify-center rounded-md border ${
                                        isVis
                                          ? 'border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-100'
                                          : 'border-slate-200 bg-white text-slate-400 hover:text-slate-700'
                                      }`}
                                    >
                                      {isVis ? (
                                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                      ) : (
                                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                      )}
                                    </button>
                                  </td>
                                  <td className="px-2.5 py-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedSurveyId(s.id)}
                                      className="inline-flex items-center gap-1.5 text-left font-semibold hover:text-sky-700"
                                    >
                                      <span
                                        className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                                        style={{
                                          backgroundColor: isVis
                                            ? colorBySurveyId[s.id] ?? '#0284c7'
                                            : '#cbd5e1',
                                        }}
                                      />
                                      <span className={!isVis ? 'line-through' : ''}>
                                        {s.label}
                                      </span>
                                      {isBase && (
                                        <span className="font-mono text-[10px] font-bold text-emerald-700 no-underline">
                                          [BASE]
                                        </span>
                                      )}
                                    </button>
                                  </td>
                                  <td className="px-2 py-1.5 font-mono whitespace-nowrap">
                                    {formatDateTimeShort(s.timestamp)}
                                  </td>
                                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                                    {prof.maxAbsCumDeltaAMm.toFixed(2)} mm
                                  </td>
                                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                                    {prof.maxAbsCumDeltaBMm.toFixed(2)} mm
                                  </td>
                                  <td className="px-2 py-1.5 text-right font-mono font-bold tabular-nums">
                                    {prof.maxResultantDeltaMm.toFixed(2)} mm
                                    {prof.maxResultantDepthM !== null && (
                                      <span className="ml-1 font-normal text-slate-500">
                                        @{prof.maxResultantDepthM.toFixed(1)}
                                        {project.unit}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-2 py-1.5 text-center font-mono">
                                    {prof.flaggedChecksumCount > 0 ? (
                                      <span className="font-bold text-amber-700">
                                        {prof.flaggedChecksumCount}
                                      </span>
                                    ) : (
                                      <span className="text-emerald-700">0</span>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-center font-semibold">
                                    {breached ? (
                                      <span style={{ color: breached.color }}>
                                        {breached.label}
                                      </span>
                                    ) : isBase ? (
                                      <span className="text-slate-500">Base</span>
                                    ) : (
                                      <span className="text-emerald-700">OK</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {/* Processed Depth-by-Depth Table */}
                  <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">
                        Processed Survey Data — {activeProfile.survey.label} ({activeProfile.rows.length} Depths)
                      </h3>
                      <span className="text-xs text-slate-500 font-mono">
                        {formatDateTimeShort(activeProfile.survey.timestamp)}
                      </span>
                    </div>

                    <div className="overflow-x-auto" data-no-swipe="true">
                      <table className="w-full text-xs font-mono tabular-nums border-collapse">
                        <thead>
                          <tr className="bg-slate-900 text-white text-left">
                            <th className="px-2.5 py-2">Depth ({project.unit})</th>
                            <th className="px-2 py-2 text-right">A0</th>
                            <th className="px-2 py-2 text-right">A180</th>
                            <th className="px-2 py-2 text-right">Chk A</th>
                            <th className="px-2 py-2 text-right">Cum ΔA (mm)</th>
                            <th className="px-2 py-2 text-right">B0</th>
                            <th className="px-2 py-2 text-right">B180</th>
                            <th className="px-2 py-2 text-right">Chk B</th>
                            <th className="px-2 py-2 text-right">Cum ΔB (mm)</th>
                            <th className="px-2.5 py-2 text-right">Resultant (mm)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeProfile.rows.map((r) => {
                            const rowAlert =
                              r.resultantDeltaMm !== null
                                ? evaluateInclinometerAlert(
                                    r.resultantDeltaMm,
                                    manualAlerts
                                  )
                                : null;
                            return (
                              <tr
                                key={r.depthM}
                                className={`border-b border-slate-100 ${
                                  r.checksumFlagA || r.checksumFlagB
                                    ? 'bg-amber-50'
                                    : rowAlert
                                    ? 'bg-rose-50/50'
                                    : 'hover:bg-slate-50'
                                }`}
                              >
                                <td className="px-2.5 py-1.5 font-semibold text-slate-900">
                                  {r.depthM.toFixed(2)}
                                </td>
                                <td className="px-2 py-1.5 text-right text-slate-600">{r.a0}</td>
                                <td className="px-2 py-1.5 text-right text-slate-600">{r.a180}</td>
                                <td
                                  className={`px-2 py-1.5 text-right ${
                                    r.checksumFlagA
                                      ? 'font-bold text-amber-800'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {r.checksumA}
                                </td>
                                <td className="px-2 py-1.5 text-right font-semibold text-sky-900">
                                  {r.deltaCumAMm !== null
                                    ? r.deltaCumAMm.toFixed(2)
                                    : r.cumAMm.toFixed(2)}
                                </td>
                                <td className="px-2 py-1.5 text-right text-slate-600">{r.b0}</td>
                                <td className="px-2 py-1.5 text-right text-slate-600">{r.b180}</td>
                                <td
                                  className={`px-2 py-1.5 text-right ${
                                    r.checksumFlagB
                                      ? 'font-bold text-amber-800'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {r.checksumB}
                                </td>
                                <td className="px-2 py-1.5 text-right font-semibold text-teal-900">
                                  {r.deltaCumBMm !== null
                                    ? r.deltaCumBMm.toFixed(2)
                                    : r.cumBMm.toFixed(2)}
                                </td>
                                <td
                                  className="px-2.5 py-1.5 text-right font-bold text-slate-900"
                                  style={rowAlert ? { color: rowAlert.color } : undefined}
                                >
                                  {r.resultantDeltaMm !== null
                                    ? `${r.resultantDeltaMm.toFixed(2)}${r.resultantBearingDeg !== null ? ` (${r.resultantBearingDeg.toFixed(0)}°)` : ''}`
                                    : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* SUB-VIEW 3: IPI AUTOMATION (IN-PLACE INCLINOMETERS)            */}
          {/* ============================================================== */}
          {activeSubView === 'ipi_automation' && (
            <div className="space-y-4">
              {/* System & Telemetry Config */}
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      In-Place Inclinometer (IPI) Automation String
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600">
                      Configure linked MEMS or Vibrating Wire biaxial tilt sensors suspended in the grooved casing, including Node Serial Number, Channel Number, Gateway ID, and automated epochs.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeBh.ipiConfig.enabled}
                      onChange={(e) =>
                        updateIpiConfig({
                          ...activeBh.ipiConfig,
                          enabled: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-sky-600"
                    />
                    <span>IPI Automation Active</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      IPI System / Manufacturer
                    </label>
                    <input
                      type="text"
                      value={activeBh.ipiConfig.manufacturer || ''}
                      onChange={(e) =>
                        updateIpiConfig({
                          ...activeBh.ipiConfig,
                          manufacturer: e.target.value,
                        })
                      }
                      placeholder="e.g. RST Digital MEMS IPI"
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Bus / Telemetry Protocol
                    </label>
                    <select
                      value={activeBh.ipiConfig.busProtocol || 'RS-485 Modbus'}
                      onChange={(e) =>
                        updateIpiConfig({
                          ...activeBh.ipiConfig,
                          busProtocol: e.target.value as InclinometerIpiConfig['busProtocol'],
                        })
                      }
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                    >
                      <option value="RS-485 Modbus">RS-485 Modbus Bus</option>
                      <option value="SDI-12">SDI-12 Digital String</option>
                      <option value="Wireless Node">Wireless Telemetry Nodes</option>
                      <option value="VW Multiplexer">VW Multiplexer</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Gateway Serial Number
                    </label>
                    <input
                      type="text"
                      value={activeBh.ipiConfig.gatewaySerialNumber}
                      onChange={(e) =>
                        updateIpiConfig({
                          ...activeBh.ipiConfig,
                          gatewaySerialNumber: e.target.value,
                        })
                      }
                      placeholder="e.g. GW-SITE-0094"
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Reference Fixity
                    </label>
                    <select
                      value={activeBh.ipiConfig.referenceFixity}
                      onChange={(e) =>
                        updateIpiConfig({
                          ...activeBh.ipiConfig,
                          referenceFixity: e.target.value as 'bottom' | 'top',
                        })
                      }
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                    >
                      <option value="bottom">Bottom-Up (Base Socket Fixed)</option>
                      <option value="top">Top-Down (Collar Fixed)</option>
                    </select>
                  </div>
                </div>

                {/* Headworks / String Node Installation Details */}
                <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-3.5 sm:p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Node, Logger &amp; Telemetry Installation
                      </h3>
                      <p className="text-xs text-slate-600">
                        Record the wireless node or datalogger connected to this IPI string, including serial number, channel number, enclosure location, power supply, and signal check.
                      </p>
                    </div>
                    {activeBh.ipiConfig.sensors.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const serial = activeBh.ipiConfig.nodeSerialNumber?.trim() || '';
                          const ch = activeBh.ipiConfig.nodeChannelNumber?.trim() || '';
                          if (!serial && !ch) {
                            onNotify('Enter a Node Serial Number or Channel Number first.');
                            return;
                          }
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            sensors: activeBh.ipiConfig.sensors.map((s) => ({
                              ...s,
                              nodeSerialNumber: serial || s.nodeSerialNumber,
                              nodeChannelNumber: ch || s.nodeChannelNumber,
                            })),
                          });
                          onNotify(
                            `Applied Node ${serial || '—'}${ch ? ` (${ch})` : ''} to ${activeBh.ipiConfig.sensors.length} IPI sensor(s).`
                          );
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 text-xs font-semibold text-teal-900 hover:bg-teal-50"
                      >
                        <span>Apply Node &amp; Ch to All Sensors</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Node Serial Number
                      </label>
                      <input
                        type="text"
                        value={activeBh.ipiConfig.nodeSerialNumber || ''}
                        onChange={(e) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            nodeSerialNumber: e.target.value,
                          })
                        }
                        placeholder="e.g. WV-NODE-301"
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Channel Number
                      </label>
                      <input
                        type="text"
                        value={activeBh.ipiConfig.nodeChannelNumber || ''}
                        onChange={(e) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            nodeChannelNumber: e.target.value,
                          })
                        }
                        placeholder="e.g. CH1 / Port A"
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Node Model / Type
                      </label>
                      <input
                        type="text"
                        value={activeBh.ipiConfig.nodeModel || ''}
                        onChange={(e) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            nodeModel: e.target.value,
                          })
                        }
                        placeholder="e.g. Loadsensing LS-G6-DIG"
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Logger Serial Number
                      </label>
                      <input
                        type="text"
                        value={activeBh.ipiConfig.loggerSerialNumber || ''}
                        onChange={(e) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            loggerSerialNumber: e.target.value,
                          })
                        }
                        placeholder="e.g. RST-DT2485-771"
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Node Location / Enclosure
                      </label>
                      <input
                        type="text"
                        value={activeBh.ipiConfig.nodeLocation || ''}
                        onChange={(e) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            nodeLocation: e.target.value,
                          })
                        }
                        placeholder="e.g. Flush Roadbox / Wall Cabinet"
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Power / Battery Supply
                      </label>
                      <input
                        type="text"
                        value={activeBh.ipiConfig.nodePowerType || ''}
                        onChange={(e) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            nodePowerType: e.target.value,
                          })
                        }
                        placeholder="e.g. 2x 3.6V D-Cell / Solar 12V"
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Sampling Interval (min)
                      </label>
                      <DecimalInput
                        value={activeBh.ipiConfig.samplingIntervalMin ?? 15}
                        min={1}
                        emptyFallback={15}
                        onCommit={(val) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            samplingIntervalMin: val ?? 15,
                          })
                        }
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Antenna / Signal (dBm)
                      </label>
                      <input
                        type="text"
                        value={activeBh.ipiConfig.nodeAntennaSignal || ''}
                        onChange={(e) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            nodeAntennaSignal: e.target.value,
                          })
                        }
                        placeholder="e.g. -74 dBm (Whip)"
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Suspension Depth ({project.unit})
                      </label>
                      <DecimalInput
                        value={activeBh.ipiConfig.suspensionDepthM ?? null}
                        min={0}
                        onCommit={(val) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            suspensionDepthM: val,
                          })
                        }
                        placeholder="1.0"
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Node Installed Date
                      </label>
                      <input
                        type="datetime-local"
                        value={activeBh.ipiConfig.nodeInstalledDate || ''}
                        onChange={(e) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            nodeInstalledDate: e.target.value,
                          })
                        }
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Node Installation &amp; Wiring Notes
                      </label>
                      <input
                        type="text"
                        value={activeBh.ipiConfig.nodeNotes || ''}
                        onChange={(e) =>
                          updateIpiConfig({
                            ...activeBh.ipiConfig,
                            nodeNotes: e.target.value,
                          })
                        }
                        placeholder="Glands, desiccant, cable routing, comms test result..."
                        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* Sensor String Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900">
                    IPI Sensor String ({activeBh.ipiConfig.sensors.length} Sensors)
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleAutoBuildIpiChain}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                    >
                      <span>Auto-Generate 2m String</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const n = activeBh.ipiConfig.sensors.length + 1;
                        const lastD =
                          activeBh.ipiConfig.sensors[
                            activeBh.ipiConfig.sensors.length - 1
                          ]?.depthM ?? 0;
                        const nextSensor: IpiSensorNode = {
                          id: crypto.randomUUID(),
                          label: `IPI-${String(n).padStart(2, '0')}`,
                          sensorSerialNumber: '',
                          depthM: roundPrecision(lastD + 2, 2),
                          gaugeLengthM: 2.0,
                          busAddress: String(n).padStart(2, '0'),
                          nodeSerialNumber: activeBh.ipiConfig.nodeSerialNumber || '',
                          nodeChannelNumber:
                            activeBh.ipiConfig.nodeChannelNumber ||
                            `CH${((n - 1) % 4) + 1}`,
                          zeroTiltAMmPerM: 0,
                          zeroTiltBMmPerM: 0,
                          zeroTempC: 12.0,
                        };
                        updateIpiConfig({
                          ...activeBh.ipiConfig,
                          enabled: true,
                          sensors: [...activeBh.ipiConfig.sensors, nextSensor],
                        });
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add IPI Sensor</span>
                    </button>
                  </div>
                </div>

                {/* Sensors Table */}
                {activeBh.ipiConfig.sensors.length > 0 && (
                  <div className="overflow-x-auto" data-no-swipe="true">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-100 text-slate-700 text-left">
                          <th className="px-2 py-2">Label</th>
                          <th className="px-2 py-2">Sensor S/N</th>
                          <th className="px-2 py-2">Depth ({project.unit})</th>
                          <th className="px-2 py-2">Gauge L ({project.unit})</th>
                          <th className="px-2 py-2">Node Serial No.</th>
                          <th className="px-2 py-2">Channel No.</th>
                          <th className="px-2 py-2">Zero A (mm/m)</th>
                          <th className="px-2 py-2">Zero B (mm/m)</th>
                          <th className="px-2 py-2"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeBh.ipiConfig.sensors.map((s, idx) => {
                          const patchSensor = (patch: Partial<IpiSensorNode>) => {
                            const next = [...activeBh.ipiConfig.sensors];
                            next[idx] = { ...s, ...patch };
                            updateIpiConfig({
                              ...activeBh.ipiConfig,
                              sensors: next,
                            });
                          };
                          return (
                            <tr key={s.id} className="border-b border-slate-100">
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  value={s.label}
                                  onChange={(e) => patchSensor({ label: e.target.value })}
                                  className="min-h-[36px] w-24 rounded border border-slate-300 px-2 text-xs font-semibold"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  value={s.sensorSerialNumber}
                                  onChange={(e) =>
                                    patchSensor({ sensorSerialNumber: e.target.value })
                                  }
                                  placeholder="IPI-101"
                                  className="min-h-[36px] w-28 rounded border border-slate-300 px-2 text-xs font-mono"
                                />
                              </td>
                              <td className="p-1.5">
                                <DecimalInput
                                  value={s.depthM}
                                  min={0}
                                  emptyFallback={0}
                                  onCommit={(val) => patchSensor({ depthM: val ?? 0 })}
                                  className="min-h-[36px] w-16 rounded border border-slate-300 px-2 text-xs font-mono"
                                />
                              </td>
                              <td className="p-1.5">
                                <DecimalInput
                                  value={s.gaugeLengthM}
                                  min={0.5}
                                  emptyFallback={2}
                                  onCommit={(val) =>
                                    patchSensor({ gaugeLengthM: val ?? 2 })
                                  }
                                  className="min-h-[36px] w-16 rounded border border-slate-300 px-2 text-xs font-mono"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  value={s.nodeSerialNumber}
                                  onChange={(e) =>
                                    patchSensor({ nodeSerialNumber: e.target.value })
                                  }
                                  placeholder="WV-NODE-301"
                                  className="min-h-[36px] w-28 rounded border border-slate-300 px-2 text-xs font-mono"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  value={s.nodeChannelNumber}
                                  onChange={(e) =>
                                    patchSensor({ nodeChannelNumber: e.target.value })
                                  }
                                  placeholder="CH1"
                                  className="min-h-[36px] w-16 rounded border border-slate-300 px-2 text-xs font-mono"
                                />
                              </td>
                              <td className="p-1.5">
                                <DecimalInput
                                  value={s.zeroTiltAMmPerM}
                                  emptyFallback={0}
                                  onCommit={(val) =>
                                    patchSensor({ zeroTiltAMmPerM: val ?? 0 })
                                  }
                                  className="min-h-[36px] w-20 rounded border border-slate-300 px-2 text-xs font-mono"
                                />
                              </td>
                              <td className="p-1.5">
                                <DecimalInput
                                  value={s.zeroTiltBMmPerM}
                                  emptyFallback={0}
                                  onCommit={(val) =>
                                    patchSensor({ zeroTiltBMmPerM: val ?? 0 })
                                  }
                                  className="min-h-[36px] w-20 rounded border border-slate-300 px-2 text-xs font-mono"
                                />
                              </td>
                              <td className="p-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateIpiConfig({
                                      ...activeBh.ipiConfig,
                                      sensors: activeBh.ipiConfig.sensors.filter(
                                        (x) => x.id !== s.id
                                      ),
                                    })
                                  }
                                  className="p-1 text-slate-400 hover:text-rose-600"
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
                )}
              </section>

              {/* IPI Automated Reading Epochs & Cumulative Result */}
              {activeBh.ipiConfig.sensors.length > 0 && (
                <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        IPI Automated Readings &amp; Cumulative Profile
                      </h3>
                      <p className="text-xs text-slate-500">
                        Δ Displacement (mm) = Gauge Length (m) × (Tilt − Zero Tilt) mm/m, integrated from fixed base upward.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddIpiEpoch}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Log IPI Reading Epoch</span>
                    </button>
                  </div>

                  {activeBh.ipiConfig.epochs.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {activeBh.ipiConfig.epochs.map((ep) => {
                        const isSel = activeIpiEpoch?.id === ep.id;
                        const isBase = activeBh.ipiConfig.baselineEpochId === ep.id;
                        return (
                          <div
                            key={ep.id}
                            className={`inline-flex items-center rounded-lg border text-xs ${
                              isSel
                                ? 'border-teal-600 bg-teal-50 text-teal-950 font-semibold'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedIpiEpochId(ep.id)}
                              className="min-h-[36px] px-3 py-1"
                            >
                              {ep.label || formatDateTimeShort(ep.timestamp)}
                              {isBase && (
                                <span className="ml-1.5 font-mono text-emerald-700 font-bold">
                                  [BASE]
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateIpiConfig({
                                  ...activeBh.ipiConfig,
                                  epochs: activeBh.ipiConfig.epochs.filter(
                                    (x) => x.id !== ep.id
                                  ),
                                })
                              }
                              className="px-2 py-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {activeIpiEpoch && ipiComputed && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                          <div className="text-xs text-slate-500">Max IPI Resultant</div>
                          <div className="text-xl font-bold font-mono text-slate-900 mt-0.5">
                            {ipiComputed.maxResultantMm.toFixed(2)} mm
                          </div>
                          <div className="text-xs text-slate-500 font-mono">
                            {ipiComputed.maxDepthM !== null
                              ? `at ${ipiComputed.maxDepthM.toFixed(1)} ${project.unit} bgl`
                              : '—'}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                          <div className="text-xs text-slate-500">Warning / Action Alerts</div>
                          <div className="text-xl font-bold font-mono text-slate-900 mt-0.5">
                            {ipiComputed.warningCount} / {ipiComputed.alertCount}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                          <div className="text-xs text-slate-500">Epoch Timestamp</div>
                          <input
                            type="datetime-local"
                            value={activeIpiEpoch.timestamp}
                            onChange={(e) =>
                              updateIpiConfig({
                                ...activeBh.ipiConfig,
                                epochs: activeBh.ipiConfig.epochs.map((ep) =>
                                  ep.id === activeIpiEpoch.id
                                    ? { ...ep, timestamp: e.target.value }
                                    : ep
                                ),
                              })
                            }
                            className="mt-1 min-h-[34px] w-full rounded border border-slate-300 bg-white px-2 text-xs font-mono"
                          />
                        </div>
                      </div>

                      <div className="overflow-x-auto" data-no-swipe="true">
                        <table className="w-full text-xs font-mono tabular-nums border-collapse">
                          <thead>
                            <tr className="bg-slate-900 text-white text-left">
                              <th className="px-2.5 py-2">Sensor</th>
                              <th className="px-2 py-2">Depth</th>
                              <th className="px-2 py-2">Node / Ch</th>
                              <th className="px-2 py-2">Tilt A (mm/m)</th>
                              <th className="px-2 py-2">Tilt B (mm/m)</th>
                              <th className="px-2 py-2 text-right">Cum ΔA (mm)</th>
                              <th className="px-2 py-2 text-right">Cum ΔB (mm)</th>
                              <th className="px-2.5 py-2 text-right">Resultant (mm)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {ipiComputed.points.map((pt) => (
                              <tr
                                key={pt.sensor.id}
                                className={`border-b border-slate-100 ${
                                  pt.status === 'action'
                                    ? 'bg-rose-50'
                                    : pt.status === 'warning'
                                    ? 'bg-amber-50'
                                    : ''
                                }`}
                              >
                                <td className="px-2.5 py-1.5 font-semibold text-slate-900">
                                  {pt.sensor.label}
                                </td>
                                <td className="px-2 py-1.5">
                                  {pt.sensor.depthM.toFixed(1)} {project.unit}
                                </td>
                                <td className="px-2 py-1.5 text-slate-600">
                                  {pt.sensor.nodeSerialNumber || '—'} /{' '}
                                  {pt.sensor.nodeChannelNumber || '—'}
                                </td>
                                <td className="p-1">
                                  <DecimalInput
                                    value={pt.tiltAMmPerM}
                                    onCommit={(val) =>
                                      updateIpiConfig({
                                        ...activeBh.ipiConfig,
                                        epochs: activeBh.ipiConfig.epochs.map((ep) =>
                                          ep.id === activeIpiEpoch.id
                                            ? {
                                                ...ep,
                                                readingsBySensorId: {
                                                  ...ep.readingsBySensorId,
                                                  [pt.sensor.id]: {
                                                    tiltAMmPerM: val,
                                                    tiltBMmPerM: pt.tiltBMmPerM,
                                                    tempC: pt.tempC,
                                                  },
                                                },
                                              }
                                            : ep
                                        ),
                                      })
                                    }
                                    className="min-h-[34px] w-20 rounded border border-slate-300 bg-white px-2 text-xs font-mono"
                                  />
                                </td>
                                <td className="p-1">
                                  <DecimalInput
                                    value={pt.tiltBMmPerM}
                                    onCommit={(val) =>
                                      updateIpiConfig({
                                        ...activeBh.ipiConfig,
                                        epochs: activeBh.ipiConfig.epochs.map((ep) =>
                                          ep.id === activeIpiEpoch.id
                                            ? {
                                                ...ep,
                                                readingsBySensorId: {
                                                  ...ep.readingsBySensorId,
                                                  [pt.sensor.id]: {
                                                    tiltAMmPerM: pt.tiltAMmPerM,
                                                    tiltBMmPerM: val,
                                                    tempC: pt.tempC,
                                                  },
                                                },
                                              }
                                            : ep
                                        ),
                                      })
                                    }
                                    className="min-h-[34px] w-20 rounded border border-slate-300 bg-white px-2 text-xs font-mono"
                                  />
                                </td>
                                <td className="px-2 py-1.5 text-right font-semibold text-sky-900">
                                  {pt.cumDeltaAMm.toFixed(2)}
                                </td>
                                <td className="px-2 py-1.5 text-right font-semibold text-teal-900">
                                  {pt.cumDeltaBMm.toFixed(2)}
                                </td>
                                <td className="px-2.5 py-1.5 text-right font-bold text-slate-900">
                                  {pt.resultantMm.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}
        </>
      )}

      {cameraOpen && activeBh && (
        <CameraCaptureModal
          isOpen={cameraOpen}
          onClose={() => setCameraOpen(false)}
          title="Take Inclinometer Photo"
          onCaptured={(res) => {
            const photo: CompressedPhoto = {
              id: crypto.randomUUID(),
              dataUrl: res.dataUrl,
              sizeKb: res.sizeKb,
              caption: res.caption || 'Inclinometer installation photo',
              takenAt: new Date().toISOString(),
            };
            updateInstallation({
              ...activeBh.installation,
              photos: [...activeBh.installation.photos, photo],
            });
            setCameraOpen(false);
            onNotify('Captured inclinometer site photo');
          }}
        />
      )}

      {is3dStrataOpen && activeBh && (
        <StrataBlock3DModal
          open={is3dStrataOpen}
          onClose={() => setIs3dStrataOpen(false)}
          title={activeBh.name}
          projectName={project.name}
          boreholeType="inclinometer"
          unit={project.unit}
          boreholeDepth={activeBh.installation.boreholeDepth}
          casingBottomDepth={activeBh.installation.casingBottomDepth}
          tocStickup={activeBh.installation.tocAboveGl}
          groundLevelMaod={activeBh.installation.groundLevelMaod}
          sectionLength={activeBh.installation.sectionLength}
          casingOuterDiameterMm={activeBh.installation.casingOuterDiameterMm}
          boreholeDiameterMm={activeBh.installation.groutMix?.boreholeDiameterMm ?? null}
          socketDepth={activeBh.installation.socketDepthM ?? null}
          grooveAzimuthADeg={activeBh.installation.grooveAzimuthADeg}
          strata={activeBh.installation.strata}
          markers={
            activeBh.ipiConfig.enabled
              ? activeBh.ipiConfig.sensors.reduce<StrataBlockMarker[]>((acc, s) => {
                  if (typeof s.depthM === 'number' && Number.isFinite(s.depthM)) {
                    acc.push({
                      id: s.id,
                      label: s.label,
                      depth: s.depthM,
                      kind: 'ipi_sensor',
                    });
                  }
                  return acc;
                }, [])
              : undefined
          }
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

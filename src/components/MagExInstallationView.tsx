import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Beaker,
  Camera,
  Check,
  ClipboardList,
  Download,
  FileDown,
  FileText,
  Image as ImageIcon,
  Layers,
  MapPin,
  Mic,
  MicOff,
  Plus,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Borehole,
  CompressedPhoto,
  CoordinateMode,
  InstallationMagnet,
  InstallationSubView,
  MagExInstallationData,
  MagExPlanningMode,
  Project,
  StrataLayer,
} from '../types/extensometer';
import {
  computeGroutSummary,
  createDefaultGroutMixConfig,
  fitStrataSvgLabels,
  formatDateTimeShort,
  formatMagnetCode,
  loadSchematicTextScale,
  MAX_SCHEMATIC_TEXT_SCALE,
  MIN_SCHEMATIC_TEXT_SCALE,
  roundPrecision,
  saveSchematicTextScale,
  syncInstallationMeasurements,
  toLocalDateTimeInputValue,
  validateInstallationDateAgainstReadings,
} from '../utils/calculations';
import { compressImageFile } from '../utils/photoCompression';
import {
  exportInstallationReportPdf,
  exportSchematicAsPdf,
  exportSvgAsPng,
  InstallationReportElevationRow,
} from '../utils/schematicExport';
import { parseInstallationVoiceCommand } from '../utils/voiceParser';
import {
  StrataBlock3DModal,
  StrataBlockMarker,
} from './StrataBlock3DModal';
import {
  MAX_SCHEMATIC_ZOOM,
  MIN_SCHEMATIC_ZOOM,
  usePinchZoom,
} from '../hooks/usePinchZoom';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { CameraCaptureModal } from './CameraCaptureModal';
import { MagExGroutDiaryPanel } from './MagExGroutDiaryPanel';
import {
  createVoiceSession,
  openAndroidAppSettings,
  VoiceSessionController,
} from '../utils/nativeSpeech';

interface MagExInstallationViewProps {
  project: Project;
  borehole: Borehole;
  activeSubTab: InstallationSubView;
  onSelectSubTab: (tab: InstallationSubView) => void;
  onSaveInstallation: (
    boreholeId: string,
    data: MagExInstallationData,
    updatedBoreholeName?: string
  ) => void;
  onNotify: (message: string) => void;
}

const STRATA_COLORS = [
  { label: 'Topsoil / Made Ground', color: '#D6C7B2' },
  { label: 'Clay / Cohesive', color: '#B5A68E' },
  { label: 'Sand / Gravel', color: '#E8D6A4' },
  { label: 'Silt / Alluvium', color: '#C5CED4' },
  { label: 'Bedrock / Mudstone', color: '#94A3B8' },
];

function inferLegacyCoordinates(raw?: string): {
  coordinateMode: CoordinateMode;
  easting: string;
  northing: string;
  latitude: string;
  longitude: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return {
      coordinateMode: 'en',
      easting: '',
      northing: '',
      latitude: '',
      longitude: '',
    };
  }
  const parts = trimmed
    .split(/[,;/]+|\s{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const firstClean = (parts[0] || '').replace(/^[EeNnLlAaTtOoGg:\s]+/, '').replace(/[EeNn]$/i, '');
  const secondClean = (parts[1] || '').replace(/^[EeNnLlAaTtOoGg:\s]+/, '').replace(/[EeNn]$/i, '');
  const n1 = Number(firstClean);
  const n2 = Number(secondClean);
  const hasEnMarkers = /\b[EN]\b|[0-9][EN]\b|east|north/i.test(trimmed);
  const looksLatLon =
    !hasEnMarkers &&
    parts.length >= 2 &&
    Number.isFinite(n1) &&
    Number.isFinite(n2) &&
    Math.abs(n1) <= 90 &&
    Math.abs(n2) <= 180 &&
    (trimmed.includes('.') || trimmed.includes('°') || /lat|lon/i.test(trimmed));

  if (looksLatLon) {
    return {
      coordinateMode: 'latlon',
      easting: '',
      northing: '',
      latitude: firstClean || parts[0] || '',
      longitude: secondClean || parts[1] || '',
    };
  }
  return {
    coordinateMode: 'en',
    easting: firstClean || parts[0] || trimmed,
    northing: secondClean || parts[1] || '',
    latitude: '',
    longitude: '',
  };
}

function createDefaultInstallation(borehole: Borehole): MagExInstallationData {
  if (borehole.installation) {
    const rawMode = borehole.installation.planningMode as string;
    const normalizedMode: MagExPlanningMode =
      rawMode === 'spacings'
        ? 'between_points'
        : rawMode === 'from_base' || rawMode === 'between_points' || rawMode === 'depths'
        ? (rawMode as MagExPlanningMode)
        : 'depths';
    const hasSplitValues = Boolean(
      borehole.installation.easting ||
        borehole.installation.northing ||
        borehole.installation.latitude ||
        borehole.installation.longitude
    );
    const inferred = hasSplitValues
      ? null
      : inferLegacyCoordinates(borehole.installation.coordinates);
    return syncInstallationMeasurements({
      ...borehole.installation,
      installationDate: borehole.installation.installationDate ?? '',
      planningMode: normalizedMode,
      coordinateMode:
        borehole.installation.coordinateMode || inferred?.coordinateMode || 'en',
      easting: borehole.installation.easting ?? inferred?.easting ?? '',
      northing: borehole.installation.northing ?? inferred?.northing ?? '',
      latitude: borehole.installation.latitude ?? inferred?.latitude ?? '',
      longitude: borehole.installation.longitude ?? inferred?.longitude ?? '',
      groutMix: borehole.installation.groutMix ?? createDefaultGroutMixConfig(),
      siteDiary: borehole.installation.siteDiary ?? [],
    });
  }
  return {
    installationDate: toLocalDateTimeInputValue(),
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
    groutMix: createDefaultGroutMixConfig(),
    siteDiary: [],
    notes: '',
  };
}

export function MagExInstallationView({
  project,
  borehole,
  activeSubTab,
  onSelectSubTab,
  onSaveInstallation,
  onNotify,
}: MagExInstallationViewProps) {
  const unit = project.unit;
  const elevLabel = unit === 'm' ? 'mAOD' : 'ftAOD';
  const bglLabel = unit === 'm' ? 'mBGL' : 'ftBGL';

  const [bhNameDraft, setBhNameDraft] = useState(borehole.name);
  const [data, setData] = useState<MagExInstallationData>(() =>
    createDefaultInstallation(borehole)
  );
  const [lightboxPhoto, setLightboxPhoto] = useState<CompressedPhoto | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [is3dStrataOpen, setIs3dStrataOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [showAllElevationCols, setShowAllElevationCols] = useState(false);
  const [installationDateError, setInstallationDateError] = useState<string | null>(
    null
  );

  // Voice dictation state
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceCanOpenSettings, setVoiceCanOpenSettings] = useState(false);
  const [lastVoiceMsg, setLastVoiceMsg] = useState<string | null>(null);
  const [commandInput, setCommandInput] = useState('');
  const voiceSessionRef = useRef<VoiceSessionController | null>(null);
  const isListeningRef = useRef(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const { zoom, setZoom, resetZoom, viewportRef } = usePinchZoom(true);
  const [textScale, setTextScale] = useState<number>(() => loadSchematicTextScale());

  const updateTextScale = (next: number) => {
    const clamped = roundPrecision(
      Math.min(MAX_SCHEMATIC_TEXT_SCALE, Math.max(MIN_SCHEMATIC_TEXT_SCALE, next)),
      2
    );
    setTextScale(clamped);
    saveSchematicTextScale(clamped);
  };

  useEffect(() => {
    const initial = createDefaultInstallation(borehole);
    setBhNameDraft(borehole.name);
    setData(initial);
    const check = validateInstallationDateAgainstReadings(
      initial.installationDate,
      borehole.readings
    );
    setInstallationDateError(check.valid ? null : check.error ?? null);
  }, [borehole.id]);

  useEffect(() => {
    return () => {
      isListeningRef.current = false;
      void voiceSessionRef.current?.stop();
    };
  }, []);

  const persist = (nextData: MagExInstallationData, nameOverride?: string): boolean => {
    const syncedData = syncInstallationMeasurements(nextData);
    const check = validateInstallationDateAgainstReadings(
      syncedData.installationDate,
      borehole.readings
    );
    if (!check.valid) {
      setData(syncedData);
      setInstallationDateError(
        check.error ?? 'Installation date cannot be on or after existing readings.'
      );
      return false;
    }

    setInstallationDateError(null);
    const stamped: MagExInstallationData = {
      ...syncedData,
      updatedAt: new Date().toISOString(),
    };
    setData(stamped);
    const trimmedName = (nameOverride ?? bhNameDraft).trim();
    onSaveInstallation(
      borehole.id,
      stamped,
      trimmedName && trimmedName !== borehole.name ? trimmedName : undefined
    );
    return true;
  };

  const baselineCheck = validateInstallationDateAgainstReadings(
    data.installationDate,
    borehole.readings
  );

  // Compute resolved BGL depths for Datum & Magnets depending on planningMode
  const gl = data.groundLevelMaod ?? 0;
  const tocStickup = data.tocAboveGl ?? 0;
  const tocMaod = roundPrecision(gl + tocStickup, 3);
  const casingBottomBgl = data.casingBottomDepth ?? data.boreholeDepth ?? 20;
  const secLen = data.sectionLength > 0 ? data.sectionLength : 3.0;

  interface ResolvedMarker {
    id: string;
    label: string;
    kind: 'datum' | 'magnet';
    depthBgl: number | null;
    maod: number | null;
    fromToc: number | null;
    spacingFromCasingBottom: number | null;
    stepFromPrev: number | null;
    prevPointLabel: string | null;
    prevDepthBgl: number | null;
    pipeSectionIndex: number | null;
  }

  const resolvedMarkers: ResolvedMarker[] = (() => {
    const list: ResolvedMarker[] = [];
    const totalCasingLen = casingBottomBgl + tocStickup;

    const buildMarker = (
      id: string,
      label: string,
      kind: 'datum' | 'magnet',
      depthBgl: number | null,
      prevDepthBgl: number | null,
      prevPointLabel: string | null
    ): ResolvedMarker => {
      if (depthBgl === null) {
        return {
          id,
          label,
          kind,
          depthBgl: null,
          maod: null,
          fromToc: null,
          spacingFromCasingBottom: null,
          stepFromPrev: null,
          prevPointLabel,
          prevDepthBgl,
          pipeSectionIndex: null,
        };
      }
      const fromToc = roundPrecision(depthBgl + tocStickup, 3);
      const fromBottom = roundPrecision(casingBottomBgl - depthBgl, 3);
      const stepFromPrev =
        prevDepthBgl !== null ? roundPrecision(prevDepthBgl - depthBgl, 3) : null;
      const distFromBottomForSection = Math.max(0, totalCasingLen - fromToc);
      return {
        id,
        label,
        kind,
        depthBgl,
        maod:
          data.groundLevelMaod !== null
            ? roundPrecision(gl - depthBgl, 3)
            : null,
        fromToc,
        spacingFromCasingBottom: fromBottom,
        stepFromPrev,
        prevPointLabel,
        prevDepthBgl,
        pipeSectionIndex: Math.floor(distFromBottomForSection / secLen) + 1,
      };
    };

    if (data.planningMode === 'depths') {
      let prevDepth: number | null = casingBottomBgl;
      let prevName = 'Base';
      if (data.datumDepthBgl !== null) {
        list.push(
          buildMarker('datum', 'Datum', 'datum', data.datumDepthBgl, prevDepth, prevName)
        );
        prevDepth = data.datumDepthBgl;
        prevName = 'Datum';
      }
      data.magnets.forEach((m) => {
        list.push(buildMarker(m.id, m.label, 'magnet', m.depthBgl, prevDepth, prevName));
        if (m.depthBgl !== null) {
          prevDepth = m.depthBgl;
          prevName = m.label;
        }
      });
    } else if (data.planningMode === 'from_base') {
      // Every entry is measured upward directly from Bottom of Casing
      const datumDistUp =
        data.datumSpacingFromBase ??
        (data.datumDepthBgl !== null
          ? roundPrecision(casingBottomBgl - data.datumDepthBgl, 3)
          : null);
      let prevDepth: number | null = casingBottomBgl;
      let prevName = 'Base';
      if (datumDistUp !== null) {
        const dBgl = roundPrecision(casingBottomBgl - datumDistUp, 3);
        list.push(buildMarker('datum', 'Datum', 'datum', dBgl, prevDepth, prevName));
        prevDepth = dBgl;
        prevName = 'Datum';
      }
      data.magnets.forEach((m) => {
        const distUp =
          m.distanceFromBase ??
          (m.depthBgl !== null
            ? roundPrecision(casingBottomBgl - m.depthBgl, 3)
            : null);
        const mBgl = distUp !== null ? roundPrecision(casingBottomBgl - distUp, 3) : null;
        list.push(buildMarker(m.id, m.label, 'magnet', mBgl, prevDepth, prevName));
        if (mBgl !== null) {
          prevDepth = mBgl;
          prevName = m.label;
        }
      });
    } else {
      // 'between_points': 1st spacing = Casing Base -> Datum, 2nd = Datum -> M01, 3rd = M01 -> M02...
      const baseToDatum =
        data.datumSpacingFromBase ??
        (data.datumDepthBgl !== null
          ? roundPrecision(casingBottomBgl - data.datumDepthBgl, 3)
          : null);
      let cursorDepthBgl =
        baseToDatum !== null
          ? roundPrecision(casingBottomBgl - baseToDatum, 3)
          : null;
      let prevName = 'Base';

      if (cursorDepthBgl !== null) {
        list.push(
          buildMarker('datum', 'Datum', 'datum', cursorDepthBgl, casingBottomBgl, prevName)
        );
        prevName = 'Datum';
      }

      data.magnets.forEach((m) => {
        const prevDepth = cursorDepthBgl;
        if (prevDepth !== null && m.spacingFromPrev !== null) {
          cursorDepthBgl = roundPrecision(prevDepth - m.spacingFromPrev, 3);
          list.push(
            buildMarker(m.id, m.label, 'magnet', cursorDepthBgl, prevDepth, prevName)
          );
          prevName = m.label;
        } else {
          cursorDepthBgl = null;
          list.push(buildMarker(m.id, m.label, 'magnet', null, prevDepth, prevName));
        }
      });
    }

    return list;
  })();

  const switchPlanningMode = (nextMode: MagExPlanningMode) => {
    if (nextMode === data.planningMode) return;
    const synced = syncInstallationMeasurements(data);
    persist({
      ...synced,
      planningMode: nextMode,
    });
  };

  // Voice handling
  const applyVoiceCommand = (transcript: string) => {
    const cmd = parseInstallationVoiceCommand(transcript);
    switch (cmd.type) {
      case 'set_borehole_name':
        setBhNameDraft(cmd.value);
        onSaveInstallation(borehole.id, data, cmd.value);
        setLastVoiceMsg(`Borehole name set to ${cmd.value}`);
        break;
      case 'set_borehole_depth':
        persist({ ...data, boreholeDepth: cmd.value });
        setLastVoiceMsg(`Borehole depth: ${cmd.value} ${unit}`);
        break;
      case 'set_ground_level':
        persist({ ...data, groundLevelMaod: cmd.value });
        setLastVoiceMsg(`Ground Level: ${cmd.value} ${elevLabel}`);
        break;
      case 'set_toc_above_gl':
        persist({ ...data, tocAboveGl: cmd.value });
        setLastVoiceMsg(`TOC above GL: ${cmd.value} ${unit}`);
        break;
      case 'set_casing_bottom':
        persist({ ...data, casingBottomDepth: cmd.value });
        setLastVoiceMsg(`Casing bottom depth: ${cmd.value} ${bglLabel}`);
        break;
      case 'set_easting': {
        const curMode = data.coordinateMode || 'en';
        const nextMode: CoordinateMode =
          curMode === 'latlon' ? 'both' : curMode;
        persist({ ...data, coordinateMode: nextMode, easting: cmd.value });
        setLastVoiceMsg(`Easting set to ${cmd.value}`);
        break;
      }
      case 'set_northing': {
        const curMode = data.coordinateMode || 'en';
        const nextMode: CoordinateMode =
          curMode === 'latlon' ? 'both' : curMode;
        persist({ ...data, coordinateMode: nextMode, northing: cmd.value });
        setLastVoiceMsg(`Northing set to ${cmd.value}`);
        break;
      }
      case 'set_latitude': {
        const curMode = data.coordinateMode || 'en';
        const nextMode: CoordinateMode =
          curMode === 'en' && (data.easting || data.northing)
            ? 'both'
            : curMode === 'en'
            ? 'latlon'
            : curMode;
        persist({ ...data, coordinateMode: nextMode, latitude: cmd.value });
        setLastVoiceMsg(`Latitude set to ${cmd.value}`);
        break;
      }
      case 'set_longitude': {
        const curMode = data.coordinateMode || 'en';
        const nextMode: CoordinateMode =
          curMode === 'en' && (data.easting || data.northing)
            ? 'both'
            : curMode === 'en'
            ? 'latlon'
            : curMode;
        persist({ ...data, coordinateMode: nextMode, longitude: cmd.value });
        setLastVoiceMsg(`Longitude set to ${cmd.value}`);
        break;
      }
      case 'set_coordinates': {
        const parsed = inferLegacyCoordinates(cmd.value);
        persist({
          ...data,
          coordinateMode: parsed.coordinateMode,
          easting: parsed.easting || data.easting,
          northing: parsed.northing || data.northing,
          latitude: parsed.latitude || data.latitude,
          longitude: parsed.longitude || data.longitude,
          coordinates: cmd.value,
        });
        setLastVoiceMsg(`Coordinates: ${cmd.value}`);
        break;
      }
      case 'set_w3w':
        persist({ ...data, what3words: cmd.value });
        setLastVoiceMsg(`What3Words: ///${cmd.value}`);
        break;
      case 'set_datum':
        if (data.planningMode === 'depths') {
          persist({ ...data, datumDepthBgl: cmd.value });
          setLastVoiceMsg(`Datum depth: ${cmd.value} ${bglLabel}`);
        } else {
          persist({ ...data, datumSpacingFromBase: cmd.value });
          setLastVoiceMsg(`Base → Datum spacing: ${cmd.value} ${unit}`);
        }
        break;
      case 'set_magnet': {
        const idx = cmd.index - 1;
        const nextMagnets: InstallationMagnet[] = [...data.magnets];
        while (nextMagnets.length <= idx) {
          nextMagnets.push({
            id: crypto.randomUUID(),
            label: formatMagnetCode(nextMagnets.length),
            depthBgl: null,
            distanceFromBase: null,
            spacingFromPrev: null,
          });
        }
        nextMagnets[idx] = {
          ...nextMagnets[idx],
          depthBgl:
            data.planningMode === 'depths' ? cmd.value : nextMagnets[idx].depthBgl,
          distanceFromBase:
            data.planningMode === 'from_base'
              ? cmd.value
              : nextMagnets[idx].distanceFromBase,
          spacingFromPrev:
            data.planningMode === 'between_points'
              ? cmd.value
              : nextMagnets[idx].spacingFromPrev,
        };
        persist({ ...data, magnets: nextMagnets });
        setLastVoiceMsg(`${nextMagnets[idx].label} set to ${cmd.value} ${unit}`);
        break;
      }
      case 'add_strata': {
        const layer: StrataLayer = {
          id: crypto.randomUUID(),
          fromDepth: cmd.fromDepth,
          toDepth: cmd.toDepth,
          description: cmd.description,
          color: STRATA_COLORS[data.strata.length % STRATA_COLORS.length].color,
        };
        persist({ ...data, strata: [...data.strata, layer] });
        setLastVoiceMsg(
          `Added strata ${cmd.fromDepth}–${cmd.toDepth} ${unit}: ${cmd.description}`
        );
        break;
      }
      case 'save':
        stopListening();
        persist(data);
        setLastVoiceMsg('Installation details saved.');
        onNotify('Saved MagEx installation');
        break;
      case 'unknown':
        setLastVoiceMsg(`Unrecognized: "${cmd.raw}"`);
        break;
    }
  };

  const applyVoiceCommandRef = useRef(applyVoiceCommand);
  applyVoiceCommandRef.current = applyVoiceCommand;

  const startListening = async () => {
    setVoiceError(null);
    setVoiceCanOpenSettings(false);

    if (!voiceSessionRef.current) {
      voiceSessionRef.current = createVoiceSession({
        lang: 'en-US',
        interimResults: false,
        continuous: true,
        onFinal: (text) => applyVoiceCommandRef.current(text),
        onListeningChange: (listening) => {
          isListeningRef.current = listening;
          setIsListening(listening);
        },
        onError: (err) => {
          setVoiceError(err.message);
          setVoiceCanOpenSettings(Boolean(err.canOpenSettings));
        },
      });
    }

    await voiceSessionRef.current.start();
  };

  const stopListening = () => {
    isListeningRef.current = false;
    setIsListening(false);
    void voiceSessionRef.current?.stop();
  };

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: CompressedPhoto[] = [];
    for (const file of Array.from(files)) {
      try {
        const compressed = await compressImageFile(file, 1024, 0.72);
        added.push({
          id: crypto.randomUUID(),
          dataUrl: compressed.dataUrl,
          caption: file.name.replace(/\.[^.]+$/, ''),
          takenAt: new Date().toISOString(),
          sizeKb: compressed.sizeKb,
        });
      } catch {
        onNotify(`Could not process ${file.name}`);
      }
    }
    if (added.length > 0) {
      persist({ ...data, photos: [...data.photos, ...added] });
      onNotify(
        `Added ${added.length} compressed photo${added.length > 1 ? 's' : ''} (${added
          .map((p) => `${p.sizeKb} KB`)
          .join(', ')})`
      );
    }
  };

  // Schematic geometry calculations
  const maxBglDepth = Math.max(
    data.boreholeDepth ?? 0,
    casingBottomBgl,
    ...data.strata.map((s) => s.toDepth),
    ...resolvedMarkers.map((m) => m.depthBgl ?? 0),
    5
  );
  const topAboveGlSpan = Math.max(tocStickup, 1.0);
  const minElevPlot = -topAboveGlSpan; // negative BGL = above ground level
  const totalDepthSpan = maxBglDepth - minElevPlot;

  const coordMode: CoordinateMode = data.coordinateMode || 'en';
  const eastStr = (data.easting || '').trim();
  const northStr = (data.northing || '').trim();
  const latStr = (data.latitude || '').trim();
  const lonStr = (data.longitude || '').trim();

  const svgCoordLines: Array<{ label: string; value: string }> = [];
  if (coordMode === 'en' || coordMode === 'both') {
    svgCoordLines.push({ label: 'E', value: eastStr || '-' });
    svgCoordLines.push({ label: 'N', value: northStr || '-' });
  }
  if (coordMode === 'latlon' || coordMode === 'both') {
    svgCoordLines.push({ label: 'Lat', value: latStr || '-' });
    svgCoordLines.push({ label: 'Lon', value: lonStr || '-' });
  }

  const ts = textScale;
  const titleFs = roundPrecision(14.5 * ts, 1);
  const metaFs = roundPrecision(10.5 * ts, 1);
  const strataFs = roundPrecision(10.8 * ts, 1);
  const glFs = roundPrecision(10.8 * ts, 1);
  const jointFs = roundPrecision(10 * ts, 1);
  const bracketFs = roundPrecision(9.8 * ts, 1);
  const calloutFs = roundPrecision(11.2 * ts, 1);

  const w3wText = data.what3words
    ? `What3Words: ///${data.what3words.replace(/^\/+/, '')}`
    : '';
  const titleY = Math.ceil(12 + titleFs);
  const modeSummaryLineY = Math.ceil(titleY + metaFs * 1.55);
  const w3wLineY = Math.ceil(modeSummaryLineY + metaFs * 1.45);
  const coordsStartY = Math.ceil(
    (w3wText ? w3wLineY : modeSummaryLineY) + metaFs * 1.45
  );
  const coordLineStep = Math.ceil(metaFs * 1.4);

  const titleHeaderHeight =
    (svgCoordLines.length > 0
      ? coordsStartY + (svgCoordLines.length - 1) * coordLineStep
      : w3wText
      ? w3wLineY
      : modeSummaryLineY) + Math.ceil(14 * ts);

  const topPad = titleHeaderHeight + Math.ceil(24 * ts);
  const bottomPad = Math.ceil(48 * Math.max(1, ts * 0.92));
  const usableHeight = Math.max(500, Math.round(460 * ts)) * zoom;

  const bglToY = (bgl: number) =>
    topPad + ((bgl - minElevPlot) / Math.max(totalDepthSpan, 1)) * usableHeight;

  const glY = bglToY(0);
  const tocY = bglToY(-tocStickup);
  const casingEndY = bglToY(casingBottomBgl);
  const bhEndY = bglToY(data.boreholeDepth ?? casingBottomBgl);

  // Pipe joint depths from bottom of casing up to TOC with left-column anti-collision
  const pipeJointNodes: Array<{
    depthBgl: number;
    sectionNumber: number;
    trueY: number;
    displayY: number;
  }> = [];
  let cursorBgl = casingBottomBgl - secLen;
  let secNum = 1;
  while (cursorBgl > -tocStickup + 0.05) {
    const jy = bglToY(cursorBgl);
    pipeJointNodes.push({
      depthBgl: roundPrecision(cursorBgl, 2),
      sectionNumber: secNum,
      trueY: jy,
      displayY: jy,
    });
    cursorBgl -= secLen;
    secNum++;
  }
  const minJointGap = Math.max(16, Math.ceil(jointFs * 1.48));
  pipeJointNodes.sort((a, b) => a.trueY - b.trueY);
  for (let i = 0; i < pipeJointNodes.length; i++) {
    if (pipeJointNodes[i].displayY < glY + Math.ceil(glFs * 1.35)) {
      pipeJointNodes[i].displayY = glY + Math.ceil(glFs * 1.35);
    }
    if (
      i > 0 &&
      pipeJointNodes[i].displayY - pipeJointNodes[i - 1].displayY < minJointGap
    ) {
      pipeJointNodes[i].displayY = pipeJointNodes[i - 1].displayY + minJointGap;
    }
  }

  const modeSummaryText =
    data.planningMode === 'depths'
      ? `Placement: Depth below GL (${bglLabel})`
      : data.planningMode === 'from_base'
      ? `Placement: Distance upward from Casing Base (${unit})`
      : `Placement: Sequential spacing Base -> Datum -> Magnets (${unit})`;

  // Unified right-side anti-collision list: TOC + Datum + Magnets + Bottom of Casing
  interface RightCalloutNode {
    id: string;
    kind: 'toc' | 'datum' | 'magnet' | 'casing_bottom';
    label: string;
    trueY: number;
    displayY: number;
    text: string;
    color: string;
  }

  const formatMarkerLabel = (pt: ResolvedMarker & { depthBgl: number }) => {
    const elevStr = pt.maod !== null ? ` | ${pt.maod.toFixed(3)} ${elevLabel}` : '';
    const secStr = pt.pipeSectionIndex !== null ? ` | Sec #${pt.pipeSectionIndex}` : '';

    if (data.planningMode === 'from_base') {
      const fromBase =
        pt.spacingFromCasingBottom !== null
          ? `+${pt.spacingFromCasingBottom.toFixed(3)} ${unit} from Base`
          : '-';
      return `${pt.label}: ${fromBase} (${pt.depthBgl.toFixed(3)} ${bglLabel}${elevStr}${secStr})`;
    }

    if (data.planningMode === 'between_points') {
      const stepStr =
        pt.stepFromPrev !== null
          ? `+${pt.stepFromPrev.toFixed(3)} ${unit} above ${pt.prevPointLabel || 'Base'}`
          : '-';
      return `${pt.label}: ${stepStr} (${pt.depthBgl.toFixed(3)} ${bglLabel}${elevStr}${secStr})`;
    }

    // 'depths'
    return `${pt.label}: ${pt.depthBgl.toFixed(3)} ${bglLabel}${elevStr}${secStr}`;
  };

  const tocBglDisplay =
    Math.abs(tocStickup) < 0.0005 ? '0.000' : (-tocStickup).toFixed(3);

  const rightNodes: RightCalloutNode[] = [
    {
      id: 'toc',
      kind: 'toc',
      label: 'TOC',
      trueY: tocY,
      displayY: tocY,
      text: `TOC: ${tocBglDisplay} ${bglLabel}${
        data.groundLevelMaod !== null
          ? ` | ${tocMaod.toFixed(3)} ${elevLabel}`
          : ''
      }`,
      color: '#0F172A',
    },
    ...resolvedMarkers
      .filter((m): m is ResolvedMarker & { depthBgl: number } => m.depthBgl !== null)
      .map((pt) => ({
        id: pt.id,
        kind: pt.kind,
        label: pt.label,
        trueY: bglToY(pt.depthBgl),
        displayY: bglToY(pt.depthBgl),
        text: formatMarkerLabel(pt),
        color: pt.kind === 'datum' ? '#0F766E' : '#0369A1',
      })),
    {
      id: 'casing_bottom',
      kind: 'casing_bottom',
      label: 'Bottom of Casing',
      trueY: casingEndY,
      displayY: casingEndY,
      text:
        data.planningMode === 'depths'
          ? `Bottom of Casing: ${casingBottomBgl.toFixed(3)} ${bglLabel}${
              data.groundLevelMaod !== null
                ? ` | ${(gl - casingBottomBgl).toFixed(3)} ${elevLabel}`
                : ''
            }`
          : `Bottom of Casing (0.000 ${unit} Base Ref | ${casingBottomBgl.toFixed(3)} ${bglLabel})`,
      color: '#334155',
    },
  ];

  const minRightGap = Math.max(24, Math.ceil(calloutFs * 1.85));
  rightNodes.sort((a, b) => a.trueY - b.trueY);
  for (let i = 1; i < rightNodes.length; i++) {
    if (rightNodes[i].displayY - rightNodes[i - 1].displayY < minRightGap) {
      rightNodes[i].displayY = rightNodes[i - 1].displayY + minRightGap;
    }
  }

  // Dynamic horizontal lanes scaled by textScale so labels never collide horizontally or clip
  const strataX = 16;
  const strataW = Math.round(196 * ts);
  const glLabelText = `GL 0.00 ${bglLabel} (${gl.toFixed(2)} ${elevLabel})`;
  const maxJointChars = pipeJointNodes.reduce(
    (maxLen, pj) =>
      Math.max(maxLen, `Joint #${pj.sectionNumber} (${pj.depthBgl.toFixed(1)}${unit})`.length),
    0
  );
  const leftGutterW = Math.max(
    126,
    Math.ceil(glLabelText.length * glFs * 0.62) + 26,
    Math.ceil(maxJointChars * jointFs * 0.62) + 28
  );
  const bhX = strataX + strataW + leftGutterW;
  const bhW = 56;
  const casingX = bhX + 18;
  const couplingX = bhX + 15;
  const glTextX = bhX - 10;
  const jointTextX = bhX - 12;

  const hasDimRail = data.planningMode !== 'depths';
  const bracketLaneW = hasDimRail
    ? Math.max(76, Math.ceil(10 * bracketFs * 0.64) + 24)
    : 0;
  const dimRailX = bhX + bhW + 10;
  const dimTickX1 = bhX + bhW + 2;
  const dimTickX2 = bhX + bhW + 18;
  const dimTextX = bhX + bhW + 22;
  const leaderStart = hasDimRail ? bhX + bhW + bracketLaneW : bhX + bhW - 8;
  const calloutLeaderMidX = bhX + bhW + bracketLaneW + 12;
  const calloutLeaderEndX = calloutLeaderMidX + 12;
  const calloutTextX = calloutLeaderEndX + 6;

  const maxRightChars = rightNodes.reduce(
    (maxLen, pt) => Math.max(maxLen, pt.text.length),
    36
  );
  const titleText = `MagEx Installation Schematic - ${bhNameDraft} (${project.name})`;
  const summaryFullText = `${modeSummaryText} | GL: ${gl.toFixed(2)} ${elevLabel} | TOC: ${tocMaod.toFixed(2)} ${elevLabel}`;
  const svgWidth = Math.max(
    980,
    Math.ceil(calloutTextX + maxRightChars * calloutFs * 0.62 + 30),
    Math.ceil(40 + titleText.length * titleFs * 0.56),
    Math.ceil(40 + summaryFullText.length * metaFs * 0.62)
  );

  const maxRightY =
    rightNodes.length > 0 ? rightNodes[rightNodes.length - 1].displayY : bhEndY;
  const maxJointY =
    pipeJointNodes.length > 0
      ? pipeJointNodes[pipeJointNodes.length - 1].displayY
      : bhEndY;
  const svgHeight = Math.max(
    topPad + usableHeight + bottomPad,
    maxRightY + bottomPad,
    maxJointY + bottomPad
  );

  const safeFileBase = `${project.name}-${bhNameDraft}-MagEx-Installation`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');

  const handleExportPng = async () => {
    if (!svgRef.current) return;
    setIsExporting(true);
    const res = await exportSvgAsPng(svgRef.current, `${safeFileBase}.png`);
    setIsExporting(false);
    onNotify(res.message);
  };

  const handleExportPdf = async () => {
    if (!svgRef.current) return;
    setIsExporting(true);

    const coordPairs: Array<[string, string]> = [];
    if (coordMode === 'en' || coordMode === 'both') {
      coordPairs.push(['Easting (E)', eastStr || '-']);
      coordPairs.push(['Northing (N)', northStr || '-']);
    }
    if (coordMode === 'latlon' || coordMode === 'both') {
      coordPairs.push(['Latitude', latStr || '-']);
      coordPairs.push(['Longitude', lonStr || '-']);
    }

    const res = await exportSchematicAsPdf({
      svgElement: svgRef.current,
      title: `MagEx Installation Schematic - ${bhNameDraft}`,
      subtitle: `Project: ${project.name} | Units: ${unit} (${bglLabel} / ${elevLabel})`,
      metadataPairs: [
        ['Borehole Depth', `${data.boreholeDepth ?? '-'} ${bglLabel}`],
        ['Ground Level', `${data.groundLevelMaod ?? '-'} ${elevLabel}`],
        [
          'TOC Stick-up',
          `+${tocStickup.toFixed(3)} ${unit} (${tocMaod.toFixed(3)} ${elevLabel})`,
        ],
        [
          'Casing Bottom',
          `${casingBottomBgl.toFixed(3)} ${bglLabel} (Pipe ${secLen} ${unit})`,
        ],
      ],
      rightColumnMetadata: [
        ...coordPairs,
        [
          'What3Words',
          data.what3words ? `///${data.what3words.replace(/^\/+/, '')}` : '-',
        ],
      ],
      filename: `${safeFileBase}.pdf`,
    });
    setIsExporting(false);
    onNotify(res.message);
  };

  const handleExportFullReport = async () => {
    setIsExporting(true);

    const coordPairs: Array<[string, string]> = [];
    if (coordMode === 'en' || coordMode === 'both') {
      coordPairs.push(['Easting (E)', eastStr || '-']);
      coordPairs.push(['Northing (N)', northStr || '-']);
    }
    if (coordMode === 'latlon' || coordMode === 'both') {
      coordPairs.push(['Latitude', latStr || '-']);
      coordPairs.push(['Longitude', lonStr || '-']);
    }

    const orderedForReport = [...resolvedMarkers].sort((a, b) => {
      if (a.depthBgl === null && b.depthBgl === null) return 0;
      if (a.depthBgl === null) return 1;
      if (b.depthBgl === null) return -1;
      if (Math.abs(b.depthBgl - a.depthBgl) > 1e-6) {
        return b.depthBgl - a.depthBgl;
      }
      if (a.kind !== b.kind) return a.kind === 'datum' ? -1 : 1;
      return 0;
    });

    const elevationRows: InstallationReportElevationRow[] = [
      {
        point: 'Bottom of Casing',
        bgl: casingBottomBgl.toFixed(3),
        maod:
          data.groundLevelMaod !== null
            ? (gl - casingBottomBgl).toFixed(3)
            : '-',
        fromToc: (casingBottomBgl + tocStickup).toFixed(3),
        fromBase: '0.000',
        spacing: '-',
        section: 'Base',
      },
      ...orderedForReport.map((rm) => ({
        point: rm.label,
        bgl: rm.depthBgl !== null ? rm.depthBgl.toFixed(3) : '-',
        maod: rm.maod !== null ? rm.maod.toFixed(3) : '-',
        fromToc: rm.fromToc !== null ? rm.fromToc.toFixed(3) : '-',
        fromBase:
          rm.spacingFromCasingBottom !== null
            ? rm.spacingFromCasingBottom.toFixed(3)
            : '-',
        spacing:
          rm.stepFromPrev !== null
            ? `+${rm.stepFromPrev.toFixed(3)} (${rm.prevPointLabel || 'Base'})`
            : '-',
        section: rm.pipeSectionIndex !== null ? `#${rm.pipeSectionIndex}` : '-',
      })),
      {
        point: 'Ground Level (GL)',
        bgl: '0.000',
        maod: data.groundLevelMaod !== null ? gl.toFixed(3) : '-',
        fromToc: tocStickup.toFixed(3),
        fromBase: casingBottomBgl.toFixed(3),
        spacing: '-',
        section: '-',
      },
      {
        point: 'Top of Casing (TOC)',
        bgl: tocBglDisplay,
        maod: data.groundLevelMaod !== null ? tocMaod.toFixed(3) : '-',
        fromToc: '0.000',
        fromBase: (casingBottomBgl + tocStickup).toFixed(3),
        spacing: `+${tocStickup.toFixed(3)} (GL)`,
        section: 'Top',
      },
    ];

    const groutSummary = computeGroutSummary(data, unit);
    const res = await exportInstallationReportPdf({
      svgElement: svgRef.current,
      projectName: project.name,
      client: project.client,
      boreholeName: bhNameDraft,
      location: borehole.location,
      installationDate: data.installationDate,
      unit,
      planningModeLabel:
        data.planningMode === 'depths'
          ? `Depth below GL (${bglLabel})`
          : data.planningMode === 'from_base'
          ? `Distance from Casing Base (${unit})`
          : `Between Points (${unit})`,
      leftMetadata: [
        ['Borehole Depth', `${data.boreholeDepth ?? '-'} ${bglLabel}`],
        [
          'Ground Level',
          data.groundLevelMaod !== null
            ? `${data.groundLevelMaod.toFixed(3)} ${elevLabel}`
            : '-',
        ],
        [
          'TOC Stick-up',
          `+${tocStickup.toFixed(3)} ${unit}${
            data.groundLevelMaod !== null ? ` (${tocMaod.toFixed(3)} ${elevLabel})` : ''
          }`,
        ],
        [
          'Casing Bottom',
          `${casingBottomBgl.toFixed(3)} ${bglLabel} (Pipe ${secLen} ${unit})`,
        ],
      ],
      rightMetadata: [
        ...coordPairs,
        [
          'What3Words',
          data.what3words ? `///${data.what3words.replace(/^\/+/, '')}` : '-',
        ],
      ],
      notes: data.notes,
      strata: data.strata,
      groundLevelMaod: data.groundLevelMaod,
      elevationRows,
      groutSummary,
      siteDiary: data.siteDiary ?? [],
      photos: data.photos,
      filename: `${safeFileBase}-Full-Report.pdf`,
    });

    setIsExporting(false);
    onNotify(res.message);
  };

  const groutSummaryPreview = computeGroutSummary(data, unit);
  const diaryEntriesCount = data.siteDiary?.length ?? 0;

  return (
    <div className="space-y-5">
      {/* Header & Voice Toggle */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              MagEx Installation · {bhNameDraft}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Design & record borehole geometry, strata, mBGL/mAOD elevations, casing sections, and site photos
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setVoiceOpen((v) => !v)}
              className={`min-h-[44px] inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
                voiceOpen
                  ? 'border-sky-600 bg-sky-50 text-sky-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Mic className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>Voice Input</span>
            </button>
            <button
              type="button"
              onClick={handleExportFullReport}
              disabled={isExporting}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <FileDown className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>Report PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const ok = persist(data);
                if (ok) {
                  onNotify(`Saved installation for ${bhNameDraft}`);
                } else {
                  onNotify(
                    installationDateError ||
                      'Fix installation date error before saving'
                  );
                }
              }}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>Save Installation</span>
            </button>
          </div>
        </div>

        {/* Sub-Tab Switcher: Design & Schematic | Grout Calculator | Site Diary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => onSelectSubTab('schematic')}
            className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              activeSubTab === 'schematic'
                ? 'bg-white text-slate-900 shadow-xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-4 h-4 text-sky-700" aria-hidden="true" />
            <span>Design &amp; Schematic</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectSubTab('grout')}
            className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              activeSubTab === 'grout'
                ? 'bg-white text-slate-900 shadow-xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Beaker className="w-4 h-4 text-sky-700" aria-hidden="true" />
            <span>Grout Calculator</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-mono text-slate-700">
              {groutSummaryPreview.neatVolumeL.toFixed(0)} L
            </span>
          </button>
          <button
            type="button"
            onClick={() => onSelectSubTab('diary')}
            className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              activeSubTab === 'diary'
                ? 'bg-white text-slate-900 shadow-xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardList className="w-4 h-4 text-sky-700" aria-hidden="true" />
            <span>Site Diary ({diaryEntriesCount})</span>
            {groutSummaryPreview.totalMixesDone > 0 && (
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-mono font-semibold text-emerald-900">
                {groutSummaryPreview.totalMixesDone} mix
                {groutSummaryPreview.totalMixesDone === 1 ? '' : 'es'}
              </span>
            )}
          </button>
        </div>

        {/* Voice Console */}
        {voiceOpen && (
          <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={isListening ? stopListening : startListening}
                className={`min-h-[44px] inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white ${
                  isListening
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-sky-600 hover:bg-sky-700'
                }`}
              >
                {isListening ? (
                  <>
                    <MicOff className="w-4 h-4" aria-hidden="true" />
                    <span>Stop Listening</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" aria-hidden="true" />
                    <span>Start Mic Dictation</span>
                  </>
                )}
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!commandInput.trim()) return;
                  applyVoiceCommand(commandInput);
                  setCommandInput('');
                }}
                className="flex flex-1 sm:flex-none items-center gap-2"
              >
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder='e.g. "ground level 45.2" or "M01 6.5"'
                  className="min-h-[44px] w-full sm:w-64 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm"
                />
                <button
                  type="submit"
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                >
                  Apply
                </button>
              </form>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              Voice commands: <span className="font-mono">"borehole BH-04"</span>,{' '}
              <span className="font-mono">"depth 25"</span>,{' '}
              <span className="font-mono">"ground level 50.2"</span>,{' '}
              <span className="font-mono">"toc 0.6"</span>,{' '}
              <span className="font-mono">"casing bottom 24.5"</span>,{' '}
              <span className="font-mono">"easting 532140"</span>,{' '}
              <span className="font-mono">"northing 181420"</span>,{' '}
              <span className="font-mono">"latitude 51.5074"</span>,{' '}
              <span className="font-mono">"what3words index.home.raft"</span>,{' '}
              <span className="font-mono">"strata 0 to 3.5 made ground"</span>,{' '}
              <span className="font-mono">"M01 5.5"</span>,{' '}
              <span className="font-mono">"stop"</span>
            </p>
            {voiceError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 space-y-2">
                <p>{voiceError}</p>
                {voiceCanOpenSettings && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void openAndroidAppSettings()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
                    >
                      <span>Open Android App Permissions</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void startListening()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50"
                    >
                      <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retry Microphone</span>
                    </button>
                  </div>
                )}
              </div>
            )}
            {lastVoiceMsg && (
              <p className="text-sm font-medium text-slate-900">{lastVoiceMsg}</p>
            )}
          </div>
        )}
      </div>

      {/* Grout Calculator / Site Diary Sub-Tabs */}
      {(activeSubTab === 'grout' || activeSubTab === 'diary') && (
        <MagExGroutDiaryPanel
          mode={activeSubTab}
          project={project}
          boreholeName={bhNameDraft}
          data={data}
          onChange={(nextData) => persist(nextData)}
          onExportReport={handleExportFullReport}
          isExporting={isExporting}
          onNotify={onNotify}
        />
      )}

      {/* Design & Schematic Sections (kept mounted offscreen when viewing Grout/Diary so Report PDF export always includes the SVG schematic) */}
      <div
        className={
          activeSubTab === 'schematic'
            ? 'space-y-5'
            : 'fixed -left-[9999px] top-0 w-[980px] opacity-0 pointer-events-none -z-10'
        }
      >
        <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
          {/* Borehole Geometry & Location Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-1">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Borehole Name
            </label>
            <input
              type="text"
              value={bhNameDraft}
              onChange={(e) => setBhNameDraft(e.target.value)}
              onBlur={() => persist(data)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-medium"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Installation Date &amp; Time
            </label>
            <input
              type="datetime-local"
              value={data.installationDate || ''}
              onChange={(e) =>
                persist({
                  ...data,
                  installationDate: e.target.value,
                })
              }
              className={`min-h-[44px] w-full rounded-lg border bg-white px-3 py-2 text-base sm:text-sm font-mono ${
                installationDateError
                  ? 'border-rose-500 text-rose-900 focus:border-rose-600 focus:outline-none'
                  : 'border-slate-300 text-slate-900'
              }`}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Borehole Depth ({bglLabel})
            </label>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={data.boreholeDepth ?? ''}
              onChange={(e) =>
                persist({
                  ...data,
                  boreholeDepth: e.target.value ? Number(e.target.value) : null,
                })
              }
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Ground Level ({elevLabel})
            </label>
            <input
              type="number"
              step="0.001"
              inputMode="decimal"
              value={data.groundLevelMaod ?? ''}
              onChange={(e) =>
                persist({
                  ...data,
                  groundLevelMaod: e.target.value ? Number(e.target.value) : null,
                })
              }
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              TOC Stick-up above GL ({unit})
            </label>
            <input
              type="number"
              step="0.001"
              inputMode="decimal"
              value={data.tocAboveGl ?? ''}
              onChange={(e) =>
                persist({
                  ...data,
                  tocAboveGl: e.target.value ? Number(e.target.value) : null,
                })
              }
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Casing Bottom Depth ({bglLabel})
            </label>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={data.casingBottomDepth ?? ''}
              onChange={(e) =>
                persist({
                  ...data,
                  casingBottomDepth: e.target.value ? Number(e.target.value) : null,
                })
              }
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Casing Pipe Section Length ({unit})
            </label>
            <input
              type="number"
              step="0.1"
              min="0.5"
              inputMode="decimal"
              value={data.sectionLength}
              onChange={(e) =>
                persist({
                  ...data,
                  sectionLength: e.target.value ? Number(e.target.value) : 3.0,
                })
              }
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              What3Words Location
            </label>
            <div className="relative">
              <MapPin
                className="w-4 h-4 text-rose-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={data.what3words || ''}
                onChange={(e) => persist({ ...data, what3words: e.target.value })}
                placeholder="///filled.count.soap"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-base sm:text-sm font-mono"
              />
            </div>
          </div>
        </div>

        {installationDateError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900"
          >
            <AlertCircle
              className="w-4 h-4 mt-0.5 shrink-0 text-rose-600"
              aria-hidden="true"
            />
            <span>{installationDateError}</span>
          </div>
        )}

        {!installationDateError &&
          baselineCheck.shouldActAsBaseline &&
          baselineCheck.earliestReading && (
            <div className="rounded-lg border border-sky-200 bg-sky-50/75 px-3.5 py-2.5 text-xs sm:text-sm text-sky-950">
              Installation date is before the first recorded survey (
              <span className="font-mono font-semibold">
                {formatDateTimeShort(baselineCheck.earliestReading.timestamp)}
              </span>
              ) and is treated as <strong>Baseline (#1)</strong> in MagEx Readings and Depth Profile.
            </div>
          )}

        {/* Split Coordinates Section (E/N, Lat/Lon, or Both) */}
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <span className="text-sm font-semibold text-slate-800">
                Borehole Coordinates
              </span>
              <span className="block sm:inline sm:ml-2 text-xs sm:text-sm text-slate-500">
                Chosen format is included in PDF and Picture exports
              </span>
            </div>

            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => persist({ ...data, coordinateMode: 'en' })}
                className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
                  coordMode === 'en'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                E / N
              </button>
              <button
                type="button"
                onClick={() => persist({ ...data, coordinateMode: 'latlon' })}
                className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
                  coordMode === 'latlon'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Lat / Lon
              </button>
              <button
                type="button"
                onClick={() => persist({ ...data, coordinateMode: 'both' })}
                className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
                  coordMode === 'both'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Both
              </button>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              coordMode === 'both' ? 'lg:grid-cols-4' : 'lg:grid-cols-2'
            } gap-3`}
          >
            {(coordMode === 'en' || coordMode === 'both') && (
              <>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Easting (E)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={data.easting || ''}
                    onChange={(e) => persist({ ...data, easting: e.target.value })}
                    placeholder="e.g. 532140.25"
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Northing (N)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={data.northing || ''}
                    onChange={(e) => persist({ ...data, northing: e.target.value })}
                    placeholder="e.g. 181420.80"
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
                  />
                </div>
              </>
            )}

            {(coordMode === 'latlon' || coordMode === 'both') && (
              <>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Latitude (Lat)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={data.latitude || ''}
                    onChange={(e) => persist({ ...data, latitude: e.target.value })}
                    placeholder="e.g. 51.50740"
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Longitude (Lon)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={data.longitude || ''}
                    onChange={(e) => persist({ ...data, longitude: e.target.value })}
                    placeholder="e.g. -0.12780"
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
                  />
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Magnet Placement Planner & mBGL/mAOD Table */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Placement Input */}
        <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="space-y-2.5">
            <h2 className="text-base font-semibold text-slate-900">
              Magnet &amp; Datum Placement
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => switchPlanningMode('depths')}
                className={`min-h-[42px] rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  data.planningMode === 'depths'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Depth below GL ({bglLabel})
              </button>
              <button
                type="button"
                onClick={() => switchPlanningMode('from_base')}
                className={`min-h-[42px] rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  data.planningMode === 'from_base'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Distance from Casing Base
              </button>
              <button
                type="button"
                onClick={() => switchPlanningMode('between_points')}
                className={`min-h-[42px] rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  data.planningMode === 'between_points'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Between Points (Base→Datum→M01)
              </button>
            </div>
          </div>

          {/* Datum Entry */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="text-sm font-semibold text-slate-800">
              {data.planningMode === 'depths'
                ? `Datum Depth (${bglLabel})`
                : data.planningMode === 'from_base'
                ? `Casing Base to Datum (${unit})`
                : `1st Spacing: Casing Base → Datum (${unit})`}
            </span>
            <input
              type="number"
              step="0.001"
              inputMode="decimal"
              value={
                data.planningMode === 'depths'
                  ? data.datumDepthBgl ?? ''
                  : data.datumSpacingFromBase ?? ''
              }
              onChange={(e) => {
                const val = e.target.value ? Number(e.target.value) : null;
                persist(
                  data.planningMode === 'depths'
                    ? { ...data, datumDepthBgl: val }
                    : { ...data, datumSpacingFromBase: val }
                );
              }}
              className="min-h-[44px] w-32 rounded-lg border border-slate-300 bg-white px-3 py-2 text-right text-base sm:text-sm font-mono tabular-nums"
            />
          </div>

          {/* Magnets Entry */}
          <div className="space-y-2.5">
            {data.magnets.map((m, idx) => {
              const prevLabel =
                idx === 0 ? 'Datum' : data.magnets[idx - 1].label;
              const fieldLabel =
                data.planningMode === 'depths'
                  ? `Depth below GL (${bglLabel})`
                  : data.planningMode === 'from_base'
                  ? `Casing Base → ${m.label} (${unit})`
                  : `Spacing: ${prevLabel} → ${m.label} (${unit})`;

              const fieldValue =
                data.planningMode === 'depths'
                  ? m.depthBgl ?? ''
                  : data.planningMode === 'from_base'
                  ? m.distanceFromBase ?? ''
                  : m.spacingFromPrev ?? '';

              return (
                <div
                  key={m.id}
                  className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 rounded-lg border border-slate-200 p-3"
                >
                  <input
                    type="text"
                    value={m.label}
                    onChange={(e) => {
                      const next = data.magnets.map((item) =>
                        item.id === m.id ? { ...item, label: e.target.value } : item
                      );
                      persist({ ...data, magnets: next });
                    }}
                    className="min-h-[44px] w-20 rounded-md border border-slate-200 px-2.5 py-1.5 text-base sm:text-sm font-semibold text-slate-900"
                  />
                  <span className="text-sm text-slate-700 flex-1 min-w-[140px]">
                    {fieldLabel}
                  </span>
                  <div className="flex items-center gap-2 ml-auto">
                    <input
                      type="number"
                      step="0.001"
                      inputMode="decimal"
                      value={fieldValue}
                      onChange={(e) => {
                        const val = e.target.value ? Number(e.target.value) : null;
                        const next = data.magnets.map((item) => {
                          if (item.id !== m.id) return item;
                          if (data.planningMode === 'depths') {
                            return { ...item, depthBgl: val };
                          }
                          if (data.planningMode === 'from_base') {
                            return { ...item, distanceFromBase: val };
                          }
                          return { ...item, spacingFromPrev: val };
                        });
                        persist({ ...data, magnets: next });
                      }}
                      className="min-h-[44px] w-28 rounded-lg border border-slate-300 bg-white px-3 py-2 text-right text-base sm:text-sm font-mono tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        persist({
                          ...data,
                          magnets: data.magnets.filter((item) => item.id !== m.id),
                        })
                      }
                      disabled={data.magnets.length <= 1}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-30"
                      aria-label={`Remove ${m.label}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() =>
                persist({
                  ...data,
                  magnets: [
                    ...data.magnets,
                    {
                      id: crypto.randomUUID(),
                      label: formatMagnetCode(data.magnets.length),
                      depthBgl: null,
                      distanceFromBase: null,
                      spacingFromPrev: null,
                    },
                  ],
                })
              }
              className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add Magnet</span>
            </button>
          </div>
        </section>

        {/* Calculated mBGL / mAOD Summary Table (ordered bottom-up: Bottom of Casing -> Datum -> M01.. -> Ground Level -> TOC) */}
        {(() => {
          const isFromBase = data.planningMode === 'from_base';
          const isBetweenPoints = data.planningMode === 'between_points';
          const showFromTocCol = showAllElevationCols;
          const showFromBaseCol = showAllElevationCols || isFromBase;
          const showSpacingCol = showAllElevationCols || isBetweenPoints;

          const orderedMarkers = [...resolvedMarkers].sort((a, b) => {
            if (a.depthBgl === null && b.depthBgl === null) return 0;
            if (a.depthBgl === null) return 1;
            if (b.depthBgl === null) return -1;
            if (Math.abs(b.depthBgl - a.depthBgl) > 1e-6) {
              return b.depthBgl - a.depthBgl;
            }
            if (a.kind !== b.kind) return a.kind === 'datum' ? -1 : 1;
            return 0;
          });
          const nonNullOrdered = orderedMarkers.filter(
            (m): m is ResolvedMarker & { depthBgl: number } => m.depthBgl !== null
          );
          const highestMarker =
            nonNullOrdered.length > 0
              ? nonNullOrdered[nonNullOrdered.length - 1]
              : null;

          return (
            <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-3 overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Calculated Elevations ({bglLabel} &amp; {elevLabel}) &amp; Casing Sections
                  </h2>
                  <span className="text-xs text-slate-500">
                    Ordered from bottom upward
                  </span>
                </div>
                <div className="inline-flex rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setShowAllElevationCols(false)}
                    className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      !showAllElevationCols
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Chosen Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllElevationCols(true)}
                    className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      showAllElevationCols
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Show All
                  </button>
                </div>
              </div>
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 pr-3 font-semibold">Point</th>
                    <th className="py-2.5 px-2 text-right font-semibold">{bglLabel}</th>
                    <th className="py-2.5 px-2 text-right font-semibold">{elevLabel}</th>
                    {showFromTocCol && (
                      <th className="py-2.5 px-2 text-right font-semibold">From TOC</th>
                    )}
                    {showFromBaseCol && (
                      <th className="py-2.5 px-2 text-right font-semibold">From Base</th>
                    )}
                    {showSpacingCol && (
                      <th className="py-2.5 px-2 text-right font-semibold text-sky-800">
                        Spacing ({unit})
                      </th>
                    )}
                    <th className="py-2.5 pl-2 text-right font-semibold">Sec.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  <tr className="bg-slate-50/50">
                    <td className="py-2.5 pr-3 font-sans font-semibold text-slate-800">
                      Bottom of Casing
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-900">
                      {casingBottomBgl.toFixed(3)}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-900 font-semibold">
                      {data.groundLevelMaod !== null
                        ? (gl - casingBottomBgl).toFixed(3)
                        : '—'}
                    </td>
                    {showFromTocCol && (
                      <td className="py-2.5 px-2 text-right text-slate-600">
                        {(casingBottomBgl + tocStickup).toFixed(3)}
                      </td>
                    )}
                    {showFromBaseCol && (
                      <td className="py-2.5 px-2 text-right text-slate-600">0.000</td>
                    )}
                    {showSpacingCol && (
                      <td className="py-2.5 px-2 text-right text-slate-400">—</td>
                    )}
                    <td className="py-2.5 pl-2 text-right text-slate-500">Base</td>
                  </tr>
                  {orderedMarkers.map((rm) => (
                    <tr key={rm.id}>
                      <td className="py-2.5 pr-3 font-sans font-semibold text-slate-900">
                        {rm.label}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-900">
                        {rm.depthBgl !== null ? rm.depthBgl.toFixed(3) : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right text-sky-900 font-semibold">
                        {rm.maod !== null ? rm.maod.toFixed(3) : '—'}
                      </td>
                      {showFromTocCol && (
                        <td className="py-2.5 px-2 text-right text-slate-600">
                          {rm.fromToc !== null ? rm.fromToc.toFixed(3) : '—'}
                        </td>
                      )}
                      {showFromBaseCol && (
                        <td className="py-2.5 px-2 text-right text-slate-600">
                          {rm.spacingFromCasingBottom !== null
                            ? rm.spacingFromCasingBottom.toFixed(3)
                            : '—'}
                        </td>
                      )}
                      {showSpacingCol && (
                        <td className="py-2.5 px-2 text-right text-sky-800 font-semibold">
                          {rm.stepFromPrev !== null ? (
                            <span title={`Above ${rm.prevPointLabel || 'Base'}`}>
                              +{rm.stepFromPrev.toFixed(3)}
                              {rm.prevPointLabel && (
                                <span className="block font-sans text-[10px] font-normal text-slate-500">
                                  from {rm.prevPointLabel}
                                </span>
                              )}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                      <td className="py-2.5 pl-2 text-right text-slate-600">
                        {rm.pipeSectionIndex !== null ? `#${rm.pipeSectionIndex}` : '—'}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-2.5 pr-3 font-sans font-semibold text-emerald-900">
                      Ground Level (GL)
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-700">0.000</td>
                    <td className="py-2.5 px-2 text-right text-emerald-900 font-semibold">
                      {data.groundLevelMaod !== null ? gl.toFixed(3) : '—'}
                    </td>
                    {showFromTocCol && (
                      <td className="py-2.5 px-2 text-right text-slate-600">
                        {tocStickup.toFixed(3)}
                      </td>
                    )}
                    {showFromBaseCol && (
                      <td className="py-2.5 px-2 text-right text-slate-600">
                        {casingBottomBgl.toFixed(3)}
                      </td>
                    )}
                    {showSpacingCol && (
                      <td className="py-2.5 px-2 text-right text-emerald-800 font-semibold">
                        {showAllElevationCols && highestMarker ? (
                          <span title={`Above ${highestMarker.label}`}>
                            +{highestMarker.depthBgl.toFixed(3)}
                            <span className="block font-sans text-[10px] font-normal text-slate-500">
                              from {highestMarker.label}
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-400 font-normal">—</span>
                        )}
                      </td>
                    )}
                    <td className="py-2.5 pl-2 text-right text-slate-500">—</td>
                  </tr>
                  <tr className="bg-slate-50/50">
                    <td className="py-2.5 pr-3 font-sans font-semibold text-slate-900">
                      Top of Casing (TOC)
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-700">
                      {tocBglDisplay}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-900 font-semibold">
                      {data.groundLevelMaod !== null ? tocMaod.toFixed(3) : '—'}
                    </td>
                    {showFromTocCol && (
                      <td className="py-2.5 px-2 text-right text-slate-500">0.000</td>
                    )}
                    {showFromBaseCol && (
                      <td className="py-2.5 px-2 text-right text-slate-500">
                        {(casingBottomBgl + tocStickup).toFixed(3)}
                      </td>
                    )}
                    {showSpacingCol && (
                      <td className="py-2.5 px-2 text-right text-slate-600 font-semibold">
                        {showAllElevationCols ? (
                          <>
                            +{tocStickup.toFixed(3)}
                            <span className="block font-sans text-[10px] font-normal text-slate-500">
                              from GL
                            </span>
                          </>
                        ) : (
                          <span className="text-slate-400 font-normal">—</span>
                        )}
                      </td>
                    )}
                    <td className="py-2.5 pl-2 text-right text-slate-500">Top</td>
                  </tr>
                </tbody>
              </table>
            </section>
          );
        })()}
      </div>

      {/* Geological Strata Changes */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Geological Strata Log ({bglLabel} &amp; {elevLabel})
            </h2>
            <p className="text-sm text-slate-600">
              Strata changes are drawn directly on the borehole installation schematic
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIs3dStrataOpen(true)}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-sky-600 bg-sky-50 px-3.5 py-2 text-sm font-semibold text-sky-900 hover:bg-sky-100"
            >
              <Layers className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>3D Strata View</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const lastTo =
                  data.strata.length > 0
                    ? data.strata[data.strata.length - 1].toDepth
                    : 0;
                const nextTo = roundPrecision(
                  Math.max(lastTo + 3, data.boreholeDepth ?? lastTo + 3),
                  2
                );
                const layer: StrataLayer = {
                  id: crypto.randomUUID(),
                  fromDepth: lastTo,
                  toDepth: nextTo,
                  description: 'New Stratum',
                  color: STRATA_COLORS[data.strata.length % STRATA_COLORS.length].color,
                };
                persist({ ...data, strata: [...data.strata, layer] });
              }}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add Stratum</span>
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          {data.strata.map((st) => (
            <div
              key={st.id}
              className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-start rounded-lg border border-slate-200 p-3"
            >
              <div className="sm:col-span-2 flex items-center gap-1.5">
                <span className="text-xs sm:text-sm text-slate-600">From</span>
                <input
                  type="number"
                  step="0.1"
                  inputMode="decimal"
                  value={st.fromDepth}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    persist({
                      ...data,
                      strata: data.strata.map((x) =>
                        x.id === st.id ? { ...x, fromDepth: v } : x
                      ),
                    });
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-base sm:text-sm font-mono tabular-nums"
                />
              </div>
              <div className="sm:col-span-2 flex items-center gap-1.5">
                <span className="text-xs sm:text-sm text-slate-600">To</span>
                <input
                  type="number"
                  step="0.1"
                  inputMode="decimal"
                  value={st.toDepth}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    persist({
                      ...data,
                      strata: data.strata.map((x) =>
                        x.id === st.id ? { ...x, toDepth: v } : x
                      ),
                    });
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-base sm:text-sm font-mono tabular-nums"
                />
              </div>
              <div className="col-span-2 sm:col-span-4">
                <AutoResizeTextarea
                  minHeightPx={44}
                  value={st.description}
                  onChange={(val) =>
                    persist({
                      ...data,
                      strata: data.strata.map((x) =>
                        x.id === st.id ? { ...x, description: val } : x
                      ),
                    })
                  }
                  placeholder="Soil / rock description (press Enter for new line)"
                  className="w-full rounded-lg border border-slate-300 px-3 text-base sm:text-sm"
                />
              </div>
              <div className="col-span-2 sm:col-span-3 flex items-center justify-between gap-2 text-xs sm:text-sm font-mono text-slate-600 pt-0.5">
                <span>
                  {(gl - st.fromDepth).toFixed(2)} → {(gl - st.toDepth).toFixed(2)}{' '}
                  {elevLabel}
                </span>
                <select
                  value={st.color}
                  onChange={(e) =>
                    persist({
                      ...data,
                      strata: data.strata.map((x) =>
                        x.id === st.id ? { ...x, color: e.target.value } : x
                      ),
                    })
                  }
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm font-sans"
                >
                  {STRATA_COLORS.map((c) => (
                    <option key={c.color} value={c.color}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2 sm:col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    persist({
                      ...data,
                      strata: data.strata.filter((x) => x.id !== st.id),
                    })
                  }
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50"
                  aria-label="Remove stratum"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Zoomable Installation Schematic + Export to PNG / PDF */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Installation &amp; Casing Section Schematic · {bhNameDraft}
            </h2>
            <p className="text-sm text-slate-600">
              {modeSummaryText} · Pipe sections {secLen.toFixed(1)} {unit} · GL, TOC, strata &amp; magnet positions
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Text Size Control */}
            <div className="inline-flex items-center rounded-lg border border-slate-300 bg-slate-50 px-1.5 py-0.5 gap-1">
              <span className="text-xs font-semibold text-slate-600 pl-1">Text</span>
              <button
                type="button"
                onClick={() => updateTextScale(textScale - 0.1)}
                disabled={textScale <= MIN_SCHEMATIC_TEXT_SCALE}
                aria-label="Decrease schematic text size"
                className="min-h-[34px] min-w-[30px] inline-flex items-center justify-center rounded text-sm font-bold text-slate-700 hover:bg-white disabled:opacity-40"
              >
                -
              </button>
              <span className="w-11 text-center text-xs font-mono tabular-nums font-semibold text-slate-800">
                {Math.round(textScale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => updateTextScale(textScale + 0.1)}
                disabled={textScale >= MAX_SCHEMATIC_TEXT_SCALE}
                aria-label="Increase schematic text size"
                className="min-h-[34px] min-w-[30px] inline-flex items-center justify-center rounded text-sm font-bold text-slate-700 hover:bg-white disabled:opacity-40"
              >
                +
              </button>
            </div>

            <button
              type="button"
              onClick={() => setZoom((z) => z - 0.5)}
              disabled={zoom <= MIN_SCHEMATIC_ZOOM}
              aria-label="Zoom out schematic"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <input
              type="range"
              min={MIN_SCHEMATIC_ZOOM}
              max={MAX_SCHEMATIC_ZOOM}
              step={0.25}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              aria-label="Schematic zoom level"
              className="w-28 sm:w-28 accent-sky-600 cursor-pointer"
            />
            <span className="w-12 text-center text-sm font-mono tabular-nums font-medium text-slate-700">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => z + 0.5)}
              disabled={zoom >= MAX_SCHEMATIC_ZOOM}
              aria-label="Zoom in schematic"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {zoom > 1 && (
              <button
                type="button"
                onClick={resetZoom}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportPng}
              disabled={isExporting}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ImageIcon className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>Save Picture</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExporting}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>Export PDF</span>
            </button>
          </div>
        </div>

        {/* Scrollable & Pinch-Zoomable SVG Schematic */}
        <div
          ref={viewportRef}
          data-no-swipe="true"
          style={{ touchAction: 'pan-x pan-y' }}
          className="max-h-[640px] overflow-auto rounded-md border border-slate-200 bg-white"
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full min-w-[760px] h-auto select-none"
            role="img"
            aria-label={`MagEx installation schematic for ${bhNameDraft}`}
          >
            <defs>
              {data.strata.map((st) => {
                const y1 = bglToY(st.fromDepth);
                const y2 = bglToY(st.toDepth);
                const topY = Math.min(y1, y2);
                const h = Math.max(Math.abs(y2 - y1), 2);
                return (
                  <clipPath key={`clip-${st.id}`} id={`magex-stratum-clip-${st.id}`}>
                    <rect
                      x={strataX + 2}
                      y={topY + 1}
                      width={Math.max(1, strataW - 4)}
                      height={Math.max(1, h - 2)}
                    />
                  </clipPath>
                );
              })}
            </defs>

            {/* Title Block (stacked vertically so larger text never overlaps) */}
            <rect
              x="0"
              y="0"
              width={svgWidth}
              height={titleHeaderHeight}
              fill="#F8FAFC"
            />
            <line
              x1="0"
              y1={titleHeaderHeight}
              x2={svgWidth}
              y2={titleHeaderHeight}
              stroke="#CBD5E1"
              strokeWidth="1"
            />
            <text
              x="20"
              y={titleY}
              fill="#0F172A"
              fontSize={titleFs}
              fontWeight="700"
              fontFamily="Arial, Helvetica, sans-serif"
            >
              {titleText}
            </text>
            <text
              x="20"
              y={modeSummaryLineY}
              fill="#475569"
              fontSize={metaFs}
              fontFamily="Courier New, Consolas, monospace"
            >
              {summaryFullText}
            </text>
            {w3wText && (
              <text
                x="20"
                y={w3wLineY}
                fill="#475569"
                fontSize={metaFs}
                fontWeight="600"
                fontFamily="Courier New, Consolas, monospace"
              >
                {w3wText}
              </text>
            )}
            {svgCoordLines.map((line, idx) => (
              <text
                key={line.label}
                x="20"
                y={coordsStartY + idx * coordLineStep}
                fill="#1E293B"
                fontSize={metaFs}
                fontWeight="600"
                fontFamily="Courier New, Consolas, monospace"
              >
                {line.label}: {line.value}
              </text>
            ))}

            {/* Geological Strata Column */}
            {data.strata.map((st) => {
              const y1 = bglToY(st.fromDepth);
              const y2 = bglToY(st.toDepth);
              const topY = Math.min(y1, y2);
              const h = Math.max(Math.abs(y2 - y1), 2);
              const fitted = fitStrataSvgLabels({
                fromDepth: st.fromDepth,
                toDepth: st.toDepth,
                unit,
                description: st.description,
                boxWidth: strataW,
                boxHeight: h,
                baseFontSize: strataFs,
              });
              const blockH = fitted.lines.length * fitted.lineHeight;
              const startTextY =
                topY + Math.max(fitted.fontSize + 2, (h - blockH) / 2 + fitted.fontSize * 0.85);

              return (
                <g key={st.id}>
                  <title>{`${st.description || 'Stratum'} (${st.fromDepth}-${st.toDepth}${unit})`}</title>
                  <rect
                    x={strataX}
                    y={topY}
                    width={strataW}
                    height={h}
                    fill={st.color}
                    fillOpacity="0.45"
                    stroke="#94A3B8"
                    strokeWidth="1"
                  />
                  {fitted.lines.length > 0 && (
                    <g clipPath={`url(#magex-stratum-clip-${st.id})`}>
                      <text
                        x={strataX + 6}
                        y={startTextY}
                        fill="#1E293B"
                        fontSize={fitted.fontSize}
                        fontWeight="500"
                        fontFamily="Arial, Helvetica, sans-serif"
                      >
                        {fitted.lines.map((line, lIdx) => (
                          <tspan
                            key={lIdx}
                            x={strataX + 6}
                            dy={lIdx === 0 ? 0 : fitted.lineHeight}
                          >
                            {line}
                          </tspan>
                        ))}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Borehole Excavation Wall */}
            <rect
              x={bhX}
              y={glY}
              width={bhW}
              height={Math.max(bhEndY - glY, 10)}
              fill="#F1F5F9"
              stroke="#64748B"
              strokeWidth="1.2"
              strokeDasharray="4 2"
            />

            {/* Ground Level Line + Green Text cleanly in the left gutter */}
            <line
              x1={strataX}
              y1={glY}
              x2={svgWidth - 20}
              y2={glY}
              stroke="#059669"
              strokeWidth="1.8"
            />
            <text
              x={glTextX}
              y={glY - 7}
              textAnchor="end"
              fill="#065F46"
              fontSize={glFs}
              fontWeight="700"
              fontFamily="Courier New, Consolas, monospace"
            >
              {glLabelText}
            </text>

            {/* Casing Pipe (TOC to Bottom of Casing) */}
            <rect
              x={casingX}
              y={tocY}
              width="20"
              height={Math.max(casingEndY - tocY, 10)}
              fill="#FFFFFF"
              stroke="#0F172A"
              strokeWidth="1.8"
            />

            {/* Pipe Section Couplings with left-gutter de-collided callouts */}
            {pipeJointNodes.map((pj) => (
              <g key={pj.sectionNumber}>
                <rect
                  x={couplingX}
                  y={pj.trueY - 2.5}
                  width="26"
                  height="5"
                  fill="#334155"
                  rx="1"
                />
                <polyline
                  points={`${bhX + 12},${pj.trueY} ${bhX + 2},${pj.displayY} ${bhX - 6},${pj.displayY}`}
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth="1"
                />
                <text
                  x={jointTextX}
                  y={pj.displayY + Math.round(jointFs * 0.35)}
                  textAnchor="end"
                  fill="#475569"
                  fontSize={jointFs}
                  fontFamily="Courier New, Consolas, monospace"
                >
                  Joint #{pj.sectionNumber} ({pj.depthBgl.toFixed(1)}{unit})
                </text>
              </g>
            ))}

            {/* Mode-Specific Dimension Rail / Spacing Brackets */}
            {data.planningMode === 'from_base' && (
              <g>
                <line
                  x1={dimRailX}
                  y1={casingEndY}
                  x2={dimRailX}
                  y2={Math.min(
                    ...resolvedMarkers
                      .filter((m): m is ResolvedMarker & { depthBgl: number } => m.depthBgl !== null)
                      .map((m) => bglToY(m.depthBgl)),
                    casingEndY
                  )}
                  stroke="#0284C7"
                  strokeWidth="1.5"
                />
                {resolvedMarkers
                  .filter((m): m is ResolvedMarker & { depthBgl: number } => m.depthBgl !== null)
                  .map((m) => {
                    const py = bglToY(m.depthBgl);
                    return (
                      <g key={`base-tick-${m.id}`}>
                        <line
                          x1={dimTickX1}
                          y1={py}
                          x2={dimTickX2}
                          y2={py}
                          stroke="#0284C7"
                          strokeWidth="1.2"
                        />
                        <text
                          x={dimTextX}
                          y={py - 3}
                          fill="#0369A1"
                          fontSize={bracketFs}
                          fontWeight="700"
                          fontFamily="Courier New, Consolas, monospace"
                        >
                          +{m.spacingFromCasingBottom?.toFixed(2)}{unit}
                        </text>
                      </g>
                    );
                  })}
              </g>
            )}

            {data.planningMode === 'between_points' && (
              <g>
                {resolvedMarkers
                  .filter(
                    (m): m is ResolvedMarker & { depthBgl: number; prevDepthBgl: number } =>
                      m.depthBgl !== null && m.prevDepthBgl !== null && m.stepFromPrev !== null
                  )
                  .map((m) => {
                    const yTop = bglToY(m.depthBgl);
                    const yBot = bglToY(m.prevDepthBgl);
                    const midY = (yTop + yBot) / 2;
                    return (
                      <g key={`step-bracket-${m.id}`}>
                        <line
                          x1={dimRailX}
                          y1={yTop + 2}
                          x2={dimRailX}
                          y2={yBot - 2}
                          stroke="#0F766E"
                          strokeWidth="1.5"
                        />
                        <line
                          x1={dimTickX1}
                          y1={yTop + 2}
                          x2={dimTickX2}
                          y2={yTop + 2}
                          stroke="#0F766E"
                          strokeWidth="1.3"
                        />
                        <line
                          x1={dimTickX1}
                          y1={yBot - 2}
                          x2={dimTickX2}
                          y2={yBot - 2}
                          stroke="#0F766E"
                          strokeWidth="1.3"
                        />
                        {Math.abs(yBot - yTop) >= 14 && (
                          <text
                            x={dimTextX}
                            y={midY + Math.round(bracketFs * 0.35)}
                            fill="#0F766E"
                            fontSize={bracketFs}
                            fontWeight="700"
                            fontFamily="Courier New, Consolas, monospace"
                          >
                            {m.stepFromPrev?.toFixed(2)}{unit}
                          </text>
                        )}
                      </g>
                    );
                  })}
              </g>
            )}

            {/* Right-hand Unified Anti-Overlap Callouts */}
            {rightNodes.map((pt) => {
              const isDatum = pt.kind === 'datum';
              const isToc = pt.kind === 'toc';
              const isBottom = pt.kind === 'casing_bottom';

              return (
                <g key={pt.id}>
                  <polyline
                    points={`${leaderStart},${pt.trueY} ${calloutLeaderMidX},${pt.displayY} ${calloutLeaderEndX},${pt.displayY}`}
                    fill="none"
                    stroke={pt.color}
                    strokeWidth="1.2"
                    strokeDasharray={isToc || isBottom ? undefined : '2 2'}
                  />

                  {isToc && (
                    <line
                      x1={bhX + 10}
                      y1={pt.trueY}
                      x2={leaderStart}
                      y2={pt.trueY}
                      stroke="#0F172A"
                      strokeWidth="1.6"
                    />
                  )}
                  {isBottom && (
                    <line
                      x1={bhX + 10}
                      y1={pt.trueY}
                      x2={leaderStart}
                      y2={pt.trueY}
                      stroke="#334155"
                      strokeWidth="1.6"
                    />
                  )}
                  {isDatum && (
                    <polygon
                      points={`${bhX + 28},${pt.trueY - 7} ${bhX + 44},${pt.trueY} ${bhX + 28},${pt.trueY + 7} ${bhX + 12},${pt.trueY}`}
                      fill="#0F766E"
                    />
                  )}
                  {pt.kind === 'magnet' && (
                    <rect
                      x={bhX + 10}
                      y={pt.trueY - 5}
                      width="36"
                      height="10"
                      rx="2"
                      fill="#0284C7"
                    />
                  )}

                  <text
                    x={calloutTextX}
                    y={pt.displayY + Math.round(calloutFs * 0.35)}
                    fill={pt.color}
                    fontSize={calloutFs}
                    fontWeight="600"
                    fontFamily="Courier New, Consolas, monospace"
                  >
                    {pt.text}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Compressed Borehole Photo Records */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Installation Photo Records ({data.photos.length})
            </h2>
            <p className="text-sm text-slate-600">
              Photos are automatically compressed (~50–100 KB) so the app stays fast offline
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsCameraOpen(true)}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
              <span>Take Photo</span>
            </button>

            <label className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Choose Photos</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={(e) => handlePhotoUpload(e.target.files)}
              />
            </label>
          </div>
        </div>

        {data.photos.length === 0 ? (
          <p className="text-sm text-slate-600 py-3">
            No installation photos attached yet. Capture or upload photos of the casing head, collar concrete, or site surroundings.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.photos.map((photo) => (
              <div
                key={photo.id}
                className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50/40"
              >
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(photo)}
                  className="block w-full h-44 bg-slate-100 overflow-hidden"
                >
                  <img
                    src={photo.dataUrl}
                    alt={photo.caption || 'Borehole installation photo'}
                    className="w-full h-full object-cover"
                  />
                </button>
                <div className="p-3 space-y-2">
                  <input
                    type="text"
                    value={photo.caption || ''}
                    onChange={(e) =>
                      persist({
                        ...data,
                        photos: data.photos.map((p) =>
                          p.id === photo.id ? { ...p, caption: e.target.value } : p
                        ),
                      })
                    }
                    placeholder="Photo caption"
                    className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-base sm:text-sm"
                  />
                  <div className="flex items-center justify-between text-xs sm:text-sm font-mono text-slate-600">
                    <span>{photo.sizeKb} KB compressed</span>
                    <button
                      type="button"
                      onClick={() =>
                        persist({
                          ...data,
                          photos: data.photos.filter((p) => p.id !== photo.id),
                        })
                      }
                      className="min-h-[38px] px-2 text-rose-700 hover:underline font-sans font-semibold text-sm"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      </div>

      {/* Live Camera Capture Modal (triggers OS Camera permission cleanly) */}
      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCaptured={(res) => {
          const nextPhoto: CompressedPhoto = {
            id: crypto.randomUUID(),
            dataUrl: res.dataUrl,
            caption: res.caption || 'Field Photo',
            takenAt: new Date().toISOString(),
            sizeKb: res.sizeKb,
          };
          persist({ ...data, photos: [...data.photos, nextPhoto] });
          onNotify(`Captured & saved compressed photo (${res.sizeKb} KB)`);
        }}
      />

      {/* Lightbox Modal */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="relative max-w-3xl w-full rounded-lg bg-white p-3.5 space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-semibold text-slate-900">
                {lightboxPhoto.caption || 'Installation Photo'}
              </span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close photo preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <img
              src={lightboxPhoto.dataUrl}
              alt={lightboxPhoto.caption || 'Borehole photo'}
              className="w-full max-h-[75vh] object-contain rounded bg-slate-100"
            />
          </div>
        </div>
      )}

      {is3dStrataOpen && (
        <StrataBlock3DModal
          open={is3dStrataOpen}
          onClose={() => setIs3dStrataOpen(false)}
          title={borehole.name}
          projectName={project.name}
          boreholeType="magex"
          unit={unit}
          boreholeDepth={data.boreholeDepth}
          casingBottomDepth={data.casingBottomDepth}
          tocStickup={data.tocAboveGl}
          groundLevelMaod={data.groundLevelMaod}
          sectionLength={data.sectionLength}
          boreholeDiameterMm={data.groutMix?.boreholeDiameterMm ?? null}
          casingOuterDiameterMm={data.groutMix?.casingOuterDiameterMm ?? null}
          strata={data.strata}
          markers={(() => {
            const list: StrataBlockMarker[] = [];
            if (typeof data.datumDepthBgl === 'number' && Number.isFinite(data.datumDepthBgl)) {
              list.push({
                id: 'datum',
                label: 'Datum',
                depth: data.datumDepthBgl,
                kind: 'datum',
              });
            }
            for (const m of data.magnets) {
              if (typeof m.depthBgl === 'number' && Number.isFinite(m.depthBgl)) {
                list.push({
                  id: m.id,
                  label: m.label,
                  depth: m.depthBgl,
                  kind: 'magnet',
                });
              }
            }
            return list;
          })()}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

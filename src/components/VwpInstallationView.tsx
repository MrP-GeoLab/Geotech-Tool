import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Beaker,
  Camera,
  Check,
  ClipboardList,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  FileUp,
  Image as ImageIcon,
  Layers,
  MapPin,
  Plus,
  Radio,
  RotateCcw,
  ScanLine,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Borehole,
  CompressedPhoto,
  CoordinateMode,
  InstallationSubView,
  Project,
  StrataLayer,
  VwpDepthInputMode,
  VwpInstallationData,
  VwpInstallationType,
  VwpReadingPoint,
  VwpSensorEntry,
} from '../types/extensometer';
import {
  computeGroutSummary,
  computeVwpHeadMh2o,
  createDefaultGroutMixConfig,
  digitsToHz,
  fitStrataSvgLabels,
  formatDateTimeShort,
  formatFullDecimalDigits,
  hzToDigits,
  kpaFactorToMh2o,
  loadSchematicTextScale,
  MAX_SCHEMATIC_TEXT_SCALE,
  MIN_SCHEMATIC_TEXT_SCALE,
  parseScientificNumber,
  resolveVwpInitialReading,
  resolveVwpInstallationType,
  resolveVwpZoneInterval,
  roundPrecision,
  saveSchematicTextScale,
  thermistorOhmsToCelsius,
  toLocalDateTimeInputValue,
} from '../utils/calculations';
import {
  StrataBlock3DModal,
  StrataBlockMarker,
  StrataBlockZone,
} from './StrataBlock3DModal';
import { exportVwpInstallationToExcel } from '../utils/excel';
import { compressImageFile } from '../utils/photoCompression';
import {
  exportSchematicAsPdf,
  exportSvgAsPng,
  exportVwpInstallationReportPdf,
  VwpReportElevationRow,
  VwpReportSensorRow,
} from '../utils/schematicExport';
import { parseVwpCalibrationPdfFile } from '../utils/vwpCalibrationPdf';
import {
  MAX_SCHEMATIC_ZOOM,
  MIN_SCHEMATIC_ZOOM,
  usePinchZoom,
} from '../hooks/usePinchZoom';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { CameraCaptureModal } from './CameraCaptureModal';
import { DecimalInput } from './DecimalInput';
import { MagExGroutDiaryPanel } from './MagExGroutDiaryPanel';
import { VwReaderScanModal, VwReaderScanResult } from './VwReaderScanModal';

interface VwpInstallationViewProps {
  project: Project;
  borehole: Borehole;
  activeSubTab: InstallationSubView;
  onSelectSubTab: (tab: InstallationSubView) => void;
  onSaveVwpInstallation: (
    boreholeId: string,
    data: VwpInstallationData,
    updatedBoreholeName?: string
  ) => void;
  onNotify: (message: string) => void;
  focusSensorId?: string | null;
  focusNonce?: number;
}

const STRATA_COLORS = [
  { label: 'Topsoil / Made Ground', color: '#D6C7B2' },
  { label: 'Clay / Cohesive', color: '#B5A68E' },
  { label: 'Sand / Gravel', color: '#E8D6A4' },
  { label: 'Silt / Alluvium', color: '#C5CED4' },
  { label: 'Bedrock / Mudstone', color: '#94A3B8' },
];

export function createEmptyVwpSensor(index: number): VwpSensorEntry {
  const num = String(index + 1).padStart(2, '0');
  return {
    id: crypto.randomUUID(),
    label: `VWP-${num}`,
    installationType: 'fully_grouted',
    tipDepthBgl: null,
    tipElevationMaod: null,
    sandFromDepth: null,
    sandToDepth: null,
    sandFromMaod: null,
    sandToMaod: null,
    bentoniteAboveEnabled: false,
    bentoniteAboveFromDepth: null,
    bentoniteAboveToDepth: null,
    bentoniteAboveFromMaod: null,
    bentoniteAboveToMaod: null,
    bentoniteBelowEnabled: false,
    bentoniteBelowFromDepth: null,
    bentoniteBelowToDepth: null,
    bentoniteBelowFromMaod: null,
    bentoniteBelowToMaod: null,
    calibration: {
      serialNumber: '',
      model: '',
      linearFactorKpa: null,
      linearFactorMh2o: null,
      calibrationZeroDigits: null,
      calibrationTempC: null,
    },
    airBaseReading: { hz: null, digits: null },
    bucketBaseReading: { hz: null, digits: null },
    installedReading: { hz: null, digits: null },
    referenceBaseMode: 'bucket',
    nodeSerialNumber: '',
    nodeChannelNumber: '',
    gatewaySerialNumber: '',
  };
}

function createDefaultVwpInstallation(borehole: Borehole): VwpInstallationData {
  if (borehole.vwpInstallation) {
    return {
      ...borehole.vwpInstallation,
      depthInputMode: borehole.vwpInstallation.depthInputMode ?? 'bgl',
      boreholeBaseMaod: borehole.vwpInstallation.boreholeBaseMaod ?? null,
      coordinateMode: borehole.vwpInstallation.coordinateMode || 'en',
      easting: borehole.vwpInstallation.easting ?? '',
      northing: borehole.vwpInstallation.northing ?? '',
      latitude: borehole.vwpInstallation.latitude ?? '',
      longitude: borehole.vwpInstallation.longitude ?? '',
      sensors:
        borehole.vwpInstallation.sensors.length > 0
          ? borehole.vwpInstallation.sensors
          : [createEmptyVwpSensor(0)],
      strata: borehole.vwpInstallation.strata ?? [],
      photos: borehole.vwpInstallation.photos ?? [],
      groutMix:
        borehole.vwpInstallation.groutMix ?? {
          ...createDefaultGroutMixConfig(),
          casingOuterDiameterMm: 25,
        },
      siteDiary: borehole.vwpInstallation.siteDiary ?? [],
    };
  }

  return {
    installationDate: toLocalDateTimeInputValue(),
    boreholeDepth: 20,
    boreholeBaseMaod: 30,
    groundLevelMaod: 50,
    tocAboveGl: 0.25,
    casingBottomDepth: null,
    depthInputMode: 'bgl',
    coordinateMode: 'en',
    easting: '',
    northing: '',
    latitude: '',
    longitude: '',
    what3words: '',
    sensors: [createEmptyVwpSensor(0)],
    strata: [
      {
        id: crypto.randomUUID(),
        fromDepth: 0,
        toDepth: 3.0,
        description: 'Made Ground',
        color: '#D6C7B2',
      },
      {
        id: crypto.randomUUID(),
        fromDepth: 3.0,
        toDepth: 12.0,
        description: 'Firm to Stiff Clay',
        color: '#B5A68E',
      },
      {
        id: crypto.randomUUID(),
        fromDepth: 12.0,
        toDepth: 20.0,
        description: 'Weathered Mudstone',
        color: '#94A3B8',
      },
    ],
    photos: [],
    groutMix: {
      ...createDefaultGroutMixConfig(),
      casingOuterDiameterMm: 25,
    },
    siteDiary: [],
    notes: '',
  };
}

interface ScientificFactorInputProps {
  label: string;
  unitSuffix: string;
  value: number | null;
  placeholder: string;
  onCommit: (num: number | null) => void;
}

function ScientificFactorInput({
  label,
  unitSuffix,
  value,
  placeholder,
  onCommit,
}: ScientificFactorInputProps) {
  const [draft, setDraft] = useState<string>(() =>
    formatFullDecimalDigits(value, 10)
  );
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setDraft(formatFullDecimalDigits(value, 10));
    }
  }, [value, isFocused]);

  const parsedPreview = parseScientificNumber(draft);
  const fullDigitsPreview =
    parsedPreview !== null ? formatFullDecimalDigits(parsedPreview, 10) : '';

  return (
    <div>
      <label className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
        {label}
      </label>
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        onFocus={() => setIsFocused(true)}
        onChange={(e) => {
          const nextRaw = e.target.value;
          setDraft(nextRaw);
          if (nextRaw.trim() === '') {
            onCommit(null);
            return;
          }
          // Only commit while typing if it doesn't end in an incomplete exponent like "-1.03E-"
          if (!/[eE][+-]?$/.test(nextRaw.trim()) && !/10\^?[+-]?$/.test(nextRaw.trim())) {
            const parsed = parseScientificNumber(nextRaw);
            if (parsed !== null) {
              onCommit(parsed);
            }
          }
        }}
        onBlur={() => {
          setIsFocused(false);
          if (draft.trim() === '') {
            onCommit(null);
            setDraft('');
            return;
          }
          const parsed = parseScientificNumber(draft);
          if (parsed !== null) {
            onCommit(parsed);
            setDraft(formatFullDecimalDigits(parsed, 10));
          } else {
            setDraft(formatFullDecimalDigits(value, 10));
          }
        }}
        placeholder={placeholder}
        className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none"
      />
      <p className="mt-1 text-[11px] font-mono text-slate-500">
        {fullDigitsPreview
          ? `Full digits: ${fullDigitsPreview} ${unitSuffix}`
          : `Accepts decimal or scientific (e.g. -1.03095E-1)`}
      </p>
    </div>
  );
}

interface ReadingPairBoxProps {
  title: string;
  subtitle: string;
  point: VwpReadingPoint;
  accentClass?: string;
  onChange: (next: VwpReadingPoint) => void;
  onAttachPhoto?: (dataUrl: string, sizeKb: number, caption: string) => void;
  onNotify?: (message: string) => void;
}

function ReadingPairBox({
  title,
  subtitle,
  point,
  accentClass = 'border-slate-200 bg-slate-50/70',
  onChange,
  onAttachPhoto,
  onNotify,
}: ReadingPairBoxProps) {
  const [scanOpen, setScanOpen] = useState(false);
  const tempUnit = point.thermistorInputUnit ?? 'C';
  const [hzDraft, setHzDraft] = useState(() =>
    point.hz !== null && point.hz !== undefined ? String(point.hz) : ''
  );
  const [digitsDraft, setDigitsDraft] = useState(() =>
    point.digits !== null && point.digits !== undefined ? String(point.digits) : ''
  );
  const [tempDraft, setTempDraft] = useState(() => {
    const srcVal =
      (point.thermistorInputUnit ?? 'C') === 'ohms'
        ? point.thermistorOhms
        : point.temperatureC;
    return srcVal !== null && srcVal !== undefined ? String(srcVal) : '';
  });
  const [editingField, setEditingField] = useState<'hz' | 'digits' | 'temp' | null>(null);

  useEffect(() => {
    if (editingField !== 'hz') {
      setHzDraft(
        point.hz !== null && point.hz !== undefined ? String(point.hz) : ''
      );
    }
    if (editingField !== 'digits') {
      setDigitsDraft(
        point.digits !== null && point.digits !== undefined ? String(point.digits) : ''
      );
    }
    if (editingField !== 'temp') {
      const srcVal = tempUnit === 'ohms' ? point.thermistorOhms : point.temperatureC;
      setTempDraft(
        srcVal !== null && srcVal !== undefined ? String(srcVal) : ''
      );
    }
  }, [
    point.hz,
    point.digits,
    point.temperatureC,
    point.thermistorOhms,
    tempUnit,
    editingField,
  ]);

  const handleApplyScan = (res: VwReaderScanResult) => {
    const nextDigits =
      res.digits !== null
        ? res.digits
        : res.frequencyHz !== null
          ? hzToDigits(res.frequencyHz)
          : point.digits;
    const nextHz =
      res.frequencyHz !== null
        ? res.frequencyHz
        : res.digits !== null
          ? digitsToHz(res.digits)
          : point.hz;

    let nextTempUnit = point.thermistorInputUnit ?? 'C';
    let nextTempC = point.temperatureC;
    let nextOhms = point.thermistorOhms;

    if (res.thermistorOhms !== null && (tempUnit === 'ohms' || res.temperatureC === null)) {
      nextTempUnit = 'ohms';
      nextOhms = res.thermistorOhms;
      nextTempC = res.temperatureC ?? thermistorOhmsToCelsius(res.thermistorOhms);
    } else if (res.temperatureC !== null) {
      nextTempUnit = 'C';
      nextTempC = res.temperatureC;
      nextOhms = res.thermistorOhms ?? null;
    }

    setEditingField(null);
    onChange({
      ...point,
      digits: nextDigits ?? null,
      hz: nextHz ?? null,
      temperatureC: nextTempC ?? null,
      thermistorOhms: nextOhms ?? null,
      thermistorInputUnit: nextTempUnit,
      timestamp: point.timestamp || toLocalDateTimeInputValue(),
    });

    if (res.attachPhoto && res.photoDataUrl && onAttachPhoto) {
      onAttachPhoto(res.photoDataUrl, res.photoSizeKb, `VW Reader – ${title}`);
    }
    onNotify?.(`Applied scanned readings to ${title}. Edit any field if needed.`);
  };

  return (
    <div className={`rounded-lg border p-3.5 space-y-3 ${accentClass}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900">{title}</div>
          <div className="text-xs text-slate-500">{subtitle}</div>
        </div>
        <button
          type="button"
          onClick={() => setScanOpen(true)}
          className="shrink-0 min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-2.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-50"
          title={`Scan VW reader photo for ${title}`}
        >
          <ScanLine className="w-3.5 h-3.5" />
          <span>Scan Photo</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Digits (Hz² × 10⁻³)
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={digitsDraft}
            onFocus={() => setEditingField('digits')}
            onBlur={() => {
              setEditingField(null);
              const parsed = parseScientificNumber(digitsDraft);
              if (digitsDraft.trim() === '') {
                setDigitsDraft('');
                return;
              }
              if (parsed !== null && parsed >= 0) {
                setDigitsDraft(String(parsed));
              } else {
                setDigitsDraft(
                  point.digits !== null && point.digits !== undefined
                    ? String(point.digits)
                    : ''
                );
              }
            }}
            onChange={(e) => {
              const raw = e.target.value;
              setDigitsDraft(raw);
              if (raw.trim() === '') {
                onChange({ ...point, digits: null, hz: null });
                return;
              }
              const parsed = parseScientificNumber(raw);
              if (parsed !== null && Number.isFinite(parsed) && parsed >= 0) {
                onChange({
                  ...point,
                  digits: parsed,
                  hz: digitsToHz(parsed),
                });
              }
            }}
            placeholder="e.g. 8865.03"
            className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base sm:text-sm font-mono font-semibold tabular-nums text-slate-900"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Frequency (Hz)
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={hzDraft}
            onFocus={() => setEditingField('hz')}
            onBlur={() => {
              setEditingField(null);
              const parsed = parseScientificNumber(hzDraft);
              if (hzDraft.trim() === '') {
                setHzDraft('');
                return;
              }
              if (parsed !== null && parsed >= 0) {
                setHzDraft(String(parsed));
              } else {
                setHzDraft(
                  point.hz !== null && point.hz !== undefined ? String(point.hz) : ''
                );
              }
            }}
            onChange={(e) => {
              const raw = e.target.value;
              setHzDraft(raw);
              if (raw.trim() === '') {
                onChange({ ...point, hz: null, digits: null });
                return;
              }
              const parsed = parseScientificNumber(raw);
              if (parsed !== null && Number.isFinite(parsed) && parsed >= 0) {
                onChange({
                  ...point,
                  hz: parsed,
                  digits: hzToDigits(parsed),
                });
              }
            }}
            placeholder="e.g. 2977.42"
            className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base sm:text-sm font-mono tabular-nums text-slate-900"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Reading Date &amp; Time
          </label>
          <input
            type="datetime-local"
            value={point.timestamp ?? ''}
            onChange={(e) =>
              onChange({ ...point, timestamp: e.target.value || undefined })
            }
            className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm font-mono text-slate-800"
          />
        </div>
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-xs font-medium text-slate-600">
              Thermistor Temp ({tempUnit === 'ohms' ? 'Ω' : '°C'})
            </label>
            <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  setEditingField(null);
                  onChange({
                    ...point,
                    thermistorInputUnit: 'C',
                  });
                }}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  tempUnit === 'C'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                °C
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingField(null);
                  onChange({
                    ...point,
                    thermistorInputUnit: 'ohms',
                  });
                }}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  tempUnit === 'ohms'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Ω (Ohms)
              </button>
            </div>
          </div>
          <input
            type="text"
            inputMode="decimal"
            value={tempDraft}
            onFocus={() => setEditingField('temp')}
            onBlur={() => {
              setEditingField(null);
              if (tempDraft.trim() === '') {
                setTempDraft('');
                return;
              }
              const parsed = parseScientificNumber(tempDraft);
              if (
                parsed !== null &&
                (tempUnit === 'C' || parsed >= 0)
              ) {
                setTempDraft(String(parsed));
              } else {
                const fallback =
                  tempUnit === 'ohms' ? point.thermistorOhms : point.temperatureC;
                setTempDraft(
                  fallback !== null && fallback !== undefined ? String(fallback) : ''
                );
              }
            }}
            onChange={(e) => {
              const raw = e.target.value;
              setTempDraft(raw);
              if (raw.trim() === '') {
                onChange({
                  ...point,
                  temperatureC: null,
                  ...(tempUnit === 'ohms' ? { thermistorOhms: null } : {}),
                });
                return;
              }
              const parsed = parseScientificNumber(raw);
              if (parsed === null) return;
              if (tempUnit === 'ohms') {
                if (parsed < 0) return;
                onChange({
                  ...point,
                  thermistorInputUnit: 'ohms',
                  thermistorOhms: parsed,
                  temperatureC: thermistorOhmsToCelsius(parsed),
                });
              } else {
                onChange({
                  ...point,
                  thermistorInputUnit: 'C',
                  thermistorOhms: null,
                  temperatureC: parsed,
                });
              }
            }}
            placeholder={tempUnit === 'ohms' ? 'e.g. 3000' : 'Optional (°C)'}
            className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm font-mono tabular-nums text-slate-800"
          />
          {tempUnit === 'ohms' && (
            <p className="mt-1 text-[11px] font-mono text-sky-800">
              {point.temperatureC !== null && point.temperatureC !== undefined
                ? `= ${point.temperatureC.toFixed(2)} °C`
                : 'Enter resistance in Ω to calculate °C'}
            </p>
          )}
        </div>
      </div>

      <VwReaderScanModal
        isOpen={scanOpen}
        onClose={() => setScanOpen(false)}
        title={`Scan VW Reader — ${title}`}
        subtitle="Take or upload a photo of the VW reader display to fill Digits (B units), Hz, and Temperature. All values stay editable."
        allowAttachPhoto={Boolean(onAttachPhoto)}
        onApply={handleApplyScan}
      />
    </div>
  );
}

export function VwpInstallationView({
  project,
  borehole,
  activeSubTab,
  onSelectSubTab,
  onSaveVwpInstallation,
  onNotify,
  focusSensorId,
  focusNonce,
}: VwpInstallationViewProps) {
  const unit = project.unit;
  const elevLabel = unit === 'm' ? 'mAOD' : 'ftAOD';
  const bglLabel = unit === 'm' ? 'mBGL' : 'ftBGL';

  const [bhNameDraft, setBhNameDraft] = useState(borehole.name);
  const [data, setData] = useState<VwpInstallationData>(() =>
    createDefaultVwpInstallation(borehole)
  );
  const dataRef = useRef<VwpInstallationData>(data);
  dataRef.current = data;
  const [lightboxPhoto, setLightboxPhoto] = useState<CompressedPhoto | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [is3dStrataOpen, setIs3dStrataOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [pdfParseStatus, setPdfParseStatus] = useState<
    Record<string, { loading: boolean; message?: string; isError?: boolean }>
  >({});
  const [expandedSnippets, setExpandedSnippets] = useState<Record<string, boolean>>({});
  const [highlightedSensorId, setHighlightedSensorId] = useState<string | null>(null);

  useEffect(() => {
    if (!focusSensorId) return;
    if (!dataRef.current.sensors.some((s) => s.id === focusSensorId)) return;
    setHighlightedSensorId(focusSensorId);
    const scrollTimer = window.setTimeout(() => {
      const el = document.getElementById(`vwp-sensor-${focusSensorId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 120);
    const clearTimer = window.setTimeout(() => {
      setHighlightedSensorId((cur) => (cur === focusSensorId ? null : cur));
    }, 2800);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [focusSensorId, focusNonce]);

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
    const initial = createDefaultVwpInstallation(borehole);
    dataRef.current = initial;
    setBhNameDraft(borehole.name);
    setData(initial);
  }, [borehole.id]);

  const persist = (nextData: VwpInstallationData, nameOverride?: string) => {
    const stamped: VwpInstallationData = {
      ...nextData,
      updatedAt: new Date().toISOString(),
    };
    dataRef.current = stamped;
    setData(stamped);
    const trimmedName = (nameOverride ?? bhNameDraft).trim();
    onSaveVwpInstallation(
      borehole.id,
      stamped,
      trimmedName && trimmedName !== borehole.name ? trimmedName : undefined
    );
  };

  const updateSensor = (sensorId: string, updater: (s: VwpSensorEntry) => VwpSensorEntry) => {
    const curData = dataRef.current;
    const nextSensors = curData.sensors.map((s) =>
      s.id === sensorId ? updater(s) : s
    );
    persist({ ...curData, sensors: nextSensors });
  };

  const handleUploadCalibrationPdf = async (
    sensorId: string,
    file: File | null | undefined
  ) => {
    if (!file) return;
    setPdfParseStatus((prev) => ({
      ...prev,
      [sensorId]: { loading: true, message: 'Reading PDF calibration certificate...' },
    }));

    const parsed = await parseVwpCalibrationPdfFile(file);
    if (parsed.error) {
      setPdfParseStatus((prev) => ({
        ...prev,
        [sensorId]: { loading: false, message: parsed.error, isError: true },
      }));
      onNotify(parsed.error);
      return;
    }

    updateSensor(sensorId, (s) => ({
      ...s,
      calibration: {
        ...s.calibration,
        serialNumber: parsed.serialNumber ?? s.calibration.serialNumber,
        model: parsed.model ?? s.calibration.model,
        linearFactorKpa: parsed.linearFactorKpa ?? s.calibration.linearFactorKpa,
        linearFactorMh2o: parsed.linearFactorMh2o ?? s.calibration.linearFactorMh2o,
        calibrationZeroDigits:
          parsed.calibrationZeroDigits ?? s.calibration.calibrationZeroDigits,
        calibrationTempC:
          parsed.calibrationTempC ?? s.calibration.calibrationTempC,
        certificateFileName: parsed.fileName,
        extractedSnippet: parsed.rawTextPreview || undefined,
      },
    }));

    const foundParts: string[] = [];
    if (parsed.serialNumber) foundParts.push(`S/N ${parsed.serialNumber}`);
    if (parsed.linearFactorKpa !== null) {
      foundParts.push(
        `K = ${formatFullDecimalDigits(parsed.linearFactorKpa, 8)} kPa/digit`
      );
    }
    if (parsed.linearFactorMh2o !== null) {
      foundParts.push(
        `${formatFullDecimalDigits(parsed.linearFactorMh2o, 10)} mH2O/digit${
          parsed.mh2oDerivedFromKpa ? ' (from K)' : ''
        }`
      );
    }
    if (parsed.calibrationZeroDigits !== null) {
      foundParts.push(`Zero (0 PSI/kPa Avg) = ${parsed.calibrationZeroDigits.toFixed(2)} dig`);
    }

    const msg =
      parsed.warning ||
      (foundParts.length > 0
        ? `Extracted from ${parsed.fileName}: ${foundParts.join(' · ')}`
        : `Attached ${parsed.fileName}`);

    setPdfParseStatus((prev) => ({
      ...prev,
      [sensorId]: {
        loading: false,
        message: msg,
        isError: !parsed.ok,
      },
    }));
    onNotify(msg);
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
        `Added ${added.length} compressed photo${added.length > 1 ? 's' : ''}`
      );
    }
  };

  // Depth mode (mBGL vs mAOD) and Elevation/Spacing Geometry
  const depthMode: VwpDepthInputMode = data.depthInputMode ?? 'bgl';
  const hasGl =
    data.groundLevelMaod !== null &&
    data.groundLevelMaod !== undefined &&
    Number.isFinite(data.groundLevelMaod);
  const glVal = hasGl ? (data.groundLevelMaod as number) : null;
  const gl = glVal ?? 0;
  const tocStickup = data.tocAboveGl ?? 0;
  const tocMaod = roundPrecision(gl + tocStickup, 3);
  const tocBglDisplay =
    Math.abs(tocStickup) < 0.0005 ? '0.000' : (-tocStickup).toFixed(3);

  const effectiveBoreholeDepth =
    data.boreholeDepth !== null && data.boreholeDepth !== undefined
      ? data.boreholeDepth
      : depthMode === 'maod' &&
          glVal !== null &&
          data.boreholeBaseMaod !== null &&
          data.boreholeBaseMaod !== undefined
        ? roundPrecision(Math.max(0, glVal - data.boreholeBaseMaod), 3)
        : null;

  const baseDepthBgl = data.casingBottomDepth ?? effectiveBoreholeDepth;

  const switchDepthInputMode = (nextMode: VwpDepthInputMode) => {
    const cur = dataRef.current;
    if ((cur.depthInputMode ?? 'bgl') === nextMode) return;
    const curGl =
      cur.groundLevelMaod !== null &&
      cur.groundLevelMaod !== undefined &&
      Number.isFinite(cur.groundLevelMaod)
        ? cur.groundLevelMaod
        : null;

    const bglZoneToMaod = (
      fromD: number | null | undefined,
      toD: number | null | undefined,
      fromM: number | null | undefined,
      toM: number | null | undefined
    ) => ({
      fromMaod:
        curGl !== null && fromD !== null && fromD !== undefined
          ? roundPrecision(curGl - fromD, 3)
          : fromM ?? null,
      toMaod:
        curGl !== null && toD !== null && toD !== undefined
          ? roundPrecision(curGl - toD, 3)
          : toM ?? null,
    });

    const maodZoneToBgl = (
      fromD: number | null | undefined,
      toD: number | null | undefined,
      fromM: number | null | undefined,
      toM: number | null | undefined
    ) => {
      const fBgl =
        curGl !== null && fromM !== null && fromM !== undefined
          ? roundPrecision(Math.max(0, curGl - fromM), 3)
          : fromD ?? null;
      const tBgl =
        curGl !== null && toM !== null && toM !== undefined
          ? roundPrecision(Math.max(0, curGl - toM), 3)
          : toD ?? null;
      return fBgl !== null && tBgl !== null
        ? { fromDepth: Math.min(fBgl, tBgl), toDepth: Math.max(fBgl, tBgl) }
        : { fromDepth: fBgl, toDepth: tBgl };
    };

    if (nextMode === 'maod') {
      const nextBaseMaod =
        curGl !== null && cur.boreholeDepth !== null && cur.boreholeDepth !== undefined
          ? roundPrecision(curGl - cur.boreholeDepth, 3)
          : cur.boreholeBaseMaod ?? null;
      const nextSensors = cur.sensors.map((s) => {
        const sandM = bglZoneToMaod(
          s.sandFromDepth,
          s.sandToDepth,
          s.sandFromMaod,
          s.sandToMaod
        );
        const bentAboveM = bglZoneToMaod(
          s.bentoniteAboveFromDepth,
          s.bentoniteAboveToDepth,
          s.bentoniteAboveFromMaod,
          s.bentoniteAboveToMaod
        );
        const bentBelowM = bglZoneToMaod(
          s.bentoniteBelowFromDepth,
          s.bentoniteBelowToDepth,
          s.bentoniteBelowFromMaod,
          s.bentoniteBelowToMaod
        );
        return {
          ...s,
          tipElevationMaod:
            curGl !== null && s.tipDepthBgl !== null && s.tipDepthBgl !== undefined
              ? roundPrecision(curGl - s.tipDepthBgl, 3)
              : s.tipElevationMaod ?? null,
          sandFromMaod: sandM.fromMaod,
          sandToMaod: sandM.toMaod,
          bentoniteAboveFromMaod: bentAboveM.fromMaod,
          bentoniteAboveToMaod: bentAboveM.toMaod,
          bentoniteBelowFromMaod: bentBelowM.fromMaod,
          bentoniteBelowToMaod: bentBelowM.toMaod,
        };
      });
      persist({
        ...cur,
        depthInputMode: 'maod',
        boreholeBaseMaod: nextBaseMaod,
        sensors: nextSensors,
      });
    } else {
      const nextBhDepth =
        curGl !== null &&
        cur.boreholeBaseMaod !== null &&
        cur.boreholeBaseMaod !== undefined
          ? roundPrecision(Math.max(0, curGl - cur.boreholeBaseMaod), 3)
          : cur.boreholeDepth;
      const nextSensors = cur.sensors.map((s) => {
        const nextTip =
          curGl !== null &&
          s.tipElevationMaod !== null &&
          s.tipElevationMaod !== undefined
            ? roundPrecision(Math.max(0, curGl - s.tipElevationMaod), 3)
            : s.tipDepthBgl;
        const sandB = maodZoneToBgl(
          s.sandFromDepth,
          s.sandToDepth,
          s.sandFromMaod,
          s.sandToMaod
        );
        const bentAboveB = maodZoneToBgl(
          s.bentoniteAboveFromDepth,
          s.bentoniteAboveToDepth,
          s.bentoniteAboveFromMaod,
          s.bentoniteAboveToMaod
        );
        const bentBelowB = maodZoneToBgl(
          s.bentoniteBelowFromDepth,
          s.bentoniteBelowToDepth,
          s.bentoniteBelowFromMaod,
          s.bentoniteBelowToMaod
        );
        return {
          ...s,
          tipDepthBgl: nextTip,
          sandFromDepth: sandB.fromDepth,
          sandToDepth: sandB.toDepth,
          bentoniteAboveFromDepth: bentAboveB.fromDepth,
          bentoniteAboveToDepth: bentAboveB.toDepth,
          bentoniteBelowFromDepth: bentBelowB.fromDepth,
          bentoniteBelowToDepth: bentBelowB.toDepth,
        };
      });
      persist({
        ...cur,
        depthInputMode: 'bgl',
        boreholeDepth: nextBhDepth,
        sensors: nextSensors,
      });
    }
  };

  const handleGroundLevelChange = (nextGl: number | null) => {
    const cur = dataRef.current;
    const mode = cur.depthInputMode ?? 'bgl';
    const oldGl =
      cur.groundLevelMaod !== null &&
      cur.groundLevelMaod !== undefined &&
      Number.isFinite(cur.groundLevelMaod)
        ? cur.groundLevelMaod
        : null;

    if (mode === 'maod') {
      const preservedBaseMaod =
        cur.boreholeBaseMaod ??
        (oldGl !== null && cur.boreholeDepth !== null
          ? roundPrecision(oldGl - cur.boreholeDepth, 3)
          : null);
      const nextBhDepth =
        nextGl !== null && preservedBaseMaod !== null
          ? roundPrecision(Math.max(0, nextGl - preservedBaseMaod), 3)
          : nextGl === null
            ? null
            : cur.boreholeDepth;

      const syncZoneFromGlMaod = (
        fromD: number | null | undefined,
        toD: number | null | undefined,
        fromM: number | null | undefined,
        toM: number | null | undefined
      ) => {
        const preservedFrom =
          fromM ??
          (oldGl !== null && fromD !== null && fromD !== undefined
            ? roundPrecision(oldGl - fromD, 3)
            : null);
        const preservedTo =
          toM ??
          (oldGl !== null && toD !== null && toD !== undefined
            ? roundPrecision(oldGl - toD, 3)
            : null);
        const dFrom =
          nextGl !== null && preservedFrom !== null
            ? roundPrecision(Math.max(0, nextGl - preservedFrom), 3)
            : nextGl === null
              ? null
              : fromD ?? null;
        const dTo =
          nextGl !== null && preservedTo !== null
            ? roundPrecision(Math.max(0, nextGl - preservedTo), 3)
            : nextGl === null
              ? null
              : toD ?? null;
        const ordered =
          dFrom !== null && dTo !== null
            ? { fromDepth: Math.min(dFrom, dTo), toDepth: Math.max(dFrom, dTo) }
            : { fromDepth: dFrom, toDepth: dTo };
        return {
          fromMaod: preservedFrom,
          toMaod: preservedTo,
          ...ordered,
        };
      };

      const nextSensors = cur.sensors.map((s) => {
        const preservedTipMaod =
          s.tipElevationMaod ??
          (oldGl !== null && s.tipDepthBgl !== null
            ? roundPrecision(oldGl - s.tipDepthBgl, 3)
            : null);
        const nextTipBgl =
          nextGl !== null && preservedTipMaod !== null
            ? roundPrecision(Math.max(0, nextGl - preservedTipMaod), 3)
            : nextGl === null
              ? null
              : s.tipDepthBgl;

        const sandZ = syncZoneFromGlMaod(
          s.sandFromDepth,
          s.sandToDepth,
          s.sandFromMaod,
          s.sandToMaod
        );
        const bentAboveZ = syncZoneFromGlMaod(
          s.bentoniteAboveFromDepth,
          s.bentoniteAboveToDepth,
          s.bentoniteAboveFromMaod,
          s.bentoniteAboveToMaod
        );
        const bentBelowZ = syncZoneFromGlMaod(
          s.bentoniteBelowFromDepth,
          s.bentoniteBelowToDepth,
          s.bentoniteBelowFromMaod,
          s.bentoniteBelowToMaod
        );

        return {
          ...s,
          tipElevationMaod: preservedTipMaod,
          tipDepthBgl: nextTipBgl,
          sandFromMaod: sandZ.fromMaod,
          sandToMaod: sandZ.toMaod,
          sandFromDepth: sandZ.fromDepth,
          sandToDepth: sandZ.toDepth,
          bentoniteAboveFromMaod: bentAboveZ.fromMaod,
          bentoniteAboveToMaod: bentAboveZ.toMaod,
          bentoniteAboveFromDepth: bentAboveZ.fromDepth,
          bentoniteAboveToDepth: bentAboveZ.toDepth,
          bentoniteBelowFromMaod: bentBelowZ.fromMaod,
          bentoniteBelowToMaod: bentBelowZ.toMaod,
          bentoniteBelowFromDepth: bentBelowZ.fromDepth,
          bentoniteBelowToDepth: bentBelowZ.toDepth,
        };
      });

      persist({
        ...cur,
        groundLevelMaod: nextGl,
        boreholeBaseMaod: preservedBaseMaod,
        boreholeDepth: nextBhDepth,
        sensors: nextSensors,
      });
    } else {
      const nextBaseMaod =
        nextGl !== null && cur.boreholeDepth !== null
          ? roundPrecision(nextGl - cur.boreholeDepth, 3)
          : null;
      const syncZoneMaod = (
        fromD: number | null | undefined,
        toD: number | null | undefined
      ) => ({
        fromMaod:
          nextGl !== null && fromD !== null && fromD !== undefined
            ? roundPrecision(nextGl - fromD, 3)
            : null,
        toMaod:
          nextGl !== null && toD !== null && toD !== undefined
            ? roundPrecision(nextGl - toD, 3)
            : null,
      });
      const nextSensors = cur.sensors.map((s) => {
        const sandM = syncZoneMaod(s.sandFromDepth, s.sandToDepth);
        const bentAboveM = syncZoneMaod(
          s.bentoniteAboveFromDepth,
          s.bentoniteAboveToDepth
        );
        const bentBelowM = syncZoneMaod(
          s.bentoniteBelowFromDepth,
          s.bentoniteBelowToDepth
        );
        return {
          ...s,
          tipElevationMaod:
            nextGl !== null && s.tipDepthBgl !== null
              ? roundPrecision(nextGl - s.tipDepthBgl, 3)
              : null,
          sandFromMaod: sandM.fromMaod,
          sandToMaod: sandM.toMaod,
          bentoniteAboveFromMaod: bentAboveM.fromMaod,
          bentoniteAboveToMaod: bentAboveM.toMaod,
          bentoniteBelowFromMaod: bentBelowM.fromMaod,
          bentoniteBelowToMaod: bentBelowM.toMaod,
        };
      });
      persist({
        ...cur,
        groundLevelMaod: nextGl,
        boreholeBaseMaod: nextBaseMaod,
        sensors: nextSensors,
      });
    }
  };

  interface ResolvedVwpSensorSpacing {
    sensor: VwpSensorEntry;
    origIndex: number;
    tipDepthBgl: number | null;
    maod: number | null;
    fromToc: number | null;
    fromBase: number | null;
    spacingFromPrev: number | null;
    prevDepthBgl: number | null;
    prevLabel: string;
    prevShortLabel: string;
  }

  const resolvedVwpSpacings: ResolvedVwpSensorSpacing[] = (() => {
    const withDepth = data.sensors.map((sensor, origIndex) => {
      const resolvedTip =
        sensor.tipDepthBgl !== null && sensor.tipDepthBgl !== undefined
          ? sensor.tipDepthBgl
          : depthMode === 'maod' &&
              glVal !== null &&
              sensor.tipElevationMaod !== null &&
              sensor.tipElevationMaod !== undefined
            ? roundPrecision(Math.max(0, glVal - sensor.tipElevationMaod), 3)
            : null;
      return { sensor, origIndex, tipDepthBgl: resolvedTip };
    });

    const placed = withDepth
      .filter(
        (x): x is { sensor: VwpSensorEntry; origIndex: number; tipDepthBgl: number } =>
          x.tipDepthBgl !== null
      )
      .sort((a, b) => {
        if (Math.abs(b.tipDepthBgl - a.tipDepthBgl) > 1e-6) {
          return b.tipDepthBgl - a.tipDepthBgl;
        }
        return a.origIndex - b.origIndex;
      });

    const unplaced = withDepth.filter((x) => x.tipDepthBgl === null);

    let prevDepth: number | null = baseDepthBgl;
    let prevLbl = 'Bottom of Casing';
    let prevShort = 'Bottom';

    const list: ResolvedVwpSensorSpacing[] = placed.map((item) => {
      const fromToc = roundPrecision(item.tipDepthBgl + tocStickup, 3);
      const fromBase =
        baseDepthBgl !== null
          ? roundPrecision(baseDepthBgl - item.tipDepthBgl, 3)
          : null;
      const spacingFromPrev =
        prevDepth !== null ? roundPrecision(prevDepth - item.tipDepthBgl, 3) : null;
      const maod =
        glVal !== null
          ? roundPrecision(glVal - item.tipDepthBgl, 3)
          : item.sensor.tipElevationMaod ?? null;

      const entry: ResolvedVwpSensorSpacing = {
        sensor: item.sensor,
        origIndex: item.origIndex,
        tipDepthBgl: item.tipDepthBgl,
        maod,
        fromToc,
        fromBase,
        spacingFromPrev,
        prevDepthBgl: prevDepth,
        prevLabel: prevLbl,
        prevShortLabel: prevShort,
      };
      prevDepth = item.tipDepthBgl;
      prevLbl = item.sensor.label || `VWP-${item.origIndex + 1}`;
      prevShort = item.sensor.label || `VWP-${item.origIndex + 1}`;
      return entry;
    });

    unplaced.forEach((item) => {
      list.push({
        sensor: item.sensor,
        origIndex: item.origIndex,
        tipDepthBgl: null,
        maod: item.sensor.tipElevationMaod ?? null,
        fromToc: null,
        fromBase: null,
        spacingFromPrev: null,
        prevDepthBgl: null,
        prevLabel: 'Bottom of Casing',
        prevShortLabel: 'Bottom',
      });
    });

    return list;
  })();

  const spacingBySensorId = new Map<string, ResolvedVwpSensorSpacing>(
    resolvedVwpSpacings.map((item) => [item.sensor.id, item])
  );

  const placedVwpSpacings = resolvedVwpSpacings.filter(
    (r): r is ResolvedVwpSensorSpacing & { tipDepthBgl: number } =>
      r.tipDepthBgl !== null
  );
  const highestPlacedSensor =
    placedVwpSpacings.length > 0
      ? placedVwpSpacings[placedVwpSpacings.length - 1]
      : null;

  const vwpElevationRows: VwpReportElevationRow[] = [
    ...(baseDepthBgl !== null
      ? [
          {
            point: 'Bottom of Casing',
            bgl: baseDepthBgl.toFixed(3),
            maod: glVal !== null ? (glVal - baseDepthBgl).toFixed(3) : '-',
            fromToc: (baseDepthBgl + tocStickup).toFixed(3),
            fromBase: '0.000',
            spacing: '-',
          },
        ]
      : []),
    ...resolvedVwpSpacings.map((r) => ({
      point: r.sensor.label,
      bgl: r.tipDepthBgl !== null ? r.tipDepthBgl.toFixed(3) : '-',
      maod: r.maod !== null ? r.maod.toFixed(3) : '-',
      fromToc: r.fromToc !== null ? r.fromToc.toFixed(3) : '-',
      fromBase: r.fromBase !== null ? r.fromBase.toFixed(3) : '-',
      spacing:
        r.spacingFromPrev !== null
          ? `+${r.spacingFromPrev.toFixed(3)} (${r.prevShortLabel})`
          : '-',
    })),
    {
      point: 'Ground Level (GL)',
      bgl: '0.000',
      maod: glVal !== null ? glVal.toFixed(3) : '-',
      fromToc: tocStickup.toFixed(3),
      fromBase: baseDepthBgl !== null ? baseDepthBgl.toFixed(3) : '-',
      spacing: highestPlacedSensor
        ? `+${highestPlacedSensor.tipDepthBgl.toFixed(3)} (${highestPlacedSensor.sensor.label})`
        : '-',
    },
    {
      point: 'Headworks / TOC',
      bgl: tocBglDisplay,
      maod: glVal !== null ? tocMaod.toFixed(3) : '-',
      fromToc: '0.000',
      fromBase:
        baseDepthBgl !== null ? (baseDepthBgl + tocStickup).toFixed(3) : '-',
      spacing: `+${tocStickup.toFixed(3)} (GL)`,
    },
  ];

  // Schematic Geometry
  const hasAnySandFilterSensor = data.sensors.some(
    (s) => resolveVwpInstallationType(s) === 'sand_filter'
  );
  const hasAnyBentoniteSeal = data.sensors.some((s) => {
    if (resolveVwpInstallationType(s) !== 'sand_filter') return false;
    const above = s.bentoniteAboveEnabled
      ? resolveVwpZoneInterval(
          s.bentoniteAboveFromDepth,
          s.bentoniteAboveToDepth,
          s.bentoniteAboveFromMaod,
          s.bentoniteAboveToMaod,
          glVal
        )
      : null;
    const below = s.bentoniteBelowEnabled
      ? resolveVwpZoneInterval(
          s.bentoniteBelowFromDepth,
          s.bentoniteBelowToDepth,
          s.bentoniteBelowFromMaod,
          s.bentoniteBelowToMaod,
          glVal
        )
      : null;
    return Boolean(
      (above && above.fromBgl !== null && above.toBgl !== null) ||
        (below && below.fromBgl !== null && below.toBgl !== null)
    );
  });

  const maxSensorDepth = Math.max(
    0,
    ...data.sensors.map((s) => {
      const sp = spacingBySensorId.get(s.id);
      if (resolveVwpInstallationType(s) !== 'sand_filter') {
        return sp?.tipDepthBgl ?? 0;
      }
      const sandZ = resolveVwpZoneInterval(
        s.sandFromDepth,
        s.sandToDepth,
        s.sandFromMaod,
        s.sandToMaod,
        glVal
      );
      const aboveZ = s.bentoniteAboveEnabled
        ? resolveVwpZoneInterval(
            s.bentoniteAboveFromDepth,
            s.bentoniteAboveToDepth,
            s.bentoniteAboveFromMaod,
            s.bentoniteAboveToMaod,
            glVal
          )
        : null;
      const belowZ = s.bentoniteBelowEnabled
        ? resolveVwpZoneInterval(
            s.bentoniteBelowFromDepth,
            s.bentoniteBelowToDepth,
            s.bentoniteBelowFromMaod,
            s.bentoniteBelowToMaod,
            glVal
          )
        : null;
      return Math.max(
        sp?.tipDepthBgl ?? 0,
        sandZ.fromBgl ?? 0,
        sandZ.toBgl ?? 0,
        aboveZ?.fromBgl ?? 0,
        aboveZ?.toBgl ?? 0,
        belowZ?.fromBgl ?? 0,
        belowZ?.toBgl ?? 0
      );
    })
  );
  const maxBglDepth = Math.max(
    baseDepthBgl ?? 0,
    maxSensorDepth,
    ...data.strata.map((s) => Math.max(s.fromDepth, s.toDepth)),
    5
  );

  const topAboveGlSpan = Math.max(tocStickup, 0.8);
  const minElevPlot = -topAboveGlSpan;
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
  const bracketFs = roundPrecision(9.8 * ts, 1);
  const calloutFs = roundPrecision(11.0 * ts, 1);
  const calloutSubFs = roundPrecision(9.8 * ts, 1);
  const legendFs = roundPrecision(10.2 * ts, 1);

  const vwpTitleText = `VWP Installation Schematic · ${bhNameDraft} (${project.name})`;
  const vwpInfoText = `Installed: ${
    data.installationDate ? formatDateTimeShort(data.installationDate) : 'Not set'
  } | Sensors: ${data.sensors.length}`;
  const vwpW3wText = data.what3words
    ? `What3Words: ///${data.what3words.replace(/^\/+/, '')}`
    : '';

  const headerTitleY = Math.ceil(22 + titleFs);
  const headerInfoY = Math.ceil(headerTitleY + metaFs * 1.55);
  const headerW3wY = Math.ceil(headerInfoY + metaFs * 1.45);
  const headerCoordsStartY = Math.ceil(
    (vwpW3wText ? headerW3wY : headerInfoY) + metaFs * 1.45
  );
  const headerCoordStep = Math.ceil(metaFs * 1.4);

  const titleHeaderHeight =
    (svgCoordLines.length > 0
      ? headerCoordsStartY + (svgCoordLines.length - 1) * headerCoordStep
      : vwpW3wText
      ? headerW3wY
      : headerInfoY) + Math.ceil(12 * ts);

  const topPad = titleHeaderHeight + Math.ceil(24 * ts);
  const legendHeight = Math.ceil(30 * Math.max(1, ts * 0.92));
  const bottomPad = legendHeight + Math.ceil(34 * Math.max(1, ts * 0.92));
  const usableHeight = Math.max(500, Math.round(460 * ts)) * zoom;

  const bglToY = (bgl: number) =>
    topPad + ((bgl - minElevPlot) / Math.max(totalDepthSpan, 1)) * usableHeight;

  const glY = bglToY(0);
  const tocY = bglToY(-tocStickup);
  const bhEndY = bglToY(baseDepthBgl ?? maxBglDepth);

  interface VwpRightCallout {
    id: string;
    kind: 'headworks' | 'sensor' | 'bh_base';
    trueY: number;
    displayY: number;
    lines: string[];
    color: string;
  }

  const rightCallouts: VwpRightCallout[] = [];
  if (tocStickup > 0) {
    rightCallouts.push({
      id: 'headworks',
      kind: 'headworks',
      trueY: tocY,
      displayY: tocY,
      lines: [
        `Headworks / Cover: +${tocStickup.toFixed(2)} ${unit}${
          glVal !== null ? ` (${tocMaod.toFixed(2)} ${elevLabel})` : ''
        }`,
      ],
      color: '#0F172A',
    });
  }

  data.sensors.forEach((s) => {
    const sp = spacingBySensorId.get(s.id);
    const tipDepth = sp?.tipDepthBgl ?? null;
    if (tipDepth === null) return;
    const init = resolveVwpInitialReading(s);
    const installedDigits =
      s.installedReading.digits ?? hzToDigits(s.installedReading.hz);
    const calc = computeVwpHeadMh2o(
      init.digits,
      installedDigits,
      s.calibration.linearFactorMh2o
    );
    const tipY = bglToY(tipDepth);
    const maodStr =
      glVal !== null ? ` | ${(glVal - tipDepth).toFixed(2)} ${elevLabel}` : '';
    const fromBaseStr =
      sp?.fromBase !== null && sp?.fromBase !== undefined
        ? ` | +${sp.fromBase.toFixed(2)} ${unit} Base`
        : '';
    const spacingStr =
      sp?.spacingFromPrev !== null && sp?.spacingFromPrev !== undefined
        ? `+${sp.spacingFromPrev.toFixed(2)} ${unit} from ${sp.prevShortLabel} | `
        : '';
    const headStr =
      calc.headMh2o !== null ? ` | Head: ${calc.headMh2o.toFixed(3)} mH2O` : '';
    const snStr = s.calibration.serialNumber
      ? `S/N ${s.calibration.serialNumber}`
      : 'No S/N';
    const nodeLabel = s.nodeSerialNumber
      ? `Node: ${s.nodeSerialNumber}${
          s.nodeChannelNumber?.trim() ? ` (Ch ${s.nodeChannelNumber.trim()})` : ''
        }`
      : s.nodeChannelNumber?.trim()
        ? `Ch: ${s.nodeChannelNumber.trim()}`
        : '';
    const nodeGwParts = [
      nodeLabel,
      s.gatewaySerialNumber ? `GW: ${s.gatewaySerialNumber}` : '',
    ].filter(Boolean);

    const installType = resolveVwpInstallationType(s);
    const isSandFilter = installType === 'sand_filter';
    const installTag = isSandFilter ? 'Sand Filter' : 'Fully Grouted';

    const zoneParts: string[] = [];
    if (isSandFilter) {
      const sandZ = resolveVwpZoneInterval(
        s.sandFromDepth,
        s.sandToDepth,
        s.sandFromMaod,
        s.sandToMaod,
        glVal
      );
      if (sandZ.fromBgl !== null && sandZ.toBgl !== null) {
        zoneParts.push(
          `Sand ${sandZ.fromBgl.toFixed(2)}-${sandZ.toBgl.toFixed(2)}${unit}`
        );
      }
      if (s.bentoniteAboveEnabled) {
        const aboveZ = resolveVwpZoneInterval(
          s.bentoniteAboveFromDepth,
          s.bentoniteAboveToDepth,
          s.bentoniteAboveFromMaod,
          s.bentoniteAboveToMaod,
          glVal
        );
        if (aboveZ.fromBgl !== null && aboveZ.toBgl !== null) {
          zoneParts.push(
            `Bent Above ${aboveZ.fromBgl.toFixed(2)}-${aboveZ.toBgl.toFixed(2)}${unit}`
          );
        }
      }
      if (s.bentoniteBelowEnabled) {
        const belowZ = resolveVwpZoneInterval(
          s.bentoniteBelowFromDepth,
          s.bentoniteBelowToDepth,
          s.bentoniteBelowFromMaod,
          s.bentoniteBelowToMaod,
          glVal
        );
        if (belowZ.fromBgl !== null && belowZ.toBgl !== null) {
          zoneParts.push(
            `Bent Below ${belowZ.fromBgl.toFixed(2)}-${belowZ.toBgl.toFixed(2)}${unit}`
          );
        }
      }
    }

    const lines = [
      `${s.label}: ${tipDepth.toFixed(2)} ${bglLabel}${maodStr}${fromBaseStr}`,
      `${spacingStr}${installTag} | ${snStr}${headStr}${
        nodeGwParts.length > 0 ? ` | ${nodeGwParts.join(' · ')}` : ''
      }`,
      ...(zoneParts.length > 0 ? [zoneParts.join(' | ')] : []),
    ];

    rightCallouts.push({
      id: s.id,
      kind: 'sensor',
      trueY: tipY,
      displayY: tipY,
      lines,
      color: '#0F766E',
    });
  });

  if (baseDepthBgl !== null) {
    rightCallouts.push({
      id: 'bh-base',
      kind: 'bh_base',
      trueY: bhEndY,
      displayY: bhEndY,
      lines: [
        `Bottom of Casing: ${baseDepthBgl.toFixed(2)} ${bglLabel}${
          glVal !== null
            ? ` | ${(glVal - baseDepthBgl).toFixed(2)} ${elevLabel}`
            : ''
        } (0.00 ${unit} Base Ref)`,
      ],
      color: '#334155',
    });
  }

  const singleCalloutGap = Math.max(22, Math.ceil(calloutFs * 1.85));
  const subLineDy = Math.ceil(calloutFs * 1.32);
  const doubleCalloutGap = Math.max(
    36,
    Math.ceil(subLineDy + calloutSubFs * 1.75)
  );
  const tripleCalloutGap = doubleCalloutGap + Math.ceil(calloutSubFs * 1.48);

  rightCallouts.sort((a, b) => a.trueY - b.trueY);
  for (let i = 1; i < rightCallouts.length; i++) {
    const prevLines = rightCallouts[i - 1].lines.length;
    const prevHeight =
      prevLines >= 3
        ? tripleCalloutGap
        : prevLines === 2
          ? doubleCalloutGap
          : singleCalloutGap;
    if (rightCallouts[i].displayY - rightCallouts[i - 1].displayY < prevHeight) {
      rightCallouts[i].displayY = rightCallouts[i - 1].displayY + prevHeight;
    }
  }

  const spacingBrackets = placedVwpSpacings.filter(
    (
      item
    ): item is ResolvedVwpSensorSpacing & {
      tipDepthBgl: number;
      prevDepthBgl: number;
      spacingFromPrev: number;
    } =>
      item.prevDepthBgl !== null && item.spacingFromPrev !== null
  );

  const strataX = 18;
  const strataW = Math.round(196 * ts);
  const glLabelText = `GL 0.00 ${bglLabel}${
    glVal !== null ? ` (${glVal.toFixed(2)} ${elevLabel})` : ''
  }`;
  const leftGutterW = Math.max(
    126,
    Math.ceil(glLabelText.length * glFs * 0.62) + 24
  );
  const bhX = strataX + strataW + leftGutterW;
  const bhW = 60;
  const glTextX = bhX - 10;

  const hasBrackets = spacingBrackets.length > 0;
  const bracketLaneW = hasBrackets
    ? Math.max(76, Math.ceil(10 * bracketFs * 0.64) + 24)
    : 0;
  const bracketBarX = bhX + bhW + 8;
  const bracketTickX1 = bhX + bhW + 2;
  const bracketTickX2 = bhX + bhW + 14;
  const bracketTextX = bhX + bhW + 18;

  const leaderStartX = hasBrackets ? bhX + bhW + bracketLaneW : bhX + bhW;
  const calloutLeaderMidX = leaderStartX + 12;
  const calloutLeaderEndX = leaderStartX + 24;
  const calloutTextX = leaderStartX + 30;

  const maxRightChars = rightCallouts.reduce(
    (maxLen, rc) =>
      Math.max(maxLen, ...rc.lines.map((l) => l.length)),
    40
  );
  const svgWidth = Math.max(
    980,
    Math.ceil(calloutTextX + maxRightChars * calloutFs * 0.62 + 30),
    Math.ceil(48 + vwpTitleText.length * titleFs * 0.56),
    Math.ceil(48 + vwpInfoText.length * metaFs * 0.62)
  );

  const lastCallout = rightCallouts[rightCallouts.length - 1];
  const maxRightY = lastCallout
    ? lastCallout.displayY + Math.max(0, lastCallout.lines.length - 1) * subLineDy + 16
    : bhEndY;
  const svgHeight = Math.max(topPad + usableHeight + bottomPad, maxRightY + bottomPad);
  const legendBoxY = svgHeight - legendHeight - 10;

  const safeFileBase = `${project.name}-${bhNameDraft}-VWP-Installation`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');

  const buildCoordPairs = (): Array<[string, string]> => {
    const pairs: Array<[string, string]> = [];
    if (coordMode === 'en' || coordMode === 'both') {
      pairs.push(['Easting (E)', eastStr || '-']);
      pairs.push(['Northing (N)', northStr || '-']);
    }
    if (coordMode === 'latlon' || coordMode === 'both') {
      pairs.push(['Latitude', latStr || '-']);
      pairs.push(['Longitude', lonStr || '-']);
    }
    return pairs;
  };

  const handleExportPng = async () => {
    if (!svgRef.current) return;
    setIsExporting(true);
    const res = await exportSvgAsPng(svgRef.current, `${safeFileBase}.png`);
    setIsExporting(false);
    onNotify(res.message);
  };

  const handleExportSchematicPdf = async () => {
    if (!svgRef.current) return;
    setIsExporting(true);
    const res = await exportSchematicAsPdf({
      svgElement: svgRef.current,
      title: `VWP Installation Schematic - ${bhNameDraft}`,
      subtitle: `Project: ${project.name} | Units: ${unit} (${bglLabel} / ${elevLabel})`,
      metadataPairs: [
        [
          'Borehole Depth',
          `${effectiveBoreholeDepth !== null ? effectiveBoreholeDepth.toFixed(3) : '-'} ${bglLabel}`,
        ],
        [
          'Ground Level',
          glVal !== null ? `${glVal.toFixed(3)} ${elevLabel}` : '-',
        ],
        ['VWP Tips Installed', String(data.sensors.length)],
      ],
      rightColumnMetadata: [
        ...buildCoordPairs(),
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
    const sensorRows: VwpReportSensorRow[] = data.sensors.map((s) => {
      const sp = spacingBySensorId.get(s.id);
      const init = resolveVwpInitialReading(s);
      const airD = s.airBaseReading.digits ?? hzToDigits(s.airBaseReading.hz);
      const airH = s.airBaseReading.hz ?? digitsToHz(airD);
      const bktD = s.bucketBaseReading.digits ?? hzToDigits(s.bucketBaseReading.hz);
      const bktH = s.bucketBaseReading.hz ?? digitsToHz(bktD);
      const insD = s.installedReading.digits ?? hzToDigits(s.installedReading.hz);
      const insH = s.installedReading.hz ?? digitsToHz(insD);

      const calc = computeVwpHeadMh2o(
        init.digits,
        insD,
        s.calibration.linearFactorMh2o
      );

      const formatPointText = (
        pt: VwpReadingPoint,
        dig: number | null,
        hz: number | null
      ) => {
        if (dig === null) return '-';
        const tempPart =
          pt.temperatureC !== null && pt.temperatureC !== undefined
            ? pt.thermistorOhms !== null && pt.thermistorOhms !== undefined
              ? `, ${pt.temperatureC.toFixed(2)}°C (${pt.thermistorOhms} Ω)`
              : `, ${pt.temperatureC.toFixed(1)}°C`
            : '';
        return `${dig.toFixed(2)} dig (${hz?.toFixed(2) ?? '-'} Hz${tempPart})`;
      };

      const tipDepthText =
        sp?.tipDepthBgl !== null && sp?.tipDepthBgl !== undefined
          ? `${sp.tipDepthBgl.toFixed(2)} ${bglLabel}${
              sp.maod !== null ? ` (${sp.maod.toFixed(2)} ${elevLabel})` : ''
            }`
          : sp?.maod !== null && sp?.maod !== undefined
            ? `${sp.maod.toFixed(2)} ${elevLabel}`
            : '-';

      const certZero = s.calibration.calibrationZeroDigits;
      const airVsCertDiff =
        certZero !== null &&
        certZero !== undefined &&
        Number.isFinite(certZero) &&
        airD !== null
          ? roundPrecision(airD - certZero, 2)
          : null;

      const formatZoneRange = (
        fromD: number | null | undefined,
        toD: number | null | undefined,
        fromM: number | null | undefined,
        toM: number | null | undefined
      ): string | undefined => {
        const z = resolveVwpZoneInterval(fromD, toD, fromM, toM, glVal);
        if (z.fromBgl !== null && z.toBgl !== null) {
          const elevPart =
            z.topElev !== null && z.bottomElev !== null
              ? ` (${z.topElev.toFixed(2)} to ${z.bottomElev.toFixed(2)} ${elevLabel})`
              : '';
          return `${z.fromBgl.toFixed(2)} - ${z.toBgl.toFixed(2)} ${bglLabel}${elevPart}`;
        }
        if (z.topElev !== null && z.bottomElev !== null) {
          return `${z.topElev.toFixed(2)} to ${z.bottomElev.toFixed(2)} ${elevLabel}`;
        }
        return undefined;
      };

      const installType = resolveVwpInstallationType(s);
      const isSandFilter = installType === 'sand_filter';

      return {
        label: s.label,
        installationTypeLabel: isSandFilter ? 'Sand Filter' : 'Fully Grouted',
        tipDepth: tipDepthText,
        filterSandRange: isSandFilter
          ? formatZoneRange(
              s.sandFromDepth,
              s.sandToDepth,
              s.sandFromMaod,
              s.sandToMaod
            )
          : undefined,
        bentoniteAboveRange:
          isSandFilter && s.bentoniteAboveEnabled
            ? formatZoneRange(
                s.bentoniteAboveFromDepth,
                s.bentoniteAboveToDepth,
                s.bentoniteAboveFromMaod,
                s.bentoniteAboveToMaod
              )
            : undefined,
        bentoniteBelowRange:
          isSandFilter && s.bentoniteBelowEnabled
            ? formatZoneRange(
                s.bentoniteBelowFromDepth,
                s.bentoniteBelowToDepth,
                s.bentoniteBelowFromMaod,
                s.bentoniteBelowToMaod
              )
            : undefined,
        serialNumber: s.calibration.serialNumber || '-',
        model: s.calibration.model || '-',
        kFactorKpa:
          s.calibration.linearFactorKpa !== null
            ? `${formatFullDecimalDigits(s.calibration.linearFactorKpa, 10)} kPa/digit`
            : '-',
        kFactorMh2o:
          s.calibration.linearFactorMh2o !== null
            ? `${formatFullDecimalDigits(s.calibration.linearFactorMh2o, 10)} mH2O/digit`
            : '-',
        certZeroDigits:
          certZero !== null && certZero !== undefined && Number.isFinite(certZero)
            ? `${certZero.toFixed(2)} dig`
            : '-',
        airVsCertDiff:
          airVsCertDiff !== null
            ? `${airVsCertDiff >= 0 ? '+' : ''}${airVsCertDiff.toFixed(2)} dig vs Cert`
            : undefined,
        airReading: formatPointText(s.airBaseReading, airD, airH),
        bucketReading: formatPointText(s.bucketBaseReading, bktD, bktH),
        installedReading: formatPointText(s.installedReading, insD, insH),
        refBaseLabel: 'Bucket Base',
        headMh2o:
          calc.headMh2o !== null ? `${calc.headMh2o.toFixed(4)} mH2O` : '-',
        equivKpa:
          calc.equivalentKpa !== null ? `${calc.equivalentKpa.toFixed(2)} kPa` : '-',
        nodeSerial: s.nodeSerialNumber || '-',
        nodeChannel: s.nodeChannelNumber?.trim() || '-',
        gatewaySerial: s.gatewaySerialNumber || '-',
        notes: s.notes,
      };
    });

    const groutSummary = computeGroutSummary(data, unit);
    const res = await exportVwpInstallationReportPdf({
      svgElement: svgRef.current,
      projectName: project.name,
      client: project.client,
      boreholeName: bhNameDraft,
      location: borehole.location,
      installationDate: data.installationDate,
      unit,
      leftMetadata: [
        [
          'Borehole Depth',
          `${effectiveBoreholeDepth !== null ? effectiveBoreholeDepth.toFixed(3) : '-'} ${bglLabel}`,
        ],
        [
          'Ground Level',
          glVal !== null ? `${glVal.toFixed(3)} ${elevLabel}` : '-',
        ],
        ['Headworks Stick-up', `+${tocStickup.toFixed(3)} ${unit}`],
      ],
      rightMetadata: [
        ...buildCoordPairs(),
        [
          'What3Words',
          data.what3words ? `///${data.what3words.replace(/^\/+/, '')}` : '-',
        ],
      ],
      notes: data.notes,
      strata: data.strata,
      groundLevelMaod: glVal,
      elevationRows: vwpElevationRows,
      sensorRows,
      groutSummary,
      siteDiary: data.siteDiary ?? [],
      photos: data.photos,
      filename: `${safeFileBase}-Full-Report.pdf`,
    });
    setIsExporting(false);
    onNotify(res.message);
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    const res = await exportVwpInstallationToExcel(
      project,
      bhNameDraft,
      dataRef.current,
      borehole.location
    );
    setIsExporting(false);
    onNotify(res.message);
  };

  const computeClampedLayerRect = (
    fromD: number | null | undefined,
    toD: number | null | undefined
  ) => {
    if (fromD === null || fromD === undefined || toD === null || toD === undefined) {
      return null;
    }
    const sy1 = bglToY(fromD);
    const sy2 = bglToY(toD);
    const bhColumnBottomY = glY + Math.max(bhEndY - glY, 12);
    const rawTop = Math.min(sy1, sy2);
    const rawBot = Math.max(sy1, sy2);
    if (rawBot <= glY || rawTop >= bhColumnBottomY) return null;
    const botSy = Math.min(bhColumnBottomY, rawBot);
    let topSy = Math.max(glY, Math.min(rawTop, botSy));
    const minH = Math.min(8, bhColumnBottomY - glY);
    if (botSy - topSy < minH) {
      topSy = Math.max(glY, botSy - minH);
    }
    const sh = botSy - topSy;
    return sh > 0 ? { y: topSy, h: sh } : null;
  };

  const renderVwpSchematicSvg = (isOffscreen = false) => {
    const legendItems: Array<{
      key: string;
      label: string;
      fill: string;
      stroke: string;
      isTip?: boolean;
    }> = [
      {
        key: 'grout',
        label: 'Cement-Bentonite Grout',
        fill: '#E2E8F0',
        stroke: '#64748B',
      },
      ...(hasAnySandFilterSensor
        ? [
            {
              key: 'sand',
              label: 'Filter Sand',
              fill: '#FDE68A',
              stroke: '#D97706',
            },
          ]
        : []),
      ...(hasAnyBentoniteSeal
        ? [
            {
              key: 'bentonite',
              label: 'Bentonite Pellets Seal',
              fill: 'url(#vwp-bentonite-pellets-pattern)',
              stroke: '#6D28D9',
            },
          ]
        : []),
      {
        key: 'tip',
        label: 'VWP Tip',
        fill: '#0F766E',
        stroke: '#FFFFFF',
        isTip: true,
      },
    ];

    return (
      <svg
        ref={svgRef}
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        width={isOffscreen ? svgWidth : undefined}
        height={isOffscreen ? svgHeight : undefined}
        className={isOffscreen ? undefined : 'w-full min-w-[680px] h-auto select-none'}
        role={isOffscreen ? undefined : 'img'}
        aria-label={
          isOffscreen ? undefined : `VWP borehole installation schematic for ${bhNameDraft}`
        }
      >
        <defs>
          <pattern
            id="vwp-bentonite-pellets-pattern"
            width="10"
            height="8"
            patternUnits="userSpaceOnUse"
          >
            <rect x="0" y="0" width="10" height="8" fill="#C4B5FD" />
            <circle cx="2.5" cy="2.5" r="1.4" fill="#6D28D9" fillOpacity="0.45" />
            <circle cx="7.5" cy="6" r="1.4" fill="#6D28D9" fillOpacity="0.45" />
          </pattern>
          {data.strata.map((st) => {
            const y1 = bglToY(st.fromDepth);
            const y2 = bglToY(st.toDepth);
            const topY = Math.min(y1, y2);
            const h = Math.max(Math.abs(y2 - y1), 2);
            return (
              <clipPath key={`vwp-clip-${st.id}`} id={`vwp-stratum-clip-${st.id}`}>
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

      <rect x="0" y="0" width={svgWidth} height={svgHeight} fill="#FFFFFF" />

      {/* Header Title Box */}
      <rect
        x="12"
        y="10"
        width={svgWidth - 24}
        height={titleHeaderHeight}
        rx="6"
        fill="#F8FAFC"
        stroke="#CBD5E1"
      />
      <text
        x="22"
        y={headerTitleY}
        fill="#0F172A"
        fontSize={titleFs}
        fontWeight="700"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        {vwpTitleText}
      </text>
      <text
        x="22"
        y={headerInfoY}
        fill="#475569"
        fontSize={metaFs}
        fontFamily="Courier New, Consolas, monospace"
      >
        {vwpInfoText}
      </text>
      {vwpW3wText && (
        <text
          x="22"
          y={headerW3wY}
          fill="#475569"
          fontSize={metaFs}
          fontWeight="600"
          fontFamily="Courier New, Consolas, monospace"
        >
          {vwpW3wText}
        </text>
      )}
      {svgCoordLines.map((line, idx) => (
        <text
          key={line.label}
          x="22"
          y={headerCoordsStartY + idx * headerCoordStep}
          fill="#1E293B"
          fontSize={metaFs}
          fontWeight="600"
          fontFamily="Courier New, Consolas, monospace"
        >
          {line.label}: {line.value}
        </text>
      ))}

      {/* Strata Column */}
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
              fillOpacity="0.48"
              stroke="#94A3B8"
              strokeWidth="1"
            />
            {fitted.lines.length > 0 && (
              <g clipPath={`url(#vwp-stratum-clip-${st.id})`}>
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

      {/* Borehole Grout Column */}
      <rect
        x={bhX}
        y={glY}
        width={bhW}
        height={Math.max(bhEndY - glY, 12)}
        fill="#E2E8F0"
        stroke="#64748B"
        strokeWidth="1.3"
      />

      {/* Headworks / Protective Monument above GL */}
      {tocStickup > 0 && (
        <rect
          x={bhX + 12}
          y={tocY}
          width="36"
          height={Math.max(glY - tocY, 4)}
          fill="#CBD5E1"
          stroke="#334155"
          strokeWidth="1.5"
        />
      )}

      {/* Filter Sand Pockets & Bentonite Pellet Seals (Sand Filter mode only, clamped inside borehole column) */}
      {data.sensors.map((s) => {
        if (resolveVwpInstallationType(s) !== 'sand_filter') return null;

        const sandZone = resolveVwpZoneInterval(
          s.sandFromDepth,
          s.sandToDepth,
          s.sandFromMaod,
          s.sandToMaod,
          glVal
        );
        const sandRect = computeClampedLayerRect(sandZone.fromBgl, sandZone.toBgl);

        const bentAboveZone = s.bentoniteAboveEnabled
          ? resolveVwpZoneInterval(
              s.bentoniteAboveFromDepth,
              s.bentoniteAboveToDepth,
              s.bentoniteAboveFromMaod,
              s.bentoniteAboveToMaod,
              glVal
            )
          : null;
        const bentAboveRect = bentAboveZone
          ? computeClampedLayerRect(bentAboveZone.fromBgl, bentAboveZone.toBgl)
          : null;

        const bentBelowZone = s.bentoniteBelowEnabled
          ? resolveVwpZoneInterval(
              s.bentoniteBelowFromDepth,
              s.bentoniteBelowToDepth,
              s.bentoniteBelowFromMaod,
              s.bentoniteBelowToMaod,
              glVal
            )
          : null;
        const bentBelowRect = bentBelowZone
          ? computeClampedLayerRect(bentBelowZone.fromBgl, bentBelowZone.toBgl)
          : null;

        return (
          <g key={`zones-${s.id}`}>
            {sandRect && (
              <rect
                x={bhX + 2}
                y={sandRect.y}
                width={bhW - 4}
                height={sandRect.h}
                fill="#FDE68A"
                stroke="#D97706"
                strokeWidth="1"
              />
            )}
            {bentAboveRect && (
              <rect
                x={bhX + 2}
                y={bentAboveRect.y}
                width={bhW - 4}
                height={bentAboveRect.h}
                fill="url(#vwp-bentonite-pellets-pattern)"
                stroke="#6D28D9"
                strokeWidth="1.2"
              />
            )}
            {bentBelowRect && (
              <rect
                x={bhX + 2}
                y={bentBelowRect.y}
                width={bhW - 4}
                height={bentBelowRect.h}
                fill="url(#vwp-bentonite-pellets-pattern)"
                stroke="#6D28D9"
                strokeWidth="1.2"
              />
            )}
          </g>
        );
      })}

      {/* Signal Cable Lines from each VWP tip to surface */}
      {data.sensors.map((s, idx) => {
        const sp = spacingBySensorId.get(s.id);
        if (sp?.tipDepthBgl === null || sp?.tipDepthBgl === undefined) return null;
        const cableX = bhX + 18 + (idx % 4) * 7;
        return (
          <line
            key={`cable-${s.id}`}
            x1={cableX}
            y1={tocY}
            x2={cableX}
            y2={bglToY(sp.tipDepthBgl)}
            stroke="#0284C7"
            strokeWidth="1.6"
            strokeDasharray="3 1"
          />
        );
      })}

      {/* Ground Level Line + Green Left Label */}
      <line
        x1={strataX}
        y1={glY}
        x2={svgWidth - 18}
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

      {/* Bottom-Up Spacing Brackets (Bottom of Casing -> 1st Piezo -> between piezos) */}
      {spacingBrackets.length > 0 && (
        <g>
          {spacingBrackets.map((item) => {
            const yTop = bglToY(item.tipDepthBgl);
            const yBot = bglToY(item.prevDepthBgl);
            const midY = (yTop + yBot) / 2;
            return (
              <g key={`vwp-bracket-${item.sensor.id}`}>
                <line
                  x1={bracketBarX}
                  y1={yTop + 2}
                  x2={bracketBarX}
                  y2={yBot - 2}
                  stroke="#0F766E"
                  strokeWidth="1.5"
                />
                <line
                  x1={bracketTickX1}
                  y1={yTop + 2}
                  x2={bracketTickX2}
                  y2={yTop + 2}
                  stroke="#0F766E"
                  strokeWidth="1.3"
                />
                <line
                  x1={bracketTickX1}
                  y1={yBot - 2}
                  x2={bracketTickX2}
                  y2={yBot - 2}
                  stroke="#0F766E"
                  strokeWidth="1.3"
                />
                {Math.abs(yBot - yTop) >= 14 && (
                  <text
                    x={bracketTextX}
                    y={midY + Math.round(bracketFs * 0.35)}
                    fill="#0F766E"
                    fontSize={bracketFs}
                    fontWeight="700"
                    fontFamily="Courier New, Consolas, monospace"
                  >
                    +{item.spacingFromPrev.toFixed(2)}
                    {unit}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      )}

      {/* VWP Tip Markers, Bottom of Casing Line & Right-Side Anti-Collision Callouts */}
      {rightCallouts.map((rc) => (
        <g key={rc.id}>
          {rc.kind === 'sensor' && (
            <rect
              x={bhX + 20}
              y={rc.trueY - 7}
              width="20"
              height="14"
              rx="4"
              fill="#0F766E"
              stroke="#FFFFFF"
              strokeWidth="1.5"
            />
          )}
          {rc.kind === 'bh_base' && (
            <line
              x1={bhX}
              y1={rc.trueY}
              x2={leaderStartX}
              y2={rc.trueY}
              stroke="#334155"
              strokeWidth="1.6"
            />
          )}
          {rc.kind === 'headworks' && (
            <line
              x1={bhX + 12}
              y1={rc.trueY}
              x2={leaderStartX}
              y2={rc.trueY}
              stroke="#0F172A"
              strokeWidth="1.6"
            />
          )}
          <polyline
            points={`${leaderStartX},${rc.trueY} ${calloutLeaderMidX},${rc.displayY} ${calloutLeaderEndX},${rc.displayY}`}
            fill="none"
            stroke={rc.color}
            strokeWidth="1.2"
            strokeDasharray={rc.kind === 'sensor' ? '2 2' : undefined}
          />
          {rc.lines.map((line, lIdx) => (
            <text
              key={lIdx}
              x={calloutTextX}
              y={rc.displayY + Math.round(calloutFs * 0.35) + lIdx * subLineDy}
              fill={lIdx === 0 ? rc.color : '#334155'}
              fontSize={lIdx === 0 ? calloutFs : calloutSubFs}
              fontWeight={lIdx === 0 ? '700' : '600'}
              fontFamily="Courier New, Consolas, monospace"
            >
              {line}
            </text>
          ))}
        </g>
      ))}

      {/* Bottom Borehole Materials Legend */}
      <g>
        <rect
          x="12"
          y={legendBoxY}
          width={svgWidth - 24}
          height={legendHeight}
          rx="5"
          fill="#F8FAFC"
          stroke="#CBD5E1"
          strokeWidth="1"
        />
        {(() => {
          let cursorX = 24;
          const swatchY = legendBoxY + Math.round((legendHeight - 12) / 2);
          const textY = legendBoxY + Math.round(legendHeight / 2 + legendFs * 0.35);
          return legendItems.map((item) => {
            const sx = cursorX;
            const labelX = sx + 22;
            const itemW = Math.ceil(item.label.length * legendFs * 0.62) + 42;
            cursorX += itemW;
            return (
              <g key={item.key}>
                {item.isTip ? (
                  <rect
                    x={sx}
                    y={swatchY}
                    width="16"
                    height="12"
                    rx="3"
                    fill={item.fill}
                    stroke="#0F172A"
                    strokeWidth="0.8"
                  />
                ) : (
                  <rect
                    x={sx}
                    y={swatchY}
                    width="16"
                    height="12"
                    rx="2"
                    fill={item.fill}
                    stroke={item.stroke}
                    strokeWidth="1.1"
                  />
                )}
                <text
                  x={labelX}
                  y={textY}
                  fill="#1E293B"
                  fontSize={legendFs}
                  fontWeight="600"
                  fontFamily="Arial, Helvetica, sans-serif"
                >
                  {item.label}
                </text>
              </g>
            );
          });
        })()}
      </g>
    </svg>
    );
  };

  const groutSummaryPreview = computeGroutSummary(data, unit);
  const diaryEntriesCount = data.siteDiary?.length ?? 0;

  return (
    <div className="space-y-5">
      {/* Header & Sub-Tab Switcher */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              VWP Installation · {bhNameDraft}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Vibrating Wire Piezometer calibration factors, base &amp; installed readings (Hz ↔ Digits → mH₂O), Node/Gateway telemetry, grout calculator &amp; site diary
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={isExporting}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              <span>Export Excel</span>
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
                persist(data);
                onNotify(`Saved VWP installation for ${bhNameDraft}`);
              }}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>Save VWP</span>
            </button>
          </div>
        </div>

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
              {groutSummaryPreview.estimatedMixesCeil} mix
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
            <span>Site Diary</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-mono text-slate-700">
              {diaryEntriesCount}
            </span>
          </button>
        </div>
      </div>

      {activeSubTab === 'grout' && (
        <MagExGroutDiaryPanel
          mode="grout"
          project={project}
          boreholeName={bhNameDraft}
          data={data}
          onChange={(nextData) => persist(nextData)}
          onExportReport={handleExportFullReport}
          isExporting={isExporting}
          onNotify={onNotify}
        />
      )}

      {activeSubTab === 'diary' && (
        <MagExGroutDiaryPanel
          mode="diary"
          project={project}
          boreholeName={bhNameDraft}
          data={data}
          onChange={(nextData) => persist(nextData)}
          onExportReport={handleExportFullReport}
          isExporting={isExporting}
          onNotify={onNotify}
        />
      )}

      {activeSubTab === 'schematic' && (
        <>
          {/* 1. Borehole Details & Coordinates (similar to MagEx up to Coordinates) */}
          <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                1. Borehole Details &amp; Coordinates
              </h2>
              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => switchDepthInputMode('bgl')}
                  className={`min-h-[36px] rounded-md px-3 py-1 text-xs sm:text-sm font-medium transition-colors ${
                    depthMode === 'bgl'
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Depth ({bglLabel})
                </button>
                <button
                  type="button"
                  onClick={() => switchDepthInputMode('maod')}
                  className={`min-h-[36px] rounded-md px-3 py-1 text-xs sm:text-sm font-medium transition-colors ${
                    depthMode === 'maod'
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Elevation ({elevLabel})
                </button>
              </div>
            </div>

            {depthMode === 'maod' && glVal === null && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs sm:text-sm text-amber-900 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  Enter <strong>Ground Level ({elevLabel})</strong> below to automatically convert your {elevLabel} entries into {bglLabel} depths, bottom-up spacings, and the borehole schematic.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Borehole Name
                </label>
                <input
                  type="text"
                  value={bhNameDraft}
                  onChange={(e) => setBhNameDraft(e.target.value)}
                  onBlur={() => persist(data, bhNameDraft)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Installation Date &amp; Time
                </label>
                <input
                  type="datetime-local"
                  value={data.installationDate ?? ''}
                  onChange={(e) =>
                    persist({ ...data, installationDate: e.target.value })
                  }
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  {depthMode === 'maod'
                    ? `Borehole Base (${elevLabel})`
                    : `Borehole Depth (${bglLabel})`}
                </label>
                {depthMode === 'maod' ? (
                  <DecimalInput
                    allowNegative
                    value={
                      data.boreholeBaseMaod ??
                      (glVal !== null && data.boreholeDepth !== null
                        ? roundPrecision(glVal - data.boreholeDepth, 3)
                        : null)
                    }
                    onCommit={(val) => {
                      const cur = dataRef.current;
                      const curGl =
                        cur.groundLevelMaod !== null &&
                        cur.groundLevelMaod !== undefined &&
                        Number.isFinite(cur.groundLevelMaod)
                          ? cur.groundLevelMaod
                          : null;
                      persist({
                        ...cur,
                        boreholeBaseMaod: val,
                        boreholeDepth:
                          val !== null && curGl !== null
                            ? roundPrecision(Math.max(0, curGl - val), 3)
                            : val === null
                              ? null
                              : cur.boreholeDepth,
                      });
                    }}
                    placeholder="e.g. 30.0"
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
                  />
                ) : (
                  <DecimalInput
                    min={0}
                    value={data.boreholeDepth}
                    onCommit={(val) => {
                      const cur = dataRef.current;
                      const curGl =
                        cur.groundLevelMaod !== null &&
                        cur.groundLevelMaod !== undefined &&
                        Number.isFinite(cur.groundLevelMaod)
                          ? cur.groundLevelMaod
                          : null;
                      persist({
                        ...cur,
                        boreholeDepth: val,
                        boreholeBaseMaod:
                          val !== null && curGl !== null
                            ? roundPrecision(curGl - val, 3)
                            : null,
                      });
                    }}
                    placeholder="e.g. 20.0"
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
                  />
                )}
                {depthMode === 'maod' ? (
                  <p className="mt-1 text-[11px] font-mono text-slate-500">
                    {effectiveBoreholeDepth !== null
                      ? `= ${effectiveBoreholeDepth.toFixed(3)} ${bglLabel}`
                      : `Set Ground Level to derive ${bglLabel}`}
                  </p>
                ) : (
                  glVal !== null &&
                  data.boreholeDepth !== null && (
                    <p className="mt-1 text-[11px] font-mono text-slate-500">
                      = {(glVal - data.boreholeDepth).toFixed(3)} {elevLabel}
                    </p>
                  )
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Ground Level ({elevLabel})
                </label>
                <DecimalInput
                  allowNegative
                  value={data.groundLevelMaod}
                  onCommit={handleGroundLevelChange}
                  placeholder={depthMode === 'maod' ? 'Required for mBGL' : 'Optional'}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Headworks Stick-up ({unit})
                </label>
                <DecimalInput
                  min={0}
                  value={data.tocAboveGl}
                  onCommit={(val) => persist({ ...dataRef.current, tocAboveGl: val })}
                  placeholder="0.25"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  What3Words Address
                </label>
                <input
                  type="text"
                  value={data.what3words ?? ''}
                  onChange={(e) =>
                    persist({ ...data, what3words: e.target.value })
                  }
                  placeholder="word.word.word"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono"
                />
              </div>
            </div>

            {/* Split Coordinates */}
            <div className="border-t border-slate-100 pt-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-700 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  <span>Coordinates Format</span>
                </span>
                <div className="grid grid-cols-3 rounded-lg bg-slate-100 p-1 w-full sm:w-auto">
                  {(
                    [
                      { id: 'en', label: 'E / N' },
                      { id: 'latlon', label: 'Lat / Lon' },
                      { id: 'both', label: 'Both' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => persist({ ...data, coordinateMode: m.id })}
                      className={`min-h-[36px] rounded-md px-3 text-xs sm:text-sm font-medium transition-colors ${
                        coordMode === m.id
                          ? 'bg-white text-slate-900 shadow-xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {(coordMode === 'en' || coordMode === 'both') && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Easting (E)
                      </label>
                      <input
                        type="text"
                        value={data.easting ?? ''}
                        onChange={(e) =>
                          persist({ ...data, easting: e.target.value })
                        }
                        placeholder="e.g. 532418.42"
                        className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Northing (N)
                      </label>
                      <input
                        type="text"
                        value={data.northing ?? ''}
                        onChange={(e) =>
                          persist({ ...data, northing: e.target.value })
                        }
                        placeholder="e.g. 181905.17"
                        className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                      />
                    </div>
                  </>
                )}
                {(coordMode === 'latlon' || coordMode === 'both') && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Latitude
                      </label>
                      <input
                        type="text"
                        value={data.latitude ?? ''}
                        onChange={(e) =>
                          persist({ ...data, latitude: e.target.value })
                        }
                        placeholder="e.g. 51.519420"
                        className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Longitude
                      </label>
                      <input
                        type="text"
                        value={data.longitude ?? ''}
                        onChange={(e) =>
                          persist({ ...data, longitude: e.target.value })
                        }
                        placeholder="e.g. -0.092814"
                        className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                      />
                    </div>
                  </>
                )}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Borehole Installation Notes
              </label>
              <textarea
                rows={2}
                value={data.notes ?? ''}
                onChange={(e) => persist({ ...data, notes: e.target.value })}
                placeholder="Drilling fluid, tremie pipe notes, filter sand / bentonite seal details..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm"
              />
            </div>
          </section>

          {/* 2. Vibrating Wire Piezometer Calibration, Telemetry & Base/Installed Readings */}
          <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  <span>
                    2. Vibrating Wire Piezometers ({data.sensors.length})
                  </span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Enter tip positions in {depthMode === 'maod' ? elevLabel : bglLabel}, upload PDF calibration certificate or enter factors manually, then log Air, Bucket Base, and Installed readings.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => switchDepthInputMode('bgl')}
                    className={`min-h-[36px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      depthMode === 'bgl'
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {bglLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchDepthInputMode('maod')}
                    className={`min-h-[36px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      depthMode === 'maod'
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {elevLabel}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    persist({
                      ...data,
                      sensors: [
                        ...data.sensors,
                        createEmptyVwpSensor(data.sensors.length),
                      ],
                    })
                  }
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add Piezometer</span>
                </button>
              </div>
            </div>

            <div className="space-y-5">
              {data.sensors.map((sensor, sIdx) => {
                const status = pdfParseStatus[sensor.id];
                const spInfo = spacingBySensorId.get(sensor.id);
                const resolvedTipBgl = spInfo?.tipDepthBgl ?? null;
                const init = resolveVwpInitialReading(sensor);
                const installedDigits =
                  sensor.installedReading.digits ??
                  hzToDigits(sensor.installedReading.hz);
                const headCalc = computeVwpHeadMh2o(
                  init.digits,
                  installedDigits,
                  sensor.calibration.linearFactorMh2o
                );
                const tipElevMaod =
                  glVal !== null && resolvedTipBgl !== null
                    ? roundPrecision(glVal - resolvedTipBgl, 3)
                    : sensor.tipElevationMaod ?? null;

                return (
                  <div
                    key={sensor.id}
                    id={`vwp-sensor-${sensor.id}`}
                    className={`rounded-xl border p-4 sm:p-5 space-y-4 transition-all ${
                      highlightedSensorId === sensor.id
                        ? 'border-sky-500 bg-sky-50/40 ring-2 ring-sky-400/70'
                        : 'border-slate-200 bg-slate-50/40'
                    }`}
                  >
                    {/* Sensor Title & Depth */}
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                      <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
                        <span className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg bg-sky-700 px-2.5 text-xs font-mono font-bold text-white">
                          #{sIdx + 1}
                        </span>
                        <input
                          type="text"
                          value={sensor.label}
                          onChange={(e) =>
                            updateSensor(sensor.id, (cur) => ({
                              ...cur,
                              label: e.target.value,
                            }))
                          }
                          placeholder="e.g. VWP-01 (Upper Clay)"
                          className="min-h-[40px] flex-1 min-w-[180px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900"
                        />
                      </div>

                      {data.sensors.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            persist({
                              ...data,
                              sensors: data.sensors.filter(
                                (item) => item.id !== sensor.id
                              ),
                            })
                          }
                          className="min-h-[40px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    {/* Installation Type Toggle & Tip Depth / Elevation */}
                    {(() => {
                      const installType = resolveVwpInstallationType(sensor);
                      const isSandFilter = installType === 'sand_filter';

                      const renderZoneIntervalInputs = (opts: {
                        title: string;
                        accentClass: string;
                        fromDepth: number | null | undefined;
                        toDepth: number | null | undefined;
                        fromMaod: number | null | undefined;
                        toMaod: number | null | undefined;
                        fromDepthKey:
                          | 'sandFromDepth'
                          | 'bentoniteAboveFromDepth'
                          | 'bentoniteBelowFromDepth';
                        toDepthKey:
                          | 'sandToDepth'
                          | 'bentoniteAboveToDepth'
                          | 'bentoniteBelowToDepth';
                        fromMaodKey:
                          | 'sandFromMaod'
                          | 'bentoniteAboveFromMaod'
                          | 'bentoniteBelowFromMaod';
                        toMaodKey:
                          | 'sandToMaod'
                          | 'bentoniteAboveToMaod'
                          | 'bentoniteBelowToMaod';
                        fromPlaceholder: string;
                        toPlaceholder: string;
                        headerRight?: ReactNode;
                      }) => {
                        const resolvedZone = resolveVwpZoneInterval(
                          opts.fromDepth,
                          opts.toDepth,
                          opts.fromMaod,
                          opts.toMaod,
                          glVal
                        );

                        return (
                          <div className={`rounded-lg border p-3 space-y-2.5 ${opts.accentClass}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900">
                                {opts.title}
                              </span>
                              {opts.headerRight}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-slate-700 mb-1">
                                  {depthMode === 'maod'
                                    ? `Top (${elevLabel})`
                                    : `From (${bglLabel})`}
                                </label>
                                {depthMode === 'maod' ? (
                                  <DecimalInput
                                    allowNegative
                                    value={
                                      opts.fromMaod ??
                                      (glVal !== null &&
                                      opts.fromDepth !== null &&
                                      opts.fromDepth !== undefined
                                        ? roundPrecision(glVal - opts.fromDepth, 3)
                                        : null)
                                    }
                                    onCommit={(val) =>
                                      updateSensor(sensor.id, (cur) => {
                                        const curGl =
                                          dataRef.current.groundLevelMaod !== null &&
                                          dataRef.current.groundLevelMaod !== undefined &&
                                          Number.isFinite(dataRef.current.groundLevelMaod)
                                            ? dataRef.current.groundLevelMaod
                                            : null;
                                        const curToMaod = cur[opts.toMaodKey];
                                        const curToDepth = cur[opts.toDepthKey];
                                        const dFrom =
                                          val !== null && curGl !== null
                                            ? roundPrecision(Math.max(0, curGl - val), 3)
                                            : null;
                                        const dTo =
                                          curToMaod !== null &&
                                          curToMaod !== undefined &&
                                          curGl !== null
                                            ? roundPrecision(Math.max(0, curGl - curToMaod), 3)
                                            : curToDepth ?? null;
                                        const ordered =
                                          dFrom !== null && dTo !== null
                                            ? {
                                                [opts.fromDepthKey]: Math.min(dFrom, dTo),
                                                [opts.toDepthKey]: Math.max(dFrom, dTo),
                                              }
                                            : {
                                                [opts.fromDepthKey]: dFrom,
                                                [opts.toDepthKey]: dTo,
                                              };
                                        return {
                                          ...cur,
                                          [opts.fromMaodKey]: val,
                                          ...ordered,
                                        };
                                      })
                                    }
                                    placeholder={opts.fromPlaceholder}
                                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono tabular-nums"
                                  />
                                ) : (
                                  <DecimalInput
                                    min={0}
                                    value={opts.fromDepth}
                                    onCommit={(val) =>
                                      updateSensor(sensor.id, (cur) => {
                                        const curGl =
                                          dataRef.current.groundLevelMaod !== null &&
                                          dataRef.current.groundLevelMaod !== undefined &&
                                          Number.isFinite(dataRef.current.groundLevelMaod)
                                            ? dataRef.current.groundLevelMaod
                                            : null;
                                        return {
                                          ...cur,
                                          [opts.fromDepthKey]: val,
                                          [opts.fromMaodKey]:
                                            val !== null && curGl !== null
                                              ? roundPrecision(curGl - val, 3)
                                              : null,
                                        };
                                      })
                                    }
                                    placeholder={opts.fromPlaceholder}
                                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono tabular-nums"
                                  />
                                )}
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-slate-700 mb-1">
                                  {depthMode === 'maod'
                                    ? `Bottom (${elevLabel})`
                                    : `To (${bglLabel})`}
                                </label>
                                {depthMode === 'maod' ? (
                                  <DecimalInput
                                    allowNegative
                                    value={
                                      opts.toMaod ??
                                      (glVal !== null &&
                                      opts.toDepth !== null &&
                                      opts.toDepth !== undefined
                                        ? roundPrecision(glVal - opts.toDepth, 3)
                                        : null)
                                    }
                                    onCommit={(val) =>
                                      updateSensor(sensor.id, (cur) => {
                                        const curGl =
                                          dataRef.current.groundLevelMaod !== null &&
                                          dataRef.current.groundLevelMaod !== undefined &&
                                          Number.isFinite(dataRef.current.groundLevelMaod)
                                            ? dataRef.current.groundLevelMaod
                                            : null;
                                        const curFromMaod = cur[opts.fromMaodKey];
                                        const curFromDepth = cur[opts.fromDepthKey];
                                        const dTo =
                                          val !== null && curGl !== null
                                            ? roundPrecision(Math.max(0, curGl - val), 3)
                                            : null;
                                        const dFrom =
                                          curFromMaod !== null &&
                                          curFromMaod !== undefined &&
                                          curGl !== null
                                            ? roundPrecision(
                                                Math.max(0, curGl - curFromMaod),
                                                3
                                              )
                                            : curFromDepth ?? null;
                                        const ordered =
                                          dFrom !== null && dTo !== null
                                            ? {
                                                [opts.fromDepthKey]: Math.min(dFrom, dTo),
                                                [opts.toDepthKey]: Math.max(dFrom, dTo),
                                              }
                                            : {
                                                [opts.fromDepthKey]: dFrom,
                                                [opts.toDepthKey]: dTo,
                                              };
                                        return {
                                          ...cur,
                                          [opts.toMaodKey]: val,
                                          ...ordered,
                                        };
                                      })
                                    }
                                    placeholder={opts.toPlaceholder}
                                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono tabular-nums"
                                  />
                                ) : (
                                  <DecimalInput
                                    min={0}
                                    value={opts.toDepth}
                                    onCommit={(val) =>
                                      updateSensor(sensor.id, (cur) => {
                                        const curGl =
                                          dataRef.current.groundLevelMaod !== null &&
                                          dataRef.current.groundLevelMaod !== undefined &&
                                          Number.isFinite(dataRef.current.groundLevelMaod)
                                            ? dataRef.current.groundLevelMaod
                                            : null;
                                        return {
                                          ...cur,
                                          [opts.toDepthKey]: val,
                                          [opts.toMaodKey]:
                                            val !== null && curGl !== null
                                              ? roundPrecision(curGl - val, 3)
                                              : null,
                                        };
                                      })
                                    }
                                    placeholder={opts.toPlaceholder}
                                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono tabular-nums"
                                  />
                                )}
                              </div>
                            </div>
                            {(resolvedZone.fromBgl !== null && resolvedZone.toBgl !== null) && (
                              <p className="text-[11px] font-mono text-slate-600">
                                {depthMode === 'maod'
                                  ? `= ${resolvedZone.fromBgl.toFixed(3)} – ${resolvedZone.toBgl.toFixed(3)} ${bglLabel} (thickness ${(resolvedZone.toBgl - resolvedZone.fromBgl).toFixed(3)} ${unit})`
                                  : resolvedZone.topElev !== null && resolvedZone.bottomElev !== null
                                    ? `= ${resolvedZone.topElev.toFixed(3)} to ${resolvedZone.bottomElev.toFixed(3)} ${elevLabel} (thickness ${(resolvedZone.toBgl - resolvedZone.fromBgl).toFixed(3)} ${unit})`
                                    : `Thickness: ${(resolvedZone.toBgl - resolvedZone.fromBgl).toFixed(3)} ${unit}`}
                              </p>
                            )}
                          </div>
                        );
                      };

                      const setInstallType = (nextType: VwpInstallationType) =>
                        updateSensor(sensor.id, (cur) => ({
                          ...cur,
                          installationType: nextType,
                        }));

                      return (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                            <div>
                              <label className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                                Installation Type
                              </label>
                              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-200/75 p-1">
                                <button
                                  type="button"
                                  onClick={() => setInstallType('fully_grouted')}
                                  className={`min-h-[40px] rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                                    !isSandFilter
                                      ? 'bg-white text-slate-900 shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Fully Grouted
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInstallType('sand_filter')}
                                  className={`min-h-[40px] rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                                    isSandFilter
                                      ? 'bg-white text-amber-950 shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Sand Filter + Seals
                                </button>
                              </div>
                              <p className="mt-1 text-[11px] text-slate-600">
                                {isSandFilter
                                  ? 'VWP inside filter sand pocket with optional bentonite pellet seals above/below.'
                                  : 'Direct grouted-in sensor — no filter sand or bentonite pellet layers.'}
                              </p>
                            </div>

                            <div>
                              <label className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                                {depthMode === 'maod'
                                  ? `Tip Elevation (${elevLabel})`
                                  : `Tip Depth (${bglLabel})`}
                              </label>
                              {depthMode === 'maod' ? (
                                <DecimalInput
                                  allowNegative
                                  value={
                                    sensor.tipElevationMaod ??
                                    (glVal !== null && sensor.tipDepthBgl !== null
                                      ? roundPrecision(glVal - sensor.tipDepthBgl, 3)
                                      : null)
                                  }
                                  onCommit={(val) =>
                                    updateSensor(sensor.id, (cur) => {
                                      const curGl =
                                        dataRef.current.groundLevelMaod !== null &&
                                        dataRef.current.groundLevelMaod !== undefined &&
                                        Number.isFinite(dataRef.current.groundLevelMaod)
                                          ? dataRef.current.groundLevelMaod
                                          : null;
                                      return {
                                        ...cur,
                                        tipElevationMaod: val,
                                        tipDepthBgl:
                                          val !== null && curGl !== null
                                            ? roundPrecision(Math.max(0, curGl - val), 3)
                                            : val === null
                                              ? null
                                              : cur.tipDepthBgl,
                                      };
                                    })
                                  }
                                  placeholder="e.g. 35.5"
                                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono tabular-nums"
                                />
                              ) : (
                                <DecimalInput
                                  min={0}
                                  value={sensor.tipDepthBgl}
                                  onCommit={(val) =>
                                    updateSensor(sensor.id, (cur) => {
                                      const curGl =
                                        dataRef.current.groundLevelMaod !== null &&
                                        dataRef.current.groundLevelMaod !== undefined &&
                                        Number.isFinite(dataRef.current.groundLevelMaod)
                                          ? dataRef.current.groundLevelMaod
                                          : null;
                                      return {
                                        ...cur,
                                        tipDepthBgl: val,
                                        tipElevationMaod:
                                          val !== null && curGl !== null
                                            ? roundPrecision(curGl - val, 3)
                                            : null,
                                      };
                                    })
                                  }
                                  placeholder="e.g. 14.5"
                                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono tabular-nums"
                                />
                              )}
                              <p className="mt-1 text-[11px] font-mono text-slate-600">
                                {depthMode === 'maod'
                                  ? resolvedTipBgl !== null
                                    ? `= ${resolvedTipBgl.toFixed(3)} ${bglLabel}`
                                    : `Set Ground Level for ${bglLabel}`
                                  : tipElevMaod !== null
                                    ? `= ${tipElevMaod.toFixed(3)} ${elevLabel}`
                                    : `Set Ground Level for ${elevLabel}`}
                              </p>
                            </div>
                          </div>

                          {isSandFilter && (
                            <div className="space-y-3">
                              {renderZoneIntervalInputs({
                                title: 'Filter Sand Pocket',
                                accentClass: 'border-amber-200 bg-amber-50/50',
                                fromDepth: sensor.sandFromDepth,
                                toDepth: sensor.sandToDepth,
                                fromMaod: sensor.sandFromMaod,
                                toMaod: sensor.sandToMaod,
                                fromDepthKey: 'sandFromDepth',
                                toDepthKey: 'sandToDepth',
                                fromMaodKey: 'sandFromMaod',
                                toMaodKey: 'sandToMaod',
                                fromPlaceholder: 'e.g. 14.0',
                                toPlaceholder: 'e.g. 15.0',
                                headerRight: (
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-900">
                                    <span className="inline-block h-2.5 w-3.5 rounded-xs border border-amber-600 bg-[#FDE68A]" />
                                    Sand Colour on Schematic
                                  </span>
                                ),
                              })}

                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSensor(sensor.id, (cur) => ({
                                      ...cur,
                                      bentoniteAboveEnabled: !cur.bentoniteAboveEnabled,
                                    }))
                                  }
                                  className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                    sensor.bentoniteAboveEnabled
                                      ? 'border-violet-400 bg-violet-100 text-violet-950'
                                      : 'border-slate-300 bg-white text-slate-700 hover:bg-violet-50/50'
                                  }`}
                                >
                                  {sensor.bentoniteAboveEnabled ? (
                                    <Check className="w-3.5 h-3.5 text-violet-700" aria-hidden="true" />
                                  ) : (
                                    <Plus className="w-3.5 h-3.5 text-violet-700" aria-hidden="true" />
                                  )}
                                  <span>Bentonite Pellet Above Sand</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSensor(sensor.id, (cur) => ({
                                      ...cur,
                                      bentoniteBelowEnabled: !cur.bentoniteBelowEnabled,
                                    }))
                                  }
                                  className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                    sensor.bentoniteBelowEnabled
                                      ? 'border-violet-400 bg-violet-100 text-violet-950'
                                      : 'border-slate-300 bg-white text-slate-700 hover:bg-violet-50/50'
                                  }`}
                                >
                                  {sensor.bentoniteBelowEnabled ? (
                                    <Check className="w-3.5 h-3.5 text-violet-700" aria-hidden="true" />
                                  ) : (
                                    <Plus className="w-3.5 h-3.5 text-violet-700" aria-hidden="true" />
                                  )}
                                  <span>Bentonite Pellet Below Sand</span>
                                </button>
                              </div>

                              {(sensor.bentoniteAboveEnabled ||
                                sensor.bentoniteBelowEnabled) && (
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                  {sensor.bentoniteAboveEnabled &&
                                    renderZoneIntervalInputs({
                                      title: 'Bentonite Pellet Seal — Above Sand',
                                      accentClass: 'border-violet-200 bg-violet-50/50',
                                      fromDepth: sensor.bentoniteAboveFromDepth,
                                      toDepth: sensor.bentoniteAboveToDepth,
                                      fromMaod: sensor.bentoniteAboveFromMaod,
                                      toMaod: sensor.bentoniteAboveToMaod,
                                      fromDepthKey: 'bentoniteAboveFromDepth',
                                      toDepthKey: 'bentoniteAboveToDepth',
                                      fromMaodKey: 'bentoniteAboveFromMaod',
                                      toMaodKey: 'bentoniteAboveToMaod',
                                      fromPlaceholder: 'e.g. 13.5',
                                      toPlaceholder: 'e.g. 14.0',
                                      headerRight: (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateSensor(sensor.id, (cur) => ({
                                              ...cur,
                                              bentoniteAboveEnabled: false,
                                            }))
                                          }
                                          className="text-[11px] font-semibold text-violet-800 hover:underline"
                                        >
                                          Hide Layer
                                        </button>
                                      ),
                                    })}

                                  {sensor.bentoniteBelowEnabled &&
                                    renderZoneIntervalInputs({
                                      title: 'Bentonite Pellet Seal — Below Sand',
                                      accentClass: 'border-violet-200 bg-violet-50/50',
                                      fromDepth: sensor.bentoniteBelowFromDepth,
                                      toDepth: sensor.bentoniteBelowToDepth,
                                      fromMaod: sensor.bentoniteBelowFromMaod,
                                      toMaod: sensor.bentoniteBelowToMaod,
                                      fromDepthKey: 'bentoniteBelowFromDepth',
                                      toDepthKey: 'bentoniteBelowToDepth',
                                      fromMaodKey: 'bentoniteBelowFromMaod',
                                      toMaodKey: 'bentoniteBelowToMaod',
                                      fromPlaceholder: 'e.g. 15.0',
                                      toPlaceholder: 'e.g. 15.5',
                                      headerRight: (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateSensor(sensor.id, (cur) => ({
                                              ...cur,
                                              bentoniteBelowEnabled: false,
                                            }))
                                          }
                                          className="text-[11px] font-semibold text-violet-800 hover:underline"
                                        >
                                          Hide Layer
                                        </button>
                                      ),
                                    })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {spInfo && spInfo.tipDepthBgl !== null && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs font-mono text-sky-950">
                        <span>
                          From Bottom of Casing:{' '}
                          <strong>
                            {spInfo.fromBase !== null
                              ? `+${spInfo.fromBase.toFixed(3)} ${unit}`
                              : '—'}
                          </strong>
                        </span>
                        <span>
                          Spacing:{' '}
                          <strong>
                            {spInfo.spacingFromPrev !== null
                              ? `+${spInfo.spacingFromPrev.toFixed(3)} ${unit} from ${spInfo.prevLabel}`
                              : '—'}
                          </strong>
                        </span>
                      </div>
                    )}

                    {/* Calibration Certificate Upload & Factors */}
                    <div className="rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            Calibration Certificate Data
                          </h3>
                          <p className="text-xs text-slate-500">
                            Upload a PDF calibration certificate (offline) to extract Serial Number &amp; Linear Factors automatically, or type/edit below
                          </p>
                        </div>

                        <label className="min-h-[42px] inline-flex cursor-pointer items-center gap-2 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-sky-900 hover:bg-sky-100">
                          <FileUp className="w-4 h-4 text-sky-700" aria-hidden="true" />
                          <span>
                            {status?.loading
                              ? 'Reading PDF...'
                              : sensor.calibration.certificateFileName
                              ? 'Replace Calibration PDF'
                              : 'Upload Calibration PDF'}
                          </span>
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            onChange={(e) => {
                              handleUploadCalibrationPdf(
                                sensor.id,
                                e.target.files?.[0]
                              );
                              e.target.value = '';
                            }}
                            className="sr-only"
                          />
                        </label>
                      </div>

                      {(status?.message || sensor.calibration.certificateFileName) && (
                        <div
                          className={`rounded-lg border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                            status?.isError
                              ? 'border-amber-200 bg-amber-50 text-amber-900'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {status?.isError ? (
                              <AlertCircle className="w-4 h-4 shrink-0" />
                            ) : (
                              <Check className="w-4 h-4 shrink-0" />
                            )}
                            <span className="truncate font-medium">
                              {status?.message ||
                                `Certificate attached: ${sensor.calibration.certificateFileName}`}
                            </span>
                          </div>
                          {sensor.calibration.extractedSnippet && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSnippets((prev) => ({
                                  ...prev,
                                  [sensor.id]: !prev[sensor.id],
                                }))
                              }
                              className="underline font-semibold shrink-0"
                            >
                              {expandedSnippets[sensor.id]
                                ? 'Hide PDF text'
                                : 'Inspect PDF text'}
                            </button>
                          )}
                        </div>
                      )}

                      {expandedSnippets[sensor.id] &&
                        sensor.calibration.extractedSnippet && (
                          <pre className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-3 text-[11px] font-mono text-slate-100 whitespace-pre-wrap">
                            {sensor.calibration.extractedSnippet}
                          </pre>
                        )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                            VWP Serial Number
                          </label>
                          <input
                            type="text"
                            value={sensor.calibration.serialNumber}
                            onChange={(e) =>
                              updateSensor(sensor.id, (cur) => ({
                                ...cur,
                                calibration: {
                                  ...cur.calibration,
                                  serialNumber: e.target.value,
                                },
                              }))
                            }
                            placeholder="e.g. 2418932"
                            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono font-semibold text-slate-900"
                          />
                        </div>

                        <div>
                          <label className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                            Model / Manufacturer
                          </label>
                          <input
                            type="text"
                            value={sensor.calibration.model ?? ''}
                            onChange={(e) =>
                              updateSensor(sensor.id, (cur) => ({
                                ...cur,
                                calibration: {
                                  ...cur.calibration,
                                  model: e.target.value,
                                },
                              }))
                            }
                            placeholder="e.g. Geokon 4500S"
                            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm"
                          />
                        </div>

                        <ScientificFactorInput
                          label="Linear Factor K (kPa / digit)"
                          unitSuffix="kPa/digit"
                          value={sensor.calibration.linearFactorKpa}
                          placeholder="e.g. -1.03095E-1"
                          onCommit={(num) =>
                            updateSensor(sensor.id, (cur) => ({
                              ...cur,
                              calibration: {
                                ...cur.calibration,
                                linearFactorKpa: num,
                                // Auto-compute mH2O/digit when K is entered
                                linearFactorMh2o:
                                  num !== null
                                    ? kpaFactorToMh2o(num)
                                    : cur.calibration.linearFactorMh2o,
                              },
                            }))
                          }
                        />

                        <div>
                          <ScientificFactorInput
                            label="Linear Factor (mH₂O / digit)"
                            unitSuffix="mH2O/digit"
                            value={sensor.calibration.linearFactorMh2o}
                            placeholder="e.g. -0.0105128033"
                            onCommit={(num) =>
                              updateSensor(sensor.id, (cur) => ({
                                ...cur,
                                calibration: {
                                  ...cur.calibration,
                                  linearFactorMh2o: num,
                                },
                              }))
                            }
                          />
                          {sensor.calibration.linearFactorKpa !== null && (
                            <button
                              type="button"
                              onClick={() =>
                                updateSensor(sensor.id, (cur) => ({
                                  ...cur,
                                  calibration: {
                                    ...cur.calibration,
                                    linearFactorMh2o: kpaFactorToMh2o(
                                      cur.calibration.linearFactorKpa
                                    ),
                                  },
                                }))
                              }
                              className="mt-1 text-[11px] font-semibold text-sky-700 hover:underline"
                            >
                              Recalculate mH₂O = K × 0.101972
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Calibration Certificate Zero Reading (0 PSI / 0 kPa Avg.) & Air Comparison */}
                      {(() => {
                        const certZero = sensor.calibration.calibrationZeroDigits ?? null;
                        const airDig =
                          sensor.airBaseReading.digits ??
                          hzToDigits(sensor.airBaseReading.hz);
                        const diffDig =
                          certZero !== null && airDig !== null
                            ? roundPrecision(airDig - certZero, 2)
                            : null;
                        return (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 items-end">
                            <div>
                              <label className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                                Cert. Zero Reading — Avg. @ 0 PSI / 0 kPa (Digits)
                              </label>
                              <DecimalInput
                                value={certZero}
                                min={0}
                                onCommit={(val) =>
                                  updateSensor(sensor.id, (cur) => ({
                                    ...cur,
                                    calibration: {
                                      ...cur.calibration,
                                      calibrationZeroDigits: val,
                                    },
                                  }))
                                }
                                placeholder="e.g. 8912.40"
                                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono font-semibold tabular-nums text-slate-900"
                              />
                              <p className="mt-1 text-[11px] text-slate-500">
                                Imported from calibration table Avg. column (0 PSI / 0 kPa) or entered manually
                              </p>
                            </div>

                            <div
                              className={`rounded-lg border px-3 py-2.5 text-xs ${
                                diffDig === null
                                  ? 'border-slate-200 bg-slate-50 text-slate-600'
                                  : Math.abs(diffDig) <= 15
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                                    : 'border-amber-200 bg-amber-50 text-amber-900'
                              }`}
                            >
                              <div className="font-semibold">
                                Air Reading vs Calibration Cert (0 PSI / 0 kPa)
                              </div>
                              {diffDig !== null ? (
                                <div className="font-mono mt-1">
                                  Air: <strong>{airDig!.toFixed(2)}</strong> dig vs Cert:{' '}
                                  <strong>{certZero!.toFixed(2)}</strong> dig · Diff:{' '}
                                  <strong>
                                    {diffDig >= 0 ? '+' : ''}
                                    {diffDig.toFixed(2)} dig
                                  </strong>
                                </div>
                              ) : (
                                <div className="mt-1">
                                  Enter both Cert. Zero Reading and Air Base Reading below to compare.
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Telemetry Hardware: Node, Channel & Gateway Serial Numbers */}
                    <div className="rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 space-y-2.5">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <Radio className="w-4 h-4 text-sky-700" aria-hidden="true" />
                        <span>Installation Logger / Telemetry Serials &amp; Channel</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                            Node Serial Number
                          </label>
                          <input
                            type="text"
                            value={sensor.nodeSerialNumber}
                            onChange={(e) =>
                              updateSensor(sensor.id, (cur) => ({
                                ...cur,
                                nodeSerialNumber: e.target.value,
                              }))
                            }
                            placeholder="e.g. LT-NODE-0419"
                            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono font-semibold text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                            Channel Number
                          </label>
                          <input
                            type="text"
                            value={sensor.nodeChannelNumber ?? ''}
                            onChange={(e) =>
                              updateSensor(sensor.id, (cur) => ({
                                ...cur,
                                nodeChannelNumber: e.target.value,
                              }))
                            }
                            placeholder="e.g. CH1"
                            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono font-semibold text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                            Gateway Serial Number
                          </label>
                          <input
                            type="text"
                            value={sensor.gatewaySerialNumber}
                            onChange={(e) =>
                              updateSensor(sensor.id, (cur) => ({
                                ...cur,
                                gatewaySerialNumber: e.target.value,
                              }))
                            }
                            placeholder="e.g. GW-RACK-0082"
                            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono font-semibold text-slate-900"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Base Readings & Installed Reading */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
                      <ReadingPairBox
                        title="Air Base Reading"
                        subtitle="Free-air atmospheric zero reading"
                        point={sensor.airBaseReading}
                        onChange={(nextPt) =>
                          updateSensor(sensor.id, (cur) => ({
                            ...cur,
                            airBaseReading: nextPt,
                          }))
                        }
                        onAttachPhoto={(dataUrl, sizeKb, caption) => {
                          const cur = dataRef.current;
                          persist({
                            ...cur,
                            photos: [
                              ...cur.photos,
                              {
                                id: crypto.randomUUID(),
                                dataUrl,
                                sizeKb,
                                caption: `${sensor.label} ${caption}`,
                                takenAt: new Date().toISOString(),
                              },
                            ],
                          });
                        }}
                        onNotify={onNotify}
                      />
                      <ReadingPairBox
                        title="Bucket Base Reading"
                        subtitle="Submerged saturation zero check"
                        point={sensor.bucketBaseReading}
                        onChange={(nextPt) =>
                          updateSensor(sensor.id, (cur) => ({
                            ...cur,
                            bucketBaseReading: nextPt,
                          }))
                        }
                        onAttachPhoto={(dataUrl, sizeKb, caption) => {
                          const cur = dataRef.current;
                          persist({
                            ...cur,
                            photos: [
                              ...cur.photos,
                              {
                                id: crypto.randomUUID(),
                                dataUrl,
                                sizeKb,
                                caption: `${sensor.label} ${caption}`,
                                takenAt: new Date().toISOString(),
                              },
                            ],
                          });
                        }}
                        onNotify={onNotify}
                      />
                      <ReadingPairBox
                        title="Installed Reading"
                        subtitle="Post-installation reading in borehole"
                        point={sensor.installedReading}
                        accentClass="border-sky-200 bg-sky-50/50"
                        onChange={(nextPt) =>
                          updateSensor(sensor.id, (cur) => ({
                            ...cur,
                            installedReading: nextPt,
                          }))
                        }
                        onAttachPhoto={(dataUrl, sizeKb, caption) => {
                          const cur = dataRef.current;
                          persist({
                            ...cur,
                            photos: [
                              ...cur.photos,
                              {
                                id: crypto.randomUUID(),
                                dataUrl,
                                sizeKb,
                                caption: `${sensor.label} ${caption}`,
                                takenAt: new Date().toISOString(),
                              },
                            ],
                          });
                        }}
                        onNotify={onNotify}
                      />
                    </div>

                    {/* Calculated mH2O Head Summary Strip */}
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 sm:p-4 space-y-3">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                          Calculated Water Pressure Head (mH₂O)
                        </div>
                        <div className="text-xs text-emerald-800 font-mono mt-0.5">
                          Head (mH₂O) = (Installed Readings − Base Readings) × Linear mH₂O Factor
                        </div>
                        {(() => {
                          const missingInputs: string[] = [];
                          if (init.digits === null) missingInputs.push('Bucket Base Reading');
                          if (installedDigits === null) missingInputs.push('Installed Reading');
                          if (sensor.calibration.linearFactorMh2o === null) {
                            missingInputs.push('Linear Factor (mH₂O / digit)');
                          }
                          if (missingInputs.length === 0) return null;
                          return (
                            <div className="mt-1.5 text-xs font-medium text-amber-800">
                              Enter required field{missingInputs.length > 1 ? 's' : ''} to calculate:{' '}
                              {missingInputs.join(', ')}
                            </div>
                          );
                        })()}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="rounded-lg bg-white border border-emerald-200/80 p-2.5">
                          <div className="text-[11px] text-slate-500">
                            Installed − Base
                          </div>
                          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                            {headCalc.deltaDigits !== null
                              ? `${headCalc.deltaDigits.toFixed(2)} dig`
                              : '—'}
                          </div>
                          {init.digits !== null && installedDigits !== null && (
                            <div className="text-[11px] font-mono text-slate-500">
                              {installedDigits.toFixed(2)} − {init.digits.toFixed(2)}
                            </div>
                          )}
                        </div>

                        <div className="rounded-lg bg-white border border-emerald-300 p-2.5">
                          <div className="text-[11px] font-semibold text-emerald-800">
                            Pressure Head (mH₂O)
                          </div>
                          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-950 mt-0.5">
                            {headCalc.headMh2o !== null
                              ? `${formatFullDecimalDigits(headCalc.headMh2o, 4)} mH₂O`
                              : '—'}
                          </div>
                          {sensor.calibration.linearFactorMh2o !== null && (
                            <div className="text-[11px] font-mono text-emerald-800 truncate">
                              × {formatFullDecimalDigits(sensor.calibration.linearFactorMh2o, 10)}
                            </div>
                          )}
                        </div>

                        <div className="rounded-lg bg-white border border-emerald-200/80 p-2.5">
                          <div className="text-[11px] text-slate-500">
                            Equivalent Pressure
                          </div>
                          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                            {headCalc.equivalentKpa !== null
                              ? `${headCalc.equivalentKpa.toFixed(2)} kPa`
                              : '—'}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {sensor.nodeSerialNumber || 'No Node'}
                            {sensor.nodeChannelNumber?.trim()
                              ? ` (${sensor.nodeChannelNumber.trim()})`
                              : ''}{' '}
                            / {sensor.gatewaySerialNumber || 'No GW'}
                          </div>
                        </div>
                      </div>

                      <div>
                        <input
                          type="text"
                          value={sensor.notes ?? ''}
                          onChange={(e) =>
                            updateSensor(sensor.id, (cur) => ({
                              ...cur,
                              notes: e.target.value,
                            }))
                          }
                          placeholder="Sensor installation notes (cable ID, saturation check, seal depth...)"
                          className="min-h-[38px] w-full rounded-lg border border-emerald-200 bg-white px-3 text-xs sm:text-sm"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Calculated Elevations & Piezometer Spacings (Ordered Bottom-Up) */}
          <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-3 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Calculated Elevations ({bglLabel} &amp; {elevLabel}) &amp; Piezometer Spacings
                </h2>
                <p className="text-xs text-slate-500">
                  Ordered from Bottom of Casing upward → 1st piezometer → between piezometers
                </p>
              </div>
            </div>
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 pr-3 font-semibold">Point</th>
                  <th className="py-2.5 px-2 text-right font-semibold">{bglLabel}</th>
                  <th className="py-2.5 px-2 text-right font-semibold">{elevLabel}</th>
                  <th className="py-2.5 px-2 text-right font-semibold">From TOC</th>
                  <th className="py-2.5 px-2 text-right font-semibold">From Base</th>
                  <th className="py-2.5 pl-2 text-right font-semibold text-sky-800">
                    Spacing ({unit})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                <tr className="bg-slate-50/50">
                  <td className="py-2.5 pr-3 font-sans font-semibold text-slate-800">
                    Bottom of Casing
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-900">
                    {baseDepthBgl !== null ? baseDepthBgl.toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-900 font-semibold">
                    {baseDepthBgl !== null && glVal !== null
                      ? (glVal - baseDepthBgl).toFixed(3)
                      : '—'}
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-600">
                    {baseDepthBgl !== null ? (baseDepthBgl + tocStickup).toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-600">
                    {baseDepthBgl !== null ? '0.000' : '—'}
                  </td>
                  <td className="py-2.5 pl-2 text-right text-slate-400">—</td>
                </tr>
                {resolvedVwpSpacings.map((rm) => (
                  <tr key={rm.sensor.id}>
                    <td className="py-2.5 pr-3 font-sans font-semibold text-slate-900">
                      {rm.sensor.label}
                      {rm.sensor.calibration.serialNumber && (
                        <span className="block font-mono text-[10px] font-normal text-slate-500">
                          S/N {rm.sensor.calibration.serialNumber}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-900">
                      {rm.tipDepthBgl !== null ? rm.tipDepthBgl.toFixed(3) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right text-sky-900 font-semibold">
                      {rm.maod !== null ? rm.maod.toFixed(3) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-600">
                      {rm.fromToc !== null ? rm.fromToc.toFixed(3) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-600">
                      {rm.fromBase !== null ? rm.fromBase.toFixed(3) : '—'}
                    </td>
                    <td className="py-2.5 pl-2 text-right text-sky-800 font-semibold">
                      {rm.spacingFromPrev !== null ? (
                        <span title={`Above ${rm.prevLabel}`}>
                          +{rm.spacingFromPrev.toFixed(3)}
                          <span className="block font-sans text-[10px] font-normal text-slate-500">
                            from {rm.prevShortLabel}
                          </span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="py-2.5 pr-3 font-sans font-semibold text-emerald-900">
                    Ground Level (GL)
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-700">0.000</td>
                  <td className="py-2.5 px-2 text-right text-emerald-900 font-semibold">
                    {glVal !== null ? glVal.toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-600">
                    {tocStickup.toFixed(3)}
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-600">
                    {baseDepthBgl !== null ? baseDepthBgl.toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 pl-2 text-right text-emerald-800 font-semibold">
                    {highestPlacedSensor ? (
                      <span>
                        +{highestPlacedSensor.tipDepthBgl.toFixed(3)}
                        <span className="block font-sans text-[10px] font-normal text-slate-500">
                          from {highestPlacedSensor.sensor.label}
                        </span>
                      </span>
                    ) : (
                      <span className="text-slate-400 font-normal">—</span>
                    )}
                  </td>
                </tr>
                <tr className="bg-slate-50/50">
                  <td className="py-2.5 pr-3 font-sans font-semibold text-slate-900">
                    Headworks / TOC
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-700">
                    {tocBglDisplay}
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-900 font-semibold">
                    {glVal !== null ? tocMaod.toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-500">0.000</td>
                  <td className="py-2.5 px-2 text-right text-slate-500">
                    {baseDepthBgl !== null
                      ? (baseDepthBgl + tocStickup).toFixed(3)
                      : '—'}
                  </td>
                  <td className="py-2.5 pl-2 text-right text-slate-600 font-semibold">
                    +{tocStickup.toFixed(3)}
                    <span className="block font-sans text-[10px] font-normal text-slate-500">
                      from GL
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          {/* 3. Geological Strata Log */}
          <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                3. Geological Strata Log ({data.strata.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIs3dStrataOpen(true)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-sky-600 bg-sky-50 px-3 text-sm font-semibold text-sky-900 hover:bg-sky-100"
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
                    const newLayer: StrataLayer = {
                      id: crypto.randomUUID(),
                      fromDepth: lastTo,
                      toDepth: Math.max(
                        lastTo + 3,
                        effectiveBoreholeDepth ?? lastTo + 3
                      ),
                      description: 'Clay / Sand Strata',
                      color:
                        STRATA_COLORS[data.strata.length % STRATA_COLORS.length]
                          .color,
                    };
                    persist({ ...data, strata: [...data.strata, newLayer] });
                  }}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add Stratum</span>
                </button>
              </div>
            </div>

            {data.strata.length === 0 ? (
              <p className="text-sm text-slate-500">
                No strata layers added yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.strata.map((st) => {
                  const useMaodStrata = depthMode === 'maod' && glVal !== null;
                  return (
                    <div
                      key={st.id}
                      className="grid grid-cols-12 gap-2.5 items-start rounded-lg border border-slate-200 bg-slate-50/60 p-2.5"
                    >
                      <div className="col-span-4 sm:col-span-2">
                        <label className="block text-[11px] text-slate-500">
                          {useMaodStrata ? `Top (${elevLabel})` : `From (${bglLabel})`}
                        </label>
                        {useMaodStrata ? (
                          <DecimalInput
                            allowNegative
                            emptyFallback={glVal}
                            value={roundPrecision(glVal - st.fromDepth, 3)}
                            onCommit={(val) => {
                              if (val === null) return;
                              const cur = dataRef.current;
                              const nextFrom = roundPrecision(
                                Math.max(0, glVal - val),
                                3
                              );
                              persist({
                                ...cur,
                                strata: cur.strata.map((x) =>
                                  x.id === st.id ? { ...x, fromDepth: nextFrom } : x
                                ),
                              });
                            }}
                            className="min-h-[38px] w-full rounded border border-slate-300 bg-white px-2 text-sm font-mono tabular-nums"
                          />
                        ) : (
                          <DecimalInput
                            min={0}
                            emptyFallback={0}
                            value={st.fromDepth}
                            onCommit={(val) => {
                              const cur = dataRef.current;
                              persist({
                                ...cur,
                                strata: cur.strata.map((x) =>
                                  x.id === st.id
                                    ? { ...x, fromDepth: val ?? 0 }
                                    : x
                                ),
                              });
                            }}
                            className="min-h-[38px] w-full rounded border border-slate-300 bg-white px-2 text-sm font-mono tabular-nums"
                          />
                        )}
                      </div>
                      <div className="col-span-4 sm:col-span-2">
                        <label className="block text-[11px] text-slate-500">
                          {useMaodStrata
                            ? `Bottom (${elevLabel})`
                            : `To (${bglLabel})`}
                        </label>
                        {useMaodStrata ? (
                          <DecimalInput
                            allowNegative
                            emptyFallback={glVal}
                            value={roundPrecision(glVal - st.toDepth, 3)}
                            onCommit={(val) => {
                              if (val === null) return;
                              const cur = dataRef.current;
                              const nextTo = roundPrecision(
                                Math.max(0, glVal - val),
                                3
                              );
                              persist({
                                ...cur,
                                strata: cur.strata.map((x) =>
                                  x.id === st.id ? { ...x, toDepth: nextTo } : x
                                ),
                              });
                            }}
                            className="min-h-[38px] w-full rounded border border-slate-300 bg-white px-2 text-sm font-mono tabular-nums"
                          />
                        ) : (
                          <DecimalInput
                            min={0}
                            emptyFallback={0}
                            value={st.toDepth}
                            onCommit={(val) => {
                              const cur = dataRef.current;
                              persist({
                                ...cur,
                                strata: cur.strata.map((x) =>
                                  x.id === st.id ? { ...x, toDepth: val ?? 0 } : x
                                ),
                              });
                            }}
                            className="min-h-[38px] w-full rounded border border-slate-300 bg-white px-2 text-sm font-mono tabular-nums"
                          />
                        )}
                      </div>
                      <div className="col-span-4 sm:col-span-2">
                        <label className="block text-[11px] text-slate-500">
                          Layer Color
                        </label>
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
                          className="min-h-[38px] w-full rounded border border-slate-300 bg-white px-1.5 text-xs"
                        >
                          {STRATA_COLORS.map((c) => (
                            <option key={c.color} value={c.color}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-10 sm:col-span-5">
                        <label className="block text-[11px] text-slate-500">
                          Soil / Rock Description{' '}
                          {glVal !== null && (
                            <span className="font-mono text-slate-400">
                              (
                              {useMaodStrata
                                ? `${st.fromDepth.toFixed(1)}–${st.toDepth.toFixed(1)} ${bglLabel}`
                                : `${(glVal - st.fromDepth).toFixed(1)}→${(
                                    glVal - st.toDepth
                                  ).toFixed(1)} ${elevLabel}`}
                              )
                            </span>
                          )}
                        </label>
                        <AutoResizeTextarea
                          minHeightPx={38}
                          value={st.description}
                          onChange={(val) =>
                            persist({
                              ...data,
                              strata: data.strata.map((x) =>
                                x.id === st.id
                                  ? { ...x, description: val }
                                  : x
                              ),
                            })
                          }
                          placeholder="Soil / rock description (press Enter for new line)"
                          className="w-full rounded border border-slate-300 bg-white px-2.5 text-sm"
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1 flex justify-end pt-3">
                        <button
                          type="button"
                          onClick={() =>
                            persist({
                              ...data,
                              strata: data.strata.filter((x) => x.id !== st.id),
                            })
                          }
                          aria-label="Remove stratum"
                          className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 4. Interactive VWP Installation Schematic */}
          <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  4. VWP Borehole Installation Schematic
                </h2>
                <p className="text-xs sm:text-sm text-slate-500">
                  Pinch or zoom to inspect sensor depths, filter sand pockets, telemetry serials, and calculated water head
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Text Size Control */}
                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 gap-0.5">
                  <span className="px-1.5 text-xs font-semibold text-slate-600">
                    Text
                  </span>
                  <button
                    type="button"
                    onClick={() => updateTextScale(textScale - 0.1)}
                    disabled={textScale <= MIN_SCHEMATIC_TEXT_SCALE}
                    className="min-h-[36px] min-w-[30px] inline-flex items-center justify-center rounded text-sm font-bold text-slate-700 hover:bg-white disabled:opacity-40"
                    aria-label="Decrease schematic text size"
                  >
                    -
                  </button>
                  <span className="w-11 text-center text-xs font-mono font-semibold text-slate-800">
                    {Math.round(textScale * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => updateTextScale(textScale + 0.1)}
                    disabled={textScale >= MAX_SCHEMATIC_TEXT_SCALE}
                    className="min-h-[36px] min-w-[30px] inline-flex items-center justify-center rounded text-sm font-bold text-slate-700 hover:bg-white disabled:opacity-40"
                    aria-label="Increase schematic text size"
                  >
                    +
                  </button>
                </div>

                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      setZoom((z) => Math.max(MIN_SCHEMATIC_ZOOM, z - 0.15))
                    }
                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded text-slate-700 hover:bg-white"
                    aria-label="Zoom out schematic"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <span className="px-2 text-xs font-mono font-semibold text-slate-700">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setZoom((z) => Math.min(MAX_SCHEMATIC_ZOOM, z + 0.15))
                    }
                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded text-slate-700 hover:bg-white"
                    aria-label="Zoom in schematic"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={resetZoom}
                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded text-slate-700 hover:bg-white"
                    aria-label="Reset zoom"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleExportPng}
                  disabled={isExporting}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <ImageIcon className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  <span>PNG</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportSchematicPdf}
                  disabled={isExporting}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <FileText className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  <span>Schematic PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportFullReport}
                  disabled={isExporting}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span>Report PDF</span>
                </button>
              </div>
            </div>

            <div
              ref={viewportRef}
              data-no-swipe="true"
              className="w-full overflow-x-auto rounded-lg border border-slate-200 bg-white p-2"
            >
              {renderVwpSchematicSvg(false)}
            </div>
          </section>

          {/* 5. Compressed Site Photos */}
          <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  5. VWP Installation Photo Records ({data.photos.length})
                </h2>
                <p className="text-sm text-slate-600">
                  Capture photos of filter sand sock, VWP serial label, node enclosure, or completed headworks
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
                <label className="min-h-[44px] inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50">
                  <ImageIcon className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  <span>Upload Photos</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      handlePhotoUpload(e.target.files);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            {data.photos.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.photos.map((ph) => (
                  <div
                    key={ph.id}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxPhoto(ph)}
                      className="block w-full aspect-[4/3] bg-slate-100 overflow-hidden"
                    >
                      <img
                        src={ph.dataUrl}
                        alt={ph.caption || 'VWP installation photo'}
                        className="h-full w-full object-cover"
                      />
                    </button>
                    <div className="p-3 space-y-2">
                      <input
                        type="text"
                        value={ph.caption ?? ''}
                        onChange={(e) =>
                          persist({
                            ...data,
                            photos: data.photos.map((item) =>
                              item.id === ph.id
                                ? { ...item, caption: e.target.value }
                                : item
                            ),
                          })
                        }
                        placeholder="Photo caption..."
                        className="min-h-[38px] w-full rounded border border-slate-300 bg-white px-2.5 text-sm"
                      />
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-mono">
                          {formatDateTimeShort(ph.takenAt)} · {ph.sizeKb} KB
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            persist({
                              ...data,
                              photos: data.photos.filter((x) => x.id !== ph.id),
                            })
                          }
                          className="text-rose-700 font-semibold hover:underline"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* Offscreen Schematic SVG kept mounted when on Grout / Diary tabs so Report PDF always includes schematic */}
      {activeSubTab !== 'schematic' && (
        <div
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 w-[980px] opacity-0 pointer-events-none"
        >
          {renderVwpSchematicSvg(true)}
        </div>
      )}

      <CameraCaptureModal
        isOpen={isCameraOpen}
        onCaptured={(result) => {
          const photo: CompressedPhoto = {
            id: crypto.randomUUID(),
            dataUrl: result.dataUrl,
            caption: result.caption || `VWP Site Photo ${data.photos.length + 1}`,
            takenAt: new Date().toISOString(),
            sizeKb: result.sizeKb,
          };
          persist({ ...data, photos: [...data.photos, photo] });
          setIsCameraOpen(false);
          onNotify(`Captured photo (${result.sizeKb} KB)`);
        }}
        onClose={() => setIsCameraOpen(false)}
      />

      {lightboxPhoto && (
        <div
          onClick={() => setLightboxPhoto(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl w-full rounded-xl bg-white p-3 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">
                {lightboxPhoto.caption || 'VWP Site Photo'}
              </span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <img
              src={lightboxPhoto.dataUrl}
              alt={lightboxPhoto.caption || 'Site photo'}
              className="w-full max-h-[75vh] object-contain rounded-lg bg-slate-100"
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
          boreholeType="vwp"
          unit={unit}
          boreholeDepth={effectiveBoreholeDepth}
          casingBottomDepth={data.casingBottomDepth ?? effectiveBoreholeDepth}
          tocStickup={data.tocAboveGl}
          groundLevelMaod={glVal}
          boreholeDiameterMm={data.groutMix?.boreholeDiameterMm ?? null}
          casingOuterDiameterMm={data.groutMix?.casingOuterDiameterMm ?? null}
          strata={data.strata}
          markers={data.sensors.reduce<StrataBlockMarker[]>((acc, s) => {
            if (typeof s.tipDepthBgl === 'number' && Number.isFinite(s.tipDepthBgl)) {
              acc.push({
                id: s.id,
                label: s.label,
                depth: s.tipDepthBgl,
                kind: 'vwp_tip',
              });
            }
            return acc;
          }, [])}
          zones={data.sensors.reduce<StrataBlockZone[]>((acc, s) => {
            if (s.installationType === 'sand_filter') {
              if (
                typeof s.sandFromDepth === 'number' &&
                typeof s.sandToDepth === 'number' &&
                s.sandToDepth > s.sandFromDepth
              ) {
                acc.push({
                  id: `${s.id}-sand`,
                  fromDepth: s.sandFromDepth,
                  toDepth: s.sandToDepth,
                  kind: 'sand',
                  label: `${s.label} Sand Filter`,
                });
              }
              if (
                s.bentoniteAboveEnabled &&
                typeof s.bentoniteAboveFromDepth === 'number' &&
                typeof s.bentoniteAboveToDepth === 'number' &&
                s.bentoniteAboveToDepth > s.bentoniteAboveFromDepth
              ) {
                acc.push({
                  id: `${s.id}-bento-top`,
                  fromDepth: s.bentoniteAboveFromDepth,
                  toDepth: s.bentoniteAboveToDepth,
                  kind: 'bentonite',
                });
              }
              if (
                s.bentoniteBelowEnabled &&
                typeof s.bentoniteBelowFromDepth === 'number' &&
                typeof s.bentoniteBelowToDepth === 'number' &&
                s.bentoniteBelowToDepth > s.bentoniteBelowFromDepth
              ) {
                acc.push({
                  id: `${s.id}-bento-bot`,
                  fromDepth: s.bentoniteBelowFromDepth,
                  toDepth: s.bentoniteBelowToDepth,
                  kind: 'bentonite',
                });
              }
            }
            return acc;
          }, [])}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

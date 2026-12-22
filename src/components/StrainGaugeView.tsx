import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Cpu,
  Download,
  Eye,
  FileDown,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileUp,
  Image as ImageIcon,
  Info,
  Layers,
  Pencil,
  Plus,
  Save,
  ScanLine,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  CompressedPhoto,
  Project,
  StrainGaugeDrawing,
  StrainGaugeOrientation,
  StrainGaugeReading,
  StrainGaugeRecord,
  StrainGaugeSketchKind,
  StrainGaugeType,
  StrainSubstrateMaterial,
} from '../types/extensometer';
import {
  computeStrainReading,
  createDefaultStrainGauge,
  createExampleStrainGaugeShowcase,
  createStarterStrainGauges,
  digitsToHz,
  hzToDigits,
  sortStrainReadingsChronologically,
  STRAIN_GAUGE_CATALOG,
  STRAIN_GAUGE_TYPE_LIST,
  STRAIN_ORIENTATION_LABELS,
  STRAIN_SUBSTRATE_SPECS,
} from '../utils/strainGaugeUtils';
import {
  formatDateTimeShort,
  toLocalDateTimeInputValue,
} from '../utils/calculations';
import { compressImageFile } from '../utils/photoCompression';
import { saveOrShareFile } from '../utils/fileExport';
import {
  exportStrainGaugeReportDocx,
  exportStrainGaugeReportPdf,
} from '../utils/strainGaugeExport';
import { DecimalInput } from './DecimalInput';
import {
  getDefaultSketchKindForGauge,
  getSketchSlots,
  SKETCH_KIND_OPTIONS,
  StrainGaugeSchematicSvg,
} from './StrainGaugeSchematicSvg';
import { CameraCaptureModal } from './CameraCaptureModal';
import { VwReaderScanModal, VwReaderScanResult } from './VwReaderScanModal';
import {
  StrainGaugeCertScanModal,
  StrainGaugeCertScanResult,
} from './StrainGaugeCertScanModal';

interface StrainGaugeViewProps {
  project: Project;
  onSaveStrainGauges: (projectId: string, gauges: StrainGaugeRecord[]) => void;
  onNotify: (msg: string) => void;
  focusGaugeId?: string | null;
  focusNonce?: number;
}

type StrainTab = 'details' | 'readings' | 'media';

async function fileToDrawingDataUrl(file: File): Promise<string> {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const pdfjsLib = await import('pdfjs-dist');
    const workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;
    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize canvas for PDF rendering.');
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    return canvas.toDataURL('image/png');
  }
  const compressed = await compressImageFile(file, 1600, 0.85);
  return compressed.dataUrl;
}

interface DepthRingRow {
  rowKey: string;
  existingId: string; // 'new' or an existing StrainGaugeRecord.id
  slotId: string;
  gaugeId: string;
  serialNumber: string;
  nodeSerialNumber: string;
  nodeChannelNumber: string;
  zeroFrequencyHz: number | null;
  zeroTempC: number | null;
}

function getSlotShortCode(slotId: string, shortLabel: string): string {
  const cleaned = shortLabel.replace(/\s*\(.*?\)/g, '').trim();
  if (cleaned && cleaned.length <= 6) {
    return cleaned.toUpperCase().replace(/[^A-Z0-9]/g, '');
  }
  return slotId
    .replace(/^bar_/, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

function formatDepthTag(depth: number): string {
  return Number.isInteger(depth) ? String(depth) : String(depth).replace('.', 'p');
}

function sameDepth(a: number | null | undefined, b: number): boolean {
  if (a === null || a === undefined || !Number.isFinite(a)) return false;
  return Math.abs(a - b) < 0.01;
}

function parseStructureDepths(text: string): number[] {
  const parts = text
    .split(/[,;\s]+/)
    .map((p) => Number(p.trim()))
    .filter((n) => Number.isFinite(n) && n >= 0);
  return Array.from(new Set(parts)).sort((a, b) => a - b);
}

function makePrefixFromName(name: string, fallback = 'SB'): string {
  const cleaned = name
    .trim()
    .replace(/\bPile\s*/i, 'P')
    .replace(/\bD-?Wall\s*(Panel\s*)?/i, 'DW')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toUpperCase();
  return cleaned ? `SB-${cleaned.slice(0, 8)}` : fallback;
}

function normalizeElementKey(name: string | undefined): string {
  return (name ?? '').trim().toLowerCase();
}

function allocateNodeAndChannel(
  baseNodeSerial: string,
  channelsPerNode: number,
  index: number
): { nodeSerialNumber: string; nodeChannelNumber: string } {
  const safePerNode = Math.max(1, channelsPerNode);
  const nodeOffset = Math.floor(index / safePerNode);
  const chNum = (index % safePerNode) + 1;
  const trimmed = baseNodeSerial.trim();
  if (!trimmed) {
    return { nodeSerialNumber: '', nodeChannelNumber: `CH${chNum}` };
  }
  const match = trimmed.match(/^(.*?)(\d+)$/);
  let nodeSerialNumber = trimmed;
  if (match && nodeOffset > 0) {
    const [, prefix, digits] = match;
    const nextNum = parseInt(digits, 10) + nodeOffset;
    nodeSerialNumber = `${prefix}${String(nextNum).padStart(digits.length, '0')}`;
  } else if (nodeOffset > 0) {
    nodeSerialNumber = `${trimmed}-${nodeOffset + 1}`;
  }
  return { nodeSerialNumber, nodeChannelNumber: `CH${chNum}` };
}

export const StrainGaugeView: React.FC<StrainGaugeViewProps> = ({
  project,
  onSaveStrainGauges,
  onNotify,
  focusGaugeId,
  focusNonce,
}) => {
  const realGauges = useMemo(() => project.strainGauges ?? [], [project.strainGauges]);
  const [isExampleMode, setIsExampleMode] = useState(false);
  const [exampleGauges, setExampleGauges] = useState<StrainGaugeRecord[]>([]);
  const savedRealViewRef = useRef<{
    selectedId: string;
    elementFilter: string;
    typeFilter: StrainGaugeType | 'all';
  }>({ selectedId: realGauges[0]?.id ?? '', elementFilter: 'all', typeFilter: 'all' });

  const gauges = isExampleMode ? exampleGauges : realGauges;

  const [selectedId, setSelectedId] = useState<string>(() =>
    focusGaugeId && realGauges.some((g) => g.id === focusGaugeId)
      ? focusGaugeId
      : realGauges[0]?.id ?? ''
  );
  const [activeTab, setActiveTab] = useState<StrainTab>('details');
  const [typeFilter, setTypeFilter] = useState<StrainGaugeType | 'all'>('all');
  const [elementFilter, setElementFilter] = useState<string>('all');
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [newGaugeIdInput, setNewGaugeIdInput] = useState('');
  const [newGaugeType, setNewGaugeType] = useState<StrainGaugeType>('arc_weldable_vw');

  useEffect(() => {
    if (!focusGaugeId) return;
    if (realGauges.some((g) => g.id === focusGaugeId)) {
      setIsExampleMode(false);
      setTypeFilter('all');
      setElementFilter('all');
      setSelectedId(focusGaugeId);
      setActiveTab('details');
    }
  }, [focusGaugeId, focusNonce, realGauges]);

  const saveGauges = (next: StrainGaugeRecord[]) => {
    if (isExampleMode) {
      setExampleGauges(next);
    } else {
      onSaveStrainGauges(project.id, next);
    }
  };

  const handleEnterExampleMode = () => {
    savedRealViewRef.current = { selectedId, elementFilter, typeFilter };
    const demo = createExampleStrainGaugeShowcase();
    setExampleGauges(demo);
    setIsExampleMode(true);
    setShowAddPicker(false);
    setShowNewStructure(false);
    setShowDepthConfig(false);
    setTypeFilter('all');
    setElementFilter('pile p-01');
    setSelectedId(demo[0]?.id ?? '');
    setActiveTab('details');
    onNotify('Viewing example Strain Gauges. Your real project data is untouched.');
  };

  const handleExitExampleMode = () => {
    setIsExampleMode(false);
    setShowAddPicker(false);
    setShowNewStructure(false);
    setShowDepthConfig(false);
    const prev = savedRealViewRef.current;
    setElementFilter(prev.elementFilter);
    setTypeFilter(prev.typeFilter);
    const stillExists = realGauges.some((g) => g.id === prev.selectedId);
    setSelectedId(stillExists ? prev.selectedId : realGauges[0]?.id ?? '');
    setActiveTab('details');
    onNotify(`Returned to real project: ${project.name}.`);
  };

  // New Pile / Structure creator state
  const [showNewStructure, setShowNewStructure] = useState(false);
  const [newStructName, setNewStructName] = useState('');
  const [newStructSketch, setNewStructSketch] =
    useState<StrainGaugeSketchKind>('pile_cage_profile');
  const [newStructGaugeType, setNewStructGaugeType] =
    useState<StrainGaugeType>('sister_bar_vw');
  const [newStructDepthsText, setNewStructDepthsText] = useState('3, 6, 9');
  const [newStructRingCount, setNewStructRingCount] = useState<
    'cardinal4' | 'diagonal4' | 'opposite2' | 'corners4' | 'center2'
  >('cardinal4');
  const [newStructCageLengthM, setNewStructCageLengthM] = useState<number>(20);
  const [newStructDiaOrWidthMm, setNewStructDiaOrWidthMm] = useState<number>(1000);
  const [newStructNodeStart, setNewStructNodeStart] = useState('WV-NODE-401');
  const [newStructChannelsPerNode, setNewStructChannelsPerNode] = useState<number>(4);

  // Same-depth multi-gauge ring configurator state (e.g. 4 sister bars at one depth)
  const [showDepthConfig, setShowDepthConfig] = useState(false);
  const [depthConfigTargetM, setDepthConfigTargetM] = useState<number>(6);
  const [depthConfigElement, setDepthConfigElement] = useState('');
  const [depthConfigPrefix, setDepthConfigPrefix] = useState('SB-P01');
  const [depthConfigGaugeType, setDepthConfigGaugeType] =
    useState<StrainGaugeType>('sister_bar_vw');
  const [depthConfigCageLengthM, setDepthConfigCageLengthM] = useState<number>(20);
  const [depthConfigDiaOrWidthMm, setDepthConfigDiaOrWidthMm] = useState<number>(1000);
  const [depthConfigRows, setDepthConfigRows] = useState<DepthRingRow[]>([]);

  // Reading entry state
  const [readTime, setReadTime] = useState(() => toLocalDateTimeInputValue());
  const [readOperator, setReadOperator] = useState('');
  const [readHz, setReadHz] = useState<number | null>(null);
  const [readDigits, setReadDigits] = useState<number | null>(null);
  const [readMvPerV, setReadMvPerV] = useState<number | null>(null);
  const [readWavelength, setReadWavelength] = useState<number | null>(null);
  const [readDirectUe, setReadDirectUe] = useState<number | null>(null);
  const [readTemp, setReadTemp] = useState<number | null>(15.0);
  const [readNotes, setReadNotes] = useState('');

  // Inline edit reading state (for correcting discrepancies after logging)
  const [editingReadingId, setEditingReadingId] = useState<string | null>(null);
  const [editReadingDraft, setEditReadingDraft] = useState<{
    timestamp: string;
    operator: string;
    rawFrequencyHz: number | null;
    rawDigits: number | null;
    rawBridgeMvPerV: number | null;
    rawWavelengthNm: number | null;
    directMicrostrain: number | null;
    temperatureC: number | null;
    notes: string;
  } | null>(null);

  // VW Reader Photo Scanner modal target
  const [scanModalTarget, setScanModalTarget] = useState<
    'zero' | 'new-reading' | 'edit-reading' | null
  >(null);
  const [certScanOpen, setCertScanOpen] = useState(false);

  // Media / export state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'docx' | null>(null);
  const [uploadingDrawing, setUploadingDrawing] = useState(false);
  const schematicSvgRef = useRef<SVGSVGElement | null>(null);
  const chartSvgRef = useRef<SVGSVGElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const drawingInputRef = useRef<HTMLInputElement | null>(null);

  // Distinct Piles / Structures across the project
  const structureGroups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number; firstId: string }>();
    for (const g of gauges) {
      const label = g.structuralElement.trim();
      if (!label) continue;
      const key = normalizeElementKey(label);
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { key, label, count: 1, firstId: g.id });
      }
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [gauges]);

  const filteredGauges = useMemo(
    () =>
      gauges.filter((g) => {
        if (typeFilter !== 'all' && g.gaugeType !== typeFilter) return false;
        if (
          elementFilter !== 'all' &&
          normalizeElementKey(g.structuralElement) !== elementFilter
        ) {
          return false;
        }
        return true;
      }),
    [gauges, typeFilter, elementFilter]
  );

  const selectedGauge = useMemo(() => {
    const found = gauges.find((g) => g.id === selectedId);
    if (
      found &&
      (elementFilter === 'all' ||
        normalizeElementKey(found.structuralElement) === elementFilter)
    ) {
      return found;
    }
    return filteredGauges[0] ?? found ?? gauges[0] ?? null;
  }, [gauges, filteredGauges, selectedId, elementFilter]);

  const updateGauge = (updater: (g: StrainGaugeRecord) => StrainGaugeRecord) => {
    if (!selectedGauge) return;
    const next = gauges.map((g) =>
      g.id === selectedGauge.id
        ? { ...updater(g), updatedAt: new Date().toISOString() }
        : g
    );
    saveGauges(next);
  };

  const handleCreateGauge = () => {
    const fallbackId = `SG-${String(gauges.length + 1).padStart(2, '0')}`;
    const created = createDefaultStrainGauge(
      newGaugeType,
      newGaugeIdInput.trim() || fallbackId
    );
    saveGauges([...gauges, created]);
    setSelectedId(created.id);
    setNewGaugeIdInput('');
    setShowAddPicker(false);
    setActiveTab('details');
    onNotify(`Added ${STRAIN_GAUGE_CATALOG[newGaugeType].shortLabel} (${created.gaugeId}).`);
  };

  const handleOpenNewStructure = () => {
    if (!showNewStructure) {
      const nextPileNum =
        structureGroups.filter((s) => /pile/i.test(s.label)).length + 1;
      setNewStructName(`Pile P-${String(nextPileNum).padStart(2, '0')}`);
      setNewStructSketch('pile_cage_profile');
      setNewStructGaugeType('sister_bar_vw');
      setNewStructRingCount('cardinal4');
      setNewStructDepthsText('3, 6, 9');
      setNewStructCageLengthM(20);
      setNewStructDiaOrWidthMm(1000);
      setNewStructNodeStart(`WV-NODE-${400 + nextPileNum}`);
      setNewStructChannelsPerNode(4);
      setShowAddPicker(false);
    }
    setShowNewStructure((v) => !v);
  };

  const handleCreateStructure = () => {
    const name = newStructName.trim();
    if (!name) {
      onNotify('Enter a pile or structure name (e.g. Pile P-01).');
      return;
    }
    const depths = parseStructureDepths(newStructDepthsText);
    if (depths.length === 0) {
      onNotify('Enter at least one depth level (e.g. 3 or 3, 6, 9).');
      return;
    }
    const slots = getSketchSlots(newStructSketch);
    let slotIds: string[];
    if (newStructSketch === 'pile_cage_profile') {
      if (newStructRingCount === 'opposite2') slotIds = ['bar_n', 'bar_s'];
      else if (newStructRingCount === 'diagonal4')
        slotIds = ['bar_ne', 'bar_se', 'bar_sw', 'bar_nw'];
      else slotIds = ['bar_n', 'bar_e', 'bar_s', 'bar_w'];
    } else if (newStructSketch === 'dwall_cage_profile') {
      if (newStructRingCount === 'center2') slotIds = ['exc_c', 'ret_c'];
      else slotIds = ['exc_l', 'exc_r', 'ret_l', 'ret_r'];
    } else {
      slotIds = slots
        .slice(0, newStructRingCount === 'opposite2' || newStructRingCount === 'center2' ? 2 : 4)
        .map((s) => s.id);
    }

    const prefix = makePrefixFromName(name);
    const isCage =
      newStructSketch === 'pile_cage_profile' ||
      newStructSketch === 'dwall_cage_profile';
    const existingIds = new Set(gauges.map((g) => g.gaugeId.toLowerCase()));
    const created: StrainGaugeRecord[] = [];
    let idx = 0;

    for (const depth of depths) {
      const dTag = formatDepthTag(depth);
      for (const slotId of slotIds) {
        const slot = slots.find((s) => s.id === slotId);
        if (!slot) continue;
        const code = getSlotShortCode(slot.id, slot.shortLabel);
        let candidateId = `${prefix}-${code}-${dTag}${project.unit}`;
        let suffix = 2;
        while (existingIds.has(candidateId.toLowerCase())) {
          candidateId = `${prefix}-${code}-${dTag}${project.unit}-${suffix}`;
          suffix += 1;
        }
        existingIds.add(candidateId.toLowerCase());

        const g = createDefaultStrainGauge(newStructGaugeType, candidateId);
        const { nodeSerialNumber, nodeChannelNumber } = allocateNodeAndChannel(
          newStructNodeStart,
          newStructChannelsPerNode,
          idx
        );
        idx += 1;
        g.structuralElement = name;
        g.location = `${slot.label} @ ${depth} ${project.unit}`;
        g.nodeSerialNumber = nodeSerialNumber;
        g.nodeChannelNumber = nodeChannelNumber;
        g.sketchPlacement = {
          sketchKind: newStructSketch,
          slotId: slot.id,
          slotLabel: slot.label,
          depthOrStationM: depth,
          ...(isCage
            ? {
                cageDepthOrLengthM: newStructCageLengthM,
                cageDiameterOrWidthMm: newStructDiaOrWidthMm,
              }
            : {}),
        };
        created.push(g);
      }
    }

    if (created.length === 0) return;
    saveGauges([...gauges, ...created]);
    setElementFilter(normalizeElementKey(name));
    setSelectedId(created[0].id);
    setTypeFilter('all');
    setShowNewStructure(false);
    setActiveTab('details');
    onNotify(
      `Created ${name} with ${created.length} gauge(s) across ${depths.length} depth level(s).`
    );
  };

  const handleLoadSamples = () => {
    const starters = createStarterStrainGauges();
    const existingIds = new Set(gauges.map((g) => g.gaugeId.toLowerCase()));
    const toAdd = starters.filter((s) => !existingIds.has(s.gaugeId.toLowerCase()));
    if (toAdd.length === 0) {
      onNotify('Sample strain gauges are already loaded in this project.');
      return;
    }
    const next = [...gauges, ...toAdd];
    saveGauges(next);
    setSelectedId(toAdd[0].id);
    onNotify(`Loaded ${toAdd.length} sample strain gauge(s) with verified readings.`);
  };

  const handleDeleteGauge = (id: string) => {
    const target = gauges.find((g) => g.id === id);
    const next = gauges.filter((g) => g.id !== id);
    saveGauges(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? '');
    }
    if (target) onNotify(`Deleted strain gauge ${target.gaugeId}.`);
  };

  const handleAddReading = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGauge) return;
    const newReading: StrainGaugeReading = {
      id: crypto.randomUUID(),
      timestamp: readTime || toLocalDateTimeInputValue(),
      operator: readOperator.trim(),
      rawFrequencyHz: readHz,
      rawDigits: readDigits,
      rawBridgeMvPerV: readMvPerV,
      rawWavelengthNm: readWavelength,
      directMicrostrain: readDirectUe,
      temperatureC: readTemp,
      notes: readNotes.trim(),
    };
    updateGauge((g) => ({
      ...g,
      readings: [...g.readings, newReading],
    }));
    setReadHz(null);
    setReadDigits(null);
    setReadMvPerV(null);
    setReadWavelength(null);
    setReadDirectUe(null);
    setReadNotes('');
    onNotify('Strain gauge reading logged.');
  };

  const handleDeleteReading = (readingId: string) => {
    if (editingReadingId === readingId) {
      setEditingReadingId(null);
      setEditReadingDraft(null);
    }
    updateGauge((g) => ({
      ...g,
      readings: g.readings.filter((r) => r.id !== readingId),
    }));
    onNotify('Reading deleted.');
  };

  const handleStartEditReading = (r: StrainGaugeReading) => {
    setEditingReadingId(r.id);
    const hz =
      r.rawFrequencyHz !== null && r.rawFrequencyHz !== undefined
        ? r.rawFrequencyHz
        : r.rawDigits !== null && r.rawDigits !== undefined
          ? digitsToHz(r.rawDigits)
          : null;
    const digits =
      r.rawDigits !== null && r.rawDigits !== undefined
        ? r.rawDigits
        : r.rawFrequencyHz !== null && r.rawFrequencyHz !== undefined
          ? hzToDigits(r.rawFrequencyHz)
          : null;
    setEditReadingDraft({
      timestamp: r.timestamp,
      operator: r.operator ?? '',
      rawFrequencyHz: hz,
      rawDigits: digits,
      rawBridgeMvPerV: r.rawBridgeMvPerV ?? null,
      rawWavelengthNm: r.rawWavelengthNm ?? null,
      directMicrostrain: r.directMicrostrain ?? null,
      temperatureC: r.temperatureC ?? null,
      notes: r.notes ?? '',
    });
  };

  const handleSaveEditReading = () => {
    if (!editingReadingId || !editReadingDraft) return;
    updateGauge((g) => ({
      ...g,
      readings: g.readings.map((r) =>
        r.id === editingReadingId
          ? {
              ...r,
              timestamp: editReadingDraft.timestamp || r.timestamp,
              operator: editReadingDraft.operator.trim(),
              rawFrequencyHz: editReadingDraft.rawFrequencyHz,
              rawDigits: editReadingDraft.rawDigits,
              rawBridgeMvPerV: editReadingDraft.rawBridgeMvPerV,
              rawWavelengthNm: editReadingDraft.rawWavelengthNm,
              directMicrostrain: editReadingDraft.directMicrostrain,
              temperatureC: editReadingDraft.temperatureC,
              notes: editReadingDraft.notes.trim(),
            }
          : r
      ),
    }));
    setEditingReadingId(null);
    setEditReadingDraft(null);
    onNotify('Reading updated.');
  };

  const handleApplyVwScan = (res: VwReaderScanResult) => {
    if (!selectedGauge || !scanModalTarget) return;
    const nextHz =
      res.frequencyHz !== null
        ? res.frequencyHz
        : res.digits !== null
          ? digitsToHz(res.digits)
          : null;
    const nextDigits =
      res.digits !== null
        ? res.digits
        : res.frequencyHz !== null
          ? hzToDigits(res.frequencyHz)
          : null;

    const photoToAdd: CompressedPhoto | null =
      res.attachPhoto && res.photoDataUrl
        ? {
            id: crypto.randomUUID(),
            dataUrl: res.photoDataUrl,
            sizeKb: res.photoSizeKb,
            caption: `${selectedGauge.gaugeId} VW Reader (${
              scanModalTarget === 'zero'
                ? 'Zero Ref'
                : scanModalTarget === 'edit-reading'
                  ? 'Updated Reading'
                  : 'Reading'
            })`,
            takenAt: new Date().toISOString(),
          }
        : null;

    if (scanModalTarget === 'zero') {
      updateGauge((g) => ({
        ...g,
        zeroFrequencyHz: nextHz ?? g.zeroFrequencyHz,
        zeroDigits: nextDigits ?? g.zeroDigits,
        zeroTempC: res.temperatureC ?? g.zeroTempC,
        photos: photoToAdd ? [...g.photos, photoToAdd] : g.photos,
      }));
      onNotify('Zero reference values filled from VW reader photo.');
    } else if (scanModalTarget === 'new-reading') {
      if (nextHz !== null) setReadHz(nextHz);
      if (nextDigits !== null) setReadDigits(nextDigits);
      if (res.temperatureC !== null) setReadTemp(res.temperatureC);
      if (!readTime) setReadTime(toLocalDateTimeInputValue());
      if (photoToAdd) {
        updateGauge((g) => ({ ...g, photos: [...g.photos, photoToAdd] }));
      }
      onNotify('VW reader values filled. Review and click Add Reading to save.');
    } else if (scanModalTarget === 'edit-reading' && editReadingDraft) {
      setEditReadingDraft((cur) =>
        cur
          ? {
              ...cur,
              rawFrequencyHz: nextHz ?? cur.rawFrequencyHz,
              rawDigits: nextDigits ?? cur.rawDigits,
              temperatureC: res.temperatureC ?? cur.temperatureC,
            }
          : cur
      );
      if (photoToAdd) {
        updateGauge((g) => ({ ...g, photos: [...g.photos, photoToAdd] }));
      }
      onNotify('Updated reading draft from VW reader photo. Click Save to apply.');
    }
  };

  const handleApplyCertScan = (res: StrainGaugeCertScanResult) => {
    if (!selectedGauge) return;
    updateGauge((g) => {
      const nextDrawings =
        res.attachPreview && res.previewImageDataUrl
          ? [
              ...g.drawings,
              {
                id: crypto.randomUUID(),
                title: `Calibration Cert — ${res.serialNumber || res.fileName}`,
                fileName: res.fileName,
                dataUrl: res.previewImageDataUrl,
                sizeKb: Math.max(
                  1,
                  Math.round((res.previewImageDataUrl.length * 0.75) / 1024)
                ),
                notes: [
                  res.certificateNumber ? `Cert #${res.certificateNumber}` : '',
                  res.calibrationDate ? `Cal Date: ${res.calibrationDate}` : '',
                  res.fileName ? `Source: ${res.fileName}` : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
                uploadedAt: new Date().toISOString(),
              },
            ]
          : g.drawings;

      return {
        ...g,
        manufacturer: res.manufacturer ?? g.manufacturer,
        model: res.model ?? g.model,
        serialNumber: res.serialNumber ?? g.serialNumber,
        certificateFileName: res.fileName || g.certificateFileName,
        certificateNumber: res.certificateNumber ?? g.certificateNumber,
        calibrationDate: res.calibrationDate ?? g.calibrationDate,
        gaugeFactor: res.gaugeFactor ?? g.gaugeFactor,
        batchFactor: res.batchFactor ?? g.batchFactor,
        gaugeLengthMm: res.gaugeLengthMm ?? g.gaugeLengthMm,
        thermalCoeffGauge: res.thermalCoeffGauge ?? g.thermalCoeffGauge,
        thermalCoeffSubstrate: res.thermalCoeffSubstrate ?? g.thermalCoeffSubstrate,
        resistanceOhms: res.resistanceOhms ?? g.resistanceOhms,
        zeroFrequencyHz: res.zeroFrequencyHz ?? g.zeroFrequencyHz,
        zeroDigits: res.zeroDigits ?? g.zeroDigits,
        zeroWavelengthNm: res.zeroWavelengthNm ?? g.zeroWavelengthNm,
        zeroTempC: res.zeroTempC ?? g.zeroTempC,
        drawings: nextDrawings,
      };
    });
    onNotify(
      `Calibration certificate values applied to ${selectedGauge.gaugeId}.`
    );
  };

  const handlePhotoFiles = async (files: FileList | null) => {
    if (!files || !selectedGauge) return;
    const added: CompressedPhoto[] = [];
    for (const f of Array.from(files)) {
      try {
        const comp = await compressImageFile(f);
        added.push({
          id: crypto.randomUUID(),
          dataUrl: comp.dataUrl,
          sizeKb: comp.sizeKb,
          caption: f.name.replace(/\.[^.]+$/, ''),
          takenAt: new Date().toISOString(),
        });
      } catch {
        onNotify(`Failed to process photo: ${f.name}`);
      }
    }
    if (added.length > 0) {
      updateGauge((g) => ({ ...g, photos: [...g.photos, ...added] }));
      onNotify(`Added ${added.length} installation photo(s).`);
    }
  };

  const handleDrawingFiles = async (files: FileList | null) => {
    if (!files || !selectedGauge) return;
    setUploadingDrawing(true);
    try {
      const added: StrainGaugeDrawing[] = [];
      for (const f of Array.from(files)) {
        try {
          const dataUrl = await fileToDrawingDataUrl(f);
          const sizeKb = Math.max(1, Math.round((dataUrl.length * 3) / 4 / 1024));
          added.push({
            id: crypto.randomUUID(),
            title: f.name.replace(/\.[^.]+$/, ''),
            fileName: f.name,
            dataUrl,
            sizeKb,
            uploadedAt: new Date().toISOString(),
            notes: f.type === 'application/pdf' ? 'Imported from PDF (Page 1)' : '',
          });
        } catch {
          onNotify(`Could not import drawing: ${f.name}`);
        }
      }
      if (added.length > 0) {
        updateGauge((g) => ({ ...g, drawings: [...g.drawings, ...added] }));
        onNotify(`Attached ${added.length} technical drawing(s).`);
      }
    } finally {
      setUploadingDrawing(false);
    }
  };

  const handleDownloadSchematicSvg = async () => {
    if (!schematicSvgRef.current || !selectedGauge) return;
    const serialized = new XMLSerializer().serializeToString(schematicSvgRef.current);
    const safe = selectedGauge.gaugeId.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const res = await saveOrShareFile(
      serialized,
      `${safe}_Schematic_${selectedGauge.gaugeType}.svg`,
      'image/svg+xml',
      { category: 'schematic' }
    );
    onNotify(res.message);
  };

  const handleExportCsv = async () => {
    if (!selectedGauge) return;
    const sorted = sortStrainReadingsChronologically(selectedGauge.readings);
    const header = [
      'Timestamp',
      'Operator',
      'RawHz',
      'RawDigits',
      'Bridge_mV_per_V',
      'Wavelength_nm',
      'Temp_C',
      'Apparent_ue',
      'ThermalCorr_ue',
      'Load_ue',
      'Stress_MPa',
      'Status',
      'Notes',
    ].join(',');
    const rows = sorted.map((r) => {
      const c = computeStrainReading(selectedGauge, r);
      return [
        r.timestamp,
        `"${(r.operator || '').replace(/"/g, '""')}"`,
        r.rawFrequencyHz ?? '',
        r.rawDigits ?? '',
        r.rawBridgeMvPerV ?? '',
        r.rawWavelengthNm ?? '',
        r.temperatureC ?? '',
        c.apparentMicrostrain ?? '',
        c.thermalCorrectionMicrostrain,
        c.loadMicrostrain ?? '',
        c.stressMpa ?? '',
        c.status,
        `"${(r.notes || '').replace(/"/g, '""')}"`,
      ].join(',');
    });
    const csv = [header, ...rows].join('\n');
    const safe = selectedGauge.gaugeId.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const res = await saveOrShareFile(
      csv,
      `${safe}_Strain_Readings.csv`,
      'text/csv',
      { category: 'excel' }
    );
    onNotify(res.message);
  };

  const computedReadings = useMemo(() => {
    if (!selectedGauge) return [];
    return sortStrainReadingsChronologically(selectedGauge.readings).map((r) =>
      computeStrainReading(selectedGauge, r)
    );
  }, [selectedGauge]);

  const latestComputed =
    computedReadings.length > 0
      ? computedReadings[computedReadings.length - 1]
      : null;

  const spec = selectedGauge
    ? STRAIN_GAUGE_CATALOG[selectedGauge.gaugeType]
    : null;

  const checklistStats = useMemo(() => {
    if (!selectedGauge || !spec) return { done: 0, total: 0, pct: 0 };
    const total = spec.checklistItems.length;
    const done = spec.checklistItems.filter(
      (i) => Boolean(selectedGauge.installationChecklist?.[i.key])
    ).length;
    return { done, total, pct: total > 0 ? Math.round((done / total) * 100) : 0 };
  }, [selectedGauge, spec]);

  // SVG Trend Chart Geometry
  const chartPlot = useMemo(() => {
    const pts = computedReadings.filter((c) => c.loadMicrostrain !== null);
    if (pts.length === 0) return null;
    const W = 720;
    const H = 260;
    const padL = 60;
    const padR = 54;
    const padT = 22;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const vals = pts.map((p) => p.loadMicrostrain as number);
    const warn = selectedGauge?.warningMicrostrain ?? null;
    const act = selectedGauge?.actionMicrostrain ?? null;
    const maxAbs = Math.max(
      100,
      ...vals.map((v) => Math.abs(v)),
      warn ?? 0,
      act ?? 0
    );
    const yMin = -maxAbs * 1.15;
    const yMax = maxAbs * 1.15;
    const mapX = (i: number) =>
      pts.length === 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW;
    const mapY = (v: number) => padT + ((yMax - v) / (yMax - yMin)) * plotH;

    const temps = pts
      .map((p) => p.reading.temperatureC)
      .filter((t): t is number => t !== null && t !== undefined);
    const tMin = temps.length > 0 ? Math.min(...temps) - 2 : 0;
    const tMax = temps.length > 0 ? Math.max(...temps) + 2 : 30;
    const mapTempY = (t: number) =>
      padT + ((tMax - t) / Math.max(1, tMax - tMin)) * plotH;

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      pts,
      yMin,
      yMax,
      mapX,
      mapY,
      tMin,
      tMax,
      mapTempY,
      hasTemps: temps.length > 0,
      warn,
      act,
    };
  }, [computedReadings, selectedGauge]);

  return (
    <div className="space-y-5">
      {/* Example Mode Banner */}
      {isExampleMode && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Eye className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-amber-950">
                Viewing Example Strain Gauges (Demo Mode)
              </p>
              <p className="text-xs text-amber-900/90 mt-0.5">
                Explore Pile P-01 (2 depth rings × 4 sister bars), D-Wall Panel W-01, and Prop P1. Any changes here are temporary — your real project ({project.name}) is untouched.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleExitExampleMode}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-amber-800 px-3.5 text-xs font-semibold text-white hover:bg-amber-900 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Real Project
          </button>
        </div>
      )}

      {/* Top Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Strain Gauges — Installation, Drawings &amp; Microstrain
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              All 7 geotechnical &amp; structural strain gauge types with verified VW / Foil / FBG calculations, thermal correction, schematics, site photos &amp; drawings.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isExampleMode ? (
              <button
                type="button"
                onClick={handleExitExampleMode}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-100 px-3.5 text-xs sm:text-sm font-semibold text-amber-950 hover:bg-amber-200"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Real Project
              </button>
            ) : (
              <button
                type="button"
                onClick={handleEnterExampleMode}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Eye className="w-4 h-4 text-sky-700" />
                View Example Gauges
              </button>
            )}
            {!isExampleMode && gauges.length === 0 && (
              <button
                type="button"
                onClick={handleLoadSamples}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs sm:text-sm font-semibold text-sky-900 hover:bg-sky-100"
              >
                <Activity className="w-4 h-4" />
                Load Samples Into Project
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenNewStructure}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3.5 text-xs sm:text-sm font-semibold transition-colors ${
                showNewStructure
                  ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                  : 'border border-sky-600 bg-sky-50 text-sky-900 hover:bg-sky-100'
              }`}
            >
              <Layers className="w-4 h-4" />
              New Pile / Structure
            </button>
            <button
              type="button"
              onClick={() => {
                setShowNewStructure(false);
                setShowAddPicker((v) => !v);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Plus className="w-4 h-4" />
              Add Strain Gauge
            </button>
          </div>
        </div>

        {/* New Pile / Structure Creator (multi-depth + multi-bar sister bar setup) */}
        {showNewStructure && (() => {
          const parsedNewDepths = parseStructureDepths(newStructDepthsText);
          const perDepthCount =
            newStructRingCount === 'opposite2' || newStructRingCount === 'center2'
              ? 2
              : 4;
          const totalPreview = parsedNewDepths.length * perDepthCount;
          const isNewCage =
            newStructSketch === 'pile_cage_profile' ||
            newStructSketch === 'dwall_cage_profile';

          return (
            <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-sky-950">
                    Create New Pile / Structure with Strain Gauges
                  </h3>
                  <p className="text-xs text-sky-900/80 mt-0.5">
                    Name the pile or structural member (e.g. Pile P-01, Pile P-02) and enter one or multiple depth levels. You can add more depth levels anytime later.
                  </p>
                </div>
                <span className="rounded-md border border-sky-200 bg-white px-2.5 py-1 text-xs font-bold text-sky-900">
                  {totalPreview} gauge{totalPreview === 1 ? '' : 's'} ({parsedNewDepths.length}{' '}
                  depth{parsedNewDepths.length === 1 ? '' : 's'} × {perDepthCount}/ring)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Pile / Structure Name
                  </label>
                  <input
                    type="text"
                    value={newStructName}
                    onChange={(e) => setNewStructName(e.target.value)}
                    placeholder="e.g. Pile P-01"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Profile Drawing
                  </label>
                  <select
                    value={newStructSketch}
                    onChange={(e) => {
                      const nextSketch = e.target.value as StrainGaugeSketchKind;
                      setNewStructSketch(nextSketch);
                      if (nextSketch === 'dwall_cage_profile') {
                        setNewStructRingCount('corners4');
                        setNewStructDiaOrWidthMm(2800);
                      } else if (nextSketch === 'pile_cage_profile') {
                        setNewStructRingCount('cardinal4');
                        setNewStructDiaOrWidthMm(1000);
                      }
                    }}
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium"
                  >
                    {SKETCH_KIND_OPTIONS.filter((o) => o.id !== 'mounting_detail').map(
                      (o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Strain Gauge Type
                  </label>
                  <select
                    value={newStructGaugeType}
                    onChange={(e) =>
                      setNewStructGaugeType(e.target.value as StrainGaugeType)
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium"
                  >
                    {STRAIN_GAUGE_TYPE_LIST.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Gauges per Depth Level
                  </label>
                  <select
                    value={newStructRingCount}
                    onChange={(e) =>
                      setNewStructRingCount(
                        e.target.value as
                          | 'cardinal4'
                          | 'diagonal4'
                          | 'opposite2'
                          | 'corners4'
                          | 'center2'
                      )
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium"
                  >
                    {newStructSketch === 'pile_cage_profile' ? (
                      <>
                        <option value="cardinal4">4 Cardinal (N, E, S, W)</option>
                        <option value="diagonal4">4 Diagonal (NE, SE, SW, NW)</option>
                        <option value="opposite2">2 Opposite (N, S)</option>
                      </>
                    ) : newStructSketch === 'dwall_cage_profile' ? (
                      <>
                        <option value="corners4">4 Corners (EXC/RET L&amp;R)</option>
                        <option value="center2">2 Center (EXC, RET)</option>
                      </>
                    ) : (
                      <>
                        <option value="cardinal4">4 Positions</option>
                        <option value="opposite2">2 Positions</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {isNewCage
                      ? `Depth Levels (${project.unit} bgl, single or comma-separated)`
                      : `Stations (${project.unit}, single or comma-separated)`}
                  </label>
                  <input
                    type="text"
                    value={newStructDepthsText}
                    onChange={(e) => setNewStructDepthsText(e.target.value)}
                    placeholder="e.g. 3 or 3, 6, 9, 12"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Start Node Serial #
                  </label>
                  <input
                    type="text"
                    value={newStructNodeStart}
                    onChange={(e) => setNewStructNodeStart(e.target.value)}
                    placeholder="WV-NODE-401"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Channels / Node
                  </label>
                  <select
                    value={newStructChannelsPerNode}
                    onChange={(e) =>
                      setNewStructChannelsPerNode(Number(e.target.value))
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                  >
                    <option value={1}>1 ch / node</option>
                    <option value={2}>2 ch / node</option>
                    <option value={4}>4 ch / node</option>
                    <option value={8}>8 ch / node</option>
                  </select>
                </div>
                {isNewCage && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Len ({project.unit})
                      </label>
                      <DecimalInput
                        value={newStructCageLengthM}
                        min={1}
                        emptyFallback={20}
                        onCommit={(val) => setNewStructCageLengthM(val ?? 20)}
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {newStructSketch === 'dwall_cage_profile' ? 'Width' : 'Dia'} (mm)
                      </label>
                      <DecimalInput
                        value={newStructDiaOrWidthMm}
                        min={200}
                        emptyFallback={
                          newStructSketch === 'dwall_cage_profile' ? 2800 : 1000
                        }
                        onCommit={(val) =>
                          setNewStructDiaOrWidthMm(
                            val ??
                              (newStructSketch === 'dwall_cage_profile'
                                ? 2800
                                : 1000)
                          )
                        }
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-sky-200/80">
                <span className="text-[11px] text-slate-600">
                  Tip: start with one depth or enter several (e.g. <strong>3, 6, 9</strong>). Afterwards you can edit each depth ring&rsquo;s serial numbers, node channels &amp; zero Hz or add more depths.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewStructure(false)}
                    className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={totalPreview === 0 || !newStructName.trim()}
                    onClick={handleCreateStructure}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-4 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Create {newStructName.trim() || 'Pile'} ({totalPreview} SG)
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Add Strain Gauge Type Catalog Picker */}
        {showAddPicker && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Gauge ID / Tag
                </label>
                <input
                  type="text"
                  value={newGaugeIdInput}
                  onChange={(e) => setNewGaugeIdInput(e.target.value)}
                  placeholder={`e.g. SG-${String(gauges.length + 1).padStart(2, '0')} or SG-P1-TOP`}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddPicker(false)}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCreateGauge}
                  className="min-h-[42px] rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
                >
                  Create {STRAIN_GAUGE_CATALOG[newGaugeType].shortLabel}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {STRAIN_GAUGE_TYPE_LIST.map((item) => {
                const active = newGaugeType === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setNewGaugeType(item.id)}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      active
                        ? 'border-sky-600 bg-white ring-2 ring-sky-200'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {item.shortLabel}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {item.sensingPrinciple === 'Vibrating Wire'
                          ? 'VW'
                          : item.sensingPrinciple === 'Fiber Optic (FBG)'
                            ? 'FBG'
                            : 'Foil'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">
                      {item.typicalApplications}
                    </p>
                    <p className="text-[10px] font-mono text-slate-500 mt-1.5 truncate">
                      L={item.defaultGaugeLengthMm}mm · {item.typicalModels.split(',')[0]}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Gauge Filter & Selector Strip */}
        {gauges.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            {/* Pile / Structure Filter Pills */}
            {structureGroups.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-600 mr-1">
                  Pile / Structure:
                </span>
                <button
                  type="button"
                  onClick={() => setElementFilter('all')}
                  className={`min-h-[30px] rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    elementFilter === 'all'
                      ? 'border-slate-800 bg-slate-800 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  All ({gauges.length})
                </button>
                {structureGroups.map((sg) => {
                  const isAct = elementFilter === sg.key;
                  return (
                    <button
                      key={sg.key}
                      type="button"
                      onClick={() => {
                        setElementFilter(sg.key);
                        setSelectedId(sg.firstId);
                      }}
                      className={`min-h-[30px] rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                        isAct
                          ? 'border-sky-700 bg-sky-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-sky-50'
                      }`}
                    >
                      {sg.label} ({sg.count})
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-semibold text-slate-600">
                Filter Type:
              </label>
              <select
                value={typeFilter}
                onChange={(e) =>
                  setTypeFilter(e.target.value as StrainGaugeType | 'all')
                }
                className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-sky-600 focus:outline-none"
              >
                <option value="all">All Types ({gauges.length})</option>
                {STRAIN_GAUGE_TYPE_LIST.map((t) => {
                  const count = gauges.filter((g) => g.gaugeType === t.id).length;
                  return (
                    <option key={t.id} value={t.id}>
                      {t.shortLabel} ({count})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="flex flex-wrap gap-2">
              {filteredGauges.map((g) => {
                const isSel = selectedGauge?.id === g.id;
                const gSpec = STRAIN_GAUGE_CATALOG[g.gaugeType];
                const last =
                  g.readings.length > 0
                    ? computeStrainReading(
                        g,
                        sortStrainReadingsChronologically(g.readings)[g.readings.length - 1]
                      )
                    : null;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setSelectedId(g.id)}
                    className={`min-h-[44px] flex items-center gap-2.5 rounded-xl border px-3 py-1.5 text-left transition-colors ${
                      isSel
                        ? 'border-sky-600 bg-sky-50 text-sky-950'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold font-mono">{g.gaugeId}</div>
                      <div className="text-[11px] text-slate-500">
                        {gSpec.shortLabel}
                      </div>
                    </div>
                    {last?.loadMicrostrain !== null && last?.loadMicrostrain !== undefined && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[11px] font-mono font-bold tabular-nums ${
                          last.status === 'action'
                            ? 'bg-rose-100 text-rose-800'
                            : last.status === 'warning'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {last.loadMicrostrain > 0 ? '+' : ''}
                        {last.loadMicrostrain.toFixed(0)} με
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Empty State */}
      {!selectedGauge || !spec ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-3">
          <Wrench className="w-10 h-10 text-slate-400 mx-auto" />
          <h3 className="text-base font-bold text-slate-900">
            No Strain Gauges Recorded Yet
          </h3>
          <p className="text-sm text-slate-600 max-w-xl mx-auto">
            Add any of the 7 supported geotechnical &amp; structural strain gauge types (Arc-Weldable VW, Spot-Weldable VW, Concrete Embedment VW, Sister Bar VW, Surface-Mount VW, Foil Resistance, or Fiber Optic FBG) or load verified sample gauges.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setShowAddPicker(true)}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Plus className="w-4 h-4" />
              Add First Strain Gauge
            </button>
            <button
              type="button"
              onClick={handleLoadSamples}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-4 text-sm font-semibold text-sky-900 hover:bg-sky-100"
            >
              <Activity className="w-4 h-4" />
              Load Sample Gauges
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Selected Gauge Action Header & Sub-Tabs */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base font-bold text-slate-900">
                    {selectedGauge.gaugeId}
                  </span>
                  <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-900">
                    {spec.label}
                  </span>
                  {selectedGauge.nodeSerialNumber && (
                    <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-mono text-slate-700">
                      Node {selectedGauge.nodeSerialNumber} /{' '}
                      {selectedGauge.nodeChannelNumber || 'CH1'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {selectedGauge.structuralElement || 'No structural element assigned'} ·{' '}
                  {selectedGauge.location || 'No location set'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={async () => {
                    setExporting('pdf');
                    try {
                      const res = await exportStrainGaugeReportPdf(
                        project,
                        selectedGauge,
                        schematicSvgRef.current,
                        chartSvgRef.current
                      );
                      onNotify(res.message);
                    } finally {
                      setExporting(null);
                    }
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <FileDown className="w-4 h-4" />
                  {exporting === 'pdf' ? 'PDF…' : 'PDF Report'}
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={async () => {
                    setExporting('docx');
                    try {
                      const res = await exportStrainGaugeReportDocx(
                        project,
                        selectedGauge
                      );
                      onNotify(res.message);
                    } finally {
                      setExporting(null);
                    }
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-3 text-xs font-semibold text-sky-900 hover:bg-sky-50 disabled:opacity-50"
                >
                  <FileText className="w-4 h-4 text-sky-700" />
                  {exporting === 'docx' ? 'Word…' : 'Word (.docx)'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteGauge(selectedGauge.id)}
                  className="min-h-[40px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  title="Delete strain gauge"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Sub-Tabs */}
            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              {(
                [
                  { id: 'details', label: 'Installation Details & Schematic', icon: Wrench },
                  {
                    id: 'readings',
                    label: `Readings & Microstrain (${selectedGauge.readings.length})`,
                    icon: Activity,
                  },
                  {
                    id: 'media',
                    label: `Photos & Drawings (${selectedGauge.photos.length + selectedGauge.drawings.length})`,
                    icon: ImageIcon,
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
                    className={`min-h-[42px] inline-flex items-center gap-2 rounded-xl border px-3.5 text-xs sm:text-sm font-semibold transition-colors ${
                      active
                        ? 'border-sky-600 bg-sky-50 text-sky-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* TAB 1: INSTALLATION DETAILS, CHECKLIST & SCHEMATIC */}
          {activeTab === 'details' && (
            <div className="space-y-5">
              {/* Live Technical Installation & Structural Profile Drawing */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Technical Drawing &amp; Location Assignment — {spec.label}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Switch between the mounting detail and structural profile sketches (e.g. pile cage, D-wall cage, steel H-beam/prop, slab, or sheet pile) and click any position to assign this gauge.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadSchematicSvg}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Save Drawing (SVG)
                  </button>
                </div>

                {/* Sketch Type Switcher */}
                {(() => {
                  const activeSketchKind: StrainGaugeSketchKind =
                    selectedGauge.sketchPlacement?.sketchKind ??
                    getDefaultSketchKindForGauge(selectedGauge.gaugeType);
                  const availableSlots = getSketchSlots(activeSketchKind);
                  const isCageProfile =
                    activeSketchKind === 'pile_cage_profile' ||
                    activeSketchKind === 'dwall_cage_profile';
                  const activeElementName = selectedGauge.structuralElement.trim();
                  const activeElementKey = normalizeElementKey(activeElementName);
                  // Isolate drawing overlays to the same pile / structure when named
                  const drawingGauges = activeElementKey
                    ? gauges.filter(
                        (g) => normalizeElementKey(g.structuralElement) === activeElementKey
                      )
                    : gauges;

                  return (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-1.5">
                          {SKETCH_KIND_OPTIONS.map((opt) => {
                            const isAct = activeSketchKind === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                title={opt.description}
                                onClick={() =>
                                  updateGauge((g) => ({
                                    ...g,
                                    sketchPlacement: {
                                      ...g.sketchPlacement,
                                      sketchKind: opt.id,
                                      slotId:
                                        g.sketchPlacement?.sketchKind === opt.id
                                          ? g.sketchPlacement?.slotId
                                          : undefined,
                                      slotLabel:
                                        g.sketchPlacement?.sketchKind === opt.id
                                          ? g.sketchPlacement?.slotLabel
                                          : undefined,
                                    },
                                  }))
                                }
                                className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                                  isAct
                                    ? 'border-sky-600 bg-sky-50 text-sky-900'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                {opt.shortLabel}
                              </button>
                            );
                          })}
                        </div>
                        {activeSketchKind !== 'mounting_detail' && activeElementName && (
                          <span className="rounded-md bg-slate-100 border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                            Showing: {activeElementName}
                          </span>
                        )}
                      </div>

                      <StrainGaugeSchematicSvg
                        gauge={selectedGauge}
                        sketchKind={activeSketchKind}
                        allGauges={drawingGauges}
                        svgRef={schematicSvgRef}
                        onSelectGaugeId={(id) => setSelectedId(id)}
                        onAssignSlot={(slotId, slotLabel) => {
                          updateGauge((g) => ({
                            ...g,
                            location: slotLabel,
                            sketchPlacement: {
                              ...g.sketchPlacement,
                              sketchKind: activeSketchKind,
                              slotId,
                              slotLabel,
                            },
                          }));
                          onNotify(`Assigned ${selectedGauge.gaugeId} to ${slotLabel}`);
                        }}
                      />

                      {/* Assignment Controls Bar for Structural Profile Sketches */}
                      {activeSketchKind !== 'mounting_detail' && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div className="sm:col-span-2 lg:col-span-1">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Assigned Location on Sketch
                            </label>
                            <select
                              value={
                                selectedGauge.sketchPlacement?.sketchKind === activeSketchKind
                                  ? selectedGauge.sketchPlacement.slotId || ''
                                  : ''
                              }
                              onChange={(e) => {
                                const slot = availableSlots.find(
                                  (s) => s.id === e.target.value
                                );
                                updateGauge((g) => ({
                                  ...g,
                                  location: slot ? slot.label : g.location,
                                  sketchPlacement: {
                                    ...g.sketchPlacement,
                                    sketchKind: activeSketchKind,
                                    slotId: slot?.id,
                                    slotLabel: slot?.label,
                                  },
                                }));
                                if (slot) {
                                  onNotify(`Assigned ${selectedGauge.gaugeId} to ${slot.label}`);
                                }
                              }}
                              className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium"
                            >
                              <option value="">— Click sketch or select —</option>
                              {availableSlots.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {isCageProfile
                                ? `Gauge Depth (${project.unit} bgl)`
                                : `Station / Offset (${project.unit})`}
                            </label>
                            <DecimalInput
                              value={selectedGauge.sketchPlacement?.depthOrStationM ?? null}
                              min={0}
                              onCommit={(val) =>
                                updateGauge((g) => ({
                                  ...g,
                                  sketchPlacement: {
                                    ...g.sketchPlacement,
                                    sketchKind: activeSketchKind,
                                    depthOrStationM: val,
                                  },
                                }))
                              }
                              placeholder={isCageProfile ? 'e.g. 6.5' : 'e.g. 2.0'}
                              className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                            />
                          </div>

                          {isCageProfile && (
                            <>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                  Cage Length ({project.unit})
                                </label>
                                <DecimalInput
                                  value={
                                    selectedGauge.sketchPlacement?.cageDepthOrLengthM ?? 20
                                  }
                                  min={1}
                                  emptyFallback={20}
                                  onCommit={(val) =>
                                    updateGauge((g) => ({
                                      ...g,
                                      sketchPlacement: {
                                        ...g.sketchPlacement,
                                        sketchKind: activeSketchKind,
                                        cageDepthOrLengthM: val ?? 20,
                                      },
                                    }))
                                  }
                                  className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                  {activeSketchKind === 'dwall_cage_profile'
                                    ? 'Panel Width (mm)'
                                    : 'Pile Diameter (mm)'}
                                </label>
                                <DecimalInput
                                  value={
                                    selectedGauge.sketchPlacement?.cageDiameterOrWidthMm ??
                                    (activeSketchKind === 'dwall_cage_profile' ? 2800 : 1000)
                                  }
                                  min={200}
                                  emptyFallback={
                                    activeSketchKind === 'dwall_cage_profile' ? 2800 : 1000
                                  }
                                  onCommit={(val) =>
                                    updateGauge((g) => ({
                                      ...g,
                                      sketchPlacement: {
                                        ...g.sketchPlacement,
                                        sketchKind: activeSketchKind,
                                        cageDiameterOrWidthMm: val,
                                      },
                                    }))
                                  }
                                  className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                />
                              </div>
                            </>
                          )}
                        </div>
                      )}

                      {/* Same-Depth Sister Bar / Profile Ring Configurator + Assigned Gauges Table */}
                      {activeSketchKind !== 'mounting_detail' && (() => {
                        // Gauges belonging to this same pile / structure & profile
                        const assignedToProfile = drawingGauges
                          .filter((g) => g.sketchPlacement?.sketchKind === activeSketchKind)
                          .sort((a, b) => {
                            const da = a.sketchPlacement?.depthOrStationM ?? Number.POSITIVE_INFINITY;
                            const db = b.sketchPlacement?.depthOrStationM ?? Number.POSITIVE_INFINITY;
                            if (da !== db) return da - db;
                            return (a.sketchPlacement?.slotLabel ?? '').localeCompare(
                              b.sketchPlacement?.slotLabel ?? ''
                            );
                          });

                        // Distinct depth levels already present on this pile / structure
                        const depthGroups = new Map<
                          string,
                          { depth: number; count: number; items: StrainGaugeRecord[] }
                        >();
                        for (const g of assignedToProfile) {
                          const d = g.sketchPlacement?.depthOrStationM;
                          if (d !== null && d !== undefined && Number.isFinite(d)) {
                            const key = d.toFixed(2);
                            const existing = depthGroups.get(key);
                            if (existing) {
                              existing.count += 1;
                              existing.items.push(g);
                            } else {
                              depthGroups.set(key, { depth: d, count: 1, items: [g] });
                            }
                          }
                        }
                        const existingDepthLevels = [...depthGroups.values()].sort(
                          (a, b) => a.depth - b.depth
                        );
                        const suggestedNextDepth =
                          existingDepthLevels.length > 0
                            ? Number(
                                (
                                  existingDepthLevels[existingDepthLevels.length - 1]
                                    .depth + 3
                                ).toFixed(1)
                              )
                            : 3;

                        const buildRowFromGauge = (
                          g: StrainGaugeRecord,
                          fallbackSlotId: string
                        ): DepthRingRow => ({
                          rowKey: `row-${g.id}`,
                          existingId: g.id,
                          slotId:
                            g.sketchPlacement?.sketchKind === activeSketchKind &&
                            g.sketchPlacement.slotId
                              ? g.sketchPlacement.slotId
                              : fallbackSlotId,
                          gaugeId: g.gaugeId,
                          serialNumber: g.serialNumber || '',
                          nodeSerialNumber: g.nodeSerialNumber || '',
                          nodeChannelNumber: g.nodeChannelNumber || 'CH1',
                          zeroFrequencyHz: g.zeroFrequencyHz ?? 850.0,
                          zeroTempC: g.zeroTempC ?? 15.0,
                        });

                        const buildNewRowsForSlots = (
                          slotIds: string[],
                          depthM: number,
                          prefix: string,
                          nodeBase: string
                        ): DepthRingRow[] => {
                          const dTag = formatDepthTag(depthM);
                          return slotIds.map((slotId, idx) => {
                            const slot =
                              availableSlots.find((s) => s.id === slotId) ?? availableSlots[0];
                            const code = slot
                              ? getSlotShortCode(slot.id, slot.shortLabel)
                              : `G${idx + 1}`;
                            return {
                              rowKey: `new-${slotId}-${idx}-${Date.now()}`,
                              existingId: 'new',
                              slotId: slot?.id ?? slotId,
                              gaugeId: `${prefix.trim() || 'SB'}-${code}-${dTag}${project.unit}`,
                              serialNumber: '',
                              nodeSerialNumber: nodeBase,
                              nodeChannelNumber: `CH${idx + 1}`,
                              zeroFrequencyHz: 850.0,
                              zeroTempC: 15.0,
                            };
                          });
                        };

                        const getDefaultPresetSlots = (): string[] => {
                          if (activeSketchKind === 'pile_cage_profile') {
                            return ['bar_n', 'bar_e', 'bar_s', 'bar_w'];
                          }
                          if (activeSketchKind === 'dwall_cage_profile') {
                            return ['exc_l', 'exc_r', 'ret_l', 'ret_r'];
                          }
                          return availableSlots.slice(0, 4).map((s) => s.id);
                        };

                        const openDepthConfigurator = (targetDepth?: number) => {
                          const d =
                            targetDepth ??
                            selectedGauge.sketchPlacement?.depthOrStationM ??
                            6;
                          const elem =
                            selectedGauge.structuralElement ||
                            (activeSketchKind === 'dwall_cage_profile'
                              ? 'D-Wall Panel W-01'
                              : isCageProfile
                              ? 'Pile P-01'
                              : 'Structural Member');
                          const pfx = activeElementName
                            ? makePrefixFromName(activeElementName)
                            : activeSketchKind === 'dwall_cage_profile'
                            ? 'SB-DW1'
                            : activeSketchKind === 'pile_cage_profile'
                            ? 'SB-P01'
                            : selectedGauge.gaugeId.replace(/-\d+$/, '') || 'SG';
                          const gType: StrainGaugeType = isCageProfile
                            ? 'sister_bar_vw'
                            : selectedGauge.gaugeType;
                          const nodeBase =
                            selectedGauge.nodeSerialNumber || 'WV-NODE-401';

                          setDepthConfigTargetM(d);
                          setDepthConfigElement(elem);
                          setDepthConfigPrefix(pfx);
                          setDepthConfigGaugeType(gType);
                          setDepthConfigCageLengthM(
                            selectedGauge.sketchPlacement?.cageDepthOrLengthM ?? 20
                          );
                          setDepthConfigDiaOrWidthMm(
                            selectedGauge.sketchPlacement?.cageDiameterOrWidthMm ??
                              (activeSketchKind === 'dwall_cage_profile' ? 2800 : 1000)
                          );

                          const atDepth = assignedToProfile.filter((g) =>
                            sameDepth(g.sketchPlacement?.depthOrStationM, d)
                          );
                          if (atDepth.length > 0) {
                            setDepthConfigRows(
                              atDepth.map((g, i) =>
                                buildRowFromGauge(
                                  g,
                                  availableSlots[i % availableSlots.length]?.id ?? ''
                                )
                              )
                            );
                          } else {
                            setDepthConfigRows(
                              buildNewRowsForSlots(getDefaultPresetSlots(), d, pfx, nodeBase)
                            );
                          }
                          setShowDepthConfig(true);
                        };

                        const duplicateDepthLevelToNew = (sourceDepth: number) => {
                          const sourceItems = assignedToProfile.filter((g) =>
                            sameDepth(g.sketchPlacement?.depthOrStationM, sourceDepth)
                          );
                          const nextDepth = suggestedNextDepth;
                          const elem = activeElementName || selectedGauge.structuralElement || 'Pile P-01';
                          const pfx = activeElementName
                            ? makePrefixFromName(activeElementName)
                            : makePrefixFromName(elem);
                          const dTag = formatDepthTag(nextDepth);
                          const prevNode =
                            sourceItems[sourceItems.length - 1]?.nodeSerialNumber ||
                            selectedGauge.nodeSerialNumber ||
                            'WV-NODE-401';
                          const nextNodePair = allocateNodeAndChannel(prevNode, 1, 1);
                          const nextNodeBase =
                            sourceItems.length >= 4
                              ? nextNodePair.nodeSerialNumber
                              : prevNode;

                          setDepthConfigTargetM(nextDepth);
                          setDepthConfigElement(elem);
                          setDepthConfigPrefix(pfx);
                          setDepthConfigGaugeType(
                            sourceItems[0]?.gaugeType ??
                              (isCageProfile ? 'sister_bar_vw' : selectedGauge.gaugeType)
                          );
                          setDepthConfigCageLengthM(
                            sourceItems[0]?.sketchPlacement?.cageDepthOrLengthM ??
                              selectedGauge.sketchPlacement?.cageDepthOrLengthM ??
                              20
                          );
                          setDepthConfigDiaOrWidthMm(
                            sourceItems[0]?.sketchPlacement?.cageDiameterOrWidthMm ??
                              selectedGauge.sketchPlacement?.cageDiameterOrWidthMm ??
                              (activeSketchKind === 'dwall_cage_profile' ? 2800 : 1000)
                          );
                          setDepthConfigRows(
                            sourceItems.map((g, i) => {
                              const slotId =
                                g.sketchPlacement?.slotId ??
                                availableSlots[i % availableSlots.length]?.id ??
                                '';
                              const slot = availableSlots.find((s) => s.id === slotId);
                              const code = slot
                                ? getSlotShortCode(slot.id, slot.shortLabel)
                                : `G${i + 1}`;
                              return {
                                rowKey: `dup-${slotId}-${i}-${Date.now()}`,
                                existingId: 'new',
                                slotId,
                                gaugeId: `${pfx}-${code}-${dTag}${project.unit}`,
                                serialNumber: '',
                                nodeSerialNumber: nextNodeBase,
                                nodeChannelNumber: `CH${i + 1}`,
                                zeroFrequencyHz: 850.0,
                                zeroTempC: 15.0,
                              };
                            })
                          );
                          setShowDepthConfig(true);
                          onNotify(
                            `Copied ${sourceItems.length}-bar layout from ${sourceDepth}${project.unit} to new depth ${nextDepth}${project.unit}. Enter serials & click Save.`
                          );
                        };

                        const loadDepthIntoEditor = (d: number) => {
                          setDepthConfigTargetM(d);
                          const atDepth = assignedToProfile.filter((g) =>
                            sameDepth(g.sketchPlacement?.depthOrStationM, d)
                          );
                          const nodeBase =
                            depthConfigRows[0]?.nodeSerialNumber ||
                            selectedGauge.nodeSerialNumber ||
                            'WV-NODE-401';
                          if (atDepth.length > 0) {
                            setDepthConfigRows(
                              atDepth.map((g, i) =>
                                buildRowFromGauge(
                                  g,
                                  availableSlots[i % availableSlots.length]?.id ?? ''
                                )
                              )
                            );
                          } else {
                            setDepthConfigRows(
                              buildNewRowsForSlots(
                                getDefaultPresetSlots(),
                                d,
                                depthConfigPrefix,
                                nodeBase
                              )
                            );
                          }
                        };

                        const applySlotPreset = (slotIds: string[]) => {
                          const nodeBase =
                            depthConfigRows[0]?.nodeSerialNumber ||
                            selectedGauge.nodeSerialNumber ||
                            'WV-NODE-401';
                          const dTag = formatDepthTag(depthConfigTargetM);
                          const pfx = depthConfigPrefix.trim() || 'SB';

                          setDepthConfigRows((prev) =>
                            slotIds.map((slotId, idx) => {
                              const slot = availableSlots.find((s) => s.id === slotId);
                              const code = slot
                                ? getSlotShortCode(slot.id, slot.shortLabel)
                                : `G${idx + 1}`;
                              const existingRow = prev[idx];
                              if (existingRow) {
                                return {
                                  ...existingRow,
                                  slotId,
                                  gaugeId:
                                    existingRow.existingId === 'new'
                                      ? `${pfx}-${code}-${dTag}${project.unit}`
                                      : existingRow.gaugeId,
                                };
                              }
                              return {
                                rowKey: `new-${slotId}-${idx}-${Date.now()}`,
                                existingId: 'new',
                                slotId,
                                gaugeId: `${pfx}-${code}-${dTag}${project.unit}`,
                                serialNumber: '',
                                nodeSerialNumber: nodeBase,
                                nodeChannelNumber: `CH${idx + 1}`,
                                zeroFrequencyHz: 850.0,
                                zeroTempC: 15.0,
                              };
                            })
                          );
                        };

                        const updateDepthRow = (
                          rowKey: string,
                          patch: Partial<DepthRingRow>
                        ) => {
                          setDepthConfigRows((prev) =>
                            prev.map((r) =>
                              r.rowKey === rowKey ? { ...r, ...patch } : r
                            )
                          );
                        };

                        const handleAssignExistingToRow = (
                          rowKey: string,
                          selectedExistingId: string
                        ) => {
                          if (selectedExistingId === 'new') {
                            setDepthConfigRows((prev) =>
                              prev.map((r) => {
                                if (r.rowKey !== rowKey) return r;
                                const slot = availableSlots.find((s) => s.id === r.slotId);
                                const code = slot
                                  ? getSlotShortCode(slot.id, slot.shortLabel)
                                  : 'G';
                                const dTag = formatDepthTag(depthConfigTargetM);
                                return {
                                  ...r,
                                  existingId: 'new',
                                  gaugeId: `${depthConfigPrefix.trim() || 'SB'}-${code}-${dTag}${project.unit}`,
                                  serialNumber: '',
                                };
                              })
                            );
                            return;
                          }
                          const found = gauges.find((g) => g.id === selectedExistingId);
                          if (!found) return;
                          updateDepthRow(rowKey, {
                            existingId: found.id,
                            gaugeId: found.gaugeId,
                            serialNumber: found.serialNumber || '',
                            nodeSerialNumber: found.nodeSerialNumber || '',
                            nodeChannelNumber: found.nodeChannelNumber || 'CH1',
                            zeroFrequencyHz: found.zeroFrequencyHz ?? 850.0,
                            zeroTempC: found.zeroTempC ?? 15.0,
                          });
                        };

                        const handleAutoNumberChannels = () => {
                          const baseNode =
                            depthConfigRows[0]?.nodeSerialNumber.trim() || 'WV-NODE-401';
                          setDepthConfigRows((prev) =>
                            prev.map((r, i) => ({
                              ...r,
                              nodeSerialNumber: r.nodeSerialNumber.trim() || baseNode,
                              nodeChannelNumber: `CH${i + 1}`,
                            }))
                          );
                          onNotify('Assigned sequential channels (CH1, CH2…) to all rows.');
                        };

                        const handleAddDepthRow = () => {
                          const usedSlots = new Set(depthConfigRows.map((r) => r.slotId));
                          const nextSlot =
                            availableSlots.find((s) => !usedSlots.has(s.id)) ??
                            availableSlots[depthConfigRows.length % availableSlots.length];
                          const idx = depthConfigRows.length;
                          const code = nextSlot
                            ? getSlotShortCode(nextSlot.id, nextSlot.shortLabel)
                            : `G${idx + 1}`;
                          const dTag = formatDepthTag(depthConfigTargetM);
                          const nodeBase =
                            depthConfigRows[0]?.nodeSerialNumber ||
                            selectedGauge.nodeSerialNumber ||
                            'WV-NODE-401';
                          setDepthConfigRows((prev) => [
                            ...prev,
                            {
                              rowKey: `new-${Date.now()}-${idx}`,
                              existingId: 'new',
                              slotId: nextSlot?.id ?? '',
                              gaugeId: `${depthConfigPrefix.trim() || 'SB'}-${code}-${dTag}${project.unit}`,
                              serialNumber: '',
                              nodeSerialNumber: nodeBase,
                              nodeChannelNumber: `CH${idx + 1}`,
                              zeroFrequencyHz: 850.0,
                              zeroTempC: 15.0,
                            },
                          ]);
                        };

                        const handleSaveDepthRing = () => {
                          if (depthConfigRows.length === 0) {
                            onNotify('Add at least one gauge row to assign.');
                            return;
                          }
                          const isVwSelected =
                            STRAIN_GAUGE_CATALOG[depthConfigGaugeType].sensingPrinciple ===
                            'Vibrating Wire';
                          const elem =
                            depthConfigElement.trim() ||
                            selectedGauge.structuralElement ||
                            'Pile Cage';
                          const nowIso = new Date().toISOString();

                          const updatedById = new Map<string, StrainGaugeRecord>();
                          const created: StrainGaugeRecord[] = [];
                          const usedIds = new Set(
                            gauges
                              .filter(
                                (g) =>
                                  !depthConfigRows.some((r) => r.existingId === g.id)
                              )
                              .map((g) => g.gaugeId.toLowerCase())
                          );

                          for (const row of depthConfigRows) {
                            const slot = availableSlots.find((s) => s.id === row.slotId);
                            const slotLabel = slot?.label ?? row.slotId;
                            const placement = {
                              sketchKind: activeSketchKind,
                              slotId: slot?.id,
                              slotLabel,
                              depthOrStationM: depthConfigTargetM,
                              ...(isCageProfile
                                ? {
                                    cageDepthOrLengthM: depthConfigCageLengthM,
                                    cageDiameterOrWidthMm: depthConfigDiaOrWidthMm,
                                  }
                                : {}),
                            };

                            if (row.existingId !== 'new') {
                              const orig = gauges.find((g) => g.id === row.existingId);
                              if (orig) {
                                const origIsVw =
                                  STRAIN_GAUGE_CATALOG[orig.gaugeType].sensingPrinciple ===
                                  'Vibrating Wire';
                                const hzVal =
                                  origIsVw && row.zeroFrequencyHz != null
                                    ? row.zeroFrequencyHz
                                    : orig.zeroFrequencyHz;
                                updatedById.set(orig.id, {
                                  ...orig,
                                  gaugeId: row.gaugeId.trim() || orig.gaugeId,
                                  serialNumber: row.serialNumber.trim(),
                                  structuralElement: elem,
                                  location: `${slotLabel} @ ${depthConfigTargetM} ${project.unit}`,
                                  nodeSerialNumber: row.nodeSerialNumber.trim(),
                                  nodeChannelNumber: row.nodeChannelNumber.trim(),
                                  zeroFrequencyHz: hzVal,
                                  zeroDigits:
                                    origIsVw && hzVal != null
                                      ? hzToDigits(hzVal)
                                      : orig.zeroDigits,
                                  zeroTempC: row.zeroTempC,
                                  sketchPlacement: placement,
                                  updatedAt: nowIso,
                                });
                                continue;
                              }
                            }

                            let candidateId =
                              row.gaugeId.trim() ||
                              `${depthConfigPrefix.trim() || 'SB'}-${depthConfigTargetM}${project.unit}`;
                            let suffix = 2;
                            while (usedIds.has(candidateId.toLowerCase())) {
                              candidateId = `${row.gaugeId.trim() || 'SB'}-${suffix}`;
                              suffix += 1;
                            }
                            usedIds.add(candidateId.toLowerCase());

                            const g = createDefaultStrainGauge(
                              depthConfigGaugeType,
                              candidateId
                            );
                            g.serialNumber = row.serialNumber.trim();
                            g.structuralElement = elem;
                            g.location = `${slotLabel} @ ${depthConfigTargetM} ${project.unit}`;
                            g.nodeSerialNumber = row.nodeSerialNumber.trim();
                            g.nodeChannelNumber = row.nodeChannelNumber.trim();
                            g.gatewaySerialNumber = selectedGauge.gatewaySerialNumber || '';
                            if (isVwSelected && row.zeroFrequencyHz != null) {
                              g.zeroFrequencyHz = row.zeroFrequencyHz;
                              g.zeroDigits = hzToDigits(row.zeroFrequencyHz);
                            }
                            g.zeroTempC = row.zeroTempC;
                            g.sketchPlacement = placement;
                            created.push(g);
                          }

                          const nextGauges = [
                            ...gauges.map((g) => updatedById.get(g.id) ?? g),
                            ...created,
                          ];
                          saveGauges(nextGauges);
                          const focusId =
                            created[0]?.id ?? [...updatedById.keys()][0] ?? selectedId;
                          if (focusId) setSelectedId(focusId);
                          setShowDepthConfig(false);
                          onNotify(
                            `Assigned ${depthConfigRows.length} gauge(s) at ${depthConfigTargetM} ${project.unit} to the drawing (${updatedById.size} updated, ${created.length} created).`
                          );
                        };

                        const isVwConfig =
                          STRAIN_GAUGE_CATALOG[depthConfigGaugeType].sensingPrinciple ===
                          'Vibrating Wire';

                        return (
                          <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                                <span className="font-semibold text-slate-700">
                                  {activeElementName || (isCageProfile ? 'This Cage' : 'This Profile')}:
                                </span>
                                <span>
                                  {existingDepthLevels.length > 0
                                    ? `${existingDepthLevels.length} depth level(s) · ${assignedToProfile.length} SG`
                                    : `${assignedToProfile.length} SG`}
                                </span>
                                {existingDepthLevels.map((lvl) => (
                                  <button
                                    key={lvl.depth}
                                    type="button"
                                    onClick={() => openDepthConfigurator(lvl.depth)}
                                    className="rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                                    title={`Edit all gauges at ${lvl.depth} ${project.unit}`}
                                  >
                                    {lvl.depth}
                                    {project.unit} ({lvl.count} SG)
                                  </button>
                                ))}
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openDepthConfigurator(suggestedNextDepth)}
                                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-sky-600 bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  Add Depth Level ({suggestedNextDepth}
                                  {project.unit})
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    showDepthConfig
                                      ? setShowDepthConfig(false)
                                      : openDepthConfigurator()
                                  }
                                  className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                                    showDepthConfig
                                      ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                      : 'bg-sky-700 text-white hover:bg-sky-800'
                                  }`}
                                >
                                  <Layers className="w-3.5 h-3.5" />
                                  {showDepthConfig
                                    ? 'Close Editor'
                                    : isCageProfile
                                    ? 'Edit Depth Ring'
                                    : 'Edit Station'}
                                </button>
                              </div>
                            </div>

                            {showDepthConfig && (
                              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-4">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <h4 className="text-xs font-bold text-sky-950 uppercase tracking-wide">
                                      Configure Sister Bars / Gauges at Same{' '}
                                      {isCageProfile ? 'Depth' : 'Station'} —{' '}
                                      {depthConfigTargetM} {project.unit}
                                    </h4>
                                    <p className="text-[11px] text-sky-900/80 mt-0.5">
                                      Configure each gauge individually (for example 4 sister bars around the cage at the same depth), pick existing gauges or create new ones, and assign all of them to the drawing in one step.
                                    </p>
                                  </div>
                                  <span className="rounded-md bg-white border border-sky-200 px-2.5 py-1 text-[11px] font-bold text-sky-900">
                                    {depthConfigRows.length} gauge
                                    {depthConfigRows.length === 1 ? '' : 's'} at {depthConfigTargetM}
                                    {project.unit}
                                  </span>
                                </div>

                                {/* Level Settings */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      {isCageProfile
                                        ? `Depth (${project.unit} bgl)`
                                        : `Station (${project.unit})`}
                                    </label>
                                    <DecimalInput
                                      value={depthConfigTargetM}
                                      min={0}
                                      emptyFallback={6}
                                      onCommit={(val) =>
                                        loadDepthIntoEditor(val ?? depthConfigTargetM)
                                      }
                                      className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono font-bold text-sky-900"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      Element / Cage
                                    </label>
                                    <input
                                      type="text"
                                      value={depthConfigElement}
                                      onChange={(e) => setDepthConfigElement(e.target.value)}
                                      placeholder="e.g. Pile P-01"
                                      className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      ID Prefix (for new)
                                    </label>
                                    <input
                                      type="text"
                                      value={depthConfigPrefix}
                                      onChange={(e) => setDepthConfigPrefix(e.target.value)}
                                      placeholder="e.g. SB-P01"
                                      className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                    />
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      Gauge Type (for new rows)
                                    </label>
                                    <select
                                      value={depthConfigGaugeType}
                                      onChange={(e) =>
                                        setDepthConfigGaugeType(
                                          e.target.value as StrainGaugeType
                                        )
                                      }
                                      className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium"
                                    >
                                      {STRAIN_GAUGE_TYPE_LIST.map((t) => (
                                        <option key={t.id} value={t.id}>
                                          {t.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>

                                {/* Quick Layout Presets */}
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-semibold text-slate-600 mr-1">
                                      Ring Layout:
                                    </span>
                                    {activeSketchKind === 'pile_cage_profile' && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => applySlotPreset(['bar_n', 'bar_s'])}
                                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                        >
                                          2 Opposite (N/S)
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            applySlotPreset([
                                              'bar_n',
                                              'bar_e',
                                              'bar_s',
                                              'bar_w',
                                            ])
                                          }
                                          className="rounded border border-sky-400 bg-sky-100/70 px-2 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
                                        >
                                          4 Cardinal (N/E/S/W)
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            applySlotPreset([
                                              'bar_ne',
                                              'bar_se',
                                              'bar_sw',
                                              'bar_nw',
                                            ])
                                          }
                                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                        >
                                          4 Diagonal (NE/SE/SW/NW)
                                        </button>
                                      </>
                                    )}
                                    {activeSketchKind === 'dwall_cage_profile' && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => applySlotPreset(['exc_c', 'ret_c'])}
                                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                        >
                                          2 Center (EXC/RET)
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            applySlotPreset([
                                              'exc_l',
                                              'exc_r',
                                              'ret_l',
                                              'ret_r',
                                            ])
                                          }
                                          className="rounded border border-sky-400 bg-sky-100/70 px-2 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
                                        >
                                          4 Corners (EXC/RET L&amp;R)
                                        </button>
                                      </>
                                    )}
                                    {!isCageProfile && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          applySlotPreset(
                                            availableSlots.slice(0, 4).map((s) => s.id)
                                          )
                                        }
                                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                      >
                                        Preset 4 Positions
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={handleAddDepthRow}
                                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                    >
                                      <Plus className="w-3 h-3" />
                                      Add Gauge
                                    </button>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={handleAutoNumberChannels}
                                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    Auto-number CH1–CH{depthConfigRows.length}
                                  </button>
                                </div>

                                {/* Per-Gauge Editable Configuration Table */}
                                <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
                                  <table className="w-full text-left text-xs min-w-[780px]">
                                    <thead className="bg-slate-50 border-b border-slate-200 text-[10.5px] font-semibold uppercase tracking-wide text-slate-600">
                                      <tr>
                                        <th className="px-2.5 py-2 w-[150px]">Source</th>
                                        <th className="px-2 py-2 w-[128px]">Position on Drawing</th>
                                        <th className="px-2 py-2 w-[125px]">Gauge ID</th>
                                        <th className="px-2 py-2 w-[100px]">Serial #</th>
                                        <th className="px-2 py-2 w-[120px]">Node Serial #</th>
                                        <th className="px-2 py-2 w-[70px]">Channel</th>
                                        {isVwConfig && (
                                          <th className="px-2 py-2 w-[82px]">Zero Hz</th>
                                        )}
                                        <th className="px-2 py-2 w-[68px]">Zero °C</th>
                                        <th className="px-2 py-2 w-8 text-center"></th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {depthConfigRows.map((row) => (
                                        <tr key={row.rowKey} className="align-middle">
                                          <td className="px-2.5 py-2">
                                            <select
                                              value={row.existingId}
                                              onChange={(e) =>
                                                handleAssignExistingToRow(
                                                  row.rowKey,
                                                  e.target.value
                                                )
                                              }
                                              className="w-full min-h-[32px] rounded border border-slate-300 bg-white px-1.5 text-[11px]"
                                            >
                                              <option value="new">+ Create New</option>
                                              {gauges.map((g) => (
                                                <option key={g.id} value={g.id}>
                                                  {g.gaugeId}
                                                  {g.sketchPlacement?.depthOrStationM != null
                                                    ? ` (${g.sketchPlacement.depthOrStationM}${project.unit})`
                                                    : ''}
                                                </option>
                                              ))}
                                            </select>
                                          </td>
                                          <td className="px-2 py-2">
                                            <select
                                              value={row.slotId}
                                              onChange={(e) => {
                                                const nextSlotId = e.target.value;
                                                const slot = availableSlots.find(
                                                  (s) => s.id === nextSlotId
                                                );
                                                const code = slot
                                                  ? getSlotShortCode(
                                                      slot.id,
                                                      slot.shortLabel
                                                    )
                                                  : '';
                                                const dTag =
                                                  formatDepthTag(depthConfigTargetM);
                                                updateDepthRow(row.rowKey, {
                                                  slotId: nextSlotId,
                                                  ...(row.existingId === 'new' && code
                                                    ? {
                                                        gaugeId: `${
                                                          depthConfigPrefix.trim() || 'SB'
                                                        }-${code}-${dTag}${project.unit}`,
                                                      }
                                                    : {}),
                                                });
                                              }}
                                              className="w-full min-h-[32px] rounded border border-slate-300 bg-white px-1.5 text-[11px] font-semibold"
                                            >
                                              {availableSlots.map((s) => (
                                                <option key={s.id} value={s.id}>
                                                  {s.shortLabel}
                                                </option>
                                              ))}
                                            </select>
                                          </td>
                                          <td className="px-2 py-2">
                                            <input
                                              type="text"
                                              value={row.gaugeId}
                                              onChange={(e) =>
                                                updateDepthRow(row.rowKey, {
                                                  gaugeId: e.target.value,
                                                })
                                              }
                                              className="w-full min-h-[32px] rounded border border-slate-300 px-2 text-[11px] font-mono"
                                            />
                                          </td>
                                          <td className="px-2 py-2">
                                            <input
                                              type="text"
                                              value={row.serialNumber}
                                              onChange={(e) =>
                                                updateDepthRow(row.rowKey, {
                                                  serialNumber: e.target.value,
                                                })
                                              }
                                              placeholder="S/N"
                                              className="w-full min-h-[32px] rounded border border-slate-300 px-2 text-[11px] font-mono"
                                            />
                                          </td>
                                          <td className="px-2 py-2">
                                            <input
                                              type="text"
                                              value={row.nodeSerialNumber}
                                              onChange={(e) =>
                                                updateDepthRow(row.rowKey, {
                                                  nodeSerialNumber: e.target.value,
                                                })
                                              }
                                              placeholder="WV-NODE-401"
                                              className="w-full min-h-[32px] rounded border border-slate-300 px-2 text-[11px] font-mono"
                                            />
                                          </td>
                                          <td className="px-2 py-2">
                                            <input
                                              type="text"
                                              value={row.nodeChannelNumber}
                                              onChange={(e) =>
                                                updateDepthRow(row.rowKey, {
                                                  nodeChannelNumber: e.target.value,
                                                })
                                              }
                                              placeholder="CH1"
                                              className="w-full min-h-[32px] rounded border border-slate-300 px-2 text-[11px] font-mono"
                                            />
                                          </td>
                                          {isVwConfig && (
                                            <td className="px-2 py-2">
                                              <DecimalInput
                                                value={row.zeroFrequencyHz}
                                                min={0}
                                                onCommit={(val) =>
                                                  updateDepthRow(row.rowKey, {
                                                    zeroFrequencyHz: val,
                                                  })
                                                }
                                                placeholder="850"
                                                className="w-full min-h-[32px] rounded border border-slate-300 px-2 text-[11px] font-mono"
                                              />
                                            </td>
                                          )}
                                          <td className="px-2 py-2">
                                            <DecimalInput
                                              value={row.zeroTempC}
                                              onCommit={(val) =>
                                                updateDepthRow(row.rowKey, {
                                                  zeroTempC: val,
                                                })
                                              }
                                              placeholder="15"
                                              className="w-full min-h-[32px] rounded border border-slate-300 px-2 text-[11px] font-mono"
                                            />
                                          </td>
                                          <td className="px-2 py-2 text-center">
                                            <button
                                              type="button"
                                              title="Remove row"
                                              onClick={() =>
                                                setDepthConfigRows((prev) =>
                                                  prev.filter(
                                                    (r) => r.rowKey !== row.rowKey
                                                  )
                                                )
                                              }
                                              className="inline-flex items-center justify-center rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </td>
                                        </tr>
                                      ))}
                                      {depthConfigRows.length === 0 && (
                                        <tr>
                                          <td
                                            colSpan={isVwConfig ? 9 : 8}
                                            className="px-3 py-4 text-center text-xs text-slate-500"
                                          >
                                            No rows — click a preset (e.g. 4 Cardinal) or &ldquo;+ Add Gauge&rdquo;.
                                          </td>
                                        </tr>
                                      )}
                                    </tbody>
                                  </table>
                                </div>

                                {isCageProfile && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                    <div>
                                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                        Cage Length ({project.unit})
                                      </label>
                                      <DecimalInput
                                        value={depthConfigCageLengthM}
                                        min={1}
                                        emptyFallback={20}
                                        onCommit={(val) =>
                                          setDepthConfigCageLengthM(val ?? 20)
                                        }
                                        className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                        {activeSketchKind === 'dwall_cage_profile'
                                          ? 'Panel Width (mm)'
                                          : 'Pile Diameter (mm)'}
                                      </label>
                                      <DecimalInput
                                        value={depthConfigDiaOrWidthMm}
                                        min={200}
                                        emptyFallback={
                                          activeSketchKind === 'dwall_cage_profile'
                                            ? 2800
                                            : 1000
                                        }
                                        onCommit={(val) =>
                                          setDepthConfigDiaOrWidthMm(
                                            val ??
                                              (activeSketchKind === 'dwall_cage_profile'
                                                ? 2800
                                                : 1000)
                                          )
                                        }
                                        className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                      />
                                    </div>
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-sky-200/80">
                                  <p className="text-[11px] text-slate-600">
                                    Existing rows update in place; <strong>+ Create New</strong> rows are added and assigned to{' '}
                                    <strong>
                                      {depthConfigTargetM} {project.unit}
                                    </strong>{' '}
                                    on the drawing.
                                  </p>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setShowDepthConfig(false)}
                                      className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      disabled={depthConfigRows.length === 0}
                                      onClick={handleSaveDepthRing}
                                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      Save &amp; Assign {depthConfigRows.length} Gauge
                                      {depthConfigRows.length === 1 ? '' : 's'} to Drawing
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Summary Table Grouped by Depth Level for Active Pile / Structure */}
                            {assignedToProfile.length > 0 && (
                              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                                  <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                                    {activeElementName ||
                                      (isCageProfile ? 'This Cage' : 'This Profile')}{' '}
                                    — {existingDepthLevels.length} Depth Level
                                    {existingDepthLevels.length === 1 ? '' : 's'} ·{' '}
                                    {assignedToProfile.length} Gauge
                                    {assignedToProfile.length === 1 ? '' : 's'}
                                  </h4>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        existingDepthLevels.length > 0
                                          ? duplicateDepthLevelToNew(
                                              existingDepthLevels[
                                                existingDepthLevels.length - 1
                                              ].depth
                                            )
                                          : openDepthConfigurator(suggestedNextDepth)
                                      }
                                      className="inline-flex items-center gap-1 rounded border border-sky-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-50"
                                    >
                                      <Plus className="w-3 h-3" />
                                      Add Another Depth
                                    </button>
                                  </div>
                                </div>
                                <div className="overflow-x-auto max-h-80">
                                  <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50/70 text-[11px] font-semibold text-slate-600 sticky top-0 border-b border-slate-200">
                                      <tr>
                                        <th className="px-3 py-2">Gauge ID</th>
                                        <th className="px-3 py-2">Bar / Location</th>
                                        <th className="px-3 py-2">Serial #</th>
                                        <th className="px-3 py-2">Node / Channel</th>
                                        <th className="px-3 py-2 text-right">Zero Hz</th>
                                        <th className="px-3 py-2 text-right">Latest (με)</th>
                                        <th className="px-2 py-2 text-center w-10">Del</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {existingDepthLevels.map((lvl) => (
                                        <React.Fragment key={`grp-${lvl.depth}`}>
                                          <tr className="bg-slate-100/80 border-t border-slate-200">
                                            <td colSpan={7} className="px-3 py-1.5">
                                              <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="text-[11px] font-bold text-slate-800 font-mono">
                                                  {isCageProfile
                                                    ? `Depth ${lvl.depth} ${project.unit} bgl`
                                                    : `Station ${lvl.depth} ${project.unit}`}{' '}
                                                  <span className="font-sans font-medium text-slate-500">
                                                    · {lvl.count} gauge
                                                    {lvl.count === 1 ? '' : 's'}
                                                  </span>
                                                </span>
                                                <div className="flex items-center gap-1.5">
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      openDepthConfigurator(lvl.depth)
                                                    }
                                                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-slate-700 hover:bg-sky-50 hover:border-sky-300"
                                                  >
                                                    Edit Ring
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      duplicateDepthLevelToNew(lvl.depth)
                                                    }
                                                    className="inline-flex items-center gap-1 rounded border border-teal-300 bg-teal-50 px-2 py-0.5 text-[10.5px] font-semibold text-teal-800 hover:bg-teal-100"
                                                    title={`Copy this ${lvl.count}-bar layout to ${suggestedNextDepth} ${project.unit}`}
                                                  >
                                                    <Copy className="w-2.5 h-2.5" />
                                                    Copy to New Depth
                                                  </button>
                                                </div>
                                              </div>
                                            </td>
                                          </tr>
                                          {lvl.items.map((g) => {
                                            const isActiveRow = g.id === selectedGauge.id;
                                            const sortedR =
                                              sortStrainReadingsChronologically(
                                                g.readings
                                              );
                                            const latestR =
                                              sortedR.length > 0
                                                ? sortedR[sortedR.length - 1]
                                                : null;
                                            const latestComp = latestR
                                              ? computeStrainReading(g, latestR)
                                              : null;
                                            const slotObj = availableSlots.find(
                                              (s) => s.id === g.sketchPlacement?.slotId
                                            );
                                            return (
                                              <tr
                                                key={g.id}
                                                onClick={() => setSelectedId(g.id)}
                                                className={`cursor-pointer transition-colors ${
                                                  isActiveRow
                                                    ? 'bg-sky-50 font-medium'
                                                    : 'hover:bg-slate-50'
                                                }`}
                                              >
                                                <td className="px-3 py-2 font-mono text-slate-900 whitespace-nowrap">
                                                  {g.gaugeId}
                                                </td>
                                                <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                                                  {slotObj?.shortLabel ??
                                                    g.sketchPlacement?.slotLabel ??
                                                    'Unassigned'}
                                                </td>
                                                <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                                                  {g.serialNumber || '—'}
                                                </td>
                                                <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                                                  {g.nodeSerialNumber
                                                    ? `${g.nodeSerialNumber}${
                                                        g.nodeChannelNumber
                                                          ? ` / ${g.nodeChannelNumber}`
                                                          : ''
                                                      }`
                                                    : g.nodeChannelNumber || '—'}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono text-slate-700 whitespace-nowrap">
                                                  {g.zeroFrequencyHz != null
                                                    ? g.zeroFrequencyHz.toFixed(1)
                                                    : '—'}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono text-slate-800 whitespace-nowrap">
                                                  {latestComp?.loadMicrostrain != null
                                                    ? latestComp.loadMicrostrain.toFixed(1)
                                                    : '—'}
                                                </td>
                                                <td
                                                  className="px-2 py-2 text-center"
                                                  onClick={(e) => e.stopPropagation()}
                                                >
                                                  <button
                                                    type="button"
                                                    title={`Delete ${g.gaugeId}`}
                                                    onClick={() => handleDeleteGauge(g.id)}
                                                    className="inline-flex items-center justify-center rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                                  >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                  </button>
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </React.Fragment>
                                      ))}
                                      {assignedToProfile
                                        .filter(
                                          (g) =>
                                            g.sketchPlacement?.depthOrStationM === null ||
                                            g.sketchPlacement?.depthOrStationM === undefined
                                        )
                                        .map((g) => {
                                          const isActiveRow = g.id === selectedGauge.id;
                                          const slotObj = availableSlots.find(
                                            (s) => s.id === g.sketchPlacement?.slotId
                                          );
                                          return (
                                            <tr
                                              key={g.id}
                                              onClick={() => setSelectedId(g.id)}
                                              className={`cursor-pointer transition-colors ${
                                                isActiveRow
                                                  ? 'bg-sky-50 font-medium'
                                                  : 'hover:bg-slate-50'
                                              }`}
                                            >
                                              <td className="px-3 py-2 font-mono text-slate-900 whitespace-nowrap">
                                                {g.gaugeId}
                                              </td>
                                              <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                                                {slotObj?.shortLabel ??
                                                  g.sketchPlacement?.slotLabel ??
                                                  'No depth set'}
                                              </td>
                                              <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                                                {g.serialNumber || '—'}
                                              </td>
                                              <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                                                {g.nodeSerialNumber
                                                  ? `${g.nodeSerialNumber}${
                                                      g.nodeChannelNumber
                                                        ? ` / ${g.nodeChannelNumber}`
                                                        : ''
                                                    }`
                                                  : g.nodeChannelNumber || '—'}
                                              </td>
                                              <td className="px-3 py-2 text-right font-mono text-slate-700 whitespace-nowrap">
                                                {g.zeroFrequencyHz != null
                                                  ? g.zeroFrequencyHz.toFixed(1)
                                                  : '—'}
                                              </td>
                                              <td className="px-3 py-2 text-right font-mono text-slate-800 whitespace-nowrap">
                                                —
                                              </td>
                                              <td
                                                className="px-2 py-2 text-center"
                                                onClick={(e) => e.stopPropagation()}
                                              >
                                                <button
                                                  type="button"
                                                  title={`Delete ${g.gaugeId}`}
                                                  onClick={() => handleDeleteGauge(g.id)}
                                                  className="inline-flex items-center justify-center rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}
              </div>

              {/* Specification & Calibration Form */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900">
                    1. Gauge Identification &amp; Mounting Geometry
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Gauge ID
                      </label>
                      <input
                        type="text"
                        value={selectedGauge.gaugeId}
                        onChange={(e) =>
                          updateGauge((g) => ({ ...g, gaugeId: e.target.value }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Strain Gauge Type
                      </label>
                      <select
                        value={selectedGauge.gaugeType}
                        onChange={(e) => {
                          const nextType = e.target.value as StrainGaugeType;
                          const nextSpec = STRAIN_GAUGE_CATALOG[nextType];
                          const nextSub = STRAIN_SUBSTRATE_SPECS[nextSpec.defaultSubstrate];
                          const nextChecklist: Record<string, boolean> = {};
                          for (const c of nextSpec.checklistItems) {
                            nextChecklist[c.key] = false;
                          }
                          updateGauge((g) => ({
                            ...g,
                            gaugeType: nextType,
                            gaugeLengthMm: nextSpec.defaultGaugeLengthMm,
                            gaugeFactor: nextSpec.defaultGaugeFactor,
                            batchFactor: nextSpec.defaultBatchFactor,
                            thermalCoeffGauge: nextSpec.defaultThermalCoeffGauge,
                            substrateMaterial: nextSpec.defaultSubstrate,
                            thermalCoeffSubstrate: nextSub.alphaPpmPerC,
                            youngsModulusGpa: nextSub.typicalYoungsGpa,
                            rebarDiameterMm: nextType === 'sister_bar_vw' ? 16 : null,
                            bridgeConfig: nextType === 'foil_resistance' ? 'quarter' : undefined,
                            resistanceOhms: nextType === 'foil_resistance' ? 120 : undefined,
                            installationChecklist: nextChecklist,
                          }));
                        }}
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                      >
                        {STRAIN_GAUGE_TYPE_LIST.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Manufacturer
                      </label>
                      <input
                        type="text"
                        value={selectedGauge.manufacturer}
                        onChange={(e) =>
                          updateGauge((g) => ({ ...g, manufacturer: e.target.value }))
                        }
                        placeholder="e.g. Geokon, RST, Sisgeo, HBM"
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Model &amp; Serial No.
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={selectedGauge.model}
                          onChange={(e) =>
                            updateGauge((g) => ({ ...g, model: e.target.value }))
                          }
                          placeholder="Model"
                          className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm"
                        />
                        <input
                          type="text"
                          value={selectedGauge.serialNumber}
                          onChange={(e) =>
                            updateGauge((g) => ({ ...g, serialNumber: e.target.value }))
                          }
                          placeholder="Serial No."
                          className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Structural Element
                      </label>
                      <input
                        type="text"
                        value={selectedGauge.structuralElement}
                        onChange={(e) =>
                          updateGauge((g) => ({
                            ...g,
                            structuralElement: e.target.value,
                          }))
                        }
                        placeholder="e.g. Prop P1 Top Flange (610×12.5 CHS) / D-Wall Panel P04"
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Location / Chainage
                      </label>
                      <input
                        type="text"
                        value={selectedGauge.location}
                        onChange={(e) =>
                          updateGauge((g) => ({ ...g, location: e.target.value }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Installation Date &amp; Time
                      </label>
                      <input
                        type="datetime-local"
                        value={selectedGauge.installationDate}
                        onChange={(e) =>
                          updateGauge((g) => ({
                            ...g,
                            installationDate: e.target.value,
                          }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Orientation / Axis
                      </label>
                      <select
                        value={selectedGauge.orientation}
                        onChange={(e) =>
                          updateGauge((g) => ({
                            ...g,
                            orientation: e.target.value as StrainGaugeOrientation,
                          }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                      >
                        {(
                          Object.entries(STRAIN_ORIENTATION_LABELS) as Array<
                            [StrainGaugeOrientation, string]
                          >
                        ).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Substrate Material
                      </label>
                      <select
                        value={selectedGauge.substrateMaterial}
                        onChange={(e) => {
                          const mat = e.target.value as StrainSubstrateMaterial;
                          const s = STRAIN_SUBSTRATE_SPECS[mat];
                          updateGauge((g) => ({
                            ...g,
                            substrateMaterial: mat,
                            thermalCoeffSubstrate: s.alphaPpmPerC,
                            youngsModulusGpa: s.typicalYoungsGpa,
                          }));
                        }}
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                      >
                        {(
                          Object.entries(STRAIN_SUBSTRATE_SPECS) as Array<
                            [StrainSubstrateMaterial, { label: string }]
                          >
                        ).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Gauge Length (mm)
                      </label>
                      <DecimalInput
                        value={selectedGauge.gaugeLengthMm}
                        onCommit={(v) =>
                          updateGauge((g) => ({ ...g, gaugeLengthMm: v ?? 150 }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                      />
                    </div>
                    {selectedGauge.gaugeType === 'sister_bar_vw' && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Sister Bar Diameter (mm)
                        </label>
                        <DecimalInput
                          value={selectedGauge.rebarDiameterMm ?? 16}
                          onCommit={(v) =>
                            updateGauge((g) => ({ ...g, rebarDiameterMm: v }))
                          }
                          className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                        />
                      </div>
                    )}
                    {selectedGauge.gaugeType === 'foil_resistance' && (
                      <>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Wheatstone Bridge Config
                          </label>
                          <select
                            value={selectedGauge.bridgeConfig ?? 'quarter'}
                            onChange={(e) =>
                              updateGauge((g) => ({
                                ...g,
                                bridgeConfig: e.target.value as
                                  | 'quarter'
                                  | 'half'
                                  | 'full',
                              }))
                            }
                            className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                          >
                            <option value="quarter">Quarter Bridge (3-wire)</option>
                            <option value="half">Half Bridge (2 active)</option>
                            <option value="full">Full Bridge (4 active)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Nominal Resistance (Ω)
                          </label>
                          <select
                            value={selectedGauge.resistanceOhms ?? 120}
                            onChange={(e) =>
                              updateGauge((g) => ({
                                ...g,
                                resistanceOhms: Number(e.target.value) as
                                  | 120
                                  | 350
                                  | 1000,
                              }))
                            }
                            className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono"
                          >
                            <option value={120}>120 Ω</option>
                            <option value={350}>350 Ω</option>
                            <option value={1000}>1000 Ω</option>
                          </select>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Calibration, Zero Reference & Wireless Telemetry */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-slate-900">
                        2. Calibration, Thermal Compensation &amp; Telemetry
                      </h3>
                      {(selectedGauge.certificateFileName ||
                        selectedGauge.certificateNumber ||
                        selectedGauge.calibrationDate) && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-emerald-800">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Cert loaded
                          </span>
                          {selectedGauge.certificateFileName && (
                            <span className="font-mono text-slate-600 truncate max-w-[200px]">
                              {selectedGauge.certificateFileName}
                            </span>
                          )}
                          {selectedGauge.certificateNumber && (
                            <span className="font-mono text-slate-600">
                              #{selectedGauge.certificateNumber}
                            </span>
                          )}
                          {selectedGauge.calibrationDate && (
                            <span className="font-mono text-slate-600">
                              ({selectedGauge.calibrationDate})
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCertScanOpen(true)}
                        className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 text-xs font-semibold text-white hover:bg-sky-700"
                      >
                        <FileUp className="w-3.5 h-3.5" />
                        <span>
                          {selectedGauge.certificateFileName
                            ? 'Replace Cert (PDF/Photo)'
                            : 'Import Cert (PDF/Photo)'}
                        </span>
                      </button>
                      {spec.sensingPrinciple === 'Vibrating Wire' && (
                        <button
                          type="button"
                          onClick={() => setScanModalTarget('zero')}
                          className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-2.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                        >
                          <ScanLine className="w-3.5 h-3.5" />
                          <span>Scan Zero Reader</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {spec.sensingPrinciple === 'Fiber Optic (FBG)'
                          ? 'Sensitivity (pm/με)'
                          : 'Gauge Factor G'}
                      </label>
                      <DecimalInput
                        value={selectedGauge.gaugeFactor}
                        onCommit={(v) =>
                          updateGauge((g) => ({ ...g, gaugeFactor: v ?? 1 }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Batch Factor B
                      </label>
                      <DecimalInput
                        value={selectedGauge.batchFactor}
                        onCommit={(v) =>
                          updateGauge((g) => ({ ...g, batchFactor: v ?? 1 }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Modulus E (GPa)
                      </label>
                      <DecimalInput
                        value={selectedGauge.youngsModulusGpa}
                        onCommit={(v) =>
                          updateGauge((g) => ({ ...g, youngsModulusGpa: v }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        α_gauge (ppm/°C)
                      </label>
                      <DecimalInput
                        value={selectedGauge.thermalCoeffGauge}
                        allowNegative
                        onCommit={(v) =>
                          updateGauge((g) => ({
                            ...g,
                            thermalCoeffGauge: v ?? 12.2,
                          }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        α_substrate (ppm/°C)
                      </label>
                      <DecimalInput
                        value={selectedGauge.thermalCoeffSubstrate}
                        allowNegative
                        onCommit={(v) =>
                          updateGauge((g) => ({
                            ...g,
                            thermalCoeffSubstrate: v ?? 12.2,
                          }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Zero Temp T₀ (°C)
                      </label>
                      <DecimalInput
                        value={selectedGauge.zeroTempC}
                        allowNegative
                        onCommit={(v) =>
                          updateGauge((g) => ({ ...g, zeroTempC: v }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                      />
                    </div>

                    {spec.sensingPrinciple === 'Vibrating Wire' && (
                      <>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Zero Freq f₀ (Hz)
                          </label>
                          <DecimalInput
                            value={selectedGauge.zeroFrequencyHz}
                            onCommit={(v) =>
                              updateGauge((g) => ({
                                ...g,
                                zeroFrequencyHz: v,
                                zeroDigits: hzToDigits(v),
                              }))
                            }
                            className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Zero Digits R₀
                          </label>
                          <DecimalInput
                            value={selectedGauge.zeroDigits}
                            onCommit={(v) =>
                              updateGauge((g) => ({
                                ...g,
                                zeroDigits: v,
                                zeroFrequencyHz: digitsToHz(v),
                              }))
                            }
                            className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                          />
                        </div>
                      </>
                    )}

                    {selectedGauge.gaugeType === 'fiber_optic_fbg' && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Zero λ₀ (nm)
                        </label>
                        <DecimalInput
                          value={selectedGauge.zeroWavelengthNm}
                          onCommit={(v) =>
                            updateGauge((g) => ({ ...g, zeroWavelengthNm: v }))
                          }
                          className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Warning (±με)
                      </label>
                      <DecimalInput
                        value={selectedGauge.warningMicrostrain}
                        onCommit={(v) =>
                          updateGauge((g) => ({ ...g, warningMicrostrain: v }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Action (±με)
                      </label>
                      <DecimalInput
                        value={selectedGauge.actionMicrostrain}
                        onCommit={(v) =>
                          updateGauge((g) => ({ ...g, actionMicrostrain: v }))
                        }
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                      />
                    </div>
                  </div>

                  {/* Wireless Node Serial + Channel Number + Gateway */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <Cpu className="w-4 h-4 text-sky-700" />
                      Wireless Logger / Telemetry Assignment
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Node Serial Number
                        </label>
                        <input
                          type="text"
                          value={selectedGauge.nodeSerialNumber}
                          onChange={(e) =>
                            updateGauge((g) => ({
                              ...g,
                              nodeSerialNumber: e.target.value,
                            }))
                          }
                          placeholder="e.g. LT-VW-2104"
                          className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Channel Number
                        </label>
                        <input
                          type="text"
                          value={selectedGauge.nodeChannelNumber}
                          onChange={(e) =>
                            updateGauge((g) => ({
                              ...g,
                              nodeChannelNumber: e.target.value,
                            }))
                          }
                          placeholder="e.g. CH1"
                          className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Gateway Serial No.
                        </label>
                        <input
                          type="text"
                          value={selectedGauge.gatewaySerialNumber}
                          onChange={(e) =>
                            updateGauge((g) => ({
                              ...g,
                              gatewaySerialNumber: e.target.value,
                            }))
                          }
                          placeholder="e.g. GW-SITE-0094"
                          className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Verified Installation Procedure & QA Checklist */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <ClipboardCheck className="w-4 h-4 text-sky-700" />
                      Installation QA Checklist
                    </h3>
                    <span className="text-xs font-mono font-bold text-sky-800">
                      {checklistStats.done}/{checklistStats.total} ({checklistStats.pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-sky-600 transition-all"
                      style={{ width: `${checklistStats.pct}%` }}
                    />
                  </div>
                  <div className="space-y-2 pt-1">
                    {spec.checklistItems.map((item) => {
                      const checked = Boolean(
                        selectedGauge.installationChecklist?.[item.key]
                      );
                      return (
                        <label
                          key={item.key}
                          className={`flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition-colors ${
                            checked
                              ? 'border-emerald-200 bg-emerald-50/50'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              updateGauge((g) => ({
                                ...g,
                                installationChecklist: {
                                  ...g.installationChecklist,
                                  [item.key]: e.target.checked,
                                },
                              }))
                            }
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600"
                          />
                          <span className="text-xs sm:text-sm text-slate-800">
                            {item.label}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Info className="w-4 h-4 text-sky-700" />
                    Verified Field Procedure &amp; QA Notes
                  </h3>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-slate-700">
                    {spec.installationSteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-1.5">
                    <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Engineering QA Notes ({spec.shortLabel})
                    </div>
                    <ul className="list-disc list-inside space-y-1 text-xs text-amber-950">
                      {spec.qaNotes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Installation Field Notes
                    </label>
                    <textarea
                      rows={3}
                      value={selectedGauge.notes}
                      onChange={(e) =>
                        updateGauge((g) => ({ ...g, notes: e.target.value }))
                      }
                      placeholder="Record weld amperage, grout curing, cable routing, pair gauge ID..."
                      className="w-full rounded-lg border border-slate-300 p-2.5 text-xs sm:text-sm"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: READINGS & MICROSTRAIN CALCULATOR */}
          {activeTab === 'readings' && (
            <div className="space-y-5">
              {/* Live KPI Summary */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-xs font-semibold text-slate-500">
                    Latest Load Microstrain
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {latestComputed?.loadMicrostrain !== null &&
                    latestComputed?.loadMicrostrain !== undefined
                      ? `${latestComputed.loadMicrostrain > 0 ? '+' : ''}${latestComputed.loadMicrostrain.toFixed(1)} με`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    + Tension / − Compression
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-xs font-semibold text-slate-500">
                    Thermal Correction
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {latestComputed
                      ? `${latestComputed.thermalCorrectionMicrostrain >= 0 ? '+' : ''}${latestComputed.thermalCorrectionMicrostrain.toFixed(1)} με`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    ΔT = {latestComputed?.deltaTempC !== null && latestComputed?.deltaTempC !== undefined ? `${latestComputed.deltaTempC} °C` : '—'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-xs font-semibold text-slate-500">
                    Calculated Stress (σ = E·ε)
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {latestComputed?.stressMpa !== null &&
                    latestComputed?.stressMpa !== undefined
                      ? `${latestComputed.stressMpa > 0 ? '+' : ''}${latestComputed.stressMpa.toFixed(2)} MPa`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    E = {selectedGauge.youngsModulusGpa ?? '—'} GPa
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-xs font-semibold text-slate-500">
                    Trigger Status
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    {latestComputed?.status === 'action' ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-800">
                        <AlertTriangle className="w-3.5 h-3.5" /> ACTION EXCEEDED
                      </span>
                    ) : latestComputed?.status === 'warning' ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
                        <AlertTriangle className="w-3.5 h-3.5" /> WARNING
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
                        <CheckCircle2 className="w-3.5 h-3.5" /> NOMINAL
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Quick Reading Entry Form */}
              <form
                onSubmit={handleAddReading}
                className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Log New Strain Reading ({spec.sensingPrinciple})
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    {spec.sensingPrinciple === 'Vibrating Wire' && (
                      <button
                        type="button"
                        onClick={() => setScanModalTarget('new-reading')}
                        className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                      >
                        <ScanLine className="w-3.5 h-3.5" />
                        <span>Scan VW Reader Photo</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      disabled={selectedGauge.readings.length === 0}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                      Export Readings CSV
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Timestamp
                    </label>
                    <input
                      type="datetime-local"
                      value={readTime}
                      onChange={(e) => setReadTime(e.target.value)}
                      required
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm font-mono"
                    />
                  </div>

                  {spec.sensingPrinciple === 'Vibrating Wire' && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Frequency (Hz)
                        </label>
                        <DecimalInput
                          value={readHz}
                          onCommit={(v) => {
                            setReadHz(v);
                            setReadDigits(hzToDigits(v));
                          }}
                          placeholder="e.g. 825.4"
                          className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Digits (B-Scale = f²/1000)
                        </label>
                        <DecimalInput
                          value={readDigits}
                          onCommit={(v) => {
                            setReadDigits(v);
                            setReadHz(digitsToHz(v));
                          }}
                          placeholder="Auto-synced"
                          className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                        />
                      </div>
                    </>
                  )}

                  {selectedGauge.gaugeType === 'foil_resistance' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Bridge Output (mV/V)
                      </label>
                      <DecimalInput
                        value={readMvPerV}
                        allowNegative
                        onCommit={setReadMvPerV}
                        placeholder="e.g. 0.145"
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                      />
                    </div>
                  )}

                  {selectedGauge.gaugeType === 'fiber_optic_fbg' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Bragg Wavelength λ (nm)
                      </label>
                      <DecimalInput
                        value={readWavelength}
                        onCommit={setReadWavelength}
                        placeholder="e.g. 1545.38"
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Direct με Override (optional)
                    </label>
                    <DecimalInput
                      value={readDirectUe}
                      allowNegative
                      onCommit={setReadDirectUe}
                      placeholder="Leave blank to calculate"
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Temperature (°C)
                    </label>
                    <DecimalInput
                      value={readTemp}
                      allowNegative
                      onCommit={setReadTemp}
                      placeholder="e.g. 12.5"
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Operator
                    </label>
                    <input
                      type="text"
                      value={readOperator}
                      onChange={(e) => setReadOperator(e.target.value)}
                      placeholder="Initials / Name"
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Construction / Field Note
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={readNotes}
                        onChange={(e) => setReadNotes(e.target.value)}
                        placeholder="e.g. Stage 3 excavation, preload jacking..."
                        className="flex-1 min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                      />
                      <button
                        type="submit"
                        className="min-h-[42px] rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700 shrink-0"
                      >
                        Add Reading
                      </button>
                    </div>
                  </div>
                </div>
              </form>

              {/* Microstrain & Temperature Trend Chart */}
              {chartPlot && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Load Microstrain (με) &amp; Temperature Trend
                    </h3>
                    <div className="flex items-center gap-4 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-sky-600 inline-block" /> Load Strain (με)
                      </span>
                      {chartPlot.hasTemps && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-3 h-0.5 bg-orange-500 inline-block" /> Temp (°C)
                        </span>
                      )}
                    </div>
                  </div>
                  <svg
                    ref={chartSvgRef}
                    viewBox={`0 0 ${chartPlot.W} ${chartPlot.H}`}
                    className="w-full h-auto rounded-lg border border-slate-100 bg-slate-50/40"
                  >
                    {/* Zero Line */}
                    <line
                      x1={chartPlot.padL}
                      y1={chartPlot.mapY(0)}
                      x2={chartPlot.W - chartPlot.padR}
                      y2={chartPlot.mapY(0)}
                      stroke="#94A3B8"
                      strokeWidth="1.2"
                    />
                    {/* Warning / Action Threshold Bands */}
                    {chartPlot.warn !== null && (
                      <>
                        <line
                          x1={chartPlot.padL}
                          y1={chartPlot.mapY(chartPlot.warn)}
                          x2={chartPlot.W - chartPlot.padR}
                          y2={chartPlot.mapY(chartPlot.warn)}
                          stroke="#D97706"
                          strokeWidth="1"
                          strokeDasharray="4 4"
                        />
                        <line
                          x1={chartPlot.padL}
                          y1={chartPlot.mapY(-chartPlot.warn)}
                          x2={chartPlot.W - chartPlot.padR}
                          y2={chartPlot.mapY(-chartPlot.warn)}
                          stroke="#D97706"
                          strokeWidth="1"
                          strokeDasharray="4 4"
                        />
                      </>
                    )}
                    {chartPlot.act !== null && (
                      <>
                        <line
                          x1={chartPlot.padL}
                          y1={chartPlot.mapY(chartPlot.act)}
                          x2={chartPlot.W - chartPlot.padR}
                          y2={chartPlot.mapY(chartPlot.act)}
                          stroke="#DC2626"
                          strokeWidth="1.1"
                          strokeDasharray="5 3"
                        />
                        <line
                          x1={chartPlot.padL}
                          y1={chartPlot.mapY(-chartPlot.act)}
                          x2={chartPlot.W - chartPlot.padR}
                          y2={chartPlot.mapY(-chartPlot.act)}
                          stroke="#DC2626"
                          strokeWidth="1.1"
                          strokeDasharray="5 3"
                        />
                      </>
                    )}

                    {/* Y Axis Ticks */}
                    {[chartPlot.yMax, chartPlot.yMax / 2, 0, chartPlot.yMin / 2, chartPlot.yMin].map(
                      (v, idx) => (
                        <g key={idx}>
                          <line
                            x1={chartPlot.padL}
                            y1={chartPlot.mapY(v)}
                            x2={chartPlot.W - chartPlot.padR}
                            y2={chartPlot.mapY(v)}
                            stroke="#E2E8F0"
                            strokeWidth="0.8"
                          />
                          <text
                            x={chartPlot.padL - 6}
                            y={chartPlot.mapY(v) + 3}
                            textAnchor="end"
                            fill="#475569"
                            fontSize="9.5"
                            fontFamily="ui-monospace, monospace"
                          >
                            {Math.round(v)}
                          </text>
                        </g>
                      )
                    )}

                    {/* Temperature Polyline */}
                    {chartPlot.hasTemps && (
                      <polyline
                        fill="none"
                        stroke="#F97316"
                        strokeWidth="1.8"
                        strokeDasharray="4 2"
                        points={chartPlot.pts
                          .map((p, i) =>
                            p.reading.temperatureC !== null &&
                            p.reading.temperatureC !== undefined
                              ? `${chartPlot.mapX(i)},${chartPlot.mapTempY(p.reading.temperatureC)}`
                              : ''
                          )
                          .filter(Boolean)
                          .join(' ')}
                      />
                    )}

                    {/* Load Microstrain Polyline */}
                    <polyline
                      fill="none"
                      stroke="#0284C7"
                      strokeWidth="2.5"
                      points={chartPlot.pts
                        .map(
                          (p, i) =>
                            `${chartPlot.mapX(i)},${chartPlot.mapY(p.loadMicrostrain as number)}`
                        )
                        .join(' ')}
                    />
                    {chartPlot.pts.map((p, i) => (
                      <g key={p.reading.id}>
                        <circle
                          cx={chartPlot.mapX(i)}
                          cy={chartPlot.mapY(p.loadMicrostrain as number)}
                          r="4"
                          fill="#0284C7"
                          stroke="#FFFFFF"
                          strokeWidth="1.5"
                        />
                        <text
                          x={chartPlot.mapX(i)}
                          y={chartPlot.H - 12}
                          textAnchor="middle"
                          fill="#475569"
                          fontSize="9"
                          fontFamily="ui-monospace, monospace"
                        >
                          {formatDateTimeShort(p.reading.timestamp).split(',')[0]}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>
              )}

              {/* Readings Table */}
              <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5 text-left font-semibold">Timestamp</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Raw</th>
                        <th className="px-3 py-2.5 text-right font-semibold">App. με</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Therm. με</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Load με</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Stress (MPa)</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Temp (°C)</th>
                        <th className="px-3 py-2.5 text-left font-semibold">Notes</th>
                        <th className="px-2 py-2.5 text-right font-semibold" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {computedReadings.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="px-4 py-6 text-center text-slate-500">
                            No readings logged yet for {selectedGauge.gaugeId}.
                          </td>
                        </tr>
                      ) : (
                        computedReadings.map((c) => {
                          const isEditing =
                            editingReadingId === c.reading.id && editReadingDraft !== null;

                          if (isEditing && editReadingDraft) {
                            return (
                              <tr key={c.reading.id} className="bg-sky-50/70">
                                <td colSpan={9} className="p-3 sm:p-4">
                                  <div className="space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-xs font-bold text-sky-900">
                                        Edit Reading ({formatDateTimeShort(c.reading.timestamp)})
                                      </span>
                                      {spec.sensingPrinciple === 'Vibrating Wire' && (
                                        <button
                                          type="button"
                                          onClick={() => setScanModalTarget('edit-reading')}
                                          className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-2.5 text-xs font-semibold text-sky-800 hover:bg-sky-50"
                                        >
                                          <ScanLine className="w-3.5 h-3.5" />
                                          <span>Rescan Reader Photo</span>
                                        </button>
                                      )}
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                      <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                          Timestamp
                                        </label>
                                        <input
                                          type="datetime-local"
                                          value={editReadingDraft.timestamp}
                                          onChange={(e) =>
                                            setEditReadingDraft((d) =>
                                              d ? { ...d, timestamp: e.target.value } : d
                                            )
                                          }
                                          className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono"
                                        />
                                      </div>

                                      {spec.sensingPrinciple === 'Vibrating Wire' && (
                                        <>
                                          <div>
                                            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                              Frequency (Hz)
                                            </label>
                                            <DecimalInput
                                              value={editReadingDraft.rawFrequencyHz}
                                              onCommit={(v) =>
                                                setEditReadingDraft((d) =>
                                                  d
                                                    ? {
                                                        ...d,
                                                        rawFrequencyHz: v,
                                                        rawDigits: hzToDigits(v),
                                                      }
                                                    : d
                                                )
                                              }
                                              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                            />
                                          </div>
                                          <div>
                                            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                              Digits (B-Scale)
                                            </label>
                                            <DecimalInput
                                              value={editReadingDraft.rawDigits}
                                              onCommit={(v) =>
                                                setEditReadingDraft((d) =>
                                                  d
                                                    ? {
                                                        ...d,
                                                        rawDigits: v,
                                                        rawFrequencyHz: digitsToHz(v),
                                                      }
                                                    : d
                                                )
                                              }
                                              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                            />
                                          </div>
                                        </>
                                      )}

                                      {selectedGauge.gaugeType === 'foil_resistance' && (
                                        <div>
                                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                            Bridge Output (mV/V)
                                          </label>
                                          <DecimalInput
                                            value={editReadingDraft.rawBridgeMvPerV}
                                            allowNegative
                                            onCommit={(v) =>
                                              setEditReadingDraft((d) =>
                                                d ? { ...d, rawBridgeMvPerV: v } : d
                                              )
                                            }
                                            className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                          />
                                        </div>
                                      )}

                                      {selectedGauge.gaugeType === 'fiber_optic_fbg' && (
                                        <div>
                                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                            Wavelength λ (nm)
                                          </label>
                                          <DecimalInput
                                            value={editReadingDraft.rawWavelengthNm}
                                            onCommit={(v) =>
                                              setEditReadingDraft((d) =>
                                                d ? { ...d, rawWavelengthNm: v } : d
                                              )
                                            }
                                            className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                          />
                                        </div>
                                      )}

                                      <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                          Temperature (°C)
                                        </label>
                                        <DecimalInput
                                          value={editReadingDraft.temperatureC}
                                          allowNegative
                                          onCommit={(v) =>
                                            setEditReadingDraft((d) =>
                                              d ? { ...d, temperatureC: v } : d
                                            )
                                          }
                                          className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                        />
                                      </div>

                                      <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                          Direct με Override
                                        </label>
                                        <DecimalInput
                                          value={editReadingDraft.directMicrostrain}
                                          allowNegative
                                          onCommit={(v) =>
                                            setEditReadingDraft((d) =>
                                              d ? { ...d, directMicrostrain: v } : d
                                            )
                                          }
                                          className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                                        />
                                      </div>

                                      <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                          Operator
                                        </label>
                                        <input
                                          type="text"
                                          value={editReadingDraft.operator}
                                          onChange={(e) =>
                                            setEditReadingDraft((d) =>
                                              d ? { ...d, operator: e.target.value } : d
                                            )
                                          }
                                          className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                                        />
                                      </div>

                                      <div className="sm:col-span-2">
                                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                                          Notes
                                        </label>
                                        <input
                                          type="text"
                                          value={editReadingDraft.notes}
                                          onChange={(e) =>
                                            setEditReadingDraft((d) =>
                                              d ? { ...d, notes: e.target.value } : d
                                            )
                                          }
                                          className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                                        />
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-end gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingReadingId(null);
                                          setEditReadingDraft(null);
                                        }}
                                        className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                        <span>Cancel</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={handleSaveEditReading}
                                        className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                                      >
                                        <Save className="w-3.5 h-3.5" />
                                        <span>Save Update</span>
                                      </button>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            );
                          }

                          const rawStr =
                            spec.sensingPrinciple === 'Vibrating Wire'
                              ? c.reading.rawFrequencyHz !== null &&
                                c.reading.rawFrequencyHz !== undefined
                                ? `${c.reading.rawFrequencyHz} Hz`
                                : `${c.effectiveDigits ?? '—'} D`
                              : selectedGauge.gaugeType === 'foil_resistance'
                                ? `${c.reading.rawBridgeMvPerV ?? '—'} mV/V`
                                : `${c.reading.rawWavelengthNm ?? '—'} nm`;
                          return (
                            <tr key={c.reading.id} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">
                                {formatDateTimeShort(c.reading.timestamp)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {rawStr}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {c.apparentMicrostrain !== null
                                  ? c.apparentMicrostrain.toFixed(1)
                                  : '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                                {c.thermalCorrectionMicrostrain >= 0 ? '+' : ''}
                                {c.thermalCorrectionMicrostrain.toFixed(1)}
                              </td>
                              <td
                                className={`px-3 py-2 text-right font-mono font-bold tabular-nums ${
                                  c.status === 'action'
                                    ? 'text-rose-700'
                                    : c.status === 'warning'
                                      ? 'text-amber-700'
                                      : 'text-slate-900'
                                }`}
                              >
                                {c.loadMicrostrain !== null
                                  ? `${c.loadMicrostrain > 0 ? '+' : ''}${c.loadMicrostrain.toFixed(1)}`
                                  : '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {c.stressMpa !== null ? c.stressMpa.toFixed(2) : '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {c.reading.temperatureC !== null &&
                                c.reading.temperatureC !== undefined
                                  ? c.reading.temperatureC.toFixed(1)
                                  : '—'}
                              </td>
                              <td className="px-3 py-2 text-slate-600 max-w-[200px] truncate">
                                {c.reading.notes || c.reading.operator || '—'}
                              </td>
                              <td className="px-2 py-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => handleStartEditReading(c.reading)}
                                  className="p-1.5 text-slate-400 hover:text-sky-700 rounded"
                                  title="Edit reading"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteReading(c.reading.id)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded"
                                  title="Delete reading"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: SITE PHOTOS & CUSTOM TECHNICAL DRAWINGS */}
          {activeTab === 'media' && (
            <div className="space-y-5">
              {/* Installation Photos */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Installation Site Photographs ({selectedGauge.photos.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Capture surface prep, weld blocks, rebar tie-off, weatherproofing, and cable breakout photos.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCameraOpen(true)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                    >
                      <Camera className="w-4 h-4" />
                      Take Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <Upload className="w-4 h-4" />
                      Upload Photos
                    </button>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        handlePhotoFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </div>
                </div>

                {selectedGauge.photos.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-xl">
                    No installation photos attached yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {selectedGauge.photos.map((ph) => (
                      <div
                        key={ph.id}
                        className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50"
                      >
                        <img
                          src={ph.dataUrl}
                          alt={ph.caption || 'Strain gauge installation photo'}
                          className="w-full h-44 object-cover"
                        />
                        <div className="p-2.5 flex items-center gap-2">
                          <input
                            type="text"
                            value={ph.caption}
                            onChange={(e) =>
                              updateGauge((g) => ({
                                ...g,
                                photos: g.photos.map((p) =>
                                  p.id === ph.id
                                    ? { ...p, caption: e.target.value }
                                    : p
                                ),
                              }))
                            }
                            placeholder="Photo caption..."
                            className="flex-1 min-h-[34px] rounded border border-slate-300 bg-white px-2 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateGauge((g) => ({
                                ...g,
                                photos: g.photos.filter((p) => p.id !== ph.id),
                              }))
                            }
                            className="p-1.5 text-slate-400 hover:text-rose-600"
                            title="Delete photo"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Custom Technical Drawings / Structural Sketches */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Attached Structural &amp; Installation Drawings ({selectedGauge.drawings.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Attach project CAD exports, prop section drawings, D-wall reinforcement layouts (PNG, JPG, SVG, or PDF Page 1).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={uploadingDrawing}
                    onClick={() => drawingInputRef.current?.click()}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <FileImage className="w-4 h-4" />
                    {uploadingDrawing ? 'Importing…' : 'Upload Drawing (Image / PDF)'}
                  </button>
                  <input
                    ref={drawingInputRef}
                    type="file"
                    accept="image/*,application/pdf"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      handleDrawingFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>

                {selectedGauge.drawings.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-xl">
                    No custom structural drawings uploaded yet. The standard engineering schematic for {spec.shortLabel} is automatically included in PDF exports.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {selectedGauge.drawings.map((dwg) => (
                      <div
                        key={dwg.id}
                        className="rounded-xl border border-slate-200 overflow-hidden bg-white"
                      >
                        <img
                          src={dwg.dataUrl}
                          alt={dwg.title}
                          className="w-full h-56 object-contain bg-slate-50 border-b border-slate-200"
                        />
                        <div className="p-3 space-y-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={dwg.title}
                              onChange={(e) =>
                                updateGauge((g) => ({
                                  ...g,
                                  drawings: g.drawings.map((d) =>
                                    d.id === dwg.id
                                      ? { ...d, title: e.target.value }
                                      : d
                                  ),
                                }))
                              }
                              className="flex-1 min-h-[36px] rounded border border-slate-300 px-2.5 text-xs font-semibold"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateGauge((g) => ({
                                  ...g,
                                  drawings: g.drawings.filter((d) => d.id !== dwg.id),
                                }))
                              }
                              className="p-1.5 text-slate-400 hover:text-rose-600"
                              title="Delete drawing"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <input
                            type="text"
                            value={dwg.notes}
                            onChange={(e) =>
                              updateGauge((g) => ({
                                ...g,
                                drawings: g.drawings.map((d) =>
                                  d.id === dwg.id
                                    ? { ...d, notes: e.target.value }
                                    : d
                                ),
                              }))
                            }
                            placeholder="Drawing notes / rev / detail ref..."
                            className="w-full min-h-[34px] rounded border border-slate-200 bg-slate-50 px-2.5 text-xs"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Camera Capture Modal */}
      {cameraOpen && (
        <CameraCaptureModal
          isOpen={cameraOpen}
          onClose={() => setCameraOpen(false)}
          title="Take Strain Gauge Photo"
          onCaptured={(res) => {
            const photo: CompressedPhoto = {
              id: crypto.randomUUID(),
              dataUrl: res.dataUrl,
              sizeKb: res.sizeKb,
              caption: res.caption || `${selectedGauge?.gaugeId || 'Strain Gauge'} installation photo`,
              takenAt: new Date().toISOString(),
            };
            updateGauge((g) => ({
              ...g,
              photos: [...g.photos, photo],
            }));
            setCameraOpen(false);
            onNotify('Installation photo captured.');
          }}
        />
      )}

      {/* VW Reader Photo Scanner Modal */}
      <VwReaderScanModal
        isOpen={scanModalTarget !== null}
        onClose={() => setScanModalTarget(null)}
        title={
          scanModalTarget === 'zero'
            ? `Scan Zero Reference — ${selectedGauge?.gaugeId ?? 'Strain Gauge'}`
            : scanModalTarget === 'edit-reading'
              ? `Rescan Reading — ${selectedGauge?.gaugeId ?? 'Strain Gauge'}`
              : `Scan VW Reader — ${selectedGauge?.gaugeId ?? 'Strain Gauge'}`
        }
        subtitle="Take or upload a clear photo of the vibrating wire readout display (B units / digits, Hz, and temperature). Review and edit any value before applying."
        allowAttachPhoto
        onApply={handleApplyVwScan}
      />

      {/* Calibration Certificate Importer (PDF / Photo) */}
      <StrainGaugeCertScanModal
        isOpen={certScanOpen}
        onClose={() => setCertScanOpen(false)}
        gaugeId={selectedGauge?.gaugeId ?? ''}
        serialNumber={selectedGauge?.serialNumber ?? ''}
        sensingPrinciple={spec?.sensingPrinciple ?? 'Vibrating Wire'}
        onApply={handleApplyCertScan}
      />
    </div>
  );
};

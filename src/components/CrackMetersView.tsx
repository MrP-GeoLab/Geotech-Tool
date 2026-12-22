import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Crosshair,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CrackMeterSubView,
  Project,
  TellTaleCrackMeter,
  TellTaleReading,
} from '../types/extensometer';
import {
  analyzeTellTaleImageData,
  buildTellTaleLayerPreviews,
  Point2D,
  TellTaleEdgeScanResult,
  TellTaleQuadCorners,
  TellTaleScanAnalysis,
  TellTaleSide,
} from '../utils/tellTaleVision';
import { compressCanvasToPhoto } from '../utils/photoCompression';
import { exportTellTaleCrackMeterToExcel } from '../utils/excel';
import { exportTellTaleReportPdf } from '../utils/schematicExport';
import { formatDateTimeShort, toLocalDateTimeInputValue } from '../utils/calculations';
import { CameraCaptureModal } from './CameraCaptureModal';

interface CrackMetersViewProps {
  project: Project;
  activeSubView: CrackMeterSubView;
  onSelectSubView: (view: CrackMeterSubView) => void;
  onUpdateProjectCrackMeters: (
    projectId: string,
    crackMeters: TellTaleCrackMeter[]
  ) => void;
  onShowToast: (msg: string) => void;
  focusMeterId?: string | null;
  focusNonce?: number;
}

type LayerPreviewMode = 'overlay' | 'scale_layer' | 'red_layer';
type CornerKey = keyof TellTaleQuadCorners;

const SAMPLE_TELL_TALE_URL = '/assets/aistudio/IMG20261120092936_acfd5778.jpg';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function fmtSignedMm(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)} mm`;
}

function createDefaultTellTaleGauge(
  refNo = 'TT1',
  location = '',
  horizontalHalfSpanMm = 25,
  verticalHalfSpanMm = 10,
  tickSpacingMm = 1
): TellTaleCrackMeter {
  return {
    id: crypto.randomUUID(),
    refNo,
    location,
    modelName: 'Avongard Standard (-25..+25 / +10..-10 mm)',
    tickSpacingMm,
    horizontalHalfSpanMm,
    verticalHalfSpanMm,
    installationDate: toLocalDateTimeInputValue(),
    readings: [],
  };
}

/** Draw annotated Tell-Tale grid & 4-edge inspection overlays onto a target canvas */
function drawAnnotatedTellTaleOverlay(
  canvas: HTMLCanvasElement,
  sourceCanvas: HTMLCanvasElement,
  analysis: TellTaleScanAnalysis | null,
  corners: TellTaleQuadCorners | null
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  // Render crisp display canvas up to 1400px wide for smooth responsiveness
  const maxDisp = 1400;
  const scale = Math.min(1, maxDisp / Math.max(srcW, srcH));
  const dw = Math.max(1, Math.round(srcW * scale));
  const dh = Math.max(1, Math.round(srcH * scale));
  if (canvas.width !== dw || canvas.height !== dh) {
    canvas.width = dw;
    canvas.height = dh;
  }

  ctx.clearRect(0, 0, dw, dh);
  ctx.drawImage(sourceCanvas, 0, 0, dw, dh);

  if (!corners) return;

  const sx = (p: Point2D) => p.x * scale;
  const sy = (p: Point2D) => p.y * scale;

  // Quad perimeter
  ctx.save();
  ctx.strokeStyle = 'rgba(14, 165, 233, 0.92)';
  ctx.lineWidth = Math.max(2, dw * 0.0022);
  ctx.beginPath();
  ctx.moveTo(sx(corners.topLeft), sy(corners.topLeft));
  ctx.lineTo(sx(corners.topRight), sy(corners.topRight));
  ctx.lineTo(sx(corners.bottomRight), sy(corners.bottomRight));
  ctx.lineTo(sx(corners.bottomLeft), sy(corners.bottomLeft));
  ctx.closePath();
  ctx.stroke();

  if (analysis && analysis.ok) {
    const sides: TellTaleSide[] = ['top', 'bottom', 'left', 'right'];
    for (const side of sides) {
      const edge = analysis.edges[side];
      if (!edge) continue;

      // Detected 1mm ticks
      for (const tk of edge.ticks) {
        ctx.fillStyle = tk.interpolated
          ? 'rgba(251, 191, 36, 0.8)'
          : 'rgba(16, 185, 129, 0.88)';
        ctx.beginPath();
        ctx.arc(
          sx(tk.positionPx),
          sy(tk.positionPx),
          Math.max(2, dw * 0.0022),
          0,
          Math.PI * 2
        );
        ctx.fill();
      }

      // Local zero highlight
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = Math.max(2, dw * 0.0024);
      ctx.beginPath();
      ctx.arc(
        sx(edge.zeroPixel),
        sy(edge.zeroPixel),
        Math.max(5.5, dw * 0.006),
        0,
        Math.PI * 2
      );
      ctx.stroke();

      // Detected red crosshair intersection highlight
      ctx.fillStyle = '#f43f5e';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, dw * 0.0018);
      ctx.beginPath();
      ctx.arc(
        sx(edge.redPixel),
        sy(edge.redPixel),
        Math.max(4.5, dw * 0.0052),
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.stroke();

      // Reading pill badge near each edge center
      const label = `${side.toUpperCase()}: ${edge.readingMm >= 0 ? '+' : ''}${edge.readingMm.toFixed(2)} mm`;
      const mx = sx(edge.redPixel);
      const my = sy(edge.redPixel);
      const ox = side === 'left' ? -54 : side === 'right' ? 54 : 0;
      const oy = side === 'top' ? -24 : side === 'bottom' ? 24 : 0;
      const bx = Math.max(48, Math.min(dw - 48, mx + ox));
      const by = Math.max(18, Math.min(dh - 18, my + oy));

      ctx.font = `700 ${Math.max(11, Math.round(dw * 0.011))}px ui-monospace, SFMono-Regular, monospace`;
      const tw = ctx.measureText(label).width;
      const pw = tw + 12;
      const ph = Math.max(20, Math.round(dw * 0.017));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.beginPath();
      ctx.roundRect(bx - pw / 2, by - ph / 2, pw, ph, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx, by + 0.5);
    }
  }

  // Draggable corner handles
  const handleLabels: Array<[CornerKey, string]> = [
    ['topLeft', 'TL'],
    ['topRight', 'TR'],
    ['bottomRight', 'BR'],
    ['bottomLeft', 'BL'],
  ];
  for (const [key, short] of handleLabels) {
    const pt = corners[key];
    const hx = sx(pt);
    const hy = sy(pt);
    const r = Math.max(7, dw * 0.0075);
    ctx.fillStyle = '#0284c7';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hx, hy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = `700 ${Math.max(9, Math.round(dw * 0.008))}px sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(short, hx, hy + 0.5);
  }
  ctx.restore();
}

function EdgeLoupePreview({
  sourceCanvas,
  edge,
}: {
  sourceCanvas: HTMLCanvasElement | null;
  edge: TellTaleEdgeScanResult;
}) {
  const loupeRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = loupeRef.current;
    if (!canvas || !sourceCanvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 260;
    const h = 112;
    canvas.width = w;
    canvas.height = h;

    // Crop centered midway between zeroPixel and redPixel, rotated so edge reads left-to-right!
    const cx = 0.5 * (edge.zeroPixel.x + edge.redPixel.x);
    const cy = 0.5 * (edge.zeroPixel.y + edge.redPixel.y);
    const pxPerMm = Math.max(4, edge.localPxPerMm || 15);
    const spanPx = Math.max(pxPerMm * 8, Math.hypot(edge.redPixel.x - edge.zeroPixel.x, edge.redPixel.y - edge.zeroPixel.y) + pxPerMm * 5);
    const edgeAngle = Math.atan2(
      edge.edgeEnd.y - edge.edgeStart.y,
      edge.edgeEnd.x - edge.edgeStart.x
    );

    ctx.save();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);

    // Transform canvas so the edge runs horizontally across the center of the loupe
    const zoomScale = w / spanPx;
    ctx.translate(w / 2, h / 2);
    ctx.scale(zoomScale, zoomScale);
    ctx.rotate(-edgeAngle);
    ctx.translate(-cx, -cy);
    ctx.drawImage(sourceCanvas, 0, 0);

    // Draw local zero tick marker (emerald) & red line marker (rose)
    const invScale = 1 / zoomScale;
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2 * invScale;
    ctx.beginPath();
    ctx.arc(edge.zeroPixel.x, edge.zeroPixel.y, 5 * invScale, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#f43f5e';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5 * invScale;
    ctx.beginPath();
    ctx.arc(edge.redPixel.x, edge.redPixel.y, 4 * invScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }, [sourceCanvas, edge]);

  return (
    <canvas
      ref={loupeRef}
      className="w-full h-[96px] rounded-lg border border-slate-200 bg-slate-100 object-cover"
    />
  );
}

export function CrackMetersView({
  project,
  activeSubView,
  onSelectSubView,
  onUpdateProjectCrackMeters,
  onShowToast,
  focusMeterId,
  focusNonce,
}: CrackMetersViewProps) {
  const gauges = useMemo(
    () => project.tellTaleCrackMeters ?? [],
    [project.tellTaleCrackMeters]
  );

  const [selectedGaugeId, setSelectedGaugeId] = useState<string>(() =>
    focusMeterId && gauges.some((g) => g.id === focusMeterId)
      ? focusMeterId
      : gauges[0]?.id ?? ''
  );

  useEffect(() => {
    if (focusMeterId && gauges.some((g) => g.id === focusMeterId)) {
      setSelectedGaugeId(focusMeterId);
    }
  }, [focusMeterId, focusNonce, gauges]);

  useEffect(() => {
    if (gauges.length === 0) {
      setSelectedGaugeId('');
    } else if (!gauges.some((g) => g.id === selectedGaugeId)) {
      setSelectedGaugeId(gauges[0].id);
    }
  }, [gauges, selectedGaugeId]);

  const activeGauge: TellTaleCrackMeter | null =
    gauges.find((g) => g.id === selectedGaugeId) ?? gauges[0] ?? null;

  // Gauge CRUD states
  const [showNewGaugeForm, setShowNewGaugeForm] = useState(false);
  const [newRefNo, setNewRefNo] = useState('TT2');
  const [newLocation, setNewLocation] = useState('');
  const [newHorizHalf, setNewHorizHalf] = useState('25');
  const [newVertHalf, setNewVertHalf] = useState('10');

  const [isEditingGauge, setIsEditingGauge] = useState(false);
  const [editRefNo, setEditRefNo] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editModelName, setEditModelName] = useState('');
  const [confirmDeleteGauge, setConfirmDeleteGauge] = useState(false);

  // Scanner state
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [hasLoadedImage, setHasLoadedImage] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [layerMode, setLayerMode] = useState<LayerPreviewMode>('overlay');
  const [layerUrls, setLayerUrls] = useState<{
    layer1ScaleDataUrl: string;
    layer2RedDataUrl: string;
  } | null>(null);
  const [scanAnalysis, setScanAnalysis] = useState<TellTaleScanAnalysis | null>(null);
  const [workingCorners, setWorkingCorners] = useState<TellTaleQuadCorners | null>(
    null
  );
  const [cornersAdjustedManually, setCornersAdjustedManually] = useState(false);
  const draggingCornerRef = useRef<CornerKey | null>(null);

  // Editable reading values (always stored/shown to 0.01 mm)
  const [topMmInput, setTopMmInput] = useState<string>('0.00');
  const [bottomMmInput, setBottomMmInput] = useState<string>('0.00');
  const [leftMmInput, setLeftMmInput] = useState<string>('0.00');
  const [rightMmInput, setRightMmInput] = useState<string>('0.00');
  const [valuesEditedManually, setValuesEditedManually] = useState(false);
  const [scanTimestamp, setScanTimestamp] = useState<string>(() =>
    toLocalDateTimeInputValue()
  );
  const [scanOperator, setScanOperator] = useState<string>('');
  const [scanNotes, setScanNotes] = useState<string>('');
  const [previewReadingPhoto, setPreviewReadingPhoto] = useState<string | null>(null);

  const upsertGauges = useCallback(
    (next: TellTaleCrackMeter[]) => {
      onUpdateProjectCrackMeters(project.id, next);
    },
    [onUpdateProjectCrackMeters, project.id]
  );

  const runAnalysisOnCanvas = useCallback(
    (
      canvas: HTMLCanvasElement,
      manualCorners?: TellTaleQuadCorners,
      gaugeOverride?: TellTaleCrackMeter
    ) => {
      const targetGauge = gaugeOverride ?? activeGauge;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      setIsScanning(true);
      try {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const result = analyzeTellTaleImageData(imgData.data, canvas.width, canvas.height, {
          horizontalHalfSpanMm: targetGauge?.horizontalHalfSpanMm ?? 25,
          verticalHalfSpanMm: targetGauge?.verticalHalfSpanMm ?? 10,
          tickSpacingMm: targetGauge?.tickSpacingMm ?? 1,
          manualCorners,
        });

        setScanAnalysis(result);
        setWorkingCorners(result.corners);
        setValuesEditedManually(false);

        if (result.ok) {
          setTopMmInput(result.edges.top.readingMm.toFixed(2));
          setBottomMmInput(result.edges.bottom.readingMm.toFixed(2));
          setLeftMmInput(result.edges.left.readingMm.toFixed(2));
          setRightMmInput(result.edges.right.readingMm.toFixed(2));
          const previews = buildTellTaleLayerPreviews(canvas, result);
          setLayerUrls(previews);
          onShowToast(
            `Scanned 4 edges (${Math.round(result.overallConfidence * 100)}% confidence)`
          );
        } else {
          setLayerUrls(null);
          onShowToast(
            result.error || 'Adjust the 4 blue corner handles and click Re-Measure.'
          );
        }
      } finally {
        setIsScanning(false);
      }
    },
    [activeGauge, onShowToast]
  );

  // Redraw overlay canvas whenever analysis, corners, or layerMode change
  useEffect(() => {
    if (
      !hasLoadedImage ||
      !sourceCanvasRef.current ||
      !overlayCanvasRef.current ||
      layerMode !== 'overlay'
    ) {
      return;
    }
    drawAnnotatedTellTaleOverlay(
      overlayCanvasRef.current,
      sourceCanvasRef.current,
      scanAnalysis,
      workingCorners
    );
  }, [hasLoadedImage, scanAnalysis, workingCorners, layerMode]);

  const loadImageUrlToScanner = useCallback(
    (url: string, ensureSampleGauge = false) => {
      let targetGauge = activeGauge;
      if (!targetGauge && ensureSampleGauge) {
        targetGauge = createDefaultTellTaleGauge('TT2', 'Test Brickwork Crack', 25, 10, 1);
        upsertGauges([...gauges, targetGauge]);
        setSelectedGaugeId(targetGauge.id);
      }

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = sourceCanvasRef.current ?? document.createElement('canvas');
        // Preserve up to 4096px for maximum sub-pixel fidelity
        const maxSide = 4096;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        sourceCanvasRef.current = canvas;

        setHasLoadedImage(true);
        setLayerMode('overlay');
        setCornersAdjustedManually(false);
        setScanTimestamp(toLocalDateTimeInputValue());
        runAnalysisOnCanvas(canvas, undefined, targetGauge ?? undefined);
      };
      img.onerror = () => {
        onShowToast('Could not decode photo.');
      };
      img.src = url;
    },
    [activeGauge, gauges, onShowToast, runAnalysisOnCanvas, upsertGauges]
  );

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        loadImageUrlToScanner(reader.result, true);
      }
    };
    reader.readAsDataURL(file);
  };

  // Drag corner handles on overlayCanvas
  const canvasClientToSourcePoint = (
    clientX: number,
    clientY: number
  ): Point2D | null => {
    const overlay = overlayCanvasRef.current;
    const src = sourceCanvasRef.current;
    if (!overlay || !src) return null;
    const rect = overlay.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const fx = (clientX - rect.left) / rect.width;
    const fy = (clientY - rect.top) / rect.height;
    return {
      x: Math.max(0, Math.min(src.width - 1, fx * src.width)),
      y: Math.max(0, Math.min(src.height - 1, fy * src.height)),
    };
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!workingCorners || layerMode !== 'overlay') return;
    const pt = canvasClientToSourcePoint(e.clientX, e.clientY);
    if (!pt) return;

    const src = sourceCanvasRef.current;
    const hitRadius = Math.max(24, (src?.width ?? 1000) * 0.032);
    const keys: CornerKey[] = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
    let bestKey: CornerKey | null = null;
    let bestDist = hitRadius;
    for (const k of keys) {
      const c = workingCorners[k];
      const d = Math.hypot(pt.x - c.x, pt.y - c.y);
      if (d < bestDist) {
        bestDist = d;
        bestKey = k;
      }
    }
    if (bestKey) {
      draggingCornerRef.current = bestKey;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const key = draggingCornerRef.current;
    if (!key || !workingCorners) return;
    const pt = canvasClientToSourcePoint(e.clientX, e.clientY);
    if (!pt) return;
    setCornersAdjustedManually(true);
    setWorkingCorners({
      ...workingCorners,
      [key]: pt,
    });
  };

  const handleOverlayPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingCornerRef.current) return;
    draggingCornerRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (sourceCanvasRef.current && workingCorners) {
      runAnalysisOnCanvas(sourceCanvasRef.current, workingCorners);
    }
  };

  const parseNumOrNull = (s: string): number | null => {
    const n = Number(s.replace(',', '.').trim());
    return Number.isFinite(n) ? round2(n) : null;
  };

  const topVal = parseNumOrNull(topMmInput);
  const bottomVal = parseNumOrNull(bottomMmInput);
  const leftVal = parseNumOrNull(leftMmInput);
  const rightVal = parseNumOrNull(rightMmInput);

  const liveMeanH =
    topVal !== null && bottomVal !== null
      ? round2((topVal + bottomVal) / 2)
      : topVal ?? bottomVal;
  const liveMeanV =
    leftVal !== null && rightVal !== null
      ? round2((leftVal + rightVal) / 2)
      : leftVal ?? rightVal;
  const liveRotSkew =
    topVal !== null && bottomVal !== null ? round2(Math.abs(topVal - bottomVal)) : null;

  const nudgeEdge = (side: TellTaleSide, delta: number) => {
    setValuesEditedManually(true);
    const apply = (cur: string, setter: (v: string) => void) => {
      const base = parseNumOrNull(cur) ?? 0;
      setter(round2(base + delta).toFixed(2));
    };
    if (side === 'top') apply(topMmInput, setTopMmInput);
    if (side === 'bottom') apply(bottomMmInput, setBottomMmInput);
    if (side === 'left') apply(leftMmInput, setLeftMmInput);
    if (side === 'right') apply(rightMmInput, setRightMmInput);
  };

  const handleCreateGauge = (e: React.FormEvent) => {
    e.preventDefault();
    const ref = newRefNo.trim();
    if (!ref) return;
    const hHalf = Math.max(5, Number(newHorizHalf) || 25);
    const vHalf = Math.max(5, Number(newVertHalf) || 10);
    const created = createDefaultTellTaleGauge(
      ref,
      newLocation.trim(),
      hHalf,
      vHalf,
      1
    );
    upsertGauges([...gauges, created]);
    setSelectedGaugeId(created.id);
    setNewRefNo(`TT${gauges.length + 2}`);
    setNewLocation('');
    setShowNewGaugeForm(false);
    onShowToast(`Added Tell-Tale gauge ${created.refNo}`);
  };

  const handleSaveEditGauge = () => {
    if (!activeGauge || !editRefNo.trim()) return;
    const updated = gauges.map((g) =>
      g.id === activeGauge.id
        ? {
            ...g,
            refNo: editRefNo.trim(),
            location: editLocation.trim(),
            modelName: editModelName.trim() || g.modelName,
          }
        : g
    );
    upsertGauges(updated);
    setIsEditingGauge(false);
    onShowToast(`Updated gauge ${editRefNo.trim()}`);
  };

  const handleDeleteActiveGauge = () => {
    if (!activeGauge) return;
    const next = gauges.filter((g) => g.id !== activeGauge.id);
    upsertGauges(next);
    setConfirmDeleteGauge(false);
    onShowToast(`Deleted gauge ${activeGauge.refNo}`);
  };

  const handleSaveReading = () => {
    if (!activeGauge) return;
    let photoDataUrl: string | undefined;
    let photoSizeKb: number | undefined;

    if (hasLoadedImage && sourceCanvasRef.current) {
      const comp = compressCanvasToPhoto(sourceCanvasRef.current, 760, 0.72);
      photoDataUrl = comp.dataUrl;
      photoSizeKb = comp.sizeKb;
    }

    const scanMode: TellTaleReading['scanMode'] =
      !hasLoadedImage || !scanAnalysis?.ok
        ? 'manual'
        : cornersAdjustedManually || valuesEditedManually
        ? 'adjusted'
        : 'auto';

    const newReading: TellTaleReading = {
      id: crypto.randomUUID(),
      timestamp: scanTimestamp || toLocalDateTimeInputValue(),
      operator: scanOperator.trim() || undefined,
      topMm: topVal,
      bottomMm: bottomVal,
      leftMm: leftVal,
      rightMm: rightVal,
      meanHorizontalMm: liveMeanH,
      meanVerticalMm: liveMeanV,
      rotationSkewMm: liveRotSkew,
      localPxPerMmAvg: scanAnalysis?.ok ? scanAnalysis.localPxPerMmAvg : null,
      scanMode,
      photoDataUrl,
      photoSizeKb,
      notes: scanNotes.trim() || undefined,
    };

    const nextGauges = gauges.map((g) => {
      if (g.id !== activeGauge.id) return g;
      const nextReadings = [...g.readings, newReading].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
      return {
        ...g,
        baselineReadingId: g.baselineReadingId ?? newReading.id,
        readings: nextReadings,
      };
    });

    upsertGauges(nextGauges);
    setScanNotes('');
    setScanTimestamp(toLocalDateTimeInputValue());
    onShowToast(`Saved reading to ${activeGauge.refNo}`);
  };

  const handleDeleteReading = (readingId: string) => {
    if (!activeGauge) return;
    const nextGauges = gauges.map((g) => {
      if (g.id !== activeGauge.id) return g;
      const filtered = g.readings.filter((r) => r.id !== readingId);
      return {
        ...g,
        baselineReadingId:
          g.baselineReadingId === readingId ? filtered[0]?.id : g.baselineReadingId,
        readings: filtered,
      };
    });
    upsertGauges(nextGauges);
  };

  const handleSetBaseline = (readingId: string) => {
    if (!activeGauge) return;
    upsertGauges(
      gauges.map((g) =>
        g.id === activeGauge.id ? { ...g, baselineReadingId: readingId } : g
      )
    );
    onShowToast('Updated baseline reading');
  };

  const handleExportExcel = async () => {
    if (!activeGauge) return;
    const res = await exportTellTaleCrackMeterToExcel(project, activeGauge);
    onShowToast(res.message);
  };

  const handleExportPdf = async () => {
    if (!activeGauge) return;
    let annotatedDataUrl: string | null = null;
    if (hasLoadedImage && overlayCanvasRef.current && layerMode === 'overlay') {
      annotatedDataUrl = overlayCanvasRef.current.toDataURL('image/jpeg', 0.85);
    } else if (hasLoadedImage && sourceCanvasRef.current) {
      annotatedDataUrl = compressCanvasToPhoto(sourceCanvasRef.current, 1100, 0.82).dataUrl;
    }
    const dateTag = new Date().toISOString().slice(0, 10);
    const safeName = `${project.name}-${activeGauge.refNo}-TellTale-${dateTag}.pdf`
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/_+/g, '_');

    const latestPreviewReading: TellTaleReading | null =
      hasLoadedImage && scanAnalysis?.ok
        ? {
            id: 'active-scan',
            timestamp: scanTimestamp,
            topMm: topVal,
            bottomMm: bottomVal,
            leftMm: leftVal,
            rightMm: rightVal,
            meanHorizontalMm: liveMeanH,
            meanVerticalMm: liveMeanV,
            rotationSkewMm: liveRotSkew,
            scanMode: cornersAdjustedManually || valuesEditedManually ? 'adjusted' : 'auto',
          }
        : null;

    const res = await exportTellTaleReportPdf({
      projectName: project.name,
      client: project.client,
      gauge: activeGauge,
      annotatedPreviewDataUrl: annotatedDataUrl,
      latestReading: latestPreviewReading,
      filename: safeName,
    });
    onShowToast(res.message);
  };

  const sortedReadings = useMemo(
    () =>
      activeGauge
        ? [...activeGauge.readings].sort(
            (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
          )
        : [],
    [activeGauge]
  );

  const baselineReading =
    sortedReadings.find((r) => r.id === activeGauge?.baselineReadingId) ??
    sortedReadings[0] ??
    null;

  // Trend chart data
  const chartGeom = useMemo(() => {
    if (sortedReadings.length === 0) return null;
    const vals: number[] = [];
    for (const r of sortedReadings) {
      if (r.meanHorizontalMm !== null) vals.push(r.meanHorizontalMm);
      if (r.meanVerticalMm !== null) vals.push(r.meanVerticalMm);
    }
    const rawMin = vals.length ? Math.min(...vals, 0) : -2;
    const rawMax = vals.length ? Math.max(...vals, 0) : 2;
    const pad = Math.max(0.5, (rawMax - rawMin) * 0.18);
    const minY = rawMin - pad;
    const maxY = rawMax + pad;
    const W = 720;
    const H = 220;
    const pl = 52;
    const pr = 18;
    const pt = 18;
    const pb = 34;
    const pw = W - pl - pr;
    const ph = H - pt - pb;
    const xAt = (idx: number) =>
      sortedReadings.length === 1
        ? pl + pw / 2
        : pl + (idx / (sortedReadings.length - 1)) * pw;
    const yAt = (v: number) => pt + ((maxY - v) / Math.max(1e-6, maxY - minY)) * ph;
    return { W, H, pl, pr, pt, pb, pw, ph, minY, maxY, xAt, yAt };
  }, [sortedReadings]);

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectSubView('tell_tale')}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${
              activeSubView === 'tell_tale'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Crosshair className="w-4 h-4" aria-hidden="true" />
            <span>Tell Tale Cracks</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs sm:text-sm text-slate-500 font-medium">
            Sub-pixel scale &amp; crosshair optical scanner (0.01 mm)
          </div>
        </div>
      </div>

      {/* Gauge Selector & Management Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Tell-Tale Gauge Selection
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Manage Crack Tell-Tale locations inside <strong>{project.name}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewGaugeForm((v) => !v)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>New Tell-Tale</span>
          </button>
        </div>

        {showNewGaugeForm && (
          <form
            onSubmit={handleCreateGauge}
            className="rounded-xl border border-slate-200 bg-slate-50 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Ref No
              </label>
              <input
                type="text"
                required
                value={newRefNo}
                onChange={(e) => setNewRefNo(e.target.value)}
                placeholder="e.g. TT2"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Location / Wall
              </label>
              <input
                type="text"
                value={newLocation}
                onChange={(e) => setNewLocation(e.target.value)}
                placeholder="e.g. North Pier"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Horiz ±Range (mm)
              </label>
              <input
                type="number"
                min={5}
                max={50}
                value={newHorizHalf}
                onChange={(e) => setNewHorizHalf(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Vert ±Range (mm)
              </label>
              <input
                type="number"
                min={5}
                max={30}
                value={newVertHalf}
                onChange={(e) => setNewVertHalf(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="min-h-[44px] flex-1 rounded-lg bg-sky-600 px-3 text-sm font-semibold text-white hover:bg-sky-700"
              >
                Create
              </button>
              <button
                type="button"
                onClick={() => setShowNewGaugeForm(false)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-600"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {gauges.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center space-y-3">
            <p className="text-sm text-slate-600">
              No Tell-Tale crack meters added to this project yet. Upload or take a photo below (or load the sample TT2 photo) to create one automatically.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => loadImageUrlToScanner(SAMPLE_TELL_TALE_URL, true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 text-sm font-semibold text-sky-900 hover:bg-sky-100"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>Load Sample Photo (TT2)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowNewGaugeForm(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Create Empty Gauge</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Active Tell-Tale Gauge"
                value={activeGauge?.id ?? ''}
                onChange={(e) => setSelectedGaugeId(e.target.value)}
                className="min-h-[44px] min-w-[220px] flex-1 sm:flex-initial rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
              >
                {gauges.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.refNo}
                    {g.location ? ` — ${g.location}` : ''} ({g.readings.length} scans)
                  </option>
                ))}
              </select>

              {activeGauge && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditRefNo(activeGauge.refNo);
                      setEditLocation(activeGauge.location || '');
                      setEditModelName(activeGauge.modelName || '');
                      setIsEditingGauge((v) => !v);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteGauge((v) => !v)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete</span>
                  </button>
                  <div className="flex-1" />
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-100"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Export Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <FileText className="w-4 h-4" />
                    <span>Export PDF</span>
                  </button>
                </>
              )}
            </div>

            {isEditingGauge && activeGauge && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Ref No
                  </label>
                  <input
                    type="text"
                    value={editRefNo}
                    onChange={(e) => setEditRefNo(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Model / Type
                  </label>
                  <input
                    type="text"
                    value={editModelName}
                    onChange={(e) => setEditModelName(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleSaveEditGauge}
                    className="min-h-[44px] flex-1 rounded-lg bg-sky-600 px-3 text-sm font-semibold text-white"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingGauge(false)}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-600"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {confirmDeleteGauge && activeGauge && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 flex flex-wrap items-center justify-between gap-3 text-sm text-rose-900">
                <span>
                  Delete gauge <strong>{activeGauge.refNo}</strong> and all{' '}
                  {activeGauge.readings.length} saved scan(s)?
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteGauge(false)}
                    className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteActiveGauge}
                    className="min-h-[40px] rounded-lg bg-rose-600 px-3.5 font-semibold text-white"
                  >
                    Confirm Delete
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Automated Photo Optical Scanner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Optical Scale &amp; Red Crosshair Scanner
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Extracts Layer 1 (1 mm scale marks &amp; 4 local zeros) and Layer 2 (red crosshair lines) independently on Top, Bottom, Left, and Right edges.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleUploadFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Upload className="w-4 h-4" />
              <span>Upload Photo</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCameraOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Camera className="w-4 h-4" />
              <span>Take Photo</span>
            </button>
            <button
              type="button"
              onClick={() => loadImageUrlToScanner(SAMPLE_TELL_TALE_URL, true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-sm font-semibold text-amber-900 hover:bg-amber-100"
            >
              <ImageIcon className="w-4 h-4" />
              <span>Sample (TT2)</span>
            </button>
          </div>
        </div>

        {/* Layer Tabs & Preview Canvas */}
        {hasLoadedImage && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1">
                {(
                  [
                    { id: 'overlay', label: 'Detected Overlays (Drag Corners)' },
                    { id: 'scale_layer', label: 'Layer 1: 1 mm Scale & Zeros' },
                    { id: 'red_layer', label: 'Layer 2: Red Crosshair' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLayerMode(tab.id)}
                    disabled={tab.id !== 'overlay' && !layerUrls}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 text-xs sm:text-sm font-semibold transition-colors disabled:opacity-40 ${
                      layerMode === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {cornersAdjustedManually && sourceCanvasRef.current && (
                  <button
                    type="button"
                    onClick={() =>
                      sourceCanvasRef.current &&
                      workingCorners &&
                      runAnalysisOnCanvas(sourceCanvasRef.current, workingCorners)
                    }
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-sky-600 px-3 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Re-Measure</span>
                  </button>
                )}
                {sourceCanvasRef.current && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!sourceCanvasRef.current) return;
                      setCornersAdjustedManually(false);
                      runAnalysisOnCanvas(sourceCanvasRef.current);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Auto Scan</span>
                  </button>
                )}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950/5">
              {layerMode === 'overlay' && (
                <canvas
                  ref={overlayCanvasRef}
                  onPointerDown={handleOverlayPointerDown}
                  onPointerMove={handleOverlayPointerMove}
                  onPointerUp={handleOverlayPointerUp}
                  onPointerCancel={handleOverlayPointerUp}
                  className="w-full max-h-[520px] object-contain touch-none cursor-crosshair block mx-auto"
                />
              )}
              {layerMode === 'scale_layer' && layerUrls && (
                <img
                  src={layerUrls.layer1ScaleDataUrl}
                  alt="Extracted Layer 1 black 1mm scale marks and local zeros"
                  className="w-full max-h-[520px] object-contain mx-auto bg-white"
                />
              )}
              {layerMode === 'red_layer' && layerUrls && (
                <img
                  src={layerUrls.layer2RedDataUrl}
                  alt="Extracted Layer 2 red crosshair lines"
                  className="w-full max-h-[520px] object-contain mx-auto bg-white"
                />
              )}

              {isScanning && (
                <div className="absolute inset-0 bg-white/75 backdrop-blur-xs flex items-center justify-center">
                  <div className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white">
                    Scanning sub-pixel 1 mm scale &amp; red lines...
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 px-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                <span>Detected 1 mm Ticks &amp; Local Zeros (0 mm)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
                <span>Red Crosshair Crossing</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-600 inline-block" />
                <span>Draggable Grid Corners (TL / TR / BR / BL)</span>
              </span>
            </div>
          </div>
        )}

        {/* 4 Independent Edge Cards (Top / Bottom / Left / Right) */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {(
            [
              {
                side: 'top' as TellTaleSide,
                title: 'Top Scale (Horiz X)',
                axisHint: 'Crack opening (+ right / - left)',
                val: topMmInput,
                setter: setTopMmInput,
              },
              {
                side: 'bottom' as TellTaleSide,
                title: 'Bottom Scale (Horiz X)',
                axisHint: 'Crack opening (+ right / - left)',
                val: bottomMmInput,
                setter: setBottomMmInput,
              },
              {
                side: 'left' as TellTaleSide,
                title: 'Left Scale (Vert Y)',
                axisHint: 'Vertical shear (+ up / - down)',
                val: leftMmInput,
                setter: setLeftMmInput,
              },
              {
                side: 'right' as TellTaleSide,
                title: 'Right Scale (Vert Y)',
                axisHint: 'Vertical shear (+ up / - down)',
                val: rightMmInput,
                setter: setRightMmInput,
              },
            ] as const
          ).map((cfg) => {
            const edgeRes = scanAnalysis?.ok ? scanAnalysis.edges[cfg.side] : null;
            return (
              <div
                key={cfg.side}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{cfg.title}</div>
                    <div className="text-[11px] text-slate-500">{cfg.axisHint}</div>
                  </div>
                  {edgeRes && (
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-mono font-semibold ${
                        edgeRes.confidence >= 0.75
                          ? 'bg-emerald-100 text-emerald-800'
                          : edgeRes.confidence >= 0.5
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {Math.round(edgeRes.confidence * 100)}%
                    </span>
                  )}
                </div>

                {edgeRes && sourceCanvasRef.current && (
                  <EdgeLoupePreview
                    sourceCanvas={sourceCanvasRef.current}
                    edge={edgeRes}
                  />
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Decrease ${cfg.side} by 0.01 mm`}
                    onClick={() => nudgeEdge(cfg.side, -0.01)}
                    className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <div className="relative flex-1">
                    <input
                      type="number"
                      step="0.01"
                      value={cfg.val}
                      onChange={(e) => {
                        setValuesEditedManually(true);
                        cfg.setter(e.target.value);
                      }}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 pr-9 text-right text-base font-mono font-bold text-slate-900"
                    />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-500">
                      mm
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Increase ${cfg.side} by 0.01 mm`}
                    onClick={() => nudgeEdge(cfg.side, 0.01)}
                    className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {edgeRes ? (
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-600">
                    <span>{edgeRes.localPxPerMm.toFixed(2)} px/mm</span>
                    <span>
                      {edgeRes.ticksDetected}/{edgeRes.expectedTicks} ticks
                    </span>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400">
                    Manual entry or scan photo above
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Summary KPI Strip + Save Form */}
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg bg-white border border-sky-100 p-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Mean Horiz (ΔX)
              </div>
              <div className="text-lg font-mono font-bold text-slate-900">
                {fmtSignedMm(liveMeanH)}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-sky-100 p-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Mean Vert (ΔY)
              </div>
              <div className="text-lg font-mono font-bold text-slate-900">
                {fmtSignedMm(liveMeanV)}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-sky-100 p-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Rotational Skew
              </div>
              <div className="text-lg font-mono font-bold text-slate-900">
                {liveRotSkew !== null ? `${liveRotSkew.toFixed(2)} mm` : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-sky-100 p-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Avg Resolution
              </div>
              <div className="text-lg font-mono font-bold text-slate-900">
                {scanAnalysis?.ok
                  ? `${scanAnalysis.localPxPerMmAvg.toFixed(1)} px/mm`
                  : 'Manual'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reading Date &amp; Time
              </label>
              <input
                type="datetime-local"
                value={scanTimestamp}
                onChange={(e) => setScanTimestamp(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Operator (Optional)
              </label>
              <input
                type="text"
                value={scanOperator}
                onChange={(e) => setScanOperator(e.target.value)}
                placeholder="Initials / Name"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Notes (Optional)
              </label>
              <input
                type="text"
                value={scanNotes}
                onChange={(e) => setScanNotes(e.target.value)}
                placeholder="e.g. Dry weather, tight mortar"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
              />
            </div>
            <button
              type="button"
              disabled={!activeGauge}
              onClick={handleSaveReading}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300 disabled:cursor-not-allowed"
            >
              <Save className="w-4 h-4" />
              <span>Save Reading</span>
            </button>
          </div>
        </div>
      </section>

      {/* Readings History & Trend Chart */}
      {activeGauge && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                {activeGauge.refNo} Movement History ({sortedReadings.length})
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                {baselineReading
                  ? `Baseline set to ${formatDateTimeShort(baselineReading.timestamp)}`
                  : 'Save your first reading to establish a baseline'}
              </p>
            </div>
          </div>

          {/* Movement SVG Chart */}
          {chartGeom && sortedReadings.length >= 1 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 overflow-x-auto">
              <div className="flex items-center gap-4 text-xs font-semibold text-slate-600 mb-2 px-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-sky-600 inline-block" />
                  <span>Mean Horizontal ΔX (mm)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-amber-600 inline-block" />
                  <span>Mean Vertical ΔY (mm)</span>
                </span>
              </div>
              <svg
                viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
                className="w-full min-w-[480px] h-[200px]"
              >
                {/* Zero reference line */}
                <line
                  x1={chartGeom.pl}
                  x2={chartGeom.W - chartGeom.pr}
                  y1={chartGeom.yAt(0)}
                  y2={chartGeom.yAt(0)}
                  stroke="#94a3b8"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
                <text
                  x={chartGeom.pl - 6}
                  y={chartGeom.yAt(0) + 4}
                  textAnchor="end"
                  fontSize={10}
                  fill="#475569"
                >
                  0.00
                </text>

                {/* Horizontal X polyline */}
                {sortedReadings.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth={2.2}
                    points={sortedReadings
                      .map((r, i) =>
                        r.meanHorizontalMm !== null
                          ? `${chartGeom.xAt(i)},${chartGeom.yAt(r.meanHorizontalMm)}`
                          : null
                      )
                      .filter(Boolean)
                      .join(' ')}
                  />
                )}

                {/* Vertical Y polyline */}
                {sortedReadings.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#d97706"
                    strokeWidth={2.2}
                    points={sortedReadings
                      .map((r, i) =>
                        r.meanVerticalMm !== null
                          ? `${chartGeom.xAt(i)},${chartGeom.yAt(r.meanVerticalMm)}`
                          : null
                      )
                      .filter(Boolean)
                      .join(' ')}
                  />
                )}

                {sortedReadings.map((r, i) => {
                  const x = chartGeom.xAt(i);
                  return (
                    <g key={r.id}>
                      {r.meanHorizontalMm !== null && (
                        <circle
                          cx={x}
                          cy={chartGeom.yAt(r.meanHorizontalMm)}
                          r={4}
                          fill="#0284c7"
                          stroke="#ffffff"
                          strokeWidth={1.2}
                        />
                      )}
                      {r.meanVerticalMm !== null && (
                        <circle
                          cx={x}
                          cy={chartGeom.yAt(r.meanVerticalMm)}
                          r={4}
                          fill="#d97706"
                          stroke="#ffffff"
                          strokeWidth={1.2}
                        />
                      )}
                      <text
                        x={x}
                        y={chartGeom.H - 10}
                        textAnchor="middle"
                        fontSize={9.5}
                        fill="#64748b"
                      >
                        {formatDateTimeShort(r.timestamp).split(' ')[0]}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {/* Readings Table */}
          {sortedReadings.length === 0 ? (
            <p className="text-sm text-slate-500 py-3">
              No readings saved yet for {activeGauge.refNo}.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3 whitespace-nowrap">Date &amp; Time</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Top</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Bottom</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Left</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Right</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Mean X</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Mean Y</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">ΔX Base</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">ΔY Base</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Mode</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {[...sortedReadings].reverse().map((r) => {
                    const isBase = baselineReading?.id === r.id;
                    const dxBase =
                      baselineReading &&
                      baselineReading.meanHorizontalMm !== null &&
                      r.meanHorizontalMm !== null
                        ? r.meanHorizontalMm - baselineReading.meanHorizontalMm
                        : null;
                    const dyBase =
                      baselineReading &&
                      baselineReading.meanVerticalMm !== null &&
                      r.meanVerticalMm !== null
                        ? r.meanVerticalMm - baselineReading.meanVerticalMm
                        : null;
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-3 font-sans whitespace-nowrap">
                          <div className="font-medium text-slate-900">
                            {formatDateTimeShort(r.timestamp)}
                          </div>
                          {r.notes && (
                            <div className="text-[11px] text-slate-500 max-w-[180px] truncate">
                              {r.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right">
                          {r.topMm !== null ? r.topMm.toFixed(2) : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 text-right">
                          {r.bottomMm !== null ? r.bottomMm.toFixed(2) : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 text-right">
                          {r.leftMm !== null ? r.leftMm.toFixed(2) : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 text-right">
                          {r.rightMm !== null ? r.rightMm.toFixed(2) : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-bold text-sky-800">
                          {r.meanHorizontalMm !== null
                            ? r.meanHorizontalMm.toFixed(2)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-bold text-amber-800">
                          {r.meanVerticalMm !== null
                            ? r.meanVerticalMm.toFixed(2)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 text-right">
                          {dxBase !== null ? `${dxBase >= 0 ? '+' : ''}${dxBase.toFixed(2)}` : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 text-right">
                          {dyBase !== null ? `${dyBase >= 0 ? '+' : ''}${dyBase.toFixed(2)}` : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 font-sans">
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            {r.scanMode}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-sans">
                          <div className="inline-flex items-center gap-1">
                            {r.photoDataUrl && (
                              <button
                                type="button"
                                onClick={() => setPreviewReadingPhoto(r.photoDataUrl!)}
                                title="View saved photo"
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                              >
                                <ImageIcon className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleSetBaseline(r.id)}
                              title="Set as Baseline"
                              className={`min-h-[36px] px-2 rounded-lg border text-xs font-semibold ${
                                isBase
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {isBase ? (
                                <span className="inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Base
                                </span>
                              ) : (
                                'Set Base'
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteReading(r.id)}
                              title="Delete reading"
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* High-Res Camera Capture Modal */}
      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        title="Take Tell-Tale Crack Gauge Photo"
        maxDimension={4096}
        jpegQuality={0.92}
        onCaptured={({ dataUrl }) => {
          setIsCameraOpen(false);
          loadImageUrlToScanner(dataUrl, true);
        }}
      />

      {/* Saved Reading Photo Lightbox */}
      {previewReadingPhoto && (
        <div
          onClick={() => setPreviewReadingPhoto(null)}
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl w-full rounded-2xl bg-white p-3 space-y-2 shadow-2xl"
          >
            <img
              src={previewReadingPhoto}
              alt="Saved Tell-Tale photo"
              className="w-full max-h-[75vh] object-contain rounded-xl bg-slate-100"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setPreviewReadingPhoto(null)}
                className="min-h-[40px] rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  FileText,
  FileUp,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  digitsToHz,
  hzToDigits,
  parseScientificNumber,
} from '../utils/calculations';
import { compressImageFile } from '../utils/photoCompression';
import { CameraCaptureModal } from './CameraCaptureModal';

export interface StrainGaugeCertScanResult {
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  certificateNumber: string | null;
  calibrationDate: string | null;
  gaugeFactor: number | null;
  batchFactor: number | null;
  gaugeLengthMm: number | null;
  thermalCoeffGauge: number | null;
  thermalCoeffSubstrate: number | null;
  resistanceOhms: 120 | 350 | 1000 | null;
  zeroFrequencyHz: number | null;
  zeroDigits: number | null;
  zeroWavelengthNm: number | null;
  zeroTempC: number | null;
  confidence: 'high' | 'medium' | 'low';
  rawSummary: string;
  notes: string;
  fileName: string;
  previewImageDataUrl: string | null;
  attachPreview: boolean;
}

interface StrainGaugeCertScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  gaugeId: string;
  serialNumber: string;
  sensingPrinciple: 'Vibrating Wire' | 'Electrical Resistance' | 'Fiber Optic (FBG)';
  onApply: (result: StrainGaugeCertScanResult) => void;
}

interface ApiCertPayload {
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  certificateNumber: string | null;
  calibrationDate: string | null;
  gaugeFactor: number | null;
  batchFactor: number | null;
  gaugeLengthMm: number | null;
  thermalCoeffGauge: number | null;
  thermalCoeffSubstrate: number | null;
  resistanceOhms: number | null;
  zeroFrequencyHz: number | null;
  zeroDigits: number | null;
  zeroWavelengthNm: number | null;
  zeroTempC: number | null;
  confidence: 'high' | 'medium' | 'low';
  rawSummary: string;
  notes: string;
}

function numToDraft(val: number | null | undefined): string {
  return val !== null && val !== undefined && Number.isFinite(val) ? String(val) : '';
}

function parseDraftNum(raw: string): number | null {
  if (raw.trim() === '') return null;
  const parsed = parseScientificNumber(raw);
  return parsed !== null && Number.isFinite(parsed) ? parsed : null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

async function renderPdfPage1Thumbnail(file: File): Promise<string | null> {
  try {
    const pdfjsLib = await import('pdfjs-dist');
    const workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;
    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.4 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  }
}

export function StrainGaugeCertScanModal({
  isOpen,
  onClose,
  gaugeId,
  serialNumber,
  sensingPrinciple,
  onApply,
}: StrainGaugeCertScanModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [sourceDataUrl, setSourceDataUrl] = useState<string | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [isPdf, setIsPdf] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanMeta, setScanMeta] = useState<{
    confidence: 'high' | 'medium' | 'low';
    rawSummary: string;
    notes: string;
    hasUnitMismatch: boolean;
  } | null>(null);

  // Editable draft fields
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [certSerial, setCertSerial] = useState('');
  const [certNumber, setCertNumber] = useState('');
  const [calDate, setCalDate] = useState('');
  const [gaugeFactor, setGaugeFactor] = useState('');
  const [batchFactor, setBatchFactor] = useState('');
  const [gaugeLengthMm, setGaugeLengthMm] = useState('');
  const [alphaGauge, setAlphaGauge] = useState('');
  const [alphaSub, setAlphaSub] = useState('');
  const [resistanceOhms, setResistanceOhms] = useState<'' | '120' | '350' | '1000'>('');
  const [zeroHz, setZeroHz] = useState('');
  const [zeroDigits, setZeroDigits] = useState('');
  const [zeroWavelength, setZeroWavelength] = useState('');
  const [zeroTemp, setZeroTemp] = useState('');
  const [attachPreview, setAttachPreview] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setCameraOpen(false);
    setSourceDataUrl(null);
    setPreviewDataUrl(null);
    setFileName('');
    setIsPdf(false);
    setScanning(false);
    setScanError(null);
    setScanMeta(null);
    setManufacturer('');
    setModel('');
    setCertSerial('');
    setCertNumber('');
    setCalDate('');
    setGaugeFactor('');
    setBatchFactor('');
    setGaugeLengthMm('');
    setAlphaGauge('');
    setAlphaSub('');
    setResistanceOhms('');
    setZeroHz('');
    setZeroDigits('');
    setZeroWavelength('');
    setZeroTemp('');
    setAttachPreview(true);
  }, [isOpen]);

  if (!isOpen) return null;

  const analyzeCertificate = async (dataUrl: string, name: string) => {
    setScanning(true);
    setScanError(null);
    setScanMeta(null);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setScanning(false);
      setScanError(
        'You appear to be offline. Reading calibration certificates requires a network connection, or you can enter the values manually below.'
      );
      return;
    }

    try {
      const response = await fetch('/api/strain-gauge/scan-cert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileDataUrl: dataUrl,
          fileName: name,
          hintSerialNumber: serialNumber || undefined,
          hintGaugeId: gaugeId || undefined,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json()
        : null;

      if (!response.ok) {
        const msg =
          payload && typeof payload.error === 'string'
            ? payload.error
            : `Could not analyze certificate (HTTP ${response.status}).`;
        throw new Error(msg);
      }

      const data = payload as ApiCertPayload;

      let nextDigits = data.zeroDigits ?? null;
      let nextHz = data.zeroFrequencyHz ?? null;
      let hasUnitMismatch = false;

      if (nextDigits !== null && nextHz !== null) {
        const expected = hzToDigits(nextHz);
        if (expected !== null && Math.abs(expected - nextDigits) > 2.5) {
          hasUnitMismatch = true;
        }
      } else if (nextDigits !== null && nextHz === null) {
        nextHz = digitsToHz(nextDigits);
      } else if (nextHz !== null && nextDigits === null) {
        nextDigits = hzToDigits(nextHz);
      }

      setManufacturer(data.manufacturer ?? '');
      setModel(data.model ?? '');
      setCertSerial(data.serialNumber ?? '');
      setCertNumber(data.certificateNumber ?? '');
      setCalDate(data.calibrationDate ?? '');
      setGaugeFactor(numToDraft(data.gaugeFactor));
      setBatchFactor(numToDraft(data.batchFactor));
      setGaugeLengthMm(numToDraft(data.gaugeLengthMm));
      setAlphaGauge(numToDraft(data.thermalCoeffGauge));
      setAlphaSub(numToDraft(data.thermalCoeffSubstrate));
      if (data.resistanceOhms === 120 || data.resistanceOhms === 350 || data.resistanceOhms === 1000) {
        setResistanceOhms(String(data.resistanceOhms) as '120' | '350' | '1000');
      } else {
        setResistanceOhms('');
      }
      setZeroHz(numToDraft(nextHz));
      setZeroDigits(numToDraft(nextDigits));
      setZeroWavelength(numToDraft(data.zeroWavelengthNm));
      setZeroTemp(numToDraft(data.zeroTempC));

      setScanMeta({
        confidence: data.confidence ?? 'low',
        rawSummary: data.rawSummary ?? '',
        notes: data.notes ?? '',
        hasUnitMismatch,
      });
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'Failed to extract values from the calibration certificate.'
      );
    } finally {
      setScanning(false);
    }
  };

  const handleFileSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    const looksPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

    setScanError(null);
    setFileName(file.name);
    setIsPdf(looksPdf);

    try {
      if (looksPdf) {
        if (file.size > 10 * 1024 * 1024) {
          setScanError('PDF file exceeds the 10 MB limit. Please upload a smaller PDF.');
          return;
        }
        const [dataUrl, thumb] = await Promise.all([
          readFileAsDataUrl(file),
          renderPdfPage1Thumbnail(file),
        ]);
        const normalized = dataUrl.startsWith('data:application/pdf')
          ? dataUrl
          : dataUrl.replace(/^data:[^;]*;/, 'data:application/pdf;');
        setSourceDataUrl(normalized);
        setPreviewDataUrl(thumb);
        void analyzeCertificate(normalized, file.name);
      } else {
        const compressed = await compressImageFile(file, 1600, 0.86);
        setSourceDataUrl(compressed.dataUrl);
        setPreviewDataUrl(compressed.dataUrl);
        void analyzeCertificate(compressed.dataUrl, file.name);
      }
    } catch {
      setScanError('Could not read the selected file. Please try another PDF or image.');
    }
  };

  const handleCameraCaptured = (res: { dataUrl: string; sizeKb: number; caption?: string }) => {
    setCameraOpen(false);
    const name = `${gaugeId || 'strain-gauge'}-cert-${Date.now()}.jpg`;
    setFileName(name);
    setIsPdf(false);
    setSourceDataUrl(res.dataUrl);
    setPreviewDataUrl(res.dataUrl);
    void analyzeCertificate(res.dataUrl, name);
  };

  const handleZeroHzChange = (raw: string) => {
    setZeroHz(raw);
    if (raw.trim() === '') {
      setZeroDigits('');
      return;
    }
    const parsed = parseScientificNumber(raw);
    if (parsed !== null && parsed >= 0) {
      setZeroDigits(numToDraft(hzToDigits(parsed)));
      if (scanMeta?.hasUnitMismatch) {
        setScanMeta((m) => (m ? { ...m, hasUnitMismatch: false } : m));
      }
    }
  };

  const handleZeroDigitsChange = (raw: string) => {
    setZeroDigits(raw);
    if (raw.trim() === '') {
      setZeroHz('');
      return;
    }
    const parsed = parseScientificNumber(raw);
    if (parsed !== null && parsed >= 0) {
      setZeroHz(numToDraft(digitsToHz(parsed)));
      if (scanMeta?.hasUnitMismatch) {
        setScanMeta((m) => (m ? { ...m, hasUnitMismatch: false } : m));
      }
    }
  };

  const hasAnyValue =
    Boolean(manufacturer.trim()) ||
    Boolean(model.trim()) ||
    Boolean(certSerial.trim()) ||
    Boolean(certNumber.trim()) ||
    Boolean(calDate.trim()) ||
    parseDraftNum(gaugeFactor) !== null ||
    parseDraftNum(batchFactor) !== null ||
    parseDraftNum(gaugeLengthMm) !== null ||
    parseDraftNum(alphaGauge) !== null ||
    parseDraftNum(alphaSub) !== null ||
    Boolean(resistanceOhms) ||
    parseDraftNum(zeroHz) !== null ||
    parseDraftNum(zeroDigits) !== null ||
    parseDraftNum(zeroWavelength) !== null ||
    parseDraftNum(zeroTemp) !== null;

  const handleApply = () => {
    const hz = parseDraftNum(zeroHz);
    const digits = parseDraftNum(zeroDigits);
    const finalDigits =
      digits !== null && digits >= 0
        ? digits
        : hz !== null && hz >= 0
          ? hzToDigits(hz)
          : null;
    const finalHz =
      hz !== null && hz >= 0
        ? hz
        : digits !== null && digits >= 0
          ? digitsToHz(digits)
          : null;

    onApply({
      manufacturer: manufacturer.trim() || null,
      model: model.trim() || null,
      serialNumber: certSerial.trim() || null,
      certificateNumber: certNumber.trim() || null,
      calibrationDate: calDate.trim() || null,
      gaugeFactor: parseDraftNum(gaugeFactor),
      batchFactor: parseDraftNum(batchFactor),
      gaugeLengthMm: parseDraftNum(gaugeLengthMm),
      thermalCoeffGauge: parseDraftNum(alphaGauge),
      thermalCoeffSubstrate: parseDraftNum(alphaSub),
      resistanceOhms: resistanceOhms ? (Number(resistanceOhms) as 120 | 350 | 1000) : null,
      zeroFrequencyHz: finalHz,
      zeroDigits: finalDigits,
      zeroWavelengthNm: parseDraftNum(zeroWavelength),
      zeroTempC: parseDraftNum(zeroTemp),
      confidence: scanMeta?.confidence ?? 'medium',
      rawSummary: scanMeta?.rawSummary ?? '',
      notes: scanMeta?.notes ?? '',
      fileName: fileName || 'calibration-certificate',
      previewImageDataUrl: previewDataUrl,
      attachPreview: attachPreview && Boolean(previewDataUrl),
    });
    onClose();
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 sm:p-4 overflow-y-auto"
        onClick={onClose}
      >
        <div
          className="w-full max-w-3xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 sm:px-5 py-3.5 bg-slate-50/70">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 rounded-lg bg-sky-100 p-1.5 text-sky-700">
                <FileText className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Import Calibration Certificate — {gaugeId || 'Strain Gauge'}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Upload a PDF certificate or take/upload a photo to extract Gauge Factor, Batch Factor, serial number, and factory zero readings.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close certificate importer"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-4 max-h-[82vh] overflow-y-auto">
            {/* Upload / Camera Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={scanning}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <FileUp className="w-4 h-4" />
                <span>{sourceDataUrl ? 'Replace PDF / Image' : 'Upload Certificate (PDF / Photo)'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,image/*"
                className="hidden"
                onChange={(e) => {
                  void handleFileSelected(e.target.files);
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                disabled={scanning}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                <span>Take Photo of Cert</span>
              </button>

              {sourceDataUrl && !scanning && (
                <button
                  type="button"
                  onClick={() => void analyzeCertificate(sourceDataUrl, fileName)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Rescan</span>
                </button>
              )}
            </div>

            {/* Preview */}
            {sourceDataUrl ? (
              <div className="relative rounded-xl border border-slate-200 bg-slate-100 overflow-hidden">
                {previewDataUrl ? (
                  <img
                    src={previewDataUrl}
                    alt={fileName || 'Calibration certificate preview'}
                    className="w-full max-h-56 object-contain mx-auto bg-white"
                  />
                ) : (
                  <div className="flex items-center justify-center gap-2 py-10 text-xs sm:text-sm text-slate-700">
                    <FileText className="w-5 h-5 text-sky-700" />
                    <span className="font-medium truncate max-w-md">{fileName}</span>
                  </div>
                )}
                {fileName && (
                  <div className="px-3 py-1.5 border-t border-slate-200 bg-slate-50 text-[11px] text-slate-600 flex items-center justify-between gap-2">
                    <span className="truncate font-mono">{fileName}</span>
                    <span className="shrink-0 uppercase font-semibold text-slate-500">
                      {isPdf ? 'PDF Certificate' : 'Photo'}
                    </span>
                  </div>
                )}
                {scanning && (
                  <div className="absolute inset-0 bg-slate-950/65 flex flex-col items-center justify-center gap-2 text-white">
                    <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
                    <span className="text-xs sm:text-sm font-semibold">
                      Extracting calibration factors &amp; zero readings…
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-7 text-center space-y-1.5">
                <FileText className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-xs sm:text-sm font-medium text-slate-700">
                  No calibration certificate selected yet
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Supports manufacturer PDFs and photos (Geokon, RST, Sisgeo, Soil Instruments, Roctest, etc.). Blank fields will leave your existing gauge values untouched.
                </p>
              </div>
            )}

            {/* Error Banner */}
            {scanError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                <div className="space-y-1 flex-1">
                  <p className="font-semibold">Could not auto-read certificate</p>
                  <p>{scanError}</p>
                </div>
              </div>
            )}

            {/* Detection Summary */}
            {scanMeta && !scanning && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1.5 ${
                  scanMeta.confidence === 'high' && !scanMeta.hasUnitMismatch
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                    : 'border-amber-200 bg-amber-50/70 text-amber-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold">
                    {scanMeta.confidence === 'high' && !scanMeta.hasUnitMismatch ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-700" />
                    )}
                    <span>Certificate scanned — review extracted values below</span>
                  </div>
                  <span className="font-mono text-[11px] uppercase tracking-wide font-semibold">
                    Confidence: {scanMeta.confidence}
                  </span>
                </div>

                {scanMeta.hasUnitMismatch && (
                  <p className="font-semibold text-rose-800">
                    Discrepancy check: Zero Digits (R₀) and Zero Frequency (f₀) do not match f²/1000. Verify against the certificate before applying.
                  </p>
                )}

                {scanMeta.rawSummary && (
                  <p className="font-mono text-[11px] text-slate-700 bg-white/80 border border-slate-200/80 rounded px-2 py-1">
                    {scanMeta.rawSummary}
                  </p>
                )}

                {scanMeta.notes && <p>{scanMeta.notes}</p>}
              </div>
            )}

            {/* Editable Extracted Fields */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Extracted Calibration Values (Editable)
                </h4>
                <span className="text-[11px] text-slate-500">
                  Leave blank to keep current gauge value
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Manufacturer
                  </label>
                  <input
                    type="text"
                    value={manufacturer}
                    onChange={(e) => setManufacturer(e.target.value)}
                    placeholder="e.g. Geokon"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Model
                  </label>
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="e.g. 4911-4"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Serial Number
                  </label>
                  <input
                    type="text"
                    value={certSerial}
                    onChange={(e) => setCertSerial(e.target.value)}
                    placeholder="e.g. 2201456"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Certificate / Report No.
                  </label>
                  <input
                    type="text"
                    value={certNumber}
                    onChange={(e) => setCertNumber(e.target.value)}
                    placeholder="Optional"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Calibration Date
                  </label>
                  <input
                    type="date"
                    value={calDate}
                    onChange={(e) => setCalDate(e.target.value)}
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Gauge Length (mm)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={gaugeLengthMm}
                    onChange={(e) => setGaugeLengthMm(e.target.value)}
                    placeholder="e.g. 150"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                    {sensingPrinciple === 'Fiber Optic (FBG)'
                      ? 'Sensitivity (pm/με)'
                      : 'Gauge Factor G'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={gaugeFactor}
                    onChange={(e) => setGaugeFactor(e.target.value)}
                    placeholder="e.g. 0.341"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                    Batch Factor B
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={batchFactor}
                    onChange={(e) => setBatchFactor(e.target.value)}
                    placeholder="e.g. 0.985"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Zero Temp T₀ (°C)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={zeroTemp}
                    onChange={(e) => setZeroTemp(e.target.value)}
                    placeholder="e.g. 21.5"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono"
                  />
                </div>

                {sensingPrinciple === 'Vibrating Wire' && (
                  <>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                        Zero Freq f₀ (Hz)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={zeroHz}
                        onChange={(e) => handleZeroHzChange(e.target.value)}
                        placeholder="Auto-synced"
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                        Zero Digits R₀ (B units)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={zeroDigits}
                        onChange={(e) => handleZeroDigitsChange(e.target.value)}
                        placeholder="Auto-synced"
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono font-semibold"
                      />
                    </div>
                  </>
                )}

                {sensingPrinciple === 'Fiber Optic (FBG)' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                      Zero Wavelength λ₀ (nm)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={zeroWavelength}
                      onChange={(e) => setZeroWavelength(e.target.value)}
                      placeholder="e.g. 1545.38"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono font-semibold"
                    />
                  </div>
                )}

                {sensingPrinciple === 'Electrical Resistance' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                      Bridge Resistance (Ω)
                    </label>
                    <select
                      value={resistanceOhms}
                      onChange={(e) =>
                        setResistanceOhms(e.target.value as '' | '120' | '350' | '1000')
                      }
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono"
                    >
                      <option value="">Keep current</option>
                      <option value="120">120 Ω</option>
                      <option value="350">350 Ω</option>
                      <option value="1000">1000 Ω</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    α_gauge (ppm/°C)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={alphaGauge}
                    onChange={(e) => setAlphaGauge(e.target.value)}
                    placeholder="e.g. 12.2"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    α_substrate (ppm/°C)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={alphaSub}
                    onChange={(e) => setAlphaSub(e.target.value)}
                    placeholder="e.g. 10.4 / 12.2"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-mono"
                  />
                </div>
              </div>

              {previewDataUrl && (
                <label className="flex items-center gap-2 pt-1 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={attachPreview}
                    onChange={(e) => setAttachPreview(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600"
                  />
                  <span>
                    Save certificate preview to this gauge&apos;s Drawings &amp; Documents tab
                  </span>
                </label>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 sm:px-5 py-3 bg-slate-50/70">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={scanning || !hasAnyValue}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              <Check className="w-4 h-4" />
              <span>Apply to Gauge Calibration</span>
            </button>
          </div>
        </div>
      </div>

      {cameraOpen && (
        <CameraCaptureModal
          isOpen={cameraOpen}
          onClose={() => setCameraOpen(false)}
          title="Photograph Calibration Certificate"
          maxDimension={1600}
          jpegQuality={0.86}
          onCaptured={handleCameraCaptured}
        />
      )}
    </>
  );
}

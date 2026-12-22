import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ScanLine,
  Upload,
  X,
} from 'lucide-react';
import {
  digitsToHz,
  hzToDigits,
  parseScientificNumber,
  thermistorOhmsToCelsius,
} from '../utils/calculations';
import { compressImageFile } from '../utils/photoCompression';
import { CameraCaptureModal } from './CameraCaptureModal';

export interface VwReaderScanResult {
  digits: number | null;
  frequencyHz: number | null;
  temperatureC: number | null;
  thermistorOhms: number | null;
  detectedReadingUnit: 'digits' | 'hz' | 'both' | 'unknown';
  confidence: 'high' | 'medium' | 'low';
  rawDisplayText: string;
  notes: string;
  photoDataUrl: string | null;
  photoSizeKb: number;
  attachPhoto: boolean;
}

interface VwReaderScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  allowAttachPhoto?: boolean;
  defaultAttachPhoto?: boolean;
  onApply: (result: VwReaderScanResult) => void;
}

interface ApiScanPayload {
  digits: number | null;
  frequencyHz: number | null;
  temperatureC: number | null;
  thermistorOhms: number | null;
  detectedReadingUnit: 'digits' | 'hz' | 'both' | 'unknown';
  confidence: 'high' | 'medium' | 'low';
  rawDisplayText: string;
  notes: string;
}

function numToDraft(val: number | null | undefined): string {
  return val !== null && val !== undefined && Number.isFinite(val) ? String(val) : '';
}

export function VwReaderScanModal({
  isOpen,
  onClose,
  title = 'Scan VW Reader Photo',
  subtitle = 'Capture or upload a clear photo of the vibrating wire readout screen (B units / digits, Hz, and temperature).',
  allowAttachPhoto = false,
  defaultAttachPhoto = true,
  onApply,
}: VwReaderScanModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoSizeKb, setPhotoSizeKb] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanMeta, setScanMeta] = useState<{
    detectedReadingUnit: 'digits' | 'hz' | 'both' | 'unknown';
    confidence: 'high' | 'medium' | 'low';
    rawDisplayText: string;
    notes: string;
    hasUnitMismatch: boolean;
  } | null>(null);

  const [digitsDraft, setDigitsDraft] = useState('');
  const [hzDraft, setHzDraft] = useState('');
  const [tempDraft, setTempDraft] = useState('');
  const [ohmsDraft, setOhmsDraft] = useState('');
  const [attachPhoto, setAttachPhoto] = useState(defaultAttachPhoto);

  useEffect(() => {
    if (!isOpen) return;
    setCameraOpen(false);
    setPhotoDataUrl(null);
    setPhotoSizeKb(0);
    setScanning(false);
    setScanError(null);
    setScanMeta(null);
    setDigitsDraft('');
    setHzDraft('');
    setTempDraft('');
    setOhmsDraft('');
    setAttachPhoto(defaultAttachPhoto);
  }, [isOpen, defaultAttachPhoto]);

  if (!isOpen) return null;

  const analyzePhoto = async (dataUrl: string) => {
    setScanning(true);
    setScanError(null);
    setScanMeta(null);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setScanning(false);
      setScanError(
        'You appear to be offline. Photo reading requires a network connection, or you can enter the values manually below.'
      );
      return;
    }

    try {
      const response = await fetch('/api/vw-reader/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageDataUrl: dataUrl }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json()
        : null;

      if (!response.ok) {
        const msg =
          payload && typeof payload.error === 'string'
            ? payload.error
            : `Could not analyze photo (HTTP ${response.status}).`;
        throw new Error(msg);
      }

      const data = payload as ApiScanPayload;
      let nextDigits = data.digits ?? null;
      let nextHz = data.frequencyHz ?? null;
      let hasUnitMismatch = false;

      if (nextDigits !== null && nextHz !== null) {
        const expectedDigits = hzToDigits(nextHz);
        if (expectedDigits !== null && Math.abs(expectedDigits - nextDigits) > 2.5) {
          hasUnitMismatch = true;
        }
      } else if (nextDigits !== null && nextHz === null) {
        nextHz = digitsToHz(nextDigits);
      } else if (nextHz !== null && nextDigits === null) {
        nextDigits = hzToDigits(nextHz);
      }

      let nextOhms = data.thermistorOhms ?? null;
      let nextTemp = data.temperatureC ?? null;
      if (nextTemp === null && nextOhms !== null) {
        nextTemp = thermistorOhmsToCelsius(nextOhms);
      }

      setDigitsDraft(numToDraft(nextDigits));
      setHzDraft(numToDraft(nextHz));
      setTempDraft(numToDraft(nextTemp));
      setOhmsDraft(numToDraft(nextOhms));

      setScanMeta({
        detectedReadingUnit: data.detectedReadingUnit ?? 'unknown',
        confidence: data.confidence ?? 'low',
        rawDisplayText: data.rawDisplayText ?? '',
        notes: data.notes ?? '',
        hasUnitMismatch,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to read the VW reader display. Please try again or enter values manually.';
      setScanError(msg);
    } finally {
      setScanning(false);
    }
  };

  const handlePhotoReady = (dataUrl: string, sizeKb: number) => {
    setPhotoDataUrl(dataUrl);
    setPhotoSizeKb(sizeKb);
    void analyzePhoto(dataUrl);
  };

  const handleFileChange = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    try {
      const compressed = await compressImageFile(file, 1400, 0.85);
      handlePhotoReady(compressed.dataUrl, compressed.sizeKb);
    } catch {
      setScanError('Could not read the selected image file. Please try another photo.');
    }
  };

  const handleDigitsChange = (raw: string) => {
    setDigitsDraft(raw);
    if (raw.trim() === '') {
      setHzDraft('');
      return;
    }
    const parsed = parseScientificNumber(raw);
    if (parsed !== null && Number.isFinite(parsed) && parsed >= 0) {
      setHzDraft(numToDraft(digitsToHz(parsed)));
      if (scanMeta?.hasUnitMismatch) {
        setScanMeta((m) => (m ? { ...m, hasUnitMismatch: false } : m));
      }
    }
  };

  const handleHzChange = (raw: string) => {
    setHzDraft(raw);
    if (raw.trim() === '') {
      setDigitsDraft('');
      return;
    }
    const parsed = parseScientificNumber(raw);
    if (parsed !== null && Number.isFinite(parsed) && parsed >= 0) {
      setDigitsDraft(numToDraft(hzToDigits(parsed)));
      if (scanMeta?.hasUnitMismatch) {
        setScanMeta((m) => (m ? { ...m, hasUnitMismatch: false } : m));
      }
    }
  };

  const handleOhmsChange = (raw: string) => {
    setOhmsDraft(raw);
    if (raw.trim() === '') return;
    const parsed = parseScientificNumber(raw);
    if (parsed !== null && Number.isFinite(parsed) && parsed >= 0) {
      const c = thermistorOhmsToCelsius(parsed);
      if (c !== null) setTempDraft(numToDraft(c));
    }
  };

  const parsedDigits = digitsDraft.trim() ? parseScientificNumber(digitsDraft) : null;
  const parsedHz = hzDraft.trim() ? parseScientificNumber(hzDraft) : null;
  const parsedTemp = tempDraft.trim() ? parseScientificNumber(tempDraft) : null;
  const parsedOhms = ohmsDraft.trim() ? parseScientificNumber(ohmsDraft) : null;

  const canApply =
    !scanning &&
    ((parsedDigits !== null && parsedDigits >= 0) ||
      (parsedHz !== null && parsedHz >= 0) ||
      parsedTemp !== null ||
      (parsedOhms !== null && parsedOhms >= 0));

  const handleApply = () => {
    const finalDigits =
      parsedDigits !== null && parsedDigits >= 0
        ? parsedDigits
        : parsedHz !== null && parsedHz >= 0
          ? hzToDigits(parsedHz)
          : null;
    const finalHz =
      parsedHz !== null && parsedHz >= 0
        ? parsedHz
        : parsedDigits !== null && parsedDigits >= 0
          ? digitsToHz(parsedDigits)
          : null;
    const finalOhms = parsedOhms !== null && parsedOhms >= 0 ? parsedOhms : null;
    const finalTemp =
      parsedTemp !== null
        ? parsedTemp
        : finalOhms !== null
          ? thermistorOhmsToCelsius(finalOhms)
          : null;

    onApply({
      digits: finalDigits,
      frequencyHz: finalHz,
      temperatureC: finalTemp,
      thermistorOhms: finalOhms,
      detectedReadingUnit: scanMeta?.detectedReadingUnit ?? 'unknown',
      confidence: scanMeta?.confidence ?? 'medium',
      rawDisplayText: scanMeta?.rawDisplayText ?? '',
      notes: scanMeta?.notes ?? '',
      photoDataUrl,
      photoSizeKb,
      attachPhoto: allowAttachPhoto && attachPhoto && Boolean(photoDataUrl),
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
          className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 sm:px-5 py-3.5 bg-slate-50/70">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 rounded-lg bg-sky-100 p-1.5 text-sky-700">
                <ScanLine className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  {title}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">{subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scanner"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-4 max-h-[82vh] overflow-y-auto">
            {/* Capture / Upload Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                disabled={scanning}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                <span>{photoDataUrl ? 'Retake Photo' : 'Take Reader Photo'}</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={scanning}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Upload className="w-4 h-4" />
                <span>Upload / Gallery</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void handleFileChange(e.target.files);
                  e.target.value = '';
                }}
              />

              {photoDataUrl && !scanning && (
                <button
                  type="button"
                  onClick={() => void analyzePhoto(photoDataUrl)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Rescan</span>
                </button>
              )}
            </div>

            {/* Photo Preview */}
            {photoDataUrl ? (
              <div className="relative rounded-xl border border-slate-200 bg-slate-900 overflow-hidden">
                <img
                  src={photoDataUrl}
                  alt="Captured VW readout display"
                  className="w-full max-h-60 object-contain mx-auto"
                />
                {scanning && (
                  <div className="absolute inset-0 bg-slate-950/70 flex flex-col items-center justify-center gap-2 text-white">
                    <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
                    <span className="text-xs sm:text-sm font-semibold">
                      Reading vibrating wire display…
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-7 text-center space-y-1.5">
                <ScanLine className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-xs sm:text-sm font-medium text-slate-700">
                  No reader photo selected yet
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Hold the camera square to the screen to avoid LCD glare. You can always review and edit every detected value before filling the boxes.
                </p>
              </div>
            )}

            {/* Error Banner */}
            {scanError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                <div className="space-y-1 flex-1">
                  <p className="font-semibold">Could not auto-read display</p>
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
                    <span>
                      Detected:{' '}
                      {scanMeta.detectedReadingUnit === 'digits'
                        ? 'Digits (B units)'
                        : scanMeta.detectedReadingUnit === 'hz'
                          ? 'Frequency (Hz)'
                          : scanMeta.detectedReadingUnit === 'both'
                            ? 'Digits (B units) & Frequency (Hz)'
                            : 'Check values carefully'}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] uppercase tracking-wide font-semibold">
                    Confidence: {scanMeta.confidence}
                  </span>
                </div>

                {scanMeta.hasUnitMismatch && (
                  <p className="font-semibold text-rose-800">
                    Discrepancy check: displayed Digits and Hz do not match f²/1000. Please verify against the photo and edit the correct box below.
                  </p>
                )}

                {scanMeta.rawDisplayText && (
                  <p className="font-mono text-[11px] text-slate-700 bg-white/80 border border-slate-200/80 rounded px-2 py-1">
                    Screen text: {scanMeta.rawDisplayText}
                  </p>
                )}

                {scanMeta.notes && <p>{scanMeta.notes}</p>}
              </div>
            )}

            {/* Editable Confirmation Fields */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Review &amp; Edit Before Filling
                </h4>
                <span className="text-[11px] text-slate-500">
                  Digits ↔ Hz stay synced
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Digits (B units / Hz² × 10⁻³)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={digitsDraft}
                    onChange={(e) => handleDigitsChange(e.target.value)}
                    placeholder="e.g. 8865.03"
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono font-semibold tabular-nums text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Frequency (Hz)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={hzDraft}
                    onChange={(e) => handleHzChange(e.target.value)}
                    placeholder="e.g. 2977.42"
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono font-semibold tabular-nums text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Temperature (°C)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={tempDraft}
                    onChange={(e) => setTempDraft(e.target.value)}
                    placeholder="e.g. 11.4"
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono tabular-nums text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Thermistor Resistance (Ω, optional)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={ohmsDraft}
                    onChange={(e) => handleOhmsChange(e.target.value)}
                    placeholder="e.g. 3000"
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono tabular-nums text-slate-900"
                  />
                </div>
              </div>

              {allowAttachPhoto && photoDataUrl && (
                <label className="flex items-center gap-2 pt-1 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={attachPhoto}
                    onChange={(e) => setAttachPhoto(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600"
                  />
                  <span>Save this reader photo to the record&apos;s site photos</span>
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
              disabled={!canApply}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              <Check className="w-4 h-4" />
              <span>Apply to Reading Boxes</span>
            </button>
          </div>
        </div>
      </div>

      {cameraOpen && (
        <CameraCaptureModal
          isOpen={cameraOpen}
          onClose={() => setCameraOpen(false)}
          title="Photograph VW Readout Screen"
          maxDimension={1400}
          jpegQuality={0.85}
          onCaptured={(res) => {
            setCameraOpen(false);
            handlePhotoReady(res.dataUrl, res.sizeKb);
          }}
        />
      )}
    </>
  );
}

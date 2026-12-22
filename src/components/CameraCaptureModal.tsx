import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Settings, Upload, X, AlertCircle } from 'lucide-react';
import { compressCanvasToPhoto, compressImageFile } from '../utils/photoCompression';
import { isAndroidApp } from '../utils/androidUpdater';
import { openAndroidAppSettings } from '../utils/nativeSpeech';

interface CameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCaptured: (result: { dataUrl: string; sizeKb: number; caption?: string }) => void;
  title?: string;
  maxDimension?: number;
  jpegQuality?: number;
}

export function CameraCaptureModal({
  isOpen,
  onClose,
  onCaptured,
  title = 'Take Borehole Photo',
  maxDimension = 1024,
  jpegQuality = 0.72,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [status, setStatus] = useState<'requesting' | 'ready' | 'error'>('requesting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      stopStream();
      setStatus('requesting');
      setErrorMessage(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStatus('error');
        setErrorMessage(
          'Live camera API is unavailable on this device/browser. Use the device camera or photo picker below.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {
            // Autoplay fallback handled by muted + playsInline
          });
        }
        setStatus('ready');
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        setStatus('error');
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMessage(
            'Camera permission was denied. Allow Camera access in your phone or browser Settings, or pick an image file below.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMessage(
            'No camera hardware was detected. Use the photo picker below to attach an image.'
          );
        } else {
          setErrorMessage(
            'Could not open live camera preview. Grant Camera permission or use the device photo picker below.'
          );
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [isOpen, facingMode]);

  if (!isOpen) return null;

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setErrorMessage('Camera frame is not ready yet. Please try again.');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const compressed = compressCanvasToPhoto(canvas, maxDimension, jpegQuality);
    stopStream();
    onCaptured({
      dataUrl: compressed.dataUrl,
      sizeKb: compressed.sizeKb,
      caption: `Field Photo ${new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })}`,
    });
    onClose();
  };

  const handleFallbackFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    try {
      const compressed = await compressImageFile(file, maxDimension, jpegQuality);
      stopStream();
      onCaptured({
        dataUrl: compressed.dataUrl,
        sizeKb: compressed.sizeKb,
        caption: file.name.replace(/\.[^.]+$/, ''),
      });
      onClose();
    } catch {
      setErrorMessage('Could not process selected photo.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl bg-white border border-slate-200 overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-sky-700" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera"
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {status === 'error' ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 space-y-3">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                <p>{errorMessage}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open System Camera / File Picker</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    onChange={(e) => handleFallbackFile(e.target.files)}
                  />
                </label>
                {isAndroidApp() && (
                  <button
                    type="button"
                    onClick={() => void openAndroidAppSettings()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open Android App Permissions</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-slate-900 flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {status === 'requesting' && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-900/70 text-xs font-medium text-white">
                  Requesting camera permission...
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
              }
              disabled={status !== 'ready'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Flip Camera</span>
            </button>

            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Device Camera / Gallery</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={(e) => handleFallbackFile(e.target.files)}
                />
              </label>

              {status === 'ready' && (
                <button
                  type="button"
                  onClick={handleCaptureFrame}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Capture Photo</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

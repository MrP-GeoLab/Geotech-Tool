import { useEffect, useRef, useState } from 'react';
import { Check, Eraser, PenTool, X } from 'lucide-react';

interface SignaturePadModalProps {
  isOpen: boolean;
  initialName?: string;
  onSave: (dataUrl: string) => void;
  onClose: () => void;
}

interface Point {
  x: number;
  y: number;
}

export function SignaturePadModal({
  isOpen,
  initialName,
  onSave,
  onClose,
}: SignaturePadModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<Point | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [hasStrokes, setHasStrokes] = useState(false);

  // Logical canvas resolution (high-DPI crisp strokes)
  const LOGICAL_W = 900;
  const LOGICAL_H = 340;

  useEffect(() => {
    if (!isOpen) return;
    setHasStrokes(false);
    isDrawingRef.current = false;
    lastPointRef.current = null;
    activePointerIdRef.current = null;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);
  }, [isOpen]);

  if (!isOpen) return null;

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * LOGICAL_W,
      y: ((e.clientY - rect.top) / rect.height) * LOGICAL_H,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pt = getCanvasPoint(e);
    if (!pt) return;

    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
    activePointerIdRef.current = e.pointerId;
    isDrawingRef.current = true;
    lastPointRef.current = pt;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    setHasStrokes(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    if (
      activePointerIdRef.current !== null &&
      e.pointerId !== activePointerIdRef.current
    ) {
      return;
    }
    const canvas = canvasRef.current;
    const prev = lastPointRef.current;
    const next = getCanvasPoint(e);
    if (!canvas || !prev || !next) return;

    e.preventDefault();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const midX = (prev.x + next.x) / 2;
    const midY = (prev.y + next.y) / 2;

    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();

    lastPointRef.current = next;
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    if (activePointerIdRef.current === e.pointerId) {
      try {
        canvasRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      activePointerIdRef.current = null;
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);
    }
    setHasStrokes(false);
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStrokes) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.getImageData(0, 0, LOGICAL_W, LOGICAL_H);
    const { data, width, height } = imgData;

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = data[(y * width + x) * 4 + 3];
        if (alpha > 8) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      return;
    }

    const pad = 18;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

    // Export trimmed white-backed PNG at reasonable dimensions (max 640px wide)
    const scale = Math.min(1, 640 / Math.max(1, sw));
    const outW = Math.max(1, Math.round(sw * scale));
    const outH = Math.max(1, Math.round(sh * scale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const octx = outCanvas.getContext('2d');
    if (!octx) return;

    octx.fillStyle = '#FFFFFF';
    octx.fillRect(0, 0, outW, outH);
    octx.drawImage(canvas, sx, sy, sw, sh, 0, 0, outW, outH);

    onSave(outCanvas.toDataURL('image/png'));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Handwrite Signature"
    >
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 bg-slate-50">
          <div className="flex items-center gap-2 min-w-0">
            <PenTool className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Handwrite Signature
              </h3>
              {initialName?.trim() && (
                <p className="text-xs text-slate-500 truncate">
                  Signing as: {initialName.trim()}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close signature pad"
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs text-slate-600">
            Sign with your finger, stylus, or mouse inside the box below.
          </p>

          <div className="relative rounded-xl border-2 border-dashed border-slate-300 bg-white overflow-hidden">
            {/* Baseline guideline under the transparent canvas */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-slate-300/80"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-6 bottom-2.5 text-[11px] font-medium text-slate-400 select-none"
            >
              Sign above the line
            </span>

            <canvas
              ref={canvasRef}
              width={LOGICAL_W}
              height={LOGICAL_H}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
              className="relative z-10 block w-full aspect-[900/340] touch-none cursor-crosshair select-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleClear}
              disabled={!hasStrokes}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
            >
              <Eraser className="w-4 h-4" aria-hidden="true" />
              <span>Clear</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={!hasStrokes}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>Save Signature</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

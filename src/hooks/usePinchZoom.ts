import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export const MIN_SCHEMATIC_ZOOM = 1;
export const MAX_SCHEMATIC_ZOOM = 8;

function clampZoom(z: number): number {
  const rounded = Math.round(z * 100) / 100;
  return Math.min(MAX_SCHEMATIC_ZOOM, Math.max(MIN_SCHEMATIC_ZOOM, rounded));
}

export function usePinchZoom(enabled = true) {
  const [zoom, setZoom] = useState<number>(1);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;

  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const pinchAnchorRef = useRef<{ ratio: number; midY: number } | null>(null);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !enabled) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDistRef.current = Math.hypot(dx, dy);
        pinchStartZoomRef.current = zoomRef.current;

        const rect = el.getBoundingClientRect();
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
        pinchAnchorRef.current = {
          ratio: (el.scrollTop + midY) / Math.max(el.scrollHeight, 1),
          midY,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDistRef.current) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const scale = dist / pinchStartDistRef.current;
        setZoom(clampZoom(pinchStartZoomRef.current * scale));
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartDistRef.current = null;
        pinchAnchorRef.current = null;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        setZoom((z) => clampZoom(z * factor));
      }
    };

    const preventGesture = (e: Event) => {
      e.preventDefault();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', preventGesture);
    el.addEventListener('gesturechange', preventGesture);

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', preventGesture);
      el.removeEventListener('gesturechange', preventGesture);
    };
  }, [enabled]);

  useLayoutEffect(() => {
    const el = viewportRef.current;
    const anchor = pinchAnchorRef.current;
    if (!el || !anchor) return;
    el.scrollTop = Math.max(0, anchor.ratio * el.scrollHeight - anchor.midY);
  }, [zoom]);

  return {
    zoom,
    setZoom: (next: number | ((prev: number) => number)) => {
      if (typeof next === 'function') {
        setZoom((prev) => clampZoom(next(prev)));
      } else {
        setZoom(clampZoom(next));
      }
    },
    resetZoom: () => setZoom(1),
    viewportRef,
  };
}

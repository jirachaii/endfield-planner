import { useEffect, useRef, useState } from 'react';

/**
 * Smooth 220ms cubic-out number roll for Endfield `tabular-nums` telemetry KPIs.
 * Immediately snaps when `prefers-reduced-motion: reduce` is active or on initial mount.
 */
export function useTelemetryRoll(target: number, durationMs = 220): number {
  const [display, setDisplay] = useState<number>(target);
  const fromRef = useRef<number>(target);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!Number.isFinite(target)) return;
    if (!initializedRef.current) {
      initializedRef.current = true;
      fromRef.current = target;
      setDisplay(target);
      return;
    }

    const from = fromRef.current;
    if (Math.abs(target - from) < 0.01) {
      setDisplay(target);
      return;
    }

    if (
      typeof window === 'undefined' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      fromRef.current = target;
      setDisplay(target);
      return;
    }

    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (target - from) * eased;
      fromRef.current = next;
      setDisplay(next);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        fromRef.current = target;
        setDisplay(target);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [target, durationMs]);

  return display;
}

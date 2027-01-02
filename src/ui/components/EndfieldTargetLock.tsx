import { type ReactNode, useEffect, useRef, useState } from 'react';

interface EndfieldTargetLockProps {
  /** Incrementing counter — whenever > 0 and changes, fires the full-width R-Scanner + 4-corner bracket lock */
  triggerKey: number;
  /** Optional inverted paper-white pill shown briefly during lock (e.g. "DIRECTIVE LOCKED" or "SOLVE LOCKED") */
  badge?: string;
  /** Smoothly scroll container into view when triggered by Fiona */
  scrollOnTrigger?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Reusable Endfield Target-Lock overlay:
 * - Full-width (0% -> 100% + 68px) halftone R-Scanner wave sweep
 * - 4-corner optical L-brackets snapping inward (scale 1.045 -> 1.0) with 2-step opacity lock flash
 * - Top-right 45° rotated diamond (◆) ping
 */
export function EndfieldTargetLock({
  triggerKey,
  badge = 'DIRECTIVE LOCKED',
  scrollOnTrigger = false,
  className = '',
  children,
}: EndfieldTargetLockProps) {
  const [activeKey, setActiveKey] = useState(0);
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (triggerKey <= 0) return;
    setActiveKey(triggerKey);

    if (scrollOnTrigger && hostRef.current) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      hostRef.current.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        block: 'nearest',
      });
    }

    const timer = window.setTimeout(() => {
      setActiveKey((cur) => (cur === triggerKey ? 0 : cur));
    }, 1250);

    return () => window.clearTimeout(timer);
  }, [triggerKey, scrollOnTrigger]);

  const isLocked = activeKey > 0;

  return (
    <div ref={hostRef} className={`ef-lock-host relative ${className}`}>
      {children}

      {isLocked && (
        <div
          key={`ef-lock-${activeKey}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
        >
          {/* Full-width 0% -> 100% + 68px halftone R-Scanner wave */}
          <div className="ef-scan-track" />

          {/* 4-Corner Optical L-Brackets */}
          <div className="ef-lock-brackets">
            <span className="ef-lb ef-lb-tl" />
            <span className="ef-lb ef-lb-tr" />
            <span className="ef-lb ef-lb-bl" />
            <span className="ef-lb ef-lb-br" />
          </div>

          {/* Top-right 45° diamond ping + paper-white badge */}
          <div className="absolute top-2 right-2 flex items-center gap-2">
            {badge && (
              <span className="ef-lock-badge bg-ef-paper px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-ef-void">
                {badge}
              </span>
            )}
            <span className="ef-lock-diamond" />
          </div>
        </div>
      )}
    </div>
  );
}

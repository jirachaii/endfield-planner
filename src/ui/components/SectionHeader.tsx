import type { ReactNode } from 'react';

export interface SectionHeaderProps {
  index?: string | number;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  accent?: 'yellow' | 'muted' | 'cyan';
  className?: string;
}

const ACCENT_STYLES = {
  yellow: {
    prefix: 'text-ef-yellow',
    pip: 'bg-ef-yellow',
  },
  muted: {
    prefix: 'text-ef-muted',
    pip: 'bg-ef-border-hi',
  },
  cyan: {
    prefix: 'text-ef-cyan',
    pip: 'bg-ef-cyan',
  },
} as const;

export function SectionHeader({
  index,
  title,
  subtitle,
  right,
  accent = 'yellow',
  className = '',
}: SectionHeaderProps) {
  const formattedIndex =
    index !== undefined
      ? typeof index === 'number'
        ? String(index).padStart(2, '0')
        : index
      : undefined;

  const styles = ACCENT_STYLES[accent];

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap ${className}`.trim()}>
      <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.1em]">
        <span className="shrink-0 text-ef-dim">[</span>
        <span className={`shrink-0 font-semibold ${styles.prefix}`}>
          //{formattedIndex ? ` ${formattedIndex}` : ''}
        </span>
        <span className="shrink-0 text-ef-dim">·</span>
        <h2 className="min-w-0 truncate font-display text-xs font-semibold uppercase tracking-[0.12em] text-ef-ink">
          {title}
        </h2>
        <span className="shrink-0 text-ef-dim">]</span>
        {subtitle && (
          <span
            title={subtitle}
            className="ml-1 hidden min-w-0 truncate font-mono text-[10px] tracking-[0.08em] text-ef-muted sm:inline"
          >
            {subtitle}
          </span>
        )}
      </div>

      {/* Hairline horizontal rule + node pip */}
      <div className="hidden min-w-[12px] flex-1 items-center sm:flex" aria-hidden="true">
        <div className="h-px flex-1 bg-ef-border" />
        <div className={`h-1.5 w-1.5 shrink-0 ${styles.pip}`} />
      </div>

      {/* Optional right-hand telemetry slot */}
      {right !== undefined && (
        <div className="ml-auto flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-ef-muted sm:ml-0">
          {right}
        </div>
      )}
    </div>
  );
}

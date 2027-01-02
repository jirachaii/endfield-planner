import { useEffect, useRef, useState } from 'react';
import { Radio, Undo2, X } from 'lucide-react';
import type {
  FionaDiffChip,
  FionaMood,
  FionaTransmission,
} from '../../copilot/copilotTypes';
import { getFionaIconUrl } from '../assets';
import { EndfieldLogoMark } from '../icons/EndfieldIcons';
import { playSfx } from '../sfx/endfieldSfx';

export interface FionaCommsToastProps {
  transmission: FionaTransmission | null;
  onDismiss: () => void;
  onUndo?: (undoId: string) => void;
}

const AUTO_DISMISS_MS = 8500;

interface MoodStyle {
  statusLabel: string;
  accentText: string;
  dotClass: string;
  barClass: string;
  waveAccent: string;
  glowColor: string;
}

function getMoodStyle(mood: FionaMood): MoodStyle {
  switch (mood) {
    case 'blocked':
      return {
        statusLabel: 'Alert',
        accentText: 'text-ef-danger',
        dotClass: 'bg-ef-danger shadow-[0_0_6px_rgba(255,77,94,0.85)]',
        barClass: 'bg-ef-danger',
        waveAccent: '#FF4D5E',
        glowColor: 'rgba(255, 77, 94, 0.24)',
      };
    case 'paired':
      return {
        statusLabel: 'Link active',
        accentText: 'text-ef-ok',
        dotClass: 'bg-ef-ok shadow-[0_0_6px_rgba(44,229,155,0.85)]',
        barClass: 'bg-ef-ok',
        waveAccent: '#2CE59B',
        glowColor: 'rgba(44, 229, 155, 0.22)',
      };
    case 'undo':
      return {
        statusLabel: 'Link active',
        accentText: 'text-ef-yellow',
        dotClass: 'bg-ef-yellow shadow-[0_0_6px_rgba(255,230,0,0.8)]',
        barClass: 'bg-ef-yellow',
        waveAccent: '#FFE600',
        glowColor: 'rgba(255, 230, 0, 0.2)',
      };
    default:
      return {
        statusLabel: 'Directive applied',
        accentText: 'text-ef-yellow',
        dotClass: 'bg-ef-yellow shadow-[0_0_5px_rgba(255,230,0,0.75)]',
        barClass: 'bg-ef-yellow',
        waveAccent: '#FFE600',
        glowColor: 'rgba(255, 230, 0, 0.16)',
      };
  }
}

function getDiffChipClasses(tone: FionaDiffChip['tone']): string {
  switch (tone) {
    case 'yellow':
      return 'border-ef-yellow/35 bg-ef-yellow/10 text-ef-yellow';
    case 'cyan':
      return 'border-ef-cyan/35 bg-ef-cyan/10 text-ef-cyan';
    case 'ok':
      return 'border-ef-ok/35 bg-ef-ok/10 text-ef-ok';
    case 'danger':
      return 'border-ef-danger/35 bg-ef-danger/10 text-ef-danger';
    default:
      return 'border-white/12 bg-white/[0.055] text-ef-ink/85';
  }
}

function CommsHandsetIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`inline-block shrink-0 ${className}`.trim()}
    >
      {/* Antenna */}
      <rect x="3.5" y="1.5" width="1.4" height="4" fill="currentColor" />
      {/* Radio handset body */}
      <path
        d="M2.5 5.2H8.4L9.2 6V13.3L8.2 14.3H3.5L2.5 13.3V5.2Z"
        fill="currentColor"
      />
      {/* Speaker slits */}
      <rect x="4" y="7" width="3.5" height="1" fill="#0D0F13" />
      <rect x="4" y="8.8" width="3.5" height="1" fill="#0D0F13" />
      {/* Signal arc */}
      <path
        d="M11 6.3C12.1 7.2 12.1 10 11 10.9"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="square"
      />
      <path
        d="M13 4.8C14.7 6.3 14.7 10.9 13 12.4"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="square"
        opacity="0.6"
      />
    </svg>
  );
}

const WAVE_BARS: ReadonlyArray<{ h: number; delay: number; dur: number; accent?: boolean }> = [
  { h: 2, delay: 0.0, dur: 1.1 },
  { h: 3, delay: 0.14, dur: 0.95 },
  { h: 5, delay: 0.28, dur: 1.25 },
  { h: 4, delay: 0.08, dur: 0.85 },
  { h: 9, delay: 0.22, dur: 1.05 },
  { h: 14, delay: 0.36, dur: 0.9, accent: true },
  { h: 7, delay: 0.12, dur: 1.15 },
  { h: 18, delay: 0.42, dur: 0.82, accent: true },
  { h: 24, delay: 0.05, dur: 0.95, accent: true },
  { h: 12, delay: 0.3, dur: 1.08 },
  { h: 8, delay: 0.18, dur: 0.92 },
  { h: 21, delay: 0.48, dur: 0.88, accent: true },
  { h: 16, delay: 0.26, dur: 1.02, accent: true },
  { h: 10, delay: 0.1, dur: 1.18 },
  { h: 6, delay: 0.34, dur: 0.96 },
  { h: 13, delay: 0.2, dur: 0.86 },
  { h: 7, delay: 0.4, dur: 1.12 },
  { h: 4, delay: 0.15, dur: 1.0 },
  { h: 2, delay: 0.32, dur: 1.2 },
];

function CommsWaveform({
  accentColor,
  paused,
  settled,
}: {
  accentColor: string;
  paused: boolean;
  settled: boolean;
}) {
  return (
    <svg
      width="78"
      height="26"
      viewBox="0 0 78 26"
      fill="none"
      aria-hidden="true"
      className="shrink-0 overflow-visible"
    >
      {/* Center carrier axis */}
      <line
        x1="0"
        y1="13"
        x2="78"
        y2="13"
        stroke="rgba(242, 244, 247, 0.25)"
        strokeWidth="0.75"
      />
      {WAVE_BARS.map((bar, idx) => {
        const x = 1 + idx * 4;
        const y = 13 - bar.h / 2;
        return (
          <rect
            key={idx}
            x={x}
            y={y}
            width="2"
            height={bar.h}
            fill={bar.accent ? accentColor : 'rgba(236, 238, 240, 0.72)'}
            opacity={settled ? 0.35 : bar.accent ? 0.92 : 0.65}
            className={settled ? 'fiona-wave-settled' : 'fiona-wave-bar'}
            style={{
              animationDelay: `${bar.delay}s`,
              animationDuration: `${bar.dur}s`,
              animationPlayState: paused ? 'paused' : 'running',
            }}
          />
        );
      })}
    </svg>
  );
}

function BottomSignalChips() {
  return (
    <svg
      width="62"
      height="9"
      viewBox="0 0 62 9"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-white/55"
    >
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const x = i * 8.5;
        return (
          <path
            key={i}
            d={`M${x + 2} 1H${x + 6.2}V8H${x}V3L${x + 2} 1Z`}
            stroke="currentColor"
            strokeWidth="0.9"
            fill={i < 4 ? 'rgba(242,244,247,0.14)' : 'none'}
          />
        );
      })}
      {/* Right-aligned micro ramp triangle */}
      <polygon points="55,8 61,8 61,2.2" fill="currentColor" opacity="0.8" />
    </svg>
  );
}

export function FionaCommsToast({
  transmission,
  onDismiss,
  onUndo,
}: FionaCommsToastProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [progress, setProgress] = useState(1);
  const [waveSettled, setWaveSettled] = useState(false);

  const remainingMsRef = useRef(AUTO_DISMISS_MS);
  const lastTickRef = useRef<number | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const fionaUrl = getFionaIconUrl();
  const isComputing = transmission?.phase === 'computing';

  // Reset timer, audio cue, and 1.4s waveform dampen whenever a new transmission arrives
  useEffect(() => {
    if (!transmission) return;
    remainingMsRef.current = AUTO_DISMISS_MS;
    lastTickRef.current = null;
    setProgress(1);
    setIsPaused(false);
    setWaveSettled(false);

    if (transmission.phase === 'computing') {
      playSfx('hail');
      return;
    }

    if (transmission.mood === 'undo') playSfx('undo');
    else if (transmission.mood === 'paired') playSfx('hail');
    else playSfx('lock');

    const settleTimer = window.setTimeout(() => {
      setWaveSettled(true);
    }, 1400);
    return () => window.clearTimeout(settleTimer);
  }, [transmission?.id, transmission?.phase, transmission?.mood]);

  // Smooth auto-dismiss countdown (paused while hovering, focused, or computing Phase 1)
  useEffect(() => {
    if (!transmission || isPaused || isComputing) {
      lastTickRef.current = null;
      return;
    }

    let rafId = 0;
    const step = (now: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = now;
      }
      const delta = Math.max(0, now - lastTickRef.current);
      lastTickRef.current = now;

      remainingMsRef.current = Math.max(0, remainingMsRef.current - delta);
      setProgress(remainingMsRef.current / AUTO_DISMISS_MS);

      if (remainingMsRef.current <= 0) {
        onDismissRef.current();
        return;
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [transmission?.id, isPaused, isComputing]);

  if (!transmission) return null;

  const moodStyle = getMoodStyle(transmission.mood);
  const channelLabel = `#${transmission.channelNumber}`;
  const hasUndo = Boolean(transmission.undoId && onUndo);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-3 z-50 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[436px]"
    >
      {/* Scoped keyframes for comms slide-in and audio waveform */}
      <style>{`
        @keyframes fiona-comms-enter {
          0% {
            opacity: 0;
            transform: translateY(14px) scale(0.985);
          }
          100% {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        @keyframes fiona-wave-pulse {
          0%, 100% {
            transform: scaleY(0.32);
          }
          45% {
            transform: scaleY(1);
          }
          75% {
            transform: scaleY(0.55);
          }
        }
        .fiona-comms-animate {
          animation: fiona-comms-enter 220ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .fiona-wave-bar {
          transform-box: fill-box;
          transform-origin: center;
          animation-name: fiona-wave-pulse;
          animation-timing-function: ease-in-out;
          animation-iteration-count: infinite;
          transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms ease;
        }
        .fiona-wave-settled {
          transform-box: fill-box;
          transform-origin: center;
          transform: scaleY(0.14);
          transition: transform 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease;
        }
        @media (prefers-reduced-motion: reduce) {
          .fiona-comms-animate,
          .fiona-wave-bar {
            animation: none !important;
          }
        }
      `}</style>

      <div
        key={transmission.id}
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        onFocusCapture={() => setIsPaused(true)}
        onBlurCapture={() => setIsPaused(false)}
        className="fiona-comms-animate pointer-events-auto relative border border-white/15 bg-[#0A0C10]/94 shadow-[0_22px_60px_rgba(0,0,0,0.86)] backdrop-blur-xl"
      >
        {/* Subtle horizontal holographic scanline sheen across full call HUD */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div
            className="absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage:
                'repeating-linear-gradient(to bottom, rgba(255,255,255,0.35) 0px, rgba(255,255,255,0.35) 1px, transparent 1px, transparent 3px)',
            }}
          />
          {/* Ghosted Oversized ENDFIELD INDUSTRIES Watermark (bottom-right of call bar) */}
          <div className="absolute right-2 bottom-5 text-right font-display text-[25px] font-bold uppercase leading-[0.86] tracking-[0.14em] text-white/[0.045]">
            <div>ENDFIELD</div>
            <div>INDUSTRIES</div>
          </div>
        </div>

        {/* TOP TACTICAL HEADER STRIP (framed ABOVE Fiona's head, matching real game HUD) */}
        <div className="relative z-10 flex items-center justify-between px-2.5 pt-2 pb-1.5">
          <div className="flex items-center gap-1.5 text-white/65">
            <EndfieldLogoMark size={11} className="text-white/80" />
            <span className="font-display text-[8.5px] font-bold uppercase tracking-[0.22em]">
              ENDFIELD INDUSTRIES
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="hidden select-none font-mono text-[9px] leading-none text-white/35 sm:inline"
            >
              +
            </span>
            <div aria-hidden="true" className="hidden items-center gap-0.5 sm:flex">
              <span className="h-1.5 w-2.5 border border-white/35" />
              <span className="h-1.5 w-1.5 bg-white/50" />
              <span className="h-1.5 w-2 bg-white/25" />
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss Fiona comms notification"
              title="Dismiss"
              className="flex h-5 w-5 items-center justify-center border border-white/15 bg-white/[0.04] text-ef-muted transition hover:border-white/45 hover:text-ef-ink"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Crisp 1px Top Tactical Rule with mechanical scaleX sweep */}
        <div className="ef-rule-expand relative z-10 h-px w-full bg-gradient-to-r from-ef-yellow/80 via-white/30 to-white/60">
          <span className="absolute -top-[1px] left-0 h-[3px] w-4 bg-ef-yellow" />
          <span className="absolute -top-[1px] right-0 h-[3px] w-2 bg-ef-paper" />
        </div>

        {/* UPPER HOLOGRAPHIC STAGE: Left Status | Center Real Fiona Bust | Right Waveform & Hazard Block */}
        <div className="relative z-10 flex items-end justify-between gap-2 px-3 pt-2 pb-1.5">
          {/* Left: Two-Phase Call status + Walkie-talkie + Strobing Channel #3 ●●● */}
          <div className="flex min-w-0 flex-col gap-1.5 pb-1">
            {isComputing ? (
              <div className="inline-flex items-center gap-1.5 border border-ef-yellow/60 bg-ef-yellow/15 px-2 py-0.5">
                <span className="whitespace-nowrap font-mono text-[10px] font-bold uppercase tracking-wider text-ef-yellow">
                  SYNCING TELEMETRY
                </span>
                <CommsHandsetIcon className="text-ef-yellow" />
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 bg-ef-paper px-2 py-0.5 text-ef-void">
                <span className="whitespace-nowrap font-mono text-[10px] font-bold uppercase tracking-wider">
                  {moodStyle.statusLabel}
                </span>
                <CommsHandsetIcon className="text-ef-void" />
              </div>
            )}

            <div className="flex items-center gap-1.5 pl-0.5">
              <span className="font-mono text-[11px] font-bold tracking-wider text-ef-ink/90">
                CH {channelLabel}
              </span>
              <span className="flex items-center gap-0.5" aria-hidden="true">
                <span
                  className={`h-2 w-2 rounded-full ${moodStyle.dotClass} ${isComputing ? 'ef-dot-strobe' : ''}`}
                  style={{ animationDelay: '0ms' }}
                />
                <span
                  className={`h-2 w-2 rounded-full ${moodStyle.dotClass} opacity-85 ${isComputing ? 'ef-dot-strobe' : ''}`}
                  style={{ animationDelay: '180ms' }}
                />
                <span
                  className={`h-2 w-2 rounded-full ${moodStyle.dotClass} opacity-65 ${isComputing ? 'ef-dot-strobe' : ''}`}
                  style={{ animationDelay: '360ms' }}
                />
              </span>
            </div>
          </div>

          {/* Center: Real Holographic Fiona Bust with soft 2D radial edge feathering */}
          <div className="relative flex shrink-0 items-end justify-center">
            {fionaUrl && !imgFailed ? (
              <img
                src={fionaUrl}
                alt="Fiona, Comms Officer"
                onError={() => setImgFailed(true)}
                className="pointer-events-none h-[84px] w-[84px] select-none object-contain object-top"
                style={{
                  maskImage:
                    'radial-gradient(ellipse 74% 88% at 50% 40%, black 58%, transparent 100%)',
                  WebkitMaskImage:
                    'radial-gradient(ellipse 74% 88% at 50% 40%, black 58%, transparent 100%)',
                  filter: `drop-shadow(0 0 12px ${moodStyle.glowColor})`,
                }}
              />
            ) : (
              <div className="ef-chamfer-sm flex h-[74px] w-[74px] items-center justify-center border border-ef-yellow/40 bg-ef-panel/90 text-ef-yellow shadow-[0_0_16px_rgba(255,230,0,0.16)]">
                <Radio className="h-7 w-7" />
              </div>
            )}
          </div>

          {/* Right: Symmetrical Audio Waveform (dampens after 1.4s) + Monochrome Diagonal Hazard Square */}
          <div className="flex shrink-0 flex-col items-end gap-1.5 pb-1">
            <CommsWaveform
              accentColor={moodStyle.waveAccent}
              paused={isPaused}
              settled={!isComputing && waveSettled}
            />
            <div className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="select-none font-mono text-[8px] leading-none text-white/35"
              >
                +
              </span>
              <div
                aria-hidden="true"
                className={`h-[15px] w-[28px] border border-white/25 ${
                  isComputing ? 'ef-hazard-animated' : ''
                }`}
                style={
                  isComputing
                    ? undefined
                    : {
                        backgroundImage:
                          'repeating-linear-gradient(-45deg, rgba(242,244,247,0.78) 0px, rgba(242,244,247,0.78) 2.5px, transparent 2.5px, transparent 5.5px)',
                      }
                }
              />
            </div>
          </div>
        </div>

        {/* LOWER TRANSLUCENT INNER CALL BAR: Dialogue, Diff Chips & [ UNDO ] */}
        <div className="relative z-10 mx-2.5 border-t border-white/12 bg-white/[0.045] px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className={`font-mono text-[10px] font-bold uppercase tracking-[0.16em] ${moodStyle.accentText}`}>
              FIONA · COMMS OFFICER
            </span>
            {transmission.headline && (
              <span className="truncate font-mono text-[9.5px] uppercase tracking-wider text-ef-muted">
                {transmission.headline}
              </span>
            )}
          </div>

          <p className="mt-1 text-[13px] font-medium leading-snug text-ef-ink">
            {transmission.message}
          </p>

          {/* Optional Compact Diff Chips */}
          {transmission.diffs && transmission.diffs.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {transmission.diffs.map((chip, idx) => (
                <span
                  key={`${chip.label}-${idx}`}
                  className={`inline-flex items-center border px-1.5 py-0.5 font-mono text-[10px] font-medium leading-tight tracking-wide ${getDiffChipClasses(chip.tone)}`}
                >
                  {chip.label}
                </span>
              ))}
            </div>
          )}

          {/* Action Footer when Undo is available */}
          {hasUndo && transmission.undoId && onUndo && (
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
              <span className="font-mono text-[9.5px] uppercase tracking-wider text-ef-muted">
                {isPaused ? 'TIMER PAUSED' : 'SNAPSHOT READY'}
              </span>
              <button
                type="button"
                onClick={() => onUndo(transmission.undoId!)}
                className="ef-chamfer-sm inline-flex items-center gap-1.5 bg-ef-yellow px-2.5 py-1 font-mono text-[10.5px] font-bold uppercase tracking-wider text-ef-void transition hover:bg-ef-yellow-hot"
              >
                <Undo2 className="h-3 w-3" />
                <span>[ UNDO ]</span>
              </button>
            </div>
          )}
        </div>

        {/* 2px Auto-Dismiss Progress Hairline */}
        <div className="relative z-10 mx-2.5 h-[2px] bg-white/10">
          <div
            className={`h-full transition-none ${hasUndo ? 'bg-ef-yellow' : moodStyle.barClass}`}
            style={{ width: `${Math.max(0, Math.min(100, progress * 100))}%` }}
          />
        </div>

        {/* BOTTOM TACTICAL STRIP + 6 MICRO-SIGNAL BARS (inside unified dark backdrop) */}
        <div className="relative z-10 flex items-center justify-between px-2.5 pt-1.5 pb-1.5">
          <div aria-hidden="true" className="h-[5px] w-6 border border-white/25" />
          <BottomSignalChips />
        </div>
        <div className="h-px w-full bg-gradient-to-r from-white/45 via-white/20 to-white/45" />
      </div>
    </div>
  );
}

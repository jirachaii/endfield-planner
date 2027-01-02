/**
 * Optional, muted-by-default Wwise-inspired micro-SFX synthesizer (pure Web Audio API, zero asset files).
 * Emulates Arknights: Endfield's dry, sub-90ms physical solenoid clicks and PRTS carrier locks.
 */

export type EndfieldSfxKind = 'tick' | 'hail' | 'lock' | 'undo';

const STORAGE_KEY = 'ef-audio-sfx-enabled';

let sharedCtx: AudioContext | null = null;
const listeners = new Set<(enabled: boolean) => void>();

export function isSfxEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSfxEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  for (const fn of listeners) fn(enabled);
  if (enabled) {
    playSfx('tick');
  }
}

export function subscribeSfxEnabled(fn: (enabled: boolean) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function playSfx(kind: EndfieldSfxKind): void {
  if (!isSfxEnabled()) return;
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const tone = (
      freq: number,
      dur: number,
      delay = 0,
      peak = 0.045,
      type: OscillatorType = 'triangle',
      endFreq?: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + delay + dur);
      }
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(Math.min(0.06, peak), now + delay + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.008);
    };

    if (kind === 'tick') {
      // Dry mechanical detent click (18ms)
      tone(1320, 0.018, 0, 0.038, 'triangle', 760);
    } else if (kind === 'hail') {
      // PRTS orbital carrier chime (2-pulse dry triad)
      tone(880, 0.034, 0, 0.04, 'sine');
      tone(1318, 0.046, 0.048, 0.045, 'triangle');
    } else if (kind === 'lock') {
      // Solenoid target-lock latch
      tone(660, 0.028, 0, 0.04, 'triangle', 520);
      tone(1174, 0.048, 0.034, 0.05, 'triangle');
    } else if (kind === 'undo') {
      // Descending mechanical latch release
      tone(780, 0.034, 0, 0.036, 'sine', 420);
    }
  } catch {
    // Never break UI if Web Audio is blocked by browser autoplay policy
  }
}

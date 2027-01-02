import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Flame,
  Layers,
  Pause,
  Play,
  ShieldAlert,
  Sparkles,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { simulateTeamTimelineAsync } from '../../engine/workerClient';
import type {
  OptimizerSettings,
  RotationPolicyMode,
  TeamResult,
  TimelineBuffWindow,
  TimelineEventKind,
  TimelineEventLog,
  TimelineSimResult,
} from '../../types';
import { ELEMENT_STYLES, formatDps } from '../constants';

interface CombatTimelinePanelProps {
  team: TeamResult;
  settings: OptimizerSettings;
}

function formatPct(frac: number): string {
  const pct = frac * 100;
  if (Math.abs(pct) < 0.05) return '0.0%';
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

const KIND_META: Record<
  TimelineEventKind,
  { short: string; label: string; bg: string; text: string }
> = {
  basic_fs: {
    short: 'FS',
    label: 'Final Strike',
    bg: 'bg-ef-yellow/95',
    text: 'text-ef-void',
  },
  finisher: {
    short: 'FIN',
    label: 'Stagger Finisher',
    bg: 'bg-ef-yellow',
    text: 'text-ef-void',
  },
  battle: {
    short: 'BS',
    label: 'Battle Skill',
    bg: 'bg-ef-cyan',
    text: 'text-ef-void',
  },
  combo: {
    short: 'QTE',
    label: 'Combo QTE',
    bg: 'bg-rar-4',
    text: 'text-ef-void',
  },
  ultimate: {
    short: 'ULT',
    label: 'Ultimate',
    bg: 'bg-el-heat',
    text: 'text-ef-void',
  },
  reaction: {
    short: 'RXN',
    label: 'Reaction / Status',
    bg: 'bg-ef-ok',
    text: 'text-ef-void',
  },
  dot: {
    short: 'DOT',
    label: 'DoT Tick',
    bg: 'bg-el-heat/75',
    text: 'text-ef-ink',
  },
  proc: {
    short: 'PRC',
    label: 'Passive / Gear Proc',
    bg: 'bg-slate-300',
    text: 'text-ef-void',
  },
};

const BUFF_BAR_COLOR: Record<TimelineBuffWindow['color'], string> = {
  yellow: 'bg-ef-yellow/90 text-ef-void',
  cyan: 'bg-ef-cyan/90 text-ef-void',
  ok: 'bg-ef-ok/90 text-ef-void',
  heat: 'bg-el-heat/90 text-ef-void',
  electric: 'bg-el-electric/90 text-ef-void',
  cryo: 'bg-el-cryo/90 text-ef-void',
  nature: 'bg-el-nature/90 text-ef-void',
  phys: 'bg-ef-ink/85 text-ef-void',
};

type BreakdownTab = 'focused_beat' | 'all_beats' | 'raw_log';
type LogFilter = 'skills' | 'all' | 'reactions';

interface EventCluster {
  id: string;
  t: number;
  events: TimelineEventLog[];
}

interface CombatBeat {
  id: string;
  index: number;
  startSec: number;
  endSec: number;
  tag: string;
  title: string;
  totalDamage: number;
  spBefore: number;
  spAfter: number;
  staggerPctAfter: number;
  enemyStateSnap: string;
  activeBuffTags: string[];
  events: TimelineEventLog[];
}

function clusterLaneEvents(events: TimelineEventLog[], thresholdSec: number): EventCluster[] {
  const clusters: EventCluster[] = [];
  for (const ev of events) {
    const last = clusters[clusters.length - 1];
    if (last && ev.t - last.t <= thresholdSec) {
      last.events.push(ev);
    } else {
      clusters.push({ id: `c_${ev.id}`, t: ev.t, events: [ev] });
    }
  }
  return clusters;
}

function buildCombatBeats(events: TimelineEventLog[]): CombatBeat[] {
  const nonDot = events.filter((e) => e.kind !== 'dot');
  if (nonDot.length === 0) return [];

  const groups: TimelineEventLog[][] = [];
  for (const ev of nonDot) {
    const cur = groups[groups.length - 1];
    if (cur && ev.t - cur[cur.length - 1].t <= 0.65) {
      cur.push(ev);
    } else {
      groups.push([ev]);
    }
  }

  return groups.map((evs, idx) => {
    const first = evs[0];
    const last = evs[evs.length - 1];
    const totalDamage = evs.reduce((s, e) => s + e.damage, 0);
    const hasFinisher = evs.some((e) => e.kind === 'finisher');
    const ults = evs.filter((e) => e.kind === 'ultimate');
    const qtes = evs.filter((e) => e.kind === 'combo');
    const bss = evs.filter((e) => e.kind === 'battle');

    let tag = 'BASIC LOOP';
    if (idx === 0 && first.t < 0.5) tag = 'OPENER';
    else if (hasFinisher) tag = 'STAGGER BREAK';
    else if (ults.length >= 2) tag = 'MULTI-ULT BURST';
    else if (ults.length === 1 && qtes.length >= 1) tag = 'ULT + QTE BURST';
    else if (ults.length === 1) tag = 'ULTIMATE';
    else if (qtes.length >= 2) tag = `${qtes.length}× QTE CASCADE`;
    else if (qtes.length === 1) tag = 'QTE TRIGGER';
    else if (bss.length >= 1) tag = 'SKILL CAST';

    const primaryLabelParts: string[] = [];
    if (hasFinisher) primaryLabelParts.push('Stagger Finisher (+SP)');
    if (ults.length > 0) {
      primaryLabelParts.push(
        ults.length === 1 ? `${ults[0].actorName} Ult` : `${ults.map((u) => u.actorName).join(' + ')} Ults`
      );
    }
    if (qtes.length >= 2) {
      primaryLabelParts.push(`${qtes.length}-Step QTE Chain`);
    } else if (qtes.length === 1) {
      primaryLabelParts.push(`${qtes[0].actorName} QTE`);
    }
    if (primaryLabelParts.length === 0) {
      if (bss.length > 0) primaryLabelParts.push(`${bss[0].actorName} Battle Skill`);
      else primaryLabelParts.push(`${first.actorName} ${first.label}`);
    }

    const spBefore = Math.max(0, Math.min(300, Math.round((first.spAfter - first.spDelta) * 10) / 10));
    const uniqueBuffs: string[] = [];
    const seen = new Set<string>();
    for (const e of evs) {
      for (const b of e.activeBuffTags) {
        if (!seen.has(b)) {
          seen.add(b);
          uniqueBuffs.push(b);
        }
      }
    }

    return {
      id: `beat_${idx}_${first.id}`,
      index: idx,
      startSec: first.t,
      endSec: last.t,
      tag,
      title: primaryLabelParts.join(' + '),
      totalDamage,
      spBefore,
      spAfter: last.spAfter,
      staggerPctAfter: last.staggerPctAfter,
      enemyStateSnap: last.enemyStateSnap,
      activeBuffTags: uniqueBuffs.slice(0, 6),
      events: evs,
    };
  });
}

export function CombatTimelinePanel({ team, settings }: CombatTimelinePanelProps) {
  const [mode, setMode] = useState<RotationPolicyMode>('smart');
  const [durationSec, setDurationSec] = useState<30 | 60>(30);
  const [initialSp, setInitialSp] = useState<200 | 0>(200);
  const [zoomed, setZoomed] = useState<boolean>(false);
  const [sim, setSim] = useState<TimelineSimResult | null>(null);
  const [altSimDps, setAltSimDps] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);
  const [scrubSec, setScrubSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('focused_beat');
  const [logFilter, setLogFilter] = useState<LogFilter>('skills');
  const [actorFilter, setActorFilter] = useState<string>('all');
  const playIntervalRef = useRef<number | null>(null);

  const settingsKey = useMemo(
    () =>
      [
        team.id,
        team.totalDps.toFixed(1),
        settings.potentialMode,
        settings.levelPreset ?? 'lv90',
        settings.targetMode ?? 'boss',
        settings.enemyDef,
        settings.enemyRes,
        settings.gearArtifice,
        settings.useAccountInvestment ? '1' : '0',
      ].join('|'),
    [team.id, team.totalDps, settings]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setIsPlaying(false);
    simulateTeamTimelineAsync(team, settings, { mode, durationSec, initialSp })
      .then((res) => {
        if (cancelled || !res) return;
        setSim(res);
        setLoading(false);
        // Default focus onto the first multi-action QTE beat (or first event)
        const beats = buildCombatBeats(res.events);
        const firstRichBeat = beats.find((b) => b.events.length >= 2) ?? beats[0] ?? null;
        if (firstRichBeat) {
          setSelectedEventId(firstRichBeat.events[0].id);
          setScrubSec(firstRichBeat.startSec);
        } else {
          setSelectedEventId(null);
          setScrubSec(0);
        }

        const altMode: RotationPolicyMode = mode === 'smart' ? 'basic_first' : 'smart';
        return simulateTeamTimelineAsync(team, settings, { mode: altMode, durationSec, initialSp }).then(
          (altRes) => {
            if (!cancelled && altRes) setAltSimDps(altRes.totalDps);
          }
        );
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [settingsKey, team, settings, mode, durationSec, initialSp]);

  // Playback scrubber timer
  useEffect(() => {
    if (!isPlaying) {
      if (playIntervalRef.current !== null) {
        window.clearInterval(playIntervalRef.current);
        playIntervalRef.current = null;
      }
      return;
    }
    playIntervalRef.current = window.setInterval(() => {
      setScrubSec((prev) => {
        const next = Math.round((prev + 0.2) * 100) / 100;
        if (next >= durationSec) {
          setIsPlaying(false);
          return durationSec;
        }
        return next;
      });
    }, 80);
    return () => {
      if (playIntervalRef.current !== null) {
        window.clearInterval(playIntervalRef.current);
        playIntervalRef.current = null;
      }
    };
  }, [isPlaying, durationSec]);

  const orderedMembers = useMemo(
    () =>
      [...team.members].sort((a, b) =>
        a.isControlled ? -1 : b.isControlled ? 1 : b.dps.total - a.dps.total
      ),
    [team.members]
  );

  const beats = useMemo(() => (sim ? buildCombatBeats(sim.events) : []), [sim]);

  // Sync active beat with scrubSec or selectedEventId
  const activeBeat: CombatBeat | null = useMemo(() => {
    if (beats.length === 0) return null;
    if (!isPlaying && selectedEventId !== null) {
      const byEv = beats.find((b) => b.events.some((e) => e.id === selectedEventId));
      if (byEv) return byEv;
    }
    let best = beats[0];
    let bestDist = Infinity;
    for (const b of beats) {
      const d = Math.abs(b.startSec - scrubSec);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }, [beats, selectedEventId, scrubSec, isPlaying]);

  const selectedEvent: TimelineEventLog | null = useMemo(() => {
    if (!sim) return null;
    if (selectedEventId !== null) {
      const hit = sim.events.find((e) => e.id === selectedEventId);
      if (hit) return hit;
    }
    return activeBeat?.events[0] ?? sim.events[0] ?? null;
  }, [sim, selectedEventId, activeBeat]);

  const handleSelectEvent = (ev: TimelineEventLog) => {
    setIsPlaying(false);
    setSelectedEventId(ev.id);
    setScrubSec(ev.t);
  };

  const handleSelectBeat = (beat: CombatBeat) => {
    setIsPlaying(false);
    setScrubSec(beat.startSec);
    if (beat.events[0]) setSelectedEventId(beat.events[0].id);
  };

  const handleScrub = (val: number) => {
    setIsPlaying(false);
    setScrubSec(val);
    if (beats.length === 0) return;
    let best = beats[0];
    let bestDist = Infinity;
    for (const b of beats) {
      const d = Math.abs(b.startSec - val);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    if (best.events[0]) setSelectedEventId(best.events[0].id);
  };

  const filteredEvents = useMemo(() => {
    if (!sim) return [];
    return sim.events.filter((e) => {
      if (actorFilter !== 'all' && e.actorId !== actorFilter) return false;
      if (logFilter === 'skills') {
        return (
          e.kind === 'battle' ||
          e.kind === 'combo' ||
          e.kind === 'ultimate' ||
          e.kind === 'finisher' ||
          e.kind === 'basic_fs'
        );
      }
      if (logFilter === 'reactions') {
        return e.kind === 'reaction' || e.kind === 'proc' || e.kind === 'dot';
      }
      return true;
    });
  }, [sim, logFilter, actorFilter]);

  const buffTracks = useMemo(() => {
    if (!sim) return [];
    const byLabel = new Map<string, TimelineBuffWindow[]>();
    for (const w of sim.buffWindows) {
      if (
        w.scope === 'self' &&
        !w.label.includes('Pulser') &&
        !w.label.includes('Hot Work') &&
        !w.label.includes('Oblivion')
      ) {
        continue;
      }
      const list = byLabel.get(w.label) ?? [];
      list.push(w);
      byLabel.set(w.label, list);
    }
    return [...byLabel.entries()]
      .sort((a, b) => {
        const aEnemy = a[1][0].scope === 'enemy' ? 0 : a[1][0].scope === 'team' ? 1 : 2;
        const bEnemy = b[1][0].scope === 'enemy' ? 0 : b[1][0].scope === 'team' ? 1 : 2;
        if (aEnemy !== bEnemy) return aEnemy - bEnemy;
        const aDur = a[1].reduce((s, x) => s + (x.endSec - x.startSec), 0);
        const bDur = b[1].reduce((s, x) => s + (x.endSec - x.startSec), 0);
        return bDur - aDur;
      })
      .slice(0, 7);
  }, [sim]);

  const spChart = useMemo(() => {
    if (!sim || sim.samples.length === 0) return { spPath: '', spArea: '', maxRoll: 1, dpsPath: '' };
    const maxRoll = Math.max(1, ...sim.samples.map((p) => p.rollingDps));
    const ptsSp: string[] = [];
    const ptsDps: string[] = [];
    for (const pt of sim.samples) {
      const x = (pt.t / sim.durationSec) * 1000;
      const ySp = 74 - (Math.min(300, pt.sp) / 300) * 66;
      const yDps = 74 - (pt.rollingDps / maxRoll) * 64;
      ptsSp.push(`${x.toFixed(1)},${ySp.toFixed(1)}`);
      ptsDps.push(`${x.toFixed(1)},${yDps.toFixed(1)}`);
    }
    const spPath = `M ${ptsSp.join(' L ')}`;
    const spArea = `${spPath} L 1000,74 L 0,74 Z`;
    const dpsPath = `M ${ptsDps.join(' L ')}`;
    return { spPath, spArea, maxRoll, dpsPath };
  }, [sim]);

  const ticks = useMemo(() => {
    const step = durationSec === 60 ? (zoomed ? 5 : 10) : zoomed ? 2.5 : 5;
    const arr: number[] = [];
    for (let s = 0; s <= durationSec + 1e-6; s += step) arr.push(Math.round(s * 10) / 10);
    return arr;
  }, [durationSec, zoomed]);

  const openerDeltaPct =
    sim && altSimDps && altSimDps > 0 ? (sim.totalDps - altSimDps) / altSimDps : null;

  const clusterThreshold = zoomed ? 0.5 : durationSec === 60 ? 1.7 : 1.15;

  const renderBeatCard = (beat: CombatBeat, showNav: boolean) => {
    const prevBeat = beat.index > 0 ? beats[beat.index - 1] : null;
    const nextBeat = beat.index < beats.length - 1 ? beats[beat.index + 1] : null;

    return (
      <div
        key={beat.id}
        data-testid="combat-beat-card"
        className="border border-ef-border bg-ef-panel overflow-hidden"
      >
        {/* Beat Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ef-border/80 bg-ef-elevated/80 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="bg-ef-yellow px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-ef-void">
              {beat.startSec.toFixed(2)}s
            </span>
            <span className="border border-ef-border-hi bg-ef-void px-2 py-0.5 font-mono text-[10.5px] font-bold uppercase text-ef-cyan">
              {beat.tag}
            </span>
            <span className="font-display text-sm font-bold text-ef-ink">
              {beat.title}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
            <span className="font-bold text-ef-yellow">{formatDps(beat.totalDamage)} DMG</span>
            <span className="text-slate-200">
              SP <span className="text-slate-300">{beat.spBefore}</span> →{' '}
              <strong className="text-ef-cyan">{beat.spAfter}</strong>
            </span>
            <span className="text-slate-200">
              Stagger <strong className="text-ef-ink">{beat.staggerPctAfter}%</strong>
            </span>
            {showNav && (
              <div className="inline-flex items-center gap-1 border-l border-ef-border pl-2.5">
                <button
                  type="button"
                  disabled={!prevBeat}
                  onClick={() => prevBeat && handleSelectBeat(prevBeat)}
                  aria-label="Previous combat beat"
                  className="border border-ef-border bg-ef-void p-1 text-slate-200 transition hover:border-ef-yellow hover:text-ef-yellow disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-1 text-[10.5px] font-bold text-slate-300">
                  {beat.index + 1}/{beats.length}
                </span>
                <button
                  type="button"
                  disabled={!nextBeat}
                  onClick={() => nextBeat && handleSelectBeat(nextBeat)}
                  aria-label="Next combat beat"
                  className="border border-ef-border bg-ef-void p-1 text-slate-200 transition hover:border-ef-yellow hover:text-ef-yellow disabled:opacity-35"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Numbered 2-Column Causal Step Grid (Concept A!) */}
        <div className="p-3.5 space-y-3">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {beat.events.map((ev, sIdx) => {
              const meta = KIND_META[ev.kind];
              const isSelected = selectedEvent?.id === ev.id;
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => handleSelectEvent(ev)}
                  className={`flex items-start gap-2.5 border p-2.5 text-left transition ${
                    isSelected
                      ? 'border-ef-yellow bg-ef-yellow/10'
                      : 'border-ef-border/70 bg-ef-void/85 hover:border-ef-yellow/60'
                  }`}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center border border-ef-border-hi bg-ef-elevated font-mono text-[11px] font-bold text-ef-ink">
                    {sIdx + 1}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-1.5 py-0.5 font-mono text-[10px] font-bold ${meta.bg} ${meta.text}`}>
                          {meta.short}
                        </span>
                        <span className="font-display text-xs font-bold text-ef-ink">
                          {ev.actorName}
                        </span>
                        <span className="truncate font-mono text-[11px] text-slate-300">
                          {ev.label}
                        </span>
                      </div>
                      <span className="font-mono text-xs font-bold tabular-nums text-ef-yellow">
                        {formatDps(ev.damage)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[11px]">
                      <span className="text-ef-cyan">
                        {ev.detail ? `↳ ${ev.detail}` : `↳ ${ev.t.toFixed(2)}s`}
                      </span>
                      <span className="tabular-nums text-slate-300">
                        SP {ev.spDelta >= 0 ? `+${ev.spDelta}` : ev.spDelta} → {ev.spAfter}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Enemy Status & Active Buffs Footer */}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-ef-border/50 pt-2.5 font-mono text-[11px]">
            <span className="font-bold text-slate-300">ENEMY:</span>
            <span className="border border-ef-border bg-ef-void px-2 py-0.5 font-semibold text-ef-ink">
              {beat.enemyStateSnap}
            </span>
            {beat.activeBuffTags.length > 0 && (
              <>
                <span className="ml-1 font-bold text-slate-300">BUFFS:</span>
                {beat.activeBuffTags.map((tag, idx) => (
                  <span
                    key={`${tag}-${idx}`}
                    className="bg-ef-ok/18 px-2 py-0.5 font-semibold text-ef-ok"
                  >
                    {tag}
                  </span>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="combat-timeline-panel"
      className="mt-2.5 space-y-4 bg-ef-well/80 p-3.5 sm:p-4"
    >
      {/* CONTROLS BAR */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-ef-border/80 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-ef-border bg-ef-void p-0.5 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => setMode('smart')}
              className={`px-2.5 py-1 font-bold uppercase transition ${
                mode === 'smart'
                  ? 'bg-ef-yellow text-ef-void'
                  : 'text-slate-200 hover:text-white'
              }`}
            >
              SMART OPENER
            </button>
            <button
              type="button"
              onClick={() => setMode('basic_first')}
              className={`px-2.5 py-1 font-bold uppercase transition ${
                mode === 'basic_first'
                  ? 'bg-ef-cyan text-ef-void'
                  : 'text-slate-200 hover:text-white'
              }`}
            >
              BASIC-FIRST
            </button>
          </div>

          <div className="inline-flex border border-ef-border bg-ef-void p-0.5 font-mono text-[11px]">
            {([30, 60] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDurationSec(d)}
                className={`px-2.5 py-1 font-bold uppercase transition ${
                  durationSec === d
                    ? 'bg-ef-elevated text-ef-ink'
                    : 'text-slate-300 hover:text-ef-ink'
                }`}
              >
                {d}S
              </button>
            ))}
          </div>

          <div className="inline-flex border border-ef-border bg-ef-void p-0.5 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => setInitialSp(200)}
              title="Endgame boss arena starting SP (200 / 300)"
              className={`px-2.5 py-1 font-bold uppercase transition ${
                initialSp === 200
                  ? 'bg-ef-elevated text-ef-yellow'
                  : 'text-slate-300 hover:text-ef-ink'
              }`}
            >
              200 SP
            </button>
            <button
              type="button"
              onClick={() => setInitialSp(0)}
              title="Cold start with 0 SP"
              className={`px-2.5 py-1 font-bold uppercase transition ${
                initialSp === 0
                  ? 'bg-ef-elevated text-ef-ink'
                  : 'text-slate-300 hover:text-ef-ink'
              }`}
            >
              0 SP
            </button>
          </div>

          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono text-[11px] font-bold uppercase transition ${
              zoomed
                ? 'border-ef-yellow bg-ef-yellow/15 text-ef-yellow'
                : 'border-ef-border bg-ef-void text-slate-200 hover:border-ef-yellow/70 hover:text-ef-ink'
            }`}
          >
            {zoomed ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
            {zoomed ? '2× WIDE' : '1× FIT'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-200">
          {openerDeltaPct !== null && (
            <span
              className={`px-2 py-0.5 font-bold ${
                openerDeltaPct >= 0
                  ? 'bg-ef-ok/20 text-ef-ok'
                  : 'bg-ef-warn/20 text-ef-warn'
              }`}
            >
              VS {mode === 'smart' ? 'BASIC-FIRST' : 'SMART'}: {formatPct(openerDeltaPct)}
            </span>
          )}
          {sim && (
            <span className="tabular-nums text-slate-300">
              {beats.length} beats · {sim.elapsedMs.toFixed(1)}ms
            </span>
          )}
        </div>
      </div>

      {loading && !sim ? (
        <div className="py-8 text-center font-mono text-xs text-slate-200">
          SIMULATING DISCRETE-EVENT COMBAT TIMELINE...
        </div>
      ) : sim ? (
        <>
          {/* 4-CARD KPI TELEMETRY STRIP */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <div className="border border-ef-border/80 bg-ef-panel p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-300">
                <Activity className="h-3.5 w-3.5 text-ef-yellow" />
                SIMULATED {sim.durationSec}S DPS
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-xl font-bold tabular-nums text-ef-ink">
                  {formatDps(sim.totalDps)}
                </span>
                <span
                  className={`font-mono text-[11px] font-bold tabular-nums ${
                    sim.deltaPct >= 0 ? 'text-ef-ok' : 'text-slate-300'
                  }`}
                >
                  {formatPct(sim.deltaPct)} vs steady
                </span>
              </div>
            </div>

            <div className="border border-ef-border/80 bg-ef-panel p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-300">
                <Flame className="h-3.5 w-3.5 text-el-heat" />
                PEAK 5S BURST
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-xl font-bold tabular-nums text-el-heat">
                  {formatDps(sim.peakBurstDps5s)}
                </span>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-300">
                  {sim.peakBurstWindowStart.toFixed(1)}–{(sim.peakBurstWindowStart + 5).toFixed(1)}s
                </span>
              </div>
            </div>

            <div className="border border-ef-border/80 bg-ef-panel p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-300">
                <Zap className="h-3.5 w-3.5 text-ef-cyan" />
                SP FLOW
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-2 font-mono">
                <span className="text-base font-bold tabular-nums text-ef-ink">
                  {sim.spSpent} spent
                </span>
                <span className="text-[11px] font-semibold tabular-nums text-slate-300">
                  / {sim.spGenerated} gen
                </span>
              </div>
              {sim.spOvercapped > 15 && (
                <div className="mt-0.5 font-mono text-[10.5px] font-semibold text-ef-warn">
                  {sim.spOvercapped} SP overcapped
                </div>
              )}
            </div>

            <div className="border border-ef-border/80 bg-ef-panel p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-300">
                <ShieldAlert className="h-3.5 w-3.5 text-ef-ok" />
                STAGGER & REACTIONS
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-2 font-mono">
                <span className="text-base font-bold tabular-nums text-ef-ink">
                  {sim.staggerCount}× break
                </span>
                <span className="text-[11px] font-bold tabular-nums text-ef-ok">
                  {Math.round(sim.staggerUptime * 100)}% uptime
                </span>
              </div>
              <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-300">
                {Object.entries(sim.reactionCounts)
                  .slice(0, 3)
                  .map(([k, v]) => `${k} ×${v}`)
                  .join(' · ') || 'Direct DMG'}
              </div>
            </div>
          </div>

          {/* PLAYHEAD SCRUBBER + LEGEND BAR (Concept C!) */}
          <div className="flex flex-wrap items-center gap-3 border border-ef-border/80 bg-ef-panel px-3 py-2.5">
            <button
              type="button"
              onClick={() => {
                if (!isPlaying && scrubSec >= durationSec - 0.1) setScrubSec(0);
                setIsPlaying((p) => !p);
              }}
              className="ef-chamfer-sm inline-flex items-center gap-1.5 bg-ef-yellow px-3 py-1 font-mono text-[11px] font-bold uppercase text-ef-void transition hover:brightness-110"
            >
              {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              {isPlaying ? 'PAUSE' : `PLAY ${durationSec}S`}
            </button>

            <div className="flex min-w-[180px] flex-1 items-center gap-2.5">
              <span className="w-12 shrink-0 font-mono text-xs font-bold tabular-nums text-ef-yellow">
                {scrubSec.toFixed(2)}s
              </span>
              <input
                type="range"
                aria-label="Scrub combat timeline"
                min={0}
                max={durationSec}
                step={0.05}
                value={scrubSec}
                onChange={(e) => handleScrub(parseFloat(e.target.value))}
                className="flex-1 accent-ef-yellow cursor-pointer"
              />
              <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-slate-300">
                {durationSec}.0s
              </span>
            </div>

            <div className="hidden flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10.5px] text-slate-200 xl:flex">
              {(['basic_fs', 'battle', 'combo', 'ultimate', 'reaction'] as TimelineEventKind[]).map(
                (k) => {
                  const m = KIND_META[k];
                  return (
                    <span key={k} className="inline-flex items-center gap-1">
                      <span className={`px-1 py-px text-[9px] font-bold ${m.bg} ${m.text}`}>
                        {m.short}
                      </span>
                      {m.label}
                    </span>
                  );
                }
              )}
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-3.5 w-4 border border-ef-yellow/60 bg-ef-yellow/25" />
                Stagger 1.3×
              </span>
            </div>
          </div>

          {/* CONCEPT C: HIGH-CONTRAST HORIZONTAL SWIMLANE + BUFF BARS + SP CURVE */}
          <div className="overflow-x-auto border border-ef-border/80 bg-ef-void p-3.5">
            <div className={`${zoomed ? 'min-w-[1320px]' : 'min-w-[680px]'} space-y-3`}>
              {/* Time Ruler */}
              <div className="flex items-center gap-3">
                <div className="w-32 shrink-0 font-mono text-[11px] font-bold uppercase tracking-wider text-slate-200 sm:w-40">
                  LANE / TIME
                </div>
                <div className="relative h-5 flex-1 border-b border-ef-border font-mono text-[11px] font-bold text-slate-200">
                  {sim.staggerWindows
                    .filter((w) => !w.isNode)
                    .map((w, wIdx) => (
                      <span
                        key={`ruler-stag-${wIdx}`}
                        style={{
                          left: `${(w.startSec / sim.durationSec) * 100}%`,
                          width: `${((w.endSec - w.startSec) / sim.durationSec) * 100}%`,
                        }}
                        className="pointer-events-none absolute inset-y-0 flex items-center justify-center border-x border-ef-yellow/50 bg-ef-yellow/20 font-mono text-[9px] font-bold tracking-wider text-ef-yellow"
                      >
                        STAGGER 1.3×
                      </span>
                    ))}
                  {ticks.map((s) => {
                    const pct = (s / sim.durationSec) * 100;
                    const alignCls =
                      pct < 2 ? 'translate-x-0' : pct > 98 ? '-translate-x-full' : '-translate-x-1/2';
                    return (
                      <span
                        key={s}
                        style={{ left: `${pct}%` }}
                        className={`absolute ${alignCls} tabular-nums`}
                      >
                        {s}s
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* 4 Operator Swimlanes (Side-by-side grouped clusters, ZERO overlap!) */}
              <div className="space-y-2">
                {orderedMembers.map((mem) => {
                  const el = ELEMENT_STYLES[mem.operator.element];
                  const mSummary = sim.members.find((x) => x.operatorId === mem.operator.id);
                  const laneEvents = sim.events.filter(
                    (e) => e.actorId === mem.operator.id && e.kind !== 'dot'
                  );
                  const primaryEvents = laneEvents.filter(
                    (e) => e.kind !== 'reaction' && e.kind !== 'proc'
                  );
                  const secondaryEvents = laneEvents.filter(
                    (e) => e.kind === 'reaction' || e.kind === 'proc'
                  );
                  const primaryClusters = clusterLaneEvents(primaryEvents, clusterThreshold);

                  return (
                    <div key={mem.operator.id} className="flex items-center gap-3">
                      <div className="w-32 shrink-0 pr-1 sm:w-40">
                        <div className="flex items-center gap-1.5">
                          <span className={`h-2.5 w-2.5 shrink-0 ${el.dot}`} />
                          <span
                            className={`truncate font-display text-xs font-bold ${
                              mem.isControlled ? 'text-ef-yellow' : 'text-ef-ink'
                            }`}
                          >
                            {mem.operator.name}
                          </span>
                        </div>
                        <div className="pl-4 font-mono text-[11px] font-medium tabular-nums text-slate-300">
                          {mSummary ? `${formatDps(mSummary.dps.total)} · ${mSummary.casts.combo} QTE` : '—'}
                        </div>
                      </div>

                      <div className="relative h-11 flex-1 border border-ef-border/70 bg-ef-panel/75">
                        {ticks.map((s) => (
                          <span
                            key={s}
                            aria-hidden="true"
                            style={{ left: `${(s / sim.durationSec) * 100}%` }}
                            className="pointer-events-none absolute inset-y-0 w-px bg-ef-border/35"
                          />
                        ))}

                        {sim.staggerWindows
                          .filter((w) => !w.isNode)
                          .map((w, wIdx) => (
                            <span
                              key={wIdx}
                              aria-hidden="true"
                              style={{
                                left: `${(w.startSec / sim.durationSec) * 100}%`,
                                width: `${((w.endSec - w.startSec) / sim.durationSec) * 100}%`,
                              }}
                              className="pointer-events-none absolute inset-y-0 bg-ef-yellow/14"
                            />
                          ))}

                        {/* Live Playhead Cursor */}
                        <span
                          aria-hidden="true"
                          style={{ left: `${(scrubSec / sim.durationSec) * 100}%` }}
                          className="pointer-events-none absolute inset-y-0 z-10 w-[2px] bg-ef-yellow/80"
                        />

                        {/* Secondary reaction / proc pips along bottom edge */}
                        {secondaryEvents.map((ev) => {
                          const meta = KIND_META[ev.kind];
                          const rawPct = (ev.t / sim.durationSec) * 100;
                          const alignCls =
                            rawPct < 3
                              ? 'translate-x-0'
                              : rawPct > 97
                                ? '-translate-x-full'
                                : '-translate-x-1/2';
                          const isSelected = selectedEvent?.id === ev.id;
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => handleSelectEvent(ev)}
                              title={`${ev.t.toFixed(2)}s · ${ev.label} · ${formatDps(ev.damage)} DMG`}
                              style={{ left: `${rawPct}%` }}
                              className={`absolute bottom-0.5 h-3 px-1 font-mono text-[8px] font-bold leading-none transition ${alignCls} ${meta.bg} ${meta.text} ${
                                isSelected
                                  ? 'z-30 scale-110 ring-2 ring-white'
                                  : 'z-10 opacity-90 hover:z-30 hover:opacity-100'
                              }`}
                            >
                              {meta.short}
                            </button>
                          );
                        })}

                        {/* Primary cast flex clusters — ZERO overlap even when FS+QTE+BS fire together! */}
                        {primaryClusters.map((cluster) => {
                          const rawPct = (cluster.t / sim.durationSec) * 100;
                          const alignCls =
                            rawPct < 4
                              ? 'translate-x-0'
                              : rawPct > 91
                                ? '-translate-x-full'
                                : '-translate-x-1/2';
                          const hasSelected = cluster.events.some(
                            (e) => e.id === selectedEvent?.id
                          );
                          return (
                            <div
                              key={cluster.id}
                              style={{ left: `${rawPct}%` }}
                              className={`absolute top-1 inline-flex items-center gap-0.5 ${alignCls} ${
                                hasSelected ? 'z-30' : 'z-20 hover:z-30'
                              } ${
                                cluster.events.length > 1
                                  ? 'rounded-[2px] bg-ef-void/95 p-0.5 ring-1 ring-ef-border-hi'
                                  : ''
                              }`}
                            >
                              {cluster.events.map((ev) => {
                                const meta = KIND_META[ev.kind];
                                const isSelected = selectedEvent?.id === ev.id;
                                return (
                                  <button
                                    key={ev.id}
                                    type="button"
                                    onClick={() => handleSelectEvent(ev)}
                                    title={`${ev.t.toFixed(2)}s · ${ev.label} · ${formatDps(ev.damage)} DMG`}
                                    className={`h-5 px-1.5 font-mono text-[10px] font-bold leading-none transition ${meta.bg} ${meta.text} ${
                                      isSelected
                                        ? 'ring-2 ring-white'
                                        : 'hover:brightness-110'
                                    }`}
                                  >
                                    {meta.short}
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Buff & Debuff Uptime Windows */}
              {buffTracks.length > 0 && (
                <div className="space-y-1.5 border-t border-ef-border/70 pt-2.5">
                  <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-slate-200">
                    <Layers className="h-3.5 w-3.5 text-ef-cyan" />
                    BUFF & DEBUFF UPTIME WINDOWS
                  </div>
                  {buffTracks.map(([label, windows]) => (
                    <div key={label} className="flex items-center gap-3">
                      <div
                        className="w-32 shrink-0 truncate font-mono text-[11px] font-medium text-slate-200 sm:w-40"
                        title={label}
                      >
                        {label}
                      </div>
                      <div className="relative h-4 flex-1 bg-ef-panel/65">
                        <span
                          aria-hidden="true"
                          style={{ left: `${(scrubSec / sim.durationSec) * 100}%` }}
                          className="pointer-events-none absolute inset-y-0 z-10 w-[2px] bg-ef-yellow/75"
                        />
                        {windows.map((w) => (
                          <div
                            key={w.id}
                            title={`${w.label}: ${w.startSec.toFixed(1)}s → ${w.endSec.toFixed(1)}s`}
                            style={{
                              left: `${(w.startSec / sim.durationSec) * 100}%`,
                              width: `${Math.max(1, ((w.endSec - w.startSec) / sim.durationSec) * 100)}%`,
                            }}
                            className={`absolute inset-y-0.5 ${BUFF_BAR_COLOR[w.color]}`}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Shared SP Curve (0..300) + Rolling 5s DPS Overlay */}
              <div className="flex items-center gap-3 border-t border-ef-border/70 pt-2.5">
                <div className="w-32 shrink-0 font-mono text-[11px] sm:w-40">
                  <div className="font-bold text-ef-cyan">SP POOL (0–300)</div>
                  <div className="font-semibold text-ef-yellow">5S ROLLING DPS</div>
                </div>
                <div className="relative h-20 flex-1 border border-ef-border/70 bg-ef-panel/65">
                  <svg
                    viewBox="0 0 1000 80"
                    preserveAspectRatio="none"
                    className="h-full w-full"
                    aria-label="SP pool and rolling DPS timeline chart"
                  >
                    <line x1="0" y1="52" x2="1000" y2="52" stroke="rgba(255,255,255,0.14)" strokeDasharray="4 4" />
                    <line x1="0" y1="30" x2="1000" y2="30" stroke="rgba(255,255,255,0.14)" strokeDasharray="4 4" />
                    <line x1="0" y1="8" x2="1000" y2="8" stroke="rgba(255,255,255,0.16)" strokeDasharray="4 4" />
                    <path d={spChart.spArea} fill="rgba(0, 217, 255, 0.14)" />
                    <path d={spChart.spPath} fill="none" stroke="#00d9ff" strokeWidth="2.2" />
                    <path d={spChart.dpsPath} fill="none" stroke="#f0d800" strokeWidth="1.8" strokeDasharray="5 3" />
                    <line
                      x1={(scrubSec / sim.durationSec) * 1000}
                      y1="0"
                      x2={(scrubSec / sim.durationSec) * 1000}
                      y2="80"
                      stroke="#f0d800"
                      strokeWidth="2"
                    />
                  </svg>
                  <span className="pointer-events-none absolute right-2 top-0.5 font-mono text-[10.5px] font-bold text-slate-200">
                    300 SP
                  </span>
                  <span className="pointer-events-none absolute bottom-0.5 right-2 font-mono text-[10.5px] font-bold text-slate-200">
                    0 SP
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* CONCEPT A: BEAT-BY-BEAT ROTATION CARDS & RAW LOG SWITCHER */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex border border-ef-border bg-ef-void p-0.5 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => setBreakdownTab('focused_beat')}
                  className={`px-2.5 py-1 font-bold uppercase transition ${
                    breakdownTab === 'focused_beat'
                      ? 'bg-ef-yellow text-ef-void'
                      : 'text-slate-200 hover:text-white'
                  }`}
                >
                  FOCUSED BEAT
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownTab('all_beats')}
                  className={`px-2.5 py-1 font-bold uppercase transition ${
                    breakdownTab === 'all_beats'
                      ? 'bg-ef-yellow text-ef-void'
                      : 'text-slate-200 hover:text-white'
                  }`}
                >
                  ALL BEATS ({beats.length})
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownTab('raw_log')}
                  className={`px-2.5 py-1 font-bold uppercase transition ${
                    breakdownTab === 'raw_log'
                      ? 'bg-ef-yellow text-ef-void'
                      : 'text-slate-200 hover:text-white'
                  }`}
                >
                  COMBAT LOG ({sim.events.length})
                </button>
              </div>

              {breakdownTab === 'raw_log' && (
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
                  {(
                    [
                      ['skills', 'SKILLS & QTE'],
                      ['reactions', 'REACTIONS'],
                      ['all', 'ALL'],
                    ] as Array<[LogFilter, string]>
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setLogFilter(k)}
                      className={`border px-2 py-0.5 font-bold uppercase transition ${
                        logFilter === k
                          ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                          : 'border-ef-border bg-ef-void text-slate-200 hover:text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                  <select
                    aria-label="Filter combat log by operator"
                    value={actorFilter}
                    onChange={(e) => setActorFilter(e.target.value)}
                    className="border border-ef-border bg-ef-void px-2 py-0.5 font-mono text-[10.5px] font-semibold text-ef-ink"
                  >
                    <option value="all">ALL OPS</option>
                    {orderedMembers.map((m) => (
                      <option key={m.operator.id} value={m.operator.id}>
                        {m.operator.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {breakdownTab === 'focused_beat' && activeBeat && renderBeatCard(activeBeat, true)}

            {breakdownTab === 'all_beats' && (
              <div className="max-h-[460px] space-y-3 overflow-y-auto pr-1">
                {beats.map((b) => renderBeatCard(b, false))}
              </div>
            )}

            {breakdownTab === 'raw_log' && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-slate-200">
                  <Sparkles className="h-3.5 w-3.5 text-ef-yellow" />
                  RAW EVENT LOG ({filteredEvents.length})
                </div>
                <div className="max-h-64 overflow-y-auto border border-ef-border/80 bg-ef-void divide-y divide-ef-border/40">
                  {filteredEvents.map((ev) => {
                    const meta = KIND_META[ev.kind];
                    const isSelected = selectedEvent?.id === ev.id;
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => handleSelectEvent(ev)}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left font-mono text-[11.5px] transition ${
                          isSelected ? 'bg-ef-yellow/15' : 'hover:bg-ef-panel/70'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="w-12 shrink-0 font-semibold tabular-nums text-slate-300">
                            {ev.t.toFixed(2)}s
                          </span>
                          <span
                            className={`w-9 shrink-0 py-0.5 text-center text-[9.5px] font-bold ${meta.bg} ${meta.text}`}
                          >
                            {meta.short}
                          </span>
                          <span className="shrink-0 font-bold text-ef-ink">{ev.actorName}</span>
                          <span className="truncate text-slate-200">
                            {ev.label}
                            {ev.detail ? (
                              <span className="text-ef-cyan"> · {ev.detail}</span>
                            ) : null}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-3 tabular-nums">
                          <span className="font-bold text-ef-ink">{formatDps(ev.damage)}</span>
                          <span className="hidden w-16 text-right text-[10.5px] font-semibold text-ef-cyan sm:inline">
                            SP {ev.spAfter}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

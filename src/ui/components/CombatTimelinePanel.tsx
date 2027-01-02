import { useEffect, useMemo, useState } from 'react';
import { Activity, Flame, Layers, ShieldAlert, Sparkles, Zap } from 'lucide-react';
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

function formatPct(frac: number): string {
  const pct = frac * 100;
  if (Math.abs(pct) < 0.05) return '0.0%';
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

interface CombatTimelinePanelProps {
  team: TeamResult;
  settings: OptimizerSettings;
}

const KIND_META: Record<
  TimelineEventKind,
  { short: string; label: string; bg: string; text: string; ring: string }
> = {
  basic_fs: {
    short: 'FS',
    label: 'Final Strike',
    bg: 'bg-ef-yellow/85',
    text: 'text-ef-void',
    ring: 'border-ef-yellow',
  },
  finisher: {
    short: 'FIN',
    label: 'Stagger Finisher',
    bg: 'bg-ef-yellow',
    text: 'text-ef-void',
    ring: 'border-ef-ink',
  },
  battle: {
    short: 'BS',
    label: 'Battle Skill',
    bg: 'bg-ef-cyan/90',
    text: 'text-ef-void',
    ring: 'border-ef-cyan',
  },
  combo: {
    short: 'QTE',
    label: 'Combo QTE',
    bg: 'bg-rar-4',
    text: 'text-ef-void',
    ring: 'border-rar-4',
  },
  ultimate: {
    short: 'ULT',
    label: 'Ultimate',
    bg: 'bg-el-heat',
    text: 'text-ef-void',
    ring: 'border-el-heat',
  },
  reaction: {
    short: 'RXN',
    label: 'Reaction / Status',
    bg: 'bg-ef-ok/90',
    text: 'text-ef-void',
    ring: 'border-ef-ok',
  },
  dot: {
    short: 'DOT',
    label: 'DoT Tick',
    bg: 'bg-el-heat/50',
    text: 'text-ef-ink',
    ring: 'border-el-heat/70',
  },
  proc: {
    short: 'PRC',
    label: 'Passive / Gear Proc',
    bg: 'bg-ef-muted/80',
    text: 'text-ef-void',
    ring: 'border-ef-muted',
  },
};

const BUFF_BAR_COLOR: Record<TimelineBuffWindow['color'], string> = {
  yellow: 'bg-ef-yellow/75 text-ef-void',
  cyan: 'bg-ef-cyan/75 text-ef-void',
  ok: 'bg-ef-ok/75 text-ef-void',
  heat: 'bg-el-heat/75 text-ef-void',
  electric: 'bg-el-electric/80 text-ef-void',
  cryo: 'bg-el-cryo/80 text-ef-void',
  nature: 'bg-el-nature/80 text-ef-void',
  phys: 'bg-ef-ink/75 text-ef-void',
};

type LogFilter = 'skills' | 'all' | 'reactions';

export function CombatTimelinePanel({ team, settings }: CombatTimelinePanelProps) {
  const [mode, setMode] = useState<RotationPolicyMode>('smart');
  const [durationSec, setDurationSec] = useState<30 | 60>(30);
  const [initialSp, setInitialSp] = useState<200 | 0>(200);
  const [sim, setSim] = useState<TimelineSimResult | null>(null);
  const [altSimDps, setAltSimDps] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);
  const [logFilter, setLogFilter] = useState<LogFilter>('skills');
  const [actorFilter, setActorFilter] = useState<string>('all');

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
    simulateTeamTimelineAsync(team, settings, { mode, durationSec, initialSp })
      .then((res) => {
        if (cancelled || !res) return;
        setSim(res);
        setLoading(false);
        const firstInteresting =
          res.events.find((e) => e.kind === 'combo' || e.kind === 'battle' || e.kind === 'ultimate') ??
          res.events[0] ??
          null;
        setSelectedEventId(firstInteresting ? firstInteresting.id : null);

        // Compute opposite opener mode DPS sequentially on the same coalesced worker channel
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

  const orderedMembers = useMemo(
    () =>
      [...team.members].sort((a, b) =>
        a.isControlled ? -1 : b.isControlled ? 1 : b.dps.total - a.dps.total
      ),
    [team.members]
  );

  const selectedEvent: TimelineEventLog | null = useMemo(() => {
    if (!sim) return null;
    if (selectedEventId !== null) {
      const hit = sim.events.find((e) => e.id === selectedEventId);
      if (hit) return hit;
    }
    return sim.events[0] ?? null;
  }, [sim, selectedEventId]);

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

  // Group top buff windows (enemy & team buffs first, up to 7 distinct tracks for clarity)
  const buffTracks = useMemo(() => {
    if (!sim) return [];
    const byLabel = new Map<string, TimelineBuffWindow[]>();
    for (const w of sim.buffWindows) {
      if (w.scope === 'self' && !w.label.includes('Pulser') && !w.label.includes('Hot Work') && !w.label.includes('Oblivion')) {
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

  // SVG SP Curve path (viewBox 0..1000 x 0..80)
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
    const step = durationSec === 60 ? 10 : 5;
    const arr: number[] = [];
    for (let s = 0; s <= durationSec; s += step) arr.push(s);
    return arr;
  }, [durationSec]);

  const openerDeltaPct =
    sim && altSimDps && altSimDps > 0 ? (sim.totalDps - altSimDps) / altSimDps : null;

  return (
    <div
      data-testid="combat-timeline-panel"
      className="mt-2.5 space-y-4 bg-ef-well/70 p-3.5 sm:p-4"
    >
      {/* CONTROLS BAR */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-ef-border/60 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-ef-border/80 bg-ef-void p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setMode('smart')}
              className={`px-2 py-1 font-bold uppercase transition ${
                mode === 'smart'
                  ? 'bg-ef-yellow text-ef-void'
                  : 'text-ef-muted hover:text-ef-ink'
              }`}
            >
              SMART OPENER
            </button>
            <button
              type="button"
              onClick={() => setMode('basic_first')}
              className={`px-2 py-1 font-bold uppercase transition ${
                mode === 'basic_first'
                  ? 'bg-ef-cyan text-ef-void'
                  : 'text-ef-muted hover:text-ef-ink'
              }`}
            >
              BASIC-FIRST
            </button>
          </div>

          <div className="inline-flex border border-ef-border/80 bg-ef-void p-0.5 font-mono text-[10px]">
            {([30, 60] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDurationSec(d)}
                className={`px-2 py-1 font-bold uppercase transition ${
                  durationSec === d
                    ? 'bg-ef-elevated text-ef-ink'
                    : 'text-ef-dim hover:text-ef-ink'
                }`}
              >
                {d}S
              </button>
            ))}
          </div>

          <div className="inline-flex border border-ef-border/80 bg-ef-void p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setInitialSp(200)}
              title="Endgame boss arena starting SP (200 / 300)"
              className={`px-2 py-1 font-bold uppercase transition ${
                initialSp === 200
                  ? 'bg-ef-elevated text-ef-yellow'
                  : 'text-ef-dim hover:text-ef-ink'
              }`}
            >
              200 SP
            </button>
            <button
              type="button"
              onClick={() => setInitialSp(0)}
              title="Cold start with 0 SP"
              className={`px-2 py-1 font-bold uppercase transition ${
                initialSp === 0
                  ? 'bg-ef-elevated text-ef-ink'
                  : 'text-ef-dim hover:text-ef-ink'
              }`}
            >
              0 SP
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-ef-muted">
          {openerDeltaPct !== null && (
            <span
              className={`px-1.5 py-0.5 font-bold ${
                openerDeltaPct >= 0
                  ? 'bg-ef-ok/15 text-ef-ok'
                  : 'bg-ef-warn/15 text-ef-warn'
              }`}
            >
              VS {mode === 'smart' ? 'BASIC-FIRST' : 'SMART'}: {formatPct(openerDeltaPct)}
            </span>
          )}
          {sim && (
            <span className="tabular-nums text-ef-dim">
              {sim.events.length} events · {sim.elapsedMs.toFixed(1)}ms
            </span>
          )}
        </div>
      </div>

      {loading && !sim ? (
        <div className="py-8 text-center font-mono text-xs text-ef-muted">
          SIMULATING DISCRETE-EVENT COMBAT TIMELINE...
        </div>
      ) : sim ? (
        <>
          {/* 4-CARD KPI TELEMETRY STRIP */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <div className="border border-ef-border/60 bg-ef-panel/90 p-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-wider text-ef-dim">
                <Activity className="h-3 w-3 text-ef-yellow" />
                SIMULATED {sim.durationSec}S DPS
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-lg font-bold tabular-nums text-ef-ink">
                  {formatDps(sim.totalDps)}
                </span>
                <span
                  className={`font-mono text-[10px] font-bold tabular-nums ${
                    sim.deltaPct >= 0 ? 'text-ef-ok' : 'text-ef-muted'
                  }`}
                >
                  {formatPct(sim.deltaPct)} vs steady
                </span>
              </div>
            </div>

            <div className="border border-ef-border/60 bg-ef-panel/90 p-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-wider text-ef-dim">
                <Flame className="h-3 w-3 text-el-heat" />
                PEAK 5S BURST
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-lg font-bold tabular-nums text-el-heat">
                  {formatDps(sim.peakBurstDps5s)}
                </span>
                <span className="font-mono text-[10px] tabular-nums text-ef-dim">
                  {sim.peakBurstWindowStart.toFixed(1)}–{(sim.peakBurstWindowStart + 5).toFixed(1)}s
                </span>
              </div>
            </div>

            <div className="border border-ef-border/60 bg-ef-panel/90 p-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-wider text-ef-dim">
                <Zap className="h-3 w-3 text-ef-cyan" />
                SP FLOW
              </div>
              <div className="mt-1 flex items-baseline gap-2 font-mono">
                <span className="text-sm font-bold tabular-nums text-ef-ink">
                  {sim.spSpent} spent
                </span>
                <span className="text-[10px] tabular-nums text-ef-muted">
                  / {sim.spGenerated} gen
                </span>
              </div>
              {sim.spOvercapped > 15 && (
                <div className="mt-0.5 font-mono text-[9.5px] text-ef-warn">
                  {sim.spOvercapped} SP overcapped
                </div>
              )}
            </div>

            <div className="border border-ef-border/60 bg-ef-panel/90 p-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-wider text-ef-dim">
                <ShieldAlert className="h-3 w-3 text-ef-ok" />
                STAGGER & REACTIONS
              </div>
              <div className="mt-1 flex items-baseline gap-2 font-mono">
                <span className="text-sm font-bold tabular-nums text-ef-ink">
                  {sim.staggerCount}× break
                </span>
                <span className="text-[10px] tabular-nums text-ef-ok">
                  {Math.round(sim.staggerUptime * 100)}% uptime
                </span>
              </div>
              <div className="mt-0.5 truncate font-mono text-[9.5px] text-ef-dim">
                {Object.entries(sim.reactionCounts)
                  .slice(0, 3)
                  .map(([k, v]) => `${k} ×${v}`)
                  .join(' · ') || 'Direct DMG'}
              </div>
            </div>
          </div>

          {/* LEGEND */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[9.5px] text-ef-muted">
            {(['basic_fs', 'battle', 'combo', 'ultimate', 'reaction'] as TimelineEventKind[]).map(
              (k) => {
                const m = KIND_META[k];
                return (
                  <span key={k} className="inline-flex items-center gap-1">
                    <span className={`inline-block px-1 py-px text-[8.5px] font-bold ${m.bg} ${m.text}`}>
                      {m.short}
                    </span>
                    {m.label}
                  </span>
                );
              }
            )}
            <span className="ml-auto text-ef-dim">Click any block to inspect exact buffs & state</span>
          </div>

          {/* HORIZONTAL SWIMLANE + BUFF WINDOWS + SP CURVE (horizontally scrollable on narrow mobile) */}
          <div className="overflow-x-auto border border-ef-border/70 bg-ef-void/90 p-3">
            <div className="min-w-[580px] space-y-2.5">
              {/* Time Ruler */}
              <div className="flex items-center gap-2">
                <div className="w-28 shrink-0 font-mono text-[9px] uppercase tracking-wider text-ef-dim">
                  LANE / TIME
                </div>
                <div className="relative h-4 flex-1 border-b border-ef-border/60 font-mono text-[9px] text-ef-dim">
                  {ticks.map((s) => (
                    <span
                      key={s}
                      style={{ left: `${(s / sim.durationSec) * 100}%` }}
                      className="absolute -translate-x-1/2 tabular-nums"
                    >
                      {s}s
                    </span>
                  ))}
                </div>
              </div>

              {/* 4 Operator Action Swimlanes */}
              <div className="space-y-1.5">
                {orderedMembers.map((mem) => {
                  const el = ELEMENT_STYLES[mem.operator.element];
                  const mSummary = sim.members.find((x) => x.operatorId === mem.operator.id);
                  const laneEvents = sim.events.filter(
                    (e) =>
                      e.actorId === mem.operator.id &&
                      e.kind !== 'dot'
                  );
                  const primaryEvents = laneEvents.filter(
                    (e) => e.kind !== 'reaction' && e.kind !== 'proc'
                  );
                  const secondaryEvents = laneEvents.filter(
                    (e) => e.kind === 'reaction' || e.kind === 'proc'
                  );

                  return (
                    <div key={mem.operator.id} className="flex items-center gap-2">
                      <div className="w-28 shrink-0 pr-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`h-2 w-2 shrink-0 ${el.dot}`} />
                          <span
                            className={`truncate font-display text-[11px] font-bold ${
                              mem.isControlled ? 'text-ef-yellow' : 'text-ef-ink'
                            }`}
                          >
                            {mem.operator.name}
                          </span>
                        </div>
                        <div className="pl-3.5 font-mono text-[9px] tabular-nums text-ef-dim">
                          {mSummary ? `${formatDps(mSummary.dps.total)} · ${mSummary.casts.combo} QTE` : '—'}
                        </div>
                      </div>

                      <div className="relative h-9 flex-1 border border-ef-border/40 bg-ef-panel/55">
                        {/* Vertical gridlines */}
                        {ticks.map((s) => (
                          <span
                            key={s}
                            aria-hidden="true"
                            style={{ left: `${(s / sim.durationSec) * 100}%` }}
                            className="pointer-events-none absolute inset-y-0 w-px bg-ef-border/25"
                          />
                        ))}

                        {/* Stagger shaded bands */}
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
                              className="pointer-events-none absolute inset-y-0 bg-ef-yellow/10"
                            />
                          ))}

                        {/* Secondary reaction / proc pips along bottom edge (never occlude QTE/BS/ULT!) */}
                        {secondaryEvents.map((ev) => {
                          const meta = KIND_META[ev.kind];
                          const rawPct = (ev.t / sim.durationSec) * 100;
                          const alignCls =
                            rawPct < 2.5
                              ? 'translate-x-0'
                              : rawPct > 97.5
                                ? '-translate-x-full'
                                : '-translate-x-1/2';
                          const isSelected = selectedEvent?.id === ev.id;
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => setSelectedEventId(ev.id)}
                              title={`${ev.t.toFixed(2)}s · ${ev.label} · ${formatDps(ev.damage)} DMG`}
                              style={{ left: `${rawPct}%` }}
                              className={`absolute bottom-0.5 h-2.5 px-1 font-mono text-[7px] font-bold leading-none transition ${alignCls} ${meta.bg} ${meta.text} ${
                                isSelected
                                  ? 'z-30 scale-110 ring-1 ring-ef-ink'
                                  : 'z-10 opacity-85 hover:z-30 hover:opacity-100'
                              }`}
                            >
                              {meta.short}
                            </button>
                          );
                        })}

                        {/* Primary cast event chips (FS, FIN, BS, QTE, ULT) with collision nudge */}
                        {primaryEvents.map((ev, pIdx) => {
                          const meta = KIND_META[ev.kind];
                          const prevEv = pIdx > 0 ? primaryEvents[pIdx - 1] : null;
                          const sameTimeNudge =
                            prevEv && Math.abs(ev.t - prevEv.t) < 0.45 ? 2.4 : 0;
                          const rawPct = Math.min(99.5, (ev.t / sim.durationSec) * 100 + sameTimeNudge);
                          const alignCls =
                            rawPct < 2.5
                              ? 'translate-x-0'
                              : rawPct > 97.5
                                ? '-translate-x-full'
                                : '-translate-x-1/2';
                          const isSelected = selectedEvent?.id === ev.id;
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => setSelectedEventId(ev.id)}
                              title={`${ev.t.toFixed(2)}s · ${ev.label} · ${formatDps(ev.damage)} DMG`}
                              style={{ left: `${rawPct}%` }}
                              className={`absolute top-1 h-5 px-1.5 font-mono text-[8.5px] font-bold leading-none transition ${alignCls} ${meta.bg} ${meta.text} ${
                                isSelected
                                  ? 'z-30 scale-105 ring-2 ring-ef-ink'
                                  : 'z-20 hover:z-30 hover:scale-105'
                              }`}
                            >
                              {meta.short}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Active Buff / Debuff Windows Track */}
              {buffTracks.length > 0 && (
                <div className="space-y-1 border-t border-ef-border/50 pt-2">
                  <div className="flex items-center gap-1.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-ef-dim">
                    <Layers className="h-3 w-3 text-ef-cyan" />
                    BUFF & DEBUFF UPTIME WINDOWS
                  </div>
                  {buffTracks.map(([label, windows]) => (
                    <div key={label} className="flex items-center gap-2">
                      <div
                        className="w-28 shrink-0 truncate font-mono text-[9px] text-ef-muted"
                        title={label}
                      >
                        {label}
                      </div>
                      <div className="relative h-3.5 flex-1 bg-ef-panel/40">
                        {windows.map((w) => (
                          <div
                            key={w.id}
                            title={`${w.label}: ${w.startSec.toFixed(1)}s → ${w.endSec.toFixed(1)}s`}
                            style={{
                              left: `${(w.startSec / sim.durationSec) * 100}%`,
                              width: `${Math.max(1, ((w.endSec - w.startSec) / sim.durationSec) * 100)}%`,
                            }}
                            className={`absolute inset-y-0.5 ${BUFF_BAR_COLOR[w.color]} opacity-80`}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Shared SP Curve (0..300) + Rolling 5s DPS Overlay */}
              <div className="flex items-center gap-2 border-t border-ef-border/50 pt-2">
                <div className="w-28 shrink-0 font-mono text-[9px] text-ef-dim">
                  <div className="font-bold text-ef-cyan">SP POOL (0–300)</div>
                  <div className="text-ef-yellow/80">5S ROLLING DPS</div>
                </div>
                <div className="relative h-20 flex-1 border border-ef-border/40 bg-ef-panel/45">
                  <svg
                    viewBox="0 0 1000 80"
                    preserveAspectRatio="none"
                    className="h-full w-full"
                    aria-label="SP pool and rolling DPS timeline chart"
                  >
                    {/* 100 / 200 / 300 SP reference lines */}
                    <line x1="0" y1="52" x2="1000" y2="52" stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" />
                    <line x1="0" y1="30" x2="1000" y2="30" stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" />
                    <line x1="0" y1="8" x2="1000" y2="8" stroke="rgba(255,255,255,0.1)" strokeDasharray="4 4" />
                    <path d={spChart.spArea} fill="rgba(0, 217, 255, 0.12)" />
                    <path d={spChart.spPath} fill="none" stroke="#00d9ff" strokeWidth="2" />
                    <path d={spChart.dpsPath} fill="none" stroke="#f0d800" strokeWidth="1.6" strokeDasharray="5 3" />
                    {selectedEvent && (
                      <line
                        x1={(selectedEvent.t / sim.durationSec) * 1000}
                        y1="0"
                        x2={(selectedEvent.t / sim.durationSec) * 1000}
                        y2="80"
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      />
                    )}
                  </svg>
                  <span className="pointer-events-none absolute right-1.5 top-0.5 font-mono text-[8.5px] text-ef-dim">
                    300 SP
                  </span>
                  <span className="pointer-events-none absolute bottom-0.5 right-1.5 font-mono text-[8.5px] text-ef-dim">
                    0 SP
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* SELECTED EVENT INSPECTOR */}
          {selectedEvent && (
            <div className="border-l-2 border-ef-yellow bg-ef-panel/95 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bg-ef-yellow px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-ef-void">
                    {selectedEvent.t.toFixed(2)}s
                  </span>
                  <span
                    className={`px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                      KIND_META[selectedEvent.kind].bg
                    } ${KIND_META[selectedEvent.kind].text}`}
                  >
                    {KIND_META[selectedEvent.kind].short}
                  </span>
                  <span className="font-display text-xs font-bold text-ef-ink">
                    {selectedEvent.actorName} — {selectedEvent.label}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                  <span className="font-bold text-ef-yellow">
                    {formatDps(selectedEvent.damage)} DMG
                  </span>
                  <span className="text-ef-cyan">
                    SP {selectedEvent.spDelta >= 0 ? `+${selectedEvent.spDelta}` : selectedEvent.spDelta} → {selectedEvent.spAfter}
                  </span>
                  <span className="text-ef-muted">
                    Stagger {selectedEvent.staggerPctAfter}%
                  </span>
                </div>
              </div>
              {selectedEvent.detail && (
                <div className="mt-1 font-mono text-[10.5px] text-ef-cyan">
                  {selectedEvent.detail}
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[9.5px]">
                <span className="text-ef-dim">ENEMY:</span>
                <span className="bg-ef-void px-1.5 py-0.5 text-ef-ink">
                  {selectedEvent.enemyStateSnap}
                </span>
                {selectedEvent.activeBuffTags.length > 0 && (
                  <>
                    <span className="ml-1 text-ef-dim">ACTIVE BUFFS:</span>
                    {selectedEvent.activeBuffTags.map((tag, idx) => (
                      <span
                        key={`${tag}-${idx}`}
                        className="bg-ef-ok/12 px-1.5 py-0.5 text-ef-ok"
                      >
                        {tag}
                      </span>
                    ))}
                  </>
                )}
              </div>
            </div>
          )}

          {/* FILTERABLE TIMESTAMPED COMBAT LOG */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-dim">
                <Sparkles className="h-3 w-3 text-ef-yellow" />
                COMBAT LOG ({filteredEvents.length})
              </div>
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px]">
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
                        : 'border-ef-border/70 bg-ef-void text-ef-muted hover:text-ef-ink'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
                <select
                  aria-label="Filter combat log by operator"
                  value={actorFilter}
                  onChange={(e) => setActorFilter(e.target.value)}
                  className="border border-ef-border/70 bg-ef-void px-2 py-0.5 font-mono text-[9.5px] text-ef-ink"
                >
                  <option value="all">ALL OPS</option>
                  {orderedMembers.map((m) => (
                    <option key={m.operator.id} value={m.operator.id}>
                      {m.operator.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto border border-ef-border/60 bg-ef-void/80 divide-y divide-ef-border/30">
              {filteredEvents.map((ev) => {
                const meta = KIND_META[ev.kind];
                const isSelected = selectedEvent?.id === ev.id;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEventId(ev.id)}
                    className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left font-mono text-[10.5px] transition ${
                      isSelected ? 'bg-ef-yellow/12' : 'hover:bg-ef-panel/60'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-11 shrink-0 tabular-nums text-ef-dim">
                        {ev.t.toFixed(2)}s
                      </span>
                      <span
                        className={`w-8 shrink-0 text-center text-[8.5px] font-bold ${meta.bg} ${meta.text}`}
                      >
                        {meta.short}
                      </span>
                      <span className="shrink-0 font-bold text-ef-ink">{ev.actorName}</span>
                      <span className="truncate text-ef-muted">
                        {ev.label}
                        {ev.detail ? ` · ${ev.detail}` : ''}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 tabular-nums">
                      <span className="font-bold text-ef-ink">{formatDps(ev.damage)}</span>
                      <span className="hidden w-16 text-right text-[9.5px] text-ef-cyan sm:inline">
                        SP {ev.spAfter}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

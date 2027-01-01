import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Skull,
  Trophy,
  UserCheck,
  X,
} from 'lucide-react';
import rawGlobalMetaSnapshot from '../data/global-meta-snapshot.json';
import { findGlobalExtremeTeams, GAME_DATA, OPERATORS_BY_ID } from '../engine/optimizer';
import { findPilotExtremeTeamsAsync } from '../engine/workerClient';
import type { GlobalExtremeTeamsResult, OptimizerSettings, TeamResult } from '../types';
import { getOperatorIconUrl } from './assets';
import { OperatorPlate } from './components/OperatorPlate';
import { PilotSelectorModal } from './components/PilotSelectorModal';
import { SectionHeader } from './components/SectionHeader';
import { ELEMENT_STYLES, formatDps } from './constants';
import { ElementIcon } from './icons/EndfieldIcons';
import { TeamDetail } from './TeamDetail';

interface GlobalMetaAnalytics {
  bellCurve: {
    min: number;
    p01: number;
    p05: number;
    p10: number;
    p25: number;
    median: number;
    mean: number;
    p75: number;
    p90: number;
    p95: number;
    p99: number;
    max: number;
    histogram: Array<{ min: number; max: number; count: number }>;
  };
  operatorStats: Array<{
    id: string;
    name: string;
    rarity: number;
    element: string;
    avgDps: number;
    bestDps: number;
    worstDps: number;
    pilotPct: number;
    top100Count: number;
    bottom100Count: number;
  }>;
  topDuos: Array<{
    aId: string;
    bId: string;
    aName: string;
    bName: string;
    pairAvgDps: number;
    synergyLift: number;
    bestDps: number;
  }>;
  worstDuos: Array<{
    aId: string;
    bId: string;
    aName: string;
    bName: string;
    pairAvgDps: number;
    synergyLift: number;
    bestDps: number;
  }>;
}

interface SnapshotFileShape {
  presets?: Record<
    string,
    {
      evaluatedSquads: number;
      evaluatedCount: number;
      analytics?: GlobalMetaAnalytics;
    }
  >;
}

const SNAPSHOT_DATA = rawGlobalMetaSnapshot as unknown as SnapshotFileShape;
const ALL_OP_IDS = GAME_DATA.operators.map((o) => o.id);
const ALL_WPN_IDS = GAME_DATA.weapons.map((w) => w.id);

function buildPureGlobalSettings(preset: 'p0' | 'p5'): OptimizerSettings {
  return {
    rosterMode: 'all',
    weaponMode: 'all',
    weaponInvestment: preset === 'p5' ? 'p5_essence' : 'p0_essence',
    potentialMode: preset === 'p5' ? 'all_p5' : 'all_p0',
    weaponHasEssence: true,
    gearArtifice: 'max',
    enemyDef: 100,
    enemyRes: 20,
    requireSustain: false,
    lockedTeammates: [],
    excludedOperators: [],
    ownedOperators: ALL_OP_IDS,
    ownedWeapons: ALL_WPN_IDS,
    operatorPotentials: {},
    weaponPotentials: {},
    uniqueSixStarWeapons: true,
    roleMode: 'auto_pilot',
    targetMode: 'boss',
    levelPreset: 'lv90',
    useAccountInvestment: false,
  };
}

interface GlobalMetaViewProps {
  baselineDps?: number;
  onPinTeamAsBaseline: (team: TeamResult) => void;
  onShareTeam: (team: TeamResult) => void;
  shareCopied: boolean;
  onSelectPilotInOptimizer: (opId: string) => void;
  onInspectKit: (opId: string) => void;
}

type MetaSubMode = 'best' | 'worst' | 'analytics';
type TierSortKey = 'avgDps' | 'bestDps' | 'worstDps' | 'top100Count' | 'pilotPct';

export function GlobalMetaView({
  baselineDps,
  onPinTeamAsBaseline,
  onShareTeam,
  shareCopied,
  onSelectPilotInOptimizer,
  onInspectKit,
}: GlobalMetaViewProps) {
  const [preset, setPreset] = useState<'p0' | 'p5'>('p0');
  const [subMode, setSubMode] = useState<MetaSubMode>('best');
  const [pilotFilterId, setPilotFilterId] = useState<string>('');
  const [opFilterMode, setOpFilterMode] = useState<'any' | 'pilot'>('any');
  const [pilotModalOpen, setPilotModalOpen] = useState<boolean>(false);
  const [uniquePilots, setUniquePilots] = useState<boolean>(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [showAllSquads, setShowAllSquads] = useState<boolean>(false);
  const [mobileSquadsOpen, setMobileSquadsOpen] = useState<boolean>(false);
  const [tierSort, setTierSort] = useState<TierSortKey>('avgDps');
  const [pilotResult, setPilotResult] = useState<GlobalExtremeTeamsResult | null>(null);
  const [isPilotComputing, setIsPilotComputing] = useState<boolean>(false);
  const pilotCacheRef = useRef<Map<string, GlobalExtremeTeamsResult>>(new Map());

  const pureSettings = useMemo(() => buildPureGlobalSettings(preset), [preset]);
  const selectedPilotOp = pilotFilterId ? OPERATORS_BY_ID.get(pilotFilterId) ?? null : null;

  // Instant (~2ms) hydration from 100% exhaustive 16-thread precomputed snapshot — zero player data!
  const globalExtremeResult = useMemo(
    () => findGlobalExtremeTeams(pureSettings, 15),
    [pureSettings]
  );

  // Exhaustive 6,545-squad scan in Web Worker when a specific Operator is filtered (cached per op+preset+mode)
  useEffect(() => {
    if (!pilotFilterId || !OPERATORS_BY_ID.has(pilotFilterId)) {
      setPilotResult(null);
      setIsPilotComputing(false);
      return;
    }
    const cacheKey = `${pilotFilterId}::${preset}::${opFilterMode}`;
    const cached = pilotCacheRef.current.get(cacheKey);
    if (cached) {
      setPilotResult(cached);
      setIsPilotComputing(false);
      return;
    }
    let cancelled = false;
    setIsPilotComputing(true);
    findPilotExtremeTeamsAsync(pilotFilterId, pureSettings, 15, opFilterMode)
      .then((res) => {
        if (cancelled || !res) return;
        pilotCacheRef.current.set(cacheKey, res);
        setPilotResult(res);
        setIsPilotComputing(false);
      })
      .catch(() => {
        if (!cancelled) setIsPilotComputing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pilotFilterId, preset, opFilterMode, pureSettings]);

  const extremeResult = selectedPilotOp && pilotResult ? pilotResult : globalExtremeResult;

  const presetKey = preset === 'p5' ? 'p5_lv90_boss' : 'p0_lv90_boss';
  const analytics = SNAPSHOT_DATA.presets?.[presetKey]?.analytics ?? null;

  const displayedTeams = useMemo(() => {
    if (selectedPilotOp) {
      if (!pilotResult) return [];
      return subMode === 'worst' ? pilotResult.worstTeams : pilotResult.bestTeams;
    }
    if (subMode === 'worst') {
      return uniquePilots ? globalExtremeResult.worstUniquePilots : globalExtremeResult.worstTeams;
    }
    return uniquePilots ? globalExtremeResult.bestUniquePilots : globalExtremeResult.bestTeams;
  }, [selectedPilotOp, pilotResult, subMode, uniquePilots, globalExtremeResult]);

  const selectedTeam = useMemo(() => {
    if (!displayedTeams.length) return null;
    return displayedTeams.find((t) => t.id === selectedTeamId) || displayedTeams[0];
  }, [displayedTeams, selectedTeamId]);

  const globalCeilingDps = globalExtremeResult.bestTeams[0]?.totalDps || 1;
  const ceilingDps = selectedPilotOp
    ? pilotResult?.bestTeams[0]?.totalDps || globalCeilingDps
    : globalCeilingDps;
  const isWorstMode = subMode === 'worst';

  const sortedOperatorStats = useMemo(() => {
    if (!analytics) return [];
    return [...analytics.operatorStats].sort((a, b) => b[tierSort] - a[tierSort]);
  }, [analytics, tierSort]);

  const maxHistCount = useMemo(() => {
    if (!analytics) return 1;
    return Math.max(1, ...analytics.bellCurve.histogram.map((h) => h.count));
  }, [analytics]);

  return (
    <div className="space-y-4">
      {/* ZONE A · PURE GLOBAL META COMMAND STRIP (ISOLATED FROM PERSONAL ACCOUNT DATA) */}
      <section className="ef-frame border border-ef-border bg-ef-panel">
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 xl:flex-nowrap">
          <div className="flex min-w-0 items-center gap-3">
            {selectedPilotOp && subMode !== 'analytics' ? (
              <OperatorPlate operator={selectedPilotOp} size="md" isPilot={opFilterMode === 'pilot'} />
            ) : (
              <div
                className={`ef-chamfer-sm flex h-11 w-11 shrink-0 items-center justify-center border ${
                  subMode === 'worst'
                    ? 'border-ef-danger/70 bg-ef-danger/15 text-ef-danger'
                    : subMode === 'analytics'
                      ? 'border-ef-cyan/70 bg-ef-cyan/15 text-ef-cyan'
                      : 'border-ef-yellow/70 bg-ef-yellow/15 text-ef-yellow'
                }`}
              >
                {subMode === 'worst' ? (
                  <Skull className="h-5 w-5" />
                ) : subMode === 'analytics' ? (
                  <BarChart3 className="h-5 w-5" />
                ) : (
                  <Trophy className="h-5 w-5" />
                )}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`font-mono text-[10px] uppercase tracking-wider ${
                    subMode === 'worst'
                      ? 'text-ef-danger'
                      : subMode === 'analytics'
                        ? 'text-ef-cyan'
                        : 'text-ef-yellow'
                  }`}
                >
                  [ // 04 · GLOBAL META ·{' '}
                  {selectedPilotOp && subMode !== 'analytics'
                    ? `${opFilterMode === 'pilot' ? 'PILOT' : 'WITH'}: ${selectedPilotOp.name.toUpperCase()}`
                    : `ALL ${GAME_DATA.meta.operatorCount} OPS`}{' '}
                  · ISOLATED ]
                </span>
                <span className="border border-ef-ok/50 bg-ef-ok/12 px-1.5 py-0.2 font-mono text-[9px] font-bold uppercase text-ef-ok">
                  {selectedPilotOp && subMode !== 'analytics'
                    ? 'ALL 6,545 SQUADS'
                    : 'EXACT 58,905-SQUAD PROOF'}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold uppercase leading-none tracking-wide text-ef-ink">
                  {subMode === 'analytics'
                    ? '58,905-SQUAD META ANALYTICS'
                    : selectedPilotOp
                      ? subMode === 'worst'
                        ? `WORST ${selectedPilotOp.name.toUpperCase()} ${opFilterMode === 'pilot' ? 'PILOT ' : ''}TEAMS`
                        : `BEST ${selectedPilotOp.name.toUpperCase()} ${opFilterMode === 'pilot' ? 'PILOT ' : ''}TEAMS`
                      : subMode === 'worst'
                        ? 'WORST POSSIBLE TEAMS EVER'
                        : 'BEST POSSIBLE TEAMS EVER'}
                </h2>
                <span className="hidden font-mono text-[10px] text-ef-dim sm:inline">
                  LV90 · SKILL 12 · MAX ESSENCE &amp; ARTIFICE · BOSS 100/20 · UNAFFECTED BY YOUR ROSTER
                </span>
              </div>
            </div>
          </div>

          {/* Right controls: Mode switch + P0/P5 toggle + 1-per-Pilot */}
          <div className="flex flex-wrap items-center gap-1.5 xl:shrink-0">
            <div className="inline-flex bg-ef-well/90 p-0.5 font-mono text-[10px]">
              <button
                onClick={() => {
                  setSubMode('best');
                  setSelectedTeamId('');
                }}
                className={`inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-1 font-bold uppercase transition ${
                  subMode === 'best'
                    ? 'bg-ef-yellow text-ef-void'
                    : 'text-ef-muted hover:text-ef-ink'
                }`}
              >
                <Trophy className="h-3 w-3" /> BEST EVER
              </button>
              <button
                onClick={() => {
                  setSubMode('worst');
                  setSelectedTeamId('');
                }}
                className={`inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-1 font-bold uppercase transition ${
                  subMode === 'worst'
                    ? 'bg-ef-danger text-ef-void'
                    : 'text-ef-muted hover:text-ef-ink'
                }`}
              >
                <Skull className="h-3 w-3" /> WORST EVER
              </button>
              <button
                onClick={() => setSubMode('analytics')}
                className={`inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-1 font-bold uppercase transition ${
                  subMode === 'analytics'
                    ? 'bg-ef-cyan text-ef-void'
                    : 'text-ef-muted hover:text-ef-ink'
                }`}
              >
                <BarChart3 className="h-3 w-3" /> META DATA
              </button>
            </div>

            <div className="inline-flex bg-ef-well/90 p-0.5 font-mono text-[10px]">
              <button
                onClick={() => {
                  setPreset('p0');
                  setSelectedTeamId('');
                }}
                className={`whitespace-nowrap px-2.5 py-1 font-bold uppercase transition ${
                  preset === 'p0'
                    ? 'bg-ef-elevated text-ef-yellow'
                    : 'text-ef-dim hover:text-ef-ink'
                }`}
              >
                ALL P0
              </button>
              <button
                onClick={() => {
                  setPreset('p5');
                  setSelectedTeamId('');
                }}
                className={`whitespace-nowrap px-2.5 py-1 font-bold uppercase transition ${
                  preset === 'p5'
                    ? 'bg-ef-elevated text-ef-yellow'
                    : 'text-ef-dim hover:text-ef-ink'
                }`}
              >
                ALL P5 MAX
              </button>
            </div>

            {subMode !== 'analytics' && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPilotModalOpen(true)}
                  title="Filter 04 META to teams including a specific operator (any role or locked as Pilot)"
                  className={`ef-chamfer-sm inline-flex items-center gap-1.5 whitespace-nowrap border px-2.5 py-1 font-mono text-[10px] font-bold uppercase transition ${
                    selectedPilotOp
                      ? 'border-ef-yellow bg-ef-yellow/15 text-ef-yellow hover:bg-ef-yellow hover:text-ef-void'
                      : 'border-ef-border-hi bg-ef-well/90 text-ef-ink hover:border-ef-yellow hover:text-ef-yellow'
                  }`}
                >
                  <UserCheck className="h-3 w-3 shrink-0" />
                  <span>
                    {selectedPilotOp ? `OP: ${selectedPilotOp.name}` : 'FILTER OP: ALL 36'}
                  </span>
                  <ChevronDown className="h-3 w-3 shrink-0 opacity-75" />
                </button>

                {selectedPilotOp ? (
                  <>
                    <div className="inline-flex bg-ef-well/90 p-0.5 font-mono text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          setOpFilterMode('any');
                          setSelectedTeamId('');
                        }}
                        title={`Include ${selectedPilotOp.name} in any role (Pilot or off-field AI)`}
                        className={`whitespace-nowrap px-2 py-0.5 font-bold uppercase transition ${
                          opFilterMode === 'any'
                            ? 'bg-ef-cyan text-ef-void'
                            : 'text-ef-dim hover:text-ef-ink'
                        }`}
                      >
                        ANY ROLE
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpFilterMode('pilot');
                          setSelectedTeamId('');
                        }}
                        title={`Lock ${selectedPilotOp.name} as controlled on-field Pilot`}
                        className={`whitespace-nowrap px-2 py-0.5 font-bold uppercase transition ${
                          opFilterMode === 'pilot'
                            ? 'bg-ef-yellow text-ef-void'
                            : 'text-ef-dim hover:text-ef-ink'
                        }`}
                      >
                        AS PILOT
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPilotFilterId('');
                        setSelectedTeamId('');
                      }}
                      title="Clear operator filter"
                      className="inline-flex items-center gap-1 border border-ef-yellow/60 bg-ef-yellow/15 px-2 py-1 font-mono text-[10px] font-bold uppercase text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void"
                    >
                      <X className="h-3 w-3" /> ALL
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => {
                      setUniquePilots((v) => !v);
                      setSelectedTeamId('');
                    }}
                    title="Show at most 1 squad per Pilot instead of the pure absolute Top/Bottom 15"
                    className={`whitespace-nowrap border px-2 py-1 font-mono text-[10px] font-bold uppercase transition ${
                      uniquePilots
                        ? 'border-ef-cyan/70 bg-ef-cyan/15 text-ef-cyan'
                        : 'border-ef-border bg-ef-well/90 text-ef-dim hover:text-ef-ink'
                    }`}
                  >
                    {uniquePilots ? '✓ 1 PER PILOT' : '1 PER PILOT'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* SUBMODE: BEST EVER / WORST EVER MASTER-DETAIL */}
      {subMode !== 'analytics' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* LEFT RAIL (4/12): RANKED EXTREME SQUADS */}
          <div className="space-y-2.5 lg:col-span-4">
            <SectionHeader
              index="01"
              title={
                selectedPilotOp
                  ? isWorstMode
                    ? `WORST ${selectedPilotOp.name.toUpperCase()} TEAMS`
                    : `BEST ${selectedPilotOp.name.toUpperCase()} TEAMS`
                  : isWorstMode
                    ? 'WORST POSSIBLE TEAMS'
                    : 'BEST POSSIBLE TEAMS'
              }
              right={
                <div className="flex items-center gap-2">
                  <span className="whitespace-nowrap tabular-nums">
                    {isPilotComputing
                      ? 'scanning 6,545 trios...'
                      : `${extremeResult.evaluatedCount.toLocaleString()} builds · ${Math.max(1, Math.round(extremeResult.elapsedMs))}ms`}
                  </span>
                  <button
                    onClick={() => setMobileSquadsOpen((v) => !v)}
                    className="inline-flex items-center gap-1 border border-ef-border-hi bg-ef-well px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-ef-yellow lg:hidden"
                  >
                    {mobileSquadsOpen ? 'HIDE ALL' : `ALL ${displayedTeams.length}`}
                    {mobileSquadsOpen ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                  </button>
                </div>
              }
            />

            {isPilotComputing && displayedTeams.length === 0 ? (
              <div className="ef-scanline ef-frame border border-ef-border bg-ef-panel p-6 text-center font-mono text-xs uppercase tracking-wider text-ef-yellow">
                SCANNING ALL 6,545 {selectedPilotOp?.name.toUpperCase()} PILOT TEAMS...
              </div>
            ) : null}

            {isWorstMode && (
              <div className="border border-ef-danger/40 bg-ef-danger/10 px-3 py-1.5 font-mono text-[10px] text-ef-danger">
                {selectedPilotOp
                  ? opFilterMode === 'pilot'
                    ? `LOWEST DPS WITH ${selectedPilotOp.name.toUpperCase()} AS PILOT, BiS 6★ WEAPONS & MAX 3+1 T4 GEAR · PURE ANTI-SYNERGY`
                    : `LOWEST DPS SQUADS CONTAINING ${selectedPilotOp.name.toUpperCase()} (EVEN WITH OPTIMAL PILOT & BiS GEAR) · PURE ANTI-SYNERGY`
                  : 'LOWEST DPS EVEN WITH OPTIMAL PILOT, BiS 6★ WEAPONS & MAX 3+1 T4 GEAR · PURE ANTI-SYNERGY'}
              </div>
            )}

            <div className="space-y-2">
              {displayedTeams.map((team, idx) => {
                const active = selectedTeam?.id === team.id;
                const hiddenOnMobile = !mobileSquadsOpen && !active && idx > 2;
                const hiddenOnDesktop = !showAllSquads && !active && idx >= 5;
                const pilotMember =
                  team.members.find((m) => m.operator.id === team.controlledId) ||
                  team.members[0];
                const ordered4 = [...team.members].sort((a, b) =>
                  a.operator.id === team.controlledId
                    ? -1
                    : b.operator.id === team.controlledId
                      ? 1
                      : b.dps.total - a.dps.total
                );
                const pilotShare = Math.round(
                  (pilotMember.dps.total / Math.max(1, team.totalDps)) * 100
                );
                const combosTriggered = team.members.filter((m) => m.comboTriggered).length;
                const relPct = Math.min(100, (team.totalDps / ceilingDps) * 100);
                const metaPct = Math.round((team.totalDps / ceilingDps) * 100);
                const rankLabel = String(idx + 1).padStart(2, '0');

                return (
                  <button
                    key={team.id}
                    onClick={() => setSelectedTeamId(team.id)}
                    className={`relative w-full p-3 text-left transition ${
                      hiddenOnMobile && hiddenOnDesktop
                        ? 'hidden'
                        : hiddenOnMobile
                          ? 'hidden lg:block'
                          : hiddenOnDesktop
                            ? 'block lg:hidden'
                            : ''
                    } ${
                      active
                        ? isWorstMode
                          ? 'ef-frame border border-ef-danger bg-ef-elevated'
                          : 'ef-frame border border-ef-yellow bg-ef-elevated'
                        : 'border border-ef-border/60 bg-ef-panel/90 hover:border-ef-border-hi hover:bg-ef-elevated/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center font-mono text-xs font-bold tabular-nums ${
                            idx === 0
                              ? isWorstMode
                                ? 'bg-ef-danger text-ef-void'
                                : 'bg-ef-yellow text-ef-void'
                              : active
                                ? isWorstMode
                                  ? 'border border-ef-danger text-ef-danger'
                                  : 'border border-ef-yellow text-ef-yellow'
                                : 'bg-ef-well text-ef-muted'
                          }`}
                        >
                          {rankLabel}
                        </span>
                        <span className="font-mono text-lg font-bold leading-none tabular-nums text-ef-ink">
                          {formatDps(team.totalDps)}
                          <span className="ml-1 text-[10px] font-normal uppercase text-ef-muted">
                            DPS
                          </span>
                        </span>
                      </div>

                      <span
                        className={`px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                          isWorstMode
                            ? 'bg-ef-danger/15 text-ef-danger'
                            : idx === 0
                              ? 'bg-ef-yellow/15 text-ef-yellow'
                              : 'bg-ef-well text-ef-muted'
                        }`}
                      >
                        {idx === 0 && !isWorstMode
                          ? selectedPilotOp
                            ? `${Math.round((team.totalDps / globalCeilingDps) * 100)}% OF META #1`
                            : 'CEILING'
                          : `${metaPct}% OF #1`}
                      </span>
                    </div>

                    <div className="mt-2 h-1 w-full bg-ef-void">
                      <div
                        style={{ width: `${relPct}%` }}
                        className={`h-full transition-all duration-300 ${
                          isWorstMode
                            ? 'bg-ef-danger'
                            : idx === 0
                              ? 'bg-ef-yellow'
                              : active
                                ? 'bg-ef-cyan'
                                : 'bg-ef-border-hi'
                        }`}
                      />
                    </div>

                    <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                      {ordered4.map((m) => {
                        const isSquadPilot = m.operator.id === team.controlledId;
                        const el = ELEMENT_STYLES[m.operator.element];
                        const thumb = getOperatorIconUrl(m.operator.id);
                        return (
                          <div
                            key={m.operator.id}
                            className={`min-w-0 px-1.5 py-1.5 ${
                              isSquadPilot
                                ? isWorstMode
                                  ? 'border-t-2 border-ef-danger bg-ef-danger/10'
                                  : 'border-t-2 border-ef-yellow bg-ef-yellow/10'
                                : 'bg-ef-well/75'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt=""
                                  decoding="async"
                                  className="h-5 w-5 shrink-0 bg-ef-void object-cover object-top"
                                />
                              ) : (
                                <ElementIcon
                                  element={m.operator.element}
                                  size={10}
                                  className={el.text}
                                />
                              )}
                              {isSquadPilot ? (
                                <span
                                  className={`font-mono text-[8px] font-bold uppercase ${
                                    isWorstMode ? 'text-ef-danger' : 'text-ef-yellow'
                                  }`}
                                >
                                  PILOT
                                </span>
                              ) : (
                                <ElementIcon
                                  element={m.operator.element}
                                  size={10}
                                  className={el.text}
                                />
                              )}
                            </div>
                            <div
                              className={`mt-1 truncate font-display text-[10.5px] font-bold leading-tight tracking-tight ${
                                isSquadPilot
                                  ? isWorstMode
                                    ? 'text-ef-danger'
                                    : 'text-ef-yellow'
                                  : 'text-ef-ink'
                              }`}
                              title={m.operator.name}
                            >
                              {m.operator.name}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] uppercase text-ef-muted">
                      <span className="truncate">
                        PILOT <strong className="text-ef-ink">{pilotShare}%</strong> ·{' '}
                        {isWorstMode ? (
                          <strong className={combosTriggered <= 1 ? 'text-ef-danger' : 'text-ef-muted'}>
                            {combosTriggered}/4 COMBOS
                          </strong>
                        ) : pilotMember.gear.activeSuit ? (
                          `3PC ${pilotMember.gear.activeSuit.name}`
                        ) : (
                          'FLEX'
                        )}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        SP +{team.synergy.spGeneratedPerSec}/s
                        {team.synergy.hasSustain ? ' · SUSTAIN' : ''}
                      </span>
                    </div>
                  </button>
                );
              })}

              {displayedTeams.length > 5 && (
                <button
                  onClick={() => setShowAllSquads((v) => !v)}
                  className="hidden w-full items-center justify-center gap-1.5 border border-ef-border/70 bg-ef-well/70 py-2 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-muted transition hover:border-ef-yellow/60 hover:text-ef-yellow lg:flex"
                >
                  {showAllSquads ? (
                    <>
                      COLLAPSE TO TOP 5 <ChevronUp className="h-3.5 w-3.5" />
                    </>
                  ) : (
                    <>
                      SHOW ALL {displayedTeams.length} RANKED SQUADS{' '}
                      <ChevronDown className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* RIGHT DOSSIER (8/12) */}
          <div className="lg:col-span-8">
            {selectedTeam ? (
              <TeamDetail
                team={selectedTeam}
                settings={pureSettings}
                baselineDps={baselineDps}
                baselineLabel="Your Baseline"
                onSetAsBaseline={onPinTeamAsBaseline}
                onShareTeam={onShareTeam}
                shareCopied={shareCopied}
                onSelectPilot={onSelectPilotInOptimizer}
                onInspectKit={onInspectKit}
              />
            ) : (
              <div className="ef-frame border border-ef-border bg-ef-panel p-10 text-center font-mono text-xs uppercase text-ef-dim">
                NO SQUAD SELECTED.
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBMODE: 58,905-SQUAD META ANALYTICS */}
      {subMode === 'analytics' && analytics && (
        <div className="space-y-4">
          {/* 1. Bell Curve Histogram + Percentiles */}
          <section className="ef-frame border border-ef-border bg-ef-panel p-4">
            <SectionHeader
              index="01"
              title={`58,905-SQUAD DPS DISTRIBUTION (${preset === 'p5' ? 'ALL P5 MAX' : 'ALL P0 BASE'})`}
              right="235,620 FULL STAGE-2 BUILDS"
            />
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: 'WORST #58,905', val: analytics.bellCurve.min, cls: 'text-ef-danger' },
                { label: 'BOTTOM 10%', val: analytics.bellCurve.p10, cls: 'text-ef-muted' },
                { label: 'MEDIAN', val: analytics.bellCurve.median, cls: 'text-ef-ink' },
                { label: 'TOP 10%', val: analytics.bellCurve.p90, cls: 'text-ef-cyan' },
                { label: 'TOP 1% (#589)', val: analytics.bellCurve.p99, cls: 'text-ef-ok' },
                { label: 'CEILING #1', val: analytics.bellCurve.max, cls: 'text-ef-yellow' },
              ].map((stat) => (
                <div key={stat.label} className="border border-ef-border bg-ef-well/80 px-3 py-2">
                  <div className="font-mono text-[9.5px] uppercase text-ef-dim">{stat.label}</div>
                  <div className={`mt-0.5 font-mono text-base font-bold tabular-nums ${stat.cls}`}>
                    {formatDps(stat.val)}
                  </div>
                </div>
              ))}
            </div>

            {/* Clean CSS Bar Histogram */}
            <div className="mt-4 border border-ef-border/70 bg-ef-void/70 p-3">
              <div className="flex h-36 items-end gap-1">
                {analytics.bellCurve.histogram.map((bin) => {
                  const pct = (bin.count / maxHistCount) * 100;
                  const isExtremeLow = bin.max <= analytics.bellCurve.p05;
                  const isExtremeHigh = bin.min >= analytics.bellCurve.p95;
                  return (
                    <div
                      key={bin.min}
                      title={`${Math.round(bin.min / 1000)}k–${Math.round(bin.max / 1000)}k DPS: ${bin.count.toLocaleString()} squads`}
                      className="group relative flex h-full flex-1 flex-col justify-end"
                    >
                      <div
                        style={{ height: `${Math.max(bin.count > 0 ? 3 : 0, pct)}%` }}
                        className={`w-full transition-all ${
                          isExtremeHigh
                            ? 'bg-ef-yellow'
                            : isExtremeLow
                              ? 'bg-ef-danger/80'
                              : 'bg-ef-cyan/60 group-hover:bg-ef-cyan'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="mt-1.5 flex justify-between font-mono text-[9.5px] text-ef-dim">
                <span>{Math.round(analytics.bellCurve.histogram[0].min / 1000)}k DPS</span>
                <span>MEDIAN {Math.round(analytics.bellCurve.median / 1000)}k</span>
                <span>
                  {Math.round(
                    analytics.bellCurve.histogram[analytics.bellCurve.histogram.length - 1].max / 1000
                  )}
                  k DPS
                </span>
              </div>
            </div>
          </section>

          {/* 2. Best & Worst Duo Synergies (out of 630 pairs) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="ef-frame border border-ef-border bg-ef-panel p-4">
              <SectionHeader
                index="02"
                title="TOP 10 DUO SYNERGIES (630 PAIRS)"
                right="TRUE LIFT ABOVE AVG"
              />
              <div className="mt-3 space-y-1.5">
                {analytics.topDuos.slice(0, 10).map((d, idx) => (
                  <div
                    key={`${d.aId}-${d.bId}`}
                    className="flex items-center justify-between gap-2 border border-ef-border/60 bg-ef-well/75 px-3 py-2 font-mono text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-5 text-[10px] font-bold text-ef-yellow">
                        #{String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="truncate font-display font-bold text-ef-ink">
                        {d.aName} <span className="text-ef-yellow">+</span> {d.bName}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 tabular-nums">
                      <span className="hidden text-[10px] text-ef-muted sm:inline">
                        AVG {formatDps(d.pairAvgDps)}
                      </span>
                      <span className="bg-ef-ok/15 px-1.5 py-0.5 text-[10.5px] font-bold text-ef-ok">
                        +{formatDps(d.synergyLift)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="ef-frame border border-ef-border bg-ef-panel p-4">
              <SectionHeader
                index="03"
                title="WORST 10 ANTI-SYNERGY DUOS"
                right="MUTUAL SABOTAGE"
              />
              <div className="mt-3 space-y-1.5">
                {analytics.worstDuos.slice(0, 10).map((d, idx) => (
                  <div
                    key={`${d.aId}-${d.bId}`}
                    className="flex items-center justify-between gap-2 border border-ef-border/60 bg-ef-well/75 px-3 py-2 font-mono text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-5 text-[10px] font-bold text-ef-danger">
                        #{String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="truncate font-display font-bold text-ef-ink">
                        {d.aName} <span className="text-ef-danger">×</span> {d.bName}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 tabular-nums">
                      <span className="hidden text-[10px] text-ef-muted sm:inline">
                        AVG {formatDps(d.pairAvgDps)}
                      </span>
                      <span className="bg-ef-danger/15 px-1.5 py-0.5 text-[10.5px] font-bold text-ef-danger">
                        {formatDps(d.synergyLift)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* 3. True Mathematical 36-Operator Tier List */}
          <section className="ef-frame border border-ef-border bg-ef-panel p-4">
            <SectionHeader
              index="04"
              title="TRUE 36-OPERATOR MATHEMATICAL TIER LIST"
              right="ACROSS ALL 6,545 SQUADS EACH OP CAN JOIN"
            />
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse font-mono text-xs">
                <thead>
                  <tr className="border-b border-ef-border text-left text-[10px] uppercase text-ef-dim">
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-3">OPERATOR</th>
                    {(
                      [
                        { k: 'avgDps', label: 'AVG DPS' },
                        { k: 'bestDps', label: 'CEILING' },
                        { k: 'worstDps', label: 'FLOOR' },
                        { k: 'top100Count', label: 'TOP 100' },
                        { k: 'pilotPct', label: 'PILOT %' },
                      ] as const
                    ).map((col) => (
                      <th key={col.k} className="py-2 pr-3 text-right">
                        <button
                          onClick={() => setTierSort(col.k)}
                          className={`uppercase transition hover:text-ef-yellow ${
                            tierSort === col.k ? 'font-bold text-ef-yellow' : ''
                          }`}
                        >
                          {col.label} {tierSort === col.k ? '↓' : ''}
                        </button>
                      </th>
                    ))}
                    <th className="py-2 text-right">ACTIONS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ef-border/40">
                  {sortedOperatorStats.map((o, idx) => {
                    const opObj = OPERATORS_BY_ID.get(o.id);
                    const el = opObj ? ELEMENT_STYLES[opObj.element] : null;
                    const thumb = getOperatorIconUrl(o.id);
                    return (
                      <tr key={o.id} className="hover:bg-ef-elevated/40">
                        <td className="py-2 pr-2 font-bold tabular-nums text-ef-dim">
                          {String(idx + 1).padStart(2, '0')}
                        </td>
                        <td className="py-2 pr-3">
                          <div className="flex items-center gap-2">
                            {thumb && (
                              <img
                                src={thumb}
                                alt=""
                                decoding="async"
                                className="h-6 w-6 shrink-0 bg-ef-void object-cover object-top"
                              />
                            )}
                            <span className="font-display font-bold text-ef-ink">{o.name}</span>
                            <span className="text-[10px] text-ef-dim">{o.rarity}★</span>
                            {opObj && el && (
                              <ElementIcon element={opObj.element} size={11} className={el.text} />
                            )}
                          </div>
                        </td>
                        <td className="py-2 pr-3 text-right font-bold tabular-nums text-ef-ink">
                          {formatDps(o.avgDps)}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-ef-yellow">
                          {formatDps(o.bestDps)}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-ef-muted">
                          {formatDps(o.worstDps)}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-ef-ok">
                          {o.top100Count}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-ef-cyan">
                          {o.pilotPct.toFixed(1)}%
                        </td>
                        <td className="py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => {
                                setPilotFilterId(o.id);
                                setOpFilterMode('any');
                                setSubMode('best');
                                setSelectedTeamId('');
                              }}
                              className="border border-ef-cyan/50 bg-ef-cyan/10 px-1.5 py-0.5 text-[10px] font-bold text-ef-cyan hover:bg-ef-cyan hover:text-ef-void"
                            >
                              META TEAMS
                            </button>
                            <button
                              onClick={() => onInspectKit(o.id)}
                              className="inline-flex items-center gap-1 border border-ef-border bg-ef-well px-1.5 py-0.5 text-[10px] text-ef-muted hover:border-ef-yellow hover:text-ef-yellow"
                            >
                              <BookOpen className="h-2.5 w-2.5" /> KIT
                            </button>
                            <button
                              onClick={() => onSelectPilotInOptimizer(o.id)}
                              className="border border-ef-yellow/50 bg-ef-yellow/10 px-1.5 py-0.5 text-[10px] font-bold text-ef-yellow hover:bg-ef-yellow hover:text-ef-void"
                            >
                              BUILD →
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* OPERATOR FILTER MATRIX MODAL (PURE GLOBAL · ALL 36 OPS) */}
      <PilotSelectorModal
        open={pilotModalOpen}
        selectedId={pilotFilterId}
        rosterMode="all"
        ownedOperators={ALL_OP_IDS}
        operatorPotentials={{}}
        title="FILTER META BY OPERATOR"
        hidePotentials
        allowClear={{
          label: 'ALL 36 OPS (GLOBAL)',
          onClear: () => {
            setPilotFilterId('');
            setSelectedTeamId('');
          },
        }}
        onSelect={(opId) => {
          setPilotFilterId(opId);
          setSelectedTeamId('');
        }}
        onClose={() => setPilotModalOpen(false)}
      />
    </div>
  );
}

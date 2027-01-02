import { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  ArrowUpRight,
  BookOpen,
  Flame,
  Layers,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { GAME_DATA, OPERATORS_BY_ID, WEAPONS_BY_ID } from '../engine/optimizer';
import type {
  BaselineSquad,
  GearPieceRaw,
  MemberResult,
  OperatorInvestment,
  OperatorRaw,
  PotentialBreakpoint,
  UpgradeCategory,
  UpgradeEffortTier,
  UpgradeLadderResult,
  UpgradeRecommendation,
} from '../types';
import { ELEMENT_STYLES, formatDps, RARITY_COLORS } from './constants';
import { EssenceIcon, GearIcon, WeaponIcon } from './components/ItemIcon';
import { OperatorPlate } from './components/OperatorPlate';
import { SectionHeader } from './components/SectionHeader';
import { ElementIcon } from './icons/EndfieldIcons';

export interface UpgradeLadderViewProps {
  squadName: string;
  baseline: BaselineSquad;
  result: UpgradeLadderResult | null;
  isComputing: boolean;
  useAccountInvestment: boolean;
  hasSyncedInvestment: boolean;
  onToggleAccountInvestment?: (next: boolean) => void;
  onOpenSyncModal: () => void;
  onInspectKit?: (opId: string) => void;
  onApplySwapOperator?: (oldOpId: string | undefined, newOpId: string) => void;
  operatorInvestments?: Record<string, OperatorInvestment>;
  /** When true, omits the standalone top squad header strip (used inside merged 02 MY SQUAD) */
  embedded?: boolean;
}

type TierFilter = 'all' | UpgradeEffortTier;

const GEAR_PIECES_BY_ID = new Map<string, GearPieceRaw>(
  GAME_DATA.gearPieces.map((piece) => [piece.id, piece])
);

interface TierTheme {
  tier: UpgradeEffortTier;
  index: string;
  shortCode: string;
  filterLabel: string;
  title: string;
  subtitle: string;
  headerAccent: 'yellow' | 'muted' | 'cyan';
  leftBar: string;
  progressFill: string;
  badgeCls: string;
  filterActiveCls: string;
  gainTextCls: string;
  frameHoverCls: string;
}

const TIER_THEMES: Record<UpgradeEffortTier, TierTheme> = {
  free: {
    tier: 'free',
    index: '01',
    shortCode: 'T1',
    filterLabel: 'T1 · FREE SWAPS',
    title: 'T1 // FREE SWAPS & OWNED RE-EQUIPS',
    subtitle: '0 SANITY · INSTANT LOADOUT & ROSTER REASSIGNMENT',
    headerAccent: 'muted',
    leftBar: 'bg-ef-ok',
    progressFill: 'bg-ef-ok',
    badgeCls: 'bg-ef-ok/12 text-ef-ok',
    filterActiveCls: 'border-ef-ok bg-ef-ok/18 text-ef-ok shadow-[0_0_12px_rgba(44,229,155,0.14)]',
    gainTextCls: 'text-ef-ok',
    frameHoverCls: 'hover:border-ef-ok/45 hover:bg-ef-panel',
  },
  low: {
    tier: 'low',
    index: '02',
    shortCode: 'T2',
    filterLabel: 'T2 · LOW (SANITY)',
    title: 'T2 // LOW EFFORT · SANITY, ARTIFICE & ESSENCE',
    subtitle: 'FARMABLE SKILL RANKS · GEAR ARTIFICE · ESSENCE ETCHING',
    headerAccent: 'yellow',
    leftBar: 'bg-ef-yellow',
    progressFill: 'bg-ef-yellow',
    badgeCls: 'bg-ef-yellow/12 text-ef-yellow',
    filterActiveCls:
      'border-ef-yellow bg-ef-yellow/18 text-ef-yellow shadow-[0_0_12px_rgba(255,230,0,0.14)]',
    gainTextCls: 'text-ef-yellow',
    frameHoverCls: 'hover:border-ef-yellow/45 hover:bg-ef-panel',
  },
  medium: {
    tier: 'medium',
    index: '03',
    shortCode: 'T3',
    filterLabel: 'T3 · MEDIUM (BUILD BENCH)',
    title: 'T3 // MEDIUM EFFORT · BUILD OWNED BENCH',
    subtitle: 'RAISE UNBUILT OWNED OPERATORS & ARSENAL WEAPONS',
    headerAccent: 'cyan',
    leftBar: 'bg-ef-cyan',
    progressFill: 'bg-ef-cyan',
    badgeCls: 'bg-ef-cyan/12 text-ef-cyan',
    filterActiveCls:
      'border-ef-cyan bg-ef-cyan/18 text-ef-cyan shadow-[0_0_12px_rgba(56,189,248,0.14)]',
    gainTextCls: 'text-ef-cyan',
    frameHoverCls: 'hover:border-ef-cyan/45 hover:bg-ef-panel',
  },
  high: {
    tier: 'high',
    index: '04',
    shortCode: 'T4',
    filterLabel: 'T4 · HIGH (PULLS)',
    title: 'T4 // HIGH EFFORT · HEADHUNTING & ARSENAL PULLS',
    subtitle: 'UNOWNED 6★ OPERATORS · SIGNATURE WEAPONS · POTENTIALS',
    headerAccent: 'muted',
    leftBar: 'bg-rar-6',
    progressFill: 'bg-rar-6',
    badgeCls: 'bg-rar-6/14 text-rar-6',
    filterActiveCls:
      'border-rar-6 bg-rar-6/18 text-rar-6 shadow-[0_0_12px_rgba(255,122,47,0.16)]',
    gainTextCls: 'text-rar-6',
    frameHoverCls: 'hover:border-rar-6/45 hover:bg-ef-panel',
  },
};

const ORDERED_TIERS: UpgradeEffortTier[] = ['free', 'low', 'medium', 'high'];

const CATEGORY_LABELS: Record<UpgradeCategory, string> = {
  swap_op: 'ROSTER SWAP',
  swap_weapon: 'WEAPON SWAP',
  swap_gear: 'GEAR SET',
  artifice: 'ARTIFICE',
  essence: 'ESSENCE',
  level_skills: 'LV / SKILLS',
  build_owned: 'BENCH BUILD',
  pull_weapon: 'ARSENAL PULL',
  pull_op: 'HEADHUNT OP',
  pull_potential: 'POTENTIAL DUPE',
};

/**
 * Strips repeated "Energy Alluvium: " prefixes and compacts long "/" domain lists
 * to the top 3 + "(+N more)" while preserving the full raw string for tooltips.
 */
function formatConciseDetail(detail: string): string {
  const viaMatch = detail.match(/^(.*?)\s+via\s+(.+)$/i);
  if (viaMatch) {
    const [, prefix, rhs] = viaMatch;
    const isAlluvium = /Energy Alluvium:/i.test(rhs);
    if (isAlluvium || rhs.includes(' / ')) {
      const parts = rhs
        .split(/\s*\/\s*/)
        .map((part) => part.replace(/^Energy Alluvium:\s*/i, '').trim())
        .filter(Boolean);
      if (parts.length > 0) {
        const shown =
          parts.length > 3
            ? `${parts.slice(0, 3).join(', ')} (+${parts.length - 3} more)`
            : parts.join(', ');
        return `${prefix.trim()} · ${isAlluvium ? 'Alluvium: ' : ''}${shown}`;
      }
    }
  }

  if (/Energy Alluvium:/i.test(detail)) {
    const parts = detail
      .split(/\s*\/\s*/)
      .map((part) => part.replace(/^Energy Alluvium:\s*/i, '').trim())
      .filter(Boolean);
    if (parts.length > 1) {
      const shown =
        parts.length > 3
          ? `${parts.slice(0, 3).join(', ')} (+${parts.length - 3} more)`
          : parts.join(', ');
      return `Alluvium: ${shown}`;
    }
    return detail.replace(/Energy Alluvium:\s*/gi, 'Alluvium: ');
  }

  return detail;
}

/**
 * Normalizes `dpsGainPct` regardless of whether upstream provides fractional (0.021)
 * or percentage-point (2.1) values, calibrated against `dpsGain / currentDps`.
 */
function resolveGainPct(rec: UpgradeRecommendation, currentDps: number): number {
  if (currentDps > 0 && rec.dpsGain > 0) {
    const exactPct = (rec.dpsGain / currentDps) * 100;
    const raw = rec.dpsGainPct;
    if (!Number.isFinite(raw) || raw === 0) return exactPct;
    const distAsPct = Math.abs(raw - exactPct);
    const distAsFrac = Math.abs(raw * 100 - exactPct);
    return distAsPct <= distAsFrac ? raw : raw * 100;
  }
  if (!Number.isFinite(rec.dpsGainPct)) return 0;
  return Math.abs(rec.dpsGainPct) <= 1 ? rec.dpsGainPct * 100 : rec.dpsGainPct;
}

/**
 * Reads cached synced operator investments from localStorage purely as a read-only
 * fallback when `operatorInvestments` prop is not passed directly.
 */
function readCachedOperatorInvestments(): Record<string, OperatorInvestment> {
  if (typeof window === 'undefined') return {};
  const candidateKeys = [
    'endfield-planner-state-v2',
    'endfield-account-sync-v1',
    'endfield-account-sync',
  ];
  for (const key of candidateKeys) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as {
        operatorInvestments?: Record<string, OperatorInvestment>;
        syncProfile?: { operatorInvestments?: Record<string, OperatorInvestment> };
      };
      if (parsed?.operatorInvestments && typeof parsed.operatorInvestments === 'object') {
        return parsed.operatorInvestments;
      }
      if (
        parsed?.syncProfile?.operatorInvestments &&
        typeof parsed.syncProfile.operatorInvestments === 'object'
      ) {
        return parsed.syncProfile.operatorInvestments;
      }
    } catch {
      // Ignore malformed storage entries
    }
  }
  return {};
}

function formatMemberInvestmentBadge(
  opId: string,
  useAccountInvestment: boolean,
  investments: Record<string, OperatorInvestment>,
  recommendations: UpgradeRecommendation[]
): { label: string; tone: 'maxed' | 'synced' | 'preset' } {
  const inv = investments[opId];
  if (useAccountInvestment && inv) {
    const sk = inv.skillLevels;
    const slots = inv.gearArtificeBySlot;
    const totalArt =
      (slots?.body ?? 0) +
      (slots?.gloves ?? 0) +
      (slots?.kit1 ?? 0) +
      (slots?.kit2 ?? 0);
    const isMaxed =
      inv.level >= 90 &&
      sk.basic >= 12 &&
      sk.battle >= 12 &&
      sk.combo >= 12 &&
      sk.ultimate >= 12 &&
      totalArt >= 12;
    const artLabel =
      totalArt >= 12 ? '3/3 ART' : totalArt === 0 ? '0/3 ART' : `${totalArt}/12 ART`;

    return {
      label: `LV${inv.level} · SK ${sk.basic}/${sk.battle}/${sk.combo}/${sk.ultimate} · ${artLabel}`,
      tone: isMaxed ? 'maxed' : 'synced',
    };
  }

  const hasSkillGap = recommendations.some(
    (r) => r.operatorId === opId && r.category === 'level_skills' && r.dpsGain > 0
  );
  const hasArtificeGap = recommendations.some(
    (r) => r.operatorId === opId && r.category === 'artifice' && r.dpsGain > 0
  );

  const lvPart = hasSkillGap ? 'LV80 · SK 9/9/9/9' : 'LV90 · SK 12/12/12/12';
  const artPart = hasArtificeGap ? '0/3 ART' : '3/3 ART';

  return {
    label: `${lvPart} · ${artPart}`,
    tone: !hasSkillGap && !hasArtificeGap && useAccountInvestment ? 'maxed' : 'preset',
  };
}

/**
 * Resolves `(oldOpId, newOpId)` for a `swap_op` recommendation so clicking
 * "APPLY SWAP" updates the active squad cleanly.
 */
function resolveSwapPair(
  rec: UpgradeRecommendation,
  activeSlotIds: string[]
): { oldOpId: string | undefined; newOpId: string } | null {
  if (rec.category !== 'swap_op') return null;
  const activeSet = new Set(activeSlotIds);
  const haystack = `${rec.id} ${rec.title} ${rec.detail}`.toLowerCase();

  if (rec.operatorId && !activeSet.has(rec.operatorId)) {
    const newOpId = rec.operatorId;
    let oldOpId: string | undefined;
    for (const slotId of activeSlotIds) {
      const slotOp = OPERATORS_BY_ID.get(slotId);
      if (
        rec.id.toLowerCase().includes(slotId.toLowerCase()) ||
        (slotOp && haystack.includes(slotOp.name.toLowerCase()))
      ) {
        oldOpId = slotId;
        break;
      }
    }
    return { oldOpId, newOpId };
  }

  if (rec.operatorId && activeSet.has(rec.operatorId)) {
    const oldOpId = rec.operatorId;
    for (const candidate of GAME_DATA.operators) {
      if (activeSet.has(candidate.id)) continue;
      if (
        rec.id.toLowerCase().includes(candidate.id.toLowerCase()) ||
        rec.title.toLowerCase().includes(candidate.name.toLowerCase())
      ) {
        return { oldOpId, newOpId: candidate.id };
      }
    }
  }

  return null;
}

function RecommendationVisual({ rec }: { rec: UpgradeRecommendation }) {
  const operator = rec.operatorId ? OPERATORS_BY_ID.get(rec.operatorId) : undefined;
  const weapon = rec.weaponId ? WEAPONS_BY_ID.get(rec.weaponId) : undefined;
  const gearPiece = rec.gearPieceId ? GEAR_PIECES_BY_ID.get(rec.gearPieceId) : undefined;

  if (rec.category === 'essence') {
    return (
      <div
        className="ef-chamfer-sm relative inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden border border-ef-yellow/50 bg-ef-void/90"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 80%, rgba(255, 230, 0, 0.22), transparent 72%)',
        }}
        title={weapon ? `${weapon.name} — Essence Etching` : 'Weapon Essence'}
      >
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[2px] bg-ef-yellow" />
        <EssenceIcon rarity={5} size={24} />
      </div>
    );
  }

  if ((rec.category === 'swap_gear' || rec.category === 'artifice') && gearPiece) {
    return <GearIcon piece={gearPiece} size="sm" isFlex={rec.category === 'artifice'} />;
  }

  if ((rec.category === 'swap_weapon' || rec.category === 'pull_weapon') && weapon) {
    return <WeaponIcon weapon={weapon} size="sm" />;
  }

  if (operator) {
    return (
      <OperatorPlate
        operator={operator}
        size="sm"
        unowned={rec.category === 'pull_op'}
      />
    );
  }

  if (weapon) {
    return <WeaponIcon weapon={weapon} size="sm" />;
  }

  if (gearPiece) {
    return <GearIcon piece={gearPiece} size="sm" />;
  }

  return (
    <div className="ef-chamfer-sm inline-flex h-10 w-10 shrink-0 items-center justify-center border border-ef-border-hi bg-ef-void font-mono text-[10px] font-bold text-ef-yellow">
      UPG
    </div>
  );
}

interface RecommendationCardProps {
  rec: UpgradeRecommendation;
  currentDps: number;
  maxGainInView: number;
  activeSlotIds: string[];
  onInspectKit?: (opId: string) => void;
  onApplySwapOperator?: (oldOpId: string | undefined, newOpId: string) => void;
}

function RecommendationCard({
  rec,
  currentDps,
  maxGainInView,
  activeSlotIds,
  onInspectKit,
  onApplySwapOperator,
}: RecommendationCardProps) {
  const theme = TIER_THEMES[rec.tier];
  const pct = resolveGainPct(rec, currentDps);
  const barWidthPct =
    maxGainInView > 0 ? Math.max(4, Math.min(100, (rec.dpsGain / maxGainInView) * 100)) : 0;

  const operator = rec.operatorId ? OPERATORS_BY_ID.get(rec.operatorId) : undefined;
  const weapon = rec.weaponId ? WEAPONS_BY_ID.get(rec.weaponId) : undefined;
  const gearPiece = rec.gearPieceId ? GEAR_PIECES_BY_ID.get(rec.gearPieceId) : undefined;
  const swapPair =
    onApplySwapOperator && rec.category === 'swap_op'
      ? resolveSwapPair(rec, activeSlotIds)
      : null;

  const showSubjectTag =
    operator &&
    (rec.category === 'swap_weapon' ||
      rec.category === 'pull_weapon' ||
      rec.category === 'swap_gear' ||
      rec.category === 'artifice' ||
      rec.category === 'essence');

  const secondaryItemName =
    weapon && rec.category === 'essence'
      ? weapon.name
      : gearPiece && rec.category !== 'swap_gear' && rec.category !== 'artifice'
        ? gearPiece.name
        : null;

  const conciseDetail = formatConciseDetail(rec.detail);

  return (
    <div
      className={`group relative overflow-hidden border border-ef-border/55 bg-ef-well/70 transition ${theme.frameHoverCls}`}
    >
      {/* Left 3px Color-Coded Tier Accent Bar */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 left-0 w-[3px] ${theme.leftBar}`}
      />

      <div className="flex flex-col gap-3.5 p-3.5 pl-4 sm:flex-row sm:items-center sm:justify-between">
        {/* Left: Visual Icon + Clean 2-Tag Meta + Title + Concise Detail */}
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <RecommendationVisual rec={rec} />

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10px]">
              <span
                className={`px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${theme.badgeCls}`}
              >
                {rec.effortLabel}
              </span>

              <span className="inline-flex flex-wrap items-center gap-1.5 uppercase tracking-wider text-ef-muted">
                <span>{CATEGORY_LABELS[rec.category]}</span>
                {showSubjectTag && operator && (
                  <>
                    <span className="text-ef-border-hi">·</span>
                    <span
                      className={`inline-flex items-center gap-1 normal-case font-semibold ${
                        ELEMENT_STYLES[operator.element].text
                      }`}
                    >
                      <ElementIcon element={operator.element} size={10} />
                      {operator.name}
                    </span>
                  </>
                )}
                {secondaryItemName && (
                  <>
                    <span className="text-ef-border-hi">·</span>
                    <span className="normal-case text-ef-dim">{secondaryItemName}</span>
                  </>
                )}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm font-bold uppercase tracking-wide text-ef-ink">
                {rec.title}
              </h3>

              {operator && onInspectKit && (
                <button
                  type="button"
                  onClick={() => onInspectKit(operator.id)}
                  title={`Inspect ${operator.name}'s kit`}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[9px] uppercase text-ef-dim transition hover:bg-ef-elevated hover:text-ef-yellow"
                >
                  <BookOpen className="h-2.5 w-2.5" aria-hidden="true" />
                  KIT
                </button>
              )}

              {swapPair && onApplySwapOperator && (
                <button
                  type="button"
                  onClick={() => onApplySwapOperator(swapPair.oldOpId, swapPair.newOpId)}
                  className="ef-chamfer-sm inline-flex items-center gap-1 bg-ef-ok/15 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-ef-ok transition hover:bg-ef-ok hover:text-ef-void"
                >
                  <ArrowRightLeft className="h-2.5 w-2.5" aria-hidden="true" />
                  APPLY SWAP
                </button>
              )}
            </div>

            <p
              title={rec.detail}
              className="mt-1 text-xs leading-relaxed text-ef-muted"
            >
              {conciseDetail}
            </p>
          </div>
        </div>

        {/* Right: Marginal +DPS (+%) & Normalized Impact Progress Bar */}
        <div className="flex shrink-0 flex-col justify-center border-t border-ef-border/50 pt-2.5 sm:w-52 sm:items-end sm:border-t-0 sm:pt-0">
          <div className="flex items-baseline justify-between gap-2 sm:justify-end">
            <span className={`font-mono text-base font-bold tabular-nums ${theme.gainTextCls}`}>
              +{formatDps(rec.dpsGain)} <span className="text-[11px] font-semibold">DPS</span>
            </span>
            <span
              className={`px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${theme.badgeCls}`}
            >
              +{pct.toFixed(1)}%
            </span>
          </div>

          {/* Normalized Impact Bar */}
          <div
            className="mt-1.5 h-1.5 w-full overflow-hidden bg-ef-void/90"
            title={`Relative impact: ${Math.round(barWidthPct)}% of top visible upgrade`}
          >
            <div
              className={`h-full transition-all duration-300 ${theme.progressFill}`}
              style={{ width: `${barWidthPct}%` }}
            />
          </div>

          <div className="mt-1.5 flex w-full items-center justify-between font-mono text-[10px] tabular-nums text-ef-dim sm:justify-end sm:gap-1.5">
            <span>PROJECTED</span>
            <span className="text-ef-muted">→ {formatDps(rec.newTotalDps)} DPS</span>
          </div>
        </div>
      </div>
    </div>
  );
}

interface PotentialBreakpointCardProps {
  bp: PotentialBreakpoint;
  member: MemberResult | undefined;
  isPilot: boolean;
  onInspectKit?: (opId: string) => void;
}

function PotentialBreakpointCard({
  bp,
  member,
  isPilot,
  onInspectKit,
}: PotentialBreakpointCardProps) {
  const operator: OperatorRaw | undefined =
    member?.operator ?? OPERATORS_BY_ID.get(bp.operatorId);
  const baseDps = bp.dpsByPot[0] || 0;
  const maxPotDps = bp.dpsByPot[5] || baseDps;
  const totalSpan = Math.max(0, maxPotDps - baseDps);
  const totalPct = baseDps > 0 ? (totalSpan / baseDps) * 100 : 0;

  // Compute marginal jump for each step P1..P5 and locate the single biggest spike
  let peakPot = -1;
  let peakMarginalDps = 0;
  const steps = ([0, 1, 2, 3, 4, 5] as const).map((pot) => {
    const dps = bp.dpsByPot[pot] ?? baseDps;
    const prevDps = pot === 0 ? dps : (bp.dpsByPot[pot - 1] ?? baseDps);
    const marginalDps = pot === 0 ? 0 : Math.max(0, dps - prevDps);
    const marginalPct = pot === 0 || prevDps <= 0 ? 0 : (marginalDps / prevDps) * 100;
    const prevCumDps = pot === 0 ? 0 : Math.max(0, prevDps - baseDps);

    if (pot >= 1 && marginalDps > peakMarginalDps + 0.5) {
      peakMarginalDps = marginalDps;
      peakPot = pot;
    }

    const potMeta = operator?.potentials.find((p) => p.level === pot);
    return {
      pot,
      dps,
      marginalDps,
      marginalPct,
      prevCumDps,
      potMeta,
    };
  });

  const elStyle = operator ? ELEMENT_STYLES[operator.element] : null;

  return (
    <div className="ef-frame flex flex-col justify-between border border-ef-border bg-ef-panel p-3.5">
      <div>
        {/* Operator Header */}
        <div className="flex items-start justify-between gap-2 border-b border-ef-border pb-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {operator && (
              <OperatorPlate operator={operator} size="sm" isPilot={isPilot} />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1">
                {isPilot && (
                  <span className="ef-chamfer-sm bg-ef-yellow px-1.5 py-0.2 font-mono text-[9px] font-bold uppercase text-ef-void">
                    PILOT
                  </span>
                )}
                <span className="border border-ef-yellow/60 bg-ef-yellow/15 px-1.5 py-0.2 font-mono text-[9px] font-bold text-ef-yellow">
                  CURRENT P{bp.currentPot}
                </span>
                {elStyle && operator && (
                  <span className={`inline-flex items-center ${elStyle.text}`}>
                    <ElementIcon element={operator.element} size={11} />
                  </span>
                )}
              </div>

              <div className="mt-0.5 flex items-center gap-1.5">
                <h3 className="truncate font-display text-sm font-bold uppercase tracking-wide text-ef-ink">
                  {bp.operatorName}
                </h3>
                {operator && onInspectKit && (
                  <button
                    type="button"
                    onClick={() => onInspectKit(operator.id)}
                    title={`Inspect ${bp.operatorName}'s potentials & kit`}
                    className="text-ef-dim transition hover:text-ef-yellow"
                  >
                    <BookOpen className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <div className="font-mono text-[9px] uppercase tracking-wider text-ef-dim">
              P0 → P5 SPAN
            </div>
            <div className="font-mono text-xs font-bold tabular-nums text-ef-cyan">
              {totalSpan > 0.5 ? `+${formatDps(totalSpan)} (+${totalPct.toFixed(1)}%)` : 'UTILITY'}
            </div>
          </div>
        </div>

        {/* P0 -> P5 Horizontal Mono Bars */}
        <div className="mt-2.5 space-y-1.5">
          {steps.map(({ pot, dps, marginalDps, marginalPct, prevCumDps, potMeta }) => {
            const isCurrent = pot === bp.currentPot;
            const isPeak = pot === peakPot && peakMarginalDps > 0.5;
            const isUnlocked = pot <= bp.currentPot;

            const prevWidthPct =
              totalSpan > 0.5 ? Math.min(100, (prevCumDps / totalSpan) * 100) : 0;
            const stepWidthPct =
              totalSpan > 0.5
                ? Math.min(100 - prevWidthPct, (marginalDps / totalSpan) * 100)
                : 0;

            const tooltip =
              pot === 0
                ? `P0 Base Squad Output: ${formatDps(dps)} DPS`
                : `${potMeta ? `P${pot} ${potMeta.name}: ` : `P${pot}: `}+${formatDps(
                    marginalDps
                  )} DPS (+${marginalPct.toFixed(2)}%) → ${formatDps(dps)} DPS`;

            return (
              <div
                key={pot}
                title={tooltip}
                className={`border px-2 py-1.5 transition ${
                  isCurrent
                    ? 'border-ef-yellow/75 bg-ef-yellow/10 shadow-[0_0_10px_rgba(255,230,0,0.08)]'
                    : isPeak
                      ? 'border-rar-6/45 bg-rar-6/7'
                      : 'border-ef-border/80 bg-ef-well/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`font-mono text-[11px] font-bold ${
                        isCurrent
                          ? 'text-ef-yellow'
                          : isPeak
                            ? 'text-rar-6'
                            : isUnlocked
                              ? 'text-ef-ink'
                              : 'text-ef-muted'
                      }`}
                    >
                      P{pot}
                    </span>

                    {isCurrent && (
                      <span className="ef-chamfer-sm bg-ef-yellow px-1.5 py-0.2 font-mono text-[8px] font-bold uppercase tracking-wider text-ef-void">
                        CURRENT
                      </span>
                    )}

                    {isPeak && (
                      <span className="border border-rar-6/70 bg-rar-6/20 px-1.5 py-0.2 font-mono text-[8px] font-bold uppercase tracking-wider text-rar-6">
                        PEAK SPIKE
                      </span>
                    )}

                    {potMeta && !isCurrent && !isPeak && (
                      <span className="hidden truncate font-mono text-[9px] text-ef-dim sm:inline">
                        {potMeta.name}
                      </span>
                    )}
                  </div>

                  <div className="shrink-0 font-mono text-[10px] tabular-nums">
                    {pot === 0 ? (
                      <span className="text-ef-muted">BASE · {formatDps(dps)}</span>
                    ) : marginalDps > 0.5 ? (
                      <span
                        className={`font-bold ${
                          isCurrent
                            ? 'text-ef-yellow'
                            : isPeak
                              ? 'text-rar-6'
                              : isUnlocked
                                ? 'text-ef-ok/85'
                                : 'text-ef-cyan'
                        }`}
                      >
                        +{formatDps(marginalDps)}{' '}
                        <span className="text-[9px] font-semibold">
                          (+{marginalPct.toFixed(1)}%)
                        </span>
                      </span>
                    ) : (
                      <span className="text-ef-dim">+0 (+0.0%)</span>
                    )}
                  </div>
                </div>

                {/* 2-Segment Stacked Mono Progress Bar (Prior Cumulative + This Dupe's Marginal Spike) */}
                <div className="mt-1 flex h-1.5 w-full overflow-hidden border border-ef-border bg-ef-void">
                  {pot === 0 ? (
                    <div className="h-full w-[8%] bg-ef-border-hi" />
                  ) : (
                    <>
                      {prevWidthPct > 0 && (
                        <div
                          className="h-full bg-ef-border-hi/80"
                          style={{ width: `${prevWidthPct}%` }}
                        />
                      )}
                      {stepWidthPct > 0 && (
                        <div
                          className={`h-full ${
                            isCurrent
                              ? 'bg-ef-yellow'
                              : isPeak
                                ? 'bg-rar-6'
                                : isUnlocked
                                  ? 'bg-ef-ok'
                                  : 'bg-ef-cyan'
                          }`}
                          style={{ width: `${Math.max(2, stepWidthPct)}%` }}
                        />
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer Micro Summary */}
      <div className="mt-2.5 flex items-center justify-between border-t border-ef-border/70 pt-2 font-mono text-[10px] text-ef-dim">
        <span>P5 CEILING: {formatDps(maxPotDps)} DPS</span>
        {peakPot > 0 ? (
          <span className="font-semibold text-rar-6">BEST DUPE: P{peakPot}</span>
        ) : (
          <span>NON-DPS POTS</span>
        )}
      </div>
    </div>
  );
}

export function UpgradeLadderView({
  squadName,
  baseline,
  result,
  isComputing,
  useAccountInvestment,
  hasSyncedInvestment,
  onToggleAccountInvestment,
  onOpenSyncModal,
  onInspectKit,
  onApplySwapOperator,
  operatorInvestments,
  embedded = false,
}: UpgradeLadderViewProps) {
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');

  const activeSlotIds = useMemo(
    () => [baseline.controlledId, ...baseline.teammateIds].filter(Boolean),
    [baseline.controlledId, baseline.teammateIds]
  );

  const resolvedInvestments = useMemo(() => {
    if (operatorInvestments && Object.keys(operatorInvestments).length > 0) {
      return operatorInvestments;
    }
    return readCachedOperatorInvestments();
  }, [operatorInvestments, hasSyncedInvestment, useAccountInvestment]);

  const recommendations = useMemo(() => {
    if (!result) return [];
    return [...result.recommendations]
      .filter((r) => r.dpsGain > 0)
      .sort((a, b) => b.dpsGain - a.dpsGain);
  }, [result]);

  const recsByTier = useMemo(() => {
    const grouped: Record<UpgradeEffortTier, UpgradeRecommendation[]> = {
      free: [],
      low: [],
      medium: [],
      high: [],
    };
    for (const rec of recommendations) {
      grouped[rec.tier].push(rec);
    }
    return grouped;
  }, [recommendations]);

  const visibleTiers = useMemo<UpgradeEffortTier[]>(
    () => (tierFilter === 'all' ? ORDERED_TIERS : [tierFilter]),
    [tierFilter]
  );

  const maxGainInView = useMemo(() => {
    const pool =
      tierFilter === 'all' ? recommendations : recsByTier[tierFilter];
    if (!pool.length) return 1;
    return Math.max(...pool.map((r) => r.dpsGain), 1);
  }, [tierFilter, recommendations, recsByTier]);

  // Spotlight 01: Best Easy Win across T1 (Free) & T2 (Low Sanity) — 0 Pulls
  const bestEasyWin = useMemo(() => {
    const easy = [...recsByTier.free, ...recsByTier.low].sort(
      (a, b) => b.dpsGain - a.dpsGain
    );
    return easy[0] ?? null;
  }, [recsByTier]);

  // Spotlight 02: Reality Check — Top T2 Sanity (fallback T1) vs Top T4 Gacha Pull
  const topSanityRec = useMemo(
    () => recsByTier.low[0] ?? recsByTier.free[0] ?? null,
    [recsByTier]
  );
  const topGachaRec = useMemo(() => recsByTier.high[0] ?? null, [recsByTier]);

  const currentDps = result?.currentDps ?? 0;

  // Active 4 Squad Members ordered Pilot -> Teammates
  const squadStripItems = useMemo(() => {
    const memberMap = new Map<string, MemberResult>(
      (result?.currentTeam.members ?? []).map((m) => [m.operator.id, m])
    );
    return activeSlotIds
      .map((opId, idx) => {
        const member = memberMap.get(opId);
        const operator = member?.operator ?? OPERATORS_BY_ID.get(opId);
        if (!operator) return null;
        return {
          opId,
          operator,
          member,
          isPilot: member ? member.isControlled : idx === 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [activeSlotIds, result]);

  const orderedBreakpoints = useMemo(() => {
    if (!result?.potentialBreakpoints?.length) return [];
    const orderIndex = new Map(activeSlotIds.map((id, i) => [id, i]));
    return [...result.potentialBreakpoints].sort(
      (a, b) =>
        (orderIndex.get(a.operatorId) ?? 99) - (orderIndex.get(b.operatorId) ?? 99)
    );
  }, [result, activeSlotIds]);

  const easySwapPair =
    bestEasyWin && onApplySwapOperator
      ? resolveSwapPair(bestEasyWin, activeSlotIds)
      : null;

  return (
    <div className="space-y-4">
      {/* =====================================================================
          TOP TELEMETRY HEADER & ACTIVE 4-OPERATOR SQUAD STRIP (standalone only)
         ===================================================================== */}
      {!embedded && (
      <section className="ef-frame relative overflow-hidden border border-ef-border bg-ef-panel p-4">
        {isComputing && (
          <div
            aria-hidden="true"
            className="ef-scanline pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-ef-yellow/25"
          />
        )}

        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-start lg:justify-between">
          {/* Left: Advisor Title + Telemetry Status */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em]">
              <span className="font-bold text-ef-yellow">
                [ // 04 · DPS-PER-EFFORT UPGRADE ADVISOR ]
              </span>
              {result && (
                <span className="border border-ef-border bg-ef-well px-1.5 py-0.5 text-ef-muted">
                  {recommendations.length} UPGRADES · {Math.max(1, Math.round(result.elapsedMs))}MS
                </span>
              )}
              {isComputing && (
                <span className="inline-flex items-center gap-1.5 border border-ef-yellow/40 bg-ef-yellow/10 px-1.5 py-0.5 font-bold text-ef-yellow">
                  <span className="ef-pulse-beacon h-1.5 w-1.5 bg-ef-yellow" />
                  COMPUTING DELTAS
                </span>
              )}
            </div>

            <h2 className="mt-1 truncate font-display text-lg font-bold uppercase tracking-wide text-ef-ink sm:text-xl">
              {squadName || 'ACTIVE BENCHMARK SQUAD'}
            </h2>
            <p className="mt-0.5 text-xs text-ef-muted">
              Marginal team DPS gain ranked by real resource effort — from 0-sanity re-equips &
              artifice to 80-pull headhunting banners.
            </p>
          </div>

          {/* Right: Total Squad DPS Readout + Investment Reality Toggle + Sync CTA */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center lg:justify-end">
            {/* Current Total Squad DPS */}
            <div className="border border-ef-border-hi bg-ef-void/90 px-3.5 py-2 sm:text-right">
              <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-ef-muted">
                CURRENT SQUAD DPS
              </div>
              <div className="font-mono text-2xl font-bold leading-tight tabular-nums text-ef-yellow">
                {result ? formatDps(result.currentDps) : '—'}
              </div>
            </div>

            {/* Account Reality vs Uniform Preset Toggle + Sync UID/SKPORT CTA */}
            <div className="flex flex-col gap-1.5">
              <div
                role="group"
                aria-label="Investment baseline mode"
                className="inline-flex items-center border border-ef-border-hi bg-ef-void p-0.5"
              >
                <button
                  type="button"
                  onClick={() => onToggleAccountInvestment?.(true)}
                  className={`flex-1 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition sm:flex-initial ${
                    useAccountInvestment
                      ? 'ef-chamfer-sm bg-ef-yellow text-ef-void'
                      : 'text-ef-muted hover:bg-ef-elevated hover:text-ef-ink'
                  }`}
                >
                  ACCOUNT REALITY
                </button>
                <button
                  type="button"
                  onClick={() => onToggleAccountInvestment?.(false)}
                  className={`flex-1 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition sm:flex-initial ${
                    !useAccountInvestment
                      ? 'ef-chamfer-sm bg-ef-cyan text-ef-void'
                      : 'text-ef-muted hover:bg-ef-elevated hover:text-ef-ink'
                  }`}
                >
                  UNIFORM PRESET
                </button>
              </div>

              {!hasSyncedInvestment ? (
                <button
                  type="button"
                  onClick={onOpenSyncModal}
                  className="ef-chamfer-sm inline-flex items-center justify-center gap-1.5 border border-ef-cyan/70 bg-ef-cyan/15 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-cyan transition hover:bg-ef-cyan hover:text-ef-void"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  SYNC UID / SKPORT
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenSyncModal}
                  className="inline-flex items-center justify-center gap-1.5 border border-ef-border bg-ef-well px-2.5 py-1 font-mono text-[9px] uppercase tracking-wider text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
                >
                  <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
                  REFRESH UID / SKPORT SYNC
                </button>
              )}
            </div>
          </div>
        </div>

        {useAccountInvestment && !hasSyncedInvestment && (
          <div className="mt-3 flex flex-col gap-2 border border-ef-cyan/40 bg-ef-cyan/8 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="font-mono text-[11px] text-ef-cyan">
              ACCOUNT REALITY ACTIVE — Sync your UID or SKPORT profile to evaluate exact operator
              levels, skill ranks (1–12), essence ranks & gear artifice.
            </span>
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="ef-chamfer-sm shrink-0 bg-ef-cyan px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-void transition hover:brightness-110"
            >
              OPEN SYNC TERMINAL →
            </button>
          </div>
        )}

        {/* Active 4-Member Squad Strip */}
        <div className="mt-3.5 grid grid-cols-1 gap-2.5 border-t border-ef-border pt-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {squadStripItems.map(({ opId, operator, member, isPilot }) => {
            const elStyle = ELEMENT_STYLES[operator.element];
            const sharePct =
              member && currentDps > 0 ? (member.dps.total / currentDps) * 100 : null;
            const invBadge = formatMemberInvestmentBadge(
              opId,
              useAccountInvestment,
              resolvedInvestments,
              recommendations
            );

            const badgeToneCls =
              invBadge.tone === 'maxed'
                ? 'border-ef-ok/40 bg-ef-ok/10 text-ef-ok'
                : invBadge.tone === 'synced'
                  ? 'border-ef-yellow/45 bg-ef-yellow/10 text-ef-yellow'
                  : 'border-ef-border bg-ef-void/80 text-ef-muted';

            return (
              <div
                key={opId}
                className="flex flex-col justify-between border border-ef-border bg-ef-well/90 p-2.5 transition hover:border-ef-border-hi"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <OperatorPlate operator={operator} size="sm" isPilot={isPilot} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`px-1.5 py-0.2 font-mono text-[9px] font-bold uppercase ${
                            isPilot
                              ? 'ef-chamfer-sm bg-ef-yellow text-ef-void'
                              : 'border border-ef-border bg-ef-void text-ef-muted'
                          }`}
                        >
                          {isPilot ? 'PILOT' : 'AI'}
                        </span>
                        {member && (
                          <span
                            className={`px-1 py-0.2 font-mono text-[9px] font-bold ${
                              member.potential > 0
                                ? 'border border-ef-yellow/50 bg-ef-yellow/15 text-ef-yellow'
                                : 'border border-ef-border bg-ef-void text-ef-muted'
                            }`}
                          >
                            P{member.potential}
                          </span>
                        )}
                        <span className={`inline-flex items-center ${elStyle.text}`}>
                          <ElementIcon element={operator.element} size={10} />
                        </span>
                        <span
                          className={`font-mono text-[9px] font-bold ${
                            RARITY_COLORS[operator.rarity] ?? 'text-ef-muted'
                          }`}
                        >
                          {operator.rarity}★
                        </span>
                      </div>

                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="truncate font-display text-sm font-bold uppercase tracking-wide text-ef-ink">
                          {operator.name}
                        </span>
                        {onInspectKit && (
                          <button
                            type="button"
                            onClick={() => onInspectKit(opId)}
                            title={`Inspect ${operator.name}'s kit`}
                            className="text-ef-dim transition hover:text-ef-yellow"
                          >
                            <BookOpen className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {member && (
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-xs font-bold tabular-nums text-ef-ink">
                        {formatDps(member.dps.total)}
                      </div>
                      {sharePct !== null && (
                        <div className="font-mono text-[9px] font-semibold tabular-nums text-ef-yellow">
                          {sharePct.toFixed(1)}%
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Synced / Preset Investment Badge + Weapon Micro Strip */}
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-ef-border/70 pt-2">
                  <span
                    className={`shrink-0 whitespace-nowrap border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider tabular-nums ${badgeToneCls}`}
                  >
                    {invBadge.label}
                  </span>

                  {member && (
                    <span
                      title={member.weapon.name}
                      className="min-w-0 truncate text-right font-mono text-[9px] text-ef-muted"
                    >
                      {member.weapon.name}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      )}

      {/* =====================================================================
          2 SPOTLIGHT COMPARISON CALLOUT CARDS
         ===================================================================== */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {/* SPOTLIGHT 01: BEST EASY WIN (T1/T2 — 0 PULLS) */}
        <div className="ef-frame relative flex flex-col justify-between border border-ef-ok/45 bg-ef-panel p-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ef-border pb-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.11em] text-ef-ok">
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                <span>BEST EASY WIN (T1/T2 — 0 PULLS)</span>
              </div>
              {bestEasyWin && (
                <span
                  className={`px-2 py-0.5 font-mono text-[9px] font-bold uppercase ${
                    TIER_THEMES[bestEasyWin.tier].badgeCls
                  }`}
                >
                  {TIER_THEMES[bestEasyWin.tier].shortCode} · {bestEasyWin.effortLabel}
                </span>
              )}
            </div>

            {bestEasyWin ? (
              <div className="mt-3.5 flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <RecommendationVisual rec={bestEasyWin} />
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-bold uppercase tracking-wide text-ef-ink">
                      {bestEasyWin.title}
                    </h3>
                    <p
                      title={bestEasyWin.detail}
                      className="mt-1 text-xs leading-relaxed text-ef-muted"
                    >
                      {formatConciseDetail(bestEasyWin.detail)}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 border-t border-ef-border/70 pt-2 sm:border-t-0 sm:pt-0 sm:text-right">
                  <div className="font-mono text-xl font-bold tabular-nums text-ef-ok">
                    +{formatDps(bestEasyWin.dpsGain)} DPS
                  </div>
                  <div className="font-mono text-xs font-bold tabular-nums text-ef-yellow">
                    +{resolveGainPct(bestEasyWin, currentDps).toFixed(1)}% TEAM OUTPUT
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex items-center gap-2.5 border border-dashed border-ef-border bg-ef-well/60 p-3 font-mono text-xs text-ef-muted">
                <ShieldCheck className="h-4 w-4 shrink-0 text-ef-ok" aria-hidden="true" />
                <span>
                  {isComputing
                    ? 'Scanning owned swaps, skill levels, artifice & essences...'
                    : 'All T1 free swaps & T2 sanity upgrades are already maxed on this squad.'}
                </span>
              </div>
            )}
          </div>

          {bestEasyWin && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ef-border/70 pt-2.5 font-mono text-[10px]">
              <span className="text-ef-muted">
                HIGHEST ROI ZERO-GACHA ACTION · NEW TOTAL{' '}
                <strong className="text-ef-ink">{formatDps(bestEasyWin.newTotalDps)} DPS</strong>
              </span>
              {easySwapPair && onApplySwapOperator && (
                <button
                  type="button"
                  onClick={() =>
                    onApplySwapOperator(easySwapPair.oldOpId, easySwapPair.newOpId)
                  }
                  className="ef-chamfer-sm inline-flex items-center gap-1 bg-ef-ok px-2.5 py-1 font-bold uppercase tracking-wider text-ef-void transition hover:brightness-110"
                >
                  APPLY SWAP NOW
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* SPOTLIGHT 02: REALITY CHECK VS. TOP GACHA PULL (T4) */}
        <div className="ef-frame relative flex flex-col justify-between border border-rar-6/40 bg-ef-panel p-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ef-border/60 pb-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.11em] text-rar-6">
                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                <span>REALITY CHECK VS. TOP GACHA PULL (T4)</span>
              </div>
              <span className="font-mono text-[9px] uppercase tracking-wider text-ef-dim">
                SANITY FARM VS. PULLS
              </span>
            </div>

            {(() => {
              const pairMax = Math.max(
                topSanityRec?.dpsGain ?? 0,
                topGachaRec?.dpsGain ?? 0,
                1
              );
              const sanityBar = topSanityRec
                ? Math.max(5, Math.round((topSanityRec.dpsGain / pairMax) * 100))
                : 0;
              const gachaBar = topGachaRec
                ? Math.max(5, Math.round((topGachaRec.dpsGain / pairMax) * 100))
                : 0;

              return (
                <div className="mt-3 space-y-2.5">
                  {/* Top Sanity / Free Route */}
                  <div className="bg-ef-well/75 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="shrink-0 bg-ef-yellow/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-ef-yellow">
                          {topSanityRec ? topSanityRec.effortLabel : '0 PULLS'}
                        </span>
                        <span
                          title={topSanityRec?.title}
                          className="min-w-0 truncate font-display text-xs font-bold uppercase text-ef-ink"
                        >
                          {topSanityRec ? topSanityRec.title : 'ALL SANITY UPGRADES COMPLETE'}
                        </span>
                      </div>
                      {topSanityRec && (
                        <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-ef-yellow">
                          +{formatDps(topSanityRec.dpsGain)} (+
                          {resolveGainPct(topSanityRec, currentDps).toFixed(1)}%)
                        </span>
                      )}
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden bg-ef-void/90">
                      <div
                        className="h-full bg-ef-yellow transition-all duration-300"
                        style={{ width: `${sanityBar}%` }}
                      />
                    </div>
                  </div>

                  {/* Top T4 Gacha Pull Route */}
                  <div className="bg-ef-well/75 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="shrink-0 bg-rar-6/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-rar-6">
                          {topGachaRec ? topGachaRec.effortLabel : 'T4 GACHA'}
                        </span>
                        <span
                          title={topGachaRec?.title}
                          className="min-w-0 truncate font-display text-xs font-bold uppercase text-ef-ink"
                        >
                          {topGachaRec ? topGachaRec.title : 'NO HIGHER GACHA UPGRADE FOUND'}
                        </span>
                      </div>
                      {topGachaRec && (
                        <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-rar-6">
                          +{formatDps(topGachaRec.dpsGain)} (+
                          {resolveGainPct(topGachaRec, currentDps).toFixed(1)}%)
                        </span>
                      )}
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden bg-ef-void/90">
                      <div
                        className="h-full bg-rar-6 transition-all duration-300"
                        style={{ width: `${gachaBar}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Tactical Verdict Strip */}
          <div className="mt-3 border-t border-ef-border/70 pt-2.5 font-mono text-[10px]">
            {topSanityRec && topGachaRec ? (
              topSanityRec.dpsGain >= topGachaRec.dpsGain ? (
                <span className="font-semibold text-ef-ok">
                  VERDICT // {topSanityRec.effortLabel.toUpperCase()} BEATS{' '}
                  {topGachaRec.effortLabel.toUpperCase()} BY +
                  {formatDps(topSanityRec.dpsGain - topGachaRec.dpsGain)} DPS — FARM BEFORE
                  PULLING.
                </span>
              ) : (
                <span className="text-ef-ink">
                  <strong className="text-ef-yellow">VERDICT //</strong>{' '}
                  {topSanityRec.effortLabel} captures{' '}
                  <strong className="text-ef-yellow">
                    {Math.round((topSanityRec.dpsGain / topGachaRec.dpsGain) * 100)}%
                  </strong>{' '}
                  of the top gacha pull&apos;s gain for{' '}
                  <strong className="text-ef-ok">0 pulls</strong>.
                </span>
              )
            ) : topGachaRec ? (
              <span className="text-ef-muted">
                VERDICT // Local sanity & free swaps maxed — remaining ceiling comes from bench
                builds or gacha banners.
              </span>
            ) : topSanityRec ? (
              <span className="text-ef-ok">
                VERDICT // Gacha ceiling reached — finish remaining sanity upgrades for peak output.
              </span>
            ) : (
              <span className="text-ef-dim">
                VERDICT // Squad operating at theoretical ceiling under current combat parameters.
              </span>
            )}
          </div>
        </div>
      </section>

      {/* =====================================================================
          INTERACTIVE TIER FILTER BAR
         ===================================================================== */}
      <div className="border border-ef-border bg-ef-panel px-3 py-2">
        <div className="ef-scroll-x flex items-center gap-1.5 py-0.5">
          <span className="mr-1 inline-flex shrink-0 items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-ef-dim">
            <Layers className="h-3 w-3 text-ef-yellow" aria-hidden="true" />
            FILTER:
          </span>

          <button
            type="button"
            onClick={() => setTierFilter('all')}
            className={`ef-chamfer-sm shrink-0 border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition ${
              tierFilter === 'all'
                ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                : 'border-ef-border-hi bg-ef-well text-ef-muted hover:border-ef-yellow/60 hover:text-ef-ink'
            }`}
          >
            ALL TIERS [{recommendations.length}]
          </button>

          {ORDERED_TIERS.map((tier) => {
            const theme = TIER_THEMES[tier];
            const count = recsByTier[tier].length;
            const active = tierFilter === tier;

            return (
              <button
                key={tier}
                type="button"
                onClick={() => setTierFilter(tier)}
                className={`ef-chamfer-sm relative shrink-0 border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition ${
                  active
                    ? theme.filterActiveCls
                    : 'border-ef-border-hi bg-ef-well text-ef-muted hover:border-ef-border-hi hover:bg-ef-elevated hover:text-ef-ink'
                }`}
              >
                {theme.filterLabel} [{count}]
              </button>
            );
          })}
        </div>
      </div>

      {/* =====================================================================
          4 EFFORT TIER SECTIONS (T1 FREE -> T2 LOW -> T3 MEDIUM -> T4 HIGH)
         ===================================================================== */}
      {!result && isComputing ? (
        <div className="ef-frame ef-scanline border border-ef-border bg-ef-panel p-6 text-center">
          <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest text-ef-yellow">
            <Sparkles className="h-4 w-4 animate-pulse" aria-hidden="true" />
            SIMULATING UPGRADE LADDER DELTAS IN BACKGROUND WORKER...
          </div>
          <p className="mt-1 font-mono text-[11px] text-ef-muted">
            Evaluating owned swaps, artifice tiers, weapon essences, skill breakpoints & banner
            pulls.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {visibleTiers.map((tier) => {
            const theme = TIER_THEMES[tier];
            const items = recsByTier[tier];

            if (items.length === 0 && tierFilter === 'all') {
              return (
                <div
                  key={tier}
                  className="flex flex-wrap items-center justify-between gap-2 border-y border-ef-border/50 bg-ef-well/55 px-3.5 py-2 font-mono text-[11px]"
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`h-2 w-2 shrink-0 ${theme.leftBar}`} />
                    <span className="font-bold uppercase tracking-wider text-ef-muted">
                      {theme.filterLabel}
                    </span>
                  </div>
                  <span className="font-semibold uppercase tracking-wider text-ef-ok">
                    ✓ ALREADY OPTIMIZED
                  </span>
                </div>
              );
            }

            return (
              <section key={tier} className="space-y-3">
                <SectionHeader
                  index={theme.index}
                  title={theme.title}
                  subtitle={theme.subtitle}
                  accent={theme.headerAccent}
                  right={
                    <span
                      className={`px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${theme.badgeCls}`}
                    >
                      {items.length} {items.length === 1 ? 'UPGRADE' : 'UPGRADES'}
                    </span>
                  }
                />

                {items.length > 0 ? (
                  <div className="space-y-2.5">
                    {items.map((rec) => (
                      <RecommendationCard
                        key={rec.id}
                        rec={rec}
                        currentDps={currentDps}
                        maxGainInView={maxGainInView}
                        activeSlotIds={activeSlotIds}
                        onInspectKit={onInspectKit}
                        onApplySwapOperator={onApplySwapOperator}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center justify-between border-y border-ef-border/50 bg-ef-well/55 px-3.5 py-2.5 font-mono text-[11px] text-ef-dim">
                    <span>{theme.filterLabel} — NO HIGHER-DPS ACTIONS IN THIS TIER</span>
                    <span className="font-semibold text-ef-ok">✓ ALREADY OPTIMIZED</span>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* =====================================================================
          05 // POTENTIAL BREAKPOINT MATRIX (P0 -> P5)
         ===================================================================== */}
      {orderedBreakpoints.length > 0 && (
        <section className="space-y-3 pt-2">
          <SectionHeader
            index="05"
            title="POTENTIAL BREAKPOINT MATRIX (P0 → P5)"
            subtitle="MARGINAL TEAM DPS GAIN PER DUPLICATE ACROSS ACTIVE SQUAD"
            accent="yellow"
            right={
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-ef-muted">
                <TrendingUp className="h-3 w-3 text-ef-yellow" aria-hidden="true" />
                MARGINAL DUPE ROI
              </span>
            }
          />

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {orderedBreakpoints.map((bp, idx) => {
              const member = result?.currentTeam.members.find(
                (m) => m.operator.id === bp.operatorId
              );
              const isPilot = member
                ? member.isControlled
                : bp.operatorId === baseline.controlledId || idx === 0;

              return (
                <PotentialBreakpointCard
                  key={bp.operatorId}
                  bp={bp}
                  member={member}
                  isPilot={isPilot}
                  onInspectKit={onInspectKit}
                />
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

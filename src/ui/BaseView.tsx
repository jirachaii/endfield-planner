import { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Heart,
  Layers,
  MapPin,
  Plus,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import {
  BASE_DATA,
  formatHoursMinutes,
  getOperatorActiveShipSkills,
  getOperatorBreakStage,
  optimizeDijiang,
  type DijiangRoomPlan,
  type DijiangShiftStats,
} from '../engine/dijiangOptimizer';
import {
  optimizeOutposts,
  type OutpostAssignment,
} from '../engine/outpostOptimizer';
import { GAME_DATA, OPERATORS_BY_ID } from '../engine/optimizer';
import type {
  DijiangPriorityPreset,
  DijiangSettings,
  DijiangShiftMode,
  DijiangSkillUnlockMode,
  GrowthTarget,
  MfgTarget,
  OperatorInvestment,
  OutpostSettings,
  ReceptionTarget,
} from '../types';
import { getOperatorIconUrl } from './assets';
import { SectionHeader } from './components/SectionHeader';

export type BaseSubView = 'dijiang' | 'outposts';

interface BaseViewProps {
  subView: BaseSubView;
  onChangeSubView: (next: BaseSubView) => void;
  dijiangSettings: DijiangSettings;
  onChangeDijiangSettings: (next: DijiangSettings) => void;
  outpostSettings: OutpostSettings;
  onChangeOutpostSettings: (next: OutpostSettings) => void;
  ownedOperators: string[];
  operatorInvestments: Record<string, OperatorInvestment>;
  onInspectOperator?: (opId: string) => void;
  fionaHighlightKey?: number;
}

const PRIORITY_PRESETS: Array<{
  id: DijiangPriorityPreset;
  label: string;
  desc: string;
}> = [
  { id: 'balanced', label: 'BALANCED', desc: 'Even weight across MFG, Growth & Clues' },
  { id: 'mfg', label: 'MAX EXP (MFG)', desc: 'Prioritize both Manufacturing Cabins' },
  { id: 'growth', label: 'MAX GROWTH', desc: 'Prioritize Growth Chamber mats' },
  { id: 'clues', label: 'MAX CLUES', desc: 'Prioritize Reception Room clues' },
];

const MFG_TARGETS: Array<{ id: MfgTarget; label: string }> = [
  { id: 'op_exp', label: 'Op EXP' },
  { id: 'wpn_exp', label: 'Wpn EXP' },
];

const GROWTH_TARGETS: Array<{ id: GrowthTarget; label: string }> = [
  { id: 'fungi', label: 'Fungi (Op)' },
  { id: 'plants', label: 'Plants (Skill)' },
  { id: 'minerals', label: 'Minerals (Wpn)' },
];

function ShiftColumn({
  title,
  windowLabel,
  hours,
  endMoodPct,
  shift,
  maxSlots,
  roomType,
  isPrimary,
  onInspectOperator,
}: {
  title: string;
  windowLabel: string;
  hours: number;
  endMoodPct: number;
  shift: DijiangShiftStats;
  maxSlots: number;
  roomType: DijiangRoomPlan['roomType'];
  isPrimary: boolean;
  onInspectOperator?: (opId: string) => void;
}) {
  return (
    <div
      className={`border p-2.5 ${
        isPrimary
          ? 'border-ef-cyan/40 bg-ef-well/90'
          : 'border-ef-border bg-ef-well/50'
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1 border-b border-ef-border/70 pb-1.5">
        <div className="flex items-center gap-1.5">
          <span
            className={`px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
              isPrimary
                ? 'bg-ef-cyan text-ef-void'
                : 'border border-ef-border-hi bg-ef-elevated text-ef-ink'
            }`}
          >
            {title}
          </span>
          <span className="font-mono text-[10.5px] font-semibold tabular-nums text-ef-ink">
            {windowLabel} ({hours}h)
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums">
          <span className="font-bold text-ef-yellow">
            {roomType === 'control_nexus'
              ? `+${Math.round(shift.moodRegenBonus * 100)}% REGEN`
              : `${shift.efficiencyPct}%`}
          </span>
          {shift.clueRateUpPct > 0 && (
            <span className="text-ef-ok">
              +{shift.clueRateUpPct}% CLUE {shift.clueRateUpIndex}
            </span>
          )}
        </div>
      </div>

      {shift.operatorDetails.length === 0 ? (
        <div className="flex min-h-[76px] items-center justify-center border border-dashed border-ef-border/70 px-2 py-3 text-center font-mono text-[10px] uppercase text-ef-muted">
          REST WINDOW · NO OPERATORS ASSIGNED
        </div>
      ) : (
        <div className="space-y-1.5">
          {shift.operatorDetails.map((op) => {
            const icon = getOperatorIconUrl(op.operatorId);
            return (
              <div
                key={op.operatorId}
                className="flex items-center gap-2 border border-ef-border/80 bg-ef-panel/90 px-2 py-1.5"
              >
                <button
                  type="button"
                  onClick={() => onInspectOperator?.(op.operatorId)}
                  className="relative h-8 w-8 shrink-0 overflow-hidden border border-ef-border-hi bg-ef-well transition hover:border-ef-yellow"
                  title={`Inspect ${op.name}`}
                >
                  {icon ? (
                    <img
                      src={icon}
                      alt={op.name}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center font-mono text-[10px] text-ef-muted">
                      {op.name.slice(0, 2)}
                    </span>
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-display text-xs font-bold uppercase tracking-wide text-ef-ink">
                      {op.name}
                    </span>
                    <span className="font-mono text-[9.5px] text-ef-muted">
                      E{op.breakStage}
                    </span>
                    {op.hasSyncedNodes && (
                      <span
                        title="Exact Dijiang skill-tree unlocks synced from Enka/SKPORT"
                        className="border border-ef-ok/50 bg-ef-ok/12 px-1 py-0.2 font-mono text-[8.5px] font-bold uppercase text-ef-ok"
                      >
                        SYNCED
                      </span>
                    )}
                    {op.isTrustLocked && (
                      <span className="inline-flex items-center gap-0.5 border border-ef-yellow/60 bg-ef-yellow/15 px-1 py-0.2 font-mono text-[9px] font-bold uppercase text-ef-yellow">
                        <Heart className="h-2.5 w-2.5" />
                        TRUST
                      </span>
                    )}
                  </div>
                  {op.matchingSkill ? (
                    <div className="truncate font-mono text-[10px] text-ef-ok">
                      {op.matchingSkill.name} ·{' '}
                      {op.matchingSkill.effectKind === 'mood_drop'
                        ? `-${Math.round(op.matchingSkill.value * 100)}% Mood Drop`
                        : op.matchingSkill.effectKind === 'mood_regen'
                          ? `+${Math.round(op.matchingSkill.value * 100)}% Mood Regen`
                          : op.matchingSkill.effectKind === 'clue_rate_up'
                            ? `+${Math.round(op.matchingSkill.value * 100)}% Clue ${op.matchingSkill.clueIndex}`
                            : `+${Math.round(op.matchingSkill.value * 100)}%`}
                    </div>
                  ) : (
                    <div className="truncate font-mono text-[10px] text-ef-muted">
                      {roomType === 'control_nexus'
                        ? op.isTrustLocked
                          ? 'Pinned for Trust gain'
                          : 'Passive Trust slot'
                        : 'Base +40% cabin output'}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {shift.operatorDetails.length < maxSlots && (
            <div className="font-mono text-[9.5px] uppercase text-ef-dim">
              {maxSlots - shift.operatorDetails.length} open slot
              {maxSlots - shift.operatorDetails.length > 1 ? 's' : ''} (roster cap)
            </div>
          )}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-ef-border/60 pt-1.5 font-mono text-[9.5px] text-ef-muted">
        <span>
          EST. WORK: <strong className="text-ef-ink">{formatHoursMinutes(shift.maxWorkHours)}</strong>
          {shift.moodDropReduction > 0 && (
            <span className="ml-1 text-ef-cyan">
              (-{Math.round(shift.moodDropReduction * 100)}% drop)
            </span>
          )}
        </span>
        <span>
          END MOOD:{' '}
          <strong className={endMoodPct <= 5 ? 'text-ef-yellow' : 'text-ef-ok'}>
            {Math.round(endMoodPct)}%
          </strong>
        </span>
      </div>
    </div>
  );
}

function CabinCard({
  room,
  shiftMode,
  onInspectOperator,
}: {
  room: DijiangRoomPlan;
  shiftMode: DijiangShiftMode;
  onInspectOperator?: (opId: string) => void;
}) {
  if (room.level <= 0) {
    return null;
  }

  const pctA = Math.max(0, Math.min(100, (room.shiftAHours / 24) * 100));
  const pctB = Math.max(0, 100 - pctA);

  return (
    <div className="ef-frame border border-ef-border bg-ef-panel p-3.5 sm:p-4">
      {/* Cabin Header */}
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2 border-b border-ef-border pb-2.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-ef-ink">
              {room.label}
            </h3>
            <span className="border border-ef-border-hi bg-ef-elevated px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-ef-muted">
              LV {room.level} · {room.maxSlots} SLOTS
            </span>
            <span className="border border-ef-yellow/40 bg-ef-yellow/10 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-ef-yellow">
              {room.targetLabel}
            </span>
          </div>
          <p className="mt-1 font-mono text-[10.5px] text-ef-muted">{room.scheduleNote}</p>
        </div>

        <div className="flex items-center gap-2">
          <div className="text-right">
            <div className="font-mono text-[9.5px] uppercase text-ef-muted">
              {room.roomType === 'control_nexus'
                ? '24H REGEN RATE'
                : shiftMode === 'single_shift_peak'
                  ? 'PEAK SHIFT A'
                  : '24H EFFECTIVE'}
            </div>
            <div className="font-display text-lg font-bold tabular-nums text-ef-yellow">
              {room.roomType === 'control_nexus'
                ? `${room.effective24hEfficiencyPct}%`
                : `${room.effective24hEfficiencyPct}%`}
            </div>
          </div>
          {shiftMode === 'two_shift_24h' && (
            <span
              className={`border px-2 py-1 font-mono text-[10px] font-bold uppercase ${
                room.isSustainable24h
                  ? 'border-ef-ok/50 bg-ef-ok/12 text-ef-ok'
                  : 'border-ef-danger/50 bg-ef-danger/12 text-ef-danger'
              }`}
            >
              {room.isSustainable24h ? '24/7 OK' : 'CHECK MOOD'}
            </span>
          )}
        </div>
      </div>

      {/* In-Game Work Scheduling 24h Auto-Rotate Slider Visual */}
      <div className="mb-3 border border-ef-border/80 bg-ef-well p-2.5">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
          <span className="inline-flex items-center gap-1 font-bold uppercase text-ef-muted">
            <Clock className="h-3 w-3 text-ef-cyan" />
            AUTO-ROTATE SCHEDULE (IN-GAME SLIDER)
          </span>
          <span className="tabular-nums text-ef-ink">
            <span className="font-bold text-ef-cyan">A: {room.shiftAWindow}</span>
            {shiftMode === 'two_shift_24h' && (
              <>
                {' '}
                · <span className="font-bold text-ef-ink">B: {room.shiftBWindow}</span>
              </>
            )}
          </span>
        </div>
        <div className="flex h-4 w-full overflow-hidden border border-ef-border-hi bg-ef-void">
          <div
            style={{ width: `${pctA}%` }}
            className="flex items-center justify-center bg-ef-cyan/85 font-mono text-[9.5px] font-bold text-ef-void"
          >
            {room.shiftAHours >= 4 ? `A · ${room.shiftAHours}H` : ''}
          </div>
          {pctB > 0 && (
            <div
              style={{ width: `${pctB}%` }}
              className="flex items-center justify-center bg-ef-paper/85 font-mono text-[9.5px] font-bold text-ef-void"
            >
              {room.shiftBHours >= 4
                ? `${shiftMode === 'two_shift_24h' ? 'B' : 'REST'} · ${room.shiftBHours}H`
                : ''}
            </div>
          )}
        </div>
        <div className="mt-1 flex justify-between font-mono text-[9px] tabular-nums text-ef-dim">
          <span>00:00</span>
          <span>06:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>24:00</span>
        </div>
      </div>

      {/* Shift A & Shift B Rosters */}
      <div
        className={`grid grid-cols-1 gap-2.5 ${
          shiftMode === 'two_shift_24h' ? 'md:grid-cols-2' : ''
        }`}
      >
        <ShiftColumn
          title="SHIFT A"
          windowLabel={room.shiftAWindow}
          hours={room.shiftAHours}
          endMoodPct={room.shiftAEndMoodPct}
          shift={room.shiftA}
          maxSlots={room.maxSlots}
          roomType={room.roomType}
          isPrimary
          onInspectOperator={onInspectOperator}
        />
        {shiftMode === 'two_shift_24h' && (
          <ShiftColumn
            title="SHIFT B"
            windowLabel={room.shiftBWindow}
            hours={room.shiftBHours}
            endMoodPct={room.shiftBEndMoodPct}
            shift={room.shiftB}
            maxSlots={room.maxSlots}
            roomType={room.roomType}
            isPrimary={false}
            onInspectOperator={onInspectOperator}
          />
        )}
      </div>
    </div>
  );
}

function OutpostCard({
  assignment,
  onToggleMaxed,
  onInspectOperator,
}: {
  assignment: OutpostAssignment;
  onToggleMaxed: (outpostId: string) => void;
  onInspectOperator?: (opId: string) => void;
}) {
  const { outpost, isMaxed, assigned, alternatives } = assignment;
  const icon = assigned ? getOperatorIconUrl(assigned.operatorId) : undefined;

  return (
    <div className="ef-frame flex flex-col border border-ef-border bg-ef-panel p-3.5">
      <div className="mb-2.5 flex items-start justify-between gap-2 border-b border-ef-border pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-ef-muted">
            <MapPin className="h-3 w-3 shrink-0 text-ef-cyan" />
            <span>{outpost.region}</span>
          </div>
          <h3 className="mt-0.5 truncate font-display text-sm font-bold uppercase tracking-wide text-ef-ink">
            {outpost.name}
          </h3>
        </div>
        <button
          type="button"
          onClick={() => onToggleMaxed(outpost.id)}
          className={`shrink-0 border px-2 py-1 font-mono text-[9.5px] font-bold uppercase transition ${
            isMaxed
              ? 'border-ef-ok/60 bg-ef-ok/15 text-ef-ok'
              : 'border-ef-border-hi bg-ef-well text-ef-muted hover:border-ef-yellow hover:text-ef-ink'
          }`}
          title="Mark this outpost as Max Level so Prosperity EXP slot is ignored in favor of Stock Bills & Order Speed"
        >
          {isMaxed ? '✓ MAXED LV' : 'LEVELING'}
        </button>
      </div>

      {/* Assigned Liaison */}
      {assigned ? (
        <div className="mb-3 flex items-center gap-2.5 border border-ef-yellow/40 bg-ef-well p-2.5">
          <button
            type="button"
            onClick={() => onInspectOperator?.(assigned.operatorId)}
            className="h-11 w-11 shrink-0 overflow-hidden border border-ef-yellow/60 bg-ef-panel"
          >
            {icon ? (
              <img
                src={icon}
                alt={assigned.operatorName}
                className="h-full w-full object-cover"
                loading="lazy"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center font-mono text-xs text-ef-muted">
                {assigned.operatorName.slice(0, 2)}
              </span>
            )}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-display text-sm font-bold uppercase text-ef-ink">
                {assigned.operatorName}
              </span>
              <span className="shrink-0 font-mono text-[10px] font-bold text-ef-yellow">
                {assigned.activeMatchedCount}/{assigned.slotMatches.filter((s) => !s.ignoredBecauseMaxed).length} MATCH
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-1 font-mono text-[9.5px]">
              {assigned.profitBonusPct > 0 && (
                <span className="border border-ef-yellow/50 bg-ef-yellow/12 px-1.5 py-0.5 font-bold text-ef-yellow">
                  +{assigned.profitBonusPct}% STOCK BILLS
                </span>
              )}
              {assigned.speedBonusPct > 0 && (
                <span className="border border-ef-cyan/50 bg-ef-cyan/12 px-1.5 py-0.5 font-bold text-ef-cyan">
                  +{assigned.speedBonusPct}% ORDER SPEED
                </span>
              )}
              {assigned.expBonusPct > 0 && !isMaxed && (
                <span className="border border-ef-ok/50 bg-ef-ok/12 px-1.5 py-0.5 font-bold text-ef-ok">
                  +{assigned.expBonusPct}% PROSPERITY
                </span>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="mb-3 border border-dashed border-ef-border p-3 text-center font-mono text-[10.5px] text-ef-muted">
          No operators available in current pool
        </div>
      )}

      {/* 3 Outpost Tag Requirement Slots */}
      <div className="space-y-1.5">
        {(assigned?.slotMatches ?? outpost.slots.map((slot) => ({
          slot,
          matched: false,
          matchedTagName: undefined,
          ignoredBecauseMaxed: isMaxed && slot.expBonus > 0 && slot.profitBonus === 0 && slot.speedBonus === 0,
        }))).map((sm) => {
          const bonusLabel =
            sm.slot.profitBonus > 0
              ? `+${sm.slot.profitBonus}% Stock Bills`
              : sm.slot.speedBonus > 0
                ? `+${sm.slot.speedBonus}% Order Speed`
                : `+${sm.slot.expBonus}% Prosperity`;
          return (
            <div
              key={sm.slot.id}
              className={`flex items-center justify-between gap-2 border px-2 py-1.5 font-mono text-[10px] ${
                sm.ignoredBecauseMaxed
                  ? 'border-ef-border/40 bg-ef-well/30 text-ef-dim line-through'
                  : sm.matched
                    ? 'border-ef-ok/40 bg-ef-ok/8 text-ef-ink'
                    : 'border-ef-border/70 bg-ef-well/60 text-ef-muted'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center border text-[9px] font-bold ${
                      sm.ignoredBecauseMaxed
                        ? 'border-ef-border text-ef-dim'
                        : sm.matched
                          ? 'border-ef-ok bg-ef-ok text-ef-void'
                          : 'border-ef-border-hi text-ef-dim'
                    }`}
                  >
                    {sm.matched && !sm.ignoredBecauseMaxed ? '✓' : '·'}
                  </span>
                  <span className="truncate font-bold">{sm.slot.name}</span>
                </div>
                <div className="ml-5 truncate text-[9.5px] text-ef-muted">
                  Needs: {sm.slot.requiredTags.map((t) => t.name).join(' / ')}
                </div>
              </div>
              <span className="shrink-0 text-right font-bold text-ef-muted">{bonusLabel}</span>
            </div>
          );
        })}
      </div>

      {/* Backup Alternatives */}
      {alternatives.length > 0 && (
        <div className="mt-2.5 border-t border-ef-border/60 pt-2 font-mono text-[9.5px] text-ef-muted">
          <span className="uppercase text-ef-dim">ALT LIAISONS: </span>
          {alternatives
            .map((a) => `${a.operatorName} (${a.activeMatchedCount}✓)`)
            .join(' · ')}
        </div>
      )}
    </div>
  );
}

export function BaseView({
  subView,
  onChangeSubView,
  dijiangSettings,
  onChangeDijiangSettings,
  outpostSettings,
  onChangeOutpostSettings,
  ownedOperators,
  operatorInvestments,
  onInspectOperator,
  fionaHighlightKey = 0,
}: BaseViewProps) {
  const [trustPickerId, setTrustPickerId] = useState('');
  const [showCustomNodes, setShowCustomNodes] = useState(false);

  const hasAnySyncedInvestment = Object.keys(operatorInvestments).length > 0;

  const dijiangPlan = useMemo(
    () => optimizeDijiang(dijiangSettings, ownedOperators, operatorInvestments),
    [dijiangSettings, ownedOperators, operatorInvestments]
  );

  const outpostPlan = useMemo(
    () => optimizeOutposts(outpostSettings, ownedOperators),
    [outpostSettings, ownedOperators]
  );

  const stationableOps = useMemo(() => {
    const ownedSet = new Set(ownedOperators);
    return GAME_DATA.operators
      .filter(
        (op) =>
          !!BASE_DATA.operatorShipSkills[op.id] &&
          (!dijiangSettings.ownedOnly || ownedSet.has(op.id))
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [ownedOperators, dijiangSettings.ownedOnly]);

  const maxTrustSlots =
    dijiangSettings.shiftMode === 'two_shift_24h'
      ? Math.min(6, dijiangSettings.roomLevels.control_nexus >= 3 ? 6 : dijiangSettings.roomLevels.control_nexus * 2)
      : Math.min(3, dijiangSettings.roomLevels.control_nexus);

  const addTrustOp = (opId: string) => {
    if (!opId) return;
    if (dijiangSettings.trustOperatorIds.includes(opId)) return;
    if (dijiangSettings.trustOperatorIds.length >= maxTrustSlots) return;
    onChangeDijiangSettings({
      ...dijiangSettings,
      trustOperatorIds: [...dijiangSettings.trustOperatorIds, opId],
    });
    setTrustPickerId('');
  };

  const removeTrustOp = (opId: string) => {
    onChangeDijiangSettings({
      ...dijiangSettings,
      trustOperatorIds: dijiangSettings.trustOperatorIds.filter((x) => x !== opId),
    });
  };

  const setCustomNodeLevel = (opId: string, slotIndex: number, lv: number) => {
    const active = getOperatorActiveShipSkills(
      opId,
      dijiangSettings,
      operatorInvestments,
      hasAnySyncedInvestment
    );
    const cur: [number, number] = dijiangSettings.customNodeUnlocks[opId] ?? [
      active[0]?.activeTier?.level ?? 0,
      active[1]?.activeTier?.level ?? 0,
    ];
    const next: [number, number] = [cur[0], cur[1]];
    next[slotIndex] = lv;
    onChangeDijiangSettings({
      ...dijiangSettings,
      skillUnlockMode: 'custom_nodes',
      customNodeUnlocks: {
        ...dijiangSettings.customNodeUnlocks,
        [opId]: next,
      },
    });
  };

  const toggleMaxedOutpost = (outpostId: string) => {
    const exists = outpostSettings.maxedOutpostIds.includes(outpostId);
    onChangeOutpostSettings({
      ...outpostSettings,
      maxedOutpostIds: exists
        ? outpostSettings.maxedOutpostIds.filter((id) => id !== outpostId)
        : [...outpostSettings.maxedOutpostIds, outpostId],
    });
  };

  const toggleRegion = (region: string) => {
    const exists = outpostSettings.unlockedRegions.includes(region);
    if (exists && outpostSettings.unlockedRegions.length === 1) return;
    onChangeOutpostSettings({
      ...outpostSettings,
      unlockedRegions: exists
        ? outpostSettings.unlockedRegions.filter((r) => r !== region)
        : [...outpostSettings.unlockedRegions, region],
    });
  };

  const stationableOwnedCount = useMemo(
    () => ownedOperators.filter((id) => !!BASE_DATA.operatorShipSkills[id]).length,
    [ownedOperators]
  );

  const sustainableCount = dijiangPlan.rooms.filter(
    (r) => r.level > 0 && r.isSustainable24h
  ).length;
  const builtRoomCount = dijiangPlan.rooms.filter((r) => r.level > 0).length;

  return (
    <div
      key={fionaHighlightKey > 0 ? `base-hl-${fionaHighlightKey}` : 'base-root'}
      className={`space-y-4 ${fionaHighlightKey > 0 ? 'ef-fiona-spotlight' : ''}`}
    >
      {/* Top Sub-View Bar & Shared Pool Controls */}
      <div className="ef-frame border border-ef-border bg-ef-panel p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex border border-ef-border bg-ef-well p-0.5">
              <button
                type="button"
                onClick={() => onChangeSubView('dijiang')}
                className={`px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider transition ${
                  subView === 'dijiang'
                    ? 'ef-chamfer-tr bg-ef-yellow text-ef-void'
                    : 'text-ef-muted hover:text-ef-ink'
                }`}
              >
                01 // OMV DIJIANG SHIFTS
              </button>
              <button
                type="button"
                onClick={() => onChangeSubView('outposts')}
                className={`px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider transition ${
                  subView === 'outposts'
                    ? 'ef-chamfer-tr bg-ef-yellow text-ef-void'
                    : 'text-ef-muted hover:text-ef-ink'
                }`}
              >
                02 // OUTPOST LIAISONS [{outpostPlan.assignments.length}]
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Shared Owned vs All Pool */}
            <div className="flex border border-ef-border bg-ef-well p-0.5 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => {
                  onChangeDijiangSettings({ ...dijiangSettings, ownedOnly: true });
                  onChangeOutpostSettings({ ...outpostSettings, ownedOnly: true });
                }}
                className={`px-2 py-1 font-bold uppercase ${
                  (subView === 'dijiang' ? dijiangSettings.ownedOnly : outpostSettings.ownedOnly)
                    ? 'bg-ef-yellow text-ef-void'
                    : 'text-ef-muted hover:text-ef-ink'
                }`}
              >
                OWNED ({stationableOwnedCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeDijiangSettings({ ...dijiangSettings, ownedOnly: false });
                  onChangeOutpostSettings({ ...outpostSettings, ownedOnly: false });
                }}
                className={`px-2 py-1 font-bold uppercase ${
                  !(subView === 'dijiang' ? dijiangSettings.ownedOnly : outpostSettings.ownedOnly)
                    ? 'bg-ef-yellow text-ef-void'
                    : 'text-ef-muted hover:text-ef-ink'
                }`}
              >
                ALL OPS (35)
              </button>
            </div>

            {subView === 'dijiang' && (
              <>
                <div className="flex border border-ef-border bg-ef-well p-0.5 font-mono text-[10px]">
                  {(
                    [
                      { id: 'two_shift_24h', label: '2-SHIFT 24/7' },
                      { id: 'single_shift_peak', label: 'PEAK SHIFT A' },
                    ] as Array<{ id: DijiangShiftMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        onChangeDijiangSettings({ ...dijiangSettings, shiftMode: m.id })
                      }
                      className={`px-2 py-1 font-bold uppercase ${
                        dijiangSettings.shiftMode === m.id
                          ? 'bg-ef-cyan text-ef-void'
                          : 'text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="flex border border-ef-border bg-ef-well p-0.5 font-mono text-[10px]">
                  {(
                    [
                      { id: 'by_level', label: 'SYNCED / LV' },
                      { id: 'custom_nodes', label: 'MY UNLOCKS' },
                      { id: 'max_e4', label: 'MAX E4' },
                    ] as Array<{ id: DijiangSkillUnlockMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onChangeDijiangSettings({ ...dijiangSettings, skillUnlockMode: m.id });
                        if (m.id === 'custom_nodes') setShowCustomNodes(true);
                      }}
                      className={`px-2 py-1 font-bold uppercase ${
                        dijiangSettings.skillUnlockMode === m.id
                          ? 'bg-ef-elevated text-ef-yellow'
                          : 'text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ==================== 01 // OMV DIJIANG SHIFTS ==================== */}
      {subView === 'dijiang' ? (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="border border-ef-border bg-ef-panel p-3">
              <div className="font-mono text-[10px] uppercase text-ef-muted">
                AVG PRODUCTION (24H)
              </div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ef-yellow">
                {dijiangPlan.avgProductionEfficiencyPct}%
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-ef-muted">
                MFG Sum {dijiangPlan.totalMfgEfficiencyPct}% · Growth {dijiangPlan.growthEfficiencyPct}%
              </div>
            </div>
            <div className="border border-ef-border bg-ef-panel p-3">
              <div className="font-mono text-[10px] uppercase text-ef-muted">
                GLOBAL MOOD REGEN
              </div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ef-cyan">
                {dijiangPlan.avgNexusMoodRegenPctPerHr}%/hr
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-ef-muted">
                +{dijiangPlan.avgNexusMoodRegenBonusPct}% bonus · Full rest{' '}
                {formatHoursMinutes(dijiangPlan.fullRecoveryHours)}
              </div>
            </div>
            <div className="border border-ef-border bg-ef-panel p-3">
              <div className="font-mono text-[10px] uppercase text-ef-muted">
                CREW STATIONED
              </div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ef-ink">
                {dijiangPlan.assignedTotalCount}
                <span className="text-sm text-ef-muted"> / {dijiangPlan.capacityTotalCount}</span>
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-ef-muted">
                {dijiangPlan.availableOperatorCount} available · {dijiangPlan.benchOperatorIds.length}{' '}
                bench
              </div>
            </div>
            <div className="border border-ef-border bg-ef-panel p-3">
              <div className="font-mono text-[10px] uppercase text-ef-muted">
                SHIFT SUSTAINABILITY
              </div>
              <div className="mt-1 flex items-center gap-1.5 font-display text-2xl font-bold tabular-nums text-ef-ok">
                <ShieldCheck className="h-5 w-5" />
                {dijiangSettings.shiftMode === 'two_shift_24h'
                  ? `${sustainableCount}/${builtRoomCount} OK`
                  : 'PEAK A'}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-ef-muted">
                Solved in {dijiangPlan.elapsedMs}ms · Zero double-booking
              </div>
            </div>
          </div>

          {/* Priority, Cabin Targets & Trust Locks */}
          <div className="ef-frame border border-ef-border bg-ef-panel p-3.5 sm:p-4">
            <SectionHeader
              index="01"
              title="DIJIANG PRIORITIES, ROOM TARGETS & TRUST LOCKS"
              subtitle="SET WHAT EACH CABIN PRODUCES AND PIN UP TO 6 OPERATORS IN CONTROL NEXUS FOR TRUST"
            />

            {/* Priority Presets */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] font-bold uppercase text-ef-muted">
                FOCUS:
              </span>
              {PRIORITY_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={p.desc}
                  onClick={() =>
                    onChangeDijiangSettings({ ...dijiangSettings, priorityPreset: p.id })
                  }
                  className={`border px-2.5 py-1 font-mono text-[10.5px] font-bold uppercase transition ${
                    dijiangSettings.priorityPreset === p.id
                      ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                      : 'border-ef-border-hi bg-ef-well text-ef-muted hover:border-ef-yellow hover:text-ef-ink'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Room Target Selectors */}
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
              {/* Control Nexus Level */}
              <div className="border border-ef-border bg-ef-well p-2.5">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase text-ef-muted">
                  <span className="font-bold text-ef-ink">Control Nexus</span>
                  <select
                    aria-label="Control Nexus Level"
                    value={dijiangSettings.roomLevels.control_nexus}
                    onChange={(e) =>
                      onChangeDijiangSettings({
                        ...dijiangSettings,
                        roomLevels: {
                          ...dijiangSettings.roomLevels,
                          control_nexus: Number(e.target.value),
                        },
                      })
                    }
                    className="border border-ef-border-hi bg-ef-panel px-1.5 py-0.5 text-[10px] text-ef-yellow"
                  >
                    {[1, 2, 3, 4, 5].map((lv) => (
                      <option key={lv} value={lv}>
                        Lv{lv}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mt-1.5 font-mono text-[10px] text-ef-muted">
                  Global Mood Regen + Trust
                </div>
              </div>

              {/* MFG #1 */}
              <div className="border border-ef-border bg-ef-well p-2.5">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase text-ef-muted">
                  <span className="font-bold text-ef-ink">MFG Cabin #1</span>
                  <select
                    aria-label="MFG Cabin 1 Level"
                    value={dijiangSettings.roomLevels.mfg_1}
                    onChange={(e) =>
                      onChangeDijiangSettings({
                        ...dijiangSettings,
                        roomLevels: {
                          ...dijiangSettings.roomLevels,
                          mfg_1: Number(e.target.value),
                        },
                      })
                    }
                    className="border border-ef-border-hi bg-ef-panel px-1.5 py-0.5 text-[10px] text-ef-yellow"
                  >
                    {[0, 1, 2, 3].map((lv) => (
                      <option key={lv} value={lv}>
                        {lv === 0 ? 'Off' : `Lv${lv}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mt-1.5 flex gap-1">
                  {MFG_TARGETS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        onChangeDijiangSettings({ ...dijiangSettings, mfg1Target: t.id })
                      }
                      className={`flex-1 border py-1 font-mono text-[10px] font-bold uppercase ${
                        dijiangSettings.mfg1Target === t.id
                          ? 'border-ef-yellow bg-ef-yellow/15 text-ef-yellow'
                          : 'border-ef-border bg-ef-panel text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* MFG #2 */}
              <div className="border border-ef-border bg-ef-well p-2.5">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase text-ef-muted">
                  <span className="font-bold text-ef-ink">MFG Cabin #2</span>
                  <select
                    aria-label="MFG Cabin 2 Level"
                    value={dijiangSettings.roomLevels.mfg_2}
                    onChange={(e) =>
                      onChangeDijiangSettings({
                        ...dijiangSettings,
                        roomLevels: {
                          ...dijiangSettings.roomLevels,
                          mfg_2: Number(e.target.value),
                        },
                      })
                    }
                    className="border border-ef-border-hi bg-ef-panel px-1.5 py-0.5 text-[10px] text-ef-yellow"
                  >
                    {[0, 1, 2, 3].map((lv) => (
                      <option key={lv} value={lv}>
                        {lv === 0 ? 'Off' : `Lv${lv}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mt-1.5 flex gap-1">
                  {MFG_TARGETS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        onChangeDijiangSettings({ ...dijiangSettings, mfg2Target: t.id })
                      }
                      className={`flex-1 border py-1 font-mono text-[10px] font-bold uppercase ${
                        dijiangSettings.mfg2Target === t.id
                          ? 'border-ef-yellow bg-ef-yellow/15 text-ef-yellow'
                          : 'border-ef-border bg-ef-panel text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Growth Chamber */}
              <div className="border border-ef-border bg-ef-well p-2.5">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase text-ef-muted">
                  <span className="font-bold text-ef-ink">Growth Chamber</span>
                  <select
                    aria-label="Growth Chamber Level"
                    value={dijiangSettings.roomLevels.growth}
                    onChange={(e) =>
                      onChangeDijiangSettings({
                        ...dijiangSettings,
                        roomLevels: {
                          ...dijiangSettings.roomLevels,
                          growth: Number(e.target.value),
                        },
                      })
                    }
                    className="border border-ef-border-hi bg-ef-panel px-1.5 py-0.5 text-[10px] text-ef-yellow"
                  >
                    {[0, 1, 2, 3].map((lv) => (
                      <option key={lv} value={lv}>
                        {lv === 0 ? 'Off' : `Lv${lv}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mt-1.5 flex gap-1">
                  {GROWTH_TARGETS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        onChangeDijiangSettings({ ...dijiangSettings, growthTarget: t.id })
                      }
                      className={`flex-1 border py-1 font-mono text-[9.5px] font-bold uppercase ${
                        dijiangSettings.growthTarget === t.id
                          ? 'border-ef-yellow bg-ef-yellow/15 text-ef-yellow'
                          : 'border-ef-border bg-ef-panel text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      {t.label.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>

              {/* Reception Room */}
              <div className="border border-ef-border bg-ef-well p-2.5">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase text-ef-muted">
                  <span className="font-bold text-ef-ink">Reception Room</span>
                  <select
                    aria-label="Reception Room Level"
                    value={dijiangSettings.roomLevels.reception}
                    onChange={(e) =>
                      onChangeDijiangSettings({
                        ...dijiangSettings,
                        roomLevels: {
                          ...dijiangSettings.roomLevels,
                          reception: Number(e.target.value),
                        },
                      })
                    }
                    className="border border-ef-border-hi bg-ef-panel px-1.5 py-0.5 text-[10px] text-ef-yellow"
                  >
                    {[0, 1, 2, 3].map((lv) => (
                      <option key={lv} value={lv}>
                        {lv === 0 ? 'Off' : `Lv${lv}`}
                      </option>
                    ))}
                  </select>
                </div>
                <select
                  aria-label="Reception Room Target"
                  value={dijiangSettings.receptionTarget}
                  onChange={(e) =>
                    onChangeDijiangSettings({
                      ...dijiangSettings,
                      receptionTarget: e.target.value as ReceptionTarget,
                    })
                  }
                  className="mt-1.5 w-full border border-ef-border-hi bg-ef-panel px-2 py-1 font-mono text-[10px] text-ef-ink"
                >
                  <option value="speed">Fast Clue Speed (General)</option>
                  {BASE_DATA.clues.map((c) => (
                    <option key={c.id} value={`clue_${c.index}`}>
                      Hunt Clue {c.index}: {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Trust Farming Locks */}
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ef-border/70 pt-3">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase text-ef-yellow">
                <Heart className="h-3.5 w-3.5" />
                TRUST FARMING LOCKS (CONTROL NEXUS · {dijiangSettings.trustOperatorIds.length}/
                {maxTrustSlots}):
              </span>

              {dijiangSettings.trustOperatorIds.map((opId) => {
                const op = OPERATORS_BY_ID.get(opId);
                return (
                  <span
                    key={opId}
                    className="inline-flex items-center gap-1.5 border border-ef-yellow/60 bg-ef-yellow/12 px-2 py-0.5 font-mono text-[10.5px] font-bold text-ef-yellow"
                  >
                    {op?.name ?? opId}
                    <button
                      type="button"
                      aria-label={`Remove ${op?.name ?? opId} from Trust lock`}
                      onClick={() => removeTrustOp(opId)}
                      className="text-ef-yellow/80 hover:text-ef-ink"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}

              {dijiangSettings.trustOperatorIds.length < maxTrustSlots && (
                <div className="inline-flex items-center gap-1">
                  <select
                    aria-label="Pin operator for Trust farming"
                    value={trustPickerId}
                    onChange={(e) => {
                      setTrustPickerId(e.target.value);
                      if (e.target.value) addTrustOp(e.target.value);
                    }}
                    className="border border-ef-border-hi bg-ef-well px-2 py-1 font-mono text-[10.5px] text-ef-ink"
                  >
                    <option value="">+ Pin operator for Trust...</option>
                    {stationableOps
                      .filter((op) => !dijiangSettings.trustOperatorIds.includes(op.id))
                      .map((op) => (
                        <option key={op.id} value={op.id}>
                          {op.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {dijiangSettings.trustOperatorIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeDijiangSettings({ ...dijiangSettings, trustOperatorIds: [] })
                  }
                  className="font-mono text-[10px] uppercase text-ef-muted underline hover:text-ef-ink"
                >
                  Clear
                </button>
              )}
            </div>

            {/* Skill-Tree Unlock Mode Reminder + Optional Custom Node Editor */}
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-ef-border/60 pt-2.5 font-mono text-[10px] text-ef-muted">
              <span>
                {dijiangSettings.skillUnlockMode === 'by_level' &&
                  'SKILL TREE NOTE: Uses exact synced Dijiang skill-tree nodes from Enka/SKPORT where available (marked SYNCED), and Promotion (E1–E4) otherwise — switch to MY UNLOCKS to override individual bench ops.'}
                {dijiangSettings.skillUnlockMode === 'custom_nodes' &&
                  'CUSTOM UNLOCK MODE: Toggle exact unlocked Dijiang skill-tree nodes (0 / 1 / 2) per operator below.'}
                {dijiangSettings.skillUnlockMode === 'max_e4' &&
                  'MAX E4 PREVIEW: Assumes every stationable operator has both Dijiang skill-tree nodes maxed at E4.'}
              </span>
              {dijiangSettings.skillUnlockMode === 'custom_nodes' && (
                <button
                  type="button"
                  onClick={() => setShowCustomNodes((v) => !v)}
                  className="inline-flex items-center gap-1 border border-ef-border-hi bg-ef-well px-2 py-1 text-[10px] font-bold uppercase text-ef-yellow hover:border-ef-yellow"
                >
                  <Wrench className="h-3 w-3" />
                  {showCustomNodes ? 'HIDE NODE MATRIX' : 'EDIT MY SKILL-TREE NODES'}
                </button>
              )}
            </div>

            {dijiangSettings.skillUnlockMode === 'custom_nodes' && showCustomNodes && (
              <div className="mt-3 max-h-[300px] overflow-y-auto border border-ef-border bg-ef-well p-2.5">
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {stationableOps.map((op) => {
                    const slots = getOperatorActiveShipSkills(
                      op.id,
                      dijiangSettings,
                      operatorInvestments,
                      hasAnySyncedInvestment
                    );
                    const { breakStage } = getOperatorBreakStage(
                      op.id,
                      operatorInvestments,
                      hasAnySyncedInvestment
                    );
                    return (
                      <div
                        key={op.id}
                        className="border border-ef-border/80 bg-ef-panel p-2 font-mono text-[10px]"
                      >
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="font-display text-xs font-bold uppercase text-ef-ink">
                            {op.name}
                          </span>
                          <span className="text-ef-muted">E{breakStage}</span>
                        </div>
                        <div className="space-y-1">
                          {slots.map((sl) => {
                            const curLv = sl.activeTier?.level ?? 0;
                            const maxLabel = sl.maxTier.roomType.replace('_', ' ');
                            return (
                              <div
                                key={sl.slotIndex}
                                className="flex items-center justify-between gap-2"
                              >
                                <span className="truncate text-[9.5px] text-ef-muted">
                                  S{sl.slotIndex + 1} · {maxLabel}
                                </span>
                                <div className="flex shrink-0 gap-0.5">
                                  {[0, 1, 2].map((lv) => (
                                    <button
                                      key={lv}
                                      type="button"
                                      onClick={() =>
                                        setCustomNodeLevel(op.id, sl.slotIndex, lv)
                                      }
                                      className={`border px-1.5 py-0.5 text-[9.5px] font-bold ${
                                        curLv === lv
                                          ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                                          : 'border-ef-border bg-ef-well text-ef-muted hover:text-ef-ink'
                                      }`}
                                    >
                                      {lv === 0 ? 'OFF' : `LV${lv}`}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 5 Cabin Cards */}
          <div className="space-y-3">
            {dijiangPlan.rooms
              .filter((r) => r.roomId === 'control_nexus')
              .map((room) => (
                <CabinCard
                  key={room.roomId}
                  room={room}
                  shiftMode={dijiangSettings.shiftMode}
                  onInspectOperator={onInspectOperator}
                />
              ))}

            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {dijiangPlan.rooms
                .filter((r) => r.roomId !== 'control_nexus' && r.level > 0)
                .map((room) => (
                  <CabinCard
                    key={room.roomId}
                    room={room}
                    shiftMode={dijiangSettings.shiftMode}
                    onInspectOperator={onInspectOperator}
                  />
                ))}
            </div>
          </div>

          {/* Best Cheap Skill-Tree Unlocks ROI Panel */}
          {dijiangPlan.unlockRecommendations.length > 0 && (
            <div className="ef-frame border border-ef-border bg-ef-panel p-3.5 sm:p-4">
              <SectionHeader
                index="02"
                title="HIGH-VALUE DIJIANG SKILL-TREE UNLOCKS"
                subtitle="TOP NEXT BASE-SKILL NODES WORTH UNLOCKING FOR YOUR CURRENT ROOM TARGETS"
              />
              <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                {dijiangPlan.unlockRecommendations.map((rec) => (
                  <div
                    key={`${rec.operatorId}-${rec.tier.skillId}`}
                    className="flex items-start justify-between gap-2 border border-ef-border bg-ef-well p-2.5 font-mono text-[10.5px]"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-display text-xs font-bold uppercase text-ef-ink">
                          {rec.operatorName}
                        </span>
                        <span className="border border-ef-border-hi px-1 py-0.2 text-[9px] uppercase text-ef-cyan">
                          {rec.roomLabel}
                        </span>
                        <span
                          className={`px-1 py-0.2 text-[9px] font-bold uppercase ${
                            rec.needsPromotion
                              ? 'border border-ef-border text-ef-muted'
                              : 'border border-ef-ok/50 bg-ef-ok/12 text-ef-ok'
                          }`}
                        >
                          {rec.needsPromotion
                            ? `NEEDS E${rec.tier.breakStage}`
                            : 'READY TO UNLOCK'}
                        </span>
                      </div>
                      <div className="mt-1 text-[10px] text-ef-muted">{rec.tier.desc}</div>
                    </div>
                    {rec.tier.goldCost > 0 && (
                      <span className="shrink-0 text-[9.5px] text-ef-yellow">
                        {rec.tier.goldCost.toLocaleString()} T-Cred
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        /* ==================== 02 // OUTPOST LIAISONS ==================== */
        <>
          {/* Outpost Controls & KPI Strip */}
          <div className="ef-frame border border-ef-border bg-ef-panel p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] font-bold uppercase text-ef-muted">
                  STRATEGY:
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeOutpostSettings({ ...outpostSettings, mode: 'leveling_all' })
                  }
                  className={`border px-2.5 py-1 font-mono text-[10.5px] font-bold uppercase transition ${
                    outpostSettings.mode === 'leveling_all'
                      ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                      : 'border-ef-border-hi bg-ef-well text-ef-muted hover:text-ef-ink'
                  }`}
                >
                  LEVELING OUTPOSTS (ALL 3 SLOTS)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeOutpostSettings({ ...outpostSettings, mode: 'max_stock_bills' })
                  }
                  className={`border px-2.5 py-1 font-mono text-[10.5px] font-bold uppercase transition ${
                    outpostSettings.mode === 'max_stock_bills'
                      ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                      : 'border-ef-border-hi bg-ef-well text-ef-muted hover:text-ef-ink'
                  }`}
                >
                  MAX STOCK BILLS (IGNORE EXP)
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] font-bold uppercase text-ef-muted">
                  REGIONS:
                </span>
                {['Valley IV', 'Wuling'].map((reg) => {
                  const active = outpostSettings.unlockedRegions.includes(reg);
                  return (
                    <button
                      key={reg}
                      type="button"
                      onClick={() => toggleRegion(reg)}
                      className={`inline-flex items-center gap-1 border px-2.5 py-1 font-mono text-[10.5px] font-bold uppercase transition ${
                        active
                          ? 'border-ef-cyan bg-ef-cyan/15 text-ef-cyan'
                          : 'border-ef-border bg-ef-well text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      {active ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      {reg}
                    </button>
                  );
                })}
                {outpostSettings.unlockedOutpostIds &&
                  outpostSettings.unlockedOutpostIds.length > 0 &&
                  outpostSettings.unlockedOutpostIds.length < BASE_DATA.outposts.length && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeOutpostSettings({
                          ...outpostSettings,
                          unlockedRegions: ['Valley IV', 'Wuling'],
                          unlockedOutpostIds: undefined,
                        })
                      }
                      className="border border-ef-border-hi bg-ef-well px-2 py-1 font-mono text-[10px] font-bold uppercase text-ef-muted hover:border-ef-yellow hover:text-ef-yellow"
                    >
                      SHOW ALL {BASE_DATA.outposts.length}
                    </button>
                  )}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="border border-ef-border bg-ef-well p-2.5">
                <div className="font-mono text-[9.5px] uppercase text-ef-muted">
                  ACTIVE SLOTS MATCHED
                </div>
                <div className="mt-0.5 font-display text-xl font-bold tabular-nums text-ef-yellow">
                  {outpostPlan.totalMatchedSlots} / {outpostPlan.maxPossibleSlots}
                </div>
              </div>
              <div className="border border-ef-border bg-ef-well p-2.5">
                <div className="font-mono text-[9.5px] uppercase text-ef-muted">
                  EXTRA STOCK BILLS
                </div>
                <div className="mt-0.5 font-display text-xl font-bold tabular-nums text-ef-ok">
                  +{outpostPlan.totalProfitBonusPct}%
                </div>
              </div>
              <div className="border border-ef-border bg-ef-well p-2.5">
                <div className="font-mono text-[9.5px] uppercase text-ef-muted">
                  ORDER GEN SPEED
                </div>
                <div className="mt-0.5 font-display text-xl font-bold tabular-nums text-ef-cyan">
                  +{outpostPlan.totalSpeedBonusPct}%
                </div>
              </div>
              <div className="border border-ef-border bg-ef-well p-2.5">
                <div className="font-mono text-[9.5px] uppercase text-ef-muted">
                  PROSPERITY EXP
                </div>
                <div className="mt-0.5 font-display text-xl font-bold tabular-nums text-ef-ink">
                  +{outpostPlan.totalExpBonusPct}%
                </div>
              </div>
            </div>

            <p className="mt-2.5 flex items-center gap-1.5 font-mono text-[10px] text-ef-muted">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-ef-yellow" />
              Outpost Liaisons match operator Faction / Hobby / Expertise tags only (level &amp;
              rarity do not matter) and are completely independent of your Dijiang cabin shifts.
              Solved to exact global optimum in {outpostPlan.elapsedMs}ms.
            </p>
          </div>

          {/* Outpost Grid Grouped by Region */}
          {['Valley IV', 'Wuling']
            .filter((reg) => outpostSettings.unlockedRegions.includes(reg))
            .map((reg) => {
              const regionCards = outpostPlan.assignments.filter(
                (a) => a.outpost.region === reg
              );
              if (regionCards.length === 0) return null;
              return (
                <div key={reg} className="space-y-2.5">
                  <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-ef-cyan">
                    <Layers className="h-3.5 w-3.5" />
                    <span>{reg} OUTPOSTS</span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {regionCards.map((assignment) => (
                      <OutpostCard
                        key={assignment.outpost.id}
                        assignment={assignment}
                        onToggleMaxed={toggleMaxedOutpost}
                        onInspectOperator={onInspectOperator}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
        </>
      )}
    </div>
  );
}

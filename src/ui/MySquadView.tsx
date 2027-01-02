import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ClipboardList,
  Layers,
  RefreshCw,
  Sparkles,
  Wrench,
} from 'lucide-react';
import rawGlobalMetaSnapshot from '../data/global-meta-snapshot.json';
import { evaluateSquadMaxed, OPERATORS_BY_ID } from '../engine/optimizer';
import { findBestTeamsAsync } from '../engine/workerClient';
import type {
  BaselineEvalResult,
  BaselineSquad,
  MemberResult,
  OperatorInvestment,
  OptimizerSettings,
  SavedSquadPreset,
  TeamResult,
  UpgradeLadderResult,
} from '../types';
import { ELEMENT_STYLES, formatDeltaPct, formatDps, RARITY_COLORS } from './constants';
import { OperatorPlate } from './components/OperatorPlate';
import { PilotSelectorModal } from './components/PilotSelectorModal';
import { SavedPresetsBar } from './components/SavedPresetsBar';
import { SectionHeader } from './components/SectionHeader';
import { ElementIcon } from './icons/EndfieldIcons';
import { TeamDetail } from './TeamDetail';
import { UpgradeLadderView } from './UpgradeLadderView';

interface BellCurveSnapshot {
  min: number;
  max: number;
  histogram: Array<{ min: number; max: number; count: number }>;
}

interface SnapshotShape {
  presets?: Record<
    string,
    {
      evaluatedSquads: number;
      analytics?: { bellCurve: BellCurveSnapshot };
    }
  >;
}

const SNAPSHOT_DATA = rawGlobalMetaSnapshot as unknown as SnapshotShape;

function estimateGlobalPercentile(
  dps: number,
  presetKey: 'p0_lv90_boss' | 'p5_lv90_boss'
): { topPct: number; estRank: number; totalSquads: number } | null {
  const entry = SNAPSHOT_DATA.presets?.[presetKey];
  const curve = entry?.analytics?.bellCurve;
  if (!entry || !curve || !curve.histogram?.length) return null;

  const total = entry.evaluatedSquads || 58905;
  if (dps >= curve.max) return { topPct: 0.1, estRank: 1, totalSquads: total };
  if (dps <= curve.min) return { topPct: 100, estRank: total, totalSquads: total };

  let above = 0;
  for (const bin of curve.histogram) {
    if (dps < bin.min) {
      above += bin.count;
    } else if (dps <= bin.max) {
      const span = Math.max(1, bin.max - bin.min);
      const fracAbove = Math.max(0, Math.min(1, (bin.max - dps) / span));
      above += bin.count * fracAbove;
    }
  }

  const estRank = Math.max(1, Math.min(total, Math.round(above) + 1));
  const topPct = Math.max(0.1, Math.min(100, (estRank / total) * 100));
  return { topPct, estRank, totalSquads: total };
}

function formatSlotInvBadge(
  opId: string,
  useAccountInvestment: boolean,
  investments: Record<string, OperatorInvestment>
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
  return {
    label: 'UNIFORM PRESET',
    tone: 'preset',
  };
}

export type SquadStageKey = 'current' | 'same_opt' | 'same_maxed' | 'best_new';
export type SquadSubView = 'upgrades' | 'dossier';

export interface MySquadViewProps {
  squadName: string;
  baseline: BaselineSquad;
  baselineEval: BaselineEvalResult | null;
  isBaselineComputing: boolean;
  upgradeResult: UpgradeLadderResult | null;
  isUpgradesComputing: boolean;
  settings: OptimizerSettings;
  useAccountInvestment: boolean;
  hasSyncedInvestment: boolean;
  operatorInvestments: Record<string, OperatorInvestment>;
  subView: SquadSubView;
  onChangeSubView: (next: SquadSubView) => void;
  onToggleAccountInvestment: (next: boolean) => void;
  onChangeBaseline: (next: BaselineSquad) => void;
  onEditOperatorBuild: (opId: string) => void;
  onInspectKit?: (opId: string) => void;
  onSelectPilot?: (opId: string) => void;
  onOpenSyncModal: () => void;
  onApplySwapOperator: (oldOpId: string | undefined, newOpId: string) => void;
  savedPresets: SavedSquadPreset[];
  activePresetId: string | null;
  onLoadPreset: (preset: SavedSquadPreset) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
  onCopyShareLink: () => void;
  shareCopied: boolean;
  onShareTeam: (team: TeamResult) => void;
}

export function MySquadView({
  squadName,
  baseline,
  baselineEval,
  isBaselineComputing,
  upgradeResult,
  isUpgradesComputing,
  settings,
  useAccountInvestment,
  hasSyncedInvestment,
  operatorInvestments,
  subView,
  onChangeSubView,
  onToggleAccountInvestment,
  onChangeBaseline,
  onEditOperatorBuild,
  onInspectKit,
  onSelectPilot,
  onOpenSyncModal,
  onApplySwapOperator,
  savedPresets,
  activePresetId,
  onLoadPreset,
  onSavePreset,
  onDeletePreset,
  onCopyShareLink,
  shareCopied,
  onShareTeam,
}: MySquadViewProps) {
  const [inspectStage, setInspectStage] = useState<SquadStageKey>('same_maxed');
  const [maxedPotMode, setMaxedPotMode] = useState<'mine' | 'all_p0' | 'all_p5'>('mine');
  const [bestNewScope, setBestNewScope] = useState<'all' | 'owned'>('all');
  const [pickingSlotIdx, setPickingSlotIdx] = useState<number | null>(null);
  const [bestForPilot, setBestForPilot] = useState<TeamResult | null>(null);
  const [isBestComputing, setIsBestComputing] = useState<boolean>(false);

  // Dedicated settings for Card 04 (Best New Squad) — completely independent of 01 OPTIMIZER!
  const bestNewSettings: OptimizerSettings = useMemo(
    () => ({
      ...settings,
      rosterMode: bestNewScope === 'owned' && settings.ownedOperators.length >= 4 ? 'owned' : 'all',
      weaponMode: bestNewScope === 'owned' && settings.ownedWeapons.length > 0 ? 'owned' : 'all',
      potentialMode: 'mine',
      levelPreset: 'lv90',
      gearArtifice: 'max',
      weaponHasEssence: true,
      weaponInvestment: 'p0_essence',
      useAccountInvestment: false,
      roleMode: 'pilot',
      uniqueSixStarWeapons: true,
      lockedTeammates: [],
      excludedOperators: [],
    }),
    [settings, bestNewScope]
  );

  // Compute best roster swap for baseline pilot asynchronously via Web Worker
  useEffect(() => {
    if (!baseline.controlledId || !OPERATORS_BY_ID.has(baseline.controlledId)) {
      setBestForPilot(null);
      setIsBestComputing(false);
      return;
    }
    let cancelled = false;
    setIsBestComputing(true);
    findBestTeamsAsync(baseline.controlledId, bestNewSettings, 3)
      .then((res) => {
        if (cancelled || !res) return;
        setBestForPilot(res.teams[0] || null);
        setIsBestComputing(false);
      })
      .catch(() => {
        if (!cancelled) setIsBestComputing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [baseline.controlledId, bestNewSettings]);

  // Compute exact Stage-2 Fully Maxed ceiling for the current 4 operators (~2ms synchronously!)
  const maxedEval = useMemo(
    () =>
      evaluateSquadMaxed(
        baseline.controlledId,
        baseline.teammateIds,
        settings,
        maxedPotMode
      ),
    [baseline.controlledId, baseline.teammateIds, settings, maxedPotMode]
  );

  // Cross-reference against our 58,905-squad Bell Curve when viewing canonical P0 or P5 Boss
  const maxedRankBadge = useMemo(() => {
    if (!maxedEval || settings.targetMode === 'aoe') return null;
    if (maxedPotMode === 'all_p0') {
      return estimateGlobalPercentile(maxedEval.team.totalDps, 'p0_lv90_boss');
    }
    if (maxedPotMode === 'all_p5') {
      return estimateGlobalPercentile(maxedEval.team.totalDps, 'p5_lv90_boss');
    }
    return estimateGlobalPercentile(maxedEval.team.totalDps, 'p0_lv90_boss');
  }, [maxedEval, maxedPotMode, settings.targetMode]);

  const allSlots = [baseline.controlledId, ...baseline.teammateIds];

  const updateSlot = (slotIdx: number, newId: string) => {
    const next = [...allSlots];
    const existingIdx = next.indexOf(newId);
    if (existingIdx !== -1 && existingIdx !== slotIdx) {
      next[existingIdx] = next[slotIdx];
    }
    next[slotIdx] = newId;

    onChangeBaseline({
      controlledId: next[0],
      teammateIds: [next[1], next[2], next[3]],
      customWeapons: {},
      customGear: {},
    });
  };

  const currentDps = baselineEval?.currentAsIs.totalDps || 0;
  const sameOptDps = baselineEval?.sameTeamOptimized.totalDps || 0;
  const sameMaxedDps = maxedEval?.team.totalDps || 0;
  const bestNewDps = bestForPilot?.totalDps || 0;
  const maxBarDps = Math.max(currentDps, sameOptDps, sameMaxedDps, bestNewDps, 1);

  const deltaSameOpt = formatDeltaPct(sameOptDps, currentDps);
  const deltaSameMaxed = formatDeltaPct(sameMaxedDps, currentDps);
  const deltaBestNew = formatDeltaPct(bestNewDps, currentDps);

  const currentMembersById = useMemo(() => {
    const map = new Map<string, MemberResult>();
    for (const m of baselineEval?.currentAsIs.members ?? []) {
      map.set(m.operator.id, m);
    }
    return map;
  }, [baselineEval]);

  const upgradeCount = useMemo(
    () => (upgradeResult?.recommendations ?? []).filter((r) => r.dpsGain > 0).length,
    [upgradeResult]
  );

  const activeStageTeam: TeamResult | null =
    inspectStage === 'current'
      ? baselineEval?.currentAsIs ?? null
      : inspectStage === 'same_opt'
        ? baselineEval?.sameTeamOptimized ?? null
        : inspectStage === 'same_maxed'
          ? maxedEval?.team ?? null
          : bestForPilot;

  const activeStageSettings: OptimizerSettings =
    inspectStage === 'same_maxed' && maxedEval
      ? maxedEval.maxedSettings
      : inspectStage === 'best_new'
        ? bestNewSettings
        : settings;

  const activeStageTitle =
    inspectStage === 'current'
      ? '01 CURRENT SETUP'
      : inspectStage === 'same_opt'
        ? '02 SAME SQUAD · OPTIMAL GEAR'
        : inspectStage === 'same_maxed'
          ? `03 SAME SQUAD · FULLY MAXED (${
              maxedPotMode === 'all_p5'
                ? 'ALL P5'
                : maxedPotMode === 'all_p0'
                  ? 'ALL P0'
                  : 'MY POT'
            })`
          : '04 BEST NEW SQUAD';

  const handleSelectStage = (stage: SquadStageKey) => {
    setInspectStage(stage);
    onChangeSubView('dossier');
  };

  return (
    <div className="space-y-4">
      {/* SAVED SQUAD PRESETS & SHARE BAR */}
      <SavedPresetsBar
        presets={savedPresets}
        activePresetId={activePresetId}
        onLoadPreset={onLoadPreset}
        onSaveCurrent={onSavePreset}
        onDeletePreset={onDeletePreset}
        onCopyShareLink={onCopyShareLink}
        shareCopied={shareCopied}
      />

      {/* 01 · MY ACTIVE SQUAD (INLINE OPERATOR PICKERS + MANIFEST BUILD SUMMARY) */}
      <section className="ef-frame relative overflow-hidden border border-ef-border bg-ef-panel p-4">
        {(isBaselineComputing || isUpgradesComputing) && (
          <div
            aria-hidden="true"
            className="ef-scanline pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-ef-yellow/25"
          />
        )}

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em]">
              <span className="font-bold text-ef-yellow">[ // 01 · MY ACTIVE SQUAD ]</span>
              <span className="text-ef-muted">
                EDIT GEAR, ARTIFICE, SKILLS &amp; TALENTS IN MANIFEST OR VIA EDIT BUILD
              </span>
            </div>
            <h2 className="mt-1 truncate font-display text-lg font-bold uppercase tracking-wide text-ef-ink">
              {squadName || 'ACTIVE SQUAD'}
            </h2>
          </div>

          {/* Right Controls: Account Reality Toggle + Sync UID */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Investment baseline mode"
              className="inline-flex items-center border border-ef-border-hi bg-ef-void p-0.5"
            >
              <button
                type="button"
                onClick={() => onToggleAccountInvestment(true)}
                className={`px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition ${
                  useAccountInvestment
                    ? 'ef-chamfer-sm bg-ef-yellow text-ef-void'
                    : 'text-ef-muted hover:bg-ef-elevated hover:text-ef-ink'
                }`}
              >
                ACCOUNT REALITY
              </button>
              <button
                type="button"
                onClick={() => onToggleAccountInvestment(false)}
                className={`px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition ${
                  !useAccountInvestment
                    ? 'ef-chamfer-sm bg-ef-cyan text-ef-void'
                    : 'text-ef-muted hover:bg-ef-elevated hover:text-ef-ink'
                }`}
              >
                UNIFORM PRESET
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenSyncModal}
              className="ef-chamfer-sm inline-flex items-center gap-1.5 border border-ef-yellow/60 bg-ef-yellow/12 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void"
            >
              <RefreshCw className="h-3 w-3" />
              {hasSyncedInvestment ? 'REFRESH SYNC' : 'SYNC UID / SKPORT'}
            </button>
          </div>
        </div>

        {useAccountInvestment && !hasSyncedInvestment && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-ef-cyan/40 bg-ef-cyan/8 px-3 py-2 font-mono text-[11px] text-ef-cyan">
            <span>
              ACCOUNT REALITY ACTIVE — Sync UID/SKPORT or click EDIT BUILD on any operator to enter
              your exact levels, skill ranks, weapon, essence &amp; artifice.
            </span>
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="ef-chamfer-sm shrink-0 bg-ef-cyan px-2.5 py-1 text-[10px] font-bold uppercase text-ef-void"
            >
              OPEN SYNC →
            </button>
          </div>
        )}

        {/* 4-Slot Squad Strip */}
        <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {allSlots.map((opId, idx) => {
            const op = OPERATORS_BY_ID.get(opId);
            if (!op) return null;
            const member = currentMembersById.get(opId);
            const sharePct =
              member && currentDps > 0 ? (member.dps.total / currentDps) * 100 : null;
            const invBadge = formatSlotInvBadge(opId, useAccountInvestment, operatorInvestments);
            const elStyle = ELEMENT_STYLES[op.element];
            const badgeToneCls =
              invBadge.tone === 'maxed'
                ? 'border-ef-ok/40 bg-ef-ok/10 text-ef-ok'
                : invBadge.tone === 'synced'
                  ? 'border-ef-yellow/45 bg-ef-yellow/10 text-ef-yellow'
                  : 'border-ef-border bg-ef-void/80 text-ef-muted';

            return (
              <div
                key={idx}
                className={`flex flex-col justify-between border p-3 transition ${
                  idx === 0
                    ? 'border-ef-yellow/60 bg-ef-elevated/75'
                    : 'border-ef-border bg-ef-well/90 hover:border-ef-border-hi'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase">
                    <div className="flex items-center gap-1.5">
                      <span className={idx === 0 ? 'font-bold text-ef-yellow' : 'text-ef-dim'}>
                        0{idx + 1} // {idx === 0 ? 'PILOT' : 'AI UNIT'}
                      </span>
                      {member && (
                        <span className="border border-ef-border bg-ef-void px-1 text-[9px] font-bold text-ef-yellow">
                          P{member.potential}
                        </span>
                      )}
                      <span className={`inline-flex items-center ${elStyle.text}`}>
                        <ElementIcon element={op.element} size={10} />
                      </span>
                    </div>

                    {member && (
                      <div className="text-right tabular-nums">
                        <span className="font-bold text-ef-ink">{formatDps(member.dps.total)}</span>
                        {sharePct !== null && (
                          <span className="ml-1 text-[9px] text-ef-yellow">
                            {sharePct.toFixed(0)}%
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Operator Picker Button -> Opens Operator Matrix Modal */}
                  <button
                    type="button"
                    onClick={() => setPickingSlotIdx(idx)}
                    title={`Change ${idx === 0 ? 'Pilot' : `AI Unit 0${idx + 1}`}`}
                    className="mt-2 flex w-full items-center gap-2 border border-ef-border-hi bg-ef-panel p-1.5 text-left transition hover:border-ef-yellow"
                  >
                    <OperatorPlate operator={op} size="sm" isPilot={idx === 0} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-display text-xs font-bold uppercase tracking-wide text-ef-ink">
                        {op.name}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[9.5px] text-ef-muted">
                        {op.rarity}★ {op.element} · {op.profession}
                      </div>
                    </div>
                    <ChevronDown className="mr-1 h-3.5 w-3.5 shrink-0 text-ef-muted" />
                  </button>
                </div>

                {/* Live Manifest Investment Badge + Actions */}
                <div className="mt-2.5 space-y-1.5 border-t border-ef-border/70 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`truncate border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider tabular-nums ${badgeToneCls}`}
                    >
                      {invBadge.label}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[9px] font-bold ${
                        RARITY_COLORS[op.rarity] ?? 'text-ef-muted'
                      }`}
                    >
                      {op.rarity}★
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="min-w-0 truncate font-mono text-[9.5px] text-ef-muted"
                      title={
                        member
                          ? `${member.weapon.name}${
                              member.gear.activeSuit ? ` · 3pc ${member.gear.activeSuit.name}` : ''
                            }`
                          : ''
                      }
                    >
                      {member
                        ? `${member.weapon.name}${
                            member.gear.activeSuit ? ` · ${member.gear.activeSuit.name}` : ''
                          }`
                        : 'Evaluating...'}
                    </span>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEditOperatorBuild(opId)}
                        title={`Edit ${op.name}'s gear, artifice, weapon, skills & talent nodes`}
                        className="inline-flex items-center gap-1 border border-ef-cyan/50 bg-ef-cyan/10 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-ef-cyan transition hover:bg-ef-cyan hover:text-ef-void"
                      >
                        <Wrench className="h-2.5 w-2.5" />
                        EDIT
                      </button>
                      {onInspectKit && (
                        <button
                          type="button"
                          onClick={() => onInspectKit(opId)}
                          title={`Inspect ${op.name}'s kit`}
                          className="border border-ef-border bg-ef-panel p-1 text-ef-dim transition hover:border-ef-yellow hover:text-ef-yellow"
                        >
                          <BookOpen className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 02 · 4-STAGE SQUAD PROGRESSION BAR (CURRENT -> GEAR REFIT -> FULLY MAXED -> BEST NEW) */}
      <section className="ef-frame border border-ef-border bg-ef-panel p-4">
        <SectionHeader
          index="02"
          title="SQUAD PROGRESSION CEILING"
          subtitle="CLICK ANY STAGE TO INSPECT ITS FULL LOADOUT & ROTATION BELOW"
          right={
            (isBaselineComputing || isBestComputing) && (
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-ef-yellow">
                <span className="ef-pulse-beacon h-1.5 w-1.5 bg-ef-yellow" />
                CALCULATING
              </span>
            )
          }
        />

        <div className="mt-3.5 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
          {/* STAGE 01: CURRENT SETUP */}
          <button
            type="button"
            onClick={() => handleSelectStage('current')}
            className={`flex flex-col justify-between border p-3.5 text-left transition ${
              subView === 'dossier' && inspectStage === 'current'
                ? 'border-ef-ink bg-ef-elevated'
                : 'border-ef-border bg-ef-well/90 hover:border-ef-border-hi'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase">
                <span className="font-bold text-ef-muted">01 // CURRENT SETUP</span>
                <span className="border border-ef-border bg-ef-panel px-1.5 py-0.5 text-[9px] font-bold text-ef-dim">
                  BASELINE
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold leading-none tabular-nums text-ef-ink">
                {formatDps(currentDps)}
                <span className="ml-1 text-[10px] font-normal text-ef-muted">DPS</span>
              </div>
              <div className="mt-2.5 h-1.5 w-full bg-ef-void">
                <div
                  style={{ width: `${Math.min(100, (currentDps / maxBarDps) * 100)}%` }}
                  className="h-full bg-ef-muted transition-all duration-300"
                />
              </div>
            </div>
            <p className="mt-2.5 font-mono text-[10px] text-ef-dim">
              {useAccountInvestment
                ? 'Your real synced levels, skills, weapons & artifice.'
                : 'Uniform preset baseline for these 4 operators.'}
            </p>
          </button>

          {/* STAGE 02: SAME SQUAD · OPTIMAL GEAR */}
          <button
            type="button"
            onClick={() => handleSelectStage('same_opt')}
            className={`flex flex-col justify-between border p-3.5 text-left transition ${
              subView === 'dossier' && inspectStage === 'same_opt'
                ? 'border-ef-cyan bg-ef-elevated'
                : 'border-ef-border bg-ef-well/90 hover:border-ef-cyan/60'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase">
                <span className="font-bold text-ef-cyan">02 // OPTIMAL GEAR</span>
                <span
                  className={`px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums ${
                    deltaSameOpt.positive
                      ? 'bg-ef-cyan/15 text-ef-cyan'
                      : 'bg-ef-panel text-ef-dim'
                  }`}
                >
                  {deltaSameOpt.text}
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold leading-none tabular-nums text-ef-ink">
                {formatDps(sameOptDps)}
                <span className="ml-1 text-[10px] font-normal text-ef-muted">DPS</span>
              </div>
              <div className="mt-2.5 h-1.5 w-full bg-ef-void">
                <div
                  style={{ width: `${Math.min(100, (sameOptDps / maxBarDps) * 100)}%` }}
                  className="h-full bg-ef-cyan transition-all duration-300"
                />
              </div>
            </div>
            <p className="mt-2.5 font-mono text-[10px] text-ef-dim">
              {settings.ownedWeapons.length > 0
                ? 'Best owned weapons & 3+1 T4 gear at current levels (0 pulls).'
                : 'Best weapons & 3+1 T4 gear on these 4 ops at current levels.'}
            </p>
          </button>

          {/* STAGE 03: SAME SQUAD · FULLY MAXED (NEW!) */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => handleSelectStage('same_maxed')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleSelectStage('same_maxed');
              }
            }}
            className={`flex cursor-pointer flex-col justify-between border p-3.5 text-left transition ${
              subView === 'dossier' && inspectStage === 'same_maxed'
                ? 'border-ef-yellow bg-ef-elevated'
                : 'border-ef-yellow/45 bg-ef-well/90 hover:border-ef-yellow'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-1.5 font-mono text-[10px] uppercase">
                <span className="inline-flex items-center gap-1 font-bold text-ef-yellow">
                  <Sparkles className="h-3 w-3" /> 03 // FULLY MAXED
                </span>
                <span className="bg-ef-yellow/15 px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums text-ef-yellow">
                  {deltaSameMaxed.text}
                </span>
              </div>

              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-bold leading-none tabular-nums text-ef-yellow">
                  {formatDps(sameMaxedDps)}
                  <span className="ml-1 text-[10px] font-normal text-ef-muted">DPS</span>
                </span>
                {maxedRankBadge && (
                  <span
                    title={`Estimated #${maxedRankBadge.estRank.toLocaleString()} out of ${maxedRankBadge.totalSquads.toLocaleString()} squads (${
                      maxedPotMode === 'all_p5' ? 'All P5' : 'All P0'
                    } global bell curve)`}
                    className="shrink-0 border border-ef-yellow/40 bg-ef-yellow/10 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tabular-nums text-ef-yellow"
                  >
                    TOP {maxedRankBadge.topPct < 10 ? maxedRankBadge.topPct.toFixed(1) : Math.round(maxedRankBadge.topPct)}%
                  </span>
                )}
              </div>

              <div className="mt-2.5 h-1.5 w-full bg-ef-void">
                <div
                  style={{ width: `${Math.min(100, (sameMaxedDps / maxBarDps) * 100)}%` }}
                  className="h-full bg-ef-yellow transition-all duration-300"
                />
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
              <div
                className="inline-flex bg-ef-void p-0.5 font-mono text-[9px]"
                onClick={(e) => e.stopPropagation()}
              >
                {(
                  [
                    { id: 'mine', label: 'MY POT' },
                    { id: 'all_p0', label: 'ALL P0' },
                    { id: 'all_p5', label: 'ALL P5' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setMaxedPotMode(m.id);
                      setInspectStage('same_maxed');
                      onChangeSubView('dossier');
                    }}
                    className={`px-1.5 py-0.5 font-bold uppercase transition ${
                      maxedPotMode === m.id
                        ? 'bg-ef-yellow text-ef-void'
                        : 'text-ef-dim hover:text-ef-ink'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <span className="font-mono text-[9px] text-ef-dim">
                {maxedEval?.bestAltPilotTeam
                  ? `+${Math.round(
                      ((maxedEval.bestAltPilotTeam.totalDps - sameMaxedDps) /
                        Math.max(1, sameMaxedDps)) *
                        100
                    )}% w/ ${
                      OPERATORS_BY_ID.get(maxedEval.bestAltPilotTeam.controlledId)?.name ?? 'Alt'
                    } Pilot`
                  : 'Lv90 · Sk12 · 3/3 Art · 6/6/3'}
              </span>
            </div>
          </div>

          {/* STAGE 04: BEST NEW SQUAD (SELF-CONTAINED OWNED | ALL OPS TOGGLE) */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => handleSelectStage('best_new')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleSelectStage('best_new');
              }
            }}
            className={`flex cursor-pointer flex-col justify-between border p-3.5 text-left transition ${
              subView === 'dossier' && inspectStage === 'best_new'
                ? 'border-ef-ok bg-ef-elevated'
                : 'border-ef-border bg-ef-well/90 hover:border-ef-ok/60'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase">
                <span className="font-bold text-ef-ok">04 // BEST NEW SQUAD</span>
                <span className="bg-ef-ok/15 px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums text-ef-ok">
                  {deltaBestNew.text}
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold leading-none tabular-nums text-ef-ink">
                {formatDps(bestNewDps)}
                <span className="ml-1 text-[10px] font-normal text-ef-muted">DPS</span>
              </div>
              <div className="mt-2.5 h-1.5 w-full bg-ef-void">
                <div
                  style={{ width: `${Math.min(100, (bestNewDps / maxBarDps) * 100)}%` }}
                  className="h-full bg-ef-ok transition-all duration-300"
                />
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
              <div
                className="inline-flex bg-ef-void p-0.5 font-mono text-[9px]"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    setBestNewScope('all');
                    setInspectStage('best_new');
                    onChangeSubView('dossier');
                  }}
                  className={`px-1.5 py-0.5 font-bold uppercase transition ${
                    bestNewScope === 'all'
                      ? 'bg-ef-ok text-ef-void'
                      : 'text-ef-dim hover:text-ef-ink'
                  }`}
                >
                  ALL OPS
                </button>
                <button
                  type="button"
                  disabled={settings.ownedOperators.length < 4}
                  onClick={() => {
                    setBestNewScope('owned');
                    setInspectStage('best_new');
                    onChangeSubView('dossier');
                  }}
                  className={`px-1.5 py-0.5 font-bold uppercase transition disabled:cursor-not-allowed disabled:opacity-40 ${
                    bestNewScope === 'owned'
                      ? 'bg-ef-ok text-ef-void'
                      : 'text-ef-dim hover:text-ef-ink'
                  }`}
                >
                  OWNED ({settings.ownedOperators.length})
                </button>
              </div>
              <p className="min-w-0 flex-1 truncate text-right font-mono text-[9.5px] text-ef-muted">
                {bestForPilot
                  ? bestForPilot.members.map((m) => m.operator.name).join(' + ')
                  : 'Computing...'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* SUB-VIEW SWITCHER: BUILD DOSSIER vs UPGRADE ROADMAP */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-ef-border bg-ef-panel px-3 py-2">
        <div className="inline-flex items-center gap-1 bg-ef-void p-0.5 font-mono text-[11px]">
          <button
            type="button"
            onClick={() => onChangeSubView('dossier')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-bold uppercase tracking-wider transition ${
              subView === 'dossier'
                ? 'ef-chamfer-sm bg-ef-yellow text-ef-void'
                : 'text-ef-muted hover:text-ef-ink'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5 shrink-0" />
            <span>BUILD DOSSIER</span>
            <span className="hidden sm:inline"> · {activeStageTitle}</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeSubView('upgrades')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-bold uppercase tracking-wider transition ${
              subView === 'upgrades'
                ? 'ef-chamfer-sm bg-ef-yellow text-ef-void'
                : 'text-ef-muted hover:text-ef-ink'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            UPGRADE ROADMAP [{upgradeCount}]
          </button>
        </div>

        {subView === 'dossier' && (
          <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
            {(
              [
                { id: 'current', label: '01 CURRENT' },
                { id: 'same_opt', label: '02 OPT GEAR' },
                { id: 'same_maxed', label: '03 MAXED' },
                { id: 'best_new', label: '04 BEST NEW' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setInspectStage(s.id)}
                className={`border px-2 py-1 font-bold uppercase transition ${
                  inspectStage === s.id
                    ? 'border-ef-yellow bg-ef-yellow/15 text-ef-yellow'
                    : 'border-ef-border bg-ef-well text-ef-muted hover:text-ef-ink'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ACTIVE SUB-VIEW CONTENT */}
      {subView === 'upgrades' ? (
        <UpgradeLadderView
          embedded
          squadName={squadName}
          baseline={baseline}
          result={upgradeResult}
          isComputing={isUpgradesComputing}
          useAccountInvestment={useAccountInvestment}
          hasSyncedInvestment={hasSyncedInvestment}
          operatorInvestments={operatorInvestments}
          onToggleAccountInvestment={onToggleAccountInvestment}
          onOpenSyncModal={onOpenSyncModal}
          onInspectKit={onInspectKit}
          onApplySwapOperator={onApplySwapOperator}
        />
      ) : activeStageTeam ? (
        <TeamDetail
          team={activeStageTeam}
          settings={activeStageSettings}
          baselineDps={inspectStage === 'current' ? undefined : currentDps}
          baselineLabel="Current Setup"
          onSelectPilot={onSelectPilot}
          onInspectKit={onInspectKit}
          onShareTeam={onShareTeam}
          shareCopied={shareCopied}
        />
      ) : (
        <div className="ef-frame border border-ef-border bg-ef-panel p-8 text-center font-mono text-xs uppercase text-ef-dim">
          COMPUTING SQUAD BUILD DOSSIER...
        </div>
      )}

      {/* OPERATOR MATRIX MODAL FOR SWAPPING ANY SQUAD SLOT */}
      <PilotSelectorModal
        open={pickingSlotIdx !== null}
        selectedId={pickingSlotIdx !== null ? allSlots[pickingSlotIdx] : ''}
        rosterMode="all"
        ownedOperators={settings.ownedOperators}
        operatorPotentials={settings.operatorPotentials}
        title={
          pickingSlotIdx === 0
            ? 'SELECT SQUAD PILOT (SLOT 01)'
            : pickingSlotIdx !== null
              ? `SELECT AI TEAMMATE (SLOT 0${pickingSlotIdx + 1})`
              : 'SELECT OPERATOR'
        }
        onSelect={(opId) => {
          if (pickingSlotIdx !== null) updateSlot(pickingSlotIdx, opId);
        }}
        onClose={() => setPickingSlotIdx(null)}
      />
    </div>
  );
}

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, RefreshCw, RotateCcw, Wrench } from 'lucide-react';
import { GAME_DATA, OPERATORS_BY_ID } from '../engine/optimizer';
import { findBestTeamsAsync } from '../engine/workerClient';
import type {
  BaselineEvalResult,
  BaselineSquad,
  CustomGearOverride,
  OptimizerSettings,
  SavedSquadPreset,
  TeamResult,
} from '../types';
import { formatDeltaPct, formatDps } from './constants';
import { OperatorPlate } from './components/OperatorPlate';
import { SavedPresetsBar } from './components/SavedPresetsBar';
import { SectionHeader } from './components/SectionHeader';
import { GearPartIcon, WeaponTypeIcon } from './icons/EndfieldIcons';
import { TeamDetail } from './TeamDetail';

interface BaselineCompareViewProps {
  baseline: BaselineSquad;
  baselineEval: BaselineEvalResult | null;
  isBaselineComputing: boolean;
  settings: OptimizerSettings;
  onChangeBaseline: (next: BaselineSquad) => void;
  onInspectKit?: (opId: string) => void;
  onSelectPilot?: (opId: string) => void;
  onOpenSyncModal?: () => void;
  savedPresets?: SavedSquadPreset[];
  activePresetId?: string | null;
  onLoadPreset?: (preset: SavedSquadPreset) => void;
  onSavePreset?: (name: string) => void;
  onDeletePreset?: (id: string) => void;
  onCopyShareLink?: () => void;
  shareCopied?: boolean;
  onShareTeam?: (team: TeamResult) => void;
}

const BODIES = GAME_DATA.gearPieces.filter((p) => p.part === 'body');
const GLOVES = GAME_DATA.gearPieces.filter((p) => p.part === 'gloves');
const KITS = GAME_DATA.gearPieces.filter((p) => p.part === 'kit');

export function BaselineCompareView({
  baseline,
  baselineEval,
  isBaselineComputing,
  settings,
  onChangeBaseline,
  onInspectKit,
  onSelectPilot,
  onOpenSyncModal,
  savedPresets = [],
  activePresetId = null,
  onLoadPreset,
  onSavePreset,
  onDeletePreset,
  onCopyShareLink,
  shareCopied = false,
  onShareTeam,
}: BaselineCompareViewProps) {
  const [inspectTab, setInspectTab] = useState<'current' | 'same_opt' | 'best_new'>('best_new');
  const [openSlots, setOpenSlots] = useState<Record<number, boolean>>({});
  const [bestForPilot, setBestForPilot] = useState<TeamResult | null>(null);
  const [isBestComputing, setIsBestComputing] = useState<boolean>(false);

  // Compute best squad for baseline pilot asynchronously via Web Worker
  useEffect(() => {
    if (!baseline.controlledId || !OPERATORS_BY_ID.has(baseline.controlledId)) {
      setBestForPilot(null);
      setIsBestComputing(false);
      return;
    }
    let cancelled = false;
    setIsBestComputing(true);
    findBestTeamsAsync(baseline.controlledId, settings, 3)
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
  }, [baseline.controlledId, settings]);

  const allSlots = [baseline.controlledId, ...baseline.teammateIds];

  const updateSlot = (slotIdx: number, newId: string) => {
    const next = [...allSlots];
    const existingIdx = next.indexOf(newId);
    if (existingIdx !== -1 && existingIdx !== slotIdx) {
      next[existingIdx] = next[slotIdx];
    }
    next[slotIdx] = newId;

    const validSet = new Set(next);
    const prunedWeapons: Record<string, string> = {};
    for (const [opId, wId] of Object.entries(baseline.customWeapons)) {
      if (validSet.has(opId)) prunedWeapons[opId] = wId;
    }
    const prunedGear: Record<string, CustomGearOverride> = {};
    for (const [opId, g] of Object.entries(baseline.customGear)) {
      if (validSet.has(opId) && g && Object.keys(g).length > 0) {
        prunedGear[opId] = g;
      }
    }

    onChangeBaseline({
      controlledId: next[0],
      teammateIds: [next[1], next[2], next[3]],
      customWeapons: prunedWeapons,
      customGear: prunedGear,
    });
  };

  const setCustomWeapon = (opId: string, weaponId: string) => {
    const nextW = { ...baseline.customWeapons };
    if (!weaponId) delete nextW[opId];
    else nextW[opId] = weaponId;
    onChangeBaseline({ ...baseline, customWeapons: nextW });
  };

  const setCustomGearPart = (
    opId: string,
    part: keyof CustomGearOverride,
    pieceId: string
  ) => {
    const existing: CustomGearOverride = { ...(baseline.customGear[opId] || {}) };
    if (!pieceId) {
      delete existing[part];
    } else {
      existing[part] = pieceId;
    }

    const nextGear = { ...baseline.customGear };
    if (Object.keys(existing).length === 0) {
      delete nextGear[opId];
    } else {
      nextGear[opId] = existing;
    }

    onChangeBaseline({
      ...baseline,
      customGear: nextGear,
    });
  };

  const clearCustomGear = () => {
    onChangeBaseline({ ...baseline, customWeapons: {}, customGear: {} });
  };

  const anySlotOpen = [0, 1, 2, 3].some((i) => openSlots[i]);
  const toggleAllSlots = () => {
    const nextVal = !anySlotOpen;
    setOpenSlots({ 0: nextVal, 1: nextVal, 2: nextVal, 3: nextVal });
  };

  const hasCustomOverrides =
    Object.keys(baseline.customWeapons).length > 0 ||
    Object.keys(baseline.customGear).length > 0;

  const currentDps = baselineEval?.currentAsIs.totalDps || 0;
  const sameOptDps = baselineEval?.sameTeamOptimized.totalDps || 0;
  const bestNewDps = bestForPilot?.totalDps || 0;
  const maxDps = Math.max(currentDps, sameOptDps, bestNewDps, 1);

  const deltaSameOpt = formatDeltaPct(sameOptDps, currentDps);
  const deltaBestNew = formatDeltaPct(bestNewDps, currentDps);
  const deltaVsSameOpt = formatDeltaPct(bestNewDps, sameOptDps);

  const activeTeam =
    inspectTab === 'current'
      ? baselineEval?.currentAsIs
      : inspectTab === 'same_opt'
        ? baselineEval?.sameTeamOptimized
        : bestForPilot;

  return (
    <div className="space-y-5">
      {/* SAVED SQUAD PRESETS & SHARE BAR */}
      {onLoadPreset && onSavePreset && onDeletePreset && onCopyShareLink && (
        <SavedPresetsBar
          presets={savedPresets}
          activePresetId={activePresetId}
          onLoadPreset={onLoadPreset}
          onSaveCurrent={onSavePreset}
          onDeletePreset={onDeletePreset}
          onCopyShareLink={onCopyShareLink}
          shareCopied={shareCopied}
        />
      )}

      {/* 01 · BASELINE SQUAD CONFIGURATION */}
      <section className="ef-frame border border-ef-border bg-ef-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeader
            index="01"
            title="BASELINE SQUAD CONFIGURATION"
            subtitle="LOCK CURRENT 4-OP SETUP + OPTIONAL GEAR OVERRIDES"
            className="flex-1"
          />
          <div className="flex flex-wrap items-center gap-2">
            {onOpenSyncModal && (
              <button
                onClick={onOpenSyncModal}
                className="ef-chamfer-sm inline-flex items-center gap-1.5 border border-ef-yellow/60 bg-ef-yellow/12 px-2.5 py-1 font-mono text-[11px] font-bold uppercase text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                SYNC UID / SKPORT
              </button>
            )}
            <button
              onClick={toggleAllSlots}
              className={`ef-chamfer-sm inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono text-[11px] font-bold uppercase transition ${
                anySlotOpen
                  ? 'border-ef-yellow bg-ef-yellow/15 text-ef-yellow'
                  : 'border-ef-border-hi bg-ef-well text-ef-muted hover:border-ef-yellow hover:text-ef-ink'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              {anySlotOpen ? 'COLLAPSE ALL GEAR' : 'CUSTOMIZE GEAR'}
            </button>
            {hasCustomOverrides && (
              <button
                onClick={clearCustomGear}
                className="inline-flex items-center gap-1 border border-ef-danger/40 bg-ef-danger/10 px-2.5 py-1 font-mono text-[11px] font-semibold uppercase text-ef-danger transition hover:bg-ef-danger hover:text-ef-void"
              >
                <RotateCcw className="h-3 w-3" /> RESET OVERRIDES
              </button>
            )}
          </div>
        </div>

        {/* 4-Slot Tactical Squad Strip */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {allSlots.map((opId, idx) => {
            const op = OPERATORS_BY_ID.get(opId);
            const weaponsForOp = op
              ? GAME_DATA.weapons.filter((w) => w.weaponType === op.weaponType)
              : [];
            const customW = baseline.customWeapons[opId] || '';
            const customG = baseline.customGear[opId];
            const overrideCount =
              (customW ? 1 : 0) +
              (customG?.bodyId ? 1 : 0) +
              (customG?.glovesId ? 1 : 0) +
              (customG?.kit1Id ? 1 : 0) +
              (customG?.kit2Id ? 1 : 0);
            const isOpen = Boolean(openSlots[idx]);

            return (
              <div
                key={idx}
                className={`border transition ${
                  idx === 0
                    ? 'border-ef-yellow/60 bg-ef-elevated/80'
                    : 'border-ef-border bg-ef-well'
                }`}
              >
                <div className="flex flex-col p-3">
                  <div className="flex h-4 items-center justify-between gap-2 font-mono text-[10px] uppercase">
                    <span className={`whitespace-nowrap ${idx === 0 ? 'font-bold text-ef-yellow' : 'text-ef-dim'}`}>
                      0{idx + 1} // {idx === 0 ? 'PILOT' : 'AI UNIT'}
                    </span>
                    {overrideCount > 0 && (
                      <span className="shrink-0 whitespace-nowrap bg-ef-cyan/15 px-1.5 py-0.2 text-[9px] font-bold text-ef-cyan">
                        {overrideCount} CUSTOM
                      </span>
                    )}
                  </div>

                  <div className="mt-2 flex items-center gap-2">
                    {op && <OperatorPlate operator={op} size="sm" isPilot={idx === 0} />}
                    <select
                      value={opId}
                      onChange={(e) => updateSlot(idx, e.target.value)}
                      className="h-10 min-w-0 flex-1 truncate border border-ef-border-hi bg-ef-panel px-2 font-display text-xs font-bold text-ef-ink focus:border-ef-yellow focus:outline-none"
                    >
                      {GAME_DATA.operators.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.rarity}★ {o.element})
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    onClick={() => setOpenSlots((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                    className="mt-2.5 flex w-full items-center justify-between border border-ef-border bg-ef-panel/80 px-2 py-1 font-mono text-[10px] uppercase text-ef-muted transition hover:border-ef-border-hi hover:text-ef-ink"
                  >
                    <span>
                      {overrideCount > 0
                        ? `GEAR OVERRIDES (${overrideCount}/5)`
                        : 'AUTO OPTIMAL LOADOUT'}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="h-3 w-3 text-ef-yellow" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                  </button>
                </div>

                {/* Collapsible Per-Slot Custom Weapon & Gear Tray */}
                {isOpen && op && (
                  <div className="space-y-2 border-t border-ef-border bg-ef-panel/70 p-3 font-mono text-[11px]">
                    <div>
                      <label className="flex items-center gap-1 text-[10px] uppercase text-ef-dim">
                        <WeaponTypeIcon weaponType={op.weaponType} size={11} className="text-ef-yellow" />
                        WEAPON
                      </label>
                      <select
                        value={customW}
                        onChange={(e) => setCustomWeapon(opId, e.target.value)}
                        className="mt-1 w-full border border-ef-border bg-ef-well px-2 py-1 text-xs text-ef-ink focus:border-ef-yellow focus:outline-none"
                      >
                        <option value="">Auto Optimal Weapon</option>
                        {weaponsForOp.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name} ({w.rarity}★)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="flex items-center gap-1 text-[10px] uppercase text-ef-dim">
                        <GearPartIcon part="body" size={11} className="text-ef-cyan" />
                        01 // BODY
                      </label>
                      <select
                        value={customG?.bodyId || ''}
                        onChange={(e) => setCustomGearPart(opId, 'bodyId', e.target.value)}
                        className="mt-1 w-full border border-ef-border bg-ef-well px-2 py-1 text-xs text-ef-ink focus:border-ef-yellow focus:outline-none"
                      >
                        <option value="">Auto Optimal Body</option>
                        {BODIES.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.suitName || 'Flex'})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="flex items-center gap-1 text-[10px] uppercase text-ef-dim">
                        <GearPartIcon part="gloves" size={11} className="text-ef-cyan" />
                        02 // GLOVES
                      </label>
                      <select
                        value={customG?.glovesId || ''}
                        onChange={(e) => setCustomGearPart(opId, 'glovesId', e.target.value)}
                        className="mt-1 w-full border border-ef-border bg-ef-well px-2 py-1 text-xs text-ef-ink focus:border-ef-yellow focus:outline-none"
                      >
                        <option value="">Auto Optimal Gloves</option>
                        {GLOVES.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.suitName || 'Flex'})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="flex items-center gap-1 text-[10px] uppercase text-ef-dim">
                          <GearPartIcon part="kit1" size={11} className="text-ef-cyan" />
                          03 // KIT I
                        </label>
                        <select
                          value={customG?.kit1Id || ''}
                          onChange={(e) => setCustomGearPart(opId, 'kit1Id', e.target.value)}
                          className="mt-1 w-full border border-ef-border bg-ef-well px-1.5 py-1 text-[11px] text-ef-ink focus:border-ef-yellow focus:outline-none"
                        >
                          <option value="">Auto Optimal</option>
                          {KITS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="flex items-center gap-1 text-[10px] uppercase text-ef-dim">
                          <GearPartIcon part="kit2" size={11} className="text-ef-cyan" />
                          04 // KIT II
                        </label>
                        <select
                          value={customG?.kit2Id || ''}
                          onChange={(e) => setCustomGearPart(opId, 'kit2Id', e.target.value)}
                          className="mt-1 w-full border border-ef-border bg-ef-well px-1.5 py-1 text-[11px] text-ef-ink focus:border-ef-yellow focus:outline-none"
                        >
                          <option value="">Auto Optimal</option>
                          {KITS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 02 · UNIFIED 3-STAGE BENCHMARK PROGRESSION BAR */}
      <section className="ef-frame border border-ef-border bg-ef-panel p-4">
        <SectionHeader
          index="02"
          title="BENCHMARK PROGRESSION TELEMETRY"
          right={
            (isBaselineComputing || isBestComputing) && (
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-ef-yellow">
                <span className="ef-pulse-beacon h-2 w-2 bg-ef-yellow" />
                COMPUTING...
              </span>
            )
          }
        />

        <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-3">
          {/* STAGE 01: CURRENT SETUP */}
          <button
            onClick={() => setInspectTab('current')}
            className={`relative border p-3.5 text-left transition ${
              inspectTab === 'current'
                ? 'border-ef-yellow bg-ef-elevated ef-chamfer-tr'
                : 'border-ef-border bg-ef-well hover:border-ef-border-hi'
            }`}
          >
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-bold uppercase tracking-wider">
              <span className={inspectTab === 'current' ? 'text-ef-yellow' : 'text-ef-muted'}>
                01 // CURRENT SETUP
              </span>
              <span className="border border-ef-border bg-ef-panel px-1.5 py-0.2 text-ef-dim">
                BASELINE
              </span>
            </div>

            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-ef-ink">
              {baselineEval ? formatDps(currentDps) : '—'}
              <span className="ml-1 text-[11px] font-normal text-ef-muted">DPS</span>
            </div>

            {/* Normalized Progress Bar */}
            <div className="mt-2 h-2 w-full bg-ef-void">
              <div
                style={{ width: `${Math.min(100, (currentDps / maxDps) * 100)}%` }}
                className="h-full bg-ef-muted transition-all duration-300"
              />
            </div>

            <div className="mt-2.5 truncate font-mono text-[11px] text-ef-muted">
              {baselineEval
                ? baselineEval.currentAsIs.members.map((m) => m.operator.name).join(' + ')
                : 'Evaluating current baseline...'}
            </div>
          </button>

          {/* STAGE 02: SAME SQUAD + OPTIMAL GEAR */}
          <button
            onClick={() => setInspectTab('same_opt')}
            className={`relative border p-3.5 text-left transition ${
              inspectTab === 'same_opt'
                ? 'border-ef-cyan bg-ef-elevated ef-chamfer-tr'
                : 'border-ef-border bg-ef-well hover:border-ef-border-hi'
            }`}
          >
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-bold uppercase tracking-wider">
              <span className="text-ef-cyan">02 // SAME SQUAD + OPTIMAL GEAR</span>
              <span
                className={`px-1.5 py-0.2 tabular-nums ${
                  deltaSameOpt.positive
                    ? 'bg-ef-ok/15 text-ef-ok'
                    : 'border border-ef-border bg-ef-panel text-ef-dim'
                }`}
              >
                {deltaSameOpt.text}
              </span>
            </div>

            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-ef-ink">
              {baselineEval ? formatDps(sameOptDps) : '—'}
              <span className="ml-1 text-[11px] font-normal text-ef-muted">DPS</span>
            </div>

            {/* Normalized Progress Bar */}
            <div className="mt-2 h-2 w-full bg-ef-void">
              <div
                style={{ width: `${Math.min(100, (sameOptDps / maxDps) * 100)}%` }}
                className="h-full bg-ef-cyan transition-all duration-300"
              />
            </div>

            <div className="mt-2.5 font-mono text-[11px] text-ef-muted">
              Upgrade weapons & 3+1 T4 gear only — keep exact 4 operators.
            </div>
          </button>

          {/* STAGE 03: BEST NEW SQUAD */}
          <button
            onClick={() => setInspectTab('best_new')}
            className={`relative border p-3.5 text-left transition ${
              inspectTab === 'best_new'
                ? 'border-ef-ok bg-ef-elevated ef-chamfer-tr'
                : 'border-ef-border bg-ef-well hover:border-ef-border-hi'
            }`}
          >
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-bold uppercase tracking-wider">
              <span className="text-ef-ok">03 // BEST NEW SQUAD</span>
              <span
                className={`px-1.5 py-0.2 tabular-nums ${
                  deltaBestNew.positive
                    ? 'bg-ef-ok/15 text-ef-ok'
                    : 'border border-ef-border bg-ef-panel text-ef-dim'
                }`}
              >
                {deltaBestNew.text}
              </span>
            </div>

            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-ef-ink">
              {bestForPilot ? formatDps(bestNewDps) : '—'}
              <span className="ml-1 text-[11px] font-normal text-ef-muted">DPS</span>
            </div>

            {/* Normalized Progress Bar */}
            <div className="mt-2 h-2 w-full bg-ef-void">
              <div
                style={{ width: `${Math.min(100, (bestNewDps / maxDps) * 100)}%` }}
                className={`h-full transition-all duration-300 ${
                  isBestComputing ? 'ef-hazard-animated' : 'bg-ef-ok'
                }`}
              />
            </div>

            <div className="mt-2 truncate font-mono text-[11px] text-ef-ink">
              {bestForPilot
                ? bestForPilot.members.map((m) => m.operator.name).join(' + ')
                : isBestComputing
                  ? 'Solving optimal squad...'
                  : 'No valid squad in current filter'}
            </div>
            <div className="mt-0.5 font-mono text-[10px] tabular-nums text-ef-dim">
              {deltaVsSameOpt.text} VS STAGE 02 ·{' '}
              {settings.rosterMode === 'owned' ? 'OWNED POOL' : 'ALL OPS BiS'}
            </div>
          </button>
        </div>
      </section>

      {/* INSPECTED STAGE SQUAD DOSSIER */}
      {activeTeam && (
        <TeamDetail
          team={activeTeam}
          settings={settings}
          baselineDps={inspectTab === 'current' ? undefined : currentDps}
          baselineLabel="Current Setup"
          onShareTeam={onShareTeam}
          shareCopied={shareCopied}
          onInspectKit={onInspectKit}
          onSelectPilot={onSelectPilot}
        />
      )}
    </div>
  );
}

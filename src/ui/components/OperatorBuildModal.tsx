import { useEffect, useMemo, useState } from 'react';
import { BookOpen, RotateCcw, Save, Shield, Sparkles, Swords, X } from 'lucide-react';
import { BASE_DATA, levelToBreakStage } from '../../engine/dijiangOptimizer';
import { GAME_DATA, WEAPONS_BY_ID } from '../../engine/optimizer';
import type {
  AttributeKey,
  CustomGearOverride,
  GearSlotKey,
  OperatorInvestment,
  OperatorRaw,
} from '../../types';
import { ELEMENT_STYLES, RARITY_COLORS } from '../constants';
import { ElementIcon, GearPartIcon, ProfessionIcon, WeaponTypeIcon } from '../icons/EndfieldIcons';
import { playSfx } from '../sfx/endfieldSfx';
import { EssenceIcon, GearIcon, WeaponIcon } from './ItemIcon';
import { OperatorPlate } from './OperatorPlate';

interface OperatorBuildModalProps {
  operator: OperatorRaw | null;
  owned: boolean;
  potential: number;
  investment?: OperatorInvestment;
  weaponPotentials: Record<string, number>;
  onSave: (payload: {
    opId: string;
    potential: number;
    investment: OperatorInvestment;
    weaponPotential?: { weaponId: string; pot: number };
  }) => void;
  onClearInvestment: (opId: string) => void;
  onInspectKit?: (opId: string) => void;
  /** True when a higher-priority modal (like Kit Inspector) is stacked on top */
  escapeDisabled?: boolean;
  onClose: () => void;
}

const BODIES = GAME_DATA.gearPieces
  .filter((p) => p.part === 'body')
  .sort((a, b) => (a.suitName || 'zzz').localeCompare(b.suitName || 'zzz') || a.name.localeCompare(b.name));
const GLOVES = GAME_DATA.gearPieces
  .filter((p) => p.part === 'gloves')
  .sort((a, b) => (a.suitName || 'zzz').localeCompare(b.suitName || 'zzz') || a.name.localeCompare(b.name));
const KITS = GAME_DATA.gearPieces
  .filter((p) => p.part === 'kit')
  .sort((a, b) => (a.suitName || 'zzz').localeCompare(b.suitName || 'zzz') || a.name.localeCompare(b.name));

const PIECES_BY_ID = new Map(GAME_DATA.gearPieces.map((p) => [p.id, p]));
const SUITS_BY_ID = new Map(GAME_DATA.gearSuits.map((s) => [s.id, s]));

const ATTR_LABELS: Record<AttributeKey, string> = {
  str: 'STR',
  agi: 'AGI',
  int: 'INT',
  wil: 'WIL',
};

function inferAttrNodeStage(inv: OperatorInvestment | undefined): number {
  if (!inv) return 4;
  if (inv.attributeNodeStage !== undefined) {
    return Math.max(0, Math.min(4, Math.round(inv.attributeNodeStage)));
  }
  const lv = inv.level ?? 90;
  if (lv >= 85) return 4;
  if (lv >= 80) return 3;
  if (inv.promotion !== undefined) return Math.max(0, Math.min(4, inv.promotion));
  if (lv >= 60) return 2;
  if (lv >= 40) return 1;
  return 0;
}

function formatPromoBonus(stageBonus: Record<AttributeKey, number> | undefined): string {
  if (!stageBonus) return 'Base (0)';
  const parts = (['str', 'agi', 'int', 'wil'] as AttributeKey[])
    .filter((k) => (stageBonus[k] ?? 0) > 0)
    .map((k) => `+${stageBonus[k]} ${ATTR_LABELS[k]}`);
  return parts.length > 0 ? parts.join(' · ') : 'Base (0)';
}

function inferDijiangNodes(
  opId: string | undefined,
  inv: OperatorInvestment | undefined
): [number, number] {
  if (inv?.dijiangSkillNodes) {
    return [
      Math.max(0, Math.min(2, Math.round(inv.dijiangSkillNodes[0]))),
      Math.max(0, Math.min(2, Math.round(inv.dijiangSkillNodes[1]))),
    ];
  }
  const slots = opId ? BASE_DATA.operatorShipSkills[opId] : undefined;
  if (!slots || slots.length === 0) return [0, 0];
  const lv = inv?.level ?? 90;
  const brk = inv?.promotion !== undefined ? inv.promotion : levelToBreakStage(lv);
  const out: [number, number] = [0, 0];
  for (const sl of slots) {
    let best = 0;
    for (const t of sl.tiers) {
      if (brk >= t.breakStage) best = Math.max(best, t.level);
    }
    if (sl.slotIndex === 0 || sl.slotIndex === 1) out[sl.slotIndex] = best;
  }
  return out;
}

const ROMAN_RANKS = ['—', 'I', 'II', 'III'] as const;

function inferTalentLevels(
  op: OperatorRaw | null,
  inv: OperatorInvestment | undefined
): [number, number] {
  const max0 = Math.max(1, op?.talents[0]?.maxLevel ?? 2);
  const max1 = Math.max(1, op?.talents[1]?.maxLevel ?? 2);
  if (inv?.talentLevels) {
    return [
      Math.max(0, Math.min(max0, Math.round(inv.talentLevels[0] ?? 0))),
      Math.max(0, Math.min(max1, Math.round(inv.talentLevels[1] ?? 0))),
    ];
  }
  if (inv?.unlockedTalents) {
    return [inv.unlockedTalents[0] ? max0 : 0, inv.unlockedTalents[1] ? max1 : 0];
  }
  const lv = inv?.level ?? 90;
  const brk = inv?.promotion !== undefined ? inv.promotion : levelToBreakStage(lv);
  const pickForSlot = (idx: 0 | 1, maxLv: number): number => {
    const tiers = op?.talents[idx]?.tiers;
    if (tiers && tiers.length > 0) {
      let best = 0;
      for (const t of tiers) {
        if (brk >= t.breakStage) best = Math.max(best, t.level);
      }
      return Math.min(maxLv, best);
    }
    return idx === 0 ? (lv >= 20 ? maxLv : 0) : lv >= 60 ? maxLv : 0;
  };
  return [pickForSlot(0, max0), pickForSlot(1, max1)];
}

/** Authentic Endfield Ability Matrix circular arc medallion (0..maxLevel segments) */
function AbilityMatrixMedallion({
  rank,
  maxRank,
}: {
  rank: number;
  maxRank: number;
}) {
  const clampedMax = Math.max(1, Math.min(3, maxRank));
  const clampedRank = Math.max(0, Math.min(clampedMax, rank));
  const isMax = clampedRank >= clampedMax;
  const isPartial = clampedRank > 0 && !isMax;
  const r = 14.5;
  const circ = 2 * Math.PI * r;
  const gap = clampedMax === 1 ? 0 : 4;
  const segLen = Math.max(2, (circ - gap * clampedMax) / clampedMax);

  return (
    <div
      className="relative flex h-9 w-9 shrink-0 items-center justify-center"
      aria-hidden="true"
    >
      <svg viewBox="0 0 36 36" className="h-9 w-9 -rotate-90">
        {Array.from({ length: clampedMax }).map((_, i) => {
          const filled = i < clampedRank;
          const offset = -(i * (segLen + gap));
          return (
            <circle
              key={i}
              cx="18"
              cy="18"
              r={r}
              fill="none"
              strokeWidth={filled ? 2.8 : 2}
              strokeDasharray={`${segLen} ${circ}`}
              strokeDashoffset={offset}
              className="transition-all duration-150"
              stroke={
                filled
                  ? isMax
                    ? '#FFE600'
                    : '#ECEEF0'
                  : 'rgba(255,255,255,0.16)'
              }
            />
          );
        })}
      </svg>
      <span
        className={`absolute font-mono text-[10.5px] font-bold tracking-tight ${
          isMax
            ? 'text-ef-yellow'
            : isPartial
              ? 'text-ef-ink'
              : 'text-ef-dim'
        }`}
      >
        {ROMAN_RANKS[clampedRank] ?? clampedRank}
      </span>
    </div>
  );
}

export function OperatorBuildModal({
  operator,
  owned,
  potential,
  investment,
  weaponPotentials,
  onSave,
  onClearInvestment,
  onInspectKit,
  escapeDisabled = false,
  onClose,
}: OperatorBuildModalProps) {
  const [pot, setPot] = useState<number>(potential);
  const [level, setLevel] = useState<number>(investment?.level ?? 90);
  const [attrStage, setAttrStage] = useState<number>(inferAttrNodeStage(investment));
  const [talentLevels, setTalentLevels] = useState<[number, number]>(() =>
    inferTalentLevels(operator, investment)
  );
  const [dijiangNodes, setDijiangNodes] = useState<[number, number]>(() =>
    inferDijiangNodes(operator?.id, investment)
  );
  const [skills, setSkills] = useState({
    basic: investment?.skillLevels.basic ?? 9,
    battle: investment?.skillLevels.battle ?? 9,
    combo: investment?.skillLevels.combo ?? 9,
    ultimate: investment?.skillLevels.ultimate ?? 9,
  });

  const [weaponId, setWeaponId] = useState<string>(investment?.equippedWeaponId ?? '');
  const [weaponLevel, setWeaponLevel] = useState<number>(investment?.equippedWeaponLevel ?? 90);
  const [weaponRefine, setWeaponRefine] = useState<number>(
    investment?.equippedWeaponRefine ??
      (investment?.equippedWeaponId ? (weaponPotentials[investment.equippedWeaponId] ?? 0) : 0)
  );
  const [essence, setEssence] = useState<[number, number, number]>(
    investment?.essenceRanks ? [...investment.essenceRanks] : [0, 0, 0]
  );

  const [gear, setGear] = useState<CustomGearOverride>({
    bodyId: investment?.equippedGear?.bodyId ?? '',
    glovesId: investment?.equippedGear?.glovesId ?? '',
    kit1Id: investment?.equippedGear?.kit1Id ?? '',
    kit2Id: investment?.equippedGear?.kit2Id ?? '',
  });
  const [artifice, setArtifice] = useState<Record<GearSlotKey, number>>({
    body: investment?.gearArtificeBySlot?.body ?? 0,
    gloves: investment?.gearArtificeBySlot?.gloves ?? 0,
    kit1: investment?.gearArtificeBySlot?.kit1 ?? 0,
    kit2: investment?.gearArtificeBySlot?.kit2 ?? 0,
  });

  // Reset form when switching operator
  useEffect(() => {
    if (!operator) return;
    setPot(potential);
    const lv = investment?.level ?? 90;
    setLevel(lv);
    setAttrStage(inferAttrNodeStage(investment));
    setTalentLevels(inferTalentLevels(operator, investment));
    setDijiangNodes(inferDijiangNodes(operator.id, investment));
    setSkills({
      basic: investment?.skillLevels.basic ?? 9,
      battle: investment?.skillLevels.battle ?? 9,
      combo: investment?.skillLevels.combo ?? 9,
      ultimate: investment?.skillLevels.ultimate ?? 9,
    });
    const wId = investment?.equippedWeaponId ?? '';
    setWeaponId(wId);
    setWeaponLevel(investment?.equippedWeaponLevel ?? lv);
    setWeaponRefine(
      investment?.equippedWeaponRefine ?? (wId ? (weaponPotentials[wId] ?? 0) : 0)
    );
    setEssence(investment?.essenceRanks ? [...investment.essenceRanks] : [0, 0, 0]);
    setGear({
      bodyId: investment?.equippedGear?.bodyId ?? '',
      glovesId: investment?.equippedGear?.glovesId ?? '',
      kit1Id: investment?.equippedGear?.kit1Id ?? '',
      kit2Id: investment?.equippedGear?.kit2Id ?? '',
    });
    setArtifice({
      body: investment?.gearArtificeBySlot?.body ?? 0,
      gloves: investment?.gearArtificeBySlot?.gloves ?? 0,
      kit1: investment?.gearArtificeBySlot?.kit1 ?? 0,
      kit2: investment?.gearArtificeBySlot?.kit2 ?? 0,
    });
  }, [operator?.id, investment, potential, weaponPotentials]);

  // Close on Escape (only when no stacked child modal like Kit Inspector is open above us)
  useEffect(() => {
    if (!operator || escapeDisabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [operator, escapeDisabled, onClose]);

  const compatibleWeapons = useMemo(() => {
    if (!operator) return [];
    return GAME_DATA.weapons
      .filter((w) => w.weaponType === operator.weaponType)
      .sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name));
  }, [operator]);

  const activeSuit = useMemo(() => {
    const counts = new Map<string, number>();
    for (const id of [gear.bodyId, gear.glovesId, gear.kit1Id, gear.kit2Id]) {
      if (!id) continue;
      const p = PIECES_BY_ID.get(id);
      if (p?.suitId) counts.set(p.suitId, (counts.get(p.suitId) ?? 0) + 1);
    }
    for (const [suitId, cnt] of counts.entries()) {
      if (cnt >= 3) return SUITS_BY_ID.get(suitId) ?? null;
    }
    return null;
  }, [gear]);

  if (!operator) return null;

  const el = ELEMENT_STYLES[operator.element];
  const selectedWeapon = weaponId ? WEAPONS_BY_ID.get(weaponId) ?? null : null;

  const handleSave = () => {
    const cleanGear: CustomGearOverride = {};
    if (gear.bodyId) cleanGear.bodyId = gear.bodyId;
    if (gear.glovesId) cleanGear.glovesId = gear.glovesId;
    if (gear.kit1Id) cleanGear.kit1Id = gear.kit1Id;
    if (gear.kit2Id) cleanGear.kit2Id = gear.kit2Id;

    const clampedLv = Math.max(1, Math.min(90, Math.round(level) || 1));
    const clampedWpnLv = Math.max(1, Math.min(90, Math.round(weaponLevel) || 1));
    const clampSk = (v: number) => Math.max(1, Math.min(12, Math.round(v) || 1));
    const promo = levelToBreakStage(clampedLv);

    const shipSlots = BASE_DATA.operatorShipSkills[operator.id];
    const maxT0 = Math.max(1, operator.talents[0]?.maxLevel ?? 2);
    const maxT1 = Math.max(1, operator.talents[1]?.maxLevel ?? 2);
    const clampedTalents: [number, number] = [
      Math.max(0, Math.min(maxT0, Math.round(talentLevels[0] ?? 0))),
      Math.max(0, Math.min(maxT1, Math.round(talentLevels[1] ?? 0))),
    ];
    const nextInv: OperatorInvestment = {
      level: clampedLv,
      promotion: Math.max(promo, attrStage),
      attributeNodeStage: attrStage,
      talentLevels: clampedTalents,
      unlockedTalents: [clampedTalents[0] > 0, clampedTalents[1] > 0],
      ...(shipSlots && shipSlots.length > 0
        ? { dijiangSkillNodes: [dijiangNodes[0], dijiangNodes[1]] as [number, number] }
        : {}),
      skillLevels: {
        basic: clampSk(skills.basic),
        battle: clampSk(skills.battle),
        combo: clampSk(skills.combo),
        ultimate: clampSk(skills.ultimate),
      },
      equippedWeaponId: weaponId || undefined,
      equippedWeaponLevel: weaponId ? clampedWpnLv : undefined,
      equippedWeaponRefine: weaponId ? weaponRefine : undefined,
      essenceRanks: weaponId ? [essence[0], essence[1], essence[2]] : undefined,
      equippedGear: Object.keys(cleanGear).length > 0 ? cleanGear : undefined,
      gearArtificeBySlot: { ...artifice },
      source: 'manual',
      updatedAt: new Date().toISOString(),
    };

    onSave({
      opId: operator.id,
      potential: pot,
      investment: nextInv,
      weaponPotential: weaponId ? { weaponId, pot: weaponRefine } : undefined,
    });
    onClose();
  };

  const gearSlots: Array<{
    key: GearSlotKey;
    field: keyof CustomGearOverride;
    label: string;
    part: 'body' | 'gloves' | 'kit1' | 'kit2';
    options: typeof BODIES;
  }> = [
    { key: 'body', field: 'bodyId', label: '01 // BODY', part: 'body', options: BODIES },
    { key: 'gloves', field: 'glovesId', label: '02 // GLOVES', part: 'gloves', options: GLOVES },
    { key: 'kit1', field: 'kit1Id', label: '03 // KIT I', part: 'kit1', options: KITS },
    { key: 'kit2', field: 'kit2Id', label: '04 // KIT II', part: 'kit2', options: KITS },
  ];

  const skillRows: Array<{
    key: keyof typeof skills;
    tag: string;
    name: string;
  }> = [
    { key: 'basic', tag: 'BASIC', name: operator.skills.basic?.name || 'Basic Attack' },
    { key: 'battle', tag: 'BATTLE', name: operator.skills.battle?.name || 'Battle Skill' },
    { key: 'combo', tag: 'COMBO', name: operator.skills.combo?.name || 'Combo Skill' },
    { key: 'ultimate', tag: 'ULTIMATE', name: operator.skills.ultimate?.name || 'Ultimate' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Edit build for ${operator.name}`}
        className="ef-frame flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden border border-ef-yellow/55 bg-ef-panel shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Accent Bar */}
        <div className="flex h-[3px] w-full shrink-0">
          <div className="ef-hazard-bar w-20 shrink-0" />
          <div className="flex-1 bg-ef-yellow/35" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-2.5 border-b border-ef-border bg-ef-void/90 px-4 py-3 sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <OperatorPlate operator={operator} size="md" unowned={!owned} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                <span className="font-bold uppercase tracking-wider text-ef-yellow">
                  [ // MANIFEST BUILD EDITOR ]
                </span>
                <span className={`font-bold ${RARITY_COLORS[operator.rarity]}`}>
                  {operator.rarity}★
                </span>
                <span className={`inline-flex items-center gap-1 border px-1.5 py-0.2 ${el.badge}`}>
                  <ElementIcon element={operator.element} size={10} />
                  {operator.element}
                </span>
                <span className="inline-flex items-center gap-1 border border-ef-border bg-ef-well px-1.5 py-0.2 text-ef-muted">
                  <ProfessionIcon profession={operator.profession} size={10} />
                  {operator.profession}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <h2 className="truncate font-display text-lg font-bold uppercase tracking-wide text-ef-ink">
                  {operator.name}
                </h2>
                {onInspectKit && (
                  <button
                    type="button"
                    onClick={() => onInspectKit(operator.id)}
                    className="inline-flex items-center gap-1 border border-ef-border bg-ef-well px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
                  >
                    <BookOpen className="h-3 w-3" /> KIT
                  </button>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close build editor"
            className="flex h-8 w-8 shrink-0 items-center justify-center border border-ef-border-hi bg-ef-well text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* SECTION 1: LEVEL, POTENTIAL & SKILLS */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Level + Potential + Talent Nodes (5/12) */}
            <div className="space-y-3 border border-ef-border bg-ef-well/70 p-3.5 lg:col-span-5">
              <div className="flex items-center justify-between border-b border-ef-border pb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-yellow">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> 01 // LEVEL &amp; POTENTIAL
                </span>
                <span className="text-ef-dim">LV {level} · P{pot}</span>
              </div>

              {/* Level input + quick presets */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="font-mono text-[10px] uppercase text-ef-muted">
                    OPERATOR LEVEL (1–90)
                  </label>
                  <div className="inline-flex gap-1 font-mono text-[10px]">
                    {[1, 60, 80, 90].map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => {
                          setLevel(lv);
                          setAttrStage(lv >= 85 ? 4 : lv >= 80 ? 3 : lv >= 60 ? 2 : lv >= 40 ? 1 : 0);
                          setTalentLevels(
                            inferTalentLevels(operator, {
                              level: lv,
                              skillLevels: skills,
                            })
                          );
                        }}
                        className={`border px-1.5 py-0.5 font-bold transition ${
                          level === lv
                            ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                            : 'border-ef-border bg-ef-panel text-ef-muted hover:text-ef-ink'
                        }`}
                      >
                        {lv}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="range"
                    min={1}
                    max={90}
                    value={level}
                    onChange={(e) => setLevel(Number(e.target.value))}
                    className="flex-1 accent-ef-yellow"
                  />
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={level}
                    onChange={(e) =>
                      setLevel(Math.max(1, Math.min(90, Number(e.target.value) || 1)))
                    }
                    className="w-16 border border-ef-border-hi bg-ef-panel px-2 py-1 text-center font-mono text-xs font-bold tabular-nums text-ef-ink focus:border-ef-yellow focus:outline-none"
                  />
                </div>
              </div>

              {/* Potential P0..P5 */}
              <div>
                <div className="font-mono text-[10px] uppercase text-ef-muted">POTENTIAL</div>
                <div className="mt-1.5 grid grid-cols-6 gap-1">
                  {[0, 1, 2, 3, 4, 5].map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => setPot(lv)}
                      className={`py-1 font-mono text-xs font-bold transition ${
                        pot === lv
                          ? 'bg-ef-yellow text-ef-void'
                          : 'border border-ef-border bg-ef-panel text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      P{lv}
                    </button>
                  ))}
                </div>
              </div>

              {/* Attribute Increase Talent Nodes (0..4) */}
              <div className="border-t border-ef-border/70 pt-2.5">
                <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                  <span className="uppercase text-ef-muted">ATTRIBUTE TALENT NODES</span>
                  <span className="font-bold text-ef-cyan">
                    {formatPromoBonus(operator.promoAttrByStage?.[attrStage])}
                  </span>
                </div>
                <div className="mt-1.5 grid grid-cols-5 gap-1">
                  {[0, 1, 2, 3, 4].map((st) => (
                    <button
                      key={st}
                      type="button"
                      title={formatPromoBonus(operator.promoAttrByStage?.[st])}
                      onClick={() => setAttrStage(st)}
                      className={`py-1 font-mono text-[10px] font-bold transition ${
                        attrStage === st
                          ? 'bg-ef-cyan text-ef-void'
                          : 'border border-ef-border bg-ef-panel text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      {st}/4
                    </button>
                  ))}
                </div>
              </div>

              {/* Combat Talents — Ability Matrix Multi-Level Medallions */}
              {operator.talents.length > 0 && (
                <div className="space-y-1.5 border-t border-ef-border/70 pt-2.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                    <span className="uppercase text-ef-muted">COMBAT TALENT NODES</span>
                    {investment?.talentLevels && (
                      <span className="text-[9px] font-bold uppercase text-ef-ok">
                        {investment.source === 'skport'
                          ? 'SYNCED · SKPORT'
                          : investment.source === 'enka'
                            ? 'SYNCED · ENKA'
                            : 'CUSTOM SAVED'}
                      </span>
                    )}
                  </div>
                  {operator.talents.slice(0, 2).map((tal, idx) => {
                    const maxLv = Math.max(1, tal.maxLevel ?? 2);
                    const curLv = Math.max(0, Math.min(maxLv, talentLevels[idx] ?? 0));
                    const isMax = curLv >= maxLv;
                    const isPartial = curLv > 0 && !isMax;
                    const activeTier =
                      tal.tiers?.find((t) => t.level === curLv) ??
                      (curLv > 0 ? tal.tiers?.[tal.tiers.length - 1] : undefined);
                    const nextTier = tal.tiers?.find((t) => t.level === Math.max(1, curLv));
                    const tierDesc = activeTier?.desc ?? tal.desc;
                    const rankOptions = Array.from({ length: maxLv + 1 }, (_, i) => i);

                    return (
                      <div
                        key={tal.id}
                        title={tierDesc}
                        className={`relative flex items-center justify-between gap-2.5 overflow-hidden border px-2.5 py-2 font-mono transition ${
                          isMax
                            ? 'ef-halftone-max border-ef-yellow/55 bg-ef-panel/90'
                            : isPartial
                              ? 'ef-halftone-partial border-ef-border-hi bg-ef-panel/85'
                              : 'border-ef-border bg-ef-panel/65'
                        }`}
                      >
                        <div className="relative z-10 flex min-w-0 items-center gap-2.5">
                          <AbilityMatrixMedallion rank={curLv} maxRank={maxLv} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`truncate text-[10.5px] font-bold ${
                                  curLv > 0 ? 'text-ef-ink' : 'text-ef-dim'
                                }`}
                              >
                                {tal.name}
                              </span>
                              <span
                                className={`shrink-0 text-[9px] font-bold ${
                                  isMax
                                    ? 'text-ef-yellow'
                                    : isPartial
                                      ? 'text-ef-ink'
                                      : 'text-ef-dim'
                                }`}
                              >
                                {curLv}/{maxLv}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[9px] text-ef-muted">
                              {curLv === 0
                                ? `Locked${nextTier ? ` (E${nextTier.breakStage})` : ''} — ${nextTier?.desc ?? tal.desc}`
                                : tierDesc}
                            </div>
                          </div>
                        </div>

                        <div className="relative z-10 flex shrink-0 gap-0.5">
                          {rankOptions.map((lv) => {
                            const selected = curLv === lv;
                            return (
                              <button
                                key={lv}
                                type="button"
                                aria-label={`${tal.name} ${lv === 0 ? 'OFF' : `Rank ${ROMAN_RANKS[lv]}`}`}
                                onClick={() => {
                                  playSfx('tick');
                                  setTalentLevels((prev) =>
                                    idx === 0 ? [lv, prev[1]] : [prev[0], lv]
                                  );
                                }}
                                className={`border px-1.5 py-0.5 text-[9.5px] font-bold transition ${
                                  selected
                                    ? lv === 0
                                      ? 'border-ef-border-hi bg-ef-elevated text-ef-ink'
                                      : lv === maxLv
                                        ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                                        : 'border-ef-ink bg-ef-ink text-ef-void'
                                    : 'border-ef-border bg-ef-well text-ef-muted hover:border-ef-border-hi hover:text-ef-ink'
                                }`}
                              >
                                {lv === 0 ? 'OFF' : ROMAN_RANKS[lv]}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Dijiang Ship Talent Nodes (0..2 per skill slot) */}
              {(BASE_DATA.operatorShipSkills[operator.id]?.length ?? 0) > 0 && (
                <div className="space-y-1.5 border-t border-ef-border/70 pt-2.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                    <span className="uppercase text-ef-muted">DIJIANG SHIP TALENT NODES</span>
                    {investment?.dijiangSkillNodes && (
                      <span className="text-[9px] font-bold uppercase text-ef-ok">
                        {investment.source === 'skport'
                          ? 'SYNCED · SKPORT'
                          : investment.source === 'enka'
                            ? 'SYNCED · ENKA'
                            : 'CUSTOM SAVED'}
                      </span>
                    )}
                  </div>
                  {BASE_DATA.operatorShipSkills[operator.id].map((sl) => {
                    const curLv = dijiangNodes[sl.slotIndex] ?? 0;
                    const activeTier = sl.tiers.find((t) => t.level === curLv);
                    const previewTier = activeTier ?? sl.tiers[0];
                    const roomTag =
                      previewTier.roomType === 'control_nexus'
                        ? 'NEXUS'
                        : previewTier.roomType === 'mfg'
                          ? 'MFG'
                          : previewTier.roomType === 'growth'
                            ? 'GROWTH'
                            : 'RECEPTION';
                    return (
                      <div
                        key={sl.slotIndex}
                        title={previewTier.desc}
                        className="flex items-center justify-between gap-2 border border-ef-border bg-ef-panel/80 px-2.5 py-1.5 font-mono text-[10px]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="shrink-0 border border-ef-border-hi bg-ef-well px-1 py-0.2 text-[8.5px] font-bold uppercase text-ef-cyan">
                              {roomTag}
                            </span>
                            <span className="truncate font-semibold text-ef-ink">
                              {previewTier.name}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[9px] text-ef-muted">
                            {activeTier
                              ? activeTier.desc
                              : `Locked — ${sl.tiers[0].desc}`}
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-0.5">
                          {[0, 1, 2].map((lv) => (
                            <button
                              key={lv}
                              type="button"
                              onClick={() =>
                                setDijiangNodes((prev) =>
                                  sl.slotIndex === 0 ? [lv, prev[1]] : [prev[0], lv]
                                )
                              }
                              className={`border px-1.5 py-0.5 text-[9px] font-bold transition ${
                                curLv === lv
                                  ? lv === 0
                                    ? 'border-ef-border-hi bg-ef-elevated text-ef-ink'
                                    : 'border-ef-yellow bg-ef-yellow text-ef-void'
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
              )}
            </div>

            {/* Skill Levels 1..12 (7/12) */}
            <div className="space-y-3 border border-ef-border bg-ef-well/70 p-3.5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ef-border pb-2 font-mono text-[10px]">
                <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-ef-yellow">
                  <Swords className="h-3.5 w-3.5" /> 02 // SKILL RANKS (1–12)
                </span>
                <div className="inline-flex gap-1">
                  {[
                    { label: 'ALL 1', val: 1 },
                    { label: 'ALL 9', val: 9 },
                    { label: 'ALL 12', val: 12 },
                  ].map((p) => (
                    <button
                      key={p.val}
                      type="button"
                      onClick={() =>
                        setSkills({
                          basic: p.val,
                          battle: p.val,
                          combo: p.val,
                          ultimate: p.val,
                        })
                      }
                      className="border border-ef-border-hi bg-ef-panel px-2 py-0.5 text-[9.5px] font-bold uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {skillRows.map((row) => {
                  const val = skills[row.key];
                  return (
                    <div
                      key={row.key}
                      className="border border-ef-border bg-ef-panel/90 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-ef-cyan">
                          {row.tag}
                        </span>
                        <span
                          className={`font-mono text-xs font-bold tabular-nums ${
                            val >= 12
                              ? 'text-ef-yellow'
                              : val >= 9
                                ? 'text-ef-ok'
                                : 'text-ef-ink'
                          }`}
                        >
                          RANK {val}
                        </span>
                      </div>
                      <div
                        className="mt-0.5 truncate font-display text-xs font-bold text-ef-ink"
                        title={row.name}
                      >
                        {row.name}
                      </div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setSkills((s) => ({
                              ...s,
                              [row.key]: Math.max(1, s[row.key] - 1),
                            }))
                          }
                          className="h-6 w-6 shrink-0 border border-ef-border-hi bg-ef-well font-mono text-xs font-bold text-ef-ink hover:border-ef-yellow"
                        >
                          −
                        </button>
                        <input
                          type="range"
                          min={1}
                          max={12}
                          value={val}
                          onChange={(e) =>
                            setSkills((s) => ({
                              ...s,
                              [row.key]: Number(e.target.value),
                            }))
                          }
                          className="min-w-0 w-full flex-1 accent-ef-yellow"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSkills((s) => ({
                              ...s,
                              [row.key]: Math.min(12, s[row.key] + 1),
                            }))
                          }
                          className="h-6 w-6 shrink-0 border border-ef-border-hi bg-ef-well font-mono text-xs font-bold text-ef-ink hover:border-ef-yellow"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Equipped Weapon & Essence */}
              <div className="border-t border-ef-border pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                  <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-ef-yellow">
                    <WeaponTypeIcon weaponType={operator.weaponType} size={12} />
                    03 // EQUIPPED WEAPON &amp; ESSENCE
                  </span>
                  {selectedWeapon && (
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => setEssence([0, 0, 0])}
                        className="border border-ef-border-hi bg-ef-panel px-1.5 py-0.5 text-[9px] font-bold uppercase text-ef-muted hover:text-ef-ink"
                      >
                        ESS 0/0/0
                      </button>
                      <button
                        type="button"
                        onClick={() => setEssence([6, 6, 3])}
                        className="border border-ef-yellow/60 bg-ef-yellow/12 px-1.5 py-0.5 text-[9px] font-bold uppercase text-ef-yellow hover:bg-ef-yellow hover:text-ef-void"
                      >
                        MAX 6/6/3
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-2 flex items-center gap-2.5">
                  {selectedWeapon && <WeaponIcon weapon={selectedWeapon} size="sm" />}
                  <select
                    value={weaponId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setWeaponId(nextId);
                      if (nextId) {
                        setWeaponRefine(weaponPotentials[nextId] ?? 0);
                      }
                    }}
                    className="h-9 min-w-0 flex-1 border border-ef-border-hi bg-ef-panel px-2.5 font-mono text-xs text-ef-ink focus:border-ef-yellow focus:outline-none"
                  >
                    <option value="">Auto Optimal ({operator.weaponType})</option>
                    {compatibleWeapons.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.rarity}★ {w.name} (ATK {w.baseAtkLv90})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedWeapon && (
                  <div className="mt-2.5 space-y-2.5 border border-ef-border/80 bg-ef-panel/80 p-2.5">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {/* Weapon Level */}
                      <div>
                        <div className="flex items-center justify-between font-mono text-[9.5px] text-ef-muted">
                          <span>WEAPON LV (1–90)</span>
                          <span className="inline-flex gap-1">
                            {[1, 80, 90].map((lv) => (
                              <button
                                key={lv}
                                type="button"
                                onClick={() => setWeaponLevel(lv)}
                                className={`px-1 font-bold ${
                                  weaponLevel === lv
                                    ? 'bg-ef-yellow text-ef-void'
                                    : 'bg-ef-well text-ef-dim hover:text-ef-ink'
                                }`}
                              >
                                {lv}
                              </button>
                            ))}
                          </span>
                        </div>
                        <input
                          type="number"
                          min={1}
                          max={90}
                          value={weaponLevel}
                          onChange={(e) =>
                            setWeaponLevel(Math.max(1, Math.min(90, Number(e.target.value) || 1)))
                          }
                          className="mt-1 w-full border border-ef-border bg-ef-well px-2 py-1 font-mono text-xs font-bold tabular-nums text-ef-ink focus:border-ef-yellow focus:outline-none"
                        />
                      </div>

                      {/* Weapon Potential P0..P5 */}
                      <div>
                        <div className="font-mono text-[9.5px] uppercase text-ef-muted">
                          WEAPON POTENTIAL
                        </div>
                        <div className="mt-1 grid grid-cols-6 gap-1">
                          {[0, 1, 2, 3, 4, 5].map((lv) => (
                            <button
                              key={lv}
                              type="button"
                              onClick={() => setWeaponRefine(lv)}
                              className={`py-1 font-mono text-[10px] font-bold transition ${
                                weaponRefine === lv
                                  ? 'bg-ef-cyan text-ef-void'
                                  : 'border border-ef-border bg-ef-well text-ef-dim hover:text-ef-ink'
                              }`}
                            >
                              P{lv}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Essence Ranks [0..6, 0..6, 0..3] */}
                    <div className="grid grid-cols-3 gap-2 border-t border-ef-border/60 pt-2">
                      {(
                        [
                          {
                            idx: 0 as const,
                            max: 6,
                            label: selectedWeapon.essenceTerms.attr || 'Attr Slot 1',
                          },
                          {
                            idx: 1 as const,
                            max: 6,
                            label: selectedWeapon.essenceTerms.secondary || 'Stat Slot 2',
                          },
                          {
                            idx: 2 as const,
                            max: 3,
                            label: selectedWeapon.essenceTerms.skill || 'Skill Slot 3',
                          },
                        ] as const
                      ).map((slot) => (
                        <div key={slot.idx} className="bg-ef-well/80 p-1.5">
                          <div
                            className="flex items-center gap-1 truncate font-mono text-[9px] uppercase text-ef-muted"
                            title={slot.label}
                          >
                            <EssenceIcon rarity={5} size={11} />
                            <span className="truncate">{slot.label}</span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-1 font-mono text-xs">
                            <button
                              type="button"
                              onClick={() =>
                                setEssence((prev) => {
                                  const next: [number, number, number] = [...prev];
                                  next[slot.idx] = Math.max(0, next[slot.idx] - 1);
                                  return next;
                                })
                              }
                              className="h-5 w-5 border border-ef-border bg-ef-panel text-ef-ink hover:border-ef-yellow"
                            >
                              −
                            </button>
                            <span className="font-bold tabular-nums text-ef-yellow">
                              +{essence[slot.idx]}/{slot.max}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEssence((prev) => {
                                  const next: [number, number, number] = [...prev];
                                  next[slot.idx] = Math.min(slot.max, next[slot.idx] + 1);
                                  return next;
                                })
                              }
                              className="h-5 w-5 border border-ef-border bg-ef-panel text-ef-ink hover:border-ef-yellow"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* SECTION 2: EQUIPPED GEAR + PER-SLOT ARTIFICE (0/3 .. 3/3) */}
          <div className="border border-ef-border bg-ef-well/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ef-border pb-2.5 font-mono text-[10px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-ef-yellow">
                  <Shield className="h-3.5 w-3.5" /> 04 // EQUIPPED T4 GEAR &amp; ARTIFICE (0/3–3/3)
                </span>
                {activeSuit ? (
                  <span className="border border-ef-ok/50 bg-ef-ok/12 px-2 py-0.5 text-[9.5px] font-bold uppercase text-ef-ok">
                    3PC ACTIVE: {activeSuit.name}
                  </span>
                ) : (
                  <span className="border border-ef-border bg-ef-panel px-2 py-0.5 text-[9.5px] uppercase text-ef-dim">
                    NO 3PC SUIT ACTIVE
                  </span>
                )}
              </div>

              <div className="inline-flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setArtifice({ body: 0, gloves: 0, kit1: 0, kit2: 0 })}
                  className="border border-ef-border-hi bg-ef-panel px-2 py-0.5 text-[9.5px] font-bold uppercase text-ef-muted hover:text-ef-ink"
                >
                  ALL 0/3 ART
                </button>
                <button
                  type="button"
                  onClick={() => setArtifice({ body: 3, gloves: 3, kit1: 3, kit2: 3 })}
                  className="border border-ef-yellow/60 bg-ef-yellow/12 px-2 py-0.5 text-[9.5px] font-bold uppercase text-ef-yellow hover:bg-ef-yellow hover:text-ef-void"
                >
                  ALL 3/3 ART
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setGear({ bodyId: '', glovesId: '', kit1Id: '', kit2Id: '' })
                  }
                  className="border border-ef-danger/40 bg-ef-danger/10 px-2 py-0.5 text-[9.5px] font-bold uppercase text-ef-danger hover:bg-ef-danger hover:text-ef-void"
                >
                  AUTO GEAR
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {gearSlots.map((slot) => {
                const pieceId = gear[slot.field] || '';
                const piece = pieceId ? PIECES_BY_ID.get(pieceId) ?? null : null;
                const artVal = artifice[slot.key] ?? 0;

                return (
                  <div
                    key={slot.key}
                    className="border border-ef-border bg-ef-panel/90 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span className="inline-flex items-center gap-1.5 font-bold uppercase text-ef-cyan">
                        <GearPartIcon part={slot.part} size={11} />
                        {slot.label}
                      </span>
                      <div className="inline-flex items-center gap-1">
                        <span className="mr-0.5 text-[9px] uppercase text-ef-dim">ART</span>
                        {[0, 1, 2, 3].map((rank) => (
                          <button
                            key={rank}
                            type="button"
                            onClick={() =>
                              setArtifice((prev) => ({ ...prev, [slot.key]: rank }))
                            }
                            className={`h-5 w-5 font-mono text-[10px] font-bold transition ${
                              artVal === rank
                                ? rank === 3
                                  ? 'bg-ef-yellow text-ef-void'
                                  : 'bg-ef-cyan text-ef-void'
                                : 'border border-ef-border bg-ef-well text-ef-dim hover:text-ef-ink'
                            }`}
                          >
                            {rank}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="mt-2 flex items-center gap-2">
                      {piece && <GearIcon piece={piece} size="sm" />}
                      <select
                        value={pieceId}
                        onChange={(e) =>
                          setGear((prev) => ({ ...prev, [slot.field]: e.target.value }))
                        }
                        className="h-9 min-w-0 flex-1 border border-ef-border-hi bg-ef-well px-2 font-mono text-xs text-ef-ink focus:border-ef-yellow focus:outline-none"
                      >
                        <option value="">Auto Optimal {slot.label.slice(6)}</option>
                        {slot.options.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.suitName || 'Flex'})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ef-border bg-ef-void/90 px-4 py-3 font-mono text-xs">
          {investment ? (
            <button
              type="button"
              onClick={() => {
                onClearInvestment(operator.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 border border-ef-danger/45 bg-ef-danger/10 px-3 py-1.5 text-[11px] font-bold uppercase text-ef-danger transition hover:bg-ef-danger hover:text-ef-void"
            >
              <RotateCcw className="h-3.5 w-3.5" /> CLEAR CUSTOM BUILD
            </button>
          ) : (
            <span className="text-[10.5px] text-ef-dim">
              SAVING UPDATES ACCOUNT REALITY ACROSS MY SQUAD &amp; OPTIMIZER
            </span>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="border border-ef-border-hi bg-ef-well px-3.5 py-1.5 text-[11px] font-bold uppercase text-ef-muted hover:text-ef-ink"
            >
              CANCEL
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="ef-chamfer-sm inline-flex items-center gap-1.5 bg-ef-yellow px-4 py-1.5 text-[11px] font-bold uppercase text-ef-void transition hover:bg-ef-yellow-hot"
            >
              <Save className="h-3.5 w-3.5" /> SAVE BUILD
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

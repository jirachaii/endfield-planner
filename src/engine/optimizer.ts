import rawData from '../data/game-data.json';
import rawGlobalMetaSnapshot from '../data/global-meta-snapshot.json';
import {
  buildProvisionalKit,
  isProvisionalOperator,
  OPERATOR_KITS,
} from './operatorKits';
import {
  applyOperatorPotential,
  applyPotentialBonusToBag,
  type PotentialAdjustedKit,
} from './operatorPotentials';
import {
  applyBakedGearStats,
  applySuitBonus,
  applyWeaponSkills,
  applyWeaponSkillsExact,
  ARTS_INFLICT_MASK,
  ARTS_REACTION_MASK,
  bakeGearLoadoutStats,
  createEmptyStatBag,
  getElementDmgFromBag,
  getGearStats,
  getWeaponEssenceTargets,
  PHYS_STATUS_MASK,
  resetStatBag,
  STATUS_BIT,
  VULN_APPLY_MASK,
  type GearStatVector,
  type MemberContext,
  type NonStackStatKey,
  type StatBag,
} from './weaponGearEffects';
import type {
  AttributeKey,
  BaselineEvalResult,
  BaselineSquad,
  BuffEffect,
  ComboTrigger,
  CustomGearOverride,
  Element,
  FindBestTeamsResult,
  GameData,
  GearArtifice,
  GearLoadout,
  GearPieceRaw,
  GearSlotKey,
  GearSuitAlternative,
  GearSuitRaw,
  GlobalExtremeTeamsResult,
  MemberAlternatives,
  MemberResult,
  OperatorInvestment,
  OperatorKit,
  OperatorRaw,
  OperatorStats,
  OptimizerSettings,
  PotentialBreakpoint,
  RotationStep,
  StatusTag,
  TargetMode,
  TeamResult,
  UpgradeCategory,
  UpgradeEffortTier,
  UpgradeLadderResult,
  UpgradeRecommendation,
  WeaponAlternative,
  WeaponRaw,
} from '../types';

export { buildProvisionalKit, isProvisionalOperator };

export const GAME_DATA = rawData as unknown as GameData;

export const OPERATORS_BY_ID = new Map<string, OperatorRaw>(
  GAME_DATA.operators.map((o) => [o.id, o])
);
export const WEAPONS_BY_ID = new Map<string, WeaponRaw>(
  GAME_DATA.weapons.map((w) => [w.id, w])
);
export const SUITS_BY_ID = new Map<string, GearSuitRaw>(
  GAME_DATA.gearSuits.map((s) => [s.id, s])
);
export const PIECES_BY_ID = new Map<string, GearPieceRaw>(
  GAME_DATA.gearPieces.map((p) => [p.id, p])
);

const OP_INDEX_BY_ID = new Map<string, number>(
  GAME_DATA.operators.map((o, idx) => [o.id, idx])
);

const BODIES = GAME_DATA.gearPieces.filter((p) => p.part === 'body');
const GLOVES = GAME_DATA.gearPieces.filter((p) => p.part === 'gloves');
const KITS = GAME_DATA.gearPieces.filter((p) => p.part === 'kit');

const PIECES_BY_SUIT = new Map<
  string,
  { body: GearPieceRaw[]; gloves: GearPieceRaw[]; kit: GearPieceRaw[] }
>();
for (const suit of GAME_DATA.gearSuits) {
  PIECES_BY_SUIT.set(suit.id, {
    body: BODIES.filter((p) => p.suitId === suit.id),
    gloves: GLOVES.filter((p) => p.suitId === suit.id),
    kit: KITS.filter((p) => p.suitId === suit.id),
  });
}

const WEAPONS_BY_TYPE = new Map<string, WeaponRaw[]>();
for (const w of GAME_DATA.weapons) {
  const list = WEAPONS_BY_TYPE.get(w.weaponType) || [];
  list.push(w);
  WEAPONS_BY_TYPE.set(w.weaponType, list);
}

const CYCLE_SEC = 30;
export const PASSIVE_SP_PER_SEC = 8;
export const AI_BASIC_DPS_RATIO = 0.16;

export const M_LV_PHYS_90 = 1 + 89 / 392; // 1.2270408
export const M_LV_ARTS_90 = 1 + 89 / 196; // 1.4540816
export const M_LV_PHYS_80 = 1 + 79 / 392; // 1.2015306
export const M_LV_ARTS_80 = 1 + 79 / 196; // 1.4030612

export function calcEE(ai: number): number {
  return ai <= 0 ? 1 : 1 + (2 * ai) / (ai + 300);
}

const PROVISIONAL_KIT_CACHE = new Map<string, OperatorKit>();

export function getOperatorKit(id: string): OperatorKit {
  const bespoke = OPERATOR_KITS[id];
  if (bespoke) return bespoke;
  const cached = PROVISIONAL_KIT_CACHE.get(id);
  if (cached) return cached;
  const op = OPERATORS_BY_ID.get(id);
  if (!op) throw new Error(`Missing kit for operator ${id}`);
  const provisional = buildProvisionalKit(op);
  PROVISIONAL_KIT_CACHE.set(id, provisional);
  return provisional;
}

const SUSTAIN_OP_FLAGS = GAME_DATA.operators.map((o) => {
  const kit = getOperatorKit(o.id);
  return (
    kit.battle.inflicts.includes('heal') ||
    kit.battle.inflicts.includes('shield') ||
    kit.combo.inflicts.includes('heal') ||
    kit.combo.inflicts.includes('shield') ||
    kit.ultimate.inflicts.includes('heal') ||
    kit.ultimate.inflicts.includes('shield')
  );
});

const SUSTAIN_OP_SET = new Set<string>(
  GAME_DATA.operators.filter((_, idx) => SUSTAIN_OP_FLAGS[idx]).map((o) => o.id)
);

export function isSustainOperator(id: string): boolean {
  return SUSTAIN_OP_SET.has(id);
}

export function resolveOperatorPotential(opId: string, settings: OptimizerSettings): number {
  if (settings.potentialMode === 'all_p0') return 0;
  if (settings.potentialMode === 'all_p5') return 5;
  return Math.max(0, Math.min(5, settings.operatorPotentials?.[opId] ?? 0));
}

export function resolveWeaponCopyPotentials(
  weaponId: string,
  settings: OptimizerSettings
): number[] {
  if (settings.potentialMode === 'all_p0') return [0];
  if (settings.potentialMode === 'all_p5') return [5];
  const rawCopies = settings.weaponCopyPotentials?.[weaponId];
  if (Array.isArray(rawCopies) && rawCopies.length > 0) {
    return rawCopies
      .map((p) => Math.max(0, Math.min(5, Math.round(Number(p) || 0))))
      .sort((a, b) => b - a);
  }
  return [Math.max(0, Math.min(5, settings.weaponPotentials?.[weaponId] ?? 0))];
}

export function resolveWeaponPotential(
  weaponId: string,
  settings: OptimizerSettings,
  copyIndex = 0
): number {
  if (settings.potentialMode === 'all_p0') return 0;
  if (settings.potentialMode === 'all_p5') return 5;
  const rawCopies = settings.weaponCopyPotentials?.[weaponId];
  if (Array.isArray(rawCopies) && rawCopies.length > 0) {
    const sorted =
      rawCopies.length === 1
        ? rawCopies
        : [...rawCopies].sort((a, b) => b - a);
    const val = sorted[Math.min(copyIndex, sorted.length - 1)] ?? sorted[0] ?? 0;
    return Math.max(0, Math.min(5, Math.round(Number(val) || 0)));
  }
  return Math.max(0, Math.min(5, settings.weaponPotentials?.[weaponId] ?? 0));
}

export function resolveSquadWeaponPotentials(
  pilotIdx: number,
  weaponsArr: WeaponRaw[],
  settings: OptimizerSettings,
  outArr: number[] = [0, 0, 0, 0]
): number[] {
  if (settings.potentialMode === 'all_p0') {
    outArr[0] = 0; outArr[1] = 0; outArr[2] = 0; outArr[3] = 0;
    return outArr;
  }
  if (settings.potentialMode === 'all_p5') {
    outArr[0] = 5; outArr[1] = 5; outArr[2] = 5; outArr[3] = 5;
    return outArr;
  }

  const copyMap = settings.weaponCopyPotentials;
  const w0 = weaponsArr[0].id;
  const w1 = weaponsArr[1].id;
  const w2 = weaponsArr[2].id;
  const w3 = weaponsArr[3].id;
  const hasDup =
    w0 === w1 || w0 === w2 || w0 === w3 || w1 === w2 || w1 === w3 || w2 === w3;

  if (!copyMap || !hasDup) {
    outArr[0] = resolveWeaponPotential(w0, settings, 0);
    outArr[1] = resolveWeaponPotential(w1, settings, 0);
    outArr[2] = resolveWeaponPotential(w2, settings, 0);
    outArr[3] = resolveWeaponPotential(w3, settings, 0);
    return outArr;
  }

  // Assign highest-potential copy to Pilot first, then remaining slots in order
  const order = [pilotIdx];
  for (let i = 0; i < 4; i++) {
    if (i !== pilotIdx) order.push(i);
  }
  const copyIdxUsed = new Map<string, number>();
  for (let o = 0; o < 4; o++) {
    const slot = order[o];
    const wid = weaponsArr[slot].id;
    const used = copyIdxUsed.get(wid) ?? 0;
    outArr[slot] = resolveWeaponPotential(wid, settings, used);
    copyIdxUsed.set(wid, used + 1);
  }
  return outArr;
}

export function precomputeAdjustedKits(settings: OptimizerSettings): PotentialAdjustedKit[] {
  const targetMode: TargetMode = settings.targetMode ?? 'boss';
  return GAME_DATA.operators.map((op) => {
    const pot = resolveOperatorPotential(op.id, settings);
    return applyOperatorPotential(getOperatorKit(op.id), op, pot, targetMode);
  });
}

interface StatusRates {
  vulnPer30s: number;
  physStatusPer30s: number;
  elecInflictPer30s: number;
  heatInflictPer30s: number;
  cryoInflictPer30s: number;
  natureInflictPer30s: number;
  electrificationPer30s: number;
  combustionPer30s: number;
  solidificationPer30s: number;
  corrosionPer30s: number;
  artsReactionPer30s: number;
  artsInflictPer30s: number;
}

function resetRates(r: StatusRates): void {
  r.vulnPer30s = 0;
  r.physStatusPer30s = 0;
  r.elecInflictPer30s = 0;
  r.heatInflictPer30s = 0;
  r.cryoInflictPer30s = 0;
  r.natureInflictPer30s = 0;
  r.electrificationPer30s = 0;
  r.combustionPer30s = 0;
  r.solidificationPer30s = 0;
  r.corrosionPer30s = 0;
  r.artsReactionPer30s = 0;
  r.artsInflictPer30s = 0;
}

function checkComboMaxTriggers(
  trigger: ComboTrigger,
  opId: string,
  teamStatusMask: number,
  otherComboCastsEst: number,
  rates: StatusRates
): number {
  const hasAnyArtsInflict = rates.artsInflictPer30s >= 0.8;
  const hasAnyReaction = rates.artsReactionPer30s >= 0.6;

  switch (trigger) {
    case 'controlled_final_strike':
      return 12;
    case 'controlled_final_strike_on_electric':
      return rates.elecInflictPer30s + rates.electrificationPer30s >= 1.0 ? 10 : 0;
    case 'controlled_final_strike_on_phys_debuff':
      return (teamStatusMask & (STATUS_BIT.susceptibility | STATUS_BIT.breach)) !== 0 ||
        opId === 'chr_0015_lifeng'
        ? 10
        : 0;
    case 'controlled_final_strike_on_solidification':
      return rates.solidificationPer30s >= 0.8 ? 10 : 0;
    case 'controlled_final_strike_on_clean':
      return 2.2;
    case 'on_electrification_or_consume':
      return rates.electrificationPer30s >= 0.8
        ? Math.max(1, rates.electrificationPer30s * 1.6)
        : 0;
    case 'on_arts_reaction':
      return hasAnyReaction ? Math.max(1, rates.artsReactionPer30s * 1.3) : 0;
    case 'on_arts_infliction':
      return hasAnyArtsInflict ? rates.artsInflictPer30s : 0;
    case 'on_reaction_consume':
      return hasAnyReaction || (teamStatusMask & STATUS_BIT.originium_crystal) !== 0
        ? Math.max(1.5, rates.artsReactionPer30s)
        : 0;
    case 'on_heat_consume':
      return rates.heatInflictPer30s >= 1.2 &&
        (rates.combustionPer30s >= 0.5 || rates.artsReactionPer30s >= 0.8)
        ? rates.heatInflictPer30s
        : 0;
    case 'on_cryo_or_heat_consume':
      return rates.cryoInflictPer30s + rates.heatInflictPer30s >= 1.5
        ? rates.cryoInflictPer30s + rates.heatInflictPer30s
        : 0;
    case 'on_combustion_or_corrosion':
      return rates.combustionPer30s + rates.corrosionPer30s >= 0.8
        ? (rates.combustionPer30s + rates.corrosionPer30s) * 1.4
        : 0;
    case 'on_solidification':
      return rates.solidificationPer30s >= 0.8 ? rates.solidificationPer30s * 1.2 : 0;
    case 'on_cryo_stacks_3':
      return rates.cryoInflictPer30s >= 3.2 ? rates.cryoInflictPer30s / 2.5 : 0;
    case 'on_cryo_or_nature_stacks_2':
      return rates.cryoInflictPer30s + rates.natureInflictPer30s >= 2.0
        ? (rates.cryoInflictPer30s + rates.natureInflictPer30s) / 2
        : 0;
    case 'on_cryo_or_burst':
      return rates.cryoInflictPer30s >= 1.0 || rates.artsInflictPer30s >= 2.5
        ? Math.max(rates.cryoInflictPer30s, rates.artsInflictPer30s * 0.6)
        : 0;
    case 'on_nature_or_burst':
      return rates.natureInflictPer30s >= 1.0 || rates.artsInflictPer30s >= 2.5
        ? Math.max(rates.natureInflictPer30s, rates.artsInflictPer30s * 0.6)
        : 0;
    case 'on_nature_burst_signs':
      return rates.natureInflictPer30s >= 1.8 ||
        (opId === 'chr_0034_typhoea' && rates.natureInflictPer30s >= 1.2)
        ? Math.max(1.2, rates.natureInflictPer30s * 0.65)
        : 0;
    case 'on_vulnerability':
      return rates.vulnPer30s >= 1.0 ? rates.vulnPer30s : 0;
    case 'on_vulnerability_and_arts':
      return rates.vulnPer30s >= 1.2 && hasAnyArtsInflict
        ? Math.min(rates.vulnPer30s, rates.artsInflictPer30s)
        : 0;
    case 'on_vulnerability_3plus':
      return rates.vulnPer30s >= 3.5 ? rates.vulnPer30s / 2.5 : 0;
    case 'on_vulnerability_4':
      return rates.vulnPer30s >= 4.2 ? rates.vulnPer30s / 3.2 : 0;
    case 'on_crush_or_breach':
      return (teamStatusMask & (STATUS_BIT.crush | STATUS_BIT.breach)) !== 0 &&
        rates.vulnPer30s >= 1.2
        ? Math.min(3, rates.vulnPer30s * 0.75)
        : 0;
    case 'on_teammate_combo':
      return otherComboCastsEst >= 0.5 ? Math.min(6, otherComboCastsEst) : 0;
    case 'on_stagger':
      return 2.2;
    case 'on_controlled_hit':
      return 1.2;
    case 'on_own_battle_setup':
      return 3.0;
    case 'on_cc_on_marked':
      return rates.vulnPer30s >= 1.0 ||
        rates.solidificationPer30s >= 0.8 ||
        (teamStatusMask & STATUS_BIT.immobilization) !== 0
        ? 2.0
        : 0;
  }
}

function describeComboTriggerReason(
  trigger: ComboTrigger,
  ok: boolean,
  rates: StatusRates
): string {
  if (ok) {
    switch (trigger) {
      case 'controlled_final_strike':
        return 'Triggered reliably by Pilot Final Strikes';
      case 'controlled_final_strike_on_electric':
        return 'Pilot Final Strike on Electric/Electrified target';
      case 'controlled_final_strike_on_phys_debuff':
        return 'Pilot Final Strike on Physical Susceptibility/Breach';
      case 'controlled_final_strike_on_solidification':
        return 'Pilot Final Strike on Solidified target';
      case 'controlled_final_strike_on_clean':
        return 'Pilot Final Strike triggers Corrosion opener/cycle';
      case 'on_electrification_or_consume':
        return `Electrification events (~${rates.electrificationPer30s.toFixed(1)}×/30s)`;
      case 'on_arts_reaction':
        return `Triggered by squad Arts Reactions (~${rates.artsReactionPer30s.toFixed(1)}×/30s)`;
      case 'on_arts_infliction':
        return 'Triggered by squad Arts Inflictions';
      case 'on_reaction_consume':
        return 'Triggered when Reaction or Crystal is consumed';
      case 'on_heat_consume':
        return 'Triggered when Heat Infliction is consumed';
      case 'on_cryo_or_heat_consume':
        return 'Triggered when Cryo/Heat Infliction is consumed';
      case 'on_combustion_or_corrosion':
        return 'Triggered by Combustion or Corrosion';
      case 'on_solidification':
        return 'Triggered by Solidification';
      case 'on_cryo_stacks_3':
        return 'Triggered on 3+ Cryo Infliction stacks';
      case 'on_cryo_or_nature_stacks_2':
        return 'Triggered on 2+ Cryo/Nature stacks';
      case 'on_cryo_or_burst':
        return 'Triggered by Cryo Infliction or Arts Burst';
      case 'on_nature_or_burst':
        return 'Triggered by Nature Infliction or Arts Burst';
      case 'on_nature_burst_signs':
        return 'Triggered at max Signs from Nature Bursts';
      case 'on_vulnerability':
        return `Triggered on Vulnerability (~${rates.vulnPer30s.toFixed(1)} stacks/30s)`;
      case 'on_vulnerability_and_arts':
        return 'Triggered on Vulnerability + Arts Infliction';
      case 'on_vulnerability_3plus':
        return `Triggered at 3+ Vulnerability (~${rates.vulnPer30s.toFixed(1)} stacks/30s)`;
      case 'on_vulnerability_4':
        return `Triggered at 4 Vulnerability (~${rates.vulnPer30s.toFixed(1)} stacks/30s)`;
      case 'on_crush_or_breach':
        return `Crush/Breach consuming Vulnerability (~${rates.vulnPer30s.toFixed(1)} stacks/30s)`;
      case 'on_teammate_combo':
        return 'Triggered by any teammate Combo Skill';
      case 'on_stagger':
        return 'Triggered on enemy Stagger / Stagger Nodes';
      case 'on_controlled_hit':
        return 'Reactive trigger when Controlled Operator takes hits';
      case 'on_own_battle_setup':
        return 'Triggered after Pilot Final Strikes use Crystal';
      case 'on_cc_on_marked':
        return 'Triggered by Lift/Knock Down/Solidification on marked target';
    }
  } else {
    switch (trigger) {
      case 'controlled_final_strike_on_electric':
        return 'Needs Electric Infliction or Electrification on target';
      case 'controlled_final_strike_on_phys_debuff':
        return 'Needs Physical Susceptibility or Breach';
      case 'controlled_final_strike_on_solidification':
        return 'Needs Solidification on target';
      case 'on_electrification_or_consume':
        return 'Requires reliable Electrification source in squad';
      case 'on_arts_reaction':
        return 'Requires an Arts Reaction (Electrification/Combustion/Corrosion/Solidification)';
      case 'on_arts_infliction':
        return 'Requires Arts Infliction in squad';
      case 'on_reaction_consume':
        return 'Requires Reaction or Originium Crystal consumption';
      case 'on_heat_consume':
        return 'Requires Heat Infliction consumption';
      case 'on_cryo_or_heat_consume':
        return 'Requires Cryo or Heat Infliction';
      case 'on_combustion_or_corrosion':
        return 'Requires Combustion or Corrosion';
      case 'on_solidification':
        return 'Requires Solidification';
      case 'on_cryo_stacks_3':
        return 'Needs strong Cryo Infliction stacking (2+ Cryo appliers)';
      case 'on_cryo_or_nature_stacks_2':
        return 'Requires 2+ Cryo or Nature Infliction';
      case 'on_cryo_or_burst':
        return 'Requires Cryo Infliction or Arts Burst';
      case 'on_nature_or_burst':
        return 'Requires Nature Infliction or Arts Burst';
      case 'on_nature_burst_signs':
        return 'Requires Nature Infliction / Nature Bursts';
      case 'on_vulnerability':
        return 'Requires Lift / Knock Down / Vulnerability';
      case 'on_vulnerability_and_arts':
        return 'Requires both Vulnerability AND Arts Infliction';
      case 'on_vulnerability_3plus':
        return 'Needs 2+ Vulnerability stackers (Lift/Knock Down)';
      case 'on_vulnerability_4':
        return 'Needs heavy Vulnerability stacking (4 stacks)';
      case 'on_crush_or_breach':
        return 'Requires Vulnerability stacks (Lift/Knock Down) for Breach/Crush to consume';
      case 'on_teammate_combo':
        return 'Needs at least one teammate Combo triggering';
      case 'on_cc_on_marked':
        return 'Requires Lift, Knock Down, Solidification, or Immobilization';
      default:
        return 'Condition not met';
    }
  }
}

export interface LoadoutMap {
  weapons: Record<string, WeaponRaw>;
  gear: Record<string, GearLoadout>;
}

export interface BakedGearCandidate {
  loadout: GearLoadout;
  gearStats: GearStatVector;
}

const GEAR_CANDIDATE_CACHE = new Map<string, BakedGearCandidate[]>();
const FAST_GEAR_CANDIDATE_CACHE = new Map<string, BakedGearCandidate[]>();
const BAKED_VEC_BY_LOADOUT = new WeakMap<GearLoadout, { base?: GearStatVector; max?: GearStatVector }>();
const BAKED_VEC_BY_KEY = new Map<string, GearStatVector>();

function getBakedGearStats(gear: GearLoadout, artifice: GearArtifice): GearStatVector {
  let pair = BAKED_VEC_BY_LOADOUT.get(gear);
  if (pair) {
    const hit = artifice === 'max' ? pair.max : pair.base;
    if (hit) return hit;
  } else {
    pair = {};
    BAKED_VEC_BY_LOADOUT.set(gear, pair);
  }
  const key = `${gear.body.id}|${gear.gloves.id}|${gear.kit1.id}|${gear.kit2.id}|${artifice}`;
  let vec = BAKED_VEC_BY_KEY.get(key);
  if (!vec) {
    vec = bakeGearLoadoutStats(gear.body, gear.gloves, gear.kit1, gear.kit2, artifice);
    BAKED_VEC_BY_KEY.set(key, vec);
  }
  if (artifice === 'max') pair.max = vec;
  else pair.base = vec;
  return vec;
}

function createEmptyGearStatVector(): GearStatVector {
  return {
    str: 0,
    agi: 0,
    int: 0,
    wil: 0,
    mainAttrPct: 0,
    subAttrPct: 0,
    critRate: 0,
    artsIntensity: 0,
    ultGainEff: 0,
    basicDmgPct: 0,
    battleDmgPct: 0,
    comboDmgPct: 0,
    ultDmgPct: 0,
    physDmgPct: 0,
    heatDmgPct: 0,
    electricDmgPct: 0,
    cryoDmgPct: 0,
    natureDmgPct: 0,
    staggerDmgPct: 0,
    healOutPct: 0,
  };
}

function applyBlendedPieceToVec(
  out: GearStatVector,
  piece: GearPieceRaw,
  rank0to3: number
): void {
  const t = rank0to3 <= 0 ? 0 : rank0to3 >= 3 ? 1 : rank0to3 / 3;
  const b = piece.statsBase;
  const m = piece.statsMax;
  const mix = (k: string): number => {
    const bv = b[k] || 0;
    const mv = m[k] || 0;
    return bv + (mv - bv) * t;
  };
  if (b.Str || m.Str) out.str += mix('Str');
  if (b.Agi || m.Agi) out.agi += mix('Agi');
  if (b.Wisd || m.Wisd) out.int += mix('Wisd');
  if (b.Will || m.Will) out.wil += mix('Will');
  if (b.Main || m.Main) out.mainAttrPct += mix('Main');
  if (b.Sub || m.Sub) out.subAttrPct += mix('Sub');
  if (b.CriticalRate || m.CriticalRate) out.critRate += mix('CriticalRate');
  if (b.PhysicalAndSpellInflictionEnhance || m.PhysicalAndSpellInflictionEnhance) {
    out.artsIntensity += mix('PhysicalAndSpellInflictionEnhance');
  }
  if (b.UltimateSpGainScalar || m.UltimateSpGainScalar) {
    out.ultGainEff += mix('UltimateSpGainScalar');
  }
  if (b.NormalAttackDamageIncrease || m.NormalAttackDamageIncrease) {
    out.basicDmgPct += mix('NormalAttackDamageIncrease');
  }
  if (b.NormalSkillDamageIncrease || m.NormalSkillDamageIncrease) {
    out.battleDmgPct += mix('NormalSkillDamageIncrease');
  }
  if (b.ComboSkillDamageIncrease || m.ComboSkillDamageIncrease) {
    out.comboDmgPct += mix('ComboSkillDamageIncrease');
  }
  if (b.UltimateSkillDamageIncrease || m.UltimateSkillDamageIncrease) {
    out.ultDmgPct += mix('UltimateSkillDamageIncrease');
  }
  if (b.AllSkillDamageIncrease || m.AllSkillDamageIncrease) {
    const v = mix('AllSkillDamageIncrease');
    out.battleDmgPct += v;
    out.comboDmgPct += v;
    out.ultDmgPct += v;
  }
  if (b.PhysicalDamageIncrease || m.PhysicalDamageIncrease) {
    out.physDmgPct += mix('PhysicalDamageIncrease');
  }
  if (b.CrystAndPulseDamageIncrease || m.CrystAndPulseDamageIncrease) {
    const v = mix('CrystAndPulseDamageIncrease');
    out.cryoDmgPct += v;
    out.electricDmgPct += v;
  }
  if (b.FireAndNaturalDamageIncrease || m.FireAndNaturalDamageIncrease) {
    const v = mix('FireAndNaturalDamageIncrease');
    out.heatDmgPct += v;
    out.natureDmgPct += v;
  }
  if (b.DamageToBrokenUnitIncrease || m.DamageToBrokenUnitIncrease) {
    out.staggerDmgPct += mix('DamageToBrokenUnitIncrease');
  }
  if (b.HealOutputIncrease || m.HealOutputIncrease) {
    out.healOutPct += mix('HealOutputIncrease');
  }
}

function bakeGearLoadoutStatsBySlot(
  gear: GearLoadout,
  slots: Partial<Record<GearSlotKey, number>>,
  fallbackArtifice: GearArtifice
): GearStatVector {
  const defRank = fallbackArtifice === 'max' ? 3 : 0;
  const r0 = Math.max(0, Math.min(3, slots.body ?? defRank));
  const r1 = Math.max(0, Math.min(3, slots.gloves ?? defRank));
  const r2 = Math.max(0, Math.min(3, slots.kit1 ?? defRank));
  const r3 = Math.max(0, Math.min(3, slots.kit2 ?? defRank));

  if (r0 === 3 && r1 === 3 && r2 === 3 && r3 === 3) {
    return getBakedGearStats(gear, 'max');
  }
  if (r0 === 0 && r1 === 0 && r2 === 0 && r3 === 0) {
    return getBakedGearStats(gear, 'base');
  }

  const key = `${gear.body.id}|${gear.gloves.id}|${gear.kit1.id}|${gear.kit2.id}|s:${r0.toFixed(2)},${r1.toFixed(2)},${r2.toFixed(2)},${r3.toFixed(2)}`;
  let vec = BAKED_VEC_BY_KEY.get(key);
  if (!vec) {
    vec = createEmptyGearStatVector();
    applyBlendedPieceToVec(vec, gear.body, r0);
    applyBlendedPieceToVec(vec, gear.gloves, r1);
    applyBlendedPieceToVec(vec, gear.kit1, r2);
    applyBlendedPieceToVec(vec, gear.kit2, r3);
    BAKED_VEC_BY_KEY.set(key, vec);
  }
  return vec;
}

export function getBakedGearStatsForOp(
  opId: string,
  gear: GearLoadout,
  settings: OptimizerSettings
): GearStatVector {
  if (settings.useAccountInvestment) {
    const inv = settings.operatorInvestments?.[opId];
    if (inv) {
      const slots = inv.gearArtificeBySlot;
      if (slots && Object.keys(slots).length > 0) {
        return bakeGearLoadoutStatsBySlot(gear, slots, 'base');
      }
      // Synced operator with no equipped gear/artifice recorded -> never grant free 3/3 Artifice
      return getBakedGearStats(gear, 'base');
    }
  }
  return getBakedGearStats(gear, settings.gearArtifice);
}

export function skillScaleForLevel(rawLv: number): number {
  const lv = Math.max(1, Math.min(12, rawLv));
  if (lv >= 12) return 1.0;
  return lv <= 9
    ? 0.45 + 0.335 * ((lv - 1) / 8)
    : 0.785 + 0.215 * ((lv - 9) / 3);
}

export function interpolateOperatorStatsInto(
  out: OperatorStats,
  op: OperatorRaw,
  rawLevel: number,
  promotion?: number,
  maxSkillLv?: number,
  explicitAttrNodeStage?: number
): void {
  const lv = Math.max(1, Math.min(90, rawLevel));
  const s80 = op.statsLv80;
  const s90 = op.statsLv90;
  if (lv >= 90 && explicitAttrNodeStage === undefined) {
    out.hp = s90.hp;
    out.atk = s90.atk;
    out.str = s90.str;
    out.agi = s90.agi;
    out.int = s90.int;
    out.wil = s90.wil;
    out.critRate = s90.critRate;
    out.critDmg = s90.critDmg;
    return;
  }

  // Exact linear Lv1 -> Lv90 base curve + promotion stage attribute nodes (matches CharacterTable to 0.0%)
  if (op.statsLv1 && op.statsLv90Base) {
    const s1 = op.statsLv1;
    const s90b = op.statsLv90Base;
    const t = (lv - 1) / 89;
    let promoStage = 0;
    if (explicitAttrNodeStage !== undefined) {
      promoStage = Math.max(0, Math.min(4, Math.round(explicitAttrNodeStage)));
    } else if (lv >= 85) {
      promoStage = 4;
    } else if (lv >= 80) {
      promoStage = 3;
    } else if (maxSkillLv !== undefined && maxSkillLv <= 1) {
      promoStage = 0;
    } else if (promotion !== undefined) {
      promoStage = Math.max(0, Math.min(3, promotion));
    } else {
      promoStage = lv >= 60 ? 2 : lv >= 40 ? 1 : 0;
    }
    const promo = op.promoAttrByStage?.[promoStage];
    out.hp = Math.round(s1.hp + (s90b.hp - s1.hp) * t);
    out.atk = Math.round(s1.atk + (s90b.atk - s1.atk) * t);
    out.str = Math.floor(s1.str + (s90b.str - s1.str) * t + (promo?.str ?? 0));
    out.agi = Math.floor(s1.agi + (s90b.agi - s1.agi) * t + (promo?.agi ?? 0));
    out.int = Math.floor(s1.int + (s90b.int - s1.int) * t + (promo?.int ?? 0));
    out.wil = Math.floor(s1.wil + (s90b.wil - s1.wil) * t + (promo?.wil ?? 0));
    out.critRate = s90b.critRate;
    out.critDmg = s90b.critDmg;
    return;
  }

  if (lv >= 80) {
    const t = (lv - 80) / 10;
    out.hp = Math.floor(s80.hp + (s90.hp - s80.hp) * t);
    out.atk = Math.floor(s80.atk + (s90.atk - s80.atk) * t);
    out.str = Math.floor(s80.str + (s90.str - s80.str) * t);
    out.agi = Math.floor(s80.agi + (s90.agi - s80.agi) * t);
    out.int = Math.floor(s80.int + (s90.int - s80.int) * t);
    out.wil = Math.floor(s80.wil + (s90.wil - s80.wil) * t);
    out.critRate = s80.critRate + (s90.critRate - s80.critRate) * t;
    out.critDmg = s90.critDmg;
    return;
  }
  const sc = 0.1 + 0.9 * ((lv - 1) / 79);
  out.hp = Math.floor(s80.hp * sc);
  out.atk = Math.floor(s80.atk * sc);
  out.str = Math.floor(s80.str * sc);
  out.agi = Math.floor(s80.agi * sc);
  out.int = Math.floor(s80.int * sc);
  out.wil = Math.floor(s80.wil * sc);
  out.critRate = s80.critRate;
  out.critDmg = s80.critDmg;
}

export function interpolateWeaponAtk(weapon: WeaponRaw, rawLevel: number): number {
  const lv = Math.max(1, Math.min(90, rawLevel));
  if (lv >= 90) return weapon.baseAtkLv90;
  if (lv === 80) return weapon.baseAtkLv80;
  if (weapon.baseAtkLv1 !== undefined) {
    if (lv <= 1) return weapon.baseAtkLv1;
    return Math.round(weapon.baseAtkLv1 + (weapon.baseAtkLv90 - weapon.baseAtkLv1) * ((lv - 1) / 89));
  }
  if (lv >= 80) {
    return Math.round(weapon.baseAtkLv80 + (weapon.baseAtkLv90 - weapon.baseAtkLv80) * ((lv - 80) / 10));
  }
  return Math.round(weapon.baseAtkLv80 * (0.11 + 0.89 * ((lv - 1) / 79)));
}

function tallyMaskRates(mask: number, casts: number, r: StatusRates): void {
  if (casts <= 0 || mask === 0) return;
  if ((mask & VULN_APPLY_MASK) !== 0) {
    const both = (mask & STATUS_BIT.lift) !== 0 && (mask & STATUS_BIT.knockdown) !== 0;
    const mult = both ? 2 : 1;
    r.vulnPer30s += casts * mult;
    r.physStatusPer30s += casts * mult;
  }
  if ((mask & (STATUS_BIT.crush | STATUS_BIT.breach)) !== 0) {
    r.physStatusPer30s += casts;
  }
  if ((mask & STATUS_BIT.electric_inflict) !== 0) r.elecInflictPer30s += casts;
  if ((mask & STATUS_BIT.heat_inflict) !== 0) r.heatInflictPer30s += casts;
  if ((mask & STATUS_BIT.cryo_inflict) !== 0) r.cryoInflictPer30s += casts;
  if ((mask & STATUS_BIT.nature_inflict) !== 0) r.natureInflictPer30s += casts;
  if ((mask & STATUS_BIT.electrification) !== 0) r.electrificationPer30s += casts;
  if ((mask & STATUS_BIT.combustion) !== 0) r.combustionPer30s += casts;
  if ((mask & STATUS_BIT.solidification) !== 0) r.solidificationPer30s += casts;
  if ((mask & STATUS_BIT.corrosion) !== 0) r.corrosionPer30s += casts;
}

function finalizeCrossElementRates(r: StatusRates): void {
  const e0 = r.elecInflictPer30s;
  const e1 = r.heatInflictPer30s;
  const e2 = r.cryoInflictPer30s;
  const e3 = r.natureInflictPer30s;

  let activeEls = 0;
  let totalEl = 0;
  let max1 = 0;
  let max2 = 0;

  if (e0 >= 0.6) {
    activeEls++;
    totalEl += e0;
    max1 = e0;
  }
  if (e1 >= 0.6) {
    activeEls++;
    totalEl += e1;
    if (e1 >= max1) {
      max2 = max1;
      max1 = e1;
    } else max2 = e1;
  }
  if (e2 >= 0.6) {
    activeEls++;
    totalEl += e2;
    if (e2 >= max1) {
      max2 = max1;
      max1 = e2;
    } else if (e2 > max2) max2 = e2;
  }
  if (e3 >= 0.6) {
    activeEls++;
    totalEl += e3;
    if (e3 >= max1) {
      max2 = max1;
      max1 = e3;
    } else if (e3 > max2) max2 = e3;
  }

  if (activeEls >= 2 && totalEl > 0) {
    const crossRate = Math.min(max1, max2) * 0.65;
    if (e0 >= 0.6) r.electrificationPer30s += (e0 / totalEl) * crossRate;
    if (e1 >= 0.6) r.combustionPer30s += (e1 / totalEl) * crossRate;
    if (e2 >= 0.6) r.solidificationPer30s += (e2 / totalEl) * crossRate;
    if (e3 >= 0.6) r.corrosionPer30s += (e3 / totalEl) * crossRate;
  }
  r.artsInflictPer30s = e0 + e1 + e2 + e3;
  r.artsReactionPer30s =
    r.electrificationPer30s + r.combustionPer30s + r.solidificationPer30s + r.corrosionPer30s;
}

function getBattleBonusScale(
  opId: string,
  kit: OperatorKit,
  teamStatusMask: number,
  avgVulnStacks: number,
  elecConsumeRatio: number,
  rates: StatusRates,
  battleCastsForOp = 2,
  comboCastsForOp = 1.5,
  ultCastsForOp = 1.0
): number {
  if (!kit.battle.bonusCondition || !kit.battle.bonusMult) return 0;
  if (opId === 'chr_0007_ikut') return elecConsumeRatio;
  if (opId === 'chr_0030_zhuangfy') return elecConsumeRatio;
  if (opId === 'chr_0037_minghe') return Math.min(1, comboCastsForOp / Math.max(0.8, battleCastsForOp));
  if (opId === 'chr_0031_mifu') return Math.min(1, avgVulnStacks / 3.0);
  if (opId === 'chr_0028_wulfa') return Math.min(1, rates.vulnPer30s / 2.0);
  if (opId === 'chr_0006_wolfgd')
    return Math.min(1, (rates.combustionPer30s + rates.electrificationPer30s) / 2.0);
  if (opId === 'chr_0016_laevat') {
    const ultHeat = rates.heatInflictPer30s >= 0.8 ? ultCastsForOp * 1.8 : ultCastsForOp * 0.6;
    const meltingStacks = battleCastsForOp * 0.65 + comboCastsForOp + rates.heatInflictPer30s * 1.25 + ultHeat;
    return Math.min(1, Math.max(0, (meltingStacks - 0.8) / (4 * Math.max(0.8, battleCastsForOp))));
  }
  if (opId === 'chr_0003_endminf') {
    if (rates.vulnPer30s < 0.7 && rates.physStatusPer30s < 1.2) return 0;
    const remCrystals = Math.max(0, comboCastsForOp - ultCastsForOp);
    const shatterAvail = Math.min(remCrystals, rates.vulnPer30s * 0.9 + 0.35);
    return Math.min(1.5, shatterAvail / Math.max(0.6, battleCastsForOp));
  }
  if (opId === 'chr_0017_yvonne')
    return Math.min(1, (rates.cryoInflictPer30s + rates.natureInflictPer30s) / 2.2);
  if (opId === 'chr_0034_typhoea') return Math.min(1, rates.natureInflictPer30s / 2.2);
  if (opId === 'chr_0025_ardelia') return Math.min(1, rates.corrosionPer30s / 1.2);
  if (opId === 'chr_0012_avywen')
    return Math.min(1, (rates.elecInflictPer30s + rates.electrificationPer30s) / 1.5);
  for (let i = 0; i < kit.battle.bonusCondition.length; i++) {
    if ((teamStatusMask & STATUS_BIT[kit.battle.bonusCondition[i]]) !== 0) return 1;
  }
  return 0;
}

export function applyBuffToBag(bag: StatBag, stat: BuffEffect['stat'], val: number): void {
  if (stat === 'atkPct') bag.atkPct += val;
  else if (stat === 'allDmgPct') bag.allDmgPct += val;
  else if (stat === 'artsDmgPct') bag.artsDmgPct += val;
  else if (stat === 'physDmgPct') bag.physDmgPct += val;
  else if (stat === 'heatDmgPct') bag.heatDmgPct += val;
  else if (stat === 'electricDmgPct') bag.electricDmgPct += val;
  else if (stat === 'cryoDmgPct') bag.cryoDmgPct += val;
  else if (stat === 'natureDmgPct') bag.natureDmgPct += val;
  else if (stat === 'basicDmgPct') bag.basicDmgPct += val;
  else if (stat === 'battleDmgPct') bag.battleDmgPct += val;
  else if (stat === 'comboDmgPct') bag.comboDmgPct += val;
  else if (stat === 'ultDmgPct') bag.ultDmgPct += val;
  else if (stat === 'critRate') bag.critRate += val;
  else if (stat === 'critDmg') bag.critDmg += val;
  else if (stat === 'artsIntensity') bag.artsIntensity += val;
  else if (stat === 'ultGainEff') bag.ultGainEff += val;
  else if (stat === 'comboCdr') bag.comboCdr += val;
  else if (stat === 'staggerDmgPct') bag.staggerDmgPct += val;
}

export interface ExtraBuffAccumulator {
  atkPct: number;
  allDmgPct: number;
  artsDmgPct: number;
  physDmgPct: number;
  heatDmgPct: number;
  electricDmgPct: number;
  cryoDmgPct: number;
  natureDmgPct: number;
  artsIntensity: number;
  ampAll: number;
  ampArts: number;
  ampPhysical: number;
  ampHeat: number;
  ampElectric: number;
  ampCryo: number;
  ampNature: number;
  suscAll: number;
  suscArts: number;
  suscPhysical: number;
  suscHeat: number;
  suscElectric: number;
  suscCryo: number;
  suscNature: number;
  resShredAll: number;
  resShredArts: number;
}

export function createExtraBuffAcc(): ExtraBuffAccumulator {
  return {
    atkPct: 0,
    allDmgPct: 0,
    artsDmgPct: 0,
    physDmgPct: 0,
    heatDmgPct: 0,
    electricDmgPct: 0,
    cryoDmgPct: 0,
    natureDmgPct: 0,
    artsIntensity: 0,
    ampAll: 0,
    ampArts: 0,
    ampPhysical: 0,
    ampHeat: 0,
    ampElectric: 0,
    ampCryo: 0,
    ampNature: 0,
    suscAll: 0,
    suscArts: 0,
    suscPhysical: 0,
    suscHeat: 0,
    suscElectric: 0,
    suscCryo: 0,
    suscNature: 0,
    resShredAll: 0,
    resShredArts: 0,
  };
}

export function resetExtraBuffAcc(a: ExtraBuffAccumulator): void {
  a.atkPct = 0;
  a.allDmgPct = 0;
  a.artsDmgPct = 0;
  a.physDmgPct = 0;
  a.heatDmgPct = 0;
  a.electricDmgPct = 0;
  a.cryoDmgPct = 0;
  a.natureDmgPct = 0;
  a.artsIntensity = 0;
  a.ampAll = 0;
  a.ampArts = 0;
  a.ampPhysical = 0;
  a.ampHeat = 0;
  a.ampElectric = 0;
  a.ampCryo = 0;
  a.ampNature = 0;
  a.suscAll = 0;
  a.suscArts = 0;
  a.suscPhysical = 0;
  a.suscHeat = 0;
  a.suscElectric = 0;
  a.suscCryo = 0;
  a.suscNature = 0;
  a.resShredAll = 0;
  a.resShredArts = 0;
}

// ==================== ZERO-ALLOCATION MODULE-LEVEL SCRATCH BUFFERS ====================
const S_OPS: OperatorRaw[] = new Array(4);
const S_OP_POTS = [0, 0, 0, 0];
const S_POT_ADJ: PotentialAdjustedKit[] = new Array(4);
const S_KITS: OperatorKit[] = new Array(4);
const S_SELF_INF = [0, 0, 0, 0];
const S_SELF_CON = [0, 0, 0, 0];
const S_COMBO_MAX = [0, 0, 0, 0];
const S_PRE_CDR = [0, 0, 0, 0];
const S_COMBO_CASTS = [0, 0, 0, 0];
const S_BATTLE_CASTS = [0, 0, 0, 0];
const S_ULT_CASTS = [0, 0, 0, 0];
const S_PRE_ULT = [0, 0, 0, 0];
const S_BS_RET = [0, 0, 0, 0];
const S_CB_RET = [0, 0, 0, 0];
const S_ULT_RET = [0, 0, 0, 0];
const S_SETUP_SCORES = [0, 0, 0, 0];
const S_SETUP_ORDER = [0, 1, 2, 3];
const S_SPEND_VAL = [0, 0, 0, 0];
const S_SPEND_COST = [0, 0, 0, 0];
const S_SPEND_MAX = [0, 0, 0, 0];
const S_SPEND_ORDER = [0, 1, 2, 3];
const S_RATES: StatusRates = {
  vulnPer30s: 0,
  physStatusPer30s: 0,
  elecInflictPer30s: 0,
  heatInflictPer30s: 0,
  cryoInflictPer30s: 0,
  natureInflictPer30s: 0,
  electrificationPer30s: 0,
  combustionPer30s: 0,
  solidificationPer30s: 0,
  corrosionPer30s: 0,
  artsReactionPer30s: 0,
  artsInflictPer30s: 0,
};
const S_SELF_ARTS_INF = [0, 0, 0, 0];
const S_SELF_ARTS_BURST = [0, 0, 0, 0];
const S_SELF_REACT_APP = [0, 0, 0, 0];
const S_SELF_COMB_APP = [0, 0, 0, 0];
const S_SELF_REACT_CON = [0, 0, 0, 0];
const S_SELF_PHYS_STAT = [0, 0, 0, 0];
const S_SELF_VULN_APP = [0, 0, 0, 0];
const S_SELF_LIFT_APP = [0, 0, 0, 0];
const S_SELF_HEAT_INF = [0, 0, 0, 0];
const S_SELF_CRYS_SOL = [0, 0, 0, 0];

const S_BAGS: StatBag[] = [
  createEmptyStatBag(),
  createEmptyStatBag(),
  createEmptyStatBag(),
  createEmptyStatBag(),
];
const S_EXTRA: ExtraBuffAccumulator[] = [
  createExtraBuffAcc(),
  createExtraBuffAcc(),
  createExtraBuffAcc(),
  createExtraBuffAcc(),
];
const S_ATTRS: Array<Record<AttributeKey, number>> = [
  { str: 0, agi: 0, int: 0, wil: 0 },
  { str: 0, agi: 0, int: 0, wil: 0 },
  { str: 0, agi: 0, int: 0, wil: 0 },
  { str: 0, agi: 0, int: 0, wil: 0 },
];
const S_CTX: MemberContext = {
  op: GAME_DATA.operators[0],
  baseStats: GAME_DATA.operators[0].statsLv90,
  kit: getOperatorKit(GAME_DATA.operators[0].id),
  isControlled: false,
  comboTriggered: false,
  selfInflictMask: 0,
  selfConsumeMask: 0,
  teamStatusMask: 0,
  battleInflictMask: 0,
  comboInflictMask: 0,
  ultInflictMask: 0,
  battleConsumeMask: 0,
  comboConsumeMask: 0,
  hasHeatSuscBuff: false,
  targetMode: 'boss',
  kitCritRateAvg: 0,
  battleCasts: 0,
  comboCasts: 0,
  estUltCasts: 0,
  totalTeamBsCasts: 0,
  avgVulnStacks: 0,
  maxVulnStacksWindow: 0,
  vulnProcFrac: 0,
  vulnPer30s: 0,
  vulnConsumersCount: 1,
  consumedReactionLevel: 1,
  consumedInflictStacks: 0,
  selfArtsInflictPer30s: 0,
  selfArtsBurstPer30s: 0,
  selfReactionAppsPer30s: 0,
  selfReactionConsumesPer30s: 0,
  selfPhysStatusAppsPer30s: 0,
  selfVulnAppsPer30s: 0,
  selfLiftAppsPer30s: 0,
  selfHeatInflictPer30s: 0,
  selfCrystalOrSolidPer30s: 0,
  combustAndCorrodePer30s: 0,
};

interface NsDedupeSlot {
  key: string;
  label: string;
  stat: NonStackStatKey;
  value: number;
  providerIdx: number;
  excludeSelf: boolean;
  excludeElement: Element | null;
}
const S_NS_POOL: NsDedupeSlot[] = Array.from({ length: 24 }, () => ({
  key: '',
  label: '',
  stat: 'teamAtkPct',
  value: 0,
  providerIdx: 0,
  excludeSelf: false,
  excludeElement: null,
}));

const S_FINAL_ATKS = [0, 0, 0, 0];
const S_CRIT_RATES = [0, 0, 0, 0];
const S_CRIT_DMGS = [0, 0, 0, 0];
const S_AIS = [0, 0, 0, 0];
const S_BASIC_30 = [0, 0, 0, 0];
const S_BATTLE_30 = [0, 0, 0, 0];
const S_COMBO_30 = [0, 0, 0, 0];
const S_ULT_30 = [0, 0, 0, 0];
const S_REACT_30 = [0, 0, 0, 0];
const S_EFF_BASIC_CYC = [0, 0, 0, 0];

const S_LINK_MEM = new Int32Array(8);
const S_LINK_IS_BS = new Uint8Array(8);
const S_LINK_CASTS = new Float64Array(8);
const S_LINK_GAIN = new Float64Array(8);
const S_LINK_ORDER = new Int32Array(8);

const S_BASE_STATS: OperatorStats[] = Array.from({ length: 4 }, () => ({
  hp: 0,
  atk: 0,
  str: 0,
  agi: 0,
  int: 0,
  wil: 0,
  critRate: 0.05,
  critDmg: 0.5,
}));
const S_WPN_ATKS = [0, 0, 0, 0];
const S_WPN_LEVELS = [90, 90, 90, 90];
const S_ESSENCE_RANKS: Array<[number, number, number] | null> = [null, null, null, null];
const S_SK_BASIC = [1, 1, 1, 1];
const S_SK_BATTLE = [1, 1, 1, 1];
const S_SK_COMBO = [1, 1, 1, 1];
const S_SK_ULT = [1, 1, 1, 1];
const S_CHAIN_MULTS = [0, 0, 0, 0];
const S_MLV_PHYS = [M_LV_PHYS_90, M_LV_PHYS_90, M_LV_PHYS_90, M_LV_PHYS_90];
const S_MLV_ARTS = [M_LV_ARTS_90, M_LV_ARTS_90, M_LV_ARTS_90, M_LV_ARTS_90];
const S_BURST_LV80_FLAG = [false, false, false, false];
let S_OVERRIDE_ESSENCE_RANKS: Array<[number, number, number] | null> | null = null;

function sort4IndicesDesc(order: number[], scores: number[]): void {
  order[0] = 0;
  order[1] = 1;
  order[2] = 2;
  order[3] = 3;
  for (let i = 1; i < 4; i++) {
    const cur = order[i];
    const curSc = scores[cur];
    const curId = S_OPS[cur].id;
    let j = i - 1;
    while (
      j >= 0 &&
      (scores[order[j]] < curSc ||
        (scores[order[j]] === curSc && S_OPS[order[j]].id > curId))
    ) {
      order[j + 1] = order[j];
      j--;
    }
    order[j + 1] = cur;
  }
}

// ==================== HOISTED TOP-LEVEL HELPERS (ZERO CLOSURES!) ====================
function estimateRatesScratch(pilotIdx: number): void {
  resetRates(S_RATES);
  for (let i = 0; i < 4; i++) {
    const p = S_POT_ADJ[i];
    const k = S_KITS[i];
    const estBs = k.battle.minRecastSec >= 20 ? 1.0 : i === pilotIdx ? 2.2 : 1.4;
    const estUlt = Math.min(
      CYCLE_SEC / Math.max(12, k.ultimate.cd),
      120 / Math.max(70, k.ultimate.energyCost)
    );
    tallyMaskRates(p.battleInflictMask, estBs, S_RATES);
    tallyMaskRates(p.ultInflictMask, estUlt, S_RATES);
    if (S_COMBO_MAX[i] > 0) {
      const estCb = Math.min(S_COMBO_MAX[i], CYCLE_SEC / Math.max(6, k.combo.cd));
      tallyMaskRates(p.comboInflictMask, estCb, S_RATES);
    }
  }
  finalizeCrossElementRates(S_RATES);
}

function applyKitBuffListScratch(
  providerIdx: number,
  pilotIdx: number,
  buffs: BuffEffect[] | undefined,
  casts: number,
  reliability: number,
  buildFullResult: boolean,
  teamBuffSummary: string[] | null,
  activeBuffsByMember: string[][] | null
): void {
  if (!buffs || casts * reliability <= 0.05) return;
  const providerAttrs = S_ATTRS[providerIdx];
  const providerOp = S_OPS[providerIdx];

  for (let b = 0; b < buffs.length; b++) {
    const bf = buffs[b];
    if (bf.stat === 'link') {
      if (buildFullResult) {
        const tag = `${providerOp.name}: ${bf.label}`;
        activeBuffsByMember![providerIdx].push(bf.label);
        if (!teamBuffSummary!.includes(tag)) teamBuffSummary!.push(tag);
      }
      continue;
    }

    const uptime =
      (bf.durationSec ? Math.min(1, (casts * bf.durationSec) / CYCLE_SEC) : 1) * reliability;
    let rawVal = bf.value;
    if (bf.scaleAttr && bf.scalePerPoint) {
      const sa = bf.scaleAttr;
      const attrVal =
        sa === 'str'
          ? providerAttrs.str
          : sa === 'agi'
            ? providerAttrs.agi
            : sa === 'int'
              ? providerAttrs.int
              : providerAttrs.wil;
      const scaled = attrVal * bf.scalePerPoint;
      rawVal = bf.scaleMax ? Math.min(bf.scaleMax, rawVal + scaled) : rawVal + scaled;
    }
    const effVal = rawVal * uptime;
    if (effVal <= 0.001) continue;

    if (buildFullResult && bf.target !== 'self') {
      const pctStr =
        bf.stat === 'artsIntensity'
          ? `+${Math.round(effVal)}`
          : `+${Math.round(effVal * 100)}%`;
      const tag = `${providerOp.name}: ${bf.label} (${pctStr} avg)`;
      activeBuffsByMember![providerIdx].push(bf.label);
      if (!teamBuffSummary!.includes(tag)) teamBuffSummary!.push(tag);
    }

    for (let j = 0; j < 4; j++) {
      if (bf.target === 'self' && j !== providerIdx) continue;
      if (bf.target === 'other_teammates' && j === providerIdx) continue;
      if (bf.target === 'controlled' && j !== pilotIdx) continue;
      if (bf.professions && !bf.professions.includes(S_OPS[j].profession)) continue;

      const m = S_EXTRA[j];
      if (bf.stat === 'atkPct') m.atkPct += effVal;
      else if (bf.stat === 'allDmgPct') m.allDmgPct += effVal;
      else if (bf.stat === 'artsDmgPct') m.artsDmgPct += effVal;
      else if (bf.stat === 'physDmgPct') m.physDmgPct += effVal;
      else if (bf.stat === 'heatDmgPct') m.heatDmgPct += effVal;
      else if (bf.stat === 'electricDmgPct') m.electricDmgPct += effVal;
      else if (bf.stat === 'cryoDmgPct') m.cryoDmgPct += effVal;
      else if (bf.stat === 'natureDmgPct') m.natureDmgPct += effVal;
      else if (bf.stat === 'artsIntensity') m.artsIntensity += effVal;
      else if (bf.stat === 'ampAll') m.ampAll += effVal;
      else if (bf.stat === 'ampArts') m.ampArts += effVal;
      else if (bf.stat === 'ampPhysical') m.ampPhysical += effVal;
      else if (bf.stat === 'ampHeat') m.ampHeat += effVal;
      else if (bf.stat === 'ampElectric') m.ampElectric += effVal;
      else if (bf.stat === 'ampCryo') m.ampCryo += effVal;
      else if (bf.stat === 'ampNature') m.ampNature += effVal;
      else if (bf.stat === 'suscAll') m.suscAll += effVal;
      else if (bf.stat === 'suscArts') m.suscArts += effVal;
      else if (bf.stat === 'suscPhysical') m.suscPhysical += effVal;
      else if (bf.stat === 'suscHeat') m.suscHeat += effVal;
      else if (bf.stat === 'suscElectric') m.suscElectric += effVal;
      else if (bf.stat === 'suscCryo') m.suscCryo += effVal;
      else if (bf.stat === 'suscNature') m.suscNature += effVal;
      else if (bf.stat === 'resShredAll') m.resShredAll += effVal;
      else if (bf.stat === 'resShredArts') m.resShredArts += effVal;
      else if (bf.stat === 'critRate') S_BAGS[j].critRate += effVal;
      else if (bf.stat === 'critDmg') S_BAGS[j].critDmg += effVal;
    }
  }
}

export function getAmpTop(extra: ExtraBuffAccumulator, el: Element): number {
  return (
    1 +
    extra.ampAll +
    (el === 'Physical'
      ? extra.ampPhysical
      : extra.ampArts +
        (el === 'Heat'
          ? extra.ampHeat
          : el === 'Electric'
            ? extra.ampElectric
            : el === 'Cryo'
              ? extra.ampCryo
              : extra.ampNature))
  );
}

export function getSuscTop(extra: ExtraBuffAccumulator, el: Element): number {
  return (
    1 +
    extra.suscAll +
    (el === 'Physical'
      ? extra.suscPhysical
      : extra.suscArts +
        (el === 'Heat'
          ? extra.suscHeat
          : el === 'Electric'
            ? extra.suscElectric
            : el === 'Cryo'
              ? extra.suscCryo
              : extra.suscNature))
  );
}

export function getResFactorTop(
  enemyRes: number,
  extra: ExtraBuffAccumulator,
  opEl: Element,
  resIgnoreSelf: number,
  el: Element
): number {
  const elIgnore = el === opEl ? resIgnoreSelf : 0;
  const shred = extra.resShredAll + (el === 'Physical' ? 0 : extra.resShredArts);
  return Math.max(0.1, (100 - (enemyRes - shred - elIgnore)) / 100);
}

export function calcDirectDmgTop(
  finalAtk: number,
  mult: number,
  el: Element,
  skillTypeBonus: number,
  cMult: number,
  bag: StatBag,
  extra: ExtraBuffAccumulator,
  staggerUptime: number,
  staggerMult: number,
  defFactor: number,
  enemyRes: number,
  opEl: Element,
  resIgnoreSelf: number
): number {
  if (mult <= 0) return 0;
  const elDmg =
    getElementDmgFromBag(bag, el) +
    (el === 'Physical'
      ? extra.physDmgPct
      : extra.artsDmgPct +
        (el === 'Heat'
          ? extra.heatDmgPct
          : el === 'Electric'
            ? extra.electricDmgPct
            : el === 'Cryo'
              ? extra.cryoDmgPct
              : extra.natureDmgPct));
  const dmgBonus =
    1 + bag.allDmgPct + extra.allDmgPct + elDmg + skillTypeBonus + bag.staggerDmgPct * staggerUptime;
  return (
    finalAtk *
    mult *
    cMult *
    dmgBonus *
    getAmpTop(extra, el) *
    getSuscTop(extra, el) *
    defFactor *
    getResFactorTop(enemyRes, extra, opEl, resIgnoreSelf, el) *
    staggerMult
  );
}

export function calcTransformativeDmgTop(
  finalAtk: number,
  multTimesLv: number,
  el: Element,
  artsIntensity: number,
  reactBoost: number,
  extraScale: number,
  extra: ExtraBuffAccumulator,
  staggerMult: number,
  defFactor: number,
  enemyRes: number,
  opEl: Element,
  resIgnoreSelf: number
): number {
  if (multTimesLv <= 0) return 0;
  return (
    finalAtk *
    multTimesLv *
    (1 + artsIntensity / 100 + reactBoost) *
    extraScale *
    getAmpTop(extra, el) *
    getSuscTop(extra, el) *
    staggerMult *
    defFactor *
    getResFactorTop(enemyRes, extra, opEl, resIgnoreSelf, el)
  );
}

/**
 * Shared game-accurate combat evaluator with ZERO nested closures and ZERO heap allocations
 * when `buildFullResult === false`.
 */
function evaluateTeamByIndices(
  pilotIdx: number,
  i0: number,
  i1: number,
  i2: number,
  i3: number,
  weaponsArr: WeaponRaw[],
  wPotsArr: number[],
  gearArr: GearLoadout[],
  gearVecArr: GearStatVector[],
  settings: OptimizerSettings,
  precomputedKits: PotentialAdjustedKit[] | null,
  buildFullResult: false
): number;
function evaluateTeamByIndices(
  pilotIdx: number,
  i0: number,
  i1: number,
  i2: number,
  i3: number,
  weaponsArr: WeaponRaw[],
  wPotsArr: number[],
  gearArr: GearLoadout[],
  gearVecArr: GearStatVector[],
  settings: OptimizerSettings,
  precomputedKits: PotentialAdjustedKit[] | null,
  buildFullResult: true
): TeamResult;
function evaluateTeamByIndices(
  pilotIdx: number,
  i0: number,
  i1: number,
  i2: number,
  i3: number,
  weaponsArr: WeaponRaw[],
  wPotsArr: number[],
  gearArr: GearLoadout[],
  gearVecArr: GearStatVector[],
  settings: OptimizerSettings,
  precomputedKits: PotentialAdjustedKit[] | null,
  buildFullResult: boolean
): number | TeamResult {
  const isLv80 = settings.levelPreset === 'lv80';
  const useInv = Boolean(settings.useAccountInvestment && settings.operatorInvestments);
  const targetMode: TargetMode = settings.targetMode ?? 'boss';
  const isAoe = targetMode === 'aoe';
  const enemyDef = settings.enemyDef ?? 100;
  const enemyRes = settings.enemyRes ?? 20;

  const allOps = GAME_DATA.operators;
  S_OPS[0] = allOps[i0];
  S_OPS[1] = allOps[i1];
  S_OPS[2] = allOps[i2];
  S_OPS[3] = allOps[i3];

  if (useInv) {
    const invMap = settings.operatorInvestments!;
    for (let i = 0; i < 4; i++) {
      const op = S_OPS[i];
      const w = weaponsArr[i];
      const inv = invMap[op.id];
      if (inv) {
        const lv = Math.max(1, Math.min(90, inv.level || 1));
        const sk = inv.skillLevels;
        const maxSk = sk ? Math.max(sk.basic ?? 1, sk.battle ?? 1, sk.combo ?? 1, sk.ultimate ?? 1) : undefined;
        interpolateOperatorStatsInto(
          S_BASE_STATS[i],
          op,
          lv,
          inv.promotion,
          maxSk,
          inv.attributeNodeStage
        );
        const isSameWpn = !inv.equippedWeaponId || inv.equippedWeaponId === w.id;
        const wLv =
          inv.equippedWeaponLevel !== undefined && isSameWpn
            ? inv.equippedWeaponLevel
            : lv;
        S_WPN_LEVELS[i] = wLv;
        S_WPN_ATKS[i] = interpolateWeaponAtk(w, wLv);
        S_SK_BASIC[i] = skillScaleForLevel(sk?.basic ?? 9);
        S_SK_BATTLE[i] = skillScaleForLevel(sk?.battle ?? 9);
        S_SK_COMBO[i] = skillScaleForLevel(sk?.combo ?? 9);
        S_SK_ULT[i] = skillScaleForLevel(sk?.ultimate ?? 9);
        const bLv = Math.max(1, Math.min(12, sk?.basic ?? 9));
        if (bLv >= 12) {
          S_CHAIN_MULTS[i] = op.basicChain.totalMult;
        } else if (op.basicChain.totalMultLv9 && op.basicChain.totalMultLv9 > 0) {
          S_CHAIN_MULTS[i] =
            bLv >= 9
              ? op.basicChain.totalMultLv9 +
                (op.basicChain.totalMult - op.basicChain.totalMultLv9) * ((bLv - 9) / 3)
              : op.basicChain.totalMultLv9 * (S_SK_BASIC[i] / 0.785);
        } else {
          S_CHAIN_MULTS[i] = op.basicChain.totalMult * S_SK_BASIC[i];
        }
        S_MLV_PHYS[i] = 1 + (lv - 1) / 392;
        S_MLV_ARTS[i] = 1 + (lv - 1) / 196;
        S_BURST_LV80_FLAG[i] = lv < 85;
        S_ESSENCE_RANKS[i] = inv.essenceRanks && isSameWpn ? inv.essenceRanks : null;
      } else {
        const defBase = isLv80 ? op.statsLv80 : op.statsLv90;
        const dst = S_BASE_STATS[i];
        dst.hp = defBase.hp;
        dst.atk = defBase.atk;
        dst.str = defBase.str;
        dst.agi = defBase.agi;
        dst.int = defBase.int;
        dst.wil = defBase.wil;
        dst.critRate = defBase.critRate;
        dst.critDmg = defBase.critDmg;
        S_WPN_LEVELS[i] = isLv80 ? 80 : 90;
        S_WPN_ATKS[i] = isLv80 ? w.baseAtkLv80 : w.baseAtkLv90;
        const defSk = isLv80 ? 0.8 : 1.0;
        S_SK_BASIC[i] = defSk;
        S_SK_BATTLE[i] = defSk;
        S_SK_COMBO[i] = defSk;
        S_SK_ULT[i] = defSk;
        S_CHAIN_MULTS[i] = isLv80
          ? op.basicChain.totalMultLv9 ?? op.basicChain.totalMult * 0.8
          : op.basicChain.totalMult;
        S_MLV_PHYS[i] = isLv80 ? M_LV_PHYS_80 : M_LV_PHYS_90;
        S_MLV_ARTS[i] = isLv80 ? M_LV_ARTS_80 : M_LV_ARTS_90;
        S_BURST_LV80_FLAG[i] = isLv80;
        S_ESSENCE_RANKS[i] = null;
      }
    }
  }

  if (precomputedKits) {
    S_POT_ADJ[0] = precomputedKits[i0];
    S_POT_ADJ[1] = precomputedKits[i1];
    S_POT_ADJ[2] = precomputedKits[i2];
    S_POT_ADJ[3] = precomputedKits[i3];
    S_OP_POTS[0] = S_POT_ADJ[0].pot;
    S_OP_POTS[1] = S_POT_ADJ[1].pot;
    S_OP_POTS[2] = S_POT_ADJ[2].pot;
    S_OP_POTS[3] = S_POT_ADJ[3].pot;
  } else {
    S_OP_POTS[0] = resolveOperatorPotential(S_OPS[0].id, settings);
    S_OP_POTS[1] = resolveOperatorPotential(S_OPS[1].id, settings);
    S_OP_POTS[2] = resolveOperatorPotential(S_OPS[2].id, settings);
    S_OP_POTS[3] = resolveOperatorPotential(S_OPS[3].id, settings);
    S_POT_ADJ[0] = applyOperatorPotential(getOperatorKit(S_OPS[0].id), S_OPS[0], S_OP_POTS[0], targetMode);
    S_POT_ADJ[1] = applyOperatorPotential(getOperatorKit(S_OPS[1].id), S_OPS[1], S_OP_POTS[1], targetMode);
    S_POT_ADJ[2] = applyOperatorPotential(getOperatorKit(S_OPS[2].id), S_OPS[2], S_OP_POTS[2], targetMode);
    S_POT_ADJ[3] = applyOperatorPotential(getOperatorKit(S_OPS[3].id), S_OPS[3], S_OP_POTS[3], targetMode);
  }

  S_KITS[0] = S_POT_ADJ[0].kit;
  S_KITS[1] = S_POT_ADJ[1].kit;
  S_KITS[2] = S_POT_ADJ[2].kit;
  S_KITS[3] = S_POT_ADJ[3].kit;

  const pilotOp = S_OPS[pilotIdx];
  const pilotKit = S_KITS[pilotIdx];

  // 1. Seed status bitmasks & resolve 2-pass Combo triggers
  let teamStatusMask = 0;
  for (let i = 0; i < 4; i++) {
    const p = S_POT_ADJ[i];
    const inf = p.battleInflictMask | p.ultInflictMask;
    S_SELF_INF[i] = inf;
    S_SELF_CON[i] = p.battleConsumeMask | p.ultConsumeMask;
    S_COMBO_MAX[i] = 0;
    teamStatusMask |= inf;
  }

  estimateRatesScratch(pilotIdx);

  for (let pass = 0; pass < 2; pass++) {
    if (S_RATES.vulnPer30s >= 0.8) teamStatusMask |= STATUS_BIT.vulnerability;
    if (S_RATES.electrificationPer30s >= 0.6) teamStatusMask |= STATUS_BIT.electrification;
    if (S_RATES.combustionPer30s >= 0.6) teamStatusMask |= STATUS_BIT.combustion;
    if (S_RATES.solidificationPer30s >= 0.6) teamStatusMask |= STATUS_BIT.solidification;
    if (S_RATES.corrosionPer30s >= 0.6) teamStatusMask |= STATUS_BIT.corrosion;
    if (S_RATES.artsInflictPer30s >= 1.5) teamStatusMask |= STATUS_BIT.arts_burst;

    let totalEstCb = 0;
    for (let i = 0; i < 4; i++) {
      if (S_COMBO_MAX[i] > 0) {
        totalEstCb += Math.min(S_COMBO_MAX[i], CYCLE_SEC / Math.max(6, S_KITS[i].combo.cd));
      }
    }

    let anyCombo = false;
    for (let i = 0; i < 4; i++) {
      const ownEst =
        S_COMBO_MAX[i] > 0
          ? Math.min(S_COMBO_MAX[i], CYCLE_SEC / Math.max(6, S_KITS[i].combo.cd))
          : 0;
      const otherEst = Math.max(totalEstCb - ownEst, pass === 0 ? 1.5 : 0);
      const cm = checkComboMaxTriggers(
        S_KITS[i].combo.trigger,
        S_OPS[i].id,
        teamStatusMask,
        otherEst,
        S_RATES
      );
      S_COMBO_MAX[i] = cm;
      if (cm > 0) anyCombo = true;
    }

    if (!anyCombo) break;

    let addedComboInflict = 0;
    for (let i = 0; i < 4; i++) {
      if (S_COMBO_MAX[i] > 0) {
        const cim = S_POT_ADJ[i].comboInflictMask;
        addedComboInflict |= cim & ~S_SELF_INF[i];
        S_SELF_INF[i] |= cim;
        S_SELF_CON[i] |= S_POT_ADJ[i].comboConsumeMask;
        teamStatusMask |= cim;
      }
    }

    if (pass === 0 || addedComboInflict !== 0) {
      estimateRatesScratch(pilotIdx);
    }
    if (
      pass === 0 &&
      addedComboInflict === 0 &&
      S_KITS[0].combo.trigger !== 'on_teammate_combo' &&
      S_KITS[1].combo.trigger !== 'on_teammate_combo' &&
      S_KITS[2].combo.trigger !== 'on_teammate_combo' &&
      S_KITS[3].combo.trigger !== 'on_teammate_combo'
    ) {
      break;
    }
  }

  // 2. Pre-resolve Combo CDR -> EXACT comboCasts & battleCasts BEFORE StatBag build!
  S_PRE_CDR[0] = 0;
  S_PRE_CDR[1] = 0;
  S_PRE_CDR[2] = 0;
  S_PRE_CDR[3] = 0;

  for (let i = 0; i < 4; i++) {
    const suit = gearArr[i].activeSuit;
    if (suit && (suit.id === 'suit_atb01' || suit.id === 'suit_combo_cd01')) {
      S_PRE_CDR[i] += 1 - (suit.bb.comboskill_cooldown ?? 0.85);
    }
    const pbs = S_KITS[i].talents.passiveBuffs;
    if (pbs) {
      for (let b = 0; b < pbs.length; b++) {
        const bf = pbs[b];
        if (bf.stat !== 'comboCdr') continue;
        if (bf.target === 'self') S_PRE_CDR[i] += bf.value;
        else if (bf.target === 'controlled') S_PRE_CDR[pilotIdx] += bf.value;
        else if (bf.target === 'team') {
          S_PRE_CDR[0] += bf.value;
          S_PRE_CDR[1] += bf.value;
          S_PRE_CDR[2] += bf.value;
          S_PRE_CDR[3] += bf.value;
        }
      }
    }
  }

  for (let i = 0; i < 4; i++) {
    if (S_COMBO_MAX[i] > 0) {
      const effCd = Math.max(2.5, S_KITS[i].combo.cd * (1 - Math.min(0.65, S_PRE_CDR[i])));
      S_COMBO_CASTS[i] = Math.min(CYCLE_SEC / effCd, S_COMBO_MAX[i]);
    } else {
      S_COMBO_CASTS[i] = 0;
    }
  }

  let vulnConsumersCount = 0;
  for (let i = 0; i < 4; i++) {
    if ((S_SELF_CON[i] & STATUS_BIT.vulnerability) !== 0) vulnConsumersCount++;
  }
  let avgVulnStacksPerConsume =
    vulnConsumersCount > 0
      ? Math.min(4, Math.max(0, S_RATES.vulnPer30s / Math.max(1.4, vulnConsumersCount * 1.6)))
      : 0;
  let steelOathRatio = Math.min(1, Math.max(0.15, S_RATES.physStatusPer30s / 5.5));
  let elecConsumeRatio = Math.min(1, S_RATES.electrificationPer30s / 2.2);

  const pilotFsCyclesForSp = (CYCLE_SEC * 0.72) / pilotKit.basicCycleSec;
  const pilotFinalStrikeSp = pilotFsCyclesForSp * pilotOp.basicChain.finalStrikeSp;

  let comboSpTotal = 0;
  let estUltSpTotal = 0;

  for (let i = 0; i < 4; i++) {
    const id = S_OPS[i].id;
    const rawBs = S_KITS[i].battle.spReturn;
    if (id === 'chr_0029_pograni') {
      const stackSp =
        avgVulnStacksPerConsume <= 0.3
          ? 0
          : Math.min(35, Math.max(5, avgVulnStacksPerConsume * 9 - 2));
      const p1Extra = S_OP_POTS[i] >= 1 ? (isAoe ? 15 : 5) : 0;
      S_BS_RET[i] = stackSp + p1Extra;
    } else if (rawBs > 0) {
      if (id === 'chr_0007_ikut') S_BS_RET[i] = rawBs * elecConsumeRatio;
      else if (id === 'chr_0003_endminf')
        S_BS_RET[i] = rawBs * Math.min(1, S_COMBO_CASTS[i] / 2.0);
      else if (id === 'chr_0024_deepfin')
        S_BS_RET[i] = rawBs * Math.min(1, S_RATES.cryoInflictPer30s / 2);
      else S_BS_RET[i] = rawBs;
    } else {
      S_BS_RET[i] = 0;
    }

    const rawCb = S_KITS[i].combo.spReturn;
    S_CB_RET[i] =
      rawCb > 0
        ? id === 'chr_0029_pograni'
          ? rawCb * Math.min(1, avgVulnStacksPerConsume / 3.5)
          : rawCb
        : 0;
    comboSpTotal += S_COMBO_CASTS[i] * S_CB_RET[i];

    const rawUlt = S_KITS[i].ultimate.spReturn;
    S_ULT_RET[i] = rawUlt > 0 ? (id === 'chr_0029_pograni' ? rawUlt * steelOathRatio : rawUlt) : 0;
    if (S_ULT_RET[i] > 0) {
      estUltSpTotal +=
        S_ULT_RET[i] * Math.min(1.25, CYCLE_SEC / Math.max(22, S_KITS[i].ultimate.cd));
    }
  }

  const totalSpGenerated =
    CYCLE_SEC * PASSIVE_SP_PER_SEC + pilotFinalStrikeSp + comboSpTotal + estUltSpTotal;

  S_BATTLE_CASTS[0] = 0;
  S_BATTLE_CASTS[1] = 0;
  S_BATTLE_CASTS[2] = 0;
  S_BATTLE_CASTS[3] = 0;
  let remainingSp = totalSpGenerated;

  for (let i = 0; i < 4; i++) {
    S_SETUP_SCORES[i] =
      (i === pilotIdx ? 15 : 0) +
      S_KITS[i].battle.priority +
      (S_BS_RET[i] >= 20 ? 4 : 0) +
      (S_KITS[i].battle.spCost <= 50 ? 4 : 0);
  }
  sort4IndicesDesc(S_SETUP_ORDER, S_SETUP_SCORES);

  for (let idx = 0; idx < 4; idx++) {
    const i = S_SETUP_ORDER[idx];
    const netCost = Math.max(25, S_KITS[i].battle.spCost - S_BS_RET[i]);
    const desiredMin = Math.min(CYCLE_SEC / Math.max(S_KITS[i].battle.minRecastSec, 15), 1.5);
    const affordMin = Math.min(desiredMin, Math.max(0, (remainingSp - 15) / netCost));
    if (affordMin >= 0.45) {
      S_BATTLE_CASTS[i] += affordMin;
      remainingSp -= netCost * affordMin;
    }
  }

  for (let i = 0; i < 4; i++) {
    const k = S_KITS[i];
    const bonusScale = getBattleBonusScale(
      S_OPS[i].id,
      k,
      teamStatusMask,
      avgVulnStacksPerConsume,
      elecConsumeRatio,
      S_RATES,
      1.8,
      S_COMBO_CASTS[i]
    );
    const effMult =
      (k.battle.mult + (k.battle.bonusMult || 0) * bonusScale) * (useInv ? S_SK_BATTLE[i] : 1);
    const netCost = Math.max(30, k.battle.spCost - S_BS_RET[i]);
    S_SPEND_COST[i] = netCost;
    S_SPEND_MAX[i] = CYCLE_SEC / Math.max(4.5, k.battle.minRecastSec);
    S_SPEND_VAL[i] =
      (effMult / netCost) * (i === pilotIdx ? 1.35 : 1.0) * (k.battle.priority / 7);
  }
  sort4IndicesDesc(S_SPEND_ORDER, S_SPEND_VAL);

  for (let idx = 0; idx < 4; idx++) {
    if (remainingSp <= 20) break;
    const i = S_SPEND_ORDER[idx];
    const headroom = Math.max(0, S_SPEND_MAX[i] - S_BATTLE_CASTS[i]);
    const canAfford = remainingSp / S_SPEND_COST[i];
    const add = Math.min(headroom, canAfford);
    if (add > 0) {
      S_BATTLE_CASTS[i] += add;
      remainingSp -= add * S_SPEND_COST[i];
    }
  }

  const totalTeamBsCasts =
    S_BATTLE_CASTS[0] + S_BATTLE_CASTS[1] + S_BATTLE_CASTS[2] + S_BATTLE_CASTS[3];
  let totalSpSpent = 0;
  let totalBsSpReturn = 0;
  for (let i = 0; i < 4; i++) {
    totalSpSpent += S_BATTLE_CASTS[i] * S_KITS[i].battle.spCost;
    totalBsSpReturn += S_BATTLE_CASTS[i] * S_BS_RET[i];
  }

  const teamSharedBsUsp = totalSpSpent * 0.065;
  const prevHeatInflict = S_RATES.heatInflictPer30s;
  const prevCryoNatInflict = S_RATES.cryoInflictPer30s + S_RATES.natureInflictPer30s;
  const prevNatInflict = S_RATES.natureInflictPer30s;

  resetRates(S_RATES);
  for (let i = 0; i < 4; i++) {
    const k = S_KITS[i];
    const id = S_OPS[i].id;
    let selfExtraUsp = k.talents.extraUspPerCycle || 0;
    if (id === 'chr_0016_laevat') {
      const ultHeat = prevHeatInflict >= 0.8 ? 1.4 : 0.4;
      const mStacks = S_BATTLE_CASTS[i] * 0.65 + S_COMBO_CASTS[i] + prevHeatInflict * 1.25 + ultHeat;
      const enh4Casts = Math.min(S_BATTLE_CASTS[i], Math.max(0, (mStacks - 0.8) / 4));
      selfExtraUsp += enh4Casts * 100;
      const bsE = teamSharedBsUsp;
      const cbE = S_COMBO_CASTS[i] * k.combo.uspGain;
      S_PRE_ULT[i] = Math.min(
        CYCLE_SEC / Math.max(10, k.ultimate.cd),
        ((bsE + cbE + selfExtraUsp) * 1.15) / Math.max(40, k.ultimate.energyCost)
      );
      tallyMaskRates(S_POT_ADJ[i].battleInflictMask, enh4Casts, S_RATES);
      tallyMaskRates(S_POT_ADJ[i].comboInflictMask, S_COMBO_CASTS[i], S_RATES);
      tallyMaskRates(S_POT_ADJ[i].ultInflictMask, S_PRE_ULT[i], S_RATES);
      continue;
    } else if (id === 'chr_0017_yvonne') {
      if (prevCryoNatInflict >= 0.6) {
        const enhBs = Math.min(S_BATTLE_CASTS[i], prevCryoNatInflict);
        const avgLayers = Math.min(2.5, Math.max(1, prevCryoNatInflict / Math.max(1, enhBs)));
        selfExtraUsp += enhBs * (10 + 30 * avgLayers);
      }
    } else if (id === 'chr_0034_typhoea') {
      selfExtraUsp += Math.min(S_BATTLE_CASTS[i] * 5, prevNatInflict) * 12;
    } else if (id === 'chr_0030_zhuangfy') {
      selfExtraUsp += S_BATTLE_CASTS[i] * (9 + 18 * elecConsumeRatio);
    }

    const bsE = k.ultimate.selfEnergyOnly ? S_BATTLE_CASTS[i] * 16 : teamSharedBsUsp;
    const cbE = S_COMBO_CASTS[i] * k.combo.uspGain;
    S_PRE_ULT[i] = Math.min(
      CYCLE_SEC / Math.max(10, k.ultimate.cd),
      ((bsE + cbE + selfExtraUsp) * 1.15) / Math.max(40, k.ultimate.energyCost)
    );

    tallyMaskRates(S_POT_ADJ[i].battleInflictMask, S_BATTLE_CASTS[i], S_RATES);
    tallyMaskRates(S_POT_ADJ[i].comboInflictMask, S_COMBO_CASTS[i], S_RATES);
    tallyMaskRates(S_POT_ADJ[i].ultInflictMask, S_PRE_ULT[i], S_RATES);
  }
  finalizeCrossElementRates(S_RATES);

  // Re-clamp infliction/reaction-gated Combos against actual post-SP infliction rates
  let postClamped = false;
  for (let i = 0; i < 4; i++) {
    if (S_COMBO_CASTS[i] <= 0) continue;
    const tr = S_KITS[i].combo.trigger;
    if (
      tr === 'on_vulnerability_and_arts' ||
      tr === 'on_heat_consume' ||
      tr === 'on_cryo_or_heat_consume' ||
      tr === 'on_electrification_or_consume'
    ) {
      const postMax = checkComboMaxTriggers(tr, S_OPS[i].id, teamStatusMask, 2.0, S_RATES);
      if (postMax < S_COMBO_CASTS[i]) {
        S_COMBO_CASTS[i] = postMax;
        if (postMax <= 0) S_COMBO_MAX[i] = 0;
        postClamped = true;
      }
    }
  }
  if (postClamped) {
    resetRates(S_RATES);
    for (let i = 0; i < 4; i++) {
      tallyMaskRates(S_POT_ADJ[i].battleInflictMask, S_BATTLE_CASTS[i], S_RATES);
      tallyMaskRates(S_POT_ADJ[i].comboInflictMask, S_COMBO_CASTS[i], S_RATES);
      tallyMaskRates(S_POT_ADJ[i].ultInflictMask, S_PRE_ULT[i], S_RATES);
    }
    finalizeCrossElementRates(S_RATES);
  }

  let totalVulnConsumeCasts = 0;
  for (let i = 0; i < 4; i++) {
    const p = S_POT_ADJ[i];
    if ((p.battleConsumeMask & STATUS_BIT.vulnerability) !== 0)
      totalVulnConsumeCasts += S_BATTLE_CASTS[i];
    if ((p.comboConsumeMask & STATUS_BIT.vulnerability) !== 0)
      totalVulnConsumeCasts += S_COMBO_CASTS[i];
    if ((p.ultConsumeMask & STATUS_BIT.vulnerability) !== 0)
      totalVulnConsumeCasts += S_PRE_ULT[i];
  }
  const vTotal = S_RATES.vulnPer30s;
  const vulnEffStacksOnHit =
    vTotal >= 0.7 && totalVulnConsumeCasts > 0
      ? Math.min(4, Math.max(1, Math.min(vTotal, 1.0 + vTotal * 0.58)))
      : 0;
  const vulnProcFrac =
    vulnEffStacksOnHit > 0 && totalVulnConsumeCasts > 0
      ? Math.min(1, vTotal / Math.max(0.5, totalVulnConsumeCasts * vulnEffStacksOnHit))
      : 0;
  avgVulnStacksPerConsume =
    vulnEffStacksOnHit > 0 ? vulnEffStacksOnHit * Math.min(1, vulnProcFrac * 1.35) : 0;
  // Max Vulnerability stacks consumed in a 20s window (for 20s max-stack passives like Grizzled Edge & Amaranthine Tassel)
  const maxVulnStacksWindow =
    vTotal >= 0.7 ? Math.min(4, Math.max(vulnEffStacksOnHit, vTotal * 0.85)) : 0;

  steelOathRatio = Math.min(1, Math.max(0.15, S_RATES.physStatusPer30s / 5.5));
  elecConsumeRatio = Math.min(1, S_RATES.electrificationPer30s / 2.2);

  let hasZhuangCombo = false;
  for (let i = 0; i < 4; i++) {
    if (S_OPS[i].id === 'chr_0030_zhuangfy' && S_COMBO_MAX[i] > 0) hasZhuangCombo = true;
  }
  const sElec = Math.min(
    4,
    1 + Math.max(0, (S_RATES.elecInflictPer30s - 1.5) * 0.4) + (hasZhuangCombo ? 0.85 : 0)
  );
  const sCorr = Math.min(4, 1 + Math.max(0, (S_RATES.natureInflictPer30s - 1.2) * 0.45));
  const sComb = Math.min(4, 1 + Math.max(0, (S_RATES.heatInflictPer30s - 1.5) * 0.4));
  const sSolid = Math.min(4, 1 + Math.max(0, (S_RATES.cryoInflictPer30s - 1.5) * 0.4));

  for (let i = 0; i < 4; i++) {
    S_SELF_ARTS_INF[i] = 0;
    S_SELF_ARTS_BURST[i] = 0;
    S_SELF_REACT_APP[i] = 0;
    S_SELF_COMB_APP[i] = 0;
    S_SELF_REACT_CON[i] = 0;
    S_SELF_PHYS_STAT[i] = 0;
    S_SELF_VULN_APP[i] = 0;
    S_SELF_LIFT_APP[i] = 0;
    S_SELF_HEAT_INF[i] = 0;
    S_SELF_CRYS_SOL[i] = 0;

    const p = S_POT_ADJ[i];
    const id = S_OPS[i].id;
    const el = S_OPS[i].element;
    const elRate =
      el === 'Electric'
        ? S_RATES.elecInflictPer30s
        : el === 'Heat'
          ? S_RATES.heatInflictPer30s
          : el === 'Cryo'
            ? S_RATES.cryoInflictPer30s
            : el === 'Nature'
              ? S_RATES.natureInflictPer30s
              : 0;

    for (let s = 0; s < 3; s++) {
      const c = s === 0 ? S_BATTLE_CASTS[i] : s === 1 ? S_COMBO_CASTS[i] : S_PRE_ULT[i];
      if (c <= 0) continue;
      const im = s === 0 ? p.battleInflictMask : s === 1 ? p.comboInflictMask : p.ultInflictMask;
      const cm = s === 0 ? p.battleConsumeMask : s === 1 ? p.comboConsumeMask : p.ultConsumeMask;

      if ((im & ARTS_INFLICT_MASK) !== 0) {
        S_SELF_ARTS_INF[i] += c;
        if (elRate >= 1.6) {
          S_SELF_ARTS_BURST[i] += c * Math.min(0.85, Math.max(0, (elRate - 1.1) / elRate));
        }
      }
      if ((im & STATUS_BIT.arts_burst) !== 0) {
        if (id === 'chr_0034_typhoea' && s === 0) {
          const extraArrows = Math.min(
            2.8,
            S_RATES.natureInflictPer30s * 0.85 + S_COMBO_CASTS[i] * 0.6
          );
          S_SELF_ARTS_BURST[i] += c * ((i === pilotIdx ? 1.0 : 0.4) + extraArrows);
        } else if (id === 'chr_0034_typhoea' && s === 2) {
          S_SELF_ARTS_BURST[i] += c * 2.0;
        } else {
          S_SELF_ARTS_BURST[i] += c;
        }
      }
      if ((im & ARTS_REACTION_MASK) !== 0) {
        if (id === 'chr_0016_laevat' && s === 0) {
          const bScale = getBattleBonusScale(
            id,
            S_KITS[i],
            teamStatusMask,
            avgVulnStacksPerConsume,
            elecConsumeRatio,
            S_RATES,
            S_BATTLE_CASTS[i],
            S_COMBO_CASTS[i]
          );
          S_SELF_REACT_APP[i] += c * bScale;
          S_SELF_COMB_APP[i] += c * bScale;
        } else {
          S_SELF_REACT_APP[i] += c;
          if ((im & STATUS_BIT.combustion) !== 0) S_SELF_COMB_APP[i] += c;
        }
      }
      if ((cm & ARTS_REACTION_MASK) !== 0) {
        const avail =
          ((cm & STATUS_BIT.electrification) !== 0 ? S_RATES.electrificationPer30s : 0) +
          ((cm & STATUS_BIT.corrosion) !== 0 ? S_RATES.corrosionPer30s : 0) +
          ((cm & STATUS_BIT.combustion) !== 0 ? S_RATES.combustionPer30s : 0) +
          ((cm & STATUS_BIT.solidification) !== 0 ? S_RATES.solidificationPer30s : 0);
        S_SELF_REACT_CON[i] += Math.min(c, avail);
      }
      if ((im & PHYS_STATUS_MASK) !== 0) {
        const both = (im & STATUS_BIT.lift) !== 0 && (im & STATUS_BIT.knockdown) !== 0;
        S_SELF_PHYS_STAT[i] += c * (both ? 2 : 1);
      }
      if ((im & VULN_APPLY_MASK) !== 0) {
        const both = (im & STATUS_BIT.lift) !== 0 && (im & STATUS_BIT.knockdown) !== 0;
        S_SELF_VULN_APP[i] += c * (both ? 2 : 1);
      }
      if ((im & STATUS_BIT.lift) !== 0) S_SELF_LIFT_APP[i] += c;
      if ((im & STATUS_BIT.heat_inflict) !== 0) S_SELF_HEAT_INF[i] += c;
      if ((im & (STATUS_BIT.originium_crystal | STATUS_BIT.solidification)) !== 0) {
        S_SELF_CRYS_SOL[i] += c;
      }
    }
  }

  const explicitReactSum =
    S_SELF_REACT_APP[0] + S_SELF_REACT_APP[1] + S_SELF_REACT_APP[2] + S_SELF_REACT_APP[3];
  const crossPool = Math.max(0, S_RATES.artsReactionPer30s - explicitReactSum);
  if (crossPool > 0 && S_RATES.artsInflictPer30s > 0) {
    for (let i = 0; i < 4; i++) {
      if (S_SELF_ARTS_INF[i] > 0 && (S_SELF_INF[i] & ARTS_REACTION_MASK) === 0) {
        const share = (S_SELF_ARTS_INF[i] / S_RATES.artsInflictPer30s) * crossPool * 0.5;
        S_SELF_REACT_APP[i] += share;
        if (S_OPS[i].element === 'Heat') S_SELF_COMB_APP[i] += share;
      }
    }
  }

  // 3. Build StatBags in-place
  const combustAndCorrodePer30s = S_RATES.combustionPer30s + S_RATES.corrosionPer30s;
  const hasEssence = settings.weaponHasEssence;

  for (let i = 0; i < 4; i++) {
    const op = S_OPS[i];
    const pAdj = S_POT_ADJ[i];
    const baseStats = useInv ? S_BASE_STATS[i] : isLv80 ? op.statsLv80 : op.statsLv90;
    const bag = S_BAGS[i];
    resetStatBag(bag);
    const kit = S_KITS[i];
    const isControlled = i === pilotIdx;

    let kitCritAvg = 0;
    if (kit.combo.buffs && S_COMBO_CASTS[i] > 0) {
      for (let b = 0; b < kit.combo.buffs.length; b++) {
        const bf = kit.combo.buffs[b];
        if (bf.stat === 'critRate') {
          kitCritAvg += bf.value * Math.min(1, (S_COMBO_CASTS[i] * (bf.durationSec ?? 12)) / CYCLE_SEC);
        }
      }
    }
    if (kit.ultimate.buffs && S_PRE_ULT[i] > 0) {
      for (let b = 0; b < kit.ultimate.buffs.length; b++) {
        const bf = kit.ultimate.buffs[b];
        if (bf.stat === 'critRate') {
          kitCritAvg += bf.value * Math.min(1, (S_PRE_ULT[i] * (bf.durationSec ?? 10)) / CYCLE_SEC);
        }
      }
    }

    applyBakedGearStats(bag, gearVecArr[i]);
    applyPotentialBonusToBag(bag, pAdj.bonusStats);

    S_CTX.op = op;
    S_CTX.baseStats = baseStats;
    S_CTX.kit = kit;
    S_CTX.isControlled = isControlled;
    S_CTX.comboTriggered = S_COMBO_MAX[i] > 0;
    S_CTX.selfInflictMask = S_SELF_INF[i];
    S_CTX.selfConsumeMask = S_SELF_CON[i];
    S_CTX.teamStatusMask = teamStatusMask;
    S_CTX.battleInflictMask = pAdj.battleInflictMask;
    S_CTX.comboInflictMask = pAdj.comboInflictMask;
    S_CTX.ultInflictMask = pAdj.ultInflictMask;
    S_CTX.battleConsumeMask = pAdj.battleConsumeMask;
    S_CTX.comboConsumeMask = pAdj.comboConsumeMask;
    S_CTX.hasHeatSuscBuff = pAdj.hasHeatSuscBuff;
    S_CTX.targetMode = targetMode;
    S_CTX.kitCritRateAvg = kitCritAvg;
    S_CTX.battleCasts = S_BATTLE_CASTS[i];
    S_CTX.comboCasts = S_COMBO_CASTS[i];
    S_CTX.estUltCasts = S_PRE_ULT[i];
    S_CTX.totalTeamBsCasts = totalTeamBsCasts;
    S_CTX.avgVulnStacks = avgVulnStacksPerConsume;
    S_CTX.maxVulnStacksWindow = maxVulnStacksWindow;
    S_CTX.vulnProcFrac = vulnProcFrac;
    S_CTX.vulnPer30s = S_RATES.vulnPer30s;
    S_CTX.vulnConsumersCount = vulnConsumersCount;
    S_CTX.consumedReactionLevel =
      (S_SELF_CON[i] & STATUS_BIT.electrification) !== 0
        ? sElec
        : (S_SELF_CON[i] & STATUS_BIT.corrosion) !== 0
          ? sCorr
          : 1;
    S_CTX.consumedInflictStacks =
      (S_SELF_CON[i] & ARTS_INFLICT_MASK) !== 0
        ? Math.min(
            4,
            Math.max(1, S_RATES.artsInflictPer30s / Math.max(1, S_BATTLE_CASTS[i] + S_COMBO_CASTS[i]))
          )
        : 0;
    S_CTX.selfArtsInflictPer30s = S_SELF_ARTS_INF[i];
    S_CTX.selfArtsBurstPer30s = S_SELF_ARTS_BURST[i];
    S_CTX.selfReactionAppsPer30s = S_SELF_REACT_APP[i];
    S_CTX.selfReactionConsumesPer30s = S_SELF_REACT_CON[i];
    S_CTX.selfPhysStatusAppsPer30s = S_SELF_PHYS_STAT[i];
    S_CTX.selfVulnAppsPer30s = S_SELF_VULN_APP[i];
    S_CTX.selfLiftAppsPer30s = S_SELF_LIFT_APP[i];
    S_CTX.selfHeatInflictPer30s = S_SELF_HEAT_INF[i];
    S_CTX.selfCrystalOrSolidPer30s = S_SELF_CRYS_SOL[i];
    S_CTX.combustAndCorrodePer30s = combustAndCorrodePer30s;

    if (S_OVERRIDE_ESSENCE_RANKS) {
      applyWeaponSkillsExact(
        bag,
        weaponsArr[i],
        wPotsArr[i],
        useInv ? S_WPN_LEVELS[i] : 90,
        S_OVERRIDE_ESSENCE_RANKS[i],
        hasEssence,
        S_CTX
      );
    } else if (useInv) {
      applyWeaponSkillsExact(
        bag,
        weaponsArr[i],
        wPotsArr[i],
        S_WPN_LEVELS[i],
        S_ESSENCE_RANKS[i],
        hasEssence,
        S_CTX
      );
    } else {
      applyWeaponSkills(bag, weaponsArr[i], wPotsArr[i], hasEssence, S_CTX);
    }
    applySuitBonus(bag, gearArr[i].activeSuit, S_CTX);

    const pbs = kit.talents.passiveBuffs;
    if (pbs) {
      for (let b = 0; b < pbs.length; b++) {
        const bf = pbs[b];
        if (bf.target === 'self' && !bf.scaleAttr) {
          applyBuffToBag(bag, bf.stat, bf.value);
        }
      }
    }
  }

  // 4. Resolve ALL 4 attributes with exact (1 + allAttrPct) scaling on str, agi, int, AND wil!
  for (let i = 0; i < 4; i++) {
    const op = S_OPS[i];
    const b = S_BAGS[i];
    const base = useInv ? S_BASE_STATS[i] : isLv80 ? op.statsLv80 : op.statsLv90;
    const attrs = S_ATTRS[i];
    const ma = op.mainAttr;
    const sa = op.subAttr;
    attrs.str =
      (base.str + b.str) *
      (1 + b.allAttrPct + (ma === 'str' ? b.mainAttrPct : sa === 'str' ? b.subAttrPct : 0));
    attrs.agi =
      (base.agi + b.agi) *
      (1 + b.allAttrPct + (ma === 'agi' ? b.mainAttrPct : sa === 'agi' ? b.subAttrPct : 0));
    attrs.int =
      (base.int + b.int) *
      (1 + b.allAttrPct + (ma === 'int' ? b.mainAttrPct : sa === 'int' ? b.subAttrPct : 0));
    attrs.wil =
      (base.wil + b.wil) *
      (1 + b.allAttrPct + (ma === 'wil' ? b.mainAttrPct : sa === 'wil' ? b.subAttrPct : 0));

    const pbs = S_KITS[i].talents.passiveBuffs;
    if (pbs) {
      for (let t = 0; t < pbs.length; t++) {
        const tb = pbs[t];
        if (tb.target === 'self' && tb.scaleAttr && tb.scalePerPoint) {
          const scA = tb.scaleAttr;
          const attrV =
            scA === 'str'
              ? attrs.str
              : scA === 'agi'
                ? attrs.agi
                : scA === 'int'
                  ? attrs.int
                  : attrs.wil;
          const val = Math.min(tb.scaleMax ?? 10, attrV * tb.scalePerPoint);
          applyBuffToBag(b, tb.stat, val);
        }
      }
    }
  }

  // Team/controlled passive ultGainEff & comboCdr
  for (let i = 0; i < 4; i++) {
    const pbs = S_KITS[i].talents.passiveBuffs;
    if (!pbs) continue;
    for (let t = 0; t < pbs.length; t++) {
      const bf = pbs[t];
      if (bf.target === 'team' || bf.target === 'controlled') {
        for (let j = 0; j < 4; j++) {
          if (bf.target === 'controlled' && j !== pilotIdx) continue;
          if (bf.professions && !bf.professions.includes(S_OPS[j].profession)) continue;
          applyBuffToBag(S_BAGS[j], bf.stat, bf.value);
        }
      }
    }
  }

  // 5. Exact Ultimate casts per 30s
  for (let i = 0; i < 4; i++) {
    const k = S_KITS[i];
    const id = S_OPS[i].id;
    const bsEnergy = k.ultimate.selfEnergyOnly ? S_BATTLE_CASTS[i] * 16 : teamSharedBsUsp;
    const comboEnergy = S_COMBO_CASTS[i] * k.combo.uspGain;
    let extraSkillUsp = 0;
    let unscaledUsp = 0;

    if (id === 'chr_0016_laevat') {
      const ultHeat = S_RATES.heatInflictPer30s >= 0.8 ? S_PRE_ULT[i] * 1.8 : S_PRE_ULT[i] * 0.6;
      const mStacks = S_BATTLE_CASTS[i] * 0.65 + S_COMBO_CASTS[i] + S_RATES.heatInflictPer30s * 1.25 + ultHeat;
      const enh4Casts = Math.min(S_BATTLE_CASTS[i], Math.max(0, (mStacks - 0.8) / 4));
      extraSkillUsp += enh4Casts * 100;
    } else if (id === 'chr_0017_yvonne') {
      const layers = S_RATES.cryoInflictPer30s + S_RATES.natureInflictPer30s;
      if (layers >= 0.6) {
        const enhBs = Math.min(S_BATTLE_CASTS[i], layers);
        const avgLayers = Math.min(2.5, Math.max(1, layers / Math.max(1, enhBs)));
        extraSkillUsp += enhBs * (10 + 30 * avgLayers);
      }
    } else if (id === 'chr_0034_typhoea') {
      extraSkillUsp += Math.min(S_BATTLE_CASTS[i] * 5, S_RATES.natureInflictPer30s) * 12;
    } else if (id === 'chr_0030_zhuangfy') {
      extraSkillUsp += S_BATTLE_CASTS[i] * (9 + 18 * elecConsumeRatio);
    }

    if (k.talents.extraUspPerCycle) {
      if (id === 'chr_0003_endminf') unscaledUsp += k.talents.extraUspPerCycle;
      else extraSkillUsp += k.talents.extraUspPerCycle;
    }

    const totalEnergy =
      (bsEnergy + comboEnergy + extraSkillUsp) * (1 + S_BAGS[i].ultGainEff) + unscaledUsp;
    S_ULT_CASTS[i] = Math.min(
      totalEnergy / Math.max(40, k.ultimate.energyCost),
      CYCLE_SEC / Math.max(10, k.ultimate.cd)
    );
  }

  // Exact Stagger Uptime
  const teamPilotFsExtraPoise =
    S_POT_ADJ[0].pilotFinalStrikeExtraPoise +
    S_POT_ADJ[1].pilotFinalStrikeExtraPoise +
    S_POT_ADJ[2].pilotFinalStrikeExtraPoise +
    S_POT_ADJ[3].pilotFinalStrikeExtraPoise;

  let totalPoisePer30s =
    pilotFsCyclesForSp *
    (pilotOp.basicChain.finalStrikeStagger * (1 + S_BAGS[pilotIdx].finalStrikeStaggerPct) +
      teamPilotFsExtraPoise) *
    (1 + S_BAGS[pilotIdx].staggerEffPct);

  for (let i = 0; i < 4; i++) {
    const k = S_KITS[i];
    const memberPoise =
      S_BATTLE_CASTS[i] * k.battle.poise +
      S_COMBO_CASTS[i] * k.combo.poise +
      S_ULT_CASTS[i] * k.ultimate.poise +
      S_BAGS[i].extraPoisePer30s;
    totalPoisePer30s += memberPoise * (1 + S_BAGS[i].staggerEffPct);
  }
  const breaksPer30s = totalPoisePer30s / 180;
  const staggerUptime = Math.min(
    isAoe ? 0.5 : 0.45,
    (breaksPer30s * 6 * (isAoe ? 1.2 : 1.0)) / CYCLE_SEC
  );

  // 6. Aggregate Non-Stacking Gear/Weapon Team Buffs & Operator Kit Buffs
  resetExtraBuffAcc(S_EXTRA[0]);
  resetExtraBuffAcc(S_EXTRA[1]);
  resetExtraBuffAcc(S_EXTRA[2]);
  resetExtraBuffAcc(S_EXTRA[3]);

  const teamBuffSummary: string[] | null = buildFullResult ? [] : null;
  const activeBuffsByMember: string[][] | null = buildFullResult ? [[], [], [], []] : null;

  let nsCount = 0;
  for (let i = 0; i < 4; i++) {
    const cnt = S_BAGS[i].nonStackCount;
    const nsList = S_BAGS[i].nonStackBuffs;
    for (let n = 0; n < cnt; n++) {
      const ns = nsList[n];
      let foundIdx = -1;
      for (let b = 0; b < nsCount; b++) {
        if (S_NS_POOL[b].key === ns.key) {
          foundIdx = b;
          break;
        }
      }
      if (foundIdx === -1) {
        if (nsCount < S_NS_POOL.length) {
          const slot = S_NS_POOL[nsCount++];
          slot.key = ns.key;
          slot.label = ns.label;
          slot.stat = ns.stat;
          slot.value = ns.value;
          slot.providerIdx = i;
          slot.excludeSelf = ns.excludeSelf;
          slot.excludeElement = ns.excludeElement;
        }
      } else if (ns.value > S_NS_POOL[foundIdx].value) {
        const slot = S_NS_POOL[foundIdx];
        slot.label = ns.label;
        slot.value = ns.value;
        slot.providerIdx = i;
        slot.excludeSelf = ns.excludeSelf;
        slot.excludeElement = ns.excludeElement;
      } else if (ns.value === S_NS_POOL[foundIdx].value) {
        const slot = S_NS_POOL[foundIdx];
        // If two distinct members both provide an excludeSelf team buff (e.g. 2× Eternal Xiranite),
        // each buffs the other so all 4 members receive it (and remains slot-order symmetric).
        if (slot.excludeSelf && ns.excludeSelf && i !== slot.providerIdx) {
          slot.excludeSelf = false;
        }
        if (S_OPS[i].id < S_OPS[slot.providerIdx].id) {
          slot.providerIdx = i;
        }
      }
    }
  }

  for (let b = 0; b < nsCount; b++) {
    const ns = S_NS_POOL[b];
    if (buildFullResult) {
      teamBuffSummary!.push(ns.label);
      activeBuffsByMember![ns.providerIdx].push(ns.label);
    }
    for (let j = 0; j < 4; j++) {
      if (ns.excludeSelf && j === ns.providerIdx) continue;
      if (ns.excludeElement && S_OPS[j].element === ns.excludeElement) continue;
      const m = S_EXTRA[j];
      if (ns.stat === 'teamAtkPct') m.atkPct += ns.value;
      else if (ns.stat === 'teamAllDmgPct') m.allDmgPct += ns.value;
      else if (ns.stat === 'teamArtsDmgPct') m.artsDmgPct += ns.value;
      else if (ns.stat === 'teamPhysDmgPct') m.physDmgPct += ns.value;
      else if (ns.stat === 'teamHeatDmgPct') m.heatDmgPct += ns.value;
      else if (ns.stat === 'teamElectricDmgPct') m.electricDmgPct += ns.value;
      else if (ns.stat === 'teamArtsIntensity') m.artsIntensity += ns.value;
      else if (ns.stat === 'enemyArtsTakenPct') m.suscArts += ns.value;
      else if (ns.stat === 'enemyCryoTakenPct') m.suscCryo += ns.value;
      else if (ns.stat === 'enemyAllTakenPct') m.suscAll += ns.value;
    }
  }

  let linkProcsPer30s = 0;
  for (let i = 0; i < 4; i++) {
    const p = S_POT_ADJ[i];
    if ((p.battleInflictMask & STATUS_BIT.link) !== 0) linkProcsPer30s += S_BATTLE_CASTS[i];
    if ((p.comboInflictMask & STATUS_BIT.link) !== 0) linkProcsPer30s += S_COMBO_CASTS[i];
    if ((p.ultInflictMask & STATUS_BIT.link) !== 0) linkProcsPer30s += S_ULT_CASTS[i];
  }

  for (let i = 0; i < 4; i++) {
    const id = S_OPS[i].id;
    const bsRel =
      id === 'chr_0007_ikut'
        ? elecConsumeRatio
        : id === 'chr_0037_minghe'
          ? Math.min(1, S_COMBO_CASTS[i] / Math.max(0.8, S_BATTLE_CASTS[i]))
          : id === 'chr_0003_endminf'
            ? S_RATES.vulnPer30s < 0.7 && S_RATES.physStatusPer30s < 1.2
              ? 0
              : Math.min(
                  1,
                  Math.min(S_COMBO_CASTS[i], S_RATES.vulnPer30s * 0.9 + 0.3) /
                    Math.max(0.8, S_BATTLE_CASTS[i])
                )
            : 1;
    const ultRel = id === 'chr_0029_pograni' ? steelOathRatio : 1;
    applyKitBuffListScratch(
      i,
      pilotIdx,
      S_KITS[i].battle.buffs,
      S_BATTLE_CASTS[i],
      bsRel,
      buildFullResult,
      teamBuffSummary,
      activeBuffsByMember
    );
    applyKitBuffListScratch(
      i,
      pilotIdx,
      S_KITS[i].combo.buffs,
      S_COMBO_CASTS[i],
      1,
      buildFullResult,
      teamBuffSummary,
      activeBuffsByMember
    );
    applyKitBuffListScratch(
      i,
      pilotIdx,
      S_KITS[i].ultimate.buffs,
      S_ULT_CASTS[i],
      ultRel,
      buildFullResult,
      teamBuffSummary,
      activeBuffsByMember
    );
  }

  // 7. Exact Hyperbolic Effect Enhancement EE(AI) for Breach, Electrification & Corrosion!
  const reactionsTriggered: string[] | null = buildFullResult ? [] : null;

  if ((teamStatusMask & STATUS_BIT.breach) !== 0 && vulnProcFrac > 0.1) {
    let breachCasts = 0;
    let breachAiSum = 0;
    let breachProviderIdx = -1;
    for (let i = 0; i < 4; i++) {
      const p = S_POT_ADJ[i];
      let c = 0;
      if ((p.battleInflictMask & STATUS_BIT.breach) !== 0) c += S_BATTLE_CASTS[i];
      if ((p.comboInflictMask & STATUS_BIT.breach) !== 0) c += S_COMBO_CASTS[i];
      if ((p.ultInflictMask & STATUS_BIT.breach) !== 0) c += S_ULT_CASTS[i];
      if (c > 0) {
        breachProviderIdx = i;
        breachCasts += c;
        breachAiSum += c * (S_BAGS[i].artsIntensity + S_EXTRA[i].artsIntensity);
      }
    }
    if (breachCasts > 0) {
      const breachAi = breachAiSum / breachCasts;
      const sBreach = vulnEffStacksOnHit;
      const breachDebuff = (0.08 + 0.04 * sBreach) * calcEE(breachAi);
      const breachDur = 6 + 6 * sBreach;
      const breachUptime = Math.min(1, (breachCasts * vulnProcFrac * breachDur) / CYCLE_SEC);
      const effBreach = breachDebuff * breachUptime;
      for (let j = 0; j < 4; j++) S_EXTRA[j].suscPhysical += effBreach;
      if (buildFullResult && breachProviderIdx >= 0) {
        const label = `Breach (+${Math.round(effBreach * 100)}% Phys Taken avg)`;
        activeBuffsByMember![breachProviderIdx].push(label);
        teamBuffSummary!.push(`${S_OPS[breachProviderIdx].name}: ${label}`);
      }
    }
  }

  if (S_RATES.electrificationPer30s >= 0.5) {
    let elecWeight = 0;
    let elecAiSum = 0;
    let elecScale = 1;
    let elecDurScale = 1;
    let teamConsumesElec = false;
    for (let i = 0; i < 4; i++) {
      if (S_POT_ADJ[i].electrificationDebuffScale > elecScale) {
        elecScale = S_POT_ADJ[i].electrificationDebuffScale;
      }
      if (S_POT_ADJ[i].electrificationDurationScale > elecDurScale) {
        elecDurScale = S_POT_ADJ[i].electrificationDurationScale;
      }
      if ((S_SELF_CON[i] & STATUS_BIT.electrification) !== 0) teamConsumesElec = true;
      const w =
        ((S_SELF_INF[i] & STATUS_BIT.electrification) !== 0 ? 2.0 : 0) +
        ((S_SELF_INF[i] & STATUS_BIT.electric_inflict) !== 0 ? 1.0 : 0);
      if (w > 0) {
        elecWeight += w;
        elecAiSum += w * (S_BAGS[i].artsIntensity + S_EXTRA[i].artsIntensity);
      }
    }
    const elecAi = elecWeight > 0 ? elecAiSum / elecWeight : 0;
    const elecDebuff = (0.08 + 0.04 * sElec) * calcEE(elecAi) * elecScale;
    const elecDur = (6 + 6 * sElec) * elecDurScale;
    const elecUptime = Math.min(
      0.94,
      (S_RATES.electrificationPer30s * elecDur) / (teamConsumesElec ? CYCLE_SEC * 1.35 : CYCLE_SEC)
    );
    const effElec = elecDebuff * elecUptime;
    for (let j = 0; j < 4; j++) S_EXTRA[j].suscArts += effElec;
    if (buildFullResult) {
      reactionsTriggered!.push(
        elecScale > 1
          ? `Electrification (${elecScale}×, +${Math.round(effElec * 100)}% Arts Taken)`
          : `Electrification (+${Math.round(effElec * 100)}% Arts Taken)`
      );
    }
  }

  if (S_RATES.corrosionPer30s >= 0.5) {
    let corrWeight = 0;
    let corrAiSum = 0;
    let corrCapMult = 1;
    let corrExtraDur = 0;
    let teamConsumesCorr = false;
    for (let i = 0; i < 4; i++) {
      if (S_POT_ADJ[i].corrosionCapMult > corrCapMult) corrCapMult = S_POT_ADJ[i].corrosionCapMult;
      if (S_POT_ADJ[i].corrosionExtraDurSec > corrExtraDur)
        corrExtraDur = S_POT_ADJ[i].corrosionExtraDurSec;
      if ((S_SELF_CON[i] & STATUS_BIT.corrosion) !== 0) teamConsumesCorr = true;
      const w =
        ((S_SELF_INF[i] & STATUS_BIT.corrosion) !== 0 ? 2.0 : 0) +
        ((S_SELF_INF[i] & STATUS_BIT.nature_inflict) !== 0 ? 1.0 : 0);
      if (w > 0) {
        corrWeight += w;
        corrAiSum += w * (S_BAGS[i].artsIntensity + S_EXTRA[i].artsIntensity);
      }
    }
    const corrAi = corrWeight > 0 ? corrAiSum / corrWeight : 0;
    const corrDur = 15 + corrExtraDur;
    const rampAvg = Math.min(
      0.94,
      0.7667 + corrExtraDur * 0.008 + Math.max(0, S_RATES.corrosionPer30s - 1.0) * 0.06
    );
    const corrShred = (8 + 4 * sCorr) * calcEE(corrAi) * corrCapMult * rampAvg;
    const corrUptime = Math.min(
      0.96,
      (S_RATES.corrosionPer30s * corrDur) / (teamConsumesCorr ? CYCLE_SEC * 1.35 : CYCLE_SEC)
    );
    const effShred = corrShred * corrUptime;
    for (let j = 0; j < 4; j++) S_EXTRA[j].resShredAll += effShred;
    if (buildFullResult) {
      reactionsTriggered!.push(`Corrosion (-${effShred.toFixed(1)} All RES)`);
    }
  }

  if (buildFullResult) {
    if (S_RATES.combustionPer30s >= 0.6) reactionsTriggered!.push('Combustion (Heat DoT)');
    if (S_RATES.solidificationPer30s >= 0.6) {
      const hasShatter = (teamStatusMask & (PHYS_STATUS_MASK | STATUS_BIT.vulnerability)) !== 0;
      reactionsTriggered!.push(
        hasShatter ? 'Solidification + Shatter' : 'Solidification (Freeze)'
      );
    }
    if (S_SELF_ARTS_BURST[0] + S_SELF_ARTS_BURST[1] + S_SELF_ARTS_BURST[2] + S_SELF_ARTS_BURST[3] >= 0.8) {
      reactionsTriggered!.push('Arts Burst');
    }
    if ((teamStatusMask & STATUS_BIT.crush) !== 0 && vulnProcFrac > 0.2) {
      reactionsTriggered!.push(`Crush (${vulnEffStacksOnHit.toFixed(1)}-stack Phys Burst)`);
    }
    if ((teamStatusMask & STATUS_BIT.breach) !== 0 && vulnProcFrac > 0.2) {
      reactionsTriggered!.push(`Breach (${vulnEffStacksOnHit.toFixed(1)}-stack Phys Debuff)`);
    }
    if (S_RATES.vulnPer30s >= 1.5) {
      reactionsTriggered!.push(`Vulnerability (~${S_RATES.vulnPer30s.toFixed(1)} stacks/30s)`);
    }
  }

  // 8. Compute Exact Direct & Transformative Damage per Operator + Bounded Link Consumption!
  const totalDps = step8ComputeDamagesAndLink(
    pilotIdx,
    weaponsArr,
    isLv80,
    useInv,
    isAoe,
    enemyDef,
    enemyRes,
    teamStatusMask,
    staggerUptime,
    breaksPer30s,
    avgVulnStacksPerConsume,
    vulnProcFrac,
    vulnEffStacksOnHit,
    elecConsumeRatio,
    steelOathRatio,
    linkProcsPer30s,
    sElec,
    sCorr,
    sComb,
    sSolid
  );

  if (!buildFullResult) {
    return totalDps;
  }

  return buildTeamResultFromScratch(
    pilotIdx,
    i0,
    i1,
    i2,
    i3,
    totalDps,
    weaponsArr,
    wPotsArr,
    gearArr,
    totalSpGenerated,
    totalBsSpReturn,
    totalSpSpent,
    staggerUptime,
    reactionsTriggered!,
    teamBuffSummary!,
    activeBuffsByMember!
  );
}

const ULT_FIELD_SEC_BY_ID: Record<string, number> = {
  chr_0016_laevat: 14.0,
  chr_0030_zhuangfy: 13.0,
  chr_0017_yvonne: 7.0,
  chr_0034_typhoea: 4.5,
};
const BS_FIELD_SEC_BY_ID: Record<string, number> = {
  chr_0034_typhoea: 3.2,
};

function step8ComputeDamagesAndLink(
  pilotIdx: number,
  weaponsArr: WeaponRaw[],
  isLv80: boolean,
  useInv: boolean,
  isAoe: boolean,
  enemyDef: number,
  enemyRes: number,
  teamStatusMask: number,
  staggerUptime: number,
  breaksPer30s: number,
  avgVulnStacksPerConsume: number,
  vulnProcFrac: number,
  vulnEffStacksOnHit: number,
  elecConsumeRatio: number,
  steelOathRatio: number,
  linkProcsPer30s: number,
  sElec: number,
  sCorr: number,
  sComb: number,
  sSolid: number
): number {
  const defaultSkillLvScale = isLv80 ? 0.8 : 1.0;
  const defaultMLvPhys = isLv80 ? M_LV_PHYS_80 : M_LV_PHYS_90;
  const defaultMLvArts = isLv80 ? M_LV_ARTS_80 : M_LV_ARTS_90;
  const defFactor = 100 / (100 + Math.max(0, enemyDef));
  const staggerMult = 1 + staggerUptime * 0.3;

  const aoeBasicMult = isAoe ? 1.35 : 1.0;
  const aoeBattleMult = isAoe ? 2.25 : 1.0;
  const aoeComboMult = isAoe ? 1.85 : 1.0;
  const aoeUltMult = isAoe ? 2.5 : 1.0;
  const aoeReactMult = isAoe ? 2.2 : 1.0;

  let linkSlotCount = 0;
  const totalPhysVulnForShatter =
    S_SELF_PHYS_STAT[0] +
    S_SELF_PHYS_STAT[1] +
    S_SELF_PHYS_STAT[2] +
    S_SELF_PHYS_STAT[3] +
    0.0001;

  const pId = S_OPS[pilotIdx].id;
  const ultSecPerCast = ULT_FIELD_SEC_BY_ID[pId] ?? 1.8;
  const bsSecPerCast = BS_FIELD_SEC_BY_ID[pId] ?? 1.25;
  const pilotNormalBasicCycles =
    Math.max(
      4.5,
      24.5 - ultSecPerCast * S_ULT_CASTS[pilotIdx] - bsSecPerCast * S_BATTLE_CASTS[pilotIdx]
    ) / S_KITS[pilotIdx].basicCycleSec;

  for (let i = 0; i < 4; i++) {
    const op = S_OPS[i];
    const opEl = op.element;
    const baseStats = useInv ? S_BASE_STATS[i] : isLv80 ? op.statsLv80 : op.statsLv90;
    const skBasic = useInv ? S_SK_BASIC[i] : defaultSkillLvScale;
    const skBattle = useInv ? S_SK_BATTLE[i] : defaultSkillLvScale;
    const skCombo = useInv ? S_SK_COMBO[i] : defaultSkillLvScale;
    const skUlt = useInv ? S_SK_ULT[i] : defaultSkillLvScale;
    const mLvPhys = useInv ? S_MLV_PHYS[i] : defaultMLvPhys;
    const mLvArts = useInv ? S_MLV_ARTS[i] : defaultMLvArts;
    const burstIsLv80 = useInv ? S_BURST_LV80_FLAG[i] : isLv80;
    const kit = S_KITS[i];
    const bag = S_BAGS[i];
    const extra = S_EXTRA[i];
    const attrs = S_ATTRS[i];
    const weapon = weaponsArr[i];
    const isControlled = i === pilotIdx;

    const ma = op.mainAttr;
    const sa = op.subAttr;
    const mainVal =
      ma === 'str' ? attrs.str : ma === 'agi' ? attrs.agi : ma === 'int' ? attrs.int : attrs.wil;
    const subVal =
      sa === 'str' ? attrs.str : sa === 'agi' ? attrs.agi : sa === 'int' ? attrs.int : attrs.wil;
    const statBonus = 1 + mainVal * 0.005 + subVal * 0.002;

    const wpnAtk = useInv ? S_WPN_ATKS[i] : isLv80 ? weapon.baseAtkLv80 : weapon.baseAtkLv90;
    const totalAtkPct = bag.atkPct + extra.atkPct;
    const finalAtk = ((baseStats.atk + wpnAtk) * (1 + totalAtkPct) + bag.flatAtk) * statBonus;
    S_FINAL_ATKS[i] = finalAtk;

    const critRate = Math.min(1, Math.max(0, baseStats.critRate + bag.critRate));
    const critDmg = baseStats.critDmg + bag.critDmg;
    const critMult = 1 + critRate * critDmg;
    S_CRIT_RATES[i] = critRate;
    S_CRIT_DMGS[i] = critDmg;

    const artsIntensity = bag.artsIntensity + extra.artsIntensity;
    S_AIS[i] = artsIntensity;
    const reactBoost = S_POT_ADJ[i].reactBoost;

    let resIgnoreSelf = 0;
    const pbs = kit.talents.passiveBuffs;
    if (pbs) {
      for (let t = 0; t < pbs.length; t++) {
        if (pbs[t].stat === 'resIgnoreSelf') resIgnoreSelf += pbs[t].value;
      }
    }
    if (op.id === 'chr_0016_laevat' && resIgnoreSelf > 0) {
      const mStacks = S_BATTLE_CASTS[i] + S_COMBO_CASTS[i] + S_RATES.heatInflictPer30s * 1.1;
      const fourStackCycles = Math.max(0, (mStacks - 0.8) / 4);
      resIgnoreSelf *= Math.min(1, (fourStackCycles * 20) / CYCLE_SEC);
    }

    const basicEl: Element = op.basicChain.isArtsBasic ? opEl : 'Physical';
    const effBasicCycles = isControlled
      ? pilotNormalBasicCycles
      : (CYCLE_SEC / kit.basicCycleSec) * AI_BASIC_DPS_RATIO;
    S_EFF_BASIC_CYC[i] = effBasicCycles;
    const teamPilotFsBonus = isControlled
      ? S_POT_ADJ[0].pilotFinalStrikeBonus +
        S_POT_ADJ[1].pilotFinalStrikeBonus +
        S_POT_ADJ[2].pilotFinalStrikeBonus +
        S_POT_ADJ[3].pilotFinalStrikeBonus
      : 0;
    const finisherBonus = isControlled ? breaksPer30s * 3.0 * skBasic : 0;
    const chainMult = useInv
      ? S_CHAIN_MULTS[i]
      : isLv80
        ? op.basicChain.totalMultLv9 ?? op.basicChain.totalMult * 0.8
        : op.basicChain.totalMult;
    const hoverAbatkMult30 =
      op.id === 'chr_0034_typhoea'
        ? S_BATTLE_CASTS[i] *
          (isControlled ? 3.6 + 1.8 * Math.min(1, S_RATES.natureInflictPer30s / 2.0) : 2.8) *
          skBattle
        : 0;
    const procDmg30 =
      bag.physProcMultPer30s > 0
        ? calcDirectDmgTop(
            finalAtk,
            bag.physProcMultPer30s,
            'Physical',
            0,
            critMult,
            bag,
            extra,
            staggerUptime,
            staggerMult,
            defFactor,
            enemyRes,
            opEl,
            resIgnoreSelf
          )
        : 0;
    S_BASIC_30[i] =
      calcDirectDmgTop(
        finalAtk,
        effBasicCycles * chainMult * (1 + teamPilotFsBonus * 0.35) + finisherBonus + hoverAbatkMult30,
        basicEl,
        bag.basicDmgPct,
        critMult,
        bag,
        extra,
        staggerUptime,
        staggerMult,
        defFactor,
        enemyRes,
        opEl,
        resIgnoreSelf
      ) *
        aoeBasicMult +
      procDmg30;

    const bonusScale = getBattleBonusScale(
      op.id,
      kit,
      teamStatusMask,
      avgVulnStacksPerConsume,
      elecConsumeRatio,
      S_RATES,
      S_BATTLE_CASTS[i],
      S_COMBO_CASTS[i],
      S_ULT_CASTS[i]
    );
    const bsSingleMult = (kit.battle.mult + (kit.battle.bonusMult || 0) * bonusScale) * skBattle;
    const bsTypeBonus =
      bag.battleDmgPct + (kit.battle.element === 'Physical' ? bag.physBsUltDmgPct : 0);
    const dotScale = op.id === 'chr_0028_wulfa' ? bonusScale : 1;
    const dotMult30 = kit.battle.dotMultPerSec
      ? kit.battle.dotMultPerSec * skBattle * CYCLE_SEC * Math.min(1, S_BATTLE_CASTS[i]) * dotScale
      : 0;
    const bsSingleDirect =
      calcDirectDmgTop(
        finalAtk,
        bsSingleMult,
        kit.battle.element,
        bsTypeBonus,
        critMult,
        bag,
        extra,
        staggerUptime,
        staggerMult,
        defFactor,
        enemyRes,
        opEl,
        resIgnoreSelf
      ) * aoeBattleMult;
    S_BATTLE_30[i] =
      bsSingleDirect * S_BATTLE_CASTS[i] +
      (dotMult30 > 0
        ? calcDirectDmgTop(
            finalAtk,
            dotMult30,
            kit.battle.element,
            bsTypeBonus,
            critMult,
            bag,
            extra,
            staggerUptime,
            staggerMult,
            defFactor,
            enemyRes,
            opEl,
            resIgnoreSelf
          ) * aoeBattleMult
        : 0);

    if (linkProcsPer30s > 0 && S_BATTLE_CASTS[i] > 0 && bsSingleDirect > 0) {
      const sIdx = linkSlotCount++;
      S_LINK_MEM[sIdx] = i;
      S_LINK_IS_BS[sIdx] = 1;
      S_LINK_CASTS[sIdx] = S_BATTLE_CASTS[i];
      S_LINK_GAIN[sIdx] = bsSingleDirect * 0.3;
    }

    let comboMultEff = kit.combo.mult * skCombo;
    if (op.id === 'chr_0029_pograni') {
      comboMultEff *= Math.min(1, Math.max(0.25, avgVulnStacksPerConsume / 3.5));
    } else if (op.id === 'chr_0028_wulfa' && S_RATES.artsInflictPer30s >= 2.0) {
      comboMultEff += 1.8 * skCombo * Math.min(1, (S_RATES.artsInflictPer30s - 1.2) / 2.2);
    }
    S_COMBO_30[i] =
      calcDirectDmgTop(
        finalAtk,
        S_COMBO_CASTS[i] * comboMultEff,
        kit.combo.element,
        bag.comboDmgPct,
        critMult,
        bag,
        extra,
        staggerUptime,
        staggerMult,
        defFactor,
        enemyRes,
        opEl,
        resIgnoreSelf
      ) * aoeComboMult;

    let ultBaseMult = kit.ultimate.mult;
    if (op.id === 'chr_0029_pograni') {
      ultBaseMult = 3.0 + 8.5 * steelOathRatio;
    } else if (op.id === 'chr_0015_lifeng') {
      const linkAvailRatio = Math.min(1, linkProcsPer30s / Math.max(0.5, S_ULT_CASTS[i]));
      ultBaseMult = 10.0 + 6.0 * linkAvailRatio;
    } else if (op.id === 'chr_0003_endminf') {
      const crysRatio = Math.min(1, S_COMBO_CASTS[i] / Math.max(0.5, S_ULT_CASTS[i]));
      ultBaseMult = 8.0 + 6.0 * crysRatio;
    } else if (op.id === 'chr_0037_minghe') {
      if ((teamStatusMask & STATUS_BIT.crush) !== 0 && vulnProcFrac > 0.1) {
        ultBaseMult += 3.3 * Math.min(4, sElec) * (1 + artsIntensity * 0.006) * vulnProcFrac * 0.45;
      }
    }
    const pilotEnhMult = isControlled ? kit.ultimate.pilotBonusMult || 0 : 0;
    const ultCritRate = Math.min(1, critRate + S_POT_ADJ[i].ultExtraCritRate);
    const ultCritDmg = critDmg + S_POT_ADJ[i].ultExtraCritDmg;
    const ultCMult = 1 + ultCritRate * ultCritDmg;
    const ultTypeBonus =
      bag.ultDmgPct + (kit.ultimate.element === 'Physical' ? bag.physBsUltDmgPct : 0);

    const ultNukeSingle =
      calcDirectDmgTop(
        finalAtk,
        ultBaseMult * skUlt,
        kit.ultimate.element,
        ultTypeBonus,
        ultCMult,
        bag,
        extra,
        staggerUptime,
        staggerMult,
        defFactor,
        enemyRes,
        opEl,
        resIgnoreSelf
      ) * aoeUltMult;
    const ultPilotEnhSingle =
      pilotEnhMult > 0
        ? calcDirectDmgTop(
            finalAtk,
            pilotEnhMult * skUlt,
            kit.ultimate.element,
            bag.basicDmgPct,
            ultCMult,
            bag,
            extra,
            staggerUptime,
            staggerMult,
            defFactor,
            enemyRes,
            opEl,
            resIgnoreSelf
          ) * (isAoe ? (op.id === 'chr_0017_yvonne' ? 1.65 : 2.25) : 1.0)
        : 0;

    S_ULT_30[i] = (ultNukeSingle + ultPilotEnhSingle) * S_ULT_CASTS[i];

    if (linkProcsPer30s > 0 && S_ULT_CASTS[i] > 0 && ultNukeSingle > 0) {
      const sIdx = linkSlotCount++;
      S_LINK_MEM[sIdx] = i;
      S_LINK_IS_BS[sIdx] = 0;
      S_LINK_CASTS[sIdx] = S_ULT_CASTS[i];
      S_LINK_GAIN[sIdx] = ultNukeSingle * 0.2;
    }

    let react30 = 0;

    if (S_SELF_VULN_APP[i] > 0 && S_RATES.vulnPer30s >= 1.4) {
      const p = S_POT_ADJ[i];
      const liftKdCasts =
        ((p.battleInflictMask & (STATUS_BIT.lift | STATUS_BIT.knockdown)) !== 0
          ? S_BATTLE_CASTS[i]
          : 0) +
        ((p.comboInflictMask & (STATUS_BIT.lift | STATUS_BIT.knockdown)) !== 0
          ? S_COMBO_CASTS[i]
          : 0) +
        ((p.ultInflictMask & (STATUS_BIT.lift | STATUS_BIT.knockdown)) !== 0
          ? S_ULT_CASTS[i] *
            ((p.ultInflictMask & STATUS_BIT.lift) !== 0 &&
            (p.ultInflictMask & STATUS_BIT.knockdown) !== 0
              ? 2
              : 1)
          : 0);
      if (liftKdCasts > 0) {
        const hitOnVulnFrac = Math.min(0.9, (S_RATES.vulnPer30s - 0.8) / S_RATES.vulnPer30s);
        react30 += calcTransformativeDmgTop(
          finalAtk,
          liftKdCasts * hitOnVulnFrac * 1.2 * mLvPhys,
          'Physical',
          artsIntensity,
          reactBoost,
          1,
          extra,
          staggerMult,
          defFactor,
          enemyRes,
          opEl,
          resIgnoreSelf
        );
      }
    }

    if ((S_SELF_INF[i] & STATUS_BIT.crush) !== 0 && vulnProcFrac > 0.1) {
      const p = S_POT_ADJ[i];
      const crushCasts =
        ((p.battleInflictMask & STATUS_BIT.crush) !== 0 ? S_BATTLE_CASTS[i] : 0) +
        ((p.comboInflictMask & STATUS_BIT.crush) !== 0 ? S_COMBO_CASTS[i] : 0) +
        ((p.ultInflictMask & STATUS_BIT.crush) !== 0 ? S_ULT_CASTS[i] : 0);
      react30 += calcTransformativeDmgTop(
        finalAtk,
        crushCasts * vulnProcFrac * (1.5 + 1.5 * vulnEffStacksOnHit) * mLvPhys,
        'Physical',
        artsIntensity,
        reactBoost,
        1,
        extra,
        staggerMult,
        defFactor,
        enemyRes,
        opEl,
        resIgnoreSelf
      );
    }

    if ((S_SELF_INF[i] & STATUS_BIT.breach) !== 0 && vulnProcFrac > 0.1) {
      const p = S_POT_ADJ[i];
      const brCasts =
        ((p.battleInflictMask & STATUS_BIT.breach) !== 0 ? S_BATTLE_CASTS[i] : 0) +
        ((p.comboInflictMask & STATUS_BIT.breach) !== 0 ? S_COMBO_CASTS[i] : 0) +
        ((p.ultInflictMask & STATUS_BIT.breach) !== 0 ? S_ULT_CASTS[i] : 0);
      react30 += calcTransformativeDmgTop(
        finalAtk,
        brCasts * vulnProcFrac * (0.5 + 0.5 * vulnEffStacksOnHit) * mLvPhys,
        'Physical',
        artsIntensity,
        reactBoost,
        1,
        extra,
        staggerMult,
        defFactor,
        enemyRes,
        opEl,
        resIgnoreSelf
      );
    }

    if (S_RATES.solidificationPer30s >= 0.5 && S_SELF_PHYS_STAT[i] > 0) {
      const shattersByMember =
        Math.min(S_RATES.solidificationPer30s, totalPhysVulnForShatter) *
        (S_SELF_PHYS_STAT[i] / totalPhysVulnForShatter);
      react30 += calcTransformativeDmgTop(
        finalAtk,
        shattersByMember * (1.2 + 1.2 * sSolid) * mLvArts,
        'Physical',
        artsIntensity,
        reactBoost,
        1,
        extra,
        staggerMult,
        defFactor,
        enemyRes,
        opEl,
        resIgnoreSelf
      );
    }

    if (S_SELF_ARTS_BURST[i] > 0 && opEl !== 'Physical') {
      const burstExtra =
        op.id === 'chr_0034_typhoea' && S_RATES.natureInflictPer30s >= 1.2
          ? burstIsLv80
            ? 1.2
            : 1.3
          : 1.0;
      react30 += calcTransformativeDmgTop(
        finalAtk,
        S_SELF_ARTS_BURST[i] * 1.6 * mLvArts,
        opEl,
        artsIntensity,
        reactBoost,
        burstExtra,
        extra,
        staggerMult,
        defFactor,
        enemyRes,
        opEl,
        resIgnoreSelf
      );
    }

    if (S_SELF_REACT_APP[i] > 0) {
      const reactEl: Element = opEl === 'Physical' ? 'Electric' : opEl;
      const sR =
        reactEl === 'Electric'
          ? sElec
          : reactEl === 'Nature'
            ? sCorr
            : reactEl === 'Heat'
              ? sComb
              : sSolid;
      react30 += calcTransformativeDmgTop(
        finalAtk,
        S_SELF_REACT_APP[i] * (0.8 + 0.8 * sR) * mLvArts,
        reactEl,
        artsIntensity,
        reactBoost,
        1,
        extra,
        staggerMult,
        defFactor,
        enemyRes,
        opEl,
        resIgnoreSelf
      );
    }

    if (S_SELF_COMB_APP[i] > 0) {
      react30 += calcTransformativeDmgTop(
        finalAtk,
        S_SELF_COMB_APP[i] * (0.6 + 0.6 * sComb) * mLvArts,
        'Heat',
        artsIntensity,
        reactBoost,
        S_POT_ADJ[i].combustionDotScale,
        extra,
        staggerMult,
        defFactor,
        enemyRes,
        opEl,
        resIgnoreSelf
      );
    }

    S_REACT_30[i] = react30 * aoeReactMult;
  }

  if (linkProcsPer30s > 0 && linkSlotCount > 0) {
    for (let k = 0; k < linkSlotCount; k++) S_LINK_ORDER[k] = k;
    for (let k = 1; k < linkSlotCount; k++) {
      const cur = S_LINK_ORDER[k];
      const curG = S_LINK_GAIN[cur];
      let j = k - 1;
      while (j >= 0 && S_LINK_GAIN[S_LINK_ORDER[j]] < curG) {
        S_LINK_ORDER[j + 1] = S_LINK_ORDER[j];
        j--;
      }
      S_LINK_ORDER[j + 1] = cur;
    }
    let remLink = linkProcsPer30s;
    for (let k = 0; k < linkSlotCount && remLink > 0.01; k++) {
      const sIdx = S_LINK_ORDER[k];
      const used = Math.min(S_LINK_CASTS[sIdx], remLink);
      remLink -= used;
      const gain = used * S_LINK_GAIN[sIdx];
      const mIdx = S_LINK_MEM[sIdx];
      if (S_LINK_IS_BS[sIdx]) S_BATTLE_30[mIdx] += gain;
      else S_ULT_30[mIdx] += gain;
    }
  }

  return (
    (S_BASIC_30[0] +
      S_BATTLE_30[0] +
      S_COMBO_30[0] +
      S_ULT_30[0] +
      S_REACT_30[0] +
      S_BASIC_30[1] +
      S_BATTLE_30[1] +
      S_COMBO_30[1] +
      S_ULT_30[1] +
      S_REACT_30[1] +
      S_BASIC_30[2] +
      S_BATTLE_30[2] +
      S_COMBO_30[2] +
      S_ULT_30[2] +
      S_REACT_30[2] +
      S_BASIC_30[3] +
      S_BATTLE_30[3] +
      S_COMBO_30[3] +
      S_ULT_30[3] +
      S_REACT_30[3]) /
    CYCLE_SEC
  );
}

function buildTeamResultFromScratch(
  pilotIdx: number,
  i0: number,
  i1: number,
  i2: number,
  i3: number,
  totalDps: number,
  weaponsArr: WeaponRaw[],
  wPotsArr: number[],
  gearArr: GearLoadout[],
  totalSpGenerated: number,
  totalBsSpReturn: number,
  totalSpSpent: number,
  staggerUptime: number,
  reactionsTriggered: string[],
  teamBuffSummary: string[],
  activeBuffsByMember: string[][]
): TeamResult {
  const memberIds = [S_OPS[0].id, S_OPS[1].id, S_OPS[2].id, S_OPS[3].id];
  const controlledId = S_OPS[pilotIdx].id;

  const members: MemberResult[] = [0, 1, 2, 3].map((i) => {
    const op = S_OPS[i];
    const bag = S_BAGS[i];
    const extra = S_EXTRA[i];
    const attrs = S_ATTRS[i];
    const weapon = weaponsArr[i];
    const gear = gearArr[i];
    const isControlled = i === pilotIdx;

    const basicDps = S_BASIC_30[i] / CYCLE_SEC;
    const battleDps = S_BATTLE_30[i] / CYCLE_SEC;
    const comboDps = S_COMBO_30[i] / CYCLE_SEC;
    const ultDps = S_ULT_30[i] / CYCLE_SEC;
    const reactDps = S_REACT_30[i] / CYCLE_SEC;

    const mainElDmg =
      bag.allDmgPct +
      extra.allDmgPct +
      getElementDmgFromBag(bag, op.element) +
      (op.element === 'Physical'
        ? extra.physDmgPct
        : extra.artsDmgPct +
          (op.element === 'Electric'
            ? extra.electricDmgPct
            : op.element === 'Heat'
              ? extra.heatDmgPct
              : op.element === 'Cryo'
                ? extra.cryoDmgPct
                : extra.natureDmgPct));
    const mainAmp =
      extra.ampAll +
      (op.element === 'Physical'
        ? extra.ampPhysical
        : extra.ampArts +
          (op.element === 'Electric'
            ? extra.ampElectric
            : op.element === 'Heat'
              ? extra.ampHeat
              : op.element === 'Cryo'
                ? extra.ampCryo
                : extra.ampNature));
    const mainSusc =
      extra.suscAll +
      (op.element === 'Physical'
        ? extra.suscPhysical
        : extra.suscArts +
          (op.element === 'Electric'
            ? extra.suscElectric
            : op.element === 'Heat'
              ? extra.suscHeat
              : op.element === 'Cryo'
                ? extra.suscCryo
                : extra.suscNature));

    const cbOk = S_COMBO_MAX[i] > 0;
    const reason = describeComboTriggerReason(S_KITS[i].combo.trigger, cbOk, S_RATES);

    return {
      operator: op,
      kit: S_KITS[i],
      potential: S_OP_POTS[i],
      weaponPotential: wPotsArr[i],
      isControlled,
      weapon,
      gear,
      essenceTargets: getWeaponEssenceTargets(weapon),
      stats: {
        finalAtk: Math.round(S_FINAL_ATKS[i]),
        str: Math.round(attrs.str),
        agi: Math.round(attrs.agi),
        int: Math.round(attrs.int),
        wil: Math.round(attrs.wil),
        critRate: S_CRIT_RATES[i],
        critDmg: S_CRIT_DMGS[i],
        artsIntensity: Math.round(S_AIS[i]),
        ultGainEff: bag.ultGainEff,
        comboCdr: bag.comboCdr,
        dmgBonusTotal: mainElDmg,
        ampTotal: mainAmp,
        suscTotal: mainSusc,
      },
      dps: {
        total: basicDps + battleDps + comboDps + ultDps + reactDps,
        basic: basicDps,
        battle: battleDps,
        combo: comboDps,
        ultimate: ultDps,
        reactions: reactDps,
      },
      castsPer30s: {
        basicCycles: Math.round(S_EFF_BASIC_CYC[i] * 10) / 10,
        battle: Math.round(S_BATTLE_CASTS[i] * 10) / 10,
        combo: Math.round(S_COMBO_CASTS[i] * 10) / 10,
        ultimate: Math.round(S_ULT_CASTS[i] * 10) / 10,
      },
      comboTriggered: cbOk,
      comboTriggerReason: reason,
      activeBuffsProvided: [...new Set(activeBuffsByMember[i])],
      isProvisional: Boolean(S_KITS[i].isProvisional),
    };
  });

  const comboChainNotes = members.map(
    (m) =>
      `${m.operator.name}: ${m.comboTriggered ? '✓' : '✗'} ${m.comboTriggerReason}${
        m.comboTriggered ? ` (${m.castsPer30s.combo}/30s)` : ''
      }`
  );

  const partialTeam: TeamResult = {
    id: `${controlledId}__${[...memberIds].sort().join('_')}`,
    controlledId,
    memberIds,
    totalDps,
    members,
    synergy: {
      hasSustain:
        SUSTAIN_OP_FLAGS[i0] ||
        SUSTAIN_OP_FLAGS[i1] ||
        SUSTAIN_OP_FLAGS[i2] ||
        SUSTAIN_OP_FLAGS[i3],
      spGeneratedPerSec: Math.round(((totalSpGenerated + totalBsSpReturn) / CYCLE_SEC) * 10) / 10,
      spSpentPerSec: Math.round((totalSpSpent / CYCLE_SEC) * 10) / 10,
      staggerUptime,
      reactionsTriggered,
      teamBuffSummary,
      comboChainNotes,
    },
    rotationGuide: [],
  };
  partialTeam.rotationGuide = generateRotationGuide(partialTeam);
  return partialTeam;
}

export function evaluateTeamScoreOnly(
  controlledId: string,
  memberIds: string[],
  loadouts: LoadoutMap,
  settings: OptimizerSettings,
  precomputedKits?: PotentialAdjustedKit[]
): number {
  const g0 = loadouts.gear[memberIds[0]];
  const g1 = loadouts.gear[memberIds[1]];
  const g2 = loadouts.gear[memberIds[2]];
  const g3 = loadouts.gear[memberIds[3]];
  const w0 = loadouts.weapons[memberIds[0]];
  const w1 = loadouts.weapons[memberIds[1]];
  const w2 = loadouts.weapons[memberIds[2]];
  const w3 = loadouts.weapons[memberIds[3]];
  const pilotIdx = memberIds.indexOf(controlledId);
  const pIdx = pilotIdx >= 0 ? pilotIdx : 0;
  const wArr = [w0, w1, w2, w3];
  return evaluateTeamByIndices(
    pIdx,
    OP_INDEX_BY_ID.get(memberIds[0])!,
    OP_INDEX_BY_ID.get(memberIds[1])!,
    OP_INDEX_BY_ID.get(memberIds[2])!,
    OP_INDEX_BY_ID.get(memberIds[3])!,
    wArr,
    resolveSquadWeaponPotentials(pIdx, wArr, settings),
    [g0, g1, g2, g3],
    [
      getBakedGearStatsForOp(memberIds[0], g0, settings),
      getBakedGearStatsForOp(memberIds[1], g1, settings),
      getBakedGearStatsForOp(memberIds[2], g2, settings),
      getBakedGearStatsForOp(memberIds[3], g3, settings),
    ],
    settings,
    precomputedKits ?? null,
    false
  );
}

export function evaluateTeam(
  controlledId: string,
  memberIds: string[],
  loadouts: LoadoutMap,
  settings: OptimizerSettings,
  precomputedKits?: PotentialAdjustedKit[]
): TeamResult {
  const g0 = loadouts.gear[memberIds[0]];
  const g1 = loadouts.gear[memberIds[1]];
  const g2 = loadouts.gear[memberIds[2]];
  const g3 = loadouts.gear[memberIds[3]];
  const w0 = loadouts.weapons[memberIds[0]];
  const w1 = loadouts.weapons[memberIds[1]];
  const w2 = loadouts.weapons[memberIds[2]];
  const w3 = loadouts.weapons[memberIds[3]];
  const pilotIdx = memberIds.indexOf(controlledId);
  const pIdx = pilotIdx >= 0 ? pilotIdx : 0;
  const wArr = [w0, w1, w2, w3];
  return evaluateTeamByIndices(
    pIdx,
    OP_INDEX_BY_ID.get(memberIds[0])!,
    OP_INDEX_BY_ID.get(memberIds[1])!,
    OP_INDEX_BY_ID.get(memberIds[2])!,
    OP_INDEX_BY_ID.get(memberIds[3])!,
    wArr,
    resolveSquadWeaponPotentials(pIdx, wArr, settings),
    [g0, g1, g2, g3],
    [
      getBakedGearStatsForOp(memberIds[0], g0, settings),
      getBakedGearStatsForOp(memberIds[1], g1, settings),
      getBakedGearStatsForOp(memberIds[2], g2, settings),
      getBakedGearStatsForOp(memberIds[3], g3, settings),
    ],
    settings,
    precomputedKits ?? null,
    true
  );
}

function scorePieceForOperator(
  piece: GearPieceRaw,
  op: OperatorRaw,
  artifice: GearArtifice,
  isControlled: boolean
): number {
  const s = getGearStats(piece, artifice);
  const attrKeyMap: Record<AttributeKey, string> = {
    str: 'Str',
    agi: 'Agi',
    int: 'Wisd',
    wil: 'Will',
  };
  let score = 0;
  score += (s[attrKeyMap[op.mainAttr]] || 0) * 0.55;
  score += (s[attrKeyMap[op.subAttr]] || 0) * 0.25;
  if (op.id === 'chr_0007_ikut' || op.id === 'chr_0011_seraph') score += (s.Wisd || 0) * 0.7;
  if (op.id === 'chr_0035_liino' || op.id === 'chr_0039_mimino') score += (s.Will || 0) * 0.7;
  if (op.id === 'chr_0015_lifeng') score += ((s.Wisd || 0) + (s.Will || 0)) * 0.45;

  const kit = getOperatorKit(op.id);
  const valuesArtsInt =
    kit &&
    (kit.battle.inflicts.some(
      (t) =>
        t === 'crush' ||
        t === 'breach' ||
        t === 'arts_burst' ||
        t === 'combustion' ||
        t === 'electrification' ||
        t === 'corrosion'
    ) ||
      kit.combo.inflicts.some(
        (t) => t === 'electrification' || t === 'corrosion' || t === 'arts_burst'
      ));

  score += (s.Main || 0) * 140;
  score += (s.Sub || 0) * 60;
  score += (s.CriticalRate || 0) * (op.id === 'chr_0017_yvonne' || op.id === 'chr_0028_wulfa' ? 210 : 155);
  score += (s.PhysicalAndSpellInflictionEnhance || 0) * (valuesArtsInt ? 1.0 : 0.45);
  score += (s.UltimateSpGainScalar || 0) * 110;
  score += (s.AllSkillDamageIncrease || 0) * 135;
  score += (s.NormalSkillDamageIncrease || 0) * 78;
  score += (s.ComboSkillDamageIncrease || 0) * 55;
  score += (s.UltimateSkillDamageIncrease || 0) * 62;
  score += (s.NormalAttackDamageIncrease || 0) * (isControlled ? 95 : 10);
  score += (s.DamageToBrokenUnitIncrease || 0) * 45;
  if (op.element === 'Physical') score += (s.PhysicalDamageIncrease || 0) * 148;
  if (op.element === 'Electric' || op.element === 'Cryo')
    score += (s.CrystAndPulseDamageIncrease || 0) * 148;
  if (op.element === 'Heat' || op.element === 'Nature')
    score += (s.FireAndNaturalDamageIncrease || 0) * 148;
  return score;
}

function isSuitRelevantForOperator(suitId: string, op: OperatorRaw, kit: OperatorKit): boolean {
  const allInflicts: StatusTag[] = [
    ...kit.battle.inflicts,
    ...kit.combo.inflicts,
    ...kit.ultimate.inflicts,
  ];
  const allConsumes: StatusTag[] = [
    ...(kit.battle.consumes || []),
    ...(kit.combo.consumes || []),
    ...(kit.ultimate.consumes || []),
  ];
  const dealsPhys =
    op.element === 'Physical' ||
    !op.basicChain.isArtsBasic ||
    kit.battle.element === 'Physical' ||
    kit.combo.element === 'Physical' ||
    kit.ultimate.element === 'Physical';

  switch (suitId) {
    case 'suit_heal01':
      return isSustainOperator(op.id);
    case 'suit_usp02':
      return allInflicts.some(
        (t) => t === 'amp' || t === 'protection' || t === 'susceptibility' || t === 'weakness'
      );
    case 'suit_poise01':
    case 'suit_crush_fracture':
    case 'suit_phy01':
      return (
        dealsPhys &&
        (op.element === 'Physical' ||
          allInflicts.some(
            (t) =>
              t === 'lift' ||
              t === 'knockdown' ||
              t === 'crush' ||
              t === 'breach' ||
              t === 'vulnerability'
          ))
      );
    case 'suit_pulse_cryst01':
      return (
        op.element === 'Electric' ||
        op.element === 'Cryo' ||
        allInflicts.some((t) => t === 'electrification' || t === 'solidification')
      );
    case 'suit_fire_natr01':
      return (
        op.element === 'Heat' ||
        op.element === 'Nature' ||
        allInflicts.some((t) => t === 'combustion' || t === 'corrosion')
      );
    case 'suit_expend_spell01':
      return (
        op.element === 'Electric' ||
        op.element === 'Nature' ||
        allConsumes.some((t) => t === 'electrification' || t === 'corrosion')
      );
    case 'suit_burst01':
    case 'suit_spellburst':
      return op.element !== 'Physical';
    default:
      return true;
  }
}

export function getBakedGearCandidates(
  op: OperatorRaw,
  artifice: GearArtifice,
  isControlled: boolean,
  includeAllSuits = false
): BakedGearCandidate[] {
  const cacheKey = `${op.id}|${artifice}|${isControlled ? 1 : 0}|${includeAllSuits ? 1 : 0}`;
  const cached = GEAR_CANDIDATE_CACHE.get(cacheKey);
  if (cached) return cached;

  const kit = getOperatorKit(op.id);
  const pieceScore = new Map<string, number>();
  for (const p of GAME_DATA.gearPieces) {
    pieceScore.set(p.id, scorePieceForOperator(p, op, artifice, isControlled));
  }
  const sc = (p: GearPieceRaw) => pieceScore.get(p.id) || 0;

  const sortedBodies = [...BODIES].sort((a, b) => sc(b) - sc(a));
  const sortedGloves = [...GLOVES].sort((a, b) => sc(b) - sc(a));
  const sortedKits = [...KITS].sort((a, b) => sc(b) - sc(a));

  const bestGlobalBody = sortedBodies[0];
  const bestGlobalGloves = sortedGloves[0];
  const bestGlobalKits = sortedKits.slice(0, 3);

  const candidates: BakedGearCandidate[] = [];
  const seen = new Set<string>();
  const push = (
    body: GearPieceRaw,
    gloves: GearPieceRaw,
    kit1: GearPieceRaw,
    kit2: GearPieceRaw,
    activeSuit: GearSuitRaw | null
  ) => {
    const [kA, kB] = kit1.id <= kit2.id ? [kit1, kit2] : [kit2, kit1];
    const key = `${body.id}|${gloves.id}|${kA.id}|${kB.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const loadout: GearLoadout = { body, gloves, kit1: kA, kit2: kB, activeSuit };
    candidates.push({ loadout, gearStats: getBakedGearStats(loadout, artifice) });
  };

  push(bestGlobalBody, bestGlobalGloves, bestGlobalKits[0], bestGlobalKits[0], null);
  if (bestGlobalKits[1]) {
    push(bestGlobalBody, bestGlobalGloves, bestGlobalKits[0], bestGlobalKits[1], null);
  }

  for (const suit of GAME_DATA.gearSuits) {
    if (!includeAllSuits && !isSuitRelevantForOperator(suit.id, op, kit)) continue;

    const sp = PIECES_BY_SUIT.get(suit.id);
    if (!sp) continue;
    const sBodies = [...sp.body].sort((a, b) => sc(b) - sc(a));
    const sGloves = [...sp.gloves].sort((a, b) => sc(b) - sc(a));
    const sKits = [...sp.kit].sort((a, b) => sc(b) - sc(a));
    const bestOffSuitKit = sortedKits.find((k) => k.suitId !== suit.id) || bestGlobalKits[0];
    const bestOffSuitBody = sortedBodies.find((b) => b.suitId !== suit.id) || bestGlobalBody;
    const bestOffSuitGloves = sortedGloves.find((g) => g.suitId !== suit.id) || bestGlobalGloves;

    // Topology A: Suit Body + Suit Gloves + Suit Kit + Flex Kit (pick highest-scoring flex kit among bestGlobalKits[0..1] & bestOffSuitKit)
    if (sBodies[0] && sGloves[0] && sKits[0]) {
      const flexChoices = [bestGlobalKits[0], bestOffSuitKit];
      if (bestGlobalKits[1]) flexChoices.push(bestGlobalKits[1]);
      flexChoices.sort((a, b) => sc(b) - sc(a));
      push(sBodies[0], sGloves[0], sKits[0], flexChoices[0], suit);
    }

    // Topology B & C: 2× Suit Kit (testing BOTH 2× sKits[0] AND sKits[0]+sKits[1]!) + best off-set Gloves or off-set Body
    if (sKits[0]) {
      const kSecond = sKits[1] && sc(sKits[1]) > sc(sKits[0]) ? sKits[1] : sKits[0];
      const optBG =
        sBodies[0] && sGloves[0]
          ? sc(sBodies[0]) + sc(bestOffSuitGloves) >= sc(bestOffSuitBody) + sc(sGloves[0])
            ? { b: sBodies[0], g: bestOffSuitGloves }
            : { b: bestOffSuitBody, g: sGloves[0] }
          : sBodies[0]
            ? { b: sBodies[0], g: bestOffSuitGloves }
            : sGloves[0]
              ? { b: bestOffSuitBody, g: sGloves[0] }
              : null;
      if (optBG) {
        push(optBG.b, optBG.g, sKits[0], kSecond, suit);
      }
      if (
        sBodies[1] &&
        (sBodies[1].statsMax.PhysicalDamageIncrease ||
          sBodies[1].statsMax.AllSkillDamageIncrease ||
          sBodies[1].statsMax.CriticalRate)
      ) {
        push(sBodies[1], bestOffSuitGloves, sKits[0], kSecond, suit);
      }
    }
  }

  GEAR_CANDIDATE_CACHE.set(cacheKey, candidates);
  return candidates;
}

export function buildCandidateGearLoadouts(
  op: OperatorRaw,
  artifice: GearArtifice,
  isControlled: boolean
): GearLoadout[] {
  return getBakedGearCandidates(op, artifice, isControlled).map((c) => c.loadout);
}

export function getEligibleWeapons(op: OperatorRaw, settings: OptimizerSettings): WeaponRaw[] {
  const byType = WEAPONS_BY_TYPE.get(op.weaponType) || [];
  if (settings.weaponMode === 'no_6star') {
    const filtered = byType.filter((w) => w.rarity <= 5);
    return filtered.length ? filtered : byType;
  }
  if (settings.weaponMode === 'owned' && settings.ownedWeapons.length > 0) {
    const ownedSet = new Set(settings.ownedWeapons);
    const filtered = byType.filter((w) => ownedSet.has(w.id));
    if (filtered.length > 0) return filtered;
    // Never sneak unowned 6★ gacha weapons onto an operator when weaponMode === 'owned'
    const f2pFallback = byType.filter((w) => w.rarity <= 5);
    if (f2pFallback.length > 0) return f2pFallback;
  }
  return byType;
}

export function getDefaultLoadout(
  op: OperatorRaw,
  settings: OptimizerSettings,
  isControlled: boolean
): { weapon: WeaponRaw; gear: GearLoadout; gearStats: GearStatVector } {
  const weapons = getEligibleWeapons(op, settings);
  const attrKeyMap: Record<AttributeKey, string> = {
    str: 'str',
    agi: 'agi',
    int: 'wisd',
    wil: 'will',
  };
  const recs = op.recommendedWeaponIds || [];
  let bestW = weapons[0];
  let bestScore = -1e9;
  for (let i = 0; i < weapons.length; i++) {
    const w = weapons[i];
    const s1 = w.skills[0]?.bbP0Essence || {};
    const match = s1[attrKeyMap[op.mainAttr]] || s1.mainattr ? 1.5 : 0;
    const recIdx = recs.indexOf(w.id);
    const recBonus = recIdx === 0 ? 3.0 : recIdx > 0 ? 1.2 : 0;
    const sc = w.rarity * 10 + match + recBonus;
    if (sc > bestScore) {
      bestScore = sc;
      bestW = w;
    }
  }
  const candidates = getBakedGearCandidates(op, settings.gearArtifice, isControlled);
  const pick = candidates[0];
  const gearStats = settings.useAccountInvestment
    ? getBakedGearStatsForOp(op.id, pick.loadout, settings)
    : pick.gearStats;
  return { weapon: bestW, gear: pick.loadout, gearStats };
}

function resolveActiveSuitFromPieces(
  b: GearPieceRaw,
  g: GearPieceRaw,
  k1: GearPieceRaw,
  k2: GearPieceRaw
): GearSuitRaw | null {
  const ids = [b.suitId, g.suitId, k1.suitId, k2.suitId];
  for (let i = 0; i < 4; i++) {
    const sid = ids[i];
    if (!sid) continue;
    let cnt = 0;
    for (let j = 0; j < 4; j++) if (ids[j] === sid) cnt++;
    if (cnt >= 3) return SUITS_BY_ID.get(sid) || null;
  }
  return null;
}

function buildPartialCustomGearCandidates(
  baseCandidates: BakedGearCandidate[],
  override: CustomGearOverride,
  artifice: GearArtifice
): BakedGearCandidate[] {
  const bPin = override.bodyId ? PIECES_BY_ID.get(override.bodyId) : undefined;
  const gPin = override.glovesId ? PIECES_BY_ID.get(override.glovesId) : undefined;
  const k1Pin = override.kit1Id ? PIECES_BY_ID.get(override.kit1Id) : undefined;
  const k2Pin = override.kit2Id ? PIECES_BY_ID.get(override.kit2Id) : undefined;

  if (!bPin && !gPin && !k1Pin && !k2Pin) return baseCandidates;

  if (bPin && gPin && k1Pin && k2Pin) {
    const loadout: GearLoadout = {
      body: bPin,
      gloves: gPin,
      kit1: k1Pin,
      kit2: k2Pin,
      activeSuit: resolveActiveSuitFromPieces(bPin, gPin, k1Pin, k2Pin),
    };
    return [{ loadout, gearStats: getBakedGearStats(loadout, artifice) }];
  }

  const out: BakedGearCandidate[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < baseCandidates.length; i++) {
    const base = baseCandidates[i].loadout;
    const b = bPin || base.body;
    const g = gPin || base.gloves;
    const k1 = k1Pin || base.kit1;
    const k2 = k2Pin || (k1Pin && base.kit1.id !== k1Pin.id ? base.kit1 : base.kit2);
    const key = `${b.id}|${g.id}|${k1.id}|${k2.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const loadout: GearLoadout = {
      body: b,
      gloves: g,
      kit1: k1,
      kit2: k2,
      activeSuit: resolveActiveSuitFromPieces(b, g, k1, k2),
    };
    out.push({ loadout, gearStats: getBakedGearStats(loadout, artifice) });
  }
  return out;
}

function maxCopiesForWeapon(w: WeaponRaw, settings: OptimizerSettings): number {
  const unique6 = settings.uniqueSixStarWeapons ?? true;
  if (!unique6) return 4;
  if (settings.weaponCopies && settings.weaponCopies[w.id] !== undefined) {
    return Math.max(1, settings.weaponCopies[w.id]);
  }
  return w.rarity >= 6 ? 1 : 4;
}

function getFastGearCandidates(
  op: OperatorRaw,
  artifice: GearArtifice,
  isControlled: boolean
): BakedGearCandidate[] {
  const key = `${op.id}|${artifice}|${isControlled ? 1 : 0}`;
  const cached = FAST_GEAR_CANDIDATE_CACHE.get(key);
  if (cached) return cached;

  const full = getBakedGearCandidates(op, artifice, isControlled, false);
  const out: BakedGearCandidate[] = [];
  const seenSuit = new Set<string>();
  for (let i = 0; i < full.length; i++) {
    const sid = full[i].loadout.activeSuit?.id ?? '__flex__';
    if (seenSuit.has(sid)) continue;
    seenSuit.add(sid);
    out.push(full[i]);
  }
  FAST_GEAR_CANDIDATE_CACHE.set(key, out);
  return out;
}

function getOptimizerCandidateWeapons(
  op: OperatorRaw,
  settings: OptimizerSettings,
  fastScreen = false
): WeaponRaw[] {
  const eligible = getEligibleWeapons(op, settings);
  let sixCount = 0;
  let highRarityCount = 0;
  for (let i = 0; i < eligible.length; i++) {
    if (eligible[i].rarity >= 6) sixCount++;
    if (eligible[i].rarity >= 5) highRarityCount++;
  }
  if (fastScreen && sixCount >= 5) {
    return eligible.filter((w) => w.rarity >= 6);
  }
  if (highRarityCount >= 4) {
    return eligible.filter((w) => w.rarity >= 5);
  }
  return eligible;
}

function optimizeTeamLoadoutsInternal(
  controlledId: string,
  memberIds: string[],
  settings: OptimizerSettings,
  precomputedKits: PotentialAdjustedKit[],
  passes: number,
  fixedOverrides?: {
    weapons?: Record<string, string>;
    gear?: Record<string, CustomGearOverride>;
  },
  initialState?: {
    weaponsArr: WeaponRaw[];
    gearCandsPicked: BakedGearCandidate[];
  },
  fastScreen = false
): {
  score: number;
  weaponsArr: WeaponRaw[];
  wPotsArr: number[];
  gearCandsPicked: BakedGearCandidate[];
} {
  const art = settings.gearArtifice;
  const candidateGearByIdx: BakedGearCandidate[][] = [];
  const candidateWeaponsByIdx: WeaponRaw[][] = [];
  const candidateWPotsByIdx: number[][] = [];
  const isWeaponFixed = [false, false, false, false];
  const opIndices = [
    OP_INDEX_BY_ID.get(memberIds[0])!,
    OP_INDEX_BY_ID.get(memberIds[1])!,
    OP_INDEX_BY_ID.get(memberIds[2])!,
    OP_INDEX_BY_ID.get(memberIds[3])!,
  ];
  let pilotIdx = 0;
  for (let i = 0; i < 4; i++) {
    if (memberIds[i] === controlledId) {
      pilotIdx = i;
      break;
    }
  }

  for (let i = 0; i < 4; i++) {
    const id = memberIds[i];
    const op = GAME_DATA.operators[opIndices[i]];
    const isCtrl = i === pilotIdx;
    let gCands =
      fastScreen && !fixedOverrides?.gear?.[id]
        ? getFastGearCandidates(op, art, isCtrl)
        : getBakedGearCandidates(op, art, isCtrl);
    if (fixedOverrides?.gear?.[id]) {
      gCands = buildPartialCustomGearCandidates(gCands, fixedOverrides.gear[id], art);
    }
    if (settings.useAccountInvestment && settings.operatorInvestments?.[id]?.gearArtificeBySlot) {
      gCands = gCands.map((c) => ({
        loadout: c.loadout,
        gearStats: getBakedGearStatsForOp(id, c.loadout, settings),
      }));
    }
    candidateGearByIdx.push(gCands);

    const fwId = fixedOverrides?.weapons?.[id];
    const fw = fwId ? WEAPONS_BY_ID.get(fwId) : undefined;
    if (fw) {
      candidateWeaponsByIdx.push([fw]);
      candidateWPotsByIdx.push([resolveWeaponPotential(fw.id, settings)]);
      isWeaponFixed[i] = true;
    } else {
      const wCands = getOptimizerCandidateWeapons(op, settings, fastScreen);
      candidateWeaponsByIdx.push(wCands);
      candidateWPotsByIdx.push(wCands.map((w) => resolveWeaponPotential(w.id, settings)));
    }
  }

  const profPriority: Record<string, number> = {
    Striker: 4,
    Guard: 3,
    Caster: 3,
    Vanguard: 2,
    Supporter: 1,
    Defender: 1,
  };
  const initOrder = [0, 1, 2, 3].sort((a, b) => {
    if (isWeaponFixed[a] !== isWeaponFixed[b]) return isWeaponFixed[a] ? -1 : 1;
    const aCtrl = a === pilotIdx;
    const bCtrl = b === pilotIdx;
    if (aCtrl !== bCtrl) return aCtrl ? -1 : 1;
    const opA = GAME_DATA.operators[opIndices[a]];
    const opB = GAME_DATA.operators[opIndices[b]];
    const pDiff = (profPriority[opB.profession] || 0) - (profPriority[opA.profession] || 0);
    if (pDiff !== 0) return pDiff;
    return opA.id < opB.id ? -1 : opA.id > opB.id ? 1 : 0;
  });

  const weaponsArr: WeaponRaw[] = new Array(4);
  const wPotsArr: number[] = [0, 0, 0, 0];
  const gearCandsPicked: BakedGearCandidate[] = new Array(4);

  if (initialState) {
    for (let i = 0; i < 4; i++) {
      weaponsArr[i] = initialState.weaponsArr[i];
      gearCandsPicked[i] = initialState.gearCandsPicked[i];
    }
    resolveSquadWeaponPotentials(pilotIdx, weaponsArr, settings, wPotsArr);
  } else {
    const usedCounts = new Map<string, number>();
    for (const idx of initOrder) {
      const op = GAME_DATA.operators[opIndices[idx]];
      const isCtrl = idx === pilotIdx;
      gearCandsPicked[idx] = candidateGearByIdx[idx][0];

      if (isWeaponFixed[idx]) {
        const w = candidateWeaponsByIdx[idx][0];
        weaponsArr[idx] = w;
        usedCounts.set(w.id, (usedCounts.get(w.id) || 0) + 1);
      } else {
        const defW = getDefaultLoadout(op, settings, isCtrl).weapon;
        const cap = maxCopiesForWeapon(defW, settings);
        if ((usedCounts.get(defW.id) || 0) < cap) {
          weaponsArr[idx] = defW;
          usedCounts.set(defW.id, (usedCounts.get(defW.id) || 0) + 1);
        } else {
          const avail =
            candidateWeaponsByIdx[idx].find(
              (w) => (usedCounts.get(w.id) || 0) < maxCopiesForWeapon(w, settings)
            ) || candidateWeaponsByIdx[idx][0];
          weaponsArr[idx] = avail;
          usedCounts.set(avail.id, (usedCounts.get(avail.id) || 0) + 1);
        }
      }
    }
    resolveSquadWeaponPotentials(pilotIdx, weaponsArr, settings, wPotsArr);
  }

  const gearArr: GearLoadout[] = [
    gearCandsPicked[0].loadout,
    gearCandsPicked[1].loadout,
    gearCandsPicked[2].loadout,
    gearCandsPicked[3].loadout,
  ];
  const gearVecArr: GearStatVector[] = [
    gearCandsPicked[0].gearStats,
    gearCandsPicked[1].gearStats,
    gearCandsPicked[2].gearStats,
    gearCandsPicked[3].gearStats,
  ];

  let bestTeamDps = evaluateTeamByIndices(
    pilotIdx,
    opIndices[0],
    opIndices[1],
    opIndices[2],
    opIndices[3],
    weaponsArr,
    wPotsArr,
    gearArr,
    gearVecArr,
    settings,
    precomputedKits,
    false
  );

  // Canonical permutation-invariant optimization order:
  // Pilot first, then AI teammates sorted Supporters/Defenders/Vanguards before sub-DPS,
  // tie-broken by operator ID so slot ordering NEVER changes the solved loadout.
  const optOrder = [pilotIdx];
  const aiSlots: number[] = [];
  for (let i = 0; i < 4; i++) if (i !== pilotIdx) aiSlots.push(i);
  aiSlots.sort((a, b) => {
    const opA = GAME_DATA.operators[opIndices[a]];
    const opB = GAME_DATA.operators[opIndices[b]];
    const diff = (profPriority[opA.profession] || 0) - (profPriority[opB.profession] || 0);
    if (diff !== 0) return diff;
    return opA.id < opB.id ? -1 : opA.id > opB.id ? 1 : 0;
  });
  for (let i = 0; i < aiSlots.length; i++) optOrder.push(aiSlots[i]);

  // Track non-stacking team gear set eligibility (Frontiers = suit_atb01, Eternal Xiranite = suit_usp02)
  const USP_TRIGGER_MASK =
    STATUS_BIT.amp | STATUS_BIT.protection | STATUS_BIT.susceptibility | STATUS_BIT.weakness;
  const isGearLocked = [
    candidateGearByIdx[0].length <= 1,
    candidateGearByIdx[1].length <= 1,
    candidateGearByIdx[2].length <= 1,
    candidateGearByIdx[3].length <= 1,
  ];
  const canTriggerAtb = [false, false, false, false];
  const canTriggerUsp = [false, false, false, false];
  const bestPersonalCand: Array<BakedGearCandidate | null> = [null, null, null, null];
  const bestAtbCand: Array<BakedGearCandidate | null> = [null, null, null, null];
  const bestUspCand: Array<BakedGearCandidate | null> = [null, null, null, null];

  for (let i = 0; i < 4; i++) {
    const pAdj = precomputedKits[opIndices[i]];
    const fullInf = pAdj.battleInflictMask | pAdj.comboInflictMask | pAdj.ultInflictMask;
    canTriggerAtb[i] = !isGearLocked[i] && (fullInf & STATUS_BIT.sp_recover) !== 0;
    canTriggerUsp[i] = !isGearLocked[i] && (fullInf & USP_TRIGGER_MASK) !== 0;
  }

  const atbHolders: number[] = [];
  const uspHolders: number[] = [];
  const trialCands: BakedGearCandidate[] = new Array(4);
  const savedPicked: BakedGearCandidate[] = new Array(4);
  const bestAssign: BakedGearCandidate[] = new Array(4);

  const runNonStackingSuitPolish = (): boolean => {
    atbHolders.length = 0;
    uspHolders.length = 0;
    let uniqueMask = 0;
    for (let o = 0; o < 4; o++) {
      const idx = optOrder[o];
      if (canTriggerAtb[idx] && bestAtbCand[idx]) {
        atbHolders.push(idx);
        uniqueMask |= 1 << idx;
      }
      if (canTriggerUsp[idx] && bestUspCand[idx]) {
        uspHolders.push(idx);
        uniqueMask |= 1 << idx;
      }
    }
    // Count set bits in uniqueMask: only need joint handoff search if >= 2 distinct members can wear a team suit
    let distinctCount = 0;
    for (let bit = 0; bit < 4; bit++) if ((uniqueMask & (1 << bit)) !== 0) distinctCount++;
    if (distinctCount < 2) return false;

    for (let k = 0; k < 4; k++) savedPicked[k] = gearCandsPicked[k];
    let improved = false;

    const aLen = atbHolders.length + 1;
    const uLen = uspHolders.length + 1;
    for (let ai = 0; ai < aLen; ai++) {
      const aChoice = ai === 0 ? -1 : atbHolders[ai - 1];
      for (let ui = 0; ui < uLen; ui++) {
        const uChoice = ui === 0 ? -1 : uspHolders[ui - 1];
        if (aChoice !== -1 && aChoice === uChoice) continue;

        let sameAsCurrent = true;
        for (let k = 0; k < 4; k++) {
          let c: BakedGearCandidate;
          if (k === aChoice) {
            c = bestAtbCand[k]!;
          } else if (k === uChoice) {
            c = bestUspCand[k]!;
          } else {
            const curSuitId = savedPicked[k].loadout.activeSuit?.id;
            const curIsNsTeam =
              (curSuitId === 'suit_atb01' && canTriggerAtb[k]) ||
              (curSuitId === 'suit_usp02' && canTriggerUsp[k]);
            c = curIsNsTeam && bestPersonalCand[k] ? bestPersonalCand[k]! : savedPicked[k];
          }
          trialCands[k] = c;
          gearArr[k] = c.loadout;
          gearVecArr[k] = c.gearStats;
          if (c !== savedPicked[k]) sameAsCurrent = false;
        }
        if (sameAsCurrent) continue;

        const sc = evaluateTeamByIndices(
          pilotIdx,
          opIndices[0],
          opIndices[1],
          opIndices[2],
          opIndices[3],
          weaponsArr,
          wPotsArr,
          gearArr,
          gearVecArr,
          settings,
          precomputedKits,
          false
        );
        if (sc > bestTeamDps + 1e-7) {
          bestTeamDps = sc;
          improved = true;
          for (let k = 0; k < 4; k++) bestAssign[k] = trialCands[k];
        }
      }
    }

    const finalPick = improved ? bestAssign : savedPicked;
    for (let k = 0; k < 4; k++) {
      gearCandsPicked[k] = finalPick[k];
      gearArr[k] = finalPick[k].loadout;
      gearVecArr[k] = finalPick[k].gearStats;
    }
    return improved;
  };

  let maxPasses = passes;
  for (let pass = 0; pass < maxPasses; pass++) {
    for (let o = 0; o < 4; o++) {
      const idx = optOrder[o];
      const wList = candidateWeaponsByIdx[idx];
      if (!isWeaponFixed[idx] && wList.length > 1) {
        const origW = weaponsArr[idx];
        const origWPots = [wPotsArr[0], wPotsArr[1], wPotsArr[2], wPotsArr[3]];
        let bestW = origW;
        let bestWPot = origWPots[idx];
        let swapPartnerIdx = -1;
        let swapPartnerNewW: WeaponRaw | null = null;
        let swapPartnerNewPot = 0;

        const wPotList = candidateWPotsByIdx[idx];
        for (let wi = 0; wi < wList.length; wi++) {
          const w = wList[wi];
          const wPot = wPotList[wi];
          const cap = maxCopiesForWeapon(w, settings);
          let otherCount = 0;
          const unlockedHolders: number[] = [];
          for (let oo = 0; oo < 4; oo++) {
            const j = optOrder[oo];
            if (j !== idx && weaponsArr[j].id === w.id) {
              otherCount++;
              if (!isWeaponFixed[j]) unlockedHolders.push(j);
            }
          }

          if (otherCount < cap) {
            weaponsArr[idx] = w;
            if (otherCount > 0 && settings.weaponCopyPotentials?.[w.id]) {
              resolveSquadWeaponPotentials(pilotIdx, weaponsArr, settings, wPotsArr);
            } else {
              wPotsArr[idx] = wPot;
            }
            const sc = evaluateTeamByIndices(
              pilotIdx,
              opIndices[0],
              opIndices[1],
              opIndices[2],
              opIndices[3],
              weaponsArr,
              wPotsArr,
              gearArr,
              gearVecArr,
              settings,
              precomputedKits,
              false
            );
            if (sc > bestTeamDps + 1e-7) {
              bestTeamDps = sc;
              bestW = w;
              bestWPot = wPotsArr[idx];
              swapPartnerIdx = -1;
              swapPartnerNewW = null;
            }
            weaponsArr[idx] = origW;
            wPotsArr[0] = origWPots[0];
            wPotsArr[1] = origWPots[1];
            wPotsArr[2] = origWPots[2];
            wPotsArr[3] = origWPots[3];
          }

          // Try 2-member weapon handoff whenever another unlocked member holds `w`:
          // - Mandatory when `otherCount >= cap` (unique 6★ cap collision)
          // - Also run when `otherCount > 0 && !fastScreen` so 5★ non-stacking team-buff
          //   weapons (e.g. Star of Tomorrow, Detonation Unit, Wild Wanderer) can swap to the optimal carrier!
          // Test ALL available fallback weapons for the holder (not just holderList[0]).
          if (unlockedHolders.length > 0 && (otherCount >= cap || !fastScreen)) {
            for (let uhi = 0; uhi < unlockedHolders.length; uhi++) {
              const holder = unlockedHolders[uhi];
              const holderOldW = weaponsArr[holder];
              const holderOldPot = wPotsArr[holder];
              const holderList = candidateWeaponsByIdx[holder];
              const holderPots = candidateWPotsByIdx[holder];
              for (let hi = 0; hi < holderList.length; hi++) {
                const hw = holderList[hi];
                if (hw.id === w.id) continue;
                const hCap = maxCopiesForWeapon(hw, settings);
                let hUsed = 0;
                for (let j = 0; j < 4; j++) {
                  if (j !== idx && j !== holder && weaponsArr[j].id === hw.id) hUsed++;
                }
                if (hUsed >= hCap) continue;

                weaponsArr[idx] = w;
                wPotsArr[idx] = wPot;
                weaponsArr[holder] = hw;
                wPotsArr[holder] = holderPots[hi];
                if (hUsed > 0 && settings.weaponCopyPotentials?.[hw.id]) {
                  resolveSquadWeaponPotentials(pilotIdx, weaponsArr, settings, wPotsArr);
                }
                const sc = evaluateTeamByIndices(
                  pilotIdx,
                  opIndices[0],
                  opIndices[1],
                  opIndices[2],
                  opIndices[3],
                  weaponsArr,
                  wPotsArr,
                  gearArr,
                  gearVecArr,
                  settings,
                  precomputedKits,
                  false
                );
                if (sc > bestTeamDps + 1e-7) {
                  bestTeamDps = sc;
                  bestW = w;
                  bestWPot = wPotsArr[idx];
                  swapPartnerIdx = holder;
                  swapPartnerNewW = hw;
                  swapPartnerNewPot = wPotsArr[holder];
                }
                weaponsArr[idx] = origW;
                weaponsArr[holder] = holderOldW;
                wPotsArr[0] = origWPots[0];
                wPotsArr[1] = origWPots[1];
                wPotsArr[2] = origWPots[2];
                wPotsArr[3] = origWPots[3];
                wPotsArr[holder] = holderOldPot;
              }
            }
          }
        }

        weaponsArr[idx] = bestW;
        wPotsArr[idx] = bestWPot;
        if (swapPartnerIdx !== -1 && swapPartnerNewW) {
          weaponsArr[swapPartnerIdx] = swapPartnerNewW;
          wPotsArr[swapPartnerIdx] = swapPartnerNewPot;
        }
        resolveSquadWeaponPotentials(pilotIdx, weaponsArr, settings, wPotsArr);
      }

      const gList = candidateGearByIdx[idx];
      if (gList.length > 1) {
        let bestCand = gearCandsPicked[idx];
        let bestPersSc = -1;
        let bestAtbSc = -1;
        let bestUspSc = -1;
        for (let gi = 0; gi < gList.length; gi++) {
          const cand = gList[gi];
          gearArr[idx] = cand.loadout;
          gearVecArr[idx] = cand.gearStats;
          const sc = evaluateTeamByIndices(
            pilotIdx,
            opIndices[0],
            opIndices[1],
            opIndices[2],
            opIndices[3],
            weaponsArr,
            wPotsArr,
            gearArr,
            gearVecArr,
            settings,
            precomputedKits,
            false
          );
          if (sc > bestTeamDps + 1e-7) {
            bestTeamDps = sc;
            bestCand = cand;
          }
          const sid = cand.loadout.activeSuit?.id;
          if (sid === 'suit_atb01') {
            if (sc > bestAtbSc + 1e-7) {
              bestAtbSc = sc;
              bestAtbCand[idx] = cand;
            }
          } else if (sid === 'suit_usp02') {
            if (sc > bestUspSc + 1e-7) {
              bestUspSc = sc;
              bestUspCand[idx] = cand;
            }
          } else {
            if (sc > bestPersSc + 1e-7) {
              bestPersSc = sc;
              bestPersonalCand[idx] = cand;
            }
          }
        }
        gearCandsPicked[idx] = bestCand;
        gearArr[idx] = bestCand.loadout;
        gearVecArr[idx] = bestCand.gearStats;
      }
    }

    const suitPolishImproved = runNonStackingSuitPolish();
    // If the final full pass still discovered a better Frontiers/Xiranite assignment,
    // allow 1 follow-up cleanup pass so weapons & 3+1 pieces settle at the true global optimum.
    if (suitPolishImproved && !fastScreen && pass === maxPasses - 1 && maxPasses < passes + 1) {
      maxPasses = passes + 1;
    }
  }

  // If two or more members share a weapon with distinct per-copy potentials (e.g. P3 + P1),
  // test swapping copies among sharers so the higher-potential copy always goes to the higher-DPS wearer.
  if (settings.potentialMode === 'mine' && settings.weaponCopyPotentials) {
    resolveSquadWeaponPotentials(pilotIdx, weaponsArr, settings, wPotsArr);
    let improved = true;
    while (improved) {
      improved = false;
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          if (weaponsArr[i].id !== weaponsArr[j].id) continue;
          if (wPotsArr[i] === wPotsArr[j]) continue;
          const tmp = wPotsArr[i];
          wPotsArr[i] = wPotsArr[j];
          wPotsArr[j] = tmp;
          const sc = evaluateTeamByIndices(
            pilotIdx,
            opIndices[0],
            opIndices[1],
            opIndices[2],
            opIndices[3],
            weaponsArr,
            wPotsArr,
            gearArr,
            gearVecArr,
            settings,
            precomputedKits,
            false
          );
          if (sc > bestTeamDps) {
            bestTeamDps = sc;
            improved = true;
          } else {
            wPotsArr[j] = wPotsArr[i];
            wPotsArr[i] = tmp;
          }
        }
      }
    }
  }

  return { score: bestTeamDps, weaponsArr, wPotsArr, gearCandsPicked };
}

export function optimizeTeamLoadouts(
  controlledId: string,
  memberIds: string[],
  settings: OptimizerSettings,
  fixedOverrides?: {
    weapons?: Record<string, string>;
    gear?: Record<string, CustomGearOverride>;
  }
): TeamResult {
  const precomputedKits = precomputeAdjustedKits(settings);
  const res = optimizeTeamLoadoutsInternal(
    controlledId,
    memberIds,
    settings,
    precomputedKits,
    2,
    fixedOverrides
  );
  const pilotIdx = memberIds.indexOf(controlledId);
  return evaluateTeamByIndices(
    pilotIdx >= 0 ? pilotIdx : 0,
    OP_INDEX_BY_ID.get(memberIds[0])!,
    OP_INDEX_BY_ID.get(memberIds[1])!,
    OP_INDEX_BY_ID.get(memberIds[2])!,
    OP_INDEX_BY_ID.get(memberIds[3])!,
    res.weaponsArr,
    res.wPotsArr,
    res.gearCandsPicked.map((c) => c.loadout),
    res.gearCandsPicked.map((c) => c.gearStats),
    settings,
    precomputedKits,
    true
  );
}

let ENGINE_TYPE_FEEDBACK_WARMED = false;

function ensureEngineTypeFeedbackWarmed(settings: OptimizerSettings): void {
  if (ENGINE_TYPE_FEEDBACK_WARMED) return;
  ENGINE_TYPE_FEEDBACK_WARMED = true;
  const n = GAME_DATA.operators.length;
  const pk = precomputeAdjustedKits(settings);
  const wArr: WeaponRaw[] = new Array(4);
  const wpArr = [0, 0, 0, 0];
  const gArr: GearLoadout[] = new Array(4);
  const vArr: GearStatVector[] = new Array(4);
  for (let i = 0; i < n; i++) {
    const i1 = (i + 1) % n;
    const i2 = (i + 7) % n;
    const i3 = (i + 15) % n;
    const d0 = getDefaultLoadout(GAME_DATA.operators[i], settings, true);
    const d1 = getDefaultLoadout(GAME_DATA.operators[i1], settings, false);
    const d2 = getDefaultLoadout(GAME_DATA.operators[i2], settings, false);
    const d3 = getDefaultLoadout(GAME_DATA.operators[i3], settings, false);
    wArr[0] = d0.weapon;
    wArr[1] = d1.weapon;
    wArr[2] = d2.weapon;
    wArr[3] = d3.weapon;
    gArr[0] = d0.gear;
    gArr[1] = d1.gear;
    gArr[2] = d2.gear;
    gArr[3] = d3.gear;
    vArr[0] = d0.gearStats;
    vArr[1] = d1.gearStats;
    vArr[2] = d2.gearStats;
    vArr[3] = d3.gearStats;
    evaluateTeamByIndices(0, i, i1, i2, i3, wArr, wpArr, gArr, vArr, settings, pk, false);
  }
}

export function findBestTeams(
  focusOpId: string,
  settings: OptimizerSettings,
  topN = 12
): FindBestTeamsResult {
  ensureEngineTypeFeedbackWarmed(settings);
  const t0 = performance.now();
  const focusIdx = OP_INDEX_BY_ID.get(focusOpId);
  if (focusIdx === undefined) {
    return { teams: [], evaluatedCount: 0, elapsedMs: 0 };
  }

  const excluded = new Set(settings.excludedOperators || []);
  const ownedSet = new Set(settings.ownedOperators || []);
  const roleMode = settings.roleMode ?? 'pilot';

  const poolIndices: number[] = [];
  for (let i = 0; i < GAME_DATA.operators.length; i++) {
    const o = GAME_DATA.operators[i];
    if (i === focusIdx || excluded.has(o.id)) continue;
    if (settings.rosterMode !== 'all' && !ownedSet.has(o.id)) continue;
    poolIndices.push(i);
  }

  const lockedIndices = (settings.lockedTeammates || [])
    .filter(
      (id, idx, arr) =>
        id !== focusOpId &&
        OPERATORS_BY_ID.has(id) &&
        !excluded.has(id) &&
        (settings.rosterMode === 'all' || ownedSet.has(id)) &&
        arr.indexOf(id) === idx
    )
    .slice(0, 3)
    .map((id) => OP_INDEX_BY_ID.get(id)!);

  const remIndices = poolIndices.filter((idx) => !lockedIndices.includes(idx));
  const precomputedKits = precomputeAdjustedKits(settings);

  const numOps = GAME_DATA.operators.length;
  const defWeaponByIdx: WeaponRaw[] = new Array(numOps);
  const defWPotByIdx: number[] = new Array(numOps);
  const defGearPilotByIdx: GearLoadout[] = new Array(numOps);
  const defVecPilotByIdx: GearStatVector[] = new Array(numOps);
  const defGearAiByIdx: GearLoadout[] = new Array(numOps);
  const defVecAiByIdx: GearStatVector[] = new Array(numOps);

  for (let idx = 0; idx < numOps; idx++) {
    const op = GAME_DATA.operators[idx];
    const dPilot = getDefaultLoadout(op, settings, true);
    const dAi = getDefaultLoadout(op, settings, false);
    defWeaponByIdx[idx] = dPilot.weapon;
    defWPotByIdx[idx] = resolveWeaponPotential(dPilot.weapon.id, settings);
    defGearPilotByIdx[idx] = dPilot.gear;
    defVecPilotByIdx[idx] = dPilot.gearStats;
    defGearAiByIdx[idx] = dAi.gear;
    defVecAiByIdx[idx] = dAi.gearStats;
  }

  // Two-tier Stage-2 Shortlist: wider Pass 1 catches dark-horse team-buff suit comps, full Pass 2 on top max(8, topN)
  const tier1Cap = Math.max(36, topN * 3);
  const topScores = new Float64Array(tier1Cap);
  const topPilotSlots = new Int32Array(tier1Cap);
  const topI0 = new Int32Array(tier1Cap);
  const topI1 = new Int32Array(tier1Cap);
  const topI2 = new Int32Array(tier1Cap);
  const topI3 = new Int32Array(tier1Cap);
  let topCount = 0;
  let minTopScore = -1;
  let minTopPos = 0;

  const considerCandidate = (
    score: number,
    pSlot: number,
    i0: number,
    i1: number,
    i2: number,
    i3: number
  ) => {
    if (topCount < tier1Cap) {
      const pos = topCount++;
      topScores[pos] = score;
      topPilotSlots[pos] = pSlot;
      topI0[pos] = i0;
      topI1[pos] = i1;
      topI2[pos] = i2;
      topI3[pos] = i3;
      if (topCount === tier1Cap) {
        minTopScore = topScores[0];
        minTopPos = 0;
        for (let t = 1; t < tier1Cap; t++) {
          if (topScores[t] < minTopScore) {
            minTopScore = topScores[t];
            minTopPos = t;
          }
        }
      }
    } else if (score > minTopScore) {
      topScores[minTopPos] = score;
      topPilotSlots[minTopPos] = pSlot;
      topI0[minTopPos] = i0;
      topI1[minTopPos] = i1;
      topI2[minTopPos] = i2;
      topI3[minTopPos] = i3;
      minTopScore = topScores[0];
      minTopPos = 0;
      for (let t = 1; t < tier1Cap; t++) {
        if (topScores[t] < minTopScore) {
          minTopScore = topScores[t];
          minTopPos = t;
        }
      }
    }
  };

  let evaluatedCount = 0;
  const wBuf: WeaponRaw[] = new Array(4);
  const wpBuf: number[] = [0, 0, 0, 0];
  const gBuf: GearLoadout[] = new Array(4);
  const vBuf: GearStatVector[] = new Array(4);
  const reqSustain = settings.requireSustain;

  const evalQuad = (i0: number, i1: number, i2: number, i3: number) => {
    if (
      reqSustain &&
      !SUSTAIN_OP_FLAGS[i0] &&
      !SUSTAIN_OP_FLAGS[i1] &&
      !SUSTAIN_OP_FLAGS[i2] &&
      !SUSTAIN_OP_FLAGS[i3]
    ) {
      return;
    }

    wBuf[0] = defWeaponByIdx[i0];
    wBuf[1] = defWeaponByIdx[i1];
    wBuf[2] = defWeaponByIdx[i2];
    wBuf[3] = defWeaponByIdx[i3];
    wpBuf[0] = defWPotByIdx[i0];
    wpBuf[1] = defWPotByIdx[i1];
    wpBuf[2] = defWPotByIdx[i2];
    wpBuf[3] = defWPotByIdx[i3];

    if (roleMode === 'pilot') {
      evaluatedCount++;
      gBuf[0] = defGearPilotByIdx[i0];
      gBuf[1] = defGearAiByIdx[i1];
      gBuf[2] = defGearAiByIdx[i2];
      gBuf[3] = defGearAiByIdx[i3];
      vBuf[0] = defVecPilotByIdx[i0];
      vBuf[1] = defVecAiByIdx[i1];
      vBuf[2] = defVecAiByIdx[i2];
      vBuf[3] = defVecAiByIdx[i3];

      const sc = evaluateTeamByIndices(
        0,
        i0,
        i1,
        i2,
        i3,
        wBuf,
        wpBuf,
        gBuf,
        vBuf,
        settings,
        precomputedKits,
        false
      );
      considerCandidate(sc, 0, i0, i1, i2, i3);
    } else {
      let bestPSlot = 0;
      let bestPSc = -1;
      for (let pSlot = 0; pSlot < 4; pSlot++) {
        evaluatedCount++;
        gBuf[0] = pSlot === 0 ? defGearPilotByIdx[i0] : defGearAiByIdx[i0];
        gBuf[1] = pSlot === 1 ? defGearPilotByIdx[i1] : defGearAiByIdx[i1];
        gBuf[2] = pSlot === 2 ? defGearPilotByIdx[i2] : defGearAiByIdx[i2];
        gBuf[3] = pSlot === 3 ? defGearPilotByIdx[i3] : defGearAiByIdx[i3];
        vBuf[0] = pSlot === 0 ? defVecPilotByIdx[i0] : defVecAiByIdx[i0];
        vBuf[1] = pSlot === 1 ? defVecPilotByIdx[i1] : defVecAiByIdx[i1];
        vBuf[2] = pSlot === 2 ? defVecPilotByIdx[i2] : defVecAiByIdx[i2];
        vBuf[3] = pSlot === 3 ? defVecPilotByIdx[i3] : defVecAiByIdx[i3];

        const sc = evaluateTeamByIndices(
          pSlot,
          i0,
          i1,
          i2,
          i3,
          wBuf,
          wpBuf,
          gBuf,
          vBuf,
          settings,
          precomputedKits,
          false
        );
        if (sc > bestPSc) {
          bestPSc = sc;
          bestPSlot = pSlot;
        }
      }
      considerCandidate(bestPSc, bestPSlot, i0, i1, i2, i3);
    }
  };

  const need = 3 - lockedIndices.length;
  const nRem = remIndices.length;
  if (need === 0) {
    evalQuad(focusIdx, lockedIndices[0], lockedIndices[1], lockedIndices[2]);
  } else if (need === 1) {
    const l0 = lockedIndices[0];
    const l1 = lockedIndices[1];
    for (let a = 0; a < nRem; a++) {
      evalQuad(focusIdx, l0, l1, remIndices[a]);
    }
  } else if (need === 2) {
    const l0 = lockedIndices[0];
    for (let a = 0; a < nRem; a++) {
      const ia = remIndices[a];
      for (let b = a + 1; b < nRem; b++) {
        evalQuad(focusIdx, l0, ia, remIndices[b]);
      }
    }
  } else {
    for (let a = 0; a < nRem; a++) {
      const ia = remIndices[a];
      for (let b = a + 1; b < nRem; b++) {
        const ib = remIndices[b];
        for (let c = b + 1; c < nRem; c++) {
          evalQuad(focusIdx, ia, ib, remIndices[c]);
        }
      }
    }
  }

  const stage1Shortlist: Array<{ controlledId: string; memberIds: string[]; score: number }> = [];
  for (let t = 0; t < topCount; t++) {
    const mIds = [
      GAME_DATA.operators[topI0[t]].id,
      GAME_DATA.operators[topI1[t]].id,
      GAME_DATA.operators[topI2[t]].id,
      GAME_DATA.operators[topI3[t]].id,
    ];
    stage1Shortlist.push({
      controlledId: mIds[topPilotSlots[t]],
      memberIds: mIds,
      score: topScores[t],
    });
  }
  stage1Shortlist.sort((a, b) => b.score - a.score);

  const tier2Limit = Math.min(stage1Shortlist.length, Math.max(5, topN));

  const pass1Results = stage1Shortlist.map((item) => {
    const p1 = optimizeTeamLoadoutsInternal(
      item.controlledId,
      item.memberIds,
      settings,
      precomputedKits,
      1,
      undefined,
      undefined,
      true
    );
    return {
      controlledId: item.controlledId,
      memberIds: item.memberIds,
      score: p1.score,
      weaponsArr: p1.weaponsArr,
      gearCandsPicked: p1.gearCandsPicked,
    };
  });
  pass1Results.sort((a, b) => b.score - a.score);

  const pass2Results = pass1Results.slice(0, tier2Limit).map((item) => {
    const p2 = optimizeTeamLoadoutsInternal(
      item.controlledId,
      item.memberIds,
      settings,
      precomputedKits,
      1,
      undefined,
      { weaponsArr: item.weaponsArr, gearCandsPicked: item.gearCandsPicked }
    );
    return {
      controlledId: item.controlledId,
      memberIds: item.memberIds,
      score: p2.score,
      weaponsArr: p2.weaponsArr,
      wPotsArr: p2.wPotsArr,
      gearCandsPicked: p2.gearCandsPicked,
    };
  });
  pass2Results.sort((a, b) => b.score - a.score);

  const finalTeams = pass2Results.slice(0, topN).map((item) => {
    const pIdx = item.memberIds.indexOf(item.controlledId);
    return evaluateTeamByIndices(
      pIdx >= 0 ? pIdx : 0,
      OP_INDEX_BY_ID.get(item.memberIds[0])!,
      OP_INDEX_BY_ID.get(item.memberIds[1])!,
      OP_INDEX_BY_ID.get(item.memberIds[2])!,
      OP_INDEX_BY_ID.get(item.memberIds[3])!,
      item.weaponsArr,
      item.wPotsArr,
      item.gearCandsPicked.map((c) => c.loadout),
      item.gearCandsPicked.map((c) => c.gearStats),
      settings,
      precomputedKits,
      true
    );
  });

  return {
    teams: finalTeams,
    evaluatedCount,
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
  };
}

/**
 * Exhaustive Global Best & Worst Possible Teams Scanner across all valid 4-operator
 * squads in the active pool (up to C(36,4) = 58,905 unique squads).
 *
 * Returns BOTH highest-DPS squads ("Best Ever") and lowest-DPS squads ("Worst Ever",
 * still evaluated with each squad's optimal Pilot, optimal weapons, and optimal T4 gear
 * so it reflects genuine composition anti-synergy rather than bad equipment), plus
 * instant 1-per-Pilot deduplicated leaderboards for both extremes.
 */
interface GlobalSnapshotSquadEntry {
  controlledId: string;
  memberIds: [string, string, string, string];
  weaponIds: [string, string, string, string];
  gearIds: Array<[string, string, string, string]>;
  dps: number;
}

interface GlobalSnapshotPresetData {
  evaluatedSquads: number;
  evaluatedCount: number;
  bestTeams: GlobalSnapshotSquadEntry[];
  worstTeams: GlobalSnapshotSquadEntry[];
  bestUniquePilots: GlobalSnapshotSquadEntry[];
  worstUniquePilots: GlobalSnapshotSquadEntry[];
}

interface GlobalMetaSnapshotFile {
  meta?: {
    gameDataCompiledAt?: string;
    operatorCount?: number;
  };
  presets?: Record<string, GlobalSnapshotPresetData>;
}

const GLOBAL_META_SNAPSHOT = rawGlobalMetaSnapshot as unknown as GlobalMetaSnapshotFile;

function resolveGlobalSnapshotPresetKey(settings: OptimizerSettings): string | null {
  if (settings.rosterMode !== 'all') return null;
  if (settings.weaponMode !== 'all') return null;
  if (!settings.weaponHasEssence) return null;
  if (settings.gearArtifice !== 'max') return null;
  if ((settings.enemyDef ?? 100) !== 100 || (settings.enemyRes ?? 20) !== 20) return null;
  if (settings.requireSustain) return null;
  if (!settings.uniqueSixStarWeapons) return null;
  if ((settings.targetMode ?? 'boss') !== 'boss') return null;
  if ((settings.levelPreset ?? 'lv90') !== 'lv90') return null;
  if (settings.useAccountInvestment) return null;
  if ((settings.lockedTeammates?.length ?? 0) > 0) return null;
  if ((settings.excludedOperators?.length ?? 0) > 0) return null;

  if (settings.potentialMode === 'all_p0') return 'p0_lv90_boss';
  if (settings.potentialMode === 'all_p5') return 'p5_lv90_boss';
  if (settings.potentialMode === 'mine') {
    const hasNonZeroOpPot = Object.values(settings.operatorPotentials || {}).some((v) => v > 0);
    const hasNonZeroWpnPot = Object.values(settings.weaponPotentials || {}).some((v) => v > 0);
    const hasNonZeroCopyPot = Object.values(settings.weaponCopyPotentials || {}).some((arr) =>
      Array.isArray(arr) && arr.some((v) => v > 0)
    );
    if (!hasNonZeroOpPot && !hasNonZeroWpnPot && !hasNonZeroCopyPot) {
      return 'p0_lv90_boss';
    }
  }
  return null;
}

function tryHydrateGlobalSnapshot(
  settings: OptimizerSettings,
  topN: number,
  t0: number
): GlobalExtremeTeamsResult | null {
  const presetKey = resolveGlobalSnapshotPresetKey(settings);
  if (!presetKey) return null;
  if (
    GLOBAL_META_SNAPSHOT.meta?.operatorCount &&
    GLOBAL_META_SNAPSHOT.meta.operatorCount !== GAME_DATA.operators.length
  ) {
    return null;
  }
  const preset = GLOBAL_META_SNAPSHOT.presets?.[presetKey];
  if (!preset) return null;

  const precomputedKits = precomputeAdjustedKits(settings);
  const hydrateEntry = (entry: GlobalSnapshotSquadEntry): TeamResult | null => {
    const opIndices = entry.memberIds.map((id) => OP_INDEX_BY_ID.get(id));
    if (opIndices.some((x) => x === undefined)) return null;
    const weaponsArr = entry.weaponIds.map((id) => WEAPONS_BY_ID.get(id));
    if (weaponsArr.some((w) => !w)) return null;
    const gearArr: GearLoadout[] = [];
    const vecArr: GearStatVector[] = [];
    for (let i = 0; i < 4; i++) {
      const [bId, gId, k1Id, k2Id] = entry.gearIds[i] || [];
      const body = PIECES_BY_ID.get(bId);
      const gloves = PIECES_BY_ID.get(gId);
      const kit1 = PIECES_BY_ID.get(k1Id);
      const kit2 = PIECES_BY_ID.get(k2Id);
      if (!body || !gloves || !kit1 || !kit2) return null;
      const loadout: GearLoadout = {
        body,
        gloves,
        kit1,
        kit2,
        activeSuit: resolveActiveSuitFromPieces(body, gloves, kit1, kit2),
      };
      gearArr.push(loadout);
      vecArr.push(getBakedGearStats(loadout, settings.gearArtifice));
    }
    const pIdx = Math.max(0, entry.memberIds.indexOf(entry.controlledId));
    const wpVal = presetKey === 'p5_lv90_boss' ? 5 : 0;
    const wpArr = [wpVal, wpVal, wpVal, wpVal];
    return evaluateTeamByIndices(
      pIdx,
      opIndices[0]!,
      opIndices[1]!,
      opIndices[2]!,
      opIndices[3]!,
      weaponsArr as WeaponRaw[],
      wpArr,
      gearArr,
      vecArr,
      settings,
      precomputedKits,
      true
    );
  };

  const hydrateList = (list: GlobalSnapshotSquadEntry[]) =>
    list
      .slice(0, topN)
      .map(hydrateEntry)
      .filter((t): t is TeamResult => t !== null);

  const bestTeams = hydrateList(preset.bestTeams);
  const worstTeams = hydrateList(preset.worstTeams);
  const bestUniquePilots = hydrateList(preset.bestUniquePilots);
  const worstUniquePilots = hydrateList(preset.worstUniquePilots);
  if (bestTeams.length === 0 || worstTeams.length === 0) return null;

  return {
    bestTeams,
    worstTeams,
    bestUniquePilots,
    worstUniquePilots,
    evaluatedSquads: preset.evaluatedSquads,
    evaluatedCount: preset.evaluatedCount,
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    fromSnapshot: true,
  };
}

export function findGlobalExtremeTeams(
  settings: OptimizerSettings,
  topN = 15
): GlobalExtremeTeamsResult {
  const t0 = performance.now();
  const snapHit = tryHydrateGlobalSnapshot(settings, topN, t0);
  if (snapHit) return snapHit;

  ensureEngineTypeFeedbackWarmed(settings);

  const excluded = new Set(settings.excludedOperators || []);
  const ownedSet = new Set(settings.ownedOperators || []);
  const numOps = GAME_DATA.operators.length;

  const poolIndices: number[] = [];
  for (let i = 0; i < numOps; i++) {
    const o = GAME_DATA.operators[i];
    if (excluded.has(o.id)) continue;
    if (settings.rosterMode !== 'all' && !ownedSet.has(o.id)) continue;
    poolIndices.push(i);
  }

  const lockedIndices = (settings.lockedTeammates || [])
    .filter(
      (id, idx, arr) =>
        OPERATORS_BY_ID.has(id) &&
        !excluded.has(id) &&
        (settings.rosterMode === 'all' || ownedSet.has(id)) &&
        arr.indexOf(id) === idx
    )
    .slice(0, 3)
    .map((id) => OP_INDEX_BY_ID.get(id)!);

  const remIndices = poolIndices.filter((idx) => !lockedIndices.includes(idx));
  const need = 4 - lockedIndices.length;

  if (remIndices.length < need) {
    return {
      bestTeams: [],
      worstTeams: [],
      bestUniquePilots: [],
      worstUniquePilots: [],
      evaluatedSquads: 0,
      evaluatedCount: 0,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    };
  }

  const precomputedKits = precomputeAdjustedKits(settings);

  const defWeaponByIdx: WeaponRaw[] = new Array(numOps);
  const defWPotByIdx: number[] = new Array(numOps);
  const defGearPilotByIdx: GearLoadout[] = new Array(numOps);
  const defVecPilotByIdx: GearStatVector[] = new Array(numOps);
  const defGearAiByIdx: GearLoadout[] = new Array(numOps);
  const defVecAiByIdx: GearStatVector[] = new Array(numOps);
  const pilotPriority = new Float64Array(numOps);

  for (let idx = 0; idx < numOps; idx++) {
    const op = GAME_DATA.operators[idx];
    const kit = precomputedKits[idx].kit;
    const dPilot = getDefaultLoadout(op, settings, true);
    const dAi = getDefaultLoadout(op, settings, false);
    defWeaponByIdx[idx] = dPilot.weapon;
    defWPotByIdx[idx] = resolveWeaponPotential(dPilot.weapon.id, settings);
    defGearPilotByIdx[idx] = dPilot.gear;
    defVecPilotByIdx[idx] = dPilot.gearStats;
    defGearAiByIdx[idx] = dAi.gear;
    defVecAiByIdx[idx] = dAi.gearStats;

    // Heuristic field-carry priority for fast 2-pilot screening when scanning all 58,905 squads
    const profBonus =
      op.profession === 'Striker'
        ? 4.0
        : op.profession === 'Guard'
          ? 3.2
          : op.profession === 'Caster'
            ? 2.8
            : op.profession === 'Vanguard'
              ? 2.0
              : 0.8;
    const chainDps = (op.basicChain.totalMult || 2.0) / Math.max(1.2, kit.basicCycleSec || 2.5);
    const pilotUltBonus = kit.ultimate.pilotBonusMult && kit.ultimate.pilotBonusMult > 0 ? 3.0 : 0;
    const rarityBonus = op.rarity >= 6 ? 1.5 : op.rarity === 5 ? 0.6 : 0;
    pilotPriority[idx] = profBonus + chainDps * 2.5 + pilotUltBonus + rarityBonus;
  }

  // Wide Stage-1 shortlist (180 best + 180 worst) catches dark-horse team-buff/gear-swap comps at ~0.1s extra cost
  const cap = Math.max(180, topN * 12);
  // Best overall buffer (tracks top `cap` highest scores)
  const bestScores = new Float64Array(cap);
  const bestPilotSlots = new Int32Array(cap);
  const bestI0 = new Int32Array(cap);
  const bestI1 = new Int32Array(cap);
  const bestI2 = new Int32Array(cap);
  const bestI3 = new Int32Array(cap);
  let bestCount = 0;
  let minOfBest = -1;
  let minOfBestPos = 0;

  // Worst overall buffer (tracks bottom `cap` lowest scores)
  const worstScores = new Float64Array(cap);
  const worstPilotSlots = new Int32Array(cap);
  const worstI0 = new Int32Array(cap);
  const worstI1 = new Int32Array(cap);
  const worstI2 = new Int32Array(cap);
  const worstI3 = new Int32Array(cap);
  let worstCount = 0;
  let maxOfWorst = Infinity;
  let maxOfWorstPos = 0;

  // Per-pilot best & worst trackers (instant 1-per-Pilot leaderboard!)
  const bestByPilotScore = new Float64Array(numOps).fill(-1);
  const bestByPilotQuads = new Int32Array(numOps * 4);
  const worstByPilotScore = new Float64Array(numOps).fill(Infinity);
  const worstByPilotQuads = new Int32Array(numOps * 4);

  const considerGlobal = (
    score: number,
    pSlot: number,
    i0: number,
    i1: number,
    i2: number,
    i3: number
  ) => {
    // 1. Best overall
    if (bestCount < cap) {
      const pos = bestCount++;
      bestScores[pos] = score;
      bestPilotSlots[pos] = pSlot;
      bestI0[pos] = i0;
      bestI1[pos] = i1;
      bestI2[pos] = i2;
      bestI3[pos] = i3;
      if (bestCount === cap) {
        minOfBest = bestScores[0];
        minOfBestPos = 0;
        for (let t = 1; t < cap; t++) {
          if (bestScores[t] < minOfBest) {
            minOfBest = bestScores[t];
            minOfBestPos = t;
          }
        }
      }
    } else if (score > minOfBest) {
      bestScores[minOfBestPos] = score;
      bestPilotSlots[minOfBestPos] = pSlot;
      bestI0[minOfBestPos] = i0;
      bestI1[minOfBestPos] = i1;
      bestI2[minOfBestPos] = i2;
      bestI3[minOfBestPos] = i3;
      minOfBest = bestScores[0];
      minOfBestPos = 0;
      for (let t = 1; t < cap; t++) {
        if (bestScores[t] < minOfBest) {
          minOfBest = bestScores[t];
          minOfBestPos = t;
        }
      }
    }

    // 2. Worst overall
    if (worstCount < cap) {
      const pos = worstCount++;
      worstScores[pos] = score;
      worstPilotSlots[pos] = pSlot;
      worstI0[pos] = i0;
      worstI1[pos] = i1;
      worstI2[pos] = i2;
      worstI3[pos] = i3;
      if (worstCount === cap) {
        maxOfWorst = worstScores[0];
        maxOfWorstPos = 0;
        for (let t = 1; t < cap; t++) {
          if (worstScores[t] > maxOfWorst) {
            maxOfWorst = worstScores[t];
            maxOfWorstPos = t;
          }
        }
      }
    } else if (score < maxOfWorst) {
      worstScores[maxOfWorstPos] = score;
      worstPilotSlots[maxOfWorstPos] = pSlot;
      worstI0[maxOfWorstPos] = i0;
      worstI1[maxOfWorstPos] = i1;
      worstI2[maxOfWorstPos] = i2;
      worstI3[maxOfWorstPos] = i3;
      maxOfWorst = worstScores[0];
      maxOfWorstPos = 0;
      for (let t = 1; t < cap; t++) {
        if (worstScores[t] > maxOfWorst) {
          maxOfWorst = worstScores[t];
          maxOfWorstPos = t;
        }
      }
    }

    // 3. Per-pilot best & worst
    const pilotGlobalIdx = pSlot === 0 ? i0 : pSlot === 1 ? i1 : pSlot === 2 ? i2 : i3;
    if (score > bestByPilotScore[pilotGlobalIdx]) {
      bestByPilotScore[pilotGlobalIdx] = score;
      const off = pilotGlobalIdx * 4;
      bestByPilotQuads[off] = i0;
      bestByPilotQuads[off + 1] = i1;
      bestByPilotQuads[off + 2] = i2;
      bestByPilotQuads[off + 3] = i3;
    }
    if (score < worstByPilotScore[pilotGlobalIdx]) {
      worstByPilotScore[pilotGlobalIdx] = score;
      const off = pilotGlobalIdx * 4;
      worstByPilotQuads[off] = i0;
      worstByPilotQuads[off + 1] = i1;
      worstByPilotQuads[off + 2] = i2;
      worstByPilotQuads[off + 3] = i3;
    }
  };

  let evaluatedSquads = 0;
  let evaluatedCount = 0;
  const wBuf: WeaponRaw[] = new Array(4);
  const wpBuf: number[] = [0, 0, 0, 0];
  const gBuf: GearLoadout[] = new Array(4);
  const vBuf: GearStatVector[] = new Array(4);
  const reqSustain = settings.requireSustain;
  const checkAll4Pilots = remIndices.length <= 24;

  const evalGlobalQuad = (i0: number, i1: number, i2: number, i3: number) => {
    if (
      reqSustain &&
      !SUSTAIN_OP_FLAGS[i0] &&
      !SUSTAIN_OP_FLAGS[i1] &&
      !SUSTAIN_OP_FLAGS[i2] &&
      !SUSTAIN_OP_FLAGS[i3]
    ) {
      return;
    }
    evaluatedSquads++;

    wBuf[0] = defWeaponByIdx[i0];
    wBuf[1] = defWeaponByIdx[i1];
    wBuf[2] = defWeaponByIdx[i2];
    wBuf[3] = defWeaponByIdx[i3];
    wpBuf[0] = defWPotByIdx[i0];
    wpBuf[1] = defWPotByIdx[i1];
    wpBuf[2] = defWPotByIdx[i2];
    wpBuf[3] = defWPotByIdx[i3];

    let bestPSlot = 0;
    let bestPSc = -1;

    if (checkAll4Pilots) {
      for (let pSlot = 0; pSlot < 4; pSlot++) {
        evaluatedCount++;
        gBuf[0] = pSlot === 0 ? defGearPilotByIdx[i0] : defGearAiByIdx[i0];
        gBuf[1] = pSlot === 1 ? defGearPilotByIdx[i1] : defGearAiByIdx[i1];
        gBuf[2] = pSlot === 2 ? defGearPilotByIdx[i2] : defGearAiByIdx[i2];
        gBuf[3] = pSlot === 3 ? defGearPilotByIdx[i3] : defGearAiByIdx[i3];
        vBuf[0] = pSlot === 0 ? defVecPilotByIdx[i0] : defVecAiByIdx[i0];
        vBuf[1] = pSlot === 1 ? defVecPilotByIdx[i1] : defVecAiByIdx[i1];
        vBuf[2] = pSlot === 2 ? defVecPilotByIdx[i2] : defVecAiByIdx[i2];
        vBuf[3] = pSlot === 3 ? defVecPilotByIdx[i3] : defVecAiByIdx[i3];

        const sc = evaluateTeamByIndices(
          pSlot,
          i0,
          i1,
          i2,
          i3,
          wBuf,
          wpBuf,
          gBuf,
          vBuf,
          settings,
          precomputedKits,
          false
        );
        if (sc > bestPSc) {
          bestPSc = sc;
          bestPSlot = pSlot;
        }
      }
    } else {
      // Fast 2-pilot screening across 58,905 squads (re-checks all 4 pilots on shortlisted squads in Stage 2!)
      const p0 = pilotPriority[i0];
      const p1 = pilotPriority[i1];
      const p2 = pilotPriority[i2];
      const p3 = pilotPriority[i3];
      let slotA = 0;
      let valA = p0;
      let slotB = 1;
      let valB = p1;
      if (valB > valA) {
        slotA = 1;
        valA = p1;
        slotB = 0;
        valB = p0;
      }
      if (p2 > valA) {
        slotB = slotA;
        valB = valA;
        slotA = 2;
        valA = p2;
      } else if (p2 > valB) {
        slotB = 2;
        valB = p2;
      }
      if (p3 > valA) {
        slotB = slotA;
        slotA = 3;
      } else if (p3 > valB) {
        slotB = 3;
      }

      for (let step = 0; step < 2; step++) {
        const pSlot = step === 0 ? slotA : slotB;
        evaluatedCount++;
        gBuf[0] = pSlot === 0 ? defGearPilotByIdx[i0] : defGearAiByIdx[i0];
        gBuf[1] = pSlot === 1 ? defGearPilotByIdx[i1] : defGearAiByIdx[i1];
        gBuf[2] = pSlot === 2 ? defGearPilotByIdx[i2] : defGearAiByIdx[i2];
        gBuf[3] = pSlot === 3 ? defGearPilotByIdx[i3] : defGearAiByIdx[i3];
        vBuf[0] = pSlot === 0 ? defVecPilotByIdx[i0] : defVecAiByIdx[i0];
        vBuf[1] = pSlot === 1 ? defVecPilotByIdx[i1] : defVecAiByIdx[i1];
        vBuf[2] = pSlot === 2 ? defVecPilotByIdx[i2] : defVecAiByIdx[i2];
        vBuf[3] = pSlot === 3 ? defVecPilotByIdx[i3] : defVecAiByIdx[i3];

        const sc = evaluateTeamByIndices(
          pSlot,
          i0,
          i1,
          i2,
          i3,
          wBuf,
          wpBuf,
          gBuf,
          vBuf,
          settings,
          precomputedKits,
          false
        );
        if (sc > bestPSc) {
          bestPSc = sc;
          bestPSlot = pSlot;
        }
      }
    }

    considerGlobal(bestPSc, bestPSlot, i0, i1, i2, i3);
  };

  const nRem = remIndices.length;
  if (need === 1) {
    const l0 = lockedIndices[0];
    const l1 = lockedIndices[1];
    const l2 = lockedIndices[2];
    for (let a = 0; a < nRem; a++) {
      evalGlobalQuad(l0, l1, l2, remIndices[a]);
    }
  } else if (need === 2) {
    const l0 = lockedIndices[0];
    const l1 = lockedIndices[1];
    for (let a = 0; a < nRem; a++) {
      const ia = remIndices[a];
      for (let b = a + 1; b < nRem; b++) {
        evalGlobalQuad(l0, l1, ia, remIndices[b]);
      }
    }
  } else if (need === 3) {
    const l0 = lockedIndices[0];
    for (let a = 0; a < nRem; a++) {
      const ia = remIndices[a];
      for (let b = a + 1; b < nRem; b++) {
        const ib = remIndices[b];
        for (let c = b + 1; c < nRem; c++) {
          evalGlobalQuad(l0, ia, ib, remIndices[c]);
        }
      }
    }
  } else {
    for (let a = 0; a < nRem; a++) {
      const ia = remIndices[a];
      for (let b = a + 1; b < nRem; b++) {
        const ib = remIndices[b];
        for (let c = b + 1; c < nRem; c++) {
          const ic = remIndices[c];
          for (let d = c + 1; d < nRem; d++) {
            evalGlobalQuad(ia, ib, ic, remIndices[d]);
          }
        }
      }
    }
  }

  // Stage 2: Two-tier refinement (fast Pass-1 across all 180 shortlisted squads -> full Pass-2 on top/bottom `topN + 8`)
  const pass1Cache = new Map<
    string,
    {
      idx4: [number, number, number, number];
      bestPSlot: number;
      memberIds: string[];
      controlledId: string;
      score: number;
      weaponsArr: WeaponRaw[];
      gearCandsPicked: BakedGearCandidate[];
    }
  >();
  const refinedCache = new Map<string, TeamResult>();

  const runPass1 = (idx4: [number, number, number, number]) => {
    const sorted = [...idx4].sort((a, b) => a - b);
    const key = sorted.join(',');
    const hit = pass1Cache.get(key);
    if (hit) return hit;

    const [i0, i1, i2, i3] = idx4;
    wBuf[0] = defWeaponByIdx[i0];
    wBuf[1] = defWeaponByIdx[i1];
    wBuf[2] = defWeaponByIdx[i2];
    wBuf[3] = defWeaponByIdx[i3];
    wpBuf[0] = defWPotByIdx[i0];
    wpBuf[1] = defWPotByIdx[i1];
    wpBuf[2] = defWPotByIdx[i2];
    wpBuf[3] = defWPotByIdx[i3];

    let bestPSlot = 0;
    let bestPSc = -1;
    for (let pSlot = 0; pSlot < 4; pSlot++) {
      gBuf[0] = pSlot === 0 ? defGearPilotByIdx[i0] : defGearAiByIdx[i0];
      gBuf[1] = pSlot === 1 ? defGearPilotByIdx[i1] : defGearAiByIdx[i1];
      gBuf[2] = pSlot === 2 ? defGearPilotByIdx[i2] : defGearAiByIdx[i2];
      gBuf[3] = pSlot === 3 ? defGearPilotByIdx[i3] : defGearAiByIdx[i3];
      vBuf[0] = pSlot === 0 ? defVecPilotByIdx[i0] : defVecAiByIdx[i0];
      vBuf[1] = pSlot === 1 ? defVecPilotByIdx[i1] : defVecAiByIdx[i1];
      vBuf[2] = pSlot === 2 ? defVecPilotByIdx[i2] : defVecAiByIdx[i2];
      vBuf[3] = pSlot === 3 ? defVecPilotByIdx[i3] : defVecAiByIdx[i3];
      const sc = evaluateTeamByIndices(
        pSlot,
        i0,
        i1,
        i2,
        i3,
        wBuf,
        wpBuf,
        gBuf,
        vBuf,
        settings,
        precomputedKits,
        false
      );
      if (sc > bestPSc) {
        bestPSc = sc;
        bestPSlot = pSlot;
      }
    }

    const memberIds = [
      GAME_DATA.operators[i0].id,
      GAME_DATA.operators[i1].id,
      GAME_DATA.operators[i2].id,
      GAME_DATA.operators[i3].id,
    ];
    const controlledId = memberIds[bestPSlot];
    const p1 = optimizeTeamLoadoutsInternal(
      controlledId,
      memberIds,
      settings,
      precomputedKits,
      1,
      undefined,
      undefined,
      true
    );
    const entry = {
      idx4,
      bestPSlot,
      memberIds,
      controlledId,
      score: p1.score,
      weaponsArr: p1.weaponsArr,
      gearCandsPicked: p1.gearCandsPicked,
    };
    pass1Cache.set(key, entry);
    return entry;
  };

  const refineQuad = (idx4: [number, number, number, number]): TeamResult => {
    const sorted = [...idx4].sort((a, b) => a - b);
    const key = sorted.join(',');
    const hit = refinedCache.get(key);
    if (hit) return hit;

    const p1 = runPass1(idx4);
    const [i0, i1, i2, i3] = p1.idx4;
    const p2 = optimizeTeamLoadoutsInternal(
      p1.controlledId,
      p1.memberIds,
      settings,
      precomputedKits,
      1,
      undefined,
      { weaponsArr: p1.weaponsArr, gearCandsPicked: p1.gearCandsPicked }
    );
    const fullTeam = evaluateTeamByIndices(
      p1.bestPSlot,
      i0,
      i1,
      i2,
      i3,
      p2.weaponsArr,
      p2.wPotsArr,
      p2.gearCandsPicked.map((c) => c.loadout),
      p2.gearCandsPicked.map((c) => c.gearStats),
      settings,
      precomputedKits,
      true
    );
    refinedCache.set(key, fullTeam);
    return fullTeam;
  };

  const pass2Cap = Math.max(20, topN + 6);

  // Refine Best Overall (fast Pass-1 on all 180 -> full Pass-2 on top `pass2Cap`)
  const bestRaw: Array<[number, number, number, number]> = [];
  for (let t = 0; t < bestCount; t++) {
    bestRaw.push([bestI0[t], bestI1[t], bestI2[t], bestI3[t]]);
  }
  const bestPass1 = bestRaw.map(runPass1).sort((a, b) => b.score - a.score);
  const bestTeams = bestPass1
    .slice(0, pass2Cap)
    .map((p) => refineQuad(p.idx4))
    .sort((a, b) => b.totalDps - a.totalDps)
    .slice(0, topN);

  // Refine Worst Overall (fast Pass-1 on all 180 -> full Pass-2 on bottom `pass2Cap`)
  const worstRaw: Array<[number, number, number, number]> = [];
  for (let t = 0; t < worstCount; t++) {
    worstRaw.push([worstI0[t], worstI1[t], worstI2[t], worstI3[t]]);
  }
  const worstPass1 = worstRaw.map(runPass1).sort((a, b) => a.score - b.score);
  const worstTeams = worstPass1
    .slice(0, pass2Cap)
    .map((p) => refineQuad(p.idx4))
    .sort((a, b) => a.totalDps - b.totalDps)
    .slice(0, topN);

  // Refine Best Unique Pilots (top `topN` pilots by Stage-1 score)
  const bestPilotCands: Array<{ sc: number; quad: [number, number, number, number] }> = [];
  const worstPilotCands: Array<{ sc: number; quad: [number, number, number, number] }> = [];
  for (let p = 0; p < numOps; p++) {
    if (bestByPilotScore[p] > 0) {
      const off = p * 4;
      bestPilotCands.push({
        sc: bestByPilotScore[p],
        quad: [
          bestByPilotQuads[off],
          bestByPilotQuads[off + 1],
          bestByPilotQuads[off + 2],
          bestByPilotQuads[off + 3],
        ],
      });
    }
    if (worstByPilotScore[p] < Infinity) {
      const off = p * 4;
      worstPilotCands.push({
        sc: worstByPilotScore[p],
        quad: [
          worstByPilotQuads[off],
          worstByPilotQuads[off + 1],
          worstByPilotQuads[off + 2],
          worstByPilotQuads[off + 3],
        ],
      });
    }
  }
  bestPilotCands.sort((a, b) => b.sc - a.sc);
  worstPilotCands.sort((a, b) => a.sc - b.sc);

  const seenBestPilots = new Set<string>();
  const bestUniquePilots: TeamResult[] = [];
  for (const cand of bestPilotCands.slice(0, topN + 6)) {
    const team = refineQuad(cand.quad);
    if (!seenBestPilots.has(team.controlledId)) {
      seenBestPilots.add(team.controlledId);
      bestUniquePilots.push(team);
    }
  }
  bestUniquePilots.sort((a, b) => b.totalDps - a.totalDps);

  const seenWorstPilots = new Set<string>();
  const worstUniquePilots: TeamResult[] = [];
  for (const cand of worstPilotCands.slice(0, topN + 6)) {
    const team = refineQuad(cand.quad);
    if (!seenWorstPilots.has(team.controlledId)) {
      seenWorstPilots.add(team.controlledId);
      worstUniquePilots.push(team);
    }
  }
  worstUniquePilots.sort((a, b) => a.totalDps - b.totalDps);

  return {
    bestTeams,
    worstTeams,
    bestUniquePilots: bestUniquePilots.slice(0, topN),
    worstUniquePilots: worstUniquePilots.slice(0, topN),
    evaluatedSquads,
    evaluatedCount,
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
  };
}

/**
 * Exhaustively scans all C(35,3) = 6,545 teammate trios containing `pilotId` under pure global
 * settings, returning both the Top-N Best and Bottom-N Worst Stage-2 optimized teams.
 * - `mode === 'any'`: operator can be Pilot OR AI (auto-selects highest-DPS Pilot per squad)
 * - `mode === 'pilot'`: locks `pilotId` as controlled on-field Pilot
 */
export function findPilotExtremeTeams(
  pilotId: string,
  settings: OptimizerSettings,
  topN = 15,
  mode: 'any' | 'pilot' = 'any'
): GlobalExtremeTeamsResult {
  const t0 = performance.now();
  const pilotIdx = OP_INDEX_BY_ID.get(pilotId);
  if (pilotIdx === undefined) {
    return {
      bestTeams: [],
      worstTeams: [],
      bestUniquePilots: [],
      worstUniquePilots: [],
      evaluatedSquads: 0,
      evaluatedCount: 0,
      elapsedMs: 0,
    };
  }

  ensureEngineTypeFeedbackWarmed(settings);

  const numOps = GAME_DATA.operators.length;
  const mateIndices: number[] = [];
  for (let i = 0; i < numOps; i++) {
    if (i !== pilotIdx) mateIndices.push(i);
  }

  const precomputedKits = precomputeAdjustedKits(settings);
  const defWeaponByIdx: WeaponRaw[] = new Array(numOps);
  const defWPotByIdx: number[] = new Array(numOps);
  const defGearPilotByIdx: GearLoadout[] = new Array(numOps);
  const defVecPilotByIdx: GearStatVector[] = new Array(numOps);
  const defGearAiByIdx: GearLoadout[] = new Array(numOps);
  const defVecAiByIdx: GearStatVector[] = new Array(numOps);

  for (let idx = 0; idx < numOps; idx++) {
    const op = GAME_DATA.operators[idx];
    const dPilot = getDefaultLoadout(op, settings, true);
    const dAi = getDefaultLoadout(op, settings, false);
    defWeaponByIdx[idx] = dPilot.weapon;
    defWPotByIdx[idx] = resolveWeaponPotential(dPilot.weapon.id, settings);
    defGearPilotByIdx[idx] = dPilot.gear;
    defVecPilotByIdx[idx] = dPilot.gearStats;
    defGearAiByIdx[idx] = dAi.gear;
    defVecAiByIdx[idx] = dAi.gearStats;
  }

  const cap = Math.max(40, topN * 3);
  const bestScores = new Float64Array(cap);
  const bestPSlots = new Int32Array(cap);
  const bestI1 = new Int32Array(cap);
  const bestI2 = new Int32Array(cap);
  const bestI3 = new Int32Array(cap);
  let bestCount = 0;
  let minOfBest = -1;
  let minOfBestPos = 0;

  const worstScores = new Float64Array(cap);
  const worstPSlots = new Int32Array(cap);
  const worstI1 = new Int32Array(cap);
  const worstI2 = new Int32Array(cap);
  const worstI3 = new Int32Array(cap);
  let worstCount = 0;
  let maxOfWorst = Infinity;
  let maxOfWorstPos = 0;

  const wBuf: WeaponRaw[] = [defWeaponByIdx[pilotIdx], defWeaponByIdx[0], defWeaponByIdx[0], defWeaponByIdx[0]];
  const wpBuf: number[] = [defWPotByIdx[pilotIdx], 0, 0, 0];
  const gBuf: GearLoadout[] = [defGearPilotByIdx[pilotIdx], defGearAiByIdx[0], defGearAiByIdx[0], defGearAiByIdx[0]];
  const vBuf: GearStatVector[] = [defVecPilotByIdx[pilotIdx], defVecAiByIdx[0], defVecAiByIdx[0], defVecAiByIdx[0]];

  let evaluatedSquads = 0;
  let evaluatedCount = 0;
  const mLen = mateIndices.length;
  const maxSlot = mode === 'any' ? 4 : 1;

  for (let a = 0; a < mLen - 2; a++) {
    const i1 = mateIndices[a];
    wBuf[1] = defWeaponByIdx[i1];
    wpBuf[1] = defWPotByIdx[i1];
    for (let b = a + 1; b < mLen - 1; b++) {
      const i2 = mateIndices[b];
      wBuf[2] = defWeaponByIdx[i2];
      wpBuf[2] = defWPotByIdx[i2];
      for (let c = b + 1; c < mLen; c++) {
        const i3 = mateIndices[c];
        wBuf[3] = defWeaponByIdx[i3];
        wpBuf[3] = defWPotByIdx[i3];

        evaluatedSquads++;
        let bestPSc = -1;
        let bestPSlot = 0;

        for (let pSlot = 0; pSlot < maxSlot; pSlot++) {
          evaluatedCount++;
          gBuf[0] = pSlot === 0 ? defGearPilotByIdx[pilotIdx] : defGearAiByIdx[pilotIdx];
          gBuf[1] = pSlot === 1 ? defGearPilotByIdx[i1] : defGearAiByIdx[i1];
          gBuf[2] = pSlot === 2 ? defGearPilotByIdx[i2] : defGearAiByIdx[i2];
          gBuf[3] = pSlot === 3 ? defGearPilotByIdx[i3] : defGearAiByIdx[i3];
          vBuf[0] = pSlot === 0 ? defVecPilotByIdx[pilotIdx] : defVecAiByIdx[pilotIdx];
          vBuf[1] = pSlot === 1 ? defVecPilotByIdx[i1] : defVecAiByIdx[i1];
          vBuf[2] = pSlot === 2 ? defVecPilotByIdx[i2] : defVecAiByIdx[i2];
          vBuf[3] = pSlot === 3 ? defVecPilotByIdx[i3] : defVecAiByIdx[i3];

          const s = evaluateTeamByIndices(
            pSlot,
            pilotIdx,
            i1,
            i2,
            i3,
            wBuf,
            wpBuf,
            gBuf,
            vBuf,
            settings,
            precomputedKits,
            false
          );
          if (s > bestPSc) {
            bestPSc = s;
            bestPSlot = pSlot;
          }
        }

        const sc = bestPSc;

        if (bestCount < cap) {
          const pos = bestCount++;
          bestScores[pos] = sc;
          bestPSlots[pos] = bestPSlot;
          bestI1[pos] = i1;
          bestI2[pos] = i2;
          bestI3[pos] = i3;
          if (bestCount === cap) {
            minOfBest = bestScores[0];
            minOfBestPos = 0;
            for (let t = 1; t < cap; t++) {
              if (bestScores[t] < minOfBest) {
                minOfBest = bestScores[t];
                minOfBestPos = t;
              }
            }
          }
        } else if (sc > minOfBest) {
          bestScores[minOfBestPos] = sc;
          bestPSlots[minOfBestPos] = bestPSlot;
          bestI1[minOfBestPos] = i1;
          bestI2[minOfBestPos] = i2;
          bestI3[minOfBestPos] = i3;
          minOfBest = bestScores[0];
          minOfBestPos = 0;
          for (let t = 1; t < cap; t++) {
            if (bestScores[t] < minOfBest) {
              minOfBest = bestScores[t];
              minOfBestPos = t;
            }
          }
        }

        if (worstCount < cap) {
          const pos = worstCount++;
          worstScores[pos] = sc;
          worstPSlots[pos] = bestPSlot;
          worstI1[pos] = i1;
          worstI2[pos] = i2;
          worstI3[pos] = i3;
          if (worstCount === cap) {
            maxOfWorst = worstScores[0];
            maxOfWorstPos = 0;
            for (let t = 1; t < cap; t++) {
              if (worstScores[t] > maxOfWorst) {
                maxOfWorst = worstScores[t];
                maxOfWorstPos = t;
              }
            }
          }
        } else if (sc < maxOfWorst) {
          worstScores[maxOfWorstPos] = sc;
          worstPSlots[maxOfWorstPos] = bestPSlot;
          worstI1[maxOfWorstPos] = i1;
          worstI2[maxOfWorstPos] = i2;
          worstI3[maxOfWorstPos] = i3;
          maxOfWorst = worstScores[0];
          maxOfWorstPos = 0;
          for (let t = 1; t < cap; t++) {
            if (worstScores[t] > maxOfWorst) {
              maxOfWorst = worstScores[t];
              maxOfWorstPos = t;
            }
          }
        }
      }
    }
  }

  const refineTrio = (pSlot: number, i1: number, i2: number, i3: number): TeamResult => {
    const memberIds = [
      pilotId,
      GAME_DATA.operators[i1].id,
      GAME_DATA.operators[i2].id,
      GAME_DATA.operators[i3].id,
    ];
    if (mode === 'pilot') {
      return optimizeTeamLoadouts(pilotId, memberIds, settings);
    }
    // In 'any' mode, refine the Stage-1 winning pilot and verify against all 4 pilots for exactness
    let best = optimizeTeamLoadouts(memberIds[pSlot], memberIds, settings);
    for (let s = 0; s < 4; s++) {
      if (s === pSlot) continue;
      const alt = optimizeTeamLoadouts(memberIds[s], memberIds, settings);
      if (alt.totalDps > best.totalDps) best = alt;
    }
    return best;
  };

  const bestPass1: Array<{ pSlot: number; i1: number; i2: number; i3: number; sc: number }> = [];
  for (let k = 0; k < bestCount; k++) {
    bestPass1.push({ pSlot: bestPSlots[k], i1: bestI1[k], i2: bestI2[k], i3: bestI3[k], sc: bestScores[k] });
  }
  bestPass1.sort((a, b) => b.sc - a.sc);
  const bestTeams = bestPass1
    .slice(0, Math.min(bestPass1.length, topN + 12))
    .map((c) => refineTrio(c.pSlot, c.i1, c.i2, c.i3))
    .sort((a, b) => b.totalDps - a.totalDps)
    .slice(0, topN);

  const worstPass1: Array<{ pSlot: number; i1: number; i2: number; i3: number; sc: number }> = [];
  for (let k = 0; k < worstCount; k++) {
    worstPass1.push({ pSlot: worstPSlots[k], i1: worstI1[k], i2: worstI2[k], i3: worstI3[k], sc: worstScores[k] });
  }
  worstPass1.sort((a, b) => a.sc - b.sc);
  const worstTeams = worstPass1
    .slice(0, Math.min(worstPass1.length, topN + 12))
    .map((c) => refineTrio(c.pSlot, c.i1, c.i2, c.i3))
    .sort((a, b) => a.totalDps - b.totalDps)
    .slice(0, topN);

  return {
    bestTeams,
    worstTeams,
    bestUniquePilots: bestTeams.slice(0, 1),
    worstUniquePilots: worstTeams.slice(0, 1),
    evaluatedSquads,
    evaluatedCount,
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
  };
}

export function evaluateBaselineSquad(
  baseline: BaselineSquad,
  settings: OptimizerSettings
): BaselineEvalResult | null {
  const uniqueIds = [baseline.controlledId, ...baseline.teammateIds].filter(
    (id, idx, arr) => id && OPERATORS_BY_ID.has(id) && arr.indexOf(id) === idx
  );
  if (uniqueIds.length !== 4) return null;

  const sameTeamOptimized = optimizeTeamLoadouts(baseline.controlledId, uniqueIds, settings);

  const mergedWeapons: Record<string, string> = { ...(baseline.customWeapons || {}) };
  const mergedGear: Record<string, CustomGearOverride> = { ...(baseline.customGear || {}) };

  if (settings.operatorInvestments) {
    for (const opId of uniqueIds) {
      const inv = settings.operatorInvestments[opId];
      if (!inv) continue;
      if (!mergedWeapons[opId] && inv.equippedWeaponId && WEAPONS_BY_ID.has(inv.equippedWeaponId)) {
        mergedWeapons[opId] = inv.equippedWeaponId;
      }
      if (
        !mergedGear[opId] &&
        inv.equippedGear &&
        (inv.equippedGear.bodyId ||
          inv.equippedGear.glovesId ||
          inv.equippedGear.kit1Id ||
          inv.equippedGear.kit2Id)
      ) {
        mergedGear[opId] = { ...inv.equippedGear };
      }
    }
  }

  const hasCustomWeapon = Object.entries(mergedWeapons).some(
    ([opId, wId]) => uniqueIds.includes(opId) && Boolean(wId && WEAPONS_BY_ID.has(wId))
  );
  const hasCustomGear = Object.entries(mergedGear).some(
    ([opId, g]) =>
      uniqueIds.includes(opId) &&
      Boolean(g && (g.bodyId || g.glovesId || g.kit1Id || g.kit2Id))
  );

  const currentAsIs =
    hasCustomWeapon || hasCustomGear
      ? optimizeTeamLoadouts(baseline.controlledId, uniqueIds, settings, {
          weapons: mergedWeapons,
          gear: mergedGear,
        })
      : sameTeamOptimized;

  return { currentAsIs, sameTeamOptimized };
}

/**
 * Evaluates a specific 4-operator squad completely maxed out (Lv90, Skill 12, Max Essence 6/6/3,
 * Max Artifice 3/3, BiS Weapons & 3+1 T4 Gear) at either the player's potentials, All P0, or All P5 Max.
 * Also checks whether switching Pilot within the exact same 4 operators yields a higher ceiling.
 */
export function evaluateSquadMaxed(
  controlledId: string,
  teammateIds: string[],
  baseSettings: OptimizerSettings,
  potMode: 'mine' | 'all_p0' | 'all_p5'
): { team: TeamResult; bestAltPilotTeam: TeamResult | null; maxedSettings: OptimizerSettings } | null {
  const uniqueIds = [controlledId, ...teammateIds].filter(
    (id, idx, arr) => id && OPERATORS_BY_ID.has(id) && arr.indexOf(id) === idx
  );
  if (uniqueIds.length !== 4) return null;

  const maxedSettings: OptimizerSettings = {
    ...baseSettings,
    rosterMode: 'all',
    weaponMode: 'all',
    potentialMode: potMode,
    weaponInvestment: potMode === 'all_p5' ? 'p5_essence' : 'p0_essence',
    weaponHasEssence: true,
    gearArtifice: 'max',
    levelPreset: 'lv90',
    useAccountInvestment: false,
    uniqueSixStarWeapons: true,
  };

  const team = optimizeTeamLoadouts(controlledId, uniqueIds, maxedSettings);
  let bestAltPilotTeam: TeamResult | null = null;
  for (const candPilotId of uniqueIds) {
    if (candPilotId === controlledId) continue;
    const alt = optimizeTeamLoadouts(candPilotId, uniqueIds, maxedSettings);
    if (alt.totalDps > (bestAltPilotTeam ? bestAltPilotTeam.totalDps : team.totalDps) + 1) {
      bestAltPilotTeam = alt;
    }
  }

  return { team, bestAltPilotTeam, maxedSettings };
}

export function computeMemberAlternatives(
  team: TeamResult,
  memberId: string,
  settings: OptimizerSettings
): MemberAlternatives {
  const memberIdx = team.members.findIndex((m) => m.operator.id === memberId);
  if (memberIdx === -1) {
    return { memberId, weapons: [], gearSuits: [] };
  }

  const targetMember = team.members[memberIdx];
  const baseTeamDps = Math.max(1, team.totalDps);
  const basePersonalDps = Math.max(1, targetMember.dps.total);
  const precomputedKits = precomputeAdjustedKits(settings);

  const baseWeapons = team.members.map((m) => m.weapon);
  const baseWPots = baseWeapons.map((w) => resolveWeaponPotential(w.id, settings));
  const baseGear = team.members.map((m) => m.gear);
  const baseVecs = baseGear.map((g, idx) =>
    getBakedGearStatsForOp(team.memberIds[idx], g, settings)
  );
  const opIndices = team.memberIds.map((id) => OP_INDEX_BY_ID.get(id)!);
  const pilotIdx = team.memberIds.indexOf(team.controlledId);

  const evalPersonalAndTeam = (
    wArr: WeaponRaw[],
    wpArr: number[],
    gArr: GearLoadout[],
    vArr: GearStatVector[]
  ) => {
    const total = evaluateTeamByIndices(
      pilotIdx >= 0 ? pilotIdx : 0,
      opIndices[0],
      opIndices[1],
      opIndices[2],
      opIndices[3],
      wArr,
      wpArr,
      gArr,
      vArr,
      settings,
      precomputedKits,
      false
    );
    const personal =
      (S_BASIC_30[memberIdx] +
        S_BATTLE_30[memberIdx] +
        S_COMBO_30[memberIdx] +
        S_ULT_30[memberIdx] +
        S_REACT_30[memberIdx]) /
      CYCLE_SEC;
    return { total, personal };
  };

  const eligibleWeapons = getEligibleWeapons(targetMember.operator, settings);
  const allWeaponAlts: WeaponAlternative[] = [];
  const testWeapons = [...baseWeapons];
  const testWPots = [...baseWPots];

  for (const w of eligibleWeapons) {
    if (w.id === targetMember.weapon.id) continue;
    const cap = maxCopiesForWeapon(w, settings);
    let usedByOthers = 0;
    for (let j = 0; j < 4; j++) {
      if (j !== memberIdx && baseWeapons[j].id === w.id) usedByOthers++;
    }
    if (usedByOthers >= cap) continue;

    const wPot = resolveWeaponPotential(w.id, settings);
    testWeapons[memberIdx] = w;
    testWPots[memberIdx] = wPot;
    const { total, personal } = evalPersonalAndTeam(testWeapons, testWPots, baseGear, baseVecs);
    allWeaponAlts.push({
      weapon: w,
      weaponPotential: wPot,
      totalTeamDps: total,
      personalDps: personal,
      teamDpsDeltaPct: (total - baseTeamDps) / baseTeamDps,
      personalDpsDeltaPct: (personal - basePersonalDps) / basePersonalDps,
      isBudgetChoice: false,
    });
  }

  allWeaponAlts.sort((a, b) => b.totalTeamDps - a.totalTeamDps);
  const bestBudget = allWeaponAlts.find((a) => a.weapon.rarity <= 5);
  let topWeapons = allWeaponAlts.slice(0, 3);
  if (bestBudget) {
    bestBudget.isBudgetChoice = true;
    if (topWeapons.length === 3 && !topWeapons.some((x) => x.weapon.rarity <= 5)) {
      topWeapons = [topWeapons[0], topWeapons[1], bestBudget];
    }
  }

  const allCands = getBakedGearCandidates(
    targetMember.operator,
    settings.gearArtifice,
    targetMember.isControlled,
    true
  );
  const currentSuitKey = targetMember.gear.activeSuit?.id ?? '__flex__';
  const bestBySuitKey = new Map<string, GearSuitAlternative>();
  const testGear = [...baseGear];
  const testVecs = [...baseVecs];

  for (const cand of allCands) {
    const suitKey = cand.loadout.activeSuit?.id ?? '__flex__';
    if (suitKey === currentSuitKey) continue;

    testGear[memberIdx] = cand.loadout;
    testVecs[memberIdx] = settings.useAccountInvestment
      ? getBakedGearStatsForOp(memberId, cand.loadout, settings)
      : cand.gearStats;
    const { total, personal } = evalPersonalAndTeam(baseWeapons, baseWPots, testGear, testVecs);
    const prev = bestBySuitKey.get(suitKey);
    if (!prev || total > prev.totalTeamDps) {
      bestBySuitKey.set(suitKey, {
        suit: cand.loadout.activeSuit,
        gear: cand.loadout,
        totalTeamDps: total,
        personalDps: personal,
        teamDpsDeltaPct: (total - baseTeamDps) / baseTeamDps,
        personalDpsDeltaPct: (personal - basePersonalDps) / basePersonalDps,
      });
    }
  }

  const topGearSuits = [...bestBySuitKey.values()]
    .sort((a, b) => b.totalTeamDps - a.totalTeamDps)
    .slice(0, 3);

  return {
    memberId,
    weapons: topWeapons,
    gearSuits: topGearSuits,
  };
}

function describeBattleSkillRole(m: MemberResult): string {
  const skName = m.operator.skills.battle?.name || 'Battle Skill';
  const b = m.kit.battle;
  const cons = b.consumes ?? [];
  const cond = b.bonusCondition ?? [];
  const hasTeamBuff = (b.buffs ?? []).some((bf) => bf.target !== 'self');
  const spRefundNote = b.spReturn >= 20 ? `, +${b.spReturn} SP refund` : '';

  if (m.operator.id === 'chr_0016_laevat') {
    return `${m.operator.name}'s ${skName} at 4 Melting Flame stacks (triggers Combustion + 100 Ult Energy)`;
  }
  if (m.operator.id === 'chr_0030_zhuangfy') {
    return `${m.operator.name}'s ${skName} while Electrification is active (consumes Electrification for extra Sunderblades + self Electric Amp)`;
  }
  if (m.operator.id === 'chr_0007_ikut') {
    return `${m.operator.name}'s ${skName} while Electrification is active (consumes Electrification for bonus DMG, +40 SP refund & team Electric DMG%)`;
  }
  if (m.operator.id === 'chr_0037_minghe') {
    return `${m.operator.name}'s ${skName} after Electric Infliction is applied (triggers Electrification + All Susceptibility & team Arts Intensity)`;
  }
  if (m.operator.id === 'chr_0025_ardelia') {
    return `${m.operator.name}'s ${skName} after her Combo applies Corrosion (consumes Corrosion for Physical & Arts Susceptibility)`;
  }
  if (m.operator.id === 'chr_0017_yvonne') {
    return `${m.operator.name}'s ${skName} on Cryo/Nature Infliction (consumes it into Solidification)`;
  }
  if (m.operator.id === 'chr_0034_typhoea') {
    return `${m.operator.name}'s ${skName} on Nature Infliction (enters Hovering for Nature Burst Power Shots${spRefundNote})`;
  }
  if (m.operator.id === 'chr_0006_wolfgd') {
    return `${m.operator.name}'s ${skName} while Combustion or Electrification is active (consumes reaction for bonus burst)`;
  }
  if (m.operator.id === 'chr_0003_endminf') {
    return `${m.operator.name}'s ${skName} on Originium Crystal / Vulnerability stacks (Crush cash-out)`;
  }
  if (m.operator.id === 'chr_0029_pograni') {
    return `${m.operator.name}'s ${skName} at 3–4 Vulnerability stacks (Breach cash-out, +25 SP & Physical Susceptibility)`;
  }
  if (m.operator.id === 'chr_0031_mifu') {
    return `${m.operator.name}'s ${skName} (50 SP Crush cash-out at 3–4 Vulnerability stacks)`;
  }
  if (b.spCost <= 50 && hasTeamBuff) {
    const rawLabel = b.buffs?.find((bf) => bf.target !== 'self')?.label || 'team buff';
    const cleanLabel = rawLabel.replace(/\s*\(([^)]+)\)/g, ' — $1');
    return `${m.operator.name}'s ${skName} (${b.spCost} SP, ${cleanLabel})`;
  }
  if (cons.includes('vulnerability')) {
    return `${m.operator.name}'s ${skName} at 3–4 Vulnerability stacks (Crush/Breach cash-out${spRefundNote})`;
  }
  if (cons.includes('electrification') || cond.includes('electrification')) {
    return `${m.operator.name}'s ${skName} while Electrification is active${spRefundNote ? ` (${spRefundNote.slice(2)})` : ''}`;
  }
  if (cons.includes('cryo_inflict')) {
    return `${m.operator.name}'s ${skName} on Cryo Infliction (triggers Solidification${spRefundNote})`;
  }
  if (hasTeamBuff && b.inflicts.some((t) => t === 'lift' || t === 'knockdown' || t === 'vulnerability')) {
    return `${m.operator.name}'s ${skName} (stacks Vulnerability & team debuff)`;
  }
  if (hasTeamBuff && b.inflicts.some((t) => t.endsWith('_inflict'))) {
    return `${m.operator.name}'s ${skName} (seeds ${b.element} Infliction + team debuff${spRefundNote})`;
  }
  if (hasTeamBuff) {
    const buffTag = b.buffs?.find((bf) => bf.target !== 'self')?.label || 'team buff/debuff';
    return `${m.operator.name}'s ${skName} (${buffTag})`;
  }
  if (b.inflicts.some((t) => t === 'lift' || t === 'knockdown' || t === 'vulnerability')) {
    return `${m.operator.name}'s ${skName} (stacks Vulnerability${spRefundNote})`;
  }
  if (b.inflicts.some((t) => t.endsWith('_inflict'))) {
    return `${m.operator.name}'s ${skName} (seeds ${b.element} Infliction${spRefundNote})`;
  }
  return `${m.operator.name}'s ${skName}`;
}

function describeShortTriggerCondition(trigger: string): string | null {
  switch (trigger) {
    case 'controlled_final_strike_on_electric':
      return 'when Electric Infliction is up';
    case 'controlled_final_strike_on_phys_debuff':
      return 'on Vulnerability/Physical debuffed enemies';
    case 'controlled_final_strike_on_solidification':
      return 'on Solidified targets';
    case 'controlled_final_strike_on_clean':
      return 'on clean targets without Arts/Vulnerability — applies Corrosion';
    default:
      return null;
  }
}

function isPureSetupSkill(m: MemberResult): boolean {
  const b = m.kit.battle;
  const cons = b.consumes ?? [];
  const hasTeamBuff = (b.buffs ?? []).some((bf) => bf.target !== 'self');
  // Pure low-SP stances/buffs, team debuffs (except pure SP-dumping consumers), or non-consuming infliction/vuln seeders
  if (b.spCost <= 50 && hasTeamBuff) return true;
  if (cons.length === 0) {
    if (hasTeamBuff) return true;
    if (
      b.inflicts.some(
        (t) =>
          t.endsWith('_inflict') ||
          t === 'lift' ||
          t === 'knockdown' ||
          t === 'vulnerability' ||
          t === 'susceptibility' ||
          t === 'amp'
      )
    ) {
      return true;
    }
  }
  // Enabler consumers whose primary role is applying a major team Susceptibility debuff (Ardelia, Argent Flow)
  if (m.operator.id === 'chr_0025_ardelia' || m.operator.id === 'chr_0037_minghe') return true;
  return false;
}

export function generateRotationGuide(team: TeamResult): RotationStep[] {
  const pilot = team.members.find((m) => m.isControlled) || team.members[0];
  const pilotOp = pilot.operator;

  // ── STEP 1: PILOT BASIC LOOP & FINAL STRIKE TRIGGERS ──
  const fsAllies = team.members.filter(
    (m) => m.comboTriggered && m.kit.combo.trigger.startsWith('controlled_final_strike')
  );
  const uncondFs = fsAllies.filter((m) => m.kit.combo.trigger === 'controlled_final_strike');
  const condFs = fsAllies.filter((m) => m.kit.combo.trigger !== 'controlled_final_strike');

  const fsHookParts: string[] = [];
  if (uncondFs.length > 0) {
    const names = uncondFs
      .map((m) => {
        const applied = m.kit.combo.inflicts.includes('electrification')
          ? ' (applies Electrification)'
          : m.kit.combo.inflicts.includes('susceptibility')
            ? ' (applies Susceptibility)'
            : '';
        return `${m.operator.name}'s Combo QTE${applied}`;
      })
      .join(' & ');
    fsHookParts.push(`trigger ${names}`);
  }
  if (condFs.length > 0) {
    const condNotes = condFs.map((m) => {
      const condText = describeShortTriggerCondition(m.kit.combo.trigger);
      return `${m.operator.name}'s Combo QTE${condText ? ` (${condText})` : ''}`;
    });
    fsHookParts.push(`proc ${condNotes.join(' & ')}`);
  }
  if (pilotOp.id === 'chr_0016_laevat') {
    fsHookParts.push('absorb Heat Inflictions into Melting Flame stacks');
  }

  const step1: RotationStep = {
    step: 1,
    phase: 'pilot_loop',
    title: `Pilot Basic Loop — ${pilotOp.name}`,
    instruction: `Stay on ${pilotOp.name} (zero-swap) and complete full ${pilotOp.basicChain.hits}-hit Basic chains (+${pilotOp.basicChain.finalStrikeSp} SP & ${pilotOp.basicChain.finalStrikeStagger} Stagger per Final Strike)${
      fsHookParts.length > 0 ? ` to ${fsHookParts.join(' and ')}` : ''
    }.`,
    operatorsInvolved: [...new Set([pilotOp.name, ...fsAllies.map((m) => m.operator.name)])],
  };

  // ── STEP 2 & 3: SEPARATE SETUP/ENABLER SKILLS FROM SP-DUMP / REACTION CONSUMERS ──
  const activeBsMembers = team.members
    .filter((m) => m.castsPer30s.battle >= 0.7)
    .sort((a, b) => {
      const aCons = (a.kit.battle.consumes?.length ?? 0) > 0 && !isPureSetupSkill(a) ? 1 : 0;
      const bCons = (b.kit.battle.consumes?.length ?? 0) > 0 && !isPureSetupSkill(b) ? 1 : 0;
      if (aCons !== bCons) return bCons - aCons;
      const aScore = a.dps.battle + a.castsPer30s.battle * (a.isControlled ? 600 : 250);
      const bScore = b.dps.battle + b.castsPer30s.battle * (b.isControlled ? 600 : 250);
      return bScore - aScore;
    });

  const primaryDumper = activeBsMembers[0] || pilot;

  const setupOps = team.members
    .filter(
      (m) =>
        m.operator.id !== primaryDumper.operator.id &&
        m.castsPer30s.battle >= 0.7 &&
        isPureSetupSkill(m)
    )
    .sort((a, b) => {
      // Stances & cheap team buffs first, then infliction/vulnerability seeders, then debuff consumers
      const aRank = a.kit.battle.spCost <= 50 ? 0 : (a.kit.battle.consumes?.length ?? 0) === 0 ? 1 : 2;
      const bRank = b.kit.battle.spCost <= 50 ? 0 : (b.kit.battle.consumes?.length ?? 0) === 0 ? 1 : 2;
      return aRank - bRank;
    });

  const step2: RotationStep = {
    step: 2,
    phase: 'setup_bs',
    title: 'Setup & Enabler Battle Skills',
    instruction:
      setupOps.length > 0
        ? `Keep ${setupOps.map((m) => describeBattleSkillRole(m)).join(', then ')} active before cashing out SP.`
        : `Use off-field Combo QTEs and Ultimates to seed reactions before spending SP.`,
    operatorsInvolved: setupOps.map((m) => m.operator.name),
  };

  const secondaryDumpers = activeBsMembers.filter(
    (m) =>
      m.operator.id !== primaryDumper.operator.id &&
      !setupOps.some((s) => s.operator.id === m.operator.id) &&
      m.castsPer30s.battle >= 1.0
  );

  const primaryDesc = `${describeBattleSkillRole(primaryDumper)} (~${primaryDumper.castsPer30s.battle}×/30s)`;
  const secondaryDesc =
    secondaryDumpers.length > 0
      ? `, weaving ${secondaryDumpers
          .slice(0, 2)
          .map((m) => `${describeBattleSkillRole(m)} (~${m.castsPer30s.battle}×/30s)`)
          .join(' and ')} when windows & SP allow`
      : '';

  const step3: RotationStep = {
    step: 3,
    phase: 'sp_dump',
    title: `SP Spend & Reaction Cash-Out — ${primaryDumper.operator.name}`,
    instruction: `Prioritize ${primaryDesc}${secondaryDesc}.`,
    operatorsInvolved: [
      primaryDumper.operator.name,
      ...secondaryDumpers.slice(0, 2).map((m) => m.operator.name),
    ],
  };

  // ── STEP 4: COMBO QTES & ACCURATE ULTIMATE SEQUENCE ──
  const activeCombos = team.members.filter((m) => m.comboTriggered);
  const spComboNames = activeCombos
    .filter((m) => m.kit.combo.spReturn > 0)
    .map((m) => m.operator.name);

  // Only classify as Setup/Buff/Team-Battery Ult if it actually buffs teammates, debuffs enemies,
  // or restores team SP (`sp_recover`) — NEVER a personal pilotBonusMult carry mode!
  const setupUlts = team.members.filter((m) => {
    if (m.castsPer30s.ultimate < 0.4) return false;
    const u = m.kit.ultimate;
    const hasTeamOrEnemyBuff = (u.buffs ?? []).some((b) => b.target !== 'self');
    const isTeamSpBattery = u.inflicts.includes('sp_recover') && !u.pilotBonusMult;
    return hasTeamOrEnemyBuff || isTeamSpBattery;
  });

  const carryUlts = team.members
    .filter((m) => {
      if (m.castsPer30s.ultimate < 0.4 || setupUlts.includes(m)) return false;
      const u = m.kit.ultimate;
      const isPureSustainUlt =
        m.dps.ultimate < 400 &&
        (u.inflicts.includes('heal') || u.inflicts.includes('shield'));
      return !isPureSustainUlt;
    })
    .sort((a, b) => b.dps.ultimate - a.dps.ultimate);

  const ultParts: string[] = [];
  if (setupUlts.length > 0) {
    const setupLabels = setupUlts.map((m) => {
      const u = m.kit.ultimate;
      const hasTeamBuff = (u.buffs ?? []).some((b) => b.target !== 'self');
      const hasSp = u.inflicts.includes('sp_recover');
      const tag =
        hasTeamBuff && hasSp
          ? 'buffs + SP'
          : hasTeamBuff
            ? 'team Amp/debuff'
            : 'team SP';
      return `${m.operator.name} Ult (${tag})`;
    });
    ultParts.push(`pop ${setupLabels.join(' → ')} first`);
  }
  if (carryUlts.length > 0) {
    const carryLabels = carryUlts.slice(0, 3).map((m) => {
      const isPilotMode = Boolean(m.kit.ultimate.pilotBonusMult && m.isControlled);
      return isPilotMode
        ? `${m.operator.name} Ult (stay on-field for enhanced Basic mode)`
        : `${m.operator.name} Ult`;
    });
    ultParts.push(`unleash ${carryLabels.join(' & ')} inside the buff/Stagger window`);
  }

  const comboClause =
    activeCombos.length > 0
      ? `Fire ${activeCombos.map((m) => m.operator.name).join(' / ')} Combo QTEs off cooldown for Ult Energy${
          spComboNames.length > 0
            ? ` (${spComboNames.join(' & ')} ${spComboNames.length === 1 ? 'refunds' : 'refund'} SP)`
            : ''
        }`
      : 'Use available Combo QTEs off cooldown for Ult Energy';

  const step4: RotationStep = {
    step: 4,
    phase: 'combo_ult',
    title: 'Combo QTEs & Ultimate Burst Window',
    instruction: `${comboClause}; then ${
      ultParts.length > 0 ? ultParts.join(', then ') : 'cast Ultimates during enemy Stagger'
    }.`,
    operatorsInvolved: [
      ...new Set([
        ...setupUlts.map((m) => m.operator.name),
        ...carryUlts.slice(0, 3).map((m) => m.operator.name),
      ]),
    ],
  };

  return [step1, step2, step3, step4];
}

const GEAR_SLOT_KEYS: GearSlotKey[] = ['body', 'gloves', 'kit1', 'kit2'];
const GEAR_SLOT_LABELS: Record<GearSlotKey, string> = {
  body: 'Body',
  gloves: 'Gloves',
  kit1: 'Kit 1',
  kit2: 'Kit 2',
};

/**
 * Computes a personalized, de-duplicated DPS-per-Effort Upgrade Ladder across 4 tiers
 * (T1 Free/Instant, T2 Low Effort Sanity/Artifice/Essence/Skills, T3 Medium Effort Build Bench,
 * T4 High Effort Gacha Pulls & Dupes) plus exact P0..P5 potential breakpoints for all 4 squad members.
 */
export function computeUpgradeLadder(
  baseline: BaselineSquad,
  settings: OptimizerSettings
): UpgradeLadderResult {
  ensureEngineTypeFeedbackWarmed(settings);
  const t0 = performance.now();
  const MIN_DPS_GAIN = 15;

  let memberIds = [baseline.controlledId, ...(baseline.teammateIds || [])]
    .filter((id, idx, arr) => id && OPERATORS_BY_ID.has(id) && arr.indexOf(id) === idx)
    .slice(0, 4);

  let controlledId =
    baseline.controlledId && OPERATORS_BY_ID.has(baseline.controlledId)
      ? baseline.controlledId
      : memberIds[0] || GAME_DATA.operators[0].id;

  if (memberIds.length < 4) {
    const fallbackSearch = findBestTeams(
      controlledId,
      { ...settings, lockedTeammates: memberIds.slice(1) },
      1
    );
    if (fallbackSearch.teams.length > 0) {
      memberIds = [...fallbackSearch.teams[0].memberIds];
      controlledId = fallbackSearch.teams[0].controlledId;
    } else {
      for (const op of GAME_DATA.operators) {
        if (memberIds.length >= 4) break;
        if (!memberIds.includes(op.id)) memberIds.push(op.id);
      }
    }
  }

  const ownedOpSet = new Set(
    settings.ownedOperators && settings.ownedOperators.length > 0
      ? settings.ownedOperators
      : GAME_DATA.operators.map((o) => o.id)
  );
  const ownedWeaponSet = new Set(
    settings.ownedWeapons && settings.ownedWeapons.length > 0
      ? settings.ownedWeapons
      : GAME_DATA.weapons.map((w) => w.id)
  );
  const excludedSet = new Set(settings.excludedOperators || []);
  const lockedSet = new Set(settings.lockedTeammates || []);

  const effWeapons: Record<string, string> = {};
  const effGear: Record<string, CustomGearOverride> = {};

  for (const opId of memberIds) {
    const cw = baseline.customWeapons?.[opId];
    const inv = settings.operatorInvestments?.[opId];
    if (cw && WEAPONS_BY_ID.has(cw)) {
      effWeapons[opId] = cw;
    } else if (
      settings.useAccountInvestment &&
      inv?.equippedWeaponId &&
      WEAPONS_BY_ID.has(inv.equippedWeaponId)
    ) {
      effWeapons[opId] = inv.equippedWeaponId;
    }

    const cg = baseline.customGear?.[opId];
    if (cg && (cg.bodyId || cg.glovesId || cg.kit1Id || cg.kit2Id)) {
      effGear[opId] = cg;
    } else if (
      settings.useAccountInvestment &&
      inv?.equippedGear &&
      (inv.equippedGear.bodyId ||
        inv.equippedGear.glovesId ||
        inv.equippedGear.kit1Id ||
        inv.equippedGear.kit2Id)
    ) {
      effGear[opId] = inv.equippedGear;
    }
  }

  const currentEvalSettings: OptimizerSettings = {
    ...settings,
    weaponMode:
      settings.weaponMode === 'no_6star'
        ? 'no_6star'
        : settings.ownedWeapons && settings.ownedWeapons.length > 0
          ? 'owned'
          : settings.weaponMode,
  };

  const currentTeam = optimizeTeamLoadouts(controlledId, memberIds, currentEvalSettings, {
    weapons: effWeapons,
    gear: effGear,
  });
  const currentDps = currentTeam.totalDps;
  const teamMemberIds = currentTeam.memberIds;
  const pilotIdx = Math.max(0, teamMemberIds.indexOf(currentTeam.controlledId));
  const baseOpIndices = teamMemberIds.map((id) => OP_INDEX_BY_ID.get(id)!);
  const baseWeapons = currentTeam.members.map((m) => m.weapon);
  const baseWPots = currentTeam.members.map((m) => m.weaponPotential);
  const baseGear = currentTeam.members.map((m) => m.gear);
  const baseVecs = baseGear.map((g, idx) =>
    getBakedGearStatsForOp(teamMemberIds[idx], g, currentEvalSettings)
  );
  const basePrecomputedKits = precomputeAdjustedKits(currentEvalSettings);
  const targetMode: TargetMode = currentEvalSettings.targetMode ?? 'boss';
  const useInv = Boolean(
    currentEvalSettings.useAccountInvestment && currentEvalSettings.operatorInvestments
  );
  const defaultArtRank = currentEvalSettings.gearArtifice === 'max' ? 3 : 0;

  const getMemberSlotArtifice = (opId: string): Record<GearSlotKey, number> => {
    const slots = useInv
      ? currentEvalSettings.operatorInvestments?.[opId]?.gearArtificeBySlot
      : undefined;
    return {
      body: Math.max(0, Math.min(3, slots?.body ?? defaultArtRank)),
      gloves: Math.max(0, Math.min(3, slots?.gloves ?? defaultArtRank)),
      kit1: Math.max(0, Math.min(3, slots?.kit1 ?? defaultArtRank)),
      kit2: Math.max(0, Math.min(3, slots?.kit2 ?? defaultArtRank)),
    };
  };

  const getMemberEssenceRanks = (mIdx: number): [number, number, number] | null => {
    const opId = teamMemberIds[mIdx];
    const w = baseWeapons[mIdx];
    if (useInv) {
      const inv = currentEvalSettings.operatorInvestments?.[opId];
      if (inv?.essenceRanks && (!inv.equippedWeaponId || inv.equippedWeaponId === w.id)) {
        return inv.essenceRanks;
      }
    }
    return currentEvalSettings.weaponHasEssence
      ? [6, 6, w.skills.length >= 3 ? 3 : 0]
      : [0, 0, 0];
  };

  const baseEssenceRanks: Array<[number, number, number] | null> = [
    getMemberEssenceRanks(0),
    getMemberEssenceRanks(1),
    getMemberEssenceRanks(2),
    getMemberEssenceRanks(3),
  ];

  const freeRecs: UpgradeRecommendation[] = [];
  const lowRecs: UpgradeRecommendation[] = [];
  const mediumRecs: UpgradeRecommendation[] = [];
  const highRecs: UpgradeRecommendation[] = [];
  const seenIds = new Set<string>();

  const makeRec = (
    tier: UpgradeEffortTier,
    category: UpgradeCategory,
    id: string,
    newTotalDps: number,
    title: string,
    detail: string,
    effortLabel: string,
    extra: { operatorId?: string; weaponId?: string; gearPieceId?: string } = {}
  ): UpgradeRecommendation | null => {
    const dpsGain = newTotalDps - currentDps;
    if (dpsGain <= MIN_DPS_GAIN || seenIds.has(id)) return null;
    seenIds.add(id);
    return {
      id,
      tier,
      category,
      title,
      detail,
      ...extra,
      dpsGain,
      dpsGainPct: currentDps > 0 ? dpsGain / currentDps : 0,
      newTotalDps,
      effortLabel,
    };
  };

  const evalCustom = (
    pIdx: number,
    opIdxArr: number[],
    wArr: WeaponRaw[],
    wpArr: number[],
    gArr: GearLoadout[],
    vArr: GearStatVector[],
    evalSet: OptimizerSettings,
    kits: PotentialAdjustedKit[] | null,
    essenceOverride: Array<[number, number, number] | null> | null = null
  ): number => {
    const prevOverride = S_OVERRIDE_ESSENCE_RANKS;
    S_OVERRIDE_ESSENCE_RANKS = essenceOverride;
    try {
      return evaluateTeamByIndices(
        pIdx,
        opIdxArr[0],
        opIdxArr[1],
        opIdxArr[2],
        opIdxArr[3],
        wArr,
        wpArr,
        gArr,
        vArr,
        evalSet,
        kits,
        false
      );
    } finally {
      S_OVERRIDE_ESSENCE_RANKS = prevOverride;
    }
  };

  // Helper to evaluate replacing 1 squad slot with a candidate operator
  const evaluateSlotReplacement = (
    candOp: OperatorRaw,
    slotIdx: number,
    candPot: number,
    evalSettingsForCand: OptimizerSettings,
    weaponPoolFilter: (w: WeaponRaw) => boolean
  ): { newDps: number; pickedWeapon: WeaponRaw; pickedGear: GearLoadout; newPilotIdx: number } | null => {
    const newMemberIds = [...teamMemberIds];
    newMemberIds[slotIdx] = candOp.id;
    const newOpIndices = [...baseOpIndices];
    newOpIndices[slotIdx] = OP_INDEX_BY_ID.get(candOp.id)!;

    if (
      evalSettingsForCand.requireSustain &&
      !SUSTAIN_OP_FLAGS[newOpIndices[0]] &&
      !SUSTAIN_OP_FLAGS[newOpIndices[1]] &&
      !SUSTAIN_OP_FLAGS[newOpIndices[2]] &&
      !SUSTAIN_OP_FLAGS[newOpIndices[3]]
    ) {
      return null;
    }

    const byType = (WEAPONS_BY_TYPE.get(candOp.weaponType) || []).filter(weaponPoolFilter);
    if (byType.length === 0) return null;

    const availWeapons = byType.filter((w) => {
      const cap = maxCopiesForWeapon(w, evalSettingsForCand);
      let usedByKept = 0;
      for (let j = 0; j < 4; j++) {
        if (j !== slotIdx && baseWeapons[j].id === w.id) usedByKept++;
      }
      return usedByKept < cap;
    });
    const wPool = availWeapons.length > 0 ? availWeapons : byType;
    // Keep top candidate weapons (preferring cand's equippedWeaponId + top rarity/recommended)
    const candInv = evalSettingsForCand.operatorInvestments?.[candOp.id];
    const wShortlist = wPool.slice(0, 6);
    if (candInv?.equippedWeaponId) {
      const eqW = wPool.find((w) => w.id === candInv.equippedWeaponId);
      if (eqW && !wShortlist.some((w) => w.id === eqW.id)) wShortlist.unshift(eqW);
    }

    const pilotSlotsToTry =
      evalSettingsForCand.roleMode === 'auto_pilot'
        ? slotIdx === pilotIdx
          ? [0, 1, 2, 3]
          : [pilotIdx, slotIdx]
        : [pilotIdx];

    const customKits = [...basePrecomputedKits];
    customKits[newOpIndices[slotIdx]] = applyOperatorPotential(
      getOperatorKit(candOp.id),
      candOp,
      candPot,
      targetMode
    );

    const testWeapons = [...baseWeapons];
    const testWPots = [...baseWPots];
    const testGear = [...baseGear];
    const testVecs = [...baseVecs];

    let bestScore = -1;
    let bestW: WeaponRaw | null = null;
    let bestG: GearLoadout | null = null;
    let bestPIdx = pilotIdx;

    for (const pTry of pilotSlotsToTry) {
      const isCandPilot = pTry === slotIdx;
      let gCands = getFastGearCandidates(candOp, evalSettingsForCand.gearArtifice, isCandPilot);
      if (
        evalSettingsForCand.useAccountInvestment &&
        candInv?.equippedGear &&
        (candInv.equippedGear.bodyId ||
          candInv.equippedGear.glovesId ||
          candInv.equippedGear.kit1Id ||
          candInv.equippedGear.kit2Id)
      ) {
        const pinned = buildPartialCustomGearCandidates(
          gCands,
          candInv.equippedGear,
          evalSettingsForCand.gearArtifice
        );
        gCands = [...pinned, ...gCands];
      }

      for (const w of wShortlist) {
        testWeapons[slotIdx] = w;
        testWPots[slotIdx] = resolveWeaponPotential(w.id, evalSettingsForCand);
        for (const gc of gCands) {
          testGear[slotIdx] = gc.loadout;
          testVecs[slotIdx] = getBakedGearStatsForOp(candOp.id, gc.loadout, evalSettingsForCand);
          const sc = evalCustom(
            pTry,
            newOpIndices,
            testWeapons,
            testWPots,
            testGear,
            testVecs,
            evalSettingsForCand,
            customKits
          );
          if (sc > bestScore) {
            bestScore = sc;
            bestW = w;
            bestG = gc.loadout;
            bestPIdx = pTry;
          }
        }
      }
    }

    if (!bestW || !bestG) return null;
    return { newDps: bestScore, pickedWeapon: bestW, pickedGear: bestG, newPilotIdx: bestPIdx };
  };

  // ==================== TIER 1: FREE / INSTANT ====================
  // 1a. Best owned weapon swap for each of the 4 members
  for (let mIdx = 0; mIdx < 4; mIdx++) {
    const member = currentTeam.members[mIdx];
    const op = member.operator;
    const ownedForType = (WEAPONS_BY_TYPE.get(op.weaponType) || []).filter(
      (w) =>
        w.id !== member.weapon.id &&
        ownedWeaponSet.has(w.id) &&
        (currentEvalSettings.weaponMode !== 'no_6star' || w.rarity <= 5)
    );

    let bestW: WeaponRaw | null = null;
    let bestWPot = 0;
    let bestWDps = currentDps;
    let bestWNote = '';

    for (const w of ownedForType) {
      const wPot = resolveWeaponPotential(w.id, currentEvalSettings);
      const cap = maxCopiesForWeapon(w, currentEvalSettings);
      let usedByOthers = 0;
      let holderIdx = -1;
      for (let j = 0; j < 4; j++) {
        if (j !== mIdx && baseWeapons[j].id === w.id) {
          usedByOthers++;
          if (holderIdx === -1) holderIdx = j;
        }
      }

      const testW = [...baseWeapons];
      const testWP = [...baseWPots];

      // When swapping to a different owned weapon in useAccountInvestment mode, ensure weapon level isn't artificially locked to old weapon ID
      let evalSet = currentEvalSettings;
      if (useInv) {
        const curInv = currentEvalSettings.operatorInvestments?.[op.id];
        if (curInv) {
          evalSet = {
            ...currentEvalSettings,
            operatorInvestments: {
              ...currentEvalSettings.operatorInvestments,
              [op.id]: {
                ...curInv,
                equippedWeaponId: w.id,
                equippedWeaponLevel: curInv.equippedWeaponLevel ?? curInv.level,
              },
            },
          };
        }
      }

      if (usedByOthers < cap) {
        testW[mIdx] = w;
        testWP[mIdx] = wPot;
        const sc = evalCustom(
          pilotIdx,
          baseOpIndices,
          testW,
          testWP,
          baseGear,
          baseVecs,
          evalSet,
          basePrecomputedKits
        );
        if (sc > bestWDps) {
          bestWDps = sc;
          bestW = w;
          bestWPot = wPot;
          bestWNote = `Swap ${member.weapon.name} → ${w.name} (P${wPot} · owned ${w.rarity}★ ${op.weaponType})`;
        }
      } else if (holderIdx !== -1) {
        const holderOp = currentTeam.members[holderIdx].operator;
        const fallbacks = (WEAPONS_BY_TYPE.get(holderOp.weaponType) || []).filter((fw) => {
          if (fw.id === w.id || !ownedWeaponSet.has(fw.id)) return false;
          const fwCap = maxCopiesForWeapon(fw, currentEvalSettings);
          let fwUsed = 0;
          for (let j = 0; j < 4; j++) {
            if (j !== mIdx && j !== holderIdx && baseWeapons[j].id === fw.id) fwUsed++;
          }
          return fwUsed < fwCap;
        });
        for (const fw of fallbacks.slice(0, 4)) {
          testW[mIdx] = w;
          testWP[mIdx] = wPot;
          testW[holderIdx] = fw;
          testWP[holderIdx] = resolveWeaponPotential(fw.id, currentEvalSettings);
          const sc = evalCustom(
            pilotIdx,
            baseOpIndices,
            testW,
            testWP,
            baseGear,
            baseVecs,
            evalSet,
            basePrecomputedKits
          );
          if (sc > bestWDps) {
            bestWDps = sc;
            bestW = w;
            bestWPot = wPot;
            bestWNote = `Transfer ${w.name} (P${wPot}) from ${holderOp.name} → ${op.name} (${holderOp.name} equips ${fw.name})`;
          }
        }
      }
    }

    if (bestW) {
      const rec = makeRec(
        'free',
        'swap_weapon',
        `swap_weapon__${op.id}__${bestW.id}`,
        bestWDps,
        `Equip ${bestW.name} (P${bestWPot}) on ${op.name}`,
        bestWNote,
        '0 Sanity · Owned Weapon',
        { operatorId: op.id, weaponId: bestW.id }
      );
      if (rec) freeRecs.push(rec);
    }
  }

  // 1b. Best 3+1 T4 gear optimization for each of the 4 members
  for (let mIdx = 0; mIdx < 4; mIdx++) {
    const member = currentTeam.members[mIdx];
    const op = member.operator;
    const curG = member.gear;
    const curKey = `${curG.body.id}|${curG.gloves.id}|${curG.kit1.id}|${curG.kit2.id}`;
    const curSlots = getMemberSlotArtifice(op.id);
    const allCands = getBakedGearCandidates(
      op,
      currentEvalSettings.gearArtifice,
      member.isControlled,
      true
    );

    let bestLoadout: GearLoadout | null = null;
    let bestGDps = currentDps;
    const testG = [...baseGear];
    const testV = [...baseVecs];

    for (const cand of allCands) {
      const lk = `${cand.loadout.body.id}|${cand.loadout.gloves.id}|${cand.loadout.kit1.id}|${cand.loadout.kit2.id}`;
      if (lk === curKey) continue;

      testG[mIdx] = cand.loadout;
      if (useInv) {
        // Newly crafted T4 pieces start at 0/3 Artifice; kept identical piece IDs retain existing Artifice
        const nextSlots: Record<GearSlotKey, number> = {
          body: cand.loadout.body.id === curG.body.id ? curSlots.body : 0,
          gloves: cand.loadout.gloves.id === curG.gloves.id ? curSlots.gloves : 0,
          kit1:
            cand.loadout.kit1.id === curG.kit1.id
              ? curSlots.kit1
              : cand.loadout.kit1.id === curG.kit2.id
                ? curSlots.kit2
                : 0,
          kit2:
            cand.loadout.kit2.id === curG.kit2.id && cand.loadout.kit1.id !== curG.kit2.id
              ? curSlots.kit2
              : 0,
        };
        testV[mIdx] = bakeGearLoadoutStatsBySlot(cand.loadout, nextSlots, 'base');
      } else {
        testV[mIdx] = cand.gearStats;
      }

      const sc = evalCustom(
        pilotIdx,
        baseOpIndices,
        baseWeapons,
        baseWPots,
        testG,
        testV,
        currentEvalSettings,
        basePrecomputedKits
      );
      if (sc > bestGDps) {
        bestGDps = sc;
        bestLoadout = cand.loadout;
      }
    }

    if (bestLoadout) {
      const suitLabel = bestLoadout.activeSuit
        ? `${bestLoadout.activeSuit.name} (3pc + Flex)`
        : 'High-Stat Off-Set T4';
      const rec = makeRec(
        'free',
        'swap_gear',
        `swap_gear__${op.id}__${bestLoadout.activeSuit?.id || 'flex'}`,
        bestGDps,
        `Refit ${op.name} → ${suitLabel}`,
        `${curG.activeSuit?.name || 'Mixed/Off-Set'} → ${bestLoadout.body.name} · ${bestLoadout.gloves.name} · ${bestLoadout.kit1.name} · ${bestLoadout.kit2.name}`,
        'AIC Craft · 3+1 T4 Refit',
        { operatorId: op.id, gearPieceId: bestLoadout.body.id }
      );
      if (rec) freeRecs.push(rec);
    }
  }

  // 1c. Best single-slot swap with an already-owned, ready-to-play operator (>=Lv80 if useAccountInvestment, else any owned bench op)
  const replaceableSlots: number[] = [];
  for (let s = 0; s < 4; s++) {
    if (s === pilotIdx && currentEvalSettings.roleMode !== 'auto_pilot') continue;
    if (lockedSet.has(teamMemberIds[s])) continue;
    replaceableSlots.push(s);
  }

  const readyOwnedBenchOps = GAME_DATA.operators.filter((op) => {
    if (teamMemberIds.includes(op.id) || excludedSet.has(op.id) || !ownedOpSet.has(op.id)) {
      return false;
    }
    if (useInv) {
      const inv = currentEvalSettings.operatorInvestments?.[op.id];
      return Boolean(inv && inv.level >= 80);
    }
    return true;
  });

  const swapOpCandidates: UpgradeRecommendation[] = [];
  for (const candOp of readyOwnedBenchOps) {
    const candPot = resolveOperatorPotential(candOp.id, currentEvalSettings);
    let bestForCand: {
      slotIdx: number;
      newDps: number;
      pickedWeapon: WeaponRaw;
      pickedGear: GearLoadout;
    } | null = null;

    for (const slotIdx of replaceableSlots) {
      const res = evaluateSlotReplacement(
        candOp,
        slotIdx,
        candPot,
        currentEvalSettings,
        (w) =>
          ownedWeaponSet.has(w.id) &&
          (currentEvalSettings.weaponMode !== 'no_6star' || w.rarity <= 5)
      );
      if (res && (!bestForCand || res.newDps > bestForCand.newDps)) {
        bestForCand = { slotIdx, ...res };
      }
    }

    if (bestForCand) {
      const replacedOp = currentTeam.members[bestForCand.slotIdx].operator;
      const candInv = currentEvalSettings.operatorInvestments?.[candOp.id];
      const lvTag = useInv && candInv ? ` Lv${candInv.level}` : '';
      const rec = makeRec(
        'free',
        'swap_op',
        `swap_op__${candOp.id}__for__${replacedOp.id}`,
        bestForCand.newDps,
        `Swap ${replacedOp.name} → ${candOp.name} (P${candPot}${lvTag})`,
        `Owned ${candOp.rarity}★ ${candOp.element} ${candOp.profession} · ${bestForCand.pickedWeapon.name} + ${bestForCand.pickedGear.activeSuit?.name || 'Flex T4'}`,
        '0 Sanity · Owned Roster Swap',
        { operatorId: candOp.id, weaponId: bestForCand.pickedWeapon.id }
      );
      if (rec) swapOpCandidates.push(rec);
    }
  }
  swapOpCandidates.sort((a, b) => b.dpsGain - a.dpsGain);
  freeRecs.push(...swapOpCandidates.slice(0, 3));

  // ==================== TIER 2: LOW EFFORT (SANITY / ARTIFICE / ESSENCE / SKILLS) ====================
  // 2a. Per-slot Gear Artifice (currentRank/3 -> 3/3, testing JUST 1 piece at a time!)
  for (let mIdx = 0; mIdx < 4; mIdx++) {
    const member = currentTeam.members[mIdx];
    const op = member.operator;
    const curSlots = getMemberSlotArtifice(op.id);

    for (const slotKey of GEAR_SLOT_KEYS) {
      const curRank = curSlots[slotKey];
      if (curRank >= 3) continue;

      const upgradedSlots: Record<GearSlotKey, number> = {
        ...curSlots,
        [slotKey]: 3,
      };
      const testV = [...baseVecs];
      testV[mIdx] = bakeGearLoadoutStatsBySlot(member.gear, upgradedSlots, 'base');

      const sc = evalCustom(
        pilotIdx,
        baseOpIndices,
        baseWeapons,
        baseWPots,
        baseGear,
        testV,
        currentEvalSettings,
        basePrecomputedKits
      );

      const piece = member.gear[slotKey];
      const rankDisp = Number.isInteger(curRank) ? String(curRank) : curRank.toFixed(1);
      const rec = makeRec(
        'low',
        'artifice',
        `artifice__${op.id}__${slotKey}`,
        sc,
        `Artifice ${op.name}'s ${piece.name} (${rankDisp}/3 → 3/3)`,
        `Max ${GEAR_SLOT_LABELS[slotKey]} slot (${piece.suitName || 'Off-Set'} T4) to 3/3 Artifice`,
        'AIC Artifice · 1 Gear Piece',
        { operatorId: op.id, gearPieceId: piece.id }
      );
      if (rec) lowRecs.push(rec);
    }
  }

  // 2b. Per-weapon Essence Farm (current -> Max 6/6/3, testing JUST 1 weapon at a time!)
  for (let mIdx = 0; mIdx < 4; mIdx++) {
    const member = currentTeam.members[mIdx];
    const op = member.operator;
    const weapon = member.weapon;
    const curRanks = baseEssenceRanks[mIdx];
    const inv = useInv ? currentEvalSettings.operatorInvestments?.[op.id] : undefined;
    const has3Skills = weapon.skills.length >= 3;
    const maxRankStr = has3Skills ? '6/6/3' : '6/6';

    let isMaxed = false;
    let curEssStr = '0/0/0';
    if (inv?.essenceRanks && (!inv.equippedWeaponId || inv.equippedWeaponId === weapon.id)) {
      const [r1, r2, r3] = inv.essenceRanks;
      isMaxed = r1 >= 6 && r2 >= 6 && (!has3Skills || r3 >= 3);
      curEssStr = has3Skills ? `${r1}/${r2}/${r3}` : `${r1}/${r2}`;
    } else if (curRanks) {
      const [r1, r2, r3] = curRanks;
      isMaxed = r1 >= 6 && r2 >= 6 && (!has3Skills || r3 >= 3);
      curEssStr = has3Skills ? `${r1}/${r2}/${r3}` : `${r1}/${r2}`;
    } else {
      isMaxed = currentEvalSettings.weaponHasEssence;
      curEssStr = isMaxed ? maxRankStr : 'No Essence';
    }

    if (isMaxed) continue;

    const overrideRanks: Array<[number, number, number] | null> = [...baseEssenceRanks];
    overrideRanks[mIdx] = [6, 6, has3Skills ? 3 : 0];

    const sc = evalCustom(
      pilotIdx,
      baseOpIndices,
      baseWeapons,
      baseWPots,
      baseGear,
      baseVecs,
      currentEvalSettings,
      basePrecomputedKits,
      overrideRanks
    );

    const termsStr = [
      weapon.essenceTerms?.attr,
      weapon.essenceTerms?.secondary,
      weapon.essenceTerms?.skill,
    ]
      .filter(Boolean)
      .join(' + ');
    const domainsStr =
      weapon.essenceDomains && weapon.essenceDomains.length > 0
        ? weapon.essenceDomains.map((d) => d.name).join(' / ')
        : 'Energy Alluvium';

    const rec = makeRec(
      'low',
      'essence',
      `essence__${op.id}__${weapon.id}`,
      sc,
      `Max Essence on ${op.name}'s ${weapon.name} (${curEssStr} → ${maxRankStr})`,
      `Engrave [${termsStr || 'Max Terms'}] via ${domainsStr}`,
      'Sanity · Energy Alluvium',
      { operatorId: op.id, weaponId: weapon.id }
    );
    if (rec) lowRecs.push(rec);
  }

  // 2c. Per-operator Skill & Level Upgrade (current -> Lv90 / Sk12, testing JUST 1 operator at a time!)
  for (let mIdx = 0; mIdx < 4; mIdx++) {
    const member = currentTeam.members[mIdx];
    const op = member.operator;
    const inv = useInv ? currentEvalSettings.operatorInvestments?.[op.id] : undefined;

    let needsLvOrSkill = false;
    let curStateLabel = '';
    let effortLbl = 'Sanity · Lv90 & Mastery';

    if (useInv && inv) {
      const sk = inv.skillLevels;
      const wLv = inv.equippedWeaponLevel ?? inv.level;
      const allSk12 =
        sk.basic >= 12 && sk.battle >= 12 && sk.combo >= 12 && sk.ultimate >= 12;
      needsLvOrSkill = inv.level < 90 || wLv < 90 || !allSk12;
      if (needsLvOrSkill) {
        const skStr = `${sk.basic}/${sk.battle}/${sk.combo}/${sk.ultimate}`;
        if (inv.level >= 90 && wLv >= 90) {
          curStateLabel = `Sk ${skStr} → 12/12/12/12`;
          effortLbl = 'Sanity · Skill Mastery M3';
        } else {
          curStateLabel = `Lv${inv.level} · Sk ${skStr} → Lv90 · Sk 12/12/12/12`;
        }
      }
    } else if (currentEvalSettings.levelPreset === 'lv80') {
      needsLvOrSkill = true;
      curStateLabel = 'Lv80 / Sk9 → Lv90 / Sk12';
    }

    if (!needsLvOrSkill) continue;

    const maxedOpInv: OperatorInvestment = inv
      ? {
          ...inv,
          level: 90,
          promotion: 4,
          equippedWeaponId: member.weapon.id,
          equippedWeaponLevel: 90,
          skillLevels: { basic: 12, battle: 12, combo: 12, ultimate: 12 },
        }
      : {
          level: 90,
          promotion: 4,
          equippedWeaponId: member.weapon.id,
          equippedWeaponLevel: 90,
          skillLevels: { basic: 12, battle: 12, combo: 12, ultimate: 12 },
          essenceRanks: currentEvalSettings.weaponHasEssence ? [6, 6, 3] : [0, 0, 0],
        };

    const testSettings: OptimizerSettings = {
      ...currentEvalSettings,
      useAccountInvestment: true,
      operatorInvestments: {
        ...(currentEvalSettings.operatorInvestments || {}),
        [op.id]: maxedOpInv,
      },
    };

    const sc = evalCustom(
      pilotIdx,
      baseOpIndices,
      baseWeapons,
      baseWPots,
      baseGear,
      baseVecs,
      testSettings,
      basePrecomputedKits
    );

    const levelSkillDetail =
      inv && inv.level >= 90
        ? `Crown ${op.name}'s Basic/Battle/Combo/Ult skills to Rank 12`
        : inv
          ? `Raise ${op.name} from Lv${inv.level} to Lv90 Break 4 & Crown Basic/Battle/Combo/Ult to Rank 12`
          : `Raise ${op.name} to Lv90 Break 4 & Crown Basic/Battle/Combo/Ult to Rank 12`;

    const rec = makeRec(
      'low',
      'level_skills',
      `level_skills__${op.id}`,
      sc,
      `Upgrade ${op.name} (${curStateLabel})`,
      levelSkillDetail,
      effortLbl,
      { operatorId: op.id }
    );
    if (rec) lowRecs.push(rec);
  }

  // ==================== TIER 3: MEDIUM EFFORT (BUILD OWNED BENCH UNIT) ====================
  if (useInv) {
    const unbuiltOwnedBenchOps = GAME_DATA.operators.filter((op) => {
      if (teamMemberIds.includes(op.id) || excludedSet.has(op.id) || !ownedOpSet.has(op.id)) {
        return false;
      }
      const inv = currentEvalSettings.operatorInvestments?.[op.id];
      return !inv || inv.level < 80;
    });

    const buildBenchCandidates: UpgradeRecommendation[] = [];
    for (const candOp of unbuiltOwnedBenchOps) {
      const prevInv = currentEvalSettings.operatorInvestments?.[candOp.id];
      const simInv: OperatorInvestment = {
        level: 90,
        promotion: 4,
        skillLevels: { basic: 12, battle: 12, combo: 12, ultimate: 12 },
        equippedWeaponLevel: 90,
        gearArtificeBySlot: prevInv?.gearArtificeBySlot ?? {
          body: 0,
          gloves: 0,
          kit1: 0,
          kit2: 0,
        },
        essenceRanks: prevInv?.essenceRanks ?? [0, 0, 0],
      };
      const simSettings: OptimizerSettings = {
        ...currentEvalSettings,
        operatorInvestments: {
          ...currentEvalSettings.operatorInvestments,
          [candOp.id]: simInv,
        },
      };
      const candPot = resolveOperatorPotential(candOp.id, simSettings);

      let bestForCand: {
        slotIdx: number;
        newDps: number;
        pickedWeapon: WeaponRaw;
        pickedGear: GearLoadout;
      } | null = null;

      for (const slotIdx of replaceableSlots) {
        const res = evaluateSlotReplacement(
          candOp,
          slotIdx,
          candPot,
          simSettings,
          (w) =>
            ownedWeaponSet.has(w.id) &&
            (currentEvalSettings.weaponMode !== 'no_6star' || w.rarity <= 5)
        );
        if (res && (!bestForCand || res.newDps > bestForCand.newDps)) {
          bestForCand = { slotIdx, ...res };
        }
      }

      if (bestForCand) {
        const replacedOp = currentTeam.members[bestForCand.slotIdx].operator;
        const fromLv = prevInv?.level ?? 1;
        const rec = makeRec(
          'medium',
          'build_owned',
          `build_owned__${candOp.id}__for__${replacedOp.id}`,
          bestForCand.newDps,
          `Build Owned ${candOp.name} (Lv${fromLv} → Lv90/Sk12) & Replace ${replacedOp.name}`,
          `Owned ${candOp.rarity}★ ${candOp.element} ${candOp.profession} on bench (P${candPot}) · ${bestForCand.pickedWeapon.name} + ${bestForCand.pickedGear.activeSuit?.name || 'Flex T4'}`,
          'Multi-Day Sanity · Build Bench Unit',
          { operatorId: candOp.id, weaponId: bestForCand.pickedWeapon.id }
        );
        if (rec) buildBenchCandidates.push(rec);
      }
    }
    buildBenchCandidates.sort((a, b) => b.dpsGain - a.dpsGain);
    mediumRecs.push(...buildBenchCandidates.slice(0, 3));
  }

  // ==================== TIER 4: HIGH EFFORT (GACHA PULLS & DUPES) ====================
  // 4a. Pull Unowned 6★ Weapon (test top unowned 6★ weapons of each member's weaponType at P0)
  const pullWpnBestByMember: UpgradeRecommendation[] = [];
  const pullWpnRunnerUps: UpgradeRecommendation[] = [];

  for (let mIdx = 0; mIdx < 4; mIdx++) {
    const member = currentTeam.members[mIdx];
    const op = member.operator;
    const unownedSixStarForType = (WEAPONS_BY_TYPE.get(op.weaponType) || []).filter(
      (w) => w.rarity >= 6 && !ownedWeaponSet.has(w.id) && w.id !== member.weapon.id
    );
    if (unownedSixStarForType.length === 0) continue;

    const memberPullCands: Array<{ w: WeaponRaw; sc: number }> = [];
    const testW = [...baseWeapons];
    const testWP = [...baseWPots];

    let evalSet = currentEvalSettings;
    if (useInv) {
      const curInv = currentEvalSettings.operatorInvestments?.[op.id];
      if (curInv) {
        evalSet = {
          ...currentEvalSettings,
          operatorInvestments: {
            ...currentEvalSettings.operatorInvestments,
            [op.id]: {
              ...curInv,
              equippedWeaponId: undefined,
              equippedWeaponLevel: 90,
            },
          },
        };
      }
    }

    for (const w of unownedSixStarForType) {
      testW[mIdx] = w;
      testWP[mIdx] = 0; // P0 unowned pull
      const sc = evalCustom(
        pilotIdx,
        baseOpIndices,
        testW,
        testWP,
        baseGear,
        baseVecs,
        evalSet,
        basePrecomputedKits,
        baseEssenceRanks
      );
      if (sc - currentDps > MIN_DPS_GAIN) {
        memberPullCands.push({ w, sc });
      }
    }

    memberPullCands.sort((a, b) => b.sc - a.sc);
    memberPullCands.slice(0, 2).forEach((cand, idx) => {
      const rec = makeRec(
        'high',
        'pull_weapon',
        `pull_weapon__${op.id}__${cand.w.id}`,
        cand.sc,
        `Pull 6★ ${cand.w.name} (P0) for ${op.name}`,
        `Replaces ${member.weapon.name} (${member.weapon.rarity}★ P${member.weaponPotential}) on ${op.name}`,
        'Arsenal Issue · 6★ Weapon',
        { operatorId: op.id, weaponId: cand.w.id }
      );
      if (rec) {
        if (idx === 0) pullWpnBestByMember.push(rec);
        else pullWpnRunnerUps.push(rec);
      }
    });
  }
  pullWpnBestByMember.sort((a, b) => b.dpsGain - a.dpsGain);
  pullWpnRunnerUps.sort((a, b) => b.dpsGain - a.dpsGain);
  highRecs.push(...[...pullWpnBestByMember, ...pullWpnRunnerUps].slice(0, 4));

  // 4b. Pull Unowned 6★ Operator (P0)
  const unownedSixStarOps = GAME_DATA.operators.filter(
    (op) => op.rarity >= 6 && !ownedOpSet.has(op.id) && !excludedSet.has(op.id) && !teamMemberIds.includes(op.id)
  );
  const pullOpCandidates: UpgradeRecommendation[] = [];

  for (const candOp of unownedSixStarOps) {
    let bestForCand: {
      slotIdx: number;
      newDps: number;
      pickedWeapon: WeaponRaw;
      pickedGear: GearLoadout;
    } | null = null;

    for (const slotIdx of replaceableSlots) {
      const replacedId = teamMemberIds[slotIdx];
      let simSettings = currentEvalSettings;
      if (useInv) {
        const repInv = currentEvalSettings.operatorInvestments?.[replacedId];
        const simInv: OperatorInvestment = {
          level: 90,
          promotion: 4,
          skillLevels: { basic: 12, battle: 12, combo: 12, ultimate: 12 },
          equippedWeaponLevel: 90,
          gearArtificeBySlot: repInv?.gearArtificeBySlot ?? {
            body: 0,
            gloves: 0,
            kit1: 0,
            kit2: 0,
          },
          essenceRanks: repInv?.essenceRanks ?? [2, 2, 2],
        };
        simSettings = {
          ...currentEvalSettings,
          operatorInvestments: {
            ...currentEvalSettings.operatorInvestments,
            [candOp.id]: simInv,
          },
        };
      }

      const res = evaluateSlotReplacement(
        candOp,
        slotIdx,
        0, // P0 unowned 6★ pull
        simSettings,
        (w) =>
          (ownedWeaponSet.has(w.id) || w.rarity <= 5) &&
          (currentEvalSettings.weaponMode !== 'no_6star' || w.rarity <= 5)
      );
      if (res && (!bestForCand || res.newDps > bestForCand.newDps)) {
        bestForCand = { slotIdx, ...res };
      }
    }

    if (bestForCand) {
      const replacedOp = currentTeam.members[bestForCand.slotIdx].operator;
      const rec = makeRec(
        'high',
        'pull_op',
        `pull_op__${candOp.id}__for__${replacedOp.id}`,
        bestForCand.newDps,
        `Pull 6★ ${candOp.name} (P0) & Replace ${replacedOp.name}`,
        `Unowned 6★ ${candOp.element} ${candOp.profession} · Paired with ${bestForCand.pickedWeapon.name} + ${bestForCand.pickedGear.activeSuit?.name || 'Flex T4'}`,
        'Headhunting · 6★ Operator',
        { operatorId: candOp.id, weaponId: bestForCand.pickedWeapon.id }
      );
      if (rec) pullOpCandidates.push(rec);
    }
  }
  pullOpCandidates.sort((a, b) => b.dpsGain - a.dpsGain);
  highRecs.push(...pullOpCandidates.slice(0, 4));

  // 4c. Next Operator Potential (P(n) -> P(n+1)) & Full P0..P5 Breakpoint Curve for all 4 members
  const potentialBreakpoints: PotentialBreakpoint[] = [];

  for (let mIdx = 0; mIdx < 4; mIdx++) {
    const member = currentTeam.members[mIdx];
    const op = member.operator;
    const opGlobalIdx = baseOpIndices[mIdx];
    const curPot = member.potential;
    const dpsByPot: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];

    for (let p = 0; p <= 5; p++) {
      if (p === curPot) {
        dpsByPot[p] = currentDps;
        continue;
      }
      const customKits = [...basePrecomputedKits];
      customKits[opGlobalIdx] = applyOperatorPotential(getOperatorKit(op.id), op, p, targetMode);
      dpsByPot[p] = evalCustom(
        pilotIdx,
        baseOpIndices,
        baseWeapons,
        baseWPots,
        baseGear,
        baseVecs,
        currentEvalSettings,
        customKits
      );
    }

    // Anchor at curPot and enforce monotonic non-decreasing optimal-play curve across P0..P5
    for (let p = curPot + 1; p <= 5; p++) {
      if (dpsByPot[p] < dpsByPot[p - 1]) dpsByPot[p] = dpsByPot[p - 1];
    }
    for (let p = curPot - 1; p >= 0; p--) {
      if (dpsByPot[p] > dpsByPot[p + 1]) dpsByPot[p] = dpsByPot[p + 1];
    }

    potentialBreakpoints.push({
      operatorId: op.id,
      operatorName: op.name,
      currentPot: curPot,
      dpsByPot,
    });

    if (curPot < 5) {
      const nextPot = curPot + 1;
      const potMeta = op.potentials?.find((pt) => pt.level === nextPot);
      const rec = makeRec(
        'high',
        'pull_potential',
        `pull_potential__${op.id}__p${nextPot}`,
        dpsByPot[nextPot],
        `${op.name} Potential P${curPot} → P${nextPot}${potMeta?.name ? ` (${potMeta.name})` : ''}`,
        potMeta?.desc || `Unlock Potential ${nextPot} on ${op.name}`,
        op.rarity >= 6 ? 'Headhunting · 6★ Token Dupe' : `${op.rarity}★ Potential Token`,
        { operatorId: op.id }
      );
      if (rec) highRecs.push(rec);
    }
  }

  freeRecs.sort((a, b) => b.dpsGain - a.dpsGain);
  lowRecs.sort((a, b) => b.dpsGain - a.dpsGain);
  mediumRecs.sort((a, b) => b.dpsGain - a.dpsGain);
  highRecs.sort((a, b) => b.dpsGain - a.dpsGain);

  return {
    currentDps,
    currentTeam,
    recommendations: [...freeRecs, ...lowRecs, ...mediumRecs, ...highRecs],
    potentialBreakpoints,
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
  };
}

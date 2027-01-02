import type {
  Element,
  GearArtifice,
  GearPieceRaw,
  GearSuitRaw,
  OperatorKit,
  OperatorRaw,
  OperatorStats,
  StatusTag,
  TargetMode,
  WeaponRaw,
} from '../types';

/** Bitmask mapping for all 25 StatusTags so inner loops avoid Set allocations */
export const STATUS_BIT: Record<StatusTag, number> = {
  electric_inflict: 1 << 0,
  heat_inflict: 1 << 1,
  cryo_inflict: 1 << 2,
  nature_inflict: 1 << 3,
  electrification: 1 << 4,
  combustion: 1 << 5,
  solidification: 1 << 6,
  corrosion: 1 << 7,
  arts_burst: 1 << 8,
  lift: 1 << 9,
  knockdown: 1 << 10,
  crush: 1 << 11,
  breach: 1 << 12,
  vulnerability: 1 << 13,
  originium_crystal: 1 << 14,
  immobilization: 1 << 15,
  slow: 1 << 16,
  heal: 1 << 17,
  shield: 1 << 18,
  link: 1 << 19,
  sp_recover: 1 << 20,
  amp: 1 << 21,
  susceptibility: 1 << 22,
  weakness: 1 << 23,
  protection: 1 << 24,
};

export const ARTS_INFLICT_MASK =
  STATUS_BIT.electric_inflict |
  STATUS_BIT.heat_inflict |
  STATUS_BIT.cryo_inflict |
  STATUS_BIT.nature_inflict;

export const ARTS_REACTION_MASK =
  STATUS_BIT.electrification |
  STATUS_BIT.combustion |
  STATUS_BIT.solidification |
  STATUS_BIT.corrosion;

export const PHYS_STATUS_MASK =
  STATUS_BIT.lift |
  STATUS_BIT.knockdown |
  STATUS_BIT.crush |
  STATUS_BIT.breach;

export const VULN_APPLY_MASK =
  STATUS_BIT.lift |
  STATUS_BIT.knockdown |
  STATUS_BIT.vulnerability;

const SP_OR_LINK_MASK = STATUS_BIT.sp_recover | STATUS_BIT.link;
const AMP_PROT_SUSC_WEAK_MASK =
  STATUS_BIT.amp | STATUS_BIT.protection | STATUS_BIT.susceptibility | STATUS_BIT.weakness;

export function tagsToMask(tags: StatusTag[] | undefined): number {
  if (!tags || tags.length === 0) return 0;
  let m = 0;
  for (let i = 0; i < tags.length; i++) {
    m |= STATUS_BIT[tags[i]] || 0;
  }
  return m;
}

export type NonStackStatKey =
  | 'teamAtkPct'
  | 'teamAllDmgPct'
  | 'teamArtsDmgPct'
  | 'teamPhysDmgPct'
  | 'teamHeatDmgPct'
  | 'teamElectricDmgPct'
  | 'teamArtsIntensity'
  | 'enemyArtsTakenPct'
  | 'enemyCryoTakenPct'
  | 'enemyAllTakenPct';

export interface NonStackBuffEntry {
  key: string;
  label: string;
  stat: NonStackStatKey;
  value: number;
  excludeSelf: boolean;
  excludeElement: Element | null;
}

export interface StatBag {
  str: number;
  agi: number;
  int: number;
  wil: number;
  mainAttrPct: number;
  subAttrPct: number;
  allAttrPct: number;
  flatAtk: number;
  atkPct: number;
  critRate: number;
  critDmg: number;
  artsIntensity: number;
  ultGainEff: number;
  comboCdr: number;
  allDmgPct: number;
  artsDmgPct: number;
  physDmgPct: number;
  heatDmgPct: number;
  electricDmgPct: number;
  cryoDmgPct: number;
  natureDmgPct: number;
  basicDmgPct: number;
  battleDmgPct: number;
  comboDmgPct: number;
  ultDmgPct: number;
  physBsUltDmgPct: number;
  staggerDmgPct: number;
  staggerEffPct: number;
  finalStrikeStaggerPct: number;
  extraPoisePer30s: number;
  physProcMultPer30s: number;
  healOutPct: number;
  nonStackCount: number;
  nonStackBuffs: NonStackBuffEntry[];
}

export interface GearStatVector {
  str: number;
  agi: number;
  int: number;
  wil: number;
  mainAttrPct: number;
  subAttrPct: number;
  critRate: number;
  artsIntensity: number;
  ultGainEff: number;
  basicDmgPct: number;
  battleDmgPct: number;
  comboDmgPct: number;
  ultDmgPct: number;
  physDmgPct: number;
  heatDmgPct: number;
  electricDmgPct: number;
  cryoDmgPct: number;
  natureDmgPct: number;
  staggerDmgPct: number;
  healOutPct: number;
}

export function createEmptyStatBag(): StatBag {
  return {
    str: 0,
    agi: 0,
    int: 0,
    wil: 0,
    mainAttrPct: 0,
    subAttrPct: 0,
    allAttrPct: 0,
    flatAtk: 0,
    atkPct: 0,
    critRate: 0,
    critDmg: 0,
    artsIntensity: 0,
    ultGainEff: 0,
    comboCdr: 0,
    allDmgPct: 0,
    artsDmgPct: 0,
    physDmgPct: 0,
    heatDmgPct: 0,
    electricDmgPct: 0,
    cryoDmgPct: 0,
    natureDmgPct: 0,
    basicDmgPct: 0,
    battleDmgPct: 0,
    comboDmgPct: 0,
    ultDmgPct: 0,
    physBsUltDmgPct: 0,
    staggerDmgPct: 0,
    staggerEffPct: 0,
    finalStrikeStaggerPct: 0,
    extraPoisePer30s: 0,
    physProcMultPer30s: 0,
    healOutPct: 0,
    nonStackCount: 0,
    nonStackBuffs: [],
  };
}

export function resetStatBag(bag: StatBag): void {
  bag.str = 0;
  bag.agi = 0;
  bag.int = 0;
  bag.wil = 0;
  bag.mainAttrPct = 0;
  bag.subAttrPct = 0;
  bag.allAttrPct = 0;
  bag.flatAtk = 0;
  bag.atkPct = 0;
  bag.critRate = 0;
  bag.critDmg = 0;
  bag.artsIntensity = 0;
  bag.ultGainEff = 0;
  bag.comboCdr = 0;
  bag.allDmgPct = 0;
  bag.artsDmgPct = 0;
  bag.physDmgPct = 0;
  bag.heatDmgPct = 0;
  bag.electricDmgPct = 0;
  bag.cryoDmgPct = 0;
  bag.natureDmgPct = 0;
  bag.basicDmgPct = 0;
  bag.battleDmgPct = 0;
  bag.comboDmgPct = 0;
  bag.ultDmgPct = 0;
  bag.physBsUltDmgPct = 0;
  bag.staggerDmgPct = 0;
  bag.staggerEffPct = 0;
  bag.finalStrikeStaggerPct = 0;
  bag.extraPoisePer30s = 0;
  bag.physProcMultPer30s = 0;
  bag.healOutPct = 0;
  bag.nonStackCount = 0;
}

function pushNsBuff(
  bag: StatBag,
  key: string,
  label: string,
  stat: NonStackStatKey,
  value: number,
  excludeSelf = false,
  excludeElement: Element | null = null
): void {
  if (value <= 0) return;
  const idx = bag.nonStackCount++;
  const arr = bag.nonStackBuffs;
  if (idx < arr.length) {
    const slot = arr[idx];
    slot.key = key;
    slot.label = label;
    slot.stat = stat;
    slot.value = value;
    slot.excludeSelf = excludeSelf;
    slot.excludeElement = excludeElement;
  } else {
    arr.push({ key, label, stat, value, excludeSelf, excludeElement });
  }
}

export function getGearStats(piece: GearPieceRaw, artifice: GearArtifice): Record<string, number> {
  return artifice === 'max' ? piece.statsMax : piece.statsBase;
}

export function applyGearPieceStats(bag: StatBag, piece: GearPieceRaw, artifice: GearArtifice): void {
  const s = getGearStats(piece, artifice);
  if (s.Str) bag.str += s.Str;
  if (s.Agi) bag.agi += s.Agi;
  if (s.Wisd) bag.int += s.Wisd;
  if (s.Will) bag.wil += s.Will;
  if (s.Main) bag.mainAttrPct += s.Main;
  if (s.Sub) bag.subAttrPct += s.Sub;
  if (s.CriticalRate) bag.critRate += s.CriticalRate;
  if (s.PhysicalAndSpellInflictionEnhance) bag.artsIntensity += s.PhysicalAndSpellInflictionEnhance;
  if (s.UltimateSpGainScalar) bag.ultGainEff += s.UltimateSpGainScalar;
  if (s.NormalAttackDamageIncrease) bag.basicDmgPct += s.NormalAttackDamageIncrease;
  if (s.NormalSkillDamageIncrease) bag.battleDmgPct += s.NormalSkillDamageIncrease;
  if (s.ComboSkillDamageIncrease) bag.comboDmgPct += s.ComboSkillDamageIncrease;
  if (s.UltimateSkillDamageIncrease) bag.ultDmgPct += s.UltimateSkillDamageIncrease;
  if (s.AllSkillDamageIncrease) {
    bag.battleDmgPct += s.AllSkillDamageIncrease;
    bag.comboDmgPct += s.AllSkillDamageIncrease;
    bag.ultDmgPct += s.AllSkillDamageIncrease;
  }
  if (s.PhysicalDamageIncrease) bag.physDmgPct += s.PhysicalDamageIncrease;
  if (s.CrystAndPulseDamageIncrease) {
    bag.cryoDmgPct += s.CrystAndPulseDamageIncrease;
    bag.electricDmgPct += s.CrystAndPulseDamageIncrease;
  }
  if (s.FireAndNaturalDamageIncrease) {
    bag.heatDmgPct += s.FireAndNaturalDamageIncrease;
    bag.natureDmgPct += s.FireAndNaturalDamageIncrease;
  }
  if (s.DamageToBrokenUnitIncrease) bag.staggerDmgPct += s.DamageToBrokenUnitIncrease;
  if (s.HealOutputIncrease) bag.healOutPct += s.HealOutputIncrease;
}

export function bakeGearLoadoutStats(
  body: GearPieceRaw,
  gloves: GearPieceRaw,
  kit1: GearPieceRaw,
  kit2: GearPieceRaw,
  artifice: GearArtifice
): GearStatVector {
  const tmp = createEmptyStatBag();
  applyGearPieceStats(tmp, body, artifice);
  applyGearPieceStats(tmp, gloves, artifice);
  applyGearPieceStats(tmp, kit1, artifice);
  applyGearPieceStats(tmp, kit2, artifice);
  return {
    str: tmp.str,
    agi: tmp.agi,
    int: tmp.int,
    wil: tmp.wil,
    mainAttrPct: tmp.mainAttrPct,
    subAttrPct: tmp.subAttrPct,
    critRate: tmp.critRate,
    artsIntensity: tmp.artsIntensity,
    ultGainEff: tmp.ultGainEff,
    basicDmgPct: tmp.basicDmgPct,
    battleDmgPct: tmp.battleDmgPct,
    comboDmgPct: tmp.comboDmgPct,
    ultDmgPct: tmp.ultDmgPct,
    physDmgPct: tmp.physDmgPct,
    heatDmgPct: tmp.heatDmgPct,
    electricDmgPct: tmp.electricDmgPct,
    cryoDmgPct: tmp.cryoDmgPct,
    natureDmgPct: tmp.natureDmgPct,
    staggerDmgPct: tmp.staggerDmgPct,
    healOutPct: tmp.healOutPct,
  };
}

export function applyBakedGearStats(bag: StatBag, v: GearStatVector): void {
  bag.str += v.str;
  bag.agi += v.agi;
  bag.int += v.int;
  bag.wil += v.wil;
  bag.mainAttrPct += v.mainAttrPct;
  bag.subAttrPct += v.subAttrPct;
  bag.critRate += v.critRate;
  bag.artsIntensity += v.artsIntensity;
  bag.ultGainEff += v.ultGainEff;
  bag.basicDmgPct += v.basicDmgPct;
  bag.battleDmgPct += v.battleDmgPct;
  bag.comboDmgPct += v.comboDmgPct;
  bag.ultDmgPct += v.ultDmgPct;
  bag.physDmgPct += v.physDmgPct;
  bag.heatDmgPct += v.heatDmgPct;
  bag.electricDmgPct += v.electricDmgPct;
  bag.cryoDmgPct += v.cryoDmgPct;
  bag.natureDmgPct += v.natureDmgPct;
  bag.staggerDmgPct += v.staggerDmgPct;
  bag.healOutPct += v.healOutPct;
}

export interface MemberContext {
  op: OperatorRaw;
  baseStats: OperatorStats;
  kit: OperatorKit;
  isControlled: boolean;
  comboTriggered: boolean;
  selfInflictMask: number;
  selfConsumeMask: number;
  teamStatusMask: number;
  battleInflictMask: number;
  comboInflictMask: number;
  ultInflictMask: number;
  battleConsumeMask: number;
  comboConsumeMask: number;
  hasHeatSuscBuff: boolean;
  targetMode: TargetMode;
  kitCritRateAvg: number;
  battleCasts: number;
  comboCasts: number;
  estUltCasts: number;
  totalTeamBsCasts: number;
  avgVulnStacks: number;
  maxVulnStacksWindow: number;
  vulnProcFrac: number;
  vulnPer30s: number;
  vulnConsumersCount: number;
  consumedReactionLevel: number;
  consumedInflictStacks: number;
  selfArtsInflictPer30s: number;
  selfArtsBurstPer30s: number;
  selfReactionAppsPer30s: number;
  selfReactionConsumesPer30s: number;
  selfPhysStatusAppsPer30s: number;
  selfVulnAppsPer30s: number;
  selfLiftAppsPer30s: number;
  selfHeatInflictPer30s: number;
  selfCrystalOrSolidPer30s: number;
  combustAndCorrodePer30s: number;
}

const STANZA_KEY_BY_EL: Record<Element, string> = {
  Physical: 'wpn_stanza_Physical',
  Heat: 'wpn_stanza_Heat',
  Electric: 'wpn_stanza_Electric',
  Cryo: 'wpn_stanza_Cryo',
  Nature: 'wpn_stanza_Nature',
};

const STANZA_LABEL_BY_EL: Record<Element, string> = {
  Physical: 'Stanza of Memorials (+Non-Physical ATK)',
  Heat: 'Stanza of Memorials (+Non-Heat ATK)',
  Electric: 'Stanza of Memorials (+Non-Electric ATK)',
  Cryo: 'Stanza of Memorials (+Non-Cryo ATK)',
  Nature: 'Stanza of Memorials (+Non-Nature ATK)',
};

/**
 * Zero-closure 3-piece Gold T4 gear suit bonus applier.
 */
export function applySuitBonus(bag: StatBag, suit: GearSuitRaw | null, ctx: MemberContext): void {
  if (!suit) return;
  const bb = suit.bb;
  const selfInf = ctx.selfInflictMask;
  const selfCon = ctx.selfConsumeMask;
  const teamMask = ctx.teamStatusMask;

  switch (suit.id) {
    case 'suit_atb01':
      bag.comboCdr += 1 - (bb.comboskill_cooldown ?? 0.85);
      if ((selfInf & STATUS_BIT.sp_recover) !== 0) {
        pushNsBuff(bag, 'suit_atb01', 'Frontiers (+16% Team DMG)', 'teamAllDmgPct', bb.dmg_up ?? 0.16);
      }
      break;

    case 'suit_usp02':
      if ((selfInf & AMP_PROT_SUSC_WEAK_MASK) !== 0) {
        pushNsBuff(
          bag,
          'suit_usp02',
          'Eternal Xiranite (+16% Teammates DMG)',
          'teamAllDmgPct',
          bb.dmg_up ?? 0.16,
          true
        );
      }
      break;

    case 'suit_pulse_cryst01':
      bag.artsIntensity += bb.phy_spell_up ?? 30;
      if ((selfInf & STATUS_BIT.electrification) !== 0 && ctx.selfReactionAppsPer30s > 0) {
        const up = Math.min(0.88, (ctx.selfReactionAppsPer30s * (bb.duration ?? 10)) / 30);
        bag.electricDmgPct += (bb.pulse_dmg_up ?? 0.5) * Math.max(0.55, up);
      }
      if ((selfInf & STATUS_BIT.solidification) !== 0 && ctx.selfReactionAppsPer30s > 0) {
        const up = Math.min(0.88, (ctx.selfReactionAppsPer30s * (bb.duration2 ?? 10)) / 30);
        bag.cryoDmgPct += (bb.cryst_dmg_up ?? 0.5) * Math.max(0.55, up);
      }
      break;

    case 'suit_fire_natr01':
      bag.artsIntensity += bb.phy_spell_up ?? 30;
      if ((selfInf & STATUS_BIT.combustion) !== 0 && ctx.selfReactionAppsPer30s > 0) {
        const up = Math.min(0.88, (ctx.selfReactionAppsPer30s * (bb.duration ?? 10)) / 30);
        bag.heatDmgPct += (bb.fire_dmg_up ?? 0.5) * up;
      }
      if ((selfInf & STATUS_BIT.corrosion) !== 0 && ctx.selfReactionAppsPer30s > 0) {
        const up = Math.min(0.88, (ctx.selfReactionAppsPer30s * (bb.duration2 ?? 10)) / 30);
        bag.natureDmgPct += (bb.nature_dmg_up ?? 0.5) * up;
      }
      break;

    case 'suit_criti01': {
      bag.critRate += bb.crit_up ?? 0.05;
      const effCrit = Math.min(
        1,
        Math.max(0.05, ctx.baseStats.critRate + bag.critRate + ctx.kitCritRateAvg)
      );
      const hitsPer5s = ctx.isControlled
        ? ctx.op.id === 'chr_0017_yvonne'
          ? 14.0
          : 7.5
        : 2.5;
      const avgStacks = Math.min(bb.max_stack ?? 5, hitsPer5s * effCrit);
      bag.atkPct += (bb.atk_up ?? 0.05) * avgStacks;
      if (avgStacks >= 3.8) {
        bag.critRate += (bb.crit_up2 ?? 0.05) * Math.min(1, (avgStacks - 3.5) / 1.5);
      }
      break;
    }

    case 'suit_burst01': {
      const skUp = bb.skill_dmg_up ?? 0.2;
      bag.battleDmgPct += skUp;
      bag.comboDmgPct += skUp;
      bag.ultDmgPct += skUp;
      const cond = bb.stack_cond ?? 2;
      if (ctx.selfArtsInflictPer30s >= cond) {
        const procRate = Math.max(0, ctx.selfArtsInflictPer30s - (cond - 1));
        const uptime = Math.min(0.85, (procRate * (bb.duration ?? 15)) / 30);
        bag.artsDmgPct += (bb.spell_dmg_up ?? 0.35) * uptime;
      }
      break;
    }

    case 'suit_combo_cd01':
      bag.comboCdr += 1 - (bb.comboskill_cooldown ?? 0.85);
      if (ctx.comboTriggered && ctx.comboCasts > 0) {
        const avgStacks = Math.min(bb.max_stack ?? 2, (ctx.comboCasts * (bb.duration ?? 15)) / 30);
        const bonus = (bb.spell_up ?? 0.2) * avgStacks;
        bag.battleDmgPct += bonus;
        bag.comboDmgPct += bonus;
        bag.ultDmgPct += bonus;
      }
      break;

    case 'suit_attri01':
      bag.atkPct += bb.atk_up ?? 0.15;
      if (ctx.comboTriggered && ctx.comboCasts > 0 && ctx.battleCasts > 0) {
        const avgStacksPerBs = Math.min(
          bb.max_stack ?? 2,
          ctx.comboCasts / Math.max(0.5, ctx.battleCasts)
        );
        bag.battleDmgPct += (bb.dmg_up ?? 0.3) * avgStacksPerBs;
      }
      break;

    case 'suit_atk02':
      bag.atkPct += bb.atk_up ?? 0.15;
      if (ctx.comboTriggered && ctx.comboCasts > 0) {
        const avgStacksPerCombo = Math.min(
          bb.max_stack ?? 3,
          ctx.totalTeamBsCasts / Math.max(0.5, ctx.comboCasts)
        );
        bag.comboDmgPct += (bb.dmg_up ?? 0.2) * avgStacksPerCombo;
      }
      break;

    case 'suit_expend_spell01':
      bag.atkPct += bb.atk_up ?? 0.1;
      if (
        (selfCon & (STATUS_BIT.electrification | STATUS_BIT.corrosion)) !== 0 &&
        ctx.selfReactionConsumesPer30s > 0
      ) {
        const avgStacks = Math.min(
          bb.max_stack ?? 3,
          ctx.selfReactionConsumesPer30s * ctx.consumedReactionLevel * ((bb.duration ?? 25) / 30)
        );
        const bonus = (bb.spell_dmg_up ?? 0.15) * avgStacks;
        bag.electricDmgPct += bonus;
        bag.natureDmgPct += bonus;
      }
      break;

    case 'suit_spellburst':
      bag.artsDmgPct += bb.spell_dmg_up ?? 0.16;
      if ((ctx.op.element === 'Nature' || ctx.op.element === 'Cryo') && ctx.selfArtsBurstPer30s > 0) {
        const avgStacks = Math.min(
          bb.max_stack ?? 3,
          ctx.selfArtsBurstPer30s * ((bb.duration ?? 20) / 30)
        );
        bag.artsIntensity += (bb.phy_spell_up ?? 16) * avgStacks;
      }
      break;

    case 'suit_poise01':
      bag.atkPct += bb.atk_up ?? 0.08;
      if ((selfInf & VULN_APPLY_MASK) !== 0 && ctx.selfVulnAppsPer30s > 0) {
        const stacks = Math.min(bb.max_stack ?? 4, ctx.selfVulnAppsPer30s * ((bb.duration ?? 15) / 30));
        const bonus4 = ctx.maxVulnStacksWindow >= 3.3 ? (bb.phy_dmg_up2 ?? 0.16) * 0.55 : 0;
        bag.physDmgPct += (bb.phy_dmg_up ?? 0.08) * stacks + bonus4;
      }
      break;

    case 'suit_crush_fracture': {
      // Grizzled Edge: +8% ATK; Crush/Breach grants 6% × MAX Vuln stacks consumed for 20s (×1.5 on Susc/Crystal/Stagger!)
      bag.atkPct += bb.atk_up ?? 0.08;
      const crushBreachMask = STATUS_BIT.crush | STATUS_BIT.breach;
      if ((selfInf & crushBreachMask) !== 0 && ctx.maxVulnStacksWindow > 0.4) {
        const stacks = Math.min(4, ctx.maxVulnStacksWindow);
        const hasSpecial = (teamMask & (STATUS_BIT.originium_crystal | STATUS_BIT.susceptibility)) !== 0;
        const mult = hasSpecial ? (bb.special_multi ?? 1.5) : 1.15;
        const rawCasts =
          ((ctx.battleInflictMask & crushBreachMask) !== 0 ? ctx.battleCasts : 0) +
          (ctx.comboTriggered && (ctx.comboInflictMask & crushBreachMask) !== 0 ? ctx.comboCasts : 0);
        const triggerCasts = Math.min(rawCasts, ctx.vulnPer30s * (ctx.isControlled ? 0.65 : 0.45));
        const up = Math.min(0.95, (triggerCasts * (bb.duration ?? 20)) / 30);
        bag.physDmgPct += (bb.phy_dmg_up_perstack ?? 0.06) * stacks * mult * up;
      }
      break;
    }

    case 'suit_phy01':
      bag.staggerEffPct += bb.poise_up ?? 0.2;
      if ((selfInf & PHYS_STATUS_MASK) !== 0 && ctx.selfPhysStatusAppsPer30s > 0) {
        const maxProcs = 30 / (bb.duration ?? 15);
        const procs = Math.min(maxProcs, ctx.selfPhysStatusAppsPer30s);
        bag.physProcMultPer30s += (bb.atk_scale ?? 2.5) * procs;
        bag.extraPoisePer30s += (bb.poise ?? 10) * procs;
      }
      break;

    case 'suit_heal01':
      bag.healOutPct += bb.heal_up ?? 0.2;
      break;
  }
}

function getWeaponBb(
  skill: WeaponRaw['skills'][number],
  weaponPot: number,
  hasEssence: boolean
): Record<string, number> {
  const p = Math.max(0, Math.min(5, Math.floor(weaponPot || 0)));
  if (hasEssence && skill.bbByPotEssence && skill.bbByPotEssence[p]) {
    return skill.bbByPotEssence[p];
  }
  if (!hasEssence && skill.bbByPotNoEssence && skill.bbByPotNoEssence[p]) {
    return skill.bbByPotNoEssence[p];
  }
  if (!hasEssence) return skill.bbNoEssence;
  return p >= 5 ? skill.bbP5Essence : skill.bbP0Essence;
}

export function getWeaponSkillBoundsForLevel(
  weapon: WeaponRaw,
  weaponLevel: number
): { lower: [number, number, number]; upper: [number, number, number] } {
  const lv = Math.max(1, Math.min(90, weaponLevel || 90));
  const btList = weapon.skillBoundsByBt;
  if (btList && btList.length > 0) {
    // Breakthrough thresholds in Endfield: Lv1-20 (btLv 1), 21-40 (btLv 20), 41-60 (btLv 40), 61-80 (btLv 60), 81-90 (btLv 80)
    const targetBtLv = lv > 80 ? 80 : lv > 60 ? 60 : lv > 40 ? 40 : lv > 20 ? 20 : 1;
    let chosen = btList[btList.length - 1];
    for (let i = 0; i < btList.length; i++) {
      if (btList[i].lv === targetBtLv) {
        chosen = btList[i];
        break;
      }
      if (btList[i].lv <= targetBtLv) {
        chosen = btList[i];
      }
    }
    return {
      lower: [chosen.lower[0] ?? 1, chosen.lower[1] ?? 1, chosen.lower[2] ?? 1],
      upper: [chosen.upper[0] ?? 9, chosen.upper[1] ?? 9, chosen.upper[2] ?? 4],
    };
  }
  if (lv > 80) return { lower: [3, 3, 1], upper: [9, 9, 4] };
  if (lv > 60) return { lower: [3, 2, 1], upper: [8, 7, 4] };
  if (lv > 40) return { lower: [2, 2, 1], upper: [6, 6, 4] };
  if (lv > 20) return { lower: [2, 1, 1], upper: [5, 4, 4] };
  return { lower: [1, 1, 1], upper: [3, 3, 4] };
}

export function getWeaponSkillBbAtLevel(
  skill: WeaponRaw['skills'][number],
  skillLevel: number
): Record<string, number> {
  if (skill.bbByLevel && skill.bbByLevel.length > 0) {
    const idx = Math.max(0, Math.min(skill.bbByLevel.length - 1, Math.round(skillLevel) - 1));
    return skill.bbByLevel[idx];
  }
  return skillLevel <= 3 ? skill.bbNoEssence : skill.bbP0Essence;
}

interface BakedWeaponData {
  str: number;
  agi: number;
  int: number;
  wil: number;
  mainAttrFlat: number;
  atkPct: number;
  critRate: number;
  artsIntensity: number;
  ultGainEff: number;
  physDmgPct: number;
  artsDmgPct: number;
  heatDmgPct: number;
  electricDmgPct: number;
  cryoDmgPct: number;
  natureDmgPct: number;
  healOutPct: number;
  mainAttrPct: number;
  subAttrPct: number;
  allAttrPct: number;
  s3Id: string;
  s3Bb: Record<string, number> | null;
  s3HasWhenOrAfter: boolean;
  s3HasBattle: boolean;
  s3HasUlt: boolean;
  s3HasCombo: boolean;
}

type CachedWeaponRaw = WeaponRaw & {
  _bakedSlots?: Array<BakedWeaponData | undefined>;
};

function getBakedWeaponData(
  weapon: WeaponRaw,
  weaponPot: number,
  hasEssence: boolean
): BakedWeaponData {
  const p = weaponPot <= 0 ? 0 : weaponPot >= 5 ? 5 : weaponPot | 0;
  const slotIdx = p * 2 + (hasEssence ? 1 : 0);
  const cw = weapon as CachedWeaponRaw;
  let slots = cw._bakedSlots;
  if (slots) {
    const hit = slots[slotIdx];
    if (hit) return hit;
  } else {
    slots = new Array<BakedWeaponData | undefined>(12);
    cw._bakedSlots = slots;
  }

  const out: BakedWeaponData = {
    str: 0,
    agi: 0,
    int: 0,
    wil: 0,
    mainAttrFlat: 0,
    atkPct: 0,
    critRate: 0,
    artsIntensity: 0,
    ultGainEff: 0,
    physDmgPct: 0,
    artsDmgPct: 0,
    heatDmgPct: 0,
    electricDmgPct: 0,
    cryoDmgPct: 0,
    natureDmgPct: 0,
    healOutPct: 0,
    mainAttrPct: 0,
    subAttrPct: 0,
    allAttrPct: 0,
    s3Id: '',
    s3Bb: null,
    s3HasWhenOrAfter: false,
    s3HasBattle: false,
    s3HasUlt: false,
    s3HasCombo: false,
  };

  for (let i = 0; i < 2 && i < weapon.skills.length; i++) {
    const bb = getWeaponBb(weapon.skills[i], p, hasEssence);
    if (bb.str) out.str += bb.str;
    if (bb.agi) out.agi += bb.agi;
    if (bb.wisd) out.int += bb.wisd;
    if (bb.will) out.wil += bb.will;
    if (bb.mainattr) out.mainAttrFlat += bb.mainattr;
    if (bb.atk) out.atkPct += bb.atk;
    if (bb.crirate) out.critRate += bb.crirate;
    if (bb.physpell) out.artsIntensity += bb.physpell;
    if (bb.usgs) out.ultGainEff += bb.usgs;
    if (bb.phydam) out.physDmgPct += bb.phydam;
    if (bb.spelldam) out.artsDmgPct += bb.spelldam;
    if (bb.firedam) out.heatDmgPct += bb.firedam;
    if (bb.electrondam) out.electricDmgPct += bb.electrondam;
    if (bb.crystdam) out.cryoDmgPct += bb.crystdam;
    if (bb.naturaldam) out.natureDmgPct += bb.naturaldam;
    if (bb.heal) out.healOutPct += bb.heal;
  }

  if (weapon.skills.length >= 3) {
    const sk3 = weapon.skills[2];
    const bb = getWeaponBb(sk3, p, hasEssence);
    const desc = sk3.desc.toLowerCase();
    out.s3Id = sk3.id;
    out.s3Bb = bb;
    out.s3HasWhenOrAfter = desc.includes('when') || desc.includes('after');
    out.s3HasBattle = desc.includes('battle skill');
    out.s3HasUlt = desc.includes('ultimate');
    out.s3HasCombo = desc.includes('combo');

    if (bb.primary_attr_up) out.mainAttrPct += bb.primary_attr_up;
    if (bb.second_attr_up) out.subAttrPct += bb.second_attr_up;
    if (bb.all_attr_up && !out.s3HasWhenOrAfter) {
      if (desc.includes('main attribute')) out.mainAttrPct += bb.all_attr_up;
      else out.allAttrPct += bb.all_attr_up;
    }
    if (bb.ultimate_gain_up) out.ultGainEff += bb.ultimate_gain_up;
    if (bb.heal_up && !desc.includes('when the wielder')) out.healOutPct += bb.heal_up;
  }

  slots[slotIdx] = out;
  return out;
}

const S_EXACT_BAKED: BakedWeaponData = {
  str: 0,
  agi: 0,
  int: 0,
  wil: 0,
  mainAttrFlat: 0,
  atkPct: 0,
  critRate: 0,
  artsIntensity: 0,
  ultGainEff: 0,
  physDmgPct: 0,
  artsDmgPct: 0,
  heatDmgPct: 0,
  electricDmgPct: 0,
  cryoDmgPct: 0,
  natureDmgPct: 0,
  healOutPct: 0,
  mainAttrPct: 0,
  subAttrPct: 0,
  allAttrPct: 0,
  s3Id: '',
  s3Bb: null,
  s3HasWhenOrAfter: false,
  s3HasBattle: false,
  s3HasUlt: false,
  s3HasCombo: false,
};

function populateBakedWeaponInto(
  out: BakedWeaponData,
  weapon: WeaponRaw,
  bb0: Record<string, number> | null,
  bb1: Record<string, number> | null,
  bb2: Record<string, number> | null
): void {
  out.str = 0;
  out.agi = 0;
  out.int = 0;
  out.wil = 0;
  out.mainAttrFlat = 0;
  out.atkPct = 0;
  out.critRate = 0;
  out.artsIntensity = 0;
  out.ultGainEff = 0;
  out.physDmgPct = 0;
  out.artsDmgPct = 0;
  out.heatDmgPct = 0;
  out.electricDmgPct = 0;
  out.cryoDmgPct = 0;
  out.natureDmgPct = 0;
  out.healOutPct = 0;
  out.mainAttrPct = 0;
  out.subAttrPct = 0;
  out.allAttrPct = 0;
  out.s3Id = '';
  out.s3Bb = null;
  out.s3HasWhenOrAfter = false;
  out.s3HasBattle = false;
  out.s3HasUlt = false;
  out.s3HasCombo = false;

  for (let i = 0; i < 2; i++) {
    const bb = i === 0 ? bb0 : bb1;
    if (!bb) continue;
    if (bb.str) out.str += bb.str;
    if (bb.agi) out.agi += bb.agi;
    if (bb.wisd) out.int += bb.wisd;
    if (bb.will) out.wil += bb.will;
    if (bb.mainattr) out.mainAttrFlat += bb.mainattr;
    if (bb.atk) out.atkPct += bb.atk;
    if (bb.crirate) out.critRate += bb.crirate;
    if (bb.physpell) out.artsIntensity += bb.physpell;
    if (bb.usgs) out.ultGainEff += bb.usgs;
    if (bb.phydam) out.physDmgPct += bb.phydam;
    if (bb.spelldam) out.artsDmgPct += bb.spelldam;
    if (bb.firedam) out.heatDmgPct += bb.firedam;
    if (bb.electrondam) out.electricDmgPct += bb.electrondam;
    if (bb.crystdam) out.cryoDmgPct += bb.crystdam;
    if (bb.naturaldam) out.natureDmgPct += bb.naturaldam;
    if (bb.heal) out.healOutPct += bb.heal;
  }

  if (weapon.skills.length >= 3 && bb2) {
    const sk3 = weapon.skills[2];
    const desc = sk3.desc.toLowerCase();
    out.s3Id = sk3.id;
    out.s3Bb = bb2;
    out.s3HasWhenOrAfter = desc.includes('when') || desc.includes('after');
    out.s3HasBattle = desc.includes('battle skill');
    out.s3HasUlt = desc.includes('ultimate');
    out.s3HasCombo = desc.includes('combo');

    if (bb2.primary_attr_up) out.mainAttrPct += bb2.primary_attr_up;
    if (bb2.second_attr_up) out.subAttrPct += bb2.second_attr_up;
    if (bb2.all_attr_up && !out.s3HasWhenOrAfter) {
      if (desc.includes('main attribute')) out.mainAttrPct += bb2.all_attr_up;
      else out.allAttrPct += bb2.all_attr_up;
    }
    if (bb2.ultimate_gain_up) out.ultGainEff += bb2.ultimate_gain_up;
    if (bb2.heal_up && !desc.includes('when the wielder')) out.healOutPct += bb2.heal_up;
  }
}

/**
 * Exact per-skill SkillPatchTable weapon skill applier supporting any weapon level (BT1..BT5),
 * any potential (P0..P5), and any per-slot Essence ranks [r0, r1, r2] with zero heap allocation.
 */
export function applyWeaponSkillsExact(
  bag: StatBag,
  weapon: WeaponRaw,
  weaponPot: number,
  weaponLevel: number,
  essenceRanks: [number, number, number] | null,
  defaultHasEssence: boolean,
  ctx: MemberContext
): void {
  const lv = weaponLevel || 90;
  const has3 = weapon.skills.length >= 3;

  // Fast cached path for standard Lv90 weapons at 0/0/0 or full 6/6/3 Essence
  if (lv > 80) {
    if (!essenceRanks) {
      applyWeaponSkills(bag, weapon, weaponPot, defaultHasEssence, ctx);
      return;
    }
    const r0 = essenceRanks[0] || 0;
    const r1 = essenceRanks[1] || 0;
    const r2 = has3 ? essenceRanks[2] || 0 : 0;
    if (r0 <= 0 && r1 <= 0 && r2 <= 0) {
      applyWeaponSkills(bag, weapon, weaponPot, false, ctx);
      return;
    }
    if (r0 >= 6 && r1 >= 6 && (!has3 || r2 >= 3)) {
      applyWeaponSkills(bag, weapon, weaponPot, true, ctx);
      return;
    }
  }

  const p = weaponPot <= 0 ? 0 : weaponPot >= 5 ? 5 : weaponPot | 0;
  const bounds = getWeaponSkillBoundsForLevel(weapon, lv);

  const lv0 = essenceRanks
    ? Math.min(bounds.upper[0], bounds.lower[0] + Math.max(0, essenceRanks[0] || 0))
    : defaultHasEssence
      ? bounds.upper[0]
      : bounds.lower[0];
  const lv1 = essenceRanks
    ? Math.min(bounds.upper[1], bounds.lower[1] + Math.max(0, essenceRanks[1] || 0))
    : defaultHasEssence
      ? bounds.upper[1]
      : bounds.lower[1];
  const lv2 = has3
    ? essenceRanks
      ? Math.min(bounds.upper[2] + p, bounds.lower[2] + p + Math.max(0, essenceRanks[2] || 0))
      : defaultHasEssence
        ? bounds.upper[2] + p
        : bounds.lower[2] + p
    : 0;

  const bb0 = weapon.skills[0] ? getWeaponSkillBbAtLevel(weapon.skills[0], lv0) : null;
  const bb1 = weapon.skills[1] ? getWeaponSkillBbAtLevel(weapon.skills[1], lv1) : null;
  const bb2 = has3 ? getWeaponSkillBbAtLevel(weapon.skills[2], lv2) : null;

  populateBakedWeaponInto(S_EXACT_BAKED, weapon, bb0, bb1, bb2);
  applyBakedWeaponData(bag, S_EXACT_BAKED, ctx);
}

/**
 * Zero-closure, zero-string-allocation weapon skill applier.
 */
export function applyWeaponSkills(
  bag: StatBag,
  weapon: WeaponRaw,
  weaponPot: number,
  hasEssence: boolean,
  ctx: MemberContext
): void {
  const bw = getBakedWeaponData(weapon, weaponPot, hasEssence);
  applyBakedWeaponData(bag, bw, ctx);
}

export interface TimelineWeaponSuitConfig {
  s3Id: string;
  s3Bb: Record<string, number> | null;
  suitId: string | null;
  suitBb: Record<string, number> | null;
}

/**
 * Applies ONLY unconditional pre-combat static passives from Weapon (Skills 0, 1, and unconditional
 * Skill 2 passives) and 3pc Gear Suit into `bag`, returning the exact resolved Skill-3 & Suit
 * blackboards so `timelineSim.ts` can trigger finite-duration combat buffs at exact event timestamps
 * with zero steady-state uptime leakage or double-counting.
 */
export function applyStaticWeaponAndSuitPassives(
  bag: StatBag,
  op: OperatorRaw,
  weapon: WeaponRaw,
  weaponPot: number,
  weaponLevel: number,
  essenceRanks: [number, number, number] | null,
  defaultHasEssence: boolean,
  suit: GearSuitRaw | null
): TimelineWeaponSuitConfig {
  const lv = weaponLevel || 90;
  const has3 = weapon.skills.length >= 3;
  const p = weaponPot <= 0 ? 0 : weaponPot >= 5 ? 5 : weaponPot | 0;

  let bw: BakedWeaponData;
  if (lv > 80 && !essenceRanks) {
    bw = getBakedWeaponData(weapon, p, defaultHasEssence);
  } else if (
    lv > 80 &&
    essenceRanks &&
    (essenceRanks[0] || 0) <= 0 &&
    (essenceRanks[1] || 0) <= 0 &&
    (!has3 || (essenceRanks[2] || 0) <= 0)
  ) {
    bw = getBakedWeaponData(weapon, p, false);
  } else if (
    lv > 80 &&
    essenceRanks &&
    (essenceRanks[0] || 0) >= 6 &&
    (essenceRanks[1] || 0) >= 6 &&
    (!has3 || (essenceRanks[2] || 0) >= 3)
  ) {
    bw = getBakedWeaponData(weapon, p, true);
  } else {
    const bounds = getWeaponSkillBoundsForLevel(weapon, lv);
    const lv0 = essenceRanks
      ? Math.min(bounds.upper[0], bounds.lower[0] + Math.max(0, essenceRanks[0] || 0))
      : defaultHasEssence
        ? bounds.upper[0]
        : bounds.lower[0];
    const lv1 = essenceRanks
      ? Math.min(bounds.upper[1], bounds.lower[1] + Math.max(0, essenceRanks[1] || 0))
      : defaultHasEssence
        ? bounds.upper[1]
        : bounds.lower[1];
    const lv2 = has3
      ? essenceRanks
        ? Math.min(bounds.upper[2] + p, bounds.lower[2] + p + Math.max(0, essenceRanks[2] || 0))
        : defaultHasEssence
          ? bounds.upper[2] + p
          : bounds.lower[2] + p
      : 0;
    const bb0 = weapon.skills[0] ? getWeaponSkillBbAtLevel(weapon.skills[0], lv0) : null;
    const bb1 = weapon.skills[1] ? getWeaponSkillBbAtLevel(weapon.skills[1], lv1) : null;
    const bb2 = has3 ? getWeaponSkillBbAtLevel(weapon.skills[2], lv2) : null;
    populateBakedWeaponInto(S_EXACT_BAKED, weapon, bb0, bb1, bb2);
    bw = S_EXACT_BAKED;
  }

  // 1. Always-active Skills 0 & 1 + unconditional Skill 2 attribute/gain/heal lines
  bag.str += bw.str;
  bag.agi += bw.agi;
  bag.int += bw.int;
  bag.wil += bw.wil;
  if (bw.mainAttrFlat !== 0) {
    if (op.mainAttr === 'str') bag.str += bw.mainAttrFlat;
    else if (op.mainAttr === 'agi') bag.agi += bw.mainAttrFlat;
    else if (op.mainAttr === 'int') bag.int += bw.mainAttrFlat;
    else bag.wil += bw.mainAttrFlat;
  }
  bag.atkPct += bw.atkPct;
  bag.critRate += bw.critRate;
  bag.artsIntensity += bw.artsIntensity;
  bag.ultGainEff += bw.ultGainEff;
  bag.physDmgPct += bw.physDmgPct;
  bag.artsDmgPct += bw.artsDmgPct;
  bag.heatDmgPct += bw.heatDmgPct;
  bag.electricDmgPct += bw.electricDmgPct;
  bag.cryoDmgPct += bw.cryoDmgPct;
  bag.natureDmgPct += bw.natureDmgPct;
  bag.healOutPct += bw.healOutPct;
  bag.mainAttrPct += bw.mainAttrPct;
  bag.subAttrPct += bw.subAttrPct;
  bag.allAttrPct += bw.allAttrPct;

  // 2. Unconditional permanent passive lines on Weapon Skill 3 (excluding all timed/conditional procs)
  const bb = bw.s3Bb;
  if (bb) {
    switch (bw.s3Id) {
      case 'sk_wpn_funnel_0009': // Oblivion
      case 'sk_wpn_lance_0004': // Chimeric Justice
      case 'sk_wpn_pistol_0006': // Opus: The Living
      case 'sk_wpn_pistol_0005': // Navigator
        bag.critRate += bb.crit_up ?? 0;
        break;
      case 'sk_wpn_funnel_0004': // Wild Wanderer
      case 'sk_wpn_funnel_0007': // Monaihe
      case 'sk_wpn_funnel_0020': // Suffering's End
      case 'sk_wpn_sword_0021': // Grand Vision
      case 'sk_wpn_sword_0025': // Lunar Calling
      case 'sk_wpn_claym_0014': // Ancient Canal
        bag.artsIntensity += bb.phy_spell_up ?? 0;
        break;
      case 'sk_wpn_sword_0007': // Fortmaker
        bag.atkPct += bb.atk_up ?? 0;
        bag.artsIntensity += bb.phy_spell_up ?? 0;
        break;
      case 'sk_wpn_funnel_0015': // Lone Barge
      case 'sk_wpn_lance_0016': // Golden Age
        bag.electricDmgPct += bb.pulse_dmg_up ?? 0;
        break;
      case 'sk_wpn_funnel_0016': // Type 42: Solemn Phalanx
      case 'sk_wpn_funnel_0017': // Flickers in the Mist
      case 'sk_wpn_funnel_0006': // Opus: Etch Figure
      case 'sk_wpn_sword_0010': // Umbral Torch
      case 'sk_wpn_sword_0017': // Glorious Memory
      case 'sk_wpn_sword_0020': // Finchaser 3.0
      case 'sk_wpn_sword_0012': // Thermite Cutter
      case 'sk_wpn_sword_0013': // Eminent Repute
      case 'sk_wpn_sword_0024': // Complexed Industry
      case 'sk_wpn_sword_0022': // Lupine Scarlet
      case 'sk_wpn_lance_0010': // Valiant
      case 'sk_wpn_claym_0018': // Jade Vessel
      case 'sk_wpn_pistol_0007': // Home Longing
      case 'sk_wpn_pistol_0012': // OBJ Velocitous
        bag.atkPct += bb.atk_up ?? 0;
        break;
      case 'sk_wpn_sword_0005': // Sundering Steel
        bag.atkPct += bb.atk_up1 ?? 0;
        break;
      case 'sk_wpn_funnel_0011': // Delivery Guaranteed
      case 'sk_wpn_funnel_0018': // Junction Point
      case 'sk_wpn_lance_0018': // Raid Comet
        bag.natureDmgPct += bb.nature_dmg_up ?? 0;
        break;
      case 'sk_wpn_funnel_0019': // Umbra of Frigid Eventide
      case 'sk_wpn_sword_0014': // White Night Nova
      case 'sk_wpn_lance_0011': // JET
      case 'sk_wpn_pistol_0008': // Wedge
      case 'sk_wpn_pistol_0009': // Clannibal
        bag.artsDmgPct += bb.spell_dmg_up ?? 0;
        break;
      case 'sk_wpn_sword_0016': // Never Rest
      case 'sk_wpn_claym_0016': // Phantom Pain
      case 'sk_wpn_claym_0017': // Amaranthine Tassel
        bag.physDmgPct += bb.phy_dmg_up ?? 0;
        break;
      case 'sk_wpn_claym_0004': // Exemplar
        bag.physDmgPct += bb.phy_damage_up ?? 0;
        break;
      case 'sk_wpn_sword_0006': // Forgeborn Scathe
      case 'sk_wpn_lance_0007': // Beacon of Duty
        bag.heatDmgPct += bb.fire_dmg_up ?? 0;
        break;
      case 'sk_wpn_pistol_0010': // Artzy Tyrannical
      case 'sk_wpn_pistol_0011': // Brigand's Calling
        bag.cryoDmgPct += bb.cryst_dmg_up ?? 0;
        break;
      case 'sk_wpn_sword_0011': // Rapid Ascent
        bag.physBsUltDmgPct += bb.phy_dmg_up ?? 0;
        break;
      case 'sk_wpn_sword_0015': // Aspirant
        bag.ultDmgPct += bb.dmg_up ?? 0;
        break;
      case 'sk_wpn_lance_0006': // Cohesive Traction
        bag.comboDmgPct += bb.dmg_up ?? 0;
        break;
      case 'sk_wpn_pistol_0004': // Rational Farewell
        bag.battleDmgPct += bb.dmg_up ?? 0;
        break;
      case 'sk_wpn_claym_0013': { // Khravengger
        const sk = bb.dmg_up ?? 0;
        bag.battleDmgPct += sk;
        bag.comboDmgPct += sk;
        bag.ultDmgPct += sk;
        break;
      }
      case 'sk_wpn_funnel_0001':
      case 'sk_wpn_lance_0003': // >80% HP passive
        bag.atkPct += (bb.atk_up ?? 0) * 0.9;
        break;
      default:
        break;
    }
  }

  // 3. Unconditional permanent 3pc Gear Suit passives
  const sbb = suit?.bb ?? null;
  if (suit && sbb) {
    switch (suit.id) {
      case 'suit_atb01': // Frontiers
      case 'suit_combo_cd01': // Qingbo
        bag.comboCdr += 1 - (sbb.comboskill_cooldown ?? 0.85);
        break;
      case 'suit_pulse_cryst01': // Pulser Labs
      case 'suit_fire_natr01': // Hot Work
        bag.artsIntensity += sbb.phy_spell_up ?? 30;
        break;
      case 'suit_criti01': // MI Security
        bag.critRate += sbb.crit_up ?? 0.05;
        break;
      case 'suit_burst01': { // Tide Surge
        const skUp = sbb.skill_dmg_up ?? 0.2;
        bag.battleDmgPct += skUp;
        bag.comboDmgPct += skUp;
        bag.ultDmgPct += skUp;
        break;
      }
      case 'suit_attri01': // Bonekrusha
      case 'suit_atk02': // Type 50 Yinglung
        bag.atkPct += sbb.atk_up ?? 0.15;
        break;
      case 'suit_expend_spell01': // Xiranflow
        bag.atkPct += sbb.atk_up ?? 0.1;
        break;
      case 'suit_spellburst': // Deep Rampart
        bag.artsDmgPct += sbb.spell_dmg_up ?? 0.16;
        break;
      case 'suit_poise01': // Æthertech
      case 'suit_crush_fracture': // Grizzled Edge
        bag.atkPct += sbb.atk_up ?? 0.08;
        break;
      case 'suit_phy01': // Swordmancer
        bag.staggerEffPct += sbb.poise_up ?? 0.2;
        break;
      case 'suit_heal01': // Lynx
        bag.healOutPct += sbb.heal_up ?? 0.2;
        break;
      default:
        break;
    }
  }

  return {
    s3Id: bw.s3Id,
    s3Bb: bw.s3Bb ? { ...bw.s3Bb } : null,
    suitId: suit?.id ?? null,
    suitBb: sbb ? { ...sbb } : null,
  };
}

function applyBakedWeaponData(
  bag: StatBag,
  bw: BakedWeaponData,
  ctx: MemberContext
): void {

  bag.str += bw.str;
  bag.agi += bw.agi;
  bag.int += bw.int;
  bag.wil += bw.wil;
  if (bw.mainAttrFlat !== 0) {
    const ma = ctx.op.mainAttr;
    if (ma === 'str') bag.str += bw.mainAttrFlat;
    else if (ma === 'agi') bag.agi += bw.mainAttrFlat;
    else if (ma === 'int') bag.int += bw.mainAttrFlat;
    else bag.wil += bw.mainAttrFlat;
  }
  bag.atkPct += bw.atkPct;
  bag.critRate += bw.critRate;
  bag.artsIntensity += bw.artsIntensity;
  bag.ultGainEff += bw.ultGainEff;
  bag.physDmgPct += bw.physDmgPct;
  bag.artsDmgPct += bw.artsDmgPct;
  bag.heatDmgPct += bw.heatDmgPct;
  bag.electricDmgPct += bw.electricDmgPct;
  bag.cryoDmgPct += bw.cryoDmgPct;
  bag.natureDmgPct += bw.natureDmgPct;
  bag.healOutPct += bw.healOutPct;
  bag.mainAttrPct += bw.mainAttrPct;
  bag.subAttrPct += bw.subAttrPct;
  bag.allAttrPct += bw.allAttrPct;

  const bb = bw.s3Bb;
  if (!bb) return;

  const selfInf = ctx.selfInflictMask;
  const selfCon = ctx.selfConsumeMask;
  const teamMask = ctx.teamStatusMask;
  const enemyTargets = ctx.targetMode === 'aoe' ? 3 : 1;

  switch (bw.s3Id) {
    // ==================== ARTS UNITS (FUNNELS) ====================
    case 'sk_wpn_funnel_0009': { // Oblivion (6★)
      bag.critRate += bb.crit_up ?? 0;
      const ultUp = Math.min(0.88, (ctx.estUltCasts * (bb.duration ?? 15)) / 30);
      bag.artsDmgPct += (bb.spell_dmg_up ?? 0) * ultUp;
      if (ctx.comboTriggered && ctx.comboCasts > 0) {
        const cbUp = Math.min(0.9, (ctx.comboCasts * (bb.duration2 ?? 15)) / 30);
        bag.artsDmgPct += (bb.spell_dmg_up2 ?? 0) * cbUp;
      }
      break;
    }

    case 'sk_wpn_funnel_0004': { // Wild Wanderer (5★)
      bag.artsIntensity += bb.phy_spell_up ?? 0;
      if ((selfInf & STATUS_BIT.electrification) !== 0) {
        const up = Math.min(0.85, (ctx.selfReactionAppsPer30s * (bb.duration ?? 15)) / 30);
        const val = (bb.dmg_up ?? 0) * Math.max(0.65, up);
        pushNsBuff(bag, 'wpn_wild_elec', 'Wild Wanderer (+Team Electric DMG)', 'teamElectricDmgPct', val);
        pushNsBuff(bag, 'wpn_wild_phys', 'Wild Wanderer (+Team Physical DMG)', 'teamPhysDmgPct', val);
      }
      break;
    }

    case 'sk_wpn_funnel_0015': { // Lone Barge (6★)
      bag.electricDmgPct += bb.pulse_dmg_up ?? 0;
      if (ctx.kit.battle.element === 'Electric') {
        if ((selfCon & ARTS_REACTION_MASK) !== 0 && ctx.selfReactionConsumesPer30s > 0) {
          const stacks = Math.min(bb.max_stack ?? 2, ctx.selfReactionConsumesPer30s * ((bb.duration ?? 20) / 30));
          bag.battleDmgPct += (bb.pulse_dmg_up2 ?? 0) * stacks;
        }
        const ultUp = Math.min(0.9, (ctx.estUltCasts * (bb.duration2 ?? 25)) / 30);
        bag.battleDmgPct += (bb.pulse_dmg_up3 ?? 0) * ultUp;
      }
      break;
    }

    case 'sk_wpn_funnel_0016': { // Type 42: Solemn Phalanx (6★)
      bag.atkPct += bb.atk_up ?? 0;
      const curInt =
        (ctx.baseStats.int + bag.int) *
        (1 + bag.allAttrPct + (ctx.op.mainAttr === 'int' ? bag.mainAttrPct : ctx.op.subAttr === 'int' ? bag.subAttrPct : 0));
      const curWil =
        (ctx.baseStats.wil + bag.wil) *
        (1 + bag.allAttrPct + (ctx.op.mainAttr === 'wil' ? bag.mainAttrPct : ctx.op.subAttr === 'wil' ? bag.subAttrPct : 0));
      if (curInt >= curWil) {
        if ((selfInf & ARTS_INFLICT_MASK) !== 0) {
          const up = Math.min(0.9, (ctx.selfArtsInflictPer30s * (bb.duration ?? 20)) / 30);
          bag.artsDmgPct += (bb.spell_dmg_up ?? 0) * up;
        }
        if ((selfInf & STATUS_BIT.susceptibility) !== 0) {
          bag.atkPct += (bb.atk_up2 ?? 0) * 0.8;
        }
      } else {
        if (ctx.selfArtsBurstPer30s >= 0.6) {
          const up = Math.min(0.9, (ctx.selfArtsBurstPer30s * (bb.duration3 ?? 25)) / 30);
          pushNsBuff(
            bag,
            'wpn_solemn_burst',
            'Solemn Phalanx (+Enemy Arts Taken on Burst)',
            'enemyArtsTakenPct',
            (bb.spell_dmg_taken_up ?? 0) * up
          );
        }
        if ((selfInf & STATUS_BIT.susceptibility) !== 0) {
          pushNsBuff(
            bag,
            'wpn_solemn_susc',
            'Solemn Phalanx (+Enemy Arts Taken on Susc)',
            'enemyArtsTakenPct',
            (bb.spell_dmg_taken_up2 ?? bb.spell_dmg_taken_up ?? 0) * 0.85
          );
        }
      }
      break;
    }

    case 'sk_wpn_funnel_0017': // Flickers in the Mist (6★)
      bag.atkPct += bb.atk_up ?? 0;
      if ((teamMask & STATUS_BIT.amp) !== 0) {
        bag.electricDmgPct += (bb.pulse_dmg_up2 ?? 0) * 2.2;
      }
      break;

    case 'sk_wpn_funnel_0008': // Detonation Unit (6★)
      if (ctx.selfArtsBurstPer30s >= 0.6) {
        const up = Math.min(0.88, (ctx.selfArtsBurstPer30s * (bb.duration ?? 15)) / 30);
        pushNsBuff(
          bag,
          'wpn_detonation',
          'Detonation Unit (+Enemy Arts Taken)',
          'enemyArtsTakenPct',
          (bb.spell_damage_taken_up ?? 0) * up
        );
      }
      break;

    case 'sk_wpn_funnel_0006': { // Opus: Etch Figure (6★)
      bag.atkPct += bb.atk_up ?? 0;
      if ((ctx.battleInflictMask & STATUS_BIT.nature_inflict) !== 0 && ctx.battleCasts > 0) {
        const up = Math.min(0.88, (ctx.battleCasts * (bb.duration ?? 15)) / 30);
        const stacks = Math.min(bb.max_stack ?? 3, enemyTargets);
        pushNsBuff(
          bag,
          'wpn_etch',
          'Opus: Etch Figure (+Teammates Arts DMG)',
          'teamArtsDmgPct',
          ((bb.spell_dmg_up ?? 0) + (bb.spell_dmg_up2 ?? 0) * stacks) * up,
          true
        );
      }
      break;
    }

    case 'sk_wpn_funnel_0011': { // Delivery Guaranteed (6★)
      bag.natureDmgPct += bb.nature_dmg_up ?? 0;
      if (ctx.comboTriggered && (ctx.comboInflictMask & STATUS_BIT.lift) !== 0 && ctx.comboCasts > 0) {
        const up = Math.min(0.85, (ctx.comboCasts * (bb.duration ?? 15)) / 30);
        const stacks = Math.min(bb.max_stack ?? 3, enemyTargets);
        pushNsBuff(
          bag,
          'wpn_delivery',
          'Delivery Guaranteed (+Team Arts DMG)',
          'teamArtsDmgPct',
          ((bb.spell_dmg_up ?? 0) + (bb.spell_dmg_up2 ?? 0) * stacks) * up
        );
      }
      break;
    }

    case 'sk_wpn_funnel_0010': // Chivalric Virtues (6★)
      if ((selfInf & STATUS_BIT.heal) !== 0) {
        pushNsBuff(bag, 'wpn_chivalric', 'Chivalric Virtues (+Team ATK)', 'teamAtkPct', (bb.atk_up ?? 0) * 0.85);
      }
      break;

    case 'sk_wpn_funnel_0013': // Dreams of the Starry Beach (6★)
      if ((selfCon & STATUS_BIT.corrosion) !== 0 && ctx.selfReactionConsumesPer30s > 0) {
        const up = Math.min(0.9, (ctx.selfReactionConsumesPer30s * (bb.duration ?? 25)) / 30);
        pushNsBuff(
          bag,
          'wpn_starry',
          'Dreams of the Starry Beach (+Enemy Arts Taken)',
          'enemyArtsTakenPct',
          (bb.spell_dmg_taken_up ?? 0) * up
        );
      }
      break;

    case 'sk_wpn_funnel_0014': { // OBJ Arts Identifier (5★)
      const cbMask = ctx.comboInflictMask;
      if (
        ctx.comboTriggered &&
        ctx.comboCasts > 0 &&
        ((cbMask & (STATUS_BIT.arts_burst | STATUS_BIT.lift | STATUS_BIT.knockdown)) !== 0 ||
          ((cbMask & ARTS_INFLICT_MASK) !== 0 && ctx.selfArtsBurstPer30s >= 0.6))
      ) {
        const up = Math.min(0.85, (ctx.comboCasts * (bb.duration ?? 15)) / 30);
        const v = (bb.dmg_up ?? 0) * up;
        pushNsBuff(bag, 'wpn_obj_arts_e', 'OBJ Arts Identifier (+Team Electric DMG)', 'teamElectricDmgPct', v);
        pushNsBuff(bag, 'wpn_obj_arts_h', 'OBJ Arts Identifier (+Team Heat DMG)', 'teamHeatDmgPct', v);
      }
      break;
    }

    case 'sk_wpn_funnel_0005': { // Stanza of Memorials (5★)
      const ultUp = Math.min(0.85, (ctx.estUltCasts * (bb.duration ?? 20)) / 30);
      if (ultUp > 0.05) {
        const el = ctx.op.element;
        pushNsBuff(
          bag,
          STANZA_KEY_BY_EL[el],
          STANZA_LABEL_BY_EL[el],
          'teamAtkPct',
          (bb.atk_up ?? 0) * ultUp,
          true,
          el
        );
      }
      break;
    }

    case 'sk_wpn_funnel_0007': // Monaihe (5★)
      bag.artsIntensity += bb.phy_spell_up ?? 0;
      break;

    case 'sk_wpn_funnel_0012': // Freedom to Proselytize (5★)
      break;

    case 'sk_wpn_funnel_0018': // Junction Point (6★)
      bag.natureDmgPct += bb.nature_dmg_up ?? 0;
      if (
        ctx.comboTriggered &&
        ctx.comboCasts > 0 &&
        (ctx.comboInflictMask & (STATUS_BIT.susceptibility | ARTS_INFLICT_MASK)) !== 0
      ) {
        const stacks = Math.min(bb.max_stack ?? 2, ctx.comboCasts * ((bb.duration ?? 20) / 30));
        bag.atkPct += (bb.atk_up ?? 0) * stacks;
        pushNsBuff(bag, 'wpn_junction', 'Junction Point (+Teammates ATK)', 'teamAtkPct', (bb.atk_up2 ?? 0) * stacks, true);
      }
      break;

    case 'sk_wpn_funnel_0019': { // Umbra of Frigid Eventide (6★)
      bag.artsDmgPct += bb.spell_dmg_up ?? 0;
      const bsUp = Math.min(0.95, (ctx.battleCasts * (bb.wind_duration ?? 15)) / 30);
      bag.artsIntensity += (bb.phy_spell_up ?? 0) * bsUp;
      if (ctx.selfArtsBurstPer30s > 0 && ctx.battleCasts > 0) {
        const maxGranted = ctx.battleCasts * (bb.wind_grant ?? 4);
        const burstsConsumed = Math.min(maxGranted, ctx.selfArtsBurstPer30s);
        const avgStacks = Math.min(
          bb.spell_dmg_max_stack ?? 4,
          burstsConsumed * ((bb.spell_dmg_duration ?? 30) / 30)
        );
        bag.artsDmgPct += (bb.spell_dmg_up2 ?? 0) * avgStacks;
      }
      break;
    }

    case 'sk_wpn_funnel_0020': { // Suffering's End (6★)
      bag.artsIntensity += bb.phy_spell_up ?? 0;
      if (ctx.selfArtsBurstPer30s > 0) {
        const stacks = Math.min(
          bb.max_stack ?? 4,
          ctx.selfArtsBurstPer30s * ((bb.duration ?? 25) / 30)
        );
        const maxBonus = stacks >= 3.2 ? (bb.nature_dmg_up2 ?? 0) * ((stacks - 2) / 2) : 0;
        bag.natureDmgPct += (bb.nature_dmg_up ?? 0) * stacks + maxBonus;
      }
      break;
    }

    // ==================== SWORDS ====================
    case 'sk_wpn_sword_0021': { // Grand Vision (6★)
      bag.artsIntensity += bb.phy_spell_up ?? 0;
      if (
        (selfInf & (STATUS_BIT.originium_crystal | STATUS_BIT.solidification)) !== 0 &&
        ctx.selfCrystalOrSolidPer30s > 0
      ) {
        let remProcs = ctx.selfCrystalOrSolidPer30s;
        if (ctx.kit.ultimate.element === 'Physical' && ctx.estUltCasts > 0) {
          const usedUlt = Math.min(ctx.estUltCasts, remProcs);
          remProcs -= usedUlt;
          bag.ultDmgPct += (bb.phy_dmg_up ?? 0) * (usedUlt / ctx.estUltCasts);
        }
        if (ctx.kit.battle.element === 'Physical' && ctx.battleCasts > 0 && remProcs > 0) {
          const usedBs = Math.min(ctx.battleCasts, remProcs);
          const boostedSingle = ctx.kit.battle.mult + (ctx.kit.battle.bonusMult || 0);
          const unboostedSingle = Math.max(0.5, ctx.kit.battle.mult);
          const weightedFrac =
            (usedBs * boostedSingle) /
            Math.max(
              0.1,
              usedBs * boostedSingle + Math.max(0, ctx.battleCasts - usedBs) * unboostedSingle
            );
          bag.battleDmgPct += (bb.phy_dmg_up ?? 0) * weightedFrac;
        }
      }
      break;
    }

    case 'sk_wpn_sword_0010': { // Umbral Torch (6★)
      bag.atkPct += bb.atk_up ?? 0;
      if (ctx.combustAndCorrodePer30s > 0) {
        const stacks = Math.min(
          bb.max_stack ?? 2,
          ctx.combustAndCorrodePer30s * ((bb.duration ?? 20) / 30)
        );
        bag.heatDmgPct += (bb.dmg_up ?? 0) * stacks;
        bag.natureDmgPct += (bb.dmg_up ?? 0) * stacks;
      }
      break;
    }

    case 'sk_wpn_sword_0017': { // Glorious Memory (6★)
      bag.atkPct += bb.atk_up ?? 0;
      if ((selfInf & VULN_APPLY_MASK) !== 0 && ctx.selfVulnAppsPer30s > 0) {
        const stacks = Math.min(
          bb.max_stack ?? 3,
          ctx.selfVulnAppsPer30s / Math.max(0.5, ctx.estUltCasts)
        );
        bag.ultDmgPct += (bb.dmg_up ?? 0) * stacks;
      }
      break;
    }

    case 'sk_wpn_sword_0020': { // Finchaser 3.0 (5★)
      bag.atkPct += bb.atk_up ?? 0;
      if ((ctx.battleInflictMask & STATUS_BIT.solidification) !== 0 && ctx.battleCasts > 0) {
        const up = Math.min(0.85, (ctx.battleCasts * (bb.duration ?? 15)) / 30);
        pushNsBuff(bag, 'wpn_finchaser', 'Finchaser 3.0 (+Enemy Cryo Taken)', 'enemyCryoTakenPct', (bb.cryst_dmg_up ?? 0) * up);
      }
      break;
    }

    case 'sk_wpn_sword_0023': { // Dessert Moment (5★)
      if (ctx.comboTriggered && (ctx.comboInflictMask & STATUS_BIT.heal) !== 0 && ctx.comboCasts > 0) {
        const up = Math.min(0.9, (ctx.comboCasts * (bb.duration ?? 20)) / 30);
        pushNsBuff(bag, 'wpn_dessert_ai', 'Dessert Moment (+Team Arts Intensity)', 'teamArtsIntensity', (bb.phy_spell_up ?? 0) * up);
        pushNsBuff(bag, 'wpn_dessert_dmg', 'Dessert Moment (+Team Arts DMG)', 'teamArtsDmgPct', (bb.spell_dmg_up ?? 0) * up);
      }
      break;
    }

    case 'sk_wpn_sword_0015': { // Aspirant (5★)
      bag.ultDmgPct += bb.dmg_up ?? 0;
      if (
        (selfInf & STATUS_BIT.lift) !== 0 &&
        ctx.selfLiftAppsPer30s > 0 &&
        ctx.kit.ultimate.element === 'Physical'
      ) {
        const stacks = Math.min(
          bb.max_stack ?? 3,
          ctx.selfLiftAppsPer30s / Math.max(0.5, ctx.estUltCasts)
        );
        bag.ultDmgPct += (bb.phy_dmg_up ?? 0) * stacks;
      }
      break;
    }

    case 'sk_wpn_sword_0005': { // Sundering Steel (5★)
      bag.atkPct += bb.atk_up1 ?? 0;
      if ((selfInf & PHYS_STATUS_MASK) !== 0 && ctx.selfPhysStatusAppsPer30s > 0) {
        const stacks = Math.min(
          bb.max_stack ?? 2,
          ctx.selfPhysStatusAppsPer30s * ((bb.duration ?? 20) / 30)
        );
        bag.atkPct += (bb.atk_up2 ?? 0) * stacks;
      }
      break;
    }

    case 'sk_wpn_sword_0018': { // Twelve Questions (5★)
      if ((selfCon & ARTS_REACTION_MASK) !== 0 && ctx.selfReactionConsumesPer30s > 0) {
        const stacks = Math.min(
          bb.max_stack ?? 2,
          ctx.selfReactionConsumesPer30s * ((bb.duration ?? 20) / 30)
        );
        bag.atkPct += (bb.atk_up ?? 0) * stacks;
      }
      break;
    }

    case 'sk_wpn_sword_0007': // Fortmaker (5★)
      bag.atkPct += bb.atk_up ?? 0;
      bag.artsIntensity += bb.phy_spell_up ?? 0;
      break;

    case 'sk_wpn_sword_0012': { // Thermite Cutter (6★)
      bag.atkPct += bb.atk_up ?? 0;
      if ((selfInf & SP_OR_LINK_MASK) !== 0) {
        const procs =
          ((ctx.battleInflictMask & SP_OR_LINK_MASK) !== 0 ? ctx.battleCasts : 0) +
          (ctx.comboTriggered && (ctx.comboInflictMask & SP_OR_LINK_MASK) !== 0 ? ctx.comboCasts : 0) +
          ((ctx.ultInflictMask & SP_OR_LINK_MASK) !== 0 ? ctx.estUltCasts : 0);
        const stacks = Math.min(bb.max_stack ?? 2, procs * ((bb.duration ?? 20) / 30));
        pushNsBuff(bag, 'wpn_thermite', 'Thermite Cutter (+Team ATK)', 'teamAtkPct', (bb.atk_up2 ?? 0) * stacks);
      }
      break;
    }

    case 'sk_wpn_sword_0019': { // OBJ Edge of Lightness (5★)
      if ((selfInf & STATUS_BIT.sp_recover) !== 0) {
        const procs =
          ((ctx.battleInflictMask & STATUS_BIT.sp_recover) !== 0 ? ctx.battleCasts : 0) +
          (ctx.comboTriggered && (ctx.comboInflictMask & STATUS_BIT.sp_recover) !== 0 ? ctx.comboCasts : 0) +
          ((ctx.ultInflictMask & STATUS_BIT.sp_recover) !== 0 ? ctx.estUltCasts : 0);
        const stacks = Math.min(bb.max_stack ?? 3, procs * ((bb.duration ?? 20) / 30));
        const v = (bb.dmg_up ?? 0) * stacks;
        pushNsBuff(bag, 'wpn_edge_e', 'OBJ Edge of Lightness (+Team Electric DMG)', 'teamElectricDmgPct', v);
        pushNsBuff(bag, 'wpn_edge_h', 'OBJ Edge of Lightness (+Team Heat DMG)', 'teamHeatDmgPct', v);
      }
      break;
    }

    case 'sk_wpn_sword_0025': // Lunar Calling (6★)
      bag.artsIntensity += bb.phy_spell_up ?? 0;
      if ((selfInf & STATUS_BIT.electrification) !== 0) {
        pushNsBuff(bag, 'wpn_lunar', 'Lunar Calling (+Team ATK)', 'teamAtkPct', (bb.atk_up ?? 0) * 0.8);
      }
      if ((selfCon & ARTS_INFLICT_MASK) !== 0) {
        bag.electricDmgPct += (bb.pulse_dmg_up ?? 0) * 0.85;
      }
      break;

    case 'sk_wpn_sword_0026': // Farsight (6★)
      pushNsBuff(bag, 'wpn_farsight_d', 'Farsight (+Team DMG)', 'teamAllDmgPct', (bb.dmg_up ?? 0) * 0.67);
      pushNsBuff(bag, 'wpn_farsight_ai', 'Farsight (+Team Arts Intensity)', 'teamArtsIntensity', (bb.phy_spell_up ?? 0) * 0.67);
      break;

    case 'sk_wpn_sword_0016': { // Never Rest (6★)
      bag.physDmgPct += bb.phy_dmg_up ?? 0;
      if ((selfInf & STATUS_BIT.sp_recover) !== 0) {
        const procs =
          ((ctx.battleInflictMask & STATUS_BIT.sp_recover) !== 0 ? ctx.battleCasts : 0) +
          (ctx.comboTriggered && (ctx.comboInflictMask & STATUS_BIT.sp_recover) !== 0 ? ctx.comboCasts : 0) +
          ((ctx.ultInflictMask & STATUS_BIT.sp_recover) !== 0 ? ctx.estUltCasts : 0);
        const stacks = Math.min(bb.max_stack ?? 5, procs * ((bb.duration ?? 30) / 30));
        bag.physDmgPct += (bb.phy_dmg_up2 ?? 0) * stacks;
        pushNsBuff(bag, 'wpn_never_rest', 'Never Rest (+Teammates Physical DMG)', 'teamPhysDmgPct', (bb.phy_dmg_up3 ?? 0) * stacks, true);
      }
      break;
    }

    case 'sk_wpn_sword_0013': { // Eminent Repute (6★): requires WIELDER to consume Vulnerability stacks
      bag.atkPct += bb.atk_up ?? 0;
      if ((selfCon & STATUS_BIT.vulnerability) !== 0 && ctx.vulnProcFrac > 0.1) {
        const consumeCasts =
          ((ctx.battleConsumeMask & STATUS_BIT.vulnerability) !== 0 ? ctx.battleCasts : 0) +
          (ctx.comboTriggered && (ctx.comboConsumeMask & STATUS_BIT.vulnerability) !== 0 ? ctx.comboCasts : 0);
        const share = 1 / (1 + Math.max(0, ctx.vulnConsumersCount - 1) * 0.65);
        const wielderStacks = Math.max(1, Math.min(4, ctx.avgVulnStacks * share));
        const selfBuff = (bb.atk_up_add ?? 0) + (bb.atk_up_mult ?? 0) * wielderStacks;
        const up = Math.min(0.88, (consumeCasts * ctx.vulnProcFrac * share * (bb.duration ?? 20)) / 30);
        bag.atkPct += selfBuff * up;
        pushNsBuff(bag, 'wpn_eminent', 'Eminent Repute (+Teammates ATK)', 'teamAtkPct', selfBuff * 0.5 * up, true);
      }
      break;
    }

    case 'sk_wpn_sword_0006': { // Forgeborn Scathe (6★)
      bag.heatDmgPct += bb.fire_dmg_up ?? 0;
      const ultUp = Math.min(0.85, (ctx.estUltCasts * (bb.duration ?? 20)) / 30);
      bag.basicDmgPct += (bb.normal_atk_up ?? 0) * ultUp * (ctx.isControlled ? 1.0 : 0.35);
      break;
    }

    case 'sk_wpn_sword_0014': // White Night Nova (6★)
      bag.artsDmgPct += bb.spell_dmg_up ?? 0;
      if ((selfInf & (STATUS_BIT.combustion | STATUS_BIT.electrification)) !== 0 && ctx.selfReactionAppsPer30s > 0) {
        const up = Math.min(0.85, (ctx.selfReactionAppsPer30s * (bb.duration ?? 15)) / 30);
        bag.artsDmgPct += (bb.spell_dmg_up2 ?? 0) * up;
        bag.artsIntensity += (bb.phy_spell_up ?? 0) * up;
      }
      break;

    case 'sk_wpn_sword_0024': // Complexed Industry (6★)
      bag.atkPct += bb.atk_up ?? 0;
      if (ctx.comboTriggered && (ctx.comboInflictMask & STATUS_BIT.electric_inflict) !== 0 && ctx.comboCasts > 0) {
        const up = Math.min(0.85, (ctx.comboCasts * (bb.duration ?? 15)) / 30);
        bag.artsIntensity += (bb.phy_spell_up ?? 0) * up;
        bag.electricDmgPct += (bb.pulse_dmg_up ?? 0) * up;
      }
      break;

    case 'sk_wpn_sword_0011': // Rapid Ascent (6★)
      bag.physBsUltDmgPct += bb.phy_dmg_up ?? 0;
      bag.staggerDmgPct += (bb.dmg_up ?? 0) * 0.72;
      break;

    case 'sk_wpn_sword_0022': { // Lupine Scarlet (6★): stacks Wolven Blood ONLY on skill Critical hits (16 skill crits for max bonus!)
      bag.atkPct += bb.atk_up ?? 0;
      if (ctx.op.id === 'chr_0028_wulfa') {
        const bonus = (bb.dmg_up ?? 0) * 10 + (bb.dmg_up2 ?? 0) * 0.5;
        bag.physDmgPct += bonus;
        bag.heatDmgPct += bonus;
      } else {
        const effCrit = Math.min(1, Math.max(0.05, ctx.baseStats.critRate + bag.critRate + ctx.kitCritRateAvg));
        const skillHits30 = (ctx.battleCasts + ctx.comboCasts + ctx.estUltCasts) * 1.8;
        const skillCrits30 = skillHits30 * effCrit;
        const maxStack = bb.max_stack ?? 16;
        const avgStacks = Math.min(maxStack * 0.65, skillCrits30 * 0.65);
        const maxBonusUp = skillCrits30 >= maxStack * 0.85 ? Math.min(0.55, (skillCrits30 - 12) * 0.08) : 0;
        const bonus = (bb.dmg_up ?? 0) * avgStacks + (bb.dmg_up2 ?? 0) * maxBonusUp;
        bag.physDmgPct += bonus;
        bag.heatDmgPct += bonus;
      }
      break;
    }

    // ==================== POLEARMS (LANCES) ====================
    case 'sk_wpn_lance_0007': { // Beacon of Duty (6★)
      bag.heatDmgPct += bb.fire_dmg_up ?? 0;
      if ((selfInf & STATUS_BIT.heat_inflict) !== 0 && ctx.selfHeatInflictPer30s > 0) {
        const up1 = Math.min(0.9, (ctx.selfHeatInflictPer30s * (bb.duration ?? 20)) / 30);
        bag.physDmgPct += (bb.dmg_up ?? 0) * up1;
        bag.heatDmgPct += (bb.dmg_up ?? 0) * up1;
      }
      if ((selfInf & STATUS_BIT.susceptibility) !== 0 && ctx.hasHeatSuscBuff) {
        const val = (bb.dmg_up2 ?? 0) * 0.9;
        pushNsBuff(bag, 'wpn_beacon_phys', 'Beacon of Duty (+Team Physical DMG)', 'teamPhysDmgPct', val);
        pushNsBuff(bag, 'wpn_beacon_heat', 'Beacon of Duty (+Team Heat DMG)', 'teamHeatDmgPct', val);
      }
      break;
    }

    case 'sk_wpn_lance_0004': { // Chimeric Justice (5★)
      bag.critRate += bb.crit_up ?? 0;
      if ((selfInf & VULN_APPLY_MASK) !== 0 && ctx.selfVulnAppsPer30s > 0) {
        const up = Math.min(0.75, ((ctx.selfVulnAppsPer30s * (bb.duration ?? 15)) / 30) * 0.75);
        bag.atkPct += (bb.atk_up ?? 0) * up;
      }
      break;
    }

    case 'sk_wpn_lance_0013': { // OBJ Razorhorn (5★)
      if ((teamMask & (STATUS_BIT.cryo_inflict | STATUS_BIT.solidification)) !== 0) {
        bag.allDmgPct += (bb.dmg_up ?? 0) * 0.8;
      }
      const shattersSolid =
        (selfCon & STATUS_BIT.solidification) !== 0 ||
        ((teamMask & STATUS_BIT.solidification) !== 0 &&
          (selfInf & (PHYS_STATUS_MASK | STATUS_BIT.vulnerability)) !== 0);
      if (shattersSolid) {
        bag.atkPct += (bb.atk_up ?? 0) * 0.75;
      }
      break;
    }

    case 'sk_wpn_lance_0011': { // JET (6★)
      bag.artsDmgPct += bb.spell_dmg_up ?? 0;
      const bsUp = Math.min(0.9, (ctx.battleCasts * (bb.duration ?? 15)) / 30);
      bag.artsDmgPct += (bb.spell_dmg_up2 ?? 0) * bsUp;
      if (ctx.comboTriggered && ctx.comboCasts > 0) {
        const cbUp = Math.min(0.9, (ctx.comboCasts * (bb.duration2 ?? 15)) / 30);
        bag.artsDmgPct += (bb.spell_dmg_up3 ?? 0) * cbUp;
      }
      break;
    }

    case 'sk_wpn_lance_0006': { // Cohesive Traction (5★)
      bag.comboDmgPct += bb.dmg_up ?? 0;
      if (ctx.comboTriggered && ctx.comboCasts > 0 && ctx.kit.battle.element === 'Electric') {
        const stacks = Math.min(bb.max_stack ?? 3, ctx.comboCasts / Math.max(0.5, ctx.battleCasts));
        bag.battleDmgPct += (bb.pulse_dmg_up ?? 0) * stacks;
      }
      break;
    }

    case 'sk_wpn_lance_0014': // Bedazzling Night Debut (6★): buffs OTHER operators receiving wielder's HP Treatment
      if ((selfInf & STATUS_BIT.heal) !== 0) {
        pushNsBuff(
          bag,
          'wpn_bedazzling',
          'Bedazzling Night Debut (+Teammates ATK on Heal)',
          'teamAtkPct',
          (bb.atk_up ?? 0) * 2.6,
          true
        );
      }
      break;

    case 'sk_wpn_lance_0016': // Golden Age (6★)
      bag.electricDmgPct += bb.pulse_dmg_up ?? 0;
      if (ctx.comboTriggered && (ctx.comboInflictMask & STATUS_BIT.heal) !== 0 && ctx.comboCasts > 0) {
        const up = Math.min(0.9, (ctx.comboCasts * (bb.duration2 ?? 20)) / 30);
        pushNsBuff(bag, 'wpn_golden_age', 'Golden Age (+Team Arts DMG)', 'teamArtsDmgPct', (bb.spell_dmg_up ?? 0) * up);
      }
      break;

    case 'sk_wpn_lance_0017': // Sweet Deal (6★)
      if ((selfInf & STATUS_BIT.sp_recover) !== 0) {
        pushNsBuff(bag, 'wpn_sweet_atk', 'Sweet Deal (+Team ATK)', 'teamAtkPct', (bb.atk_up ?? 0) * 2.5);
      }
      if (ctx.selfArtsBurstPer30s >= 0.6) {
        const up = Math.min(0.85, (ctx.selfArtsBurstPer30s * (bb.duration_spell ?? 15)) / 30);
        pushNsBuff(bag, 'wpn_sweet_arts', 'Sweet Deal (+Team Arts DMG)', 'teamArtsDmgPct', (bb.spell_dmg_up ?? 0) * up);
      }
      break;

    case 'sk_wpn_lance_0015': // Blessing of Lustrous Carmine (6★)
      if ((selfInf & STATUS_BIT.sp_recover) !== 0) {
        pushNsBuff(bag, 'wpn_carmine_atk', 'Blessing of Lustrous Carmine (+Team ATK)', 'teamAtkPct', (bb.atk_up ?? 0) * 0.85);
      }
      if ((selfInf & STATUS_BIT.heat_inflict) !== 0) {
        pushNsBuff(bag, 'wpn_carmine_heat', 'Blessing of Lustrous Carmine (+Team Heat DMG)', 'teamHeatDmgPct', (bb.fire_dmg_up ?? 0) * 0.85);
      }
      break;

    case 'sk_wpn_lance_0018': // Raid Comet (6★)
      bag.natureDmgPct += bb.nature_dmg_up ?? 0;
      if (ctx.op.element === 'Nature' && ctx.selfArtsBurstPer30s >= 0.6) {
        const up = Math.min(0.9, (ctx.selfArtsBurstPer30s * (bb.duration_nature ?? 20)) / 30);
        bag.natureDmgPct += (bb.nature_dmg_up2 ?? 0) * up;
      }
      if ((selfInf & STATUS_BIT.sp_recover) !== 0) {
        pushNsBuff(bag, 'wpn_raid_comet', 'Raid Comet (+Team Arts DMG)', 'teamArtsDmgPct', (bb.spell_dmg_up ?? 0) * 0.85);
      }
      break;

    case 'sk_wpn_lance_0010': // Valiant (6★)
      bag.atkPct += bb.atk_up ?? 0;
      if ((selfInf & PHYS_STATUS_MASK) !== 0 && ctx.selfPhysStatusAppsPer30s > 0) {
        bag.physProcMultPer30s += (bb.atk_scale ?? 1.92) * ctx.selfPhysStatusAppsPer30s;
      }
      break;

    case 'sk_wpn_lance_0012': { // Mountain Bearer (6★)
      if ((teamMask & STATUS_BIT.vulnerability) !== 0) bag.allDmgPct += (bb.dmg_up ?? 0) * 0.8;
      const bsUp = Math.min(0.9, (ctx.battleCasts * (bb.duration ?? 15)) / 30);
      if ((ctx.battleInflictMask & VULN_APPLY_MASK) !== 0) {
        bag.allAttrPct += (bb.all_attr_up ?? 0) * bsUp;
      }
      if ((ctx.battleInflictMask & STATUS_BIT.susceptibility) !== 0) {
        bag.allAttrPct += (bb.all_attr_up2 ?? 0) * bsUp;
      }
      break;
    }

    // ==================== GREAT SWORDS (CLAYMORES) ====================
    case 'sk_wpn_claym_0016': { // Phantom Pain (6★)
      bag.physDmgPct += bb.phy_dmg_up ?? 0;
      const stacks = Math.min(
        bb.max_stack ?? 3,
        (ctx.battleCasts + ctx.comboCasts) * ((bb.duration ?? 20) / 30)
      );
      bag.physDmgPct += (bb.phy_dmg_up2 ?? 0) * stacks;
      break;
    }

    case 'sk_wpn_claym_0014': { // Ancient Canal (5★)
      bag.artsIntensity += bb.phy_spell_up ?? 0;
      if ((selfCon & STATUS_BIT.vulnerability) !== 0 && ctx.avgVulnStacks > 0) {
        const up = Math.min(0.9, ((ctx.battleCasts + ctx.comboCasts) * (bb.duration ?? 20)) / 30);
        bag.physDmgPct += (bb.phy_dmg_up_mult ?? 0) * Math.min(4, ctx.avgVulnStacks) * up;
      }
      break;
    }

    case 'sk_wpn_claym_0011': { // Seeker of Dark Lung (5★)
      if (ctx.selfArtsBurstPer30s > 0) {
        const stacks = Math.min(
          bb.max_stack ?? 3,
          ctx.selfArtsBurstPer30s * ((bb.duration ?? 30) / 30)
        );
        bag.atkPct += (bb.atk_up ?? 0) * stacks;
      }
      break;
    }

    case 'sk_wpn_claym_0018': // Jade Vessel (6★)
      bag.atkPct += bb.atk_up ?? 0;
      if ((selfInf & STATUS_BIT.immobilization) !== 0) {
        pushNsBuff(bag, 'wpn_jade_vessel', 'Jade Vessel (+Enemy DMG Taken)', 'enemyAllTakenPct', (bb.dmg_taken_up ?? 0) * 0.85);
      }
      if ((selfInf & STATUS_BIT.immobilization) !== 0 || ctx.estUltCasts > 0) {
        const ratio = Math.min(
          1,
          (ctx.estUltCasts + ((selfInf & STATUS_BIT.immobilization) !== 0 ? ctx.battleCasts : 0)) /
            Math.max(0.5, ctx.comboCasts)
        );
        bag.comboDmgPct += (bb.combo_dmg_up ?? 0) * ratio;
      }
      break;

    case 'sk_wpn_claym_0019': // Long Heritage (6★)
      if ((ctx.battleInflictMask & (STATUS_BIT.cryo_inflict | STATUS_BIT.heat_inflict)) !== 0) {
        const up = Math.min(0.9, (ctx.battleCasts * (bb.duration ?? 20)) / 30);
        bag.cryoDmgPct += (bb.cryst_dmg_up ?? 0) * up;
      }
      if ((selfInf & STATUS_BIT.amp) !== 0) {
        pushNsBuff(bag, 'wpn_long_heritage', 'Long Heritage (+Team Arts DMG)', 'teamArtsDmgPct', (bb.spell_dmg_up ?? 0) * 0.8);
      }
      break;

    case 'sk_wpn_claym_0008': // Sundered Prince (6★)
      if (ctx.isControlled) {
        bag.atkPct += (bb.atk_up ?? 0) * 2.0 * 0.92;
        bag.finalStrikeStaggerPct += bb.poise_up ?? 0;
      } else {
        bag.atkPct += (bb.atk_up ?? 0) * 0.25;
      }
      break;

    case 'sk_wpn_claym_0004': { // Exemplar (6★)
      const stacks = Math.min(
        bb.max_stack ?? 3,
        (ctx.battleCasts + ctx.estUltCasts) * ((bb.duration ?? 30) / 30)
      );
      bag.physDmgPct += (bb.phy_damage_up ?? 0) + (bb.phy_damage_up2 ?? 0) * stacks;
      break;
    }

    case 'sk_wpn_claym_0013': // Khravengger (6★)
      bag.battleDmgPct += bb.dmg_up ?? 0;
      bag.comboDmgPct += bb.dmg_up ?? 0;
      bag.ultDmgPct += bb.dmg_up ?? 0;
      if ((ctx.battleInflictMask & STATUS_BIT.cryo_inflict) !== 0 && ctx.battleCasts > 0) {
        const up = Math.min(0.88, (ctx.battleCasts * (bb.duration ?? 15)) / 30);
        bag.cryoDmgPct += (bb.cryst_dmg_up ?? 0) * up;
      }
      if ((teamMask & STATUS_BIT.cryo_inflict) !== 0 && ctx.comboTriggered && ctx.comboCasts > 0) {
        const up2 = Math.min(0.88, (ctx.comboCasts * (bb.duration2 ?? 15)) / 30);
        bag.cryoDmgPct += (bb.cryst_dmg_up2 ?? 0) * up2;
      }
      break;

    case 'sk_wpn_claym_0017': // Amaranthine Tassel (6★)
      bag.physDmgPct += bb.phy_dmg_up ?? 0;
      if ((selfInf & STATUS_BIT.susceptibility) !== 0) {
        bag.artsIntensity += (bb.phy_spell_up ?? 0) * 0.85;
      }
      if ((selfInf & STATUS_BIT.crush) !== 0 && ctx.maxVulnStacksWindow > 0.4) {
        const up = Math.min(0.95, ((ctx.battleCasts + ctx.comboCasts) * ctx.vulnProcFrac * (bb.duration2 ?? 30)) / 30);
        bag.physDmgPct +=
          ((bb.phy_dmg_up2 ?? 0) + (bb.atk_up_mult ?? 0) * Math.min(4, ctx.maxVulnStacksWindow)) * up;
      }
      break;

    case 'sk_wpn_claym_0006':
    case 'sk_wpn_claym_0007':
    case 'sk_wpn_claym_0012':
    case 'sk_wpn_claym_0015':
      break;

    // ==================== HANDCANNONS (PISTOLS) ====================
    case 'sk_wpn_pistol_0007': { // Home Longing (6★)
      bag.atkPct += bb.atk_up ?? 0;
      if (
        ctx.comboTriggered &&
        ctx.comboCasts > 0 &&
        (ctx.kit.battle.element === 'Cryo' || ctx.kit.battle.element === 'Nature')
      ) {
        const stacks = Math.min(bb.max_stack ?? 2, ctx.comboCasts / Math.max(0.5, ctx.battleCasts));
        bag.battleDmgPct += (bb.dmg_up ?? 0) * stacks;
      }
      break;
    }

    case 'sk_wpn_pistol_0012': { // OBJ Velocitous (5★)
      bag.atkPct += bb.atk_up ?? 0;
      if ((selfCon & ARTS_INFLICT_MASK) !== 0 && ctx.consumedInflictStacks > 0) {
        const up = Math.min(0.9, (ctx.battleCasts * (bb.duration ?? 20)) / 30);
        bag.natureDmgPct += (bb.nature_dmg_up_mult ?? 0) * Math.min(4, ctx.consumedInflictStacks) * up;
      }
      break;
    }

    case 'sk_wpn_pistol_0006': { // Opus: The Living (5★)
      bag.critRate += bb.crit_up ?? 0;
      if ((selfInf & ARTS_REACTION_MASK) !== 0 && ctx.selfReactionAppsPer30s > 0) {
        const stacks = Math.min(
          bb.max_stack ?? 2,
          ctx.selfReactionAppsPer30s * ((bb.duration ?? 20) / 30)
        );
        bag.atkPct += (bb.atk_up ?? 0) * stacks;
      }
      break;
    }

    case 'sk_wpn_pistol_0004': { // Rational Farewell (5★)
      bag.battleDmgPct += bb.dmg_up ?? 0;
      if (
        ctx.comboTriggered &&
        ctx.comboCasts > 0 &&
        ((ctx.comboInflictMask & (STATUS_BIT.combustion | STATUS_BIT.arts_burst)) !== 0 ||
          ((ctx.comboInflictMask & ARTS_INFLICT_MASK) !== 0 && ctx.selfArtsBurstPer30s >= 0.6))
      ) {
        const up = Math.min(0.85, (ctx.comboCasts * (bb.duration ?? 15)) / 30);
        bag.atkPct += (bb.atk_up ?? 0) * up;
      }
      break;
    }

    case 'sk_wpn_pistol_0008': { // Wedge (6★)
      bag.artsDmgPct += bb.spell_dmg_up ?? 0;
      const bsUp = Math.min(0.9, (ctx.battleCasts * (bb.duration ?? 15)) / 30);
      bag.artsDmgPct += (bb.spell_dmg_up2 ?? 0) * bsUp;
      if (
        (ctx.battleInflictMask & ARTS_REACTION_MASK) !== 0 ||
        ((selfInf & ARTS_INFLICT_MASK) !== 0 && ctx.selfReactionAppsPer30s >= 0.6)
      ) {
        bag.artsDmgPct += (bb.spell_dmg_up3 ?? 0) * Math.min(0.85, bsUp);
      }
      break;
    }

    case 'sk_wpn_pistol_0009': // Clannibal (6★)
      bag.artsDmgPct += bb.spell_dmg_up ?? 0;
      if ((selfCon & ARTS_REACTION_MASK) !== 0 && ctx.selfReactionConsumesPer30s > 0) {
        const cd = bb.cd ?? 25;
        const procs = Math.min(30 / cd, ctx.selfReactionConsumesPer30s);
        const up = Math.min(0.75, (procs * (bb.duration ?? 15)) / 30);
        pushNsBuff(bag, 'wpn_clannibal', 'Clannibal (+Enemy Arts Taken)', 'enemyArtsTakenPct', (bb.dmg_taken_up ?? 0) * up);
      }
      break;

    case 'sk_wpn_pistol_0010': { // Artzy Tyrannical (6★)
      const critChance = Math.min(
        1,
        Math.max(0.15, ctx.baseStats.critRate + bag.critRate + ctx.kitCritRateAvg)
      );
      const expectedCritStacks = Math.min(
        bb.max_stack ?? 3,
        (ctx.battleCasts + ctx.comboCasts * 1.5) * critChance * ((bb.duration ?? 30) / 30)
      );
      bag.cryoDmgPct += (bb.cryst_dmg_up ?? 0) + (bb.cryst_dmg_up2 ?? 0) * Math.max(1.8, expectedCritStacks);
      break;
    }

    case 'sk_wpn_pistol_0011': // Brigand's Calling (6★)
      bag.cryoDmgPct += bb.cryst_dmg_up ?? 0;
      if ((selfInf & STATUS_BIT.cryo_inflict) !== 0) {
        const up = Math.min(0.9, ((ctx.battleCasts + ctx.estUltCasts) * (bb.duration ?? 20)) / 30);
        bag.cryoDmgPct += (bb.cryst_dmg_up2 ?? 0) * up;
      }
      if ((selfInf & STATUS_BIT.susceptibility) !== 0) {
        pushNsBuff(
          bag,
          'wpn_brigand',
          "Brigand's Calling (+Enemy Arts Taken)",
          'enemyArtsTakenPct',
          (bb.spell_damage_taken_up ?? 0) * 0.85
        );
      }
      break;

    case 'sk_wpn_pistol_0013': // Star of Tomorrow (5★)
      if ((selfInf & (STATUS_BIT.vulnerability | ARTS_INFLICT_MASK)) !== 0) {
        pushNsBuff(bag, 'wpn_star_tomorrow', 'Star of Tomorrow (+Team All DMG)', 'teamAllDmgPct', (bb.dmg_up ?? 0) * 0.85);
      }
      break;

    case 'sk_wpn_pistol_0005': // Navigator (6★)
      bag.critRate += bb.crit_up ?? 0;
      if ((teamMask & (STATUS_BIT.solidification | STATUS_BIT.corrosion)) !== 0) {
        const mult = (selfInf & (STATUS_BIT.solidification | STATUS_BIT.corrosion)) !== 0 ? 1.65 : 0.82;
        bag.cryoDmgPct += (bb.dmg_up ?? 0) * mult;
        bag.natureDmgPct += (bb.dmg_up ?? 0) * mult;
        bag.critRate += (bb.crit_up2 ?? 0) * mult;
      }
      break;

    // ==================== 4★ WEAPONS ====================
    case 'sk_wpn_claym_0009':
      bag.atkPct += (bb.atk_up ?? 0) * (ctx.isControlled ? 0.9 : 0.25);
      break;

    case 'sk_wpn_funnel_0001':
    case 'sk_wpn_lance_0003':
      bag.atkPct += (bb.atk_up ?? 0) * 0.9;
      break;

    case 'sk_wpn_pistol_0003':
    case 'sk_wpn_sword_0009':
      if (ctx.comboTriggered && ctx.comboCasts > 0) {
        bag.atkPct += (bb.atk_up ?? 0) * Math.min(0.9, (ctx.comboCasts * (bb.duration ?? 20)) / 30);
      }
      break;

    case 'sk_wpn_claym_0003':
    case 'sk_wpn_funnel_0003':
    case 'sk_wpn_lance_0008':
    case 'sk_wpn_pistol_0002':
    case 'sk_wpn_sword_0008':
      if (ctx.battleCasts > 0 && ctx.kit.battle.mult > 0) {
        bag.atkPct += (bb.atk_up ?? 0) * Math.min(0.9, (ctx.battleCasts * (bb.duration ?? 20)) / 30);
      }
      break;

    default: {
      if (bb.atk_up && bb.atk_up > 1) bag.flatAtk += bb.atk_up;
      else if (bb.atk_up) bag.atkPct += bb.atk_up * (bw.s3HasWhenOrAfter ? 0.75 : 1);
      if (bb.atk_up1) bag.atkPct += bb.atk_up1;
      if (bb.crit_up) bag.critRate += bb.crit_up;
      if (bb.phy_spell_up) bag.artsIntensity += bb.phy_spell_up;
      if (bb.phy_dmg_up) bag.physDmgPct += bb.phy_dmg_up;
      if (bb.spell_dmg_up) bag.artsDmgPct += bb.spell_dmg_up;
      if (bb.fire_dmg_up) bag.heatDmgPct += bb.fire_dmg_up;
      if (bb.pulse_dmg_up) bag.electricDmgPct += bb.pulse_dmg_up;
      if (bb.cryst_dmg_up) bag.cryoDmgPct += bb.cryst_dmg_up;
      if (bb.nature_dmg_up) bag.natureDmgPct += bb.nature_dmg_up;
      if (bb.dmg_up && bw.s3HasBattle) bag.battleDmgPct += bb.dmg_up;
      else if (bb.dmg_up && bw.s3HasUlt) bag.ultDmgPct += bb.dmg_up;
      else if (bb.dmg_up && bw.s3HasCombo) bag.comboDmgPct += bb.dmg_up;
      break;
    }
  }
}

export function getElementDmgFromBag(bag: StatBag, el: Element): number {
  switch (el) {
    case 'Physical':
      return bag.physDmgPct;
    case 'Heat':
      return bag.heatDmgPct + bag.artsDmgPct;
    case 'Electric':
      return bag.electricDmgPct + bag.artsDmgPct;
    case 'Cryo':
      return bag.cryoDmgPct + bag.artsDmgPct;
    case 'Nature':
      return bag.natureDmgPct + bag.artsDmgPct;
  }
}

export function getWeaponEssenceTargets(weapon: WeaponRaw): string[] {
  const t = weapon.essenceTerms;
  if (t && (t.attr || t.secondary || t.skill)) {
    return [t.attr, t.secondary, t.skill].filter(Boolean);
  }
  return weapon.skills.map((s) => s.name).filter(Boolean);
}

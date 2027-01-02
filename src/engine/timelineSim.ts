import { applyOperatorPotential, applyPotentialBonusToBag, type PotentialAdjustedKit } from './operatorPotentials';
import {
  AI_BASIC_DPS_RATIO,
  applyBuffToBag,
  calcDirectDmgTop,
  calcEE,
  calcTransformativeDmgTop,
  createExtraBuffAcc,
  getBakedGearStatsForOp,
  getOperatorKit,
  interpolateOperatorStatsInto,
  interpolateWeaponAtk,
  PASSIVE_SP_PER_SEC,
  resetExtraBuffAcc,
  skillScaleForLevel,
  type ExtraBuffAccumulator,
} from './optimizer';
import {
  applyBakedGearStats,
  applyStaticWeaponAndSuitPassives,
  ARTS_INFLICT_MASK,
  ARTS_REACTION_MASK,
  createEmptyStatBag,
  PHYS_STATUS_MASK,
  STATUS_BIT,
  VULN_APPLY_MASK,
  type StatBag,
  type TimelineWeaponSuitConfig,
} from './weaponGearEffects';
import type {
  BuffEffect,
  Element,
  MemberResult,
  OperatorKit,
  OperatorRaw,
  OperatorStats,
  OptimizerSettings,
  RotationPolicyMode,
  StatusTag,
  TargetMode,
  TeamResult,
  TimelineBuffWindow,
  TimelineEventKind,
  TimelineEventLog,
  TimelineMemberSummary,
  TimelineSamplePoint,
  TimelineSimOptions,
  TimelineSimResult,
  TimelineStaggerWindow,
  WeaponRaw,
} from '../types';

const MAX_SP = 300;
const DEFAULT_INITIAL_SP = 200;
const DEFAULT_DURATION_SEC = 30;
const BOSS_POISE_CAP = 180;
const BOSS_STAGGER_NODE = 90;
const STAGGER_DURATION_SEC = 6.0;
const BOSS_POST_STAGGER_PENALTY_SEC = 10.0;
const INFLICTION_DURATION_SEC = 20.0;
const VULN_DURATION_SEC = 20.0;

const LINK_BS_BONUS = [0, 0.3, 0.45, 0.6, 0.75];
const LINK_ULT_BONUS = [0, 0.2, 0.3, 0.4, 0.5];

const ULT_MODE_DURATION_BY_ID: Record<string, number> = {
  chr_0016_laevat: 15.0,
  chr_0030_zhuangfy: 25.0,
  chr_0017_yvonne: 7.0,
  chr_0034_typhoea: 4.5,
  chr_0035_liino: 15.0,
};

const PILOT_BS_CAST_SEC_BY_ID: Record<string, number> = {
  chr_0034_typhoea: 2.2,
  chr_0026_lastrite: 0.45,
};

const PILOT_ULT_CAST_SEC_BY_ID: Record<string, number> = {
  chr_0016_laevat: 1.0,
  chr_0030_zhuangfy: 1.0,
  chr_0017_yvonne: 1.0,
  chr_0034_typhoea: 1.0,
};

/** Operators whose BS refunds SP via "SP Return" (reduces net SP for USP, does NOT proc Frontiers) */
const SP_RETURN_BS_IDS = new Set<string>([
  'chr_0039_mimino',
  'chr_0031_mifu',
  'chr_0026_lastrite',
  'chr_0027_tangtang',
  'chr_0014_aurora',
  'chr_0020_meurs',
  'chr_0038_purrche',
]);

/** Skills that forcibly Lift / Knock Down even at 0 Vulnerability stacks */
const FORCIBLE_CC_COMBO_IDS = new Set<string>([
  'chr_0013_aglina',
  'chr_0021_whiten',
]);

const FORCIBLE_CC_ULT_IDS = new Set<string>([
  'chr_0018_dapan',
  'chr_0031_mifu',
  'chr_0039_mimino',
  'chr_0021_whiten',
]);

function statusListToMask(tags: StatusTag[] | undefined): number {
  if (!tags || tags.length === 0) return 0;
  let m = 0;
  for (let i = 0; i < tags.length; i++) {
    m |= STATUS_BIT[tags[i]] ?? 0;
  }
  return m;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

interface TimedStatBuff {
  key: string;
  label: string;
  sourceIdx: number;
  scope: 'self' | 'team' | 'other_teammates' | 'controlled' | 'enemy';
  nsKey?: string;
  excludeElement?: Element;
  stat: BuffEffect['stat'];
  value: number;
  expiresAt: number;
  color: TimelineBuffWindow['color'];
}

interface IndependentStackBuff {
  key: string;
  label: string;
  sourceIdx: number;
  scope: 'self' | 'team' | 'other_teammates';
  nsKey?: string;
  stat: BuffEffect['stat'];
  perStack: number;
  maxStacks: number;
  icdSec: number;
  lastProcAt: number;
  expiries: number[];
  maxBonusStat?: BuffEffect['stat'];
  maxBonusVal?: number;
  color: TimelineBuffWindow['color'];
}

interface ChargeBuff {
  key: string;
  label: string;
  stat: BuffEffect['stat'];
  perCharge: number;
  maxCharges: number;
  charges: number;
  expiresAt: number;
  validKinds: Set<'battle' | 'combo' | 'ultimate'>;
  validElement?: Element;
}

interface SimMember {
  origIdx: number;
  canonIdx: number;
  member: MemberResult;
  op: OperatorRaw;
  kit: OperatorKit;
  potAdj: PotentialAdjustedKit;
  pot: number;
  weapon: WeaponRaw;
  weaponPot: number;
  isControlled: boolean;
  baseStats: OperatorStats;
  staticBag: StatBag;
  staticInt: number;
  staticWil: number;
  talentScale: number;
  wpnAtk: number;
  skBasic: number;
  skBattle: number;
  skCombo: number;
  skUlt: number;
  chainMult: number;
  finalStrikeMult: number;
  mLvPhys: number;
  mLvArts: number;
  cfg: TimelineWeaponSuitConfig;
  bsInflictMask: number;
  cbInflictMask: number;
  ultInflictMask: number;
  bsConsumeMask: number;
  cbConsumeMask: number;
  ultConsumeMask: number;

  // Dynamic cooldowns & energy
  bsReadyAt: number;
  comboReadyAt: number;
  ultReadyAt: number;
  personalLockUntil: number;
  usp: number;
  ultFullSince: number | null;
  ultModeUntil: number;
  ultModeNextTickAt: number;
  nextAiBasicAt: number;
  aiBasicHitsDone: number;

  // Operator-specific stateful resources
  thunderlances: number[]; // expiry times of Avywenna lances
  thunderlancesEx: number[]; // expiry times of Avywenna EX lances
  arclightConsumeCount: number;
  meltingFlameStacks: number;
  meltingFlameResIgnoreUntil: number;
  pogSpAccum: number;
  pogSteelOath: number;
  miminoMarkedUntil: number;
  miminoBsMove2Ready: boolean;
  mifuBsStage2Ready: boolean;
  liinoStanceUntil: number;
  liinoNextTickAt: number;
  liinoRefundArmedUntil: number;
  xaihiCrystalCharges: number;
  xaihiCrystalUntil: number;
  tangtangWhirlpools: number[];
  kayWeaponsOnHand: number;
  kayReturnTimes: number[];
  typhoeusSigns: number;
  typhoeusArrows: number;
  argentBoltRushReady: boolean;
  arcaneClusterCharges: number;
  arcaneArrayUntil: number;
  dapanPrepStacks: number;
  rossiBleedUntil: number;
  rossiBleedNextTickAt: number;
  zhuangFreeBsReady: boolean;
  yvonneInstantFsReady: boolean;
  yvonneFrostExplodeAt: number;
  miSecCritAccum: number;
  artzyCritAccum: number;
  lupineCritCount: number;
  swordmancerIcdUntil: number;
  clannibalIcdUntil: number;
  lifengP5IcdUntil: number;
  fluoriteP5IcdUntil: number;

  // Accumulated telemetry
  dpsAcc: MemberResult['dps'];
  casts: {
    basicCycles: number;
    finishers: number;
    battle: number;
    combo: number;
    ultimate: number;
  };
  chargeBuffs: Map<string, ChargeBuff>;
}

interface EnemyState {
  infliction: { el: 'Electric' | 'Heat' | 'Cryo' | 'Nature'; stacks: number; expiresAt: number } | null;
  electrification: {
    level: number;
    suscArts: number;
    expiresAt: number;
    sourceIdx: number;
    isForced: boolean;
  } | null;
  combustion: {
    level: number;
    tickMultPerSec: number;
    nextTickAt: number;
    expiresAt: number;
    sourceIdx: number;
    isForced: boolean;
  } | null;
  solidification: {
    level: number;
    expiresAt: number;
    sourceIdx: number;
    isForced: boolean;
  } | null;
  corrosion: {
    level: number;
    capShred: number;
    rampStartAt: number;
    expiresAt: number;
    sourceIdx: number;
    isForced: boolean;
  } | null;
  vulnStacks: number;
  vulnExpiresAt: number;
  breach: {
    level: number;
    suscPhys: number;
    expiresAt: number;
  } | null;
  originiumCrystal: {
    expiresAt: number;
    sourceIdx: number;
  } | null;
  antalFocusUntil: number;
  poise: number;
  staggerNodeTriggered: boolean;
  staggeredUntil: number;
  postStaggerPenaltyUntil: number;
  finisherAvailable: boolean;
}

function resolveMemberBaseStats(
  member: MemberResult,
  settings: OptimizerSettings
): {
  baseStats: OperatorStats;
  wpnAtk: number;
  wpnLevel: number;
  skBasic: number;
  skBattle: number;
  skCombo: number;
  skUlt: number;
  chainMult: number;
  finalStrikeMult: number;
  mLvPhys: number;
  mLvArts: number;
  essenceRanks: [number, number, number] | null;
} {
  const op = member.operator;
  const w = member.weapon;
  const isLv80 = settings.levelPreset === 'lv80';
  const useInv = Boolean(settings.useAccountInvestment && settings.operatorInvestments);
  const inv = useInv ? settings.operatorInvestments?.[op.id] : undefined;

  const baseStats: OperatorStats = {
    hp: 0,
    atk: 0,
    str: 0,
    agi: 0,
    int: 0,
    wil: 0,
    critRate: 0.05,
    critDmg: 0.5,
  };

  let lv = isLv80 ? 80 : 90;
  let wpnLevel = lv;
  let skBasic = isLv80 ? skillScaleForLevel(9) : 1.0;
  let skBattle = skBasic;
  let skCombo = skBasic;
  let skUlt = skBasic;
  let chainMult = isLv80 && op.basicChain.totalMultLv9 ? op.basicChain.totalMultLv9 : op.basicChain.totalMult;
  let essenceRanks: [number, number, number] | null = null;

  if (inv) {
    lv = Math.max(1, Math.min(90, inv.level || 1));
    const sk = inv.skillLevels;
    const maxSk = sk
      ? Math.max(sk.basic ?? 1, sk.battle ?? 1, sk.combo ?? 1, sk.ultimate ?? 1)
      : undefined;
    interpolateOperatorStatsInto(
      baseStats,
      op,
      lv,
      inv.promotion,
      maxSk,
      inv.attributeNodeStage
    );
    const isSameWpn = !inv.equippedWeaponId || inv.equippedWeaponId === w.id;
    wpnLevel = inv.equippedWeaponLevel !== undefined && isSameWpn ? inv.equippedWeaponLevel : lv;
    skBasic = skillScaleForLevel(sk?.basic ?? 9);
    skBattle = skillScaleForLevel(sk?.battle ?? 9);
    skCombo = skillScaleForLevel(sk?.combo ?? 9);
    skUlt = skillScaleForLevel(sk?.ultimate ?? 9);
    const bLv = Math.max(1, Math.min(12, sk?.basic ?? 9));
    if (bLv >= 12) {
      chainMult = op.basicChain.totalMult;
    } else if (op.basicChain.totalMultLv9 && op.basicChain.totalMultLv9 > 0) {
      chainMult =
        bLv >= 9
          ? op.basicChain.totalMultLv9 +
            (op.basicChain.totalMult - op.basicChain.totalMultLv9) * ((bLv - 9) / 3)
          : op.basicChain.totalMultLv9 * (skBasic / 0.785);
    } else {
      chainMult = op.basicChain.totalMult * skBasic;
    }
    essenceRanks = inv.essenceRanks && isSameWpn ? inv.essenceRanks : null;
  } else {
    const src = isLv80 ? op.statsLv80 : op.statsLv90;
    baseStats.hp = src.hp;
    baseStats.atk = src.atk;
    baseStats.str = src.str;
    baseStats.agi = src.agi;
    baseStats.int = src.int;
    baseStats.wil = src.wil;
    baseStats.critRate = src.critRate;
    baseStats.critDmg = src.critDmg;
  }

  const wpnAtk = interpolateWeaponAtk(w, wpnLevel);
  const mLvPhys = 1 + (lv - 1) / 392;
  const mLvArts = 1 + (lv - 1) / 196;

  // Extract exact Final Strike multiplier from basic skill table if available
  const basicSkills = op.skills.basic?.skills ?? [];
  const fsRaw = basicSkills.find((s) => (s.bbLv12?.atb ?? 0) > 0 && /attack\d+$/i.test(s.id));
  const fsBase = fsRaw
    ? fsRaw.bbLv12.display_atk_scale ?? fsRaw.bbLv12.atk_scale ?? chainMult * 0.36
    : chainMult * 0.36;
  const finalStrikeMult = Math.min(chainMult, fsBase * (chainMult / Math.max(0.1, op.basicChain.totalMult)));

  return {
    baseStats,
    wpnAtk,
    wpnLevel,
    skBasic,
    skBattle,
    skCombo,
    skUlt,
    chainMult,
    finalStrikeMult,
    mLvPhys,
    mLvArts,
    essenceRanks,
  };
}

function elementColor(el: Element): TimelineBuffWindow['color'] {
  switch (el) {
    case 'Electric':
      return 'electric';
    case 'Heat':
      return 'heat';
    case 'Cryo':
      return 'cryo';
    case 'Nature':
      return 'nature';
    default:
      return 'phys';
  }
}

export function simulateTeamTimeline(
  team: TeamResult,
  settings: OptimizerSettings,
  options?: TimelineSimOptions
): TimelineSimResult {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const mode: RotationPolicyMode = options?.mode ?? 'smart';
  const durationSec = Math.max(10, Math.min(120, options?.durationSec ?? DEFAULT_DURATION_SEC));
  const initialSp = Math.max(0, Math.min(MAX_SP, options?.initialSp ?? DEFAULT_INITIAL_SP));
  const targetMode: TargetMode = settings.targetMode ?? 'boss';
  const isAoe = targetMode === 'aoe';
  const enemyDef = settings.enemyDef ?? 100;
  const enemyRes = settings.enemyRes ?? 20;
  const defFactor = 100 / (100 + enemyDef);

  const aoeBasicMult = isAoe ? 1.35 : 1.0;
  const aoeBattleMult = isAoe ? 2.25 : 1.0;
  const aoeComboMult = isAoe ? 1.85 : 1.0;
  const aoeUltMult = isAoe ? 2.5 : 1.0;
  const aoeReactMult = isAoe ? 2.2 : 1.0;

  // Canonical member order: Pilot first, then lexicographical op.id -> 0.000000 spread across all 24 permutations
  const sortedOrig = team.members
    .map((m, idx) => ({ m, idx }))
    .sort((a, b) => {
      if (a.m.isControlled !== b.m.isControlled) return a.m.isControlled ? -1 : 1;
      return a.m.operator.id < b.m.operator.id ? -1 : a.m.operator.id > b.m.operator.id ? 1 : 0;
    });

  const members: SimMember[] = sortedOrig.map(({ m, idx }, canonIdx) => {
    const op = m.operator;
    const rawKit = getOperatorKit(op.id);
    const pot = m.potential;
    const potAdj = applyOperatorPotential(rawKit, op, pot, targetMode);
    const kit = potAdj.kit;
    const baseInfo = resolveMemberBaseStats(m, settings);

    const staticBag = createEmptyStatBag();
    const gearVec = getBakedGearStatsForOp(op.id, m.gear, settings);
    applyBakedGearStats(staticBag, gearVec);

    const defaultHasEssence =
      settings.potentialMode === 'mine'
        ? settings.weaponHasEssence
        : settings.weaponInvestment !== 'no_essence';
    const cfg = applyStaticWeaponAndSuitPassives(
      staticBag,
      op,
      m.weapon,
      m.weaponPotential,
      baseInfo.wpnLevel,
      baseInfo.essenceRanks,
      defaultHasEssence,
      m.gear.activeSuit
    );
    applyPotentialBonusToBag(staticBag, potAdj.bonusStats);

    // Resolve Account Reality multi-level Combat Talent scale (matches optimizer.ts S_TALENT_SCALE)
    const inv = settings.useAccountInvestment
      ? settings.operatorInvestments?.[op.id]
      : undefined;
    let talentScale = 1;
    if (inv && op.talents.length > 0 && (inv.talentLevels || inv.unlockedTalents)) {
      let ratioSum = 0;
      const cnt = Math.min(2, op.talents.length);
      for (let tIdx = 0; tIdx < cnt; tIdx++) {
        const maxLv = Math.max(1, op.talents[tIdx].maxLevel ?? 2);
        const curLv = inv.talentLevels
          ? Math.max(0, Math.min(maxLv, inv.talentLevels[tIdx] ?? maxLv))
          : inv.unlockedTalents
            ? inv.unlockedTalents[tIdx]
              ? maxLv
              : 0
            : maxLv;
        ratioSum += curLv / maxLv;
      }
      talentScale = ratioSum / cnt;
    }

    // Unconditional self passive buffs from talents (non-attribute-scaled first)
    if (kit.talents.passiveBuffs && talentScale > 0) {
      for (const bf of kit.talents.passiveBuffs) {
        if (bf.target === 'self' && !bf.scaleAttr) {
          applyBuffToBag(staticBag, bf.stat, bf.value * talentScale);
        }
      }
    }

    const staticStr =
      (baseInfo.baseStats.str + staticBag.str) *
      (1 +
        staticBag.allAttrPct +
        (op.mainAttr === 'str' ? staticBag.mainAttrPct : op.subAttr === 'str' ? staticBag.subAttrPct : 0));
    const staticAgi =
      (baseInfo.baseStats.agi + staticBag.agi) *
      (1 +
        staticBag.allAttrPct +
        (op.mainAttr === 'agi' ? staticBag.mainAttrPct : op.subAttr === 'agi' ? staticBag.subAttrPct : 0));
    const staticInt =
      (baseInfo.baseStats.int + staticBag.int) *
      (1 +
        staticBag.allAttrPct +
        (op.mainAttr === 'int' ? staticBag.mainAttrPct : op.subAttr === 'int' ? staticBag.subAttrPct : 0));
    const staticWil =
      (baseInfo.baseStats.wil + staticBag.wil) *
      (1 +
        staticBag.allAttrPct +
        (op.mainAttr === 'wil' ? staticBag.mainAttrPct : op.subAttr === 'wil' ? staticBag.subAttrPct : 0));

    // Attribute-scaled self passive talents (e.g. Lifeng Illumination INT+WIL -> ATK%)
    if (kit.talents.passiveBuffs && talentScale > 0) {
      for (const bf of kit.talents.passiveBuffs) {
        if (bf.target === 'self' && bf.scaleAttr && bf.scalePerPoint) {
          const attrV =
            bf.scaleAttr === 'str'
              ? staticStr
              : bf.scaleAttr === 'agi'
                ? staticAgi
                : bf.scaleAttr === 'int'
                  ? staticInt
                  : staticWil;
          const val = Math.min(bf.scaleMax ?? 10, attrV * bf.scalePerPoint) * talentScale;
          applyBuffToBag(staticBag, bf.stat, val);
        }
      }
    }

    return {
      origIdx: idx,
      canonIdx,
      member: m,
      op,
      kit,
      potAdj,
      pot,
      weapon: m.weapon,
      weaponPot: m.weaponPotential,
      isControlled: m.isControlled,
      baseStats: baseInfo.baseStats,
      staticBag,
      staticInt,
      staticWil,
      talentScale,
      wpnAtk: baseInfo.wpnAtk,
      skBasic: baseInfo.skBasic,
      skBattle: baseInfo.skBattle,
      skCombo: baseInfo.skCombo,
      skUlt: baseInfo.skUlt,
      chainMult: baseInfo.chainMult,
      finalStrikeMult: baseInfo.finalStrikeMult,
      mLvPhys: baseInfo.mLvPhys,
      mLvArts: baseInfo.mLvArts,
      cfg,
      bsInflictMask: statusListToMask(kit.battle.inflicts),
      cbInflictMask: statusListToMask(kit.combo.inflicts),
      ultInflictMask: statusListToMask(kit.ultimate.inflicts),
      bsConsumeMask: statusListToMask(kit.battle.consumes),
      cbConsumeMask: statusListToMask(kit.combo.consumes),
      ultConsumeMask: statusListToMask(kit.ultimate.consumes),

      bsReadyAt: 0,
      comboReadyAt: 0,
      ultReadyAt: 0,
      personalLockUntil: 0,
      usp: 0,
      ultFullSince: null,
      ultModeUntil: 0,
      ultModeNextTickAt: Infinity,
      nextAiBasicAt: m.isControlled ? Infinity : kit.basicCycleSec,
      aiBasicHitsDone: 0,

      thunderlances: [],
      thunderlancesEx: [],
      arclightConsumeCount: 0,
      meltingFlameStacks: 0,
      meltingFlameResIgnoreUntil: 0,
      pogSpAccum: 0,
      pogSteelOath: 0,
      miminoMarkedUntil: 0,
      miminoBsMove2Ready: false,
      mifuBsStage2Ready: false,
      liinoStanceUntil: 0,
      liinoNextTickAt: Infinity,
      liinoRefundArmedUntil: 0,
      xaihiCrystalCharges: 0,
      xaihiCrystalUntil: 0,
      tangtangWhirlpools: [],
      kayWeaponsOnHand: 3,
      kayReturnTimes: [],
      typhoeusSigns: 4,
      typhoeusArrows: 0,
      argentBoltRushReady: false,
      arcaneClusterCharges: 0,
      arcaneArrayUntil: 0,
      dapanPrepStacks: 0,
      rossiBleedUntil: 0,
      rossiBleedNextTickAt: Infinity,
      zhuangFreeBsReady: false,
      yvonneInstantFsReady: false,
      yvonneFrostExplodeAt: Infinity,
      miSecCritAccum: 0,
      artzyCritAccum: 0,
      lupineCritCount: 0,
      swordmancerIcdUntil: 0,
      clannibalIcdUntil: 0,
      lifengP5IcdUntil: 0,
      fluoriteP5IcdUntil: 0,

      dpsAcc: { total: 0, basic: 0, battle: 0, combo: 0, ultimate: 0, reactions: 0 },
      casts: { basicCycles: 0, finishers: 0, battle: 0, combo: 0, ultimate: 0 },
      chargeBuffs: new Map(),
    };
  });

  // Apply unconditional team-wide passive talent buffs (e.g. Gilberta +7% Ult Gain to Guard/Caster/Supporter)
  for (let i = 0; i < members.length; i++) {
    const src = members[i];
    const passives = src.kit.talents.passiveBuffs;
    if (!passives || src.talentScale <= 0) continue;
    for (const bf of passives) {
      if (bf.target === 'self' || bf.target === 'enemy') continue;
      for (let j = 0; j < members.length; j++) {
        if (bf.target === 'other_teammates' && j === i) continue;
        if (bf.target === 'controlled' && !members[j].isControlled) continue;
        if (bf.professions && !bf.professions.includes(members[j].op.profession)) continue;
        // Skip Si's steady-state 0.18 comboCdr proxy since her Ult literally cuts Pilot Combo CD by -20s
        if (src.op.id === 'chr_0036_jsspsi' && bf.stat === 'comboCdr') continue;
        applyBuffToBag(members[j].staticBag, bf.stat, bf.value * src.talentScale);
      }
    }
  }

  const pilotIdx = 0;
  const pilot = members[pilotIdx];

  // Dynamic simulation state
  let sp = initialSp;
  let spGenerated = initialSp;
  let spSpent = 0;
  let spOvercapped = 0;
  let linkStacks = 0;
  let linkExpiresAt = 0;
  let totalDamage = 0;
  let eventIdSeq = 0;

  const timedBuffs: TimedStatBuff[] = [];
  const stackBuffs = new Map<string, IndependentStackBuff>();
  const events: TimelineEventLog[] = [];
  const buffWindowsMap = new Map<string, TimelineBuffWindow[]>();
  const staggerWindows: TimelineStaggerWindow[] = [];
  const reactionCounts: Record<string, number> = {};
  const samples: TimelineSamplePoint[] = [];
  let nextSampleAt = 0;

  const enemy: EnemyState = {
    infliction: null,
    electrification: null,
    combustion: null,
    solidification: null,
    corrosion: null,
    vulnStacks: 0,
    vulnExpiresAt: 0,
    breach: null,
    originiumCrystal: null,
    antalFocusUntil: 0,
    poise: 0,
    staggerNodeTriggered: false,
    staggeredUntil: 0,
    postStaggerPenaltyUntil: 0,
    finisherAvailable: false,
  };

  // Pilot basic attack chain clock (off-field AI skills & QTEs NEVER reset this!)
  let pilotBasicProgress = 0; // seconds accumulated toward next Final Strike
  let pilotCastLockUntil = 0; // Pilot's own BS/Ult animation lock
  let pilotCompletedChains = 0;
  let enemyPulseIdx = 0;
  const ENEMY_ATTACK_PULSES = [5.0, 13.0, 21.0, 29.0, 37.0, 45.0, 53.0];

  function recordBuffWindow(
    key: string,
    label: string,
    sourceOpId: string,
    scope: TimelineBuffWindow['scope'],
    startSec: number,
    endSec: number,
    color: TimelineBuffWindow['color']
  ): void {
    const clampedEnd = Math.min(durationSec, endSec);
    if (clampedEnd <= startSec) return;
    let list = buffWindowsMap.get(key);
    if (!list) {
      list = [];
      buffWindowsMap.set(key, list);
    }
    const last = list[list.length - 1];
    if (last && startSec <= last.endSec + 0.06) {
      last.endSec = Math.max(last.endSec, clampedEnd);
    } else {
      list.push({
        id: `${key}_${list.length}`,
        label,
        sourceOpId,
        scope,
        startSec: round2(startSec),
        endSec: round2(clampedEnd),
        color,
      });
    }
  }

  function addTimedBuff(
    key: string,
    label: string,
    sourceIdx: number,
    scope: TimedStatBuff['scope'],
    stat: BuffEffect['stat'],
    value: number,
    t: number,
    durSec: number,
    color: TimelineBuffWindow['color'],
    nsKey?: string,
    excludeElement?: Element
  ): void {
    if (value <= 0 || durSec <= 0) return;
    const expiresAt = t + durSec;
    const existing = timedBuffs.find((b) => b.key === key);
    if (existing) {
      existing.value = Math.max(existing.value, value);
      existing.expiresAt = Math.max(existing.expiresAt, expiresAt);
      existing.label = label;
    } else {
      timedBuffs.push({
        key,
        label,
        sourceIdx,
        scope,
        nsKey,
        excludeElement,
        stat,
        value,
        expiresAt,
        color,
      });
    }
    const winScope: TimelineBuffWindow['scope'] =
      scope === 'enemy' ? 'enemy' : scope === 'self' ? 'self' : 'team';
    recordBuffWindow(key, label, members[sourceIdx].op.id, winScope, t, expiresAt, color);
  }

  function addIndependentStack(
    key: string,
    label: string,
    sourceIdx: number,
    scope: 'self' | 'team' | 'other_teammates',
    stat: BuffEffect['stat'],
    perStack: number,
    maxStacks: number,
    t: number,
    durSec: number,
    icdSec: number,
    color: TimelineBuffWindow['color'],
    nsKey?: string,
    maxBonusStat?: BuffEffect['stat'],
    maxBonusVal?: number,
    stacksToAdd = 1
  ): void {
    if (perStack <= 0 || durSec <= 0) return;
    let entry = stackBuffs.get(key);
    if (!entry) {
      entry = {
        key,
        label,
        sourceIdx,
        scope,
        nsKey,
        stat,
        perStack,
        maxStacks,
        icdSec,
        lastProcAt: -999,
        expiries: [],
        maxBonusStat,
        maxBonusVal,
        color,
      };
      stackBuffs.set(key, entry);
    }
    entry.expiries = entry.expiries.filter((e) => e > t);
    if (t - entry.lastProcAt + 1e-9 < entry.icdSec) return;
    entry.lastProcAt = t;
    for (let k = 0; k < stacksToAdd; k++) {
      entry.expiries.push(t + durSec);
      if (entry.expiries.length > entry.maxStacks) {
        entry.expiries.shift();
      }
    }
    const winScope: TimelineBuffWindow['scope'] = scope === 'self' ? 'self' : 'team';
    recordBuffWindow(key, label, members[sourceIdx].op.id, winScope, t, t + durSec, color);
  }

  function addChargeBuff(
    m: SimMember,
    key: string,
    label: string,
    stat: BuffEffect['stat'],
    perCharge: number,
    maxCharges: number,
    t: number,
    durSec: number,
    validKinds: Array<'battle' | 'combo' | 'ultimate'>,
    validElement?: Element
  ): void {
    if (perCharge <= 0) return;
    const existing = m.chargeBuffs.get(key);
    if (existing && existing.expiresAt > t) {
      existing.charges = Math.min(maxCharges, existing.charges + 1);
      existing.expiresAt = t + durSec;
    } else {
      m.chargeBuffs.set(key, {
        key,
        label,
        stat,
        perCharge,
        maxCharges,
        charges: 1,
        expiresAt: t + durSec,
        validKinds: new Set(validKinds),
        validElement,
      });
    }
  }

  // Trigger battle-entry weapon passives (e.g. Farsight 20s)
  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    if (m.cfg.s3Id === 'sk_wpn_sword_0026' && m.cfg.s3Bb) {
      const val = (m.cfg.s3Bb.dmg_up ?? 0) * 2; // battle entry + skill hit
      addTimedBuff(
        `wpn_farsight_${i}`,
        'Farsight (+Team DMG)',
        i,
        'team',
        'allDmgPct',
        val,
        0,
        m.cfg.s3Bb.duration ?? 20,
        'yellow',
        'wpn_farsight'
      );
    }
  }

  function pruneExpiredState(t: number): void {
    if (enemy.infliction && t >= enemy.infliction.expiresAt - 1e-9) {
      enemy.infliction = null;
    }
    if (enemy.electrification && t >= enemy.electrification.expiresAt - 1e-9) {
      enemy.electrification = null;
    }
    if (enemy.combustion && t >= enemy.combustion.expiresAt - 1e-9) {
      enemy.combustion = null;
    }
    if (enemy.solidification && t >= enemy.solidification.expiresAt - 1e-9) {
      enemy.solidification = null;
    }
    if (enemy.corrosion && t >= enemy.corrosion.expiresAt - 1e-9) {
      enemy.corrosion = null;
    }
    if (enemy.vulnStacks > 0 && t >= enemy.vulnExpiresAt - 1e-9) {
      enemy.vulnStacks = 0;
    }
    if (enemy.breach && t >= enemy.breach.expiresAt - 1e-9) {
      enemy.breach = null;
    }
    if (enemy.originiumCrystal && t >= enemy.originiumCrystal.expiresAt - 1e-9) {
      enemy.originiumCrystal = null;
    }
    if (linkStacks > 0 && t >= linkExpiresAt - 1e-9) {
      linkStacks = 0;
    }
    if (enemy.staggeredUntil > 0 && t >= enemy.staggeredUntil - 1e-9) {
      enemy.staggeredUntil = 0;
      enemy.poise = 0;
      enemy.staggerNodeTriggered = false;
      enemy.finisherAvailable = false;
      enemy.postStaggerPenaltyUntil = t + BOSS_POST_STAGGER_PENALTY_SEC;
    }
    for (let i = timedBuffs.length - 1; i >= 0; i--) {
      if (t >= timedBuffs[i].expiresAt - 1e-9) {
        timedBuffs.splice(i, 1);
      }
    }
    for (const entry of stackBuffs.values()) {
      entry.expiries = entry.expiries.filter((e) => e > t + 1e-9);
    }
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.thunderlances.length > 0) {
        m.thunderlances = m.thunderlances.filter((e) => e > t + 1e-9);
      }
      if (m.thunderlancesEx.length > 0) {
        m.thunderlancesEx = m.thunderlancesEx.filter((e) => e > t + 1e-9);
      }
      if (m.tangtangWhirlpools.length > 0) {
        m.tangtangWhirlpools = m.tangtangWhirlpools.filter((e) => e > t + 1e-9);
      }
      if (m.kayReturnTimes.length > 0) {
        let returned = 0;
        m.kayReturnTimes = m.kayReturnTimes.filter((rt) => {
          if (t >= rt - 1e-9) {
            returned++;
            return false;
          }
          return true;
        });
        if (returned > 0) {
          m.kayWeaponsOnHand = Math.min(3, m.kayWeaponsOnHand + returned);
        }
      }
      if (m.miminoMarkedUntil > 0 && t >= m.miminoMarkedUntil - 1e-9) {
        m.miminoMarkedUntil = 0;
        m.miminoBsMove2Ready = false;
      }
      if (m.xaihiCrystalUntil > 0 && t >= m.xaihiCrystalUntil - 1e-9) {
        m.xaihiCrystalCharges = 0;
        m.xaihiCrystalUntil = 0;
      }
      if (m.arcaneArrayUntil > 0 && t >= m.arcaneArrayUntil - 1e-9) {
        m.arcaneClusterCharges = 0;
        m.arcaneArrayUntil = 0;
      }
    }
  }

  function enemyStateSnap(t: number): string {
    const parts: string[] = [];
    if (enemy.infliction) {
      parts.push(`${enemy.infliction.el.slice(0, 4)}Inf(${enemy.infliction.stacks})`);
    }
    if (enemy.electrification) {
      parts.push(`Elec(L${enemy.electrification.level} ${round1(enemy.electrification.expiresAt - t)}s)`);
    }
    if (enemy.combustion) {
      parts.push(`Comb(L${enemy.combustion.level} ${round1(enemy.combustion.expiresAt - t)}s)`);
    }
    if (enemy.solidification) {
      parts.push(`Solid(L${enemy.solidification.level})`);
    }
    if (enemy.corrosion) {
      parts.push(`Corr(L${enemy.corrosion.level})`);
    }
    if (enemy.vulnStacks > 0) {
      parts.push(`Vuln(${enemy.vulnStacks})`);
    }
    if (enemy.breach) {
      parts.push(`Breach(L${enemy.breach.level})`);
    }
    if (enemy.originiumCrystal) {
      parts.push('Crystal');
    }
    if (t < enemy.staggeredUntil) {
      parts.push('STAGGERED');
    }
    if (linkStacks > 0) {
      parts.push(`Link(${linkStacks})`);
    }
    return parts.length > 0 ? parts.join(' · ') : 'Clean';
  }

  function applyExtraStat(extra: ExtraBuffAccumulator, stat: BuffEffect['stat'], val: number): void {
    switch (stat) {
      case 'atkPct':
        extra.atkPct += val;
        break;
      case 'allDmgPct':
        extra.allDmgPct += val;
        break;
      case 'artsDmgPct':
        extra.artsDmgPct += val;
        break;
      case 'physDmgPct':
        extra.physDmgPct += val;
        break;
      case 'heatDmgPct':
        extra.heatDmgPct += val;
        break;
      case 'electricDmgPct':
        extra.electricDmgPct += val;
        break;
      case 'cryoDmgPct':
        extra.cryoDmgPct += val;
        break;
      case 'natureDmgPct':
        extra.natureDmgPct += val;
        break;
      case 'artsIntensity':
        extra.artsIntensity += val;
        break;
      case 'ampAll':
        extra.ampAll += val;
        break;
      case 'ampArts':
        extra.ampArts += val;
        break;
      case 'ampPhysical':
        extra.ampPhysical += val;
        break;
      case 'ampHeat':
        extra.ampHeat += val;
        break;
      case 'ampElectric':
        extra.ampElectric += val;
        break;
      case 'ampCryo':
        extra.ampCryo += val;
        break;
      case 'ampNature':
        extra.ampNature += val;
        break;
      case 'suscAll':
        extra.suscAll += val;
        break;
      case 'suscArts':
        extra.suscArts += val;
        break;
      case 'suscPhysical':
        extra.suscPhysical += val;
        break;
      case 'suscHeat':
        extra.suscHeat += val;
        break;
      case 'suscElectric':
        extra.suscElectric += val;
        break;
      case 'suscCryo':
        extra.suscCryo += val;
        break;
      case 'suscNature':
        extra.suscNature += val;
        break;
      case 'resShredAll':
        extra.resShredAll += val;
        break;
      case 'resShredArts':
        extra.resShredArts += val;
        break;
      default:
        break;
    }
  }

  // Reusable scratch structures for instant hit evaluation
  const scratchBag = createEmptyStatBag();
  const scratchExtra = createExtraBuffAcc();

  function buildInstantStats(
    actorIdx: number,
    t: number,
    consumeChargeKind?: 'battle' | 'combo' | 'ultimate',
    hitElement?: Element
  ): {
    finalAtk: number;
    artsIntensity: number;
    critRate: number;
    critDmg: number;
    critMult: number;
    resIgnoreSelf: number;
    isStaggered: boolean;
    activeBuffTags: string[];
  } {
    const m = members[actorIdx];
    Object.assign(scratchBag, m.staticBag);
    resetExtraBuffAcc(scratchExtra);
    const activeBuffTags: string[] = [];
    const seenTag = new Set<string>();
    const addTag = (lbl: string) => {
      if (!seenTag.has(lbl)) {
        seenTag.add(lbl);
        activeBuffTags.push(lbl);
      }
    };

    // Deduplicate non-stacking team buffs (keep highest active value per nsKey)
    const nsBest = new Map<string, { stat: BuffEffect['stat']; value: number; label: string }>();

    for (let i = 0; i < timedBuffs.length; i++) {
      const b = timedBuffs[i];
      if (t >= b.expiresAt - 1e-9) continue;
      const applies =
        b.scope === 'enemy' ||
        b.scope === 'team' ||
        (b.scope === 'self' && b.sourceIdx === actorIdx) ||
        (b.scope === 'other_teammates' && b.sourceIdx !== actorIdx) ||
        (b.scope === 'controlled' && m.isControlled);
      if (!applies) continue;
      if (b.excludeElement && m.op.element === b.excludeElement) continue;

      if (b.nsKey) {
        const cur = nsBest.get(b.nsKey);
        if (!cur || b.value > cur.value) {
          nsBest.set(b.nsKey, { stat: b.stat, value: b.value, label: b.label });
        }
      } else if (b.scope === 'self') {
        if (b.stat.startsWith('amp') || b.stat.startsWith('susc') || b.stat.startsWith('resShred')) {
          applyExtraStat(scratchExtra, b.stat, b.value);
        } else {
          applyBuffToBag(scratchBag, b.stat, b.value);
        }
        addTag(b.label);
      } else {
        if (b.stat === 'critRate' || b.stat === 'critDmg' || b.stat === 'ultGainEff') {
          applyBuffToBag(scratchBag, b.stat, b.value);
        } else {
          applyExtraStat(scratchExtra, b.stat, b.value);
        }
        addTag(b.label);
      }
    }

    for (const entry of stackBuffs.values()) {
      const cnt = entry.expiries.filter((e) => e > t + 1e-9).length;
      if (cnt <= 0) continue;
      const applies =
        entry.scope === 'team' ||
        (entry.scope === 'self' && entry.sourceIdx === actorIdx) ||
        (entry.scope === 'other_teammates' && entry.sourceIdx !== actorIdx);
      if (!applies) continue;
      const totalVal = entry.perStack * cnt;
      const lbl = `${entry.label} ×${cnt}`;

      if (entry.nsKey) {
        const cur = nsBest.get(entry.nsKey);
        if (!cur || totalVal > cur.value) {
          nsBest.set(entry.nsKey, { stat: entry.stat, value: totalVal, label: lbl });
        }
      } else if (entry.scope === 'self') {
        applyBuffToBag(scratchBag, entry.stat, totalVal);
        if (cnt >= entry.maxStacks && entry.maxBonusStat && entry.maxBonusVal) {
          applyBuffToBag(scratchBag, entry.maxBonusStat, entry.maxBonusVal);
        }
        addTag(lbl);
      } else {
        applyExtraStat(scratchExtra, entry.stat, totalVal);
        addTag(lbl);
      }
    }

    for (const best of nsBest.values()) {
      applyExtraStat(scratchExtra, best.stat, best.value);
      addTag(best.label);
    }

    // Consume next-cast charge buffs (Bonekrusha, Type 50 Yinglung, Cohesive Traction, Grand Vision, etc.)
    if (consumeChargeKind) {
      for (const [k, cb] of m.chargeBuffs.entries()) {
        if (cb.charges <= 0 || t >= cb.expiresAt - 1e-9) {
          m.chargeBuffs.delete(k);
          continue;
        }
        if (!cb.validKinds.has(consumeChargeKind)) continue;
        if (cb.validElement && hitElement && cb.validElement !== hitElement) continue;
        applyBuffToBag(scratchBag, cb.stat, cb.perCharge * cb.charges);
        addTag(`${cb.label} ×${cb.charges}`);
        m.chargeBuffs.delete(k);
      }
    }

    // Enemy active debuffs
    if (enemy.electrification && t < enemy.electrification.expiresAt - 1e-9) {
      scratchExtra.suscArts += enemy.electrification.suscArts;
      addTag(`Electrification L${enemy.electrification.level} (+${Math.round(enemy.electrification.suscArts * 100)}% Arts)`);
    }
    if (enemy.breach && t < enemy.breach.expiresAt - 1e-9) {
      scratchExtra.suscPhysical += enemy.breach.suscPhys;
      addTag(`Breach L${enemy.breach.level} (+${Math.round(enemy.breach.suscPhys * 100)}% Phys)`);
    }
    if (enemy.corrosion && t < enemy.corrosion.expiresAt - 1e-9) {
      const rampFrac = Math.min(1, Math.max(0, (t - enemy.corrosion.rampStartAt) / 10.0));
      const shred = enemy.corrosion.capShred * (0.3 + 0.7 * rampFrac);
      scratchExtra.resShredAll += shred;
      addTag(`Corrosion (-${shred.toFixed(1)} RES)`);
    }
    if (enemy.originiumCrystal && t < enemy.originiumCrystal.expiresAt - 1e-9) {
      scratchExtra.suscPhysical += 0.2;
      addTag('Originium Crystal (+20% Phys)');
    }

    const isStaggered = enemy.staggeredUntil > 0 && t < enemy.staggeredUntil - 1e-9;
    if (isStaggered) {
      addTag('STAGGERED (1.3×)');
      // Rapid Ascent vs Staggered bonus
      if (m.cfg.s3Id === 'sk_wpn_sword_0011' && m.cfg.s3Bb && (consumeChargeKind === 'battle' || consumeChargeKind === 'ultimate')) {
        scratchBag.staggerDmgPct += m.cfg.s3Bb.dmg_up ?? 0;
      }
    }

    // Dynamic attributes (exact optimizer.ts formula)
    const str =
      (m.baseStats.str + scratchBag.str) *
      (1 + scratchBag.allAttrPct + (m.op.mainAttr === 'str' ? scratchBag.mainAttrPct : m.op.subAttr === 'str' ? scratchBag.subAttrPct : 0));
    const agi =
      (m.baseStats.agi + scratchBag.agi) *
      (1 + scratchBag.allAttrPct + (m.op.mainAttr === 'agi' ? scratchBag.mainAttrPct : m.op.subAttr === 'agi' ? scratchBag.subAttrPct : 0));
    const intVal =
      (m.baseStats.int + scratchBag.int) *
      (1 + scratchBag.allAttrPct + (m.op.mainAttr === 'int' ? scratchBag.mainAttrPct : m.op.subAttr === 'int' ? scratchBag.subAttrPct : 0));
    const wil =
      (m.baseStats.wil + scratchBag.wil) *
      (1 + scratchBag.allAttrPct + (m.op.mainAttr === 'wil' ? scratchBag.mainAttrPct : m.op.subAttr === 'wil' ? scratchBag.subAttrPct : 0));

    const attrVals = { str, agi, int: intVal, wil };
    const mainVal = attrVals[m.op.mainAttr];
    const subVal = attrVals[m.op.subAttr];
    const statBonus = 1 + mainVal * 0.005 + subVal * 0.002;
    const finalAtk =
      ((m.baseStats.atk + m.wpnAtk) * (1 + scratchBag.atkPct + scratchExtra.atkPct) +
        scratchBag.flatAtk) *
      statBonus;

    const artsIntensity = scratchBag.artsIntensity + scratchExtra.artsIntensity;
    const critRate = Math.min(1, Math.max(0, m.baseStats.critRate + scratchBag.critRate));
    const critDmg = m.baseStats.critDmg + scratchBag.critDmg;
    const critMult = 1 + critRate * critDmg;

    let resIgnoreSelf = 0;
    if (m.op.id === 'chr_0016_laevat' && t < m.meltingFlameResIgnoreUntil && m.talentScale > 0) {
      resIgnoreSelf += 20 * m.talentScale;
      addTag('Melting Flame (-20 Heat RES)');
    }

    return {
      finalAtk,
      artsIntensity,
      critRate,
      critDmg,
      critMult,
      resIgnoreSelf,
      isStaggered,
      activeBuffTags,
    };
  }

  function getInstantAttr(actorIdx: number, attr: 'str' | 'agi' | 'int' | 'wil', t: number): number {
    const m = members[actorIdx];
    buildInstantStats(actorIdx, t);
    return (
      (m.baseStats[attr] + scratchBag[attr]) *
      (1 +
        scratchBag.allAttrPct +
        (m.op.mainAttr === attr ? scratchBag.mainAttrPct : m.op.subAttr === attr ? scratchBag.subAttrPct : 0))
    );
  }

  function getEffectiveComboCd(m: SimMember): number {
    return Math.max(2.5, m.kit.combo.cd * (1 - Math.min(0.65, m.staticBag.comboCdr)));
  }

  function addSp(amount: number, isRecovery: boolean, actorIdx: number, t: number): number {
    if (amount <= 0) return 0;
    const before = sp;
    const next = Math.min(MAX_SP, sp + amount);
    const actual = next - before;
    const wasted = amount - actual;
    sp = next;
    spGenerated += actual;
    spOvercapped += wasted;

    if (isRecovery && actorIdx >= 0) {
      onSpRecoveryProc(actorIdx, amount, t);
    }
    return actual;
  }

  function spendSp(cost: number, spReturnRefund: number, actorIdx: number, t: number): number {
    const actualCost = Math.min(sp, cost);
    sp = Math.max(0, sp - actualCost);
    spSpent += actualCost;

    // SP Return reduces net SP consumed for team USP and does NOT trigger Frontiers/Never Rest!
    const netForUsp = Math.max(0, actualCost - spReturnRefund);
    if (spReturnRefund > 0) {
      addSp(spReturnRefund, false, actorIdx, t);
    }

    // Team-wide USP from net SP spent (6.5 base USP per 100 net SP)
    if (netForUsp > 0) {
      const baseUsp = netForUsp * 0.065;
      for (let j = 0; j < members.length; j++) {
        const tm = members[j];
        if (tm.kit.ultimate.selfEnergyOnly && j !== actorIdx) continue;
        if (tm.ultModeUntil > t + 1e-9) continue; // Active transformation/channel Ult energy lockout!
        const gain = baseUsp * (1 + tm.staticBag.ultGainEff);
        const prev = tm.usp;
        tm.usp = Math.min(tm.kit.ultimate.energyCost, tm.usp + gain);
        if (prev < tm.kit.ultimate.energyCost && tm.usp >= tm.kit.ultimate.energyCost) {
          tm.ultFullSince = t;
        }
      }
    }
    return actualCost;
  }

  function grantSelfUsp(actorIdx: number, baseUsp: number, t: number): void {
    const m = members[actorIdx];
    if (baseUsp <= 0 || m.ultModeUntil > t + 1e-9) return;
    const gain = baseUsp * (1 + m.staticBag.ultGainEff);
    const prev = m.usp;
    m.usp = Math.min(m.kit.ultimate.energyCost, m.usp + gain);
    if (prev < m.kit.ultimate.energyCost && m.usp >= m.kit.ultimate.energyCost) {
      m.ultFullSince = t;
    }
  }

  function addPoise(amount: number, actorIdx: number, t: number): void {
    if (amount <= 0) return;
    if (t < enemy.staggeredUntil - 1e-9) return; // Poise locked while already staggered
    const m = members[actorIdx];
    const effAmount =
      amount *
      (1 + m.staticBag.staggerEffPct) *
      (t < enemy.postStaggerPenaltyUntil ? 0.5 : 1.0);
    const prevPoise = enemy.poise;
    enemy.poise = Math.min(BOSS_POISE_CAP, enemy.poise + effAmount);

    // Mid-bar partial Stagger Node (counts for Akekuri on_stagger!)
    if (!enemy.staggerNodeTriggered && prevPoise < BOSS_STAGGER_NODE && enemy.poise >= BOSS_STAGGER_NODE) {
      enemy.staggerNodeTriggered = true;
      staggerWindows.push({ startSec: round2(t), endSec: round2(Math.min(durationSec, t + 2.0)), isNode: true });
      dispatchCombosForEvent('STAGGER_NODE', t, actorIdx);
    }

    // Full Stagger Break!
    if (enemy.poise >= BOSS_POISE_CAP) {
      enemy.staggeredUntil = t + STAGGER_DURATION_SEC;
      enemy.finisherAvailable = true;
      staggerWindows.push({
        startSec: round2(t),
        endSec: round2(Math.min(durationSec, enemy.staggeredUntil)),
      });
      recordBuffWindow('enemy_stagger', 'STAGGER (1.3× DMG)', 'enemy', 'enemy', t, enemy.staggeredUntil, 'yellow');
      dispatchCombosForEvent('STAGGER_BREAK', t, actorIdx);
    }
  }

  function logEvent(
    t: number,
    actorIdx: number,
    kind: TimelineEventKind,
    label: string,
    damage: number,
    spDelta: number,
    activeBuffTags: string[],
    detail?: string,
    rawNonCritDamage?: number,
    castDur = 0.4
  ): void {
    totalDamage += damage;
    events.push({
      id: ++eventIdSeq,
      t: round2(t),
      durationSec: round2(castDur),
      actorId: members[actorIdx].op.id,
      actorName: members[actorIdx].op.name,
      kind,
      label,
      detail,
      damage: Math.round(damage),
      rawNonCritDamage: rawNonCritDamage !== undefined ? Math.round(rawNonCritDamage) : undefined,
      spDelta: Math.round(spDelta * 10) / 10,
      spAfter: Math.round(sp * 10) / 10,
      staggerPctAfter: Math.round((enemy.poise / BOSS_POISE_CAP) * 100),
      activeBuffTags: activeBuffTags.slice(0, 8),
      enemyStateSnap: enemyStateSnap(t),
    });
  }

  // ==================== WEAPON & GEAR DYNAMIC TRIGGER HOOKS ====================

  function onSpRecoveryProc(actorIdx: number, spRecovered: number, t: number): void {
    const m = members[actorIdx];
    // Pogranichnik Talent 1: Fervent Morale every 80 SP recovered (lasts 20s!)
    if (m.op.id === 'chr_0029_pograni') {
      m.pogSpAccum += spRecovered;
      while (m.pogSpAccum >= 80) {
        m.pogSpAccum -= 80;
        addIndependentStack(
          `pog_fervent_${actorIdx}`,
          'Fervent Morale',
          actorIdx,
          'self',
          'atkPct',
          0.08,
          m.pot >= 3 ? 5 : 3,
          t,
          20,
          0,
          'phys'
        );
      }
    }

    // 3pc Frontiers (suit_atb01)
    if (m.cfg.suitId === 'suit_atb01' && m.cfg.suitBb) {
      addTimedBuff(
        `suit_atb01_${actorIdx}`,
        'Frontiers (+16% Team DMG)',
        actorIdx,
        'team',
        'allDmgPct',
        m.cfg.suitBb.dmg_up ?? 0.16,
        t,
        m.cfg.suitBb.duration ?? 15,
        'yellow',
        'suit_atb01'
      );
    }

    const bb = m.cfg.s3Bb;
    if (!bb) return;
    switch (m.cfg.s3Id) {
      case 'sk_wpn_sword_0016': // Never Rest (5×30s independent stacks, 0.1s ICD)
        addIndependentStack(
          `wpn_never_rest_self_${actorIdx}`,
          'Never Rest (Self Phys)',
          actorIdx,
          'self',
          'physDmgPct',
          bb.phy_dmg_up2 ?? 0,
          bb.max_stack ?? 5,
          t,
          bb.duration ?? 30,
          0.1,
          'phys'
        );
        addIndependentStack(
          `wpn_never_rest_team_${actorIdx}`,
          'Never Rest (Team Phys)',
          actorIdx,
          'other_teammates',
          'physDmgPct',
          bb.phy_dmg_up3 ?? 0,
          bb.max_stack ?? 5,
          t,
          bb.duration ?? 30,
          0.1,
          'phys',
          'wpn_never_rest'
        );
        break;
      case 'sk_wpn_sword_0012': // Thermite Cutter
        addIndependentStack(
          `wpn_thermite_${actorIdx}`,
          'Thermite Cutter (+Team ATK)',
          actorIdx,
          'team',
          'atkPct',
          bb.atk_up2 ?? 0,
          bb.max_stack ?? 2,
          t,
          bb.duration ?? 20,
          0.1,
          'yellow',
          'wpn_thermite'
        );
        break;
      case 'sk_wpn_sword_0019': // OBJ Edge of Lightness
        addIndependentStack(
          `wpn_obj_edge_${actorIdx}`,
          'OBJ Edge (+Team ATK)',
          actorIdx,
          'team',
          'atkPct',
          bb.atk_up ?? 0,
          bb.max_stack ?? 3,
          t,
          bb.duration ?? 20,
          0.1,
          'yellow',
          'wpn_obj_edge'
        );
        break;
      case 'sk_wpn_lance_0017': // Sweet Deal
        addIndependentStack(
          `wpn_sweet_deal_${actorIdx}`,
          'Sweet Deal (+Team ATK)',
          actorIdx,
          'team',
          'atkPct',
          bb.atk_up ?? 0,
          bb.max_stack ?? 3,
          t,
          bb.duration ?? 30,
          0.1,
          'yellow',
          'wpn_sweet_deal'
        );
        break;
      case 'sk_wpn_lance_0015': // Blessing of Lustrous Carmine
        addTimedBuff(
          `wpn_carmine_${actorIdx}`,
          'Lustrous Carmine (+Team Heat)',
          actorIdx,
          'team',
          'heatDmgPct',
          bb.fire_dmg_up ?? 0,
          t,
          bb.duration ?? 20,
          'heat',
          'wpn_carmine'
        );
        break;
      case 'sk_wpn_lance_0018': // Raid Comet
        addTimedBuff(
          `wpn_raid_comet_${actorIdx}`,
          'Raid Comet (+Team Nature)',
          actorIdx,
          'team',
          'natureDmgPct',
          bb.nature_dmg_up2 ?? bb.dmg_up ?? 0,
          t,
          bb.duration ?? 20,
          'nature',
          'wpn_raid_comet'
        );
        break;
      default:
        break;
    }
  }

  function applyKitBuffEffects(
    actorIdx: number,
    buffs: BuffEffect[] | undefined,
    t: number,
    color: TimelineBuffWindow['color']
  ): void {
    if (!buffs || buffs.length === 0) return;
    const m = members[actorIdx];
    for (let i = 0; i < buffs.length; i++) {
      const bf = buffs[i];
      let val = bf.value;
      if (bf.scaleAttr && bf.scalePerPoint) {
        const attrV = getInstantAttr(actorIdx, bf.scaleAttr, t);
        val = Math.min(bf.scaleMax ?? 1, attrV * bf.scalePerPoint);
      }
      if (val <= 0) continue;
      // Skip Perlica P3 steady-state +28% proxy since timeline tracks exact 2×5s +20% ATK stacks dynamically
      if (m.op.id === 'chr_0004_pelica' && bf.label.includes('Supervisory Duties')) {
        continue;
      }
      // Arclight Talent 1 (Wildland Trekker) activates on 3rd Electrification consumption
      if (m.op.id === 'chr_0007_ikut' && bf.stat === 'electricDmgPct' && m.arclightConsumeCount < 3) {
        continue;
      }
      // Arcane Talent 1: INT >= WIL -> self Arts Amp; WIL > INT -> enemy Nature/Cryo Susc
      if (m.op.id === 'chr_0032_lizhiyan') {
        if (bf.stat === 'ampArts' && m.staticInt < m.staticWil) continue;
        if ((bf.stat === 'suscNature' || bf.stat === 'suscCryo') && m.staticInt >= m.staticWil) continue;
      }
      // Gilberta Gravity Field: 5s duration, 30% + 3%*vulnStacks (+10% at P2)
      let dur = bf.durationSec ?? 12;
      if (m.op.id === 'chr_0013_aglina' && bf.stat === 'suscArts') {
        dur = 5.0;
        val = 0.3 + 0.03 * enemy.vulnStacks + (m.pot >= 2 ? 0.1 : 0);
      }
      addTimedBuff(
        `kit_${m.op.id}_${bf.stat}_${i}`,
        bf.label,
        actorIdx,
        bf.target,
        bf.stat,
        val,
        t,
        dur,
        color
      );
    }
  }

  function onSkillCastGearWeaponHooks(
    actorIdx: number,
    kind: 'battle' | 'combo' | 'ultimate',
    inflictMask: number,
    t: number
  ): void {
    const m = members[actorIdx];

    // Type 50 Yinglung (suit_atk02): ANY teammate BS gives +1 Combo charge to wearer
    if (kind === 'battle') {
      for (let j = 0; j < members.length; j++) {
        const tm = members[j];
        if (tm.cfg.suitId === 'suit_atk02' && tm.cfg.suitBb) {
          addChargeBuff(
            tm,
            'suit_atk02',
            'Type 50 Yinglung (+Combo)',
            'comboDmgPct',
            tm.cfg.suitBb.dmg_up ?? 0.2,
            tm.cfg.suitBb.max_stack ?? 3,
            t,
            30,
            ['combo']
          );
        }
      }
    }

    // Eternal Xiranite (suit_usp02): amp | protection | susceptibility | weakness -> +16% Teammates 15s
    const ampProtSuscWeak =
      STATUS_BIT.amp | STATUS_BIT.protection | STATUS_BIT.susceptibility | STATUS_BIT.weakness;
    if (m.cfg.suitId === 'suit_usp02' && m.cfg.suitBb && (inflictMask & ampProtSuscWeak) !== 0) {
      addTimedBuff(
        `suit_usp02_${actorIdx}`,
        'Eternal Xiranite (+16% Allies)',
        actorIdx,
        'other_teammates',
        'allDmgPct',
        m.cfg.suitBb.dmg_up ?? 0.16,
        t,
        m.cfg.suitBb.duration ?? 15,
        'cyan',
        'suit_usp02'
      );
    }

    // Qingbo (suit_combo_cd01) & Bonekrusha (suit_attri01) on own Combo
    if (kind === 'combo') {
      if (m.cfg.suitId === 'suit_combo_cd01' && m.cfg.suitBb) {
        const val = m.cfg.suitBb.spell_up ?? 0.2;
        const dur = m.cfg.suitBb.duration ?? 15;
        const maxS = m.cfg.suitBb.max_stack ?? 2;
        addIndependentStack(`suit_qingbo_bs_${actorIdx}`, 'Qingbo (+Skill DMG)', actorIdx, 'self', 'battleDmgPct', val, maxS, t, dur, 0, 'cyan');
        addIndependentStack(`suit_qingbo_cb_${actorIdx}`, 'Qingbo (+Skill DMG)', actorIdx, 'self', 'comboDmgPct', val, maxS, t, dur, 0, 'cyan');
        addIndependentStack(`suit_qingbo_ul_${actorIdx}`, 'Qingbo (+Skill DMG)', actorIdx, 'self', 'ultDmgPct', val, maxS, t, dur, 0, 'cyan');
      }
      if (m.cfg.suitId === 'suit_attri01' && m.cfg.suitBb) {
        addChargeBuff(
          m,
          'suit_attri01',
          'Bonekrusha (+BS)',
          'battleDmgPct',
          m.cfg.suitBb.dmg_up ?? 0.3,
          m.cfg.suitBb.max_stack ?? 2,
          t,
          30,
          ['battle']
        );
      }
    }

    // Weapon S3 cast-triggered hooks
    const bb = m.cfg.s3Bb;
    if (!bb) return;
    switch (m.cfg.s3Id) {
      case 'sk_wpn_funnel_0016': // Type 42: Solemn Phalanx (INT >= WIL -> Susc +ATK; WIL > INT -> Susc +Enemy Arts Taken)
        if ((inflictMask & STATUS_BIT.susceptibility) !== 0) {
          if (m.staticInt >= m.staticWil && bb.atk_up2) {
            addTimedBuff(`wpn_solemn_atk_${actorIdx}`, 'Solemn Phalanx (+ATK)', actorIdx, 'self', 'atkPct', bb.atk_up2, t, bb.duration ?? 20, 'electric');
          } else if (m.staticInt < m.staticWil && (bb.spell_dmg_taken_up2 ?? bb.spell_dmg_taken_up)) {
            addTimedBuff(`wpn_solemn_susc_${actorIdx}`, 'Solemn Phalanx (+Arts Taken)', actorIdx, 'enemy', 'suscArts', bb.spell_dmg_taken_up2 ?? bb.spell_dmg_taken_up ?? 0, t, bb.duration3 ?? 25, 'electric', 'wpn_solemn_susc');
          }
        }
        break;
      case 'sk_wpn_funnel_0017': // Flickers in the Mist: team Amp -> +Electric DMG
        if ((inflictMask & STATUS_BIT.amp) !== 0 && bb.pulse_dmg_up2) {
          addIndependentStack(`wpn_flickers_${actorIdx}`, 'Flickers in the Mist (+Elec)', actorIdx, 'self', 'electricDmgPct', bb.pulse_dmg_up2, bb.max_stack ?? 3, t, bb.duration ?? 30, 0.1, 'electric');
        }
        break;
      case 'sk_wpn_funnel_0019': // Umbra of Frigid Eventide: BS -> +AI, Cryo -> +Arts DMG
        if (kind === 'battle' && bb.phy_spell_up) {
          addTimedBuff(`wpn_umbra_ai_${actorIdx}`, 'Umbra Eventide (+AI)', actorIdx, 'self', 'artsIntensity', bb.phy_spell_up, t, bb.duration ?? 15, 'cryo');
        }
        if ((inflictMask & STATUS_BIT.cryo_inflict) !== 0 && bb.spell_dmg_up2) {
          addIndependentStack(`wpn_umbra_arts_${actorIdx}`, 'Umbra Eventide (+Arts)', actorIdx, 'self', 'artsDmgPct', bb.spell_dmg_up2, bb.max_stack ?? 3, t, bb.duration2 ?? 20, 0.1, 'cryo');
        }
        break;
      case 'sk_wpn_sword_0014': // White Night Nova: Arts Inflict/Reaction -> +Arts Intensity
        if ((inflictMask & (ARTS_INFLICT_MASK | ARTS_REACTION_MASK)) !== 0 && bb.phy_spell_up) {
          addTimedBuff(`wpn_wnn_${actorIdx}`, 'White Night Nova (+AI)', actorIdx, 'self', 'artsIntensity', bb.phy_spell_up, t, bb.duration ?? 15, 'cyan');
        }
        break;
      case 'sk_wpn_sword_0024': // Complexed Industry: Electric Inflict/Reaction -> +Elec DMG
        if ((inflictMask & (STATUS_BIT.electric_inflict | STATUS_BIT.electrification)) !== 0 && bb.pulse_dmg_up) {
          addTimedBuff(`wpn_complexed_${actorIdx}`, 'Complexed Industry (+Elec)', actorIdx, 'self', 'electricDmgPct', bb.pulse_dmg_up, t, bb.duration ?? 15, 'electric');
        }
        break;
      case 'sk_wpn_lance_0007': // Beacon of Duty: Heat -> +Heat DMG
        if ((inflictMask & (STATUS_BIT.heat_inflict | STATUS_BIT.combustion)) !== 0 && bb.dmg_up) {
          addTimedBuff(`wpn_beacon_${actorIdx}`, 'Beacon of Duty (+Heat)', actorIdx, 'self', 'heatDmgPct', bb.dmg_up, t, bb.duration ?? 20, 'heat');
        }
        break;
      case 'sk_wpn_funnel_0009': // Oblivion: Ult -> spell_dmg_up 15s; Combo -> spell_dmg_up2 15s
        if (kind === 'ultimate' && bb.spell_dmg_up) {
          addTimedBuff(`wpn_obliv_ult_${actorIdx}`, 'Oblivion (+Arts Ult)', actorIdx, 'self', 'artsDmgPct', bb.spell_dmg_up, t, bb.duration ?? 15, 'electric');
        }
        if (kind === 'combo' && bb.spell_dmg_up2) {
          addTimedBuff(`wpn_obliv_cb_${actorIdx}`, 'Oblivion (+Arts Combo)', actorIdx, 'self', 'artsDmgPct', bb.spell_dmg_up2, t, bb.duration2 ?? 15, 'electric');
        }
        break;
      case 'sk_wpn_funnel_0015': // Lone Barge: Ult -> pulse_dmg_up3 25s
        if (kind === 'ultimate' && bb.pulse_dmg_up3) {
          addTimedBuff(`wpn_lone_ult_${actorIdx}`, 'Lone Barge (+BS)', actorIdx, 'self', 'battleDmgPct', bb.pulse_dmg_up3, t, bb.duration2 ?? 25, 'electric');
        }
        break;
      case 'sk_wpn_funnel_0011': // Delivery Guaranteed: Combo Lift -> +Team Arts DMG
        if (kind === 'combo' && (inflictMask & STATUS_BIT.lift) !== 0) {
          const stacks = Math.min(bb.max_stack ?? 3, isAoe ? 3 : 1);
          addTimedBuff(
            `wpn_delivery_${actorIdx}`,
            'Delivery Guaranteed (+Team Arts)',
            actorIdx,
            'team',
            'artsDmgPct',
            (bb.spell_dmg_up ?? 0) + (bb.spell_dmg_up2 ?? 0) * stacks,
            t,
            bb.duration ?? 15,
            'nature',
            'wpn_delivery'
          );
        }
        break;
      case 'sk_wpn_funnel_0006': // Opus: Etch Figure: BS Nature -> +Teammates Arts
        if (kind === 'battle' && (inflictMask & STATUS_BIT.nature_inflict) !== 0) {
          const stacks = Math.min(bb.max_stack ?? 3, isAoe ? 3 : 1);
          addTimedBuff(
            `wpn_etch_${actorIdx}`,
            'Opus: Etch Figure (+Allies Arts)',
            actorIdx,
            'other_teammates',
            'artsDmgPct',
            (bb.spell_dmg_up ?? 0) + (bb.spell_dmg_up2 ?? 0) * stacks,
            t,
            bb.duration ?? 15,
            'nature',
            'wpn_etch'
          );
        }
        break;
      case 'sk_wpn_funnel_0010': // Chivalric Virtues: Heal -> +Team ATK 15s
        if ((inflictMask & STATUS_BIT.heal) !== 0) {
          addTimedBuff(
            `wpn_chivalric_${actorIdx}`,
            'Chivalric Virtues (+Team ATK)',
            actorIdx,
            'team',
            'atkPct',
            bb.atk_up ?? 0,
            t,
            bb.duration ?? 15,
            'ok',
            'wpn_chivalric'
          );
        }
        break;
      case 'sk_wpn_funnel_0005': // Stanza of Memorials: Ult -> +Allies other-element DMG 20s
        if (kind === 'ultimate') {
          addTimedBuff(
            `wpn_stanza_${actorIdx}`,
            'Stanza of Memorials (+Allies)',
            actorIdx,
            'other_teammates',
            'allDmgPct',
            bb.dmg_up ?? 0,
            t,
            bb.duration ?? 20,
            'cyan',
            `wpn_stanza_${m.op.element}`,
            m.op.element
          );
        }
        break;
      case 'sk_wpn_funnel_0018': // Junction Point: Combo Susc/Inflict -> +Team Arts
        if (kind === 'combo' && (inflictMask & (STATUS_BIT.susceptibility | ARTS_INFLICT_MASK)) !== 0) {
          addIndependentStack(`wpn_junction_${actorIdx}`, 'Junction Point (+Team Arts)', actorIdx, 'team', 'artsDmgPct', bb.spell_dmg_up ?? 0, bb.max_stack ?? 2, t, bb.duration ?? 20, 0.1, 'nature', 'wpn_junction');
        }
        break;
      case 'sk_wpn_sword_0006': // Forgeborn Scathe: Ult -> +Basic DMG 20s
        if (kind === 'ultimate' && bb.normal_atk_up) {
          addTimedBuff(`wpn_forgeborn_${actorIdx}`, 'Forgeborn Scathe (+Basic)', actorIdx, 'self', 'basicDmgPct', bb.normal_atk_up, t, bb.duration ?? 20, 'heat');
        }
        break;
      case 'sk_wpn_lance_0006': // Cohesive Traction: Combo -> next BS +Electric DMG
        if (kind === 'combo' && bb.pulse_dmg_up) {
          addChargeBuff(m, 'wpn_cohesive', 'Cohesive Traction (+BS Elec)', 'electricDmgPct', bb.pulse_dmg_up, bb.max_stack ?? 3, t, bb.duration ?? 30, ['battle'], 'Electric');
        }
        break;
      case 'sk_wpn_pistol_0007': // Home Longing: Combo -> next BS +Cryo/Nature
        if (kind === 'combo' && bb.dmg_up) {
          addChargeBuff(m, 'wpn_home_longing', 'Home Longing (+BS)', 'battleDmgPct', bb.dmg_up, bb.max_stack ?? 2, t, bb.duration ?? 20, ['battle']);
        }
        break;
      case 'sk_wpn_pistol_0008': // Wedge: BS -> +Arts DMG 15s
        if (kind === 'battle' && bb.spell_dmg_up2) {
          addTimedBuff(`wpn_wedge_${actorIdx}`, 'Wedge (+Arts)', actorIdx, 'self', 'artsDmgPct', bb.spell_dmg_up2, t, bb.duration ?? 15, 'cyan');
        }
        break;
      case 'sk_wpn_pistol_0013': // Star of Tomorrow: Vuln or Arts Inflict -> +Team Phys/Arts
        if ((inflictMask & (VULN_APPLY_MASK | ARTS_INFLICT_MASK)) !== 0 && bb.dmg_up) {
          addTimedBuff(`wpn_star_tmrw_${actorIdx}`, 'Star of Tomorrow (+Team DMG)', actorIdx, 'team', 'allDmgPct', bb.dmg_up, t, bb.duration ?? 20, 'yellow', 'wpn_star_tmrw');
        }
        break;
      case 'sk_wpn_lance_0011': // JET: BS -> +Arts DMG
        if (kind === 'battle' && bb.spell_dmg_up2) {
          addTimedBuff(`wpn_jet_${actorIdx}`, 'JET (+Arts)', actorIdx, 'self', 'artsDmgPct', bb.spell_dmg_up2, t, bb.duration ?? 15, 'cyan');
        }
        break;
      case 'sk_wpn_lance_0014': // Bedazzling Night Debut: Heal -> +Allies ATK
        if ((inflictMask & STATUS_BIT.heal) !== 0 && bb.atk_up) {
          addIndependentStack(`wpn_bedazzling_${actorIdx}`, 'Bedazzling Night (+Allies ATK)', actorIdx, 'other_teammates', 'atkPct', bb.atk_up, bb.max_stack ?? 4, t, bb.duration ?? 20, 0.1, 'ok', 'wpn_bedazzling');
        }
        break;
      case 'sk_wpn_sword_0023': // Dessert Moment: Combo Heal -> +Team DMG
      case 'sk_wpn_lance_0016': // Golden Age: Combo Heal -> +Team DMG
        if (kind === 'combo' && (inflictMask & STATUS_BIT.heal) !== 0 && (bb.dmg_up || bb.atk_up)) {
          addTimedBuff(`wpn_cb_heal_${actorIdx}`, `${m.weapon.name} (+Team)`, actorIdx, 'team', bb.dmg_up ? 'allDmgPct' : 'atkPct', bb.dmg_up ?? bb.atk_up ?? 0, t, bb.duration ?? 20, 'ok', `wpn_${m.cfg.s3Id}`);
        }
        break;
      default:
        break;
    }

    // Grand Vision: Crystal / Solidification apply -> next Phys BS or Ult +phy_dmg_up
    if (
      m.cfg.s3Id === 'sk_wpn_sword_0021' &&
      bb.phy_dmg_up &&
      (inflictMask & (STATUS_BIT.originium_crystal | STATUS_BIT.solidification | STATUS_BIT.lift)) !== 0
    ) {
      addChargeBuff(m, 'wpn_grand_vision', 'Grand Vision (+Phys Skill)', 'physDmgPct', bb.phy_dmg_up, 1, t, bb.duration ?? 20, ['battle', 'ultimate'], 'Physical');
    }

    // Crit-stacking weapons/suits (MI Security, Artzy Tyrannical, Lupine Scarlet)
    const inst = buildInstantStats(actorIdx, t);
    if (m.cfg.suitId === 'suit_criti01' && m.cfg.suitBb) {
      const hitsEst = kind === 'ultimate' ? 4 : 2;
      m.miSecCritAccum += hitsEst * inst.critRate;
      while (m.miSecCritAccum >= 1) {
        m.miSecCritAccum -= 1;
        addIndependentStack(
          `suit_misec_${actorIdx}`,
          'MI Security',
          actorIdx,
          'self',
          'atkPct',
          m.cfg.suitBb.atk_up ?? 0.05,
          m.cfg.suitBb.max_stack ?? 5,
          t,
          m.cfg.suitBb.duration ?? 5,
          0,
          'yellow',
          undefined,
          'critRate',
          m.cfg.suitBb.crit_up2 ?? 0.05
        );
      }
    }
    if (m.cfg.s3Id === 'sk_wpn_pistol_0010' && bb.cryst_dmg_up2 && (kind === 'battle' || kind === 'combo')) {
      m.artzyCritAccum += 2 * inst.critRate;
      while (m.artzyCritAccum >= 1) {
        m.artzyCritAccum -= 1;
        addIndependentStack(`wpn_artzy_${actorIdx}`, 'Artzy Tyrannical', actorIdx, 'self', 'cryoDmgPct', bb.cryst_dmg_up2, bb.max_stack ?? 3, t, bb.duration ?? 30, 0.1, 'cryo');
      }
    }
  }

  // ==================== REACTION & PHYSICAL STATUS STATE MACHINES ====================

  function onReactionAppliedHooks(
    actorIdx: number,
    reactionType: 'electrification' | 'combustion' | 'solidification' | 'corrosion',
    level: number,
    t: number,
    deferCombos = false
  ): void {
    reactionCounts[reactionType] = (reactionCounts[reactionType] ?? 0) + 1;
    const m = members[actorIdx];

    // Perlica P3: +20% ATK for 5s (max 2 stacks) when applying Electrification
    if (m.op.id === 'chr_0004_pelica' && reactionType === 'electrification' && m.pot >= 3) {
      addIndependentStack(`pelica_p3_${actorIdx}`, 'Perlica P3 (+20% ATK)', actorIdx, 'self', 'atkPct', 0.2, 2, t, 5.0, 0, 'electric');
    }

    // 3pc Pulser Labs (suit_pulse_cryst01)
    if (m.cfg.suitId === 'suit_pulse_cryst01' && m.cfg.suitBb) {
      if (reactionType === 'electrification') {
        addTimedBuff(`suit_pulser_e_${actorIdx}`, 'Pulser Labs (+50% Elec)', actorIdx, 'self', 'electricDmgPct', m.cfg.suitBb.pulse_dmg_up ?? 0.5, t, m.cfg.suitBb.duration ?? 10, 'electric');
      } else if (reactionType === 'solidification') {
        addTimedBuff(`suit_pulser_c_${actorIdx}`, 'Pulser Labs (+50% Cryo)', actorIdx, 'self', 'cryoDmgPct', m.cfg.suitBb.cryst_dmg_up ?? 0.5, t, m.cfg.suitBb.duration2 ?? 10, 'cryo');
      }
    }

    // 3pc Hot Work (suit_fire_natr01)
    if (m.cfg.suitId === 'suit_fire_natr01' && m.cfg.suitBb) {
      if (reactionType === 'combustion') {
        addTimedBuff(`suit_hotwork_h_${actorIdx}`, 'Hot Work (+50% Heat)', actorIdx, 'self', 'heatDmgPct', m.cfg.suitBb.fire_dmg_up ?? 0.5, t, m.cfg.suitBb.duration ?? 10, 'heat');
      } else if (reactionType === 'corrosion') {
        addTimedBuff(`suit_hotwork_n_${actorIdx}`, 'Hot Work (+50% Nature)', actorIdx, 'self', 'natureDmgPct', m.cfg.suitBb.nature_dmg_up ?? 0.5, t, m.cfg.suitBb.duration2 ?? 10, 'nature');
      }
    }

    // Weapon reaction-apply hooks (Wild Wanderer, Lunar Calling)
    if (reactionType === 'electrification' && m.cfg.s3Bb) {
      if (m.cfg.s3Id === 'sk_wpn_funnel_0004') {
        const val = m.cfg.s3Bb.dmg_up ?? 0;
        addTimedBuff(`wpn_wild_e_${actorIdx}`, 'Wild Wanderer (+Team Elec)', actorIdx, 'team', 'electricDmgPct', val, t, m.cfg.s3Bb.duration ?? 15, 'electric', 'wpn_wild_elec');
        addTimedBuff(`wpn_wild_p_${actorIdx}`, 'Wild Wanderer (+Team Phys)', actorIdx, 'team', 'physDmgPct', val, t, m.cfg.s3Bb.duration ?? 15, 'phys', 'wpn_wild_phys');
      } else if (m.cfg.s3Id === 'sk_wpn_sword_0025') {
        addTimedBuff(`wpn_lunar_${actorIdx}`, 'Lunar Calling (+Team Elec)', actorIdx, 'team', 'electricDmgPct', m.cfg.s3Bb.pulse_dmg_up ?? 0, t, m.cfg.s3Bb.duration ?? 20, 'electric', 'wpn_lunar');
      }
    }

    if (!deferCombos) {
      dispatchCombosForEvent('REACTION_APPLIED', t, actorIdx, { reactionType, level });
    }
  }

  function onReactionConsumedHooks(
    actorIdx: number,
    reactionType: 'electrification' | 'combustion' | 'solidification' | 'corrosion',
    level: number,
    t: number
  ): void {
    const m = members[actorIdx];

    // 3pc Xiranflow (suit_expend_spell01)
    if (m.cfg.suitId === 'suit_expend_spell01' && m.cfg.suitBb && (reactionType === 'electrification' || reactionType === 'corrosion')) {
      const val = m.cfg.suitBb.spell_dmg_up ?? 0.15;
      addIndependentStack(`suit_xiran_e_${actorIdx}`, 'Xiranflow (+Elec/Nat)', actorIdx, 'self', 'electricDmgPct', val, m.cfg.suitBb.max_stack ?? 3, t, m.cfg.suitBb.duration ?? 25, 0, 'electric', undefined, undefined, undefined, level);
      addIndependentStack(`suit_xiran_n_${actorIdx}`, 'Xiranflow (+Elec/Nat)', actorIdx, 'self', 'natureDmgPct', val, m.cfg.suitBb.max_stack ?? 3, t, m.cfg.suitBb.duration ?? 25, 0, 'nature', undefined, undefined, undefined, level);
    }

    // Lone Barge, Dreams of the Starry Beach, Clannibal
    if (m.cfg.s3Bb) {
      if (m.cfg.s3Id === 'sk_wpn_funnel_0015' && m.cfg.s3Bb.pulse_dmg_up2) {
        addIndependentStack(`wpn_lone_con_${actorIdx}`, 'Lone Barge (+BS)', actorIdx, 'self', 'battleDmgPct', m.cfg.s3Bb.pulse_dmg_up2, m.cfg.s3Bb.max_stack ?? 2, t, m.cfg.s3Bb.duration ?? 20, 0, 'electric');
      } else if (m.cfg.s3Id === 'sk_wpn_funnel_0013' && reactionType === 'corrosion' && m.cfg.s3Bb.spell_dmg_taken_up) {
        addTimedBuff(`wpn_starry_${actorIdx}`, 'Starry Beach (+Arts Taken)', actorIdx, 'enemy', 'suscArts', m.cfg.s3Bb.spell_dmg_taken_up, t, m.cfg.s3Bb.duration ?? 25, 'nature', 'wpn_starry');
      } else if (m.cfg.s3Id === 'sk_wpn_pistol_0009' && t >= m.clannibalIcdUntil && m.cfg.s3Bb.spell_dmg_taken_up) {
        m.clannibalIcdUntil = t + 25;
        addTimedBuff(`wpn_clannibal_${actorIdx}`, 'Clannibal (+Arts Taken)', actorIdx, 'enemy', 'suscArts', m.cfg.s3Bb.spell_dmg_taken_up, t, m.cfg.s3Bb.duration ?? 15, 'cyan', 'wpn_clannibal');
      }
    }

    dispatchCombosForEvent('REACTION_CONSUMED', t, actorIdx, { reactionType, level });
  }

  function applyForcedReaction(
    actorIdx: number,
    reactionType: 'electrification' | 'combustion' | 'solidification' | 'corrosion',
    level: number,
    durSec: number,
    t: number,
    deferCombos = false
  ): void {
    const m = members[actorIdx];
    const inst = buildInstantStats(actorIdx, t);
    const ee = calcEE(inst.artsIntensity);

    if (reactionType === 'electrification') {
      const suscArts =
        (0.08 + 0.04 * level) * ee * m.potAdj.electrificationDebuffScale;
      // Note: Perlica forced Lv1 overwrites Lv2-4 down to Lv1!
      enemy.electrification = {
        level,
        suscArts,
        expiresAt: t + durSec,
        sourceIdx: actorIdx,
        isForced: true,
      };
      recordBuffWindow('enemy_electrification', `Electrification L${level}`, m.op.id, 'enemy', t, t + durSec, 'electric');
    } else if (reactionType === 'combustion') {
      const tickMultPerSec = (0.12 + 0.12 * level) * m.potAdj.combustionDotScale;
      enemy.combustion = {
        level,
        tickMultPerSec,
        nextTickAt: t + 1.0,
        expiresAt: t + durSec,
        sourceIdx: actorIdx,
        isForced: true,
      };
      recordBuffWindow('enemy_combustion', `Combustion L${level}`, m.op.id, 'enemy', t, t + durSec, 'heat');
    } else if (reactionType === 'solidification') {
      enemy.solidification = {
        level,
        expiresAt: t + durSec,
        sourceIdx: actorIdx,
        isForced: true,
      };
      recordBuffWindow('enemy_solidification', `Solidification L${level}`, m.op.id, 'enemy', t, t + durSec, 'cryo');
    } else if (reactionType === 'corrosion') {
      const capShred = (8 + 4 * level) * ee * m.potAdj.corrosionCapMult;
      const keepRamp = enemy.corrosion && t < enemy.corrosion.expiresAt ? enemy.corrosion.rampStartAt : t;
      const keepCap = enemy.corrosion && t < enemy.corrosion.expiresAt ? Math.max(enemy.corrosion.capShred, capShred) : capShred;
      enemy.corrosion = {
        level: enemy.corrosion ? Math.max(enemy.corrosion.level, level) : level,
        capShred: keepCap,
        rampStartAt: keepRamp,
        expiresAt: t + durSec + m.potAdj.corrosionExtraDurSec,
        sourceIdx: actorIdx,
        isForced: true,
      };
      recordBuffWindow('enemy_corrosion', `Corrosion L${enemy.corrosion.level}`, m.op.id, 'enemy', t, enemy.corrosion.expiresAt, 'nature');
    }

    onReactionAppliedHooks(actorIdx, reactionType, level, t, deferCombos);
  }

  function applyArtsInfliction(
    actorIdx: number,
    incomingEl: 'Electric' | 'Heat' | 'Cryo' | 'Nature',
    t: number
  ): void {
    const m = members[actorIdx];

    // 3pc Tide Surge (suit_burst01) & Type 42: Solemn Phalanx (INT >= WIL) on Arts Infliction
    if (m.cfg.suitId === 'suit_burst01' && m.cfg.suitBb) {
      addTimedBuff(`suit_tidesurge_${actorIdx}`, 'Tide Surge (+35% Arts)', actorIdx, 'self', 'artsDmgPct', m.cfg.suitBb.spell_dmg_up ?? 0.35, t, m.cfg.suitBb.duration ?? 15, 'cyan');
    }
    if (m.cfg.s3Id === 'sk_wpn_funnel_0016' && m.cfg.s3Bb && m.staticInt >= m.staticWil && m.cfg.s3Bb.spell_dmg_up) {
      addTimedBuff(`wpn_solemn_arts_${actorIdx}`, 'Solemn Phalanx (+Arts)', actorIdx, 'self', 'artsDmgPct', m.cfg.s3Bb.spell_dmg_up, t, m.cfg.s3Bb.duration ?? 20, 'electric');
    }

    // Fluorite P5: every Cryo/Nature Infliction cuts remaining Combo CD by 1s (1s ICD)
    if (incomingEl === 'Cryo' || incomingEl === 'Nature') {
      for (let j = 0; j < members.length; j++) {
        const fl = members[j];
        if (fl.op.id === 'chr_0022_bounda' && fl.pot >= 5 && t >= fl.fluoriteP5IcdUntil) {
          fl.fluoriteP5IcdUntil = t + 1.0;
          fl.comboReadyAt = Math.max(t, fl.comboReadyAt - 1.0);
        }
      }
    }

    if (!enemy.infliction) {
      enemy.infliction = { el: incomingEl, stacks: 1, expiresAt: t + INFLICTION_DURATION_SEC };
      dispatchCombosForEvent('ARTS_INFLICT_APPLIED', t, actorIdx, { el: incomingEl, stacks: 1 });
      return;
    }

    if (enemy.infliction.el === incomingEl) {
      // Same-element -> Arts Burst (160% ATK transformative) + stack up to 4 + timer refresh!
      const inst = buildInstantStats(actorIdx, t);
      const dmg =
        calcTransformativeDmgTop(
          inst.finalAtk,
          1.6 * m.mLvArts,
          incomingEl,
          inst.artsIntensity,
          m.kit.talents.reactionMultBonus ?? 0,
          1.0,
          scratchExtra,
          inst.isStaggered ? 1.3 : 1.0,
          defFactor,
          enemyRes,
          m.op.element,
          inst.resIgnoreSelf
        ) * aoeReactMult;
      m.dpsAcc.reactions += dmg;
      m.dpsAcc.total += dmg;
      const newStacks = Math.min(4, enemy.infliction.stacks + 1);
      enemy.infliction.stacks = newStacks;
      enemy.infliction.expiresAt = t + INFLICTION_DURATION_SEC;
      reactionCounts['arts_burst'] = (reactionCounts['arts_burst'] ?? 0) + 1;
      logEvent(t, actorIdx, 'reaction', `Arts Burst (${incomingEl})`, dmg, 0, inst.activeBuffTags, `${newStacks}/4 stacks`, undefined, 0.2);

      // Deep Rampart, Detonation Unit, Solemn Phalanx (WIL > INT), Suffering's End on Arts Burst
      if (m.cfg.suitId === 'suit_spellburst' && m.cfg.suitBb && (m.op.element === 'Nature' || m.op.element === 'Cryo')) {
        addIndependentStack(`suit_rampart_${actorIdx}`, 'Deep Rampart (+AI)', actorIdx, 'self', 'artsIntensity', m.cfg.suitBb.phy_spell_up ?? 16, m.cfg.suitBb.max_stack ?? 3, t, m.cfg.suitBb.duration ?? 20, 0, 'nature');
      }
      if (m.cfg.s3Id === 'sk_wpn_funnel_0008' && m.cfg.s3Bb?.spell_damage_taken_up) {
        addTimedBuff(`wpn_detonation_${actorIdx}`, 'Detonation Unit (+Arts Taken)', actorIdx, 'enemy', 'suscArts', m.cfg.s3Bb.spell_damage_taken_up, t, m.cfg.s3Bb.duration ?? 15, 'cyan', 'wpn_detonation');
      }
      if (m.cfg.s3Id === 'sk_wpn_funnel_0016' && m.cfg.s3Bb && m.staticInt < m.staticWil && m.cfg.s3Bb.spell_dmg_taken_up) {
        addTimedBuff(`wpn_solemn_burst_${actorIdx}`, 'Solemn Phalanx (+Arts Taken)', actorIdx, 'enemy', 'suscArts', m.cfg.s3Bb.spell_dmg_taken_up, t, m.cfg.s3Bb.duration3 ?? 25, 'electric', 'wpn_solemn_burst');
      }
      if (m.cfg.s3Id === 'sk_wpn_funnel_0020' && m.cfg.s3Bb?.nature_dmg_up) {
        addIndependentStack(`wpn_suffering_${actorIdx}`, "Suffering's End (+Nature)", actorIdx, 'self', 'natureDmgPct', m.cfg.s3Bb.nature_dmg_up, m.cfg.s3Bb.max_stack ?? 4, t, m.cfg.s3Bb.duration ?? 25, 0.1, 'nature', undefined, 'natureDmgPct', m.cfg.s3Bb.nature_dmg_up2 ?? 0);
      }
      // Typhoeus Signs +1 on Nature Burst
      if (incomingEl === 'Nature') {
        for (let j = 0; j < members.length; j++) {
          if (members[j].op.id === 'chr_0034_typhoea') {
            members[j].typhoeusSigns = Math.min(8, members[j].typhoeusSigns + 1);
          }
        }
      }
      dispatchCombosForEvent('ARTS_BURST', t, actorIdx, { el: incomingEl, stacks: newStacks });
      if (enemy.infliction) {
        dispatchCombosForEvent('ARTS_INFLICT_APPLIED', t, actorIdx, { el: incomingEl, stacks: enemy.infliction.stacks });
      }
      return;
    }

    // Cross-element Arts Reaction! Consumes all L stacks & triggers initial burst hit (0.8 + 0.8*L)
    const prevEl = enemy.infliction.el;
    const level = enemy.infliction.stacks;
    enemy.infliction = null;
    dispatchCombosForEvent('ARTS_INFLICT_CONSUMED', t, actorIdx, { el: prevEl, stacks: level });

    const inst = buildInstantStats(actorIdx, t);
    const ee = calcEE(inst.artsIntensity);
    const reactDmg =
      calcTransformativeDmgTop(
        inst.finalAtk,
        (0.8 + 0.8 * level) * m.mLvArts,
        incomingEl,
        inst.artsIntensity,
        m.kit.talents.reactionMultBonus ?? 0,
        1.0,
        scratchExtra,
        inst.isStaggered ? 1.3 : 1.0,
        defFactor,
        enemyRes,
        m.op.element,
        inst.resIgnoreSelf
      ) * aoeReactMult;
    m.dpsAcc.reactions += reactDmg;
    m.dpsAcc.total += reactDmg;

    let reactionType: 'electrification' | 'combustion' | 'solidification' | 'corrosion';
    if (incomingEl === 'Electric') {
      reactionType = 'electrification';
      const dur = 6 + 6 * level;
      enemy.electrification = {
        level,
        suscArts: (0.08 + 0.04 * level) * ee * m.potAdj.electrificationDebuffScale,
        expiresAt: t + dur,
        sourceIdx: actorIdx,
        isForced: false,
      };
      recordBuffWindow('enemy_electrification', `Electrification L${level}`, m.op.id, 'enemy', t, t + dur, 'electric');
    } else if (incomingEl === 'Heat') {
      reactionType = 'combustion';
      const dur = 10.0;
      enemy.combustion = {
        level,
        tickMultPerSec: (0.12 + 0.12 * level) * m.potAdj.combustionDotScale,
        nextTickAt: t + 1.0,
        expiresAt: t + dur,
        sourceIdx: actorIdx,
        isForced: false,
      };
      recordBuffWindow('enemy_combustion', `Combustion L${level}`, m.op.id, 'enemy', t, t + dur, 'heat');
    } else if (incomingEl === 'Cryo') {
      reactionType = 'solidification';
      const dur = 5 + level;
      enemy.solidification = {
        level,
        expiresAt: t + dur,
        sourceIdx: actorIdx,
        isForced: false,
      };
      recordBuffWindow('enemy_solidification', `Solidification L${level}`, m.op.id, 'enemy', t, t + dur, 'cryo');
    } else {
      reactionType = 'corrosion';
      const dur = 15.0 + m.potAdj.corrosionExtraDurSec;
      const capShred = (8 + 4 * level) * ee * m.potAdj.corrosionCapMult;
      const keepRamp = enemy.corrosion && t < enemy.corrosion.expiresAt ? enemy.corrosion.rampStartAt : t;
      const keepCap = enemy.corrosion && t < enemy.corrosion.expiresAt ? Math.max(enemy.corrosion.capShred, capShred) : capShred;
      enemy.corrosion = {
        level: enemy.corrosion ? Math.max(enemy.corrosion.level, level) : level,
        capShred: keepCap,
        rampStartAt: keepRamp,
        expiresAt: t + dur,
        sourceIdx: actorIdx,
        isForced: false,
      };
      recordBuffWindow('enemy_corrosion', `Corrosion L${enemy.corrosion.level}`, m.op.id, 'enemy', t, enemy.corrosion.expiresAt, 'nature');
    }

    logEvent(
      t,
      actorIdx,
      'reaction',
      `${reactionType[0].toUpperCase()}${reactionType.slice(1)} L${level}`,
      reactDmg,
      0,
      inst.activeBuffTags,
      `${prevEl} ×${level} + ${incomingEl}`,
      undefined,
      0.25
    );
    onReactionAppliedHooks(actorIdx, reactionType, level, t);
  }

  function tryTriggerShatter(actorIdx: number, t: number): void {
    if (!enemy.solidification || t >= enemy.solidification.expiresAt - 1e-9) return;
    const solidLv = enemy.solidification.level;
    enemy.solidification = null;
    const m = members[actorIdx];
    const inst = buildInstantStats(actorIdx, t);
    const shatterDmg =
      calcTransformativeDmgTop(
        inst.finalAtk,
        (1.2 + 1.2 * solidLv) * m.mLvArts,
        'Physical',
        inst.artsIntensity,
        m.kit.talents.reactionMultBonus ?? 0,
        1.0,
        scratchExtra,
        inst.isStaggered ? 1.3 : 1.0,
        defFactor,
        enemyRes,
        m.op.element,
        inst.resIgnoreSelf
      ) * aoeReactMult;
    m.dpsAcc.reactions += shatterDmg;
    m.dpsAcc.total += shatterDmg;
    reactionCounts['shatter'] = (reactionCounts['shatter'] ?? 0) + 1;
    logEvent(t, actorIdx, 'reaction', `Shatter L${solidLv}`, shatterDmg, 0, inst.activeBuffTags, 'Solidification consumed', undefined, 0.2);
    onReactionConsumedHooks(actorIdx, 'solidification', solidLv, t);
  }

  function onPhysStatusProcs(actorIdx: number, t: number): void {
    const m = members[actorIdx];
    // 3pc Swordmancer (suit_phy01): 15s ICD, 2.5x Physical + 10 Poise
    if (m.cfg.suitId === 'suit_phy01' && m.cfg.suitBb && t >= m.swordmancerIcdUntil) {
      m.swordmancerIcdUntil = t + (m.cfg.suitBb.duration ?? 15);
      const inst = buildInstantStats(actorIdx, t);
      const dmg =
        calcDirectDmgTop(
          inst.finalAtk,
          m.cfg.suitBb.atk_scale ?? 2.5,
          'Physical',
          0,
          inst.critMult,
          scratchBag,
          scratchExtra,
          inst.isStaggered ? 1 : 0,
          inst.isStaggered ? 1.3 : 1.0,
          defFactor,
          enemyRes,
          m.op.element,
          inst.resIgnoreSelf
        ) * aoeReactMult;
      m.dpsAcc.reactions += dmg;
      m.dpsAcc.total += dmg;
      addPoise(m.cfg.suitBb.poise ?? 10, actorIdx, t);
      logEvent(t, actorIdx, 'proc', 'Swordmancer Proc', dmg, 0, inst.activeBuffTags, undefined, undefined, 0.15);
    }

    // Valiant (sk_wpn_lance_0010): direct Physical proc on Physical Status
    if (m.cfg.s3Id === 'sk_wpn_lance_0010' && m.cfg.s3Bb?.atk_scale) {
      const inst = buildInstantStats(actorIdx, t);
      const dmg =
        calcDirectDmgTop(
          inst.finalAtk,
          m.cfg.s3Bb.atk_scale,
          'Physical',
          0,
          inst.critMult,
          scratchBag,
          scratchExtra,
          inst.isStaggered ? 1 : 0,
          inst.isStaggered ? 1.3 : 1.0,
          defFactor,
          enemyRes,
          m.op.element,
          inst.resIgnoreSelf
        ) * aoeReactMult;
      m.dpsAcc.reactions += dmg;
      m.dpsAcc.total += dmg;
      logEvent(t, actorIdx, 'proc', 'Valiant Proc', dmg, 0, inst.activeBuffTags, undefined, undefined, 0.15);
    }

    // Pogranichnik Steel Oath banner follow-up (1.0x + 10 SP per Phys Status; 5th triggers 4.5x + 40 SP!)
    for (let j = 0; j < members.length; j++) {
      const pog = members[j];
      if (pog.op.id === 'chr_0029_pograni' && pog.pogSteelOath > 0) {
        pog.pogSteelOath--;
        const isFinal = pog.pogSteelOath === 0;
        const mult = (isFinal ? 4.5 : 1.0) * pog.skUlt;
        const spGain = isFinal ? 40 : 10;
        const inst = buildInstantStats(j, t);
        const dmg =
          calcDirectDmgTop(
            inst.finalAtk,
            mult,
            'Physical',
            scratchBag.ultDmgPct,
            inst.critMult,
            scratchBag,
            scratchExtra,
            inst.isStaggered ? 1 : 0,
            inst.isStaggered ? 1.3 : 1.0,
            defFactor,
            enemyRes,
            pog.op.element,
            inst.resIgnoreSelf
          ) * aoeUltMult;
        pog.dpsAcc.ultimate += dmg;
        pog.dpsAcc.total += dmg;
        addSp(spGain, true, j, t);
        logEvent(
          t,
          j,
          'proc',
          isFinal ? 'Decisive Assault (5/5 Oath)' : `Steel Oath Strike (${5 - pog.pogSteelOath}/5)`,
          dmg,
          spGain,
          inst.activeBuffTags,
          undefined,
          undefined,
          0.2
        );
      }
    }
  }

  function applyPhysicalStatus(
    actorIdx: number,
    tag: 'vulnerability' | 'lift' | 'knockdown' | 'crush' | 'breach',
    t: number,
    isForcibleCc = false
  ): number {
    const m = members[actorIdx];
    tryTriggerShatter(actorIdx, t);

    // Æthertech (suit_poise01) & Glorious Memory / Aspirant charges
    const onVulnAddHooks = () => {
      if (m.cfg.suitId === 'suit_poise01' && m.cfg.suitBb) {
        addIndependentStack(`suit_aether_${actorIdx}`, 'Æthertech (+Phys)', actorIdx, 'self', 'physDmgPct', m.cfg.suitBb.phy_dmg_up ?? 0.08, m.cfg.suitBb.max_stack ?? 4, t, m.cfg.suitBb.duration ?? 15, 0, 'phys');
        if (enemy.vulnStacks >= 4 && m.cfg.suitBb.phy_dmg_up2) {
          addTimedBuff(`suit_aether4_${actorIdx}`, 'Æthertech 4-Vuln (+16%)', actorIdx, 'self', 'physDmgPct', m.cfg.suitBb.phy_dmg_up2, t, 10, 'phys');
        }
      }
      if (m.cfg.s3Id === 'sk_wpn_sword_0017' && m.cfg.s3Bb?.dmg_up) {
        addChargeBuff(m, 'wpn_glorious', 'Glorious Memory (+Ult)', 'ultDmgPct', m.cfg.s3Bb.dmg_up, m.cfg.s3Bb.max_stack ?? 3, t, m.cfg.s3Bb.duration ?? 30, ['ultimate']);
      }
    };

    if (tag === 'vulnerability') {
      enemy.vulnStacks = Math.min(4, enemy.vulnStacks + 1);
      enemy.vulnExpiresAt = t + VULN_DURATION_SEC;
      onVulnAddHooks();
      dispatchCombosForEvent('VULNERABILITY_APPLIED', t, actorIdx, { vulnStacks: enemy.vulnStacks });
      return 0;
    }

    if (tag === 'lift' || tag === 'knockdown') {
      // 0-Stack Initialization Rule (unless forcible Lift/KD!)
      if (enemy.vulnStacks === 0 && !isForcibleCc) {
        enemy.vulnStacks = 1;
        enemy.vulnExpiresAt = t + VULN_DURATION_SEC;
        onVulnAddHooks();
        if (tag === 'lift' && m.cfg.s3Id === 'sk_wpn_sword_0015' && m.cfg.s3Bb?.phy_dmg_up) {
          addChargeBuff(m, 'wpn_aspirant', 'Aspirant (+Phys Ult)', 'ultDmgPct', m.cfg.s3Bb.phy_dmg_up, m.cfg.s3Bb.max_stack ?? 3, t, m.cfg.s3Bb.duration ?? 30, ['ultimate'], 'Physical');
        }
        dispatchCombosForEvent('VULNERABILITY_APPLIED', t, actorIdx, { vulnStacks: enemy.vulnStacks });
        dispatchCombosForEvent('CC_APPLIED', t, actorIdx, { tag });
        return 0;
      }

      const inst = buildInstantStats(actorIdx, t);
      const bonusDmg =
        calcTransformativeDmgTop(
          inst.finalAtk,
          1.2 * m.mLvPhys,
          'Physical',
          inst.artsIntensity,
          m.kit.talents.reactionMultBonus ?? 0,
          1.0,
          scratchExtra,
          inst.isStaggered ? 1.3 : 1.0,
          defFactor,
          enemyRes,
          m.op.element,
          inst.resIgnoreSelf
        ) * aoeReactMult;
      m.dpsAcc.reactions += bonusDmg;
      m.dpsAcc.total += bonusDmg;
      enemy.vulnStacks = Math.min(4, enemy.vulnStacks + 1);
      enemy.vulnExpiresAt = t + VULN_DURATION_SEC;
      addPoise(10, actorIdx, t);
      reactionCounts[tag] = (reactionCounts[tag] ?? 0) + 1;
      onVulnAddHooks();
      if (tag === 'lift' && m.cfg.s3Id === 'sk_wpn_sword_0015' && m.cfg.s3Bb?.phy_dmg_up) {
        addChargeBuff(m, 'wpn_aspirant', 'Aspirant (+Phys Ult)', 'ultDmgPct', m.cfg.s3Bb.phy_dmg_up, m.cfg.s3Bb.max_stack ?? 3, t, m.cfg.s3Bb.duration ?? 30, ['ultimate'], 'Physical');
      }
      logEvent(t, actorIdx, 'reaction', `${tag === 'lift' ? 'Lift' : 'Knock Down'} (Vuln ${enemy.vulnStacks})`, bonusDmg, 0, inst.activeBuffTags, undefined, undefined, 0.2);
      onPhysStatusProcs(actorIdx, t);
      dispatchCombosForEvent('VULNERABILITY_APPLIED', t, actorIdx, { vulnStacks: enemy.vulnStacks });
      dispatchCombosForEvent('CC_APPLIED', t, actorIdx, { tag });
      return 0;
    }

    // Crush or Breach
    if (enemy.vulnStacks === 0) {
      enemy.vulnStacks = 1;
      enemy.vulnExpiresAt = t + VULN_DURATION_SEC;
      onVulnAddHooks();
      dispatchCombosForEvent('VULNERABILITY_APPLIED', t, actorIdx, { vulnStacks: 1 });
      return 0;
    }

    const s = enemy.vulnStacks;
    enemy.vulnStacks = 0;
    const inst = buildInstantStats(actorIdx, t);
    const ee = calcEE(inst.artsIntensity);

    // Grizzled Edge (suit_crush_fracture) & Eminent Repute (sk_wpn_sword_0013) on Vuln Consume
    if (m.cfg.suitId === 'suit_crush_fracture' && m.cfg.suitBb) {
      const hasSpecial =
        enemy.originiumCrystal != null ||
        enemy.breach != null ||
        inst.isStaggered ||
        scratchExtra.suscPhysical > 0.05;
      const mult = hasSpecial ? (m.cfg.suitBb.special_multi ?? 1.5) : 1.0;
      const val = (m.cfg.suitBb.phy_dmg_up_perstack ?? 0.06) * s * mult;
      addTimedBuff(`suit_grizzled_${actorIdx}`, `Grizzled Edge (${s}×)`, actorIdx, 'self', 'physDmgPct', val, t, m.cfg.suitBb.duration ?? 20, 'phys');
    }
    if (m.cfg.s3Id === 'sk_wpn_sword_0013' && m.cfg.s3Bb) {
      const selfVal = (m.cfg.s3Bb.phy_dmg_up ?? 0.08) + (m.cfg.s3Bb.phy_dmg_up2 ?? 0.04) * s;
      addTimedBuff(`wpn_eminent_s_${actorIdx}`, `Eminent Repute (${s}×)`, actorIdx, 'self', 'physDmgPct', selfVal, t, m.cfg.s3Bb.duration ?? 20, 'phys');
      addTimedBuff(`wpn_eminent_t_${actorIdx}`, `Eminent Repute Allies`, actorIdx, 'other_teammates', 'physDmgPct', selfVal * 0.5, t, m.cfg.s3Bb.duration ?? 20, 'phys', 'wpn_eminent');
    }

    if (tag === 'crush') {
      const crushExtra = m.op.id === 'chr_0018_dapan' ? 1.2 : 1.0;
      const dmg =
        calcTransformativeDmgTop(
          inst.finalAtk,
          (1.5 + 1.5 * s) * m.mLvPhys,
          'Physical',
          inst.artsIntensity,
          m.kit.talents.reactionMultBonus ?? 0,
          crushExtra,
          scratchExtra,
          inst.isStaggered ? 1.3 : 1.0,
          defFactor,
          enemyRes,
          m.op.element,
          inst.resIgnoreSelf
        ) * aoeReactMult;
      m.dpsAcc.reactions += dmg;
      m.dpsAcc.total += dmg;
      reactionCounts['crush'] = (reactionCounts['crush'] ?? 0) + 1;
      logEvent(t, actorIdx, 'reaction', `Crush (${s} Vuln)`, dmg, 0, inst.activeBuffTags, undefined, undefined, 0.25);
      onPhysStatusProcs(actorIdx, t);
      dispatchCombosForEvent('CRUSH_OR_BREACH', t, actorIdx, { consumedStacks: s });
      return 0;
    }

    // Breach
    const breachDur = 6 + 6 * s;
    const breachSusc = (0.08 + 0.04 * s) * ee;
    enemy.breach = {
      level: s,
      suscPhys: breachSusc,
      expiresAt: t + breachDur,
    };
    recordBuffWindow('enemy_breach', `Breach L${s} (+${Math.round(breachSusc * 100)}% Phys)`, m.op.id, 'enemy', t, t + breachDur, 'phys');
    const breachDmg =
      calcTransformativeDmgTop(
        inst.finalAtk,
        (0.5 + 0.5 * s) * m.mLvPhys,
        'Physical',
        inst.artsIntensity,
        m.kit.talents.reactionMultBonus ?? 0,
        1.0,
        scratchExtra,
        inst.isStaggered ? 1.3 : 1.0,
        defFactor,
        enemyRes,
        m.op.element,
        inst.resIgnoreSelf
      ) * aoeReactMult;
    m.dpsAcc.reactions += breachDmg;
    m.dpsAcc.total += breachDmg;
    const spRec = [0, 5, 15, 25, 35][s] + (m.op.id === 'chr_0029_pograni' && m.pot >= 1 && isAoe ? 15 : 0);
    if (spRec > 0) addSp(spRec, true, actorIdx, t);
    reactionCounts['breach'] = (reactionCounts['breach'] ?? 0) + 1;
    logEvent(t, actorIdx, 'reaction', `Breach L${s} (${s} Vuln)`, breachDmg, spRec, inst.activeBuffTags, `+${Math.round(breachSusc * 100)}% Phys ${breachDur}s`, undefined, 0.25);
    onPhysStatusProcs(actorIdx, t);
    dispatchCombosForEvent('CRUSH_OR_BREACH', t, actorIdx, { consumedStacks: s });
    return spRec;
  }

  // ==================== COMBO QTE DISPATCHER (ALL 28 TRIGGERS) ====================

  type CombatEventName =
    | 'PILOT_FINAL_STRIKE'
    | 'ARTS_INFLICT_APPLIED'
    | 'ARTS_INFLICT_CONSUMED'
    | 'ARTS_BURST'
    | 'REACTION_APPLIED'
    | 'REACTION_CONSUMED'
    | 'VULNERABILITY_APPLIED'
    | 'CRUSH_OR_BREACH'
    | 'CC_APPLIED'
    | 'COMBO_CAST'
    | 'STAGGER_NODE'
    | 'STAGGER_BREAK'
    | 'ENEMY_ATTACK'
    | 'XAIHI_CRYSTAL_DEPLETED';

  let comboDispatchDepth = 0;

  function checkMemberComboReady(
    m: SimMember,
    evName: CombatEventName,
    t: number,
    srcIdx: number,
    payload?: {
      el?: Element;
      stacks?: number;
      reactionType?: 'electrification' | 'combustion' | 'solidification' | 'corrosion';
      level?: number;
      vulnStacks?: number;
      consumedStacks?: number;
      tag?: string;
      isHeavyCharge?: boolean;
      hadDamage?: boolean;
    }
  ): boolean {
    if (t < m.comboReadyAt - 1e-9) return false;
    const trig = m.kit.combo.trigger;
    switch (trig) {
      case 'controlled_final_strike':
        return evName === 'PILOT_FINAL_STRIKE';
      case 'controlled_final_strike_on_electric':
        if (evName !== 'PILOT_FINAL_STRIKE') return false;
        if (m.op.id === 'chr_0030_zhuangfy') {
          return enemy.infliction?.el === 'Electric' && enemy.infliction.stacks >= 1;
        }
        return (
          enemy.infliction?.el === 'Electric' ||
          (enemy.electrification != null && t < enemy.electrification.expiresAt - 1e-9)
        );
      case 'controlled_final_strike_on_phys_debuff': {
        if (evName !== 'PILOT_FINAL_STRIKE') return false;
        if (enemy.breach && t < enemy.breach.expiresAt - 1e-9) return true;
        if (enemy.originiumCrystal && t < enemy.originiumCrystal.expiresAt - 1e-9) return true;
        return timedBuffs.some(
          (b) => t < b.expiresAt && (b.stat === 'suscPhysical' || b.stat === 'suscAll')
        );
      }
      case 'controlled_final_strike_on_solidification':
        return (
          evName === 'PILOT_FINAL_STRIKE' &&
          enemy.solidification != null &&
          t < enemy.solidification.expiresAt - 1e-9
        );
      case 'controlled_final_strike_on_clean':
        return (
          evName === 'PILOT_FINAL_STRIKE' &&
          enemy.vulnStacks === 0 &&
          enemy.infliction === null
        );
      case 'on_electrification_or_consume':
        return (
          (evName === 'REACTION_APPLIED' || evName === 'REACTION_CONSUMED') &&
          payload?.reactionType === 'electrification'
        );
      case 'on_arts_reaction':
        if (m.op.id === 'chr_0035_liino') {
          return (
            (t < m.liinoStanceUntil || t < m.ultModeUntil) &&
            (evName === 'REACTION_APPLIED' || evName === 'REACTION_CONSUMED')
          );
        }
        return evName === 'REACTION_APPLIED';
      case 'on_arts_infliction':
        if (m.op.id === 'chr_0023_antal') {
          return (
            t < enemy.antalFocusUntil &&
            (evName === 'ARTS_INFLICT_APPLIED' || evName === 'VULNERABILITY_APPLIED')
          );
        }
        return evName === 'ARTS_INFLICT_APPLIED';
      case 'on_reaction_consume':
        return evName === 'REACTION_CONSUMED';
      case 'on_heat_consume':
        return evName === 'ARTS_INFLICT_CONSUMED' && payload?.el === 'Heat';
      case 'on_cryo_or_heat_consume':
        return (
          evName === 'ARTS_INFLICT_CONSUMED' &&
          (payload?.el === 'Cryo' || payload?.el === 'Heat')
        );
      case 'on_combustion_or_corrosion':
        return (
          evName === 'REACTION_APPLIED' &&
          (payload?.reactionType === 'combustion' || payload?.reactionType === 'corrosion')
        );
      case 'on_solidification':
        return evName === 'REACTION_APPLIED' && payload?.reactionType === 'solidification';
      case 'on_cryo_stacks_3':
        return (
          evName === 'ARTS_INFLICT_APPLIED' &&
          enemy.infliction?.el === 'Cryo' &&
          enemy.infliction.stacks >= 3
        );
      case 'on_cryo_or_nature_stacks_2':
        return (
          evName === 'ARTS_INFLICT_APPLIED' &&
          enemy.infliction != null &&
          (enemy.infliction.el === 'Cryo' || enemy.infliction.el === 'Nature') &&
          enemy.infliction.stacks >= 2
        );
      case 'on_cryo_or_burst':
        return (
          (evName === 'ARTS_INFLICT_APPLIED' && payload?.el === 'Cryo') ||
          evName === 'ARTS_BURST'
        );
      case 'on_nature_or_burst':
        return (
          m.kayWeaponsOnHand >= 1 &&
          ((evName === 'ARTS_INFLICT_APPLIED' && payload?.el === 'Nature') ||
            evName === 'ARTS_BURST')
        );
      case 'on_nature_burst_signs':
        return (evName === 'ARTS_BURST' || evName === 'PILOT_FINAL_STRIKE') && m.typhoeusSigns >= 8;
      case 'on_vulnerability':
        return evName === 'VULNERABILITY_APPLIED';
      case 'on_vulnerability_and_arts':
        return (
          (evName === 'VULNERABILITY_APPLIED' || evName === 'ARTS_INFLICT_APPLIED') &&
          enemy.vulnStacks >= 1 &&
          enemy.infliction != null &&
          enemy.infliction.stacks >= 1
        );
      case 'on_vulnerability_3plus':
        return evName === 'VULNERABILITY_APPLIED' && enemy.vulnStacks >= 3;
      case 'on_vulnerability_4':
        return evName === 'VULNERABILITY_APPLIED' && enemy.vulnStacks >= 4;
      case 'on_crush_or_breach':
        return evName === 'CRUSH_OR_BREACH' && (payload?.consumedStacks ?? 0) >= 1;
      case 'on_teammate_combo':
        return evName === 'COMBO_CAST' && srcIdx !== m.canonIdx && Boolean(payload?.hadDamage);
      case 'on_stagger':
        return evName === 'STAGGER_NODE' || evName === 'STAGGER_BREAK';
      case 'on_controlled_hit':
        if (evName !== 'ENEMY_ATTACK') return false;
        if (m.op.id === 'chr_0014_aurora' || m.op.id === 'chr_0020_meurs') {
          return Boolean(payload?.isHeavyCharge);
        }
        return true;
      case 'on_own_battle_setup':
        return evName === 'XAIHI_CRYSTAL_DEPLETED';
      case 'on_cc_on_marked':
        return (
          t < m.miminoMarkedUntil &&
          (evName === 'CC_APPLIED' ||
            (evName === 'REACTION_APPLIED' && payload?.reactionType === 'solidification'))
        );
    }
  }

  function dispatchCombosForEvent(
    evName: CombatEventName,
    t: number,
    srcIdx: number,
    payload?: {
      el?: Element;
      stacks?: number;
      reactionType?: 'electrification' | 'combustion' | 'solidification' | 'corrosion';
      level?: number;
      vulnStacks?: number;
      consumedStacks?: number;
      tag?: string;
      isHeavyCharge?: boolean;
      hadDamage?: boolean;
    }
  ): void {
    if (comboDispatchDepth >= 6) return;
    const ready: SimMember[] = [];
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (checkMemberComboReady(m, evName, t, srcIdx, payload)) {
        ready.push(m);
      }
    }
    if (ready.length === 0) return;

    // Canonical Enabler-First ordering (slot-order invariant across all 24 permutations!)
    const enablerMask =
      ARTS_REACTION_MASK |
      STATUS_BIT.sp_recover |
      STATUS_BIT.susceptibility |
      STATUS_BIT.link |
      VULN_APPLY_MASK;
    ready.sort((a, b) => {
      const ra = (a.cbInflictMask & enablerMask) !== 0 ? 0 : 1;
      const rb = (b.cbInflictMask & enablerMask) !== 0 ? 0 : 1;
      if (ra !== rb) return ra - rb;
      if (a.isControlled !== b.isControlled) return a.isControlled ? -1 : 1;
      return a.op.id < b.op.id ? -1 : 1;
    });

    comboDispatchDepth++;
    for (let k = 0; k < ready.length; k++) {
      const m = ready[k];
      const castT = Math.min(durationSec, t + k * 0.02);
      // Re-check CD & condition in case earlier QTE consumed status (e.g., Zhuang consuming Electric Infliction)
      if (castT < m.comboReadyAt - 1e-9) continue;
      if (!checkMemberComboReady(m, evName, castT, srcIdx, payload)) continue;
      executeComboSkill(m.canonIdx, castT, payload);
    }
    comboDispatchDepth--;
  }

  function executeComboSkill(
    actorIdx: number,
    t: number,
    payload?: {
      el?: Element;
      stacks?: number;
      consumedStacks?: number;
    }
  ): void {
    const m = members[actorIdx];
    const cb = m.kit.combo;
    let effCd = getEffectiveComboCd(m);
    if (m.op.id === 'chr_0030_zhuangfy' && t < m.ultModeUntil) {
      effCd = Math.max(2.5, effCd / 4);
    }
    if (m.op.id === 'chr_0018_dapan' && m.dapanPrepStacks > 0) {
      m.dapanPrepStacks--;
      effCd *= 0.6;
    }
    m.comboReadyAt = t + effCd;
    m.casts.combo++;

    // Pre-hit state/buff effects (Perlica forced Electrification + P3 + Pulser Labs + Oblivion land BEFORE her Combo hit per live ground-truth!)
    let mult = cb.mult * m.skCombo;
    let spRec = cb.spReturn;
    let uspGain = cb.uspGain;
    let poiseGain = cb.poise;
    let detail = cb.triggerLabel;

    onSkillCastGearWeaponHooks(actorIdx, 'combo', m.cbInflictMask, t);

    // Operator-specific pre-hit & scaling logic (defer downstream reaction QTEs until AFTER this Combo logs so causal log order is crystal-clear!)
    let deferredReaction: { type: 'electrification' | 'combustion' | 'solidification' | 'corrosion'; level: number } | null = null;
    if (m.op.id === 'chr_0004_pelica') {
      const dur = m.pot >= 1 ? 8.75 : 5.0;
      applyForcedReaction(actorIdx, 'electrification', 1, dur, t, true);
      deferredReaction = { type: 'electrification', level: 1 };
      detail = `Forced Electrification (${dur}s)`;
    } else if (m.op.id === 'chr_0012_avywen') {
      const lanceDur = m.pot >= 2 ? 50 : 30;
      m.thunderlances.push(t + lanceDur, t + lanceDur, t + lanceDur);
      uspGain = 10 + 3 * (m.pot >= 1 ? 6 : 4);
      detail = `Planted 3 Thunderlances (${m.thunderlances.length} active)`;
    } else if (m.op.id === 'chr_0030_zhuangfy') {
      const consumed = enemy.infliction?.el === 'Electric' ? enemy.infliction.stacks : 1;
      if (enemy.infliction?.el === 'Electric') {
        enemy.infliction = null;
        dispatchCombosForEvent('ARTS_INFLICT_CONSUMED', t, actorIdx, { el: 'Electric', stacks: consumed });
      }
      const nextLv = enemy.electrification ? Math.min(4, enemy.electrification.level + 1) : consumed;
      applyForcedReaction(actorIdx, 'electrification', nextLv, 6 + 6 * nextLv, t, true);
      deferredReaction = { type: 'electrification', level: nextLv };
      uspGain = 10 + 10 * consumed;
      detail = `Consumed ${consumed} ElecInf → Electrification L${nextLv}`;
    } else if (m.op.id === 'chr_0025_ardelia') {
      const dur = m.pot >= 5 ? 11.0 : 7.0;
      applyForcedReaction(actorIdx, 'corrosion', 1, dur, t, true);
      deferredReaction = { type: 'corrosion', level: 1 };
      detail = `Clean opener → Forced Corrosion (${dur}s)`;
    } else if (m.op.id === 'chr_0029_pograni') {
      const s = Math.max(1, Math.min(4, payload?.consumedStacks ?? 1));
      mult = [0, 0.95, 2.17, 3.66, 5.14][s] * m.skCombo;
      spRec = [0, 5, 7, 13, 23][s] * (m.pot >= 5 ? 1.2 : 1);
      poiseGain = [0, 3, 6, 7, 12][s];
      detail = `Full Moon Slash (${s} Vuln consumed, +${Math.round(spRec)} SP)`;
      if (m.pogSteelOath > 0) {
        onPhysStatusProcs(actorIdx, t); // Pog QTE also procs Steel Oath!
      }
    } else if (m.op.id === 'chr_0024_deepfin') {
      const intVal = getInstantAttr(actorIdx, 'int', t);
      const rareProb = Math.min(0.4, 0.1 + Math.floor(intVal / 10) * 0.005);
      mult = (3.0 * (1 - rareProb) + 4.8 * rareProb) * m.skCombo;
      spRec = 15 + 10 * rareProb;
      if (m.pot >= 3) {
        addTimedBuff(`alesh_p3_${actorIdx}`, 'Alesh P3 (+Team ATK)', actorIdx, 'team', 'atkPct', 0.15 * rareProb, t, 10, 'cryo');
      }
    } else if (m.op.id === 'chr_0019_karin') {
      const intVal = getInstantAttr(actorIdx, 'int', t);
      spRec = 15 * (1 + Math.min(0.75, Math.floor(intVal / 10) * 0.015));
    } else if (m.op.id === 'chr_0036_jsspsi') {
      const k = Math.min(4, (payload?.stacks ?? 1) + (m.pot >= 5 ? 1 : 0));
      mult = (3.5 + 1.0 * k) * (m.pot >= 5 ? 1.15 : 1) * m.skCombo;
      if (m.pot >= 2) {
        addTimedBuff(`si_p2_${actorIdx}`, 'Si P2 (+ATK)', actorIdx, 'self', 'atkPct', 0.08 + 0.03 * k, t, 10, 'cryo');
      }
    } else if (m.op.id === 'chr_0026_lastrite') {
      const k = enemy.infliction?.el === 'Cryo' ? enemy.infliction.stacks : 3;
      if (enemy.infliction?.el === 'Cryo') {
        enemy.infliction = null;
        dispatchCombosForEvent('ARTS_INFLICT_CONSUMED', t, actorIdx, { el: 'Cryo', stacks: k });
      }
      mult = 2.4 * k * (m.pot >= 3 ? 1.15 : 1) * m.skCombo;
      uspGain = 40 + 15 * k;
      addTimedBuff(`lastrite_hypo_${actorIdx}`, `Hypothermia (+${4 * k}% Cryo Susc)`, actorIdx, 'enemy', 'suscCryo', 0.04 * k, t, 15, 'cryo');
    } else if (m.op.id === 'chr_0028_wulfa') {
      const k = enemy.infliction ? enemy.infliction.stacks : 1;
      const elConsumed = enemy.infliction?.el;
      enemy.infliction = null;
      if (elConsumed) {
        dispatchCombosForEvent('ARTS_INFLICT_CONSUMED', t, actorIdx, { el: elConsumed, stacks: k });
      }
      mult = (4.5 + 1.8 * k) * (m.pot >= 1 ? 1.15 : 1) * m.skCombo;
      addTimedBuff(`rossi_cb_cr_${actorIdx}`, 'Rossi QTE (+25% CR)', actorIdx, 'self', 'critRate', 0.25, t, 15, 'phys');
      addTimedBuff(`rossi_cb_cd_${actorIdx}`, 'Rossi QTE (+50% CD)', actorIdx, 'self', 'critDmg', 0.5, t, 15, 'phys');
    } else if (m.op.id === 'chr_0039_mimino') {
      m.miminoMarkedUntil = 0;
      m.miminoBsMove2Ready = false;
      addTimedBuff(`mimino_armed_${actorIdx}`, 'Armed DEF-Zone (+10% Phys Amp)', actorIdx, 'team', 'ampPhysical', 0.1, t, 15, 'phys');
      detail = 'Mark detonated → Armed DEF-Zone (+10% Phys Amp)';
    } else if (m.op.id === 'chr_0031_mifu') {
      m.mifuBsStage2Ready = true;
    } else if (m.op.id === 'chr_0037_minghe') {
      m.argentBoltRushReady = true;
    } else if (m.op.id === 'chr_0035_liino') {
      m.liinoRefundArmedUntil = t + 30;
    } else if (m.op.id === 'chr_0027_tangtang') {
      if (m.tangtangWhirlpools.length < 2) m.tangtangWhirlpools.push(t + 30);
    } else if (m.op.id === 'chr_0040_sweetpie') {
      m.kayWeaponsOnHand = Math.max(0, m.kayWeaponsOnHand - 1);
      m.kayReturnTimes.push(t + 1.5);
    } else if (m.op.id === 'chr_0034_typhoea') {
      m.typhoeusSigns = 0;
      m.typhoeusArrows = 4;
    } else if (m.op.id === 'chr_0016_laevat') {
      m.meltingFlameStacks = Math.min(4, m.meltingFlameStacks + 1);
      if (m.meltingFlameStacks >= 4) m.meltingFlameResIgnoreUntil = t + 20;
      uspGain = isAoe ? 35 : 25;
    } else if (m.op.id === 'chr_0017_yvonne') {
      m.yvonneFrostExplodeAt = t + 3.0;
    } else if (m.op.id === 'chr_0003_endminf') {
      enemy.originiumCrystal = { expiresAt: t + 8.0, sourceIdx: actorIdx };
      recordBuffWindow('enemy_crystal', 'Originium Crystal (+20% Phys)', m.op.id, 'enemy', t, t + 8.0, 'phys');
    }

    // Apply combo kit buffs (e.g. Lifeng/Camille Link, Arcane +8% Arts Susc, Mi Fu +Phys Susc)
    if (cb.inflicts.includes('link')) {
      linkStacks = Math.min(4, linkStacks + 1);
      linkExpiresAt = t + 20.0;
      recordBuffWindow('team_link', `Link ×${linkStacks}`, m.op.id, 'team', t, linkExpiresAt, 'yellow');
    }
    applyKitBuffEffects(actorIdx, cb.buffs, t, elementColor(cb.element));

    // Evaluate Combo direct hit
    const inst = buildInstantStats(actorIdx, t, 'combo', cb.element);
    const rawNonCrit = calcDirectDmgTop(
      inst.finalAtk,
      mult,
      cb.element,
      scratchBag.comboDmgPct,
      1.0,
      scratchBag,
      scratchExtra,
      inst.isStaggered ? 1 : 0,
      inst.isStaggered ? 1.3 : 1.0,
      defFactor,
      enemyRes,
      m.op.element,
      inst.resIgnoreSelf
    );
    const dmg = rawNonCrit * inst.critMult * aoeComboMult;
    m.dpsAcc.combo += dmg;
    m.dpsAcc.total += dmg;

    if (spRec > 0) addSp(spRec, true, actorIdx, t);
    grantSelfUsp(actorIdx, uspGain, t);
    addPoise(poiseGain, actorIdx, t);

    logEvent(
      t,
      actorIdx,
      'combo',
      `QTE: ${m.op.skills.combo?.name ?? 'Combo'}`,
      dmg,
      spRec,
      inst.activeBuffTags,
      detail,
      rawNonCrit,
      0.35
    );

    // Dispatch any deferred reaction QTEs AFTER logging this Combo so causal order is preserved (e.g. Perlica QTE -> Arclight QTE -> Gilberta QTE)!
    if (deferredReaction) {
      dispatchCombosForEvent('REACTION_APPLIED', Math.min(durationSec, t + 0.02), actorIdx, {
        reactionType: deferredReaction.type,
        level: deferredReaction.level,
      });
    }

    // Post-hit status inflictions from Combo
    if (m.op.id === 'chr_0013_aglina' || m.op.id === 'chr_0021_whiten') {
      applyPhysicalStatus(actorIdx, 'lift', t, FORCIBLE_CC_COMBO_IDS.has(m.op.id));
    } else if (m.op.id === 'chr_0005_chen') {
      applyPhysicalStatus(actorIdx, 'lift', t, false);
    } else if (m.op.id === 'chr_0028_wulfa') {
      applyPhysicalStatus(actorIdx, 'lift', t, true);
      applyPhysicalStatus(actorIdx, 'vulnerability', t, false);
    } else if (m.op.id === 'chr_0018_dapan') {
      applyPhysicalStatus(actorIdx, 'crush', t, false);
    } else if (m.op.id === 'chr_0009_azrila') {
      applyPhysicalStatus(actorIdx, 'knockdown', t, false);
    } else if (m.op.id === 'chr_0039_mimino') {
      applyPhysicalStatus(actorIdx, 'vulnerability', t, false);
    } else if (m.op.id === 'chr_0006_wolfgd') {
      applyArtsInfliction(actorIdx, 'Heat', t);
    } else if (m.op.id === 'chr_0037_minghe') {
      applyArtsInfliction(actorIdx, 'Electric', t);
    } else if (m.op.id === 'chr_0011_seraph') {
      applyArtsInfliction(actorIdx, 'Cryo', t);
    } else if (m.op.id === 'chr_0022_bounda') {
      const targetEl = enemy.infliction?.el === 'Nature' ? 'Nature' : 'Cryo';
      applyArtsInfliction(actorIdx, targetEl, t);
    } else if (m.op.id === 'chr_0040_sweetpie') {
      applyArtsInfliction(actorIdx, 'Nature', t);
    } else if (m.op.id === 'chr_0023_antal' && payload?.el) {
      if (payload.el === 'Electric' || payload.el === 'Heat' || payload.el === 'Cryo' || payload.el === 'Nature') {
        applyArtsInfliction(actorIdx, payload.el, t);
      } else {
        applyPhysicalStatus(actorIdx, 'vulnerability', t, false);
      }
    }

    // Notify Endministrator `on_teammate_combo`
    dispatchCombosForEvent('COMBO_CAST', t, actorIdx, { hadDamage: dmg > 0 });
  }

  // ==================== BATTLE SKILL & ULTIMATE EXECUTION ====================

  function executeBattleSkill(actorIdx: number, t: number): void {
    const m = members[actorIdx];
    const bs = m.kit.battle;

    // Determine exact SP cost & SP Return vs SP Recovery
    let spCost = bs.spCost;
    let spReturnRefund = 0;
    let spRecoveryGain = 0;

    if (m.op.id === 'chr_0030_zhuangfy' && m.zhuangFreeBsReady) {
      spCost = 0;
      m.zhuangFreeBsReady = false;
    } else if (m.op.id === 'chr_0039_mimino') {
      if (m.miminoBsMove2Ready) {
        spCost = 50;
      } else {
        spCost = 100;
        spReturnRefund = 50;
      }
    } else if (m.op.id === 'chr_0031_mifu' && m.mifuBsStage2Ready) {
      spCost = 50;
    } else if (m.op.id === 'chr_0003_endminf' && m.pot >= 1 && enemy.originiumCrystal) {
      spReturnRefund = 50;
    } else if (SP_RETURN_BS_IDS.has(m.op.id)) {
      spReturnRefund = bs.spReturn;
    } else {
      spRecoveryGain = bs.spReturn;
    }

    // Liino Talent 2 +10 SP refund on next Electric/Nature BS
    for (let j = 0; j < members.length; j++) {
      if (
        members[j].op.id === 'chr_0035_liino' &&
        t < members[j].liinoRefundArmedUntil &&
        (bs.element === 'Electric' || bs.element === 'Nature') &&
        spCost >= 25
      ) {
        members[j].liinoRefundArmedUntil = 0;
        spReturnRefund += 10;
        break;
      }
    }

    spendSp(spCost, spReturnRefund, actorIdx, t);
    m.bsReadyAt = t + bs.minRecastSec;
    m.personalLockUntil = t + 0.85;
    m.casts.battle++;
    if (m.isControlled) {
      pilotCastLockUntil = Math.max(pilotCastLockUntil, t + (PILOT_BS_CAST_SEC_BY_ID[m.op.id] ?? 1.0));
    }

    onSkillCastGearWeaponHooks(actorIdx, 'battle', m.bsInflictMask, t);

    let mult = bs.mult * m.skBattle;
    let detail = '';
    let consumedElec = false;
    let consumedCorr = false;

    // Operator-specific Battle Skill state & bonus conditions
    if (m.op.id === 'chr_0007_ikut') {
      // Arclight BS: consumes Electrification -> +bonusMult, +40 SP recovery, triggers own QTE #2!
      if (enemy.electrification && t < enemy.electrification.expiresAt - 1e-9) {
        const lv = enemy.electrification.level;
        enemy.electrification = null;
        consumedElec = true;
        m.arclightConsumeCount++;
        mult = (bs.mult + (bs.bonusMult ?? 0)) * m.skBattle;
        spRecoveryGain = 40;
        detail = `Consumed Electrification L${lv} (+40 SP · #${m.arclightConsumeCount})`;
        onReactionConsumedHooks(actorIdx, 'electrification', lv, t);
      } else {
        spRecoveryGain = 0;
      }
    } else if (m.op.id === 'chr_0012_avywen') {
      // Avywenna BS: recalls all planted Thunderlances (+1.68x each + 4/6 USP each!) & EX lances (+Electric Infliction!)
      const lances = m.thunderlances.length;
      const exLances = m.thunderlancesEx.length;
      if (lances > 0 || exLances > 0) {
        mult = (bs.mult + lances * 1.68 + exLances * 4.32) * m.skBattle;
        grantSelfUsp(actorIdx, (lances + exLances) * (m.pot >= 1 ? 6 : 4), t);
        m.thunderlances = [];
        m.thunderlancesEx = [];
        detail = `Recalled ${lances} Lances${exLances > 0 ? ` + ${exLances} EX` : ''}`;
        if (exLances > 0) {
          applyArtsInfliction(actorIdx, 'Electric', t);
        }
      }
    } else if (m.op.id === 'chr_0025_ardelia') {
      if (enemy.corrosion && t < enemy.corrosion.expiresAt - 1e-9) {
        const lv = enemy.corrosion.level;
        enemy.corrosion = null;
        consumedCorr = true;
        mult = (bs.mult + (bs.bonusMult ?? 0)) * m.skBattle;
        detail = `Consumed Corrosion L${lv} → 30s Phys/Arts Susc`;
        onReactionConsumedHooks(actorIdx, 'corrosion', lv, t);
      }
    } else if (m.op.id === 'chr_0015_lifeng') {
      // Lifeng BS: ONLY applies Physical Susceptibility if target has 0 Vulnerability stacks!
      if (enemy.vulnStacks === 0) {
        const suscVal = m.pot >= 1 ? 0.17 : 0.12;
        addTimedBuff(`lifeng_bs_susc_${actorIdx}`, `Turbid Avatar (+${Math.round(suscVal * 100)}% Phys Susc)`, actorIdx, 'enemy', 'suscPhysical', suscVal, t, 12, 'phys');
        detail = `0-Vuln opener → +${Math.round(suscVal * 100)}% Phys Susc`;
      }
    } else if (m.op.id === 'chr_0039_mimino') {
      if (m.miminoBsMove2Ready) {
        m.miminoBsMove2Ready = false;
        m.miminoMarkedUntil = 0;
        addTimedBuff(`mimino_temp_${actorIdx}`, 'Temp DEF-Zone (+7% Phys Amp)', actorIdx, 'team', 'ampPhysical', 0.07, t, 15, 'phys');
        detail = 'Move 2 Detonate → Temp DEF-Zone (+7% Phys Amp)';
      } else {
        m.miminoMarkedUntil = t + 15;
        m.miminoBsMove2Ready = true;
        detail = 'Move 1 Mark (+50 SP Return, +1 Vuln)';
      }
    } else if (m.op.id === 'chr_0031_mifu') {
      if (m.mifuBsStage2Ready) {
        m.mifuBsStage2Ready = false;
        mult = (bs.mult + (bs.bonusMult ?? 0)) * m.skBattle;
        detail = 'Move 2 Crush (50 SP)';
      }
    } else if (m.op.id === 'chr_0035_liino') {
      m.liinoStanceUntil = t + 60;
      m.liinoNextTickAt = t + 10;
      detail = 'Vocalist Stance (60s · +10% Team ATK)';
    } else if (m.op.id === 'chr_0023_antal') {
      enemy.antalFocusUntil = t + 60;
      detail = 'Focus applied (60s)';
    } else if (m.op.id === 'chr_0011_seraph') {
      m.xaihiCrystalCharges = 2;
      m.xaihiCrystalUntil = t + 20;
      detail = 'Auxiliary Crystal (2 Pilot FS charges)';
    } else if (m.op.id === 'chr_0003_endminf') {
      if (enemy.originiumCrystal && t < enemy.originiumCrystal.expiresAt - 1e-9) {
        enemy.originiumCrystal = null;
        mult = (bs.mult + (bs.bonusMult ?? 0)) * m.skBattle;
        addTimedBuff(`endmin_shatter_${actorIdx}`, 'Essence Disintegration (+30% ATK)', actorIdx, 'self', 'atkPct', 0.3, t, 15, 'phys');
        detail = 'Shattered Originium Crystal (+4.0x)';
      }
    } else if (m.op.id === 'chr_0016_laevat') {
      if (m.meltingFlameStacks >= 4) {
        m.meltingFlameStacks = 0;
        const inUlt = t < m.ultModeUntil;
        mult = (inUlt ? 16.0 : bs.mult + (bs.bonusMult ?? 0)) * m.skBattle;
        if (!inUlt) grantSelfUsp(actorIdx, 100, t);
        applyForcedReaction(actorIdx, 'combustion', 1, m.pot >= 3 ? 7.5 : 5.0, t);
        detail = inUlt ? 'Twilight 4-Stack BS (16.0x!)' : '4-Stack Melting Flame → +100 USP + Combustion';
      }
    } else if (m.op.id === 'chr_0030_zhuangfy') {
      if (enemy.electrification && t < enemy.electrification.expiresAt - 1e-9 && spCost > 0) {
        const lv = enemy.electrification.level;
        enemy.electrification = null;
        mult = (bs.mult + (bs.bonusMult ?? 0)) * m.skBattle;
        detail = `Consumed Electrification L${lv} → Sunderblades`;
        onReactionConsumedHooks(actorIdx, 'electrification', lv, t);
      }
    } else if (m.op.id === 'chr_0037_minghe') {
      if (m.argentBoltRushReady) {
        m.argentBoltRushReady = false;
        mult = (bs.mult + (bs.bonusMult ?? 0)) * m.skBattle;
        detail = 'Bolt Rush (+45 Team AI)';
      }
    } else if (m.op.id === 'chr_0028_wulfa') {
      // Rossi Razor Clawmark (25s bleed + 12% Phys/Heat Taken) applies unconditionally!
      m.rossiBleedUntil = t + 25;
      m.rossiBleedNextTickAt = t + 1.0;
      addTimedBuff(`rossi_claw_p_${actorIdx}`, 'Razor Clawmark (+12% Phys)', actorIdx, 'enemy', 'suscPhysical', 0.12, t, 25, 'phys');
      addTimedBuff(`rossi_claw_h_${actorIdx}`, 'Razor Clawmark (+12% Heat)', actorIdx, 'enemy', 'suscHeat', 0.12, t, 25, 'heat');
      if (enemy.vulnStacks >= 1) {
        mult = (bs.mult + (bs.bonusMult ?? 0)) * m.skBattle;
        detail = 'Wolven Ambrage Bonus Slash + Razor Clawmark';
      }
    } else if (m.op.id === 'chr_0017_yvonne') {
      if (enemy.infliction && (enemy.infliction.el === 'Cryo' || enemy.infliction.el === 'Nature')) {
        const k = enemy.infliction.stacks;
        const prevEl = enemy.infliction.el;
        enemy.infliction = null;
        dispatchCombosForEvent('ARTS_INFLICT_CONSUMED', t, actorIdx, { el: prevEl, stacks: k });
        applyForcedReaction(actorIdx, 'solidification', k, 5 + k, t);
        mult = (bs.mult + (bs.bonusMult ?? 0)) * m.skBattle;
        grantSelfUsp(actorIdx, 40, t);
        m.yvonneInstantFsReady = true;
        detail = `Consumed ${k} ${prevEl} → Solidification L${k} + Instant FS`;
      }
    } else if (m.op.id === 'chr_0027_tangtang') {
      const w = m.tangtangWhirlpools.length;
      m.tangtangWhirlpools = [];
      if (w >= 1) {
        addSp(w >= 1 ? 20 + (m.pot >= 1 ? 5 * w : 0) : 0, false, actorIdx, t);
        addTimedBuff(`tang_susc_${actorIdx}`, 'Whirlpool (+Arts Susc)', actorIdx, 'enemy', 'suscArts', m.pot >= 3 ? 0.15 : 0.1, t, 15, 'cryo');
      }
    } else if (m.op.id === 'chr_0006_wolfgd') {
      if (enemy.combustion || enemy.electrification) {
        const rType = enemy.combustion ? 'combustion' : 'electrification';
        const lv = rType === 'combustion' ? enemy.combustion!.level : enemy.electrification!.level;
        if (rType === 'combustion') enemy.combustion = null;
        else enemy.electrification = null;
        mult = (bs.mult + (bs.bonusMult ?? 0)) * m.skBattle;
        onReactionConsumedHooks(actorIdx, rType, lv, t);
      }
    }

    // Apply BS kit buffs (Ardelia Dolly Rush only on Corrosion consume or general BS buffs)
    if (m.op.id !== 'chr_0025_ardelia' || consumedCorr) {
      if (m.op.id !== 'chr_0015_lifeng') {
        applyKitBuffEffects(actorIdx, bs.buffs, t, elementColor(bs.element));
      }
    }

    // Consume Team Link on damaging BS
    let linkMult = 1.0;
    let linkTag = '';
    if (mult > 0 && linkStacks > 0 && t < linkExpiresAt) {
      linkMult = 1 + LINK_BS_BONUS[linkStacks];
      linkTag = `Link ×${linkStacks} (+${Math.round((linkMult - 1) * 100)}%)`;
      linkStacks = 0;
    }

    const inst = buildInstantStats(actorIdx, t, 'battle', bs.element);
    if (linkTag) inst.activeBuffTags.unshift(linkTag);

    const skillTypeBonus =
      scratchBag.battleDmgPct + (bs.element === 'Physical' ? scratchBag.physBsUltDmgPct : 0);
    const rawNonCrit =
      calcDirectDmgTop(
        inst.finalAtk,
        mult,
        bs.element,
        skillTypeBonus,
        1.0,
        scratchBag,
        scratchExtra,
        inst.isStaggered ? 1 : 0,
        inst.isStaggered ? 1.3 : 1.0,
        defFactor,
        enemyRes,
        m.op.element,
        inst.resIgnoreSelf
      ) * linkMult;
    const dmg = rawNonCrit * inst.critMult * aoeBattleMult;
    m.dpsAcc.battle += dmg;
    m.dpsAcc.total += dmg;

    if (spRecoveryGain > 0) addSp(spRecoveryGain, true, actorIdx, t);
    addPoise(bs.poise, actorIdx, t);

    const netSpDelta = spReturnRefund + spRecoveryGain - spCost;
    logEvent(
      t,
      actorIdx,
      'battle',
      `BS: ${m.op.skills.battle?.name ?? 'Battle Skill'}`,
      dmg,
      netSpDelta,
      inst.activeBuffTags,
      detail || undefined,
      rawNonCrit,
      PILOT_BS_CAST_SEC_BY_ID[m.op.id] ?? 0.9
    );

    // Post-hit status inflictions from Battle Skill
    for (const tag of bs.inflicts) {
      if (tag === 'electric_inflict' && m.op.id !== 'chr_0012_avywen') applyArtsInfliction(actorIdx, 'Electric', t);
      else if (tag === 'heat_inflict') applyArtsInfliction(actorIdx, 'Heat', t);
      else if (tag === 'cryo_inflict') applyArtsInfliction(actorIdx, 'Cryo', t);
      else if (tag === 'nature_inflict') applyArtsInfliction(actorIdx, 'Nature', t);
      else if (tag === 'lift') applyPhysicalStatus(actorIdx, 'lift', t, false);
      else if (tag === 'knockdown') applyPhysicalStatus(actorIdx, 'knockdown', t, false);
      else if (tag === 'crush') applyPhysicalStatus(actorIdx, 'crush', t, false);
      else if (tag === 'breach') applyPhysicalStatus(actorIdx, 'breach', t, false);
      else if (tag === 'vulnerability' && !bs.inflicts.includes('lift') && !bs.inflicts.includes('knockdown')) {
        applyPhysicalStatus(actorIdx, 'vulnerability', t, false);
      }
    }

    if (consumedElec) {
      // Ensure Arclight's post-BS QTE fires if CD just ticked
      dispatchCombosForEvent('REACTION_CONSUMED', t + 0.01, actorIdx, { reactionType: 'electrification', level: 1 });
    }
  }

  function executeUltimate(actorIdx: number, t: number): void {
    const m = members[actorIdx];
    const ult = m.kit.ultimate;

    m.usp = 0;
    m.ultFullSince = null;
    m.ultReadyAt = t + ult.cd;
    m.personalLockUntil = t + 1.2;
    m.casts.ultimate++;

    // Pilot Ultimates reset Pilot BATK hit progress (except transformation modes)
    if (m.isControlled) {
      pilotCastLockUntil = Math.max(pilotCastLockUntil, t + (PILOT_ULT_CAST_SEC_BY_ID[m.op.id] ?? 1.5));
      pilotBasicProgress = 0;
    }

    onSkillCastGearWeaponHooks(actorIdx, 'ultimate', m.ultInflictMask, t);

    // Operator-specific Ult state transitions
    let mult = ult.mult * m.skUlt;
    let detail = '';
    const modeDur = ULT_MODE_DURATION_BY_ID[m.op.id];
    if (modeDur) {
      m.ultModeUntil = t + modeDur;
      m.ultModeNextTickAt = t + 1.5;
      if (m.op.id === 'chr_0030_zhuangfy') {
        m.zhuangFreeBsReady = true;
        detail = '25s Empyrean Mode (4× Combo CD, 1st BS free)';
      } else if (m.op.id === 'chr_0016_laevat') {
        detail = '15s Twilight Mode (Enhanced Heat BATKs)';
      } else if (m.op.id === 'chr_0017_yvonne') {
        detail = '7s Cryoblasting Pistolier (+Crit rapid BATKs)';
      } else if (m.op.id === 'chr_0035_liino') {
        m.liinoStanceUntil = 0; // Cosmovoice replaces Vocalist Stance
        detail = '15s Cosmovoice Stance (Will → Elec/Nat Amp)';
      }
    }

    if (m.op.id === 'chr_0029_pograni') {
      m.pogSteelOath = 5;
      detail = '5 Steel Oath charges (+10/40 SP on Phys Status)';
    } else if (m.op.id === 'chr_0012_avywen') {
      m.thunderlancesEx.push(t + 30);
      detail = 'Planted Thunderlance EX (+10% Elec Susc)';
    } else if (m.op.id === 'chr_0003_endminf') {
      if (enemy.originiumCrystal && t < enemy.originiumCrystal.expiresAt - 1e-9) {
        enemy.originiumCrystal = null;
        addTimedBuff(`endmin_shatter_${actorIdx}`, 'Essence Disintegration (+30% ATK)', actorIdx, 'self', 'atkPct', 0.3, t, 15, 'phys');
        detail = 'Shattered Originium Crystal (14.0x)';
      } else {
        mult = 8.0 * m.skUlt;
      }
    } else if (m.op.id === 'chr_0032_lizhiyan') {
      mult = 1.8 * m.skUlt; // Remaining 2×3.6 + 10.8 = 18.0x fires on next 2 Pilot Final Strikes!
      m.arcaneClusterCharges = 2;
      m.arcaneArrayUntil = t + 15;
      detail = 'Gloompurger Array (2 Pilot FS → Cluster Strikes)';
    } else if (m.op.id === 'chr_0036_jsspsi') {
      pilot.comboReadyAt = Math.max(t, pilot.comboReadyAt - 20.0);
      detail = 'Proxy Patronage (-20s Pilot Combo CD)';
    } else if (m.op.id === 'chr_0006_wolfgd' && m.pot >= 5) {
      m.comboReadyAt = t;
    } else if (m.op.id === 'chr_0018_dapan') {
      m.dapanPrepStacks = 2;
    } else if (m.op.id === 'chr_0019_karin') {
      linkStacks = Math.min(4, linkStacks + 1);
      linkExpiresAt = t + 20.0;
      recordBuffWindow('team_link', `Link ×${linkStacks}`, m.op.id, 'team', t, linkExpiresAt, 'yellow');
    }

    // Apply Ult kit buffs BEFORE hit (e.g. Gilberta Gravity Field, Avywenna Susc, Antal/Liino Amp)
    applyKitBuffEffects(actorIdx, ult.buffs, t, elementColor(ult.element));

    // Consume Team Link on damaging Ult
    let linkMult = 1.0;
    let linkTag = '';
    if (mult > 0 && linkStacks > 0 && t < linkExpiresAt) {
      linkMult = 1 + LINK_ULT_BONUS[linkStacks];
      linkTag = `Link ×${linkStacks} (+${Math.round((linkMult - 1) * 100)}%)`;
      linkStacks = 0;
    }

    const inst = buildInstantStats(actorIdx, t, 'ultimate', ult.element);
    if (linkTag) inst.activeBuffTags.unshift(linkTag);

    const skillTypeBonus =
      scratchBag.ultDmgPct + (ult.element === 'Physical' ? scratchBag.physBsUltDmgPct : 0);
    const rawNonCrit =
      calcDirectDmgTop(
        inst.finalAtk,
        mult,
        ult.element,
        skillTypeBonus,
        1.0,
        scratchBag,
        scratchExtra,
        inst.isStaggered ? 1 : 0,
        inst.isStaggered ? 1.3 : 1.0,
        defFactor,
        enemyRes,
        m.op.element,
        inst.resIgnoreSelf
      ) * linkMult;
    const ultCritRate = Math.min(1, inst.critRate + m.potAdj.ultExtraCritRate);
    const ultCritDmg = inst.critDmg + m.potAdj.ultExtraCritDmg;
    const ultCritMult = 1 + ultCritRate * ultCritDmg;
    const dmg = rawNonCrit * ultCritMult * aoeUltMult;
    m.dpsAcc.ultimate += dmg;
    m.dpsAcc.total += dmg;

    if (ult.spReturn > 0) addSp(ult.spReturn, true, actorIdx, t);
    addPoise(ult.poise, actorIdx, t);

    logEvent(
      t,
      actorIdx,
      'ultimate',
      `ULT: ${m.op.skills.ultimate?.name ?? 'Ultimate'}`,
      dmg,
      ult.spReturn,
      inst.activeBuffTags,
      detail || undefined,
      rawNonCrit,
      1.2
    );

    // Post-hit Ult status inflictions
    if (m.op.id === 'chr_0007_ikut') {
      // Arclight Ult: Electric Infliction; if Electric Infliction active, consumes & forcibly applies Electrification!
      if (enemy.infliction?.el === 'Electric') {
        const k = enemy.infliction.stacks;
        enemy.infliction = null;
        dispatchCombosForEvent('ARTS_INFLICT_CONSUMED', t, actorIdx, { el: 'Electric', stacks: k });
        applyForcedReaction(actorIdx, 'electrification', k, 6 + 6 * k, t);
      } else {
        applyArtsInfliction(actorIdx, 'Electric', t);
      }
    } else if (m.op.id === 'chr_0035_liino') {
      applyForcedReaction(actorIdx, 'electrification', 1, 12, t);
    } else if (m.op.id === 'chr_0014_aurora') {
      applyForcedReaction(actorIdx, 'solidification', 1, m.pot >= 3 ? 7 : 5, t);
    } else {
      for (const tag of ult.inflicts) {
        if (tag === 'electric_inflict') applyArtsInfliction(actorIdx, 'Electric', t);
        else if (tag === 'heat_inflict') applyArtsInfliction(actorIdx, 'Heat', t);
        else if (tag === 'cryo_inflict') applyArtsInfliction(actorIdx, 'Cryo', t);
        else if (tag === 'nature_inflict') applyArtsInfliction(actorIdx, 'Nature', t);
        else if (tag === 'combustion') applyForcedReaction(actorIdx, 'combustion', 1, 10, t);
        else if (tag === 'lift') applyPhysicalStatus(actorIdx, 'lift', t, FORCIBLE_CC_ULT_IDS.has(m.op.id));
        else if (tag === 'knockdown') applyPhysicalStatus(actorIdx, 'knockdown', t, FORCIBLE_CC_ULT_IDS.has(m.op.id));
        else if (tag === 'crush') applyPhysicalStatus(actorIdx, 'crush', t, false);
      }
    }
  }

  // ==================== PILOT BASIC CHAIN & BOSS FINISHER ====================

  function executePilotBasicChain(t: number): void {
    const m = pilot;
    // Check if Boss Stagger Finisher (power_attack) is ready!
    if (enemy.finisherAvailable && t < enemy.staggeredUntil - 1e-9) {
      enemy.finisherAvailable = false;
      m.casts.finishers++;
      pilotCastLockUntil = Math.max(pilotCastLockUntil, t + 1.1);

      // Boss Finisher: 9.0x * 1.75 = 15.75x + 100 SP (AoE Common/Elite avg: 9.0x * 1.25 + 50 SP)
      const finBase = 9.0 * m.skBasic * (isAoe ? 1.25 : 1.75);
      const finSp = isAoe ? 50 : 100;
      const finEl: Element = m.op.basicChain.isArtsBasic ? m.op.element : 'Physical';
      const inst = buildInstantStats(pilotIdx, t);
      const rawNonCrit = calcDirectDmgTop(
        inst.finalAtk,
        finBase,
        finEl,
        scratchBag.basicDmgPct,
        1.0,
        scratchBag,
        scratchExtra,
        1,
        1.3,
        defFactor,
        enemyRes,
        m.op.element,
        inst.resIgnoreSelf
      );
      const dmg = rawNonCrit * inst.critMult * aoeBasicMult;
      m.dpsAcc.basic += dmg;
      m.dpsAcc.total += dmg;
      addSp(finSp, false, pilotIdx, t);
      logEvent(t, pilotIdx, 'finisher', `Stagger Finisher (+${finSp} SP)`, dmg, finSp, inst.activeBuffTags, '1.75× Boss Finisher', rawNonCrit, 1.1);
      onPilotFinalStrikeHooks(t);
      return;
    }

    m.casts.basicCycles++;
    pilotCompletedChains++;
    const inUltMode = t < m.ultModeUntil - 1e-9;
    const basicEl: Element = inUltMode || m.op.basicChain.isArtsBasic ? m.op.element : 'Physical';
    let mult = m.chainMult;
    if (inUltMode && m.kit.ultimate.pilotBonusMult) {
      const modeDur = ULT_MODE_DURATION_BY_ID[m.op.id] ?? 10;
      const chainsInMode = Math.max(1, modeDur / m.kit.basicCycleSec);
      mult += (m.kit.ultimate.pilotBonusMult * m.skUlt) / chainsInMode;
    }
    if (m.op.id === 'chr_0017_yvonne' && m.yvonneInstantFsReady) {
      m.yvonneInstantFsReady = false;
      mult *= 1.3;
    }

    const inst = buildInstantStats(pilotIdx, t);
    const rawNonCrit = calcDirectDmgTop(
      inst.finalAtk,
      mult,
      basicEl,
      scratchBag.basicDmgPct,
      1.0,
      scratchBag,
      scratchExtra,
      inst.isStaggered ? 1 : 0,
      inst.isStaggered ? 1.3 : 1.0,
      defFactor,
      enemyRes,
      m.op.element,
      inst.resIgnoreSelf
    );
    const dmg = rawNonCrit * inst.critMult * aoeBasicMult;
    m.dpsAcc.basic += dmg;
    m.dpsAcc.total += dmg;

    const fsSp = inUltMode && m.op.id === 'chr_0016_laevat' ? 22 : m.op.basicChain.finalStrikeSp;
    addSp(fsSp, false, pilotIdx, t);
    addPoise(m.op.basicChain.finalStrikeStagger, pilotIdx, t);

    // MI Security crit stack accumulation from Pilot basic hits
    if (m.cfg.suitId === 'suit_criti01' && m.cfg.suitBb) {
      m.miSecCritAccum += m.op.basicChain.hits * inst.critRate;
      while (m.miSecCritAccum >= 1) {
        m.miSecCritAccum -= 1;
        addIndependentStack(
          `suit_misec_${pilotIdx}`,
          'MI Security',
          pilotIdx,
          'self',
          'atkPct',
          m.cfg.suitBb.atk_up ?? 0.05,
          m.cfg.suitBb.max_stack ?? 5,
          t,
          m.cfg.suitBb.duration ?? 5,
          0,
          'yellow',
          undefined,
          'critRate',
          m.cfg.suitBb.crit_up2 ?? 0.05
        );
      }
    }

    // Laevatain Twilight Ult: Hit 3 applies Heat Infliction -> Hit 4 FS absorbs it!
    if (m.op.id === 'chr_0016_laevat') {
      if (inUltMode) applyArtsInfliction(pilotIdx, 'Heat', t);
      if (enemy.infliction?.el === 'Heat') {
        const k = enemy.infliction.stacks;
        enemy.infliction = null;
        m.meltingFlameStacks = Math.min(4, m.meltingFlameStacks + k);
        if (m.meltingFlameStacks >= 4) m.meltingFlameResIgnoreUntil = t + 20;
        dispatchCombosForEvent('ARTS_INFLICT_CONSUMED', t, pilotIdx, { el: 'Heat', stacks: k });
      }
    }

    logEvent(
      t,
      pilotIdx,
      'basic_fs',
      inUltMode ? `Enhanced Basic → FS #${m.casts.basicCycles}` : `Basic Chain → Final Strike #${m.casts.basicCycles}`,
      dmg,
      fsSp,
      inst.activeBuffTags,
      `+${fsSp} SP · +${m.op.basicChain.finalStrikeStagger} Poise`,
      rawNonCrit,
      m.kit.basicCycleSec
    );

    onPilotFinalStrikeHooks(t);
  }

  function onPilotFinalStrikeHooks(t: number): void {
    // Xaihi Auxiliary Crystal charges consumed by Pilot Final Strikes
    for (let j = 0; j < members.length; j++) {
      const xh = members[j];
      if (xh.op.id === 'chr_0011_seraph' && xh.xaihiCrystalCharges > 0 && t < xh.xaihiCrystalUntil) {
        xh.xaihiCrystalCharges--;
        addTimedBuff(`xaihi_amp_${j}`, 'Xaihi Amp (+Arts)', j, 'controlled', 'ampArts', xh.pot >= 1 ? 0.2 : 0.15, t, 25, 'cryo');
        if (xh.xaihiCrystalCharges === 0) {
          dispatchCombosForEvent('XAIHI_CRYSTAL_DEPLETED', t, j);
        }
      }
    }

    // Arcane Gloompurger Array: next 2 Pilot Final Strikes fire 3.6x Cluster Strikes (+ 10.8x Arcana on 2nd!)
    for (let j = 0; j < members.length; j++) {
      const arc = members[j];
      if (arc.op.id === 'chr_0032_lizhiyan' && arc.arcaneClusterCharges > 0 && t < arc.arcaneArrayUntil) {
        arc.arcaneClusterCharges--;
        const isSecond = arc.arcaneClusterCharges === 0;
        const mult = (3.6 + (isSecond ? 10.8 * (arc.pot >= 5 ? 1.3 : 1.0) : 0)) * arc.skUlt;
        const inst = buildInstantStats(j, t);
        const dmg =
          calcDirectDmgTop(
            inst.finalAtk,
            mult,
            'Nature',
            scratchBag.ultDmgPct,
            inst.critMult,
            scratchBag,
            scratchExtra,
            inst.isStaggered ? 1 : 0,
            inst.isStaggered ? 1.3 : 1.0,
            defFactor,
            enemyRes,
            arc.op.element,
            inst.resIgnoreSelf
          ) * aoeUltMult;
        arc.dpsAcc.ultimate += dmg;
        arc.dpsAcc.total += dmg;
        if (isSecond && arc.pot >= 5) {
          arc.comboReadyAt = t + (arc.comboReadyAt - t) * 0.7;
        }
        logEvent(
          t,
          j,
          'proc',
          isSecond ? 'Gloompurge Arcana (2/2)' : 'Cluster Strike (1/2)',
          dmg,
          0,
          inst.activeBuffTags,
          undefined,
          undefined,
          0.25
        );
      }
    }

    // Fire all Final-Strike-triggered Combo QTEs!
    dispatchCombosForEvent('PILOT_FINAL_STRIKE', t, pilotIdx);
  }

  // ==================== SMART VS BASIC-FIRST ROTATION DECISION POLICY ====================

  const hasAvywennaOrZhuang = members.some(
    (m) => m.op.id === 'chr_0012_avywen' || m.op.id === 'chr_0030_zhuangfy'
  );
  const ardeliaMember = members.find((m) => m.op.id === 'chr_0025_ardelia') ?? null;
  const arclightMember = members.find((m) => m.op.id === 'chr_0007_ikut') ?? null;
  const hasDapan = members.some((m) => m.op.id === 'chr_0018_dapan');
  const vulnStackerCount = members.filter(
    (m) => ((m.bsInflictMask | m.cbInflictMask) & VULN_APPLY_MASK) !== 0
  ).length;
  const hasCcForMimino = members.some(
    (m) =>
      m.op.id !== 'chr_0039_mimino' &&
      ((m.bsInflictMask | m.cbInflictMask | m.ultInflictMask) &
        (STATUS_BIT.lift | STATUS_BIT.knockdown | STATUS_BIT.solidification | STATUS_BIT.immobilization)) !==
        0
  );

  function pilotTimeToNextFs(t: number): number {
    const lockRem = Math.max(0, pilotCastLockUntil - t);
    const chainRem = Math.max(0, pilot.kit.basicCycleSec - pilotBasicProgress);
    return lockRem + chainRem;
  }

  function tryDecisionStep(t: number): boolean {
    // 1. Check ready Ultimates first
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.usp < m.kit.ultimate.energyCost - 1e-6) continue;
      if (t < m.ultReadyAt - 1e-9 || t < m.personalLockUntil - 1e-9) continue;
      if (m.isControlled && t < pilotCastLockUntil - 1e-9) continue;

      if (mode === 'smart') {
        // Avoid clipping SP-battery Ultimates at 300 SP
        if (m.kit.ultimate.spReturn >= 25 && sp + m.kit.ultimate.spReturn > MAX_SP + 10 && t < durationSec - 3) {
          continue;
        }
        // Carry/nuke Ults can wait briefly (up to 2.5s) for Stagger or primary debuff
        const isBufferUlt =
          (m.kit.ultimate.buffs?.some((b) => b.target === 'team' || b.target === 'enemy') ?? false) ||
          m.kit.ultimate.spReturn >= 25;
        if (!isBufferUlt && t < durationSec - 4.0) {
          const waited = m.ultFullSince !== null ? t - m.ultFullSince : 99;
          const isStaggered = t < enemy.staggeredUntil - 1e-9;
          const hasWindow =
            isStaggered ||
            linkStacks > 0 ||
            (m.op.id === 'chr_0003_endminf' && enemy.originiumCrystal != null) ||
            (m.op.element === 'Physical' && (enemy.breach != null || enemy.originiumCrystal != null)) ||
            (m.op.element !== 'Physical' && (enemy.electrification != null || enemy.corrosion != null));
          if (!hasWindow && waited < 2.2) continue;
        }
      }

      executeUltimate(i, t);
      return true;
    }

    // 2. Battle Skill dispatch
    if (mode === 'basic_first' && pilotCompletedChains < 1 && sp < 298) {
      return false;
    }

    const candidates: Array<{ idx: number; score: number }> = [];
    const nextFsIn = pilotTimeToNextFs(t);

    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      const bs = m.kit.battle;
      if (t < m.bsReadyAt - 1e-9 || t < m.personalLockUntil - 1e-9) continue;
      if (m.isControlled && t < pilotCastLockUntil - 1e-9) continue;

      let reqSp = bs.spCost;
      if (m.op.id === 'chr_0030_zhuangfy' && m.zhuangFreeBsReady) reqSp = 0;
      else if (m.op.id === 'chr_0039_mimino' && m.miminoBsMove2Ready) reqSp = 50;
      else if (m.op.id === 'chr_0031_mifu' && m.mifuBsStage2Ready) reqSp = 50;
      if (sp + 1e-6 < reqSp) continue;

      // Never recast active long-duration stances/zones early (both modes, prevents Liino End Stance!)
      if (m.op.id === 'chr_0035_liino' && (t < m.liinoStanceUntil - 3.0 || t < m.ultModeUntil)) continue;
      if (m.op.id === 'chr_0023_antal' && t < enemy.antalFocusUntil - 3.0) continue;
      if (m.op.id === 'chr_0011_seraph' && m.xaihiCrystalCharges > 0 && t < m.xaihiCrystalUntil - 2.0) continue;

      let score = bs.priority + (m.isControlled ? 0.5 : 0);

      if (mode === 'smart') {
        // Gate A: Ardelia Clean-Target Opener Hold
        if (
          ardeliaMember &&
          t >= ardeliaMember.comboReadyAt - 1e-9 &&
          enemy.vulnStacks === 0 &&
          enemy.infliction === null &&
          nextFsIn <= 2.6 &&
          sp + PASSIVE_SP_PER_SEC * nextFsIn + pilot.op.basicChain.finalStrikeSp <= 296
        ) {
          const dirtiesClean =
            (m.bsInflictMask & (VULN_APPLY_MASK | PHYS_STATUS_MASK | ARTS_INFLICT_MASK)) !== 0;
          if (dirtiesClean) continue;
        }

        // Gate B: Pre-FS Electric Infliction Seeding for Avywenna / Zhuang Fangyi!
        if (hasAvywennaOrZhuang && (m.bsInflictMask & STATUS_BIT.electric_inflict) !== 0 && m.op.id !== 'chr_0012_avywen') {
          const needsElec =
            enemy.infliction?.el !== 'Electric' &&
            (enemy.electrification === null || t >= enemy.electrification.expiresAt - nextFsIn);
          const elecQteReadySoon = members.some(
            (x) =>
              x.kit.combo.trigger === 'controlled_final_strike_on_electric' &&
              x.comboReadyAt <= t + nextFsIn + 0.5
          );
          if (needsElec && elecQteReadySoon) {
            score += 25;
          }
        }

        // Gate C: Anti-Overwrite Guard — don't overwrite Electric Infliction with Nature/Heat/Cryo while Avywenna/Zhuang is about to FS!
        if (
          hasAvywennaOrZhuang &&
          enemy.infliction?.el === 'Electric' &&
          (m.bsInflictMask & (STATUS_BIT.nature_inflict | STATUS_BIT.heat_inflict | STATUS_BIT.cryo_inflict)) !== 0 &&
          sp < 285
        ) {
          const elecQteWaiting = members.some(
            (x) =>
              x.kit.combo.trigger === 'controlled_final_strike_on_electric' &&
              x.comboReadyAt <= t + nextFsIn + 0.8
          );
          if (elecQteWaiting) continue;
        }

        // Gate D: Consumer Patience & Double-QTE Sync
        if (m.op.id === 'chr_0007_ikut') {
          if (!enemy.electrification || t >= enemy.electrification.expiresAt - 1e-9) continue;
          // Wait for Arclight's 3s QTE CD if Electrification will still be alive, so BS procs QTE #2!
          if (
            t < m.comboReadyAt - 1e-9 &&
            enemy.electrification.expiresAt > m.comboReadyAt + 0.2 &&
            sp < 280
          ) {
            continue;
          }
          // Yield to Avywenna's FS if Electrification is the ONLY electric aura and Avywenna QTE is about to land!
          const avyWaiting =
            enemy.infliction?.el !== 'Electric' &&
            members.some(
              (x) =>
                x.op.id === 'chr_0012_avywen' &&
                x.comboReadyAt <= t + nextFsIn + 0.1 &&
                nextFsIn < enemy.electrification!.expiresAt - t - 0.35
            );
          if (avyWaiting && sp < 280) continue;
          score += 14;
        }

        if (m.op.id === 'chr_0025_ardelia') {
          if (!enemy.corrosion && sp < 290) continue;
          if (enemy.corrosion) score += 18;
        }

        if (m.op.id === 'chr_0012_avywen') {
          if (m.thunderlances.length === 0 && m.thunderlancesEx.length === 0 && sp < 290) continue;
          if (m.thunderlances.length >= 3 || m.thunderlancesEx.length >= 1) score += 16;
        }

        if (m.op.id === 'chr_0016_laevat') {
          if (m.meltingFlameStacks >= 4) score += 22;
          else if (sp < 230) continue;
        }

        if (m.op.id === 'chr_0015_lifeng' && enemy.vulnStacks === 0) {
          score += 20; // Always open with Lifeng BS at 0 Vuln!
        }

        if (m.op.id === 'chr_0039_mimino') {
          if (!m.miminoBsMove2Ready) {
            score += 15; // Cast Move 1 early for +50 SP return & Mark
          } else if (hasCcForMimino && m.comboReadyAt <= t + 6.0 && sp < 288) {
            continue; // Hold Move 2 so Chen/Gilberta Lift triggers Mimino's free Armed DEF-Zone QTE!
          }
        }

        // Vulnerability Consumers (Pogranichnik Breach, Endmin Crush, Mi Fu Move 2 Crush)
        const isVulnConsumer =
          m.op.id === 'chr_0029_pograni' ||
          m.op.id === 'chr_0003_endminf' ||
          (m.op.id === 'chr_0031_mifu' && m.mifuBsStage2Ready);
        if (isVulnConsumer) {
          const targetVuln = hasDapan ? 4 : vulnStackerCount >= 2 ? 3 : 2;
          if (enemy.vulnStacks < targetVuln && sp < 286 && (enemy.vulnStacks === 0 || enemy.vulnExpiresAt - t > 2.0)) {
            continue;
          }
          if (enemy.vulnStacks >= targetVuln) score += 16;
        }

        // Arclight synergy: if Perlica/Gilberta can wait slightly while SP is low, keep SP for higher-priority consumers
        if (arclightMember && m.op.id === 'chr_0013_aglina' && enemy.infliction === null && sp < 160) {
          // Allow Gilberta BS when SP is healthy or to seed Nature before Electric
          score -= 2;
        }
      }

      candidates.push({ idx: i, score });
    }

    if (candidates.length === 0) return false;
    candidates.sort((a, b) => b.score - a.score || a.idx - b.idx);
    executeBattleSkill(candidates[0].idx, t);
    return true;
  }

  // ==================== DISCRETE-EVENT TIME LOOP (EXACT NEXT-EVENT JUMPING) ====================

  let t = 0;
  let guardSteps = 0;
  const MAX_STEPS = 8000;

  while (t <= durationSec + 1e-9 && guardSteps++ < MAX_STEPS) {
    pruneExpiredState(t);

    // 1. Sample telemetry every 0.5s
    while (nextSampleAt <= t + 1e-9 && nextSampleAt <= durationSec + 1e-9) {
      const rollingWindowStart = Math.max(0, nextSampleAt - 5.0);
      let windowDmg = 0;
      for (let eIdx = events.length - 1; eIdx >= 0; eIdx--) {
        if (events[eIdx].t < rollingWindowStart) break;
        windowDmg += events[eIdx].damage;
      }
      const rollingDenom = Math.max(1.0, nextSampleAt - rollingWindowStart);
      samples.push({
        t: round2(nextSampleAt),
        sp: round1(sp),
        cumDamage: Math.round(totalDamage),
        rollingDps: Math.round(windowDmg / rollingDenom),
        isStaggered: t < enemy.staggeredUntil - 1e-9,
        staggerPct: Math.round((enemy.poise / BOSS_POISE_CAP) * 100),
      });
      nextSampleAt += 0.5;
    }

    if (t >= durationSec - 1e-9) break;

    // 2. Process scheduled due ticks at timestamp `t`
    // Combustion 1.0s DoT ticks
    if (enemy.combustion && t >= enemy.combustion.nextTickAt - 1e-9 && t < enemy.combustion.expiresAt + 1e-9) {
      const c = enemy.combustion;
      const src = members[c.sourceIdx];
      const inst = buildInstantStats(c.sourceIdx, t);
      const tickDmg =
        calcTransformativeDmgTop(
          inst.finalAtk,
          c.tickMultPerSec * src.mLvArts,
          'Heat',
          inst.artsIntensity,
          src.kit.talents.reactionMultBonus ?? 0,
          1.0,
          scratchExtra,
          inst.isStaggered ? 1.3 : 1.0,
          defFactor,
          enemyRes,
          src.op.element,
          inst.resIgnoreSelf
        ) * aoeReactMult;
      src.dpsAcc.reactions += tickDmg;
      src.dpsAcc.total += tickDmg;
      c.nextTickAt += 1.0;
      logEvent(t, c.sourceIdx, 'dot', `Combustion L${c.level} Tick`, tickDmg, 0, inst.activeBuffTags, undefined, undefined, 0.1);
    }

    // Liino Vocalist Stance / Rossi Bleed / Yvonne Frost-e-Bytee ticks
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.op.id === 'chr_0035_liino' && t < m.liinoStanceUntil && t >= m.liinoNextTickAt - 1e-9) {
        m.liinoNextTickAt += 10.0;
        const inst = buildInstantStats(i, t);
        const dmg =
          calcDirectDmgTop(inst.finalAtk, 1.2 * m.skBattle, 'Electric', scratchBag.battleDmgPct, inst.critMult, scratchBag, scratchExtra, inst.isStaggered ? 1 : 0, inst.isStaggered ? 1.3 : 1.0, defFactor, enemyRes, m.op.element, inst.resIgnoreSelf) * aoeBattleMult;
        m.dpsAcc.battle += dmg;
        m.dpsAcc.total += dmg;
        logEvent(t, i, 'dot', 'Vocalist Stance Tick', dmg, 0, inst.activeBuffTags, undefined, undefined, 0.15);
      }
      if (m.op.id === 'chr_0028_wulfa' && t < m.rossiBleedUntil && t >= m.rossiBleedNextTickAt - 1e-9) {
        m.rossiBleedNextTickAt += 1.0;
        const inst = buildInstantStats(i, t);
        const dmg =
          calcDirectDmgTop(inst.finalAtk, 0.3 * m.skBattle, 'Physical', scratchBag.battleDmgPct, inst.critMult, scratchBag, scratchExtra, inst.isStaggered ? 1 : 0, inst.isStaggered ? 1.3 : 1.0, defFactor, enemyRes, m.op.element, inst.resIgnoreSelf) * aoeBattleMult;
        m.dpsAcc.battle += dmg;
        m.dpsAcc.total += dmg;
      }
      if (m.op.id === 'chr_0017_yvonne' && t >= m.yvonneFrostExplodeAt - 1e-9) {
        m.yvonneFrostExplodeAt = Infinity;
        applyForcedReaction(i, 'solidification', 1, 5.0, t);
      }
      // Off-field AI basic attack tick (0.16× ratio, 0 SP, 0 Poise, never triggers Final Strike)
      if (!m.isControlled && t >= m.nextAiBasicAt - 1e-9) {
        m.nextAiBasicAt += m.kit.basicCycleSec;
        m.casts.basicCycles++;
        const basicEl: Element = m.op.basicChain.isArtsBasic ? m.op.element : 'Physical';
        const inst = buildInstantStats(i, t);
        const dmg =
          calcDirectDmgTop(
            inst.finalAtk,
            m.chainMult * AI_BASIC_DPS_RATIO,
            basicEl,
            scratchBag.basicDmgPct,
            inst.critMult,
            scratchBag,
            scratchExtra,
            inst.isStaggered ? 1 : 0,
            inst.isStaggered ? 1.3 : 1.0,
            defFactor,
            enemyRes,
            m.op.element,
            inst.resIgnoreSelf
          ) * aoeBasicMult;
        m.dpsAcc.basic += dmg;
        m.dpsAcc.total += dmg;
        totalDamage += dmg; // Passive AI basic ticks accumulate DPS without cluttering the Combat Log
      }
    }

    // Enemy attack pulses for `on_controlled_hit` Defender counter QTEs (paused while Staggered/Solidified)
    if (enemyPulseIdx < ENEMY_ATTACK_PULSES.length && t >= ENEMY_ATTACK_PULSES[enemyPulseIdx] - 1e-9) {
      const pulseT = ENEMY_ATTACK_PULSES[enemyPulseIdx];
      enemyPulseIdx++;
      if (t >= enemy.staggeredUntil && !enemy.solidification) {
        dispatchCombosForEvent('ENEMY_ATTACK', t, pilotIdx, {
          isHeavyCharge: pulseT === 13.0 || pulseT === 29.0 || pulseT === 45.0,
        });
      }
    }

    // 3. Fire ready Pilot Basic Chain / Finisher
    if (t >= pilotCastLockUntil - 1e-9) {
      if (enemy.finisherAvailable && t < enemy.staggeredUntil - 1e-9) {
        executePilotBasicChain(t);
        continue;
      }
      if (pilotBasicProgress >= pilot.kit.basicCycleSec - 1e-9) {
        pilotBasicProgress = 0;
        executePilotBasicChain(t);
        continue;
      }
    }

    // 4. Evaluate Smart / Basic-First Rotation AI decisions
    if (tryDecisionStep(t)) {
      continue;
    }

    // 5. Compute exact next event timestamp
    let nextT = Math.min(durationSec, nextSampleAt);
    if (t < pilotCastLockUntil - 1e-9) {
      nextT = Math.min(nextT, pilotCastLockUntil);
    } else {
      const remBasic = Math.max(0.01, pilot.kit.basicCycleSec - pilotBasicProgress);
      nextT = Math.min(nextT, t + remBasic);
    }
    if (enemy.combustion && enemy.combustion.nextTickAt > t + 1e-9) {
      nextT = Math.min(nextT, enemy.combustion.nextTickAt);
    }
    if (enemy.staggeredUntil > t + 1e-9) nextT = Math.min(nextT, enemy.staggeredUntil);
    if (enemy.electrification && enemy.electrification.expiresAt > t + 1e-9) {
      nextT = Math.min(nextT, enemy.electrification.expiresAt);
    }
    if (enemyPulseIdx < ENEMY_ATTACK_PULSES.length) {
      nextT = Math.min(nextT, ENEMY_ATTACK_PULSES[enemyPulseIdx]);
    }
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (!m.isControlled && m.nextAiBasicAt > t + 1e-9) nextT = Math.min(nextT, m.nextAiBasicAt);
      if (m.bsReadyAt > t + 1e-9) nextT = Math.min(nextT, m.bsReadyAt);
      if (m.comboReadyAt > t + 1e-9) nextT = Math.min(nextT, m.comboReadyAt);
      if (m.ultReadyAt > t + 1e-9) nextT = Math.min(nextT, m.ultReadyAt);
      if (m.personalLockUntil > t + 1e-9) nextT = Math.min(nextT, m.personalLockUntil);
      if (m.liinoNextTickAt > t + 1e-9 && m.liinoNextTickAt <= m.liinoStanceUntil) {
        nextT = Math.min(nextT, m.liinoNextTickAt);
      }
      if (m.rossiBleedNextTickAt > t + 1e-9 && m.rossiBleedNextTickAt <= m.rossiBleedUntil) {
        nextT = Math.min(nextT, m.rossiBleedNextTickAt);
      }
      if (m.yvonneFrostExplodeAt > t + 1e-9 && Number.isFinite(m.yvonneFrostExplodeAt)) {
        nextT = Math.min(nextT, m.yvonneFrostExplodeAt);
      }
      // Next timestamp when SP crosses 25 / 50 / 100 for affordable BS
      for (const thresh of [25, 50, 100]) {
        if (sp < thresh - 1e-6) {
          const spTime = t + (thresh - sp) / PASSIVE_SP_PER_SEC;
          if (spTime > t + 1e-9) nextT = Math.min(nextT, spTime);
        }
      }
    }

    const dt = Math.max(0.01, nextT - t);
    // Advance SP passively and Pilot basic attack progress (only when Pilot isn't animation-locked!)
    addSp(dt * PASSIVE_SP_PER_SEC, false, -1, t + dt);
    if (t >= pilotCastLockUntil - 1e-9) {
      pilotBasicProgress += dt;
    } else if (t + dt > pilotCastLockUntil) {
      pilotBasicProgress += t + dt - pilotCastLockUntil;
    }
    t = Math.min(durationSec, t + dt);
  }

  // Final metrics & 5-second Peak Burst Window
  const totalDps = totalDamage / durationSec;
  let peakBurstDps5s = 0;
  let peakBurstWindowStart = 0;
  for (let s = 0; s <= durationSec - 5; s += 0.5) {
    let wDmg = 0;
    for (let i = 0; i < events.length; i++) {
      if (events[i].t >= s && events[i].t < s + 5.0) wDmg += events[i].damage;
    }
    const wDps = wDmg / 5.0;
    if (wDps > peakBurstDps5s) {
      peakBurstDps5s = wDps;
      peakBurstWindowStart = s;
    }
  }

  const fullStaggers = staggerWindows.filter((w) => !w.isNode);
  const staggeredSec = fullStaggers.reduce((sum, w) => sum + (w.endSec - w.startSec), 0);

  // Return member summaries in canonical Pilot-first, descending-DPS order
  const memberSummaries: TimelineMemberSummary[] = members
    .map((m) => {
      const mDps = m.dpsAcc.total / durationSec;
      const steady = m.member.dps.total;
      return {
        operatorId: m.op.id,
        operatorName: m.op.name,
        isControlled: m.isControlled,
        totalDamage: Math.round(m.dpsAcc.total),
        dps: {
          total: mDps,
          basic: m.dpsAcc.basic / durationSec,
          battle: m.dpsAcc.battle / durationSec,
          combo: m.dpsAcc.combo / durationSec,
          ultimate: m.dpsAcc.ultimate / durationSec,
          reactions: m.dpsAcc.reactions / durationSec,
        },
        casts: m.casts,
        steadyStateDps: steady,
        deltaPct: steady > 0 ? (mDps - steady) / steady : 0,
      };
    })
    .sort((a, b) => (a.isControlled ? -1 : b.isControlled ? 1 : b.dps.total - a.dps.total));

  const allBuffWindows: TimelineBuffWindow[] = [];
  for (const list of buffWindowsMap.values()) {
    for (const w of list) allBuffWindows.push(w);
  }
  allBuffWindows.sort((a, b) => a.startSec - b.startSec || a.label.localeCompare(b.label));

  const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart;

  return {
    mode,
    durationSec,
    initialSp,
    totalDamage: Math.round(totalDamage),
    totalDps,
    steadyStateDps: team.totalDps,
    deltaPct: team.totalDps > 0 ? (totalDps - team.totalDps) / team.totalDps : 0,
    peakBurstDps5s,
    peakBurstWindowStart: round1(peakBurstWindowStart),
    members: memberSummaries,
    spGenerated: Math.round(spGenerated),
    spSpent: Math.round(spSpent),
    spOvercapped: Math.round(spOvercapped),
    staggerUptime: Math.min(1, staggeredSec / durationSec),
    staggerCount: fullStaggers.length,
    reactionCounts,
    events,
    buffWindows: allBuffWindows,
    staggerWindows,
    samples,
    elapsedMs: round2(elapsedMs),
  };
}

export function compareTimelineModes(
  team: TeamResult,
  settings: OptimizerSettings,
  durationSec = DEFAULT_DURATION_SEC
): {
  smart: TimelineSimResult;
  basicFirst: TimelineSimResult;
  smartDpsGainPct: number;
} {
  const smart = simulateTeamTimeline(team, settings, { mode: 'smart', durationSec });
  const basicFirst = simulateTeamTimeline(team, settings, { mode: 'basic_first', durationSec });
  const smartDpsGainPct =
    basicFirst.totalDps > 0 ? (smart.totalDps - basicFirst.totalDps) / basicFirst.totalDps : 0;
  return { smart, basicFirst, smartDpsGainPct };
}

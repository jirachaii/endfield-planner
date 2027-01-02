import rawBaseData from '../data/base-data.json';
import { GAME_DATA, OPERATORS_BY_ID } from './optimizer';
import type {
  BaseGameData,
  DijiangPriorityPreset,
  DijiangRoomId,
  DijiangRoomType,
  DijiangSettings,
  DijiangSkillTierRaw,
  GrowthTarget,
  MfgTarget,
  OperatorInvestment,
  ReceptionTarget,
} from '../types';

export const BASE_DATA = rawBaseData as unknown as BaseGameData;

export const DEFAULT_DIJIANG_SETTINGS: DijiangSettings = {
  ownedOnly: true,
  skillUnlockMode: 'by_level',
  shiftMode: 'two_shift_24h',
  priorityPreset: 'balanced',
  roomLevels: {
    control_nexus: 5,
    mfg_1: 3,
    mfg_2: 3,
    growth: 3,
    reception: 3,
  },
  mfg1Target: 'op_exp',
  mfg2Target: 'wpn_exp',
  growthTarget: 'minerals',
  receptionTarget: 'speed',
  trustOperatorIds: [],
  customNodeUnlocks: {},
};

const ALL_ROOM_IDS: DijiangRoomId[] = [
  'control_nexus',
  'mfg_1',
  'mfg_2',
  'growth',
  'reception',
];

export interface ActiveShipSkillInfo {
  slotIndex: number;
  activeTier: DijiangSkillTierRaw | null;
  nextTier: DijiangSkillTierRaw | null;
  maxTier: DijiangSkillTierRaw;
}

export interface DijiangShiftStats {
  operatorIds: string[];
  /** Efficiency % (e.g. 220 = 220% production rate; for Control Nexus = 100 + moodRegen%) */
  efficiencyPct: number;
  /** Bonus % strictly from matching operator skills */
  skillBonusPct: number;
  /** Additive cabin Mood Drop Reduction fraction (0..0.9) */
  moodDropReduction: number;
  /** Actual mood drop % per hour (base 7.2%/hr * (1 - reduction)) */
  moodDropPctPerHr: number;
  /** Max continuous work hours before hitting 0% mood */
  maxWorkHours: number;
  /** Global Mood Regen bonus fraction (Control Nexus only) */
  moodRegenBonus: number;
  /** Specific clue rate-up % (Reception Room only, non-stacking) */
  clueRateUpPct: number;
  /** Matched clue index if any */
  clueRateUpIndex?: number;
  /** Operators pinned here for Trust farming */
  trustLockedIds: string[];
  /** Per-operator active skill summaries relevant to this room */
  operatorDetails: Array<{
    operatorId: string;
    name: string;
    rarity: number;
    level: number;
    breakStage: number;
    isTrustLocked: boolean;
    hasSyncedNodes: boolean;
    matchingSkill: DijiangSkillTierRaw | null;
    allActiveSkills: DijiangSkillTierRaw[];
  }>;
}

export interface DijiangRoomPlan {
  roomId: DijiangRoomId;
  roomType: DijiangRoomType;
  label: string;
  level: number;
  maxSlots: number;
  targetLabel: string;
  shiftA: DijiangShiftStats;
  shiftB: DijiangShiftStats;
  /** Recommended integer hours (0..24) for Shift A on the in-game Auto-Rotate slider */
  shiftAHours: number;
  /** Recommended integer hours (24 - shiftAHours) for Shift B */
  shiftBHours: number;
  /** Formatted in-game Auto-Rotate window strings */
  shiftAWindow: string;
  shiftBWindow: string;
  /** True if neither shift runs out of mood over an infinite 24h loop */
  isSustainable24h: boolean;
  /** Short human-readable note explaining the schedule or any shortfall */
  scheduleNote: string;
  /** 24-hour weighted effective production efficiency % (accounts for mood cap if unsustainable) */
  effective24hEfficiencyPct: number;
  /** Exact mood % remaining for Shift A at end of its shift */
  shiftAEndMoodPct: number;
  /** Exact mood % remaining for Shift B at end of its shift */
  shiftBEndMoodPct: number;
}

export interface DijiangUnlockRecommendation {
  operatorId: string;
  operatorName: string;
  rarity: number;
  slotIndex: number;
  tier: DijiangSkillTierRaw;
  currentBreakStage: number;
  needsPromotion: boolean;
  roomLabel: string;
  impactSummary: string;
  score: number;
}

export interface DijiangPlanResult {
  rooms: DijiangRoomPlan[];
  /** Global average Mood Regen %/hr across the 24h Control Nexus schedule (base 12%/hr) */
  avgNexusMoodRegenPctPerHr: number;
  /** Global Mood Regen bonus % over base 12%/hr */
  avgNexusMoodRegenBonusPct: number;
  /** Hours for an operator to recover from 0% to 100% mood at average Control Nexus regen */
  fullRecoveryHours: number;
  /** Total operator slots assigned across Shift A + Shift B */
  assignedTotalCount: number;
  /** Total Shift A + Shift B capacity across built rooms */
  capacityTotalCount: number;
  /** Available stationable operators in the pool */
  availableOperatorCount: number;
  /** Unused bench stationable operator IDs */
  benchOperatorIds: string[];
  /** Average 24h effective production efficiency across active MFG + Growth cabins */
  avgProductionEfficiencyPct: number;
  /** Total MFG 24h effective output sum (MFG #1 + MFG #2) */
  totalMfgEfficiencyPct: number;
  /** Growth 24h effective output */
  growthEfficiencyPct: number;
  /** Reception 24h effective clue speed */
  receptionEfficiencyPct: number;
  /** Top cheap/high-impact Dijiang skill-tree nodes worth unlocking next */
  unlockRecommendations: DijiangUnlockRecommendation[];
  elapsedMs: number;
}

export function levelToBreakStage(level: number): number {
  if (level >= 80) return 4;
  if (level >= 60) return 3;
  if (level >= 40) return 2;
  if (level >= 20) return 1;
  return 0;
}

export function getRoomMaxSlots(roomType: DijiangRoomType, level: number): number {
  if (level <= 0) return 0;
  const arr = BASE_DATA.roomSlots[roomType];
  if (!arr || arr.length === 0) return 0;
  return arr[Math.min(arr.length - 1, Math.max(0, Math.floor(level) - 1))] ?? 1;
}

export function getBaseMoodDropPctPerHr(): number {
  const { maxMood, baseMoodDropPerMin } = BASE_DATA.constants;
  return (baseMoodDropPerMin * 60) / (maxMood / 100); // 7.2%/hr
}

export function getBaseMoodRegenPctPerHr(): number {
  const { maxMood, baseMoodRegenPerMin } = BASE_DATA.constants;
  return (baseMoodRegenPerMin * 60) / (maxMood / 100); // 12.0%/hr
}

export function formatHoursMinutes(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0h 00m';
  const totalMin = Math.floor(hours * 60 + 1e-6);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function formatHourClock(h: number): string {
  const clamped = Math.max(0, Math.min(24, Math.round(h)));
  return `${String(clamped).padStart(2, '0')}:00`;
}

export function getOperatorBreakStage(
  opId: string,
  operatorInvestments: Record<string, OperatorInvestment>,
  hasAnySyncedInvestment: boolean
): { level: number; breakStage: number } {
  const inv = operatorInvestments[opId];
  if (inv) {
    const lv = inv.level ?? 1;
    const promo = inv.promotion !== undefined ? inv.promotion : levelToBreakStage(lv);
    return { level: lv, breakStage: Math.max(0, Math.min(4, promo)) };
  }
  if (hasAnySyncedInvestment) {
    return { level: 1, breakStage: 0 };
  }
  return { level: 90, breakStage: 4 };
}

export function getOperatorActiveShipSkills(
  opId: string,
  settings: DijiangSettings,
  operatorInvestments: Record<string, OperatorInvestment>,
  hasAnySyncedInvestment: boolean
): ActiveShipSkillInfo[] {
  const slots = BASE_DATA.operatorShipSkills[opId];
  if (!slots || slots.length === 0) return [];

  const { breakStage } = getOperatorBreakStage(
    opId,
    operatorInvestments,
    hasAnySyncedInvestment
  );
  const syncedNodes = operatorInvestments[opId]?.dijiangSkillNodes;

  return slots.map((slot) => {
    const tiers = slot.tiers;
    const maxTier = tiers[tiers.length - 1];
    let unlockedLevel = 0;

    if (settings.skillUnlockMode === 'max_e4') {
      unlockedLevel = 2;
    } else if (settings.skillUnlockMode === 'custom_nodes') {
      const custom = settings.customNodeUnlocks[opId];
      if (custom && custom[slot.slotIndex] !== undefined) {
        unlockedLevel = Math.max(0, Math.min(2, custom[slot.slotIndex]));
      } else if (syncedNodes && syncedNodes[slot.slotIndex] !== undefined) {
        unlockedLevel = Math.max(0, Math.min(2, syncedNodes[slot.slotIndex]));
      } else {
        // Default custom_nodes to current promotion level until customized
        for (const t of tiers) {
          if (breakStage >= t.breakStage) unlockedLevel = Math.max(unlockedLevel, t.level);
        }
      }
    } else {
      // by_level (SYNCED / LV): honor exact synced skill-tree nodes when imported from Enka/SKPORT
      if (syncedNodes && syncedNodes[slot.slotIndex] !== undefined) {
        unlockedLevel = Math.max(0, Math.min(2, syncedNodes[slot.slotIndex]));
      } else {
        for (const t of tiers) {
          if (breakStage >= t.breakStage) unlockedLevel = Math.max(unlockedLevel, t.level);
        }
      }
    }

    const activeTier =
      unlockedLevel > 0
        ? tiers.find((t) => t.level === unlockedLevel) ?? tiers[0] ?? null
        : null;
    const nextTier = tiers.find((t) => t.level === unlockedLevel + 1) ?? null;

    return {
      slotIndex: slot.slotIndex,
      activeTier,
      nextTier,
      maxTier,
    };
  });
}

function getTargetEffectKind(
  roomId: DijiangRoomId,
  settings: DijiangSettings
): {
  roomType: DijiangRoomType;
  primaryEffect: DijiangSkillTierRaw['effectKind'];
  targetClueIndex?: number;
  label: string;
  targetLabel: string;
} {
  if (roomId === 'control_nexus') {
    return {
      roomType: 'control_nexus',
      primaryEffect: 'mood_regen',
      label: 'Control Nexus',
      targetLabel: 'Mood Regen & Trust',
    };
  }
  if (roomId === 'mfg_1' || roomId === 'mfg_2') {
    const tgt: MfgTarget = roomId === 'mfg_1' ? settings.mfg1Target : settings.mfg2Target;
    return {
      roomType: 'mfg',
      primaryEffect: tgt === 'op_exp' ? 'mfg_op_exp' : 'mfg_wpn_exp',
      label: roomId === 'mfg_1' ? 'MFG Cabin #1' : 'MFG Cabin #2',
      targetLabel: tgt === 'op_exp' ? 'Operator EXP' : 'Weapon EXP',
    };
  }
  if (roomId === 'growth') {
    const tgt: GrowthTarget = settings.growthTarget;
    const primaryEffect =
      tgt === 'fungi'
        ? 'grow_fungi'
        : tgt === 'plants'
          ? 'grow_plants'
          : 'grow_minerals';
    const targetLabel =
      tgt === 'fungi'
        ? 'Fungi (Op Promo)'
        : tgt === 'plants'
          ? 'Vitros / Plants (Skills)'
          : 'Rare Minerals (Wpn Promo)';
    return {
      roomType: 'growth',
      primaryEffect,
      label: 'Growth Chamber',
      targetLabel,
    };
  }
  const rTgt: ReceptionTarget = settings.receptionTarget;
  if (rTgt === 'speed') {
    return {
      roomType: 'reception',
      primaryEffect: 'clue_speed',
      label: 'Reception Room',
      targetLabel: 'Fast Clue Speed',
    };
  }
  const clueIdx = Number(rTgt.replace('clue_', '')) || 1;
  const clueInfo = BASE_DATA.clues.find((c) => c.index === clueIdx);
  return {
    roomType: 'reception',
    primaryEffect: 'clue_rate_up',
    targetClueIndex: clueIdx,
    label: 'Reception Room',
    targetLabel: `Clue ${clueIdx}: ${clueInfo?.name ?? ''}`.trim(),
  };
}

function getRoomWeights(preset: DijiangPriorityPreset): Record<DijiangRoomId, number> {
  switch (preset) {
    case 'mfg':
      return {
        control_nexus: 0.9,
        mfg_1: 1.65,
        mfg_2: 1.65,
        growth: 0.75,
        reception: 0.45,
      };
    case 'growth':
      return {
        control_nexus: 0.9,
        mfg_1: 0.9,
        mfg_2: 0.85,
        growth: 2.1,
        reception: 0.45,
      };
    case 'clues':
      return {
        control_nexus: 0.9,
        mfg_1: 0.85,
        mfg_2: 0.8,
        growth: 0.8,
        reception: 2.1,
      };
    case 'balanced':
    default:
      return {
        control_nexus: 0.9,
        mfg_1: 1.1,
        mfg_2: 1.05,
        growth: 1.15,
        reception: 0.75,
      };
  }
}

interface PrecomputedOp {
  id: string;
  name: string;
  rarity: number;
  level: number;
  breakStage: number;
  hasSyncedNodes: boolean;
  activeSkills: DijiangSkillTierRaw[];
  slots: ActiveShipSkillInfo[];
}

function evaluateShift(
  roomId: DijiangRoomId,
  opIds: string[],
  opMap: Map<string, PrecomputedOp>,
  settings: DijiangSettings,
  trustSet: Set<string>
): DijiangShiftStats {
  const meta = getTargetEffectKind(roomId, settings);
  const {
    baseMfgRate,
    opMfgRateBonus,
    baseGrowRate,
    opGrowRateBonus,
    baseClueRate,
    opClueRateBonus,
  } = BASE_DATA.constants;
  const baseDrop = getBaseMoodDropPctPerHr();

  let skillBonusFrac = 0;
  let moodDropReduction = 0;
  let moodRegenBonus = 0;
  let bestClueRateUp = 0;
  let bestClueIdx: number | undefined;
  const trustLockedIds: string[] = [];

  const operatorDetails: DijiangShiftStats['operatorDetails'] = [];

  for (const id of opIds) {
    const op = opMap.get(id);
    if (!op) continue;
    const isTrustLocked = roomId === 'control_nexus' && trustSet.has(id);
    if (isTrustLocked) trustLockedIds.push(id);

    let matchingSkill: DijiangSkillTierRaw | null = null;
    for (const sk of op.activeSkills) {
      if (sk.roomType !== meta.roomType) continue;
      if (sk.effectKind === 'mood_regen' && roomId === 'control_nexus') {
        moodRegenBonus += sk.value;
        matchingSkill = sk;
      } else if (sk.effectKind === 'mood_drop') {
        moodDropReduction += sk.value;
        if (!matchingSkill) matchingSkill = sk;
      } else if (
        (meta.roomType === 'mfg' || meta.roomType === 'growth') &&
        sk.effectKind === meta.primaryEffect
      ) {
        skillBonusFrac += sk.value;
        matchingSkill = sk;
      } else if (meta.roomType === 'reception') {
        if (sk.effectKind === 'clue_speed') {
          skillBonusFrac += sk.value;
          matchingSkill = sk;
        } else if (
          sk.effectKind === 'clue_rate_up' &&
          meta.targetClueIndex !== undefined &&
          sk.clueIndex === meta.targetClueIndex
        ) {
          if (sk.value > bestClueRateUp) {
            bestClueRateUp = sk.value;
            bestClueIdx = sk.clueIndex;
          }
          if (!matchingSkill || matchingSkill.effectKind !== 'clue_speed') {
            matchingSkill = sk;
          }
        }
      }
    }

    operatorDetails.push({
      operatorId: op.id,
      name: op.name,
      rarity: op.rarity,
      level: op.level,
      breakStage: op.breakStage,
      isTrustLocked,
      hasSyncedNodes: op.hasSyncedNodes,
      matchingSkill,
      allActiveSkills: op.activeSkills,
    });
  }

  moodDropReduction = Math.min(0.9, Math.max(0, moodDropReduction));
  const moodDropPctPerHr = baseDrop * (1 - moodDropReduction);
  const maxWorkHours = 100 / Math.max(0.5, moodDropPctPerHr);

  let efficiencyPct = 0;
  if (meta.roomType === 'control_nexus') {
    efficiencyPct = Math.round((100 + moodRegenBonus * 100) * 10) / 10;
  } else if (meta.roomType === 'mfg') {
    efficiencyPct =
      Math.round((baseMfgRate + opIds.length * opMfgRateBonus + skillBonusFrac * 100) * 10) /
      10;
  } else if (meta.roomType === 'growth') {
    efficiencyPct =
      Math.round((baseGrowRate + opIds.length * opGrowRateBonus + skillBonusFrac * 100) * 10) /
      10;
  } else {
    // Reception Room: base 0 + 40% per op + clue_speed% (+ targeted clue rate-up valued separately)
    efficiencyPct =
      Math.round((baseClueRate + opIds.length * opClueRateBonus + skillBonusFrac * 100) * 10) /
      10;
  }

  return {
    operatorIds: [...opIds],
    efficiencyPct,
    skillBonusPct: Math.round(skillBonusFrac * 1000) / 10,
    moodDropReduction: Math.round(moodDropReduction * 10000) / 10000,
    moodDropPctPerHr: Math.round(moodDropPctPerHr * 100) / 100,
    maxWorkHours: Math.round(maxWorkHours * 100) / 100,
    moodRegenBonus: Math.round(moodRegenBonus * 10000) / 10000,
    clueRateUpPct: Math.round(bestClueRateUp * 1000) / 10,
    clueRateUpIndex: bestClueIdx,
    trustLockedIds,
    operatorDetails,
  };
}

function solveRoomSchedule(
  roomId: DijiangRoomId,
  shiftA: DijiangShiftStats,
  shiftB: DijiangShiftStats,
  avgNexusRegenPctPerHr: number,
  shiftMode: DijiangSettings['shiftMode']
): {
  shiftAHours: number;
  shiftBHours: number;
  isSustainable24h: boolean;
  effective24hEfficiencyPct: number;
  shiftAEndMoodPct: number;
  shiftBEndMoodPct: number;
  scheduleNote: string;
} {
  const hasA = shiftA.operatorIds.length > 0;
  const hasB = shiftB.operatorIds.length > 0;
  const baseEmptyEff =
    roomId === 'control_nexus'
      ? 100
      : roomId === 'reception'
        ? BASE_DATA.constants.baseClueRate
        : BASE_DATA.constants.baseMfgRate;

  if (!hasA) {
    return {
      shiftAHours: 0,
      shiftBHours: 24,
      isSustainable24h: true,
      effective24hEfficiencyPct: baseEmptyEff,
      shiftAEndMoodPct: 100,
      shiftBEndMoodPct: 100,
      scheduleNote: 'No operators assigned.',
    };
  }

  if (shiftMode === 'single_shift_peak') {
    const workH = Math.min(24, Math.floor(shiftA.maxWorkHours));
    return {
      shiftAHours: workH,
      shiftBHours: 24 - workH,
      isSustainable24h: false,
      effective24hEfficiencyPct: shiftA.efficiencyPct,
      shiftAEndMoodPct: Math.max(
        0,
        Math.round((100 - workH * shiftA.moodDropPctPerHr) * 10) / 10
      ),
      shiftBEndMoodPct: 100,
      scheduleNote: `Peak Shift A runs ${formatHoursMinutes(shiftA.maxWorkHours)} before manual rest.`,
    };
  }

  // Evaluate every integer hour split hA in 1..23 (or 24 if sustainable, never possible with drain > 0)
  const dropA = shiftA.moodDropPctPerHr;
  const dropB = hasB ? shiftB.moodDropPctPerHr : 0;
  const effA = shiftA.efficiencyPct;
  const effB = hasB ? shiftB.efficiencyPct : baseEmptyEff;

  // For reception clue-hunting, add weighted value for matching clue rate-up when choosing split
  const valA = effA + shiftA.clueRateUpPct * 4;
  const valB = effB + (hasB ? shiftB.clueRateUpPct * 4 : 0);

  let bestH = 12;
  let bestObj = -1;
  let bestSustainable = false;

  for (let hA = 1; hA <= 23; hA++) {
    const hB = 24 - hA;
    const drainA = hA * dropA;
    const recA = hB * avgNexusRegenPctPerHr;
    const okA = drainA <= 100 + 1e-6 && recA + 1e-6 >= drainA;

    const drainB = hasB ? hB * dropB : 0;
    const recB = hasB ? hA * avgNexusRegenPctPerHr : 100;
    const okB = !hasB || (drainB <= 100 + 1e-6 && recB + 1e-6 >= drainB);

    const sustainable = okA && okB;
    if (!sustainable) continue;

    // Tiny comfort tie-breaker toward 12h when Shift A and Shift B are identical
    const avgVal = (hA * valA + hB * valB) / 24 - Math.abs(hA - 12) * 0.001;
    if (!bestSustainable || avgVal > bestObj) {
      bestSustainable = true;
      bestObj = avgVal;
      bestH = hA;
    }
  }

  if (bestSustainable) {
    const hA = bestH;
    const hB = 24 - hA;
    const effective24hEfficiencyPct =
      Math.round(((hA * effA + hB * effB) / 24) * 10) / 10;
    const shiftAEndMoodPct = Math.max(0, Math.round((100 - hA * dropA) * 10) / 10);
    const shiftBEndMoodPct = hasB
      ? Math.max(0, Math.round((100 - hB * dropB) * 10) / 10)
      : 100;
    const scheduleNote = !hasB
      ? `Shift A works ${hA}h then rests ${hB}h (empty Shift B; add bench ops to cover rest window).`
      : hA === 12
        ? '12h / 12h sustainable 24/7 loop — full recovery every cycle.'
        : `Asymmetric ${hA}h / ${hB}h loop — keeps stronger Shift A active ${hA}h/day with full mood recovery.`;

    return {
      shiftAHours: hA,
      shiftBHours: hB,
      isSustainable24h: true,
      effective24hEfficiencyPct,
      shiftAEndMoodPct,
      shiftBEndMoodPct,
      scheduleNote,
    };
  }

  // Fallback if no integer split is sustainable (should be unreachable with base regen >= 12%/hr & drop <= 7.2%/hr,
  // since 12h*7.2% = 86.4% <= 100% and 12h*12% = 144% >= 86.4%!)
  const hA = 12;
  const hB = 12;
  return {
    shiftAHours: hA,
    shiftBHours: hB,
    isSustainable24h: false,
    effective24hEfficiencyPct: Math.round(((hA * effA + hB * effB) / 24) * 10) / 10,
    shiftAEndMoodPct: Math.max(0, Math.round((100 - hA * dropA) * 10) / 10),
    shiftBEndMoodPct: hasB ? Math.max(0, Math.round((100 - hB * dropB) * 10) / 10) : 100,
    scheduleNote: '12h / 12h fallback schedule.',
  };
}

interface ShipState {
  // 10 buckets: roomId -> { A: string[], B: string[] }
  slots: Record<DijiangRoomId, { A: string[]; B: string[] }>;
}

function scoreShipState(
  state: ShipState,
  opMap: Map<string, PrecomputedOp>,
  settings: DijiangSettings,
  trustSet: Set<string>,
  roomWeights: Record<DijiangRoomId, number>
): number {
  const baseRegen = getBaseMoodRegenPctPerHr();

  // 1. Evaluate Control Nexus first to get 24h average Mood Regen rate
  const nxA = evaluateShift('control_nexus', state.slots.control_nexus.A, opMap, settings, trustSet);
  const nxB = evaluateShift('control_nexus', state.slots.control_nexus.B, opMap, settings, trustSet);
  const nxBonusA = nxA.moodRegenBonus;
  const nxBonusB = settings.shiftMode === 'two_shift_24h' ? nxB.moodRegenBonus : nxA.moodRegenBonus;
  // Estimate nexus average regen using quick 2-pass fixpoint
  let avgRegen = baseRegen * (1 + (nxBonusA + nxBonusB) / 2);
  const nxSched = solveRoomSchedule('control_nexus', nxA, nxB, avgRegen, settings.shiftMode);
  avgRegen =
    baseRegen *
    (1 +
      (nxSched.shiftAHours * nxBonusA + nxSched.shiftBHours * nxBonusB) / 24);

  // 2. Score every built room
  let totalScore = 0;

  // Control Nexus direct value: global Mood Regen speeds recovery across all 4 cabins,
  // plus passive Trust farming value for keeping Control Nexus Shift A staffed.
  const nexusStaffedA = Math.min(3, state.slots.control_nexus.A.length);
  totalScore +=
    (avgRegen / baseRegen - 1) * 100 * roomWeights.control_nexus * 2.4 +
    nexusStaffedA * 22 * roomWeights.control_nexus;

  for (const rid of ALL_ROOM_IDS) {
    if (rid === 'control_nexus') continue;
    const lv = settings.roomLevels[rid];
    if (lv <= 0) continue;
    const sA = evaluateShift(rid, state.slots[rid].A, opMap, settings, trustSet);
    const sB = evaluateShift(rid, state.slots[rid].B, opMap, settings, trustSet);
    const sched = solveRoomSchedule(rid, sA, sB, avgRegen, settings.shiftMode);

    let roomValue = sched.effective24hEfficiencyPct;
    if (rid === 'reception' && settings.receptionTarget !== 'speed') {
      // Strongly reward matching target Clue #1..7 rate-up!
      const avgClueRateUp =
        settings.shiftMode === 'single_shift_peak'
          ? sA.clueRateUpPct
          : (sched.shiftAHours * sA.clueRateUpPct + sched.shiftBHours * sB.clueRateUpPct) / 24;
      roomValue += avgClueRateUp * 6;
    }

    // Small preference for keeping Shift A stronger than Shift B (tidy UI + cleaner asymmetric schedule)
    if (sA.efficiencyPct >= sB.efficiencyPct) {
      roomValue += 0.05;
    }

    totalScore += roomValue * roomWeights[rid];
  }

  return totalScore;
}

function opRoomAffinity(
  op: PrecomputedOp,
  roomId: DijiangRoomId,
  settings: DijiangSettings
): number {
  const meta = getTargetEffectKind(roomId, settings);
  let score = 0;
  for (const sk of op.activeSkills) {
    if (sk.roomType !== meta.roomType) continue;
    if (sk.effectKind === 'mood_regen' && roomId === 'control_nexus') {
      score += sk.value * 120;
    } else if (sk.effectKind === 'mood_drop') {
      score += sk.value * 45;
    } else if (
      (meta.roomType === 'mfg' || meta.roomType === 'growth') &&
      sk.effectKind === meta.primaryEffect
    ) {
      score += sk.value * 160;
    } else if (meta.roomType === 'reception') {
      if (sk.effectKind === 'clue_speed') score += sk.value * 140;
      else if (
        sk.effectKind === 'clue_rate_up' &&
        meta.targetClueIndex !== undefined &&
        sk.clueIndex === meta.targetClueIndex
      ) {
        score += sk.value * 500;
      }
    }
  }
  return score;
}

export function optimizeDijiang(
  settings: DijiangSettings,
  ownedOperators: string[],
  operatorInvestments: Record<string, OperatorInvestment>
): DijiangPlanResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const hasAnySyncedInvestment = Object.keys(operatorInvestments).length > 0;

  // Pool of stationable operators (all 35 non-Endmin ops that have ship skills)
  const ownedSet = new Set(ownedOperators);
  const poolOps: PrecomputedOp[] = [];
  const opMap = new Map<string, PrecomputedOp>();

  for (const op of GAME_DATA.operators) {
    if (!BASE_DATA.operatorShipSkills[op.id]) continue; // Excludes Endministrator
    if (settings.ownedOnly && !ownedSet.has(op.id)) continue;
    const { level, breakStage } = getOperatorBreakStage(
      op.id,
      operatorInvestments,
      hasAnySyncedInvestment
    );
    const slots = getOperatorActiveShipSkills(
      op.id,
      settings,
      operatorInvestments,
      hasAnySyncedInvestment
    );
    const activeSkills = slots
      .map((s) => s.activeTier)
      .filter((t): t is DijiangSkillTierRaw => t !== null);
    const pre: PrecomputedOp = {
      id: op.id,
      name: op.name,
      rarity: op.rarity,
      level,
      breakStage,
      hasSyncedNodes: Boolean(operatorInvestments[op.id]?.dijiangSkillNodes),
      activeSkills,
      slots,
    };
    poolOps.push(pre);
    opMap.set(op.id, pre);
  }

  const capacities: Record<DijiangRoomId, number> = {
    control_nexus: getRoomMaxSlots('control_nexus', settings.roomLevels.control_nexus),
    mfg_1: getRoomMaxSlots('mfg', settings.roomLevels.mfg_1),
    mfg_2: getRoomMaxSlots('mfg', settings.roomLevels.mfg_2),
    growth: getRoomMaxSlots('growth', settings.roomLevels.growth),
    reception: getRoomMaxSlots('reception', settings.roomLevels.reception),
  };

  // Validate Trust-locked operators (must be in pool, capped at 2 * nexusCap or nexusCap in single-shift)
  const maxTrustSlots =
    settings.shiftMode === 'two_shift_24h'
      ? capacities.control_nexus * 2
      : capacities.control_nexus;
  const trustIds = settings.trustOperatorIds
    .filter((id, idx, arr) => opMap.has(id) && arr.indexOf(id) === idx)
    .slice(0, maxTrustSlots);
  const trustSet = new Set(trustIds);

  const state: ShipState = {
    slots: {
      control_nexus: { A: [], B: [] },
      mfg_1: { A: [], B: [] },
      mfg_2: { A: [], B: [] },
      growth: { A: [], B: [] },
      reception: { A: [], B: [] },
    },
  };

  const assigned = new Set<string>();

  // 1. Place Trust-locked operators into Control Nexus (fill Shift A first for max Trust hours/day, then Shift B for ops 4–6)
  for (let i = 0; i < trustIds.length; i++) {
    const id = trustIds[i];
    if (state.slots.control_nexus.A.length < capacities.control_nexus) {
      state.slots.control_nexus.A.push(id);
    } else if (
      settings.shiftMode === 'two_shift_24h' &&
      state.slots.control_nexus.B.length < capacities.control_nexus
    ) {
      state.slots.control_nexus.B.push(id);
    }
    assigned.add(id);
  }

  const roomWeights = getRoomWeights(settings.priorityPreset);

  // 2. Greedy initial placement ordered by priority-weighted marginal room affinity
  // Pass A: Fill Shift A across production rooms + remaining Control Nexus slots
  const shiftList: Array<{ roomId: DijiangRoomId; shift: 'A' | 'B' }> = [];
  const orderedRooms = [...ALL_ROOM_IDS].sort((a, b) => roomWeights[b] - roomWeights[a]);
  for (const rid of orderedRooms) {
    if (capacities[rid] > 0) shiftList.push({ roomId: rid, shift: 'A' });
  }
  if (settings.shiftMode === 'two_shift_24h') {
    for (const rid of orderedRooms) {
      if (capacities[rid] > 0) shiftList.push({ roomId: rid, shift: 'B' });
    }
  }

  // Greedily fill Shift A first (best affinity first), then Shift B
  for (const passShift of settings.shiftMode === 'two_shift_24h' ? (['A', 'B'] as const) : (['A'] as const)) {
    let placedAny = true;
    while (placedAny) {
      placedAny = false;
      let bestChoice: { opId: string; roomId: DijiangRoomId; delta: number } | null = null;
      const baseScore = scoreShipState(state, opMap, settings, trustSet, roomWeights);

      for (const rid of orderedRooms) {
        if (state.slots[rid][passShift].length >= capacities[rid]) continue;
        for (const op of poolOps) {
          if (assigned.has(op.id)) continue;
          state.slots[rid][passShift].push(op.id);
          const nextScore = scoreShipState(state, opMap, settings, trustSet, roomWeights);
          state.slots[rid][passShift].pop();
          const delta = nextScore - baseScore + opRoomAffinity(op, rid, settings) * 1e-4;
          if (!bestChoice || delta > bestChoice.delta) {
            bestChoice = { opId: op.id, roomId: rid, delta };
          }
        }
      }

      if (bestChoice) {
        state.slots[bestChoice.roomId][passShift].push(bestChoice.opId);
        assigned.add(bestChoice.opId);
        placedAny = true;
      }
    }
  }

  // 3. Exact 2-opt local search (swaps between any 2 buckets, moves to non-full buckets, bench swaps)
  const buckets: Array<{ roomId: DijiangRoomId; shift: 'A' | 'B' }> = [];
  for (const rid of ALL_ROOM_IDS) {
    if (capacities[rid] <= 0) continue;
    buckets.push({ roomId: rid, shift: 'A' });
    if (settings.shiftMode === 'two_shift_24h') {
      buckets.push({ roomId: rid, shift: 'B' });
    }
  }

  let currentScore = scoreShipState(state, opMap, settings, trustSet, roomWeights);
  const canMoveOp = (opId: string, targetRoom: DijiangRoomId) =>
    !trustSet.has(opId) || targetRoom === 'control_nexus';

  for (let iter = 0; iter < 40; iter++) {
    let improved = false;

    // 3a. Pairwise swaps across all assigned operators
    for (let b1 = 0; b1 < buckets.length; b1++) {
      const k1 = buckets[b1];
      const arr1 = state.slots[k1.roomId][k1.shift];
      for (let i = 0; i < arr1.length; i++) {
        const op1 = arr1[i];
        for (let b2 = b1 + 1; b2 < buckets.length; b2++) {
          const k2 = buckets[b2];
          const arr2 = state.slots[k2.roomId][k2.shift];
          if (!canMoveOp(op1, k2.roomId)) continue;
          for (let j = 0; j < arr2.length; j++) {
            const op2 = arr2[j];
            if (!canMoveOp(op2, k1.roomId)) continue;

            arr1[i] = op2;
            arr2[j] = op1;
            const s = scoreShipState(state, opMap, settings, trustSet, roomWeights);
            if (s > currentScore + 1e-6) {
              currentScore = s;
              improved = true;
              break;
            } else {
              arr1[i] = op1;
              arr2[j] = op2;
            }
          }
          if (improved) break;
        }
        if (improved) break;
      }
      if (improved) break;
    }
    if (improved) continue;

    // 3b. Move an operator from one bucket to any non-full bucket
    for (let b1 = 0; b1 < buckets.length; b1++) {
      const k1 = buckets[b1];
      const arr1 = state.slots[k1.roomId][k1.shift];
      for (let i = 0; i < arr1.length; i++) {
        const op1 = arr1[i];
        for (let b2 = 0; b2 < buckets.length; b2++) {
          if (b1 === b2) continue;
          const k2 = buckets[b2];
          const arr2 = state.slots[k2.roomId][k2.shift];
          if (arr2.length >= capacities[k2.roomId]) continue;
          if (!canMoveOp(op1, k2.roomId)) continue;

          arr1.splice(i, 1);
          arr2.push(op1);
          const s = scoreShipState(state, opMap, settings, trustSet, roomWeights);
          if (s > currentScore + 1e-6) {
            currentScore = s;
            improved = true;
            break;
          } else {
            arr2.pop();
            arr1.splice(i, 0, op1);
          }
        }
        if (improved) break;
      }
      if (improved) break;
    }
    if (improved) continue;

    // 3c. Swap an assigned operator with an unassigned bench operator
    const benchNow = poolOps.filter((o) => !assigned.has(o.id));
    if (benchNow.length > 0) {
      for (let b1 = 0; b1 < buckets.length; b1++) {
        const k1 = buckets[b1];
        const arr1 = state.slots[k1.roomId][k1.shift];
        for (let i = 0; i < arr1.length; i++) {
          const op1 = arr1[i];
          if (trustSet.has(op1)) continue; // Never bench a Trust-locked operator
          for (const benchOp of benchNow) {
            arr1[i] = benchOp.id;
            const s = scoreShipState(state, opMap, settings, trustSet, roomWeights);
            if (s > currentScore + 1e-6) {
              assigned.delete(op1);
              assigned.add(benchOp.id);
              currentScore = s;
              improved = true;
              break;
            } else {
              arr1[i] = op1;
            }
          }
          if (improved) break;
        }
        if (improved) break;
      }
    }

    if (!improved) break;
  }

  // 4. Canonicalize Shift A vs Shift B ordering per room (stronger shift in Shift A,
  //    except Control Nexus keeps whichever shift has more Trust-locked operators in Shift A for max Trust hours/day)
  if (settings.shiftMode === 'two_shift_24h') {
    for (const rid of ALL_ROOM_IDS) {
      if (capacities[rid] <= 0) continue;
      const sA = evaluateShift(rid, state.slots[rid].A, opMap, settings, trustSet);
      const sB = evaluateShift(rid, state.slots[rid].B, opMap, settings, trustSet);
      if (rid === 'control_nexus' && sA.trustLockedIds.length !== sB.trustLockedIds.length) {
        if (sB.trustLockedIds.length > sA.trustLockedIds.length) {
          const tmp = state.slots[rid].A;
          state.slots[rid].A = state.slots[rid].B;
          state.slots[rid].B = tmp;
        }
        continue;
      }
      const scoreA = sA.efficiencyPct + sA.clueRateUpPct * 4;
      const scoreB = sB.efficiencyPct + sB.clueRateUpPct * 4;
      if (scoreB > scoreA + 1e-6) {
        const tmp = state.slots[rid].A;
        state.slots[rid].A = state.slots[rid].B;
        state.slots[rid].B = tmp;
      }
    }
  }

  // 5. Final exact evaluation of Control Nexus + all rooms
  const baseRegen = getBaseMoodRegenPctPerHr();
  const finalNxA = evaluateShift('control_nexus', state.slots.control_nexus.A, opMap, settings, trustSet);
  const finalNxB = evaluateShift('control_nexus', state.slots.control_nexus.B, opMap, settings, trustSet);
  let avgRegen =
    baseRegen *
    (1 +
      (finalNxA.moodRegenBonus +
        (settings.shiftMode === 'two_shift_24h'
          ? finalNxB.moodRegenBonus
          : finalNxA.moodRegenBonus)) /
        2);
  const nxSched = solveRoomSchedule('control_nexus', finalNxA, finalNxB, avgRegen, settings.shiftMode);
  avgRegen =
    baseRegen *
    (1 +
      (nxSched.shiftAHours * finalNxA.moodRegenBonus +
        nxSched.shiftBHours *
          (settings.shiftMode === 'two_shift_24h'
            ? finalNxB.moodRegenBonus
            : finalNxA.moodRegenBonus)) /
        24);

  const rooms: DijiangRoomPlan[] = [];
  let assignedTotalCount = 0;
  let capacityTotalCount = 0;

  for (const rid of ALL_ROOM_IDS) {
    const lv = settings.roomLevels[rid];
    const maxSlots = capacities[rid];
    const meta = getTargetEffectKind(rid, settings);
    const sA =
      rid === 'control_nexus'
        ? finalNxA
        : evaluateShift(rid, state.slots[rid].A, opMap, settings, trustSet);
    const sB =
      rid === 'control_nexus'
        ? finalNxB
        : evaluateShift(rid, state.slots[rid].B, opMap, settings, trustSet);

    const sched =
      rid === 'control_nexus'
        ? solveRoomSchedule(rid, sA, sB, avgRegen, settings.shiftMode)
        : solveRoomSchedule(rid, sA, sB, avgRegen, settings.shiftMode);

    assignedTotalCount += sA.operatorIds.length + sB.operatorIds.length;
    capacityTotalCount +=
      maxSlots * (settings.shiftMode === 'two_shift_24h' ? 2 : 1);

    rooms.push({
      roomId: rid,
      roomType: meta.roomType,
      label: meta.label,
      level: lv,
      maxSlots,
      targetLabel: meta.targetLabel,
      shiftA: sA,
      shiftB: sB,
      shiftAHours: sched.shiftAHours,
      shiftBHours: sched.shiftBHours,
      shiftAWindow: `00:00–${formatHourClock(sched.shiftAHours)}`,
      shiftBWindow: `${formatHourClock(sched.shiftAHours)}–24:00`,
      isSustainable24h: sched.isSustainable24h,
      scheduleNote: sched.scheduleNote,
      effective24hEfficiencyPct: sched.effective24hEfficiencyPct,
      shiftAEndMoodPct: sched.shiftAEndMoodPct,
      shiftBEndMoodPct: sched.shiftBEndMoodPct,
    });
  }

  // 6. Compute "Best Cheap Skill-Tree Unlocks" ROI recommendations
  const unlockRecommendations: DijiangUnlockRecommendation[] = [];
  if (settings.skillUnlockMode !== 'max_e4') {
    for (const op of poolOps) {
      for (const slot of op.slots) {
        const next = slot.nextTier;
        if (!next) continue;
        // Check if this skill directly matches one of the player's active room targets
        let matchesActiveTarget = false;
        let roomLabel = 'Control Nexus';
        let score = 0;

        if (next.roomType === 'control_nexus') {
          matchesActiveTarget = true;
          roomLabel = 'Control Nexus';
          score = next.value * 100 * 1.1;
        } else if (next.roomType === 'mfg') {
          const want1 = settings.roomLevels.mfg_1 > 0 && (settings.mfg1Target === 'op_exp' ? 'mfg_op_exp' : 'mfg_wpn_exp');
          const want2 = settings.roomLevels.mfg_2 > 0 && (settings.mfg2Target === 'op_exp' ? 'mfg_op_exp' : 'mfg_wpn_exp');
          if (next.effectKind === want1 || next.effectKind === want2) {
            matchesActiveTarget = true;
            roomLabel = next.effectKind === 'mfg_op_exp' ? 'MFG (Op EXP)' : 'MFG (Wpn EXP)';
            score = next.value * 100 * 1.3;
          } else if (next.effectKind === 'mood_drop') {
            matchesActiveTarget = true;
            roomLabel = 'MFG Cabin';
            score = next.value * 100 * 0.7;
          }
        } else if (next.roomType === 'growth' && settings.roomLevels.growth > 0) {
          const wantG =
            settings.growthTarget === 'fungi'
              ? 'grow_fungi'
              : settings.growthTarget === 'plants'
                ? 'grow_plants'
                : 'grow_minerals';
          if (next.effectKind === wantG) {
            matchesActiveTarget = true;
            roomLabel = 'Growth Chamber';
            score = next.value * 100 * 1.3;
          } else if (next.effectKind === 'mood_drop') {
            matchesActiveTarget = true;
            roomLabel = 'Growth Chamber';
            score = next.value * 100 * 0.65;
          }
        } else if (next.roomType === 'reception' && settings.roomLevels.reception > 0) {
          if (next.effectKind === 'clue_speed') {
            matchesActiveTarget = true;
            roomLabel = 'Reception Room';
            score = next.value * 100 * 0.9;
          } else if (
            next.effectKind === 'clue_rate_up' &&
            settings.receptionTarget === `clue_${next.clueIndex}`
          ) {
            matchesActiveTarget = true;
            roomLabel = `Reception (Clue ${next.clueIndex})`;
            score = next.value * 100 * 1.4;
          }
        }

        if (!matchesActiveTarget) continue;

        const needsPromotion = op.breakStage < next.breakStage;
        // Prefer skills the player can unlock IMMEDIATELY (already promoted) or low-tier E1/E2 unlocks
        const netDelta = next.value - (slot.activeTier?.value ?? 0);
        const adjustedScore =
          (score + netDelta * 80) * (needsPromotion ? 0.65 : 1.25) - next.breakStage * 1.5;

        unlockRecommendations.push({
          operatorId: op.id,
          operatorName: op.name,
          rarity: op.rarity,
          slotIndex: slot.slotIndex,
          tier: next,
          currentBreakStage: op.breakStage,
          needsPromotion,
          roomLabel,
          impactSummary: `${next.name} (${next.postfix} · E${next.breakStage}) — +${Math.round(next.value * 100)}%`,
          score: Math.round(adjustedScore * 10) / 10,
        });
      }
    }
    unlockRecommendations.sort((a, b) => b.score - a.score);
  }

  const mfg1 = rooms.find((r) => r.roomId === 'mfg_1');
  const mfg2 = rooms.find((r) => r.roomId === 'mfg_2');
  const growth = rooms.find((r) => r.roomId === 'growth');
  const reception = rooms.find((r) => r.roomId === 'reception');

  const prodRooms = [mfg1, mfg2, growth].filter(
    (r): r is DijiangRoomPlan => !!r && r.level > 0
  );
  const avgProductionEfficiencyPct =
    prodRooms.length > 0
      ? Math.round(
          (prodRooms.reduce((sum, r) => sum + r.effective24hEfficiencyPct, 0) /
            prodRooms.length) *
            10
        ) / 10
      : 0;

  const benchOperatorIds = poolOps
    .filter((o) => !assigned.has(o.id))
    .map((o) => o.id);

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    rooms,
    avgNexusMoodRegenPctPerHr: Math.round(avgRegen * 100) / 100,
    avgNexusMoodRegenBonusPct: Math.round(((avgRegen / baseRegen - 1) * 100) * 10) / 10,
    fullRecoveryHours: Math.round((100 / Math.max(1, avgRegen)) * 100) / 100,
    assignedTotalCount,
    capacityTotalCount,
    availableOperatorCount: poolOps.length,
    benchOperatorIds,
    avgProductionEfficiencyPct,
    totalMfgEfficiencyPct:
      Math.round(
        ((mfg1?.level ? mfg1.effective24hEfficiencyPct : 0) +
          (mfg2?.level ? mfg2.effective24hEfficiencyPct : 0)) *
          10
      ) / 10,
    growthEfficiencyPct: growth?.level ? growth.effective24hEfficiencyPct : 0,
    receptionEfficiencyPct: reception?.level ? reception.effective24hEfficiencyPct : 0,
    unlockRecommendations: unlockRecommendations.slice(0, 6),
    elapsedMs: Math.round((t1 - t0) * 100) / 100,
  };
}

export function getStationableOperatorMeta(opId: string) {
  const op = OPERATORS_BY_ID.get(opId);
  const slots = BASE_DATA.operatorShipSkills[opId] ?? [];
  return { op, slots };
}

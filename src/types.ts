export type Element = 'Physical' | 'Heat' | 'Electric' | 'Cryo' | 'Nature';
export type AttributeKey = 'str' | 'agi' | 'int' | 'wil';
export type WeaponType = 'Sword' | 'Arts Unit' | 'Great Sword' | 'Polearm' | 'Handcannon';
export type GearPart = 'body' | 'gloves' | 'kit';
export type Profession = 'Guard' | 'Defender' | 'Supporter' | 'Caster' | 'Vanguard' | 'Striker';

export interface OperatorStats {
  hp: number;
  atk: number;
  str: number;
  agi: number;
  int: number;
  wil: number;
  critRate: number;
  critDmg: number;
}

export interface SubSkillRaw {
  id: string;
  cd: number;
  cost: number;
  costType: number;
  bbLv9: Record<string, number>;
  bbLv12: Record<string, number>;
}

export interface SkillGroupRaw {
  name: string;
  desc: string;
  skills: SubSkillRaw[];
}

export interface TalentRaw {
  id: string;
  name: string;
  desc: string;
  bb: Record<string, number>;
}

export interface PotentialRaw {
  level: number;
  name: string;
  desc: string;
  bb: Record<string, number>;
}

export interface OperatorRaw {
  id: string;
  name: string;
  rarity: number;
  element: Element;
  profession: Profession;
  weaponType: WeaponType;
  mainAttr: AttributeKey;
  subAttr: AttributeKey;
  recommendedWeaponIds: string[];
  statsLv80: OperatorStats;
  statsLv90: OperatorStats;
  basicChain: {
    hits: number;
    totalMult: number;
    totalMultLv9?: number;
    finalStrikeSp: number;
    finalStrikeStagger: number;
    isArtsBasic: boolean;
  };
  skills: {
    basic?: SkillGroupRaw;
    battle?: SkillGroupRaw;
    combo?: SkillGroupRaw;
    ultimate?: SkillGroupRaw;
  };
  talents: TalentRaw[];
  potentials: PotentialRaw[];
}

export interface WeaponSkillRaw {
  id: string;
  name: string;
  tagId: string;
  desc: string;
  bbNoEssence: Record<string, number>;
  bbP0Essence: Record<string, number>;
  bbP5Essence: Record<string, number>;
  bbByPotEssence?: Record<string, number>[];
  bbByPotNoEssence?: Record<string, number>[];
}

export interface EssenceTerms {
  attr: string;
  secondary: string;
  skill: string;
  key: string;
}

export interface EssenceDomain {
  id: string;
  name: string;
}

export interface WeaponRaw {
  id: string;
  name: string;
  rarity: number;
  weaponType: WeaponType;
  baseAtkLv80: number;
  baseAtkLv90: number;
  essenceTerms: EssenceTerms;
  sharedEssenceWeaponIds: string[];
  essenceDomains: EssenceDomain[];
  skills: WeaponSkillRaw[];
}

export interface GearSuitRaw {
  id: string;
  name: string;
  skillId: string;
  desc: string;
  bb: Record<string, number>;
}

export interface GearPieceRaw {
  id: string;
  name: string;
  part: GearPart;
  suitId: string;
  suitName: string;
  def: number;
  statsBase: Record<string, number>;
  statsMax: Record<string, number>;
}

export interface GameData {
  meta: {
    source: string;
    compiledAt: string;
    operatorCount: number;
    weaponCount: number;
    gearSuitCount: number;
    gearPieceCount: number;
  };
  operators: OperatorRaw[];
  weapons: WeaponRaw[];
  gearSuits: GearSuitRaw[];
  gearPieces: GearPieceRaw[];
}

export type StatusTag =
  | 'electric_inflict'
  | 'heat_inflict'
  | 'cryo_inflict'
  | 'nature_inflict'
  | 'electrification'
  | 'combustion'
  | 'solidification'
  | 'corrosion'
  | 'arts_burst'
  | 'lift'
  | 'knockdown'
  | 'crush'
  | 'breach'
  | 'vulnerability'
  | 'originium_crystal'
  | 'immobilization'
  | 'slow'
  | 'heal'
  | 'shield'
  | 'link'
  | 'sp_recover'
  | 'amp'
  | 'susceptibility'
  | 'weakness'
  | 'protection';

export type ComboTrigger =
  | 'controlled_final_strike'
  | 'controlled_final_strike_on_electric'
  | 'controlled_final_strike_on_phys_debuff'
  | 'controlled_final_strike_on_solidification'
  | 'controlled_final_strike_on_clean'
  | 'on_electrification_or_consume'
  | 'on_arts_reaction'
  | 'on_arts_infliction'
  | 'on_reaction_consume'
  | 'on_heat_consume'
  | 'on_cryo_or_heat_consume'
  | 'on_combustion_or_corrosion'
  | 'on_solidification'
  | 'on_cryo_stacks_3'
  | 'on_cryo_or_nature_stacks_2'
  | 'on_cryo_or_burst'
  | 'on_nature_or_burst'
  | 'on_nature_burst_signs'
  | 'on_vulnerability'
  | 'on_vulnerability_and_arts'
  | 'on_vulnerability_3plus'
  | 'on_vulnerability_4'
  | 'on_crush_or_breach'
  | 'on_teammate_combo'
  | 'on_stagger'
  | 'on_controlled_hit'
  | 'on_own_battle_setup'
  | 'on_cc_on_marked';

export interface BuffEffect {
  target: 'self' | 'team' | 'other_teammates' | 'controlled' | 'enemy';
  stat:
    | 'atkPct'
    | 'allDmgPct'
    | 'artsDmgPct'
    | 'physDmgPct'
    | 'heatDmgPct'
    | 'electricDmgPct'
    | 'cryoDmgPct'
    | 'natureDmgPct'
    | 'basicDmgPct'
    | 'battleDmgPct'
    | 'comboDmgPct'
    | 'ultDmgPct'
    | 'critRate'
    | 'critDmg'
    | 'artsIntensity'
    | 'ultGainEff'
    | 'comboCdr'
    | 'ampAll'
    | 'ampArts'
    | 'ampPhysical'
    | 'ampHeat'
    | 'ampElectric'
    | 'ampCryo'
    | 'ampNature'
    | 'suscAll'
    | 'suscArts'
    | 'suscPhysical'
    | 'suscHeat'
    | 'suscElectric'
    | 'suscCryo'
    | 'suscNature'
    | 'resShredAll'
    | 'resShredArts'
    | 'resIgnoreSelf'
    | 'staggerDmgPct'
    | 'link';
  value: number;
  /** Optional stat scaling (e.g. Arclight INT -> Electric DMG%, Liino WILL -> Electric Amp) */
  scaleAttr?: AttributeKey;
  scalePerPoint?: number;
  scaleMax?: number;
  durationSec?: number;
  /** Only applies to operators of matching profession */
  professions?: Profession[];
  /** Label shown in UI breakdown */
  label: string;
}

export interface OperatorKit {
  id: string;
  basicCycleSec: number;
  battle: {
    spCost: number;
    spReturn: number;
    mult: number;
    bonusMult?: number;
    bonusCondition?: StatusTag[];
    element: Element;
    poise: number;
    minRecastSec: number;
    priority: number; // 1-10
    inflicts: StatusTag[];
    consumes?: StatusTag[];
    buffs?: BuffEffect[];
    /** e.g. Liino stance ticks deal extra damage over time */
    dotMultPerSec?: number;
  };
  combo: {
    cd: number;
    trigger: ComboTrigger;
    triggerLabel: string;
    mult: number;
    bonusMult?: number;
    element: Element;
    poise: number;
    spReturn: number;
    uspGain: number;
    inflicts: StatusTag[];
    consumes?: StatusTag[];
    buffs?: BuffEffect[];
  };
  ultimate: {
    energyCost: number;
    cd: number;
    mult: number;
    pilotBonusMult?: number; // extra basic attack enhancement when controlled
    element: Element;
    poise: number;
    spReturn: number;
    inflicts: StatusTag[];
    consumes?: StatusTag[];
    buffs?: BuffEffect[];
    /** True if ult only gains energy from own skills (e.g. Last Rite) */
    selfEnergyOnly?: boolean;
  };
  talents: {
    passiveBuffs?: BuffEffect[];
    extraUspPerCycle?: number;
    extraSpReturnOnTrigger?: number;
    extraStaggerPerSec?: number;
    reactionMultBonus?: number;
    summary: string;
  };
}

export type WeaponInvestment = 'no_essence' | 'p0_essence' | 'p5_essence';
export type PotentialMode = 'mine' | 'all_p0' | 'all_p5';
export type GearArtifice = 'base' | 'max';
export type WeaponPoolMode = 'all' | 'no_6star' | 'owned';
export type RosterPoolMode = 'all' | 'owned';
export type RoleMode = 'pilot' | 'auto_pilot';
export type TargetMode = 'boss' | 'aoe';
export type LevelPreset = 'lv90' | 'lv80';

export interface OptimizerSettings {
  rosterMode: RosterPoolMode;
  weaponMode: WeaponPoolMode;
  weaponInvestment: WeaponInvestment;
  /** Controls whether operator & weapon potentials use the user's per-item P0-P5 ranks, All P0, or All P5 */
  potentialMode: PotentialMode;
  /** Whether weapons have Max Essence slotted (applies when potentialMode is 'mine' or overrides) */
  weaponHasEssence: boolean;
  gearArtifice: GearArtifice;
  enemyDef: number;
  enemyRes: number;
  /** Require at least 1 healer/shielder in squad */
  requireSustain: boolean;
  /** Optional locked teammates */
  lockedTeammates: string[];
  /** Excluded operators */
  excludedOperators: string[];
  /** Owned operator IDs */
  ownedOperators: string[];
  /** Owned weapon IDs */
  ownedWeapons: string[];
  /** Per-operator potential rank (0..5) */
  operatorPotentials: Record<string, number>;
  /** Per-weapon potential rank (0..5) */
  weaponPotentials: Record<string, number>;
  /** Prevent assigning duplicate 6★ weapons across teammates (default: true) */
  uniqueSixStarWeapons?: boolean;
  /** Optional copy counts per weapon ID when uniqueSixStarWeapons is enabled (defaults to 1 per 6★) */
  weaponCopies?: Record<string, number>;
  /** 'pilot' locks focusOpId as Controlled Pilot; 'auto_pilot' picks best Pilot among squad containing focusOpId (default: 'pilot') */
  roleMode?: RoleMode;
  /** 'boss' = single neutral boss; 'aoe' = 3-enemy wave (default: 'boss') */
  targetMode?: TargetMode;
  /** 'lv90' = Lv90 Break 4 / Skill 12 / Wpn Lv90; 'lv80' = Lv80 Break 3 / Skill 9 / Wpn Lv80 (default: 'lv90') */
  levelPreset?: LevelPreset;
}

export interface GearLoadout {
  body: GearPieceRaw;
  gloves: GearPieceRaw;
  kit1: GearPieceRaw;
  kit2: GearPieceRaw;
  activeSuit: GearSuitRaw | null;
}

export interface ComputedStats {
  finalAtk: number;
  str: number;
  agi: number;
  int: number;
  wil: number;
  critRate: number;
  critDmg: number;
  artsIntensity: number;
  ultGainEff: number;
  comboCdr: number;
  dmgBonusTotal: number;
  ampTotal: number;
  suscTotal: number;
}

export interface MemberResult {
  operator: OperatorRaw;
  kit: OperatorKit;
  potential: number;
  weaponPotential: number;
  isControlled: boolean;
  weapon: WeaponRaw;
  gear: GearLoadout;
  essenceTargets: string[];
  stats: ComputedStats;
  dps: {
    total: number;
    basic: number;
    battle: number;
    combo: number;
    ultimate: number;
    reactions: number;
  };
  castsPer30s: {
    basicCycles: number;
    battle: number;
    combo: number;
    ultimate: number;
  };
  comboTriggered: boolean;
  comboTriggerReason: string;
  activeBuffsProvided: string[];
}

export interface RotationStep {
  step: number;
  phase: 'pilot_loop' | 'setup_bs' | 'sp_dump' | 'combo_ult';
  title: string;
  instruction: string;
  operatorsInvolved: string[];
}

export interface TeamResult {
  id: string;
  controlledId: string;
  memberIds: string[];
  totalDps: number;
  members: MemberResult[];
  synergy: {
    hasSustain: boolean;
    spGeneratedPerSec: number;
    spSpentPerSec: number;
    staggerUptime: number;
    reactionsTriggered: string[];
    teamBuffSummary: string[];
    comboChainNotes: string[];
  };
  rotationGuide: RotationStep[];
}

export type CustomGearOverride = Partial<{
  bodyId?: string;
  glovesId?: string;
  kit1Id?: string;
  kit2Id?: string;
}>;

export interface BaselineSquad {
  controlledId: string;
  teammateIds: string[];
  /** Optional custom weapon & per-slot gear overrides per operatorId */
  customWeapons: Record<string, string>;
  customGear: Record<string, CustomGearOverride>;
}

export interface WeaponAlternative {
  weapon: WeaponRaw;
  weaponPotential: number;
  totalTeamDps: number;
  personalDps: number;
  /** Fractional delta vs current team totalDps (e.g. -0.052 = -5.2%) */
  teamDpsDeltaPct: number;
  /** Fractional delta vs current member personal DPS */
  personalDpsDeltaPct: number;
  /** True when highlighted as top <=5★ F2P/budget choice */
  isBudgetChoice: boolean;
}

export interface GearSuitAlternative {
  suit: GearSuitRaw | null;
  gear: GearLoadout;
  totalTeamDps: number;
  personalDps: number;
  teamDpsDeltaPct: number;
  personalDpsDeltaPct: number;
}

export interface MemberAlternatives {
  memberId: string;
  weapons: WeaponAlternative[];
  gearSuits: GearSuitAlternative[];
}

export interface FindBestTeamsResult {
  teams: TeamResult[];
  evaluatedCount: number;
  elapsedMs: number;
}

export interface BaselineEvalResult {
  currentAsIs: TeamResult;
  sameTeamOptimized: TeamResult;
}

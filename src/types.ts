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

export interface TalentTierRaw {
  level: number;
  breakStage: number;
  desc: string;
  bb: Record<string, number>;
}

export interface TalentRaw {
  id: string;
  name: string;
  desc: string;
  bb: Record<string, number>;
  /** Exact max level from CharGrowthTable (1, 2, or 3) */
  maxLevel?: number;
  /** Ordered per-level tiers (Lv1..maxLevel) with exact breakthrough requirement & descriptions */
  tiers?: TalentTierRaw[];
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
  statsLv1?: OperatorStats;
  statsLv90Base?: OperatorStats;
  promoAttrByStage?: Array<Record<AttributeKey, number>>;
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
  bbByLevel?: Record<string, number>[];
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
  baseAtkLv1?: number;
  baseAtkLv80: number;
  baseAtkLv90: number;
  skillBoundsByBt?: Array<{ lv: number; lower: number[]; upper: number[] }>;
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
  /** True when auto-generated from raw game tables for a brand-new patch operator without bespoke passive modeling yet */
  isProvisional?: boolean;
}

export interface OperatorSkillLevels {
  basic: number;
  battle: number;
  combo: number;
  ultimate: number;
}

export type GearSlotKey = 'body' | 'gloves' | 'kit1' | 'kit2';

export interface OperatorInvestment {
  /** Operator level (1..90) */
  level: number;
  /** Promotion / breakthrough phase (0..4) */
  promotion?: number;
  /** Synced unlocked OMV Dijiang skill-tree nodes [slot0Level(0..2), slot1Level(0..2)] from Enka/SKPORT */
  dijiangSkillNodes?: [number, number];
  /** Individual skill levels (1..12) */
  skillLevels: OperatorSkillLevels;
  /** Currently equipped weapon ID */
  equippedWeaponId?: string;
  /** Currently equipped weapon level (1..90) */
  equippedWeaponLevel?: number;
  /** Currently equipped weapon potential / refine level (0..5) */
  equippedWeaponRefine?: number;
  /** Attached Essence term ranks (3 slots, typically 1..6; e.g. [6,6,3] = maxed) */
  essenceRanks?: [number, number, number];
  /** Currently equipped 3+1 T4 gear IDs */
  equippedGear?: CustomGearOverride;
  /** Per-slot average artifice rank (0..3) */
  gearArtificeBySlot?: Partial<Record<GearSlotKey, number>>;
  /** Attribute Increase talent node stage (0..4); overrides inferred promo stage when explicitly set */
  attributeNodeStage?: number;
  /** Exact unlocked rank per Combat Talent slot [slot0Lv(0..maxLevel), slot1Lv(0..maxLevel)] */
  talentLevels?: [number, number];
  /** Legacy boolean unlock flags for Combat Talents I & II (synced automatically with talentLevels) */
  unlockedTalents?: [boolean, boolean];
  /** Where this snapshot came from */
  source?: 'enka' | 'skport' | 'manual';
  /** ISO timestamp of last sync */
  updatedAt?: string;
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
  /** Optional per-copy potential ranks (0..5) when owning multiple copies of a weapon (e.g. [3, 1]) */
  weaponCopyPotentials?: Record<string, number[]>;
  /** 'pilot' locks focusOpId as Controlled Pilot; 'auto_pilot' picks best Pilot among squad containing focusOpId (default: 'pilot') */
  roleMode?: RoleMode;
  /** 'boss' = single neutral boss; 'aoe' = 3-enemy wave (default: 'boss') */
  targetMode?: TargetMode;
  /** 'lv90' = Lv90 Break 4 / Skill 12 / Wpn Lv90; 'lv80' = Lv80 Break 3 / Skill 9 / Wpn Lv80 (default: 'lv90') */
  levelPreset?: LevelPreset;
  /** Optional per-operator synced/custom investment (levels, skills, artifice, essence ranks) */
  operatorInvestments?: Record<string, OperatorInvestment>;
  /** When true, apply per-operator synced levels, skill ranks, artifice, and essence ranks instead of uniform preset */
  useAccountInvestment?: boolean;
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
  /** True when operator is using an auto-extracted Day-1 provisional kit */
  isProvisional?: boolean;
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

export interface GlobalExtremeTeamsResult {
  bestTeams: TeamResult[];
  worstTeams: TeamResult[];
  bestUniquePilots: TeamResult[];
  worstUniquePilots: TeamResult[];
  evaluatedSquads: number;
  evaluatedCount: number;
  elapsedMs: number;
  fromSnapshot?: boolean;
}

export interface BaselineEvalResult {
  currentAsIs: TeamResult;
  sameTeamOptimized: TeamResult;
}

export interface SavedSquadPreset {
  id: string;
  name: string;
  controlledId: string;
  teammateIds: string[];
  customWeapons: Record<string, string>;
  customGear: Record<string, CustomGearOverride>;
  createdAt: string;
}

export type UpgradeEffortTier = 'free' | 'low' | 'medium' | 'high';

export type UpgradeCategory =
  | 'swap_op'
  | 'swap_weapon'
  | 'swap_gear'
  | 'artifice'
  | 'essence'
  | 'level_skills'
  | 'build_owned'
  | 'pull_weapon'
  | 'pull_op'
  | 'pull_potential';

export interface UpgradeRecommendation {
  id: string;
  tier: UpgradeEffortTier;
  category: UpgradeCategory;
  title: string;
  detail: string;
  operatorId?: string;
  weaponId?: string;
  gearPieceId?: string;
  dpsGain: number;
  dpsGainPct: number;
  newTotalDps: number;
  effortLabel: string;
}

export interface PotentialBreakpoint {
  operatorId: string;
  operatorName: string;
  currentPot: number;
  /** Team DPS at each potential level P0..P5 */
  dpsByPot: [number, number, number, number, number, number];
}

export interface UpgradeLadderResult {
  currentDps: number;
  currentTeam: TeamResult;
  recommendations: UpgradeRecommendation[];
  potentialBreakpoints: PotentialBreakpoint[];
  elapsedMs: number;
}

export interface AccountSyncProfile {
  source: 'enka' | 'skport';
  playerName: string;
  uid: string;
  region?: string;
  authorityLevel?: number;
  worldLevel?: number;
  reportedOperatorCount?: number;
  reportedWeaponCount?: number;
  syncedAt: string;
  /** Operators discovered in this sync */
  ownedOperators: string[];
  /** Equipped weapons discovered in this sync */
  ownedWeapons: string[];
  /** Operator potentials P0..P5 */
  operatorPotentials: Record<string, number>;
  /** Weapon potentials / refines P0..P5 */
  weaponPotentials: Record<string, number>;
  /** Detected copy counts when multiple operators equip the same 6★ simultaneously */
  weaponCopies: Record<string, number>;
  /** Detected per-copy refines (sorted highest-first) when multiple operators equip the same 6★ simultaneously */
  weaponCopyPotentials?: Record<string, number[]>;
  /** Per-operator levels, skills, equipped weapons, essences, and gear artifice */
  operatorInvestments: Record<string, OperatorInvestment>;
  /** If 4 showcase/featured ops were found, suggests a baseline squad */
  suggestedBaseline?: BaselineSquad;
  /** Optional live stamina info from SKPORT */
  stamina?: { current: number; max: number };
  /** Synced OMV Dijiang cabin levels from SKPORT `detail.spaceShip.rooms` */
  dijiangRoomLevels?: DijiangSettings['roomLevels'];
  /** Synced Valley IV / Wuling outpost unlock & max-level flags from SKPORT `detail.domain` */
  outpostSync?: {
    unlockedRegions: string[];
    unlockedOutpostIds: string[];
    maxedOutpostIds: string[];
  };
}

// ==================== STAGE 2: EVENT-DRIVEN COMBAT TIMELINE SIMULATOR ====================

export type RotationPolicyMode = 'smart' | 'basic_first';

export type TimelineEventKind =
  | 'basic_fs'
  | 'finisher'
  | 'battle'
  | 'combo'
  | 'ultimate'
  | 'reaction'
  | 'dot'
  | 'proc';

export interface TimelineEventLog {
  id: number;
  t: number;
  durationSec: number;
  actorId: string;
  actorName: string;
  kind: TimelineEventKind;
  label: string;
  detail?: string;
  damage: number;
  rawNonCritDamage?: number;
  spDelta: number;
  spAfter: number;
  staggerPctAfter: number;
  activeBuffTags: string[];
  enemyStateSnap: string;
}

export interface TimelineBuffWindow {
  id: string;
  label: string;
  sourceOpId: string;
  scope: 'team' | 'enemy' | 'self';
  startSec: number;
  endSec: number;
  color: 'yellow' | 'cyan' | 'ok' | 'heat' | 'electric' | 'cryo' | 'nature' | 'phys';
}

export interface TimelineStaggerWindow {
  startSec: number;
  endSec: number;
  isNode?: boolean;
}

export interface TimelineSamplePoint {
  t: number;
  sp: number;
  cumDamage: number;
  rollingDps: number;
  isStaggered: boolean;
  staggerPct: number;
}

export interface TimelineMemberSummary {
  operatorId: string;
  operatorName: string;
  isControlled: boolean;
  totalDamage: number;
  dps: MemberResult['dps'];
  casts: {
    basicCycles: number;
    finishers: number;
    battle: number;
    combo: number;
    ultimate: number;
  };
  steadyStateDps: number;
  deltaPct: number;
}

export interface TimelineSimOptions {
  mode?: RotationPolicyMode;
  durationSec?: number;
  initialSp?: number;
}

export interface TimelineSimResult {
  mode: RotationPolicyMode;
  durationSec: number;
  initialSp: number;
  totalDamage: number;
  totalDps: number;
  steadyStateDps: number;
  deltaPct: number;
  peakBurstDps5s: number;
  peakBurstWindowStart: number;
  members: TimelineMemberSummary[];
  spGenerated: number;
  spSpent: number;
  spOvercapped: number;
  staggerUptime: number;
  staggerCount: number;
  reactionCounts: Record<string, number>;
  events: TimelineEventLog[];
  buffWindows: TimelineBuffWindow[];
  staggerWindows: TimelineStaggerWindow[];
  samples: TimelineSamplePoint[];
  elapsedMs: number;
}

// ============================================================================
// OMV DIJIANG SHIP BASE & REGIONAL OUTPOST LIAISON TYPES
// ============================================================================

export type DijiangRoomType = 'control_nexus' | 'mfg' | 'growth' | 'reception';
export type DijiangRoomId = 'control_nexus' | 'mfg_1' | 'mfg_2' | 'growth' | 'reception';

export type DijiangSkillEffectKind =
  | 'mood_regen'
  | 'mood_drop'
  | 'mfg_op_exp'
  | 'mfg_wpn_exp'
  | 'grow_fungi'
  | 'grow_plants'
  | 'grow_minerals'
  | 'clue_speed'
  | 'clue_rate_up'
  | 'unknown';

export interface DijiangSkillTierRaw {
  skillId: string;
  level: 1 | 2;
  postfix: string;
  roomType: DijiangRoomType;
  effectKind: DijiangSkillEffectKind;
  value: number;
  clueIndex?: number;
  clueRateTier?: number;
  breakStage: number;
  goldCost: number;
  name: string;
  desc: string;
}

export interface DijiangOperatorSkillSlotRaw {
  slotIndex: number;
  tiers: DijiangSkillTierRaw[];
}

export interface DijiangClueRaw {
  index: number;
  id: string;
  name: string;
  fullName: string;
  color: string;
}

export interface OutpostTagRef {
  id: string;
  name: string;
}

export interface OutpostSlotRaw {
  id: string;
  name: string;
  desc: string;
  requiredTags: OutpostTagRef[];
  expBonus: number;
  profitBonus: number;
  speedBonus: number;
}

export interface OutpostRaw {
  id: string;
  name: string;
  domainId: string;
  region: string;
  color: string;
  slots: OutpostSlotRaw[];
}

export interface OperatorTagEntry {
  id: string;
  name: string;
  category: 'faction' | 'hobby' | 'expertise';
}

export interface BaseGameData {
  constants: {
    maxMood: number;
    baseMoodDropPerMin: number;
    baseMoodRegenPerMin: number;
    baseMfgRate: number;
    opMfgRateBonus: number;
    baseGrowRate: number;
    opGrowRateBonus: number;
    baseClueRate: number;
    opClueRateBonus: number;
    clueRateUpBonus: number[];
  };
  roomSlots: {
    control_nexus: number[];
    mfg: number[];
    growth: number[];
    reception: number[];
  };
  clues: DijiangClueRaw[];
  operatorShipSkills: Record<string, DijiangOperatorSkillSlotRaw[]>;
  outposts: OutpostRaw[];
  operatorTags: Record<string, OperatorTagEntry[]>;
}

export type MfgTarget = 'op_exp' | 'wpn_exp';
export type GrowthTarget = 'fungi' | 'plants' | 'minerals';
export type ReceptionTarget =
  | 'speed'
  | 'clue_1'
  | 'clue_2'
  | 'clue_3'
  | 'clue_4'
  | 'clue_5'
  | 'clue_6'
  | 'clue_7';

export type DijiangPriorityPreset = 'balanced' | 'mfg' | 'growth' | 'clues';
export type DijiangSkillUnlockMode = 'by_level' | 'custom_nodes' | 'max_e4';
export type DijiangShiftMode = 'two_shift_24h' | 'single_shift_peak';

export interface DijiangSettings {
  ownedOnly: boolean;
  skillUnlockMode: DijiangSkillUnlockMode;
  shiftMode: DijiangShiftMode;
  priorityPreset: DijiangPriorityPreset;
  roomLevels: {
    control_nexus: number; // 1..5
    mfg_1: number; // 1..3
    mfg_2: number; // 0..3 (0 = not built yet)
    growth: number; // 0..3
    reception: number; // 0..3
  };
  mfg1Target: MfgTarget;
  mfg2Target: MfgTarget;
  growthTarget: GrowthTarget;
  receptionTarget: ReceptionTarget;
  /** Up to 6 operators pinned into Control Nexus (Shift A / B) to farm Trust regardless of buffs */
  trustOperatorIds: string[];
  /** Optional custom per-op unlocked tier map [slot0Level(0..2), slot1Level(0..2)] when skillUnlockMode === 'custom_nodes' */
  customNodeUnlocks: Record<string, [number, number]>;
}

export type DijiangRoomLevels = DijiangSettings['roomLevels'];

export interface OutpostSettings {
  ownedOnly: boolean;
  mode: 'max_stock_bills' | 'leveling_all';
  /** Outpost IDs whose level is already maxed (Slot 1 Prosperity EXP ignored for those outposts) */
  maxedOutpostIds: string[];
  /** Regions unlocked by the player */
  unlockedRegions: string[];
  /** Optional explicit list of unlocked outpost IDs (empty/undefined = all outposts in unlockedRegions) */
  unlockedOutpostIds?: string[];
}

import {
  BASE_DATA,
  formatHoursMinutes,
  optimizeDijiang,
} from '../engine/dijiangOptimizer';
import { optimizeOutposts } from '../engine/outpostOptimizer';
import { simulateTeamTimeline } from '../engine/timelineSim';
import {
  computeMemberAlternatives,
  computeUpgradeLadder,
  evaluateBaselineSquad,
  findBestTeams,
  findGlobalExtremeTeams,
  GAME_DATA,
  OPERATORS_BY_ID,
  PIECES_BY_ID,
  WEAPONS_BY_ID,
} from '../engine/optimizer';
import {
  computeMemberAlternativesAsync,
  computeUpgradeLadderAsync,
  evaluateBaselineSquadAsync,
  findBestTeamsAsync,
  findGlobalExtremeTeamsAsync,
} from '../engine/workerClient';
import { fetchEnkaUid, mergeSyncIntoRoster } from '../sync/accountSync';
import type {
  AccountSyncProfile,
  BaselineSquad,
  CustomGearOverride,
  DijiangPriorityPreset,
  DijiangSettings,
  DijiangShiftMode,
  DijiangSkillUnlockMode,
  GearArtifice,
  GearSlotKey,
  GrowthTarget,
  LevelPreset,
  MfgTarget,
  OperatorInvestment,
  OptimizerSettings,
  OutpostSettings,
  PotentialMode,
  ReceptionTarget,
  RoleMode,
  RosterPoolMode,
  SavedSquadPreset,
  TargetMode,
  TeamResult,
  WeaponPoolMode,
} from '../types';
import type {
  CopilotCommandMessage,
  CopilotPermissionMode,
  FionaDiffChip,
  FionaMood,
} from './copilotTypes';
import {
  resolveCustomGearMap,
  resolveGearPieceInput,
  resolveOperatorInput,
  resolveWeaponInput,
  type RawCustomGearSlotInput,
} from './nameResolver';

export type PlannerTab =
  | 'optimizer'
  | 'squad'
  | 'compare'
  | 'roster'
  | 'upgrades'
  | 'meta'
  | 'base';
export type EnemyPreset = 'standard' | 'weak' | 'high_res' | 'high_def';

export interface UndoStatePayload {
  ownedOperators: string[];
  ownedWeapons: string[];
  operatorPotentials: Record<string, number>;
  weaponPotentials: Record<string, number>;
  weaponCopies: Record<string, number>;
  weaponCopyPotentials: Record<string, number[]>;
  operatorInvestments: Record<string, OperatorInvestment>;
  useAccountInvestment: boolean;
  baseline: BaselineSquad;
  savedPresets: SavedSquadPreset[];
  activePresetId: string | null;
  dijiangSettings?: DijiangSettings;
  outpostSettings?: OutpostSettings;
}

export interface UndoSnapshot {
  id: string;
  label: string;
  timestamp: string;
  state: UndoStatePayload;
}

export interface CopilotPlannerSnapshot {
  tab: PlannerTab;
  controlledId: string;
  selectedTeam: TeamResult | null;
  baselineEvalDps: number | null;
  enemyPreset: EnemyPreset;
  settings: OptimizerSettings;
  ownedOperators: string[];
  ownedWeapons: string[];
  operatorPotentials: Record<string, number>;
  weaponPotentials: Record<string, number>;
  weaponCopies: Record<string, number>;
  weaponCopyPotentials: Record<string, number[]>;
  operatorInvestments: Record<string, OperatorInvestment>;
  useAccountInvestment: boolean;
  baseline: BaselineSquad;
  savedPresets: SavedSquadPreset[];
  activePresetId: string | null;
  lastSyncProfile: AccountSyncProfile | null;
  permissionMode: CopilotPermissionMode;
  baseSubView: 'dijiang' | 'outposts';
  dijiangSettings: DijiangSettings;
  outpostSettings: OutpostSettings;
}

export interface CopilotDispatchActions {
  setTab: (tab: PlannerTab) => void;
  setBaseSubView: (sub: 'dijiang' | 'outposts') => void;
  setDijiangSettings: (next: DijiangSettings) => void;
  setOutpostSettings: (next: OutpostSettings) => void;
  triggerFionaSpotlight: () => void;
  setControlledId: (id: string) => void;
  setSelectedTeamId: (id: string) => void;
  setRoleMode: (mode: RoleMode) => void;
  setRosterMode: (mode: RosterPoolMode) => void;
  setWeaponMode: (mode: WeaponPoolMode) => void;
  setPotentialMode: (mode: PotentialMode) => void;
  setTargetMode: (mode: TargetMode) => void;
  setLevelPreset: (preset: LevelPreset) => void;
  setEnemyPreset: (preset: EnemyPreset) => void;
  setGearArtifice: (artifice: GearArtifice) => void;
  setRequireSustain: (val: boolean) => void;
  setUniqueSixStarWeapons: (val: boolean) => void;
  setUseAccountInvestment: (val: boolean) => void;
  setLockedTeammates: (ids: string[]) => void;
  setExcludedOperators: (ids: string[]) => void;
  setOwnedOperators: (ids: string[]) => void;
  setOwnedWeapons: (ids: string[]) => void;
  setOperatorPotentials: (map: Record<string, number>) => void;
  setWeaponPotentials: (map: Record<string, number>) => void;
  setWeaponCopies: (map: Record<string, number>) => void;
  setWeaponCopyPotentials: (map: Record<string, number[]>) => void;
  setOperatorInvestments: (map: Record<string, OperatorInvestment>) => void;
  setBaseline: (next: BaselineSquad) => void;
  setSavedPresets: (next: SavedSquadPreset[]) => void;
  setActivePresetId: (id: string | null) => void;
  setLastSyncProfile: (profile: AccountSyncProfile | null) => void;
  pushUndoSnapshot: (label: string) => string;
  emitFiona: (opts: {
    mood: FionaMood;
    headline: string;
    message: string;
    diffs?: FionaDiffChip[];
    undoId?: string;
    tool: CopilotCommandMessage['tool'];
    logSummary: string;
  }) => void;
}

const ENEMY_PRESET_VALUES: Record<EnemyPreset, { def: number; res: number }> = {
  standard: { def: 100, res: 20 },
  weak: { def: 100, res: 0 },
  high_res: { def: 100, res: 40 },
  high_def: { def: 200, res: 20 },
};

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function formatDpsShort(dps: number): string {
  return Math.round(dps).toLocaleString('en-US');
}

function summarizeTeam(team: TeamResult, baselineDps: number | null) {
  const pilot =
    team.members.find((m) => m.operator.id === team.controlledId) ||
    team.members[0];
  const deltaPct =
    baselineDps && baselineDps > 0
      ? Number((((team.totalDps - baselineDps) / baselineDps) * 100).toFixed(1))
      : null;

  return {
    teamId: team.id,
    totalDps: Math.round(team.totalDps),
    deltaVsBaselinePct: deltaPct,
    pilot: pilot.operator.name,
    pilotSharePct: Math.round((pilot.dps.total / Math.max(1, team.totalDps)) * 100),
    spPerSec: team.synergy.spGeneratedPerSec,
    staggerUptimePct: Math.round(team.synergy.staggerUptime * 100),
    hasSustain: team.synergy.hasSustain,
    reactions: team.synergy.reactionsTriggered.slice(0, 6),
    members: team.members.map((m) => ({
      id: m.operator.id,
      name: m.operator.name,
      role: m.isControlled ? 'PILOT' : 'AI',
      potential: `P${m.potential}`,
      dps: Math.round(m.dps.total),
      sharePct: Math.round((m.dps.total / Math.max(1, team.totalDps)) * 100),
      weapon: `${m.weapon.name} (P${m.weaponPotential})`,
      weaponDomains: (m.weapon.essenceDomains || []).map((d) => d.name).slice(0, 3),
      gearSuit: m.gear.activeSuit ? `3pc ${m.gear.activeSuit.name}` : 'Flex',
      gear: {
        body: m.gear.body.name,
        gloves: m.gear.gloves.name,
        kit1: m.gear.kit1.name,
        kit2: m.gear.kit2.name,
      },
      comboTriggered: m.comboTriggered,
    })),
  };
}

function resolveWeaponsMap(
  raw: unknown
): { map: Record<string, string>; unresolved: string[] } {
  const map: Record<string, string> = {};
  const unresolved: string[] = [];
  const rec = asRecord(raw);
  if (!rec) return { map, unresolved };

  for (const [opKey, wpnVal] of Object.entries(rec)) {
    const op = resolveOperatorInput(opKey);
    const wpn = typeof wpnVal === 'string' ? resolveWeaponInput(wpnVal) : null;
    if (!op) {
      unresolved.push(`operator:${opKey}`);
      continue;
    }
    if (!wpn) {
      unresolved.push(`weapon:${String(wpnVal)}`);
      continue;
    }
    map[op.id] = wpn.id;
  }
  return { map, unresolved };
}

function sanitizeRawGearMap(
  raw: unknown
): Record<string, RawCustomGearSlotInput> | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const out: Record<string, RawCustomGearSlotInput> = {};
  for (const [opKey, val] of Object.entries(rec)) {
    const slotRec = asRecord(val);
    if (!slotRec) continue;
    out[opKey] = {
      body: typeof slotRec.body === 'string' ? slotRec.body : undefined,
      gloves: typeof slotRec.gloves === 'string' ? slotRec.gloves : undefined,
      kit1: typeof slotRec.kit1 === 'string' ? slotRec.kit1 : undefined,
      kit2: typeof slotRec.kit2 === 'string' ? slotRec.kit2 : undefined,
    };
  }
  return out;
}

export async function executeCopilotCommand(
  msg: CopilotCommandMessage,
  snap: CopilotPlannerSnapshot,
  actions: CopilotDispatchActions
): Promise<unknown> {
  const args = asRecord(msg.args) ?? {};

  switch (msg.tool) {
    // ── 1. READ: FULL ACCOUNT STATE ────────────────────────────────────────
    case 'get_account_state': {
      const ownedOpsDetail = snap.ownedOperators
        .map((id) => OPERATORS_BY_ID.get(id))
        .filter((o): o is NonNullable<typeof o> => Boolean(o))
        .map((o) => {
          const inv = snap.operatorInvestments[o.id];
          return {
            id: o.id,
            name: o.name,
            rarity: o.rarity,
            element: o.element,
            potential: snap.operatorPotentials[o.id] ?? 0,
            investment: inv
              ? {
                  level: inv.level,
                  promotion: inv.promotion,
                  attributeNodeStage: inv.attributeNodeStage ?? null,
                  talentLevels: inv.talentLevels ?? null,
                  unlockedTalents: inv.unlockedTalents ?? null,
                  dijiangSkillNodes: inv.dijiangSkillNodes ?? null,
                  skills: inv.skillLevels,
                  weapon: inv.equippedWeaponId
                    ? WEAPONS_BY_ID.get(inv.equippedWeaponId)?.name ?? inv.equippedWeaponId
                    : null,
                  weaponLevel: inv.equippedWeaponLevel ?? null,
                  weaponRefine: inv.equippedWeaponRefine ?? null,
                  essenceRanks: inv.essenceRanks ?? null,
                  gearArtificeBySlot: inv.gearArtificeBySlot ?? null,
                  equippedGear: inv.equippedGear
                    ? {
                        body: inv.equippedGear.bodyId
                          ? PIECES_BY_ID.get(inv.equippedGear.bodyId)?.name ?? inv.equippedGear.bodyId
                          : null,
                        gloves: inv.equippedGear.glovesId
                          ? PIECES_BY_ID.get(inv.equippedGear.glovesId)?.name ?? inv.equippedGear.glovesId
                          : null,
                        kit1: inv.equippedGear.kit1Id
                          ? PIECES_BY_ID.get(inv.equippedGear.kit1Id)?.name ?? inv.equippedGear.kit1Id
                          : null,
                        kit2: inv.equippedGear.kit2Id
                          ? PIECES_BY_ID.get(inv.equippedGear.kit2Id)?.name ?? inv.equippedGear.kit2Id
                          : null,
                      }
                    : null,
                }
              : null,
          };
        });

      const ownedSixStarWeapons = snap.ownedWeapons
        .map((id) => WEAPONS_BY_ID.get(id))
        .filter((w): w is NonNullable<typeof w> => Boolean(w))
        .filter((w) => w.rarity === 6)
        .map((w) => ({
          id: w.id,
          name: w.name,
          weaponType: w.weaponType,
          potential: snap.weaponPotentials[w.id] ?? 0,
          copies: snap.weaponCopies[w.id] ?? 1,
          copyPotentials: snap.weaponCopyPotentials[w.id] ?? undefined,
        }));

      return {
        permissionMode: snap.permissionMode,
        activeTab: snap.tab,
        activePilot: OPERATORS_BY_ID.get(snap.controlledId)?.name ?? snap.controlledId,
        lastSync: snap.lastSyncProfile
          ? {
              source: snap.lastSyncProfile.source,
              playerName: snap.lastSyncProfile.playerName,
              uid: snap.lastSyncProfile.uid,
              authorityLevel: snap.lastSyncProfile.authorityLevel,
              syncedAt: snap.lastSyncProfile.syncedAt,
            }
          : null,
        settings: {
          roleMode: snap.settings.roleMode,
          rosterMode: snap.settings.rosterMode,
          weaponMode: snap.settings.weaponMode,
          potentialMode: snap.settings.potentialMode,
          targetMode: snap.settings.targetMode,
          levelPreset: snap.settings.levelPreset,
          enemyPreset: snap.enemyPreset,
          useAccountInvestment: snap.useAccountInvestment,
          requireSustain: snap.settings.requireSustain,
          uniqueSixStarWeapons: snap.settings.uniqueSixStarWeapons,
          lockedTeammates: snap.settings.lockedTeammates.map(
            (id) => OPERATORS_BY_ID.get(id)?.name ?? id
          ),
          excludedOperators: snap.settings.excludedOperators.map(
            (id) => OPERATORS_BY_ID.get(id)?.name ?? id
          ),
        },
        baselineSquad: {
          pilot:
            OPERATORS_BY_ID.get(snap.baseline.controlledId)?.name ??
            snap.baseline.controlledId,
          teammates: snap.baseline.teammateIds.map(
            (id) => OPERATORS_BY_ID.get(id)?.name ?? id
          ),
          currentDps: snap.baselineEvalDps ? Math.round(snap.baselineEvalDps) : null,
        },
        savedPresets: snap.savedPresets.map((p) => ({
          id: p.id,
          name: p.name,
          pilot: OPERATORS_BY_ID.get(p.controlledId)?.name ?? p.controlledId,
          teammates: p.teammateIds.map((id) => OPERATORS_BY_ID.get(id)?.name ?? id),
        })),
        dijiangSettings: snap.dijiangSettings,
        outpostSettings: snap.outpostSettings,
        rosterSummary: {
          ownedOperatorCount: ownedOpsDetail.length,
          totalOperatorsInDb: GAME_DATA.meta.operatorCount,
          ownedWeaponCount: snap.ownedWeapons.length,
          ownedSixStarWeapons,
          ownedOperators: ownedOpsDetail,
        },
      };
    }

    // ── 2. COMPUTE: FIND BEST TEAMS ────────────────────────────────────────
    case 'find_best_teams': {
      const isReadOnly = snap.permissionMode === 'read_only';
      const pilotInput = typeof args.pilot === 'string' ? args.pilot.trim() : '';
      const isAccountBest =
        args.mode === 'account_best' ||
        pilotInput.toLowerCase() === 'account_best' ||
        !pilotInput;

      const topN = clampInt(args.topN, 1, 15, 5);

      if (isAccountBest) {
        if (snap.ownedOperators.length < 4) {
          throw new Error(
            `My Account Best requires at least 4 owned operators in Manifest (currently ${snap.ownedOperators.length}).`
          );
        }
        const useReality = Boolean(args.useAccountInvestment);
        const enemyKey =
          args.enemyPreset === 'standard' ||
          args.enemyPreset === 'weak' ||
          args.enemyPreset === 'high_res' ||
          args.enemyPreset === 'high_def'
            ? args.enemyPreset
            : snap.enemyPreset;
        const accountSettings: OptimizerSettings = {
          ...snap.settings,
          rosterMode: 'owned',
          weaponMode: 'owned',
          potentialMode: 'mine',
          uniqueSixStarWeapons: true,
          roleMode: 'auto_pilot',
          targetMode:
            args.targetMode === 'boss' || args.targetMode === 'aoe'
              ? args.targetMode
              : snap.settings.targetMode,
          enemyDef: ENEMY_PRESET_VALUES[enemyKey].def,
          enemyRes: ENEMY_PRESET_VALUES[enemyKey].res,
          requireSustain:
            typeof args.requireSustain === 'boolean'
              ? args.requireSustain
              : snap.settings.requireSustain,
          levelPreset: 'lv90',
          gearArtifice: useReality ? 'base' : 'max',
          weaponHasEssence: !useReality,
          weaponInvestment: useReality ? 'no_essence' : 'p0_essence',
          useAccountInvestment: useReality,
          lockedTeammates: Array.isArray(args.lockedTeammates)
            ? args.lockedTeammates
                .map((x) => (typeof x === 'string' ? resolveOperatorInput(x)?.id : null))
                .filter((id): id is string => Boolean(id))
                .slice(0, 3)
            : [],
          excludedOperators: Array.isArray(args.excludedOperators)
            ? args.excludedOperators
                .map((x) => (typeof x === 'string' ? resolveOperatorInput(x)?.id : null))
                .filter((id): id is string => Boolean(id))
            : [],
        };

        const workerRes = await findGlobalExtremeTeamsAsync(accountSettings, Math.max(12, topN));
        const res = workerRes ?? findGlobalExtremeTeams(accountSettings, Math.max(12, topN));
        const topTeam = res.bestTeams[0];

        actions.emitFiona({
          mood: 'optimizer',
          headline: `ACCOUNT BEST · ${useReality ? 'AS-BUILT NOW' : 'FARMABLE MAX'}`,
          message: topTeam
            ? `Scanned ${res.evaluatedSquads.toLocaleString()} squads from your owned roster, Endmin — #1 hits ${formatDpsShort(topTeam.totalDps)} DPS.`
            : 'No valid 4-operator squads matched the current constraints from your owned roster.',
          diffs: topTeam
            ? [
                { label: `#1 ${formatDpsShort(topTeam.totalDps)} DPS`, tone: 'yellow' },
                { label: useReality ? 'AS-BUILT NOW' : 'FARMABLE MAX', tone: 'cyan' },
              ]
            : undefined,
          tool: 'find_best_teams',
          logSummary: `Account Best (${res.evaluatedSquads.toLocaleString()} squads)`,
        });

        return {
          mode: 'account_best',
          evaluatedSquads: res.evaluatedSquads,
          elapsedMs: Math.round(res.elapsedMs),
          settingsUsed: {
            rosterMode: 'owned',
            weaponMode: 'owned',
            potentialMode: 'mine',
            targetMode: accountSettings.targetMode,
            useAccountInvestment: useReality,
          },
          topTeams: res.bestTeams
            .slice(0, topN)
            .map((t) => summarizeTeam(t, snap.baselineEvalDps)),
        };
      }

      const pilotOp = resolveOperatorInput(pilotInput);
      if (!pilotOp) {
        throw new Error(
          `Unknown pilot operator "${pilotInput}". Use search_catalog to find valid operator names, or pass mode: "account_best" to scan your whole owned roster.`
        );
      }

      const nextSettings: OptimizerSettings = { ...snap.settings, uniqueSixStarWeapons: true };
      if (args.roleMode === 'pilot' || args.roleMode === 'auto_pilot') {
        nextSettings.roleMode = args.roleMode;
        if (!isReadOnly) actions.setRoleMode(args.roleMode);
      }
      if (args.rosterMode === 'all' || args.rosterMode === 'owned') {
        nextSettings.rosterMode = args.rosterMode;
        if (!isReadOnly) actions.setRosterMode(args.rosterMode);
      }
      if (
        args.weaponMode === 'all' ||
        args.weaponMode === 'no_6star' ||
        args.weaponMode === 'owned'
      ) {
        nextSettings.weaponMode = args.weaponMode;
        if (!isReadOnly) actions.setWeaponMode(args.weaponMode);
      }
      if (
        args.potentialMode === 'mine' ||
        args.potentialMode === 'all_p0' ||
        args.potentialMode === 'all_p5'
      ) {
        nextSettings.potentialMode = args.potentialMode;
        if (!isReadOnly) actions.setPotentialMode(args.potentialMode);
      }
      if (args.targetMode === 'boss' || args.targetMode === 'aoe') {
        nextSettings.targetMode = args.targetMode;
        if (!isReadOnly) actions.setTargetMode(args.targetMode);
      }
      if (args.levelPreset === 'lv90' || args.levelPreset === 'lv80') {
        nextSettings.levelPreset = args.levelPreset;
        if (!isReadOnly) actions.setLevelPreset(args.levelPreset);
      }
      if (
        args.enemyPreset === 'standard' ||
        args.enemyPreset === 'weak' ||
        args.enemyPreset === 'high_res' ||
        args.enemyPreset === 'high_def'
      ) {
        nextSettings.enemyDef = ENEMY_PRESET_VALUES[args.enemyPreset].def;
        nextSettings.enemyRes = ENEMY_PRESET_VALUES[args.enemyPreset].res;
        if (!isReadOnly) actions.setEnemyPreset(args.enemyPreset);
      }
      if (typeof args.requireSustain === 'boolean') {
        nextSettings.requireSustain = args.requireSustain;
        if (!isReadOnly) actions.setRequireSustain(args.requireSustain);
      }
      if (typeof args.useAccountInvestment === 'boolean') {
        nextSettings.useAccountInvestment = args.useAccountInvestment;
        if (args.useAccountInvestment) {
          nextSettings.rosterMode = 'owned';
          nextSettings.weaponMode = 'owned';
          nextSettings.potentialMode = 'mine';
          nextSettings.gearArtifice = 'base';
          nextSettings.weaponHasEssence = false;
          nextSettings.weaponInvestment = 'no_essence';
        }
        if (!isReadOnly) actions.setUseAccountInvestment(args.useAccountInvestment);
      }
      if (Array.isArray(args.lockedTeammates)) {
        const resolved = args.lockedTeammates
          .map((x) => (typeof x === 'string' ? resolveOperatorInput(x)?.id : null))
          .filter((id): id is string => Boolean(id) && id !== pilotOp.id)
          .slice(0, 3);
        nextSettings.lockedTeammates = resolved;
        if (!isReadOnly) actions.setLockedTeammates(resolved);
      }
      if (Array.isArray(args.excludedOperators)) {
        const resolved = args.excludedOperators
          .map((x) => (typeof x === 'string' ? resolveOperatorInput(x)?.id : null))
          .filter((id): id is string => Boolean(id) && id !== pilotOp.id);
        nextSettings.excludedOperators = resolved;
        if (!isReadOnly) actions.setExcludedOperators(resolved);
      }

      if (!isReadOnly) {
        actions.setControlledId(pilotOp.id);
        actions.setTab('optimizer');
      }

      const workerRes = await findBestTeamsAsync(pilotOp.id, nextSettings, Math.max(12, topN));
      const res = workerRes ?? findBestTeams(pilotOp.id, nextSettings, Math.max(12, topN));

      if (!isReadOnly && res.teams[0]) {
        actions.setSelectedTeamId(res.teams[0].id);
      }

      const topTeam = res.teams[0];
      actions.emitFiona({
        mood: 'optimizer',
        headline: `SOLVER COMPLETE · ${pilotOp.name.toUpperCase()}`,
        message: topTeam
          ? `Ran ${res.evaluatedCount.toLocaleString()} squads for ${pilotOp.name}, Endmin — top squad hits ${formatDpsShort(topTeam.totalDps)} DPS.`
          : `No valid 4-operator squads matched the current constraints for ${pilotOp.name}, Endmin.`,
        diffs: topTeam
          ? [
              { label: `PILOT ${pilotOp.name}`, tone: 'yellow' },
              { label: `#1 ${formatDpsShort(topTeam.totalDps)} DPS`, tone: 'cyan' },
              { label: `${nextSettings.rosterMode === 'owned' ? 'OWNED' : 'ALL OPS'}`, tone: 'neutral' },
            ]
          : undefined,
        tool: 'find_best_teams',
        logSummary: `Optimized ${pilotOp.name} (${res.evaluatedCount.toLocaleString()} squads)`,
      });

      return {
        pilot: pilotOp.name,
        evaluatedCount: res.evaluatedCount,
        elapsedMs: Math.round(res.elapsedMs),
        settingsUsed: {
          roleMode: nextSettings.roleMode,
          rosterMode: nextSettings.rosterMode,
          weaponMode: nextSettings.weaponMode,
          potentialMode: nextSettings.potentialMode,
          targetMode: nextSettings.targetMode,
          useAccountInvestment: Boolean(nextSettings.useAccountInvestment),
        },
        topTeams: res.teams
          .slice(0, topN)
          .map((t) => summarizeTeam(t, snap.baselineEvalDps)),
      };
    }

    // ── 3. COMPUTE: UPGRADE LADDER ─────────────────────────────────────────
    case 'get_upgrade_ladder': {
      const isReadOnly = snap.permissionMode === 'read_only';
      let targetBaseline = snap.baseline;
      let squadLabel = 'Current Baseline Squad';
      let matchedPresetId: string | null = null;

      if (typeof args.presetName === 'string' && args.presetName.trim()) {
        const needle = args.presetName.trim().toLowerCase();
        const found =
          snap.savedPresets.find((p) => p.name.toLowerCase() === needle) ??
          snap.savedPresets.find((p) => p.name.toLowerCase().includes(needle));
        if (!found) {
          throw new Error(
            `No saved preset matched "${args.presetName}". Saved presets: ${
              snap.savedPresets.map((p) => p.name).join(', ') || '(none)'
            }.`
          );
        }
        targetBaseline = {
          controlledId: found.controlledId,
          teammateIds: [...found.teammateIds],
          customWeapons: { ...found.customWeapons },
          customGear: { ...found.customGear },
        };
        squadLabel = found.name;
        matchedPresetId = found.id;
      }

      const nextSettings: OptimizerSettings = { ...snap.settings };
      const wantsInvestmentToggle =
        typeof args.useAccountInvestment === 'boolean' &&
        args.useAccountInvestment !== snap.useAccountInvestment;
      if (typeof args.useAccountInvestment === 'boolean') {
        nextSettings.useAccountInvestment = args.useAccountInvestment;
      }

      if (!isReadOnly) {
        if (matchedPresetId || wantsInvestmentToggle) {
          actions.pushUndoSnapshot(`Upgrade scan (${squadLabel})`);
        }
        if (matchedPresetId) {
          actions.setBaseline(targetBaseline);
          actions.setActivePresetId(matchedPresetId);
        }
        if (typeof args.useAccountInvestment === 'boolean') {
          actions.setUseAccountInvestment(args.useAccountInvestment);
        }
        actions.setTab('upgrades');
      }

      const workerRes = await computeUpgradeLadderAsync(targetBaseline, nextSettings);
      const res = workerRes ?? computeUpgradeLadder(targetBaseline, nextSettings);

      const bestEasy =
        res.recommendations.find((r) => r.tier === 'free' || r.tier === 'low') ??
        res.recommendations[0];

      actions.emitFiona({
        mood: 'upgrades',
        headline: 'UPGRADE PRIORITY LADDER READY',
        message: bestEasy
          ? `Scanned ${res.recommendations.length} upgrade paths, Endmin — best easy win is ${bestEasy.title} (+${formatDpsShort(bestEasy.dpsGain)} DPS).`
          : `Your ${squadLabel} is already maxed out on current tiers, Endmin!`,
        diffs: bestEasy
          ? [
              { label: `+${formatDpsShort(bestEasy.dpsGain)} DPS`, tone: 'ok' },
              { label: bestEasy.effortLabel, tone: 'yellow' },
            ]
          : undefined,
        tool: 'get_upgrade_ladder',
        logSummary: `Computed Upgrade Ladder (${res.recommendations.length} paths)`,
      });

      return {
        squadName: squadLabel,
        currentDps: Math.round(res.currentDps),
        useAccountInvestment: Boolean(nextSettings.useAccountInvestment),
        totalRecommendations: res.recommendations.length,
        recommendations: res.recommendations.slice(0, 15).map((r) => ({
          tier: r.tier,
          category: r.category,
          effortLabel: r.effortLabel,
          title: r.title,
          detail: r.detail,
          dpsGain: Math.round(r.dpsGain),
          dpsGainPct: Number((r.dpsGainPct * 100).toFixed(2)),
          newTotalDps: Math.round(r.newTotalDps),
        })),
        potentialBreakpoints: res.potentialBreakpoints.map((pb) => ({
          operator: pb.operatorName,
          currentPot: `P${pb.currentPot}`,
          dpsByPot: pb.dpsByPot.map((d) => Math.round(d)),
        })),
      };
    }

    // ── 4. COMPUTE: COMPARE CUSTOM SQUAD ───────────────────────────────────
    case 'compare_squad': {
      const pilotOp = resolveOperatorInput(String(args.pilot ?? ''));
      if (!pilotOp) {
        throw new Error(`Unknown pilot operator "${String(args.pilot ?? '')}".`);
      }
      const rawMates = Array.isArray(args.teammates) ? args.teammates : [];
      if (rawMates.length !== 3) {
        throw new Error('compare_squad requires exactly 3 teammates.');
      }
      const mateOps = rawMates.map((m) => {
        const op = resolveOperatorInput(String(m ?? ''));
        if (!op) throw new Error(`Unknown teammate operator "${String(m ?? '')}".`);
        return op;
      });
      const uniqueIds = new Set([pilotOp.id, ...mateOps.map((m) => m.id)]);
      if (uniqueIds.size !== 4) {
        throw new Error('Squad members must be 4 distinct operators.');
      }

      const { map: customWeapons, unresolved: unresolvedWeapons } = resolveWeaponsMap(
        args.customWeapons
      );
      const rawGear = sanitizeRawGearMap(args.customGear);
      const gearResolved = rawGear
        ? resolveCustomGearMap(rawGear)
        : { resolved: {} as Record<string, CustomGearOverride>, unresolved: [] as string[] };

      const candidate: BaselineSquad = {
        controlledId: pilotOp.id,
        teammateIds: mateOps.map((m) => m.id),
        customWeapons,
        customGear: gearResolved.resolved,
      };

      const workerRes = await evaluateBaselineSquadAsync(candidate, snap.settings);
      const evalRes = workerRes ?? evaluateBaselineSquad(candidate, snap.settings);
      if (!evalRes) {
        throw new Error('Unable to evaluate candidate squad.');
      }

      const deltaVsBaseline =
        snap.baselineEvalDps && snap.baselineEvalDps > 0
          ? Number(
              (
                ((evalRes.currentAsIs.totalDps - snap.baselineEvalDps) /
                  snap.baselineEvalDps) *
                100
              ).toFixed(1)
            )
          : null;

      actions.emitFiona({
        mood: 'benchmark',
        headline: 'SQUAD BENCHMARK SIMULATED',
        message: `Simulated ${pilotOp.name} + ${mateOps.map((m) => m.name).join(' / ')}, Endmin — hits ${formatDpsShort(evalRes.currentAsIs.totalDps)} DPS.`,
        diffs: [
          { label: `${formatDpsShort(evalRes.currentAsIs.totalDps)} DPS`, tone: 'cyan' },
          ...(deltaVsBaseline !== null
            ? [
                {
                  label: `${deltaVsBaseline >= 0 ? '+' : ''}${deltaVsBaseline}% vs Base`,
                  tone: (deltaVsBaseline >= 0 ? 'ok' : 'danger') as FionaDiffChip['tone'],
                },
              ]
            : []),
        ],
        tool: 'compare_squad',
        logSummary: `Benchmarked ${pilotOp.name} squad (${formatDpsShort(evalRes.currentAsIs.totalDps)} DPS)`,
      });

      return {
        currentAsIs: summarizeTeam(evalRes.currentAsIs, snap.baselineEvalDps),
        sameTeamOptimized: summarizeTeam(evalRes.sameTeamOptimized, snap.baselineEvalDps),
        unresolvedInputs: [...unresolvedWeapons, ...gearResolved.unresolved],
      };
    }

    // ── 5. COMPUTE: MEMBER ALTERNATIVES ────────────────────────────────────
    case 'get_member_alternatives': {
      const targetOp = resolveOperatorInput(String(args.operator ?? ''));
      if (!targetOp) {
        throw new Error(`Unknown operator "${String(args.operator ?? '')}".`);
      }

      let contextTeam: TeamResult | null = null;
      if (
        snap.selectedTeam &&
        snap.selectedTeam.memberIds.includes(targetOp.id)
      ) {
        contextTeam = snap.selectedTeam;
      } else {
        const baseEval = evaluateBaselineSquad(snap.baseline, snap.settings);
        if (baseEval && baseEval.currentAsIs.memberIds.includes(targetOp.id)) {
          contextTeam = baseEval.currentAsIs;
        } else {
          const quick = findBestTeams(targetOp.id, snap.settings, 1);
          contextTeam = quick.teams[0] ?? null;
        }
      }

      if (!contextTeam) {
        throw new Error(`Could not build a valid squad context containing ${targetOp.name}.`);
      }

      const workerAlts = await computeMemberAlternativesAsync(
        contextTeam,
        targetOp.id,
        snap.settings
      );
      const alts =
        workerAlts ?? computeMemberAlternatives(contextTeam, targetOp.id, snap.settings);

      actions.emitFiona({
        mood: 'optimizer',
        headline: `ALTERNATIVES · ${targetOp.name.toUpperCase()}`,
        message: `Checked weapon & 3+1 T4 gear alternatives for ${targetOp.name}, Endmin.`,
        diffs: alts.weapons[0]
          ? [{ label: `TOP WPN ${alts.weapons[0].weapon.name}`, tone: 'yellow' }]
          : undefined,
        tool: 'get_member_alternatives',
        logSummary: `Evaluated gear/weapon swaps for ${targetOp.name}`,
      });

      return {
        operator: targetOp.name,
        squadContext: contextTeam.members.map((m) => m.operator.name),
        squadTotalDps: Math.round(contextTeam.totalDps),
        weapons: alts.weapons.slice(0, 8).map((w) => ({
          name: w.weapon.name,
          rarity: w.weapon.rarity,
          potential: `P${w.weaponPotential}`,
          totalTeamDps: Math.round(w.totalTeamDps),
          teamDeltaPct: Number((w.teamDpsDeltaPct * 100).toFixed(2)),
          isBudgetChoice: w.isBudgetChoice,
          domains: (w.weapon.essenceDomains || []).map((d) => d.name).slice(0, 3),
        })),
        gearSuits: alts.gearSuits.slice(0, 6).map((g) => ({
          suit: g.suit ? `3pc ${g.suit.name}` : 'Flex',
          totalTeamDps: Math.round(g.totalTeamDps),
          teamDeltaPct: Number((g.teamDpsDeltaPct * 100).toFixed(2)),
          pieces: {
            body: g.gear.body.name,
            gloves: g.gear.gloves.name,
            kit1: g.gear.kit1.name,
            kit2: g.gear.kit2.name,
          },
        })),
      };
    }

    // ── 6. WRITE: UPDATE ROSTER ────────────────────────────────────────────
    case 'update_roster': {
      const ownedOpSet = new Set(snap.ownedOperators);
      const ownedWpnSet = new Set(snap.ownedWeapons);
      const nextOpPots = { ...snap.operatorPotentials };
      const nextWpnPots = { ...snap.weaponPotentials };
      const nextWpnCopies = { ...snap.weaponCopies };
      const nextWpnCopyPots = { ...snap.weaponCopyPotentials };

      const diffs: FionaDiffChip[] = [];
      const changes: string[] = [];
      const unresolved: string[] = [];

      if (Array.isArray(args.addOperators)) {
        for (const item of args.addOperators) {
          const op = resolveOperatorInput(String(item ?? ''));
          if (!op) {
            unresolved.push(`addOperator:${String(item)}`);
            continue;
          }
          if (!ownedOpSet.has(op.id)) {
            ownedOpSet.add(op.id);
            diffs.push({ label: `+${op.name}`, tone: 'ok' });
            changes.push(`Added ${op.name}`);
          }
        }
      }

      if (Array.isArray(args.removeOperators)) {
        for (const item of args.removeOperators) {
          const op = resolveOperatorInput(String(item ?? ''));
          if (!op) {
            unresolved.push(`removeOperator:${String(item)}`);
            continue;
          }
          if (ownedOpSet.delete(op.id)) {
            diffs.push({ label: `-${op.name}`, tone: 'danger' });
            changes.push(`Removed ${op.name}`);
          }
        }
      }

      if (Array.isArray(args.addWeapons)) {
        for (const item of args.addWeapons) {
          const w = resolveWeaponInput(String(item ?? ''));
          if (!w) {
            unresolved.push(`addWeapon:${String(item)}`);
            continue;
          }
          if (!ownedWpnSet.has(w.id)) {
            ownedWpnSet.add(w.id);
            diffs.push({ label: `+${w.name}`, tone: 'cyan' });
            changes.push(`Added ${w.name}`);
          }
        }
      }

      if (Array.isArray(args.removeWeapons)) {
        for (const item of args.removeWeapons) {
          const w = resolveWeaponInput(String(item ?? ''));
          if (!w) {
            unresolved.push(`removeWeapon:${String(item)}`);
            continue;
          }
          if (ownedWpnSet.delete(w.id)) {
            diffs.push({ label: `-${w.name}`, tone: 'danger' });
            changes.push(`Removed ${w.name}`);
          }
        }
      }

      const opPotsRec = asRecord(args.operatorPotentials);
      if (opPotsRec) {
        for (const [k, v] of Object.entries(opPotsRec)) {
          const op = resolveOperatorInput(k);
          if (!op) {
            unresolved.push(`operatorPotential:${k}`);
            continue;
          }
          const pot = clampInt(v, 0, 5, 0);
          ownedOpSet.add(op.id);
          nextOpPots[op.id] = pot;
          diffs.push({ label: `${op.name} P${pot}`, tone: 'yellow' });
          changes.push(`${op.name} -> P${pot}`);
        }
      }

      const wpnPotsRec = asRecord(args.weaponPotentials);
      if (wpnPotsRec) {
        for (const [k, v] of Object.entries(wpnPotsRec)) {
          const w = resolveWeaponInput(k);
          if (!w) {
            unresolved.push(`weaponPotential:${k}`);
            continue;
          }
          const pot = clampInt(v, 0, 5, 0);
          ownedWpnSet.add(w.id);
          nextWpnPots[w.id] = pot;
          diffs.push({ label: `${w.name} P${pot}`, tone: 'cyan' });
          changes.push(`${w.name} -> P${pot}`);
        }
      }

      const wpnCopiesRec = asRecord(args.weaponCopies);
      if (wpnCopiesRec) {
        for (const [k, v] of Object.entries(wpnCopiesRec)) {
          const w = resolveWeaponInput(k);
          if (!w) {
            unresolved.push(`weaponCopies:${k}`);
            continue;
          }
          const copies = clampInt(v, 1, 4, 1);
          ownedWpnSet.add(w.id);
          nextWpnCopies[w.id] = copies;
          if (copies <= 1) {
            delete nextWpnCopyPots[w.id];
          } else {
            const cur = nextWpnCopyPots[w.id] ?? [nextWpnPots[w.id] ?? 0];
            nextWpnCopyPots[w.id] = Array.from({ length: copies }, (_, i) => cur[i] ?? 0);
          }
          diffs.push({ label: `${w.name} ×${copies}`, tone: 'neutral' });
          changes.push(`${w.name} copies -> ${copies}`);
        }
      }

      const wpnCopyPotsRec = asRecord(args.weaponCopyPotentials);
      if (wpnCopyPotsRec) {
        for (const [k, v] of Object.entries(wpnCopyPotsRec)) {
          const w = resolveWeaponInput(k);
          if (!w || !Array.isArray(v) || v.length === 0) {
            unresolved.push(`weaponCopyPotentials:${k}`);
            continue;
          }
          const pots = v.slice(0, 4).map((p) => clampInt(p, 0, 5, 0));
          ownedWpnSet.add(w.id);
          nextWpnCopies[w.id] = pots.length;
          nextWpnPots[w.id] = Math.max(...pots);
          if (pots.length > 1) {
            nextWpnCopyPots[w.id] = pots;
          } else {
            delete nextWpnCopyPots[w.id];
          }
          const label = pots.map((p) => `P${p}`).join('+');
          diffs.push({ label: `${w.name} ${label}`, tone: 'cyan' });
          changes.push(`${w.name} copies -> ${label}`);
        }
      }

      if (changes.length === 0) {
        return {
          updated: false,
          message: 'No roster changes were needed (values already matched or inputs unresolved).',
          unresolved,
        };
      }

      const undoId = actions.pushUndoSnapshot(
        typeof args.note === 'string' && args.note.trim()
          ? args.note.trim()
          : `Roster update (${changes.slice(0, 2).join(', ')})`
      );

      actions.setOwnedOperators([...ownedOpSet]);
      actions.setOwnedWeapons([...ownedWpnSet]);
      actions.setOperatorPotentials(nextOpPots);
      actions.setWeaponPotentials(nextWpnPots);
      actions.setWeaponCopies(nextWpnCopies);
      actions.setWeaponCopyPotentials(nextWpnCopyPots);

      actions.emitFiona({
        mood: 'roster_updated',
        headline: 'MANIFEST UPDATED',
        message:
          typeof args.note === 'string' && args.note.trim()
            ? `${args.note.trim()} — manifest synced, Endmin!`
            : `Updated your operator & weapon manifest, Endmin — take a look!`,
        diffs: diffs.slice(0, 5),
        undoId,
        tool: 'update_roster',
        logSummary: changes.slice(0, 3).join(' · '),
      });

      return {
        updated: true,
        undoId,
        changes,
        unresolved,
        ownedOperatorCount: ownedOpSet.size,
        ownedWeaponCount: ownedWpnSet.size,
      };
    }

    // ── 7. WRITE: UPDATE OPERATOR INVESTMENT (POST-GRIND UPDATES!) ─────────
    case 'update_operator_investment': {
      const rawUpdates = Array.isArray(args.updates) ? args.updates : [];
      if (rawUpdates.length === 0) {
        throw new Error('update_operator_investment requires a non-empty `updates` array.');
      }

      const ownedOpSet = new Set(snap.ownedOperators);
      const ownedWpnSet = new Set(snap.ownedWeapons);
      const nextOpPots = { ...snap.operatorPotentials };
      const nextWpnPots = { ...snap.weaponPotentials };
      const nextInvestments = { ...snap.operatorInvestments };
      const nextBaseline: BaselineSquad = {
        ...snap.baseline,
        customWeapons: { ...snap.baseline.customWeapons },
        customGear: { ...snap.baseline.customGear },
      };
      let baselineTouched = false;

      const diffs: FionaDiffChip[] = [];
      const applied: Array<{ operator: string; fields: string[] }> = [];
      const unresolved: string[] = [];
      const nowIso = new Date().toISOString();

      for (const entry of rawUpdates) {
        const rec = asRecord(entry);
        if (!rec) continue;
        const op = resolveOperatorInput(String(rec.operator ?? ''));
        if (!op) {
          unresolved.push(`operator:${String(rec.operator ?? '')}`);
          continue;
        }

        ownedOpSet.add(op.id);
        const existing = nextInvestments[op.id];
        const inv: OperatorInvestment = {
          level: existing?.level ?? 90,
          promotion: existing?.promotion ?? 4,
          skillLevels: {
            basic: existing?.skillLevels?.basic ?? 9,
            battle: existing?.skillLevels?.battle ?? 9,
            combo: existing?.skillLevels?.combo ?? 9,
            ultimate: existing?.skillLevels?.ultimate ?? 9,
          },
          equippedWeaponId: existing?.equippedWeaponId,
          equippedWeaponLevel: existing?.equippedWeaponLevel,
          equippedWeaponRefine: existing?.equippedWeaponRefine,
          essenceRanks: existing?.essenceRanks
            ? [...existing.essenceRanks]
            : undefined,
          equippedGear: existing?.equippedGear ? { ...existing.equippedGear } : undefined,
          gearArtificeBySlot: existing?.gearArtificeBySlot
            ? { ...existing.gearArtificeBySlot }
            : undefined,
          attributeNodeStage: existing?.attributeNodeStage,
          talentLevels: existing?.talentLevels
            ? [existing.talentLevels[0], existing.talentLevels[1]]
            : undefined,
          unlockedTalents: existing?.unlockedTalents
            ? [existing.unlockedTalents[0], existing.unlockedTalents[1]]
            : undefined,
          dijiangSkillNodes: existing?.dijiangSkillNodes
            ? [existing.dijiangSkillNodes[0], existing.dijiangSkillNodes[1]]
            : undefined,
          source: 'manual',
          updatedAt: nowIso,
        };

        const fields: string[] = [];

        if (rec.level !== undefined) {
          inv.level = clampInt(rec.level, 1, 90, inv.level);
          fields.push(`Lv${inv.level}`);
          diffs.push({ label: `${op.name} Lv${inv.level}`, tone: 'neutral' });
        }

        if (rec.promotion !== undefined) {
          inv.promotion = clampInt(rec.promotion, 0, 4, inv.promotion ?? 4);
          fields.push(`E${inv.promotion}`);
        }

        if (rec.attributeNodeStage !== undefined) {
          inv.attributeNodeStage = clampInt(rec.attributeNodeStage, 0, 4, 4);
          fields.push(`Nodes ${inv.attributeNodeStage}/4`);
        }

        if (Array.isArray(rec.talentLevels) && rec.talentLevels.length >= 2) {
          const max0 = Math.max(1, op.talents[0]?.maxLevel ?? 2);
          const max1 = Math.max(1, op.talents[1]?.maxLevel ?? 2);
          const lv0 = clampInt(rec.talentLevels[0], 0, max0, 0);
          const lv1 = clampInt(rec.talentLevels[1], 0, max1, 0);
          inv.talentLevels = [lv0, lv1];
          inv.unlockedTalents = [lv0 > 0, lv1 > 0];
          fields.push(`Talents ${lv0}/${lv1}`);
          diffs.push({ label: `${op.name} Tal ${lv0}/${lv1}`, tone: 'yellow' });
        } else if (Array.isArray(rec.unlockedTalents) && rec.unlockedTalents.length >= 2) {
          const max0 = Math.max(1, op.talents[0]?.maxLevel ?? 2);
          const max1 = Math.max(1, op.talents[1]?.maxLevel ?? 2);
          inv.unlockedTalents = [Boolean(rec.unlockedTalents[0]), Boolean(rec.unlockedTalents[1])];
          inv.talentLevels = [
            inv.unlockedTalents[0] ? max0 : 0,
            inv.unlockedTalents[1] ? max1 : 0,
          ];
          fields.push(`Talents ${inv.unlockedTalents[0] ? '1' : '0'}/${inv.unlockedTalents[1] ? '1' : '0'}`);
        }

        if (Array.isArray(rec.dijiangSkillNodes) && rec.dijiangSkillNodes.length >= 2) {
          const d0 = clampInt(rec.dijiangSkillNodes[0], 0, 2, 0);
          const d1 = clampInt(rec.dijiangSkillNodes[1], 0, 2, 0);
          inv.dijiangSkillNodes = [d0, d1];
          fields.push(`Ship ${d0}/${d1}`);
          diffs.push({ label: `${op.name} Ship ${d0}/${d1}`, tone: 'ok' });
        }

        if (rec.potential !== undefined) {
          const pot = clampInt(rec.potential, 0, 5, 0);
          nextOpPots[op.id] = pot;
          fields.push(`P${pot}`);
          diffs.push({ label: `${op.name} P${pot}`, tone: 'yellow' });
        }

        const skillsRec = asRecord(rec.skillLevels);
        if (skillsRec) {
          if (skillsRec.basic !== undefined)
            inv.skillLevels.basic = clampInt(skillsRec.basic, 1, 12, inv.skillLevels.basic);
          if (skillsRec.battle !== undefined)
            inv.skillLevels.battle = clampInt(skillsRec.battle, 1, 12, inv.skillLevels.battle);
          if (skillsRec.combo !== undefined)
            inv.skillLevels.combo = clampInt(skillsRec.combo, 1, 12, inv.skillLevels.combo);
          if (skillsRec.ultimate !== undefined)
            inv.skillLevels.ultimate = clampInt(
              skillsRec.ultimate,
              1,
              12,
              inv.skillLevels.ultimate
            );
          const skStr = `${inv.skillLevels.basic}/${inv.skillLevels.battle}/${inv.skillLevels.combo}/${inv.skillLevels.ultimate}`;
          fields.push(`SK ${skStr}`);
          diffs.push({ label: `${op.name} SK ${skStr}`, tone: 'cyan' });
        }

        if (typeof rec.equippedWeapon === 'string' && rec.equippedWeapon.trim()) {
          const wpn = resolveWeaponInput(rec.equippedWeapon);
          if (!wpn) {
            unresolved.push(`weapon:${rec.equippedWeapon}`);
          } else {
            inv.equippedWeaponId = wpn.id;
            ownedWpnSet.add(wpn.id);
            fields.push(wpn.name);
            diffs.push({ label: `${op.name} → ${wpn.name}`, tone: 'cyan' });
            if (
              op.id === nextBaseline.controlledId ||
              nextBaseline.teammateIds.includes(op.id)
            ) {
              nextBaseline.customWeapons[op.id] = wpn.id;
              baselineTouched = true;
            }
          }
        }

        if (rec.equippedWeaponLevel !== undefined) {
          inv.equippedWeaponLevel = clampInt(rec.equippedWeaponLevel, 1, 90, 90);
          fields.push(`Wpn Lv${inv.equippedWeaponLevel}`);
        }

        if (rec.equippedWeaponRefine !== undefined) {
          const ref = clampInt(rec.equippedWeaponRefine, 0, 5, 0);
          inv.equippedWeaponRefine = ref;
          if (inv.equippedWeaponId) {
            nextWpnPots[inv.equippedWeaponId] = ref;
          }
          fields.push(`Wpn P${ref}`);
          diffs.push({ label: `${op.name} Wpn P${ref}`, tone: 'yellow' });
        }

        if (Array.isArray(rec.essenceRanks) && rec.essenceRanks.length === 3) {
          const ranks: [number, number, number] = [
            clampInt(rec.essenceRanks[0], 0, 9, 0),
            clampInt(rec.essenceRanks[1], 0, 9, 0),
            clampInt(rec.essenceRanks[2], 0, 9, 0),
          ];
          inv.essenceRanks = ranks;
          const essStr = `${ranks[0]}/${ranks[1]}/${ranks[2]}`;
          fields.push(`Ess ${essStr}`);
          diffs.push({ label: `${op.name} Ess ${essStr}`, tone: 'ok' });
        }

        const gearRec = asRecord(rec.equippedGear);
        if (gearRec) {
          const nextGear: CustomGearOverride = { ...(inv.equippedGear ?? {}) };
          const slotChecks: Array<[keyof CustomGearOverride, 'body' | 'gloves' | 'kit', string]> = [
            ['bodyId', 'body', 'body'],
            ['glovesId', 'gloves', 'gloves'],
            ['kit1Id', 'kit', 'kit1'],
            ['kit2Id', 'kit', 'kit2'],
          ];
          let gearChanged = false;
          for (const [overrideKey, part, argKey] of slotChecks) {
            const rawVal = gearRec[argKey];
            if (typeof rawVal !== 'string' || !rawVal.trim()) continue;
            const piece = resolveGearPieceInput(rawVal, part);
            if (!piece) {
              unresolved.push(`gear:${argKey}:${rawVal}`);
            } else {
              nextGear[overrideKey] = piece.id;
              gearChanged = true;
              fields.push(`${argKey}:${piece.name}`);
            }
          }
          if (gearChanged) {
            inv.equippedGear = nextGear;
            diffs.push({ label: `${op.name} Gear`, tone: 'cyan' });
            if (
              op.id === nextBaseline.controlledId ||
              nextBaseline.teammateIds.includes(op.id)
            ) {
              nextBaseline.customGear[op.id] = {
                ...(nextBaseline.customGear[op.id] ?? {}),
                ...nextGear,
              };
              baselineTouched = true;
            }
          }
        }

        const artRec = asRecord(rec.gearArtificeBySlot);
        if (artRec) {
          const nextArt: Partial<Record<GearSlotKey, number>> = {
            ...(inv.gearArtificeBySlot ?? {}),
          };
          const artLabels: string[] = [];
          for (const slot of ['body', 'gloves', 'kit1', 'kit2'] as const) {
            if (artRec[slot] !== undefined) {
              const rank = clampInt(artRec[slot], 0, 3, 0);
              nextArt[slot] = rank;
              artLabels.push(`${slot} ${rank}/3`);
            }
          }
          if (artLabels.length > 0) {
            inv.gearArtificeBySlot = nextArt;
            fields.push(`ART ${artLabels.join(', ')}`);
            diffs.push({
              label: `${op.name} ART ${artLabels[0]}`,
              tone: 'yellow',
            });
          }
        }

        nextInvestments[op.id] = inv;
        applied.push({ operator: op.name, fields });
      }

      if (applied.length === 0) {
        throw new Error(
          `No valid operators found in updates. Unresolved: ${unresolved.join(', ')}`
        );
      }

      const undoId = actions.pushUndoSnapshot(
        typeof args.note === 'string' && args.note.trim()
          ? args.note.trim()
          : `Loadout update (${applied.map((a) => a.operator).join(', ')})`
      );

      actions.setOwnedOperators([...ownedOpSet]);
      actions.setOwnedWeapons([...ownedWpnSet]);
      actions.setOperatorPotentials(nextOpPots);
      actions.setWeaponPotentials(nextWpnPots);
      actions.setOperatorInvestments(nextInvestments);
      if (baselineTouched) {
        actions.setBaseline(nextBaseline);
      }
      if (args.enableAccountReality !== false) {
        actions.setUseAccountInvestment(true);
      }

      actions.emitFiona({
        mood: 'loadout_updated',
        headline: 'LOADOUT CALIBRATED',
        message:
          typeof args.note === 'string' && args.note.trim()
            ? `${args.note.trim()} — take a look, Endmin!`
            : `Just updated your loadout, Endmin — take a look!`,
        diffs: diffs.slice(0, 5),
        undoId,
        tool: 'update_operator_investment',
        logSummary: applied
          .map((a) => `${a.operator}: ${a.fields.slice(0, 2).join(', ')}`)
          .join(' | '),
      });

      return {
        updated: true,
        undoId,
        accountRealityEnabled: args.enableAccountReality !== false,
        applied,
        unresolved,
      };
    }

    // ── 8. WRITE: MANAGE SQUADS, TABS & ENKA SYNC ──────────────────────────
    case 'manage_squads_and_sync': {
      const action = String(args.action ?? '');

      if (action === 'switch_tab') {
        const targetTab = args.tab;
        if (
          targetTab !== 'optimizer' &&
          targetTab !== 'squad' &&
          targetTab !== 'compare' &&
          targetTab !== 'roster' &&
          targetTab !== 'upgrades' &&
          targetTab !== 'meta' &&
          targetTab !== 'base'
        ) {
          throw new Error(
            'Invalid tab. Must be optimizer, squad, roster, meta, base (or legacy aliases compare, upgrades).'
          );
        }
        actions.setTab(targetTab);
        actions.triggerFionaSpotlight();
        actions.emitFiona({
          mood: 'info',
          headline: `TERMINAL VIEW · ${targetTab.toUpperCase()}`,
          message: `Switched your Protocol Terminal view to ${targetTab}, Endmin.`,
          tool: 'manage_squads_and_sync',
          logSummary: `Switched tab to ${targetTab}`,
        });
        return { ok: true, tab: targetTab };
      }

      if (action === 'set_baseline' || action === 'save_preset') {
        let nextBase: BaselineSquad = snap.baseline;
        const unresolved: string[] = [];

        if (args.pilot || args.teammates) {
          const pilotOp = resolveOperatorInput(String(args.pilot ?? ''));
          if (!pilotOp) throw new Error(`Unknown pilot "${String(args.pilot ?? '')}".`);
          const rawMates = Array.isArray(args.teammates) ? args.teammates : [];
          if (rawMates.length !== 3) {
            throw new Error(`${action} requires 3 teammates when specifying a squad.`);
          }
          const mateOps = rawMates.map((m) => {
            const op = resolveOperatorInput(String(m ?? ''));
            if (!op) throw new Error(`Unknown teammate "${String(m ?? '')}".`);
            return op;
          });
          const { map: customWeapons, unresolved: uW } = resolveWeaponsMap(args.customWeapons);
          const rawGear = sanitizeRawGearMap(args.customGear);
          const gRes = rawGear
            ? resolveCustomGearMap(rawGear)
            : { resolved: {} as Record<string, CustomGearOverride>, unresolved: [] as string[] };
          unresolved.push(...uW, ...gRes.unresolved);
          nextBase = {
            controlledId: pilotOp.id,
            teammateIds: mateOps.map((m) => m.id),
            customWeapons,
            customGear: gRes.resolved,
          };
        }

        const squadNames = [nextBase.controlledId, ...nextBase.teammateIds]
          .map((id) => OPERATORS_BY_ID.get(id)?.name ?? id)
          .join(' / ');

        if (action === 'set_baseline') {
          const undoId = actions.pushUndoSnapshot(`Set baseline (${squadNames})`);
          actions.setBaseline(nextBase);
          actions.setActivePresetId(null);
          actions.setTab('compare');
          actions.emitFiona({
            mood: 'benchmark',
            headline: 'BASELINE SQUAD UPDATED',
            message: `Locked ${squadNames} as your active Benchmark Squad, Endmin.`,
            diffs: [{ label: squadNames, tone: 'yellow' }],
            undoId,
            tool: 'manage_squads_and_sync',
            logSummary: `Set baseline: ${squadNames}`,
          });
          return { ok: true, action, undoId, squad: squadNames, unresolved };
        }

        const presetName =
          typeof args.presetName === 'string' && args.presetName.trim()
            ? args.presetName.trim()
            : squadNames;
        const undoId = actions.pushUndoSnapshot(`Save preset "${presetName}"`);
        const newPreset: SavedSquadPreset = {
          id: `preset_${Date.now().toString(36)}`,
          name: presetName,
          controlledId: nextBase.controlledId,
          teammateIds: [...nextBase.teammateIds],
          customWeapons: { ...nextBase.customWeapons },
          customGear: { ...nextBase.customGear },
          createdAt: new Date().toISOString(),
        };
        actions.setBaseline(nextBase);
        actions.setSavedPresets([newPreset, ...snap.savedPresets.slice(0, 11)]);
        actions.setActivePresetId(newPreset.id);
        actions.emitFiona({
          mood: 'loadout_updated',
          headline: 'SQUAD PRESET ARCHIVED',
          message: `Saved "${presetName}" to your squad presets, Endmin.`,
          diffs: [{ label: presetName, tone: 'yellow' }],
          undoId,
          tool: 'manage_squads_and_sync',
          logSummary: `Saved preset "${presetName}"`,
        });
        return { ok: true, action, undoId, presetId: newPreset.id, presetName, unresolved };
      }

      if (action === 'load_preset' || action === 'delete_preset') {
        const needle = String(args.presetName ?? '').trim().toLowerCase();
        if (!needle) throw new Error(`${action} requires presetName.`);
        const found =
          snap.savedPresets.find((p) => p.name.toLowerCase() === needle) ??
          snap.savedPresets.find((p) => p.name.toLowerCase().includes(needle));
        if (!found) {
          throw new Error(`No saved preset matched "${String(args.presetName)}".`);
        }

        const undoId = actions.pushUndoSnapshot(
          `${action === 'load_preset' ? 'Load' : 'Delete'} preset "${found.name}"`
        );

        if (action === 'load_preset') {
          actions.setBaseline({
            controlledId: found.controlledId,
            teammateIds: [...found.teammateIds],
            customWeapons: { ...found.customWeapons },
            customGear: { ...found.customGear },
          });
          actions.setActivePresetId(found.id);
          actions.emitFiona({
            mood: 'loadout_updated',
            headline: 'PRESET LOADED',
            message: `Loaded squad preset "${found.name}", Endmin.`,
            diffs: [{ label: found.name, tone: 'cyan' }],
            undoId,
            tool: 'manage_squads_and_sync',
            logSummary: `Loaded preset "${found.name}"`,
          });
          return { ok: true, action, undoId, presetName: found.name };
        }

        actions.setSavedPresets(snap.savedPresets.filter((p) => p.id !== found.id));
        if (snap.activePresetId === found.id) actions.setActivePresetId(null);
        actions.emitFiona({
          mood: 'loadout_updated',
          headline: 'PRESET REMOVED',
          message: `Removed preset "${found.name}", Endmin.`,
          diffs: [{ label: `-${found.name}`, tone: 'danger' }],
          undoId,
          tool: 'manage_squads_and_sync',
          logSummary: `Deleted preset "${found.name}"`,
        });
        return { ok: true, action, undoId, deletedPreset: found.name };
      }

      if (action === 'sync_enka') {
        const uid = String(args.uid ?? '').trim();
        if (!/^\d{6,15}$/.test(uid)) {
          throw new Error('sync_enka requires a 6 to 15 digit numeric `uid`.');
        }
        const mergeMode = args.mergeMode === 'replace' ? 'replace' : 'merge';
        const applyToBenchmark = args.applyToBenchmark !== false;

        const profile = await fetchEnkaUid(uid);
        const undoId = actions.pushUndoSnapshot(`Enka UID ${uid} sync`);
        const merged = mergeSyncIntoRoster(
          {
            ownedOperators: snap.ownedOperators,
            ownedWeapons: snap.ownedWeapons,
            operatorPotentials: snap.operatorPotentials,
            weaponPotentials: snap.weaponPotentials,
            weaponCopies: snap.weaponCopies,
            weaponCopyPotentials: snap.weaponCopyPotentials,
            operatorInvestments: snap.operatorInvestments,
          },
          profile,
          mergeMode
        );

        actions.setOwnedOperators(merged.ownedOperators);
        actions.setOwnedWeapons(merged.ownedWeapons);
        actions.setOperatorPotentials(merged.operatorPotentials);
        actions.setWeaponPotentials(merged.weaponPotentials);
        actions.setWeaponCopies(merged.weaponCopies);
        actions.setWeaponCopyPotentials(merged.weaponCopyPotentials ?? {});
        actions.setOperatorInvestments(merged.operatorInvestments);
        actions.setLastSyncProfile(profile);
        if (Object.keys(merged.operatorInvestments).length > 0) {
          actions.setUseAccountInvestment(true);
        }
        if (applyToBenchmark && profile.suggestedBaseline) {
          actions.setBaseline(profile.suggestedBaseline);
          actions.setActivePresetId(null);
        }

        const syncedOpNames = profile.ownedOperators
          .map((id) => OPERATORS_BY_ID.get(id)?.name ?? id);

        actions.emitFiona({
          mood: 'enka_sync',
          headline: `ENKA SYNC · ${profile.playerName.toUpperCase()}`,
          message: `Synced ${profile.playerName} (${syncedOpNames.join(', ')}), Endmin — Account Reality is active!`,
          diffs: [
            { label: `UID ${uid}`, tone: 'cyan' },
            { label: `${profile.ownedOperators.length} SHOWCASE OPS`, tone: 'ok' },
          ],
          undoId,
          tool: 'manage_squads_and_sync',
          logSummary: `Synced Enka UID ${uid} (${profile.playerName})`,
        });

        return {
          ok: true,
          action,
          undoId,
          playerName: profile.playerName,
          uid: profile.uid,
          authorityLevel: profile.authorityLevel,
          worldLevel: profile.worldLevel,
          syncedOperators: syncedOpNames,
          appliedToBenchmark: Boolean(applyToBenchmark && profile.suggestedBaseline),
        };
      }

      if (action === 'swap_pilot') {
        const newPilotOp = resolveOperatorInput(String(args.pilot ?? ''));
        if (!newPilotOp) {
          throw new Error(`swap_pilot requires a valid \`pilot\` operator currently in your squad.`);
        }
        const curSquad = [snap.baseline.controlledId, ...snap.baseline.teammateIds];
        if (!curSquad.includes(newPilotOp.id)) {
          throw new Error(
            `${newPilotOp.name} is not in the current baseline squad (${curSquad
              .map((id) => OPERATORS_BY_ID.get(id)?.name ?? id)
              .join(' / ')}).`
          );
        }
        if (snap.baseline.controlledId === newPilotOp.id) {
          actions.setTab('squad');
          return { ok: true, action, pilot: newPilotOp.name, unchanged: true };
        }
        const nextTeammates = curSquad.filter((id) => id !== newPilotOp.id).slice(0, 3);
        const undoId = actions.pushUndoSnapshot(`Swap pilot to ${newPilotOp.name}`);
        actions.setBaseline({
          ...snap.baseline,
          controlledId: newPilotOp.id,
          teammateIds: nextTeammates,
        });
        actions.setTab('squad');
        actions.triggerFionaSpotlight();
        actions.emitFiona({
          mood: 'benchmark',
          headline: `PILOT SWAPPED · ${newPilotOp.name.toUpperCase()}`,
          message: `Swapped ${newPilotOp.name} into Slot 01 Controlled Pilot and recalculated your squad, Endmin!`,
          diffs: [{ label: `PILOT → ${newPilotOp.name}`, tone: 'yellow' }],
          undoId,
          tool: 'manage_squads_and_sync',
          logSummary: `Swapped pilot to ${newPilotOp.name}`,
        });
        return {
          ok: true,
          action,
          undoId,
          pilot: newPilotOp.name,
          teammates: nextTeammates.map((id) => OPERATORS_BY_ID.get(id)?.name ?? id),
        };
      }

      throw new Error(
        `Unknown action "${action}". Expected set_baseline, swap_pilot, save_preset, load_preset, delete_preset, switch_tab, or sync_enka.`
      );
    }

    case 'simulate_combat_timeline': {
      const durationSec = clampInt(args.durationSec, 10, 120, 30);
      const initialSp = clampInt(args.initialSp, 0, 300, 200);
      const mode = args.mode === 'basic_first' ? 'basic_first' : 'smart';

      let targetSquad: BaselineSquad = snap.baseline;
      if (args.pilot || args.teammates) {
        const pilotOp = resolveOperatorInput(String(args.pilot ?? ''));
        if (!pilotOp) throw new Error(`Unknown pilot "${String(args.pilot ?? '')}".`);
        const rawMates = Array.isArray(args.teammates) ? args.teammates : [];
        if (rawMates.length !== 3) {
          throw new Error('simulate_combat_timeline requires 3 teammates when specifying a custom squad.');
        }
        const mateOps = rawMates.map((m) => {
          const op = resolveOperatorInput(String(m ?? ''));
          if (!op) throw new Error(`Unknown teammate "${String(m ?? '')}".`);
          return op;
        });
        const { map: customWeapons } = resolveWeaponsMap(args.customWeapons);
        const rawGear = sanitizeRawGearMap(args.customGear);
        const gRes = rawGear
          ? resolveCustomGearMap(rawGear)
          : { resolved: {} as Record<string, CustomGearOverride> };
        targetSquad = {
          controlledId: pilotOp.id,
          teammateIds: mateOps.map((m) => m.id),
          customWeapons,
          customGear: gRes.resolved,
        };
      }

      const simSettings: OptimizerSettings = {
        ...snap.settings,
        useAccountInvestment:
          typeof args.useAccountInvestment === 'boolean'
            ? args.useAccountInvestment
            : snap.useAccountInvestment,
      };
      const evalRes = evaluateBaselineSquad(targetSquad, simSettings);
      const evalTeam = evalRes?.currentAsIs;
      if (!evalTeam) {
        throw new Error('Could not evaluate squad for combat timeline simulation.');
      }

      const sim = simulateTeamTimeline(evalTeam, simSettings, {
        durationSec,
        initialSp,
        mode,
      });

      const isReadOnly = snap.permissionMode === 'read_only';
      const navigateToTab = !isReadOnly && args.navigateToTab !== false;
      if (navigateToTab) {
        actions.setTab('squad');
        actions.triggerFionaSpotlight();
      }

      const squadNames = evalTeam.members.map((m) => m.operator.name).join(' / ');
      actions.emitFiona({
        mood: 'benchmark',
        headline: `COMBAT SIM · ${durationSec}S ${mode === 'smart' ? 'SMART' : 'BASIC-FIRST'}`,
        message: `Simulated ${squadNames} for ${durationSec}s (${formatDpsShort(sim.totalDps)} DPS, Peak 5s ${formatDpsShort(sim.peakBurstDps5s)} DPS, ${sim.staggerCount} Staggers), Endmin!`,
        diffs: [
          { label: `${formatDpsShort(sim.totalDps)} DPS`, tone: 'yellow' },
          { label: `PEAK ${formatDpsShort(sim.peakBurstDps5s)}`, tone: 'cyan' },
          { label: `${sim.staggerCount} STAGGER`, tone: 'ok' },
        ],
        tool: 'simulate_combat_timeline',
        logSummary: `Simulated ${durationSec}s ${mode} (${formatDpsShort(sim.totalDps)} DPS)`,
      });

      const keyEvents = sim.events
        .filter((e) => e.kind !== 'dot' && e.kind !== 'proc')
        .slice(0, 24)
        .map((e) => ({
          t: e.t,
          operator: e.actorName,
          kind: e.kind,
          label: e.label,
          damage: Math.round(e.damage),
          spDelta: e.spDelta,
          enemyState: e.enemyStateSnap,
        }));

      const totalSimDps = Math.max(1, sim.totalDps);
      return {
        squad: squadNames,
        mode: sim.mode,
        durationSec: sim.durationSec,
        initialSp: sim.initialSp,
        totalDps: Math.round(sim.totalDps),
        steadyStateDps: Math.round(sim.steadyStateDps),
        deltaVsSteadyPct: sim.deltaPct,
        peakBurstDps5s: Math.round(sim.peakBurstDps5s),
        peakBurstWindowStartSec: sim.peakBurstWindowStart,
        spGenerated: Math.round(sim.spGenerated),
        spSpent: Math.round(sim.spSpent),
        spOvercapped: Math.round(sim.spOvercapped),
        staggerCount: sim.staggerCount,
        staggerUptimePct: Math.round(sim.staggerUptime * 100),
        reactionCounts: sim.reactionCounts,
        members: sim.members.map((m) => ({
          name: m.operatorName,
          role: m.isControlled ? 'PILOT' : 'AI',
          dps: Math.round(m.dps.total),
          sharePct: Math.round((m.dps.total / totalSimDps) * 100),
          casts: m.casts,
        })),
        keyEvents,
      };
    }

    case 'optimize_dijiang': {
      const cur = snap.dijiangSettings;
      const next: DijiangSettings = {
        ...cur,
        roomLevels: { ...cur.roomLevels },
        trustOperatorIds: [...cur.trustOperatorIds],
        customNodeUnlocks: { ...cur.customNodeUnlocks },
      };

      if (typeof args.ownedOnly === 'boolean') next.ownedOnly = args.ownedOnly;
      if (
        args.priority === 'balanced' ||
        args.priority === 'mfg' ||
        args.priority === 'growth' ||
        args.priority === 'clues'
      ) {
        next.priorityPreset = args.priority as DijiangPriorityPreset;
      }
      if (args.shiftMode === 'two_shift_24h' || args.shiftMode === 'single_shift_peak') {
        next.shiftMode = args.shiftMode as DijiangShiftMode;
      }
      if (
        args.skillUnlockMode === 'by_level' ||
        args.skillUnlockMode === 'custom_nodes' ||
        args.skillUnlockMode === 'max_e4'
      ) {
        next.skillUnlockMode = args.skillUnlockMode as DijiangSkillUnlockMode;
      }
      if (args.mfg1Target === 'op_exp' || args.mfg1Target === 'wpn_exp') {
        next.mfg1Target = args.mfg1Target as MfgTarget;
      }
      if (args.mfg2Target === 'op_exp' || args.mfg2Target === 'wpn_exp') {
        next.mfg2Target = args.mfg2Target as MfgTarget;
      }
      if (
        args.growthTarget === 'fungi' ||
        args.growthTarget === 'plants' ||
        args.growthTarget === 'minerals'
      ) {
        next.growthTarget = args.growthTarget as GrowthTarget;
      }
      if (
        typeof args.receptionTarget === 'string' &&
        (args.receptionTarget === 'speed' || /^clue_[1-7]$/.test(args.receptionTarget))
      ) {
        next.receptionTarget = args.receptionTarget as ReceptionTarget;
      }
      if (Array.isArray(args.trustOperators)) {
        const resolvedTrust: string[] = [];
        for (const rawOp of args.trustOperators) {
          const op = resolveOperatorInput(String(rawOp ?? ''));
          if (op && BASE_DATA.operatorShipSkills[op.id] && !resolvedTrust.includes(op.id)) {
            resolvedTrust.push(op.id);
          }
        }
        next.trustOperatorIds = resolvedTrust.slice(0, 6);
      }
      const rawLevels = asRecord(args.roomLevels);
      if (rawLevels) {
        if (rawLevels.control_nexus !== undefined) {
          next.roomLevels.control_nexus = clampInt(rawLevels.control_nexus, 1, 5, next.roomLevels.control_nexus);
        }
        if (rawLevels.mfg_1 !== undefined) {
          next.roomLevels.mfg_1 = clampInt(rawLevels.mfg_1, 0, 3, next.roomLevels.mfg_1);
        }
        if (rawLevels.mfg_2 !== undefined) {
          next.roomLevels.mfg_2 = clampInt(rawLevels.mfg_2, 0, 3, next.roomLevels.mfg_2);
        }
        if (rawLevels.growth !== undefined) {
          next.roomLevels.growth = clampInt(rawLevels.growth, 0, 3, next.roomLevels.growth);
        }
        if (rawLevels.reception !== undefined) {
          next.roomLevels.reception = clampInt(rawLevels.reception, 0, 3, next.roomLevels.reception);
        }
      }
      const rawCustomNodes = asRecord(args.customNodeUnlocks);
      if (rawCustomNodes) {
        for (const [opKey, val] of Object.entries(rawCustomNodes)) {
          const op = resolveOperatorInput(opKey);
          if (!op || !Array.isArray(val) || val.length < 2) continue;
          next.customNodeUnlocks[op.id] = [
            clampInt(val[0], 0, 2, 0),
            clampInt(val[1], 0, 2, 0),
          ];
        }
      }

      const plan = optimizeDijiang(next, snap.ownedOperators, snap.operatorInvestments);
      const isReadOnly = snap.permissionMode === 'read_only';
      const navigateToTab = !isReadOnly && args.navigateToTab !== false;
      let undoId: string | undefined;
      if (!isReadOnly) {
        undoId = actions.pushUndoSnapshot(`Dijiang shifts (${next.priorityPreset})`);
        actions.setDijiangSettings(next);
        if (navigateToTab) {
          actions.setTab('base');
          actions.setBaseSubView('dijiang');
          actions.triggerFionaSpotlight();
        }
      }

      const trustNames = next.trustOperatorIds.map((id) => OPERATORS_BY_ID.get(id)?.name ?? id);
      const diffs: FionaDiffChip[] = [
        { label: `AVG PROD ${plan.avgProductionEfficiencyPct}%`, tone: 'yellow' },
        { label: `REGEN ${plan.avgNexusMoodRegenPctPerHr}%/HR`, tone: 'cyan' },
      ];
      if (trustNames.length > 0) {
        diffs.push({ label: `TRUST: ${trustNames.join(', ')}`, tone: 'ok' });
      }

      actions.emitFiona({
        mood: 'optimizer',
        headline: 'OMV DIJIANG SHIFTS OPTIMIZED',
        message:
          trustNames.length > 0
            ? `Optimized your Dijiang cabins (${plan.avgProductionEfficiencyPct}% avg prod) with ${trustNames.join(', ')} locked in Control Nexus for Trust, Endmin!`
            : `Optimized your Dijiang cabins (${plan.avgProductionEfficiencyPct}% avg 24h prod, ${formatHoursMinutes(plan.fullRecoveryHours)} full rest), Endmin!`,
        diffs,
        undoId,
        tool: 'optimize_dijiang',
        logSummary: `Optimized Dijiang (${next.priorityPreset}, ${plan.avgProductionEfficiencyPct}% avg prod)`,
      });

      return {
        settings: next,
        summary: {
          avgProductionEfficiencyPct: plan.avgProductionEfficiencyPct,
          totalMfgEfficiencyPct: plan.totalMfgEfficiencyPct,
          growthEfficiencyPct: plan.growthEfficiencyPct,
          receptionEfficiencyPct: plan.receptionEfficiencyPct,
          avgNexusMoodRegenPctPerHr: plan.avgNexusMoodRegenPctPerHr,
          fullRecoveryTime: formatHoursMinutes(plan.fullRecoveryHours),
          assignedTotalCount: plan.assignedTotalCount,
          capacityTotalCount: plan.capacityTotalCount,
        },
        rooms: plan.rooms.map((r) => ({
          room: r.label,
          level: r.level,
          target: r.targetLabel,
          effective24hEfficiencyPct: r.effective24hEfficiencyPct,
          isSustainable24h: r.isSustainable24h,
          shiftA: {
            window: r.shiftAWindow,
            hours: r.shiftAHours,
            efficiencyPct: r.shiftA.efficiencyPct,
            estWorkTime: formatHoursMinutes(r.shiftA.maxWorkHours),
            operators: r.shiftA.operatorDetails.map((o) => ({
              name: o.name,
              trustLocked: o.isTrustLocked,
              skill: o.matchingSkill ? `${o.matchingSkill.name} ${o.matchingSkill.postfix}` : null,
            })),
          },
          shiftB: {
            window: r.shiftBWindow,
            hours: r.shiftBHours,
            efficiencyPct: r.shiftB.efficiencyPct,
            estWorkTime: formatHoursMinutes(r.shiftB.maxWorkHours),
            operators: r.shiftB.operatorDetails.map((o) => ({
              name: o.name,
              trustLocked: o.isTrustLocked,
              skill: o.matchingSkill ? `${o.matchingSkill.name} ${o.matchingSkill.postfix}` : null,
            })),
          },
        })),
        topUnlockRecommendations: plan.unlockRecommendations.slice(0, 4).map((u) => ({
          operator: u.operatorName,
          room: u.roomLabel,
          skill: u.impactSummary,
          readyNow: !u.needsPromotion,
        })),
      };
    }

    case 'optimize_outposts': {
      const cur = snap.outpostSettings;
      const next: OutpostSettings = {
        ...cur,
        maxedOutpostIds: [...cur.maxedOutpostIds],
        unlockedRegions: [...cur.unlockedRegions],
      };

      if (typeof args.ownedOnly === 'boolean') next.ownedOnly = args.ownedOnly;
      if (args.mode === 'max_stock_bills' || args.mode === 'leveling_all') {
        next.mode = args.mode;
      }
      if (Array.isArray(args.unlockedRegions)) {
        const valid = args.unlockedRegions.filter(
          (r): r is string => r === 'Valley IV' || r === 'Wuling'
        );
        if (valid.length > 0) {
          next.unlockedRegions = valid;
          if (!Array.isArray(args.unlockedOutposts)) {
            next.unlockedOutpostIds = undefined;
          }
        }
      }
      if (Array.isArray(args.maxedOutposts)) {
        const matchedIds: string[] = [];
        for (const rawName of args.maxedOutposts) {
          const q = String(rawName ?? '').trim().toLowerCase();
          const hit = BASE_DATA.outposts.find(
            (o) => o.id.toLowerCase() === q || o.name.toLowerCase().includes(q)
          );
          if (hit && !matchedIds.includes(hit.id)) matchedIds.push(hit.id);
        }
        next.maxedOutpostIds = matchedIds;
      }

      if (Array.isArray(args.unlockedOutposts)) {
        const matchedIds: string[] = [];
        for (const rawName of args.unlockedOutposts) {
          const q = String(rawName ?? '').trim().toLowerCase();
          const hit = BASE_DATA.outposts.find(
            (o) => o.id.toLowerCase() === q || o.name.toLowerCase().includes(q)
          );
          if (hit && !matchedIds.includes(hit.id)) matchedIds.push(hit.id);
        }
        if (matchedIds.length > 0) {
          next.unlockedOutpostIds =
            matchedIds.length >= BASE_DATA.outposts.length ? undefined : matchedIds;
          const derivedRegions = [
            ...new Set(
              BASE_DATA.outposts
                .filter((o) => matchedIds.includes(o.id))
                .map((o) => o.region)
            ),
          ];
          if (derivedRegions.length > 0) next.unlockedRegions = derivedRegions;
        }
      }

      const plan = optimizeOutposts(next, snap.ownedOperators);
      const isReadOnly = snap.permissionMode === 'read_only';
      const navigateToTab = !isReadOnly && args.navigateToTab !== false;
      let undoId: string | undefined;
      if (!isReadOnly) {
        undoId = actions.pushUndoSnapshot(`Outpost liaisons (${plan.assignments.length} outposts)`);
        actions.setOutpostSettings(next);
        if (navigateToTab) {
          actions.setTab('base');
          actions.setBaseSubView('outposts');
          actions.triggerFionaSpotlight();
        }
      }

      actions.emitFiona({
        mood: 'optimizer',
        headline: 'OUTPOST LIAISONS OPTIMIZED',
        message: `Assigned optimal liaisons across ${plan.assignments.length} outposts (+${plan.totalProfitBonusPct}% Stock Bills, +${plan.totalSpeedBonusPct}% Order Speed), Endmin!`,
        diffs: [
          { label: `${plan.totalMatchedSlots}/${plan.maxPossibleSlots} SLOTS`, tone: 'yellow' },
          { label: `+${plan.totalProfitBonusPct}% BILLS`, tone: 'ok' },
          { label: `+${plan.totalSpeedBonusPct}% SPEED`, tone: 'cyan' },
        ],
        undoId,
        tool: 'optimize_outposts',
        logSummary: `Optimized ${plan.assignments.length} outposts (+${plan.totalProfitBonusPct}% Bills)`,
      });

      return {
        settings: next,
        summary: {
          totalMatchedSlots: plan.totalMatchedSlots,
          maxPossibleSlots: plan.maxPossibleSlots,
          totalProfitBonusPct: plan.totalProfitBonusPct,
          totalSpeedBonusPct: plan.totalSpeedBonusPct,
          totalExpBonusPct: plan.totalExpBonusPct,
        },
        assignments: plan.assignments.map((a) => ({
          region: a.outpost.region,
          outpost: a.outpost.name,
          isMaxed: a.isMaxed,
          liaison: a.assigned?.operatorName ?? null,
          matchedSlots: a.assigned?.activeMatchedCount ?? 0,
          profitBonusPct: a.assigned?.profitBonusPct ?? 0,
          speedBonusPct: a.assigned?.speedBonusPct ?? 0,
          expBonusPct: a.isMaxed ? 0 : (a.assigned?.expBonusPct ?? 0),
          matchedTraits: (a.assigned?.slotMatches ?? [])
            .filter((sm) => sm.matched && !sm.ignoredBecauseMaxed)
            .map((sm) => `${sm.slot.name} (${sm.matchedTagName})`),
        })),
      };
    }
  }
}

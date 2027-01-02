import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  BookOpen,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Lock,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { CopilotClient, type CopilotClientState } from './copilot/copilotClient';
import type {
  CopilotDispatchActions,
  CopilotPlannerSnapshot,
  UndoSnapshot,
} from './copilot/copilotCommandHandler';
import type {
  CopilotActionLogEntry,
  CopilotPermissionMode,
  FionaDiffChip,
  FionaMood,
  FionaTransmission,
} from './copilot/copilotTypes';
import { DEFAULT_DIJIANG_SETTINGS } from './engine/dijiangOptimizer';
import { DEFAULT_OUTPOST_SETTINGS } from './engine/outpostOptimizer';
import { GAME_DATA, OPERATORS_BY_ID, WEAPONS_BY_ID } from './engine/optimizer';
import {
  computeUpgradeLadderAsync,
  evaluateBaselineSquadAsync,
  findBestTeamsAsync,
  findGlobalExtremeTeamsAsync,
} from './engine/workerClient';
import { mergeSyncIntoRoster } from './sync/accountSync';
import { decodeShareHash, encodeShareHash } from './sync/shareState';
import type {
  AccountSyncProfile,
  BaselineEvalResult,
  BaselineSquad,
  DijiangSettings,
  FindBestTeamsResult,
  GearArtifice,
  GlobalExtremeTeamsResult,
  LevelPreset,
  OperatorInvestment,
  OptimizerSettings,
  OutpostSettings,
  PotentialMode,
  RoleMode,
  RosterPoolMode,
  SavedSquadPreset,
  TargetMode,
  TeamResult,
  UpgradeLadderResult,
  WeaponPoolMode,
} from './types';
import { getOperatorIconUrl } from './ui/assets';
import {
  AccountSyncModal,
  type AccountSyncApplyOptions,
  type ManifestImportPayload,
} from './ui/components/AccountSyncModal';
import { EndfieldTargetLock } from './ui/components/EndfieldTargetLock';
import { AboutModal, type AboutModalTab } from './ui/components/AboutModal';
import { CopilotPopover } from './ui/components/CopilotPopover';
import { FionaCommsToast } from './ui/components/FionaCommsToast';
import { KitInspectorModal } from './ui/components/KitInspectorModal';
import { OperatorBuildModal } from './ui/components/OperatorBuildModal';
import { WeaponInspectorModal } from './ui/components/WeaponInspectorModal';
import { OperatorPlate } from './ui/components/OperatorPlate';
import { PilotSelectorModal } from './ui/components/PilotSelectorModal';
import { SectionHeader } from './ui/components/SectionHeader';
import { ELEMENT_STYLES, formatDeltaPct, formatDps } from './ui/constants';
import {
  ElementIcon,
  EndfieldLogoMark,
  ProfessionIcon,
} from './ui/icons/EndfieldIcons';
import type { BaseSubView } from './ui/BaseView';
import type { SquadSubView } from './ui/MySquadView';
import { TeamDetail } from './ui/TeamDetail';

const BaseView = lazy(() => import('./ui/BaseView').then((m) => ({ default: m.BaseView })));
const GlobalMetaView = lazy(() =>
  import('./ui/GlobalMetaView').then((m) => ({ default: m.GlobalMetaView }))
);
const MySquadView = lazy(() =>
  import('./ui/MySquadView').then((m) => ({ default: m.MySquadView }))
);
const RosterView = lazy(() =>
  import('./ui/RosterView').then((m) => ({ default: m.RosterView }))
);

type AppTab = 'optimizer' | 'squad' | 'roster' | 'meta' | 'base';

const TAB_TO_PATH: Record<AppTab, string> = {
  optimizer: '/',
  squad: '/squad',
  roster: '/manifest',
  meta: '/meta',
  base: '/base',
};

const TAB_TITLES: Record<AppTab, string> = {
  optimizer:
    'Endmin.dev — Arknights: Endfield Team Optimizer, Tier List & OMV Dijiang Base Calculator',
  squad: 'My Squad & Upgrade ROI Planner — Endmin.dev | Arknights: Endfield',
  roster: 'Operator & Armory Manifest (Enka / SKPORT Sync) — Endmin.dev | Arknights: Endfield',
  meta: 'Arknights: Endfield Tier List & 58,905-Squad Meta Leaderboard — Endmin.dev',
  base: 'OMV Dijiang 24h Shift & Outpost Liaison Calculator — Endmin.dev | Arknights: Endfield',
};

function pathnameToTab(pathname: string): AppTab {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/squad') return 'squad';
  if (clean === '/manifest') return 'roster';
  if (clean === '/meta') return 'meta';
  if (clean === '/base') return 'base';
  return 'optimizer';
}

const STORAGE_KEY_V2 = 'endfield-planner-state-v2';
const STORAGE_KEY_V1 = 'endfield-planner-state-v1';

type EnemyPreset = 'standard' | 'weak' | 'high_res' | 'high_def';

interface SavedState {
  ownedOperators: string[];
  ownedWeapons: string[];
  operatorPotentials: Record<string, number>;
  weaponPotentials: Record<string, number>;
  weaponCopies: Record<string, number>;
  weaponCopyPotentials: Record<string, number[]>;
  operatorInvestments: Record<string, OperatorInvestment>;
  useAccountInvestment: boolean;
  savedPresets: SavedSquadPreset[];
  activePresetId: string | null;
  lastSyncProfile: AccountSyncProfile | null;
  baseline: BaselineSquad;
  controlledId: string;
  rosterMode: RosterPoolMode;
  weaponMode: WeaponPoolMode;
  potentialMode: PotentialMode;
  weaponHasEssence: boolean;
  gearArtifice: GearArtifice;
  requireSustain: boolean;
  enemyPreset: EnemyPreset;
  uniqueSixStarWeapons: boolean;
  roleMode: RoleMode;
  targetMode: TargetMode;
  levelPreset: LevelPreset;
  lockedTeammates: string[];
  excludedOperators: string[];
  dijiangSettings?: DijiangSettings;
  outpostSettings?: OutpostSettings;
}

const DEFAULT_BASELINE: BaselineSquad = {
  controlledId: 'chr_0004_pelica',
  teammateIds: ['chr_0003_endminf', 'chr_0005_chen', 'chr_0006_wolfgd'],
  customWeapons: {},
  customGear: {},
};

const ENEMY_PRESET_MAP: Record<
  EnemyPreset,
  { def: number; res: number; shortLabel: string; label: string }
> = {
  standard: {
    def: 100,
    res: 20,
    shortLabel: 'BOSS 100/20',
    label: 'Standard Boss (DEF 100 / RES 20)',
  },
  weak: {
    def: 100,
    res: 0,
    shortLabel: 'WEAK 100/0',
    label: 'Weak Boss (DEF 100 / RES 0)',
  },
  high_res: {
    def: 100,
    res: 40,
    shortLabel: 'HI-RES 100/40',
    label: 'High RES Boss (DEF 100 / RES 40)',
  },
  high_def: {
    def: 200,
    res: 20,
    shortLabel: 'HI-DEF 200/20',
    label: 'High DEF Boss (DEF 200 / RES 20)',
  },
};

function defaultSavedState(): SavedState {
  return {
    ownedOperators: [],
    ownedWeapons: [],
    operatorPotentials: {},
    weaponPotentials: {},
    weaponCopies: {},
    weaponCopyPotentials: {},
    operatorInvestments: {},
    useAccountInvestment: false,
    savedPresets: [],
    activePresetId: null,
    lastSyncProfile: null,
    baseline: DEFAULT_BASELINE,
    controlledId: 'chr_0004_pelica',
    rosterMode: 'all',
    weaponMode: 'all',
    potentialMode: 'mine',
    weaponHasEssence: true,
    gearArtifice: 'max',
    requireSustain: false,
    enemyPreset: 'standard',
    uniqueSixStarWeapons: true,
    roleMode: 'pilot',
    targetMode: 'boss',
    levelPreset: 'lv90',
    lockedTeammates: [],
    excludedOperators: [],
    dijiangSettings: DEFAULT_DIJIANG_SETTINGS,
    outpostSettings: DEFAULT_OUTPOST_SETTINGS,
  };
}

function loadSavedState(): SavedState {
  const defaults = defaultSavedState();
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY_V2) || localStorage.getItem(STORAGE_KEY_V1);
    if (!raw) return defaults;
    const p = JSON.parse(raw);

    const validControlled =
      typeof p.controlledId === 'string' && OPERATORS_BY_ID.has(p.controlledId)
        ? p.controlledId
        : defaults.controlledId;

    const validPreset: EnemyPreset =
      p.enemyPreset === 'standard' ||
      p.enemyPreset === 'weak' ||
      p.enemyPreset === 'high_res' ||
      p.enemyPreset === 'high_def'
        ? p.enemyPreset
        : defaults.enemyPreset;

    return {
      ownedOperators: Array.isArray(p.ownedOperators)
        ? p.ownedOperators
        : defaults.ownedOperators,
      ownedWeapons: Array.isArray(p.ownedWeapons)
        ? p.ownedWeapons
        : defaults.ownedWeapons,
      operatorPotentials:
        p.operatorPotentials && typeof p.operatorPotentials === 'object'
          ? p.operatorPotentials
          : {},
      weaponPotentials:
        p.weaponPotentials && typeof p.weaponPotentials === 'object'
          ? p.weaponPotentials
          : {},
      weaponCopies:
        p.weaponCopies && typeof p.weaponCopies === 'object' ? p.weaponCopies : {},
      weaponCopyPotentials:
        p.weaponCopyPotentials && typeof p.weaponCopyPotentials === 'object'
          ? p.weaponCopyPotentials
          : {},
      operatorInvestments:
        p.operatorInvestments && typeof p.operatorInvestments === 'object'
          ? p.operatorInvestments
          : {},
      useAccountInvestment: Boolean(p.useAccountInvestment),
      savedPresets: Array.isArray(p.savedPresets) ? p.savedPresets : [],
      activePresetId: typeof p.activePresetId === 'string' ? p.activePresetId : null,
      lastSyncProfile:
        p.lastSyncProfile && typeof p.lastSyncProfile === 'object'
          ? p.lastSyncProfile
          : null,
      baseline:
        p.baseline && typeof p.baseline === 'object'
          ? {
              controlledId:
                OPERATORS_BY_ID.has(p.baseline.controlledId)
                  ? p.baseline.controlledId
                  : defaults.baseline.controlledId,
              teammateIds:
                Array.isArray(p.baseline.teammateIds) &&
                p.baseline.teammateIds.length === 3
                  ? p.baseline.teammateIds
                  : defaults.baseline.teammateIds,
              customWeapons: p.baseline.customWeapons || {},
              customGear: p.baseline.customGear || {},
            }
          : defaults.baseline,
      controlledId: validControlled,
      rosterMode: p.rosterMode === 'owned' ? 'owned' : 'all',
      weaponMode:
        p.weaponMode === 'no_6star' || p.weaponMode === 'owned'
          ? p.weaponMode
          : 'all',
      potentialMode:
        p.potentialMode === 'all_p0' || p.potentialMode === 'all_p5'
          ? p.potentialMode
          : 'mine',
      weaponHasEssence:
        typeof p.weaponHasEssence === 'boolean'
          ? p.weaponHasEssence
          : defaults.weaponHasEssence,
      gearArtifice: p.gearArtifice === 'base' ? 'base' : 'max',
      requireSustain: Boolean(p.requireSustain),
      enemyPreset: validPreset,
      uniqueSixStarWeapons:
        typeof p.uniqueSixStarWeapons === 'boolean'
          ? p.uniqueSixStarWeapons
          : true,
      roleMode: p.roleMode === 'auto_pilot' ? 'auto_pilot' : 'pilot',
      targetMode: p.targetMode === 'aoe' ? 'aoe' : 'boss',
      levelPreset: p.levelPreset === 'lv80' ? 'lv80' : 'lv90',
      lockedTeammates: Array.isArray(p.lockedTeammates)
        ? p.lockedTeammates
        : [],
      excludedOperators: Array.isArray(p.excludedOperators)
        ? p.excludedOperators
        : [],
      dijiangSettings:
        p.dijiangSettings && typeof p.dijiangSettings === 'object'
          ? {
              ...DEFAULT_DIJIANG_SETTINGS,
              ...p.dijiangSettings,
              roomLevels: {
                ...DEFAULT_DIJIANG_SETTINGS.roomLevels,
                ...(p.dijiangSettings.roomLevels || {}),
              },
              trustOperatorIds: Array.isArray(p.dijiangSettings.trustOperatorIds)
                ? p.dijiangSettings.trustOperatorIds
                : [],
              customNodeUnlocks:
                p.dijiangSettings.customNodeUnlocks &&
                typeof p.dijiangSettings.customNodeUnlocks === 'object'
                  ? p.dijiangSettings.customNodeUnlocks
                  : {},
            }
          : DEFAULT_DIJIANG_SETTINGS,
      outpostSettings:
        p.outpostSettings && typeof p.outpostSettings === 'object'
          ? {
              ...DEFAULT_OUTPOST_SETTINGS,
              ...p.outpostSettings,
              maxedOutpostIds: Array.isArray(p.outpostSettings.maxedOutpostIds)
                ? p.outpostSettings.maxedOutpostIds
                : [],
              unlockedRegions:
                Array.isArray(p.outpostSettings.unlockedRegions) &&
                p.outpostSettings.unlockedRegions.length > 0
                  ? p.outpostSettings.unlockedRegions
                  : DEFAULT_OUTPOST_SETTINGS.unlockedRegions,
              unlockedOutpostIds: Array.isArray(p.outpostSettings.unlockedOutpostIds)
                ? p.outpostSettings.unlockedOutpostIds.filter(
                    (id: unknown): id is string => typeof id === 'string' && id.trim().length > 0
                  )
                : undefined,
            }
          : DEFAULT_OUTPOST_SETTINGS,
    };
  } catch {
    return defaults;
  }
}

export default function App() {
  const initial = useMemo(() => loadSavedState(), []);
  const [tab, setTab] = useState<AppTab>(() =>
    typeof window !== 'undefined' ? pathnameToTab(window.location.pathname) : 'optimizer'
  );
  const [squadSubView, setSquadSubView] = useState<SquadSubView>('dossier');
  const [baseSubView, setBaseSubView] = useState<BaseSubView>('dijiang');
  const [dijiangSettings, setDijiangSettings] = useState<DijiangSettings>(
    initial.dijiangSettings ?? DEFAULT_DIJIANG_SETTINGS
  );
  const [outpostSettings, setOutpostSettings] = useState<OutpostSettings>(
    initial.outpostSettings ?? DEFAULT_OUTPOST_SETTINGS
  );
  const [fionaHighlightKey, setFionaHighlightKey] = useState<number>(0);
  const fionaHighlightTimerRef = useRef<number | null>(null);
  const triggerFionaHighlight = useCallback(() => {
    if (fionaHighlightTimerRef.current !== null) {
      window.clearTimeout(fionaHighlightTimerRef.current);
    }
    setFionaHighlightKey((k) => k + 1);
    fionaHighlightTimerRef.current = window.setTimeout(() => {
      setFionaHighlightKey(0);
      fionaHighlightTimerRef.current = null;
    }, 1350);
  }, []);

  // Sync clean 5-route pathnames (/, /squad, /manifest, /meta, /base) without page reload
  useEffect(() => {
    if (typeof window === 'undefined') return;
    document.title = TAB_TITLES[tab];
    const targetPath = TAB_TO_PATH[tab];
    const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
    if (currentPath !== targetPath) {
      window.history.pushState({ tab }, '', `${targetPath}${window.location.search}${window.location.hash}`);
    }
  }, [tab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setTab(pathnameToTab(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const [activeUplink, setActiveUplink] = useState<{
    tool: string;
    phase: 'executing' | 'synced';
  } | null>(null);
  const uplinkClearTimerRef = useRef<number | null>(null);

  // Persisted user manifest & baseline
  const [ownedOperators, setOwnedOperators] = useState<string[]>(initial.ownedOperators);
  const [ownedWeapons, setOwnedWeapons] = useState<string[]>(initial.ownedWeapons);
  const [operatorPotentials, setOperatorPotentials] = useState<Record<string, number>>(
    initial.operatorPotentials
  );
  const [weaponPotentials, setWeaponPotentials] = useState<Record<string, number>>(
    initial.weaponPotentials
  );
  const [weaponCopies, setWeaponCopies] = useState<Record<string, number>>(
    initial.weaponCopies
  );
  const [weaponCopyPotentials, setWeaponCopyPotentials] = useState<Record<string, number[]>>(
    initial.weaponCopyPotentials
  );
  const [operatorInvestments, setOperatorInvestments] = useState<
    Record<string, OperatorInvestment>
  >(initial.operatorInvestments);
  const [useAccountInvestment, setUseAccountInvestment] = useState<boolean>(
    initial.useAccountInvestment
  );
  const [savedPresets, setSavedPresets] = useState<SavedSquadPreset[]>(initial.savedPresets);
  const [activePresetId, setActivePresetId] = useState<string | null>(initial.activePresetId);
  const [lastSyncProfile, setLastSyncProfile] = useState<AccountSyncProfile | null>(
    initial.lastSyncProfile
  );
  const [baseline, setBaseline] = useState<BaselineSquad>(initial.baseline);
  const [controlledId, setControlledId] = useState<string>(initial.controlledId);

  // Persisted optimizer parameters
  const [rosterMode, setRosterMode] = useState<RosterPoolMode>(initial.rosterMode);
  const [weaponMode, setWeaponMode] = useState<WeaponPoolMode>(initial.weaponMode);
  const [potentialMode, setPotentialMode] = useState<PotentialMode>(initial.potentialMode);
  const [weaponHasEssence, setWeaponHasEssence] = useState<boolean>(initial.weaponHasEssence);
  const [gearArtifice, setGearArtifice] = useState<GearArtifice>(initial.gearArtifice);
  const [requireSustain, setRequireSustain] = useState<boolean>(initial.requireSustain);
  const [enemyPreset, setEnemyPreset] = useState<EnemyPreset>(initial.enemyPreset);
  const [roleMode, setRoleMode] = useState<RoleMode>(initial.roleMode);
  const [targetMode, setTargetMode] = useState<TargetMode>(initial.targetMode);
  const [levelPreset, setLevelPreset] = useState<LevelPreset>(initial.levelPreset);
  const [lockedTeammates, setLockedTeammates] = useState<string[]>(initial.lockedTeammates);
  const [excludedOperators, setExcludedOperators] = useState<string[]>(
    initial.excludedOperators
  );

  // UI state
  const [optimizerMode, setOptimizerMode] = useState<'focus' | 'account_best'>('focus');
  const [optimizerAccountReality, setOptimizerAccountReality] = useState<boolean>(false);
  const [accountBestUniquePilots, setAccountBestUniquePilots] = useState<boolean>(false);
  const [paramsOpen, setParamsOpen] = useState<boolean>(false);
  const [pilotModalOpen, setPilotModalOpen] = useState<boolean>(false);
  const [syncModalOpen, setSyncModalOpen] = useState<boolean>(false);
  const [aboutTab, setAboutTab] = useState<AboutModalTab | null>(null);
  const [mobileSquadsOpen, setMobileSquadsOpen] = useState<boolean>(false);
  const [showAllSquads, setShowAllSquads] = useState<boolean>(false);
  const [inspectKitOpId, setInspectKitOpId] = useState<string | null>(null);
  const [editBuildOpId, setEditBuildOpId] = useState<string | null>(null);
  const [inspectWeaponId, setInspectWeaponId] = useState<string | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [shareCopied, setShareCopied] = useState<boolean>(false);
  const [sharedBanner, setSharedBanner] = useState<string | null>(null);
  const [quickStartDismissed, setQuickStartDismissed] = useState<boolean>(false);

  // Live AI Co-Pilot + Fiona Comms HUD + 15-step Auto-Undo stack
  const copilotClientRef = useRef<CopilotClient | null>(null);
  const channelSeqRef = useRef<number>(1);
  const [copilotState, setCopilotState] = useState<CopilotClientState>({
    status: 'offline',
    permissionMode: 'view_edit',
    roomId: null,
    pairToken: null,
    clientName: null,
    pairedAt: null,
    expiresInSec: null,
    error: null,
    reconnectAttempt: 0,
  });
  const [actionLog, setActionLog] = useState<CopilotActionLogEntry[]>([]);
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [fionaTransmission, setFionaTransmission] =
    useState<FionaTransmission | null>(null);

  // Async Web Worker results
  const [searchResult, setSearchResult] = useState<FindBestTeamsResult>({
    teams: [],
    evaluatedCount: 0,
    elapsedMs: 0,
  });
  const [isSearching, setIsSearching] = useState<boolean>(true);
  const [accountBestResult, setAccountBestResult] = useState<GlobalExtremeTeamsResult>({
    bestTeams: [],
    worstTeams: [],
    bestUniquePilots: [],
    worstUniquePilots: [],
    evaluatedSquads: 0,
    evaluatedCount: 0,
    elapsedMs: 0,
  });
  const [isAccountBestSearching, setIsAccountBestSearching] = useState<boolean>(false);
  const [baselineEval, setBaselineEval] = useState<BaselineEvalResult | null>(null);
  const [isBaselineComputing, setIsBaselineComputing] = useState<boolean>(true);
  const [upgradeResult, setUpgradeResult] = useState<UpgradeLadderResult | null>(null);
  const [isUpgradesComputing, setIsUpgradesComputing] = useState<boolean>(false);

  // Hydrate shared build link (`#s=...`) on initial mount
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash || !hash.includes('s=')) return;
    const shared = decodeShareHash(hash);
    if (!shared) return;
    if (OPERATORS_BY_ID.has(shared.controlledId)) {
      const validMates = shared.teammateIds.filter(
        (id) => OPERATORS_BY_ID.has(id) && id !== shared.controlledId
      );
      if (validMates.length === 3) {
        setBaseline({
          controlledId: shared.controlledId,
          teammateIds: validMates,
          customWeapons: shared.customWeapons || {},
          customGear: shared.customGear || {},
        });
        setControlledId(shared.controlledId);
        if (shared.operatorPotentials) {
          setOperatorPotentials((prev) => ({ ...prev, ...shared.operatorPotentials }));
        }
        if (shared.weaponPotentials) {
          setWeaponPotentials((prev) => ({ ...prev, ...shared.weaponPotentials }));
        }
        if (shared.roleMode) setRoleMode(shared.roleMode);
        if (shared.targetMode) setTargetMode(shared.targetMode);
        if (shared.levelPreset) setLevelPreset(shared.levelPreset);
        setTab('squad');
        setSquadSubView('dossier');
        const names = [shared.controlledId, ...validMates]
          .map((id) => OPERATORS_BY_ID.get(id)?.name || id)
          .join(' + ');
        setSharedBanner(`LOADED SHARED SQUAD: ${names}`);
        // Clean hash so reloads stay on user's saved state
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, []);

  // Persist ALL user & tuning state to localStorage
  useEffect(() => {
    try {
      const payload: SavedState = {
        ownedOperators,
        ownedWeapons,
        operatorPotentials,
        weaponPotentials,
        weaponCopies,
        weaponCopyPotentials,
        operatorInvestments,
        useAccountInvestment,
        savedPresets,
        activePresetId,
        lastSyncProfile,
        baseline,
        controlledId,
        rosterMode,
        weaponMode,
        potentialMode,
        weaponHasEssence,
        gearArtifice,
        requireSustain,
        enemyPreset,
        uniqueSixStarWeapons: true,
        roleMode,
        targetMode,
        levelPreset,
        lockedTeammates,
        excludedOperators,
        dijiangSettings,
        outpostSettings,
      };
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(payload));
    } catch {
      // ignore storage quota/privacy errors
    }
  }, [
    ownedOperators,
    ownedWeapons,
    operatorPotentials,
    weaponPotentials,
    weaponCopies,
    weaponCopyPotentials,
    operatorInvestments,
    useAccountInvestment,
    savedPresets,
    activePresetId,
    lastSyncProfile,
    baseline,
    controlledId,
    rosterMode,
    weaponMode,
    potentialMode,
    weaponHasEssence,
    gearArtifice,
    requireSustain,
    enemyPreset,
    roleMode,
    targetMode,
    levelPreset,
    lockedTeammates,
    excludedOperators,
    dijiangSettings,
    outpostSettings,
  ]);

  const settings: OptimizerSettings = useMemo(() => {
    const enemy = ENEMY_PRESET_MAP[enemyPreset];
    return {
      rosterMode,
      weaponMode,
      weaponInvestment: weaponHasEssence ? 'p0_essence' : 'no_essence',
      potentialMode,
      weaponHasEssence,
      gearArtifice,
      enemyDef: enemy.def,
      enemyRes: enemy.res,
      requireSustain,
      lockedTeammates: lockedTeammates.filter((id) => id !== controlledId),
      excludedOperators: excludedOperators.filter((id) => id !== controlledId),
      ownedOperators,
      ownedWeapons,
      operatorPotentials,
      weaponPotentials,
      uniqueSixStarWeapons: true,
      weaponCopies,
      weaponCopyPotentials,
      roleMode,
      targetMode,
      levelPreset,
      operatorInvestments,
      useAccountInvestment,
    };
  }, [
    rosterMode,
    weaponMode,
    potentialMode,
    weaponHasEssence,
    gearArtifice,
    enemyPreset,
    requireSustain,
    lockedTeammates,
    excludedOperators,
    ownedOperators,
    ownedWeapons,
    operatorPotentials,
    weaponPotentials,
    weaponCopies,
    weaponCopyPotentials,
    roleMode,
    targetMode,
    levelPreset,
    operatorInvestments,
    useAccountInvestment,
    controlledId,
  ]);

  const hasSyncedInvestment = Object.keys(operatorInvestments).length > 0;
  const isAccountBestMode = optimizerMode === 'account_best';
  const isOptimizerRealityActive = optimizerAccountReality && hasSyncedInvestment;

  // Effective settings for 01 OPTIMIZER:
  // - Always enforces real Manifest 1x-4x 6-star weapon copy counts (`uniqueSixStarWeapons: true`).
  // - Account Reality strictly locks to Owned Ops + Owned Weapons + My Potentials + Synced stats.
  // - My Account Best strictly uses Owned Ops + Owned Weapons + My Potentials (at Farmable Max Lv90/Sk12/3+1 Gear unless Account Reality is ON).
  const optimizerSettings: OptimizerSettings = useMemo(() => {
    if (isOptimizerRealityActive) {
      return {
        ...settings,
        rosterMode: 'owned',
        weaponMode: 'owned',
        potentialMode: 'mine',
        uniqueSixStarWeapons: true,
        gearArtifice: 'base',
        weaponHasEssence: false,
        weaponInvestment: 'no_essence',
        useAccountInvestment: true,
        roleMode: isAccountBestMode ? 'auto_pilot' : settings.roleMode,
        lockedTeammates: isAccountBestMode
          ? lockedTeammates
          : lockedTeammates.filter((id) => id !== controlledId),
        excludedOperators: isAccountBestMode
          ? excludedOperators
          : excludedOperators.filter((id) => id !== controlledId),
      };
    }
    if (isAccountBestMode) {
      return {
        ...settings,
        rosterMode: 'owned',
        weaponMode: 'owned',
        potentialMode: 'mine',
        uniqueSixStarWeapons: true,
        levelPreset: 'lv90',
        gearArtifice: 'max',
        weaponHasEssence: true,
        weaponInvestment: 'p0_essence',
        useAccountInvestment: false,
        roleMode: 'auto_pilot',
        lockedTeammates,
        excludedOperators,
      };
    }
    return {
      ...settings,
      uniqueSixStarWeapons: true,
      useAccountInvestment: false,
    };
  }, [
    settings,
    isOptimizerRealityActive,
    isAccountBestMode,
    lockedTeammates,
    excludedOperators,
    controlledId,
  ]);

  // Web Worker: Focus Squad Optimizer search
  useEffect(() => {
    if (tab !== 'optimizer' || isAccountBestMode) return;
    let cancelled = false;
    setIsSearching(true);
    findBestTeamsAsync(controlledId, optimizerSettings, 12)
      .then((res) => {
        if (cancelled || !res) return;
        setSearchResult(res);
        setIsSearching(false);
      })
      .catch(() => {
        if (!cancelled) setIsSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, isAccountBestMode, controlledId, optimizerSettings]);

  // Web Worker: My Account Best Scanner (scans all combos of owned ops + owned weapons + my potentials)
  useEffect(() => {
    if (tab !== 'optimizer' || !isAccountBestMode) return;
    if (ownedOperators.length < 4) {
      setAccountBestResult({
        bestTeams: [],
        worstTeams: [],
        bestUniquePilots: [],
        worstUniquePilots: [],
        evaluatedSquads: 0,
        evaluatedCount: 0,
        elapsedMs: 0,
      });
      setIsAccountBestSearching(false);
      return;
    }
    let cancelled = false;
    setIsAccountBestSearching(true);
    findGlobalExtremeTeamsAsync(optimizerSettings, 15)
      .then((res) => {
        if (cancelled || !res) return;
        setAccountBestResult(res);
        setIsAccountBestSearching(false);
      })
      .catch(() => {
        if (!cancelled) setIsAccountBestSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, isAccountBestMode, ownedOperators.length, optimizerSettings]);

  // Dedicated, self-contained settings for 02 MY SQUAD & Baseline evaluation — NEVER affected by 01 OPTIMIZER filters!
  const mySquadSettings: OptimizerSettings = useMemo(
    () => ({
      rosterMode: 'all',
      weaponMode: ownedWeapons.length > 0 ? 'owned' : 'all',
      weaponInvestment: 'p0_essence',
      potentialMode: 'mine',
      weaponHasEssence: true,
      gearArtifice: 'max',
      enemyDef: 100,
      enemyRes: 20,
      requireSustain: false,
      lockedTeammates: [],
      excludedOperators: [],
      ownedOperators,
      ownedWeapons,
      operatorPotentials,
      weaponPotentials,
      uniqueSixStarWeapons: true,
      weaponCopies,
      weaponCopyPotentials,
      roleMode: 'pilot',
      targetMode: 'boss',
      levelPreset: 'lv90',
      operatorInvestments,
      useAccountInvestment: hasSyncedInvestment,
    }),
    [
      ownedOperators,
      ownedWeapons,
      operatorPotentials,
      weaponPotentials,
      weaponCopies,
      weaponCopyPotentials,
      operatorInvestments,
      hasSyncedInvestment,
    ]
  );

  // Web Worker: Persistent Baseline Evaluator (uses self-contained mySquadSettings, never 01 OPTIMIZER filters)
  useEffect(() => {
    if (tab === 'roster') return;
    let cancelled = false;
    setIsBaselineComputing(true);
    evaluateBaselineSquadAsync(baseline, mySquadSettings)
      .then((res) => {
        if (cancelled || res === null) return;
        setBaselineEval(res);
        setIsBaselineComputing(false);
      })
      .catch(() => {
        if (!cancelled) setIsBaselineComputing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, baseline, mySquadSettings]);

  // Web Worker: DPS-per-Effort Upgrade Ladder (uses self-contained mySquadSettings, never 01 OPTIMIZER filters)
  useEffect(() => {
    if (tab !== 'squad') return;
    let cancelled = false;
    setIsUpgradesComputing(true);
    computeUpgradeLadderAsync(baseline, mySquadSettings)
      .then((res) => {
        if (cancelled || !res) return;
        setUpgradeResult(res);
        setIsUpgradesComputing(false);
      })
      .catch(() => {
        if (!cancelled) setIsUpgradesComputing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, baseline, mySquadSettings]);

  const optimizerTeams: TeamResult[] = useMemo(() => {
    if (isAccountBestMode) {
      return accountBestUniquePilots
        ? accountBestResult.bestUniquePilots
        : accountBestResult.bestTeams;
    }
    return searchResult.teams;
  }, [isAccountBestMode, accountBestUniquePilots, accountBestResult, searchResult.teams]);

  const isOptimizerBusy = isAccountBestMode ? isAccountBestSearching : isSearching;

  const selectedTeam: TeamResult | null = useMemo(() => {
    if (!optimizerTeams.length) return null;
    return optimizerTeams.find((t) => t.id === selectedTeamId) || optimizerTeams[0];
  }, [optimizerTeams, selectedTeamId]);

  const controlledOp = OPERATORS_BY_ID.get(controlledId) || GAME_DATA.operators[0];
  const ownedOpSet = useMemo(() => new Set(ownedOperators), [ownedOperators]);
  const ownedWpnSet = useMemo(() => new Set(ownedWeapons), [ownedWeapons]);
  const isFocusUnowned =
    (rosterMode === 'owned' || isOptimizerRealityActive) && !ownedOpSet.has(controlledOp.id);
  const focusEl = ELEMENT_STYLES[controlledOp.element];

  const handlePinTeamAsBaseline = (team: TeamResult) => {
    const mates = team.memberIds.filter((id) => id !== team.controlledId);
    setBaseline({
      controlledId: team.controlledId,
      teammateIds: mates,
      customWeapons: {},
      customGear: {},
    });
    setActivePresetId(null);
  };

  const copyTextToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setShareCopied(true);
    window.setTimeout(() => setShareCopied(false), 1900);
  };

  const handleShareBaseline = () => {
    const hash = encodeShareHash({
      controlledId: baseline.controlledId,
      teammateIds: baseline.teammateIds,
      customWeapons: baseline.customWeapons,
      customGear: baseline.customGear,
      operatorPotentials,
      weaponPotentials,
      roleMode,
      targetMode,
      levelPreset,
    });
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    void copyTextToClipboard(url);
  };

  const handleShareTeam = (team: TeamResult) => {
    const customWeapons: Record<string, string> = {};
    const customGear: Record<string, { bodyId: string; glovesId: string; kit1Id: string; kit2Id: string }> = {};
    const opPots: Record<string, number> = {};
    const wPots: Record<string, number> = {};
    for (const m of team.members) {
      customWeapons[m.operator.id] = m.weapon.id;
      customGear[m.operator.id] = {
        bodyId: m.gear.body.id,
        glovesId: m.gear.gloves.id,
        kit1Id: m.gear.kit1.id,
        kit2Id: m.gear.kit2.id,
      };
      opPots[m.operator.id] = m.potential;
      wPots[m.weapon.id] = m.weaponPotential;
    }
    const hash = encodeShareHash({
      controlledId: team.controlledId,
      teammateIds: team.memberIds.filter((id) => id !== team.controlledId),
      customWeapons,
      customGear,
      operatorPotentials: opPots,
      weaponPotentials: wPots,
      roleMode,
      targetMode,
      levelPreset,
    });
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    void copyTextToClipboard(url);
  };

  const handleSavePreset = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const preset: SavedSquadPreset = {
      id: `preset_${Date.now().toString(36)}`,
      name: trimmed,
      controlledId: baseline.controlledId,
      teammateIds: [...baseline.teammateIds],
      customWeapons: { ...baseline.customWeapons },
      customGear: { ...baseline.customGear },
      createdAt: new Date().toISOString(),
    };
    setSavedPresets((prev) => [...prev.slice(-11), preset]);
    setActivePresetId(preset.id);
  };

  const handleLoadPreset = (preset: SavedSquadPreset) => {
    setBaseline({
      controlledId: preset.controlledId,
      teammateIds: [...preset.teammateIds],
      customWeapons: { ...preset.customWeapons },
      customGear: { ...preset.customGear },
    });
    setActivePresetId(preset.id);
  };

  const handleDeletePreset = (id: string) => {
    setSavedPresets((prev) => prev.filter((p) => p.id !== id));
    if (activePresetId === id) setActivePresetId(null);
  };

  const handleApplyAccountSync = ({
    profile,
    mergeMode,
    applyToBenchmark,
  }: AccountSyncApplyOptions) => {
    const merged = mergeSyncIntoRoster(
      {
        ownedOperators,
        ownedWeapons,
        operatorPotentials,
        weaponPotentials,
        weaponCopies,
        weaponCopyPotentials,
        operatorInvestments,
      },
      profile,
      mergeMode
    );
    setOwnedOperators(merged.ownedOperators);
    setOwnedWeapons(merged.ownedWeapons);
    setOperatorPotentials(merged.operatorPotentials);
    setWeaponPotentials(merged.weaponPotentials);
    setWeaponCopies(merged.weaponCopies);
    setWeaponCopyPotentials(merged.weaponCopyPotentials ?? {});
    setOperatorInvestments(merged.operatorInvestments);
    setLastSyncProfile(profile);
    if (Object.keys(merged.operatorInvestments).length > 0) {
      setUseAccountInvestment(true);
    }
    if (profile.dijiangRoomLevels) {
      setDijiangSettings((prev) => ({
        ...prev,
        roomLevels: { ...profile.dijiangRoomLevels! },
      }));
    }
    if (profile.outpostSync) {
      setOutpostSettings((prev) => ({
        ...prev,
        unlockedRegions: [...profile.outpostSync!.unlockedRegions],
        unlockedOutpostIds:
          profile.outpostSync!.unlockedOutpostIds.length > 0
            ? [...profile.outpostSync!.unlockedOutpostIds]
            : undefined,
        maxedOutpostIds: [...profile.outpostSync!.maxedOutpostIds],
      }));
    }
    if (applyToBenchmark && profile.suggestedBaseline) {
      setBaseline(profile.suggestedBaseline);
      setActivePresetId(null);
    }
    setSyncModalOpen(false);
    setSharedBanner(
      `SYNCED ${profile.playerName.toUpperCase()} (${profile.source.toUpperCase()} · ${profile.ownedOperators.length} OPS)`
    );
  };

  const handleImportTransferOrFile = (d: ManifestImportPayload) => {
    if (!d || typeof d !== 'object') return;
    if (Array.isArray(d.ownedOperators)) {
      const ops = [...new Set(d.ownedOperators.filter((id) => typeof id === 'string' && OPERATORS_BY_ID.has(id)))];
      if (ops.length > 0) setOwnedOperators(ops);
    }
    if (Array.isArray(d.ownedWeapons)) {
      const wpns = [...new Set(d.ownedWeapons.filter((id) => typeof id === 'string' && WEAPONS_BY_ID.has(id)))];
      if (wpns.length > 0) setOwnedWeapons(wpns);
    }
    if (d.operatorPotentials && typeof d.operatorPotentials === 'object') {
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(d.operatorPotentials)) {
        const n = Number(v);
        if (OPERATORS_BY_ID.has(k) && Number.isFinite(n)) clean[k] = Math.max(0, Math.min(5, Math.round(n)));
      }
      setOperatorPotentials(clean);
    }
    if (d.weaponPotentials && typeof d.weaponPotentials === 'object') {
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(d.weaponPotentials)) {
        const n = Number(v);
        if (WEAPONS_BY_ID.has(k) && Number.isFinite(n)) clean[k] = Math.max(0, Math.min(5, Math.round(n)));
      }
      setWeaponPotentials(clean);
    }
    if (d.weaponCopies && typeof d.weaponCopies === 'object') {
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(d.weaponCopies)) {
        const n = Number(v);
        if (WEAPONS_BY_ID.has(k) && Number.isFinite(n)) clean[k] = Math.max(1, Math.min(4, Math.round(n)));
      }
      setWeaponCopies(clean);
    }
    if (d.weaponCopyPotentials && typeof d.weaponCopyPotentials === 'object') {
      const clean: Record<string, number[]> = {};
      for (const [k, v] of Object.entries(d.weaponCopyPotentials)) {
        if (WEAPONS_BY_ID.has(k) && Array.isArray(v) && v.length >= 2) {
          clean[k] = v.slice(0, 4).map((p) => {
            const n = Number(p);
            return Number.isFinite(n) ? Math.max(0, Math.min(5, Math.round(n))) : 0;
          });
        }
      }
      setWeaponCopyPotentials(clean);
    }
    if (d.operatorInvestments && typeof d.operatorInvestments === 'object') {
      const cleanInv: Record<string, OperatorInvestment> = {};
      for (const [opId, raw] of Object.entries(d.operatorInvestments)) {
        if (!OPERATORS_BY_ID.has(opId) || !raw || typeof raw !== 'object') continue;
        const lv = Number(raw.level);
        const sk = raw.skillLevels && typeof raw.skillLevels === 'object' ? raw.skillLevels : null;
        const clampSk = (v: unknown) => {
          const n = Number(v);
          return Number.isFinite(n) ? Math.max(1, Math.min(12, Math.round(n))) : 9;
        };
        cleanInv[opId] = {
          ...raw,
          level: Number.isFinite(lv) ? Math.max(1, Math.min(90, Math.round(lv))) : 90,
          skillLevels: {
            basic: clampSk(sk?.basic),
            battle: clampSk(sk?.battle),
            combo: clampSk(sk?.combo),
            ultimate: clampSk(sk?.ultimate),
          },
        };
      }
      if (Object.keys(cleanInv).length > 0) {
        setOperatorInvestments((prev) => ({ ...prev, ...cleanInv }));
        setUseAccountInvestment(true);
      }
    }
    if (typeof d.useAccountInvestment === 'boolean') {
      setUseAccountInvestment(d.useAccountInvestment);
    }
    if (
      d.baseline &&
      typeof d.baseline === 'object' &&
      OPERATORS_BY_ID.has(d.baseline.controlledId) &&
      Array.isArray(d.baseline.teammateIds)
    ) {
      const validMates = [...new Set(d.baseline.teammateIds)].filter(
        (id) =>
          typeof id === 'string' &&
          OPERATORS_BY_ID.has(id) &&
          id !== d.baseline!.controlledId
      );
      if (validMates.length === 3) {
        setBaseline({
          controlledId: d.baseline.controlledId,
          teammateIds: validMates,
          customWeapons:
            d.baseline.customWeapons && typeof d.baseline.customWeapons === 'object'
              ? d.baseline.customWeapons
              : {},
          customGear:
            d.baseline.customGear && typeof d.baseline.customGear === 'object'
              ? d.baseline.customGear
              : {},
        });
      }
    }
    if (Array.isArray(d.savedPresets)) {
      const cleanPresets = d.savedPresets
        .filter((p): p is SavedSquadPreset => {
          if (!p || typeof p !== 'object') return false;
          if (typeof p.name !== 'string' || !OPERATORS_BY_ID.has(p.controlledId)) return false;
          if (!Array.isArray(p.teammateIds)) return false;
          const mates = p.teammateIds.filter(
            (id) => typeof id === 'string' && OPERATORS_BY_ID.has(id) && id !== p.controlledId
          );
          return new Set(mates).size === 3;
        })
        .slice(0, 12);
      setSavedPresets(cleanPresets);
    }
    if (d.dijiangSettings && typeof d.dijiangSettings === 'object') {
      setDijiangSettings({
        ...DEFAULT_DIJIANG_SETTINGS,
        ...d.dijiangSettings,
        roomLevels: {
          ...DEFAULT_DIJIANG_SETTINGS.roomLevels,
          ...(d.dijiangSettings.roomLevels || {}),
        },
        trustOperatorIds: Array.isArray(d.dijiangSettings.trustOperatorIds)
          ? d.dijiangSettings.trustOperatorIds.filter((id) => typeof id === 'string')
          : [],
        customNodeUnlocks:
          d.dijiangSettings.customNodeUnlocks &&
          typeof d.dijiangSettings.customNodeUnlocks === 'object'
            ? d.dijiangSettings.customNodeUnlocks
            : {},
      });
    }
    if (d.outpostSettings && typeof d.outpostSettings === 'object') {
      setOutpostSettings({
        ...DEFAULT_OUTPOST_SETTINGS,
        ...d.outpostSettings,
        maxedOutpostIds: Array.isArray(d.outpostSettings.maxedOutpostIds)
          ? d.outpostSettings.maxedOutpostIds.filter((id) => typeof id === 'string')
          : [],
        unlockedRegions:
          Array.isArray(d.outpostSettings.unlockedRegions) &&
          d.outpostSettings.unlockedRegions.length > 0
            ? d.outpostSettings.unlockedRegions
            : DEFAULT_OUTPOST_SETTINGS.unlockedRegions,
        unlockedOutpostIds: Array.isArray(d.outpostSettings.unlockedOutpostIds)
          ? d.outpostSettings.unlockedOutpostIds.filter((id) => typeof id === 'string')
          : undefined,
      });
    }
    setSyncModalOpen(false);
    setSharedBanner('ACCOUNT DATA IMPORTED SUCCESSFULLY');
  };

  const toggleLockTeammate = (id: string) => {
    if (lockedTeammates.includes(id)) {
      setLockedTeammates(lockedTeammates.filter((x) => x !== id));
    } else if (lockedTeammates.length < 3) {
      setLockedTeammates([...lockedTeammates, id]);
      setExcludedOperators((prev) => prev.filter((x) => x !== id));
    }
  };

  const toggleExcludeOperator = (id: string) => {
    if (excludedOperators.includes(id)) {
      setExcludedOperators(excludedOperators.filter((x) => x !== id));
    } else {
      setExcludedOperators([...excludedOperators, id]);
      setLockedTeammates((prev) => prev.filter((x) => x !== id));
    }
  };

  const lockableOperators = useMemo(() => {
    const excludedSet = new Set(excludedOperators);
    return GAME_DATA.operators
      .filter((o) => {
        if (o.id === controlledId) return false;
        if (lockedTeammates.includes(o.id)) return false;
        if (excludedSet.has(o.id)) return false;
        if (rosterMode === 'owned' && !ownedOpSet.has(o.id)) return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [controlledId, lockedTeammates, excludedOperators, rosterMode, ownedOpSet]);

  const excludableOperators = useMemo(() => {
    return GAME_DATA.operators
      .filter((o) => o.id !== controlledId && !excludedOperators.includes(o.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [controlledId, excludedOperators]);

  const baselineDps = baselineEval?.currentAsIs.totalDps;
  const topTeamDps = optimizerTeams[0]?.totalDps || 1;
  const isComputing =
    (tab === 'optimizer' && isOptimizerBusy) ||
    (tab === 'squad' && isUpgradesComputing) ||
    (tab !== 'roster' && isBaselineComputing);
  const activePresetName =
    savedPresets.find((p) => p.id === activePresetId)?.name ||
    (lastSyncProfile ? `${lastSyncProfile.playerName}'s Squad` : 'Current Baseline Squad');

  // Always-fresh snapshot ref so CopilotClient WS callbacks never read stale closures
  const copilotSnapshotRef = useRef<CopilotPlannerSnapshot>({
    tab,
    controlledId,
    selectedTeam,
    baselineEvalDps: baselineDps ?? null,
    enemyPreset,
    settings,
    ownedOperators,
    ownedWeapons,
    operatorPotentials,
    weaponPotentials,
    weaponCopies,
    weaponCopyPotentials,
    operatorInvestments,
    useAccountInvestment,
    baseline,
    savedPresets,
    activePresetId,
    lastSyncProfile,
    permissionMode: copilotState.permissionMode,
    baseSubView,
    dijiangSettings,
    outpostSettings,
  });
  copilotSnapshotRef.current = {
    tab,
    controlledId,
    selectedTeam,
    baselineEvalDps: baselineDps ?? null,
    enemyPreset,
    settings,
    ownedOperators,
    ownedWeapons,
    operatorPotentials,
    weaponPotentials,
    weaponCopies,
    weaponCopyPotentials,
    operatorInvestments,
    useAccountInvestment,
    baseline,
    savedPresets,
    activePresetId,
    lastSyncProfile,
    permissionMode: copilotState.permissionMode,
    baseSubView,
    dijiangSettings,
    outpostSettings,
  };

  const pushFiona = useCallback(
    (opts: {
      mood: FionaMood;
      phase?: 'computing' | 'complete';
      headline: string;
      message: string;
      diffs?: FionaDiffChip[];
      undoId?: string;
    }) => {
      const ch = channelSeqRef.current;
      if (opts.phase !== 'computing') {
        channelSeqRef.current = (ch % 9) + 1;
      }
      setFionaTransmission({
        id: `fiona_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        channelNumber: ch,
        phase: opts.phase ?? 'complete',
        mood: opts.mood,
        headline: opts.headline,
        message: opts.message,
        diffs: opts.diffs,
        undoId: opts.undoId,
        timestamp: new Date().toISOString(),
      });
    },
    []
  );

  const undoStackRef = useRef<UndoSnapshot[]>(undoStack);
  undoStackRef.current = undoStack;

  // Auto-dismiss transient sync/share banners after 6s so they never burn above-the-fold space
  useEffect(() => {
    if (!sharedBanner) return;
    const timer = window.setTimeout(() => setSharedBanner(null), 6000);
    return () => window.clearTimeout(timer);
  }, [sharedBanner]);

  const pushUndoSnapshot = useCallback((label: string): string => {
    const snap = copilotSnapshotRef.current;
    const id = `undo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const entry: UndoSnapshot = {
      id,
      label,
      timestamp: new Date().toISOString(),
      state: {
        ownedOperators: [...snap.ownedOperators],
        ownedWeapons: [...snap.ownedWeapons],
        operatorPotentials: { ...snap.operatorPotentials },
        weaponPotentials: { ...snap.weaponPotentials },
        weaponCopies: { ...snap.weaponCopies },
        weaponCopyPotentials: structuredClone(snap.weaponCopyPotentials),
        operatorInvestments: structuredClone(snap.operatorInvestments),
        useAccountInvestment: snap.useAccountInvestment,
        baseline: structuredClone(snap.baseline),
        savedPresets: structuredClone(snap.savedPresets),
        activePresetId: snap.activePresetId,
        dijiangSettings: structuredClone(snap.dijiangSettings),
        outpostSettings: structuredClone(snap.outpostSettings),
      },
    };
    const next = [entry, ...undoStackRef.current].slice(0, 15);
    undoStackRef.current = next;
    setUndoStack(next);
    return id;
  }, []);

  const handleUndo = useCallback(
    (targetUndoId?: string) => {
      const stack = undoStackRef.current;
      if (stack.length === 0) return;
      const idx = targetUndoId
        ? stack.findIndex((s) => s.id === targetUndoId)
        : 0;
      if (idx < 0) return;

      const snap = stack[idx];
      const s = snap.state;
      const revertedIds = new Set(stack.slice(0, idx + 1).map((item) => item.id));
      const remaining = stack.slice(idx + 1);
      undoStackRef.current = remaining;
      setUndoStack(remaining);

      setOwnedOperators(s.ownedOperators);
      setOwnedWeapons(s.ownedWeapons);
      setOperatorPotentials(s.operatorPotentials);
      setWeaponPotentials(s.weaponPotentials);
      setWeaponCopies(s.weaponCopies);
      setWeaponCopyPotentials(s.weaponCopyPotentials);
      setOperatorInvestments(s.operatorInvestments);
      setUseAccountInvestment(s.useAccountInvestment);
      setBaseline(s.baseline);
      setSavedPresets(s.savedPresets);
      setActivePresetId(s.activePresetId);
      if (s.dijiangSettings) setDijiangSettings(s.dijiangSettings);
      if (s.outpostSettings) setOutpostSettings(s.outpostSettings);

      // Keep snapshot ref eagerly synced for any queued commands
      copilotSnapshotRef.current = {
        ...copilotSnapshotRef.current,
        ownedOperators: s.ownedOperators,
        ownedWeapons: s.ownedWeapons,
        operatorPotentials: s.operatorPotentials,
        weaponPotentials: s.weaponPotentials,
        weaponCopies: s.weaponCopies,
        weaponCopyPotentials: s.weaponCopyPotentials,
        operatorInvestments: s.operatorInvestments,
        useAccountInvestment: s.useAccountInvestment,
        baseline: s.baseline,
        savedPresets: s.savedPresets,
        activePresetId: s.activePresetId,
        ...(s.dijiangSettings ? { dijiangSettings: s.dijiangSettings } : {}),
        ...(s.outpostSettings ? { outpostSettings: s.outpostSettings } : {}),
      };

      const logId = `log_undo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      setActionLog((logs) =>
        [
          {
            id: logId,
            tool: 'undo' as const,
            summary: `Reverted: ${snap.label}`,
            timestamp: new Date().toISOString(),
          },
          ...logs.map((l) =>
            l.undoId && revertedIds.has(l.undoId) ? { ...l, reverted: true } : l
          ),
        ].slice(0, 20)
      );

      pushFiona({
        mood: 'undo',
        headline: 'CHANGES REVERTED',
        message: `Rolled back "${snap.label}", Endmin — your previous state is restored.`,
        diffs: [{ label: 'STATE RESTORED', tone: 'yellow' }],
      });
    },
    [pushFiona]
  );

  const copilotActionsRef = useRef<CopilotDispatchActions>({
    setTab: (next) => {
      if (next === 'compare') {
        copilotSnapshotRef.current.tab = 'squad';
        setTab('squad');
        setSquadSubView('dossier');
      } else if (next === 'upgrades') {
        copilotSnapshotRef.current.tab = 'squad';
        setTab('squad');
        setSquadSubView('upgrades');
      } else {
        copilotSnapshotRef.current.tab = next;
        setTab(next);
      }
    },
    setBaseSubView: (sub) => {
      copilotSnapshotRef.current.baseSubView = sub;
      setBaseSubView(sub);
    },
    setDijiangSettings: (next) => {
      copilotSnapshotRef.current.dijiangSettings = next;
      setDijiangSettings(next);
    },
    setOutpostSettings: (next) => {
      copilotSnapshotRef.current.outpostSettings = next;
      setOutpostSettings(next);
    },
    triggerFionaSpotlight: () => {
      triggerFionaHighlight();
    },
    setControlledId: (next) => {
      copilotSnapshotRef.current.controlledId = next;
      setControlledId(next);
    },
    setSelectedTeamId,
    setRoleMode: (next) => {
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, roleMode: next };
      setRoleMode(next);
    },
    setRosterMode: (next) => {
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, rosterMode: next };
      setRosterMode(next);
    },
    setWeaponMode: (next) => {
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, weaponMode: next };
      setWeaponMode(next);
    },
    setPotentialMode: (next) => {
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, potentialMode: next };
      setPotentialMode(next);
    },
    setTargetMode: (next) => {
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, targetMode: next };
      setTargetMode(next);
    },
    setLevelPreset: (next) => {
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, levelPreset: next };
      setLevelPreset(next);
    },
    setEnemyPreset: (next) => {
      copilotSnapshotRef.current.enemyPreset = next;
      setEnemyPreset(next);
    },
    setGearArtifice: (next) => {
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, gearArtifice: next };
      setGearArtifice(next);
    },
    setRequireSustain: (next) => {
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, requireSustain: next };
      setRequireSustain(next);
    },
    setUniqueSixStarWeapons: () => {
      // Manifest 1x-4x 6-star copy counts are always enforced
    },
    setUseAccountInvestment: (next) => {
      copilotSnapshotRef.current.useAccountInvestment = next;
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, useAccountInvestment: next };
      setUseAccountInvestment(next);
    },
    setLockedTeammates: (next) => {
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, lockedTeammates: next };
      setLockedTeammates(next);
    },
    setExcludedOperators: (next) => {
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, excludedOperators: next };
      setExcludedOperators(next);
    },
    setOwnedOperators: (next) => {
      copilotSnapshotRef.current.ownedOperators = next;
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, ownedOperators: next };
      setOwnedOperators(next);
    },
    setOwnedWeapons: (next) => {
      copilotSnapshotRef.current.ownedWeapons = next;
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, ownedWeapons: next };
      setOwnedWeapons(next);
    },
    setOperatorPotentials: (next) => {
      copilotSnapshotRef.current.operatorPotentials = next;
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, operatorPotentials: next };
      setOperatorPotentials(next);
    },
    setWeaponPotentials: (next) => {
      copilotSnapshotRef.current.weaponPotentials = next;
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, weaponPotentials: next };
      setWeaponPotentials(next);
    },
    setWeaponCopies: (next) => {
      copilotSnapshotRef.current.weaponCopies = next;
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, weaponCopies: next };
      setWeaponCopies(next);
    },
    setWeaponCopyPotentials: (next) => {
      copilotSnapshotRef.current.weaponCopyPotentials = next;
      copilotSnapshotRef.current.settings = {
        ...copilotSnapshotRef.current.settings,
        weaponCopyPotentials: next,
      };
      setWeaponCopyPotentials(next);
    },
    setOperatorInvestments: (next) => {
      copilotSnapshotRef.current.operatorInvestments = next;
      copilotSnapshotRef.current.settings = { ...copilotSnapshotRef.current.settings, operatorInvestments: next };
      setOperatorInvestments(next);
    },
    setBaseline: (next) => {
      copilotSnapshotRef.current.baseline = next;
      setBaseline(next);
    },
    setSavedPresets: (next) => {
      copilotSnapshotRef.current.savedPresets = next;
      setSavedPresets(next);
    },
    setActivePresetId: (next) => {
      copilotSnapshotRef.current.activePresetId = next;
      setActivePresetId(next);
    },
    setLastSyncProfile: (next) => {
      copilotSnapshotRef.current.lastSyncProfile = next;
      setLastSyncProfile(next);
    },
    pushUndoSnapshot,
    emitFiona: (opts) => {
      pushFiona({
        mood: opts.mood,
        headline: opts.headline,
        message: opts.message,
        diffs: opts.diffs,
        undoId: opts.undoId,
      });
      setActionLog((prev) =>
        [
          {
            id: `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            tool: opts.tool,
            summary: opts.logSummary,
            diffs: opts.diffs,
            undoId: opts.undoId,
            timestamp: new Date().toISOString(),
          },
          ...prev,
        ].slice(0, 20)
      );
    },
  });

  // Initialize CopilotClient once for the lifetime of the browser tab
  useEffect(() => {
    const client = new CopilotClient(
      {
        onStateChange: (next) => setCopilotState(next),
        onAgentPaired: ({ clientName }) => {
          pushFiona({
            mood: 'paired',
            headline: 'COMMS LINK ESTABLISHED',
            message: `Comms link established with ${clientName}, Endmin — ready for tactical briefings!`,
            diffs: [
              { label: clientName.toUpperCase(), tone: 'ok' },
              { label: '128-BIT LOCKED', tone: 'cyan' },
            ],
          });
          setActionLog((prev) =>
            [
              {
                id: `log_pair_${Date.now().toString(36)}`,
                tool: 'pair_session' as const,
                summary: `Paired with ${clientName}`,
                timestamp: new Date().toISOString(),
              },
              ...prev,
            ].slice(0, 20)
          );
        },
        onBlocked: (msg) => {
          pushFiona({
            mood: 'blocked',
            headline: 'WRITE BLOCKED · READ-ONLY',
            message: `Blocked ${msg.tool.replace(/_/g, ' ')} while in Read-Only mode, Endmin. Switch to View + Edit to allow live updates.`,
            diffs: [{ label: 'READ-ONLY GUARD', tone: 'danger' }],
          });
        },
        onCommand: async (msg) => {
          const toolLabel = msg.tool.replace(/_/g, ' ').toUpperCase();
          if (uplinkClearTimerRef.current !== null) {
            window.clearTimeout(uplinkClearTimerRef.current);
            uplinkClearTimerRef.current = null;
          }
          setActiveUplink({ tool: toolLabel, phase: 'executing' });
          pushFiona({
            mood: 'info',
            phase: 'computing',
            headline: `EXECUTING · ${toolLabel}`,
            message: `Syncing PRTS telemetry for ${msg.tool.replace(/_/g, ' ')}, Endmin...`,
            diffs: [{ label: toolLabel, tone: 'yellow' }],
          });
          try {
            const { executeCopilotCommand } = await import('./copilot/copilotCommandHandler');
            const res = await executeCopilotCommand(
              msg,
              copilotSnapshotRef.current,
              copilotActionsRef.current
            );
            setActiveUplink({ tool: toolLabel, phase: 'synced' });
            uplinkClearTimerRef.current = window.setTimeout(() => {
              setActiveUplink(null);
              uplinkClearTimerRef.current = null;
            }, 1600);
            return res;
          } catch (err) {
            setActiveUplink(null);
            throw err;
          }
        },
      },
      'view_edit'
    );
    copilotClientRef.current = client;
    client.resumeStoredSession();
    return () => {
      client.detach();
      copilotClientRef.current = null;
    };
  }, [pushFiona]);

  const handleStartCopilot = useCallback(() => {
    void copilotClientRef.current?.startSession();
  }, []);

  const handleStopCopilot = useCallback(() => {
    copilotClientRef.current?.stopSession();
  }, []);

  const handleRotateCopilotToken = useCallback(() => {
    copilotClientRef.current?.rotateToken();
  }, []);

  const handleChangeCopilotPermission = useCallback((mode: CopilotPermissionMode) => {
    copilotClientRef.current?.setPermissionMode(mode);
  }, []);

  const handleResetAllLocalData = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY_V2);
      localStorage.removeItem(STORAGE_KEY_V1);
      localStorage.removeItem('endfield-last-enka-uid');
    } catch {
      // ignore storage errors
    }
    copilotClientRef.current?.stopSession();
    const d = defaultSavedState();
    setOwnedOperators([]);
    setOwnedWeapons([]);
    setOperatorPotentials({});
    setWeaponPotentials({});
    setWeaponCopies({});
    setWeaponCopyPotentials({});
    setOperatorInvestments({});
    setUseAccountInvestment(false);
    setSavedPresets([]);
    setActivePresetId(null);
    setLastSyncProfile(null);
    setBaseline(d.baseline);
    setControlledId(d.controlledId);
    setRosterMode('all');
    setWeaponMode('all');
    setPotentialMode(d.potentialMode);
    setWeaponHasEssence(d.weaponHasEssence);
    setGearArtifice(d.gearArtifice);
    setRequireSustain(d.requireSustain);
    setEnemyPreset(d.enemyPreset);
    setRoleMode(d.roleMode);
    setTargetMode(d.targetMode);
    setLevelPreset(d.levelPreset);
    setLockedTeammates([]);
    setExcludedOperators([]);
    setSelectedTeamId('');
    setDijiangSettings(DEFAULT_DIJIANG_SETTINGS);
    setOutpostSettings(DEFAULT_OUTPOST_SETTINGS);
    setOptimizerMode('focus');
    setOptimizerAccountReality(false);
    setAccountBestUniquePilots(false);
    setActionLog([]);
    undoStackRef.current = [];
    setUndoStack([]);
    setFionaTransmission(null);
    setAboutTab(null);
    setSharedBanner('ALL LOCAL DATA WIPED — 0 OPERATORS · 0 WEAPONS');
  }, []);

  const handleTestFionaToast = useCallback(() => {
    if (uplinkClearTimerRef.current !== null) {
      window.clearTimeout(uplinkClearTimerRef.current);
    }
    setActiveUplink({ tool: 'COMMS CHANNEL TEST', phase: 'executing' });
    pushFiona({
      mood: 'info',
      phase: 'computing',
      headline: 'PRTS UPLINK CHECK',
      message: 'Syncing tactical channel telemetry with PAC Orbital Array, Endmin...',
      diffs: [{ label: 'SYNCING', tone: 'yellow' }],
    });
    uplinkClearTimerRef.current = window.setTimeout(() => {
      triggerFionaHighlight();
      setActiveUplink({ tool: 'COMMS CHANNEL TEST', phase: 'synced' });
      pushFiona({
        mood: 'loadout_updated',
        phase: 'complete',
        headline: 'COMMS CHANNEL LOCKED',
        message: 'PRTS telemetry lock confirmed, Endmin — ready for tactical directives!',
        diffs: [
          { label: 'PERLICA ART 3/3', tone: 'yellow' },
          { label: 'ESSENCE 6/6/3', tone: 'ok' },
        ],
      });
      uplinkClearTimerRef.current = window.setTimeout(() => {
        setActiveUplink(null);
        uplinkClearTimerRef.current = null;
      }, 1500);
    }, 680);
  }, [pushFiona]);

  const inspectKitOp = inspectKitOpId ? OPERATORS_BY_ID.get(inspectKitOpId) || null : null;
  const editBuildOp = editBuildOpId ? OPERATORS_BY_ID.get(editBuildOpId) || null : null;
  const inspectWeapon = inspectWeaponId ? WEAPONS_BY_ID.get(inspectWeaponId) || null : null;

  const handleSaveOperatorBuild = useCallback(
    ({
      opId,
      potential,
      investment,
      weaponPotential,
    }: {
      opId: string;
      potential: number;
      investment: OperatorInvestment;
      weaponPotential?: { weaponId: string; pot: number };
    }) => {
      setOperatorInvestments((prev) => ({ ...prev, [opId]: investment }));
      setOperatorPotentials((prev) => ({ ...prev, [opId]: potential }));
      setOwnedOperators((prev) => (prev.includes(opId) ? prev : [...prev, opId]));
      if (weaponPotential) {
        setOwnedWeapons((prev) =>
          prev.includes(weaponPotential.weaponId) ? prev : [...prev, weaponPotential.weaponId]
        );
        setWeaponPotentials((prev) => ({
          ...prev,
          [weaponPotential.weaponId]: weaponPotential.pot,
        }));
      }
      setUseAccountInvestment(true);
      // Clear any legacy per-baseline overrides for this operator so Manifest stays single source of truth
      setBaseline((prev) => {
        if (!(opId in prev.customWeapons) && !(opId in prev.customGear)) return prev;
        const nextW = { ...prev.customWeapons };
        const nextG = { ...prev.customGear };
        delete nextW[opId];
        delete nextG[opId];
        return { ...prev, customWeapons: nextW, customGear: nextG };
      });
    },
    []
  );

  const handleClearOperatorInvestment = useCallback((opId: string) => {
    setOperatorInvestments((prev) => {
      if (!(opId in prev)) return prev;
      const next = { ...prev };
      delete next[opId];
      return next;
    });
    setBaseline((prev) => {
      if (!(opId in prev.customWeapons) && !(opId in prev.customGear)) return prev;
      const nextW = { ...prev.customWeapons };
      const nextG = { ...prev.customGear };
      delete nextW[opId];
      delete nextG[opId];
      return { ...prev, customWeapons: nextW, customGear: nextG };
    });
  }, []);
  const inspectWeaponCopyPots = useMemo(() => {
    if (!inspectWeapon) return [0];
    const copies = Math.max(1, Math.min(4, weaponCopies[inspectWeapon.id] ?? 1));
    const basePot = weaponPotentials[inspectWeapon.id] ?? 0;
    if (copies <= 1) return [basePot];
    const existing = weaponCopyPotentials[inspectWeapon.id];
    return Array.from({ length: copies }, (_, i) =>
      Array.isArray(existing) && existing[i] !== undefined ? existing[i] : i === 0 ? basePot : 0
    );
  }, [inspectWeapon, weaponCopies, weaponPotentials, weaponCopyPotentials]);

  const handleChangeWeaponCopies = useCallback(
    (wId: string, copies: number) => {
      const clamped = Math.max(1, Math.min(4, Math.round(copies)));
      const curArr = weaponCopyPotentials[wId] ?? [weaponPotentials[wId] ?? 0];
      setWeaponCopies((prev) => ({ ...prev, [wId]: clamped }));
      if (clamped <= 1) {
        setWeaponPotentials((wp) => ({ ...wp, [wId]: curArr[0] ?? 0 }));
        setWeaponCopyPotentials((prev) => {
          if (!(wId in prev)) return prev;
          const next = { ...prev };
          delete next[wId];
          return next;
        });
      } else {
        const resized = Array.from({ length: clamped }, (_, i) => curArr[i] ?? 0);
        setWeaponPotentials((wp) => ({ ...wp, [wId]: Math.max(...resized) }));
        setWeaponCopyPotentials((prev) => ({ ...prev, [wId]: resized }));
      }
    },
    [weaponCopies, weaponCopyPotentials, weaponPotentials]
  );

  const handleChangeWeaponCopyPotential = useCallback(
    (wId: string, copyIdx: number, pot: number) => {
      const clampedPot = Math.max(0, Math.min(5, Math.round(pot)));
      const copies = Math.max(2, Math.min(4, weaponCopies[wId] ?? 2));
      const cur = weaponCopyPotentials[wId] ?? [weaponPotentials[wId] ?? 0];
      const nextArr = Array.from({ length: copies }, (_, i) => cur[i] ?? 0);
      nextArr[copyIdx] = clampedPot;
      setWeaponCopyPotentials((prev) => ({ ...prev, [wId]: nextArr }));
      setWeaponPotentials((wp) => ({ ...wp, [wId]: Math.max(...nextArr) }));
    },
    [weaponCopies, weaponCopyPotentials, weaponPotentials]
  );
  const inspectKitPotential = inspectKitOp
    ? potentialMode === 'all_p0'
      ? 0
      : potentialMode === 'all_p5'
        ? 5
        : (operatorPotentials[inspectKitOp.id] ?? 0)
    : 0;

  // Active parameter summary chips for Zone A right side
  const paramChips = useMemo(() => {
    const chips: { label: string; accent?: 'yellow' | 'cyan' | 'danger' | 'ok' }[] = [];
    if (isOptimizerRealityActive) {
      chips.push({ label: 'AS-BUILT NOW', accent: 'cyan' });
    } else if (isAccountBestMode) {
      chips.push({ label: 'FARMABLE MAX', accent: 'yellow' });
    } else {
      chips.push({ label: levelPreset === 'lv80' ? 'LV80' : 'LV90' });
    }
    chips.push({
      label: targetMode === 'aoe' ? '3T AOE' : '1T BOSS',
      accent: targetMode === 'aoe' ? 'cyan' : undefined,
    });
    chips.push({ label: ENEMY_PRESET_MAP[enemyPreset].shortLabel });
    if (requireSustain) chips.push({ label: 'SUSTAIN', accent: 'ok' });
    if (lockedTeammates.length > 0) {
      chips.push({ label: `LOCK ${lockedTeammates.length}`, accent: 'yellow' });
    }
    if (excludedOperators.length > 0) {
      chips.push({ label: `EXCL ${excludedOperators.length}`, accent: 'danger' });
    }
    return chips;
  }, [
    isOptimizerRealityActive,
    isAccountBestMode,
    levelPreset,
    targetMode,
    enemyPreset,
    requireSustain,
    lockedTeammates.length,
    excludedOperators.length,
  ]);

  return (
    <div className="min-h-screen bg-ef-void text-ef-ink">
      {/* COMMAND HEADER */}
      <header className="sticky top-0 z-30 border-b border-ef-border bg-ef-void/95 backdrop-blur-md">
        {/* 3px Top Accent Bar (0px CLS): transforms into live PAC Orbital Uplink shuttle when AI or solver runs */}
        <div className="relative flex h-[3px] w-full overflow-hidden bg-ef-border">
          {activeUplink?.phase === 'executing' || isComputing ? (
            <div className="ef-uplink-shuttle" />
          ) : (
            <>
              <div className="ef-hazard-bar w-[72px] shrink-0" />
              <div className="h-full w-16 bg-gradient-to-r from-ef-yellow/40 to-ef-border" />
              <div className="h-full flex-1 bg-ef-border" />
            </>
          )}
        </div>

        {/* Retracting Top-Center PAC Orbital Uplink Pill (0px CLS, pointer-events-none) */}
        {activeUplink && (
          <div
            aria-live="polite"
            className="pointer-events-none absolute top-full left-1/2 z-40 -translate-x-1/2"
          >
            <div
              className={`inline-flex items-center gap-1.5 border border-t-0 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] shadow-lg transition-all duration-150 ${
                activeUplink.phase === 'executing'
                  ? 'border-ef-yellow/70 bg-ef-void/95 text-ef-yellow'
                  : 'border-ef-paper/80 bg-ef-paper text-ef-void'
              }`}
            >
              <span className={activeUplink.phase === 'executing' ? 'ef-pulse-beacon' : ''}>◆</span>
              <span>
                {activeUplink.phase === 'executing'
                  ? `PAC UPLINK // EXECUTING: ${activeUplink.tool}`
                  : 'PROTOCOL SYNCHRONIZED'}
              </span>
            </div>
          </div>
        )}

        <div className="mx-auto flex min-h-[54px] max-w-[1600px] flex-wrap items-center justify-between gap-2 px-3 py-1.5 lg:flex-nowrap lg:gap-2 xl:gap-3 xl:px-4">
          {/* Left: Endfield Protocol Terminal Brand */}
          <div className="flex shrink-0 items-center gap-2">
            <div className="ef-chamfer-sm flex h-8 w-8 shrink-0 items-center justify-center bg-ef-yellow text-ef-void 2xl:h-9 2xl:w-9">
              <EndfieldLogoMark size={18} />
            </div>
            <div className="min-w-0">
              <h1 className="whitespace-nowrap font-display text-sm font-bold uppercase tracking-[0.08em] text-ef-ink xl:tracking-[0.1em] 2xl:text-base 2xl:tracking-[0.12em]">
                ENDMIN.DEV
                <span className="hidden xl:inline">
                  {' '}
                  <span className="text-ef-yellow">//</span> PROTOCOL TERMINAL
                </span>
              </h1>
              <p className="hidden font-mono text-[10px] uppercase tracking-[0.14em] text-ef-muted 2xl:block">
                ARKNIGHTS: ENDFIELD · TALOS-II SQUAD SOLVER · {GAME_DATA.meta.operatorCount} OPS
              </p>
            </div>
          </div>

          {/* Center: Sharp Chamfered Navigation Tabs */}
          <nav
            aria-label="Primary"
            className="ef-scroll-x flex max-w-full items-center gap-0.5 border border-ef-border bg-ef-panel p-0.5"
          >
            <button
              onClick={() => setTab('optimizer')}
              className={`shrink-0 whitespace-nowrap px-1.5 py-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wider transition sm:px-2 sm:text-[10px] xl:px-2.5 xl:text-[10.5px] 2xl:px-3 2xl:text-[11px] ${
                tab === 'optimizer'
                  ? 'ef-chamfer-tr bg-ef-yellow text-ef-void'
                  : 'text-ef-muted hover:bg-ef-elevated hover:text-ef-ink'
              }`}
            >
              01 OPTIMIZER
            </button>
            <button
              onClick={() => setTab('squad')}
              className={`shrink-0 whitespace-nowrap px-1.5 py-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wider transition sm:px-2 sm:text-[10px] xl:px-2.5 xl:text-[10.5px] 2xl:px-3 2xl:text-[11px] ${
                tab === 'squad'
                  ? 'ef-chamfer-tr bg-ef-yellow text-ef-void'
                  : 'text-ef-muted hover:bg-ef-elevated hover:text-ef-ink'
              }`}
            >
              02 MY SQUAD
            </button>
            <button
              onClick={() => setTab('roster')}
              className={`shrink-0 whitespace-nowrap px-1.5 py-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wider transition sm:px-2 sm:text-[10px] xl:px-2.5 xl:text-[10.5px] 2xl:px-3 2xl:text-[11px] ${
                tab === 'roster'
                  ? 'ef-chamfer-tr bg-ef-yellow text-ef-void'
                  : 'text-ef-muted hover:bg-ef-elevated hover:text-ef-ink'
              }`}
            >
              03 MANIFEST
              <span className="hidden xl:inline">
                {' '}
                [{ownedOperators.length}/{GAME_DATA.meta.operatorCount}]
              </span>
            </button>
            <button
              onClick={() => setTab('meta')}
              className={`shrink-0 whitespace-nowrap px-1.5 py-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wider transition sm:px-2 sm:text-[10px] xl:px-2.5 xl:text-[10.5px] 2xl:px-3 2xl:text-[11px] ${
                tab === 'meta'
                  ? 'ef-chamfer-tr bg-ef-yellow text-ef-void'
                  : 'text-ef-muted hover:bg-ef-elevated hover:text-ef-ink'
              }`}
            >
              04 META
            </button>
            <button
              onClick={() => setTab('base')}
              className={`shrink-0 whitespace-nowrap px-1.5 py-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wider transition sm:px-2 sm:text-[10px] xl:px-2.5 xl:text-[10.5px] 2xl:px-3 2xl:text-[11px] ${
                tab === 'base'
                  ? 'ef-chamfer-tr bg-ef-yellow text-ef-void'
                  : 'text-ef-muted hover:bg-ef-elevated hover:text-ef-ink'
              }`}
            >
              05 BASE
            </button>
          </nav>

          {/* Right: Co-Pilot + Sync Button + Persistent Baseline Telemetry Pill (zero-jitter beacon) */}
          <div className="ml-auto flex shrink-0 items-center gap-1.5 lg:ml-0 2xl:gap-2">
            <CopilotPopover
              status={copilotState.status}
              pairToken={copilotState.pairToken}
              clientName={copilotState.clientName}
              error={copilotState.error}
              permissionMode={copilotState.permissionMode}
              actionLog={actionLog}
              canUndo={undoStack.length > 0}
              onStart={handleStartCopilot}
              onStop={handleStopCopilot}
              onRotateToken={handleRotateCopilotToken}
              onChangePermission={handleChangeCopilotPermission}
              onUndo={handleUndo}
              onTestFionaToast={handleTestFionaToast}
            />

            <button
              onClick={() => setSyncModalOpen(true)}
              title="Sync account via Enka UID, SKPORT, or Phone Transfer Code"
              className="ef-chamfer-sm inline-flex items-center gap-1.5 border border-ef-yellow/60 bg-ef-yellow/12 px-2 py-1.5 font-mono text-[10px] font-bold uppercase text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void xl:px-2.5"
            >
              <RefreshCw className="h-3 w-3 shrink-0" />
              <span className="max-w-[82px] truncate xl:max-w-[96px]">
                {lastSyncProfile ? lastSyncProfile.playerName : 'SYNC UID'}
              </span>
            </button>

            <button
              onClick={() => setTab('squad')}
              title={
                isComputing
                  ? 'Web Worker computing... Click to open My Squad'
                  : 'Open My Squad Progression & Upgrade Roadmap'
              }
              className="ef-chamfer-sm hidden items-center gap-1.5 border border-ef-border-hi bg-ef-panel px-2 py-1.5 font-mono text-[10px] transition hover:border-ef-yellow sm:inline-flex xl:px-2.5 xl:text-[10.5px] 2xl:text-[11px]"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 transition-opacity ${
                  isComputing ? 'ef-pulse-beacon bg-ef-yellow opacity-100' : 'bg-ef-ok/70 opacity-80'
                }`}
              />
              <span className="hidden text-[10px] uppercase text-ef-dim xl:inline">BASE</span>
              <span className="font-bold tabular-nums text-ef-ink">
                {baselineDps ? `${formatDps(baselineDps)} DPS` : '—'}
              </span>
              <span className="text-ef-yellow">→</span>
            </button>

            <button
              type="button"
              onClick={() => setAboutTab('overview')}
              title="About, Privacy & AI Co-Pilot Guide"
              aria-label="About Endmin.dev"
              className="flex h-[30px] w-[30px] shrink-0 items-center justify-center border border-ef-border-hi bg-ef-panel text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-3 py-4 sm:px-4">
        {ownedOperators.length === 0 && !quickStartDismissed && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-ef-yellow/40 bg-ef-yellow/8 px-3.5 py-2 font-mono text-[11px] text-ef-ink">
            <span className="leading-relaxed">
              <strong className="text-ef-yellow">NEW HERE?</strong>{' '}
              <button
                type="button"
                onClick={() => setSyncModalOpen(true)}
                className="font-bold text-ef-yellow underline hover:text-ef-yellow-hot"
              >
                Sync your UID / SKPORT
              </button>{' '}
              to import your roster, audit your team in{' '}
              <button
                type="button"
                onClick={() => setTab('squad')}
                className="font-bold text-ef-cyan underline"
              >
                02 MY SQUAD
              </button>
              , or explore the 58,905-squad leaderboard in{' '}
              <button
                type="button"
                onClick={() => setTab('meta')}
                className="font-bold text-ef-yellow underline"
              >
                04 META
              </button>
              .
            </span>
            <button
              type="button"
              onClick={() => setQuickStartDismissed(true)}
              className="shrink-0 p-0.5 text-ef-muted hover:text-ef-ink"
              title="Dismiss quick start"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {sharedBanner && (
          <div className="mb-3 flex items-center justify-between gap-2 border border-ef-cyan/50 bg-ef-cyan/10 px-3 py-2 font-mono text-[11px] text-ef-cyan">
            <span className="font-bold uppercase tracking-wide">{sharedBanner}</span>
            <button
              onClick={() => setSharedBanner(null)}
              className="shrink-0 p-0.5 text-ef-cyan hover:text-ef-ink"
              title="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {tab === 'roster' && (
          <Suspense
            fallback={
              <div className="ef-scanline ef-frame border border-ef-border bg-ef-panel p-8 text-center font-mono text-xs uppercase tracking-wider text-ef-yellow">
                LOADING MANIFEST MODULE...
              </div>
            }
          >
            <RosterView
              ownedOperators={ownedOperators}
              ownedWeapons={ownedWeapons}
              operatorPotentials={operatorPotentials}
              weaponPotentials={weaponPotentials}
              weaponCopies={weaponCopies}
              weaponCopyPotentials={weaponCopyPotentials}
              operatorInvestments={operatorInvestments}
              onChangeOperators={setOwnedOperators}
              onChangeWeapons={setOwnedWeapons}
              onChangeOperatorPotential={(opId, pot) =>
                setOperatorPotentials((prev) => ({ ...prev, [opId]: pot }))
              }
              onChangeWeaponPotential={(wId, pot) =>
                setWeaponPotentials((prev) => ({ ...prev, [wId]: pot }))
              }
              onChangeWeaponCopies={handleChangeWeaponCopies}
              onChangeWeaponCopyPotential={handleChangeWeaponCopyPotential}
              onInspectKit={(opId) => setInspectKitOpId(opId)}
              onEditOperatorBuild={(opId) => setEditBuildOpId(opId)}
              onInspectWeapon={(wId) => setInspectWeaponId(wId)}
              onOpenSyncModal={() => setSyncModalOpen(true)}
              onImportAll={(d) => handleImportTransferOrFile(d)}
              onResetLocalData={handleResetAllLocalData}
            />
          </Suspense>
        )}

        {tab === 'squad' && (
          <Suspense
            fallback={
              <div className="ef-scanline ef-frame border border-ef-border bg-ef-panel p-8 text-center font-mono text-xs uppercase tracking-wider text-ef-yellow">
                LOADING SQUAD PROGRESSION MODULE...
              </div>
            }
          >
            <MySquadView
              squadName={activePresetName}
              baseline={baseline}
              baselineEval={baselineEval}
              isBaselineComputing={isBaselineComputing}
              upgradeResult={upgradeResult}
              isUpgradesComputing={isUpgradesComputing}
              settings={mySquadSettings}
              useAccountInvestment={hasSyncedInvestment}
              hasSyncedInvestment={hasSyncedInvestment}
              operatorInvestments={operatorInvestments}
              subView={squadSubView}
              onChangeSubView={setSquadSubView}
              onChangeBaseline={(next) => {
                setBaseline(next);
                setActivePresetId(null);
              }}
              onEditOperatorBuild={(opId) => setEditBuildOpId(opId)}
              onInspectKit={(opId) => setInspectKitOpId(opId)}
              onSelectPilot={(opId) => {
                setControlledId(opId);
                setOptimizerMode('focus');
                setSelectedTeamId('');
                setTab('optimizer');
              }}
              onOpenSyncModal={() => setSyncModalOpen(true)}
              onApplySwapOperator={(oldOpId, newOpId) => {
                if (!OPERATORS_BY_ID.has(newOpId)) return;
                const mates = [...baseline.teammateIds];
                const idx = oldOpId ? mates.indexOf(oldOpId) : -1;
                if (idx >= 0) {
                  mates[idx] = newOpId;
                } else if (oldOpId === baseline.controlledId) {
                  setBaseline({ ...baseline, controlledId: newOpId });
                  return;
                } else {
                  mates[mates.length - 1] = newOpId;
                }
                setBaseline({ ...baseline, teammateIds: mates });
                setActivePresetId(null);
              }}
              savedPresets={savedPresets}
              activePresetId={activePresetId}
              onLoadPreset={handleLoadPreset}
              onSavePreset={handleSavePreset}
              onDeletePreset={handleDeletePreset}
              onCopyShareLink={handleShareBaseline}
              shareCopied={shareCopied}
              onShareTeam={handleShareTeam}
              fionaHighlightKey={fionaHighlightKey}
            />
          </Suspense>
        )}

        {tab === 'base' && (
          <Suspense
            fallback={
              <div className="ef-scanline ef-frame border border-ef-border bg-ef-panel p-8 text-center font-mono text-xs uppercase tracking-wider text-ef-yellow">
                LOADING OMV DIJIANG &amp; OUTPOSTS MODULE...
              </div>
            }
          >
            <BaseView
              subView={baseSubView}
              onChangeSubView={setBaseSubView}
              dijiangSettings={dijiangSettings}
              onChangeDijiangSettings={setDijiangSettings}
              outpostSettings={outpostSettings}
              onChangeOutpostSettings={setOutpostSettings}
              ownedOperators={ownedOperators}
              operatorInvestments={operatorInvestments}
              onInspectOperator={(opId) => setInspectKitOpId(opId)}
              fionaHighlightKey={fionaHighlightKey}
            />
          </Suspense>
        )}

        {tab === 'meta' && (
          <Suspense
            fallback={
              <div className="ef-scanline ef-frame border border-ef-border bg-ef-panel p-8 text-center font-mono text-xs uppercase tracking-wider text-ef-yellow">
                LOADING 58,905-SQUAD GLOBAL META MODULE...
              </div>
            }
          >
            <GlobalMetaView
              baselineDps={baselineDps}
              onPinTeamAsBaseline={handlePinTeamAsBaseline}
              onShareTeam={handleShareTeam}
              shareCopied={shareCopied}
              onSelectPilotInOptimizer={(opId) => {
                setControlledId(opId);
                setOptimizerMode('focus');
                setSelectedTeamId('');
                setTab('optimizer');
              }}
              onInspectKit={(opId) => setInspectKitOpId(opId)}
            />
          </Suspense>
        )}

        {tab === 'optimizer' && (
          <div className="space-y-4">
            {/* ZONE A · COMPACT PILOT COMMAND STRIP (~82px) */}
            <section className="ef-frame border border-ef-border bg-ef-panel">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 xl:flex-nowrap">
                {/* Left: Active Focus Operator Dossier Plate OR My Account Best Header */}
                {isAccountBestMode ? (
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`ef-chamfer-sm flex h-11 w-11 shrink-0 items-center justify-center border ${
                        isOptimizerRealityActive
                          ? 'border-ef-cyan/70 bg-ef-cyan/15 text-ef-cyan'
                          : 'border-ef-yellow/70 bg-ef-yellow/15 text-ef-yellow'
                      }`}
                    >
                      <Sparkles className="h-5 w-5" />
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider">
                        <span className={isOptimizerRealityActive ? 'text-ef-cyan' : 'text-ef-yellow'}>
                          [ // 01 · MY ACCOUNT BEST · {ownedOperators.length} OPS · {ownedWeapons.length} WPNS ]
                        </span>
                        {accountBestResult.evaluatedSquads > 0 && (
                          <span className="border border-ef-border bg-ef-well px-1.5 py-0.2 text-[9px] tabular-nums text-ef-muted">
                            {accountBestResult.evaluatedSquads.toLocaleString()} SQUADS
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <div className="inline-flex bg-ef-well/90 p-0.5 font-mono text-[10px]">
                          <button
                            type="button"
                            onClick={() => {
                              setOptimizerAccountReality(false);
                              setSelectedTeamId('');
                            }}
                            title="Your owned operators, owned weapons & potentials — assuming farmable Lv90, Skill 12, 3/3 Artifice & 6/6/3 Essence"
                            className={`whitespace-nowrap px-2 py-0.5 font-bold uppercase transition ${
                              !isOptimizerRealityActive
                                ? 'bg-ef-yellow text-ef-void'
                                : 'text-ef-muted hover:text-ef-ink'
                            }`}
                          >
                            FARMABLE MAX
                          </button>
                          <button
                            type="button"
                            disabled={!hasSyncedInvestment}
                            onClick={() => {
                              setOptimizerAccountReality(true);
                              setSelectedTeamId('');
                            }}
                            title={
                              hasSyncedInvestment
                                ? 'Your exact current levels, skill ranks, essences & artifice — 0 leveling required'
                                : 'Sync your UID/SKPORT or edit operator builds in Manifest to enable As-Built Now'
                            }
                            className={`whitespace-nowrap px-2 py-0.5 font-bold uppercase transition disabled:cursor-not-allowed disabled:opacity-40 ${
                              isOptimizerRealityActive
                                ? 'bg-ef-cyan text-ef-void'
                                : 'text-ef-muted hover:text-ef-ink'
                            }`}
                          >
                            AS-BUILT NOW
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setAccountBestUniquePilots((v) => !v);
                            setSelectedTeamId('');
                          }}
                          title="Show at most 1 best squad per owned Pilot"
                          className={`whitespace-nowrap border px-2 py-0.5 font-mono text-[10px] font-bold uppercase transition ${
                            accountBestUniquePilots
                              ? 'border-ef-cyan/70 bg-ef-cyan/15 text-ef-cyan'
                              : 'border-ef-border bg-ef-well/90 text-ef-dim hover:text-ef-ink'
                          }`}
                        >
                          {accountBestUniquePilots ? '✓ 1 PER PILOT' : '1 PER PILOT'}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex min-w-0 items-center gap-2.5">
                    <OperatorPlate
                      operator={controlledOp}
                      size="md"
                      isPilot={roleMode === 'pilot'}
                      unowned={isFocusUnowned}
                    />

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-ef-yellow">
                          [ // 01 · {roleMode === 'pilot' ? 'PILOT' : 'FOCUS'} ]
                        </span>
                        <span className={`inline-flex items-center gap-1 border px-1.5 py-0.2 font-mono text-[10px] ${focusEl.badge}`}>
                          <ElementIcon element={controlledOp.element} size={10} />
                          {controlledOp.element}
                        </span>
                        <span className="inline-flex items-center gap-1 border border-ef-border bg-ef-well px-1.5 py-0.2 font-mono text-[10px] text-ef-muted">
                          <ProfessionIcon profession={controlledOp.profession} size={10} />
                          {controlledOp.profession}
                        </span>
                        {isFocusUnowned && (
                          <span className="border border-ef-danger/60 bg-ef-danger/15 px-1.5 py-0.2 font-mono text-[9px] font-bold uppercase text-ef-danger">
                            UNOWNED
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <h2 className="font-display text-base font-bold uppercase leading-none tracking-wide text-ef-ink xl:text-lg">
                          {controlledOp.name}
                        </h2>

                        {/* Inline P0-P5 stepper when potentialMode === 'mine' or Account Reality is active */}
                        {(potentialMode === 'mine' || isOptimizerRealityActive) && (
                          <div className="inline-flex items-center bg-ef-well/90 p-0.5">
                            {[0, 1, 2, 3, 4, 5].map((lv) => {
                              const active = (operatorPotentials[controlledOp.id] ?? 0) === lv;
                              return (
                                <button
                                  key={lv}
                                  onClick={() =>
                                    setOperatorPotentials((prev) => ({
                                      ...prev,
                                      [controlledOp.id]: lv,
                                    }))
                                  }
                                  className={`px-1.5 py-0.5 font-mono text-[10px] font-bold transition ${
                                    active
                                      ? 'bg-ef-yellow text-ef-void'
                                      : 'text-ef-dim hover:text-ef-ink'
                                  }`}
                                >
                                  P{lv}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <button
                          onClick={() => setInspectKitOpId(controlledOp.id)}
                          className="inline-flex items-center gap-1 bg-ef-well/90 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-ef-muted transition hover:bg-ef-elevated hover:text-ef-yellow"
                        >
                          <BookOpen className="h-3 w-3" /> KIT
                        </button>

                        <button
                          onClick={() => setPilotModalOpen(true)}
                          className="ef-chamfer-sm inline-flex items-center gap-1 bg-ef-yellow px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-ef-void transition hover:bg-ef-yellow-hot"
                        >
                          CHANGE OP <ChevronDown className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Center: Mode Switch + Roster & Weapon Pool Toggles */}
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 xl:shrink-0">
                  <div className="inline-flex bg-ef-well/90 p-0.5 font-mono text-[10px]">
                    <button
                      onClick={() => {
                        setOptimizerMode('focus');
                        setRoleMode('pilot');
                      }}
                      title="Lock this operator as zero-swap on-field Pilot"
                      className={`whitespace-nowrap px-2 py-1 font-bold uppercase transition ${
                        !isAccountBestMode && roleMode === 'pilot'
                          ? 'bg-ef-yellow text-ef-void'
                          : 'text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      PILOT THIS OP
                    </button>
                    <button
                      onClick={() => {
                        setOptimizerMode('focus');
                        setRoleMode('auto_pilot');
                      }}
                      title="Find best squad containing this operator and auto-select highest-DPS Pilot"
                      className={`whitespace-nowrap px-2 py-1 font-bold uppercase transition ${
                        !isAccountBestMode && roleMode === 'auto_pilot'
                          ? 'bg-ef-yellow text-ef-void'
                          : 'text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      AUTO-PILOT
                    </button>
                    <button
                      onClick={() => {
                        setOptimizerMode('account_best');
                        setSelectedTeamId('');
                      }}
                      title="Scan every 4-operator team from your owned operators, owned weapons & potentials (auto-picks best Pilot)"
                      className={`inline-flex items-center gap-1 whitespace-nowrap px-2 py-1 font-bold uppercase transition ${
                        isAccountBestMode
                          ? 'bg-ef-yellow text-ef-void'
                          : 'text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      <Sparkles className="h-3 w-3" /> MY ACCOUNT BEST
                    </button>
                  </div>

                  {/* Roster & Weapon Pool toggles (locked & greyed out when Account Reality or My Account Best is active) */}
                  {(() => {
                    const poolLocked = isOptimizerRealityActive || isAccountBestMode;
                    const lockReason = isOptimizerRealityActive
                      ? 'Locked to Owned by Account Reality'
                      : 'Locked to Owned by My Account Best';
                    const effectiveRoster = poolLocked ? 'owned' : rosterMode;
                    const effectiveWeapon = poolLocked ? 'owned' : weaponMode;
                    return (
                      <>
                        <div
                          title={poolLocked ? lockReason : undefined}
                          className={`inline-flex bg-ef-well/90 p-0.5 font-mono text-[10px] ${
                            poolLocked ? 'opacity-45' : ''
                          }`}
                        >
                          <button
                            disabled={poolLocked}
                            onClick={() => setRosterMode('all')}
                            className={`whitespace-nowrap px-2 py-1 font-bold uppercase transition disabled:cursor-not-allowed ${
                              effectiveRoster === 'all'
                                ? 'bg-ef-elevated text-ef-ink'
                                : 'text-ef-dim hover:text-ef-ink'
                            }`}
                          >
                            ALL OPS
                          </button>
                          <button
                            disabled={poolLocked}
                            onClick={() => setRosterMode('owned')}
                            className={`whitespace-nowrap px-2 py-1 font-bold uppercase transition disabled:cursor-not-allowed ${
                              effectiveRoster === 'owned'
                                ? 'bg-ef-yellow text-ef-void'
                                : 'text-ef-dim hover:text-ef-ink'
                            }`}
                          >
                            OWNED ({ownedOperators.length})
                          </button>
                        </div>

                        <div
                          title={poolLocked ? lockReason : undefined}
                          className={`inline-flex bg-ef-well/90 p-0.5 font-mono text-[10px] ${
                            poolLocked ? 'opacity-45' : ''
                          }`}
                        >
                          {(
                            [
                              { id: 'all', label: 'ALL WPN' },
                              { id: 'no_6star', label: '≤5★' },
                              { id: 'owned', label: 'OWNED' },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              disabled={poolLocked}
                              onClick={() => setWeaponMode(m.id)}
                              className={`whitespace-nowrap px-2 py-1 font-bold uppercase transition disabled:cursor-not-allowed ${
                                effectiveWeapon === m.id
                                  ? 'bg-ef-cyan text-ef-void'
                                  : 'text-ef-dim hover:text-ef-ink'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </>
                    );
                  })()}
                </div>

                {/* Right: Active Constraint Chips + Parameters Expand Button */}
                <div className="flex shrink-0 items-center gap-1.5">
                  <div className="hidden items-center gap-1 2xl:flex">
                    {paramChips.slice(0, 3).map((chip) => (
                      <span
                        key={chip.label}
                        className={`whitespace-nowrap border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                          chip.accent === 'yellow'
                            ? 'border-ef-yellow/50 bg-ef-yellow/12 text-ef-yellow'
                            : chip.accent === 'cyan'
                              ? 'border-ef-cyan/50 bg-ef-cyan/12 text-ef-cyan'
                              : chip.accent === 'danger'
                                ? 'border-ef-danger/50 bg-ef-danger/12 text-ef-danger'
                                : chip.accent === 'ok'
                                  ? 'border-ef-ok/50 bg-ef-ok/12 text-ef-ok'
                                  : 'border-ef-border bg-ef-well text-ef-muted'
                        }`}
                      >
                        {chip.label}
                      </span>
                    ))}
                  </div>

                  <button
                    onClick={() => setParamsOpen((v) => !v)}
                    className={`ef-chamfer-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase transition ${
                      paramsOpen
                        ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                        : 'border-ef-border-hi bg-ef-well text-ef-ink hover:border-ef-yellow hover:text-ef-yellow'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    PARAMETERS
                    {paramChips.length > 0 && (
                      <span
                        className={`px-1 font-mono text-[9px] tabular-nums 2xl:hidden ${
                          paramsOpen
                            ? 'bg-ef-void/20 text-ef-void'
                            : 'bg-ef-yellow/15 text-ef-yellow'
                        }`}
                      >
                        {paramChips.length}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* 1-LINE LIVE PLAIN-ENGLISH SOLVER SUMMARY STRIP */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ef-border/70 bg-ef-void/65 px-3.5 py-1.5 font-mono text-[10.5px] text-ef-muted">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="font-bold uppercase tracking-wider text-ef-yellow">
                    SOLVING:
                  </span>
                  <span>
                    {isAccountBestMode ? (
                      <>
                        Best squad from your account{' '}
                        <span className="text-ef-dim">(best Pilot per unique squad)</span>
                      </>
                    ) : roleMode === 'pilot' ? (
                      <>
                        Best squad with <strong className="text-ef-ink">{controlledOp.name}</strong>{' '}
                        locked as Pilot
                      </>
                    ) : (
                      <>
                        Best squad containing{' '}
                        <strong className="text-ef-ink">{controlledOp.name}</strong>{' '}
                        <span className="text-ef-dim">(best Pilot per unique squad)</span>
                      </>
                    )}
                  </span>
                  <span className="text-ef-border-hi">·</span>
                  <span>
                    {optimizerSettings.rosterMode === 'owned' ? (
                      <strong className="text-ef-ink">{ownedOperators.length} owned ops</strong>
                    ) : (
                      'all 36 ops'
                    )}
                  </span>
                  <span className="text-ef-border-hi">·</span>
                  <span>
                    {optimizerSettings.weaponMode === 'owned' ? (
                      <strong className="text-ef-cyan">{ownedWeapons.length} owned weapons</strong>
                    ) : optimizerSettings.weaponMode === 'no_6star' ? (
                      <strong className="text-ef-cyan">≤5★ weapons</strong>
                    ) : (
                      <strong className="text-ef-cyan">all weapons (incl. unowned 6★)</strong>
                    )}
                  </span>
                  <span className="text-ef-border-hi">·</span>
                  <span>
                    {isOptimizerRealityActive ? (
                      <strong className="text-ef-cyan">
                        your exact synced levels, skills, essences &amp; artifice
                      </strong>
                    ) : (
                      <>
                        {optimizerSettings.levelPreset === 'lv80' ? 'Lv80 / Sk9' : 'Lv90 / Sk12'} ·{' '}
                        {optimizerSettings.potentialMode === 'all_p0'
                          ? 'All P0'
                          : optimizerSettings.potentialMode === 'all_p5'
                            ? 'All P5'
                            : 'My P0–P5'}{' '}
                        · {optimizerSettings.gearArtifice === 'max' ? '3/3 Art' : '0/3 Art'} ·{' '}
                        {optimizerSettings.weaponHasEssence ? 'Max Essence' : 'No Essence'}
                      </>
                    )}
                  </span>
                </div>
              </div>

              {/* COLLAPSIBLE FINE-TUNING PARAMETERS TRAY */}
              {paramsOpen && (
                <div className="border-t border-ef-border bg-ef-well/90 px-4 py-3.5">
                  {isOptimizerRealityActive ? (
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-ef-cyan/50 bg-ef-cyan/10 px-3 py-2 font-mono text-[10.5px] text-ef-cyan">
                      <span>
                        <strong>ACCOUNT REALITY (AS-BUILT NOW) ACTIVE</strong> — Locked to your
                        Owned Operators, Owned Weapons, Potentials, and exact synced levels, skills,
                        essences &amp; per-slot artifice.
                      </span>
                      <button
                        type="button"
                        onClick={() => setOptimizerAccountReality(false)}
                        className="shrink-0 border border-ef-cyan/70 bg-ef-void px-2 py-0.5 text-[10px] font-bold uppercase text-ef-cyan hover:bg-ef-cyan hover:text-ef-void"
                      >
                        TURN OFF
                      </button>
                    </div>
                  ) : isAccountBestMode ? (
                    <div className="mb-3 border border-ef-yellow/40 bg-ef-yellow/10 px-3 py-2 font-mono text-[10.5px] text-ef-yellow">
                      <strong>MY ACCOUNT BEST (FARMABLE MAX)</strong> — Locked to your Owned
                      Operators, Owned Weapons &amp; Potentials, assuming farmable Lv90, Skill 12,
                      3/3 Artifice &amp; 6/6/3 Essence.
                    </div>
                  ) : null}

                  {(() => {
                    const statsLocked = isOptimizerRealityActive || isAccountBestMode;
                    return (
                      <>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
                          {/* Potential Mode */}
                          <div className={statsLocked ? 'opacity-45' : ''}>
                            <label className="block font-mono text-[10px] font-bold uppercase tracking-wider text-ef-dim">
                              POTENTIAL MODE {statsLocked ? '(LOCKED)' : ''}
                            </label>
                            <select
                              disabled={statsLocked}
                              value={statsLocked ? 'mine' : potentialMode}
                              onChange={(e) => setPotentialMode(e.target.value as PotentialMode)}
                              className="mt-1 w-full border border-ef-border-hi bg-ef-panel px-2.5 py-1.5 font-mono text-xs text-ef-ink focus:border-ef-yellow focus:outline-none disabled:cursor-not-allowed"
                            >
                              <option value="mine">My Roster P0–P5</option>
                              <option value="all_p0">All P0 (Base)</option>
                              <option value="all_p5">All P5 (Max)</option>
                            </select>
                          </div>

                          {/* Level Preset */}
                          <div className={statsLocked ? 'opacity-45' : ''}>
                            <label className="block font-mono text-[10px] font-bold uppercase tracking-wider text-ef-dim">
                              LEVEL PRESET{' '}
                              {isOptimizerRealityActive
                                ? '(SYNCED)'
                                : isAccountBestMode
                                  ? '(MAX)'
                                  : ''}
                            </label>
                            <select
                              disabled={statsLocked}
                              value={isAccountBestMode ? 'lv90' : levelPreset}
                              onChange={(e) => setLevelPreset(e.target.value as LevelPreset)}
                              className="mt-1 w-full border border-ef-border-hi bg-ef-panel px-2.5 py-1.5 font-mono text-xs text-ef-ink focus:border-ef-yellow focus:outline-none disabled:cursor-not-allowed"
                            >
                              <option value="lv90">
                                {isOptimizerRealityActive
                                  ? 'Synced Operator Levels'
                                  : 'Lv90 / Skill 12'}
                              </option>
                              <option value="lv80">Lv80 / Skill 9</option>
                            </select>
                          </div>

                          {/* Target Scenario */}
                          <div>
                            <label className="block font-mono text-[10px] font-bold uppercase tracking-wider text-ef-dim">
                              TARGET SCENARIO
                            </label>
                            <select
                              value={targetMode}
                              onChange={(e) => setTargetMode(e.target.value as TargetMode)}
                              className="mt-1 w-full border border-ef-border-hi bg-ef-panel px-2.5 py-1.5 font-mono text-xs text-ef-ink focus:border-ef-yellow focus:outline-none"
                            >
                              <option value="boss">Single Boss (1T)</option>
                              <option value="aoe">Wave AoE (3T)</option>
                            </select>
                          </div>

                          {/* Enemy Preset */}
                          <div>
                            <label className="block font-mono text-[10px] font-bold uppercase tracking-wider text-ef-dim">
                              ENEMY PROFILE
                            </label>
                            <select
                              value={enemyPreset}
                              onChange={(e) => setEnemyPreset(e.target.value as EnemyPreset)}
                              className="mt-1 w-full border border-ef-border-hi bg-ef-panel px-2.5 py-1.5 font-mono text-xs text-ef-ink focus:border-ef-yellow focus:outline-none"
                            >
                              {(Object.keys(ENEMY_PRESET_MAP) as EnemyPreset[]).map((k) => (
                                <option key={k} value={k}>
                                  {ENEMY_PRESET_MAP[k].label}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Gear Artifice */}
                          <div className={statsLocked ? 'opacity-45' : ''}>
                            <label className="block font-mono text-[10px] font-bold uppercase tracking-wider text-ef-dim">
                              T4 GEAR ARTIFICE{' '}
                              {isOptimizerRealityActive
                                ? '(SYNCED)'
                                : isAccountBestMode
                                  ? '(MAX)'
                                  : ''}
                            </label>
                            <select
                              disabled={statsLocked}
                              value={isAccountBestMode ? 'max' : gearArtifice}
                              onChange={(e) => setGearArtifice(e.target.value as GearArtifice)}
                              className="mt-1 w-full border border-ef-border-hi bg-ef-panel px-2.5 py-1.5 font-mono text-xs text-ef-ink focus:border-ef-yellow focus:outline-none disabled:cursor-not-allowed"
                            >
                              <option value="max">
                                {isOptimizerRealityActive
                                  ? 'Synced Per-Slot Artifice'
                                  : 'Max Artificed (3/3)'}
                              </option>
                              <option value="base">Base Unartificed (0/3)</option>
                            </select>
                          </div>
                        </div>

                        {/* Checkboxes + Lock Teammates + Exclude Operators */}
                        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-ef-border pt-3 font-mono text-xs">
                          <label
                            className={`inline-flex items-center gap-2 border border-ef-border bg-ef-panel px-2.5 py-1.5 text-ef-ink ${
                              statsLocked
                                ? 'cursor-not-allowed opacity-45'
                                : 'cursor-pointer hover:border-ef-border-hi'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={statsLocked}
                              checked={
                                isOptimizerRealityActive
                                  ? true
                                  : isAccountBestMode
                                    ? true
                                    : weaponHasEssence
                              }
                              onChange={(e) => setWeaponHasEssence(e.target.checked)}
                              className="accent-ef-yellow"
                            />
                            {isOptimizerRealityActive
                              ? 'Synced Essence Ranks'
                              : 'Max Weapon Essence'}
                          </label>

                          <label className="inline-flex cursor-pointer items-center gap-2 border border-ef-border bg-ef-panel px-2.5 py-1.5 text-ef-ink hover:border-ef-border-hi">
                            <input
                              type="checkbox"
                              checked={requireSustain}
                              onChange={(e) => setRequireSustain(e.target.checked)}
                              className="accent-ef-ok"
                            />
                            Require Sustain
                          </label>

                          {hasSyncedInvestment && (
                            <label
                              title="Evaluate ONLY your owned operators and owned weapons at their exact current synced levels, skills, essences & artifice (greys out manual overrides)"
                              className={`inline-flex cursor-pointer items-center gap-2 border px-2.5 py-1.5 transition ${
                                isOptimizerRealityActive
                                  ? 'border-ef-cyan bg-ef-cyan/15 font-bold text-ef-cyan'
                                  : 'border-ef-cyan/40 bg-ef-panel text-ef-ink hover:border-ef-cyan'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isOptimizerRealityActive}
                                onChange={(e) => setOptimizerAccountReality(e.target.checked)}
                                className="accent-ef-cyan"
                              />
                              Account Reality (As-Built Now)
                            </label>
                          )}

                    {/* Lock Teammates */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-ef-yellow" />
                      <select
                        aria-label="Lock teammate into squad"
                        value=""
                        disabled={lockedTeammates.length >= 3}
                        onChange={(e) => {
                          if (e.target.value) toggleLockTeammate(e.target.value);
                        }}
                        className="border border-ef-border-hi bg-ef-panel px-2 py-1.5 font-mono text-xs text-ef-ink focus:border-ef-yellow focus:outline-none disabled:opacity-50"
                      >
                        <option value="">
                          {lockedTeammates.length >= 3 ? 'Max 3 Locked' : '+ Lock Teammate...'}
                        </option>
                        {lockableOperators.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name} ({o.element})
                          </option>
                        ))}
                      </select>
                      {lockedTeammates.map((id) => {
                        const o = OPERATORS_BY_ID.get(id);
                        if (!o) return null;
                        return (
                          <button
                            key={id}
                            onClick={() => toggleLockTeammate(id)}
                            className="inline-flex items-center gap-1 border border-ef-yellow/60 bg-ef-yellow/15 px-2 py-1 font-mono text-[11px] font-bold text-ef-yellow hover:bg-ef-yellow hover:text-ef-void"
                          >
                            {o.name} <X className="h-3 w-3" />
                          </button>
                        );
                      })}
                    </div>

                    {/* Exclude Operators */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Ban className="h-3.5 w-3.5 text-ef-danger" />
                      <select
                        aria-label="Exclude operator from squad search"
                        value=""
                        onChange={(e) => {
                          if (e.target.value) toggleExcludeOperator(e.target.value);
                        }}
                        className="border border-ef-border-hi bg-ef-panel px-2 py-1.5 font-mono text-xs text-ef-ink focus:border-ef-danger focus:outline-none"
                      >
                        <option value="">- Exclude Operator...</option>
                        {excludableOperators.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name} ({o.element})
                          </option>
                        ))}
                      </select>
                      {excludedOperators.map((id) => {
                        const o = OPERATORS_BY_ID.get(id);
                        if (!o) return null;
                        return (
                          <button
                            key={id}
                            onClick={() => toggleExcludeOperator(id)}
                            className="inline-flex items-center gap-1 border border-ef-danger/60 bg-ef-danger/15 px-2 py-1 font-mono text-[11px] font-bold text-ef-danger hover:bg-ef-danger hover:text-ef-void"
                          >
                            {o.name} <X className="h-3 w-3" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </section>

            {/* MAIN MASTER-DETAIL GRID (ZONE B + ZONE C) */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* ZONE B (4/12): RANKED SQUAD SOLUTIONS */}
              <div className="space-y-2.5 lg:col-span-4">
                <SectionHeader
                  index="02"
                  title={isAccountBestMode ? 'BEST TEAMS FROM YOUR ACCOUNT' : 'RANKED SQUADS'}
                  right={
                    <div className="flex items-center gap-2">
                      <span className="whitespace-nowrap tabular-nums">
                        {isAccountBestMode
                          ? `${accountBestResult.evaluatedSquads.toLocaleString()} squads · ${Math.round(accountBestResult.elapsedMs)}ms`
                          : `${searchResult.evaluatedCount.toLocaleString()} · ${Math.round(searchResult.elapsedMs)}ms`}
                      </span>
                      <button
                        onClick={() => setMobileSquadsOpen((v) => !v)}
                        className="inline-flex items-center gap-1 border border-ef-border-hi bg-ef-well px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-ef-yellow lg:hidden"
                      >
                        {mobileSquadsOpen ? 'HIDE ALL' : `ALL ${optimizerTeams.length}`}
                        {mobileSquadsOpen ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  }
                />

                {isOptimizerBusy && optimizerTeams.length === 0 ? (
                  <div className="ef-scanline ef-frame border border-ef-border bg-ef-panel p-6 text-center font-mono text-xs uppercase tracking-wider text-ef-yellow">
                    {isAccountBestMode
                      ? 'SCANNING ALL 4-OPERATOR TEAMS FROM YOUR OWNED ROSTER...'
                      : 'INITIALIZING TALOS-II SOLVER WORKER...'}
                  </div>
                ) : optimizerTeams.length === 0 ? (
                  <div className="ef-frame border border-ef-border bg-ef-panel p-6 text-center font-mono text-xs text-ef-muted">
                    {isAccountBestMode && ownedOperators.length < 4
                      ? `YOU HAVE ${ownedOperators.length} OWNED OPERATORS — SYNC YOUR ACCOUNT OR MARK AT LEAST 4 IN 03 MANIFEST.`
                      : 'NO VALID 4-OPERATOR SQUADS FOUND WITH CURRENT CONSTRAINTS.'}
                    <div className="mt-2.5 flex flex-wrap justify-center gap-2">
                      {isAccountBestMode && ownedOperators.length < 4 && (
                        <button
                          onClick={() => setSyncModalOpen(true)}
                          className="border border-ef-yellow bg-ef-yellow px-2.5 py-1 font-bold uppercase text-ef-void hover:bg-ef-yellow-hot"
                        >
                          SYNC UID / SKPORT
                        </button>
                      )}
                      <button
                        onClick={() => setTab('roster')}
                        className="border border-ef-yellow/60 bg-ef-yellow/15 px-2.5 py-1 font-bold uppercase text-ef-yellow hover:bg-ef-yellow hover:text-ef-void"
                      >
                        OPEN MANIFEST
                      </button>
                      {!isAccountBestMode && (
                        <button
                          onClick={() => {
                            setOptimizerAccountReality(false);
                            setRosterMode('all');
                          }}
                          className="border border-ef-border-hi bg-ef-well px-2.5 py-1 font-bold uppercase text-ef-ink hover:border-ef-yellow"
                        >
                          SWITCH TO ALL OPS
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <EndfieldTargetLock
                    triggerKey={fionaHighlightKey}
                    badge="SOLVE LOCKED"
                    scrollOnTrigger
                  >
                    <div
                      className={`space-y-2 transition-opacity ${isOptimizerBusy ? 'opacity-72' : 'opacity-100'}`}
                    >
                      {isOptimizerBusy && (
                        <div className="ef-scanline border border-ef-yellow/60 bg-ef-yellow/10 px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-yellow">
                          <span className="ef-pulse-beacon mr-1.5 inline-block h-1.5 w-1.5 bg-ef-yellow" />
                          SCANNING SQUAD MATRIX · COMPUTING OPTIMAL LOADOUTS...
                        </div>
                      )}
                      {optimizerTeams.map((team, idx) => {
                        const active = selectedTeam?.id === team.id;
                        const hiddenOnMobile = !mobileSquadsOpen && !active && idx > 2;
                        const hiddenOnDesktop = !showAllSquads && !active && idx >= 5;
                        const pilotMember =
                          team.members.find((m) => m.operator.id === team.controlledId) ||
                          team.members[0];
                        const ordered4 = [...team.members].sort((a, b) =>
                          a.operator.id === team.controlledId
                            ? -1
                            : b.operator.id === team.controlledId
                              ? 1
                              : b.dps.total - a.dps.total
                        );
                        const pilotShare = Math.round(
                          (pilotMember.dps.total / Math.max(1, team.totalDps)) * 100
                        );
                        const relPct = Math.min(100, (team.totalDps / topTeamDps) * 100);
                        const delta = baselineDps ? formatDeltaPct(team.totalDps, baselineDps) : null;
                        const rankLabel = String(idx + 1).padStart(2, '0');

                        return (
                          <button
                            key={team.id}
                            onClick={() => setSelectedTeamId(team.id)}
                            style={
                              idx < 6
                                ? { animationDelay: `${idx * 38}ms` }
                                : undefined
                            }
                            className={`relative w-full p-3 text-left transition ${
                              idx < 6 ? 'ef-row-stagger' : ''
                            } ${
                              hiddenOnMobile && hiddenOnDesktop
                                ? 'hidden'
                                : hiddenOnMobile
                                  ? 'hidden lg:block'
                                  : hiddenOnDesktop
                                    ? 'block lg:hidden'
                                    : ''
                            } ${
                              active
                                ? 'ef-frame border border-ef-yellow bg-ef-elevated'
                                : 'border border-ef-border/60 bg-ef-panel/90 hover:border-ef-border-hi hover:bg-ef-elevated/60'
                            }`}
                          >
                          {/* Top Row: Index Square + Total DPS + % vs Baseline */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`flex h-6 w-6 shrink-0 items-center justify-center font-mono text-xs font-bold tabular-nums ${
                                  idx === 0
                                    ? 'bg-ef-yellow text-ef-void'
                                    : active
                                      ? 'border border-ef-yellow text-ef-yellow'
                                      : 'bg-ef-well text-ef-muted'
                                }`}
                              >
                                {rankLabel}
                              </span>
                              <span className="font-mono text-lg font-bold leading-none tabular-nums text-ef-ink">
                                {formatDps(team.totalDps)}
                                <span className="ml-1 text-[10px] font-normal uppercase text-ef-muted">
                                  DPS
                                </span>
                              </span>
                            </div>

                            {delta && !delta.neutral && (
                              <span
                                className={`px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                                  delta.positive
                                    ? 'bg-ef-ok/15 text-ef-ok'
                                    : 'bg-ef-danger/15 text-ef-danger'
                                }`}
                              >
                                {delta.text}
                              </span>
                            )}
                          </div>

                          {/* Normalized Relative DPS Progress Bar */}
                          <div className="mt-2 h-1 w-full bg-ef-void">
                            <div
                              style={{ width: `${relPct}%` }}
                              className={`h-full transition-all duration-300 ${
                                idx === 0
                                  ? 'bg-ef-yellow'
                                  : active
                                    ? 'bg-ef-cyan'
                                    : 'bg-ef-border-hi'
                              }`}
                            />
                          </div>

                          {/* 4-Unit Equal Grid — surface-contrast tiles without nested 1px wireframes */}
                          <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                            {ordered4.map((m) => {
                              const isSquadPilot = m.operator.id === team.controlledId;
                              const el = ELEMENT_STYLES[m.operator.element];
                              const thumb = getOperatorIconUrl(m.operator.id);
                              return (
                                <div
                                  key={m.operator.id}
                                  className={`min-w-0 px-1.5 py-1.5 ${
                                    isSquadPilot
                                      ? 'border-t-2 border-ef-yellow bg-ef-yellow/10'
                                      : 'bg-ef-well/75'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    {thumb ? (
                                      <img
                                        src={thumb}
                                        alt=""
                                        decoding="async"
                                        className="h-5 w-5 shrink-0 bg-ef-void object-cover object-top"
                                      />
                                    ) : (
                                      <ElementIcon
                                        element={m.operator.element}
                                        size={10}
                                        className={el.text}
                                      />
                                    )}
                                    {isSquadPilot ? (
                                      <span className="font-mono text-[8px] font-bold uppercase text-ef-yellow">
                                        PILOT
                                      </span>
                                    ) : (
                                      <ElementIcon
                                        element={m.operator.element}
                                        size={10}
                                        className={el.text}
                                      />
                                    )}
                                  </div>
                                  <div
                                    className={`mt-1 truncate font-display text-[10.5px] font-bold leading-tight tracking-tight ${
                                      isSquadPilot ? 'text-ef-yellow' : 'text-ef-ink'
                                    }`}
                                    title={m.operator.name}
                                  >
                                    {m.operator.name}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Mono Telemetry Footer */}
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] uppercase text-ef-muted">
                            <span className="truncate">
                              PILOT <strong className="text-ef-ink">{pilotShare}%</strong> ·{' '}
                              {pilotMember.gear.activeSuit
                                ? `3PC ${pilotMember.gear.activeSuit.name}`
                                : 'FLEX'}
                            </span>
                            <span className="shrink-0 tabular-nums">
                              SP +{team.synergy.spGeneratedPerSec}/s
                              {team.synergy.hasSustain ? ' · SUSTAIN' : ''}
                            </span>
                          </div>
                        </button>
                      );
                    })}

                    {optimizerTeams.length > 5 && (
                      <button
                        onClick={() => setShowAllSquads((v) => !v)}
                        className="hidden w-full items-center justify-center gap-1.5 border border-ef-border/70 bg-ef-well/70 py-2 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-muted transition hover:border-ef-yellow/60 hover:text-ef-yellow lg:flex"
                      >
                        {showAllSquads ? (
                          <>
                            COLLAPSE TO TOP 5 <ChevronUp className="h-3.5 w-3.5" />
                          </>
                        ) : (
                          <>
                            SHOW ALL {optimizerTeams.length} RANKED SQUADS{' '}
                            <ChevronDown className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    )}
                    </div>
                  </EndfieldTargetLock>
                )}
              </div>

              {/* ZONE C (8/12): TACTICAL SQUAD DOSSIER */}
              <div className="space-y-2.5 lg:col-span-8">
                {selectedTeam &&
                  !isAccountBestMode &&
                  roleMode === 'auto_pilot' &&
                  selectedTeam.controlledId !== controlledOp.id && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border border-ef-cyan/45 bg-ef-cyan/8 px-3.5 py-2 font-mono text-[10.5px] text-ef-cyan">
                      <span>
                        <strong>AUTO-PILOT NOTE:</strong>{' '}
                        <strong>
                          {OPERATORS_BY_ID.get(selectedTeam.controlledId)?.name ??
                            selectedTeam.controlledId}
                        </strong>{' '}
                        out-pilots <strong>{controlledOp.name}</strong> on this exact 4-op squad
                        (1 best Pilot shown per unique squad).
                      </span>
                      <button
                        type="button"
                        onClick={() => setRoleMode('pilot')}
                        className="shrink-0 border border-ef-yellow/70 bg-ef-yellow/15 px-2 py-0.5 text-[10px] font-bold uppercase text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void"
                      >
                        LOCK {controlledOp.name.toUpperCase()} AS PILOT
                      </button>
                    </div>
                  )}

                {selectedTeam ? (
                  <TeamDetail
                    team={selectedTeam}
                    settings={optimizerSettings}
                    baselineDps={baselineDps}
                    baselineLabel="Baseline"
                    onSetAsBaseline={handlePinTeamAsBaseline}
                    onShareTeam={handleShareTeam}
                    shareCopied={shareCopied}
                    onSelectPilot={(id) => {
                      setControlledId(id);
                      setOptimizerMode('focus');
                      setSelectedTeamId('');
                    }}
                    onInspectKit={(id) => setInspectKitOpId(id)}
                  />
                ) : (
                  <div className="ef-frame border border-ef-border bg-ef-panel p-10 text-center font-mono text-xs uppercase text-ef-dim">
                    {isOptimizerBusy ? 'AWAITING SOLVER TELEMETRY...' : 'NO SQUAD SELECTED.'}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="mt-8 border-t border-ef-border bg-ef-panel/60 px-4 py-4">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-ef-dim">
          <span>
            UNOFFICIAL FAN TOOL · Not affiliated with Hypergryph, Mountain Contour, or Gryphline.
            Game data and visual assets belong to their respective owners. All roster &amp; settings
            data stays locally in your browser.
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setAboutTab('overview')}
              className="text-ef-muted underline decoration-ef-border hover:text-ef-yellow"
            >
              ABOUT
            </button>
            <button
              type="button"
              onClick={() => setAboutTab('privacy')}
              className="text-ef-muted underline decoration-ef-border hover:text-ef-yellow"
            >
              PRIVACY
            </button>
            <button
              type="button"
              onClick={() => setAboutTab('mcp')}
              className="text-ef-muted underline decoration-ef-border hover:text-ef-cyan"
            >
              AI MCP GUIDE
            </button>
            <button
              type="button"
              onClick={() => setAboutTab('changelog')}
              className="text-ef-muted underline decoration-ef-border hover:text-ef-yellow"
            >
              CHANGELOG
            </button>
            <span>
              DATA: <a href="https://github.com/rmxlinux/EndfieldData" target="_blank" rel="noreferrer" className="text-ef-muted underline decoration-ef-border hover:text-ef-yellow">EndfieldData</a> ({GAME_DATA.meta.operatorCount} ops · {GAME_DATA.meta.weaponCount} weapons)
            </span>
            <a href="https://github.com/jirachaii/endfield-planner" target="_blank" rel="noreferrer" className="text-ef-muted underline decoration-ef-border hover:text-ef-yellow">
              GITHUB ↗
            </a>
          </div>
        </div>
      </footer>

      {/* MODALS */}
      <PilotSelectorModal
        open={pilotModalOpen}
        selectedId={controlledOp.id}
        rosterMode={isOptimizerRealityActive ? 'owned' : rosterMode}
        ownedOperators={ownedOperators}
        operatorPotentials={operatorPotentials}
        onSelect={(id) => {
          setControlledId(id);
          setOptimizerMode('focus');
          setSelectedTeamId('');
        }}
        onClose={() => setPilotModalOpen(false)}
      />

      <KitInspectorModal
        operator={inspectKitOp}
        potential={inspectKitPotential}
        levelPreset={levelPreset}
        ownedWeaponIds={ownedWpnSet}
        onClose={() => setInspectKitOpId(null)}
      />

      <OperatorBuildModal
        operator={editBuildOp}
        owned={editBuildOp ? ownedOpSet.has(editBuildOp.id) : false}
        potential={editBuildOp ? (operatorPotentials[editBuildOp.id] ?? 0) : 0}
        investment={editBuildOp ? operatorInvestments[editBuildOp.id] : undefined}
        weaponPotentials={weaponPotentials}
        onSave={handleSaveOperatorBuild}
        onClearInvestment={handleClearOperatorInvestment}
        onInspectKit={(opId) => setInspectKitOpId(opId)}
        escapeDisabled={inspectKitOp !== null}
        onClose={() => setEditBuildOpId(null)}
      />

      <WeaponInspectorModal
        weapon={inspectWeapon}
        owned={inspectWeapon ? ownedWpnSet.has(inspectWeapon.id) : false}
        copyPotentials={inspectWeaponCopyPots}
        ownedOperatorIds={ownedOpSet}
        onClose={() => setInspectWeaponId(null)}
        onSelectPilot={(opId) => {
          setControlledId(opId);
          setOptimizerMode('focus');
          setSelectedTeamId('');
          setTab('optimizer');
        }}
        onInspectOperatorKit={(opId) => setInspectKitOpId(opId)}
      />

      <AccountSyncModal
        open={syncModalOpen}
        lastSyncProfile={lastSyncProfile}
        onClose={() => setSyncModalOpen(false)}
        onApplySync={handleApplyAccountSync}
        getTransferPayload={() => ({
          ownedOperators,
          ownedWeapons,
          operatorPotentials,
          weaponPotentials,
          weaponCopies,
          weaponCopyPotentials,
          operatorInvestments,
          useAccountInvestment,
          baseline,
          savedPresets,
          dijiangSettings,
          outpostSettings,
          exportedAt: new Date().toISOString(),
        })}
        onImportTransferOrFile={handleImportTransferOrFile}
      />

      <AboutModal
        open={aboutTab !== null}
        initialTab={aboutTab ?? 'overview'}
        onClose={() => setAboutTab(null)}
        onResetLocalData={handleResetAllLocalData}
      />

      {/* FIONA COMMS OFFICER — IN-GAME ENDFIELD CALL HUD OVERLAY */}
      <FionaCommsToast
        transmission={fionaTransmission}
        onDismiss={() => setFionaTransmission(null)}
        onUndo={handleUndo}
      />
    </div>
  );
}

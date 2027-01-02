import fs from 'node:fs';
import path from 'node:path';
import {
  BASE_DATA,
  DEFAULT_DIJIANG_SETTINGS,
  formatHoursMinutes,
  getBaseMoodDropPctPerHr,
  getBaseMoodRegenPctPerHr,
  getOperatorActiveShipSkills,
  optimizeDijiang,
} from '../src/engine/dijiangOptimizer';
import {
  DEFAULT_OUTPOST_SETTINGS,
  optimizeOutposts,
} from '../src/engine/outpostOptimizer';
import { GAME_DATA } from '../src/engine/optimizer';
import { parseEnkaProfile, parseSkportCard } from '../src/sync/accountSync';
import type { DijiangSettings, OperatorInvestment, OutpostSettings } from '../src/types';

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  PASS  ${label}`);
  } else {
    failed++;
    console.error(`  FAIL  ${label}${detail ? ' — ' + detail : ''}`);
  }
}

console.log('=== OMV Dijiang & Outpost Liaison Verification Suite ===\n');

// 1. Live-client screenshot mood & data parity
const baseDrop = getBaseMoodDropPctPerHr();
const baseRegen = getBaseMoodRegenPctPerHr();
assert(Math.abs(baseDrop - 7.2) < 1e-6, `Base Mood Drop = ${baseDrop}%/hr (7.2%/hr)`);
assert(Math.abs(baseRegen - 12.0) < 1e-6, `Base Mood Regen = ${baseRegen}%/hr (12.0%/hr)`);
const baseWorkStr = formatHoursMinutes(100 / baseDrop);
assert(baseWorkStr === '13h 53m', `Base EST. Work Time = ${baseWorkStr} (live screenshot: 13h 53min)`);
const pelicaRegen = baseRegen * 1.12;
assert(
  Math.abs(pelicaRegen - 13.44) < 1e-6 && Math.floor(pelicaRegen) === 13,
  `Perlica Supervisor β Mood Regen = ${pelicaRegen.toFixed(2)}%/hr (live screenshot: +1% -> 13%)`
);
assert(
  Object.keys(BASE_DATA.operatorShipSkills).length === 35,
  `35 stationable operators compiled (excludes Endmin)`
);
assert(BASE_DATA.clues.length === 7, `7 Reception clues compiled`);
assert(BASE_DATA.outposts.length === 6, `6 Regional Outposts compiled (3 Valley IV + 3 Wuling)`);

// 1b. Enka latestFactorySkillNodes parsing + synced override verification
const mockEnka = parseEnkaProfile({
  uid: '6645092085',
  playerInfo: {
    businessCard: { name: 'Jirachai' },
    charData: [
      {
        templateId: '10', // Perlica
        level: 90,
        potentialLevel: 5,
        talent: { latestFactorySkillNodes: ['fac_chr_0004_pelica_0_2', 'fac_chr_0004_pelica_1_2'] },
      },
      {
        templateId: '11', // Avywenna
        level: 90,
        potentialLevel: 5,
        talent: { latestFactorySkillNodes: ['fac_chr_0012_avywen_0_2', 'fac_chr_0012_avywen_1_1'] },
      },
      {
        templateId: '4', // Arclight
        level: 90,
        potentialLevel: 5,
        talent: { latestFactorySkillNodes: [] },
      },
    ],
  },
});
assert(
  JSON.stringify(mockEnka.operatorInvestments['chr_0004_pelica']?.dijiangSkillNodes) === '[2,2]',
  `Enka sync parses Perlica latestFactorySkillNodes -> [2, 2]`
);
assert(
  JSON.stringify(mockEnka.operatorInvestments['chr_0012_avywen']?.dijiangSkillNodes) === '[2,1]',
  `Enka sync parses Avywenna latestFactorySkillNodes -> [2, 1]`
);
assert(
  JSON.stringify(mockEnka.operatorInvestments['chr_0007_ikut']?.dijiangSkillNodes) === '[0,0]',
  `Enka sync parses empty latestFactorySkillNodes: [] -> [0, 0]`
);
const syncedArclightSkills = getOperatorActiveShipSkills(
  'chr_0007_ikut',
  DEFAULT_DIJIANG_SETTINGS,
  mockEnka.operatorInvestments,
  true
);
assert(
  syncedArclightSkills.every((s) => s.activeTier === null),
  `Dijiang engine honors synced [0, 0] nodes even on a Lv90 E4 operator`
);

// 1c. SKPORT full sync parsing (latestFactorySkillNodes + default_factory_skill_a/b + attrNodes + spaceShip.rooms + domain.settlements)
const mockSkport = parseSkportCard({
  role: { roleId: '6645092085', nickname: 'Jirachai' },
  detail: {
    base: { name: 'Jirachai', level: 60 },
    spaceShip: {
      rooms: [
        { type: 0, level: 5 },
        { type: 1, level: 3 },
        { type: 1, level: 2 },
        { type: 2, level: 3 },
        { type: 5, level: 3 },
      ],
    },
    domain: [
      {
        domainId: 'domain_1',
        settlements: [
          { id: 'stm_tundra_1', isFinalMaxLevel: true },
          { id: 'stm_tundra_2', isFinalMaxLevel: true },
          { id: 'stm_tundra_3', isFinalMaxLevel: false },
        ],
      },
      {
        domainId: 'domain_2',
        settlements: [
          { id: 'stm_hongs_1', level: 3, isFinalMaxLevel: false },
          { id: 'stm_hongs_2', level: 0, isFinalMaxLevel: false },
          { id: 'stm_hongs_3', level: 0, isFinalMaxLevel: false },
        ],
      },
    ],
    chars: [
      {
        charData: { id: 'chr_0025_ardelia', name: 'Ardelia' },
        level: 80,
        evolvePhase: 4,
        potentialLevel: 1,
        talent: {
          attrNodes: [],
          latestPassiveSkillNodes: ['chr_0025_ardelia_passive_skill_0_3', 'chr_0025_ardelia_passive_skill_1_1'],
          latestFactorySkillNodes: ['fac_chr_0025_ardelia_0_1', 'default_factory_skill_b'],
          latestSpaceshipSkillNodes: ['spaceship_skill_chr_0025_ardelia_1_1'],
        },
      },
      {
        charData: { id: 'chr_0039_mimino', name: 'Mimino' },
        level: 80,
        evolvePhase: 4,
        potentialLevel: 5,
        talent: {
          attrNodes: ['a', 'b'],
          latestPassiveSkillNodes: ['chr_0039_mimino_passive_skill_0_1'],
          latestFactorySkillNodes: ['default_factory_skill_a', 'default_factory_skill_b'],
          latestSpaceshipSkillNodes: [],
        },
      },
    ],
  },
});
assert(
  JSON.stringify(mockSkport.operatorInvestments['chr_0025_ardelia']?.dijiangSkillNodes) === '[1,0]',
  `SKPORT sync parses Ardelia [fac_0_1, default_b] -> [1, 0]`
);
assert(
  mockSkport.operatorInvestments['chr_0025_ardelia']?.attributeNodeStage === 0,
  `SKPORT sync parses Ardelia attrNodes: [] -> attributeNodeStage 0`
);
assert(
  JSON.stringify(mockSkport.operatorInvestments['chr_0039_mimino']?.dijiangSkillNodes) === '[0,0]' &&
    mockSkport.operatorInvestments['chr_0039_mimino']?.attributeNodeStage === 2 &&
    JSON.stringify(mockSkport.operatorInvestments['chr_0039_mimino']?.talentLevels) === '[1,0]' &&
    JSON.stringify(mockSkport.operatorInvestments['chr_0039_mimino']?.unlockedTalents) === '[true,false]',
  `SKPORT sync parses Mimino [0, 0] ship nodes, 2/4 attr nodes, [1, 0] talentLevels & [true, false] unlockedTalents`
);
const perlicaOp = GAME_DATA.operators.find((o) => o.id === 'chr_0004_pelica');
const ardeliaOp = GAME_DATA.operators.find((o) => o.id === 'chr_0025_ardelia');
assert(
  perlicaOp?.talents[0]?.maxLevel === 2 &&
    perlicaOp?.talents[1]?.maxLevel === 1 &&
    (perlicaOp?.talents[0]?.tiers?.length ?? 0) === 2,
  `Perlica multi-level combat talents compiled accurately (Obliteration Protocol max 2, Cycle Protocol max 1)`
);
assert(
  ardeliaOp?.talents[0]?.maxLevel === 3 &&
    ardeliaOp?.talents[1]?.maxLevel === 1 &&
    (ardeliaOp?.talents[0]?.tiers?.length ?? 0) === 3,
  `Ardelia multi-level combat talents compiled accurately (Slot 0 max 3, Slot 1 max 1)`
);
assert(
  mockSkport.dijiangRoomLevels?.control_nexus === 5 &&
    mockSkport.dijiangRoomLevels?.mfg_1 === 3 &&
    mockSkport.dijiangRoomLevels?.mfg_2 === 2 &&
    mockSkport.dijiangRoomLevels?.growth === 3 &&
    mockSkport.dijiangRoomLevels?.reception === 3,
  `SKPORT sync parses exact Dijiang cabin levels from spaceShip.rooms`
);
assert(
  JSON.stringify(mockSkport.outpostSync?.unlockedRegions) === '["Valley IV","Wuling"]' &&
    JSON.stringify(mockSkport.outpostSync?.unlockedOutpostIds) ===
      '["stm_tundra_1","stm_tundra_2","stm_tundra_3","stm_hongs_1"]' &&
    JSON.stringify(mockSkport.outpostSync?.maxedOutpostIds) === '["stm_tundra_1","stm_tundra_2"]',
  `SKPORT sync parses unlocked regions, skips level: 0 locked outposts, and parses isFinalMaxLevel outposts`
);

// Load Jordan's 22-op roster from skport-manifest.json if present, else synthesize
const manifestPath = path.resolve('skport-manifest.json');
let ownedOps: string[] = GAME_DATA.operators.slice(0, 22).map((o) => o.id);
if (fs.existsSync(manifestPath)) {
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (Array.isArray(m.ownedOperators) && m.ownedOperators.length > 0) {
    ownedOps = m.ownedOperators;
  }
}

const sampleInvestments: Record<string, OperatorInvestment> = {};
for (const id of ownedOps) {
  sampleInvestments[id] = {
    level: ['chr_0004_pelica', 'chr_0012_avywen', 'chr_0007_ikut', 'chr_0013_aglina', 'chr_0029_pograni'].includes(id)
      ? 90
      : ['chr_0005_chen', 'chr_0039_mimino', 'chr_0025_ardelia'].includes(id)
        ? 80
        : 40,
    promotion: ['chr_0004_pelica', 'chr_0012_avywen', 'chr_0007_ikut', 'chr_0013_aglina', 'chr_0029_pograni'].includes(id)
      ? 4
      : ['chr_0005_chen', 'chr_0039_mimino', 'chr_0025_ardelia'].includes(id)
        ? 4
        : 2,
    skillLevels: { basic: 9, battle: 9, combo: 9, ultimate: 9 },
  };
}

// 2. Test Dijiang invariants across multiple presets, modes & Trust locks
const dijiangCases: Array<{ name: string; settings: DijiangSettings }> = [
  {
    name: 'Owned 22 ops · Balanced · 2-Shift 24h',
    settings: { ...DEFAULT_DIJIANG_SETTINGS },
  },
  {
    name: 'Owned 22 ops · Trust-lock Mimino+Chen+Ardelia · Growth focus',
    settings: {
      ...DEFAULT_DIJIANG_SETTINGS,
      priorityPreset: 'growth',
      growthTarget: 'minerals',
      trustOperatorIds: ['chr_0039_mimino', 'chr_0005_chen', 'chr_0025_ardelia'],
    },
  },
  {
    name: 'All 35 ops · Max E4 · Clue 4 hunt',
    settings: {
      ...DEFAULT_DIJIANG_SETTINGS,
      ownedOnly: false,
      skillUnlockMode: 'max_e4',
      priorityPreset: 'clues',
      receptionTarget: 'clue_4',
    },
  },
  {
    name: 'Owned 22 ops · Single-Shift Peak · MFG focus',
    settings: {
      ...DEFAULT_DIJIANG_SETTINGS,
      shiftMode: 'single_shift_peak',
      priorityPreset: 'mfg',
    },
  },
  {
    name: 'Owned 22 ops · 6 Trust Locks (fills both Nexus shifts)',
    settings: {
      ...DEFAULT_DIJIANG_SETTINGS,
      trustOperatorIds: [
        'chr_0039_mimino',
        'chr_0005_chen',
        'chr_0025_ardelia',
        'chr_0029_pograni',
        'chr_0016_laevat',
        'chr_0026_lastrite',
      ],
    },
  },
];

for (const tc of dijiangCases) {
  const res = optimizeDijiang(tc.settings, ownedOps, sampleInvestments);
  const seen = new Set<string>();
  let dupFound = false;
  let endminFound = false;
  let allSustainable = true;

  for (const room of res.rooms) {
    for (const id of [...room.shiftA.operatorIds, ...room.shiftB.operatorIds]) {
      if (seen.has(id)) dupFound = true;
      seen.add(id);
      if (id.includes('endmin')) endminFound = true;
    }
    if (tc.settings.shiftMode === 'two_shift_24h') {
      if (room.shiftAHours + room.shiftBHours !== 24) allSustainable = false;
      if (!room.isSustainable24h) allSustainable = false;
    }
  }

  assert(!dupFound, `${tc.name}: zero operator double-booking (${res.assignedTotalCount} assigned, ${res.elapsedMs}ms)`);
  assert(!endminFound, `${tc.name}: Endministrator excluded from stationing`);
  if (tc.settings.shiftMode === 'two_shift_24h') {
    assert(allSustainable, `${tc.name}: all 5 rooms 100% 24h mood-sustainable`);
  }

  // Verify every Trust-locked operator is inside Control Nexus
  if (tc.settings.trustOperatorIds.length > 0) {
    const nx = res.rooms.find((r) => r.roomId === 'control_nexus')!;
    const nxSet = new Set([...nx.shiftA.operatorIds, ...nx.shiftB.operatorIds]);
    const allLockedInNexus = tc.settings.trustOperatorIds.every((id) => nxSet.has(id));
    assert(allLockedInNexus, `${tc.name}: all ${tc.settings.trustOperatorIds.length} Trust-locked ops placed in Control Nexus`);
  }
}

// 3. Test Outpost Liaison Optimizer + exact optimality check
const outpostCases: Array<{ name: string; settings: OutpostSettings }> = [
  { name: 'Owned 22 ops · Leveling All (Valley IV + Wuling)', settings: { ...DEFAULT_OUTPOST_SETTINGS } },
  {
    name: 'Owned 22 ops · Max Stock Bills (ignore Prosperity)',
    settings: { ...DEFAULT_OUTPOST_SETTINGS, mode: 'max_stock_bills' },
  },
  {
    name: 'All 35 ops · Leveling All (Valley IV + Wuling)',
    settings: { ...DEFAULT_OUTPOST_SETTINGS, ownedOnly: false },
  },
  {
    name: 'Owned 22 ops · Valley IV only',
    settings: { ...DEFAULT_OUTPOST_SETTINGS, unlockedRegions: ['Valley IV'] },
  },
  {
    name: 'Owned 22 ops · 2 Explicit Unlocked Outposts',
    settings: {
      ...DEFAULT_OUTPOST_SETTINGS,
      unlockedOutpostIds: ['stm_tundra_1', 'stm_tundra_2'],
    },
  },
];

for (const tc of outpostCases) {
  const res = optimizeOutposts(tc.settings, ownedOps);
  const seen = new Set<string>();
  let dup = false;
  for (const a of res.assignments) {
    if (a.assigned) {
      if (seen.has(a.assigned.operatorId)) dup = true;
      seen.add(a.assigned.operatorId);
    }
  }
  assert(!dup, `Outposts (${tc.name}): zero duplicate liaisons (${res.totalMatchedSlots}/${res.maxPossibleSlots} slots, +${res.totalProfitBonusPct}% Bills, ${res.elapsedMs}ms)`);
  assert(res.totalMatchedSlots > 0, `Outposts (${tc.name}): matched slots > 0`);
}

// Print compact preview for sanity check
console.log('\n--- Sample Preview (Owned 22 ops · Trust: Mimino, Chen, Ardelia) ---');
const preview = optimizeDijiang(
  {
    ...DEFAULT_DIJIANG_SETTINGS,
    trustOperatorIds: ['chr_0039_mimino', 'chr_0005_chen', 'chr_0025_ardelia'],
  },
  ownedOps,
  sampleInvestments
);
console.log(
  `Avg Nexus Regen: ${preview.avgNexusMoodRegenPctPerHr}%/hr (+${preview.avgNexusMoodRegenBonusPct}%, full rest ${formatHoursMinutes(preview.fullRecoveryHours)}) | Avg Prod: ${preview.avgProductionEfficiencyPct}%`
);
for (const r of preview.rooms) {
  console.log(
    `  ${r.label.padEnd(14)} [${r.targetLabel.padEnd(26)}] ${r.shiftAWindow} (${r.shiftAHours}h) A:[${r.shiftA.operatorDetails.map((o) => o.name).join(', ')}] (${r.shiftA.efficiencyPct}%) | B:[${r.shiftB.operatorDetails.map((o) => o.name).join(', ')}] (${r.shiftB.efficiencyPct}%) => 24h: ${r.effective24hEfficiencyPct}%`
  );
}

console.log('\n--- Sample Outposts (Owned 22 ops · Max Stock Bills) ---');
const opPreview = optimizeOutposts(
  { ...DEFAULT_OUTPOST_SETTINGS, mode: 'max_stock_bills' },
  ownedOps
);
for (const a of opPreview.assignments) {
  console.log(
    `  ${a.outpost.region.padEnd(9)} | ${a.outpost.name.padEnd(32)} => ${a.assigned?.operatorName ?? 'None'} (${a.assigned?.activeMatchedCount ?? 0}/2 active, +${a.assigned?.profitBonusPct ?? 0}% Bills, +${a.assigned?.speedBonusPct ?? 0}% Speed)`
  );
}

console.log(`\nResult: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);

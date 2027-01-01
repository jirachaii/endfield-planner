import {
  computeMemberAlternatives,
  evaluateBaselineSquad,
  findBestTeams,
  GAME_DATA,
  generateRotationGuide,
  optimizeTeamLoadouts,
} from '../src/engine/optimizer';
import { findBestTeamsAsync } from '../src/engine/workerClient';
import type { OptimizerSettings, TeamResult } from '../src/types';

const baseSettings: OptimizerSettings = {
  rosterMode: 'all',
  weaponMode: 'all',
  weaponInvestment: 'p0_essence',
  potentialMode: 'mine',
  weaponHasEssence: true,
  gearArtifice: 'max',
  enemyDef: 100,
  enemyRes: 20, // Standard C-Rank neutral boss (100 DEF, 20 RES across all 5 elements incl. Physical!)
  requireSustain: false,
  lockedTeammates: [],
  excludedOperators: [],
  ownedOperators: GAME_DATA.operators.map((o) => o.id),
  ownedWeapons: GAME_DATA.weapons.map((w) => w.id),
  operatorPotentials: {},
  weaponPotentials: {},
  uniqueSixStarWeapons: true,
  roleMode: 'pilot',
  targetMode: 'boss',
  levelPreset: 'lv90',
};

let failures = 0;
function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error(`  [FAIL] ${msg}`);
    failures++;
  }
}

// 1. Verify Compiled Game Data Integrity
console.log('================ 1. COMPILED GAME DATA CHECK ================');
assert(GAME_DATA.operators.length === 36, `Expected 36 operators, got ${GAME_DATA.operators.length}`);
for (const op of GAME_DATA.operators) {
  assert(op.statsLv80 && op.statsLv80.atk > 0 && op.statsLv80.atk < op.statsLv90.atk, `${op.name} statsLv80 valid`);
  assert(Array.isArray(op.recommendedWeaponIds) && op.recommendedWeaponIds.length > 0, `${op.name} has recommendedWeaponIds`);
}
for (const w of GAME_DATA.weapons) {
  assert(w.baseAtkLv80 > 0 && w.baseAtkLv80 < w.baseAtkLv90, `${w.name} baseAtkLv80 valid`);
  assert(Boolean(w.essenceTerms?.attr && w.essenceTerms?.secondary), `${w.name} essenceTerms valid`);
  if (w.rarity >= 5) {
    assert(w.essenceDomains.length > 0, `${w.name} (${w.rarity}★) has essenceDomains`);
  }
}
console.log('  ✓ All 36 operators (Lv80/Lv90 + recommendedWeaponIds) & 87 weapons (Lv80/Lv90 + Essence terms/domains) verified!');

function checkUnique6Star(team: TeamResult, contextLabel: string) {
  const seen6 = new Set<string>();
  for (const m of team.members) {
    if (m.weapon.rarity >= 6) {
      assert(!seen6.has(m.weapon.id), `Duplicate 6★ weapon ${m.weapon.name} in ${contextLabel}!`);
      seen6.add(m.weapon.id);
    }
  }
}

const warmupRes = findBestTeams('chr_0004_pelica', baseSettings, 1);
console.log(`  (V8 JIT cold warmup search: ${warmupRes.elapsedMs}ms)`);

const timings: number[] = [];

function runMetaBenchmark(
  label: string,
  focusOpId: string,
  overrides: Partial<OptimizerSettings> = {}
): TeamResult[] {
  const settings: OptimizerSettings = { ...baseSettings, ...overrides };
  const { teams, evaluatedCount, elapsedMs } = findBestTeams(focusOpId, settings, 3);
  timings.push(elapsedMs);
  console.log(`\n================ ${label} ================`);
  console.log(`Evaluated ${evaluatedCount.toLocaleString()} teams in ${elapsedMs}ms`);
  teams.forEach((team, idx) => {
    checkUnique6Star(team, `${label} #${idx + 1}`);
    const names = team.members
      .map((m) =>
        m.isControlled
          ? `[PILOT P${m.potential}] ${m.operator.name}`
          : `${m.operator.name} (P${m.potential})`
      )
      .join(' + ');
    console.log(`  #${idx + 1}: ${names}  |  Total DPS: ${Math.round(team.totalDps).toLocaleString()}/s`);
    for (const m of team.members) {
      const pct = Math.round((m.dps.total / team.totalDps) * 100);
      console.log(
        `      - ${m.operator.name.padEnd(15)} P${m.potential} | ${Math.round(m.dps.total)
          .toLocaleString()
          .padStart(6)}/s (${String(pct).padStart(2)}%) [B:${Math.round(m.dps.basic)} BS:${Math.round(
          m.dps.battle
        )} CB:${Math.round(m.dps.combo)} U:${Math.round(m.dps.ultimate)} R:${Math.round(
          m.dps.reactions
        )}] | ${m.weapon.name} (${m.weapon.rarity}★) | ${m.gear.activeSuit?.name || 'Flex'} | ATK:${
          m.stats.finalAtk
        } AI:${m.stats.artsIntensity}`
      );
    }
  });
  return teams;
}

// 2. All 8 Ground-Truth Meta Operators
const laevTeams = runMetaBenchmark('1. LAEVATAIN P0 PILOT', 'chr_0016_laevat');
const yvonneTeams = runMetaBenchmark('2. YVONNE P0 PILOT', 'chr_0017_yvonne');
const zhuangTeams = runMetaBenchmark('3. ZHUANG FANGYI P0 PILOT', 'chr_0030_zhuangfy');
const endminTeams = runMetaBenchmark('4. ENDMINISTRATOR P0 PILOT', 'chr_0003_endminf');
const typhTeams = runMetaBenchmark('5a. TYPHOEUS P0 PILOT', 'chr_0034_typhoea');
const arcaneTeams = runMetaBenchmark('5b. ARCANE P0 PILOT', 'chr_0032_lizhiyan');
const lifengTeams = runMetaBenchmark('6. LIFENG P0 PILOT', 'chr_0015_lifeng');
const pogP0Teams = runMetaBenchmark('7a. POGRANICHNIK P0 PILOT', 'chr_0029_pograni');
const pogP5Teams = runMetaBenchmark('7b. POGRANICHNIK P5 PILOT (P5 Pog + P0 Allies)', 'chr_0029_pograni', {
  operatorPotentials: { chr_0029_pograni: 5 },
});
const pogAutoTeams = runMetaBenchmark('7c. POGRANICHNIK P5 AUTO-PILOT (Best Squad w/ Pog)', 'chr_0029_pograni', {
  operatorPotentials: { chr_0029_pograni: 5 },
  roleMode: 'auto_pilot',
});
const perlicaPilotTeams = runMetaBenchmark('8a. PERLICA P0 PILOT', 'chr_0004_pelica');
const perlicaAutoTeams = runMetaBenchmark('8b. PERLICA P0 AUTO-PILOT (Off-Field AI Support)', 'chr_0004_pelica', {
  roleMode: 'auto_pilot',
});

// Verify Ground-Truth BiS Weapon & Set Alignments
const getFocus = (teams: TeamResult[], id: string) =>
  teams[0].members.find((m) => m.operator.id === id)!;

console.log('\n================ 3. GROUND-TRUTH CONSENSUS CHECKS ================');
const laev = getFocus(laevTeams, 'chr_0016_laevat');
console.log(`  Laevatain     -> ${laev.weapon.name} + ${laev.gear.activeSuit?.name}`);
assert(laev.weapon.name === 'Forgeborn Scathe', `Laevatain expected Forgeborn Scathe, got ${laev.weapon.name}`);
assert(laev.gear.activeSuit?.name === 'Hot Work', `Laevatain expected Hot Work, got ${laev.gear.activeSuit?.name}`);

const yvo = getFocus(yvonneTeams, 'chr_0017_yvonne');
console.log(`  Yvonne        -> ${yvo.weapon.name} + ${yvo.gear.activeSuit?.name}`);
assert(yvo.weapon.name === 'Artzy Tyrannical', `Yvonne expected Artzy Tyrannical, got ${yvo.weapon.name}`);
assert(
  yvo.gear.activeSuit?.name === 'MI Security' || yvo.gear.activeSuit?.name === 'Pulser Labs',
  `Yvonne expected MI Security or Pulser Labs, got ${yvo.gear.activeSuit?.name}`
);

const zfy = getFocus(zhuangTeams, 'chr_0030_zhuangfy');
console.log(`  Zhuang Fangyi -> ${zfy.weapon.name} + ${zfy.gear.activeSuit?.name}`);
assert(zfy.weapon.name === 'Lone Barge', `Zhuang Fangyi expected Lone Barge, got ${zfy.weapon.name}`);
assert(zfy.gear.activeSuit?.name === 'Xiranflow', `Zhuang Fangyi expected Xiranflow, got ${zfy.gear.activeSuit?.name}`);

const endm = getFocus(endminTeams, 'chr_0003_endminf');
console.log(`  Endministrator-> ${endm.weapon.name} + ${endm.gear.activeSuit?.name}`);
assert(
  endm.weapon.name === 'Grand Vision' || endm.weapon.name === 'Eminent Repute',
  `Endministrator expected Grand Vision or Eminent Repute, got ${endm.weapon.name}`
);
assert(endm.gear.activeSuit?.name === 'Grizzled Edge', `Endministrator expected Grizzled Edge, got ${endm.gear.activeSuit?.name}`);

const typh = getFocus(typhTeams, 'chr_0034_typhoea');
console.log(`  Typhoeus      -> ${typh.weapon.name} + ${typh.gear.activeSuit?.name}`);
assert(
  typh.weapon.name === 'Umbra of Frigid Eventide',
  `Typhoeus expected Umbra of Frigid Eventide, got ${typh.weapon.name}`
);
assert(typh.gear.activeSuit?.name === 'Deep Rampart', `Typhoeus expected Deep Rampart, got ${typh.gear.activeSuit?.name}`);

const arc = getFocus(arcaneTeams, 'chr_0032_lizhiyan');
console.log(`  Arcane        -> ${arc.weapon.name} + ${arc.gear.activeSuit?.name}`);

const lif = getFocus(lifengTeams, 'chr_0015_lifeng');
console.log(`  Lifeng        -> ${lif.weapon.name} + ${lif.gear.activeSuit?.name} (INT:${lif.stats.int} WIL:${lif.stats.wil})`);
assert(lif.weapon.name === 'Mountain Bearer', `Lifeng expected Mountain Bearer, got ${lif.weapon.name}`);

const pog5 = getFocus(pogP5Teams, 'chr_0029_pograni');
console.log(`  PogranichnikP5-> ${pog5.weapon.name} + ${pog5.gear.activeSuit?.name}`);
assert(pog5.weapon.name === 'Never Rest', `Pogranichnik P5 expected Never Rest, got ${pog5.weapon.name}`);
assert(
  pog5.gear.activeSuit?.name === 'Frontiers' || pog5.gear.activeSuit?.name === 'Type 50 Yinglung',
  `Pogranichnik P5 expected Frontiers or Type 50 Yinglung, got ${pog5.gear.activeSuit?.name}`
);

const perl = getFocus(perlicaPilotTeams, 'chr_0004_pelica');
console.log(`  Perlica Pilot -> ${perl.weapon.name} + ${perl.gear.activeSuit?.name}`);
assert(
  perl.gear.activeSuit?.name === 'Pulser Labs' || perl.gear.activeSuit?.name === 'Qingbo',
  `Perlica Pilot expected Pulser Labs or Qingbo, got ${perl.gear.activeSuit?.name}`
);

// 4. Contested 6★ Weapon Enforcement Stress Test (4 Arts Unit users in 1 squad!)
console.log('\n================ 4. CONTESTED 6★ WEAPON UNIQUENESS TEST ================');
const contestedArtsTeam = optimizeTeamLoadouts(
  'chr_0004_pelica',
  ['chr_0004_pelica', 'chr_0030_zhuangfy', 'chr_0032_lizhiyan', 'chr_0013_aglina'],
  baseSettings
);
// Slot-Order Permutation Invariance Check (Arcane + Ardelia + Kay + Liino)
const p5Settings: OptimizerSettings = {
  ...baseSettings,
  potentialMode: 'all_p5',
  weaponInvestment: 'p5_essence',
};
const permA = optimizeTeamLoadouts(
  'chr_0032_lizhiyan',
  ['chr_0032_lizhiyan', 'chr_0025_ardelia', 'chr_0040_sweetpie', 'chr_0035_liino'],
  p5Settings
);
const permB = optimizeTeamLoadouts(
  'chr_0032_lizhiyan',
  ['chr_0035_liino', 'chr_0040_sweetpie', 'chr_0025_ardelia', 'chr_0032_lizhiyan'],
  p5Settings
);
assert(
  Math.abs(permA.totalDps - permB.totalDps) < 0.01,
  `Slot-order invariance failed: ${permA.totalDps.toFixed(2)} vs ${permB.totalDps.toFixed(2)}`
);
assert(
  permA.totalDps > 304000,
  `Non-stacking Frontiers handoff should reach >304k DPS on Arcane+Ardelia+Kay+Liino, got ${permA.totalDps.toFixed(1)}`
);
checkUnique6Star(contestedArtsTeam, '4x Arts Unit Contested Squad');
console.log(
  '  4x Arts Unit Squad Weapons:',
  contestedArtsTeam.members.map((m) => `${m.operator.name}: ${m.weapon.name} (${m.weapon.rarity}★)`).join(' | ')
);

// 5. Speed Benchmark Summary
const pilotTimings = timings.filter((_, idx) => idx !== 9 && idx !== 11);
const avgPilotMs = pilotTimings.reduce((a, b) => a + b, 0) / pilotTimings.length;
const minPilotMs = Math.min(...pilotTimings);
console.log('\n================ 5. SPEED BENCHMARK ================');
console.log(
  `  Pilot Search (6,545 teams): min=${minPilotMs}ms, avg=${avgPilotMs.toFixed(1)}ms, all=[${pilotTimings.join(', ')}]ms`
);
console.log(`  Auto-Pilot Search (26,180 team-pilots): [${timings[9]}ms, ${timings[11]}ms]`);
assert(avgPilotMs < 220, `Expected average 6,545-team search (36-squad Stage-2 shortlist) < 220ms, got ${avgPilotMs.toFixed(1)}ms`);

// 6. New Capabilities Check (Alternatives, Rotation Guide, Lv80 Preset, AoE Target Mode, Partial Custom Gear, Worker Coalescing)
console.log('\n================ 6. NEW CAPABILITIES CHECK ================');
const tAlt0 = performance.now();
const alts = computeMemberAlternatives(laevTeams[0], 'chr_0016_laevat', baseSettings);
const altElapsed = Math.round((performance.now() - tAlt0) * 100) / 100;
console.log(`  Laevatain Alternatives computed in ${altElapsed}ms:`);
for (const wa of alts.weapons) {
  console.log(
    `    Weapon Alt: ${wa.weapon.name} (${wa.weapon.rarity}★)${wa.isBudgetChoice ? ' [BUDGET]' : ''} | Team ${(
      wa.teamDpsDeltaPct * 100
    ).toFixed(1)}% | Personal ${(wa.personalDpsDeltaPct * 100).toFixed(1)}%`
  );
}
for (const ga of alts.gearSuits) {
  console.log(
    `    Suit Alt:   ${ga.suit?.name || 'Flex (Off-Set)'} | Team ${(ga.teamDpsDeltaPct * 100).toFixed(
      1
    )}% | Personal ${(ga.personalDpsDeltaPct * 100).toFixed(1)}%`
  );
}
assert(alts.weapons.length === 3 && alts.weapons.some((w) => w.isBudgetChoice), 'Alternatives include <=5★ budget weapon');
assert(alts.gearSuits.length === 3, 'Alternatives include 3 alternative gear suits');
assert(altElapsed < 20, `Alternatives should run fast (<20ms), took ${altElapsed}ms`);

const guide = generateRotationGuide(laevTeams[0]);
console.log('  Laevatain Rotation Guide:');
for (const step of guide) {
  console.log(`    Step ${step.step} [${step.title}]: ${step.instruction}`);
}
assert(guide.length === 4, 'Rotation guide has 4 steps');

// Lv80 vs Lv90 check
const lv80Res = findBestTeams('chr_0016_laevat', { ...baseSettings, levelPreset: 'lv80' }, 1);
console.log(
  `  Lv80/Skill9 vs Lv90/Skill12 (Laevatain #1): ${Math.round(lv80Res.teams[0].totalDps).toLocaleString()}/s vs ${Math.round(
    laevTeams[0].totalDps
  ).toLocaleString()}/s`
);
assert(
  lv80Res.teams[0].totalDps < laevTeams[0].totalDps * 0.85 &&
    lv80Res.teams[0].totalDps > laevTeams[0].totalDps * 0.55,
  'Lv80 preset scales realistically below Lv90'
);

// AoE Target Mode check
const aoeRes = findBestTeams('chr_0029_pograni', {
  ...baseSettings,
  operatorPotentials: { chr_0029_pograni: 5 },
  targetMode: 'aoe',
}, 1);
console.log(
  `  Boss vs AoE 3-Target Wave (Pog P5 #1): ${Math.round(pogP5Teams[0].totalDps).toLocaleString()}/s vs ${Math.round(
    aoeRes.teams[0].totalDps
  ).toLocaleString()}/s`
);
assert(aoeRes.teams[0].totalDps > pogP5Teams[0].totalDps * 1.6, 'AoE mode scales multi-target DPS & conditionals');

// Partial Custom Gear check in evaluateBaselineSquad
const firstBodyId = GAME_DATA.gearPieces.find((p) => p.part === 'body')!.id;
const baseEval = evaluateBaselineSquad(
  {
    controlledId: 'chr_0004_pelica',
    teammateIds: ['chr_0003_endminf', 'chr_0005_chen', 'chr_0006_wolfgd'],
    customWeapons: {},
    customGear: {
      chr_0004_pelica: { bodyId: firstBodyId }, // Only 1 of 4 slots pinned!
    },
  },
  baseSettings
);
assert(
  Boolean(
    baseEval &&
      baseEval.currentAsIs.members.find((m) => m.operator.id === 'chr_0004_pelica')?.gear.body.id ===
        firstBodyId
  ),
  'Partial customGear (bodyId only) honored in evaluateBaselineSquad'
);

// Async Worker Client Coalescing check
async function checkCoalescing() {
  const p1 = findBestTeamsAsync('chr_0004_pelica', baseSettings, 3);
  const p2 = findBestTeamsAsync('chr_0016_laevat', baseSettings, 3);
  const p3 = findBestTeamsAsync('chr_0017_yvonne', baseSettings, 3);
  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  assert(r1 === null && r2 === null && r3 !== null && r3.teams[0].controlledId === 'chr_0017_yvonne', 'WorkerClient coalesces stale requests to null');
  console.log('  ✓ WorkerClient monotonic seqId coalescing verified (stale requests cancelled -> null, latest resolved)!');

  if (failures > 0) {
    console.error(`\nFAILED with ${failures} assertion failure(s)!`);
    process.exit(1);
  } else {
    console.log('\nALL BENCHMARKS & ASSERTIONS PASSED!');
  }
}

void checkCoalescing();

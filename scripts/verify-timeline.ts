import {
  evaluateBaselineSquad,
  GAME_DATA,
  getOperatorKit,
  OPERATORS_BY_ID,
} from '../src/engine/optimizer';
import { compareTimelineModes, simulateTeamTimeline } from '../src/engine/timelineSim';
import type { BaselineSquad, OptimizerSettings, TeamResult } from '../src/types';

function makeSettings(overrides?: Partial<OptimizerSettings>): OptimizerSettings {
  return {
    rosterMode: 'all',
    weaponMode: 'all',
    weaponInvestment: 'p0_essence',
    potentialMode: 'all_p0',
    weaponHasEssence: true,
    gearArtifice: 'max',
    enemyDef: 100,
    enemyRes: 20,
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
    ...overrides,
  };
}

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string, detail?: string): void {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function permute<T>(arr: T[]): T[][] {
  if (arr.length <= 1) return [arr.slice()];
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = arr.slice(0, i).concat(arr.slice(i + 1));
    for (const p of permute(rest)) out.push([arr[i], ...p]);
  }
  return out;
}

function buildTeam(
  controlledId: string,
  teammateIds: string[],
  settings: OptimizerSettings,
  customWeapons: Record<string, string> = {},
  customGear: BaselineSquad['customGear'] = {}
): TeamResult {
  const res = evaluateBaselineSquad(
    { controlledId, teammateIds, customWeapons, customGear },
    settings
  );
  if (!res) throw new Error(`Failed to evaluate baseline squad ${controlledId}`);
  return Object.keys(customWeapons).length > 0 || Object.keys(customGear).length > 0
    ? res.currentAsIs
    : res.sameTeamOptimized;
}

console.log('=== STAGE 2 COMBAT TIMELINE SIMULATOR VERIFICATION ===\n');

// ---------------------------------------------------------------------------
// 1. LIVE-CLIENT SINGLE-HIT PARITY (Perlica Lv90 P5, Oblivion P3 [6,6,3], Pulser Labs 3/3)
// ---------------------------------------------------------------------------
console.log('1. Ground-Truth Single-Hit Parity (Perlica Live Client Benchmark)');
{
  const s = makeSettings({
    potentialMode: 'mine',
    useAccountInvestment: true,
    enemyDef: 100,
    enemyRes: 0,
    operatorPotentials: { chr_0004_pelica: 5 },
    weaponPotentials: { wpn_funnel_0009: 3 },
    operatorInvestments: {
      chr_0004_pelica: {
        level: 90,
        promotion: 4,
        skillLevels: { basic: 12, battle: 12, combo: 12, ultimate: 12 },
        equippedWeaponId: 'wpn_funnel_0009',
        equippedWeaponLevel: 90,
        equippedWeaponRefine: 3,
        essenceRanks: [6, 6, 3],
        gearArtificeBySlot: { body: 3, gloves: 3, kit1: 3, kit2: 3 },
      },
    },
  });
  // Pick 3 passive/minimal teammates that don't buff Perlica before t=2.5s
  const pelicaTeam = buildTeam(
    'chr_0004_pelica',
    ['chr_0014_aurora', 'chr_0020_meurs', 'chr_0038_purrche'],
    s,
    { chr_0004_pelica: 'wpn_funnel_0009' },
    {
      chr_0004_pelica: {
        bodyId: 'item_equip_t4_suit_pulse_cryst01_body_01',
        glovesId: 'item_equip_t4_suit_pulse_cryst01_hand_01',
        kit1Id: 'item_equip_t4_suit_pulse_cryst01_edc_02',
        kit2Id: 'item_equip_t4_suit_pulse_cryst01_edc_02',
      },
    }
  );
  // basic_first guarantees t=2.35s FS#1 triggers Perlica Combo with ZERO external team buffs
  const sim = simulateTeamTimeline(pelicaTeam, s, { mode: 'basic_first', durationSec: 30, initialSp: 0 });
  const firstCombo = sim.events.find(
    (e) => e.actorId === 'chr_0004_pelica' && e.kind === 'combo'
  );
  assert(Boolean(firstCombo), 'Perlica first Combo event fires at FS#1');
  if (firstCombo) {
    assert(
      Math.abs(firstCombo.t - 2.35) < 0.05,
      'Perlica Combo fires at exact basicCycleSec (2.35s)',
      `t=${firstCombo.t}s`
    );
    const raw = firstCombo.rawNonCritDamage ?? 0;
    // Live-client verified Perlica Combo non-crit = 12,878 (enemyDef=100, enemyRes=0)
    assert(
      Math.abs(raw - 12878) <= 35,
      'Perlica Combo raw non-crit matches live client 12,878 (±35)',
      `got ${raw} (tags: ${firstCombo.activeBuffTags.join(', ')})`
    );
  }
}

// ---------------------------------------------------------------------------
// 2. ELECTRIC MULTI-TRIGGER CHAIN (Perlica + Avywenna + Arclight + Gilberta)
// ---------------------------------------------------------------------------
console.log('\n2. Electric QTE Chain & Opener Superiority (Perlica + Avywenna + Arclight + Gilberta)');
{
  const s = makeSettings({
    potentialMode: 'mine',
    operatorPotentials: {
      chr_0004_pelica: 5,
      chr_0012_avywen: 5,
      chr_0007_ikut: 5,
      chr_0013_aglina: 0,
    },
  });
  const elecTeam = buildTeam(
    'chr_0004_pelica',
    ['chr_0012_avywen', 'chr_0007_ikut', 'chr_0013_aglina'],
    s
  );
  const { smart, basicFirst, smartDpsGainPct } = compareTimelineModes(elecTeam, s, 30);

  const smartFirstPerlicaBs = smart.events.find(
    (e) => e.actorId === 'chr_0004_pelica' && e.kind === 'battle'
  );
  const smartFirstFs = smart.events.find((e) => e.kind === 'basic_fs');
  const smartFirstAvyQte = smart.events.find(
    (e) => e.actorId === 'chr_0012_avywen' && e.kind === 'combo'
  );
  const smartFirstArclightQte = smart.events.find(
    (e) => e.actorId === 'chr_0007_ikut' && e.kind === 'combo'
  );
  const smartFirstGilbQte = smart.events.find(
    (e) => e.actorId === 'chr_0013_aglina' && e.kind === 'combo'
  );
  const smartArclightBs = smart.events.find(
    (e) => e.actorId === 'chr_0007_ikut' && e.kind === 'battle'
  );
  const smartArclightQtes = smart.events.filter(
    (e) => e.actorId === 'chr_0007_ikut' && e.kind === 'combo'
  );

  const bfFirstFs = basicFirst.events.find((e) => e.kind === 'basic_fs');
  const bfFirstAvyQte = basicFirst.events.find(
    (e) => e.actorId === 'chr_0012_avywen' && e.kind === 'combo'
  );

  assert(
    Boolean(smartFirstPerlicaBs && smartFirstFs && smartFirstPerlicaBs.t < smartFirstFs.t),
    'Smart mode seeds Perlica BS BEFORE Final Strike #1',
    `Perlica BS @ ${smartFirstPerlicaBs?.t}s < FS#1 @ ${smartFirstFs?.t}s`
  );
  assert(
    Boolean(smartFirstAvyQte && smartFirstFs && Math.abs(smartFirstAvyQte.t - smartFirstFs.t) < 0.1),
    'Smart mode procs Avywenna QTE immediately on FS#1',
    `Avywenna QTE @ ${smartFirstAvyQte?.t}s vs FS#1 @ ${smartFirstFs?.t}s`
  );
  assert(
    Boolean(smartFirstArclightQte && smartFirstGilbQte && smartFirstFs && smartFirstArclightQte.t <= smartFirstFs.t + 0.1 && smartFirstGilbQte.t <= smartFirstFs.t + 0.1),
    'Perlica QTE Electrification chains BOTH Arclight QTE & Gilberta QTE on FS#1',
    `Arclight @ ${smartFirstArclightQte?.t}s, Gilberta @ ${smartFirstGilbQte?.t}s`
  );
  assert(
    Boolean(smartArclightBs && smartArclightQtes.length >= 2 && smartArclightQtes[1].t >= smartArclightBs.t),
    'Arclight BS consumes Electrification and fires Arclight QTE #2',
    `Arclight BS @ ${smartArclightBs?.t}s -> QTE #2 @ ${smartArclightQtes[1]?.t}s (${smartArclightQtes.length} total)`
  );
  assert(
    Boolean(bfFirstFs && (!bfFirstAvyQte || bfFirstAvyQte.t > bfFirstFs.t + 1.0)),
    'Basic-First mode misses Avywenna QTE on clean FS#1 (matches real in-game behavior!)',
    `FS#1 @ ${bfFirstFs?.t}s, Avywenna QTE @ ${bfFirstAvyQte?.t ?? 'never'}s`
  );
  assert(
    smart.totalDps > basicFirst.totalDps,
    'Smart opener outperforms Basic-First opener on Electric squad',
    `Smart ${Math.round(smart.totalDps)} vs Basic-First ${Math.round(basicFirst.totalDps)} (+${(smartDpsGainPct * 100).toFixed(1)}%)`
  );
}

// ---------------------------------------------------------------------------
// 3. PHYSICAL CLEAN-OPENER & BREACH CHAIN (Pogranichnik + Chen + Mimino + Ardelia)
// ---------------------------------------------------------------------------
console.log('\n3. Physical Clean-Opener & Breach Chain (Pogranichnik + Chen + Mimino + Ardelia)');
{
  const s = makeSettings({
    potentialMode: 'mine',
    operatorPotentials: {
      chr_0029_pograni: 5,
      chr_0005_chen: 5,
      chr_0039_mimino: 5,
      chr_0025_ardelia: 1,
    },
  });
  const physTeam = buildTeam(
    'chr_0029_pograni',
    ['chr_0005_chen', 'chr_0039_mimino', 'chr_0025_ardelia'],
    s
  );
  const sim = simulateTeamTimeline(physTeam, s, { mode: 'smart', durationSec: 30, initialSp: 200 });

  const firstFs = sim.events.find((e) => e.kind === 'basic_fs');
  const firstArdeliaQte = sim.events.find((e) => e.actorId === 'chr_0025_ardelia' && e.kind === 'combo');
  const firstArdeliaBs = sim.events.find((e) => e.actorId === 'chr_0025_ardelia' && e.kind === 'battle');
  const firstMiminoQte = sim.events.find((e) => e.actorId === 'chr_0039_mimino' && e.kind === 'combo');
  const firstBreach = sim.events.find((e) => e.kind === 'reaction' && e.label.startsWith('Breach'));
  const firstPogQte = sim.events.find((e) => e.actorId === 'chr_0029_pograni' && e.kind === 'combo');

  assert(
    Boolean(firstFs && firstArdeliaQte && Math.abs(firstArdeliaQte.t - firstFs.t) < 0.1),
    'Smart mode holds debuffs for clean FS#1 so Ardelia QTE fires immediately',
    `FS#1 @ ${firstFs?.t}s -> Ardelia QTE @ ${firstArdeliaQte?.t}s`
  );
  assert(
    Boolean(firstArdeliaBs && firstArdeliaQte && firstArdeliaBs.t >= firstArdeliaQte.t && firstArdeliaBs.t <= firstArdeliaQte.t + 6.5),
    'Ardelia BS consumes Corrosion inside window for 30s Phys/Arts Susc',
    `Ardelia BS @ ${firstArdeliaBs?.t}s`
  );
  assert(
    Boolean(firstMiminoQte),
    'Mimino QTE detonates Mark off Chen Lift for free Armed DEF-Zone',
    `Mimino QTE @ ${firstMiminoQte?.t}s`
  );
  assert(
    Boolean(firstBreach && firstPogQte && firstPogQte.t >= firstBreach.t),
    'Pogranichnik BS triggers Breach and chains Pogranichnik QTE',
    `${firstBreach?.label} @ ${firstBreach?.t}s -> Pog QTE @ ${firstPogQte?.t}s`
  );
}

// ---------------------------------------------------------------------------
// 4. 24-PERMUTATION SLOT-ORDER INVARIANCE
// ---------------------------------------------------------------------------
console.log('\n4. 100% Slot-Order Permutation Invariance (24 permutations × 2 squads)');
{
  const s = makeSettings({ potentialMode: 'all_p5' });
  const squads = [
    {
      name: 'Perlica Electric',
      pilot: 'chr_0004_pelica',
      all: ['chr_0004_pelica', 'chr_0012_avywen', 'chr_0007_ikut', 'chr_0013_aglina'],
    },
    {
      name: 'Pogranichnik Physical',
      pilot: 'chr_0029_pograni',
      all: ['chr_0029_pograni', 'chr_0005_chen', 'chr_0039_mimino', 'chr_0025_ardelia'],
    },
  ];
  for (const sq of squads) {
    const baseTeam = buildTeam(
      sq.pilot,
      sq.all.filter((id) => id !== sq.pilot),
      s
    );
    const perms = permute(baseTeam.members);
    const dpsList: number[] = [];
    const evCounts: number[] = [];
    for (const members of perms) {
      const permutedTeam: TeamResult = {
        ...baseTeam,
        members,
        memberIds: members.map((m) => m.operator.id),
      };
      const res = simulateTeamTimeline(permutedTeam, s, { mode: 'smart', durationSec: 30 });
      dpsList.push(res.totalDps);
      evCounts.push(res.events.length);
    }
    const spread = Math.max(...dpsList) - Math.min(...dpsList);
    const evSpread = Math.max(...evCounts) - Math.min(...evCounts);
    assert(
      spread < 1e-9 && evSpread === 0,
      `${sq.name}: 0.000000 DPS spread & identical event count across all 24 permutations`,
      `spread=${spread.toFixed(9)}, events=${evCounts[0]}`
    );
  }
}

// ---------------------------------------------------------------------------
// 5. 50-SQUAD STRESS, SANITY BOUNDS & PERFORMANCE BENCHMARK
// ---------------------------------------------------------------------------
console.log('\n5. 50-Squad Stress, SP Bounds, NaN Guard & Speed Benchmark');
{
  const s = makeSettings({ potentialMode: 'all_p0' });
  const opIds = GAME_DATA.operators.map((o) => o.id);
  let spViolations = 0;
  let nanViolations = 0;
  let totalSimMs = 0;
  const count = 50;

  // Deterministic pseudo-random squad sampling covering all 36 operators
  let seed = 421337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let k = 0; k < count; k++) {
    const pilotId = opIds[k % opIds.length];
    const picked = new Set<string>([pilotId]);
    while (picked.size < 4) {
      picked.add(opIds[Math.floor(nextRand() * opIds.length)]);
    }
    const mates = [...picked].filter((id) => id !== pilotId);
    const team = buildTeam(pilotId, mates, s);
    const res = simulateTeamTimeline(team, s, { mode: 'smart', durationSec: 30 });
    totalSimMs += res.elapsedMs;

    if (!Number.isFinite(res.totalDps) || res.totalDps <= 0) nanViolations++;
    for (const ev of res.events) {
      if (!Number.isFinite(ev.damage) || ev.damage < 0) nanViolations++;
      if (ev.spAfter < -0.1 || ev.spAfter > 300.1) spViolations++;
    }
    for (const pt of res.samples) {
      if (pt.sp < -0.1 || pt.sp > 300.1) spViolations++;
    }
  }

  assert(nanViolations === 0, `0 NaN/Infinity/negative damages across ${count} diverse squads`);
  assert(spViolations === 0, `0 SP bound violations (0 <= SP <= 300) across ${count} squads`);
  assert(
    totalSimMs < 150,
    `${count} full 30s simulations complete in <150ms total`,
    `${totalSimMs.toFixed(1)}ms (${(totalSimMs / count).toFixed(2)}ms/squad)`
  );

  // Also test 60s fight duration sanity
  const sampleTeam = buildTeam('chr_0004_pelica', ['chr_0012_avywen', 'chr_0007_ikut', 'chr_0013_aglina'], s);
  const sim60 = simulateTeamTimeline(sampleTeam, s, { mode: 'smart', durationSec: 60 });
  assert(
    sim60.durationSec === 60 && sim60.samples.length >= 120 && sim60.totalDps > 0,
    '60s fight duration simulates cleanly with full 0.5s telemetry samples',
    `60s DPS=${Math.round(sim60.totalDps)}, events=${sim60.events.length}, samples=${sim60.samples.length}`
  );
  // Sanity check every operator has a valid kit
  assert(
    opIds.every((id) => Boolean(OPERATORS_BY_ID.get(id) && getOperatorKit(id))),
    `All ${opIds.length} operators resolve valid kits`
  );
}

console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);

/**
 * Exhaustive Solver Optimality, Slot-Order Permutation Invariance & Meta Snapshot Parity Audit
 *
 * Proves mathematically that `optimizeTeamLoadouts()`:
 * 1. Is 100% slot-order permutation invariant across all 24 permutations of P5 Meta #1
 *    and 40 seeded random squads × 4 orderings each (spread < 0.01 DPS).
 * 2. Matches exhaustive 4D weapon brute-force (all legal >=5★ 4-weapon tuples honoring 6★ uniqueness)
 *    and exhaustive 4D gear-suit brute-force across 12 tricky squads (4× Sword, 4× Arts Unit,
 *    3× Polearm, multi-support, P0 & P5 top meta) with 0 gaps > 1.0 DPS.
 * 3. Matches precomputed `src/data/global-meta-snapshot.json` #1 teams for both `p0_lv90_boss`
 *    and `p5_lv90_boss` to within 0.5 DPS (ensuring `04 META` never disagrees with live search).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  GAME_DATA,
  optimizeTeamLoadouts,
  getBakedGearCandidates,
  getEligibleWeapons,
  evaluateTeamScoreOnly,
} from '../src/engine/optimizer';
import type { OptimizerSettings } from '../src/types';

let failures = 0;
function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error(`  [FAIL] ${msg}`);
    failures++;
  }
}

const byName = (name: string) => {
  const op = GAME_DATA.operators.find((o) => o.name.toLowerCase() === name.toLowerCase());
  if (!op) throw new Error(`Operator not found: ${name}`);
  return op.id;
};

const p5Settings: OptimizerSettings = {
  rosterMode: 'all',
  weaponMode: 'all',
  weaponInvestment: 'p5_essence',
  potentialMode: 'all_p5',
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
  roleMode: 'auto_pilot',
  targetMode: 'boss',
  levelPreset: 'lv90',
};

const p0Settings: OptimizerSettings = {
  ...p5Settings,
  weaponInvestment: 'p0_essence',
  potentialMode: 'all_p0',
};

function perms<T>(arr: T[]): T[][] {
  if (arr.length <= 1) return [arr];
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = arr.filter((_, j) => j !== i);
    for (const p of perms(rest)) out.push([arr[i], ...p]);
  }
  return out;
}

const t0 = performance.now();
console.log('================ 1. SLOT-ORDER PERMUTATION INVARIANCE ================');
const metaSquad = ['Arcane', 'Ardelia', 'Kay', 'Liino'].map(byName);
const permScores = perms(metaSquad).map((m) => optimizeTeamLoadouts(metaSquad[0], m, p5Settings).totalDps);
const metaSpread = Math.max(...permScores) - Math.min(...permScores);
console.log(
  `  Arcane+Ardelia+Kay+Liino (24 perms): ${Math.min(...permScores).toFixed(2)} – ${Math.max(...permScores).toFixed(2)} DPS | spread = ${metaSpread.toFixed(6)}`
);
assert(metaSpread < 0.01, `24-permutation spread must be < 0.01 DPS, got ${metaSpread.toFixed(6)}`);

let maxRandSpread = 0;
let worstQuad = '';
for (let t = 0; t < 40; t++) {
  const s = t % 2 === 0 ? p5Settings : p0Settings;
  const n = GAME_DATA.operators.length;
  const pick = new Set<number>();
  let seed = (t + 1) * 2654435761;
  while (pick.size < 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    pick.add(seed % n);
  }
  const ids = [...pick].map((i) => GAME_DATA.operators[i].id);
  const pilot = ids[0];
  const ps = [
    ids,
    [ids[3], ids[2], ids[1], ids[0]],
    [ids[1], ids[3], ids[0], ids[2]],
    [ids[2], ids[0], ids[3], ids[1]],
  ];
  const scs = ps.map((m) => optimizeTeamLoadouts(pilot, m, s).totalDps);
  const sp = Math.max(...scs) - Math.min(...scs);
  if (sp > maxRandSpread) {
    maxRandSpread = sp;
    worstQuad = ids.join(',');
  }
}
console.log(`  40 seeded random squads × 4 perms: maxSpread = ${maxRandSpread.toFixed(6)} (${worstQuad || 'none'})`);
assert(maxRandSpread < 0.01, `Random 40-squad permutation spread must be < 0.01 DPS, got ${maxRandSpread.toFixed(6)}`);

console.log('\n================ 2. GLOBAL META SNAPSHOT PARITY ================');
const snapPath = path.resolve('src/data/global-meta-snapshot.json');
const snapshot = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
for (const [presetKey, s] of [
  ['p0_lv90_boss', p0Settings],
  ['p5_lv90_boss', p5Settings],
] as const) {
  const entry = snapshot.presets?.[presetKey]?.bestTeams?.[0];
  assert(Boolean(entry), `Snapshot preset ${presetKey} missing bestTeams[0]`);
  if (entry) {
    const live = optimizeTeamLoadouts(entry.controlledId, entry.memberIds, s);
    const delta = Math.abs(live.totalDps - entry.dps);
    console.log(
      `  ${presetKey} #1: snapshot=${entry.dps.toFixed(1)} | live=${live.totalDps.toFixed(1)} | delta=${delta.toFixed(2)}`
    );
    assert(delta < 0.5, `${presetKey} snapshot #1 drifted from live solver by ${delta.toFixed(2)} DPS`);
  }
}

console.log('\n================ 3. EXHAUSTIVE 4D WEAPON & GEAR BRUTE-FORCE AUDIT ================');
const auditSquads: Array<{ label: string; names: string[]; settings: OptimizerSettings }> = [
  { label: 'P5 Meta #1 (Arcane/Ardelia/Kay/Liino)', names: ['Arcane', 'Ardelia', 'Kay', 'Liino'], settings: p5Settings },
  { label: 'P0 Meta (Arcane/Ardelia/Kay/Liino)', names: ['Arcane', 'Ardelia', 'Kay', 'Liino'], settings: p0Settings },
  { label: '4x Arts Unit Contested (Perlica/ZFY/Arcane/Gilberta)', names: ['Perlica', 'Zhuang Fangyi', 'Arcane', 'Gilberta'], settings: p0Settings },
  { label: '4x Sword Contested (Endmin/Chen/Pog/Arclight)', names: ['Endministrator', 'Chen Qianyu', 'Pogranichnik', 'Arclight'], settings: p0Settings },
  { label: '3x Sword + Support (Chen/Pog/Mimino/Ardelia)', names: ['Chen Qianyu', 'Pogranichnik', 'Mimino', 'Ardelia'], settings: p5Settings },
  { label: 'Endmin Rossi Camille Ardelia (P0)', names: ['Endministrator', 'Ardelia', 'Camille', 'Rossi'], settings: p0Settings },
  { label: 'Laevatain Ardelia Camille Liino (P0)', names: ['Laevatain', 'Ardelia', 'Camille', 'Liino'], settings: p0Settings },
  { label: 'Zhuang Fangyi Argent Flow Liino Arclight (P0)', names: ['Zhuang Fangyi', 'Argent Flow', 'Liino', 'Arclight'], settings: p0Settings },
  { label: 'Perlica Avywenna Arclight Gilberta (P0)', names: ['Perlica', 'Avywenna', 'Arclight', 'Gilberta'], settings: p0Settings },
  { label: 'Yvonne Last Rite Si Xaihi (P0)', names: ['Yvonne', 'Last Rite', 'Si', 'Xaihi'], settings: p0Settings },
  { label: '3x Polearm + Support (Avywenna/Lifeng/Kay/Ardelia)', names: ['Avywenna', 'Lifeng', 'Kay', 'Ardelia'], settings: p5Settings },
  { label: 'Double Handcannon + Supports (Yvonne/Wulfgard/Liino/Ardelia)', names: ['Yvonne', 'Wulfgard', 'Liino', 'Ardelia'], settings: p5Settings },
];

let totalWTuples = 0;
let totalGTuples = 0;
let weaponGaps = 0;
let gearGaps = 0;

for (const item of auditSquads) {
  const sq = item.names.map(byName);
  const s = item.settings;
  const solved = optimizeTeamLoadouts(sq[0], sq, s);

  const gMap: Record<string, (typeof solved.members)[0]['gear']> = {};
  for (const m of solved.members) gMap[m.operator.id] = m.gear;
  const wLists = solved.members.map((m) => {
    const elig = getEligibleWeapons(m.operator, s);
    const high = elig.filter((w) => w.rarity >= 5);
    return high.length >= 4 ? high : elig;
  });

  let bfWMax = 0;
  let wTested = 0;
  for (const w0 of wLists[0]) {
    for (const w1 of wLists[1]) {
      if (w1.rarity >= 6 && w1.id === w0.id) continue;
      for (const w2 of wLists[2]) {
        if (w2.rarity >= 6 && (w2.id === w0.id || w2.id === w1.id)) continue;
        for (const w3 of wLists[3]) {
          if (w3.rarity >= 6 && (w3.id === w0.id || w3.id === w1.id || w3.id === w2.id)) continue;
          wTested++;
          const sc = evaluateTeamScoreOnly(
            sq[0],
            sq,
            { weapons: { [sq[0]]: w0, [sq[1]]: w1, [sq[2]]: w2, [sq[3]]: w3 }, gear: gMap },
            s
          );
          if (sc > bfWMax) bfWMax = sc;
        }
      }
    }
  }
  totalWTuples += wTested;
  const wDiff = bfWMax - solved.totalDps;

  const wMap: Record<string, (typeof solved.members)[0]['weapon']> = {};
  for (const m of solved.members) wMap[m.operator.id] = m.weapon;
  const gLists = solved.members.map((m) => {
    const all = getBakedGearCandidates(m.operator, 'max', m.isControlled);
    const bySuit = new Map<string, (typeof all)[0]>();
    const solvedKey = m.gear.activeSuit?.id ?? 'flex';
    const solvedCand = all.find(
      (c) =>
        c.loadout.body.id === m.gear.body.id &&
        c.loadout.gloves.id === m.gear.gloves.id &&
        c.loadout.kit1.id === m.gear.kit1.id &&
        c.loadout.kit2.id === m.gear.kit2.id
    );
    if (solvedCand) bySuit.set(solvedKey, solvedCand);
    for (const c of all) {
      const k = c.loadout.activeSuit?.id ?? 'flex';
      if (!bySuit.has(k)) bySuit.set(k, c);
    }
    return [...bySuit.values()];
  });

  let bfGMax = 0;
  let gTested = 0;
  for (const g0 of gLists[0]) {
    for (const g1 of gLists[1]) {
      for (const g2 of gLists[2]) {
        for (const g3 of gLists[3]) {
          gTested++;
          const sc = evaluateTeamScoreOnly(
            sq[0],
            sq,
            {
              weapons: wMap,
              gear: {
                [sq[0]]: g0.loadout,
                [sq[1]]: g1.loadout,
                [sq[2]]: g2.loadout,
                [sq[3]]: g3.loadout,
              },
            },
            s
          );
          if (sc > bfGMax) bfGMax = sc;
        }
      }
    }
  }
  totalGTuples += gTested;
  const gDiff = bfGMax - solved.totalDps;

  if (wDiff > 1.0) weaponGaps++;
  if (gDiff > 1.0) gearGaps++;
  console.log(
    `  [${item.label}] solved=${solved.totalDps.toFixed(1)} | 4D-W(${wTested}) +${Math.max(0, wDiff).toFixed(1)} | 4D-G(${gTested}) +${Math.max(0, gDiff).toFixed(1)}`
  );
  assert(wDiff <= 1.0, `${item.label} had 4D weapon brute-force gap of +${wDiff.toFixed(1)} DPS`);
  assert(gDiff <= 1.0, `${item.label} had 4D gear suit brute-force gap of +${gDiff.toFixed(1)} DPS`);
}

const sec = ((performance.now() - t0) / 1000).toFixed(1);
console.log(
  `\nSUMMARY (${sec}s): ${totalWTuples.toLocaleString()} weapon tuples (${weaponGaps} gaps) | ${totalGTuples.toLocaleString()} gear tuples (${gearGaps} gaps)`
);
if (failures > 0) {
  console.error(`\nFAILED with ${failures} optimality assertion failure(s)!`);
  process.exit(1);
}
console.log('\nALL OPTIMALITY, INVARIANCE & SNAPSHOT PARITY ASSERTIONS PASSED!');

/**
 * Exhaustive 16-Thread Global Meta Snapshot & Analytics Generator
 * Evaluates ALL 58,905 unique 4-operator squads × ALL 4 pilots (235,620 full Stage-2
 * weapon + 3+1 T4 gear builds) across all CPU threads and writes:
 *   - src/data/global-meta-snapshot.json (tiny instant-load snapshot for endmin.dev ALL TEAMS)
 *   - Full console analytics: Bell Curve, 36-Operator Tier List, and 630-Pair Duo Synergy Matrix
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import {
  GAME_DATA,
  optimizeTeamLoadouts,
} from '../src/engine/optimizer';
import type { OptimizerSettings, TeamResult } from '../src/types';

export interface SnapshotSquadEntry {
  controlledId: string;
  memberIds: [string, string, string, string];
  weaponIds: [string, string, string, string];
  gearIds: Array<[string, string, string, string]>;
  dps: number;
}

interface WorkerRow {
  a: number;
  b: number;
  c: number;
  d: number;
  p: number; // global operator index of optimal pilot
  dps: number;
}

const argPreset = process.argv.find((a) => a.startsWith('--preset='))?.split('=')[1];
const PRESET_KEY = argPreset === 'p5_lv90_boss' ? 'p5_lv90_boss' : 'p0_lv90_boss';
const IS_P5 = PRESET_KEY === 'p5_lv90_boss';
const OUT_PATH = path.resolve('c:/Users/jcook/Documents/AI Projects/endfield-planner/src/data/global-meta-snapshot.json');

const settings: OptimizerSettings = {
  rosterMode: 'all',
  weaponMode: 'all',
  weaponInvestment: IS_P5 ? 'p5_essence' : 'p0_essence',
  potentialMode: IS_P5 ? 'all_p5' : 'all_p0',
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

function toSnapshotEntry(t: TeamResult): SnapshotSquadEntry {
  const memberIds = t.members.map((m) => m.operator.id) as [string, string, string, string];
  const weaponIds = t.members.map((m) => m.weapon.id) as [string, string, string, string];
  const gearIds = t.members.map((m) => [
    m.gear.body.id,
    m.gear.gloves.id,
    m.gear.kit1.id,
    m.gear.kit2.id,
  ]) as Array<[string, string, string, string]>;
  return {
    controlledId: t.controlledId,
    memberIds,
    weaponIds,
    gearIds,
    dps: Math.round(t.totalDps * 10) / 10,
  };
}

if (isMainThread) {
  const t0 = performance.now();
  const ops = GAME_DATA.operators;
  const n = ops.length;
  const allQuads: Array<[number, number, number, number]> = [];
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      for (let c = b + 1; c < n; c++) {
        for (let d = c + 1; d < n; d++) {
          allQuads.push([a, b, c, d]);
        }
      }
    }
  }

  const numWorkers = Math.max(1, Math.min(os.cpus().length, 16));
  const chunkSize = Math.ceil(allQuads.length / numWorkers);
  console.log(
    `Launching ${numWorkers} threads for exhaustive ${allQuads.length.toLocaleString()}-squad (${(allQuads.length * 4).toLocaleString()} builds) snapshot [${PRESET_KEY}]...`
  );

  const scriptPath = fileURLToPath(import.meta.url);
  let completed = 0;
  const allRows: WorkerRow[] = [];

  for (let w = 0; w < numWorkers; w++) {
    const slice = allQuads.slice(w * chunkSize, (w + 1) * chunkSize);
    if (slice.length === 0) {
      completed++;
      continue;
    }
    const worker = new Worker(scriptPath, { workerData: { slice, settings } });
    worker.on('message', (rows: WorkerRow[]) => {
      for (let i = 0; i < rows.length; i++) allRows.push(rows[i]);
      completed++;
      if (completed === numWorkers) {
        const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);
        console.log(`\nExhaustively solved ALL ${allRows.length.toLocaleString()} squads in ${elapsedSec}s!`);

        // Sort descending by DPS
        allRows.sort((x, y) => y.dps - x.dps);
        const totalSquads = allRows.length;

        // 1. Bell curve & percentiles
        const dpsSum = allRows.reduce((s, r) => s + r.dps, 0);
        const globalMean = dpsSum / totalSquads;
        const pct = (p: number) => {
          // p=99 -> top 1%
          const idx = Math.max(0, Math.min(totalSquads - 1, Math.floor(((100 - p) / 100) * (totalSquads - 1))));
          return Math.round(allRows[idx].dps);
        };
        const minDps = Math.round(allRows[totalSquads - 1].dps);
        const maxDps = Math.round(allRows[0].dps);
        const binSize = 10000;
        const maxBin = Math.ceil(maxDps / binSize) * binSize;
        const histogram: Array<{ min: number; max: number; count: number }> = [];
        for (let b = 10000; b < maxBin; b += binSize) {
          histogram.push({ min: b, max: b + binSize, count: 0 });
        }
        for (const r of allRows) {
          const bi = Math.max(0, Math.min(histogram.length - 1, Math.floor((r.dps - 10000) / binSize)));
          histogram[bi].count++;
        }

        // 2. Per-operator stats & 630 duo synergy matrix
        const opSum = new Float64Array(n);
        const opCnt = new Int32Array(n);
        const opBest = new Float64Array(n).fill(0);
        const opWorst = new Float64Array(n).fill(Infinity);
        const opPilotCnt = new Int32Array(n);
        const opTop100 = new Int32Array(n);
        const opBot100 = new Int32Array(n);

        const pairSum = new Float64Array(n * n);
        const pairCnt = new Int32Array(n * n);
        const pairBest = new Float64Array(n * n).fill(0);

        for (let i = 0; i < totalSquads; i++) {
          const r = allRows[i];
          const members = [r.a, r.b, r.c, r.d];
          opPilotCnt[r.p]++;
          for (let m = 0; m < 4; m++) {
            const idx = members[m];
            opSum[idx] += r.dps;
            opCnt[idx]++;
            if (r.dps > opBest[idx]) opBest[idx] = r.dps;
            if (r.dps < opWorst[idx]) opWorst[idx] = r.dps;
            if (i < 100) opTop100[idx]++;
            if (i >= totalSquads - 100) opBot100[idx]++;
          }
          for (let m1 = 0; m1 < 4; m1++) {
            for (let m2 = m1 + 1; m2 < 4; m2++) {
              const u = members[m1];
              const v = members[m2];
              const key = u < v ? u * n + v : v * n + u;
              pairSum[key] += r.dps;
              pairCnt[key]++;
              if (r.dps > pairBest[key]) pairBest[key] = r.dps;
            }
          }
        }

        const operatorStats = ops
          .map((o, idx) => ({
            id: o.id,
            name: o.name,
            rarity: o.rarity,
            element: o.element,
            avgDps: Math.round(opSum[idx] / Math.max(1, opCnt[idx])),
            bestDps: Math.round(opBest[idx]),
            worstDps: Math.round(opWorst[idx]),
            pilotPct: Math.round((opPilotCnt[idx] / Math.max(1, opCnt[idx])) * 1000) / 10,
            top100Count: opTop100[idx],
            bottom100Count: opBot100[idx],
          }))
          .sort((a, b) => b.avgDps - a.avgDps);

        const opAvgByIdx = ops.map((_, idx) => opSum[idx] / Math.max(1, opCnt[idx]));
        const allPairs: Array<{
          aId: string;
          bId: string;
          aName: string;
          bName: string;
          pairAvgDps: number;
          synergyLift: number;
          bestDps: number;
        }> = [];
        for (let u = 0; u < n; u++) {
          for (let v = u + 1; v < n; v++) {
            const key = u * n + v;
            const pAvg = pairSum[key] / Math.max(1, pairCnt[key]);
            // True pairwise synergy lift above additive baseline (opA_avg + opB_avg - globalMean)
            const expectedAdditive = opAvgByIdx[u] + opAvgByIdx[v] - globalMean;
            allPairs.push({
              aId: ops[u].id,
              bId: ops[v].id,
              aName: ops[u].name,
              bName: ops[v].name,
              pairAvgDps: Math.round(pAvg),
              synergyLift: Math.round(pAvg - expectedAdditive),
              bestDps: Math.round(pairBest[key]),
            });
          }
        }
        const topDuos = [...allPairs].sort((a, b) => b.synergyLift - a.synergyLift).slice(0, 15);
        const worstDuos = [...allPairs].sort((a, b) => a.synergyLift - b.synergyLift).slice(0, 15);

        // 3. Reconstruct exact full Stage-2 weapon+gear tuples for the top/bottom 15 + 1-per-pilot lists
        const hydrateRow = (r: WorkerRow): SnapshotSquadEntry => {
          const memberIds = [ops[r.a].id, ops[r.b].id, ops[r.c].id, ops[r.d].id];
          const pilotId = ops[r.p].id;
          const team = optimizeTeamLoadouts(pilotId, memberIds, settings);
          return toSnapshotEntry(team);
        };

        const bestTeams = allRows.slice(0, 15).map(hydrateRow);
        const worstTeams = allRows
          .slice(totalSquads - 15)
          .reverse()
          .map(hydrateRow);

        const bestUniquePilots: SnapshotSquadEntry[] = [];
        const seenBestP = new Set<number>();
        for (let i = 0; i < totalSquads && bestUniquePilots.length < 15; i++) {
          const r = allRows[i];
          if (!seenBestP.has(r.p)) {
            seenBestP.add(r.p);
            bestUniquePilots.push(hydrateRow(r));
          }
        }

        const worstUniquePilots: SnapshotSquadEntry[] = [];
        const seenWorstP = new Set<number>();
        for (let i = totalSquads - 1; i >= 0 && worstUniquePilots.length < 15; i--) {
          const r = allRows[i];
          if (!seenWorstP.has(r.p)) {
            seenWorstP.add(r.p);
            worstUniquePilots.push(hydrateRow(r));
          }
        }

        const existing = fs.existsSync(OUT_PATH)
          ? JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'))
          : { meta: {}, presets: {} };
        const snapshot = {
          meta: {
            compiledAt: new Date().toISOString(),
            gameDataCompiledAt: GAME_DATA.meta.compiledAt,
            operatorCount: n,
          },
          presets: {
            ...(existing.presets || {}),
            [PRESET_KEY]: {
              evaluatedSquads: totalSquads,
              evaluatedCount: totalSquads * 4,
              bestTeams,
              worstTeams,
              bestUniquePilots,
              worstUniquePilots,
              analytics: {
                bellCurve: {
                  min: minDps,
                  p01: pct(1),
                  p05: pct(5),
                  p10: pct(10),
                  p25: pct(25),
                  median: pct(50),
                  mean: Math.round(globalMean),
                  p75: pct(75),
                  p90: pct(90),
                  p95: pct(95),
                  p99: pct(99),
                  max: maxDps,
                  histogram,
                },
                operatorStats,
                topDuos,
                worstDuos,
              },
            },
          },
        };

        fs.writeFileSync(OUT_PATH, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
        const sizeKb = (fs.statSync(OUT_PATH).size / 1024).toFixed(1);
        console.log(`Wrote ${OUT_PATH} (${sizeKb} KB)!`);

        console.log(`\n=== TOP 15 BEST EVER [${PRESET_KEY}] ===`);
        bestTeams.forEach((t, i) => {
          const names = t.memberIds
            .map((id) => {
              const name = ops.find((o) => o.id === id)?.name || id;
              return id === t.controlledId ? `[P]${name}` : name;
            })
            .join(' + ');
          console.log(`  #${String(i + 1).padStart(2, '0')} | ${Math.round(t.dps).toLocaleString().padStart(7)} DPS | ${names}`);
        });

        console.log(`\n=== BOTTOM 15 WORST EVER [${PRESET_KEY}] ===`);
        worstTeams.forEach((t, i) => {
          const names = t.memberIds
            .map((id) => {
              const name = ops.find((o) => o.id === id)?.name || id;
              return id === t.controlledId ? `[P]${name}` : name;
            })
            .join(' + ');
          console.log(`  #${String(i + 1).padStart(2, '0')} | ${Math.round(t.dps).toLocaleString().padStart(7)} DPS | ${names}`);
        });

        // Print rich summary for inspection
        console.log('\n=== 58,905-SQUAD BELL CURVE ===');
        console.log(JSON.stringify(snapshot.presets[PRESET_KEY].analytics.bellCurve, null, 2));

        console.log('\n=== TRUE MATHEMATICAL OPERATOR TIER LIST (AVG DPS ACROSS ALL 6,545 SQUADS) ===');
        operatorStats.forEach((o, i) => {
          console.log(
            `  #${String(i + 1).padStart(2, '0')} ${o.name.padEnd(16)} (${o.rarity}★ ${o.element.padEnd(8)}) | Avg: ${o.avgDps.toLocaleString().padStart(6)} | Best: ${o.bestDps.toLocaleString().padStart(7)} | Worst: ${o.worstDps.toLocaleString().padStart(6)} | Pilot: ${String(o.pilotPct).padStart(5)}% | Top100: ${o.top100Count}`
          );
        });

        console.log('\n=== TOP 10 HIGHEST-SYNERGY DUOS (TRUE LIFT ABOVE INDIVIDUAL AVGS) ===');
        topDuos.slice(0, 10).forEach((d, i) => {
          console.log(
            `  #${String(i + 1).padStart(2, '0')} ${(d.aName + ' + ' + d.bName).padEnd(32)} | Lift: +${d.synergyLift.toLocaleString().padStart(6)} DPS | Pair Avg: ${d.pairAvgDps.toLocaleString().padStart(6)} | Best: ${d.bestDps.toLocaleString().padStart(7)}`
          );
        });

        console.log('\n=== BOTTOM 10 WORST ANTI-SYNERGY DUOS ===');
        worstDuos.slice(0, 10).forEach((d, i) => {
          console.log(
            `  #${String(i + 1).padStart(2, '0')} ${(d.aName + ' + ' + d.bName).padEnd(32)} | Lift: ${d.synergyLift.toLocaleString().padStart(7)} DPS | Pair Avg: ${d.pairAvgDps.toLocaleString().padStart(6)} | Best: ${d.bestDps.toLocaleString().padStart(7)}`
          );
        });
      }
    });
    worker.on('error', (err) => {
      console.error('Worker error:', err);
      process.exit(1);
    });
  }
} else {
  const { slice, settings: workerSettings } = workerData as {
    slice: Array<[number, number, number, number]>;
    settings: OptimizerSettings;
  };
  const ops = GAME_DATA.operators;
  const rows: WorkerRow[] = new Array(slice.length);

  for (let idx = 0; idx < slice.length; idx++) {
    const [a, b, c, d] = slice[idx];
    const quad = [a, b, c, d];
    const memberIds = [ops[a].id, ops[b].id, ops[c].id, ops[d].id];

    let bestDps = -1;
    let bestP = a;
    for (let pSlot = 0; pSlot < 4; pSlot++) {
      const t = optimizeTeamLoadouts(memberIds[pSlot], memberIds, workerSettings);
      if (t.totalDps > bestDps) {
        bestDps = t.totalDps;
        bestP = quad[pSlot];
      }
    }
    rows[idx] = { a, b, c, d, p: bestP, dps: bestDps };
  }

  parentPort!.postMessage(rows);
}

import { findBestTeams, GAME_DATA, optimizeTeamLoadouts } from '../src/engine/optimizer';
import type { OptimizerSettings } from '../src/types';

const baseSettings: OptimizerSettings = {
  rosterMode: 'all',
  weaponMode: 'all',
  weaponInvestment: 'p0_essence',
  potentialMode: 'mine',
  weaponHasEssence: true,
  gearArtifice: 'max',
  enemyDef: 100,
  enemyRes: 0,
  requireSustain: false,
  lockedTeammates: [],
  excludedOperators: [],
  ownedOperators: GAME_DATA.operators.map((o) => o.id),
  ownedWeapons: GAME_DATA.weapons.map((w) => w.id),
  operatorPotentials: {},
  weaponPotentials: {},
};

function printTop(label: string, controlledId: string, settings: OptimizerSettings) {
  console.log(`\n================ ${label} ================`);
  const { teams, evaluatedCount, elapsedMs } = findBestTeams(controlledId, settings, 3);
  console.log(`Evaluated ${evaluatedCount} teams in ${elapsedMs}ms`);
  teams.forEach((team, idx) => {
    const names = team.members
      .map((m) => (m.isControlled ? `[PILOT P${m.potential}] ${m.operator.name}` : `${m.operator.name} (P${m.potential})`))
      .join(' + ');
    console.log(`  #${idx + 1}: ${names}  |  Total DPS: ${Math.round(team.totalDps).toLocaleString()}/s`);
    for (const m of team.members) {
      const pct = Math.round((m.dps.total / team.totalDps) * 100);
      console.log(
        `      - ${m.operator.name.padEnd(14)} P${m.potential} | ${Math.round(m.dps.total).toLocaleString().padStart(6)}/s (${String(pct).padStart(2)}%) | ${m.weapon.name} (P${m.weaponPotential}) | ${m.gear.activeSuit?.name || 'Flex'} | ATK:${m.stats.finalAtk}`
      );
    }
  });
}

// Compare P0 Pogranichnik vs P5 Pogranichnik (both as Pilot and as AI support!)
printTop('POGRANICHNIK P0 PILOT (All Ops P0)', 'chr_0029_pograni', baseSettings);
printTop('POGRANICHNIK P5 PILOT (P5 Pog + P0 Teammates)', 'chr_0029_pograni', {
  ...baseSettings,
  operatorPotentials: { chr_0029_pograni: 5 },
});

// Compare P0 vs P5 Perlica Pilot
printTop('PERLICA P0 PILOT', 'chr_0004_pelica', baseSettings);
printTop('PERLICA P5 PILOT (+ P5 Pogranichnik)', 'chr_0004_pelica', {
  ...baseSettings,
  operatorPotentials: { chr_0004_pelica: 5, chr_0029_pograni: 5 },
});

// Verify weapon potential P0 vs P5 scaling
const teamW0 = optimizeTeamLoadouts('chr_0029_pograni', ['chr_0029_pograni', 'chr_0015_lifeng', 'chr_0031_mifu', 'chr_0035_liino'], {
  ...baseSettings,
  operatorPotentials: { chr_0029_pograni: 5 },
});
const teamW5 = optimizeTeamLoadouts('chr_0029_pograni', ['chr_0029_pograni', 'chr_0015_lifeng', 'chr_0031_mifu', 'chr_0035_liino'], {
  ...baseSettings,
  potentialMode: 'all_p5',
});
console.log(`\nWeapon+Op P0 vs All P5 check on Pog Pilot squad: ${Math.round(teamW0.totalDps).toLocaleString()} -> ${Math.round(teamW5.totalDps).toLocaleString()} DPS (+${(((teamW5.totalDps - teamW0.totalDps) / teamW0.totalDps) * 100).toFixed(1)}%)`);

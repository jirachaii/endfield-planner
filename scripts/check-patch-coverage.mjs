import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const gameDataPath = path.join(ROOT, 'src/data/game-data.json');
const enkaMapPath = path.join(ROOT, 'src/data/enka-id-map.json');
const assetManifestPath = path.join(ROOT, 'src/data/asset-manifest.json');
const operatorKitsPath = path.join(ROOT, 'src/engine/operatorKits.ts');
const weaponGearEffectsPath = path.join(ROOT, 'src/engine/weaponGearEffects.ts');

const gameData = JSON.parse(fs.readFileSync(gameDataPath, 'utf8'));
const enkaMap = fs.existsSync(enkaMapPath)
  ? JSON.parse(fs.readFileSync(enkaMapPath, 'utf8'))
  : null;
const assetManifest = fs.existsSync(assetManifestPath)
  ? JSON.parse(fs.readFileSync(assetManifestPath, 'utf8'))
  : null;

const operatorKitsSrc = fs.readFileSync(operatorKitsPath, 'utf8');
const weaponGearEffectsSrc = fs.readFileSync(weaponGearEffectsPath, 'utf8');

// 1. Extract modeled Operator IDs from OPERATOR_KITS
const modeledOperatorIds = new Set(
  [...operatorKitsSrc.matchAll(/^\s*(chr_[a-z0-9_]+)\s*:/gm)].map((m) => m[1])
);

// 2. Extract modeled Weapon Skill 3 IDs / Weapon IDs / Tag IDs from weaponGearEffects.ts
const modeledWeaponTokens = new Set([
  ...[...weaponGearEffectsSrc.matchAll(/case\s+'((?:sk_)?wpn_[a-z0-9_]+)'\s*:/g)].map((m) => m[1]),
  ...[...weaponGearEffectsSrc.matchAll(/['"]((?:sk_)?wpn_[a-z0-9_]+)['"]/g)].map((m) => m[1]),
]);

// 3. Extract modeled 3pc Gear Suit IDs from applySuitBonus in weaponGearEffects.ts
const modeledSuitIds = new Set(
  [...weaponGearEffectsSrc.matchAll(/case\s+'(suit_[a-z0-9_]+)'\s*:/g)].map((m) => m[1])
);

const allOperators = gameData.operators || [];
const unmodeledOperators = allOperators.filter((op) => !modeledOperatorIds.has(op.id));

const sixStarWeapons = (gameData.weapons || []).filter((w) => w.rarity >= 6);
const unmodeledSixStarWeapons = sixStarWeapons.filter((w) => {
  const sk3 = w.skills?.[2];
  const sk3Id = sk3?.id || '';
  const tagId = sk3?.tagId || '';
  return (
    !modeledWeaponTokens.has(w.id) &&
    !(sk3Id && modeledWeaponTokens.has(sk3Id)) &&
    !(tagId && modeledWeaponTokens.has(tagId))
  );
});

const fiveStarWeapons = (gameData.weapons || []).filter((w) => w.rarity === 5);
const unmodeledFiveStarWeapons = fiveStarWeapons.filter((w) => {
  const sk3 = w.skills?.[2];
  const sk3Id = sk3?.id || '';
  return !modeledWeaponTokens.has(w.id) && !(sk3Id && modeledWeaponTokens.has(sk3Id));
});

const allSuits = gameData.gearSuits || [];
const unmodeledSuits = allSuits.filter((s) => !modeledSuitIds.has(s.id));

const lines = [];
lines.push('## Endfield Patch Data & Engine Coverage Report');
lines.push('');
lines.push(
  `Compiled from \`${gameData.meta?.source || 'rmxlinux/EndfieldData'}\` (\`${gameData.meta?.compiledAt || 'unknown'}\`).`
);
lines.push('');
lines.push('| Domain | Modeled | Total | Status | Fallback Behavior |');
lines.push('| --- | ---: | ---: | --- | --- |');
lines.push(
  `| Playable Operators | ${allOperators.length - unmodeledOperators.length} | ${allOperators.length} | ${
    unmodeledOperators.length === 0 ? '100% Bespoke' : `${unmodeledOperators.length} Provisional`
  } | Day-1 Provisional Kit (\`buildProvisionalKit\`) |`
);
lines.push(
  `| 6★ Weapon Skill 3s | ${sixStarWeapons.length - unmodeledSixStarWeapons.length} | ${sixStarWeapons.length} | ${
    unmodeledSixStarWeapons.length === 0 ? '100% Bespoke' : `${unmodeledSixStarWeapons.length} Generic`
  } | Generic Blackboard Parser (\`applyWeaponSkills\`) |`
);
lines.push(
  `| 5★ Weapon Skill 3s | ${fiveStarWeapons.length - unmodeledFiveStarWeapons.length} | ${fiveStarWeapons.length} | ${
    unmodeledFiveStarWeapons.length === 0 ? '100% Bespoke' : `${unmodeledFiveStarWeapons.length} Generic`
  } | Generic Blackboard Parser (\`applyWeaponSkills\`) |`
);
lines.push(
  `| Gold T4 3pc Gear Suits | ${allSuits.length - unmodeledSuits.length} | ${allSuits.length} | ${
    unmodeledSuits.length === 0 ? '100% Bespoke' : `${unmodeledSuits.length} Unmodeled`
  } | Piece Stats Active; 3pc Suit Pending |`
);

if (enkaMap) {
  const enkaOpSet = new Set(Object.values(enkaMap.avatars || {}));
  const enkaWpnSet = new Set(Object.values(enkaMap.weapons || {}));
  const enkaEqSet = new Set(Object.values(enkaMap.equips || {}));
  const mappedOps = allOperators.filter((o) => enkaOpSet.has(o.id)).length;
  const mappedWpns = (gameData.weapons || []).filter((w) => enkaWpnSet.has(w.id)).length;
  const mappedGear = (gameData.gearPieces || []).filter((p) => enkaEqSet.has(p.id)).length;
  lines.push(
    `| Enka ID Map (Ops / Wpns / T4 Gear) | ${mappedOps} / ${mappedWpns} / ${mappedGear} | ${allOperators.length} / ${(gameData.weapons || []).length} / ${(gameData.gearPieces || []).length} | ${
      mappedOps === allOperators.length && mappedWpns === (gameData.weapons || []).length
        ? '100% Synced'
        : 'Partial (Enka store lag)'
    } | Direct String ID Fallback |`
  );
}

if (assetManifest) {
  const opAssets = (assetManifest.operators || []).length;
  const wpnAssets = (assetManifest.weapons || []).length;
  const gearAssets = (assetManifest.gear || []).length;
  lines.push(
    `| Local WebP Icons (Ops / Wpns / T4 Gear) | ${opAssets} / ${wpnAssets} / ${gearAssets} | ${allOperators.length} / ${(gameData.weapons || []).length} / ${(gameData.gearPieces || []).length} | ${
      opAssets === allOperators.length && wpnAssets === (gameData.weapons || []).length
        ? '100% Cached'
        : 'Partial'
    } | Procedural SVG Chamfer Fallback |`
  );
}

lines.push('');

if (
  unmodeledOperators.length === 0 &&
  unmodeledSixStarWeapons.length === 0 &&
  unmodeledSuits.length === 0
) {
  lines.push('All operators, 6★ weapon passives, and Gold T4 3-piece gear suits have bespoke combat modeling.');
} else {
  lines.push('### Actionable Bespoke Modeling Checklist');
  lines.push('');
  if (unmodeledOperators.length > 0) {
    lines.push('#### New Operators (Currently using Day-1 Provisional Kit)');
    for (const op of unmodeledOperators) {
      lines.push(
        `- [ ] **${op.name}** (\`${op.id}\` · ${op.rarity}★ ${op.element} ${op.profession} · ${op.weaponType}) — add bespoke entry in \`src/engine/operatorKits.ts\` & \`src/engine/operatorPotentials.ts\``
      );
    }
    lines.push('');
  }
  if (unmodeledSixStarWeapons.length > 0) {
    lines.push('#### New 6★ Weapon Skill 3 Passives');
    for (const w of unmodeledSixStarWeapons) {
      const sk3 = w.skills?.[2];
      lines.push(
        `- [ ] **${w.name}** (\`${w.id}\` · ${w.weaponType} · skill \`${sk3?.id || 'n/a'}\` · tag \`${sk3?.tagId || 'n/a'}\`): ${sk3?.desc || 'No Skill 3 description'}`
      );
    }
    lines.push('');
  }
  if (unmodeledSuits.length > 0) {
    lines.push('#### New Gold T4 3-Piece Gear Suits');
    for (const s of unmodeledSuits) {
      lines.push(`- [ ] **${s.name}** (\`${s.id}\` · skill \`${s.skillId}\`): ${s.desc}`);
    }
    lines.push('');
  }
}

const summaryMd = lines.join('\n') + '\n';
process.stdout.write(summaryMd);

// Support --write-summary <path> or --write-summary=<path>
const args = process.argv.slice(2);
let summaryOutPath = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--write-summary' && args[i + 1]) {
    summaryOutPath = args[i + 1];
    break;
  }
  if (args[i].startsWith('--write-summary=')) {
    summaryOutPath = args[i].slice('--write-summary='.length);
    break;
  }
}

if (summaryOutPath) {
  const resolved = path.resolve(process.cwd(), summaryOutPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, summaryMd, 'utf8');
  console.log(`\nWrote patch coverage summary -> ${resolved}`);
}

process.exit(0);

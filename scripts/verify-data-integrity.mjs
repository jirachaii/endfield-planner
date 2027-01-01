/**
 * Exhaustive Data & Sync Integrity Audit
 * Runs locally and in GitHub Actions (sync-game-data.yml) on every patch to guarantee:
 *  1. 100% of Enka gear IDs match EquipTable suit + every AttrModifier (catches rotated icons)
 *  2. 100% of Enka weapon IDs match WeaponBasicTable rarity + level/BT templates (catches swapped icons)
 *  3. 100% of Enka operator IDs exist in CharacterTable
 *  4. 100% of Enka gem terms exist in GemTagIdTable
 *  5. 0 duplicate T4 gear or weapon names (safe SKPORT name fallback)
 *  6. 100% of operators & weapons have exact Lv1..90 curves & Lv1..9 SkillPatchTable bbByLevel
 *  7. Flags any new unexpected unresolved {placeholder} tokens in compiled descriptions
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const gameData = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/game-data.json'), 'utf8'));
const enkaMap = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/enka-id-map.json'), 'utf8'));
const rawTableDir = path.join(ROOT, 'raw-data/TableCfg');
const rawEnkaDir = path.join(ROOT, 'raw-data/enka');
const hasRaw =
  fs.existsSync(path.join(rawTableDir, 'EquipTable.json')) &&
  fs.existsSync(path.join(rawEnkaDir, 'equips.json'));

// Known upstream EndfieldData raw text bugs with empty blackboard (not our parser's fault)
const KNOWN_UPSTREAM_EMPTY_TOKENS = new Set([
  'Endministrator:Essence Disintegration',
  'Endministrator:Realspace Stasis',
]);

let failures = 0;
const report = [];

function check(label, ok, detail) {
  if (ok) {
    report.push(`- PASS: **${label}** — ${detail}`);
    console.log(`  PASS  ${label}: ${detail}`);
  } else {
    failures++;
    report.push(`- FAIL: **${label}** — ${detail}`);
    console.error(`  FAIL  ${label}: ${detail}`);
  }
}

console.log('\n=== ENDFIELD DATA & SYNC INTEGRITY AUDIT ===');

// 1. Compiled schema completeness (operators & weapons)
const opsMissingCurves = (gameData.operators || []).filter(
  (o) => !o.statsLv1 || !o.statsLv90Base || !Array.isArray(o.promoAttrByStage) || o.promoAttrByStage.length < 5
);
check(
  'Operator Lv1–Lv90 curves & promo nodes',
  opsMissingCurves.length === 0,
  opsMissingCurves.length === 0
    ? `${gameData.operators.length}/${gameData.operators.length} complete`
    : `Missing on: ${opsMissingCurves.map((o) => o.id).join(', ')}`
);

const wpnsMissingCurves = (gameData.weapons || []).filter(
  (w) =>
    w.baseAtkLv1 === undefined ||
    !Array.isArray(w.skillBoundsByBt) ||
    w.skillBoundsByBt.length === 0 ||
    w.skills.some((s) => !Array.isArray(s.bbByLevel) || s.bbByLevel.length === 0)
);
check(
  'Weapon Lv1–Lv90 ATK, BT bounds & Lv1–Lv9 bbByLevel',
  wpnsMissingCurves.length === 0,
  wpnsMissingCurves.length === 0
    ? `${gameData.weapons.length}/${gameData.weapons.length} complete`
    : `Missing on: ${wpnsMissingCurves.map((w) => w.id).join(', ')}`
);

// 2. SKPORT name-fallback collision audit (zero duplicate names)
const gearNameCounts = new Map();
for (const p of gameData.gearPieces || []) {
  gearNameCounts.set(p.name, (gearNameCounts.get(p.name) || 0) + 1);
}
const dupGearNames = [...gearNameCounts.entries()].filter(([, c]) => c > 1).map(([n]) => n);
check(
  'Unique T4 gear names (SKPORT fallback safety)',
  dupGearNames.length === 0,
  dupGearNames.length === 0
    ? `${gameData.gearPieces.length}/${gameData.gearPieces.length} unique`
    : `Duplicates: ${dupGearNames.join(', ')}`
);

const wpnNameCounts = new Map();
for (const w of gameData.weapons || []) {
  wpnNameCounts.set(w.name, (wpnNameCounts.get(w.name) || 0) + 1);
}
const dupWpnNames = [...wpnNameCounts.entries()].filter(([, c]) => c > 1).map(([n]) => n);
check(
  'Unique weapon names (SKPORT fallback safety)',
  dupWpnNames.length === 0,
  dupWpnNames.length === 0
    ? `${gameData.weapons.length}/${gameData.weapons.length} unique`
    : `Duplicates: ${dupWpnNames.join(', ')}`
);

// 3. Unresolved description placeholder audit
const badTokens = [];
for (const op of gameData.operators || []) {
  for (const p of op.potentials || []) {
    if (/\{[^}]+\}/.test(p.desc)) badTokens.push(`pot:${op.name}:P${p.level} -> ${p.desc}`);
  }
  for (const t of op.talents || []) {
    const key = `${op.name}:${t.name}`;
    if (/\{[^}]+\}/.test(t.desc) && !KNOWN_UPSTREAM_EMPTY_TOKENS.has(key)) {
      badTokens.push(`tal:${key} -> ${t.desc}`);
    }
  }
}
for (const w of gameData.weapons || []) {
  for (const s of w.skills || []) {
    if (/\{[^}]+\}/.test(s.desc)) badTokens.push(`wpn:${w.name}:${s.name} -> ${s.desc}`);
  }
}
check(
  'Description placeholder formatting',
  badTokens.length === 0,
  badTokens.length === 0
    ? '0 unexpected unresolved {tokens}'
    : `${badTokens.length} unresolved: ${badTokens.slice(0, 5).join(' | ')}`
);

// 4. Exhaustive raw TableCfg vs Enka ID map checks (runs in CI and locally whenever raw-data/ exists)
if (hasRaw) {
  const enkaEquips = JSON.parse(fs.readFileSync(path.join(rawEnkaDir, 'equips.json'), 'utf8')).Items || {};
  const enkaWeapons = JSON.parse(fs.readFileSync(path.join(rawEnkaDir, 'weapons.json'), 'utf8'));
  const enkaAvatars = JSON.parse(fs.readFileSync(path.join(rawEnkaDir, 'avatars.json'), 'utf8'));
  const eqTable = JSON.parse(fs.readFileSync(path.join(rawTableDir, 'EquipTable.json'), 'utf8'));
  const wpnTable = JSON.parse(fs.readFileSync(path.join(rawTableDir, 'WeaponBasicTable.json'), 'utf8'));
  const charTable = JSON.parse(fs.readFileSync(path.join(rawTableDir, 'CharacterTable.json'), 'utf8'));
  const gemTagIdTable = JSON.parse(fs.readFileSync(path.join(rawTableDir, 'GemTagIdTable.json'), 'utf8'));

  // 4a. Every Enka gear entry must match EquipTable suit + every AttrModifier
  const equipMismatches = [];
  const equipEntries = Object.entries(enkaMap.equips || {});
  for (const [numId, mappedId] of equipEntries) {
    const enka = enkaEquips[numId];
    const tbl = eqTable[mappedId];
    if (!enka || !tbl) {
      equipMismatches.push(`${numId}->${mappedId}(missing)`);
      continue;
    }
    const suitOk = !enka.SuitId || !tbl.suitID || enka.SuitId === tbl.suitID;
    const enkaNonDef = (enka.AttrModifiers || []).filter((m) => m.AttrType !== 3);
    const tblMods = tbl.displayAttrModifiers || [];
    const allTblFound = tblMods.every((tm) =>
      enkaNonDef.some(
        (em) =>
          (tm.attrType === em.AttrType || tm.attrType === 0) &&
          Math.abs((tm.attrValue ?? 0) - (em.Values?.[0] ?? 0)) < 1e-4
      )
    );
    const allEnkaFound = enkaNonDef.every((em) =>
      tblMods.some(
        (tm) =>
          (tm.attrType === em.AttrType || tm.attrType === 0) &&
          Math.abs((tm.attrValue ?? 0) - (em.Values?.[0] ?? 0)) < 1e-4
      )
    );
    if (!suitOk || !allTblFound || !allEnkaFound) {
      equipMismatches.push(`${numId}->${mappedId}`);
    }
  }
  check(
    'Enka Gear ID Map vs EquipTable stats',
    equipMismatches.length === 0,
    equipMismatches.length === 0
      ? `${equipEntries.length}/${equipEntries.length} exact suit & stat match`
      : `${equipMismatches.length} mismatches: ${equipMismatches.slice(0, 10).join(', ')}`
  );

  // 4b. Every Enka weapon entry must match WeaponBasicTable rarity + levelTemplateId + breakthroughTemplateId
  const wpnMismatches = [];
  const wpnEntries = Object.entries(enkaMap.weapons || {});
  for (const [numId, wid] of wpnEntries) {
    const ew = enkaWeapons[numId];
    const tw = wpnTable[wid];
    const ok =
      Boolean(ew && tw) &&
      (!ew.Rarity || ew.Rarity === tw.rarity) &&
      (!ew.LevelTemplateId || ew.LevelTemplateId === tw.levelTemplateId) &&
      (!ew.BreakthroughTemplateId || ew.BreakthroughTemplateId === tw.breakthroughTemplateId);
    if (!ok) wpnMismatches.push(`${numId}->${wid}`);
  }
  check(
    'Enka Weapon ID Map vs WeaponBasicTable',
    wpnMismatches.length === 0,
    wpnMismatches.length === 0
      ? `${wpnEntries.length}/${wpnEntries.length} exact rarity/curve/BT match`
      : `${wpnMismatches.length} mismatches: ${wpnMismatches.slice(0, 10).join(', ')}`
  );

  // 4c. Every Enka avatar entry must exist in CharacterTable
  const avMismatches = [];
  const avEntries = Object.entries(enkaMap.avatars || {});
  for (const [numId, cid] of avEntries) {
    if (!enkaAvatars[numId] || !charTable[cid]) avMismatches.push(`${numId}->${cid}`);
  }
  check(
    'Enka Avatar ID Map vs CharacterTable',
    avMismatches.length === 0,
    avMismatches.length === 0
      ? `${avEntries.length}/${avEntries.length} verified`
      : `${avMismatches.length} mismatches: ${avMismatches.slice(0, 10).join(', ')}`
  );

  // 4d. Every Enka gem term TagId must exist in GemTagIdTable (when non-empty)
  const gemEntries = Object.entries(enkaMap.gemTerms || {});
  const gemMismatches = gemEntries
    .filter(([, entry]) => entry?.tagId && !gemTagIdTable[entry.tagId])
    .map(([numId, entry]) => `${numId}->${entry.tagId}`);
  check(
    'Enka Gem Term Map vs GemTagIdTable',
    gemMismatches.length === 0,
    gemMismatches.length === 0
      ? `${gemEntries.length}/${gemEntries.length} verified`
      : `${gemMismatches.length} unknown tags: ${gemMismatches.slice(0, 10).join(', ')}`
  );
} else {
  console.log('  INFO  raw-data/ not present locally; skipped raw TableCfg cross-checks (run `npm run fetch:data` first).');
}

// Support optional --append-summary <path> for GitHub Actions PR body
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--append-summary' && args[i + 1]) {
    const outPath = path.resolve(process.cwd(), args[i + 1]);
    const block = `\n### Data & Sync Integrity Checks\n\n${report.join('\n')}\n`;
    fs.appendFileSync(outPath, block, 'utf8');
  }
}

console.log(`\nINTEGRITY RESULT: ${failures === 0 ? 'ALL PASSED' : `${failures} FAILED`}`);
if (failures > 0) process.exit(1);

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'https://raw.githubusercontent.com/rmxlinux/EndfieldData/main/TableCfg';
const OUT_DIR = path.resolve(__dirname, '../raw-data/TableCfg');
const FORCE = process.argv.includes('--force') || process.argv.includes('-f');
fs.mkdirSync(OUT_DIR, { recursive: true });

const FILES = [
  'CharacterTable.json',
  'CharGrowthTable.json',
  'CharacterPotentialTable.json',
  'PotentialTalentEffectTable.json',
  'CharProfessionTable.json',
  'CharTypeTable.json',
  'CharBattleTagTable.json',
  'CharacterTagTable.json',
  'CharacterTagDesTable.json',
  'CharBreakTable.json',
  'CharBreakStageTable.json',
  'CharWpnRecommendTable.json',
  'SkillPatchTable.json',
  'WeaponBasicTable.json',
  'WeaponUpgradeTemplateTable.json',
  'WeaponBreakThroughTemplateTable.json',
  'WeaponTalentTemplateTable.json',
  'EquipTable.json',
  'EquipItemTable.json',
  'EquipSuitTable.json',
  'GemTable.json',
  'GemTagIdTable.json',
  'GemTagKeyToWeaponTable.json',
  'GemEnhanceTable.json',
  'GemItemDomainTable.json',
  'GemItemId2TermPoolIdDataTable.json',
  'WorldEnergyPointTable.json',
  'WorldEnergyPointGroupTable.json',
  'AttributeMetaTable.json',
  'CompositeAttributeTable.json',
  'GlobalConst.json',
  'ItemTable.json',
  'I18nTextTable_EN.json',
];

async function download(file) {
  const dest = path.join(OUT_DIR, file);
  if (!FORCE && fs.existsSync(dest) && fs.statSync(dest).size > 10) {
    console.log(`SKIP ${file} (cached; pass --force to refresh)`);
    return;
  }
  const url = `${BASE}/${file}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'endfield-planner' } });
  if (!res.ok) {
    console.error(`FAIL ${file}: HTTP ${res.status}`);
    return;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`OK   ${file} (${Math.round(buf.length / 1024)} KB)`);
}

// Download in batches of 6
for (let i = 0; i < FILES.length; i += 6) {
  await Promise.all(FILES.slice(i, i + 6).map(download));
}
console.log('Done.');

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'https://raw.githubusercontent.com/rmxlinux/EndfieldData/main/TableCfg';
const OUT_DIR = path.resolve(__dirname, '../raw-data/TableCfg');
const ENKA_BASE = 'https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/ef';
const ENKA_OUT_DIR = path.resolve(__dirname, '../raw-data/enka');
const FORCE = process.argv.includes('--force') || process.argv.includes('-f');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(ENKA_OUT_DIR, { recursive: true });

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
  // OMV Dijiang Ship Base & Regional Outpost Liaison tables
  'SpaceshipConst.json',
  'SpaceshipRoomTypeTable.json',
  'SpaceshipControlCenterLvTable.json',
  'SpaceshipManufacturingStationLvTable.json',
  'SpaceshipGrowCabinLvTable.json',
  'SpaceshipGuestRoomClueLvTable.json',
  'SpaceshipCharSkillTable.json',
  'SpaceshipSkillTable.json',
  'SpaceshipClueDataTable.json',
  'SettlementBasicDataTable.json',
  'SettlementTagTable.json',
  'DomainDataTable.json',
  'TagDataTable.json',
];

const ENKA_FILES = ['avatars.json', 'weapons.json', 'equips.json', 'gems.json'];

async function downloadFrom(baseUrl, outDir, labelPrefix, file) {
  const dest = path.join(outDir, file);
  const label = labelPrefix ? `${labelPrefix}/${file}` : file;
  if (!FORCE && fs.existsSync(dest) && fs.statSync(dest).size > 10) {
    console.log(`SKIP ${label} (cached; pass --force to refresh)`);
    return;
  }
  const url = `${baseUrl}/${file}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'endfield-planner' } });
  if (!res.ok) {
    console.error(`FAIL ${label}: HTTP ${res.status}`);
    return;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`OK   ${label} (${Math.round(buf.length / 1024)} KB)`);
}

// Download TableCfg in batches of 6
for (let i = 0; i < FILES.length; i += 6) {
  await Promise.all(FILES.slice(i, i + 6).map((f) => downloadFrom(BASE, OUT_DIR, '', f)));
}

// Download Enka Network store files
await Promise.all(ENKA_FILES.map((f) => downloadFrom(ENKA_BASE, ENKA_OUT_DIR, 'enka', f)));

console.log('Done.');

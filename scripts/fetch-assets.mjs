import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GAME_DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/game-data.json'), 'utf8'));
const ITEM_TABLE_PATH = path.join(ROOT, 'raw-data/TableCfg/ItemTable.json');
const ITEM_TABLE = fs.existsSync(ITEM_TABLE_PATH)
  ? JSON.parse(fs.readFileSync(ITEM_TABLE_PATH, 'utf8'))
  : {};
const PUBLIC_ASSETS = path.join(ROOT, 'public/assets');
const MANIFEST_PATH = path.join(ROOT, 'src/data/asset-manifest.json');
const FORCE = process.argv.includes('--force');
const CDN_BASE = 'https://static.warfarin.wiki/v5';

const DIRS = ['operators', 'weapons', 'gear', 'essence', 'npc'];
for (const d of DIRS) {
  fs.mkdirSync(path.join(PUBLIC_ASSETS, d), { recursive: true });
}

const jobs = [];

for (const op of GAME_DATA.operators) {
  jobs.push({
    category: 'operators',
    id: op.id,
    outPath: path.join(PUBLIC_ASSETS, 'operators', `${op.id}.webp`),
    urls: [
      `${CDN_BASE}/charremoteicon/icon_${op.id}.webp`,
      `${CDN_BASE}/itemicon/item_${op.id}.webp`,
    ],
  });
}

for (const w of GAME_DATA.weapons) {
  const iconId = ITEM_TABLE[w.id]?.iconId || w.id;
  const urls = [`${CDN_BASE}/itemicon/${iconId}.webp`];
  if (iconId !== w.id) urls.push(`${CDN_BASE}/itemicon/${w.id}.webp`);
  jobs.push({
    category: 'weapons',
    id: w.id,
    outPath: path.join(PUBLIC_ASSETS, 'weapons', `${w.id}.webp`),
    urls,
  });
}

for (const g of GAME_DATA.gearPieces) {
  const iconId = ITEM_TABLE[g.id]?.iconId || g.id;
  const urls = [`${CDN_BASE}/itemicon/${g.id}.webp`];
  if (iconId && iconId !== g.id) {
    urls.push(`${CDN_BASE}/itemicon/${iconId}.webp`);
  }
  jobs.push({
    category: 'gear',
    id: g.id,
    aliasFrom: iconId && iconId !== g.id ? path.join(PUBLIC_ASSETS, 'gear', `${iconId}.webp`) : null,
    outPath: path.join(PUBLIC_ASSETS, 'gear', `${g.id}.webp`),
    urls,
  });
}

for (const rarity of [5, 4, 3, 2]) {
  jobs.push({
    category: 'essence',
    id: `gem_${rarity}`,
    outPath: path.join(PUBLIC_ASSETS, 'essence', `gem_${rarity}.webp`),
    urls: [`${CDN_BASE}/itemicon/item_gem_rarity_${rarity}.webp`],
  });
}

jobs.push({
  category: 'npc',
  id: 'fiona',
  outPath: path.join(PUBLIC_ASSETS, 'npc', 'fiona.webp'),
  urls: ['https://endfieldtools.dev/assets/images/endfield/story/bust/icon_chr_0102_fiona.webp'],
});

async function fetchOne(job) {
  if (!FORCE && fs.existsSync(job.outPath) && fs.statSync(job.outPath).size > 100) {
    return { ...job, ok: true, cached: true, bytes: fs.statSync(job.outPath).size };
  }
  if (!FORCE && job.aliasFrom && fs.existsSync(job.aliasFrom) && fs.statSync(job.aliasFrom).size > 100) {
    fs.copyFileSync(job.aliasFrom, job.outPath);
    return { ...job, ok: true, cached: true, bytes: fs.statSync(job.outPath).size };
  }

  for (const url of job.urls) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) EndfieldPlanner/1.0',
          Referer: 'https://warfarin.wiki/',
        },
      });
      if (!res.ok) continue;
      const ct = res.headers.get('content-type') || '';
      if (!ct.startsWith('image/')) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 100) continue;
      fs.writeFileSync(job.outPath, buf);
      return { ...job, ok: true, cached: false, bytes: buf.length, url };
    } catch {
      // try next url
    }
  }
  return { ...job, ok: false, cached: false, bytes: 0 };
}

async function runPool(items, concurrency) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fetchOne(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return results;
}

console.log(`Fetching ${jobs.length} WebP assets from ${CDN_BASE}...`);
const results = await runPool(jobs, 8);

const manifest = {
  operators: [],
  weapons: [],
  gear: [],
  essence: [],
  npc: [],
};

const stats = {};
let totalBytes = 0;
const missing = [];

for (const r of results) {
  if (!stats[r.category]) stats[r.category] = { ok: 0, total: 0, bytes: 0 };
  stats[r.category].total++;
  if (r.ok) {
    stats[r.category].ok++;
    stats[r.category].bytes += r.bytes;
    totalBytes += r.bytes;
    manifest[r.category].push(r.id);
  } else {
    missing.push(`${r.category}/${r.id}`);
  }
}

for (const k of Object.keys(manifest)) {
  manifest[k].sort();
}

fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');

console.log('\nAsset coverage summary:');
for (const [cat, s] of Object.entries(stats)) {
  console.log(`  ${cat.padEnd(10)} ${s.ok}/${s.total} (${(s.bytes / 1024).toFixed(1)} KB)`);
}
console.log(`  TOTAL      ${(totalBytes / (1024 * 1024)).toFixed(2)} MB -> ${path.relative(ROOT, MANIFEST_PATH)}`);
if (missing.length > 0) {
  console.log(`\nMissing (${missing.length}):`, missing.slice(0, 30).join(', '));
}

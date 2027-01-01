import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GAME_DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/game-data.json'), 'utf8'));
const ENKA_MAP_PATH = path.join(ROOT, 'src/data/enka-id-map.json');
const ENKA_MAP = fs.existsSync(ENKA_MAP_PATH)
  ? JSON.parse(fs.readFileSync(ENKA_MAP_PATH, 'utf8'))
  : { avatars: {}, weapons: {}, equips: {}, gemTerms: {} };

const OP_BY_ID = new Map(GAME_DATA.operators.map((o) => [o.id, o]));
const OP_BY_NAME = new Map(GAME_DATA.operators.map((o) => [o.name.toLowerCase(), o]));
const WPN_BY_ID = new Map(GAME_DATA.weapons.map((w) => [w.id, w]));
const WPN_BY_NAME = new Map(GAME_DATA.weapons.map((w) => [w.name.toLowerCase(), w]));
const GEAR_BY_ID = new Map(GAME_DATA.gearPieces.map((p) => [p.id, p]));
const GEAR_BY_NAME = new Map(GAME_DATA.gearPieces.map((p) => [p.name.toLowerCase(), p]));
const GEAR_BY_PART_NAME = new Map(
  GAME_DATA.gearPieces.map((p) => [`${p.part}|${p.name.toLowerCase()}`, p])
);

function classifySkillType(sk, op) {
  const typeKey = String(sk?.type?.key ?? sk?.type?.value ?? sk?.type ?? '');
  const skId = String(sk?.id ?? '');
  const skName = String(sk?.name ?? '').toLowerCase();

  if (/normal_?attack|basic_?attack|^basic$|^0$/i.test(typeKey)) return 'basic';
  if (/normal_?skill|battle_?skill|^battle$|^active|^1$/i.test(typeKey)) return 'battle';
  if (/ult/i.test(typeKey) || typeKey === '2') return 'ultimate';
  if (/combo/i.test(typeKey) || typeKey === '3') return 'combo';

  if (op?.skills) {
    if (skName && op.skills.basic?.name?.toLowerCase() === skName) return 'basic';
    if (skName && op.skills.battle?.name?.toLowerCase() === skName) return 'battle';
    if (skName && op.skills.combo?.name?.toLowerCase() === skName) return 'combo';
    if (skName && op.skills.ultimate?.name?.toLowerCase() === skName) return 'ultimate';
  }

  if (/combo/i.test(skId)) return 'combo';
  if (/ult/i.test(skId)) return 'ultimate';
  if (/attack/i.test(skId)) return 'basic';
  if (/skill/i.test(skId)) return 'battle';
  return null;
}

function extractSkillLevels(c, op, opLevel) {
  const fallbackLv = opLevel >= 80 ? 9 : Math.max(1, Math.min(9, Math.round((opLevel / 80) * 9)));
  const out = {
    basic: fallbackLv,
    battle: fallbackLv,
    combo: fallbackLv,
    ultimate: fallbackLv,
  };

  const kindById = new Map();
  for (const sk of c?.charData?.skills || []) {
    const kind = classifySkillType(sk, op);
    if (kind && sk?.id !== undefined) {
      kindById.set(String(sk.id), kind);
    }
  }

  const clampSkill = (v) => Math.max(1, Math.min(12, Math.round(Number(v) || fallbackLv)));
  const userSkills = c?.userSkills;
  if (Array.isArray(userSkills)) {
    for (const us of userSkills) {
      const sid = String(us?.skillId ?? us?.skillGroupId ?? us?.id ?? '');
      const kind = kindById.get(sid) || classifySkillType(us, op);
      const rawLv = Number(us?.level ?? us?.rank ?? us?.lv ?? 0) + Number(us?.masteryLevel ?? us?.specializeLevel ?? 0);
      if (kind && rawLv > 0) out[kind] = clampSkill(rawLv);
    }
  } else if (userSkills && typeof userSkills === 'object') {
    for (const [k, us] of Object.entries(userSkills)) {
      const sid = String(us?.skillId ?? us?.skillGroupId ?? us?.id ?? k);
      const kind = kindById.get(sid) || kindById.get(String(k)) || classifySkillType(us, op);
      const rawLv =
        typeof us === 'number'
          ? us
          : Number(us?.level ?? us?.rank ?? us?.lv ?? 0) +
            Number(us?.masteryLevel ?? us?.specializeLevel ?? 0);
      if (kind && rawLv > 0) out[kind] = clampSkill(rawLv);
    }
  }
  return out;
}

function resolveSkportGearPiece(equipSlot, expectedPart) {
  if (!equipSlot) return null;
  const ed = equipSlot.equipData || equipSlot;
  const rawId = String(ed?.id ?? equipSlot?.equipId ?? equipSlot?.id ?? '').trim();
  const mappedId = ENKA_MAP.equips?.[rawId] || rawId;
  if (mappedId && GEAR_BY_ID.has(mappedId)) {
    return GEAR_BY_ID.get(mappedId);
  }
  const rawName = String(ed?.name ?? equipSlot?.name ?? '').trim().toLowerCase();
  if (rawName) {
    const byPart = GEAR_BY_PART_NAME.get(`${expectedPart}|${rawName}`);
    if (byPart) return byPart;
    const byAny = GEAR_BY_NAME.get(rawName);
    if (byAny) return byAny;
  }
  return null;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36';

function signV2(reqPath, bodyOrQuery, timestamp, salt) {
  const headerObj = { platform: '3', timestamp: String(timestamp), dId: '', vName: '1.0.0' };
  const headerJson = JSON.stringify(headerObj);
  const raw = `${reqPath}${bodyOrQuery}${timestamp}${headerJson}`;
  const hmacHex = crypto.createHmac('sha256', salt).update(raw).digest('hex');
  return crypto.createHash('md5').update(hmacHex).digest('hex');
}

function baseHeaders(extra = {}) {
  return {
    'Content-Type': 'application/json',
    'User-Agent': UA,
    Origin: 'https://game.skport.com',
    Referer: 'https://game.skport.com/',
    'sk-language': 'en',
    ...extra,
  };
}

async function promptToken() {
  if (process.env.SKPORT_TOKEN) return process.env.SKPORT_TOKEN.trim();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((resolve) => {
    rl.question(
      'Paste the "content" token from https://web-api.skport.com/cookie_store/account_token (or full JSON): ',
      resolve
    );
  });
  rl.close();
  const trimmed = answer.trim();
  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    return String(parsed?.data?.content || '').trim();
  }
  return trimmed.replace(/^"+|"+$/g, '');
}

async function main() {
  const accountToken = await promptToken();
  if (!accountToken) {
    console.error('No token provided. Exiting.');
    process.exit(1);
  }

  console.log('\n[1/4] Exchanging ACCOUNT_TOKEN via OAuth grant...');
  const grantRes = await fetch('https://as.gryphline.com/user/oauth2/v2/grant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA, 'x-language': 'en' },
    body: JSON.stringify({ token: accountToken, appCode: '6eb76d4e13aa36e6', type: 0 }),
  });
  const grantJson = await grantRes.json();
  const code = grantJson?.data?.code;
  if (!code) {
    console.error('OAuth grant failed:', JSON.stringify(grantJson));
    process.exit(1);
  }

  console.log('[2/4] Generating SKPORT cred & signing salt...');
  const credRes = await fetch('https://zonai.skport.com/web/v1/user/auth/generate_cred_by_code', {
    method: 'POST',
    headers: baseHeaders(),
    body: JSON.stringify({ kind: 1, code }),
  });
  const credJson = await credRes.json();
  const cred = credJson?.data?.cred;
  let salt = credJson?.data?.token;
  if (!cred) {
    console.error('generate_cred_by_code failed:', JSON.stringify(credJson));
    process.exit(1);
  }

  if (!salt) {
    const refRes = await fetch('https://zonai.skport.com/web/v1/auth/refresh', {
      headers: baseHeaders({ cred }),
    });
    const refJson = await refRes.json();
    salt = refJson?.data?.token;
  }
  if (!salt) {
    console.error('Failed to obtain signing salt.');
    process.exit(1);
  }

  async function skportGet(reqPath, query = '', extraHeaders = {}) {
    const ts = String(Math.floor(Date.now() / 1000));
    const sign = signV2(reqPath, query, ts, salt);
    const url = `https://zonai.skport.com${reqPath}${query ? `?${query}` : ''}`;
    const res = await fetch(url, {
      headers: baseHeaders({
        cred,
        platform: '3',
        timestamp: ts,
        vName: '1.0.0',
        sign,
        ...extraHeaders,
      }),
    });
    return res.json();
  }

  console.log('[3/4] Fetching bound Endfield roles...');
  const bindJson = await skportGet('/api/v1/game/player/binding');
  const efApp = (bindJson?.data?.list || []).find((a) => a.appCode === 'endfield');
  const role = efApp?.bindingList?.[0]?.defaultRole || efApp?.bindingList?.[0]?.roles?.[0];
  if (!role) {
    console.error('No bound Endfield role found:', JSON.stringify(bindJson));
    process.exit(1);
  }
  console.log(`      Found: ${role.nickname} (UID ${role.roleId}, Server ${role.serverId} / ${role.serverName}, Lv${role.level})`);

  console.log('[4/4] Fetching full Endfield card/detail...');
  const query = `roleId=${role.roleId}&serverId=${role.serverId}`;
  const cardJson = await skportGet('/api/v1/game/endfield/card/detail', query, {
    'sk-game-role': `3_${role.roleId}_${role.serverId}`,
  });

  const detail = cardJson?.data?.detail;
  if (!detail) {
    console.error('card/detail failed:', JSON.stringify(cardJson));
    process.exit(1);
  }

  const chars = detail.chars || [];
  console.log(`\n=== SKPORT CARD SUMMARY ===`);
  console.log(`Player: ${detail.base?.name} | Authority Lv${detail.base?.level} | World Lv${detail.base?.worldLevel}`);
  console.log(`Top-level detail keys: ${Object.keys(detail).join(', ')}`);
  console.log(`Reported totals: ${detail.base?.charNum} chars, ${detail.base?.weaponNum} weapons`);
  console.log(`Returned in chars[]: ${chars.length} operators\n`);

  const exportedAt = new Date().toISOString();
  const ownedOperators = [];
  const operatorPotentials = {};
  const ownedWeaponsSet = new Set(GAME_DATA.weapons.filter((w) => w.rarity <= 5).map((w) => w.id));
  const weaponPotentials = {};
  const sixStarEquippedCount = {};
  const operatorInvestments = {};

  for (const c of chars) {
    const rawId = String(c.charData?.id || c.id || '');
    const mappedOpId = ENKA_MAP.avatars?.[rawId] || rawId;
    const rawName = c.charData?.name || '';
    const op = OP_BY_ID.get(mappedOpId) || OP_BY_NAME.get(rawName.toLowerCase());
    const pot = Number(c.potentialLevel ?? 0);
    const opLevel = Math.max(1, Math.min(90, Number(c.level ?? 1) || 1));
    const promotion = c.evolvePhase !== undefined ? Number(c.evolvePhase) : undefined;

    const wRaw = c.weapon?.weaponData || c.weapon;
    const rawWpnId = String(wRaw?.id ?? '');
    const mappedWpnId = ENKA_MAP.weapons?.[rawWpnId] || rawWpnId;
    const wpn =
      (mappedWpnId && WPN_BY_ID.get(mappedWpnId)) ||
      (wRaw?.name && WPN_BY_NAME.get(String(wRaw.name).toLowerCase()));
    const wPot = Number(c.weapon?.refineLevel ?? 0);
    const wLevel =
      c.weapon?.level !== undefined
        ? Math.max(1, Math.min(90, Number(c.weapon.level) || 1))
        : undefined;

    const bodyPiece = resolveSkportGearPiece(c.bodyEquip, 'body');
    const glovesPiece = resolveSkportGearPiece(c.armEquip, 'gloves');
    const kit1Piece = resolveSkportGearPiece(c.firstAccessory, 'kit');
    const kit2Piece = resolveSkportGearPiece(c.secondAccessory, 'kit');

    const equippedGear = {};
    if (bodyPiece) equippedGear.bodyId = bodyPiece.id;
    if (glovesPiece) equippedGear.glovesId = glovesPiece.id;
    if (kit1Piece) equippedGear.kit1Id = kit1Piece.id;
    if (kit2Piece) equippedGear.kit2Id = kit2Piece.id;

    if (op) {
      ownedOperators.push(op.id);
      operatorPotentials[op.id] = pot;
      const skillLevels = extractSkillLevels(c, op, opLevel);
      const inv = {
        level: opLevel,
        ...(promotion !== undefined && Number.isFinite(promotion) ? { promotion } : {}),
        skillLevels,
        ...(wpn ? { equippedWeaponId: wpn.id } : {}),
        ...(wpn && wLevel !== undefined ? { equippedWeaponLevel: wLevel } : {}),
        ...(wpn ? { equippedWeaponRefine: wPot } : {}),
        ...(Object.keys(equippedGear).length > 0 ? { equippedGear } : {}),
        source: 'skport',
        updatedAt: exportedAt,
      };
      operatorInvestments[op.id] = inv;
    }
    if (wpn) {
      ownedWeaponsSet.add(wpn.id);
      weaponPotentials[wpn.id] = Math.max(weaponPotentials[wpn.id] ?? 0, wPot);
      if (wpn.rarity >= 6) {
        sixStarEquippedCount[wpn.id] = (sixStarEquippedCount[wpn.id] || 0) + 1;
      }
    }

    const equipCount = [c.bodyEquip, c.armEquip, c.firstAccessory, c.secondAccessory].filter(Boolean).length;
    const skSummary = op
      ? `Sk ${operatorInvestments[op.id].skillLevels.basic}/${operatorInvestments[op.id].skillLevels.battle}/${operatorInvestments[op.id].skillLevels.combo}/${operatorInvestments[op.id].skillLevels.ultimate}`
      : 'Sk ?';
    console.log(
      `  ${(op?.name || rawName || rawId).padEnd(16)} Lv${String(c.level ?? '?').padStart(2)} | P${pot} | ${skSummary.padEnd(14)} | Wpn: ${(wpn?.name || wRaw?.name || 'None').padEnd(26)} (P${wPot}) | Gear: ${equipCount}/4${!op ? ` [UNMAPPED id=${rawId}]` : ''}`
    );
  }

  const weaponCopies = {};
  for (const [wid, cnt] of Object.entries(sixStarEquippedCount)) {
    if (cnt >= 2) weaponCopies[wid] = cnt;
  }

  // Save a clean manifest ready for 03 MANIFEST -> IMPORT JSON (contains NO tokens!)
  const outPath = path.join(ROOT, 'skport-manifest.json');
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        ownedOperators: [...new Set(ownedOperators)],
        ownedWeapons: [...ownedWeaponsSet],
        operatorPotentials,
        weaponPotentials,
        weaponCopies,
        operatorInvestments,
        playerName: detail.base?.name || role.nickname || '',
        uid: String(role.roleId || ''),
        authorityLevel: detail.base?.level ?? role.level,
        worldLevel: detail.base?.worldLevel,
        exportedAt,
        source: 'skport-card-detail',
      },
      null,
      2
    )
  );
  console.log(`\nSaved clean roster import file -> ${outPath}`);
  console.log('Import it via 03 MANIFEST -> IMPORT JSON in your browser!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

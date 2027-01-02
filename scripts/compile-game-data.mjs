import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW_DIR = path.resolve(__dirname, '../raw-data/TableCfg');
const ENKA_RAW_DIR = path.resolve(__dirname, '../raw-data/enka');
const OUT_FILE = path.resolve(__dirname, '../src/data/game-data.json');
const ENKA_OUT_FILE = path.resolve(__dirname, '../src/data/enka-id-map.json');
const BASE_OUT_FILE = path.resolve(__dirname, '../src/data/base-data.json');
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

const loadSafe = (file) =>
  JSON.parse(fs.readFileSync(path.join(RAW_DIR, file), 'utf8'), (_k, v, ctx) => {
    if (typeof v === 'number' && !Number.isSafeInteger(v) && ctx && ctx.source && /^-?\d+$/.test(ctx.source)) {
      return ctx.source;
    }
    return v;
  });

const en = loadSafe('I18nTextTable_EN.json');
const t = (obj) => {
  if (!obj) return '';
  if (typeof obj === 'string') return en[obj] ?? obj;
  if (obj.id !== undefined) return en[String(obj.id)] ?? '';
  return '';
};
const cleanText = (s) => (s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

const ELEMENT_MAP = {
  Physical: 'Physical',
  Fire: 'Heat',
  Pulse: 'Electric',
  Cryst: 'Cryo',
  Natural: 'Nature',
};

const ATTR_MAP = {
  39: 'str',
  40: 'agi',
  41: 'int',
  42: 'wil',
};

const WEAPON_TYPE_MAP = {
  1: 'Sword',
  2: 'Arts Unit',
  3: 'Great Sword',
  5: 'Polearm',
  6: 'Handcannon',
};

const PART_MAP = {
  0: 'body',
  1: 'gloves',
  2: 'kit',
};

const chars = loadSafe('CharacterTable.json');
const growth = loadSafe('CharGrowthTable.json');
const skills = loadSafe('SkillPatchTable.json');
const talents = loadSafe('PotentialTalentEffectTable.json');
const charPots = loadSafe('CharacterPotentialTable.json');
const profs = loadSafe('CharProfessionTable.json');
const charWpnRec = loadSafe('CharWpnRecommendTable.json');
const wpns = loadSafe('WeaponBasicTable.json');
const wUp = loadSafe('WeaponUpgradeTemplateTable.json');
const wBt = loadSafe('WeaponBreakThroughTemplateTable.json');
const gemTable = loadSafe('GemTable.json');
const gemTagId = loadSafe('GemTagIdTable.json');
const gemKeyToWpn = loadSafe('GemTagKeyToWeaponTable.json');
const gemDomainTable = loadSafe('GemItemDomainTable.json');
const wepGroupTable = loadSafe('WorldEnergyPointGroupTable.json');
const wepTable = loadSafe('WorldEnergyPointTable.json');
const equips = loadSafe('EquipTable.json');
const suits = loadSafe('EquipSuitTable.json');
const items = loadSafe('ItemTable.json');

const BB_ALIAS_MAP = {
  MaxHp: 'attr_1',
  Def: 'attr_3',
  Str: 'attr_39',
  Agi: 'attr_40',
  Wisd: 'attr_41',
  Will: 'attr_42',
  CriticalRate: 'attr_9',
  NormalAttackDamageIncrease: 'attr_17',
  HealOutputIncrease: 'attr_29',
  NormalSkillDamageIncrease: 'attr_32',
  PhysicalDamageIncrease: 'attr_50',
  FireDamageIncrease: 'attr_51',
  PulseDamageIncrease: 'attr_52',
  CrystDamageIncrease: 'attr_53',
  NaturalDamageIncrease: 'attr_54',
  PhysicalAndSpellInflictionEnhance: 'attr_87',
  costvalue: 'param_t1_m2',
  costValue: 'param_t1_m2',
  coolDown: 'param_t2_m1',
  cooldown: 'param_t2_m1',
};

// Helper to resolve blackboard placeholders in descriptions
function formatDesc(raw, bbObj) {
  let s = cleanText(raw);
  if (!bbObj) return s;
  const lookup = (k) => {
    const trimmed = k.trim();
    if (bbObj[trimmed] !== undefined) return bbObj[trimmed];
    if (BB_ALIAS_MAP[trimmed] && bbObj[BB_ALIAS_MAP[trimmed]] !== undefined) {
      return bbObj[BB_ALIAS_MAP[trimmed]];
    }
    return undefined;
  };
  s = s.replace(/\{([^}]+)\}/g, (match, expr) => {
    const [keyPart, fmt] = expr.split(':');
    const kp = keyPart.trim();
    let val = lookup(kp);
    if (val === undefined && kp.startsWith('1-')) {
      const inner = lookup(kp.slice(2));
      if (inner !== undefined) val = 1 - inner;
    } else if (val === undefined && kp.startsWith('1+')) {
      const inner = lookup(kp.slice(2));
      if (inner !== undefined) val = 1 + inner;
    } else if (val === undefined && kp.startsWith('-')) {
      const inner = lookup(kp.slice(1));
      if (inner !== undefined) val = -inner;
    } else if (val === undefined && kp.includes('*')) {
      const [a, b] = kp.split('*');
      const va = lookup(a);
      const vb = lookup(b);
      if (va !== undefined && vb !== undefined) val = va * vb;
    } else if (val === undefined && kp.includes('+')) {
      const [a, b] = kp.split('+');
      const va = lookup(a);
      const vb = Number.isFinite(Number(b)) ? Number(b) : lookup(b);
      if (va !== undefined && vb !== undefined) val = va + vb;
    } else if (val === undefined && kp.includes('-')) {
      const [a, b] = kp.split('-');
      const va = lookup(a);
      const vb = Number.isFinite(Number(b)) ? Number(b) : lookup(b);
      if (va !== undefined && vb !== undefined) val = va - vb;
    }
    if (val === undefined) return match;
    if (fmt && fmt.includes('%')) {
      const dec = (fmt.split('.')[1] || '').replace('%', '').length;
      return `${(val * 100).toFixed(dec)}%`;
    }
    return String(Math.round(val * 100) / 100);
  });
  return s;
}

// Precompute playable weapon ID set & Energy Alluvium groups
const playableWeaponIds = new Set(
  Object.entries(wpns)
    .filter(([, w]) => !w.isStoryWeapon)
    .map(([wid]) => wid)
);

const energyPointGroups = Object.entries(wepGroupTable)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([gid, g]) => {
    const wl7 = g.worldLevel2GameMechanicsIdMap?.['7'] || g.worldLevel2GameMechanicsIdMap?.['1'];
    const ep = wl7 ? wepTable[wl7] : null;
    const rawName = cleanText(t(ep?.gameName) || t(g.gameGroupName) || gid);
    const cleanName = rawName.replace(/^Severe\s+/, '');
    const domainRegionId = gemDomainTable[g.gemRandId] || '';
    return {
      id: gid,
      name: cleanName,
      domainRegionId,
      primSet: new Set(g.primAttrTermIds || []),
      secSet: new Set(g.secAttrTermIds || []),
      skillSet: new Set(g.skillTermIds || []),
    };
  });

// 1. Weapons (compile first so operators can validate recommendedWeaponIds)
const weapons = [];
for (const [wid, w] of Object.entries(wpns)) {
  if (w.isStoryWeapon) continue;
  const upCurve = wUp[w.levelTemplateId]?.list || [];
  const lv90Atk = upCurve.find((x) => x.weaponLv === 90)?.baseAtk ?? upCurve[upCurve.length - 1]?.baseAtk ?? 300;
  const lv80Atk = upCurve.find((x) => x.weaponLv === 80)?.baseAtk ?? Math.round(lv90Atk * 0.9);
  const lv1Atk = upCurve.find((x) => x.weaponLv === 1)?.baseAtk ?? Math.round(lv90Atk * 0.1);
  const btList = wBt[w.breakthroughTemplateId]?.list || [];
  const btLast = btList.slice(-1)?.[0];
  const bounds = btLast?.skillLevelBounds || [
    { lowerBound: 3, upperBound: 9 },
    { lowerBound: 3, upperBound: 9 },
    { lowerBound: 1, upperBound: 4 },
  ];
  const skillBoundsByBt = btList.map((entry) => ({
    lv: entry.breakthroughLv,
    lower: (entry.skillLevelBounds || []).map((b) => b.lowerBound ?? 0),
    upper: (entry.skillLevelBounds || []).map((b) => b.upperBound ?? 0),
  }));

  const parsedSkills = (w.weaponSkillList || []).map((sid, idx) => {
    const bundle = skills[sid]?.SkillPatchDataBundle || [];
    const pickLv = (lv) => {
      const entry = bundle.find((b) => b.level === lv) || bundle[Math.min(lv - 1, bundle.length - 1)] || bundle[0];
      return entry ? Object.fromEntries((entry.blackboard || []).map((x) => [x.key, round4(x.value)])) : {};
    };
    const bnd = bounds[idx] || { lowerBound: 1, upperBound: 4 };
    const lvNoEssence = bnd.lowerBound || 1;
    const lvP0Essence = bnd.upperBound || (idx < 2 ? 9 : 4);
    const lvP5Essence = Math.min(bundle.length, idx === 2 ? lvP0Essence + 5 : lvP0Essence);
    const sampleEntry = bundle.find((b) => b.level === lvP0Essence) || bundle[bundle.length - 1] || bundle[0];

    // Exact blackboards for weapon potential P0..P5 (skill 3 gains +1 level per potential!)
    const bbByPotEssence = [0, 1, 2, 3, 4, 5].map((p) =>
      pickLv(Math.min(bundle.length, idx === 2 ? lvP0Essence + p : lvP0Essence))
    );
    const bbByPotNoEssence = [0, 1, 2, 3, 4, 5].map((p) =>
      pickLv(Math.min(bundle.length, idx === 2 ? lvNoEssence + p : lvNoEssence))
    );
    // Exact Lv1..Lv9 blackboards from SkillPatchTable for non-linear partial Essence & BT scaling
    const maxLv = bundle.length || 9;
    const bbByLevel = [];
    for (let lv = 1; lv <= maxLv; lv++) {
      bbByLevel.push(pickLv(lv));
    }

    return {
      id: sid,
      name: t(sampleEntry?.skillName),
      tagId: sampleEntry?.tagId || '',
      desc: formatDesc(t(sampleEntry?.description), pickLv(lvP0Essence)),
      bbNoEssence: pickLv(lvNoEssence),
      bbP0Essence: pickLv(lvP0Essence),
      bbP5Essence: pickLv(lvP5Essence),
      bbByPotEssence,
      bbByPotNoEssence,
      bbByLevel,
    };
  });

  // Resolve Official Essence Pre-Engraving Terms, Shared Essence Weapons, and Farming Domains
  const tag0 = parsedSkills[0]?.tagId || '';
  const tag1 = parsedSkills[1]?.tagId || '';
  const tag2 = parsedSkills[2]?.tagId || '';
  const termId0 = gemTagId[tag0] || '';
  const termId1 = gemTagId[tag1] || '';
  const termId2 = tag2 ? gemTagId[tag2] || '' : '';
  const essenceKey = [tag0, tag1, tag2].filter(Boolean).join('+');

  const essenceTerms = {
    attr: cleanText(t(gemTable[termId0]?.tagName)),
    secondary: cleanText(t(gemTable[termId1]?.tagName)),
    skill: termId2 ? cleanText(t(gemTable[termId2]?.tagName)) : '',
    key: essenceKey,
  };

  const sharedEssenceWeaponIds = (gemKeyToWpn[essenceKey]?.list || []).filter(
    (otherId) => otherId !== wid && playableWeaponIds.has(otherId)
  );

  const essenceDomains = energyPointGroups
    .filter((epg) => {
      if (!termId0 || !termId1) return false;
      if (!epg.primSet.has(termId0) || !epg.secSet.has(termId1)) return false;
      if (termId2 && !epg.skillSet.has(termId2)) return false;
      return true;
    })
    .map((epg) => ({ id: epg.id, name: epg.name }));

  weapons.push({
    id: wid,
    name: t(items[wid]?.name) || t(w.engName) || wid,
    rarity: w.rarity,
    weaponType: WEAPON_TYPE_MAP[w.weaponType] || String(w.weaponType),
    baseAtkLv1: lv1Atk,
    baseAtkLv80: lv80Atk,
    baseAtkLv90: lv90Atk,
    skillBoundsByBt,
    essenceTerms,
    sharedEssenceWeaponIds,
    essenceDomains,
    skills: parsedSkills,
  });
}
weapons.sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name));

// 2. Operators
const operators = [];
for (const [id, c] of Object.entries(chars)) {
  if (id === 'chr_0002_endminm' || id === 'chr_9000_endmin') continue;
  const g = growth[id];

  // Find Lv 90 Break 4 stats (fallback to highest available <= 90)
  const lv90Entry =
    c.attributes.find((a) => {
      const lv = a.Attribute.attrs.find((x) => x.attrType === 0)?.attrValue;
      return lv === 90 && a.breakStage === 4;
    }) || c.attributes[c.attributes.length - 1];

  // Find Lv 80 Break 3 stats (fallback to any lv 80 entry or lv90Entry)
  const lv80Entry =
    c.attributes.find((a) => {
      const lv = a.Attribute.attrs.find((x) => x.attrType === 0)?.attrValue;
      return lv === 80 && a.breakStage === 3;
    }) ||
    c.attributes.find((a) => a.Attribute.attrs.find((x) => x.attrType === 0)?.attrValue === 80) ||
    lv90Entry;

  // Find Lv 1 base stats for exact linear Lv1..Lv90 interpolation
  const lv1Entry =
    c.attributes.find((a) => a.Attribute.attrs.find((x) => x.attrType === 0)?.attrValue === 1) ||
    c.attributes[0];

  const getAttrFrom = (entry, type) => entry.Attribute.attrs.find((x) => x.attrType === type)?.attrValue ?? 0;

  // Add attribute nodes from CharGrowthTable (nodeType === 3) separated by Break 3 (<=3) vs Break 4 (all)
  const bonusAttrsLv80 = { str: 0, agi: 0, int: 0, wil: 0 };
  const bonusAttrsLv90 = { str: 0, agi: 0, int: 0, wil: 0 };
  const promoAttrByStage = [
    { str: 0, agi: 0, int: 0, wil: 0 },
    { str: 0, agi: 0, int: 0, wil: 0 },
    { str: 0, agi: 0, int: 0, wil: 0 },
    { str: 0, agi: 0, int: 0, wil: 0 },
    { str: 0, agi: 0, int: 0, wil: 0 },
  ];
  if (g?.talentNodeMap) {
    for (const node of Object.values(g.talentNodeMap)) {
      const bs = node.attributeNodeInfo?.breakStage ?? 0;
      for (const mod of node.attributeNodeInfo?.attributeModifiers || []) {
        const key = ATTR_MAP[mod.attrType];
        if (key) {
          bonusAttrsLv90[key] += mod.attrValue;
          if (bs <= 3) bonusAttrsLv80[key] += mod.attrValue;
          for (let stage = Math.max(0, bs); stage <= 4; stage++) {
            promoAttrByStage[stage][key] += mod.attrValue;
          }
        }
      }
    }
  }

  // Extract skill groups (keep basic, battle, combo, ultimate with full bbLv9/bbLv12)
  const skillGroups = {};
  if (g?.skillGroupMap) {
    for (const sg of Object.values(g.skillGroupMap)) {
      const kind =
        sg.skillGroupType === 0
          ? 'basic'
          : sg.skillGroupType === 1
            ? 'battle'
            : sg.skillGroupType === 2
              ? 'ultimate'
              : sg.skillGroupType === 3
                ? 'combo'
                : null;
      if (!kind) continue;

      const subSkills = (sg.skillIdList || [])
        .map((sid) => {
          const bundle = skills[sid]?.SkillPatchDataBundle;
          if (!bundle || !bundle.length) return null;
          const lv9 = bundle[Math.min(8, bundle.length - 1)];
          const lv12 = bundle[bundle.length - 1];
          const toBb = (entry) =>
            Object.fromEntries((entry.blackboard || []).map((x) => [x.key, round4(x.value)]));
          return {
            id: sid,
            cd: round4(lv12.coolDown),
            cost: round4(lv12.costValue),
            costType: lv12.costType,
            bbLv9: toBb(lv9),
            bbLv12: toBb(lv12),
          };
        })
        .filter(Boolean);

      skillGroups[kind] = {
        name: t(sg.name),
        desc: cleanText(t(sg.desc)),
        skills: subSkills,
      };
    }
  }

  // Extract multi-level combat talents (Lv1..maxLevel) with exact blackboard values & descriptions
  const talentList = [];
  if (g?.talentNodeMap) {
    const byIdx = new Map();
    for (const node of Object.values(g.talentNodeMap)) {
      const pi = node.passiveSkillNodeInfo;
      if (!pi?.talentEffectId) continue;
      if (!byIdx.has(pi.index)) byIdx.set(pi.index, []);
      byIdx.get(pi.index).push(pi);
    }
    const extractTalentBb = (te) => {
      const bb = {};
      for (const d of te?.dataList || []) {
        for (const x of d.attachBuff?.blackboard || []) bb[x.key] = round4(x.value);
        for (const x of d.attachSkill?.blackboard || []) bb[x.key] = round4(x.value);
        if (d.skillBbModifier?.bbKey) bb[d.skillBbModifier.bbKey] = round4(d.skillBbModifier.floatValue);
      }
      return bb;
    };
    for (const [, group] of [...byIdx.entries()].sort((a, b) => a[0] - b[0])) {
      const sorted = [...group].sort((a, b) => a.level - b.level);
      const maxPi = sorted[sorted.length - 1];
      const tiers = sorted.map((pi) => {
        const te = talents[pi.talentEffectId];
        const bb = extractTalentBb(te);
        return {
          level: pi.level,
          breakStage: pi.breakStage ?? 0,
          desc: formatDesc(t(te?.desc), bb),
          bb,
        };
      });
      const maxTier = tiers[tiers.length - 1];
      talentList.push({
        id: maxPi.talentEffectId,
        name: t(maxPi.name),
        desc: maxTier.desc,
        bb: maxTier.bb,
        maxLevel: maxPi.level,
        tiers,
      });
    }
  }

  // Compute basic attack chain total multiplier (Lv9 & Lv12) & Final Strike SP/Stagger
  const basicSubs = (skillGroups.basic?.skills || []).filter(
    (s) => /attack\d/.test(s.id) && !s.id.includes('ult') && !s.id.includes('power') && !s.id.includes('plunging')
  );
  const seqMap = new Map();
  for (const s of basicSubs) {
    const m = s.id.match(/attack(\d+)/);
    if (m && !seqMap.has(m[1])) seqMap.set(m[1], s);
  }
  const basicSeqs = [...seqMap.entries()]
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([, s]) => s);

  const sumBasicMult = (bbKey) =>
    round4(
      basicSeqs.reduce((sum, s) => {
        const bb = s[bbKey];
        const mult =
          bb.display_atk_scale ?? bb.atk_scale_display ?? bb.atk_scale ?? (bb.atk_scale1 || 0) + (bb.atk_scale2 || 0);
        return sum + mult;
      }, 0)
    );

  const basicTotalMultLv12 = sumBasicMult('bbLv12');
  const basicTotalMultLv9 = sumBasicMult('bbLv9');
  const finalStrike = basicSeqs[basicSeqs.length - 1]?.bbLv12 || {};
  const finalStrikeSp = finalStrike.atb || 18;
  const finalStrikeStagger = finalStrike.poise || finalStrike.attack_poise || 17;

  // Extract P1..P5 potentials with resolved descriptions & exact blackboards
  const potentialList = [];
  for (const u of charPots[id]?.potentialUnlockBundle || []) {
    const te = talents[u.potentialEffectId];
    const bb = {};
    for (const d of te?.dataList || []) {
      for (const x of d.attachBuff?.blackboard || []) bb[x.key] = round4(x.value);
      for (const x of d.attachSkill?.blackboard || []) bb[x.key] = round4(x.value);
      if (d.skillBbModifier?.bbKey) bb[d.skillBbModifier.bbKey] = round4(d.skillBbModifier.floatValue);
      if (d.attrModifier?.attrType) bb[`attr_${d.attrModifier.attrType}`] = round4(d.attrModifier.attrValue);
      if (d.skillParamModifier?.paramValue) {
        bb[`param_t${d.skillParamModifier.paramType}_m${d.skillParamModifier.modifyType}`] = round4(
          d.skillParamModifier.paramValue
        );
      }
    }
    potentialList.push({
      level: u.level,
      name: t(u.name),
      desc: formatDesc(t(te?.desc), bb),
      bb,
    });
  }
  potentialList.sort((a, b) => a.level - b.level);

  // Official Recommended Weapons from CharWpnRecommendTable
  const recEntry = charWpnRec[id];
  const rawRecs = [
    ...(recEntry?.weaponIds1 || []),
    ...(recEntry?.weaponIds2 || []),
    ...(recEntry?.weaponIds3 || []),
  ];
  const recommendedWeaponIds = [...new Set(rawRecs)].filter((wid) => playableWeaponIds.has(wid));

  operators.push({
    id,
    name: t(c.name),
    rarity: c.rarity,
    element: ELEMENT_MAP[c.charTypeId] || c.charTypeId,
    profession: t(profs[c.profession]?.name) || String(c.profession),
    weaponType: WEAPON_TYPE_MAP[c.weaponType] || String(c.weaponType),
    mainAttr: ATTR_MAP[c.mainAttrType] || 'str',
    subAttr: ATTR_MAP[c.subAttrType] || 'agi',
    recommendedWeaponIds,
    statsLv1: {
      hp: Math.floor(getAttrFrom(lv1Entry, 1)),
      atk: Math.floor(getAttrFrom(lv1Entry, 2)),
      str: round4(getAttrFrom(lv1Entry, 39)),
      agi: round4(getAttrFrom(lv1Entry, 40)),
      int: round4(getAttrFrom(lv1Entry, 41)),
      wil: round4(getAttrFrom(lv1Entry, 42)),
      critRate: round4(getAttrFrom(lv1Entry, 9) || 0.05),
      critDmg: 0.5,
    },
    statsLv90Base: {
      hp: Math.floor(getAttrFrom(lv90Entry, 1)),
      atk: Math.floor(getAttrFrom(lv90Entry, 2)),
      str: round4(getAttrFrom(lv90Entry, 39)),
      agi: round4(getAttrFrom(lv90Entry, 40)),
      int: round4(getAttrFrom(lv90Entry, 41)),
      wil: round4(getAttrFrom(lv90Entry, 42)),
      critRate: round4(getAttrFrom(lv90Entry, 9) || 0.05),
      critDmg: 0.5,
    },
    promoAttrByStage,
    statsLv80: {
      hp: Math.floor(getAttrFrom(lv80Entry, 1)),
      atk: Math.floor(getAttrFrom(lv80Entry, 2)),
      str: Math.floor(getAttrFrom(lv80Entry, 39) + bonusAttrsLv80.str),
      agi: Math.floor(getAttrFrom(lv80Entry, 40) + bonusAttrsLv80.agi),
      int: Math.floor(getAttrFrom(lv80Entry, 41) + bonusAttrsLv80.int),
      wil: Math.floor(getAttrFrom(lv80Entry, 42) + bonusAttrsLv80.wil),
      critRate: round4(getAttrFrom(lv80Entry, 9) || 0.05),
      critDmg: 0.5,
    },
    statsLv90: {
      hp: Math.floor(getAttrFrom(lv90Entry, 1)),
      atk: Math.floor(getAttrFrom(lv90Entry, 2)),
      str: Math.floor(getAttrFrom(lv90Entry, 39) + bonusAttrsLv90.str),
      agi: Math.floor(getAttrFrom(lv90Entry, 40) + bonusAttrsLv90.agi),
      int: Math.floor(getAttrFrom(lv90Entry, 41) + bonusAttrsLv90.int),
      wil: Math.floor(getAttrFrom(lv90Entry, 42) + bonusAttrsLv90.wil),
      critRate: round4(getAttrFrom(lv90Entry, 9) || 0.05),
      critDmg: 0.5,
    },
    basicChain: {
      hits: basicSeqs.length,
      totalMult: basicTotalMultLv12,
      totalMultLv9: basicTotalMultLv9,
      finalStrikeSp,
      finalStrikeStagger,
      isArtsBasic:
        !['Physical'].includes(ELEMENT_MAP[c.charTypeId]) &&
        (skillGroups.basic?.desc || '').includes(`${ELEMENT_MAP[c.charTypeId]} DMG`),
    },
    skills: skillGroups,
    talents: talentList,
    potentials: potentialList,
  });
}
operators.sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name));

// 3. Gear Suits (T4 only — suits that have >= 3 T4 pieces)
const gearSuits = [];
const t4SuitIds = new Set();
for (const [sid, s] of Object.entries(suits)) {
  const t4Ids = s.equipList.filter((eid) => equips[eid]?.minWearLv >= 70);
  if (t4Ids.length < 3) continue;
  t4SuitIds.add(sid);
  const entry = s.list[0];
  const sk = skills[entry.skillID]?.SkillPatchDataBundle?.[0];
  const bb = Object.fromEntries((sk?.blackboard || []).map((x) => [x.key, round4(x.value)]));
  gearSuits.push({
    id: sid,
    name: t(entry.suitName),
    skillId: entry.skillID,
    desc: formatDesc(t(sk?.description), bb),
    bb,
  });
}
gearSuits.sort((a, b) => a.name.localeCompare(b.name));

// 4. Gold T4 Gear Pieces (minWearLv >= 70)
const gearPieces = [];
for (const [eid, e] of Object.entries(equips)) {
  if (e.minWearLv < 70) continue;
  const part = PART_MAP[e.partType];
  if (!part) continue;

  const parseMods = (artificeLv) => {
    const out = {};
    for (const m of e.displayAttrModifiers || []) {
      const val = artificeLv === 0 ? m.attrValue : (m.enhancedAttrValues?.[artificeLv - 1] ?? m.attrValue);
      const key = m.packAttrType || m.compositeAttr || `attr_${m.attrType}`;
      out[key] = round4((out[key] || 0) + val);
    }
    return out;
  };

  gearPieces.push({
    id: eid,
    name: t(items[eid]?.name) || eid,
    part,
    suitId: e.suitID || '',
    suitName: gearSuits.find((s) => s.id === e.suitID)?.name || '',
    def: e.displayBaseAttrModifier?.attrValue || 0,
    statsBase: parseMods(0),
    statsMax: parseMods(3),
  });
}
gearPieces.sort((a, b) => a.part.localeCompare(b.part) || a.suitName.localeCompare(b.suitName) || a.name.localeCompare(b.name));

let compiledAt = new Date().toISOString();
if (!process.argv.includes('--touch') && fs.existsSync(OUT_FILE)) {
  try {
    const prev = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8'));
    if (
      prev?.meta?.compiledAt &&
      JSON.stringify({
        operators: prev.operators,
        weapons: prev.weapons,
        gearSuits: prev.gearSuits,
        gearPieces: prev.gearPieces,
      }) ===
        JSON.stringify({
          operators,
          weapons,
          gearSuits,
          gearPieces,
        })
    ) {
      compiledAt = prev.meta.compiledAt;
    }
  } catch {
    // ignore corrupt previous output
  }
}

const compiled = {
  meta: {
    source: 'rmxlinux/EndfieldData',
    compiledAt,
    operatorCount: operators.length,
    weaponCount: weapons.length,
    gearSuitCount: gearSuits.length,
    gearPieceCount: gearPieces.length,
  },
  operators,
  weapons,
  gearSuits,
  gearPieces,
};

fs.writeFileSync(OUT_FILE, JSON.stringify(compiled, null, 2));
console.log('Compiled game-data.json:', compiled.meta);
console.log('Size:', Math.round(fs.statSync(OUT_FILE).size / 1024), 'KB');

// 5. Compile Enka Numeric ID Map (src/data/enka-id-map.json)
const enkaFiles = ['avatars.json', 'weapons.json', 'equips.json', 'gems.json'];
if (enkaFiles.every((f) => fs.existsSync(path.join(ENKA_RAW_DIR, f)))) {
  const loadEnka = (file) => JSON.parse(fs.readFileSync(path.join(ENKA_RAW_DIR, file), 'utf8'));
  const enkaAvatarsRaw = loadEnka('avatars.json');
  const enkaWeaponsRaw = loadEnka('weapons.json');
  const enkaEquipsRaw = loadEnka('equips.json');
  const enkaGemsRaw = loadEnka('gems.json');

  // Index EquipTable entries by ItemTable iconId to disambiguate variants sharing an icon
  const equipsByIconId = new Map();
  for (const [eid, e] of Object.entries(equips)) {
    const iconId = items[eid]?.iconId || eid;
    if (!equipsByIconId.has(iconId)) equipsByIconId.set(iconId, []);
    equipsByIconId.get(iconId).push([eid, e]);
  }

  const avatarsMap = {};
  for (const [numId, entry] of Object.entries(enkaAvatarsRaw)) {
    if (entry?.StrId) {
      avatarsMap[numId] = entry.StrId;
    }
  }

  // Index WeaponBasicTable entries by ItemTable iconId (handles swapped icons like Detonation Unit / Chivalric Virtues)
  const weaponsByIconId = new Map();
  for (const [wid, w] of Object.entries(wpns)) {
    if (w.isStoryWeapon) continue;
    const iconId = items[wid]?.iconId || wid;
    if (!weaponsByIconId.has(iconId)) weaponsByIconId.set(iconId, []);
    weaponsByIconId.get(iconId).push([wid, w]);
  }

  const weaponsMap = {};
  for (const [numId, entry] of Object.entries(enkaWeaponsRaw)) {
    if (!entry?.Icon) continue;
    const iconBase = path.basename(entry.Icon, '.png');
    const cands = weaponsByIconId.get(iconBase);
    let resolvedId = iconBase;
    if (cands && cands.length === 1) {
      resolvedId = cands[0][0];
    } else if (cands && cands.length > 1) {
      const exact = cands.find(
        ([, w]) =>
          (!entry.LevelTemplateId || w.levelTemplateId === entry.LevelTemplateId) &&
          (!entry.BreakthroughTemplateId || w.breakthroughTemplateId === entry.BreakthroughTemplateId)
      );
      if (exact) resolvedId = exact[0];
    }
    weaponsMap[numId] = resolvedId;
  }

  const equipsMap = {};
  for (const [numId, entry] of Object.entries(enkaEquipsRaw?.Items || {})) {
    if (!entry?.Icon) continue;
    const iconBase = path.basename(entry.Icon, '.png');
    const sharedCandidates = equipsByIconId.get(iconBase);
    let resolvedId = iconBase;
    if (sharedCandidates && sharedCandidates.length === 1) {
      // Handles rotated/non-matching icon filenames (e.g. Frontiers Armor T1/T2/T3)
      resolvedId = sharedCandidates[0][0];
    } else if (sharedCandidates && sharedCandidates.length > 1 && Array.isArray(entry.AttrModifiers)) {
      const enkaNonDef = entry.AttrModifiers.filter((m) => m.AttrType !== 3);
      const exact = sharedCandidates.find(([, eqEntry]) => {
        if (entry.SuitId && eqEntry.suitID && entry.SuitId !== eqEntry.suitID) return false;
        const tblMods = eqEntry.displayAttrModifiers || [];
        if (tblMods.length !== enkaNonDef.length) return false;
        return enkaNonDef.every((em) =>
          tblMods.some(
            (tm) =>
              (tm.attrType === em.AttrType || (tm.attrType === 0 && em.AttrType >= 10000)) &&
              Math.abs((tm.attrValue ?? 0) - (em.Values?.[0] ?? 0)) < 1e-4
          )
        );
      });
      if (exact) resolvedId = exact[0];
    }
    equipsMap[numId] = resolvedId;
  }

  const gemTermsMap = {};
  for (const [numId, entry] of Object.entries(enkaGemsRaw?.TermNums || {})) {
    if (entry?.TagId !== undefined && entry?.TermType !== undefined) {
      gemTermsMap[numId] = {
        termType: entry.TermType,
        tagId: entry.TagId,
      };
    }
  }

  const enkaIdMap = {
    avatars: avatarsMap,
    weapons: weaponsMap,
    equips: equipsMap,
    gemTerms: gemTermsMap,
  };

  fs.writeFileSync(ENKA_OUT_FILE, JSON.stringify(enkaIdMap, null, 2) + '\n');
  console.log('Compiled enka-id-map.json:', {
    avatars: Object.keys(avatarsMap).length,
    weapons: Object.keys(weaponsMap).length,
    equips: Object.keys(equipsMap).length,
    gemTerms: Object.keys(gemTermsMap).length,
  });
} else {
  console.warn('Skipped enka-id-map.json (raw-data/enka/*.json missing; run npm run fetch:data)');
}

// 6. Compile OMV Dijiang Ship Base & Regional Outpost Liaison Data (src/data/base-data.json)
const baseRequiredFiles = [
  'SpaceshipConst.json',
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
  'CharacterTagTable.json',
  'TagDataTable.json',
];

if (baseRequiredFiles.every((f) => fs.existsSync(path.join(RAW_DIR, f)))) {
  const spConst = loadSafe('SpaceshipConst.json');
  const spCtrlLv = loadSafe('SpaceshipControlCenterLvTable.json');
  const spMfgLv = loadSafe('SpaceshipManufacturingStationLvTable.json');
  const spGrowLv = loadSafe('SpaceshipGrowCabinLvTable.json');
  const spGuestLv = loadSafe('SpaceshipGuestRoomClueLvTable.json');
  const spCharSkills = loadSafe('SpaceshipCharSkillTable.json');
  const spSkills = loadSafe('SpaceshipSkillTable.json');
  const spClues = loadSafe('SpaceshipClueDataTable.json');
  const stmBasic = loadSafe('SettlementBasicDataTable.json');
  const stmTags = loadSafe('SettlementTagTable.json');
  const domainsTbl = loadSafe('DomainDataTable.json');
  const charTagTbl = loadSafe('CharacterTagTable.json');
  const tagDataTbl = loadSafe('TagDataTable.json');

  const ROOM_TYPE_MAP = {
    0: 'control_nexus',
    1: 'mfg',
    2: 'growth',
    5: 'reception',
  };

  const resolveTagName = (tagId) => {
    const row = tagDataTbl[tagId];
    return row ? cleanText(t(row.tagName ?? row.name)) || tagId : tagId;
  };

  const classifyEffect = (roomTypeNum, effectType, params) => {
    const p0 = Number(params?.[0]?.valueFloatList?.[0] ?? params?.[0]?.valueStringList?.[0] ?? 0);
    const p1 = String(params?.[1]?.valueIntList?.[0] ?? params?.[1]?.valueStringList?.[0] ?? '');
    if (roomTypeNum === 0 && effectType === 0) {
      return { effectKind: 'mood_regen', value: round4(p0) };
    }
    if ((roomTypeNum === 1 || roomTypeNum === 2 || roomTypeNum === 5) && effectType === 1) {
      return { effectKind: 'mood_drop', value: round4(p0) };
    }
    if (roomTypeNum === 1 && effectType === 7) {
      return {
        effectKind: p1 === '2' ? 'mfg_wpn_exp' : 'mfg_op_exp',
        value: round4(p0),
      };
    }
    if (roomTypeNum === 2 && effectType === 3) {
      const kind = p1 === '1' ? 'grow_fungi' : p1 === '2' ? 'grow_plants' : 'grow_minerals';
      return { effectKind: kind, value: round4(p0) };
    }
    if (roomTypeNum === 5 && effectType === 4) {
      return { effectKind: 'clue_speed', value: round4(p0) };
    }
    if (roomTypeNum === 5 && effectType === 6) {
      const clueIdx = Math.round(Number(params?.[0]?.valueIntList?.[0] ?? params?.[0]?.valueStringList?.[0] ?? 1));
      const rateTier = Math.round(Number(p1 || 1));
      const rateList = spConst.collectClueXRateIncreaseList || [0.1, 0.15];
      const bonus = round4(rateList[Math.max(0, rateTier - 1)] ?? 0.1);
      return {
        effectKind: 'clue_rate_up',
        value: bonus,
        clueIndex: clueIdx,
        clueRateTier: rateTier,
      };
    }
    return { effectKind: 'unknown', value: round4(p0) };
  };

  // Map CharGrowthTable nodeType === 5 (factorySkillNodeInfo) to breakStage & gold cost
  const facNodeMeta = new Map();
  for (const [cid, cg] of Object.entries(growth)) {
    for (const node of Object.values(cg.talentNodeMap || {})) {
      if (node.nodeType === 5 && node.factorySkillNodeInfo) {
        const info = node.factorySkillNodeInfo;
        const goldEntry = (node.requiredItem || []).find((r) => r.id === 'item_gold');
        facNodeMeta.set(`${cid}:${info.index}:${info.level}`, {
          breakStage: info.breakStage ?? 1,
          goldCost: goldEntry?.count ?? 0,
        });
      }
    }
  }

  const operatorShipSkills = {};
  for (const op of operators) {
    const entry = spCharSkills[op.id];
    if (!entry || !Array.isArray(entry.skillList)) continue;
    const bySlot = new Map();
    for (const item of entry.skillList) {
      const s = spSkills[item.skillId];
      if (!s) continue;
      const roomType = ROOM_TYPE_MAP[s.roomType];
      if (!roomType) continue;
      const eff = classifyEffect(s.roomType, s.effectType, s.parameters);
      const slotIdx = item.skillIndex ?? 0;
      const lv = s.level ?? 1;
      const nodeMeta = facNodeMeta.get(`${op.id}:${slotIdx}:${lv}`) || {
        breakStage: slotIdx === 0 ? (lv === 1 ? 1 : 3) : (lv === 1 ? 2 : 4),
        goldCost: 0,
      };
      if (!bySlot.has(slotIdx)) bySlot.set(slotIdx, []);
      bySlot.get(slotIdx).push({
        skillId: s.id,
        level: lv,
        postfix: s.skillNamePostfix || '',
        roomType,
        effectKind: eff.effectKind,
        value: eff.value,
        ...(eff.clueIndex !== undefined ? { clueIndex: eff.clueIndex, clueRateTier: eff.clueRateTier } : {}),
        breakStage: nodeMeta.breakStage,
        goldCost: nodeMeta.goldCost,
        name: cleanText(t(s.name)) || s.id,
        desc: cleanText(t(s.desc)),
      });
    }
    const slots = [...bySlot.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([slotIndex, tiers]) => ({
        slotIndex,
        tiers: tiers.sort((a, b) => a.level - b.level),
      }));
    if (slots.length > 0) {
      operatorShipSkills[op.id] = slots;
    }
  }

  const clues = Object.values(spClues)
    .map((c) => {
      const idx = Number(String(c.id || '').replace(/\D+/g, '')) || 0;
      const rawName = cleanText(t(c.name));
      return {
        index: idx,
        id: c.id,
        name: rawName.replace(/^Clue:\s*/i, ''),
        fullName: rawName,
        color: c.color || 'f5c542',
      };
    })
    .filter((c) => c.index >= 1 && c.index <= 7)
    .sort((a, b) => a.index - b.index);

  const outposts = Object.values(stmBasic)
    .map((s) => {
      const dom = domainsTbl[s.domainId];
      const region = cleanText(t(dom?.domainName ?? dom?.name)) || s.domainId;
      const slots = (s.wantTagIdGroup || [])
        .map((tid) => {
          const st = stmTags[tid];
          if (!st) return null;
          return {
            id: tid,
            name: cleanText(t(st.settlementTagName ?? st.name)) || tid,
            desc: cleanText(t(st.desc)),
            requiredTags: (st.enhanceCharTagId || []).map((cid) => ({
              id: cid,
              name: resolveTagName(cid),
            })),
            expBonus: st.enhanceExpProfitRate ?? 0,
            profitBonus: st.enhanceMoneyProfitRate ?? 0,
            speedBonus: st.enhanceMoneyProduceSpeedRate ?? 0,
          };
        })
        .filter(Boolean);
      return {
        id: s.settlementId,
        name: cleanText(t(s.settlementName ?? s.name)) || s.settlementId,
        domainId: s.domainId,
        region,
        color: s.settlementColor || '07a7a7',
        slots,
      };
    })
    .sort((a, b) => a.domainId.localeCompare(b.domainId) || a.id.localeCompare(b.id));

  const operatorTags = {};
  for (const op of operators) {
    const ct = charTagTbl[op.id];
    if (!ct) continue;
    const tags = [];
    if (ct.blocTagId && !ct.blocTagId.endsWith('_secret')) {
      tags.push({ id: ct.blocTagId, name: resolveTagName(ct.blocTagId), category: 'faction' });
    }
    for (const hid of ct.hobbyTagIds || []) {
      if (!hid.endsWith('_secret')) {
        tags.push({ id: hid, name: resolveTagName(hid), category: 'hobby' });
      }
    }
    for (const eid of ct.expertTagIds || []) {
      if (!eid.endsWith('_secret')) {
        tags.push({ id: eid, name: resolveTagName(eid), category: 'expertise' });
      }
    }
    operatorTags[op.id] = tags;
  }

  const baseData = {
    constants: {
      maxMood: spConst.maxPhysicalStrength ?? 10000,
      baseMoodDropPerMin: spConst.basePhysicalStrengthCostRate ?? 12,
      baseMoodRegenPerMin: spConst.basePhysicalStrengthRecoveryRate ?? 20,
      baseMfgRate: spConst.defaultManufacturingStationProduceRate ?? 100,
      opMfgRateBonus: spConst.baseManufacturingStationProduceRate ?? 40,
      baseGrowRate: spConst.defaultGrowCabinProduceRate ?? 100,
      opGrowRateBonus: spConst.baseGrowCabinProduceRate ?? 40,
      baseClueRate: spConst.defaultGuestRoomClueCollectProduceRate ?? 0,
      opClueRateBonus: spConst.spaceshipGuestRoomCharAddPointIncrease ?? 40,
      clueRateUpBonus: (spConst.collectClueXRateIncreaseList || [0.1, 0.15]).map(round4),
    },
    roomSlots: {
      control_nexus: Object.keys(spCtrlLv)
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => spCtrlLv[k].stationMaxCount ?? 1),
      mfg: Object.keys(spMfgLv)
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => spMfgLv[k].stationMaxCount ?? 1),
      growth: Object.keys(spGrowLv)
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => spGrowLv[k].stationMaxCount ?? 1),
      reception: Object.keys(spGuestLv)
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => spGuestLv[k].stationMaxCount ?? 1),
    },
    clues,
    operatorShipSkills,
    outposts,
    operatorTags,
  };

  fs.writeFileSync(BASE_OUT_FILE, JSON.stringify(baseData, null, 2) + '\n');
  console.log('Compiled base-data.json:', {
    shipSkillOperators: Object.keys(operatorShipSkills).length,
    clues: clues.length,
    outposts: outposts.length,
    taggedOperators: Object.keys(operatorTags).length,
    sizeKB: Math.round(fs.statSync(BASE_OUT_FILE).size / 1024),
  });
} else {
  console.warn('Skipped base-data.json (Spaceship/Settlement raw tables missing; run npm run fetch:data)');
}

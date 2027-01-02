import rawEnkaIdMap from '../data/enka-id-map.json';
import {
  GAME_DATA,
  OPERATORS_BY_ID,
  PIECES_BY_ID,
  WEAPONS_BY_ID,
} from '../engine/optimizer';
import type {
  AccountSyncProfile,
  BaselineSquad,
  CustomGearOverride,
  GearPieceRaw,
  GearSlotKey,
  OperatorInvestment,
  OperatorRaw,
  OperatorSkillLevels,
  WeaponRaw,
} from '../types';

export interface EnkaIdMap {
  avatars: Record<string, string>;
  weapons: Record<string, string>;
  equips: Record<string, string>;
  gemTerms: Record<string, { termType: number; tagId: string }>;
}

export type SyncMergeMode = 'merge' | 'replace';

export interface RosterSyncSnapshot {
  ownedOperators: string[];
  ownedWeapons: string[];
  operatorPotentials: Record<string, number>;
  weaponPotentials: Record<string, number>;
  weaponCopies: Record<string, number>;
  weaponCopyPotentials?: Record<string, number[]>;
  operatorInvestments: Record<string, OperatorInvestment>;
}

const enkaIdMap: EnkaIdMap = {
  avatars: (rawEnkaIdMap as Partial<EnkaIdMap>)?.avatars ?? {},
  weapons: (rawEnkaIdMap as Partial<EnkaIdMap>)?.weapons ?? {},
  equips: (rawEnkaIdMap as Partial<EnkaIdMap>)?.equips ?? {},
  gemTerms: (rawEnkaIdMap as Partial<EnkaIdMap>)?.gemTerms ?? {},
};

// Case-insensitive lookup indexes + Endministrator gender ID normalization
const ENDMIN_ALIASES = new Set([
  'chr_0002_endminm',
  'chr_0003_endminf',
  'chr_9000_endmin',
]);

const OP_BY_LOWER_ID = new Map<string, OperatorRaw>(
  GAME_DATA.operators.map((o) => [o.id.toLowerCase(), o])
);
const OP_BY_LOWER_NAME = new Map<string, OperatorRaw>(
  GAME_DATA.operators.map((o) => [o.name.trim().toLowerCase(), o])
);

const WPN_BY_LOWER_ID = new Map<string, WeaponRaw>(
  GAME_DATA.weapons.map((w) => [w.id.toLowerCase(), w])
);
const WPN_BY_LOWER_NAME = new Map<string, WeaponRaw>(
  GAME_DATA.weapons.map((w) => [w.name.trim().toLowerCase(), w])
);

const PIECE_BY_LOWER_ID = new Map<string, GearPieceRaw>(
  GAME_DATA.gearPieces.map((p) => [p.id.toLowerCase(), p])
);
const PIECE_BY_LOWER_NAME = new Map<string, GearPieceRaw>(
  GAME_DATA.gearPieces.map((p) => [p.name.trim().toLowerCase(), p])
);

const BASELINE_F2P_WEAPON_IDS = GAME_DATA.weapons
  .filter((w) => w.rarity <= 5)
  .map((w) => w.id);

function asRecord(val: unknown): Record<string, unknown> | null {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return null;
}

function clampInt(val: unknown, min: number, max: number, fallback = min): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function toOptionalPositiveInt(val: unknown): number | undefined {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.floor(n);
}

function toOptionalNonNegInt(val: unknown): number | undefined {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.floor(n);
}

function defaultSkillLevelForOpLevel(level: number): number {
  if (level >= 81) return 12;
  if (level >= 60) return 9;
  return Math.max(1, Math.min(9, Math.floor(level / 10) + 1));
}

function resolveOperator(idOrName: unknown): OperatorRaw | undefined {
  if (idOrName === null || idOrName === undefined) return undefined;
  const raw = String(idOrName).trim();
  if (!raw) return undefined;

  // Numeric Enka templateId check
  const mappedFromEnka = enkaIdMap.avatars[raw];
  const candidateId = (mappedFromEnka ?? raw).trim();
  const lower = candidateId.toLowerCase();

  if (ENDMIN_ALIASES.has(lower)) {
    const endmin = OPERATORS_BY_ID.get('chr_0003_endminf') ?? OP_BY_LOWER_NAME.get('endministrator');
    if (endmin) return endmin;
  }

  return (
    OPERATORS_BY_ID.get(candidateId) ??
    OP_BY_LOWER_ID.get(lower) ??
    OP_BY_LOWER_NAME.get(lower)
  );
}

function resolveWeapon(idOrName: unknown): WeaponRaw | undefined {
  if (idOrName === null || idOrName === undefined) return undefined;
  const raw = String(idOrName).trim();
  if (!raw) return undefined;

  const mappedFromEnka = enkaIdMap.weapons[raw];
  const candidate = (mappedFromEnka ?? raw).trim();
  const lower = candidate.toLowerCase();

  return (
    WEAPONS_BY_ID.get(candidate) ??
    WPN_BY_LOWER_ID.get(lower) ??
    WPN_BY_LOWER_NAME.get(lower)
  );
}

function resolveGearPiece(idOrName: unknown): GearPieceRaw | undefined {
  if (idOrName === null || idOrName === undefined) return undefined;
  const raw = String(idOrName).trim();
  if (!raw) return undefined;

  const mappedFromEnka = enkaIdMap.equips[raw];
  const candidate = (mappedFromEnka ?? raw).trim();
  const lower = candidate.toLowerCase();

  return (
    PIECES_BY_ID.get(candidate) ??
    PIECE_BY_LOWER_ID.get(lower) ??
    PIECE_BY_LOWER_NAME.get(lower)
  );
}

function classifySkillSlot(rawTag: unknown): keyof OperatorSkillLevels | null {
  if (typeof rawTag !== 'string' || !rawTag.trim()) return null;
  const s = rawTag.trim().toLowerCase();

  if (
    s.endsWith('ultimateskill') ||
    s.endsWith('ultimate_skill') ||
    s === 'ultimate' ||
    s === 'ult' ||
    s.includes('ultimate')
  ) {
    return 'ultimate';
  }
  if (
    s.endsWith('comboskill') ||
    s.endsWith('combo_skill') ||
    s === 'combo' ||
    s.includes('combo') ||
    s.includes('chain')
  ) {
    return 'combo';
  }
  if (
    s.endsWith('normalskill') ||
    s.endsWith('normal_skill') ||
    s === 'battle' ||
    s === 'battleskill' ||
    s === 'active' ||
    s === 'tactic' ||
    s.includes('normalskill') ||
    s.includes('normal_skill')
  ) {
    return 'battle';
  }
  if (
    s.endsWith('normalattack') ||
    s.endsWith('normal_attack') ||
    s === 'basic' ||
    s === 'basicattack' ||
    s === 'normal_atk' ||
    s.includes('normalattack') ||
    s.includes('normal_attack') ||
    /_attack\d*$/.test(s)
  ) {
    return 'basic';
  }
  return null;
}

function extractOperatorIdFromSkillInfo(skillInfoRaw: unknown): OperatorRaw | undefined {
  const skillObj = asRecord(skillInfoRaw);
  if (!skillObj) return undefined;

  // Priority: `c.skillInfo.normalSkill.replace(/_NormalSkill$/, '')`
  const directNormal = skillObj.normalSkill ?? skillObj.NormalSkill;
  if (typeof directNormal === 'string') {
    const stripped = directNormal.replace(/_NormalSkill$/i, '');
    const op = resolveOperator(stripped);
    if (op) return op;
  } else {
    const normalRec = asRecord(directNormal);
    const idStr = normalRec?.id ?? normalRec?.skillId ?? normalRec?.skillGroupId;
    if (typeof idStr === 'string') {
      const op = resolveOperator(idStr.replace(/_NormalSkill$/i, ''));
      if (op) return op;
    }
  }

  // Fallback: inspect keys & string values for `<chr_id>_(NormalAttack|NormalSkill|ComboSkill|UltimateSkill)`
  const skillSuffixRe = /^(chr_[a-z0-9_]+)_(?:NormalAttack|NormalSkill|ComboSkill|UltimateSkill)$/i;
  for (const [k, v] of Object.entries(skillObj)) {
    const keyMatch = k.match(skillSuffixRe);
    if (keyMatch) {
      const op = resolveOperator(keyMatch[1]);
      if (op) return op;
    }
    if (typeof v === 'string') {
      const valMatch = v.match(skillSuffixRe);
      if (valMatch) {
        const op = resolveOperator(valMatch[1]);
        if (op) return op;
      }
    } else {
      const rec = asRecord(v);
      const nestedId = rec?.id ?? rec?.skillId ?? rec?.skillGroupId;
      if (typeof nestedId === 'string') {
        const nestedMatch = nestedId.match(skillSuffixRe);
        if (nestedMatch) {
          const op = resolveOperator(nestedMatch[1]);
          if (op) return op;
        }
      }
    }
  }
  return undefined;
}

function extractEnkaSkillLevels(
  charObj: Record<string, unknown>,
  fallbackLevel: number
): OperatorSkillLevels {
  const result: OperatorSkillLevels = {
    basic: fallbackLevel,
    battle: fallbackLevel,
    combo: fallbackLevel,
    ultimate: fallbackLevel,
  };
  const found: Partial<Record<keyof OperatorSkillLevels, number>> = {};

  const skillInfo = asRecord(charObj.skillInfo);

  // Collect any level lookup dictionaries `{ [skillGroupId]: number | { level } }`
  const levelLookup = new Map<string, number>();
  const candidateMaps = [
    skillInfo?.levelInfo,
    skillInfo?.skillGroupLevel,
    skillInfo?.skillLevelMap,
    skillInfo?.levels,
    skillInfo?.levelMap,
    charObj.skillGroupLevel,
    charObj.skillLevelMap,
    charObj.skillLevels,
    skillInfo,
  ];

  for (const mapCandidate of candidateMaps) {
    if (Array.isArray(mapCandidate)) {
      for (const item of mapCandidate) {
        const rec = asRecord(item);
        if (!rec) continue;
        const idKey = String(rec.id ?? rec.skillId ?? rec.skillGroupId ?? rec.type ?? '');
        const rawLv =
          rec.skillLevel ?? rec.skillEnhancedLevel ?? rec.level ?? rec.lv ?? rec.rank ?? rec.value;
        const numLv = typeof rawLv === 'number' ? rawLv : Number(rawLv);
        if (Number.isFinite(numLv) && numLv >= 1) {
          if (idKey) levelLookup.set(idKey, clampInt(numLv, 1, 12));
          const slot = classifySkillSlot(idKey);
          if (slot && found[slot] === undefined) {
            found[slot] = clampInt(numLv, 1, 12);
          }
        }
      }
      continue;
    }

    const rec = asRecord(mapCandidate);
    if (!rec) continue;
    for (const [k, v] of Object.entries(rec)) {
      let numericLv: number | undefined;
      if (typeof v === 'number' && Number.isFinite(v)) {
        numericLv = v;
      } else {
        const vRec = asRecord(v);
        const inner = vRec?.level ?? vRec?.lv ?? vRec?.rank ?? vRec?.value;
        const parsed = typeof inner === 'number' ? inner : Number(inner);
        if (Number.isFinite(parsed) && parsed >= 1) {
          numericLv = parsed;
        }
      }

      if (numericLv !== undefined && numericLv >= 1) {
        const clamped = clampInt(numericLv, 1, 12);
        levelLookup.set(k, clamped);
        const slot = classifySkillSlot(k);
        if (slot && found[slot] === undefined) {
          found[slot] = clamped;
        }
      }
    }
  }

  // Check named pointers on `skillInfo` (e.g. `skillInfo.normalSkill = "chr_0004_pelica_NormalSkill"`)
  if (skillInfo) {
    const namedPairs: Array<[keyof OperatorSkillLevels, string[]]> = [
      ['basic', ['normalAttack', 'NormalAttack', 'basic']],
      ['battle', ['normalSkill', 'NormalSkill', 'battle']],
      ['combo', ['comboSkill', 'ComboSkill', 'combo']],
      ['ultimate', ['ultimateSkill', 'UltimateSkill', 'ultimate']],
    ];

    for (const [slot, propNames] of namedPairs) {
      if (found[slot] !== undefined) continue;
      for (const prop of propNames) {
        const val = skillInfo[prop];
        if (typeof val === 'number' && Number.isFinite(val) && val >= 1) {
          found[slot] = clampInt(val, 1, 12);
          break;
        }
        if (typeof val === 'string' && levelLookup.has(val)) {
          found[slot] = levelLookup.get(val)!;
          break;
        }
        const vRec = asRecord(val);
        if (vRec) {
          const directLv = vRec.level ?? vRec.lv ?? vRec.rank;
          const n = typeof directLv === 'number' ? directLv : Number(directLv);
          if (Number.isFinite(n) && n >= 1) {
            found[slot] = clampInt(n, 1, 12);
            break;
          }
          const refId = String(vRec.id ?? vRec.skillId ?? vRec.skillGroupId ?? '');
          if (refId && levelLookup.has(refId)) {
            found[slot] = levelLookup.get(refId)!;
            break;
          }
        }
        // Sibling `<prop>Lv` / `<prop>Level`
        const sibLv = skillInfo[`${prop}Lv`] ?? skillInfo[`${prop}Level`];
        const sibNum = typeof sibLv === 'number' ? sibLv : Number(sibLv);
        if (Number.isFinite(sibNum) && sibNum >= 1) {
          found[slot] = clampInt(sibNum, 1, 12);
          break;
        }
      }
    }
  }

  return {
    basic: found.basic ?? result.basic,
    battle: found.battle ?? result.battle,
    combo: found.combo ?? result.combo,
    ultimate: found.ultimate ?? result.ultimate,
  };
}

function extractEnkaEssenceRanks(
  gemRaw: unknown
): [number, number, number] | undefined {
  const gem = asRecord(gemRaw);
  if (!gem) return undefined;

  const rawTerms = gem.terms ?? gem.termList ?? gem.termMap;
  if (!rawTerms) return undefined;

  const byTermType: Record<number, number> = {};
  const positional: number[] = [];

  if (Array.isArray(rawTerms)) {
    for (const entry of rawTerms) {
      if (typeof entry === 'number') {
        positional.push(clampInt(entry, 0, 9, 0));
        continue;
      }
      const rec = asRecord(entry);
      if (!rec) continue;
      const termId = rec.termNumId ?? rec.termId ?? rec.id ?? rec.termNum ?? rec.key;
      const costVal = rec.cost ?? rec.level ?? rec.lv ?? rec.rank ?? rec.value ?? 0;
      const rank = clampInt(costVal, 0, 9, 0);
      const explicitType =
        typeof rec.termType === 'number'
          ? rec.termType
          : termId !== undefined
            ? enkaIdMap.gemTerms[String(termId)]?.termType
            : undefined;
      if (explicitType === 1 || explicitType === 2 || explicitType === 3) {
        byTermType[explicitType] = Math.max(byTermType[explicitType] ?? 0, rank);
      } else {
        positional.push(rank);
      }
    }
  } else {
    const rec = asRecord(rawTerms);
    if (rec) {
      for (const [termKey, val] of Object.entries(rec)) {
        const vRec = asRecord(val);
        const costVal =
          vRec !== null
            ? (vRec.cost ?? vRec.level ?? vRec.lv ?? vRec.rank ?? vRec.value ?? 0)
            : val;
        const rank = clampInt(costVal, 0, 9, 0);
        const termMeta = enkaIdMap.gemTerms[String(termKey)];
        const tType =
          typeof vRec?.termType === 'number' ? vRec.termType : termMeta?.termType;
        if (tType === 1 || tType === 2 || tType === 3) {
          byTermType[tType] = Math.max(byTermType[tType] ?? 0, rank);
        } else {
          positional.push(rank);
        }
      }
    }
  }

  const r1 = byTermType[1] ?? positional[0] ?? 0;
  const r2 = byTermType[2] ?? positional[1] ?? 0;
  const r3 = byTermType[3] ?? positional[2] ?? 0;

  if (r1 <= 0 && r2 <= 0 && r3 <= 0) return undefined;
  return [r1, r2, r3];
}

function computeEnhanceArtificeRank(enhanceRaw: unknown): number {
  if (enhanceRaw === null || enhanceRaw === undefined) return 0;
  if (typeof enhanceRaw === 'number' && Number.isFinite(enhanceRaw)) {
    return Math.min(3, Math.max(0, Math.round(enhanceRaw * 100) / 100));
  }

  const values: number[] = [];
  if (Array.isArray(enhanceRaw)) {
    for (const item of enhanceRaw) {
      if (typeof item === 'number' && Number.isFinite(item)) {
        values.push(Math.min(3, Math.max(0, item)));
      } else {
        const rec = asRecord(item);
        const v = rec?.level ?? rec?.lv ?? rec?.rank ?? rec?.value;
        const n = typeof v === 'number' ? v : Number(v);
        if (Number.isFinite(n)) {
          values.push(Math.min(3, Math.max(0, n)));
        }
      }
    }
  } else {
    const rec = asRecord(enhanceRaw);
    if (rec) {
      for (const val of Object.values(rec)) {
        const n = typeof val === 'number' ? val : Number(val);
        if (Number.isFinite(n)) {
          values.push(Math.min(3, Math.max(0, n)));
        }
      }
    }
  }

  if (values.length === 0) return 0;
  const avg = values.reduce((sum, v) => sum + v, 0) / values.length;
  return Math.min(3, Math.max(0, Math.round(avg * 100) / 100));
}

function assignVerifiedGearSlot(
  piece: GearPieceRaw | undefined,
  rawSlotKey: number | undefined,
  equippedGear: CustomGearOverride
): GearSlotKey | null {
  if (piece) {
    if (piece.part === 'body') {
      equippedGear.bodyId = piece.id;
      return 'body';
    }
    if (piece.part === 'gloves') {
      equippedGear.glovesId = piece.id;
      return 'gloves';
    }
    // `piece.part === 'kit'`
    if (rawSlotKey === 2 && !equippedGear.kit1Id) {
      equippedGear.kit1Id = piece.id;
      return 'kit1';
    }
    if (rawSlotKey === 3 && !equippedGear.kit2Id) {
      equippedGear.kit2Id = piece.id;
      return 'kit2';
    }
    if (!equippedGear.kit1Id) {
      equippedGear.kit1Id = piece.id;
      return 'kit1';
    }
    equippedGear.kit2Id = piece.id;
    return 'kit2';
  }

  // Fallback slot classification for non-T4 gear so artifice slot stays 0
  if (rawSlotKey === 0) return 'body';
  if (rawSlotKey === 1) return 'gloves';
  if (rawSlotKey === 2) return 'kit1';
  if (rawSlotKey === 3) return 'kit2';
  return null;
}

function extractEnkaEquips(charObj: Record<string, unknown>): {
  equippedGear: CustomGearOverride;
  gearArtificeBySlot: Partial<Record<GearSlotKey, number>>;
} {
  const equippedGear: CustomGearOverride = {};
  const gearArtificeBySlot: Partial<Record<GearSlotKey, number>> = {
    body: 0,
    gloves: 0,
    kit1: 0,
    kit2: 0,
  };

  const rawEquips =
    charObj.equip ?? charObj.equips ?? charObj.equipList ?? charObj.equipMap ?? charObj.equipment;

  const normalizedEntries: Array<{
    slotKey?: number;
    data: Record<string, unknown>;
  }> = [];

  if (Array.isArray(rawEquips)) {
    rawEquips.forEach((item, idx) => {
      const rec = asRecord(item);
      if (!rec) return;
      const rawKey = rec.key ?? rec.slot ?? rec.pos ?? rec.index;
      const parsedKey =
        rawKey !== undefined && Number.isFinite(Number(rawKey))
          ? Number(rawKey)
          : idx <= 3
            ? idx
            : undefined;
      const inner = asRecord(rec.value) ?? asRecord(rec.equip) ?? rec;
      normalizedEntries.push({ slotKey: parsedKey, data: inner });
    });
  } else {
    const rec = asRecord(rawEquips);
    if (rec) {
      for (const [k, v] of Object.entries(rec)) {
        const inner = asRecord(v);
        if (!inner) continue;
        const parsedKey = Number.isFinite(Number(k)) ? Number(k) : undefined;
        normalizedEntries.push({ slotKey: parsedKey, data: inner });
      }
    }
  }

  for (const { slotKey, data } of normalizedEntries) {
    const templateId =
      data.templateId ?? data.templateid ?? data.equipId ?? data.itemId ?? data.id;
    const piece = resolveGearPiece(templateId);
    const assignedSlot = assignVerifiedGearSlot(piece, slotKey, equippedGear);
    if (assignedSlot) {
      gearArtificeBySlot[assignedSlot] = piece
        ? computeEnhanceArtificeRank(
            data.enhance ?? data.enhanceList ?? data.artifice ?? data.forge
          )
        : 0;
    }
  }

  return { equippedGear, gearArtificeBySlot };
}

/**
 * Extracts exact unlocked OMV Dijiang skill-tree nodes (`[slot0Lv, slot1Lv]`, each 0..2)
 * from Enka (`talent.latestFactorySkillNodes`) or SKPORT (`talent`/`ownTalentNodes`/`factorySkill`).
 * Returns `undefined` when the payload does not expose factory/ship skill node data at all.
 */
function extractDijiangSkillNodes(
  charObj: Record<string, unknown>
): [number, number] | undefined {
  const talent = asRecord(charObj.talent);
  const rawListCandidates: unknown[] = [
    talent?.latestFactorySkillNodes,
    talent?.latestSpaceshipSkillNodes,
    charObj.latestFactorySkillNodes,
    charObj.latestSpaceshipSkillNodes,
    charObj.factorySkillNodes,
    charObj.ownTalentNodes,
    charObj.talentNodes,
    charObj.factorySkill,
    charObj.spaceshipSkills,
  ];

  let foundArray = false;
  const levels: [number, number] = [0, 0];

  for (const cand of rawListCandidates) {
    if (!Array.isArray(cand)) continue;
    // Empty `latestFactorySkillNodes: []` or `latestSpaceshipSkillNodes: []` explicitly confirms 0 unlocked Dijiang nodes!
    if (
      cand === talent?.latestFactorySkillNodes ||
      cand === talent?.latestSpaceshipSkillNodes ||
      cand === charObj.latestFactorySkillNodes ||
      cand.length > 0
    ) {
      foundArray = true;
    }
    for (const item of cand) {
      const str =
        typeof item === 'string'
          ? item
          : String(
              asRecord(item)?.nodeId ??
                asRecord(item)?.skillId ??
                asRecord(item)?.id ??
                ''
            );
      if (!str) continue;
      // Enka / CharGrowthTable format: `fac_chr_0004_pelica_0_2` (slot 0..1, lv 1..2)
      const facMatch = str.match(/^fac_.+_([01])_([12])$/i);
      if (facMatch) {
        const slot = Number(facMatch[1]) as 0 | 1;
        const lv = Number(facMatch[2]);
        levels[slot] = Math.max(levels[slot], lv);
        continue;
      }
      // SpaceshipSkillTable format: `spaceship_skill_chr_0004_pelica_1_2` (slot 1..2 -> 0..1, lv 1..2)
      const spMatch = str.match(/^spaceship_skill_.+_([12])_([12])$/i);
      if (spMatch) {
        const slot = (Number(spMatch[1]) - 1) as 0 | 1;
        const lv = Number(spMatch[2]);
        levels[slot] = Math.max(levels[slot], lv);
      }
    }
  }

  return foundArray ? levels : undefined;
}

/**
 * Extracts exact Attribute Talent Node stage (`0..4`), multi-level Combat Talent ranks
 * (`[lv0, lv1]` where each is `0..maxLevel`), and legacy boolean unlock flags (`[bool, bool]`)
 * from Enka/SKPORT `talent.attrNodes` and `talent.latestPassiveSkillNodes`.
 */
function extractCombatAndAttrTalents(charObj: Record<string, unknown>): {
  attributeNodeStage?: number;
  talentLevels?: [number, number];
  unlockedTalents?: [boolean, boolean];
} {
  const talent = asRecord(charObj.talent);
  if (!talent) return {};

  let attributeNodeStage: number | undefined;
  if (Array.isArray(talent.attrNodes)) {
    const valid = talent.attrNodes.filter(
      (n) => typeof n === 'string' && n.trim().length > 0 && !/^default_/i.test(n.trim())
    );
    attributeNodeStage = Math.max(0, Math.min(4, valid.length));
  }

  let talentLevels: [number, number] | undefined;
  let unlockedTalents: [boolean, boolean] | undefined;
  if (Array.isArray(talent.latestPassiveSkillNodes)) {
    const lvs: [number, number] = [0, 0];
    for (const item of talent.latestPassiveSkillNodes) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed || /^default_/i.test(trimmed)) continue;
      const exactMatch = trimmed.match(/_passive_skill_([01])_([123])$/i);
      if (exactMatch) {
        const slot = Number(exactMatch[1]) as 0 | 1;
        const lv = Number(exactMatch[2]);
        lvs[slot] = Math.max(lvs[slot], lv);
      } else if (/_passive_skill_0_/i.test(trimmed)) {
        lvs[0] = Math.max(lvs[0], 1);
      } else if (/_passive_skill_1_/i.test(trimmed)) {
        lvs[1] = Math.max(lvs[1], 1);
      }
    }
    talentLevels = lvs;
    unlockedTalents = [lvs[0] > 0, lvs[1] > 0];
  }

  return { attributeNodeStage, talentLevels, unlockedTalents };
}

/**
 * Parses a raw Enka.Network Endfield UID payload (`/api/ef/uid/:uid`) into an `AccountSyncProfile`.
 */
export function parseEnkaProfile(raw: unknown): AccountSyncProfile {
  const root = asRecord(raw);
  if (!root) {
    throw new Error('Invalid Enka response payload.');
  }
  if (typeof root.error === 'string' && root.error) {
    throw new Error(root.error);
  }

  const playerInfo = asRecord(root.playerInfo) ?? root;
  const businessCard =
    asRecord(playerInfo.businessCard) ?? asRecord(root.businessCard) ?? playerInfo;
  const statistic =
    asRecord(businessCard.statistic) ?? asRecord(playerInfo.statistic);

  const uid = String(
    root.uid ?? playerInfo.uid ?? businessCard.uid ?? businessCard.roleId ?? ''
  ).trim();
  const playerName =
    String(
      businessCard.name ??
        businessCard.nickname ??
        playerInfo.name ??
        playerInfo.nickname ??
        'Endministrator'
    ).trim() || 'Endministrator';

  const authorityLevel = toOptionalPositiveInt(
    businessCard.adventureLevel ??
      businessCard.level ??
      playerInfo.adventureLevel ??
      playerInfo.level
  );
  const worldLevel = toOptionalNonNegInt(
    businessCard.worldLevel ?? playerInfo.worldLevel
  );
  const reportedOperatorCount = toOptionalPositiveInt(
    statistic?.charNum ?? businessCard.charNum
  );
  const reportedWeaponCount = toOptionalPositiveInt(
    statistic?.weaponNum ?? businessCard.weaponNum
  );

  const charList = Array.isArray(businessCard.charList)
    ? businessCard.charList
    : Array.isArray(playerInfo.charList)
      ? playerInfo.charList
      : [];

  const charDataList = Array.isArray(playerInfo.charData)
    ? playerInfo.charData
    : Array.isArray(root.charData)
      ? root.charData
      : Array.isArray(playerInfo.avatarInfoList)
        ? playerInfo.avatarInfoList
        : [];

  const syncedAt = new Date().toISOString();
  const ownedOperators: string[] = [];
  const ownedWeaponsSet = new Set<string>();
  const operatorPotentials: Record<string, number> = {};
  const weaponPotentials: Record<string, number> = {};
  const sixStarEquipCounts = new Map<string, number>();
  const sixStarEquipRefines = new Map<string, number[]>();
  const operatorInvestments: Record<string, OperatorInvestment> = {};

  charDataList.forEach((rawChar, idx) => {
    const c = asRecord(rawChar);
    if (!c) return;

    const charListEntry = asRecord(charList[idx]);

    // 1. Resolve Operator ID (templateId -> skillInfo.normalSkill -> charList[idx])
    const op =
      resolveOperator(c.templateId ?? c.avatarId ?? c.charId ?? c.id) ??
      extractOperatorIdFromSkillInfo(c.skillInfo) ??
      resolveOperator(
        charListEntry?.templateId ??
          charListEntry?.avatarId ??
          charListEntry?.charId ??
          charListEntry?.id ??
          charList[idx]
      );

    if (!op) return;

    const level = clampInt(
      c.level ?? c.lv ?? charListEntry?.level ?? 90,
      1,
      90,
      90
    );
    const promotion = clampInt(
      c.breakStage ??
        c.promotion ??
        c.evolvePhase ??
        c.promoteLevel ??
        (level > 80 ? 4 : level > 60 ? 3 : level > 40 ? 2 : level > 20 ? 1 : 0),
      0,
      4,
      level >= 81 ? 4 : 3
    );
    const potential = clampInt(
      c.potentialLevel ??
        c.potentialLv ??
        c.potential ??
        c.rank ??
        charListEntry?.potentialLevel ??
        0,
      0,
      5,
      0
    );

    // 2. Resolve 4 skill levels
    const skillLevels = extractEnkaSkillLevels(
      c,
      defaultSkillLevelForOpLevel(level)
    );

    // 3. Resolve Weapon & Attached Essence terms
    const wObj = asRecord(c.weapon) ?? asRecord(c.weaponInfo);
    const rawWpnCandidate = resolveWeapon(
      wObj?.templateId ?? wObj?.weaponId ?? wObj?.id
    );
    const validWpn =
      rawWpnCandidate && rawWpnCandidate.weaponType === op.weaponType
        ? rawWpnCandidate
        : undefined;

    const equippedWeaponLevel = validWpn
      ? clampInt(wObj?.weaponLv ?? wObj?.level ?? wObj?.lv ?? level, 1, 90, level)
      : undefined;
    const equippedWeaponRefine = validWpn
      ? clampInt(
          wObj?.refineLv ??
            wObj?.refineLevel ??
            wObj?.potentialLevel ??
            wObj?.potential ??
            0,
          0,
          5,
          0
        )
      : undefined;

    const essenceRanks = extractEnkaEssenceRanks(
      wObj?.attachedGem ?? c.attachedGem ?? wObj?.gem
    );

    if (validWpn) {
      ownedWeaponsSet.add(validWpn.id);
      weaponPotentials[validWpn.id] = Math.max(
        weaponPotentials[validWpn.id] ?? 0,
        equippedWeaponRefine ?? 0
      );
      if (validWpn.rarity === 6) {
        sixStarEquipCounts.set(
          validWpn.id,
          (sixStarEquipCounts.get(validWpn.id) ?? 0) + 1
        );
        const list = sixStarEquipRefines.get(validWpn.id) ?? [];
        list.push(equippedWeaponRefine ?? 0);
        sixStarEquipRefines.set(validWpn.id, list);
      }
    }

    // 4. Resolve 4 equip slots + per-slot artifice rank + unlocked Dijiang & combat talent nodes
    const { equippedGear, gearArtificeBySlot } = extractEnkaEquips(c);
    const dijiangSkillNodes = extractDijiangSkillNodes(c);
    const { attributeNodeStage, talentLevels, unlockedTalents } =
      extractCombatAndAttrTalents(c);

    if (!ownedOperators.includes(op.id)) {
      ownedOperators.push(op.id);
    }
    operatorPotentials[op.id] = Math.max(operatorPotentials[op.id] ?? 0, potential);

    operatorInvestments[op.id] = {
      level,
      promotion,
      ...(attributeNodeStage !== undefined ? { attributeNodeStage } : {}),
      ...(talentLevels ? { talentLevels } : {}),
      ...(unlockedTalents ? { unlockedTalents } : {}),
      ...(dijiangSkillNodes ? { dijiangSkillNodes } : {}),
      skillLevels,
      equippedWeaponId: validWpn?.id,
      equippedWeaponLevel,
      equippedWeaponRefine,
      essenceRanks,
      equippedGear: Object.keys(equippedGear).length > 0 ? equippedGear : undefined,
      gearArtificeBySlot,
      source: 'enka',
      updatedAt: syncedAt,
    };
  });

  // Fallback if charData was empty due to hidden details, check charList summary
  if (ownedOperators.length === 0 && charList.length > 0) {
    for (const entry of charList) {
      const rec = asRecord(entry);
      const op = resolveOperator(
        rec ? (rec.templateId ?? rec.avatarId ?? rec.charId ?? rec.id) : entry
      );
      if (op && !ownedOperators.includes(op.id)) {
        ownedOperators.push(op.id);
        if (rec) {
          operatorPotentials[op.id] = clampInt(
            rec.potentialLevel ?? rec.potentialLv ?? rec.potential ?? 0,
            0,
            5,
            0
          );
        }
      }
    }
  }

  if (ownedOperators.length === 0) {
    throw new Error(
      'No showcase operators found on this Enka profile. Place up to 4 operators in your in-game Business Card showcase and wait ~60s.'
    );
  }

  const weaponCopies: Record<string, number> = {};
  const weaponCopyPotentials: Record<string, number[]> = {};
  for (const [wpnId, count] of sixStarEquipCounts.entries()) {
    if (count >= 2) {
      weaponCopies[wpnId] = count;
      const refs = sixStarEquipRefines.get(wpnId);
      if (refs && refs.length >= 2) {
        weaponCopyPotentials[wpnId] = [...refs].sort((a, b) => b - a);
      }
    }
  }

  // Build suggestedBaseline when 4 valid showcase operators are present
  let suggestedBaseline: BaselineSquad | undefined;
  if (ownedOperators.length >= 4) {
    const squadIds = ownedOperators.slice(0, 4);
    const customWeapons: Record<string, string> = {};
    const customGear: Record<string, CustomGearOverride> = {};

    for (const opId of squadIds) {
      const inv = operatorInvestments[opId];
      if (inv?.equippedWeaponId) {
        customWeapons[opId] = inv.equippedWeaponId;
      }
      if (inv?.equippedGear && Object.keys(inv.equippedGear).length > 0) {
        customGear[opId] = { ...inv.equippedGear };
      }
    }

    suggestedBaseline = {
      controlledId: squadIds[0],
      teammateIds: squadIds.slice(1, 4),
      customWeapons,
      customGear,
    };
  }

  return {
    source: 'enka',
    playerName,
    uid,
    authorityLevel,
    worldLevel,
    reportedOperatorCount,
    reportedWeaponCount,
    syncedAt,
    ownedOperators,
    ownedWeapons: [...ownedWeaponsSet],
    operatorPotentials,
    weaponPotentials,
    weaponCopies,
    weaponCopyPotentials,
    operatorInvestments,
    suggestedBaseline,
  };
}

function extractSkportSkillLevels(
  charObj: Record<string, unknown>,
  charData: Record<string, unknown> | null,
  fallbackLevel: number
): OperatorSkillLevels {
  const found: Partial<Record<keyof OperatorSkillLevels, number>> = {};
  const skillTypeById = new Map<string, keyof OperatorSkillLevels>();

  // Index `charData.skills[]` -> `type.key` (`NormalAttack`, `NormalSkill`, `ComboSkill`, `UltimateSkill`)
  const rawMetaSkills = charData?.skills;
  if (Array.isArray(rawMetaSkills)) {
    for (const s of rawMetaSkills) {
      const sRec = asRecord(s);
      if (!sRec) continue;
      const skillId = String(sRec.id ?? sRec.skillId ?? '');
      const typeRec = asRecord(sRec.type);
      const rawTypeKey = typeRec?.key ?? sRec.type ?? sRec.skillType ?? skillId;
      const slot =
        classifySkillSlot(rawTypeKey) ?? classifySkillSlot(skillId);
      if (skillId && slot) {
        skillTypeById.set(skillId, slot);
      }
    }
  }

  const userSkills = charObj.userSkills ?? charObj.skills;
  if (Array.isArray(userSkills)) {
    for (const entry of userSkills) {
      const rec = asRecord(entry);
      if (!rec) continue;
      const skillId = String(rec.skillId ?? rec.id ?? '');
      const typeRec = asRecord(rec.type);
      const slot =
        (skillId ? skillTypeById.get(skillId) : undefined) ??
        classifySkillSlot(typeRec?.key ?? rec.type ?? skillId);
      const lv = rec.level ?? rec.lv ?? rec.rank;
      const numLv = typeof lv === 'number' ? lv : Number(lv);
      if (slot && Number.isFinite(numLv) && numLv >= 1) {
        found[slot] = clampInt(numLv, 1, 12);
      }
    }
  } else {
    const rec = asRecord(userSkills);
    if (rec) {
      for (const [skillId, val] of Object.entries(rec)) {
        const vRec = asRecord(val);
        const typeRec = asRecord(vRec?.type);
        const slot =
          skillTypeById.get(skillId) ??
          classifySkillSlot(typeRec?.key ?? vRec?.type ?? skillId);
        const rawLv =
          vRec !== null
            ? (vRec.level ?? vRec.lv ?? vRec.rank ?? vRec.value)
            : val;
        const numLv = typeof rawLv === 'number' ? rawLv : Number(rawLv);
        if (slot && Number.isFinite(numLv) && numLv >= 1) {
          found[slot] = clampInt(numLv, 1, 12);
        }
      }
    }
  }

  return {
    basic: found.basic ?? fallbackLevel,
    battle: found.battle ?? fallbackLevel,
    combo: found.combo ?? fallbackLevel,
    ultimate: found.ultimate ?? fallbackLevel,
  };
}

function resolveSkportEquipPiece(
  rawSlotObj: unknown,
  expectedPart: GearPieceRaw['part']
): { piece?: GearPieceRaw; artifice?: number } {
  const rec = asRecord(rawSlotObj);
  if (!rec) return {};
  const eqData = asRecord(rec.equipData) ?? rec;

  const piece =
    resolveGearPiece(eqData.id ?? rec.equipId ?? rec.id) ??
    resolveGearPiece(eqData.name ?? rec.name);

  if (!piece || piece.part !== expectedPart) {
    return {};
  }

  const rawEnhance = rec.enhance ?? rec.artifice ?? rec.forge ?? eqData.enhance;
  const artifice =
    rawEnhance !== undefined ? computeEnhanceArtificeRank(rawEnhance) : undefined;

  return { piece, artifice };
}

/**
 * Parses a SKPORT Endfield `card/detail` response (`{ role, detail }`) into a full-account `AccountSyncProfile`.
 */
export function parseSkportCard(raw: { role?: unknown; detail?: unknown } | unknown): AccountSyncProfile {
  const root = asRecord(raw);
  if (!root) {
    throw new Error('Invalid SKPORT response payload.');
  }
  if (typeof root.error === 'string' && root.error) {
    throw new Error(root.error);
  }

  const role = asRecord(root.role);
  const dataObj = asRecord(root.data);
  const detail = asRecord(root.detail) ?? asRecord(dataObj?.detail) ?? root;
  const base = asRecord(detail.base);

  const chars = Array.isArray(detail.chars) ? detail.chars : [];
  if (chars.length === 0) {
    throw new Error('No operators found in SKPORT card/detail response.');
  }

  const playerName =
    String(base?.name ?? role?.nickname ?? 'Endministrator').trim() ||
    'Endministrator';
  const uid = String(role?.roleId ?? base?.roleId ?? base?.uid ?? '').trim();
  const region =
    String(role?.serverName ?? base?.serverName ?? role?.serverId ?? '').trim() ||
    undefined;
  const authorityLevel = toOptionalPositiveInt(base?.level ?? role?.level);
  const worldLevel = toOptionalNonNegInt(base?.worldLevel);
  const reportedOperatorCount = toOptionalPositiveInt(base?.charNum);
  const reportedWeaponCount = toOptionalPositiveInt(base?.weaponNum);

  const dungeon = asRecord(detail.dungeon);
  let stamina: { current: number; max: number } | undefined;
  if (dungeon) {
    const cur = Number(dungeon.curStamina ?? dungeon.current ?? dungeon.ap);
    const max = Number(dungeon.maxStamina ?? dungeon.max ?? dungeon.maxAp);
    if (Number.isFinite(cur) && Number.isFinite(max) && max > 0) {
      stamina = {
        current: Math.max(0, Math.floor(cur)),
        max: Math.floor(max),
      };
    }
  }

  const syncedAt = new Date().toISOString();
  const ownedOperators: string[] = [];
  const ownedWeaponsSet = new Set<string>();
  const operatorPotentials: Record<string, number> = {};
  const weaponPotentials: Record<string, number> = {};
  const sixStarEquipCounts = new Map<string, number>();
  const sixStarEquipRefines = new Map<string, number[]>();
  const operatorInvestments: Record<string, OperatorInvestment> = {};

  for (const rawChar of chars) {
    const c = asRecord(rawChar);
    if (!c) continue;
    const charData = asRecord(c.charData);

    const op =
      resolveOperator(charData?.id ?? c.charId ?? c.id) ??
      resolveOperator(charData?.name ?? c.name);
    if (!op) continue;

    const level = clampInt(c.level ?? 1, 1, 90, 1);
    const promotion = clampInt(
      c.evolvePhase ?? c.breakStage ?? c.promotion ?? 0,
      0,
      4,
      0
    );
    const potential = clampInt(c.potentialLevel ?? c.potential ?? 0, 0, 5, 0);

    const skillLevels = extractSkportSkillLevels(
      c,
      charData,
      defaultSkillLevelForOpLevel(level)
    );

    // Weapon resolution
    const wObj = asRecord(c.weapon);
    const wData = asRecord(wObj?.weaponData) ?? wObj;
    const candidateWpn =
      resolveWeapon(wData?.id ?? wObj?.weaponId ?? wObj?.id) ??
      resolveWeapon(wData?.name);
    const validWpn =
      candidateWpn && candidateWpn.weaponType === op.weaponType
        ? candidateWpn
        : undefined;

    const equippedWeaponLevel =
      validWpn && wObj
        ? clampInt(wObj.level ?? wObj.weaponLv ?? level, 1, 90, level)
        : undefined;
    const equippedWeaponRefine =
      validWpn && wObj
        ? clampInt(
            wObj.refineLevel ?? wObj.refineLv ?? wObj.potentialLevel ?? 0,
            0,
            5,
            0
          )
        : undefined;

    if (validWpn) {
      ownedWeaponsSet.add(validWpn.id);
      weaponPotentials[validWpn.id] = Math.max(
        weaponPotentials[validWpn.id] ?? 0,
        equippedWeaponRefine ?? 0
      );
      if (validWpn.rarity === 6) {
        sixStarEquipCounts.set(
          validWpn.id,
          (sixStarEquipCounts.get(validWpn.id) ?? 0) + 1
        );
        const list = sixStarEquipRefines.get(validWpn.id) ?? [];
        list.push(equippedWeaponRefine ?? 0);
        sixStarEquipRefines.set(validWpn.id, list);
      }
    }

    // 4 Gear slots (`bodyEquip`, `armEquip`, `firstAccessory`, `secondAccessory`)
    const equippedGear: CustomGearOverride = {};
    const artificeBySlot: Partial<Record<GearSlotKey, number>> = {};
    let hasAnyArtifice = false;

    const bodyRes = resolveSkportEquipPiece(c.bodyEquip, 'body');
    if (bodyRes.piece) {
      equippedGear.bodyId = bodyRes.piece.id;
      if (bodyRes.artifice !== undefined) {
        artificeBySlot.body = bodyRes.artifice;
        hasAnyArtifice = true;
      }
    }

    const armRes = resolveSkportEquipPiece(c.armEquip, 'gloves');
    if (armRes.piece) {
      equippedGear.glovesId = armRes.piece.id;
      if (armRes.artifice !== undefined) {
        artificeBySlot.gloves = armRes.artifice;
        hasAnyArtifice = true;
      }
    }

    const acc1Res = resolveSkportEquipPiece(c.firstAccessory, 'kit');
    if (acc1Res.piece) {
      equippedGear.kit1Id = acc1Res.piece.id;
      if (acc1Res.artifice !== undefined) {
        artificeBySlot.kit1 = acc1Res.artifice;
        hasAnyArtifice = true;
      }
    }

    const acc2Res = resolveSkportEquipPiece(c.secondAccessory, 'kit');
    if (acc2Res.piece) {
      equippedGear.kit2Id = acc2Res.piece.id;
      if (acc2Res.artifice !== undefined) {
        artificeBySlot.kit2 = acc2Res.artifice;
        hasAnyArtifice = true;
      }
    }

    const dijiangSkillNodes = extractDijiangSkillNodes(c);
    const { attributeNodeStage, talentLevels, unlockedTalents } =
      extractCombatAndAttrTalents(c);

    if (!ownedOperators.includes(op.id)) {
      ownedOperators.push(op.id);
    }
    operatorPotentials[op.id] = Math.max(operatorPotentials[op.id] ?? 0, potential);

    operatorInvestments[op.id] = {
      level,
      promotion,
      ...(attributeNodeStage !== undefined ? { attributeNodeStage } : {}),
      ...(talentLevels ? { talentLevels } : {}),
      ...(unlockedTalents ? { unlockedTalents } : {}),
      ...(dijiangSkillNodes ? { dijiangSkillNodes } : {}),
      skillLevels,
      equippedWeaponId: validWpn?.id,
      equippedWeaponLevel,
      equippedWeaponRefine,
      equippedGear: Object.keys(equippedGear).length > 0 ? equippedGear : undefined,
      gearArtificeBySlot: hasAnyArtifice ? artificeBySlot : undefined,
      source: 'skport',
      updatedAt: syncedAt,
    };
  }

  // Detect duplicate 6★ weapon copies simultaneously equipped across operators
  const weaponCopies: Record<string, number> = {};
  const weaponCopyPotentials: Record<string, number[]> = {};
  for (const [wpnId, count] of sixStarEquipCounts.entries()) {
    if (count >= 2) {
      weaponCopies[wpnId] = count;
      const refs = sixStarEquipRefines.get(wpnId);
      if (refs && refs.length >= 2) {
        weaponCopyPotentials[wpnId] = [...refs].sort((a, b) => b - a);
      }
    }
  }

  // Extract OMV Dijiang cabin levels from `detail.spaceShip.rooms`
  let dijiangRoomLevels: AccountSyncProfile['dijiangRoomLevels'];
  const spaceShip = asRecord(detail.spaceShip);
  if (spaceShip && Array.isArray(spaceShip.rooms) && spaceShip.rooms.length > 0) {
    let control_nexus = 1;
    const mfgLevels: number[] = [];
    let growth = 0;
    let reception = 0;
    for (const rawRoom of spaceShip.rooms) {
      const r = asRecord(rawRoom);
      if (!r) continue;
      const rType = Number(r.type);
      const rLv = clampInt(r.level ?? 1, 0, 5, 1);
      if (rType === 0) control_nexus = Math.max(control_nexus, clampInt(rLv, 1, 5, 1));
      else if (rType === 1) mfgLevels.push(clampInt(rLv, 0, 3, 1));
      else if (rType === 2) growth = Math.max(growth, clampInt(rLv, 0, 3, 0));
      else if (rType === 5) reception = Math.max(reception, clampInt(rLv, 0, 3, 0));
    }
    mfgLevels.sort((a, b) => b - a);
    dijiangRoomLevels = {
      control_nexus,
      mfg_1: mfgLevels[0] ?? 1,
      mfg_2: mfgLevels[1] ?? 0,
      growth,
      reception,
    };
  }

  // Extract Valley IV / Wuling outpost unlock & max-level flags from `detail.domain`
  let outpostSync: AccountSyncProfile['outpostSync'];
  if (Array.isArray(detail.domain) && detail.domain.length > 0) {
    const unlockedRegions: string[] = [];
    const unlockedOutpostIds: string[] = [];
    const maxedOutpostIds: string[] = [];
    for (const rawDom of detail.domain) {
      const d = asRecord(rawDom);
      if (!d) continue;
      const domId = String(d.domainId ?? '');
      const regionName =
        domId === 'domain_1' ? 'Valley IV' : domId === 'domain_2' ? 'Wuling' : '';
      if (regionName && !unlockedRegions.includes(regionName)) {
        unlockedRegions.push(regionName);
      }
      if (Array.isArray(d.settlements)) {
        for (const rawStm of d.settlements) {
          const st = asRecord(rawStm);
          if (!st) continue;
          const sid = String(st.id ?? '').trim();
          const stLevel =
            st.level !== undefined ? Number(st.level) : 1;
          if (sid && (!Number.isFinite(stLevel) || stLevel > 0)) {
            if (!unlockedOutpostIds.includes(sid)) unlockedOutpostIds.push(sid);
            if (st.isFinalMaxLevel === true && !maxedOutpostIds.includes(sid)) {
              maxedOutpostIds.push(sid);
            }
          }
        }
      }
    }
    if (unlockedRegions.length > 0) {
      outpostSync = { unlockedRegions, unlockedOutpostIds, maxedOutpostIds };
    }
  }

  return {
    source: 'skport',
    playerName,
    uid,
    region,
    authorityLevel,
    worldLevel,
    reportedOperatorCount,
    reportedWeaponCount,
    syncedAt,
    ownedOperators,
    ownedWeapons: [...ownedWeaponsSet],
    operatorPotentials,
    weaponPotentials,
    weaponCopies,
    weaponCopyPotentials,
    operatorInvestments,
    stamina,
    ...(dijiangRoomLevels ? { dijiangRoomLevels } : {}),
    ...(outpostSync ? { outpostSync } : {}),
  };
}

/**
 * Fetches and parses an Enka.Network Endfield UID profile via `/api/enka?uid=...`.
 */
export async function fetchEnkaUid(uid: string): Promise<AccountSyncProfile> {
  const cleanUid = uid.trim();
  if (!/^\d{6,15}$/.test(cleanUid)) {
    throw new Error('Enter a valid 6 to 15 digit numeric Endfield UID.');
  }

  const res = await fetch(`/api/enka?uid=${encodeURIComponent(cleanUid)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new Error(`Enka sync failed (HTTP ${res.status}).`);
  }

  if (!res.ok) {
    const errMsg = asRecord(payload)?.error;
    throw new Error(
      typeof errMsg === 'string' && errMsg
        ? errMsg
        : `Enka sync failed (HTTP ${res.status}).`
    );
  }

  const profile = parseEnkaProfile(payload);
  if (!profile.uid) {
    profile.uid = cleanUid;
  }
  return profile;
}

/**
 * Exchanges a SKPORT `account_token` statelessly via `POST /api/skport` and parses all owned operators.
 */
export async function fetchSkportAccount(
  tokenOrJson: string
): Promise<AccountSyncProfile> {
  const trimmed = tokenOrJson.trim();
  if (!trimmed) {
    throw new Error(
      'Paste your SKPORT account_token JSON or content string first.'
    );
  }

  const res = await fetch('/api/skport', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ token: trimmed }),
  });

  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new Error(`SKPORT sync failed (HTTP ${res.status}).`);
  }

  if (!res.ok) {
    const errMsg = asRecord(payload)?.error;
    throw new Error(
      typeof errMsg === 'string' && errMsg
        ? errMsg
        : `SKPORT sync failed (HTTP ${res.status}).`
    );
  }

  return parseSkportCard(payload);
}

/**
 * Pure helper merging or replacing an `AccountSyncProfile` into the planner's roster & investment state.
 *
 * - `'merge'`: keeps existing owned operators, weapons, and investments; updates synced operators;
 *   takes max potentials and copy counts; preserves Enka Essence/Artifice sub-fields if a subsequent
 *   SKPORT sync omits them while the same weapon remains equipped.
 * - `'replace'`: replaces owned operators with the synced list while preserving all <=5★ baseline weapons
 *   alongside synced 6★ weapons.
 */
export function mergeSyncIntoRoster(
  current: RosterSyncSnapshot,
  incoming: AccountSyncProfile,
  mode: SyncMergeMode = 'merge'
): RosterSyncSnapshot {
  if (mode === 'replace') {
    const ownedOperators = [...new Set(incoming.ownedOperators)].filter((id) =>
      OPERATORS_BY_ID.has(id)
    );
    const ownedWeapons = [
      ...new Set([...BASELINE_F2P_WEAPON_IDS, ...incoming.ownedWeapons]),
    ].filter((id) => WEAPONS_BY_ID.has(id));

    const operatorPotentials: Record<string, number> = {};
    for (const [opId, pot] of Object.entries(incoming.operatorPotentials)) {
      if (OPERATORS_BY_ID.has(opId)) {
        operatorPotentials[opId] = clampInt(pot, 0, 5, 0);
      }
    }

    const weaponPotentials: Record<string, number> = {};
    for (const [wpnId, pot] of Object.entries(incoming.weaponPotentials)) {
      if (WEAPONS_BY_ID.has(wpnId)) {
        weaponPotentials[wpnId] = clampInt(pot, 0, 5, 0);
      }
    }

    const weaponCopies: Record<string, number> = {};
    const weaponCopyPotentials: Record<string, number[]> = {};
    for (const [wpnId, copies] of Object.entries(incoming.weaponCopies)) {
      if (WEAPONS_BY_ID.has(wpnId) && copies >= 2) {
        weaponCopies[wpnId] = Math.floor(copies);
      }
    }
    if (incoming.weaponCopyPotentials) {
      for (const [wpnId, pots] of Object.entries(incoming.weaponCopyPotentials)) {
        if (WEAPONS_BY_ID.has(wpnId) && Array.isArray(pots) && pots.length >= 2) {
          weaponCopyPotentials[wpnId] = pots
            .map((p) => clampInt(p, 0, 5, 0))
            .sort((a, b) => b - a);
        }
      }
    }

    const operatorInvestments: Record<string, OperatorInvestment> = {};
    for (const [opId, inv] of Object.entries(incoming.operatorInvestments)) {
      if (OPERATORS_BY_ID.has(opId)) {
        operatorInvestments[opId] = { ...inv };
      }
    }

    return {
      ownedOperators,
      ownedWeapons,
      operatorPotentials,
      weaponPotentials,
      weaponCopies,
      weaponCopyPotentials,
      operatorInvestments,
    };
  }

  // `'merge'` mode
  const ownedOperators = [
    ...new Set([...current.ownedOperators, ...incoming.ownedOperators]),
  ].filter((id) => OPERATORS_BY_ID.has(id));

  const ownedWeapons = [
    ...new Set([...current.ownedWeapons, ...incoming.ownedWeapons]),
  ].filter((id) => WEAPONS_BY_ID.has(id));

  const operatorPotentials: Record<string, number> = {
    ...current.operatorPotentials,
  };
  for (const [opId, pot] of Object.entries(incoming.operatorPotentials)) {
    if (!OPERATORS_BY_ID.has(opId)) continue;
    operatorPotentials[opId] = Math.max(
      clampInt(operatorPotentials[opId] ?? 0, 0, 5, 0),
      clampInt(pot, 0, 5, 0)
    );
  }

  const weaponPotentials: Record<string, number> = {
    ...current.weaponPotentials,
  };
  for (const [wpnId, pot] of Object.entries(incoming.weaponPotentials)) {
    if (!WEAPONS_BY_ID.has(wpnId)) continue;
    weaponPotentials[wpnId] = Math.max(
      clampInt(weaponPotentials[wpnId] ?? 0, 0, 5, 0),
      clampInt(pot, 0, 5, 0)
    );
  }

  const weaponCopies: Record<string, number> = {
    ...current.weaponCopies,
  };
  const weaponCopyPotentials: Record<string, number[]> = {
    ...(current.weaponCopyPotentials ?? {}),
  };
  for (const [wpnId, copies] of Object.entries(incoming.weaponCopies)) {
    if (!WEAPONS_BY_ID.has(wpnId)) continue;
    const nextCount = Math.max(weaponCopies[wpnId] ?? 1, Math.floor(copies));
    if (nextCount >= 2) {
      weaponCopies[wpnId] = nextCount;
    }
  }
  if (incoming.weaponCopyPotentials) {
    for (const [wpnId, incPots] of Object.entries(incoming.weaponCopyPotentials)) {
      if (!WEAPONS_BY_ID.has(wpnId) || !Array.isArray(incPots) || incPots.length < 2) continue;
      const existing = weaponCopyPotentials[wpnId] ?? [];
      const targetLen = Math.max(weaponCopies[wpnId] ?? 1, existing.length, incPots.length);
      const sortedInc = incPots.map((p) => clampInt(p, 0, 5, 0)).sort((a, b) => b - a);
      const sortedCur = existing.map((p) => clampInt(p, 0, 5, 0)).sort((a, b) => b - a);
      const merged: number[] = [];
      for (let i = 0; i < targetLen; i++) {
        merged.push(Math.max(sortedCur[i] ?? 0, sortedInc[i] ?? 0));
      }
      weaponCopyPotentials[wpnId] = merged.sort((a, b) => b - a);
      weaponCopies[wpnId] = targetLen;
      weaponPotentials[wpnId] = Math.max(weaponPotentials[wpnId] ?? 0, merged[0] ?? 0);
    }
  }

  const operatorInvestments: Record<string, OperatorInvestment> = {
    ...current.operatorInvestments,
  };
  for (const [opId, nextInv] of Object.entries(incoming.operatorInvestments)) {
    if (!OPERATORS_BY_ID.has(opId)) continue;
    const prevInv = operatorInvestments[opId];
    const preserveEssence =
      !nextInv.essenceRanks &&
      prevInv?.essenceRanks &&
      prevInv.equippedWeaponId === nextInv.equippedWeaponId
        ? prevInv.essenceRanks
        : nextInv.essenceRanks;
    const preserveArtifice =
      nextInv.gearArtificeBySlot ?? prevInv?.gearArtificeBySlot;
    const preserveDijiangNodes =
      nextInv.dijiangSkillNodes ?? prevInv?.dijiangSkillNodes;
    const preserveAttrStage =
      nextInv.attributeNodeStage ?? prevInv?.attributeNodeStage;
    const preserveTalentLevels =
      nextInv.talentLevels ?? prevInv?.talentLevels;
    const preserveUnlockedTalents =
      nextInv.unlockedTalents ?? prevInv?.unlockedTalents;

    operatorInvestments[opId] = {
      ...prevInv,
      ...nextInv,
      essenceRanks: preserveEssence,
      gearArtificeBySlot: preserveArtifice,
      ...(preserveAttrStage !== undefined ? { attributeNodeStage: preserveAttrStage } : {}),
      ...(preserveTalentLevels ? { talentLevels: preserveTalentLevels } : {}),
      ...(preserveUnlockedTalents ? { unlockedTalents: preserveUnlockedTalents } : {}),
      ...(preserveDijiangNodes ? { dijiangSkillNodes: preserveDijiangNodes } : {}),
    };
  }

  return {
    ownedOperators,
    ownedWeapons,
    operatorPotentials,
    weaponPotentials,
    weaponCopies,
    weaponCopyPotentials,
    operatorInvestments,
  };
}

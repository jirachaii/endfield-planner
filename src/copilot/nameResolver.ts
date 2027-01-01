import {
  GAME_DATA,
  OPERATORS_BY_ID,
  PIECES_BY_ID,
  SUITS_BY_ID,
  WEAPONS_BY_ID,
} from '../engine/optimizer';
import type {
  CustomGearOverride,
  GearPart,
  GearPieceRaw,
  GearSuitRaw,
  OperatorRaw,
  WeaponRaw,
} from '../types';

/**
 * Normalizes human-entered names for resilient comparison:
 * - trims and lowercases
 * - folds common ligatures (e.g. `Æthertech` -> `aethertech`)
 * - strips Unicode combining diacritics
 * - collapses internal whitespace
 */
function normalizeText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/** Strips all spaces, hyphens, apostrophes, and punctuation to pure `[a-z0-9]`. */
function stripPunctuation(input: string): string {
  return normalizeText(input).replace(/[^a-z0-9]/g, '');
}

/**
 * Common Endfield community nicknames, abbreviations, and alternate IDs mapped to
 * canonical `GAME_DATA.operators` IDs. Keys are punctuation-stripped lowercase strings.
 */
const OPERATOR_ALIAS_TO_ID: Readonly<Record<string, string>> = {
  // Required community aliases
  pog: 'chr_0029_pograni',
  pograni: 'chr_0029_pograni',
  pogran: 'chr_0029_pograni',

  endmin: 'chr_0003_endminf',
  mc: 'chr_0003_endminf',
  endminf: 'chr_0003_endminf',
  endminm: 'chr_0003_endminf',
  chr0003endminm: 'chr_0003_endminf',
  admin: 'chr_0003_endminf',

  laev: 'chr_0016_laevat',
  laeva: 'chr_0016_laevat',
  laevat: 'chr_0016_laevat',

  avy: 'chr_0012_avywen',
  avywen: 'chr_0012_avywen',

  chen: 'chr_0005_chen',
  qianyu: 'chr_0005_chen',

  zf: 'chr_0030_zhuangfy',
  fangyi: 'chr_0030_zhuangfy',
  zhuang: 'chr_0030_zhuangfy',
  zhuangfy: 'chr_0030_zhuangfy',

  gilb: 'chr_0013_aglina',
  gil: 'chr_0013_aglina',
  aglina: 'chr_0013_aglina',
  angelina: 'chr_0013_aglina',

  ard: 'chr_0025_ardelia',
  ardel: 'chr_0025_ardelia',

  lr: 'chr_0026_lastrite',
  lastrite: 'chr_0026_lastrite',

  arc: 'chr_0007_ikut',

  wulf: 'chr_0006_wolfgd',
  wolf: 'chr_0006_wolfgd',
  wolfgd: 'chr_0006_wolfgd',

  typh: 'chr_0034_typhoea',
  typhoea: 'chr_0034_typhoea',

  tang: 'chr_0027_tangtang',

  ak: 'chr_0019_karin',
  ake: 'chr_0019_karin',
  kuri: 'chr_0019_karin',

  snow: 'chr_0014_aurora',
  aurora: 'chr_0014_aurora',

  // Additional helpful unambiguous community nicknames
  perli: 'chr_0004_pelica',
  pelica: 'chr_0004_pelica',
  yv: 'chr_0017_yvonne',
  dp: 'chr_0018_dapan',
  dapan: 'chr_0018_dapan',
  mifu: 'chr_0031_mifu',
  argent: 'chr_0037_minghe',
  purr: 'chr_0038_purrche',
  fluo: 'chr_0022_bounda',
  est: 'chr_0021_whiten',
};

interface IndexedEntry<T> {
  item: T;
  idLower: string;
  norm: string;
  stripped: string;
  tokens: string[];
}

function buildIndex<T extends { id: string; name: string }>(
  items: readonly T[]
): IndexedEntry<T>[] {
  return items.map((item) => {
    const norm = normalizeText(item.name);
    return {
      item,
      idLower: item.id.toLowerCase(),
      norm,
      stripped: stripPunctuation(item.name),
      tokens: norm.split(' ').filter(Boolean),
    };
  });
}

const OPERATOR_INDEX = buildIndex(GAME_DATA.operators);
const WEAPON_INDEX = buildIndex(GAME_DATA.weapons);
const GEAR_PIECE_INDEX = buildIndex(GAME_DATA.gearPieces);
const GEAR_SUIT_INDEX = buildIndex(GAME_DATA.gearSuits);

const OPERATORS_BY_NORM = new Map<string, OperatorRaw>(
  OPERATOR_INDEX.map((e) => [e.norm, e.item])
);
const OPERATORS_BY_STRIPPED = new Map<string, OperatorRaw>(
  OPERATOR_INDEX.map((e) => [e.stripped, e.item])
);

const WEAPONS_BY_NORM = new Map<string, WeaponRaw>(
  WEAPON_INDEX.map((e) => [e.norm, e.item])
);
const WEAPONS_BY_STRIPPED = new Map<string, WeaponRaw>(
  WEAPON_INDEX.map((e) => [e.stripped, e.item])
);

const SUITS_BY_NORM = new Map<string, GearSuitRaw>(
  GEAR_SUIT_INDEX.map((e) => [e.norm, e.item])
);
const SUITS_BY_STRIPPED = new Map<string, GearSuitRaw>(
  GEAR_SUIT_INDEX.map((e) => [e.stripped, e.item])
);

function pickSingle<T>(matches: readonly T[]): T | null {
  return matches.length === 1 ? matches[0] : null;
}

function pickPreferredGearPiece(
  matches: readonly GearPieceRaw[],
  expectedPart?: GearPart
): GearPieceRaw | null {
  if (matches.length === 0) return null;
  if (expectedPart) {
    const partMatches = matches.filter((p) => p.part === expectedPart);
    if (partMatches.length === 1) return partMatches[0];
    if (partMatches.length > 1) return null;
  }
  return matches.length === 1 ? matches[0] : null;
}

/**
 * Resolves an operator ID, full name, punctuation-stripped name, common community
 * nickname/alias, or unambiguous prefix/substring to a validated `OperatorRaw`.
 */
export function resolveOperatorInput(input: string): OperatorRaw | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. Exact ID (case-sensitive, then case-insensitive)
  const exactId =
    OPERATORS_BY_ID.get(trimmed) ?? OPERATORS_BY_ID.get(trimmed.toLowerCase());
  if (exactId) return exactId;

  const norm = normalizeText(trimmed);
  const stripped = stripPunctuation(trimmed);
  if (!stripped) return null;

  // 2. Exact case-insensitive normalized name
  const exactNorm = OPERATORS_BY_NORM.get(norm);
  if (exactNorm) return exactNorm;

  // 3. Exact punctuation/space-stripped name
  const exactStripped = OPERATORS_BY_STRIPPED.get(stripped);
  if (exactStripped) return exactStripped;

  // 4. Community alias map
  const aliasId = OPERATOR_ALIAS_TO_ID[stripped];
  if (aliasId) {
    const aliased = OPERATORS_BY_ID.get(aliasId);
    if (aliased) return aliased;
  }

  // 5. Unambiguous prefix match (length >= 2)
  if (stripped.length >= 2) {
    const prefixMatches = OPERATOR_INDEX.filter(
      (e) => e.norm.startsWith(norm) || e.stripped.startsWith(stripped)
    ).map((e) => e.item);
    const singlePrefix = pickSingle(prefixMatches);
    if (singlePrefix) return singlePrefix;
  }

  // 6. Unambiguous substring match on name or ID (length >= 3)
  if (stripped.length >= 3) {
    const subMatches = OPERATOR_INDEX.filter(
      (e) =>
        e.norm.includes(norm) ||
        e.stripped.includes(stripped) ||
        e.idLower.includes(norm)
    ).map((e) => e.item);
    const singleSub = pickSingle(subMatches);
    if (singleSub) return singleSub;
  }

  return null;
}

/**
 * Resolves a weapon ID, case-insensitive name, punctuation-stripped name, or
 * unambiguous prefix/substring to a validated `WeaponRaw`.
 */
export function resolveWeaponInput(input: string): WeaponRaw | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. Exact ID
  const exactId =
    WEAPONS_BY_ID.get(trimmed) ?? WEAPONS_BY_ID.get(trimmed.toLowerCase());
  if (exactId) return exactId;

  const norm = normalizeText(trimmed);
  const stripped = stripPunctuation(trimmed);
  if (!stripped) return null;

  // 2. Exact normalized name
  const exactNorm = WEAPONS_BY_NORM.get(norm);
  if (exactNorm) return exactNorm;

  // 3. Exact stripped name
  const exactStripped = WEAPONS_BY_STRIPPED.get(stripped);
  if (exactStripped) return exactStripped;

  // 4. Unambiguous prefix match
  if (stripped.length >= 3) {
    const prefixMatches = WEAPON_INDEX.filter(
      (e) => e.norm.startsWith(norm) || e.stripped.startsWith(stripped)
    ).map((e) => e.item);
    const singlePrefix = pickSingle(prefixMatches);
    if (singlePrefix) return singlePrefix;
  }

  // 5. Unambiguous substring match
  if (stripped.length >= 3) {
    const subMatches = WEAPON_INDEX.filter(
      (e) => e.norm.includes(norm) || e.stripped.includes(stripped)
    ).map((e) => e.item);
    const singleSub = pickSingle(subMatches);
    if (singleSub) return singleSub;
  }

  // 6. Unambiguous all-token match (e.g. "forgeborn scathe" / multi-word partials)
  const queryTokens = norm.split(' ').filter(Boolean);
  if (queryTokens.length >= 2) {
    const tokenMatches = WEAPON_INDEX.filter((e) =>
      queryTokens.every((t) => e.norm.includes(t))
    ).map((e) => e.item);
    const singleToken = pickSingle(tokenMatches);
    if (singleToken) return singleToken;
  }

  return null;
}

/**
 * Resolves a T4 gear piece ID, case-insensitive name, punctuation-stripped name,
 * or unambiguous prefix/substring/token match — preferring `expectedPart` when provided.
 */
export function resolveGearPieceInput(
  input: string,
  expectedPart?: GearPart
): GearPieceRaw | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. Exact ID
  const exactId =
    PIECES_BY_ID.get(trimmed) ?? PIECES_BY_ID.get(trimmed.toLowerCase());
  if (exactId) return exactId;

  const norm = normalizeText(trimmed);
  const stripped = stripPunctuation(trimmed);
  if (!stripped) return null;

  // 2. Exact normalized name
  const exactNormMatches = GEAR_PIECE_INDEX.filter((e) => e.norm === norm).map(
    (e) => e.item
  );
  const exactNorm = pickPreferredGearPiece(exactNormMatches, expectedPart);
  if (exactNorm) return exactNorm;

  // 3. Exact stripped name
  const exactStrippedMatches = GEAR_PIECE_INDEX.filter(
    (e) => e.stripped === stripped
  ).map((e) => e.item);
  const exactStripped = pickPreferredGearPiece(
    exactStrippedMatches,
    expectedPart
  );
  if (exactStripped) return exactStripped;

  // 4. Prefix match (preferring expectedPart)
  if (stripped.length >= 3) {
    const prefixMatches = GEAR_PIECE_INDEX.filter(
      (e) => e.norm.startsWith(norm) || e.stripped.startsWith(stripped)
    ).map((e) => e.item);
    const singlePrefix = pickPreferredGearPiece(prefixMatches, expectedPart);
    if (singlePrefix) return singlePrefix;
  }

  // 5. Substring match (preferring expectedPart)
  if (stripped.length >= 3) {
    const subMatches = GEAR_PIECE_INDEX.filter(
      (e) => e.norm.includes(norm) || e.stripped.includes(stripped)
    ).map((e) => e.item);
    const singleSub = pickPreferredGearPiece(subMatches, expectedPart);
    if (singleSub) return singleSub;
  }

  // 6. All-token match (preferring expectedPart)
  const queryTokens = norm.split(' ').filter(Boolean);
  if (queryTokens.length >= 2) {
    const tokenMatches = GEAR_PIECE_INDEX.filter((e) =>
      queryTokens.every((t) => e.norm.includes(t))
    ).map((e) => e.item);
    const singleToken = pickPreferredGearPiece(tokenMatches, expectedPart);
    if (singleToken) return singleToken;
  }

  return null;
}

/**
 * Resolves a 3-piece gear suit ID, case-insensitive name (including `Æthertech` /
 * `Aethertech`), punctuation-stripped name, or unambiguous prefix/substring.
 */
export function resolveGearSuitInput(input: string): GearSuitRaw | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. Exact ID
  const exactId =
    SUITS_BY_ID.get(trimmed) ?? SUITS_BY_ID.get(trimmed.toLowerCase());
  if (exactId) return exactId;

  const norm = normalizeText(trimmed);
  const stripped = stripPunctuation(trimmed);
  if (!stripped) return null;

  // 2. Exact normalized name
  const exactNorm = SUITS_BY_NORM.get(norm);
  if (exactNorm) return exactNorm;

  // 3. Exact stripped name
  const exactStripped = SUITS_BY_STRIPPED.get(stripped);
  if (exactStripped) return exactStripped;

  // 4. Unambiguous prefix match
  if (stripped.length >= 2) {
    const prefixMatches = GEAR_SUIT_INDEX.filter(
      (e) => e.norm.startsWith(norm) || e.stripped.startsWith(stripped)
    ).map((e) => e.item);
    const singlePrefix = pickSingle(prefixMatches);
    if (singlePrefix) return singlePrefix;
  }

  // 5. Unambiguous substring match
  if (stripped.length >= 3) {
    const subMatches = GEAR_SUIT_INDEX.filter(
      (e) => e.norm.includes(norm) || e.stripped.includes(stripped)
    ).map((e) => e.item);
    const singleSub = pickSingle(subMatches);
    if (singleSub) return singleSub;
  }

  return null;
}

export interface RawCustomGearSlotInput {
  body?: string;
  gloves?: string;
  kit1?: string;
  kit2?: string;
  bodyId?: string;
  glovesId?: string;
  kit1Id?: string;
  kit2Id?: string;
}

/**
 * Resolves a human-authored map of `{ [operatorNameOrId]: { body?, gloves?, kit1?, kit2? } }`
 * into validated `Record<operatorId, CustomGearOverride>` plus any unresolved entries.
 */
export function resolveCustomGearMap(
  raw?: Record<string, RawCustomGearSlotInput>
): { resolved: Record<string, CustomGearOverride>; unresolved: string[] } {
  const resolved: Record<string, CustomGearOverride> = {};
  const unresolved: string[] = [];

  if (!raw || typeof raw !== 'object') {
    return { resolved, unresolved };
  }

  for (const [opInput, slots] of Object.entries(raw)) {
    const op = resolveOperatorInput(opInput);
    if (!op) {
      unresolved.push(`operator:${opInput}`);
      continue;
    }

    if (!slots || typeof slots !== 'object') continue;

    const current: CustomGearOverride = { ...(resolved[op.id] || {}) };
    let changed = false;

    const slotSpecs: ReadonlyArray<{
      slotName: 'body' | 'gloves' | 'kit1' | 'kit2';
      targetKey: keyof CustomGearOverride;
      expectedPart: GearPart;
      rawValue: string | undefined;
    }> = [
      {
        slotName: 'body',
        targetKey: 'bodyId',
        expectedPart: 'body',
        rawValue: slots.body ?? slots.bodyId,
      },
      {
        slotName: 'gloves',
        targetKey: 'glovesId',
        expectedPart: 'gloves',
        rawValue: slots.gloves ?? slots.glovesId,
      },
      {
        slotName: 'kit1',
        targetKey: 'kit1Id',
        expectedPart: 'kit',
        rawValue: slots.kit1 ?? slots.kit1Id,
      },
      {
        slotName: 'kit2',
        targetKey: 'kit2Id',
        expectedPart: 'kit',
        rawValue: slots.kit2 ?? slots.kit2Id,
      },
    ];

    for (const spec of slotSpecs) {
      if (typeof spec.rawValue !== 'string' || !spec.rawValue.trim()) {
        continue;
      }
      const piece = resolveGearPieceInput(spec.rawValue, spec.expectedPart);
      if (piece && piece.part === spec.expectedPart) {
        current[spec.targetKey] = piece.id;
        changed = true;
      } else {
        unresolved.push(`${op.name}.${spec.slotName}:${spec.rawValue}`);
      }
    }

    if (changed) {
      resolved[op.id] = current;
    }
  }

  return { resolved, unresolved };
}

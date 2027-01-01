import assetManifest from '../data/asset-manifest.json';

const OPERATOR_SET = new Set<string>(assetManifest.operators);
const WEAPON_SET = new Set<string>(assetManifest.weapons);
const GEAR_SET = new Set<string>(assetManifest.gear);
const ESSENCE_SET = new Set<string>(assetManifest.essence);
const NPC_SET = new Set<string>((assetManifest as { npc?: string[] }).npc ?? []);

const BASE = (
  (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/'
).replace(/\/?$/, '/');

export function getOperatorIconUrl(opId: string): string | null {
  return OPERATOR_SET.has(opId) ? `${BASE}assets/operators/${opId}.webp` : null;
}

export function getWeaponIconUrl(weaponId: string): string | null {
  return WEAPON_SET.has(weaponId) ? `${BASE}assets/weapons/${weaponId}.webp` : null;
}

export function getGearIconUrl(pieceId: string): string | null {
  return GEAR_SET.has(pieceId) ? `${BASE}assets/gear/${pieceId}.webp` : null;
}

export function getEssenceIconUrl(rarity: 5 | 4 | 3 | 2 = 5): string | null {
  const key = `gem_${rarity}`;
  return ESSENCE_SET.has(key) ? `${BASE}assets/essence/${key}.webp` : null;
}

export function getFionaIconUrl(): string | null {
  return NPC_SET.has('fiona') ? `${BASE}assets/npc/fiona.webp` : null;
}

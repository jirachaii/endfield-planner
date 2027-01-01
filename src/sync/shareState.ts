import {
  OPERATORS_BY_ID,
  PIECES_BY_ID,
  WEAPONS_BY_ID,
} from '../engine/optimizer';
import type {
  CustomGearOverride,
  LevelPreset,
  RoleMode,
  TargetMode,
} from '../types';

export interface ShareBuildPayload {
  controlledId: string;
  teammateIds: string[];
  customWeapons?: Record<string, string>;
  customGear?: Record<string, CustomGearOverride>;
  operatorPotentials?: Record<string, number>;
  weaponPotentials?: Record<string, number>;
  roleMode?: RoleMode;
  targetMode?: TargetMode;
  levelPreset?: LevelPreset;
}

interface ShareWireV1 {
  v: 1;
  c: string;
  t: string[];
  w?: Record<string, string>;
  g?: Record<string, CustomGearOverride>;
  op?: Record<string, number>;
  wp?: Record<string, number>;
  rm?: RoleMode;
  tm?: TargetMode;
  lp?: LevelPreset;
}

function toBase64Url(utf8Text: string): string {
  const bytes = new TextEncoder().encode(utf8Text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token: string): string {
  const base64 = token.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (base64.length % 4)) % 4;
  const padded = base64 + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function clampPot(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.min(5, Math.max(0, Math.round(n)));
}

/**
 * Encodes a squad build & evaluation context into a compact, versioned URL-safe `#s=...` hash.
 * Zero external libraries; synchronous and UTF-8 safe.
 */
export function encodeShareHash(payload: ShareBuildPayload): string {
  const wire: ShareWireV1 = {
    v: 1,
    c: payload.controlledId,
    t: payload.teammateIds.slice(0, 3),
  };

  if (payload.customWeapons) {
    const cleanWeapons: Record<string, string> = {};
    for (const [opId, wpnId] of Object.entries(payload.customWeapons)) {
      if (opId && wpnId && WEAPONS_BY_ID.has(wpnId)) {
        cleanWeapons[opId] = wpnId;
      }
    }
    if (Object.keys(cleanWeapons).length > 0) {
      wire.w = cleanWeapons;
    }
  }

  if (payload.customGear) {
    const cleanGear: Record<string, CustomGearOverride> = {};
    for (const [opId, ov] of Object.entries(payload.customGear)) {
      if (!ov) continue;
      const entry: CustomGearOverride = {};
      if (ov.bodyId && PIECES_BY_ID.has(ov.bodyId)) entry.bodyId = ov.bodyId;
      if (ov.glovesId && PIECES_BY_ID.has(ov.glovesId)) entry.glovesId = ov.glovesId;
      if (ov.kit1Id && PIECES_BY_ID.has(ov.kit1Id)) entry.kit1Id = ov.kit1Id;
      if (ov.kit2Id && PIECES_BY_ID.has(ov.kit2Id)) entry.kit2Id = ov.kit2Id;
      if (Object.keys(entry).length > 0) {
        cleanGear[opId] = entry;
      }
    }
    if (Object.keys(cleanGear).length > 0) {
      wire.g = cleanGear;
    }
  }

  if (payload.operatorPotentials) {
    const cleanOpPots: Record<string, number> = {};
    for (const [opId, pot] of Object.entries(payload.operatorPotentials)) {
      const p = clampPot(pot);
      if (p > 0 && OPERATORS_BY_ID.has(opId)) {
        cleanOpPots[opId] = p;
      }
    }
    if (Object.keys(cleanOpPots).length > 0) {
      wire.op = cleanOpPots;
    }
  }

  if (payload.weaponPotentials) {
    const cleanWpnPots: Record<string, number> = {};
    for (const [wpnId, pot] of Object.entries(payload.weaponPotentials)) {
      const p = clampPot(pot);
      if (p > 0 && WEAPONS_BY_ID.has(wpnId)) {
        cleanWpnPots[wpnId] = p;
      }
    }
    if (Object.keys(cleanWpnPots).length > 0) {
      wire.wp = cleanWpnPots;
    }
  }

  if (payload.roleMode) wire.rm = payload.roleMode;
  if (payload.targetMode) wire.tm = payload.targetMode;
  if (payload.levelPreset) wire.lp = payload.levelPreset;

  return `#s=${toBase64Url(JSON.stringify(wire))}`;
}

/**
 * Decodes a `#s=...` share hash (or full URL containing `#s=...`) back into a validated `ShareBuildPayload`.
 * Returns `null` safely if absent, malformed, or referencing unknown operator IDs.
 */
export function decodeShareHash(hash: string): ShareBuildPayload | null {
  if (!hash || typeof hash !== 'string') return null;
  let token = hash.trim();
  const hashIdx = token.indexOf('#');
  if (hashIdx >= 0) {
    token = token.slice(hashIdx + 1);
  }
  if (token.startsWith('s=')) {
    token = token.slice(2);
  } else if (token.includes('s=')) {
    const params = new URLSearchParams(token);
    token = params.get('s') || '';
  }
  token = token.trim();
  if (!token) return null;

  try {
    const rawJson = fromBase64Url(token);
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.v !== undefined && parsed.v !== 1) return null;

    const controlledId = String(parsed.c ?? parsed.controlledId ?? '');
    if (!OPERATORS_BY_ID.has(controlledId)) return null;

    const rawTeammates = parsed.t ?? parsed.teammateIds;
    if (!Array.isArray(rawTeammates)) return null;

    const teammateIds: string[] = [];
    for (const id of rawTeammates) {
      const s = String(id ?? '');
      if (
        s &&
        s !== controlledId &&
        OPERATORS_BY_ID.has(s) &&
        !teammateIds.includes(s)
      ) {
        teammateIds.push(s);
      }
      if (teammateIds.length === 3) break;
    }

    const customWeapons: Record<string, string> = {};
    const rawWeapons = (parsed.w ?? parsed.customWeapons) as
      | Record<string, unknown>
      | undefined;
    if (rawWeapons && typeof rawWeapons === 'object') {
      for (const [opId, wpnId] of Object.entries(rawWeapons)) {
        if (
          OPERATORS_BY_ID.has(opId) &&
          typeof wpnId === 'string' &&
          WEAPONS_BY_ID.has(wpnId)
        ) {
          customWeapons[opId] = wpnId;
        }
      }
    }

    const customGear: Record<string, CustomGearOverride> = {};
    const rawGear = (parsed.g ?? parsed.customGear) as
      | Record<string, unknown>
      | undefined;
    if (rawGear && typeof rawGear === 'object') {
      for (const [opId, rawOv] of Object.entries(rawGear)) {
        if (!OPERATORS_BY_ID.has(opId) || !rawOv || typeof rawOv !== 'object') {
          continue;
        }
        const ov = rawOv as Record<string, unknown>;
        const cleanOv: CustomGearOverride = {};
        if (typeof ov.bodyId === 'string' && PIECES_BY_ID.has(ov.bodyId)) {
          cleanOv.bodyId = ov.bodyId;
        }
        if (typeof ov.glovesId === 'string' && PIECES_BY_ID.has(ov.glovesId)) {
          cleanOv.glovesId = ov.glovesId;
        }
        if (typeof ov.kit1Id === 'string' && PIECES_BY_ID.has(ov.kit1Id)) {
          cleanOv.kit1Id = ov.kit1Id;
        }
        if (typeof ov.kit2Id === 'string' && PIECES_BY_ID.has(ov.kit2Id)) {
          cleanOv.kit2Id = ov.kit2Id;
        }
        if (Object.keys(cleanOv).length > 0) {
          customGear[opId] = cleanOv;
        }
      }
    }

    const operatorPotentials: Record<string, number> = {};
    const rawOpPots = (parsed.op ?? parsed.operatorPotentials) as
      | Record<string, unknown>
      | undefined;
    if (rawOpPots && typeof rawOpPots === 'object') {
      for (const [opId, pot] of Object.entries(rawOpPots)) {
        if (OPERATORS_BY_ID.has(opId)) {
          operatorPotentials[opId] = clampPot(pot);
        }
      }
    }

    const weaponPotentials: Record<string, number> = {};
    const rawWpnPots = (parsed.wp ?? parsed.weaponPotentials) as
      | Record<string, unknown>
      | undefined;
    if (rawWpnPots && typeof rawWpnPots === 'object') {
      for (const [wpnId, pot] of Object.entries(rawWpnPots)) {
        if (WEAPONS_BY_ID.has(wpnId)) {
          weaponPotentials[wpnId] = clampPot(pot);
        }
      }
    }

    const rawRoleMode = parsed.rm ?? parsed.roleMode;
    const roleMode: RoleMode | undefined =
      rawRoleMode === 'pilot' || rawRoleMode === 'auto_pilot'
        ? rawRoleMode
        : undefined;

    const rawTargetMode = parsed.tm ?? parsed.targetMode;
    const targetMode: TargetMode | undefined =
      rawTargetMode === 'boss' || rawTargetMode === 'aoe'
        ? rawTargetMode
        : undefined;

    const rawLevelPreset = parsed.lp ?? parsed.levelPreset;
    const levelPreset: LevelPreset | undefined =
      rawLevelPreset === 'lv90' || rawLevelPreset === 'lv80'
        ? rawLevelPreset
        : undefined;

    return {
      controlledId,
      teammateIds,
      customWeapons,
      customGear,
      operatorPotentials,
      weaponPotentials,
      roleMode,
      targetMode,
      levelPreset,
    };
  } catch {
    return null;
  }
}

/**
 * Normalizes a 6-character transfer code into `ABC-123` display format.
 */
export function formatTransferCodeInput(input: string): string {
  const clean = input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)}-${clean.slice(3, 6)}`;
}

/**
 * Uploads planner state to `POST /api/transfer` and returns a 15-minute `ABC-123` transfer code.
 */
export async function createTransferCode(
  statePayload: unknown
): Promise<{ code: string; expiresInSec: number }> {
  const res = await fetch('/api/transfer', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ payload: statePayload }),
  });

  let data: Record<string, unknown> | null = null;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new Error(`Transfer service error (HTTP ${res.status}).`);
  }

  if (!res.ok || !data || typeof data.code !== 'string') {
    const errMsg = data?.error;
    throw new Error(
      typeof errMsg === 'string' && errMsg
        ? errMsg
        : `Transfer service error (HTTP ${res.status}).`
    );
  }

  return {
    code: data.code,
    expiresInSec:
      typeof data.expiresInSec === 'number' && Number.isFinite(data.expiresInSec)
        ? data.expiresInSec
        : 900,
  };
}

/**
 * Redeems a 15-minute `ABC-123` transfer code via `GET /api/transfer?code=...`.
 */
export async function redeemTransferCode(code: string): Promise<unknown> {
  const clean = code.toUpperCase().replace(/[\s-]+/g, '');
  if (clean.length !== 6) {
    throw new Error('Enter a valid 6-character transfer code (e.g. K7P-492).');
  }

  const res = await fetch(`/api/transfer?code=${encodeURIComponent(clean)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  let data: Record<string, unknown> | null = null;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new Error(`Transfer redeem failed (HTTP ${res.status}).`);
  }

  if (!res.ok || !data || !('payload' in data)) {
    const errMsg = data?.error;
    throw new Error(
      typeof errMsg === 'string' && errMsg
        ? errMsg
        : `Transfer redeem failed (HTTP ${res.status}).`
    );
  }

  return data.payload;
}

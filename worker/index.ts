/**
 * Arknights: Endfield Protocol Terminal — Cloudflare Worker Entrypoint
 *
 * Strictly Web-standard APIs only (`fetch`, `crypto.subtle`, `crypto.getRandomValues`,
 * and pure-JS RFC 1321 MD5 for SKPORT V2 request signing). Zero Node.js dependencies;
 * runs natively on Cloudflare Workers without `nodejs_compat`.
 *
 * Security & Privacy Invariants:
 * - `/api/skport` is 100% stateless in-memory token exchange.
 * - NEVER log, store, cache, or echo SKPORT tokens, OAuth codes, `cred`, or signing salts.
 */

import type { CopilotRoomCreateResponse } from '../src/copilot/copilotTypes';
import {
  CopilotRoom,
  type DurableObjectNamespaceLike,
  ROOM_TTL_MS,
  generateRoomId,
  generateSecret128,
  isValidRoomId,
  mintPairToken,
} from './copilotRoom';
import { COPILOT_CORS_HEADERS, handleMcpRequest } from './mcpServer';

export { CopilotRoom };

export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  TRANSFER_KV?: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
    delete(key: string): Promise<void>;
  };
  COPILOT_ROOM?: DurableObjectNamespaceLike;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

const ENKA_USER_AGENT = 'EndminDev/1.0 (+https://endmin.dev)';
const SKPORT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36';
const SKPORT_APP_CODE = '6eb76d4e13aa36e6';

const TRANSFER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 unambiguous chars
const TRANSFER_TTL_SEC = 900; // 15 minutes
const MAX_TRANSFER_BYTES = 128 * 1024; // 128 KB
const MAX_SKPORT_BODY_BYTES = 16 * 1024; // 16 KB

const UID_REGEX = /^\d{6,15}$/;

// Precomputed RFC 1321 MD5 constants
const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = new Uint32Array(64);
for (let i = 0; i < 64; i++) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
}

/**
 * Pure-JS RFC 1321 MD5 returning 32-char lowercase hex.
 * Used exclusively to finish SKPORT's `MD5(HEX(HMAC-SHA256(...)))` V2 request signature.
 */
export function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const len = bytes.length;
  const paddedLen = (((len + 8) >>> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[len] = 0x80;

  const bitLenLow = (len << 3) >>> 0;
  const bitLenHigh = (len >>> 29) >>> 0;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLenLow, true);
  view.setUint32(paddedLen - 4, bitLenHigh, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const m = new Uint32Array(16);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      m[j] = view.getUint32(offset + j * 4, true);
    }

    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;

    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }

      const temp = d;
      d = c;
      c = b;
      const sum = (a + f + MD5_K[i] + m[g]) | 0;
      const s = MD5_SHIFTS[i];
      b = (b + ((sum << s) | (sum >>> (32 - s)))) | 0;
      a = temp;
    }

    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);

  return bytesToHex(out);
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function hmacSha256Hex(keyStr: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(keyStr),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export async function signSkportV2(
  reqPath: string,
  queryOrBody: string,
  timestamp: string,
  salt: string
): Promise<string> {
  const headerJson = JSON.stringify({
    platform: '3',
    timestamp: String(timestamp),
    dId: '',
    vName: '1.0.0',
  });
  const raw = `${reqPath}${queryOrBody}${timestamp}${headerJson}`;
  const hmacHex = await hmacSha256Hex(salt, raw);
  return md5Hex(hmacHex);
}

const API_SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

const VALID_TRANSFER_KEYS = new Set([
  'ownedOperators',
  'ownedWeapons',
  'operatorPotentials',
  'weaponPotentials',
  'operatorInvestments',
  'baseline',
  'savedPresets',
  'dijiangSettings',
  'outpostSettings',
  'playerInfo',
  'detail',
  'source',
  'version',
]);

function isSameOriginRequest(request: Request, url: URL): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  if (origin === url.origin) return true;
  try {
    const o = new URL(origin);
    if (
      (o.hostname === 'localhost' || o.hostname === '127.0.0.1') &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...API_SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function extractSkportAccountToken(input: unknown): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        data?: { content?: unknown; token?: unknown };
        content?: unknown;
        token?: unknown;
      };
      const inner =
        parsed?.data?.content ?? parsed?.data?.token ?? parsed?.content ?? parsed?.token;
      if (typeof inner === 'string') {
        return inner.trim().replace(/^"+|"+$/g, '');
      }
    } catch {
      return '';
    }
  }
  return trimmed.replace(/^"+|"+$/g, '');
}

function skportBaseHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'User-Agent': SKPORT_USER_AGENT,
    Origin: 'https://game.skport.com',
    Referer: 'https://game.skport.com/',
    'sk-language': 'en',
    ...extra,
  };
}

function generateTransferKey(): { rawKey: string; formattedCode: string } {
  const rand = new Uint8Array(6);
  crypto.getRandomValues(rand);
  let chars = '';
  for (let i = 0; i < 6; i++) {
    // TRANSFER_ALPHABET.length === 32 (2^5), zero modulo bias
    chars += TRANSFER_ALPHABET[rand[i] & 31];
  }
  return {
    rawKey: chars,
    formattedCode: `${chars.slice(0, 3)}-${chars.slice(3, 6)}`,
  };
}

async function readBoundedText(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const contentLength = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Request payload exceeds ${Math.round(maxBytes / 1024)} KB limit.`,
    };
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Request payload exceeds ${Math.round(maxBytes / 1024)} KB limit.`,
    };
  }
  return { ok: true, text: new TextDecoder().decode(buf) };
}

async function handleEnkaGet(url: URL): Promise<Response> {
  const uid = (url.searchParams.get('uid') || '').trim();
  if (!UID_REGEX.test(uid)) {
    return jsonResponse(
      { error: 'Invalid UID — enter a 6 to 15 digit numeric Endfield UID.' },
      400,
      { 'Cache-Control': 'no-store' }
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(`https://enka.network/api/ef/uid/${uid}`, {
      method: 'GET',
      headers: {
        'User-Agent': ENKA_USER_AGENT,
        Accept: 'application/json',
      },
    });
  } catch {
    return jsonResponse(
      { error: 'Game maintenance or Enka unavailable' },
      502,
      { 'Cache-Control': 'no-store' }
    );
  }

  if (upstream.status === 404) {
    return jsonResponse(
      { error: 'UID not found — verify your UID and ensure your Business Card showcase is public.' },
      404,
      { 'Cache-Control': 'no-store' }
    );
  }
  if (upstream.status === 429) {
    return jsonResponse(
      { error: 'Enka rate limit — wait a moment' },
      429,
      { 'Cache-Control': 'no-store' }
    );
  }
  if (upstream.status === 424 || upstream.status >= 500) {
    return jsonResponse(
      { error: 'Game maintenance or Enka unavailable' },
      upstream.status === 424 ? 424 : 502,
      { 'Cache-Control': 'no-store' }
    );
  }
  if (!upstream.ok) {
    return jsonResponse(
      { error: `Enka returned HTTP ${upstream.status}.` },
      upstream.status,
      { 'Cache-Control': 'no-store' }
    );
  }

  let data: Record<string, unknown>;
  try {
    data = (await upstream.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(
      { error: 'Game maintenance or Enka unavailable' },
      502,
      { 'Cache-Control': 'no-store' }
    );
  }

  const rawTtl = Number(data?.ttl);
  const ttl =
    Number.isFinite(rawTtl) && rawTtl > 0
      ? Math.min(Math.max(Math.floor(rawTtl), 10), 3600)
      : 60;

  return jsonResponse(data, 200, {
    'Cache-Control': `public, max-age=${ttl}`,
  });
}

async function handleSkportPost(request: Request): Promise<Response> {
  const noStore = { 'Cache-Control': 'no-store' };
  const bodyRead = await readBoundedText(request, MAX_SKPORT_BODY_BYTES);
  if (!bodyRead.ok) {
    return jsonResponse({ error: bodyRead.error }, bodyRead.status, noStore);
  }

  let rawTokenInput = '';
  try {
    const parsed = JSON.parse(bodyRead.text) as {
      token?: unknown;
      data?: { content?: unknown };
      content?: unknown;
    };
    if (typeof parsed?.token === 'string') {
      rawTokenInput = parsed.token;
    } else if (typeof parsed?.data?.content === 'string') {
      rawTokenInput = parsed.data.content;
    } else if (typeof parsed?.content === 'string') {
      rawTokenInput = parsed.content;
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, noStore);
  }

  const accountToken = extractSkportAccountToken(rawTokenInput);
  if (!accountToken) {
    return jsonResponse(
      {
        error:
          'Missing SKPORT token. Paste the JSON or "content" token from web-api.skport.com/cookie_store/account_token.',
      },
      400,
      noStore
    );
  }

  try {
    // 1. Exchange account token via Gryphline OAuth grant (stateless, never logged)
    const grantRes = await fetch('https://as.gryphline.com/user/oauth2/v2/grant', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': SKPORT_USER_AGENT,
        'x-language': 'en',
      },
      body: JSON.stringify({
        token: accountToken,
        appCode: SKPORT_APP_CODE,
        type: 0,
      }),
    });
    const grantJson = (await grantRes.json()) as {
      status?: number;
      msg?: string;
      data?: { code?: string };
    };
    const oauthCode = grantJson?.data?.code;
    if (!oauthCode) {
      return jsonResponse(
        {
          error:
            'SKPORT token expired or invalid. Sign in at skport.com and copy a fresh account_token JSON.',
        },
        401,
        noStore
      );
    }

    // 2. Exchange OAuth code for SKPORT session `cred` and signing `token` (salt)
    const credRes = await fetch(
      'https://zonai.skport.com/web/v1/user/auth/generate_cred_by_code',
      {
        method: 'POST',
        headers: skportBaseHeaders(),
        body: JSON.stringify({ kind: 1, code: oauthCode }),
      }
    );
    const credJson = (await credRes.json()) as {
      code?: number;
      message?: string;
      data?: { cred?: string; token?: string };
    };
    const cred = credJson?.data?.cred;
    let salt = credJson?.data?.token;
    if (!cred) {
      return jsonResponse(
        { error: 'SKPORT credential exchange failed. Please refresh your skport.com login.' },
        401,
        noStore
      );
    }

    // 3. Fallback refresh if signing salt was omitted
    if (!salt) {
      const refRes = await fetch('https://zonai.skport.com/web/v1/auth/refresh', {
        method: 'GET',
        headers: skportBaseHeaders({ cred }),
      });
      const refJson = (await refRes.json()) as { data?: { token?: string } };
      salt = refJson?.data?.token;
    }
    if (!salt) {
      return jsonResponse(
        { error: 'Unable to retrieve SKPORT V2 signing salt.' },
        502,
        noStore
      );
    }

    const skportSignedGet = async (
      reqPath: string,
      query = '',
      extraHeaders: Record<string, string> = {}
    ): Promise<Record<string, unknown>> => {
      const ts = String(Math.floor(Date.now() / 1000));
      const sign = await signSkportV2(reqPath, query, ts, salt!);
      const targetUrl = `https://zonai.skport.com${reqPath}${query ? `?${query}` : ''}`;
      const res = await fetch(targetUrl, {
        method: 'GET',
        headers: skportBaseHeaders({
          cred,
          platform: '3',
          timestamp: ts,
          vName: '1.0.0',
          sign,
          ...extraHeaders,
        }),
      });
      return (await res.json()) as Record<string, unknown>;
    };

    // 4a. Fetch bound Endfield player role
    const bindJson = (await skportSignedGet('/api/v1/game/player/binding')) as {
      data?: {
        list?: Array<{
          appCode?: string;
          bindingList?: Array<{
            defaultRole?: Record<string, unknown>;
            roles?: Array<Record<string, unknown>>;
          }>;
        }>;
      };
    };

    const efApp = (bindJson?.data?.list || []).find((a) => a?.appCode === 'endfield');
    let rawRole: Record<string, unknown> | undefined;
    for (const b of efApp?.bindingList || []) {
      rawRole = b?.defaultRole || b?.roles?.[0];
      if (rawRole) break;
    }

    if (!rawRole || !rawRole.roleId) {
      return jsonResponse(
        { error: 'No bound Arknights: Endfield character found on this SKPORT account.' },
        404,
        noStore
      );
    }

    const role = {
      roleId: String(rawRole.roleId),
      serverId: String(rawRole.serverId ?? ''),
      nickname: String(rawRole.nickname ?? ''),
      level: typeof rawRole.level === 'number' ? rawRole.level : Number(rawRole.level) || undefined,
      serverName: rawRole.serverName ? String(rawRole.serverName) : undefined,
    };

    // 4b. Fetch full Endfield card/detail (all owned operators, weapons, skills, gear, stamina)
    const query = `roleId=${encodeURIComponent(role.roleId)}&serverId=${encodeURIComponent(role.serverId)}`;
    const cardJson = (await skportSignedGet('/api/v1/game/endfield/card/detail', query, {
      'sk-game-role': `3_${role.roleId}_${role.serverId}`,
    })) as {
      code?: number;
      message?: string;
      data?: { detail?: Record<string, unknown> };
    };

    const detail = cardJson?.data?.detail;
    if (!detail) {
      return jsonResponse(
        {
          error:
            cardJson?.message ||
            'SKPORT card/detail returned empty data. Ensure your Endfield battle record is accessible on SKPORT.',
        },
        502,
        noStore
      );
    }

    return jsonResponse({ role, detail }, 200, noStore);
  } catch {
    return jsonResponse(
      { error: 'Upstream SKPORT service unreachable or returned an invalid response.' },
      502,
      noStore
    );
  }
}

async function handleTransfer(request: Request, url: URL, env: Env): Promise<Response> {
  const noStore = { 'Cache-Control': 'no-store' };
  if (!env.TRANSFER_KV) {
    return jsonResponse(
      {
        error:
          'Transfer KV not configured on this deployment. Use Share Link or Export JSON instead.',
      },
      503,
      noStore
    );
  }

  if (request.method === 'POST') {
    const bodyRead = await readBoundedText(request, MAX_TRANSFER_BYTES);
    if (!bodyRead.ok) {
      return jsonResponse({ error: bodyRead.error }, bodyRead.status, noStore);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyRead.text);
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400, noStore);
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse({ error: 'Transfer payload must be a JSON object.' }, 400, noStore);
    }

    const unwrapped =
      'payload' in (parsed as Record<string, unknown>) &&
      Object.keys(parsed as Record<string, unknown>).length === 1
        ? (parsed as { payload: unknown }).payload
        : parsed;

    if (
      !unwrapped ||
      typeof unwrapped !== 'object' ||
      Array.isArray(unwrapped) ||
      !Object.keys(unwrapped as Record<string, unknown>).some((k) =>
        VALID_TRANSFER_KEYS.has(k)
      )
    ) {
      return jsonResponse(
        { error: 'Transfer payload must be a valid Endmin.dev roster or sync manifest.' },
        400,
        noStore
      );
    }

    const serialized = JSON.stringify(unwrapped);
    if (new TextEncoder().encode(serialized).byteLength > MAX_TRANSFER_BYTES) {
      return jsonResponse({ error: 'Transfer payload exceeds 128 KB limit.' }, 413, noStore);
    }

    let chosen = generateTransferKey();
    for (let attempt = 0; attempt < 3; attempt++) {
      const existing = await env.TRANSFER_KV.get(`xfer:${chosen.rawKey}`);
      if (!existing) break;
      chosen = generateTransferKey();
    }

    await env.TRANSFER_KV.put(`xfer:${chosen.rawKey}`, serialized, {
      expirationTtl: TRANSFER_TTL_SEC,
    });

    return jsonResponse(
      { code: chosen.formattedCode, expiresInSec: TRANSFER_TTL_SEC },
      200,
      noStore
    );
  }

  if (request.method === 'GET') {
    const rawCode = (url.searchParams.get('code') || '')
      .toUpperCase()
      .replace(/[\s-]+/g, '');
    if (!/^[A-Z0-9]{6}$/.test(rawCode)) {
      return jsonResponse({ error: 'Code expired or not found' }, 404, noStore);
    }

    const stored = await env.TRANSFER_KV.get(`xfer:${rawCode}`);
    if (!stored) {
      return jsonResponse({ error: 'Code expired or not found' }, 404, noStore);
    }

    try {
      return jsonResponse({ payload: JSON.parse(stored) }, 200, noStore);
    } catch {
      return jsonResponse({ error: 'Code expired or not found' }, 404, noStore);
    }
  }

  return jsonResponse({ error: 'Method not allowed' }, 405, noStore);
}

async function handleCopilotCreate(env: Env): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' };
  if (!env.COPILOT_ROOM) {
    return jsonResponse(
      {
        error:
          'AI Co-Pilot Durable Object (`COPILOT_ROOM`) is not configured on this deployment.',
      },
      503,
      headers
    );
  }

  const roomId = generateRoomId();
  const browserSecret = generateSecret128();
  const pairToken = mintPairToken(roomId);
  const createdAt = new Date().toISOString();

  const stub = env.COPILOT_ROOM.get(env.COPILOT_ROOM.idFromName(roomId));
  let initRes: Response;
  try {
    initRes = await stub.fetch('https://copilot-room/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId, browserSecret, pairToken, createdAt }),
    });
  } catch {
    return jsonResponse(
      { error: 'Failed to initialize Co-Pilot Durable Object room.' },
      502,
      headers
    );
  }

  if (!initRes.ok) {
    return jsonResponse(
      { error: `Co-Pilot room initialization failed (HTTP ${initRes.status}).` },
      502,
      headers
    );
  }

  const payload: CopilotRoomCreateResponse = {
    roomId,
    browserSecret,
    pairToken,
    wsPath: `/api/copilot/ws?room=${encodeURIComponent(roomId)}&secret=${encodeURIComponent(browserSecret)}`,
    expiresInSec: Math.floor(ROOM_TTL_MS / 1000),
  };

  return jsonResponse(payload, 200, headers);
}

async function handleCopilotWs(
  request: Request,
  url: URL,
  env: Env
): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' };
  if (!env.COPILOT_ROOM) {
    return jsonResponse(
      {
        error:
          'AI Co-Pilot Durable Object (`COPILOT_ROOM`) is not configured on this deployment.',
      },
      503,
      headers
    );
  }

  const room = (url.searchParams.get('room') || '').trim();
  const secret = (url.searchParams.get('secret') || '').trim();
  if (!isValidRoomId(room) || secret.length < 16) {
    return jsonResponse(
      { error: 'Missing or invalid `room` or `secret` query parameters.' },
      400,
      headers
    );
  }

  const stub = env.COPILOT_ROOM.get(env.COPILOT_ROOM.idFromName(room));
  const doUrl = new URL('https://copilot-room/ws');
  doUrl.searchParams.set('secret', secret);

  return stub.fetch(
    new Request(doUrl.toString(), {
      method: request.method,
      headers: request.headers,
    })
  );
}

export default {
  async fetch(request: Request, env: Env, _ctx?: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/mcp') {
      return handleMcpRequest(request, env);
    }

    if (pathname.startsWith('/api/copilot/')) {
      if (!isSameOriginRequest(request, url)) {
        return jsonResponse(
          { error: 'Cross-origin requests to /api/copilot/* are not permitted.' },
          403,
          { 'Cache-Control': 'no-store' }
        );
      }
      if (pathname === '/api/copilot/create') {
        if (request.method !== 'POST') {
          return jsonResponse({ error: 'Method not allowed' }, 405, {
            'Cache-Control': 'no-store',
          });
        }
        return handleCopilotCreate(env);
      }
      if (pathname === '/api/copilot/ws') {
        if (request.method !== 'GET') {
          return jsonResponse({ error: 'Method not allowed' }, 405, {
            'Cache-Control': 'no-store',
          });
        }
        return handleCopilotWs(request, url, env);
      }
    }

    if (pathname === '/api/enka') {
      if (request.method !== 'GET') {
        return jsonResponse({ error: 'Method not allowed' }, 405, { 'Cache-Control': 'no-store' });
      }
      return handleEnkaGet(url);
    }

    if (pathname === '/api/skport') {
      if (!isSameOriginRequest(request, url)) {
        return jsonResponse(
          { error: 'Cross-origin requests to /api/skport are not permitted.' },
          403,
          { 'Cache-Control': 'no-store' }
        );
      }
      if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed' }, 405, { 'Cache-Control': 'no-store' });
      }
      return handleSkportPost(request);
    }

    if (pathname === '/api/transfer') {
      if (request.method === 'POST' && !isSameOriginRequest(request, url)) {
        return jsonResponse(
          { error: 'Cross-origin POST requests to /api/transfer are not permitted.' },
          403,
          { 'Cache-Control': 'no-store' }
        );
      }
      return handleTransfer(request, url, env);
    }

    if (pathname.startsWith('/api/')) {
      return jsonResponse({ error: 'API route not found' }, 404, { 'Cache-Control': 'no-store' });
    }

    // Canonical no-trailing-slash redirects for our 4 primary sub-routes
    if (
      pathname === '/squad/' ||
      pathname === '/manifest/' ||
      pathname === '/meta/' ||
      pathname === '/base/'
    ) {
      const cleanUrl = new URL(request.url);
      cleanUrl.pathname = pathname.slice(0, -1);
      return Response.redirect(cleanUrl.toString(), 301);
    }

    // Static assets & pre-rendered SEO routes via Cloudflare Workers Static Assets binding
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};

/**
 * Arknights: Endfield Protocol Terminal — AI Co-Pilot Durable Object (`CopilotRoom`)
 *
 * Manages a single ephemeral browser <-> AI MCP pairing room backed by Durable Object
 * SQLite storage and the Cloudflare WebSocket Hibernation API.
 *
 * Security & Routing Invariants:
 * - Zero central KV lookups: `roomId` is encoded inside both `ef_pair_<roomId>.<secret>`
 *   and `ef_sess_<roomId>.<secret>` tokens, routing directly to `COPILOT_ROOM.idFromName(roomId)`.
 * - Single-client burn-on-use pairing lock: claiming a room immediately burns `pairToken`
 *   and rejects all subsequent `/claim` attempts with HTTP 403 until the user rotates/disconnects.
 * - Constant-time secret comparisons prevent timing side-channels.
 * - Zero `@cloudflare/workers-types` dependency: minimal local structural interfaces keep
 *   strict TypeScript compilation clean across both Vite and Cloudflare builds.
 */

import type {
  CopilotClientMessage,
  CopilotCommandMessage,
  CopilotLiveToolName,
  CopilotServerEvent,
} from '../src/copilot/copilotTypes';

// ── Minimal Cloudflare Runtime Interfaces (zero external @cloudflare/workers-types) ──

export interface DurableObjectIdLike {
  toString(): string;
  equals?(other: DurableObjectIdLike): boolean;
  name?: string;
}

export interface DurableObjectStubLike {
  id?: DurableObjectIdLike;
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): DurableObjectIdLike;
  get(id: DurableObjectIdLike): DurableObjectStubLike;
}

export interface CfWebSocket {
  accept?(): void;
  send(message: string | ArrayBuffer | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  readyState?: number;
  addEventListener?(
    type: 'message' | 'close' | 'error',
    listener: (event: unknown) => void
  ): void;
  serializeAttachment?(value: unknown): void;
  deserializeAttachment?(): unknown;
}

interface CfWebSocketPairInstance {
  0: CfWebSocket;
  1: CfWebSocket;
}

type CfWebSocketPairCtor = new () => CfWebSocketPairInstance;

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  deleteAll(): Promise<void>;
  setAlarm(scheduledTime: number | Date): Promise<void>;
  getAlarm?(): Promise<number | null>;
  deleteAlarm?(): Promise<void>;
}

export interface DurableObjectStateLike {
  id: DurableObjectIdLike;
  storage: DurableObjectStorageLike;
  acceptWebSocket?(ws: CfWebSocket, tags?: string[]): void;
  getWebSockets?(tag?: string): CfWebSocket[];
  blockConcurrencyWhile?<T>(callback: () => Promise<T>): Promise<T>;
}

// ── Constants & Token Helpers ──

export const ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const DISCONNECT_GRACE_MS = 2 * 60 * 1000; // 2 minutes for tab refresh/reconnect
export const COMMAND_TIMEOUT_MS = 12_000; // 12 seconds

const ROOM_STORAGE_KEY = 'copilot_room_state';
const ROOM_ID_REGEX = /^[A-Za-z0-9_-]{8,32}$/;
const PAIR_TOKEN_REGEX = /^ef_pair_([A-Za-z0-9_-]{8,32})\.([A-Za-z0-9_-]{16,64})$/;
const SESSION_TOKEN_REGEX = /^ef_sess_([A-Za-z0-9_-]{8,32})\.([A-Za-z0-9_-]{16,64})$/;

const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function generateBase64Url(numBytes: number): string {
  const bytes = new Uint8Array(numBytes);
  crypto.getRandomValues(bytes);
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      BASE64URL_ALPHABET[(n >>> 18) & 63] +
      BASE64URL_ALPHABET[(n >>> 12) & 63] +
      BASE64URL_ALPHABET[(n >>> 6) & 63] +
      BASE64URL_ALPHABET[n & 63];
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = bytes[i] << 16;
    out +=
      BASE64URL_ALPHABET[(n >>> 18) & 63] +
      BASE64URL_ALPHABET[(n >>> 12) & 63];
  } else if (rem === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out +=
      BASE64URL_ALPHABET[(n >>> 18) & 63] +
      BASE64URL_ALPHABET[(n >>> 12) & 63] +
      BASE64URL_ALPHABET[(n >>> 6) & 63];
  }
  return out;
}

/** 12-char random base64url room identifier (72 bits entropy). */
export function generateRoomId(): string {
  return generateBase64Url(9);
}

/** 22-char random base64url secret (128 bits entropy). */
export function generateSecret128(): string {
  return generateBase64Url(16);
}

export function isValidRoomId(roomId: string): boolean {
  return ROOM_ID_REGEX.test(roomId);
}

export function mintPairToken(roomId: string): string {
  return `ef_pair_${roomId}.${generateSecret128()}`;
}

export function mintSessionToken(roomId: string): string {
  return `ef_sess_${roomId}.${generateSecret128()}`;
}

export function mintStandaloneSessionId(): string {
  return `ef_stand_${generateSecret128()}`;
}

export function parsePairToken(token: string): { roomId: string; secret: string } | null {
  const match = PAIR_TOKEN_REGEX.exec(token.trim());
  if (!match) return null;
  return { roomId: match[1], secret: match[2] };
}

export function parseSessionToken(
  token: string
): { roomId: string; secret: string } | null {
  const match = SESSION_TOKEN_REGEX.exec(token.trim());
  if (!match) return null;
  return { roomId: match[1], secret: match[2] };
}

export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

// ── Durable Object State & Pending Reply Tracking ──

interface StoredRoomState {
  roomId: string;
  browserSecret: string;
  pairToken: string | null;
  mcpSessionId: string | null;
  clientName: string | null;
  createdAt: string;
  pairedAt: string | null;
  expiresAtMs: number;
}

interface CommandReplyOutcome {
  ok: boolean;
  result?: unknown;
  error?: string;
  httpStatus?: number;
}

interface PendingCommand {
  resolve: (outcome: CommandReplyOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
}

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function sanitizeClientName(raw: unknown): string {
  if (typeof raw !== 'string') return 'AI Co-Pilot';
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 64);
  return cleaned || 'AI Co-Pilot';
}

function decodeWsMessage(message: string | ArrayBuffer): string | null {
  if (typeof message === 'string') return message;
  if (message instanceof ArrayBuffer) {
    return new TextDecoder().decode(message);
  }
  return null;
}

// ── CopilotRoom Durable Object ──

export class CopilotRoom {
  private readonly ctx: DurableObjectStateLike;
  private readonly env: unknown;
  private cachedState: StoredRoomState | null = null;
  private fallbackWs: CfWebSocket | null = null;
  private readonly pendingReplies = new Map<string, PendingCommand>();

  constructor(ctx: DurableObjectStateLike, env: unknown) {
    this.ctx = ctx;
    this.env = env;
  }

  private async loadState(): Promise<StoredRoomState | null> {
    if (this.cachedState) {
      if (Date.now() > this.cachedState.expiresAtMs) {
        await this.destroyRoom('Room expired');
        return null;
      }
      return this.cachedState;
    }

    const stored = await this.ctx.storage.get<StoredRoomState>(ROOM_STORAGE_KEY);
    if (!stored) return null;
    if (Date.now() > stored.expiresAtMs) {
      await this.destroyRoom('Room expired');
      return null;
    }
    this.cachedState = stored;
    return stored;
  }

  private async saveState(state: StoredRoomState): Promise<void> {
    this.cachedState = state;
    await this.ctx.storage.put(ROOM_STORAGE_KEY, state);
  }

  private getOpenSockets(): CfWebSocket[] {
    if (typeof this.ctx.getWebSockets === 'function') {
      const hibernated = this.ctx.getWebSockets();
      if (hibernated.length > 0) return hibernated;
    }
    if (this.fallbackWs) {
      // readyState 1 === OPEN (if exposed)
      if (this.fallbackWs.readyState === undefined || this.fallbackWs.readyState === 1) {
        return [this.fallbackWs];
      }
      this.fallbackWs = null;
    }
    return [];
  }

  private getActiveBrowserSocket(): CfWebSocket | null {
    const sockets = this.getOpenSockets();
    return sockets.length > 0 ? sockets[sockets.length - 1] : null;
  }

  private sendToSocket(ws: CfWebSocket, event: CopilotServerEvent): boolean {
    try {
      ws.send(JSON.stringify(event));
      return true;
    } catch {
      return false;
    }
  }

  private broadcastToBrowser(event: CopilotServerEvent): void {
    for (const ws of this.getOpenSockets()) {
      this.sendToSocket(ws, event);
    }
  }

  private rejectAllPending(error: string, httpStatus = 503): void {
    for (const [reqId, pending] of this.pendingReplies.entries()) {
      clearTimeout(pending.timer);
      this.pendingReplies.delete(reqId);
      pending.resolve({ ok: false, error, httpStatus });
    }
  }

  private async destroyRoom(reason: string): Promise<void> {
    this.rejectAllPending(reason, 503);
    for (const ws of this.getOpenSockets()) {
      try {
        ws.close(1000, reason);
      } catch {
        // Ignore already-closed socket errors
      }
    }
    this.fallbackWs = null;
    this.cachedState = null;
    try {
      await this.ctx.storage.deleteAll();
    } catch {
      // Storage may already be empty
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/init' && request.method === 'POST') {
      return this.handleInit(request);
    }

    if (pathname === '/ws' && request.method === 'GET') {
      return this.handleWebSocketUpgrade(request, url);
    }

    if (pathname === '/claim' && request.method === 'POST') {
      return this.handleClaim(request);
    }

    if (pathname === '/command' && request.method === 'POST') {
      return this.handleCommand(request);
    }

    if (pathname === '/revoke' && request.method === 'POST') {
      return this.handleRevoke(request);
    }

    return jsonRes({ error: 'CopilotRoom route not found.' }, 404);
  }

  private async handleInit(request: Request): Promise<Response> {
    const existing = await this.loadState();
    if (existing) {
      return jsonRes({ error: 'Co-Pilot room is already initialized.' }, 409);
    }

    let body: {
      roomId?: unknown;
      browserSecret?: unknown;
      pairToken?: unknown;
      createdAt?: unknown;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return jsonRes({ error: 'Invalid JSON payload for /init.' }, 400);
    }

    if (
      typeof body.roomId !== 'string' ||
      !isValidRoomId(body.roomId) ||
      typeof body.browserSecret !== 'string' ||
      body.browserSecret.length < 16 ||
      typeof body.pairToken !== 'string' ||
      !parsePairToken(body.pairToken)
    ) {
      return jsonRes({ error: 'Missing or invalid room initialization fields.' }, 400);
    }

    const now = Date.now();
    const expiresAtMs = now + ROOM_TTL_MS;
    const state: StoredRoomState = {
      roomId: body.roomId,
      browserSecret: body.browserSecret,
      pairToken: body.pairToken,
      mcpSessionId: null,
      clientName: null,
      createdAt:
        typeof body.createdAt === 'string' && body.createdAt
          ? body.createdAt
          : new Date(now).toISOString(),
      pairedAt: null,
      expiresAtMs,
    };

    await this.saveState(state);
    await this.ctx.storage.setAlarm(expiresAtMs);

    return jsonRes({
      ok: true,
      roomId: state.roomId,
      expiresInSec: Math.floor(ROOM_TTL_MS / 1000),
    });
  }

  private async handleWebSocketUpgrade(request: Request, url: URL): Promise<Response> {
    const state = await this.loadState();
    if (!state) {
      return jsonRes(
        { error: 'Co-Pilot room not found or expired. Re-enable AI Co-Pilot to create a fresh room.' },
        404
      );
    }

    const secret = (url.searchParams.get('secret') ?? '').trim();
    if (!secret || !constantTimeEqual(state.browserSecret, secret)) {
      return jsonRes({ error: 'Invalid browser secret.' }, 403);
    }

    const upgradeHeader = (request.headers.get('Upgrade') ?? '').toLowerCase();
    if (upgradeHeader !== 'websocket') {
      return jsonRes({ error: 'Expected WebSocket upgrade request.' }, 426);
    }

    const WebSocketPairCtor = (
      globalThis as unknown as { WebSocketPair?: CfWebSocketPairCtor }
    ).WebSocketPair;
    if (!WebSocketPairCtor) {
      return jsonRes(
        { error: 'WebSocketPair is not available in this runtime.' },
        501
      );
    }

    // Close any stale previous browser sockets cleanly before accepting the new one
    for (const stale of this.getOpenSockets()) {
      try {
        stale.close(1000, 'Replaced by newer browser connection');
      } catch {
        // Ignore already-closed socket errors
      }
    }
    this.fallbackWs = null;

    const pair = new WebSocketPairCtor();
    const client = pair[0];
    const server = pair[1];

    if (typeof this.ctx.acceptWebSocket === 'function') {
      this.ctx.acceptWebSocket(server, ['browser']);
    } else if (typeof server.accept === 'function') {
      server.accept();
      this.fallbackWs = server;
      server.addEventListener?.('message', (evt: unknown) => {
        const data = (evt as { data?: string | ArrayBuffer })?.data;
        if (data !== undefined) {
          void this.webSocketMessage(server, data);
        }
      });
      server.addEventListener?.('close', () => {
        void this.webSocketClose(server, 1000, 'closed', true);
      });
      server.addEventListener?.('error', (err: unknown) => {
        void this.webSocketError(server, err);
      });
    }

    // Refresh room expiration on active browser connection
    const refreshedExpiry = Date.now() + ROOM_TTL_MS;
    state.expiresAtMs = refreshedExpiry;
    await this.saveState(state);
    await this.ctx.storage.setAlarm(refreshedExpiry);

    const statusEvent: CopilotServerEvent = {
      type: 'status',
      status: state.mcpSessionId ? 'paired' : 'waiting',
      pairToken: state.mcpSessionId ? undefined : (state.pairToken ?? undefined),
      clientName: state.clientName ?? undefined,
    };
    this.sendToSocket(server, statusEvent);

    const responseInit: ResponseInit & { webSocket: CfWebSocket } = {
      status: 101,
      webSocket: client,
    };
    return new Response(null, responseInit);
  }

  private async handleClaim(request: Request): Promise<Response> {
    const state = await this.loadState();
    if (!state) {
      return jsonRes(
        {
          error:
            'Co-Pilot room not found or expired. Open the AI Co-Pilot drawer in Endfield Protocol Terminal to generate a fresh pairing token.',
        },
        404
      );
    }

    let body: { pairToken?: unknown; clientName?: unknown };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return jsonRes({ error: 'Invalid JSON payload for /claim.' }, 400);
    }

    // Single-client burn-on-use lock: reject immediately if already claimed
    if (state.mcpSessionId) {
      return jsonRes(
        { error: 'Room already claimed by another AI client.' },
        403
      );
    }

    const candidateToken =
      typeof body.pairToken === 'string' ? body.pairToken.trim() : '';
    if (
      !state.pairToken ||
      !candidateToken ||
      !constantTimeEqual(state.pairToken, candidateToken)
    ) {
      return jsonRes(
        { error: 'Invalid or already used pairing token.' },
        403
      );
    }

    // Burn pairing token immediately and mint a fresh 128-bit MCP session token
    const mcpSessionId = mintSessionToken(state.roomId);
    const clientName = sanitizeClientName(body.clientName);
    const pairedAt = new Date().toISOString();

    state.pairToken = null;
    state.mcpSessionId = mcpSessionId;
    state.clientName = clientName;
    state.pairedAt = pairedAt;
    await this.saveState(state);

    this.broadcastToBrowser({
      type: 'agent_paired',
      clientName,
      pairedAt,
    });

    return jsonRes({
      mcpSessionId,
      clientName,
      pairedAt,
    });
  }

  private async handleCommand(request: Request): Promise<Response> {
    const state = await this.loadState();
    if (!state) {
      return jsonRes(
        {
          ok: false,
          error:
            'Co-Pilot session expired. Ask the user to open AI Co-Pilot in Endfield Protocol Terminal and provide a fresh pairing token.',
        },
        404
      );
    }

    let body: {
      mcpSessionId?: unknown;
      tool?: unknown;
      args?: unknown;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return jsonRes({ ok: false, error: 'Invalid JSON payload for /command.' }, 400);
    }

    const providedSession =
      typeof body.mcpSessionId === 'string' ? body.mcpSessionId.trim() : '';
    if (
      !state.mcpSessionId ||
      !providedSession ||
      !constantTimeEqual(state.mcpSessionId, providedSession)
    ) {
      return jsonRes(
        {
          ok: false,
          error:
            'Invalid, expired, or revoked MCP session. Ask the user for a new pairing token and call pair_session.',
        },
        403
      );
    }

    if (typeof body.tool !== 'string' || !body.tool.trim()) {
      return jsonRes({ ok: false, error: 'Missing tool name.' }, 400);
    }

    const browserWs = this.getActiveBrowserSocket();
    if (!browserWs) {
      return jsonRes(
        {
          ok: false,
          error:
            'Browser tab is not currently connected. Ask the user to keep endmin.dev open with AI Co-Pilot enabled.',
        },
        503
      );
    }

    const reqId = crypto.randomUUID();
    const argsObj =
      body.args && typeof body.args === 'object' && !Array.isArray(body.args)
        ? (body.args as Record<string, unknown>)
        : {};

    const commandMsg: CopilotCommandMessage = {
      type: 'command',
      reqId,
      tool: body.tool as CopilotLiveToolName,
      args: argsObj,
      clientName: state.clientName ?? undefined,
    };

    const replyPromise = new Promise<CommandReplyOutcome>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingReplies.delete(reqId);
        resolve({
          ok: false,
          error:
            'Browser tab did not respond within 12 seconds. Keep the Endfield Protocol Terminal tab open and active, then retry.',
          httpStatus: 504,
        });
      }, COMMAND_TIMEOUT_MS);

      this.pendingReplies.set(reqId, { resolve, timer });
    });

    const sent = this.sendToSocket(browserWs, commandMsg);
    if (!sent) {
      const pending = this.pendingReplies.get(reqId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingReplies.delete(reqId);
      }
      return jsonRes(
        {
          ok: false,
          error:
            'Browser tab is not currently connected. Ask the user to keep endmin.dev open with AI Co-Pilot enabled.',
        },
        503
      );
    }

    const outcome = await replyPromise;
    if (outcome.httpStatus && outcome.httpStatus !== 200) {
      return jsonRes(
        { ok: false, error: outcome.error ?? 'Command execution failed.' },
        outcome.httpStatus
      );
    }

    return jsonRes(
      {
        ok: outcome.ok,
        result: outcome.result,
        error: outcome.error,
      },
      200
    );
  }

  private async handleRevoke(request: Request): Promise<Response> {
    const state = await this.loadState();
    if (!state) {
      return jsonRes({ ok: true });
    }

    let body: { mcpSessionId?: unknown };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return jsonRes({ ok: true });
    }

    const providedSession =
      typeof body.mcpSessionId === 'string' ? body.mcpSessionId.trim() : '';
    if (
      state.mcpSessionId &&
      providedSession &&
      constantTimeEqual(state.mcpSessionId, providedSession)
    ) {
      const nextPairToken = mintPairToken(state.roomId);
      state.mcpSessionId = null;
      state.clientName = null;
      state.pairedAt = null;
      state.pairToken = nextPairToken;
      await this.saveState(state);
      this.rejectAllPending('MCP session closed by AI client.', 503);
      this.broadcastToBrowser({
        type: 'token_rotated',
        pairToken: nextPairToken,
      });
    }

    return jsonRes({ ok: true });
  }

  async webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer): Promise<void> {
    const text = decodeWsMessage(message);
    if (!text) return;

    let parsed: CopilotClientMessage;
    try {
      parsed = JSON.parse(text) as CopilotClientMessage;
    } catch {
      this.sendToSocket(ws, {
        type: 'error',
        message: 'Invalid JSON frame sent over Co-Pilot WebSocket.',
      });
      return;
    }

    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
      return;
    }

    if (parsed.type === 'ping') {
      this.sendToSocket(ws, { type: 'pong' });
      return;
    }

    if (parsed.type === 'reply') {
      const reqId = typeof parsed.reqId === 'string' ? parsed.reqId : '';
      const pending = this.pendingReplies.get(reqId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pendingReplies.delete(reqId);
      pending.resolve({
        ok: Boolean(parsed.ok),
        result: parsed.result,
        error: typeof parsed.error === 'string' ? parsed.error : undefined,
        httpStatus: 200,
      });
      return;
    }

    if (parsed.type === 'rotate_token' || parsed.type === 'disconnect_agent') {
      const state = await this.loadState();
      if (!state) {
        this.sendToSocket(ws, {
          type: 'error',
          message: 'Co-Pilot room expired. Re-open AI Co-Pilot to start a new session.',
        });
        return;
      }

      const nextPairToken = mintPairToken(state.roomId);
      state.mcpSessionId = null;
      state.clientName = null;
      state.pairedAt = null;
      state.pairToken = nextPairToken;
      await this.saveState(state);

      this.rejectAllPending(
        'AI Co-Pilot session was disconnected by the user in Endfield Protocol Terminal.',
        503
      );
      this.sendToSocket(ws, {
        type: 'token_rotated',
        pairToken: nextPairToken,
      });
    }
  }

  async webSocketClose(
    ws: CfWebSocket,
    _code?: number,
    _reason?: string,
    _wasClean?: boolean
  ): Promise<void> {
    if (this.fallbackWs === ws) {
      this.fallbackWs = null;
    }
    try {
      ws.close(1000, 'Closed');
    } catch {
      // Ignore already closed socket
    }

    // Only reject pending commands & schedule short cleanup if no replacement socket is open
    const remaining = this.getOpenSockets().filter((s) => s !== ws);
    if (remaining.length === 0) {
      this.rejectAllPending(
        'Browser tab disconnected while processing the command.',
        503
      );
      const state = await this.loadState();
      if (state) {
        const graceAlarm = Math.min(state.expiresAtMs, Date.now() + DISCONNECT_GRACE_MS);
        try {
          await this.ctx.storage.setAlarm(graceAlarm);
        } catch {
          // Ignore alarm scheduling failures
        }
      }
    }
  }

  async webSocketError(ws: CfWebSocket, _error: unknown): Promise<void> {
    await this.webSocketClose(ws, 1011, 'WebSocket error', false);
  }

  async alarm(): Promise<void> {
    const activeSockets = this.getOpenSockets();
    const stored = await this.ctx.storage.get<StoredRoomState>(ROOM_STORAGE_KEY);
    if (!stored) {
      await this.destroyRoom('Room expired');
      return;
    }

    // If a browser socket reconnected after the grace alarm was scheduled and room isn't past TTL, reschedule
    if (activeSockets.length > 0 && Date.now() < stored.expiresAtMs) {
      await this.ctx.storage.setAlarm(stored.expiresAtMs);
      return;
    }

    await this.destroyRoom('Co-Pilot room expired');
  }
}

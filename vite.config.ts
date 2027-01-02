import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import { WebSocketServer, type RawData, type WebSocket as NodeWs } from 'ws';
import worker, { type Env } from './worker/index';
import {
  CopilotRoom,
  ROOM_TTL_MS,
  constantTimeEqual,
  type CfWebSocket,
  type DurableObjectIdLike,
  type DurableObjectNamespaceLike,
  type DurableObjectStateLike,
  type DurableObjectStorageLike,
  type DurableObjectStubLike,
} from './worker/copilotRoom';

interface LocalTransferEntry {
  value: string;
  expiresAtMs: number;
}

interface NodeLikeReq {
  url?: string;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  on(event: 'data', listener: (chunk: Uint8Array) => void): void;
  on(event: 'end' | 'error', listener: () => void): void;
  resume(): void;
}

interface NodeLikeRes {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

interface UpgradeCapableServer {
  on(
    event: 'upgrade',
    listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void
  ): unknown;
  on(event: 'close', listener: () => void): unknown;
}

interface LocalStoredRoomState {
  roomId: string;
  browserSecret: string;
  pairToken: string | null;
  mcpSessionId: string | null;
  clientName: string | null;
  createdAt: string;
  pairedAt: string | null;
  expiresAtMs: number;
}

interface LocalRoomHost {
  room: CopilotRoom;
  storage: DurableObjectStorageLike;
  acceptWebSocket(ws: CfWebSocket): void;
  removeWebSocket(ws: CfWebSocket): void;
  getWebSockets(): CfWebSocket[];
  dispose(): void;
}

type LocalWorkerEnv = Env & {
  COPILOT_ROOM: DurableObjectNamespaceLike;
};

const MAX_LOCAL_API_BODY_BYTES = 256 * 1024;
const ROOM_STORAGE_KEY = 'copilot_room_state';

function readRequestBytes(req: NodeLikeReq): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let done = false;

    req.on('data', (chunk: Uint8Array) => {
      if (done) return;
      total += chunk.byteLength;
      if (total > MAX_LOCAL_API_BODY_BYTES) {
        done = true;
        req.resume();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (done) return;
      done = true;
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      resolve(merged);
    });

    req.on('error', () => {
      if (done) return;
      done = true;
      resolve(new Uint8Array(0));
    });
  });
}

function rawDataToWsMessage(data: RawData): string | ArrayBuffer {
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return data;
}

function rejectUpgrade(socket: Duplex, statusCode: number, reason: string): void {
  const body = JSON.stringify({ error: reason });
  socket.write(
    `HTTP/1.1 ${statusCode} ${reason}\r\n` +
      'Content-Type: application/json; charset=utf-8\r\n' +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      'Connection: close\r\n\r\n' +
      body
  );
  socket.destroy();
}

function wrapNodeWebSocket(nodeWs: NodeWs): CfWebSocket {
  return {
    send(message: string | ArrayBuffer | ArrayBufferView): void {
      if (nodeWs.readyState !== 1) return;
      if (typeof message === 'string') {
        nodeWs.send(message);
      } else if (message instanceof ArrayBuffer) {
        nodeWs.send(Buffer.from(message));
      } else {
        nodeWs.send(
          Buffer.from(message.buffer, message.byteOffset, message.byteLength)
        );
      }
    },
    close(code?: number, reason?: string): void {
      try {
        nodeWs.close(code, reason);
      } catch {
        // Ignore already-closed sockets
      }
    },
    get readyState(): number {
      return nodeWs.readyState;
    },
  };
}

/**
 * Local Vite dev & preview middleware running the exact Cloudflare Worker `/api/*`
 * and `/mcp` routes (`/api/enka`, `/api/skport`, `/api/transfer`, `/api/copilot/*`,
 * `/mcp`) backed by an in-memory TTL Map + local `CopilotRoom` Durable Object shim
 * and a dedicated `ws` WebSocket upgrade bridge for `/api/copilot/ws`.
 */
function endfieldApiMiddleware(): Plugin {
  const transferStore = new Map<string, LocalTransferEntry>();
  const roomHosts = new Map<string, LocalRoomHost>();

  const pruneExpired = () => {
    const now = Date.now();
    for (const [k, entry] of transferStore.entries()) {
      if (entry.expiresAtMs <= now) {
        transferStore.delete(k);
      }
    }
  };

  let localEnv!: LocalWorkerEnv;

  const getOrCreateRoomHost = (roomName: string): LocalRoomHost => {
    const existing = roomHosts.get(roomName);
    if (existing) return existing;

    const kv = new Map<string, unknown>();
    const sockets = new Set<CfWebSocket>();
    let alarmAtMs: number | null = null;
    let alarmTimer: ReturnType<typeof setTimeout> | null = null;

    const clearAlarmTimer = () => {
      if (alarmTimer !== null) {
        clearTimeout(alarmTimer);
        alarmTimer = null;
      }
      alarmAtMs = null;
    };

    const id: DurableObjectIdLike = {
      name: roomName,
      toString: () => roomName,
      equals: (other) => other.toString() === roomName,
    };

    let room!: CopilotRoom;

    const storage: DurableObjectStorageLike = {
      async get<T = unknown>(key: string): Promise<T | undefined> {
        return kv.get(key) as T | undefined;
      },
      async put<T = unknown>(key: string, value: T): Promise<void> {
        kv.set(key, value);
      },
      async delete(key: string): Promise<boolean> {
        return kv.delete(key);
      },
      async deleteAll(): Promise<void> {
        kv.clear();
        clearAlarmTimer();
        roomHosts.delete(roomName);
      },
      async setAlarm(scheduledTime: number | Date): Promise<void> {
        clearAlarmTimer();
        const targetMs =
          scheduledTime instanceof Date
            ? scheduledTime.getTime()
            : scheduledTime;
        alarmAtMs = targetMs;
        const delayMs = Math.max(0, Math.min(targetMs - Date.now(), 2_147_483_647));
        alarmTimer = setTimeout(() => {
          alarmTimer = null;
          alarmAtMs = null;
          void room.alarm();
        }, delayMs);
        alarmTimer.unref?.();
      },
      async getAlarm(): Promise<number | null> {
        return alarmAtMs;
      },
      async deleteAlarm(): Promise<void> {
        clearAlarmTimer();
      },
    };

    const doState: DurableObjectStateLike = {
      id,
      storage,
      acceptWebSocket(ws: CfWebSocket): void {
        sockets.add(ws);
      },
      getWebSockets(): CfWebSocket[] {
        return Array.from(sockets).filter(
          (ws) => ws.readyState === undefined || ws.readyState === 1
        );
      },
      blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T> {
        return callback();
      },
    };

    room = new CopilotRoom(doState, localEnv);

    const host: LocalRoomHost = {
      room,
      storage,
      acceptWebSocket(ws: CfWebSocket) {
        sockets.add(ws);
      },
      removeWebSocket(ws: CfWebSocket) {
        sockets.delete(ws);
      },
      getWebSockets() {
        return doState.getWebSockets!();
      },
      dispose() {
        clearAlarmTimer();
        for (const ws of sockets) {
          try {
            ws.close(1001, 'Server shutting down');
          } catch {
            // Ignore already-closed sockets
          }
        }
        sockets.clear();
      },
    };

    roomHosts.set(roomName, host);
    return host;
  };

  const localCopilotNamespace: DurableObjectNamespaceLike = {
    idFromName(name: string): DurableObjectIdLike {
      return {
        name,
        toString: () => name,
        equals: (other) => other.toString() === name,
      };
    },
    get(id: DurableObjectIdLike): DurableObjectStubLike {
      const roomName = id.name || id.toString();
      return {
        id,
        async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
          const req = input instanceof Request ? input : new Request(input, init);
          const host = getOrCreateRoomHost(roomName);
          return host.room.fetch(req);
        },
      };
    },
  };

  localEnv = {
    ASSETS: {
      fetch: async () => new Response('Not Found', { status: 404 }),
    },
    TRANSFER_KV: {
      async get(key: string): Promise<string | null> {
        pruneExpired();
        const hit = transferStore.get(key);
        if (!hit || hit.expiresAtMs <= Date.now()) {
          transferStore.delete(key);
          return null;
        }
        return hit.value;
      },
      async put(
        key: string,
        value: string,
        opts?: { expirationTtl?: number }
      ): Promise<void> {
        pruneExpired();
        const ttlSec = opts?.expirationTtl ?? 900;
        transferStore.set(key, {
          value,
          expiresAtMs: Date.now() + ttlSec * 1000,
        });
      },
      async delete(key: string): Promise<void> {
        transferStore.delete(key);
      },
    },
    COPILOT_ROOM: localCopilotNamespace,
  };

  const attachHttp = (middlewares: {
    use: (
      fn: (req: NodeLikeReq, res: NodeLikeRes, next: () => void) => void
    ) => void;
  }) => {
    middlewares.use(async (req, res, next) => {
      const rawUrl = req.url || '/';
      const isApiRoute = rawUrl.startsWith('/api/');
      const isMcpRoute =
        rawUrl === '/mcp' ||
        rawUrl.startsWith('/mcp?') ||
        rawUrl.startsWith('/mcp/');

      if (!isApiRoute && !isMcpRoute) {
        next();
        return;
      }

      const method = (req.method || 'GET').toUpperCase();
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') {
          headers.set(k, v);
        } else if (Array.isArray(v)) {
          headers.set(k, v.join(', '));
        }
      }

      let bodyInit: BodyInit | undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        const bytes = await readRequestBytes(req);
        if (bytes === null) {
          res.statusCode = 413;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(
            JSON.stringify({ error: 'Request payload exceeds 256 KB limit.' })
          );
          return;
        }
        bodyInit = new TextDecoder().decode(bytes);
      }

      const hostHeader =
        typeof req.headers.host === 'string' && req.headers.host
          ? req.headers.host
          : 'localhost';
      const webReq = new Request(`http://${hostHeader}${rawUrl}`, {
        method,
        headers,
        body: bodyInit,
      });

      const webRes = await worker.fetch(webReq, localEnv);
      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      res.end(await webRes.text());
    });
  };

  const attachWebSocketUpgrade = (httpServer: UpgradeCapableServer | null) => {
    if (!httpServer) return;
    const wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (req, socket, head) => {
      const rawUrl = req.url || '/';
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl, 'http://localhost');
      } catch {
        return;
      }

      // Strictly only intercept `/api/copilot/ws` so Vite HMR WebSockets are never touched.
      if (parsedUrl.pathname !== '/api/copilot/ws') {
        return;
      }

      const roomId = (
        parsedUrl.searchParams.get('room') ||
        parsedUrl.searchParams.get('roomId') ||
        ''
      ).trim();
      const secret = (parsedUrl.searchParams.get('secret') || '').trim();

      if (!roomId || !secret) {
        rejectUpgrade(socket, 400, 'Missing room or secret query parameters');
        return;
      }

      const host = roomHosts.get(roomId);
      if (!host) {
        rejectUpgrade(socket, 404, 'Co-Pilot room not found or expired');
        return;
      }

      void (async () => {
        const stored =
          await host.storage.get<LocalStoredRoomState>(ROOM_STORAGE_KEY);
        if (!stored || Date.now() > stored.expiresAtMs) {
          rejectUpgrade(socket, 404, 'Co-Pilot room not found or expired');
          return;
        }
        if (!constantTimeEqual(stored.browserSecret, secret)) {
          rejectUpgrade(socket, 403, 'Invalid browser secret');
          return;
        }

        wss.handleUpgrade(req, socket, head, (nodeWs) => {
          // Close any stale previous browser sockets cleanly before attaching the new one
          for (const stale of host.getWebSockets()) {
            host.removeWebSocket(stale);
            try {
              stale.close(1000, 'Replaced by newer browser connection');
            } catch {
              // Ignore already-closed sockets
            }
          }

          const cfWs = wrapNodeWebSocket(nodeWs);
          host.acceptWebSocket(cfWs);

          // Refresh room expiration on active browser connection
          const refreshedExpiry = Date.now() + ROOM_TTL_MS;
          stored.expiresAtMs = refreshedExpiry;
          void host.storage.put(ROOM_STORAGE_KEY, stored);
          void host.storage.setAlarm(refreshedExpiry);

          cfWs.send(
            JSON.stringify({
              type: 'status',
              status: stored.mcpSessionId ? 'paired' : 'waiting',
              pairToken: stored.mcpSessionId
                ? undefined
                : (stored.pairToken ?? undefined),
              clientName: stored.clientName ?? undefined,
            })
          );

          nodeWs.on('message', (data: RawData) => {
            void host.room.webSocketMessage(cfWs, rawDataToWsMessage(data));
          });

          nodeWs.on('close', (code: number, reasonBuf: Buffer) => {
            host.removeWebSocket(cfWs);
            void host.room.webSocketClose(
              cfWs,
              code,
              reasonBuf.toString('utf8'),
              true
            );
          });

          nodeWs.on('error', (err: Error) => {
            host.removeWebSocket(cfWs);
            void host.room.webSocketError(cfWs, err);
          });
        });
      })();
    });

    httpServer.on('close', () => {
      for (const host of roomHosts.values()) {
        host.dispose();
      }
      roomHosts.clear();
      wss.close();
    });
  };

  return {
    name: 'endfield-api-middleware',
    configureServer(server) {
      attachHttp(
        server.middlewares as unknown as Parameters<typeof attachHttp>[0]
      );
      attachWebSocketUpgrade(
        server.httpServer as unknown as UpgradeCapableServer | null
      );
    },
    configurePreviewServer(server) {
      attachHttp(
        server.middlewares as unknown as Parameters<typeof attachHttp>[0]
      );
      attachWebSocketUpgrade(
        server.httpServer as unknown as UpgradeCapableServer | null
      );
    },
  };
}

interface SeoRouteSpec {
  route: string;
  title: string;
  description: string;
  heading: string;
  summary: string;
}

const SEO_SUB_ROUTES: SeoRouteSpec[] = [
  {
    route: 'squad',
    title: 'My Squad & Upgrade ROI Planner — Endmin.dev | Arknights: Endfield',
    description:
      'Audit your Arknights: Endfield squad progression from Current Setup to Optimal Gear and Fully Maxed, rank DPS-per-effort upgrades, and simulate 30s/60s combat timelines.',
    heading: '02 My Squad — Progression Ceiling, Upgrade Roadmap & Combat Timeline Simulator',
    summary:
      'Compare your exact synced Arknights: Endfield squad against Optimal Gear (0 pulls) and Fully Maxed ceilings, inspect prioritized Sanity/Artifice/Essence upgrades, and scrub through event-driven 30s/60s rotation timelines.',
  },
  {
    route: 'manifest',
    title: 'Operator & Armory Manifest (Enka / SKPORT Sync) — Endmin.dev | Arknights: Endfield',
    description:
      'Manage your Arknights: Endfield owned operators, P0-P5 potentials, 6-star weapon copies, multi-level Combat Talent medallions, Dijiang ship nodes, and Enka UID or SKPORT sync.',
    heading: '03 Manifest — Operator Builds, 6-Star Weapon Armory & Enka / SKPORT Account Sync',
    summary:
      'Track all 36 Arknights: Endfield operators and 87 weapons locally in your browser with 1-click Enka.Network UID sync, stateless SKPORT import, and 15-minute PC-to-Phone transfer codes.',
  },
  {
    route: 'meta',
    title: 'Arknights: Endfield Tier List & 58,905-Squad Meta Leaderboard — Endmin.dev',
    description:
      'Explore the 100% exhaustive 58,905-squad Arknights: Endfield mathematical tier list (235,620 full Stage-2 builds each for All P0 & All P5 Max), DPS Bell Curve, and 630 Duo Synergies.',
    heading: '04 Global Meta — Arknights: Endfield 58,905-Squad Mathematical Tier List & Leaderboard',
    summary:
      'Browse the complete precomputed proof across all 58,905 four-operator squads at All P0 and All P5 Max: Best Ever & Worst Ever teams, DPS Bell Curve percentiles, 630-pair Duo Synergy lifts, and the 36-Operator Mathematical Tier List.',
  },
  {
    route: 'base',
    title: 'OMV Dijiang 24h Shift & Outpost Liaison Calculator — Endmin.dev | Arknights: Endfield',
    description:
      'Optimize OMV Dijiang 24-hour Auto-Rotate cabin shifts (Control Nexus Trust locks, MFG #1/#2, Growth, Reception) and Valley IV / Wuling Outpost Liaison tag matches.',
    heading: '05 Base — OMV Dijiang 24h Auto-Rotate Shift & Regional Outpost Liaison Optimizer',
    summary:
      'Calculate zero-double-booking Shift A/B Auto-Rotate schedules across all 5 OMV Dijiang cabins with 0-6 Control Nexus Trust locks, plus global-optimal Valley IV and Wuling Outpost Liaison assignments for Extra Stock Bills & Order Speed.',
  },
];

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Emits tailored pre-rendered HTML entry points for `/squad`, `/manifest`, `/meta`, and `/base`
 * directly into the client build output so Cloudflare serves HTTP 200 + route-specific SEO tags
 * on cold hits while unknown URLs cleanly return HTTP 404 (`public/404.html`).
 */
function endfieldSeoRoutesPlugin(): Plugin {
  let outDir = '';
  let isSsr = false;
  return {
    name: 'endfield-seo-routes',
    configResolved(config) {
      outDir = config.build.outDir;
      isSsr = Boolean(config.build.ssr);
    },
    closeBundle() {
      if (isSsr || !outDir) return;
      const indexHtmlPath = path.resolve(outDir, 'index.html');
      if (!fs.existsSync(indexHtmlPath)) return;
      const baseHtml = fs.readFileSync(indexHtmlPath, 'utf8');

      for (const spec of SEO_SUB_ROUTES) {
        const canonical = `https://endmin.dev/${spec.route}`;
        const t = escapeHtmlAttr(spec.title);
        const d = escapeHtmlAttr(spec.description);
        let html = baseHtml
          .replace(/<title>[\s\S]*?<\/title>/, `<title>${t}</title>`)
          .replace(
            /<meta\s+name="description"[\s\S]*?\/>/,
            `<meta name="description" content="${d}" />`
          )
          .replace(
            /<link\s+rel="canonical"\s+href="[^"]*"\s*\/>/,
            `<link rel="canonical" href="${canonical}" />`
          )
          .replace(
            /<meta\s+property="og:url"\s+content="[^"]*"\s*\/>/,
            `<meta property="og:url" content="${canonical}" />`
          )
          .replace(
            /<meta\s+property="og:title"[\s\S]*?\/>/,
            `<meta property="og:title" content="${t}" />`
          )
          .replace(
            /<meta\s+property="og:description"[\s\S]*?\/>/,
            `<meta property="og:description" content="${d}" />`
          )
          .replace(
            /<meta\s+name="twitter:title"[\s\S]*?\/>/,
            `<meta name="twitter:title" content="${t}" />`
          )
          .replace(
            /<meta\s+name="twitter:description"[\s\S]*?\/>/,
            `<meta name="twitter:description" content="${d}" />`
          )
          .replace(/<h1>[\s\S]*?<\/h1>/, `<h1>${escapeHtmlAttr(spec.heading)}</h1>`)
          .replace(
            /(<h1>[\s\S]*?<\/h1>\s*)<p>[\s\S]*?<\/p>/,
            `$1<p>${escapeHtmlAttr(spec.summary)}</p>`
          );

        // Emit flat `<route>.html` so Cloudflare Workers Static Assets serves `/meta`, `/base`,
        // `/squad`, and `/manifest` directly as HTTP 200 OK (no 307 trailing-slash redirect!).
        const legacyDir = path.resolve(outDir, spec.route);
        if (fs.existsSync(legacyDir)) {
          fs.rmSync(legacyDir, { recursive: true, force: true });
        }
        fs.writeFileSync(path.resolve(outDir, `${spec.route}.html`), html, 'utf8');
      }
    },
  };
}

const viteBase =
  (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env?.VITE_BASE || '/';

const hasCloudflareConfig =
  fs.existsSync(path.resolve(process.cwd(), 'cloudflare.config.ts')) &&
  process.env.DISABLE_CLOUDFLARE_PLUGIN !== '1';

export default defineConfig({
  base: viteBase,
  plugins: [
    react(),
    tailwindcss(),
    endfieldSeoRoutesPlugin(),
    ...(hasCloudflareConfig ? [cloudflare()] : [endfieldApiMiddleware()]),
  ],
  server: {
    port: 5178,
    host: true,
  },
  preview: {
    port: 5178,
    host: true,
  },
});

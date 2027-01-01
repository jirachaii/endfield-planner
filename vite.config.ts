import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import worker, { type Env } from './worker/index';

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

const MAX_LOCAL_API_BODY_BYTES = 256 * 1024;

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

/**
 * Local Vite dev & preview middleware running the exact Cloudflare Worker `/api/*`
 * routes (`/api/enka`, `/api/skport`, `/api/transfer`) backed by an in-memory TTL Map.
 */
function endfieldApiMiddleware(): Plugin {
  const transferStore = new Map<string, LocalTransferEntry>();

  const pruneExpired = () => {
    const now = Date.now();
    for (const [k, entry] of transferStore.entries()) {
      if (entry.expiresAtMs <= now) {
        transferStore.delete(k);
      }
    }
  };

  const localEnv: Env = {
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
  };

  const attach = (middlewares: {
    use: (
      fn: (req: NodeLikeReq, res: NodeLikeRes, next: () => void) => void
    ) => void;
  }) => {
    middlewares.use(async (req, res, next) => {
      const rawUrl = req.url || '/';
      if (!rawUrl.startsWith('/api/')) {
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
            JSON.stringify({ error: 'Request payload exceeds 128 KB limit.' })
          );
          return;
        }
        bodyInit = new TextDecoder().decode(bytes);
      }

      const webReq = new Request(`http://localhost${rawUrl}`, {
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

  return {
    name: 'endfield-api-middleware',
    configureServer(server) {
      attach(
        server.middlewares as unknown as Parameters<typeof attach>[0]
      );
    },
    configurePreviewServer(server) {
      attach(
        server.middlewares as unknown as Parameters<typeof attach>[0]
      );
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

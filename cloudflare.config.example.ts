/**
 * Cloudflare CLI (`cf`) Worker configuration template for Endfield Protocol Terminal.
 *
 * Usage:
 *   1. Copy this file to `cloudflare.config.ts` (keep private domain/KV IDs out of git if desired).
 *   2. Run `npm run build` (Vite outputs the SPA bundle to `./dist`, which `cf` auto-discovers).
 *   3. Deploy with `cf deploy` (or preview locally with `npm run dev` / `cf dev`).
 *
 * Note on `TRANSFER_KV`:
 *   PC <-> Phone 15-minute transfer codes (`/api/transfer`) use an optional Workers KV binding.
 *   If `TRANSFER_KV` is omitted, Share Links (`#s=...`) and JSON Import/Export still work 100%,
 *   and `/api/transfer` returns a friendly 503 fallback message.
 */
export default {
  worker: {
    name: "endfield-planner",
    compatibilityDate: "2026-12-31",
    entrypoint: "./worker/index.ts",
    assets: {
      // Vite builds static assets into `./dist` (auto-detected by `cf build`)
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    env: {
      ASSETS: { type: "assets" },
      // Optional 15-min PC <-> Phone transfer code store (`cf kv namespaces create ...`):
      // TRANSFER_KV: { type: "kv", id: "<your-kv-namespace-id>" },
    },
    // Optional custom domain(s):
    // domains: ["endfield.example.com"],
  },
};

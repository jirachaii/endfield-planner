import { bindings, defineConfig, exports } from "cf/config";

/**
 * Cloudflare CLI (`cf`) Worker configuration template for Endfield Protocol Terminal.
 *
 * Usage:
 *   1. Copy this file to `cloudflare.config.ts` (kept out of git via `.gitignore`).
 *   2. Optionally create a KV namespace for 15-min PC <-> Phone transfer codes:
 *        cf kv namespaces create --title endfield-transfer
 *      and paste its ID into `TRANSFER_KV` below.
 *   3. Deploy with `cf deploy` (Vite + `@cloudflare/vite-plugin` bundles both the SPA
 *      assets and `worker/index.ts` — including the `CopilotRoom` SQLite Durable Object —
 *      into `.cloudflare/output/v1/`).
 */
export default defineConfig({
  worker: {
    name: "endfield-planner",
    entrypoint: "./worker/index.ts",
    compatibilityDate: "2026-12-31",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/mcp"],
    },
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    exports: {
      CopilotRoom: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      COPILOT_ROOM: bindings.durableObject({
        worker: "endfield-planner",
        exportName: "CopilotRoom",
      }),
      // Optional 15-min PC <-> Phone transfer code store:
      // TRANSFER_KV: bindings.kv({ id: "<your-kv-namespace-id>" }),
    },
    // Optional custom domain(s):
    // domains: ["endfield.example.com"],
  },
});

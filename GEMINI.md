# Endfield Planner (`endmin.dev`) — Project Instructions & Patch-Day Runbook

Local-first Arknights: Endfield zero-swap squad, weapon, and 3+1 Gold T4 gear optimizer deployed to **`https://endmin.dev`** (Cloudflare Workers + SQLite Durable Object `CopilotRoom` + KV `TRANSFER_KV`, GitHub: `https://github.com/jirachaii/endfield-planner.git`).

## Canonical Project Control Hub (Read Before Building or Auditing)
- **Single Source of Truth:** Read `c:\\Users\\jcook\\Documents\\AI Projects\\hub\\data\\endfield-planner.json (or via project-hub MCP)` before adding features, changing optimizer math, adding MCP tools, or auditing live health (covers feature coverage matrix, integration playbooks, hard invariants, live health/MCP audit commands, and test suites).
- **Roadmap:** See `ROADMAP.md` (auto-parsed into the Workspace Control Hub).
- **Rebuild Root Hub After Changes:** Whenever features, telemetry, invariants, playbooks, or roadmap items change, update `c:\\Users\\jcook\\Documents\\AI Projects\\hub\\data\\endfield-planner.json (or via project-hub MCP)` and run:
  ```powershell
  py -3.13 "c:\Users\jcook\Documents\AI Projects\hub\build_hub.py"
  ```
  to validate all file paths and regenerate `c:\Users\jcook\Documents\AI Projects\PROJECT_HUB.html`.

## Architecture Highlights
- **Client + Web Worker:** React 19 + Vite + Tailwind v4 (`src/engine/optimizer.ts`, `weaponGearEffects.ts`, `operatorKits.ts`, `operatorPotentials.ts`). All optimization runs 100% locally in a Web Worker.
- **Live AI Co-Pilot MCP:** `https://endmin.dev/mcp` (`worker/mcpServer.ts`, `worker/copilotRoom.ts`, `src/copilot/`). Configured globally in Antigravity as `endmin-dev`. Never mutate an already-initialized `Mcp-Session-Id` header on `tools/call`.
- **Cloudflare Deployment:** Always use `npx cf deploy` (reads `cloudflare.config.ts`, which is gitignored). Never create Wrangler config files.
- **Git on Windows:** Use `C:\Program Files\Git\cmd\git.exe`. Repo remote & local `credential.https://github.com.username` are pinned to **`jirachaii`** (NOT `jirachaiii`) so Git Credential Manager never pops up the account picker.

## Patch-Day Testing Protocol (MANDATORY on Every Endfield Game Update)

Whenever a new Endfield patch drops (either via `.github/workflows/sync-game-data.yml` PR or manually locally):

1. **Pull fresh upstream tables & assets:**
   ```powershell
   npm run fetch:data:force
   npm run build:data
   npm run fetch:assets
   npm run check:coverage
   ```
2. **Run ALL verification suites before merging or deploying (`npm run verify:all`):**
   - `npm run test:data-integrity` (`scripts/verify-data-integrity.mjs`):
     - Exhaustively verifies **100% of Enka gear IDs** against `EquipTable` suit + every `AttrModifier` (catches rotated icon filenames like `Frontiers Armor T1/T2/T3`).
     - Exhaustively verifies **100% of Enka weapon IDs** against `WeaponBasicTable` rarity + `levelTemplateId` + `breakthroughTemplateId` (catches swapped weapon icons like `Detonation Unit` ↔ `Chivalric Virtues`).
     - Verifies **100% of Enka avatar IDs** and **gem terms**, **0 duplicate T4 gear/weapon names** (for SKPORT fallback), complete Lv1–Lv90 curves + Lv1–Lv9 `bbByLevel`, and **0 unexpected unresolved `{placeholder}` tokens** in descriptions.
   - `npm run test:ground-truth` (`scripts/verify-ground-truth.ts`):
     - Verifies **60 live-client ground-truth checks** against real in-game stat sheets (Lv1–Lv90, 0/3 & 3/3 Artifice, partial `2/2/2` & `3/3/1` Essence, BT3 Lv80 weapons) and live solo Perlica combat hit numbers (unbuffed, full-buff, hyperbolic `calcEE(AI)`, Crit).
   - `npm run test:benchmarks` (`scripts/verify-benchmarks.ts`):
     - Verifies meta squad rankings, BiS weapon/gear consensus, contested 6★ weapon sharing, rotation guides, WorkerClient coalescing, and speed (<200ms avg across 6,545 teams).
   - `npm run build` (`tsc -b && vite build`).
   - **Full Release Gate (`npm run verify:full`):** Runs `verify:all` + `npm run test:optimality` (836k+ 4D weapon/gear brute-force + permutation invariance + snapshot parity) + `npm run test:e2e` (Playwright headless Chrome feature matrix + 4-viewport responsive UI geometry checks at `1440×900`, `1024×768`, `768×1024`, `390×844`). Update `e2e/` specs whenever adding new features or tabs!
3. **Inspect `check:coverage` checklist:**
   - New operators work Day-1 via `buildProvisionalKit`, and new weapons work Day-1 via the generic blackboard fallback, but add bespoke entries in `src/engine/operatorKits.ts`, `src/engine/operatorPotentials.ts`, and `src/engine/weaponGearEffects.ts` (for new 6★ Skill 3s & T4 3pc suits) as soon as full kits are confirmed.
4. **Spot-check icons on newly added items:**
   - Confirm `ItemTable[id].iconId` was used for any new weapon/gear where `iconId !== id` (both `compile-game-data.mjs` and `fetch-assets.mjs` check `ItemTable.iconId` automatically).
5. **Re-bake 58k Global Meta Snapshots (`All P0` & `All P5 Max`):**
   ```powershell
   node -e "require('esbuild').buildSync({entryPoints:['scripts/generate-global-meta-snapshot.ts'],bundle:true,platform:'node',format:'esm',outfile:'node_modules/.cache/gen-meta.mjs'})"
   node node_modules/.cache/gen-meta.mjs --preset=p0_lv90_boss
   node node_modules/.cache/gen-meta.mjs --preset=p5_lv90_boss
   ```
   *(Re-run `npm run verify:all` after updating `src/data/global-meta-snapshot.json`.)*
6. **Deploy & Verify Live:**
   - Update `src/data/changelog.ts`, deploy via `npx cf deploy`, commit & push to `origin/main`.

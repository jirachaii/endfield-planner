# Endfield Planner (`endmin.dev`) — Feature & Quality Roadmap

> Current baseline: Live on **`https://endmin.dev`** (4-tab UI: `01 OPTIMIZER`, `02 MY SQUAD`, `03 MANIFEST`, `04 META`), **60/60 ground-truth checks** passing against live in-game screenshots & video clips, **0 / 12 gaps** against 846,000+ 4D weapon/gear brute-force tuples, **58,905-squad** P0 & P5 meta snapshots, and **13-tool MCP Co-Pilot (`v2.1.0`)**.

---

## Priority 1 — Full-Site Automated Test Suite (Playwright E2E + Solver Optimality)

Goal: Catch regressions, UI glitches, state leaks, and broken numbers automatically before any deploy or game patch.

- [x] **Headless Browser E2E Suite (`npm run test:e2e` via Playwright):**
  - Launch against built `vite preview` / `cf dev` at **Desktop (`1440×900`)**, **Compact Desktop (`1024×768`)**, **Tablet (`768×1024`)**, and **Mobile (`390×844`)** viewports.
  - Click through every tab, mode, toggle, modal, dropdown, and preset combination (`e2e/01-features-and-invariants.spec.ts`, `e2e/02-responsive-ui-matrix.spec.ts`).
  - **Hard Assertions on Every Flow:** Zero console/page errors, zero `NaN`/`undefined`/broken images, zero horizontal overflow, single-row header at `>=1024px`, zero cross-tab state bleed, strict `Account Reality`, `04 META` ↔ live parity (`100%`), and live local MCP pair + 403 hijack rejection + Fiona `[ UNDO ]`.
- [x] **Permanent 4D Brute-Force Optimality Test (`npm run test:optimality`):**
  - Promoted our 12-squad 4D exhaustive weapon + gear brute-force audit (`677k+` weapon tuples & `159k+` gear-suit tuples) + 40-squad permutation invariance + snapshot parity into `scripts/verify-optimality.ts`.

---

## Priority 2 — Stage 2 Event-Driven Combat Timeline Simulator

Goal: Validate and enrich the 30s analytical steady-state solver with true time-stepped combat execution.

- [ ] **Discrete-Event 30s Rotation Engine (`src/engine/timelineSim.ts`):**
  - Simulate exact second-by-second execution for a given squad & loadout:
    - Real `0–300` SP bar (passive regen + pilot Final Strike SP + Battle/Combo/Ult SP refunds).
    - Exact skill cooldowns, cast/animation durations, and Energy accumulation per operator.
    - **True burst-window buff alignment:** stack finite-duration buffs/debuffs (e.g. `Pulser Labs` 10s, `Gilberta Ult`, `Frontiers`, `Eternal Xiranite`, `Link` procs) onto the actual Battle/Combo/Ult hits inside their active windows instead of spreading average uptime across weak Basic 1s.
    - Exact Arts Infliction / Vulnerability stack queues, reaction consumption timing, and Stagger break windows.
- [ ] **Top-N Re-Ranking & Interactive Timeline UI:**
  - Optional Stage-2 re-rank of the top 20–30 optimizer results through the timeline sim.
  - Collapsible **30s Combat Log & Visual Timeline** inside `TeamDetail` / `MySquadView` showing cast timings, buff bars, SP curve, and peak burst windows.
  - Cross-validate against live in-game Perlica & multi-operator video clips.

---

## Priority 3 — OMV Dijiang Ship Base & Shift Optimizer

Goal: Use the player's already-synced Manifest (owned operators + promotion stages/levels) to compute optimal **OMV Dijiang** facility assignments and multi-shift rotations (Endfield's base/RIIC optimization).

- [ ] **Data Pipeline Extension (`scripts/fetch-raw-data.mjs` + `compile-game-data.mjs`):**
  - Pull upstream `Spaceship*Table.json` / facility & operator ship-skill tables from `rmxlinux/EndfieldData` (100% patch-day auto-updated!).
  - Compile every operator's Dijiang skills, unlock promotion thresholds, room tags (Control Nexus, Manufacturing Cabin, Growth Chamber, Reception Room, etc.), efficiency bonuses, and mood/morale drain & recovery rates.
- [ ] **Dijiang Assignment & Shift Solver (`src/engine/dijiangOptimizer.ts`):**
  - **Room Placement Optimizer:** Given owned operators (and optionally unlocked room levels/slot counts + target priority such as EXP / LMD / Weapon EXP / Growth materials / Clue speed), assign the mathematically highest-output crew to every facility without double-booking.
  - **Shift Rotation Planner:** Compute clean 2-shift or 3-shift swap rosters (Shift A / Shift B / Dorm recovery) accounting for morale drain vs. recovery rates and mood-synergy pairs so players know *exact* swap presets to configure in-game.
- [ ] **UI & MCP Integration:**
  - Clean Dijiang planner tab/view showing Room-by-Room assignments, Shift A / Shift B swap cards, total % efficiency gain, and "next promotion unlock" callouts (e.g., *"Promoting Operator X to E2 unlocks +25% Manufacturing speed"*).
  - Expose `optimize_dijiang` tool on the live MCP server (`worker/mcpServer.ts`) so AI assistants can also answer *"Who should I put in my Dijiang rooms?"*.

---

## Priority 4 — Interactive Talos-II Tactical Map (Gear Crates, Alluviums & AI Map Control)

Goal: Show exactly where every Gold T4 Gear Template Crate, regional crafting material (`Xiranite` / `Pyrrolite`), and Energy Alluvium Essence domain is located across Valley IV & Wuling — with live AI Co-Pilot map navigation.

- [ ] **Blueprint Crate & Domain Source Metadata:**
  - Map every Gold T4 gear piece (`179` pieces) to its exact region (`Valley IV` vs `Wuling`), sub-zone (`Old Dam`, `Qingbo Stockade`, `Marker Stone`, etc.), crafting tier (`Xiranite` vs `Pyrrolite`), and Gear Template Crate drop coordinates.
  - Surface source region + crate location directly on gear piece hover tooltips in `01 OPTIMIZER`, `02 MY SQUAD`, and `03 MANIFEST` (plus an optional **"Hide Pyrrolite / Late-Wuling Gear"** progression filter!).
- [ ] **Interactive Pan/Zoom Map Tab (`05 MAP` or Modal Drawer) — 100% Free, Zero Paywalls:**
  - Clean Endfield-styled pan/zoom map of Valley IV & Wuling showing Gear Template Crates, Energy Alluvium Essence domains, Chests, Aurylene / collectibles, and regional mining nodes.
  - **Unlimited Free Progress Tracking:** Zero pin caps, zero logins, zero paywalls — unlimited "checked off / looted" markers stored in `localStorage`, synced across phone/PC via our existing free 15-min Cloudflare KV transfer codes (`/api/transfer`) + JSON export/import.
  - **"Plot Squad Gear & Essences"** 1-click button that pins every unlooted gear blueprint crate and optimal shared Energy Alluvium domain for your active squad.
- [ ] **Live MCP AI Map Control (`focus_map` tool):**
  - Add an MCP tool letting an AI Co-Pilot pan/zoom the user's live map to specific crates, regions, or all missing gear/essence pins for a squad (with Fiona comms toast callouts).

---

## Priority 5 — Polish, Hygiene & Nice-to-Haves

- [x] **Mobile (`390×844`) & Compact Desktop (`1024×768`) Visual QA Pass:** Audited & fixed `1024px` single-row header, `390px` 4-tab nav fit, `SectionHeader` zero-overlap wrap, and `OperatorBuildModal` close button alignment (now enforced automatically in `e2e/02-responsive-ui-matrix.spec.ts`).
- [x] **Cold First-Visit (Incognito) UX Pass:** Automated in `e2e/01-features-and-invariants.spec.ts` Test 01 (`0/36` ops, `NEW HERE?` banner, instant `04 META`).
- [x] **Repo Hygiene:** Deleted unused legacy `src/ui/BaselineCompareView.tsx` (replaced by `MySquadView.tsx`).
- [ ] **SKPORT Live Sanity Widget (Optional):** Surface live `curStamina/maxStamina` + cap ETA from SKPORT sync alongside Energy Alluvium farming recommendations.
- [ ] **SKPORT Active Party Detection (If API Exposes It):** Auto-set active `02 MY SQUAD` baseline from SKPORT if/when the SKPORT card payload includes active party slot ordering.

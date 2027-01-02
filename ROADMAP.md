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

- [x] **Discrete-Event 30s/60s Rotation Engine (`src/engine/timelineSim.ts`):**
  - Simulates exact event-driven execution (`1.4–2.1ms/squad`) reusing zero-drift `optimizer.ts` / `weaponGearEffects.ts` helpers:
    - Real `0–300` SP pool (`200` Boss start / `0` cold start, `+8/s` regen, Pilot Final Strike SP, Boss Finisher `15.75×` + `+100 SP`, `SP Return` vs `SP Recovery` USP & `Frontiers` rules).
    - All **28 Combo QTE triggers**, forced-vs-cross-element Arts Reactions (`Perlica` `5s`/`8.75s` P1 Electrification overwrite, `10s` Combustion DoT, `15s` Corrosion ramp, Solidification Shatter), Physical 0-stack init + Vulnerability/Breach/Crush, `1..4`-stack `Link` consumption, and active transformation-Ult energy lockouts.
    - Exact `Smart Opener` vs `Basic-First` rotation policies (Perlica BS pre-FS Electric seeding for Avywenna/Zhuang, anti-overwrite guard, Ardelia clean-opener hold, Arclight double-QTE sync, Pogranichnik 3–4 Vuln Breach patience, Mimino free QTE detonate).
    - Verified via `npm run test:timeline` (**20/20 pass**, exact `12,878` Perlica live-client parity, `0.000000000` 24-perm spread, `0` NaN/SP violations across 50 squads).
- [x] **Interactive Visual Timeline UI & E2E Tests (`src/ui/components/CombatTimelinePanel.tsx`):**
  - Embedded collapsible **COMBAT TIMELINE SIMULATOR** drawer inside `TeamDetail` (`01 OPTIMIZER`, `02 MY SQUAD`, `04 META`) with `SMART OPENER` / `BASIC-FIRST`, `30S` / `60S`, `200 SP` / `0 SP` toggles, 4-operator swimlanes (`FS/FIN/BS/QTE/ULT` + bottom `RXN` pips), aligned Buff/Debuff uptime bars, SP + 5s Rolling DPS SVG chart, click-to-inspect Event Inspector, and filterable Combat Log.
  - Covered automatically in `e2e/01-features-and-invariants.spec.ts` (Test 08) and `e2e/02-responsive-ui-matrix.spec.ts` across all 4 viewports (`1440`, `1024`, `768`, `390`).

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

## Priority 4 — Fiona Live Co-Pilot Polish & Gear Region / Story-Gate Filter

Goal: Make the live AI Co-Pilot & solver feel alive across the whole site with tactile Endfield animations, and prevent players from getting recommended late-story gear they haven't unlocked yet — without duplicating SKPORT's free official map.

- [ ] **Fiona Live Tactical Animations & Solver Feedback:**
  - Upgrade the Fiona Comms Call HUD (`src/ui/components/FionaCommsToast.tsx`) and app transitions so when Fiona (or the player) searches squads, switches tabs, runs the timeline sim, or edits Manifest/Dijiang assignments, the target section pulses with an Endfield tactical scanline/reticle highlight.
  - Add slick lightweight motion while calculating squads (`SCANNING 6,545 SQUADS` telemetry sweep, smooth ranked-list / DPS delta roll transitions, and clear active-action states in Fiona's comms strip, respecting `prefers-reduced-motion`).
- [ ] **Gear Story-Gate Filter & Lightweight Farming Source Tags:**
  - Tag Gold T4 gear pieces (`179` pieces) by region and crafting tier (`Valley IV` vs `Wuling / Xiranite` vs `Late-Wuling / Pyrrolite`) using upstream `EndfieldData` recipes.
  - Add an optional **"Hide Pyrrolite / Late-Wuling Gear"** progression toggle in `01 OPTIMIZER` and `02 MY SQUAD` so players still progressing through the story only get builds they can craft right now.
  - Surface source region + Energy Alluvium tags right on gear/essence hover tooltips with a 1-click link out to the official free SKPORT interactive map (explicitly skipping a third-party map tile clone).

---

## Priority 5 — Polish, Hygiene & Nice-to-Haves

- [x] **Mobile (`390×844`) & Compact Desktop (`1024×768`) Visual QA Pass:** Audited & fixed `1024px` single-row header, `390px` 4-tab nav fit, `SectionHeader` zero-overlap wrap, and `OperatorBuildModal` close button alignment (now enforced automatically in `e2e/02-responsive-ui-matrix.spec.ts`).
- [x] **Cold First-Visit (Incognito) UX Pass:** Automated in `e2e/01-features-and-invariants.spec.ts` Test 01 (`0/36` ops, `NEW HERE?` banner, instant `04 META`).
- [x] **Repo Hygiene:** Deleted unused legacy `src/ui/BaselineCompareView.tsx` (replaced by `MySquadView.tsx`).
- [ ] **SKPORT Live Sanity Widget (Optional):** Surface live `curStamina/maxStamina` + cap ETA from SKPORT sync alongside Energy Alluvium farming recommendations.
- [ ] **SKPORT Active Party Detection (If API Exposes It):** Auto-set active `02 MY SQUAD` baseline from SKPORT if/when the SKPORT card payload includes active party slot ordering.

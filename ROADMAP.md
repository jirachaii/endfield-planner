# Endfield Planner (`endmin.dev`) — Feature & Quality Roadmap

> Current baseline: Live on **`https://endmin.dev`** (4-tab UI: `01 OPTIMIZER`, `02 MY SQUAD`, `03 MANIFEST`, `04 META`), **60/60 ground-truth checks** passing against live in-game screenshots & video clips, **0 / 12 gaps** against 846,000+ 4D weapon/gear brute-force tuples, **58,905-squad** P0 & P5 meta snapshots, and **13-tool MCP Co-Pilot (`v2.1.0`)**.

---

## Priority 1 — Full-Site Automated Test Suite (Playwright E2E + Solver Optimality)

Goal: Catch regressions, UI glitches, state leaks, and broken numbers automatically before any deploy or game patch.

- [ ] **Headless Browser E2E Suite (`npm run test:e2e` via Playwright):**
  - Launch against built `vite preview` / `cf dev` at both **Desktop (`1440×900`)** and **Mobile (`390×844`)** viewports.
  - Click through every tab, mode, toggle, modal, dropdown, and preset combination:
    - `01 OPTIMIZER`: `PILOT THIS OP` / `AUTO-PILOT` / `MY ACCOUNT BEST` (`FARMABLE MAX` & `AS-BUILT NOW`), `ALL OPS` / `OWNED`, `ALL WPN` / `≤5★` / `OWNED`, `Account Reality`, `Require Sustain`, Lock/Exclude teammates, `Parameters` drawer, `1 PER PILOT`.
    - `02 MY SQUAD`: `ACCOUNT REALITY` / `UNIFORM PRESET`, all 4 Operator Matrix slot pickers, all 4 Progression Ceiling cards (`01 CURRENT` → `02 OPTIMAL` → `03 FULLY MAXED` `MY POT | ALL P0 | ALL P5` → `04 BEST NEW SQUAD` `ALL OPS | OWNED`), `BUILD DOSSIER` / `UPGRADE ROADMAP` switch, `EDIT` modal, Presets save/load/delete.
    - `03 MANIFEST`: Toggle ops/weapons, weapon copy counts & per-copy potentials, `OperatorBuildModal` edits (level, potential, attribute nodes, talents, skills, weapon, essence, 4-slot gear + artifice), SKPORT/Enka fixture import & merge.
    - `04 META`: `All P0` / `All P5 Max`, `BEST EVER` / `WORST EVER` / `META DATA` (Bell Curve, Duo Synergies, 36-Op Tier List), `1 PER PILOT`, Operator Matrix filter (`ANY ROLE` vs `AS PILOT`), `META TEAMS` deep-link.
  - **Hard Assertions on Every Flow:**
    - Zero uncaught exceptions, console errors, `NaN` / `Infinity` / `undefined` in DOM, or broken images (`naturalWidth === 0`).
    - Zero horizontal overflow or clipped buttons at both desktop and `390×844` mobile widths.
    - **Zero cross-tab state bleed:** toggling `01 OPTIMIZER` filters never alters `02 MY SQUAD` or `04 META` numbers.
    - **Strict `Account Reality`:** never equips unowned 6★ weapons or leaks free `3/3` Artifice / `6/6/3` Essence onto bench/swapped units.
    - **Exact parity:** `04 META` `#1` DPS matches `META TEAMS` filtered `#1` DPS to the integer (never `> 100% OF META #1`).
- [ ] **Permanent 4D Brute-Force Optimality Test (`npm run test:optimality`):**
  - Promote our 12-squad 4D exhaustive weapon + gear brute-force audit (`687k+` weapon tuples & `159k+` gear-suit tuples) + random permutation invariance tests into `scripts/verify-optimality.ts`.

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

- [ ] **Mobile (`390×844`) Visual QA Pass:** Audit `02 MY SQUAD` 4-stage progression cards, `OperatorBuildModal`, and `04 META` tables on phone widths.
- [ ] **Cold First-Visit (Incognito) UX Pass:** Verify clean onboarding flow for brand-new visitors with `0/36` operators before any SKPORT/Enka sync.
- [ ] **Repo Hygiene:** Delete unused legacy `src/ui/BaselineCompareView.tsx` (replaced by `MySquadView.tsx`).
- [ ] **SKPORT Live Sanity Widget (Optional):** Surface live `curStamina/maxStamina` + cap ETA from SKPORT sync alongside Energy Alluvium farming recommendations.
- [ ] **SKPORT Active Party Detection (If API Exposes It):** Auto-set active `02 MY SQUAD` baseline from SKPORT if/when the SKPORT card payload includes active party slot ordering.

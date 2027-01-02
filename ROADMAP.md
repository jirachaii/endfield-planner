# Endfield Planner (`endmin.dev`) — Feature & Quality Roadmap

> Current baseline: Live on **`https://endmin.dev`** (5-tab / 5-canonical-route UI: `01 OPTIMIZER /`, `02 MY SQUAD /squad`, `03 MANIFEST /manifest`, `04 META /meta`, `05 BASE /base`), **60 combat + 44 base ground-truth checks** passing against live in-game captures, **0 / 12 gaps** against 836,000+ 4D weapon/gear brute-force tuples, **58,905-squad** P0 & P5 meta snapshots, **16-tool MCP Co-Pilot (`v2.3.0`)**, full SEO + Google/Bing Search Console verification, and cookieless Cloudflare Web Analytics.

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

## Priority 3 — OMV Dijiang Ship Base & Regional Outpost Liaison Optimizer

Goal: Use the player's already-synced Manifest (owned operators + promotion stages/levels) to compute optimal **OMV Dijiang** facility assignments, 24h auto-rotate Shift A/B schedules, and global-optimal **Valley IV & Wuling Outpost Liaisons**.

- [x] **Data Pipeline Extension (`scripts/fetch-raw-data.mjs` + `compile-game-data.mjs`):**
  - Pulls upstream `Spaceship*`, `Settlement*`, `DomainDataTable`, and `TagDataTable` from `rmxlinux/EndfieldData` (100% patch-day auto-updated) and compiles `src/data/base-data.json` (35 stationable operators × 2 Dijiang skills + exact `CharGrowthTable` unlock costs, 7 Reception clues, 6 regional Outposts, 36 tagged operators).
- [x] **Dijiang Shift & Outpost Liaison Solvers (`src/engine/dijiangOptimizer.ts`, `src/engine/outpostOptimizer.ts`):**
  - **24/7 Per-Cabin Auto-Rotate Shift Solver:** Exact live-verified mood math (`7.2%/hr` drop = `13h 53m`, `12.0%/hr` regen = `8h 20m`), zero double-booking across all 5 cabins × 2 shifts, asymmetric integer-hour splits (`00:00–24:00`), **Control Nexus Trust Farming Locks** (pin 0–6 ops), Skill-Tree Unlock modes (`BY LEVEL`, `MY UNLOCKS`, `MAX E4`), and high-value Skill-Tree Unlock ROI callouts.
  - **Global-Optimal Outpost Liaison Solver:** Exact branch-and-bound bipartite matching across all 6 Valley IV & Wuling outposts with per-outpost *"Maxed Lv"* toggles (ignoring Prosperity EXP to maximize Extra Stock Bills & Order Speed).
- [x] **UI, Live MCP Tools & Automated Tests (`src/ui/BaseView.tsx`, `scripts/verify-base.ts`, Playwright Test 09):**
  - Added **`05 BASE`** tab (`01 // OMV DIJIANG SHIFTS` + `02 // OUTPOST LIAISONS [6]`) with authentic 24h blue/white Auto-Rotate Schedule bars, `CONFIGURE BASE` modal (`BaseConfigModal.tsx`), SKPORT `level: 0` locked-outpost filtering, and full 4-viewport responsive QA (`1440`, `1024`, `768`, `390`).
  - Added hybrid MCP tools **`optimize_dijiang`** & **`optimize_outposts`** (upgraded to **`v2.3.0`**, 16 tools total including **`simulate_combat_timeline`** & **`swap_pilot`**) working both standalone and live-bridged with Fiona spotlight animations and Undo snapshots.

---

## Priority 4 — Fiona Motion System, Public Launch SEO & Gear Story-Gate Filter

Goal: Make the live AI Co-Pilot & solver feel alive across the whole site with tactile Endfield animations, ship public-launch SEO/security/analytics, and optionally prevent players from getting recommended late-story gear they haven't unlocked yet.

- [x] **Fiona Live Tactical Animations, Ability Matrix Medallions & Full-Site MCP (`v2.3.0`):**
  - Upgraded the real `FionaCommsToast.tsx` (preserving her 2D bust, paper-white + `#FFE600`, two-phase `SYNCING TELEMETRY` → `DIRECTIVE APPLIED`, 1.4s waveform settle), top-edge `0px`-CLS PAC Orbital Uplink bar + retracting pill, full-width `EndfieldTargetLock` halftone `R`-scanner, `220ms` `useTelemetryRoll`, `38ms` staggered rows, and optional muted-by-default Web Audio micro-SFX (`endfieldSfx.ts`).
  - Added Multi-Level Combat Talent Ability Matrix SVG medallions (`OFF | I | II | III`, wired into Account Reality DPS across `optimizer.ts` & `timelineSim.ts`), `CONFIGURE BASE` modal, and 100% UI-parity 16-tool MCP (`v2.3.0`).
- [x] **Public Launch Pre-Flight Audits, 5-Route SEO, Security Hardening & Cookieless Web Analytics:**
  - Passed two full `Gemini Carbon (High)` audits (`10/10 PASS`, `0` P0/P1, `0` CSP/console errors): removed `noindex`, shipped 5 flat pre-rendered canonical routes (`/`, `/squad`, `/manifest`, `/meta`, `/base`), real HTTP `404.html`, `@graph` JSON-LD, `llms.txt` + `.well-known/mcp.json`, strict CSP + same-origin Worker API hardening, Latin-only fonts + `React.lazy` splitting, WCAG AA contrast, Google Search Console & Bing Webmaster verification, and first-party cookieless Cloudflare Web Analytics (`/cdn-cgi/rum`).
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

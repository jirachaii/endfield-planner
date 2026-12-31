# Endfield Squad & Gear Optimizer

Client-side *Arknights: Endfield* team, weapon, and 3+1 Gold T4 gear optimizer built for **zero-swap (single controlled operator)** gameplay. Runs entirely in your browser with zero backend—all roster and potential settings are stored privately in `localStorage` with JSON export/import.

## Features
- **Zero-Swap Pilot & Auto-Pilot Solver:** Lock any operator as your active on-field **Pilot** (Basic Attacks, Final Strikes, SP flow) or switch to **Auto-Pilot** to find the highest-DPS squad containing a focus operator.
- **Game-Accurate Combat Math (v1.7):** Models universal DEF & RES, Physical vs. Arts transformative Status/Reaction scaling, per-30s Vulnerability & Infliction stack conservation, `6.5` Ult Energy per Battle Skill, bounded Link consumption, and full **P0–P5 Operator & Weapon Potentials**.
- **Off-Thread Web Worker Solver (~100–350ms):** Evaluates 6,500+ 4-operator combinations in a dedicated Web Worker with zero UI stutter.
- **Joint 3+1 Gold T4 Gear, Unique 6★ Weapons & Essence Farming:** Optimizes all 15 Gold T4 sets (179 pieces) and 87 weapons jointly across all 4 squadmates, enforces unique 6★ weapons (or custom copy counts `1×–4×`), lists runner-up weapons (with budget `≤5★`) & 3pc gear suits, and maps Energy Alluvium Essence farming domains.
- **Full Parameter Controls:** Lv90 / Lv80 presets, 1T Boss / 3T AoE, enemy DEF/RES presets, Lock & Exclude teammates, Zero-Swap Rotation Guide, Kit Inspector modal, and Markdown build summary copy.
- **Compare My Current Team (Benchmark):** Input your current 4 operators and per-slot weapon/gear overrides to compare **Current Setup** vs. **Same Squad + Optimal Gear** vs. **Best New Squad**.
- **Offline-First & Private:** Bundled local fonts (zero external CDNs), browser-only `localStorage` persistence, JSON roster export/import, and single-command Docker or static hosting.

## Run Locally
Requires **Node.js 22+** (required for `build:data`'s 64-bit JSON reviver support).

```bash
npm install
npm run dev
```
Open `http://localhost:5178`.

## Verification & Tests
```bash
npm run build
npm run test:math
npm run test:benchmarks
```

## Self-Host with Docker
```bash
docker compose up -d --build
```
Serves the built static app on port `5178` (`http://localhost:5178`).

## Static Hosting (Cloudflare / GitHub Pages / Netlify)
`npm run build` outputs a standalone static site to `dist/`. For subpath hosting (such as GitHub Pages at `/<repo>/`), build with:
```bash
VITE_BASE=/endfield-planner/ npm run build
```

## Refresh Game Data After a Patch
```bash
npm run fetch:data:force
npm run build:data
```
Compiled game data lives in `src/data/game-data.json` so end users never need to download raw tables to run or build the app.

## Disclaimer & Attribution
- **Unofficial fan tool:** Not affiliated with, endorsed by, or sponsored by Hypergryph, Mountain Contour, or Gryphline. *Arknights: Endfield* and all related names/terminology remain the property of their respective owners.
- **Game table data:** Compiled from [`rmxlinux/EndfieldData`](https://github.com/rmxlinux/EndfieldData) (`TableCfg` JSON tables, 36 operators up through v1.7).
- **License:** Original source code is released under the [MIT License](./LICENSE).

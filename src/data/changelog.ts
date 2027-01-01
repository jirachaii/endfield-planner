export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  highlights: string[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: 'v2.4',
    date: 'Jan 1, 2027',
    title: '05 Meta Tab — Exhaustive 58,905-Squad Best/Worst Leaderboards & Analytics',
    highlights: [
      'Added a dedicated 05 META top-level tab completely isolated from your personal roster, potentials, and synced levels so player data can never skew global numbers.',
      'Precomputed 100% of all 58,905 4-operator squads across all 4 pilots (235,620 full Stage-2 builds each) for both ALL P0 and ALL P5 MAX — instant (~2ms) switching between BEST EVER, WORST EVER, and 1 PER PILOT.',
      'Added META DATA analytics inside 05 META: full 58,905-squad DPS Bell Curve & percentiles, Top 10 Duo Synergies & Worst 10 Anti-Synergy pairs (out of 630 duos), and a sortable 36-Operator Mathematical Tier List.',
      'Added an Account Reality (Synced Levels) toggle inside 01 Optimizer → Parameters so you can compare your real synced bench levels against uniform Lv80/Lv90.',
    ],
  },
  {
    version: 'v2.3',
    date: 'Jan 1, 2027',
    title: 'Live-Client Ground-Truth Math & Sync Accuracy Pass',
    highlights: [
      'Replaced linear partial-Essence approximation with exact per-skill Lv1–Lv9 game-table lookups so partial Essence builds (e.g. 2/2/2, 3/3/1) and Lv8→Lv9 capstone jumps match the live client to 0.0%.',
      'Added exact weapon Breakthrough base-skill bounds (Lv1/20/40/60/80/90) and exact Lv1–Lv90 operator & weapon stat curves for accurate Upgrade Advisor bench-leveling deltas.',
      'Fixed Enka.Network gear sync icon-rotation mapping for all 9 pieces whose icon filename differs from their item ID (including Frontiers Armor T1/T2/T3).',
      'Matched Endfield’s exact base-attribute flooring and verified all stat sheets and live combat damage numbers (including hyperbolic Arts Intensity Electrification scaling) against live gameplay to 0.00%–0.04%.',
    ],
  },
  {
    version: 'v2.2',
    date: 'Jan 1, 2027',
    title: 'Endmin.dev Launch, Live AI Co-Pilot & UI Declutter',
    highlights: [
      'Launched on endmin.dev with an About, Privacy, AI Co-Pilot Guide, and Changelog modal.',
      'Added Live AI Co-Pilot (MCP) at https://endmin.dev/mcp — pair Claude, Antigravity, Cursor, or other AI assistants to inspect your account, run live builds, and update gear/skills from screenshots.',
      'Added Fiona Comms Officer in-game call notifications with change tags and 1-click Undo (15-step history + Read-Only safety switch).',
      'Decluttered 01 Optimizer & 04 Upgrades: calmer Top-5 squad list, compact status ribbon, collapsible combat math breakdown, weapon stats & passives inside Weapon Protocol, and auto-collapsed empty upgrade tiers.',
      'Added per-copy weapon potentials (e.g. Copy #1 P3 + Copy #2 P1 when owning multiple 6★ copies) and a detailed Weapon Inspector modal in 03 Manifest showing full passives, Essence domains, and Best Users.',
    ],
  },
  {
    version: 'v2.1',
    date: 'Dec 31, 2026',
    title: 'Account Sync Hub, Upgrade Advisor & Auto-Patch Support',
    highlights: [
      'Added 1-click Enka.Network UID sync, optional SKPORT full-roster import, and 15-minute 6-character Phone Transfer codes.',
      'Added 04 Upgrades (DPS-per-Effort Upgrade Advisor) ranking every upgrade from 0-sanity swaps and Artifice/Essence farming to headhunting banners, plus P0–P5 Potential Breakpoints.',
      'Added saved squad presets, #s=... shareable build links, and automated patch syncing with Day-1 provisional kits for newly released operators.',
    ],
  },
  {
    version: 'v2.0',
    date: 'Dec 30, 2026',
    title: 'Zero-Swap Combat Engine v2 & Full Asset Library',
    highlights: [
      'Overhauled the 30-second combat simulator for accurate SP economy, Arts Reactions, Physical Vulnerability/Crush stacks, Stagger uptime, P0–P5 potentials, and unique 6★ weapon sharing.',
      'Added official portraits and icons for all 36 operators, 87 weapons, 179 Gold T4 gear pieces, and Essence gems.',
      'Added Auto-Pilot mode, 02 Benchmark comparison view, weapon/gear alternatives, and Zero-Swap rotation guides.',
    ],
  },
  {
    version: 'v1.0',
    date: 'Dec 29, 2026',
    title: 'Initial Protocol Terminal Release',
    highlights: [
      'First release of the local-first Arknights: Endfield Controlled Pilot squad and 3+1 Gold T4 gear optimizer.',
    ],
  },
];

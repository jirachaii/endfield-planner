/**
 * Arknights: Endfield Protocol Terminal — Streamable HTTP MCP Server (`/mcp`)
 *
 * Implements Model Context Protocol (MCP) Streamable HTTP JSON-RPC 2.0 (`2025-03-26`)
 * with 16 tools (v2.3.0):
 * - 1 session pairing tool: `pair_session`
 * - 4 standalone catalog, meta & Enka tools: `search_catalog`, `inspect_operator`, `lookup_enka_uid`, `get_global_meta`
 * - 3 hybrid standalone + live browser tools: `simulate_combat_timeline`, `optimize_dijiang`, `optimize_outposts`
 * - 8 live browser-bridged planner tools forwarded to `CopilotRoom` Durable Object
 */

import rawEnkaIdMap from '../src/data/enka-id-map.json';
import rawGameData from '../src/data/game-data.json';
import rawGlobalMetaSnapshot from '../src/data/global-meta-snapshot.json';
import {
  BASE_DATA,
  DEFAULT_DIJIANG_SETTINGS,
  formatHoursMinutes,
  optimizeDijiang,
} from '../src/engine/dijiangOptimizer';
import {
  DEFAULT_OUTPOST_SETTINGS,
  optimizeOutposts,
} from '../src/engine/outpostOptimizer';
import { evaluateBaselineSquad } from '../src/engine/optimizer';
import { simulateTeamTimeline } from '../src/engine/timelineSim';
import { OPERATOR_KITS } from '../src/engine/operatorKits';
import type {
  CopilotLiveToolName,
  CopilotToolName,
} from '../src/copilot/copilotTypes';
import type {
  GameData,
  GearPieceRaw,
  GearSuitRaw,
  OperatorRaw,
  WeaponRaw,
} from '../src/types';
import {
  type DurableObjectNamespaceLike,
  mintStandaloneSessionId,
  parsePairToken,
  parseSessionToken,
} from './copilotRoom';

export interface McpEnv {
  COPILOT_ROOM?: DurableObjectNamespaceLike;
}

export const COPILOT_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, Accept',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id',
};

const MCP_DEFAULT_PROTOCOL_VERSION = '2025-03-26';
const MCP_SERVER_NAME = 'endfield-protocol-terminal';
const MCP_SERVER_VERSION = '2.3.0';
const MAX_MCP_BODY_BYTES = 256 * 1024;
const ENKA_USER_AGENT = 'EndfieldPlanner/1.0 (+https://endmin.dev)';
const UID_REGEX = /^\d{6,15}$/;

const LIVE_TOOLS: ReadonlySet<string> = new Set<CopilotLiveToolName>([
  'get_account_state',
  'find_best_teams',
  'get_upgrade_ladder',
  'compare_squad',
  'get_member_alternatives',
  'simulate_combat_timeline',
  'optimize_dijiang',
  'optimize_outposts',
  'update_roster',
  'update_operator_investment',
  'manage_squads_and_sync',
]);

// ── Static Game Data & Enka Indexes (loaded once per Worker isolate) ──

interface EnkaIdMapShape {
  avatars: Record<string, string>;
  weapons: Record<string, string>;
  equips: Record<string, string>;
  gemTerms: Record<string, { termType: number; tagId: string }>;
}

const GAME_DATA = rawGameData as unknown as GameData;
const ENKA_MAP: EnkaIdMapShape = {
  avatars: (rawEnkaIdMap as Partial<EnkaIdMapShape>)?.avatars ?? {},
  weapons: (rawEnkaIdMap as Partial<EnkaIdMapShape>)?.weapons ?? {},
  equips: (rawEnkaIdMap as Partial<EnkaIdMapShape>)?.equips ?? {},
  gemTerms: (rawEnkaIdMap as Partial<EnkaIdMapShape>)?.gemTerms ?? {},
};

const ENDMIN_ALIASES = new Set([
  'chr_0002_endminm',
  'chr_0003_endminf',
  'chr_9000_endmin',
  'endmin',
  'endministrator',
]);

const OPERATORS_BY_ID = new Map<string, OperatorRaw>(
  GAME_DATA.operators.map((op) => [op.id.toLowerCase(), op])
);
const OPERATORS_BY_NAME = new Map<string, OperatorRaw>(
  GAME_DATA.operators.map((op) => [op.name.trim().toLowerCase(), op])
);

const WEAPONS_BY_ID = new Map<string, WeaponRaw>(
  GAME_DATA.weapons.map((w) => [w.id.toLowerCase(), w])
);
const WEAPONS_BY_NAME = new Map<string, WeaponRaw>(
  GAME_DATA.weapons.map((w) => [w.name.trim().toLowerCase(), w])
);

const PIECES_BY_ID = new Map<string, GearPieceRaw>(
  GAME_DATA.gearPieces.map((p) => [p.id.toLowerCase(), p])
);
const PIECES_BY_NAME = new Map<string, GearPieceRaw>(
  GAME_DATA.gearPieces.map((p) => [p.name.trim().toLowerCase(), p])
);

interface DomainSummary {
  id: string;
  name: string;
  weaponCount: number;
  sixStarWeapons: string[];
  weapons: Array<{ id: string; name: string; rarity: number; weaponType: string }>;
}

const DOMAINS_LIST: DomainSummary[] = (() => {
  const byId = new Map<string, DomainSummary>();
  for (const w of GAME_DATA.weapons) {
    for (const d of w.essenceDomains ?? []) {
      let entry = byId.get(d.id);
      if (!entry) {
        entry = {
          id: d.id,
          name: d.name,
          weaponCount: 0,
          sixStarWeapons: [],
          weapons: [],
        };
        byId.set(d.id, entry);
      }
      entry.weaponCount += 1;
      if (w.rarity === 6) {
        entry.sixStarWeapons.push(w.name);
      }
      entry.weapons.push({
        id: w.id,
        name: w.name,
        rarity: w.rarity,
        weaponType: w.weaponType,
      });
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
})();

// ── JSON-RPC 2.0 Types & Helpers ──

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

interface McpToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

interface McpToolDefinition {
  name: CopilotToolName;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: McpToolAnnotations;
}

interface ToolExecutionResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
  newSessionId?: string;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return null;
}

function clampInt(val: unknown, min: number, max: number, fallback = min): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function mcpJsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
      ...COPILOT_CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function rpcOk(
  id: string | number | null,
  result: unknown,
  extraHeaders: Record<string, string> = {}
): Response {
  return mcpJsonResponse({ jsonrpc: '2.0', id, result }, 200, extraHeaders);
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string,
  status = 200,
  data?: unknown
): Response {
  const errorObj: Record<string, unknown> = { code, message };
  if (data !== undefined) errorObj.data = data;
  return mcpJsonResponse({ jsonrpc: '2.0', id, error: errorObj }, status);
}

function toolOk(data: unknown, newSessionId?: string): ToolExecutionResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    newSessionId,
  };
}

function toolErr(error: string, details?: Record<string, unknown>): ToolExecutionResult {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(details ? { error, ...details } : { error }, null, 2),
      },
    ],
    isError: true,
  };
}

async function readBoundedBody(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const contentLength = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Request payload exceeds ${Math.round(maxBytes / 1024)} KB limit.`,
    };
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Request payload exceeds ${Math.round(maxBytes / 1024)} KB limit.`,
    };
  }
  return { ok: true, text: new TextDecoder().decode(buf) };
}

function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('Authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match ? match[1].trim() : null;
}

// ── All 16 MCP Tool Schemas (v2.3.0) ──

const CUSTOM_GEAR_SLOT_SCHEMA = {
  type: 'object',
  additionalProperties: {
    type: 'object',
    properties: {
      body: { type: 'string', description: 'Body armor piece name or ID' },
      gloves: { type: 'string', description: 'Gloves piece name or ID' },
      kit1: { type: 'string', description: 'First kit piece name or ID' },
      kit2: { type: 'string', description: 'Second kit piece name or ID' },
    },
  },
};

export const MCP_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: 'pair_session',
    description:
      'Claim a one-time pairing token (`ef_pair_...`) from the user\'s Endfield Protocol Terminal AI Co-Pilot drawer to bind this AI session to their live browser tab. Returns a dedicated `sessionId` (`ef_sess_...`) and updates the `Mcp-Session-Id` header. Pass `sessionId` into live tool calls if your client does not persist updated session headers.',
    inputSchema: {
      type: 'object',
      properties: {
        token: {
          type: 'string',
          description: 'One-time pairing token starting with `ef_pair_...` copied from Endfield Protocol Terminal.',
        },
        clientName: {
          type: 'string',
          description: 'Optional display name shown in the browser Co-Pilot UI (e.g. "Claude", "Cursor", "ChatGPT").',
        },
      },
      required: ['token'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'search_catalog',
    description:
      'Standalone (no browser tab required). Search the Arknights: Endfield Protocol Terminal database for operators, weapons, Gold T4 gear pieces, gear suits, or Essence farming domains.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search text matching names, IDs, stats, essence terms, or suit effects. Pass "" to list filtered entries.',
        },
        category: {
          type: 'string',
          enum: ['all', 'operators', 'weapons', 'gear', 'suits', 'domains'],
          description: 'Catalog section to search (default: "all").',
        },
        element: {
          type: 'string',
          description: 'Optional element filter for operators (Physical, Heat, Electric, Cryo, Nature).',
        },
        weaponType: {
          type: 'string',
          description: 'Optional weapon type filter for operators and weapons (Sword, Arts Unit, Great Sword, Polearm, Handcannon).',
        },
      },
      required: ['query'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'inspect_operator',
    description:
      'Standalone (no browser tab required). Inspect complete stats (Lv80/Lv90), combat kit multipliers, combo trigger, SP economy, talents, potentials, and recommended weapons/domains for any Endfield operator.',
    inputSchema: {
      type: 'object',
      properties: {
        operator: {
          type: 'string',
          description: 'Operator name or ID (e.g. "Laevatain", "Perlica", "Endministrator", "chr_0016_laevat").',
        },
      },
      required: ['operator'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'lookup_enka_uid',
    description:
      'Standalone (no browser tab required). Fetch a public Arknights: Endfield Business Card showcase from Enka.Network by 6–15 digit UID and decode its operators, levels, skills, weapons, essence ranks, and Gold T4 gear.',
    inputSchema: {
      type: 'object',
      properties: {
        uid: {
          type: 'string',
          description: '6 to 15 digit numeric Endfield UID.',
        },
      },
      required: ['uid'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'get_global_meta',
    description:
      'Standalone (no browser tab required). Query the 100% exhaustive precomputed 58,905-squad global meta proof (235,620 full Stage-2 builds each for All P0 and All P5 Max, Lv90/Sk12/Max Essence & Artifice, Boss 100/20): Best Ever teams, Worst Ever teams, DPS Bell Curve percentiles, Top/Worst Duo Synergies (out of 630 pairs), and the 36-Operator Mathematical Tier List.',
    inputSchema: {
      type: 'object',
      properties: {
        preset: {
          type: 'string',
          enum: ['p0', 'p5'],
          description: 'Investment ceiling: "p0" (All P0 base, default) or "p5" (All P5 Max ops & weapons).',
        },
        section: {
          type: 'string',
          enum: ['summary', 'best', 'worst', 'tier_list', 'duos'],
          description: 'What to return (default: "summary" with Bell Curve, Top 5 Best, Top 5 Worst, Top 5 Duos & Top 10 Ops).',
        },
        uniquePilots: {
          type: 'boolean',
          description: 'For "best" or "worst", return at most 1 squad per unique Pilot instead of absolute rankings.',
        },
        topN: {
          type: 'number',
          description: 'Max entries to return for lists (default 10, max 36 for tier_list or 15 for teams).',
        },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'get_account_state',
    description:
      'Live browser tool. Read the user\'s current Endfield Protocol Terminal state: owned operators & weapons, potentials, per-operator investments, active optimizer settings, current baseline/benchmark squad, saved presets, and permission mode.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Optional paired session ID (`ef_sess_...`) returned by `pair_session`.',
        },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'find_best_teams',
    description:
      'Live browser tool. Run the real Endfield Protocol Terminal zero-swap DPS optimizer in the user\'s browser — either for a chosen Focus/Pilot operator OR in `mode: "account_best"` to scan every 4-operator team across the user\'s owned operators, owned weapons, and potentials (auto-picking the best Pilot). Always enforces Manifest 1×–4× 6★ weapon copy counts.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['focus', 'account_best'],
          description: '"focus" optimizes around `pilot`; "account_best" scans all owned 4-operator combinations using owned weapons & potentials (no `pilot` needed).',
        },
        pilot: {
          type: 'string',
          description: 'Pilot/focus operator name or ID (required when mode is "focus"; omit when mode is "account_best").',
        },
        roleMode: {
          type: 'string',
          enum: ['pilot', 'auto_pilot'],
          description: 'Whether `pilot` is forced as controlled operator ("pilot") or optimizer picks best pilot in squad ("auto_pilot").',
        },
        rosterMode: {
          type: 'string',
          enum: ['all', 'owned'],
          description: 'Search all 36 operators or restrict to the user\'s owned roster.',
        },
        weaponMode: {
          type: 'string',
          enum: ['all', 'no_6star', 'owned'],
          description: 'Weapon pool constraint ("all", "no_6star", or "owned").',
        },
        potentialMode: {
          type: 'string',
          enum: ['mine', 'all_p0', 'all_p5'],
          description: 'Potential assumption ("mine" uses user potentials, "all_p0", or "all_p5").',
        },
        targetMode: {
          type: 'string',
          enum: ['boss', 'aoe'],
          description: 'Single-target Boss or Multi-target AoE profile.',
        },
        levelPreset: {
          type: 'string',
          enum: ['lv90', 'lv80'],
          description: 'Target level preset when Account Reality is off ("lv90" or "lv80").',
        },
        enemyPreset: {
          type: 'string',
          enum: ['standard', 'weak', 'high_res', 'high_def'],
          description: 'Enemy defensive profile.',
        },
        requireSustain: {
          type: 'boolean',
          description: 'If true, require at least one healer/shielder sustain unit in every team.',
        },
        useAccountInvestment: {
          type: 'boolean',
          description: 'If true, evaluate strictly in Account Reality (owned ops, owned weapons, real synced levels, skills, essences & artifice — 0/3 and 0/0/0 fallbacks).',
        },
        lockedTeammates: {
          type: 'array',
          items: { type: 'string' },
          description: 'Up to 3 teammate names or IDs that must be included in every team.',
        },
        excludedOperators: {
          type: 'array',
          items: { type: 'string' },
          description: 'Operator names or IDs to exclude from search.',
        },
        topN: {
          type: 'number',
          description: 'Number of top teams to return (default 5, max 15).',
        },
        sessionId: {
          type: 'string',
          description: 'Optional paired session ID (`ef_sess_...`).',
        },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'get_upgrade_ladder',
    description:
      'Live browser tool. Compute the exact DPS-gain upgrade priority ladder (levels, skills, weapons, essence domains, gear suits/pieces, artifice, and potentials) for the active squad or a named saved preset.',
    inputSchema: {
      type: 'object',
      properties: {
        presetName: {
          type: 'string',
          description: 'Optional saved preset name to analyze instead of the current baseline squad.',
        },
        useAccountInvestment: {
          type: 'boolean',
          description: 'Whether to evaluate against current Account Reality investment.',
        },
        sessionId: {
          type: 'string',
          description: 'Optional paired session ID (`ef_sess_...`).',
        },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'compare_squad',
    description:
      'Live browser tool. Simulate and benchmark a custom 4-operator squad (with optional custom weapons and 4-slot Gold T4 gear overrides) against the user\'s current baseline squad or optimizer ceiling.',
    inputSchema: {
      type: 'object',
      properties: {
        pilot: {
          type: 'string',
          description: 'Controlled pilot operator name or ID.',
        },
        teammates: {
          type: 'array',
          items: { type: 'string' },
          description: '3 teammate operator names or IDs.',
        },
        customWeapons: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Optional map of operator name/ID -> weapon name/ID.',
        },
        customGear: {
          ...CUSTOM_GEAR_SLOT_SCHEMA,
          description: 'Optional map of operator name/ID -> `{ body, gloves, kit1, kit2 }` gear piece names/IDs.',
        },
        sessionId: {
          type: 'string',
          description: 'Optional paired session ID (`ef_sess_...`).',
        },
      },
      required: ['pilot', 'teammates'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'get_member_alternatives',
    description:
      'Live browser tool. Rank alternative weapons and 3+1 Gold T4 gear builds for a specific operator inside the active squad context, showing DPS deltas and Essence farming domains.',
    inputSchema: {
      type: 'object',
      properties: {
        operator: {
          type: 'string',
          description: 'Operator name or ID to evaluate weapon and gear alternatives for.',
        },
        sessionId: {
          type: 'string',
          description: 'Optional paired session ID (`ef_sess_...`).',
        },
      },
      required: ['operator'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'update_roster',
    description:
      'Live write tool (requires View & Edit permission in browser; supports 1-click Undo). Add/remove owned operators and weapons, update operator/weapon potentials (0–5), or set owned 6-star weapon copy counts.',
    inputSchema: {
      type: 'object',
      properties: {
        addOperators: {
          type: 'array',
          items: { type: 'string' },
          description: 'Operator names or IDs to mark as owned.',
        },
        removeOperators: {
          type: 'array',
          items: { type: 'string' },
          description: 'Operator names or IDs to remove from owned roster.',
        },
        addWeapons: {
          type: 'array',
          items: { type: 'string' },
          description: 'Weapon names or IDs to mark as owned.',
        },
        removeWeapons: {
          type: 'array',
          items: { type: 'string' },
          description: 'Weapon names or IDs to remove from owned weapons.',
        },
        operatorPotentials: {
          type: 'object',
          additionalProperties: { type: 'number' },
          description: 'Map of operator name/ID -> potential level (0 to 5).',
        },
        weaponPotentials: {
          type: 'object',
          additionalProperties: { type: 'number' },
          description: 'Map of weapon name/ID -> refine/potential level (0 to 5).',
        },
        weaponCopies: {
          type: 'object',
          additionalProperties: { type: 'number' },
          description: 'Map of 6-star weapon name/ID -> owned copy count (1 to 4).',
        },
        weaponCopyPotentials: {
          type: 'object',
          additionalProperties: {
            type: 'array',
            items: { type: 'number' },
          },
          description: 'Optional map of weapon name/ID -> array of per-copy potentials (e.g. `[3, 1]` when owning one P3 copy and one P1 copy).',
        },
        note: {
          type: 'string',
          description: 'Optional short summary shown in the Fiona live action log.',
        },
        sessionId: {
          type: 'string',
          description: 'Optional paired session ID (`ef_sess_...`).',
        },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'update_operator_investment',
    description:
      'Live write tool (requires View & Edit permission; supports 1-click Undo). Update one or more operators\' Account Reality investment: level, promotion, potential, skill levels (1–12), equipped weapon + refine + 3 essence ranks, and 4-slot Gold T4 gear + artifice ranks.',
    inputSchema: {
      type: 'object',
      properties: {
        updates: {
          type: 'array',
          description: 'List of per-operator investment updates.',
          items: {
            type: 'object',
            properties: {
              operator: { type: 'string', description: 'Operator name or ID.' },
              level: { type: 'number', description: 'Operator level (1–90).' },
              promotion: { type: 'number', description: 'Promotion/break stage (0–4).' },
              attributeNodeStage: { type: 'number', description: 'Attribute Increase talent node stage (0–4).' },
              talentLevels: {
                type: 'array',
                items: { type: 'number' },
                minItems: 2,
                maxItems: 2,
                description: 'Exact Combat Talent ranks `[slot0Lv, slot1Lv]` (0..maxLevel, where maxLevel is 1, 2, or 3 per operator).',
              },
              unlockedTalents: {
                type: 'array',
                items: { type: 'boolean' },
                minItems: 2,
                maxItems: 2,
                description: 'Legacy boolean unlock flags for Combat Talents I & II (prefer `talentLevels` for exact ranks).',
              },
              dijiangSkillNodes: {
                type: 'array',
                items: { type: 'number' },
                minItems: 2,
                maxItems: 2,
                description: 'Unlocked OMV Dijiang ship skill-tree node levels `[slot0Lv(0..2), slot1Lv(0..2)]`.',
              },
              potential: { type: 'number', description: 'Operator potential (0–5).' },
              skillLevels: {
                type: 'object',
                properties: {
                  basic: { type: 'number' },
                  battle: { type: 'number' },
                  combo: { type: 'number' },
                  ultimate: { type: 'number' },
                },
              },
              equippedWeapon: { type: 'string', description: 'Equipped weapon name or ID.' },
              equippedWeaponLevel: { type: 'number', description: 'Weapon level (1–90).' },
              equippedWeaponRefine: { type: 'number', description: 'Weapon refine/potential (0–5).' },
              essenceRanks: {
                type: 'array',
                items: { type: 'number' },
                minItems: 3,
                maxItems: 3,
                description: '3 Essence term ranks `[attr, secondary, skill]` (0–9 each).',
              },
              equippedGear: {
                type: 'object',
                properties: {
                  body: { type: 'string' },
                  gloves: { type: 'string' },
                  kit1: { type: 'string' },
                  kit2: { type: 'string' },
                },
              },
              gearArtificeBySlot: {
                type: 'object',
                properties: {
                  body: { type: 'number' },
                  gloves: { type: 'number' },
                  kit1: { type: 'number' },
                  kit2: { type: 'number' },
                },
              },
            },
            required: ['operator'],
          },
        },
        enableAccountReality: {
          type: 'boolean',
          description: 'If true, automatically enable Account Reality mode in the planner.',
        },
        note: {
          type: 'string',
          description: 'Optional short summary shown in the Fiona live action log.',
        },
        sessionId: {
          type: 'string',
          description: 'Optional paired session ID (`ef_sess_...`).',
        },
      },
      required: ['updates'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'manage_squads_and_sync',
    description:
      'Live write tool (requires View & Edit permission; supports 1-click Undo). Set the active baseline squad, save/load/delete named squad presets, switch the active UI tab, or trigger an Enka UID account sync inside the browser.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'set_baseline',
            'swap_pilot',
            'save_preset',
            'load_preset',
            'delete_preset',
            'switch_tab',
            'sync_enka',
          ],
          description: 'Action to execute in the browser planner.',
        },
        pilot: { type: 'string', description: 'Pilot operator name or ID (for set_baseline/save_preset).' },
        teammates: {
          type: 'array',
          items: { type: 'string' },
          description: '3 teammate operator names or IDs (for set_baseline/save_preset).',
        },
        customWeapons: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Optional map of operator name/ID -> weapon name/ID.',
        },
        customGear: {
          ...CUSTOM_GEAR_SLOT_SCHEMA,
          description: 'Optional map of operator name/ID -> `{ body, gloves, kit1, kit2 }`.',
        },
        presetName: { type: 'string', description: 'Preset name (for save_preset/load_preset/delete_preset).' },
        tab: {
          type: 'string',
          enum: ['optimizer', 'squad', 'roster', 'meta', 'base', 'compare', 'upgrades'],
          description:
            'Target tab (for switch_tab): "optimizer" (01 Optimizer), "squad" (02 My Squad), "roster" (03 Manifest), "meta" (04 Meta), "base" (05 Base — Dijiang & Outposts). Legacy aliases "compare" and "upgrades" open 02 My Squad.',
        },
        uid: { type: 'string', description: '6–15 digit Endfield UID (for sync_enka).' },
        mergeMode: {
          type: 'string',
          enum: ['merge', 'replace'],
          description: 'How to apply synced Enka data to roster (default "merge").',
        },
        applyToBenchmark: {
          type: 'boolean',
          description: 'If true on sync_enka, also load showcase operators into the benchmark squad.',
        },
        note: { type: 'string', description: 'Optional short summary shown in the Fiona live action log.' },
        sessionId: { type: 'string', description: 'Optional paired session ID (`ef_sess_...`).' },
      },
      required: ['action'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'optimize_dijiang',
    description:
      'Optimize OMV Dijiang ship cabin placements (Control Nexus, 2× MFG Cabins, Growth Chamber, Reception Room) and exact 24h Shift A / Shift B Auto-Rotate schedules with zero operator double-booking. Supports pinning up to 6 operators in Control Nexus for Trust farming regardless of buffs. Works both paired (displays live on 05 BASE via Fiona!) and standalone.',
    inputSchema: {
      type: 'object',
      properties: {
        priority: {
          type: 'string',
          enum: ['balanced', 'mfg', 'growth', 'clues'],
          description: 'Optimization priority focus (default "balanced").',
        },
        trustOperators: {
          type: 'array',
          items: { type: 'string' },
          description: 'Up to 6 operator names/IDs to pin into Control Nexus for Trust farming regardless of cabin buffs.',
        },
        mfg1Target: {
          type: 'string',
          enum: ['op_exp', 'wpn_exp'],
          description: 'MFG Cabin #1 target ("op_exp" or "wpn_exp").',
        },
        mfg2Target: {
          type: 'string',
          enum: ['op_exp', 'wpn_exp'],
          description: 'MFG Cabin #2 target ("op_exp" or "wpn_exp").',
        },
        growthTarget: {
          type: 'string',
          enum: ['fungi', 'plants', 'minerals'],
          description: 'Growth Chamber crop target ("fungi", "plants", or "minerals").',
        },
        receptionTarget: {
          type: 'string',
          enum: ['speed', 'clue_1', 'clue_2', 'clue_3', 'clue_4', 'clue_5', 'clue_6', 'clue_7'],
          description: 'Reception Room mode ("speed" for general clue speed, or "clue_1".."clue_7" to hunt a specific clue).',
        },
        shiftMode: {
          type: 'string',
          enum: ['two_shift_24h', 'single_shift_peak'],
          description: '"two_shift_24h" (default 24/7 sustainable Shift A/B rotation) or "single_shift_peak".',
        },
        skillUnlockMode: {
          type: 'string',
          enum: ['by_level', 'custom_nodes', 'max_e4'],
          description: 'Use synced operator Promotion levels ("by_level"), user custom node toggles ("custom_nodes"), or preview all E4 ("max_e4").',
        },
        roomLevels: {
          type: 'object',
          properties: {
            control_nexus: { type: 'number', description: 'Control Nexus level (1..5)' },
            mfg_1: { type: 'number', description: 'MFG Cabin #1 level (0..3; 0 = unbuilt)' },
            mfg_2: { type: 'number', description: 'MFG Cabin #2 level (0..3; 0 = unbuilt)' },
            growth: { type: 'number', description: 'Growth Chamber level (0..3; 0 = unbuilt)' },
            reception: { type: 'number', description: 'Reception Room level (0..3; 0 = unbuilt)' },
          },
          description: 'Optional cabin levels override (0 hides unbuilt cabins).',
        },
        customNodeUnlocks: {
          type: 'object',
          additionalProperties: {
            type: 'array',
            items: { type: 'number' },
            minItems: 2,
            maxItems: 2,
          },
          description: 'Optional per-operator custom Dijiang node unlocks (`{ "Perlica": [2, 2] }`) when using `custom_nodes`.',
        },
        ownedOnly: {
          type: 'boolean',
          description: 'Restrict to owned operators (default true when paired, false standalone unless ownedOperators provided).',
        },
        ownedOperators: {
          type: 'array',
          items: { type: 'string' },
          description: 'Standalone only: optional list of owned operator names/IDs.',
        },
        navigateToTab: {
          type: 'boolean',
          description: 'When paired, switch the browser to 05 BASE -> Dijiang Shifts and highlight the layout (default true).',
        },
        sessionId: { type: 'string', description: 'Optional paired session ID (`ef_sess_...`).' },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'optimize_outposts',
    description:
      'Compute the mathematically global-optimal Outpost Liaison assignments across all 6 Valley IV and Wuling regional outposts by matching Faction, Hobby, and Expertise tags. Supports ignoring Prosperity EXP on maxed-level outposts to maximize Extra Stock Bills & Order Generation Speed. Works both paired (lights up 05 BASE -> Outpost Liaisons via Fiona!) and standalone.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['leveling_all', 'max_stock_bills'],
          description: '"leveling_all" (match all 3 slots) or "max_stock_bills" (ignore Prosperity EXP and maximize Stock Bills + Order Speed).',
        },
        maxedOutposts: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of outpost names/IDs already at max level (their Prosperity EXP slot is ignored).',
        },
        unlockedRegions: {
          type: 'array',
          items: { type: 'string', enum: ['Valley IV', 'Wuling'] },
          description: 'Regions to include (default ["Valley IV", "Wuling"]).',
        },
        unlockedOutposts: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of specific unlocked outpost names/IDs (hides locked outposts from optimization).',
        },
        ownedOnly: {
          type: 'boolean',
          description: 'Restrict to owned operators (default true when paired, false standalone unless ownedOperators provided).',
        },
        ownedOperators: {
          type: 'array',
          items: { type: 'string' },
          description: 'Standalone only: optional list of owned operator names/IDs.',
        },
        navigateToTab: {
          type: 'boolean',
          description: 'When paired, switch the browser to 05 BASE -> Outpost Liaisons (default true).',
        },
        sessionId: { type: 'string', description: 'Optional paired session ID (`ef_sess_...`).' },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'simulate_combat_timeline',
    description:
      'Run the discrete-event Combat Rotation Timeline Simulator (30s–120s, Smart AI vs Basic-First, exact SP/USP/QTE/Stagger windows & 5s peak burst DPS). Works both paired (runs against the user\'s active baseline or a custom 4-op squad and opens 02 MY SQUAD via Fiona!) and standalone (pass `pilot` + 3 `teammates`).',
    inputSchema: {
      type: 'object',
      properties: {
        pilot: {
          type: 'string',
          description: 'Optional controlled Pilot operator name/ID (required standalone; defaults to active baseline pilot when paired).',
        },
        teammates: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional 3 teammate names/IDs (required standalone; defaults to active baseline teammates when paired).',
        },
        durationSec: {
          type: 'number',
          description: 'Simulation duration in seconds (10–120, default 30).',
        },
        initialSp: {
          type: 'number',
          description: 'Starting Team SP (0–300, default 200).',
        },
        mode: {
          type: 'string',
          enum: ['smart', 'basic_first'],
          description: 'Rotation policy: "smart" (reaction-aware Battle Skill priority, default) or "basic_first" (Final Strike opener).',
        },
        useAccountInvestment: {
          type: 'boolean',
          description: 'When paired, evaluate using Account Reality investment (defaults to current planner setting).',
        },
        navigateToTab: {
          type: 'boolean',
          description: 'When paired, switch browser to 02 MY SQUAD (default true).',
        },
        sessionId: { type: 'string', description: 'Optional paired session ID (`ef_sess_...`).' },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

// ── Standalone Tool Logic: search_catalog, inspect_operator, lookup_enka_uid ──

function resolveOperatorStandalone(input: unknown): OperatorRaw | undefined {
  if (input === null || input === undefined) return undefined;
  const raw = String(input).trim();
  if (!raw) return undefined;

  const fromEnka = ENKA_MAP.avatars[raw];
  const candidate = (fromEnka ?? raw).trim();
  const lower = candidate.toLowerCase();

  if (ENDMIN_ALIASES.has(lower)) {
    return (
      OPERATORS_BY_ID.get('chr_0003_endminf') ??
      OPERATORS_BY_NAME.get('endministrator')
    );
  }

  const exact = OPERATORS_BY_ID.get(lower) ?? OPERATORS_BY_NAME.get(lower);
  if (exact) return exact;

  // Substring / prefix match fallback
  const startsWith = GAME_DATA.operators.filter(
    (o) => o.name.toLowerCase().startsWith(lower) || o.id.toLowerCase().includes(lower)
  );
  if (startsWith.length === 1) return startsWith[0];

  const includes = GAME_DATA.operators.filter((o) =>
    o.name.toLowerCase().includes(lower)
  );
  if (includes.length === 1) return includes[0];

  return undefined;
}

function resolveWeaponStandalone(input: unknown): WeaponRaw | undefined {
  if (input === null || input === undefined) return undefined;
  const raw = String(input).trim();
  if (!raw) return undefined;
  const mapped = ENKA_MAP.weapons[raw];
  const lower = (mapped ?? raw).trim().toLowerCase();
  return WEAPONS_BY_ID.get(lower) ?? WEAPONS_BY_NAME.get(lower);
}

function resolveGearPieceStandalone(input: unknown): GearPieceRaw | undefined {
  if (input === null || input === undefined) return undefined;
  const raw = String(input).trim();
  if (!raw) return undefined;
  const mapped = ENKA_MAP.equips[raw];
  const lower = (mapped ?? raw).trim().toLowerCase();
  return PIECES_BY_ID.get(lower) ?? PIECES_BY_NAME.get(lower);
}

function matchesQueryTokens(haystack: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const lower = haystack.toLowerCase();
  return tokens.every((t) => lower.includes(t));
}

function runSearchCatalog(args: Record<string, unknown>): ToolExecutionResult {
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  const rawCategory =
    typeof args.category === 'string' ? args.category.trim().toLowerCase() : 'all';
  const category = ['all', 'operators', 'weapons', 'gear', 'suits', 'domains'].includes(
    rawCategory
  )
    ? rawCategory
    : 'all';
  const elementFilter =
    typeof args.element === 'string' ? args.element.trim().toLowerCase() : '';
  const weaponTypeFilter =
    typeof args.weaponType === 'string' ? args.weaponType.trim().toLowerCase() : '';

  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  const perCategoryLimit = category === 'all' ? 12 : 30;

  const result: Record<string, unknown> = {
    query,
    category,
    filters: {
      ...(elementFilter ? { element: elementFilter } : {}),
      ...(weaponTypeFilter ? { weaponType: weaponTypeFilter } : {}),
    },
    catalogMeta: GAME_DATA.meta,
  };

  if (category === 'all' || category === 'operators') {
    const matches = GAME_DATA.operators.filter((op) => {
      if (elementFilter && op.element.toLowerCase() !== elementFilter) return false;
      if (weaponTypeFilter && op.weaponType.toLowerCase() !== weaponTypeFilter) return false;
      const kit = OPERATOR_KITS[op.id];
      const hay = [
        op.id,
        op.name,
        op.element,
        op.profession,
        op.weaponType,
        op.mainAttr,
        op.subAttr,
        `${op.rarity}star`,
        kit?.talents?.summary ?? '',
        kit?.combo?.triggerLabel ?? '',
      ].join(' ');
      return matchesQueryTokens(hay, tokens);
    });
    result.operators = {
      total: matches.length,
      items: matches.slice(0, perCategoryLimit).map((op) => ({
        id: op.id,
        name: op.name,
        rarity: op.rarity,
        element: op.element,
        profession: op.profession,
        weaponType: op.weaponType,
        mainAttr: op.mainAttr,
        subAttr: op.subAttr,
        atkLv90: op.statsLv90.atk,
      })),
    };
  }

  if (category === 'all' || category === 'weapons') {
    const matches = GAME_DATA.weapons.filter((w) => {
      if (weaponTypeFilter && w.weaponType.toLowerCase() !== weaponTypeFilter) return false;
      const hay = [
        w.id,
        w.name,
        w.weaponType,
        `${w.rarity}star`,
        w.essenceTerms?.attr ?? '',
        w.essenceTerms?.secondary ?? '',
        w.essenceTerms?.skill ?? '',
        ...(w.essenceDomains ?? []).map((d) => d.name),
        ...(w.skills ?? []).map((s) => `${s.name} ${s.desc}`),
      ].join(' ');
      return matchesQueryTokens(hay, tokens);
    });
    result.weapons = {
      total: matches.length,
      items: matches.slice(0, perCategoryLimit).map((w) => ({
        id: w.id,
        name: w.name,
        rarity: w.rarity,
        weaponType: w.weaponType,
        baseAtkLv90: w.baseAtkLv90,
        essenceTerms: w.essenceTerms,
        essenceDomains: (w.essenceDomains ?? []).map((d) => d.name),
      })),
    };
  }

  if (category === 'all' || category === 'gear') {
    const matches = GAME_DATA.gearPieces.filter((p) => {
      const statKeys = Object.keys(p.statsMax ?? {}).join(' ');
      const hay = [p.id, p.name, p.part, p.suitId, p.suitName, statKeys].join(' ');
      return matchesQueryTokens(hay, tokens);
    });
    result.gear = {
      total: matches.length,
      items: matches.slice(0, perCategoryLimit).map((p) => ({
        id: p.id,
        name: p.name,
        part: p.part,
        suitId: p.suitId,
        suitName: p.suitName,
        def: p.def,
        statsMax: p.statsMax,
      })),
    };
  }

  if (category === 'all' || category === 'suits') {
    const matches = GAME_DATA.gearSuits.filter((s: GearSuitRaw) => {
      const hay = [s.id, s.name, s.skillId, s.desc].join(' ');
      return matchesQueryTokens(hay, tokens);
    });
    result.suits = {
      total: matches.length,
      items: matches.slice(0, perCategoryLimit).map((s) => ({
        id: s.id,
        name: s.name,
        desc: s.desc,
        pieceCount: GAME_DATA.gearPieces.filter((p) => p.suitId === s.id).length,
      })),
    };
  }

  if (category === 'all' || category === 'domains') {
    const matches = DOMAINS_LIST.filter((d) => {
      const hay = [d.id, d.name, ...d.weapons.map((w) => w.name)].join(' ');
      return matchesQueryTokens(hay, tokens);
    });
    result.domains = {
      total: matches.length,
      items: matches.slice(0, perCategoryLimit).map((d) => ({
        id: d.id,
        name: d.name,
        weaponCount: d.weaponCount,
        sixStarWeapons: d.sixStarWeapons,
      })),
    };
  }

  return toolOk(result);
}

function runInspectOperator(args: Record<string, unknown>): ToolExecutionResult {
  const query = typeof args.operator === 'string' ? args.operator.trim() : '';
  if (!query) {
    return toolErr('Missing required argument `operator` (name or ID).');
  }

  const op = resolveOperatorStandalone(query);
  if (!op) {
    const lower = query.toLowerCase();
    const suggestions = GAME_DATA.operators
      .filter(
        (o) =>
          o.name.toLowerCase().includes(lower) ||
          lower.includes(o.name.toLowerCase().slice(0, 3))
      )
      .slice(0, 8)
      .map((o) => `${o.name} (${o.id})`);
    return toolErr(`Operator "${query}" not found in Endfield catalog.`, {
      suggestions:
        suggestions.length > 0
          ? suggestions
          : GAME_DATA.operators.slice(0, 10).map((o) => o.name),
    });
  }

  const kit = OPERATOR_KITS[op.id];
  const recommendedWeapons = (op.recommendedWeaponIds ?? [])
    .map((id) => WEAPONS_BY_ID.get(id.toLowerCase()))
    .filter((w): w is WeaponRaw => Boolean(w))
    .map((w) => ({
      id: w.id,
      name: w.name,
      rarity: w.rarity,
      baseAtkLv90: w.baseAtkLv90,
      essenceTerms: w.essenceTerms,
      essenceDomains: (w.essenceDomains ?? []).map((d) => d.name),
    }));

  const summarizeSkill = (slot?: { name: string; desc: string; skills: Array<{ id: string; cd: number; cost: number }> }) => {
    if (!slot) return undefined;
    return {
      name: slot.name,
      desc: slot.desc,
      subSkills: slot.skills.map((s) => ({ id: s.id, cd: s.cd, cost: s.cost })),
    };
  };

  return toolOk({
    id: op.id,
    name: op.name,
    rarity: op.rarity,
    element: op.element,
    profession: op.profession,
    weaponType: op.weaponType,
    mainAttr: op.mainAttr,
    subAttr: op.subAttr,
    statsLv80: op.statsLv80,
    statsLv90: op.statsLv90,
    basicChain: op.basicChain,
    combatKit: kit
      ? {
          basicCycleSec: kit.basicCycleSec,
          battle: kit.battle,
          combo: kit.combo,
          ultimate: kit.ultimate,
          talents: kit.talents,
        }
      : null,
    skills: {
      basic: summarizeSkill(op.skills.basic),
      battle: summarizeSkill(op.skills.battle),
      combo: summarizeSkill(op.skills.combo),
      ultimate: summarizeSkill(op.skills.ultimate),
    },
    talents: op.talents.map((t) => ({ id: t.id, name: t.name, desc: t.desc })),
    potentials: op.potentials.map((p) => ({
      level: p.level,
      name: p.name,
      desc: p.desc,
    })),
    recommendedWeapons,
  });
}

// ── Standalone Enka.Network Decoder ──

function classifySkillSlot(rawTag: unknown): 'basic' | 'battle' | 'combo' | 'ultimate' | null {
  if (typeof rawTag !== 'string' || !rawTag.trim()) return null;
  const s = rawTag.trim().toLowerCase();
  if (s.includes('ultimate') || s === 'ult') return 'ultimate';
  if (s.includes('combo') || s.includes('chain')) return 'combo';
  if (s.includes('normalskill') || s.includes('normal_skill') || s === 'battle') return 'battle';
  if (s.includes('normalattack') || s.includes('normal_attack') || s === 'basic') return 'basic';
  return null;
}

function decodeEnkaSkills(
  charObj: Record<string, unknown>,
  fallbackLevel: number
): { basic: number; battle: number; combo: number; ultimate: number } {
  const found: Partial<Record<'basic' | 'battle' | 'combo' | 'ultimate', number>> = {};
  const skillInfo = asRecord(charObj.skillInfo);
  const levelLookup = new Map<string, number>();

  const sources = [
    skillInfo?.levelInfo,
    skillInfo?.skillGroupLevel,
    skillInfo?.skillLevelMap,
    skillInfo?.levels,
    skillInfo?.levelMap,
    charObj.skillGroupLevel,
    charObj.skillLevelMap,
    charObj.skillLevels,
    skillInfo,
  ];

  for (const src of sources) {
    if (Array.isArray(src)) {
      for (const item of src) {
        const rec = asRecord(item);
        if (!rec) continue;
        const key = String(rec.id ?? rec.skillId ?? rec.skillGroupId ?? rec.type ?? '');
        const rawLv = rec.skillLevel ?? rec.skillEnhancedLevel ?? rec.level ?? rec.lv ?? rec.rank ?? rec.value;
        const n = typeof rawLv === 'number' ? rawLv : Number(rawLv);
        if (Number.isFinite(n) && n >= 1) {
          const lv = clampInt(n, 1, 12);
          if (key) levelLookup.set(key, lv);
          const slot = classifySkillSlot(key);
          if (slot && found[slot] === undefined) found[slot] = lv;
        }
      }
    } else {
      const rec = asRecord(src);
      if (!rec) continue;
      for (const [k, v] of Object.entries(rec)) {
        const vRec = asRecord(v);
        const rawLv = vRec ? (vRec.level ?? vRec.lv ?? vRec.rank ?? vRec.value) : v;
        const n = typeof rawLv === 'number' ? rawLv : Number(rawLv);
        if (Number.isFinite(n) && n >= 1) {
          const lv = clampInt(n, 1, 12);
          levelLookup.set(k, lv);
          const slot = classifySkillSlot(k);
          if (slot && found[slot] === undefined) found[slot] = lv;
        }
      }
    }
  }

  if (skillInfo) {
    const pairs: Array<['basic' | 'battle' | 'combo' | 'ultimate', string[]]> = [
      ['basic', ['normalAttack', 'NormalAttack', 'basic']],
      ['battle', ['normalSkill', 'NormalSkill', 'battle']],
      ['combo', ['comboSkill', 'ComboSkill', 'combo']],
      ['ultimate', ['ultimateSkill', 'UltimateSkill', 'ultimate']],
    ];
    for (const [slot, props] of pairs) {
      if (found[slot] !== undefined) continue;
      for (const p of props) {
        const val = skillInfo[p];
        if (typeof val === 'string' && levelLookup.has(val)) {
          found[slot] = levelLookup.get(val)!;
          break;
        }
        const n = typeof val === 'number' ? val : Number(skillInfo[`${p}Lv`] ?? skillInfo[`${p}Level`]);
        if (Number.isFinite(n) && n >= 1) {
          found[slot] = clampInt(n, 1, 12);
          break;
        }
      }
    }
  }

  return {
    basic: found.basic ?? fallbackLevel,
    battle: found.battle ?? fallbackLevel,
    combo: found.combo ?? fallbackLevel,
    ultimate: found.ultimate ?? fallbackLevel,
  };
}

function decodeEnkaEssenceRanks(gemRaw: unknown): [number, number, number] | undefined {
  const gem = asRecord(gemRaw);
  if (!gem) return undefined;
  const rawTerms = gem.terms ?? gem.termList ?? gem.termMap;
  if (!rawTerms) return undefined;

  const byType: Record<number, number> = {};
  const positional: number[] = [];

  if (Array.isArray(rawTerms)) {
    for (const entry of rawTerms) {
      if (typeof entry === 'number') {
        positional.push(clampInt(entry, 0, 9, 0));
        continue;
      }
      const rec = asRecord(entry);
      if (!rec) continue;
      const termId = rec.termNumId ?? rec.termId ?? rec.id ?? rec.termNum ?? rec.key;
      const rank = clampInt(rec.cost ?? rec.level ?? rec.lv ?? rec.rank ?? rec.value ?? 0, 0, 9, 0);
      const tType =
        typeof rec.termType === 'number'
          ? rec.termType
          : termId !== undefined
            ? ENKA_MAP.gemTerms[String(termId)]?.termType
            : undefined;
      if (tType === 1 || tType === 2 || tType === 3) {
        byType[tType] = Math.max(byType[tType] ?? 0, rank);
      } else {
        positional.push(rank);
      }
    }
  } else {
    const rec = asRecord(rawTerms);
    if (rec) {
      for (const [k, v] of Object.entries(rec)) {
        const vRec = asRecord(v);
        const rank = clampInt(
          vRec ? (vRec.cost ?? vRec.level ?? vRec.lv ?? vRec.rank ?? vRec.value ?? 0) : v,
          0,
          9,
          0
        );
        const tType =
          typeof vRec?.termType === 'number'
            ? vRec.termType
            : ENKA_MAP.gemTerms[String(k)]?.termType;
        if (tType === 1 || tType === 2 || tType === 3) {
          byType[tType] = Math.max(byType[tType] ?? 0, rank);
        } else {
          positional.push(rank);
        }
      }
    }
  }

  const r1 = byType[1] ?? positional[0] ?? 0;
  const r2 = byType[2] ?? positional[1] ?? 0;
  const r3 = byType[3] ?? positional[2] ?? 0;
  return r1 > 0 || r2 > 0 || r3 > 0 ? [r1, r2, r3] : undefined;
}

function decodeEnkaArtifice(enhanceRaw: unknown): number {
  if (typeof enhanceRaw === 'number' && Number.isFinite(enhanceRaw)) {
    return Math.min(3, Math.max(0, Math.round(enhanceRaw * 100) / 100));
  }
  const values: number[] = [];
  if (Array.isArray(enhanceRaw)) {
    for (const item of enhanceRaw) {
      const rec = asRecord(item);
      const raw = rec ? (rec.level ?? rec.lv ?? rec.rank ?? rec.value) : item;
      const n = typeof raw === 'number' ? raw : Number(raw);
      if (Number.isFinite(n)) values.push(Math.min(3, Math.max(0, n)));
    }
  } else {
    const rec = asRecord(enhanceRaw);
    if (rec) {
      for (const v of Object.values(rec)) {
        const n = typeof v === 'number' ? v : Number(v);
        if (Number.isFinite(n)) values.push(Math.min(3, Math.max(0, n)));
      }
    }
  }
  if (values.length === 0) return 0;
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.min(3, Math.max(0, Math.round(avg * 100) / 100));
}

async function runLookupEnkaUid(args: Record<string, unknown>): Promise<ToolExecutionResult> {
  const uid = typeof args.uid === 'string' ? args.uid.trim() : String(args.uid ?? '').trim();
  if (!UID_REGEX.test(uid)) {
    return toolErr('Invalid UID — enter a 6 to 15 digit numeric Endfield UID.');
  }

  let upstream: Response;
  try {
    upstream = await fetch(`https://enka.network/api/ef/uid/${uid}`, {
      method: 'GET',
      headers: {
        'User-Agent': ENKA_USER_AGENT,
        Accept: 'application/json',
      },
    });
  } catch {
    return toolErr('Enka.Network is currently unreachable or under maintenance.');
  }

  if (upstream.status === 404) {
    return toolErr(
      `UID ${uid} not found on Enka.Network. Verify the UID and make sure the in-game Business Card showcase is public.`
    );
  }
  if (upstream.status === 429) {
    return toolErr('Enka.Network rate limit reached. Wait a few seconds and retry.');
  }
  if (upstream.status === 424 || upstream.status >= 500) {
    return toolErr('Game maintenance or Enka.Network unavailable.');
  }
  if (!upstream.ok) {
    return toolErr(`Enka.Network returned HTTP ${upstream.status}.`);
  }

  let raw: Record<string, unknown>;
  try {
    raw = (await upstream.json()) as Record<string, unknown>;
  } catch {
    return toolErr('Enka.Network returned invalid JSON.');
  }

  const playerInfo = asRecord(raw.playerInfo) ?? raw;
  const businessCard =
    asRecord(playerInfo.businessCard) ?? asRecord(raw.businessCard) ?? playerInfo;
  const statistic = asRecord(businessCard.statistic) ?? asRecord(playerInfo.statistic);

  const charList = Array.isArray(businessCard.charList)
    ? businessCard.charList
    : Array.isArray(playerInfo.charList)
      ? playerInfo.charList
      : [];
  const charDataList = Array.isArray(playerInfo.charData)
    ? playerInfo.charData
    : Array.isArray(raw.charData)
      ? raw.charData
      : Array.isArray(playerInfo.avatarInfoList)
        ? playerInfo.avatarInfoList
        : [];

  const showcase: Array<Record<string, unknown>> = [];

  charDataList.forEach((entry, idx) => {
    const c = asRecord(entry);
    if (!c) return;
    const listEntry = asRecord(charList[idx]);

    let op =
      resolveOperatorStandalone(c.templateId ?? c.avatarId ?? c.charId ?? c.id) ??
      resolveOperatorStandalone(
        listEntry?.templateId ?? listEntry?.avatarId ?? listEntry?.charId ?? listEntry?.id ?? charList[idx]
      );

    if (!op) {
      const skillInfo = asRecord(c.skillInfo);
      const normalSkill = skillInfo?.normalSkill ?? skillInfo?.NormalSkill;
      if (typeof normalSkill === 'string') {
        op = resolveOperatorStandalone(normalSkill.replace(/_NormalSkill$/i, ''));
      }
    }
    if (!op) return;

    const level = clampInt(c.level ?? c.lv ?? listEntry?.level ?? 90, 1, 90, 90);
    const promotion = clampInt(
      c.breakStage ?? c.promotion ?? c.evolvePhase ?? (level > 80 ? 4 : level > 60 ? 3 : 2),
      0,
      4,
      level >= 81 ? 4 : 3
    );
    const potential = clampInt(
      c.potentialLevel ?? c.potentialLv ?? c.potential ?? c.rank ?? listEntry?.potentialLevel ?? 0,
      0,
      5,
      0
    );
    const fallbackSkillLv = level >= 81 ? 12 : level >= 60 ? 9 : Math.max(1, Math.floor(level / 10) + 1);
    const skillLevels = decodeEnkaSkills(c, fallbackSkillLv);

    const wObj = asRecord(c.weapon) ?? asRecord(c.weaponInfo);
    const wpnCandidate = resolveWeaponStandalone(wObj?.templateId ?? wObj?.weaponId ?? wObj?.id);
    const validWpn =
      wpnCandidate && wpnCandidate.weaponType === op.weaponType ? wpnCandidate : undefined;

    const essenceRanks = decodeEnkaEssenceRanks(
      wObj?.attachedGem ?? c.attachedGem ?? wObj?.gem
    );

    const gear: Record<string, { id: string; name: string; suitName: string; artifice: number }> = {};
    const rawEquips = c.equip ?? c.equips ?? c.equipList ?? c.equipMap ?? c.equipment;
    const equipEntries: Array<{ slot?: number; data: Record<string, unknown> }> = [];

    if (Array.isArray(rawEquips)) {
      rawEquips.forEach((it, i) => {
        const rec = asRecord(it);
        if (!rec) return;
        const inner = asRecord(rec.value) ?? asRecord(rec.equip) ?? rec;
        const slotNum = rec.key ?? rec.slot ?? rec.pos ?? rec.index;
        equipEntries.push({
          slot: slotNum !== undefined && Number.isFinite(Number(slotNum)) ? Number(slotNum) : i,
          data: inner,
        });
      });
    } else {
      const rec = asRecord(rawEquips);
      if (rec) {
        for (const [k, v] of Object.entries(rec)) {
          const inner = asRecord(v);
          if (!inner) continue;
          equipEntries.push({
            slot: Number.isFinite(Number(k)) ? Number(k) : undefined,
            data: inner,
          });
        }
      }
    }

    for (const { slot, data } of equipEntries) {
      const piece = resolveGearPieceStandalone(
        data.templateId ?? data.templateid ?? data.equipId ?? data.itemId ?? data.id
      );
      if (!piece) continue;
      const artifice = decodeEnkaArtifice(
        data.enhance ?? data.enhanceList ?? data.artifice ?? data.forge
      );
      const slotKey =
        piece.part === 'body'
          ? 'body'
          : piece.part === 'gloves'
            ? 'gloves'
            : slot === 3 || gear.kit1
              ? 'kit2'
              : 'kit1';
      gear[slotKey] = {
        id: piece.id,
        name: piece.name,
        suitName: piece.suitName,
        artifice,
      };
    }

    showcase.push({
      operatorId: op.id,
      name: op.name,
      rarity: op.rarity,
      element: op.element,
      level,
      promotion,
      potential,
      skillLevels,
      weapon: validWpn
        ? {
            id: validWpn.id,
            name: validWpn.name,
            rarity: validWpn.rarity,
            level: clampInt(wObj?.weaponLv ?? wObj?.level ?? wObj?.lv ?? level, 1, 90, level),
            refine: clampInt(
              wObj?.refineLv ?? wObj?.refineLevel ?? wObj?.potentialLevel ?? wObj?.potential ?? 0,
              0,
              5,
              0
            ),
            essenceRanks,
          }
        : null,
      gear,
    });
  });

  // Fallback summary if showcase details were hidden and only charList exists
  if (showcase.length === 0 && charList.length > 0) {
    for (const entry of charList) {
      const rec = asRecord(entry);
      const op = resolveOperatorStandalone(
        rec?.templateId ?? rec?.avatarId ?? rec?.charId ?? rec?.id ?? entry
      );
      if (!op) continue;
      showcase.push({
        operatorId: op.id,
        name: op.name,
        rarity: op.rarity,
        element: op.element,
        level: clampInt(rec?.level ?? 90, 1, 90, 90),
        potential: clampInt(rec?.potentialLevel ?? 0, 0, 5, 0),
        detailsHidden: true,
      });
    }
  }

  return toolOk({
    uid,
    playerName:
      String(
        businessCard.name ??
          businessCard.nickname ??
          playerInfo.name ??
          playerInfo.nickname ??
          'Endministrator'
      ).trim() || 'Endministrator',
    authorityLevel: Number(businessCard.adventureLevel ?? businessCard.level ?? playerInfo.level) || undefined,
    worldLevel:
      businessCard.worldLevel !== undefined ? Number(businessCard.worldLevel) : undefined,
    reportedOperatorCount: Number(statistic?.charNum ?? businessCard.charNum) || undefined,
    reportedWeaponCount: Number(statistic?.weaponNum ?? businessCard.weaponNum) || undefined,
    ttlSec: Number(raw.ttl) || 60,
    showcaseCount: showcase.length,
    showcase,
  });
}

interface SnapshotTeamCompact {
  controlledId: string;
  memberIds: string[];
  weaponIds: string[];
  gearIds: string[][];
  dps: number;
}

interface SnapshotPresetCompact {
  evaluatedSquads: number;
  evaluatedCount: number;
  bestTeams: SnapshotTeamCompact[];
  worstTeams: SnapshotTeamCompact[];
  bestUniquePilots: SnapshotTeamCompact[];
  worstUniquePilots: SnapshotTeamCompact[];
  analytics?: {
    bellCurve: {
      min: number;
      p01: number;
      p05: number;
      p10: number;
      p25: number;
      median: number;
      mean: number;
      p75: number;
      p90: number;
      p95: number;
      p99: number;
      max: number;
    };
    operatorStats: Array<{
      id: string;
      name: string;
      rarity: number;
      element: string;
      avgDps: number;
      bestDps: number;
      worstDps: number;
      pilotPct: number;
      top100Count: number;
      bottom100Count: number;
    }>;
    topDuos: Array<{
      aName: string;
      bName: string;
      pairAvgDps: number;
      synergyLift: number;
      bestDps: number;
    }>;
    worstDuos: Array<{
      aName: string;
      bName: string;
      pairAvgDps: number;
      synergyLift: number;
      bestDps: number;
    }>;
  };
}

function hydrateCompactMetaTeam(t: SnapshotTeamCompact) {
  return {
    totalDps: Math.round(t.dps),
    pilot: OPERATORS_BY_ID.get(t.controlledId.toLowerCase())?.name ?? t.controlledId,
    members: t.memberIds.map((opId, idx) => {
      const op = OPERATORS_BY_ID.get(opId.toLowerCase());
      const wpnId = t.weaponIds[idx] ?? '';
      const wpn = WEAPONS_BY_ID.get(wpnId.toLowerCase());
      const gearIds = t.gearIds[idx] ?? [];
      return {
        name: op?.name ?? opId,
        role: opId === t.controlledId ? 'PILOT' : 'AI',
        weapon: wpn?.name ?? wpnId,
        gear: gearIds.map((gid) => PIECES_BY_ID.get(gid.toLowerCase())?.name ?? gid),
      };
    }),
  };
}

function runGetGlobalMeta(args: Record<string, unknown>): ToolExecutionResult {
  const presetArg = args.preset === 'p5' ? 'p5' : 'p0';
  const presetKey = presetArg === 'p5' ? 'p5_lv90_boss' : 'p0_lv90_boss';
  const section =
    args.section === 'best' ||
    args.section === 'worst' ||
    args.section === 'tier_list' ||
    args.section === 'duos'
      ? args.section
      : 'summary';
  const uniquePilots = Boolean(args.uniquePilots);
  const presets = (
    rawGlobalMetaSnapshot as unknown as {
      meta?: { compiledAt?: string; operatorCount?: number };
      presets?: Record<string, SnapshotPresetCompact>;
    }
  ).presets;
  const entry = presets?.[presetKey];
  if (!entry) {
    return toolErr(`Global meta snapshot preset "${presetKey}" is unavailable.`);
  }

  const header = {
    preset: presetArg === 'p5' ? 'All P5 Max (Ops & Weapons P5)' : 'All P0 Base',
    assumptions: 'Lv90 · Skill 12 · Max Essence 6/6/3 · Max Artifice 3/3 · Boss 100/20 · Unique 6★ Weapons',
    evaluatedSquads: entry.evaluatedSquads,
    evaluatedBuilds: entry.evaluatedCount,
  };

  if (section === 'best') {
    const topN = clampInt(args.topN, 1, 15, 10);
    const list = uniquePilots ? entry.bestUniquePilots : entry.bestTeams;
    return toolOk({
      ...header,
      section: uniquePilots ? 'best_unique_pilots' : 'best',
      teams: list.slice(0, topN).map(hydrateCompactMetaTeam),
    });
  }

  if (section === 'worst') {
    const topN = clampInt(args.topN, 1, 15, 10);
    const list = uniquePilots ? entry.worstUniquePilots : entry.worstTeams;
    return toolOk({
      ...header,
      section: uniquePilots ? 'worst_unique_pilots' : 'worst',
      teams: list.slice(0, topN).map(hydrateCompactMetaTeam),
    });
  }

  if (section === 'tier_list') {
    const topN = clampInt(args.topN, 1, 36, 36);
    const stats = entry.analytics?.operatorStats ?? [];
    return toolOk({
      ...header,
      section: 'tier_list',
      operators: stats.slice(0, topN),
    });
  }

  if (section === 'duos') {
    const topN = clampInt(args.topN, 1, 15, 10);
    return toolOk({
      ...header,
      section: 'duos',
      topDuos: (entry.analytics?.topDuos ?? []).slice(0, topN),
      worstDuos: (entry.analytics?.worstDuos ?? []).slice(0, topN),
    });
  }

  // Default: concise full summary
  return toolOk({
    ...header,
    section: 'summary',
    bellCurve: entry.analytics?.bellCurve ?? null,
    topBestTeams: entry.bestTeams.slice(0, 5).map(hydrateCompactMetaTeam),
    topWorstTeams: entry.worstTeams.slice(0, 5).map(hydrateCompactMetaTeam),
    topOperatorsByAvgDps: (entry.analytics?.operatorStats ?? []).slice(0, 10),
    topSynergyDuos: (entry.analytics?.topDuos ?? []).slice(0, 5),
    worstAntiSynergyDuos: (entry.analytics?.worstDuos ?? []).slice(0, 5),
  });
}

// ── Durable Object Claim & Live Command Forwarding ──

async function claimPairingToken(
  pairToken: string,
  clientName: string,
  env: McpEnv
): Promise<
  | { ok: true; mcpSessionId: string; clientName: string; pairedAt: string }
  | { ok: false; status: number; error: string }
> {
  if (!env.COPILOT_ROOM) {
    return {
      ok: false,
      status: 503,
      error:
        'AI Co-Pilot Durable Object (`COPILOT_ROOM`) is not configured on this deployment.',
    };
  }

  const parsed = parsePairToken(pairToken);
  if (!parsed) {
    return {
      ok: false,
      status: 400,
      error:
        'Invalid pairing token format. Expected a token starting with `ef_pair_...` from the Endfield Protocol Terminal AI Co-Pilot drawer.',
    };
  }

  const stub = env.COPILOT_ROOM.get(env.COPILOT_ROOM.idFromName(parsed.roomId));
  const res = await stub.fetch('https://copilot-room/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pairToken: pairToken.trim(),
      clientName,
    }),
  });

  let payload: {
    mcpSessionId?: string;
    clientName?: string;
    pairedAt?: string;
    error?: string;
  } = {};
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    // Fallback below
  }

  if (!res.ok || !payload.mcpSessionId) {
    return {
      ok: false,
      status: res.status,
      error: payload.error || `Failed to claim pairing token (HTTP ${res.status}).`,
    };
  }

  return {
    ok: true,
    mcpSessionId: payload.mcpSessionId,
    clientName: payload.clientName || clientName,
    pairedAt: payload.pairedAt || new Date().toISOString(),
  };
}

function resolvePairedSessionId(
  request: Request,
  args: Record<string, unknown>
): string | null {
  const fromArgs =
    typeof args.sessionId === 'string' ? args.sessionId.trim() : '';
  if (fromArgs && parseSessionToken(fromArgs)) {
    return fromArgs;
  }

  const fromHeader = (request.headers.get('Mcp-Session-Id') ?? '').trim();
  if (fromHeader && parseSessionToken(fromHeader)) {
    return fromHeader;
  }

  const fromBearer = extractBearerToken(request);
  if (fromBearer && parseSessionToken(fromBearer)) {
    return fromBearer;
  }

  return null;
}

async function runLiveTool(
  tool: CopilotLiveToolName,
  args: Record<string, unknown>,
  request: Request,
  env: McpEnv
): Promise<ToolExecutionResult> {
  if (!env.COPILOT_ROOM) {
    return toolErr(
      'AI Co-Pilot Durable Object (`COPILOT_ROOM`) is not configured on this deployment.'
    );
  }

  const mcpSessionId = resolvePairedSessionId(request, args);
  if (!mcpSessionId) {
    const rawArgSession =
      typeof args.sessionId === 'string' ? args.sessionId.trim() : '';
    if (rawArgSession && parsePairToken(rawArgSession)) {
      return toolErr(
        'You passed an unredeemed pairing token (`ef_pair_...`) as `sessionId`. Call `pair_session({ token })` first to claim it and obtain a paired `ef_sess_...` session ID.'
      );
    }
    const headerSession = (request.headers.get('Mcp-Session-Id') ?? '').trim();
    if (headerSession.startsWith('ef_stand_')) {
      return toolErr(
        'Your MCP client kept its initial standalone `Mcp-Session-Id` header (`ef_stand_...`). If you already called `pair_session`, pass the returned `sessionId` (`ef_sess_...`) explicitly in the `sessionId` argument of this tool call (do NOT ask the user for a new pairing token). If you have not paired yet, ask the user for their `ef_pair_...` token from AI Co-Pilot and call `pair_session({ token })`.'
      );
    }
    return toolErr(
      'This tool requires a live paired browser session. Ask the user to open AI Co-Pilot in endmin.dev, copy their `ef_pair_...` token, and call `pair_session({ token })` first.'
    );
  }

  const parsed = parseSessionToken(mcpSessionId);
  if (!parsed) {
    return toolErr('Malformed MCP session ID. Call `pair_session` with a fresh pairing token.');
  }

  // Strip `sessionId` before forwarding clean tool arguments to the browser
  const forwardedArgs: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (k !== 'sessionId') forwardedArgs[k] = v;
  }

  const stub = env.COPILOT_ROOM.get(env.COPILOT_ROOM.idFromName(parsed.roomId));
  let res: Response;
  try {
    res = await stub.fetch('https://copilot-room/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mcpSessionId,
        tool,
        args: forwardedArgs,
      }),
    });
  } catch {
    return toolErr('Failed to reach Co-Pilot room Durable Object.');
  }

  let data: { ok?: boolean; result?: unknown; error?: string } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    return toolErr(`Unexpected response from Co-Pilot room (HTTP ${res.status}).`);
  }

  if (!res.ok || !data.ok) {
    return toolErr(
      data.error || `Live tool "${tool}" failed (HTTP ${res.status}).`
    );
  }

  return toolOk(data.result ?? { ok: true });
}

// ── Main JSON-RPC Dispatcher ──

async function dispatchToolCall(
  name: string,
  args: Record<string, unknown>,
  request: Request,
  env: McpEnv
): Promise<ToolExecutionResult> {
  switch (name) {
    case 'pair_session': {
      const token = typeof args.token === 'string' ? args.token.trim() : '';
      if (!token) {
        return toolErr('Missing required argument `token` (`ef_pair_...`).');
      }
      const clientName =
        typeof args.clientName === 'string' && args.clientName.trim()
          ? args.clientName.trim()
          : 'AI Co-Pilot';
      const claimed = await claimPairingToken(token, clientName, env);
      if (!claimed.ok) {
        return toolErr(claimed.error);
      }
      return toolOk(
        {
          paired: true,
          sessionId: claimed.mcpSessionId,
          clientName: claimed.clientName,
          pairedAt: claimed.pairedAt,
          hint: 'Live browser session is now paired! Pass `sessionId` on subsequent live tool calls if your MCP client does not automatically persist updated `Mcp-Session-Id` response headers.',
        },
        claimed.mcpSessionId
      );
    }

    case 'search_catalog':
      return runSearchCatalog(args);

    case 'inspect_operator':
      return runInspectOperator(args);

    case 'lookup_enka_uid':
      return runLookupEnkaUid(args);

    case 'get_global_meta':
      return runGetGlobalMeta(args);

    case 'simulate_combat_timeline': {
      const sess = resolvePairedSessionId(request, args);
      if (sess && parseSessionToken(sess) && env.COPILOT_ROOM) {
        return runLiveTool('simulate_combat_timeline', args, request, env);
      }
      const pilotOp = resolveOperatorStandalone(args.pilot);
      const rawMates = Array.isArray(args.teammates) ? args.teammates : [];
      if (!pilotOp || rawMates.length !== 3) {
        return toolErr(
          'Standalone `simulate_combat_timeline` requires `pilot` and 3 `teammates` (or pair a browser session via `pair_session` to simulate your active squad).'
        );
      }
      const mateOps = rawMates
        .map((m) => resolveOperatorStandalone(m))
        .filter((o): o is OperatorRaw => Boolean(o));
      if (mateOps.length !== 3) {
        return toolErr('Could not resolve all 3 teammates for standalone combat simulation.');
      }
      const durationSec = clampInt(args.durationSec, 10, 120, 30);
      const initialSp = clampInt(args.initialSp, 0, 300, 200);
      const mode = args.mode === 'basic_first' ? 'basic_first' : 'smart';
      const defaultSettings = {
        rosterMode: 'all' as const,
        weaponMode: 'all' as const,
        weaponInvestment: 'p0_essence' as const,
        potentialMode: 'all_p0' as const,
        weaponHasEssence: true,
        gearArtifice: 'max' as const,
        enemyDef: 100,
        enemyRes: 20,
        requireSustain: false,
        lockedTeammates: [],
        excludedOperators: [],
        ownedOperators: GAME_DATA.operators.map((o) => o.id),
        ownedWeapons: GAME_DATA.weapons.map((w) => w.id),
        operatorPotentials: {},
        weaponPotentials: {},
        uniqueSixStarWeapons: true,
        targetMode: 'boss' as const,
        levelPreset: 'lv90' as const,
      };
      const evalRes = evaluateBaselineSquad(
        {
          controlledId: pilotOp.id,
          teammateIds: mateOps.map((m) => m.id),
          customWeapons: {},
          customGear: {},
        },
        defaultSettings
      );
      const team = evalRes?.currentAsIs;
      if (!team) {
        return toolErr('Failed to build standalone squad for timeline simulation.');
      }
      const sim = simulateTeamTimeline(team, defaultSettings, {
        durationSec,
        initialSp,
        mode,
      });
      const totalSimDps = Math.max(1, sim.totalDps);
      return toolOk({
        mode: 'standalone',
        rotationMode: sim.mode,
        squad: team.members.map((m) => m.operator.name).join(' / '),
        durationSec: sim.durationSec,
        initialSp: sim.initialSp,
        totalDps: Math.round(sim.totalDps),
        steadyStateDps: Math.round(sim.steadyStateDps),
        peakBurstDps5s: Math.round(sim.peakBurstDps5s),
        peakBurstWindowStartSec: sim.peakBurstWindowStart,
        staggerCount: sim.staggerCount,
        staggerUptimePct: Math.round(sim.staggerUptime * 100),
        reactionCounts: sim.reactionCounts,
        members: sim.members.map((m) => ({
          name: m.operatorName,
          role: m.isControlled ? 'PILOT' : 'AI',
          dps: Math.round(m.dps.total),
          sharePct: Math.round((m.dps.total / totalSimDps) * 100),
          casts: m.casts,
        })),
        keyEvents: sim.events
          .filter((e) => e.kind !== 'dot' && e.kind !== 'proc')
          .slice(0, 20)
          .map((e) => ({
            t: e.t,
            operator: e.actorName,
            kind: e.kind,
            label: e.label,
            damage: Math.round(e.damage),
          })),
      });
    }

    case 'optimize_dijiang': {
      // Hybrid: forward to paired browser tab if paired; otherwise compute standalone
      const sess = resolvePairedSessionId(request, args);
      if (sess && parseSessionToken(sess) && env.COPILOT_ROOM) {
        return runLiveTool('optimize_dijiang', args, request, env);
      }
      const ownedList = Array.isArray(args.ownedOperators)
        ? args.ownedOperators
            .map((x) => resolveOperatorStandalone(x)?.id)
            .filter((x): x is string => Boolean(x))
        : GAME_DATA.operators.map((o) => o.id);
      const trustIds = Array.isArray(args.trustOperators)
        ? args.trustOperators
            .map((x) => resolveOperatorStandalone(x)?.id)
            .filter((x): x is string => Boolean(x) && !!BASE_DATA.operatorShipSkills[x])
            .slice(0, 6)
        : [];
      const rawLevels = asRecord(args.roomLevels);
      const roomLevels = { ...DEFAULT_DIJIANG_SETTINGS.roomLevels };
      if (rawLevels) {
        if (rawLevels.control_nexus !== undefined) {
          roomLevels.control_nexus = clampInt(rawLevels.control_nexus, 1, 5, roomLevels.control_nexus);
        }
        if (rawLevels.mfg_1 !== undefined) {
          roomLevels.mfg_1 = clampInt(rawLevels.mfg_1, 0, 3, roomLevels.mfg_1);
        }
        if (rawLevels.mfg_2 !== undefined) {
          roomLevels.mfg_2 = clampInt(rawLevels.mfg_2, 0, 3, roomLevels.mfg_2);
        }
        if (rawLevels.growth !== undefined) {
          roomLevels.growth = clampInt(rawLevels.growth, 0, 3, roomLevels.growth);
        }
        if (rawLevels.reception !== undefined) {
          roomLevels.reception = clampInt(rawLevels.reception, 0, 3, roomLevels.reception);
        }
      }
      const customNodeUnlocks: Record<string, [number, number]> = {};
      const rawCustomNodes = asRecord(args.customNodeUnlocks);
      if (rawCustomNodes) {
        for (const [opKey, val] of Object.entries(rawCustomNodes)) {
          const op = resolveOperatorStandalone(opKey);
          if (!op || !Array.isArray(val) || val.length < 2) continue;
          customNodeUnlocks[op.id] = [
            clampInt(val[0], 0, 2, 0),
            clampInt(val[1], 0, 2, 0),
          ];
        }
      }
      const settings = {
        ...DEFAULT_DIJIANG_SETTINGS,
        roomLevels,
        customNodeUnlocks,
        ownedOnly: Array.isArray(args.ownedOperators)
          ? true
          : typeof args.ownedOnly === 'boolean'
            ? args.ownedOnly
            : false,
        skillUnlockMode:
          args.skillUnlockMode === 'by_level' ||
          args.skillUnlockMode === 'custom_nodes' ||
          args.skillUnlockMode === 'max_e4'
            ? args.skillUnlockMode
            : Object.keys(customNodeUnlocks).length > 0
              ? ('custom_nodes' as const)
              : ('max_e4' as const),
        shiftMode:
          args.shiftMode === 'single_shift_peak'
            ? ('single_shift_peak' as const)
            : ('two_shift_24h' as const),
        priorityPreset:
          args.priority === 'mfg' || args.priority === 'growth' || args.priority === 'clues'
            ? args.priority
            : ('balanced' as const),
        mfg1Target: args.mfg1Target === 'wpn_exp' ? ('wpn_exp' as const) : ('op_exp' as const),
        mfg2Target: args.mfg2Target === 'op_exp' ? ('op_exp' as const) : ('wpn_exp' as const),
        growthTarget:
          args.growthTarget === 'fungi' || args.growthTarget === 'plants'
            ? args.growthTarget
            : ('minerals' as const),
        receptionTarget:
          typeof args.receptionTarget === 'string' &&
          (args.receptionTarget === 'speed' || /^clue_[1-7]$/.test(args.receptionTarget))
            ? (args.receptionTarget as typeof DEFAULT_DIJIANG_SETTINGS.receptionTarget)
            : ('speed' as const),
        trustOperatorIds: trustIds,
      };
      const plan = optimizeDijiang(settings, ownedList, {});
      return toolOk({
        mode: 'standalone',
        summary: {
          avgProductionEfficiencyPct: plan.avgProductionEfficiencyPct,
          avgNexusMoodRegenPctPerHr: plan.avgNexusMoodRegenPctPerHr,
          fullRecoveryTime: formatHoursMinutes(plan.fullRecoveryHours),
          assignedTotalCount: plan.assignedTotalCount,
        },
        rooms: plan.rooms.map((r) => ({
          room: r.label,
          target: r.targetLabel,
          effective24hEfficiencyPct: r.effective24hEfficiencyPct,
          shiftA: {
            window: r.shiftAWindow,
            operators: r.shiftA.operatorDetails.map((o) => o.name),
          },
          shiftB: {
            window: r.shiftBWindow,
            operators: r.shiftB.operatorDetails.map((o) => o.name),
          },
        })),
      });
    }

    case 'optimize_outposts': {
      const sess = resolvePairedSessionId(request, args);
      if (sess && parseSessionToken(sess) && env.COPILOT_ROOM) {
        return runLiveTool('optimize_outposts', args, request, env);
      }
      const ownedList = Array.isArray(args.ownedOperators)
        ? args.ownedOperators
            .map((x) => resolveOperatorStandalone(x)?.id)
            .filter((x): x is string => Boolean(x))
        : GAME_DATA.operators.map((o) => o.id);
      const maxedIds = Array.isArray(args.maxedOutposts)
        ? args.maxedOutposts
            .map((raw) => {
              const q = String(raw ?? '').trim().toLowerCase();
              return BASE_DATA.outposts.find(
                (o) => o.id.toLowerCase() === q || o.name.toLowerCase().includes(q)
              )?.id;
            })
            .filter((x): x is string => Boolean(x))
        : [];
      const regions = Array.isArray(args.unlockedRegions)
        ? args.unlockedRegions.filter((r): r is string => r === 'Valley IV' || r === 'Wuling')
        : ['Valley IV', 'Wuling'];
      const unlockedOutpostIds = Array.isArray(args.unlockedOutposts)
        ? args.unlockedOutposts
            .map((raw) => {
              const q = String(raw ?? '').trim().toLowerCase();
              return BASE_DATA.outposts.find(
                (o) => o.id.toLowerCase() === q || o.name.toLowerCase().includes(q)
              )?.id;
            })
            .filter((x): x is string => Boolean(x))
        : undefined;
      const plan = optimizeOutposts(
        {
          ...DEFAULT_OUTPOST_SETTINGS,
          ownedOnly: Array.isArray(args.ownedOperators)
            ? true
            : typeof args.ownedOnly === 'boolean'
              ? args.ownedOnly
              : false,
          mode: args.mode === 'max_stock_bills' ? 'max_stock_bills' : 'leveling_all',
          maxedOutpostIds: maxedIds,
          unlockedRegions: regions.length > 0 ? regions : ['Valley IV', 'Wuling'],
          ...(unlockedOutpostIds && unlockedOutpostIds.length > 0
            ? { unlockedOutpostIds }
            : {}),
        },
        ownedList
      );
      return toolOk({
        mode: 'standalone',
        summary: {
          totalMatchedSlots: plan.totalMatchedSlots,
          maxPossibleSlots: plan.maxPossibleSlots,
          totalProfitBonusPct: plan.totalProfitBonusPct,
          totalSpeedBonusPct: plan.totalSpeedBonusPct,
          totalExpBonusPct: plan.totalExpBonusPct,
        },
        assignments: plan.assignments.map((a) => ({
          region: a.outpost.region,
          outpost: a.outpost.name,
          liaison: a.assigned?.operatorName ?? null,
          profitBonusPct: a.assigned?.profitBonusPct ?? 0,
          speedBonusPct: a.assigned?.speedBonusPct ?? 0,
          expBonusPct: a.isMaxed ? 0 : (a.assigned?.expBonusPct ?? 0),
        })),
      });
    }

    default:
      if (LIVE_TOOLS.has(name)) {
        return runLiveTool(name as CopilotLiveToolName, args, request, env);
      }
      return toolErr(`Unknown MCP tool: "${name}". Call tools/list to see all ${MCP_TOOL_DEFINITIONS.length} available tools.`);
  }
}

async function handleSingleRpcMessage(
  msg: JsonRpcRequest,
  request: Request,
  url: URL,
  env: McpEnv
): Promise<Response> {
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcError(msg.id ?? null, -32600, 'Invalid JSON-RPC 2.0 request.', 400);
  }

  const isNotification = msg.id === undefined;
  const id = msg.id ?? null;
  const method = msg.method;
  const params = asRecord(msg.params) ?? {};

  // Handle JSON-RPC notifications (e.g. `notifications/initialized`, `notifications/cancelled`)
  if (method === 'notifications/initialized' || isNotification) {
    return new Response(null, {
      status: 202,
      headers: {
        'Cache-Control': 'no-store',
        ...COPILOT_CORS_HEADERS,
      },
    });
  }

  if (method === 'ping') {
    return rpcOk(id, {});
  }

  if (method === 'initialize') {
    const requestedVersion =
      typeof params.protocolVersion === 'string' && params.protocolVersion.trim()
        ? params.protocolVersion.trim()
        : MCP_DEFAULT_PROTOCOL_VERSION;
    const clientInfo = asRecord(params.clientInfo);
    const clientName =
      typeof clientInfo?.name === 'string' && clientInfo.name.trim()
        ? clientInfo.name.trim()
        : 'AI Co-Pilot';

    // Check for immediate pairing via `Authorization: Bearer ef_pair_...` or `?pair=ef_pair_...`
    const bearer = extractBearerToken(request);
    const queryPair = (
      url.searchParams.get('pair') ??
      url.searchParams.get('token') ??
      ''
    ).trim();
    const initialPairToken =
      (bearer && parsePairToken(bearer) ? bearer : null) ??
      (queryPair && parsePairToken(queryPair) ? queryPair : null);

    let sessionId: string;
    let pairedNote = '';

    if (initialPairToken) {
      const claimed = await claimPairingToken(initialPairToken, clientName, env);
      if (!claimed.ok) {
        return rpcError(id, -32001, claimed.error, claimed.status);
      }
      sessionId = claimed.mcpSessionId;
      pairedNote = ' This session is already paired to the user\'s live Endfield Protocol Terminal browser tab.';
    } else if (bearer && parseSessionToken(bearer)) {
      sessionId = bearer;
      pairedNote = ' Resuming paired Endfield Protocol Terminal session.';
    } else {
      sessionId = mintStandaloneSessionId();
    }

    return rpcOk(
      id,
      {
        protocolVersion: requestedVersion,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
        },
        instructions:
          'Arknights: Endfield Protocol Terminal MCP Server (16 tools, v2.3.0). ' +
          'Standalone tools (`search_catalog`, `inspect_operator`, `lookup_enka_uid`, `get_global_meta`) and hybrid tools (`simulate_combat_timeline`, `optimize_dijiang`, `optimize_outposts`) work immediately without a browser tab — and when paired with a browser tab via `pair_session({ token })`, they also display live on-screen via Fiona! ' +
          'Live planner tools (`get_account_state`, `find_best_teams`, `get_upgrade_ladder`, `compare_squad`, `get_member_alternatives`, `update_roster`, `update_operator_investment`, `manage_squads_and_sync`) require pairing via `pair_session({ token })` using the one-time `ef_pair_...` token from the AI Co-Pilot drawer in endmin.dev.' +
          pairedNote,
      },
      { 'Mcp-Session-Id': sessionId }
    );
  }

  if (method === 'tools/list') {
    return rpcOk(id, { tools: MCP_TOOL_DEFINITIONS });
  }

  if (method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name.trim() : '';
    if (!toolName) {
      return rpcError(id, -32602, 'Missing required `params.name` for tools/call.');
    }
    const toolArgs = asRecord(params.arguments) ?? {};
    const outcome = await dispatchToolCall(toolName, toolArgs, request, env);
    const extraHeaders: Record<string, string> = {};
    // Per MCP Streamable HTTP spec, never mutate an already-initialized `Mcp-Session-Id` header
    // on `tools/call` (strict MCP clients reject header mismatches). Return `sessionId` in the
    // tool result payload instead, and only emit the header when no session header was sent.
    const existingSessionHeader = (request.headers.get('Mcp-Session-Id') ?? '').trim();
    if (outcome.newSessionId && !existingSessionHeader) {
      extraHeaders['Mcp-Session-Id'] = outcome.newSessionId;
    }
    return rpcOk(
      id,
      {
        content: outcome.content,
        ...(outcome.isError ? { isError: true } : {}),
      },
      extraHeaders
    );
  }

  return rpcError(id, -32601, `Method not found: "${method}".`);
}

// ── Public HTTP Entrypoint for `/mcp` ──

export async function handleMcpRequest(
  request: Request,
  env: McpEnv
): Promise<Response> {
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: COPILOT_CORS_HEADERS,
    });
  }

  if (method === 'GET') {
    const accept = (request.headers.get('Accept') ?? '').toLowerCase();
    if (accept.includes('text/event-stream')) {
      return mcpJsonResponse(
        {
          error:
            'Unsolicited SSE streams via GET /mcp are not enabled. Use POST /mcp for Streamable HTTP JSON-RPC 2.0 requests.',
        },
        405,
        { Allow: 'POST, DELETE, OPTIONS' }
      );
    }

    return mcpJsonResponse({
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
      protocol: 'MCP Streamable HTTP (JSON-RPC 2.0)',
      protocolVersion: MCP_DEFAULT_PROTOCOL_VERSION,
      endpoint: '/mcp',
      toolsCount: MCP_TOOL_DEFINITIONS.length,
      tools: MCP_TOOL_DEFINITIONS.map((t) => t.name),
      pairing:
        'Connect any MCP client to POST /mcp. Standalone catalog & Enka tools work immediately; pair with your live browser tab via pair_session(token) or Authorization: Bearer ef_pair_...',
    });
  }

  if (method === 'DELETE') {
    const sessionId = (request.headers.get('Mcp-Session-Id') ?? '').trim();
    const parsed = sessionId ? parseSessionToken(sessionId) : null;
    if (parsed && env.COPILOT_ROOM) {
      try {
        const stub = env.COPILOT_ROOM.get(env.COPILOT_ROOM.idFromName(parsed.roomId));
        await stub.fetch('https://copilot-room/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mcpSessionId: sessionId }),
        });
      } catch {
        // Ignore cleanup errors on session delete
      }
    }
    return mcpJsonResponse({ ok: true }, 200);
  }

  if (method !== 'POST') {
    return mcpJsonResponse(
      { error: 'Method not allowed. Use POST /mcp for MCP JSON-RPC requests.' },
      405,
      { Allow: 'GET, POST, DELETE, OPTIONS' }
    );
  }

  const bodyRead = await readBoundedBody(request, MAX_MCP_BODY_BYTES);
  if (!bodyRead.ok) {
    return rpcError(null, -32600, bodyRead.error, bodyRead.status);
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(bodyRead.text);
  } catch {
    return rpcError(null, -32700, 'Parse error: request body must be valid JSON.', 400);
  }

  const url = new URL(request.url);

  // Support optional JSON-RPC batch arrays cleanly
  if (Array.isArray(parsedBody)) {
    if (parsedBody.length === 0) {
      return rpcError(null, -32600, 'Invalid Request: empty JSON-RPC batch.', 400);
    }
    const results: unknown[] = [];
    let latestSessionId: string | null = null;
    for (const item of parsedBody) {
      const rec = asRecord(item) as JsonRpcRequest | null;
      if (!rec) {
        results.push({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid JSON-RPC request item.' },
        });
        continue;
      }
      const res = await handleSingleRpcMessage(rec, request, url, env);
      const maybeSess = res.headers.get('Mcp-Session-Id');
      if (maybeSess) latestSessionId = maybeSess;
      if (res.status !== 202) {
        results.push(await res.json());
      }
    }
    if (results.length === 0) {
      return new Response(null, {
        status: 202,
        headers: {
          'Cache-Control': 'no-store',
          ...COPILOT_CORS_HEADERS,
        },
      });
    }
    return mcpJsonResponse(
      results,
      200,
      latestSessionId ? { 'Mcp-Session-Id': latestSessionId } : {}
    );
  }

  const singleMsg = asRecord(parsedBody) as JsonRpcRequest | null;
  if (!singleMsg) {
    return rpcError(null, -32600, 'Invalid JSON-RPC 2.0 request object.', 400);
  }

  return handleSingleRpcMessage(singleMsg, request, url, env);
}

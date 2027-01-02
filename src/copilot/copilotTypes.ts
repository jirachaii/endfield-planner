export type CopilotConnectionStatus =
  | 'offline'
  | 'connecting'
  | 'waiting'
  | 'paired'
  | 'error';

export type CopilotPermissionMode = 'view_edit' | 'read_only';

export type CopilotToolName =
  | 'pair_session'
  | 'search_catalog'
  | 'inspect_operator'
  | 'lookup_enka_uid'
  | 'get_global_meta'
  | 'get_account_state'
  | 'find_best_teams'
  | 'get_upgrade_ladder'
  | 'compare_squad'
  | 'get_member_alternatives'
  | 'simulate_combat_timeline'
  | 'optimize_dijiang'
  | 'optimize_outposts'
  | 'update_roster'
  | 'update_operator_investment'
  | 'manage_squads_and_sync';

export type CopilotLiveToolName = Exclude<
  CopilotToolName,
  'pair_session' | 'search_catalog' | 'inspect_operator' | 'lookup_enka_uid' | 'get_global_meta'
>;

export const COPILOT_WRITE_TOOLS: ReadonlySet<CopilotLiveToolName> = new Set([
  'update_roster',
  'update_operator_investment',
  'manage_squads_and_sync',
]);

export interface CopilotRoomCreateResponse {
  roomId: string;
  browserSecret: string;
  pairToken: string;
  wsPath: string;
  expiresInSec: number;
}

export interface CopilotCommandMessage {
  type: 'command';
  reqId: string;
  tool: CopilotLiveToolName;
  args: Record<string, unknown>;
  clientName?: string;
}

export interface CopilotReplyMessage {
  type: 'reply';
  reqId: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export type CopilotServerEvent =
  | CopilotCommandMessage
  | {
      type: 'status';
      status: 'waiting' | 'paired';
      pairToken?: string;
      clientName?: string;
    }
  | {
      type: 'agent_paired';
      clientName: string;
      pairedAt: string;
    }
  | {
      type: 'token_rotated';
      pairToken: string;
    }
  | {
      type: 'error';
      message: string;
    }
  | {
      type: 'pong';
    };

export type CopilotClientMessage =
  | CopilotReplyMessage
  | { type: 'rotate_token' }
  | { type: 'disconnect_agent' }
  | { type: 'ping' };

export type FionaMood =
  | 'paired'
  | 'loadout_updated'
  | 'roster_updated'
  | 'optimizer'
  | 'upgrades'
  | 'benchmark'
  | 'enka_sync'
  | 'undo'
  | 'blocked'
  | 'info';

export interface FionaDiffChip {
  label: string;
  tone?: 'yellow' | 'cyan' | 'ok' | 'danger' | 'neutral';
}

export interface FionaTransmission {
  id: string;
  channelNumber: number;
  phase?: 'computing' | 'complete';
  mood: FionaMood;
  headline: string;
  message: string;
  diffs?: FionaDiffChip[];
  undoId?: string;
  timestamp: string;
}

export interface CopilotActionLogEntry {
  id: string;
  tool: CopilotLiveToolName | 'pair_session' | 'undo';
  summary: string;
  diffs?: FionaDiffChip[];
  undoId?: string;
  reverted?: boolean;
  timestamp: string;
}

import {
  computeMemberAlternatives,
  computeUpgradeLadder,
  evaluateBaselineSquad,
  findBestTeams,
  findGlobalExtremeTeams,
  findPilotExtremeTeams,
} from './optimizer';
import { simulateTeamTimeline } from './timelineSim';
import type {
  BaselineEvalResult,
  BaselineSquad,
  FindBestTeamsResult,
  GlobalExtremeTeamsResult,
  MemberAlternatives,
  OptimizerSettings,
  TeamResult,
  TimelineSimOptions,
  TimelineSimResult,
  UpgradeLadderResult,
} from '../types';

export type WorkerActionType =
  | 'findBestTeams'
  | 'findGlobalExtremeTeams'
  | 'findPilotExtremeTeams'
  | 'evaluateBaselineSquad'
  | 'computeMemberAlternatives'
  | 'computeUpgradeLadder'
  | 'simulateTeamTimeline';

export type OptimizerWorkerRequest =
  | {
      type: 'findBestTeams';
      seqId: number;
      focusOpId: string;
      settings: OptimizerSettings;
      topN?: number;
    }
  | {
      type: 'findGlobalExtremeTeams';
      seqId: number;
      settings: OptimizerSettings;
      topN?: number;
    }
  | {
      type: 'findPilotExtremeTeams';
      seqId: number;
      pilotId: string;
      settings: OptimizerSettings;
      topN?: number;
      mode?: 'any' | 'pilot';
    }
  | {
      type: 'evaluateBaselineSquad';
      seqId: number;
      baseline: BaselineSquad;
      settings: OptimizerSettings;
    }
  | {
      type: 'computeMemberAlternatives';
      seqId: number;
      team: TeamResult;
      memberId: string;
      settings: OptimizerSettings;
    }
  | {
      type: 'computeUpgradeLadder';
      seqId: number;
      baseline: BaselineSquad;
      settings: OptimizerSettings;
    }
  | {
      type: 'simulateTeamTimeline';
      seqId: number;
      team: TeamResult;
      settings: OptimizerSettings;
      options?: TimelineSimOptions;
    };

export type OptimizerWorkerResponse =
  | {
      type: 'findBestTeams';
      seqId: number;
      result: FindBestTeamsResult;
    }
  | {
      type: 'findGlobalExtremeTeams';
      seqId: number;
      result: GlobalExtremeTeamsResult;
    }
  | {
      type: 'findPilotExtremeTeams';
      seqId: number;
      result: GlobalExtremeTeamsResult;
    }
  | {
      type: 'evaluateBaselineSquad';
      seqId: number;
      result: BaselineEvalResult | null;
    }
  | {
      type: 'computeMemberAlternatives';
      seqId: number;
      result: MemberAlternatives;
    }
  | {
      type: 'computeUpgradeLadder';
      seqId: number;
      result: UpgradeLadderResult;
    }
  | {
      type: 'simulateTeamTimeline';
      seqId: number;
      result: TimelineSimResult;
    }
  | {
      type: 'error';
      seqId: number;
      action: WorkerActionType;
      error: string;
    };

interface DedicatedWorkerScope {
  onmessage: ((ev: MessageEvent<OptimizerWorkerRequest>) => void) | null;
  postMessage: (message: OptimizerWorkerResponse) => void;
}

const ctx = self as unknown as DedicatedWorkerScope;

ctx.onmessage = (ev: MessageEvent<OptimizerWorkerRequest>) => {
  const msg = ev.data;
  if (!msg || typeof msg !== 'object') return;

  try {
    switch (msg.type) {
      case 'findBestTeams': {
        const result = findBestTeams(msg.focusOpId, msg.settings, msg.topN ?? 12);
        ctx.postMessage({ type: 'findBestTeams', seqId: msg.seqId, result });
        break;
      }
      case 'findGlobalExtremeTeams': {
        const result = findGlobalExtremeTeams(msg.settings, msg.topN ?? 15);
        ctx.postMessage({ type: 'findGlobalExtremeTeams', seqId: msg.seqId, result });
        break;
      }
      case 'findPilotExtremeTeams': {
        const result = findPilotExtremeTeams(
          msg.pilotId,
          msg.settings,
          msg.topN ?? 15,
          msg.mode ?? 'any'
        );
        ctx.postMessage({ type: 'findPilotExtremeTeams', seqId: msg.seqId, result });
        break;
      }
      case 'evaluateBaselineSquad': {
        const result = evaluateBaselineSquad(msg.baseline, msg.settings);
        ctx.postMessage({ type: 'evaluateBaselineSquad', seqId: msg.seqId, result });
        break;
      }
      case 'computeMemberAlternatives': {
        const result = computeMemberAlternatives(msg.team, msg.memberId, msg.settings);
        ctx.postMessage({ type: 'computeMemberAlternatives', seqId: msg.seqId, result });
        break;
      }
      case 'computeUpgradeLadder': {
        const result = computeUpgradeLadder(msg.baseline, msg.settings);
        ctx.postMessage({ type: 'computeUpgradeLadder', seqId: msg.seqId, result });
        break;
      }
      case 'simulateTeamTimeline': {
        const result = simulateTeamTimeline(msg.team, msg.settings, msg.options);
        ctx.postMessage({ type: 'simulateTeamTimeline', seqId: msg.seqId, result });
        break;
      }
    }
  } catch (err) {
    ctx.postMessage({
      type: 'error',
      seqId: msg.seqId,
      action: msg.type,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};

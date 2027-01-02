import {
  computeMemberAlternatives,
  computeUpgradeLadder,
  evaluateBaselineSquad,
  findBestTeams,
  findGlobalExtremeTeams,
  findPilotExtremeTeams,
  generateRotationGuide,
} from './optimizer';
import { simulateTeamTimeline } from './timelineSim';
import type {
  OptimizerWorkerRequest,
  OptimizerWorkerResponse,
  WorkerActionType,
} from './optimizer.worker';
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

interface QueuedJob<T> {
  seqId: number;
  request: OptimizerWorkerRequest;
  resolve: (val: T | null) => void;
  reject: (err: Error) => void;
}

interface ActionChannel<T> {
  latestSeqId: number;
  inFlight: QueuedJob<T> | null;
  pending: QueuedJob<T> | null;
}

let monotonicSeq = 0;
let sharedWorker: Worker | null = null;
let workerFailed = false;

const channels: {
  findBestTeams: ActionChannel<FindBestTeamsResult>;
  findGlobalExtremeTeams: ActionChannel<GlobalExtremeTeamsResult>;
  findPilotExtremeTeams: ActionChannel<GlobalExtremeTeamsResult>;
  evaluateBaselineSquad: ActionChannel<BaselineEvalResult | null>;
  computeMemberAlternatives: ActionChannel<MemberAlternatives>;
  computeUpgradeLadder: ActionChannel<UpgradeLadderResult>;
  simulateTeamTimeline: ActionChannel<TimelineSimResult>;
} = {
  findBestTeams: { latestSeqId: 0, inFlight: null, pending: null },
  findGlobalExtremeTeams: { latestSeqId: 0, inFlight: null, pending: null },
  findPilotExtremeTeams: { latestSeqId: 0, inFlight: null, pending: null },
  evaluateBaselineSquad: { latestSeqId: 0, inFlight: null, pending: null },
  computeMemberAlternatives: { latestSeqId: 0, inFlight: null, pending: null },
  computeUpgradeLadder: { latestSeqId: 0, inFlight: null, pending: null },
  simulateTeamTimeline: { latestSeqId: 0, inFlight: null, pending: null },
};

function getOrCreateWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (sharedWorker) return sharedWorker;

  try {
    const w = new Worker(new URL('./optimizer.worker.ts', import.meta.url), {
      type: 'module',
    });

    w.onmessage = (ev: MessageEvent<OptimizerWorkerResponse>) => {
      const msg = ev.data;
      if (!msg) return;

      if (msg.type === 'error') {
        const ch = channels[msg.action] as ActionChannel<unknown>;
        const active = ch.inFlight;
        ch.inFlight = null;
        if (active && active.seqId === msg.seqId) {
          if (msg.seqId === ch.latestSeqId) {
            active.reject(new Error(msg.error));
          } else {
            active.resolve(null);
          }
        }
        pumpChannel(ch, w);
        return;
      }

      const ch = channels[msg.type] as ActionChannel<unknown>;
      const active = ch.inFlight;
      ch.inFlight = null;

      if (active && active.seqId === msg.seqId) {
        // Monotonic coalescing: resolve `null` if superseded by a newer request on this channel
        if (msg.seqId === ch.latestSeqId) {
          active.resolve(msg.result);
        } else {
          active.resolve(null);
        }
      }

      pumpChannel(ch, w);
    };

    w.onerror = () => {
      workerFailed = true;
      sharedWorker = null;
    };

    sharedWorker = w;
    return w;
  } catch {
    workerFailed = true;
    return null;
  }
}

function pumpChannel<T>(ch: ActionChannel<T>, worker: Worker): void {
  if (ch.inFlight || !ch.pending) return;
  const next = ch.pending;
  ch.pending = null;
  ch.inFlight = next;
  worker.postMessage(next.request);
}

function enqueueCoalesced<T>(
  action: WorkerActionType,
  buildReq: (seqId: number) => OptimizerWorkerRequest,
  syncFallback: () => T
): Promise<T | null> {
  const seqId = ++monotonicSeq;
  const ch = channels[action] as unknown as ActionChannel<T>;
  ch.latestSeqId = seqId;

  // Cancel any waiting (not-yet-sent) pending job immediately so the worker never wastes cycles on stale inputs
  if (ch.pending) {
    const stale = ch.pending;
    ch.pending = null;
    stale.resolve(null);
  }

  const worker = getOrCreateWorker();
  if (!worker) {
    return new Promise<T | null>((resolve, reject) => {
      queueMicrotask(() => {
        if (ch.latestSeqId !== seqId) {
          resolve(null);
          return;
        }
        try {
          resolve(syncFallback());
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
  }

  return new Promise<T | null>((resolve, reject) => {
    const job: QueuedJob<T> = {
      seqId,
      request: buildReq(seqId),
      resolve,
      reject,
    };
    if (!ch.inFlight) {
      ch.inFlight = job;
      worker.postMessage(job.request);
    } else {
      ch.pending = job;
    }
  });
}

/**
 * Runs `findBestTeams` asynchronously inside the Optimizer Web Worker with automatic
 * monotonic `seqId` request coalescing. Resolves to `null` if superseded by a newer call.
 */
export function findBestTeamsAsync(
  focusOpId: string,
  settings: OptimizerSettings,
  topN = 12
): Promise<FindBestTeamsResult | null> {
  return enqueueCoalesced(
    'findBestTeams',
    (seqId) => ({ type: 'findBestTeams', seqId, focusOpId, settings, topN }),
    () => findBestTeams(focusOpId, settings, topN)
  );
}

export function findGlobalExtremeTeamsAsync(
  settings: OptimizerSettings,
  topN = 15
): Promise<GlobalExtremeTeamsResult | null> {
  return enqueueCoalesced(
    'findGlobalExtremeTeams',
    (seqId) => ({ type: 'findGlobalExtremeTeams', seqId, settings, topN }),
    () => findGlobalExtremeTeams(settings, topN)
  );
}

export function findPilotExtremeTeamsAsync(
  pilotId: string,
  settings: OptimizerSettings,
  topN = 15,
  mode: 'any' | 'pilot' = 'any'
): Promise<GlobalExtremeTeamsResult | null> {
  return enqueueCoalesced(
    'findPilotExtremeTeams',
    (seqId) => ({ type: 'findPilotExtremeTeams', seqId, pilotId, settings, topN, mode }),
    () => findPilotExtremeTeams(pilotId, settings, topN, mode)
  );
}

/**
 * Runs `evaluateBaselineSquad` asynchronously inside the Optimizer Web Worker with automatic
 * monotonic `seqId` request coalescing. Resolves to `null` if superseded or squad is incomplete.
 */
export function evaluateBaselineSquadAsync(
  baseline: BaselineSquad,
  settings: OptimizerSettings
): Promise<BaselineEvalResult | null> {
  return enqueueCoalesced(
    'evaluateBaselineSquad',
    (seqId) => ({ type: 'evaluateBaselineSquad', seqId, baseline, settings }),
    () => evaluateBaselineSquad(baseline, settings)
  );
}

/**
 * Runs `computeMemberAlternatives` asynchronously inside the Optimizer Web Worker with automatic
 * monotonic `seqId` request coalescing. Resolves to `null` if superseded by a newer call.
 */
export function computeMemberAlternativesAsync(
  team: TeamResult,
  memberId: string,
  settings: OptimizerSettings
): Promise<MemberAlternatives | null> {
  return enqueueCoalesced(
    'computeMemberAlternatives',
    (seqId) => ({ type: 'computeMemberAlternatives', seqId, team, memberId, settings }),
    () => computeMemberAlternatives(team, memberId, settings)
  );
}

/**
 * Runs `computeUpgradeLadder` asynchronously inside the Optimizer Web Worker with automatic
 * monotonic `seqId` request coalescing. Resolves to `null` if superseded by a newer call.
 */
export function computeUpgradeLadderAsync(
  baseline: BaselineSquad,
  settings: OptimizerSettings
): Promise<UpgradeLadderResult | null> {
  return enqueueCoalesced(
    'computeUpgradeLadder',
    (seqId) => ({ type: 'computeUpgradeLadder', seqId, baseline, settings }),
    () => computeUpgradeLadder(baseline, settings)
  );
}

/**
 * Runs the Stage 2 Event-Driven Combat Timeline Simulator asynchronously in the Web Worker.
 */
export function simulateTeamTimelineAsync(
  team: TeamResult,
  settings: OptimizerSettings,
  options?: TimelineSimOptions
): Promise<TimelineSimResult | null> {
  return enqueueCoalesced(
    'simulateTeamTimeline',
    (seqId) => ({ type: 'simulateTeamTimeline', seqId, team, settings, options }),
    () => simulateTeamTimeline(team, settings, options)
  );
}

export function terminateOptimizerWorker(): void {
  if (sharedWorker) {
    sharedWorker.terminate();
    sharedWorker = null;
  }
}

export { generateRotationGuide };

export const optimizerWorkerClient = {
  findBestTeams: findBestTeamsAsync,
  findGlobalExtremeTeams: findGlobalExtremeTeamsAsync,
  findPilotExtremeTeams: findPilotExtremeTeamsAsync,
  evaluateBaselineSquad: evaluateBaselineSquadAsync,
  computeMemberAlternatives: computeMemberAlternativesAsync,
  computeUpgradeLadder: computeUpgradeLadderAsync,
  generateRotationGuide,
  terminate: terminateOptimizerWorker,
};

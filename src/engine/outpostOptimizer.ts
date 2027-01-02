import { BASE_DATA } from './dijiangOptimizer';
import { GAME_DATA } from './optimizer';
import type {
  OperatorTagEntry,
  OutpostRaw,
  OutpostSettings,
  OutpostSlotRaw,
} from '../types';

export const DEFAULT_OUTPOST_SETTINGS: OutpostSettings = {
  ownedOnly: true,
  mode: 'leveling_all',
  maxedOutpostIds: [],
  unlockedRegions: ['Valley IV', 'Wuling'],
};

export interface OutpostSlotMatch {
  slot: OutpostSlotRaw;
  matched: boolean;
  matchedTagName?: string;
  ignoredBecauseMaxed: boolean;
}

export interface OutpostCandidateEval {
  operatorId: string;
  operatorName: string;
  rarity: number;
  matchedCount: number;
  activeMatchedCount: number;
  expBonusPct: number;
  profitBonusPct: number;
  speedBonusPct: number;
  score: number;
  slotMatches: OutpostSlotMatch[];
  tags: OperatorTagEntry[];
}

export interface OutpostAssignment {
  outpost: OutpostRaw;
  isMaxed: boolean;
  assigned: OutpostCandidateEval | null;
  alternatives: OutpostCandidateEval[];
}

export interface OutpostPlanResult {
  assignments: OutpostAssignment[];
  totalMatchedSlots: number;
  maxPossibleSlots: number;
  totalProfitBonusPct: number;
  totalSpeedBonusPct: number;
  totalExpBonusPct: number;
  availableOperatorCount: number;
  elapsedMs: number;
}

function evaluateOperatorForOutpost(
  opId: string,
  opName: string,
  rarity: number,
  outpost: OutpostRaw,
  isMaxed: boolean,
  mode: OutpostSettings['mode']
): OutpostCandidateEval {
  const tags = BASE_DATA.operatorTags[opId] ?? [];
  const tagMap = new Map(tags.map((t) => [t.id, t]));
  const ignoreExp = isMaxed || mode === 'max_stock_bills';

  let matchedCount = 0;
  let activeMatchedCount = 0;
  let expBonusPct = 0;
  let profitBonusPct = 0;
  let speedBonusPct = 0;
  let score = 0;

  const slotMatches: OutpostSlotMatch[] = outpost.slots.map((slot) => {
    let matchedTagName: string | undefined;
    for (const req of slot.requiredTags) {
      const hit = tagMap.get(req.id);
      if (hit) {
        matchedTagName = hit.name;
        break;
      }
    }
    const matched = matchedTagName !== undefined;
    const isExpSlot = slot.expBonus > 0 && slot.profitBonus === 0 && slot.speedBonus === 0;
    const ignoredBecauseMaxed = ignoreExp && isExpSlot;

    if (matched) {
      matchedCount += 1;
      if (!ignoredBecauseMaxed) {
        activeMatchedCount += 1;
      }
      if (slot.expBonus > 0) {
        expBonusPct += slot.expBonus;
        if (!ignoredBecauseMaxed) score += slot.expBonus * 1.0;
        else score += slot.expBonus * 0.02; // Tiny tie-breaker only
      }
      if (slot.profitBonus > 0) {
        profitBonusPct += slot.profitBonus;
        score += slot.profitBonus * 1.35; // Extra Stock Bills = highest long-term priority
      }
      if (slot.speedBonus > 0) {
        speedBonusPct += slot.speedBonus;
        score += slot.speedBonus * 1.15; // Order generation speed
      }
    }

    return {
      slot,
      matched,
      matchedTagName,
      ignoredBecauseMaxed,
    };
  });

  return {
    operatorId: opId,
    operatorName: opName,
    rarity,
    matchedCount,
    activeMatchedCount,
    expBonusPct,
    profitBonusPct,
    speedBonusPct,
    score: Math.round(score * 100) / 100,
    slotMatches,
    tags,
  };
}

/**
 * Solves the exact global maximum-weight assignment of unique operators to all
 * unlocked regional outposts via branch-and-bound (guaranteed 100% optimal).
 */
export function optimizeOutposts(
  settings: OutpostSettings,
  ownedOperators: string[]
): OutpostPlanResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const ownedSet = new Set(ownedOperators);
  const maxedSet = new Set(settings.maxedOutpostIds);
  const regionSet = new Set(settings.unlockedRegions);
  const unlockedOutpostSet =
    settings.unlockedOutpostIds && settings.unlockedOutpostIds.length > 0
      ? new Set(settings.unlockedOutpostIds)
      : null;

  const outposts = BASE_DATA.outposts.filter(
    (o) =>
      (regionSet.size === 0 || regionSet.has(o.region)) &&
      (!unlockedOutpostSet || unlockedOutpostSet.has(o.id))
  );

  // Exclude Endministrator? Wait: check if Endministrator has tags — Endmin only has blocTagId: tag_power_endfield.
  // In-game, Endministrator cannot be assigned as an Outpost Liaison (same as Dijiang).
  const candidateOps = GAME_DATA.operators.filter((op) => {
    if (!BASE_DATA.operatorShipSkills[op.id]) return false;
    if (settings.ownedOnly && !ownedSet.has(op.id)) return false;
    return true;
  });

  const N = outposts.length;
  if (N === 0) {
    return {
      assignments: [],
      totalMatchedSlots: 0,
      maxPossibleSlots: 0,
      totalProfitBonusPct: 0,
      totalSpeedBonusPct: 0,
      totalExpBonusPct: 0,
      availableOperatorCount: candidateOps.length,
      elapsedMs: 0,
    };
  }

  // Evaluate every (outpost, operator) pair and sort descending per outpost
  const rankedByOutpost: OutpostCandidateEval[][] = outposts.map((outpost) => {
    const isMaxed = maxedSet.has(outpost.id);
    const list = candidateOps.map((op) =>
      evaluateOperatorForOutpost(
        op.id,
        op.name,
        op.rarity,
        outpost,
        isMaxed,
        settings.mode
      )
    );
    list.sort(
      (a, b) =>
        b.score - a.score ||
        b.matchedCount - a.matchedCount ||
        a.operatorName.localeCompare(b.operatorName)
    );
    return list;
  });

  // For exact global optimality across N <= 6 outposts, any operator beyond the top N
  // candidates for a given outpost is strictly dominated by at least N better candidates
  // (at most N-1 can be taken by other outposts). Restricting to top max(N+1, 8) preserves 100% optimality!
  const branchCap = Math.max(N + 1, 8);
  const prunedByOutpost = rankedByOutpost.map((list) => list.slice(0, branchCap));

  // Upper bound per remaining suffix for fast branch-and-bound pruning
  const suffixUpperBound = new Array<number>(N + 1).fill(0);
  for (let i = N - 1; i >= 0; i--) {
    suffixUpperBound[i] =
      suffixUpperBound[i + 1] + (prunedByOutpost[i][0]?.score ?? 0);
  }

  let bestScore = -1;
  let bestMatchedTotal = -1;
  let bestPick: Array<OutpostCandidateEval | null> = new Array(N).fill(null);
  const currentPick: Array<OutpostCandidateEval | null> = new Array(N).fill(null);
  const usedOps = new Set<string>();

  function dfs(idx: number, accScore: number, accMatched: number) {
    if (accScore + suffixUpperBound[idx] < bestScore - 1e-6) return;

    if (idx === N) {
      if (
        accScore > bestScore + 1e-6 ||
        (Math.abs(accScore - bestScore) <= 1e-6 && accMatched > bestMatchedTotal)
      ) {
        bestScore = accScore;
        bestMatchedTotal = accMatched;
        bestPick = [...currentPick];
      }
      return;
    }

    const candidates = prunedByOutpost[idx];
    let triedAny = false;
    for (let c = 0; c < candidates.length; c++) {
      const cand = candidates[c];
      if (usedOps.has(cand.operatorId)) continue;
      triedAny = true;
      usedOps.add(cand.operatorId);
      currentPick[idx] = cand;
      dfs(idx + 1, accScore + cand.score, accMatched + cand.matchedCount);
      usedOps.delete(cand.operatorId);
    }

    if (!triedAny) {
      currentPick[idx] = null;
      dfs(idx + 1, accScore, accMatched);
    }
  }

  dfs(0, 0, 0);

  let totalMatchedSlots = 0;
  let maxPossibleSlots = 0;
  let totalProfitBonusPct = 0;
  let totalSpeedBonusPct = 0;
  let totalExpBonusPct = 0;

  const assignments: OutpostAssignment[] = outposts.map((outpost, idx) => {
    const isMaxed = maxedSet.has(outpost.id);
    const chosen = bestPick[idx];
    const ignoreExp = isMaxed || settings.mode === 'max_stock_bills';
    maxPossibleSlots += ignoreExp ? 2 : 3;

    if (chosen) {
      totalMatchedSlots += chosen.activeMatchedCount;
      totalProfitBonusPct += chosen.profitBonusPct;
      totalSpeedBonusPct += chosen.speedBonusPct;
      if (!ignoreExp) totalExpBonusPct += chosen.expBonusPct;
    }

    const alternatives = rankedByOutpost[idx]
      .filter((c) => c.operatorId !== chosen?.operatorId && c.score > 0)
      .slice(0, 3);

    return {
      outpost,
      isMaxed,
      assigned: chosen,
      alternatives,
    };
  });

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    assignments,
    totalMatchedSlots,
    maxPossibleSlots,
    totalProfitBonusPct,
    totalSpeedBonusPct,
    totalExpBonusPct,
    availableOperatorCount: candidateOps.length,
    elapsedMs: Math.round((t1 - t0) * 100) / 100,
  };
}

import { BASE_SNAPSHOT, PLAN_STATUS } from "./constants.js";
import { applyTimeUpdate, evaluateDuty, indexLegsById } from "./duty.js";
import { validatePlan } from "./validator.js";

function sharesAnyLeg(setA, setB) {
  for (const legId of setA) {
    if (setB.has(legId)) return true;
  }
  return false;
}

function compareIdLists(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

// Ranking priority: most covered legs -> fewest crews -> least internal waiting time.
// Ties beyond that are broken lexicographically for deterministic output.
function isBetterPlan(candidate, best) {
  if (candidate.coveredCount !== best.coveredCount) {
    return candidate.coveredCount > best.coveredCount;
  }
  if (candidate.crewCount !== best.crewCount) {
    return candidate.crewCount < best.crewCount;
  }
  if (candidate.totalWait !== best.totalWait) {
    return candidate.totalWait < best.totalWait;
  }
  return compareIdLists(candidate.dutyIds, best.dutyIds) < 0;
}

// With at most 12 proposals and 2 crews, checking every 0-, 1-, and 2-duty combo
// is at most 79 candidates, so exhaustive search is instant and avoids greedy pitfalls.
export function selectBestPlan(legs, proposals, snapshot) {
  const legsById = indexLegsById(legs);
  const legalDuties = [];

  for (const dutyId of Object.keys(proposals).sort()) {
    const result = evaluateDuty(dutyId, proposals[dutyId], legsById);
    if (result.legal) {
      legalDuties.push({
        dutyId,
        legSet: new Set(result.legIds),
        waitingMinutes: result.waitingMinutes,
      });
    }
  }

  let best = {
    dutyIds: [],
    coveredSet: new Set(),
    coveredCount: 0,
    crewCount: 0,
    totalWait: 0,
  };

  for (let i = 0; i < legalDuties.length; i += 1) {
    const first = legalDuties[i];
    const single = {
      dutyIds: [first.dutyId],
      coveredSet: first.legSet,
      coveredCount: first.legSet.size,
      crewCount: 1,
      totalWait: first.waitingMinutes,
    };

    if (isBetterPlan(single, best)) {
      best = single;
    }

    for (let j = i + 1; j < legalDuties.length; j += 1) {
      const second = legalDuties[j];
      if (sharesAnyLeg(first.legSet, second.legSet)) continue;

      const combined = new Set([...first.legSet, ...second.legSet]);
      const pair = {
        dutyIds: [first.dutyId, second.dutyId],
        coveredSet: combined,
        coveredCount: combined.size,
        crewCount: 2,
        totalWait: first.waitingMinutes + second.waitingMinutes,
      };

      if (isBetterPlan(pair, best)) {
        best = pair;
      }
    }
  }

  const uncovered = legs
    .filter((leg) => !best.coveredSet.has(leg.id))
    .map((leg) => leg.id);

  const plan = {
    snapshot,
    selected: best.dutyIds,
    uncovered,
    status: uncovered.length === 0 ? PLAN_STATUS.COMPLETE : PLAN_STATUS.PARTIAL,
  };

  const check = validatePlan(plan, { legs, proposals, expectedSnapshot: snapshot });
  if (!check.valid) {
    throw new Error(`Invalid plan produced for "${snapshot}": ${check.errors.join("; ")}`);
  }

  return plan;
}

export function planDay(input) {
  const proposals = input.proposals ?? {};
  const updates = input.updates ?? [];
  let currentLegs = input.legs ?? [];

  const plans = [selectBestPlan(currentLegs, proposals, BASE_SNAPSHOT)];

  // Updates accumulate on top of the previous snapshot's timetable.
  for (const update of updates) {
    currentLegs = applyTimeUpdate(currentLegs, update);
    plans.push(selectBestPlan(currentLegs, proposals, update.name));
  }

  return { plans };
}

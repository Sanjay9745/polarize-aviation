import { MAX_CREWS, PLAN_STATUS } from "./constants.js";
import { evaluateDuty, indexLegsById } from "./duty.js";

// Checks feasibility and reporting accuracy only; a legal suboptimal plan still passes.
export function validatePlan(plan, { legs, proposals, expectedSnapshot }) {
  const errors = [];

  if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
    return { valid: false, errors: ["plan must be an object"] };
  }

  if (typeof expectedSnapshot !== "string" || expectedSnapshot.length === 0) {
    errors.push("expectedSnapshot must be a non-empty string");
  } else if (plan.snapshot !== expectedSnapshot) {
    errors.push(`snapshot mismatch: expected "${expectedSnapshot}", got ${JSON.stringify(plan.snapshot)}`);
  }

  const legsById = indexLegsById(legs);
  const coveredLegs = new Set();

  if (!Array.isArray(plan.selected)) {
    errors.push("selected must be an array");
  } else {
    if (plan.selected.length > MAX_CREWS) {
      errors.push(`crew limit exceeded: selected ${plan.selected.length} duties (max ${MAX_CREWS})`);
    }

    const seenDuties = new Set();

    for (const dutyId of plan.selected) {
      if (typeof dutyId !== "string") {
        errors.push(`selected duty ID must be a string, got ${typeof dutyId}`);
        continue;
      }

      if (seenDuties.has(dutyId)) {
        errors.push(`duplicate duty "${dutyId}" in selected`);
      }
      seenDuties.add(dutyId);

      if (!Object.hasOwn(proposals, dutyId)) {
        errors.push(`unknown duty "${dutyId}"`);
        continue;
      }

      const legIds = proposals[dutyId];
      const check = evaluateDuty(dutyId, legIds, legsById);
      if (!check.legal) {
        errors.push(...check.reasons);
      }

      if (Array.isArray(legIds)) {
        for (const legId of legIds) {
          if (coveredLegs.has(legId)) {
            errors.push(`overlapping leg "${legId}" across selected duties`);
          } else {
            coveredLegs.add(legId);
          }
        }
      }
    }
  }

  const expectedUncovered = new Set();
  for (const leg of legs) {
    if (!coveredLegs.has(leg.id)) {
      expectedUncovered.add(leg.id);
    }
  }

  if (!Array.isArray(plan.uncovered)) {
    errors.push("uncovered must be an array");
  } else {
    const seenUncovered = new Set();

    for (const legId of plan.uncovered) {
      if (typeof legId !== "string") {
        errors.push(`uncovered leg ID must be a string, got ${typeof legId}`);
        continue;
      }

      if (seenUncovered.has(legId)) {
        errors.push(`duplicate leg "${legId}" in uncovered`);
      }
      seenUncovered.add(legId);

      if (!legsById.has(legId)) {
        errors.push(`unknown leg "${legId}" in uncovered`);
      } else if (coveredLegs.has(legId)) {
        errors.push(`covered leg "${legId}" listed as uncovered`);
      }
    }

    for (const legId of expectedUncovered) {
      if (!seenUncovered.has(legId)) {
        errors.push(`omitted leg "${legId}" missing from uncovered`);
      }
    }
  }

  const expectedStatus = expectedUncovered.size === 0 ? PLAN_STATUS.COMPLETE : PLAN_STATUS.PARTIAL;
  if (plan.status !== expectedStatus) {
    errors.push(`status mismatch: expected "${expectedStatus}", got ${JSON.stringify(plan.status)}`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

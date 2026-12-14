import {
  MAX_DUTY_LEGS,
  MAX_DUTY_SPAN_MINUTES,
  MIN_DUTY_LEGS,
  MIN_TURNAROUND_MINUTES,
} from "./constants.js";

export function indexLegsById(legs) {
  const byId = new Map();
  for (const leg of legs) {
    byId.set(leg.id, leg);
  }
  return byId;
}

// Returns a new legs array so earlier snapshots stay untouched.
export function applyTimeUpdate(legs, update) {
  let found = false;
  const nextLegs = legs.map((leg) => {
    if (leg.id !== update.leg) return leg;
    found = true;
    return { ...leg, depart: update.depart, arrive: update.arrive };
  });

  if (!found) {
    throw new Error(`Update "${update.name}" targets unknown leg "${update.leg}"`);
  }

  return nextLegs;
}

export function evaluateDuty(dutyId, legIds, legsById) {
  const reasons = [];

  if (!Array.isArray(legIds)) {
    return {
      dutyId,
      legIds: [],
      legal: false,
      reasons: [`duty "${dutyId}" must be a list of leg IDs`],
      waitingMinutes: 0,
      spanMinutes: null,
    };
  }

  if (legIds.length < MIN_DUTY_LEGS || legIds.length > MAX_DUTY_LEGS) {
    reasons.push(`duty "${dutyId}" has ${legIds.length} legs (must be ${MIN_DUTY_LEGS}-${MAX_DUTY_LEGS})`);
  }

  const seen = new Set();
  const resolved = [];

  for (const legId of legIds) {
    if (typeof legId !== "string") {
      reasons.push(`duty "${dutyId}" has a non-string leg ID`);
      continue;
    }
    if (seen.has(legId)) {
      reasons.push(`duty "${dutyId}" repeats leg "${legId}"`);
    }
    seen.add(legId);

    const leg = legsById.get(legId);
    if (!leg) {
      reasons.push(`duty "${dutyId}" references unknown leg "${legId}"`);
      continue;
    }

    if (!Number.isInteger(leg.depart) || !Number.isInteger(leg.arrive) || leg.depart >= leg.arrive) {
      reasons.push(`leg "${legId}" has invalid times (${leg.depart} -> ${leg.arrive})`);
    }

    resolved.push(leg);
  }

  if (resolved.length !== legIds.length || resolved.length === 0) {
    return {
      dutyId,
      legIds: [...legIds],
      legal: false,
      reasons,
      waitingMinutes: 0,
      spanMinutes: null,
    };
  }

  let waitingMinutes = 0;

  for (let i = 1; i < resolved.length; i += 1) {
    const prev = resolved[i - 1];
    const next = resolved[i];

    if (prev.destination !== next.origin) {
      reasons.push(
        `duty "${dutyId}" breaks station continuity between ${prev.id} (${prev.destination}) and ${next.id} (${next.origin})`,
      );
    }

    const turnaround = next.depart - prev.arrive;
    if (turnaround < MIN_TURNAROUND_MINUTES) {
      reasons.push(
        `duty "${dutyId}" has only ${turnaround}m between ${prev.id} and ${next.id} (min ${MIN_TURNAROUND_MINUTES}m)`,
      );
    }

    waitingMinutes += turnaround;
  }

  // Span cap applies to single-leg duties as well.
  const spanMinutes = resolved[resolved.length - 1].arrive - resolved[0].depart;
  if (spanMinutes > MAX_DUTY_SPAN_MINUTES) {
    reasons.push(`duty "${dutyId}" spans ${spanMinutes}m (max ${MAX_DUTY_SPAN_MINUTES}m)`);
  }

  return {
    dutyId,
    legIds: [...legIds],
    legal: reasons.length === 0,
    reasons,
    waitingMinutes,
    spanMinutes,
  };
}

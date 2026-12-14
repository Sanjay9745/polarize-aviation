import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyTimeUpdate } from "../src/duty.js";
import { planDay } from "../src/planner.js";
import { validatePlan } from "../src/validator.js";

const baseLegs = [
  { id: "L1", origin: "A", destination: "B", depart: 0, arrive: 20 },
  { id: "L2", origin: "B", destination: "C", depart: 35, arrive: 55 },
  { id: "L3", origin: "C", destination: "D", depart: 70, arrive: 90 },
  { id: "L4", origin: "X", destination: "Y", depart: 8, arrive: 30 },
  { id: "L5", origin: "Y", destination: "Z", depart: 45, arrive: 65 },
];

const baseProposals = {
  P1: ["L1", "L2", "L3"],
  P2: ["L1", "L2"],
  P3: ["L2", "L3"],
  P4: ["L4", "L5"],
};

describe("validatePlan", () => {
  it("accepts a legal suboptimal plan and ignores ordering in selected/uncovered", () => {
    // Only using P4 leaves L1-L3 uncovered even though P1+P4 covers everything.
    const suboptimal = {
      snapshot: "base",
      selected: ["P4"],
      uncovered: ["L3", "L1", "L2"],
      status: "PARTIAL",
    };

    const result = validatePlan(suboptimal, {
      legs: baseLegs,
      proposals: baseProposals,
      expectedSnapshot: "base",
    });
    assert.equal(result.valid, true);
    assert.deepEqual(result.errors, []);

    // Selecting zero crews is also legal when reporting matches.
    const zeroCrew = {
      snapshot: "base",
      selected: [],
      uncovered: ["L5", "L4", "L3", "L2", "L1"],
      status: "PARTIAL",
    };
    assert.equal(
      validatePlan(zeroCrew, {
        legs: baseLegs,
        proposals: baseProposals,
        expectedSnapshot: "base",
      }).valid,
      true,
    );
  });

  it("rejects a previously valid base plan after an update breaks duty legality", () => {
    const update = { name: "delay-L3", leg: "L3", depart: 70, arrive: 95 };
    const { plans } = planDay({
      legs: baseLegs,
      proposals: baseProposals,
      updates: [update],
    });

    const basePlan = plans[0];
    assert.equal(
      validatePlan(basePlan, {
        legs: baseLegs,
        proposals: baseProposals,
        expectedSnapshot: "base",
      }).valid,
      true,
    );

    // Reusing the old selection on the delayed timetable must fail validation.
    const delayedLegs = applyTimeUpdate(baseLegs, update);
    const stalePlan = { ...basePlan, snapshot: "delay-L3" };
    const staleCheck = validatePlan(stalePlan, {
      legs: delayedLegs,
      proposals: baseProposals,
      expectedSnapshot: "delay-L3",
    });
    assert.equal(staleCheck.valid, false);
    assert.ok(staleCheck.errors.some((e) => e.includes("95m")));

    // Meanwhile the replanned result for delay-L3 is valid.
    const replannedCheck = validatePlan(plans[1], {
      legs: delayedLegs,
      proposals: baseProposals,
      expectedSnapshot: "delay-L3",
    });
    assert.equal(replannedCheck.valid, true);
  });

  it("catches snapshot mismatch, unknown/duplicate duty IDs, crew limit, and overlaps", () => {
    const badSnapshot = validatePlan(
      { snapshot: "wrong", selected: ["P1", "P4"], uncovered: [], status: "COMPLETE" },
      { legs: baseLegs, proposals: baseProposals, expectedSnapshot: "base" },
    );
    assert.equal(badSnapshot.valid, false);

    // Guard against inherited Object.prototype keys like "toString".
    const unknownDuty = validatePlan(
      { snapshot: "base", selected: ["toString"], uncovered: ["L1", "L2", "L3", "L4", "L5"], status: "PARTIAL" },
      { legs: baseLegs, proposals: baseProposals, expectedSnapshot: "base" },
    );
    assert.equal(unknownDuty.valid, false);

    const duplicateDuty = validatePlan(
      { snapshot: "base", selected: ["P4", "P4"], uncovered: ["L1", "L2", "L3"], status: "PARTIAL" },
      { legs: baseLegs, proposals: baseProposals, expectedSnapshot: "base" },
    );
    assert.equal(duplicateDuty.valid, false);

    const tooManyCrews = validatePlan(
      { snapshot: "base", selected: ["D1", "D2", "D3"], uncovered: [], status: "COMPLETE" },
      {
        legs: [
          { id: "L1", origin: "A", destination: "B", depart: 0, arrive: 20 },
          { id: "L2", origin: "C", destination: "D", depart: 0, arrive: 20 },
          { id: "L3", origin: "E", destination: "F", depart: 0, arrive: 20 },
        ],
        proposals: { D1: ["L1"], D2: ["L2"], D3: ["L3"] },
        expectedSnapshot: "base",
      },
    );
    assert.equal(tooManyCrews.valid, false);
    assert.ok(tooManyCrews.errors.some((e) => e.includes("crew limit")));

    // P2 (L1->L2) and P3 (L2->L3) both contain L2.
    const overlap = validatePlan(
      { snapshot: "base", selected: ["P2", "P3"], uncovered: ["L4", "L5"], status: "PARTIAL" },
      { legs: baseLegs, proposals: baseProposals, expectedSnapshot: "base" },
    );
    assert.equal(overlap.valid, false);
    assert.ok(overlap.errors.some((e) => e.includes("overlapping")));
  });

  it("catches uncovered list and status reporting errors", () => {
    const missingUncovered = validatePlan(
      { snapshot: "base", selected: ["P4"], uncovered: ["L1", "L2"], status: "PARTIAL" },
      { legs: baseLegs, proposals: baseProposals, expectedSnapshot: "base" },
    );
    assert.equal(missingUncovered.valid, false);

    const duplicateUncovered = validatePlan(
      { snapshot: "base", selected: ["P2", "P4"], uncovered: ["L3", "L3"], status: "PARTIAL" },
      { legs: baseLegs, proposals: baseProposals, expectedSnapshot: "base" },
    );
    assert.equal(duplicateUncovered.valid, false);

    const coveredMarkedUncovered = validatePlan(
      { snapshot: "base", selected: ["P1", "P4"], uncovered: ["L1"], status: "PARTIAL" },
      { legs: baseLegs, proposals: baseProposals, expectedSnapshot: "base" },
    );
    assert.equal(coveredMarkedUncovered.valid, false);

    const wrongStatusComplete = validatePlan(
      { snapshot: "base", selected: ["P2", "P4"], uncovered: ["L3"], status: "COMPLETE" },
      { legs: baseLegs, proposals: baseProposals, expectedSnapshot: "base" },
    );
    assert.equal(wrongStatusComplete.valid, false);

    const wrongStatusEmpty = validatePlan(
      { snapshot: "base", selected: [], uncovered: [], status: "PARTIAL" },
      { legs: [], proposals: {}, expectedSnapshot: "base" },
    );
    assert.equal(wrongStatusEmpty.valid, false);

    const validEmpty = validatePlan(
      { snapshot: "base", selected: [], uncovered: [], status: "COMPLETE" },
      { legs: [], proposals: {}, expectedSnapshot: "base" },
    );
    assert.equal(validEmpty.valid, true);
  });
});

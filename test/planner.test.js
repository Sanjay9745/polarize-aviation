import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { planDay, selectBestPlan } from "../src/planner.js";
import { validatePlan } from "../src/validator.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

describe("planDay and selectBestPlan", () => {
  it("matches the worked example from Example input.json", () => {
    const examplePath = path.join(rootDir, "docs", "Example input.json");
    const input = JSON.parse(readFileSync(examplePath, "utf8"));

    const result = planDay(input);
    assert.equal(result.plans.length, 2);

    assert.deepEqual(result.plans[0], {
      snapshot: "base",
      selected: ["P1", "P4"],
      uncovered: [],
      status: "COMPLETE",
    });

    const afterDelay = result.plans[1];
    assert.equal(afterDelay.snapshot, "delay-L3");
    assert.equal(afterDelay.status, "PARTIAL");
    assert.equal(afterDelay.selected.length, 2);
    assert.equal(afterDelay.uncovered.length, 1);

    // P2+P4 and P3+P4 tie on every metric (4 legs, 2 crews, 30m wait).
    const key = [...afterDelay.selected].sort().join("+");
    assert.ok(key === "P2+P4" || key === "P3+P4");
  });

  it("beats a greedy longest-duty-first strategy", () => {
    // P_LONG covers 3 legs, but picking it blocks both P_EARLY and P_LATE.
    // Pairing the two 2-leg duties covers all 4 legs instead of 3.
    const input = {
      legs: [
        { id: "L1", origin: "A", destination: "B", depart: 0, arrive: 15 },
        { id: "L2", origin: "B", destination: "C", depart: 30, arrive: 45 },
        { id: "L3", origin: "C", destination: "D", depart: 60, arrive: 75 },
        { id: "L4", origin: "D", destination: "E", depart: 90, arrive: 105 },
      ],
      proposals: {
        P_LONG: ["L2", "L3", "L4"],
        P_EARLY: ["L1", "L2"],
        P_LATE: ["L3", "L4"],
      },
      updates: [],
    };

    const { plans } = planDay(input);
    assert.deepEqual(plans[0], {
      snapshot: "base",
      selected: ["P_EARLY", "P_LATE"],
      uncovered: [],
      status: "COMPLETE",
    });
  });

  it("prefers fewer crews before lower waiting time on equal coverage", () => {
    // P_ONE_CREW covers all 3 legs with 1 crew (30m wait).
    // P_PAIR_A + P_PAIR_B covers the same 3 legs with 2 crews and only 15m wait.
    // Fewer crews must win over lower waiting time.
    const legs = [
      { id: "L1", origin: "A", destination: "B", depart: 0, arrive: 20 },
      { id: "L2", origin: "B", destination: "C", depart: 35, arrive: 55 },
      { id: "L3", origin: "C", destination: "D", depart: 70, arrive: 90 },
    ];
    const proposals = {
      P_ONE_CREW: ["L1", "L2", "L3"],
      P_PAIR_A: ["L1", "L2"],
      P_PAIR_B: ["L3"],
    };

    const plan = selectBestPlan(legs, proposals, "base");
    assert.deepEqual(plan.selected, ["P_ONE_CREW"]);
    assert.equal(plan.status, "COMPLETE");
  });

  it("breaks coverage and crew ties using least total waiting time", () => {
    const legs = [
      { id: "L1", origin: "A", destination: "B", depart: 0, arrive: 20 },
      { id: "L2", origin: "B", destination: "C", depart: 35, arrive: 55 }, // 15m wait after L1
      { id: "L3", origin: "B", destination: "D", depart: 50, arrive: 70 }, // 30m wait after L1
    ];
    const proposals = {
      P_TIGHT: ["L1", "L2"],
      P_LOOSE: ["L1", "L3"],
    };

    const plan = selectBestPlan(legs, proposals, "base");
    assert.deepEqual(plan.selected, ["P_TIGHT"]);
    assert.deepEqual(plan.uncovered, ["L3"]);
    assert.equal(plan.status, "PARTIAL");
  });

  it("accumulates updates across snapshots and can re-enable previously illegal duties", () => {
    const input = {
      legs: [
        { id: "L1", origin: "A", destination: "B", depart: 0, arrive: 20 },
        { id: "L2", origin: "B", destination: "C", depart: 35, arrive: 55 },
        { id: "L3", origin: "C", destination: "D", depart: 70, arrive: 95 }, // P_ALL spans 95m initially
      ],
      proposals: {
        P_ALL: ["L1", "L2", "L3"],
        P_FIRST_TWO: ["L1", "L2"],
        P_LAST_ONE: ["L3"],
      },
      updates: [
        { name: "speed-up-L3", leg: "L3", depart: 70, arrive: 90 }, // P_ALL now 90m -> 1 crew wins
        { name: "delay-L1", leg: "L1", depart: 0, arrive: 21 }, // L1->L2 now 14m -> breaks P_ALL and P_FIRST_TWO
      ],
    };

    // Keep a deep copy to check that planDay does not mutate caller input.
    const snapshotBefore = structuredClone(input);
    const { plans } = planDay(input);

    assert.deepEqual(input, snapshotBefore);
    assert.deepEqual(plans, [
      { snapshot: "base", selected: ["P_FIRST_TWO", "P_LAST_ONE"], uncovered: [], status: "COMPLETE" },
      { snapshot: "speed-up-L3", selected: ["P_ALL"], uncovered: [], status: "COMPLETE" },
      { snapshot: "delay-L1", selected: ["P_LAST_ONE"], uncovered: ["L1", "L2"], status: "PARTIAL" },
    ]);
  });

  it("handles empty timetables, empty proposals, and all-illegal proposals", () => {
    const emptyAll = planDay({ legs: [], proposals: {}, updates: [] });
    assert.deepEqual(emptyAll.plans, [
      { snapshot: "base", selected: [], uncovered: [], status: "COMPLETE" },
    ]);

    const noProposals = planDay({
      legs: [{ id: "L1", origin: "A", destination: "B", depart: 0, arrive: 20 }],
      proposals: {},
      updates: [],
    });
    assert.deepEqual(noProposals.plans, [
      { snapshot: "base", selected: [], uncovered: ["L1"], status: "PARTIAL" },
    ]);

    const allIllegal = planDay({
      legs: [{ id: "L1", origin: "A", destination: "B", depart: 0, arrive: 95 }],
      proposals: { P1: ["L1"] },
      updates: [],
    });
    assert.deepEqual(allIllegal.plans, [
      { snapshot: "base", selected: [], uncovered: ["L1"], status: "PARTIAL" },
    ]);
  });

  it("runs end-to-end through the CLI on Example input.json", () => {
    const cliPath = path.join(rootDir, "src", "cli.js");
    const examplePath = path.join(rootDir, "docs", "Example input.json");
    const input = JSON.parse(readFileSync(examplePath, "utf8"));

    const stdout = execFileSync(process.execPath, [cliPath, examplePath], { encoding: "utf8" });
    const parsed = JSON.parse(stdout);

    assert.equal(parsed.plans.length, 2);
    assert.equal(
      validatePlan(parsed.plans[0], {
        legs: input.legs,
        proposals: input.proposals,
        expectedSnapshot: "base",
      }).valid,
      true,
    );
  });
});

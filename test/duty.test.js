import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateDuty, indexLegsById } from "../src/duty.js";

describe("evaluateDuty", () => {
  it("accepts exact 15-minute turnaround and rejects 14 minutes", () => {
    const legs = indexLegsById([
      { id: "L1", origin: "A", destination: "B", depart: 0, arrive: 20 },
      { id: "L2_OK", origin: "B", destination: "C", depart: 35, arrive: 55 },
      { id: "L2_SHORT", origin: "B", destination: "C", depart: 34, arrive: 54 },
    ]);

    const ok = evaluateDuty("D_OK", ["L1", "L2_OK"], legs);
    assert.equal(ok.legal, true);
    assert.equal(ok.waitingMinutes, 15);
    assert.equal(ok.spanMinutes, 55);

    const short = evaluateDuty("D_SHORT", ["L1", "L2_SHORT"], legs);
    assert.equal(short.legal, false);
    assert.match(short.reasons[0], /14m/);
  });

  it("enforces the 90-minute span cap on multi-leg and single-leg duties", () => {
    const legs = indexLegsById([
      { id: "S90", origin: "A", destination: "B", depart: 10, arrive: 100 },
      { id: "S91", origin: "A", destination: "B", depart: 10, arrive: 101 },
      { id: "M1", origin: "A", destination: "B", depart: 0, arrive: 20 },
      { id: "M2", origin: "B", destination: "C", depart: 35, arrive: 55 },
      { id: "M3_90", origin: "C", destination: "D", depart: 70, arrive: 90 },
      { id: "M3_91", origin: "C", destination: "D", depart: 70, arrive: 91 },
    ]);

    const single90 = evaluateDuty("SINGLE_90", ["S90"], legs);
    assert.equal(single90.legal, true);
    assert.equal(single90.spanMinutes, 90);
    assert.equal(single90.waitingMinutes, 0);

    const single91 = evaluateDuty("SINGLE_91", ["S91"], legs);
    assert.equal(single91.legal, false);
    assert.match(single91.reasons[0], /91m/);

    const multi90 = evaluateDuty("MULTI_90", ["M1", "M2", "M3_90"], legs);
    assert.equal(multi90.legal, true);
    assert.equal(multi90.spanMinutes, 90);
    assert.equal(multi90.waitingMinutes, 30);

    const multi91 = evaluateDuty("MULTI_91", ["M1", "M2", "M3_91"], legs);
    assert.equal(multi91.legal, false);
    assert.match(multi91.reasons[0], /91m/);
  });

  it("rejects mismatched stations and overlapping leg times", () => {
    const legs = indexLegsById([
      { id: "L1", origin: "A", destination: "B", depart: 0, arrive: 25 },
      { id: "L2_WRONG_STATION", origin: "X", destination: "C", depart: 40, arrive: 60 },
      { id: "L2_OVERLAP", origin: "B", destination: "C", depart: 20, arrive: 45 },
    ]);

    const wrongStation = evaluateDuty("BAD_STATION", ["L1", "L2_WRONG_STATION"], legs);
    assert.equal(wrongStation.legal, false);
    assert.match(wrongStation.reasons[0], /station continuity/);

    const overlap = evaluateDuty("BAD_TIME", ["L1", "L2_OVERLAP"], legs);
    assert.equal(overlap.legal, false);
    assert.match(overlap.reasons[0], /-5m/);
  });

  it("rejects duties outside the 1-3 distinct leg requirement", () => {
    const legs = indexLegsById([
      { id: "L1", origin: "A", destination: "B", depart: 0, arrive: 10 },
      { id: "L2", origin: "B", destination: "C", depart: 25, arrive: 35 },
      { id: "L3", origin: "C", destination: "D", depart: 50, arrive: 60 },
      { id: "L4", origin: "D", destination: "E", depart: 75, arrive: 85 },
    ]);

    assert.equal(evaluateDuty("EMPTY", [], legs).legal, false);
    assert.equal(evaluateDuty("FOUR", ["L1", "L2", "L3", "L4"], legs).legal, false);
    assert.equal(evaluateDuty("DUP", ["L1", "L1"], legs).legal, false);
    assert.equal(evaluateDuty("UNKNOWN", ["L1", "L99"], legs).legal, false);
  });
});

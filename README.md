# Two-Crew Flight Planner

Node.js solution for the Polaris Aviation two-crew daily shift planning assignment. Uses only the Node.js standard library (no third-party dependencies).

## Requirements

- Node.js 18 or newer (tested on Node.js 22)

## Run the planner

Pass any input JSON file to the CLI:

```bash
node src/cli.js "docs/Example input.json"
```

Or via npm:

```bash
npm run plan -- "docs/Example input.json"
```

## Run the tests

```bash
npm test
```

Or directly:

```bash
node --test
```

## Programmatic usage

Both the planner and the standalone validator are exported from `src/index.js`:

```js
import { planDay, validatePlan } from "./src/index.js";

const result = planDay(input);

const check = validatePlan(result.plans[0], {
  legs: input.legs,
  proposals: input.proposals,
  expectedSnapshot: "base",
});
// { valid: true, errors: [] }
```

## Project layout

- `src/constants.js` — domain limits (2 crews, 1–3 legs per duty, 15m min turnaround, 90m max span)
- `src/duty.js` — timetable indexing, immutable update application, and duty legality checks (`evaluateDuty`)
- `src/planner.js` — optimal combination search (`selectBestPlan`) and cumulative replanning (`planDay`)
- `src/validator.js` — standalone feasibility and reporting validator (`validatePlan`)
- `src/cli.js` — CLI runner reading a JSON file and printing the plans JSON
- `src/index.js` — public exports
- `test/duty.test.js` — exact boundary and duty legality tests
- `test/planner.test.js` — worked example, greedy trap, tie-breakers, cumulative updates, empty inputs, and CLI smoke test
- `test/validator.test.js` — feasibility checks, reporting accuracy, suboptimal legal plans, and post-update invalidation
- `docs/` — assignment brief and example input
- `DECISIONS.md` — written answers (authored separately)

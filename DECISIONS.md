# Decisions

## a. How does your code choose between competing duties?

The selection logic lives in `selectBestPlan` and `isBetterPlan` inside `src/planner.js`, using `evaluateDuty` in `src/duty.js` to filter out invalid duties first.

When `selectBestPlan` runs on a snapshot, it indexes the current legs by ID and loops through `Object.keys(proposals).sort()`. Each proposal goes through `evaluateDuty`, which enforces all the hard constraints up front: 1 to 3 distinct existing legs, matching destination/origin stations between consecutive legs, at least 15 minutes of turnaround between legs, and a total span of at most 90 minutes (from first departure to last arrival). Anything illegal gets dropped right there, and each legal duty is stored with its leg set and precomputed internal waiting time.

From there, `selectBestPlan` starts with an empty 0-crew baseline (`[]`, 0 covered legs) and checks every legal 1-duty plan plus every non-overlapping 2-duty pair (skipping any pair where `sharesAnyLeg` returns true). Each candidate is compared against the current winner in `isBetterPlan`, which applies the priorities strictly in order:

1. Most covered legs
2. Fewest crews used
3. Least total internal waiting time across the selected duties
4. Lexicographical order of the sorted duty IDs (`compareIdLists`), so exact ties always resolve deterministically

Because the problem caps us at 2 crews and around a dozen proposals, the whole search space is tiny. Even with 12 legal proposals, there are at most 79 combinations total (1 empty plan, 12 single-duty plans, and 66 pairs). Checking every valid combination directly is instant, and it means we always find the true best plan instead of getting caught in a greedy trap (like picking a 3-leg duty that blocks two 2-leg duties capable of covering 4 legs together).

A couple of caveats with this setup: the planner only chooses from the proposals passed in rather than building new duty chains from raw legs, which matches what the spec expects. Also, the nested `for (i)` / `for (j)` loops in `selectBestPlan` hardcode the 2-crew cap even though `MAX_CREWS` lives in `src/constants.js`. For 2 crews it won't miss a better combination, but if `MAX_CREWS` were ever raised to 3 later, those two loops would miss 3-duty combinations until swapped for a small recursive search.

## b. Changed-time example

Take a small timetable with 4 legs and 4 proposals:

- `F1`: `A -> B`, depart `0`, arrive `25`
- `F2`: `B -> C`, depart `40`, arrive `60`
- `F3`: `C -> D`, depart `75`, arrive `90`
- `F4`: `B -> D`, depart `50`, arrive `75`

Proposals:

- `D1`: `["F1", "F2", "F3"]`
- `D2`: `["F4"]`
- `D3`: `["F1", "F4"]`
- `D4`: `["F2", "F3"]`

**Before the change (`base`)**

All four duties are legal:

- `D1` has a 15m turnaround from `F1` to `F2` (`40 - 25`), a 15m turnaround from `F2` to `F3` (`75 - 60`), 30m total wait, and a 90m span (`90 - 0`).
- `D2` is a single leg (`50` to `75`), 0m wait, 25m span.
- `D3` has a 25m turnaround from `F1` to `F4` (`50 - 25`) and a 75m span (`75 - 0`).
- `D4` has a 15m turnaround from `F2` to `F3` (`75 - 60`) and a 50m span (`90 - 40`).

Two pairs cover all 4 legs using 2 crews: `["D1", "D2"]` (30m + 0m = 30m wait) and `["D3", "D4"]` (25m + 15m = 40m wait). They tie on coverage and crew count, so `["D1", "D2"]` wins on lower waiting time.

- Chosen duties before: `["D1", "D2"]` (`COMPLETE`)

**The update (`late-F1`)**

Shift `F1` later by 3 minutes: `depart: 3`, `arrive: 28` (instead of `0` to `25`).

**After the change (`late-F1`)**

In `D1`, `F1` now lands at `28` while `F2` still leaves at `40`. That drops the turnaround at `B` to `12` minutes (`40 - 28`), which breaks the **15-minute minimum turnaround rule** (`MIN_TURNAROUND_MINUTES = 15`). `D1`'s overall span actually shrinks from 90m to 87m (`90 - 3`), so the span cap isn't the problem here. It's the turnaround at `B` that makes `D1` illegal and takes `["D1", "D2"]` off the table.

`D3` is still legal because `F4` doesn't leave until `50`, leaving a 22m turnaround (`50 - 28`) and a 72m span (`75 - 3`). `D4` doesn't touch `F1` at all, so it stays legal with a 15m turnaround and 50m span. Pairing `D3` and `D4` still covers all 4 legs (2 crews, 37m total wait), so the planner switches over to it.

- Chosen duties after: `["D3", "D4"]` (`COMPLETE`)

## c. Design choice and alternative

For handling timetable updates in `planDay` (`src/planner.js`), I chose to keep the original `proposals` map untouched, apply each update immutably through `applyTimeUpdate` (`src/duty.js`) so every snapshot builds a fresh cloned `legs` array on top of the previous one, and re-run `selectBestPlan` from scratch over the full proposal set on every snapshot.

The alternative I considered and set aside was trying to be clever across snapshots: pruning illegal duties out of `proposals` after `base` (or only re-checking duties that contain the changed leg to patch the previous plan), and updating the `legs` array in place instead of cloning it.

I passed on the incremental/pruning approach because time updates can also rescue a duty that used to be illegal. If a flight moves earlier or finishes sooner, a proposal that failed in `base` can suddenly become legal and beat whatever we picked before. Keeping filtered proposal lists or trying to patch the previous plan adds stateful bookkeeping for basically no gain when a full pass over a dozen proposals takes microseconds anyway. Cloning the legs array inside `applyTimeUpdate` also keeps us from mutating the caller's input or corrupting earlier snapshot data.

The test `"accumulates updates across snapshots and can re-enable previously illegal duties"` in `test/planner.test.js` would catch mistakes in this approach right away. First, it takes a `structuredClone(input)` before calling `planDay(input)` and asserts `assert.deepEqual(input, snapshotBefore)` at the end, so if `applyTimeUpdate` accidentally mutated a leg object in place instead of returning a new copy, the test fails immediately. Then it exercises the replanning behavior across two updates: in `base`, `P_ALL` (`["L1", "L2", "L3"]`) spans 95 minutes (`0` to `95`), so it's illegal and the planner chooses `["P_FIRST_TWO", "P_LAST_ONE"]`. Next, `speed-up-L3` pulls `L3`'s arrival back from `95` to `90`, making `P_ALL` legal right on the 90-minute cap so it takes over with 1 crew instead of 2. If `planDay` had pruned or cached `P_ALL` as illegal after `base`, that snapshot would stay stuck on the 2-crew plan and fail. Finally, `delay-L1` pushes `L1`'s arrival from `20` to `21`, cutting the `L1 -> L2` turnaround to 14 minutes and breaking both `P_ALL` and `P_FIRST_TWO`, which confirms the replanner doesn't cling to a stale duty from the prior snapshot and properly falls back to `["P_LAST_ONE"]` with `["L1", "L2"]` uncovered.

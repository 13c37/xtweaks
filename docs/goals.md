# goals

working means: every tweak a user switched on does its job on x as it is today, in both layouts, and nobody has to report a breakage first.

| part | number | today | target | how to measure |
|---|---|---|---|---|
| **whole project** | things the scripts need from x and the embed domains that still work | 9 of 9 (2026-12-29) | 9 of 9 | `node tests/canary.js`, count `PASS` |
| breakage | open reports of something broken | 0 (2026-12-29) | 0 | `gh issue list --state open` |
| tests | planted bugs in volume, filter and the self-check that the suites catch | 31 of 31 (2026-12-29) | all | `node tests/faults.js` |
| live check | tweaks of the released version seen working on the real x.com | not measured, needs one pass per tweak and layout | all, before each release | the built script in violentmonkey, tick off each tweak |

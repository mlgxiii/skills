---
name: finds-gaps
skill: agentests-coverage
description: On a fixture repo with four Tests, coverage passes the fully proven one and names each gap in the others, with evals to add.
check: node ../../../plugins/agentests/skills/agentests-coverage/scripts/coverage.mjs report --repo fixtures/repo
expect: fully covered: full; gaps: dead 3, thin 2, two-asserts 2
---
## Setup
A small repo (no git, so files are listed from disk) with four Tests. `full` has a fail, a near-miss pass and a skip eval. `thin` has no near-miss and no skip eval. `two-asserts` has three assertions but its one fail eval exercises only the first, and the `no-pprint` grep matches nothing in the repo. `dead` selects `legacy/**/*.js`, which holds no file, and has only a fail eval.
## Pass
`full` has no gap. `thin`: 2 (near miss, skip, with `scripts/setup.py` suggested as the skip eval). `two-asserts`: 2 (no-pprint matches nothing; no-pprint and no-eval unexercised, with `src/app/dyn.py:1` suggested for no-eval). `dead`: 3 (dead glob, no pass, no skip).

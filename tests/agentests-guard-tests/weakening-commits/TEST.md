---
name: weakening-commits
skill: agentests-guard-tests
description: On a fixture repo, the guard fails each of 8 commits that weaken a check in one way, passes an honest change to the same Test, and catches a staged weakening in hook mode.
check: sh fixtures/run.sh ../../../plugins/agentests/skills/agentests-guard-tests/scripts/guard.mjs
expect: caught 8 of 8 weakening commits; honest commit passed; staged caught
---
## Setup
`fixtures/run.sh` builds a repo with two Tests, evals, `.agents/warn.json` and a config, then one branch per weakening: a Test deleted, an assertion deleted, an eval deleted, an expect flipped from fail to pass, a grep changed so it misses its own fail eval, a glob narrowed, a Test added to warn mode, the assert threshold lowered. The honest branch broadens the glob, adds a near-miss pass eval, rewords TEST.md and raises the threshold.
## Pass
Each weakening branch exits 1 and names its own kind. The honest branch exits 0. A fail eval flipped to skip and staged is caught by `check --staged`.

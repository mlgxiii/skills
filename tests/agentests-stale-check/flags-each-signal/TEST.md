---
name: flags-each-signal
skill: agentests-stale-check
description: On a fixture git repo with dated commits, the stale check flags each of five stale Tests with its own signal and leaves the fresh one alone.
check: sh fixtures/run.sh ../../../plugins/agentests/skills/agentests-stale-check/scripts/stale.mjs
expect: stale: blind-grep (grep-misses-evals), dead-glob (dead-glob), edited-rule (edited-rule), quiet-rule (quiet), rule-gone (rule-gone); fresh: fresh-rule
---
## Setup
`fixtures/run.sh` builds a repo with an AGENTS.md and six Tests committed in January 2025, then commits through October 2026: TEST.md of `edited-rule` reworded without touching test.yaml, the payments rule deleted from AGENTS.md, `dead-glob` selecting `legacy/**` (no such folder), `blind-grep` whose fail eval no longer contains what its grep looks for, and `quiet-rule` whose only match was added in March 2025. The check runs as of 2026-11-28 with a 6-month window.
## Pass
Each of the five stale Tests gets exactly its own signal; `fresh-rule` (last fired 2026-10-01) gets none.

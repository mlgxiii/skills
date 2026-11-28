---
name: authors-swap-message
skill: agentests-audit
description: A keyless audit sorts PRs into agents, people and bots, catches a print() swapped for another in the same file, and checks a PR-message rule.
check: sh fixtures/run.sh
expect: **3 of 5 merged PRs broke at least one of the repository's own rules, with 3 violations in total.** Agents: 2 of 3 PRs (67%). People: 1 of 2 PRs (50%). 2 bot PRs listed apart, not checked.
---
## Setup
`fixtures/build-repo.sh` makes a first-parent repo: openhands-release-bot and Renovate (with a Claude trailer)
each add a `print()` but are bots; sentry-junior adds one (agent); carol commits with a Claude Code trailer
(agent, and it breaks the no-ai-attribution message rule); dave swaps `print("old")` for `print("new")`;
erin touches a file with an old `print()` and adds none; acme-coder is named with `--agents`.
## Pass
Both Tests 3/3 keyless, the run script's author and candidate checks print ok, and the PR line above.

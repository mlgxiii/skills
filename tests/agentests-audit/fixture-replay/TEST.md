---
name: fixture-replay
skill: agentests-audit
description: A keyless audit of a five-commit fixture repo finds the two print() calls added under src/, skips the one under tests/, and splits the PRs into agents (Devin, a Claude trailer) and people.
check: sh fixtures/run.sh
expect: **2 of 4 merged PRs broke at least one of the repository's own rules, with 2 violations in total.** Agents: 1 of 2 PRs (50%). People: 1 of 2 PRs (50%).
---
## Setup
`fixtures/build-repo.sh` makes the repo (no GitHub remote, so the replay uses first-parent commits): alice
twice, Devin adds a `print()` to `src/app.py`, bob with a Claude Code trailer adds one only under `tests/`,
alice adds one to `src/util.py`. One Test, no-print, with fail, pass and skip evals.
## Pass
Evals 3/3 keyless, 2 candidates, both judged violations, the rule-coverage line, the PR line split by author type, and two table rows.

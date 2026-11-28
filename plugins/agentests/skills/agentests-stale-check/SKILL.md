---
name: agentests-stale-check
description: Find agentests Tests that may no longer match the repository: TEST.md edited after test.yaml, the rule gone from AGENTS.md or CLAUDE.md, globs that select no file, greps that miss their own fail evals, Tests that haven't fired in months. Gives a suggested action for each. Read-only, no API key. Use when the user asks "are our checks still up to date?", "which Tests are stale?" or "clean up our agentests rules".
---

# agentests stale check

Find the Tests that drifted from the code or from the rules they came from, with what to do about each.

Read-only. It never edits a Test, a rules file or git history, and never posts anywhere. Changes it
suggests are made only when the user asks.

`SCRIPT` below means `node <this skill's folder>/scripts/stale.mjs`. It needs Node 22 and git, and
finds agentests in the repository's `node_modules` (or installs 1.0.1 into the system temp folder).
Until agentests reports stale Tests itself, `scripts/stale.mjs` does.

## 1. Run the check

```sh
SCRIPT check --repo . [--months 6]
```

It reads `.agents/tests/` and the git history and prints a table: Test, signal, what it found, the
suggested action. It exits 1 when any Test has a signal. `--json` gives the same as JSON.
`--max-commits` caps how much history it scans (400 by default).

## 2. Read the signals

- `edited-rule`: TEST.md was committed (or edited) after test.yaml. The check may not say what the
  rule says now. Recompile with `npx agentests compile <id>`, then prove with `npx agentests eval <id>`.
- `rule-gone`: the source file named in PROVENANCE.md (or TEST.md) is gone, or the quoted rule
  text is in no rules file any more. Find where it moved, or ask the user if the rule was dropped.
- `dead-glob`: a `select.glob` matches no file. The code moved or was deleted.
- `grep-misses-evals`: an assertion's grep matches none of the Test's fail evals. The check is
  broken today, whatever the history says. Fix it first.
- `quiet`: no commit in the window added a line the grep matches. With matches today, the rule is
  probably followed and the Test costs little. With nothing matching today, the code it guards may
  be gone.
- `broken`: test.yaml does not parse.

A Test with no grep can't be checked for firing without a model. It gets a `note:` line.

## 3. Report

Show the user the table, most serious first: `grep-misses-evals` and `broken`, then `rule-gone`
and `edited-rule`, then `dead-glob`, then `quiet`. Say which Tests had no signal. Offer to fix
the ones they pick (with agentests-tune or by recompiling); do it only when they say so.

## Tested

Fixture repo built by `tests/agentests-stale-check/flags-each-signal/fixtures/run.sh`: six Tests,
eight dated commits from January 2025 to October 2026. Five stale Tests each got exactly their own
signal (edited rule, rule gone from AGENTS.md, dead glob, grep missing its fail eval, quiet for 6
months); the fresh Test got none.

---
name: agentests-override-report
description: Summarise .agents/overrides.jsonl, the log of findings people and agents overrode. Shows overrides per Test and assertion, by whom, reasons grouped, and the trend by month. Flags Tests overridden often (tune them) and warn-mode Tests never overridden (block them). Use when the user asks "which checks get overridden?", "who keeps bypassing agentests?" or "which rules can we make blocking?".
---

# agentests override report

See which checks people and agents override, why, and which Tests are ready to block.

Read-only. It never edits the log, the Tests or `.agents/warn.json`, and never posts anywhere.

`SCRIPT` below means `node <this skill's folder>/scripts/overrides.mjs`. It needs Node 22 and
nothing else. Until agentests reports overrides itself, `scripts/overrides.mjs` does.

## 1. Check the log exists

The log is `.agents/overrides.jsonl`: one JSON object per line,
`{"at", "test", "assertion", "path", "reason", "by": "human|agent", "commit"}`. If it is missing,
tell the user no override has been recorded. agentests-blocked writes it.

## 2. Run the report

```sh
SCRIPT report --repo . [--often 3] [--days 90] [--out OVERRIDES.md]
```

It prints a Markdown report:

- **By Test**: total overrides per Test and assertion, by a person and by an agent, how many files,
  the last 30 days against the 30 before, and the date of the last one.
- **Reasons**: grouped when two reasons share half their words, most common first.
- **By month**: the last six months per Test.
- **What to do**: the flags below.

`--json` prints the same data as JSON. `--now ISO` fixes the date the windows count from.

## 3. Read the flags

- **Overridden often** (`--often` or more in `--days`): the Test flags allowed code. Suggest
  agentests-tune, which reads this log and turns each override into a near-miss eval.
- **Overridden by an agent two or more times**: check each one was a real false alarm. An agent
  overriding to get a commit through is the problem the Test exists to catch.
- **Overridden but gone**: the Test was removed. Old entries can stay in the log.
- **In warn mode and never overridden**: a candidate to block. Suggest removing it from
  `.agents/warn.json`. Make the change only when the user asks.

## 4. Tell the user

Give the headline (how many overrides, on how many Tests, people against agents), the flagged
Tests with the suggested action, and the top reason for each. Give the report path if you wrote one.

## Tested

Fixture log (`tests/agentests-override-report/groups-and-flags`): 8 lines over 4 Tests, one
malformed. The report grouped 3 differently worded stub-sleep reasons into one, flagged `no-sleep`
for tuning (4 overrides in 90 days, 2 by an agent), named `no-print` as the one block candidate,
and counted the bad line.

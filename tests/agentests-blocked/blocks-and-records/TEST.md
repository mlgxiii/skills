---
name: blocks-and-records
skill: agentests-blocked
description: On a blocked commit it shows each finding with its rule, lines and error, splits a pre-existing match from new ones, and records a false alarm as an override plus a near-miss pass eval.
check: sh run.sh
expect: RESULT: 3 findings shown, 1 pre-existing, override recorded, near-miss eval added
---
## Setup
A fixture repo with two Tests (no-print with a decide stage, no-sleep-in-tests grep-only). Staged: a test that sleeps (real violation), a CLI whose print is inside `__main__` (false alarm keyless), and math.py with an old print and a new comment (pre-existing).
## Pass
The hook output parses; the keyless recheck shows 3 findings with line 6 `time.sleep(2)` marked added and math.py marked pre-existing; overrides.jsonl has one record with exactly the CONVENTIONS fields; the near-miss eval exists with `expect: pass` and the staged file at its real path.

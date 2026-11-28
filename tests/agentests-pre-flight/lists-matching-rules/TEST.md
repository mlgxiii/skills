---
name: lists-matching-rules
skill: agentests-pre-flight
description: For files and folders an agent will touch, it lists exactly the Tests whose select glob covers them, with rule and error text.
check: sh run.sh
expect: RESULT: 1, 2 and 0 Tests matched as expected
---
## Setup
The fixture repo's two Tests: no-print (`src/acme/**/*.py`) and no-sleep-in-tests (`tests/**/*.py`).
## Pass
A new `src/acme/new_module.py` gets no-print with its error text; `tests/` (existing) and `src/acme/plugins/` (new folder) get both; `docs/guide.md` and `scripts/release.py` get none.

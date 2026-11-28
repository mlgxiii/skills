---
name: explains-from-agents-md
skill: agentests-explain-rule
description: For a finding line on a Test without PROVENANCE.md, it shows the matching lines, the rule, its source line in AGENTS.md, evals grouped with the near miss, git history, its override and its audit violations.
check: sh run.sh
expect: RESULT: rule, AGENTS.md source, evals, history, 1 override and 1 violation shown
---
## Setup
The fixture repo in git with two commits touching no-print, an overrides log with one record for no-print and one for another Test, and an audit candidates.json with one violation and one false alarm for no-print.
## Pass
The output names `src/acme/math.py:5`, `AGENTS.md:3` as the source, lists `print-in-main-block-pass` under near misses, shows the "Tune no-print" commit, 1 override, and 1 violation with 1 false alarm.

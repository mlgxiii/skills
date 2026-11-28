---
name: compliant-files-pass
skill: agentests-add-rule
description: The SKILL.md example holds on its fail, pass and skip evals; the earlier version, whose select grep skipped compliant files, does not.
check: d=$(mktemp -d) && T=$d/.agents/tests/no-db-outside-repositories && mkdir -p $T && cp {answer} $T/test.yaml && cp -R fixtures/evals $T/ && node ../../../plugins/agentests/skills/agentests-add-rule/scripts/add-rule.mjs prove --repo $d
---
## Setup
The no-db-outside-repositories example from SKILL.md, grep only, with three evals as folders.
## Pass
good.json holds 3/3. bad.json (`src/**/*.ts` plus a select grep) also selects the repository file and skips the compliant route, so prove exits 1.

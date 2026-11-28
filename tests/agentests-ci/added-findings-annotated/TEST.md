---
name: added-findings-annotated
skill: agentests-ci
description: On a branch, only the violations it added become annotations; a Test in .agents/warn.json gives a warning, the others an error, and a violation already on main is not counted.
check: d=$(mktemp -d) && sh fixtures/make.sh $d $PWD/fixtures && cd $d && node $OLDPWD/../../../plugins/agentests/skills/agentests-ci/scripts/agentests-ci.mjs check --base main --keyless; true
expect: agentests: 1 blocking, 1 warning(s) added by this change; 1 finding(s) already there before it, not counted.
---
## Setup
main has src/old.ts with a console.log. The branch touches old.ts without a new violation, adds src/new.ts with a console.log, and src/sync.ts with a TODO. todo-needs-issue-link is in warn.json.
## Pass
`::error file=src/new.ts,line=2`, `::warning file=src/sync.ts,line=1`, and old.ts left out.

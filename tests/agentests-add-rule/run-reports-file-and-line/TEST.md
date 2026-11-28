---
name: run-reports-file-and-line
skill: agentests-add-rule
description: Checking a small app reports the one violation with its file and line, and not the allowed logger or the Test's own eval files.
check: d=$(mktemp -d) && cp -R fixtures/app/. $d/ && (cd $d && git init -q && git add -A) && node ../../../plugins/agentests/skills/agentests-add-rule/scripts/add-rule.mjs run no-console-log --repo $d; true
expect: src/pay.ts:2  no-console-log/direct-console-log
---
## Setup
An app with one direct console.log, a clean file, the logger that may log, and the Test with its evals.
## Pass
One finding, src/pay.ts line 2, then "1 finding(s)".

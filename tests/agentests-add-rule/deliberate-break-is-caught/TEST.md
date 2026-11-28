---
name: deliberate-break-is-caught
skill: agentests-add-rule
description: Each deliberate break of a good Test (greps that never match, select removed, greps that match anything) makes at least one eval stop matching.
check: d=$(mktemp -d) && cp -R ../run-reports-file-and-line/fixtures/app/. $d/ && node ../../../plugins/agentests/skills/agentests-add-rule/scripts/add-rule.mjs break no-console-log --repo $d
expect: Every break was caught: the evals test the rule.
---
## Setup
The no-console-log Test from run-reports-file-and-line, with its fail, pass and skip evals.
## Pass
Three breaks, three caught.

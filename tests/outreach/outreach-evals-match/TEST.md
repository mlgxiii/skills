---
name: outreach-evals-match
skill: outreach
description: The shipped workspace validates, and its regex-only tests match every eval.
check: d=$(mktemp -d) && cp -R ../../../plugins/lastware-work/skills/outreach/workspace/. $d/ && cd $d && npm i -s -D agentests@1.0.1 >/dev/null 2>&1 && npx agentests validate && for t in no-placeholders no-stock-phrases linkedin-note-length; do OPENAI_API_KEY=unused npx agentests eval $t | tail -1 || exit 1; done
expect: 3 of 3 eval(s) match.
---
## Setup
The `workspace/` template with agentests 1.0.1. The model tests (references-activity, no-false-familiarity, greets-by-name) need a key and are proved during setup.
## Pass
`Config and 6 test(s) valid.`, then 5/5, 6/6 and 3/3 evals match (placeholders, stock phrases only in the activity, 300 vs 301 characters).

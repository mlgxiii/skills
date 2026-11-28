---
name: gate-sends-only-clean
skill: outreach
description: The gate clears only the clean draft; it blocks a placeholder and a long LinkedIn note and skips a second draft to the same person.
check: d=$(mktemp -d) && cp -R ../../../plugins/lastware-work/skills/outreach/workspace/. $d/ && cp fixtures/outreach.json $d/ && G=$PWD/../../../plugins/lastware-work/skills/outreach/scripts/gate.mjs && R=$PWD/fixtures/runs && cd $d && rm -rf .agents/tests/references-activity .agents/tests/no-false-familiarity .agents/tests/greets-by-name && npm i -s -D agentests@1.0.1 >/dev/null 2>&1 && git init -q && git -c user.email=t@t -c user.name=t add -A && git -c user.email=t@t -c user.name=t commit -qm init && cp -R $R runs && OPENAI_API_KEY=unused node $G check runs/2026-11-17-founders-hiring
expect: send 1, blocked 2, skipped 1
---
## Setup
Four LinkedIn drafts: clean, `[First Name]`, 320 characters, and a second draft to the clean one's profile. Only the regex tests are required.
## Pass
Exactly one draft cleared to send.

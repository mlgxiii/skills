---
name: gate-refuses-unchecked
skill: outreach
description: Without brand tests the gate clears nothing, and it refuses to record a send that no check cleared.
check: d=$(mktemp -d) && cp -R ../../../plugins/lastware-work/skills/outreach/workspace/. $d/ && G=$PWD/../../../plugins/lastware-work/skills/outreach/scripts/gate.mjs && cp -R ../gate-sends-only-clean/fixtures/runs $d/ && cd $d && (node $G check runs/2026-11-17-founders-hiring; node $G sent runs/2026-11-17-founders-hiring/linkedin/jane.md) 2>&1; true
expect: Missing required tests: brand-voice, brand-messaging. Finish setup (reference/setup.md). Nothing will be sent.
---
## Setup
The shipped workspace before setup: no brand-voice or brand-messaging test.
## Pass
The check refuses with "Nothing will be sent", and `sent` records nothing.

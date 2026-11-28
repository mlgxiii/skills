---
name: groups-and-flags
skill: agentests-override-report
description: On a fixture overrides log, the report groups reasons, counts people and agents, flags the often-overridden Test for tuning and the never-overridden warn-mode Test as a candidate to block.
check: node ../../../plugins/agentests/skills/agentests-override-report/scripts/overrides.mjs report --repo fixtures/repo --now 2026-11-28T00:00:00Z
expect: often: no-sleep; block candidates: no-print
---
## Setup
Four Tests. `no-sleep` has 5 overrides (3 by a person, 2 by an agent; three reasons say the same thing in different words). `typed-params` has 1 and is in warn mode. `no-print` is in warn mode and was never overridden. `use-logger` blocks and was never overridden. One override names a Test that no longer exists, and one line is not JSON.
## Pass
`no-sleep` is flagged for tuning (4 of its 5 overrides fall in the last 90 days, the threshold is 3), its sleep-in-a-stub reasons form one group of 3, the agent overrides are flagged, `no-print` is the only block candidate, and the malformed line is counted.

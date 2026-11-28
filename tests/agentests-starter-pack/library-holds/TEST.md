---
name: library-holds
skill: agentests-starter-pack
description: Every Test in the library validates and holds keyless on its fail, near-miss pass and skip evals.
check: node ../../../plugins/agentests/skills/agentests-starter-pack/scripts/starter-pack.mjs prove --library
expect: All 12 Tests hold keyless.
---
## Setup
The skill's library/, copied to a temporary folder with decide and reason removed.
## Pass
12 Tests, every fail eval caught and every skip eval skipped.

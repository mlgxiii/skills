---
name: detect-add-prove
skill: agentests-starter-pack
description: On a small TypeScript and Python repo, detect finds both stacks, add copies the picked Tests, and they hold in the repository.
check: d=$(mktemp -d) && cp -R fixtures/app/. $d/ && (cd $d && git init -q) && node ../../../plugins/agentests/skills/agentests-starter-pack/scripts/starter-pack.mjs detect --repo $d | head -1 && node ../../../plugins/agentests/skills/agentests-starter-pack/scripts/starter-pack.mjs add no-console-log-in-src no-bare-except todo-needs-issue-link --repo $d && node ../../../plugins/agentests/skills/agentests-starter-pack/scripts/starter-pack.mjs prove --repo $d
expect: All 3 Tests hold keyless.
---
## Setup
package.json, src/pay.ts with a console.log, worker/jobs.py with a bare except. No agentests config.
## Pass
detect prints "Stacks: generic, javascript (2 files), python (1 file)", three Tests are copied, and prove holds 3 of 3.

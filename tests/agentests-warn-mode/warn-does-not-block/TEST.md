---
name: warn-does-not-block
skill: agentests-warn-mode
description: With the wrapper in the pre-commit hook, a commit with only a warn-mode finding goes through, a blocking finding stops the commit, and a promoted Test blocks.
check: d=$(mktemp -d) && sh fixtures/make.sh $d $PWD/fixtures $PWD/../../../plugins/agentests/skills/agentests-warn-mode/scripts/agentests-warn.mjs
expect: warn-only: committed, blocking: refused, promoted: refused,
---
## Setup
A git repo with the hook `agentests init` 1.0.1 writes, the TODO Test in warn mode and the console.log Test blocking.
## Pass
The TODO commit goes through, the console.log commit is refused, and after `promote` a FIXME commit is refused. The hook ends with `node .agents/agentests-warn.mjs run --staged`.

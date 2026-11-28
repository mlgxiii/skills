---
name: from-audit-to-hook
skill: agentests-import
description: Tests an audit proved are copied into the repository with a PROVENANCE.md naming the rule's file and line, they hold keyless, and the hook goes in.
check: d=$(mktemp -d) && cp -R fixtures/repo/. $d/ && (cd $d && git init -q) && node ../../../plugins/agentests/skills/agentests-import/scripts/import.mjs from $PWD/fixtures/audit-tests --repo $d && node ../../../plugins/agentests/skills/agentests-import/scripts/import.mjs provenance --repo $d && node ../../../plugins/agentests/skills/agentests-import/scripts/import.mjs prove --repo $d && node ../../../plugins/agentests/skills/agentests-import/scripts/import.mjs hook --repo $d
expect: Created .git/hooks/pre-commit.
---
## Setup
The extract fixture repo plus src/sync.py, and an audit's tests folder with one grep-only Test whose TEST.md names `AGENTS.md` but no line.
## Pass
from writes PROVENANCE.md with `AGENTS.md:7`, provenance checks it, prove holds 3/3, and init creates the config and the pre-commit hook.

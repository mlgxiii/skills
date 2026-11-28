---
name: workflow-parses
skill: agentests-ci
description: install writes a workflow that parses as YAML, with one secret per key the config names, and copies the annotation script next to it.
check: d=$(mktemp -d) && (cd $d && git init -q && printf 'decision:\\n  apiKeyEnv: OPENAI_API_KEY\\nreasoning:\\n  apiKeyEnv: ANTHROPIC_API_KEY\\n' > agentests.config.yaml) && node ../../../plugins/agentests/skills/agentests-ci/scripts/agentests-ci.mjs install --repo $d && grep -c 'secrets\.' $d/.github/workflows/agentests.yml && test -f $d/.github/scripts/agentests-ci.mjs
expect: Created .github/workflows/agentests.yml (parses as YAML: agentests, 4 steps).
---
## Setup
A git repo whose config names OPENAI_API_KEY and ANTHROPIC_API_KEY.
## Pass
The workflow parses, holds two secrets lines, and the script is copied.

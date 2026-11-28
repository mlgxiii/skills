---
name: extract-finds-rules
skill: agentests-import
description: extract finds every agent rules file (AGENTS.md and CLAUDE.md at any depth, .cursor/rules, copilot-instructions, GEMINI.md) and lists rule lines with file:line, leaving out code fences, front matter and node_modules.
check: d=$(mktemp -d) && cp -R fixtures/repo/. $d/ && (cd $d && git init -q && echo node_modules > .gitignore) && node ../../../plugins/agentests/skills/agentests-import/scripts/import.mjs extract --repo $d --out $d/rules.json && node -e "const d=require(process.argv[1]); console.log(d.candidates.map((c) => c.id).join(' '))" $d/rules.json
expect: .cursor/rules/style.mdc:5 .github/copilot-instructions.md:1 AGENTS.md:7 AGENTS.md:8 AGENTS.md:9 GEMINI.md:1 src/api/CLAUDE.md:3
---
## Setup
Five rules files, a rule-like line inside a code fence, front matter with "always", and an AGENTS.md under node_modules.
## Pass
Exactly the seven rule lines, with their file and line.

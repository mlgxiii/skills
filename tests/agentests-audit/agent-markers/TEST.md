---
name: agent-markers
skill: agentests-audit
description: The author check counts a PR as an agent's from a clear body marker or an agent co-author on its own commits, and records why, without counting a body that only names a tool or a Renovate co-author.
check: sh fixtures/run.sh
expect: types and reasons: ok
---
## Setup
`fixtures/prs.json` holds six PRs by people, with the bodies and commits GitHub would return. `classify`
reads them with `--agents acme-coder`: a Cursor body marker, "OpenAI Codex assisted", a body about the
cursor position that names Cursor and Claude, a commit co-authored by mastra-platform[bot], one by
renovate[bot], and one by acme-coder[bot].
## Pass
Cursor and Codex are agents by body marker, mastra-platform and acme-coder by commit co-author, the
other two are people, and the reason counts print: body marker (2), commit co-author (2).

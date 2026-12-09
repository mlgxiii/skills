# Skills

Agent skills my co-founder Saf and I build on our open-source packages.

Models are Einstein 90% of the time and Mr Bean the other 10%. Telling them the rules doesn't hold. Checking does, so every skill here checks its own work.

Start with the audit: ask your agent to *"audit this repo against our agent rules"*. It replays your last 50 merged PRs, shows which ones broke your own AGENTS.md and who wrote them. No API key, nothing changes in your repo.

More agentests skills land one a week.

## Skills

<!-- skills:start -->

### agentests · `/plugin install agentests@lastware`

Your coding agents follow your repo's own rules. Audit merged PRs, turn AGENTS.md into checks, keep them honest.

**Try it on your repo**

| Skill | |
| --- | --- |
| [agentests-audit](plugins/agentests/skills/agentests-audit/SKILL.md) | How many of your AGENTS.md rules nothing enforces, and how often agents break them. |

### Bref UI · `/plugin install bref-ui@lastware`

Svelte 5 interfaces with Bref UI, on brand and readable.

| Skill | |
| --- | --- |
| [bref-brand-theme](plugins/bref-ui/skills/bref-brand-theme/SKILL.md) | Your brand in Bref UI, every text readable in light and dark. |

### Lastware work · `/plugin install lastware-work@lastware`

Business work you can trust an agent with: every claim sourced, every message checked before it goes out.

| Skill | |
| --- | --- |
| [content-distribution](plugins/lastware-work/skills/content-distribution/SKILL.md) | Turn real work into evidence-backed content, then adapt it for every relevant channel. |
| [outreach](plugins/lastware-work/skills/outreach/SKILL.md) | Messages in your voice, sent only when they pass your checks. |

### Drafts · not installable yet

Written and checked, not yet run on real work.

| Skill | |
| --- | --- |
| [build-bref-interface](drafts/bref-ui/build-bref-interface/SKILL.md) | Dashboards and internal tools from real Bref UI components. |
| [howlegacy](drafts/lastware-work/howlegacy/SKILL.md) | How legacy a company is, scored from its own website. |
| [tenderreply](drafts/lastware-work/tenderreply/SKILL.md) | Tender answers from your own documents, every line sourced. |
| [whatchanged](drafts/lastware-work/whatchanged/SKILL.md) | Two versions of a contract in, the changes that matter out. |
| [whatdidwedecide](drafts/lastware-work/whatdidwedecide/SKILL.md) | Decisions, owners and open questions from a messy thread, quoted. |

<!-- skills:end -->

## Install

Claude Code:

```sh
/plugin marketplace add mlgxiii/skills
/plugin install agentests@lastware
```

Same for `bref-ui@lastware` and `lastware-work@lastware`.

Codex, Cursor or any agent that reads `SKILL.md`: copy the skill folder.

```sh
git clone --depth 1 https://github.com/mlgxiii/skills.git /tmp/skills
cp -R /tmp/skills/plugins/agentests/skills/agentests-audit .claude/skills/
```

Each skill works on its own, on any repo.

## Contributing

- agentests skills follow [CONVENTIONS.md](plugins/agentests/CONVENTIONS.md).
- `npm test` runs every skill's checks, no API key needed.
- A new skill gets one line in `summaries.json`. `npm run readme` rebuilds the tables, and `npm run check` fails when they're out of date.
- A draft ships once it has run on real work.

Built on [agentests](https://github.com/feuersteiner/agentests) and [Bref UI](https://github.com/feuersteiner/bref-ui). MIT.

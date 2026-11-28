# Skills

Agent skills built on [Lastware](https://github.com/feuersteiner)'s open-source packages. Every skill
checks its own work.

Models are brilliant most of the time and confidently wrong the rest. Tell one "keep text readable"
or "type every test parameter" and it agrees, then doesn't. Run a check and hand it the failures, and
it fixes them. Every skill here works that way, and the checks behind each one run in CI.

## Install

In Claude Code, add the marketplace once, then install the plugin for the package you use:

```sh
/plugin marketplace add mlgxiii/skills
/plugin install agentests@lastware
/plugin install bref-ui@lastware
/plugin install lastware-work@lastware
```

Any other agent that reads `SKILL.md` files (Codex, Cursor and others): a skill is a folder. Copy
the one you want to where your agent looks for skills:

```sh
git clone --depth 1 https://github.com/mlgxiii/skills.git /tmp/skills
cp -R /tmp/skills/plugins/agentests/skills/agentests-audit .claude/skills/
```

Every skill works on its own: install one, and it does its job on any repository. When another skill
has left something useful behind (an audit, a log of false alarms), it uses it.

## Start here

- **You use coding agents and have an AGENTS.md or CLAUDE.md:** ask *"Audit this repo against our
  agent rules"* (agentests-audit). It replays your last 50 merged PRs and shows which ones broke your
  own rules, and whether an agent wrote them. Read-only, no API key.
- **You build with Bref UI:** ask *"Make this app match our brand: https://our-site.example"*
  (bref-brand-theme).
- **You do outreach:** ask *"Reach out to founders who posted about hiring this week"* (outreach).

## Skills

<!-- skills:start -->

### agentests · `/plugin install agentests@lastware`

Hold coding agents to your repo's own rules with agentests.

**Discover: see what it would catch, before installing anything**

| Skill | What it does | Checked by |
| --- | --- | --- |
| [agentests-audit](plugins/agentests/skills/agentests-audit/SKILL.md) | Audit a repository against its own agent rules. | fixture-replay |
| [agentests-agent-scorecard](plugins/agentests/skills/agentests-agent-scorecard/SKILL.md) | Score each author of recently merged PRs, coding agents and people, against the repository's own rules - PRs merged, PRs with violations, violations per 10 PRs, the rules each breaks most - plus an agents vs humans summary. | from-audit, no-audit, own-replay |

**Set up: rules become checks**

| Skill | What it does | Checked by |
| --- | --- | --- |
| [agentests-add-rule](plugins/agentests/skills/agentests-add-rule/SKILL.md) |  | — |

**Every day: the moments you come back**

| Skill | What it does | Checked by |
| --- | --- | --- |
| [agentests-blocked](plugins/agentests/skills/agentests-blocked/SKILL.md) |  | blocks-and-records |

**Beyond code: company rules for any agent**

| Skill | What it does | Checked by |
| --- | --- | --- |
| [agentests-policy](plugins/agentests/skills/agentests-policy/SKILL.md) |  | — |

### Bref UI · `/plugin install bref-ui@lastware`

Build Svelte 5 interfaces with Bref UI, on brand and readable.

| Skill | What it does | Checked by |
| --- | --- | --- |
| [bref-brand-theme](plugins/bref-ui/skills/bref-brand-theme/SKILL.md) | Make a Bref UI (Svelte 5) app look like a brand by turning its colors and fonts, taken from a website, logo, screenshot, brand guide or hex codes, into a Bref Theme palette and font setup. | contrast-meets-aa, dark-mode-is-checked, extract-reads-dark-mode, fix-reaches-aa, palette-is-valid |

### Lastware work · `/plugin install lastware-work@lastware`

Business work with every claim sourced and every message checked.

| Skill | What it does | Checked by |
| --- | --- | --- |
| [outreach](plugins/lastware-work/skills/outreach/SKILL.md) | Find people on LinkedIn, Reddit or another social network by what they recently posted or did, write each one a connection message in the user's own voice and company messaging, check every message with agentests, and send the ones that pass. | gate-refuses-unchecked, gate-sends-only-clean, outreach-evals-match |

### Drafts · not installable yet

Written, with checks, but not yet run on real work. They move into a plugin once they have been.

| Skill | What it does | Checked by |
| --- | --- | --- |
| [agent-test-writer](drafts/agentests/agent-test-writer/SKILL.md) | Turn a project rule your coding agent keeps breaking (from CLAUDE.md, AGENTS.md, a review comment, or a correction) into an agent test, a TEST.md plus test.yaml under .agents/tests/, prove it fails on a violation and passes on compliant code, then check the repository against it. | compliant-files-pass, evals-catch-bad-globs, run-reports-file-and-line |
| [build-bref-interface](drafts/bref-ui/build-bref-interface/SKILL.md) | Build or extend a Svelte 5 / SvelteKit interface (dashboard, admin panel, settings page, internal tool) with the Bref UI component library, using only the components and props it actually ships, and verify the result with svelte-check, a production build and a screenshot. | — |
| [howlegacy](drafts/lastware-work/howlegacy/SKILL.md) | Score how "legacy" a company is (0–100) from its public website, using six signals of software built for another era, each backed by a quote from the site. | quotes-are-real, same-input-same-answer, score-is-arithmetic |
| [tenderreply](drafts/lastware-work/tenderreply/SKILL.md) | Answer a tender, RFP or bid questionnaire from a company's own documents, with every line sourced. | gaps-not-claims, no-invented-numbers, quotes-are-real |
| [whatchanged](drafts/lastware-work/whatchanged/SKILL.md) | Compare two versions of a contract, terms of service, privacy policy or regulation and explain every change that matters, side by side, with the exact words before and after. | no-invented-change, no-silent-change, quotes-are-real, watchlist-valid |
| [whatdidwedecide](drafts/lastware-work/whatdidwedecide/SKILL.md) | Turn a meeting transcript, Slack thread or WhatsApp group into decisions, owners, next steps and open questions, each linked to the exact words it came from. | quotes-are-real |

<!-- skills:end -->

## The packages

| Package | What it is |
| --- | --- |
| [agentests](https://github.com/feuersteiner/agentests) | Plain-language rules compiled into checks, proved on your own evals, run on every commit. |
| [Bref UI](https://github.com/feuersteiner/bref-ui) | A Svelte 5 component library. |

## Repository layout

```text
.claude-plugin/marketplace.json   the marketplace: one plugin per package
plugins/<plugin>/                 shipped skills, installable
  .claude-plugin/plugin.json
  skills/<skill>/SKILL.md
drafts/<plugin>/<skill>/          written and checked, not yet run on real work
tests/<skill>/<case>/TEST.md      the checks behind each skill (npm test)
scripts/                          repo checks, the test runner, README tables
```

## Contributing

- agentests skills follow [plugins/agentests/CONVENTIONS.md](plugins/agentests/CONVENTIONS.md).
- `npm test` runs every skill's checks; none needs an API key.
- `npm run check` fails when a skill is missing a piece, a plugin isn't in the marketplace, or the
  tables above are out of date. `npm run readme` rebuilds them from the skill folders.
- A skill moves from `drafts/` into a plugin once it has been run on real work, with the result
  noted at the end of its `SKILL.md`.

MIT.

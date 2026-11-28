# Conventions for agentests skills

Every skill in `plugins/agentests/skills/` follows these. `agentests-audit` is the reference: read its
`SKILL.md` and `scripts/audit.mjs` before writing a new one.

## Layout

```
plugins/agentests/skills/<name>/
  SKILL.md            frontmatter name = folder name
  scripts/*.mjs       only when the agent can't do the step reliably by hand
  assets/, examples/  optional
tests/<name>/<case>/
  TEST.md             name, skill, description, check (+ expect), as in tests/outreach/
  fixtures/
```

## SKILL.md

- Frontmatter: `name`, and a `description` that says what it does and when to use it, with two or
  three phrases a user would actually say. One paragraph, under 500 characters.
- Body: a one-line purpose, then **numbered steps** the agent follows. Plain words, short sentences,
  no hype, no "simply", no emoji. Commands in code blocks. Say what each step produces.
- Say what the skill never does (see Safety) near the top.
- Add one line to `summaries.json` at the repo root for the README: what it does for the user, in
  under 15 words, plain and direct, no em dashes. The frontmatter description is for agents; this
  line is for people.
- When agentests 1.0.1 lacks a feature the skill needs, implement it in the skill's script and say
  so in one line: "Until agentests does X itself, `scripts/y.mjs` does it."

## Voice

Every SKILL.md is written in the founder's voice (Marie, /Users/mariegerard/Documents/ceo-os/company/voice/founder.md):

- Open with one or two lines on what the skill does for the user, said plainly. Then the steps.
- Short, direct sentences. One idea per step. Cut what the agent doesn't need: version history,
  planned features, background, repeated warnings.
- No filler openers ("So,", "Then", "Basically", "Simply", "Note that"). Each sentence stands on its own.
- No set-up contrasts ("X is the easy part, the hard part is Y"). State the point.
- No hype, no em dashes (use a colon, comma or full stop), no emoji.
- "Essentially" is hers, for summing up what something comes down to. Use it once at most.
- Aim for under 120 lines. Move long reference material (schemas, edge cases) to a `reference.md`
  next to SKILL.md and point to it.

## agentests 1.0.1, the facts to build on

- CLI: `init`, `compile [id]` (prints a prompt; calls no model), `validate [id]`, `list`, `eval [id]`,
  `run [id]` with `--changed`, `--staged`, `--base <ref>`. Run as `npx agentests <cmd>`.
- A Test is `.agents/tests/<id>/` with `TEST.md` (the rule in prose), `test.yaml`, and `evals/<case>/`
  (`eval.yaml` with `expect: fail|pass|skip`, plus files at their real paths).
- `test.yaml`: `version: 1`, `id`, `title`, `description`, `select` (`glob`, `grep`, `decide`; at
  least one), `assert` (list of `id`, `description`, `error`, plus `grep` / `decide` / `reason`).
  `grep` and `glob` run locally; `decide` asks the decision model a yes/no question; `reason` the
  reasoning model. Strings or lists of strings. Unknown keys are rejected (strict schema).
- A finding prints as `<path>  <test>/<assertion>  <error>` (two or more spaces between fields).
  Exit codes: 0 clean, 1 findings or eval mismatch, 2 setup error.
- `run` and `eval` require the key variables the config names **even when no model stage runs**.
  Only presence is checked: for grep-only work set `OPENAI_API_KEY=agentests-keyless` (and
  `ANTHROPIC_API_KEY`) in the child process env. Never write a placeholder into the user's `.env`.
- `run` judges whole files, not only changed lines. To count only what a change added, compare grep
  matches before and after (see `audit.mjs`: `addedMatches`, the new vs pre-existing split).
- Library: `import { Agentests, loadConfig, parseTest, validateTest, parseEval } from 'agentests'`.
- A local install for development: `/Users/mariegerard/Documents/ceo-os/node_modules/agentests`
  (1.0.1). In a skill, find the user's install (`node_modules/agentests`) or install into a temp
  tools folder outside their repo, as `audit.mjs setup` does.

## Shared files between skills

Several skills read what others write. Use exactly these:

- `.agents/overrides.jsonl`: one JSON object per line,
  `{"at": ISO, "test": id, "assertion": id, "path": file, "reason": text, "by": "human|agent", "commit": sha?}`.
  Written by agentests-blocked, read by agentests-override-report and agentests-tune.
- `.agents/warn.json`: `{"warn": ["test-id", ...], "since": {"test-id": ISO}}`. Tests listed here
  report but don't block. Written by agentests-warn-mode, honoured by its hook wrapper and by
  agentests-ci.
- `.agents/tests/<id>/PROVENANCE.md` (optional): where the rule came from (file, line, review
  comment, incident). Written by import / add-rule / review-mining, read by explain-rule.
- **Every skill works on its own.** A user may install one skill and nothing else, on any repo. A
  skill may read another skill's output when it exists (an audit's candidates.json, the overrides
  log), but must do its own job without it. Never import or call scripts from another skill's
  folder: copy the few functions you need (from audit.mjs, for example) into your own scripts.

## Safety

- Read-only by default. A skill changes the user's repository (adds Tests, a hook, a workflow, edits
  AGENTS.md) only when that is the skill's job **and** the user asked for it in this conversation.
  Application code is changed only by agentests-blocked's fix step, and only when the user asks.
- Never push, never comment on PRs or issues, never post anywhere. A skill that drafts a comment
  (pr-review) prints it or writes it to a file for the user to post.
- Never print, copy or commit keys. Model runs read keys from the user's `.env` via
  `node --env-file=...` in the child process only.
- Never weaken a Test to make something pass. If a Test is wrong, say so and propose the change.

## Scripts

- Node 22+, ES modules, no dependencies beyond agentests and Node built-ins. YAML: write JSON (YAML
  is a superset), read with agentests' `parseTest` / `parseEval` or `yaml` from agentests' own
  `node_modules`.
- Style (agentests repo lint): tabs, single quotes, `const f = () => {}` instead of `function`
  declarations, no braces around single-statement `if`/`for` bodies, semicolons.
- One entry script per skill with subcommands, a usage line, exit 0/1/2 like agentests.

## Done means tested

A skill is done when it has been **run for real** at least once and has at least one automated case
in `tests/<name>/` that `node scripts/test.mjs` runs without model keys.

- Real runs: a fixture repo you build under `tests/<name>/<case>/fixtures/` (preferred: the skill
  must not depend on any particular repo), or optionally the Prefect clone at
  `/private/tmp/claude-501/-Users-mariegerard-Documents-ceo-os/a79c64e8-1649-492e-863b-f46394015095/scratchpad/prefect-audit-test`
  (read-only: use your own git worktree or output folder, never change its checkout). The Prefect
  Tests are in `/Users/mariegerard/Documents/ceo-os/benchmarks/prefect-agentests-jev/tests/` and a
  finished audit, with judged candidates, is in `.../scratchpad/audit-prefect/`.
- Record the result in the skill's SKILL.md as a short "Tested" note at the end: what it was run on,
  what came out, one or two numbers.

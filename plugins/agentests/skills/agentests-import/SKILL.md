---
name: agentests-import
description: Turn every checkable rule in a repository's agent rules files (AGENTS.md, CLAUDE.md, .cursor/rules, copilot-instructions, GEMINI.md) into agentests Tests with evals, each traced to its file and line, prove them, and install the pre-commit hook. Use when the user says "import our AGENTS.md rules", "turn CLAUDE.md into checks" or "enforce our agent rules on every commit".
---

# agentests import

Every rule your agent files state, and that code can show, becomes a Test that runs on each commit.
Each Test says which file and line its rule came from.

**What it changes.** It writes `.agents/tests/`, `agentests.config.yaml` and the pre-commit hook, in
the repository the user pointed at and only because they asked. It never changes application code,
never commits, pushes or posts.

`SCRIPT` means `node <this skill's folder>/scripts/import.mjs --repo <repository root>`. Node 22,
no API key.

## 1. Extract the candidate rules

```sh
SCRIPT extract --out <scratch>/rules.json
```

It reads `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` at any depth, `.cursor/rules/`, `.cursorrules`,
`.windsurfrules` and `.github/copilot-instructions.md`. It lists each line with a rule word (must,
never, always, do not, prefer...) or a bullet under a rules heading, with `file:line`. Code fences
and front matter are left out.

## 2. Reuse an audit (optional)

When the user ran agentests-audit, its Tests are already proved:

```sh
SCRIPT from <audit out>/tests
```

It copies each Test that isn't in `.agents/tests/` yet, and writes `PROVENANCE.md` with its best
guess for the source line. Check each guess and correct it by hand.

## 3. Pick the checkable rules

Go through `rules.json`. Keep a rule when the code a commit adds can show a violation, and two
reviewers would agree on it. Leave out process rules ("run the tests first", "ask before large
changes") and rules the linter already enforces. Tell the user what you kept and what you left out,
in a short list with `file:line`.

## 4. Compile each rule

```sh
npx agentests compile <id>
```

Follow its prompt. For each Test:

- Quote the rule and its exceptions in `TEST.md`.
- Write `PROVENANCE.md` with `Source: \`<file>:<line>\`` and the rule's words.
- Give every assertion a `grep`, so the Test also runs keyless.
- Write a `fail` eval, a near-miss `pass` eval and a `skip` eval.

## 5. Check provenance and prove

```sh
SCRIPT provenance
SCRIPT prove
```

`provenance` checks every Test names a `file:line` that exists. `prove` validates and runs the evals
keyless: each `fail` eval must fail and each `skip` eval must skip. Fix and rerun until both pass.

## 6. Install the hook

```sh
SCRIPT hook
```

It runs `agentests init`: the config, `.agents/tests/` and a pre-commit hook running
`npx agentests run --staged`. It never overwrites; when a hook exists, it prints the line to add.
Tell the user to set the key it names in `.env`, and to add agentests as a dev dependency
(`npm install -D agentests`) so the hook doesn't download it.

## 7. Report

The number of rules found, kept and compiled, each Test with its source line, the eval results, and
what the hook does. List the rules you left out and why.

## Tested

- `tests/agentests-import/`: a fixture with five kinds of rules files gives exactly its seven rule
  lines; `from` on an audit's Test writes `AGENTS.md:7` as the source, proves 3/3, and the hook is
  created.
- Prefect, on its own worktree: 43 rules files, 428 candidate lines. `from` on the Prefect audit
  copied 7 Tests, all 7 hold keyless; 5 of the 7 source guesses were right and 2 needed a fix by
  hand (one rule no longer exists at HEAD). The hook step was not run there: a worktree shares the
  clone's hooks.

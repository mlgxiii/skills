# Setup

Once per user. At the end, the workspace has the brand tests, proved on the user's own messages,
and `gate.mjs check` will clear drafts.

## 1. Workspace

Ask where it should live (default `~/outreach`). Then, with Node 22+:

```sh
mkdir -p <workspace> && cp -R <skill-dir>/workspace/. <workspace>/ && cd <workspace>
git init -q && npm init -y >/dev/null && npm install --save-dev agentests@1.0.1
git add -A && git commit -qm "outreach workspace"
```

Don't run `npx agentests init`: the workspace ships its own config, and init's pre-commit hook
would block committing a run that holds blocked drafts.

Ask the user to put their key in `<workspace>/.env` themselves (`OPENAI_API_KEY=...`). Don't ask
them to paste it into the chat. Then prove the shipped tests:

```sh
npx agentests validate
npx agentests eval
```

Every eval must match. If one doesn't, report it; don't edit the test to make it match.

## 2. Learn the voice from sent LinkedIn messages

Load the Claude in Chrome skill. In a new tab open `https://www.linkedin.com/messaging/`.

- Open 15–25 recent conversations where the user wrote first or wrote more than a line.
- Copy **only the user's own messages**, never the other person's, into `voice/samples/NN.md`, one
  per message, with the date. Skip anything personal (family, health, money) or confidential.
- Also read the user's LinkedIn headline and About section, and ask for their other voice sources:
  a deck, the READMEs of their public repos, their website. Extract a deck's text with
  `python3 -I` and `zipfile` (.pptx) or the pdf skill. Ask what must **never** appear in outreach
  (often the company name, fundraising or pricing) and write it into the profile.

Write `voice/profile.md` with these sections, each backed by quotes from the samples:

- **Openers**: how they start a first message.
- **Shape**: typical length, sentences per message, line breaks, sign-off.
- **Register**: formality, humor, emoji, exclamation marks, first-name use.
- **Words they use / never use.**
- **The company in their words**: one-liner, the problem, who it's for, proof points they cite, what
  it is not. Only what they actually say.
- **The ask**: how they close (a question, a call, a link), and how hard they push.

**Show the profile to the user and wait for their corrections.** This is the one approval setup
needs. Commit `voice/` after they confirm.

## 3. Write and compile the brand tests

Write two `TEST.md` files from the confirmed profile, in plain words, each scoped to
"the message after the `---` line in outreach drafts (`runs/**/*.md`)":

- `.agents/tests/brand-voice/TEST.md`: register, shape, openers, banned words. Example:

  ```markdown
  # Brand voice

  The message after the `---` line in an outreach draft (`runs/**/*.md`) sounds like the sender:
  first name, no exclamation marks, two to three short sentences, ends on one plain question.
  It never uses "excited", "thrilled" or emoji.
  ```

- `.agents/tests/brand-messaging/TEST.md`: how the company is described when it is mentioned,
  what it never claims (numbers, customers or guarantees not in the profile), and that a first
  message doesn't pitch harder than the profile's ask.

For each id, run `npx agentests compile <id>` and follow the prompt it prints. It splits the rule
into narrow `decide` questions behind `grep` checks. Keep `select: { glob: 'runs/**/*.md' }`.

Evals: in `.agents/tests/<id>/evals/<name>/`, put an `eval.yaml` (`expect: pass|fail|skip`) and a
draft at `runs/2026-01-01-eval/linkedin/lead.md` in the draft format.

- **pass**: 3+ of the user's real samples, wrapped as drafts (invent a matching `activity:` line).
- **fail**: 3+ rewrites of those samples that break one rule each (wrong register, hype, invented
  claim, hard pitch). Near misses are the useful ones.
- **skip**: a file outside `runs/`.

`grep` regexes are compiled without the `u` flag: `\p{Lu}` silently matches nothing useful. Use
explicit ranges like `[A-ZÀ-Ý]` for accented capitals.

Loop on `npx agentests validate <id>` and `npx agentests eval <id>` until every eval matches. Fix
the test, not the labels. Then run `npx agentests eval` once for all tests, and commit.

## 4. Dry run

Do one run as a dry run (workflow steps 1–5, then show the drafts). Send nothing. Ask the user if
the drafts sound like them. If not, update `voice/profile.md` and the brand tests (with new evals
from their feedback), and re-run the evals. Auto-send starts on the next run.

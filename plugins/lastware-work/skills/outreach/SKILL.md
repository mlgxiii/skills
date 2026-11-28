---
name: outreach
description: Find people on LinkedIn, Reddit or another social network by what they recently posted or did, write each one a connection message in the user's own voice and company messaging, check every message with agentests, and send the ones that pass. Use when the user asks to reach out to, connect with, or message leads, e.g. "reach out to founders who posted about hiring this week", "find 10 QA leads on Reddit and connect", "/outreach agency owners talking about AI agents".
---

# Outreach

Each run: the user names a **reach**: who to contact and why now. You find people whose recent
activity fits, write one message per person, and send only what passes the workspace's agentests
tests. A message that fails a test is rewritten or held back, never sent.

The tests are the brand guard. `brand-voice` and `brand-messaging` are learned from the user's own
sent messages during setup. The generic ones ship with this skill: no placeholders, no stock phrases,
no false familiarity, it greets the lead by their own name, it references their activity, and
LinkedIn notes are ≤300 characters.

## The workspace

All state lives in one git repository, the **workspace** (default `~/outreach`), made from this
skill's `workspace/` folder:

```text
outreach.json            autoSend, daily caps per platform, required tests
agentests.config.yaml    models; the key is in .env (never committed)
.agents/tests/           the tests every draft must pass
voice/                   the user's sent-message samples and voice profile (setup)
runs/<date>-<reach>/<platform>/<lead>.md   one draft per lead
sent.jsonl               every message sent: who, when, which draft
```

Find it by looking for `outreach.json` (ask the user if you can't). **If there is none, or
`.agents/tests/brand-voice` or `brand-messaging` is missing, do setup first:
[reference/setup.md](reference/setup.md).** Setup is the only time you must stop for the user: they
confirm their voice profile once.

Run every command from the workspace root. `<skill-dir>` is this skill's folder.

## Draft format

One file per lead. The header stays one line per field; the message is everything after `---`.

```text
platform: linkedin
to: Jane Doe
profile: https://www.linkedin.com/in/jane-doe
reach: founders hiring their first engineer
activity_date: 2026-11-14
activity_url: https://www.linkedin.com/feed/update/urn:li:activity:...
activity: "Four months and 60 interviews later, we finally hired our first engineer."
---
Hi Jane, 60 interviews for one hire is brutal...
```

`platform` is `linkedin`, `reddit`, `x`, or the lowercase name of another network. Reddit drafts add
`subject:` to the header. `profile` is the lead's canonical profile URL: it is how the gate knows
someone was already contacted. `activity` is a short verbatim quote (one line, ≤ 250 characters).

## Workflow

1. **Read the reach.** From the user's words get: audience, the activity signal, platforms (default
   LinkedIn), how many (default 10), and whether this is a **dry run** ("dry run", "just draft",
   "don't send"). State it back in one line and go on; ask only if the audience is missing.
2. **Load the voice.** Read `voice/profile.md` and every `.agents/tests/*/TEST.md`. These are the
   rules your drafts will be tested against.
3. **Find leads.** Follow [reference/platforms.md](reference/platforms.md) for each platform, using
   Claude in Chrome (load its skill first). Keep a lead only if:
   - their activity is from the last 14 days and fits the reach,
   - they match the audience (check headline/bio, not just the post),
   - their `profile` is not in `sent.jsonl` and you have no existing conversation with them.
   Stop at the requested count. Fewer real leads beats padding with weak ones.
4. **Write drafts** to `runs/<YYYY-MM-DD>-<reach-slug>/<platform>/<lead-slug>.md`, a new run folder
   each time. Write as the user, per `voice/profile.md`: open on their activity, one clear ask,
   platform length (LinkedIn note ≤ 300 characters). Never invent facts about the lead or claims
   about the company that aren't in the profile.
5. **Gate.** `node <skill-dir>/scripts/gate.mjs check runs/<run>`. It runs
   `npx agentests run --changed` and writes `runs/<run>/gate.json`: `send`, `blocked` (with each
   finding), `skipped` (already contacted, daily cap). For each blocked draft, rewrite it to fix
   every finding and run the check again. Up to 2 rewrites per draft; after that, leave it blocked.
   If the gate exits 2 (setup error, missing key), stop and report it: nothing is cleared.
6. **Send.**
   - `autoSend: true` in `outreach.json` and not a dry run: send every draft in `gate.json`'s
     `send` list. Paste exactly what `node <skill-dir>/scripts/gate.mjs message <draft>` prints, send
     it (see platforms.md), then immediately `node <skill-dir>/scripts/gate.mjs sent <draft>`. Wait
     45–120 seconds, varied, between sends.
   - Dry run or `autoSend: false`: show the cleared drafts and send only those the user approves,
     the same way.
   - **Stop all sending** at any warning, CAPTCHA, invitation limit, "unusual activity" notice,
     login prompt, or UI you don't recognize. Report where you stopped.
7. **Record.** `git add runs sent.jsonl && git commit -m "outreach: <run>"`.
8. **Report** a table: lead, platform, the activity you used, status (sent / blocked: finding /
   skipped: reason / not sent: why). Then totals, and the blocked drafts' text so the user can fix
   and send them by hand.

## Rules

- Send only drafts in the latest `gate.json` `send` list, with `gate.mjs sent` succeeding after each.
  If you change a draft, check again: `sent` refuses a draft that changed after the check.
- Never edit, weaken or delete a test, an eval or `requiredTests` to get a draft through. If a test
  looks wrong, say so in the report and let the user decide.
- Never contact anyone in `sent.jsonl` again, and never send follow-ups unless the user asks.
- Never raise `dailyCap` yourself. The defaults (LinkedIn 15, Reddit 5, X 10, others 5 per 24 h) keep
  the user's accounts under platform limits.
- Lead data stays in the workspace. Don't paste it into other services.
- Automated messaging is against LinkedIn's and Reddit's terms and can get accounts restricted. The
  user chose auto-send; keep the pace human and the caps low, and tell them if a platform pushes back.

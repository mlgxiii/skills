---
name: content-distribution
description: Turn a real Lastware build, experiment, observation or release into evidence-backed public content and a platform-specific distribution plan. Use when drafting or distributing LinkedIn, X, Reddit, Discord, blog, video or GitHub content.
---

# Content distribution

Turn real work into useful public communication, then distribute it where the relevant audience already is. This skill is for public content; use `outreach` for one-to-one messages.

## Non-negotiable rule: evidence before narrative

Write only from work the user actually built, ran, measured, observed, documented, or heard directly. Do not invent first-hand experience, customer usage, deployment, results, metrics, conversations, community sentiment or product capabilities.

Before drafting, make a small claim ledger. For a quick post, 2–5 material claims are usually enough. Every factual claim in the draft must map to a verified evidence item. The deterministic checker validates the ledger's structure and traceability; it cannot prove that the ledger captures every claim or that a source is truthful. The author must review that mapping.

Classify claims as:

- `observed`: directly visible in code, output, a recording or another source.
- `measured`: a result with its denominator, sample size and scope.
- `external-feedback`: something a named person or community actually said; preserve the distinction between a direct quote and a paraphrase.
- `hypothesis`: an interpretation or direction being explored; label it as such.
- `planned`: work intended but not yet completed.

If a factual claim has no verified source, remove it or frame it explicitly as a hypothesis or plan. Never upgrade a hypothesis into a result.

## Attribute experiments precisely

Keep experiments separate. Record the exact model/provider, dataset or fixture set, run date, sample size, output and limitations for each run. Never merge findings from different runs into one benchmark.

Examples of correct attribution:
- If a terminal transcript identifies `openai / gpt-6-luna`, attribute that run to OpenAI / GPT-6 Luna.
- Mention Jev only when the cited evidence is from a Jev run. A separate Jev experiment does not mean the current demo used Jev.
- A conversation with Javier about ZeroPoint supports a statement about that conversation or a research direction. It does not prove ZeroPoint was implemented, adapted or benchmarked.
- Do not claim latency or cost advantages unless the relevant experiment measured them.

For measured claims, always include the denominator and scope. Say “four labeled decision points across two controlled scenarios,” not “the system is 100% accurate.” Include limitations near the result, not buried later.

## Founder voice and Lastware positioning

- When writing from Marie's personal experience, use first person singular: “I ran”, “I observed”, “I tested”. Use “we” only when the evidence describes work done by the team.
- Lead with the problem, the observed result or what Lastware is building. Do not open a post with “Agentests”; introduce Agentests later as one component of Lastware when useful.
- Do not present Agentests as the whole Lastware product.
- Keep the voice direct, specific and builder-led. Avoid generic AI hype, inflated claims and marketing filler.
- Never say “I built”, “I deployed”, “customers use” or “we measured” unless the evidence supports that exact claim.

## Build a distribution pack for every content asset

Do not stop after drafting the original post. Identify the audiences who would care and prepare adapted versions for relevant channels. Distribution is not copy-pasting the same post everywhere.

For each asset, produce:

1. **Core finding:** one sentence describing what happened, grounded in the evidence.
2. **Claim ledger:** each material factual claim, its classification and evidence IDs.
3. **Channel matrix:** platform/community, audience, distinct angle, draft, link policy and status.
4. **Publishing sequence:** sensible timing; avoid simultaneous cross-posting when communities or rules call for different treatment.
5. **Follow-up:** likely technical replies, evidence to share, and what feedback to record.

Consider LinkedIn, X, relevant Reddit communities, Discord, GitHub documentation and video/blog channels. Use only channels that genuinely fit the asset; “everywhere” means every relevant destination, not indiscriminate posting.

### Platform adaptation

- **LinkedIn:** founder perspective and what was learned; use first person when describing Marie's own work.
- **X:** one clear observation or result, compact enough to stand alone; use a thread only when the evidence needs explanation.
- **Reddit:** choose communities by topic fit. Before drafting, inspect the current rules, pinned/promotional threads and recent discussions. Record the actual rules URL and at least one recent thread that informs the community angle. Adapt the post to the community's technical interests and self-promotion policy. Include the repository link only where permitted; otherwise use the permitted comment/showcase thread or omit it. Never invent member counts, activity, rules or community sentiment.
- **Discord:** identify the specific server and channel, read its norms, and contribute context rather than dropping a generic announcement.
- **GitHub/blog/video:** provide reproducible details, source material and limitations.

If current community rules or recent discussion cannot be checked, say so and do not claim the post is compliant or “fits the vibe”.

## Workflow

1. **Find the source material.** Inspect the actual code, terminal output, benchmark, PR, recording, notes or conversation. Ask for the missing source rather than guessing.
2. **Build the claim ledger.** Use [reference/evidence-ledger.md](reference/evidence-ledger.md). Keep source references precise and preserve model/provider attribution.
3. **Write the master narrative.** Start from the user's actual observation. Separate facts, interpretation, hypothesis and plans.
4. **Adapt by channel.** Research community rules and current discussion before writing a Reddit version. Each adaptation needs a distinct audience angle.
5. **Run the check.** Save a content manifest as JSON and run:
   `node <skill-dir>/scripts/check-evidence.mjs <manifest.json>`
   Fix every structural finding. Then manually review every factual sentence against its source.
6. **Show the complete distribution pack.** Present drafts, target communities, source URLs, link policy and suggested publishing order. Do not publish, send or schedule anything without the user's explicit approval.
7. **Record outcomes.** After the user publishes, record canonical URLs, date, channel, views/reach where available, meaningful replies, qualified conversations and lessons. Do not infer metrics that are not visible.

## Stop conditions

- No source for a factual claim: remove it or label it as a hypothesis/plan.
- Provider or experiment attribution is ambiguous: stop and resolve it before drafting.
- Reddit rules or current community context are unavailable: do not claim a rules check; hold the Reddit adaptation.
- A draft begins with Agentests: rewrite it to lead with Lastware, the problem or the observed finding.
- A metric lacks a denominator, sample size or scope: do not publish it as a result.
- The user has not approved publication: draft only.

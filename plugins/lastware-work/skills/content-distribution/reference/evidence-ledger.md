# Evidence ledger for public content

Use one JSON manifest per content asset. Keep it small for a short post; include every material factual claim, not every sentence of opinion.

## Claim classifications

| Classification | Meaning | Required treatment |
|---|---|---|
| `observed` | Directly visible in source material | Cite a verified source |
| `measured` | A result from a defined run or dataset | Cite the run and include sample size / denominator |
| `external-feedback` | A named person or community said something | Cite the direct conversation, message or meeting notes; distinguish quote from paraphrase |
| `hypothesis` | An interpretation or research direction | Label as exploration, possibility or question |
| `planned` | Work not yet completed | Label as planned or intended |

## Evidence records

Each evidence record has:
- `id`: stable identifier referenced by claims.
- `kind`: one of `experiment-output`, `benchmark`, `dataset`, `metric-report`, `source-code`, `official-source`, `direct-conversation`, `message`, `meeting-notes`, `user-confirmation` or `other`.
- `source`: exact path, URL, transcript name or note reference. Avoid vague values such as “memory”.
- `verified`: true only after the source has been inspected.
- `provider`: exact model/provider when the evidence concerns a model run.
- `sample_size`: number of labeled cases/decision points when applicable.

## Manifest example

```json
{
  "schema_version": 1,
  "claim_coverage_reviewed": true,
  "evidence": [
    {
      "id": "decision-lab-run",
      "kind": "experiment-output",
      "source": "experiments/decision-lab terminal transcript, 2026-12-09",
      "verified": true,
      "provider": "openai/gpt-6-luna",
      "sample_size": 4
    },
    {
      "id": "javier-zeropoint-conversation",
      "kind": "direct-conversation",
      "source": "Conversation notes with Javier about ZeroPoint, 2026-12-09",
      "verified": true
    }
  ],
  "claims": [
    {
      "id": "recorded-provider",
      "text": "The recorded demo used OpenAI / GPT-6 Luna.",
      "classification": "observed",
      "evidence_ids": ["decision-lab-run"],
      "provider": "openai/gpt-6-luna"
    },
    {
      "id": "decision-result",
      "text": "Binary was correct on 1/4 and ternary on 4/4 labeled decision points.",
      "classification": "measured",
      "evidence_ids": ["decision-lab-run"],
      "provider": "openai/gpt-6-luna",
      "sample_size": 4
    },
    {
      "id": "javier-feedback",
      "text": "Javier discussed ZeroPoint's implicit abstention approach.",
      "classification": "external-feedback",
      "evidence_ids": ["javier-zeropoint-conversation"]
    },
    {
      "id": "future-direction",
      "text": "A task-specific implicit abstention approach may be worth exploring.",
      "classification": "hypothesis",
      "evidence_ids": ["javier-zeropoint-conversation"],
      "framing": "exploration"
    }
  ],
  "drafts": [
    {
      "platform": "x",
      "angle": "What the small controlled experiment showed",
      "text": "I ran a small experiment comparing binary and ternary decisions...",
      "claim_ids": ["recorded-provider", "decision-result", "future-direction"]
    },
    {
      "platform": "reddit",
      "community": "r/MLOps",
      "community_rules_checked": true,
      "rules_source": "https://www.reddit.com/r/MLOps/about/rules/",
      "community_vibe_checked": true,
      "vibe_source": "https://www.reddit.com/r/MLOps/",
      "repo_link_policy": "allowed-in-post",
      "angle": "Handling unavailable evidence in production verification",
      "text": "A production verifier can return an unsupported decision when evidence is unavailable...",
      "claim_ids": ["recorded-provider", "decision-result"]
    }
  ]
}
```

The example is illustrative. Replace every source reference with the actual artifact inspected for the current content. Do not reuse the example as evidence for a new experiment.

## Important attribution example

If a transcript prints `openai / gpt-6-luna`, the claim about that run must name OpenAI / GPT-6 Luna. A separate Jev experiment needs its own evidence record. A conversation about ZeroPoint supports a claim about what was discussed or a clearly labeled research direction; it does not support saying ZeroPoint was implemented or benchmarked.

## What the checker does and does not prove

The checker validates IDs, evidence status, claim classifications, measured sample sizes, provider consistency, first-sentence positioning and Reddit research metadata. It cannot determine whether a human omitted a factual claim from the ledger, whether the source itself is authentic, or whether the prose faithfully paraphrases it. The author must review every claim against the source before publication.

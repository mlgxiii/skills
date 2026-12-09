#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node check-evidence.mjs <content-manifest.json>');
  process.exit(2);
}

let manifest;
try {
  manifest = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`Cannot read JSON manifest: ${error.message}`);
  process.exit(2);
}

const errors = [];
const fail = (message) => errors.push(message);
const validEvidenceKinds = new Set([
  'experiment-output', 'benchmark', 'dataset', 'metric-report', 'source-code',
  'official-source', 'direct-conversation', 'message', 'meeting-notes',
  'user-confirmation', 'other'
]);
const classifications = new Set(['observed', 'measured', 'external-feedback', 'hypothesis', 'planned']);
const platforms = new Set(['linkedin', 'x', 'reddit', 'discord', 'github', 'youtube', 'blog']);
const factual = new Set(['observed', 'measured', 'external-feedback']);
const hypothesisFraming = new Set(['hypothesis', 'exploration', 'possibility', 'question']);
const plannedFraming = new Set(['planned', 'intended', 'next-step']);
const measuredEvidenceKinds = new Set(['experiment-output', 'benchmark', 'dataset', 'metric-report']);
const feedbackEvidenceKinds = new Set(['direct-conversation', 'message', 'meeting-notes']);

const validUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

if (manifest.schema_version !== 1) fail('schema_version must be 1.');
if (manifest.claim_coverage_reviewed !== true) {
  fail('Set claim_coverage_reviewed=true only after checking every material factual sentence against the ledger.');
}

const evidence = Array.isArray(manifest.evidence) ? manifest.evidence : [];
const evidenceById = new Map();
for (const item of evidence) {
  if (!item.id || typeof item.id !== 'string') {
    fail('Every evidence record needs a string id.');
    continue;
  }
  if (evidenceById.has(item.id)) fail(`Duplicate evidence id: ${item.id}`);
  evidenceById.set(item.id, item);
  if (!validEvidenceKinds.has(item.kind)) fail(`Evidence ${item.id}: unsupported kind "${item.kind}".`);
  if (typeof item.source !== 'string' || item.source.trim().length < 6) {
    fail(`Evidence ${item.id}: source must identify the actual file, URL, transcript or note.`);
  }
  if (item.verified !== true) fail(`Evidence ${item.id}: source has not been verified.`);
  if (item.sample_size !== undefined && (!Number.isInteger(item.sample_size) || item.sample_size < 1)) {
    fail(`Evidence ${item.id}: sample_size must be a positive integer.`);
  }
}

const claims = Array.isArray(manifest.claims) ? manifest.claims : [];
const claimById = new Map();
for (const claim of claims) {
  if (!claim.id || typeof claim.id !== 'string') {
    fail('Every claim needs a string id.');
    continue;
  }
  if (claimById.has(claim.id)) fail(`Duplicate claim id: ${claim.id}`);
  claimById.set(claim.id, claim);
  if (typeof claim.text !== 'string' || !claim.text.trim()) fail(`Claim ${claim.id}: text is required.`);
  if (!classifications.has(claim.classification)) {
    fail(`Claim ${claim.id}: unsupported classification "${claim.classification}".`);
    continue;
  }

  const ids = Array.isArray(claim.evidence_ids) ? claim.evidence_ids : [];
  if (factual.has(claim.classification) && ids.length === 0) {
    fail(`Claim ${claim.id}: ${claim.classification} claims need verified evidence.`);
  }

  const linked = [];
  for (const id of ids) {
    const item = evidenceById.get(id);
    if (!item) {
      fail(`Claim ${claim.id}: evidence id "${id}" does not exist.`);
      continue;
    }
    if (item.verified !== true) fail(`Claim ${claim.id}: evidence "${id}" is not verified.`);
    linked.push(item);
  }

  if (claim.classification === 'measured') {
    if (!Number.isInteger(claim.sample_size) || claim.sample_size < 1) {
      fail(`Claim ${claim.id}: measured claims need a positive sample_size.`);
    }
    if (!linked.some((item) => measuredEvidenceKinds.has(item.kind) && item.sample_size === claim.sample_size)) {
      fail(`Claim ${claim.id}: no linked experiment/benchmark evidence matches sample_size ${claim.sample_size}.`);
    }
  }

  if (claim.classification === 'external-feedback' &&
      !linked.some((item) => feedbackEvidenceKinds.has(item.kind))) {
    fail(`Claim ${claim.id}: external feedback needs a conversation, message or meeting-notes source.`);
  }

  if (claim.classification === 'hypothesis' && !hypothesisFraming.has(claim.framing)) {
    fail(`Claim ${claim.id}: mark the text explicitly as a hypothesis/exploration/possibility/question.`);
  }
  if (claim.classification === 'planned' && !plannedFraming.has(claim.framing)) {
    fail(`Claim ${claim.id}: mark the text explicitly as planned/intended/next-step.`);
  }

  const linkedProviders = linked.map((item) => item.provider).filter(Boolean);
  if (linkedProviders.length > 0 && !claim.provider) {
    fail(`Claim ${claim.id}: name the model/provider for model-specific evidence.`);
  }
  if (claim.provider && (linkedProviders.length === 0 || linkedProviders.some((provider) => provider !== claim.provider))) {
    fail(`Claim ${claim.id}: provider does not match the linked evidence.`);
  }
}

const drafts = Array.isArray(manifest.drafts) ? manifest.drafts : [];
if (drafts.length === 0) fail('Add at least one platform draft.');
for (const [index, draft] of drafts.entries()) {
  const label = `Draft ${index + 1}`;
  if (!platforms.has(draft.platform)) fail(`${label}: unsupported platform "${draft.platform}".`);
  if (typeof draft.text !== 'string' || !draft.text.trim()) fail(`${label}: text is required.`);
  if (typeof draft.angle !== 'string' || !draft.angle.trim()) fail(`${label}: add a distinct audience angle.`);

  const firstSentence = (draft.text ?? '').trim().split(/(?<=[.!?])\s+|\n/)[0] ?? '';
  if (/\bAgentests\b/i.test(firstSentence)) {
    fail(`${label}: do not open with Agentests; lead with Lastware, the problem or the observed finding.`);
  }

  const claimIds = Array.isArray(draft.claim_ids) ? draft.claim_ids : [];
  if (claimIds.length === 0) fail(`${label}: link the factual claims used in this draft via claim_ids.`);
  for (const id of claimIds) {
    if (!claimById.has(id)) fail(`${label}: claim id "${id}" does not exist.`);
  }

  if (draft.platform === 'reddit') {
    if (typeof draft.community !== 'string' || !/^r\/[A-Za-z0-9_]+$/.test(draft.community)) {
      fail(`${label}: identify the subreddit as community (for example r/MLOps).`);
    }
    if (draft.community_rules_checked !== true || !validUrl(draft.rules_source)) {
      fail(`${label}: check current subreddit rules and record their URL.`);
    }
    if (draft.community_vibe_checked !== true || !validUrl(draft.vibe_source)) {
      fail(`${label}: inspect recent community discussion and record a source URL.`);
    }
    const policies = new Set(['allowed-in-post', 'comment', 'weekly-thread', 'omit', 'not-applicable']);
    if (!policies.has(draft.repo_link_policy)) {
      fail(`${label}: record the repository-link policy for this subreddit.`);
    }
    const containsRepoLink = /github\.com\//i.test(draft.text ?? '');
    if (containsRepoLink && draft.repo_link_policy !== 'allowed-in-post') {
      fail(`${label}: repository link is included but the subreddit policy does not allow it in the post body.`);
    }
  }
}

if (errors.length) {
  console.error('Content evidence check failed:');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`Content evidence check passed: ${claims.length} claim(s), ${evidence.length} evidence item(s), ${drafts.length} platform draft(s).`);

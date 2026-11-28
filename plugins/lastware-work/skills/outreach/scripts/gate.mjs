#!/usr/bin/env node
// Send gate for the outreach skill. Run from the outreach workspace root (the folder with outreach.json).
//
//   node gate.mjs check <run-dir>   run agentests on the run's drafts; write <run-dir>/gate.json with
//                                   what may be sent (clean, not already contacted, within the daily cap)
//   node gate.mjs message <draft>   print the exact message to send (the text after the --- line)
//   node gate.mjs sent <draft>      record a send in sent.jsonl; refuses a draft the gate did not clear
//                                   or that changed after the check
//
// Nothing is cleared unless agentests ran and exited 0 or 1. A setup error (exit 2) clears nothing.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const [cmd, target] = process.argv.slice(2);
const die = (msg, code = 1) => {
	console.error(msg);
	process.exit(code);
};
if (!['check', 'message', 'sent'].includes(cmd) || !target)
	die('usage: node gate.mjs check <run-dir> | message <draft> | sent <draft>', 2);
if (!existsSync('outreach.json')) die('Run this from the outreach workspace root (no outreach.json here).', 2);

const config = JSON.parse(readFileSync('outreach.json', 'utf8'));
const SENT = 'sent.jsonl';
const sha = (text) => createHash('sha256').update(text).digest('hex');
const norm = (p) => relative('.', p).split('\\').join('/');

/** Header fields above the first --- line, and the message after it. */
const parse = (path) => {
	const text = readFileSync(path, 'utf8');
	const at = text.indexOf('\n---\n');
	if (at < 0) return { text, header: {}, message: '' };
	const header = Object.fromEntries(
		text
			.slice(0, at)
			.split('\n')
			.map((line) => line.match(/^([a-z_]+):\s*(.*)$/))
			.filter(Boolean)
			.map(([, k, v]) => [k, v.trim()])
	);
	return { text, header, message: text.slice(at + 5).trim() };
};

const sentLog = () =>
	existsSync(SENT)
		? readFileSync(SENT, 'utf8')
				.split('\n')
				.filter(Boolean)
				.map((line) => JSON.parse(line))
		: [];

if (cmd === 'message') {
	const { message } = parse(target);
	if (!message) die(`${target}: no message after a --- line.`);
	process.stdout.write(`${message}\n`);
	process.exit(0);
}

if (cmd === 'sent') {
	const path = norm(target);
	const gateFile = join(path.split('/').slice(0, 2).join('/'), 'gate.json');
	if (!existsSync(gateFile)) die(`No ${gateFile}: run "gate.mjs check" first. Nothing recorded.`);
	const cleared = JSON.parse(readFileSync(gateFile, 'utf8')).send.find((d) => d.path === path);
	if (!cleared) die(`${path} was not cleared to send by the last check. Nothing recorded.`);
	const { text, header } = parse(path);
	if (sha(text) !== cleared.sha256)
		die(`${path} changed since the check. Re-run "gate.mjs check" before sending. Nothing recorded.`);
	if (sentLog().some((s) => s.profile === header.profile))
		die(`${header.profile} is already in ${SENT}. Nothing recorded.`);
	const entry = { at: new Date().toISOString(), platform: header.platform, to: header.to, profile: header.profile, draft: path, sha256: cleared.sha256 };
	appendFileSync(SENT, `${JSON.stringify(entry)}\n`);
	console.log(`recorded: ${header.to} (${header.platform})`);
	process.exit(0);
}

// check
const runDir = norm(target);
if (!/^runs\/[^/]+$/.test(runDir)) die(`Expected a run folder like runs/2026-11-17-founders-hiring, got ${runDir}.`, 2);
const drafts = readdirSync(runDir, { recursive: true, encoding: 'utf8' })
	.filter((p) => p.endsWith('.md'))
	.map((p) => norm(join(runDir, p)))
	.sort();
if (!drafts.length) die(`No drafts (*.md) in ${runDir}.`, 2);

// Every required test must exist: brand tests are what make auto-sending safe.
const missing = (config.requiredTests ?? []).filter((id) => !existsSync(join('.agents/tests', id, 'test.yaml')));
if (missing.length) die(`Missing required tests: ${missing.join(', ')}. Finish setup (reference/setup.md). Nothing will be sent.`, 2);

// --changed only sees uncommitted files, so a committed draft would look clean without being checked.
const git = spawnSync('git', ['status', '--porcelain', '--untracked-files=all', '--', runDir], { encoding: 'utf8' });
if (git.status !== 0) die(`git status failed: ${git.stderr}Nothing will be sent.`, 2);
const uncommitted = new Set(git.stdout.split('\n').filter(Boolean).map((l) => l.slice(3)));
const committed = drafts.filter((d) => !uncommitted.has(d));
if (committed.length) die(`Already committed, so agentests --changed would skip them: ${committed.join(', ')}. Nothing will be sent.`, 2);

const run = spawnSync('npx', ['--no-install', 'agentests', 'run', '--changed'], { encoding: 'utf8' });
if (run.status !== 0 && run.status !== 1)
	die(`agentests did not run (exit ${run.status}):\n${run.stderr || run.stdout}\nNothing will be sent.`, 2);
const findings = new Map();
for (const line of run.stdout.split('\n')) {
	const m = line.match(/^(\S.*?\.md)  (\S+\/\S+)  (.+)$/);
	if (m) findings.set(m[1], [...(findings.get(m[1]) ?? []), `${m[2]}: ${m[3]}`]);
}

const log = sentLog();
const dayAgo = Date.now() - 24 * 3600 * 1000;
const usedToday = (platform) => log.filter((s) => s.platform === platform && Date.parse(s.at) > dayAgo).length;
const cap = (platform) => config.dailyCap?.[platform] ?? config.dailyCap?.default ?? 5;
const queued = {};
const result = { checkedAt: new Date().toISOString(), autoSend: config.autoSend === true, send: [], blocked: [], skipped: [] };
const seen = new Set();

for (const path of drafts) {
	const { text, header, message } = parse(path);
	const { platform, profile } = header;
	if (!platform || !profile || !message) {
		result.skipped.push({ path, reason: 'missing platform, profile or message' });
		continue;
	}
	if (findings.has(path)) {
		result.blocked.push({ path, findings: findings.get(path) });
		continue;
	}
	if (log.some((s) => s.profile === profile) || seen.has(profile)) {
		result.skipped.push({ path, reason: 'already contacted' });
		continue;
	}
	seen.add(profile);
	queued[platform] = (queued[platform] ?? 0) + 1;
	if (usedToday(platform) + queued[platform] > cap(platform)) {
		result.skipped.push({ path, reason: `daily cap for ${platform} (${cap(platform)}) reached` });
		continue;
	}
	result.send.push({ path, platform, to: header.to, profile, sha256: sha(text) });
}

writeFileSync(join(runDir, 'gate.json'), `${JSON.stringify(result, null, 2)}\n`);
console.log(`send ${result.send.length}, blocked ${result.blocked.length}, skipped ${result.skipped.length}  (${runDir}/gate.json)`);
for (const d of result.send) console.log(`  send     ${d.path}`);
for (const d of result.blocked) console.log(`  blocked  ${d.path}\n             ${d.findings.join('\n             ')}`);
for (const d of result.skipped) console.log(`  skipped  ${d.path}  (${d.reason})`);
if (!result.autoSend) console.log('autoSend is off in outreach.json: show the cleared drafts and send only the ones the user approves.');

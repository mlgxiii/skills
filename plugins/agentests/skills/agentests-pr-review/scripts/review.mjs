#!/usr/bin/env node
// agentests-pr-review: reviews one PR or branch against the repository's Tests and drafts a review comment.
//
//   node review.mjs check [--repo .] [--pr N | --head REF [--base REF]] [--out DIR] [--keys] [--tests DIR]
//   node review.mjs draft --out DIR
//
// check: runs the Tests on the files the PR changed, at the PR head, and keeps only violations the PR added:
// a finding counts when the head has more grep matches than the merge base, and only the matches that touch
// added lines are shown. Keyless by default (grep and glob only; you judge each candidate in review.json).
// draft: writes REVIEW.md from the candidates judged "violation" and prints it. Nothing is posted, and the
// repository's checkout is never changed: files are read with git show.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PLACEHOLDER = 'agentests-keyless';
const args = process.argv.slice(2);
const command = args[0];
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = args[i + 1];
	return v === undefined || (v.startsWith('--') && v !== '-') ? true : v;
};
const die = (msg) => {
	console.error(`agentests-pr-review: ${msg}`);
	process.exit(2);
};
const run = (cmd, argv, o = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const git = (cwd, ...argv) => {
	const r = run('git', ['-C', cwd, ...argv]);
	return r.status === 0 ? r.stdout : null;
};

// ---- agentests: the user's install, or one in a temp tools folder outside the repository ----

const findAgentests = (repo) => {
	const tried = [process.env.AGENTESTS_DIR];
	for (let d = repo; ; d = path.dirname(d)) {
		tried.push(path.join(d, 'node_modules', 'agentests'));
		if (d === path.dirname(d)) break;
	}
	let dir = tried.find((d) => d && fs.existsSync(path.join(d, 'dist', 'index.js')));
	if (!dir) {
		const tools = path.join(os.tmpdir(), 'agentests-skills-tools');
		dir = path.join(tools, 'node_modules', 'agentests');
		if (!fs.existsSync(path.join(dir, 'dist', 'index.js'))) {
			fs.mkdirSync(tools, { recursive: true });
			const r = run('npm', ['install', '--prefix', tools, '--no-audit', '--no-fund', '--loglevel=error', 'agentests@^1'], {
				stdio: ['ignore', 'ignore', 'inherit']
			});
			if (r.status !== 0) die('could not find or install agentests');
		}
	}
	dir = fs.realpathSync(dir);
	return { dir, bin: path.join(dir, 'dist', 'cli', 'index.js'), lib: path.join(dir, 'dist', 'index.js') };
};

const DEFAULT_CONFIG = {
	decision: { api: 'openai', url: 'https://api.openai.com/v1', model: 'gpt-6-luna', apiKeyEnv: 'OPENAI_API_KEY' },
	reasoning: { api: 'openai', url: 'https://api.openai.com/v1', model: 'gpt-6-sol', apiKeyEnv: 'OPENAI_API_KEY' },
	select: { threshold: 0.5 },
	assert: { threshold: 0.5 }
};

/** --keys: rerun this script once with the repository's .env loaded into the child process only. */
const withKeys = (repo) => {
	if (!opt('keys') || process.env.AGENTESTS_SKILL_KEYS) return;
	const envFile = path.join(repo, '.env');
	if (!fs.existsSync(envFile)) die(`--keys needs ${envFile}`);
	const r = spawnSync(process.execPath, [`--env-file=${envFile}`, process.argv[1], ...args], {
		stdio: 'inherit',
		env: { ...process.env, AGENTESTS_SKILL_KEYS: '1' }
	});
	process.exit(r.status ?? 2);
};

const loadTests = async (lib, dir) => {
	const { parseTest } = await import(lib);
	if (!fs.existsSync(dir)) die(`no Tests folder at ${dir}`);
	return fs
		.readdirSync(dir)
		.filter((id) => fs.existsSync(path.join(dir, id, 'test.yaml')))
		.map((id) => ({ ...parseTest(fs.readFileSync(path.join(dir, id, 'test.yaml'), 'utf8')), folder: path.join(dir, id) }));
};

/** Keyless copy: drop decide and reason. An assertion left without a grep would flag every file, so it is dropped. */
const keyless = (test) => {
	const t = structuredClone(test);
	const dropped = [];
	if (t.select?.decide !== undefined) {
		delete t.select.decide;
		if (!t.select.glob && !t.select.grep) t.select.glob = '**/*';
	}
	t.assert = t.assert
		.map(({ decide, reason, ...rest }) => rest)
		.filter((a) => (a.grep !== undefined ? true : (dropped.push(`${t.id}/${a.id}`), false)));
	return { test: t, dropped };
};

/** Runs Tests in this process on in-memory files ({ path, text }), so nothing in the repository changes. */
const check = async (lib, repo, tests, files) => {
	const { Agentests, InMemorySource, ScopeOrchestrator, parseConfig } = await import(lib);
	const cfgFile = path.join(repo, 'agentests.config.yaml');
	const config = parseConfig(fs.existsSync(cfgFile) ? fs.readFileSync(cfgFile, 'utf8') : JSON.stringify(DEFAULT_CONFIG));
	const keys = !!process.env.AGENTESTS_SKILL_KEYS;
	const env = { ...process.env };
	if (!keys) for (const k of [config.decision.apiKeyEnv, config.reasoning.apiKeyEnv]) env[k] ||= PLACEHOLDER;
	const engine = new Agentests(config, env);
	const scope = new ScopeOrchestrator(config.ignore ?? []);
	const sources = files.filter((f) => !scope.isIgnored(f.path)).map((f) => new InMemorySource(f.path, f.text));
	const dropped = [];
	const findings = [];
	const log = console.log;
	console.log = () => {};
	try {
		for (const original of tests) {
			const { test, dropped: d } = keys ? { test: original, dropped: [] } : keyless(original);
			dropped.push(...d);
			if (!test.assert.length) continue;
			const r = await engine.runTest(test, sources);
			for (const { source, assertion } of r.findings)
				findings.push({ path: source.path, test: test.id, assertion: assertion.id, error: assertion.error });
		}
	} finally {
		console.log = log;
	}
	return { findings, dropped, mode: keys ? 'keys' : 'keyless' };
};

// ---- lines: which lines a grep matches, and which of them the change added ----

const regexes = (grep) =>
	[grep].flat().filter((p) => p !== undefined).flatMap((p) => {
		try {
			// agentests runs greps with the g flag only, so ^ and $ mean start and end of file.
			return [new RegExp(p, 'g')];
		} catch {
			return [];
		}
	});
const countMatches = (res, text) => res.reduce((n, re) => n + [...text.matchAll(re)].length, 0);

/** Line numbers (in the new version) of every line a `git diff -U0` adds. */
const addedLines = (diff) => {
	const added = new Set();
	let line = 0;
	for (const l of diff.split('\n')) {
		const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
		if (h) line = Number(h[1]);
		else if (l.startsWith('+') && !l.startsWith('+++')) added.add(line++);
	}
	return added;
};

/** Every grep match in `text` as its line range; a long match shows its first line and its last three. */
const matchedLines = (text, res) => {
	const starts = [0];
	for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
	const lineAt = (offset) => {
		let lo = 0;
		let hi = starts.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (starts[mid] <= offset) lo = mid;
			else hi = mid - 1;
		}
		return lo + 1;
	};
	const ranges = [];
	for (const re of res)
		for (const m of text.matchAll(re)) {
			// A match that starts on a newline belongs to the next line.
			const at = m.index + (m[0].startsWith('\n') ? 1 : 0);
			const first = lineAt(at);
			const last = lineAt(m.index + Math.max(m[0].length - 1, 0));
			const range = Array.from({ length: last - first + 1 }, (_, k) => first + k);
			ranges.push(range.length > 4 ? [range[0], ...range.slice(-3)] : range);
		}
	return ranges;
};


// ---- check ----

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, '\t') + '\n');
const hasCommit = (top, ref) => git(top, 'rev-parse', '--verify', '-q', `${ref}^{commit}`)?.trim() ?? null;

/** The base and head commits to compare: a PR through gh, or two refs. */
const resolveRange = (top) => {
	const pr = opt('pr');
	if (typeof pr === 'string') {
		const r = run('gh', ['pr', 'view', pr, '--json', 'number,title,url,state,headRefOid,baseRefName,mergeCommit'], { cwd: top });
		if (r.status !== 0) die(`gh pr view ${pr} failed: ${r.stderr.trim()}`);
		const p = JSON.parse(r.stdout);
		const ensure = (oid, ref) => hasCommit(top, oid) ?? (git(top, 'fetch', '-q', 'origin', ref), hasCommit(top, oid));
		if (p.state === 'MERGED' && p.mergeCommit?.oid) {
			if (!ensure(p.mergeCommit.oid, p.mergeCommit.oid)) die(`merge commit ${p.mergeCommit.oid} not available`);
			return { head: p.mergeCommit.oid, base: `${p.mergeCommit.oid}^1`, pr: { number: p.number, title: p.title, url: p.url } };
		}
		if (!ensure(p.headRefOid, `pull/${p.number}/head`)) die(`PR head ${p.headRefOid} not available`);
		const base = hasCommit(top, `origin/${p.baseRefName}`) ? `origin/${p.baseRefName}` : p.baseRefName;
		return { head: p.headRefOid, base, pr: { number: p.number, title: p.title, url: p.url } };
	}
	const head = opt('head', 'HEAD');
	const base = opt('base') ?? ['origin/main', 'main', 'origin/master', 'master'].find((b) => hasCommit(top, b));
	if (typeof base !== 'string') die('pass --base REF (no main or master found)');
	return { head, base, pr: null };
};

const checkCmd = async () => {
	const repo = path.resolve(opt('repo', '.'));
	const top = git(repo, 'rev-parse', '--show-toplevel')?.trim();
	if (!top) die(`${repo} is not inside a git repository`);
	withKeys(top);
	const range = resolveRange(top);
	const head = hasCommit(top, range.head);
	if (!head) die(`unknown head ${range.head}`);
	if (!hasCommit(top, range.base)) die(`unknown base ${range.base}`);
	const mergeBase = git(top, 'merge-base', range.base, head)?.trim();
	if (!mergeBase) die(`no merge base between ${range.base} and ${range.head}`);
	const label = range.pr ? `pr-${range.pr.number}` : head.slice(0, 8);
	const out = path.resolve(typeof opt('out') === 'string' ? opt('out') : path.join(os.tmpdir(), `agentests-pr-review-${path.basename(top)}-${label}`));
	fs.mkdirSync(out, { recursive: true });

	const { lib } = findAgentests(top);
	const tests = await loadTests(lib, path.resolve(top, opt('tests', '.agents/tests')));
	const changed = (git(top, 'diff', '--name-only', '-z', '--diff-filter=d', mergeBase, head) ?? '').split('\0').filter(Boolean);
	const files = changed.map((p) => ({ path: p, text: git(top, 'show', `${head}:${p}`) ?? '' }));
	const r = await check(lib, top, tests, files);
	const byId = new Map(tests.map((t) => [t.id, t]));
	const candidates = [];
	let preExisting = 0;
	for (const f of r.findings) {
		const test = byId.get(f.test);
		const assertion = test.assert.find((a) => a.id === f.assertion);
		const after = files.find((x) => x.path === f.path).text;
		const before = git(top, 'show', `${mergeBase}:${f.path}`) ?? '';
		const added = addedLines(git(top, 'diff', '-U0', mergeBase, head, '--', f.path) ?? '');
		const lines = after.split('\n');
		const res = regexes(assertion.grep);
		const shown = (nums) => nums.map((n) => ({ line: n, added: added.has(n), text: (lines[n - 1] ?? '').slice(0, 240) }));
		const base = { path: f.path, test: f.test, assertion: f.assertion, rule: test.description, error: f.error, verdict: r.mode === 'keys' ? 'violation' : null, note: '' };
		if (!res.length) {
			const first = [...added][0];
			if (first !== undefined) candidates.push({ ...base, id: `${f.path}:${first}:${f.test}/${f.assertion}`, line: first, kind: 'unclassified', snippets: shown([...added].slice(0, 8)) });
			continue;
		}
		if (countMatches(res, after) <= countMatches(res, before)) {
			preExisting++;
			continue;
		}
		const seen = new Set();
		for (const range of matchedLines(after, res).filter((x) => x.some((n) => added.has(n)))) {
			// The line to point at: the last added line of the match (the untyped parameter, the deferred import).
			const line = [...range].reverse().find((n) => added.has(n));
			if (seen.has(line)) continue;
			seen.add(line);
			candidates.push({ ...base, id: `${f.path}:${line}:${f.test}/${f.assertion}`, line, kind: 'new', snippets: shown(range) });
		}
	}
	// Keep verdicts given to the same candidates in an earlier check.
	const file = path.join(out, 'review.json');
	if (fs.existsSync(file)) {
		const judged = new Map(readJson(file).candidates.filter((c) => c.verdict).map((c) => [c.id, c]));
		for (const c of candidates) if (judged.has(c.id) && !c.verdict) Object.assign(c, { verdict: judged.get(c.id).verdict, note: judged.get(c.id).note });
	}
	writeJson(file, { repo: top, pr: range.pr, base: range.base, head, mergeBase, mode: r.mode, checkedAt: new Date().toISOString(), files: changed.length, preExisting, notCheckedKeyless: r.dropped, candidates });
	console.log(`Checked ${changed.length} changed file(s) at ${head.slice(0, 10)} against ${range.base} (merge base ${mergeBase.slice(0, 10)}), ${r.mode}.`);
	console.log(`${candidates.length} candidate(s) added by the change; ${preExisting} finding(s) already in the base left out.`);
	for (const c of candidates) console.log(`  ${c.path}:${c.line}  ${c.test}/${c.assertion}  ${(c.snippets.find((s) => s.line === c.line) ?? c.snippets[0])?.text.trim() ?? ''}`);
	if (r.dropped.length) console.log(`Not checked keyless (no grep): ${r.dropped.join(', ')}`);
	console.log(`\nout: ${out}`);
	console.log(r.mode === 'keyless' ? `Judge each candidate in ${file} (verdict "violation" or "false-alarm", and a note), then run draft.` : 'Next: draft.');
};

// ---- draft ----

const fence = (p) => ({ py: 'python', js: 'js', mjs: 'js', ts: 'ts', tsx: 'tsx', go: 'go', rs: 'rust', rb: 'ruby', java: 'java' })[path.extname(p).slice(1)] ?? '';

const draft = () => {
	const out = opt('out');
	if (typeof out !== 'string') die('pass --out DIR (the folder check printed)');
	const file = path.join(out, 'review.json');
	if (!fs.existsSync(file)) die(`no review.json in ${out}: run check first`);
	const data = readJson(file);
	const open = data.candidates.filter((c) => c.verdict !== 'violation' && c.verdict !== 'false-alarm');
	if (open.length) die(`${open.length} candidate(s) have no verdict yet: ${open.slice(0, 3).map((c) => c.id).join(', ')}`);
	const violations = data.candidates.filter((c) => c.verdict === 'violation');
	const lines = [];
	if (!violations.length) lines.push('No violations of the repository rules (`.agents/tests/`) found in the lines this change adds.', '');
	else {
		const tests = [...new Set(violations.map((v) => v.test))];
		lines.push(
			`This change adds ${violations.length} violation${violations.length === 1 ? '' : 's'} of the repository rules in \`.agents/tests/\` (${tests.join(', ')}).`,
			''
		);
		for (const [i, v] of violations.entries()) {
			// Skipped lines between two shown ones become an ellipsis.
			const code = v.snippets
				.filter((s) => s.added || s.line === v.line)
				.flatMap((s, k, all) => (k && s.line > all[k - 1].line + 1 ? ['    ...', s.text] : [s.text]));
			lines.push(
				`**${i + 1}. \`${v.path}:${v.line}\`** (${v.test})`,
				'',
				`Rule: ${v.rule}`,
				'',
				'```' + fence(v.path),
				...code,
				'```',
				'',
				`What to change: ${v.note ? `${v.note.replace(/\.?$/, '.')} ` : ''}${v.error}`,
				''
			);
		}
	}
	lines.push(
		`<sub>Checked with agentests against \`${/^[0-9a-f]{40}/.test(data.base) ? data.mergeBase.slice(0, 10) : data.base}\`; only lines this change adds count, violations already in the touched files are left out.</sub>`,
		''
	);
	const md = lines.join('\n');
	const target = path.join(out, 'REVIEW.md');
	fs.writeFileSync(target, md);
	console.log(md);
	console.log(`Draft: ${target}  (not posted)`);
};

const commands = { check: checkCmd, draft };
if (!commands[command]) {
	console.log('Usage: node review.mjs <check|draft> [--repo .] [--pr N | --head REF --base REF] [--out DIR] [--keys] [--tests DIR]');
	process.exit(command ? 2 : 0);
}
await commands[command]();

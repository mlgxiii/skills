#!/usr/bin/env node
// agentests-audit runner. Replays a repository's recently merged PRs against rules compiled into
// agentests Tests, and reports which PRs added violations. The user's repository is never changed:
// all work happens in a detached git worktree and an output folder outside the repository.
//
//   node audit.mjs setup   [--repo .] [--out DIR] [--keys]
//   node audit.mjs evals   --out DIR
//   node audit.mjs replay  --out DIR [--days 30] [--prs 200] [--search 'merged:<2026-11-26'] [--agents a,b]
//   node audit.mjs report  --out DIR
//   node audit.mjs cleanup --out DIR
//   node audit.mjs classify --input prs.json [--agents a,b]
//
// Keyless mode (default): every model stage (decide, reason) is removed before running, so agentests
// calls no model and only grep and glob run. Its findings are candidates; the agent running this skill
// judges each one. With --keys, the Tests run as written, with the keys from the repository's .env.
//
// Each PR's author is an agent, a bot (Renovate, release and sync bots: listed, not checked) or a
// person. An agent PR records why: its login, a trailer in its merge or local commit messages, a
// marker in its body, or a coding agent as author or co-author of one of its own commits (read with
// gh api, read-only). `classify` runs the same check on a JSON file, for PRs without GitHub.
// Tests whose select.glob is MESSAGE_FILE are message rules: their greps run on each PR's title, body
// and merge commit message. Until agentests checks PR messages itself, this script does it.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PLACEHOLDER = 'agentests-audit-keyless';
const INSTALLED = '.installed-by-audit';
const MESSAGE_FILE = '.agents/audit/pr-message.md';
// Logins of coding agents, without app/ and [bot]. --agents adds a repository's own.
const AGENT_LOGINS = new Set([
	'devin-ai-integration',
	'devin',
	'copilot',
	'copilot-swe-agent',
	'claude',
	'codex',
	'chatgpt-codex-connector',
	'cursor',
	'cursor-agent',
	'jules',
	'google-labs-jules',
	'openhands',
	'openhands-agent',
	'sentry-junior',
	'dane-ai-mastra',
	'mastra-platform',
	'sweep-ai',
	'aider',
	'amazon-q-developer'
]);
// A word that names a coding agent, in a co-author trailer.
const AGENT_WORD = /\b(claude|codex|cursor|devin|copilot|jules|openhands|aider)\b/i;
// Names that contain an agent's word but belong to a bot that is not a coding agent.
const NOT_AGENT =
	/release|renovate|dependabot|changeset|github-actions|sync|docs|automation|mintlify/i;
const BOT_NAME =
	/\[bot\]$|^app\/|(^|[-_])bot$|^(renovate|dependabot|github-actions|changeset|mergify|allcontributors)\b/i;
const GENERATED_WITH =
	/(?:generated (?:with|by)|made with) \[?(claude code|codex|cursor|devin|copilot|jules|openhands)\b/i;
// Lines only a coding agent writes into a PR body. A body that only names a tool is not one.
const BODY_MARKERS = [
	[/CURSOR_AGENT_PR_BODY/, 'cursor'],
	[/cursor\.com\/background-agent\?/i, 'cursor'],
	[/\b(?:openai )?codex[- ]assisted\b/i, 'codex'],
	[/chatgpt\.com\/codex\/tasks\//i, 'codex'],
	[/app\.devin\.ai\/sessions\//i, 'devin']
];
const REASONS = ['login', 'trailer', 'body marker', 'commit co-author'];

const args = process.argv.slice(2);
const command = args[0];
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = args[i + 1];
	return v === undefined || v.startsWith('--') ? true : v;
};

const die = (msg) => {
	console.error(`agentests-audit: ${msg}`);
	process.exit(2);
};
const run = (cmd, argv, o = {}) =>
	spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const git = (cwd, ...argv) => {
	const r = run('git', ['-C', cwd, ...argv]);
	return r.status === 0 ? r.stdout : null;
};
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, '\t') + '\n');

// ---- author types ----

const normal = (name) =>
	name
		.trim()
		.toLowerCase()
		.replace(/^app\//, '')
		.replace(/\[bot\]$/, '')
		.trim();

/** The agent a login or co-author name stands for, or null. Words count only in trailers (`loose`). */
const agentName = (name, extra, loose) => {
	const n = normal(name);
	if (AGENT_LOGINS.has(n) || extra.has(n)) return n;
	if (!loose || NOT_AGENT.test(n)) return null;
	return n.match(AGENT_WORD)?.[1] ?? null;
};

const coAuthor = (text, extra) => {
	for (const m of text.matchAll(/^\s*co-authored-by:\s*([^<\n]+)/gim)) {
		const a = agentName(m[1], extra, true);
		if (a) return a;
	}
	return null;
};

const generatedWith = (text) =>
	text
		.match(GENERATED_WITH)?.[1]
		.toLowerCase()
		.replace(/ code$/, '') ?? null;

const bodyMarker = (body) => {
	for (const [re, agent] of BODY_MARKERS) if (re.test(body)) return agent;
	return generatedWith(body);
};

/** A coding agent as author (login or name) or co-author of one of the PR's own commits. */
const commitAgent = (commits, extra) => {
	for (const c of commits) {
		const a =
			agentName(c.login ?? '', extra, false) ??
			agentName(c.name ?? '', extra, false) ??
			coAuthor(c.message ?? '', extra);
		if (a) return a;
	}
	return null;
};

/**
 * 'agent' (with the agent's name and the reason), 'bot' or 'person'. A bot's PR is a bot PR whatever
 * its trailers say. `messages` are the merge and local commit messages; `commits` the PR's own
 * commits ({ login, name, message }), or a function that fetches them, called only when needed.
 */
const classify = (pr, { body = '', messages = '', commits = [] }, extra) => {
	const agent = (name, reason) => ({ type: 'agent', agent: name, reason });
	const login = agentName(pr.author, extra, false);
	if (login) return agent(login, 'login');
	if (pr.bot || BOT_NAME.test(pr.author.trim())) return { type: 'bot', agent: null, reason: null };
	const marker = bodyMarker(body);
	if (marker) return agent(marker, 'body marker');
	const trailer = coAuthor(`${body}\n${messages}`, extra) ?? generatedWith(messages);
	if (trailer) return agent(trailer, 'trailer');
	const own = commitAgent(typeof commits === 'function' ? commits() : commits, extra);
	return own ? agent(own, 'commit co-author') : { type: 'person', agent: null, reason: null };
};

/** The PR's own commits from GitHub (read-only), fetched when called. Empty without gh or a PR number. */
const prCommits = (state, pr) => () => {
	if (!state.slug || !pr.number) return [];
	const r = run(
		'gh',
		[
			'api',
			'--paginate',
			`repos/${state.slug}/pulls/${pr.number}/commits`,
			'-q',
			'.[] | {login: .author.login, name: .commit.author.name, message: .commit.message} | tojson'
		],
		{ cwd: state.repo }
	);
	if (r.status !== 0) return [];
	return r.stdout
		.split('\n')
		.filter(Boolean)
		.map((l) => JSON.parse(l));
};

const parseAgents = () => {
	const v = opt('agents');
	return new Set(typeof v === 'string' ? v.split(',').map(normal).filter(Boolean) : []);
};

const reasonCounts = (prs) =>
	REASONS.map((r) => [r, prs.filter((p) => p.reason === r).length]).filter(([, n]) => n);

const loadState = () => {
	const out = opt('out');
	if (!out || out === true) die('pass --out DIR (the folder setup printed)');
	const file = path.join(out, 'audit.json');
	if (!fs.existsSync(file)) die(`no audit.json in ${out}: run setup first`);
	return { out: path.resolve(out), ...readJson(file) };
};

const agentests = async (state) => {
	return import(path.join(state.tools, 'node_modules', 'agentests', 'dist', 'index.js'));
};

const cliEnv = (state) => {
	const env = { ...process.env };
	if (state.mode === 'keyless') {
		env.OPENAI_API_KEY ||= PLACEHOLDER;
		env.ANTHROPIC_API_KEY ||= PLACEHOLDER;
	}
	return env;
};

const cli = (state, argv, cwd) => {
	const bin = path.join(state.tools, 'node_modules', 'agentests', 'dist', 'cli', 'index.js');
	const envFile = path.join(state.repo, '.env');
	const nodeArgs = state.mode === 'keys' && fs.existsSync(envFile) ? [`--env-file=${envFile}`] : [];
	return run(process.execPath, [...nodeArgs, bin, ...argv], {
		cwd,
		env: cliEnv(state),
		timeout: 10 * 60e3
	});
};

// ---- Tests: the agent writes them in the worktree; replay snapshots and re-copies them ----

const testsIn = (dir) => path.join(dir, '.agents', 'tests');

/** Keyless copy: drop decide and reason stages. An assertion left with nothing to run is dropped and listed. */
const keylessCopy = (test) => {
	const dropped = [];
	const t = structuredClone(test);
	if (t.select?.decide !== undefined) {
		delete t.select.decide;
		if (!t.select.glob && !t.select.grep) t.select.glob = '**/*';
	}
	t.assert = t.assert
		.map((a) => {
			const rest = { ...a };
			delete rest.decide;
			delete rest.reason;
			return rest;
		})
		.filter((a) => {
			if (a.grep !== undefined) return true;
			dropped.push(`${t.id}/${a.id}`);
			return false;
		});
	return { test: t, dropped };
};

const installTests = async (state, target) => {
	const { parseTest } = await agentests(state);
	const src = path.join(state.out, 'tests');
	const dst = testsIn(target);
	fs.rmSync(dst, { recursive: true, force: true });
	fs.mkdirSync(dst, { recursive: true });
	const dropped = [];
	for (const id of fs.readdirSync(src)) {
		const from = path.join(src, id);
		if (!fs.existsSync(path.join(from, 'test.yaml'))) continue;
		fs.cpSync(from, path.join(dst, id), { recursive: true });
		if (state.mode === 'keyless') {
			const k = keylessCopy(parseTest(fs.readFileSync(path.join(from, 'test.yaml'), 'utf8')));
			dropped.push(...k.dropped);
			// YAML is a superset of JSON, so the stripped Test is written as JSON.
			if (k.test.assert.length)
				fs.writeFileSync(path.join(dst, id, 'test.yaml'), JSON.stringify(k.test, null, 2) + '\n');
			else fs.rmSync(path.join(dst, id), { recursive: true });
		}
	}
	fs.copyFileSync(
		path.join(state.out, 'agentests.config.yaml'),
		path.join(target, 'agentests.config.yaml')
	);
	fs.writeFileSync(
		path.join(path.dirname(dst), INSTALLED),
		'Copied by agentests-audit; the originals are in the output folder.\n'
	);
	return dropped;
};

/** Copies the Tests the agent wrote to the output folder, unless the worktree holds a copy installed by replay. */
const snapshotTests = (state) => {
	const from = testsIn(state.worktree);
	if (fs.existsSync(path.join(path.dirname(from), INSTALLED))) return;
	if (!fs.existsSync(from) || !fs.readdirSync(from).length)
		die(`no Tests in ${from}: write them there first (see SKILL.md, step 3)`);
	const to = path.join(state.out, 'tests');
	fs.rmSync(to, { recursive: true, force: true });
	fs.cpSync(from, to, { recursive: true });
};

// ---- setup ----

const setup = () => {
	const repo = path.resolve(opt('repo', '.'));
	const top = git(repo, 'rev-parse', '--show-toplevel')?.trim();
	if (!top) die(`${repo} is not inside a git repository`);
	const major = Number(process.versions.node.split('.')[0]);
	if (major < 22) die(`agentests needs Node 22 or later; this is Node ${process.versions.node}`);
	const name = path.basename(top);
	const stamp = new Date().toISOString().slice(0, 10);
	const out = path.resolve(opt('out', path.join(os.tmpdir(), `agentests-audit-${name}-${stamp}`)));
	const mode = opt('keys') ? 'keys' : 'keyless';
	fs.mkdirSync(out, { recursive: true });

	const tools = path.join(out, 'tools');
	if (!fs.existsSync(path.join(tools, 'node_modules', 'agentests'))) {
		fs.mkdirSync(tools, { recursive: true });
		const r = run(
			'npm',
			['install', '--prefix', tools, '--no-audit', '--no-fund', '--loglevel=error', 'agentests@^1'],
			{ stdio: 'inherit' }
		);
		if (r.status !== 0) die('npm install agentests failed');
	}

	const worktree = path.join(out, 'worktree');
	if (!fs.existsSync(worktree)) {
		const r = run('git', ['-C', top, 'worktree', 'add', '--detach', worktree, 'HEAD']);
		if (r.status !== 0) die(`git worktree add failed: ${r.stderr.trim()}`);
	}

	const repoConfig = path.join(top, 'agentests.config.yaml');
	const config =
		mode === 'keys' && fs.existsSync(repoConfig)
			? fs.readFileSync(repoConfig, 'utf8')
			: [
					'# Written by agentests-audit.',
					'decision:',
					'  api: openai',
					'  url: https://api.openai.com/v1',
					'  model: gpt-6-luna',
					'  apiKeyEnv: OPENAI_API_KEY',
					'reasoning:',
					'  api: anthropic',
					'  url: https://api.anthropic.com/v1',
					'  model: claude-sonnet-5-5',
					'  apiKeyEnv: ANTHROPIC_API_KEY',
					'select:',
					'  threshold: 0.5',
					'assert:',
					'  threshold: 0.5',
					''
				].join('\n');
	fs.writeFileSync(path.join(out, 'agentests.config.yaml'), config);
	fs.copyFileSync(
		path.join(out, 'agentests.config.yaml'),
		path.join(worktree, 'agentests.config.yaml')
	);
	fs.mkdirSync(testsIn(worktree), { recursive: true });

	const slug = run('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], {
		cwd: top
	});
	writeJson(path.join(out, 'audit.json'), {
		repo: top,
		slug: slug.status === 0 ? slug.stdout.trim() : null,
		worktree,
		tools,
		mode,
		createdAt: new Date().toISOString()
	});
	console.log(`out:      ${out}`);
	console.log(`worktree: ${worktree}  (write Tests in .agents/tests/ here)`);
	console.log(
		`mode:     ${mode}${mode === 'keyless' ? ' (grep and glob only; you judge the candidates)' : ''}`
	);
	console.log(
		`github:   ${slug.status === 0 ? slug.stdout.trim() : 'not found: replay will use first-parent history instead of merged PRs'}`
	);
	console.log(
		`agentests: node ${path.join(tools, 'node_modules', 'agentests', 'dist', 'cli', 'index.js')}`
	);
};

// ---- evals ----

const parseEvalOutput = (text) => {
	const results = [];
	let current = null;
	for (const line of text.split('\n')) {
		const name = line.match(/^Eval (.+)$/);
		if (name) current = name[1].trim();
		const verdict = line.match(/^([✓✗]) Expected (\w+), got (\w+)/);
		if (verdict && current)
			results.push({
				eval: current,
				ok: verdict[1] === '✓',
				expected: verdict[2],
				got: verdict[3]
			});
	}
	return results;
};

const readTests = async (state) => {
	const { parseTest } = await agentests(state);
	const tests = {};
	const dir = path.join(state.out, 'tests');
	for (const id of fs.readdirSync(dir)) {
		const f = path.join(dir, id, 'test.yaml');
		if (fs.existsSync(f)) tests[id] = parseTest(fs.readFileSync(f, 'utf8'));
	}
	return tests;
};

/** A message rule's evals, checked here: agentests skips files under .agents/. */
const messageEvals = (state, id, test) => {
	const dir = path.join(state.out, 'tests', id, 'evals');
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((e) => fs.existsSync(path.join(dir, e, 'eval.yaml')))
		.map((e) => {
			const yaml = fs.readFileSync(path.join(dir, e, 'eval.yaml'), 'utf8');
			const expected = yaml.match(/^expect:\s*['"]?(\w+)/m)?.[1];
			const file = path.join(dir, e, MESSAGE_FILE);
			const r = fs.existsSync(file) ? checkMessage(test, fs.readFileSync(file, 'utf8')) : null;
			const got = r === null ? 'skip' : r.length ? 'fail' : 'pass';
			return { eval: e, ok: expected === got, expected, got };
		});
};

const evals = async () => {
	const state = loadState();
	snapshotTests(state);
	const tests = await readTests(state);
	const scratch = fs.mkdtempSync(path.join(state.out, 'evals-'));
	const dropped = await installTests(state, scratch);
	let problems = 0;
	for (const id of fs
		.readdirSync(testsIn(scratch))
		.filter((d) => fs.statSync(path.join(testsIn(scratch), d)).isDirectory())) {
		const message = tests[id] && isMessageTest(tests[id]);
		const r = message ? null : cli(state, ['eval', id], scratch);
		const results = message
			? messageEvals(state, id, tests[id])
			: parseEvalOutput(r.stdout + r.stderr);
		if (!results.length) {
			const tail = r ? (r.stdout + r.stderr).trim().split('\n').slice(-5).join('\n') : 'no evals/';
			console.log(`${id}: no eval results\n${tail}`);
			problems++;
			continue;
		}
		// Keyless: grep must still catch every expected failure and skip what should be skipped.
		// A near miss that grep flags is fine: you judge it. Message rules always run keyless.
		const keyless = state.mode === 'keyless' || message;
		const bad = results.filter((x) =>
			keyless
				? (x.expected === 'fail' && x.got !== 'fail') || (x.expected === 'skip' && x.got !== 'skip')
				: !x.ok
		);
		problems += bad.length;
		const nearMisses = keyless
			? results.filter((x) => x.expected === 'pass' && x.got === 'fail').length
			: 0;
		console.log(
			`${id}${message ? ' (message rule)' : ''}: ${results.length - bad.length}/${results.length} ok${nearMisses ? `, ${nearMisses} near miss(es) left for you to judge` : ''}`
		);
		for (const b of bad) console.log(`  ✗ ${b.eval}: expected ${b.expected}, got ${b.got}`);
	}
	fs.rmSync(scratch, { recursive: true, force: true });
	if (dropped.length) console.log(`\nNot checked keyless (no grep stage): ${dropped.join(', ')}`);
	console.log(
		problems
			? `\n${problems} problem(s): fix the Tests, then run evals again.`
			: '\nAll Tests hold. Next: replay.'
	);
	process.exitCode = problems ? 1 : 0;
};

// ---- replay ----

const isBot = (pr, extra) =>
	!agentName(pr.author, extra, false) && (pr.bot || BOT_NAME.test(pr.author.trim()));

const listPrs = (state, { limit, days, search }) => {
	const since = days ? new Date(Date.now() - days * 864e5).toISOString().slice(0, 10) : null;
	if (state.slug) {
		const query = [search, since && `merged:>=${since}`].filter(Boolean).join(' ');
		const r = run(
			'gh',
			[
				'pr',
				'list',
				'-R',
				state.slug,
				'--state',
				'merged',
				'--limit',
				String(limit),
				...(query ? ['--search', query] : []),
				'--json',
				'number,title,body,url,author,mergeCommit,mergedAt'
			],
			{ cwd: state.repo }
		);
		if (r.status === 0)
			return JSON.parse(r.stdout)
				.filter((p) => p.mergeCommit?.oid)
				.map((p) => ({
					number: p.number,
					title: p.title,
					body: p.body ?? '',
					url: p.url,
					author: p.author?.login ?? 'unknown',
					bot: !!p.author?.is_bot,
					merge: p.mergeCommit.oid,
					mergedAt: p.mergedAt
				}));

		console.error(`gh pr list failed (${r.stderr.trim()}); using first-parent history instead`);
	}
	const log =
		git(
			state.repo,
			'log',
			'--first-parent',
			`-n${limit}`,
			...(since ? [`--since=${since}`] : []),
			'--format=%H%x09%an%x09%cI%x09%s',
			'HEAD'
		) ?? '';
	return log
		.trim()
		.split('\n')
		.filter(Boolean)
		.map((l) => {
			const [merge, author, mergedAt, title] = l.split('\t');
			return { number: null, title, body: '', url: null, author, bot: false, merge, mergedAt };
		});
};

const ensureCommit = (state, oid) => {
	if (
		git(state.repo, 'cat-file', '-e', `${oid}^{commit}`) !== null &&
		git(state.repo, 'cat-file', '-e', `${oid}^1^{commit}`) !== null
	)
		return true;
	git(state.repo, 'fetch', '-q', '--depth=2', 'origin', oid);
	return git(state.repo, 'cat-file', '-e', `${oid}^1^{commit}`) !== null;
};

const patterns = (grep) => (grep === undefined ? [] : Array.isArray(grep) ? grep : [grep]);
const regexes = (grep) =>
	patterns(grep).flatMap((p) => {
		try {
			return [new RegExp(p, 'gm')];
		} catch {
			return [];
		}
	});
const isMessageTest = (test) => patterns(test.select?.glob).includes(MESSAGE_FILE);

/** The 1-based line of a character offset in `text`. */
const lineIndex = (text) => {
	const starts = [0];
	for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
	return (offset) => {
		let lo = 0,
			hi = starts.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (starts[mid] <= offset) lo = mid;
			else hi = mid - 1;
		}
		return lo + 1;
	};
};

/** Each grep match in `text` as the range of lines it covers. */
const matchRanges = (res, text) => {
	const lineAt = lineIndex(text);
	const ranges = [];
	for (const re of res)
		for (const m of text.matchAll(re)) {
			const first = lineAt(m.index);
			const last = lineAt(m.index + Math.max(m[0].length - 1, 0));
			ranges.push(Array.from({ length: last - first + 1 }, (_, k) => first + k));
		}
	return ranges;
};

/**
 * A message rule on one PR message (title, body, merge commit message). null when select.grep skips
 * it, else one entry per assertion whose grep matches. Keyless: only grep runs.
 */
const checkMessage = (test, text) => {
	const sel = regexes(test.select?.grep);
	if (sel.length && !sel.some((re) => text.search(re) !== -1)) return null;
	const lines = text.split('\n');
	return test.assert
		.filter((a) => a.grep !== undefined)
		.flatMap((a) => {
			const nums = [...new Set(matchRanges(regexes(a.grep), text).flat())]
				.filter((n) => lines[n - 1].trim())
				.sort((x, y) => x - y);
			return nums.length
				? [
						{
							assertion: a,
							snippets: nums
								.slice(0, 12)
								.map((n) => ({ line: n, added: true, text: lines[n - 1].trim().slice(0, 240) }))
						}
					]
				: [];
		});
};

/** Line numbers (at the merge commit) of every line the PR added, per file. Renames are not additions. */
const addedByFile = (state, pr) => {
	const diff =
		git(
			state.repo,
			'diff',
			'-U0',
			'-M',
			'--no-color',
			'--no-ext-diff',
			`${pr.merge}^1`,
			pr.merge
		) ?? '';
	const files = new Map();
	let added = null;
	let line = 0;
	let prev = '';
	for (const l of diff.split('\n')) {
		if (l.startsWith('diff --git')) added = null;
		else if (l.startsWith('+++ ') && prev.startsWith('--- ')) {
			const p = l.slice(4);
			added = p === '/dev/null' ? null : new Set();
			if (added) files.set(p.replace(/^b\//, ''), added);
		} else {
			const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
			if (h) line = Number(h[1]);
			else if (added && l.startsWith('+')) added.add(line++);
		}
		prev = l;
	}
	return files;
};

/** Fallback for a path the whole-PR diff didn't name plainly (quoted names). */
const addedLines = (state, pr, file) => {
	const diff = git(state.repo, 'diff', '-U0', `${pr.merge}^1`, pr.merge, '--', file) ?? '';
	const added = new Set();
	let line = 0;
	for (const l of diff.split('\n')) {
		const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
		if (h) line = Number(h[1]);
		else if (l.startsWith('+') && !l.startsWith('+++')) added.add(line++);
	}
	return added;
};

/**
 * What the PR added that the assertion's grep matches: each match in the file at the merge commit
 * that covers an added line, shown as those lines. A PR that removes one violation and adds another
 * in the same file still counts. Without a grep, the first added lines are shown instead.
 */
const addedMatches = (text, added, res) => {
	const lines = text.split('\n');
	const show = (nums) =>
		nums.map((n) => ({
			line: n,
			added: added.has(n),
			text: (lines[n - 1] ?? '').trim().slice(0, 240)
		}));
	if (!res.length) return { touched: true, snippets: show([...added].slice(0, 12)) };
	const hits = new Set();
	let touched = false;
	for (const range of matchRanges(res, text)) {
		if (!range.some((n) => added.has(n))) continue;
		touched = true;
		// A long match (a function down to its import) shows its first line and its last three.
		(range.length > 4 ? [range[0], ...range.slice(-3)] : range).forEach((n) => hits.add(n));
	}
	return { touched, snippets: show([...hits].sort((a, b) => a - b).slice(0, 12)) };
};

const parseFindings = (text) => {
	const out = [];
	for (const line of text.split('\n')) {
		const f = line.split(/ {2,}/);
		if (f.length >= 3 && /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(f[1]))
			out.push({
				path: f[0].trim(),
				test: f[1].split('/')[0],
				assertion: f[1].split('/')[1],
				error: f.slice(2).join('  ').trim()
			});
	}
	return out;
};

const replay = async () => {
	const state = loadState();
	const limit = Number(opt('prs', 200));
	const search = typeof opt('search') === 'string' ? opt('search') : undefined;
	// A --search with its own merged: range sets the window; otherwise the last 30 days.
	const days = opt('days') ? Number(opt('days')) : search?.includes('merged:') ? null : 30;
	const extra = parseAgents();
	snapshotTests(state);
	const tests = await readTests(state);
	const messageTests = Object.entries(tests).filter(([, t]) => isMessageTest(t));
	const codeTests = Object.keys(tests).length - messageTests.length;
	const prs = listPrs(state, { limit, days, search });
	if (!prs.length) die('no merged PRs or commits found');
	const times = prs.map((p) => Date.parse(p.mergedAt)).filter(Number.isFinite);
	const capped = prs.length >= limit;
	const spanDays =
		!capped && days
			? days
			: Math.max(1, Math.round(((Math.max(...times) - Math.min(...times)) / 864e5) * 10) / 10);
	console.log(
		`Replaying ${prs.length} ${state.slug ? 'merged PRs' : 'commits'}${days ? ` from the last ${days} days` : ''}${capped ? ` (capped at ${limit}: --prs raises it)` : ''} against ${Object.keys(tests).length} Tests (${state.mode})`
	);

	const start = git(state.worktree, 'rev-parse', 'HEAD').trim();
	const results = [];
	const candidates = [];
	let dropped = [];
	for (const [i, pr] of prs.entries()) {
		const { body, ...meta } = pr;
		const label = pr.number ? `#${pr.number}` : pr.merge.slice(0, 8);
		if (isBot(pr, extra)) {
			results.push({
				...meta,
				type: 'bot',
				agent: null,
				reason: null,
				status: 'bot',
				note: 'bot PR: listed, not checked'
			});
			console.log(`${i + 1}/${prs.length} ${label} bot (${pr.author}): not checked`);
			continue;
		}
		if (!ensureCommit(state, pr.merge)) {
			results.push({
				...meta,
				...classify(pr, { body, commits: prCommits(state, pr) }, extra),
				status: 'skipped',
				note: 'commit or parent not available locally (shallow clone?)'
			});
			console.log(`${i + 1}/${prs.length} ${label} skipped: commit not available`);
			continue;
		}
		const mergeMessage = git(state.repo, 'log', '-1', '--format=%B', pr.merge) ?? '';
		const commitMessages =
			git(state.repo, 'log', '-n200', '--format=%B', `${pr.merge}^1..${pr.merge}`) ?? mergeMessage;
		const who = classify(pr, { body, messages: commitMessages, commits: prCommits(state, pr) }, extra);
		const t0 = Date.now();
		let r = { status: 0, stdout: '', stderr: '' };
		if (codeTests) {
			const co = run('git', ['-C', state.worktree, 'checkout', '-q', '-f', '--detach', pr.merge]);
			if (co.status !== 0) {
				results.push({
					...meta,
					...who,
					status: 'skipped',
					note: `checkout failed: ${co.stderr.trim()}`
				});
				continue;
			}
			dropped = await installTests(state, state.worktree);
			r = cli(state, ['run', '--base', `${pr.merge}^1`], state.worktree);
		}
		const secs = (Date.now() - t0) / 1000;
		const output = (r.stdout ?? '') + (r.stderr ?? '');
		const error =
			r.status === 2 || r.error
				? (output.match(/^Error:.*$/m)?.[0] ?? r.error?.message ?? `exit ${r.status}`)
				: null;
		let added = 0;
		const push = (f, test, assertion, kind, snippets) => {
			added++;
			candidates.push({
				id: `${label}:${f.path}:${f.test}/${f.assertion}`,
				pr: pr.number,
				merge: pr.merge,
				url: pr.url,
				path: f.path,
				test: f.test,
				assertion: f.assertion,
				rule: test.description,
				check: assertion.decide ?? assertion.reason ?? assertion.description,
				error: f.error,
				kind,
				snippets,
				verdict: null,
				note: ''
			});
		};
		const files = (r.stdout ?? '').trim() ? addedByFile(state, pr) : new Map();
		for (const f of parseFindings(r.stdout ?? '')) {
			const assertion = tests[f.test]?.assert.find((a) => a.id === f.assertion);
			if (!assertion) continue;
			const res = regexes(assertion.grep);
			const text = git(state.repo, 'show', `${pr.merge}:${f.path}`) ?? '';
			const m = addedMatches(text, files.get(f.path) ?? addedLines(state, pr, f.path), res);
			if (res.length && !m.touched) continue;
			push(f, tests[f.test], assertion, res.length ? 'new' : 'unclassified', m.snippets);
		}
		const message = [pr.number ? `${pr.title}\n\n${body}` : '', mergeMessage]
			.filter(Boolean)
			.join('\n\n');
		for (const [id, test] of messageTests)
			for (const hit of checkMessage(test, message) ?? [])
				push(
					{ path: MESSAGE_FILE, test: id, assertion: hit.assertion.id, error: hit.assertion.error },
					test,
					hit.assertion,
					'message',
					hit.snippets
				);
		results.push({
			...meta,
			...who,
			status: error ? 'error' : 'ok',
			exit: r.status,
			secs,
			error,
			candidates: added
		});
		console.log(
			`${i + 1}/${prs.length} ${label} ${error ? `error: ${error}` : `${added} candidate(s)`} ${secs.toFixed(1)}s${who.agent ? ` [${who.agent}]` : ''}`
		);
	}
	run('git', ['-C', state.worktree, 'checkout', '-q', '-f', '--detach', start]);
	// Keep verdicts already given to the same candidates in an earlier replay.
	const previous = path.join(state.out, 'candidates.json');
	if (fs.existsSync(previous)) {
		const judged = new Map(
			readJson(previous)
				.candidates.filter((c) => c.verdict)
				.map((c) => [c.id, c])
		);
		for (const c of candidates) {
			const old = judged.get(c.id);
			if (old) Object.assign(c, { verdict: old.verdict, note: old.note });
		}
	}
	// Put the Tests as written back, so they can be edited and replayed again.
	fs.rmSync(testsIn(state.worktree), { recursive: true, force: true });
	fs.rmSync(path.join(state.worktree, '.agents', INSTALLED), { force: true });
	fs.cpSync(path.join(state.out, 'tests'), testsIn(state.worktree), { recursive: true });
	writeJson(path.join(state.out, 'candidates.json'), {
		slug: state.slug,
		repo: state.repo,
		mode: state.mode,
		replayedAt: new Date().toISOString(),
		window: {
			days,
			limit,
			search: search ?? null,
			spanDays,
			from: times.length ? new Date(Math.min(...times)).toISOString() : null,
			to: times.length ? new Date(Math.max(...times)).toISOString() : null
		},
		extraAgents: [...extra],
		tests: Object.entries(tests).map(([id, t]) => ({
			id,
			title: t.title,
			description: t.description,
			message: isMessageTest(t)
		})),
		notCheckedKeyless: dropped,
		prs: results,
		candidates
	});
	const types = ['agent', 'person', 'bot'].map(
		(t) => `${results.filter((p) => p.type === t).length} ${t}`
	);
	const open = candidates.filter((c) => !c.verdict).length;
	console.log(`\nPRs by author: ${types.join(', ')} (bot PRs are listed, not checked).`);
	console.log(
		`${candidates.length} candidate violation(s) added by the PRs, ${open} still to judge. Judge each in ${path.join(state.out, 'candidates.json')} (see SKILL.md, step 6).`
	);
};

// ---- report ----

const RULE_STATUSES = ['enforced', 'checked', 'unchecked', 'process', 'vague'];

const report = () => {
	const state = loadState();
	const file = path.join(state.out, 'candidates.json');
	if (!fs.existsSync(file)) die('no candidates.json: run replay first');
	const rulesFile = path.join(state.out, 'rules.json');
	if (!fs.existsSync(rulesFile))
		die('no rules.json: classify every rule first (see SKILL.md, step 2)');
	const rules = readJson(rulesFile);
	if (!Array.isArray(rules) || !rules.length) die('rules.json must be a non-empty list of rules');
	const badRule = rules.find((r) => !RULE_STATUSES.includes(r.status));
	if (badRule)
		die(
			`rules.json: ${badRule.source ?? '?'} has status "${badRule.status}"; use one of ${RULE_STATUSES.join(', ')}`
		);
	const data = readJson(file);
	const unjudged = data.candidates.filter(
		(c) => c.verdict !== 'violation' && c.verdict !== 'false-alarm'
	);
	if (unjudged.length)
		die(
			`${unjudged.length} candidate(s) still have no verdict ("violation" or "false-alarm"): ${unjudged
				.slice(0, 3)
				.map((c) => c.id)
				.join(', ')}`
		);

	const typeOf = (p) => p.type ?? (p.agent ? 'agent' : 'person');
	const checked = data.prs.filter((p) => p.status === 'ok');
	const bots = data.prs.filter((p) => typeOf(p) === 'bot');
	const violations = data.candidates.filter((c) => c.verdict === 'violation');
	const byPr = new Map();
	for (const v of violations) byPr.set(v.merge, [...(byPr.get(v.merge) ?? []), v]);
	const broke = checked.filter((p) => byPr.has(p.merge));
	const group = (type) => {
		const prs = checked.filter((p) => typeOf(p) === type);
		const bad = prs.filter((p) => byPr.has(p.merge));
		const count = bad.reduce((n, p) => n + byPr.get(p.merge).length, 0);
		return {
			prs,
			bad,
			count,
			rate: prs.length ? Math.round((100 * bad.length) / prs.length) : null
		};
	};
	const agents = group('agent');
	const people = group('person');
	const falseAlarms = data.candidates.filter((c) => c.verdict === 'false-alarm');
	const alarmsByTest = falseAlarms.reduce(
		(m, c) => m.set(c.test, (m.get(c.test) ?? 0) + 1),
		new Map()
	);
	const prLink = (p) =>
		p.number && data.slug
			? `[#${p.number}](https://github.com/${data.slug}/pull/${p.number})`
			: `\`${p.merge.slice(0, 8)}\``;
	const where = (v) => {
		const s = v.snippets.find((x) => x.added) ?? v.snippets[0];
		if (v.kind === 'message') return `PR message${s ? `, line ${s.line}` : ''}`;
		return `\`${v.path}${s ? `:${s.line}` : ''}\``;
	};
	const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
	const who = (p) => p.author.replace(/^app\//, '');
	const name = data.slug ?? path.basename(data.repo);
	const ruleCount = (s) => rules.filter((r) => r.status === s).length;
	const codeRules = rules.length - ruleCount('process');
	const unenforced = ruleCount('checked') + ruleCount('unchecked') + ruleCount('vague');
	const groupLine = (label, g) =>
		g.prs.length
			? `${label}: ${g.bad.length} of ${plural(g.prs.length, 'PR')} (${g.rate}%).`
			: `${label}: no PRs.`;
	const spanDays = data.window?.spanDays ?? 30;
	const perMonth = Math.round((agents.prs.length / spanDays) * 30);
	const monthly = agents.prs.length ? (perMonth * agents.count) / agents.prs.length : 0;
	const monthlyText =
		monthly > 0 && monthly < 1
			? 'less than one violation'
			: plural(Math.round(monthly), 'violation');
	const botAuthors = bots.reduce((m, p) => m.set(who(p), (m.get(who(p)) ?? 0) + 1), new Map());
	const agentNames = agents.prs.reduce(
		(m, p) => m.set(p.agent, (m.get(p.agent) ?? 0) + 1),
		new Map()
	);
	const counts = (m) => [...m].map(([k, n]) => `${k} (${n})`).join(', ');
	const cell = (g) => [g.prs.length, g.bad.length, g.rate === null ? 'n/a' : `${g.rate}%`, g.count];
	const w = data.window;
	const windowText = w
		? `${w.from?.slice(0, 10) ?? '?'} to ${w.to?.slice(0, 10) ?? '?'}${w.days ? `, the last ${w.days} days` : ''}${data.prs.length >= w.limit ? `, capped at ${w.limit} PRs` : ''}${w.search ? `, search \`${w.search}\`` : ''}`
		: `the last ${data.prs.length} PRs`;

	const lines = [
		`# Rules audit: ${name}`,
		'',
		`**${unenforced} of ${plural(codeRules, 'code rule')} in the rules files ${unenforced === 1 ? 'is' : 'are'} enforced by nothing.** Checked here: ${ruleCount('checked')}. Checkable but not checked: ${ruleCount('unchecked')}. Too vague to check: ${ruleCount('vague')}. Already enforced by a linter, formatter, CI or type checker: ${ruleCount('enforced')}.${ruleCount('process') ? ` Process rules, left aside: ${ruleCount('process')}.` : ''}`,
		'',
		`**${broke.length} of ${checked.length} merged PRs broke at least one of the repository's own rules, with ${plural(violations.length, 'violation')} in total.** ${groupLine('Agents', agents)} ${groupLine('People', people)}${bots.length ? ` ${plural(bots.length, 'bot PR')} listed apart, not checked.` : ''}`,
		...(agents.prs.length
			? [
					'',
					`At your rate, ${plural(perMonth, 'agent PR')} a month means about ${monthlyText} merged a month.`
				]
			: []),
		'',
		'## Violations',
		''
	];
	if (!broke.length) lines.push('None found.', '');
	else {
		lines.push('| PR | Author | Rule | Where | What |', '| --- | --- | --- | --- | --- |');
		for (const p of broke)
			for (const v of byPr.get(p.merge))
				lines.push(
					`| ${prLink(p)} | ${typeOf(p) === 'agent' ? `${who(p)} (agent: ${p.agent})` : who(p)} | ${v.test} | ${where(v)} | ${(v.note || v.error).replace(/\|/g, '\\|')} |`
				);
		lines.push('');
	}
	lines.push(
		'## By author',
		'',
		'| Author | PRs | Broke a rule | Rate | Violations |',
		'| --- | --- | --- | --- | --- |',
		`| Agents | ${cell(agents).join(' | ')} |`,
		`| People | ${cell(people).join(' | ')} |`,
		`| Bots (not checked) | ${bots.length} | | | |`,
		'',
		...(agentNames.size ? [`Agents: ${counts(agentNames)}.`, ''] : []),
		...(agents.prs.length
			? [`Agent PRs by reason: ${counts(new Map(reasonCounts(agents.prs)))}.`, '']
			: []),
		...(botAuthors.size ? [`Bots: ${counts(botAuthors)}.`, ''] : []),
		'## Rules checked',
		'',
		...data.tests.map((t) => `- **${t.id}**${t.message ? ' (PR message)' : ''}: ${t.description}`),
		''
	);
	const open = rules.filter((r) => r.status === 'unchecked' || r.status === 'vague');
	if (open.length)
		lines.push(
			'## Rules nothing enforces yet',
			'',
			...open.map((r) => `- \`${r.source}\` (${r.status}): ${r.text}`),
			''
		);
	lines.push(
		'## How this was checked',
		'',
		`- Each rule was compiled into an [agentests](https://github.com/feuersteiner/agentests) Test and proved on its own eval cases before the replay.`,
		`- Merged PRs from ${windowText}: ${data.prs.length} in total. Each merge commit was checked against its parent, and only violations on lines the PR added count. Violations already in the touched files are left out.`,
		"- Authors: a PR is an agent PR when a coding agent opened it (login), its merge or commit messages carry an agent co-author trailer or a \"Generated with\" line (trailer), its body carries a coding agent's marker such as Cursor's or a Devin session link (body marker), or a coding agent authored or co-authored one of its own commits (commit co-author). Bot PRs (dependency, release, docs and sync bots) are listed but not checked.",
		...(data.tests.some((t) => t.message)
			? ["- PR message rules were checked against each PR's title, body and merge commit message."]
			: []),
		...(agents.prs.length
			? [
					`- The monthly figure: ${agents.count} violations in ${agents.prs.length} agent PRs, times ${perMonth} agent PRs per 30 days (${agents.prs.length} in ${spanDays} days).`
				]
			: []),
		data.mode === 'keyless'
			? '- Keyless mode: grep and glob picked the candidates without calling a model, and the coding agent running the audit judged each one by reading the added lines against the rule.'
			: '- The Tests ran as written, with their model stages; each finding was then confirmed by reading the added lines.',
		`- False alarms: ${falseAlarms.length}${alarmsByTest.size ? ` (${[...alarmsByTest].map(([t, n]) => `${t}: ${n}`).join(', ')})` : ''}. A rule with many false alarms needs a narrower check before it blocks commits.`,
		...(data.notCheckedKeyless?.length
			? [`- Not checked in keyless mode (no grep stage): ${data.notCheckedKeyless.join(', ')}.`]
			: []),
		...(checked.length + bots.length < data.prs.length
			? [
					`- ${data.prs.length - checked.length - bots.length} PR(s) could not be checked: ${data.prs
						.filter((p) => p.status !== 'ok' && p.status !== 'bot')
						.map((p) => `${prLink(p)} (${p.error ?? p.note})`)
						.join('; ')}.`
				]
			: []),
		'- A coding agent judged the candidates. Confirm each violation before sharing this report.',
		'',
		'## Keep these rules from being broken again',
		'',
		`The Tests are in \`${path.join(state.out, 'tests')}\`. To run them on every commit, copy them to \`.agents/tests/\` in the repository and run \`npx agentests init\`.`,
		''
	);
	const reportFile = path.join(state.out, 'AUDIT.md');
	fs.writeFileSync(reportFile, lines.join('\n'));
	console.log(
		lines
			.slice(2, agents.prs.length ? 7 : 5)
			.filter(Boolean)
			.join('\n')
	);
	console.log(`\nReport: ${reportFile}`);
};

// ---- cleanup ----

const cleanup = () => {
	const state = loadState();
	run('git', ['-C', state.repo, 'worktree', 'remove', '--force', state.worktree]);
	console.log(`Removed the worktree. Report and Tests stay in ${state.out}.`);
};

// ---- classify: the author check on a JSON list of PRs, without GitHub ----

const classifyFile = () => {
	const input = opt('input');
	if (!input || input === true) die('pass --input prs.json');
	const extra = parseAgents();
	const prs = readJson(input).map((p) => ({ ...p, ...classify(p, p, extra) }));
	for (const p of prs)
		console.log(`${p.id ?? p.author}  ${p.type}${p.agent ? `  ${p.agent}  ${p.reason}` : ''}`);
	const reasons = reasonCounts(prs.filter((p) => p.type === 'agent'));
	console.log(
		`\nAgent PRs by reason: ${reasons.map(([r, n]) => `${r} (${n})`).join(', ') || 'none'}.`
	);
};

const commands = { setup, evals, replay, report, cleanup, classify: classifyFile };
if (!commands[command]) {
	console.log(
		'Usage: node audit.mjs <setup|evals|replay|report|cleanup|classify> [--out DIR] [--repo .] [--keys] [--days 30] [--prs 200] [--agents a,b] [--input prs.json]'
	);
	process.exit(command ? 2 : 0);
}
await commands[command]();

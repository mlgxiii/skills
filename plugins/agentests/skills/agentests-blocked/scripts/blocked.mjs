#!/usr/bin/env node
// agentests-blocked: explains a commit the agentests pre-commit hook blocked, and records false alarms.
//
//   node blocked.mjs show        [--repo .] [--from FILE|-] [--keys] [--tests DIR]
//   node blocked.mjs false-alarm --test ID --assertion ID --path FILE --reason TEXT [--by human|agent] [--commit SHA] [--repo .]
//   node blocked.mjs bin         [--repo .]
//
// show: parses the hook's findings (from --from, a saved copy of the hook output, or stdin with -) or, without
// --from, checks the staged files again. Keyless by default: model stages are skipped and grep matches are
// candidates to judge; --keys runs the Tests as written with the keys from the repository's .env.
// For each finding it prints the rule (TEST.md), the staged lines that match, and the Test's error.
// false-alarm: appends a record to .agents/overrides.jsonl and adds the staged file as a near-miss `pass`
// eval to the Test. It never commits, and never bypasses the hook.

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
	console.error(`agentests-blocked: ${msg}`);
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

const parseFindings = (text) =>
	text.split('\n').flatMap((line) => {
		const f = line.split(/ {2,}/);
		if (f.length < 3 || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(f[1])) return [];
		const [test, assertion] = f[1].split('/');
		return [{ path: f[0].trim(), test, assertion, error: f.slice(2).join('  ').trim() }];
	});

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

/**
 * The lines behind a finding: grep matches in the new text, marked added when the change added them, and
 * whether the change added the violation at all (more matches than before) or it was already there.
 */
const offending = (assertion, before, after, added) => {
	const lines = after.split('\n');
	const res = regexes(assertion?.grep);
	if (!res.length) return { kind: 'unclassified', lines: [...added].slice(0, 12).map((n) => ({ line: n, added: true, text: lines[n - 1] ?? '' })) };
	const kind = countMatches(res, after) > countMatches(res, before) ? 'new' : 'pre-existing';
	const ranges = matchedLines(after, res);
	const touching = ranges.filter((r) => r.some((n) => added.has(n)));
	const nums = [...new Set((touching.length ? touching : ranges).flat())].sort((a, b) => a - b).slice(0, 12);
	return { kind, lines: nums.map((n) => ({ line: n, added: added.has(n), text: (lines[n - 1] ?? '').slice(0, 240) })) };
};

// ---- show ----

const ruleText = (folder) => {
	const f = path.join(folder, 'TEST.md');
	return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : '';
};

const show = async () => {
	const repo = path.resolve(opt('repo', '.'));
	const top = git(repo, 'rev-parse', '--show-toplevel')?.trim();
	if (!top) die(`${repo} is not inside a git repository`);
	withKeys(top);
	const { lib } = findAgentests(top);
	const tests = await loadTests(lib, path.resolve(top, opt('tests', '.agents/tests')));
	const byId = new Map(tests.map((t) => [t.id, t]));
	const from = opt('from');
	let findings;
	let note;
	if (typeof from === 'string') {
		findings = parseFindings(fs.readFileSync(from === '-' ? 0 : from, 'utf8'));
		note = `Findings from the hook output (${from === '-' ? 'stdin' : from}).`;
	} else {
		const staged = (git(top, 'diff', '--cached', '--name-only', '-z', '--diff-filter=d') ?? '').split('\0').filter(Boolean);
		const files = staged.map((p) => ({ path: p, text: git(top, 'show', `:${p}`) ?? '' }));
		const r = await check(lib, top, tests, files);
		findings = r.findings;
		note =
			r.mode === 'keyless'
				? `Checked ${files.length} staged file(s) keyless: grep matches only; the model stages did not run, so judge each one.${r.dropped.length ? ` Not checked keyless (no grep): ${r.dropped.join(', ')}.` : ''}`
				: `Checked ${files.length} staged file(s) with the Tests as written.`;
	}
	console.log(note);
	if (!findings.length) {
		console.log('No findings: the staged files pass.');
		return;
	}
	const head = git(top, 'rev-parse', '--verify', '-q', 'HEAD') !== null;
	console.log(`${findings.length} finding(s).\n`);
	for (const [i, f] of findings.entries()) {
		const test = byId.get(f.test);
		const assertion = test?.assert.find((a) => a.id === f.assertion);
		const after = git(top, 'show', `:${f.path}`) ?? (fs.existsSync(path.join(top, f.path)) ? fs.readFileSync(path.join(top, f.path), 'utf8') : '');
		const before = head ? (git(top, 'show', `HEAD:${f.path}`) ?? '') : '';
		const added = addedLines(git(top, 'diff', '--cached', '-U0', '--', f.path) ?? '');
		const o = offending(assertion, before, after, added);
		console.log(`## ${i + 1}. ${f.path}  ${f.test}/${f.assertion}`);
		console.log(`Error: ${f.error || assertion?.error || ''}`);
		console.log(
			o.kind === 'pre-existing'
				? 'Already in the file before this commit: the commit did not add it (agentests checks whole files).'
				: o.kind === 'new'
					? 'Added by this commit.'
					: 'No grep on this assertion: the lines below are what this commit added.'
		);
		for (const l of o.lines) console.log(`  ${String(l.line).padStart(5)}${l.added ? ' +' : '  '} ${l.text}`);
		console.log(test ? `Rule (${path.relative(top, path.join(test.folder, 'TEST.md'))}):` : `Rule: Test ${f.test} not found.`);
		if (test) console.log(ruleText(test.folder).replace(/^/gm, '  > '));
		console.log('');
	}
	console.log('Next: fix the code (only if the user asks), or record a false alarm with `blocked.mjs false-alarm`.');
	process.exitCode = 1;
};

// ---- false-alarm ----

const falseAlarm = async () => {
	const repo = path.resolve(opt('repo', '.'));
	const top = git(repo, 'rev-parse', '--show-toplevel')?.trim();
	if (!top) die(`${repo} is not inside a git repository`);
	const test = opt('test');
	const assertion = opt('assertion');
	const file = opt('path');
	const reason = opt('reason');
	const by = opt('by', 'human');
	for (const [k, v] of Object.entries({ test, assertion, path: file, reason }))
		if (typeof v !== 'string' || !v.trim()) die(`pass --${k}`);
	if (by !== 'human' && by !== 'agent') die('--by is human or agent');
	const folder = path.join(top, '.agents', 'tests', test);
	if (!fs.existsSync(path.join(folder, 'test.yaml'))) die(`no Test ${test} in .agents/tests/`);
	const text = git(top, 'show', `:${file}`) ?? (fs.existsSync(path.join(top, file)) ? fs.readFileSync(path.join(top, file), 'utf8') : null);
	if (text === null) die(`${file} is neither staged nor on disk`);

	const record = { at: new Date().toISOString(), test, assertion, path: file, reason, by };
	const commit = opt('commit');
	if (typeof commit === 'string') record.commit = commit;
	const log = path.join(top, '.agents', 'overrides.jsonl');
	fs.mkdirSync(path.dirname(log), { recursive: true });
	fs.appendFileSync(log, JSON.stringify(record) + '\n');

	// The near miss: the file as staged, at its real path, expected to pass. The Test fails it today, so its
	// evals now show one mismatch until the Test is tuned; that is the point.
	const base = `near-miss-${path.basename(file).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9-]+/g, '-').toLowerCase()}`;
	let name = base;
	for (let n = 2; fs.existsSync(path.join(folder, 'evals', name)); n++) name = `${base}-${n}`;
	const evalDir = path.join(folder, 'evals', name);
	fs.mkdirSync(path.dirname(path.join(evalDir, file)), { recursive: true });
	fs.writeFileSync(path.join(evalDir, file), text);
	fs.writeFileSync(
		path.join(evalDir, 'eval.yaml'),
		`# Near miss recorded by agentests-blocked on ${record.at.slice(0, 10)} (${assertion}): ${reason.replace(/\n/g, ' ')}\nexpect: pass\n`
	);
	console.log(`Recorded the override in ${path.relative(top, log)}.`);
	console.log(`Added near-miss eval ${path.relative(top, evalDir)} (expect: pass).`);
	console.log(`If ${test} still fails this file, \`npx agentests eval ${test}\` now shows the mismatch, and the hook keeps blocking it until the Test is tuned.`);
	console.log('To commit past the hook yourself, after checking the finding: git commit --no-verify');
};

const bin = () => console.log(findAgentests(path.resolve(opt('repo', '.'))).bin);

const commands = { show, 'false-alarm': falseAlarm, bin };
if (!commands[command]) {
	console.log('Usage: node blocked.mjs <show|false-alarm|bin> [--repo .] [--from FILE|-] [--keys] [--test ID --assertion ID --path FILE --reason TEXT]');
	process.exit(command ? 2 : 0);
}
await commands[command]();

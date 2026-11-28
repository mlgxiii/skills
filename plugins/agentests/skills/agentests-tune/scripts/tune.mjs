#!/usr/bin/env node
// agentests-tune: cut a Test's false alarms without losing what it should catch. Works on a copy of
// one Test in an output folder; the repository changes only with `apply`, when the user asks.
//
//   node tune.mjs start    --tests .agents/tests --test ID [--repo .] [--out DIR]
//   node tune.mjs findings --out DIR [--base REF]
//   node tune.mjs gather   --out DIR [--overrides FILE] [--candidates FILE] [--verdicts FILE]
//   node tune.mjs prove    --out DIR [--keys]
//   node tune.mjs measure  --out DIR
//   node tune.mjs apply    --out DIR
//
// Keyless: grep and glob run here and in agentests with its model stages removed, so no key is
// needed. Until agentests reports false alarms itself, this script keeps the judged findings
// (items.json) and turns each into an eval.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

// ---- shared helpers (copied into each agentests skill script, so every skill works on its own) ----

const args = process.argv.slice(2);
const command = args[0];
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = args[i + 1];
	return v === undefined || v.startsWith('--') ? true : v;
};
const die = (msg) => {
	console.error(`${NAME}: ${msg}`);
	process.exit(2);
};
const run = (cmd, argv, o = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const git = (cwd, ...argv) => {
	const r = run('git', ['-C', cwd, ...argv]);
	return r.status === 0 ? r.stdout : null;
};
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, '\t') + '\n');
const list = (v) => (v === undefined || v === null ? [] : [v].flat());
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// agentests: --agentests DIR, $AGENTESTS, the nearest node_modules/agentests, or a cached install in
// the system temp folder (never inside the user's repository).
const AGENTESTS_VERSION = '1.0.1';
const findAgentests = (from) => {
	const tries = [];
	const explicit = opt('agentests', process.env.AGENTESTS);
	if (typeof explicit === 'string') tries.push(explicit);
	for (const start of [from, process.cwd()])
		for (let d = path.resolve(start); ; d = path.dirname(d)) {
			tries.push(path.join(d, 'node_modules', 'agentests'));
			if (d === path.dirname(d)) break;
		}
	const cache = path.join(os.tmpdir(), `agentests-skills-${AGENTESTS_VERSION}`);
	tries.push(path.join(cache, 'node_modules', 'agentests'));
	for (const t of tries) if (fs.existsSync(path.join(t, 'dist', 'index.js'))) return fs.realpathSync(t);
	fs.mkdirSync(cache, { recursive: true });
	const r = run('npm', ['install', '--prefix', cache, '--no-audit', '--no-fund', '--loglevel=error', `agentests@${AGENTESTS_VERSION}`], {
		stdio: ['ignore', 'ignore', 'inherit']
	});
	if (r.status !== 0) die('agentests not found and npm install failed: pass --agentests <dir>');
	return fs.realpathSync(path.join(cache, 'node_modules', 'agentests'));
};
let lib;
const load = (from = '.') => {
	if (lib) return lib;
	const dir = findAgentests(from);
	const req = createRequire(path.join(dir, 'package.json'));
	lib = { dir, YAML: req('yaml'), Minimatch: req('minimatch').Minimatch, bin: path.join(dir, 'dist', 'cli', 'index.js') };
	return lib;
};
const parseYaml = (text) => {
	try {
		return text === null || text === undefined ? null : load().YAML.parse(text);
	} catch {
		return null;
	}
};

// ---- keyless engine: agentests' grep and glob stages, run here so no file is written to the repo ----
// grep: JavaScript RegExp with the 'g' flag, a source fails when any pattern matches at least once.
// glob: minimatch with { dot: true, nonegate: true }. A decide or reason stage can't run keyless.

const IGNORED = /(^|\/)(\.git|\.agents|node_modules)(\/|$)/;
const globCache = new Map();
const globMatch = (globs, p) =>
	list(globs).some((g) => {
		if (!globCache.has(g)) globCache.set(g, new (load().Minimatch)(g, { dot: true, nonegate: true, platform: 'linux' }));
		return globCache.get(g).match(p);
	});
const regex = (p) => {
	try {
		return new RegExp(p, 'g');
	} catch {
		return null;
	}
};
const countGrep = (grep, text) => Math.max(0, ...list(grep).map((p) => (regex(p) ? [...text.matchAll(regex(p))].length : 0)));
const isSelected = (test, p, text) => {
	const s = test.select ?? {};
	return (s.glob === undefined || globMatch(s.glob, p)) && (s.grep === undefined || countGrep(s.grep, text) > 0);
};
/** true / false when the assertion has a grep; null when only a model stage could tell. */
const grepFlags = (assertion, text) => (assertion.grep === undefined ? null : countGrep(assertion.grep, text) > 0);

/** Line ranges of every grep match in `text`, as { first, last } 1-based line numbers. */
const matchRanges = (grep, text) => {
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
	const out = [];
	for (const p of list(grep)) {
		const re = regex(p);
		if (!re) continue;
		for (const m of text.matchAll(re)) out.push({ first: lineAt(m.index), last: lineAt(m.index + Math.max(m[0].length - 1, 0)) });
	}
	return out.sort((a, b) => a.first - b.first);
};

/** Every file of a repository (tracked and untracked, not ignored), or of a revision. */
const repoFiles = (repo, rev) => {
	const out = rev ? git(repo, 'ls-tree', '-r', '-z', '--name-only', rev) : git(repo, 'ls-files', '-z', '--cached', '--others', '--exclude-standard');
	if (out === null) return null;
	return [...new Set(out.split('\0').filter((p) => p && !IGNORED.test(p)))].sort();
};
const readAt = (repo, rev, p) => {
	if (rev) return git(repo, 'show', `${rev}:${p}`);
	try {
		return fs.readFileSync(path.join(repo, p), 'utf8');
	} catch {
		return null;
	}
};

/** Files under `dir`, relative and with forward slashes. */
const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((p) => p.split(path.sep).join('/')).filter((p) => fs.statSync(path.join(dir, p)).isFile()) : []);

/** The Tests in a tests folder: id, parsed test.yaml (null when it does not parse), TEST.md, evals with their files. */
const readTests = (testsDir) => {
	if (!fs.existsSync(testsDir)) return [];
	return fs
		.readdirSync(testsDir)
		.filter((id) => fs.existsSync(path.join(testsDir, id, 'test.yaml')))
		.sort()
		.map((id) => {
			const dir = path.join(testsDir, id);
			const evalsDir = path.join(dir, 'evals');
			const evals = (fs.existsSync(evalsDir) ? fs.readdirSync(evalsDir) : [])
				.filter((e) => fs.existsSync(path.join(evalsDir, e, 'eval.yaml')))
				.sort()
				.map((e) => ({
					id: e,
					expect: parseYaml(fs.readFileSync(path.join(evalsDir, e, 'eval.yaml'), 'utf8'))?.expect ?? null,
					files: walk(path.join(evalsDir, e))
						.filter((p) => p !== 'eval.yaml')
						.map((p) => ({ path: p, text: fs.readFileSync(path.join(evalsDir, e, p), 'utf8') }))
				}));
			const md = path.join(dir, 'TEST.md');
			return { id, dir, test: parseYaml(fs.readFileSync(path.join(dir, 'test.yaml'), 'utf8')), md: fs.existsSync(md) ? fs.readFileSync(md, 'utf8') : '', evals };
		});
};

/** What the Test's grep and glob stages give on an eval: skip, fail, pass, or 'model' when only a model stage could flag it. */
const keylessOutcome = (test, files, assertions = test.assert ?? []) => {
	const selected = files.filter((f) => isSelected(test, f.path, f.text));
	if (!selected.length) return 'skip';
	const flags = selected.flatMap((f) => assertions.map((a) => grepFlags(a, f.text)));
	if (flags.includes(true)) return 'fail';
	return flags.includes(null) ? 'model' : 'pass';
};

const NAME = 'agentests-tune';
const PLACEHOLDER = 'agentests-tune-keyless';
const KEYLESS_CONFIG = [
	'# Written by agentests-tune for a keyless eval run.',
	'decision:',
	'  api: openai',
	'  url: https://api.openai.com/v1',
	'  model: keyless',
	'  apiKeyEnv: OPENAI_API_KEY',
	'reasoning:',
	'  api: anthropic',
	'  url: https://api.anthropic.com/v1',
	'  model: keyless',
	'  apiKeyEnv: ANTHROPIC_API_KEY',
	'select:',
	'  threshold: 0.5',
	'assert:',
	'  threshold: 0.5',
	''
].join('\n');
const MAX_BLOCK = 40;

const loadState = () => {
	const out = opt('out');
	if (!out || out === true) die('pass --out DIR (the folder start printed)');
	const file = path.join(out, 'tune.json');
	if (!fs.existsSync(file)) die(`no tune.json in ${out}: run start first`);
	const state = { out: path.resolve(out), ...readJson(file) };
	load(state.repo);
	return state;
};
const itemsFile = (state) => path.join(state.out, 'items.json');
const readItems = (state) => (fs.existsSync(itemsFile(state)) ? readJson(itemsFile(state)).items : []);
const writeItems = (state, items) => writeJson(itemsFile(state), { test: state.id, items });
const testAt = (state, which) => parseYaml(fs.readFileSync(path.join(state.out, which, state.id, 'test.yaml'), 'utf8')) ?? die(`${which}/${state.id}/test.yaml does not parse`);
const itemId = (id, it) => `${it.label ? `${it.label}:` : ''}${it.path}:${id}/${it.assertion}`;

// ---- start ----

const start = () => {
	const testsDir = opt('tests', '.agents/tests');
	const id = opt('test');
	if (typeof id !== 'string') die('pass --test ID');
	const from = path.resolve(testsDir, id);
	if (!fs.existsSync(path.join(from, 'test.yaml'))) die(`no ${from}/test.yaml`);
	const repo = path.resolve(opt('repo', path.resolve(testsDir, '..', '..')));
	const out = path.resolve(opt('out', path.join(os.tmpdir(), `agentests-tune-${id}`)));
	fs.mkdirSync(out, { recursive: true });
	for (const which of ['before', 'after']) {
		fs.rmSync(path.join(out, which), { recursive: true, force: true });
		fs.cpSync(from, path.join(out, which, id), { recursive: true });
	}
	writeJson(path.join(out, 'tune.json'), { id, tests: path.resolve(testsDir), repo, createdAt: new Date().toISOString() });
	console.log(`out:    ${out}`);
	console.log(`before: ${path.join(out, 'before', id)}  (the Test as it is; never edited)`);
	console.log(`after:  ${path.join(out, 'after', id)}  (edit this copy)`);
	console.log(`repo:   ${repo}`);
};

// ---- findings: run the Test keyless over the repository; the agent judges each one ----

const findings = () => {
	const state = loadState();
	const test = testAt(state, 'before');
	const base = opt('base');
	let files = repoFiles(state.repo);
	if (!files) die(`${state.repo} is not a git repository`);
	if (typeof base === 'string') {
		const changed = new Set((git(state.repo, 'diff', '--name-only', `${base}...HEAD`) ?? '').split('\n').filter(Boolean));
		files = files.filter((f) => changed.has(f));
	}
	const items = readItems(state);
	const known = new Set(items.map((i) => i.id));
	let added = 0;
	for (const p of files) {
		const text = readAt(state.repo, null, p);
		if (text === null || !isSelected(test, p, text)) continue;
		for (const a of test.assert) {
			if (grepFlags(a, text) === false) continue;
			const it = { source: 'run', path: p, assertion: a.id, rev: null, parent: null, lines: null, verdict: null, note: '' };
			it.id = itemId(state.id, it);
			if (known.has(it.id)) continue;
			it.snippets = snippets(text, a, null);
			items.push(it);
			added++;
		}
	}
	writeItems(state, items);
	const open = items.filter((i) => !i.verdict).length;
	console.log(`${plural(added, 'new finding')} from ${plural(files.length, 'file')}; ${open} to judge in ${itemsFile(state)}.`);
	console.log('Set verdict to "violation" or "false-alarm" (with a note) on each, then run gather.');
};

const snippets = (text, assertion, added) => {
	const lines = text.split('\n');
	const ranges = assertion.grep === undefined ? [] : matchRanges(assertion.grep, text);
	const keep = added ? ranges.filter((r) => Array.from({ length: r.last - r.first + 1 }, (_, k) => r.first + k).some((n) => added.includes(n))) : ranges;
	const nums = [...new Set(keep.flatMap((r) => (r.last - r.first > 3 ? [r.first, r.last] : Array.from({ length: r.last - r.first + 1 }, (_, k) => r.first + k))))].sort((a, b) => a - b);
	return nums.slice(0, 12).map((n) => ({ line: n, text: (lines[n - 1] ?? '').trim().slice(0, 240) }));
};

// ---- gather: import overrides and audit verdicts, then write one eval per judged item ----

const gather = () => {
	const state = loadState();
	const before = testAt(state, 'before');
	const items = readItems(state);
	const byId = new Map(items.map((i) => [i.id, i]));
	const put = (it) => {
		it.id = itemId(state.id, it);
		const old = byId.get(it.id);
		if (old) {
			if (old.verdict || !it.verdict) return 0;
			Object.assign(old, { verdict: it.verdict, note: it.note, source: `${old.source}+${it.source}` });
			return 1;
		}
		items.push(it);
		byId.set(it.id, it);
		return 1;
	};
	let imported = 0;
	const overrides = opt('overrides', path.join(state.repo, '.agents', 'overrides.jsonl'));
	if (typeof overrides === 'string' && fs.existsSync(overrides))
		for (const line of fs.readFileSync(overrides, 'utf8').split('\n')) {
			let o;
			try {
				o = JSON.parse(line);
			} catch {
				continue;
			}
			if (o.test !== state.id || !o.path) continue;
			// An override by a person is a false-alarm claim; one by an agent still needs your judgment.
			imported += put({
				source: 'override',
				path: o.path,
				assertion: o.assertion,
				rev: o.commit ?? null,
				parent: null,
				lines: null,
				verdict: o.by === 'human' ? 'false-alarm' : null,
				note: o.reason ?? '',
				by: o.by
			});
		}
	const candidates = opt('candidates');
	if (typeof candidates === 'string') {
		const data = readJson(candidates);
		if (data.repo && path.resolve(data.repo) !== state.repo) console.log(`note: candidates come from ${data.repo}; files are read from there`);
		for (const c of data.candidates.filter((x) => x.test === state.id))
			imported += put({
				source: 'audit',
				label: c.pr ? `#${c.pr}` : c.merge.slice(0, 8),
				path: c.path,
				assertion: c.assertion,
				repo: data.repo ?? state.repo,
				rev: c.merge,
				parent: `${c.merge}^1`,
				lines: c.snippets.filter((s) => s.added !== false).map((s) => s.line),
				verdict: c.verdict,
				note: c.note ?? '',
				snippets: c.snippets
			});
	}
	const verdicts = opt('verdicts');
	if (typeof verdicts === 'string')
		for (const [id, v] of Object.entries(readJson(verdicts))) {
			const it = byId.get(id);
			if (it) Object.assign(it, { verdict: v.verdict, note: v.note ?? it.note });
			else console.log(`note: no item ${id}`);
		}
	writeItems(state, items);

	// One eval per distinct judged block: the matched lines, dedented, at the file's real path.
	const evalsDir = path.join(state.out, 'after', state.id, 'evals');
	for (const e of fs.existsSync(evalsDir) ? fs.readdirSync(evalsDir) : []) if (/^(false-alarm|violation)-\d+/.test(e)) fs.rmSync(path.join(evalsDir, e), { recursive: true });
	const seen = new Map();
	const counts = { 'false-alarm': 0, violation: 0 };
	for (const it of items.filter((i) => i.verdict === 'false-alarm' || i.verdict === 'violation')) {
		const a = before.assert.find((x) => x.id === it.assertion);
		const text = readAt(it.repo ?? state.repo, it.rev, it.path);
		if (!a || text === null) {
			console.log(`skipped ${it.id}: ${a ? 'file not readable' : 'no such assertion'}`);
			continue;
		}
		const content = block(text, a, it.lines);
		const key = `${it.verdict}\0${it.path.split('.').pop()}\0${content}`;
		if (seen.has(key)) {
			it.eval = seen.get(key);
			continue;
		}
		const name = `${it.verdict}-${++counts[it.verdict]}-${slug(it.path)}`;
		fs.mkdirSync(path.join(evalsDir, name, path.dirname(it.path)), { recursive: true });
		fs.writeFileSync(path.join(evalsDir, name, it.path), content);
		fs.writeFileSync(path.join(evalsDir, name, 'eval.yaml'), `expect: ${it.verdict === 'violation' ? 'fail' : 'pass'}\n`);
		seen.set(key, name);
		it.eval = name;
	}
	writeItems(state, items);
	const open = items.filter((i) => !i.verdict).length;
	console.log(`${plural(imported, 'item')} imported, ${items.length} in all, ${open} still to judge.`);
	console.log(`Wrote ${plural(counts['false-alarm'], 'near-miss pass eval')} and ${plural(counts.violation, 'fail eval')} to ${evalsDir}.`);
	if (open) console.log(`Judge the open items in ${itemsFile(state)}, then run gather again.`);
};

const slug = (p) =>
	path
		.basename(p)
		.replace(/\.[^.]+$/, '')
		.replace(/[^a-z0-9]+/gi, '-')
		.toLowerCase()
		.slice(0, 30);

/** The lines the assertion's grep matches (those touching `added` lines when given), dedented. The whole file when there is no grep. */
const block = (text, assertion, added) => {
	if (assertion.grep === undefined) return text;
	const lines = text.split('\n');
	let ranges = matchRanges(assertion.grep, text);
	if (added?.length) ranges = ranges.filter((r) => added.some((n) => n >= r.first && n <= r.last));
	const blocks = [];
	let last = 0;
	for (const r of ranges) {
		if (r.first <= last) continue;
		const chunk = lines.slice(r.first - 1, Math.min(r.last, r.first + MAX_BLOCK - 1));
		last = r.last;
		const indent = Math.min(...chunk.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
		const text2 = chunk.map((l) => l.slice(indent)).join('\n');
		if (!blocks.includes(text2)) blocks.push(text2);
	}
	return blocks.join('\n\n') + '\n';
};

// ---- prove: the edited copy must hold on every old and new eval ----

const keylessCopy = (test) => {
	const t = structuredClone(test);
	const dropped = [];
	if (t.select?.decide !== undefined) {
		delete t.select.decide;
		if (t.select.glob === undefined && t.select.grep === undefined) t.select.glob = '**/*';
	}
	t.assert = t.assert
		.map((a) => {
			const rest = { ...a };
			delete rest.decide;
			delete rest.reason;
			return rest;
		})
		.filter((a) => (a.grep !== undefined ? true : (dropped.push(a.id), false)));
	return { test: t, dropped };
};

const cliIn = (state, dir, argv, keys) => {
	const env = { ...process.env };
	if (!keys) {
		env.OPENAI_API_KEY ||= PLACEHOLDER;
		env.ANTHROPIC_API_KEY ||= PLACEHOLDER;
	}
	const envFile = path.join(state.repo, '.env');
	const nodeArgs = keys && fs.existsSync(envFile) ? [`--env-file=${envFile}`] : [];
	const r = run(process.execPath, [...nodeArgs, lib.bin, ...argv], { cwd: dir, env, timeout: 10 * 60e3 });
	return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

const prove = () => {
	const state = loadState();
	const keys = !!opt('keys');
	const after = testAt(state, 'after');
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'agentests-tune-'));
	const config = path.join(state.repo, 'agentests.config.yaml');
	fs.writeFileSync(path.join(scratch, 'agentests.config.yaml'), keys && fs.existsSync(config) ? fs.readFileSync(config, 'utf8') : KEYLESS_CONFIG);
	const dst = path.join(scratch, '.agents', 'tests', state.id);
	fs.cpSync(path.join(state.out, 'after', state.id), dst, { recursive: true });
	const valid = cliIn(state, scratch, ['validate', state.id], keys);
	if (valid.code !== 0) {
		console.log(valid.out.trim());
		fs.rmSync(scratch, { recursive: true, force: true });
		die('the edited Test does not validate');
	}
	let dropped = [];
	if (!keys) {
		const k = keylessCopy(after);
		dropped = k.dropped;
		fs.writeFileSync(path.join(dst, 'test.yaml'), JSON.stringify(k.test, null, 2) + '\n');
	}
	const r = cliIn(state, scratch, ['eval', state.id], keys);
	fs.rmSync(scratch, { recursive: true, force: true });
	if (r.code === 2) die(`eval failed:\n${r.out.trim()}`);
	const mismatched = new Map([...r.out.matchAll(/^[\w.-]+\/([\w.-]+) {2}expected (\w+), got (\w+)$/gm)].map((m) => [m[1], { expected: m[2], got: m[3] }]));
	const evals = readTests(path.join(state.out, 'after')).find((t) => t.id === state.id).evals;
	const bad = [];
	const nearMisses = [];
	for (const e of evals) {
		const got = mismatched.get(e.id)?.got ?? e.expect;
		if (keys) {
			if (got !== e.expect) bad.push(`${e.id}: expected ${e.expect}, got ${got}`);
			continue;
		}
		// Keyless: fail and skip evals must hold. The near misses tune added must pass on grep alone:
		// keyless, the narrowing has to happen in grep. Other pass evals that grep flags are left to decide.
		const generated = /^(false-alarm|violation)-\d+/.test(e.id);
		if (e.expect === 'pass' && got === 'fail' && !generated) nearMisses.push(e.id);
		else if (got !== e.expect) bad.push(`${e.id}: expected ${e.expect}, got ${got}`);
	}
	console.log(`${state.id} (${keys ? 'with model stages' : 'keyless'}): ${evals.length - bad.length - nearMisses.length}/${evals.length} evals hold${nearMisses.length ? `, ${nearMisses.length} near miss(es) grep flags and decide must clear: ${nearMisses.join(', ')}` : ''}`);
	for (const b of bad) console.log(`  ✗ ${b}`);
	if (dropped.length) console.log(`Not checked keyless (no grep): ${dropped.join(', ')}. Run prove --keys to check them.`);
	console.log(bad.length ? `\n${plural(bad.length, 'eval')} broken: edit ${path.join(state.out, 'after', state.id, 'test.yaml')} and prove again.` : '\nEvery eval holds. Next: measure.');
	process.exitCode = bad.length ? 1 : 0;
};

// ---- measure: before and after on every judged item ----

const flagged = (state, test, it) => {
	const a = test.assert.find((x) => x.id === it.assertion);
	if (!a) return 'gone';
	const repo = it.repo ?? state.repo;
	const text = readAt(repo, it.rev, it.path);
	if (text === null) return 'unreadable';
	if (!isSelected(test, it.path, text)) return false;
	if (a.grep === undefined) return 'model';
	const now = countGrep(a.grep, text);
	if (!it.parent) return now > 0;
	return now > countGrep(a.grep, readAt(repo, it.parent, it.path) ?? '');
};

const measure = () => {
	const state = loadState();
	const before = testAt(state, 'before');
	const after = testAt(state, 'after');
	const items = readItems(state).filter((i) => i.verdict === 'false-alarm' || i.verdict === 'violation');
	if (!items.length) die('no judged items: run findings or gather, and judge them');
	const rows = items.map((it) => ({ it, before: flagged(state, before, it), after: flagged(state, after, it) }));
	const count = (verdict, when) => rows.filter((r) => r.it.verdict === verdict && r[when] === true).length;
	const fa = items.filter((i) => i.verdict === 'false-alarm').length;
	const tv = items.filter((i) => i.verdict === 'violation').length;
	const lost = rows.filter((r) => r.it.verdict === 'violation' && r.before === true && r.after !== true);
	const unknown = rows.filter((r) => r.after === 'model' || r.after === 'gone');
	const lines = [
		`# Tuning ${state.id}`,
		'',
		`On ${plural(items.length, 'judged finding')} (${fa} false alarms, ${tv} true violations), keyless:`,
		'',
		'| | before | after |',
		'| --- | --- | --- |',
		`| false alarms flagged | ${count('false-alarm', 'before')} of ${fa} | ${count('false-alarm', 'after')} of ${fa} |`,
		`| true violations caught | ${count('violation', 'before')} of ${tv} | ${count('violation', 'after')} of ${tv} |`,
		'',
		'| finding | verdict | before | after | note |',
		'| --- | --- | --- | --- | --- |',
		...rows.map((r) => `| ${r.it.id} | ${r.it.verdict} | ${r.before === true ? 'flagged' : r.before || 'clear'} | ${r.after === true ? 'flagged' : r.after || 'clear'} | ${(r.it.note ?? '').replace(/\|/g, '\\|')} |`),
		'',
		'## Change',
		'',
		...diffTests(before, after),
		''
	];
	fs.writeFileSync(path.join(state.out, 'TUNE.md'), lines.join('\n'));
	console.log(`false alarms: ${count('false-alarm', 'before')} -> ${count('false-alarm', 'after')} of ${fa}; true violations: ${count('violation', 'before')} -> ${count('violation', 'after')} of ${tv}`);
	for (const r of lost) console.log(`  ✗ lost a true violation: ${r.it.id}`);
	if (unknown.length) console.log(`  ${unknown.length} item(s) need a model stage to tell (no grep after the change); run prove --keys.`);
	console.log(`Report: ${path.join(state.out, 'TUNE.md')}`);
	process.exitCode = lost.length ? 1 : 0;
};

const diffTests = (before, after) => {
	const out = [];
	const show = (v) => '`' + JSON.stringify(v) + '`';
	if (JSON.stringify(before.select) !== JSON.stringify(after.select)) out.push(`- select: ${show(before.select)} -> ${show(after.select)}`);
	for (const a of after.assert) {
		const b = before.assert.find((x) => x.id === a.id);
		if (!b) out.push(`- added assertion ${a.id}`);
		else for (const k of ['grep', 'decide', 'reason']) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(`- ${a.id}.${k}: ${show(b[k])} -> ${show(a[k])}`);
	}
	for (const b of before.assert) if (!after.assert.find((x) => x.id === b.id)) out.push(`- removed assertion ${b.id}`);
	return out.length ? out : ['- no change to test.yaml yet'];
};

// ---- apply: copy the tuned Test back, only when the user asks ----

const apply = () => {
	const state = loadState();
	const to = path.join(state.tests, state.id);
	fs.rmSync(to, { recursive: true, force: true });
	fs.cpSync(path.join(state.out, 'after', state.id), to, { recursive: true });
	console.log(`Copied the tuned Test to ${to}.`);
};

const commands = { start, findings, gather, prove, measure, apply };
if (!commands[command]) {
	console.log('Usage: node tune.mjs <start|findings|gather|prove|measure|apply> --out DIR [--tests DIR --test ID] [--repo .] [--overrides FILE] [--candidates FILE] [--verdicts FILE] [--keys]');
	process.exit(command ? 2 : 0);
}
commands[command]();

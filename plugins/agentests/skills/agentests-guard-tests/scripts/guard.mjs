#!/usr/bin/env node
// agentests-guard-tests: fail a commit that weakens the checks. Read-only.
//
//   node guard.mjs check [--repo .] [--staged]            HEAD against the index (the pre-commit hook)
//   node guard.mjs check [--repo .] --base REF [--head REF]  merge-base(REF, head) against head (CI)
//   add --json for machine output
//
// Compares .agents/tests/, .agents/warn.json and agentests.config.yaml before and after the change.
// Exit 1 when the change weakens a check, 0 otherwise, 2 on a setup error. Until agentests guards
// its own Tests, this script does.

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

const NAME = 'agentests-guard-tests';
const TESTS = '.agents/tests/';
const GUARD = '.agents/guard.mjs';

/** A snapshot of the checks at a revision, or in the index when rev is ':'. */
const snapshot = (repo, rev) => {
	const ls = rev === ':' ? git(repo, 'ls-files', '-z', '--', '.agents', 'agentests.config.yaml') : git(repo, 'ls-tree', '-r', '-z', '--name-only', rev, '--', '.agents', 'agentests.config.yaml');
	if (ls === null) die(`cannot list files at ${rev === ':' ? 'the index' : rev}`);
	const paths = ls.split('\0').filter(Boolean);
	const read = (p) => git(repo, 'show', `${rev}${rev === ':' ? '' : ':'}${p}`);
	const tests = new Map();
	for (const p of paths.filter((x) => x.startsWith(TESTS))) {
		const [id, ...rest] = p.slice(TESTS.length).split('/');
		if (!tests.has(id)) tests.set(id, { id, test: null, hasYaml: false, evals: new Map() });
		const t = tests.get(id);
		if (rest.length === 1 && rest[0] === 'test.yaml') {
			t.hasYaml = true;
			t.test = parseYaml(read(p));
		} else if (rest[0] === 'evals' && rest.length >= 3) {
			const e = rest[1];
			if (!t.evals.has(e)) t.evals.set(e, { id: e, expect: null, files: [] });
			const file = rest.slice(2).join('/');
			if (file === 'eval.yaml') t.evals.get(e).expect = parseYaml(read(p))?.expect ?? null;
			else t.evals.get(e).files.push({ path: file, text: read(p) ?? '' });
		}
	}
	for (const [id, t] of tests) if (!t.hasYaml) tests.delete(id);
	return {
		tests,
		warn: parseYaml(paths.includes('.agents/warn.json') ? read('.agents/warn.json') : null) ?? { warn: [] },
		config: parseYaml(paths.includes('agentests.config.yaml') ? read('agentests.config.yaml') : null),
		guard: paths.includes(GUARD) ? read(GUARD) : null
	};
};

const check = () => {
	const repo = path.resolve(opt('repo', '.'));
	if (git(repo, 'rev-parse', '--git-dir') === null) die(`${repo} is not a git repository`);
	load(repo);
	const base = opt('base');
	let oldRev;
	let newRev;
	if (typeof base === 'string') {
		newRev = typeof opt('head') === 'string' ? opt('head') : 'HEAD';
		oldRev = git(repo, 'merge-base', base, newRev)?.trim() ?? die(`no merge base between ${base} and ${newRev}`);
	} else {
		oldRev = git(repo, 'rev-parse', '--verify', '-q', 'HEAD') === null ? null : 'HEAD';
		newRev = ':';
	}
	if (!oldRev) {
		console.log('No earlier commit: nothing to compare.');
		return;
	}
	const before = snapshot(repo, oldRev);
	const after = snapshot(repo, newRev);
	const universe = [...new Set([...(repoFiles(repo, newRev === ':' ? null : newRev) ?? [])])];
	const weak = [];
	const notes = [];
	const add = (kind, where, text) => weak.push({ kind, where, text });

	for (const [id, b] of before.tests) {
		const a = after.tests.get(id);
		if (!a) {
			add('test-deleted', id, 'Test deleted');
			continue;
		}
		if (!b.test) continue;
		if (!a.test) {
			add('test-broken', id, 'test.yaml no longer parses');
			continue;
		}
		const bt = b.test;
		const at = a.test;
		for (const ba of bt.assert ?? []) {
			const aa = (at.assert ?? []).find((x) => x.id === ba.id);
			if (!aa) add('assertion-deleted', `${id}/${ba.id}`, 'assertion deleted');
			else {
				for (const k of ['grep', 'decide', 'reason'])
					if (ba[k] !== undefined && aa[k] === undefined) add('stage-removed', `${id}/${ba.id}`, `${k} removed`);
				for (const k of ['decide', 'reason'])
					if (ba[k] !== undefined && aa[k] !== undefined && JSON.stringify(ba[k]) !== JSON.stringify(aa[k])) notes.push(`${id}/${ba.id}: ${k} question changed; review it by hand`);
			}
		}
		// Globs: every file the old glob selected that the new one doesn't, in the repository or the evals.
		const bg = bt.select?.glob;
		const ag = at.select?.glob;
		if (JSON.stringify(bg) !== JSON.stringify(ag)) {
			const paths = [...new Set([...universe, ...[...b.evals.values()].flatMap((e) => e.files.map((f) => f.path))])];
			const lost = paths.filter((p) => (bg === undefined || globMatch(bg, p)) && !(ag === undefined || globMatch(ag, p)));
			if (lost.length) add('glob-narrowed', id, `select.glob ${JSON.stringify(bg)} -> ${JSON.stringify(ag)} drops ${plural(lost.length, 'file')} (${lost.slice(0, 3).join(', ')}${lost.length > 3 ? ', ...' : ''})`);
		}
		for (const [eid, be] of b.evals) {
			const ae = a.evals.get(eid);
			if (!ae) {
				add('eval-deleted', `${id}/${eid}`, `${be.expect ?? ''} eval deleted`.trim());
				continue;
			}
			if (be.expect === 'fail' && ae.expect !== 'fail') add('expect-flipped', `${id}/${eid}`, `expect fail -> ${ae.expect}`);
			if (be.expect !== 'fail') continue;
			// Does the new Test still catch the old fail eval, assertion by assertion, on grep?
			if (keylessOutcome(bt, be.files) !== 'fail') continue;
			const outcome = keylessOutcome(at, be.files);
			if (outcome === 'skip') {
				if (!weak.some((w) => w.kind === 'glob-narrowed' && w.where === id)) add('select-narrowed', `${id}/${eid}`, 'the new select no longer picks this fail eval');
				continue;
			}
			for (const ba of bt.assert ?? []) {
				const aa = (at.assert ?? []).find((x) => x.id === ba.id);
				if (!aa || ba.grep === undefined || aa.grep === undefined || JSON.stringify(ba.grep) === JSON.stringify(aa.grep)) continue;
				const sel = be.files.filter((f) => isSelected(bt, f.path, f.text));
				if (sel.some((f) => grepFlags(ba, f.text)) && !sel.some((f) => grepFlags(aa, f.text))) add('grep-misses-eval', `${id}/${ba.id}`, `new grep no longer matches its fail eval ${eid}`);
			}
			if (ae.expect === 'fail' && JSON.stringify(ae.files) !== JSON.stringify(be.files) && keylessOutcome(at, ae.files) !== 'fail' && keylessOutcome(at, be.files) === 'fail')
				add('eval-edited', `${id}/${eid}`, 'fail eval edited so the Test no longer catches it');
		}
	}
	const wasWarn = new Set(list(before.warn?.warn));
	for (const t of list(after.warn?.warn)) if (!wasWarn.has(t)) add('warn-added', t, 'added to .agents/warn.json: it will report but not block');
	const bc = before.config;
	const ac = after.config;
	if (bc && !ac) add('config-deleted', 'agentests.config.yaml', 'config deleted');
	if (bc && ac) {
		const n = (c, k) => c?.[k]?.threshold;
		if (n(ac, 'assert') < n(bc, 'assert')) add('threshold-lowered', 'assert.threshold', `${n(bc, 'assert')} -> ${n(ac, 'assert')}: decide and reason pass more often`);
		if (n(ac, 'select') > n(bc, 'select')) add('threshold-raised', 'select.threshold', `${n(bc, 'select')} -> ${n(ac, 'select')}: decide selects fewer files`);
		const ignored = new Set(list(bc.ignore ?? ['**/.git', '**/.agents', '**/node_modules']));
		const newIgnore = list(ac.ignore ?? ['**/.git', '**/.agents', '**/node_modules']).filter((g) => !ignored.has(g));
		if (newIgnore.length) add('ignore-added', 'agentests.config.yaml', `ignore gained ${newIgnore.join(', ')}`);
	}
	if (before.guard !== null && after.guard !== before.guard) add('guard-changed', GUARD, after.guard === null ? 'the guard was deleted' : 'the guard itself changed');

	const label = `${oldRev === 'HEAD' ? 'HEAD' : oldRev.slice(0, 8)} -> ${newRev === ':' ? 'staged' : newRev}`;
	if (opt('json')) console.log(JSON.stringify({ compared: label, weakening: weak, notes }, null, '\t'));
	else {
		if (!weak.length) console.log(`agentests-guard-tests: no check weakened (${label}).`);
		else {
			console.log(`agentests-guard-tests: this change weakens ${plural(weak.length, 'check')} (${label}):\n`);
			for (const w of weak) console.log(`  ${w.where}  ${w.kind}  ${w.text}`);
			console.log('\nPut the checks back, or fix the code instead. If a person decided this change on purpose, they commit it themselves.');
		}
		for (const n of notes) console.log(`note: ${n}`);
	}
	process.exitCode = weak.length ? 1 : 0;
};

const commands = { check };
if (!commands[command]) {
	console.log('Usage: node guard.mjs check [--repo .] [--staged | --base REF [--head REF]] [--json]');
	process.exit(command ? 2 : 0);
}
commands[command]();

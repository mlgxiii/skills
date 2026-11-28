#!/usr/bin/env node
// agentests-coverage: how well each Test is proven by its evals, and what to add. Read-only.
//
//   node coverage.mjs report [--tests .agents/tests] [--repo .] [--json]
//
// Keyless: grep and glob run here, as agentests runs them. Until agentests reports eval coverage
// itself, this script does.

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

const NAME = 'agentests-coverage';
const firstMatch = (grep, text) => {
	const r = matchRanges(grep, text)[0];
	return r ? { line: r.first, text: text.split('\n')[r.first - 1].trim().slice(0, 120) } : null;
};
const exceptions = (md) => md.match(/^\s*(?:\*\*)?exceptions?(?:\*\*)?:?\s*(.+)$/im)?.[1]?.trim().replace(/[.\s]+$/, '') ?? null;

const report = () => {
	const repo = path.resolve(opt('repo', '.'));
	load(repo);
	const testsDir = path.resolve(repo, opt('tests', '.agents/tests'));
	const tests = readTests(testsDir);
	if (!tests.length) die(`no Tests in ${testsDir}`);
	const files = repoFiles(repo) ?? walk(repo).filter((p) => !IGNORED.test(p));
	const cache = new Map();
	const read = (p) => {
		if (!cache.has(p)) cache.set(p, readAt(repo, null, p) ?? '');
		return cache.get(p);
	};
	const rows = [];
	for (const t of tests) {
		const row = { id: t.id, fail: 0, pass: 0, nearMiss: 0, skip: 0, other: 0, assertions: 0, exercised: 0, selected: 0, matching: 0, gaps: [], add: [] };
		rows.push(row);
		if (!t.test) {
			row.gaps.push('test.yaml does not parse');
			continue;
		}
		const test = t.test;
		const asserts = test.assert ?? [];
		const greps = asserts.filter((a) => a.grep !== undefined);
		row.assertions = asserts.length;
		const sel = (e) => e.files.filter((f) => isSelected(test, f.path, f.text));
		for (const e of t.evals) {
			if (e.expect === 'fail') row.fail++;
			else if (e.expect === 'pass') {
				row.pass++;
				if (sel(e).some((f) => greps.some((a) => grepFlags(a, f.text)))) row.nearMiss++;
			} else if (e.expect === 'skip') row.skip++;
			else row.other++;
			const got = keylessOutcome(test, e.files);
			if (e.expect === 'fail' && (got === 'pass' || got === 'skip')) row.gaps.push(`fail eval ${e.id} is not caught keyless (got ${got})`);
			if (e.expect === 'skip' && got !== 'skip') row.gaps.push(`skip eval ${e.id} is selected`);
			if (e.expect === 'pass' && got === 'skip') row.gaps.push(`pass eval ${e.id} is skipped, so it proves nothing`);
		}
		const failEvals = t.evals.filter((e) => e.expect === 'fail');
		const unexercised = [];
		for (const a of asserts) {
			if (a.grep === undefined) {
				row.gaps.push(`${a.id} has no grep: keyless, no eval shows it is exercised`);
				continue;
			}
			if (failEvals.some((e) => sel(e).some((f) => grepFlags(a, f.text)))) row.exercised++;
			else unexercised.push(a);
		}
		const globs = list(test.select?.glob);
		const dead = globs.filter((g) => !files.some((p) => globMatch(g, p)));
		const selected = files.filter((p) => globs.length === 0 || globMatch(globs, p));
		row.selected = dead.length === globs.length && globs.length ? 0 : selected.length;
		if (dead.length) row.gaps.push(`glob ${dead.map((g) => `'${g}'`).join(', ')} selects no file in the repository`);
		const hits = new Map();
		for (const p of row.selected ? selected : []) {
			const text = read(p);
			if (!isSelected(test, p, text)) continue;
			for (const a of greps) if (!hits.has(a.id) && grepFlags(a, text)) hits.set(a.id, { path: p, ...firstMatch(a.grep, text) });
			if (greps.some((a) => grepFlags(a, text))) row.matching++;
		}
		for (const a of greps) if (row.selected && !hits.has(a.id)) row.gaps.push(`${a.id}: grep matches nothing in the repository`);

		// What to add, with a real line from the repository when there is one.
		const ex = exceptions(t.md);
		const where = (h) => (h ? ` The grep matches \`${h.path}:${h.line}\` today (\`${h.text}\`): judge it and copy it in as the right kind of eval.` : '');
		if (!row.fail) row.add.push(`fail: a file under the glob with a violation every assertion's grep matches.${where(hits.values().next().value)}`);
		for (const a of unexercised) row.add.push(`fail: a violation of ${a.id} (grep \`${list(a.grep).join('` or `')}\`); no fail eval matches it now.${where(hits.get(a.id))}`);
		if (!row.pass) row.add.push('pass: a compliant file under the glob.');
		if (greps.length && !row.nearMiss) row.add.push(`pass (near miss): code the grep matches but the rule allows${ex ? `, from its exceptions: ${ex}` : ''}.${where(hits.values().next().value)}`);
		if (!row.skip && globs.length) {
			const outside = files.find((p) => !globMatch(globs, p) && greps.some((a) => grepFlags(a, read(p))));
			row.add.push(`skip: a file outside ${globs.map((g) => `'${g}'`).join(', ')} that still matches the grep${outside ? `, such as \`${outside}\`` : ''}.`);
		}
		if (!row.fail || unexercised.length || (greps.length && !row.nearMiss) || (!row.skip && globs.length) || !row.pass)
			row.gaps.push(...[!row.fail && 'no fail eval', unexercised.length && `${unexercised.map((a) => a.id).join(', ')} not exercised by a fail eval`, !row.pass && 'no pass eval', greps.length && row.pass && !row.nearMiss && 'no near-miss pass eval', !row.skip && globs.length && 'no skip eval'].filter(Boolean));
	}

	if (opt('json')) {
		console.log(JSON.stringify({ tests: testsDir, repo, files: files.length, rows }, null, '\t'));
		return;
	}
	console.log(`# Eval coverage\n\n${plural(tests.length, 'Test')} in ${testsDir}, against ${plural(files.length, 'file')} in ${repo}.\n`);
	console.log('| Test | fail | pass | near-miss pass | skip | assertions exercised | files selected | files grep matches | gaps |');
	console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
	for (const r of rows) console.log(`| ${r.id} | ${r.fail} | ${r.pass} | ${r.nearMiss} | ${r.skip} | ${r.exercised} of ${r.assertions} | ${r.selected} | ${r.matching} | ${r.gaps.length} |`);
	console.log('\n## Gaps and evals to add\n');
	for (const r of rows.filter((x) => x.gaps.length || x.add.length)) {
		console.log(`**${r.id}**\n`);
		for (const g of [...new Set(r.gaps)]) console.log(`- ${g}`);
		for (const a of r.add) console.log(`- add ${a}`);
		console.log('');
	}
	const full = rows.filter((r) => !r.gaps.length).map((r) => r.id);
	console.log(`fully covered: ${full.join(', ') || 'none'}; gaps: ${rows.filter((r) => r.gaps.length).map((r) => `${r.id} ${new Set(r.gaps).size}`).join(', ') || 'none'}`);
};

const commands = { report };
if (!commands[command]) {
	console.log('Usage: node coverage.mjs report [--tests .agents/tests] [--repo .] [--json]');
	process.exit(command ? 2 : 0);
}
commands[command]();

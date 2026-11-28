#!/usr/bin/env node
// agentests-stale-check: find Tests that may no longer match the repository. Read-only.
//
//   node stale.mjs check [--repo .] [--months 6] [--now ISO] [--max-commits 400] [--json]
//
// Signals per Test: TEST.md edited after test.yaml, the rule's source gone from the rules files,
// select globs that match no file, assertion greps that miss their own fail evals or match nothing,
// and no commit in N months that added a match. Until agentests reports stale Tests itself, this does.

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

const NAME = 'agentests-stale-check';
const RULES_FILE = /(^|\/)(AGENTS\.md|CLAUDE\.md|GEMINI\.md|\.windsurfrules|\.github\/copilot-instructions\.md|\.cursor\/rules\/[^/]+)$/;
const REF = /(?:[\w.-]+\/)*(?:AGENTS\.md|CLAUDE\.md|GEMINI\.md|\.windsurfrules|copilot-instructions\.md|\.cursor\/rules\/[\w.-]+)/g;
const norm = (s) => s.toLowerCase().replace(/[*_`>]/g, '').replace(/\s+/g, ' ').trim();

/** Commit time (seconds) of the last commit touching p, or Infinity when p has uncommitted edits. */
const lastChange = (repo, p) => {
	if ((git(repo, 'status', '--porcelain', '--', p) ?? '').trim()) return Infinity;
	return Number((git(repo, 'log', '-1', '--format=%ct', '--', p) ?? '').trim() || 0);
};

/** Quotes and source files a TEST.md or PROVENANCE.md points to. */
const sources = (text) => {
	const quotes = [];
	for (const l of text.split('\n')) if (/^\s*>\s*\S/.test(l)) quotes.push(l.replace(/^\s*>\s*/, ''));
	for (const m of text.matchAll(/"([^"\n]{25,})"/g)) quotes.push(m[1]);
	for (const m of text.matchAll(/“([^”\n]{25,})”/g)) quotes.push(m[1]);
	return { quotes: [...new Set(quotes.map(norm).filter((q) => q.length >= 15))], refs: [...new Set(text.match(REF) ?? [])] };
};

const check = () => {
	const repo = path.resolve(opt('repo', '.'));
	if (git(repo, 'rev-parse', '--git-dir') === null) die(`${repo} is not a git repository`);
	load(repo);
	const months = Number(opt('months', 6));
	const now = new Date(typeof opt('now') === 'string' ? opt('now') : Date.now());
	const since = new Date(now);
	since.setUTCMonth(since.getUTCMonth() - months);
	const maxCommits = Number(opt('max-commits', 400));
	const testsDir = path.join(repo, '.agents', 'tests');
	const tests = readTests(testsDir);
	if (!tests.length) die(`no Tests in ${testsDir}`);
	const files = repoFiles(repo);
	const read = (p) => readAt(repo, null, p) ?? '';
	const rulesFiles = files.filter((p) => RULES_FILE.test(p));
	const rulesText = new Map(rulesFiles.map((p) => [p, norm(read(p))]));

	// Commits in the window, newest first, with the files each one changed.
	const log = git(repo, 'log', `--since=${since.toISOString()}`, `--until=${now.toISOString()}`, `-n${maxCommits}`, '--no-merges', '--format=%x00%H %cI', '--name-only') ?? '';
	const commits = log
		.split('\0')
		.filter(Boolean)
		.map((chunk) => {
			const [head, ...rest] = chunk.trim().split('\n');
			const [sha, date] = head.split(' ');
			return { sha, date, files: rest.filter(Boolean) };
		});

	const report = [];
	for (const t of tests) {
		const signals = [];
		const add = (kind, text, action) => signals.push({ kind, text, action });
		if (!t.test) {
			add('broken', 'test.yaml does not parse', `fix it, then run npx agentests validate ${t.id}`);
			report.push({ id: t.id, signals });
			continue;
		}
		const rel = (f) => path.relative(repo, path.join(t.dir, f));
		if (fs.existsSync(path.join(t.dir, 'TEST.md')) && lastChange(repo, rel('TEST.md')) > lastChange(repo, rel('test.yaml')))
			add('edited-rule', 'TEST.md changed after test.yaml', `recompile: npx agentests compile ${t.id}, update test.yaml, then npx agentests eval ${t.id}`);

		const provFile = path.join(t.dir, 'PROVENANCE.md');
		const src = sources(fs.existsSync(provFile) ? fs.readFileSync(provFile, 'utf8') : t.md);
		const missingRefs = src.refs.filter((r) => !files.includes(r) && !files.some((f) => f.endsWith(`/${r}`)));
		const foundQuote = src.quotes.some((q) => [...rulesText.values()].some((text) => text.includes(q)));
		if (missingRefs.length) add('rule-gone', `source file ${missingRefs.join(', ')} no longer exists`, 'find where the rule moved and update PROVENANCE.md, or remove the Test if the rule was dropped');
		else if (src.quotes.length && !foundQuote) add('rule-gone', `the quoted rule text is no longer in ${src.refs.join(', ') || 'any rules file'}`, 'check the rules file: recompile the Test from the new wording, or remove it if the rule was dropped');

		const select = t.test.select ?? {};
		const deadGlobs = list(select.glob).filter((g) => !files.some((p) => globMatch(g, p)));
		if (deadGlobs.length) add('dead-glob', `select.glob ${deadGlobs.map((g) => `'${g}'`).join(', ')} matches no file`, 'the files moved or were removed: update the glob, or remove the Test');
		const allDead = select.glob !== undefined && deadGlobs.length === list(select.glob).length;

		const failEvals = t.evals.filter((e) => e.expect === 'fail');
		const selectedNow = allDead ? [] : files.filter((p) => select.glob === undefined || globMatch(select.glob, p));
		for (const a of t.test.assert ?? []) {
			if (a.grep === undefined) continue;
			if (failEvals.length && !failEvals.some((e) => e.files.some((f) => isSelected(t.test, f.path, f.text) && grepFlags(a, f.text))))
				add('grep-misses-evals', `${a.id}: grep matches none of the ${plural(failEvals.length, 'fail eval')}`, `the grep or the evals drifted: fix it until npx agentests eval ${t.id} holds`);
		}
		if (allDead) {
			report.push({ id: t.id, signals });
			continue;
		}
		const greps = (t.test.assert ?? []).filter((a) => a.grep !== undefined);
		if (!greps.length) {
			report.push({ id: t.id, signals, note: 'no grep: firing history needs a model run' });
			continue;
		}
		const matchesNow = selectedNow.filter((p) => greps.some((a) => grepFlags(a, read(p)))).length;
		// Fired: a commit in the window raised the match count of a selected file, as `git log -G` would
		// show, with the JavaScript regex agentests uses.
		let fired = null;
		for (const c of commits) {
			for (const p of c.files.filter((f) => !IGNORED.test(f) && (select.glob === undefined || globMatch(select.glob, f)))) {
				const at = git(repo, 'show', `${c.sha}:${p}`) ?? '';
				const before = git(repo, 'show', `${c.sha}^:${p}`) ?? '';
				if (greps.some((a) => countGrep(a.grep, at) > countGrep(a.grep, before))) {
					fired = c;
					break;
				}
			}
			if (fired) break;
		}
		if (!fired)
			add(
				'quiet',
				`no commit in the last ${months} months added a line its grep matches${matchesNow ? ` (${plural(matchesNow, 'file')} match today)` : ', and nothing matches today'}`,
				matchesNow ? 'keep it if the rule still matters, it costs little; check the rule is still followed for the right reason' : 'the code it guards may be gone: check the rule still applies, or remove the Test'
			);
		report.push({ id: t.id, signals, lastFired: fired?.date ?? null, matchesNow });
	}

	if (opt('json')) {
		console.log(JSON.stringify({ repo, months, commits: commits.length, tests: report }, null, '\t'));
		process.exitCode = report.some((r) => r.signals.length) ? 1 : 0;
		return;
	}
	console.log(`# Stale check: ${path.basename(repo)}\n`);
	console.log(`${plural(tests.length, 'Test')}, ${plural(commits.length, 'commit')} in the last ${months} months${commits.length >= maxCommits ? ` (capped at ${maxCommits}: pass --max-commits for more)` : ''}.\n`);
	console.log('| Test | signal | what | suggested action |\n| --- | --- | --- | --- |');
	for (const r of report) for (const s of r.signals) console.log(`| ${r.id} | ${s.kind} | ${s.text.replace(/\|/g, '\\|')} | ${s.action} |`);
	const fresh = report.filter((r) => !r.signals.length);
	if (fresh.length) console.log(`\nNo signal: ${fresh.map((r) => `${r.id}${r.lastFired ? ` (last fired ${r.lastFired.slice(0, 10)})` : ''}`).join(', ')}.`);
	for (const r of report.filter((x) => x.note)) console.log(`note: ${r.id}: ${r.note}`);
	const stale = report.filter((r) => r.signals.length);
	console.log(`\nstale: ${stale.map((r) => `${r.id} (${[...new Set(r.signals.map((s) => s.kind))].join(', ')})`).join(', ') || 'none'}; fresh: ${fresh.map((r) => r.id).join(', ') || 'none'}`);
	process.exitCode = stale.length ? 1 : 0;
};

const commands = { check };
if (!commands[command]) {
	console.log('Usage: node stale.mjs check [--repo .] [--months 6] [--now ISO] [--max-commits 400] [--json]');
	process.exit(command ? 2 : 0);
}
commands[command]();

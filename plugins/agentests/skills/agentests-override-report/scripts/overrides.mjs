#!/usr/bin/env node
// agentests-override-report: what the overrides log says about each Test. Read-only.
//
//   node overrides.mjs report [--repo .] [--file .agents/overrides.jsonl] [--often 3] [--days 90]
//                             [--now ISO] [--out FILE] [--json]
//
// Reads .agents/overrides.jsonl (one {"at","test","assertion","path","reason","by","commit"} per
// line), .agents/tests/ and .agents/warn.json. Until agentests reports overrides itself, this does.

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

const NAME = 'agentests-override-report';
const DAY = 86400e3;
const STOP = new Set('a an the to of in on for and or is it this that was be are as at by with not no but we our its it\'s from here there so just only'.split(' '));
const words = (s) => new Set((s ?? '').toLowerCase().replace(/[^a-z0-9_. ]+/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)));
const similar = (a, b) => {
	if (!a.size || !b.size) return a.size === b.size;
	const both = [...a].filter((w) => b.has(w)).length;
	return both / (a.size + b.size - both) >= 0.5;
};

/** Reasons grouped when they share at least half their words; each group keeps its most common wording. */
const groupReasons = (entries) => {
	const groups = [];
	for (const e of entries) {
		const w = words(e.reason);
		const g = groups.find((x) => similar(x.words, w));
		if (g) {
			g.count++;
			g.texts.set(e.reason, (g.texts.get(e.reason) ?? 0) + 1);
		} else groups.push({ words: w, count: 1, texts: new Map([[e.reason, 1]]) });
	}
	return groups
		.map((g) => ({ reason: [...g.texts].sort((a, b) => b[1] - a[1])[0][0] || '(no reason given)', count: g.count, wordings: g.texts.size }))
		.sort((a, b) => b.count - a.count);
};

const month = (iso) => iso.slice(0, 7);

const report = () => {
	const repo = path.resolve(opt('repo', '.'));
	const file = path.resolve(repo, opt('file', '.agents/overrides.jsonl'));
	const often = Number(opt('often', 3));
	const days = Number(opt('days', 90));
	const now = new Date(typeof opt('now') === 'string' ? opt('now') : Date.now()).getTime();
	const testsDir = path.join(repo, '.agents', 'tests');
	const tests = fs.existsSync(testsDir) ? fs.readdirSync(testsDir).filter((d) => fs.existsSync(path.join(testsDir, d, 'test.yaml'))).sort() : [];
	const warnFile = path.join(repo, '.agents', 'warn.json');
	const warn = fs.existsSync(warnFile) ? readJson(warnFile) : { warn: [], since: {} };

	const entries = [];
	let malformed = 0;
	const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()) : [];
	for (const l of lines) {
		let o;
		try {
			o = JSON.parse(l);
		} catch {
			malformed++;
			continue;
		}
		const t = Date.parse(o.at);
		if (!o.test || Number.isNaN(t)) {
			malformed++;
			continue;
		}
		entries.push({ ...o, t, assertion: o.assertion ?? '(none)', by: o.by === 'agent' ? 'agent' : o.by === 'human' ? 'human' : 'unknown', reason: (o.reason ?? '').trim() });
	}
	entries.sort((a, b) => a.t - b.t);

	const window = entries.filter((e) => e.t > now - days * DAY && e.t <= now);
	const keys = [...new Set(entries.map((e) => `${e.test}/${e.assertion}`))].sort();
	const rows = keys.map((key) => {
		const all = entries.filter((e) => `${e.test}/${e.assertion}` === key);
		const recent = all.filter((e) => e.t > now - 30 * DAY && e.t <= now).length;
		const prior = all.filter((e) => e.t > now - 60 * DAY && e.t <= now - 30 * DAY).length;
		return {
			key,
			test: all[0].test,
			total: all.length,
			inWindow: window.filter((e) => `${e.test}/${e.assertion}` === key).length,
			human: all.filter((e) => e.by === 'human').length,
			agent: all.filter((e) => e.by === 'agent').length,
			recent,
			prior,
			trend: recent > prior ? 'rising' : recent < prior ? 'falling' : recent ? 'steady' : 'quiet',
			paths: new Set(all.map((e) => e.path)).size,
			last: new Date(all.at(-1).t).toISOString().slice(0, 10),
			reasons: groupReasons(all)
		};
	});

	const flags = [];
	const perTest = new Map();
	for (const r of rows) perTest.set(r.test, (perTest.get(r.test) ?? 0) + r.inWindow);
	for (const [test, n] of perTest)
		if (n >= often) flags.push({ test, kind: 'often', text: `overridden ${n} times in the last ${days} days: tune it (agentests-tune reads this log)` });
	for (const r of rows)
		if (r.agent >= 2) flags.push({ test: r.test, kind: 'agent', text: `${r.key}: ${r.agent} of ${r.total} overrides by an agent; confirm each was a real false alarm` });
	for (const test of [...perTest.keys()].filter((t) => !tests.includes(t)))
		if (tests.length) flags.push({ test, kind: 'gone', text: 'overridden but no longer in .agents/tests/' });
	const never = tests.filter((t) => !entries.some((e) => e.test === t));
	for (const test of never) {
		const since = warn.since?.[test];
		if (warn.warn?.includes(test))
			flags.push({ test, kind: 'block', text: `in warn mode${since ? ` since ${since.slice(0, 10)}` : ''} and never overridden: a candidate to block (remove it from .agents/warn.json)` });
	}

	const months = [];
	for (let i = 5; i >= 0; i--) {
		const d = new Date(now);
		d.setUTCDate(1);
		d.setUTCMonth(d.getUTCMonth() - i);
		months.push(d.toISOString().slice(0, 7));
	}
	const perMonth = (filter) => months.map((m) => entries.filter((e) => month(new Date(e.t).toISOString()) === m && filter(e)).length);

	if (opt('json')) {
		console.log(JSON.stringify({ file, entries: entries.length, malformed, rows: rows.map((r) => ({ ...r })), flags, never, months, perMonth: perMonth(() => true) }, null, '\t'));
		return;
	}
	const md = [
		'# Overrides report',
		'',
		entries.length
			? `**${plural(entries.length, 'override')} from ${new Date(entries[0].t).toISOString().slice(0, 10)} to ${new Date(entries.at(-1).t).toISOString().slice(0, 10)}, on ${plural(rows.length, 'assertion')} of ${plural(perTest.size, 'Test')}.** ${entries.filter((e) => e.by === 'human').length} by a person, ${entries.filter((e) => e.by === 'agent').length} by an agent.`
			: `**No overrides recorded** in ${path.relative(repo, file) || file}.`,
		...(malformed ? ['', `${plural(malformed, 'line')} could not be read and ${malformed === 1 ? 'was' : 'were'} left out.`] : []),
		''
	];
	if (rows.length) {
		md.push('## By Test', '', '| Test/assertion | total | person | agent | files | last 30 days | 30 days before | trend | last |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
		for (const r of rows.sort((a, b) => b.total - a.total)) md.push(`| ${r.key} | ${r.total} | ${r.human} | ${r.agent} | ${r.paths} | ${r.recent} | ${r.prior} | ${r.trend} | ${r.last} |`);
		md.push('', '## Reasons', '');
		for (const r of rows) {
			md.push(`**${r.key}**`, '');
			for (const g of r.reasons) md.push(`- ${g.count} x ${g.reason}${g.wordings > 1 ? ` (and ${g.wordings - 1} similar wording${g.wordings > 2 ? 's' : ''})` : ''}`);
			md.push('');
		}
		md.push('## By month', '', `| Test | ${months.join(' | ')} |`, `| --- | ${months.map(() => '---').join(' | ')} |`);
		for (const test of [...perTest.keys()].sort()) md.push(`| ${test} | ${perMonth((e) => e.test === test).join(' | ')} |`);
		md.push(`| all | ${perMonth(() => true).join(' | ')} |`, '');
	}
	md.push('## What to do', '');
	if (!flags.length) md.push('Nothing stands out.');
	const order = ['often', 'agent', 'gone', 'block'];
	for (const f of flags.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))) md.push(`- **${f.test}**: ${f.text}`);
	const quiet = never.filter((t) => !warn.warn?.includes(t));
	if (quiet.length) md.push(`- Never overridden and already blocking: ${quiet.join(', ')}.`);
	md.push('');
	const text = md.join('\n');
	const out = opt('out');
	if (typeof out === 'string') fs.writeFileSync(out, text);
	console.log(text);
	console.log(`often: ${flags.filter((f) => f.kind === 'often').map((f) => f.test).join(', ') || 'none'}; block candidates: ${flags.filter((f) => f.kind === 'block').map((f) => f.test).join(', ') || 'none'}`);
};

const commands = { report };
if (!commands[command]) {
	console.log('Usage: node overrides.mjs report [--repo .] [--file .agents/overrides.jsonl] [--often 3] [--days 90] [--now ISO] [--out FILE] [--json]');
	process.exit(command ? 2 : 0);
}
commands[command]();

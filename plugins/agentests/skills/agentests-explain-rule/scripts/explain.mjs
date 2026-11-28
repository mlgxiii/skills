#!/usr/bin/env node
// agentests-explain-rule: explains one Test: the rule, where it came from, its evals as examples, when it
// last changed, the overrides recorded against it, and recent violations from an audit or PR review.
//
//   node explain.mjs [--repo .] [--tests DIR] [--audit DIR] <test-id | test/assertion | "finding line">
//
// A finding line is what `agentests run` prints: `<path>  <test>/<assertion>  <error>`. Read-only.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = args[i + 1];
	return v === undefined || v.startsWith('--') ? true : v;
};
const valued = new Set(['--repo', '--tests', '--audit']);
const target = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1])).join(' ');
const die = (msg) => {
	console.error(`agentests-explain-rule: ${msg}`);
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

const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const regexes = (grep) =>
	[grep].flat().filter((p) => p !== undefined).flatMap((p) => {
		try {
			return [new RegExp(p, 'g')];
		} catch {
			return [];
		}
	});
/** The line each grep match points at: its last line, where a match that spans lines (a function down to its import) ends. */
const hitLines = (text, res) => {
	const nums = new Set();
	for (const re of res)
		for (const m of text.matchAll(re)) {
			const end = m.index + m[0].replace(/\s+$/, '').length;
			nums.add(text.slice(0, Math.max(end, m.index + 1)).split('\n').length);
			if (m[0].length === 0) re.lastIndex++;
		}
	return [...nums].sort((a, b) => a - b);
};

/** "path  test/assertion  error", "test/assertion" or "test". */
const parseTarget = (s) => {
	const f = s.trim().split(/ {2,}/);
	if (f.length >= 3 && /^[\w.-]+\/[\w.-]+$/.test(f[1])) {
		const [test, assertion] = f[1].split('/');
		return { test, assertion, path: f[0], error: f.slice(2).join('  ') };
	}
	const [test, assertion] = s.trim().split('/');
	return { test, assertion, path: null };
};

const STOP = new Set('that this with from when they them their have does into only under every each than other uses used code file files must should never always which what there where about also except instead'.split(' '));
const words = (s) => new Set((s.toLowerCase().match(/[a-z_][a-z0-9_]{3,}/g) ?? []).filter((w) => !STOP.has(w)));

/** Lines in the repository's agent rules files that share the most words with the rule. */
const findSource = (top, test) => {
	const ruleFile = /(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$|(^|\/)\.cursor\/rules\/|copilot-instructions\.md$|(^|\/)\.windsurfrules$/;
	const files = (git(top, 'ls-files', '-z', '--cached', '--others', '--exclude-standard') ?? '').split('\0').filter((f) => ruleFile.test(f));
	const want = words(`${test.title} ${test.description}`);
	const hits = [];
	for (const f of files)
		(read(path.join(top, f)) ?? '').split('\n').forEach((line, i) => {
			const shared = [...words(line)].filter((w) => want.has(w));
			if (shared.length >= 3) hits.push({ file: f, line: i + 1, text: line.trim(), score: shared.length / want.size });
		});
	return hits.sort((a, b) => b.score - a.score).slice(0, 3);
};

const main = async () => {
	if (!target) {
		console.log('Usage: node explain.mjs [--repo .] [--tests DIR] [--audit DIR] <test-id | test/assertion | "finding line">');
		process.exit(args.length ? 2 : 0);
	}
	const repo = path.resolve(opt('repo', '.'));
	const top = git(repo, 'rev-parse', '--show-toplevel')?.trim() ?? repo;
	const { lib } = findAgentests(top);
	const { parseTest, parseEval } = await import(lib);
	const testsDir = path.resolve(top, opt('tests', '.agents/tests'));
	const t = parseTarget(target);
	const folder = path.join(testsDir, t.test);
	const yaml = read(path.join(folder, 'test.yaml'));
	if (!yaml) die(`no Test ${t.test} in ${testsDir}`);
	const test = parseTest(yaml);
	const assertions = test.assert.filter((a) => !t.assertion || a.id === t.assertion);
	if (!assertions.length) die(`Test ${t.test} has no assertion ${t.assertion}`);
	const out = [];
	const say = (...l) => out.push(...l);

	say(`# ${test.id}: ${test.title}`, '');
	if (t.path) {
		say('## Why you were blocked', '', `\`${t.path}\` failed \`${test.id}/${assertions[0].id}\`: ${assertions[0].error}`);
		const text = read(path.join(top, t.path));
		const nums = text ? hitLines(text, regexes(assertions[0].grep)) : [];
		if (nums.length) {
			say('', 'Lines that match its check in the working tree:');
			const lines = text.split('\n');
			for (const n of nums.slice(0, 8)) say(`    ${t.path}:${n}  ${lines[n - 1].trim().slice(0, 160)}`);
		}
		say('');
	}
	say('## The rule', '', (read(path.join(folder, 'TEST.md')) ?? oneLine(test.description)).trim().replace(/^#+ .*\n+/, ''), '');
	say('## How it is checked', '', `- Files: ${test.select?.glob ? [test.select.glob].flat().map((g) => `\`${g}\``).join(', ') : 'any'}${test.select?.grep ? `, containing \`${[test.select.grep].flat().join('` or `')}\`` : ''}${test.select?.decide ? ', and a model decides which apply' : ''}`);
	for (const a of assertions)
		say(`- \`${a.id}\`: ${oneLine(a.description)} ${a.grep ? 'A grep finds candidates' : 'No grep'}${a.decide || a.reason ? ', then a model judges them.' : '; every match is a finding.'} Error: "${oneLine(a.error)}"`);
	say('');

	say('## Where it came from', '');
	const provenance = read(path.join(folder, 'PROVENANCE.md'));
	const shortPath = (p) => (path.relative(top, p).startsWith('..') ? p : path.relative(top, p));
	if (provenance) say(`From \`${shortPath(path.join(folder, 'PROVENANCE.md'))}\`:`, '', ...provenance.trim().split('\n').filter((l) => !l.startsWith('|')).slice(0, 12).map((l) => `> ${l}`), '');
	else {
		const src = findSource(top, test);
		if (src.length) say('No PROVENANCE.md. Closest lines in the agent rules files:', '', ...src.map((s) => `- \`${s.file}:${s.line}\`: ${s.text.slice(0, 200)}`), '');
		else say('No PROVENANCE.md, and no line in AGENTS.md, CLAUDE.md or similar files matches the rule closely.', '');
	}

	say('## Examples (its evals)', '');
	const evalsDir = path.join(folder, 'evals');
	const why = new Map(
		(provenance ?? '').split('\n').flatMap((l) => {
			const c = l.split('|').map((x) => x.trim());
			return c.length >= 5 && c[1] && !/^-+$/.test(c[1]) ? [[c[1], c[3]]] : [];
		})
	);
	const res = regexes(assertions.map((a) => a.grep).filter(Boolean).flat());
	const groups = { fail: [], 'near miss': [], pass: [], skip: [] };
	for (const name of fs.existsSync(evalsDir) ? fs.readdirSync(evalsDir).sort() : []) {
		const dir = path.join(evalsDir, name);
		const ev = read(path.join(dir, 'eval.yaml'));
		if (!ev) continue;
		const { expect } = parseEval(ev);
		const files = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f !== 'eval.yaml' && fs.statSync(path.join(dir, f)).isFile());
		let sample = null;
		for (const f of files) {
			const text = read(path.join(dir, f));
			const n = hitLines(text, res)[0];
			if (n) {
				sample = `${f}:${n}  ${text.split('\n')[n - 1].trim().slice(0, 140)}`;
				break;
			}
		}
		const kind = expect === 'pass' && sample ? 'near miss' : expect;
		const comment = ev.match(/^#\s*(.+)$/m)?.[1];
		groups[kind].push(`- \`${name}\`${files.length ? ` (${files.join(', ')})` : ''}${why.get(name) ? `: ${why.get(name)}` : comment ? `: ${comment}` : ''}${sample ? `\n    \`${sample}\`` : ''}`);
	}
	const titles = { fail: 'Fails (a violation)', 'near miss': 'Near misses (look like a violation, allowed)', pass: 'Passes', skip: 'Out of scope (skipped)' };
	for (const [k, items] of Object.entries(groups)) if (items.length) say(`${titles[k]}:`, ...items, '');
	if (!Object.values(groups).some((g) => g.length)) say('No evals.', '');

	say('## History', '');
	const rel = path.relative(top, folder);
	const log = rel.startsWith('..') ? null : git(top, 'log', '-n', '5', '--date=short', '--format=- %ad %h %an: %s', '--', rel);
	say(log?.trim() ? log.trim() : 'Not in git history (new, or outside the repository).', '');

	say('## Overrides', '');
	const overrides = (read(path.join(top, '.agents', 'overrides.jsonl')) ?? '')
		.split('\n')
		.flatMap((l) => {
			try {
				return l.trim() ? [JSON.parse(l)] : [];
			} catch {
				return [];
			}
		})
		.filter((o) => o.test === test.id && (!t.assertion || o.assertion === t.assertion));
	if (!overrides.length) say('None recorded in `.agents/overrides.jsonl`.', '');
	else {
		say(`${overrides.length} recorded in \`.agents/overrides.jsonl\`${overrides.length > 5 ? ' (latest 5)' : ''}:`);
		for (const o of overrides.slice(-5)) say(`- ${String(o.at).slice(0, 10)} \`${o.path}\` (${o.assertion}, by ${o.by}): ${o.reason}`);
		say('');
	}

	const audit = opt('audit');
	if (typeof audit === 'string') {
		say('## Recent violations', '');
		const file = ['candidates.json', 'review.json'].map((f) => path.join(audit, f)).find((f) => fs.existsSync(f)) ?? (fs.existsSync(audit) && fs.statSync(audit).isFile() ? audit : null);
		const data = file ? JSON.parse(read(file)) : null;
		const mine = (data?.candidates ?? []).filter((c) => c.test === test.id && (!t.assertion || c.assertion === t.assertion));
		const real = mine.filter((c) => c.verdict === 'violation');
		const alarms = mine.filter((c) => c.verdict === 'false-alarm').length;
		if (!data) say(`No candidates.json or review.json in ${audit}.`, '');
		else {
			say(`${real.length} violation(s) and ${alarms} false alarm(s) for this Test in \`${file}\`${real.length > 8 ? ' (first 8)' : ''}:`);
			for (const c of real.slice(0, 8)) {
				const line = c.line ?? (c.snippets?.find((s) => s.added) ?? c.snippets?.[0])?.line;
				say(`- ${c.pr ? `#${c.pr} ` : ''}\`${c.path}${line ? `:${line}` : ''}\`${c.note ? `: ${c.note}` : ''}`);
			}
			say('');
		}
	}
	console.log(out.join('\n'));
};

await main();

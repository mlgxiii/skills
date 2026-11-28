#!/usr/bin/env node
// agentests-add-rule runner: proves one Test on its evals, breaks it on purpose to show the evals
// can catch a broken Test, and checks the repository with it, reporting file and line.
//
//   node add-rule.mjs prove [id] [--repo .] [--keys]
//   node add-rule.mjs break <id> [--repo .]
//   node add-rule.mjs run   [id] [--repo .] [--keys] [--staged | --changed | --base REF]
//
// Keyless (default): decide and reason stages are removed in a temporary copy, so no model is
// called. A grep-only Test is then proved exactly; a Test with model stages is proved on what grep
// can settle (fail evals fail, skip evals skip), and its near misses are listed for you to judge.
// With --keys, Tests run as written, with the keys from the repository's .env.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseEnv } from 'node:util';

const VERSION = '1.0.1';
const PLACEHOLDER = 'agentests-keyless';
const DEFAULT_CONFIG = [
	'decision:',
	'  api: openai',
	'  url: https://api.openai.com/v1',
	'  model: gpt-6-luna',
	'  apiKeyEnv: OPENAI_API_KEY',
	'reasoning:',
	'  api: openai',
	'  url: https://api.openai.com/v1',
	'  model: gpt-6-sol',
	'  apiKeyEnv: OPENAI_API_KEY',
	'select:',
	'  threshold: 0.5',
	'assert:',
	'  threshold: 0.5',
	''
].join('\n');

const args = process.argv.slice(2);
const command = args[0];
const positional = args.slice(1).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && ['--repo', '--base'].includes(all[i - 1])));
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = args[i + 1];
	return v === undefined || v.startsWith('--') ? true : v;
};
const die = (msg) => {
	console.error(`agentests-add-rule: ${msg}`);
	process.exit(2);
};
const run = (cmd, argv, o = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });

// ---- agentests: the repository's install, AGENTESTS_HOME, or a tools folder outside the repository ----

const findAgentests = (repo) => {
	const has = (dir) => dir && fs.existsSync(path.join(dir, 'dist', 'cli', 'index.js'));
	for (const dir of [process.env.AGENTESTS_HOME, path.join(repo, 'node_modules', 'agentests')]) if (has(dir)) return path.resolve(dir);
	const tools = path.join(os.tmpdir(), `agentests-tools-${VERSION}`);
	const home = path.join(tools, 'node_modules', 'agentests');
	if (has(home)) return home;
	fs.mkdirSync(tools, { recursive: true });
	const r = run('npm', ['install', '--prefix', tools, '--no-audit', '--no-fund', '--loglevel=error', `agentests@${VERSION}`], { stdio: ['ignore', 'ignore', 'inherit'] });
	if (r.status !== 0) die('npm install agentests failed');
	return home;
};
const library = (home) => import(path.join(home, 'dist', 'index.js'));
const cli = (home, argv, cwd, env) => run(process.execPath, [path.join(home, 'dist', 'cli', 'index.js'), ...argv], { cwd, env, timeout: 10 * 60e3 });

/** The environment a run gets: keyless placeholders, or the keys from the repository's .env (never printed). */
const runEnv = (repo, keys) => {
	if (!keys) return { ...process.env, OPENAI_API_KEY: process.env.OPENAI_API_KEY || PLACEHOLDER, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || PLACEHOLDER, TYPESAFE_AI_API_KEY: process.env.TYPESAFE_AI_API_KEY || PLACEHOLDER };
	const file = path.join(repo, '.env');
	return { ...(fs.existsSync(file) ? parseEnv(fs.readFileSync(file, 'utf8')) : {}), ...process.env };
};

const repoRoot = () => {
	const repo = path.resolve(opt('repo', '.'));
	if (!fs.existsSync(repo)) die(`${repo} does not exist`);
	return repo;
};
const testsDir = (repo) => path.join(repo, '.agents', 'tests');
const testIds = (repo, id) => {
	const dir = testsDir(repo);
	if (!fs.existsSync(dir)) die(`no .agents/tests/ in ${repo}`);
	const ids = fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'test.yaml')));
	if (id && !ids.includes(id)) die(`no Test ${id} in ${dir}`);
	return id ? [id] : ids;
};

// ---- Tests ----

const hasModel = (test) => test.select?.decide !== undefined || test.assert.some((a) => a.decide !== undefined || a.reason !== undefined);

/** Keyless copy: decide and reason removed. An assertion left with nothing to run is dropped and listed. */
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

const parseEvalOutput = (text) => {
	const results = [];
	let current = null;
	for (const line of text.split('\n')) {
		const name = line.match(/^Eval (.+)$/);
		if (name) current = name[1].trim();
		const verdict = line.match(/^([✓✗]) Expected (\w+), got (\w+)/);
		if (verdict && current) results.push({ eval: current, ok: verdict[1] === '✓', expected: verdict[2], got: verdict[3] });
	}
	return results;
};

/** Copies the Tests and the config into a scratch folder outside the repository, keyless unless `keys`. */
const scratchCopy = async (home, repo, ids, keys, mutate) => {
	const { parseTest } = await library(home);
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'agentests-prove-'));
	const config = path.join(repo, 'agentests.config.yaml');
	fs.writeFileSync(path.join(scratch, 'agentests.config.yaml'), fs.existsSync(config) ? fs.readFileSync(config, 'utf8') : DEFAULT_CONFIG);
	const info = {};
	for (const id of ids) {
		const from = path.join(testsDir(repo), id);
		const to = path.join(testsDir(scratch), id);
		fs.cpSync(from, to, { recursive: true });
		const original = parseTest(fs.readFileSync(path.join(from, 'test.yaml'), 'utf8'));
		let test = original;
		let dropped = [];
		if (!keys) ({ test, dropped } = keylessCopy(original));
		if (mutate) test = mutate(structuredClone(test));
		info[id] = { original, model: hasModel(original), dropped };
		if (test.assert.length) fs.writeFileSync(path.join(to, 'test.yaml'), JSON.stringify(test, null, 2) + '\n');
		else fs.rmSync(to, { recursive: true });
	}
	return { scratch, info };
};

/** Problems with one Test's eval results: exact when it ran as written, grep-settled cases only when keyless with model stages. */
const judge = (results, { model }, keys) => {
	const exact = keys || !model;
	const bad = results.filter((x) => (exact ? !x.ok : (x.expected === 'fail' && x.got !== 'fail') || (x.expected === 'skip' && x.got !== 'skip') || (x.expected === 'pass' && x.got === 'skip')));
	const nearMisses = exact ? [] : results.filter((x) => x.expected === 'pass' && x.got === 'fail');
	return { bad, nearMisses };
};

const evalAll = async (home, repo, ids, keys, mutate) => {
	const { scratch, info } = await scratchCopy(home, repo, ids, keys, mutate);
	const env = runEnv(repo, keys);
	const out = {};
	for (const id of ids) {
		if (!fs.existsSync(path.join(testsDir(scratch), id))) {
			out[id] = { error: 'no assertion with a grep: cannot run keyless', results: [], ...info[id] };
			continue;
		}
		const r = cli(home, ['eval', id], scratch, env);
		const text = (r.stdout ?? '') + (r.stderr ?? '');
		const results = parseEvalOutput(text);
		out[id] = { results, ...info[id], error: results.length ? null : text.trim().split('\n').slice(-4).join('\n') };
	}
	fs.rmSync(scratch, { recursive: true, force: true });
	return out;
};

// ---- prove ----

const prove = async () => {
	const repo = repoRoot();
	const home = findAgentests(repo);
	const keys = !!opt('keys');
	const ids = testIds(repo, positional[0]);
	// Validate a plain copy first: agentests' own messages are clearer than a parse error here.
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'agentests-validate-'));
	const config = path.join(repo, 'agentests.config.yaml');
	fs.writeFileSync(path.join(scratch, 'agentests.config.yaml'), fs.existsSync(config) ? fs.readFileSync(config, 'utf8') : DEFAULT_CONFIG);
	for (const id of ids) fs.cpSync(path.join(testsDir(repo), id), path.join(testsDir(scratch), id), { recursive: true });
	const v = cli(home, ['validate'], scratch, process.env);
	fs.rmSync(scratch, { recursive: true, force: true });
	if (v.status !== 0) {
		console.log(`validate failed:\n${(v.stdout + v.stderr).trim()}`);
		process.exit(1);
	}
	console.log((v.stdout.trim().split('\n').pop() ?? '').trim());
	const results = await evalAll(home, repo, ids, keys);
	let problems = 0;
	for (const id of ids) {
		const r = results[id];
		if (r.error) {
			console.log(`${id}: ${r.error}`);
			problems++;
			continue;
		}
		const { bad, nearMisses } = judge(r.results, r, keys);
		const kinds = new Set(r.results.map((x) => x.expected));
		const missing = ['fail', 'pass', 'skip'].filter((k) => !kinds.has(k));
		problems += bad.length + missing.length;
		const mode = keys ? 'as written' : r.model ? 'keyless, grep only' : 'keyless, exact';
		console.log(`${id}: ${r.results.length - bad.length}/${r.results.length} evals match (${mode})${nearMisses.length ? `; ${nearMisses.length} near miss(es) grep flags, for the model or you to judge: ${nearMisses.map((x) => x.eval).join(', ')}` : ''}`);
		for (const b of bad) console.log(`  ✗ ${b.eval}: expected ${b.expected}, got ${b.got}`);
		if (missing.length) console.log(`  ✗ no ${missing.join(' or ')} eval: add one`);
		if (r.dropped.length) console.log(`  not run keyless (no grep): ${r.dropped.join(', ')}`);
	}
	console.log(problems ? `\n${problems} problem(s). Fix the Test, not the labels.` : '\nEvery Test holds.');
	process.exit(problems ? 1 : 0);
};

// ---- break ----

/** Deliberate breaks: each must make at least one eval stop matching, or the evals do not test the rule. */
const BREAKS = [
	{
		name: 'assertion greps never match',
		applies: (t) => t.assert.some((a) => a.grep !== undefined),
		mutate: (t) => ({ ...t, assert: t.assert.map((a) => (a.grep === undefined ? a : { ...a, grep: '(?!)' })) })
	},
	{
		name: 'select keeps every file (exclusions removed)',
		applies: (t) => t.select !== undefined,
		mutate: (t) => {
			const rest = { ...t };
			delete rest.select;
			return rest;
		}
	},
	{
		name: 'assertion greps match any file',
		applies: (t) => t.assert.some((a) => a.grep !== undefined),
		mutate: (t) => ({ ...t, assert: t.assert.map((a) => (a.grep === undefined ? a : { ...a, grep: '[\\s\\S]' })) })
	}
];

const breakTest = async () => {
	const id = positional[0];
	if (!id) die('usage: add-rule.mjs break <id>');
	const repo = repoRoot();
	const home = findAgentests(repo);
	testIds(repo, id);
	const { parseTest } = await library(home);
	const test = keylessCopy(parseTest(fs.readFileSync(path.join(testsDir(repo), id, 'test.yaml'), 'utf8'))).test;
	let missed = 0;
	for (const b of BREAKS) {
		if (!b.applies(test)) continue;
		const r = (await evalAll(home, repo, [id], false, b.mutate))[id];
		const broken = r.results.filter((x) => !x.ok);
		if (broken.length) console.log(`✓ break "${b.name}": ${broken.length} eval(s) stop matching (${broken.map((x) => `${x.eval}: got ${x.got}`).join(', ')})`);
		else {
			missed++;
			console.log(`✗ break "${b.name}": every eval still matches. Add the eval this break would get wrong.`);
		}
	}
	console.log(missed ? `\n${missed} break(s) went unnoticed: the evals do not pin the rule down.` : '\nEvery break was caught: the evals test the rule.');
	process.exit(missed ? 1 : 0);
};

// ---- run ----

const lineStarts = (text) => {
	const starts = [0];
	for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
	return starts;
};
const lineAt = (starts, offset) => {
	let lo = 0;
	let hi = starts.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (starts[mid] <= offset) lo = mid;
		else hi = mid - 1;
	}
	return lo + 1;
};

/** Lines where the assertion's grep matches, as agentests runs it (whole file, flag g). A match that starts on a newline points at the next line. */
const grepLines = (text, grep) => {
	const starts = lineStarts(text);
	const lines = new Set();
	for (const p of [grep ?? []].flat()) {
		let re;
		try {
			re = new RegExp(p, 'g');
		} catch {
			continue;
		}
		for (const m of text.matchAll(re)) {
			const lead = m[0].match(/^\s*/)[0].length;
			lines.add(lineAt(starts, m.index + Math.min(lead, Math.max(m[0].length - 1, 0))));
			if (m[0].length === 0) re.lastIndex++;
		}
	}
	return [...lines].sort((a, b) => a - b);
};

const runTests = async () => {
	const repo = repoRoot();
	const home = findAgentests(repo);
	const keys = !!opt('keys');
	const ids = testIds(repo, positional[0]);
	const { Agentests, parseConfig, parseTest } = await library(home);
	const configFile = path.join(repo, 'agentests.config.yaml');
	const config = parseConfig(fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : DEFAULT_CONFIG);
	const base = opt('base');
	const scope = opt('staged') ? { kind: 'staged' } : opt('changed') ? { kind: 'changed' } : typeof base === 'string' ? { kind: 'base', ref: base } : { kind: 'all' };
	process.chdir(repo);
	const log = console.log;
	console.log = () => {};
	let findings = [];
	const notRun = [];
	try {
		const suite = new Agentests(config, runEnv(repo, keys));
		const sources = suite.scope.run(scope);
		for (const id of ids) {
			const original = parseTest(fs.readFileSync(path.join(testsDir(repo), id, 'test.yaml'), 'utf8'));
			const { test, dropped } = keys ? { test: original, dropped: [] } : keylessCopy(original);
			notRun.push(...dropped);
			if (!test.assert.length) continue;
			const result = await suite.runTest(test, sources);
			findings.push(...result.findings.map((f) => ({ path: f.source.path, test: id, assertion: f.assertion, candidate: !keys && hasModel(original) })));
		}
	} catch (e) {
		console.log = log;
		die(e.message);
	}
	console.log = log;
	for (const f of findings) {
		const text = fs.readFileSync(path.join(repo, f.path), 'utf8');
		const lines = grepLines(text, f.assertion.grep);
		const where = lines.length ? `${f.path}:${lines.join(',')}` : f.path;
		console.log(`${where}  ${f.test}/${f.assertion.id}  ${f.assertion.error}${f.candidate ? '  (grep candidate; model stage not run)' : ''}`);
	}
	if (notRun.length) console.log(`Not run keyless (no grep): ${notRun.join(', ')}`);
	console.log(`${findings.length} finding(s)`);
	process.exit(findings.length ? 1 : 0);
};

const commands = { prove, break: breakTest, run: runTests };
if (!commands[command]) {
	console.log('Usage: node add-rule.mjs <prove|break|run> [id] [--repo .] [--keys] [--staged|--changed|--base REF]');
	process.exit(command ? 2 : 0);
}
try {
	await commands[command]();
} catch (e) {
	die(e.message);
}

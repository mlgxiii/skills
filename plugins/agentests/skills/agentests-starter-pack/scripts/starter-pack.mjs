#!/usr/bin/env node
// agentests-starter-pack: ready-made Tests, each proved on fail, near-miss pass and skip evals.
//
//   node starter-pack.mjs detect  [--repo .]             stacks found, and the Tests that fit them
//   node starter-pack.mjs list    [--stack go]           every Test in the library
//   node starter-pack.mjs add     <id...> [--repo .]     copy Tests into .agents/tests/ (never overwrites)
//   node starter-pack.mjs prove   [id...] [--repo .]     validate + keyless evals in the repository
//   node starter-pack.mjs prove   --library             the same on the library itself
//
// Keyless: decide and reason are removed in a temporary copy outside the repository, so no model is
// called. A grep-only Test must match every eval; one with model stages must fail every fail eval
// and skip every skip eval.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const VERSION = '1.0.1';
const PLACEHOLDER = 'agentests-keyless';
const LIBRARY = path.join(import.meta.dirname, '..', 'library');
const DEFAULT_CONFIG = 'decision:\n  api: openai\n  url: https://api.openai.com/v1\n  model: gpt-6-luna\n  apiKeyEnv: OPENAI_API_KEY\nreasoning:\n  api: openai\n  url: https://api.openai.com/v1\n  model: gpt-6-sol\n  apiKeyEnv: OPENAI_API_KEY\nselect:\n  threshold: 0.5\nassert:\n  threshold: 0.5\n';

const args = process.argv.slice(2);
const command = args[0];
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = args[i + 1];
	return v === undefined || v.startsWith('--') ? true : v;
};
const positional = args.slice(1).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && ['--repo', '--stack'].includes(all[i - 1])));
const die = (msg) => {
	console.error(`agentests-starter-pack: ${msg}`);
	process.exit(2);
};
const run = (cmd, argv, o = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const repoRoot = () => path.resolve(opt('repo', '.'));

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
const cli = (home, argv, cwd, env = process.env) => run(process.execPath, [path.join(home, 'dist', 'cli', 'index.js'), ...argv], { cwd, env, timeout: 10 * 60e3 });
const keylessEnv = () => ({ ...process.env, OPENAI_API_KEY: process.env.OPENAI_API_KEY || PLACEHOLDER, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || PLACEHOLDER, TYPESAFE_AI_API_KEY: process.env.TYPESAFE_AI_API_KEY || PLACEHOLDER });

// ---- library ----

const catalog = () =>
	fs
		.readdirSync(LIBRARY)
		.sort()
		.flatMap((stack) =>
			fs
				.readdirSync(path.join(LIBRARY, stack))
				.sort()
				.map((id) => {
					const dir = path.join(LIBRARY, stack, id);
					const test = JSON.parse(fs.readFileSync(path.join(dir, 'test.yaml'), 'utf8'));
					return { stack, id, dir, title: test.title, description: test.description };
				})
		);

/** Stacks from the files git tracks (or, outside git, the files on disk): generic always fits. */
const STACKS = {
	javascript: (f) => /(^|\/)(package\.json|tsconfig[^/]*\.json)$/.test(f) || /\.(m?[jt]sx?|cjs)$/.test(f),
	python: (f) => /(^|\/)(pyproject\.toml|setup\.py|requirements[^/]*\.txt)$/.test(f) || /\.py$/.test(f),
	go: (f) => /(^|\/)go\.mod$/.test(f) || /\.go$/.test(f)
};
const repoFiles = (repo) => {
	const r = run('git', ['-C', repo, 'ls-files', '--cached', '--others', '--exclude-standard']);
	if (r.status === 0) return r.stdout.split('\n').filter((f) => f && !f.startsWith('.agents/') && !f.includes('node_modules/'));
	return fs.readdirSync(repo, { recursive: true }).filter((f) => !/(^|\/)(\.git|node_modules|\.agents)(\/|$)/.test(f));
};

const detect = () => {
	const repo = repoRoot();
	const files = repoFiles(repo);
	const counts = Object.fromEntries(Object.entries(STACKS).map(([s, is]) => [s, files.filter(is).length]));
	const stacks = ['generic', ...Object.keys(STACKS).filter((s) => counts[s] > 0)];
	const installed = new Set(fs.existsSync(path.join(repo, '.agents', 'tests')) ? fs.readdirSync(path.join(repo, '.agents', 'tests')) : []);
	console.log(`Stacks: ${stacks.map((s) => (s === 'generic' ? s : `${s} (${counts[s]} file${counts[s] === 1 ? '' : 's'})`)).join(', ')}`);
	for (const t of catalog().filter((t) => stacks.includes(t.stack))) console.log(`${installed.has(t.id) ? '=' : '+'} ${t.id}  [${t.stack}]  ${t.description}`);
	console.log('\n+ can be added, = already in .agents/tests/');
};

const list = () => {
	const stack = opt('stack');
	for (const t of catalog().filter((t) => typeof stack !== 'string' || t.stack === stack)) console.log(`${t.id}  [${t.stack}]  ${t.description}`);
};

const add = () => {
	const repo = repoRoot();
	if (!positional.length) die('name the Tests to add: starter-pack.mjs add <id...>');
	const byId = new Map(catalog().map((t) => [t.id, t]));
	const unknown = positional.filter((id) => !byId.has(id));
	if (unknown.length) die(`not in the library: ${unknown.join(', ')} (see: starter-pack.mjs list)`);
	const dst = path.join(repo, '.agents', 'tests');
	fs.mkdirSync(dst, { recursive: true });
	for (const id of positional) {
		if (fs.existsSync(path.join(dst, id))) {
			console.log(`= ${id}: .agents/tests/${id}/ exists; left it alone`);
			continue;
		}
		fs.cpSync(byId.get(id).dir, path.join(dst, id), { recursive: true });
		console.log(`+ ${id}: copied to .agents/tests/${id}/`);
	}
	if (!fs.existsSync(path.join(repo, 'agentests.config.yaml'))) console.log('\nNo agentests.config.yaml yet: run `npx agentests init` (config, hook) before committing.');
};

// ---- prove ----

const keylessCopy = (test) => {
	const t = structuredClone(test);
	if (t.select?.decide !== undefined) {
		delete t.select.decide;
		if (!t.select.glob && !t.select.grep) t.select.glob = '**/*';
	}
	t.assert = t.assert.map(({ decide, reason, ...rest }) => rest).filter((a) => a.grep !== undefined);
	return t;
};
const hasModel = (t) => t.select?.decide !== undefined || t.assert.some((a) => a.decide !== undefined || a.reason !== undefined);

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

const prove = async () => {
	const fromLibrary = !!opt('library');
	const repo = fromLibrary ? LIBRARY : repoRoot();
	const home = findAgentests(fromLibrary ? process.cwd() : repo);
	const { parseTest } = await import(path.join(home, 'dist', 'index.js'));
	const sources = fromLibrary
		? catalog().filter((t) => !positional.length || positional.includes(t.id))
		: (positional.length ? positional : fs.existsSync(path.join(repo, '.agents', 'tests')) ? fs.readdirSync(path.join(repo, '.agents', 'tests')) : [])
				.map((id) => ({ id, dir: path.join(repo, '.agents', 'tests', id) }))
				.filter((t) => fs.existsSync(path.join(t.dir, 'test.yaml')));
	if (!sources.length) die('no Tests to prove');
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'agentests-starter-'));
	const config = path.join(repo, 'agentests.config.yaml');
	fs.writeFileSync(path.join(scratch, 'agentests.config.yaml'), !fromLibrary && fs.existsSync(config) ? fs.readFileSync(config, 'utf8') : DEFAULT_CONFIG);
	for (const t of sources) fs.cpSync(t.dir, path.join(scratch, '.agents', 'tests', t.id), { recursive: true });
	const v = cli(home, ['validate'], scratch);
	if (v.status !== 0) {
		fs.rmSync(scratch, { recursive: true, force: true });
		console.log(`validate failed:\n${(v.stdout + v.stderr).trim()}`);
		process.exit(1);
	}
	console.log(v.stdout.trim().split('\n').pop());
	let problems = 0;
	for (const t of sources) {
		const file = path.join(scratch, '.agents', 'tests', t.id, 'test.yaml');
		const original = parseTest(fs.readFileSync(file, 'utf8'));
		const keyless = keylessCopy(original);
		if (!keyless.assert.length) {
			console.log(`${t.id}: no assertion has a grep; cannot prove keyless`);
			problems++;
			continue;
		}
		fs.writeFileSync(file, JSON.stringify(keyless, null, 2) + '\n');
		const r = cli(home, ['eval', t.id], scratch, keylessEnv());
		const results = parseEvalOutput(r.stdout + r.stderr);
		const exact = !hasModel(original);
		const bad = results.filter((x) => (exact ? !x.ok : (x.expected === 'fail' && x.got !== 'fail') || (x.expected === 'skip' && x.got !== 'skip') || (x.expected === 'pass' && x.got === 'skip')));
		const kinds = new Set(results.map((x) => x.expected));
		const missing = ['fail', 'pass', 'skip'].filter((k) => !kinds.has(k));
		if (!results.length) console.log(`${t.id}: no eval results\n${(r.stdout + r.stderr).trim().split('\n').slice(-3).join('\n')}`);
		else console.log(`${t.id}: ${results.length - bad.length}/${results.length} evals match (${exact ? 'exact' : 'grep only; near misses go to the model'})`);
		for (const b of bad) console.log(`  ✗ ${b.eval}: expected ${b.expected}, got ${b.got}`);
		if (missing.length) console.log(`  ✗ no ${missing.join(' or ')} eval`);
		problems += bad.length + missing.length + (results.length ? 0 : 1);
	}
	fs.rmSync(scratch, { recursive: true, force: true });
	console.log(problems ? `\n${problems} problem(s).` : `\nAll ${sources.length} Tests hold keyless.`);
	process.exit(problems ? 1 : 0);
};

const commands = { detect, list, add, prove };
if (!commands[command]) {
	console.log('Usage: node starter-pack.mjs <detect|list|add|prove> [id...] [--repo .] [--stack S] [--library]');
	process.exit(command ? 2 : 0);
}
try {
	await commands[command]();
} catch (e) {
	die(e.message);
}

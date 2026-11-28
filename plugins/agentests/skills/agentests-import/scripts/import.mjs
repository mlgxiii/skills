#!/usr/bin/env node
// agentests-import: turns the checkable rules in a repository's agent rules files into agentests Tests.
//
//   node import.mjs extract    [--repo .] [--out rules.json]   candidate rules with file:line, as JSON
//   node import.mjs from       <audit out>/tests [--repo .]   copy Tests an audit already proved
//   node import.mjs provenance [--repo .]                     every Test names its rule's file:line
//   node import.mjs prove      [id] [--repo .]                validate + keyless evals
//   node import.mjs hook       [--repo .]                     npx agentests init (config, hook)
//
// The agent decides which candidates are checkable and compiles each with `npx agentests compile <id>`.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const VERSION = '1.0.1';
const PLACEHOLDER = 'agentests-keyless';
const DEFAULT_CONFIG = 'decision:\n  api: openai\n  url: https://api.openai.com/v1\n  model: gpt-6-luna\n  apiKeyEnv: OPENAI_API_KEY\nreasoning:\n  api: openai\n  url: https://api.openai.com/v1\n  model: gpt-6-sol\n  apiKeyEnv: OPENAI_API_KEY\nselect:\n  threshold: 0.5\nassert:\n  threshold: 0.5\n';
const RULES_FILE = /(^|\/)(AGENTS\.md|CLAUDE\.md|GEMINI\.md|\.cursorrules|\.windsurfrules)$|^\.cursor\/rules\/.+\.mdc?$|^\.github\/copilot-instructions\.md$|^\.github\/instructions\/.+\.instructions\.md$/;
const KEYWORDS = /\b(must(?: not)?|never|always|do not|don't|avoid|prefer(?:red)?|should(?: not)?|shall|required?|only|instead of|no longer|forbidden|not allowed|make sure|ensure)\b/gi;

const args = process.argv.slice(2);
const command = args[0];
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = args[i + 1];
	return v === undefined || v.startsWith('--') ? true : v;
};
const positional = args.slice(1).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && ['--repo', '--out'].includes(all[i - 1])));
const die = (msg) => {
	console.error(`agentests-import: ${msg}`);
	process.exit(2);
};
const run = (cmd, argv, o = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const repoRoot = () => {
	const repo = path.resolve(opt('repo', '.'));
	if (!fs.existsSync(repo)) die(`${repo} does not exist`);
	return repo;
};
const testsDir = (repo) => path.join(repo, '.agents', 'tests');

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

// ---- extract ----

const rulesFiles = (repo) => {
	const r = run('git', ['-C', repo, 'ls-files', '--cached', '--others', '--exclude-standard']);
	const files = r.status === 0 ? r.stdout.split('\n') : fs.readdirSync(repo, { recursive: true }).map(String);
	return [...new Set(files)].filter((f) => f && RULES_FILE.test(f) && !/(^|\/)node_modules\//.test(f)).sort();
};

/** Candidate rule lines: prose lines and bullets with a rule keyword, outside code fences and front matter. */
const RULE_SECTION = /rule|convention|style|guideline|standard|requirement|practice|pattern|test|never|don't|do not|must/i;
const candidates = (repo, file, all = false) => {
	const lines = fs.readFileSync(path.join(repo, file), 'utf8').split('\n');
	const out = [];
	let fence = false;
	let front = lines[0]?.trim() === '---';
	let section = '';
	for (const [i, raw] of lines.entries()) {
		const line = raw.trim();
		if (front) {
			if (i > 0 && line === '---') front = false;
			continue;
		}
		if (/^(```|~~~)/.test(line)) {
			fence = !fence;
			continue;
		}
		if (fence || !line) continue;
		const heading = line.match(/^#{1,6}\s+(.*)$/);
		if (heading) {
			section = heading[1].trim();
			continue;
		}
		const keywords = [...new Set([...line.matchAll(KEYWORDS)].map((m) => m[1].toLowerCase()))];
		const bullet = /^([-*+]|\d+[.)])\s+/.test(line);
		if (!all && !keywords.length && !(bullet && RULE_SECTION.test(section))) continue;
		out.push({ id: `${file}:${i + 1}`, file, line: i + 1, section, text: line.replace(/^([-*+]|\d+[.)])\s+/, ''), keywords });
	}
	return out;
};

const extract = () => {
	const repo = repoRoot();
	const files = rulesFiles(repo);
	const found = files.flatMap((f) => candidates(repo, f));
	const data = { repo, extractedAt: new Date().toISOString(), files, candidates: found };
	const out = opt('out');
	if (typeof out === 'string') {
		fs.writeFileSync(out, JSON.stringify(data, null, '\t') + '\n');
		console.log(`${files.length} rules file(s), ${found.length} candidate rule(s). Written to ${path.resolve(out)}`);
	} else console.log(JSON.stringify(data, null, '\t'));
};

// ---- from: Tests an audit already proved ----

const words = (s) => new Set(s.toLowerCase().match(/[a-z_][a-z0-9_.()]{2,}/g) ?? []);

/** The rules-file line that best matches a Test's TEST.md, preferring files TEST.md names. */
const bestSource = (repo, testMd) => {
	const files = rulesFiles(repo);
	const named = files.filter((f) => new RegExp(`(?<![\\w./-])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(testMd));
	const pool = (named.length ? named : files).flatMap((f) => candidates(repo, f, true));
	const want = words(testMd.replace(/^#.*$/m, ''));
	// Rare words weigh more: "sleep" says more about a rule than "tests".
	const df = new Map();
	for (const c of pool) for (const w of words(c.text)) df.set(w, (df.get(w) ?? 0) + 1);
	let best = null;
	for (const c of pool) {
		const have = words(c.text);
		const score = [...have].filter((w) => want.has(w)).reduce((n, w) => n + Math.log(1 + pool.length / df.get(w)), 0) / Math.sqrt(Math.max(have.size, 1));
		if (!best || score > best.score) best = { ...c, score };
	}
	return best && best.score > 1 ? best : null;
};
const HAS_SOURCE = /(?:^|[\s`(])([\w./-]*(?:AGENTS\.md|CLAUDE\.md|GEMINI\.md|copilot-instructions\.md|\.mdc|\.cursorrules|\.windsurfrules)):(\d+)/;

const from = () => {
	const repo = repoRoot();
	const src = positional[0];
	if (!src || !fs.existsSync(src)) die('usage: import.mjs from <audit out>/tests [--repo .]');
	fs.mkdirSync(testsDir(repo), { recursive: true });
	for (const id of fs.readdirSync(src).sort()) {
		const dir = path.join(src, id);
		if (!fs.existsSync(path.join(dir, 'test.yaml'))) continue;
		const dst = path.join(testsDir(repo), id);
		if (fs.existsSync(dst)) {
			console.log(`= ${id}: already in .agents/tests/; left it alone`);
			continue;
		}
		fs.cpSync(dir, dst, { recursive: true });
		const prov = path.join(dst, 'PROVENANCE.md');
		const existing = fs.existsSync(prov) ? fs.readFileSync(prov, 'utf8') : '';
		if (HAS_SOURCE.test(existing)) {
			console.log(`+ ${id}: copied, with its PROVENANCE.md`);
			continue;
		}
		const s = bestSource(repo, fs.readFileSync(path.join(dst, 'TEST.md'), 'utf8'));
		const line = s ? `Source: \`${s.file}:${s.line}\`: "${s.text}"` : 'Source: not found in the rules files; add the file and line by hand.';
		fs.writeFileSync(prov, existing ? `${line}\n\n${existing}` : `# Provenance: ${id}\n\n${line}\n\nCopied from an agentests audit.\n`);
		console.log(`+ ${id}: copied; ${s ? `source ${s.file}:${s.line} (check it)` : 'source not found: add it'}`);
	}
};

// ---- provenance ----

const provenance = () => {
	const repo = repoRoot();
	if (!fs.existsSync(testsDir(repo))) die('no .agents/tests/');
	let bad = 0;
	for (const id of fs.readdirSync(testsDir(repo)).sort()) {
		if (!fs.existsSync(path.join(testsDir(repo), id, 'test.yaml'))) continue;
		const file = path.join(testsDir(repo), id, 'PROVENANCE.md');
		const m = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').match(HAS_SOURCE) : null;
		const target = m && path.join(repo, m[1]);
		const lines = target && fs.existsSync(target) ? fs.readFileSync(target, 'utf8').split('\n').length : 0;
		const ok = m && Number(m[2]) <= lines;
		if (!ok) bad++;
		console.log(`${ok ? '✓' : '✗'} ${id}: ${!m ? 'no file:line in PROVENANCE.md' : ok ? `${m[1]}:${m[2]}` : `${m[1]}:${m[2]} does not exist`}`);
	}
	process.exit(bad ? 1 : 0);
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
	const repo = repoRoot();
	const home = findAgentests(repo);
	const { parseTest } = await import(path.join(home, 'dist', 'index.js'));
	if (!fs.existsSync(testsDir(repo))) die('no .agents/tests/');
	const ids = fs.readdirSync(testsDir(repo)).filter((id) => fs.existsSync(path.join(testsDir(repo), id, 'test.yaml')) && (!positional[0] || id === positional[0]));
	if (!ids.length) die('no Tests to prove');
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'agentests-import-'));
	const config = path.join(repo, 'agentests.config.yaml');
	fs.writeFileSync(path.join(scratch, 'agentests.config.yaml'), fs.existsSync(config) ? fs.readFileSync(config, 'utf8') : DEFAULT_CONFIG);
	for (const id of ids) fs.cpSync(path.join(testsDir(repo), id), path.join(testsDir(scratch), id), { recursive: true });
	const v = cli(home, ['validate'], scratch);
	if (v.status !== 0) {
		fs.rmSync(scratch, { recursive: true, force: true });
		console.log(`validate failed:\n${(v.stdout + v.stderr).trim()}`);
		process.exit(1);
	}
	console.log(v.stdout.trim().split('\n').pop());
	let problems = 0;
	for (const id of ids) {
		const file = path.join(testsDir(scratch), id, 'test.yaml');
		const original = parseTest(fs.readFileSync(file, 'utf8'));
		const keyless = keylessCopy(original);
		if (!keyless.assert.length) {
			console.log(`${id}: no assertion has a grep; prove it with keys (npx agentests eval ${id})`);
			problems++;
			continue;
		}
		fs.writeFileSync(file, JSON.stringify(keyless, null, 2) + '\n');
		const r = cli(home, ['eval', id], scratch, keylessEnv());
		const results = parseEvalOutput(r.stdout + r.stderr);
		const exact = !hasModel(original);
		const bad = results.filter((x) => (exact ? !x.ok : (x.expected === 'fail' && x.got !== 'fail') || (x.expected === 'skip' && x.got !== 'skip') || (x.expected === 'pass' && x.got === 'skip')));
		const missing = ['fail', 'pass', 'skip'].filter((k) => !results.some((x) => x.expected === k));
		const near = exact ? 0 : results.filter((x) => x.expected === 'pass' && x.got === 'fail').length;
		console.log(results.length ? `${id}: ${results.length - bad.length}/${results.length} evals match (${exact ? 'exact' : 'grep only'})${near ? `, ${near} near miss(es) for the model` : ''}` : `${id}: no eval results`);
		for (const b of bad) console.log(`  ✗ ${b.eval}: expected ${b.expected}, got ${b.got}`);
		if (missing.length) console.log(`  ✗ no ${missing.join(' or ')} eval`);
		problems += bad.length + missing.length + (results.length ? 0 : 1);
	}
	fs.rmSync(scratch, { recursive: true, force: true });
	console.log(problems ? `\n${problems} problem(s).` : `\nAll ${ids.length} Tests hold keyless.`);
	process.exit(problems ? 1 : 0);
};

// ---- hook ----

const hook = () => {
	const repo = repoRoot();
	const r = cli(findAgentests(repo), ['init'], repo);
	process.stdout.write(r.stdout + r.stderr);
	process.exit(r.status ?? 2);
};

const commands = { extract, from, provenance, prove, hook };
if (!commands[command]) {
	console.log('Usage: node import.mjs <extract|from|provenance|prove|hook> [--repo .] [--out FILE]');
	process.exit(command ? 2 : 0);
}
try {
	await commands[command]();
} catch (e) {
	die(e.message);
}

#!/usr/bin/env node
// agentests-warn-mode: new Tests report but don't block until they are trusted.
//
//   node agentests-warn.mjs run [agentests run args]   run agentests; only Tests not in warn.json block
//   node agentests-warn.mjs install                    copy this file to .agents/ and use it in the pre-commit hook
//   node agentests-warn.mjs warn <id...>               a Test reports but does not block
//   node agentests-warn.mjs promote <id...>            a Test blocks again
//   node agentests-warn.mjs status [--days 14]         warned Tests, their overrides, and which to promote
//
// .agents/warn.json: {"warn": ["test-id"], "since": {"test-id": ISO}}. Overrides are read from
// .agents/overrides.jsonl when it exists. Until agentests has a warning level itself, this wrapper is it.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const VERSION = '1.0.1';
const HOOK_COMMAND = 'npx agentests run --staged';
const INSTALLED = '.agents/agentests-warn.mjs';
const WRAPPED = `node ${INSTALLED} run --staged`;
const DAY = 24 * 60 * 60e3;

const args = process.argv.slice(2);
const command = args[0];
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = args[i + 1];
	return v === undefined || v.startsWith('--') ? true : v;
};
const die = (msg) => {
	console.error(`agentests-warn: ${msg}`);
	process.exit(2);
};
const run = (cmd, argv, o = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });

const root = () => {
	const repo = path.resolve(typeof opt('repo') === 'string' ? opt('repo') : '.');
	const r = run('git', ['-C', repo, 'rev-parse', '--show-toplevel']);
	return r.status === 0 ? r.stdout.trim() : repo;
};
const warnPath = (repo) => path.join(repo, '.agents', 'warn.json');
const readWarn = (repo) => {
	const f = warnPath(repo);
	const data = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
	return { warn: data.warn ?? [], since: data.since ?? {} };
};
const writeWarn = (repo, data) => {
	fs.mkdirSync(path.dirname(warnPath(repo)), { recursive: true });
	const warn = [...new Set(data.warn)].sort();
	const since = Object.fromEntries(warn.map((id) => [id, data.since[id] ?? new Date().toISOString()]));
	fs.writeFileSync(warnPath(repo), JSON.stringify({ warn, since }, null, '\t') + '\n');
};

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

const parseFinding = (line) => {
	const f = line.split(/ {2,}/);
	return f.length >= 3 && /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(f[1]) ? { line, test: f[1].split('/')[0] } : null;
};

// ---- run: the wrapper ----

const wrap = () => {
	const repo = root();
	const home = findAgentests(repo);
	const r = run(process.execPath, [path.join(home, 'dist', 'cli', 'index.js'), 'run', ...args.slice(1).filter((a, i, all) => a !== '--repo' && all[i - 1] !== '--repo')], { cwd: repo, timeout: 30 * 60e3 });
	if (r.error) die(r.error.message);
	if (r.status === 2) {
		process.stdout.write(r.stdout);
		process.stderr.write(r.stderr);
		process.exit(2);
	}
	const { warn } = readWarn(repo);
	const findings = r.stdout.split('\n').map(parseFinding).filter(Boolean);
	const blocking = findings.filter((f) => !warn.includes(f.test));
	const warnings = findings.filter((f) => warn.includes(f.test));
	if (blocking.length) console.log(['Blocking:', ...blocking.map((f) => f.line)].join('\n'));
	if (warnings.length) console.log([`${blocking.length ? '\n' : ''}Warnings (in .agents/warn.json, not blocking):`, ...warnings.map((f) => f.line)].join('\n'));
	if (!findings.length) console.log('agentests: no findings.');
	else console.log(`\nagentests: ${blocking.length} blocking, ${warnings.length} warning(s).${blocking.length ? '' : ' Nothing blocks.'}`);
	process.exit(blocking.length ? 1 : 0);
};

// ---- install ----

const install = () => {
	const repo = root();
	const hookRel = run('git', ['-C', repo, 'rev-parse', '--git-path', 'hooks/pre-commit']).stdout?.trim();
	if (!hookRel) die(`${repo} is not a git repository`);
	const hook = path.resolve(repo, hookRel);
	if (!fs.existsSync(hook)) die('no pre-commit hook yet: run `npx agentests init` first');
	fs.mkdirSync(path.join(repo, '.agents'), { recursive: true });
	fs.copyFileSync(import.meta.filename, path.join(repo, INSTALLED));
	console.log(`Copied the wrapper to ${INSTALLED}.`);
	const text = fs.readFileSync(hook, 'utf8');
	if (text.includes(WRAPPED)) console.log(`${hookRel} already runs the wrapper.`);
	else if (text.includes(HOOK_COMMAND)) {
		fs.writeFileSync(hook, text.replace(HOOK_COMMAND, WRAPPED));
		console.log(`${hookRel}: replaced "${HOOK_COMMAND}" with "${WRAPPED}".`);
	} else die(`${hookRel} does not run "${HOOK_COMMAND}"; add this line to it yourself: ${WRAPPED}`);
	if (!fs.existsSync(warnPath(repo))) {
		writeWarn(repo, { warn: [], since: {} });
		console.log('Created .agents/warn.json (no Test in warn mode yet).');
	}
};

// ---- warn / promote / status ----

const ids = () => {
	const list = args.slice(1).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && ['--repo', '--days'].includes(all[i - 1])));
	if (!list.length) die(`name the Test(s): agentests-warn.mjs ${command} <id...>`);
	return list;
};

const warnCommand = () => {
	const repo = root();
	const data = readWarn(repo);
	for (const id of ids()) {
		if (!fs.existsSync(path.join(repo, '.agents', 'tests', id, 'test.yaml'))) die(`no Test ${id} in .agents/tests/`);
		if (data.warn.includes(id)) console.log(`${id} already warns (since ${data.since[id]}).`);
		else {
			data.warn.push(id);
			data.since[id] = new Date().toISOString();
			console.log(`${id} now warns and does not block.`);
		}
	}
	writeWarn(repo, data);
};

const promote = () => {
	const repo = root();
	const data = readWarn(repo);
	for (const id of ids()) {
		if (!data.warn.includes(id)) console.log(`${id} already blocks.`);
		else console.log(`${id} now blocks.`);
		data.warn = data.warn.filter((x) => x !== id);
		delete data.since[id];
	}
	writeWarn(repo, data);
};

const status = () => {
	const repo = root();
	const days = Number(opt('days', 14));
	const { warn, since } = readWarn(repo);
	const file = path.join(repo, '.agents', 'overrides.jsonl');
	const overrides = fs.existsSync(file)
		? fs
				.readFileSync(file, 'utf8')
				.split('\n')
				.filter(Boolean)
				.flatMap((l) => {
					try {
						return [JSON.parse(l)];
					} catch {
						return [];
					}
				})
		: [];
	if (!warn.length) console.log('No Test in warn mode.');
	const ready = [];
	for (const id of warn) {
		const start = Date.parse(since[id] ?? '') || Date.now();
		const mine = overrides.filter((o) => o.test === id && Date.parse(o.at) >= start);
		const last = Math.max(start, ...mine.map((o) => Date.parse(o.at) || 0));
		const quiet = Math.floor((Date.now() - last) / DAY);
		const ok = quiet >= days;
		if (ok) ready.push(id);
		console.log(`${id}: warning for ${Math.floor((Date.now() - start) / DAY)} day(s), ${mine.length} override(s) or false alarm(s) since, ${quiet} quiet day(s)${ok ? `: ready to block (promote ${id})` : ''}`);
	}
	if (ready.length) console.log(`\nNo false alarm or override for ${days} days: ${ready.join(', ')}. Promote with: node ${INSTALLED} promote ${ready.join(' ')}`);
};

const commands = { run: wrap, install, warn: warnCommand, promote, status };
if (!commands[command]) {
	console.log('Usage: node agentests-warn.mjs <run|install|warn|promote|status> [ids] [agentests run args] [--days 14]');
	process.exit(command ? 2 : 0);
}
try {
	commands[command]();
} catch (e) {
	die(e.message);
}

#!/usr/bin/env node
// agentests-pre-flight: lists the Tests that apply to the files or folders an agent is about to touch,
// with each rule in one line and its error text, so the rules are in context before the first edit.
//
//   node preflight.mjs [--repo .] [--tests DIR] [--json] <path> [<path> ...]
//
// A file path (existing or not yet created) matches a Test when the Test's select glob matches it. A folder
// matches when a file in it matches, or when the glob could match something below it (for new files).
// Tests selected only by content (grep or decide, no glob) are listed as "depends on content".
// Read-only; calls no model.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = args[i + 1];
	return v === undefined || v.startsWith('--') ? true : v;
};
const valued = new Set(['--repo', '--tests']);
const paths = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
const die = (msg) => {
	console.error(`agentests-pre-flight: ${msg}`);
	process.exit(2);
};
const run = (cmd, argv, o = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const git = (cwd, ...argv) => {
	const r = run('git', ['-C', cwd, ...argv]);
	return r.status === 0 ? r.stdout : null;
};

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
	return { dir, lib: path.join(dir, 'dist', 'index.js'), require: createRequire(path.join(dir, 'package.json')) };
};

const loadTests = async (lib, dir) => {
	const { parseTest } = await import(lib);
	if (!fs.existsSync(dir)) die(`no Tests folder at ${dir}`);
	return fs
		.readdirSync(dir)
		.filter((id) => fs.existsSync(path.join(dir, id, 'test.yaml')))
		.map((id) => ({ ...parseTest(fs.readFileSync(path.join(dir, id, 'test.yaml'), 'utf8')), folder: path.join(dir, id) }));
};

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const list = (v) => (v === undefined ? [] : [v].flat());

const main = async () => {
	if (!paths.length) {
		console.log('Usage: node preflight.mjs [--repo .] [--tests DIR] [--json] <path> [<path> ...]');
		process.exit(args.length ? 2 : 0);
	}
	const repo = path.resolve(opt('repo', '.'));
	const top = git(repo, 'rev-parse', '--show-toplevel')?.trim() ?? repo;
	const { lib, require } = findAgentests(top);
	// The same matcher and options agentests' glob engine uses.
	const { Minimatch } = require('minimatch');
	const tests = await loadTests(lib, path.resolve(top, opt('tests', '.agents/tests')));
	const tracked = (git(top, 'ls-files', '-z', '--cached', '--others', '--exclude-standard') ?? '').split('\0').filter(Boolean);

	const targets = paths.map((p) => {
		const rel = path.relative(top, path.resolve(repo, p)).split(path.sep).join('/').replace(/\/$/, '') || '.';
		const isDir = p.endsWith('/') || fs.statSync(path.join(top, rel), { throwIfNoEntry: false })?.isDirectory();
		const files = isDir ? tracked.filter((f) => rel === '.' || f.startsWith(`${rel}/`)) : [rel];
		return { input: p, rel, isDir: !!isDir, files };
	});

	const applies = [];
	const byContent = [];
	for (const t of tests) {
		const globs = list(t.select?.glob).map((g) => new Minimatch(g, { dot: true, nonegate: true, platform: 'linux' }));
		const matched = [];
		if (!globs.length) {
			byContent.push(t);
			continue;
		}
		for (const target of targets) {
			const hits = target.files.filter((f) => globs.some((m) => m.match(f)));
			// A new folder, or one whose files don't match yet: could a new file below it match?
			const could = target.isDir && !hits.length && globs.some((m) => [`${target.rel}/x.${extOf(m)}`, `${target.rel}/x/x.${extOf(m)}`].some((f) => m.match(f)));
			if (hits.length) matched.push(target.isDir ? `${target.rel}/ (${hits.length} file${hits.length === 1 ? '' : 's'}, e.g. ${hits[0]})` : target.rel);
			else if (could) matched.push(`${target.rel}/ (new files)`);
		}
		if (matched.length) applies.push({ t, matched });
	}

	if (opt('json')) {
		const shape = ({ t, matched }) => ({
			id: t.id,
			title: t.title,
			rule: oneLine(t.description),
			paths: matched,
			onlyIfContent: list(t.select?.grep),
			errors: t.assert.map((a) => ({ assertion: a.id, error: oneLine(a.error) }))
		});
		console.log(JSON.stringify({ applies: applies.map(shape), dependsOnContent: byContent.map((t) => shape({ t, matched: [] })) }, null, '\t'));
		return;
	}
	console.log(`${applies.length} of ${tests.length} Test(s) apply to: ${targets.map((x) => x.rel).join(', ')}\n`);
	for (const { t, matched } of applies) {
		console.log(`- ${t.id}: ${oneLine(t.description)}`);
		console.log(`  paths: ${matched.join('; ')}`);
		if (t.select?.grep !== undefined) console.log(`  only files whose content matches: ${list(t.select.grep).join(' | ')}`);
		for (const a of t.assert) console.log(`  if broken (${a.id}): ${oneLine(a.error)}`);
	}
	if (byContent.length) {
		console.log(`\nSelected by content, not path (check them if the code you write could match):`);
		for (const t of byContent) console.log(`- ${t.id}: ${oneLine(t.description)}`);
	}
	if (!applies.length && !byContent.length) console.log('No Test covers these paths.');
};

/** The file extension a glob ends with (py for **\/*.py), to test whether a new file below a folder could match. */
const extOf = (m) => String(m.pattern).match(/\.([A-Za-z0-9]+)\)?$/)?.[1] ?? 'txt';

await main();

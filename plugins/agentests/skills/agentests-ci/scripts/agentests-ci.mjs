#!/usr/bin/env node
// agentests-ci: checks a pull request with agentests and shows findings as GitHub annotations.
//
//   node agentests-ci.mjs install  [--repo .]                       write .github/workflows/agentests.yml
//   node agentests-ci.mjs check    --base origin/main [--keyless]   run agentests on the change, then annotate
//   node agentests-ci.mjs annotate --base origin/main <findings>    annotate finding lines (file or stdin)
//
// Only violations the change added count: for a Test with a grep, a finding counts when the file has
// more grep matches than at the merge base. Tests listed in .agents/warn.json give warnings; the
// others give errors and fail the check. install copies this file to .github/scripts/ so the
// workflow can run it.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const VERSION = '1.0.1';
const PLACEHOLDER = 'agentests-keyless';
const SCRIPT_PATH = '.github/scripts/agentests-ci.mjs';
const WORKFLOW_PATH = '.github/workflows/agentests.yml';

const args = process.argv.slice(2);
const command = args[0];
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = args[i + 1];
	return v === undefined || v.startsWith('--') ? true : v;
};
const positional = args.slice(1).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && ['--repo', '--base'].includes(all[i - 1])));
const die = (msg) => {
	console.error(`agentests-ci: ${msg}`);
	process.exit(2);
};
const run = (cmd, argv, o = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const git = (...argv) => {
	const r = run('git', argv);
	return r.status === 0 ? r.stdout : null;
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

// ---- install ----

const keyNames = (repo) => {
	const file = path.join(repo, 'agentests.config.yaml');
	const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
	const names = [...text.matchAll(/apiKeyEnv:\s*['"]?([A-Z0-9_]+)/g)].map((m) => m[1]);
	return [...new Set(names.length ? names : ['OPENAI_API_KEY'])];
};

const workflow = (keys) =>
	[
		'# Written by agentests-ci. Checks each pull request against the rules in .agents/tests/.',
		'name: agentests',
		'',
		'on:',
		'  pull_request:',
		'',
		'permissions:',
		'  contents: read',
		'',
		'jobs:',
		'  agentests:',
		'    runs-on: ubuntu-latest',
		'    steps:',
		'      - uses: actions/checkout@v4',
		'        with:',
		'          fetch-depth: 0',
		'      - uses: actions/setup-node@v4',
		'        with:',
		'          node-version: 22',
		'      - name: Install agentests',
		'        run: |',
		`          npm install --prefix "$RUNNER_TEMP/agentests" --no-audit --no-fund --loglevel=error agentests@${VERSION}`,
		'          echo "AGENTESTS_HOME=$RUNNER_TEMP/agentests/node_modules/agentests" >> "$GITHUB_ENV"',
		'      - name: Check the rules on what this pull request changed',
		'        env:',
		'          BASE: origin/${{ github.base_ref }}',
		...keys.map((k) => `          ${k}: \${{ secrets.${k} }}`),
		`        run: node ${SCRIPT_PATH} check --base "$BASE"`,
		''
	].join('\n');

const install = () => {
	const repo = path.resolve(opt('repo', '.'));
	if (!git('-C', repo, 'rev-parse', '--show-toplevel')) die(`${repo} is not a git repository`);
	const wf = path.join(repo, WORKFLOW_PATH);
	if (fs.existsSync(wf)) die(`${WORKFLOW_PATH} exists; left it alone`);
	const keys = keyNames(repo);
	fs.mkdirSync(path.dirname(wf), { recursive: true });
	fs.writeFileSync(wf, workflow(keys));
	fs.mkdirSync(path.join(repo, path.dirname(SCRIPT_PATH)), { recursive: true });
	fs.copyFileSync(import.meta.filename, path.join(repo, SCRIPT_PATH));
	const yaml = createRequire(path.join(findAgentests(repo), 'package.json'))('yaml');
	const parsed = yaml.parse(fs.readFileSync(wf, 'utf8'));
	console.log(`Created ${WORKFLOW_PATH} (parses as YAML: ${Object.keys(parsed.jobs).join(', ')}, ${parsed.jobs.agentests.steps.length} steps).`);
	console.log(`Created ${SCRIPT_PATH}.`);
	console.log(`Add the repository secret(s) ${keys.join(', ')} (Settings > Secrets and variables > Actions).`);
};

// ---- annotate ----

const parseFindings = (text) =>
	text.split('\n').flatMap((line) => {
		const f = line.split(/ {2,}/);
		return f.length >= 3 && /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(f[1]) ? [{ path: f[0].trim(), test: f[1].split('/')[0], assertion: f[1].split('/')[1], error: f.slice(2).join('  ').trim() }] : [];
	});

const regexes = (grep) =>
	[grep ?? []].flat().flatMap((p) => {
		try {
			return [new RegExp(p, 'g')];
		} catch {
			return [];
		}
	});
const count = (res, text) => Math.max(0, ...res.map((re) => [...text.matchAll(re)].length));

/** Line numbers, in the file as it is now, of every line the change added. */
const addedLines = (base, file) => {
	const diff = git('diff', '-U0', base, '--', file) ?? '';
	const added = new Set();
	let line = 0;
	for (const l of diff.split('\n')) {
		const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
		if (h) line = Number(h[1]);
		else if (l.startsWith('+') && !l.startsWith('+++')) added.add(line++);
	}
	return added;
};

/** Where the change added a violation: a match whose last line was added, else any added line in a match, else the first match. */
const matchLine = (text, res, added) => {
	const starts = [0];
	for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
	const lineAt = (o) => starts.filter((s) => s <= o).length;
	const spans = res.flatMap((re) =>
		[...text.matchAll(re)].map((m) => {
			const lead = m[0].match(/^\s*/)[0].length;
			return [lineAt(m.index + Math.min(lead, Math.max(m[0].length - 1, 0))), lineAt(m.index + Math.max(m[0].length - 1, 0))];
		})
	);
	// A long match (a function down to its import) ends where the violation is.
	const ending = spans.find(([, b]) => added.has(b));
	if (ending) return ending[1];
	for (const [a, b] of spans) for (let n = a; n <= b; n++) if (added.has(n)) return n;
	return spans[0]?.[0] ?? null;
};

const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escProp = (s) => esc(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

const annotate = async (text, base) => {
	const home = findAgentests(process.cwd());
	const { parseTest } = await import(path.join(home, 'dist', 'index.js'));
	const mergeBase = git('merge-base', base, 'HEAD')?.trim() || base;
	const warnFile = '.agents/warn.json';
	const warn = new Set(fs.existsSync(warnFile) ? (JSON.parse(fs.readFileSync(warnFile, 'utf8')).warn ?? []) : []);
	const tests = new Map();
	const testOf = (id) => {
		if (!tests.has(id)) {
			const f = path.join('.agents', 'tests', id, 'test.yaml');
			tests.set(id, fs.existsSync(f) ? parseTest(fs.readFileSync(f, 'utf8')) : null);
		}
		return tests.get(id);
	};
	const rows = [];
	let preexisting = 0;
	for (const f of parseFindings(text)) {
		const assertion = testOf(f.test)?.assert.find((a) => a.id === f.assertion);
		const res = regexes(assertion?.grep);
		const now = fs.existsSync(f.path) ? fs.readFileSync(f.path, 'utf8') : '';
		const before = git('show', `${mergeBase}:${f.path}`);
		let line = null;
		if (res.length) {
			if (before !== null && count(res, now) <= count(res, before)) {
				preexisting++;
				continue;
			}
			line = matchLine(now, res, addedLines(mergeBase, f.path));
		}
		rows.push({ ...f, line, level: warn.has(f.test) ? 'warning' : 'error' });
	}
	for (const r of rows) console.log(`::${r.level} file=${escProp(r.path)}${r.line ? `,line=${r.line}` : ''},title=${escProp(`${r.test}/${r.assertion}`)}::${esc(r.error)}`);
	const errors = rows.filter((r) => r.level === 'error').length;
	const summary = `agentests: ${errors} blocking, ${rows.length - errors} warning(s) added by this change; ${preexisting} finding(s) already there before it, not counted.`;
	console.log(summary);
	if (process.env.GITHUB_STEP_SUMMARY)
		fs.appendFileSync(
			process.env.GITHUB_STEP_SUMMARY,
			[`### ${summary}`, '', ...(rows.length ? ['| Level | File | Rule | What |', '| --- | --- | --- | --- |', ...rows.map((r) => `| ${r.level} | \`${r.path}${r.line ? `:${r.line}` : ''}\` | ${r.test}/${r.assertion} | ${r.error.replace(/\|/g, '\\|')} |`)] : []), ''].join('\n')
		);
	return errors ? 1 : 0;
};

const baseRef = () => {
	const base = opt('base');
	if (typeof base !== 'string') die('pass --base <ref>, such as origin/main');
	if (!git('rev-parse', '--verify', '--quiet', `${base}^{commit}`)) die(`unknown ref ${base} (fetch it, or check out with fetch-depth: 0)`);
	return base;
};

const annotateCommand = async () => {
	const base = baseRef();
	const text = positional[0] ? fs.readFileSync(positional[0], 'utf8') : fs.readFileSync(0, 'utf8');
	process.exit(await annotate(text, base));
};

const check = async () => {
	const base = baseRef();
	const home = findAgentests(process.cwd());
	const env = { ...process.env };
	if (opt('keyless')) for (const k of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'TYPESAFE_AI_API_KEY']) env[k] ||= PLACEHOLDER;
	const r = run(process.execPath, [path.join(home, 'dist', 'cli', 'index.js'), 'run', '--base', base], { env, timeout: 30 * 60e3 });
	if (r.status === 2 || r.error) {
		const why = (r.stderr || r.stdout || r.error?.message || '').trim().split('\n').pop();
		console.log(`::error title=agentests setup::${esc(why)}`);
		console.log(/key/i.test(why) ? 'Add the key as a repository secret. Pull requests from forks get no secrets.' : '');
		process.exit(2);
	}
	process.exit(await annotate(r.stdout, base));
};

const commands = { install, annotate: annotateCommand, check };
if (!commands[command]) {
	console.log('Usage: node agentests-ci.mjs <install|check|annotate> [--repo .] [--base origin/main] [--keyless] [findings.txt]');
	process.exit(command ? 2 : 0);
}
try {
	await commands[command]();
} catch (e) {
	die(e.message);
}

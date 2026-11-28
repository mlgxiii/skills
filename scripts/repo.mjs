#!/usr/bin/env node
// Repo checks for mlgxiii/skills.
//   node scripts/repo.mjs check      fail if a skill or demo is missing a piece
//   node scripts/repo.mjs projects   print the JSON list of projects CI must verify
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');
const isDir = (p) => existsSync(join(root, p)) && statSync(join(root, p)).isDirectory();
const dirs = (p) => (isDir(p) ? readdirSync(join(root, p)).filter((d) => !d.startsWith('.') && isDir(`${p}/${d}`)) : []);

// plugins/<plugin>/skills/<skill>/SKILL.md: shipped skills, one Claude Code plugin per package, listed in
// .claude-plugin/marketplace.json and in the README. drafts/<plugin>/<skill>/SKILL.md: work in progress, not
// installable yet. Both are checked by an example/ project (CI builds it) and/or tests/<skill>/ (npm test).
const shipped = dirs('plugins').flatMap((pkg) => dirs(`plugins/${pkg}/skills`).map((name) => ({ pkg, name, dir: `plugins/${pkg}/skills/${name}`, draft: false })));
const drafted = dirs('drafts').flatMap((pkg) => dirs(`drafts/${pkg}`).map((name) => ({ pkg, name, dir: `drafts/${pkg}/${name}`, draft: true })));
const skills = [...shipped, ...drafted];
const marketplace = JSON.parse(read('.claude-plugin/marketplace.json'));
// demos/<package>/<demo>/
const demos = dirs('demos').flatMap((pkg) => dirs(`demos/${pkg}`).map((name) => `demos/${pkg}/${name}`));
const projects = [...skills.map((s) => `${s.dir}/example`).filter((p) => existsSync(join(root, p, 'package.json'))), ...demos];

if (process.argv[2] === 'projects') {
	console.log(JSON.stringify(projects));
	process.exit(0);
}
if (process.argv[2] !== 'check') {
	console.error('usage: node scripts/repo.mjs check|projects');
	process.exit(2);
}

const errors = [];
const warnings = [];
const readme = read('README.md');

const seen = new Map();
for (const s of skills) {
	if (seen.has(s.name)) errors.push(`${s.dir}: skill name "${s.name}" is also used by ${seen.get(s.name)}`);
	seen.set(s.name, s.dir);
	const where = `${s.dir}/SKILL.md`;
	if (!existsSync(join(root, where))) {
		errors.push(`${s.dir}: missing SKILL.md`);
		continue;
	}
	const front = read(where).match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
	const name = front.match(/^name:\s*(.+)$/m)?.[1].trim();
	const description = front.match(/^description:\s*(.+)$/m)?.[1].trim();
	if (name !== s.name) errors.push(`${where}: frontmatter name is "${name}", but the folder is "${s.name}"`);
	if (!description) errors.push(`${where}: frontmatter needs a description`);
	if (!s.draft && !readme.includes(`(${where})`)) errors.push(`README.md: add ${s.name} to the skills table, linking (${where})`);
	if (!projects.includes(`${s.dir}/example`) && !isDir(`tests/${s.name}`))
		warnings.push(`${s.name}: nothing in this repo checks it yet (add ${s.dir}/example/ or tests/${s.name}/)`);
}

for (const pkg of dirs('plugins')) {
	if (!existsSync(join(root, `plugins/${pkg}/.claude-plugin/plugin.json`))) errors.push(`plugins/${pkg}: missing .claude-plugin/plugin.json`);
	if (!marketplace.plugins.some((p) => p.name === pkg && p.source === `./plugins/${pkg}`)) errors.push(`.claude-plugin/marketplace.json: list the ${pkg} plugin with source ./plugins/${pkg}`);
}

for (const p of projects) {
	if (!JSON.parse(read(`${p}/package.json`)).scripts?.verify) errors.push(`${p}: package.json needs a "verify" script that runs the skill's verifier`);
}
for (const t of dirs('tests')) {
	if (!seen.has(t)) errors.push(`tests/${t}: no skill named ${t} for these tests`);
}

for (const w of warnings) console.warn(`warning: ${w}`);
if (errors.length) {
	console.error(`Repo check failed:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
	process.exit(1);
}
console.log(`Repo check passed: ${shipped.length} shipped skill(s), ${drafted.length} draft(s), ${projects.length} project(s) to verify.`);

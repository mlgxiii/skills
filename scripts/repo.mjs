#!/usr/bin/env node
// Repo checks for mlgxiii/skills.
//   node scripts/repo.mjs check      fail if a skill or demo is missing a piece
//   node scripts/repo.mjs projects   print the JSON list of projects CI must verify
//   node scripts/repo.mjs readme     rebuild the README's skill tables from the skill folders
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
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
const readme = read('README.md');
// demos/<package>/<demo>/
const demos = dirs('demos').flatMap((pkg) => dirs(`demos/${pkg}`).map((name) => `demos/${pkg}/${name}`));
const projects = [...skills.map((s) => `${s.dir}/example`).filter((p) => existsSync(join(root, p, 'package.json'))), ...demos];

if (process.argv[2] === 'projects') {
	console.log(JSON.stringify(projects));
	process.exit(0);
}

// ---- README skill tables, generated from the skill folders ----
// The text between the markers is rebuilt from each SKILL.md (the first sentence of its description) and
// tests/<skill>/. `readme` writes it; `check` fails when the README is out of date.
const START = '<!-- skills:start -->';
const END = '<!-- skills:end -->';
const PLUGIN_TITLES = { agentests: 'agentests', 'bref-ui': 'Bref UI', 'lastware-work': 'Lastware work' };
const summary = (dir) => {
	if (!existsSync(join(root, dir, 'SKILL.md'))) return '';
	const front = read(`${dir}/SKILL.md`).match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
	const description = front.match(/^description:\s*(.+)$/m)?.[1].trim() ?? '';
	// The first sentence: what it does. The rest of a description is when to use it.
	return (description.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? description).replace(/\|/g, '\\|');
};
const checkedBy = (name) => (isDir(`tests/${name}`) ? dirs(`tests/${name}`).join(', ') : '');
const table = (list) => [
	'| Skill | What it does | Checked by |',
	'| --- | --- | --- |',
	...list.map((s) => `| [${s.name}](${s.dir}/SKILL.md) | ${summary(s.dir)} | ${checkedBy(s.name) || '—'} |`)
];
const skillTables = () => {
	const out = [];
	for (const pkg of dirs('plugins')) {
		const plugin = JSON.parse(read(`plugins/${pkg}/.claude-plugin/plugin.json`));
		const list = shipped.filter((s) => s.pkg === pkg);
		out.push(`### ${PLUGIN_TITLES[pkg] ?? pkg} · \`/plugin install ${pkg}@lastware\``, '', plugin.description, '');
		const groupsFile = `plugins/${pkg}/groups.json`;
		if (existsSync(join(root, groupsFile))) {
			const groups = JSON.parse(read(groupsFile));
			for (const [title, names] of Object.entries(groups)) {
				const inGroup = names.map((n) => list.find((s) => s.name === n)).filter(Boolean);
				if (inGroup.length) out.push(`**${title}**`, '', ...table(inGroup), '');
			}
			const ungrouped = list.filter((s) => !Object.values(groups).flat().includes(s.name));
			if (ungrouped.length) out.push('**Other**', '', ...table(ungrouped), '');
		} else out.push(...table(list), '');
	}
	if (drafted.length) out.push('### Drafts · not installable yet', '', 'Written, with checks, but not yet run on real work. They move into a plugin once they have been.', '', ...table(drafted), '');
	return out.join('\n').trimEnd();
};
const withTables = (text) => {
	const a = text.indexOf(START);
	const b = text.indexOf(END);
	if (a === -1 || b === -1) return null;
	return `${text.slice(0, a + START.length)}\n\n${skillTables()}\n\n${text.slice(b)}`;
};
if (process.argv[2] === 'readme') {
	const next = withTables(readme);
	if (!next) {
		console.error(`README.md needs ${START} and ${END} markers`);
		process.exit(2);
	}
	writeFileSync(join(root, 'README.md'), next);
	console.log('README.md skill tables rebuilt.');
	process.exit(0);
}

if (process.argv[2] !== 'check') {
	console.error('usage: node scripts/repo.mjs check|projects|readme');
	process.exit(2);
}

const errors = [];
const warnings = [];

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

if (withTables(readme) !== readme) errors.push('README.md: skill tables are out of date (run node scripts/repo.mjs readme)');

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

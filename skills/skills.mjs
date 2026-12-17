#!/usr/bin/env node
/**
 * The skills catalogue (skills/README.md): check skills against the standard (skills/STANDARD.md),
 * write the index, install skills for an assistant, start a new one, and take in a publisher's.
 * Node 18+, no packages.
 *
 *   node skills/skills.mjs check                      every skill against the standard, and the index
 *                                                     up to date (exit 1 if not)
 *   node skills/skills.mjs index                      write skills/INDEX.md and skills/index.json
 *   node skills/skills.mjs list [--tool <id>] [--tag <t>] [--source <s>]
 *   node skills/skills.mjs new <name>                 a new skill from skills/_template
 *   node skills/skills.mjs install <name…|--all|--tool <id>|--tag <t>|--source <s>> [--to user|project <dir>|zip] [--force]
 *        user (default):   ~/.claude/skills (Claude Code, every project)
 *        project <dir>:    <dir>/.claude/skills (Claude Code, that project only)
 *        zip:              skills/dist/<name>.zip (or --out <dir>), to upload in the Claude apps
 *        --force:          replace a folder of the same name that this command did not install
 *   node skills/skills.mjs import <git url> <folder in it> [--name <n>] [--source <publisher>] [--ref <branch|tag|commit>]
 *                                 [--tags <a,b>] [--tools <id,id>]
 *                                                     a publisher's skill, with its licence, into skills/<name>
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const SKILLS = path.dirname(fileURLToPath(import.meta.url));
/** The source of a first-party skill; any other source is a publisher's, imported with its licence. */
export const OURS = 'devvy';
/** Written into every folder `install` makes, so it can update its own copy and never replaces someone else's. */
export const MARKER = '.devvy-skill.json';
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const SECRET = /(sk-ant-[A-Za-z0-9_-]{20,}|ATATT3[A-Za-z0-9_=-]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[abprs]-[A-Za-z0-9-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY)/;
const BINARY = /\.(png|jpe?g|gif|webp|ico|zip|gz|tgz|pdf|woff2?|ttf|otf)$/i;
const LICENCE_FILES = ['LICENSE', 'LICENSE.txt', 'LICENSE.md'];

// ------------------------------------------------------------------------------------- reading

/**
 * The YAML front matter of a SKILL.md: the subset skills use (key: value, quoted or plain, a folded
 * or literal block, and one level of nested map such as metadata). Returns { data, body }.
 */
export function parseSkill(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { data: null, body: text };
  const data = {};
  const lines = m[1].split(/\r?\n/);
  let map = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const kv = /^(\s*)([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) {
      // A plain value folded onto the next lines (description: words…\n  more words).
      const target = map ?? data;
      const last = Object.keys(target).at(-1);
      if (last && typeof target[last] === 'string') target[last] = `${target[last]} ${line.trim()}`.trim();
      continue;
    }
    const [, indent, key, raw] = kv;
    const target = indent.length ? (map ?? data) : data;
    if (!indent.length) map = null;
    let value = raw.replace(/\s+#.*$/, '').trim();
    if (value === '' && !indent.length) { data[key] = {}; map = data[key]; continue; }
    if (value === '>' || value === '|' || value === '>-' || value === '|-') {
      const block = [];
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || !lines[i + 1].trim())) block.push(lines[++i].trim());
      value = value.startsWith('>') ? block.join(' ').replace(/\s+/g, ' ').trim() : block.join('\n').trim();
    } else if (/^["']/.test(value)) {
      // A quoted value, possibly over several lines: up to the line that ends with the same quote.
      const q = value[0];
      while (!(value.length > 1 && value.endsWith(q) && !value.endsWith(`\\${q}`)) && i + 1 < lines.length) value = `${value} ${lines[++i].trim()}`;
      value = value.slice(1, value.endsWith(q) ? -1 : undefined);
      if (q === '"') value = value.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      else value = value.replace(/''/g, "'");
    }
    target[key] = value;
  }
  return { data, body: text.slice(m[0].length) };
}

const list = (s) => (typeof s === 'string' ? s.split(',').map((x) => x.trim()).filter(Boolean) : Array.isArray(s) ? s : []);

/** Every skill folder: <dir>/<name>/SKILL.md (not _template, dist or node_modules). */
export function skillDirs(dir = SKILLS) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.') && !['dist', 'node_modules'].includes(d.name) && fs.existsSync(path.join(dir, d.name, 'SKILL.md')))
    .map((d) => path.join(dir, d.name)).sort();
}

const licenceFile = (dir) => LICENCE_FILES.find((f) => fs.existsSync(path.join(dir, f))) ?? '';

/**
 * The licence as the index shows it: the front matter's `license` when it names one, else the
 * licence the skill's licence file holds (recognised from its text), else a pointer to the file.
 */
function licenceOf(dir, field) {
  const file = licenceFile(dir);
  if (field && !/\bLICENSE(\.txt|\.md)?\b/.test(field)) return field;
  if (!file) return field;
  const text = fs.readFileSync(path.join(dir, file), 'utf8');
  if (/Apache License\s+Version 2\.0/.test(text)) return 'Apache-2.0';
  if (/^\s*MIT License/.test(text) || /Permission is hereby granted, free of charge/.test(text)) return 'MIT';
  if (/Redistribution and use in source and binary forms/.test(text)) return 'BSD';
  return `see ${file}`;
}

/** One skill as the index lists it. */
export function readSkill(dir) {
  const text = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
  const { data, body } = parseSkill(text);
  const meta = (data && typeof data.metadata === 'object' ? data.metadata : {}) ?? {};
  return {
    folder: path.basename(dir), dir, text, body, data,
    name: data?.name ?? '', description: data?.description ?? '',
    license: licenceOf(dir, typeof data?.license === 'string' ? data.license : ''), licenseFile: licenceFile(dir),
    source: meta.source ?? '', owner: meta.owner ?? '', version: meta.version ?? '',
    tags: list(meta.tags), tools: list(meta.tools), upstream: meta.upstream ?? '',
    lines: text.split('\n').length,
  };
}

/**
 * The Devvy tool ids a skill may name: every screen, tool (mode) and other name in docs/tools/ids.json
 * (written by `npm run docs` in studio/). Names too, for the index.
 */
export function devvyTools(root = path.dirname(SKILLS)) {
  const tools = new Map();
  const idsFile = path.join(root, 'docs', 'tools', 'ids.json');
  const known = fs.existsSync(idsFile);
  if (known) {
    for (const t of JSON.parse(fs.readFileSync(idsFile, 'utf8')).tools ?? []) {
      tools.set(t.id, t.name);
      for (const m of t.modes ?? []) if (!tools.has(m.id)) tools.set(m.id, `${t.name} › ${m.name}`);
      for (const a of t.aliases ?? []) if (!tools.has(a.id)) tools.set(a.id, a.name);
    }
  }
  return { tools, known };
}

// ------------------------------------------------------------------------------------- checking

/** Problems with one skill against skills/STANDARD.md: { errors: [...], warnings: [...] }. */
export function checkSkill(s, devvy = devvyTools()) {
  const errors = [], warnings = [];
  if (!s.data) return { errors: ['SKILL.md has no front matter (--- name: … description: … ---)'], warnings };
  if (!NAME.test(s.name) || s.name.length > 64) errors.push('name: lower case and dashes, at most 64 characters');
  if (s.name !== s.folder) errors.push(`name "${s.name}" must be the folder's name "${s.folder}"`);
  if (!s.description) errors.push('description: say what it does and when to use it');
  else if (s.description.length > 1024) errors.push(`description: at most 1024 characters (it has ${s.description.length})`);
  if (!s.source) errors.push(`metadata.source: ${OURS}, or the publisher (anthropic, mattpocock, …)`);
  if (!s.owner) errors.push('metadata.owner: who looks after it here');
  if (!SEMVER.test(s.version)) errors.push('metadata.version: x.y.z');
  if (s.source && s.source !== OURS) {
    if (!/^https?:\/\/\S+\/tree\/[0-9a-f]{40}\//.test(s.upstream)) errors.push('metadata.upstream: where this imported skill came from, at the exact commit (https://…/tree/<40-character commit>/<path>)');
    if (!s.licenseFile) errors.push(`an imported skill keeps its licence: ${LICENCE_FILES.join(', ')}`);
  }
  for (const t of s.tools) {
    if (!devvy.known) { warnings.push('docs/tools/ids.json is missing (npm run docs in studio/): tool ids not checked'); break; }
    if (!devvy.tools.has(t)) errors.push(`metadata.tools: "${t}" is not a Devvy tool id (see docs/tools/ids.json)`);
  }
  if (s.lines > 500) warnings.push(`SKILL.md has ${s.lines} lines: move long parts to references/`);
  for (const f of walk(s.dir)) {
    const rel = path.relative(s.dir, f).split(path.sep).join('/');
    if (fs.lstatSync(f).isSymbolicLink()) { errors.push(`${rel}: a link, not a file (skills hold only their own files)`); continue; }
    if (BINARY.test(f)) continue;
    if (SECRET.test(fs.readFileSync(f, 'utf8'))) errors.push(`${rel}: something that looks like a credential`);
  }
  return { errors, warnings };
}

/** Every file (and link) under a folder, sorted, without node_modules, .git and install markers. */
function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['node_modules', '.git'].includes(e.name)) out.push(...walk(p)); } else if (e.name !== MARKER && e.name !== '.DS_Store') out.push(p);
  }
  return out;
}

// ------------------------------------------------------------------------------------- the index

const SOURCE_NAMES = { [OURS]: 'Devvy', anthropic: 'Anthropic', mattpocock: 'Matt Pocock', obra: 'Jesse Vincent (superpowers)' };
const sourceName = (s) => SOURCE_NAMES[s] ?? s;
const short = (d) => (d.length > 160 ? `${d.slice(0, 157).replace(/\s+\S*$/, '')}…` : d).replace(/\|/g, '\\|');

/** skills/INDEX.md and skills/index.json, from the skills as they are. */
export function buildIndex(skills, devvy = devvyTools()) {
  const json = {
    note: 'Generated by skills/skills.mjs index. Do not edit: change the skills and run it again.',
    skills: skills.map((s) => ({ name: s.name, description: s.description, source: s.source, owner: s.owner, version: s.version, license: s.license, tags: s.tags, tools: s.tools, ...(s.upstream ? { upstream: s.upstream } : {}), path: `skills/${s.folder}/SKILL.md` })),
  };
  const link = (s) => `[${s.name}](${s.folder}/SKILL.md)`;
  const row = (s) => `| ${link(s)} | ${short(s.description)} | ${sourceName(s.source)} | ${s.version} |`;
  const head = '| Skill | What it does | From | Version |\n|---|---|---|---|';
  const ours = skills.filter((s) => s.source === OURS).length;
  const md = ['# Skills catalogue', '',
    `${skills.length} skills: ${ours} of Devvy's own, ${skills.length - ours} imported from other publishers. `
      + 'How to use and add them: [README.md](README.md). Generated by `node skills/skills.mjs index`: do not edit by hand.', ''];

  const byTool = new Map();
  for (const s of skills) for (const t of s.tools) byTool.set(t, [...(byTool.get(t) ?? []), s]);
  md.push('## By Devvy tool', '', 'The tool, and the skills that help with it (open a skill for what it does).', '');
  if (!byTool.size) md.push('No skill names a Devvy tool yet.', '');
  else {
    md.push('| Devvy tool | Id | Skills |', '|---|---|---|');
    for (const [t, ss] of [...byTool].sort((a, b) => (devvy.tools.get(a[0]) ?? a[0]).localeCompare(devvy.tools.get(b[0]) ?? b[0]))) {
      md.push(`| ${devvy.tools.get(t) ?? t} | \`${t}\` | ${ss.map(link).join(', ')} |`);
    }
    md.push('', '### The skills for tools', '', head, ...skills.filter((s) => s.tools.length).map(row), '');
  }

  const standalone = skills.filter((s) => !s.tools.length);
  md.push('## Standalone', '', 'Skills that are not about one Devvy tool.', '');
  md.push(standalone.length ? `${head}\n${standalone.map(row).join('\n')}` : 'None yet.', '');

  const byTag = new Map();
  for (const s of skills) for (const t of s.tags) byTag.set(t, [...(byTag.get(t) ?? []), s]);
  md.push('## By tag', '');
  for (const [t, ss] of [...byTag].sort((a, b) => a[0].localeCompare(b[0]))) md.push(`- **${t}**: ${ss.map(link).join(', ')}`);
  md.push('');

  const bySource = new Map();
  for (const s of skills) bySource.set(s.source, [...(bySource.get(s.source) ?? []), s]);
  md.push('## By source', '');
  for (const [src, ss] of [...bySource].sort((a, b) => (a[0] === OURS ? -1 : b[0] === OURS ? 1 : a[0].localeCompare(b[0])))) {
    md.push(`### ${sourceName(src)}`, '', '| Skill | Owner here | Licence | Upstream |', '|---|---|---|---|',
      ...ss.map((s) => `| ${link(s)} | ${s.owner} | ${s.licenseFile ? `[${s.license}](${s.folder}/${s.licenseFile})` : s.license} | ${s.upstream ? `[source](${s.upstream})` : 'here'} |`), '');
  }
  return { md: `${md.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`, json: `${JSON.stringify(json, null, 2)}\n` };
}

// ------------------------------------------------------------------------------------- zip

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** A zip file of { name (forward slashes), data (Buffer), mode } entries: deflate, UTF-8 names, Unix modes. */
export function zipBuffer(entries) {
  const parts = [], central = [];
  let offset = 0;
  // A fixed date (1 January 2026), so the same skill always gives the same file.
  const time = 0, date = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const packed = zlib.deflateRawSync(e.data, { level: 9 });
    const stored = packed.length >= e.data.length;
    const body = stored ? e.data : packed;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(stored ? 0 : 8, 8);
    head.writeUInt16LE(time, 10); head.writeUInt16LE(date, 12); head.writeUInt32LE(crc32(e.data), 14);
    head.writeUInt32LE(body.length, 18); head.writeUInt32LE(e.data.length, 22); head.writeUInt16LE(name.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE((3 << 8) | 20, 4); head.copy(dir, 6, 4, 30);
    dir.writeUInt32LE((((e.mode ?? 0o644) | 0o100000) << 16) >>> 0, 38); dir.writeUInt32LE(offset, 42);
    parts.push(head, name, body);
    central.push(dir, name);
    offset += 30 + name.length + body.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

/** A skill as a zip with one top folder, <name>/…: what the Claude apps take under Skills › Upload. */
export function zipSkill(s) {
  return zipBuffer(walk(s.dir).filter((f) => !fs.lstatSync(f).isSymbolicLink()).map((f) => ({
    name: `${s.name}/${path.relative(s.dir, f).split(path.sep).join('/')}`, data: fs.readFileSync(f), mode: fs.statSync(f).mode & 0o777,
  })));
}

// ------------------------------------------------------------------------------------- commands

function copyDir(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

const VALUE_FLAGS = ['--tool', '--tag', '--source', '--to', '--out', '--name', '--ref', '--tags', '--tools'];
/** { names: [positional…], opts: { '--flag': value | true } }; `--to project <dir>` keeps the folder in opts['project']. */
function parseArgs(args) {
  const names = [], opts = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) { names.push(a); continue; }
    if (!VALUE_FLAGS.includes(a)) { opts[a] = true; continue; }
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) throw new Error(`${a} needs a value`);
    opts[a] = args[++i];
    if (a === '--to' && opts[a] === 'project') {
      if (args[i + 1] === undefined || args[i + 1].startsWith('--')) throw new Error('--to project needs the project folder');
      opts.project = args[++i];
    }
  }
  return { names, opts };
}

function pick(skills, { names, opts }) {
  if (opts['--all']) return skills;
  if (opts['--tool']) return skills.filter((s) => s.tools.includes(opts['--tool']));
  if (opts['--tag']) return skills.filter((s) => s.tags.includes(opts['--tag']));
  if (opts['--source']) return skills.filter((s) => s.source === opts['--source']);
  return names.map((n) => skills.find((s) => s.name === n) ?? (() => { throw new Error(`no skill "${n}" (node skills/skills.mjs list)`); })());
}

/** Copies a skill to <base>/<name> and marks it as installed by this command; false when the folder there is someone else's. */
function installSkill(s, base, force) {
  const dest = path.join(base, s.name);
  if (fs.existsSync(dest) && !fs.existsSync(path.join(dest, MARKER)) && !force) return false;
  // Whole or not at all: build the new copy beside it, then swap.
  const tmp = path.join(base, `.${s.name}.installing`);
  copyDir(s.dir, tmp);
  fs.writeFileSync(path.join(tmp, MARKER), `${JSON.stringify({ name: s.name, version: s.version, by: 'skills.mjs install', at: new Date().toISOString() }, null, 2)}\n`);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(tmp, dest);
  return true;
}

/**
 * Runs one command. `env` is for tests: `dir` the catalogue folder, `root` the repository (for
 * docs/tools/ids.json), `home` the home folder skills install into.
 */
export function main(argv = process.argv.slice(2), env = {}) {
  const dir = env.dir ?? SKILLS, home = env.home ?? os.homedir();
  const [cmd, ...rest] = argv;
  const args = parseArgs(rest);
  const { opts } = args;
  const skills = skillDirs(dir).map(readSkill);
  const devvy = devvyTools(env.root ?? path.dirname(dir));

  if (cmd === 'check') {
    let bad = 0;
    for (const s of skills) {
      const { errors, warnings } = checkSkill(s, devvy);
      if (!errors.length && !warnings.length) { console.log(`✓ ${s.folder}`); continue; }
      console.log(`${errors.length ? '✗' : '!'} ${s.folder}`);
      for (const e of errors) console.log(`    ✗ ${e}`);
      for (const w of warnings) console.log(`    ! ${w}`);
      bad += errors.length;
    }
    const { md, json } = buildIndex(skills, devvy);
    const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
    if (read(path.join(dir, 'INDEX.md')) !== md || read(path.join(dir, 'index.json')) !== json) { console.log('✗ skills/INDEX.md or index.json is out of date: node skills/skills.mjs index'); bad++; }
    console.log(bad ? `\n${bad} to fix.` : `\n${skills.length} skills meet the standard.`);
    return bad ? 1 : 0;
  }

  if (cmd === 'index') {
    const { md, json } = buildIndex(skills, devvy);
    fs.writeFileSync(path.join(dir, 'INDEX.md'), md);
    fs.writeFileSync(path.join(dir, 'index.json'), json);
    console.log(`wrote skills/INDEX.md and skills/index.json (${skills.length} skills)`);
    return 0;
  }

  if (cmd === 'list') {
    const chosen = pick(skills, rest.length ? args : { names: [], opts: { '--all': true } });
    for (const s of chosen) console.log(`${s.name.padEnd(32)} ${sourceName(s.source).padEnd(28)} ${s.tools.length ? `[${s.tools.join(', ')}] ` : ''}${short(s.description).slice(0, 100)}`);
    return 0;
  }

  if (cmd === 'new') {
    const name = args.names[0];
    if (!name || !NAME.test(name) || name.length > 64) throw new Error('usage: skills.mjs new <name> (lower case and dashes, at most 64 characters)');
    const dest = path.join(dir, name);
    if (fs.existsSync(dest)) throw new Error(`skills/${name} already exists`);
    copyDir(path.join(dir, '_template'), dest);
    const f = path.join(dest, 'SKILL.md');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('name: my-skill', `name: ${name}`).replace('# My skill', `# ${name.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}`));
    console.log(`made skills/${name}/SKILL.md: fill it in (skills/STANDARD.md), then node skills/skills.mjs index && node skills/skills.mjs check`);
    return 0;
  }

  if (cmd === 'install') {
    const chosen = pick(skills, args);
    if (!chosen.length) throw new Error('name the skills: install <name…>, --all, --tool <id>, --tag <t> or --source <s>');
    const to = opts['--to'] ?? 'user';
    if (to === 'zip') {
      const out = path.resolve(opts['--out'] ?? path.join(dir, 'dist'));
      fs.mkdirSync(out, { recursive: true });
      for (const s of chosen) {
        fs.writeFileSync(path.join(out, `${s.name}.zip`), zipSkill(s));
        console.log(`${path.join(out, `${s.name}.zip`)}`);
      }
      console.log('Upload a zip in the Claude app or claude.ai: Customize › Skills › Add › Upload skill.');
      return 0;
    }
    if (to !== 'user' && to !== 'claude' && to !== 'project') throw new Error(`--to ${to}: use user, project <dir> or zip`);
    const base = to === 'project' ? path.join(path.resolve(opts.project), '.claude', 'skills') : path.join(home, '.claude', 'skills');
    fs.mkdirSync(base, { recursive: true });
    let kept = 0;
    for (const s of chosen) {
      if (installSkill(s, base, !!opts['--force'])) console.log(`${s.name} -> ${path.join(base, s.name)}`);
      else { kept++; console.log(`${s.name}: not installed. ${path.join(base, s.name)} is there already and was not installed by this command (--force replaces it)`); }
    }
    console.log('Claude Code finds them in its next session. For another assistant, give it the SKILL.md to read.');
    return kept ? 1 : 0;
  }

  if (cmd === 'import') {
    const [url, sub] = args.names;
    if (!url || !sub) throw new Error('usage: skills.mjs import <git url> <folder in it> [--name <n>] [--source <publisher>] [--ref <branch|tag|commit>] [--tags <a,b>] [--tools <id,id>]');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-import-'));
    try {
      // One commit, by branch, tag or commit id; nothing of the repository is run.
      const git = (...a) => execFileSync('git', ['-C', tmp, '-c', 'core.hooksPath=/dev/null', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
      git('init', '-q');
      git('fetch', '-q', '--depth', '1', url, opts['--ref'] ?? 'HEAD');
      git('checkout', '-q', 'FETCH_HEAD');
      const commit = git('rev-parse', 'HEAD');
      const from = path.join(tmp, sub);
      if (!fs.existsSync(path.join(from, 'SKILL.md'))) throw new Error(`no SKILL.md in ${sub}`);
      const link = walk(from).find((f) => fs.lstatSync(f).isSymbolicLink());
      if (link) throw new Error(`${path.relative(from, link)} is a link, not a file: not imported`);
      const theirs = parseSkill(fs.readFileSync(path.join(from, 'SKILL.md'), 'utf8'));
      if (!theirs.data) throw new Error(`the SKILL.md in ${sub} has no front matter`);
      const name = opts['--name'] ?? theirs.data.name ?? path.basename(sub);
      if (!NAME.test(name)) throw new Error(`"${name}" is not a skill name; pass --name`);
      const licence = LICENCE_FILES.map((f) => path.join(from, f)).find((f) => fs.existsSync(f))
        ?? LICENCE_FILES.map((f) => path.join(tmp, f)).find((f) => fs.existsSync(f));
      if (!licence) throw new Error('it has no licence file (LICENSE, LICENSE.txt or LICENSE.md, in the folder or the repository): not imported');
      const dest = path.join(dir, name);
      copyDir(from, dest);
      if (!licenceFile(dest)) fs.copyFileSync(licence, path.join(dest, 'LICENSE'));
      // The catalogue's metadata, added to theirs; everything else in their SKILL.md stays as it is.
      const base = url.replace(/\.git$/, '').replace(/\/$/, '');
      const upstream = `${base}/tree/${commit}/${sub.split(path.sep).join('/').replace(/^\.?\/+|\/+$/g, '')}`;
      const publisher = /^https?:\/\/[^/]+\/([^/]+)\//.exec(base)?.[1].toLowerCase().replace(/[^a-z0-9]/g, '') ?? 'publisher';
      const source = opts['--source'] ?? (publisher === 'anthropics' ? 'anthropic' : publisher);
      const f = path.join(dest, 'SKILL.md');
      const t = fs.readFileSync(f, 'utf8');
      const meta = ['metadata:', `  source: ${source}`, '  owner: Devvy (imported)', '  version: 1.0.0', `  upstream: ${upstream}`,
        ...(opts['--tags'] ? [`  tags: ${opts['--tags']}`] : []), ...(opts['--tools'] ? [`  tools: ${opts['--tools']}`] : [])].join('\n');
      const withName = name !== theirs.data.name ? t.replace(/^name:.*$/m, `name: ${name}`) : t;
      // Theirs may already have a metadata map: ours goes inside it, theirs stays.
      fs.writeFileSync(f, /^metadata:\s*$/m.test(withName)
        ? withName.replace(/^metadata:\s*$/m, meta)
        : withName.replace(/\n---\r?\n/, `\n${meta}\n---\n`));
      console.log(`imported ${name} from ${upstream}\nnow: read every file of it, check its licence, set tags and tools in skills/${name}/SKILL.md, then node skills/skills.mjs index && node skills/skills.mjs check`);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    return 0;
  }

  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 21).filter((l) => l.startsWith(' *')).map((l) => l.slice(3)).join('\n'));
  return cmd && cmd !== 'help' && cmd !== '--help' ? 2 : 0;
}

const isMain = !!process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  try { process.exitCode = main(); } catch (e) { console.error(`skills: ${e.message}`); process.exitCode = 1; }
}

// The skills catalogue (skills/skills.mjs): reading SKILL.md, the standard, the index, installing,
// the zip, importing, and the catalogue as it is in the repository.  node --test skills/skills.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { MARKER, SKILLS, buildIndex, checkSkill, main, parseSkill, readSkill, skillDirs, zipBuffer } from './skills.mjs';

const devvy = { tools: new Map([['json-tools', 'JSON Formatter'], ['pdf-studio', 'PDF Studio']]), known: true };
const COMMIT = 'a'.repeat(40);
const temp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

function skill(name, frontmatter, body = '# A skill\n\nSteps.\n', extra = {}) {
  const dir = path.join(temp('skills-'), name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\n${frontmatter}\n---\n${body}`);
  for (const [f, text] of Object.entries(extra)) fs.writeFileSync(path.join(dir, f), text);
  return readSkill(dir);
}
const ours = (name, more = '') => `name: ${name}\ndescription: Does a thing. Use when someone asks for the thing.\nlicense: AGPL-3.0-only\nmetadata:\n  source: devvy\n  owner: Devvy\n  version: 1.0.0${more}`;

/** Runs a command quietly; returns { code, out }. */
function run(argv, env) {
  const log = console.log; const out = [];
  console.log = (...a) => out.push(a.join(' '));
  try { return { code: main(argv, env), out: out.join('\n') }; } finally { console.log = log; }
}

/** A catalogue folder of its own, with the template and two skills, and an empty home. */
function catalogue() {
  const root = temp('skills-cat-');
  const dir = path.join(root, 'skills');
  fs.mkdirSync(path.join(dir, 'alpha', 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'beta'));
  fs.cpSync(path.join(SKILLS, '_template'), path.join(dir, '_template'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'alpha', 'SKILL.md'), `---\n${ours('alpha', '\n  tags: data')}\n---\n# Alpha\n`);
  fs.writeFileSync(path.join(dir, 'alpha', 'scripts', 'go.sh'), '#!/bin/sh\necho go\n', { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'beta', 'SKILL.md'), `---\n${ours('beta', '\n  tags: docs')}\n---\n# Beta\n`);
  return { dir, root, home: path.join(root, 'home') };
}

/** The files in a zip, read from its central directory: { name: Buffer }. */
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'has an end-of-central-directory record');
  const files = {};
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), at = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const raw = buf.subarray(start, start + size);
    files[name] = method === 8 ? zlib.inflateRawSync(raw) : raw;
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return files;
}

test('reads the front matter skills use: plain, quoted, folded, and the metadata map', () => {
  const { data, body } = parseSkill('---\nname: a-skill\ndescription: >\n  Two lines\n  folded.\nlicense: "Apache-2.0"\nmetadata:\n  source: anthropic\n  tags: x, y\n---\n# Body\n');
  assert.equal(data.name, 'a-skill');
  assert.equal(data.description, 'Two lines folded.');
  assert.equal(data.license, 'Apache-2.0');
  assert.deepEqual(data.metadata, { source: 'anthropic', tags: 'x, y' });
  assert.equal(body, '# Body\n');
});

test('a quoted description over several lines, with escaped quotes', () => {
  const { data } = parseSkill('---\nname: x\ndescription: "Use it when a \\"quoted\\" word\n  spans lines"\nlicense: Complete terms in LICENSE.txt\n---\n');
  assert.equal(data.description, 'Use it when a "quoted" word spans lines');
  assert.equal(data.license, 'Complete terms in LICENSE.txt');
});

test('a skill that follows the standard passes', () => {
  const s = skill('good-skill', ours('good-skill', '\n  tags: a, b\n  tools: json-tools'));
  assert.deepEqual(checkSkill(s, devvy), { errors: [], warnings: [] });
  assert.deepEqual(s.tools, ['json-tools']);
});

test('the standard: name, description, source, owner, version, tool ids, credentials, links', () => {
  const errs = (s) => checkSkill(s, devvy).errors.join('\n');
  assert.match(errs(skill('Bad_Name', ours('Bad_Name'))), /name: lower case/);
  assert.match(errs(skill('folder-a', ours('other-name'))), /must be the folder's name/);
  assert.match(errs(skill('no-meta', 'name: no-meta\ndescription: x')), /metadata.source[\s\S]*metadata.owner[\s\S]*metadata.version/);
  assert.match(errs(skill('long-desc', ours('long-desc').replace('Does a thing. Use when someone asks for the thing.', 'x'.repeat(1100)))), /at most 1024/);
  assert.match(errs(skill('bad-tool', ours('bad-tool', '\n  tools: no-such-tool'))), /"no-such-tool" is not a Devvy tool id/);
  assert.match(errs(skill('leaky', ours('leaky'), '# x\n\nkey: AKIAABCDEFGHIJKLMNOP\n')), /SKILL\.md: something that looks like a credential/);
  assert.match(errs(skill('leaky-file', ours('leaky-file'), undefined, { 'notes.txt': `-----BEGIN RSA PRIVATE KEY-----\n` })), /notes\.txt: something that looks like a credential/);
  const linked = skill('linked', ours('linked'));
  fs.symlinkSync(os.tmpdir(), path.join(linked.dir, 'outside'));
  assert.match(errs(linked), /outside: a link, not a file/);
});

test('tool ids are not checked, with a warning, when the id list is missing', () => {
  const s = skill('some-tool', ours('some-tool', '\n  tools: anything'));
  const { errors, warnings } = checkSkill(s, { tools: new Map(), known: false });
  assert.deepEqual(errors, []);
  assert.match(warnings.join(), /ids\.json is missing/);
});

test('an imported skill keeps its licence and where it came from, at a commit', () => {
  const theirs = 'name: their-skill\ndescription: Theirs. Use when asked.\nmetadata:\n  source: anthropic\n  owner: Devvy (imported)\n  version: 1.0.0';
  assert.match(checkSkill(skill('their-skill', theirs), devvy).errors.join('\n'), /metadata.upstream[\s\S]*keeps its licence/);
  const branch = skill('their-skill', `${theirs}\n  upstream: https://github.com/anthropics/skills/tree/main/skills/x`, undefined, { LICENSE: 'MIT License' });
  assert.match(checkSkill(branch, devvy).errors.join('\n'), /at the exact commit/);
  const ok = skill('their-skill', `${theirs}\n  upstream: https://github.com/anthropics/skills/tree/${COMMIT}/skills/x`, undefined, { 'LICENSE.txt': '   Apache License\n   Version 2.0, January 2004\n' });
  assert.deepEqual(checkSkill(ok, devvy).errors, []);
  assert.equal(ok.license, 'Apache-2.0');
});

test('the index lists skills under each tool they name, the rest as standalone, and by tag and source', () => {
  const a = skill('pdf-helper', ours('pdf-helper', '\n  tags: documents\n  tools: pdf-studio, json-tools'));
  const b = skill('team-ways', ours('team-ways', '\n  tags: process'));
  const { md, json } = buildIndex([a, b], devvy);
  assert.match(md, /\| PDF Studio \| `pdf-studio` \| \[pdf-helper\]/);
  assert.match(md, /\| JSON Formatter \| `json-tools` \| \[pdf-helper\]/);
  assert.match(md, /## Standalone[\s\S]*team-ways/);
  assert.match(md, /\*\*documents\*\*: \[pdf-helper\]/);
  assert.match(md, /### Devvy\n/);
  assert.deepEqual(JSON.parse(json).skills.map((s) => [s.name, s.license, s.path]), [['pdf-helper', 'AGPL-3.0-only', 'skills/pdf-helper/SKILL.md'], ['team-ways', 'AGPL-3.0-only', 'skills/team-ways/SKILL.md']]);
});

test('index writes the catalogue; check fails until it is current', () => {
  const env = catalogue();
  assert.equal(run(['check'], env).code, 1);
  assert.equal(run(['index'], env).code, 0);
  assert.equal(run(['check'], env).code, 0);
  fs.appendFileSync(path.join(env.dir, 'beta', 'SKILL.md'), '\nMore.\n');
  assert.equal(run(['check'], env).code, 0, 'the body is not in the index');
  fs.writeFileSync(path.join(env.dir, 'beta', 'SKILL.md'), `---\n${ours('beta', '\n  tags: other')}\n---\n# Beta\n`);
  assert.match(run(['check'], env).out, /out of date/);
});

test('list filters by tag, tool and source', () => {
  const env = catalogue();
  assert.match(run(['list'], env).out, /alpha[\s\S]*beta/);
  const byTag = run(['list', '--tag', 'docs'], env).out;
  assert.match(byTag, /beta/);
  assert.doesNotMatch(byTag, /alpha/);
  assert.equal(run(['list', '--source', 'nobody'], env).out, '');
});

test('new starts a skill from the template; a taken or bad name is refused', () => {
  const env = catalogue();
  assert.equal(run(['new', 'fresh-skill'], env).code, 0);
  const made = readSkill(path.join(env.dir, 'fresh-skill'));
  assert.equal(made.name, 'fresh-skill');
  assert.match(made.body, /^# Fresh skill/m);
  assert.deepEqual(checkSkill(made, { tools: new Map(), known: true }).errors, []);
  assert.throws(() => run(['new', 'fresh-skill'], env), /already exists/);
  assert.throws(() => run(['new', 'Bad Name'], env), /lower case and dashes/);
});

test('install copies skills into the home folder and into a project, with a marker', () => {
  const env = catalogue();
  assert.equal(run(['install', 'alpha'], env).code, 0);
  const user = path.join(env.home, '.claude', 'skills', 'alpha');
  assert.equal(fs.readFileSync(path.join(user, 'SKILL.md'), 'utf8'), fs.readFileSync(path.join(env.dir, 'alpha', 'SKILL.md'), 'utf8'));
  assert.ok(fs.existsSync(path.join(user, 'scripts', 'go.sh')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(user, MARKER), 'utf8')).version, '1.0.0');
  assert.ok(!fs.existsSync(path.join(env.home, '.claude', 'skills', 'beta')));

  const project = path.join(env.root, 'project');
  assert.equal(run(['install', '--all', '--to', 'project', project], env).code, 0);
  assert.deepEqual(fs.readdirSync(path.join(project, '.claude', 'skills')).sort(), ['alpha', 'beta']);
  assert.throws(() => run(['install', 'no-such-skill'], env), /no skill "no-such-skill"/);
  assert.throws(() => run(['install'], env), /name the skills/);
  assert.throws(() => run(['install', 'alpha', '--to', 'project'], env), /needs the project folder/);
});

test('install updates its own copy and leaves a folder it did not make, unless forced', () => {
  const env = catalogue();
  const mine = path.join(env.home, '.claude', 'skills', 'alpha');
  fs.mkdirSync(mine, { recursive: true });
  fs.writeFileSync(path.join(mine, 'SKILL.md'), 'my own skill');
  const kept = run(['install', 'alpha', 'beta'], env);
  assert.equal(kept.code, 1);
  assert.match(kept.out, /alpha: not installed/);
  assert.equal(fs.readFileSync(path.join(mine, 'SKILL.md'), 'utf8'), 'my own skill');
  assert.ok(fs.existsSync(path.join(env.home, '.claude', 'skills', 'beta', MARKER)), 'the others are still installed');

  assert.equal(run(['install', 'alpha', '--force'], env).code, 0);
  assert.match(fs.readFileSync(path.join(mine, 'SKILL.md'), 'utf8'), /# Alpha/);
  fs.writeFileSync(path.join(mine, 'stale.txt'), 'left from an older version');
  assert.equal(run(['install', 'alpha'], env).code, 0, 'its own copy is replaced without --force');
  assert.ok(!fs.existsSync(path.join(mine, 'stale.txt')));
});

test('install --to zip writes a zip with the skill in one top folder', () => {
  const env = catalogue();
  const out = path.join(env.root, 'out');
  fs.writeFileSync(path.join(env.dir, 'alpha', MARKER), '{}');
  assert.equal(run(['install', 'alpha', '--to', 'zip', '--out', out], env).code, 0);
  const files = unzip(fs.readFileSync(path.join(out, 'alpha.zip')));
  assert.deepEqual(Object.keys(files).sort(), ['alpha/SKILL.md', 'alpha/scripts/go.sh']);
  assert.equal(files['alpha/SKILL.md'].toString(), fs.readFileSync(path.join(env.dir, 'alpha', 'SKILL.md'), 'utf8'));
  assert.equal(files['alpha/scripts/go.sh'].toString(), '#!/bin/sh\necho go\n');
});

test('the zip writer: stored and deflated entries, non-ASCII names, an empty file', () => {
  const entries = [
    { name: 's/long.txt', data: Buffer.from('repeat '.repeat(500)) },
    { name: 's/tiny.txt', data: Buffer.from('x') },
    { name: 's/empty', data: Buffer.alloc(0) },
    { name: 's/café.md', data: Buffer.from('é') },
  ];
  const buf = zipBuffer(entries);
  assert.ok(buf.length < 500, 'the long file is deflated');
  const files = unzip(buf);
  for (const e of entries) assert.deepEqual(files[e.name], e.data, e.name);
});

test('import takes a skill from a git repository with its licence and pins the commit', () => {
  const repo = temp('skills-upstream-');
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).trim();
  fs.mkdirSync(path.join(repo, 'skills', 'their-skill', 'references'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'LICENSE'), 'MIT License\n\nCopyright (c) 2026 Someone\n');
  fs.writeFileSync(path.join(repo, 'skills', 'their-skill', 'SKILL.md'), '---\nname: their-skill\ndescription: Theirs. Use when asked.\n---\n# Theirs\n\nTheir instructions.\n');
  fs.writeFileSync(path.join(repo, 'skills', 'their-skill', 'references', 'more.md'), 'More.\n');
  git('init', '-q'); git('add', '.'); git('commit', '-q', '-m', 'skill');
  const commit = git('rev-parse', 'HEAD');

  const env = catalogue();
  assert.equal(run(['import', repo, 'skills/their-skill', '--name', 'renamed-skill', '--source', 'someone', '--tags', 'x, y'], env).code, 0);
  const s = readSkill(path.join(env.dir, 'renamed-skill'));
  assert.equal(s.name, 'renamed-skill');
  assert.equal(s.source, 'someone');
  assert.equal(s.owner, 'Devvy (imported)');
  assert.deepEqual(s.tags, ['x', 'y']);
  assert.equal(s.upstream, `${repo}/tree/${commit}/skills/their-skill`);
  assert.equal(s.license, 'MIT');
  assert.equal(fs.readFileSync(path.join(s.dir, 'LICENSE'), 'utf8'), fs.readFileSync(path.join(repo, 'LICENSE'), 'utf8'), 'the repository licence is copied in');
  assert.equal(s.body, '# Theirs\n\nTheir instructions.\n', 'their instructions are unchanged');
  assert.ok(fs.existsSync(path.join(s.dir, 'references', 'more.md')));
  assert.ok(!fs.existsSync(path.join(s.dir, '.git')));

  assert.throws(() => run(['import', repo, 'skills/none'], env), /no SKILL\.md/);
  fs.rmSync(path.join(repo, 'LICENSE'));
  git('add', '-A'); git('commit', '-q', '-m', 'no licence');
  assert.throws(() => run(['import', repo, 'skills/their-skill', '--name', 'unlicensed'], env), /no licence file/);
  assert.ok(!fs.existsSync(path.join(env.dir, 'unlicensed')));
});

test('the catalogue in this repository meets the standard and its index is up to date', () => {
  assert.ok(skillDirs().length >= 3);
  const { code, out } = run(['check']);
  assert.equal(code, 0, out);
});

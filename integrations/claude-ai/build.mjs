#!/usr/bin/env node
/**
 * Build devvy-skills.zip: the Claude Code plugin's skills, packaged for upload to claude.ai
 * (Customize > Skills > Add > Upload skill; https://claude.com/docs/skills/how-to.md).
 *
 *   node integrations/claude-ai/build.mjs [output.zip]
 *
 * claude.ai takes one zip per skill, with the skill's folder at the top of the zip. So
 * devvy-skills.zip holds one such zip per skill (devvy-tools.zip, devvy-data.zip, …) and a
 * README.txt saying what to do with them. The skills are the plugin's own
 * (integrations/claude-code/devvy/skills), not copies, so the two never drift apart.
 *
 * Standard library only (deflate from node:zlib, a small zip writer below): no zip program needed.
 * Entries get a fixed date, so the same skills give the same bytes.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
export const SKILLS = path.join(ROOT, 'integrations', 'claude-code', 'devvy', 'skills');

const README = `Devvy skills for claude.ai
==========================

Each zip here is one skill. Upload them one at a time in claude.ai:
Customize > Skills > Add > Upload skill (Code execution must be on in Settings > Capabilities).

The skills teach Claude how to use Devvy's tools. The tools run on your computer, so the skills help
where Devvy is connected: Claude Desktop with the Devvy extension (devvy.mcpb), or Claude Code with
the Devvy plugin, which includes these skills already.

Guide: https://github.com/dineshrvl/devvy/blob/main/docs/guide/ai-assistants.md
`;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// 2026-01-01 00:00 in MS-DOS format: a fixed date keeps builds reproducible.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

/** A zip archive of `entries` ([{ name, data }]; names use "/"), deflated, as a Buffer. */
export function zip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data, { level: 9 });
    const stored = packed.length >= data.length;
    const body = stored ? data : packed;
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4); // version needed
    head.writeUInt16LE(0x0800, 6); // UTF-8 names
    head.writeUInt16LE(stored ? 0 : 8, 8);
    head.writeUInt16LE(DOS_TIME, 10);
    head.writeUInt16LE(DOS_DATE, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(nameBuf.length, 26);
    head.writeUInt16LE(0, 28);
    locals.push(head, nameBuf, body);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE((3 << 8) | 20, 4); // made by: Unix
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(stored ? 0 : 8, 10);
    dir.writeUInt16LE(DOS_TIME, 12);
    dir.writeUInt16LE(DOS_DATE, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(body.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(nameBuf.length, 28);
    dir.writeUInt32LE(((0o100644 << 16) >>> 0), 38); // -rw-r--r--
    dir.writeUInt32LE(offset, 42);
    central.push(dir, nameBuf);
    offset += head.length + nameBuf.length + body.length;
  }
  const dirBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dirBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dirBuf, end]);
}

/** Every file under `dir`, as [{ name: "<prefix>/<relative path>", data }], sorted; symlinks refused. */
function filesOf(dir, prefix) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, ent.name);
    const name = `${prefix}/${ent.name}`;
    if (ent.isSymbolicLink()) throw new Error(`${full} is a symlink; claude.ai skills must be plain files.`);
    if (ent.isDirectory()) out.push(...filesOf(full, name));
    else if (ent.isFile()) out.push({ name, data: fs.readFileSync(full) });
  }
  return out;
}

/** { "<skill>.zip": Buffer } for every skill folder (each zip has the folder at its top level). */
export function skillZips(skillsDir = SKILLS) {
  const zips = {};
  for (const ent of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const dir = path.join(skillsDir, ent.name);
    if (!fs.existsSync(path.join(dir, 'SKILL.md'))) throw new Error(`${dir} has no SKILL.md`);
    zips[`${ent.name}.zip`] = zip(filesOf(dir, ent.name));
  }
  return zips;
}

/** devvy-skills.zip: README.txt and one zip per skill. */
export function build(out, skillsDir = SKILLS) {
  const zips = skillZips(skillsDir);
  const entries = [{ name: 'README.txt', data: Buffer.from(README) }];
  for (const name of Object.keys(zips).sort()) entries.push({ name, data: zips[name] });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, zip(entries));
  return Object.keys(zips).sort();
}

const invoked = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (invoked) {
  const out = path.resolve(process.argv[2] || path.join(ROOT, 'out', 'devvy-skills.zip'));
  const names = build(out);
  console.log(`devvy-skills.zip: ${out} (${names.join(', ')}; ${Math.round(fs.statSync(out).size / 1024)} KB)`);
}

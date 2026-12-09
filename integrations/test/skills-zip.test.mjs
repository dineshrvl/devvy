// devvy-skills.zip for claude.ai: one zip per skill, each with the skill's folder at the top level.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { build, crc32, SKILLS } from '../claude-ai/build.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-skills-test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Read a zip through its central directory: { name: Buffer }, checking every CRC. */
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'no end of central directory');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50);
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8');
    const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataAt, dataAt + size);
    const data = method === 8 ? inflateRawSync(raw) : raw;
    assert.equal(crc32(data), crc, `CRC of ${name}`);
    files[name] = data;
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return files;
}

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('devvy-skills.zip holds one upload-ready zip per skill, unchanged', () => {
  const out = path.join(tmp, 'devvy-skills.zip');
  const names = build(out);
  const skills = fs.readdirSync(SKILLS).filter((d) => fs.statSync(path.join(SKILLS, d)).isDirectory()).sort();
  assert.deepEqual(names, skills.map((s) => `${s}.zip`));

  const outer = unzip(fs.readFileSync(out));
  assert.deepEqual(Object.keys(outer).sort(), ['README.txt', ...names].sort());
  assert.match(outer['README.txt'].toString(), /Upload skill/);
  for (const skill of skills) {
    const inner = unzip(outer[`${skill}.zip`]);
    for (const name of Object.keys(inner)) assert.ok(name.startsWith(`${skill}/`), `${name} is not under ${skill}/`);
    assert.deepEqual(inner[`${skill}/SKILL.md`], fs.readFileSync(path.join(SKILLS, skill, 'SKILL.md')));
  }

  // The same skills give the same bytes.
  const again = path.join(tmp, 'again.zip');
  build(again);
  assert.deepEqual(fs.readFileSync(again), fs.readFileSync(out));
});

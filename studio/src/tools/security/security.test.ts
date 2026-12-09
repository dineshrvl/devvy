import { describe, expect, it } from 'vitest';
import type { Output, Tool } from '~/core/types';
import { withDefaults } from '~/core/runner';
import gen, {
  AMBIGUOUS, ATTACKS, breaksRules, crackTime, DIGITS, filterWords, generatePassphrase, generatePronounceable, generatePassword, generatePin, isWeakPin, LOWER, passphraseEntropy, passwordClasses, passwordEntropy,
  randomBytes, randomInt, strength, SYMBOLS, toBase64, toBase64Url, toHex, UPPER,
} from './generators';
import { WORDS } from './_words';
import jwtTool from '../devkit/jwt';
import { b64urlBytes, findWeakSecret, humanTime, inspectJwt, relative, SAMPLE_JWT, verifyHmac } from './jwt';
import exifTool, { dms, editPolicy, exifDate, exposure, flattenTags, formatValue, gpsOf, mapLink, readMetadata, removalReport, summarise } from './exif';
import { cleanImage, crc32, detectFormat, dropGroups, editExif, exifBytes, exifOrientation, listBlocks, orientationOnly, parseExif, pngChunk, scanJpeg, serializeExif } from './_strip';

const run = async (tool: Tool, id: string, opt: Record<string, unknown> = {}, input: Record<string, string> = {}, files: Record<string, File[]> = {}): Promise<Output> => {
  const mode = tool.modes!.find((m) => m.id === id)!;
  return mode.run({ input, files, opt: { ...withDefaults(mode), ...opt }, api: {} as any, signal: new AbortController().signal });
};
const b64u = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const token = (header: object, payload: object, sig = 'c2ln') => `${b64u(header)}.${b64u(payload)}.${sig}`;
const NOW = 1_800_000_000;

describe('secure random', () => {
  it('stays in range and covers it', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) { const v = randomInt(7); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(7); seen.add(v); }
    expect(seen.size).toBe(7);
    expect(randomInt(1)).toBe(0);
    expect(randomBytes(32)).toHaveLength(32);
    expect(toHex(randomBytes(16))).toMatch(/^[0-9a-f]{32}$/);
  });
  it('encodes bytes', () => {
    const b = Uint8Array.from([0xfb, 0xff, 0xfe, 0x00]);
    expect(toHex(b)).toBe('fbfffe00');
    expect(toBase64(b)).toBe('+//+AA==');
    expect(toBase64Url(b)).toBe('-__-AA');
  });
});

describe('password generator', () => {
  const all = { length: 24, lower: true, upper: true, digits: true, symbols: true };
  it('uses every chosen kind and only those', () => {
    for (let i = 0; i < 200; i++) {
      const p = generatePassword({ ...all, length: 8 });
      expect(p).toHaveLength(8);
      expect(/[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && [...p].some((c) => SYMBOLS.includes(c))).toBe(true);
    }
    expect(generatePassword({ length: 50, digits: true })).toMatch(/^\d{50}$/);
    expect(() => generatePassword({ length: 10 })).toThrow('at least one kind');
  });
  it('leaves out look-alike and excluded characters', () => {
    const p = generatePassword({ ...all, length: 128, noAmbiguous: true, exclude: 'abc#' });
    expect([...p].some((c) => (AMBIGUOUS + 'abc#').includes(c))).toBe(false);
    expect(passwordClasses({ length: 1, digits: true, exclude: DIGITS })).toEqual([]);
  });
  it('estimates entropy from the pool', () => {
    expect(passwordEntropy({ length: 10, lower: true })).toBeCloseTo(10 * Math.log2(26));
    expect(passwordEntropy(all)).toBeCloseTo(24 * Math.log2(LOWER.length + UPPER.length + DIGITS.length + SYMBOLS.length));
    expect(strength(30)).toBe('Weak');
    expect(strength(128)).toBe('Very strong');
    expect(crackTime(10)).toBe('Under a second');
    expect(crackTime(60)).toMatch(/^About [\d.]+ years$/);
  });
  it('is deterministic with a supplied generator', () => {
    expect(generatePassword({ length: 4, lower: true, requireEach: false }, () => 0)).toBe('aaaa');
  });
});

describe('password rules and pronounceable passwords', () => {
  it('applies the pattern rules', () => {
    expect(breaksRules('aab', { noRepeat: true })).toBe(true);
    expect(breaksRules('xabcx', { noSequence: true })).toBe(true);
    expect(breaksRules('x321x', { noSequence: true })).toBe(true);
    expect(breaksRules('9abc', { startLetter: true })).toBe(true);
    expect(breaksRules('a1b2c3', { noRepeat: true, noSequence: true, startLetter: true })).toBe(false);
    for (let i = 0; i < 100; i++) {
      const p = generatePassword({ length: 16, lower: true, upper: true, digits: true, symbols: true, noRepeat: true, noSequence: true, startLetter: true });
      expect(breaksRules(p, { noRepeat: true, noSequence: true, startLetter: true }), p).toBe(false);
    }
    expect(() => generatePassword({ length: 8, digits: true, startLetter: true })).toThrow('start with a letter');
    expect(generatePassword({ length: 40, symbols: true, symbolSet: '-_ a1' })).toMatch(/^[-_]{40}$/);
  });
  it('builds speakable passwords of the exact length with a true entropy figure', () => {
    for (const length of [4, 5, 6, 7, 12, 20, 33]) {
      const p = generatePronounceable({ length, upper: true, digits: true, symbols: true });
      expect(p.value, p.value).toHaveLength(length);
      expect(p.bits).toBeGreaterThan(8);
    }
    const plain = generatePronounceable({ length: 12 });
    expect(plain.value).toMatch(/^[a-z]{12}$/);
    expect(plain.value).toMatch(/^([bcdfghjklmnprstvwz][aeiou][klmnrst]?)+$/);
    expect(plain.bits).toBeLessThan(12 * Math.log2(26));
    const fixed = generatePronounceable({ length: 6 }, () => 0);
    expect(fixed.value).toBe('bababa');
    expect(fixed.bits).toBeCloseTo(3 * (Math.log2(18) + Math.log2(5)) + 1);
    expect(generatePronounceable({ length: 30, exclude: 'aeio' }).value).toMatch(/^[^aeio]+$/);
  });
  it('estimates guessing time for each attack model', () => {
    expect(ATTACKS).toHaveLength(4);
    expect(crackTime(20, 10)).toMatch(/^About [\d.]+ hours$/);
    expect(crackTime(40, 1e4)).toMatch(/years$/);
  });
  it('filters the word list', () => {
    expect(filterWords(['cat', 'horse', 'elephant'], 4, 6)).toEqual(['horse']);
    expect(filterWords(['cat', 'horse'], 0, 99, 'Cat, dog')).toEqual(['horse']);
  });
});

describe('passphrase generator', () => {
  it('ships at least 2,000 distinct clean words', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(2000);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    expect(WORDS.every((w) => /^[a-z]{3,9}$/.test(w))).toBe(true);
  });
  it('joins random words with the chosen separator', () => {
    const p = generatePassphrase(WORDS, { words: 6, separator: '-' });
    expect(p.split('-')).toHaveLength(6);
    expect(p.split('-').every((w) => WORDS.includes(w))).toBe(true);
    expect(generatePassphrase(['alpha', 'beta'], { words: 3, separator: ' ', capitalize: true }, () => 1)).toBe('Beta Beta Beta');
    expect(generatePassphrase(['alpha'], { words: 2, separator: '.', number: true }, () => 0)).toBe('alpha0.alpha');
    expect(passphraseEntropy(2048, { words: 6 })).toBe(66);
  });
});

describe('PIN generator', () => {
  it('spots weak PINs', () => {
    for (const p of ['0000', '1234', '4321', '7890', '1212', '1221', '1990', '2024', '123456', '654321', '121212', '123123']) expect(isWeakPin(p), p).toBe(true);
    for (const p of ['4071', '9253', '608413', '31579']) expect(isWeakPin(p), p).toBe(false);
  });
  it('generates digits only and avoids weak ones', () => {
    for (let i = 0; i < 300; i++) { const p = generatePin(4); expect(p).toMatch(/^\d{4}$/); expect(isWeakPin(p)).toBe(false); }
    expect(generatePin(12)).toMatch(/^\d{12}$/);
  });
});

describe('generator modes', () => {
  it('show a headline value by default and a list in bulk', async () => {
    for (const m of gen.modes!) {
      const one = await run(gen, m.id);
      expect(one.kind, m.id).toBe('kv');
      if (one.kind === 'kv') { expect(one.hero).toBe(true); expect(one.rows[0].value.length).toBeGreaterThan(3); }
      const many = await run(gen, m.id, { count: 5 });
      expect(many.kind === 'multi' && many.parts[0].output.kind === 'code' && many.parts[0].output.value.split('\n').length, m.id).toBe(5);
    }
  });
  it('sizes random keys by bytes', async () => {
    const hex = await run(gen, 'random-hex', { bytes: 16, upper: true, group: 'colon' });
    expect(hex.kind === 'kv' && hex.rows[0].value).toMatch(/^([0-9A-F]{2}:){15}[0-9A-F]{2}$/);
    const b64 = await run(gen, 'random-base64', { bytes: 32 });
    if (b64.kind !== 'kv') throw new Error('expected kv');
    expect(b64.rows[0].value).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect([...b64urlBytes(b64.rows[1].value)]).toEqual([...b64urlBytes(b64.rows[0].value.replace(/\+/g, '-').replace(/\//g, '_'))]);
    expect(toHex(b64urlBytes(b64.rows[1].value))).toBe(b64.rows[2].value);
  });
});

describe('JWT inspection', () => {
  it('decodes the sample and flags that it is expired', () => {
    const r = inspectJwt(`Bearer ${SAMPLE_JWT}`, NOW);
    expect(r.header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(r.payload).toMatchObject({ iss: 'https://auth.example.com', sub: 'user_8421', exp: 1767229200 });
    expect(r.signature).toHaveLength(32);
    expect(r.expired).toBe(true);
    expect(r.status).toBe('Expired 1 year ago');
    expect(r.findings.some((f) => f.severity === 'High' && f.message.startsWith('Expired'))).toBe(true);
  });
  it('finds the weak secret the sample is signed with', async () => {
    const r = inspectJwt(SAMPLE_JWT, NOW);
    expect(await verifyHmac(r, 'secret')).toBe(true);
    expect(await verifyHmac(r, 'Secret')).toBe(false);
    expect(await findWeakSecret(r)).toBe('secret');
  });
  it('flags unsigned tokens and risky headers', () => {
    const r = inspectJwt(token({ alg: 'none', jku: 'https://evil.example/keys', kid: "../../dev/null' OR 1=1" }, { sub: 'a', password: 'x', exp: NOW + 600 }, ''), NOW);
    const text = r.findings.map((f) => `${f.severity}: ${f.message}`).join('\n');
    expect(r.status).toBe('Unsigned token');
    expect(text).toMatch(/High: Algorithm is "none"/);
    expect(text).toMatch(/Medium: The header carries "jku"/);
    expect(text).toMatch(/Medium: The "kid" contains path or quote characters/);
    expect(text).toMatch(/Medium: The payload contains "password"/);
    expect(inspectJwt(token({ alg: 'NONE' }, {}, ''), NOW).status).toBe('Unsigned token');
  });
  it('checks the time claims', () => {
    const text = (p: object) => inspectJwt(token({ alg: 'RS256' }, p), NOW).findings.map((f) => f.message).join('\n');
    expect(text({ sub: 'a' })).toMatch(/never expires/);
    expect(text({ nbf: NOW + 7200, exp: NOW + 9000 })).toMatch(/Not valid yet. It becomes valid in 2 hours/);
    expect(text({ iat: NOW, exp: NOW + 86400 * 90 })).toMatch(/Long lifetime: valid for 90 days/);
    expect(text({ exp: (NOW + 60) * 1000 })).toMatch(/looks like milliseconds/);
    expect(text({ exp: '2030-01-01' })).toMatch(/should be a number of seconds/);
    const ok = inspectJwt(token({ alg: 'ES256', typ: 'JWT' }, { iss: 'i', aud: 'a', iat: NOW - 60, exp: NOW + 3540 }), NOW);
    expect(ok.status).toBe('Not expired: 59 minutes left');
    expect(ok.findings).toEqual([]);
  });
  it('explains malformed input', () => {
    expect(() => inspectJwt('abc.def', NOW)).toThrow('three parts separated by dots');
    expect(() => inspectJwt('!!!.e30.x', NOW)).toThrow('header is not valid Base64URL');
    expect(() => inspectJwt(`${btoa('hello')}.e30.x`, NOW)).toThrow('header decodes, but it is not JSON');
    expect(inspectJwt(`${b64u({ alg: 'RSA-OAEP', enc: 'A256GCM' })}.a.b.c.d`, NOW).kind).toBe('JWE');
  });
  it('formats times for people', () => {
    expect(relative(90)).toBe('in 2 minutes');
    expect(relative(-86400 * 3)).toBe('3 days ago');
    expect(humanTime(1767229200, 1767229200 + 3600)).toBe('2026-01-01T01:00:00Z (1 hour ago)');
    expect(humanTime('soon', NOW)).toBe('soon');
  });
  it('runs as a mode with verification', async () => {
    const out = await run(jwtTool, 'jwt-inspect', { key: 'secret' }, { src: SAMPLE_JWT });
    if (out.kind !== 'multi' || out.parts[0].output.kind !== 'kv' || out.parts[1].output.kind !== 'kv') throw new Error('unexpected shape');
    const claims = Object.fromEntries(out.parts[0].output.rows.map((r) => [r.label, r.value]));
    expect(claims.Status).toMatch(/^Expired/);
    expect(claims.Algorithm).toBe('HS256: HMAC with SHA-256 (shared secret)');
    expect(claims.Expires).toMatch(/^2026-01-01T01:00:00Z \(/);
    expect(out.parts[0].output.rows.find((r) => r.label === 'Signature')?.hint).toBe('Signature matches this secret');
    const findings = out.parts[1].output.rows.map((r) => r.value).join('\n');
    expect(findings).toMatch(/well-known secret "secret"/);
    expect(out.parts.map((p) => p.title)).toEqual(['Claims', 'Findings (2)', 'Header', 'Payload']);
    const bad = await run(jwtTool, 'jwt-inspect', { key: 'not-it', weak: false }, { src: SAMPLE_JWT });
    expect(bad.kind === 'multi' && bad.parts[1].output.kind === 'kv' && bad.parts[1].output.rows[0].value).toMatch(/does not match this secret/);
  });
});

/** A minimal JPEG carrying an EXIF block with a camera name and a GPS position. */
function exifJpeg(): Uint8Array {
  const tiff = new Uint8Array(164), v = new DataView(tiff.buffer);
  const ascii = (at: number, s: string) => { for (let i = 0; i < s.length; i++) tiff[at + i] = s.charCodeAt(i); };
  const entry = (at: number, tag: number, type: number, count: number, value: number | string) => {
    v.setUint16(at, tag, true); v.setUint16(at + 2, type, true); v.setUint32(at + 4, count, true);
    if (typeof value === 'string') ascii(at + 8, value); else v.setUint32(at + 8, value, true);
  };
  const rationals = (at: number, vals: [number, number][]) => vals.forEach(([n, d], i) => { v.setUint32(at + i * 8, n, true); v.setUint32(at + i * 8 + 4, d, true); });
  ascii(0, 'II'); v.setUint16(2, 42, true); v.setUint32(4, 8, true);
  v.setUint16(8, 3, true);
  entry(10, 0x010f, 2, 5, 50); entry(22, 0x0110, 2, 6, 55); entry(34, 0x8825, 4, 1, 62);
  ascii(50, 'Acme\0'); ascii(55, 'Cam 1\0');
  v.setUint16(62, 4, true);
  entry(64, 1, 2, 2, 'N\0'); entry(76, 2, 5, 3, 116); entry(88, 3, 2, 2, 'W\0'); entry(100, 4, 5, 3, 140);
  rationals(116, [[51, 1], [30, 1], [264, 10]]); rationals(140, [[0, 1], [7, 1], [396, 10]]);
  const out = new Uint8Array(2 + 4 + 6 + tiff.length + 2);
  out.set([0xff, 0xd8, 0xff, 0xe1, (tiff.length + 8) >> 8, (tiff.length + 8) & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  out.set(tiff, 12); out.set([0xff, 0xd9], 12 + tiff.length);
  return out;
}

describe('photo metadata', () => {
  it('reads camera and GPS tags from a JPEG', async () => {
    const seg = await readMetadata(exifJpeg());
    expect(seg?.ifd0).toMatchObject({ Make: 'Acme', Model: 'Cam 1' });
    const gps = gpsOf(seg)!;
    expect(gps.latitude).toBeCloseTo(51.507333, 5);
    expect(gps.longitude).toBeCloseTo(-0.127667, 5);
    const rows = Object.fromEntries(summarise(seg).map((r) => [r.label, r.value]));
    expect(rows.Camera).toBe('Acme Cam 1');
    expect(rows.Location).toBe('51.507333, -0.127667');
    expect(rows['Location (degrees)']).toBe('51° 30\' 26.40" N, 0° 7\' 39.60" W');
    expect(rows['Map link']).toBe('https://www.openstreetmap.org/?mlat=51.507333&mlon=-0.127667#map=16/51.507333/-0.127667');
    expect(flattenTags(seg).some((t) => t.group === 'GPS' && t.tag === 'GPSLatitudeRef' && t.value === 'N')).toBe(true);
    const rep = removalReport(seg);
    expect(rep.location).toBe(true);
    expect(rep.personal).toContain('camera make and model');
    expect(rep.total).toBeGreaterThanOrEqual(6);
  });
  it('reports files without metadata', async () => {
    expect(await readMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    expect(await readMetadata(new TextEncoder().encode('plain text, not an image'))).toBeNull();
    expect(removalReport(null)).toEqual({ total: 0, groups: [], location: false, personal: [] });
    expect(gpsOf({ gps: { latitude: 120, longitude: 10 } })).toBeNull();
  });
  it('runs the viewer mode', async () => {
    const out = await run(exifTool, 'exif-viewer', {}, {}, { file: [new File([exifJpeg() as BlobPart], 'holiday.jpg', { type: 'image/jpeg' })] });
    if (out.kind !== 'multi' || out.parts[0].output.kind !== 'kv') throw new Error('unexpected shape');
    expect(out.parts[0].output.rows[0]).toMatchObject({ label: 'Location stored in this photo', value: '51.507333, -0.127667' });
    expect(out.parts[1].output.kind === 'table' && out.parts[1].output.rows.some((r) => r[1] === 'Make' && r[2] === 'Acme')).toBe(true);
    const none = await run(exifTool, 'exif-viewer', {}, {}, { file: [new File(['x'], 'x.png')] });
    expect(none.kind === 'kv' && none.rows[0].value).toBe('None found');
  });
  it('links the location on two map services and offers the edited copy', async () => {
    const out = await run(exifTool, 'exif-viewer', { remove: 'gps', artist: 'Sam Carter', taken: '2026-03-05 14:30' }, {}, { file: [new File([exifJpeg() as BlobPart], 'holiday.jpg', { type: 'image/jpeg' })] });
    if (out.kind !== 'multi') throw new Error('unexpected shape');
    expect(out.parts.map((p) => p.title)).toEqual(['Edited copy', 'Summary', 'All tags (8)', 'JSON', 'File structure']);
    const summary = out.parts[1].output;
    expect(summary.kind === 'kv' && summary.rows.find((r) => r.label === 'Google Maps link')?.value).toBe('https://www.google.com/maps?q=51.507333,-0.127667');
    const edited = out.parts[0].output;
    if (edited.kind !== 'multi' || edited.parts[0].output.kind !== 'image') throw new Error('unexpected shape');
    const seg = await readMetadata(edited.parts[0].output.blob);
    expect(gpsOf(seg)).toBeNull();
    expect(seg?.ifd0).toMatchObject({ Make: 'Acme', Model: 'Cam 1', Artist: 'Sam Carter' });
    expect(formatValue((seg?.exif as any).DateTimeOriginal)).toContain('2026-03-05');
    await expect(run(exifTool, 'exif-viewer', { remove: 'everything' }, {}, { file: [new File([exifJpeg() as BlobPart], 'a.jpg')] })).rejects.toThrow('not a group');
    expect(exifDate('2026-3-5')).toBe('2026:03:05 00:00:00');
    expect(exifDate('yesterday')).toBeNull();
    expect(editPolicy({})).toBeNull();
  });
  it('formats values', () => {
    expect(exposure(1 / 250)).toBe('1/250 s');
    expect(exposure(2)).toBe('2 s');
    expect(dms(-33.8568, 'N', 'S')).toMatch(/^33° 51' 24\.48" S$/);
    expect(formatValue(new Date(Date.UTC(2026, 0, 2, 3, 4, 5)))).toBe('2026-01-02 03:04:05 UTC');
    expect(formatValue(new Uint8Array(500))).toBe('500 bytes of binary data');
    expect(formatValue([1, 2.5, 'a'])).toBe('1, 2.5, a');
    expect(formatValue(0.3333333333333)).toBe('0.33333333');
    expect(mapLink(1, 2)).toContain('mlat=1.000000&mlon=2.000000');
  });
});

/** A JPEG with every kind of metadata block around a fake scan, plus bytes after the end marker. */
function loadedJpeg(orientation = 6): { bytes: Uint8Array; scan: Uint8Array } {
  const enc = (t: string) => new TextEncoder().encode(t);
  const seg = (marker: number, body: Uint8Array) => Uint8Array.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]);
  const cat = (...p: Uint8Array[]) => Uint8Array.from(p.flatMap((x) => [...x]));
  const base = parseExif(exifJpeg().subarray(12, 12 + 164))!;
  const o = new Uint8Array(2); new DataView(o.buffer).setUint16(0, orientation, true);
  base.ifds.ifd0!.push({ tag: 0x0112, type: 3, count: 1, data: o });
  const tiff = serializeExif(base)!;
  // Entropy data with a stuffed FF00, a restart marker and a byte pair that looks like a segment only outside a scan.
  const scan = cat(seg(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0])), Uint8Array.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd3, 0x56, 0x78]), Uint8Array.from([0xff, 0xd9]));
  const bytes = cat(Uint8Array.from([0xff, 0xd8]), seg(0xe0, enc('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')), seg(0xe1, cat(enc('Exif\0\0'), tiff)), seg(0xe1, enc('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>')),
    seg(0xe2, enc('ICC_PROFILE\0\x01\x01profile-bytes')), seg(0xed, enc('Photoshop 3.0\x008BIM')), seg(0xee, enc('Adobe\0d\0\0\0\0\x01')), seg(0xfe, enc('made by hand')), seg(0xe5, enc('vendor')),
    seg(0xdb, new Uint8Array(65)), scan, enc('TRAILER-with-secret'));
  return { bytes, scan };
}
const has = (hay: Uint8Array, needle: string) => new TextDecoder('latin1').decode(hay).includes(needle);

describe('lossless metadata removal', () => {
  it('round-trips an EXIF block through the parser and writer', () => {
    const tiff = exifJpeg().subarray(12, 12 + 164);
    const tree = parseExif(tiff)!;
    expect(tree.little).toBe(true);
    expect(tree.ifds.ifd0!.map((e) => e.tag)).toEqual([0x010f, 0x0110, 0x8825]);
    expect(tree.ifds.gps).toHaveLength(4);
    const again = parseExif(serializeExif(tree)!)!;
    expect(again.ifds.gps!.map((e) => [...e.data])).toEqual(tree.ifds.gps!.map((e) => [...e.data]));
    expect(parseExif(new Uint8Array(20))).toBeNull();
    expect(exifOrientation(orientationOnly(6))).toBe(6);
    expect(serializeExif({ little: true, ifds: { ifd0: [] }, thumbnail: null })).toBeNull();
  });
  it('strips a JPEG without touching the image data and keeps colour and orientation', async () => {
    const { bytes, scan } = loadedJpeg(6);
    expect(detectFormat(bytes)).toBe('jpeg');
    expect(gpsOf(await readMetadata(bytes))).not.toBeNull();
    const res = cleanImage(bytes);
    expect(res.removed.map((b) => b.id)).toEqual(['APP1', 'APP1', 'APP13', 'COM', 'APP5', 'after EOI']);
    expect(res.removed.map((b) => b.kind)).toEqual(['exif', 'xmp', 'iptc', 'comment', 'vendor', 'trailing']);
    expect(res.orientationKept).toBe(6);
    for (const secret of ['Acme', 'Cam 1', 'xmpmeta', '8BIM', 'made by hand', 'vendor', 'TRAILER']) expect(has(res.bytes, secret), secret).toBe(false);
    for (const needed of ['JFIF', 'ICC_PROFILE', 'Adobe']) expect(has(res.bytes, needed), needed).toBe(true);
    // The quantisation table, scan and end marker are the same bytes, in the same order, at the end of the file.
    const tail = bytes.subarray(scanJpeg(bytes).imageStart - 67, scanJpeg(bytes).imageEnd);
    expect([...res.bytes.subarray(res.bytes.length - tail.length)]).toEqual([...tail]);
    expect([...res.bytes.subarray(res.bytes.length - scan.length)]).toEqual([...scan]);
    const after = await readMetadata(res.bytes);
    expect(gpsOf(after)).toBeNull();
    expect((after?.ifd0 as any)?.Orientation).toBeDefined();
    expect((after?.ifd0 as any)?.Make).toBeUndefined();
    expect(exifOrientation(exifBytes(res.bytes)!)).toBe(6);
    // Cleaning a clean file changes nothing.
    expect([...cleanImage(res.bytes).bytes]).toEqual([...res.bytes]);
  });
  it('drops EXIF entirely when the orientation is normal, and can drop the profile and keep the trailer', () => {
    const { bytes } = loadedJpeg(1);
    const res = cleanImage(bytes, { icc: true, trailing: false });
    expect(res.orientationKept).toBeNull();
    expect(has(res.bytes, 'Exif')).toBe(false);
    expect(has(res.bytes, 'ICC_PROFILE')).toBe(false);
    expect(has(res.bytes, 'TRAILER')).toBe(true);
  });
  it('removes only the chosen groups', async () => {
    const { bytes } = loadedJpeg(6);
    const res = cleanImage(bytes, { exif: dropGroups(['gps']), xmp: false, iptc: false, comments: false, vendor: false, trailing: false });
    const seg = await readMetadata(res.bytes);
    expect(gpsOf(seg)).toBeNull();
    expect(seg?.ifd0).toMatchObject({ Make: 'Acme', Model: 'Cam 1' });
    expect(has(res.bytes, 'xmpmeta') && has(res.bytes, 'made by hand') && has(res.bytes, 'TRAILER')).toBe(true);
    const noCamera = parseExif(editExif(exifBytes(bytes)!, dropGroups(['camera']))!)!;
    expect(noCamera.ifds.ifd0!.map((e) => e.tag)).toEqual([0x0112, 0x8825]);
    expect(listBlocks(bytes).map((b) => b.id)).toEqual(['APP0', 'APP1', 'APP1', 'APP2', 'APP13', 'APP14', 'COM', 'APP5', 'FFDB', 'SOS', 'after EOI']);
  });
  it('strips PNG text, time and EXIF chunks and keeps the image chunks byte for byte', () => {
    const enc = (t: string) => new TextEncoder().encode(t);
    const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = pngChunk('IHDR', Uint8Array.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])), idat = pngChunk('IDAT', Uint8Array.from([1, 2, 3, 4, 5])), iccp = pngChunk('iCCP', enc('profile\0\0zz')), iend = pngChunk('IEND', new Uint8Array(0));
    const png = Uint8Array.from([...sig, ...ihdr, ...iccp, ...pngChunk('tEXt', enc('Software\0SecretApp 1.0')), ...pngChunk('iTXt', enc('XML:com.adobe.xmp\0\0\0\0\0<xmp/>')), ...pngChunk('tIME', new Uint8Array(7)),
      ...pngChunk('eXIf', orientationOnly(1)), ...idat, ...iend, ...enc('appended')]);
    expect(crc32(enc('123456789'))).toBe(0xcbf43926);
    const res = cleanImage(png);
    expect(res.format).toBe('png');
    expect(res.removed.map((b) => b.id)).toEqual(['tEXt', 'iTXt', 'tIME', 'eXIf', 'after IEND']);
    expect(res.removed[0].label).toBe('Text: Software');
    expect([...res.bytes]).toEqual([...sig, ...ihdr, ...iccp, ...idat, ...iend]);
    const sideways = cleanImage(Uint8Array.from([...sig, ...ihdr, ...pngChunk('eXIf', exifBytes(loadedJpeg(8).bytes)!), ...idat, ...iend]));
    expect(sideways.orientationKept).toBe(8);
    expect(exifOrientation(exifBytes(sideways.bytes)!)).toBe(8);
    expect(has(sideways.bytes, 'Acme')).toBe(false);
  });
  it('strips WebP EXIF and XMP chunks and fixes the header flags and size', () => {
    const enc = (t: string) => new TextEncoder().encode(t);
    const chunk = (type: string, data: Uint8Array) => { const o = new Uint8Array(8 + data.length + (data.length & 1)); o.set(enc(type)); new DataView(o.buffer).setUint32(4, data.length, true); o.set(data, 8); return o; };
    const vp8x = chunk('VP8X', Uint8Array.from([0x20 | 0x08 | 0x04, 0, 0, 0, 0, 0, 0, 0, 0, 0])), vp8 = chunk('VP8 ', Uint8Array.from([9, 8, 7, 6, 5])), icc = chunk('ICCP', enc('icc'));
    const body = Uint8Array.from([...enc('WEBP'), ...vp8x, ...icc, ...vp8, ...chunk('EXIF', exifBytes(loadedJpeg(1).bytes)!), ...chunk('XMP ', enc('<xmp secret/>'))]);
    const head = new Uint8Array(8); head.set(enc('RIFF')); new DataView(head.buffer).setUint32(4, body.length, true);
    const webp = Uint8Array.from([...head, ...body]);
    const res = cleanImage(webp);
    expect(res.format).toBe('webp');
    expect(res.removed.map((b) => b.id)).toEqual(['EXIF', 'XMP']);
    expect(new DataView(res.bytes.buffer).getUint32(4, true)).toBe(res.bytes.length - 8);
    expect(res.bytes[20]).toBe(0x20);
    expect([...res.bytes.subarray(12)]).toEqual([...vp8x.subarray(0, 8), 0x20, ...vp8x.subarray(9), ...icc, ...vp8]);
    expect(() => cleanImage(enc('GIF89a not supported'))).toThrow('Only JPEG, PNG and WebP');
  });
  it('runs the remover mode and reports exactly what went', async () => {
    const { bytes, scan } = loadedJpeg(6);
    const out = await run(exifTool, 'exif-remover', {}, {}, { file: [new File([bytes as BlobPart], 'holiday.jpg', { type: 'image/jpeg' })] });
    if (out.kind !== 'multi' || out.parts[0].output.kind !== 'image' || out.parts[1].output.kind !== 'kv') throw new Error('unexpected shape');
    expect(out.parts[0].output.filename).toBe('holiday-clean.jpg');
    const clean = new Uint8Array(await out.parts[0].output.blob.arrayBuffer());
    expect([...clean.subarray(clean.length - scan.length)]).toEqual([...scan]);
    const rows = Object.fromEntries(out.parts[1].output.rows.map((r) => [r.label, r.value]));
    expect(rows.Removed).toMatch(/^6 blocks, /);
    expect(rows['Picture data']).toBe('Copied byte for byte, not re-encoded');
    expect(rows['GPS location']).toBe('Removed');
    expect(rows.Orientation).toBe('Kept: Rotated 90° right');
    expect(rows['Colour profile']).toBe('Kept, so colours are unchanged');
    expect(out.parts.map((p) => p.title.replace(/ \(.*/, ''))).toEqual(['Clean image', 'Report', 'Removed blocks', 'Removed tags', 'Kept blocks']);
    const chosen = await run(exifTool, 'exif-remover', { scope: 'choose' }, {}, { file: [new File([bytes as BlobPart], 'holiday.jpg')] });
    if (chosen.kind !== 'multi' || chosen.parts[0].output.kind !== 'image') throw new Error('unexpected shape');
    const seg = await readMetadata(chosen.parts[0].output.blob);
    expect(gpsOf(seg)).toBeNull();
    expect(seg?.ifd0).toMatchObject({ Make: 'Acme' });
    await expect(run(exifTool, 'exif-remover', {}, {}, { file: [new File(['GIF89a'], 'a.gif')] })).rejects.toThrow('Only JPEG, PNG and WebP');
  });
});

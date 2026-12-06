import { describe, expect, it } from 'vitest';
import { buildAlphabet, makeUuids } from './generators';
import { entropyBits, fromBase64, randomFrom, randomInt, toBase64, toHex } from './_random';
import { digest, digestFile } from './hash';
import { decodeJwt, expiryStatus, signJwt, verifyJwt, SAMPLE_SECRET } from './jwt';
import { generatePair, makeSecret, opensshPrivateKey, opensshPublicKey, pem, sshFingerprint, sshMpint, sshString } from './keys';
import { checkCode, cleanSecret, parseUri, secretError, totpAt, totpUri, type TotpConfig } from './_totp';
import { parseCurl, parseHeaderLines, shellSplit, toAxios, toCurl, toFetch, toHttpie, toPython } from './_http';
import { requestFromOptions } from './request-code';
import { bodyKind, buildRequest, DEFAULT_STATE, decodeBody, prettyJson, statusTone } from './_httpClient';
import { filterRows, mimeLookup } from './reference';
import { HTTP_STATUS, HTTP_HEADERS, GIT_COMMANDS } from './_refdata';
import { branchName, conventionalCommit, gitignore, parseGithubUrl } from './git';
import { compressIPv6, expandIPv6, formatIPv4, ipScope, ipv6Network, ipv6Scope, parseAnyIPv4, parseCidr, parseIPv4, parseIPv6, parseMode, prefixOfMask, rangeToCidrs, splitCidr, subnet } from './network';
import { bumps, compareVersions, parseVersion, rangeInfo } from './semver';
import { explainCron } from './cron';
import { convertLength, fluidClamp, goldenSplit, PHI, snap } from './css-units';
import { colorFormats, contrast, fixContrast, shades } from './color';
import { fillTemplate, generateRows, parseFields, rowsToCsv, toSql, toTypeScript } from './mock';
import { buildDocument, pushLog } from './_playground';
import { buildIco, cssName, iosContentsJson, IOS_ICONS, packSprites, spriteCss, tokenLines, wrapText } from './image-gen';
import { pageSlices, parseUserAgent, sanitizeHtml } from './browser';
import { jsCondition, keyLabel, shortcutLabel, type KeyInfo } from './_keys';

const enc = (s: string) => new TextEncoder().encode(s);

describe('generators', () => {
  it('makes valid UUIDs of each version', async () => {
    for (const v of ['v1', 'v4', 'v6', 'v7']) {
      const list = await makeUuids({ version: v, count: 20 });
      expect(new Set(list).size).toBe(20);
      for (const u of list) expect(u).toMatch(new RegExp(`^[0-9a-f]{8}-[0-9a-f]{4}-${v[1]}[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`));
    }
  });
  it('derives the documented v5 and v3 values', async () => {
    expect(await makeUuids({ version: 'v5', count: 1, name: 'www.example.com', namespace: 'dns' })).toEqual(['2ed6657d-e927-568b-95e1-2665a8aea6a2']);
    expect(await makeUuids({ version: 'v3', count: 1, name: 'www.example.com', namespace: 'dns' })).toEqual(['5df41881-3aed-3515-88a7-2f4a814cf09e']);
    await expect(makeUuids({ version: 'v5', count: 1, name: 'x', namespace: 'custom', customNs: 'nope' })).rejects.toThrow(/namespace/);
  });
  it('formats UUIDs', async () => {
    const [u] = await makeUuids({ version: 'v4', count: 1, upper: true, hyphens: false, braces: true });
    expect(u).toMatch(/^\{[0-9A-F]{32}\}$/);
  });
  it('builds alphabets and random strings', () => {
    expect(buildAlphabet({ digits: true })).toBe('0123456789');
    expect(buildAlphabet({ digits: true, upper: true, noLookalikes: true })).not.toMatch(/[0O1I]/);
    expect(buildAlphabet({ custom: 'aabbc', lower: true })).toBe('abc');
    const s = randomFrom('ab', 200);
    expect(s).toMatch(/^[ab]{200}$/); expect(s).toContain('a'); expect(s).toContain('b');
    for (let i = 0; i < 200; i++) expect(randomInt(7)).toBeLessThan(7);
    expect(entropyBits(16, 32)).toBe(128);
    expect(() => randomFrom('', 3)).toThrow();
  });
  it('round-trips base64 and hex', () => {
    const b = new Uint8Array([0, 255, 254, 16, 3]);
    expect(toHex(b)).toBe('00fffe1003');
    expect([...fromBase64(toBase64(b))]).toEqual([...b]);
    expect(toBase64(new Uint8Array([251, 255]), true)).toBe('-_8');
  });
});

describe('hash', () => {
  it('matches known digests', async () => {
    expect(await digest('MD5', enc('abc'))).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(await digest('SHA-1', enc('abc'))).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(await digest('SHA-256', enc('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await digest('SHA-384', enc('abc'))).toBe('cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7');
    expect(await digest('SHA-512', enc('abc'))).toMatch(/^ddaf35a193617aba/);
    expect(await digest('CRC32', enc('123456789'))).toBe('cbf43926');
    expect(await digest('SHA-256', enc(''), 'base64')).toBe('47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=');
  });
  it('computes HMAC (RFC 4231 case 2)', async () => {
    expect(await digest('SHA-256', enc('what do ya want for nothing?'), 'hex', enc('Jefe'))).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    await expect(digest('CRC32', enc('a'), 'hex', enc('k'))).rejects.toThrow(/CRC32/);
  });
  it('hashes a file in chunks', async () => {
    const d = await digestFile(new Blob([enc('abc')]), ['MD5', 'SHA-256', 'CRC32']);
    expect(d.MD5).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(d['SHA-256']).toMatch(/^ba7816bf/);
    expect(d.CRC32).toBe('352441c2');
  });
});

describe('jwt', () => {
  it('decodes and reports expiry', () => {
    const t = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
    const d = decodeJwt(`Bearer ${t}`);
    expect(d.header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(d.payload.name).toBe('John Doe');
    expect(expiryStatus(d.payload).state).toBe('no-expiry');
    expect(expiryStatus({ exp: 100 }, 200).state).toBe('expired');
    expect(expiryStatus({ exp: 300 }, 200).text).toMatch(/expires in 1m 40s/);
    expect(expiryStatus({ nbf: 300, exp: 400 }, 200).state).toBe('not-yet-valid');
    expect(() => decodeJwt('a.b')).toThrow(/three parts/);
    expect(() => decodeJwt('!!.!!.x')).toThrow(/header/);
  });
  it('verifies a well-known HS256 token', async () => {
    const t = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
    expect((await verifyJwt(t, { secret: 'your-256-bit-secret' })).ok).toBe(true);
    expect((await verifyJwt(t, { secret: 'wrong' })).ok).toBe(false);
  });
  it('signs with HS and RS keys and verifies', async () => {
    for (const alg of ['HS256', 'HS384', 'HS512']) {
      const t = await signJwt({ sub: 'a' }, { alg, secret: SAMPLE_SECRET });
      expect(decodeJwt(t).header.alg).toBe(alg);
      expect((await verifyJwt(t, { secret: SAMPLE_SECRET })).ok).toBe(true);
    }
    const p = await generatePair({ algo: 'RSA', bits: 2048 });
    const t = await signJwt({ sub: 'a' }, { alg: 'RS256', privateKey: pem('PRIVATE KEY', p.pkcs8), header: { kid: 'k1' } });
    expect(decodeJwt(t).header).toEqual({ typ: 'JWT', kid: 'k1', alg: 'RS256' });
    expect((await verifyJwt(t, { publicKey: pem('PUBLIC KEY', p.spki) })).ok).toBe(true);
    const other = await generatePair({ algo: 'RSA', bits: 2048 });
    expect((await verifyJwt(t, { publicKey: pem('PUBLIC KEY', other.spki) })).ok).toBe(false);
    await expect(signJwt({}, { alg: 'RS256', privateKey: 'nonsense' })).rejects.toThrow();
  }, 30000);
});

describe('keys', () => {
  it('encodes SSH strings and integers', () => {
    expect([...sshString('ab')]).toEqual([0, 0, 0, 2, 97, 98]);
    expect([...sshMpint(new Uint8Array([0, 0, 0x7f]))]).toEqual([0, 0, 0, 1, 0x7f]);
    expect([...sshMpint(new Uint8Array([0x80]))]).toEqual([0, 0, 0, 2, 0, 0x80]);
  });
  it('writes OpenSSH key files', async () => {
    for (const o of [{ algo: 'Ed25519' as const, type: 'ssh-ed25519' }, { algo: 'ECDSA' as const, curve: 'P-256', type: 'ecdsa-sha2-nistp256' }, { algo: 'RSA' as const, bits: 2048, type: 'ssh-rsa' }]) {
      const p = await generatePair(o);
      const pub = opensshPublicKey(p.privateJwk, 'me@host');
      expect(pub.startsWith(`${o.type} AAAA`)).toBe(true);
      expect(pub.endsWith(' me@host')).toBe(true);
      const priv = opensshPrivateKey(p.privateJwk, 'me@host');
      expect(priv).toMatch(/^-----BEGIN OPENSSH PRIVATE KEY-----\n[A-Za-z0-9+/=\n]+\n-----END OPENSSH PRIVATE KEY-----\n$/);
      const blob = fromBase64(priv.replace(/-----[^-]+-----/g, ''));
      expect(new TextDecoder().decode(blob.subarray(0, 14))).toBe('openssh-key-v1');
      // The public blob embedded in the private file equals the public key line.
      const pubBlob = fromBase64(pub.split(' ')[1]);
      const at = 15 + 4 + 4 + 4 + 4 + 4 + 4 + 4;
      expect([...blob.subarray(at, at + pubBlob.length)]).toEqual([...pubBlob]);
      expect(await sshFingerprint(p.privateJwk)).toMatch(/^SHA256:[A-Za-z0-9+/]{43}$/);
    }
  }, 30000);
  it('wraps PEM at 64 columns', () => {
    const text = pem('PUBLIC KEY', new Uint8Array(100));
    expect(text.split('\n')[1].length).toBe(64);
    expect(text.endsWith('-----END PUBLIC KEY-----\n')).toBe(true);
  });
  it('makes secrets of the requested strength', () => {
    expect(makeSecret('hex', 32)).toMatch(/^[0-9a-f]{64}$/);
    expect(makeSecret('base64url', 32)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(makeSecret('base62', 32, 'sk_')).toMatch(/^sk_[0-9A-Za-z]{43}$/);
    expect(makeSecret('base32', 20)).toMatch(/^[A-Z2-7]{32}$/);
    expect(makeSecret('hex', 16)).not.toBe(makeSecret('hex', 16));
  });
});

describe('totp', () => {
  // RFC 6238 test secret "12345678901234567890"
  const cfg: TotpConfig = { secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', issuer: 'ACME', account: 'ada@example.com', digits: 8, period: 30, algorithm: 'SHA1' };
  it('matches the RFC 6238 vectors', () => {
    expect(totpAt(cfg, 59_000).code).toBe('94287082');
    expect(totpAt(cfg, 1111111109_000).code).toBe('07081804');
    expect(totpAt(cfg, 1234567890_000).code).toBe('89005924');
    expect(totpAt({ ...cfg, digits: 6 }, 59_000).code).toBe('287082');
  });
  it('reports the remaining time and neighbours', () => {
    const t = totpAt(cfg, 59_000);
    expect(t.remaining).toBe(1);
    expect(t.counter).toBe(1);
    expect(totpAt(cfg, 60_000).remaining).toBe(30);
    expect(totpAt(cfg, 60_000).previous).toBe('94287082');
    expect(checkCode(cfg, '9428 7082', 59_000)).toBe(0);
    expect(checkCode(cfg, '94287082', 61_000)).toBe(-1);
    expect(checkCode(cfg, '00000000', 59_000)).toBeNull();
  });
  it('writes and reads otpauth addresses', () => {
    const uri = totpUri(cfg);
    expect(uri).toMatch(/^otpauth:\/\/totp\/ACME:ada%40example\.com\?/);
    expect(uri).toContain('secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(parseUri(uri)).toEqual(cfg);
    expect(() => parseUri('https://example.com')).toThrow();
  });
  it('validates secrets', () => {
    expect(cleanSecret('jbsw y3dp-ehpk 3pxp==')).toBe('JBSWY3DPEHPK3PXP');
    expect(secretError('')).toMatch(/Enter/);
    expect(secretError('abc1')).toMatch(/Base32/);
    expect(secretError('JBSWY3DPEHPK3PXP')).toBeNull();
  });
});

describe('request code', () => {
  it('splits shell words', () => {
    expect(shellSplit(`a 'b c' "d \\"e\\"" f\\ g $'h\\ni' ''`)).toEqual(['a', 'b c', 'd "e"', 'f g', 'h\ni', '']);
    expect(shellSplit("curl \\\n  -H 'A: b'")).toEqual(['curl', '-H', 'A: b']);
    expect(() => shellSplit("a 'b")).toThrow(/quote/);
  });
  it('parses curl commands', () => {
    const r = parseCurl(`curl -X PUT 'https://api.example.com/items/1?x=1' -H 'Content-Type: application/json' -H "Authorization: Bearer abc" -d '{"a":1}' -L -k --compressed`);
    expect(r).toMatchObject({ method: 'PUT', url: 'https://api.example.com/items/1?x=1', body: '{"a":1}', followRedirects: true, insecure: true, compressed: true });
    expect(r.headers).toEqual([['Content-Type', 'application/json'], ['Authorization', 'Bearer abc']]);
    const post = parseCurl('curl example.com/login -d user=ada -d pass=x -u me:secret -sS -o out.txt');
    expect(post).toMatchObject({ method: 'POST', url: 'http://example.com/login', body: 'user=ada&pass=x', auth: { user: 'me', pass: 'secret' } });
    expect(post.headers).toEqual([['Content-Type', 'application/x-www-form-urlencoded']]);
    const get = parseCurl(`curl -G https://e.com/s --data-urlencode 'q=a b&c' -d page=2 -A 'UA/1' -b 'sid=1'`);
    expect(get.method).toBe('GET'); expect(get.url).toBe('https://e.com/s?q=a%20b%26c&page=2'); expect(get.body).toBeUndefined();
    expect(get.headers).toEqual([['User-Agent', 'UA/1'], ['Cookie', 'sid=1']]);
    const form = parseCurl(`curl -F 'file=@a.png' -F name=x https://e.com/up`);
    expect(form.method).toBe('POST'); expect(form.form).toEqual([['file', '@a.png'], ['name', 'x']]);
    const json = parseCurl(`curl --json '{"a":1}' https://e.com --request=PATCH`);
    expect(json.method).toBe('PATCH'); expect(json.headers).toContainEqual(['Content-Type', 'application/json']);
    expect(parseCurl('curl -I https://e.com').method).toBe('HEAD');
    expect(parseCurl('curl -XDELETE https://e.com/1').method).toBe('DELETE');
    expect(() => parseCurl('wget https://e.com')).toThrow(/curl/);
    expect(() => parseCurl('curl -H "A: b"')).toThrow(/URL/);
  });
  const req = parseCurl(`curl -X POST 'https://api.example.com/v1/users' -H 'Accept: application/json' -H 'Content-Type: application/json' -d '{"name":"Ada","n":[1,true,null]}'`);
  it('writes fetch', () => {
    const out = toFetch(req);
    expect(out).toContain('await fetch("https://api.example.com/v1/users", {');
    expect(out).toContain('method: "POST"'); expect(out).toContain('"Content-Type": "application/json"'); expect(out).toContain('body: JSON.stringify({');
    expect(toFetch({ method: 'GET', url: 'https://e.com', headers: [] }, { handle: false })).toBe('const response = await fetch("https://e.com");');
    expect(toFetch(req, { style: 'then' })).toContain('.then((response) =>');
    expect(toFetch({ method: 'GET', url: 'https://e.com', headers: [], auth: { user: 'a', pass: 'b' } })).toContain('Authorization: "Basic YTpi"');
  });
  it('writes axios, HTTPie, Python and curl', () => {
    expect(toAxios(req)).toContain('method: "post"'); expect(toAxios(req)).toContain('data: {'); expect(toAxios(req, { node: true })).toContain("require('axios')");
    const h = toHttpie(req, { multiline: false });
    expect(h).toBe(`http POST 'https://api.example.com/v1/users' 'name=Ada' 'n:=[1,true,null]'`);
    expect(toHttpie(parseCurl('curl https://e.com -d a=1 -d "b=x y"'), { multiline: false })).toBe(`http --form POST 'https://e.com' 'a=1' 'b=x y'`);
    const py = toPython(req);
    expect(py).toContain("requests.request('POST', 'https://api.example.com/v1/users', headers=headers, json=payload, timeout=30)");
    expect(py).toContain("'n': [\n        1,\n        True,\n        None,\n    ],");
    const c = toCurl(req, { multiline: false });
    expect(parseCurl(c)).toEqual(req);
    expect(toCurl({ method: 'GET', url: "https://e.com/it's", headers: [] }, { multiline: false })).toBe(`curl 'https://e.com/it'\\''s'`);
  });
  it('builds a request from the form options', () => {
    const r = requestFromOptions({ method: 'POST', url: 'api.example.com/x', query: 'a=1\nb=two words', headers: 'Accept: application/json', auth: 'bearer', token: 'T', bodyType: 'json', body: '{ "a": 1 }' });
    expect(r.url).toBe('https://api.example.com/x?a=1&b=two%20words');
    expect(r.headers).toEqual([['Accept', 'application/json'], ['Authorization', 'Bearer T'], ['Content-Type', 'application/json']]);
    expect(r.body).toBe('{"a":1}');
    expect(() => requestFromOptions({ method: 'POST', url: 'x.com', bodyType: 'json', body: '{', headers: '' })).toThrow(/JSON/);
    expect(() => parseHeaderLines('no colon here')).toThrow(/colon/);
    expect(requestFromOptions({ method: 'GET', url: 'x.com', bodyType: 'json', body: '{}', headers: '' }).body).toBeUndefined();
  });
});

describe('http client', () => {
  const vars = [{ key: 'host', value: 'api.example.com' }, { key: 'token', value: 'T0K' }];
  it('builds the request with variables', () => {
    const b = buildRequest({ ...DEFAULT_STATE, method: 'POST', url: 'https://{{host}}/v1?a=1', params: [{ on: true, key: 'q', value: 'x y' }, { on: false, key: 'off', value: '1' }, { on: true, key: '', value: '' }],
      headers: [{ on: true, key: 'X-A', value: '{{missing}}' }], auth: 'bearer', token: '{{token}}', bodyType: 'json', body: '{"t":"{{token}}"}' }, vars);
    expect(b.url).toBe('https://api.example.com/v1?a=1&q=x+y');
    expect(b.headers).toEqual([['X-A', '{{missing}}'], ['Authorization', 'Bearer T0K'], ['Content-Type', 'application/json']]);
    expect(b.body).toBe('{"t":"T0K"}');
    expect(b.missing).toEqual(['missing']);
  });
  it('handles schemes, forms and bad input', () => {
    expect(buildRequest({ ...DEFAULT_STATE, url: 'example.com/a' }, []).url).toBe('https://example.com/a');
    expect(buildRequest({ ...DEFAULT_STATE, url: 'localhost:3000/a' }, []).url).toBe('http://localhost:3000/a');
    expect(() => buildRequest({ ...DEFAULT_STATE, url: 'file:///etc/passwd' }, [])).toThrow(/http and https/);
    expect(() => buildRequest({ ...DEFAULT_STATE, url: '' }, [])).toThrow(/URL/);
    expect(() => buildRequest({ ...DEFAULT_STATE, headers: [{ on: true, key: 'Bad Name', value: 'x' }] }, [])).toThrow(/header name/);
    const f = buildRequest({ ...DEFAULT_STATE, method: 'POST', bodyType: 'form', form: [{ on: true, key: 'a', value: '1 2' }, { on: true, key: 'b', value: '&' }], headers: [] }, []);
    expect(f.body).toBe('a=1%202&b=%26'); expect(f.headers).toEqual([['Content-Type', 'application/x-www-form-urlencoded']]);
    expect(buildRequest({ ...DEFAULT_STATE, method: 'GET', bodyType: 'json' }, []).body).toBeUndefined();
    expect(buildRequest({ ...DEFAULT_STATE, auth: 'basic', user: 'a', pass: 'b', headers: [] }, []).headers).toEqual([['Authorization', 'Basic YTpi']]);
  });
  it('classifies and decodes bodies', () => {
    expect(bodyKind('application/json; charset=utf-8', enc('{}'))).toBe('json');
    expect(bodyKind('application/problem+json', enc('{}'))).toBe('json');
    expect(bodyKind('text/html', enc('<p>'))).toBe('html');
    expect(bodyKind('image/png', new Uint8Array([1]))).toBe('image');
    expect(bodyKind('image/svg+xml', enc('<svg/>'))).toBe('xml');
    expect(bodyKind('', enc('  {"a":1}'))).toBe('json');
    expect(bodyKind('application/octet-stream', new Uint8Array([0, 1, 2]))).toBe('binary');
    expect(bodyKind('application/zip', new Uint8Array([80, 75]))).toBe('binary');
    expect(bodyKind('text/plain', new Uint8Array())).toBe('empty');
    expect(decodeBody(new Uint8Array([0xe9]), 'text/plain; charset=iso-8859-1')).toBe('é');
    expect(prettyJson('{"a":[1]}')).toBe('{\n  "a": [\n    1\n  ]\n}');
    expect(prettyJson('not json')).toBe('not json');
    expect([200, 302, 404, 503].map(statusTone)).toEqual(['ok', 'info', 'warn', 'danger']);
  });
});

describe('reference', () => {
  it('has consistent data', () => {
    expect(new Set(HTTP_STATUS.map((s) => s[0])).size).toBe(HTTP_STATUS.length);
    expect(HTTP_STATUS.find((s) => s[0] === 404)?.[1]).toBe('Not Found');
    expect(new Set(HTTP_HEADERS.map((h) => h[0])).size).toBe(HTTP_HEADERS.length);
    expect(new Set(GIT_COMMANDS.map((g) => g[1])).size).toBe(GIT_COMMANDS.length);
  });
  it('filters rows by every word', () => {
    const rows = [['a', 'Too Many Requests'], ['b', 'Not Found']];
    expect(filterRows(rows, 'many TOO')).toEqual([rows[0]]);
    expect(filterRows(rows, '  ')).toBe(rows);
    expect(filterRows(rows, 'zzz')).toEqual([]);
  });
  it('looks up MIME types', async () => {
    expect((await mimeLookup('png'))[0].type).toBe('image/png');
    expect((await mimeLookup('photo.JPG'))[0].type).toBe('image/jpeg');
    expect((await mimeLookup('.json'))[0].type).toBe('application/json');
    expect((await mimeLookup('application/pdf'))[0].extensions).toContain('pdf');
    expect((await mimeLookup('image/')).every((r) => r.type.includes('image/'))).toBe(true);
    expect(await mimeLookup('qqqqqq')).toEqual([]);
  });
});

describe('git helpers', () => {
  it('makes branch names', () => {
    expect(branchName({ title: 'Add OAuth login for Google & GitHub accounts', type: 'feature', ticket: 'PROJ-142' })).toBe('feature/PROJ-142-add-oauth-login-for-google-github-accounts');
    expect(branchName({ title: "  Fix: crash when user's name is Zoë!! ", type: 'fix' })).toBe('fix/fix-crash-when-users-name-is-zoe');
    expect(branchName({ title: 'Some Title', type: 'none', sep: '_', keepCase: true })).toBe('Some_Title');
    const long = branchName({ title: 'a very long title that keeps going and going well past any sensible limit for a branch', type: 'feat', maxLength: 40 });
    expect(long.length).toBeLessThanOrEqual(40); expect(long).not.toMatch(/-$/);
    expect(branchName({ title: 'x', user: 'Ada L', type: 'chore' })).toBe('ada-l/chore/x');
  });
  it('writes conventional commits', () => {
    expect(conventionalCommit({ type: 'feat', scope: 'Auth', subject: 'Add OAuth login.' })).toBe('feat(auth): add OAuth login');
    const m = conventionalCommit({ type: 'fix', subject: 'handle empty input', body: 'word '.repeat(30).trim(), breaking: true, breakingNote: 'config key renamed', issues: '12, Closes #15, PROJ-9', coAuthors: 'Ada <ada@example.com>' });
    const [head, body, footer] = m.split('\n\n');
    expect(head).toBe('fix!: handle empty input');
    expect(body.split('\n').every((l) => l.length <= 72)).toBe(true);
    expect(footer.split('\n')).toEqual(['BREAKING CHANGE: config key renamed', 'Refs: #12', 'Closes #15', 'Refs: PROJ-9', 'Co-authored-by: Ada <ada@example.com>']);
    expect(() => conventionalCommit({ type: 'feat', subject: '  ' })).toThrow();
  });
  it('combines gitignore templates', () => {
    const out = gitignore(['node', 'macOS', 'code']);
    expect(out).toContain('# Node.js\nnode_modules/'); expect(out).toContain('# macOS\n.DS_Store'); expect(out).toContain('# VS Code');
    const both = gitignore(['node', 'react'], { extra: 'node_modules/\nmy-file' });
    expect(both.match(/^node_modules\/$/gm)?.length).toBe(1);
    expect(both).toContain('# Project\nmy-file');
    expect(gitignore(['node', 'react'], { keepDuplicates: true }).match(/^node_modules\/$/gm)?.length).toBe(2);
    expect(() => gitignore(['cobol'])).toThrow(/cobol/);
    expect(gitignore([])).toBe('');
  });
  it('parses GitHub addresses', () => {
    expect(parseGithubUrl('https://github.com/facebook/react/blob/main/packages/react/index.js#L10-L24')).toMatchObject({ owner: 'facebook', repo: 'react', kind: 'File', ref: 'main', path: 'packages/react/index.js', lines: '10-24' });
    expect(parseGithubUrl('git@github.com:torvalds/linux.git')).toMatchObject({ owner: 'torvalds', repo: 'linux' });
    expect(parseGithubUrl('https://github.com/a/b.git')).toMatchObject({ owner: 'a', repo: 'b', kind: 'Repository' });
    expect(parseGithubUrl('a/b')).toMatchObject({ owner: 'a', repo: 'b' });
    expect(parseGithubUrl('github.com/a/b/pull/42/files')).toMatchObject({ kind: 'Pull request', number: '42', extra: 'files' });
    expect(parseGithubUrl('https://github.com/a/b/issues/7')).toMatchObject({ kind: 'Issue', number: '7' });
    expect(parseGithubUrl('https://github.com/a/b/commit/abc123')).toMatchObject({ kind: 'Commit', sha: 'abc123' });
    expect(parseGithubUrl('https://github.com/a/b/tree/dev/src')).toMatchObject({ kind: 'Folder', ref: 'dev', path: 'src' });
    expect(parseGithubUrl('https://raw.githubusercontent.com/a/b/main/README.md')).toMatchObject({ kind: 'Raw file', ref: 'main', path: 'README.md' });
    expect(parseGithubUrl('https://github.com/a/b/releases/tag/v1.2.0')).toMatchObject({ kind: 'Release', ref: 'v1.2.0' });
    expect(parseGithubUrl('https://github.com/octocat')).toMatchObject({ kind: 'User or organisation', owner: 'octocat' });
    expect(() => parseGithubUrl('')).toThrow();
  });
});

describe('network', () => {
  it('parses and formats IPv4', () => {
    expect(parseIPv4('192.168.1.10')).toBe(3232235786);
    expect(formatIPv4(3232235786)).toBe('192.168.1.10');
    expect(formatIPv4(parseIPv4('255.255.255.255'))).toBe('255.255.255.255');
    expect(() => parseIPv4('256.1.1.1')).toThrow(); expect(() => parseIPv4('1.2.3')).toThrow();
    expect(parseCidr('10.0.0.5 255.255.255.0')).toEqual({ ip: parseIPv4('10.0.0.5'), prefix: 24 });
    expect(() => parseCidr('10.0.0.5/33')).toThrow(/prefix/);
    expect(prefixOfMask(parseIPv4('255.255.255.192'))).toBe(26);
    expect(() => prefixOfMask(parseIPv4('255.0.255.0'))).toThrow(/mask/);
    expect(ipScope(parseIPv4('172.20.1.1'))).toMatch(/Private/); expect(ipScope(parseIPv4('8.8.8.8'))).toBe('Public'); expect(ipScope(parseIPv4('127.0.0.1'))).toBe('Loopback');
  });
  it('calculates subnets', () => {
    const s = subnet(parseIPv4('192.168.1.130'), 26);
    expect([s.network, s.broadcast, s.first, s.last, s.mask, s.wildcard].map(formatIPv4)).toEqual(['192.168.1.128', '192.168.1.191', '192.168.1.129', '192.168.1.190', '255.255.255.192', '0.0.0.63']);
    expect(s.usable).toBe(62); expect(s.total).toBe(64);
    expect(subnet(parseIPv4('10.1.2.3'), 31).usable).toBe(2); expect(subnet(parseIPv4('10.1.2.3'), 32).usable).toBe(1);
    const all = subnet(parseIPv4('1.2.3.4'), 0);
    expect(formatIPv4(all.network)).toBe('0.0.0.0'); expect(formatIPv4(all.broadcast)).toBe('255.255.255.255'); expect(all.total).toBe(4294967296);
    expect(formatIPv4(subnet(parseIPv4('200.1.2.3'), 8).broadcast)).toBe('200.255.255.255');
  });
  it('splits CIDR blocks', () => {
    const r = splitCidr(parseIPv4('10.0.0.0'), 22, 24);
    expect(r.count).toBe(4);
    expect(r.subnets.map((s) => formatIPv4(s.network))).toEqual(['10.0.0.0', '10.0.1.0', '10.0.2.0', '10.0.3.0']);
    expect(splitCidr(parseIPv4('10.0.0.0'), 8, 24, 10).count).toBe(65536);
    expect(splitCidr(parseIPv4('10.0.0.0'), 8, 24, 10).subnets.length).toBe(10);
    expect(() => splitCidr(parseIPv4('10.0.0.0'), 24, 22)).toThrow();
    expect(splitCidr(parseIPv4('224.0.0.0'), 4, 6).subnets.map((s) => formatIPv4(s.network))).toEqual(['224.0.0.0', '228.0.0.0', '232.0.0.0', '236.0.0.0']);
  });
  it('turns ranges into CIDR lists', () => {
    const f = (a: string, b: string) => rangeToCidrs(parseIPv4(a), parseIPv4(b)).map((c) => `${formatIPv4(c.ip)}/${c.prefix}`);
    expect(f('192.168.1.0', '192.168.1.255')).toEqual(['192.168.1.0/24']);
    expect(f('192.168.1.10', '192.168.1.20')).toEqual(['192.168.1.10/31', '192.168.1.12/30', '192.168.1.16/30', '192.168.1.20/32']);
    expect(f('0.0.0.0', '255.255.255.255')).toEqual(['0.0.0.0/0']);
    expect(f('128.0.0.0', '255.255.255.255')).toEqual(['128.0.0.0/1']);
    expect(f('10.0.0.1', '10.0.0.1')).toEqual(['10.0.0.1/32']);
    expect(f('255.255.255.254', '255.255.255.255')).toEqual(['255.255.255.254/31']);
    expect(() => f('10.0.0.2', '10.0.0.1')).toThrow();
    // The blocks cover the range exactly.
    const blocks = rangeToCidrs(parseIPv4('10.0.0.3'), parseIPv4('10.0.5.77'));
    expect(blocks.reduce((n, c) => n + 2 ** (32 - c.prefix), 0)).toBe(parseIPv4('10.0.5.77') - parseIPv4('10.0.0.3') + 1);
  });
  it('reads IPv4 in many notations', () => {
    for (const s of ['192.168.1.10', '3232235786', '0xC0A8010A', '11000000101010000000000100001010', '11000000.10101000.00000001.00001010', 'c0.a8.01.0a', '::ffff:192.168.1.10', '0xC0.0xA8.0x01.0x0A'])
      expect(parseAnyIPv4(s), s).toBe(3232235786);
    expect(() => parseAnyIPv4('4294967296')).toThrow(); expect(() => parseAnyIPv4('hello')).toThrow();
  });
  it('handles IPv6', () => {
    const n = parseIPv6('2001:db8:85a3::8a2e:370:7334');
    expect(expandIPv6(n)).toBe('2001:0db8:85a3:0000:0000:8a2e:0370:7334');
    expect(compressIPv6(n)).toBe('2001:db8:85a3::8a2e:370:7334');
    expect(compressIPv6(parseIPv6('0:0:0:0:0:0:0:1'))).toBe('::1'); expect(compressIPv6(0n)).toBe('::');
    expect(compressIPv6(parseIPv6('2001:db8:0:1:1:1:1:1'))).toBe('2001:db8:0:1:1:1:1:1');
    expect(compressIPv6(parseIPv6('2001:0:0:1:0:0:0:1'))).toBe('2001:0:0:1::1');
    expect(compressIPv6(parseIPv6('fe80::'))).toBe('fe80::');
    expect(compressIPv6(parseIPv6('::ffff:192.168.1.10'))).toBe('::ffff:c0a8:10a');
    expect(parseIPv6('[::1]')).toBe(1n);
    for (const bad of ['1::2::3', '12345::', '1:2:3', 'g::1', '1:2:3:4:5:6:7:8:9']) expect(() => parseIPv6(bad), bad).toThrow();
    const net = ipv6Network(n, 64);
    expect(compressIPv6(net.network)).toBe('2001:db8:85a3::'); expect(expandIPv6(net.last)).toBe('2001:0db8:85a3:0000:ffff:ffff:ffff:ffff'); expect(net.count).toBe(2n ** 64n);
    expect(ipv6Network(n, 128).count).toBe(1n); expect(ipv6Network(n, 0).network).toBe(0n);
    expect([ipv6Scope(parseIPv6('fe80::1')), ipv6Scope(parseIPv6('fd00::1')), ipv6Scope(parseIPv6('ff02::1')), ipv6Scope(parseIPv6('2606:4700::1')), ipv6Scope(1n), ipv6Scope(n)])
      .toEqual(['Link-local unicast', 'Unique local (private)', 'Multicast', 'Global unicast', 'Loopback', 'Documentation']);
  });
  it('converts chmod modes', () => {
    expect(parseMode('755')).toMatchObject({ mode: 0o755, octal: '755', symbolic: 'rwxr-xr-x' });
    expect(parseMode('rw-r--r--').octal).toBe('644'); expect(parseMode('-rwxr-x---').octal).toBe('750'); expect(parseMode('drwxr-xr-x').octal).toBe('755');
    expect(parseMode('4755')).toMatchObject({ octal: '4755', symbolic: 'rwsr-xr-x' }); expect(parseMode('1777').symbolic).toBe('rwxrwxrwt'); expect(parseMode('2644').symbolic).toBe('rw-r-Sr--');
    expect(parseMode('rwsr-xr-x').octal).toBe('4755'); expect(parseMode('rwxrwxrwT').octal).toBe('1776');
    expect(parseMode('u=rwx,g=rx,o=r').octal).toBe('754'); expect(parseMode('a=r').octal).toBe('444');
    expect(parseMode('g+w', 0o644).octal).toBe('664'); expect(parseMode('+x', 0o644).octal).toBe('755'); expect(parseMode('o-r,u+x', 0o644).octal).toBe('740'); expect(parseMode('u+s', 0o755).octal).toBe('4755');
    for (const bad of ['', '999', 'rwxrwxrw', 'xwrxwrxwr', 'hello']) expect(() => parseMode(bad), bad).toThrow();
  });
});

describe('semver and cron', () => {
  it('parses versions', async () => {
    const { v, coerced } = await parseVersion('v2.4.1-beta.3+build.118');
    expect(v).toMatchObject({ major: 2, minor: 4, patch: 1, prerelease: ['beta', 3], build: ['build', '118'], version: '2.4.1-beta.3' });
    expect(coerced?.version).toBe('2.4.1-beta.3');
    expect((await parseVersion('1.2')).v).toBeNull(); expect((await parseVersion('1.2')).coerced?.version).toBe('1.2.0');
    await expect(parseVersion(' ')).rejects.toThrow();
  });
  it('bumps, compares and tests ranges', async () => {
    expect(Object.fromEntries(await bumps('1.4.2'))).toMatchObject({ major: '2.0.0', minor: '1.5.0', patch: '1.4.3', prerelease: '1.4.3-beta.0', preminor: '1.5.0-beta.0' });
    expect(await compareVersions('1.4.2', '1.10.0')).toMatchObject({ order: -1, diff: 'minor' });
    expect((await compareVersions('2.0.0', '2.0.0-rc.1')).order).toBe(1); expect((await compareVersions('1.0.0+a', '1.0.0+b')).order).toBe(0);
    await expect(compareVersions('abc', '1.0.0')).rejects.toThrow(/abc/);
    const r = await rangeInfo('^1.4.0', ['1.3.9', '1.4.0', '1.10.0', '2.0.0', 'junk']);
    expect(r.rows.map((x) => x.satisfies)).toEqual([false, true, true, false, false]);
    expect(r).toMatchObject({ normal: '>=1.4.0 <2.0.0-0', min: '1.4.0', maxSatisfying: '1.10.0', minSatisfying: '1.4.0' });
    await expect(rangeInfo('not a range!!', [])).rejects.toThrow(/range/);
  });
  it('explains cron and lists run times', async () => {
    const from = new Date('2026-01-01T00:00:00Z'); // a Thursday
    const c = await explainCron('*/15 9-17 * * 1-5', { tz: 'UTC', count: 3, from });
    expect(c.description).toBe('Every 15 minutes, between 09:00 and 17:59, Monday through Friday');
    expect(c.next.map((d) => d.toISOString())).toEqual(['2026-01-01T09:00:00.000Z', '2026-01-01T09:15:00.000Z', '2026-01-01T09:30:00.000Z']);
    expect(c.fields.map((f) => f.value)).toEqual(['*/15', '9-17', '*', '*', '1-5']);
    expect((await explainCron('0 9 * * 1', { tz: 'America/New_York', count: 1, from })).next[0].toISOString()).toBe('2026-01-05T14:00:00.000Z');
    expect((await explainCron('@daily', { tz: 'UTC', count: 1, from })).expression).toBe('0 0 * * *');
    expect((await explainCron('*/30 * * * * *', { tz: 'UTC', count: 2, from })).hasSeconds).toBe(true);
    for (const bad of ['', '* * *', '61 * * * *', '@reboot', '@fortnightly', 'a b c d e', '* * * * * * *']) await expect(explainCron(bad, { tz: 'UTC' }), bad).rejects.toThrow();
  });
});

describe('css units and colour', () => {
  it('converts lengths', () => {
    expect(convertLength(24, 'px').units.rem).toBe(1.5);
    expect(convertLength(1.5, 'rem', { root: 10 }).px).toBe(15);
    expect(convertLength(12, 'pt').px).toBe(16);
    expect(convertLength(50, 'vw', { vw: 1440, vh: 900 }).px).toBe(720);
    expect(convertLength(10, 'vmin', { vw: 1440, vh: 900 }).px).toBe(90);
    expect(convertLength(1, 'in').units.cm).toBeCloseTo(2.54);
    expect(() => convertLength(1, 'furlong')).toThrow();
  });
  it('builds fluid clamp values', () => {
    const f = fluidClamp({ minSize: 16, maxSize: 32, minVw: 360, maxVw: 1280 });
    expect(f.css).toBe('clamp(1rem, 0.6087rem + 1.7391vw, 2rem)');
    expect(f.at(360)).toBeCloseTo(16); expect(f.at(1280)).toBeCloseTo(32); expect(f.at(820)).toBeCloseTo(24); expect(f.at(100)).toBe(16); expect(f.at(5000)).toBe(32);
    expect(fluidClamp({ minSize: 16, maxSize: 32, minVw: 320, maxVw: 640, unit: 'px' }).css).toBe('clamp(16px, 5vw, 32px)');
    expect(fluidClamp({ minSize: 40, maxSize: 20, minVw: 400, maxVw: 800 }).css).toBe('clamp(1.25rem, 3.75rem - 5vw, 2.5rem)');
    expect(() => fluidClamp({ minSize: 1, maxSize: 2, minVw: 5, maxVw: 5 })).toThrow();
  });
  it('snaps to a grid and splits by the golden ratio', () => {
    expect([5, 13, 18, 22, 4].map((v) => snap(v, 8))).toEqual([8, 16, 16, 24, 8]);
    expect(snap(17, 8, 'up')).toBe(24); expect(snap(23, 8, 'down')).toBe(16); expect(snap(16, 8, 'up')).toBe(16); expect(snap(3, 0.5)).toBe(3);
    expect(() => snap(1, 0)).toThrow();
    const g = goldenSplit(1000);
    expect(g.large).toBeCloseTo(618.034, 2); expect(g.small).toBeCloseTo(381.966, 2); expect(g.large / g.small).toBeCloseTo(PHI);
  });
  it('converts colours', async () => {
    const f = await colorFormats('#3b82f6');
    expect(f).toMatchObject({ hex: '#3b82f6', rgb: 'rgb(59 130 246)', hsl: 'hsl(217 91.2% 59.8%)', hsv: 'hsv(217, 76%, 96.5%)', cmyk: 'cmyk(76%, 47%, 0%, 4%)', inSrgb: true });
    expect(f.oklch).toMatch(/^oklch\(62\.3\d% 0\.18\d+ 259\.\d+\)$/);
    expect((await colorFormats('rgb(255 0 0 / 0.5)')).hex).toBe('#ff000080');
    expect((await colorFormats('59, 130, 246')).hex).toBe('#3b82f6'); expect((await colorFormats('f00')).hex).toBe('#ff0000'); expect((await colorFormats('rebeccapurple')).hex).toBe('#663399');
    expect((await colorFormats('oklch(62.8% 0.2577 29.23)')).hex).toMatch(/^#ff0[0-2]0[0-2]$/);
    expect((await colorFormats('oklch(70% 0.4 150)')).inSrgb).toBe(false);
    await expect(colorFormats('not-a-colour')).rejects.toThrow(); await expect(colorFormats('')).rejects.toThrow();
  });
  it('builds shades from light to dark', async () => {
    const s = await shades('#3b82f6');
    expect(s.map((x) => x.step)).toEqual([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]);
    const ratios = await Promise.all(s.map(async (x) => (await contrast(x.hex, '#ffffff')).ratio));
    for (let i = 1; i < ratios.length; i++) expect(ratios[i]).toBeGreaterThan(ratios[i - 1]);
  });
  it('checks contrast', async () => {
    expect((await contrast('#000', '#fff')).ratio).toBeCloseTo(21); expect((await contrast('#fff', '#fff')).ratio).toBeCloseTo(1);
    expect((await contrast('#767676', '#ffffff')).ratio).toBeCloseTo(4.54, 1);
    expect((await contrast('rgb(0 0 0 / 0.5)', '#fff')).fgHex).toBe('#808080');
    const fix = await fixContrast('#9ca3af', '#ffffff', 4.5);
    expect(fix).not.toBeNull(); expect((await contrast(fix!, '#ffffff')).ratio).toBeGreaterThanOrEqual(4.5);
    expect(await fixContrast('#888', '#808080', 7)).toBeNull();
  });
});

describe('mock data', () => {
  it('parses field lists', () => {
    expect(parseFields('id: id\n# note\nname: fullName\nage=int(18,80)\nplan, oneOf(a|b)\nemail\nwhatever')).toEqual([
      { name: 'id', type: 'id', arg: undefined }, { name: 'name', type: 'fullName', arg: undefined }, { name: 'age', type: 'int', arg: '18,80' }, { name: 'plan', type: 'oneOf', arg: 'a|b' }, { name: 'email', type: 'email' }, { name: 'whatever', type: 'word' }]);
    expect(() => parseFields('x: nonsense')).toThrow(/nonsense/);
    expect(() => parseFields('  \n')).toThrow();
  });
  it('generates repeatable rows with a seed', async () => {
    const fields = parseFields('id: id\nname: fullName\nemail: email\nage: int(18,80)\nplan: oneOf(free|pro)\nok: boolean\nwhen: date\nprice: price(5,10)');
    const a = await generateRows(fields, 25, 42), b = await generateRows(fields, 25, 42), c = await generateRows(fields, 25, 43);
    expect(a).toEqual(b); expect(a).not.toEqual(c); expect(a.length).toBe(25);
    for (const [i, r] of a.entries()) {
      expect(r.id).toBe(i + 1); expect(r.email).toMatch(/^[^@\s]+@example\.(com|org|net)$/); expect(r.age).toBeGreaterThanOrEqual(18); expect(r.age).toBeLessThanOrEqual(80);
      expect(['free', 'pro']).toContain(r.plan); expect(typeof r.ok).toBe('boolean'); expect(r.when).toMatch(/^\d{4}-\d\d-\d\d$/); expect(r.price).toBeGreaterThanOrEqual(5); expect(r.price).toBeLessThanOrEqual(10);
    }
    await expect(generateRows(parseFields('n: int(a,b)'), 1, 1)).rejects.toThrow(/numbers/);
  });
  it('fills JSON templates', async () => {
    const rows = await fillTemplate({ id: '@uuid', who: { name: '@fullName' }, tags: ['@word', 3], items: [{ p: '@price(1,2)' }], keep: 'Hello world', n: 5, src: '@constant(import)' }, 4, 7) as any[];
    expect(rows.length).toBe(4);
    for (const r of rows) {
      expect(r.id).toMatch(/^[0-9a-f-]{36}$/); expect(typeof r.who.name).toBe('string'); expect(r.tags.length).toBe(3); expect(r.items.length).toBeGreaterThan(0); expect(r.items[0].p).toBeGreaterThanOrEqual(1);
      expect(r.keep).toBe('Hello world'); expect(r.n).toBe(5); expect(r.src).toBe('import');
    }
    expect(await fillTemplate({ a: '@uuid' }, 2, 9)).toEqual(await fillTemplate({ a: '@uuid' }, 2, 9));
  });
  it('writes CSV, SQL and TypeScript', () => {
    const rows = [{ id: 1, name: "O'Brien, Pat", ok: true, at: '2025-01-02', note: null }];
    expect(rowsToCsv(rows)).toBe('id,name,ok,at,note\n1,"O\'Brien, Pat",true,2025-01-02,');
    expect(rowsToCsv(rows, ';', false)).toBe("1;O'Brien, Pat;true;2025-01-02;");
    expect(rowsToCsv(rows, '\t').split('\n')[0]).toBe('id\tname\tok\tat\tnote');
    const sql = toSql('my-users', rows);
    expect(sql).toContain('CREATE TABLE my_users (\n  id INTEGER,\n  name TEXT,\n  ok BOOLEAN,\n  at DATE,\n  note TEXT\n);');
    expect(sql).toContain("VALUES\n  (1, 'O''Brien, Pat', TRUE, '2025-01-02', NULL);");
    const ts = toTypeScript('users', rows);
    expect(ts).toContain('export interface User {\n  id: number;\n  name: string;\n  ok: boolean;\n  at: string;\n  note: null;\n}'); expect(ts).toContain('export const users: User[] = [');
  });
});

describe('playground', () => {
  const code = { html: '<p id="a">hi</p>', css: 'p{color:red}', js: 'console.log("</script><b>")' };
  it('builds one standalone document', () => {
    const doc = buildDocument(code, { title: 'T<x>' });
    expect(doc.startsWith('<!doctype html>')).toBe(true);
    expect(doc).toContain('<title>Tx</title>'); expect(doc).toContain('<style>\np{color:red}\n</style>'); expect(doc).toContain('<p id="a">hi</p>');
    expect(doc).toContain('console.log("<\\/script><b>")');
    expect(doc.match(/<script>/g)?.length).toBe(1);
    expect(doc).not.toContain('__devvyPlay');
    const parsed = new DOMParser().parseFromString(doc, 'text/html');
    expect(parsed.querySelector('#a')?.textContent).toBe('hi'); expect(parsed.querySelectorAll('script').length).toBe(1);
    expect(buildDocument({ ...code, js: '  ' })).not.toContain('<script>');
  });
  it('adds console capture only when asked', () => {
    const doc = buildDocument(code, { captureToken: 'tok"1' });
    expect(doc.match(/<script>/g)?.length).toBe(2);
    expect(doc).toContain('var T="tok\\"1";');
    expect(doc.indexOf('__devvyPlay')).toBeLessThan(doc.indexOf('<style>'));
  });
  it('collapses repeated console lines and caps the list', () => {
    let l = pushLog([], 'log', 'a'); l = pushLog(l, 'log', 'a'); l = pushLog(l, 'error', 'a'); l = pushLog(l, 'log', 'b');
    expect(l.map((x) => [x.level, x.text, x.count])).toEqual([['log', 'a', 2], ['error', 'a', 1], ['log', 'b', 1]]);
    expect(new Set(l.map((x) => x.id)).size).toBe(3);
    let big: ReturnType<typeof pushLog> = [];
    for (let i = 0; i < 30; i++) big = pushLog(big, 'log', String(i), 10);
    expect(big.length).toBe(10); expect(big[9].text).toBe('29');
  });
});

describe('image generators', () => {
  it('writes a valid ICO directory', () => {
    const a = new Uint8Array([1, 2, 3]), b = new Uint8Array([4, 5]);
    const ico = buildIco([{ size: 16, png: a }, { size: 256, png: b }]);
    const dv = new DataView(ico.buffer);
    expect([dv.getUint16(0, true), dv.getUint16(2, true), dv.getUint16(4, true)]).toEqual([0, 1, 2]);
    expect([ico[6], ico[7], dv.getUint16(12, true), dv.getUint32(14, true), dv.getUint32(18, true)]).toEqual([16, 16, 32, 3, 38]);
    expect([ico[22], dv.getUint32(30, true), dv.getUint32(34, true)]).toEqual([0, 2, 41]);
    expect([...ico.subarray(38)]).toEqual([1, 2, 3, 4, 5]);
  });
  it('lists every iOS icon in Contents.json', () => {
    const j = JSON.parse(iosContentsJson());
    expect(j.images.length).toBe(IOS_ICONS.length);
    expect(j.images).toContainEqual({ size: '60x60', idiom: 'iphone', filename: 'Icon-60@3x.png', scale: '3x' });
    expect(j.images).toContainEqual({ size: '1024x1024', idiom: 'ios-marketing', filename: 'Icon-1024.png', scale: '1x' });
    expect(j.images).toContainEqual({ size: '83.5x83.5', idiom: 'ipad', filename: 'Icon-83.5@2x.png', scale: '2x' });
  });
  it('packs sprites without overlap', () => {
    const items = Array.from({ length: 9 }, (_, i) => ({ name: `i${i}`, w: 10 + (i % 3) * 7, h: 8 + (i % 4) * 5 }));
    for (const layout of ['rows', 'grid', 'horizontal', 'vertical'] as const) {
      const p = packSprites(items, { layout, padding: 2 });
      expect(p.placed.length).toBe(9);
      for (const a of p.placed) {
        expect(a.x).toBeGreaterThanOrEqual(2); expect(a.y).toBeGreaterThanOrEqual(2); expect(a.x + a.w + 2).toBeLessThanOrEqual(p.width); expect(a.y + a.h + 2).toBeLessThanOrEqual(p.height);
        for (const b of p.placed) if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${layout} ${a.name}/${b.name}`).toBe(true);
      }
    }
    expect(packSprites(items, { layout: 'horizontal', padding: 0 }).height).toBe(23);
    expect(new Set(packSprites(items, { layout: 'vertical', padding: 0 }).placed.map((p) => p.x)).size).toBe(1);
    expect(packSprites(items, { layout: 'grid', padding: 0, columns: 3 })).toMatchObject({ width: 72, height: 69 });
    expect(packSprites([], { layout: 'rows', padding: 2 })).toEqual({ width: 0, height: 0, placed: [] });
  });
  it('writes sprite CSS', () => {
    const css = spriteCss([{ name: 'home', x: 0, y: 0, w: 32, h: 32 }, { name: 'user', x: 34, y: 2, w: 32, h: 16 }], 'sprites.png', 'icon');
    expect(css).toContain(".icon {\n  display: inline-block;\n  background-image: url('sprites.png');");
    expect(css).toContain('.icon-home {\n  width: 32px;\n  height: 32px;\n  background-position: 0 0;\n}');
    expect(css).toContain('.icon-user {\n  width: 32px;\n  height: 16px;\n  background-position: -34px -2px;\n}');
    const r = spriteCss([{ name: 'a', x: 34, y: 0, w: 32, h: 32 }], 's.png', 'i', 2, { width: 100, height: 50 });
    expect(r).toContain('background-size: 50px 25px;'); expect(r).toContain('width: 16px;'); expect(r).toContain('background-position: -17px 0;');
    expect(cssName('My Icon (2).PNG')).toBe('my-icon-2'); expect(cssName('.png')).toBe('sprite');
  });
  it('wraps text and flattens highlighted code', () => {
    expect(wrapText((s) => s.length, 'the quick brown fox\njumps', 10)).toEqual(['the quick', 'brown fox', 'jumps']);
    expect(wrapText((s) => s.length, 'supercalifragilistic word', 5)).toEqual(['supercalifragilistic', 'word']);
    const lines = tokenLines('<span class="hljs-keyword">const</span> a = <span class="hljs-string">`x\n<span class="hljs-subst">${b}</span>`</span>;\n<span class="hljs-comment">// &lt;hi&gt;</span>');
    expect(lines.length).toBe(3);
    expect(lines[0]).toEqual([{ text: 'const', cls: 'keyword' }, { text: ' a = ', cls: undefined }, { text: '`x', cls: 'string' }]);
    expect(lines[1]).toEqual([{ text: '${b}', cls: 'subst' }, { text: '`', cls: 'string' }, { text: ';', cls: undefined }]);
    expect(lines[2]).toEqual([{ text: '// <hi>', cls: 'comment' }]);
  });
});

describe('browser tools', () => {
  const ua = (s: string) => parseUserAgent(s);
  it('recognises common browsers', () => {
    expect(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36')).toMatchObject({ browser: 'Chrome', browserVersion: '126.0.0.0', engine: 'Blink', os: 'Windows', osVersion: '10 or 11', device: 'Desktop', architecture: 'x86 64-bit', bot: '' });
    expect(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.2592.87')).toMatchObject({ browser: 'Edge', browserVersion: '126.0.2592.87', engine: 'Blink' });
    expect(ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15')).toMatchObject({ browser: 'Safari', browserVersion: '17.5', engine: 'WebKit', os: 'macOS', osVersion: '10.15.7', device: 'Desktop' });
    expect(ua('Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0')).toMatchObject({ browser: 'Firefox', browserVersion: '127.0', engine: 'Gecko', engineVersion: '127.0', os: 'Ubuntu (Linux)', device: 'Desktop' });
    expect(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')).toMatchObject({ browser: 'Safari', os: 'iOS', osVersion: '17.5', device: 'Phone', model: 'iPhone', engine: 'WebKit' });
    expect(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1')).toMatchObject({ browser: 'Chrome', engine: 'WebKit', os: 'iOS' });
    expect(ua('Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1')).toMatchObject({ os: 'iPadOS', osVersion: '16.6', device: 'Tablet', model: 'iPad' });
    expect(ua('Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A.240505.005) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.6422.165 Mobile Safari/537.36')).toMatchObject({ browser: 'Chrome', os: 'Android', osVersion: '14', device: 'Phone', model: 'Pixel 8' });
    expect(ua('Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36')).toMatchObject({ device: 'Tablet', model: 'SM-X700' });
    expect(ua('Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36')).toMatchObject({ browser: 'Samsung Internet', browserVersion: '25.0' });
    expect(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 OPR/111.0.0.0')).toMatchObject({ browser: 'Opera' });
    expect(ua('Mozilla/5.0 (Windows NT 6.1; WOW64; Trident/7.0; rv:11.0) like Gecko')).toMatchObject({ browser: 'Internet Explorer', browserVersion: '11.0', engine: 'Trident', osVersion: '7' });
  });
  it('recognises bots and tools', () => {
    expect(ua('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toMatchObject({ bot: 'Googlebot', device: 'Bot', browser: 'Googlebot', browserVersion: '2.1' });
    expect(ua('curl/8.6.0')).toMatchObject({ bot: 'curl', device: 'Bot', browserVersion: '8.6.0' });
    expect(ua('python-requests/2.32.3')).toMatchObject({ bot: 'python-requests' });
    expect(ua('Mozilla/5.0 (compatible; SomeNewCrawler/1.0)').device).toBe('Bot');
    expect(ua('')).toMatchObject({ browser: 'Unknown', device: 'Unknown' });
  });
  it('cuts a tall rendering into pages', () => {
    expect(pageSlices(2500, 1000)).toEqual([{ y: 0, h: 1000 }, { y: 1000, h: 1000 }, { y: 2000, h: 500 }]);
    expect(pageSlices(1000, 1000)).toEqual([{ y: 0, h: 1000 }]);
    expect(pageSlices(1000.2, 1000).length).toBe(1);
    expect(pageSlices(10, 0)).toEqual([]);
  });
  it('removes scripts and handlers before rendering HTML', async () => {
    const out = await sanitizeHtml('<html><head><style>p{color:red}</style><script>alert(1)</script></head><body><p onclick="x()">Hi</p><img src="x" onerror="alert(2)"><iframe src="https://e.com"></iframe><a href="javascript:alert(3)">l</a></body></html>');
    expect(out).toContain('<p>Hi</p>'); expect(out).toContain('p{color:red}');
    for (const bad of ['<script', 'onclick', 'onerror', '<iframe', 'javascript:']) expect(out, bad).not.toContain(bad);
  });
});

describe('keyboard', () => {
  const k = (p: Partial<KeyInfo>): KeyInfo => ({ key: 'a', code: 'KeyA', keyCode: 65, location: 0, ctrl: false, shift: false, alt: false, meta: false, repeat: false, type: 'keydown', ...p });
  it('labels keys and shortcuts', () => {
    expect(keyLabel(' ')).toBe('Space'); expect(keyLabel('a')).toBe('A'); expect(keyLabel('ArrowUp')).toBe('↑'); expect(keyLabel('Enter')).toBe('Enter');
    expect(shortcutLabel(k({ ctrl: true, shift: true, key: 'K' }))).toBe('Ctrl + Shift + K');
    expect(shortcutLabel(k({ meta: true, key: 's' }), true)).toBe('⌘ Command + S');
    expect(shortcutLabel(k({ key: 'Shift', shift: true }))).toBe('Shift');
    expect(shortcutLabel(k({ key: 'Control', ctrl: true, alt: true }))).toBe('Ctrl + Alt');
  });
  it('writes JavaScript conditions', () => {
    expect(jsCondition(k({}))).toBe('e.key === "a"');
    expect(jsCondition(k({ key: 'A', shift: true }))).toBe('e.key === "A"');
    expect(jsCondition(k({ key: 'S', code: 'KeyS', meta: true, shift: true }))).toBe('e.metaKey && e.shiftKey && e.key === "s"');
    expect(jsCondition(k({ key: 'Enter', code: 'Enter', ctrl: true }))).toBe('e.ctrlKey && e.key === "Enter"');
    expect(jsCondition(k({ key: 'Tab', code: 'Tab', shift: true }), 'code')).toBe('e.shiftKey && e.code === "Tab"');
    expect(jsCondition(k({ key: 'Shift', code: 'ShiftLeft', shift: true }))).toBe('e.key === "Shift"');
  });
});

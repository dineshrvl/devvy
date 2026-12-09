import { describe, expect, it } from 'vitest';
import { CFB } from 'xlsx';
import { strToU8, zipSync, gzipSync } from 'fflate';
import {
  addressOf, analyzeHeaders, decodeWords, headerParams, hopsOf, isCompoundFile, orgDomain, parseAuthResults, parseHeaders, parseMime, parseMsg, parseReceived, safeEmailHtml,
} from './_email';
import {
  buildDmarc, buildSpf, checkDkim, checkDmarc, checkRecord, checkSpf, dkimKeyBits, generateDkimKey, parseDmarcReport, publicKeyFromPem, reportXmls, rowPasses, splitTxt, unquoteTxt,
} from './_mailauth';
import emailTools, { DMARC_SAMPLE, HEADER_SAMPLE } from './email';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';

const run = async (id: string, input: Record<string, string> = {}, opt: Record<string, unknown> = {}, files: Record<string, File[]> = {}) => {
  const mode = emailTools.modes!.find((m) => m.id === id)!;
  return await mode.run({ input, opt: { ...withDefaults(mode), ...opt }, files, api: {} as any, signal: new AbortController().signal }) as Output;
};
const part = (o: Output, title: RegExp) => (o.kind === 'multi' ? o.parts.find((p) => title.test(p.title))?.output : undefined);
const kv = (o: Output | undefined, label: string) => (o?.kind === 'kv' ? o.rows.find((r) => r.label === label)?.value : undefined);

describe('email headers', () => {
  it('unfolds headers and decodes encoded words', () => {
    const hs = parseHeaders('Subject: =?UTF-8?B?SGVsbG8g8J+Riw==?=\n =?ISO-8859-1?Q?caf=E9?=\nX-A: 1\n\nbody: not a header');
    expect(hs.map((h) => h.name)).toEqual(['Subject', 'X-A']);
    expect(decodeWords(hs[0].value)).toBe('Hello 👋café');
    expect(decodeWords('=?utf-8?q?a_b?= plain')).toBe('a b plain');
  });
  it('reads Received headers into hops in travel order with delays', () => {
    const r = parseReceived('from a.example (a.example [192.0.2.1]) by b.example (Postfix) with ESMTPS id X; Tue, 3 Dec 2024 18:14:02 +0000 (UTC)');
    expect(r).toMatchObject({ from: 'a.example (a.example [192.0.2.1])', by: 'b.example (Postfix)', with: 'ESMTPS' });
    expect(r.date?.toISOString()).toBe('2024-12-03T18:14:02.000Z');
    const hops = hopsOf(parseHeaders(HEADER_SAMPLE));
    expect(hops).toHaveLength(3);
    expect(hops[0].by).toMatch(/^mail-sor-f41/);
    expect(hops.map((h) => h.delay)).toEqual([null, 65, 2]);
  });
  it('parses Authentication-Results with comments', () => {
    const r = parseAuthResults('mx.example.org; spf=pass (domain of a@b designates 1.2.3.4; ok) smtp.mailfrom=a@b; dkim=fail header.d=x.com; dmarc=none');
    expect(r.map((x) => [x.method, x.result])).toEqual([['spf', 'pass'], ['dkim', 'fail'], ['dmarc', 'none']]);
    expect(r[0].props['smtp.mailfrom']).toBe('a@b');
    expect(r[0].comment).toContain('designates');
  });
  it('flags a reply-to on another domain and passes the auth checks of the sample', () => {
    const a = analyzeHeaders(HEADER_SAMPLE);
    expect(a.summary).toMatchObject({ spf: 'pass', dkim: 'pass', dmarc: 'pass', subject: 'Your invoice — December' });
    expect(a.summary.totalDelay).toBe(67);
    expect(a.findings.some((f) => f.level === 'warn' && /Replies go to accounts@example-payments\.co/.test(f.message))).toBe(true);
    expect(a.dkim[0]).toMatchObject({ d: 'example.net', s: 's2024' });
  });
  it('flags spoofing signs', () => {
    const a = analyzeHeaders('Authentication-Results: mx.test; spf=softfail smtp.mailfrom=x@bulk.test; dkim=none; dmarc=fail header.from=bank.test\nReturn-Path: <x@bulk.test>\nFrom: "support@bank.test" <help@evil.test>\nSubject: hi');
    const msgs = a.findings.map((f) => `${f.level}: ${f.message}`);
    expect(msgs).toContain('fail: DMARC fail: the receiving server could not confirm the sender.');
    expect(msgs.some((m) => /^fail: The display name shows support@bank\.test/.test(m))).toBe(true);
    expect(msgs.some((m) => /^warn: The From domain \(evil\.test\) differs from the Return-Path domain \(bulk\.test\)/.test(m))).toBe(true);
    expect(() => analyzeHeaders('nothing here')).toThrow(/No email headers/);
  });
  it('compares organisational domains', () => {
    expect(orgDomain('mail.example.co.uk')).toBe('example.co.uk');
    expect(orgDomain('a.b.example.com')).toBe('example.com');
    expect(addressOf('"Sam" <Sam@Example.com>')).toBe('sam@example.com');
  });
  it('the mode shows a summary, findings and hops', async () => {
    const o = await run('email-header-analyzer', { src: HEADER_SAMPLE });
    expect(kv(part(o, /^Summary/), 'SPF / DKIM / DMARC')).toBe('pass / pass / pass');
    const hops = part(o, /^Hops/);
    expect(hops?.kind === 'table' && hops.rows.length).toBe(3);
  });
});

const EML = [
  'From: =?utf-8?Q?Ren=C3=A9e?= <renee@example.com>', 'To: sam@example.org', 'Subject: Report', 'Date: Tue, 3 Dec 2024 18:14:01 +0000', 'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="mix"', '', 'preamble', '--mix', 'Content-Type: multipart/alternative; boundary=alt', '',
  '--alt', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '', 'Caf=C3=A9 au lait=', ' please', '',
  '--alt', 'Content-Type: text/html; charset=utf-8', '', '<p>Hi <img src="cid:logo@x"> <img src="https://tracker.test/p.gif"></p><script>alert(1)</script>', '--alt--',
  '--mix', 'Content-Type: image/png', 'Content-ID: <logo@x>', 'Content-Transfer-Encoding: base64', '', 'iVBORw0KGgo=', '',
  '--mix', 'Content-Type: application/pdf; name="r.pdf"', 'Content-Disposition: attachment; filename*=UTF-8\'\'r%C3%A9sum%C3%A9.pdf', 'Content-Transfer-Encoding: base64', '', 'JVBERi0xLjQK', '--mix--', '',
].join('\r\n');

describe('.eml files', () => {
  it('reads nested multipart bodies, encodings and attachments', () => {
    const m = parseMime(EML);
    expect(decodeWords(m.headers.find((h) => h.name === 'From')!.value)).toBe('Renée <renee@example.com>');
    expect(m.text).toBe('Café au lait please\n');
    expect(m.html).toContain('<p>Hi');
    expect(m.attachments.map((a) => [a.filename, a.type, a.size])).toEqual([['part-1.png', 'image/png', 8], ['résumé.pdf', 'application/pdf', 9]]);
    expect(new TextDecoder().decode(m.attachments[1].data)).toBe('%PDF-1.4\n');
  });
  it('makes the HTML safe to show: no scripts, nothing remote, cid images inlined', () => {
    const m = parseMime(EML);
    const h = safeEmailHtml(m.html, m.attachments);
    expect(h).not.toContain('<script');
    expect(h).toContain('data:image/png;base64,iVBORw0KGgo=');
    expect(h).toMatch(/Content-Security-Policy" content="default-src 'none'; img-src data:/);
  });
  it('reads header parameters, including RFC 2231', () => {
    expect(headerParams('attachment; filename*0*=utf-8\'\'a%20; filename*1="b.txt"')).toEqual({ value: 'attachment', params: { filename: 'a b.txt' } });
    expect(headerParams('text/plain; charset="UTF-8"; format=flowed').params).toEqual({ charset: 'UTF-8', format: 'flowed' });
  });
  it('the mode opens an .eml file and offers the attachments', async () => {
    const o = await run('eml-viewer', {}, {}, { file: [new File([EML], 'r.eml')] });
    expect(kv(part(o, /^Message/), 'Subject')).toBe('Report');
    const files = part(o, /^Attachments/);
    expect(files?.kind === 'files' && files.files.map((f) => f.filename)).toEqual(['part-1.png', 'résumé.pdf']);
    expect(part(o, /^HTML body/)?.kind).toBe('html');
  });
});

describe('.msg files', () => {
  const u16 = (s: string) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) & 255; b[i * 2 + 1] = s.charCodeAt(i) >> 8; } return b; };
  const msg = () => {
    const cfb = CFB.utils.cfb_new();
    const add = (p: string, d: Uint8Array) => CFB.utils.cfb_add(cfb, p, d);
    add('/__substg1.0_0037001F', u16('Quarterly numbers'));
    add('/__substg1.0_0C1A001F', u16('Ada Lovelace'));
    add('/__substg1.0_5D01001F', u16('ada@example.com'));
    add('/__substg1.0_0E04001F', u16('Sam'));
    add('/__substg1.0_1000001F', u16('See attached.'));
    add('/__recip_version1.0_#00000000/__substg1.0_3001001F', u16('Sam'));
    add('/__recip_version1.0_#00000000/__substg1.0_39FE001F', u16('sam@example.org'));
    add('/__attach_version1.0_#00000000/__substg1.0_3707001F', u16('numbers.csv'));
    add('/__attach_version1.0_#00000000/__substg1.0_37010102', strToU8('q,n\n1,2\n'));
    return new Uint8Array(CFB.write(cfb, { type: 'array' }) as ArrayBuffer);
  };
  it('reads subject, sender, recipients, body and attachments', async () => {
    const bytes = msg();
    expect(isCompoundFile(bytes)).toBe(true);
    const m = await parseMsg(bytes);
    expect(m.headers.find((h) => h.name === 'From')?.value).toBe('Ada Lovelace <ada@example.com>');
    expect(m.headers.find((h) => h.name === 'Subject')?.value).toBe('Quarterly numbers');
    expect(m.text).toBe('See attached.');
    expect(m.recipients).toEqual([{ name: 'Sam', address: 'sam@example.org' }]);
    expect(m.attachments.map((a) => [a.filename, new TextDecoder().decode(a.data)])).toEqual([['numbers.csv', 'q,n\n1,2\n']]);
  });
  it('the mode opens a .msg file', async () => {
    const o = await run('eml-viewer', {}, {}, { file: [new File([msg()], 'q.msg')] });
    expect(kv(part(o, /^Message/), 'Format')).toBe('Outlook .msg');
    expect(kv(part(o, /^Message/), 'From')).toBe('Ada Lovelace <ada@example.com>');
  });
  it('refuses other compound files', async () => {
    const cfb = CFB.utils.cfb_new();
    CFB.utils.cfb_add(cfb, '/Workbook', new Uint8Array(8));
    await expect(parseMsg(new Uint8Array(CFB.write(cfb, { type: 'array' }) as ArrayBuffer))).rejects.toThrow(/not an Outlook message/);
  });
});

describe('SPF', () => {
  it('builds a record from providers and addresses', () => {
    expect(buildSpf({ includes: '_spf.google.com, sendgrid.net', ip4: '203.0.113.10', mx: true, all: '-all' })).toBe('v=spf1 mx ip4:203.0.113.10 include:_spf.google.com include:sendgrid.net -all');
  });
  it('checks syntax, lookups and dangerous endings', () => {
    const ok = checkSpf('"v=spf1 include:_spf.google.com ip4:203.0.113.0/24 ~all"');
    expect(ok.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(ok.lookups).toBe(1);
    const bad = checkSpf('v=spf1 ip4:300.1.1.1 foo:x +all include:after.test');
    expect(bad.issues.map((i) => i.message).join('\n')).toMatch(/not an IPv4 address[\s\S]*"foo" is not an SPF mechanism[\s\S]*\+all lets anyone[\s\S]*comes after "all"/);
    const many = checkSpf(`v=spf1 ${Array.from({ length: 11 }, (_, i) => `include:s${i}.test`).join(' ')} -all`);
    expect(many.issues.some((i) => i.severity === 'error' && /11 DNS lookups/.test(i.message))).toBe(true);
    expect(checkSpf('v=spf1 ip4:1.2.3.4').issues.some((i) => /no "all"/.test(i.message))).toBe(true);
    expect(checkSpf('v=spf1 ip6:2001:db8::/32 -all').issues.filter((i) => i.severity === 'error')).toEqual([]);
  });
});

describe('DMARC', () => {
  it('builds and validates a record', () => {
    const r = buildDmarc({ policy: 'quarantine', sp: 'reject', pct: 50, rua: 'dmarc@example.com', adkim: 's' });
    expect(r).toBe('v=DMARC1; p=quarantine; sp=reject; pct=50; rua=mailto:dmarc@example.com; adkim=s');
    expect(checkDmarc(r).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });
  it('reports bad tags', () => {
    const c = checkDmarc('v=dmarc1; p=block; pct=120; rua=dmarc@example.com; zz=1');
    const msgs = c.issues.map((i) => `${i.severity}: ${i.message}`).join('\n');
    expect(msgs).toMatch(/error: A DMARC record must start with v=DMARC1/);
    expect(msgs).toMatch(/error: p=block/);
    expect(msgs).toMatch(/error: pct=120/);
    expect(msgs).toMatch(/error: rua: "dmarc@example.com" should be mailto:/);
    expect(msgs).toMatch(/warning: Unknown tag zz=/);
  });
});

describe('DKIM', () => {
  it('generates a 2048-bit key whose record checks out', async () => {
    const k = await generateDkimKey(2048);
    expect(k.privatePem).toMatch(/^-----BEGIN PRIVATE KEY-----/);
    expect(dkimKeyBits(k.publicKey)).toBe(2048);
    const c = checkDkim(`v=DKIM1; k=rsa; p=${k.publicKey}`);
    expect(c.issues.filter((i) => i.severity !== 'info')).toEqual([]);
    expect(splitTxt(`v=DKIM1; k=rsa; p=${k.publicKey}`)).toMatch(/^"[^"]{255}" "/);
    expect(publicKeyFromPem(`-----BEGIN PUBLIC KEY-----\n${k.publicKey.match(/.{1,64}/g)!.join('\n')}\n-----END PUBLIC KEY-----`)).toBe(k.publicKey);
  }, 20_000);
  it('flags revoked and weak keys', () => {
    expect(checkDkim('v=DKIM1; p=').issues[0].message).toMatch(/revoked/);
    expect(checkDkim('k=dsa; p=abc').issues.some((i) => /k=dsa/.test(i.message))).toBe(true);
  });
  it('detects the record type', () => {
    expect(checkRecord('"v=spf1 -all"').kind).toBe('spf');
    expect(checkRecord('v=DMARC1; p=none').kind).toBe('dmarc');
    expect(checkRecord('v=DKIM1; p=').kind).toBe('dkim');
    expect(checkRecord('hello').kind).toBe('unknown');
    expect(unquoteTxt('"v=spf1 " "-all"')).toBe('v=spf1 -all');
  });
  it('the builder modes give a record and its checks', async () => {
    expect(kv(part(await run('spf-record-builder'), /^Result/), 'TXT record')).toBe('v=spf1 include:_spf.google.com ~all');
    expect(kv(part(await run('dmarc-record-builder'), /^Result/), 'Host')).toBe('_dmarc.example.com');
    const dkim = await run('dkim-record-builder', {}, { bits: '1024' });
    expect(kv(part(dkim, /^Result/), 'Host')).toBe('s1._domainkey.example.com');
    expect(part(dkim, /^Private key/)?.kind).toBe('code');
    expect(kv(part(await run('email-record-checker', { src: 'v=spf1 ptr ~all' }), /^Result/), 'Check')).toBe('Valid, 1 warning');
  });
});

describe('DMARC aggregate reports', () => {
  it('reads the XML', () => {
    const r = parseDmarcReport(DMARC_SAMPLE);
    expect(r).toMatchObject({ org: 'mail.example.com', domain: 'example.net', policy: 'p=quarantine; sp=quarantine; pct=100; adkim=r; aspf=r' });
    expect(r.begin?.toISOString()).toBe('2024-12-02T00:00:00.000Z');
    expect(r.rows.map((x) => [x.sourceIp, x.count, rowPasses(x)])).toEqual([['203.0.113.41', 412, true], ['198.51.100.7', 9, false]]);
    expect(r.rows[1].spfAuth).toBe('bulk-mailer.example: pass');
    expect(() => parseDmarcReport('<a/>')).toThrow(/no <feedback>/);
  });
  it('opens zipped and gzipped reports', async () => {
    const zip = new File([zipSync({ 'r1.xml': strToU8(DMARC_SAMPLE), 'readme.txt': strToU8('x') })], 'r.zip');
    expect((await reportXmls(zip)).map((d) => d.name)).toEqual(['r1.xml']);
    const gz = new File([gzipSync(strToU8(DMARC_SAMPLE))], 'r.xml.gz');
    expect((await reportXmls(gz))[0].xml).toBe(DMARC_SAMPLE);
  });
  it('the mode sums several reports', async () => {
    const f = (n: string) => new File([DMARC_SAMPLE], n);
    const o = await run('dmarc-report-reader', {}, {}, { files: [f('a.xml'), f('b.xml')] });
    expect(kv(part(o, /^Summary/), 'Messages failing')).toBe('18');
    expect(kv(part(o, /^Summary/), 'DMARC pass rate')).toBe('97.9%');
  });
});

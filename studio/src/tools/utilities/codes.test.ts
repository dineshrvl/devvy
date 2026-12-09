import { describe, expect, it } from 'vitest';
import { withDefaults } from '~/core/runner';
import { Idle, type Mode } from '~/core/types';
import codes, { describeQr, FORMATS, QR_TYPES } from './codes';
import { planBarcode, qrContent } from './_codesRun';
import { checkUpce, code39Check, code93Checks, luhnDigit, msiChecks, msiMod11, upcaToUpce, upceToUpcaBody } from './_barcode';
import { emailPayload, eventPayload, geoPayload, logoModules, qrShapes, qrSvg, shapePath, smsPayload, telPayload, upiPayload, urlPayload, type QrStyle } from './_qr';

const mode = (id: string) => codes.modes!.find((m) => m.id === id)!;
const run = (id: string, opt: Record<string, unknown> = {}) => { const m: Mode = mode(id); return m.run({ input: {}, files: {}, opt: { ...withDefaults(m), ...opt }, api: {} as any, signal: new AbortController().signal }); };
const matrix = async (text: string, level: 'L' | 'M' | 'Q' | 'H' = 'M') => (await import('qrcode')).default.create(text, { errorCorrectionLevel: level }).modules;
const base: QrStyle = { size: 256, margin: 4, fg: '#000000', bg: '#ffffff' };

describe('QR content types', () => {
  it('builds each payload in the form phones read', async () => {
    expect(urlPayload('example.com/menu')).toBe('https://example.com/menu');
    expect(urlPayload('http://a.test')).toBe('http://a.test');
    expect(emailPayload('a@b.co', 'Hi there', 'Line 1\nLine 2')).toBe('mailto:a@b.co?subject=Hi%20there&body=Line%201%0ALine%202');
    expect(emailPayload('a@b.co')).toBe('mailto:a@b.co');
    expect(telPayload('+1 (555) 010-0199')).toBe('tel:+15550100199');
    expect(smsPayload('+44 20 7946 0958', 'On my way')).toBe('SMSTO:+442079460958:On my way');
    expect(geoPayload('48.8584', '2.2945')).toBe('geo:48.8584,2.2945');
    expect(geoPayload(51.5, -0.12, 'Big Ben')).toBe('geo:51.5,-0.12?q=51.5,-0.12(Big%20Ben)');
    expect(upiPayload({ vpa: 'shop@okhdfcbank', name: 'Example Store', amount: '249.5', note: 'Order 12' })).toBe('upi://pay?pa=shop%40okhdfcbank&pn=Example%20Store&am=249.50&cu=INR&tn=Order%2012');
    expect(upiPayload({ vpa: 'shop@upi' })).toBe('upi://pay?pa=shop%40upi&cu=INR');
  });
  it('writes calendar events in UTC, and whole-day events with an exclusive end date', async () => {
    const e = eventPayload({ title: 'Launch; party', start: '2027-01-15T09:00:00Z', end: '2027-01-15T10:30:00Z', location: 'HQ, Floor 2' }).split('\r\n');
    expect(e).toEqual(['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'SUMMARY:Launch\\; party', 'DTSTART:20270115T090000Z', 'DTEND:20270115T103000Z', 'LOCATION:HQ\\, Floor 2', 'END:VEVENT', 'END:VCALENDAR']);
    const day = eventPayload({ title: 'Holiday', start: '2027-03-01T00:00', end: '2027-03-02T00:00', allDay: true });
    expect(day).toContain('DTSTART;VALUE=DATE:20270301'); expect(day).toContain('DTEND;VALUE=DATE:20270303');
    expect(eventPayload({ title: 'x', start: '2027-01-15T09:00:00Z' })).toContain('DTEND:20270115T100000Z');
  });
  it('waits for input and explains bad input', async () => {
    expect(() => urlPayload(' ')).toThrow(Idle); expect(() => urlPayload('http://')).toThrow(/web address/);
    expect(() => emailPayload('')).toThrow(Idle); expect(() => emailPayload('nope')).toThrow(/email/);
    expect(() => telPayload('12')).toThrow(/3 to 15 digits/); expect(() => telPayload('call me')).toThrow(/digits/);
    expect(() => geoPayload('', '')).toThrow(Idle); expect(() => geoPayload(91, 0)).toThrow(/Latitude/); expect(() => geoPayload(0, 181)).toThrow(/Longitude/);
    expect(() => eventPayload({ title: '', start: '' })).toThrow(Idle); expect(() => eventPayload({ title: 'x', start: '2027-01-02T00:00', end: '2027-01-01T00:00' })).toThrow(/before it starts/);
    expect(() => upiPayload({ vpa: '' })).toThrow(Idle); expect(() => upiPayload({ vpa: 'no-at-sign' })).toThrow(/name@bank/); expect(() => upiPayload({ vpa: 'a1@upi', amount: '-5' })).toThrow(/above zero/);
  });
  it('picks the payload by content type and recognises it again when scanned', async () => {
    expect(QR_TYPES.map((t) => t.value)).toEqual(['text', 'url', 'email', 'sms', 'phone', 'geo', 'event', 'upi']);
    const defaults = withDefaults(mode('qr-generator'));
    for (const t of QR_TYPES) expect(qrContent({ ...defaults, type: t.value }).text.length, t.value).toBeGreaterThan(5);
    const kind = (type: string) => describeQr(qrContent({ ...defaults, type }).text)[0].value;
    expect(kind('url')).toBe('Web address'); expect(kind('email')).toBe('Email address'); expect(kind('sms')).toBe('Text message'); expect(kind('phone')).toBe('Phone number');
    expect(kind('geo')).toBe('Map location'); expect(kind('event')).toBe('Calendar event'); expect(kind('upi')).toBe('UPI payment request');
    expect(describeQr('upi://pay?pa=shop%40upi&pn=Shop&am=10.00&cu=INR').slice(1)).toEqual([{ label: 'Pay to', value: 'shop@upi' }, { label: 'Name', value: 'Shop' }, { label: 'Amount', value: '10.00 INR' }]);
    await expect((async () => run('qr-generator', { type: 'upi', upiId: 'bad' }))()).rejects.toThrow(/name@bank/);
    await expect((async () => run('qr-generator', { type: 'email', emailTo: '' }))()).rejects.toThrow(Idle);
  });
});

describe('QR drawing', () => {
  it('draws every dark module exactly once in the square style', async () => {
    const m = await matrix('https://example.com');
    const s = qrShapes(m, {});
    let dark = 0; for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.get(r, c)) dark++;
    const drawn = s.dots.reduce((a, d) => a + (d.t === 'rect' ? d.w * d.h : 0), 0);
    expect(drawn + 3 * 33).toBe(dark); // each corner marker has 24 + 9 dark modules
    expect(s.eyes).toHaveLength(3); expect(s.hole).toBeUndefined();
  });
  it('offers dot and corner styles', async () => {
    const m = await matrix('https://example.com');
    expect(qrShapes(m, { dots: 'dots' }).dots.every((d) => d.t === 'circle' && d.r < 0.5)).toBe(true);
    expect(qrShapes(m, { dots: 'gapped' }).dots.every((d) => d.t === 'rect' && d.w < 1 && !!d.r)).toBe(true);
    const rounded = qrShapes(m, { dots: 'rounded' }).dots;
    expect(rounded.some((d) => d.t === 'circle')).toBe(true); expect(rounded.some((d) => d.t === 'rect')).toBe(true);
    const e = qrShapes(m, { frame: 'circle', eye: 'dot' }).eyes[0];
    expect(e.outer).toEqual({ t: 'circle', cx: 3.5, cy: 3.5, r: 3.5 }); expect(e.centre).toEqual({ t: 'circle', cx: 3.5, cy: 3.5, r: 1.5 });
    expect(qrShapes(m, { frame: 'rounded', eye: 'rounded' }).eyes[1].outer).toMatchObject({ t: 'rect', x: m.size - 7, y: 0, r: 2 });
  });
  it('keeps a centred, odd-sized zone free for the logo', async () => {
    const m = await matrix('https://example.com/a-longer-address-for-a-bigger-code', 'H');
    expect(logoModules(29, 0.22)).toBe(7); expect(logoModules(21, 0.05)).toBe(3); expect(logoModules(41, 0.9) % 2).toBe(1);
    const s = qrShapes(m, { logo: { href: 'data:image/png;base64,AAAA', ratio: 0.25, clear: true } });
    const h = s.hole!;
    expect(h.x).toBe((m.size - h.size) / 2); expect(Number.isInteger(h.x)).toBe(true);
    for (const d of s.dots) if (d.t === 'rect') expect(d.y < h.y || d.y >= h.y + h.size || d.x + d.w <= h.x || d.x >= h.x + h.size).toBe(true);
    const kept = qrShapes(m, { logo: { href: 'x', ratio: 0.25, clear: false } }).dots.length;
    expect(kept).toBeGreaterThan(s.dots.length);
  });
  it('writes SVG with gradients, corner colours, transparency and an embedded logo', async () => {
    const m = await matrix('hello');
    const plain = qrSvg(m, base);
    expect(plain).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]+width="256" height="256" viewBox="-4 -4 29 29">/);
    expect(plain).toContain('<rect x="-4" y="-4" width="29" height="29" fill="#ffffff"/>');
    expect(plain.match(/<path /g)).toHaveLength(2);
    expect(new DOMParser().parseFromString(plain, 'image/svg+xml').querySelector('parsererror')).toBeNull();
    const fancy = qrSvg(m, { ...base, bg: null, dots: 'rounded', gradient: { type: 'linear', to: '#1d4ed8', angle: 90 }, eyeColor: '#dc2626', logo: { href: 'data:image/png;base64,AAAA', ratio: 0.2, clear: true } });
    expect(fancy).toContain('<linearGradient id="g"'); expect(fancy).toContain('stop-color="#1d4ed8"'); expect(fancy).toContain('fill="url(#g)"'); expect(fancy).toContain('fill="#dc2626"');
    expect(fancy).not.toContain('<rect x="-4"'); expect(fancy).toContain('<image '); expect(fancy).toContain('href="data:image/png;base64,AAAA"');
    expect(qrSvg(m, { ...base, gradient: { type: 'radial', to: '#000000', angle: 0 } })).toContain('<radialGradient id="g"');
    expect(new DOMParser().parseFromString(fancy, 'image/svg+xml').querySelector('parsererror')).toBeNull();
  });
  it('winds holes the other way so rings stay hollow', async () => {
    expect(shapePath({ t: 'rect', x: 0, y: 0, w: 7, h: 7 })).toBe('M0 0h7v7h-7z');
    expect(shapePath({ t: 'rect', x: 1, y: 1, w: 5, h: 5 }, true)).toBe('M1 1v5h5v-5z');
    expect(shapePath({ t: 'circle', cx: 1, cy: 1, r: 1 })).toContain('0 1 1'); expect(shapePath({ t: 'circle', cx: 1, cy: 1, r: 1 }, true)).toContain('0 1 0');
  });
});

describe('barcode check characters', () => {
  it('expands and compresses UPC-E', async () => {
    expect(upceToUpcaBody('123456')).toBe('01234500006');
    expect(upceToUpcaBody('425261')).toBe('04210000526');
    expect(upceToUpcaBody('123453')).toBe('01230000045');
    expect(upceToUpcaBody('123454')).toBe('01234000005');
    expect(checkUpce('123456')).toEqual({ code: '01234565', upca: '012345000065', check: 5, added: true });
    expect(checkUpce('01234565').added).toBe(false);
    expect(checkUpce('0123456').code).toBe('01234565');
    expect(() => checkUpce('01234560')).toThrow(/should be 5, not 0/);
    expect(() => checkUpce('12345')).toThrow(/6, 7 or 8 digits/); expect(() => checkUpce('2123456')).toThrow(/number system 0 or 1/);
    for (const six of ['123456', '425261', '123453', '123454', '987659', '120010']) { const a = checkUpce(six).upca; expect(checkUpce(upcaToUpce(a)!).upca, six).toBe(a); }
    expect(upcaToUpce('036000291452')).toBeNull();
  });
  it('computes Code 39, Code 93 and MSI checks', async () => {
    expect(code39Check('CODE39')).toBe('W'); // the Mod 43 example from the Code 39 specification: values sum to 118, 118 mod 43 = 32
    expect(code93Checks('TEST93').text).toBe('+ 6'); // the worked example in the Code 93 literature
    expect(luhnDigit('7992739871')).toBe(3); expect(luhnDigit('1234567')).toBe(4);
    expect(msiChecks('1234567', 'MSI10')).toBe('4'); expect(msiChecks('1234567', 'MSI1010')).toBe('41');
    expect(msiMod11('943457842')).toBe(3); expect(msiChecks('943457842', 'MSI11')).toBe('3'); expect(msiChecks('943457842', 'MSI1110')).toBe(`3${luhnDigit('9434578423')}`);
  });
  it('agrees with the drawing library on every check it adds', async () => {
    const JsBarcode = (await import('jsbarcode')).default;
    const drawn = (value: string, options: Record<string, unknown>) => { const data: any = {}; JsBarcode(data, value, options); return data.encodings.map((e: any) => e.data).join(''); };
    for (const body of ['1234567', '80523', '943457842', '0000', '99999999']) {
      for (const scheme of ['MSI10', 'MSI1010', 'MSI11', 'MSI1110'] as const) {
        let check: string; try { check = msiChecks(body, scheme); } catch { continue; }
        expect(drawn(body, { format: scheme }), `${scheme} ${body}`).toBe(drawn(body + check, { format: 'MSI' }));
      }
    }
    for (const v of ['CODE39', 'ABC-123', 'HELLO WORLD', '$/+%.']) expect(drawn(v, { format: 'CODE39', mod43: true }), v).toBe(drawn(v + code39Check(v), { format: 'CODE39' }));
    expect(drawn(checkUpce('123456').code, { format: 'UPCE' })).toBe(drawn('123456', { format: 'UPCE' }));
  });
  it('plans each format: adds or verifies checks and explains mistakes', async () => {
    expect(planBarcode('123456', 'UPCE')).toMatchObject({ value: '01234565', format: 'UPCE' });
    expect(planBarcode('1234567890123', 'ITF14').value).toBe('12345678901231');
    expect(() => planBarcode('12345678901234', 'ITF14')).toThrow(/ITF-14 takes 13 digits/);
    expect(planBarcode('ABC-123', 'CODE39').more).toBeUndefined();
    expect(planBarcode('CODE39', 'CODE39', { mod43: true })).toMatchObject({ more: { mod43: true }, details: [{ value: 'W' }] });
    expect(planBarcode('CODE39W', 'CODE39', { mod43: true, hasCheck: true }).more).toBeUndefined();
    expect(() => planBarcode('CODE39X', 'CODE39', { mod43: true, hasCheck: true })).toThrow(/should be "W", not "X"/);
    expect(planBarcode('1234567', 'MSI10').details[0]).toMatchObject({ label: 'Check digit', value: '4' });
    expect(planBarcode('12345674', 'MSI10', { hasCheck: true })).toMatchObject({ value: '12345674', format: 'MSI' });
    expect(() => planBarcode('12345670', 'MSI10', { hasCheck: true })).toThrow(/should end in 4, not 0/);
    expect(() => planBarcode('123456741', 'MSI1010', { hasCheck: true })).not.toThrow();
    expect(planBarcode('TEST93', 'CODE93').details[0].value).toBe('+ 6');
    expect(planBarcode('12345', 'codabar').value).toBe('A12345A'); expect(planBarcode('B123-45C', 'codabar').value).toBe('B123-45C');
    expect(planBarcode('9780306406157', 'EAN13').details.map((d) => d.value)).toContain('ISBN-13 (book)');
    expect(planBarcode('036000291452', 'UPC').details.map((d) => d.label)).toEqual(['Check digit', 'As EAN-13', 'Short form (UPC-E)']);
    expect(planBarcode('042100005264', 'UPC').details[2].value).toBe('04252614');
    expect(() => planBarcode(' ', 'CODE128')).toThrow(Idle); expect(() => planBarcode('é', 'CODE128')).toThrow(/ASCII/); expect(() => planBarcode('70000', 'pharmacode')).not.toThrow(); expect(() => planBarcode('131071', 'pharmacode')).toThrow(/3 to 131070/);
    for (const f of ['UPCE', 'CODE39', 'CODE93', 'CODE128', 'ITF14', 'codabar', 'MSI', 'MSI10', 'pharmacode']) expect(FORMATS[f], f).toBeDefined();
  });
  it('reports bad input from the modes before drawing', async () => {
    await expect((async () => run('upc-barcode', { kind: 'E', value: '12345' }))()).rejects.toThrow(/6, 7 or 8 digits/);
    await expect((async () => run('upc-barcode', { kind: 'E', value: '036000291452' }))()).rejects.toThrow(/no UPC-E short form/);
    await expect((async () => run('upc-barcode', { kind: 'E', value: '' }))()).rejects.toThrow(Idle);
    await expect((async () => run('barcode-generator', { format: 'MSI11', value: '12a' }))()).rejects.toThrow(/digits only/);
    await expect((async () => run('barcode-generator', { format: 'UPCE', value: '01234560' }))()).rejects.toThrow(/check digit is wrong/);
  });
});

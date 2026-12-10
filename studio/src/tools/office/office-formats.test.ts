import { afterEach, describe, expect, it } from 'vitest';
import { CFB } from 'xlsx';
import { strToU8, zipSync } from 'fflate';
import { parseVcards, writeVcard, rowsToContacts, contactsToRows, foldLine, unfold, emptyContact, escapeText } from './_vcard';
import { parseIcs, occurrences, rowsToEvents, writeIcs, parseRepeat, parseDateTime, zonedToUtc, vtimezone, parseMinutes } from './_ics';
import { splitMbox, readMail, searchMbox, readMbox } from './_emailConvert';
import { readIwork, snappyDecompress, iwaDecompress, iwaText } from './_iwork';
import { planDurations } from './_pptxVideo';
import { docxTables } from './_sheetConvert';
import { officeEngine } from './_engineOffice';
import { readXps, xpsToPdf, pageSvg, parsePathData, parseColor, deobfuscateFont } from '~/tools/pdf/_xps';
import { perPicture, textToHtml } from '~/tools/pdf/_imageOffice';
import { asFile, filesOf, part, run, RED_PNG, bytes } from './_testkit';
import wordConvert from './word-convert';
import excelConvert from './excel-convert';
import powerpointConvert from './powerpoint-convert';
import contactsCalendar from './contacts-calendar';
import emailConvert from './email-convert';
import pdfConvert from '~/tools/pdf/convert';

const u16 = (s: string) => { const b = new Uint8Array(s.length * 2 + 2); for (let i = 0; i < s.length; i++) { b[2 * i] = s.charCodeAt(i) & 255; b[2 * i + 1] = s.charCodeAt(i) >> 8; } return b; };
const text = async (b: Blob) => new TextDecoder().decode(await bytes(b));
const realEngine = { ...officeEngine };
afterEach(() => Object.assign(officeEngine, realEngine));

// ---------------------------------------------------------------- vCard

describe('vCard', () => {
  const ada = () => ({ ...emptyContact(), fn: 'Ada Lovelace, Countess', given: 'Ada', family: 'Lovelace', org: 'Engines; Ltd', title: 'Engineer',
    emails: [{ value: 'ada@example.com', type: 'work' }], phones: [{ value: '+44 7700 900123', type: 'cell' }],
    addresses: [{ type: 'home', pobox: '', ext: '', street: '12 St James\'s Square', city: 'London', region: '', postal: 'SW1Y 4JH', country: 'UK' }],
    note: 'Line one, with a comma; and a semicolon\nLine two \\ backslash — and a long tail to force folding: ' + 'ünïcødé '.repeat(12), bday: '1815-12-10', categories: ['Friends', 'Math, Science'],
    photo: { data: RED_PNG, mime: 'image/png' } });

  for (const version of ['3.0', '4.0'] as const) {
    it(`writes ${version} that reads back, with escaping, folding and the photo`, () => {
      const card = writeVcard(ada(), version);
      for (const line of card.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
      expect(card).toContain('ORG:Engines\\; Ltd');
      expect(card).toMatch(/^NOTE:Line one\\, with a comma\\; and a semicolon\\nLine two \\\\ backslash/m);
      const [back] = parseVcards(card);
      expect(back.fn).toBe('Ada Lovelace, Countess');
      expect(back.org).toBe('Engines; Ltd');
      expect(back.note).toBe(ada().note);
      expect(back.categories).toEqual(['Friends', 'Math, Science']);
      expect(back.emails).toEqual([{ value: 'ada@example.com', type: 'work' }]);
      expect(back.phones).toEqual([{ value: '+44 7700 900123', type: 'cell' }]);
      expect(back.addresses[0]).toMatchObject({ street: '12 St James\'s Square', city: 'London', postal: 'SW1Y 4JH', country: 'UK', type: 'home' });
      expect(back.bday).toBe('1815-12-10');
      expect([...back.photo!.data!]).toEqual([...RED_PNG]);
      expect(back.photo!.mime).toBe('image/png');
    });
  }

  it('folds at 75 octets without splitting a character, and unfolds', () => {
    const long = `NOTE:${'€'.repeat(40)}`;
    const folded = foldLine(long);
    expect(folded.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(unfold(folded)).toBe(long);
    expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });

  it('reads vCard 2.1 quoted-printable, bare types and Apple labels', () => {
    const v21 = 'BEGIN:VCARD\r\nVERSION:2.1\r\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:M=C3=BCller;J=C3=BC=\r\nrgen;;;\r\nTEL;CELL;PREF:+49 151 000\r\nitem1.EMAIL:j@example.de\r\nitem1.X-ABLABEL:_$!<Other>!$_\r\nEND:VCARD\r\n';
    const [c] = parseVcards(v21);
    expect(c.family).toBe('Müller');
    expect(c.given).toBe('Jürgen');
    expect(c.fn).toBe('Jürgen Müller');
    expect(c.phones[0]).toEqual({ value: '+49 151 000', type: 'cell' });
    expect(c.emails[0].type).toBe('other');
  });

  it('reads Google and Outlook CSV columns and writes them back', () => {
    const google = [['First Name', 'Last Name', 'E-mail 1 - Label', 'E-mail 1 - Value', 'Phone 1 - Label', 'Phone 1 - Value', 'Organization Name', 'Labels'],
      ['Grace', 'Hopper', '* Work', 'grace@navy.example ::: g@home.example', 'Mobile', '+1 202 555 0101', 'Navy', 'Admirals ::: * myContacts']];
    const { contacts } = rowsToContacts(google);
    expect(contacts[0]).toMatchObject({ fn: 'Grace Hopper', org: 'Navy', categories: ['Admirals'] });
    expect(contacts[0].emails.map((e) => e.value)).toEqual(['grace@navy.example', 'g@home.example']);
    expect(contacts[0].phones[0]).toEqual({ value: '+1 202 555 0101', type: 'cell' });
    const outlook = contactsToRows(contacts, 'outlook');
    expect(outlook[0]).toContain('Mobile Phone');
    expect(outlook[1][outlook[0].indexOf('Mobile Phone')]).toBe('+1 202 555 0101');
    const back = contactsToRows(contacts, 'google');
    expect(back[1][back[0].indexOf('E-mail 1 - Value')]).toBe('grace@navy.example');
    // A mapping names columns the guesser does not know.
    const mapped = rowsToContacts([['Who', 'Cell'], ['Lin', '555']], { mapping: 'Who = fn\nCell = mobile' }).contacts[0];
    expect(mapped).toMatchObject({ fn: 'Lin', phones: [{ value: '555', type: 'cell' }] });
  });

  it('runs Sheet to vCard with a photo file and vCard to sheet', async () => {
    const csv = 'Name,Email,Mobile,Photo\n"Lovelace, Ada",ada@example.com,+44 1,ada.png\n';
    const o = await run(contactsCalendar, 'csv-to-vcf', { file: [asFile(csv, 'people.csv', 'text/csv')], photos: [asFile(RED_PNG, 'ada.png', 'image/png')] }, { version: '4.0' });
    const vcf = filesOf(o)[0];
    expect(vcf.filename).toBe('people.vcf');
    const body = await text(vcf.blob);
    expect(body).toContain('FN:Lovelace\\, Ada');
    expect(body).toContain('PHOTO:data:image/png;base64,');
    const back = await run(contactsCalendar, 'vcf-to-csv', { file: [asFile(body, 'people.vcf')] }, { layout: 'simple', format: 'csv' });
    const files = filesOf(back);
    expect(files.map((f) => f.filename)).toEqual(['people.csv', 'people-photos.zip']);
    expect(await text(files[0].blob)).toContain('"Lovelace, Ada"');
  });
});

// ---------------------------------------------------------------- iCalendar

describe('iCalendar', () => {
  const H = 3600000;
  it('expands a weekly rule in wall-clock time across a clock change', () => {
    const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART;TZID=Europe/London:20260323T093000\r\nDTEND;TZID=Europe/London:20260323T100000\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4\r\nEXDATE;TZID=Europe/London:20260325T093000\r\nSUMMARY:Stand-up\\, team\r\nBEGIN:VALARM\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
    const cal = parseIcs(ics, 'UTC');
    expect(cal.events[0].summary).toBe('Stand-up, team');
    expect(cal.events[0].alarms).toEqual([15]);
    const occ = occurrences(cal, 0, Date.UTC(2027, 0, 1));
    // Mon 23 Mar (GMT), [Wed 25 excluded], Mon 30 Mar and Wed 1 Apr (BST: one hour earlier in UTC).
    expect(occ.map((o) => new Date(o.start).toISOString())).toEqual(['2026-03-23T09:30:00.000Z', '2026-03-30T08:30:00.000Z', '2026-04-01T08:30:00.000Z']);
    expect(occ.every((o) => o.end - o.start === 0.5 * H)).toBe(true);
  });

  it('expands monthly BYDAY with an ordinal, BYSETPOS and UNTIL, and yearly rules', () => {
    const cal = parseIcs('BEGIN:VEVENT\nUID:m\nDTSTART:20260130T120000Z\nRRULE:FREQ=MONTHLY;BYDAY=-1FR;UNTIL=20260501T000000Z\nSUMMARY:Last Friday\nEND:VEVENT\nBEGIN:VEVENT\nUID:p\nDTSTART:20260101T080000Z\nRRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1;COUNT=3\nSUMMARY:First weekday\nEND:VEVENT\nBEGIN:VEVENT\nUID:y\nDTSTART;VALUE=DATE:20240229\nRRULE:FREQ=YEARLY;COUNT=2\nSUMMARY:Leap\nEND:VEVENT');
    const by = (s: string) => occurrences(cal, 0, Date.UTC(2035, 0, 1)).filter((o) => o.event.summary === s).map((o) => new Date(o.start).toISOString().slice(0, 10));
    expect(by('Last Friday')).toEqual(['2026-01-30', '2026-02-27', '2026-03-27', '2026-04-24']);
    expect(by('First weekday')).toEqual(['2026-01-01', '2026-02-02', '2026-03-02']);
    expect(by('Leap')).toEqual(['2024-02-29', '2028-02-29']);
  });

  it('resolves Windows zone names and the file\'s own VTIMEZONE, and moved instances', () => {
    const ics = 'BEGIN:VTIMEZONE\nTZID:Custom Zone\nBEGIN:STANDARD\nDTSTART:19700101T000000\nTZOFFSETFROM:+0530\nTZOFFSETTO:+0530\nEND:STANDARD\nEND:VTIMEZONE\nBEGIN:VEVENT\nUID:w\nDTSTART;TZID=Eastern Standard Time:20260701T090000\nDURATION:PT1H\nSUMMARY:NY\nEND:VEVENT\nBEGIN:VEVENT\nUID:c\nDTSTART;TZID=Custom Zone:20260701T090000\nSUMMARY:Custom\nEND:VEVENT\nBEGIN:VEVENT\nUID:r\nDTSTART:20260105T100000Z\nRRULE:FREQ=DAILY;COUNT=3\nSUMMARY:Daily\nEND:VEVENT\nBEGIN:VEVENT\nUID:r\nRECURRENCE-ID:20260106T100000Z\nDTSTART:20260106T150000Z\nSUMMARY:Daily (moved)\nEND:VEVENT';
    const cal = parseIcs(ics, 'UTC');
    const occ = occurrences(cal, 0, Date.UTC(2030, 0, 1));
    const at = (s: string) => occ.filter((o) => o.event.summary === s).map((o) => new Date(o.start).toISOString());
    expect(at('NY')).toEqual(['2026-07-01T13:00:00.000Z']);
    expect(at('Custom')).toEqual(['2026-07-01T03:30:00.000Z']);
    expect(at('Daily')).toEqual(['2026-01-05T10:00:00.000Z', '2026-01-07T10:00:00.000Z']);
    expect(at('Daily (moved)')).toEqual(['2026-01-06T15:00:00.000Z']);
    expect(cal.zones.approx.has('Custom Zone')).toBe(true);
  });

  it('reads sheet cells: dates, times, repeats and reminders', () => {
    expect(parseDateTime('03/04/2026 2:30 PM')!.local).toMatchObject({ y: 2026, mo: 3, d: 4, h: 14, mi: 30 });
    expect(parseDateTime('03/04/2026', true)!.local).toMatchObject({ mo: 4, d: 3 });
    expect(parseDateTime('1 March 2026')!.local).toMatchObject({ y: 2026, mo: 3, d: 1 });
    expect(parseDateTime(46023.375)!).toMatchObject({ local: { y: 2026, mo: 1, d: 1, h: 9, mi: 0 }, hasTime: true });
    expect(parseRepeat('every 2 weeks on Mon and Thu')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH');
    expect(parseRepeat('weekdays', { y: 2026, mo: 3, d: 31, h: 0, mi: 0, s: 0 })).toBe('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20260331T235959Z');
    expect(() => parseRepeat('sometimes')).toThrow(/not a repeat/);
    expect(parseMinutes('1 day')).toBe(1440);
    expect(parseMinutes('1h 30m')).toBe(90);
  });

  it('writes a calendar from rows that reads back, with a VTIMEZONE, RRULE and VALARM', () => {
    const { events, problems } = rowsToEvents([['Title', 'Start', 'End time', 'Repeat', 'Repeat count', 'Reminder', 'Location'],
      ['Stand-up', '2026-03-23 09:30', '09:45', 'weekly', '3', '10', 'Room 4, floor 2'], ['Holiday', '2026-04-03', '', '', '', '', ''], ['Broken', 'not a date', '', '', '', '', '']], { tz: 'Europe/London', duration: 60, reminder: null, dayFirst: false });
    expect(problems).toEqual([{ row: 4, reason: 'the start "not a date" is not a date' }]);
    const ics = writeIcs(events, { name: 'Team', now: Date.UTC(2026, 0, 1) });
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:Europe/London');
    expect(ics).toContain('DTSTART;TZID=Europe/London:20260323T093000');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;COUNT=3');
    expect(ics).toContain('TRIGGER:-PT10M');
    expect(ics).toContain('LOCATION:Room 4\\, floor 2');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260403\r\nDTEND;VALUE=DATE:20260404');
    const cal = parseIcs(ics, 'UTC');
    const occ = occurrences(cal, 0, Date.UTC(2027, 0, 1));
    expect(occ.filter((o) => o.event.summary === 'Stand-up').map((o) => new Date(o.start).toISOString())).toEqual(['2026-03-23T09:30:00.000Z', '2026-03-30T08:30:00.000Z', '2026-04-06T08:30:00.000Z']);
    expect(occ.find((o) => o.event.summary === 'Holiday')!.event.allDay).toBe(true);
  });

  it('works out zone transitions from the browser\'s data', () => {
    expect(new Date(zonedToUtc({ y: 2026, mo: 7, d: 1, h: 12, mi: 0, s: 0 }, 'America/New_York')).toISOString()).toBe('2026-07-01T16:00:00.000Z');
    const tz = vtimezone('Europe/Paris', 2026, 2026).join('\n');
    expect(tz).toContain('BEGIN:DAYLIGHT\nDTSTART:20260329T020000\nTZOFFSETFROM:+0100\nTZOFFSETTO:+0200');
    expect(tz).toContain('BEGIN:STANDARD\nDTSTART:20261025T030000\nTZOFFSETFROM:+0200\nTZOFFSETTO:+0100');
  });

  it('runs Sheet to calendar and Calendar to agenda', async () => {
    const o = await run(contactsCalendar, 'excel-to-ics', {}, { tz: 'Asia/Tokyo' }, { src: 'Title,Date,Time\nLaunch,2026-05-01,10:00\n' });
    const ics = await text(filesOf(o)[0].blob);
    expect(ics).toContain('DTSTART;TZID=Asia/Tokyo:20260501T100000');
    const agenda = await run(contactsCalendar, 'ics-to-csv', { file: [asFile(ics, 'launch.ics')] }, { format: 'csv', tz: 'UTC' });
    const t = part(agenda, 'table');
    expect(t.rows[0].slice(0, 6)).toEqual(['2026-05-01', '01:00', '2026-05-01', '02:00', '', 'Launch']);
    expect(filesOf(agenda)[0].filename).toBe('launch.csv');
  });
});

// ---------------------------------------------------------------- email

const EML = 'From: Ada <ada@example.com>\r\nTo: sam@example.org\r\nSubject: =?UTF-8?B?UmVwb3J0IOKAkyBRMQ==?=\r\nDate: Tue, 3 Feb 2026 10:00:00 +0000\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="b1"\r\n\r\n--b1\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<html><body><p>Hello <b>Sam</b></p><script>alert(1)</script><img src="https://tracker.example/x.gif"></body></html>\r\n--b1\r\nContent-Type: text/csv; name="q1.csv"\r\nContent-Disposition: attachment; filename="q1.csv"\r\n\r\nq,n\r\n1,2\r\n--b1--\r\n';

describe('email', () => {
  it('splits an MBOX and restores escaped From lines', () => {
    const mbox = 'From ada@example.com Tue Feb  3 10:00:00 2026\nSubject: one\n\nHello\n>From the start\n>>From deeper\n\nFrom sam@example.org Wed Feb  4 10:00:00 2026\nSubject: two\n\nBye\n';
    const parts = splitMbox(mbox);
    expect(parts.length).toBe(2);
    expect(parts[0].envelope).toBe('ada@example.com Tue Feb  3 10:00:00 2026');
    expect(parts[0].raw).toBe('Subject: one\n\nHello\nFrom the start\n>From deeper\n');
    expect(parts[1].raw).toBe('Subject: two\n\nBye');
  });

  it('lists, searches, opens and exports a mailbox', async () => {
    const mbox = `From a@x Tue Feb  3 10:00:00 2026\n${EML.replace(/\r\n/g, '\n')}\nFrom b@x Wed Feb  4 10:00:00 2026\nFrom: Bob <bob@example.net>\nSubject: Lunch\nDate: Wed, 4 Feb 2026 12:00:00 +0000\n\nPizza?\n`;
    const list = await readMbox(strToU8(mbox));
    expect(list.map((e) => e.subject)).toEqual(['Report – Q1', 'Lunch']);
    expect(searchMbox(list, 'pizza bob').map((e) => e.n)).toEqual([2]);
    const o = await run(emailConvert, 'mbox-viewer', { file: [asFile(mbox, 'inbox.mbox')] }, { search: 'q1', open: 1, export: 'eml' });
    expect(part(o, 'table').rows.map((r) => r[0])).toEqual([1]);
    const names = filesOf(o).map((f) => f.filename);
    expect(names).toContain('inbox-eml.zip');
    expect(names).toContain('q1.csv');
    const page = o.kind === 'multi' ? o.parts.find((p) => p.title === 'Message 1')!.output : null;
    expect(page?.kind === 'html' && page.html).toContain('<b>Sam</b>');
    expect(page?.kind === 'html' && page.html).not.toContain('<script');
    expect(page?.kind === 'html' && page.html).not.toContain('tracker.example');
  });

  it('saves an .eml as HTML with its attachments in a ZIP', async () => {
    const o = await run(emailConvert, 'email-to-pdf', { file: [asFile(EML, 'report.eml')] }, { to: 'html' });
    const files = filesOf(o);
    expect(files.map((f) => f.filename)).toEqual(['report.html', 'report-attachments.zip']);
    const html = await text(files[0].blob);
    expect(html).toContain('<h1>Report – Q1</h1>');
    expect(html).toContain('q1.csv');
  });

  it('reads an Outlook .msg whose body is only compressed RTF', async () => {
    const cfb = CFB.utils.cfb_new();
    const add = (p: string, d: Uint8Array) => CFB.utils.cfb_add(cfb, p, d);
    add('/__substg1.0_0037001F', u16('Board pack'));
    add('/__substg1.0_0C1A001F', u16('Ada Lovelace'));
    add('/__substg1.0_5D01001F', u16('ada@example.com'));
    const rtf = strToU8('{\\rtf1\\ansi\\fromhtml1 {\\*\\htmltag64 <p>}Agenda {\\*\\htmltag84 <b>}attached{\\*\\htmltag92 </b>}{\\*\\htmltag72 </p>}}');
    const stream = new Uint8Array(16 + rtf.length);
    const dv = new DataView(stream.buffer);
    dv.setUint32(0, rtf.length + 12, true); dv.setUint32(4, rtf.length, true); dv.setUint32(8, 0x414c454d, true);
    stream.set(rtf, 16);
    add('/__substg1.0_10090102', stream);
    const bytesMsg = new Uint8Array(CFB.write(cfb, { type: 'array' }) as ArrayBuffer);
    const m = await readMail(bytesMsg);
    expect(m.kind).toBe('msg');
    expect(m.rtfBody).toBe(true);
    expect(m.html).toContain('<b>attached</b>');
    const o = await run(emailConvert, 'email-to-pdf', { file: [asFile(bytesMsg, 'pack.msg')] }, { to: 'html' });
    expect(await text(filesOf(o)[0].blob)).toContain('Agenda <b>attached</b>');
  });
});

// ---------------------------------------------------------------- iWork

describe('iWork', () => {
  const vint = (n: number) => { const o: number[] = []; while (n > 127) { o.push((n & 127) | 128); n = Math.floor(n / 128); } o.push(n); return o; };
  const fieldBytes = (no: number, b: number[] | Uint8Array) => [...vint(no * 8 + 2), ...vint(b.length), ...b];
  const fieldVarint = (no: number, v: number) => [...vint(no * 8), ...vint(v)];
  const snappy = (raw: number[]) => { const out = [...vint(raw.length)]; for (let i = 0; i < raw.length; i += 60) { const c = raw.slice(i, i + 60); out.push((c.length - 1) << 2, ...c); } return out; };
  const iwa = (texts: string[]) => {
    const stream: number[] = [];
    texts.forEach((t, i) => {
      const payload = fieldBytes(3, strToU8(t));
      const info = [...fieldVarint(1, i + 1), ...fieldBytes(2, [...fieldVarint(1, 2001), ...fieldVarint(3, payload.length)])];
      stream.push(...vint(info.length), ...info, ...payload);
    });
    const block = snappy(stream);
    return Uint8Array.from([0, block.length & 255, (block.length >> 8) & 255, block.length >> 16, ...block]);
  };

  it('decompresses Snappy copies and reads text from IWA archives', () => {
    // "abcabcabc": literal "abc", then a copy of 6 bytes from 3 back.
    expect(new TextDecoder().decode(snappyDecompress(Uint8Array.from([9, 2 << 2, 97, 98, 99, ((6 - 4) << 2) | 1, 3])))).toBe('abcabcabc');
    expect(iwaText(iwaDecompress(iwa(['Hello from Pages', 'Second paragraph'])))).toEqual(['Hello from Pages', 'Second paragraph']);
  });

  it('takes the preview PDF and text from a Pages file, and says when only a picture exists', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.create(); pdf.addPage([200, 200]); pdf.addPage([200, 200]);
    const pdfBytes = await pdf.save();
    const pages = zipSync({ 'Index/Document.iwa': iwa(['Quarterly letter']), 'QuickLook/Preview.pdf': pdfBytes, 'preview.jpg': RED_PNG });
    const r = await readIwork(pages);
    expect(r.format).toBe('iwa');
    expect(r.text).toBe('Quarterly letter');
    expect(r.pdf!.length).toBe(pdfBytes.length);

    officeEngine.state = async () => ({ up: false, libreoffice: false });
    const o = await run(pdfConvert, 'iwork-to-pdf', { file: [asFile(pages, 'letter.pages')] }, { to: 'pdf' });
    const out = filesOf(o)[0];
    expect(out.filename).toBe('letter.pdf');
    expect((await PDFDocument.load(await bytes(out.blob))).getPageCount()).toBe(2);
    const t = await run(pdfConvert, 'iwork-to-pdf', { file: [asFile(pages, 'letter.pages')] }, { to: 'text' });
    expect(part(t, 'code').value).toBe('Quarterly letter');

    const keynote = zipSync({ 'Index/Document.iwa': iwa(['Slide one']), 'QuickLook/Thumbnail.png': RED_PNG });
    const k = await run(pdfConvert, 'iwork-to-pdf', { file: [asFile(keynote, 'talk.key')] }, { to: 'pdf' });
    expect((await PDFDocument.load(await bytes(filesOf(k)[0].blob))).getPageCount()).toBe(1);
    expect(part(k, 'kv').rows.find((x) => x.label === 'Made from')!.value).toMatch(/Only the preview picture/);
  });

  it('uses LibreOffice on the engine when it is there', async () => {
    const sent: string[] = [];
    officeEngine.state = async () => ({ up: true, libreoffice: true });
    officeEngine.convert = async (_ctx, f, to) => { sent.push(`${f.name}>${to}`); return new Blob(['%PDF-1.7 fake'], { type: 'application/pdf' }); };
    const o = await run(pdfConvert, 'iwork-to-pdf', { file: [asFile(zipSync({ 'a.txt': strToU8('x') }), 'sheet.numbers')] }, { to: 'pdf' });
    expect(sent).toEqual(['sheet.numbers>pdf']);
    expect(filesOf(o)[0].filename).toBe('sheet.pdf');
  });
});

// ---------------------------------------------------------------- XPS

describe('XPS', () => {
  const NS = 'xmlns="http://schemas.microsoft.com/xps/2005/06"';
  const xps = () => zipSync({
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.microsoft.com/xps/2005/06/fixedrepresentation" Target="/FixedDocSeq.fdseq"/></Relationships>'),
    'FixedDocSeq.fdseq': strToU8(`<FixedDocumentSequence ${NS}><DocumentReference Source="/Documents/1/FixedDoc.fdoc"/></FixedDocumentSequence>`),
    'Documents/1/FixedDoc.fdoc': strToU8(`<FixedDocument ${NS}><PageContent Source="Pages/1.fpage"/><PageContent Source="Pages/2.fpage"/></FixedDocument>`),
    'Documents/1/Pages/1.fpage': strToU8(`<FixedPage ${NS} Width="816" Height="1056"><Path Data="M 10,10 L 110,10 110,60 10,60 Z" Fill="#FFFF0000" Stroke="#FF000000" StrokeThickness="2"/><Glyphs OriginX="20" OriginY="100" FontRenderingEmSize="16" FontUri="/Resources/missing.odttf" UnicodeString="Hello &amp; XPS" Fill="#80000080"/><Canvas RenderTransform="1,0,0,1,50,50" Opacity="0.5"><Path Data="F1 M0,0 A 20,20 0 1 1 40,0 Z" Fill="sc#1,0,0.5,0"/></Canvas><Path Data="M0,0 H 50 V 50 Z"><Path.Fill><LinearGradientBrush><LinearGradientBrush.GradientStops><GradientStop Color="#FF0000FF" Offset="0"/><GradientStop Color="#FF00FF00" Offset="1"/></LinearGradientBrush.GradientStops></LinearGradientBrush></Path.Fill></Path></FixedPage>`),
    'Documents/1/Pages/2.fpage': strToU8(`<FixedPage ${NS} Width="400" Height="300"><Path Data="M0,0 L 400,0 400,300 0,300 Z"><Path.Fill><ImageBrush ImageSource="/Resources/pic.png" Viewbox="0,0,1,1" ViewboxUnits="Absolute" Viewport="0,0,400,300" ViewportUnits="Absolute"/></Path.Fill></Path></FixedPage>`),
    'Resources/pic.png': RED_PNG,
  });

  it('parses geometry and colours', () => {
    expect(parsePathData('F0 M 0,0 l 10,0 v 10 h -10 z').segs).toEqual([['M', 0, 0], ['L', 10, 0], ['L', 10, 10], ['L', 0, 10], ['Z']]);
    expect(parsePathData('F1 M0,0 L1,1').evenOdd).toBe(false);
    expect(parseColor('#80FF0000')).toEqual({ a: 128 / 255, r: 255, g: 0, b: 0 });
    expect(parseColor('#00FF00')).toEqual({ a: 1, r: 0, g: 255, b: 0 });
    const font = new Uint8Array(40).fill(0);
    const plain = deobfuscateFont(deobfuscateFont(font, '/Resources/0123ABCD-4567-89EF-0123-456789ABCDEF.odttf'), 'x/0123ABCD-4567-89EF-0123-456789ABCDEF.odttf');
    expect([...plain]).toEqual([...font]);
  });

  it('reads pages and writes a vector PDF, SVG and the mode result', async () => {
    const doc = await readXps(xps());
    expect(doc.pages.map((p) => [p.width, p.height])).toEqual([[816, 1056], [400, 300]]);
    expect(doc.pages[0].ops.map((o) => o.kind)).toEqual(['path', 'text', 'path', 'path']);
    expect(doc.skipped.gradients).toBe(1);
    expect(doc.pages[1].ops[0].kind).toBe('image');
    const svg = await pageSvg(doc, doc.pages[0]);
    expect(svg).toContain('Hello &amp; XPS');
    expect(svg).toContain('fill="rgb(255,0,0)"');
    const { bytes: pdfBytes, fontsReplaced } = await xpsToPdf(doc);
    expect(fontsReplaced).toBe(1);
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.load(pdfBytes);
    expect(pdf.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([[612, 792], [300, 225]]);
    const o = await run(pdfConvert, 'xps-to-pdf', { file: [asFile(xps(), 'scan.oxps')] }, { to: 'svg' });
    expect(filesOf(o).map((f) => f.filename)).toEqual(['scan-page-1.svg', 'scan-page-2.svg']);
  });
});

// ---------------------------------------------------------------- engine conversions (mocked), spreadsheets, Word tables

describe('LibreOffice conversions', () => {
  it('converts .doc with the engine and says what is missing without it', async () => {
    officeEngine.state = async () => ({ up: false, libreoffice: false });
    await expect(run(wordConvert, 'document-convert', { file: [asFile('x', 'old.doc')] }, { to: 'docx' })).rejects.toThrow(/needs LibreOffice on the Devvy engine.*is not running/);
    officeEngine.state = async () => ({ up: true, libreoffice: true });
    officeEngine.convert = async (_c, f, to) => new Blob([`${f.name}->${to}`]);
    const o = await run(wordConvert, 'document-convert', { file: [asFile('x', 'old.doc')] }, { to: 'docx' });
    expect(filesOf(o)[0].filename).toBe('old.docx');
    expect(await text(filesOf(o)[0].blob)).toBe('old.doc->docx');
    const v = await run(pdfConvert, 'visio-to-pdf', { file: [asFile('x', 'plan.vsdx')] }, { to: 'svg' });
    expect(filesOf(v)[0].filename).toBe('plan.svg');
    const p = await run(powerpointConvert, 'presentation-convert', { file: [asFile('x', 'deck.odp')] }, { to: 'pptx' });
    expect(await text(filesOf(p)[0].blob)).toBe('deck.odp->pptx');
  });

  it('converts RTF to Markdown on this device and refuses an engine-only Publisher file offline', async () => {
    officeEngine.state = async () => ({ up: true, libreoffice: false });
    const o = await run(wordConvert, 'document-convert', { file: [asFile('{\\rtf1\\ansi {\\b Bold} and plain\\par}', 'note.rtf')] }, { to: 'markdown' });
    expect(part(o, 'code').filename).toBe('note.md');
    expect(part(o, 'code').value).toContain('**Bold** and plain');
    await expect(run(pdfConvert, 'publisher-to-pdf', { file: [asFile('x', 'flyer.pub')] }, {})).rejects.toThrow(/LibreOffice is not installed/);
  });

  it('writes ODS and XLS on this device and reads Word tables with merged cells', async () => {
    officeEngine.state = async () => ({ up: false, libreoffice: false });
    const o = await run(excelConvert, 'spreadsheet-convert', { file: [asFile('a,b\n1,2\n', 'data.csv', 'text/csv')] }, { to: 'ods' });
    const ods = filesOf(o)[0];
    expect(ods.filename).toBe('data.ods');
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await bytes(ods.blob), { type: 'array' });
    expect(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 })).toEqual([['a', 'b'], [1, 2]]);

    const { htmlToDocx } = await import('./_wordBuild');
    const docx = await htmlToDocx('<p>Before</p><table><tr><th colspan="2">Region</th></tr><tr><td>North</td><td>12</td></tr></table>');
    const tables = await docxTables(docx.blob);
    expect(tables.length).toBe(1);
    expect(tables[0].rows).toEqual([['Region', ''], ['North', '12']]);
    expect(tables[0].merges).toEqual([{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }]);
  });
});

describe('slides to video and pictures to Word', () => {
  it('plans slide times from the deck, a fixed time or a list', () => {
    const t = [{ index: 0, hidden: false, seconds: 3 }, { index: 1, hidden: false, seconds: null }, { index: 2, hidden: false, seconds: 0.5 }];
    expect(planDurations(t, { timing: 'deck', seconds: 5 })).toEqual([3, 5, 0.5]);
    expect(planDurations(t, { timing: 'fixed', seconds: 2 })).toEqual([2, 2, 2]);
    expect(planDurations(t, { timing: 'list', seconds: 5, list: '4, 6' })).toEqual([4, 6, 6]);
  });
  it('splits OCR text per picture and keeps paragraphs', () => {
    expect(perPicture('--- a.png ---\nOne\n\n--- b.png ---\nTwo', ['a.png', 'b.png'])).toEqual([{ name: 'a.png', text: 'One' }, { name: 'b.png', text: 'Two' }]);
    expect(textToHtml('A & B\nline\n\nNext')).toBe('<p>A &amp; B<br>line</p>\n<p>Next</p>');
  });
});

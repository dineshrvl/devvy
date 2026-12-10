/**
 * Contacts & Calendar's runs: a sheet to vCards and back (Google and Outlook layouts, photos), a sheet to an .ics
 * calendar, and an .ics calendar to an agenda (CSV, Excel or PDF). Everything runs on this device. Loaded on first run.
 */
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { toCsv } from '~/lib/util';
import type { Contact } from './_vcard';

type Part = { title: string; output: Output };
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** The rows of the first sheet of a file, or of pasted CSV text. Dates in workbooks come as Excel serial numbers. */
async function sheetRows(ctx: RunContext, fileId = 'file'): Promise<{ rows: unknown[][]; name: string }> {
  const f = ctx.files[fileId]?.[0];
  const E = await import('./_excel');
  const X = await E.loadXlsx();
  if (f) {
    const wb = await E.readBook(X, f, { detect: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return { rows: X.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: '' }), name: f.name };
  }
  const src = String(ctx.input.src ?? '').trim();
  if (!src) throw new Idle('Choose a CSV or Excel file, or paste CSV');
  return { rows: (await E.parseDelimited(src)).rows, name: 'pasted.csv' };
}

const base = (name: string) => name.replace(/\.[^.]+$/, '') || 'contacts';
const safe = (s: string) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim().slice(0, 60) || 'contact';

// ---------------------------------------------------------------- sheet to vCard

export async function runSheetToVcf(ctx: RunContext): Promise<Output> {
  const V = await import('./_vcard');
  const { rows, name } = await sheetRows(ctx);
  const photos = new Map<string, { data: Uint8Array; mime: string }>();
  for (const p of ctx.files.photos ?? []) photos.set(p.name.toLowerCase(), { data: new Uint8Array(await p.arrayBuffer()), mime: p.type || 'image/jpeg' });
  const text = rows.map((r) => r.map((v) => (typeof v === 'number' ? String(v) : String(v ?? ''))));
  const { contacts, fields } = V.rowsToContacts(text, { mapping: String(ctx.opt.mapping ?? ''), photos });
  if (!contacts.length) throw new Error('No contacts were found. The first row must name the columns (for example Name, Email, Phone); use Column mapping for other names.');
  const version = ctx.opt.version === '4.0' ? '4.0' : '3.0';
  const files: { blob: Blob; filename: string }[] = [];
  if (ctx.opt.split) {
    const { zipFiles } = await import('./_ooxml');
    const each = contacts.map((c) => ({ blob: new Blob([V.writeVcard(c, version)], { type: 'text/vcard' }), filename: `${safe(c.fn)}.vcf` }));
    files.push({ blob: await zipFiles(each), filename: `${base(name)}-vcards.zip` });
  } else files.push({ blob: new Blob([contacts.map((c) => V.writeVcard(c, version)).join('')], { type: 'text/vcard' }), filename: `${base(name)}.vcf` });
  const headers = (rows[0] ?? []).map(String);
  const usedPhotos = contacts.filter((c) => c.photo?.data).length;
  return { kind: 'multi', parts: [
    { title: 'Files', output: { kind: 'files', files } },
    { title: `Contacts (${contacts.length})`, output: { kind: 'table', columns: ['Name', 'Company', 'Email', 'Phone', 'Photo'], rows: contacts.map((c) => [c.fn, c.org, c.emails.map((e) => e.value).join(', '), c.phones.map((p) => p.value).join(', '), c.photo ? (c.photo.data ? 'Yes' : 'Web address') : '']) } },
    { title: 'Columns', output: { kind: 'table', columns: ['Column', 'Read as'], rows: headers.map((h, i) => [h, /^(e-?mail|phone|website|address)\s*\d+\s*-/i.test(h) ? 'Google numbered field' : fields[i] === 'skip' ? 'Not used' : fields[i]]) } },
    { title: 'Notes', output: { kind: 'kv', rows: [
      { label: 'Contacts', value: String(contacts.length) }, { label: 'vCard version', value: version === '4.0' ? '4.0 (RFC 6350)' : '3.0 (RFC 2426): the widest support, including Outlook and older phones' },
      { label: 'Photos', value: usedPhotos ? `${usedPhotos} embedded` : 'None', hint: 'A photo column may hold a data: URL, a web address, or the file name of a picture added under Photos.' },
      { label: 'Made on', value: 'This device: nothing was uploaded.' },
    ] } },
  ] };
}

// ---------------------------------------------------------------- vCard to sheet

export async function runVcfToSheet(ctx: RunContext): Promise<Output> {
  const files = ctx.files.file ?? [];
  if (!files.length) {
    if (!String(ctx.input.src ?? '').trim()) throw new Idle('Choose a .vcf file');
  }
  const V = await import('./_vcard');
  const E = await import('./_excel');
  const texts = files.length ? await Promise.all(files.map(async (f) => E.decodeText(new Uint8Array(await f.arrayBuffer())))) : [String(ctx.input.src)];
  const contacts: Contact[] = texts.flatMap((t) => V.parseVcards(t));
  if (!contacts.length) throw new Error('No contacts were found: a vCard starts with BEGIN:VCARD.');
  const layout = (['google', 'outlook'].includes(String(ctx.opt.layout)) ? ctx.opt.layout : 'simple') as 'simple' | 'google' | 'outlook';
  const withPhotos = contacts.filter((c) => c.photo?.data?.length);
  const photoName = (c: Contact, i: number) => (c.photo?.data?.length ? `${String(i + 1).padStart(3, '0')}-${safe(c.fn)}.${/png/.test(c.photo.mime ?? '') ? 'png' : 'jpg'}` : '');
  const rows = V.contactsToRows(contacts, layout, photoName);
  const name = files.length === 1 ? base(files[0].name) : 'contacts';
  const out: { blob: Blob; filename: string }[] = [];
  if (ctx.opt.format === 'xlsx') {
    const X = await E.loadXlsx();
    const wb = X.utils.book_new();
    const ws = X.utils.aoa_to_sheet(rows);
    E.autoWidths(X, ws);
    X.utils.book_append_sheet(wb, ws, 'Contacts');
    out.push({ blob: new Blob([X.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer], { type: XLSX_MIME }), filename: `${name}.xlsx` });
  } else {
    // Outlook expects Windows line ends and reads UTF-8 only with the byte-order mark.
    out.push({ blob: new Blob(['﻿' + toCsv(rows[0], rows.slice(1)).replace(/\n/g, '\r\n')], { type: 'text/csv' }), filename: `${name}${layout === 'simple' ? '' : `-${layout}`}.csv` });
  }
  if (withPhotos.length && ctx.opt.photos !== false) {
    const { zipFiles } = await import('./_ooxml');
    out.push({ blob: await zipFiles(contacts.map((c, i) => ({ c, n: photoName(c, i) })).filter((x) => x.n).map(({ c, n }) => ({ blob: new Blob([c.photo!.data! as BlobPart], { type: c.photo!.mime }), filename: n }))), filename: `${name}-photos.zip` });
  }
  return { kind: 'multi', parts: [
    { title: 'Files', output: { kind: 'files', files: out } },
    { title: `Contacts (${contacts.length})`, output: { kind: 'table', columns: rows[0], rows: rows.slice(1) } },
    { title: 'Notes', output: { kind: 'kv', rows: [
      { label: 'Contacts', value: String(contacts.length) },
      { label: 'Layout', value: layout === 'google' ? 'Google Contacts CSV: import at contacts.google.com > Import' : layout === 'outlook' ? 'Outlook CSV: File > Open & Export > Import/Export > Comma Separated Values' : 'Simple columns for any spreadsheet' },
      { label: 'Photos', value: withPhotos.length ? (ctx.opt.photos !== false ? `${withPhotos.length}, in the photos ZIP (named in the Photo column)` : `${withPhotos.length} left out`) : 'None' },
      { label: 'Made on', value: 'This device: nothing was uploaded.' },
    ] } },
  ] };
}

// ---------------------------------------------------------------- sheet to .ics

export async function runSheetToIcs(ctx: RunContext): Promise<Output> {
  const I = await import('./_ics');
  const { rows, name } = await sheetRows(ctx);
  const tzOpt = String(ctx.opt.tz ?? '').trim();
  const tz = tzOpt ? (I.validZone(tzOpt) ? tzOpt : I.WINDOWS_TZ[tzOpt.toLowerCase()] ?? '') : deviceZone();
  if (!tz) throw new Error(`"${tzOpt}" is not a time zone this browser knows. Use a name such as Europe/London, America/New_York or Asia/Tokyo, or leave it empty for this device's zone.`);
  const reminder = ctx.opt.reminder === '' || ctx.opt.reminder === 'none' || ctx.opt.reminder === undefined ? null : Number(ctx.opt.reminder);
  const { events, problems, fields } = I.rowsToEvents(rows, { tz, duration: Number(ctx.opt.duration) || 60, reminder, dayFirst: ctx.opt.dates === 'dmy' });
  if (!events.length) throw new Error(problems.length ? `No row could be read. Row ${problems[0].row}: ${problems[0].reason}.` : 'The sheet has no events under its header row.');
  const calName = String(ctx.opt.name ?? '').trim() || base(name);
  const ics = I.writeIcs(events, { name: calName, tz });
  const fmt = (e: (typeof events)[number]) => `${e.start.y}-${String(e.start.mo).padStart(2, '0')}-${String(e.start.d).padStart(2, '0')}${e.allDay ? '' : ` ${String(e.start.h).padStart(2, '0')}:${String(e.start.mi).padStart(2, '0')}`}`;
  const parts: Part[] = [
    { title: 'Calendar', output: { kind: 'files', files: [{ blob: new Blob([ics], { type: 'text/calendar' }), filename: `${base(name)}.ics` }] } },
    { title: `Events (${events.length})`, output: { kind: 'table', columns: ['Starts', 'Title', 'Time zone', 'Repeats', 'Reminder', 'Location'], rows: events.map((e) => [fmt(e), e.summary, e.allDay ? 'All day' : e.tz, e.rrule ?? '', e.reminders?.length ? `${e.reminders[0]} min before` : '', e.location ?? '']) } },
  ];
  if (problems.length) parts.push({ title: `Skipped rows (${problems.length})`, output: { kind: 'table', columns: ['Row', 'Why'], rows: problems.map((p) => [p.row, p.reason]) } });
  parts.push({ title: 'Columns', output: { kind: 'table', columns: ['Column', 'Read as'], rows: (rows[0] ?? []).map((h, i) => [String(h), fields[i] === 'skip' ? 'Not used' : fields[i]]) } });
  parts.push({ title: 'Notes', output: { kind: 'kv', rows: [
    { label: 'Events', value: String(events.length) }, { label: 'Time zone', value: tz, hint: 'Each event keeps its clock time in this zone (or the zone in its own Time zone column), across daylight-saving changes. The file carries the zone\'s rules.' },
    { label: 'Import', value: 'Google Calendar: Settings > Import & export. Outlook: File > Open & Export > Import. Apple Calendar: File > Import.' },
    { label: 'Made on', value: 'This device: nothing was uploaded.' },
  ] } });
  return { kind: 'multi', parts };
}

// ---------------------------------------------------------------- .ics to agenda

export async function runIcsToSheet(ctx: RunContext): Promise<Output> {
  const files = ctx.files.file ?? [];
  const I = await import('./_ics');
  const E = await import('./_excel');
  const texts = files.length ? await Promise.all(files.map(async (f) => ({ name: f.name, text: E.decodeText(new Uint8Array(await f.arrayBuffer())) }))) : String(ctx.input.src ?? '').trim() ? [{ name: 'calendar.ics', text: String(ctx.input.src) }] : [];
  if (!texts.length) throw new Idle('Choose an .ics calendar file');
  const tzOpt = String(ctx.opt.tz ?? '').trim();
  const tz = tzOpt ? (I.validZone(tzOpt) ? tzOpt : I.WINDOWS_TZ[tzOpt.toLowerCase()] ?? '') : deviceZone();
  if (!tz) throw new Error(`"${tzOpt}" is not a time zone this browser knows. Use a name such as Europe/London or America/New_York.`);
  const day = (s: unknown) => { const d = I.parseDateTime(String(s ?? ''), false); return d ? Date.UTC(d.local.y, d.local.mo - 1, d.local.d) : null; };
  const fromDay = day(ctx.opt.from), toDay = day(ctx.opt.to);
  type Row = { o: import('./_ics').Occurrence; cal: string };
  const all: Row[] = [];
  const approx = new Set<string>();
  let total = 0;
  for (const t of texts) {
    const cal = I.parseIcs(t.text, tz);
    total += cal.events.length;
    const lastFixed = Math.max(Date.now(), ...cal.events.filter((e) => !e.rrule).map((e) => e.end));
    const from = fromDay !== null ? I.zonedToUtc({ ...fromParts(fromDay), h: 0, mi: 0, s: 0 }, tz) : -8.64e15;
    const to = toDay !== null ? I.zonedToUtc({ ...fromParts(toDay), h: 23, mi: 59, s: 59 }, tz) : lastFixed + 365 * 86400000;
    for (const o of I.occurrences(cal, from, to)) all.push({ o, cal: cal.name || base(t.name) });
    cal.zones.approx.forEach((z) => approx.add(z));
  }
  if (!total) throw new Error('No events were found: an .ics calendar has BEGIN:VEVENT blocks.');
  all.sort((a, b) => a.o.start - b.o.start);
  const dFmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const tFmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const allDayDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const columns = ['Date', 'Start', 'End date', 'End', 'All day', 'Title', 'Location', 'Description', 'Organizer', 'Attendees', 'Repeats', 'Reminder', 'Calendar'];
  const rows = all.map(({ o, cal }) => {
    const e = o.event;
    const endShown = e.allDay ? o.end - 86400000 : o.end;
    return [e.allDay ? allDayDate(o.start) : dFmt.format(o.start), e.allDay ? '' : tFmt.format(o.start), e.allDay ? allDayDate(Math.max(o.start, endShown)) : dFmt.format(o.end), e.allDay ? '' : tFmt.format(o.end),
      e.allDay ? 'Yes' : '', e.summary, e.location, e.description, e.organizer, e.attendees.join('; '), o.recurring ? 'Yes' : '', e.alarms.length ? e.alarms.map((m) => `${m} min before`).join(', ') : '', cal];
  });
  const name = files.length === 1 ? base(files[0].name) : 'calendar';
  const to = String(ctx.opt.format ?? 'csv');
  const out: { blob: Blob; filename: string }[] = [];
  if (to === 'xlsx') {
    const X = await E.loadXlsx();
    const wb = X.utils.book_new();
    const ws = X.utils.aoa_to_sheet([columns, ...rows]);
    E.autoWidths(X, ws);
    X.utils.book_append_sheet(wb, ws, 'Agenda');
    out.push({ blob: new Blob([X.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer], { type: XLSX_MIME }), filename: `${name}.xlsx` });
  } else if (to === 'pdf') {
    if (rows.length > 3000) throw new Error(`${rows.length} events is too many for one PDF here (at most 3000). Set From and To to a shorter period.`);
    const { htmlToPdfFile } = await import('./_docConvert');
    const r = await htmlToPdfFile(ctx, agendaHtml(name, tz, rows), `${name}-agenda.pdf`);
    out.push({ blob: r.blob, filename: `${name}-agenda.pdf` });
  } else out.push({ blob: new Blob(['﻿' + toCsv(columns, rows).replace(/\n/g, '\r\n')], { type: 'text/csv' }), filename: `${name}.csv` });
  const notes: KvRow[] = [
    { label: 'Events in the file', value: String(total) }, { label: 'Listed', value: `${rows.length}${all.some((r) => r.o.recurring) ? ', repeating events expanded' : ''}`, hint: toDay === null ? 'Repeating events are listed up to a year after the last one-off event (or today). Set To for a different end.' : undefined },
    { label: 'Times shown in', value: tz },
    ...(approx.size ? [{ label: 'Time zones', value: `${[...approx].join(', ')}: not known to this browser, so the file's standard offset was used all year` }] : []),
    { label: 'Made on', value: 'This device: nothing was uploaded.' },
  ];
  return { kind: 'multi', parts: [
    { title: 'Files', output: { kind: 'files', files: out } },
    { title: `Agenda (${rows.length})`, output: { kind: 'table', columns, rows } },
    { title: 'Notes', output: { kind: 'kv', rows: notes } },
  ] };
}

const fromParts = (ms: number) => { const d = new Date(ms); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A printable agenda: a heading per day, then the time, title, place and notes of each event. */
export function agendaHtml(title: string, tz: string, rows: string[][]): string {
  const days = new Map<string, string[][]>();
  for (const r of rows) { if (!days.has(r[0])) days.set(r[0], []); days.get(r[0])!.push(r); }
  const long = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); };
  const body = [...days].map(([d, list]) => `<section><h2>${esc(long(d))}</h2><table>${list.map((r) => `<tr><td class="t">${r[4] ? 'All day' : `${esc(r[1])}–${esc(r[3])}`}</td><td><strong>${esc(r[5])}</strong>${r[6] ? `<div class="l">${esc(r[6])}</div>` : ''}${r[7] ? `<div class="d">${esc(r[7]).slice(0, 600).replace(/\n/g, '<br>')}</div>` : ''}</td></tr>`).join('')}</table></section>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:13px/1.45 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#111;margin:0;padding:24px}h1{font-size:22px;margin:0 0 4px}p.z{color:#666;margin:0 0 16px}h2{font-size:15px;border-bottom:1px solid #ccc;padding-bottom:3px;margin:18px 0 6px;break-after:avoid}table{border-collapse:collapse;width:100%}td{vertical-align:top;padding:4px 8px 4px 0}td.t{white-space:nowrap;width:110px;color:#333}.l{color:#555}.d{color:#444;font-size:12px}tr{break-inside:avoid}</style></head><body><h1>${esc(title)}</h1><p class="z">Times in ${esc(tz)}</p>${body}</body></html>`;
}

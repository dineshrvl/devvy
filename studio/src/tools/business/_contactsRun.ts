// Run functions of contacts.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { fmt, text } from '~/tools/_shared/files';
import { useRegion } from '~/tools/_shared/regions';
import { columnList, toCsv, type Table } from '~/tools/data/_csv';
import { parseCsvAsync } from '~/tools/data/_parse';
import { checkEmail, companyDomain, duplicateGroups, emailStatus, findColumns, hashInput, phoneLib, sha256Hex, splitName, toE164 } from './_contacts';
import { PHONE_REGIONS } from './contacts';
const phoneCountry = (opt: Record<string, any>) => {
  const other = String(opt.otherCountry ?? '').trim().toUpperCase();
  return opt.country === 'other' && /^[A-Z]{2}$/.test(other) ? other : useRegion(opt, PHONE_REGIONS, 'country');
};

type Ctx = { input: Record<string, string>; files?: Record<string, File[]>; opt: Record<string, any>; signal?: AbortSignal };
async function readTable(ctx: Ctx): Promise<Table> {
  const t = await parseCsvAsync(ctx.files?.file?.[0] ?? text(ctx as any), { signal: ctx.signal });
  if (!t.columns.length || !t.rows.length) throw new Idle();
  return t;
}
const lines = (ctx: Ctx) => text(ctx as any).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const pick = (t: Table, ref: unknown, found: number) => (String(ref ?? '').trim() ? columnList(t, String(ref))[0] : found);

export interface CleanOptions { country: string; split: boolean; domain: boolean; dedupe: 'off' | 'email' | 'phone' | 'either'; dropInvalid: boolean; columns?: { email?: string; phone?: string; name?: string } }
/** Clean a contact table. Exported for tests. */
export async function cleanContacts(t: Table, o: CleanOptions) {
  const L = await phoneLib();
  const found = findColumns(t.columns, t.rows);
  const emailCol = pick(t, o.columns?.email, found.email);
  const phoneCols = String(o.columns?.phone ?? '').trim() ? columnList(t, String(o.columns!.phone)) : found.phones;
  const nameCol = pick(t, o.columns?.name, found.name);
  const issues: (string | number)[][] = [];
  const counts = { invalidEmail: 0, typo: 0, role: 0, disposable: 0, phones: 0, badPhones: 0 };
  const added: string[] = [];
  if (emailCol >= 0) added.push('Email status');
  if (o.split && nameCol >= 0) added.push('First name', 'Middle name', 'Last name');
  if (o.domain && emailCol >= 0) added.push('Company domain');
  phoneCols.forEach((c) => added.push(`${t.columns[c]} status`));
  const columns = [...t.columns, ...added];
  const rows: string[][] = [];
  const keys: string[][] = [];
  t.rows.forEach((r, i) => {
    const row = [...r];
    const extra: string[] = [];
    const key: string[] = [];
    let drop = false;
    if (emailCol >= 0) {
      const c = checkEmail(r[emailCol] ?? '');
      row[emailCol] = c.email;
      const st = emailStatus(c);
      extra.push(st);
      if (c.email && !c.valid) { counts.invalidEmail++; drop = o.dropInvalid; }
      if (c.suggestion) counts.typo++;
      if (c.role) counts.role++;
      if (c.disposable) counts.disposable++;
      if (st && st !== 'OK') issues.push([i + 2, t.columns[emailCol], r[emailCol] ?? '', st]);
      if (c.valid && (o.dedupe === 'email' || o.dedupe === 'either')) key.push(`e:${c.email}`);
      if (o.split && nameCol >= 0) { const n = splitName(r[nameCol] ?? ''); extra.push(n.first, n.middle, n.last); }
      if (o.domain) extra.push(companyDomain(c));
    } else if (o.split && nameCol >= 0) { const n = splitName(r[nameCol] ?? ''); extra.push(n.first, n.middle, n.last); }
    for (const pc of phoneCols) {
      const p = toE164(L, r[pc] ?? '', o.country);
      if (p.input) counts.phones++;
      if (p.e164) row[pc] = p.e164;
      if (p.input && !p.valid) { counts.badPhones++; issues.push([i + 2, t.columns[pc], p.input, p.status]); }
      extra.push(p.status);
      if (p.valid && (o.dedupe === 'phone' || o.dedupe === 'either')) key.push(`p:${p.e164}`);
    }
    rows.push(drop ? [] : [...row, ...extra]);
    keys.push(drop ? [] : key);
  });
  // De-duplicate: keep the first row of each group and fill its blanks from the later rows.
  const group = o.dedupe === 'off' ? rows.map((_, i) => i) : duplicateGroups(keys);
  const kept: string[][] = [];
  const at = new Map<number, string[]>();
  let merged = 0;
  rows.forEach((r, i) => {
    if (!r.length) return;
    const g = group[i];
    const first = at.get(g);
    if (!first) { at.set(g, r); kept.push(r); return; }
    merged++;
    r.forEach((v, k) => { if (!first[k] && v) first[k] = v; });
    issues.push([i + 2, 'Duplicate', r[emailCol] || phoneCols.map((c) => r[c]).find(Boolean) || '', `Merged into row ${g + 2}`]);
  });
  return { table: { columns, rows: kept }, issues: issues.sort((a, b) => Number(a[0]) - Number(b[0])), counts, merged, dropped: rows.filter((r) => !r.length).length, emailCol, phoneCols, nameCol };
}

export async function runContactListCleaner(ctx: RunContext): Promise<Output> {
  const t = await readTable(ctx);
  const r = await cleanContacts(t, { country: phoneCountry(ctx.opt), split: ctx.opt.split !== false, domain: ctx.opt.domain !== false, dedupe: ctx.opt.dedupe ?? 'either', dropInvalid: !!ctx.opt.dropInvalid, columns: { email: ctx.opt.emailCol, phone: ctx.opt.phoneCol, name: ctx.opt.nameCol } });
  const kv: KvRow[] = [
    { label: 'Contacts after cleaning', value: fmt(r.table.rows.length, 0), hint: `${fmt(t.rows.length, 0)} rows in` },
    { label: 'Duplicates merged', value: fmt(r.merged, 0) },
    { label: 'Columns used', value: [r.emailCol >= 0 && `email: ${t.columns[r.emailCol]}`, r.phoneCols.length && `phone: ${r.phoneCols.map((c) => t.columns[c]).join(', ')}`, r.nameCol >= 0 && `name: ${t.columns[r.nameCol]}`].filter(Boolean).join('; ') || 'None found: name the columns in the options' },
    { label: 'Invalid emails', value: fmt(r.counts.invalidEmail, 0), hint: r.dropped ? `${r.dropped} rows removed` : undefined },
    { label: 'Possible email typos', value: fmt(r.counts.typo, 0) },
    { label: 'Role and disposable addresses', value: `${r.counts.role} role, ${r.counts.disposable} disposable` },
    { label: 'Phone numbers', value: `${fmt(r.counts.phones - r.counts.badPhones, 0)} valid of ${fmt(r.counts.phones, 0)}`, hint: `Default country ${phoneCountry(ctx.opt)}` },
  ];
  const parts: { title: string; output: Output }[] = [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: kv } },
    { title: 'Cleaned CSV', output: { kind: 'code', language: 'csv', value: toCsv(r.table), filename: 'contacts-clean.csv' } },
  ];
  if (r.issues.length) parts.push({ title: `Issues (${r.issues.length})`, output: { kind: 'table', columns: ['Row', 'Column', 'Value', 'Issue'], rows: r.issues, filename: 'contact-issues.csv' } });
  return { kind: 'multi', parts };
}

export async function runPhoneToE164(ctx: RunContext): Promise<Output> {
  const L = await phoneLib();
  const cc = phoneCountry(ctx.opt);
  const rows = lines(ctx).map((l) => { const p = toE164(L, l, cc); return [p.input, p.e164, p.country, p.status]; });
  return { kind: 'table', columns: ['Input', 'E.164', 'Country', 'Status'], rows, filename: 'phones-e164.csv' };
}

export function runEmailListChecker(ctx: RunContext): Output | Promise<Output> {
  const rows = lines(ctx).map((l) => { const c = checkEmail(l); return [l, c.valid ? 'Yes' : 'No', emailStatus(c), c.suggestion ?? '', c.free ? 'Free provider' : c.valid ? companyDomain(c) : '']; });
  return { kind: 'table', columns: ['Email', 'Valid syntax', 'Status', 'Suggestion', 'Company domain'], rows, filename: 'email-check.csv' };
}

export function runNameSplitter(ctx: RunContext): Output | Promise<Output> {
  return ({ kind: 'table', columns: ['Name', 'Title', 'First', 'Middle', 'Last', 'Suffix'], filename: 'names.csv',
        rows: lines(ctx).map((l) => { const n = splitName(l, ctx.opt.fixCase !== false); return [l, n.title, n.first, n.middle, n.last, n.suffix]; }) });
}

export async function runHashColumnSha256(ctx: RunContext): Promise<Output> {
  const t = await readTable(ctx);
  const cols = columnList(t, String(ctx.opt.columns ?? ''));
  if (!cols.length) throw new Idle('Enter the columns to hash');
  const kind = ctx.opt.normalise ?? 'email';
  const L = String(kind).startsWith('phone') ? await phoneLib() : undefined;
  const cc = phoneCountry(ctx.opt);
  const phone = L ? (s: string) => toE164(L, s, cc).e164 : undefined;
  const keep = !!ctx.opt.keep;
  const columns = keep ? [...t.columns, ...cols.map((c) => `${t.columns[c]}_sha256`)] : t.columns;
  let blank = 0;
  const rows = await Promise.all(t.rows.map(async (r) => {
    const hashes = await Promise.all(cols.map(async (c) => { const v = hashInput(r[c] ?? '', kind, phone); if (!v && (r[c] ?? '').trim()) blank++; return v ? sha256Hex(v) : ''; }));
    if (keep) return [...r, ...hashes];
    const out = [...r];
    cols.forEach((c, k) => { out[c] = hashes[k]; });
    return out;
  }));
  return { kind: 'multi', parts: [
    { title: 'Hashed CSV', output: { kind: 'code', language: 'csv', value: toCsv({ columns, rows }), filename: 'hashed.csv' } },
    { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Rows', value: fmt(rows.length, 0) }, { label: 'Columns hashed', value: cols.map((c) => t.columns[c]).join(', ') }, { label: 'Values left empty', value: fmt(blank, 0), hint: blank ? 'Could not be normalised (for example a phone number that is not valid)' : undefined }] } },
  ] };
}

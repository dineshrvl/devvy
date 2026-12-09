import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseCsv } from './_csv';
import { detectDateOrder, detectDecimal, isoDay, normaliseDocNumber, parseAmount, parseDay, trailingNumber } from './_values';
import { clusterValues, fingerprint, FuzzyIndex, ngramFingerprint, ratio, similarity, soundex, tokenSortKey } from './_fuzzy';
import { amountTerms, findColumn, matchSides, parseNumberList, readSide, reconcile, resolveSide, PRESETS, type ReconcileJob } from './_reconcile';
import { dedupeTable, fuzzyMatchTables } from './_listMatch';
import { doMatchJob } from './_match';
import tool from './reconcile';
import { withDefaults } from '~/core/runner';
import { findEntry, searchEntries } from '~/core/registry';
import { Idle, type Output } from '~/core/types';

const mode = (id: string) => tool.modes!.find((m) => m.id === id)!;
const sample = (id: string, input: string) => (mode(id).inputs!.find((i) => i.id === input) as { sample: string }).sample;
async function run(id: string, opt: Record<string, unknown> = {}, input?: Record<string, string>, files: Record<string, File[]> = {}) {
  const m = mode(id);
  const inp = input ?? Object.fromEntries(m.inputs!.filter((i) => i.kind === 'code').map((i) => [i.id, (i as { sample: string }).sample]));
  const out = await m.run({ input: inp, opt: { ...withDefaults(m), ...opt }, files, api: {} as any, signal: new AbortController().signal }) as Output;
  if (out.kind !== 'multi') throw new Error('expected tabs');
  return out;
}
const part = (o: Output, start: string) => { if (o.kind !== 'multi') throw new Error(); const p = o.parts.find((x) => x.title.startsWith(start)); if (!p) throw new Error(`no tab ${start}: ${o.parts.map((x) => x.title).join(', ')}`); return p.output; };
const tableRows = (o: Output, start: string) => { const t = part(o, start); if (t.kind !== 'table') throw new Error('not a table'); return t.rows.map((r) => r.map(String)); };
const kvValue = (o: Output, label: string) => { const k = part(o, 'Summary'); if (k.kind !== 'kv') throw new Error(); return k.rows.find((r) => r.label === label)?.value; };

const job = (a: string, b: string, extra: Partial<ReconcileJob> = {}, match: ReconcileJob['match'] = {}): ReconcileJob =>
  ({ a: parseCsv(a), b: parseCsv(b), preset: 'generic', sideA: {}, sideB: {}, keyMode: 'exact', match: { window: 3, ...match }, ...extra });

describe('reading amounts written around the world', () => {
  it('reads decimal points, decimal commas and every thousands separator', () => {
    expect(parseAmount('1,234.56')).toBe(1234.56);
    expect(parseAmount('1.234,56')).toBe(1234.56);
    expect(parseAmount('1 234,56')).toBe(1234.56);
    expect(parseAmount('1 234,56')).toBe(1234.56);
    expect(parseAmount("1'234.56")).toBe(1234.56);
    expect(parseAmount('1,23,456.78')).toBe(123456.78);
    expect(parseAmount('1.234.567')).toBe(1234567);
    expect(parseAmount('12,5')).toBe(12.5);
    expect(parseAmount('1,234')).toBe(1234);
    expect(parseAmount('1,234', 'comma')).toBe(1.234);
    expect(parseAmount('1.234', 'comma')).toBe(1234);
    expect(parseAmount('0.5')).toBe(0.5);
  });
  it('reads signs, brackets, DR/CR and currency signs and codes', () => {
    expect(parseAmount('(1,200.00)')).toBe(-1200);
    expect(parseAmount('1200.00-')).toBe(-1200);
    expect(parseAmount('−45.10')).toBe(-45.1);
    expect(parseAmount('-$45.10')).toBe(-45.1);
    expect(parseAmount('$-45.10')).toBe(-45.1);
    expect(parseAmount('€1.234,56')).toBe(1234.56);
    expect(parseAmount('1.234,56 €')).toBe(1234.56);
    expect(parseAmount('USD 99.90')).toBe(99.9);
    expect(parseAmount('99.90 EUR')).toBe(99.9);
    expect(parseAmount('Rs.1,200')).toBe(1200);
    expect(parseAmount('₹ 1,23,456.00')).toBe(123456);
    expect(parseAmount('£12.00 DR')).toBe(-12);
    expect(parseAmount('12.00Cr')).toBe(12);
    expect(parseAmount('CHF 1’250.50')).toBe(1250.5);
    expect(parseAmount(42.5)).toBe(42.5);
  });
  it('gives NaN for text that is not an amount', () => {
    for (const v of ['', 'n/a', 'INV-42', 'abc', '12 apples', '--']) expect(parseAmount(v), v).toBeNaN();
  });
  it('detects a decimal comma from the values that are not ambiguous', () => {
    expect(detectDecimal(['1.234,56', '12,50', '1.000'])).toBe('comma');
    expect(detectDecimal(['1,234.56', '12.50', '1,000'])).toBe('point');
    expect(detectDecimal(['1,000', '2,000'])).toBe('point');
    expect(detectDecimal(['1.000.000', '7'])).toBe('comma');
  });
});

describe('reading dates', () => {
  const iso = (v: string, o?: 'dmy' | 'mdy' | 'ymd') => isoDay(parseDay(v, o));
  it('reads ISO, day-first, month-first, month names, compact and Excel serial dates', () => {
    expect(iso('2024-03-31')).toBe('2024-03-31');
    expect(iso('2024-03-31T10:15:00Z')).toBe('2024-03-31');
    expect(iso('2024/3/5')).toBe('2024-03-05');
    expect(iso('31/03/2024')).toBe('2024-03-31');
    expect(iso('05.03.24')).toBe('2024-03-05');
    expect(iso('03/05/2024', 'mdy')).toBe('2024-03-05');
    expect(iso('03/05/2024', 'dmy')).toBe('2024-05-03');
    expect(iso('24/03/31', 'ymd')).toBe('2024-03-31');
    expect(iso('5 Mar 2024')).toBe('2024-03-05');
    expect(iso('05-Mar-24')).toBe('2024-03-05');
    expect(iso('March 5, 2024')).toBe('2024-03-05');
    expect(iso('Tue, Mar 5th 2024')).toBe('2024-03-05');
    expect(iso('5. März 2024')).toBe('2024-03-05');
    expect(iso('5 févr. 2024')).toBe('2024-02-05');
    expect(iso('20240305')).toBe('2024-03-05');
    expect(iso('45356')).toBe('2024-03-05');
    expect(isoDay(parseDay(45356))).toBe('2024-03-05');
  });
  it('refuses impossible dates', () => {
    for (const v of ['31/02/2024', '2024-13-01', 'yesterday', '', '12345']) expect(parseDay(v), v).toBeNaN();
    expect(parseDay('13/25/2024', 'mdy')).toBeNaN();
  });
  it('detects day first or month first from values above 12', () => {
    expect(detectDateOrder(['01/02/2024', '25/02/2024'])).toBe('dmy');
    expect(detectDateOrder(['01/02/2024', '02/25/2024'])).toBe('mdy');
    expect(detectDateOrder(['01/02/2024'])).toBe('dmy');
    expect(detectDateOrder(['2024-02-25'])).toBe('dmy');
  });
});

describe('document numbers', () => {
  it('drops prefixes, punctuation and leading zeros', () => {
    expect(normaliseDocNumber('INV-00042')).toBe('42');
    expect(normaliseDocNumber('Invoice No. 42')).toBe('42');
    expect(normaliseDocNumber('#0042')).toBe('42');
    expect(normaliseDocNumber('inv 42')).toBe('42');
    expect(normaliseDocNumber('Bill No: 0007/A')).toBe('7A');
    expect(normaliseDocNumber('TCS-7781')).toBe('TCS7781');
    expect(normaliseDocNumber('000')).toBe('0');
    expect(trailingNumber('RR/23-24/0451')).toBe('451');
    expect(trailingNumber('no digits')).toBe('');
  });
});

describe('fuzzy keys', () => {
  it('normalises case, accents, punctuation, word order and legal forms', () => {
    expect(tokenSortKey('Wayne Enterprises')).toBe(tokenSortKey('ENTERPRISES, wayne'));
    expect(fingerprint('Acme Inc.', { legal: true })).toBe(fingerprint('ACME, Inc', { legal: true }));
    expect(fingerprint('Société Générale S.A.', { legal: true })).toBe('generale societe');
    expect(fingerprint('Inc', { legal: true })).toBe('inc');
    expect(ngramFingerprint('Mc Donald')).toBe(ngramFingerprint('McDonald'));
    expect(soundex('Robert')).toBe('R163');
    expect(soundex('Rupert')).toBe('R163');
    expect(soundex('Tymczak')).toBe('T522');
  });
  it('scores similarity from 0 to 100', () => {
    expect(ratio('abc', 'abc')).toBe(100);
    expect(ratio('kitten', 'sitting')).toBe(57);
    expect(ratio('kitten', 'sitting', 80)).toBe(0);
    expect(similarity('Umbrella Corp', 'Umbrela Corp')).toBeGreaterThan(90);
  });
  it('finds the closest value among many through shared trigrams', () => {
    const names = Array.from({ length: 5000 }, (_, i) => tokenSortKey(`customer ${i} trading company`));
    names.push(tokenSortKey('Globex Corporation'));
    const ix = new FuzzyIndex(names);
    expect(ix.best(tokenSortKey('Globex Corporaton'), 85)?.id).toBe(5000);
    expect(ix.best(tokenSortKey('nothing like it'), 85)).toBeNull();
  });
});

describe('reconcile engine', () => {
  it('matches a bank statement with the books: dates within the window, signs lined up, deposits of several cheques suggested', async () => {
    const out = await run('bank-reconciliation');
    expect(tableRows(out, 'Matched')).toHaveLength(5);
    const sug = tableRows(out, 'Suggested');
    expect(sug[0].slice(0, 3)).toEqual(['1', 'pending', '2 lines of B add up to 1 of A']);
    expect(sug).toHaveLength(2);
    expect(tableRows(out, 'Only in Bank').map((r) => r[1])).toEqual(['-12.50']);
    expect(tableRows(out, 'Only in Books').map((r) => r[1])).toEqual(['-640.00']);
    expect(kvValue(out, 'Difference after reconciling items')).toBe('0.00');
    const accepted = await run('bank-reconciliation', { accept: 'all', openingA: '1.000,00', openingB: '1000' });
    expect(tableRows(accepted, 'Matched').filter((r) => r[0])).toHaveLength(6);
    expect(kvValue(accepted, 'Bank closing balance')).toBe('7602.40');
    const rejected = await run('bank-reconciliation', { reject: '1' });
    expect(tableRows(rejected, 'Only in Books')).toHaveLength(3);
  });

  it('pairs duplicates one to one by the nearest date and leaves the extra row unmatched', () => {
    const r = reconcile(job('date,amount\n2024-01-01,100\n2024-01-05,100\n2024-01-09,100', 'date,amount\n2024-01-05,100\n2024-01-01,100'));
    expect(r.counts).toMatchObject({ matched: 2, unmatchedA: 1, unmatchedB: 0 });
    expect(r.sheets.matched.rows.map((x) => [x[5], x[7]])).toEqual([['2024-01-01', '2024-01-01'], ['2024-01-05', '2024-01-05']]);
    expect(r.sheets.unmatchedA.rows[0].slice(0, 3)).toEqual(['4', '100.00', '2024-01-09']);
  });

  it('chooses between equal amounts by description when dates do not decide', () => {
    const r = reconcile(job('date,amount,description\n2024-01-02,50,Payment Hooli\n2024-01-02,50,Payment Initech', 'date,amount,memo\n2024-01-02,50,initech payment\n2024-01-02,50,HOOLI payment'));
    expect(r.sheets.matched.rows.map((x) => [x[10], x[13]])).toEqual([['Payment Hooli', 'HOOLI payment'], ['Payment Initech', 'initech payment']]);
  });

  it('detects reversed signs, or keeps them apart when told they are the same', () => {
    const a = 'date,amount\n2024-01-01,100\n2024-01-02,-40', b = 'date,debit,credit\n2024-01-01,100,\n2024-01-02,,40';
    const auto = reconcile(job(a, b));
    expect(auto.counts.matched).toBe(2);
    expect(auto.summary.find((s) => s.label.startsWith('Total of B'))?.hint).toMatch(/signs reversed/);
    expect(reconcile(job(a, b, {}, { sign: 'same' })).counts.matched).toBe(0);
    expect(reconcile(job(a, 'date,amount\n2024-01-01,-100\n2024-01-02,40', {}, { sign: 'ignore' })).counts.matched).toBe(2);
  });

  it('allows rounding within the tolerance, and adds columns exactly in cents', () => {
    const a = 'date,net,tax\n2024-01-01,0.1,0.2\n2024-01-02,10.004,0';
    const b = 'date,amount\n2024-01-01,0.30\n2024-01-02,10.01';
    expect(reconcile(job(a, b, { sideA: { amount: 'net + tax' } })).counts.matched).toBe(1);
    const tol = reconcile(job(a, b, { sideA: { amount: 'net + tax' } }, { tolerance: 0.01 }));
    expect(tol.counts.matched).toBe(2);
    expect(tol.sheets.matched.rows[1][1]).toBe('Amount within tolerance and date');
    expect(reconcile(job('date,amount\n2024-01-01,1000', 'date,amount\n2024-01-01,1004', {}, { tolerancePct: 0.5 })).counts.matched).toBe(1);
  });

  it('reads a decimal-comma file with day-first dates against a point file with month-first dates', () => {
    const a = 'Datum;Buchungstext;Betrag\n02.01.2024;Miete;-1.250,00\n15.01.2024;Gehalt;3.400,50\n31.01.2024;Gebühr;-4,90';
    const b = 'Date,Memo,Amount\n01/02/2024,Rent,"-1,250.00"\n01/15/2024,Salary,"3,400.50"\n01/31/2024,Fee,-4.90';
    const r = reconcile(job(a, b));
    expect(r.counts.matched).toBe(3);
    expect(r.summary.find((s) => s.label === 'Read as')).toMatchObject({ value: 'A: decimal comma, dates dmy', hint: 'B: decimal point, dates mdy' });
  });

  it('respects the date window, and ignores dates when asked', () => {
    const a = 'date,amount\n2024-01-01,75', b = 'date,amount\n2024-01-09,75';
    expect(reconcile(job(a, b, {}, { window: 3 })).counts.matched).toBe(0);
    expect(reconcile(job(a, b, {}, { window: 10 })).counts.matched).toBe(1);
    expect(reconcile(job(a, b, {}, { window: -1 })).counts.matched).toBe(1);
  });

  it('finds one line of B that several lines of A add up to, within the window and only as a suggestion', () => {
    const a = 'date,amount\n2024-02-01,-30\n2024-02-01,-20.5\n2024-02-02,-49.5\n2024-02-20,-7';
    const b = 'date,amount\n2024-02-02,-100';
    const r = reconcile(job(a, b, {}, { manyToOne: 3 }));
    expect(r.counts).toMatchObject({ matched: 0, suggested: 1, pending: 1, unmatchedA: 1, unmatchedB: 0 });
    expect(r.sheets.suggested.rows[0][2]).toBe('3 lines of A add up to 1 of B');
    expect(reconcile(job(a, b, {}, { manyToOne: 2 })).counts.suggested).toBe(0);
    expect(reconcile(job(a, b, {}, { manyToOne: 3, accept: '1' })).counts).toMatchObject({ matched: 1, pending: 0 });
  });

  it('finds lines that add up to one without dates, from the largest amounts that fit', () => {
    const r = reconcile(job('ref,amount\nPMT-1,2320.50', 'ref,amount\nX,1500\nY,820.50\nZ,3000\nW,-820.50', { sideA: { key: '-' }, sideB: { key: '-' } }, { window: -1, manyToOne: 3 }));
    expect(r.counts).toMatchObject({ pending: 1, unmatchedB: 2 });
    expect(r.sheets.suggested.rows.map((x) => x[8])).toEqual(['1500.00', '820.50']);
  });

  it('suggests pairs whose amounts differ a little, such as a bank fee taken from a transfer', () => {
    const r = reconcile(job('date,amount\n2024-03-01,985', 'date,amount\n2024-03-02,1000', {}, { suggestTolerance: 20 }));
    expect(r.counts).toMatchObject({ matched: 0, pending: 1 });
    expect(r.sheets.suggested.rows[0].slice(2, 5)).toEqual(['Amount differs a little', '', '-15.00']);
  });

  it('vendor statements: document numbers normalised, differences listed, payments without a number matched on amount', async () => {
    const out = await run('vendor-statement-reconciliation');
    expect(tableRows(out, 'Matched').map((r) => r[1])).toEqual(['Key and amount', 'Key, amount within tolerance', 'Amount']);
    expect(tableRows(out, 'Differences').map((r) => [r[1], r[2]])).toEqual([['Same key, amount differs', '-180.00']]);
    expect(tableRows(out, 'Only in Statement').map((r) => r[4])).toEqual(['INV-00104']);
    expect(tableRows(out, 'Only in Ledger')).toEqual([]);
  });

  it('suggests similar keys and the same number with another prefix, and never matches them on its own', () => {
    const r = reconcile(job('inv,amount\nINV-2024-0042,100\nACME-100234,50', 'inv,amount\n42,100\nACME-100243,50', { keyMode: 'document', sideA: { key: 'inv' }, sideB: { key: 'inv' } }, { fuzzy: 80, window: -1 }));
    expect(r.counts).toMatchObject({ matched: 0, pending: 2 });
    expect(r.sheets.suggested.rows.map((x) => x[2])).toEqual(['Similar key (80)', 'Same number 42, different prefix']);
  });

  it('GSTR-2B: GSTIN and invoice number, tax columns added up, register lines of one invoice added up first', async () => {
    const out = await run('gstr-2b-reconciliation');
    expect(tableRows(out, 'Matched').map((r) => [r[1], r[4], r[6]])).toEqual([['Key and amount', '9000.00', '9000.00']]);
    expect(tableRows(out, 'Differences').map((r) => r[2])).toEqual(['45.00']);
    expect(tableRows(out, 'Suggested')[0][2]).toBe('Same number 451, different prefix');
    expect(tableRows(out, 'Only in GSTR-2B').map((r) => r[3])).toEqual(['33AAACI1681G1ZN']);
    expect(tableRows(out, 'Only in Register').map((r) => r[3])).toEqual(['24AAACH7409R1Z3']);
    expect(PRESETS.gstr2b.region).toBe('India');
  });

  it('stock counts: quantities per SKU added up across bins, variances listed', async () => {
    const out = await run('stock-count-reconciliation');
    expect(tableRows(out, 'Matched').map((r) => r[8])).toEqual(['A-100', 'B-200']);
    expect(tableRows(out, 'Variances').map((r) => [r[8], r[2]])).toEqual([['A-101', '-3.00']]);
    expect(tableRows(out, 'Only in Count').map((r) => r[3])).toEqual(['C-300']);
    expect(tableRows(out, 'Only in System').map((r) => r[3])).toEqual(['D-400']);
  });

  it('marketplace settlements: lines per order added up, fees shown as differences, missing payouts listed', async () => {
    const out = await run('marketplace-settlement-reconciliation');
    expect(tableRows(out, 'Differences').map((r) => [r[8], r[2]])).toEqual([['402-111', '-12.50'], ['402-222', '-3.68']]);
    expect(tableRows(out, 'Only in Orders').map((r) => r[3])).toEqual(['402-333']);
  });

  it('skips title lines above the header and lists rows without an amount', () => {
    const a = parseCsv('Account 12345,,\nPeriod March,,\nDate,Description,Amount\n2024-03-01,Opening balance,\n2024-03-02,Coffee,-3.50', { header: false });
    const t = { columns: a.rows[2], rows: a.rows.slice(3) };
    const r = reconcile({ ...job('date,amount\n2024-03-02,-3.50', 'date,amount\n2024-03-02,-3.50'), a: t, sideA: { skip: 2 } });
    expect(r.counts).toMatchObject({ matched: 1, skipped: 1 });
    expect(r.sheets.skipped.rows[0].slice(0, 2)).toEqual(['A', '4']);
  });

  it('finds columns from their names, and explains a missing amount column', () => {
    const t = parseCsv('Txn Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance\n01/04/2024,UPI,100.00,,900.00');
    const r = resolveSide(t, {}, PRESETS.bank, 'Bank');
    expect([r.date, r.text, r.debit, r.credit, r.amount.length]).toEqual([0, 1, 2, 3, 0]);
    expect(readSide(t, r, { keyMode: 'exact' }).amt[0]).toBe(-10000);
    expect(findColumn(t, ['closing balance'])).toBe(4);
    expect(amountTerms(t, 'Deposit Amt. - Withdrawal Amt.')).toEqual([{ col: 3, sign: 1 }, { col: 2, sign: -1 }]);
    expect(() => resolveSide(parseCsv('a,b\n1,2'), {}, PRESETS.bank, 'Bank')).toThrow(/Name the amount column of Bank/);
    expect(() => amountTerms(t, 'Nope + Deposit Amt.')).toThrow(/no column called "Nope"/);
  });

  it('reads suggestion numbers and ranges', () => {
    expect([...(parseNumberList('1, 3-5', 10) as Set<number>)]).toEqual([1, 3, 4, 5]);
    expect(parseNumberList('ALL', 3)).toBe('all');
    expect(() => parseNumberList('one', 3)).toThrow(/not a number/);
  });

  it('the engine works on prepared sides directly', () => {
    const t = parseCsv('id,amount\n1,10\n2,20');
    const s = readSide(t, resolveSide(t, {}, PRESETS.generic, 'A'), { keyMode: 'exact' });
    const r = matchSides(s, s, { window: -1 });
    expect(r.matched.map((p) => p.how)).toEqual(['Key and amount', 'Key and amount']);
  });

  it('stays fast on 100,000 rows a side', () => {
    const n = 100_000;
    const day = (i: number) => isoDay(19723 + (i % 360));
    const rowsA: string[][] = [], rowsB: string[][] = [];
    for (let i = 0; i < n; i++) {
      const amt = ((i * 7919) % 500000) / 100 + 1;
      rowsA.push([day(i), `Payee ${i % 997}`, amt.toFixed(2)]);
      if (i % 50 !== 0) rowsB.push([isoDay(19723 + (i % 360) + (i % 3 === 0 ? 2 : 0)), `payee ${i % 997}`, (-amt).toFixed(2)]);
    }
    const t0 = performance.now();
    const r = reconcile({ a: { columns: ['Date', 'Description', 'Amount'], rows: rowsA }, b: { columns: ['Date', 'Memo', 'Amount'], rows: rowsB }, preset: 'bank', sideA: {}, sideB: {}, keyMode: 'exact', match: { window: 3, manyToOne: 3 } });
    const ms = performance.now() - t0;
    expect(r.counts.matched).toBe(n - n / 50);
    expect(r.counts.unmatchedA + r.counts.pending).toBeGreaterThanOrEqual(n / 50 - 10);
    expect(ms).toBeLessThan(20000);
  }, 60000);
});

describe('fuzzy match two lists', () => {
  it('pairs names that are the same after normalising, and suggests similar ones with a score', async () => {
    const out = await run('fuzzy-match');
    expect(tableRows(out, 'Matched').map((r) => r[2])).toEqual(Array(4).fill('Same after normalising'));
    expect(tableRows(out, 'Suggested').map((r) => r.slice(0, 5))).toEqual([['1', 'pending', '88', 'Umbrella Corp', 'Umbrela Corporation']]);
    const accepted = await run('fuzzy-match', { accept: '1' });
    expect(tableRows(accepted, 'Matched')).toHaveLength(5);
    const rejected = await run('fuzzy-match', { reject: 'all' });
    expect(tableRows(rejected, 'Only in A')).toHaveLength(2);
    expect(tableRows(await run('fuzzy-match', { acceptAbove: 85 }), 'Matched')).toHaveLength(5);
  });
  it('uses each row of B once unless B is a lookup table', () => {
    const a = parseCsv('n\nAcme\nACME\nacme inc'), b = parseCsv('n,x\nAcme,1');
    expect(fuzzyMatchTables({ a, b, keyA: 'n', legal: true }).counts).toMatchObject({ exact: 1, unmatchedA: 2 });
    const lookup = fuzzyMatchTables({ a, b, keyA: 'n', legal: true, oneToOne: false });
    expect(lookup.counts).toMatchObject({ exact: 3, unmatchedA: 0 });
    expect(lookup.sheets.joined.rows.map((r) => r[r.length - 1])).toEqual(['1', '1', '1']);
  });
  it('matches 100,000 names a side with typos', () => {
    const syll = ['ka', 'ro', 'mi', 'tel', 'san', 'dor', 'vex', 'lu', 'pra', 'gon', 'shi', 'bel', 'tor', 'nu', 'qua', 'fen'];
    const name = (i: number) => { let s = ''; let x = i * 2654435761 >>> 0; for (let k = 0; k < 5; k++) { s += syll[x % 16]; x = Math.floor(x / 16); } return `${s} ${syll[i % 16]}${i % 97} Ltd`; };
    const n = 100_000;
    const rowsA = Array.from({ length: n }, (_, i) => [name(i)]);
    const rowsB = Array.from({ length: n }, (_, i) => { const s = name(i); return [i % 10 === 0 ? s.slice(0, 3) + s.slice(4) : s.toUpperCase()]; });
    const t0 = performance.now();
    const r = fuzzyMatchTables({ a: { columns: ['n'], rows: rowsA }, b: { columns: ['n'], rows: rowsB }, keyA: 'n', legal: true });
    expect(performance.now() - t0).toBeLessThan(30000);
    expect(r.counts.exact).toBeGreaterThan(85_000);
    expect(r.counts.exact + r.counts.pending).toBeGreaterThan(98_000);
  }, 90000);
  it('explains a missing column', () => {
    expect(() => fuzzyMatchTables({ a: parseCsv('n\nx'), b: parseCsv('m\ny'), keyA: 'n' })).toThrow(/no column called "n"/);
  });
});

describe('fuzzy dedupe', () => {
  it('clusters spellings with a representative and numbers every row', async () => {
    const out = await run('fuzzy-dedupe');
    const clusters = tableRows(out, 'Clusters');
    expect(clusters.filter((r) => r[0]).map((r) => [r[0], r[3]])).toEqual([['1', 'Acme Inc.'], ['2', 'Globex Corporation'], ['3', 'Initech'], ['4', 'Wayne Enterprises']]);
    const rows = tableRows(out, 'Rows with cluster');
    expect(rows.map((r) => r[3])).toEqual(['1', '1', '1', '2', '2', '3', '3', '5', '4', '4']);
    const apart = await run('fuzzy-dedupe', { reject: '3', replace: true });
    const r2 = tableRows(apart, 'Rows with cluster');
    expect(r2[6]).toEqual(['7', 'Inittech', 'Austin', '3.2', '1']);
    expect(r2[1][1]).toBe('Acme Inc.');
  });
  it('fingerprint, n-gram and phonetic methods', () => {
    const v = ['Smith', 'Smyth', 'smith', 'Mc Donald', 'McDonald', 'Jones'];
    const ids = (m: 'fingerprint' | 'ngram' | 'phonetic') => Array.from(clusterValues(v, { method: m }).clusterOf);
    const same = (m: 'fingerprint' | 'ngram' | 'phonetic', i: number, j: number) => ids(m)[i] === ids(m)[j];
    expect([same('fingerprint', 0, 2), same('fingerprint', 0, 1), same('fingerprint', 3, 4)]).toEqual([true, false, false]);
    expect(same('ngram', 3, 4)).toBe(true);
    expect([same('phonetic', 0, 1), same('phonetic', 0, 5)]).toEqual([true, false]);
    expect(clusterValues(['', ' '], {}).clusterOf).toEqual(new Int32Array([0, 0]));
  });
  it('dedupes 20,000 rows of company names quickly', () => {
    const base = ['Acme', 'Globex', 'Initech', 'Umbrella', 'Hooli', 'Stark', 'Wayne', 'Wonka', 'Tyrell', 'Cyberdyne'];
    const rows = Array.from({ length: 20_000 }, (_, i) => [`${base[i % 10]} ${['Inc', 'Ltd', 'GmbH', ''][i % 4]} ${Math.floor(i / 40)}`.replace(/\s+/g, ' ')]);
    const t0 = performance.now();
    const r = dedupeTable({ t: { columns: ['name'], rows }, column: 'name', legal: true });
    expect(performance.now() - t0).toBeLessThan(15000);
    expect(r.counts.rowsInClusters).toBeGreaterThan(10_000);
  }, 60000);
});

describe('the screen', () => {
  it('exports one sheet per outcome to Excel', async () => {
    const out = await run('bank-reconciliation');
    const files = part(out, 'Download');
    if (files.kind !== 'files') throw new Error();
    const wb = XLSX.read(new Uint8Array(await files.files[0].blob.arrayBuffer()), { type: 'array' });
    expect(wb.SheetNames).toEqual(['Summary', 'Matched', 'Differences', 'Suggested', 'Only in Bank', 'Only in Books']);
    expect(files.files[0].filename).toBe('bank-reconciliation.xlsx');
    const matched = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.Matched);
    expect(matched[0]['Bank amount']).toBe(5000);
  });

  it('reads Excel files, with numbers and dates as typed cells', async () => {
    const book = (rows: unknown[][]) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows, { cellDates: true }), 'Data'); return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }); };
    const fa = new File([book([['Statement'], [], ['Date', 'Amount'], [new Date(Date.UTC(2024, 2, 1)), 12.5], [new Date(Date.UTC(2024, 2, 3)), -8]])], 'bank.xlsx');
    const fb = new File([book([['Date', 'Amount'], [new Date(Date.UTC(2024, 2, 2)), 12.5], [new Date(Date.UTC(2024, 2, 3)), -8]])], 'books.xlsx');
    const out = await run('reconcile-tables', { skipA: 2, keyA: '-', keyB: '-' }, {}, { fileA: [fa], fileB: [fb] });
    expect(tableRows(out, 'Matched').map((r) => [r[4], r[5], r[7]])).toEqual([['12.50', '2024-03-01', '2024-03-02'], ['-8.00', '2024-03-03', '2024-03-03']]);
  });

  it('waits for both files, and gives the same result through the worker entry point', async () => {
    await expect(Promise.resolve().then(() => run('bank-reconciliation', {}, {}))).rejects.toBeInstanceOf(Idle);
    await expect(Promise.resolve().then(() => run('bank-reconciliation', {}, { a: sample('bank-reconciliation', 'a') }))).rejects.toThrow('Add both files');
    const j = job('id,amount\n1,5', 'id,amount\n1,5');
    expect(doMatchJob({ kind: 'reconcile', job: j })).toEqual(reconcile(j));
  });

  it('is found by the words people use', () => {
    const top = (q: string) => searchEntries(q).slice(0, 5).map((e) => e.slug);
    expect(top('bank reconciliation')).toContain('bank-reconciliation');
    expect(top('bank rec')).toContain('bank-reconciliation');
    expect(top('vendor statement')).toContain('vendor-statement-reconciliation');
    expect(top('GSTR-2B')).toContain('gstr-2b-reconciliation');
    expect(top('fuzzy match')).toContain('fuzzy-match');
    expect(top('dedupe')).toContain('fuzzy-dedupe');
    expect(top('aging report')).toContain('ageing-report');
    expect(top('ar aging')).toContain('ageing-report');
    for (const id of ['reconcile-tables', 'stock-count-reconciliation', 'marketplace-settlement-reconciliation']) expect(findEntry(id)?.tool.id).toBe('reconcile');
  });
});

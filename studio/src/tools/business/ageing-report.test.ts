import { describe, expect, it } from 'vitest';
import { parseCsv } from '~/tools/data/_csv';
import { ageing, bucketEdges, bucketLabels, bucketOf } from '~/tools/data/_ageing';
import { parseDay, today } from '~/tools/data/_values';
import tool from './ageing-report';
import { withDefaults } from '~/core/runner';
import { Idle, type Output } from '~/core/types';

const asOf = parseDay('2024-06-30');
const rowsOf = (o: ReturnType<typeof ageing>, sheet: 'byParty' | 'detail' | 'skipped') => o.sheets[sheet].rows;

describe('ageing buckets', () => {
  it('builds buckets from their edges', () => {
    expect(bucketLabels(bucketEdges('30, 60, 90'))).toEqual(['Not yet due', '0-30', '31-60', '61-90', 'Over 90']);
    expect(bucketLabels(bucketEdges('90 30 60 120 30'))).toEqual(['Not yet due', '0-30', '31-60', '61-90', '91-120', 'Over 120']);
    expect(() => bucketEdges('30, abc')).toThrow(/"abc" is not/);
    expect(() => bucketEdges('')).toThrow(/at least one/);
    const e = [30, 60, 90];
    expect([-1, 0, 30, 31, 60, 61, 90, 91, 400].map((d) => bucketOf(d, e))).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});

describe('ageing report', () => {
  const csv = `Customer,Invoice,Invoice date,Due date,Balance
Acme,1,2024-01-01,2024-01-31,1000
Acme,2,2024-05-15,2024-06-14,250.50
Globex,3,2024-04-01,2024-05-01,300
Globex,4,2024-06-20,2024-07-20,80
Globex,CN-1,2024-06-01,2024-06-01,-50
Initech,5,2024-03-15,2024-04-14,0
Initech,6,,,10`;
  it('ages open invoices by days past due, per customer, with totals and shares', () => {
    const r = ageing({ t: parseCsv(csv), asOf });
    expect(r.sheets.byParty.columns).toEqual(['Customer', 'Invoices', 'Total', 'Not yet due', '0-30', '31-60', '61-90', 'Over 90', 'Oldest (days)']);
    expect(rowsOf(r, 'byParty')).toEqual([
      ['Acme', '2', '1250.50', '0.00', '250.50', '0.00', '0.00', '1000.00', '151'],
      ['Globex', '3', '330.00', '80.00', '-50.00', '300.00', '0.00', '0.00', '60'],
      ['Total', '5', '1580.50', '80.00', '200.50', '300.00', '0.00', '1000.00', ''],
      ['Share of total', '', '100.0%', '5.1%', '12.7%', '19.0%', '0.0%', '63.3%', ''],
    ]);
    expect(rowsOf(r, 'skipped').map((x) => x.slice(0, 2))).toEqual([['8', 'No due date that could be read']]);
    expect(r.summary[0]).toMatchObject({ label: 'Open balance', value: '1580.50' });
  });

  it('ages from the invoice date, with custom buckets', () => {
    const r = ageing({ t: parseCsv(csv), asOf, basis: 'invoice', buckets: '45, 120' });
    expect(r.labels).toEqual(['Not yet due', '0-45', '46-120', 'Over 120']);
    expect(rowsOf(r, 'detail').find((x) => x[1] === '1')?.slice(4, 6)).toEqual(['181', 'Over 120']);
    expect(rowsOf(r, 'detail').find((x) => x[1] === '3')?.slice(4, 6)).toEqual(['90', '46-120']);
  });

  it('uses credit days when there is no due date, and reads decimal commas and month-first dates', () => {
    const t = parseCsv('Supplier;Bill date;Amount\nHooli;05/15/2024;1.250,00\nHooli;06/25/2024;99,90\nStark;12/31/2023;(100,00)', { delimiter: 'semicolon' });
    const r = ageing({ t, asOf, terms: 30 });
    expect(rowsOf(r, 'detail').map((x) => [x[0], x[3], x[4], x[5], x[6]])).toEqual([
      ['Hooli', '2024-06-14', '16', '0-30', '1250.00'],
      ['Hooli', '2024-07-25', '-25', 'Not yet due', '99.90'],
      ['Stark', '2024-01-30', '152', 'Over 90', '-100.00'],
    ]);
  });

  it('works out the open amount from two columns', () => {
    const t = parseCsv('client,date,due,amount,paid\nA,2024-01-01,2024-02-01,100,40\nB,2024-01-01,2024-02-01,50,50');
    const r = ageing({ t, asOf, amount: 'amount - paid' });
    expect(rowsOf(r, 'byParty')[0].slice(0, 3)).toEqual(['A', '1', '60.00']);
    expect(rowsOf(r, 'detail')).toHaveLength(1);
  });

  it('explains missing columns', () => {
    expect(() => ageing({ t: parseCsv('x,y\n1,2'), asOf })).toThrow(/Name the amount column/);
    expect(() => ageing({ t: parseCsv('customer,balance\nA,5'), asOf })).toThrow(/invoice date or due date/);
  });
});

describe('the screen', () => {
  const mode = tool.modes![0];
  const go = (input: Record<string, string>, opt: Record<string, unknown> = {}) =>
    mode.run({ input, opt: { ...withDefaults(mode), ...opt }, files: {}, api: {} as any, signal: new AbortController().signal }) as Promise<Output>;
  it('runs from its sample, dated relative to today, with every bucket filled', async () => {
    const sample = (mode.inputs![0] as { sample: string }).sample;
    const out = await go({ src: sample });
    if (out.kind !== 'multi') throw new Error();
    const by = out.parts[1].output;
    if (by.kind !== 'table') throw new Error();
    const total = by.rows.find((r) => r[0] === 'Total')!;
    expect(total.slice(3, 8).every((v) => v !== '0.00')).toBe(true);
    expect(out.parts.at(-1)!.output.kind).toBe('files');
  });
  it('takes an as-of date, and waits for input', async () => {
    const out = await go({ src: 'Customer,Due date,Balance\nA,2024-06-01,10' }, { asOf: '2024-06-30' });
    if (out.kind !== 'multi') throw new Error();
    const inv = out.parts[2].output;
    if (inv.kind !== 'table') throw new Error();
    expect(inv.rows[0].slice(4, 6)).toEqual(['29', '0-30']);
    await expect(Promise.resolve().then(() => go({}))).rejects.toBeInstanceOf(Idle);
    await expect(Promise.resolve().then(() => go({ src: 'a\n1' }, { asOf: 'nope' }))).rejects.toThrow(/not a date/);
    expect(today()).toBeGreaterThan(19000);
  });
});

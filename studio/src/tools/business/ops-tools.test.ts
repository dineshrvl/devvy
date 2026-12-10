import { describe, expect, it } from 'vitest';
import { withDefaults } from '~/core/runner';
import type { Output, Tool } from '~/core/types';
import inventory, { DIVISORS } from './inventory';
import { cartonsThatFit, CONTAINERS, eoq, normInv, roundUp, safetyStock, volumetricKg } from './_inventoryRun';
import survey, { SAMPLE } from './survey-scores';
import { nps, pickColumn, readScores, topBox } from './_surveyScoresRun';
import contacts, { CONTACTS_SAMPLE } from './contacts';
import { cleanContacts } from './_contactsRun';
import { checkEmail, duplicateGroups, editDistance, hashInput, phoneLib, sha256Hex, splitName, suggestDomain, toE164 } from './_contacts';
import signature from './email-signature';
import { parseLinks, safeUrl, signatureHtml } from './_emailSignatureRun';
import { parseCsv } from '~/tools/data/_csv';

const run = async (tool: Tool, id: string, opt: Record<string, unknown> = {}, input: Record<string, string> = {}) => {
  // An id may be an alias of a mode that opens it with some options set (Employee NPS opens NPS for employees).
  const alias = (tool.aliases ?? []).find((a) => a.id === id && a.mode);
  const m = tool.modes!.find((x) => x.id === (alias?.mode ?? id))!;
  const sample = Object.fromEntries((m.inputs ?? []).filter((i) => i.kind === 'code').map((i) => [i.id, (i as any).sample ?? '']));
  return (await m.run({ input: { ...sample, ...input }, files: {}, opt: { ...withDefaults(m), ...alias?.opt, ...opt }, api: {} as any, signal: new AbortController().signal })) as Output;
};
const kv = (o: Output) => (o.kind === 'kv' ? o.rows : o.kind === 'multi' && o.parts[0].output.kind === 'kv' ? o.parts[0].output.rows : []);
const val = (o: Output, label: string) => kv(o).find((r) => r.label.startsWith(label))?.value;
const part = (o: Output, title: string) => (o.kind === 'multi' ? o.parts.find((p) => p.title.startsWith(title))?.output : undefined);

describe('inventory', () => {
  it('inverts the normal distribution', () => {
    expect(normInv(0.95)).toBeCloseTo(1.6449, 4);
    expect(normInv(0.99)).toBeCloseTo(2.3263, 4);
    expect(normInv(0.5)).toBeCloseTo(0, 9);
    expect(normInv(0.001)).toBeCloseTo(-3.0902, 4);
  });
  it('works out safety stock, reorder point and EOQ', () => {
    // z 1.645 × σd 10 × √4 days = 32.9
    expect(safetyStock({ method: 'demand', service: 95, demand: 20, demandSd: 10, lead: 4, leadSd: 0, maxDemand: 0, maxLead: 0 }).units).toBeCloseTo(32.9, 1);
    // √(L σd² + d² σL²) = √(4·100 + 400·1) = √800
    expect(safetyStock({ method: 'both', service: 95, demand: 20, demandSd: 10, lead: 4, leadSd: 1, maxDemand: 0, maxLead: 0 }).sigma).toBeCloseTo(Math.sqrt(800), 9);
    expect(safetyStock({ method: 'maxavg', service: 95, demand: 20, demandSd: 0, lead: 4, leadSd: 0, maxDemand: 35, maxLead: 6 }).units).toBe(130);
    // Textbook EOQ: √(2 × 1000 × 10 ÷ 0.5) = 200
    const e = eoq(1000, 10, 0.5);
    expect(e.q).toBeCloseTo(200, 9);
    expect(e.total).toBeCloseTo(100, 9);
  });
  it('shows the examples in the help', async () => {
    expect(val(await run(inventory, 'reorder-point'), 'Reorder point')).toBe('133 units');
    expect(val(await run(inventory, 'safety-stock'), 'Safety stock')).toBe('33 units');
    expect(val(await run(inventory, 'eoq-calculator'), 'Economic order quantity')).toBe('200 units');
    expect(val(await run(inventory, 'eoq-calculator', { holdBy: 'pct', unitCost: 2.5, holdPct: 20 }), 'Economic order quantity')).toBe('200 units');
  });
  it('computes volumetric weight in either unit system', async () => {
    expect(volumetricKg(60, 40, 40, DIVISORS['cm-5000'])).toBeCloseTo(19.2, 9);
    expect(volumetricKg(60, 40, 40, DIVISORS['cm-6000'])).toBeCloseTo(16, 9);
    // 12 × 12 × 12 in at 139 in³/lb is 12.43 lb
    const kg = volumetricKg(12 * 2.54, 12 * 2.54, 12 * 2.54, DIVISORS['in-139']);
    expect(kg / 0.45359237).toBeCloseTo(1728 / 139, 9);
    expect(roundUp(19.2, 0.5)).toBe(19.5);
    expect(roundUp(19.5, 0.5)).toBe(19.5);
    const o = await run(inventory, 'volumetric-weight');
    expect(val(o, 'Chargeable weight')).toBe('19.5 kg');
    const lb = await run(inventory, 'volumetric-weight', { len: 'in', l: 12, w: 12, h: 12, wt: 'lb', actual: 5, divisor: 'in-139', round: '1' });
    expect(val(lb, 'Volumetric weight per box')).toBe('12.43 lb');
    expect(val(lb, 'Chargeable weight')).toBe('13 lb');
  });
  it('estimates CBM and container fit', async () => {
    expect(cartonsThatFit([0.6, 0.4, 0.4], [5.898, 2.352, 2.393])).toBeGreaterThanOrEqual(9 * 5 * 5);
    expect(CONTAINERS[0].l * CONTAINERS[0].w * CONTAINERS[0].h).toBeCloseTo(33.2, 1);
    const o = await run(inventory, 'cbm-calculator');
    expect(val(o, 'Total volume')).toBe('48 CBM');
    expect(val(o, '20 ft standard')).toMatch(/^Does not fit/);
    expect(val(o, '40 ft standard')).toMatch(/^Fits: 71%/);
  });
});

describe('survey scores', () => {
  it('computes NPS with its margin of error', () => {
    const r = nps([10, 9, 7, 6, 8, 10, 3, 9, 9, 5, 10, 8]);
    expect([r.promoters, r.passives, r.detractors]).toEqual([6, 3, 3]);
    expect(r.score).toBeCloseTo(25, 9);
    expect(r.moe).toBeCloseTo(1.96 * Math.sqrt((0.75 - 0.0625) / 12) * 100, 9);
    expect(nps([10, 10]).score).toBe(100);
    expect(nps([0, 6]).score).toBe(-100);
  });
  it('computes top-box CSAT and reads label answers', () => {
    expect(topBox([5, 4, 3, 2], 4).pct).toBe(50);
    const t = parseCsv('id,Q1 Satisfaction\n1,5 - Very satisfied\n2,\n3,2\n4,9');
    const col = pickColumn(t, '', 'csat');
    expect(col).toBe(1);
    expect(readScores(t, col, 1, 5)).toMatchObject({ scores: [5, 2], skipped: 2 });
  });
  it('runs every mode on the sample, with segments', async () => {
    const o = await run(survey, 'nps-calculator', { segment: 'segment' });
    expect(val(o, 'Net Promoter Score')).toBe('25');
    expect(val(o, 'Margin of error')).toBe('±46.9 points');
    const seg = part(o, 'By segment');
    expect(seg?.kind === 'table' && seg.rows.map((r) => r[0])).toEqual(['Enterprise', 'SMB', 'Self-serve']);
    expect(part(o, 'Distribution')?.kind).toBe('html');
    expect(val(await run(survey, 'csat-calculator'), 'CSAT')).toBe('75%');
    expect(val(await run(survey, 'ces-calculator'), 'Customer Effort Score')).toBe('5.25');
    expect(val(await run(survey, 'employee-nps'), 'Employee NPS')).toBe('25');
  });
});

describe('contacts', () => {
  it('checks emails offline', () => {
    expect(checkEmail(' John.Smith@Acme.com ')).toMatchObject({ email: 'john.smith@acme.com', valid: true, role: false, free: false });
    expect(checkEmail('raj@gmial.com').suggestion).toBe('raj@gmail.com');
    expect(checkEmail('a@hotmail.con').suggestion).toBe('a@hotmail.com');
    expect(checkEmail('sales@acme.com').role).toBe(true);
    expect(checkEmail('x@mailinator.com').disposable).toBe(true);
    expect(checkEmail('bob@@corp.com').valid).toBe(false);
    expect(checkEmail('ana@example').issue).toBe('Domain has no dot');
    expect(checkEmail('a..b@corp.com').issue).toBe('Two dots in a row');
    expect(suggestDomain('acme.com')).toBeUndefined();
    expect(suggestDomain('gmail.com')).toBeUndefined();
    expect(editDistance('gmial.com', 'gmail.com')).toBe(1);
  });
  it('splits names', () => {
    expect(splitName('Smith, John')).toMatchObject({ first: 'John', last: 'Smith' });
    expect(splitName('Dr. Priya Raman')).toMatchObject({ title: 'Dr.', first: 'Priya', last: 'Raman' });
    expect(splitName('MARIA VAN DER BERG')).toMatchObject({ first: 'Maria', middle: '', last: 'van der Berg' });
    expect(splitName('Martin Luther King Jr.')).toMatchObject({ first: 'Martin', middle: 'Luther', last: 'King', suffix: 'Jr.' });
    expect(splitName("mary-jane o'neil")).toMatchObject({ first: 'Mary-Jane', last: "O'Neil" });
    expect(splitName('Ludwig van Beethoven')).toMatchObject({ last: 'van Beethoven' });
    expect(splitName('McDONALD, ronald', false)).toMatchObject({ first: 'ronald', last: 'McDONALD' });
  });
  it('formats phone numbers as E.164', async () => {
    const L = await phoneLib();
    expect(toE164(L, '(415) 555-2671', 'US')).toMatchObject({ e164: '+14155552671', valid: true });
    expect(toE164(L, '0044 20 7946 0958', 'US')).toMatchObject({ e164: '+442079460958', country: 'GB' });
    expect(toE164(L, '98765 43210', 'IN')).toMatchObject({ e164: '+919876543210', valid: true });
    expect(toE164(L, '555 1234', 'US').valid).toBe(false);
    expect(toE164(L, '', 'US').status).toBe('');
  });
  it('merges duplicates that share an email or phone', () => {
    expect(duplicateGroups([['e:a'], ['p:1'], ['e:a', 'p:1'], ['e:b'], []])).toEqual([0, 0, 0, 3, 4]);
  });
  it('cleans the sample list', async () => {
    const t = parseCsv(CONTACTS_SAMPLE);
    const r = await cleanContacts(t, { country: 'US', split: true, domain: true, dedupe: 'either', dropInvalid: false });
    expect(r.merged).toBe(1);
    expect(r.table.rows).toHaveLength(5);
    const col = (n: string) => r.table.columns.indexOf(n);
    const john = r.table.rows[0];
    expect([john[col('Email')], john[col('Phone')], john[col('First name')], john[col('Last name')], john[col('Company domain')]]).toEqual(['john.smith@acme.com', '+14155552671', 'John', 'Smith', 'acme.com']);
    const priya = r.table.rows[1];
    expect(priya[col('Email status')]).toMatch(/did you mean priya\.raman@gmail\.com/);
    expect(priya[col('Phone')]).toBe('+919876543210');
    expect(r.table.rows[2][col('Email status')]).toBe('Role address');
    expect(r.table.rows[2][col('Phone')]).toBe('+31201234567');
    expect(r.issues.some((i) => i[3] === 'Merged into row 2')).toBe(true);
    const o = await run(contacts, 'contact-list-cleaner', { country: 'US' });
    expect(val(o, 'Contacts after cleaning')).toBe('5');
  });
  it('hashes columns the way ad platforms ask', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hashInput(' John.Smith@Acme.com ', 'email')).toBe('john.smith@acme.com');
    const L = await phoneLib();
    const ph = (s: string) => toE164(L, s, 'US').e164;
    expect(hashInput('(415) 555-2671', 'phone-plus', ph)).toBe('+14155552671');
    expect(hashInput('(415) 555-2671', 'phone-digits', ph)).toBe('14155552671');
    const o = await run(contacts, 'hash-column-sha256', { columns: 'Email' });
    const csv = part(o, 'Hashed CSV');
    expect(csv?.kind === 'code' && csv.value).toContain(await sha256Hex('john.smith@acme.com'));
  });
  it('runs the list modes', async () => {
    const p = await run(contacts, 'phone-to-e164', { country: 'US' });
    expect(p.kind === 'table' && p.rows[0][1]).toBe('+14155552671');
    const e = await run(contacts, 'email-list-checker');
    expect(e.kind === 'table' && e.rows.find((r) => r[0] === 'raj@gmial.com')?.[3]).toBe('raj@gmail.com');
    const n = await run(contacts, 'name-splitter');
    expect(n.kind === 'table' && n.rows[2].slice(2, 5)).toEqual(['Maria', '', 'van der Berg']);
  });
});

describe('email signature', () => {
  it('keeps only safe links', () => {
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl('example.com')).toBe('https://example.com');
    expect(safeUrl('a@b.co', 'mail')).toBe('mailto:a@b.co');
    expect(safeUrl('+44 20 7946 0000', 'tel')).toBe('tel:+442079460000');
    expect(parseLinks('LinkedIn: https://www.linkedin.com/in/x\nhttps://x.com/me\nBad: javascript:alert(1)')).toEqual([
      { label: 'LinkedIn', url: 'https://www.linkedin.com/in/x' }, { label: 'x.com', url: 'https://x.com/me' }]);
  });
  it('builds table-based HTML with inline styles and escaped text', async () => {
    for (const style of ['classic', 'stacked', 'minimal'] as const) {
      const h = signatureHtml({ name: 'A <b>', email: 'a@b.co', logo: 'https://e.com/l.png', style });
      expect(h.startsWith('<table')).toBe(true);
      expect(h).not.toMatch(/<style|class=|<script/);
      expect(h).toContain('A &lt;b&gt;');
    }
    const o = await run(signature, 'email-signature-generator');
    const prev = part(o, 'Preview');
    expect(prev?.kind === 'html' && prev.richCopy).toBe(true);
  });
});

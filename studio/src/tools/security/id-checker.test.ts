import { describe, expect, it } from 'vitest';
import { findEntry, searchEntries } from '~/core/registry';
import { runMode } from '~/core/runner';

const run = async (slug: string, input: Record<string, string>, opt: Record<string, unknown> = {}, files: Record<string, File[]> = {}) => {
  const mode = findEntry(slug)!.tool.modes!.find((m) => m.id === slug)!;
  return runMode(mode, { input, opt, files }, [], {} as any, new AbortController().signal);
};
const sampleOf = (slug: string) => (findEntry(slug)!.tool.modes!.find((m) => m.id === slug)!.inputs![0] as { sample: string }).sample;

describe('ID Validator: cards and national IDs', () => {
  it('checks card numbers, masked to the first 6 and last 4', async () => {
    const r = await run('card-number-checker', { src: sampleOf('card-number-checker') });
    const t = (r.output as any).parts[0].output;
    expect(t.columns).toEqual(['Number', 'Network', 'Digits', 'Luhn', 'Valid', 'Problem']);
    expect(t.rows.map((x: any[]) => x[1])).toEqual(['Visa', 'Mastercard', 'American Express', 'Discover', 'JCB', 'RuPay', 'Visa']);
    expect(t.rows[0][0]).toBe('411111••••••1111');
    expect(t.rows.map((x: any[]) => x[4])).toEqual(['Yes', 'Yes', 'Yes', 'Yes', 'Yes', 'No', 'No']);
    const full = await run('card-number-checker', { src: '4111 1111 1111 1111' }, { full: true });
    expect((full.output as any).parts[0].output.rows[0][0]).toBe('4111 1111 1111 1111');
  });
  it('finds which national ID a number is, or says why one fails', async () => {
    const r = await run('national-id-checker', { src: sampleOf('national-id-checker') });
    const rows = (r.output as any).parts[0].output.rows as string[][];
    const types = rows.filter((x) => x[3] === 'Yes').map((x) => x[2]);
    for (const t of ['Aadhaar number', 'Social Security number (SSN)', 'National Insurance number', 'CPF', 'ID number', 'NRIC or FIN', 'DNI', 'Resident identity card number', 'CURP']) expect(types).toContain(t);
    expect(rows[rows.length - 1]).toEqual(['•••• ••78', '', '', 'No', 'Not a valid number in any supported format.']);
    const one = await run('national-id-checker', { src: '2341 2341 2347' }, { type: 'in-aadhaar' });
    expect((one.output as any).parts[0].output.rows[0]).toEqual(['•••• •••• 2347', 'India', 'Aadhaar number', 'No', expect.stringMatching(/check digit/)]);
    const formats = (r.output as any).parts[1].output;
    expect(formats.rows.length).toBeGreaterThanOrEqual(30);
  });
  it('masks numbers in text with the keep-last-4 preset', async () => {
    const r = await run('mask-account-numbers', { src: sampleOf('mask-account-numbers') }, { preset: 'last4', maskChar: 'X', numbers: true });
    const out = (r.output as any).parts[0].output.value as string;
    expect(out).toContain('Card: XXXX XXXX XXXX 1111');
    expect(out).toContain('IBAN: XXXX XXXX XXXX XXXX XX54 32');
    expect(out).toContain('Aadhaar: XXXX XXXX 2346');
    expect(out).toContain('SSN: XXX-XX-4399');
    expect(out).toContain('Account no. XXXXXXXXX8901');
    expect(out).toContain('(exp 12/29)');
    const pci = await run('mask-account-numbers', { src: 'Card: 4111 1111 1111 1111' }, { preset: 'pci', maskChar: '*' });
    expect((pci.output as any).parts[0].output.value).toBe('Card: 4111 11** **** 1111');
  });
  it('is found by the words people search with', () => {
    for (const q of ['luhn', 'aadhaar', 'keep last 4', 'credit card validator', 'mask pii']) {
      expect(searchEntries(q).some((e) => e.tool.id === 'id-validators'), q).toBe(true);
    }
    for (const q of ['anonymize', 'pseudonymize', 'gdpr', 'hipaa de-identify']) expect(searchEntries(q).some((e) => e.tool.id === 'anonymise-columns'), q).toBe(true);
    expect(searchEntries('secret scanner').map((e) => e.slug)).toContain('secret-scanner');
  });
  it('every mode waits quietly with no input', async () => {
    for (const slug of ['card-number-checker', 'national-id-checker', 'mask-account-numbers']) {
      const r = await run(slug, {});
      expect(r.error, slug).toBeUndefined();
      expect(r.output, slug).toBeUndefined();
    }
  });
});

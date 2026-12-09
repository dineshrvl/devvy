import { afterEach, describe, expect, it } from 'vitest';
import money from './money';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';
import { EU27, localeCountries, longDate, regionOption, rememberedRegion, resolveRegion, useRegion } from '~/tools/_shared/regions';
import { gstSplit, parseInvoiceLines, SALES_TAX, SALES_TAX_REGIONS, splitTax } from '~/tools/_shared/regions/sales-tax';

const run = (id: string, opt: Record<string, unknown> = {}, input: Record<string, string> = {}) => {
  const m = money.modes!.find((x) => x.id === id)!;
  return m.run({ input, files: {}, opt: { ...withDefaults(m), ...opt }, api: {} as any, signal: new AbortController().signal }) as Output;
};
const rows = (o: Output) => (o.kind === 'kv' ? o.rows : o.kind === 'multi' && o.parts[0].output.kind === 'kv' ? o.parts[0].output.rows : []);
const val = (o: Output, label: string) => rows(o).find((r) => r.label === label)?.value;

afterEach(() => localStorage.clear());

describe('the region layer', () => {
  it('reads the country from the language settings', () => {
    expect(localeCountries(['en-IN', 'hi'])).toEqual(['IN']);
    expect(localeCountries(['de-DE', 'en-US'])).toEqual(['DE', 'US']);
    expect(localeCountries(['de', 'fr-CA'])).toEqual(['DE', 'CA']);
    expect(localeCountries(['en-UK'])).toEqual(['GB']);
  });
  it('resolves automatic to the remembered region, then the locale, then the first offered', () => {
    expect(resolveRegion('auto', ['IN', 'GB'])).toBe('IN'); // jsdom is en-US, which is not offered
    expect(resolveRegion('auto', ['GB', 'US'])).toBe('US');
    expect(useRegion({ region: 'GB' }, ['GB', 'US'])).toBe('GB');
    expect(rememberedRegion()).toBe('GB');
    expect(resolveRegion('auto', ['GB', 'US'])).toBe('GB');
    expect(resolveRegion('XX', ['IN'])).toBe('IN');
    expect(regionOption(['IN']).default).toBe('auto');
    expect(longDate('2026-12-09')).toBe('9 December 2026');
  });
});

describe('sales tax data', () => {
  it('covers every country asked for, with a source and a date', () => {
    for (const c of ['IN', ...EU27, 'GB', 'CH', 'NO', 'AU', 'NZ', 'SG', 'CA', 'US', 'AE', 'SA', 'ZA', 'JP', 'KR', 'BR', 'MX', 'PH', 'ID', 'MY', 'TH', 'VN']) {
      expect(SALES_TAX[c], c).toBeTruthy();
      expect(SALES_TAX[c].sources.length, c).toBeGreaterThan(0);
      expect(SALES_TAX[c].asOf, c).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(SALES_TAX_REGIONS).toContain(c);
    }
    // Spot checks against the official tables (Your Europe, GOV.UK, ESTV, IRAS, CRA).
    expect(SALES_TAX.DE.rates.map((r) => r.rate)).toEqual([19, 7]);
    expect(SALES_TAX.FI.rates[0].rate).toBe(25.5);
    expect(SALES_TAX.HU.rates[0].rate).toBe(27);
    expect(SALES_TAX.GB.rates[0].rate).toBe(20);
    expect(SALES_TAX.CH.rates[0].rate).toBe(8.1);
    expect(SALES_TAX.SG.rates[0].rate).toBe(9);
    expect(SALES_TAX.CA.sub!.list.find((p) => p.code === 'NS')!.rates[0].rate).toBe(14);
    expect(SALES_TAX.US.sub!.list.find((s) => s.code === 'CA')!.rates[0].rate).toBe(7.25);
    expect(SALES_TAX.IN.rates.map((r) => r.rate)).toEqual(expect.arrayContaining([5, 18, 40]));
  });
  it('adds, removes and works back from tax', () => {
    expect(splitTax(100, 18, 'net')).toEqual({ net: 100, tax: 18, gross: 118 });
    const g = splitTax(1180, 18, 'gross');
    expect(g.net).toBeCloseTo(1000, 9);
    expect(g.tax).toBeCloseTo(180, 9);
    expect(splitTax(180, 18, 'tax').net).toBeCloseTo(1000, 9);
    expect(() => splitTax(10, 0, 'tax')).toThrow(/rate of 0%/);
    expect(gstSplit(180, 'intra')).toEqual([{ name: 'CGST', amount: 90 }, { name: 'SGST', amount: 90 }]);
    expect(gstSplit(180, 'inter')).toEqual([{ name: 'IGST', amount: 180 }]);
    expect(gstSplit(180, 'ut')[1].name).toBe('UTGST');
  });
});

describe('VAT / GST / Sales tax calculator', () => {
  it('reverses GST and splits CGST and SGST', () => {
    const o = run('vat-calculator', { region: 'IN', rate_IN: '18', amount: 1180, dir: 'gross' });
    expect(rows(o)[0]).toMatchObject({ label: 'Price before tax', value: '1,000.00' });
    expect(val(o, 'CGST (9%)')).toBe('90.00');
    expect(val(o, 'SGST (9%)')).toBe('90.00');
    expect(val(o, 'Rates as of')).toBe('9 December 2026');
  });
  it('uses UK VAT, a custom rate, US states and Canadian provinces', () => {
    expect(rows(run('vat-calculator', { region: 'GB', amount: 120, dir: 'gross' }))[0].value).toBe('100.00');
    expect(rows(run('vat-calculator', { region: 'GB', rate_GB: 'custom', rate: 10, amount: 100 }))[0].value).toBe('110.00');
    const us = run('vat-calculator', { region: 'US', usState: 'TX', amount: 100 });
    expect(rows(us)[0].value).toBe('106.25');
    expect(rows(us).some((r) => /local rates vary/i.test(r.value))).toBe(true);
    const qc = run('vat-calculator', { region: 'CA', caProvince: 'QC', amount: 200 });
    expect(rows(qc)[0].value).toBe('229.95');
    expect(val(qc, 'QST (9.975%)')).toBe('19.95');
    expect(rows(run('vat-calculator', { region: 'DE', rate_DE: '7', amount: 100 }))[0].value).toBe('107.00');
  });
  it('totals a multi-line GST invoice with a summary by rate', () => {
    const o = run('tax-invoice-calculator', { region: 'IN' }, { lines: 'Laptop, 1, 50000, 18\nBooks, 10, 250, 0\nGold coin, 1, 10000, 3' });
    expect(o.kind).toBe('multi');
    expect(val(o, 'Taxable value')).toBe('62,500.00');
    expect(val(o, 'GST')).toBe('9,300.00');
    expect(val(o, 'CGST')).toBe('4,650.00');
    if (o.kind === 'multi' && o.parts[2].output.kind === 'table') expect(o.parts[2].output.rows.map((r) => r[0])).toEqual(['0%', '3%', '18%']);
    expect(parseInvoiceLines('A\t2\t10\t5\t10', 0)[0]).toEqual({ description: 'A', qty: 2, price: 10, rate: 5, discount: 10 });
    expect(() => parseInvoiceLines('A, x, 10', 0)).toThrow(/Line 1/);
  });
});

import { describe, expect, it } from 'vitest';
import { checkAba, checkAbn, checkBic, checkBsb, checkCaTransit, checkGstin, checkIban, checkIfsc, checkPan, checkSortCode, checkVatNumber, gstinCheckChar, lookupHsn } from './_ids';
import tool from './id-validators';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';

const run = (id: string, src: string) => {
  const m = tool.modes!.find((x) => x.id === id)!;
  return m.run({ input: { src }, files: {}, opt: withDefaults(m), api: {} as any, signal: new AbortController().signal }) as Output;
};

describe('IBAN', () => {
  it('accepts the published examples and rejects a typo', async () => {
    // Examples from the SWIFT IBAN Registry / the European Committee for Banking Standards.
    for (const s of ['GB82 WEST 1234 5698 7654 32', 'DE89370400440532013000', 'FR1420041010050500013M02606', 'NL91ABNA0417164300', 'CH9300762011623852957', 'IBAN BE68 5390 0754 7034']) expect(checkIban(s).valid, s).toBe(true);
    expect(checkIban('GB82WEST12345698765433').valid).toBe(false);
    expect(checkIban('GB82WEST123456987654').detail).toMatch(/22 characters/);
    expect(checkIban('US12345678901234567890').detail).toMatch(/does not use IBANs/);
    expect(checkIban('gb82west12345698765432').normalised).toBe('GB82 WEST 1234 5698 7654 32');
  });
});

describe('BIC, VAT numbers and bank codes', () => {
  it('reads BICs', async () => {
    expect(checkBic('DEUTDEFF').valid).toBe(true);
    expect(checkBic('NWBKGB2LXXX').detail).toMatch(/head office/);
    expect(checkBic('DEUTZZFF').valid).toBe(false);
    expect(checkBic('DEUT DE FF 500').detail).toMatch(/branch 500/);
  });
  it('checks VAT number formats and check digits', async () => {
    expect(checkVatNumber('DE136695976').valid).toBe(true);
    expect(checkVatNumber('DE136695978').valid).toBe(false);
    expect(checkVatNumber('BE0403170701').valid).toBe(true);
    expect(checkVatNumber('BE0403170702').valid).toBe(false);
    expect(checkVatNumber('IT00743110157').valid).toBe(true);
    expect(checkVatNumber('GB980780684').valid).toBe(true);
    expect(checkVatNumber('GB980780685').valid).toBe(false);
    expect(checkVatNumber('FR40303265045').valid).toBe(true);
    expect(checkVatNumber('ATU13585627').valid).toBe(true);
    expect(checkVatNumber('GR094014201').normalised).toBe('EL094014201');
    expect(checkVatNumber('NL123456789B01').detail).toMatch(/not tested/);
    expect(checkVatNumber('XX123').valid).toBe(false);
  });
  it('checks US routing numbers with the 3-7-1 rule', async () => {
    expect(checkAba('011000015').valid).toBe(true); // Federal Reserve Bank of Boston
    expect(checkAba('021000021').valid).toBe(true); // JPMorgan Chase, New York
    expect(checkAba('011000016').valid).toBe(false);
    expect(checkAba('991000015').detail).toMatch(/routing symbol/);
  });
  it('checks ABNs with the ATO rule', async () => {
    // 51 824 753 556 is the ATO's own worked example.
    expect(checkAbn('51 824 753 556').valid).toBe(true);
    expect(checkAbn('51 824 753 557').valid).toBe(false);
  });
  it('formats sort codes, BSBs and Canadian routing numbers', async () => {
    expect(checkSortCode('200000').normalised).toBe('20-00-00');
    expect(checkSortCode('2000').valid).toBe(false);
    expect(checkBsb('062000')).toMatchObject({ valid: true, normalised: '062-000' });
    expect(checkBsb('062000').detail).toMatch(/Commonwealth/);
    expect(checkCaTransit('12345-003')).toMatchObject({ valid: true, normalised: '000312345' });
    expect(checkCaTransit('000312345').detail).toMatch(/Royal Bank/);
  });
});

describe('India identifiers', () => {
  it('computes the GSTIN check character', async () => {
    expect(gstinCheckChar('27AAPFU0939F1Z')).toBe('V');
    expect(checkGstin('27AAPFU0939F1ZV')).toMatchObject({ valid: true });
    expect(checkGstin('27AAPFU0939F1ZV').detail).toMatch(/Maharashtra/);
    expect(checkGstin('27AAPFU0939F1ZX').detail).toMatch(/should be V/);
    expect(checkGstin('88AAPFU0939F1ZV').detail).toMatch(/not a GST state code/);
  });
  it('reads the PAN holder type and the IFSC bank', async () => {
    expect(checkPan('ABCPE1234F').detail).toMatch(/Individual/);
    expect(checkPan('ABCXE1234F').valid).toBe(false);
    expect(checkIfsc('SBIN0000300').detail).toMatch(/State Bank of India/);
    expect(checkIfsc('SBIN1000300').valid).toBe(false);
  });
  it('looks up HSN chapters and SAC headings', async () => {
    expect(lookupHsn('8471')[0]).toMatchObject({ code: '84', kind: 'HSN chapter' });
    expect(lookupHsn('998314')[0]).toMatchObject({ code: '9983', kind: 'SAC heading' });
    expect(lookupHsn('furniture').map((h) => h.code)).toContain('94');
  });
});

describe('the validator screen', () => {
  it('runs every sample and checks a list in bulk', async () => {
    for (const m of tool.modes!) {
      const sample = (m.inputs![0] as { sample: string }).sample;
      const out = await run(m.id, sample);
      expect(['multi', 'table', 'kv']).toContain(out.kind);
    }
    const one = await run('iban-validator', 'DE89370400440532013000');
    expect(one.kind === 'kv' && one.rows[0].label).toBe('Valid');
    const many = await run('gstin-validator', '27AAPFU0939F1ZV\n27AAPFU0939F1ZX');
    expect(many.kind === 'multi' && many.parts[0].title).toBe('Results (1 of 2 valid)');
  });
});

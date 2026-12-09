import { describe, expect, it } from 'vitest';
import { cardNetwork, checkAs, checkCard, checkIban, checkId, ibanLength, ID_BY_ID, ID_TYPES, idTypesFor, luhnValid, maskKeep, verhoeffValid } from './ids';

describe('check digit algorithms', () => {
  it('Luhn and Verhoeff', () => {
    expect(luhnValid('4111111111111111')).toBe(true);
    expect(luhnValid('4111111111111112')).toBe(false);
    expect(luhnValid('79927398713')).toBe(true);
    expect(verhoeffValid('2363')).toBe(true);
    expect(verhoeffValid('2364')).toBe(false);
    expect(verhoeffValid('123451')).toBe(true);
  });
});

describe('payment cards', () => {
  it('names the network from the first digits', () => {
    const net = (d: string) => cardNetwork(d)?.name;
    expect(net('4111111111111111')).toBe('Visa');
    expect(net('5555555555554444')).toBe('Mastercard');
    expect(net('2223003122003222')).toBe('Mastercard');
    expect(net('378282246310005')).toBe('American Express');
    expect(net('6011111111111117')).toBe('Discover');
    expect(net('3530111333300000')).toBe('JCB');
    expect(net('6200000000000005')).toBe('UnionPay');
    expect(net('6522000000000000')).toBe('RuPay');
    expect(net('6070000000000000')).toBe('RuPay');
    expect(net('8172000000000000')).toBe('RuPay');
    expect(net('6500000000000002')).toBe('Discover');
    expect(net('36227206271667')).toBe('Diners Club');
    expect(net('2200000000000004')).toBe('Mir');
    expect(net('9999000000000000')).toBeUndefined();
  });
  it('checks the length for the network and the Luhn digit, and masks to first 6 and last 4', () => {
    const v = checkCard('4111 1111 1111 1111');
    expect(v).toMatchObject({ network: 'Visa', luhn: true, lengthOk: true, valid: true, masked: '411111••••••1111' });
    expect(checkCard('4111 1111 1111 1112')).toMatchObject({ valid: false, luhn: false });
    expect(checkCard('378282246310005').valid).toBe(true);
    const short = checkCard('37828224631000');
    expect(short.valid).toBe(false);
    expect(short.problem).toMatch(/American Express numbers have 15 digits/);
    expect(checkCard('4111-abcd').problem).toMatch(/Only digits/);
  });
});

describe('IBAN', () => {
  it('checks country length, layout and MOD 97', () => {
    expect(ibanLength('DE')).toBe(22);
    expect(ibanLength('GB')).toBe(22);
    expect(ibanLength('NO')).toBe(15);
    expect(ibanLength('SA')).toBe(24);
    expect(checkIban('DE89 3704 0044 0532 0130 00')).toMatchObject({ valid: true, country: 'DE', masked: 'DE••••••••••••••••3000' });
    expect(checkIban('GB82 WEST 1234 5698 7654 32').valid).toBe(true);
    expect(checkIban('DE89 3704 0044 0532 0130 01').problem).toMatch(/MOD 97/);
    expect(checkIban('DE89 3704 0044 0532 0130').problem).toMatch(/22 characters/);
    expect(checkIban('QQ89 3704').problem).toMatch(/not a country/);
  });
});

describe('masking', () => {
  it('keeps separators and the chosen first and last characters', () => {
    expect(maskKeep('2341 2341 2346', 0, 4, 'X')).toBe('XXXX XXXX 2346');
    expect(maskKeep('4111-1111-1111-1111', 6, 4, '*')).toBe('4111-11**-****-1111');
    expect(maskKeep('AB 12 34 56 C', 2, 1)).toBe('AB •• •• •• C');
  });
  it('never shows a short value in full', () => {
    expect(maskKeep('1234', 0, 4, '*')).toBe('**34');
    expect(maskKeep('12', 2, 2, '*')).toBe('*2');
  });
});

/** Valid and invalid examples from the issuers' documentation and the python-stdnum test suite. */
const CASES: [string, string[], string[]][] = [
  ['in-aadhaar', ['2341 2341 2346', '234123412346'], ['234123412347', '123412341234']],
  ['in-pan', ['ACUPA7085R'], ['ABMXA3211G', 'ACUPA0000R']],
  ['us-ssn', ['536-90-4399'], ['666-00-0000', '900-12-3456', '123-00-4567']],
  ['us-itin', ['912-70-1234', '900-50-0000'], ['912-66-1234', '812-70-1234']],
  ['gb-nino', ['AB 12 34 56 C', 'AB123456D'], ['QQ123456C', 'GB123456A', 'AB123456E']],
  ['gb-nhs', ['943 476 5870'], ['9434765871']],
  ['ca-sin', ['123-456-782'], ['999-999-999', '823456785']],
  ['br-cpf', ['390.533.447-05'], ['231.002.999-00', '111.111.111-11']],
  ['br-cnpj', ['16.727.230/0001-97', '12.ABC.345/01DE-35'], ['16.727.230/0001-98']],
  ['za-id', ['7503305044089'], ['8503305044089', '7513305044089']],
  ['sg-nric', ['S1234567D', 'T1234567J', 'F1234567N', 'G1234567X', 'M1234567K'], ['S1234567A', 'A1234567D']],
  ['es-dni', ['54362315-K'], ['54362315Z']],
  ['es-nie', ['X-2482300-W'], ['X-2482300-A']],
  ['it-cf', ['RCCMNL83S18D969H'], ['RCCMNL83S18D969A']],
  ['nl-bsn', ['1112.22.333', '111222333'], ['111252333']],
  ['be-nn', ['85 07 30 033 28', '17 07 30 033 84'], ['12345678901']],
  ['fr-nir', ['2 95 10 99 126 111 93', '253072B07300470', '253072A07300443'], ['295109912611199']],
  ['pl-pesel', ['44051401359'], ['44051401358', '02381307589']],
  ['se-pnr', ['880320-0016', '19880320-0016'], ['880320-0018']],
  ['fi-hetu', ['131052-308T'], ['131052-308U', '310252-308Y']],
  ['de-idnr', ['36 574 261 809'], ['36574261890']],
  ['pt-nif', ['501 964 843'], ['501 964 842']],
  ['ie-pps', ['6433435F', '6433435FT', '6433435FW', '6433435OA', '6433435IH'], ['6433435E']],
  ['no-fnr', ['151086 95088'], ['15108695077']],
  ['cn-ric', ['360426199101010071'], ['360426199101010072', '360426199113010071']],
  ['jp-mynumber', ['6214 9832 0257'], ['6214 9832 0258']],
  ['kr-rrn', ['971013-9019902'], ['971313-9019902']],
  ['mx-curp', ['BOXW310820HNERXN09'], ['BOXW310820HNERXN08', 'BOXW310820HQQRXN09']],
  ['cl-rut', ['76086428-5', '12.531.909-2'], ['12531909-3']],
  ['ar-cuit', ['20-05536168-2'], ['20267565392']],
  ['il-id', ['039337423', '3933742-3'], ['3933742-2']],
  ['tr-tckn', ['17291716060'], ['17291716050', '07291716092']],
  ['ae-eid', ['784-1990-1234567-1'], ['785-1990-1234567-1']],
];

describe('national ID numbers', () => {
  it('has a test for every type, and every example is valid', () => {
    expect(new Set(CASES.map((c) => c[0]))).toEqual(new Set(ID_TYPES.map((t) => t.id)));
    for (const t of ID_TYPES) expect(checkAs(t, t.example), `${t.id} example ${t.example}`).toEqual({ valid: true });
  });
  for (const [id, good, wrong] of CASES) {
    it(id, () => {
      const t = ID_BY_ID.get(id)!;
      for (const v of good) expect(checkAs(t, v), `${id} ${v}`).toEqual({ valid: true });
      for (const v of wrong) expect(checkAs(t, v).valid, `${id} ${v}`).toBe(false);
    });
  }
  it('finds each example in running text with its own pattern', () => {
    for (const t of ID_TYPES) {
      const found = [...`Ref: ${t.example}, thanks.`.matchAll(new RegExp(t.find, 'g'))].map((m) => m[0]);
      expect(found, t.id).toEqual([t.example]);
    }
  });
  it('checks against one type, one country or all of them', () => {
    expect(checkId('2341 2341 2346').map((m) => m.type.id)).toContain('in-aadhaar');
    expect(checkId('536-90-4399', 'US').map((m) => [m.type.id, m.valid])).toEqual([['us-ssn', true], ['us-itin', false]]);
    expect(checkId('S1234567A', 'sg-nric')[0]).toMatchObject({ valid: false, problem: expect.stringMatching(/check digit/) });
    expect(checkId('hello')).toEqual([]);
  });
  it('looks for distinctive types everywhere and bare numbers only for their country', () => {
    const all = idTypesFor('all').map((t) => t.id);
    expect(all).toContain('in-aadhaar');
    expect(all).not.toContain('nl-bsn');
    expect(idTypesFor('NL').map((t) => t.id)).toEqual(['nl-bsn']);
    expect(idTypesFor('off')).toEqual([]);
  });
  it('covers many countries, not one', () => {
    expect(new Set(ID_TYPES.map((t) => t.cc)).size).toBeGreaterThanOrEqual(25);
  });
});

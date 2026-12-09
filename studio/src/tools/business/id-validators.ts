import { defineTool, Idle, type Mode, type Output } from '~/core/types';
import {
  checkAba, checkAbn, checkBic, checkBsb, checkCaTransit, checkGstin, checkIban, checkIfsc, checkPan, checkSortCode, checkVatNumber, lookupHsn, type Check,
} from './_ids';

/** One identifier per line in, a table of results out (and a headline for a single one). */
function checkLines(src: string, fn: (s: string) => Check, what: string): Output {
  const lines = String(src ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Idle(`Enter ${what}`);
  if (lines.length > 50000) throw new Error('Check up to 50,000 lines at a time.');
  const results = lines.map((l) => ({ input: l, ...fn(l) }));
  const valid = results.filter((r) => r.valid).length;
  if (results.length === 1) {
    const r = results[0];
    return { kind: 'kv', hero: true, rows: [{ label: r.valid ? 'Valid' : 'Not valid', value: r.normalised || r.input, hint: r.detail }, { label: 'Checked', value: 'On this device: structure and check digits only. Nothing is looked up online.' }] };
  }
  return { kind: 'multi', parts: [
    { title: `Results (${valid} of ${results.length} valid)`, output: { kind: 'table', columns: ['Input', 'Valid', 'Normalised', 'Details'], rows: results.map((r) => [r.input, r.valid ? 'yes' : 'no', r.normalised, r.detail]), filename: 'checked.csv' } },
    { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Valid', value: String(valid) }, { label: 'Not valid', value: String(results.length - valid) }, { label: 'Lines checked', value: String(results.length) }] } },
  ] };
}

const NOTE_OFFLINE = 'Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.';
const mode = (id: string, name: string, what: string, sample: string, fn: (s: string) => Check, help: Mode['help'], keywords: string[], description: string): Mode => ({
  id, name, description, keywords,
  inputs: [{ id: 'src', kind: 'code', label: `${what}, one per line`, sample }],
  help: { ...help, notes: [...(help?.notes ?? []), NOTE_OFFLINE] },
  run: ({ input }) => checkLines(input.src, fn, what),
});

export default defineTool({
  id: 'id-validators', name: 'Bank and Tax ID Validator', category: 'business', icon: 'BadgeCheck',
  description: 'Check IBAN, BIC/SWIFT, EU VAT numbers, UK sort codes, US routing numbers, Canadian transit numbers, Australian BSB and ABN, and India\'s GSTIN, PAN and IFSC, one at a time or in bulk. Also looks up HSN and SAC codes.',
  keywords: ['validate', 'validator', 'check digit', 'checksum', 'bank details', 'verify'],
  modes: [
    mode('iban-validator', 'IBAN', 'IBANs', 'GB82 WEST 1234 5698 7654 32\nDE89370400440532013000\nFR1420041010050500013M02606\nGB82WEST12345698765433', checkIban,
      { summary: 'Checks International Bank Account Numbers for every country in the SWIFT IBAN Registry: the country code, the length for that country and the mod-97 check digits (ISO 13616). Paste one or thousands, one per line.',
        example: { input: 'GB82 WEST 1234 5698 7654 32', output: 'Valid: GB82 WEST 1234 5698 7654 32' }, notes: ['Spaces and the word IBAN are ignored. The result is grouped in fours, as printed on statements.'] },
      ['iban checker', 'iban check', 'validate iban', 'iban number'], 'Validate IBANs for every IBAN country: length and mod-97 check digits.'),
    mode('bic-validator', 'BIC / SWIFT code', 'BIC or SWIFT codes', 'DEUTDEFF\nNWBKGB2LXXX\nHDFCINBB\nBOFAUS3N', checkBic,
      { summary: 'Checks that a BIC (SWIFT code) has the right shape: 4 characters for the bank, a 2-letter ISO country code, 2 for the location and an optional 3-character branch. BICs have no check digit.' },
      ['swift code', 'bic code', 'swift code checker'], 'Check the format of BIC / SWIFT codes and show bank, country, location and branch.'),
    mode('eu-vat-number', 'EU VAT number', 'VAT numbers', 'DE136695976\nATU13585627\nBE0403170701\nGB980780684\nIT00743110157\nNL123456789B01', checkVatNumber,
      { summary: 'Checks a VAT identification number against the format of its country: the 27 EU states (EL for Greece), XI for Northern Ireland, GB, Switzerland (CHE) and Norway. For Germany, Belgium, France, Italy and the UK it also tests the check digit.',
        notes: ['Whether a number is registered and active can only be confirmed with the EU\'s VIES service or HMRC; this tool does not go online.'] },
      ['vat number check', 'vies', 'vat id validator', 'ust-idnr', 'umsatzsteuer-identifikationsnummer', 'numero tva', 'partita iva'], 'Check EU, UK, Swiss and Norwegian VAT numbers: format, and the check digit for DE, BE, FR, IT and GB.'),
    mode('uk-sort-code', 'UK sort code', 'sort codes', '20-00-00\n401276\n12345', checkSortCode,
      { summary: 'Checks that a UK sort code has 6 digits and writes it as 12-34-56.', notes: ['Banks validate the sort code and account number together with Pay.UK\'s modulus tables, which are not built in, so this is a format check only.'] },
      ['sort code checker', 'uk bank sort code'], 'Check and format UK sort codes.'),
    mode('aba-routing', 'US routing number (ABA)', 'routing numbers', '011000015\n021000021\n123456789', checkAba,
      { summary: 'Checks a 9-digit US ABA routing transit number: the Federal Reserve prefix and the check digit (weights 3, 7 and 1, modulus 10).', example: { input: '011000015', output: 'Valid check digit. Federal Reserve district 1.' } },
      ['routing number', 'aba number', 'rtn', 'routing number checker'], 'Check US ABA routing numbers: prefix and check digit.'),
    mode('canada-transit', 'Canadian transit number', 'routing numbers', '12345-003\n000412345', checkCaTransit,
      { summary: 'Reads a Canadian bank routing number in cheque form (5-digit transit, 3-digit institution) or the 9-digit electronic form, names the major institutions and converts between the two.' },
      ['transit number', 'institution number', 'canada routing number'], 'Read Canadian transit and institution numbers and convert to the electronic format.'),
    mode('au-bsb', 'Australian BSB', 'BSB numbers', '062-000\n033000\n12345', checkBsb,
      { summary: 'Checks that an Australian BSB (bank-state-branch) has 6 digits, writes it as 123-456 and names the major banks from the first two digits.' },
      ['bsb number', 'bsb checker'], 'Check and format Australian BSB numbers.'),
    mode('abn-validator', 'Australian ABN', 'ABNs', '51 824 753 556\n53 004 085 616\n12 345 678 901', checkAbn,
      { summary: 'Checks an 11-digit Australian Business Number with the ATO\'s check-digit rule: subtract 1 from the first digit, weight the digits 10, 1, 3, 5 ... 19, and the total must divide by 89.', example: { input: '51 824 753 556', output: 'Valid ABN check digits.' } },
      ['abn checker', 'abn lookup', 'australian business number'], 'Validate Australian Business Numbers (ABN) with the ATO check-digit rule.'),
    mode('gstin-validator', 'GSTIN (India)', 'GSTINs', '27AAPFU0939F1ZV\n29AAGCB7383J1Z4\n27AAPFU0939F1ZX', checkGstin,
      { summary: 'Checks India\'s 15-character GST identification number: the state code, the PAN inside it and the mod-36 check character, and shows the state and the type of business. Paste a whole column to check a vendor list.',
        example: { input: '27AAPFU0939F1ZV', output: 'Valid check character. State: Maharashtra (27). PAN AAPFU0939F (Firm or LLP).' },
        notes: ['A GSTIN with a valid check character can still be cancelled or suspended. Check its status on the GST portal (services.gst.gov.in) before claiming input tax credit.'] },
      ['gstin validation', 'check gst number', 'gst number verification', 'gstin checker', 'gst number format'], 'Validate Indian GSTINs: state code, PAN and check character.'),
    mode('pan-validator', 'PAN (India)', 'PANs', 'AAPFU0939F\nABCPE1234F\nABCXE1234F', checkPan,
      { summary: 'Checks the format of an Indian Permanent Account Number (5 letters, 4 digits, a letter) and reads the holder type from the 4th letter: P individual, C company, H HUF, F firm or LLP, A AOP, T trust, B BOI, L local authority, J artificial juridical person, G government.' },
      ['pan card validation', 'pan format', 'pan number check'], 'Check the format of Indian PANs and show the holder type.'),
    mode('ifsc-validator', 'IFSC (India)', 'IFSC codes', 'SBIN0000300\nHDFC0000001\nHDFC1000001', checkIfsc,
      { summary: 'Checks the format of an Indian Financial System Code (4-letter bank code, a zero, 6-character branch code) and names the bank for the common bank codes.' },
      ['ifsc code', 'ifsc checker', 'bank ifsc'], 'Check the format of Indian IFSC codes and name the bank.'),
    { id: 'hsn-sac-lookup', name: 'HSN / SAC code lookup', description: 'Find the HSN chapter or SAC heading for a code, or search by words.',
      keywords: ['hsn code finder', 'sac code list', 'hsn code', 'sac code', 'hs code', 'gst hsn'],
      help: {
        summary: 'Looks up the chapter of an HSN code (goods) or the heading of a SAC code (services) used on Indian GST invoices, or searches the chapter and heading names by words. Enter one code or search per line.',
        example: { input: '8471\n998314\nfurniture', output: '84 HSN chapter: Machinery, boilers, mechanical appliances, computers\n9983 SAC heading: Other professional, technical and business services\n94 HSN chapter: Furniture, bedding, lamps, prefabricated buildings' },
        notes: ['This is a small bundled list at chapter (2-digit HSN) and heading (4-digit SAC) level only. It is not the full tariff schedule and does not give GST rates, which depend on the full 6 or 8-digit code. Use the CBIC rate schedules for those.'],
      },
      inputs: [{ id: 'src', kind: 'code', label: 'Codes or words, one per line', sample: '8471\n998314\nfurniture\n6109' }],
      run: ({ input }) => {
        const lines = String(input.src ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (!lines.length) throw new Idle('Enter an HSN or SAC code, or a word');
        const rows: string[][] = [];
        for (const l of lines) {
          const hits = lookupHsn(l);
          if (!hits.length) rows.push([l, '', '', 'No match in the chapter and heading list']);
          for (const h of hits) rows.push([l, h.code, h.kind, h.name]);
        }
        return { kind: 'table', columns: ['Query', 'Code', 'Level', 'Description'], rows, filename: 'hsn-sac.csv' };
      } },
  ],
});

/**
 * Offline checks for bank and tax identifiers: structure and check digits only, never a network lookup.
 * A number that passes is well formed; it may still not exist or not be active.
 */
import { GST_STATES } from '~/tools/_shared/regions/india';

export interface Check { valid: boolean; detail: string; normalised: string }
const clean = (s: string) => String(s ?? '').toUpperCase().replace(/[\s.\-/]/g, '');
const ok = (normalised: string, detail: string): Check => ({ valid: true, detail, normalised });
const bad = (normalised: string, detail: string): Check => ({ valid: false, detail, normalised });

// ---- IBAN (ISO 13616) ------------------------------------------------------------------------------------
/** IBAN length per country, from the SWIFT IBAN Registry. */
export const IBAN_LENGTHS: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BI: 27, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24,
  DE: 22, DJ: 27, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FK: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27,
  GT: 28, HN: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20,
  LU: 20, LV: 21, LY: 25, MC: 27, MD: 24, ME: 22, MK: 19, MN: 20, MR: 27, MT: 31, MU: 30, NI: 28, NL: 18, NO: 15, OM: 23, PK: 24,
  PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, RU: 33, SA: 24, SC: 31, SD: 18, SE: 24, SI: 19, SK: 24, SM: 27, SO: 23, ST: 25,
  SV: 28, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20, YE: 30,
};
/** Remainder of a long digit string (letters as 10 to 35) divided by 97. */
export function mod97(s: string): number {
  let rem = 0;
  for (const ch of s) {
    const v = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem;
}
export function checkIban(raw: string): Check {
  const s = clean(raw).replace(/^IBAN/, '');
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s)) return bad(s, 'An IBAN is a 2-letter country code, 2 check digits and the account number, letters and digits only.');
  const cc = s.slice(0, 2), len = IBAN_LENGTHS[cc];
  if (!len) return bad(s, `${cc} does not use IBANs (not in the SWIFT IBAN Registry).`);
  if (s.length !== len) return bad(s, `${cc} IBANs have ${len} characters; this has ${s.length}.`);
  if (mod97(s.slice(4) + s.slice(0, 4)) !== 1) return bad(s, 'The check digits do not match (mod 97). There is a typo somewhere.');
  return ok(s.replace(/(.{4})/g, '$1 ').trim(), `Valid ${cc} IBAN: check digits ${s.slice(2, 4)}, bank and account ${s.slice(4)}.`);
}

// ---- BIC / SWIFT (ISO 9362) --------------------------------------------------------------------------------
export function checkBic(raw: string): Check {
  const s = clean(raw);
  const m = s.match(/^([A-Z0-9]{4})([A-Z]{2})([A-Z0-9]{2})([A-Z0-9]{3})?$/);
  if (!m) return bad(s, 'A BIC has 8 or 11 characters: 4 for the bank, 2-letter country, 2 for the location, and an optional 3-character branch.');
  const [, bank, cc, loc, branch] = m;
  if (!IBAN_LENGTHS[cc] && !COUNTRY_CODES.has(cc)) return bad(s, `${cc} is not an ISO country code.`);
  const notes = [`bank ${bank}`, `country ${cc}`, `location ${loc}`, branch ? (branch === 'XXX' ? 'head office (XXX)' : `branch ${branch}`) : 'head office'];
  if (loc[1] === '0') notes.push('a test BIC (second location character is 0)');
  return ok(s, `Well formed: ${notes.join(', ')}.`);
}
const COUNTRY_CODES = new Set('AF AX AL DZ AS AD AO AI AQ AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BQ BA BW BV BR IO BN BG BF BI CV KH CM CA KY CF TD CL CN CX CC CO KM CG CD CK CR CI HR CU CW CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FK FO FJ FI FR GF PF TF GA GM GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT HM VA HN HK HU IS IN ID IR IQ IE IM IL IT JM JP JE JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG NU NF MK MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA RE RO RU RW BL SH KN LC MF PM VC WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA GS SS ES LK SD SR SJ SE CH SY TW TJ TZ TH TL TG TK TO TT TN TR TM TC TV UG UA AE GB US UM UY UZ VU VE VN VG VI WF EH YE ZM ZW XK'.split(' '));

// ---- EU VAT numbers (format, and the check digit where noted) ---------------------------------------------
const VAT_FORMATS: Record<string, { re: RegExp; example: string; check?: (d: string) => boolean }> = {
  AT: { re: /^U\d{8}$/, example: 'ATU12345678' },
  BE: { re: /^[01]\d{9}$/, example: 'BE0123456749', check: (d) => 97 - (Number(d.slice(0, 8)) % 97) === Number(d.slice(8)) },
  BG: { re: /^\d{9,10}$/, example: 'BG123456789' },
  CY: { re: /^\d{8}[A-Z]$/, example: 'CY12345678X' },
  CZ: { re: /^\d{8,10}$/, example: 'CZ12345678' },
  DE: { re: /^\d{9}$/, example: 'DE123456788', check: (d) => {
    let p = 10;
    for (let i = 0; i < 8; i++) { let s = (Number(d[i]) + p) % 10; if (s === 0) s = 10; p = (2 * s) % 11; }
    const c = 11 - p;
    return (c === 10 ? 0 : c) === Number(d[8]);
  } },
  DK: { re: /^\d{8}$/, example: 'DK12345678' },
  EE: { re: /^\d{9}$/, example: 'EE123456789' },
  EL: { re: /^\d{9}$/, example: 'EL123456789' },
  ES: { re: /^[A-Z0-9]\d{7}[A-Z0-9]$/, example: 'ESX1234567X' },
  FI: { re: /^\d{8}$/, example: 'FI12345678' },
  FR: { re: /^[A-HJ-NP-Z0-9]{2}\d{9}$/, example: 'FR40303265045', check: (d) => !/^\d{2}/.test(d) || Number(d.slice(0, 2)) === (12 + 3 * (Number(d.slice(2)) % 97)) % 97 },
  HR: { re: /^\d{11}$/, example: 'HR12345678901' },
  HU: { re: /^\d{8}$/, example: 'HU12345678' },
  IE: { re: /^(\d{7}[A-W][A-I]?|\d[A-Z+*]\d{5}[A-W])$/, example: 'IE1234567T' },
  IT: { re: /^\d{11}$/, example: 'IT00743110157', check: (d) => luhn(d) },
  LT: { re: /^(\d{9}|\d{12})$/, example: 'LT123456789' },
  LU: { re: /^\d{8}$/, example: 'LU12345678' },
  LV: { re: /^\d{11}$/, example: 'LV12345678901' },
  MT: { re: /^\d{8}$/, example: 'MT12345678' },
  NL: { re: /^\d{9}B\d{2}$/, example: 'NL123456789B01' },
  PL: { re: /^\d{10}$/, example: 'PL1234567890' },
  PT: { re: /^\d{9}$/, example: 'PT123456789' },
  RO: { re: /^\d{2,10}$/, example: 'RO1234567890' },
  SE: { re: /^\d{10}01$/, example: 'SE123456789701' },
  SI: { re: /^\d{8}$/, example: 'SI12345678' },
  SK: { re: /^\d{10}$/, example: 'SK1234567890' },
  XI: { re: /^(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/, example: 'XI123456789' },
  GB: { re: /^(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/, example: 'GB980780684', check: (d) => {
    if (!/^\d{9}/.test(d)) return true;
    const sum = [8, 7, 6, 5, 4, 3, 2].reduce((a, w, i) => a + w * Number(d[i]), 0) + Number(d.slice(7, 9));
    return sum % 97 === 0 || (sum + 55) % 97 === 0;
  } },
  CH: { re: /^E\d{9}(MWST|TVA|IVA)?$/, example: 'CHE-123.456.789 MWST' },
  NO: { re: /^\d{9}(MVA)?$/, example: 'NO123456789MVA' },
};
export function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}
export function checkVatNumber(raw: string): Check {
  let s = clean(raw);
  if (s.startsWith('GR')) s = `EL${s.slice(2)}`;
  const cc = s.slice(0, 2), body = s.slice(2), f = VAT_FORMATS[cc];
  if (!f) return bad(s, `Start with the country prefix (DE, FR, ATU..., EL for Greece, XI for Northern Ireland, GB, CHE, NO). ${cc} is not one of them.`);
  if (!f.re.test(body)) return bad(s, `Not the ${cc} format. Example: ${f.example}.`);
  if (f.check && !f.check(body)) return bad(s, `The ${cc} format is right but the check digit does not match.`);
  return ok(s, f.check ? `Valid ${cc} VAT number format and check digit.` : `Matches the ${cc} VAT number format. The check digit is not tested for ${cc}; confirm on VIES.`);
}

// ---- UK sort code, US ABA routing, Canadian transit, Australian BSB and ABN ----------------------------------
export function checkSortCode(raw: string): Check {
  const s = String(raw ?? '').replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(s)) return bad(s, 'A UK sort code is 6 digits, written 12-34-56.');
  return ok(`${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4)}`, 'Well formed. UK banks check sort code and account number together with the Pay.UK modulus tables, which are not built in.');
}
export function checkAba(raw: string): Check {
  const s = String(raw ?? '').replace(/[\s-]/g, '');
  if (!/^\d{9}$/.test(s)) return bad(s, 'A US ABA routing number has 9 digits.');
  const p = Number(s.slice(0, 2));
  if (!((p <= 12) || (p >= 21 && p <= 32) || (p >= 61 && p <= 72) || p === 80)) return bad(s, `The first two digits (${s.slice(0, 2)}) are not a Federal Reserve routing symbol (00-12, 21-32, 61-72 or 80).`);
  const w = [3, 7, 1, 3, 7, 1, 3, 7, 1];
  const sum = w.reduce((a, x, i) => a + x * Number(s[i]), 0);
  if (sum % 10) return bad(s, 'The check digit does not match (weights 3, 7, 1).');
  const district = p === 0 ? 'US government' : p <= 12 ? `Federal Reserve district ${p}` : p <= 32 ? `thrift institution, district ${p - 20}` : p <= 72 ? `electronic transaction, district ${p - 60}` : 'traveller\'s cheques';
  return ok(s, `Valid check digit. ${district}.`);
}
const CA_BANKS: Record<string, string> = { '001': 'Bank of Montreal', '002': 'Bank of Nova Scotia', '003': 'Royal Bank of Canada', '004': 'Toronto-Dominion Bank', '006': 'National Bank of Canada', '010': 'CIBC', '016': 'HSBC Bank Canada', '039': 'Laurentian Bank', '177': 'Bank of Canada', '219': 'ATB Financial', '614': 'Tangerine', '815': 'Desjardins' };
export function checkCaTransit(raw: string): Check {
  const t = String(raw ?? '').trim();
  let transit = '', inst = '';
  const paper = t.match(/^(\d{5})[\s-](\d{3})$/);
  const digits = t.replace(/[\s-]/g, '');
  if (paper) { transit = paper[1]; inst = paper[2]; }
  else if (/^0\d{8}$/.test(digits)) { inst = digits.slice(1, 4); transit = digits.slice(4); }
  else if (/^\d{8}$/.test(digits)) { transit = digits.slice(0, 5); inst = digits.slice(5); }
  else return bad(digits, 'Write a Canadian routing number as 12345-001 (transit, institution, as on a cheque) or in the 9-digit electronic form: 0, the 3-digit institution, then the 5-digit transit.');
  const name = CA_BANKS[inst];
  return ok(`0${inst}${transit}`, `Transit ${transit}, institution ${inst}${name ? ` (${name})` : ''}. Electronic form 0${inst}${transit}. There is no check digit.`);
}
const BSB_BANKS: Record<string, string> = { '01': 'ANZ', '03': 'Westpac', '73': 'Westpac', '06': 'Commonwealth Bank', '76': 'Commonwealth Bank', '08': 'NAB', '48': 'Suncorp', '63': 'Bendigo Bank', '11': 'St.George', '33': 'St.George', '12': 'Bank of Queensland', '10': 'BankSA', '93': 'ING', '80': 'Cuscal (credit unions)' };
export function checkBsb(raw: string): Check {
  const s = String(raw ?? '').replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(s)) return bad(s, 'An Australian BSB is 6 digits, written 123-456.');
  const bank = BSB_BANKS[s.slice(0, 2)];
  return ok(`${s.slice(0, 3)}-${s.slice(3)}`, `Well formed${bank ? `: ${bank}` : ''}. There is no check digit; the full BSB list is published by AusPayNet.`);
}
export function checkAbn(raw: string): Check {
  const s = String(raw ?? '').replace(/\s/g, '');
  if (!/^\d{11}$/.test(s)) return bad(s, 'An ABN has 11 digits.');
  const w = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const sum = w.reduce((a, x, i) => a + x * (Number(s[i]) - (i === 0 ? 1 : 0)), 0);
  if (sum % 89) return bad(s, 'The check digits do not match (ATO weights, modulus 89).');
  return ok(`${s.slice(0, 2)} ${s.slice(2, 5)} ${s.slice(5, 8)} ${s.slice(8)}`, 'Valid ABN check digits. Look it up on ABN Lookup to see whether it is active.');
}

// ---- India: GSTIN, PAN, IFSC --------------------------------------------------------------------------------
const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = B36.indexOf(first14[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return B36[(36 - (sum % 36)) % 36];
}
export const PAN_TYPES: Record<string, string> = { P: 'Individual', C: 'Company', H: 'Hindu undivided family (HUF)', F: 'Firm or LLP', A: 'Association of persons (AOP)', T: 'Trust', B: 'Body of individuals (BOI)', L: 'Local authority', J: 'Artificial juridical person', G: 'Government' };
export function checkPan(raw: string): Check {
  const s = clean(raw);
  if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(s)) return bad(s, 'A PAN is 5 letters, 4 digits and a letter, for example ABCPE1234F.');
  const type = PAN_TYPES[s[3]];
  if (!type) return bad(s, `The 4th character (${s[3]}) is not a holder type (P, C, H, F, A, T, B, L, J or G).`);
  return ok(s, `Well formed. Holder type: ${type} (${s[3]}). The 5th letter (${s[4]}) is the first letter of the ${s[3] === 'P' ? 'surname' : 'name'}. PANs have no public check digit.`);
}
export function checkGstin(raw: string): Check {
  const s = clean(raw);
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][A-Z][0-9A-Z]$/.test(s)) return bad(s, 'A GSTIN has 15 characters: 2-digit state code, the 10-character PAN, an entity number, a letter (usually Z) and a check character.');
  const state = GST_STATES[s.slice(0, 2)];
  if (!state) return bad(s, `${s.slice(0, 2)} is not a GST state code.`);
  const pan = checkPan(s.slice(2, 12));
  if (!pan.valid) return bad(s, `The PAN inside (${s.slice(2, 12)}) is not valid: ${pan.detail}`);
  const want = gstinCheckChar(s.slice(0, 14));
  if (want !== s[14]) return bad(s, `The check character should be ${want}, not ${s[14]}. There is a typo somewhere.`);
  return ok(s, `Valid check character. State: ${state} (${s.slice(0, 2)}). PAN ${s.slice(2, 12)} (${PAN_TYPES[s[5]]}). Registration ${s[12]} for this PAN in the state.`);
}
const IFSC_BANKS: Record<string, string> = { SBIN: 'State Bank of India', HDFC: 'HDFC Bank', ICIC: 'ICICI Bank', UTIB: 'Axis Bank', PUNB: 'Punjab National Bank', BARB: 'Bank of Baroda', CNRB: 'Canara Bank', UBIN: 'Union Bank of India', BKID: 'Bank of India', KKBK: 'Kotak Mahindra Bank', IDIB: 'Indian Bank', IOBA: 'Indian Overseas Bank', CBIN: 'Central Bank of India', MAHB: 'Bank of Maharashtra', UCBA: 'UCO Bank', PSIB: 'Punjab & Sind Bank', YESB: 'Yes Bank', INDB: 'IndusInd Bank', IDFB: 'IDFC First Bank', FDRL: 'Federal Bank', RATN: 'RBL Bank', KARB: 'Karnataka Bank', SIBL: 'South Indian Bank', AUBL: 'AU Small Finance Bank', IBKL: 'IDBI Bank', RBIS: 'Reserve Bank of India' };
export function checkIfsc(raw: string): Check {
  const s = clean(raw);
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(s)) return bad(s, 'An IFSC has 11 characters: 4 letters for the bank, a zero, and 6 letters or digits for the branch.');
  const bank = IFSC_BANKS[s.slice(0, 4)];
  return ok(s, `Well formed. Bank code ${s.slice(0, 4)}${bank ? ` (${bank})` : ''}, branch code ${s.slice(5)}. IFSCs have no check digit; the RBI publishes the branch list.`);
}

// ---- HSN chapters and SAC headings (India) ----------------------------------------------------------------
/** The 2-digit HSN chapters (the Harmonized System, as used in India's Customs Tariff). Not the full schedule. */
export const HSN_CHAPTERS: Record<string, string> = {
  '01': 'Live animals', '02': 'Meat and edible meat offal', '03': 'Fish, crustaceans and molluscs', '04': 'Dairy produce, eggs, natural honey',
  '05': 'Other products of animal origin', '06': 'Live trees and plants, cut flowers', '07': 'Edible vegetables, roots and tubers', '08': 'Edible fruit and nuts',
  '09': 'Coffee, tea, mate and spices', '10': 'Cereals', '11': 'Milling products, malt, starches', '12': 'Oil seeds, medicinal plants, straw and fodder',
  '13': 'Lac, gums, resins', '14': 'Vegetable plaiting materials', '15': 'Animal and vegetable fats and oils', '16': 'Preparations of meat and fish',
  '17': 'Sugars and sugar confectionery', '18': 'Cocoa and cocoa preparations', '19': 'Preparations of cereals, flour, starch or milk; bakery products',
  '20': 'Preparations of vegetables, fruit and nuts', '21': 'Miscellaneous edible preparations', '22': 'Beverages, spirits and vinegar',
  '23': 'Food industry residues, animal fodder', '24': 'Tobacco and tobacco substitutes', '25': 'Salt, sulphur, earth and stone, plaster, lime and cement',
  '26': 'Ores, slag and ash', '27': 'Mineral fuels and oils, waxes', '28': 'Inorganic chemicals', '29': 'Organic chemicals', '30': 'Pharmaceutical products',
  '31': 'Fertilisers', '32': 'Tanning and dyeing extracts, paints, varnishes, inks', '33': 'Essential oils, perfumery and cosmetics',
  '34': 'Soap, washing and lubricating preparations, candles', '35': 'Albuminoidal substances, glues, enzymes', '36': 'Explosives, matches, fireworks',
  '37': 'Photographic and cinematographic goods', '38': 'Miscellaneous chemical products', '39': 'Plastics and articles of plastic', '40': 'Rubber and articles of rubber',
  '41': 'Raw hides, skins and leather', '42': 'Leather articles, handbags, travel goods', '43': 'Furskins and artificial fur', '44': 'Wood and articles of wood, charcoal',
  '45': 'Cork', '46': 'Basketware and wickerwork', '47': 'Wood pulp, recovered paper', '48': 'Paper and paperboard', '49': 'Printed books, newspapers, pictures',
  '50': 'Silk', '51': 'Wool and animal hair', '52': 'Cotton', '53': 'Other vegetable textile fibres', '54': 'Man-made filaments', '55': 'Man-made staple fibres',
  '56': 'Wadding, felt, twine and rope', '57': 'Carpets and floor coverings', '58': 'Special woven fabrics, lace, embroidery', '59': 'Coated and laminated textile fabrics',
  '60': 'Knitted or crocheted fabrics', '61': 'Clothing, knitted or crocheted', '62': 'Clothing, not knitted or crocheted', '63': 'Other made-up textile articles, worn clothing',
  '64': 'Footwear', '65': 'Headgear', '66': 'Umbrellas and walking sticks', '67': 'Feathers, artificial flowers, articles of human hair',
  '68': 'Articles of stone, plaster, cement, asbestos, mica', '69': 'Ceramic products', '70': 'Glass and glassware', '71': 'Pearls, precious stones and metals, jewellery, coins',
  '72': 'Iron and steel', '73': 'Articles of iron or steel', '74': 'Copper', '75': 'Nickel', '76': 'Aluminium', '77': '(Reserved)', '78': 'Lead', '79': 'Zinc', '80': 'Tin',
  '81': 'Other base metals, cermets', '82': 'Tools and cutlery of base metal', '83': 'Miscellaneous articles of base metal',
  '84': 'Machinery, boilers, mechanical appliances, computers', '85': 'Electrical machinery and equipment, phones, TV and audio equipment',
  '86': 'Railway locomotives and rolling stock', '87': 'Vehicles other than railway, and parts', '88': 'Aircraft and spacecraft', '89': 'Ships and boats',
  '90': 'Optical, photographic, measuring and medical instruments', '91': 'Clocks and watches', '92': 'Musical instruments', '93': 'Arms and ammunition',
  '94': 'Furniture, bedding, lamps, prefabricated buildings', '95': 'Toys, games and sports equipment', '96': 'Miscellaneous manufactured articles',
  '97': 'Works of art, collectors\' pieces and antiques', '98': 'Project imports, laboratory chemicals, passenger baggage (India only)', '99': 'Services (SAC codes)',
};
/** SAC headings (4 digits, chapter 99) from the GST services classification scheme. */
export const SAC_HEADINGS: Record<string, string> = {
  '9954': 'Construction services', '9961': 'Wholesale trade services', '9962': 'Retail trade services', '9963': 'Accommodation, food and beverage services',
  '9964': 'Passenger transport services', '9965': 'Goods transport services', '9966': 'Rental of transport vehicles with operators', '9967': 'Supporting services in transport',
  '9968': 'Postal and courier services', '9969': 'Electricity, gas, water and other distribution services', '9971': 'Financial and related services',
  '9972': 'Real estate services', '9973': 'Leasing or rental services without operator', '9981': 'Research and development services',
  '9982': 'Legal and accounting services', '9983': 'Other professional, technical and business services (IT, consulting, advertising, architecture)',
  '9984': 'Telecommunications, broadcasting and information supply services', '9985': 'Support services (staffing, security, cleaning, travel agents)',
  '9986': 'Support services to agriculture, forestry, fishing, mining and utilities', '9987': 'Maintenance, repair and installation (except construction)',
  '9988': 'Manufacturing services on physical inputs owned by others (job work)', '9989': 'Other manufacturing services, publishing, printing, material recovery',
  '9991': 'Public administration and compulsory social security', '9992': 'Education services', '9993': 'Human health and social care services',
  '9994': 'Sewage and waste collection, treatment and disposal', '9995': 'Services of membership organisations', '9996': 'Recreational, cultural and sporting services',
  '9997': 'Other services (laundry, beauty, wellness and similar)', '9998': 'Domestic services', '9999': 'Services of extraterritorial organisations',
};
export interface HsnHit { code: string; kind: 'HSN chapter' | 'SAC heading'; name: string }
/** Codes or words, one query: a number looks up its chapter or SAC heading; words search the names. */
export function lookupHsn(q: string): HsnHit[] {
  const s = String(q ?? '').trim();
  if (!s) return [];
  const digits = s.replace(/[\s.]/g, '');
  if (/^\d{2,8}$/.test(digits)) {
    if (digits.startsWith('99') && digits.length >= 4) {
      const h = SAC_HEADINGS[digits.slice(0, 4)];
      return h ? [{ code: digits.slice(0, 4), kind: 'SAC heading', name: h }] : [];
    }
    const c = HSN_CHAPTERS[digits.slice(0, 2)];
    return c ? [{ code: digits.slice(0, 2), kind: 'HSN chapter', name: c }] : [];
  }
  const words = s.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (name: string) => words.every((w) => name.toLowerCase().includes(w));
  return [
    ...Object.entries(HSN_CHAPTERS).filter(([, n]) => match(n)).map(([code, name]) => ({ code, kind: 'HSN chapter' as const, name })),
    ...Object.entries(SAC_HEADINGS).filter(([, n]) => match(n)).map(([code, name]) => ({ code, kind: 'SAC heading' as const, name })),
  ];
}

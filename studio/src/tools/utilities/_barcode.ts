/** Check characters and input rules for linear barcodes. Pure functions. */

/** GS1 check digit for the digits before it (EAN-8, UPC-A, EAN-13, ITF-14). */
export function gs1CheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}

/** The 11 UPC-A digits (without check digit) that six UPC-E digits stand for. */
export function upceToUpcaBody(six: string, numberSystem = '0'): string {
  const d = six, last = d[5];
  const body = '012'.includes(last) ? `${d[0]}${d[1]}${last}0000${d[2]}${d[3]}${d[4]}`
    : last === '3' ? `${d[0]}${d[1]}${d[2]}00000${d[3]}${d[4]}`
    : last === '4' ? `${d[0]}${d[1]}${d[2]}${d[3]}00000${d[4]}`
    : `${d[0]}${d[1]}${d[2]}${d[3]}${d[4]}0000${last}`;
  return numberSystem + body;
}
/** The six UPC-E digits for a 12-digit UPC-A code, or null when the code has no short form. */
export function upcaToUpce(upca: string): string | null {
  if (!/^[01]\d{11}$/.test(upca)) return null;
  const m = upca.slice(1, 6), p = upca.slice(6, 11);
  if (/^\d\d[012]00$/.test(m) && /^00\d{3}$/.test(p)) return `${m[0]}${m[1]}${p.slice(2)}${m[2]}`;
  if (/^\d{3}00$/.test(m) && /^000\d\d$/.test(p)) return `${m.slice(0, 3)}${p.slice(3)}3`;
  if (/^\d{4}0$/.test(m) && /^0000\d$/.test(p)) return `${m.slice(0, 4)}${p[4]}4`;
  if (/^\d{5}$/.test(m) && /^0000[5-9]$/.test(p)) return `${m}${p[4]}`;
  return null;
}
export interface Upce { code: string; upca: string; check: number; added: boolean }
/** UPC-E from 6 digits (number system 0), 7 (number system then 6 digits) or 8 with a check digit, which is verified. */
export function checkUpce(src: string): Upce {
  const d = String(src ?? '').replace(/[\s-]/g, '');
  if (!/^\d+$/.test(d)) throw new Error('UPC-E codes contain digits only.');
  if (![6, 7, 8].includes(d.length)) throw new Error(`UPC-E needs 6, 7 or 8 digits. You entered ${d.length}.`);
  const ns = d.length === 6 ? '0' : d[0], six = d.length === 6 ? d : d.slice(1, 7);
  if (ns !== '0' && ns !== '1') throw new Error('A UPC-E code starts with number system 0 or 1.');
  const body = upceToUpcaBody(six, ns), check = gs1CheckDigit(body);
  if (d.length === 8 && Number(d[7]) !== check) throw new Error(`The check digit is wrong: the last digit should be ${check}, not ${d[7]}.`);
  return { code: `${ns}${six}${check}`, upca: body + check, check, added: d.length !== 8 };
}

const C39 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';
/** The optional Code 39 check character (modulo 43). */
export function code39Check(data: string): string {
  let sum = 0;
  for (const ch of data) { const v = C39.indexOf(ch); if (v < 0) throw new Error(`Code 39 cannot hold "${ch}".`); sum += v; }
  return C39[sum % 43];
}

/** The two Code 93 check characters, C then K (modulo 47). Shift characters show as their value in brackets. */
export function code93Checks(data: string): { c: number; k: number; text: string } {
  const vals = [...data].map((ch) => { const v = C39.indexOf(ch); if (v < 0) throw new Error(`Code 93 cannot hold "${ch}".`); return v; });
  const weigh = (list: number[], max: number) => list.reduceRight((acc, v, i) => acc + v * (((list.length - 1 - i) % max) + 1), 0) % 47;
  const c = weigh(vals, 20), k = weigh([...vals, c], 15);
  const show = (v: number) => (v < 43 ? C39[v] : `[${v}]`);
  return { c, k, text: `${show(c)} ${show(k)}` };
}

/** Luhn (modulo 10) check digit, as used by MSI. */
export function luhnDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) { let v = Number(body[body.length - 1 - i]); if (i % 2 === 0) { v *= 2; if (v > 9) v -= 9; } sum += v; }
  return (10 - (sum % 10)) % 10;
}
/** MSI modulo 11 check digit with IBM weights 2 to 7. */
export function msiMod11(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += Number(body[body.length - 1 - i]) * ((i % 6) + 2);
  return (11 - (sum % 11)) % 11;
}
/** The digits MSI appends for each check scheme. Modulo 11 can give 10, which has no single digit. */
export function msiChecks(body: string, scheme: 'MSI10' | 'MSI11' | 'MSI1010' | 'MSI1110'): string {
  const m11 = () => { const v = msiMod11(body); if (v === 10) throw new Error('This number has a modulo 11 check value of 10, which MSI cannot print. Use the modulo 10 check or change the number.'); return String(v); };
  if (scheme === 'MSI10') return String(luhnDigit(body));
  if (scheme === 'MSI11') return m11();
  if (scheme === 'MSI1010') { const a = String(luhnDigit(body)); return a + luhnDigit(body + a); }
  const a = m11(); return a + luhnDigit(body + a);
}

/**
 * The region layer shared by every regional calculator (sales tax, take-home pay, gratuity).
 *
 * - Each country's rates live in a data module next to this one, with the official source URL and the
 *   date the figures were checked (`Source`). Calculators show "Rates as of <date>" from it.
 * - A calculator offers a Region option built by `regionOption`. Its default is `auto`: the region chosen
 *   last time in any regional calculator (kept in localStorage), otherwise the one in the browser's
 *   language settings (en-IN gives India, de-DE gives Germany), otherwise the first region offered.
 *   Picking a region in one calculator makes it the default for the others.
 */
import type { KvRow, OptionSpec } from '~/core/types';

/** How sure we are of a figure: read on the official site, read on a reputable secondary site, or not checked. */
export type Checked = 'official' | 'secondary' | 'unverified';
export interface Source { label: string; url: string; checked: Checked; note?: string }

export interface Country { code: string; name: string; currency: string; symbol: string; numfmt: 'intl' | 'indian' | 'eu' | 'space' }

const C = (code: string, name: string, currency: string, symbol: string, numfmt: Country['numfmt'] = 'intl'): Country => ({ code, name, currency, symbol, numfmt });
export const COUNTRIES: Record<string, Country> = Object.fromEntries([
  C('IN', 'India', 'INR', '₹', 'indian'),
  C('US', 'United States', 'USD', '$'), C('GB', 'United Kingdom', 'GBP', '£'), C('CA', 'Canada', 'CAD', '$'), C('AU', 'Australia', 'AUD', '$'),
  C('NZ', 'New Zealand', 'NZD', '$'), C('SG', 'Singapore', 'SGD', 'S$'), C('AE', 'United Arab Emirates', 'AED', 'AED '), C('SA', 'Saudi Arabia', 'SAR', 'SAR '),
  C('ZA', 'South Africa', 'ZAR', 'R', 'space'), C('JP', 'Japan', 'JPY', '¥'), C('KR', 'South Korea', 'KRW', '₩'), C('BR', 'Brazil', 'BRL', 'R$', 'eu'),
  C('MX', 'Mexico', 'MXN', '$'), C('PH', 'Philippines', 'PHP', '₱'), C('ID', 'Indonesia', 'IDR', 'Rp', 'eu'), C('MY', 'Malaysia', 'MYR', 'RM'),
  C('TH', 'Thailand', 'THB', '฿'), C('VN', 'Vietnam', 'VND', '₫', 'eu'), C('CH', 'Switzerland', 'CHF', 'CHF '), C('NO', 'Norway', 'NOK', 'kr ', 'space'),
  // EU-27
  C('AT', 'Austria', 'EUR', '€', 'eu'), C('BE', 'Belgium', 'EUR', '€', 'eu'), C('BG', 'Bulgaria', 'EUR', '€', 'space'), C('HR', 'Croatia', 'EUR', '€', 'eu'),
  C('CY', 'Cyprus', 'EUR', '€', 'eu'), C('CZ', 'Czechia', 'CZK', 'Kč ', 'space'), C('DK', 'Denmark', 'DKK', 'kr ', 'eu'), C('EE', 'Estonia', 'EUR', '€', 'space'),
  C('FI', 'Finland', 'EUR', '€', 'space'), C('FR', 'France', 'EUR', '€', 'space'), C('DE', 'Germany', 'EUR', '€', 'eu'), C('GR', 'Greece', 'EUR', '€', 'eu'),
  C('HU', 'Hungary', 'HUF', 'Ft ', 'space'), C('IE', 'Ireland', 'EUR', '€'), C('IT', 'Italy', 'EUR', '€', 'eu'), C('LV', 'Latvia', 'EUR', '€', 'space'),
  C('LT', 'Lithuania', 'EUR', '€', 'space'), C('LU', 'Luxembourg', 'EUR', '€', 'eu'), C('MT', 'Malta', 'EUR', '€'), C('NL', 'Netherlands', 'EUR', '€', 'eu'),
  C('PL', 'Poland', 'PLN', 'zł ', 'space'), C('PT', 'Portugal', 'EUR', '€', 'space'), C('RO', 'Romania', 'RON', 'lei ', 'eu'), C('SK', 'Slovakia', 'EUR', '€', 'space'),
  C('SI', 'Slovenia', 'EUR', '€', 'eu'), C('ES', 'Spain', 'EUR', '€', 'eu'), C('SE', 'Sweden', 'SEK', 'kr ', 'space'),
].map((c) => [c.code, c]));

export const EU27 = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];

/** Language-only locales that point at one country. */
const BY_LANGUAGE: Record<string, string> = {
  hi: 'IN', bn: 'IN', ta: 'IN', te: 'IN', mr: 'IN', gu: 'IN', kn: 'IN', ml: 'IN', pa: 'IN',
  de: 'DE', fr: 'FR', it: 'IT', es: 'ES', nl: 'NL', pl: 'PL', pt: 'PT', sv: 'SE', da: 'DK', fi: 'FI', cs: 'CZ', sk: 'SK', sl: 'SI', hu: 'HU',
  ro: 'RO', bg: 'BG', hr: 'HR', el: 'GR', et: 'EE', lv: 'LV', lt: 'LT', mt: 'MT', nb: 'NO', nn: 'NO', no: 'NO',
  ja: 'JP', ko: 'KR', th: 'TH', vi: 'VN', id: 'ID', ms: 'MY', fil: 'PH', tl: 'PH', ar: 'AE',
};

const KEY = 'devvy:region';
const storage = (): Storage | undefined => { try { return typeof localStorage === 'undefined' ? undefined : localStorage; } catch { return undefined; } };

/** Countries in the browser's language settings, most preferred first ("en-IN" gives IN). */
export function localeCountries(langs: readonly string[] = typeof navigator === 'undefined' ? [] : (navigator.languages?.length ? navigator.languages : [navigator.language])): string[] {
  const out: string[] = [];
  for (const l of langs) {
    if (!l) continue;
    const [lang, ...rest] = l.split(/[-_]/);
    const region = rest.find((p) => /^[A-Za-z]{2}$/.test(p))?.toUpperCase();
    const code = region === 'UK' ? 'GB' : region === 'EL' ? 'GR' : region ?? BY_LANGUAGE[lang.toLowerCase()];
    if (code && !out.includes(code)) out.push(code);
  }
  return out;
}

/** The region last picked in a regional calculator, if any. */
export const rememberedRegion = (): string | undefined => storage()?.getItem(KEY) ?? undefined;
export function rememberRegion(code: string) {
  if (!code || code === 'auto') return;
  try { if (storage()?.getItem(KEY) !== code) storage()?.setItem(KEY, code); } catch { /* storage blocked */ }
}

/**
 * The region a calculator should use. `value` is the option's value; `auto` resolves to the remembered region,
 * then the locale's country, then the first region the calculator offers. A region the calculator does not
 * offer falls through the same way.
 */
export function resolveRegion(value: unknown, offered: readonly string[]): string {
  const v = String(value ?? 'auto');
  if (v !== 'auto' && offered.includes(v)) return v;
  const remembered = rememberedRegion();
  if (remembered && offered.includes(remembered)) return remembered;
  for (const c of localeCountries()) if (offered.includes(c)) return c;
  return offered[0];
}

export const countryName = (code: string) => COUNTRIES[code]?.name ?? code;

/** The Region option for a calculator offering these countries (in this order; sorted by name after the first `pinned`). */
export function regionOption(offered: readonly string[], o: { id?: string; label?: string; help?: string; extra?: { value: string; label: string }[] } = {}): OptionSpec {
  return {
    id: o.id ?? 'region', label: o.label ?? 'Region', kind: 'select', default: 'auto',
    help: o.help ?? 'Starts on the region you picked last time, or the one in your browser\'s language settings. Your choice is remembered for the other regional calculators.',
    choices: [{ value: 'auto', label: 'Automatic (last used, or from your language settings)' },
      ...offered.map((c) => ({ value: c, label: COUNTRIES[c]?.name ?? c })), ...(o.extra ?? [])],
  };
}

/** Resolves the Region option and remembers an explicit choice. */
export function useRegion(opt: Record<string, any>, offered: readonly string[], id = 'region'): string {
  const code = resolveRegion(opt[id], offered);
  if (opt[id] && opt[id] !== 'auto' && offered.includes(opt[id])) rememberRegion(opt[id]);
  return code;
}

/** "9 December 2026" from "2026-12-09". */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${d} ${months[m - 1]} ${y}`;
}

const CHECKED: Record<Checked, string> = {
  official: 'checked on the official site',
  secondary: 'checked on a secondary source; confirm on the official site',
  unverified: 'not checked against an official source; confirm before relying on it',
};

/** The rows every regional result ends with: the date the rates were checked and where they come from. */
export function ratesRows(asOf: string, sources: Source[], auto?: { code: string; chosen: unknown }): KvRow[] {
  const rows: KvRow[] = [];
  if (auto && (auto.chosen ?? 'auto') === 'auto') rows.push({ label: 'Region', value: countryName(auto.code), hint: 'Picked automatically. Change it under Region.' });
  rows.push({ label: 'Rates as of', value: longDate(asOf), hint: 'Check the official source before you file or pay. Rates change with each budget.' });
  for (const s of sources) rows.push({ label: `Source: ${s.label}`, value: s.url, hint: `${CHECKED[s.checked]}${s.note ? `. ${s.note}` : ''}` });
  return rows;
}

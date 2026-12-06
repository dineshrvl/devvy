import * as OTPAuth from 'otpauth';

export interface TotpConfig { secret: string; issuer: string; account: string; digits: number; period: number; algorithm: 'SHA1' | 'SHA256' | 'SHA512' }
export const DEFAULT_TOTP: TotpConfig = { secret: '', issuer: 'Devvy', account: 'user@example.com', digits: 6, period: 30, algorithm: 'SHA1' };

/** Tidy a Base32 secret as typed or pasted: no spaces or dashes, upper case, no padding. */
export const cleanSecret = (s: string) => s.replace(/[\s-]+/g, '').replace(/=+$/, '').toUpperCase();
export function secretError(s: string): string | null {
  const c = cleanSecret(s);
  if (!c) return 'Enter a secret or generate one.';
  if (/[^A-Z2-7]/.test(c)) return 'A secret is Base32: letters A to Z and digits 2 to 7 only.';
  if (c.length < 8) return 'The secret is too short. Use at least 16 characters.';
  return null;
}
export function newSecret(bytes = 20): string { return new OTPAuth.Secret({ size: bytes }).base32; }

function make(c: TotpConfig) {
  return new OTPAuth.TOTP({ issuer: c.issuer || undefined, label: c.account || 'account', algorithm: c.algorithm, digits: c.digits, period: c.period, secret: OTPAuth.Secret.fromBase32(cleanSecret(c.secret)) });
}
/** The code for a moment in time, with how long it stays valid. */
export function totpAt(c: TotpConfig, nowMs = Date.now()): { code: string; next: string; previous: string; remaining: number; counter: number } {
  const t = make(c), p = c.period * 1000;
  return {
    code: t.generate({ timestamp: nowMs }), next: t.generate({ timestamp: nowMs + p }), previous: t.generate({ timestamp: nowMs - p }),
    remaining: c.period - (Math.floor(nowMs / 1000) % c.period), counter: Math.floor(nowMs / p),
  };
}
export const totpUri = (c: TotpConfig) => make(c).toString();
/** Is this the current code, or the one just before or after it? Returns the step offset or null. */
export function checkCode(c: TotpConfig, token: string, nowMs = Date.now()): number | null {
  return make(c).validate({ token: token.replace(/\s+/g, ''), timestamp: nowMs, window: 1 });
}
export function parseUri(uri: string): TotpConfig {
  let u: OTPAuth.TOTP | OTPAuth.HOTP;
  try { u = OTPAuth.URI.parse(uri.trim()); } catch { throw new Error('This is not a valid otpauth:// address.'); }
  if (!(u instanceof OTPAuth.TOTP)) throw new Error('This address is for a counter-based code (HOTP). Only time-based codes are supported here.');
  return { secret: u.secret.base32, issuer: u.issuer ?? '', account: u.label ?? '', digits: u.digits, period: u.period, algorithm: u.algorithm as TotpConfig['algorithm'] };
}
export const groupCode = (code: string) => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code.length === 8 ? `${code.slice(0, 4)} ${code.slice(4)}` : code);

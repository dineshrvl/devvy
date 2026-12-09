/**
 * White-labelling (Enterprise). A company's name, logo and accent colour replace Devvy's in the app.
 *
 * A brand is a signed token (Ed25519, like licences and tool packs) so it cannot be made up:
 *  - built in: VITE_BRAND_TOKEN at build time, for the custom-branded builds we make for a customer;
 *  - imported: in Settings, which takes effect only on an Enterprise licence.
 * Body: { typ: 'brand', kid, org, name, accent: '#rrggbb', logo?: data:image/(svg+xml|png);base64,…,
 *         hideDevvy?: boolean, supportUrl?: https://… }
 */
import { create } from 'zustand';
import { devvyKeys, unb64u, type KeySet } from '~/toolpacks/verify';
import { productName } from './edition';

export const BRAND_CONTEXT = 'devvy-studio-brand-v1.';
const KEY = 'devvy.brand';

export interface Brand { org: string; name: string; accent?: string; logo?: string; hideDevvy: boolean; supportUrl?: string; builtIn: boolean }
export class BrandError extends Error {}

const HEX = /^#[0-9a-f]{6}$/i;
const LOGO = /^data:image\/(svg\+xml|png);base64,[A-Za-z0-9+/=]+$/;

export function validateBrand(p: any, builtIn = false): Brand {
  const bad = (why: string): never => { throw new BrandError(`This branding file is not valid: ${why}.`); };
  if (!p || typeof p !== 'object' || p.typ !== 'brand') bad('it is not a branding file');
  if (typeof p.org !== 'string' || !p.org.trim()) bad('no organisation');
  if (typeof p.name !== 'string' || !p.name.trim()) bad('no product name');
  if (p.accent !== undefined && (typeof p.accent !== 'string' || !HEX.test(p.accent))) bad('the accent is not a #rrggbb colour');
  if (p.logo !== undefined && (typeof p.logo !== 'string' || !LOGO.test(p.logo) || p.logo.length > 140_000)) bad('the logo must be a PNG or SVG data URL under 100 KB');
  if (p.supportUrl !== undefined && (typeof p.supportUrl !== 'string' || !/^https:\/\/[^\s]+$/.test(p.supportUrl))) bad('the support link must be https');
  return { org: p.org.slice(0, 80), name: p.name.slice(0, 40), accent: p.accent, logo: p.logo, hideDevvy: p.hideDevvy === true, supportUrl: p.supportUrl, builtIn };
}

export async function verifyBrand(token: string, keys: KeySet = devvyKeys(), builtIn = false): Promise<Brand> {
  const parts = token.trim().split('.');
  if (parts.length !== 2) throw new BrandError('This is not a branding file.');
  let body: Uint8Array; let sig: Uint8Array; let raw: any;
  try { body = unb64u(parts[0]); sig = unb64u(parts[1]); raw = JSON.parse(new TextDecoder().decode(body)); }
  catch { throw new BrandError('This is not a branding file.'); }
  const pub = raw && Object.prototype.hasOwnProperty.call(keys, String(raw.kid)) ? keys[String(raw.kid)] : undefined;
  if (!pub) throw new BrandError('This branding file was signed with a key this version does not know.');
  const ctx = new TextEncoder().encode(BRAND_CONTEXT);
  const msg = new Uint8Array(ctx.length + body.length); msg.set(ctx); msg.set(body, ctx.length);
  let ok = false;
  try {
    const key = await crypto.subtle.importKey('raw', unb64u(pub) as BufferSource, { name: 'Ed25519' }, false, ['verify']);
    ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, sig as BufferSource, msg as BufferSource);
  } catch { ok = false; }
  if (!ok) throw new BrandError('This branding file has been altered or is not genuine.');
  return validateBrand(raw, builtIn);
}

/** '#10b981' -> '16 185 129', the form the app's CSS colour variables use. */
export const hexToRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

interface BrandState {
  brand: Brand | null;
  /** An imported brand waiting for an Enterprise licence. */
  pending: Brand | null;
  load(enterprise: boolean): Promise<void>;
  importToken(token: string, enterprise: boolean): Promise<Brand>;
  clear(): void;
}

const builtInToken = (): string => String((import.meta as any).env?.VITE_BRAND_TOKEN ?? '');

export const useBrand = create<BrandState>((set) => ({
  brand: null, pending: null,
  async load(enterprise) {
    const built = builtInToken();
    if (built) { try { set({ brand: await verifyBrand(built, devvyKeys(), true) }); return; } catch { /* a bad build token is ignored */ } }
    const saved = localStorage.getItem(KEY);
    if (!saved) { set({ brand: null, pending: null }); return; }
    try {
      const b = await verifyBrand(saved);
      set(enterprise ? { brand: b, pending: null } : { brand: null, pending: b });
    } catch { localStorage.removeItem(KEY); set({ brand: null, pending: null }); }
  },
  async importToken(token, enterprise) {
    const b = await verifyBrand(token);
    localStorage.setItem(KEY, token.trim());
    set(enterprise ? { brand: b, pending: null } : { brand: null, pending: b });
    return b;
  },
  clear() { localStorage.removeItem(KEY); set((s) => ({ brand: s.brand?.builtIn ? s.brand : null, pending: null })); },
}));

/** Apply the brand to the page: title, accent colour. Returns the name to show. */
export function applyBrand(brand: Brand | null): string {
  const name = brand?.name ?? productName();
  if (typeof document !== 'undefined') {
    document.title = name;
    const root = document.documentElement.style;
    if (brand?.accent) root.setProperty('--accent', hexToRgb(brand.accent));
    else root.removeProperty('--accent');
  }
  return name;
}

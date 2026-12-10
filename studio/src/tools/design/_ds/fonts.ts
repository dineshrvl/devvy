/**
 * Fonts for Design Studio: 32 families under the SIL Open Font License, bundled from @fontsource as latin
 * woff2 files (regular and bold). A file is fetched only when a design first uses it. The device's own fonts
 * can be added too where the browser has the Local Font Access API.
 */
import { FONT_FILES } from './fontFiles';
import type { Design } from './model';

export type FontCat = 'sans' | 'serif' | 'display' | 'script' | 'system' | 'local';
export interface FontInfo { id: string; family: string; cat: FontCat; weights: number[]; stack: string; bundled: boolean }

const FALLBACK: Record<FontCat, string> = {
  sans: 'system-ui, sans-serif', serif: 'Georgia, serif', display: 'Impact, sans-serif', script: 'cursive', system: 'sans-serif', local: 'sans-serif',
};
const q = (f: string) => (/^[\w-]+$/.test(f) ? f : `"${f}"`);

export const FONTS: FontInfo[] = [
  ...FONT_FILES.map((f) => ({ id: f.id, family: f.family, cat: f.cat, weights: Object.keys(f.files).map(Number), stack: `${q(f.family)}, ${FALLBACK[f.cat]}`, bundled: true })),
  { id: 'system-sans', family: 'System sans-serif', cat: 'system', weights: [400, 700], stack: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif', bundled: false },
  { id: 'system-serif', family: 'System serif', cat: 'system', weights: [400, 700], stack: 'Georgia, Cambria, "Times New Roman", serif', bundled: false },
  { id: 'system-mono', family: 'System monospace', cat: 'system', weights: [400, 700], stack: 'ui-monospace, Menlo, Consolas, monospace', bundled: false },
];
const BY_ID = new Map(FONTS.map((f) => [f.id, f]));

/** Font ids a design may use: a bundled or system font, or `local:<family>` for a font on this device. */
export function fontInfo(id: string): FontInfo {
  const known = BY_ID.get(id);
  if (known) return known;
  if (id.startsWith('local:')) { const family = id.slice(6); return { id, family, cat: 'local', weights: [400, 700], stack: `${q(family)}, sans-serif`, bundled: false }; }
  return BY_ID.get('inter')!;
}
export const isKnownFont = (id: string) => BY_ID.has(id) || id.startsWith('local:');
export const fontStack = (id: string) => fontInfo(id).stack;

/** The bundled file closest to a weight, following the CSS matching rules for two faces (400 and 700). */
export function fileFor(id: string, weight: number): { url: string; weight: number } | null {
  const f = FONT_FILES.find((x) => x.id === id);
  if (!f) return null;
  const want = weight > 500 && f.files[700] ? 700 : 400;
  const url = f.files[want] ?? f.files[400] ?? f.files[700];
  return url ? { url, weight: f.files[want] ? want : 400 } : null;
}

const loading = new Map<string, Promise<boolean>>();
/** Make a bundled font ready for drawing on screen (FontFace). Resolves false where fonts cannot load (tests). */
export function loadFont(id: string, weight = 400): Promise<boolean> {
  const file = fileFor(id, weight);
  if (!file) return Promise.resolve(false);
  const key = `${id}@${file.weight}`;
  let p = loading.get(key);
  if (!p) {
    p = (async () => {
      if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return false;
      try {
        const face = new FontFace(fontInfo(id).family, `url(${file.url}) format("woff2")`, { weight: String(file.weight), style: 'normal' });
        await face.load();
        document.fonts.add(face);
        return true;
      } catch { return false; }
    })();
    loading.set(key, p);
  }
  return p;
}

/** Every font and weight the text of a design uses (tables and charts too). */
export function usedFonts(d: Pick<Design, 'pages'>): { id: string; weight: number }[] {
  const seen = new Map<string, { id: string; weight: number }>();
  const add = (id: string, weight: number) => { const k = `${id}@${weight > 500 ? 700 : 400}`; if (!seen.has(k)) seen.set(k, { id, weight: weight > 500 ? 700 : 400 }); };
  for (const p of d.pages) for (const e of p.els) {
    if (e.type === 'text') add(e.font, e.weight);
    else if (e.type === 'table') { add(e.font, 400); if (e.header) add(e.font, 700); }
    else if (e.type === 'chart') add(e.font, 400);
  }
  return [...seen.values()];
}
export const loadFonts = (d: Pick<Design, 'pages'>) => Promise.all(usedFonts(d).map((f) => loadFont(f.id, f.weight)));

const bytes = new Map<string, Promise<ArrayBuffer>>();
/** The woff2 bytes of a bundled font (for embedding in SVG and PDF exports). */
export function fontBytes(id: string, weight: number): Promise<ArrayBuffer> | null {
  const file = fileFor(id, weight);
  if (!file) return null;
  let p = bytes.get(file.url);
  if (!p) { p = fetch(file.url).then((r) => { if (!r.ok) throw new Error(`Could not load the font ${fontInfo(id).family}.`); return r.arrayBuffer(); }); bytes.set(file.url, p); }
  return p;
}

const b64 = (buf: ArrayBuffer) => {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
/** @font-face rules with the bundled fonts a design uses inlined, so an SVG or a rasterised page draws with them. */
export async function fontFaceCss(d: Pick<Design, 'pages'>): Promise<string> {
  const rules: string[] = [];
  for (const f of usedFonts(d)) {
    const file = fileFor(f.id, f.weight), p = fontBytes(f.id, f.weight);
    if (!file || !p) continue;
    try {
      const data = b64(await p);
      rules.push(`@font-face{font-family:${q(fontInfo(f.id).family)};font-weight:${file.weight};font-style:normal;src:url(data:font/woff2;base64,${data}) format("woff2")}`);
    } catch { /* the export falls back to the font stack */ }
  }
  return [...new Set(rules)].join('');
}

/** Font families on this device (Chrome and Edge ask permission first). Empty where the API is missing. */
export async function deviceFonts(): Promise<string[]> {
  const w = window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> };
  if (!w.queryLocalFonts) return [];
  const list = await w.queryLocalFonts();
  return [...new Set(list.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
}
export const canUseDeviceFonts = () => typeof window !== 'undefined' && 'queryLocalFonts' in window;

import type { ApiClient } from '~/platform/api';

export interface HtmlPdfOptions {
  pageSize?: 'A3' | 'A4' | 'A5' | 'Letter' | 'Legal' | 'Tabloid';
  landscape?: boolean;
  marginMm?: number;
  /** Allow scripts in the document to run before printing. Off by default. */
  javascript?: boolean;
  /** Leave size and margins to the document's own @page rules. */
  useCssPage?: boolean;
}

let engine: { at: number; ok: boolean } | null = null;

/** Whether the backend has a browser engine for PDF output. Cached for 30 seconds. */
export async function hasPdfEngine(api: ApiClient): Promise<boolean> {
  if (engine && Date.now() - engine.at < 30_000) return engine.ok;
  let ok = false;
  try { ok = !!(await api.json<{ available: boolean }>('GET', '/studio/html/engine')).available; } catch { ok = false; }
  engine = { at: Date.now(), ok };
  return ok;
}

/**
 * Print HTML to PDF with the backend's browser engine: real selectable text, every script
 * and font, CSS print rules and page breaks, exactly like a browser's "Save as PDF".
 *
 * Returns null when the backend or its browser engine is not available, so the caller can
 * fall back to on-device rendering. Throws for real rendering errors.
 */
export async function htmlToPdf(api: ApiClient, html: string, opts: HtmlPdfOptions = {}, signal?: AbortSignal): Promise<Blob | null> {
  if (!(await hasPdfEngine(api))) return null;
  const res = await fetch(`${api.base}/api/studio/html/to-pdf`, {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      html, page_size: opts.pageSize ?? 'A4', landscape: !!opts.landscape, margin_mm: opts.marginMm ?? 15,
      javascript: !!opts.javascript, use_css_page: !!opts.useCssPage,
    }),
  }).catch((e) => { if ((e as Error)?.name === 'AbortError') throw e; return null; });
  if (!res) { engine = null; return null; }
  if (res.status === 501) { engine = { at: Date.now(), ok: false }; return null; }
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); if (typeof j?.detail === 'string') detail = j.detail; } catch { /* not json */ }
    throw new Error(detail);
  }
  return res.blob();
}

const fontCache = new Map<string, string>();
async function fontBase64(file: string): Promise<string> {
  const hit = fontCache.get(file);
  if (hit) return hit;
  const res = await fetch(`${import.meta.env.BASE_URL}fonts/${file}`);
  if (!res.ok) throw new Error(`Font ${file} could not be loaded.`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b64 = btoa(bin);
  fontCache.set(file, b64);
  return b64;
}

/**
 * For on-device PDF output with jsPDF: registers Noto Sans (regular, bold, italic) so
 * currency symbols and Latin, Greek and Cyrillic text are drawn correctly instead of "?".
 * After this, use `doc.setFont('NotoSans', 'normal' | 'bold' | 'italic')`.
 * Complex scripts (Devanagari, Arabic, CJK) still need the backend engine.
 */
export async function useNotoSans(doc: { addFileToVFS(name: string, data: string): unknown; addFont(file: string, family: string, style: string): unknown }): Promise<void> {
  for (const [file, style] of [['NotoSans-Regular.ttf', 'normal'], ['NotoSans-Bold.ttf', 'bold'], ['NotoSans-Italic.ttf', 'italic']] as const) {
    doc.addFileToVFS(file, await fontBase64(file));
    doc.addFont(file, 'NotoSans', style);
  }
}

/** True when every character is covered by the bundled Noto Sans (Latin, Greek, Cyrillic, common symbols). */
export function notoSansCovers(text: string): boolean {
  // eslint-disable-next-line no-control-regex
  return /^[\u0000-ԯḀ-῿ -⁯₠-₿℀-⅏←-⇿∀-⋿■-◿]*$/.test(text);
}

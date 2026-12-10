/**
 * Tesseract on this device: tesseract.js (Apache-2.0) and its WebAssembly core, served from this app's
 * own address (runtimes/tesseract/<version>/, put there by scripts/runtimes.mjs in the hosted web app
 * and the mobile app). Nothing is fetched until the first recognition; the browser then keeps the
 * files (HTTP cache) and the language model (IndexedDB), so later runs start at once and offline.
 */
import type { OcrEngine } from './_imageOcr';
import { languageName } from './_ocrLangs';

/** Pinned in scripts/runtimes.mjs (TESSERACT.version). */
export const TESSERACT_VERSION = '7.0.0';
export const ocrBase = () => `${(import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/')}runtimes/tesseract/${TESSERACT_VERSION}/`;

interface Manifest { version: string; languages: string[]; firstUse: number }
interface TessWorker {
  setParameters(p: Record<string, string>): Promise<unknown>;
  recognize(image: Blob, o?: Record<string, unknown>, out?: Record<string, boolean>): Promise<{ data: { text: string; tsv: string | null; pdf: Uint8Array | number[] | null } }>;
  terminate(): Promise<unknown>;
}

let manifest: Promise<Manifest | null> | null = null;
export function ocrManifest(): Promise<Manifest | null> {
  manifest ??= fetch(`${ocrBase()}manifest.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return manifest;
}

const NOT_HERE = 'Text recognition on this device is not part of this build. Start the Devvy desktop app (its engine reads text with Tesseract), or use the web app or the mobile app.';
let current: { lang: string; worker: Promise<TessWorker> } | null = null;

async function workerFor(lang: string): Promise<TessWorker> {
  if (current?.lang === lang) return current.worker;
  const old = current;
  const base = ocrBase();
  const worker = (async () => {
    if (old) await (await old.worker.catch(() => null))?.terminate();
    const mod = await import(/* @vite-ignore */ `${base}tesseract.esm.min.js`);
    const T = (mod.default ?? mod) as { createWorker(l: string, oem: number, o: Record<string, unknown>): Promise<TessWorker> };
    return T.createWorker(lang, 1, { workerPath: `${base}worker.min.js`, corePath: base, langPath: `${base}lang`, workerBlobURL: false, gzip: true, cacheMethod: 'write' });
  })();
  current = { lang, worker };
  worker.catch(() => { if (current?.worker === worker) current = null; });
  return worker;
}

export async function deviceEngine(lang: string): Promise<OcrEngine> {
  const m = await ocrManifest();
  if (!m) throw new Error(NOT_HERE);
  const missing = lang.split('+').filter((l) => !m.languages.includes(l));
  if (missing.length) {
    throw new Error(`On this device Tesseract reads ${m.languages.map(languageName).join(', ')}. ${missing.map(languageName).join(', ')} needs the Devvy desktop app, whose engine can download any of more than 120 languages.`);
  }
  return {
    kind: 'device', languages: m.languages,
    async recognise(image, o, signal) {
      signal.throwIfAborted();
      let w: TessWorker;
      try { w = await workerFor(lang); }
      catch (e) { throw new Error(`The text recognition engine could not be loaded on this device (${(e as Error)?.message || 'unknown error'}). Check the connection for the first use (about ${Math.round(m.firstUse / 1e6)} MB), then try again.`); }
      await w.setParameters({ tessedit_pageseg_mode: String(o.psm) });
      const stop = () => { void w.terminate(); if (current?.lang === lang) current = null; };
      signal.addEventListener('abort', stop, { once: true });
      try {
        const { data } = await w.recognize(image, {}, { text: true, tsv: true, pdf: o.pdf });
        signal.throwIfAborted();
        return { text: data.text ?? '', tsv: data.tsv ?? '', pdf: data.pdf ? Uint8Array.from(data.pdf as ArrayLike<number>) : undefined };
      } finally { signal.removeEventListener('abort', stop); }
    },
  };
}

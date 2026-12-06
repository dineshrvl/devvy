import { describe, expect, it } from 'vitest';
import tool, { OCR_LANGUAGES, pickLanguage } from './ocr';
import { asFile, makePdf, run } from './_testkit';

describe('pdf ocr', () => {
  it('checks the chosen language against what the backend has', () => {
    expect(pickLanguage({ lang: 'eng' }, ['eng', 'osd'])).toBe('eng');
    expect(pickLanguage({ lang: 'other', codes: 'eng, deu' }, ['eng', 'deu'])).toBe('eng+deu');
    expect(pickLanguage({ lang: 'other', codes: ' chi_sim ' }, ['chi_sim'])).toBe('chi_sim');
    expect(() => pickLanguage({ lang: 'deu' }, ['eng', 'osd', 'snum'])).toThrow(/no data for "deu"\. Installed: eng\./);
    expect(() => pickLanguage({ lang: 'other', codes: 'eng;rm -rf' }, ['eng'])).toThrow(/letters only/);
    expect(() => pickLanguage({ lang: 'other', codes: '' }, ['eng'])).toThrow(/Enter a language code/);
    expect(OCR_LANGUAGES.at(-1)!.value).toBe('other');
  });
  it('offers both jobs as backend modes with a language option', () => {
    expect(tool.modes!.map((m) => [m.id, m.runsOn])).toEqual([['pdf-ocr', 'backend'], ['pdf-ocr-text', 'backend']]);
    for (const m of tool.modes!) expect(m.options!.some((o) => o.id === 'lang' && o.kind === 'select')).toBe(true);
  });
  it('explains a missing engine or backend before doing any work', async () => {
    const f = { file: [asFile(await makePdf(1))] };
    await expect(run(tool, 'pdf-ocr', f, { lang: 'eng' })).rejects.toThrow(/no backend in tests/);
    const none = { json: async () => ({ available: false, languages: [] }) };
    await expect(run(tool, 'pdf-ocr', f, { lang: 'eng' }, none)).rejects.toThrow(/Tesseract is not installed/);
    const some = { json: async () => ({ available: true, languages: ['eng', 'osd'] }) };
    await expect(run(tool, 'pdf-ocr-text', f, { lang: 'fra' }, some)).rejects.toThrow(/no data for "fra"/);
  });
});

import { readyLanguage, wantedLanguages } from './ocr';
import { OCR_LANGUAGE_NAMES, parseLanguageList } from './_ocrLangs';
import langTool from './ocr-languages';
import { filterLanguages, sortLanguages } from './_OcrLanguagesView';
import { ocrBackend } from './_backend';

describe('ocr languages', () => {
  it('offers at least 60 languages, with the major Indian, European and East Asian ones', () => {
    expect(Object.keys(OCR_LANGUAGE_NAMES).length).toBeGreaterThanOrEqual(60);
    for (const code of ['hin', 'ben', 'tam', 'tel', 'mar', 'guj', 'kan', 'mal', 'pan', 'urd', 'ori', 'asm', 'deu', 'fra', 'spa', 'ita', 'por', 'nld', 'pol', 'chi_sim', 'chi_tra', 'jpn', 'kor', 'ara', 'heb', 'rus']) expect(OCR_LANGUAGE_NAMES[code], code).toBeTruthy();
    expect(OCR_LANGUAGES[0]).toEqual({ value: 'eng', label: 'English' });
    expect(new Set(OCR_LANGUAGES.map((l) => l.value)).size).toBe(OCR_LANGUAGES.length);
  });
  it('accepts several languages by name or code', () => {
    expect(parseLanguageList('Hindi, deu; Chinese (Simplified)')).toEqual(['hin', 'deu', 'chi_sim']);
    expect(parseLanguageList('fra+spa spa')).toEqual(['fra', 'spa']);
    expect(parseLanguageList('')).toEqual([]);
    expect(() => parseLanguageList('eng;rm -rf')).toThrow(/letters only/);
    expect(wantedLanguages({ lang: 'eng', more: 'German, hin' })).toEqual(['eng', 'deu', 'hin']);
    expect(wantedLanguages({ lang: 'other', codes: 'eng+deu', more: 'ignored when codes are typed' })).toEqual(['eng', 'deu']);
    expect(pickLanguage({ lang: 'eng', more: 'deu' }, ['eng', 'deu'])).toBe('eng+deu');
    expect(() => pickLanguage({ lang: 'hin' }, ['eng'])).toThrow(/no data for "hin"\. Installed: eng\. Turn on "Download missing languages" and run again to fetch Hindi/);
    expect(() => pickLanguage({ lang: 'other', codes: 'zzz' }, ['eng'])).toThrow(/not a language Devvy can download/);
    expect(() => wantedLanguages({ lang: 'eng', more: 'deu fra spa ita por nld pol rus' })).toThrow(/at most 8/);
  });
  it('downloads a missing language to the backend first only when asked to', async () => {
    const calls: string[] = [];
    const ctx = (opt: Record<string, unknown>) => ({ opt, input: {}, files: {}, signal: new AbortController().signal, api: { json: async (m: string, p: string) => { calls.push(`${m} ${p}`); return { done: true }; } } }) as never;
    await expect(readyLanguage(ctx({ lang: 'hin' }), ['eng'])).rejects.toThrow(/no data for "hin"/);
    expect(calls).toEqual([]);
    expect(await readyLanguage(ctx({ lang: 'eng', more: 'hin, tam', download: true }), ['eng', 'tam'])).toEqual({ lang: 'eng+hin+tam', installed: ['eng', 'hin', 'tam'], fetched: ['hin'] });
    expect(calls).toEqual(['POST /studio/ocr/languages/hin/download']);
    expect(await readyLanguage(ctx({ lang: 'eng', download: true }), ['eng'])).toEqual({ lang: 'eng', installed: ['eng'], fetched: [] });
    const failing = { opt: { lang: 'deu', download: true }, input: {}, files: {}, signal: new AbortController().signal, api: { json: async () => { throw new Error('The language repository could not be reached.'); } } } as never;
    await expect(readyLanguage(failing, ['eng'])).rejects.toThrow(/German could not be downloaded to the Devvy backend: The language repository could not be reached/);
  });
  it('lists installed languages first and filters by name or code', () => {
    const list = [{ code: 'deu', name: 'German', installed: false, downloadable: true }, { code: 'hin', name: 'Hindi', installed: true, downloadable: true }, { code: 'eng', name: 'English', installed: true, downloadable: true }];
    expect(sortLanguages(list).map((l) => l.code)).toEqual(['eng', 'hin', 'deu']);
    expect(filterLanguages(list, ' ger ').map((l) => l.code)).toEqual(['deu']);
    expect(filterLanguages(list, 'HIN').map((l) => l.code)).toEqual(['hin']);
    expect(filterLanguages(list, '')).toHaveLength(3);
    expect(langTool.needsBackend).toBe(true);
    expect(langTool.help?.summary).toBeTruthy();
  });
  it('reads download progress line by line and stops on an error line', async () => {
    const stream = (lines: string[]) => new Response(new ReadableStream({ start(c) { for (const l of lines) c.enqueue(new TextEncoder().encode(l)); c.close(); } }));
    const realFetch = globalThis.fetch;
    const seen: number[][] = [];
    try {
      globalThis.fetch = (async () => stream(['{"received": 100, "to', 'tal": 400}\n{"received": 300, "total": 400}\n', '{"done": true, "code": "deu", "bytes": 400}\n'])) as never;
      expect(await ocrBackend.download('deu', (r, t) => seen.push([r, t]), undefined, { base: '' } as never)).toBe(400);
      expect(seen).toEqual([[100, 400], [300, 400]]);
      globalThis.fetch = (async () => stream(['{"received": 100, "total": 400}\n{"error": "The download was incomplete."}\n'])) as never;
      await expect(ocrBackend.download('deu', undefined, undefined, { base: '' } as never)).rejects.toThrow('The download was incomplete.');
      globalThis.fetch = (async () => stream(['{"received": 100, "total": 400}\n'])) as never;
      await expect(ocrBackend.download('deu', undefined, undefined, { base: '' } as never)).rejects.toThrow(/stopped before it finished/);
    } finally { globalThis.fetch = realFetch; }
  });
});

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

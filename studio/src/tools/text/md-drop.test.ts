import { describe, expect, it } from 'vitest';
import { classifyDrop, EMBED_LIMIT, fitWithin, imageMarkdown, looksLikeText, planDrop, type Shrunk } from './_mdDrop';
import markdownTools from './markdown';
import { pdfToTextMode } from './_pdfText';
const convertTools = { modes: [pdfToTextMode] };
import devvyOthers from '../devvy/others';
const markdownEditor = devvyOthers.find((t) => t.id === 'markdown-visualizer')!;
import latexEditor from './latex';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d];
const file = (bytes: number[] | Uint8Array | string, name: string, type = '') => new File([typeof bytes === 'string' ? bytes : new Uint8Array(bytes)], name, { type });
const bigPng = () => file(new Uint8Array(EMBED_LIMIT + 10).fill(7), 'holiday [1].png', 'image/png');
const shrink = async (_f: Blob, _limit: number): Promise<Shrunk> => ({ blob: new Blob(['small'], { type: 'image/png' }), width: 1600, height: 900, fromWidth: 4000, fromHeight: 2250 });

describe('files dropped on the Markdown editor', () => {
  it('tells pictures, text and other files apart', async () => {
    expect(await classifyDrop(file(PNG, 'a.png', 'image/png'))).toBe('image');
    expect(await classifyDrop(bigPng())).toBe('image');
    expect(await classifyDrop(file(PNG, 'photo.JPG'))).toBe('image');
    expect(await classifyDrop(file('# Title\n\nCafé ☕\n', 'notes.md'))).toBe('text');
    expect(await classifyDrop(file('a: 1\n', 'config.yaml', 'application/x-yaml'))).toBe('text');
    expect(await classifyDrop(file([0x25, 0x50, 0x44, 0x46, 0x2d, 0, 1, 2, 0xff], 'report.pdf', 'application/pdf'))).toBe('other');
    expect(await classifyDrop(file(PNG, 'mystery.bin'))).toBe('other');
    expect(await classifyDrop(file([0xff, 0xfe, 0xfd], 'broken.txt', 'text/plain'))).toBe('other');
    expect(await classifyDrop(file('x', 'clip.mp4', 'video/mp4'))).toBe('other');
  });
  it('accepts a multi-byte character cut off at the end of a sample only', () => {
    const cut = new TextEncoder().encode('ab€').subarray(0, 4);
    expect(looksLikeText(cut)).toBe(false);
    expect(looksLikeText(cut, true)).toBe(true);
  });
  it('embeds a small picture as it is', async () => {
    const r = await imageMarkdown(file(PNG, 'logo.png', 'image/png'));
    expect(r).toMatchObject({ scaled: false, note: '' });
    expect(r.markdown).toMatch(/^!\[logo\]\(data:image\/png;base64,iVBORw0KGgo/);
  });
  it('scales a large picture down and says so, instead of opening it as text', async () => {
    const r = await imageMarkdown(bigPng(), { shrink });
    expect(r.scaled).toBe(true);
    expect(r.markdown).toBe(`![holiday  1](data:image/png;base64,${btoa('small')})`);
    expect(r.note).toContain('scaled down to 1600 x 900');
    const plan = await planDrop([bigPng()], { shrink });
    expect(plan.open).toBeNull();
    expect(plan.insert).toMatch(/^!\[holiday  1\]\(data:image\/png;base64,/);
    expect(plan.notes.join(' ')).toContain('scaled down');
  });
  it('inserts nothing and explains when a large picture cannot be read', async () => {
    const plan = await planDrop([bigPng()], { shrink: async () => { throw new Error('no decoder'); } });
    expect(plan).toMatchObject({ insert: '', open: null });
    expect(plan.notes[0]).toMatch(/too large to embed.*Link to the picture/);
  });
  it('opens one text file and refuses anything that is neither text nor a picture', async () => {
    const md = file('# Hi\n', 'a.md', 'text/markdown');
    expect(await planDrop([md])).toEqual({ insert: '', open: md, notes: [] });
    const zip = await planDrop([file([0x50, 0x4b, 3, 4, 0, 0], 'archive.zip', 'application/zip')]);
    expect(zip).toMatchObject({ insert: '', open: null });
    expect(zip.notes[0]).toMatch(/^archive\.zip is not text or a picture, so it was not opened/);
    const mixed = await planDrop([md, file(PNG, 'logo.png', 'image/png')]);
    expect(mixed.open).toBeNull();
    expect(mixed.insert).toMatch(/^!\[logo\]/);
    expect(mixed.notes[0]).toContain('a.md was not opened');
  });
  it('fits a size within a longest side without enlarging', () => {
    expect(fitWithin(4000, 2250, 1600)).toEqual({ width: 1600, height: 900 });
    expect(fitWithin(900, 3600, 1600)).toEqual({ width: 400, height: 1600 });
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});

describe('screens that send input to the backend when it is running', () => {
  it('are marked, so the help panel does not claim nothing is uploaded', () => {
    const flagged = [...markdownTools.modes!, ...convertTools.modes!].filter((m) => m.usesBackendWhenAvailable).map((m) => m.id).sort();
    expect(flagged).toEqual(['markdown-to-pdf', 'pdf-to-text', 'text-to-pdf']);
    expect(markdownEditor.usesBackendWhenAvailable).toBe(true);
    expect(latexEditor.usesBackendWhenAvailable).toBe(true);
  });
});

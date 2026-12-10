import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import tool from './design-studio';
import {
  addEls, alignEls, commit, distributeEls, groupEls, history, mkShape, mkText, moveEls, newDesign, parseDesign, redo, reorder,
  snapRect, undo, ungroupEls, updatePage, type Design,
} from './_ds/model';
import { FORMATS, magicResize } from './_ds/formats';
import { TEMPLATES, TEMPLATE_CATS, buildTemplate, templateIconNames } from './_ds/templates';
import { TEMPLATE_ICONS } from './_ds/templateIcons';
import { fileFor, isKnownFont } from './_ds/fonts';
import { renderPage } from './_ds/render';
import { designFields, mergeRow, rowNames } from './_ds/bulk';
import { designPdf, PX_TO_PT } from './_ds/export';
import { applyBrand, DEFAULT_BRAND } from './_ds/brand';

vi.setConfig({ testTimeout: 30000 });

const page0 = (d: Design) => d.pages[0];
const withEls = (d: Design, els: Parameters<typeof addEls>[1]) => updatePage(d, d.pages[0].id, (p) => addEls(p, els));

describe('scene model', () => {
  it('adds, moves, groups, reorders and undoes', () => {
    let d = newDesign(1080, 1080);
    const a = mkShape('rect', 100, 100, 200, 200), b = mkShape('ellipse', 500, 500, 100, 100), c = mkText('Hi', 0, 0, 300);
    d = withEls(d, [a, b, c]);
    expect(page0(d).els.map((e) => e.id)).toEqual([a.id, b.id, c.id]);

    let h = history(d);
    h = commit(h, updatePage(h.present, d.pages[0].id, (p) => moveEls(p, [a.id], 10, -20)));
    expect(page0(h.present).els[0]).toMatchObject({ x: 110, y: 80 });
    expect(page0(d).els[0]).toMatchObject({ x: 100, y: 100 }); // immutable

    h = commit(h, updatePage(h.present, d.pages[0].id, (p) => groupEls(p, [a.id, c.id])));
    const grouped = page0(h.present).els;
    expect(grouped.filter((e) => e.group).length).toBe(2);
    expect(grouped.map((e) => e.id)).toEqual([b.id, a.id, c.id]); // members sit together at the top member's place
    expect(ungroupEls(page0(h.present), [a.id, c.id]).els.every((e) => !e.group)).toBe(true);

    expect(reorder(page0(d), [a.id], 'front').els.map((e) => e.id)).toEqual([b.id, c.id, a.id]);
    expect(reorder(page0(d), [c.id], 'backward').els.map((e) => e.id)).toEqual([a.id, c.id, b.id]);

    h = undo(h);
    expect(page0(h.present).els.some((e) => e.group)).toBe(false);
    h = undo(h);
    expect(page0(h.present).els[0]).toMatchObject({ x: 100, y: 100 });
    h = redo(h);
    expect(page0(h.present).els[0]).toMatchObject({ x: 110, y: 80 });
  });

  it('merges quick edits into one undo step and aligns, distributes and snaps', () => {
    const d = newDesign(1000, 1000);
    let h = history(d);
    h = commit(h, { ...d, name: 'a' });
    h = commit(h, { ...d, name: 'ab' }, true);
    expect(h.past.length).toBe(1);

    const els = [mkShape('rect', 0, 0, 100, 100), mkShape('rect', 150, 300, 100, 100), mkShape('rect', 800, 600, 100, 100)];
    const p = addEls(page0(d), els);
    const ids = els.map((e) => e.id);
    expect(alignEls(p, ids, 'top', d).els.map((e) => e.y)).toEqual([0, 0, 0]);
    expect(alignEls(p, [ids[1]], 'hcenter', d).els[1].x).toBe(450); // one element aligns to the page
    const dist = distributeEls(p, ids, 'h').els.map((e) => e.x);
    expect(dist[1]).toBeCloseTo(400); // even gaps between 0..100 and 800..900

    const s = snapRect({ x: 446, y: 10, w: 100, h: 100 }, [], { w: 1000, h: 1000 }, 6);
    expect(s.dx).toBe(4); // centre snaps to the page centre
    expect(s.guides.some((g) => g.axis === 'x' && g.at === 500)).toBe(true);
  });

  it('reads back a saved design and refuses junk', () => {
    const d = withEls(newDesign(500, 400), [mkText('Hello', 10, 10, 200)]);
    expect(parseDesign(JSON.parse(JSON.stringify(d))).pages[0].els[0]).toMatchObject({ type: 'text', text: 'Hello' });
    expect(() => parseDesign({ hello: 1 })).toThrow();
  });
});

describe('magic resize', () => {
  it('stretches the background, keeps edges and centres, and scales text by the smaller ratio', () => {
    const bg = mkShape('rect', 0, 0, 1080, 1080, '#eee');
    const centre = mkText('Title', 340, 490, 400, 60);
    const corner = mkShape('rect', 0, 980, 100, 100);
    const right = mkShape('ellipse', 960, 20, 100, 100);
    const d = withEls(newDesign(1080, 1080), [bg, centre, corner, right]);
    const r = magicResize(d, { w: 1080, h: 1920 });
    const [nbg, nc, nk, nr] = r.pages[0].els;
    expect(r).toMatchObject({ w: 1080, h: 1920 });
    expect(nbg).toMatchObject({ x: 0, y: 0, w: 1080, h: 1920 });
    // s = min(1, 1920/1080) = 1: same size, centre kept relative to the page
    expect(nc.w).toBe(400);
    expect(nc.x + nc.w / 2).toBeCloseTo(540);
    expect(nc.y + nc.h / 2).toBeCloseTo(((490 + centre.h / 2) / 1080) * 1920);
    expect(nk.x).toBe(0);
    expect(nk.y + nk.h).toBeCloseTo(1920); // stays on the bottom edge
    expect(nr.x + nr.w).toBeCloseTo(1060); // keeps its 20 px margin from the right edge

    const small = magicResize(d, { w: 540, h: 540 });
    const t = small.pages[0].els[1];
    expect(t.type === 'text' && t.size).toBe(30);
    expect(t.w).toBe(200);
    expect(d.w).toBe(1080); // the original is untouched
  });

  it('keeps groups together', () => {
    const a = mkShape('rect', 400, 400, 100, 100), b = mkText('x', 520, 400, 100, 40);
    let d = withEls(newDesign(1000, 1000), [a, b]);
    d = updatePage(d, d.pages[0].id, (p) => groupEls(p, [a.id, b.id]));
    const r = magicResize(d, { w: 2000, h: 1000 });
    const [na, nb] = r.pages[0].els;
    expect(nb.x - na.x).toBeCloseTo(120); // inner layout unchanged (s = 1)
    expect(nb.y - na.y).toBeCloseTo(0);
  });
});

describe('templates', () => {
  it('has at least 40, each builds, renders and uses known fonts, its own icons and no outside files', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
    const formats = new Set(FORMATS.map((f) => f.id));
    for (const t of TEMPLATES) {
      expect(TEMPLATE_CATS, t.id).toContain(t.cat);
      expect(formats.has(t.format), `${t.id} format`).toBe(true);
      for (const f of t.fonts) expect(isKnownFont(f) && !!fileFor(f, 400), `${t.id} font ${f}`).toBe(true);
      const d = buildTemplate(t);
      const json = JSON.stringify(d);
      expect(json, t.id).not.toMatch(/https?:|url\(/);
      expect(d.pages.length).toBeGreaterThan(0);
      for (const p of d.pages) for (const e of p.els) {
        expect([e.x, e.y, e.w, e.h].every(Number.isFinite), `${t.id} ${e.id}`).toBe(true);
        if (e.type === 'text') expect(isKnownFont(e.font), `${t.id} ${e.font}`).toBe(true);
        if (e.type === 'icon') expect(e.nodes.length, `${t.id} icon ${e.icon}`).toBeGreaterThan(0);
      }
      const svg = renderPage(d, d.pages[0], { prefix: 't-' });
      expect(svg).toMatch(/^<svg/);
      expect(svg, t.id).not.toContain('NaN');
      expect(parseDesign(JSON.parse(json)).pages.length).toBe(d.pages.length);
    }
    // Every category has something in it.
    for (const c of TEMPLATE_CATS) expect(TEMPLATES.some((t) => t.cat === c), c).toBe(true);
  });

  it('keeps the bundled icon map in step with the templates', () => {
    const names = templateIconNames();
    for (const n of names) expect(TEMPLATE_ICONS[n], n).toBeDefined();
    const used = new Set(names.flatMap((n) => [n, `${n}-filled`]));
    for (const k of Object.keys(TEMPLATE_ICONS)) expect(used.has(k), `unused ${k}`).toBe(true);
  });

  it('takes a brand kit: colours swap by theme slot and fonts by role', () => {
    const t = TEMPLATES.find((x) => x.cat === 'Instagram post')!;
    const d = buildTemplate(t);
    const brand = { ...DEFAULT_BRAND, colors: ['#123456', '#abcdef', '#fedcba', '#0f0f0f', '#ffffff'], headFont: 'lobster', bodyFont: 'lato' };
    const out = applyBrand(d, brand);
    const texts = out.pages.flatMap((p) => p.els).filter((e) => e.type === 'text');
    expect(texts.some((e) => e.type === 'text' && e.font === 'lobster')).toBe(true);
    expect(texts.some((e) => e.type === 'text' && e.font === 'lato')).toBe(true);
    expect(JSON.stringify(out.pages).toLowerCase()).toContain('#123456');
  });
});

describe('bulk create', () => {
  it('makes one design per row from {{tokens}} and bound boxes', async () => {
    const name = mkText('Dear {{name}}', 0, 0, 400), city = mkText('placeholder', 0, 100, 400, 40, { bind: 'city' });
    const d = withEls(newDesign(800, 600, 'Badge'), [name, city]);
    expect(designFields(d)).toEqual(['name', 'city']);
    const rows = [{ name: 'Ada', city: 'London' }, { name: 'Grace', city: 'New York' }, { name: 'Linus', city: 'Helsinki' }];
    const out = await Promise.all(rows.map((r, i) => mergeRow(d, r, i + 1)));
    expect(out.length).toBe(3);
    expect(out.map((x) => (x.pages[0].els[0] as { text: string }).text)).toEqual(['Dear Ada', 'Dear Grace', 'Dear Linus']);
    expect(out.map((x) => (x.pages[0].els[1] as { text: string }).text)).toEqual(['London', 'New York', 'Helsinki']);
    expect((d.pages[0].els[0] as { text: string }).text).toBe('Dear {{name}}');
    expect(rowNames(rows, 'name', 'badge', 'png')).toEqual(['Ada.png', 'Grace.png', 'Linus.png']);
    await expect(mergeRow(d, { name: 'x' }, 1)).rejects.toThrow(/city/);
  });
});

describe('PDF', () => {
  // A 1×1 PNG stands in for the canvas; fonts come from disk.
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
  const fontData = (id: string, weight: number) => {
    const w = fileFor(id, weight)!.weight;
    const f = path.resolve(__dirname, `../../../node_modules/@fontsource/${id}/files/${id}-latin-${w}-normal.woff2`);
    const b = fs.readFileSync(f);
    return Promise.resolve(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  };

  it('has one page per design page at the design size, with real text, and bleed adds 3 mm a side', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const t = TEMPLATES.find((x) => x.format === 'a4')!;
    let d = buildTemplate(t);
    d = { ...d, pages: [d.pages[0], { ...d.pages[0], id: 'p2' }, { ...d.pages[0], id: 'p3' }] };
    const raster = vi.fn(async () => png);
    const blob = await designPdf(d, { raster, fontData, scale: 1 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo(d.w * PX_TO_PT, 1); // A4 is 595 × 842 pt
    expect(Math.round(width)).toBe(596);
    expect(height).toBeCloseTo(d.h * PX_TO_PT, 1);
    expect(raster).toHaveBeenCalled();
    // Fonts were embedded: the text is real text, not only pictures.
    const { PDFDict, PDFName } = await import('pdf-lib');
    const fonts = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && o.get(PDFName.of('Type')) === PDFName.of('Font'));
    expect(fonts.length).toBeGreaterThan(0);

    const bled = await PDFDocument.load(new Uint8Array(await (await designPdf(d, { raster, fontData, scale: 1, bleed: true, marks: true, pages: [0] })).arrayBuffer()));
    expect(bled.getPageCount()).toBe(1);
    const mm = 96 / 25.4 * PX_TO_PT;
    expect(bled.getPage(0).getSize().width).toBeCloseTo(width + 2 * 9 * mm, 0); // 3 mm bleed + 6 mm marks each side
    const trim = bled.getPage(0).getTrimBox();
    expect(trim.width).toBeCloseTo(width, 1);
  });
});

describe('view', () => {
  let root: Root | null = null, host: HTMLDivElement;
  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  });
  afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); localStorage.clear(); });
  const settle = (ms = 400) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

  it('shows the home screen for an alias, then opens the editor from a template', async () => {
    expect(tool.id).toBe('design-studio');
    const View = (await tool.view!()).default as ComponentType<ToolViewProps>;
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><View tabId="t" entry="logo-maker" fullscreen={false} /></Tooltip.Provider>); });
    await settle();
    expect(host.querySelector('[data-testid="design-studio-home"]')).not.toBeNull();
    expect(host.textContent).toContain('Create a design');
    expect(host.textContent).toContain('Make a collage');
    const grid = host.querySelector('[data-testid="ds-templates"]')!;
    const cards = grid.querySelectorAll('button');
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.length).toBe(TEMPLATES.filter((t) => t.cat === 'Logo').length);
    await act(async () => { (cards[0] as HTMLButtonElement).click(); });
    await settle(800);
    expect(host.querySelector('[data-testid="design-studio-home"]')).toBeNull();
    expect(host.querySelector('svg [data-id]')).not.toBeNull(); // the page is drawn
  });
});

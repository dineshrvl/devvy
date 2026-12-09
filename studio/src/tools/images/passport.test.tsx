import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type React from 'react';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import { findEntry } from '~/core/registry';
import { currentScreenState, resetScreenStates, seedScreenState } from '~/state/screenState';
import tool from './passport-photo';
import { clampCrop, cropTransform, cropWidth, customSpec, faceGuide, fitJpeg, initialCrop, PHOTO_SPECS, pixels, sheetLayout, SHEETS, whitenBackground } from './_passport';

vi.setConfig({ testTimeout: 30000 });
vi.mock('~/workbench/Workbench', () => ({
  PaneHead: ({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) => <div><span>{title}</span>{children}{right}</div>,
}));

const spec = (id: string) => PHOTO_SPECS.find((p) => p.id === id)!;

describe('photo specs and the face guide', () => {
  it('has the common sizes', () => {
    expect([spec('india-passport').w, spec('india-passport').h]).toEqual([35, 45]);
    expect(spec('us-passport').w).toBeCloseTo(50.8);
    for (const p of PHOTO_SPECS) { expect(p.headMin).toBeLessThan(p.headMax); expect(p.headMax).toBeLessThan(p.h); }
    expect(pixels(spec('india-passport'), 300)).toEqual({ w: 413, h: 531 });
    expect(pixels(spec('us-passport'), 300)).toEqual({ w: 600, h: 600 });
    expect(customSpec(0, 1000)).toMatchObject({ w: 35, h: 200 });
  });
  it('puts the head bands inside the photo with the allowed head heights', () => {
    for (const p of PHOTO_SPECS) {
      const g = faceGuide(p);
      expect(g.crownMin).toBeGreaterThan(0);
      expect(g.chinMax).toBeLessThan(1);
      expect((g.chinMax - g.crownMin) * p.h).toBeCloseTo(p.headMax);
      expect((g.chinMin - g.crownMax) * p.h).toBeCloseTo(p.headMin);
      expect(g.eye).toBeGreaterThan(g.crownMax);
      expect(g.eye).toBeLessThan(g.chinMin);
    }
    // US rule: eyes 1 1/8 to 1 3/8 in (28.6 to 34.9 mm) from the bottom.
    const us = spec('us-passport');
    const eyeFromBottom = (1 - faceGuide(us).eye) * us.h;
    expect(eyeFromBottom).toBeGreaterThan(28.6); expect(eyeFromBottom).toBeLessThan(34.9);
  });
});

describe('crop', () => {
  it('starts inside the picture with the photo proportions', () => {
    const c = initialCrop(3000, 4000, spec('india-passport'));
    expect(c.h).toBeLessThanOrEqual(0.92);
    const w = cropWidth(c, 3000, 4000, spec('india-passport'));
    expect(w).toBeLessThanOrEqual(0.92 + 1e-9);
    expect((w * 3000) / (c.h * 4000)).toBeCloseTo(35 / 45);
    const wide = initialCrop(4000, 1000, spec('us-passport'));
    expect(cropWidth(wide, 4000, 1000, spec('us-passport'))).toBeLessThan(1);
    expect(clampCrop({ cx: 2, cy: -1, h: 0, rotate: 90 })).toEqual({ cx: 1, cy: 0, h: 0.05, rotate: 45 });
  });
  it('maps the crop centre to the middle of the output', () => {
    const t = cropTransform({ cx: 0.25, cy: 0.5, h: 0.5, rotate: 0 }, 1000, 800, 413, 531);
    // the crop centre (250, 400) lands at the output centre
    expect((250 + t.ox) * t.scale + t.tx).toBeCloseTo(413 / 2);
    expect((400 + t.oy) * t.scale + t.ty).toBeCloseTo(531 / 2);
    expect(t.scale).toBeCloseTo(531 / 400);
  });
});

describe('background', () => {
  const picture = (w: number, h: number, bg: [number, number, number], face: [number, number, number]) => {
    const d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const inFace = Math.hypot(x - w / 2, y - h * 0.55) < w * 0.25;
      const [r, g, b] = inFace ? face : [bg[0] + ((x + y) % 7), bg[1] + ((x * 3) % 5), bg[2]];
      d.set([r, g, b, 255], (y * w + x) * 4);
    }
    return d;
  };
  it('turns a light, uneven wall white and leaves the face', () => {
    const w = 60, h = 80, d = picture(w, h, [225, 222, 210], [180, 120, 90]);
    const r = whitenBackground(d, w, h, 40);
    expect(r.skipped).toBeUndefined();
    expect(r.changed).toBeGreaterThan(0.6);
    expect([...d.slice(0, 3)]).toEqual([255, 255, 255]);
    const centre = ((Math.round(h * 0.55) * w) + w / 2) * 4;
    expect([...d.slice(centre, centre + 3)]).toEqual([180, 120, 90]);
  });
  it('leaves a dark background alone', () => {
    const w = 40, h = 40, d = picture(w, h, [40, 60, 90], [200, 160, 140]);
    const before = d.slice();
    const r = whitenBackground(d, w, h);
    expect(r.changed).toBe(0);
    expect(r.skipped).toMatch(/not light/);
    expect(d).toEqual(before);
  });
});

describe('print sheet and file size', () => {
  it('fits 8 passport photos or 6 US photos on 4 x 6 in paper', () => {
    const four = SHEETS.find((s) => s.id === '4x6')!;
    const a = sheetLayout(four, spec('india-passport'));
    expect([a.max, a.slots.length, a.landscape]).toEqual([8, 8, true]);
    const b = sheetLayout(four, spec('us-passport'));
    expect([b.max, b.slots[5]]).toEqual([6, { x: 50.8, y: 101.6 }]); // edge to edge
    const a4 = sheetLayout(SHEETS.find((s) => s.id === 'a4')!, spec('us-passport'));
    expect(a4.max).toBe(15);
    const some = sheetLayout(four, spec('india-passport'), { copies: 3 });
    expect(some.slots).toHaveLength(3);
    for (const p of a.slots) { expect(p.x).toBeGreaterThanOrEqual(3); expect(p.x + 35).toBeLessThanOrEqual(a.width - 3 + 1e-9); expect(p.y + 45).toBeLessThanOrEqual(a.height - 3 + 1e-9); }
  });
  it('finds the best JPEG quality under a size', async () => {
    const encode = async (q: number) => new Blob([new Uint8Array(Math.round(q * 100_000))]);
    const r = await fitJpeg(encode, 50_000);
    expect(r.fits).toBe(true);
    expect(r.blob.size).toBeLessThanOrEqual(50_000);
    expect(r.quality).toBeGreaterThan(0.45);
    expect((await fitJpeg(encode, 10_000)).fits).toBe(false);
    expect((await fitJpeg(encode, 200_000)).quality).toBe(0.95);
  });
});

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); resetScreenStates(); localStorage.clear(); });
async function mount(tabId = 'p1') {
  const View = (await tool.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId={tabId} fullscreen={false} /></Tooltip.Provider>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
}

describe('Passport Photo Maker screen', () => {
  it('is registered with help, keywords, aliases and saved state', () => {
    expect(findEntry('passport-photo')?.tool).toBe(tool);
    expect(findEntry('visa-photo')?.tool).toBe(tool);
    expect(findEntry('id-photo')?.tool).toBe(tool);
    expect(tool.savesState).toBe(true);
    expect(tool.keywords).toEqual(expect.arrayContaining(['passport size photo maker', 'photo resize 35x45']));
  });
  it('shows the size rules and the sheet before a photo is opened, and publishes its settings', async () => {
    await mount();
    expect(host.textContent).toContain('Open a photo taken against a plain light wall');
    expect(host.querySelector('[data-testid="spec-summary"]')!.textContent).toContain('35 x 45 mm, head 31 to 36 mm');
    expect(host.querySelector('[data-testid="sheet-summary"]')!.textContent).toMatch(/^8 photos on a landscape 4x6 in sheet/);
    const copies = host.querySelector('input[aria-label="Copies"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(copies, '4'); copies.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(host.querySelector('[data-testid="sheet-summary"]')!.textContent).toMatch(/^4 photos/);
    const buttons = [...host.querySelectorAll('button')].filter((b) => /Photo \(JPEG\)|Sheet \(/.test(b.textContent ?? ''));
    expect(buttons).toHaveLength(3);
    for (const b of buttons) expect(b.disabled).toBe(true);
    expect(currentScreenState('p1')).toMatchObject({ settings: { spec: 'india-passport', copies: 4, sheet: '4x6' }, crop: null });
  });
  it('starts from saved settings', async () => {
    seedScreenState('p2', { settings: { spec: 'us-passport', sheet: 'a4', whiten: false, maxKb: 240 }, crop: { cx: 0.4, cy: 0.5, h: 0.6, rotate: 2 } });
    await mount('p2');
    expect(host.querySelector('[data-testid="spec-summary"]')!.textContent).toContain('50.8 x 50.8 mm');
    expect(host.querySelector('[data-testid="sheet-summary"]')!.textContent).toMatch(/^15 photos/);
    expect((host.querySelector('input[aria-label="Largest file in KB"]') as HTMLInputElement).value).toBe('240');
    expect(currentScreenState('p2')).toMatchObject({ crop: { cx: 0.4, rotate: 2 } });
  });
});

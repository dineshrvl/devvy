/**
 * Test harness: the real bundled spreadsheet engine running in jsdom with a canvas that draws
 * nothing. Shared by the SheetVue test files. Rendering and mouse work need a browser.
 */
import { readFileSync } from 'node:fs';
import { afterAll } from 'vitest';
import { createRequire } from 'node:module';
import { snapshotSheet, type LSheet } from '@/sheet/model';
import { readDelimited } from '@/sheet/delimited';
import { formulaConstants, gridReady } from '@/sheet/engine';
import { patchEngineSource, watchFunctionTable } from '@/sheet/functions';

const require = createRequire(import.meta.url);
export const dist = require.resolve('luckysheet/package.json').replace(/package\.json$/, 'dist/');
const w = window as any;
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeCanvas() {
  const ctx: any = new Proxy({}, {
    get(t: any, k: string) {
      if (k in t) return t[k];
      if (k === 'measureText') return (s: string) => ({ width: String(s).length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (k === 'canvas') return { width: 800, height: 600 };
      return () => undefined;
    },
    set(t: any, k: string, v: unknown) { t[k] = v; return true; },
  });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as any;
}

let loaded = false;
/**
 * The engine leaves timers behind (redraws, recalculation). Let those timers run out while the test page still exists, so none fires after the file's environment is torn down.
 */
afterAll(async () => {
  if (!loaded) return;
  await wait(2000);
}, 30_000); // a busy machine can take longer than the default 10 s to get through those timers
/** Load the engine's two scripts from the package into the jsdom window (once per test file). */
export function loadEngineForTests(): boolean {
  if (loaded) return true;
  fakeCanvas();
  for (const k of ['offsetWidth', 'clientWidth']) Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get() { return 1200; } });
  for (const k of ['offsetHeight', 'clientHeight']) Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get() { return 800; } });
  w.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  w.matchMedia ??= (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  Element.prototype.scrollIntoView ??= () => {};
  if (!document.getElementById('grid')) {
    const host = document.createElement('div');
    host.id = 'grid'; host.style.cssText = 'width:1200px;height:800px;position:absolute';
    document.body.appendChild(host);
  }
  (0, eval)(readFileSync(`${dist}plugins/js/plugin.js`, 'utf8'));
  const source = readFileSync(`${dist}luckysheet.umd.js`, 'utf8');
  (0, eval)(patchEngineSource(source) ?? source);
  loaded = true;
  return true;
}

export async function createGridForTests(sheets: LSheet[], settle = 400) {
  try { w.luckysheet.destroy(); } catch { /* first */ }
  formulaConstants();
  watchFunctionTable(w);
  w.luckysheet.create({ container: 'grid', lang: 'en', data: sheets.map(gridReady), showinfobar: false, forceCalculation: true, plugins: [] });
  await wait(settle);
}
export const sheetsNow = (): LSheet[] => w.luckysheet.getAllSheets().map(snapshotSheet);

/**
 * Evaluate formulas against a small table. `data` is CSV for the top-left of the sheet; each
 * formula goes in column H, one per row, starting at row 1. Returns the calculated cells.
 */
export async function evalFormulas(data: string, formulas: string[]): Promise<{ v: unknown; m: unknown; cell: any }[]> {
  const { sheet } = readDelimited(data || 'x', 'F');
  const cells = sheet.celldata!;
  formulas.forEach((f, i) => cells.push({ r: i, c: 7, v: { f, v: null as any } as any }));
  sheet.calcChain = formulas.map((f, i) => ({ r: i, c: 7, index: sheet.index, func: [true, null, f] }));
  sheet.row = Math.max(sheet.row ?? 84, formulas.length + 5);
  await createGridForTests([sheet]);
  const live = w.luckysheet.getAllSheets()[0];
  return formulas.map((_, i) => { const cell = live.data[i]?.[7] ?? null; return { v: cell?.v ?? null, m: cell?.m ?? null, cell }; });
}

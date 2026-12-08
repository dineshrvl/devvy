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
 * The engine leaves timers behind (redraws, recalculation, some that re-arm themselves). Every timer
 * started once the engine is loaded is noted; when the file's tests are done, those still pending get
 * a moment to finish and are then cancelled, so none fires after the file's test page is torn down.
 * (Waiting a fixed time was not enough on a busy machine.)
 */
const pending = { timeouts: new Set<unknown>(), intervals: new Set<unknown>() };
let restoreTimers: (() => void) | undefined;
function trackTimers() {
  const g = globalThis as any;
  const { setTimeout: st, setInterval: si, clearTimeout: ct, clearInterval: ci } = g;
  g.setTimeout = (fn: any, ms?: number, ...args: any[]) => {
    const h = st((...a: any[]) => {
      pending.timeouts.delete(h);
      // A deferred redraw from the vendored engine can run after a test has closed its sheet (jsdom only).
      // Tests check their results directly, so report it instead of failing the whole run.
      try { return typeof fn === 'function' ? fn(...a) : undefined; } catch (e) { console.warn('[sheet harness] engine timer after teardown:', (e as Error)?.message); }
    }, ms, ...args);
    pending.timeouts.add(h);
    return h;
  };
  g.setInterval = (...a: any[]) => { const h = si(...a); pending.intervals.add(h); return h; };
  g.clearTimeout = (h: any) => { pending.timeouts.delete(h); return ct(h); };
  g.clearInterval = (h: any) => { pending.intervals.delete(h); return ci(h); };
  restoreTimers = () => {
    for (const h of pending.timeouts) ct(h as any);
    for (const h of pending.intervals) ci(h as any);
    pending.timeouts.clear(); pending.intervals.clear();
    Object.assign(g, { setTimeout: st, setInterval: si, clearTimeout: ct, clearInterval: ci });
  };
}
afterAll(async () => {
  if (!loaded) return;
  await wait(300);
  restoreTimers?.();
}, 30_000);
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
  trackTimers();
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

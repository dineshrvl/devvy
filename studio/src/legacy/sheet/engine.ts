/**
 * The spreadsheet engine (Luckysheet, MIT), bundled with the app and loaded the first time a
 * sheet is opened: its two scripts, four style sheets, icon fonts and images all come from the
 * app's own files, so it works offline. Charts, printing and named ranges are SheetVue's own
 * (charts.ts, print.ts, functions.ts); the engine's chart add-on, which needs four libraries from
 * public CDNs, is not used.
 *
 * Luckysheet keeps its state in module globals and supports ONE grid per page. `claimGrid` /
 * `releaseGrid` hand that one grid to the SheetVue tab on screen; every tab keeps its own
 * workbook in memory and gives it to the grid when it becomes the active tab.
 */
import pluginUrl from 'luckysheet/dist/plugins/js/plugin.js?url';
import coreUrl from 'luckysheet/dist/luckysheet.umd.js?url';
import pluginsCssA from 'luckysheet/dist/plugins/css/pluginsCss.css?inline';
import pluginsCssB from 'luckysheet/dist/plugins/plugins.css?inline';
import coreCss from 'luckysheet/dist/css/luckysheet.css?inline';
import iconCss from 'luckysheet/dist/assets/iconfont/iconfont.css?inline';
import themeCss from './theme.css?inline';
import type { LSheet } from './model';
import { patchEngineSource, patchFunctions, watchFunctionTable } from './functions';

/** Take out font files the plugin style sheet would fetch from a public CDN; the embedded copies remain. */
export function stripRemoteFonts(css: string): string {
  return css
    .replace(/url\(\s*['"]?(?:https?:)?\/\/[^)]*\)(?:\s*format\([^)]*\))?\s*,?/g, '')
    .replace(/src\s*:\s*;/g, '')
    .replace(/,\s*([;}])/g, '$1');
}

function addStyle(id: string, css: string) {
  if (document.getElementById(id)) return;
  const el = document.createElement('style');
  el.id = id;
  el.textContent = css;
  document.head.appendChild(el);
}

function addScript(src: string, timeoutMs = 0): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    let timer = 0;
    el.src = src;
    el.async = false;
    el.onload = () => { clearTimeout(timer); resolve(); };
    el.onerror = () => { clearTimeout(timer); el.remove(); reject(new Error(`Could not load ${src}`)); };
    if (timeoutMs) timer = window.setTimeout(() => { el.remove(); reject(new Error(`Timed out loading ${src}`)); }, timeoutMs);
    document.head.appendChild(el);
  });
}

const w = () => window as any;
let pending: Promise<any> | null = null;

/** Resolves with the engine once its scripts and styles are in the page. A failed load can be retried. */
export function loadEngine(): Promise<any> {
  if (w().luckysheet) { installStyles(); return Promise.resolve(w().luckysheet); }
  if (!pending) {
    pending = (async () => {
      installStyles();
      await addScript(pluginUrl); // jQuery and the other libraries the engine expects as globals
      await addCore();
      if (!w().luckysheet) throw new Error('The spreadsheet engine did not start.');
      formulaConstants();
      watchFunctionTable(w());
      return w().luckysheet;
    })().catch((e) => { pending = null; throw e; });
  }
  return pending;
}

/**
 * The engine compiles a formula to JavaScript and runs it, and it passes the bare words TRUE and
 * FALSE through as identifiers that nothing defines, so =VLOOKUP(x, range, 2, FALSE), the most
 * common lookup there is, came out as #NAME?. Defining them makes those formulas work.
 */
export function formulaConstants(target: any = w()) {
  for (const [k, v] of [['TRUE', true], ['FALSE', false], ['True', true], ['False', false]] as const) {
    if (!(k in target)) { try { Object.defineProperty(target, k, { value: v, writable: true, configurable: true, enumerable: false }); } catch { /* leave it */ } }
  }
}

function installStyles() {
  addStyle('devvy-sheet-plugins-a', stripRemoteFonts(pluginsCssA));
  addStyle('devvy-sheet-plugins-b', stripRemoteFonts(pluginsCssB));
  addStyle('devvy-sheet-core', coreCss);
  addStyle('devvy-sheet-icons', iconCss);
  addStyle('devvy-sheet-theme', themeCss); // last, so the app's tokens win
}

/**
 * The engine's main script, with its formula compiler routed through SheetVue's (see
 * functions.ts). The script is read from the app's files, edited in memory and run from there.
 * If that is not possible the script is loaded as it is: the grid works, with the engine's own
 * formula compiler.
 */
async function addCore(): Promise<void> {
  let patched: string | null = null;
  try {
    const res = await fetch(coreUrl);
    if (res.ok) patched = patchEngineSource(await res.text());
  } catch { patched = null; }
  if (patched) {
    const url = URL.createObjectURL(new Blob([patched], { type: 'text/javascript' }));
    try { await addScript(url); return; } catch { /* fall through to the file itself */ } finally { URL.revokeObjectURL(url); }
  }
  if (!w().luckysheet) await addScript(coreUrl);
}

/* ------------------------------------ the one grid ------------------------------------ */

let owner: { tabId: string; evict: () => void } | null = null;

export function destroyGrid() {
  try { w().luckysheet?.destroy(); } catch { /* nothing was created */ }
}

/**
 * Give the grid to a tab. If another tab holds it, that tab's `evict` runs first (it saves its
 * workbook to memory) and the grid is destroyed.
 */
export function claimGrid(tabId: string, evict: () => void) {
  if (owner && owner.tabId !== tabId) {
    try { owner.evict(); } catch { /* the other tab is gone */ }
    destroyGrid();
  }
  owner = { tabId, evict };
}
export function releaseGrid(tabId: string) {
  if (owner?.tabId !== tabId) return;
  destroyGrid();
  owner = null;
}
export const gridOwner = () => owner?.tabId ?? null;

export interface GridOptions { container: string; title: string; sheets: LSheet[]; hook: Record<string, (...a: any[]) => any> }

/** Every tool of the engine that works without a server. Charts and print are SheetVue's own, in the bar above the grid. */
const TOOLBAR = {
  undoRedo: true, paintFormat: true, currencyFormat: true, percentageFormat: true, numberDecrease: true, numberIncrease: true, moreFormats: true,
  font: true, fontSize: true, bold: true, italic: true, strikethrough: true, underline: true, textColor: true, fillColor: true, border: true, mergeCell: true,
  horizontalAlignMode: true, verticalAlignMode: true, textWrapMode: true, textRotateMode: true, image: true, link: true, postil: true, pivotTable: true,
  function: true, frozenMode: true, sortAndFilter: true, conditionalFormat: true, dataVerification: true, splitColumn: true, screenshot: true,
  findAndReplace: true, protection: true, print: false, chart: false,
};

export function createGrid(o: GridOptions) {
  const engine = w().luckysheet;
  if (!engine) throw new Error('The spreadsheet engine is not loaded.');
  destroyGrid();
  formulaConstants();
  watchFunctionTable(w());
  engine.create({
    lang: 'en', container: o.container, title: o.title, data: o.sheets.map(gridReady), hook: o.hook,
    showinfobar: false, showsheetbar: true, showstatisticBar: true, sheetFormulaBar: true, showtoolbar: true,
    showtoolbarConfig: TOOLBAR,
    plugins: [],
    // Recalculate formulas that arrive with a workbook (opened files, restored drafts).
    forceCalculation: true,
    enableAddRow: true, enableAddBackTop: false, allowCopy: true, allowEdit: true, allowUpdate: false,
    userInfo: false, myFolderUrl: '', devicePixelRatio: window.devicePixelRatio || 1,
  });
  // The engine publishes its function table while it builds the workbook.
  if (!patchFunctions(w())) setTimeout(() => patchFunctions(w()), 0);
}

/** Parts of a sheet's config the engine's own API assumes are there (its merge call fails on a sheet without `config.merge`). */
export function gridReady(sheet: LSheet): LSheet {
  const config = sheet.config ?? {};
  if (config.merge && config.rowlen && config.columnlen) return sheet;
  return { ...sheet, config: { ...config, merge: config.merge ?? {}, rowlen: config.rowlen ?? {}, columnlen: config.columnlen ?? {} } };
}

/** The workbook as the grid holds it now (live objects: snapshot before keeping). */
export function readGrid(): LSheet[] | null {
  try { const s = w().luckysheet?.getAllSheets?.(); return Array.isArray(s) && s.length ? s : null; } catch { return null; }
}
export function resizeGrid() { try { w().luckysheet?.resize?.(); } catch { /* not created yet */ } }
/** Commit a cell that is being edited, so its text is part of what gets saved. */
export function commitEdit() { try { w().luckysheet?.exitEditMode?.(); } catch { /* not editing */ } }

// SheetVue end to end, in a real browser on the built app: open real files, edit like a user, save, and
// read the saved bytes back with openpyxl (an independent reader).
//
//   cd studio && npx vite build && node scripts/e2e/sheetvue.mjs [--dist dist] [--shots DIR] [--big 50000]
//
// Needs python3 with openpyxl (fixtures and checks) and Playwright (npm i -g playwright, or in the project)
// with Chromium or Chrome. The File System Access pickers are replaced by stand-ins that hand over a file and
// capture what is written, so Open and Save run the same code as when a person picks a file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { arg, assert, dumpXlsx, eq, launch, makeFixtures, reporter, serve, studio } from './_lib.mjs';

const dist = path.resolve(arg('dist', path.join(studio, 'dist')));
const shots = path.resolve(arg('shots', path.join(os.tmpdir(), 'devvy-e2e-sheets')));
const BIG = Number(arg('big', 50000));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-e2e-'));
fs.mkdirSync(shots, { recursive: true });
assert(fs.existsSync(path.join(dist, 'index.html')), `No built app in ${dist}: run npx vite build first.`);
makeFixtures(work, BIG);
const fx = (name) => path.join(work, name);
const EMOJI_TEXT = 'Zürich 東京 😀 مرحبا';

/** Stand-ins for showOpenFilePicker / showSaveFilePicker: the next file to open, and every file written. */
const PICKERS = () => {
  const b64 = async (blob) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
  const writable = (name) => { const parts = []; return { write: async (d) => { parts.push(d); }, close: async () => { window.__saved.push({ name, b64: await b64(new Blob(parts)) }); } }; };
  const handle = (name, file) => ({ kind: 'file', name, getFile: async () => file, queryPermission: async () => 'granted', requestPermission: async () => 'granted', createWritable: async () => writable(name) });
  window.__saved = [];
  window.__open = null;
  window.showOpenFilePicker = async () => { const f = window.__open; if (!f) throw new DOMException('cancelled', 'AbortError'); window.__open = null; return [handle(f.name, f)]; };
  window.showSaveFilePicker = async ({ suggestedName }) => handle(window.__saveAs ?? suggestedName, null);
};
const theme = (appTheme) => `localStorage.setItem('devvy-studio-v2', JSON.stringify({ state: { appTheme: '${appTheme}', focusAsked: true }, version: 1 }));`;

const { port, close } = await serve(dist);
const base = `http://127.0.0.1:${port}`;
const browser = await launch();
const { check, done, results } = reporter();
const timings = {};

let failures = 0;
const failShot = (page) => page.screenshot({ path: path.join(shots, `failure-${++failures}.png`) }).then(() => console.log(`       screenshot: ${path.join(shots, `failure-${failures}.png`)}`), () => {});
/** The grid shows its own loading mask for a moment after it is drawn; clicks then land on the mask. */
async function gridIdle(page) {
  await page.waitForFunction(() => {
    const m = document.querySelector('#luckysheetloadingdata');
    return window.luckysheet && document.querySelector('#luckysheet-cell-main') && (!m || getComputedStyle(m).display === 'none' || !m.getBoundingClientRect().width);
  }, null, { timeout: 120000 });
  await page.waitForTimeout(200);
}
async function openApp(appTheme = 'light', { pickers = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript(theme(appTheme));
  if (pickers) await ctx.addInitScript(PICKERS);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`       page error: ${e.message}`));
  await page.goto(`${base}/?tool=sheet-vue`);
  await page.waitForFunction(() => window.luckysheet && document.querySelector('#luckysheet-cell-main'), null, { timeout: 30000 });
  await gridIdle(page);
  return { ctx, page };
}
/** Open a file the way a person does: the Open button, then pick it. Resolves once the grid shows it. */
async function openFile(page, file, { expectSheet } = {}) {
  const b64 = fs.readFileSync(file).toString('base64');
  await page.evaluate(({ b64, name }) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i); window.__open = new File([u], name); }, { b64, name: path.basename(file) });
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  const confirm = page.getByRole('button', { name: /^(Replace|Discard|Continue|OK|Yes)/ });
  if (await confirm.count()) await confirm.first().click().catch(() => {});
  await page.waitForFunction((n) => document.querySelector('[data-testid=doc-name]')?.textContent?.includes(n), path.basename(file), { timeout: 120000 });
  if (expectSheet) await page.waitForFunction((s) => window.luckysheet.getAllSheets().some((x) => x.name === s), expectSheet, { timeout: 120000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Loading the spreadsheet'), null, { timeout: 120000 });
  await gridIdle(page);
  return Date.now() - t0;
}
/** Click a cell of the active sheet (zero-based row and column), using the sheet's own column widths and row heights. */
async function clickCell(page, r, c, opts = {}) {
  const box = await page.evaluate(({ r, c }) => {
    const main = document.querySelector('#luckysheet-cell-main').getBoundingClientRect();
    const s = window.luckysheet.getSheet();
    const cl = s.config?.columnlen ?? {}, rl = s.config?.rowlen ?? {};
    const colW = (i) => (cl[i] ?? s.defaultColWidth ?? 73) + 1, rowH = (i) => (rl[i] ?? s.defaultRowHeight ?? 19) + 1;
    let x = 0, y = 0;
    for (let i = 0; i < c; i++) x += colW(i);
    for (let i = 0; i < r; i++) y += rowH(i);
    const sc = document.querySelector('#luckysheet-scrollbar-x')?.scrollLeft ?? 0, sr = document.querySelector('#luckysheet-scrollbar-y')?.scrollTop ?? 0;
    return { x: main.left + x - sc + colW(c) / 2, y: main.top + y - sr + rowH(r) / 2 };
  }, { r, c });
  await page.mouse.click(box.x, box.y, opts);
  await page.waitForTimeout(120);
}
async function typeInto(page, r, c, text) {
  await clickCell(page, r, c);
  await page.keyboard.type(text, { delay: 15 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
}
const cell = (page, r, c, sheet) => page.evaluate(({ r, c, sheet }) => {
  const s = sheet === undefined ? window.luckysheet.getSheet() : window.luckysheet.getAllSheets().find((x) => x.name === sheet);
  const v = s.data?.[r]?.[c];
  return v ? { v: v.v ?? null, m: v.m ?? null, f: v.f ?? null } : null;
}, { r, c, sheet });
async function saved(page, n = 1) {
  await page.waitForFunction((n) => window.__saved.length >= n, n, { timeout: 60000 });
  const s = await page.evaluate(() => window.__saved.at(-1));
  const file = path.join(work, `saved-${Date.now()}-${s.name}`);
  fs.writeFileSync(file, Buffer.from(s.b64, 'base64'));
  return file;
}
async function menu(page, testId, item) {
  await page.getByTestId(testId).click();
  await page.getByTestId(item).click();
}

console.log(`SheetVue end to end on ${base} (fixtures in ${work}, screenshots in ${shots})`);

// ------------------------------------------------------------------------------------------------
await check('opens a real .xlsx (openpyxl): sheets, values, cross-sheet formulas calculated, hidden sheet kept hidden', async () => {
  const { ctx, page } = await openApp('light');
  try {
    const ms = await openFile(page, fx('rich.xlsx'), { expectSheet: 'Q2 Data' });
    const names = await page.evaluate(() => window.luckysheet.getAllSheets().map((s) => [s.name, s.hide ? 1 : 0]));
    eq(names, [['Sales', 0], ['Q2 Data', 0], ["Bob's", 0], ['Hidden', 1]], 'sheets');
    eq((await cell(page, 1, 4)).v, EMOJI_TEXT, 'unicode text');
    eq((await cell(page, 6, 1)).v, 1000247.25, 'SUM total');
    eq((await cell(page, 7, 1)).v, 42, "='Q2 Data'!B2*2");
    eq((await cell(page, 8, 1)).v, 42, "='Bob''s'!A1+1");
    eq((await cell(page, 1, 1)).m, '$1,234.50', 'currency shown');
    eq((await cell(page, 2, 3)).m, '2024-02-29', 'date shown');
    const tabs = await page.locator('.luckysheet-sheets-item-name:visible').allTextContents();
    assert(!tabs.includes('Hidden'), `hidden sheet shown as a tab: ${tabs}`);
    await page.screenshot({ path: path.join(shots, 'open-rich-light.png') });
    return `${ms} ms`;
  } catch (e) { await failShot(page); throw e; } finally { await ctx.close(); }
});

for (const [appTheme, grid] of [['light', null], ['dark', 'dark'], ['dark', 'light']]) {
  await check(`typing in a cell is visible: ${appTheme} theme${grid ? `, ${grid} grid` : ''}`, async () => {
    const { ctx, page } = await openApp(appTheme);
    try {
      if (grid === 'light') { await page.getByText('Dark grid').locator('..').getByRole('switch').click().catch(async () => { await page.locator('label:has-text("Dark grid") button').click(); }); }
      await clickCell(page, 1, 1);
      await page.keyboard.type('Visible text 123', { delay: 15 });
      await page.waitForTimeout(200);
      const shot = path.join(shots, `typing-${appTheme}${grid ? `-${grid}grid` : ''}.png`);
      await page.screenshot({ path: shot });
      // What the editor paints, after any filter on it: sample the editor box and compare text pixels with the background.
      const info = await page.evaluate(() => {
        const ed = document.querySelector('#luckysheet-input-box');
        const rt = document.querySelector('#luckysheet-rich-text-editor');
        const cs = getComputedStyle(rt), box = getComputedStyle(ed);
        const r = ed.getBoundingClientRect();
        return { color: cs.color, bg: box.backgroundColor, filter: box.filter, text: rt.textContent, shown: r.width > 0 && box.display !== 'none', rect: { x: r.x, y: r.y, w: r.width, h: r.height } };
      });
      assert(info.shown && info.text.includes('Visible text 123'), `editor not showing the text: ${JSON.stringify(info)}`);
      const png = await page.screenshot({ clip: { x: info.rect.x + 2, y: info.rect.y + 2, width: Math.max(40, info.rect.w - 4), height: Math.max(8, info.rect.h - 4) } });
      const contrast = await page.evaluate(async (b64) => {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
        const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
        const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, cv.width, cv.height).data;
        const lum = []; for (let i = 0; i < d.length; i += 4) lum.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
        lum.sort((a, b) => a - b);
        return { dark: lum[Math.floor(lum.length * 0.02)], light: lum[Math.floor(lum.length * 0.98)] };
      }, png.toString('base64'));
      assert(contrast.light - contrast.dark > 90, `typed text barely differs from its background (luminance ${contrast.dark.toFixed(0)} vs ${contrast.light.toFixed(0)}); see ${shot}`);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(250);
      eq((await cell(page, 1, 1))?.v, 'Visible text 123', 'value after Enter');
      return `text ${contrast.dark.toFixed(0)} / background ${contrast.light.toFixed(0)} luminance`;
    } catch (e) { await failShot(page); throw e; } finally { await ctx.close(); }
  });
}

await check('edits like a user: values, a formula that recalculates, copy and paste, undo and redo, insert and delete rows', async () => {
  const { ctx, page } = await openApp('light');
  try {
    await typeInto(page, 0, 0, '10');
    await typeInto(page, 1, 0, '32');
    await typeInto(page, 2, 0, '=A1+A2');
    eq((await cell(page, 2, 0)).v, 42, 'formula result');
    await typeInto(page, 0, 0, '100');
    eq((await cell(page, 2, 0)).v, 132, 'recalculated after an edit');
    // copy A3 to B3: the relative formula moves with it
    await clickCell(page, 2, 0);
    await page.keyboard.press('Control+c');
    await clickCell(page, 2, 1);
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(400);
    const b3 = await cell(page, 2, 1);
    eq(b3.f, '=B1+B2', 'pasted formula is relative');
    // undo and redo
    await typeInto(page, 4, 0, 'oops');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    eq((await cell(page, 4, 0))?.v ?? null, null, 'undo removes the typed value');
    await page.keyboard.press('Control+y');
    await page.waitForTimeout(300);
    eq((await cell(page, 4, 0))?.v, 'oops', 'redo puts it back');
    // insert a row above row 1 through the API the right-click menu uses; the formula follows
    await page.evaluate(() => window.luckysheet.insertRow(0, { number: 1 }));
    await page.waitForTimeout(300);
    eq((await cell(page, 3, 0)).f, '=A2+A3', 'formula follows an inserted row');
    await page.evaluate(() => window.luckysheet.deleteRow(0, 0));
    await page.waitForTimeout(300);
    eq((await cell(page, 2, 0)).f, '=A1+A2', 'and a deleted one');
    await page.screenshot({ path: path.join(shots, 'edits.png') });
  } catch (e) { await failShot(page); throw e; } finally { await ctx.close(); }
});

await check('sort, filter, sheet add, rename and delete, then Save writes back to the opened file with everything kept', async () => {
  const { ctx, page } = await openApp('light');
  try {
    await openFile(page, fx('rich.xlsx'), { expectSheet: 'Q2 Data' });
    await typeInto(page, 1, 0, 'Northern');                                           // A2
    // sort Region A2:A5 descending with its rows (the API behind Data > Sort)
    await page.evaluate(() => { window.luckysheet.setRangeShow('A2:E5'); window.luckysheet.setRangeSort('desc'); });
    await page.waitForTimeout(400);
    await page.evaluate(() => { window.luckysheet.setRangeShow('A1:E5'); window.luckysheet.setRangeFilter('open'); });
    await page.waitForTimeout(300);
    await page.evaluate(() => { window.luckysheet.setSheetAdd({ sheetObject: { name: 'Added' } }); });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.luckysheet.setSheetName('Renamed Q2', { order: 1 }));
    await page.evaluate(() => window.luckysheet.setSheetActive(0));
    await page.waitForTimeout(400);
    await page.evaluate(() => window.luckysheet.setSheetDelete({ order: 2 }));             // Bob's
    await page.waitForTimeout(1800);                                                    // the structure poll marks the workbook changed
    await page.getByTestId('sheet-save').click();
    const file = await saved(page);
    const d = dumpXlsx(file);
    // the visible sheets in tab order; the hidden one may sit before or after the added one
    eq(d.sheets.filter((s) => s.state === 'visible').map((s) => s.name), ['Sales', 'Renamed Q2', 'Added'], 'sheets after add, rename, delete');
    const s = d.sheets[0];
    eq(['A2', 'A3', 'A4', 'A5'].map((a) => s.cells[a].v), ['West', 'South', 'Northern', 'East'], 'sorted descending');
    eq(s.cells.B2.v, 1000000, 'whole rows moved with the sort');
    eq(s.cells.B2.z, '"$"#,##0.00', 'currency format');
    eq(s.cells.C2.z, '0.0%', 'percent format');
    eq(s.cells.D3.z, 'yyyy-mm-dd', 'date format');
    eq(s.cells.B7.v, '=SUM(B2:B5)', 'SUM kept');
    eq(s.cells.B7.cached, 1000247.25, 'with its result saved');
    // a renamed sheet's references follow the rename (or the formula is lost): report what happened
    eq(s.cells.B8.v, "='Renamed Q2'!B2*2", 'cross-sheet formula follows the sheet rename');
    eq(s.merges, ['A10:C10'], 'merge');
    eq(s.freeze, 'B2', 'frozen panes');
    eq(s.cells.A11.link, 'https://example.com/a?b=1&c=2', 'hyperlink');
    eq(s.dv.length, 1, 'data validation');
    eq(s.cf.length >= 1, true, 'conditional formatting');
    assert(Object.values(s.cells).some((c) => c.v === EMOJI_TEXT), 'unicode text');
    eq(d.sheets.find((s) => s.name === 'Hidden')?.state, 'hidden', 'hidden sheet stays hidden');
    assert((s.widths.A ?? 0) >= 21, `column A width ${JSON.stringify(s.widths)}`);
    await page.screenshot({ path: path.join(shots, 'saved-rich.png') });
  } catch (e) { await failShot(page); throw e; } finally { await ctx.close(); }
});

await check('Save As CSV and TSV write the active sheet as shown; .xlsx Save As keeps formulas', async () => {
  const { ctx, page } = await openApp('light');
  try {
    await openFile(page, fx('rich.xlsx'), { expectSheet: 'Q2 Data' });
    await menu(page, 'sheet-saveas', 'saveas-csv');
    const csv = fs.readFileSync(await saved(page, 1), 'utf8');
    const lines = csv.replace(/^﻿/, '').split('\r\n');
    eq(lines[0], 'Region,Amount,Share,Date,Note,TRUE', 'CSV header');
    eq(lines[1], `North,"$1,234.50",25.0%,2024-01-15,${EMOJI_TEXT},FALSE`, 'CSV row as displayed');
    eq(lines[6], 'Total,"$1,000,247.25",,,,', 'formula result, padded to the full width');
    await menu(page, 'sheet-saveas', 'saveas-tsv');
    const tsv = fs.readFileSync(await saved(page, 2), 'utf8');
    assert(tsv.startsWith('Region\tAmount'), 'TSV');
    await menu(page, 'sheet-saveas', 'saveas-xlsx');
    const d = dumpXlsx(await saved(page, 3));
    eq(d.sheets[0].cells.B8.v, "='Q2 Data'!B2*2", 'formula');
  } catch (e) { await failShot(page); throw e; } finally { await ctx.close(); }
});

for (const name of ['comma-bom.csv', 'semicolon.csv', 'tabs.tsv', 'pipe.txt', 'utf16.csv']) {
  await check(`opens ${name}, edits one cell, saves it back in the same shape`, async () => {
    const { ctx, page } = await openApp('light');
    try {
      await openFile(page, fx(name));
      eq((await cell(page, 1, 2)).v, EMOJI_TEXT, 'unicode field');
      eq((await cell(page, 2, 2)).v, 'Lyon; "centre"', 'quoted field');
      await typeInto(page, 1, 0, 'Anne');
      await page.getByTestId('sheet-save').click();
      const out = fs.readFileSync(await saved(page));
      const src = fs.readFileSync(fx(name));
      const text = (b) => (b[0] === 0xff ? b.subarray(2).toString('utf16le') : b.toString('utf8'));
      // the one edit, and 1e3 is a number in a spreadsheet (as Excel reads it)
      const want = text(src).replace('Ann', 'Anne').replace('1e3', '1000');
      eq(text(out), name === 'utf16.csv' ? want.replace(/^﻿/, '') : want, 'saved text');
      if (name === 'comma-bom.csv') assert(out[0] === 0xef && out[1] === 0xbb, 'BOM kept');
    } catch (e) { await failShot(page); throw e; } finally { await ctx.close(); }
  });
}

await check(`a ${BIG.toLocaleString()}-row workbook opens without freezing the page, and saves`, async () => {
  const { ctx, page } = await openApp('light');
  try {
    // The page must keep answering while the file is read: measure the longest gap between animation frames.
    await page.evaluate(() => { window.__gap = 0; let last = performance.now(); const tick = (t) => { window.__gap = Math.max(window.__gap, t - last); last = t; window.__raf = requestAnimationFrame(tick); }; window.__raf = requestAnimationFrame(tick); });
    const ms = await openFile(page, fx('big.xlsx'));
    await page.waitForFunction((n) => window.luckysheet.getSheet().data.length >= n, BIG + 1, { timeout: 120000 });
    const gap = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__gap; });
    eq((await cell(page, BIG, 4)).v, Math.round(BIG * 1.25 * 2 * 100) / 100, 'last row formula');
    await page.evaluate(() => window.luckysheet.scroll({ targetRow: 40000 }));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(shots, 'big-scrolled.png') });
    const t1 = Date.now();
    await typeInto(page, 1, 1, 'edited');
    const editMs = Date.now() - t1;
    const t2 = Date.now();
    await page.getByTestId('sheet-save').click();
    const file = await saved(page);
    const saveMs = Date.now() - t2;
    timings.big = { rows: BIG, openMs: ms, longestFrameGapMs: Math.round(gap), editMs, saveMs, bytes: fs.statSync(file).size };
    assert(ms < 30000, `opening took ${ms} ms`);
    return `open ${ms} ms, longest freeze ${Math.round(gap)} ms, edit ${editMs} ms, save ${saveMs} ms`;
  } catch (e) { await failShot(page); throw e; } finally { await ctx.close(); }
});

await check('without the File System Access API, Save downloads a copy', async () => {
  const { ctx, page } = await openApp('light', { pickers: false });
  try {
    await page.evaluate(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; });
    await typeInto(page, 0, 0, 'hello');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('sheet-save').click()]);
    const file = path.join(work, 'download.xlsx');
    await dl.saveAs(file);
    eq(dumpXlsx(file).sheets[0].cells.A1.v, 'hello', 'downloaded workbook');
  } catch (e) { await failShot(page); throw e; } finally { await ctx.close(); }
});

await check('inside a cross-origin frame (the hosted web app embedded), Save downloads and offers "Open in a full window ↗"', async () => {
  const outer = await serve(dist, async (u, req, res) => {
    if (u.pathname !== '/embed') return false;
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<!doctype html><body style="margin:0"><iframe id="f" src="${base}/?tool=sheet-vue" style="width:1400px;height:900px;border:0"></iframe></body>`);
    return true;
  });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript(theme('light'));
  const page = await ctx.newPage();
  try {
    await page.goto(`http://localhost:${outer.port}/embed`);                         // another origin than 127.0.0.1
    const frame = page.frameLocator('#f');
    const inner = page.frames().find((f) => f.url().startsWith(base)) ?? (await page.waitForEvent('frameattached'));
    await inner.waitForFunction(() => window.luckysheet && document.querySelector('#luckysheet-cell-main'), null, { timeout: 30000 });
    const label = await frame.getByTestId('sheet-save').innerText();
    eq(label.trim(), 'Download', 'the button says what it will do');
    const [dl] = await Promise.all([page.waitForEvent('download'), frame.getByTestId('sheet-save').click()]);
    assert(/\.xlsx$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    await frame.getByText('Open in a full window ↗').waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(shots, 'iframe-download-notice.png') });
    const [popup] = await Promise.all([ctx.waitForEvent('page'), frame.getByText('Open in a full window ↗').click()]);
    assert(popup.url().startsWith(`${base}/?tool=sheet-vue`), `opens the app itself: ${popup.url()}`);
  } finally { await ctx.close(); await outer.close(); }
});

await browser.close();
await close();
fs.writeFileSync(path.join(shots, 'sheetvue-results.json'), JSON.stringify({ results, timings }, null, 1));
console.log(timings.big ? `timings: ${JSON.stringify(timings.big)}` : '');
process.exit(done());

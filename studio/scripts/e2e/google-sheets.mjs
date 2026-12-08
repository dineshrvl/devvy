// The Google Sheets screen end to end, in a real browser on the built app, against the backend's cloud routes
// with fake Google servers (backend/scripts/connect_fake_cloud.py): connect, open, send, conflict, 429, a dropped
// connection, an expired and a revoked sign-in. No Google account or network is needed.
//
//   cd studio && npx vite build && node scripts/e2e/google-sheets.mjs [--dist dist] [--shots DIR]
//
// Needs python3 with the backend's requirements (fastapi, httpx, uvicorn, openpyxl) and Playwright (see sheetvue.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { arg, assert, eq, launch, repo, reporter, serve, studio } from './_lib.mjs';

const dist = path.resolve(arg('dist', path.join(studio, 'dist')));
const shots = path.resolve(arg('shots', path.join(os.tmpdir(), 'devvy-e2e-sheets')));
fs.mkdirSync(shots, { recursive: true });
assert(fs.existsSync(path.join(dist, 'index.html')), `No built app in ${dist}: run npx vite build first.`);

/** The backend's cloud routes with fake providers. Resolves to { api, cloud, stop }. */
function startFakeBackend() {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn('python3', [path.join(repo, 'backend', 'scripts', 'connect_fake_cloud.py'), '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the fake backend did not start:\n${log}`)), 30000);
    const onData = async (d) => {
      log += d;
      const m = /Fake cloud on (\S+);/.exec(log);
      if (!m) return;
      const api = `http://127.0.0.1:${port}`;
      for (let i = 0; i < 50; i++) {
        try { if ((await fetch(`${api}/fake/state`)).ok) break; } catch { /* starting */ }
        await new Promise((r) => setTimeout(r, 200));
      }
      clearTimeout(timer);
      resolve({ api, cloud: m[1], stop: () => child.kill() });
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (d) => { log += d; });
    child.on('exit', (code) => reject(new Error(`the fake backend stopped (${code}):\n${log}`)));
  });
}

const backend = await startFakeBackend();
const fake = async (what, body) => (await fetch(`${backend.api}/fake/${what}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
const { port, close } = await serve(dist);
const base = `http://127.0.0.1:${port}`;
console.log(`Google Sheets end to end on ${base}, cloud routes on ${backend.api}, fake Google on ${backend.cloud}`);

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.addInitScript((api) => {
  localStorage.setItem('devvy-studio-v2', JSON.stringify({ state: { appTheme: 'light', focusAsked: true }, version: 1 }));
  globalThis.__DEVVY_BACKEND_URL__ = api;
}, backend.api);
// The consent page opens in a new tab at accounts.google.com: send it to the fake one, which approves and returns to the app.
await ctx.route('https://accounts.google.com/**', (route) => {
  const u = new URL(route.request().url());
  return route.fulfill({ status: 302, headers: { location: `${backend.cloud}/accounts.google.com${u.pathname}${u.search}` } });
});
const page = await ctx.newPage();
let answer = true;                        // what to answer window.confirm with
page.on('dialog', (d) => (answer ? d.accept() : d.dismiss()));

const r = reporter();
const shot = (name) => page.screenshot({ path: path.join(shots, `gsheets-${name}.png`) });
let n = 0;
const check = (name, fn) => r.check(name, async () => {
  n++;
  try { return await fn(); } catch (e) { await shot(`FAIL-${n}`).catch(() => {}); throw e; }
});
const done = r.done;
// Toasts already on screen are marked, so a check waits for the one its own action shows.
const markToasts = () => page.evaluate(() => document.querySelectorAll('[data-sonner-toast]').forEach((t) => t.setAttribute('data-seen', '')));
const toast = async (re, timeout = 20000) => {
  const t = page.locator('[data-sonner-toast]:not([data-seen])', { hasText: re }).first();
  await t.waitFor({ timeout });
  const text = await t.innerText();
  await markToasts();
  return text;
};
const sendCsv = async (text) => {
  await markToasts();
  await page.locator('[data-testid="push-file"]').setInputFiles({ name: 'plan.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
};
const values = async () => fake('state');

await page.goto(`${base}/?tool=google-sheets`);

await check('connect a Google account from the app (consent page, callback, account listed)', async () => {
  await page.getByText('No Google account is connected').waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Open Connections' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Connect/ }).first().click();
  await dialog.getByText('ann@gmail.test').waitFor({ timeout: 20000 });
  await shot('connected');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Choose a sheet' }).waitFor();
});

await check('open a sheet by its link: tabs, values and formulas', async () => {
  await page.getByLabel('Google Sheets link').fill('https://docs.google.com/spreadsheets/d/1BudgetFakeSheet0000000000000000000000000000/edit');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await page.locator('[data-testid="title"]', { hasText: 'Budget' }).waitFor({ timeout: 20000 });
  const table = page.locator('[data-testid="preview"]');
  assert((await table.innerText()).includes('1200'), 'B2 shown');
  assert(await table.locator('td[title="=SUM(B2:B3)"]').count() === 1, 'the formula is kept as a formula');
  await page.getByText('Notes', { exact: true }).waitFor();
  await shot('opened');
});

await check('send a CSV into one tab: cells typed as entered, the other tab kept', async () => {
  await sendCsv('Item,Cost\nRent,1300\nPower,80\nTotal,=SUM(B2:B3)\n');
  await toast(/cells? updated in "Plan"/);
  const v = await values();
  eq([v.Plan.B2, v.Plan.A3, v.Plan.B4], [1300, 'Power', '=SUM(B2:B3)'], 'Plan after the send');
  eq(v.Notes, { A1: 'Zürich 😀', A2: 'second tab' }, 'the other tab');
  assert((await page.locator('[data-testid="preview"]').innerText()).includes('1300'), 'the preview shows the new value');
});

await check('someone edited the sheet meanwhile: asked first, nothing overwritten when declined', async () => {
  await fake('edit', { sheet: 'Plan', cell: 'A3', value: 'Power (edited in Google)' });
  answer = false;
  await sendCsv('Item,Cost\nRent,1400\nPower,80\nTotal,=SUM(B2:B3)\n');
  await page.locator('[data-testid="preview"]', { hasText: 'Power (edited in Google)' }).waitFor({ timeout: 20000 });   // reloaded to look first
  answer = true;
  const v = await values();
  eq([v.Plan.B2, v.Plan.A3], [1300, 'Power (edited in Google)'], 'nothing overwritten');
});

await check('Google says "too many requests": the app waits and the send goes through', async () => {
  await fake('fail', { match: ':batchUpdate', status: 429, retry_after: 1, times: 2 });
  await sendCsv('Item,Cost\nRent,1500\nPower (edited in Google),80\nTotal,=SUM(B2:B3)\n');
  await toast(/cells? updated/);
  eq((await values()).Plan.B2, 1500, 'B2 after the rate limit lifted');
});

await check('the connection drops while sending: a clear error, nothing half-written, sending again works', async () => {
  await fake('drop', { match: ':batchUpdate', when: 'before' });
  await sendCsv('Item,Cost\nRent,1600\nPower (edited in Google),90\nTotal,=SUM(B2:B3)\n');
  const msg = await toast(/Could not reach the provider/);
  assert(/internet connection/.test(msg), `message: ${msg}`);
  eq([(await values()).Plan.B2, (await values()).Plan.B3], [1500, 80], 'unchanged');
  await shot('dropped');
  await sendCsv('Item,Cost\nRent,1600\nPower (edited in Google),90\nTotal,=SUM(B2:B3)\n');
  await toast(/cells? updated/);
  eq([(await values()).Plan.B2, (await values()).Plan.B3], [1600, 90], 'sent the second time');
});

await check('the answer to a send is lost (Google applied it): sending again is not a conflict', async () => {
  await fake('drop', { match: ':batchUpdate', when: 'after' });
  answer = false;                         // a conflict question here would be a bug: decline it so the check fails
  await sendCsv('Item,Cost\nRent,1700\nPower (edited in Google),90\nTotal,=SUM(B2:B3)\n');
  await toast(/Could not reach the provider/);
  await sendCsv('Item,Cost\nRent,1700\nPower (edited in Google),90\nTotal,=SUM(B2:B3)\n');
  await toast(/0 cells updated/);
  answer = true;
  eq((await values()).Plan.B2, 1700, 'B2');
});

await check('an expired sign-in is renewed without asking', async () => {
  await fake('expire', {});
  await page.getByRole('button', { name: 'Reload from Google' }).click();
  await page.locator('[data-testid="preview"]', { hasText: '1700' }).waitFor({ timeout: 20000 });
  assert(await page.locator('text=Connect the account again').count() === 0, 'no reconnect prompt');
});

await check('a revoked sign-in says to connect again, and Connections offers Reconnect', async () => {
  await fake('revoke', {});
  await page.getByRole('button', { name: 'Reload from Google' }).click();
  await page.getByText(/no longer accepts this connection.*Connect the account again/).waitFor({ timeout: 20000 });
  await shot('revoked');
  await page.getByRole('button', { name: 'Connections' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reconnect' }).waitFor({ timeout: 10000 });
  await shot('reconnect');
  await page.keyboard.press('Escape');
});

await browser.close();
await close();
backend.stop();
process.exit(done());

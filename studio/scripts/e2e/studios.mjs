#!/usr/bin/env node
// Smoke test of Studios (docs/navigation.md) on the built app: open JSON Studio from the side panel,
// switch its sections, then search "json to csv" and land in Converters › JSON from/to with the mode
// selected. Screenshots go to $SHOTS (default: a temporary folder).
//
//   npm run build && node scripts/e2e/studios.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, reporter, serve, studio } from './_lib.mjs';

const dist = path.join(studio, 'dist');
const shots = process.env.SHOTS ?? fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-studios-'));
fs.mkdirSync(shots, { recursive: true });
const { check, done } = reporter();
const server = await serve(dist);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 860 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
// A profile that has answered the first-run questions.
await page.addInitScript(() => {
  if (!localStorage.getItem('devvy-studio-v2')) localStorage.setItem('devvy-studio-v2', JSON.stringify({ state: { teamAsked: true, focusAsked: true, expanded: [], pane: 'tools', sidebarOpen: true }, version: 1 }));
});
await page.goto(`http://127.0.0.1:${server.port}/`);
await page.getByRole('textbox', { name: 'Filter tools' }).waitFor({ timeout: 30000 });

await check('the side panel lists studios under categories', async () => {
  await page.getByRole('button', { name: /^Data\b/ }).first().click();
  await page.locator('[data-studio-row="json"]').waitFor();
  const rows = await page.locator('[data-studio-row]').count();
  if (rows < 3) throw new Error(`only ${rows} studio rows under Data`);
});

await check('JSON Studio opens with its sections as tabs', async () => {
  await page.locator('[data-studio-row="json"] button').first().click();
  await page.locator('[data-testid="studio-bar"][data-studio="json"]').waitFor();
  const tabs = await page.locator('[data-testid="studio-bar"] [role=tab][data-section]').allInnerTexts();
  if (!tabs.includes('Format & validate') || !tabs.includes('Query')) throw new Error(`sections: ${tabs.join(', ')}`);
  await page.screenshot({ path: path.join(shots, '1-json-studio.png') });
});

await check('switching sections switches the screen in the same tab', async () => {
  const before = await page.locator('[role=tab][data-active]').count();
  await page.locator('[data-testid="studio-bar"] [data-section="format"]').click();
  await page.locator('[data-testid="studio-bar"] [data-section="format"][aria-selected=true]').waitFor();
  await page.getByRole('heading', { name: 'JSON Formatter' }).waitFor();
  await page.locator('[data-testid="studio-bar"] [data-section="query"]').click();
  await page.locator('[data-testid="studio-items"]').waitFor();
  await page.screenshot({ path: path.join(shots, '2-json-query.png') });
  await page.locator('[data-testid="studio-bar"] [data-section="format"]').click();
  await page.getByRole('heading', { name: 'JSON Formatter' }).waitFor();
  const after = await page.locator('[role=tab][data-active]').count();
  if (after !== before) throw new Error(`tabs changed from ${before} to ${after}`);
});

await check('search "json to csv" lands in Converters › JSON from/to with the mode selected', async () => {
  await page.keyboard.press('Control+k');
  const input = page.getByPlaceholder(/Search tools/);
  await input.fill('json to csv');
  const first = page.locator('[cmdk-item]').first();
  await first.waitFor();
  const crumb = await first.locator('[data-testid="result-crumb"]').innerText();
  if (!crumb.includes('Converters') || !crumb.includes('JSON from/to')) throw new Error(`breadcrumb: ${crumb}`);
  await page.screenshot({ path: path.join(shots, '3-search.png') });
  await page.keyboard.press('Enter');
  await page.locator('[data-testid="studio-bar"][data-studio="converters"] [data-section="json"][aria-selected=true]').waitFor();
  await page.locator('[data-testid="studio-items"] [data-item="json-to-csv"][aria-selected=true]').waitFor();
  // Revealed in the side panel: the Converters studio is open there.
  await page.locator('[data-studio-row="converters"] [data-section-row="json"]').first().waitFor();
  await page.screenshot({ path: path.join(shots, '4-converters.png') });
});

await check('no page errors', async () => { if (errors.length) throw new Error(errors.join('\n')); });

await browser.close();
await server.close();
console.log(`Screenshots: ${shots}`);
done();

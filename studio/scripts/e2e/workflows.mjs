/**
 * Workflows, end to end: build workflows on the canvas, run them, save, reload, rename, duplicate,
 * delete, export and import; every built-in template; the same workflow through the Node runner
 * (dist-runner/runner.mjs, as scheduled runs use it) and through the backend scheduler's Run now.
 * See harness.mjs for how to run it (also needs `npm run build:runner`).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { STUDIO, checklist, expect, openApp, openTool, serveApp, shot, startBackend } from './harness.mjs';

const backend = await startBackend();
const app = await serveApp();
const { browser, page } = await openApp(app, backend);
const t = checklist(page);
const work = mkdtempSync(join(tmpdir(), 'devvy-e2e-wf-'));
const RUNNER = join(STUDIO, 'dist-runner', 'runner.mjs');

// ---------------------------------------------------------------- helpers, as a user does it
const editor = () => page.getByTestId('workflow-editor');
const list = () => page.getByRole('complementary', { name: 'Workflows' });
const node = (title) => editor().locator('[data-testid^="node-"]').filter({ hasText: title }).first();
const tab = (scope, name) => scope.getByRole('tab', { name, exact: typeof name === 'string' }).first().click();

async function newWorkflow(name) {
  await list().getByRole('button', { name: 'New workflow' }).click();
  await editor().waitFor();
  await editor().getByLabel('Workflow name').fill(name);
}
/** Add a step from the step palette; with a step selected, the new one is connected after it. */
async function addStep(search, item = search) {
  await editor().getByRole('button', { name: 'Add a step' }).first().click();
  await page.getByPlaceholder(/Search steps and tools/).fill(search);
  try { await page.locator('[cmdk-item]').filter({ hasText: item }).first().click(); } catch (e) { await page.keyboard.press('Escape'); throw e; }
  await page.getByPlaceholder(/Search steps and tools/).waitFor({ state: 'detached' });
}
async function setField(label, value) {
  const f = editor().getByLabel(label, { exact: true }).first();
  await f.fill(value);
}
async function choose(label, option) {
  await editor().getByText(label, { exact: true }).locator('..').getByRole('combobox').click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
async function run(inputs) {
  await editor().getByRole('button', { name: 'Run', exact: true }).click();
  if (inputs) {
    const form = page.getByRole('dialog').filter({ hasText: 'Run with these inputs' });
    await form.waitFor();
    for (const [label, v] of Object.entries(inputs)) {
      if (v && typeof v === 'object' && v.files) await form.getByLabel(label).setInputFiles(v.files);
      else await form.getByLabel(label).fill(v);
    }
    await form.getByRole('button', { name: 'Run', exact: true }).click();
  }
  await page.waitForFunction(() => /^(Finished|Failed|Stopped) in/.test([...document.querySelectorAll('[data-testid=workflow-editor] span')].map((s) => s.textContent).find((x) => /^(Finished|Failed|Stopped) in/.test(x ?? '')) ?? ''), null, { timeout: 60000 });
  return (await editor().locator('span').filter({ hasText: /^(Finished|Failed|Stopped) in/ }).first().innerText()).split(' ')[0];
}
/** Read until `ok` holds: Monaco draws its lines a moment after the value changes. */
async function settled(read, ok, ms = 15000) {
  const end = Date.now() + ms;
  let text = '';
  while (Date.now() < end) { text = await read(); if (ok(text)) return text; await page.waitForTimeout(100); }
  return text;
}
async function outputsText(ok = (x) => x.length > 2) {
  await tab(editor(), /^Outputs/);
  return settled(async () => (await editor().locator('.monaco-editor .view-lines, pre, table').allInnerTexts()).join('\n').replace(/\u00a0/g, ' '), ok);
}
async function logText() { await tab(editor(), 'Run log'); return editor().innerText(); }

// ---------------------------------------------------------------- scenarios
await openTool(page, 'Workflows', 'Workflows');
await page.getByRole('complementary', { name: 'Workflows' }).waitFor();

await t.step('from scratch: Value (CSV) -> CSV to JSON -> Filter rows -> Workflow output, run', async () => {
  await newWorkflow('E2E CSV pipeline');
  await addStep('Value', /^Value/);
  await setField('Value', 'name,age\nAda,36\nTim,12\nGrace,45');
  await addStep('CSV to JSON', 'CSV to JSON');
  await addStep('Filter rows', 'Filter rows');
  await setField('Keep when', 'item.age >= 18');
  await addStep('Workflow output', 'Workflow output');
  await shot(page, 'wf-01-scratch-canvas');
  const status = await run();
  const out = await outputsText((x) => x.includes('Grace'));
  await shot(page, 'wf-02-scratch-run');
  expect(status === 'Finished', `${status}\n${await logText()}`);
  expect(out.includes('Ada') && out.includes('Grace') && !out.includes('Tim'), JSON.stringify(out));
});

await t.step('a failing step says which step and why; earlier outputs stay visible', async () => {
  await newWorkflow('E2E failing JS');
  await addStep('Value', /^Value/);
  await setField('Value', 'hello');
  await addStep('Run JavaScript', /^Run JavaScript/);
  const code = editor().locator('.monaco-editor').first();
  if (await code.count()) { await code.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText("throw new Error('the code step broke on ' + input)"); }
  else await setField('Code', "throw new Error('the code step broke on ' + input)");
  await addStep('Workflow output', 'Workflow output');
  const status = await run();
  const log = await logText();
  await shot(page, 'wf-03-failing-step');
  expect(status === 'Failed', status);
  expect(log.includes('the code step broke on hello'), log);
  // The Value step's output is still there to look at.
  await node('Value').click();
  await tab(editor(), 'Last run');
  expect((await editor().innerText()).includes('hello'), 'Value output not shown');
});

await t.step('JavaScript step transforms data', async () => {
  await newWorkflow('E2E JS');
  await addStep('Value', /^Value/);
  await choose('Type', 'JSON');
  await setField('Value', '[1,2,3]');
  await addStep('Run JavaScript', /^Run JavaScript/);
  const code = editor().locator('.monaco-editor').first();
  if (await code.count()) { await code.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('return input.map((n) => n * 10)'); }
  else await setField('Code', 'return input.map((n) => n * 10)');
  await addStep('Workflow output', 'Workflow output');
  const status = await run();
  const out = await outputsText((x) => x.includes('30'));
  expect(status === 'Finished', `${status}\n${await logText()}`);
  expect(/10[\s\S]*20[\s\S]*30/.test(out), out);
});

await t.step('HTTP request -> JSONPath query -> output', async () => {
  await newWorkflow('E2E HTTP');
  await addStep('API request', /^API request/);
  await setField('URL', `${backend.url}/api/`);
  await addStep('JSONPath', 'JSONPath and JMESPath query');
  await setField('JSONPath', '$..engine');
  await shot(page, 'wf-04-http-inspector');
  await addStep('Workflow output', 'Workflow output');
  const status = await run();
  const out = await outputsText((x) => x.includes('devvy'));
  await shot(page, 'wf-05-http-run');
  expect(status === 'Finished', `${status}\n${await logText()}`);
  expect(out.includes('"devvy"'), out);
});

await t.step('Excel file input -> Excel to CSV -> output', async () => {
  const { default: XLSX } = await import('xlsx');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['city', 'people'], ['Lisbon', 545000], ['Oslo', 709000]]), 'Cities');
  const xlsx = join(work, 'cities.xlsx');
  writeFileSync(xlsx, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  await newWorkflow('E2E Excel');
  await addStep('Workflow input', 'Workflow input');
  await choose('Type', 'File');
  await setField('Label', 'Workbook');
  await addStep('Excel to CSV', 'Excel to CSV');
  await addStep('Workflow output', 'Workflow output');
  const status = await run({ Workbook: { files: [xlsx] } });
  const out = await outputsText((x) => x.includes('Oslo'));
  await shot(page, 'wf-06-excel');
  expect(status === 'Finished', `${status}\n${await logText()}`);
  expect(out.includes('city,people') && out.includes('Oslo,709000'), JSON.stringify(out));
});

const open = (name) => list().getByRole('button', { name, exact: true }).first().click();

await t.step('rename, reload the page: the workflows are still there and run again', async () => {
  await open('E2E CSV pipeline');
  await editor().getByLabel('Workflow name').fill('E2E CSV pipeline renamed');
  await editor().getByLabel('Workflow name').press('Tab');
  await page.waitForTimeout(1500);
  await page.reload();
  // The open tab comes back after a reload.
  await list().waitFor();
  for (const name of ['E2E CSV pipeline renamed', 'E2E JS', 'E2E HTTP', 'E2E Excel', 'E2E failing JS']) await list().getByRole('button', { name, exact: true }).waitFor();
  await open('E2E CSV pipeline renamed');
  const status = await run();
  const out = await outputsText((x) => x.includes('Grace'));
  await shot(page, 'wf-07-after-reload');
  expect(status === 'Finished' && out.includes('Grace') && !out.includes('Tim'), `${status} ${JSON.stringify(out)}`);
});

await t.step('duplicate, then delete the copy', async () => {
  const row = list().locator('div.group').filter({ has: page.getByRole('button', { name: 'E2E JS', exact: true }) });
  await row.hover();
  await row.getByRole('button', { name: 'Duplicate' }).click();
  await list().getByRole('button', { name: 'E2E JS copy', exact: true }).waitFor();
  const status = await run();
  expect(status === 'Finished', `the copy: ${status}`);
  const copy = list().locator('div.group').filter({ has: page.getByRole('button', { name: 'E2E JS copy', exact: true }) });
  page.once('dialog', (d) => d.accept());
  await copy.hover();
  await copy.getByRole('button', { name: 'Delete' }).click();
  await list().getByRole('button', { name: 'E2E JS copy', exact: true }).waitFor({ state: 'detached' });
  await list().getByRole('button', { name: 'E2E JS', exact: true }).waitFor();
});

let exported = '';
await t.step('export a workflow file and import it again (it asks for a review before running)', async () => {
  await open('E2E CSV pipeline renamed');
  const [download] = await Promise.all([page.waitForEvent('download'), editor().getByRole('button', { name: 'Export as a file' }).click()]);
  exported = join(work, download.suggestedFilename());
  await download.saveAs(exported);
  const data = JSON.parse(readFileSync(exported, 'utf8'));
  expect(data.workflows?.[0]?.name === 'E2E CSV pipeline renamed', readFileSync(exported, 'utf8').slice(0, 300));
  const before = await list().locator('div.group').count();
  await page.locator('input[type=file][accept=".json,application/json"]').setInputFiles(exported);
  await page.waitForFunction((n) => document.querySelectorAll('aside[aria-label=Workflows] div.group').length === n + 1, before);
  await editor().getByRole('button', { name: 'I have reviewed it' }).click();
  const status = await run();
  const out = await outputsText((x) => x.includes('Grace'));
  await shot(page, 'wf-08-imported');
  expect(status === 'Finished' && out.includes('Grace'), `${status} ${out}`);
});

await t.step('the exported file runs with the Node runner (as scheduled runs do)', async () => {
  expect(existsSync(RUNNER), 'Build the runner first: npm run build:runner');
  const out = execFileSync(process.execPath, [RUNNER, 'run', exported, '--json', '--quiet'], { encoding: 'utf8' });
  const r = JSON.parse(out.trim().split('\n').pop());
  const text = JSON.stringify(r.outputs);
  expect(r.status === 'done' && text.includes('Grace') && !text.includes('Tim'), out);
});

await t.step('the runner names the failing step and why, and exits with 1', async () => {
  const wf = { id: 'wf_fail', name: 'fails', steps: [
    { id: 'v', kind: 'value', name: 'Value', settings: { type: 'text', value: 'x' }, inputs: {}, position: { x: 0, y: 0 } },
    { id: 'boom', kind: 'js', name: 'Boom', settings: { code: "throw new Error('broke on ' + input)", timeout: 5 }, inputs: {}, position: { x: 300, y: 0 } },
  ], edges: [{ id: 'e1', from: { step: 'v', port: 'value' }, to: { step: 'boom', port: 'input' } }] };
  const file = join(work, 'fail.json');
  writeFileSync(file, JSON.stringify(wf));
  let code = 0; let out = '';
  try { out = execFileSync(process.execPath, [RUNNER, 'run', file, '--json', '--quiet'], { encoding: 'utf8' }); } catch (e) { code = e.status; out = String(e.stdout); }
  const r = JSON.parse(out.trim().split('\n').pop());
  expect(code === 1 && r.status === 'failed' && r.steps.boom.status === 'failed' && /broke on x/.test(r.steps.boom.error) && r.steps.v.status === 'done', `${code} ${out}`);
});

await t.step('Schedule on the free plan: create a schedule, Run now, the run shows in the history', async () => {
  await open('E2E CSV pipeline renamed');
  await editor().getByRole('button', { name: 'Schedule', exact: true }).click();
  const panel = page.getByTestId('schedule-panel');
  await panel.getByText(/Scheduled workflows are part of Pro/).waitFor();
  await panel.getByText('Paused: only Run now').waitFor({ timeout: 3000 }).catch(() => { throw new Error('A new schedule starts switched on, so Create schedule asks for Pro'); });
  await panel.getByRole('button', { name: 'Create schedule' }).click();
  await panel.getByRole('button', { name: 'Run now' }).click();
  const history = await settled(async () => {
    const h = await panel.getByTestId('schedule-history').innerText();
    if (!/\bdone\b|\bfailed\b/i.test(h)) await panel.getByRole('button', { name: 'Reload history' }).click();
    return h;
  }, (h) => /\bdone\b|\bfailed\b/i.test(h), 60000);
  await shot(page, 'wf-09-run-now');
  expect(/\bdone\b/i.test(history) && history.includes('manual') && history.includes('Grace') && !history.includes('Tim'), history);
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
});

await t.step('backend: turning a schedule on needs Pro (402); Run now of a paused one is free', async () => {
  const h = { 'Content-Type': 'application/json', 'X-Devvy-Key': backend.key };
  const wf = JSON.parse(readFileSync(exported, 'utf8')).workflows[0];
  const body = { name: 'api', kind: 'workflow', trigger: 'interval', intervalMinutes: 60, enabled: true, workflowId: wf.id, workflow: wf };
  const on = await fetch(`${backend.url}/api/cron/create`, { method: 'POST', headers: h, body: JSON.stringify(body) });
  expect(on.status === 402, `an enabled schedule on the free plan: ${on.status} ${await on.text()}`);
  const off = await fetch(`${backend.url}/api/cron/create`, { method: 'POST', headers: h, body: JSON.stringify({ ...body, enabled: false }) });
  expect(off.ok, `${off.status} ${await off.clone().text()}`);
  const job = await off.json();
  let r = await (await fetch(`${backend.url}/api/cron/${job.id}/run`, { method: 'POST', headers: h, body: '{}' })).json();
  for (let i = 0; i < 120 && !['done', 'failed'].includes(r.status); i++) {
    await new Promise((x) => setTimeout(x, 500));
    r = await (await fetch(`${backend.url}/api/cron/${job.id}/runs/${r.id}`, { headers: h })).json();
  }
  expect(r.status === 'done' && r.trigger === 'manual', JSON.stringify(r).slice(0, 600));
});

/** A small valid RGB PNG. */
function makePng(w, h) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = Buffer.concat(Array.from({ length: h }, (_, y) => Buffer.from([0, ...Array.from({ length: w }, (_, x) => [x * 60, y * 80, 200]).flat()])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const TEMPLATE_NAMES = [...readFileSync(join(STUDIO, 'src/workflows/templates.ts'), 'utf8').matchAll(/^\s+id: '[^']+', name: '([^']+)'/gm)].map((m) => m[1]);
async function fromTemplate(name) {
  if (!(await list().locator('button[title]').first().isVisible().catch(() => false))) await list().getByRole('button', { name: /^Templates/ }).click();
  await list().locator('button[title]').filter({ hasText: name }).first().click();
  await editor().getByLabel('Workflow name').waitFor();
  await page.waitForFunction((n) => document.querySelector('[data-testid=workflow-editor] [aria-label="Workflow name"]')?.value === n, name);
}

await t.step(`every built-in template (${TEMPLATE_NAMES.length}) opens on the canvas with no problems to fix (the AI ones say AI steps need Pro)`, async () => {
  expect(TEMPLATE_NAMES.length >= 16, `found ${TEMPLATE_NAMES.length} templates`);
  const bad = [];
  for (const name of TEMPLATE_NAMES) {
    await fromTemplate(name);
    await page.waitForTimeout(300);
    const nodes = await editor().locator('[data-testid^="node-"]').count();
    if (!nodes) bad.push(`${name}: no steps on the canvas`);
    const blocked = editor().getByText(/problems? to fix before running/);
    if (await blocked.count()) {
      await blocked.click();
      const problems = (await editor().innerText()).split('Problems (').pop().split('\n').slice(1).filter((l) => l.trim());
      // AI steps are an Enterprise feature: without a licence the AI templates say so before running. Anything else is a problem.
      const other = problems.filter((l) => /: /.test(l) && !/steps are an Enterprise feature/.test(l));
      if (other.length || !/\bAI\b/.test(name)) bad.push(`${name}: ${problems.join(' | ')}`);
    }
  }
  await shot(page, 'wf-10-templates');
  expect(!bad.length, bad.join('\n'));
});

await t.step('the templates that work offline run to the end', async () => {
  const png = join(work, 'dot.png');
  writeFileSync(png, makePng(4, 3));
  const csv = join(work, 'people.csv');
  writeFileSync(csv, ' name , age \nAda,36\n\nAda,36\nTim,12\n');
  const runs = {
    'Decode a JWT and check that it has not expired': null,
    'Extract, de-duplicate and sort email addresses': null,
    'Generate TypeScript types from JSON': null,
    'Filter and sort CSV rows': null,
    'Markdown to HTML to PDF': null,
    'Clean a CSV file and convert it to JSON': { 'CSV file *': { files: [csv] } },
    'Resize and compress images into a ZIP': { 'Images *': { files: [png, png] } },
    'Hash a batch of files into a table': { 'Files *': { files: [csv, png] } },
  };
  const failed = [];
  for (const [name, inputs] of Object.entries(runs)) {
    await fromTemplate(name);
    await editor().getByRole('button', { name: 'Run', exact: true }).click();
    const form = page.getByRole('dialog').filter({ hasText: 'Run with these inputs' });
    if (await form.waitFor({ timeout: 1500 }).then(() => true, () => false)) {
      for (const [label, v] of Object.entries(inputs ?? {})) await form.getByLabel(label, { exact: true }).setInputFiles(v.files);
      await form.getByRole('button', { name: 'Run', exact: true }).click();
    }
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=workflow-editor] span')].some((s) => /^(Finished|Failed|Stopped) in/.test(s.textContent ?? '')), null, { timeout: 90000 });
    const status = (await editor().locator('span').filter({ hasText: /^(Finished|Failed|Stopped) in/ }).first().innerText()).split(' ')[0];
    if (status !== 'Finished') {
      await shot(page, `wf-11-template-${name.slice(0, 24).replace(/\W+/g, '-')}`);
      failed.push(`${name}: ${status}: ${(await logText()).split('\n').filter((l) => /error|fail|could|cannot/i.test(l)).slice(0, 4).join(' | ')}`);
    }
  }
  expect(!failed.length, failed.join('\n'));
});

await t.step('no uncaught errors in the page', async () => { expect(!page.errors?.length, (page.errors ?? []).join('\n')); });

await browser.close();
app.close();
t.done();

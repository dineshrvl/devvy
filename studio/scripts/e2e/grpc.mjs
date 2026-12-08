/**
 * gRPC Tester, end to end: the built app, the real backend and a real gRPC server
 * (backend/tests/grpc_demo_server.py). See harness.mjs for how to run it.
 */
import { join } from 'node:path';
import { BACKEND, checklist, expect, openApp, openTool, serveApp, shot, startBackend, startGrpcDemo } from './harness.mjs';

const demo = await startGrpcDemo();
const backend = await startBackend();
const app = await serveApp();
const { browser, page } = await openApp(app, backend);
const t = checklist(page);
const tester = page.getByTestId('grpc-tester').last();

// ---------------------------------------------------------------- helpers, as a user does it
const tab = (scope, name) => scope.getByRole('tab', { name, exact: typeof name === 'string' }).first().click();
const section = (name) => tab(tester, name);
async function setMessage(value) {
  await section(/^Messages?$/);
  const ed = tester.locator('.monaco-editor').first();
  await ed.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(typeof value === 'string' ? value : JSON.stringify(value));
}
async function messageText() {
  await section(/^Messages?$/);
  return nbsp(await tester.locator('.monaco-editor').first().locator('.view-lines').innerText());
}
async function chooseMethod(name) {
  const triggers = tester.locator('button[role=combobox]');
  await triggers.nth(2).click();
  await page.getByRole('option', { name: new RegExp(`^${name}\\b`) }).click();
}
async function invoke() {
  await tester.getByTestId('grpc-send-button').click();
  await page.waitForFunction(() => {
    const s = [...document.querySelectorAll('[data-testid=grpc-status]')].pop();
    return s && /^\d+ [A-Z_]+$/.test(s.textContent.trim());
  }, null, { timeout: 30000 });
  return (await tester.getByTestId('grpc-status').innerText()).trim();
}
const nbsp = (s) => s.replace(/\u00a0/g, ' ');
/** Monaco draws its lines a moment after the value changes: read until `ok` holds (or give the last text). */
async function settled(read, ok, ms = 5000) {
  const end = Date.now() + ms;
  let text = '';
  while (Date.now() < end) { text = await read(); if (ok(text)) return text; await new Promise((r) => setTimeout(r, 100)); }
  return text;
}
const responseText = () => tester.locator('.monaco-editor').last().locator('.view-lines').innerText().then(nbsp).catch(() => '');
const timelineText = () => tester.getByTestId('grpc-timeline').innerText();
async function setServer(v) { const i = tester.getByTestId('grpc-server-input'); await i.fill(v); }

// ---------------------------------------------------------------- scenarios
await openTool(page, 'gRPC Tester', 'gRPC');
await tester.waitFor();

await t.step('reflection lists the services and methods', async () => {
  await setServer(`localhost:${demo.plain}`);
  await section('Definition');
  await tester.getByText('Server reflection', { exact: true }).click();
  await tester.getByTestId('grpc-reflect-button').click();
  await tester.getByText('demo.v1.Demo', { exact: true }).first().waitFor({ timeout: 20000 });
  for (const m of ['Echo', 'Count', 'Sum', 'Chat']) await tester.getByRole('button', { name: new RegExp(`^${m}`) }).first().waitFor();
  await shot(page, 'grpc-01-reflection');
});

await t.step('a request template is generated for the method (enums, maps, oneofs, well-known types)', async () => {
  await tester.getByRole('button', { name: /^Echo/ }).first().click();
  const text = await settled(messageText, (x) => x.includes('"meta"'));
  for (const f of ['"text"', '"color"', '"tags"', '"counts"', '"when"', '"extra"', '"meta"']) expect(text.includes(f), `template lacks ${f}:\n${text}`);
  await shot(page, 'grpc-02-template');
});

await t.step('unary Invoke with metadata, headers and trailers', async () => {
  await section(/^Metadata/);
  const keys = tester.getByPlaceholder('Key');
  await keys.first().fill('x-user');
  await tester.getByPlaceholder('Value').first().fill('ada');
  await setMessage({ text: 'Ada', color: 'GREEN', tags: ['a'], counts: { x: 1 }, when: '2024-01-02T03:04:05Z', extra: { k: [1, 'two'] },
    any: { '@type': 'type.googleapis.com/demo.common.Meta', requestId: 'r1' }, beta: '42' });
  expect((await invoke()) === '0 OK', 'status is not OK');
  const out = await settled(responseText, (x) => x.includes('demo.common.Meta'));
  expect(out.includes('Hello Ada') && out.includes('"x-user": "ada"') && out.includes('2024-01-02T03:04:05Z') && out.includes('demo.common.Meta'), `response:\n${out}`);
  await tab(tester, /^Trailers/);
  expect((await tester.innerText()).includes('x-trailer'), 'no trailers shown');
  await tab(tester, /^Headers/);
  expect((await tester.innerText()).includes('x-served-by'), 'no headers shown');
  await shot(page, 'grpc-03-unary');
});

await t.step('server stream shows every reply', async () => {
  await chooseMethod('Count');
  await setMessage({ n: 3, delay_ms: 50 });
  expect((await invoke()) === '0 OK', 'not OK');
  const text = await timelineText();
  expect(['Reply 1 of 3', 'Reply 2 of 3', 'Reply 3 of 3'].every((s) => text.includes(s)), text);
  await shot(page, 'grpc-04-server-stream');
});

await t.step('client stream sends every message of the array', async () => {
  await chooseMethod('Sum');
  await setMessage([{ text: 'a' }, { text: 'b' }, { text: 'c' }]);
  expect((await invoke()) === '0 OK', 'not OK');
  const text = await timelineText().catch(() => responseText());
  expect(text.includes('"count": 3'), text);
  await shot(page, 'grpc-05-client-stream');
});

await t.step('bidirectional stream', async () => {
  await chooseMethod('Chat');
  await setMessage([{ text: 'one' }, { text: 'two' }]);
  expect((await invoke()) === '0 OK', 'not OK');
  const text = await timelineText();
  expect(text.includes('You said one') && text.includes('You said two'), text);
  await shot(page, 'grpc-06-bidi');
});

await t.step('bidirectional stream kept open: Send message, End stream', async () => {
  await section('Settings');
  await tester.getByText('Keep the request stream open', { exact: true }).locator('..').getByRole('switch').click();
  await setMessage([{ text: 'first' }]);
  await tester.getByTestId('grpc-send-button').click();
  await tester.getByTestId('grpc-send-more').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid=grpc-timeline]')?.textContent.includes('You said first'));
  await setMessage({ text: 'second' });
  await tester.getByTestId('grpc-send-more').click();
  await page.waitForFunction(() => document.querySelector('[data-testid=grpc-timeline]')?.textContent.includes('You said second'));
  await tester.getByRole('button', { name: 'End stream' }).click();
  await page.waitForFunction(() => /^0 OK$/.test([...document.querySelectorAll('[data-testid=grpc-status]')].pop()?.textContent.trim() ?? ''));
  await section('Settings');
  await tester.getByText('Keep the request stream open', { exact: true }).locator('..').getByRole('switch').click();
  await shot(page, 'grpc-07-bidi-open');
});

await t.step('NOT_FOUND is shown with its message', async () => {
  await chooseMethod('Echo');
  await setMessage({ text: 'widget', fail: 'NOT_FOUND' });
  expect((await invoke()) === '5 NOT_FOUND', 'not NOT_FOUND');
  expect((await tester.innerText()).includes('No item called widget.'), 'message missing');
});

await t.step('UNAVAILABLE is shown with a hint', async () => {
  await setMessage({ fail: 'UNAVAILABLE' });
  expect((await invoke()) === '14 UNAVAILABLE', 'not UNAVAILABLE');
  const text = await tester.innerText();
  expect(text.includes('pretending to be down') && text.includes('UNAVAILABLE usually means'), text);
});

await t.step('INVALID_ARGUMENT shows the BadRequest field violations', async () => {
  await setMessage({ fail: 'INVALID_ARGUMENT' });
  expect((await invoke()) === '3 INVALID_ARGUMENT', 'not INVALID_ARGUMENT');
  const details = await tester.getByTestId('grpc-error-details').innerText();
  expect(details.includes('text: must not be empty') && details.includes('tags[0]: must be lowercase'), details);
  await shot(page, 'grpc-08-invalid-argument');
});

await t.step('the deadline from Settings ends a slow call with DEADLINE_EXCEEDED', async () => {
  await section('Settings');
  const deadline = tester.getByText('Deadline (seconds)').locator('..').locator('input');
  await deadline.fill('1');
  await setMessage({ text: 'slow', sleep_ms: 3000 });
  expect((await invoke()) === '4 DEADLINE_EXCEEDED', 'not DEADLINE_EXCEEDED');
  await section('Settings');
  await deadline.fill('30');
});

await t.step('a message that does not match the type is explained', async () => {
  await setMessage({ colour: 'RED' });
  await tester.getByTestId('grpc-send-button').click();
  await tester.getByText('The call was not completed').waitFor({ timeout: 15000 });
  expect((await tester.innerText()).includes('colour'), 'field name not in the error');
});

await t.step('large replies (5 MB)', async () => {
  await setMessage({ text: 'big', pad_bytes: 5000000 });
  expect((await invoke()) === '0 OK', 'not OK');
});

await t.step('{{variables}} are substituted in the address and the message', async () => {
  await page.getByRole('button', { name: /Variables/ }).first().click().catch(() => undefined);
  const name = page.getByLabel('Variable name');
  if (!(await name.count())) await page.locator('[aria-label*="ariable"]').first().click();
  await page.getByRole('button', { name: /Add a variable|Add variable/ }).first().click().catch(() => undefined);
  await page.getByLabel('Variable name').last().fill('grpc_host');
  await page.getByLabel('Variable value').last().fill(`127.0.0.1:${demo.plain}`);
  await page.getByRole('button', { name: /Add a variable|Add variable/ }).first().click().catch(() => undefined);
  await page.getByLabel('Variable name').last().fill('who');
  await page.getByLabel('Variable value').last().fill('Grace');
  await setServer('{{grpc_host}}');
  await setMessage({ text: '{{who}}' });
  expect((await invoke()) === '0 OK', 'not OK');
  const out = await settled(responseText, (x) => x.includes('Hello Grace'));
  expect(out.includes('Hello Grace'), out);
  await shot(page, 'grpc-09-variables');
});

await t.step('save the call as a collection step, open it from the API Client and run it again', async () => {
  await tester.getByTestId('grpc-save-step').click();
  await page.getByText(/Saved to the API Client collection/).waitFor();
  await openTool(page, 'API Client', 'API Client');
  await page.getByText('Demo/Echo').first().click();
  const again = page.getByTestId('grpc-tester').last();
  await again.waitFor();
  expect((await again.getByTestId('grpc-server-input').inputValue()) === '{{grpc_host}}', 'address not restored');
  await again.getByTestId('grpc-send-button').click();
  await page.waitForFunction(() => /^0 OK$/.test([...document.querySelectorAll('[data-testid=grpc-status]')].pop()?.textContent.trim() ?? ''), null, { timeout: 20000 });
  await shot(page, 'grpc-10-from-collection');
});

await t.step('reflection off: the error says to load the .proto file', async () => {
  await openTool(page, 'gRPC Tester', 'gRPC');
  await page.keyboard.press('Control+k'); await page.keyboard.press('Escape');
  const g = page.getByTestId('grpc-tester').last();
  await g.getByTestId('grpc-server-input').fill(`127.0.0.1:${demo.noreflect}`);
  await tab(g, 'Definition');
  await g.getByText('Server reflection', { exact: true }).click();
  await g.getByTestId('grpc-reflect-button').click();
  await g.getByText(/does not offer server reflection/).waitFor({ timeout: 20000 }).catch(async (e) => { await shot(page, 'grpc-11-no-reflection-failed'); throw new Error(`${e.message}\n${await g.innerText()}`); });
  await shot(page, 'grpc-11-no-reflection');
});

await t.step('.proto upload with an imported file, then Invoke', async () => {
  const g = page.getByTestId('grpc-tester').last();
  await g.getByText('.proto files', { exact: true }).click();
  await g.locator('input[type=file]').setInputFiles([join(BACKEND, 'tests/fixtures/grpc/demo/v1/demo.proto'), join(BACKEND, 'tests/fixtures/grpc/demo/common/common.proto')]);
  await g.getByText('common.proto').first().waitFor();
  await tab(g, /^Message/);
  const text = await settled(async () => nbsp(await g.locator('.monaco-editor').first().locator('.view-lines').innerText()), (x) => x.includes('"color"'));
  expect(text.includes('"color"'), text);
  await g.getByTestId('grpc-send-button').click();
  await page.waitForFunction(() => /^0 OK$/.test([...document.querySelectorAll('[data-testid=grpc-status]')].pop()?.textContent.trim() ?? ''), null, { timeout: 20000 });
  await shot(page, 'grpc-12-proto-upload');
});

await t.step('TLS with a self-signed certificate (CA certificate pasted in Settings)', async () => {
  const g = page.getByTestId('grpc-tester').last();
  await g.getByTestId('grpc-server-input').fill(`localhost:${demo.tls}`);
  await tab(g, 'Settings');
  await g.getByText('Use TLS').locator('..').getByRole('switch').click();
  await g.getByPlaceholder('-----BEGIN CERTIFICATE-----').first().fill(demo.cert);
  await g.getByTestId('grpc-send-button').click();
  await page.waitForFunction(() => /^\d+ [A-Z_]+$/.test([...document.querySelectorAll('[data-testid=grpc-status]')].pop()?.textContent.trim() ?? ''), null, { timeout: 20000 });
  const status = (await g.getByTestId('grpc-status').innerText()).trim();
  expect(status === '0 OK', status);
  await shot(page, 'grpc-13-tls');
});

await t.step('TLS without the certificate fails with a readable reason', async () => {
  const g = page.getByTestId('grpc-tester').last();
  await g.getByPlaceholder('-----BEGIN CERTIFICATE-----').first().fill('');
  await g.getByTestId('grpc-send-button').click();
  await page.waitForFunction(() => /^\d+ [A-Z_]+$/.test([...document.querySelectorAll('[data-testid=grpc-status]')].pop()?.textContent.trim() ?? ''), null, { timeout: 30000 });
  expect((await g.getByTestId('grpc-status').innerText()).trim() === '14 UNAVAILABLE', 'not UNAVAILABLE');
  await shot(page, 'grpc-14-tls-untrusted');
});

await t.step('no uncaught errors in the page', async () => { expect(!page.errors.length, page.errors.join('\n')); });

await browser.close();
app.close();
t.done();

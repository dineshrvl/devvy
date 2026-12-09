// Runs inside VS Code (extension host). Exercises the extension end to end: the headless core,
// Run Tool on Selection, the browser fallback in a tool tab, tool tabs, the full app, and every custom editor.
const vscode = require('vscode');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 60000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { last = e; } await sleep(250); }
  throw new Error(`Timed out waiting for ${what}${last ? `: ${last.message}` : ''}`);
}

async function selectAllIn(content, language) {
  const doc = await vscode.workspace.openTextDocument({ content, language });
  const ed = await vscode.window.showTextDocument(doc);
  ed.selection = new vscode.Selection(0, 0, doc.lineCount - 1, doc.lineAt(doc.lineCount - 1).text.length);
  return ed;
}

exports.run = async function run() {
  const results = [];
  const only = process.env.DEVVY_ONLY ? new RegExp(process.env.DEVVY_ONLY) : null;
  const test = async (name, fn) => {
    if (only && !only.test(name)) return;
    const t0 = Date.now();
    try { const note = await fn(); results.push({ name, ok: true, ms: Date.now() - t0, note }); console.log(`  ✓ ${name}${note ? ` (${note})` : ''}`); }
    catch (e) { results.push({ name, ok: false, ms: Date.now() - t0, error: String((e && e.stack) || e) }); console.log(`  ✗ ${name}\n    ${e && e.message}`); }
  };
  const fixtures = process.env.DEVVY_FIXTURES;
  const ext = vscode.extensions.getExtension('devvy.devvy');
  assert.ok(ext, 'extension installed');
  const api = await ext.activate();

  // Runs first: what the extension did when it was activated, in a fresh profile.
  const whatsNewDates = () => [...fs.readFileSync(path.join(ext.extensionPath, 'WHATSNEW.md'), 'utf8').matchAll(/^## (\d{4}-\d{2}-\d{2}(?:\.\d+)?) /gm)].map((m) => m[1]).sort().reverse();
  await test('first run: the newest What\'s new date is recorded, with no message', async () => {
    const w = api.welcome();
    assert.ok(w.fresh, 'a fresh profile counts as a fresh install');
    assert.strictEqual(await w.lastWhatsNew, 'record');
    const st = w.stored();
    assert.strictEqual(st.seen, whatsNewDates()[0]);
    assert.strictEqual(st.walkthroughShown, true);
    assert.strictEqual(st.checkedVersion, ext.packageJSON.version);
    assert.strictEqual(w.lastRating, 'not yet');
    // The same version again (the next start) does not even read the file.
    assert.strictEqual(await w.checkWhatsNew(), 'skipped');
    return st.seen;
  });

  await test('after an update: an older seen date shows the message once', async () => {
    const w = api.welcome();
    await w.lastWhatsNew;
    await w.setSeen('2000-01-01');
    assert.strictEqual(await w.checkWhatsNew({ force: true }), 'show');
    assert.strictEqual(w.stored().seen, whatsNewDates()[0]);
    assert.strictEqual(await w.checkWhatsNew({ force: true }), 'none', 'not shown twice for one date');
    await vscode.commands.executeCommand('notifications.clearAll');
    // The message's "What's new" button: only the new sections, and a link to the full list.
    const file = await w.showNew([{ date: '2026-12-09', title: 'Test section', body: '- a bullet\n- another' }]);
    const md = fs.readFileSync(file.fsPath, 'utf8');
    assert.ok(md.includes('## Test section') && md.includes('WHATSNEW.md)'), md);
    await until('the preview tab', () => vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => /whats-new/.test(t.label))), 15000);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  await test('the walkthrough contribution is valid: every step\'s command exists', async () => {
    const pkg = ext.packageJSON;
    const declared = new Set(pkg.contributes.commands.map((c) => c.command));
    const registered = await vscode.commands.getCommands(true);
    const wt = pkg.contributes.walkthroughs;
    assert.ok(Array.isArray(wt) && wt.length === 1 && wt[0].id === 'getStarted', 'one walkthrough, getStarted');
    assert.ok(wt[0].steps.length >= 6, `${wt[0].steps.length} steps`);
    for (const step of wt[0].steps) {
      const cmds = [...step.description.matchAll(/\(command:([\w.]+)/g)].map((m) => m[1]);
      assert.ok(cmds.length >= 1, `${step.id} has a button`);
      for (const e of step.completionEvents) { const m = /^onCommand:(.+)$/.exec(e); if (m) cmds.push(m[1]); }
      for (const c of cmds) { assert.ok(declared.has(c), `${step.id}: ${c} is in package.json`); assert.ok(registered.includes(c), `${step.id}: ${c} is registered`); }
      assert.ok(step.completionEvents.length >= 1, `${step.id} completes itself`);
      assert.ok(fs.existsSync(path.join(ext.extensionPath, step.media.markdown)), `${step.id}: ${step.media.markdown}`);
    }
    for (const c of ['devvy.getStarted', 'devvy.whatsNew']) assert.ok(registered.includes(c), c);
    const props = pkg.contributes.configuration.properties;
    assert.strictEqual(props['devvy.showWhatsNew'].default, true);
    assert.strictEqual(props['devvy.askForRating'].default, true);
  });

  // #35: the walkthrough's "Set up the engine" button. VS Code's Get Started page runs a step's
  // command link as executeCommand(<path>, ...<JSON query>) (gettingStarted.ts runStepCommand), so the
  // button is clicked the same way here, with the walkthrough open at that step, and setup must reach
  // the release list at once. The list is served locally and has no build for this computer, so
  // nothing is downloaded and setup ends with "no engine for your computer yet".
  await test('walkthrough: the Set up the engine button starts setup when clicked', async () => {
    const http = require('node:http');
    const step = ext.packageJSON.contributes.walkthroughs[0].steps.find((s) => s.id === 'engine');
    const link = /\[Set up the engine\]\((command:[^)]+)\)/.exec(step.description);
    assert.ok(link, 'the engine step has a Set up the engine button');
    const asked = [];
    const server = http.createServer((q, r) => { asked.push(q.url); r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ version: '9.9.9', assets: {} })); });
    await new Promise((res) => server.listen(0, '127.0.0.1', res));
    const before = process.env.DEVVY_ENGINE_MANIFEST;
    process.env.DEVVY_ENGINE_MANIFEST = `http://127.0.0.1:${server.address().port}/releases/engine.json`;
    try {
      await vscode.commands.executeCommand('workbench.action.openWalkthrough', { category: `${ext.id}#getStarted`, step: `${ext.id}#getStarted#engine` }, false);
      await until('the walkthrough tab', () => vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => /welcome|get started|walkthrough/i.test(t.label))), 15000);
      // As VS Code does: the URI's path is the command, its query (JSON) the arguments; none gives [undefined].
      const uri = vscode.Uri.parse(link[1]);
      let args; try { args = uri.query ? JSON.parse(decodeURIComponent(uri.query)) : undefined; } catch { args = undefined; }
      const t0 = Date.now();
      const result = await Promise.race([
        vscode.commands.executeCommand(uri.path, ...(Array.isArray(args) ? args : [args])),
        sleep(20000).then(() => 'timeout'),
      ]);
      assert.notStrictEqual(result, 'timeout', 'the command answered');
      assert.deepStrictEqual(asked, ['/releases/engine.json'], 'setup asked for the release list');
      const engine = api.engine().current;
      return `${uri.path} reached the release list in ${Date.now() - t0} ms${engine ? `; engine ${engine.url}` : ''}`;
    } finally {
      if (before === undefined) delete process.env.DEVVY_ENGINE_MANIFEST; else process.env.DEVVY_ENGINE_MANIFEST = before;
      server.close();
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
  });

  await test('Get Started and What\'s New open', async () => {
    const labels = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs.map((t) => t.label));
    await vscode.commands.executeCommand('devvy.getStarted');
    await until('the walkthrough tab', () => labels().some((l) => /welcome|get started/i.test(l)), 15000);
    await vscode.commands.executeCommand('devvy.whatsNew');
    await until('the What\'s new preview', () => labels().some((l) => /WHATSNEW/.test(l)), 15000);
    const shown = labels().join(' | ');
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    return shown;
  });

  await test('commands are registered', async () => {
    const all = await vscode.commands.getCommands(true);
    for (const c of ['devvy.openStudio', 'devvy.openTool', 'devvy.runOnSelection', 'devvy.runLast', 'devvy.openWithDevvy', 'devvy.backendStatus', 'devvy.searchTools', 'devvy.openToolToSide', 'devvy.addFavorite', 'devvy.removeFavorite', 'devvy.openSettings', 'devvy.openVariables', 'devvy.help', 'devvy.reportIssue'])assert.ok(all.includes(c), c);
  });

  // Devvy's tools for AI assistants (aiTools.ts, backend/mcp_server.py).
  const mcpSupported = typeof (vscode.lm && vscode.lm.registerMcpServerDefinitionProvider) === 'function';
  await test('AI assistants: commands, the settings file and the MCP provider', async () => {
    const all = await vscode.commands.getCommands(true);
    for (const c of ['devvy.ai.connect', 'devvy.ai.undoConnect', 'devvy.ai.allowTools', 'devvy.ai.allowChanges', 'devvy.ai.undoLast']) assert.ok(all.includes(c), c);
    assert.deepStrictEqual(ext.packageJSON.contributes.mcpServerDefinitionProviders, [{ id: 'devvy.tools', label: 'Devvy' }]);
    const file = path.join(process.env.DEVVY_DATA_DIR, 'ai-tools.json');
    const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    await until('ai-tools.json', () => fs.existsSync(file), 10000);
    const { inlineLimitKB, ...rest } = read();
    assert.deepStrictEqual(rest, { enabled: true, allow: [], write: [] });
    assert.ok(Number.isInteger(inlineLimitKB) && inlineLimitKB > 0, `inlineLimitKB ${inlineLimitKB}`);
    const cfg = () => vscode.workspace.getConfiguration('devvy.ai');
    await cfg().update('allowedTools', ['devvy_http_request'], vscode.ConfigurationTarget.Global);
    await until('the allowed tool written for the engine', () => read().allow.includes('devvy_http_request'), 10000);
    await cfg().update('allowedTools', undefined, vscode.ConfigurationTarget.Global);
    await until('back to nothing allowed', () => read().allow.length === 0, 10000);
    await cfg().update('write', ['requests', 'nonsense'], vscode.ConfigurationTarget.Global);
    await until('the write area written for the engine', () => JSON.stringify(read().write) === '["requests"]', 10000);
    await cfg().update('write', undefined, vscode.ConfigurationTarget.Global);
    await until('read-only again', () => read().write.length === 0, 10000);
    assert.strictEqual(api.ai().registered, mcpSupported, 'the provider is registered exactly when VS Code has the API');
    if (mcpSupported) {
      const [def] = api.ai().definitions();
      assert.ok(def instanceof vscode.McpHttpServerDefinition, 'an HTTP (Streamable HTTP) definition');
      assert.strictEqual(def.label, 'Devvy');
      assert.ok(/\/mcp$/.test(def.uri.toString()), def.uri.toString());
      await cfg().update('enabled', false, vscode.ConfigurationTarget.Global);
      await until('no definitions when turned off', () => api.ai().definitions().length === 0, 10000);
      await until('ai-tools.json says off', () => read().enabled === false, 10000);
      await cfg().update('enabled', undefined, vscode.ConfigurationTarget.Global);
      await until('on again', () => read().enabled === true, 10000);
    }
    return `VS Code ${vscode.version}: MCP server definition provider ${mcpSupported ? 'registered' : 'not supported by this version'}`;
  });

  await test('AI assistants: the MCP definition reaches a running engine and speaks MCP', async () => {
    const engineScript = path.resolve(ext.extensionPath, '..', 'backend', 'engine.py');
    if (!mcpSupported) return 'skipped: this VS Code has no MCP provider API';
    if (!fs.existsSync(engineScript)) return 'skipped: no backend checkout next to the extension';
    const { spawn } = require('node:child_process');
    const env = { ...process.env, DEVVY_PAIR: '0' };
    delete env.DEVVY_ENGINE_KEY;
    const child = spawn(process.env.DEVVY_PYTHON || 'python3', [engineScript, '--port', '0', '--owner', 'test'], { env, stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      let out = '';
      child.stdout.on('data', (b) => { out += b; });
      await until('the engine to start', () => /"ready": true/.test(out), 60000);
      const conn = await api.engine().discover();
      assert.ok(conn && conn.key, 'the extension found the engine through engine.json');
      const [def] = api.ai().definitions();
      assert.strictEqual(def.uri.toString(), `${conn.url}/mcp`);
      assert.strictEqual(def.headers['X-Devvy-Key'], conn.key);
      const rpc = (body, headers) => fetch(def.uri.toString(), { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) });
      const init = await (await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'vscode-suite', version: '1' } } }, def.headers)).json();
      assert.strictEqual(init.result.serverInfo.name, 'devvy');
      const list = await (await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, def.headers)).json();
      const names = list.result.tools.map((t) => t.name);
      assert.ok(names.includes('devvy_run_tool') && !names.includes('devvy_http_request'), names.join(', '));
      const call = await (await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'devvy_mock_list', arguments: {} } }, def.headers)).json();
      assert.strictEqual(call.result.isError, false, JSON.stringify(call));
      assert.strictEqual((await rpc({ jsonrpc: '2.0', id: 4, method: 'ping' }, {})).status, 401, 'no key, no tools');
      return `${init.result.protocolVersion}, ${names.length} tools`;
    } finally {
      child.kill();
      await until('the engine to stop', async () => !(await api.engine().discover()), 30000).catch(() => undefined);
    }
  });

  // Issue #32: AI tools that open tabs and change the user's data, through the engine's channel to the
  // extension (backend/ai_host.py, src/aiHost.ts).
  await test('AI assistants: the demo: requests, environment, mock, run, open in a tab, undo', async () => {
    const engineScript = path.resolve(ext.extensionPath, '..', 'backend', 'engine.py');
    if (!fs.existsSync(engineScript)) return 'skipped: no backend checkout next to the extension';
    const { spawn } = require('node:child_process');
    const env = { ...process.env, DEVVY_PAIR: '0' };
    delete env.DEVVY_ENGINE_KEY;
    const child = spawn(process.env.DEVVY_PYTHON || 'python3', [engineScript, '--port', '0', '--owner', 'test'], { env, stdio: ['ignore', 'pipe', 'ignore'] });
    const cfg = () => vscode.workspace.getConfiguration('devvy.ai');
    try {
      let out = '';
      child.stdout.on('data', (b) => { out += b; });
      await until('the engine to start', () => /"ready": true/.test(out), 60000);
      const conn = await api.engine().discover();
      assert.ok(conn && conn.key, 'the extension found the engine');
      let id = 10;
      const call = async (name, args) => {
        const r = await fetch(`${conn.url}/mcp`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Devvy-Key': conn.key },
          body: JSON.stringify({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name, arguments: args } }),
        });
        return (await r.json()).result;
      };

      const ok = async (name, args) => {
        const r = await call(name, args);
        if (r.isError) throw new Error(`${name}: ${r.content[0].text}`);
        return r.structuredContent;
      };
      await until('the extension to take the engine\'s requests', async () => (await ok('devvy_engine_status', {})).editor?.connected, 60000)
        .catch(async () => { throw new Error(JSON.stringify(await ok('devvy_engine_status', {}))); });

      // The demo of issue #32, as an AI assistant would do it (docs/guide/ai-assistants.md, "Try it").
      // Read-only by default: a refused write names the command and the setting in one line.
      const refused = await call('devvy_request_save', { kind: 'folder', name: 'Orders' });
      assert.strictEqual(refused.isError, true);
      assert.match(refused.content[0].text, /^[^\n]*Let AI Make Changes[^\n]*devvy\.ai\.write[^\n]*$/);
      await cfg().update('write', ['requests', 'variables', 'mocks'], vscode.ConfigurationTarget.Global);
      await cfg().update('allowedTools', ['devvy_run_request'], vscode.ConfigurationTarget.Global);
      const hub = api.sync();
      const before = hub.collection.requests.length;

      // 1. "Create an API collection 'Orders' with GET /orders and POST /orders against {{baseUrl}}, and an
      //    environment 'local' with baseUrl=http://localhost:4000": in the API Collections view at once.
      const folder = (await until('the first change allowed', () => ok('devvy_request_save', { kind: 'folder', name: 'Orders' }), 15000)).folder;
      const get = (await ok('devvy_request_save', { name: 'GET /orders', method: 'GET', url: '{{baseUrl}}/orders', folder_id: folder.id })).request;
      await ok('devvy_request_save', { name: 'POST /orders', method: 'POST', url: '{{baseUrl}}/orders', folder_id: folder.id, body_type: 'json', body: '{"items": [{"sku": "A1"}]}' });
      await ok('devvy_variable_set', { environment: 'local', key: 'baseUrl', value: 'http://localhost:4000', create_environment: true });
      assert.strictEqual(hub.collection.requests.length, before + 2, JSON.stringify(hub.collection.requests.map((r) => r.name)));
      assert.ok(hub.collection.folders.some((f) => f.id === folder.id && f.name === 'Orders'));
      const tree = api.apiCollectionsTree();
      const row = tree.getChildren().find((n) => n.kind === 'folder' && n.group.folder?.id === folder.id);
      assert.ok(row, 'the folder in the API Collections view');
      assert.deepStrictEqual(tree.getChildren(row).map((n) => n.request.name).sort(), ['GET /orders', 'POST /orders']);
      const vars = await ok('devvy_variables', {});
      assert.match(JSON.stringify(vars), /localhost:4000/);

      // 2. "Create a mock for it returning 3 sample orders, and a 400 when the body has no items".
      const orders = JSON.stringify([1, 2, 3].map((i) => ({ id: i, item: `Order ${i}` })));
      const mock = await ok('devvy_mock_create', { name: 'Orders', routes: [
        { method: 'GET', path: '/orders', responses: [{ status: 200, body: orders, default: true }] },
        { method: 'POST', path: '/orders', responses: [
          { status: 400, body: '{"error": "items are required"}', rules: [{ target: 'body', key: 'items', op: 'missing' }] },
          { status: 201, body: '{"id": 4}', default: true }] }] });
      assert.strictEqual(mock.routes.length, 2, JSON.stringify(mock));
      const post = (body) => fetch(`${mock.url}/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      assert.strictEqual((await post({ note: 'no items' })).status, 400, 'a 400 when the body has no items');
      assert.strictEqual((await post({ items: [{ sku: 'A1' }] })).status, 201);

      // 3. "Run GET /orders against the mock" (allowed above: devvy.ai.allowedTools).
      const ran = await ok('devvy_run_request', { id: get.id, variables: { baseUrl: mock.url } });
      assert.strictEqual(ran.status, 200, JSON.stringify(ran));
      assert.strictEqual(JSON.parse(ran.body).length, 3);

      // 4. "Open the JSON formatter with that response": a Devvy tab with the input filled in.
      const opened = (await ok('devvy_open_tool', { tool: 'json-formatter', input: ran.body })).opened;
      const host = api.tool('json-formatter');
      assert.ok(host, `a tool tab opened: ${JSON.stringify(opened)}`);
      await host.whenReady();
      // (The editor shows spaces as non-breaking ones: \s matches both.)
      await until('the response in the tool', async () => /"item":\s*"Order\s3"/.test(await host.probe()), 30000);

      // 5. "Undo the last change" (Devvy: Undo the AI's Last Change): the mock goes.
      const undone = await api.ai().undo(1);
      assert.deepStrictEqual(undone.undone.map((u) => u.summary), ['Created mock API "Orders"'], JSON.stringify(undone));
      assert.deepStrictEqual((await ok('devvy_mock_list', {})).mocks, []);
      // And the rest, newest first: the variable, both requests and the folder.
      const rest = await api.ai().undo(4);
      assert.strictEqual(rest.undone.length, 4, JSON.stringify(rest));
      assert.strictEqual(hub.collection.requests.length, before);
      assert.ok(!hub.collection.folders.some((f) => f.id === folder.id));
      assert.doesNotMatch(JSON.stringify(await ok('devvy_variables', {})), /localhost:4000/);
      // Still so once every open view has saved its state again (none puts back the copy from before).
      await sleep(3000);
      assert.doesNotMatch(JSON.stringify(await ok('devvy_variables', {})), /localhost:4000/);
      return `mock with a 400 rule; opened ${opened.tab}; undid 5 changes`;
    } finally {
      await cfg().update('write', undefined, vscode.ConfigurationTarget.Global);
      await cfg().update('allowedTools', undefined, vscode.ConfigurationTarget.Global);
      child.kill();
      await until('the engine to stop', async () => !(await api.engine().discover()), 30000).catch(() => undefined);
    }
  });

  await test('headless core lists tools', async () => {
    const core = api.core();
    assert.ok(core.textModes().length > 100, `text modes: ${core.textModes().length}`);
    assert.ok(core.entries().length > 800, `entries: ${core.entries().length}`);
    return `${core.textModes().length} text modes, ${core.entries().length} entries`;
  });

  await test('run on selection: JSON format replaces the selection', async () => {
    const ed = await selectAllIn('{"b":[1,2],"a":{"c":true}}', 'json');
    await vscode.commands.executeCommand('devvy.runOnSelection', 'json-formatter');
    const text = ed.document.getText();
    assert.ok(text.includes('\n') && JSON.parse(text).a.c === true, text);
    return `${text.split('\n').length} lines`;
  });

  await test('run on selection: each of several selections', async () => {
    const doc = await vscode.workspace.openTextDocument({ content: 'aGVsbG8=\nd29ybGQ=' });
    const ed = await vscode.window.showTextDocument(doc);
    ed.selections = [new vscode.Selection(0, 0, 0, 8), new vscode.Selection(1, 0, 1, 8)];
    await vscode.commands.executeCommand('devvy.runOnSelection', 'base64-decode');
    assert.strictEqual(ed.document.getText(), 'hello\nworld');
  });

  await test('run on selection: whole file when nothing is selected, then Run Last', async () => {
    const doc = await vscode.workspace.openTextDocument({ content: 'select  *  from users where id=1', language: 'sql' });
    const ed = await vscode.window.showTextDocument(doc);
    ed.selection = new vscode.Selection(0, 0, 0, 0);
    await vscode.commands.executeCommand('devvy.runOnSelection', 'sql-formatter');
    assert.match(ed.document.getText(), /SELECT\s+\*\s+FROM\s+users/i);
    ed.selection = new vscode.Selection(0, 0, 0, 0);
    await vscode.commands.executeCommand('devvy.runLast');
    assert.match(ed.document.getText(), /SELECT/);
  });

  await test('result in a new tab leaves the source alone', async () => {
    await vscode.workspace.getConfiguration('devvy').update('selectionResult', 'newTab', vscode.ConfigurationTarget.Global);
    try {
      const ed = await selectAllIn('a: 1\nb: [x, y]', 'yaml');
      const before = ed.document.getText();
      await vscode.commands.executeCommand('devvy.runOnSelection', 'yaml-json');
      const active = vscode.window.activeTextEditor;
      assert.notStrictEqual(active.document, ed.document, 'a new document is active');
      assert.strictEqual(ed.document.getText(), before, 'the source is unchanged');
      assert.ok(active.document.getText().includes('"b"'), active.document.getText());
    } finally {
      await vscode.workspace.getConfiguration('devvy').update('selectionResult', 'replace', vscode.ConfigurationTarget.Global);
    }
  });

  await test('strip HTML tags runs in the extension itself (no page needed)', async () => {
    const ed = await selectAllIn('<p>Hello <b>world</b></p>', 'html');
    await vscode.commands.executeCommand('devvy.runOnSelection', 'strip-html-tags');
    assert.strictEqual(ed.document.getText().trim(), 'Hello world');
  });

  await test('browser-only tool: Markdown to HTML (DOMPurify)', async () => {
    const ed = await selectAllIn('# Title\n\nSome **bold** text', 'markdown');
    await vscode.commands.executeCommand('devvy.runOnSelection', 'markdown-to-html');
    assert.match(ed.document.getText(), /<h1[^>]*>Title<\/h1>/);
    assert.match(ed.document.getText(), /<strong>bold<\/strong>/);
  });

  await test('a tool opens in an editor tab of its own, with only the tool in it', async () => {
    await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
    const host = api.tool('json-formatter');
    assert.ok(host, 'tool tab');
    await host.whenReady();
    const text = await until('the tool on screen', async () => { const t = await host.probe(); return /Format/.test(t) && /JSON/i.test(t) ? t : false; }, 30000);
    const tab = api.toolTabs().find((t) => t.key === 'json-tools');
    assert.ok(tab && /JSON/.test(tab.title), JSON.stringify(api.toolTabs()));
    // None of the app's own chrome: its status bar names the environment, its side panel filters tools.
    assert.ok(!/ · \d+ variables?|No environment|Filter tools/.test(text), text.slice(0, 400));
    return `${tab.title}: ${text.slice(0, 80).replace(/\s+/g, ' ')}`;
  });

  await test('opening an open tool shows its tab instead of another one', async () => {
    const before = api.toolTabs().length;
    await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
    await vscode.commands.executeCommand('devvy.openTool', 'json-tools');
    assert.strictEqual(api.toolTabs().length, before);
  });

  await test('favourites and recent tools in the Devvy view', async () => {
    const tree = api.tree();
    // A row of a category, as the context menu passes it.
    const cat = tree.getChildren().find((r) => r.kind === 'category');
    const row = tree.getChildren(cat)[0];
    const id = row.entry.tool;
    await vscode.commands.executeCommand('devvy.addFavorite', row);
    assert.ok(tree.favorites.includes(id), JSON.stringify(tree.favorites));
    const roots = tree.getChildren();
    assert.ok(roots[0].kind === 'section' && roots[0].id === 'favorites', JSON.stringify(roots[0]));
    assert.ok(roots.some((r) => r.kind === 'section' && r.id === 'recent'), 'recent section');
    assert.ok(tree.getChildren(roots[0]).some((r) => r.entry.tool === id));
    assert.ok(tree.getChildren(roots[1]).some((r) => r.entry.tool === 'json-tools'), 'json-tools is recent');
    await vscode.commands.executeCommand('devvy.removeFavorite', row);
    assert.ok(!tree.favorites.includes(id));
    return `${roots.length} top-level rows, favourite ${id}`;
  });

  await test('favourites starred in the sidebar reach the open tool tabs', async () => {
    const hub = api.sync();
    const host = api.tool('json-tools');
    await host.whenReady();
    await hub.setFavorites([...hub.favorites.filter((f) => f !== 'base64'), 'base64']);
    // Every open page answers its start-up sync; the hub keeps the merged list.
    await until('the favourite kept', async () => hub.favorites.includes('base64'), 5000);
    const roots = api.tree().getChildren();
    assert.ok(roots[0].kind === 'section' && roots[0].id === 'favorites');
    await hub.setFavorites(hub.favorites.filter((f) => f !== 'base64'));
    return hub.favorites.join(', ') || 'none';
  });

  await test('rename, duplicate and close the other Devvy tabs', async () => {
    await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
    const base = api.toolTabs().find((t) => t.key === 'json-tools').title;
    const title = await vscode.commands.executeCommand('devvy.renameTab', 'My JSON');
    assert.strictEqual(title, 'My JSON');
    assert.ok(api.toolTabs().some((t) => t.key === 'json-tools' && t.title === 'My JSON'), JSON.stringify(api.toolTabs()));
    const key = await vscode.commands.executeCommand('devvy.duplicateTab');
    assert.strictEqual(key, 'json-tools~2');
    const copy = api.toolTabs().find((t) => t.key === 'json-tools~2');
    assert.ok(copy && copy.title === 'My JSON (2)', JSON.stringify(api.toolTabs()));
    await vscode.commands.executeCommand('devvy.toggleFullScreen');
    await vscode.commands.executeCommand('devvy.toggleFullScreen');
    await vscode.commands.executeCommand('devvy.closeOtherTabs');
    assert.deepStrictEqual(api.toolTabs().map((t) => t.key), ['json-tools~2']);
    await vscode.commands.executeCommand('devvy.renameTab', '');
    assert.strictEqual(api.toolTabs()[0].title, `${base} (2)`);
    return api.toolTabs().map((t) => t.title).join(', ');
  });

  await test('full screen: the tool header says Full screen, each mode turns it into Exit full screen, and Exit brings it back', async () => {
    await vscode.commands.executeCommand('devvy.openTool', 'workflows');
    const host = api.tool('workflows');
    await host.whenReady();
    const header = async () => { const t = await host.probe(); return /Exit full screen/.test(t) ? 'exit' : /Full screen/.test(t) ? 'enter' : ''; };
    await until('Full screen in the header', async () => (await header()) === 'enter', 30000)
      .catch(async (e) => { throw new Error(`${e.message}; page shows: ${(await host.probe()).slice(0, 300)}`); });
    const seen = [];
    for (const mode of ['tab', 'window', 'zen']) {
      assert.strictEqual(await vscode.commands.executeCommand('devvy.fullScreen', mode), mode);
      await until(`Exit full screen in the header (${mode})`, async () => (await header()) === 'exit', 10000);
      assert.strictEqual(await vscode.commands.executeCommand('devvy.exitFullScreen'), 'off');
      await until(`Full screen again after ${mode}`, async () => (await header()) === 'enter', 10000);
      seen.push(mode);
    }
    // The toggles: on, then off again.
    assert.strictEqual(await vscode.commands.executeCommand('devvy.toggleWindowFullScreen'), 'window');
    assert.strictEqual(await vscode.commands.executeCommand('devvy.toggleWindowFullScreen'), 'off');
    return seen.join(', ');
  });

  await test('a saved request in the Collections view opens in the API Client', async () => {
    const hub = api.sync();
    await hub.collectionFromApp({ collection: { folders: [{ id: 'vf', name: 'Smoke folder' }], requests: [
      { id: 'vt1', folderId: 'vf', name: 'Ping smoke service', request: { method: 'GET', url: 'http://127.0.0.1:9/ping' } },
    ] } });
    const key = await vscode.commands.executeCommand('devvy.openCollectionItem', 'vt1');
    assert.strictEqual(key, 'rest-api-tester');
    const host = api.tool('rest-api-tester');
    await host.whenReady();
    const text = await until('the saved request in the API Client', async () => { const t = await host.probe(); return /Ping smoke service/.test(t) ? t : false; }, 30000);
    return text.slice(0, 120).replace(/\s+/g, ' ');
  });

  await test('app collections in the Collections view: new collection, folder, rename and delete', async () => {
    const tree = api.appCollectionsTree();
    const app = api.appCollections();
    const id = await vscode.commands.executeCommand('devvy.newAppCollection', 'Smoke collection');
    assert.ok(typeof id === 'string', String(id));
    const node = () => tree.getChildren().find((n) => n.kind === 'appCollection' && n.collection.id === id);
    assert.ok(node(), JSON.stringify(tree.getChildren().map((n) => n.kind)));
    assert.ok(!tree.getChildren().some((n) => n.kind === 'requests' || n.kind === 'request' || n.kind === 'folder'), 'no API requests in Collections');
    const fid = await vscode.commands.executeCommand('devvy.newAppFolder', node(), 'Smoke folder');
    assert.ok(tree.getChildren(node()).some((n) => n.kind === 'appFolder' && n.folder.id === fid));
    assert.strictEqual(await vscode.commands.executeCommand('devvy.renameAppCollectionNode', node(), 'Smoke renamed'), 'Smoke renamed');
    assert.strictEqual(tree.getTreeItem(node()).label, 'Smoke renamed');
    const folder = tree.getChildren(node()).find((n) => n.kind === 'appFolder');
    assert.strictEqual(await vscode.commands.executeCommand('devvy.deleteAppCollectionNode', folder, true), true);
    assert.ok(!app.data().folders.some((f) => f.id === fid));
    return `${app.data().collections.length} collection(s)`;
  });

  await test('Collections and API Collections are two views: app collections only in one, API requests only in the other', async () => {
    const views = ext.packageJSON.contributes.views.devvy.map((v) => `${v.id}:${v.name}`);
    assert.deepStrictEqual(views, ['devvy.tools:Tools', 'devvy.appCollections:Collections', 'devvy.collections:API Collections']);
    // VS Code adds a focus command for every view it has registered: both views are in the window.
    const all = await vscode.commands.getCommands(true);
    for (const id of ['devvy.appCollections', 'devvy.collections']) assert.ok(all.includes(`${id}.focus`), `${id} is not a view in this window`);
    await vscode.commands.executeCommand('devvy.appCollections.focus');
    await vscode.commands.executeCommand('devvy.collections.focus');
    const appTree = api.appCollectionsTree();
    const apiTree = api.apiCollectionsTree();
    const appIds = new Set(api.appCollections().data().collections.map((c) => c.id));
    assert.ok(appIds.size > 0, 'an app collection to look for');
    assert.ok(api.sync().collection.requests.some((r) => r.id === 'vt1'), 'a saved request to look for');
    // Collections: app collections, folders and saved items only.
    const walk = (tree, nodes = tree.getChildren()) => nodes.flatMap((n) => [n, ...walk(tree, tree.getChildren(n))]);
    const appNodes = walk(appTree);
    assert.ok(appNodes.length && appNodes.every((n) => /^app(Collection|Folder|Item)$/.test(n.kind)), JSON.stringify(appNodes.map((n) => n.kind)));
    assert.deepStrictEqual(new Set(appNodes.filter((n) => n.kind === 'appCollection').map((n) => n.collection.id)), appIds);
    // API Collections: the saved requests, by folder, as before (no "API requests" group, no app collection).
    const apiNodes = walk(apiTree);
    assert.ok(apiNodes.length && apiNodes.every((n) => n.kind === 'folder' || n.kind === 'request'), JSON.stringify(apiNodes.map((n) => n.kind)));
    const labels = apiNodes.map((n) => apiTree.getTreeItem(n).label);
    assert.ok(labels.includes('Smoke folder') && labels.includes('Ping smoke service'), labels.join(', '));
    assert.ok(!labels.includes('API requests'), labels.join(', '));
    const ping = apiNodes.find((n) => n.kind === 'request' && n.request.id === 'vt1');
    assert.strictEqual(apiTree.getTreeItem(ping).command.command, 'devvy.openCollectionItem');
    // Each view's buttons and menus are on that view only.
    const menus = ext.packageJSON.contributes.menus;
    const whenOf = (menu, cmd) => menus[menu].filter((m) => m.command === cmd).map((m) => m.when);
    for (const cmd of ['devvy.newAppCollection', 'devvy.refreshCollections', 'devvy.saveTabToCollection']) assert.deepStrictEqual(whenOf('view/title', cmd), ['view == devvy.appCollections'], cmd);
    assert.deepStrictEqual(whenOf('view/title', 'devvy.openCollection'), ['view == devvy.collections']);
    for (const m of menus['view/item/context'].filter((x) => /AppCollection|AppFolder|saveTabToCollection/.test(x.command))) assert.match(m.when, /^view == devvy\.appCollections && /);
    const welcome = Object.fromEntries(ext.packageJSON.contributes.viewsWelcome.map((w) => [w.view, w.contents]));
    assert.match(welcome['devvy.appCollections'], /command:devvy\.newAppCollection/);
    assert.match(welcome['devvy.collections'], /^No saved requests\./);
    return `${appNodes.length} rows in Collections, ${apiNodes.length} in API Collections`;
  });

  await test('a tool tab saved to a collection from the sidebar reopens with its state', async () => {
    const tree = api.appCollectionsTree();
    await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
    const host = api.tool('json-formatter');
    await host.whenReady();
    host.open({ slug: 'json-formatter', input: '{"smokeSaved":4242}' });
    await until('the input in the tool', async () => /smokeSaved/.test(await host.probe()), 30000);
    const col = tree.getChildren().find((n) => n.kind === 'appCollection' && n.collection.name === 'Smoke renamed');
    const itemId = await vscode.commands.executeCommand('devvy.saveTabToCollection', col, 'Saved JSON');
    assert.ok(typeof itemId === 'string', `saved: ${itemId}`);
    const item = api.appCollections().getItem(itemId);
    assert.strictEqual(item.tool_id, 'json-tools');
    assert.match(JSON.stringify(item.tool_data), /smokeSaved/);
    const row = tree.getChildren(col).find((n) => n.kind === 'appItem' && n.item.id === itemId);
    assert.ok(row && tree.getTreeItem(row).command.command === 'devvy.openAppCollectionItem');
    // The tab it was saved from shows it: opening the item shows that tab.
    const savedFrom = api.toolTabs().find((t) => t.key.startsWith('json-tools')).key;
    assert.strictEqual(await vscode.commands.executeCommand('devvy.openAppCollectionItem', itemId), savedFrom);
    // Once that tab is closed, the item opens in a tab of its own, beside a tab of the tool the user works
    // in (which is left as it is), under its name and with the saved state.
    await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await until('the tool tab closed', async () => !api.toolTabs().some((t) => t.key === savedFrom), 10000);
    await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
    const before = api.toolTabs().length;
    const key = await vscode.commands.executeCommand('devvy.openAppCollectionItem', itemId);
    assert.ok(/^json-tools~\d+$/.test(key), key);
    assert.strictEqual(api.toolTabs().length, before + 1);
    assert.ok(api.toolTabs().some((t) => t.key === key && t.title === 'Saved JSON'), JSON.stringify(api.toolTabs()));
    const reopened = api.toolTab(key);
    await reopened.whenReady();
    const text = await until('the saved state in the new tab', async () => { const t = await reopened.probe(); return /smokeSaved/.test(t) ? t : false; }, 30000);
    // Opening it again shows that tab instead of another.
    assert.strictEqual(await vscode.commands.executeCommand('devvy.openAppCollectionItem', itemId), key);
    assert.strictEqual(api.toolTabs().length, before + 1);
    const file = path.join(process.env.DEVVY_DATA_DIR, 'vscode-collections', 'vscode-saved-data.json');
    assert.ok(fs.existsSync(file) && /Saved JSON/.test(fs.readFileSync(file, 'utf8')), 'kept in the data folder');
    assert.strictEqual(await vscode.commands.executeCommand('devvy.deleteAppCollectionNode', col, true), true);
    assert.ok(!api.appCollections().data().items.some((i) => i.id === itemId));
    return text.slice(0, 80).replace(/\s+/g, ' ');
  });

  await test('a screen of its own (Cron Helper) is saved to a collection, and its tab still shows the item after Reload Window', async () => {
    const tree = api.appCollectionsTree();
    const colId = await vscode.commands.executeCommand('devvy.newAppCollection', 'Reload collection');
    const col = tree.getChildren().find((n) => n.kind === 'appCollection' && n.collection.id === colId);
    await vscode.commands.executeCommand('devvy.openTool', 'cron-studio');
    const host = api.tool('cron-studio');
    await host.whenReady();
    await until('the cron screen', async () => /Next runs/i.test(await host.probe()), 30000);
    const itemId = await vscode.commands.executeCommand('devvy.saveTabToCollection', col, 'Reload me');
    assert.ok(typeof itemId === 'string', `saved: ${itemId}`);
    const item = api.appCollections().getItem(itemId);
    assert.strictEqual(item.tool_id, 'cron-studio');
    assert.strictEqual(item.tool_data.format, 'devvy.screen');
    assert.ok(typeof item.tool_data.state.expr === 'string' && item.tool_data.state.expr, JSON.stringify(item.tool_data));
    // The tab keeps the link in its webview state, which is what VS Code hands back after Reload Window.
    const state = await until('the saved item in the tab\'s state', async () => {
      const st = JSON.parse(((await host.selfTest())['tab state'] || 'ok {}').replace(/^ok /, ''));
      return st.savedItemId === itemId ? st : false;
    }, 20000);
    const key = api.toolTabs().find((t) => t.key === 'cron-studio').key;
    await vscode.commands.executeCommand('devvy.openTool', 'cron-studio');
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await until('the tool tab closed', async () => !api.toolTabs().some((t) => t.key === key), 10000);
    const revived = api.reviveToolTab(state);
    assert.strictEqual(revived, key);
    const count = api.toolTabs().length;
    assert.strictEqual(await vscode.commands.executeCommand('devvy.openAppCollectionItem', itemId), key, 'opening the item shows the restored tab');
    assert.strictEqual(api.toolTabs().length, count, 'no second tab');
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    assert.strictEqual(await vscode.commands.executeCommand('devvy.deleteAppCollectionNode', col, true), true);
    return `${item.tool_data.state.expr}; restored as ${revived}`;
  });

  await test('a saved item of one of the user\'s own tools (My Tools) is named in the sidebar and opens in a tool tab', async () => {
    const tree = api.appCollectionsTree();
    const colId = await vscode.commands.executeCommand('devvy.newAppCollection', 'My Tools collection');
    const col = tree.getChildren().find((n) => n.kind === 'appCollection' && n.collection.id === colId);
    const item = await api.appCollections().createItem({ name: 'Slug it', description: '', tool_id: 'my-smk001', tool_data: { format: 'devvy.tab', version: 1, modeId: 'my-smk001', values: {} }, collection_id: colId, folder_id: null });
    const row = () => tree.getTreeItem(tree.getChildren(col).find((n) => n.kind === 'appItem' && n.item.id === item.id));
    assert.match(row().tooltip, /which this version does not have/);
    // What a Devvy view shares when the user adds a tool in My Tools.
    api.myTools().noteShared('devvy-studio-v2', JSON.stringify({ state: { userTools: [{ id: 'my-smk001', kind: 'script', name: 'Smoke slugify', code: 'return input.toLowerCase()', options: [], inputLanguage: 'plaintext', outputLanguage: 'plaintext', description: '' }] }, version: 1 }));
    assert.strictEqual(row().description, 'Smoke slugify');
    assert.match(row().tooltip, /Opens in Smoke slugify/);
    const key = await vscode.commands.executeCommand('devvy.openAppCollectionItem', item.id);
    assert.strictEqual(key, 'my-smk001');
    assert.ok(api.toolTabs().some((t) => t.key === key && t.title === 'Slug it'), JSON.stringify(api.toolTabs()));
    await api.toolTab(key).whenReady();
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    assert.strictEqual(await vscode.commands.executeCommand('devvy.deleteAppCollectionNode', col, true), true);
    return key;
  });

  await test('Save Tab to Collection is on the Devvy Studio tab\'s menu and saves Studio\'s active tab', async () => {
    const menus = ext.packageJSON.contributes.menus;
    for (const m of ['editor/title', 'editor/title/context']) {
      const entry = menus[m].find((x) => x.command === 'devvy.saveTabToCollection');
      assert.ok(entry && /'devvy\.studio'/.test(entry.when) && /'devvy\.tool'/.test(entry.when), `${m}: ${entry && entry.when}`);
    }
    const tree = api.appCollectionsTree();
    const colId = await vscode.commands.executeCommand('devvy.newAppCollection', 'Studio collection');
    const col = tree.getChildren().find((n) => n.kind === 'appCollection' && n.collection.id === colId);
    await vscode.commands.executeCommand('devvy.openStudio');
    const host = api.panel();
    await host.whenReady();
    host.open({ slug: 'calculator' });
    await until('the calculator in Devvy Studio', async () => /Radians/.test(await host.probe()), 30000);
    await vscode.commands.executeCommand('devvy.openStudio');
    const itemId = await vscode.commands.executeCommand('devvy.saveTabToCollection', col, 'From Studio');
    assert.ok(typeof itemId === 'string', `saved: ${itemId}`);
    const item = api.appCollections().getItem(itemId);
    assert.strictEqual(item.tool_id, 'calculator');
    assert.ok(item.tool_data.state && typeof item.tool_data.state.degrees === 'boolean', JSON.stringify(item.tool_data));
    assert.strictEqual(await vscode.commands.executeCommand('devvy.deleteAppCollectionNode', col, true), true);
    return item.name;
  });

  await test('saved data is kept in the Devvy data folder (survives an uninstall)', async () => {
    const file = path.join(process.env.DEVVY_DATA_DIR, 'vscode-saved-data.json');
    const text = await until('the saved request in the data folder', async () => {
      if (!fs.existsSync(file)) return false;
      const t = fs.readFileSync(file, 'utf8');
      return /Ping smoke service/.test(t) ? t : false;
    }, 30000);
    const items = Object.keys(JSON.parse(text).items);
    return `${items.length} items in ${path.basename(file)}`;
  });

  await test('settings open in a tab of their own', async () => {
    await vscode.commands.executeCommand('devvy.openSettings');
    const host = api.tool('@settings');
    assert.ok(host);
    await host.whenReady();
    // The page's sections: General (theme, backend, licence), Variables, Connections, ...
    let text = '';
    await until('the settings page', async () => { text = await host.probe(); return /Variables/.test(text) && /Connections/.test(text) && /Backend/.test(text) && /Export and import/.test(text); }, 30000)
      .catch((e) => { throw new Error(`${e.message}; page shows: ${text.slice(0, 300)}`); });
    return text.slice(0, 80);
  });

  await test('Open Devvy Studio still opens the full app', async () => {
    await vscode.commands.executeCommand('devvy.openStudio');
    const host = api.panel();
    assert.ok(host);
    await host.whenReady();
    await until('the app', async () => (await host.probe()).length > 0, 30000);
  });

  await test('My team: the setting pins a section in the Tools view and the app, and the app\'s choice becomes the setting', async () => {
    const tree = api.tree();
    const host = api.panel();
    await host.whenReady();
    const cfg = () => vscode.workspace.getConfiguration('devvy');
    const mine = () => tree.getChildren().find((r) => r.kind === 'section' && r.id === 'mine');
    assert.ok(!mine(), 'no pinned section with no team set');
    assert.strictEqual(cfg().inspect('myTeam').globalValue, undefined);
    // A page that starts with a team while the settings were never set: its team is kept and saved as the settings.
    let keep = await api.myTeamFromApp({ team: 'marketing', industry: 'healthcare', initial: true });
    assert.deepStrictEqual(keep, { team: 'marketing', industry: 'healthcare' });
    await until('the settings', async () => cfg().get('myTeam') === 'marketing' && cfg().get('myIndustry') === 'healthcare', 5000);
    await until('the pinned section', async () => !!mine(), 5000);
    const item = tree.getTreeItem(mine());
    assert.strictEqual(item.label, 'For Marketing & Content');
    assert.strictEqual(item.description, 'Healthcare');
    const rows = tree.getChildren(mine());
    assert.ok(rows.length >= 6 && rows.length <= 12, String(rows.length));
    assert.ok(rows.some((r) => r.entry.slug === 'social-images'), rows.map((r) => r.entry.slug).join(','));
    // The open Devvy tabs follow the setting: the app's saved state (in the Devvy data folder) has it.
    const store = api.userStore();
    const appTeam = () => { const i = store.list().find((x) => x.ns === 'ls' && x.key === 'devvy-studio-v2'); const st = i && i.value ? JSON.parse(String(i.value)).state : {}; return `${st.myTeam}|${st.myIndustry}`; };
    let seen = '';
    await until('My team in Devvy Studio', async () => (seen = appTeam()) === 'marketing|healthcare', 30000)
      .catch((e) => { throw new Error(`${e.message}; the app has ${seen}`); });
    // Once set, the settings win over a page that starts with something else; a change made in a page is kept.
    keep = await api.myTeamFromApp({ team: 'hr', industry: null, initial: true });
    assert.deepStrictEqual(keep, { team: 'marketing', industry: 'healthcare' });
    keep = await api.myTeamFromApp({ team: 'hr', industry: null });
    assert.deepStrictEqual(keep, { team: 'hr', industry: null });
    await until('the settings', async () => cfg().get('myTeam') === 'hr' && !cfg().get('myIndustry'), 5000);
    await until('HR in Devvy Studio', async () => appTeam() === 'hr|null', 30000);
    // Cleared: the view and the app are as before.
    await cfg().update('myTeam', undefined, vscode.ConfigurationTarget.Global);
    await cfg().update('myIndustry', undefined, vscode.ConfigurationTarget.Global);
    await until('no pinned section', async () => !mine(), 5000);
    await until('no My team in Devvy Studio', async () => appTeam() === 'null|null', 30000);
    assert.ok((await vscode.commands.getCommands(true)).includes('devvy.chooseMyTeam'));
    return `${rows.length} pinned tools`;
  });

  const editors = [
    { file: 'people.xlsx', view: 'devvy.spreadsheet', expect: /people\.xlsx/ },
    { file: 'cities.csv', view: 'devvy.csv', expect: /cities\.csv/ },
    { file: 'report.pdf', view: 'devvy.pdf', expect: /report\.pdf/i },
    { file: 'charter.docx', view: 'devvy.word', expect: /Project charter fixture/ },
    { file: 'launch.pptx', view: 'devvy.slides', expect: /Launch plan fixture/ },
  ];
  for (const e of editors) {
    await test(`custom editor ${e.view} opens ${e.file}`, async () => {
      const uri = vscode.Uri.file(path.join(fixtures, e.file));
      await vscode.commands.executeCommand('vscode.openWith', uri, e.view);
      const host = await until('the editor host', () => api.editor(uri), 20000);
      await host.whenReady();
      let seen = '';
      const text = await until(`${e.expect} on screen`, async () => { const t = await host.probe(); seen = t; return e.expect.test(t) ? t : false; }, 45000)
        .catch((err) => { throw new Error(`${err.message}. On screen: ${seen.slice(0, 600).replace(/\s+/g, ' ')}`); });
      return text.slice(0, 140).replace(/\s+/g, ' ');
    });
  }

  await test('spreadsheet shows the workbook\'s sheet tab', async () => {
    const host = api.editor(vscode.Uri.file(path.join(fixtures, 'people.xlsx')));
    assert.ok(host);
    await until('sheet tab "People"', async () => /People/.test(await host.probe()), 30000);
  });

  await test('PDF Studio shows both pages', async () => {
    const host = api.editor(vscode.Uri.file(path.join(fixtures, 'report.pdf')));
    assert.ok(host);
    const t = await until('a page count', async () => { const x = await host.probe(); return /\b2\b/.test(x) ? x : false; }, 30000);
    return t.slice(0, 140).replace(/\s+/g, ' ');
  });

  await test('spreadsheet: Ctrl+S writes back to the CSV file', async () => {
    const file = path.join(fixtures, 'cities.csv');
    const uri = vscode.Uri.file(file);
    await vscode.commands.executeCommand('vscode.openWith', uri, 'devvy.csv');
    const host = api.editor(uri);
    assert.ok(host, 'csv editor open');
    const before = fs.statSync(file).mtimeMs;
    await sleep(1500);
    await host.probe({ key: 's', ctrl: true });
    await until('a write to cities.csv', () => host.writes.includes(uri.toString()), 15000);
    assert.ok(fs.statSync(file).mtimeMs > before, 'file modified');
    const text = fs.readFileSync(file, 'utf8');
    assert.match(text, /Lisbon/);
    assert.match(text, /Kyoto/);
    return text.trim().replace(/\r?\n/g, ' | ');
  });

  await test('self-test: workers, file loading and WebAssembly in the webview', async () => {
    const r = await api.panel().selfTest();
    const failed = Object.entries(r).filter(([, v]) => !String(v).startsWith('ok'));
    assert.deepStrictEqual(failed, [], JSON.stringify(r));
    return JSON.stringify(r);
  });

  await test('Monaco editor workers start in the webview', async () => {
    await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
    const host = api.tool('json-formatter');
    // The JSON language worker reports a syntax error as a marker, which only happens if the worker runs.
    await host.probe();
    await sleep(4000);
    await host.probe();
    const bad = host.lastErrors.filter((e) => /worker|csp|Worker/i.test(e));
    assert.deepStrictEqual(bad, [], 'worker or policy errors');
  });

  await test('JavaScript Playground runs its preview and shows its console line', async () => {
    await vscode.commands.executeCommand('devvy.openTool', 'javascript-playground');
    const host = api.tool('javascript-playground');
    assert.ok(host, 'tool tab');
    await host.whenReady();
    // The sample logs "Ready { time: … }" from inside the sandboxed preview frame, which needs the frame's scripts to run.
    const text = await until('the preview\'s console line', async () => { const t = await host.probe(); return /Ready\s*\{\s*time/.test(t) ? t : false; }, 45000)
      .catch((e) => { throw new Error(`${e.message}; errors: ${JSON.stringify(host.lastErrors)}`); });
    const bad = host.lastErrors.filter((e) => /Content Security Policy|base URI/i.test(e));
    assert.deepStrictEqual(bad, [], 'policy errors');
    return (text.match(/Ready\s*\{[^}\n]*\}?/) || [''])[0];
  });

  await test('no page errors in any Devvy view', async () => {
    const hosts = [api.panel(), api.tool('json-formatter'), api.tool('@settings'), ...['people.xlsx', 'cities.csv', 'report.pdf', 'charter.docx', 'launch.pptx'].map((f) => api.editor(vscode.Uri.file(path.join(fixtures, f))))].filter(Boolean);
    const all = [];
    for (const h of hosts) { await h.probe(); all.push(...h.lastErrors); }
    assert.deepStrictEqual(all, []);
    return `${hosts.length} views checked`;
  });

  await test('Open with Devvy picks the right editor', async () => {
    const uri = vscode.Uri.file(path.join(fixtures, 'charter.docx'));
    await vscode.commands.executeCommand('devvy.openWithDevvy', uri);
    assert.ok(api.editor(uri));
  });

  // The engine, end to end: downloads the real release (about 100 MB). Run with DEVVY_ENGINE_E2E=1.
  if (process.env.DEVVY_ENGINE_E2E === '1') {
    const http = require('node:http');
    const eng = api.engine();
    // The removed desktop app's backend: answers /api/ like an engine, but has no identity.
    const old = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ message: 'Developer Productivity Suite API' })); });
    const oldUp = await new Promise((res) => { old.once('error', () => res(false)); old.listen(8001, '127.0.0.1', () => res(true)); });

    await test('engine: an old backend on port 8001 is not used', async () => {
      if (!oldUp) return 'port 8001 busy here: skipped';
      const found = await eng.discover();
      assert.ok(!found || !/:8001\b/.test(found.url), `used ${found && found.url}`);
      assert.ok(eng.oldEngine, 'the old backend is noted');
      assert.ok(!/:8001\b/.test(eng.pageBackendUrl()), `pages get ${eng.pageBackendUrl()}`);
      return `pages get ${eng.pageBackendUrl()}`;
    });

    let conn;
    await test('engine: Set up the engine downloads, starts and answers', async () => {
      conn = await vscode.commands.executeCommand('devvy.engine.setup');
      assert.ok(conn && conn.url, 'setup returned an engine');
      assert.ok(!/:8001\b/.test(conn.url), `not the old backend: ${conn.url}`);
      const r = await fetch(`${conn.url}/api/`, { headers: conn.key ? { 'x-devvy-key': conn.key, authorization: `Bearer ${conn.key}` } : {} });
      assert.ok(r.ok, `GET /api/ ${r.status}`);
      assert.strictEqual(eng.pageBackendUrl(), conn.url);
      return `${conn.url} (${conn.source}${conn.version ? `, ${conn.version}` : ''})`;
    });

    await test('engine: Set up again when it is running says so and keeps it', async () => {
      const again = await eng.discover();
      assert.ok(again && conn && again.url === conn.url, `${again && again.url} vs ${conn && conn.url}`);
    });

    await test('engine: update check finds nothing newer than the build just installed', async () => {
      const r = await eng.checkForUpdate({ now: true });
      assert.ok(r === 'none', r);
      return r;
    });

    await test('engine: a tool page talks to the engine', async () => {
      await vscode.commands.executeCommand('devvy.openSettings');
      const host = api.tool('@settings');
      await host.whenReady();
      let text = '';
      await until('the settings page says Connected', async () => { text = await host.probe(); return /Connected/.test(text); }, 60000)
        .catch((e) => { throw new Error(`${e.message}; page shows: ${text.slice(0, 300)}`); });
    });

    await test('engine: restart comes back healthy', async () => {
      const c = await vscode.commands.executeCommand('devvy.engine.restart');
      assert.ok(c && c.url, 'restarted');
      const r = await fetch(`${c.url}/api/`);
      assert.ok(r.status < 500, `GET /api/ ${r.status}`);
    });
    old.close();
  }

  // A local engine build (DEVVY_ENGINE_BIN, no download): Settings → Engine and Stop the engine.
  if (process.env.DEVVY_ENGINE_BIN && process.env.DEVVY_ENGINE_E2E !== '1') {
    const eng = api.engine();
    await test('engine (local build): Settings → Engine shows its memory and who started it', async () => {
      const c = await eng.ensure({ interactive: false });
      assert.ok(c && c.source === 'ours', `engine: ${c && c.source}`);
      await vscode.commands.executeCommand('devvy.openSettings');
      const host = api.tool('@settings');
      await host.whenReady();
      let text = '';
      await until('Settings → Engine shows the engine', async () => { text = await host.probe(); return /Memory/.test(text) && /Started by this VS Code window/.test(text); }, 60000)
        .catch((e) => { throw new Error(`${e.message}; page shows: ${text.slice(0, 400)}`); });
      return (text.match(/Memory[^A-Z]*/) || [''])[0].trim();
    });
    await test('engine (local build): Devvy: Stop the engine stops it, and it starts again on demand', async () => {
      const r = await vscode.commands.executeCommand('devvy.engine.stop');
      assert.ok(r && r.stopped, r && r.message);
      assert.ok(!eng.current, 'no engine in use');
      const c = await eng.ensure({ interactive: false });
      assert.ok(c && c.url, 'started again');
      await vscode.commands.executeCommand('devvy.engine.stop');
    });
  }

  fs.writeFileSync(process.env.DEVVY_REPORT, JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  if (failed.length) throw new Error(`${failed.length} failed: ${failed.map((f) => f.name).join('; ')}`);
};

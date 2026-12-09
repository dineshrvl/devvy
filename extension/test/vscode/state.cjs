// Runs inside VS Code, three times (scripts/test-vscode.mjs): what the user keeps must outlive closing a tab,
// a restart of VS Code, and an export imported into a clean profile.
//   DEVVY_PHASE=seed      a fresh profile: makes one of everything and checks a closed tab reopens with its input
//   DEVVY_PHASE=restart   the same profile again: everything is still there; then exports it to DEVVY_EXPORT
//   DEVVY_PHASE=imported  a clean profile and data folder: imports DEVVY_EXPORT, then everything is there again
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

const INPUT = '{"stateSmoke":7171}';
const VAR = { key: 'STATE_SMOKE_HOST', value: 'state.example.test' };
const MY_TOOL = { id: 'my-state01', kind: 'script', name: 'State smoke tool', code: 'return input.toUpperCase()', options: [], inputLanguage: 'plaintext', outputLanguage: 'plaintext', description: '' };
const COLLECTION = 'State collection';
const SAVED = 'State saved tab';
const REQUEST = 'State smoke request';

exports.run = async function run() {
  const phase = process.env.DEVVY_PHASE;
  const results = [];
  const test = async (name, fn) => {
    const t0 = Date.now();
    try { const note = await fn(); results.push({ name: `${phase}: ${name}`, ok: true, ms: Date.now() - t0, note }); console.log(`  ✓ ${phase}: ${name}${note ? ` (${note})` : ''}`); }
    catch (e) { results.push({ name: `${phase}: ${name}`, ok: false, ms: Date.now() - t0, error: String((e && e.stack) || e) }); console.log(`  ✗ ${phase}: ${name}\n    ${e && e.message}`); }
  };
  const api = await vscode.extensions.getExtension('devvy.devvy').activate();
  const hub = api.sync();
  const store = api.userStore();
  const appState = () => { const i = store.list().find((x) => x.ns === 'ls' && x.key === 'devvy-studio-v2'); return i && i.value ? JSON.parse(String(i.value)) : null; };
  const toolInput = async (key) => {
    const host = api.toolTab(key);
    await host.whenReady();
    let text = '';
    await until(`the input in ${key}`, async () => { text = await host.probe(); return text.includes('stateSmoke'); }, 30000)
      .catch((e) => { throw new Error(`${e.message}; the tab shows: ${text.slice(0, 200)}`); });
  };
  const myToolOpens = async () => {
    await vscode.commands.executeCommand('devvy.openTool', MY_TOOL.id);
    const host = await until('the My Tools tab', () => api.toolTab(MY_TOOL.id), 15000);
    await host.whenReady();
    let text = '';
    await until('the tool of my own in its tab', async () => { text = await host.probe(); return text.includes(MY_TOOL.name); }, 30000)
      .catch((e) => { throw new Error(`${e.message}; the tab shows: ${text.slice(0, 200)}`); });
  };

  // Everything the user keeps, as the extension sees it. `restored` tells whether VS Code reopened the tool tab.
  const checkAll = async () => {
    await test('favourites and recent tools are kept', async () => {
      assert.ok(hub.favorites.includes('base64'), `favourites: ${JSON.stringify(hub.favorites)}`);
      const recent = api.globalState('devvy.recentlyOpenedTools') || [];
      assert.ok(recent.includes('json-formatter') || recent.includes('json-tools'), `recent: ${JSON.stringify(recent)}`);
      return `favourites ${hub.favorites.join(',')}; recent ${recent.join(',')}`;
    });
    await test('the app collection and its saved tab are kept', async () => {
      const d = api.appCollections().data();
      const col = d.collections.find((c) => c.name === COLLECTION);
      assert.ok(col, JSON.stringify(d.collections.map((c) => c.name)));
      const item = d.items.find((i) => i.collection_id === col.id && i.name === SAVED);
      assert.ok(item && /stateSmoke/.test(JSON.stringify(item.tool_data)), JSON.stringify(item));
      const key = await vscode.commands.executeCommand('devvy.openAppCollectionItem', item.id);
      await toolInput(key);
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    });
    await test('the API collection request is kept', async () => {
      assert.ok(hub.collection.requests.some((r) => r.name === REQUEST), JSON.stringify(hub.collection.requests.map((r) => r.name)));
    });
    await test('variables, the app\'s settings and My Tools are kept', async () => {
      const st = appState();
      assert.ok(st, 'the app state is in the data folder');
      const vars = (st.state.envs || []).flatMap((e) => e.vars || []);
      assert.ok(vars.some((v) => v.key === VAR.key && v.value === VAR.value), JSON.stringify(vars));
      assert.strictEqual(st.state.toolClick, 'reuse');
      // The app's side panel: grouped by team, with My team.
      assert.strictEqual(st.state.groupBy, 'team');
      assert.strictEqual(st.state.myTeam, 'marketing');
      assert.ok((st.state.userTools || []).some((t) => t.id === MY_TOOL.id), 'the tool of my own');
      await myToolOpens();
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    });
    await test('Devvy\'s VS Code settings are kept', async () => {
      assert.strictEqual(vscode.workspace.getConfiguration('devvy').get('askForRating'), false);
      // My team and My industry, and the Tools view's pinned section.
      assert.strictEqual(vscode.workspace.getConfiguration('devvy').get('myTeam'), 'marketing');
      assert.strictEqual(vscode.workspace.getConfiguration('devvy').get('myIndustry'), 'healthcare');
      const mine = await until('the pinned section', () => api.tree().getChildren().find((r) => r.kind === 'section' && r.id === 'mine'), 10000);
      assert.strictEqual(api.tree().getTreeItem(mine).label, 'For Marketing & Content');
    });
    await test('a tool tab opened again has its input', async () => {
      await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
      await toolInput(await until('the JSON tab', () => (api.toolTabs().find((t) => t.key.startsWith('json-tools')) || {}).key, 15000));
    });
  };

  if (phase === 'seed') {
    await test('make one of everything', async () => {
      await hub.setFavorites(['base64']);
      await vscode.workspace.getConfiguration('devvy').update('askForRating', false, vscode.ConfigurationTarget.Global);
      await vscode.workspace.getConfiguration('devvy').update('myTeam', 'marketing', vscode.ConfigurationTarget.Global);
      await vscode.workspace.getConfiguration('devvy').update('myIndustry', 'healthcare', vscode.ConfigurationTarget.Global);
      await hub.collectionFromApp({ collection: { folders: [], requests: [{ id: 'st1', name: REQUEST, request: { method: 'GET', url: 'http://127.0.0.1:9/state' } }] } });
      // A tool tab with input, saved to a collection.
      await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
      const host = api.tool('json-formatter');
      await host.whenReady();
      host.open({ slug: 'json-formatter', input: INPUT });
      await until('the input in the tool', async () => (await host.probe()).includes('stateSmoke'), 30000);
      const colId = await vscode.commands.executeCommand('devvy.newAppCollection', COLLECTION);
      const col = api.appCollectionsTree().getChildren().find((n) => n.kind === 'appCollection' && n.collection.id === colId);
      assert.ok(typeof await vscode.commands.executeCommand('devvy.saveTabToCollection', col, SAVED) === 'string');
      // A variable, an app setting and a tool of my own, as the app's Settings would save them. The open
      // views are closed first so none of them writes its older copy over this one.
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      const st = await until('the app state in the data folder', appState, 30000);
      const env = st.state.envs.find((e) => e.id === st.state.activeEnvId) || st.state.envs[0];
      env.vars = [...(env.vars || []).filter((v) => v.key !== VAR.key), VAR];
      st.state.toolClick = 'reuse';
      Object.assign(st.state, { groupBy: 'team', myTeam: 'marketing', myIndustry: 'healthcare', teamAsked: true });
      st.state.userTools = [...(st.state.userTools || []).filter((t) => t.id !== MY_TOOL.id), MY_TOOL];
      await store.put([{ ns: 'ls', key: 'devvy-studio-v2', value: JSON.stringify(st), updated: Date.now() + 1000 }]);
      api.myTools().noteShared('devvy-studio-v2', JSON.stringify(st));
      return `${store.list().length} items saved`;
    });
    await test('a closed tool tab reopens with its input', async () => {
      await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
      await toolInput(await until('the JSON tab', () => (api.toolTabs().find((t) => t.key.startsWith('json-tools')) || {}).key, 15000));
      const key = api.toolTabs().find((t) => t.key.startsWith('json-tools')).key;
      await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      await until('the tab closed', () => !api.toolTabs().some((t) => t.key === key), 10000);
      await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
      await toolInput(api.toolTabs().find((t) => t.key.startsWith('json-tools')).key);
    });
    await test('the tool state is in the data folder', async () => {
      await until('the JSON tool\'s state in the file', () => store.list().some((i) => i.ns === 'ls' && /^devvy:panel:tabs:json-tools/.test(i.key) && /stateSmoke/.test(JSON.stringify(i.value))), 20000);
    });
    await checkAll();
    // Leave the JSON tab open: VS Code should bring it back on the next start.
    await vscode.commands.executeCommand('devvy.openTool', 'json-formatter');
    await sleep(3000);
  }

  if (phase === 'restart') {
    await test('VS Code brings the open tool tab back, with its input', async () => {
      // The test runner ends VS Code without letting it save which editors were open: when it brings
      // back none at all, there is nothing to check here (the main suite revives a tab as Reload Window does).
      await sleep(5000);
      if (!vscode.window.tabGroups.all.some((g) => g.tabs.length)) return 'VS Code restored no editors in this run: skipped';
      const key = await until('the JSON tab restored', () => (api.toolTabs().find((t) => t.key.startsWith('json-tools')) || {}).key, 30000)
        .catch((e) => { throw new Error(`${e.message}; open tabs: ${JSON.stringify(vscode.window.tabGroups.all.flatMap((g) => g.tabs.map((t) => t.label)))}`); });
      await toolInput(key);
      return key;
    });
    await checkAll();
    await test('export to a file', async () => {
      const file = await vscode.commands.executeCommand('devvy.exportData', vscode.Uri.file(process.env.DEVVY_EXPORT), { secrets: false });
      assert.strictEqual(file, process.env.DEVVY_EXPORT);
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.strictEqual(data.format, 'devvy-vscode-export');
      return `${data.store.length} app items, ${data.collections.length} collection entries, ${Object.keys(data.state).length} state keys`;
    });
  }

  if (phase === 'imported') {
    await test('a clean profile has none of it', async () => {
      assert.ok(!hub.favorites.includes('base64'));
      assert.ok(!api.appCollections().data().collections.some((c) => c.name === COLLECTION));
    });
    await test('import the file', async () => {
      const r = await vscode.commands.executeCommand('devvy.importData', vscode.Uri.file(process.env.DEVVY_EXPORT), { confirmed: true });
      assert.ok(r && r.store > 0 && r.collections > 0, JSON.stringify(r));
      return JSON.stringify(r);
    });
    await checkAll();
  }

  fs.writeFileSync(path.join(path.dirname(process.env.DEVVY_REPORT), `test-results-${phase}.json`), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${phase}: ${results.length - failed.length} passed, ${failed.length} failed`);
  if (failed.length) throw new Error(`${failed.length} failed: ${failed.map((f) => f.name).join('; ')}`);
};

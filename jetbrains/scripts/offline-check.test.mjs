// node --test scripts/offline-check.test.mjs: the offline check finds what it must and passes what it may.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAppAsset, checkAppCode, checkBrand, checkPluginText, chunkName, stripKotlinComments } from './offline-check.mjs';

test('chunk names drop Vite hashes, dashes included', () => {
  assert.equal(chunkName('luckysheet.umd-DIWlv5aA.js'), 'luckysheet.umd');
  assert.equal(chunkName('monaco-C9g7NG--.js'), 'monaco');
  assert.equal(chunkName('en-Blck6vH3-CiQGiPWN.js'), 'en');
  assert.equal(chunkName('_PlaygroundView-DQUjRnR0.js'), '_PlaygroundView');
});

test('pages and styles load nothing from other hosts', () => {
  assert.equal(checkAppAsset('<link href="https://fonts.example.net/a.css" rel="stylesheet">', 'x').length, 1);
  assert.equal(checkAppAsset('@import url("https://cdn.example.net/x.css");', 'x').length, 1);
  assert.equal(checkAppAsset('a{background:url(//cdn.example.net/a.png)}', 'x').length, 1);
  assert.equal(checkAppAsset('<script src="./assets/a.js"></script><svg xmlns="http://www.w3.org/2000/svg">', 'x').length, 0);
});

test('code: trackers and fonts are refused anywhere, calls to outside addresses too', () => {
  assert.equal(checkAppCode('const u = "https://www.google-analytics.com/collect"', 'x').length, 1);
  assert.equal(checkAppCode('fetch("https://api.service.net/v1")', 'x').length, 1);
  assert.equal(checkAppCode('await import(`https://esm.sh/x`)', 'x', 'other').length, 2);
  assert.equal(checkAppCode('new WebSocket("wss://push.service.net")', 'x').length, 1);
  assert.equal(checkAppCode('fetch("http://127.0.0.1:4711/api")', 'x').length, 0);
  assert.equal(checkAppCode('fetch("./local.json"); const doc = "see https://docs.service.net"', 'x').length, 0);
});

test('a CDN is accepted only in a reviewed chunk', () => {
  const code = 'var p = { vs: "https://cdn.jsdelivr.net/npm/monaco-editor/min/vs" }';
  assert.equal(checkAppCode(code, 'x', 'monaco').length, 0);
  assert.equal(checkAppCode(code, 'x', 'something-new').length, 1);
});

test('the plugin itself: identifiers and local addresses only', () => {
  assert.equal(checkPluginText('val a = "https://devvy.plugin/index.html"; val b = "http://127.0.0.1:$port"', 'x').length, 0);
  assert.equal(checkPluginText('<svg xmlns="http://www.w3.org/2000/svg"/>', 'x').length, 0);
  assert.equal(checkPluginText('val u = "https://updates.service.net/plugin.xml"', 'x').length, 1);
  assert.equal(stripKotlinComments('// see https://docs.service.net\nval a = 1 /* https://x.net */').includes('https'), false);
  assert.equal(stripKotlinComments('val u = "http://127.0.0.1"').includes('http://127.0.0.1'), true);
});

test('an edition plugin.xml must not say Devvy where people read it', () => {
  const xml = '<idea-plugin><id>com.thedevvy.studio</id><name>Toolbox</name><action id="Devvy.Open" class="com.thedevvy.X" text="Open Toolbox"/></idea-plugin>';
  assert.deepEqual(checkBrand(xml, 'Toolbox'), []);
  assert.equal(checkBrand(xml.replace('Open Toolbox', 'Open Devvy Studio'), 'Toolbox').length, 1);
  assert.deepEqual(checkBrand(xml.replace('Open Toolbox', 'Open Devvy Studio'), 'Devvy'), []);
});

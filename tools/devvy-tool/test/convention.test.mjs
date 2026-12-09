// node --test tools/devvy-tool/test/*.test.mjs
// The folder convention: stack detection for every stack (fixture folders below), the inferred
// manifest, the version sources, the SDK helpers run for real in every language (command and HTTP),
// the CLI's new / doctor / build / publish end to end with one tool per language, the templates, and
// backward compatibility with full manifests. A toolchain that is missing is skipped, except in CI
// (DEVVY_TOOL_REQUIRE_ALL=1), where every language must run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, buildTool, loadManifest, packageEntries, setupNeeds, verifyPackage, TEMPLATES } from '../devvy-tool.mjs';
import { ConventionError, discover, humanize, inferIO, normalizeExpect, normalizeVersion, plan, readCases, readConfig, cargoBinName, probeTool } from '../lib/convention.mjs';
import { LANGS, scaffold, sdkFiles } from '../lib/scaffold.mjs';
import { generateKeypair, verifyCatalog } from '../lib/catalog.mjs';
import { readZip } from '../lib/zip.mjs';
import { handle } from '../sdk/node/devvy.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-conv-'));
const quiet = async (fn) => { const l = console.log, e = console.error; const out = []; console.log = (...a) => out.push(a.join(' ')); console.error = (...a) => out.push(a.join(' ')); try { return { code: await fn(), out: out.join('\n') }; } finally { console.log = l; console.error = e; } };
const REQUIRE_ALL = process.env.DEVVY_TOOL_REQUIRE_ALL === '1';
const TOOLCHAIN = { python: 'python3', node: 'node', java: 'javac', rust: 'cargo', go: 'go' };
const skipUnless = (lang) => (!probeTool(TOOLCHAIN[lang]).ok && !REQUIRE_ALL ? `${TOOLCHAIN[lang]} is not installed` : false);

/** Write a folder from { "relative/path": "text" } (a mode: "+x" suffix in the key makes it executable). */
function folder(files, dir = tmp()) {
  for (const [rel0, text] of Object.entries(files)) {
    const exec = rel0.endsWith(' +x');
    const rel = exec ? rel0.slice(0, -3) : rel0;
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
    if (exec) fs.chmodSync(path.join(dir, rel), 0o755);
  }
  return dir;
}
const TOOL = { 'tool.json': '{ "name": "Fixture", "description": "A fixture." }' };

// ----------------------------------------------------------------------------- detection

const FIXTURES = {
  'python (requirements.txt)': [{ 'backend/requirements.txt': 'requests\n', 'backend/main.py': 'import devvy\n' }, 'python', 'command', ['python3', 'backend/main.py']],
  'python (pyproject.toml)': [{ 'backend/pyproject.toml': '[project]\nname = "x"\nversion = "2.1"\ndependencies = ["requests"]\n', 'backend/app.py': 'print(1)\n' }, 'python', 'command', ['python3', 'backend/app.py']],
  'python (main.py only)': [{ 'backend/main.py': 'import devvy\n' }, 'python', 'command', ['python3', 'backend/main.py']],
  'python service on $PORT': [{ 'backend/server.py': 'import os\nPORT = int(os.environ["PORT"])\n' }, 'python', 'http', ['python3', 'backend/server.py']],
  'java (Maven)': [{ 'backend/pom.xml': '<project><version>1.4</version></project>', 'backend/src/main/java/Main.java': 'class Main {}' }, 'java', 'command', ['java', '-jar', '.devvy/tool.jar']],
  'java (Gradle, Kotlin DSL)': [{ 'backend/build.gradle.kts': 'version = "3.0.1"\n' }, 'java', 'command', ['java', '-jar', '.devvy/tool.jar']],
  'java (Main.java)': [{ 'backend/Main.java': 'public class Main { public static void main(String[] a) { DevvyTool.run((i, o) -> "x"); } }' }, 'java', 'command', ['java', '-jar', '.devvy/tool.jar']],
  'java service on $PORT': [{ 'backend/Main.java': 'public class Main { public static void main(String[] a) { int p = Integer.parseInt(System.getenv("PORT")); } }' }, 'java', 'http', ['java', '-jar', '.devvy/tool.jar']],
  'rust (Cargo.toml)': [{ 'backend/Cargo.toml': '[package]\nname = "fx"\nversion = "0.3.0"\n', 'backend/src/main.rs': 'mod devvy;\nfn main() {}' }, 'rust', 'command', ['.devvy/bin/fixture']],
  'node (package.json)': [{ 'backend/package.json': '{ "name": "x", "version": "1.2.3", "main": "dist/index.js", "scripts": { "build": "tsc" }, "devDependencies": { "typescript": "5" } }' }, 'node', 'command', ['node', 'backend/dist/index.js']],
  'node (main.mjs only)': [{ 'backend/main.mjs': "import devvy from './devvy.mjs';\n" }, 'node', 'command', ['node', 'backend/main.mjs']],
  'node (TypeScript, no build)': [{ 'backend/main.ts': 'const x: number = 1;\n' }, 'node', 'command', ['node', '--experimental-strip-types', 'backend/main.ts']],
  'node service on $PORT': [{ 'backend/server.js': 'require("http").createServer().listen(process.env.PORT);\n' }, 'node', 'http', ['node', 'backend/server.js']],
  'go (go.mod)': [{ 'backend/go.mod': 'module fx\n\ngo 1.21\n', 'backend/main.go': 'package main\nfunc main() { devvy.Run(nil) }\n' }, 'go', 'command', ['.devvy/bin/fixture']],
  'go service on $PORT': [{ 'backend/go.mod': 'module fx\n', 'backend/main.go': 'package main\nimport "os"\nvar p = os.Getenv("PORT")\n' }, 'go', 'http', ['.devvy/bin/fixture']],
  'container (Dockerfile)': [{ 'backend/Dockerfile': 'FROM scratch\nEXPOSE 9000\n', 'backend/main.py': '' }, 'container', 'container', null],
  'command (executable run)': [{ 'backend/run +x': '#!/bin/sh\necho "{}"\n', 'backend/main.py': '' }, 'command', 'command', ['backend/run']],
  'no server (frontend/run.js)': [{ 'frontend/run.js': 'async function run() { return { outputs: {} }; }' }, 'script', 'none', null],
  'web app only (frontend/index.html)': [{ 'frontend/index.html': '<!doctype html>' }, 'script', 'none', null],
  'backend at the top of the tool folder': [{ 'main.py': 'import devvy\n' }, 'python', 'command', ['python3', 'main.py']],
};

for (const [name, [files, stack, mode, argv]] of Object.entries(FIXTURES)) {
  test(`detect: ${name}`, () => {
    const dir = folder({ ...TOOL, ...files }, path.join(tmp(), 'fixture'));
    const p = plan(dir);
    assert.equal(p.stack, stack);
    assert.equal(p.mode, mode);
    assert.equal(p.id, 'fixture');
    if (argv) assert.deepEqual(p.manifest.backend.command ?? p.manifest.backend.start, argv);
  });
}

test('detect: build steps, what each stack needs and what it ships', () => {
  const at = (files) => plan(folder({ ...TOOL, ...files }, path.join(tmp(), 'fixture')));
  const py = at(FIXTURES['python (requirements.txt)'][0]);
  assert.match(py.steps[0].argv.join(' '), /-m pip install .*--target _deps -r requirements.txt/);
  assert.deepEqual(py.manifest.backend.env, { PYTHONPATH: 'backend/_deps' });
  assert.deepEqual(py.needs.sort(), ['pip', 'python3']);
  const node = at({ 'backend/package.json': '{ "dependencies": { "a": "1" }, "devDependencies": { "b": "1" }, "scripts": { "build": "x" } }', 'backend/index.js': '' });
  assert.deepEqual(node.steps.map((s) => s.argv.slice(0, 2).join(' ')), ['npm install', 'npm run', 'npm prune']);
  assert.deepEqual(node.include, ['backend/node_modules']);
  const ts = at(FIXTURES['node (package.json)'][0]);
  assert.deepEqual(ts.include, ['backend/dist'], 'a build output in dist/ is packed');
  assert.match(at(FIXTURES['java (Maven)'][0]).steps[0].argv.join(' '), /^mvn -q -B -DskipTests package$/);
  const gradle = at(FIXTURES['java (Gradle, Kotlin DSL)'][0]);
  assert.match(gradle.steps[0].argv.join(' '), /^gradle -q build -x test$/);
  assert.deepEqual(gradle.exclude, ['backend/build', 'backend/.gradle']);
  assert.match(at(FIXTURES['rust (Cargo.toml)'][0]).steps[0].argv.join(' '), /^cargo build --release/);
  const go = at(FIXTURES['go (go.mod)'][0]);
  assert.equal(go.steps[0].argv[0], 'go');
  assert.equal(go.steps[0].env.CGO_ENABLED, '0');
  const c = at(FIXTURES['container (Dockerfile)'][0]);
  assert.deepEqual([c.manifest.backend.image, c.manifest.backend.port], ['devvy-tool/fixture:0.1.0', 9000]);
  assert.deepEqual(c.steps[0].argv, ['docker', 'build', '-q', '-t', 'devvy-tool/fixture:0.1.0', '.']);
  const pushed = plan(folder({ 'tool.json': '{ "name": "C", "backend": { "image": "ghcr.io/acme/c:1.0", "port": 80 } }', 'backend/Dockerfile': 'FROM scratch' }, path.join(tmp(), 'c')));
  assert.deepEqual([pushed.steps.length, pushed.manifest.backend.image], [0, 'ghcr.io/acme/c:1.0']);
  assert.deepEqual(setupNeeds([py, go, at(FIXTURES['rust (Cargo.toml)'][0])]), ['go', 'python', 'rust']);
  assert.equal(cargoBinName('[package]\nname = "a"\n[[bin]]\nname = "b"\n'), 'b');
});

test('detect: tool.json can name the stack, the backend type and a build command', () => {
  const dir = folder({ 'tool.json': '{ "name": "S", "stack": "python", "backend": { "type": "http", "timeoutSeconds": 5 }, "build": "make deps" }', 'backend/main.py': 'import devvy\n', 'backend/server.js': '' });
  const p = plan(dir);
  assert.equal(p.stack, 'python');
  assert.deepEqual(p.manifest.backend, { type: 'http', start: ['python3', 'backend/main.py'], startWindows: ['python', 'backend/main.py'], timeoutSeconds: 5 });
  assert.deepEqual(p.steps.map((s) => s.label), ['make deps']);
  const explicit = plan(folder({ 'tool.json': '{ "name": "E", "backend": { "type": "command", "command": ["go", "run", "./backend"] } }', 'backend/go.mod': 'module e', 'backend/main.go': '' }));
  assert.deepEqual(explicit.manifest.backend, { type: 'command', command: ['go', 'run', './backend'] });
  assert.throws(() => plan(folder({ 'tool.json': '{ "name": "X", "stack": "cobol" }', 'backend/main.py': '' })), /stack/);
  assert.throws(() => plan(folder({ 'tool.json': '{ "name": "X", "nmae": "typo" }', 'backend/main.py': '' })), /"nmae" is not a field/);
  assert.throws(() => plan(folder({ 'tool.json': '{ "name": "X" }' })), /no backend found/);
  assert.throws(() => plan(folder({ 'tool.json': '{ "name": "X" ' })), ConventionError);
});

// ----------------------------------------------------------------------------- inference

test('infer: the manifest from a minimal tool.json, the folder and the tests', () => {
  const dir = folder({
    'tool.json': '{ "name": "Word count", "description": "Counts words." }',
    'backend/main.py': 'import devvy\n',
    'tests/one.json': '{ "inputs": { "text": "a b" }, "options": { "unique": true, "limit": 5, "mode": "fast" }, "expect": { "words": 2, "top": { "columns": ["w"], "rows": [["a"]] }, "summary": { "a": 1 } } }',
    'tests/many.json': '[{ "inputs": { "text": "x\\ny" }, "files": { "doc": ["tests/doc.txt"] }, "expect": "1" }, { "inputs": { "text": "" }, "expect": { "error": true } }]',
    'tests/doc.txt': 'x',
  }, path.join(tmp(), 'Word_Count'));
  const p = plan(dir);
  const m = p.manifest;
  assert.equal(m.id, 'word-count');
  assert.equal(m.name, 'Word count');
  assert.equal(m.version, '0.1.0');
  assert.equal(m.category, undefined, 'left to the validator default');
  assert.deepEqual(m.inputs.map((i) => [i.id, i.kind, i.sample]), [['text', 'code', 'x\ny'], ['doc', 'file', undefined]], 'tests are read by file name; a multi-line sample makes a code input');
  assert.equal(m.inputs[1].accept, '.txt');
  assert.deepEqual(m.options.map((o) => [o.id, o.kind, o.default]), [['unique', 'toggle', true], ['limit', 'number', 5], ['mode', 'text', 'fast']]);
  assert.deepEqual(m.outputs.map((o) => [o.id, o.kind]), [['result', 'text'], ['words', 'json'], ['top', 'table'], ['summary', 'kv']]);
  assert.deepEqual(p.cases.map((c) => c.name), ['many #1', 'many #2', 'one']);
  assert.deepEqual(p.cases[0].expect, { outputs: { result: '1' } });
  assert.equal(m.tests, '.devvy/tests.json');
  assert.equal(loadManifest(dir).ok, false, 'not built yet');
  assert.match(loadManifest(dir).issues[0], /devvy-tool build/);
});

test('infer: defaults when there are no tests, and form.json and tool.json win over the tests', () => {
  const bare = plan(folder({ 'tool.json': '{ "name": "Bare" }', 'backend/main.py': '' })).manifest;
  assert.deepEqual(bare.inputs, [{ id: 'input', label: 'Input', kind: 'text' }]);
  assert.deepEqual([bare.options, bare.outputs, bare.frontend], [[], [], { type: 'form' }]);
  const dir = folder({
    'tool.json': '{ "name": "Over", "outputs": [{ "id": "out", "kind": "code" }] }', 'backend/main.py': '',
    'frontend/form.json': '{ "inputs": [{ "id": "q", "label": "Query", "kind": "code" }], "outputs": [{ "id": "ignored" }] }',
    'tests/a.json': '{ "inputs": { "x": "1" }, "expect": { "out": "1" } }',
  });
  const m = plan(dir).manifest;
  assert.deepEqual(m.inputs, [{ id: 'q', label: 'Query', kind: 'code' }]);
  assert.deepEqual(m.outputs, [{ id: 'out', kind: 'code' }]);
  assert.throws(() => plan(folder({ 'tool.json': '{ "name": "F" }', 'backend/main.py': '', 'frontend/form.json': '{ "backend": {} }' })), /form.json may hold/);
  const web = plan(folder({ 'tool.json': '{ "name": "W" }', 'frontend/index.html': '<!doctype html>', 'frontend/run.js': 'async function run() {}' })).manifest;
  assert.deepEqual([web.frontend, web.backend], [{ type: 'webapp', entry: 'frontend/index.html' }, { type: 'none', script: 'frontend/run.js' }]);
  assert.deepEqual(normalizeExpect('x'), { outputs: { result: 'x' } });
  assert.deepEqual(normalizeExpect({ files: ['a'] }), { files: ['a'] });
  assert.deepEqual(inferIO([]), { inputs: [], options: [], outputs: [] });
  assert.equal(humanize('readingSeconds'), 'Reading seconds');
  assert.deepEqual(readCases(tmp()), { cases: [], files: [] });
});

test('infer: the version from tool.json, DEVVY_TOOL_VERSION, a git tag, the package file, else 0.1.0', (t) => {
  const v = (files, dir) => plan(folder({ ...TOOL, ...files }, dir)).manifest.version;
  assert.equal(v({ 'backend/main.py': '' }), '0.1.0');
  assert.equal(v({ 'backend/Cargo.toml': '[package]\nname = "a"\nversion = "0.3.1"\n' }), '0.3.1');
  assert.equal(v({ 'backend/pom.xml': '<project><parent><version>9</version></parent><version>1.4-SNAPSHOT</version></project>' }), '1.4.0-SNAPSHOT');
  assert.equal(v({ 'backend/pyproject.toml': '[project]\nversion = "2.0"\n', 'backend/main.py': '' }), '2.0.0');
  assert.equal(v({ 'backend/package.json': '{ "version": "1.2.3" }', 'backend/index.js': '' }), '1.2.3');
  assert.equal(plan(folder({ 'tool.json': '{ "name": "V", "version": "4.5.6" }', 'backend/main.py': '' })).manifest.version, '4.5.6');
  process.env.DEVVY_TOOL_VERSION = 'v7.0';
  try { assert.equal(v({ 'backend/main.py': '' }), '7.0.0'); } finally { delete process.env.DEVVY_TOOL_VERSION; }
  assert.equal(normalizeVersion('v1'), '1.0.0');
  assert.equal(normalizeVersion('nope'), null);
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('git is not installed');
  const repo = tmp();
  const git = (...a) => spawnSync('git', ['-C', repo, '-c', 'user.email=t@example.com', '-c', 'user.name=t', ...a], { encoding: 'utf8' });
  git('init', '-q');
  folder({ ...TOOL, 'backend/package.json': '{ "version": "1.0.0" }', 'backend/index.js': '' }, path.join(repo, 'tools', 'a'));
  folder({ ...TOOL, 'backend/main.py': '' }, path.join(repo, 'tools', 'b'));
  git('add', '.'); git('commit', '-qm', 'x');
  git('tag', 'v2.3.4');
  git('tag', 'a-v3.0.0');
  assert.equal(plan(path.join(repo, 'tools', 'a')).manifest.version, '3.0.0', 'a tag for the tool wins');
  assert.equal(plan(path.join(repo, 'tools', 'b')).manifest.version, '2.3.4', 'then a repository tag');
});

test('discover: a root of tools, one tool, the older tool/ layout; skips build folders', () => {
  const root = tmp();
  folder({ ...TOOL, 'backend/main.py': '' }, path.join(root, 'b'));
  folder({ ...TOOL, 'backend/main.py': '' }, path.join(root, 'a'));
  folder({ 'x.txt': '' }, path.join(root, 'not-a-tool'));
  folder(TOOL, path.join(root, 'node_modules', 'z'));
  fs.cpSync(path.join(HERE, '..', 'fixtures', 'full', 'form'), path.join(root, 'old', 'tool'), { recursive: true });
  assert.deepEqual(discover(root).map((d) => path.basename(d)), ['a', 'b']);
  assert.deepEqual(discover(path.join(root, 'a')), [path.join(root, 'a')]);
  assert.deepEqual(discover(path.join(root, 'old')).map((d) => path.relative(root, d)), [path.join('old', 'tool')]);
});

// ----------------------------------------------------------------------------- SDK helpers

test('sdk (node): replies from what the function returns, errors, bulk', async () => {
  const fn = async (inputs) => {
    if (inputs.kind === 'throw') throw new Error('bad input');
    return { text: 'x', number: 1, obj: { a: 1 }, null: null, list: [1, 2], full: { outputs: { a: 'b' }, files: [] } }[inputs.kind];
  };
  assert.deepEqual(await handle({ inputs: { kind: 'text' } }, fn), { outputs: { result: 'x' } });
  assert.deepEqual(await handle({ inputs: { kind: 'number' } }, fn), { outputs: { result: '1' } });
  assert.deepEqual(await handle({ inputs: { kind: 'obj' } }, fn), { outputs: { a: 1 } });
  assert.deepEqual(await handle({ inputs: { kind: 'null' } }, fn), { outputs: {} });
  assert.deepEqual(await handle({ inputs: { kind: 'list' } }, fn), { outputs: { result: '[\n  1,\n  2\n]' } });
  assert.deepEqual(await handle({ inputs: { kind: 'full' } }, fn), { outputs: { a: 'b' }, files: [] });
  assert.deepEqual(await handle({ inputs: { kind: 'throw' } }, fn), { error: 'bad input' });
  assert.deepEqual(await handle({ items: [{ inputs: { kind: 'text' } }, { inputs: { kind: 'throw' } }] }, fn), { items: [{ outputs: { result: 'x' } }, { error: 'bad input' }] });
  assert.deepEqual(await handle('nope', fn), { error: 'The request is not a JSON object.' });
});

/** A tool in each language that exercises the helper: text, an object, numbers, an error, file output. */
const ROUND_TRIP = {
  python: { 'backend/main.py': `import json, os
import devvy

@devvy.tool
def run(inputs, options):
    kind = inputs.get("kind")
    if kind == "error":
        raise ValueError("bad: " + inputs.get("text", ""))
    if kind == "object":
        return {"upper": inputs["text"].upper(), "n": options.get("n", 0) + 1, "flag": options.get("flag")}
    if kind == "file":
        p = os.path.join(devvy.output_dir(), "out.txt")
        open(p, "w").write(inputs["text"])
        return {"outputs": {"result": "wrote"}, "files": [{"name": "out.txt", "path": p}]}
    return helper(inputs["text"])

def helper(t):
    return t + " é ✓ \\"q\\"\\n"
` },
  node: { 'backend/main.mjs': `import fs from 'node:fs';
import path from 'node:path';
import devvy from './devvy.mjs';

devvy.tool(async (inputs, options) => {
  if (inputs.kind === 'error') throw new Error('bad: ' + inputs.text);
  if (inputs.kind === 'object') return { upper: inputs.text.toUpperCase(), n: (options.n ?? 0) + 1, flag: options.flag };
  if (inputs.kind === 'file') { const p = path.join(devvy.outputDir(), 'out.txt'); fs.writeFileSync(p, inputs.text); return { outputs: { result: 'wrote' }, files: [{ name: 'out.txt', path: p }] }; }
  return helper(inputs.text);
});
const helper = (t) => t + ' é ✓ "q"\\n';
` },
  java: { 'backend/Main.java': `import java.nio.file.*;
import java.util.*;

public class Main {
  public static void main(String[] args) {
    DevvyTool.run((inputs, options) -> {
      String kind = DevvyTool.str(inputs, "kind", "");
      String text = DevvyTool.str(inputs, "text", "");
      if (kind.equals("error")) throw new IllegalArgumentException("bad: " + text);
      if (kind.equals("object")) return DevvyTool.map("upper", text.toUpperCase(), "n", (long) DevvyTool.num(options, "n", 0) + 1, "flag", options.get("flag"));
      if (kind.equals("file")) {
        Path p = Paths.get(DevvyTool.outputDir(), "out.txt");
        Files.writeString(p, text);
        return DevvyTool.map("outputs", DevvyTool.map("result", "wrote"), "files", List.of(DevvyTool.map("name", "out.txt", "path", p.toString())));
      }
      return text + " é ✓ \\"q\\"\\n";
    });
  }
}
` },
  rust: {
    'backend/Cargo.toml': '[package]\nname = "rt"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\nserde_json = "1"\n',
    'backend/src/main.rs': `mod devvy;
use serde_json::{json, Value};

fn main() {
    devvy::run(|inputs: &Value, options: &Value| {
        let text = devvy::text(inputs, "text");
        match devvy::text(inputs, "kind").as_str() {
            "error" => Err(format!("bad: {text}").into()),
            "object" => Ok(json!({ "upper": text.to_uppercase(), "n": devvy::number(options, "n", 0.0) as i64 + 1, "flag": options.get("flag") })),
            "file" => {
                let p = std::path::Path::new(&devvy::output_dir()).join("out.txt");
                std::fs::write(&p, &text)?;
                Ok(json!({ "outputs": { "result": "wrote" }, "files": [{ "name": "out.txt", "path": p.to_string_lossy() }] }))
            }
            _ => Ok(Value::from(format!("{text} é ✓ \\"q\\"\\n"))),
        }
    });
}
`,
  },
  go: {
    'backend/go.mod': 'module rt\n\ngo 1.21\n',
    'backend/main.go': `package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"

	"rt/devvy"
)

func main() {
	devvy.Run(func(inputs, options map[string]any) (any, error) {
		text := devvy.Text(inputs, "text")
		switch devvy.Text(inputs, "kind") {
		case "error":
			return nil, errors.New("bad: " + text)
		case "object":
			return map[string]any{"upper": strings.ToUpper(text), "n": int(devvy.Number(options, "n", 0)) + 1, "flag": options["flag"]}, nil
		case "file":
			p := filepath.Join(devvy.OutputDir(), "out.txt")
			if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
				return nil, err
			}
			return map[string]any{"outputs": map[string]any{"result": "wrote"}, "files": []any{map[string]any{"name": "out.txt", "path": p}}}, nil
		}
		return text + " é ✓ \\"q\\"\\n", nil
	})
}
`,
  },
};
const ROUND_TRIP_CASES = [
  { name: 'text', inputs: { text: 'hi', kind: 'text' }, expect: 'hi é ✓ "q"\n' },
  { name: 'object', inputs: { text: 'ab', kind: 'object' }, options: { n: 41, flag: true }, expect: { upper: 'AB', n: 42, flag: true } },
  { name: 'error', inputs: { text: 'x', kind: 'error' }, expect: { error: true } },
  { name: 'file', inputs: { text: 'file body', kind: 'file' }, expect: { outputs: { result: 'wrote' }, files: ['out.txt'] } },
];

/** A round-trip tool for a language in a fresh folder, with the vendored helper. */
function roundTripTool(lang, backendType) {
  const dir = path.join(tmp(), `rt-${lang}`);
  const config = { name: `Round trip ${lang}`, outputs: [], ...(backendType ? { backend: { type: backendType } } : {}) };
  folder({ 'tool.json': JSON.stringify(config), ...ROUND_TRIP[lang], 'tests/round-trip.json': JSON.stringify(ROUND_TRIP_CASES) }, dir);
  for (const [rel, src] of sdkFiles(lang)) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.copyFileSync(src, path.join(dir, rel)); }
  return dir;
}

for (const lang of LANGS) {
  test(`sdk (${lang}): round trip as a command and as an HTTP service, built and tested by devvy-tool`, { skip: skipUnless(lang), timeout: 600_000 }, async () => {
    const out = tmp();
    const logs = [];
    const r = await buildTool(roundTripTool(lang), { out, log: (l) => logs.push(l) });
    assert.equal(r.mode, 'command');
    assert.ok(logs.some((l) => l.includes('✓ file')), logs.join('\n'));
    const h = await buildTool(roundTripTool(lang, 'http'), { out, log: (l) => logs.push(l) });
    assert.equal(h.mode, 'http');
    assert.ok(logs.some((l) => l.includes('✓ refuses requests without the Devvy token')), logs.join('\n'));
    const m = verifyPackage(fs.readFileSync(h.file));
    assert.equal(m.backend.type, 'http');
  });
}

test('sdk (python): bulk items, a bad request and a program that fails before answering', { skip: skipUnless('python') }, () => {
  const dir = roundTripTool('python');
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const run = (input) => spawnSync(py, [path.join(dir, 'backend', 'main.py')], { input, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(run(JSON.stringify({ items: [{ inputs: { text: 'a' } }, { inputs: { kind: 'error', text: 'b' } }] })).stdout), { items: [{ outputs: { result: 'a é ✓ "q"\n' } }, { error: 'bad: b' }] });
  assert.match(JSON.parse(run('{nope').stdout).error, /not JSON/);
  fs.appendFileSync(path.join(dir, 'backend', 'main.py'), '\nraise SystemError("broken at import")\n');
  const broken = run('{}');
  assert.equal(broken.stdout, '', 'no reply after the program failed');
  assert.match(broken.stderr, /broken at import/);
});

test('sdk: the templates carry the helpers byte for byte', () => {
  const copies = { python: 'python/backend/devvy.py', node: 'node/backend/devvy.mjs', java: 'java/backend/DevvyTool.java', rust: 'rust/backend/src/devvy.rs', go: 'go/backend/devvy/devvy.go' };
  for (const [lang, rel] of Object.entries(copies)) {
    assert.equal(fs.readFileSync(path.join(CLI, 'templates', rel), 'utf8'), fs.readFileSync(sdkFiles(lang)[0][1], 'utf8'), `templates/${rel} differs from sdk/: copy it again`);
  }
});

// ----------------------------------------------------------------------------- the CLI end to end

test('cli: new, doctor, build and publish with one tool per language', { timeout: 900_000 }, async (t) => {
  const repo = tmp();
  const cwd = process.cwd();
  process.chdir(repo);
  try {
    const langs = LANGS.filter((l) => !skipUnless(l));
    if (langs.length < LANGS.length) t.diagnostic(`skipped: ${LANGS.filter((l) => !langs.includes(l)).join(', ')} (not installed)`);
    for (const l of langs) {
      const r = await quiet(() => main(['new', `hello-${l}`, '--lang', l]));
      assert.equal(r.code, 0, r.out);
      const files = fs.readdirSync(path.join(repo, 'tools', `hello-${l}`), { recursive: true }).filter((f) => fs.statSync(path.join(repo, 'tools', `hello-${l}`, f)).isFile() && !f.endsWith('.gitignore'));
      assert.ok(files.length >= 4 && files.length <= 5, `${l}: ${files.join(', ')}`);
    }
    assert.equal((await quiet(() => main(['new', 'hello-python', '--lang', 'python']))).code, 2, 'not over an existing tool');
    assert.equal((await quiet(() => main(['new', 'x', '--lang', 'cobol']))).code, 2);
    const doctor = await quiet(() => main(['doctor']));
    assert.equal(doctor.code, 0, doctor.out);
    for (const l of langs) assert.match(doctor.out, new RegExp(`stack +${l}`));
    const json = await quiet(() => main(['doctor', '--json']));
    const report = JSON.parse(json.out);
    assert.deepEqual(report.tools.map((x) => x.id), langs.map((l) => `hello-${l}`).sort());
    assert.ok(report.setup.includes('python') || !langs.includes('python'));

    const build = await quiet(() => main(['build']));
    assert.equal(build.code, 0, build.out);
    assert.match(build.out, new RegExp(`${langs.length} of ${langs.length} tool\\(s\\) built`));
    const record = JSON.parse(fs.readFileSync(path.join(repo, 'dist', 'devvy-build.json'), 'utf8'));
    assert.deepEqual(record.tools.map((x) => x.id), langs.map((l) => `hello-${l}`).sort());
    for (const x of record.tools) {
      const buf = fs.readFileSync(path.join(repo, 'dist', x.file));
      assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), x.sha256);
      const m = verifyPackage(buf);
      assert.equal(m.version, '0.1.0');
      const names = readZip(buf).map((e) => e.name);
      assert.ok(names.includes('devvy-tool.json') && names.includes('.devvy/tests.json'));
      assert.ok(!names.some((n) => n.startsWith('backend/target/') || n === '.devvy/build.json' || n === '.devvy/devvy-tool.json'), names.join(', '));
      for (const a of [m.backend.command?.[0]].filter((c) => c?.startsWith('.devvy/'))) assert.ok(names.includes(a), `${x.id}: ${a} is packed`);
    }
    // The author's files are untouched; the full manifest is a build output.
    const py = path.join(repo, 'tools', 'hello-python');
    if (langs.includes('python')) {
      assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(py, 'tool.json'), 'utf8'))), ['name', 'description']);
      assert.equal(loadManifest(py).manifest.id, 'hello-python');
      assert.equal((await quiet(() => main(['validate', py]))).code, 0);
      assert.equal((await quiet(() => main(['test', py]))).code, 0);
    }

    // publish --to: every built tool; a version already in the catalog is skipped, not an error.
    const got = [];
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const m = verifyPackage(Buffer.concat(chunks));
        const seen = got.some((g) => g.id === m.id);
        got.push({ id: m.id, auth: req.headers.authorization });
        res.writeHead(seen ? 409 : 200, { 'Content-Type': 'application/json' });
        res.end(seen ? '{"detail":"not newer"}' : '{"ok":true}');
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    process.env.DEVVY_CATALOG_TOKEN = 'tok';
    try {
      const url = `http://127.0.0.1:${server.address().port}`;
      const p1 = await quiet(() => main(['publish', '--to', url]));
      assert.equal(p1.code, 0, p1.out);
      assert.equal(got.length, langs.length);
      assert.ok(got.every((g) => g.auth === 'Bearer tok'));
      const p2 = await quiet(() => main(['publish', '--to', url]));
      assert.equal(p2.code, 0, p2.out);
      assert.match(p2.out, /already in the catalog: skipped/);
      if (langs.includes('python')) {
        const one = await quiet(() => main(['publish', 'tools/hello-python', '--to', url]));
        assert.equal(one.code, 0, one.out);
        assert.equal(got.at(-1).id, 'hello-python');
        assert.equal(got.length, langs.length * 2 + 1);
      }
    } finally { delete process.env.DEVVY_CATALOG_TOKEN; server.close(); }

    // publish --catalog: a signed static catalog with every tool.
    const { publicKey, privateKey } = generateKeypair();
    process.env.DEVVY_CATALOG_PRIVATE_KEY = privateKey; process.env.DEVVY_CATALOG_KEY_ID = 'acme-1';
    try {
      const cat = path.join(repo, 'catalog');
      assert.equal((await quiet(() => main(['publish', '--catalog', cat]))).code, 0);
      const body = verifyCatalog(JSON.parse(fs.readFileSync(path.join(cat, 'catalog.json'), 'utf8')), { 'acme-1': publicKey });
      assert.deepEqual(body.tools.map((x) => x.id).sort(), langs.map((l) => `hello-${l}`).sort());
    } finally { delete process.env.DEVVY_CATALOG_PRIVATE_KEY; delete process.env.DEVVY_CATALOG_KEY_ID; }

    // A tool that fails its tests fails the build, and the others still build.
    if (langs.includes('python')) {
      fs.writeFileSync(path.join(py, 'tests', 'wrong.json'), '{ "inputs": { "name": "Bo" }, "expect": "Hi, Bo!" }');
      const bad = await quiet(() => main(['build', '--no-pack']));
      assert.equal(bad.code, 1);
      assert.match(bad.out, /contract check\(s\) failed: wrong/);
      assert.match(bad.out, new RegExp(`${langs.length - 1} of ${langs.length} tool\\(s\\) built`));
    }
  } finally { process.chdir(cwd); }
});

test('cli: publish with nothing built says what to do', async () => {
  const cwd = process.cwd();
  process.chdir(tmp());
  try {
    const r = await quiet(() => main(['publish', '--to', 'http://127.0.0.1:9']));
    assert.equal(r.code, 2);
    assert.match(r.out, /devvy-tool build/);
    assert.equal((await quiet(() => main(['build']))).code, 2, 'no tools here');
  } finally { process.chdir(cwd); }
});

test('pack: a build record adds ignored folders (node_modules, dist) and leaves out excluded ones', () => {
  const dir = folder({ ...TOOL, 'backend/index.js': '', 'backend/node_modules/a/index.js': 'x', 'backend/node_modules/.bin/a': 'x', 'backend/build/x.class': '', 'backend/build/keep.txt': '' });
  const p = plan(dir);
  fs.mkdirSync(path.join(dir, '.devvy'));
  fs.writeFileSync(path.join(dir, '.devvy', 'devvy-tool.json'), JSON.stringify(p.manifest));
  fs.writeFileSync(path.join(dir, '.devvy', 'build.json'), JSON.stringify({ include: ['backend/node_modules'], exclude: ['backend/build'] }));
  const names = packageEntries(dir).map((e) => e.name);
  assert.ok(names.includes('backend/node_modules/a/index.js'));
  assert.ok(!names.some((n) => n.includes('.bin') || n.startsWith('backend/build')));
  assert.equal(names.at(-1), 'devvy-tool.json');
});

// ----------------------------------------------------------------------------- templates and compatibility

const TEMPLATE_LANG = { python: 'python', node: 'node', java: 'java', go: 'go', rust: 'rust', command: 'python', form: 'node', webapp: 'node' };
for (const t of TEMPLATES) {
  test(`template ${t}: minimal layout, builds and passes its contract tests`, { skip: skipUnless(TEMPLATE_LANG[t]), timeout: 600_000 }, async () => {
    const src = path.join(CLI, 'templates', t);
    assert.ok(!fs.existsSync(path.join(src, 'devvy-tool.json')), 'a minimal tool.json, no full manifest');
    const keys = Object.keys(JSON.parse(fs.readFileSync(path.join(src, 'tool.json'), 'utf8')));
    assert.ok(!keys.includes('backend') && !keys.includes('manifestVersion'), keys.join(', '));
    const dir = path.join(tmp(), t);
    fs.cpSync(src, dir, { recursive: true });
    const logs = [];
    const r = await buildTool(dir, { out: tmp(), log: (l) => logs.push(l) });
    assert.ok(logs.filter((l) => l.startsWith('test: ✓')).length >= 3, logs.join('\n'));
    assert.equal(verifyPackage(fs.readFileSync(r.file)).id, JSON.parse(fs.readFileSync(path.join(src, 'tool.json'), 'utf8')).id);
  });
}

test('init: a repository from a template that builds on its own with the copied CLI', { skip: skipUnless('python'), timeout: 120_000 }, async () => {
  const dir = path.join(tmp(), 'repo');
  const r = await quiet(() => main(['init', 'python', dir]));
  assert.equal(r.code, 0, r.out);
  for (const f of ['tools/checksum/tool.json', '.github/workflows/devvy-tool.yml', '.devvy-tool/devvy-tool.mjs', '.devvy-tool/sdk/python/devvy.py', '.gitignore']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  const copy = spawnSync(process.execPath, [path.join(dir, '.devvy-tool', 'devvy-tool.mjs'), 'build'], { cwd: dir, encoding: 'utf8' });
  assert.equal(copy.status, 0, copy.stdout + copy.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'dist', 'devvy-build.json')));
  const n = spawnSync(process.execPath, [path.join(dir, '.devvy-tool', 'devvy-tool.mjs'), 'new', 'second', '--lang', 'node'], { cwd: dir, encoding: 'utf8' });
  assert.equal(n.status, 0, n.stdout + n.stderr);
  assert.equal((await quiet(() => main(['init', 'nope', path.join(dir, 'x')]))).code, 2);
});

test('compatibility: full manifests build as they are, next to minimal tools', { timeout: 240_000 }, async () => {
  const root = tmp();
  for (const t of ['form', 'python', 'command']) fs.cpSync(path.join(HERE, '..', 'fixtures', 'full', t), path.join(root, t), { recursive: true });
  folder({ 'tool.json': '{ "name": "Mini" }', 'frontend/run.js': 'async function run({ inputs }) { return { outputs: { result: String(inputs.input ?? "") } }; }', 'tests/a.json': '{ "inputs": { "input": "x" }, "expect": "x" }' }, path.join(root, 'mini'));
  // A full manifest named tool.json works too.
  const full = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'fixtures', 'full', 'form', 'devvy-tool.json'), 'utf8'));
  fs.cpSync(path.join(HERE, '..', 'fixtures', 'full', 'form'), path.join(root, 'renamed'), { recursive: true });
  fs.rmSync(path.join(root, 'renamed', 'devvy-tool.json'));
  fs.writeFileSync(path.join(root, 'renamed', 'tool.json'), JSON.stringify({ ...full, id: 'slugify-two' }));
  const out = tmp();
  const results = [];
  for (const dir of discover(root)) results.push(await buildTool(dir, { out, test: !!probeTool('python3').ok || !['python', 'command'].includes(path.basename(dir)) }));
  assert.deepEqual(results.map((r) => [r.id, r.stack]), [['csv-to-json', 'manifest'], ['slugify', 'manifest'], ['mini', 'script'], ['checksum', 'manifest'], ['slugify-two', 'manifest']]);
  assert.ok(!fs.existsSync(path.join(root, 'form', '.devvy')), 'nothing generated for a full manifest');
  for (const r of results) assert.equal(verifyPackage(fs.readFileSync(r.file)).id, r.id);
  // Tool Builder exports (format "devvy-tool", version 1), such as the example edition's, are never read as a minimal tool.json.
  for (const d of discover(path.join(CLI, '..', '..', 'editions', 'example', 'tools'))) {
    assert.equal(readConfig(d).full, true, d);
    assert.equal(plan(d).stack, 'manifest');
  }
});

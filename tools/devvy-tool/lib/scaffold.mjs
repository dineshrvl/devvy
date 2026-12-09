/**
 * `devvy-tool new <id> --lang <language>`: the smallest tool folder for each language. A tool.json,
 * the one function in backend/, the vendored helper (sdk/<lang>/) and one test.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { humanize } from './convention.mjs';

const SDK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sdk');
export const LANGS = ['python', 'node', 'java', 'rust', 'go'];

/** The helper's files for a language: [[path in the tool folder, absolute source]]. */
export function sdkFiles(lang) {
  return {
    python: [['backend/devvy.py', path.join(SDK, 'python', 'devvy.py')]],
    node: [['backend/devvy.mjs', path.join(SDK, 'node', 'devvy.mjs')]],
    java: [['backend/DevvyTool.java', path.join(SDK, 'java', 'DevvyTool.java')]],
    rust: [['backend/src/devvy.rs', path.join(SDK, 'rust', 'devvy.rs')]],
    go: [['backend/devvy/devvy.go', path.join(SDK, 'go', 'devvy', 'devvy.go')]],
  }[lang];
}

/** The starter files for a language (the helper not included). */
export function starter(lang, id) {
  const go = `package main

import (
	"strings"

	"${id}/devvy"
)

func main() {
	devvy.Run(func(inputs, options map[string]any) (any, error) {
		name := strings.TrimSpace(devvy.Text(inputs, "name"))
		if name == "" {
			name = "world"
		}
		return "Hello, " + name + "!", nil
	})
}
`;
  const files = {
    python: { 'backend/main.py': `import devvy


@devvy.tool
def run(inputs, options):
    name = inputs.get("name", "").strip() or "world"
    return f"Hello, {name}!"
` },
    node: { 'backend/main.mjs': `import devvy from './devvy.mjs';

devvy.tool(async (inputs, options) => {
  const name = String(inputs.name ?? '').trim() || 'world';
  return \`Hello, \${name}!\`;
});
` },
    java: { 'backend/Main.java': `public class Main {
  public static void main(String[] args) {
    DevvyTool.run((inputs, options) -> {
      String name = DevvyTool.str(inputs, "name", "").trim();
      return "Hello, " + (name.isEmpty() ? "world" : name) + "!";
    });
  }
}
` },
    rust: {
      'backend/Cargo.toml': `[package]
name = "${id}"
version = "0.1.0"
edition = "2021"

[dependencies]
serde_json = "1"
`,
      'backend/src/main.rs': `mod devvy;
use serde_json::Value;

fn main() {
    devvy::run(|inputs: &Value, _options: &Value| {
        let name = devvy::text(inputs, "name");
        let name = if name.trim().is_empty() { "world" } else { name.trim() };
        Ok(Value::from(format!("Hello, {name}!")))
    });
}
`,
    },
    go: { 'backend/go.mod': `module ${id}\n\ngo 1.21\n`, 'backend/main.go': go },
  }[lang];
  return files;
}

/** Make tools/<id>/ (or <root>/<id>/) for a language. Returns the folder and the files written. */
export function scaffold(root, id, lang, { name, description } = {}) {
  if (!LANGS.includes(lang)) throw new Error(`Choose a language: ${LANGS.join(', ')}.`);
  if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(id)) throw new Error('The id is 2 to 48 lowercase letters, digits and -, such as word-count.');
  const dir = path.resolve(root, id);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${dir} is not empty.`);
  const files = {
    'tool.json': `${JSON.stringify({ name: name ?? humanize(id), description: description ?? 'Says hello. Change backend/ to make it yours.' }, null, 2)}\n`,
    ...starter(lang, id),
    'tests/hello.json': `${JSON.stringify({ inputs: { name: 'Ada' }, expect: 'Hello, Ada!' }, null, 2)}\n`,
  };
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  for (const [rel, src] of sdkFiles(lang)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.copyFileSync(src, path.join(dir, rel));
  }
  fs.writeFileSync(path.join(dir, '.gitignore'), '.devvy/\n_deps/\ntarget/\nnode_modules/\n__pycache__/\n');
  return { dir, files: [...Object.keys(files), ...sdkFiles(lang).map(([rel]) => rel)] };
}

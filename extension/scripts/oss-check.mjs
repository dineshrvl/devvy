// The open-source line's promise, checked on what is actually shipped: nothing in the extension's
// package names a commercial Devvy server (studio/src/platform/publicServers.ts).
//
//   node scripts/oss-check.mjs [folder]     (default: this extension)
//
// Scans every file a VSIX would carry: everything in the folder that .vscodeignore does not leave
// out (the built app in media/app, dist/, the manifest, the README, the release notes, the
// walkthrough). Exits 1 and lists each file and line when one is found; 2 when the build is missing.
// Run by scripts/build.mjs after an oss build, by `npm run package`, and by CI.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] ?? path.join(here, '..'));

/** What must not appear: the commercial site and every subdomain of it (app., api., mcp., www.). */
export const FORBIDDEN = /thedevvy\.com/i;
/** Never part of a package, whatever .vscodeignore says. */
const SKIP_DIRS = new Set(['node_modules', '.git', '.vscode-test', '.vscode', 'src', 'test', 'scripts']);

// .vscodeignore as simple matchers: a folder and everything in it, an extension anywhere, a name pattern, a plain name.
function ignoreRules(dir) {
  let text = '';
  try { text = fs.readFileSync(path.join(dir, '.vscodeignore'), 'utf8'); } catch { /* none */ }
  const rules = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('!'));
  const toRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*')}$`);
  const res = rules.map(toRe);
  return (rel) => res.some((r) => r.test(rel));
}

export function scan(dir) {
  const ignored = ignoreRules(dir);
  const hits = [];
  let files = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const rel = path.relative(dir, p).split(path.sep).join('/');
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !ignored(`${rel}/x`)) walk(p); continue; }
      if (!e.isFile() || ignored(rel) || /\.vsix$/.test(e.name)) continue;
      files++;
      // latin1 keeps every byte, so a name inside a binary file (a font, WebAssembly) is found too.
      const text = fs.readFileSync(p, 'latin1');
      if (!FORBIDDEN.test(text)) continue;
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = FORBIDDEN.exec(lines[i]);
        if (m) hits.push({ file: rel, line: i + 1, text: lines[i].slice(Math.max(0, m.index - 60), m.index + 80).trim() });
      }
    }
  };
  walk(dir);
  return { files, hits };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Devvy Studio carries the built app; the second extension (Dmeter) only its own code.
  const needs = root === path.resolve(here, '..') ? ['dist/extension.js', 'media/app/index.html'] : ['dist'];
  if (needs.some((f) => !fs.existsSync(path.join(root, f)))) {
    console.error(`oss-check: ${root} is not built (run npm run build first).`);
    process.exit(2);
  }
  const { files, hits } = scan(root);
  if (hits.length) {
    console.error(`oss-check: FAILED. ${hits.length} mention(s) of a commercial Devvy server in ${new Set(hits.map((h) => h.file)).size} file(s) of ${path.basename(root)}:`);
    for (const h of hits.slice(0, 60)) console.error(`  ${h.file}:${h.line}  …${h.text}…`);
    if (hits.length > 60) console.error(`  … and ${hits.length - 60} more`);
    process.exit(1);
  }
  console.log(`oss-check: ok. ${files} files of ${path.basename(root)} scanned, no commercial Devvy server named.`);
}

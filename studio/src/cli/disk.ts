/** Reading and writing a collection folder on disk for the CLI (the format: legacy/api/rest-files.ts). */
import fs from 'node:fs';
import path from 'node:path';
import type { FileMap } from '@/api/rest-files';

const SKIP_DIRS = new Set(['node_modules']);
const isYaml = (name: string) => /\.ya?ml$/i.test(name);

/** Every YAML file of the collection (top level and one folder level down), by relative path with /. */
export function readFolder(root: string): FileMap {
  const files: FileMap = {};
  const walk = (dir: string, rel: string, depth: number) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      const abs = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (depth < 2) walk(abs, r, depth + 1); }
      else if (e.isFile() && isYaml(e.name)) files[r] = fs.readFileSync(abs, 'utf8');
    }
  };
  walk(root, '', 0);
  return files;
}

/** Write the files. With `prune`, YAML files of the collection that are not in `files` are deleted. */
export function writeFolder(root: string, files: FileMap, o: { prune?: boolean } = {}): { written: number; removed: number } {
  let written = 0; let removed = 0;
  if (o.prune && fs.existsSync(root)) {
    for (const rel of Object.keys(readFolder(root))) {
      if (files[rel] !== undefined) continue;
      fs.rmSync(path.join(root, ...rel.split('/'))); removed++;
    }
  }
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    if (fs.existsSync(abs) && fs.readFileSync(abs, 'utf8') === text) continue;
    fs.writeFileSync(abs, text);
    written++;
  }
  return { written, removed };
}

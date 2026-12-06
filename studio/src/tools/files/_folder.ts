/** Pure folder statistics for the Folder Analyzer view. */
import { extension } from './_bytes';

export interface FileEntry { path: string; size: number; modified?: number; file?: Blob }
export interface TreeNode { name: string; path: string; size: number; files: number; folders: number; children: TreeNode[]; isFile: boolean }

/** Builds a folder tree from flat paths. Sizes and counts roll up, and children are sorted largest first. */
export function buildTree(entries: FileEntry[], rootName = 'Selection'): TreeNode {
  const root: TreeNode = { name: rootName, path: '', size: 0, files: 0, folders: 0, children: [], isFile: false };
  const index = new Map<string, TreeNode>([['', root]]);
  for (const e of entries) {
    const parts = e.path.split('/').filter(Boolean);
    if (!parts.length) continue;
    let node = root, path = '';
    for (let i = 0; i < parts.length - 1; i++) {
      path = path ? `${path}/${parts[i]}` : parts[i];
      let next = index.get(path);
      if (!next) { next = { name: parts[i], path, size: 0, files: 0, folders: 0, children: [], isFile: false }; index.set(path, next); node.children.push(next); }
      node = next;
    }
    node.children.push({ name: parts[parts.length - 1], path: e.path, size: e.size, files: 1, folders: 0, children: [], isFile: true });
  }
  const roll = (n: TreeNode): void => {
    if (n.isFile) return;
    n.size = 0; n.files = 0; n.folders = 0;
    for (const c of n.children) { roll(c); n.size += c.size; n.files += c.files; n.folders += c.isFile ? 0 : c.folders + 1; }
    n.children.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  };
  roll(root);
  // A single top-level folder is the folder the user picked: show it as the root.
  if (root.children.length === 1 && !root.children[0].isFile) return root.children[0];
  return root;
}

export interface ExtStat { ext: string; count: number; size: number; share: number }
export function byExtension(entries: FileEntry[]): ExtStat[] {
  const map = new Map<string, { count: number; size: number }>();
  let total = 0;
  for (const e of entries) {
    const ext = extension(e.path) || '(none)';
    const s = map.get(ext) ?? { count: 0, size: 0 };
    s.count++; s.size += e.size; total += e.size;
    map.set(ext, s);
  }
  return [...map].map(([ext, s]) => ({ ext, ...s, share: total ? s.size / total : 0 })).sort((a, b) => b.size - a.size || b.count - a.count || a.ext.localeCompare(b.ext));
}

export const largestFiles = (entries: FileEntry[], n = 100): FileEntry[] => [...entries].sort((a, b) => b.size - a.size || a.path.localeCompare(b.path)).slice(0, n);

export function folderStats(entries: FileEntry[]) {
  const total = entries.reduce((a, e) => a + e.size, 0);
  const folders = new Set<string>();
  let depth = 0;
  for (const e of entries) {
    const parts = e.path.split('/').filter(Boolean);
    depth = Math.max(depth, parts.length - 1);
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/'));
  }
  return { total, files: entries.length, folders: folders.size, depth, average: entries.length ? total / entries.length : 0, empty: entries.filter((e) => e.size === 0).length };
}

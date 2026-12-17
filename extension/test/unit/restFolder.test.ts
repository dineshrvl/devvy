import { describe, expect, it, vi } from 'vitest';
import * as path from 'node:path';

vi.mock('vscode', () => ({ workspace: { workspaceFolders: [] }, window: {}, Uri: {}, FileType: { File: 1, Directory: 2 } }));

import { allowedRoot, safeRelative } from '../../src/restFolder';

// The API Client's collection folder: the page may only read and write YAML files of folders the user picked or of the workspace.
describe('collection folder guards', () => {
  const ws = path.resolve('/work/repo');
  it('allows picked folders and folders inside the workspace only', () => {
    expect(allowedRoot(path.resolve('/home/me/api'), [path.resolve('/home/me/api')], [])).toBe(true);
    expect(allowedRoot(path.join(ws, 'devvy'), [], [ws])).toBe(true);
    expect(allowedRoot(ws, [], [ws])).toBe(true);
    expect(allowedRoot(path.resolve('/work/other'), [], [ws])).toBe(false);
    expect(allowedRoot(path.join(ws, '..', 'escape'), [], [ws])).toBe(false);
    expect(allowedRoot('relative/path', ['relative/path'], [])).toBe(false);
    expect(allowedRoot('', [], [ws])).toBe(false);
  });
  it('writes only YAML files at most two folders deep', () => {
    for (const ok of ['devvy.yaml', 'environments/local.yaml', 'users/_folder.yaml', 'users/list.yml']) expect(safeRelative(ok), ok).toBe(true);
    for (const bad of ['../x.yaml', 'a/../../x.yaml', '.git/config.yaml', 'a/b/c/d.yaml', 'script.js', '/abs.yaml', 'a\\b.yaml', '', 'a//b.yaml']) expect(safeRelative(bad), bad).toBe(false);
  });
});

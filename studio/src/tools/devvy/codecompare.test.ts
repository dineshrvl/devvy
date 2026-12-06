import { describe, expect, it, vi } from 'vitest';
import * as engine from '@/data/codeCompare';
import dataScreens from './data';

// The engine is plain JavaScript: its inferred types are narrower than what it accepts.
const { detectLanguage, gitApi, gitProvider, listBranches, listFiles, readFile, repoSlug } = engine as any;

describe('detectLanguage', () => {
  it('goes by file name first', () => {
    expect(detectLanguage('src/App.tsx')).toBe('typescript');
    expect(detectLanguage('Dockerfile')).toBe('dockerfile');
    expect(detectLanguage('deploy/values.yaml')).toBe('yaml');
    expect(detectLanguage('main.tf')).toBe('hcl');
    expect(detectLanguage('a\\b\\Program.cs')).toBe('csharp');
  });
  it('falls back to the content', () => {
    expect(detectLanguage('', '{"a": 1}')).toBe('json');
    expect(detectLanguage('', '#!/usr/bin/env bash\necho hi')).toBe('shell');
    expect(detectLanguage('', '<?xml version="1.0"?><a/>')).toBe('xml');
    expect(detectLanguage('', '<!DOCTYPE html><html></html>')).toBe('html');
    expect(detectLanguage('', 'SELECT id FROM users WHERE x = 1')).toBe('sql');
    expect(detectLanguage('', 'import os\n\ndef main():\n    pass\n')).toBe('python');
    expect(detectLanguage('', 'package main\n\nfunc main() {}\n')).toBe('go');
    expect(detectLanguage('', 'const a = 1;\nfunction f() { return a; }')).toBe('javascript');
    expect(detectLanguage('', 'interface A { name: string }')).toBe('typescript');
    expect(detectLanguage('', 'just some words')).toBe('plaintext');
    expect(detectLanguage('', '')).toBe('plaintext');
  });
});

describe('git hosting', () => {
  const gh = { name: 'react', owner: 'facebook', apiUrl: 'https://api.github.com/', token: 't0k' };
  it('recognises the provider and the repository', () => {
    expect(gitProvider(gh)).toBe('github');
    expect(gitProvider({ apiUrl: 'https://gitlab.example.com/api/v4' })).toBe('gitlab');
    expect(gitProvider({ apiUrl: 'https://git.corp/api/v4' })).toBe('gitlab');
    expect(gitProvider({ apiUrl: 'https://api.bitbucket.org/2.0' })).toBe('bitbucket');
    expect(gitProvider({ provider: 'GitLab', apiUrl: 'https://x' })).toBe('gitlab');
    expect(repoSlug({ name: 'group/sub/app.git' })).toEqual({ owner: 'group/sub', name: 'app' });
    expect(() => gitApi({ name: 'x' })).toThrow(/owner/);
  });
  it('builds GitHub requests', () => {
    const api = gitApi(gh);
    expect(api.branchesUrl).toBe('https://api.github.com/repos/facebook/react/branches?per_page=100');
    expect(api.treeUrl('feature/x')).toBe('https://api.github.com/repos/facebook/react/git/trees/feature%2Fx?recursive=1');
    expect(api.fileUrl('main', 'src/a b.js')).toBe('https://api.github.com/repos/facebook/react/contents/src/a%20b.js?ref=main');
    expect(api.headers.Authorization).toBe('Bearer t0k');
    expect(gitApi({ ...gh, token: '' }).headers.Authorization).toBeUndefined();
  });
  it('builds GitLab and Bitbucket requests', () => {
    const gl = gitApi({ name: 'app', owner: 'group/sub', apiUrl: 'https://gitlab.com/api/v4', token: 'glpat' });
    expect(gl.branchesUrl).toBe('https://gitlab.com/api/v4/projects/group%2Fsub%2Fapp/repository/branches?per_page=100');
    expect(gl.fileUrl('main', 'src/a.js')).toBe('https://gitlab.com/api/v4/projects/group%2Fsub%2Fapp/repository/files/src%2Fa.js/raw?ref=main');
    expect(gl.headers).toEqual({ 'PRIVATE-TOKEN': 'glpat' });
    expect(gl.tree([{ type: 'tree', path: 'src' }, { type: 'blob', path: 'src/a.js' }])).toEqual({ files: ['src/a.js'] });
    const bb = gitApi({ name: 'app', owner: 'team', apiUrl: 'https://api.bitbucket.org/2.0', token: 'user:app-pass' });
    expect(bb.fileUrl('main', 'src/a.js')).toBe('https://api.bitbucket.org/2.0/repositories/team/app/src/main/src/a.js');
    expect(bb.headers.Authorization).toBe(`Basic ${btoa('user:app-pass')}`);
    expect(bb.branches({ values: [{ name: 'main' }] })).toEqual(['main']);
  });
  const reply = (body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: init.status ?? 200, headers: init.headers });
  it('follows pages and explains failures', async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(reply([{ name: 'main' }], { headers: { link: '<https://api.github.com/next?page=2>; rel="next"' } }))
      .mockResolvedValueOnce(reply([{ name: 'dev' }]));
    expect((await listBranches(gh, f)).items).toEqual(['main', 'dev']);
    expect(f.mock.calls[1][0]).toBe('https://api.github.com/next?page=2');
    expect(f.mock.calls[0][1].headers.Authorization).toBe('Bearer t0k');

    const tree = vi.fn().mockResolvedValue(reply({ truncated: true, tree: [{ type: 'blob', path: 'a.js' }, { type: 'tree', path: 'src' }] }));
    expect(await listFiles(gh, 'main', tree)).toEqual({ items: ['a.js'], truncated: true });

    await expect(listBranches(gh, vi.fn().mockResolvedValue(reply({}, { status: 401 })))).rejects.toThrow(/token was rejected/);
    await expect(listBranches(gh, vi.fn().mockResolvedValue(reply({}, { status: 404 })))).rejects.toThrow(/not found \(404\)/);
    await expect(listBranches(gh, vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))).rejects.toThrow(/could not reach api.github.com/);
  });
  it('reads a file as text and refuses binaries', async () => {
    const f = vi.fn().mockResolvedValue(reply('hello\n'));
    expect(await readFile(gh, 'main', 'a.txt', f)).toBe('hello\n');
    expect(f.mock.calls[0][1].headers.Accept).toBe('application/vnd.github.raw+json');
    await expect(readFile(gh, 'main', 'a.bin', vi.fn().mockResolvedValue(reply('ab\u0000cd')))).rejects.toThrow(/binary/);
    await expect(readFile(gh, 'main', 'a.txt', vi.fn().mockResolvedValue(reply('', { status: 404 })))).rejects.toThrow(/\(404\)/);
  });
});

describe('what Git mode says it does', () => {
  const { GIT_MODE_LABEL, GIT_MODE_NOTE, GIT_PROVIDER_NAMES, GIT_PROVIDERS_NOTE } = engine as any;
  const screen = dataScreens.find((t) => t.id === 'code-compare')!;
  const help = [screen.description, screen.help!.summary, ...(screen.help!.steps ?? []), ...(screen.help!.notes ?? [])].join('\n');
  it('labels the mode as one file, and says what is not compared', () => {
    expect(GIT_MODE_LABEL).toBe('One file from Git');
    expect(GIT_MODE_NOTE).toMatch(/one file at two branches, tags or commits/);
    expect(GIT_MODE_NOTE).toMatch(/Whole branches, folders and pull requests are not compared/);
    expect(screen.description).toMatch(/single file, not whole branches/);
    expect(help).toContain('"One file from Git" mode');
    expect(help).toMatch(/exactly one file per comparison/);
  });
  it('names every service the code speaks, and Bitbucket as Bitbucket Cloud only', () => {
    expect(GIT_PROVIDER_NAMES).toEqual({ github: 'GitHub', gitlab: 'GitLab', bitbucket: 'Bitbucket Cloud' });
    // each named provider really has an API description
    for (const [id, apiUrl] of [['github', 'https://api.github.com'], ['gitlab', 'https://gitlab.com/api/v4'], ['bitbucket', 'https://api.bitbucket.org/2.0']] as const) {
      expect((engine as any).gitApi({ name: 'r', owner: 'o', apiUrl }).provider).toBe(id);
    }
    expect(GIT_PROVIDERS_NOTE).toMatch(/Bitbucket Server \/ Data Center is not supported/);
    expect(help).toMatch(/Bitbucket Server \/ Data Center is not supported/);
    expect(help).not.toMatch(/Bitbucket(?! Cloud| Server)/);
  });
});

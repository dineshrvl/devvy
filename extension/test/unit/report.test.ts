import { describe, expect, it, vi } from 'vitest';

const { openExternal, parse } = vi.hoisted(() => ({ openExternal: vi.fn(), parse: vi.fn((s: string) => ({ parsed: s })) }));
vi.mock('vscode', () => ({
  env: { openExternal: (...a: unknown[]) => openExternal(...a), appName: 'Cursor' },
  Uri: { parse: (s: string) => parse(s) },
  version: '1.96.2',
  extensions: { getExtension: (id: string) => (id === 'Devvy.devvy' ? { packageJSON: { version: '0.4.1' } } : undefined) },
}));

import { editorInfo, extensionReportUrl, openExternalUrl, osLabel } from '../../src/report';

describe('Report this from the extension', () => {
  it('names the editor, its version and the extension\'s', () => {
    expect(editorInfo()).toEqual({ name: 'Cursor', version: '1.96.2', extension: '0.4.1' });
    expect(osLabel('darwin')).toBe('macOS');
    expect(osLabel('win32')).toBe('Windows');
  });

  it('fills in an engine setup failure without paths or addresses', () => {
    const url = new URL(extensionReportUrl('EACCES: permission denied, open \'/home/bob/.vscode/extensions/devvy/engine/devvy-engine\' while downloading https://objects.githubusercontent.com/x?sig=abc',
      { id: 'engine-setup', name: 'Devvy engine setup' }, editorInfo(), 'linux'));
    expect(url.origin + url.pathname).toBe('https://github.com/dineshrvl/devvy/issues/new');
    expect(url.searchParams.get('template')).toBe('bug_report.md');
    expect(url.searchParams.get('title')).toBe('Devvy engine setup: EACCES: permission denied, open \'[path]\' while downloading [url]');
    const body = url.searchParams.get('body')!;
    expect(body).toContain('- [x] VS Code / Cursor extension: Cursor 1.96.2 on Linux');
    expect(body).toContain('Devvy extension 0.4.1, Cursor 1.96.2 on Linux');
    expect(url.href).not.toMatch(/bob|githubusercontent|sig%3D/);
  });

  it('opens the link as a string, so its query is not encoded again', async () => {
    openExternal.mockReset(); parse.mockClear();
    openExternal.mockResolvedValueOnce(true);
    const link = 'https://github.com/dineshrvl/devvy/issues/new?title=A%20%26%20B';
    expect(await openExternalUrl(link)).toBe(true);
    expect(openExternal).toHaveBeenCalledWith(link);
    expect(parse).not.toHaveBeenCalled();
  });

  it('falls back to a parsed Uri in an editor that wants one', async () => {
    openExternal.mockReset(); parse.mockClear();
    openExternal.mockRejectedValueOnce(new Error('Invalid scheme - cannot be empty')).mockResolvedValueOnce(true);
    expect(await openExternalUrl('https://example.com/?a=1')).toBe(true);
    expect(openExternal).toHaveBeenLastCalledWith({ parsed: 'https://example.com/?a=1' });
  });
});

import { describe, expect, it, vi } from 'vitest';
const { openExternal, commands } = vi.hoisted(() => ({ openExternal: vi.fn(async (_u: unknown) => true), commands: new Map<string, (...a: unknown[]) => unknown>() }));
vi.mock('vscode', () => ({
  env: { openExternal, appName: 'Visual Studio Code' },
  Uri: { parse: (s: string) => ({ reencoded: s }) },
  version: '1.99.0',
  commands: { registerCommand: (id: string, fn: (...a: unknown[]) => unknown) => { commands.set(id, fn); return { dispose() {} }; } },
  window: {},
}));
import { bugReportUrl, LINKS, registerHelp } from '../../src/help';

describe('help links', () => {
  const info = { extension: '2.0.1', vscode: '1.99.0', app: 'Visual Studio Code', platform: 'win32 x64' };
  it('fills a GitHub bug report with versions only', () => {
    const u = new URL(bugReportUrl(info));
    expect(u.origin + u.pathname).toBe(`${LINKS.issues}/new`);
    expect(u.searchParams.get('template')).toBe('bug_report.md');
    const body = u.searchParams.get('body')!;
    expect(body).toContain('Devvy extension 2.0.1');
    expect(body).toContain('Visual Studio Code 1.99.0');
    expect(body).toContain('win32 x64');
  });
  it('tool requests use their own template', () => {
    expect(new URL(bugReportUrl(info, 'tool')).searchParams.get('template')).toBe('tool_request.md');
  });
  it('Report a bug opens the link as written, not re-encoded by Uri.parse', async () => {
    registerHelp({ subscriptions: [], extension: { packageJSON: { version: '2.0.1' } } } as never);
    await commands.get('devvy.reportIssue')!();
    const url = openExternal.mock.calls[0][0];
    expect(typeof url).toBe('string');
    expect(new URL(url as string).searchParams.get('template')).toBe('bug_report.md');
  });
});

import { describe, expect, it, vi } from 'vitest';
vi.mock('vscode', () => ({}));
import { bugReportUrl, LINKS } from '../../src/help';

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
});

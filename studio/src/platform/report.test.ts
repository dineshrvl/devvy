import { describe, expect, it } from 'vitest';
import { MAX_REPORT_URL, NEW_ISSUE_URL, describeWhere, redactForReport, reportBody, reportTitle, reportUrl, type ReportInput } from './report';

const params = (url: string) => new URL(url).searchParams;

describe('redactForReport', () => {
  it('takes out POSIX, home, relative and Windows paths, and network shares', () => {
    const out = redactForReport('ENOENT: no such file, open \'/home/alice/projects/secret-plan/data.csv\' (from ~/notes.txt, ./src/a.ts, C:\\Users\\Alice\\Desktop\\x.json, D:/work/y, \\\\fileserver\\share\\z)');
    expect(out).not.toMatch(/alice|secret-plan|data\.csv|notes|Desktop|work\/y|fileserver/i);
    expect(out.match(/\[path\]/g)!.length).toBe(6);
    expect(out).toContain('ENOENT: no such file, open');
  });

  it('keeps words with slashes that are not paths', () => {
    expect(redactForReport('Expected application/json and/or text/html, got 1/2 at 12/05/2026')).toBe('Expected application/json and/or text/html, got 1/2 at 12/05/2026');
  });

  it('takes out email addresses, URLs (but keeps the origin on this computer) and IP addresses', () => {
    const out = redactForReport('Could not reach https://api.internal.example.com/v1/users?token=abc&id=7#x for bob.smith+dev@corp.example.org via 10.2.3.4; engine at http://127.0.0.1:8001/api/convert?x=1 and file:///Users/bob/a.pdf');
    expect(out).not.toMatch(/internal|users|token=|abc|bob|corp|10\.2\.3\.4|convert|x=1/);
    expect(out).toContain('[url]');
    expect(out).toContain('[email]');
    expect(out).toContain('[ip]');
    expect(out).toContain('http://127.0.0.1:8001');
    expect(out).toContain('[path]');
  });

  it('takes out secrets, tokens, hashes and JWTs', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
    const out = redactForReport(`401: Authorization: Bearer sk_live_51Habc123XYZ; api_key=AKIAABCDEFGH12345678 password: "hunter2" Basic dXNlcjpwYXNz sha ${'a3f'.repeat(14)} jwt ${jwt}`);
    expect(out).not.toMatch(/sk_live|AKIA|hunter2|dXNlcjpwYXNz|a3fa3f|eyJ|dozjg/);
    expect(out).toContain('Bearer [redacted]');
    expect(out).toContain('api_key=[redacted]');
    expect(out).toContain('[token]');
  });

  it('leaves an ordinary error alone, and short ids and words', () => {
    const msg = 'Unexpected token \'}\' in JSON at position 42 (line 3, column 7). Duplicate key: name. ERR_SSL_VERSION_OR_CIPHER_MISMATCH';
    expect(redactForReport(msg)).toBe(msg);
  });

  it('caps the length', () => {
    const out = redactForReport('word '.repeat(2000));
    expect(out.length).toBeLessThanOrEqual(1501);
    expect(out.endsWith('…')).toBe(true);
  });
});

describe('the report link', () => {
  const base: ReportInput = {
    toolId: 'json-format', toolName: 'JSON Formatter', version: '2.3.4',
    error: 'Could not parse /home/alice/secret.json: Unexpected token at line 1',
    where: { kind: 'editor', editor: 'Cursor', editorVersion: '1.2.3', os: 'macOS' },
  };

  it('opens the bug report template with a title and body', () => {
    const url = reportUrl(base);
    expect(url.startsWith(`${NEW_ISSUE_URL}?template=bug_report.md&`)).toBe(true);
    const p = params(url);
    expect(p.get('template')).toBe('bug_report.md');
    expect(p.get('title')).toBe('JSON Formatter: Could not parse [path]: Unexpected token at line 1');
    const body = p.get('body')!;
    for (const h of ['**What happened**', '**What you expected**', '**Steps to reproduce**', '**Tool**', '**Where**', '**Versions**']) expect(body).toContain(h);
    expect(body).toContain('JSON Formatter (`json-format`)');
    expect(body).toContain('- [x] VS Code / Cursor extension: Cursor 1.2.3 on macOS');
    expect(body).toContain('- [ ] Web app');
    expect(body).toContain('Devvy 2.3.4, Cursor 1.2.3 on macOS');
    expect(body).toContain('Could not parse [path]: Unexpected token at line 1');
    expect(url).not.toMatch(/alice|secret\.json/);
  });

  it('leaves what the user did and expected empty for them to fill in', () => {
    const body = reportBody(base);
    expect(body).toMatch(/\*\*What you expected\*\*\n\n\n\*\*Steps to reproduce\*\*\n.*\n1\. \n/);
  });

  it('says where the app runs', () => {
    expect(describeWhere({ kind: 'web', os: 'Linux' })).toBe('Web app on Linux');
    expect(describeWhere({ kind: 'desktop', os: 'Windows' })).toBe('Desktop app on Windows');
    expect(describeWhere({ kind: 'editor', editor: 'Visual Studio Code', editorVersion: '1.96.0' })).toBe('Visual Studio Code 1.96.0');
    expect(reportBody({ ...base, where: { kind: 'desktop', os: 'Linux' } })).toContain('- [x] Desktop app (Windows / Linux / macOS): Desktop app on Linux');
    expect(reportBody({ ...base, where: { kind: 'web' } })).toContain('- [x] Web app (app.thedevvy.com)\n');
  });

  it('cannot be broken out of its code block by backticks in the error', () => {
    const body = reportBody({ ...base, error: 'bad ``` fence ````' });
    expect(body).toContain('`````\nbad ``` fence ````\n`````');
  });

  it('stays under the length limit with a huge error, and the text still decodes', () => {
    const url = reportUrl({ ...base, error: `${'é\n"<>&%#'.repeat(3000)}` });
    expect(url.length).toBeLessThanOrEqual(MAX_REPORT_URL);
    const p = params(url);
    expect(p.get('body')).toContain('**Versions**');
    expect(p.get('body')).toContain('é');
    expect(p.get('title')!.length).toBeLessThan(120);
  });

  it('works without a tool and without a message', () => {
    expect(reportTitle({ ...base, toolId: undefined, toolName: undefined, error: '' })).toBe('Devvy: an error');
    expect(reportBody({ ...base, toolId: undefined, toolName: undefined, error: '' })).toContain('(no message)');
  });
});

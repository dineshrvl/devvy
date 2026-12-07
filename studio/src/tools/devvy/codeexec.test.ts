import { describe, expect, it, vi } from 'vitest';
import { LANGUAGES, LOCAL_COMMANDS, buildLocalScript, judge0Languages, languageById, localCommand, parseAnsi, pistonLanguages, probeLocal, probeScript, runLocal, runRemote, shq, splitOutput, stripAnsi } from '@/apitools/runner';

describe('code executor', () => {
  it('parses ANSI colours into token classes and strips the rest', () => {
    expect(parseAnsi('plain')).toEqual([{ text: 'plain', cls: '' }]);
    expect(parseAnsi('\u001b[31mred\u001b[0m ok \u001b[1;32mbold green\u001b[0m')).toEqual([
      { text: 'red', cls: 'text-danger' }, { text: ' ok ', cls: '' }, { text: 'bold green', cls: 'text-ok font-semibold' }]);
    expect(stripAnsi('\u001b[2K\u001b[1Gdone \u001b[38;5;200mx\u001b[0m\u001b]0;title\u0007')).toBe('done x');
  });

  it('separates stdout from stderr as the shell route returns them', () => {
    expect(splitOutput('out\n\n--- STDERR ---\nerr\n')).toEqual({ stdout: 'out\n', stderr: 'err\n' });
    expect(splitOutput('only out')).toEqual({ stdout: 'only out', stderr: '' });
  });

  it('picks the first installed command for a language', () => {
    const ts = languageById('typescript');
    expect(localCommand(ts, ['node', 'bun'])?.needs).toBe('bun');
    expect(localCommand(ts, ['python3'])).toBeNull();
    expect(localCommand(languageById('kotlin'), LOCAL_COMMANDS)).toBeNull();
    expect(probeScript()).toContain('command -v');
    expect(shq("it's")).toBe(`'it'\\''s'`);
  });

  it('builds a script that writes the code, limits the time and cleans up', () => {
    const py = languageById('python');
    const s = buildLocalScript(py, localCommand(py, ['python3'])!, { language: 'python', code: 'print("hi")\nDEVVY_CODE', stdin: 'in', args: ['a b', "c'd"], timeoutSec: 7 });
    expect(s).toContain(`trap 'rm -rf "$D"' EXIT`);
    expect(s).toContain(`cat > "$D/main.py" <<'DEVVY_CODE_X'\nprint("hi")\nDEVVY_CODE\nDEVVY_CODE_X`);
    expect(s).toContain(`limit python3 -u "$D/main.py" 'a b' 'c'\\''d' < "$D/stdin.txt"`);
    expect(s).toContain(`alarm shift; exec @ARGV or exit 127' 7 "$@"`);
    const rust = languageById('rust');
    const r = buildLocalScript(rust, rust.local![0], { language: 'rust', code: 'fn main(){}', timeoutSec: 999 });
    expect(r).toContain('limit rustc -o "$D"/main "$D/main.rs" || exit $?');
    expect(r).toContain('limit "$D"/main < "$D/stdin.txt"');
    expect(r).toContain("' 120 \"$@\"");
  });

  it('runs on this computer through the backend (Windows, macOS and Linux)', async () => {
    const post = vi.fn(async (path: string, body: any) => {
      if (path === '/api/studio/exec/code/probe') return { found: { python3: '/usr/bin/python3', node: '/usr/bin/node', 'not-a-command': 'x' } };
      return { stdout: 'hello\n', stderr: 'warn\n', exitCode: 3, durationMs: 250, timedOut: false };
    });
    const available = await probeLocal(post);
    expect(available).toEqual(['python3', 'node']);
    const r = await runLocal(post, available, { language: 'python', code: 'x', stdin: 'in', args: ['a'], env: { A: '1' }, timeoutSec: 7 });
    expect(r).toMatchObject({ stdout: 'hello\n', stderr: 'warn\n', exitCode: 3, ms: 250 });
    expect(post.mock.calls[1][0]).toBe('/api/studio/exec/code');
    expect(post.mock.calls[1][1]).toMatchObject({ file: 'main.py', code: 'x', steps: ['python3 -u {file}'], stdin: 'in', args: ['a'], env: { A: '1' }, timeout: 7 });
    const rust = await runLocal(vi.fn(async () => ({ stdout: '', stderr: '', exitCode: 0, durationMs: 1 })), ['rustc'], { language: 'rust', code: 'fn main(){}' });
    expect(rust.exitCode).toBe(0);
    await expect(runLocal(post, available, { language: 'go', code: 'x' })).rejects.toThrow(/none of go is installed/);
  });

  it('falls back to the shell route on an older backend', async () => {
    const post = vi.fn(async (path: string, body: any) => {
      if (path.startsWith('/api/studio/exec/')) throw new Error('Not Found');
      return body.script.startsWith('for c in') ? { output: 'python3\nnode\nnot-a-command\n', exitCode: 0 } : { output: 'hello\n\n--- STDERR ---\nwarn\n', exitCode: 3, executionTime: 0.25 };
    });
    const available = await probeLocal(post);
    expect(available).toEqual(['python3', 'node']);
    const r = await runLocal(post, available, { language: 'python', code: 'x', env: { A: '1' } });
    expect(r).toMatchObject({ stdout: 'hello\n', stderr: 'warn\n', exitCode: 3, ms: 250 });
    expect(post.mock.calls.at(-1)![0]).toBe('/api/execute-script');
    expect(post.mock.calls.at(-1)![1].env).toEqual({ A: '1' });
  });

  it('maps Piston and Judge0 runtimes and reads their results', async () => {
    const piston = pistonLanguages([{ language: 'python', version: '3.10.0', aliases: ['py'] }, { language: 'javascript', version: '18.15.0', runtime: 'node', aliases: ['node-js'] }, { language: 'c++', version: '10.2.0', aliases: ['cpp'] }]);
    expect(piston).toMatchObject({ python: { name: 'python', version: '3.10.0' }, javascript: { version: '18.15.0' }, cpp: { name: 'c++' } });
    expect(piston.go).toBeUndefined();
    const j = judge0Languages([{ id: 71, name: 'Python (3.8.1)' }, { id: 92, name: 'Python (3.11.2)' }, { id: 63, name: 'JavaScript (Node.js 12.14.0)' }]);
    expect(j.python.id).toBe(92);
    expect(j.javascript.id).toBe(63);

    const reply = (body: unknown) => new Response(JSON.stringify({ status: 200, headers: [], body: btoa(JSON.stringify(body)) }));
    const sent: any[] = [];
    const f = vi.fn(async (_u: string, init?: RequestInit) => { const req = JSON.parse(String(init!.body)); sent.push(req); return reply(req.url.includes('/submissions') ? { stdout: btoa('42\n'), stderr: null, exit_code: 0, time: '0.05', status: { id: 3, description: 'Accepted' } } : { run: { stdout: 'hi\n', stderr: '', code: 0, signal: null } }); });
    const p = await runRemote({ kind: 'piston', api: 'http://p/api/v2', languages: piston }, 'tok', { language: 'python', code: 'print(1)', stdin: 'x', args: ['a'] }, { fetch: f, backendUrl: 'http://b' });
    expect(p).toMatchObject({ stdout: 'hi\n', exitCode: 0 });
    expect(sent[0].url).toBe('http://p/api/v2/execute');
    expect(JSON.parse(sent[0].body)).toMatchObject({ language: 'python', version: '3.10.0', files: [{ name: 'main.py', content: 'print(1)' }], stdin: 'x', args: ['a'] });
    const r = await runRemote({ kind: 'judge0', api: 'http://j', languages: j }, undefined, { language: 'python', code: 'print(42)' }, { fetch: f, backendUrl: 'http://b' });
    expect(r).toMatchObject({ stdout: '42\n', exitCode: 0, ms: 50 });
    expect(JSON.parse(sent[1].body)).toMatchObject({ language_id: 92, source_code: btoa('print(42)') });
    await expect(runRemote({ kind: 'piston', api: 'x', languages: {} }, '', { language: 'go', code: '' })).rejects.toThrow(/no Go runtime/);
  });

  it('gives every language a template and an editor mode', () => {
    for (const l of LANGUAGES) { expect(l.template.length).toBeGreaterThan(5); expect(l.monaco).toBeTruthy(); expect(l.file).toMatch(/\./); }
  });
});

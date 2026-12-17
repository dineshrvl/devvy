import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { parseProblem, sameAnswer, sectionOf, starter, type Problem } from './_practiceTypes';
import { jsProgram, MARK, pythonProgram, readResults } from './_practiceHarness';
import { closePython, isolated, runSolution } from './_practiceRun';
import { setRuntimeForTests, type Offer, type PyAnswer, type PyRuntime } from '../data/_pyRuntime';

const DIR = join(import.meta.dirname, '_practice');
const files = readdirSync(DIR).filter((f) => f.endsWith('.md')).sort();
const all: Problem[] = files.map((f) => parseProblem(f, readFileSync(join(DIR, f), 'utf8')));
// PRACTICE_ONLY=1,206,146 runs the solutions of those problems only (for whoever is writing them).
const only = (process.env.PRACTICE_ONLY ?? '').split(',').map(Number).filter(Boolean);
const problems = only.length ? all.filter((p) => only.includes(p.num)) : all;
const hasPython = spawnSync('python3', ['-c', 'import sys; assert sys.version_info >= (3, 9)']).status === 0;

function check(p: Problem, lang: 'python' | 'javascript') {
  const program = lang === 'python' ? pythonProgram(p, p.solutions.python, p.tests) : jsProgram(p, p.solutions.javascript, p.tests);
  const r = spawnSync(lang === 'python' ? 'python3' : 'node', ['-'], { input: program, encoding: 'utf8', timeout: 30_000 });
  const { results } = readResults(r.stdout ?? '');
  const bad: string[] = [];
  if (r.status !== 0) bad.push(`exit ${r.status}: ${(r.stderr ?? '').slice(-400)}`);
  p.tests.forEach((t, i) => {
    const res = results.find((x) => x.i === i);
    if (!res) bad.push(`test ${i}: no result`);
    else if (res.error) bad.push(`test ${i}: ${res.error}`);
    else if (!sameAnswer(p, res.got, t.out)) bad.push(`test ${i}: got ${JSON.stringify(res.got)}, expected ${JSON.stringify(t.out)}`);
  });
  return bad;
}

describe('coding practice problems', () => {
  it('parse, with unique numbers and slugs and file names that match', () => {
    expect(all.length).toBeGreaterThan(0);
    expect(new Set(all.map((p) => p.num)).size).toBe(all.length);
    expect(new Set(all.map((p) => p.slug)).size).toBe(all.length);
    all.forEach((p, i) => expect(files[i]).toBe(`${String(p.num).padStart(4, '0')}-${p.slug}.md`));
  });
  it('each belong to a section of the learning path', () => {
    expect(all.filter((p) => sectionOf(p) === 'More').map((p) => `${p.num} ${p.pattern}`)).toEqual([]);
  });
  it('give starter code with the function or class name', () => {
    for (const p of problems) for (const l of ['python', 'javascript'] as const) expect(starter(p, l)).toContain(p.design ?? p.fn);
  });
  it('pass every test with the JavaScript solution', () => {
    const failures = problems.flatMap((p) => check(p, 'javascript').map((m) => `${p.num} ${p.slug}: ${m}`));
    expect(failures).toEqual([]);
  }, 300_000);
  it.skipIf(!hasPython)('pass every test with the Python solution', () => {
    const failures = problems.flatMap((p) => check(p, 'python').map((m) => `${p.num} ${p.slug}: ${m}`));
    expect(failures).toEqual([]);
  }, 300_000);
  it('compares answers by the problem rule', () => {
    expect(sameAnswer({ compare: 'unordered' }, [1, 0], [0, 1])).toBe(true);
    expect(sameAnswer({ compare: 'exact' }, [1, 0], [0, 1])).toBe(false);
    expect(sameAnswer({ compare: 'unordered-deep' }, [[2, 1], [3]], [[3], [1, 2]])).toBe(true);
    expect(sameAnswer({ compare: 'float' }, 2.000001, 2)).toBe(true);
  });
});

describe('running a Python solution', () => {
  afterEach(() => { closePython(); setRuntimeForTests(null); });
  const two = all.find((p) => p.slug === 'two-sum')!;
  const shown = two.tests.filter((t) => t.show);
  const answer = (over: Partial<PyAnswer>): PyAnswer => ({ ok: true, stdout: '', stderr: '', error: '', result: { kind: 'none' }, frames: [], ...over });
  /** A stand-in for the engine or the browser's Python: records what it was asked to run. */
  function fake(o: { offer?: Offer | null; reply?: PyAnswer; kind?: 'engine' | 'web' } = {}) {
    const seen = { code: '', needs: undefined as unknown, fetched: 0, closed: 0 };
    let offer = o.offer ?? null;
    const rt: PyRuntime = {
      kind: o.kind ?? 'web',
      missing: async () => offer,
      fetch: async () => { seen.fetched++; offer = null; },
      upload: async () => '', sql: async () => answer({}), export: async () => new Blob(), cancel: async () => {},
      run: async (code, opts) => { seen.code = code; seen.needs = opts?.needs; return o.reply ?? answer({ stdout: shown.map((t, i) => `${MARK}${JSON.stringify({ i, got: t.out, ms: 1 })}`).join('\n') }); },
      close: () => { seen.closed++; },
    };
    setRuntimeForTests(async () => rt);
    return seen;
  }

  it('runs the whole program in a namespace of its own, with no packages', async () => {
    const seen = fake();
    const r = await runSolution(two, 'python', two.solutions.python, shown);
    expect(r.error).toBeUndefined();
    expect(r.cases.map((c) => c.pass)).toEqual(shown.map(() => true));
    expect(seen.needs).toEqual([]);
    expect(seen.code.startsWith('exec(compile("')).toBe(true);
    expect(seen.code).toContain('{"__name__": "__main__"}');
    // The program is one JSON string, which is also a Python string: nothing of it runs at the top level.
    expect(seen.code.trimEnd().split('\n')).toHaveLength(1);
    expect(isolated('print("a")\n# é \\ \'')).toBe('exec(compile("print(\\"a\\")\\n# é \\\\ \'", "solution.py", "exec"), {"__name__": "__main__"})\n');
  });

  it('asks before the one-time download, runs nothing until the user agrees, then runs', async () => {
    const offer: Offer = { runtime: 'web', title: 'Python', bytes: 10_000_000, detail: 'Downloaded once from this site.' };
    const seen = fake({ offer });
    const first = await runSolution(two, 'python', two.solutions.python, shown);
    expect(first.offer).toEqual(offer);
    expect(first.cases).toEqual([]);
    expect(seen.code).toBe('');
    const second = await runSolution(two, 'python', two.solutions.python, shown, { download: true });
    expect(seen.fetched).toBe(1);
    expect(second.offer).toBeUndefined();
    expect(second.cases.every((c) => c.pass)).toBe(true);
  });

  it('shows a syntax error as the run\'s error, and a time limit on the tests that did not run', async () => {
    fake({ reply: answer({ ok: false, error: 'Traceback (most recent call last):\n  File "solution.py", line 60\nSyntaxError: invalid syntax' }) });
    const bad = await runSolution(two, 'python', 'def twoSum(:', shown);
    expect(bad.error).toMatch(/SyntaxError/);
    expect(bad.cases.every((c) => !c.pass)).toBe(true);
    closePython();
    fake({ reply: answer({ ok: false, timedOut: true, error: 'Stopped after 20 seconds (the time limit).' }) });
    const slow = await runSolution(two, 'python', 'while True: pass', shown);
    expect(slow.cases[0].error).toMatch(/Time limit/);
  });

  it('says so plainly when the engine cannot be reached, and lets go of the session', async () => {
    const seen = fake();
    setRuntimeForTests(async () => { throw new Error('The Devvy engine cannot be reached.'); });
    closePython();
    const r = await runSolution(two, 'python', two.solutions.python, shown);
    expect(r.error).toBe('The Devvy engine cannot be reached.');
    expect(seen.closed).toBe(0);
  });
});

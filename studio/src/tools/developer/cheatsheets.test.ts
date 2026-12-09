import { describe, expect, it } from 'vitest';
import { CHEAT_RELATED, CHEATSHEETS, OLD_REFERENCE, cheatAliasId, cheatMeta, sheetForEntry } from './_cheatsheetMeta';
import { parseSheet, runOf } from './_cheatsheetTypes';
import { loadAllSheets, loadSheet, searchSheets, sheetFileIds } from './_cheatsheetLoad';
import { parseRegexLiteral, readSqlOutput, regexMatches, runExample } from './_cheatsheetRun';
import { findEntry } from '~/core/registry';

describe('cheat sheet format', () => {
  it('parses front matter, sections, entries, notes, run words and input blocks', () => {
    const s = parseSheet('x', [
      '---', 'lang: python', 'run: python', 'docs: Docs | https://example.com/docs', '---',
      'An intro.', '', '```setup', 'x = 1', '```', '',
      '## Basics', '', '### Print', 'Says hello.', '', '```python', 'print("hi")', '```', '',
      '### Shell', '```bash norun', 'ls', '```', '',
      '### Pattern', '```regex run=regex', '/a+/g', '```', '```input', 'caaat', '```',
    ].join('\n'));
    expect(s.lang).toBe('python');
    expect(s.intro).toBe('An intro.');
    expect(s.setup).toBe('x = 1');
    expect(s.docs).toEqual([{ label: 'Docs', url: 'https://example.com/docs' }]);
    expect(s.sections[0].title).toBe('Basics');
    const [print, shell, pattern] = s.sections[0].entries;
    expect(print).toMatchObject({ title: 'Print', note: 'Says hello.', code: 'print("hi")' });
    expect(runOf(s, print)).toBe('python');
    expect(runOf(s, shell)).toBeNull();
    expect(shell.lang).toBe('bash');
    expect(runOf(s, pattern)).toBe('regex');
    expect(pattern.input).toBe('caaat');
  });
  it('reports the line of a broken sheet', () => {
    expect(() => parseSheet('x', '## A\n### B\n```js\nnever closed')).toThrow(/line 3/);
    expect(() => parseSheet('x', '### Orphan\n```js\n1\n```')).toThrow(/line 1/);
  });
});

describe('the cheat sheets', () => {
  it('has one file per listed sheet, and every sheet parses with content', async () => {
    expect(sheetFileIds().sort()).toEqual(CHEATSHEETS.map((m) => m.id).sort());
    expect(new Set(CHEATSHEETS.map((m) => m.id)).size).toBe(CHEATSHEETS.length);
    for (const s of await loadAllSheets()) {
      expect(s.sections.length, s.id).toBeGreaterThan(0);
      for (const sec of s.sections) {
        expect(sec.entries.length, `${s.id}: ${sec.title}`).toBeGreaterThan(0);
        for (const e of sec.entries) expect(e.code.trim(), `${s.id}: ${e.title}`).not.toBe('');
      }
      expect(s.docs.every((d) => /^https:\/\//.test(d.url)), s.id).toBe(true);
    }
  });
  it('adds the generated status code and header tables to the HTTP sheet', async () => {
    const http = await loadSheet('http');
    const all = http.sections.flatMap((s) => s.entries.map((e) => e.code));
    expect(all).toContain('HTTP/1.1 404 Not Found');
    expect(all.some((c) => c.startsWith('Cache-Control:'))).toBe(true);
  });
  it('searches every sheet, needing every word', async () => {
    const sheets = await loadAllSheets();
    const hits = searchSheets(sheets, 'undo commit');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].sheet).toBe('git');
    expect(searchSheets(sheets, 'port forward').some((h) => h.sheet === 'kubernetes' || h.sheet === 'ssh')).toBe(true);
    expect(searchSheets(sheets, '404').some((h) => h.sheet === 'http')).toBe(true);
    expect(searchSheets(sheets, 'zzqqxx')).toEqual([]);
  });
  it('resolves the old Developer Reference links and every sheet alias to Cheatsheets', () => {
    for (const id of Object.keys(OLD_REFERENCE)) {
      expect(findEntry(id)?.tool.id, id).toBe('cheatsheets');
      expect(cheatMeta(sheetForEntry(id)!), id).toBeTruthy();
    }
    for (const m of CHEATSHEETS) {
      expect(findEntry(cheatAliasId(m.id))?.tool.id).toBe('cheatsheets');
      expect(sheetForEntry(cheatAliasId(m.id))).toBe(m.id);
    }
    expect(sheetForEntry('cheatsheets')).toBeUndefined();
    for (const [sheet, t] of Object.entries(CHEAT_RELATED)) {
      expect(cheatMeta(sheet), sheet).toBeTruthy();
      expect(findEntry(t.id), t.id).toBeTruthy();
    }
  });
});

/** Runs the examples that run without a network or engine, and checks they work. */
describe('runnable examples', () => {
  const entries = async (kinds: string[]) => (await loadAllSheets()).flatMap((s) => s.sections.flatMap((sec) =>
    sec.entries.filter((e) => kinds.includes(runOf(s, e) ?? '')).map((e) => ({ sheet: s, e, kind: runOf(s, e)! }))));

  it('compiles every regex and matches its sample text', async () => {
    const list = await entries(['regex']);
    expect(list.length).toBeGreaterThan(10);
    for (const { e } of list) {
      const re = parseRegexLiteral(e.code);
      if (e.input) expect(regexMatches(re, e.input).length, e.title).toBeGreaterThan(0);
    }
  });
  it('parses every JSON and YAML example', async () => {
    for (const { e, kind } of await entries(['json', 'yaml'])) {
      const out = await runExample({ kind, code: e.code });
      expect(out.error, `${e.title}: ${out.error}`).toBeUndefined();
    }
  });
  it('explains every cron example', async () => {
    const list = await entries(['cron']);
    expect(list.length).toBeGreaterThan(5);
    for (const { e } of list) {
      const out = await runExample({ kind: 'cron', code: e.code });
      expect(out.error, `${e.title}: ${out.error}`).toBeUndefined();
    }
  });
  it('runs every jq example on its sample', async () => {
    const list = await entries(['jq']);
    expect(list.length).toBeGreaterThan(10);
    for (const { sheet, e } of list) {
      const out = await runExample({ kind: 'jq', code: e.code, input: e.input, setup: sheet.setup });
      expect(out.error, `${e.title}: ${out.error}`).toBeUndefined();
    }
  });
  it('runs every JavaScript example', async () => {
    const list = await entries(['js']);
    expect(list.length).toBeGreaterThan(10);
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    for (const { e } of list) {
      const logs: string[] = [];
      const con = { log: (...a: unknown[]) => logs.push(a.map((x) => (x !== null && typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ')), error: (...a: unknown[]) => logs.push(a.map((x) => (x !== null && typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ')), table: () => {}, warn: () => {} };
      try { await new AsyncFunction('console', e.code)(con); } catch (err) { throw new Error(`${e.title}: ${(err as Error).message}`); }
    }
  });
  it('reads SQL results printed by the SQLite program', () => {
    const out = readSqlOutput('__DEVVY_SQL__[{"columns":["a"],"rows":[["1"],["NULL"]]},{"done":"INSERT","changed":2}]\n');
    expect(out.text).toBe('INSERT: 2 rows');
    expect(out.tables).toEqual([{ columns: ['a'], rows: [['1'], ['NULL']] }]);
  });
});

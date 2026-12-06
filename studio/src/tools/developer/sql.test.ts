import { describe, expect, it } from 'vitest';
import { inClause, minifySql, parseDelimited, splitValues, sqlPieces } from './sql';
import tool from './sql';

const run = (id: string, src: string, opt: Record<string, unknown> = {}) =>
  tool.modes!.find((m) => m.id === id)!.run({ input: { src }, opt, files: {}, api: {} as any, signal: new AbortController().signal }) as any;

describe('minifySql', () => {
  it('removes comments and whitespace but never touches quoted text', () => {
    const sql = "SELECT  a ,  b -- pick\nFROM   t /* main */\nWHERE  name = 'a  --  b' AND  \"my  col\" >= 1 ;";
    expect(minifySql(sql)).toBe("SELECT a,b FROM t WHERE name='a  --  b' AND \"my  col\">=1;");
  });
  it('keeps line comments on their own line when asked to keep them', () => {
    expect(minifySql('SELECT 1 -- one\n  FROM t', { comments: false })).toBe('SELECT 1 -- one\nFROM t');
  });
  it('keeps hints, dollar quotes, doubled quotes and subtraction of negatives', () => {
    expect(minifySql('SELECT /*+ INDEX(t i) */ a FROM t')).toBe('SELECT /*+ INDEX(t i) */ a FROM t');
    expect(minifySql("SELECT $$ a   b $$,  'it''s   ok'")).toBe("SELECT $$ a   b $$,'it''s   ok'");
    expect(minifySql('SELECT 1 - -1')).toBe('SELECT 1 - -1');
    expect(minifySql('SELECT 1;  SELECT 2;', { lineBreaks: true })).toBe('SELECT 1;\nSELECT 2;');
  });
  it('splits into pieces', () => {
    expect(sqlPieces("a 'b' -- c").map((p) => p.type)).toEqual(['code', 'quoted', 'code', 'comment']);
  });
});

describe('inClause', () => {
  it('quotes text, leaves numbers bare and removes duplicates', () => {
    expect(inClause('1\n2\n2\n3', { column: 'id' })).toBe('id IN (1, 2, 3)');
    expect(inClause("a, b, O'Neil", { column: 'name' })).toBe("name IN ('a', 'b', 'O''Neil')");
    expect(inClause('1,2', { quote: 'always', not: true })).toBe("NOT IN ('1', '2')");
    expect(inClause("'x'\n\"y\",\n", { dedupe: false })).toBe("IN ('x', 'y')");
  });
  it('wraps lines and splits long lists', () => {
    expect(inClause('1,2,3', { perLine: 2 })).toBe('IN (\n  1, 2,\n  3\n)');
    expect(inClause('1,2,3', { column: 'id', chunk: 2 })).toBe('(id IN (1, 2)\n OR id IN (3))');
    expect(inClause('1,2,3', { column: 'id', chunk: 2, not: true })).toBe('(id NOT IN (1, 2)\n AND id NOT IN (3))');
    expect(splitValues('a;b\tc')).toEqual(['a', 'b', 'c']);
  });
});

describe('rows to SQL', () => {
  it('parses CSV with quoted commas, types and empty cells', async () => {
    const t = await parseDelimited('id,name,ok\n1,"Neil, O",true\n2,,false\n');
    expect(t).toEqual({ columns: ['id', 'name', 'ok'], rows: [[1, 'Neil, O', true], [2, null, false]] });
    expect((await parseDelimited('a\tb\n1\t2')).rows).toEqual([[1, 2]]);
    expect((await parseDelimited('1;x', { header: false, delimiter: ';' })).columns).toEqual(['column_1', 'column_2']);
    expect((await parseDelimited('a,a\n1,2')).columns).toEqual(['a', 'a_2']);
    await expect(parseDelimited('a,b\n')).rejects.toThrow(/no data rows/);
  });
  it('csv-to-sql and the insert generator produce runnable statements', async () => {
    const out = await run('csv-to-sql', "id,name\n1,O'Neil\n2,Ada", { table: 'people', dialect: 'mysql', delimiter: 'auto', header: true, create: true, types: true, emptyAsNull: true, batch: 1 });
    expect(out.value).toBe("CREATE TABLE IF NOT EXISTS `people` (\n  `id` INT NOT NULL,\n  `name` TEXT NOT NULL\n);\n\nINSERT INTO `people` (`id`, `name`) VALUES (1, 'O''Neil');\nINSERT INTO `people` (`id`, `name`) VALUES (2, 'Ada');\n");
    const batch = await run('sql-insert-generator', '[{"a":1},{"a":2}]', { table: 't', dialect: 'sqlserver', batch: 500, types: true, emptyAsNull: true, transaction: true });
    expect(batch.value).toBe('BEGIN TRANSACTION;\n\nINSERT INTO [t] ([a]) VALUES\n  (1),\n  (2);\n\nCOMMIT;\n');
  });
  it('formats SQL', async () => {
    const out = await run('sql-formatter', 'select a,b from t where x=1', { dialect: 'postgresql', keywords: 'upper', indent: '2', gap: 1 });
    expect(out.value).toBe('SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1');
  });
});

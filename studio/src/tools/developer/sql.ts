import { defineTool, Idle } from '~/core/types';
import { parseJson } from './_json';
import { DIALECTS, createTable, insertStatements, sqlString, tableFromJson, typedCell, type Dialect } from './_sqlgen';

const need = (s: string | undefined) => { if (!s?.trim()) throw new Idle(); return s; };

// ---------- minify ----------

/** Split SQL into code, string/quoted-identifier and comment pieces so only code is ever rewritten. */
export function sqlPieces(sql: string): { type: 'code' | 'quoted' | 'comment'; text: string }[] {
  const out: { type: 'code' | 'quoted' | 'comment'; text: string }[] = [];
  let i = 0, code = '';
  const push = (type: 'quoted' | 'comment', text: string) => { if (code) { out.push({ type: 'code', text: code }); code = ''; } out.push({ type, text }); };
  while (i < sql.length) {
    const c = sql[i], n = sql[i + 1];
    if (c === '-' && n === '-') {
      let j = sql.indexOf('\n', i); if (j < 0) j = sql.length;
      push('comment', sql.slice(i, j)); i = j;
    } else if (c === '/' && n === '*') {
      let j = sql.indexOf('*/', i + 2); j = j < 0 ? sql.length : j + 2;
      push('comment', sql.slice(i, j)); i = j;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === '\\' && c === "'" ) { j += 2; continue; }
        if (sql[j] === c) { if (sql[j + 1] === c) { j += 2; continue; } break; }
        j++;
      }
      push('quoted', sql.slice(i, Math.min(j + 1, sql.length))); i = j + 1;
    } else if (c === '$') {
      const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(i, i + 64));
      const end = tag ? sql.indexOf(tag[0], i + tag[0].length) : -1;
      if (tag && end >= 0) { push('quoted', sql.slice(i, end + tag[0].length)); i = end + tag[0].length; }
      else { code += c; i++; }
    } else { code += c; i++; }
  }
  if (code) out.push({ type: 'code', text: code });
  return out;
}

export function minifySql(sql: string, o: { comments?: boolean; lineBreaks?: boolean } = {}): string {
  const removeComments = o.comments !== false;
  let out = '';
  for (const p of sqlPieces(sql)) {
    if (p.type === 'quoted') out += p.text;
    else if (p.type === 'comment') {
      const hint = /^\/\*[+!]/.test(p.text);
      if (removeComments && !hint) out += ' ';
      // A line comment must keep its line break or it would swallow what follows.
      else out += p.text.startsWith('--') ? `${p.text}\n` : p.text;
    } else out += p.text.replace(/\s+/g, ' ');
  }
  // Tidy spacing in code only: walk the pieces of the joined result again.
  let res = '';
  for (const p of sqlPieces(out)) {
    if (p.type !== 'code') { res += p.text; continue; }
    res += p.text.replace(/\s+/g, (m) => (m.includes('\n') ? '\n' : ' '))
      .replace(/ ?([,;]) ?/g, '$1').replace(/\( /g, '(').replace(/ \)/g, ')')
      .replace(/ ?(<=|>=|<>|!=|=|<|>) ?/g, '$1');
  }
  res = res.replace(/[ \t]*\n[ \t]*/g, '\n').trim();
  return o.lineBreaks ? res.replace(/;(?=\S)/g, ';\n') : res;
}

// ---------- IN clause ----------

export interface InOptions { column?: string; quote?: 'auto' | 'always' | 'never'; dedupe?: boolean; not?: boolean; perLine?: number; chunk?: number; dialect?: Dialect }

export function splitValues(src: string): string[] {
  const byLine = src.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const list = byLine.length > 1 ? byLine.map((s) => s.replace(/,$/, '')) : (byLine[0] ?? '').split(/[,;\t]/);
  return list.map((s) => s.trim().replace(/^(['"])(.*)\1$/, '$2')).filter((s) => s !== '');
}

export function inClause(src: string, o: InOptions = {}): string {
  let values = splitValues(src);
  if (!values.length) throw new Idle();
  if (o.dedupe !== false) values = [...new Set(values)];
  const d = o.dialect ?? 'postgresql';
  const numeric = values.every((v) => /^-?\d+(\.\d+)?$/.test(v));
  const quote = o.quote === 'always' || (o.quote !== 'never' && !numeric);
  const lits = values.map((v) => (quote ? sqlString(v, d) : v));
  const col = (o.column ?? '').trim();
  const kw = o.not ? 'NOT IN' : 'IN';
  const perLine = Math.max(0, Math.floor(o.perLine ?? 0));
  const body = (items: string[]) => {
    if (!perLine || items.length <= perLine) return `(${items.join(', ')})`;
    const lines: string[] = [];
    for (let i = 0; i < items.length; i += perLine) lines.push(`  ${items.slice(i, i + perLine).join(', ')}`);
    return `(\n${lines.join(',\n')}\n)`;
  };
  const chunk = Math.max(0, Math.floor(o.chunk ?? 0));
  if (!chunk || lits.length <= chunk) return `${col ? `${col} ` : ''}${kw} ${body(lits)}`;
  const groups: string[] = [];
  for (let i = 0; i < lits.length; i += chunk) groups.push(`${col || 'column_name'} ${kw} ${body(lits.slice(i, i + chunk))}`);
  return `(${groups.join(o.not ? '\n AND ' : '\n OR ')})`;
}

// ---------- rows in ----------

export async function parseDelimited(src: string, o: { header?: boolean; delimiter?: string; types?: boolean; emptyAsNull?: boolean } = {}): Promise<{ columns: string[]; rows: unknown[][] }> {
  const Papa = (await import('papaparse')).default;
  const delimiter = o.delimiter === 'tab' ? '\t' : !o.delimiter || o.delimiter === 'auto' ? '' : o.delimiter;
  const res = Papa.parse<string[]>(src.replace(/^\ufeff/, ''), { delimiter, skipEmptyLines: 'greedy' });
  const data = res.data.filter((r) => Array.isArray(r));
  if (!data.length) throw new Error('No rows were found.');
  const fatal = res.errors.find((e) => e.type === 'Quotes');
  if (fatal) throw new Error(`The data has a quoting problem on row ${(fatal.row ?? 0) + 1}: ${fatal.message}.`);
  const width = Math.max(...data.map((r) => r.length));
  let columns: string[];
  let body = data;
  if (o.header !== false) {
    const seen = new Map<string, number>();
    columns = Array.from({ length: width }, (_, i) => {
      const base = (data[0][i] ?? '').trim() || `column_${i + 1}`;
      const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
      return n > 1 ? `${base}_${n}` : base;
    });
    body = data.slice(1);
  } else columns = Array.from({ length: width }, (_, i) => `column_${i + 1}`);
  if (!body.length) throw new Error('There is a header row but no data rows.');
  const rows = body.map((r) => columns.map((_, i) => {
    const cell = r[i] ?? '';
    return o.types !== false ? typedCell(cell, o.emptyAsNull !== false) : cell === '' && o.emptyAsNull !== false ? null : cell;
  }));
  return { columns, rows };
}

const QUERY = "select u.id, u.name, count(o.id) as orders -- per user\nfrom users u left join orders o on o.user_id = u.id\nwhere u.active = true and u.created_at >= '2025-01-01' /* this year */\ngroup by u.id, u.name having count(o.id) > 3 order by orders desc limit 20;";
const CSV = 'id,name,email,active,joined\n1,Ada Lovelace,ada@example.com,true,2024-03-14\n2,"O\'Neil, Linus",linus@example.com,false,2025-01-02\n3,Grace Hopper,,true,2025-06-30';
const ROWS = "id\tname\temail\tactive\n1\tAda Lovelace\tada@example.com\ttrue\n2\tLinus O'Neil\tlinus@example.com\tfalse\n3\tGrace Hopper\t\ttrue";
const FORMAT_DIALECTS = [
  { value: 'sql', label: 'Standard SQL' }, { value: 'postgresql', label: 'PostgreSQL' }, { value: 'mysql', label: 'MySQL' },
  { value: 'mariadb', label: 'MariaDB' }, { value: 'sqlite', label: 'SQLite' }, { value: 'transactsql', label: 'SQL Server' },
  { value: 'plsql', label: 'Oracle PL/SQL' }, { value: 'bigquery', label: 'BigQuery' }, { value: 'snowflake', label: 'Snowflake' },
  { value: 'redshift', label: 'Redshift' }, { value: 'clickhouse', label: 'ClickHouse' }, { value: 'duckdb', label: 'DuckDB' },
  { value: 'spark', label: 'Spark' }, { value: 'trino', label: 'Trino' }, { value: 'hive', label: 'Hive' }, { value: 'db2', label: 'Db2' },
];
const table = { id: 'table', label: 'Table name', kind: 'text' as const, default: 'users' };
const dialect = { id: 'dialect', label: 'Database', kind: 'select' as const, default: 'postgresql', choices: DIALECTS };

export default defineTool({
  id: 'sql-tools', name: 'SQL', category: 'data', icon: 'Database',
  description: 'Format and minify SQL, build IN lists, and generate INSERT statements from rows or CSV.',
  keywords: ['sql', 'query', 'database'],
  modes: [
    { id: 'sql-formatter', name: 'Format',
      help: {
        summary: 'Lays out a SQL query with one clause per line and consistent indentation, so a long one-line query becomes readable.',
        example: { input: 'select id, name from users where active = true order by name', output: 'SELECT\n  id,\n  name\nFROM\n  users\nWHERE\n  active = TRUE\nORDER BY\n  name' },
        notes: [
          'Only the layout and keyword case change. The query is not run, checked against a database or optimised.',
          'If formatting fails, choose the Dialect that matches your database: each one has its own quoting and syntax rules.',
          'Text inside quotes and comments is kept as written.',
        ],
      },
      keywords: ['beautify', 'pretty', 'indent'],
      inputs: [{ id: 'src', kind: 'code', language: 'sql', label: 'SQL', sample: QUERY }],
      options: [
        { id: 'dialect', label: 'Dialect', kind: 'select', default: 'sql', choices: FORMAT_DIALECTS },
        { id: 'keywords', label: 'Keywords', kind: 'select', default: 'upper', choices: [{ value: 'upper', label: 'UPPERCASE' }, { value: 'lower', label: 'lowercase' }, { value: 'preserve', label: 'Leave as written' }] },
        { id: 'indent', label: 'Indentation', kind: 'select', default: '2', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }] },
        { id: 'gap', label: 'Blank lines between statements', kind: 'number', default: 1, min: 0, max: 3, step: 1 },
      ],
      run: async ({ input, opt }) => {
        const { format } = await import('sql-formatter');
        const sql = need(input.src);
        try {
          return { kind: 'code', language: 'sql', value: format(sql, {
            language: opt.dialect, keywordCase: opt.keywords, functionCase: opt.keywords === 'preserve' ? 'preserve' : opt.keywords,
            useTabs: opt.indent === 'tab', tabWidth: opt.indent === 'tab' ? 2 : Number(opt.indent), linesBetweenQueries: Number(opt.gap) || 0 }) };
        } catch (e) {
          throw new Error(`The SQL could not be formatted with this dialect. ${(e as Error).message.split('\n')[0]}`);
        }
      } },

    { id: 'sql-minifier', name: 'Minify',
      help: {
        summary: 'Puts SQL on as few lines as possible by removing comments and extra whitespace. Useful for embedding a query in code, a config value or a log line.',
        example: { input: 'select  id , name -- cols\nfrom users where id = 1 ;', output: 'select id,name from users where id=1;' },
        notes: [
          'Text inside single quotes, double quotes, backticks and PostgreSQL $$ blocks is never changed.',
          'If comments are kept, each "--" comment keeps its line break so it does not swallow the code after it.',
          'Keyword case is not changed.',
        ],
      },
      keywords: ['compress', 'one line', 'strip comments'],
      description: 'Removes comments and extra whitespace. Text inside quotes is never changed.',
      inputs: [{ id: 'src', kind: 'code', language: 'sql', label: 'SQL', sample: QUERY }],
      options: [
        { id: 'comments', label: 'Remove comments', kind: 'toggle', default: true, help: 'Optimizer hints such as /*+ ... */ are always kept.' },
        { id: 'lineBreaks', label: 'One statement per line', kind: 'toggle', help: 'Starts a new line after each semicolon.' },
      ],
      run: ({ input, opt }) => ({ kind: 'code', language: 'sql', value: minifySql(need(input.src), { comments: !!opt.comments, lineBreaks: !!opt.lineBreaks }) }) },

    { id: 'sql-in-clause', name: 'IN clause',
      help: {
        summary: 'Turns a column of values, such as IDs copied from a spreadsheet, into a SQL IN (...) list ready to paste after WHERE.',
        steps: [
          'Paste the values: one per line, or all on one line separated by commas, semicolons or tabs.',
          'Type the column name, or clear it to get the list on its own.',
          'Copy the result into your query.',
        ],
        example: { input: 'ada@example.com\nbob@example.com\nbob@example.com', output: 'email IN (\'ada@example.com\', \'bob@example.com\')' },
        notes: [
          'Quotes already around a value are removed first, then added back correctly, with any apostrophe inside doubled.',
          'With "Numbers bare, text quoted", the values are left unquoted only if every one of them is a number.',
          'When split into several lists, the lists are joined with OR (or AND for NOT IN).',
          'With "No quotes" the values go into the SQL exactly as typed. Only use it for values you trust.',
        ],
      },
      keywords: ['in list', 'where in', 'values list'],
      description: 'Turns a list of values (one per line, or separated by commas) into a SQL IN list.',
      inputs: [{ id: 'src', kind: 'code', label: 'Values', sample: 'alice@example.com\nbob@example.com\ncarol@example.com\nbob@example.com' }],
      options: [
        { id: 'column', label: 'Column', kind: 'text', default: 'email', placeholder: 'optional' },
        { id: 'quote', label: 'Quotes', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Numbers bare, text quoted' }, { value: 'always', label: 'Quote everything' }, { value: 'never', label: 'No quotes' }] },
        { id: 'not', label: 'NOT IN', kind: 'toggle' },
        { id: 'dedupe', label: 'Remove duplicates', kind: 'toggle', default: true },
        { id: 'perLine', label: 'Values per line', kind: 'number', default: 0, min: 0, step: 1, help: '0 keeps everything on one line.' },
        { id: 'chunk', label: 'Split into lists of', kind: 'number', default: 0, min: 0, step: 100, unit: 'values', help: 'Oracle allows at most 1000 values per list. 0 means no splitting.' },
        { ...dialect, help: 'Decides how quotes inside values are escaped.' },
      ],
      run: ({ input, opt }) => ({ kind: 'code', language: 'sql', value: inClause(need(input.src), opt as InOptions) }) },

    { id: 'sql-insert-generator', name: 'INSERT generator',
      help: {
        summary: 'Builds INSERT statements from rows of data, so you can load a few rows from a spreadsheet or an API response into a database table.',
        steps: [
          'Paste the rows with the column names in the first row: cells copied from a spreadsheet, CSV text, or a JSON array of objects.',
          'Set the table name and the database.',
          'Copy or download the SQL and run it in your database client.',
        ],
        example: { input: 'id,name\n1,Ada\n2,O\'Neil', output: 'INSERT INTO "users" ("id", "name") VALUES\n  (1, \'Ada\'),\n  (2, \'O\'\'Neil\');' },
        notes: [
          'The table must already exist. To also get a CREATE TABLE statement, use CSV to SQL.',
          'Numbers with leading zeros (007), and whole numbers longer than 15 digits, are kept as text so no digits are lost.',
          'For JSON input the values keep their JSON types, and the two detection options do not apply. Nested objects and arrays are inserted as JSON text.',
          'A dot in the table name is read as schema.table.',
          'For SQL Server, "Rows per INSERT" is capped at 1000.',
        ],
      },
      keywords: ['batch insert', 'bulk insert', 'multi-row'],
      description: 'Builds multi-row INSERT batches from pasted rows: CSV, tab-separated cells copied from a spreadsheet, or a JSON array.',
      inputs: [{ id: 'src', kind: 'code', label: 'Rows (first row is the column names)', sample: ROWS }],
      options: [
        table, dialect,
        { id: 'batch', label: 'Rows per INSERT', kind: 'number', default: 500, min: 1, max: 5000, step: 1, help: 'SQL Server accepts at most 1000 rows per statement.' },
        { id: 'types', label: 'Detect numbers and booleans', kind: 'toggle', default: true, help: 'On: 42, 3.5, true and null are written without quotes. Off: every cell is written as quoted text.' },
        { id: 'emptyAsNull', label: 'Empty cells become NULL', kind: 'toggle', default: true },
        { id: 'transaction', label: 'Wrap in a transaction', kind: 'toggle', help: 'Adds BEGIN and COMMIT so either every row is inserted or none is.' },
      ],
      run: async ({ input, opt }) => {
        const src = need(input.src);
        const d = opt.dialect as Dialect;
        const data = /^\s*[[{]/.test(src) ? tableFromJson(parseJson(src)) : await parseDelimited(src, { types: !!opt.types, emptyAsNull: !!opt.emptyAsNull });
        const name = String(opt.table || '').trim() || 'my_table';
        const batch = d === 'sqlserver' ? Math.min(Number(opt.batch) || 1, 1000) : Number(opt.batch) || 1;
        let sql = insertStatements(name, data.columns, data.rows, d, batch);
        if (opt.transaction) sql = `${d === 'sqlserver' ? 'BEGIN TRANSACTION;' : 'BEGIN;'}\n\n${sql}\n\nCOMMIT;`;
        return { kind: 'code', language: 'sql', filename: `${name}.sql`, value: `${sql}\n` };
      } },

    { id: 'csv-to-sql', name: 'CSV to SQL',
      help: {
        summary: 'Turns a CSV file into SQL that creates a table and fills it: a CREATE TABLE statement with a column type guessed for each column, followed by an INSERT for every row.',
        steps: [
          'Paste the CSV or open the file.',
          'Set the table name and the database.',
          'Check the guessed column types in CREATE TABLE and adjust them if needed, then run the SQL.',
        ],
        example: { input: 'id,name,joined\n1,Ada,2024-03-14\n2,Linus,', output: 'CREATE TABLE IF NOT EXISTS "users" (\n  "id" INTEGER NOT NULL,\n  "name" TEXT NOT NULL,\n  "joined" DATE\n);\n\nINSERT INTO "users" ("id", "name", "joined") VALUES (1, \'Ada\', \'2024-03-14\');\nINSERT INTO "users" ("id", "name", "joined") VALUES (2, \'Linus\', NULL);' },
        notes: [
          'Types are guessed from the rows you paste: whole numbers, decimals, true/false, dates written as YYYY-MM-DD, and text for everything else. A column is NOT NULL only if no cell in it is empty.',
          'No primary key, index or length limit is added. Edit the CREATE TABLE statement for those.',
          'Without a header row the columns are named column_1, column_2 and so on. Repeated header names get _2, _3 added.',
          'Dates in other formats, such as 14/03/2024, are treated as text.',
        ],
      },
      keywords: ['csv', 'import', 'create table'],
      description: 'Creates a table definition with guessed column types, plus the INSERT statements for every row.',
      inputs: [{ id: 'src', kind: 'code', language: 'csv', label: 'CSV', sample: CSV }],
      options: [
        table, dialect,
        { id: 'delimiter', label: 'Separator', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: ',', label: 'Comma' }, { value: ';', label: 'Semicolon' }, { value: 'tab', label: 'Tab' }, { value: '|', label: 'Pipe' }] },
        { id: 'header', label: 'First row is the header', kind: 'toggle', default: true },
        { id: 'create', label: 'Include CREATE TABLE', kind: 'toggle', default: true },
        { id: 'types', label: 'Detect numbers and booleans', kind: 'toggle', default: true, help: 'On: 42, 3.5, true and null are written without quotes and get matching column types. Off: every column is text.' },
        { id: 'emptyAsNull', label: 'Empty cells become NULL', kind: 'toggle', default: true },
        { id: 'batch', label: 'Rows per INSERT', kind: 'number', default: 1, min: 1, max: 1000, step: 1, help: '1 writes a separate statement for each row. A higher number groups rows, which loads faster.' },
      ],
      run: async ({ input, opt }) => {
        const d = opt.dialect as Dialect;
        const data = await parseDelimited(need(input.src), { header: !!opt.header, delimiter: opt.delimiter, types: !!opt.types, emptyAsNull: !!opt.emptyAsNull });
        const name = String(opt.table || '').trim() || 'my_table';
        const parts = [opt.create ? createTable(name, data.columns, data.rows, d) : '', insertStatements(name, data.columns, data.rows, d, Number(opt.batch) || 1)];
        return { kind: 'code', language: 'sql', filename: `${name}.sql`, value: `${parts.filter(Boolean).join('\n\n')}\n` };
      } },
  ],
});

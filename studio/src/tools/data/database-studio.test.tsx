import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import { findEntry } from '~/core/registry';
import { currentScreenState, resetScreenStates, seedScreenState } from '~/state/screenState';
import {
  checkStatements, destructive, guessTable, isRead, loadConnections, newConnection, normalizeConnection, saveConnections, splitStatements, toInserts,
  type ResultSet,
} from './_dbModel';

vi.setConfig({ testTimeout: 30000 });

// Monaco is not run in jsdom: the editor is a plain text box here.
vi.mock('@monaco-editor/react', () => ({ default: () => null }));
vi.mock('~/workbench/monaco', () => ({}));
vi.mock('./_DbEditor', () => ({
  default: ({ value, onChange, handle }: { value: string; onChange: (v: string) => void; handle: (h: unknown) => void }) => {
    handle({ selection: () => (globalThis as { __dbSelection?: string }).__dbSelection ?? '', focus() {} });
    return <textarea aria-label="Query" value={value} onChange={(e) => onChange(e.target.value)} />;
  },
}));
const util = vi.hoisted(() => ({ download: vi.fn(), copied: [] as string[] }));
vi.mock('~/lib/util', async (orig) => ({
  ...(await orig<typeof import('~/lib/util')>()),
  download: util.download,
  downloadText: (text: string, name: string) => util.download(new Blob([text]), name),
  copyText: async (t: string) => { util.copied.push(t); },
}));

// ------------------------------------------------------------------------------------------ the model

describe('database studio sql text', () => {
  it('splits statements outside quotes, comments and dollar quotes', () => {
    expect(splitStatements("select 1; select 'a;b'; -- c;\nselect $$x;y$$; /* ; */ select 2")).toEqual(["select 1", "select 'a;b'", '-- c;\nselect $$x;y$$', '/* ; */ select 2']);
    expect(splitStatements('select 1 # a;b\n; select 2', true)).toEqual(['select 1 # a;b', 'select 2']);
    expect(splitStatements(' ; -- only a comment\n;')).toEqual([]);
  });

  it('tells reads from writes as the engine does', () => {
    for (const s of ['SELECT 1', 'with x as (select 1) select * from x', 'EXPLAIN SELECT 1', 'show tables', 'PRAGMA table_info(t)', 'EXPLAIN ANALYZE SELECT 1']) expect(isRead(s), s).toBe(true);
    for (const s of ['insert into t values (1)', 'with x as (select 1) delete from t', 'EXPLAIN ANALYZE DELETE FROM t', 'pragma journal_mode = wal', 'select * into t2 from t', 'drop table t']) expect(isRead(s), s).toBe(false);
  });

  it('finds destructive statements', () => {
    expect(destructive('DROP TABLE users')).toMatch(/DROP TABLE/);
    expect(destructive('truncate t')).toMatch(/every row/);
    expect(destructive('delete from t')).toMatch(/without WHERE/);
    expect(destructive('delete from t where id = 1')).toBeNull();
    expect(destructive("update t set a = (select max(x) from y where z)")).toMatch(/without WHERE/);
    expect(destructive('alter table t drop column c')).toMatch(/ALTER/);
    expect(destructive('select 1')).toBeNull();
    expect(checkStatements('redis', 'GET a\nFLUSHALL\n# note').confirm).toHaveLength(1);
    expect(checkStatements('redis', 'GET a\nSET a 1').writes).toEqual(['SET a 1']);
    const m = checkStatements('mongodb', '// all users\ndb.users.find({})\ndb.users.deleteMany({})');
    expect(m.statements).toHaveLength(2);
    expect(m.writes).toEqual(['db.users.deleteMany({})']);
    expect(m.confirm[0].reason).toMatch(/every document/);
  });

  it('writes INSERT statements with typed values', () => {
    const r: ResultSet = { kind: 'rows', columns: [{ name: 'id', type: 'int' }, { name: 'name', type: 'text' }, { name: 'meta', type: 'json' }], rows: [[1, "O'Brien", null], [2, 'x', { a: 1 }]], rowCount: 2, truncated: false, affected: null, statement: 'select * from public.users', ms: 1, notice: '' };
    expect(guessTable(r.statement)).toBe('public.users');
    expect(toInserts(r, 'public.users', 'postgres')).toBe(`INSERT INTO "public"."users" ("id", "name", "meta") VALUES (1, 'O''Brien', NULL);\nINSERT INTO "public"."users" ("id", "name", "meta") VALUES (2, 'x', '{"a":1}');`);
    expect(toInserts(r, 'users', 'mysql', [r.rows[0]])).toMatch(/^INSERT INTO `users` \(`id`/);
  });

  it('never stores a secret with the connections, and reads old entries safely', () => {
    saveConnections([{ ...newConnection('postgres', { id: 'c1', name: 'pg' }), password: 'hunter2' } as never]);
    expect(localStorage.getItem('devvy:database-studio:connections')).not.toContain('hunter2');
    expect(loadConnections()[0]).toMatchObject({ id: 'c1', name: 'pg', kind: 'postgres', port: 5432 });
    expect(normalizeConnection({ id: 'x', kind: 'oracle' })).toBeNull();
    expect(normalizeConnection({ id: 'x', kind: 'redis', ssh: { auth: 'bogus' }, tls: { mode: 'weird' } })).toMatchObject({ ssh: { auth: 'agent' }, tls: { mode: 'off' }, database: '0' });
    localStorage.clear();
  });
});

// ------------------------------------------------------------------------------------------ the screen, against a fake engine

interface Call { method: string; path: string; body: Record<string, any> }

function fakeEngine(over: (c: Call) => unknown = () => undefined) {
  const calls: Call[] = [];
  const rows = Array.from({ length: 150 }, (_, i) => [i + 1, `user${i + 1}`, i % 2 ? null : 'x@example.com']);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const c: Call = { method: init.method ?? 'GET', path: String(url).replace(/^.*\/api\/studio/, ''), body: init.body ? JSON.parse(String(init.body)) : {} };
    calls.push(c);
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
    const custom = over(c);
    if (custom instanceof Response || custom instanceof Promise) return custom as Response;
    if (custom !== undefined) return json(custom);
    if (c.path === '/db/providers') return json({ available: { postgres: true, mysql: true, sqlite: true, duckdb: 'addon', clickhouse: true, mongodb: true, redis: true } });
    if (c.path.startsWith('/db/secrets/')) return json({ has: { password: c.method === 'PUT' }, kind: 'keyring', persistent: true });
    if (c.path === '/db/test') return json({ ok: true, version: 'PostgreSQL 17.2', ms: 12, tunnel: false });
    if (c.path === '/db/close') return json({ closed: 1 });
    if (c.path === '/db/tree') {
      const p = c.body.path.join('/');
      if (p === '') return json({ nodes: [{ name: 'shop', kind: 'database', detail: 'connected', leaf: false }] });
      if (p === 'shop') return json({ nodes: [{ name: 'public', kind: 'schema', detail: '', leaf: false }] });
      if (p === 'shop/public') return json({ nodes: [{ name: 'users', kind: 'table', detail: '', leaf: false }] });
      return json({ nodes: [{ name: 'id', kind: 'column', detail: 'integer', leaf: true, pk: true }, { name: 'name', kind: 'column', detail: 'text', leaf: true }] });
    }
    if (c.path === '/db/query') {
      return json({ ms: 4, results: [{ kind: 'rows', columns: [{ name: 'id', type: 'int4' }, { name: 'name', type: 'text' }, { name: 'email', type: 'text' }], rows, rowCount: rows.length, truncated: false, affected: null, statement: c.body.sql, ms: 3, notice: '' }] });
    }
    return json({ detail: 'not found' }, 404);
  }));
  return calls;
}

const setValue = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const tick = (ms = 15) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const buttons = (el: ParentNode, text: string) => [...el.querySelectorAll('button')].filter((b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text);
const button = (el: ParentNode, text: string) => { const b = buttons(el, text)[0]; if (!b) throw new Error(`no button "${text}"`); return b; };
const click = async (b: Element) => { await act(async () => { (b as HTMLElement).click(); }); await tick(); };
const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement;

describe('database studio screen', () => {
  let root: Root | null = null, host: HTMLDivElement;
  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  });
  beforeEach(() => { util.download.mockReset(); util.copied.length = 0; resetScreenStates(); });
  afterEach(async () => { await act(async () => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; vi.unstubAllGlobals(); localStorage.clear(); });

  async function mount(tabId = 't1') {
    const View = (await findEntry('database-studio')!.tool.view!()).default as ComponentType<ToolViewProps>;
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><View tabId={tabId} fullscreen={false} /></Tooltip.Provider>); });
    await tick(30);
    return host;
  }
  const typeQuery = async (el: HTMLElement, sql: string) => { await act(async () => { setValue(el.querySelector('textarea[aria-label="Query"]')!, sql); }); };

  it('connects, browses the schema, runs a query and exports the results', async () => {
    const calls = fakeEngine();
    const el = await mount();
    expect(el.textContent).toContain('No connections yet');

    // New connection: the password goes to the keychain, never into the connection or the app's storage.
    await click(button(el, 'New connection'));
    const d = dialog();
    setValue(d.querySelector('input[aria-label="Name"]')!, 'Shop');
    await act(async () => { setValue(d.querySelector('input[aria-label="Server"]')!, 'db.internal'); setValue(d.querySelector('input[aria-label="Password"]')!, 's3cret'); });
    await click(button(d, 'Test connection'));
    const test = calls.find((c) => c.path === '/db/test')!;
    expect(test.body.secrets).toEqual({ password: 's3cret' });
    expect(JSON.stringify(test.body.connection)).not.toContain('s3cret');
    expect(d.querySelector('[data-testid="db-test-result"]')?.textContent).toContain('PostgreSQL 17.2');
    await click(button(d, 'Save'));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body).toEqual({ put: { password: 's3cret' }, delete: [] });
    expect(localStorage.getItem('devvy:database-studio:connections')).toContain('db.internal');
    expect(localStorage.getItem('devvy:database-studio:connections')).not.toContain('s3cret');
    expect(el.textContent).toContain('Shop');

    // Browse: databases, schemas, tables, columns are read one level at a time.
    await click(el.querySelector('[aria-label="Connection Shop"] button')!);
    await click(el.querySelector('[aria-label="database shop"] button')!);
    await click(el.querySelector('[aria-label="schema public"] button')!);
    await click(el.querySelector('[aria-label="table users"] button')!);
    expect(calls.filter((c) => c.path === '/db/tree').map((c) => c.body.path)).toEqual([[], ['shop'], ['shop', 'public'], ['shop', 'public', 'users']]);
    expect(el.querySelector('[aria-label="column id"]')).not.toBeNull();
    expect(calls.filter((c) => c.path === '/db/tree').every((c) => c.body.sessionId === calls.find((x) => x.path === '/db/tree')!.body.sessionId)).toBe(true);

    // Open the table: a new tab with a query, run on its own connection.
    await click(button(el, 'Show users'));
    expect((el.querySelector('textarea[aria-label="Query"]') as HTMLTextAreaElement).value).toBe('SELECT * FROM "public"."users" LIMIT 100;');
    await click(button(el, 'Run'));
    const q = calls.find((c) => c.path === '/db/query')!;
    expect(q.body).toMatchObject({ sql: 'SELECT * FROM "public"."users" LIMIT 100;', limit: 1000, timeout: 60, confirmed: false });
    expect(q.body.sessionId).not.toBe(calls.find((c) => c.path === '/db/tree')!.body.sessionId);
    expect(el.querySelector('[data-testid="db-rowcount"]')?.textContent).toBe('150 rows');
    expect(el.textContent).toContain('Rows 1–100 of 150');
    expect(el.querySelectorAll('table[aria-label="Result rows"] tbody tr')).toHaveLength(100);
    await click(button(el, 'Next page'));
    expect(el.querySelectorAll('table[aria-label="Result rows"] tbody tr')).toHaveLength(50);
    expect(el.querySelector('table[aria-label="Result rows"] tbody td')?.textContent).toBe('101');

    // Sort by id, descending (second click), then copy a cell and export.
    const idHead = el.querySelector('table[aria-label="Result rows"] thead th:nth-child(2) button')!;
    await click(idHead); await click(idHead);
    await click(button(el, 'First page'));
    expect(el.querySelector('table[aria-label="Result rows"] tbody td:nth-child(2)')?.textContent).toBe('150');
    await click(el.querySelector('table[aria-label="Result rows"] tbody td:nth-child(3)')!);
    await click(button(el, 'Copy cell'));
    expect(util.copied.pop()).toBe('user150');
    await click(button(el, 'Copy row as INSERT'));
    expect(util.copied.pop()).toBe(`INSERT INTO "public"."users" ("id", "name", "email") VALUES (150, 'user150', NULL);`);
    await click(button(el, 'Export'));
    await click(button(el, 'CSV file'));
    expect(util.download).toHaveBeenCalledTimes(1);
    const [blob, name] = util.download.mock.calls[0] as [Blob, string];
    expect(name).toBe('users.csv');
    const csv = await blob.text();
    expect(csv.split(/\r?\n/)[0]).toBe('id,name,email');
    expect(csv.split(/\r?\n/)[1]).toBe('150,user150,');
    await click(button(el, 'Export'));
    await click(button(el, 'JSON file'));
    const json = JSON.parse(await (util.download.mock.calls[1][0] as Blob).text());
    expect(json[0]).toEqual({ id: 150, name: 'user150', email: null });
    expect(util.download.mock.calls[1][1]).toBe('users.json');

    // History, and a saved tab keeps the query and connection but no secret.
    await click(button(el, 'History'));
    expect(el.textContent).toContain('SELECT * FROM "public"."users" LIMIT 100;');
    const state = currentScreenState('t1') as { tabs: { connectionId: string; sql: string }[] };
    expect(state.tabs[1]).toMatchObject({ sql: 'SELECT * FROM "public"."users" LIMIT 100;', connectionId: loadConnections()[0].id });
    expect(JSON.stringify(state)).not.toContain('s3cret');

    // Leaving the screen closes the connections it opened.
    const before = calls.filter((c) => c.path === '/db/close').length;
    await act(async () => root!.unmount()); root = null;
    const closed = calls.filter((c) => c.path === '/db/close').slice(before).map((c) => c.body.sessionId);
    expect(closed).toEqual(expect.arrayContaining([q.body.sessionId, calls.find((c) => c.path === '/db/tree')!.body.sessionId]));
  });

  it('refuses writes on a read-only connection before reaching the engine', async () => {
    saveConnections([newConnection('postgres', { id: 'ro', name: 'Prod (read-only)', readOnly: true })]);
    const calls = fakeEngine();
    const el = await mount();
    expect(el.textContent).toContain('read-only');
    await typeQuery(el, 'SELECT 1; UPDATE users SET name = 1 WHERE id = 2');
    await click(button(el, 'Run'));
    expect(calls.some((c) => c.path === '/db/query')).toBe(false);
    expect(el.querySelector('[role="alert"]')?.textContent).toMatch(/read-only.*Refused: UPDATE users/);
    // Reads go through; the engine's own refusal (403) is shown the same way.
    await typeQuery(el, 'SELECT 1');
    await click(button(el, 'Run'));
    expect(calls.filter((c) => c.path === '/db/query')).toHaveLength(1);
    fakeEngine((c) => (c.path === '/db/query' ? new Response(JSON.stringify({ detail: 'This connection is read-only, so only queries that read are run. Refused: CALL x()' }), { status: 403 }) : undefined));
    await typeQuery(el, 'SELECT x()');
    await click(button(el, 'Run'));
    expect(el.querySelector('[role="alert"]')?.textContent).toMatch(/Not allowed.*Refused: CALL x\(\)/);
  });

  it('asks before destructive statements, and only runs them once confirmed', async () => {
    saveConnections([newConnection('mysql', { id: 'm1', name: 'Local MySQL' })]);
    const calls = fakeEngine((c) => (c.path === '/db/query' && /purge/.test(c.body.sql) && !c.body.confirmed
      ? { needsConfirm: [{ statement: 'CALL purge()', reason: 'The engine thinks this removes data' }] } : undefined));
    const el = await mount();
    await typeQuery(el, 'DROP TABLE orders');
    await act(async () => { button(el, 'Run').click(); });
    await tick();
    expect(dialog().textContent).toContain('DROP TABLE removes it and everything in it');
    await click(button(dialog(), 'Cancel'));
    await tick();
    expect(calls.some((c) => c.path === '/db/query')).toBe(false);

    await act(async () => { button(el, 'Run').click(); });
    await tick();
    await click(button(dialog(), 'Run anyway'));
    await tick();
    expect(calls.filter((c) => c.path === '/db/query').map((c) => c.body.confirmed)).toEqual([true]);

    // The engine has the last word: a statement it wants confirmed is asked about and sent again.
    await typeQuery(el, 'CALL purge()');
    await act(async () => { button(el, 'Run').click(); });
    await tick(30);
    expect(dialog().textContent).toContain('The engine thinks this removes data');
    await click(button(dialog(), 'Run anyway'));
    await tick(30);
    expect(calls.filter((c) => c.path === '/db/query').slice(1).map((c) => c.body.confirmed)).toEqual([false, true]);
  });

  it('shows errors plainly, cancels, and offers the DuckDB download when it is missing', async () => {
    saveConnections([newConnection('duckdb', { id: 'dk', name: 'Files', files: ['/data/sales.csv'] })]);
    let addon = { name: 'duckdb', title: 'DuckDB', version: '2.0.1', licence: 'MIT', purpose: '', state: 'not-installed', size: 24_944_619, platform: 'linux-x86_64', done: 0, total: 24_944_619, error: '' };
    let release: () => void = () => {};
    const calls = fakeEngine((c) => {
      if (c.path === '/db/tree' && addon.state !== 'installed') return new Response(JSON.stringify({ detail: 'DuckDB is downloaded the first time it is used (about 25 MB).' }), { status: 424 });
      if (c.path === '/addons/duckdb/install') { addon = { ...addon, state: 'downloading', done: 12_000_000 }; return addon; }
      if (c.path === '/addons/duckdb') { if (addon.state === 'downloading') addon = { ...addon, state: 'installed' }; return addon; }
      if (c.path === '/db/cancel') { release(); return { ok: true }; }
      if (c.path === '/db/query' && /sleep/.test(c.body.sql)) {
        return new Promise((r) => { release = () => r(new Response(JSON.stringify({ ms: 900, results: [], error: { message: 'The query was cancelled.', statement: c.body.sql, index: 0, status: 499 } }))); });
      }
      if (c.path === '/db/query') return { ms: 2, results: [{ kind: 'status', columns: [], rows: [], rowCount: 0, truncated: false, affected: 3, statement: 'insert', ms: 1, notice: '' }], error: { message: 'Binder Error: Referenced column "nope" not found', statement: 'select nope from sales', index: 1, status: 400 } };
      return undefined;
    });
    const el = await mount();
    await click(el.querySelector('[aria-label="Connection Files"] button')!);
    expect(el.textContent).toContain('DuckDB is downloaded the first time it is used (23.8 MB)');
    await click(button(el, 'Download'));
    expect(calls.some((c) => c.path === '/addons/duckdb/install' && c.method === 'POST')).toBe(true);
    await tick(700);
    expect(el.querySelector('[role="status"]')).toBeNull();
    expect(calls.filter((c) => c.path === '/db/tree')).toHaveLength(2);

    // A failing second statement: the first result stays, the error is shown with its statement.
    await typeQuery(el, "insert into t values (1),(2),(3); select nope from sales");
    await click(button(el, 'Run'));
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Statement 2 failed');
    expect(el.textContent).toContain('Binder Error: Referenced column "nope" not found');
    await click([...el.querySelectorAll('[aria-label="Result sets"] [role="tab"]')].find((t) => t.textContent?.startsWith('Result 1'))!);
    expect(el.textContent).toContain('3 rows affected');

    // Cancel reaches the engine with the running query's id.
    await typeQuery(el, 'select sleep(100)');
    await act(async () => { button(el, 'Run').click(); });
    await tick();
    const running = calls.filter((c) => c.path === '/db/query').pop()!;
    await click(button(el, 'Cancel'));
    await tick();
    expect(calls.find((c) => c.path === '/db/cancel')?.body).toEqual({ queryId: running.body.queryId });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Cancelled');
  });

  it('starts from a saved collection item', async () => {
    saveConnections([newConnection('sqlite', { id: 's1', name: 'Local file', file: '/tmp/a.db' })]);
    fakeEngine();
    seedScreenState('t9', { tabs: [{ title: 'Report', connectionId: 's1', sql: 'select 42', limit: 5000, timeout: 300 }, { title: 'Elsewhere', connectionId: 'gone', sql: 'select 1' }], active: 0 });
    const el = await mount('t9');
    expect((el.querySelector('textarea[aria-label="Query"]') as HTMLTextAreaElement).value).toBe('select 42');
    expect([...el.querySelectorAll('[aria-label="Query tabs"] [role="tab"]')].map((t) => t.textContent)).toEqual(['Report', 'Elsewhere']);
    await click([...el.querySelectorAll('[aria-label="Query tabs"] [role="tab"]')][1]);
    expect(el.textContent).toContain('Connection not on this device');
  });
});

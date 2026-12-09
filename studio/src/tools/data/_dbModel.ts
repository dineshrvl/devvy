/**
 * Database Studio's data on the app side: saved connections (without secrets), query history and
 * saved queries, the SQL checks the engine also makes (backend/studio/dbstudio/sqltext.py), and
 * helpers for results (rows as a Table for the CSV Studio grid helpers, "Copy as INSERT").
 *
 * Connections, history and saved queries are kept under devvy: keys, so they are saved with the rest
 * of the app's data (platform/persist.ts) and shared by the desktop app and VS Code. Passwords never
 * are: they go to the system keychain through the engine (PUT /api/studio/db/secrets/<id>).
 */
import type { Table } from './_csv';
import { sqlIdent } from './_grid';

export type DbKind = 'postgres' | 'mysql' | 'sqlite' | 'duckdb' | 'clickhouse' | 'mongodb' | 'redis';
export type TlsMode = 'off' | 'require' | 'verify';

export interface SshSettings { enabled: boolean; host: string; port: number; user: string; auth: 'password' | 'key' | 'keyfile' | 'agent'; keyFile: string; knownHosts: 'accept-new' | 'strict' }

export interface DbConnection {
  id: string;
  name: string;
  kind: DbKind;
  folder: string;
  host: string;
  port: number;
  user: string;
  database: string;
  /** SQLite / DuckDB database file. */
  file: string;
  /** DuckDB: CSV, JSON, Parquet and Excel files to query (each becomes a view). */
  files: string[];
  /** MongoDB: a connection string without the password. */
  uri: string;
  authSource: string;
  keyPattern: string;
  readOnly: boolean;
  tls: { mode: TlsMode; caFile: string };
  ssh: SshSettings;
  /** Close the connection after this many idle minutes. */
  idleMinutes: number;
  color: string;
}

export interface KindInfo { label: string; port: number; icon: string; network: boolean; language: 'sql' | 'json' | 'plaintext'; sample: string; tls: boolean; userDefault: string }

export const KINDS: Record<DbKind, KindInfo> = {
  postgres: { label: 'PostgreSQL', port: 5432, icon: 'Database', network: true, language: 'sql', tls: true, userDefault: 'postgres', sample: 'SELECT now();' },
  mysql: { label: 'MySQL / MariaDB', port: 3306, icon: 'Database', network: true, language: 'sql', tls: true, userDefault: 'root', sample: 'SELECT NOW();' },
  clickhouse: { label: 'ClickHouse', port: 8123, icon: 'Database', network: true, language: 'sql', tls: true, userDefault: 'default', sample: 'SELECT version();' },
  sqlite: { label: 'SQLite file', port: 0, icon: 'FileBox', network: false, language: 'sql', tls: false, userDefault: '', sample: "SELECT name FROM sqlite_master WHERE type = 'table';" },
  duckdb: { label: 'DuckDB / query files', port: 0, icon: 'Sheet', network: false, language: 'sql', tls: false, userDefault: '', sample: 'SELECT 42 AS answer;' },
  mongodb: { label: 'MongoDB', port: 27017, icon: 'Leaf', network: true, language: 'json', tls: true, userDefault: '', sample: 'db.getCollectionNames()' },
  redis: { label: 'Redis', port: 6379, icon: 'Zap', network: true, language: 'plaintext', tls: true, userDefault: '', sample: 'INFO server' },
};
export const KIND_ORDER: DbKind[] = ['postgres', 'mysql', 'clickhouse', 'sqlite', 'duckdb', 'mongodb', 'redis'];

export const SECRET_FIELDS = ['password', 'sshPassword', 'sshPrivateKey', 'sshPassphrase'] as const;
export type SecretField = typeof SECRET_FIELDS[number];
export type Secrets = Partial<Record<SecretField, string>>;

export const DEFAULT_LIMIT = 1000;
export const MAX_LIMIT = 100_000;
export const DEFAULT_TIMEOUT = 60;

const rid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
export const newId = () => rid('db');

export function newConnection(kind: DbKind = 'postgres', patch: Partial<DbConnection> = {}): DbConnection {
  return {
    id: newId(), name: `New ${KINDS[kind].label.split(' ')[0]} connection`, kind, folder: '', host: KINDS[kind].network ? 'localhost' : '',
    port: KINDS[kind].port, user: KINDS[kind].userDefault, database: kind === 'redis' ? '0' : '', file: '', files: [], uri: '', authSource: '',
    keyPattern: '*', readOnly: false, tls: { mode: 'off', caFile: '' },
    ssh: { enabled: false, host: '', port: 22, user: '', auth: 'agent', keyFile: '', knownHosts: 'accept-new' },
    idleMinutes: 15, color: '', ...patch,
  };
}

/** A saved connection read back, checked field by field (it may come from an older version). */
export function normalizeConnection(raw: unknown): DbConnection | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !(r.kind as string in KINDS)) return null;
  const base = newConnection(r.kind as DbKind, { id: r.id });
  const str = (k: keyof DbConnection) => (typeof r[k] === 'string' ? r[k] as string : base[k] as string);
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const tls = (r.tls ?? {}) as Record<string, unknown>;
  const ssh = (r.ssh ?? {}) as Record<string, unknown>;
  return {
    ...base, name: str('name'), folder: str('folder'), host: str('host'), port: num(r.port, base.port), user: str('user'), database: str('database'),
    file: str('file'), files: Array.isArray(r.files) ? r.files.filter((f): f is string => typeof f === 'string') : [], uri: str('uri'),
    authSource: str('authSource'), keyPattern: str('keyPattern') || '*', readOnly: r.readOnly === true, color: str('color'),
    idleMinutes: num(r.idleMinutes, 15),
    tls: { mode: (['off', 'require', 'verify'] as const).includes(tls.mode as TlsMode) ? tls.mode as TlsMode : 'off', caFile: typeof tls.caFile === 'string' ? tls.caFile : '' },
    ssh: {
      ...base.ssh, enabled: ssh.enabled === true, host: typeof ssh.host === 'string' ? ssh.host : '', port: num(ssh.port, 22), user: typeof ssh.user === 'string' ? ssh.user : '',
      auth: (['password', 'key', 'keyfile', 'agent'] as const).includes(ssh.auth as SshSettings['auth']) ? ssh.auth as SshSettings['auth'] : 'agent',
      keyFile: typeof ssh.keyFile === 'string' ? ssh.keyFile : '', knownHosts: ssh.knownHosts === 'strict' ? 'strict' : 'accept-new',
    },
  };
}

/** What a connection needs before it can be used, as plain messages. */
export function connectionProblems(c: DbConnection): string[] {
  const out: string[] = [];
  if (!c.name.trim()) out.push('Give the connection a name.');
  if (c.kind === 'sqlite' && !c.file.trim()) out.push('Choose the SQLite database file.');
  if (KINDS[c.kind].network && !c.host.trim() && !(c.kind === 'mongodb' && c.uri.trim())) out.push('Enter the server (host).');
  if (KINDS[c.kind].network && (!Number.isInteger(c.port) || c.port < 1 || c.port > 65535)) out.push('The port is a number from 1 to 65535.');
  if (c.kind === 'mongodb' && /:\/\/[^/@]*:[^/@]*@/.test(c.uri)) out.push('Remove the password from the connection string and put it in the Password field.');
  if (c.kind === 'redis' && !/^\d{1,3}$/.test(c.database.trim() || '0')) out.push('The Redis database is a number, such as 0.');
  if (c.ssh.enabled && !c.ssh.host.trim()) out.push('Enter the SSH server for the tunnel, or turn the tunnel off.');
  return out;
}

/** The connection as the engine gets it: everything but secrets and the app's own fields. */
export function engineConnection(c: DbConnection): Record<string, unknown> {
  const { color: _c, ...rest } = c;
  return rest;
}

export function describeConnection(c: DbConnection): string {
  if (c.kind === 'sqlite') return c.file.split(/[\\/]/).pop() || 'no file';
  if (c.kind === 'duckdb') return c.file ? c.file.split(/[\\/]/).pop()! : c.files.length ? `${c.files.length} file${c.files.length === 1 ? '' : 's'}` : 'in memory';
  if (c.kind === 'mongodb' && c.uri) return c.uri.replace(/^mongodb(\+srv)?:\/\//, '').split('/')[0];
  return `${c.user ? `${c.user}@` : ''}${c.host}:${c.port}${c.database ? `/${c.database}` : ''}`;
}

// ---------------------------------------------------------------------------------------- storage

const KEY_CONNS = 'devvy:database-studio:connections';
const KEY_HISTORY = 'devvy:database-studio:history';
const KEY_SAVED = 'devvy:database-studio:saved';
export const HISTORY_MAX = 200;

const read = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };

export function loadConnections(): DbConnection[] {
  const v = read(KEY_CONNS);
  return Array.isArray(v) ? v.map(normalizeConnection).filter((c): c is DbConnection => !!c) : [];
}
export function saveConnections(list: DbConnection[]) {
  // Never a secret here, whatever a caller passes (the fields are dropped).
  write(KEY_CONNS, list.map((c) => { const o: Record<string, unknown> = { ...c }; for (const f of SECRET_FIELDS) delete o[f]; return o; }));
}

export interface HistoryEntry { id: string; connectionId: string; sql: string; at: number; ms: number; rows: number; ok: boolean; error?: string }
export function loadHistory(): HistoryEntry[] {
  const v = read(KEY_HISTORY);
  return Array.isArray(v) ? v.filter((h) => h && typeof h.sql === 'string') : [];
}
export function addHistory(e: Omit<HistoryEntry, 'id'>): HistoryEntry[] {
  const list = [{ ...e, id: rid('h') }, ...loadHistory().filter((h) => !(h.sql === e.sql && h.connectionId === e.connectionId))].slice(0, HISTORY_MAX);
  write(KEY_HISTORY, list);
  return list;
}
export function clearHistory() { write(KEY_HISTORY, []); }

export interface SavedQuery { id: string; name: string; connectionId: string; sql: string; at: number }
export function loadSaved(): SavedQuery[] {
  const v = read(KEY_SAVED);
  return Array.isArray(v) ? v.filter((q) => q && typeof q.sql === 'string' && typeof q.name === 'string') : [];
}
export function saveSaved(list: SavedQuery[]) { write(KEY_SAVED, list); }
export const newSaved = (name: string, connectionId: string, sql: string): SavedQuery => ({ id: rid('sq'), name, connectionId, sql, at: Date.now() });

// ---------------------------------------------------------------------------------------- SQL text (as sqltext.py)

const DOLLAR = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/;

/** Split a script into statements at top-level semicolons (quotes, comments and $$ quotes respected). */
export function splitStatements(sql: string, hashComments = false): string[] {
  const out: string[] = [];
  let i = 0, start = 0;
  const n = sql.length;
  const push = (end: number) => { const s = sql.slice(start, end).trim(); if (s && stripComments(s, hashComments).trim()) out.push(s); };
  while (i < n) {
    const c = sql[i], nx = sql[i + 1];
    if ((c === '-' && nx === '-') || (hashComments && c === '#')) { const j = sql.indexOf('\n', i); i = j < 0 ? n : j + 1; continue; }
    if (c === '/' && nx === '*') { const j = sql.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; continue; }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === '\\' && c !== '`') { j += 2; continue; }
        if (sql[j] === c) { if (sql[j + 1] === c) { j += 2; continue; } break; }
        j++;
      }
      i = j + 1; continue;
    }
    if (c === '$' && (i === 0 || !/[A-Za-z0-9_]/.test(sql[i - 1]))) {
      const m = DOLLAR.exec(sql.slice(i));
      if (m) { const j = sql.indexOf(m[0], i + m[0].length); i = j < 0 ? n : j + m[0].length; continue; }
    }
    if (c === ';') { push(i); start = i + 1; }
    i++;
  }
  push(n);
  return out;
}

export function stripComments(sql: string, hashComments = false): string {
  let out = '', i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i], nx = sql[i + 1];
    if ((c === '-' && nx === '-') || (hashComments && c === '#')) { const j = sql.indexOf('\n', i); i = j < 0 ? n : j + 1; out += ' '; continue; }
    if (c === '/' && nx === '*') { const j = sql.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; out += ' '; continue; }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n && sql[j] !== c) j += sql[j] === '\\' ? 2 : 1;
      out += sql.slice(i, j + 1); i = j + 1; continue;
    }
    out += c; i++;
  }
  return out;
}

function words(stmt: string, hash = false): [string, number][] {
  const t = stripComments(stmt, hash);
  const out: [string, number][] = [];
  let depth = 0, i = 0;
  while (i < t.length) {
    const c = t[i];
    if (c === "'" || c === '"' || c === '`') { let j = i + 1; while (j < t.length && t[j] !== c) j += t[j] === '\\' ? 2 : 1; i = j + 1; continue; }
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else { const m = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(t.slice(i)); if (m) { out.push([m[0].toLowerCase(), depth]); i += m[0].length; continue; } }
    i++;
  }
  return out;
}

const READS = new Set(['select', 'show', 'describe', 'desc', 'explain', 'values', 'table', 'pragma', 'exists', 'summarize']);
const VERBS = new Set(['select', 'insert', 'update', 'delete', 'merge', 'values', 'table', 'create', 'drop', 'alter', 'truncate', 'with']);

export function mainKeyword(stmt: string, hash = false): string {
  const w = words(stmt, hash);
  if (!w.length) return '';
  if (w[0][0] !== 'with') return w[0][0];
  const m = w.slice(1).find(([x, d]) => d === 0 && ['select', 'insert', 'update', 'delete', 'merge', 'values', 'table'].includes(x));
  return m ? m[0] : 'select';
}

export function isRead(stmt: string, hash = false): boolean {
  const kw = mainKeyword(stmt, hash);
  const w = words(stmt, hash);
  const top = w.filter(([, d]) => d === 0).map(([x]) => x);
  if (kw === 'explain') {
    if (w.slice(1, 8).some(([x]) => x === 'analyze' || x === 'analyse')) {
      const rest = top.slice(1).find((x) => VERBS.has(x)) ?? 'select';
      return ['select', 'values', 'table', 'with'].includes(rest);
    }
    return true;
  }
  if (kw === 'pragma') return !stripComments(stmt, hash).includes('=');
  if (kw === 'select' && top.includes('into') && !top.some((x) => x === 'outfile' || x === 'dumpfile')) return false;
  return READS.has(kw);
}

export function destructive(stmt: string, hash = false): string | null {
  const top = words(stmt, hash).filter(([, d]) => d === 0).map(([x]) => x);
  if (!top.length) return null;
  const kw = mainKeyword(stmt, hash);
  if (kw === 'drop') return `DROP ${(top[1] ?? '').toUpperCase()} removes it and everything in it`.replace(/ +removes/, ' removes');
  if (kw === 'truncate') return 'TRUNCATE removes every row';
  if (kw === 'delete' || kw === 'update') {
    const at = Math.max(0, top.indexOf(kw));
    if (!top.slice(at).includes('where')) return `${kw.toUpperCase()} without WHERE changes every row`;
  }
  if (kw === 'alter' && top.includes('drop')) return 'ALTER ... DROP removes part of the table';
  return null;
}

const REDIS_READ = new Set(['get', 'mget', 'strlen', 'getrange', 'exists', 'type', 'ttl', 'pttl', 'keys', 'scan', 'randomkey', 'dbsize', 'hget', 'hgetall', 'hkeys', 'hvals', 'hlen', 'hmget', 'hscan', 'hexists',
  'lrange', 'llen', 'lindex', 'smembers', 'scard', 'sismember', 'sscan', 'zrange', 'zrangebyscore', 'zrevrange', 'zcard', 'zscore', 'zrank', 'zscan', 'zcount', 'xrange', 'xrevrange', 'xlen', 'info', 'ping',
  'echo', 'time', 'memory', 'object', 'select', 'json.get', 'config']);
const MONGO_READ = /^\s*db\s*(\.\s*[\w$-]+|\[[^\]]+\]|\.getCollection\([^)]*\))?\s*\.\s*(find|findOne|aggregate|countDocuments|count|estimatedDocumentCount|distinct|getCollectionNames|stats|getIndexes)\s*\(/;

/** The statements of what is about to run, with the app's own read-only and confirmation checks. */
export function checkStatements(kind: DbKind, text: string): { statements: string[]; writes: string[]; confirm: { statement: string; reason: string }[] } {
  if (kind === 'redis') {
    const statements = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));
    const writes = statements.filter((s) => { const [cmd, sub] = s.toLowerCase().split(/\s+/); return !REDIS_READ.has(cmd) || (cmd === 'config' && sub !== 'get'); });
    const confirm = statements.flatMap((s) => {
      const cmd = s.split(/\s+/)[0].toLowerCase();
      const why = { flushdb: 'FLUSHDB deletes every key in this database', flushall: 'FLUSHALL deletes every key in every database', swapdb: 'SWAPDB swaps two whole databases', shutdown: 'SHUTDOWN stops the Redis server' }[cmd];
      return why ? [{ statement: s, reason: why }] : [];
    });
    return { statements, writes, confirm };
  }
  if (kind === 'mongodb') {
    const code = text.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    const statements = splitStatements(code).flatMap((p) => p.split(/\n(?=\s*(?:db\s*[.[]|\{))/)).map((s) => s.trim()).filter(Boolean);
    const writes = statements.filter((s) => !(s.startsWith('{') || MONGO_READ.test(s)) || /\$(out|merge)\b/.test(s));
    const confirm = statements.flatMap((s) => {
      if (/\.\s*drop\s*\(\s*\)/.test(s)) return [{ statement: s, reason: 'drop() removes the collection and all its documents' }];
      if (/\.\s*(deleteMany|updateMany)\s*\(\s*\{\s*\}/.test(s)) return [{ statement: s, reason: 'An empty filter changes every document' }];
      return [];
    });
    return { statements, writes, confirm };
  }
  const hash = kind === 'mysql';
  const statements = splitStatements(text, hash);
  return {
    statements,
    writes: statements.filter((s) => !isRead(s, hash)),
    confirm: statements.flatMap((s) => { const r = destructive(s, hash); return r ? [{ statement: s, reason: r }] : []; }),
  };
}

// ---------------------------------------------------------------------------------------- results

export interface ResultColumn { name: string; type: string }
export interface ResultSet { kind: 'rows' | 'status' | 'text'; columns: ResultColumn[]; rows: unknown[][]; rowCount: number; truncated: boolean; affected: number | null; statement: string; ms: number; notice: string }
export interface QueryError { message: string; statement: string; index: number; status: number; reconnected?: boolean }
export interface QueryAnswer { results: ResultSet[]; ms: number; error?: QueryError; notice?: string; needsConfirm?: { statement: string; reason: string }[] }

/** A cell as text: NULL stays empty in exports, objects become JSON. */
export const cellText = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
export const cellShown = (v: unknown): string => (v === null || v === undefined ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function asTable(r: ResultSet): Table {
  return { columns: r.columns.map((c) => c.name), rows: r.rows.map((row) => row.map(cellText)) };
}

/** A SQL literal for a value as the engine returned it (types kept: numbers bare, null as NULL). */
export function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return `'${s.replace(/'/g, "''")}'`;
}

/** INSERT statements for the given rows (all of them, or the ones picked). */
export function toInserts(r: ResultSet, table: string, kind: DbKind, rows: unknown[][] = r.rows): string {
  const dialect = kind === 'mysql' ? 'mysql' : 'standard';
  const name = table.split('.').map((p) => sqlIdent(p, dialect)).join('.');
  const cols = r.columns.map((c) => sqlIdent(c.name, dialect)).join(', ');
  return rows.map((row) => `INSERT INTO ${name} (${cols}) VALUES (${row.map(sqlLiteral).join(', ')});`).join('\n');
}

/** The table a simple SELECT reads from, for "Copy as INSERT" (else "my_table"). */
export function guessTable(statement: string): string {
  const m = /\bfrom\s+((?:[`"[]?[\w$]+[`"\]]?\.)?[`"[]?[\w$]+[`"\]]?)/i.exec(stripComments(statement));
  return m ? m[1].replace(/[`"[\]]/g, '') : 'my_table';
}

export function resultJson(r: ResultSet): string {
  return JSON.stringify(r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c.name, row[i] ?? null]))), null, 2);
}

// ---------------------------------------------------------------------------------------- schema (for the tree and autocomplete)

export interface TreeNode { name: string; kind: string; detail: string; leaf: boolean; pk?: boolean; fk?: string; notNull?: boolean }

/** Names to complete in the editor: tables (and their columns) from the parts of the tree that are loaded. */
export function completionWords(cache: Record<string, TreeNode[]>): { tables: string[]; columns: { table: string; name: string; type: string }[]; schemas: string[] } {
  const tables = new Set<string>(), schemas = new Set<string>();
  const columns: { table: string; name: string; type: string }[] = [];
  for (const [path, nodes] of Object.entries(cache)) {
    const parts = path ? path.split('\u0000') : [];
    for (const n of nodes) {
      if (n.kind === 'table' || n.kind === 'view' || n.kind === 'collection') tables.add(n.name);
      if (n.kind === 'schema' || n.kind === 'database') schemas.add(n.name);
      if (n.kind === 'column') columns.push({ table: parts[parts.length - 1] ?? '', name: n.name, type: n.detail });
    }
  }
  return { tables: [...tables], columns, schemas: [...schemas] };
}

export const pathKey = (connId: string, path: string[]) => [connId, ...path].join('\u0000');

export const SQL_KEYWORDS = ['SELECT', 'FROM', 'WHERE', 'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT', 'OFFSET', 'JOIN', 'LEFT JOIN', 'INNER JOIN', 'ON', 'AS', 'AND', 'OR', 'NOT',
  'IN', 'IS NULL', 'IS NOT NULL', 'LIKE', 'BETWEEN', 'DISTINCT', 'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'CREATE TABLE',
  'WITH', 'UNION ALL', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'EXPLAIN', 'DESC', 'ASC'];

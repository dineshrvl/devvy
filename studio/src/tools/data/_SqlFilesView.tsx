/**
 * SQL on Files: drop CSV, TSV, JSON, JSON Lines, Parquet or Excel files, each becomes a table named
 * after it, and query them together with DuckDB SQL. The editor and the results grid are Database
 * Studio's (_DbEditor.tsx, _DbResults.tsx), so autocomplete, paging, sorting, copy and export work the
 * same. DuckDB runs on the engine (an add-on downloaded once) or in the browser (Pyodide's DuckDB,
 * downloaded once from this site). Excel sheets are read by the page and handed to DuckDB as CSV.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { chooseAgain, fitText, seedOver, strings } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon, IconButton, Select } from '~/components/ui';
import { cn, copyText } from '~/lib/util';
import { hostFileToFile, useLaunchFile } from '~/platform/host';
import { PaneHead } from '~/workbench/Workbench';
import { toCsv } from './_csv';
import type { EditorHandle } from './_DbEditor';
import { readTableFile } from './_join';
import { AnswerView, DownloadPrompt } from './_PyBits';
import { chooseRuntime, NO_RUNTIME, RuntimeError, type Offer, type PyAnswer, type PyRuntime } from './_pyRuntime';
import { DATA_ACCEPT, formatOf } from './_tableFile';
import { SAMPLE_CSV } from './_dfCode';

const DbEditor = lazy(() => import('./_DbEditor'));

export interface SqlTable { table: string; file: string; stored: string; size: number; columns: { name: string; type: string }[] }

/** A table name from a file name, as Database Studio's DuckDB connection names its views. */
export function tableName(file: string, taken: string[]): string {
  let base = file.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'file';
  if (/^\d/.test(base)) base = `t_${base}`;
  let name = base, i = 2;
  while (taken.includes(name)) name = `${base}_${i++}`;
  return name;
}

const KEY = 'devvy:sql-on-files:query';

export default function SqlFilesView({ tabId }: ToolViewProps) {
  // Saved: the SQL, the row limit and the names of the files loaded (files are chosen again).
  const [seed] = useState(() => { const st = screenStart(tabId); return st ? seedOver({ sql: '', rows: '1000', files: [] as string[] }, st, { files: strings }) : undefined; });
  const [rt, setRt] = useState<PyRuntime | null | undefined>(undefined);
  const [tables, setTables] = useState<SqlTable[]>([]);
  const [sql, setSql] = useState(() => { if (seed) return seed.sql; try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } });
  const [answer, setAnswer] = useState<PyAnswer | null>(null);
  const [running, setRunning] = useState(false);
  const [offer, setOffer] = useState<{ offer: Offer; then: () => void } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [rows, setRows] = useState(seed?.rows ?? '1000');
  const [note, setNote] = useState(seed?.files.length ? chooseAgain(seed.files.join(', ')) : '');
  useScreenState(tabId, { sql: fitText(sql), rows, files: tables.length ? tables.map((t) => t.file) : seed?.files ?? [] });
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const editor = useRef<EditorHandle | null>(null);
  const rtRef = useRef<PyRuntime | null>(null);
  const tablesRef = useRef(tables); tablesRef.current = tables;

  useEffect(() => {
    let live = true;
    chooseRuntime().then((r) => { if (live) { setRt(r); rtRef.current = r; } else r?.close(); });
    return () => { live = false; rtRef.current?.close(); };
  }, []);
  useEffect(() => { try { localStorage.setItem(KEY, sql); } catch { /* full */ } }, [sql]);

  const ensure = useCallback(async (then: () => void) => {
    const r = rtRef.current;
    if (!r) return;
    try {
      const o = await r.missing(['duckdb']);
      if (o) setOffer({ offer: o, then }); else then();
    } catch (e) { setNote((e as Error).message); }
  }, []);

  const query = useCallback(async (text: string, list: SqlTable[] = tablesRef.current) => {
    const r = rtRef.current;
    if (!r || !text.trim()) return null;
    const go = async (): Promise<PyAnswer | null> => {
      setRunning(true);
      try {
        return await r.sql(text, Object.fromEntries(list.map((t) => [t.table, t.stored])), { maxRows: Number(rows) || 1000, timeout: 300 });
      } catch (e) {
        if (e instanceof RuntimeError && e.status === 424) { void ensure(() => void query(text, list)); return null; }
        return { ok: false, stdout: '', stderr: '', error: (e as Error).message, result: { kind: 'none' }, frames: [] };
      } finally { setRunning(false); }
    };
    return new Promise<PyAnswer | null>((resolve) => { void ensure(() => { void go().then(resolve); }); });
  }, [rows, ensure]);

  const run = async () => {
    const text = editor.current?.selection() || sql;
    const a = await query(text);
    if (a) setAnswer(a);
  };

  /** Each new table's columns, from DuckDB itself (DESCRIBE). */
  const describe = async (list: SqlTable[], added: SqlTable[]) => {
    const out: SqlTable[] = [];
    for (const t of added) {
      // eslint-disable-next-line no-await-in-loop
      const a = await query(`DESCRIBE ${t.table}`, list);
      const cols = a?.ok && a.result.kind === 'table' ? a.result.rows.map((r) => ({ name: String(r[0]), type: String(r[1]) })) : [];
      if (a && !a.ok) setNote(`${t.file}: ${a.error}`);
      out.push({ ...t, columns: cols });
    }
    return out;
  };

  const addFiles = useCallback(async (files: File[]) => {
    const r = rtRef.current;
    if (!r) return;
    const added: SqlTable[] = [];
    const taken = tablesRef.current.map((t) => t.table);
    try {
      for (const f of files) {
        const fmt = formatOf(f.name);
        if (fmt === 'unknown') { setNote(`${f.name}: SQL on Files reads CSV, TSV, JSON, JSON Lines, Parquet and Excel files.`); continue; }
        let upload = f;
        if (fmt === 'excel') { const t = await readTableFile(f); upload = new File([toCsv(t)], `${f.name.replace(/\.[^.]+$/, '')}.csv`, { type: 'text/csv' }); }
        const stored = await r.upload(upload);
        const table = tableName(f.name, [...taken, ...added.map((a) => a.table)]);
        added.push({ table, file: f.name, stored, size: f.size, columns: [] });
      }
    } catch (e) { setNote((e as Error).message); }
    if (!added.length) return;
    const list = [...tablesRef.current, ...added];
    setTables(list);
    if (!sql.trim()) setSql(`SELECT *\nFROM ${added[0].table}\nLIMIT 100;`);
    const described = await describe(list, added);
    setTables((ts) => ts.map((t) => described.find((d) => d.table === t.table) ?? t));
  }, [sql]); // eslint-disable-line react-hooks/exhaustive-deps

  useLaunchFile(tabId, (f) => { void addFiles([hostFileToFile(f)]); });

  const download_ = async () => {
    if (!offer || !rt) return;
    setProgress({ done: 0, total: offer.offer.bytes });
    try { await rt.fetch(['duckdb'], (done, total) => setProgress({ done, total })); const then = offer.then; setOffer(null); then(); }
    catch (e) { setNote((e as Error).message); setOffer(null); } finally { setProgress(null); }
  };

  if (rt === undefined) return <div className="p-6 text-xs text-fg-muted" role="status">Looking for DuckDB...</div>;
  if (rt === null) return <Empty icon="DatabaseZap" title="SQL on Files needs DuckDB" hint={NO_RUNTIME} />;

  return (
    <div className="flex h-full min-h-0 flex-col"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void addFiles(Array.from(e.dataTransfer.files)); }}>
      <PaneHead title="SQL on Files" right={<>
        <input ref={input} type="file" multiple accept={DATA_ACCEPT} className="hidden" aria-label="Choose data files" onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        <Button onClick={() => input.current?.click()}><Icon name="FilePlus" size={13} />Add files</Button>
        <Button onClick={() => void addFiles([new File([SAMPLE_CSV], 'sales.csv', { type: 'text/csv' })])}>Sample</Button>
        <Select aria-label="Row limit" value={rows} onChange={setRows} choices={[['100', '100 rows'], ['1000', '1,000 rows'], ['10000', '10,000 rows']].map(([value, label]) => ({ value, label }))} className="w-28" />
        <Button disabled={running || !tables.length} onClick={() => void run()}><Icon name={running ? 'Loader' : 'Play'} size={13} />Run</Button>
        {running && <Button onClick={() => { void rtRef.current?.cancel(); setRunning(false); setNote('Stopped. Run the query again; the files stay loaded.'); }}><Icon name="Square" size={13} />Stop</Button>}
      </>}>
        <Badge tone={rt.kind === 'engine' ? 'accent' : 'info'}>{rt.kind === 'engine' ? 'DuckDB on this computer' : 'DuckDB in the browser'}</Badge>
      </PaneHead>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-56 shrink-0 overflow-auto border-r border-line p-2 text-xs scroll-thin md:block" aria-label="Tables">
          <div className="eyebrow mb-1">Tables</div>
          {!tables.length && <div className="text-fg-subtle">Add or drop files: each becomes a table.</div>}
          {tables.map((t) => (
            <details key={t.table} open={tables.length < 4} className="mb-1">
              <summary className="flex cursor-pointer items-center gap-1">
                <button type="button" className="truncate font-mono text-accent" title="Insert a query for this table" onClick={(e) => { e.preventDefault(); setSql(`SELECT *\nFROM ${t.table}\nLIMIT 100;`); }}>{t.table}</button>
                <IconButton label={`Remove ${t.table}`} icon="X" onClick={() => setTables((ts) => ts.filter((x) => x.table !== t.table))} />
              </summary>
              <div className="ml-3 truncate text-fg-subtle" title={t.file}>{t.file}</div>
              <ul className="ml-3">{t.columns.map((c) => <li key={c.name} className="flex justify-between gap-2"><button type="button" className="truncate text-left hover:text-accent" onClick={() => copyText(c.name, 'Column name copied')}>{c.name}</button><span className="shrink-0 text-fg-subtle">{c.type.toLowerCase()}</span></li>)}</ul>
            </details>
          ))}
        </aside>
        <div className={cn('flex min-h-0 flex-1 flex-col', over && 'bg-accent/5')}>
          {(offer || note) && (
            <div className="flex shrink-0 flex-col gap-2 border-b border-line p-2">
              {offer && <DownloadPrompt offer={offer.offer} progress={progress} onDownload={() => void download_()} onCancel={progress ? undefined : () => setOffer(null)} />}
              {note && <div className="flex items-start gap-2 rounded-lg border border-line bg-raised p-2 text-xs" role="status"><span className="flex-1">{note}</span><IconButton label="Dismiss" icon="X" onClick={() => setNote('')} /></div>}
            </div>
          )}
          <div className="h-44 shrink-0 border-b border-line">
            <Suspense fallback={<div className="h-full bg-panel" />}>
              <DbEditor value={sql} onChange={setSql} language="sql" path={`sql-on-files-${tabId}`} handle={(h) => { editor.current = h; }} onRun={() => void run()}
                words={() => ({ tables: tables.map((t) => t.table), columns: tables.flatMap((t) => t.columns.map((c) => ({ table: t.table, name: c.name, type: c.type }))), schemas: [] })} />
            </Suspense>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-2 scroll-thin">
            {!tables.length && !answer && (
              <Empty icon="DatabaseZap" title="Query files with SQL" hint="Add or drop CSV, TSV, JSON, JSON Lines, Parquet or Excel files. Each becomes a table named after the file, so SELECT * FROM sales reads sales.csv, and you can join several files in one query.">
                <div className="flex gap-2"><Button onClick={() => input.current?.click()}>Add files</Button><Button onClick={() => void addFiles([new File([SAMPLE_CSV], 'sales.csv', { type: 'text/csv' })])}>Try the sample</Button></div>
              </Empty>
            )}
            {running && !answer && <div className="p-4 text-xs text-fg-muted" role="status">Running...</div>}
            {answer && <AnswerView answer={answer} statement={sql} fileBase="query-result" height={420} />}
          </div>
        </div>
      </div>
    </div>
  );
}

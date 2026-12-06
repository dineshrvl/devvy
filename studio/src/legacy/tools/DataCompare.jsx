import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Button, Empty, Icon, IconButton, Note, PaneHead, Segmented, Select, Switch, TextInput, Toolbar,
  cn, copyText, formatBytes,
} from '@/kit';
import { SAVE_TYPES, pickFile, saveOut, saveVerb } from '@/data/save';
import { pastedTableFile } from '@/data/tableCompare';

/**
 * Data Compare: schema and row comparison of two tables.
 *
 * Files (CSV, TSV, Excel, JSON) and pasted tables are read and compared on this device in a Web
 * Worker. Databases are not compared and there is no tab for them: the backend's /datasources and
 * /compare/schemas routes return fixed sample data whatever the connection is, so nothing here
 * calls them.
 */

const STATUS = {
  same: { label: 'Same', tone: 'text-fg-subtle' }, differs: { label: 'Differs', tone: 'text-warn' }, 'type-differs': { label: 'Type differs', tone: 'text-danger' },
  'only-left': { label: 'Only left', tone: 'text-danger' }, 'only-right': { label: 'Only right', tone: 'text-ok' },
};
const SAMPLE_LEFT = 'id,name,email,plan,seats,renewal\n1,Acme Ltd,ops@acme.test,team,25,2025-06-01\n2,Globex,it@globex.test,pro,5,2025-04-15\n3,Initech,admin@initech.test,free,1,\n4,Umbrella,sec@umbrella.test,team,40,2025-09-30\n';
const SAMPLE_RIGHT = 'id,name,email,plan,seats,renewal,region\n1,Acme Ltd,ops@acme.test,team,30,2025-06-01,EU\n2,Globex,IT@globex.test,pro,5,2025-04-15,US\n4,Umbrella,sec@umbrella.test,enterprise,40,2025-09-30,EU\n5,Hooli,hello@hooli.test,pro,12,2025-12-01,US\n';

const show = (v) => (v === null || v === undefined || v === '' ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function FileSide({ title, side, info, table, onTable, onFile, loading }) {
  const [over, setOver] = useState(false);
  const current = info?.tables.find((t) => t.name === table);
  const usePasted = (text) => {
    const f = pastedTableFile(text, side);
    if (f) onFile(f); else toast.error('The clipboard holds no text to read as a table.');
  };
  const pasteFromClipboard = async () => {
    try { usePasted(await navigator.clipboard.readText()); }
    catch { toast.error(`The clipboard could not be read. Click the ${title} box and press Ctrl/Cmd+V instead.`); }
  };
  return (
    <div tabIndex={0} aria-label={`${title} table: drop a file here, or paste a table`}
      className={cn('flex min-w-0 flex-1 flex-col gap-2 rounded-lg border border-line bg-panel p-3 focus:outline-none focus-visible:border-accent', over && 'border-accent')}
      onPaste={(e) => { const f = e.clipboardData?.files?.[0]; if (f) { e.preventDefault(); onFile(f); return; } const t = e.clipboardData?.getData('text/plain'); if (t) { e.preventDefault(); usePasted(t); } }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}>
      <div className="flex items-center gap-2">
        <span className="eyebrow">{title}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-fg">{info ? info.name : <span className="text-fg-subtle">Drop a CSV, TSV, Excel or JSON file, or paste a table</span>}</span>
        {loading && <Icon name="LoaderCircle" size={13} className="animate-spin text-fg-subtle" />}
        <Button onClick={pasteFromClipboard} title="Read a table from the clipboard: cells copied from a spreadsheet, CSV or TSV text, or JSON"><Icon name="ClipboardPaste" size={13} />Paste</Button>
        <Button onClick={async () => { const f = await pickFile(SAVE_TYPES.tables); if (f) onFile(f); }}><Icon name="FolderOpen" size={13} />Open</Button>
      </div>
      {info && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
          {info.tables.length > 1
            ? <Select className="w-56" value={table} onChange={onTable} choices={info.tables.map((t) => ({ value: t.name, label: `${t.name} (${t.rows.toLocaleString()} rows)` }))} />
            : <span className="font-mono">{info.tables[0]?.name ?? ''}</span>}
          {current && <span>{current.rows.toLocaleString()} rows · {current.columns.length} columns</span>}
          {info.size != null && <span className="text-fg-subtle">{formatBytes(info.size)}</span>}
        </div>
      )}
    </div>
  );
}

function Table({ columns, rows, className }) {
  return (
    <div className={cn('scroll-thin h-full overflow-auto', className)}>
      <table className="w-max min-w-full border-collapse text-xs">
        <thead className="sticky top-0 z-10 bg-raised">
          <tr>{columns.map((c) => <th key={c.key} className="whitespace-nowrap border-b border-line px-2.5 py-1.5 text-left font-medium text-fg-muted">{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line hover:bg-hover/50">
              {columns.map((c) => <td key={c.key} className={cn('max-w-[420px] truncate px-2.5 py-1 align-top', c.mono !== false && 'font-mono', c.tone?.(r))} title={show(c.value(r))}>{c.render ? c.render(r) : show(c.value(r))}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="rounded-lg border border-line bg-panel px-3 py-2">
      <div className="text-2xs text-fg-subtle">{label}</div>
      <div className={cn('text-base font-semibold tabular-nums', tone || 'text-fg')}>{typeof value === 'number' ? value.toLocaleString() : value}</div>
    </div>
  );
}

function DataCompare({ tab, setTabs }) {
  const saved = tab.data || {};
  const [info, setInfo] = useState({ left: null, right: null });
  const [table, setTable] = useState({ left: '', right: '' });
  const [loading, setLoading] = useState({ left: false, right: false });
  const [opts, setOpts] = useState({ compareData: true, keys: '', ignoreColumns: '', ignoreCase: false, ignoreColumnCase: false, trim: true, tolerance: 0, ...(saved.opts || {}) });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState('summary');
  const worker = useRef(null);
  const runId = useRef(0);
  const pending = useRef(new Map());

  useEffect(() => {
    setTabs((prev) => prev.map((x) => (x.tabId === tab.tabId ? { ...x, data: { ...Object.fromEntries(Object.entries(x.data ?? {}).filter(([k]) => k !== 'source')), opts } } : x)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts]);

  useEffect(() => () => { worker.current?.terminate(); worker.current = null; }, []);

  const getWorker = useCallback(() => {
    if (worker.current) return worker.current;
    const w = new Worker(new URL('../data/tableCompare.worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === 'loaded') {
        setLoading((l) => ({ ...l, [m.side]: false }));
        setInfo((s) => ({ ...s, [m.side]: { name: m.name, tables: m.tables, size: s[m.side]?.size } }));
        setTable((t) => ({ ...t, [m.side]: m.tables[0]?.name || '' }));
        setResult(null); setError('');
      } else if (m.type === 'result') { if (m.id === runId.current) { setBusy(false); setError(''); setResult(m.payload); setView('summary'); } }
      else if (m.type === 'export') { const done = pending.current.get(m.id); pending.current.delete(m.id); done?.(m.text); }
      else if (m.type === 'error') {
        if (m.for === 'load') { setLoading((l) => ({ ...l, [m.side]: false })); setInfo((s) => ({ ...s, [m.side]: null })); toast.error(m.message); }
        else if (m.for === 'export') { pending.current.delete(m.id); toast.error(m.message); }
        else { setBusy(false); setError(m.message); }
      }
    };
    w.onerror = (e) => { setBusy(false); setLoading({ left: false, right: false }); setError(e.message || 'The comparison stopped unexpectedly. The files may be too large for the memory available.'); };
    worker.current = w;
    return w;
  }, []);

  const openFile = useCallback((side, file) => {
    setLoading((l) => ({ ...l, [side]: true }));
    setInfo((s) => ({ ...s, [side]: { name: file.name, tables: [], size: file.size } }));
    getWorker().postMessage({ type: 'load', id: 0, side, file });
  }, [getWorker]);

  const ready = !!(table.left && table.right) && !loading.left && !loading.right;
  const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
  const compare = useCallback(() => {
    if (!ready) return;
    const id = ++runId.current;
    setBusy(true); setError('');
    getWorker().postMessage({ type: 'compare', id, left: table.left, right: table.right, options: { ...opts, keys: list(opts.keys), ignoreColumns: list(opts.ignoreColumns), tolerance: Math.max(0, Number(opts.tolerance) || 0) } });
  }, [ready, table, opts, getWorker]);

  // Compare as soon as both files are in, and again when a table or an option changes.
  useEffect(() => { if (ready) { const t = setTimeout(compare, 250); return () => clearTimeout(t); } return undefined; }, [ready, table.left, table.right, opts]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportText = useCallback((what) => new Promise((resolve) => {
    const id = `x${Date.now()}${Math.random()}`;
    pending.current.set(id, resolve);
    getWorker().postMessage({ type: 'export', id, what });
  }), [getWorker]);

  const loadSample = () => {
    openFile('left', new File([SAMPLE_LEFT], 'customers-2024.csv', { type: 'text/csv' }));
    openFile('right', new File([SAMPLE_RIGHT], 'customers-2025.csv', { type: 'text/csv' }));
  };
  const setO = (patch) => setOpts((o) => ({ ...o, ...patch }));

  const r = result?.rows;
  const views = useMemo(() => {
    if (!result) return [];
    const s = result.schema.summary;
    const v = [{ value: 'summary', label: 'Summary' }, { value: 'schema', label: `Schema (${s.differs + s.typeDiffers + s.onlyLeft + s.onlyRight})` }];
    if (r && r.mode === 'key') v.push({ value: 'changes', label: `Changed cells (${r.cellChanges.toLocaleString()})` });
    if (r) v.push({ value: 'onlyLeft', label: `Only left (${r.onlyLeftCount.toLocaleString()})` }, { value: 'onlyRight', label: `Only right (${r.onlyRightCount.toLocaleString()})` });
    return v;
  }, [result, r]);

  const exportName = { summary: 'json', schema: 'schema', changes: 'changes', onlyLeft: 'onlyLeft', onlyRight: 'onlyRight' }[view];
  const fileStem = `data-compare-${view === 'summary' ? 'result' : view}`;

  const changeRows = useMemo(() => {
    if (!r) return [];
    const out = [];
    for (const ch of r.changed) for (const c of ch.cells) { out.push({ key: ch.key, ...c }); if (out.length >= r.shown) return out; }
    return out;
  }, [r]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      <Toolbar right={<Button variant="ghost" onClick={loadSample}>Sample</Button>}>
        <Button variant="primary" onClick={compare} disabled={!ready || busy}><Icon name={busy ? 'LoaderCircle' : 'GitCompareArrows'} size={13} className={busy ? 'animate-spin' : ''} />Compare</Button>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted"><Switch checked={opts.compareData !== false} onChange={(v) => setO({ compareData: v })} />Compare rows</label>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted">Key columns
          <TextInput value={opts.keys} onChange={(e) => setO({ keys: e.target.value })} placeholder="auto" className="w-32 font-mono" title="Comma separated. Empty: a column that is unique on both sides is chosen." /></label>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted">Ignore columns
          <TextInput value={opts.ignoreColumns} onChange={(e) => setO({ ignoreColumns: e.target.value })} placeholder="none" className="w-32 font-mono" /></label>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted"><Switch checked={!!opts.ignoreCase} onChange={(v) => setO({ ignoreCase: v })} />Ignore case</label>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted"><Switch checked={opts.trim !== false} onChange={(v) => setO({ trim: v })} />Trim spaces</label>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted">Number tolerance
          <TextInput type="number" min="0" step="any" value={opts.tolerance} onChange={(e) => setO({ tolerance: e.target.value })} className="w-16" /></label>
      </Toolbar>

      <div className="flex shrink-0 gap-3 border-b border-line p-3">
        <FileSide title="Left" side="left" info={info.left} table={table.left} loading={loading.left}
          onTable={(v) => setTable((t) => ({ ...t, left: v }))} onFile={(f) => openFile('left', f)} />
        <FileSide title="Right" side="right" info={info.right} table={table.right} loading={loading.right}
          onTable={(v) => setTable((t) => ({ ...t, right: v }))} onFile={(f) => openFile('right', f)} />
      </div>

      <div className="flex min-h-0 flex-1 flex-col bg-panel">
        {error ? <div className="p-3"><Note tone="danger">{error}</Note></div> : !result ? (
          <Empty icon="DatabaseBackup" title={busy ? 'Comparing' : 'Open two files to compare'}
            hint="CSV, TSV, Excel (.xlsx, .xls, .ods), JSON and JSON Lines files, or a table pasted from a spreadsheet or as text. Everything is read on this device and nothing is uploaded. Databases are not connected to: export each table to a file first." />
        ) : (
          <>
            <PaneHead title="Result" right={<>
              <IconButton label="Copy as CSV" icon="Copy" onClick={async () => copyText(await exportText(exportName === 'json' ? 'schema' : exportName))} />
              <IconButton label={view === 'summary' ? `${saveVerb()}: the full result as JSON` : `${saveVerb()}: CSV`} icon="Download"
                onClick={async () => saveOut(`${fileStem}.${exportName === 'json' ? 'json' : 'csv'}`, await exportText(exportName), exportName === 'json' ? SAVE_TYPES.json : SAVE_TYPES.csv)} />
            </>}>
              <Segmented value={view} onChange={setView} items={views} />
              <span className="text-2xs text-fg-subtle">{result.elapsed} ms</span>
            </PaneHead>
            <div className="min-h-0 flex-1">
              {view === 'summary' && (
                <div className="scroll-thin h-full space-y-3 overflow-auto p-3">
                  <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                    <Stat label="Columns the same" value={result.schema.summary.same} />
                    <Stat label="Columns that differ" value={result.schema.summary.differs + result.schema.summary.typeDiffers} tone={result.schema.summary.differs + result.schema.summary.typeDiffers ? 'text-warn' : undefined} />
                    <Stat label="Columns only left" value={result.schema.summary.onlyLeft} tone={result.schema.summary.onlyLeft ? 'text-danger' : undefined} />
                    <Stat label="Columns only right" value={result.schema.summary.onlyRight} tone={result.schema.summary.onlyRight ? 'text-ok' : undefined} />
                    <Stat label="Rows left / right" value={`${result.left.rows.toLocaleString()} / ${result.right.rows.toLocaleString()}`} />
                  </div>
                  {r && r.missingKeys.length > 0 && <Note tone="danger">Key column not found on both sides: {r.missingKeys.join(', ')}. Rows were not compared.</Note>}
                  {r && !r.missingKeys.length && (
                    <>
                      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                        <Stat label="Rows the same" value={r.same} />
                        <Stat label="Rows changed" value={r.mode === 'key' ? r.changedRows : '-'} tone={r.changedRows ? 'text-warn' : undefined} />
                        <Stat label="Cells changed" value={r.mode === 'key' ? r.cellChanges : '-'} tone={r.cellChanges ? 'text-warn' : undefined} />
                        <Stat label="Rows only left" value={r.onlyLeftCount} tone={r.onlyLeftCount ? 'text-danger' : undefined} />
                        <Stat label="Rows only right" value={r.onlyRightCount} tone={r.onlyRightCount ? 'text-ok' : undefined} />
                      </div>
                      {r.mode === 'key'
                        ? <Note>Rows are paired by <code className="font-mono">{r.keys.join(', ')}</code>{r.autoKey ? ' (chosen because it is unique and never empty on both sides)' : ''}. {r.comparedColumns.length} shared columns are compared.</Note>
                        : <Note tone="warn">No column is unique on both sides, so whole rows are matched instead: a row that changed shows up once under Only left and once under Only right. Enter key columns for a cell-by-cell comparison.</Note>}
                      {(r.duplicateKeys.left > 0 || r.duplicateKeys.right > 0) && <Note tone="warn">Rows with a key that was already seen were skipped: {r.duplicateKeys.left} on the left, {r.duplicateKeys.right} on the right.</Note>}
                      {Object.keys(r.byColumn).length > 0 && (
                        <div className="rounded-lg border border-line">
                          <div className="border-b border-line px-3 py-1.5 text-2xs font-medium text-fg-muted">Changed cells by column</div>
                          <div className="flex flex-wrap gap-1.5 p-2.5">
                            {Object.entries(r.byColumn).sort((a, b) => b[1] - a[1]).map(([c, n]) => <span key={c} className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-2xs text-fg-muted">{c} <span className="text-warn">{n.toLocaleString()}</span></span>)}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                  {!r && <Note>Row comparison is off. Only the schema was compared.</Note>}
                  <div className="text-2xs text-fg-subtle">Column types are inferred from the values (integer, number, boolean, date, datetime, text). Numbers compare by value, so 1.0 equals 1; text with a leading zero stays text.</div>
                </div>
              )}
              {view === 'schema' && (
                <Table rows={result.schema.rows} columns={[
                  { key: 'c', label: 'Column', value: (x) => x.column },
                  { key: 's', label: 'Status', mono: false, value: (x) => STATUS[x.status].label, tone: (x) => STATUS[x.status].tone },
                  { key: 'lt', label: 'Left type', value: (x) => x.left?.type ?? '' }, { key: 'rt', label: 'Right type', value: (x) => x.right?.type ?? '' },
                  { key: 'le', label: 'Left empty', value: (x) => x.left?.nulls ?? '' }, { key: 're', label: 'Right empty', value: (x) => x.right?.nulls ?? '' },
                  { key: 'ld', label: 'Left distinct', value: (x) => x.left?.distinct ?? '' }, { key: 'rd', label: 'Right distinct', value: (x) => x.right?.distinct ?? '' },
                  { key: 'ex', label: 'Example', value: (x) => x.left?.sample ?? x.right?.sample ?? '' },
                  { key: 'n', label: 'Notes', mono: false, value: (x) => x.notes.join('; ') },
                ]} />
              )}
              {view === 'changes' && r && (changeRows.length === 0 ? <Empty icon="CircleCheck" title="No changed cells" /> : (
                <div className="flex h-full min-h-0 flex-col">
                  {r.cellChanges > changeRows.length && <div className="shrink-0 border-b border-line p-2"><Note>Showing the first {changeRows.length.toLocaleString()} of {r.cellChanges.toLocaleString()}. Download gives all of them.</Note></div>}
                  <div className="min-h-0 flex-1"><Table rows={changeRows} columns={[
                    ...r.keys.map((k, i) => ({ key: `k${i}`, label: k, value: (x) => x.key[i] })),
                    { key: 'col', label: 'Column', value: (x) => x.column },
                    { key: 'l', label: 'Left', value: (x) => x.left, tone: () => 'text-danger' }, { key: 'r', label: 'Right', value: (x) => x.right, tone: () => 'text-ok' },
                  ]} /></div>
                </div>
              ))}
              {(view === 'onlyLeft' || view === 'onlyRight') && r && (() => {
                const rows = r[view], total = r[`${view}Count`], cols = (view === 'onlyLeft' ? result.left : result.right).columns;
                if (!total) return <Empty icon="CircleCheck" title="No rows" />;
                return (
                  <div className="flex h-full min-h-0 flex-col">
                    {total > rows.length && <div className="shrink-0 border-b border-line p-2"><Note>Showing the first {rows.length.toLocaleString()} of {total.toLocaleString()}. Download gives all of them.</Note></div>}
                    <div className="min-h-0 flex-1"><Table rows={rows} columns={cols.map((c) => ({ key: c, label: c, value: (x) => x[c] }))} /></div>
                  </div>
                );
              })()}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default DataCompare;

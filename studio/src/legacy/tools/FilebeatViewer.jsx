import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import {
  Badge, Button, CopyButton, DownloadButton, Empty, Field, Handle, Icon, IconButton, Note, Pane, Panel, PanelGroup,
  Select, TextInput, Toolbar, cn, downloadText, useAppTheme,
} from '@/kit';
import { CONNECTION_KEYS } from '@/lib/connections';
import { Elastic, RANGES, cell, fieldsOf, rowsToCsv, rowsToNdjson } from '@/observe/elastic';
import { ConnectionSelect, EndpointProblem, MissingConnVars, NotConfigured, useConnection, useTabData } from '@/observe/ui';

const LEVEL_CLASS = { error: 'text-danger', warn: 'text-warn', info: 'text-info', debug: 'text-fg-subtle', trace: 'text-fg-subtle' };
const REFRESH = [{ value: '0', label: 'Off' }, { value: '5', label: '5 s' }, { value: '10', label: '10 s' }, { value: '30', label: '30 s' }, { value: '60', label: '1 min' }];
const token = (name) => {
  try { const v = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim(); return v ? `rgb(${v.split(/\s+/).join(',')})` : undefined; } catch { return undefined; }
};
const toLocalInput = (iso) => { if (!iso) return ''; const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19); };
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : '');

/**
 * Filebeat Viewer. Searches Filebeat (or any) indices in Elasticsearch or OpenSearch with the
 * _search API: query string, time range, field filters, histogram and search_after paging.
 */
function FilebeatViewer({ tab, setTabs }) {
  const [data, patch] = useTabData(tab, setTabs);
  const { dark } = useAppTheme();
  const { list, selected, resolved, missing } = useConnection(CONNECTION_KEYS.filebeat, data.configId);
  const [result, setResult] = useState(null);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(() => new Set());
  const [info, setInfo] = useState(null);
  const [draft, setDraft] = useState(data.query ?? '');
  const [newFilter, setNewFilter] = useState({ field: '', op: 'is', value: '' });
  const [fieldSearch, setFieldSearch] = useState('');
  const abortRef = useRef(null);

  const index = data.index ?? 'filebeat-*';
  const range = data.range ?? 'now-15m';
  const order = data.order ?? 'desc';
  const size = Number(data.size ?? 100);
  const refresh = String(data.refresh ?? '0');
  const filters = data.filters ?? [];
  const columns = data.columns ?? [];
  const timeField = data.timeField || '@timestamp';

  const params = useCallback((extra = {}) => ({
    query: data.query ?? '', filters, size, order, timeField, histogram: true,
    from: range === 'custom' ? (data.from || undefined) : range, to: range === 'custom' ? (data.to || undefined) : 'now', ...extra,
  }), [data.query, data.from, data.to, filters, size, order, timeField, range]);

  const search = useCallback(async (more = false) => {
    const { value: c } = resolved();
    if (!c?.apiUrl) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setLoading(true);
    try {
      const es = new Elastic(c.apiUrl, c.token);
      const last = more ? rows[rows.length - 1]?.sort : undefined;
      const r = await es.search(index, params(more ? { searchAfter: last, histogram: false } : {}), ac.signal);
      if (more) setRows((prev) => prev.concat(r.rows));
      else { setRows(r.rows); setResult(r); setOpen(new Set()); }
      setError(null);
      if (!info) es.info(ac.signal).then(setInfo).catch(() => {});
    } catch (e) {
      if (e?.name !== 'AbortError') { setError(e); if (!more) { setRows([]); setResult(null); } }
    } finally { if (abortRef.current === ac) { abortRef.current = null; setLoading(false); } }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, index, params, rows, info]);

  const searchRef = useRef(search);
  searchRef.current = search;
  // Search when the connection or any search setting changes; typing in the query box waits for Enter.
  useEffect(() => { setInfo(null); }, [selected?.id]);
  useEffect(() => { if (selected?.apiUrl) searchRef.current(false); },
    [selected?.id, selected?.apiUrl, index, range, data.from, data.to, order, size, data.query, JSON.stringify(filters), timeField]);
  useEffect(() => {
    const secs = Number(refresh);
    if (!secs || !selected?.apiUrl) return undefined;
    const t = setInterval(() => { if (!document.hidden) searchRef.current(false); }, secs * 1000);
    return () => clearInterval(t);
  }, [refresh, selected?.id, selected?.apiUrl]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const allFields = useMemo(() => fieldsOf(rows), [rows]);
  const addFilter = (f) => { if (f.field) patch({ filters: [...filters, f] }); };
  const toggleColumn = (f) => patch({ columns: columns.includes(f) ? columns.filter((c) => c !== f) : [...columns, f] });
  const exportColumns = [timeField, ...(columns.length ? columns : ['message'])];

  const chart = useMemo(() => {
    const b = result?.buckets ?? [];
    if (!b.length) return null;
    const subtle = token('fg-subtle'); const line = token('line');
    return {
      animation: false, grid: { left: 44, right: 12, top: 8, bottom: 20 },
      tooltip: { trigger: 'axis', backgroundColor: token('raised'), borderColor: token('line-strong'), textStyle: { color: token('fg'), fontSize: 11 } },
      xAxis: { type: 'time', axisLine: { lineStyle: { color: line } }, axisLabel: { color: subtle, fontSize: 10 }, splitLine: { show: false } },
      yAxis: { type: 'value', minInterval: 1, axisLabel: { color: subtle, fontSize: 10 }, splitLine: { lineStyle: { color: line } } },
      series: [{ type: 'bar', data: b.map((x) => [x.t, x.count]), itemStyle: { color: token('accent') }, barMaxWidth: 14 }],
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, dark]);

  if (!list.length) {
    return (
      <NotConfigured service="Filebeat" category="Filebeat" icon="ScrollText" fields={[
        <>Set <b className="font-medium text-fg">API URL</b> to the Elasticsearch or OpenSearch address that Filebeat ships to, for example <code className="font-mono">http://localhost:9200</code>.</>,
        <>Set <b className="font-medium text-fg">Token</b> to <code className="font-mono">user:password</code> (basic auth), <code className="font-mono">ApiKey &lt;base64 key&gt;</code>, a bearer token, or a <code className="font-mono">{'{{variable}}'}</code>. Leave it empty when security is off.</>,
      ]}>
        This screen searches the indices Filebeat writes (<code className="font-mono">filebeat-*</code> by default) with the Elasticsearch search API.
      </NotConfigured>
    );
  }

  const canMore = result && rows.length < result.total && rows.length > 0 && rows.length < 10000;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar right={<>
        {info && <Badge>{info.flavour} {info.version}</Badge>}
        <CopyButton text={() => rowsToNdjson(rows)} disabled={!rows.length} label="Copy as NDJSON" />
        <IconButton label="Download NDJSON" icon="FileText" disabled={!rows.length} onClick={() => downloadText(rowsToNdjson(rows), 'logs.ndjson', 'application/x-ndjson')} />
        <IconButton label="Download CSV (time and chosen columns)" icon="FileSpreadsheet" disabled={!rows.length} onClick={() => downloadText(rowsToCsv(rows, exportColumns), 'logs.csv', 'text/csv')} />
      </>}>
        <ConnectionSelect list={list} value={String(selected?.id ?? '')} onChange={(id) => patch({ configId: id })} />
        <TextInput className="w-36 font-mono" aria-label="Index pattern" title="Index pattern" value={index} onChange={(e) => patch({ index: e.target.value })} placeholder="filebeat-*" />
        <Select className="w-40" value={range} onChange={(v) => patch({ range: v })} choices={RANGES} />
        {range === 'custom' && <>
          <TextInput className="w-44" type="datetime-local" step="1" aria-label="From" value={toLocalInput(data.from)} onChange={(e) => patch({ from: fromLocalInput(e.target.value) })} />
          <TextInput className="w-44" type="datetime-local" step="1" aria-label="To" value={toLocalInput(data.to)} onChange={(e) => patch({ to: fromLocalInput(e.target.value) })} />
        </>}
        <form className="flex min-w-[200px] flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (draft === (data.query ?? '')) search(false); else patch({ query: draft }); }}>
          <TextInput className="font-mono" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder='Lucene query, for example: error AND host.name:"web-1"' />
          <Button variant="primary" type="submit" disabled={loading}><Icon name={loading ? 'LoaderCircle' : 'Search'} size={13} className={loading ? 'animate-spin' : ''} />Search</Button>
        </form>
        <span className="flex items-center gap-1 text-2xs text-fg-subtle">Refresh<Select className="w-20" value={refresh} onChange={(v) => patch({ refresh: v })} choices={REFRESH} /></span>
      </Toolbar>
      <MissingConnVars names={missing} />
      {!selected?.apiUrl ? (
        <NotConfigured service="Filebeat" category="Filebeat" icon="ScrollText" fields={[<>The connection "{selected?.name}" has no <b className="font-medium text-fg">API URL</b>.</>]} />
      ) : error && !rows.length ? (
        <EndpointProblem error={error} service="Elasticsearch" onRetry={() => search(false)} retrying={loading} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-panel px-3 py-1.5">
            {filters.map((f, i) => (
              <span key={i} className={cn('inline-flex h-6 items-center gap-1 rounded-md border px-1.5 font-mono text-2xs', f.op === 'is' || f.op === 'exists' ? 'border-line bg-raised text-fg' : 'border-danger/30 bg-danger/10 text-danger')}>
                {f.op === 'is_not' || f.op === 'not_exists' ? 'NOT ' : ''}{f.field}{f.op === 'exists' || f.op === 'not_exists' ? ' exists' : `: ${f.value}`}
                <button type="button" aria-label="Remove filter" onClick={() => patch({ filters: filters.filter((_, j) => j !== i) })} className="text-fg-subtle hover:text-fg"><Icon name="X" size={11} /></button>
              </span>
            ))}
            <TextInput className="!w-36 font-mono" list={`fields-${tab.tabId}`} placeholder="field" value={newFilter.field} onChange={(e) => setNewFilter({ ...newFilter, field: e.target.value })} />
            <datalist id={`fields-${tab.tabId}`}>{allFields.map((f) => <option key={f} value={f} />)}</datalist>
            <Select className="!w-28" value={newFilter.op} onChange={(v) => setNewFilter({ ...newFilter, op: v })} choices={[{ value: 'is', label: 'is' }, { value: 'is_not', label: 'is not' }, { value: 'exists', label: 'exists' }, { value: 'not_exists', label: 'does not exist' }]} />
            {(newFilter.op === 'is' || newFilter.op === 'is_not') && <TextInput className="!w-36 font-mono" placeholder="value" value={newFilter.value} onChange={(e) => setNewFilter({ ...newFilter, value: e.target.value })} />}
            <Button disabled={!newFilter.field} onClick={() => { addFilter(newFilter); setNewFilter({ field: '', op: 'is', value: '' }); }}><Icon name="Plus" size={12} />Add filter</Button>
            <div className="flex-1" />
            <span className="text-2xs text-fg-subtle">{result ? `${result.totalRelation === 'gte' ? 'more than ' : ''}${result.total.toLocaleString()} hits in ${result.tookMs} ms` : ''}</span>
            <Select className="!w-32" value={order} onChange={(v) => patch({ order: v })} choices={[{ value: 'desc', label: 'Newest first' }, { value: 'asc', label: 'Oldest first' }]} />
            <Select className="!w-24" value={String(size)} onChange={(v) => patch({ size: Number(v) })} choices={[50, 100, 250, 500, 1000].map((n) => ({ value: String(n), label: `${n} rows` }))} />
          </div>
          {error && <div className="border-b border-line px-3 py-1.5"><Note tone="danger">{error.message}</Note></div>}
          {result?.shardsFailed > 0 && <div className="border-b border-line px-3 py-1.5"><Note tone="warn">{result.shardsFailed} shard(s) failed, so results may be incomplete. A common cause is sorting on a time field that some indices do not have.</Note></div>}
          {chart && <div className="h-24 shrink-0 border-b border-line bg-panel"><ReactECharts option={chart} style={{ height: '100%', width: '100%' }} notMerge /></div>}
          <PanelGroup direction="horizontal" className="min-h-0 flex-1">
            <Panel defaultSize={18} minSize={10}>
              <Pane title="Fields" head={<span className="text-2xs text-fg-subtle">{allFields.length}</span>}>
                <div className="flex h-full min-h-0 flex-col">
                  <div className="border-b border-line p-2"><TextInput placeholder="Find a field" value={fieldSearch} onChange={(e) => setFieldSearch(e.target.value)} /></div>
                  <div className="scroll-thin min-h-0 flex-1 overflow-auto p-1">
                    {allFields.filter((f) => f.toLowerCase().includes(fieldSearch.toLowerCase())).map((f) => (
                      <button key={f} type="button" onClick={() => toggleColumn(f)} title={columns.includes(f) ? 'Remove column' : 'Add as column'}
                        className={cn('flex w-full items-center gap-1.5 rounded-md px-2 py-0.5 text-left font-mono text-2xs', columns.includes(f) ? 'text-accent' : 'text-fg-muted hover:bg-hover hover:text-fg')}>
                        <Icon name={columns.includes(f) ? 'Check' : 'Plus'} size={11} className="shrink-0" /><span className="truncate">{f}</span>
                      </button>
                    ))}
                    {!allFields.length && <div className="p-2 text-2xs text-fg-subtle">Fields of the loaded documents appear here. Click one to show it as a column.</div>}
                  </div>
                </div>
              </Pane>
            </Panel>
            <Handle />
            <Panel minSize={40}>
              <div className="scroll-thin h-full overflow-auto bg-panel">
                {rows.length === 0 ? (
                  <Empty icon="ScrollText" title={loading ? 'Searching...' : 'No documents match'} hint={loading ? undefined : <>Nothing in <code className="font-mono">{index}</code> matches the query in this time range. Widen the range or check the index pattern.</>} />
                ) : (
                  <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-panel text-left text-2xs uppercase tracking-wide text-fg-subtle">
                      <tr className="border-b border-line"><th className="w-5" /><th className="px-2 py-1 font-medium">Time</th><th className="px-2 py-1 font-medium">Level</th>
                        {(columns.length ? columns : ['message']).map((c) => <th key={c} className="px-2 py-1 font-medium normal-case">{c}</th>)}</tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => {
                        const isOpen = open.has(r.id);
                        return (
                          <React.Fragment key={r.id}>
                            <tr className="cursor-pointer border-b border-line align-top hover:bg-hover" onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}>
                              <td className="pl-1.5 pt-1.5 text-fg-subtle"><Icon name={isOpen ? 'ChevronDown' : 'ChevronRight'} size={12} /></td>
                              <td className="whitespace-nowrap px-2 py-1 font-mono text-fg-muted">{r.time.replace('T', ' ').replace(/Z$/, '')}</td>
                              <td className={cn('whitespace-nowrap px-2 py-1 font-mono uppercase', LEVEL_CLASS[r.level] ?? 'text-fg-subtle')}>{r.level}</td>
                              {columns.length ? columns.map((c) => <td key={c} className="max-w-[420px] truncate px-2 py-1 font-mono text-fg">{cell(r.flat[c])}</td>)
                                : <td className="max-w-0 w-full truncate px-2 py-1 font-mono text-fg">{r.message}</td>}
                            </tr>
                            {isOpen && (
                              <tr className="border-b border-line bg-canvas"><td /><td colSpan={2 + Math.max(1, columns.length)} className="p-2">
                                <Doc row={r} onFilter={addFilter} />
                              </td></tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {canMore && <div className="flex justify-center p-3"><Button onClick={() => search(true)} disabled={loading}>Load {size} more ({rows.length.toLocaleString()} of {result.total.toLocaleString()})</Button></div>}
              </div>
            </Panel>
          </PanelGroup>
        </>
      )}
    </div>
  );
}

function Doc({ row, onFilter }) {
  const [mode, setMode] = useState('table');
  const json = JSON.stringify(row.source, null, 2);
  return (
    <div className="rounded-lg border border-line bg-panel">
      <div className="flex h-8 items-center gap-2 border-b border-line px-2">
        <span className="eyebrow">Document</span><span className="truncate font-mono text-2xs text-fg-subtle">{row.id}</span><div className="flex-1" />
        <Button variant="ghost" onClick={() => setMode(mode === 'table' ? 'json' : 'table')}>{mode === 'table' ? 'JSON' : 'Table'}</Button>
        <CopyButton text={json} /><DownloadButton text={json} filename="document.json" type="application/json" />
      </div>
      {mode === 'json' ? <pre className="scroll-thin max-h-96 overflow-auto whitespace-pre-wrap break-all p-2 font-mono text-2xs text-fg">{json}</pre> : (
        <table className="w-full text-2xs"><tbody>
          {Object.entries(row.flat).map(([k, v]) => (
            <tr key={k} className="group border-b border-line last:border-0 align-top">
              <td className="w-56 px-2 py-0.5 font-mono text-fg-muted">{k}</td>
              <td className="whitespace-pre-wrap break-all px-2 py-0.5 font-mono text-fg">{cell(v)}</td>
              <td className="w-12 whitespace-nowrap px-1 py-0.5 opacity-0 group-hover:opacity-100">
                <button type="button" title="Filter for this value" className="px-0.5 text-fg-subtle hover:text-accent" onClick={() => onFilter({ field: k, op: 'is', value: cell(v) })}><Icon name="ZoomIn" size={12} /></button>
                <button type="button" title="Filter out this value" className="px-0.5 text-fg-subtle hover:text-danger" onClick={() => onFilter({ field: k, op: 'is_not', value: cell(v) })}><Icon name="ZoomOut" size={12} /></button>
              </td>
            </tr>
          ))}
        </tbody></table>
      )}
    </div>
  );
}

export default FilebeatViewer;

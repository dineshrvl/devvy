import React, { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Handle, Icon, IconButton, PaneHead, Panel, PanelGroup, FitTabs, Select, Switch, TextInput, cn } from '@/kit';
import { JsonSource, OutputPane, PickMenu, persistable, useJsonClient, useJsonDoc, usePersist } from '@/json/ui';
import { checkJsonPath, FORMAT_EXT } from '@/json/core';
import { isSuperseded } from '@/json/client';
import { JSONPATH_EXAMPLES, SAMPLE_ORDERS } from '@/json/samples';

const HISTORY_KEY = 'devvy:jsonpath:history';
const readHistory = () => { try { const h = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]'); return Array.isArray(h) ? h.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const AS = [{ value: 'values', label: 'Values' }, { value: 'paths', label: 'Paths' }, { value: 'pointers', label: 'Pointers' }, { value: 'both', label: 'Path + value' }];
const FORMATS = [{ value: 'json', label: 'JSON' }, { value: 'min', label: 'Minified' }, { value: 'ndjson', label: 'NDJSON' }, { value: 'csv', label: 'CSV' }];
let seq = 0;
const newItem = (expr = '', name = '') => ({ id: `x${Date.now().toString(36)}${seq++}`, name, expr, as: 'values', first: false, off: false });

/**
 * JSON Path Extract: pull data out of a document with one or more named JSONPath expressions
 * and export the result. To find the path of a value, use JSON Path Finder.
 */
function JSONPathExtract({ tab, setTabs }) {
  const client = useJsonClient();
  const doc = useJsonDoc(client, 'main', tab.data?.input ?? SAMPLE_ORDERS);
  const persist = usePersist(tab, setTabs);
  const [items, setItems] = useState(() => (Array.isArray(tab.data?.items) && tab.data.items.length ? tab.data.items
    : tab.data?.path && tab.data.path !== '$..' ? [newItem(tab.data.path, 'result')]
    : [newItem('$.orders[*].customer.email', 'emails'), newItem("$.orders[?(@.status == 'shipped')].id", 'shippedIds')]));
  const [format, setFormat] = useState(tab.data?.format ?? 'json');
  const [single, setSingle] = useState(tab.data?.single ?? true);
  const [history, setHistory] = useState(readHistory);
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = !!doc.info?.ok;

  useEffect(() => { persist({ input: persistable(doc.text), items, format, single }); }, [doc.text, items, format, single, persist]);

  const checks = useMemo(() => Object.fromEntries(items.map((it) => [it.id, it.expr.trim() ? checkJsonPath(it.expr) : null])), [items]);

  useEffect(() => {
    if (!client || !ok) { setRes(null); return; }
    setBusy(true);
    const t = setTimeout(() => {
      client.call('extract', { slot: 'main', items, format, single, key: 'extract' }, 'extract')
        .then((r) => { setRes(r); setError(''); setBusy(false); })
        .catch((e) => { if (!isSuperseded(e)) { setRes(null); setError(String(e.message ?? e)); setBusy(false); } });
    }, 250);
    return () => clearTimeout(t);
  }, [client, ok, items, format, single, doc.version]);

  const remember = (expr) => {
    const e = expr.trim();
    if (!e || checkJsonPath(e)) return;
    const next = [e, ...readHistory().filter((h) => h !== e)].slice(0, 30);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch { /* storage full */ }
    setHistory(next);
  };
  const patch = (id, p) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...p } : it)));
  const outputs = useMemo(() => { const m = {}; let i = 0; for (const it of items) { if (!it.off && it.expr.trim()) m[it.id] = res?.outputs?.[i++]; } return m; }, [items, res]);
  const ext = FORMAT_EXT[format];

  return (
    <PanelGroup direction="horizontal" autoSaveId="devvy:json-path-extract" className="h-full">
      <Panel defaultSize={30} minSize={15}><JsonSource doc={doc} client={client} sample={SAMPLE_ORDERS} /></Panel>
      <Handle />
      <Panel defaultSize={34} minSize={22}>
        <div className="flex h-full min-h-0 flex-col bg-panel">
          <PaneHead title="Expressions" right={<>
            <PickMenu label="Examples" items={JSONPATH_EXAMPLES.map((e) => ({ value: e.expr, label: e.label }))} onPick={(expr) => setItems((l) => [...l, newItem(expr, `result${l.length + 1}`)])} />
            {history.length > 0 && <PickMenu label="History" items={history.map((h) => ({ value: h, label: h }))} onPick={(expr) => setItems((l) => [...l, newItem(expr, `result${l.length + 1}`)])} />}
          </>} />
          <div className="scroll-thin min-h-0 flex-1 space-y-2 overflow-auto p-2">
            {items.map((it) => {
              const bad = checks[it.id]; const out = outputs[it.id]; const err = bad?.message ?? out?.error;
              return (
                <div key={it.id} className={cn('rounded-lg border border-line bg-panel p-2', it.off && 'opacity-60')}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Switch checked={!it.off} onChange={(v) => patch(it.id, { off: !v })} />
                    <TextInput value={it.name} onChange={(e) => patch(it.id, { name: e.target.value })} placeholder="name" className="w-[110px] shrink-0" aria-label="Output name" />
                    <Select value={it.as} onChange={(v) => patch(it.id, { as: v })} choices={AS} className="w-[112px] shrink-0" />
                    <label className="flex items-center gap-1 whitespace-nowrap text-2xs text-fg-muted" title="Return the first match instead of a list"><Switch checked={it.first} onChange={(v) => patch(it.id, { first: v })} />First only</label>
                    <span className="flex-1" />
                    {out && !err && <Badge tone={out.count ? 'accent' : 'muted'}>{out.count.toLocaleString()}</Badge>}
                    <IconButton label="Remove" icon="Trash" disabled={items.length === 1} onClick={() => setItems((l) => l.filter((x) => x.id !== it.id))} />
                  </div>
                  <TextInput value={it.expr} onChange={(e) => patch(it.id, { expr: e.target.value })} onBlur={() => remember(it.expr)}
                    onKeyDown={(e) => { if (e.key === 'Enter') remember(it.expr); }}
                    placeholder="$.items[*].name" aria-label="JSONPath expression" className={cn('mt-1.5 font-mono', err && 'border-danger/60')} />
                  {err ? <div className="mt-1 text-2xs text-danger">{err}</div>
                    : out ? <div className="mt-1 truncate font-mono text-2xs text-fg-subtle" title={out.sample}>{out.sample}</div> : null}
                </div>
              );
            })}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <Button onClick={() => setItems((l) => [...l, newItem('', `result${l.length + 1}`)])}><Icon name="Plus" size={13} />Add expression</Button>
              <label className="flex items-center gap-1.5 whitespace-nowrap text-2xs text-fg-muted" title="With one expression, output its result directly instead of an object with one key"><Switch checked={single} onChange={setSingle} />Unwrap single</label>
            </div>
            <p className="text-2xs text-fg-subtle">
              Full JSONPath: filters <code className="font-mono">[?(@.price &gt; 10)]</code>, recursive descent <code className="font-mono">..</code>, slices <code className="font-mono">[0:5]</code>, unions <code className="font-mono">['a','b']</code>.
              Each expression becomes one key of the output, named as you set it.
            </p>
          </div>
        </div>
      </Panel>
      <Handle />
      <Panel defaultSize={36} minSize={20}>
        <OutputPane client={client} result={res} error={ok ? error : ''} busy={busy} filename={`extract.${ext.ext}`} type={ext.type} language={ext.language}
          head={<>
            <FitTabs className="min-w-[80px] flex-1" value={format} onChange={setFormat} items={FORMATS} aria-label="Output format" />
          </>} />
      </Panel>
    </PanelGroup>
  );
}

export default JSONPathExtract;

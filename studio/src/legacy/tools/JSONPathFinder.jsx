import React, { useEffect, useState } from 'react';
import { Badge, Handle, Icon, Note, PaneHead, Panel, PanelGroup, TextInput, cn, copyText } from '@/kit';
import { JsonSource, OutputPane, PathCard, PickMenu, persistable, useJsonClient, useJsonDoc, usePersist } from '@/json/ui';
import { DEFAULT_VIEW, TreePane } from '@/json/TreePane';
import { checkJsonPath, toJsonPath, toPointer } from '@/json/core';
import { isSuperseded } from '@/json/client';
import { JSONPATH_EXAMPLES, SAMPLE_ORDERS } from '@/json/samples';

/**
 * JSON Path Finder: find where something lives. Click a node (or search for a key or value)
 * to get its JSONPath, JSON Pointer and JavaScript accessor, and test an expression to see
 * exactly which nodes it selects. To pull data out with several expressions, use the Extract mode of JSON Path.
 */
function JSONPathFinder({ tab, setTabs }) {
  const client = useJsonClient();
  const doc = useJsonDoc(client, 'main', tab.data?.input ?? SAMPLE_ORDERS);
  const persist = usePersist(tab, setTabs);
  const [view, setView] = useState({ ...DEFAULT_VIEW, ...(tab.data?.view ?? {}) });
  const [picked, setPicked] = useState(null);
  const [expr, setExpr] = useState(tab.data?.path && tab.data.path !== '$..' ? tab.data.path : '$.orders[?(@.total > 100)].customer.name');
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = !!doc.info?.ok;

  useEffect(() => { persist({ input: persistable(doc.text), path: expr, view: { ...view, q: '' } }); }, [doc.text, expr, view, persist]);
  useEffect(() => { setPicked(null); }, [doc.version]);

  useEffect(() => {
    if (!client || !ok) { setRes(null); setError(''); return; }
    const bad = checkJsonPath(expr);
    if (bad) { setRes(null); setError(bad.message); return; }
    setBusy(true);
    const t = setTimeout(() => {
      client.call('query', { slot: 'main', expr, key: 'finder' }, 'query')
        .then((r) => { setRes(r); setError(''); setBusy(false); })
        .catch((e) => { if (!isSuperseded(e)) { setRes(null); setError(String(e.message ?? e)); setBusy(false); } });
    }, 200);
    return () => clearTimeout(t);
  }, [client, ok, expr, doc.version]);

  const [reveal, setReveal] = useState(null);
  const pick = (path) => { setPicked(path); setReveal({ path }); };

  return (
    <PanelGroup direction="horizontal" autoSaveId="devvy:json-path-finder" className="h-full">
      <Panel defaultSize={28} minSize={15}><JsonSource doc={doc} client={client} sample={SAMPLE_ORDERS} /></Panel>
      <Handle />
      <Panel defaultSize={36} minSize={20}>
        <TreePane client={client} doc={doc} view={view} onView={(p) => setView((v) => ({ ...v, ...p }))} title="Click a node"
          selected={picked ? toPointer(picked) : null} onSelect={(path) => setPicked(path)} reveal={reveal} />
      </Panel>
      <Handle />
      <Panel defaultSize={36} minSize={20}>
        <PanelGroup direction="vertical" autoSaveId="devvy:json-path-finder:right">
          <Panel defaultSize={30} minSize={15}>
            <div className="flex h-full min-h-0 flex-col bg-panel">
              <PaneHead title="Path of the picked node" />
              <div className="scroll-thin min-h-0 flex-1 overflow-auto p-2">
                {picked
                  ? <>
                      <PathCard path={picked} />
                      <button type="button" className="mt-2 text-2xs text-accent hover:underline" onClick={() => setExpr(toJsonPath(picked))}>Use this path in the tester below</button>
                    </>
                  : <Note>Click a row in the tree, or search for a key or value, to get its path in four notations.</Note>}
              </div>
            </div>
          </Panel>
          <Handle vertical />
          <Panel defaultSize={70} minSize={20}>
            <div className="flex h-full min-h-0 flex-col bg-panel">
              <PaneHead title="Test an expression" right={
                <PickMenu label="Examples" items={JSONPATH_EXAMPLES.map((e) => ({ value: e.expr, label: e.label }))} onPick={setExpr} />
              }>
                {res && !error && <Badge tone="accent">{res.count.toLocaleString()} {res.count === 1 ? 'match' : 'matches'}</Badge>}
              </PaneHead>
              <div className="shrink-0 border-b border-line p-2">
                <TextInput value={expr} onChange={(e) => setExpr(e.target.value)} placeholder="$.items[?(@.price > 10)].name" aria-label="JSONPath expression"
                  className={cn('font-mono', error && ok && 'border-danger/60')} />
                {error && ok && <div className="mt-1 text-2xs text-danger">{error}</div>}
              </div>
              <div className="min-h-0 flex-1">
                <PanelGroup direction="vertical">
                  <Panel defaultSize={40} minSize={15}>
                    <div className="scroll-thin h-full overflow-auto">
                      {res?.rows?.length ? res.rows.map((r, i) => (
                        <button key={i} type="button" onClick={() => pick(r.segs)} title="Show in the tree"
                          className="group flex h-6 w-full items-center gap-2 border-b border-line px-3 text-left font-mono text-xs hover:bg-hover">
                          <span className="shrink-0 text-fg">{r.path}</span>
                          <span className="min-w-0 flex-1 truncate text-fg-subtle">{r.preview}</span>
                          <span className="hidden shrink-0 text-fg-subtle group-hover:block" onClick={(e) => { e.stopPropagation(); copyText(r.path, 'Path copied'); }}><Icon name="Copy" size={12} /></span>
                        </button>
                      )) : <div className="p-3 text-xs text-fg-subtle">{ok ? 'The paths of the matching nodes are listed here.' : 'Add valid JSON first.'}</div>}
                      {res && res.count > res.rows.length && <div className="px-3 py-1 text-2xs text-fg-subtle">First {res.rows.length} of {res.count.toLocaleString()} paths. The values pane below holds all of them.</div>}
                    </div>
                  </Panel>
                  <Handle vertical />
                  <Panel defaultSize={60} minSize={15}>
                    <OutputPane title="Matched values" client={client} result={error ? null : res} busy={busy} filename="matches.json" />
                  </Panel>
                </PanelGroup>
              </div>
            </div>
          </Panel>
        </PanelGroup>
      </Panel>
    </PanelGroup>
  );
}

export default JSONPathFinder;

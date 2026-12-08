import React, { useEffect, useRef, useState } from 'react';
import { Badge, Button, Field, Handle, Icon, IconButton, Note, PaneHead, Panel, PanelGroup, FitTabs, Segmented, Select, Switch, TextInput } from '@/kit';
import { JsonSource, OutputPane, PathInput, persistable, useJsonClient, useJsonDoc, usePersist } from '@/json/ui';
import { AGG_FNS, FORMAT_EXT } from '@/json/core';
import { isSuperseded } from '@/json/client';

const STRATEGIES = [
  { value: 'concat', label: 'One array (concatenate)' }, { value: 'deep', label: 'Deep merge' }, { value: 'shallow', label: 'Shallow merge (top-level keys)' },
  { value: 'keyed', label: 'One object, a key per input' }, { value: 'group', label: 'Group items by a field' }, { value: 'join', label: 'Join arrays on a key' },
];
const ARRAYS = [
  { value: 'concat', label: 'Concatenate' }, { value: 'union', label: 'Union (no duplicates)' }, { value: 'byKey', label: 'Merge items by key' },
  { value: 'byIndex', label: 'Merge items by position' }, { value: 'replace', label: 'Replace' },
];
const JOINS = [{ value: 'inner', label: 'Inner' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'full', label: 'Full' }];
const FORMATS = [{ value: 'json', label: 'JSON' }, { value: 'min', label: 'Minified' }, { value: 'ndjson', label: 'NDJSON' }, { value: 'csv', label: 'CSV' }];
const V1_TYPE = { array: 'concat', merge: 'shallow', 'deep-merge': 'deep' };
const SAMPLES = [
  JSON.stringify([{ id: 1, name: 'Ada', team: 'core', score: 91 }, { id: 2, name: 'Grace', team: 'core', score: 84 }], null, 2),
  JSON.stringify([{ id: 2, name: 'Grace', team: 'core', score: 88, lead: true }, { id: 3, name: 'Alan', team: 'research', score: 77 }], null, 2),
];
let seq = 0;
const newInput = (text = '') => ({ id: `in${Date.now().toString(36)}${seq++}`, text });

/**
 * JSON Aggregator: combine any number of JSON documents (concatenate, merge, group, join) and,
 * optionally, aggregate the combined records (count, sum, average and so on, per group).
 */
function JSONAggregator({ tab, setTabs }) {
  const client = useJsonClient();
  const persist = usePersist(tab, setTabs);
  const [inputs, setInputs] = useState(() => {
    const old = Array.isArray(tab.data?.inputs) ? tab.data.inputs.map((i) => newInput(typeof i === 'string' ? i : i?.text ?? i?.content ?? '')) : [];
    return old.length ? old : SAMPLES.map((s) => newInput(s));
  });
  const [states, setStates] = useState({});
  const [spec, setSpec] = useState(() => ({ strategy: V1_TYPE[tab.data?.type] ?? 'deep', arrays: 'byKey', key: 'id', rightKey: '', joinType: 'inner', prefer: 'last', dedupe: false, ...(tab.data?.spec ?? {}) }));
  const [agg, setAgg] = useState(() => tab.data?.agg ?? { on: false, groupBy: 'team', metrics: [{ fn: 'count', path: '', as: 'members' }, { fn: 'avg', path: 'score', as: 'avgScore' }], sortBy: '', desc: false });
  const [format, setFormat] = useState(tab.data?.format ?? 'json');
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState([]);
  const fileRef = useRef(null);
  const pendingFiles = useRef(new Map());

  const onState = (id, s) => setStates((prev) => (prev[id] && prev[id].text === s.text && prev[id].ok === s.ok && prev[id].version === s.version && prev[id].name === s.name ? prev : { ...prev, [id]: s }));
  const versions = inputs.map((i) => `${i.id}:${states[i.id]?.version ?? 0}:${states[i.id]?.ok ? 1 : 0}`).join(',');
  const valid = inputs.filter((i) => states[i.id]?.ok);

  useEffect(() => {
    const texts = inputs.map((i) => persistable(states[i.id]?.text ?? i.text));
    persist({ inputs: texts.reduce((n, t) => n + t.length, 0) <= 400_000 ? texts.map((text) => ({ text })) : [], spec, agg, format });
  }, [inputs, states, spec, agg, format, persist]);

  useEffect(() => {
    if (!client) return;
    if (!valid.length) { setRes(null); setError(''); return; }
    setBusy(true);
    const named = inputs.filter((i) => states[i.id]?.ok).map((i) => ({ slot: i.id, name: (states[i.id]?.name || `input${inputs.indexOf(i) + 1}`).replace(/\.[^.]+$/, '') }));
    const then = agg.on ? { groupBy: agg.groupBy.split(',').map((s) => s.trim()).filter(Boolean), metrics: agg.metrics, sortBy: agg.sortBy, desc: agg.desc } : undefined;
    const t = setTimeout(() => {
      client.call('merge', { inputs: named, spec, then, format, key: 'merge' }, 'merge')
        .then((r) => { setRes(r); setError(''); setBusy(false); })
        .catch((e) => { if (!isSuperseded(e)) { setRes(null); setError(String(e.message ?? e)); setBusy(false); } });
      client.call('mergedFields', { inputs: named, spec }, 'mergedFields').then(setFields, () => {});
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, versions, spec, agg, format]);

  const addFiles = (files) => {
    const empty = inputs.filter((i) => !(states[i.id]?.text ?? i.text).trim() && !pendingFiles.current.has(i.id));
    const added = [];
    files.forEach((f, n) => {
      let target = empty[n];
      if (!target) { target = newInput(); added.push(target); }
      pendingFiles.current.set(target.id, f);
    });
    if (added.length) setInputs((l) => [...l, ...added]);
    setFileTick((t) => t + 1);
  };
  const [fileTick, setFileTick] = useState(0);
  const up = (p) => setSpec((s) => ({ ...s, ...p }));
  const upAgg = (p) => setAgg((a) => ({ ...a, ...p }));
  const ext = FORMAT_EXT[format];
  const needsKey = spec.strategy === 'group' || spec.strategy === 'join' || (spec.strategy === 'deep' && spec.arrays === 'byKey');

  return (
    <PanelGroup direction="horizontal" autoSaveId="devvy:json-aggregator" className="h-full">
      <Panel defaultSize={36} minSize={18}>
        <div className="flex h-full min-h-0 flex-col bg-panel">
          <PaneHead title="Inputs" right={<>
            <Button variant="ghost" onClick={() => fileRef.current?.click()}><Icon name="FolderOpen" size={13} />Open files</Button>
            <Button variant="ghost" onClick={() => setInputs((l) => [...l, newInput()])}><Icon name="Plus" size={13} />Add</Button>
          </>}>
            <span className="text-2xs text-fg-subtle">{valid.length} of {inputs.length} valid</span>
          </PaneHead>
          <input ref={fileRef} type="file" multiple accept=".json,.jsonl,.ndjson,.jsonc,.txt,application/json" className="hidden"
            onChange={(e) => { const fs = [...(e.target.files ?? [])]; if (fs.length) addFiles(fs); e.target.value = ''; }} />
          <div className="min-h-0 flex-1">
            <PanelGroup direction="vertical">
              {inputs.map((input, i) => (
                <React.Fragment key={input.id}>
                  {i > 0 && <Handle vertical />}
                  <Panel minSize={8} order={i} id={input.id}>
                    <InputPane client={client} input={input} index={i} onState={onState} canRemove={inputs.length > 1} addFiles={addFiles}
                      file={pendingFiles.current.get(input.id)} fileTick={fileTick} onFileTaken={() => pendingFiles.current.delete(input.id)}
                      onRemove={() => { setInputs((l) => l.filter((x) => x.id !== input.id)); setStates((s) => { const n = { ...s }; delete n[input.id]; return n; }); }} />
                  </Panel>
                </React.Fragment>
              ))}
            </PanelGroup>
          </div>
        </div>
      </Panel>
      <Handle />
      <Panel defaultSize={26} minSize={18}>
        <div className="flex h-full min-h-0 flex-col bg-panel">
          <PaneHead title="Combine" />
          <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-auto p-2.5">
            <Field label="How to combine"><Select value={spec.strategy} onChange={(strategy) => up({ strategy })} choices={STRATEGIES} /></Field>
            {spec.strategy === 'deep' && <Field label="When both sides have an array"><Select value={spec.arrays} onChange={(arrays) => up({ arrays })} choices={ARRAYS} /></Field>}
            {needsKey && <Field label={spec.strategy === 'join' ? 'Key field (first input)' : 'Key field'} hint={spec.strategy === 'deep' ? 'Array items with the same key are merged into one record.' : undefined}>
              <PathInput value={spec.key} onChange={(key) => up({ key })} fields={fields} listId="devvy-json-agg-fields" placeholder="id" /></Field>}
            {spec.strategy === 'join' && <>
              <Field label="Key field in the other inputs" hint="Leave empty when it has the same name."><PathInput value={spec.rightKey} onChange={(rightKey) => up({ rightKey })} fields={fields} listId="devvy-json-agg-fields" placeholder="same as above" /></Field>
              <Field label="Join type"><Segmented className="flex-wrap" value={spec.joinType} onChange={(joinType) => up({ joinType })} items={JOINS} /></Field>
            </>}
            {(spec.strategy === 'deep' || spec.strategy === 'shallow' || spec.strategy === 'join') && (
              <Field label="When values conflict"><Segmented className="flex-wrap" value={spec.prefer} onChange={(prefer) => up({ prefer })} items={[{ value: 'last', label: 'Last input wins' }, { value: 'first', label: 'First input wins' }]} /></Field>
            )}
            {spec.strategy === 'concat' && <label className="flex items-center gap-1.5 text-xs text-fg-muted"><Switch checked={spec.dedupe} onChange={(dedupe) => up({ dedupe })} />Remove duplicate items</label>}

            <div className="flex items-center justify-between border-t border-line pt-3">
              <span className="eyebrow">Then aggregate</span>
              <Switch checked={agg.on} onChange={(on) => upAgg({ on })} />
            </div>
            {agg.on && <>
              <Field label="Group by" hint="One or more fields, comma separated. Empty gives one row of totals."><PathInput value={agg.groupBy} onChange={(groupBy) => upAgg({ groupBy })} fields={fields} listId="devvy-json-agg-fields" placeholder="team, country" /></Field>
              <div className="space-y-1.5">
                <div className="text-2xs font-medium text-fg-muted">Values</div>
                {agg.metrics.map((m, i) => {
                  const set = (p) => upAgg({ metrics: agg.metrics.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                  return (
                    <div key={i} className="flex items-center gap-1.5">
                      <Select value={m.fn} onChange={(fn) => set({ fn })} choices={AGG_FNS} className="w-[118px] shrink-0" />
                      <PathInput value={m.path ?? ''} onChange={(path) => set({ path })} fields={fields} listId="devvy-json-agg-fields" placeholder={m.fn === 'count' ? 'all records' : 'field'} />
                      <TextInput value={m.as ?? ''} onChange={(e) => set({ as: e.target.value })} placeholder="name" className="w-[84px] shrink-0" aria-label="Output name" />
                      <IconButton label="Remove" icon="X" onClick={() => upAgg({ metrics: agg.metrics.filter((_, j) => j !== i) })} />
                    </div>
                  );
                })}
                <Button variant="ghost" onClick={() => upAgg({ metrics: [...agg.metrics, { fn: 'sum', path: '', as: '' }] })}><Icon name="Plus" size={13} />Value</Button>
              </div>
              <div className="flex items-end gap-2">
                <Field label="Sort groups by" className="flex-1"><TextInput value={agg.sortBy} onChange={(e) => upAgg({ sortBy: e.target.value })} placeholder="output name" className="font-mono" /></Field>
                <label className="flex h-7 items-center gap-1.5 text-xs text-fg-muted"><Switch checked={agg.desc} onChange={(desc) => upAgg({ desc })} />Descending</label>
              </div>
            </>}

            {res && !error && <Note tone={res.conflictCount ? 'warn' : 'muted'}>{res.note}</Note>}
            {res?.conflicts?.length > 0 && (
              <div className="rounded-lg border border-line">
                <div className="flex h-7 items-center justify-between border-b border-line px-2">
                  <span className="eyebrow">Conflicts</span><Badge tone="warn">{res.conflictCount.toLocaleString()}</Badge>
                </div>
                <div className="scroll-thin max-h-56 overflow-auto">
                  {res.conflicts.slice(0, 200).map((c, i) => (
                    <div key={i} className="border-b border-line px-2 py-1 font-mono text-2xs last:border-0">
                      <div className="truncate text-fg" title={c.path}>{c.path}</div>
                      <div className="truncate text-ok" title={JSON.stringify(c.kept)}>kept {JSON.stringify(c.kept)}</div>
                      <div className="truncate text-fg-subtle" title={JSON.stringify(c.dropped)}>dropped {JSON.stringify(c.dropped)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </Panel>
      <Handle />
      <Panel defaultSize={38} minSize={20}>
        <OutputPane client={client} result={res} error={error} busy={busy} filename={`combined.${ext.ext}`} type={ext.type} language={ext.language}
          head={<FitTabs className="min-w-[80px] flex-1" value={format} onChange={setFormat} items={FORMATS} aria-label="Output format" />}
          />
      </Panel>
    </PanelGroup>
  );
}

/** One input pane. It keeps its own document in the worker and reports when it changes. */
function InputPane({ client, input, index, onState, onRemove, canRemove, addFiles, file, fileTick, onFileTaken }) {
  const doc = useJsonDoc(client, input.id, input.text);
  const report = useRef(onState); report.current = onState;
  useEffect(() => { report.current(input.id, { text: doc.text, ok: !!doc.info?.ok, version: doc.version, name: doc.name }); }, [input.id, doc.text, doc.info, doc.version, doc.name]);
  useEffect(() => { if (file && client) { doc.openFile(file); onFileTaken(); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [fileTick, client]);
  return (
    <div className="h-full" onDropCapture={(e) => { const fs = [...(e.dataTransfer?.files ?? [])]; if (fs.length > 1) { e.preventDefault(); e.stopPropagation(); addFiles(fs); } }}>
      <JsonSource doc={doc} client={client} title={`Input ${index + 1}`} compact onRemove={canRemove ? onRemove : undefined} />
    </div>
  );
}

export default JSONAggregator;

import React, { useEffect, useMemo, useState } from 'react';
import { Button, Field, Handle, Icon, IconButton, PaneHead, Panel, PanelGroup, FitTabs, Segmented, Select, Switch, TextInput, cn } from '@/kit';
import { JsonSource, OutputPane, PathInput, PickMenu, persistable, useFields, useJsonClient, useJsonDoc, usePersist } from '@/json/ui';
import { checkJsonPath, FORMAT_EXT, OPS, isGroup } from '@/json/core';
import { isSuperseded } from '@/json/client';
import { JSONPATH_EXAMPLES, SAMPLE_ORDERS } from '@/json/samples';

const FORMATS = [{ value: 'json', label: 'JSON' }, { value: 'min', label: 'Minified' }, { value: 'ndjson', label: 'NDJSON' }, { value: 'csv', label: 'CSV' }];
const TYPES = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null'].map((t) => ({ value: t, label: t }));
const OP_CHOICES = OPS.map((o) => ({ value: o.value, label: o.label }));
const ARGS = Object.fromEntries(OPS.map((o) => [o.value, o.args]));
let seq = 0;
const uid = () => `r${Date.now().toString(36)}${seq++}`;
const newRule = (path = '', op = 'eq', value = '') => ({ id: uid(), path, op, value, value2: '' });
const newGroup = (items = [newRule()]) => ({ id: uid(), mode: 'and', not: false, items });
const SAMPLE_ROOT = () => ({ id: 'root', mode: 'and', not: false, items: [newRule('status', 'eq', 'shipped'), newRule('total', 'gt', '100')] });
const split = (s) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Rules written with v1 of this tool were clean-up steps; carry the two that still apply. */
function fromV1(data) {
  const rules = Array.isArray(data?.rules) ? data.rules : [];
  return { removeNulls: rules.some((r) => r.type === 'remove-null' && r.enabled !== false) && !!data?.input, removeEmpty: rules.some((r) => r.type === 'remove-empty' && r.enabled !== false) };
}

function updateIn(group, id, fn) {
  if (group.id === id) return fn(group);
  return { ...group, items: group.items.map((x) => (x.id === id ? fn(x) : isGroup(x) ? updateIn(x, id, fn) : x)).filter(Boolean) };
}

function GroupEditor({ group, depth, fields, onChange, onRemove }) {
  const set = (id, fn) => onChange(updateIn(group, id, fn));
  return (
    <div className={cn('rounded-lg border border-line p-2', depth % 2 ? 'bg-raised' : 'bg-panel')}>
      <div className="mb-2 flex items-center gap-2">
        <Segmented value={group.mode} onChange={(mode) => onChange({ ...group, mode })} items={[{ value: 'and', label: 'All of (AND)' }, { value: 'or', label: 'Any of (OR)' }]} />
        <label className="flex items-center gap-1.5 text-2xs text-fg-muted"><Switch checked={!!group.not} onChange={(not) => onChange({ ...group, not })} />Not</label>
        <span className="flex-1" />
        {onRemove && <IconButton label="Remove group" icon="Trash" onClick={onRemove} />}
      </div>
      <div className="space-y-1.5">
        {group.items.map((it) => isGroup(it) ? (
          <GroupEditor key={it.id} group={it} depth={depth + 1} fields={fields} onChange={(g) => set(it.id, () => g)} onRemove={() => set(it.id, () => null)} />
        ) : (
          <div key={it.id} className={cn('flex flex-wrap items-center gap-1.5', it.off && 'opacity-50')}>
            <Switch checked={!it.off} onChange={(v) => set(it.id, (r) => ({ ...r, off: !v }))} />
            <PathInput value={it.path} onChange={(v) => set(it.id, (r) => ({ ...r, path: v }))} fields={fields} listId="devvy-json-filter-fields" className="!w-[150px]" placeholder="field or a.b[*].c" />
            <Select value={it.op} onChange={(v) => set(it.id, (r) => ({ ...r, op: v }))} choices={OP_CHOICES} className="w-[136px] shrink-0" />
            {it.op === 'type'
              ? <Select value={it.value || 'string'} onChange={(v) => set(it.id, (r) => ({ ...r, value: v }))} choices={TYPES} className="w-[110px]" />
              : ARGS[it.op] >= 1 && <TextInput value={it.value ?? ''} onChange={(e) => set(it.id, (r) => ({ ...r, value: e.target.value }))} className="min-w-[90px] flex-1 font-mono"
                  placeholder={it.op === 'in' || it.op === 'nin' ? 'a, b, c' : it.op === 'regex' ? '^ab.*z$' : it.op === 'between' ? 'from' : 'value'} aria-label="Value" />}
            {ARGS[it.op] === 2 && <TextInput value={it.value2 ?? ''} onChange={(e) => set(it.id, (r) => ({ ...r, value2: e.target.value }))} className="min-w-[90px] flex-1 font-mono" placeholder="to" aria-label="Upper value" />}
            <IconButton label="Remove rule" icon="X" onClick={() => set(it.id, () => null)} />
          </div>
        ))}
        {!group.items.length && <div className="text-2xs text-fg-subtle">No rules: everything passes.</div>}
      </div>
      <div className="mt-2 flex gap-1.5">
        <Button onClick={() => onChange({ ...group, items: [...group.items, newRule()] })}><Icon name="Plus" size={13} />Rule</Button>
        {depth < 4 && <Button variant="ghost" onClick={() => onChange({ ...group, items: [...group.items, newGroup()] })}><Icon name="Plus" size={13} />Group</Button>}
      </div>
    </div>
  );
}

/**
 * JSON Filter: keep the records of an array (or the entries of an object) that pass a set of
 * rules with nested AND / OR groups, or a JSONPath expression; then pick fields, sort, remove
 * duplicates and page the result. Runs in a Web Worker.
 */
function JSONFilter({ tab, setTabs }) {
  const client = useJsonClient();
  const doc = useJsonDoc(client, 'main', tab.data?.input ?? SAMPLE_ORDERS);
  const persist = usePersist(tab, setTabs);
  const v1 = useMemo(() => fromV1(tab.data), []); // eslint-disable-line react-hooks/exhaustive-deps
  const saved = tab.data?.query;
  const [q, setQ] = useState(() => saved ?? {
    mode: 'rules', at: tab.data?.input ? '' : 'orders', root: tab.data?.input ? { id: 'root', mode: 'and', not: false, items: [] } : SAMPLE_ROOT(), expr: '$.orders[?(@.total > 100)]',
    caseSensitive: false, select: '', omit: '', sort: [], distinct: false, distinctBy: '', offset: 0, limit: 0, removeNulls: v1.removeNulls, removeEmpty: v1.removeEmpty,
  });
  const [format, setFormat] = useState(tab.data?.format ?? 'json');
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = !!doc.info?.ok;
  const fields = useFields(client, 'main', doc.version, q.mode === 'rules' ? q.at : '');
  const up = (p) => setQ((cur) => ({ ...cur, ...p }));

  useEffect(() => { persist({ input: persistable(doc.text), query: q, format }); }, [doc.text, q, format, persist]);

  useEffect(() => {
    if (!client || !ok) { setRes(null); setError(''); return; }
    if (q.mode === 'jsonpath') { const bad = checkJsonPath(q.expr); if (bad) { setRes(null); setError(bad.message); return; } }
    setBusy(true);
    const spec = { ...q, select: split(q.select), omit: split(q.omit), offset: Number(q.offset) || 0, limit: Number(q.limit) || 0 };
    const t = setTimeout(() => {
      client.call('filter', { slot: 'main', spec, format, key: 'filter' }, 'filter')
        .then((r) => { setRes(r); setError(''); setBusy(false); })
        .catch((e) => { if (!isSuperseded(e)) { setRes(null); setError(String(e.message ?? e)); setBusy(false); } });
    }, 250);
    return () => clearTimeout(t);
  }, [client, ok, q, format, doc.version]);

  const ext = FORMAT_EXT[format];
  const sorts = q.sort ?? [];

  return (
    <PanelGroup direction="horizontal" autoSaveId="devvy:json-filter" className="h-full">
      <Panel defaultSize={28} minSize={15}><JsonSource doc={doc} client={client} sample={SAMPLE_ORDERS} /></Panel>
      <Handle />
      <Panel defaultSize={38} minSize={24}>
        <div className="flex h-full min-h-0 flex-col bg-panel">
          <PaneHead title="Filter" right={q.mode === 'jsonpath' ? <PickMenu label="Examples" items={JSONPATH_EXAMPLES.map((e) => ({ value: e.expr, label: e.label }))} onPick={(expr) => up({ expr })} /> : null}>
            <Segmented value={q.mode} onChange={(mode) => up({ mode })} items={[{ value: 'rules', label: 'Rules' }, { value: 'jsonpath', label: 'JSONPath' }]} />
          </PaneHead>
          <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-auto p-2.5">
            {q.mode === 'rules' ? (
              <>
                <Field label="Filter the array at" hint="Path of the array (or object) whose items are tested. Leave empty when the document itself is the array.">
                  <PathInput value={q.at} onChange={(at) => up({ at })} fields={[]} listId="devvy-json-filter-at" placeholder="for example data.items" />
                </Field>
                <GroupEditor group={q.root} depth={0} fields={fields} onChange={(root) => up({ root })} />
                <p className="text-2xs text-fg-subtle">
                  Paths are relative to each item: <code className="font-mono">customer.country</code>, <code className="font-mono">items[*].sku</code> (any element), <code className="font-mono">tags[0]</code>.
                  Numbers and ISO dates compare by value. A rule on an array field passes when any element passes.
                </p>
              </>
            ) : (
              <Field label="JSONPath expression" hint="Runs against the whole document. Every match becomes one record of the result.">
                <TextInput value={q.expr} onChange={(e) => up({ expr: e.target.value })} className="font-mono" placeholder="$.items[?(@.price > 10)]" />
              </Field>
            )}

            <div className="eyebrow pt-1">Shape the result</div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Keep only these fields" hint="Comma separated. Empty keeps all."><TextInput value={q.select} onChange={(e) => up({ select: e.target.value })} className="font-mono" placeholder="id, customer.name" /></Field>
              <Field label="Remove these fields"><TextInput value={q.omit} onChange={(e) => up({ omit: e.target.value })} className="font-mono" placeholder="note, items[*].price" /></Field>
            </div>
            <div>
              <div className="mb-1 text-2xs font-medium text-fg-muted">Sort by</div>
              <div className="space-y-1.5">
                {sorts.map((s, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <PathInput value={s.path} onChange={(path) => up({ sort: sorts.map((x, j) => (j === i ? { ...x, path } : x)) })} fields={fields} listId="devvy-json-filter-fields" />
                    <Segmented value={s.dir} onChange={(dir) => up({ sort: sorts.map((x, j) => (j === i ? { ...x, dir } : x)) })} items={[{ value: 'asc', label: 'A to Z' }, { value: 'desc', label: 'Z to A' }]} />
                    <IconButton label="Remove sort" icon="X" onClick={() => up({ sort: sorts.filter((_, j) => j !== i) })} />
                  </div>
                ))}
                <Button variant="ghost" onClick={() => up({ sort: [...sorts, { path: '', dir: 'asc' }] })}><Icon name="Plus" size={13} />Sort field</Button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Skip first"><TextInput type="number" min={0} value={q.offset || ''} onChange={(e) => up({ offset: e.target.value })} placeholder="0" /></Field>
              <Field label="Limit"><TextInput type="number" min={0} value={q.limit || ''} onChange={(e) => up({ limit: e.target.value })} placeholder="no limit" /></Field>
              <Field label="Distinct by field"><PathInput value={q.distinctBy} onChange={(distinctBy) => up({ distinctBy })} fields={fields} listId="devvy-json-filter-fields" placeholder="optional" /></Field>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {[['distinct', 'Remove duplicate records'], ['caseSensitive', 'Match case'], ['removeNulls', 'Drop null values'], ['removeEmpty', 'Drop empty strings, arrays and objects']].map(([k, label]) => (
                <label key={k} className="flex items-center gap-1.5 text-xs text-fg-muted"><Switch checked={!!q[k]} onChange={(v) => up({ [k]: v })} />{label}</label>
              ))}
            </div>
          </div>
        </div>
      </Panel>
      <Handle />
      <Panel defaultSize={34} minSize={20}>
        <OutputPane client={client} result={res} error={ok ? error : ''} busy={busy} filename={`filtered.${ext.ext}`} type={ext.type} language={ext.language}
          head={<>
            <FitTabs className="min-w-[80px] flex-1" value={format} onChange={setFormat} items={FORMATS} aria-label="Output format" />
            {/* Looks like a badge but gives way (with an ellipsis) to the format chooser in a narrow pane. */}
            {res && !error && <span className="min-w-0 truncate rounded border border-accent/20 bg-accent/10 px-1.5 text-[10px] font-medium uppercase leading-4 tracking-wide text-accent"
              title={`${res.matched.toLocaleString()} of ${res.total.toLocaleString()} items match`}>{res.matched.toLocaleString()} of {res.total.toLocaleString()}</span>}
            {res && !error && res.returned !== res.matched && <span className="min-w-0 truncate text-2xs text-fg-subtle">{res.returned.toLocaleString()} returned</span>}
          </>} />
      </Panel>
    </PanelGroup>
  );
}

export default JSONFilter;

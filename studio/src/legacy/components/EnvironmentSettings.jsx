import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Badge, Button, Empty, Field, Icon, IconButton, MissingVars, Note, PaneHead, SecretInput, SecretNotice, Select, TextInput, Toolbar,
  cn, downloadText, inputCls, openScreen, openVariables, templateNames,
} from '@/kit';
import { connectionSecretsSecure, readConnections, resolveConnection, useConnections, useKeepSecrets, writeConnections } from '@/lib/connections';
import { ConfirmProvider, Modal, Spinner, useConfirm } from '@/devops/ui';
import { testS3Profile } from '@/devops/S3Profile';
import {
  CONNECTION_CATEGORIES, LLM_DEFAULT, LLM_PROVIDERS, connectionProblems, connectionTestRequest, describeTestStatus, exportConnections,
  newConnection, parseConnectionsImport, parseHeadersJson, secretState,
} from '@/devops/core';

const SCREEN_OF = { llm: 'openapi-to-tests', git: 'code-compare', kafka: 'kafka-topic-viewer', filebeat: 'filebeat-viewer', vector: 'vector-viewer', datasource: 'data-compare', execution: 'code-executor', s3: 's3-visualizer' };

/** Run the read-only check for a connection. Resolves {{variables}} first. */
async function runTest(cat, item) {
  const { value, missing } = resolveConnection(item);
  if (missing.length) return { ok: false, text: 'Some variables are not defined in the active environment.', missing };
  if (cat.id === 's3') {
    const r = await testS3Profile(value);
    return r.state === 'ok' ? { ok: true, text: `Connected. ${r.buckets} bucket${r.buckets === 1 ? '' : 's'} visible.` } : { ok: false, text: `${r.text} ${r.detail ?? ''}`.trim() };
  }
  const req = connectionTestRequest(cat.id, value);
  if (!req) return { ok: false, text: 'Fill in the URL (and for Git, the owner and name) first.' };
  try {
    const r = await fetch(req.url, { method: 'GET', headers: req.headers, signal: AbortSignal.timeout(8000) });
    return describeTestStatus(r.status, req.what);
  } catch (e) {
    return { ok: false, text: e?.name === 'TimeoutError' ? 'No answer within 8 seconds.' : 'No answer. The address is unreachable, or the server does not allow requests from this app (CORS); in that case the screen that uses it may still work if it goes through the backend.' };
  }
}

function TestResult({ result }) {
  if (!result) return null;
  if (result === 'running') return <span className="flex items-center gap-1.5 text-2xs text-fg-muted"><Spinner size={11} />Testing</span>;
  return <><Note tone={result.ok ? 'ok' : 'danger'}>{result.text}</Note>{result.missing && <MissingVars names={result.missing} />}</>;
}

function VariableHint() {
  return (
    <span>Any field accepts <code className="font-mono">{'{{variable}}'}</code> references, filled in from the active environment when the connection is used. <button type="button" className="underline" onClick={openVariables}>Open Variables</button></span>
  );
}

function FieldInput({ field, value, onChange }) {
  if (field.kind === 'secret') return <SecretInput value={String(value ?? '')} onChange={onChange} placeholder={field.placeholder} />;
  if (field.kind === 'select') return <Select value={String(value ?? field.def ?? '')} onChange={onChange} choices={field.choices.map((c) => ({ value: c, label: c }))} />;
  return <TextInput value={String(value ?? '')} onChange={(e) => onChange(field.kind === 'number' && /^\d+$/.test(e.target.value) ? Number(e.target.value) : e.target.value)}
    placeholder={field.placeholder} inputMode={field.kind === 'number' ? 'numeric' : undefined} className={field.kind === 'url' || field.kind === 'number' ? 'font-mono' : undefined} autoComplete="off" />;
}

/* ---------------------------------------------------------------------------------------- */

function LLMForm({ cat }) {
  const [stored, save] = useConnections(cat.key, {});
  const storedJson = JSON.stringify(stored && typeof stored === 'object' ? stored : {});
  const initial = useMemo(() => ({ ...LLM_DEFAULT, ...JSON.parse(storedJson) }), [storedJson]);
  const [form, setForm] = useState(initial);
  const [headersText, setHeadersText] = useState(() => (typeof initial.customHeaders === 'string' ? initial.customHeaders : Object.keys(initial.customHeaders ?? {}).length ? JSON.stringify(initial.customHeaders, null, 2) : ''));
  const [test, setTest] = useState(null);
  const configured = storedJson !== '{}';
  useEffect(() => { setForm(initial); }, [initial]);
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setTest(null); };
  const provider = LLM_PROVIDERS[form.provider] ?? LLM_PROVIDERS.custom;
  const headers = parseHeadersJson(headersText);
  const problems = [];
  if (!String(form.apiUrl ?? '').trim()) problems.push('API URL is empty.');
  if (!String(form.model ?? '').trim()) problems.push('Model is empty.');
  if (!headers.ok) problems.push(headers.error);
  const value = { ...form, temperature: Number(form.temperature) || 0, maxTokens: Number(form.maxTokens) || 0, customHeaders: headers.ok ? headers.value : {} };
  const dirty = JSON.stringify(value) !== JSON.stringify({ ...initial, customHeaders: typeof initial.customHeaders === 'string' ? {} : initial.customHeaders ?? {} });
  const canTest = !!connectionTestRequest('llm', resolveConnection(value).value);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3">
      {!configured && <Note tone="info">No provider is saved yet. The AI screens say so until one is.</Note>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Provider">
          <Select value={LLM_PROVIDERS[form.provider] ? form.provider : 'custom'} onChange={(p) => set({ provider: p, apiUrl: LLM_PROVIDERS[p].apiUrl, model: LLM_PROVIDERS[p].model, requestFormat: LLM_PROVIDERS[p].requestFormat })}
            choices={Object.entries(LLM_PROVIDERS).map(([v, p]) => ({ value: v, label: p.label }))} />
        </Field>
        <Field label="Model"><TextInput value={form.model ?? ''} onChange={(e) => set({ model: e.target.value })} placeholder={provider.model || 'model name'} className="font-mono" /></Field>
        <Field label="API URL" className="col-span-2"><TextInput value={form.apiUrl ?? ''} onChange={(e) => set({ apiUrl: e.target.value })} placeholder="https://api.openai.com/v1" className="font-mono" /></Field>
        <Field label="API key" className="col-span-2" hint={provider.needsKey ? 'A value (kept in memory) or a secret {{variable}}, for example {{openai_api_key}}.' : 'Not needed for a local model. Leave empty.'}>
          <SecretInput value={form.apiKey ?? ''} onChange={(v) => set({ apiKey: v })} placeholder="Key or {{variable}}" />
        </Field>
        <Field label="Temperature" hint="0 to 2. Lower is more repeatable."><TextInput type="number" min={0} max={2} step={0.1} value={form.temperature ?? ''} onChange={(e) => set({ temperature: e.target.value })} /></Field>
        <Field label="Max output tokens"><TextInput type="number" min={1} step={1} value={form.maxTokens ?? ''} onChange={(e) => set({ maxTokens: e.target.value })} /></Field>
        {form.provider === 'custom' && <>
          <Field label="Request format" className="col-span-2" hint="Which API shape the endpoint speaks. Ollama, LM Studio, vLLM and LocalAI offer an OpenAI-compatible endpoint.">
            <Select value={form.requestFormat ?? 'openai'} onChange={(v) => set({ requestFormat: v })} choices={[{ value: 'openai', label: 'OpenAI compatible (chat/completions)' }, { value: 'anthropic', label: 'Anthropic (messages)' }, { value: 'ollama', label: 'Ollama (api/chat)' }, { value: 'azure', label: 'Azure OpenAI' }]} />
          </Field>
          <Field label="Extra headers (JSON object)" className="col-span-2" hint={headers.ok ? 'Sent with every request. Authorization-style headers are treated as secrets.' : headers.error}>
            <textarea value={headersText} onChange={(e) => { setHeadersText(e.target.value); setTest(null); }} rows={4} spellCheck={false} placeholder={'{\n  "X-Team": "qa"\n}'}
              className={cn(inputCls, 'h-auto resize-y py-1.5 font-mono leading-5', !headers.ok && 'border-danger/60')} />
          </Field>
        </>}
      </div>
      {problems.length > 0 && <Note tone="warn">{problems.join(' ')}</Note>}
      <div className="flex items-center gap-2">
        <Button variant="primary" disabled={problems.length > 0 || (!dirty && configured)} onClick={() => { save(value); toast.success('Provider saved'); }}><Icon name="Save" size={13} />Save</Button>
        <Button disabled={!canTest || test === 'running'} onClick={async () => { setTest('running'); setTest(await runTest(cat, value)); }}><Icon name="PlugZap" size={13} />Test</Button>
        {!canTest && <span className="text-2xs text-fg-subtle">{form.provider === 'azure' || form.requestFormat === 'azure' ? 'No free read-only check exists for Azure OpenAI.' : 'Enter the URL (and key) to test.'}</span>}
        {configured && <Button variant="danger" className="ml-auto" onClick={() => { save({}); setHeadersText(''); toast.success('Provider removed'); }}>Remove</Button>}
      </div>
      <TestResult result={test} />
      <span className="text-2xs text-fg-subtle">The test lists the provider's models (a free, read-only request). No prompt is sent.</span>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------- */

function ListForm({ cat }) {
  const confirm = useConfirm();
  const [stored, save] = useConnections(cat.key, []);
  const items = Array.isArray(stored) ? stored : [];
  const [draft, setDraft] = useState(null);
  const [isNew, setIsNew] = useState(false);
  const [tests, setTests] = useState({});
  const [draftTest, setDraftTest] = useState(null);
  const secretIds = cat.fields.filter((f) => f.kind === 'secret').map((f) => f.id);
  const problems = draft ? connectionProblems(cat, draft, items) : [];
  const names = draft ? templateNames(JSON.stringify(draft)) : [];

  const open = (item) => { setDraft({ ...item }); setIsNew(false); setDraftTest(null); };
  const add = () => { setDraft(newConnection(cat)); setIsNew(true); setDraftTest(null); };
  const commit = () => {
    const clean = { ...draft, name: String(draft.name).trim() };
    for (const f of cat.fields) if (typeof clean[f.id] === 'string' && f.kind !== 'secret') clean[f.id] = clean[f.id].trim();
    save(isNew ? [...items, clean] : items.map((x) => (x.id === clean.id ? clean : x)));
    setDraft(null);
    toast.success('Connection saved');
  };
  const remove = async (item) => {
    if (!(await confirm({ title: 'Delete this connection?', danger: true, confirmLabel: 'Delete', subject: item.name || '(unnamed)', body: `${cat.usedBy} will no longer be able to use it.` }))) return;
    save(items.filter((x) => x.id !== item.id));
    setDraft(null);
  };
  const test = async (item) => { setTests((t) => ({ ...t, [item.id]: 'running' })); const r = await runTest(cat, item); setTests((t) => ({ ...t, [item.id]: r })); };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-2">
      <div className="flex items-center gap-2">
        <Button variant="primary" onClick={add}><Icon name="Plus" size={13} />Add {cat.id === 's3' ? 'profile' : 'connection'}</Button>
        <span className="text-2xs text-fg-subtle">{items.length} saved</span>
      </div>
      {items.length === 0 && (
        <div className="rounded-lg border border-dashed border-line"><Empty icon={cat.icon} title={`No ${cat.name.toLowerCase()} yet`} hint={`${cat.usedBy} shows a "not configured" state until one is added.`} /></div>
      )}
      {items.map((item) => {
        const st = secretState(item, secretIds);
        const t = tests[item.id];
        return (
          <div key={item.id} className="rounded-lg border border-line bg-panel">
            <div className="flex items-center gap-2 px-3 py-2">
              <Icon name={cat.icon} size={14} className="shrink-0 text-fg-subtle" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13px] font-medium text-fg">{item.name || '(unnamed)'}</span>
                  {item.type && <Badge>{item.type}</Badge>}
                  {secretIds.length > 0 && (st === 'variable' ? <Badge tone="accent">secret from variable</Badge> : st === 'typed' ? <Badge tone="warn">secret in memory</Badge> : <Badge>no secret set</Badge>)}
                </div>
                <div className="truncate font-mono text-2xs text-fg-subtle">{[item.owner && `${item.owner}/${item.name}`, item.apiUrl, item.endpoint || (cat.id === 's3' ? `Amazon S3 · ${item.region ?? ''}` : ''), item.host && `${item.host}${item.port ? `:${item.port}` : ''}`].filter(Boolean).join('  ·  ')}</div>
              </div>
              <Button className="h-6" disabled={t === 'running'} onClick={() => test(item)}>{t === 'running' ? <Spinner size={11} /> : <Icon name="PlugZap" size={12} />}Test</Button>
              <IconButton label="Edit" icon="Pencil" onClick={() => open(item)} />
              <IconButton label="Delete" icon="Trash2" className="hover:text-danger" onClick={() => remove(item)} />
            </div>
            {t && t !== 'running' && <div className="flex flex-col gap-1.5 border-t border-line p-2"><TestResult result={t} /></div>}
          </div>
        );
      })}

      <Modal open={!!draft} onClose={() => setDraft(null)} title={`${isNew ? 'New' : 'Edit'}: ${cat.name}`} wide
        footer={<>
          {!isNew && draft && <Button variant="danger" className="mr-auto" onClick={() => remove(draft)}><Icon name="Trash2" size={13} />Delete</Button>}
          <Button disabled={draftTest === 'running'} onClick={async () => { setDraftTest('running'); setDraftTest(await runTest(cat, draft)); }}><Icon name="PlugZap" size={13} />Test</Button>
          <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
          <Button variant="primary" disabled={problems.length > 0} onClick={commit}>Save</Button>
        </>}>
        {draft && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label={cat.id === 'git' ? 'Repository name' : 'Name'} className="col-span-2">
                <TextInput autoFocus value={draft.name ?? ''} onChange={(e) => { setDraft({ ...draft, name: e.target.value }); setDraftTest(null); }} placeholder={cat.id === 'git' ? 'my-repo' : 'A name you will recognise'} />
              </Field>
              {cat.fields.map((f) => (
                <Field key={f.id} label={f.label} hint={f.hint} className={f.kind === 'url' || f.kind === 'secret' ? 'col-span-2' : undefined}>
                  <FieldInput field={f} value={draft[f.id]} onChange={(v) => { setDraft({ ...draft, [f.id]: v }); setDraftTest(null); }} />
                </Field>
              ))}
            </div>
            {secretIds.length > 0 && <SecretNoticeForConnections />}
            {names.length > 0 && <span className="text-2xs text-fg-subtle">Uses variables: {names.map((n) => <code key={n} className="mr-1 font-mono">{`{{${n}}}`}</code>)}</span>}
            {problems.length > 0 && <Note tone="warn">{problems.join(' ')}</Note>}
            <TestResult result={draftTest} />
          </div>
        )}
      </Modal>
    </div>
  );
}

function SecretNoticeForConnections() {
  const [keep, setKeep] = useKeepSecrets();
  return <SecretNotice keep={keep} onKeep={setKeep} secure={connectionSecretsSecure()} what="Tokens, passwords and keys typed into connections" />;
}

/* ---------------------------------------------------------------------------------------- */

function EnvironmentSettingsInner() {
  const confirm = useConfirm();
  const [active, setActive] = useState('llm');
  const [keep, setKeep] = useKeepSecrets();
  const fileRef = useRef(null);
  const cat = CONNECTION_CATEGORIES.find((c) => c.id === active) ?? CONNECTION_CATEGORIES[0];
  // Subscribing to one key re-renders on any connection change, which keeps the counts current.
  useConnections(cat.key);
  const count = (c) => { const v = readConnections(c.key); return c.single ? (v && Object.keys(v).length ? 1 : 0) : Array.isArray(v) ? v.length : 0; };

  const doExport = () => downloadText(exportConnections((k) => readConnections(k)), 'devvy-connections.json', 'application/json');
  const doImport = async (file) => {
    if (!file) return;
    try {
      const { connections, count: n } = parseConnectionsImport(await file.text());
      const ok = await confirm({ title: 'Import connections?', confirmLabel: 'Import', body: `${n} connection${n === 1 ? '' : 's'} found. Each type in the file replaces the saved connections of the same type. Other types are left alone.`, subject: Object.entries(connections).map(([k, v]) => `${CONNECTION_CATEGORIES.find((c) => c.key === k)?.name ?? k}: ${Array.isArray(v) ? v.length : 1}`).join('\n') });
      if (!ok) return;
      for (const [k, v] of Object.entries(connections)) writeConnections(k, v);
      toast.success('Connections imported');
    } catch (e) { toast.error(e.message); }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar right={<>
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { void doImport(e.target.files?.[0]); e.target.value = ''; }} />
        <Button variant="ghost" onClick={() => fileRef.current?.click()}><Icon name="FileUp" size={13} />Import</Button>
        <Button variant="ghost" onClick={doExport}><Icon name="FileDown" size={13} />Export without secrets</Button>
      </>}>
        <span className="text-xs text-fg-muted">Endpoints and credentials used by the DevOps, data and AI screens.</span>
      </Toolbar>
      <div className="shrink-0 border-b border-line bg-panel px-3 py-1.5">
        <SecretNotice keep={keep} onKeep={setKeep} secure={connectionSecretsSecure()} what="Tokens, passwords and keys typed into connections" />
      </div>
      <div className="flex min-h-0 flex-1">
        <nav className="scroll-thin w-52 shrink-0 overflow-auto border-r border-line bg-panel py-1" aria-label="Connection types">
          {CONNECTION_CATEGORIES.map((c) => (
            <button key={c.id} type="button" onClick={() => setActive(c.id)} aria-current={active === c.id ? 'page' : undefined}
              className={cn('flex h-8 w-full items-center gap-2 px-3 text-left text-xs transition-colors', active === c.id ? 'bg-accent/10 font-medium text-accent' : 'text-fg-muted hover:bg-hover/60 hover:text-fg')}>
              <Icon name={c.icon} size={14} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{c.name}</span>
              <span className="tabular-nums text-2xs text-fg-subtle">{c.single ? (count(c) ? 'set' : '') : count(c) || ''}</span>
            </button>
          ))}
        </nav>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
          <PaneHead title={cat.name} right={<Button variant="ghost" className="h-6" onClick={() => openScreen(SCREEN_OF[cat.id])}>Open {cat.usedBy.split(',')[0]}<Icon name="ArrowUpRight" size={12} /></Button>}>
            <span className="truncate text-2xs text-fg-subtle">Used by {cat.usedBy}</span>
          </PaneHead>
          <div className="scroll-thin min-h-0 flex-1 overflow-auto p-4">
            <div className={cn('mx-auto mb-3 flex flex-col gap-1 text-xs text-fg-muted', cat.single ? 'max-w-2xl' : 'max-w-3xl')}>
              <span>{cat.about}</span>
              <span className="text-2xs text-fg-subtle"><VariableHint /></span>
            </div>
            {cat.single ? <LLMForm key={cat.id} cat={cat} /> : <ListForm key={cat.id} cat={cat} />}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function EnvironmentSettings() {
  return <ConfirmProvider><EnvironmentSettingsInner /></ConfirmProvider>;
}

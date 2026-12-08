import React, { useEffect, useMemo, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  Badge, CopyButton, DownloadButton, Empty, Handle, Icon, IconButton, Pane, PaneHead, Panel, PanelGroup, Segmented, Select, Switch, TextInput,
  cn, editorOptions, readOnlyEditorOptions,
} from '@/kit';
import { buildRequest, encodeBody, exampleFor, paramValue, pickBody, resolvedCurl, serverUrl, typeLabel, validateAgainst } from '@/apitools/openapi';
import { activeVars, useStore } from '~/state/store';
import { METHOD_CLASS, SpecPane, useSpec } from '@/apitools/SpecPane';
import { SAMPLE_SPEC } from '@/apitools/sample';
import { useTabData } from '@/observe/ui';

const opKey = (op) => `${op.method} ${op.path}`;
const show = (v) => (v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/**
 * Swagger Payload Builder. Lists the operations of an OpenAPI or Swagger document and builds an
 * example request for the chosen one: parameters, a body that is checked against the schema, and cURL.
 * The cURL command's {{baseUrl}}, {{token}}, {{apiKey}} and {{basicAuth}} are filled in from the active
 * environment's variables; names that are not defined are listed above the command.
 */
function SwaggerPayloadBuilder({ tab, setTabs, editorTheme }) {
  const [data, patch] = useTabData(tab, setTabs);
  const text = data.swaggerSpec ?? SAMPLE_SPEC;
  const state = useSpec(text);
  const [search, setSearch] = useState('');
  const [view, setView] = useState('body');
  const [bodyText, setBodyText] = useState('');
  const [check, setCheck] = useState(null);
  const [includeSecrets, setIncludeSecrets] = useState(false); // in memory only: off again when the tab is reopened
  const vars = useStore(activeVars);

  const requiredOnly = !!data.requiredOnly;
  const useExamples = data.useExamples !== false;
  const spec = state.parsed?.spec;
  const op = state.ops.find((o) => opKey(o) === data.opKey) ?? state.ops[0] ?? null;
  const body = op ? pickBody(op, data.contentType) : null;
  const opts = useMemo(() => ({ requiredOnly, useExamples }), [requiredOnly, useExamples]);
  const request = useMemo(() => (spec && op ? buildRequest(spec, op, { ...opts, contentType: body?.contentType }) : null), [spec, op, opts, body?.contentType]);
  const generated = request?.bodyText ?? '';
  const isJson = /json/i.test(body?.contentType ?? '');

  // A new operation or option gives a new generated body; edits start from it.
  useEffect(() => { setBodyText(generated); }, [generated]);

  // Check the body (as edited) against the schema.
  useEffect(() => {
    if (!spec || !body || !isJson || !bodyText.trim()) { setCheck(null); return undefined; }
    let cancelled = false;
    const t = setTimeout(async () => {
      let value;
      try { value = JSON.parse(bodyText); } catch (e) { if (!cancelled) setCheck({ valid: false, errors: [{ path: '', message: `The body is not valid JSON: ${e.message}` }] }); return; }
      const r = await validateAgainst(spec, body.schema, value).catch((e) => ({ valid: false, errors: [{ path: '', message: e.message }] }));
      if (!cancelled) setCheck(r);
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [spec, body, isJson, bodyText]);

  const edited = useMemo(() => {
    if (!request) return null;
    if (!body) return request;
    let value = bodyText;
    if (isJson) { try { value = JSON.parse(bodyText); } catch { value = request.body; } }
    return { ...request, body: value, bodyText: isJson ? encodeBody(body.contentType, value) : bodyText };
  }, [request, body, bodyText, isJson]);
  const base = spec ? serverUrl(spec) : '';
  const curlInfo = useMemo(() => (edited ? resolvedCurl(edited, op.security, vars, { includeSecrets }) : { text: '', missing: [], hidden: [], filled: [] }), [edited, op, vars, includeSecrets]);
  const curl = curlInfo.text;
  const response = useMemo(() => {
    if (!spec || !op) return null;
    const res = op.responses.find((r) => /^2/.test(r.status) && r.schema) ?? op.responses.find((r) => r.schema);
    return res ? { status: res.status, text: JSON.stringify(exampleFor(spec, res.schema, { useExamples, direction: 'response' }), null, 2) } : null;
  }, [spec, op, useExamples]);
  const filtered = state.ops.filter((o) => `${o.method} ${o.path} ${o.summary} ${o.id} ${o.tags.join(' ')}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <PanelGroup direction="horizontal" className="h-full min-h-0">
      <Panel defaultSize={30} minSize={15}>
        <SpecPane value={text} onChange={(v) => patch({ swaggerSpec: v })} state={state} editorTheme={editorTheme} />
      </Panel>
      <Handle />
      <Panel defaultSize={24} minSize={14}>
        <Pane title="Operations" head={<span className="text-2xs text-fg-subtle">{filtered.length}</span>}>
          <div className="flex h-full min-h-0 flex-col">
            <div className="border-b border-line p-2"><TextInput placeholder="Filter by path, method, tag or id" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <div className="scroll-thin min-h-0 flex-1 overflow-auto p-1">
              {filtered.map((o) => (
                <button key={opKey(o)} type="button" onClick={() => patch({ opKey: opKey(o), contentType: undefined })}
                  className={cn('flex w-full items-start gap-2 rounded-md px-2 py-1 text-left', op && opKey(op) === opKey(o) ? 'bg-accent/10' : 'hover:bg-hover')}>
                  <span className={cn('w-12 shrink-0 pt-px font-mono text-2xs font-semibold', METHOD_CLASS[o.method])}>{o.method}</span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate font-mono text-xs text-fg', o.deprecated && 'line-through opacity-60')}>{o.path}</span>
                    {o.summary && <span className="block truncate text-2xs text-fg-subtle">{o.summary}</span>}
                  </span>
                </button>
              ))}
              {!state.ops.length && <div className="p-3 text-xs text-fg-subtle">{state.error ? 'Fix the specification to list its operations.' : 'Operations of the specification appear here.'}</div>}
            </div>
          </div>
        </Pane>
      </Panel>
      <Handle />
      <Panel minSize={30}>
        {!op ? <div className="h-full bg-panel"><Empty icon="FileBraces" title="No operation selected" hint="Paste a specification on the left, then choose an operation." /></div> : (
          <div className="flex h-full min-h-0 flex-col bg-panel">
            <PaneHead title="Request" right={view === 'body' ? <>
              <IconButton label="Back to the generated body" icon="RotateCcw" disabled={bodyText === generated} onClick={() => setBodyText(generated)} />
              <CopyButton text={bodyText} disabled={!bodyText} /><DownloadButton text={bodyText} filename={`${op.id}.${isJson ? 'json' : 'txt'}`} disabled={!bodyText} />
            </> : view === 'curl' ? <><CopyButton text={curl} /><DownloadButton text={`${curl}\n`} filename={`${op.id}.sh`} /></>
              : view === 'response' ? <><CopyButton text={response?.text ?? ''} disabled={!response} /><DownloadButton text={response?.text ?? ''} filename={`${op.id}-response.json`} disabled={!response} /></>
              : <CopyButton text={() => JSON.stringify(op.parameters.map((p) => ({ name: p.name, in: p.in, required: p.required, value: paramValue(spec, p, opts) })), null, 2)} disabled={!op.parameters.length} />}>
              <div className="scroll-thin min-w-0 flex-1 overflow-x-auto" data-testid="swagger-views">
                <Segmented value={view} onChange={setView} items={[{ value: 'body', label: 'Body' }, { value: 'params', label: `Parameters (${op.parameters.length})` }, { value: 'curl', label: 'cURL' }, { value: 'response', label: 'Response example' }]} />
              </div>
            </PaneHead>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-3 py-1.5 text-xs">
              <span className="min-w-0 truncate font-mono"><span className={cn('font-semibold', METHOD_CLASS[op.method])}>{op.method}</span> <span className="text-fg">{op.path}</span></span>
              {op.deprecated && <Badge tone="warn">deprecated</Badge>}
              {op.security.map((s) => <Badge key={s.scheme}>{s.kind === 'bearer' ? 'bearer token' : s.kind === 'basic' ? 'basic auth' : s.kind.startsWith('apiKey') ? `API key: ${s.name}` : s.scheme}</Badge>)}
              <div className="flex-1" />
              <label className="flex items-center gap-1.5 text-fg-muted">Required fields only<Switch checked={requiredOnly} onChange={(v) => patch({ requiredOnly: v })} /></label>
              <label className="flex items-center gap-1.5 text-fg-muted">Use examples and defaults from the spec<Switch checked={useExamples} onChange={(v) => patch({ useExamples: v })} /></label>
              {op.bodies.length > 1 && <Select className="!w-56" value={body.contentType} onChange={(v) => patch({ contentType: v })} choices={op.bodies.map((b) => ({ value: b.contentType, label: b.contentType }))} />}
            </div>
            {view === 'body' ? (
              !body ? <Empty icon="FileBraces" title="This operation has no request body" hint="Its inputs are on the Parameters tab." /> : (
                <>
                  <div className="flex items-center gap-2 border-b border-line px-3 py-1 text-2xs">
                    <span className="font-mono text-fg-subtle">{body.contentType}{body.required ? ', required' : ', optional'}</span><div className="flex-1" />
                    {!isJson ? <span className="text-fg-subtle">Only JSON bodies are checked against the schema.</span>
                      : check === null ? null
                      : check.valid ? <span className="flex items-center gap-1 text-ok"><Icon name="CircleCheck" size={12} />Matches the schema</span>
                      : <span className="flex items-center gap-1 text-danger"><Icon name="CircleAlert" size={12} />{check.errors.length} schema problem{check.errors.length === 1 ? '' : 's'}</span>}
                  </div>
                  {check && !check.valid && (
                    <div className="scroll-thin max-h-28 overflow-auto border-b border-line px-3 py-1.5 font-mono text-2xs text-danger">
                      {check.errors.slice(0, 30).map((e, i) => <div key={i}>{e.path || '(body)'} {e.message}</div>)}
                    </div>
                  )}
                  <div className="min-h-0 flex-1"><Editor height="100%" language={isJson ? 'json' : 'plaintext'} theme={editorTheme} value={bodyText} onChange={(v) => setBodyText(v ?? '')} options={editorOptions} /></div>
                </>
              )
            ) : view === 'params' ? (
              <div className="scroll-thin min-h-0 flex-1 overflow-auto">
                {!op.parameters.length ? <Empty icon="ListTree" title="This operation takes no parameters" /> : (
                  <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 bg-panel text-left text-2xs uppercase tracking-wide text-fg-subtle"><tr className="border-b border-line">{['Name', 'In', 'Type', 'Example value', 'Description'].map((h) => <th key={h} className="px-3 py-1.5 font-medium">{h}</th>)}</tr></thead>
                    <tbody>{op.parameters.map((p) => (
                      <tr key={`${p.in}:${p.name}`} className="border-b border-line align-top">
                        <td className="px-3 py-1.5 font-mono text-fg">{p.name}{p.required && <span className="text-danger" title="required"> *</span>}</td>
                        <td className="px-3 py-1.5 text-fg-muted">{p.in}</td>
                        <td className="px-3 py-1.5 font-mono text-fg-muted">{typeLabel(spec, p.schema)}</td>
                        <td className="px-3 py-1.5 font-mono text-fg">{show(paramValue(spec, p, opts))}</td>
                        <td className="px-3 py-1.5 text-fg-subtle">{p.description}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                )}
              </div>
            ) : view === 'curl' ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="space-y-1 border-b border-line px-3 py-1.5 text-2xs text-fg-subtle" data-testid="curl-vars">
                  {curlInfo.missing.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 text-warn" role="status"><Icon name="TriangleAlert" size={12} />
                      Not defined in the active environment, left in the command as written: {curlInfo.missing.map((n) => <code key={n} className="rounded border border-warn/40 px-1 font-mono">{`{{${n}}}`}</code>)}
                      <span className="text-fg-subtle">Define {curlInfo.missing.length === 1 ? 'it' : 'them'} in the Variables pane of the sidebar, or replace {curlInfo.missing.length === 1 ? 'it' : 'them'} by hand.{curlInfo.missing.includes('baseUrl') && base ? <> The specification's server is <code className="font-mono">{base}</code>.</> : null}</span>
                    </div>
                  )}
                  {curlInfo.hidden.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">Secret variables, not written into the command: {curlInfo.hidden.map((n) => <code key={n} className="rounded border border-line px-1 font-mono">{`{{${n}}}`}</code>)}</div>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>{curlInfo.filled.length ? <>Filled in from the active environment's variables: {curlInfo.filled.map((n) => <code key={n} className="mr-1 font-mono">{n}</code>)}</> : curlInfo.missing.length || curlInfo.hidden.length ? 'No placeholder was filled in.' : 'The command has no placeholders.'}
                      {base && !curlInfo.missing.includes('baseUrl') ? <> The specification's server is <code className="font-mono">{base}</code>.</> : null} "Required fields only" also leaves optional parameters out.</span>
                    {(curlInfo.hidden.length > 0 || includeSecrets) && <label className="flex items-center gap-1.5 text-fg-muted">Include secret values<Switch checked={includeSecrets} onChange={setIncludeSecrets} /></label>}
                  </div>
                </div>
                <div className="min-h-0 flex-1"><Editor height="100%" language="shell" theme={editorTheme} value={curl} options={readOnlyEditorOptions} /></div>
              </div>
            ) : !response ? <Empty icon="FileBraces" title="No response schema is documented" /> : (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="border-b border-line px-3 py-1 text-2xs text-fg-subtle">Example of the documented {response.status} response, built from its schema.</div>
                <div className="min-h-0 flex-1"><Editor height="100%" language="json" theme={editorTheme} value={response.text} options={readOnlyEditorOptions} /></div>
              </div>
            )}
          </div>
        )}
      </Panel>
    </PanelGroup>
  );
}

export default SwaggerPayloadBuilder;

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import {
  Badge, Button, Field, Handle, Icon, IconButton, MissingVars, Note, Panel, PanelGroup, SecretInput, SecretNotice, Segmented, Select, Switch, TextInput,
  cn, copyText, downloadText, editorOptions, formatBytes, readOnlyEditorOptions, useAppTheme, useBackend, useVars, BACKEND_URL,
} from '@/kit';
import KeyValueTable from '@/api/KeyValueTable';
import RestSidebar from '@/api/RestSidebar';
import RestResponse from '@/api/RestResponse';
import {
  METHODS, buildRequest, defaultState, emptyRow, emptySecrets, fromTabData, isReference, isSensitiveName, mergeSecrets, paramsFromUrl, rid,
  splitSecrets, syncUrl, toTabData, urlWithParams,
} from '@/api/rest-model';
import { CODE_TARGETS, TEST_TYPES, historyEntry, loadCollection, loadHistory, parseCurl, runTests, saveCollection, saveHistory, toCode } from '@/api/rest-io';
import { readTokenResponse, send, tokenRequest } from '@/api/rest-send';

/** What a tab holds only while the app runs: the last response and chosen files. */
const session = new Map();
const sessionOf = (tabId) => { if (!session.has(tabId)) session.set(tabId, { response: null, error: '', tests: [], files: {} }); return session.get(tabId); };

const AUTH_TYPES = [
  { value: 'none', label: 'No auth' }, { value: 'bearer', label: 'Bearer token' }, { value: 'basic', label: 'Basic auth' },
  { value: 'apikey', label: 'API key' }, { value: 'oauth2', label: 'OAuth 2.0 (client credentials)' }, { value: 'awsv4', label: 'AWS Signature v4' },
];
const BODY_TYPES = [
  { value: 'none', label: 'None' }, { value: 'json', label: 'JSON' }, { value: 'text', label: 'Text' }, { value: 'xml', label: 'XML' },
  { value: 'form', label: 'Form (URL-encoded)' }, { value: 'multipart', label: 'Multipart form' }, { value: 'binary', label: 'File' }, { value: 'graphql', label: 'GraphQL' },
];
const COMMON_HEADERS = ['Accept', 'Accept-Language', 'Authorization', 'Cache-Control', 'Content-Type', 'Cookie', 'If-Match', 'If-None-Match', 'Origin', 'Referer', 'User-Agent', 'X-API-Key', 'X-Request-ID'];
const filled = (rows) => rows.filter((r) => r.enabled && r.key).length;

export default function RestApiTester({ tab, setTabs, editorTheme }) {
  const { monacoTheme } = useAppTheme();
  const theme = editorTheme || monacoTheme;
  const { vars, envName, resolve } = useVars();
  const backend = useBackend();
  const tabId = tab.tabId;
  const mem = sessionOf(tabId);

  const initial = useMemo(() => {
    const { state, legacySecrets } = fromTabData(tab.data);
    return { state: mergeSecrets(syncUrl(state), tab.data?.__secret?.rows), legacySecrets };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [state, setState] = useState(initial.state);
  const stateRef = useRef(state);
  stateRef.current = state;
  const secrets = useMemo(() => ({ ...emptySecrets(), ...(tab.data?.__secret ?? {}) }), [tab.data?.__secret]);
  const keep = tab.data?.__keepSecrets === true;

  const [section, setSection] = useState('params');
  const [customMethod, setCustomMethod] = useState(!METHODS.includes(initial.state.method));
  const [loading, setLoading] = useState(false);
  const [, bump] = useState(0);
  const [collection, setCollection] = useState(loadCollection);
  const [history, setHistory] = useState(loadHistory);
  const [savedId, setSavedId] = useState(tab.data?.localRequestId ?? null);
  const [curlOpen, setCurlOpen] = useState(false);
  const [curlText, setCurlText] = useState('');
  const [codeTarget, setCodeTarget] = useState('curl');
  const [codeSecrets, setCodeSecrets] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const abortRef = useRef(null);
  const binaryInput = useRef(null);

  /* ---- state and storage: secrets go to tab.data.__secret (memory), the rest to tab.data ---- */
  const writeTab = useCallback((next, secretPatch, extra) => {
    const { stored, rowSecrets } = splitSecrets(next);
    setTabs((prev) => prev.map((t) => {
      if (t.tabId !== tabId) return t;
      const { authData: _a, auth: _b, response: _r, ...rest } = t.data ?? {};
      return { ...t, data: { ...rest, ...toTabData(stored), ...(extra ?? {}), __secret: { ...emptySecrets(), ...(rest.__secret ?? {}), ...(secretPatch ?? {}), rows: rowSecrets } } };
    }));
  }, [setTabs, tabId]);
  const update = useCallback((patch) => {
    const next = typeof patch === 'function' ? patch(stateRef.current) : { ...stateRef.current, ...patch };
    stateRef.current = next;
    setState(next);
    writeTab(next);
  }, [writeTab]);
  const setSecret = (patch) => writeTab(stateRef.current, patch);
  const setKeep = (on) => setTabs((prev) => prev.map((t) => (t.tabId === tabId ? { ...t, data: { ...t.data, __keepSecrets: on } } : t)));

  // v1 kept auth fields in tab.data, which is written to disk. Move them to memory once.
  useEffect(() => {
    if (initial.legacySecrets || tab.data?.response || JSON.stringify(splitSecrets(initial.state).rowSecrets) !== '{}') writeTab(initial.state, initial.legacySecrets ?? undefined);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setUrl = (url) => update((s) => ({ ...s, url, params: paramsFromUrl(url, s.params) }));
  const setParams = (params) => update((s) => ({ ...s, params, url: urlWithParams(s.url, params) }));

  /* ---- preview of what will be sent ---- */
  const preview = useMemo(() => {
    try { return { built: buildRequest(state, secrets, vars, mem.files), error: '' }; }
    catch (e) { return { built: null, error: e.message }; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, secrets, vars, mem.files]);
  const missing = preview.built?.missing ?? [];
  const hasTemplate = /\{\{/.test(state.url);

  /* ---- sending ---- */
  const engineFor = () => (state.options.engine === 'auto' && backend.up === false ? 'browser' : state.options.engine);
  const sendRequest = async () => {
    if (loading) return;
    let built;
    try { built = buildRequest(stateRef.current, secrets, vars, mem.files); }
    catch (e) { mem.response = null; mem.tests = []; mem.error = e.message; bump((n) => n + 1); return; }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    const o = stateRef.current.options;
    try {
      const res = await send(built, engineFor(), { timeout: o.timeout, follow: o.follow, verifyTls: o.verifyTls, signal: ctrl.signal });
      mem.response = res; mem.error = '';
      mem.tests = runTests(stateRef.current.tests, res, (s) => resolve(s).text);
      if (res.via === 'browser' && o.engine === 'auto') mem.error = 'Sent from the browser because the Devvy backend is not running. CORS rules apply, and cookies and some headers are hidden.';
      setHistory((h) => saveHistory([historyEntry(stateRef.current, res), ...h]));
    } catch (e) {
      if (e?.name === 'AbortError') { mem.error = 'Cancelled.'; mem.response = null; mem.tests = []; }
      else {
        mem.response = null; mem.tests = []; mem.error = e.message;
        setHistory((h) => saveHistory([historyEntry(stateRef.current, { status: 0, elapsed: 0, size: 0 }), ...h]));
      }
    } finally { setLoading(false); abortRef.current = null; bump((n) => n + 1); backend.check(); }
  };
  const cancel = () => abortRef.current?.abort();
  useEffect(() => () => abortRef.current?.abort(), []);
  const onKeyDown = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); sendRequest(); } };

  /* ---- OAuth 2.0 client credentials ---- */
  const getToken = async () => {
    setTokenBusy(true);
    try {
      const m = state.authMeta; const r = (s) => resolve(s).text;
      const req = tokenRequest({ tokenUrl: r(m.tokenUrl), clientId: r(m.clientId), clientSecret: r(secrets.clientSecret), scope: r(m.scope), clientAuth: m.clientAuth });
      const res = await send(req, engineFor(), { timeout: 30, follow: true, verifyTls: state.options.verifyTls });
      const token = readTokenResponse(res);
      setSecret({ accessToken: token.accessToken });
      toast.success(`Token received${token.expiresIn ? `, valid for ${Math.round(token.expiresIn / 60)} min` : ''}`);
    } catch (e) { toast.error(e.message, { duration: 6000 }); }
    finally { setTokenBusy(false); }
  };

  /* ---- collection, history, cURL ---- */
  const changeCollection = (next) => { setCollection(next); if (!saveCollection(next)) toast.error('The collection could not be stored: browser storage is full.'); };
  const open = (request, saved) => {
    const { state: next } = fromTabData(toTabData({ ...defaultState(), ...request }));
    const merged = syncUrl({ ...next, name: saved?.name ?? request.name ?? '' });
    stateRef.current = merged; setState(merged);
    setCustomMethod(!METHODS.includes(merged.method));
    setSavedId(saved?.id ?? null);
    writeTab(merged, { ...emptySecrets() }, { localRequestId: saved?.id ?? null });
    mem.response = null; mem.error = ''; mem.tests = []; mem.files = {};
    if (request.authType && request.authType !== 'none') toast('Secret values are not stored with requests. Enter them again in the Auth tab, or use {{variables}}.', { duration: 5000 });
  };
  const save = (asNew) => {
    const name = state.name.trim() || `${state.method} ${state.url.replace(/^https?:\/\//, '').split('?')[0] || 'request'}`;
    const existing = !asNew && savedId && collection.requests.find((r) => r.id === savedId);
    const id = existing ? existing.id : rid();
    const entry = { id, folderId: existing?.folderId ?? null, name, request: { ...state, name } };
    changeCollection({ ...collection, requests: existing ? collection.requests.map((r) => (r.id === id ? entry : r)) : [...collection.requests, entry] });
    setSavedId(id);
    if (!state.name.trim()) update({ name });
    setTabs((prev) => prev.map((t) => (t.tabId === tabId ? { ...t, data: { ...t.data, localRequestId: id } } : t)));
    toast.success(existing ? 'Request updated' : 'Saved to the collection');
  };
  const newRequest = () => { const fresh = defaultState(); stateRef.current = fresh; setState(fresh); setSavedId(null); setCustomMethod(false); writeTab(fresh, { ...emptySecrets() }, { localRequestId: null }); mem.response = null; mem.error = ''; mem.tests = []; mem.files = {}; };
  const importCurl = () => {
    try {
      const { state: next, secrets: got, notes } = parseCurl(curlText);
      const merged = { ...next, name: '' };
      stateRef.current = merged; setState(merged); setSavedId(null);
      setCustomMethod(!METHODS.includes(merged.method));
      writeTab(merged, { ...emptySecrets(), ...got, rows: {} }, { localRequestId: null });
      mem.files = {};
      setCurlOpen(false); setCurlText('');
      setSection(merged.bodyType !== 'none' ? 'body' : 'headers');
      toast.success(notes.length ? `Imported. ${notes.join(' ')}` : 'Imported from cURL', { duration: notes.length ? 6000 : 1800 });
    } catch (e) { toast.error(e.message); }
  };

  /* ---- code ---- */
  const code = useMemo(() => {
    if (section !== 'code') return '';
    try {
      let s = state; let sec = secrets; let v = vars;
      if (!codeSecrets) {
        // Placeholders instead of secret values, so the snippet is safe to paste somewhere.
        const hide = (rows) => rows.map((r) => (r.value && isSensitiveName(r.key) && !isReference(r.value) ? { ...r, value: `<${r.key}>` } : r));
        s = { ...state, headers: hide(state.headers), params: hide(state.params), form: hide(state.form) };
        s = { ...s, url: urlWithParams(s.url, s.params) };
        sec = { ...secrets, token: secrets.token && '<token>', password: secrets.password && '<password>', apiKey: secrets.apiKey && '<api-key>', accessToken: secrets.accessToken && '<access-token>' };
        v = vars.map((x) => (x.secret ? { ...x, value: `<${x.key}>` } : x));
      }
      const built = buildRequest(s, sec, v, mem.files);
      const note = built.sign ? '# AWS Signature v4 headers are added when the request is sent; they are valid for a few minutes only.\n' : '';
      return note + toCode(built, codeTarget, { follow: state.options.follow, verifyTls: state.options.verifyTls, timeout: state.options.timeout });
    } catch (e) { return `# ${e.message}`; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, state, secrets, vars, codeTarget, codeSecrets]);
  const target = CODE_TARGETS.find((t) => t.value === codeTarget);

  const m = state.authMeta;
  const setMeta = (patch) => update((s) => ({ ...s, authMeta: { ...s.authMeta, ...patch } }));
  const setOption = (patch) => update((s) => ({ ...s, options: { ...s.options, ...patch } }));
  const noBody = ['GET', 'HEAD'].includes(state.method);
  const sections = [
    { value: 'params', label: `Params${filled(state.params) ? ` ${filled(state.params)}` : ''}` },
    { value: 'headers', label: `Headers${filled(state.headers) ? ` ${filled(state.headers)}` : ''}` },
    { value: 'auth', label: state.authType === 'none' ? 'Auth' : 'Auth on' },
    { value: 'body', label: state.bodyType === 'none' || noBody ? 'Body' : 'Body on' },
    { value: 'tests', label: `Tests${state.tests.length ? ` ${state.tests.filter((t) => t.enabled).length}` : ''}` },
    { value: 'settings', label: 'Settings' },
    { value: 'code', label: 'Code' },
  ];
  const methodChoices = [...METHODS.map((x) => ({ value: x, label: x })), ...(METHODS.includes(state.method) || !state.method ? [] : [{ value: state.method, label: state.method }]), { value: '__custom', label: 'Custom...' }];
  const bodyLanguage = state.bodyType === 'json' ? 'json' : state.bodyType === 'xml' ? 'xml' : 'plaintext';

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas" data-testid="rest-api-tester" onKeyDown={onKeyDown}>
      <PanelGroup direction="horizontal" autoSaveId="devvy:rest:layout">
        <Panel defaultSize={20} minSize={12} maxSize={40} collapsible>
          <RestSidebar collection={collection} onCollection={changeCollection} history={history} activeId={savedId}
            onClearHistory={() => setHistory(saveHistory([]))} onOpen={open} />
        </Panel>
        <Handle />
        <Panel minSize={40}>
          <div className="flex h-full min-h-0 flex-col">
            {/* Request line */}
            <div className="shrink-0 border-b border-line bg-panel px-3 py-2">
              <div className="mb-1.5 flex items-center gap-1.5">
                <TextInput value={state.name} onChange={(e) => update({ name: e.target.value })} placeholder="Untitled request" aria-label="Request name"
                  className="h-6 max-w-xs border-transparent bg-transparent px-1 text-[13px] font-medium hover:border-line" />
                {savedId && <Badge tone="accent">Saved</Badge>}
                <div className="ml-auto flex items-center gap-1">
                  <Button onClick={() => save(false)}><Icon name="Save" size={13} />{savedId ? 'Update' : 'Save'}</Button>
                  {savedId && <Button variant="ghost" onClick={() => save(true)}>Save as new</Button>}
                  <Button variant="ghost" onClick={() => setCurlOpen((o) => !o)}><Icon name="Terminal" size={13} />Import cURL</Button>
                  <IconButton label="New request" icon="FilePlus" onClick={newRequest} />
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {customMethod ? (
                  <TextInput value={state.method} aria-label="HTTP method" placeholder="METHOD" className="w-28 font-mono font-semibold uppercase text-accent" data-testid="method-input"
                    onChange={(e) => update({ method: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                    onBlur={() => { if (METHODS.includes(state.method) || !state.method) { setCustomMethod(false); if (!state.method) update({ method: 'GET' }); } }} />
                ) : (
                  <Select value={state.method} choices={methodChoices} className="w-28 font-mono font-semibold text-accent"
                    onChange={(v) => { if (v === '__custom') { setCustomMethod(true); update({ method: '' }); } else update({ method: v }); }} />
                )}
                <TextInput value={state.url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com/users/{{id}}" aria-label="URL"
                  className="h-7 flex-1 font-mono" data-testid="url-input" onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) sendRequest(); }} />
                {loading
                  ? <Button variant="outline" size="md" onClick={cancel} data-testid="cancel-button"><Icon name="X" size={14} />Cancel</Button>
                  : <Button variant="primary" size="md" onClick={sendRequest} data-testid="send-button"><Icon name="Send" size={14} />Send</Button>}
              </div>
              {(hasTemplate || preview.error) && state.url && (
                <div className="mt-1.5 flex items-center gap-1.5 text-2xs">
                  <span className="shrink-0 text-fg-subtle">{preview.error ? 'Cannot send:' : `Resolves to${envName ? ` (${envName})` : ''}:`}</span>
                  <span className={cn('truncate font-mono', preview.error ? 'text-danger' : 'text-fg-muted')} title={preview.built?.url}>{preview.error || preview.built.url}</span>
                </div>
              )}
              {missing.length > 0 && <div className="mt-1.5"><MissingVars names={missing} /></div>}
              {curlOpen && (
                <div className="mt-2 rounded-lg border border-line bg-raised p-2">
                  <textarea value={curlText} onChange={(e) => setCurlText(e.target.value)} autoFocus spellCheck={false} placeholder={"curl -X POST 'https://api.example.com/items' -H 'Content-Type: application/json' -d '{\"name\":\"x\"}'"}
                    className="scroll-thin h-24 w-full resize-none rounded-md border border-line bg-panel p-2 font-mono text-xs text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none" />
                  <div className="mt-1.5 flex items-center gap-2">
                    <Button variant="primary" onClick={importCurl} disabled={!curlText.trim()}>Import</Button>
                    <Button onClick={() => setCurlOpen(false)}>Cancel</Button>
                    <span className="text-2xs text-fg-subtle">Replaces the current request. Tokens and passwords in the command are kept in memory only.</span>
                  </div>
                </div>
              )}
            </div>

            <PanelGroup direction="vertical" autoSaveId="devvy:rest:layout-v">
              <Panel defaultSize={45} minSize={15}>
                <div className="flex h-full min-h-0 flex-col bg-panel">
                  <div className="scroll-thin flex h-8 shrink-0 items-center gap-2 overflow-x-auto border-b border-line px-3">
                    <Segmented value={section} onChange={setSection} items={sections} />
                  </div>
                  <div className="min-h-0 flex-1">
                    {section === 'params' && <KeyValueTable rows={state.params} onChange={setParams} keyPlaceholder="Parameter" secretNames emptyHint="Parameters are kept in step with the query in the URL." />}
                    {section === 'headers' && <KeyValueTable rows={state.headers} onChange={(headers) => update({ headers })} keyPlaceholder="Header" secretNames bulk suggestions={COMMON_HEADERS}
                      emptyHint="Content-Type is added from the body type unless you set it here." />}

                    {section === 'auth' && (
                      <div className="scroll-thin h-full space-y-3 overflow-auto p-3">
                        <div className="grid max-w-2xl grid-cols-2 gap-3">
                          <Field label="Type"><Select value={state.authType} onChange={(v) => update({ authType: v })} choices={AUTH_TYPES} /></Field>
                        </div>
                        {state.authType === 'none' && <div className="text-xs text-fg-subtle">No credentials are added. You can still set an Authorization header yourself in Headers.</div>}
                        {state.authType === 'bearer' && (
                          <div className="max-w-2xl"><Field label="Token" hint="Sent as Authorization: Bearer <token>."><SecretInput value={secrets.token} onChange={(v) => setSecret({ token: v })} placeholder="Token or {{token}}" /></Field></div>
                        )}
                        {state.authType === 'basic' && (
                          <div className="grid max-w-2xl grid-cols-2 gap-3">
                            <Field label="Username"><TextInput value={m.username} onChange={(e) => setMeta({ username: e.target.value })} autoComplete="off" /></Field>
                            <Field label="Password"><SecretInput value={secrets.password} onChange={(v) => setSecret({ password: v })} placeholder="Password or {{password}}" /></Field>
                          </div>
                        )}
                        {state.authType === 'apikey' && (
                          <div className="grid max-w-2xl grid-cols-[1fr_1fr_140px] gap-3">
                            <Field label="Name"><TextInput value={m.keyName} onChange={(e) => setMeta({ keyName: e.target.value })} className="font-mono" /></Field>
                            <Field label="Value"><SecretInput value={secrets.apiKey} onChange={(v) => setSecret({ apiKey: v })} placeholder="Key or {{api_key}}" /></Field>
                            <Field label="Add to"><Select value={m.keyIn} onChange={(v) => setMeta({ keyIn: v })} choices={[{ value: 'header', label: 'Header' }, { value: 'query', label: 'Query' }]} /></Field>
                          </div>
                        )}
                        {state.authType === 'oauth2' && (
                          <div className="max-w-2xl space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              <Field label="Token URL" className="col-span-2"><TextInput value={m.tokenUrl} onChange={(e) => setMeta({ tokenUrl: e.target.value })} placeholder="https://id.example.com/oauth/token" className="font-mono" /></Field>
                              <Field label="Client ID"><TextInput value={m.clientId} onChange={(e) => setMeta({ clientId: e.target.value })} className="font-mono" autoComplete="off" /></Field>
                              <Field label="Client secret"><SecretInput value={secrets.clientSecret} onChange={(v) => setSecret({ clientSecret: v })} placeholder="Secret or {{client_secret}}" /></Field>
                              <Field label="Scope" hint="Optional, separated by spaces."><TextInput value={m.scope} onChange={(e) => setMeta({ scope: e.target.value })} className="font-mono" /></Field>
                              <Field label="Send client credentials"><Select value={m.clientAuth} onChange={(v) => setMeta({ clientAuth: v })} choices={[{ value: 'body', label: 'In the request body' }, { value: 'basic', label: 'As a Basic auth header' }]} /></Field>
                            </div>
                            <div className="flex items-end gap-2">
                              <Field label="Access token" className="flex-1" hint="Filled in by Get token, or paste one. Sent as Authorization: Bearer."><SecretInput value={secrets.accessToken} onChange={(v) => setSecret({ accessToken: v })} placeholder="No token yet" /></Field>
                              <Button variant="primary" onClick={getToken} disabled={tokenBusy} className="mb-5"><Icon name="KeyRound" size={13} />{tokenBusy ? 'Requesting' : 'Get token'}</Button>
                            </div>
                            <div className="text-2xs text-fg-subtle">Only the client-credentials grant is offered. Grants that need a browser sign-in (authorization code, PKCE) are not: get the token elsewhere and paste it above.</div>
                          </div>
                        )}
                        {state.authType === 'awsv4' && (
                          <div className="grid max-w-2xl grid-cols-2 gap-3">
                            <Field label="Access key ID"><SecretInput value={secrets.awsAccessKey} onChange={(v) => setSecret({ awsAccessKey: v })} placeholder="AKIA... or {{aws_access_key}}" /></Field>
                            <Field label="Secret access key"><SecretInput value={secrets.awsSecretKey} onChange={(v) => setSecret({ awsSecretKey: v })} placeholder="Secret or {{aws_secret_key}}" /></Field>
                            <Field label="Region"><TextInput value={m.awsRegion} onChange={(e) => setMeta({ awsRegion: e.target.value })} className="font-mono" /></Field>
                            <Field label="Service" hint="For example execute-api, s3, lambda, iam."><TextInput value={m.awsService} onChange={(e) => setMeta({ awsService: e.target.value })} className="font-mono" /></Field>
                            <Field label="Session token" className="col-span-2" hint="Only for temporary credentials."><SecretInput value={secrets.awsSessionToken} onChange={(v) => setSecret({ awsSessionToken: v })} placeholder="Optional" /></Field>
                          </div>
                        )}
                        {state.authType !== 'none' && <SecretNotice keep={keep} onKeep={setKeep} what="Tokens, passwords and keys on this tab" className="max-w-2xl" />}
                      </div>
                    )}

                    {section === 'body' && (
                      <div className="flex h-full min-h-0 flex-col">
                        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
                          <Select value={state.bodyType} onChange={(v) => update({ bodyType: v })} choices={BODY_TYPES} className="w-44" />
                          {noBody && state.bodyType !== 'none' && <span className="text-2xs text-warn">{state.method} requests are sent without a body.</span>}
                          {state.bodyType === 'json' && (
                            <Button variant="ghost" className="ml-auto" onClick={() => { try { update({ bodyContent: JSON.stringify(JSON.parse(state.bodyContent), null, 2) }); } catch (e) { toast.error(/\{\{/.test(state.bodyContent) ? 'Cannot format while the body holds {{variables}} outside of strings.' : `Not valid JSON: ${e.message}`); } }}>
                              <Icon name="Braces" size={13} />Format
                            </Button>
                          )}
                        </div>
                        <div className="min-h-0 flex-1">
                          {state.bodyType === 'none' && <div className="p-4 text-xs text-fg-subtle">This request has no body.</div>}
                          {['json', 'text', 'xml'].includes(state.bodyType) && (
                            <Editor language={bodyLanguage} theme={theme} value={state.bodyContent} onChange={(v) => update({ bodyContent: v ?? '' })}
                              loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />
                          )}
                          {state.bodyType === 'form' && <KeyValueTable rows={state.form} onChange={(form) => update({ form })} keyPlaceholder="Field" secretNames bulk />}
                          {state.bodyType === 'multipart' && (
                            <KeyValueTable rows={state.multipart} onChange={(multipart) => update({ multipart })} keyPlaceholder="Field" secretNames files={mem.files}
                              onFile={(id, f) => { mem.files = { ...mem.files, [id]: f }; bump((n) => n + 1); }}
                              emptyHint="Files stay in memory and have to be chosen again after the app restarts." />
                          )}
                          {state.bodyType === 'binary' && (
                            <div className="p-3">
                              <input ref={binaryInput} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { mem.files = { ...mem.files, __binary: f }; update({ binaryName: f.name }); } e.target.value = ''; }} />
                              <button type="button" onClick={() => binaryInput.current?.click()}
                                className="flex w-full max-w-xl items-center gap-2 rounded-lg border border-dashed border-line-strong bg-raised px-3 py-4 text-left text-xs text-fg-muted hover:text-fg">
                                <Icon name="FileUp" size={16} className="shrink-0" />
                                {mem.files.__binary ? <span><span className="text-fg">{mem.files.__binary.name}</span> ({formatBytes(mem.files.__binary.size)}, {mem.files.__binary.type || 'application/octet-stream'})</span>
                                  : state.binaryName ? <span>Choose <span className="text-fg">{state.binaryName}</span> again: files are not kept after the app restarts.</span> : 'Choose the file to send as the body'}
                              </button>
                              <div className="mt-2 text-2xs text-fg-subtle">Content-Type comes from the file unless you set it in Headers. The limit through the backend is 100 MB.</div>
                            </div>
                          )}
                          {state.bodyType === 'graphql' && (
                            <PanelGroup direction="horizontal">
                              <Panel defaultSize={60} minSize={20}>
                                <div className="flex h-full flex-col"><div className="eyebrow px-3 py-1.5">Query</div><div className="min-h-0 flex-1">
                                  <Editor language="graphql" theme={theme} value={state.graphqlQuery} onChange={(v) => update({ graphqlQuery: v ?? '' })} loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />
                                </div></div>
                              </Panel>
                              <Handle />
                              <Panel minSize={20}>
                                <div className="flex h-full flex-col"><div className="eyebrow px-3 py-1.5">Variables (JSON)</div><div className="min-h-0 flex-1">
                                  <Editor language="json" theme={theme} value={state.graphqlVariables} onChange={(v) => update({ graphqlVariables: v ?? '' })} loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />
                                </div></div>
                              </Panel>
                            </PanelGroup>
                          )}
                        </div>
                      </div>
                    )}

                    {section === 'tests' && (
                      <div className="scroll-thin h-full overflow-auto p-3">
                        {state.tests.length === 0 && <div className="mb-2 text-xs text-fg-subtle">Tests run against every response and show pass or fail in the Response pane. Values may use {'{{variables}}'}.</div>}
                        {state.tests.map((t) => {
                          const def = TEST_TYPES.find((x) => x.value === t.type);
                          const set = (patch) => update((s) => ({ ...s, tests: s.tests.map((x) => (x.id === t.id ? { ...x, ...patch } : x)) }));
                          return (
                            <div key={t.id} className="mb-1.5 grid grid-cols-[20px_170px_minmax(0,1fr)_minmax(0,1fr)_28px] items-center gap-1.5">
                              <input type="checkbox" checked={t.enabled} onChange={(e) => set({ enabled: e.target.checked })} aria-label="Run this test" className="h-3.5 w-3.5 justify-self-center accent-[rgb(var(--accent))]" />
                              <Select value={t.type} onChange={(v) => set({ type: v })} choices={TEST_TYPES.map((x) => ({ value: x.value, label: x.label }))} />
                              {def?.target ? <TextInput value={t.target} onChange={(e) => set({ target: e.target.value })} placeholder={def.target} className="font-mono" /> : <span />}
                              {def?.expected ? <TextInput value={t.expected} onChange={(e) => set({ expected: e.target.value })} placeholder={def.expected} className="font-mono" /> : <span />}
                              <IconButton label="Remove test" icon="X" size={13} onClick={() => update((s) => ({ ...s, tests: s.tests.filter((x) => x.id !== t.id) }))} />
                            </div>
                          );
                        })}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {TEST_TYPES.map((x) => (
                            <Button key={x.value} onClick={() => update((s) => ({ ...s, tests: [...s.tests, { id: rid(), type: x.value, target: '', expected: x.value === 'status' ? '2xx' : x.value === 'time' ? '1000' : '', enabled: true }] }))}>
                              <Icon name="Plus" size={12} />{x.label}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )}

                    {section === 'settings' && (
                      <div className="scroll-thin h-full space-y-3 overflow-auto p-3">
                        <div className="grid max-w-2xl grid-cols-2 gap-x-6 gap-y-3">
                          <Field label="Send with" className="col-span-2" hint={
                            backend.up === false ? `The backend at ${BACKEND_URL} is not running, so Automatic sends from the browser: CORS rules apply and cookies are hidden.`
                              : 'Automatic uses the Devvy backend, which is not bound by CORS and shows cookies, redirects, timing and TLS details. It falls back to the browser when the backend is off.'}>
                            <Segmented value={state.options.engine} onChange={(v) => setOption({ engine: v })} className="self-start"
                              items={[{ value: 'auto', label: 'Automatic' }, { value: 'proxy', label: 'Backend' }, { value: 'browser', label: 'Browser' }]} />
                          </Field>
                          <Field label="Timeout (seconds)"><TextInput type="number" min={1} max={300} value={state.options.timeout} onChange={(e) => setOption({ timeout: Math.min(300, Math.max(1, Number(e.target.value) || 30)) })} /></Field>
                          <span />
                          <label className="flex items-center justify-between gap-3 text-xs text-fg"><span>Follow redirects</span><Switch checked={state.options.follow} onChange={(v) => setOption({ follow: v })} /></label>
                          <label className="flex items-center justify-between gap-3 text-xs text-fg"><span>Verify TLS certificates <span className="text-fg-subtle">(backend only)</span></span><Switch checked={state.options.verifyTls} onChange={(v) => setOption({ verifyTls: v })} /></label>
                        </div>
                        {!state.options.verifyTls && <Note tone="warn" className="max-w-2xl">Certificates are not checked: self-signed, expired and wrong-host certificates are accepted. Use this for test servers only.</Note>}
                        <div className="max-w-2xl text-2xs text-fg-subtle">Backend: {backend.up === null ? 'checking' : backend.up ? 'running' : 'not running'} at <span className="font-mono">{BACKEND_URL}</span>. Requests to private addresses work through the backend because it runs on this computer.</div>
                      </div>
                    )}

                    {section === 'code' && (
                      <div className="flex h-full min-h-0 flex-col">
                        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
                          <Select value={codeTarget} onChange={setCodeTarget} choices={CODE_TARGETS.map((t) => ({ value: t.value, label: t.label }))} className="w-44" />
                          <label className="flex items-center gap-1.5 text-2xs text-fg-muted"><Switch checked={codeSecrets} onChange={setCodeSecrets} />Include secret values</label>
                          <div className="ml-auto flex items-center gap-0.5">
                            <IconButton label="Copy code" icon="Copy" onClick={() => copyText(code)} />
                            <IconButton label="Download code" icon="Download" onClick={() => downloadText(code, `request.${target?.ext ?? 'txt'}`)} />
                          </div>
                        </div>
                        <div className="min-h-0 flex-1">
                          <Editor language={target?.language ?? 'shell'} theme={theme} value={code} loading={<div className="h-full w-full bg-panel" />} options={readOnlyEditorOptions} />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </Panel>
              <Handle vertical />
              <Panel minSize={15}>
                <RestResponse response={mem.response} error={mem.error} tests={mem.tests} loading={loading} onCancel={cancel} editorTheme={theme} />
              </Panel>
            </PanelGroup>
          </div>
        </Panel>
      </PanelGroup>
    </div>
  );
}

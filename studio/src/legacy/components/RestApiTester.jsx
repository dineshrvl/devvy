import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveTemplate } from '~/core/variables';
import { useStore } from '~/state/store';
import { isToolView, request as hostRequest } from '~/platform/host';
import { REST_HANDOFF, takeRestHandoff } from '~/platform/hostSync';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import {
  Badge, Button, Field, Handle, Icon, IconButton, MissingVars, Note, Panel, PanelGroup, Segmented, Select, Switch, TextInput,
  cn, copyText, downloadText, editorOptions, formatBytes, openScreen, readOnlyEditorOptions, useAppTheme, useBackend, useVars, backendBase,
} from '@/kit';
import KeyValueTable from '@/api/KeyValueTable';
import RestSidebar from '@/api/RestSidebar';
import RestResponse from '@/api/RestResponse';
import {
  METHODS, buildRequest, defaultState, emptyRow, emptySecrets, fromTabData, isReference, isSensitiveName, mergeSecrets, paramsFromUrl, rid,
  splitSecrets, syncUrl, toTabData, urlWithParams,
} from '@/api/rest-model';
import { CODE_TARGETS, COLLECTION_EVENT, TEST_TYPES, authRefsOf, historyEntry, loadCollection, loadHistory, parseCurl, saveCollection, saveHistory, toCode } from '@/api/rest-io';
import { browserFallbackNote, send } from '@/api/rest-send';
import { EXTRACT_SOURCES } from '@/api/rest-extract';
import { migrateHttpClient } from '@/api/rest-migrate';
import { mockResponse } from '~/tools/devkit/_mockOpen';
import RestAuthPanel from '@/api/RestAuthPanel';
import RestScripts from '@/api/RestScripts';
import RestRunner from '@/api/RestRunner';
import RestGraphql from '@/api/RestGraphql';
import RestRealtime from '@/api/RestRealtime';
import RestCookies from '@/api/RestCookies';
import { introspectionRequestBody, listOperations } from '@/api/rest-graphql';
import { fromStored as realtimeFromStored } from '@/api/rest-realtime';
import { jarIdFor } from '@/api/rest-cookies';
import { commitVars, currentVars, executeRequest, mergeVars, onVarsChange, persistScriptVars, setPersistScriptVars } from '@/apitools/engine';

/** Where a gRPC collection item is handed to the gRPC Tester screen. */
export const GRPC_HANDOFF = 'devvy:grpc:open';

/** What a tab holds only while the app runs: the last response and chosen files. */
const session = new Map();
const sessionOf = (tabId) => { if (!session.has(tabId)) session.set(tabId, { response: null, error: '', tests: [], logs: [], files: {} }); return session.get(tabId); };

const BODY_TYPES = [
  { value: 'none', label: 'None' }, { value: 'json', label: 'JSON' }, { value: 'text', label: 'Text' }, { value: 'xml', label: 'XML' },
  { value: 'form', label: 'Form (URL-encoded)' }, { value: 'multipart', label: 'Multipart form' }, { value: 'binary', label: 'File' }, { value: 'graphql', label: 'GraphQL' },
];
const COMMON_HEADERS = ['Accept', 'Accept-Language', 'Authorization', 'Cache-Control', 'Content-Type', 'Cookie', 'If-Match', 'If-None-Match', 'Origin', 'Referer', 'User-Agent', 'X-API-Key', 'X-Request-ID'];
const filled = (rows) => rows.filter((r) => r.enabled && r.key).length;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The HTTP Client screen was merged into this one: its saved requests and history are moved here once. */
let migration;
const migrateOnce = () => { if (migration === undefined) migration = migrateHttpClient(); return migration; };

export default function RestApiTester({ tab, setTabs, editorTheme }) {
  const { monacoTheme } = useAppTheme();
  const theme = editorTheme || monacoTheme;
  const { vars: envVars, envName } = useVars();
  const activeEnvId = useStore((st) => st.activeEnvId);
  const jar = jarIdFor(activeEnvId);
  // Variables a request sees: collection variables, the environment, and what scripts set this session.
  const [varTick, setVarTick] = useState(0);
  useEffect(() => onVarsChange(() => setVarTick((n) => n + 1)), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const vars = useMemo(() => mergeVars(currentVars()), [envVars, varTick]);
  const resolve = useCallback((text) => resolveTemplate(text ?? '', mergeVars(currentVars())), []);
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
  const [collection, setCollection] = useState(() => { migrateOnce(); return loadCollection(); });
  const [history, setHistory] = useState(loadHistory);
  const [savedId, setSavedId] = useState(tab.data?.localRequestId ?? null);
  useEffect(() => {
    const m = migrateOnce();
    if (!m) return;
    migration = null;
    const parts = [m.requests ? plural(m.requests, 'saved request') : '', m.history.length ? plural(m.history.length, 'history entry', 'history entries') : ''].filter(Boolean);
    toast.success(`The HTTP Client is now part of this screen. Added from it: ${parts.join(' and ') || 'its empty collections'}.${m.secrets ? ` ${plural(m.secrets, 'saved credential')} ${m.secrets === 1 ? 'was' : 'were'} left out: enter ${m.secrets === 1 ? 'it' : 'them'} again or use {{variables}}.` : ''}`, { duration: 9000 });
  }, []);
  // Steps saved from another screen (the gRPC Tester) appear without reopening this one.
  useEffect(() => { const on = () => setCollection((c) => { const next = loadCollection(); return JSON.stringify(next) === JSON.stringify(c) ? c : next; }); window.addEventListener(COLLECTION_EVENT, on); return () => window.removeEventListener(COLLECTION_EVENT, on); }, []);
  const [curlOpen, setCurlOpen] = useState(false);
  const [curlText, setCurlText] = useState('');
  const [codeTarget, setCodeTarget] = useState('curl');
  const [codeSecrets, setCodeSecrets] = useState(false);
  const [kind, setKind] = useState(tab.data?.kind === 'realtime' ? 'realtime' : 'http');
  const [realtime, setRealtime] = useState(() => realtimeFromStored(tab.data?.realtime));
  const [overlay, setOverlay] = useState(null);
  const [runFolder, setRunFolder] = useState('');
  const [persistVars, setPersistVars] = useState(persistScriptVars);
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
  // WebSocket and SSE settings live beside the HTTP request in the tab. Sensitive header values are not stored.
  const storeRealtime = (nextKind, next) => {
    const headers = (next.headers ?? []).map((h) => (h.value && isSensitiveName(h.key) && !isReference(h.value) ? { ...h, value: '' } : h));
    setTabs((prev) => prev.map((t) => (t.tabId === tabId ? { ...t, data: { ...t.data, kind: nextKind, realtime: { ...next, headers } } } : t)));
  };
  const changeRealtime = (next) => { setRealtime(next); storeRealtime(kind, next); };
  const changeKind = (k) => { setKind(k); storeRealtime(k, realtime); };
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
  const sendOptions = () => ({ timeout: 30, follow: true, verifyTls: stateRef.current.options.verifyTls });
  const operations = useMemo(() => (state.bodyType === 'graphql' ? listOperations(state.graphqlQuery) : []), [state.bodyType, state.graphqlQuery]);
  const sendRequest = async () => {
    if (loading) return;
    const fail = (message) => { mem.response = null; mem.tests = []; mem.logs = []; mem.error = message; bump((n) => n + 1); };
    const cur = stateRef.current;
    if (cur.authType === 'ntlm') return fail('NTLM is not supported. Choose another auth type in the Auth tab.');
    if (cur.bodyType === 'graphql' && !['GET', 'HEAD'].includes(cur.method) && operations.length > 1 && !operations.some((o) => o.name && o.name === cur.graphqlOperation)) return fail('The GraphQL document has several operations. Choose the one to send in the Body tab.');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    try {
      const step = await executeRequest(cur, secrets, currentVars(), { files: mem.files, engine: engineFor(), cookieJar: jar, signal: ctrl.signal, name: cur.name });
      commitVars(step.changes);
      if (step.tokens) setSecret(step.tokens);
      const missed = (step.extracted ?? []).filter((x) => x.error);
      if (missed.length) toast(`Not extracted: ${missed.map((x) => `{{${x.name}}} (${x.error})`).join('; ')}`, { duration: 6000 });
      mem.response = step.response; mem.tests = step.tests; mem.logs = step.logs; mem.error = step.response ? '' : step.error || (step.skipped ? 'The pre-request script skipped this request.' : '');
      if (step.response) {
        if (step.response.via === 'browser' && cur.options.engine === 'auto') mem.error = `${browserFallbackNote(step.response.fallback)} CORS rules apply, and cookies and some headers are hidden.`;
        setHistory((h) => saveHistory([historyEntry(cur, step.response), ...h]));
      } else if (step.error && step.error !== 'Cancelled.' && !step.skipped && !step.missing) setHistory((h) => saveHistory([historyEntry(cur, { status: 0, elapsed: 0, size: 0 }), ...h]));
    } catch (e) { fail(e.message); }
    finally { setLoading(false); abortRef.current = null; bump((n) => n + 1); backend.check(); }
  };
  const cancel = () => abortRef.current?.abort();
  useEffect(() => () => abortRef.current?.abort(), []);
  const onKeyDown = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); sendRequest(); } };

  /* ---- token requests and GraphQL introspection use the same engine as the request ---- */
  const sendToken = (built) => send(built, engineFor(), sendOptions());
  const fetchSchema = async () => {
    const cur = { ...stateRef.current, method: 'POST', bodyType: 'json', bodyContent: introspectionRequestBody(), preScript: '', postScript: '', tests: [] };
    const res = await send(buildRequest(cur, secrets, mergeVars(currentVars()), {}), engineFor(), { ...sendOptions(), timeout: cur.options.timeout, cookieJar: jar, sendCookies: cur.options.sendCookies !== false });
    const text = new TextDecoder().decode(res.body);
    let json;
    try { json = JSON.parse(text); } catch { throw new Error(`The server answered ${res.status} with a body that is not JSON. Check the URL and the auth settings.`); }
    if (res.status >= 400 && !json?.data) throw new Error(`The server answered ${res.status} to the introspection query${json?.errors?.[0]?.message ? `: ${json.errors[0].message}` : '.'}`);
    return json;
  };
  // A browser WebSocket cannot carry headers, so a subscription sends the Authorization value as a connection parameter.
  const subscriptionParams = () => {
    try { const b = buildRequest(stateRef.current, secrets, mergeVars(currentVars()), {}); const a = b.headers.find(([k]) => k.toLowerCase() === 'authorization'); return a ? { Authorization: a[1], authorization: a[1] } : {}; }
    catch { return {}; }
  };

  /* ---- collection, history, cURL ---- */
  const changeCollection = (next) => { setCollection(next); if (!saveCollection(next)) toast.error('The collection could not be stored: browser storage is full.'); };
  const open = (request, saved) => {
    if (saved?.kind === 'grpc' && isToolView()) {
      // In a VS Code tool tab the gRPC Tester is another editor tab (another page): the editor opens the step there.
      void hostRequest('openCollectionItem', { id: saved.id }).catch(() => toast.error('The gRPC Tester could not be opened.'));
      return;
    }
    if (saved?.kind === 'grpc') {
      // gRPC items are edited in the gRPC Tester; hand the saved settings over and open it.
      try { sessionStorage.setItem(GRPC_HANDOFF, JSON.stringify({ id: saved.id, name: saved.name, payload: saved.payload })); } catch { /* ignore */ }
      window.dispatchEvent(new CustomEvent(GRPC_HANDOFF));
      openScreen('grpc-tester');
      return;
    }
    if (saved?.kind === 'ws' || saved?.kind === 'sse') {
      const next = realtimeFromStored({ ...saved.payload, mode: saved.kind });
      setRealtime(next); setKind('realtime'); setSavedId(saved.id); storeRealtime('realtime', next);
      update({ name: saved.name });
      setTabs((prev) => prev.map((t) => (t.tabId === tabId ? { ...t, data: { ...t.data, localRequestId: saved.id } } : t)));
      return;
    }
    if (kind !== 'http') changeKind('http');
    const { state: next } = fromTabData(toTabData({ ...defaultState(), ...request }));
    const merged = syncUrl({ ...next, name: saved?.name ?? request.name ?? '' });
    stateRef.current = merged; setState(merged);
    setCustomMethod(!METHODS.includes(merged.method));
    setSavedId(saved?.id ?? null);
    const refs = saved?.authRefs ?? {};
    writeTab(merged, { ...emptySecrets(), ...refs }, { localRequestId: saved?.id ?? null });
    mem.response = null; mem.error = ''; mem.tests = []; mem.logs = []; mem.files = {};
    if (request.authType && request.authType !== 'none' && !Object.keys(refs).length) toast('Secret values are not stored with requests. Enter them again in the Auth tab, or use {{variables}}.', { duration: 5000 });
  };
  // A saved request opened from the editor's sidebar (VS Code, platform/hostSync.ts): on mount, or at once when open.
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const take = () => {
      const id = takeRestHandoff();
      const saved = id && loadCollection().requests.find((r) => r.id === id);
      if (saved) { setCollection(loadCollection()); openRef.current(saved.request, saved); }
    };
    take();
    window.addEventListener(REST_HANDOFF, take);
    return () => window.removeEventListener(REST_HANDOFF, take);
  }, []);
  const save = (asNew) => {
    const rt = kind === 'realtime';
    const name = state.name.trim() || (rt ? `${realtime.mode === 'ws' ? 'WebSocket' : 'SSE'} ${realtime.url.replace(/^[a-z]+:\/\//, '').split('?')[0] || 'connection'}` : `${state.method} ${state.url.replace(/^https?:\/\//, '').split('?')[0] || 'request'}`);
    const existing = !asNew && savedId && collection.requests.find((r) => r.id === savedId);
    const id = existing ? existing.id : rid();
    const refs = authRefsOf(secrets);
    const entry = rt
      ? { id, folderId: existing?.folderId ?? null, name, kind: realtime.mode, payload: { ...realtime, headers: realtime.headers.map((h) => (h.value && isSensitiveName(h.key) && !isReference(h.value) ? { ...h, value: '' } : h)) }, request: { ...defaultState(), name, method: realtime.mode === 'ws' ? 'WS' : 'SSE', url: realtime.url, bodyType: 'none' } }
      : { id, folderId: existing?.folderId ?? null, name, request: { ...state, name }, ...(Object.keys(refs).length ? { authRefs: refs } : {}) };
    changeCollection({ ...collection, requests: existing ? collection.requests.map((r) => (r.id === id ? entry : r)) : [...collection.requests, entry] });
    setSavedId(id);
    if (!state.name.trim()) update({ name });
    setTabs((prev) => prev.map((t) => (t.tabId === tabId ? { ...t, data: { ...t.data, localRequestId: id } } : t)));
    toast.success(existing ? 'Request updated' : 'Saved to the collection');
  };
  const newRequest = () => { const fresh = defaultState(); stateRef.current = fresh; setState(fresh); setSavedId(null); setCustomMethod(false); writeTab(fresh, { ...emptySecrets() }, { localRequestId: null }); mem.response = null; mem.error = ''; mem.tests = []; mem.logs = []; mem.files = {}; if (kind !== 'http') changeKind('http'); };
  /** Replaces the request with a curl command: the "Import cURL" box, or a curl command pasted into the URL (as in Postman). */
  const importCurl = (text = curlText) => {
    try {
      const { state: next, secrets: got, notes } = parseCurl(text);
      const merged = { ...next, name: '' };
      stateRef.current = merged; setState(merged); setSavedId(null);
      setCustomMethod(!METHODS.includes(merged.method));
      writeTab(merged, { ...emptySecrets(), ...got, rows: {} }, { localRequestId: null });
      mem.files = {};
      setCurlOpen(false); setCurlText('');
      setSection(merged.bodyType !== 'none' ? 'body' : 'headers');
      toast.success(notes.length ? `Imported. ${notes.join(' ')}` : 'Imported from cURL', { duration: notes.length ? 6000 : 1800 });
    } catch (e) { toast.error(e.message); return false; }
    return true;
  };
  const pasteIntoUrl = (e) => {
    const t = e.clipboardData.getData('text');
    if (/^\s*curl(\.exe)?\s/.test(t) && importCurl(t)) e.preventDefault();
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
        sec = { ...secrets, token: secrets.token && '<token>', password: secrets.password && '<password>', apiKey: secrets.apiKey && '<api-key>', accessToken: secrets.accessToken && '<access-token>', awsAccessKey: secrets.awsAccessKey && '<aws-access-key>', awsSecretKey: secrets.awsSecretKey && '<aws-secret-key>', awsSessionToken: secrets.awsSessionToken && '<aws-session-token>' };
        v = vars.map((x) => (x.secret ? { ...x, value: `<${x.key}>` } : x));
      }
      const built = buildRequest(s, sec, v, mem.files);
      const note = built.digest ? '# Digest auth: the Authorization header is worked out from the server\'s challenge when the request is sent.\n' : built.sign ? '# AWS Signature v4 headers are added when the request is sent; they are valid for a few minutes only.\n' : '';
      return note + toCode(built, codeTarget, { follow: state.options.follow, verifyTls: state.options.verifyTls, timeout: state.options.timeout });
    } catch (e) { return `# ${e.message}`; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, state, secrets, vars, codeTarget, codeSecrets]);
  const target = CODE_TARGETS.find((t) => t.value === codeTarget);

  const m = state.authMeta;
  const setMeta = (patch) => update((s) => ({ ...s, authMeta: { ...s.authMeta, ...patch } }));
  const setOption = (patch) => update((s) => ({ ...s, options: { ...s.options, ...patch } }));
  const noBody = ['GET', 'HEAD'].includes(state.method);
  const rules = state.extract ?? [];
  const extractOn = rules.filter((r) => r.enabled && r.name.trim()).length;
  const setRule = (id, patch) => update((s) => ({ ...s, extract: (s.extract ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const addRule = () => update((s) => ({ ...s, extract: [...(s.extract ?? []), { id: rid(), enabled: true, name: '', from: 'json', expr: '' }] }));
  const sections = [
    { value: 'params', label: `Params${filled(state.params) ? ` ${filled(state.params)}` : ''}` },
    { value: 'headers', label: `Headers${filled(state.headers) ? ` ${filled(state.headers)}` : ''}` },
    { value: 'auth', label: state.authType === 'none' ? 'Auth' : 'Auth on' },
    { value: 'body', label: state.bodyType === 'none' || noBody ? 'Body' : 'Body on' },
    { value: 'tests', label: `Tests${state.tests.length ? ` ${state.tests.filter((t) => t.enabled).length}` : ''}` },
    { value: 'extract', label: `Extract${extractOn ? ` ${extractOn}` : ''}` },
    { value: 'scripts', label: state.preScript?.trim() || state.postScript?.trim() ? 'Scripts on' : 'Scripts' },
    { value: 'settings', label: 'Settings' },
    { value: 'code', label: 'Code' },
  ];
  const methodChoices = [...METHODS.map((x) => ({ value: x, label: x })), ...(METHODS.includes(state.method) || !state.method ? [] : [{ value: state.method, label: state.method }]), { value: '__custom', label: 'Custom...' }];
  const bodyLanguage = state.bodyType === 'json' ? 'json' : state.bodyType === 'xml' ? 'xml' : 'plaintext';

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-canvas" data-testid="rest-api-tester" onKeyDown={onKeyDown}>
      {overlay === 'runner' && <RestRunner collection={collection} initialFolder={runFolder} envName={envName} cookieJar={jar} onClose={() => setOverlay(null)} />}
      {overlay === 'cookies' && <div className="absolute inset-0 z-30 bg-panel"><RestCookies jar={jar} envName={envName} url={preview.built?.url} onClose={() => setOverlay(null)} /></div>}
      <PanelGroup direction="horizontal" autoSaveId="devvy:rest:layout">
        <Panel defaultSize={20} minSize={12} maxSize={40} collapsible>
          <RestSidebar collection={collection} onCollection={changeCollection} history={history} activeId={savedId}
            onClearHistory={() => setHistory(saveHistory([]))} onOpen={open} onRun={(folderId) => { setRunFolder(folderId ?? ''); setOverlay('runner'); }} />
        </Panel>
        <Handle />
        <Panel minSize={40}>
          <div className="flex h-full min-h-0 flex-col">
            {/* Request line */}
            <div className="shrink-0 border-b border-line bg-panel px-3 py-2">
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                <TextInput value={state.name} onChange={(e) => update({ name: e.target.value })} placeholder="Untitled request" aria-label="Request name" title={state.name || undefined}
                  className="h-6 min-w-[160px] max-w-md flex-1 basis-40 border-transparent bg-transparent px-1 text-[13px] font-medium hover:border-line" />
                {savedId && <Badge tone="accent">Saved</Badge>}
                <Segmented value={kind} onChange={changeKind} items={[{ value: 'http', label: 'HTTP' }, { value: 'realtime', label: 'WebSocket / SSE' }]} />
                <div className="ml-auto flex flex-wrap items-center gap-1">
                  <Button onClick={() => save(false)}><Icon name="Save" size={13} />{savedId ? 'Update' : 'Save'}</Button>
                  {savedId && <Button variant="ghost" onClick={() => save(true)}>Save as new</Button>}
                  {kind === 'http' && <Button variant="ghost" onClick={() => setCurlOpen((o) => !o)}><Icon name="Terminal" size={13} />Import cURL</Button>}
                  <Button variant="ghost" onClick={() => setOverlay('cookies')}><Icon name="Cookie" size={13} />Cookies</Button>
                  <Button variant="ghost" onClick={() => { setRunFolder(''); setOverlay('runner'); }} data-testid="open-runner"><Icon name="ListChecks" size={13} />Runner</Button>
                  {kind === 'http' && mem.response && <Button variant="ghost" onClick={() => mockResponse(state, mem.response)} title="Make a mock API endpoint that answers like this response"><Icon name="ServerCog" size={13} />Mock</Button>}
                  <IconButton label="New request" icon="FilePlus" onClick={newRequest} />
                </div>
              </div>
              {kind === 'http' && <div className="flex items-center gap-1.5">
                {customMethod ? (
                  <TextInput value={state.method} aria-label="HTTP method" placeholder="METHOD" className="w-28 font-mono font-semibold uppercase text-accent" data-testid="method-input"
                    onChange={(e) => update({ method: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                    onBlur={() => { if (METHODS.includes(state.method) || !state.method) { setCustomMethod(false); if (!state.method) update({ method: 'GET' }); } }} />
                ) : (
                  <Select value={state.method} choices={methodChoices} className="w-28 font-mono font-semibold text-accent"
                    onChange={(v) => { if (v === '__custom') { setCustomMethod(true); update({ method: '' }); } else update({ method: v }); }} />
                )}
                <TextInput value={state.url} onChange={(e) => setUrl(e.target.value)} onPaste={pasteIntoUrl} placeholder="https://api.example.com/users/{{id}}, or paste a curl command" aria-label="URL"
                  className="h-7 flex-1 font-mono" data-testid="url-input" onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) sendRequest(); }} />
                {loading
                  ? <Button variant="outline" size="md" onClick={cancel} data-testid="cancel-button"><Icon name="X" size={14} />Cancel</Button>
                  : <Button variant="primary" size="md" onClick={sendRequest} data-testid="send-button"><Icon name="Send" size={14} />Send</Button>}
              </div>}
              {kind === 'http' && (hasTemplate || preview.error) && state.url && (
                <div className="mt-1.5 flex items-center gap-1.5 text-2xs">
                  <span className="shrink-0 text-fg-subtle">{preview.error ? 'Cannot send:' : `Resolves to${envName ? ` (${envName})` : ''}:`}</span>
                  <span className={cn('truncate font-mono', preview.error ? 'text-danger' : 'text-fg-muted')} title={preview.built?.url}>{preview.error || preview.built.url}</span>
                </div>
              )}
              {kind === 'http' && missing.length > 0 && <div className="mt-1.5"><MissingVars names={missing} /></div>}
              {kind === 'http' && curlOpen && (
                <div className="mt-2 rounded-lg border border-line bg-raised p-2">
                  <textarea value={curlText} onChange={(e) => setCurlText(e.target.value)} autoFocus spellCheck={false} placeholder={"curl -X POST 'https://api.example.com/items' -H 'Content-Type: application/json' -d '{\"name\":\"x\"}'"}
                    className="scroll-thin h-24 w-full resize-none rounded-md border border-line bg-panel p-2 font-mono text-xs text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none" />
                  <div className="mt-1.5 flex items-center gap-2">
                    <Button variant="primary" onClick={() => importCurl()} disabled={!curlText.trim()}>Import</Button>
                    <Button onClick={() => setCurlOpen(false)}>Cancel</Button>
                    <span className="text-2xs text-fg-subtle">Replaces the current request. Tokens and passwords in the command are kept in memory only.</span>
                  </div>
                </div>
              )}
            </div>

            {kind === 'realtime' && <div className="min-h-0 flex-1"><RestRealtime state={realtime} onChange={changeRealtime} resolve={(t) => resolve(t).text} theme={theme} tabId={tabId} /></div>}
            {kind === 'http' && <PanelGroup direction="vertical" autoSaveId="devvy:rest:layout-v">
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
                      <RestAuthPanel authType={state.authType} meta={m} secrets={secrets} onType={(v) => update({ authType: v })} setMeta={setMeta} setSecret={setSecret}
                        resolve={(t) => resolve(t).text} sendToken={sendToken} keep={keep} onKeep={setKeep} />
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
                            <RestGraphql query={state.graphqlQuery} variables={state.graphqlVariables} operationName={state.graphqlOperation} onChange={(patch) => update(patch)}
                              endpoint={preview.built?.url ?? ''} fetchSchema={fetchSchema} subscriptionParams={subscriptionParams} theme={theme} />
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

                    {section === 'extract' && (
                      <div className="scroll-thin h-full overflow-auto p-3" data-testid="extract-panel">
                        {rules.length === 0 && <div className="mb-2 text-xs text-fg-subtle">Copy a value from each response into a variable, so the next request can use it as {'{{name}}'}. For example, log in once and reuse the token.</div>}
                        {rules.map((r) => {
                          const src = EXTRACT_SOURCES.find((x) => x.value === r.from);
                          return (
                            <div key={r.id} className="mb-1.5 grid grid-cols-[20px_minmax(0,0.8fr)_150px_minmax(0,1.2fr)_28px] items-center gap-1.5">
                              <input type="checkbox" checked={r.enabled} onChange={(e) => setRule(r.id, { enabled: e.target.checked })} aria-label="Use this rule" className="h-3.5 w-3.5 justify-self-center accent-[rgb(var(--accent))]" />
                              <TextInput value={r.name} onChange={(e) => setRule(r.id, { name: e.target.value })} placeholder="variable" aria-label="Variable name" className="font-mono" />
                              <Select value={r.from} onChange={(v) => setRule(r.id, { from: v })} choices={EXTRACT_SOURCES.map((x) => ({ value: x.value, label: x.label }))} />
                              {r.from === 'status' ? <span className="text-2xs text-fg-subtle">The status code, such as 200</span>
                                : <TextInput value={r.expr} onChange={(e) => setRule(r.id, { expr: e.target.value })} placeholder={src?.placeholder} aria-label="What to extract" className="font-mono" />}
                              <IconButton label="Remove rule" icon="X" size={13} onClick={() => update((s) => ({ ...s, extract: (s.extract ?? []).filter((x) => x.id !== r.id) }))} />
                            </div>
                          );
                        })}
                        <Button className="mt-1" onClick={addRule}><Icon name="Plus" size={12} />Add a value to extract</Button>
                        <div className="mt-3 max-w-2xl text-2xs text-fg-subtle">
                          Values are set in the active environment{envName ? ` (${envName})` : ''} after each response, before the post-response script runs, and also during a Runner run. Like values set by scripts, they last until the app closes unless "Write variables set by scripts into the environment" is on in the Settings tab.
                          A JSON path follows JSONPath ($.data.token; a plain data.token works too). A regex keeps its first group. What was set shows in the response's Console.
                        </div>
                      </div>
                    )}

                    {section === 'scripts' && <RestScripts pre={state.preScript} post={state.postScript} onChange={(patch) => update(patch)} theme={theme} />}

                    {section === 'settings' && (
                      <div className="scroll-thin h-full space-y-3 overflow-auto p-3">
                        <div className="grid max-w-2xl grid-cols-2 gap-x-6 gap-y-3">
                          <Field label="Send with" className="col-span-2" hint={
                            backend.up === false ? `The backend at ${backendBase()} is not running, so Automatic sends from the browser: CORS rules apply and cookies are hidden.`
                              : 'Automatic uses the Devvy backend, which is not bound by CORS and shows cookies, redirects, timing and TLS details. It falls back to the browser when the backend is off.'}>
                            <Segmented value={state.options.engine} onChange={(v) => setOption({ engine: v })} className="self-start"
                              items={[{ value: 'auto', label: 'Automatic' }, { value: 'proxy', label: 'Backend' }, { value: 'browser', label: 'Browser' }]} />
                          </Field>
                          <Field label="Timeout (seconds)"><TextInput type="number" min={1} max={300} value={state.options.timeout} onChange={(e) => setOption({ timeout: Math.min(300, Math.max(1, Number(e.target.value) || 30)) })} /></Field>
                          <span />
                          <label className="flex items-center justify-between gap-3 text-xs text-fg"><span>Follow redirects</span><Switch checked={state.options.follow} onChange={(v) => setOption({ follow: v })} /></label>
                          <label className="flex items-center justify-between gap-3 text-xs text-fg"><span>Verify TLS certificates <span className="text-fg-subtle">(backend only)</span></span><Switch checked={state.options.verifyTls} onChange={(v) => setOption({ verifyTls: v })} /></label>
                          <label className="flex items-center justify-between gap-3 text-xs text-fg"><span>Use the cookie jar <span className="text-fg-subtle">(backend only)</span></span><Switch checked={state.options.sendCookies !== false} onChange={(v) => setOption({ sendCookies: v })} /></label>
                          <label className="flex items-center justify-between gap-3 text-xs text-fg"><span>Ask for HTTP/2 <span className="text-fg-subtle">(backend only)</span></span><Switch checked={!!state.options.http2} onChange={(v) => setOption({ http2: v })} /></label>
                          <label className="col-span-2 flex items-center justify-between gap-3 text-xs text-fg"><span>Write variables set by scripts into the environment <span className="text-fg-subtle">(otherwise they last until the app closes)</span></span><Switch checked={persistVars} onChange={(v) => { setPersistVars(v); setPersistScriptVars(v); }} /></label>
                        </div>
                        <div className="max-w-2xl text-2xs text-fg-subtle">The cookie jar belongs to the environment "{envName || 'Default'}": cookies a response sets are sent with later matching requests. Turn it off to send this request without stored cookies and without storing new ones. <button type="button" className="underline" onClick={() => setOverlay('cookies')}>Open the Cookies manager</button>. HTTP/2 is used only when the backend has the h2 package; the Timeline shows the protocol that was used.</div>
                        {persistVars && <Note tone="warn" className="max-w-2xl">Values that scripts set are written to the environment on this device in plain text, like other variables. Names that look like credentials are marked secret, which hides them on screen but does not encrypt them.</Note>}
                        {!state.options.verifyTls && <Note tone="warn" className="max-w-2xl">Certificates are not checked: self-signed, expired and wrong-host certificates are accepted. Use this for test servers only.</Note>}
                        <div className="max-w-2xl text-2xs text-fg-subtle">Backend: {backend.up === null ? 'checking' : backend.up ? 'running' : 'not running'} at <span className="font-mono">{backendBase()}</span>. Requests to private addresses work through the backend because it runs on this computer.</div>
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
                <RestResponse response={mem.response} error={mem.error} tests={mem.tests} loading={loading} onCancel={cancel} editorTheme={theme} logs={mem.logs} />
              </Panel>
            </PanelGroup>}
          </div>
        </Panel>
      </PanelGroup>
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Editor from '@monaco-editor/react';
import {
  Badge, Button, Empty, Field, Handle, Icon, IconButton, Note, Panel, PanelGroup, Segmented, Select, Switch, TextInput,
  cn, copyText, downloadText, editorOptions, formatBytes, backendBase,
} from '@/kit';
import KeyValueTable from './KeyValueTable';
import { rid } from './rest-model';
import {
  LOG_LIMIT, RESTART_TEXT, SSE_METHODS, chooseTransport, enabledHeaders, exportLog, filterLog, formatJson, hexDump, parseBinary,
  probeRelay, sessionFor, statusLabel,
} from './rest-realtime';

const MODES = [{ value: 'ws', label: 'WebSocket' }, { value: 'sse', label: 'SSE' }];
const KINDS = [{ value: 'text', label: 'Text' }, { value: 'json', label: 'JSON' }, { value: 'binary', label: 'Binary' }];
const VIAS = [{ value: 'auto', label: 'Automatic' }, { value: 'direct', label: 'Direct (browser)' }, { value: 'backend', label: 'Backend' }];
const DIRS = [
  { value: 'all', label: 'All entries' }, { value: 'in', label: 'Received' }, { value: 'out', label: 'Sent' },
  { value: 'info', label: 'Information' }, { value: 'error', label: 'Errors' },
];
const DIR_ICON = { in: 'ArrowDown', out: 'ArrowUp', info: 'Info', error: 'CircleAlert' };
const DIR_TONE = { in: 'text-info', out: 'text-accent', info: 'text-fg-subtle', error: 'text-danger' };
const DIR_LABEL = { in: 'Received', out: 'Sent', info: 'Information', error: 'Error' };
/** Rows drawn at once; earlier ones are a click away so a long log stays quick. */
const PAGE = 300;
const pad = (n, w = 2) => String(n).padStart(w, '0');
const clock = (at) => { const d = new Date(at); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`; };
const areaCls = 'scroll-thin h-full w-full resize-none bg-panel p-3 font-mono text-xs text-fg placeholder:text-fg-subtle focus:outline-none';

/** Body of an expanded log row: pretty JSON when it is JSON, a hex dump for bytes, else the text. */
function bodyView(entry) {
  if (entry.kind === 'binary') return hexDump(entry.data) + (entry.truncated ? '\n... only the first part of this message is kept' : '');
  const t = entry.data.trimStart();
  if (entry.dir !== 'info' && entry.dir !== 'error' && (t[0] === '{' || t[0] === '[')) { try { return formatJson(entry.data); } catch { /* shown as text */ } }
  return entry.data;
}

function LogRow({ entry, open, onToggle }) {
  const message = entry.dir === 'in' || entry.dir === 'out';
  const kind = entry.kind === 'event' ? entry.event || 'message' : entry.kind;
  const preview = entry.kind === 'binary' ? (entry.data.match(/.{1,2}/g) ?? []).slice(0, 48).join(' ') : entry.data.slice(0, 400).replace(/\s+/g, ' ');
  return (
    <div className={cn('border-b border-line/60', open && 'bg-raised/40')} data-dir={entry.dir}>
      <div role="button" tabIndex={0} aria-expanded={open} onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}
        className="group flex min-h-[26px] cursor-pointer items-center gap-2 px-3 py-1 text-xs hover:bg-hover">
        <span className="shrink-0 font-mono text-2xs text-fg-subtle">{clock(entry.at)}</span>
        <span className={cn('shrink-0', DIR_TONE[entry.dir])} title={DIR_LABEL[entry.dir]} aria-label={DIR_LABEL[entry.dir]}><Icon name={DIR_ICON[entry.dir]} size={13} /></span>
        {message && <Badge tone={entry.kind === 'event' ? 'info' : 'muted'}>{kind}</Badge>}
        {message && entry.eventId && <span className="shrink-0 font-mono text-2xs text-fg-subtle">id {entry.eventId}</span>}
        <span className={cn('min-w-0 flex-1 truncate font-mono', entry.dir === 'error' ? 'text-danger' : entry.dir === 'info' ? 'text-fg-muted' : 'text-fg')}>{preview || <span className="text-fg-subtle">(empty)</span>}</span>
        {message && <span className="shrink-0 font-mono text-2xs text-fg-subtle">{formatBytes(entry.size)}</span>}
        <IconButton label="Copy entry" icon="Copy" size={12} className="h-5 w-5 opacity-0 group-hover:opacity-100 focus:opacity-100"
          onClick={(e) => { e.stopPropagation(); copyText(entry.data); }} />
      </div>
      {open && (
        <pre className="scroll-thin max-h-72 overflow-auto whitespace-pre-wrap break-all border-t border-line/60 bg-canvas px-3 py-2 font-mono text-xs text-fg">{bodyView(entry) || '(empty)'}</pre>
      )}
    </div>
  );
}

/**
 * WebSocket and Server-Sent Events client for the REST API Tester.
 *
 * `state` is a RealtimeState (see rest-realtime.ts) and every edit is handed back whole through
 * `onChange`. `resolve` fills {{variables}}. The live connection and its log belong to `tabId`
 * and are kept outside React, so they are still there when the user comes back to the tab.
 */
export default function RestRealtime({ state, onChange, resolve, theme, tabId }) {
  const session = useMemo(() => sessionFor(tabId ?? 'default'), [tabId]);
  // Re-render at most every 60 ms however fast messages arrive.
  const subscribe = useCallback((fn) => {
    let timer = null;
    const off = session.subscribe(() => { if (timer == null) timer = setTimeout(() => { timer = null; fn(); }, 60); });
    return () => { off(); if (timer != null) clearTimeout(timer); };
  }, [session]);
  const version = useSyncExternalStore(subscribe, () => session.version);
  const status = session.status;
  const log = session.log;

  const stateRef = useRef(state);
  stateRef.current = state;
  const update = useCallback((patch) => onChange({ ...stateRef.current, ...(typeof patch === 'function' ? patch(stateRef.current) : patch) }), [onChange]);

  const [section, setSection] = useState('message');
  const [relay, setRelay] = useState(null);
  const [checking, setChecking] = useState(false);
  const [sendError, setSendError] = useState('');
  const [filterText, setFilterText] = useState('');
  const [filterDir, setFilterDir] = useState('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const [expanded, setExpanded] = useState({});
  const [pages, setPages] = useState(1);
  const [templateName, setTemplateName] = useState('');
  const [, setTick] = useState(0);
  const listRef = useRef(null);

  const check = useCallback(async () => {
    setChecking(true);
    const r = await probeRelay();
    setRelay(r);
    setChecking(false);
    return r;
  }, []);
  useEffect(() => { void check(); }, [check]);

  const ws = state.mode === 'ws';
  const live = status.phase === 'connecting' || status.phase === 'open' || status.phase === 'reconnecting';
  const isOpen = status.phase === 'open';
  const choice = useMemo(() => chooseTransport(state, relay ?? true, backendBase()), [state, relay]);
  const transport = live && status.transport ? status.transport : choice.transport;
  const reason = live && status.reason ? status.reason : choice.reason;
  const warning = live ? status.warning : choice.warning;
  const headerCount = enabledHeaders(state).length;

  // The countdown in "Reconnecting in 4 s".
  useEffect(() => {
    if (status.phase !== 'reconnecting') return undefined;
    const t = setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [status.phase]);

  const connectNow = useCallback(async () => {
    setSendError('');
    const up = relay === true ? true : await check();
    session.connect(stateRef.current, resolve, { backendUp: up });
  }, [check, relay, resolve, session]);
  const disconnect = useCallback(() => { try { session.disconnect(); } catch (e) { setSendError(e.message); } }, [session]);

  const send = useCallback(async () => {
    const s = stateRef.current;
    setSendError('');
    try {
      if (!session.handle || session.status.phase !== 'open') throw new Error('Not connected. Connect first, then send.');
      await session.handle.send(s.draft.kind, s.draft.body);
    } catch (e) { setSendError(e?.message ?? String(e)); }
  }, [session]);
  const sendRef = useRef(send);
  sendRef.current = send;
  const onKeyDown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void sendRef.current(); } };
  const onMount = (editor, monaco) => {
    try { editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => { void sendRef.current(); }); } catch { /* the wrapper's key handler still applies */ }
  };
  const ping = async () => { setSendError(''); try { await session.handle?.ping(); } catch (e) { setSendError(e?.message ?? String(e)); } };

  const setDraft = (patch) => update((s) => ({ draft: { ...s.draft, ...patch } }));
  const format = () => { try { setDraft({ body: formatJson(state.draft.body) }); setSendError(''); } catch (e) { setSendError(e.message); } };
  const binaryInfo = useMemo(() => {
    if (state.draft.kind !== 'binary' || !state.draft.body.trim()) return null;
    try { const r = parseBinary(resolve(state.draft.body)); return { ok: true, text: `${formatBytes(r.bytes.length)} read as ${r.format}` }; }
    catch (e) { return { ok: false, text: e.message }; }
  }, [state.draft, resolve]);

  const saveTemplate = () => {
    const name = templateName.trim() || `Message ${state.templates.length + 1}`;
    update((s) => ({ templates: [...s.templates, { id: rid(), name, kind: s.draft.kind, body: s.draft.body }] }));
    setTemplateName('');
  };
  const patchTemplate = (id, patch) => update((s) => ({ templates: s.templates.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));

  const visible = useMemo(() => filterLog(log, { text: filterText, dir: filterDir }), [log, filterText, filterDir, version]);
  const rows = visible.length > PAGE * pages ? visible.slice(visible.length - PAGE * pages) : visible;
  useEffect(() => {
    if (autoScroll && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [autoScroll, rows.length, version]);

  const sections = ws
    ? [{ value: 'message', label: 'Message' }, { value: 'headers', label: headerCount ? `Headers (${headerCount})` : 'Headers' }, { value: 'settings', label: 'Settings' }, { value: 'templates', label: state.templates.length ? `Templates (${state.templates.length})` : 'Templates' }]
    : [{ value: 'message', label: 'Request' }, { value: 'headers', label: headerCount ? `Headers (${headerCount})` : 'Headers' }, { value: 'settings', label: 'Settings' }];
  const current = sections.some((s) => s.value === section) ? section : 'message';
  const tone = status.phase === 'open' ? 'accent' : status.phase === 'connecting' || status.phase === 'reconnecting' ? 'warn' : status.error ? 'warn' : 'muted';
  const restartNeeded = relay === 'no-route' || status.needsRestart;
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel" data-testid="rest-realtime">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <Segmented value={state.mode} items={MODES} onChange={(mode) => { if (mode !== state.mode) { if (live) disconnect(); update({ mode }); } }} />
        {!ws && <Select value={state.sseMethod} onChange={(v) => update({ sseMethod: v })} choices={SSE_METHODS.map((m) => ({ value: m, label: m }))} className="w-24 font-mono font-semibold text-accent" />}
        <TextInput value={state.url} onChange={(e) => update({ url: e.target.value })} aria-label="Address"
          placeholder={ws ? 'wss://example.com/socket' : 'https://example.com/events'} className="min-w-[200px] flex-1 font-mono"
          onKeyDown={(e) => { if (e.key === 'Enter' && !live) void connectNow(); }} />
        {live
          ? <Button variant="outline" onClick={disconnect}><Icon name="Unplug" size={13} />{status.phase === 'open' ? 'Disconnect' : 'Cancel'}</Button>
          : <Button variant="primary" onClick={() => void connectNow()} disabled={!state.url.trim()}><Icon name="Plug" size={13} />Connect</Button>}
        <span data-testid="realtime-status"><Badge tone={tone}>{statusLabel(status)}</Badge></span>
      </div>

      <div className="flex shrink-0 flex-col gap-1.5 border-b border-line px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-fg-muted" data-testid="realtime-transport">
          <Icon name={transport === 'backend' ? 'Server' : 'Globe'} size={12} className="shrink-0 text-fg-subtle" />
          <span><span className="font-medium text-fg">{transport === 'backend' ? 'Backend relay' : 'Direct'}</span>{'. '}{reason}</span>
          {isOpen && status.protocol && <Badge tone="info">{`subprotocol ${status.protocol}`}</Badge>}
        </div>
        {choice.blocked && !live && <Note tone="warn">{choice.blocked}</Note>}
        {warning && !(choice.blocked && !live) && <Note tone="warn">{warning}</Note>}
        {restartNeeded && !choice.blocked && !(warning ?? '').includes(RESTART_TEXT) && (
          <Note tone="info">{RESTART_TEXT} The relay is what sends request headers and reports exact handshake errors; direct connections from the browser work now.</Note>
        )}
        {(restartNeeded || relay === false) && (state.via !== 'direct') && (
          <div className="flex items-center gap-2">
            <Button onClick={() => void check()} disabled={checking}><Icon name="RefreshCw" size={12} />{checking ? 'Checking' : 'Check again'}</Button>
            {state.via === 'backend' && <Button onClick={() => update({ via: 'direct' })}>Use the direct browser transport</Button>}
          </div>
        )}
        {status.phase === 'closed' && status.error && <Note tone="danger" className="whitespace-pre-wrap break-words">{status.error.length > 600 ? `${status.error.slice(0, 600)} ...` : status.error}</Note>}
      </div>

      <PanelGroup direction="vertical" autoSaveId="devvy:rest:realtime-v" className="min-h-0 flex-1">
        <Panel defaultSize={42} minSize={15}>
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
              <Segmented value={current} onChange={setSection} items={sections} />
            </div>
            <div className="min-h-0 flex-1">
              {current === 'message' && ws && (
                <div className="flex h-full min-h-0 flex-col" onKeyDown={onKeyDown}>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-1.5">
                    <Segmented value={state.draft.kind} onChange={(kind) => setDraft({ kind })} items={KINDS} />
                    {state.draft.kind === 'json' && <Button onClick={format}>Format</Button>}
                    {binaryInfo && <span className={cn('text-2xs', binaryInfo.ok ? 'text-fg-subtle' : 'text-danger')}>{binaryInfo.text}</span>}
                    <span className="ml-auto text-2xs text-fg-subtle">Ctrl/Cmd+Enter sends</span>
                    {isOpen && transport === 'backend' && <Button onClick={() => void ping()}>Ping</Button>}
                    <Button variant="primary" onClick={() => void send()} disabled={!isOpen}><Icon name="Send" size={12} />Send</Button>
                  </div>
                  {sendError && <div className="shrink-0 px-3 pt-2"><Note tone="danger">{sendError}</Note></div>}
                  <div className="min-h-0 flex-1">
                    {state.draft.kind === 'binary'
                      ? <textarea value={state.draft.body} onChange={(e) => setDraft({ body: e.target.value })} spellCheck={false} aria-label="Message bytes"
                          placeholder={'Bytes as hex or base64, for example\n48 65 6c 6c 6f\nSGVsbG8=\nStart with "base64:" or "hex:" when the text could be read as either.'} className={areaCls} />
                      : <Editor language={state.draft.kind === 'json' ? 'json' : 'plaintext'} theme={theme} value={state.draft.body} onMount={onMount}
                          onChange={(v) => setDraft({ body: v ?? '' })} loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />}
                  </div>
                </div>
              )}
              {current === 'message' && !ws && (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="shrink-0 px-3 py-2 text-xs text-fg-muted">
                    {state.sseMethod === 'GET'
                      ? 'A GET request opens the stream. Choose POST, PUT, PATCH or DELETE next to the address to send a request body with it.'
                      : `Body sent with the ${state.sseMethod} request that opens the stream. Add a Content-Type header for it under Headers.`}
                    {' '}Events only flow from the server, so there is nothing to send once the stream is open.
                  </div>
                  {state.sseMethod !== 'GET' && (
                    <div className="min-h-0 flex-1 border-t border-line">
                      <Editor language="json" theme={theme} value={state.sseBody} onChange={(v) => update({ sseBody: v ?? '' })}
                        loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />
                    </div>
                  )}
                </div>
              )}
              {current === 'headers' && (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="min-h-0 flex-1">
                    <KeyValueTable rows={state.headers} onChange={(headers) => update({ headers })} keyPlaceholder="Header" secretNames bulk />
                  </div>
                  <div className="shrink-0 px-3 pb-2 text-2xs text-fg-subtle">
                    {ws ? 'Browsers cannot set headers on a WebSocket, so a connection with headers goes through the Devvy backend.'
                      : 'Through the backend any header can be sent. Direct from the browser, the server must allow each header (CORS).'}
                    {' '}Changes apply from the next connection.
                  </div>
                </div>
              )}
              {current === 'settings' && (
                <div className="scroll-thin h-full overflow-auto p-3">
                  <div className="flex max-w-2xl flex-col gap-3">
                    <Field label="Transport" hint="Automatic connects straight from the browser when no headers are set, and through the Devvy backend when any header is turned on.">
                      <Segmented value={state.via} onChange={(via) => update({ via })} items={VIAS} className="self-start" />
                    </Field>
                    {ws && (
                      <Field label="Subprotocols" hint="Comma-separated, in order of preference, for example graphql-transport-ws, mqtt. The one the server picks is shown once connected.">
                        <TextInput value={state.subprotocols} onChange={(e) => update({ subprotocols: e.target.value })} placeholder="None" className="font-mono" />
                      </Field>
                    )}
                    <label className="flex items-center justify-between gap-3 text-xs text-fg">
                      <span>Reconnect automatically <span className="text-fg-subtle">{ws ? '(after any close you did not ask for)' : '(when the stream ends or drops; resumes with Last-Event-ID)'}</span></span>
                      <Switch checked={state.autoReconnect} onChange={(v) => update({ autoReconnect: v })} />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="First retry after (ms)" hint={ws ? 'Doubles after each failed attempt, up to 30 seconds.' : 'Doubles after each failed attempt, up to 30 seconds. A retry: value from the server replaces it.'}>
                        <TextInput type="number" min={100} max={30000} step={100} value={state.reconnectDelayMs}
                          onChange={(e) => update({ reconnectDelayMs: Math.max(0, Number(e.target.value) || 0) })}
                          onBlur={() => update((s) => ({ reconnectDelayMs: Math.min(30000, Math.max(100, s.reconnectDelayMs || 1000)) }))} />
                      </Field>
                      <Field label="Retries" hint="Attempts before giving up. 0 keeps trying without a limit.">
                        <TextInput type="number" min={0} max={1000} step={1} value={state.maxRetries}
                          onChange={(e) => update({ maxRetries: Math.min(1000, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
                      </Field>
                    </div>
                    <label className="flex items-center justify-between gap-3 text-xs text-fg">
                      <span>Verify TLS certificates <span className="text-fg-subtle">(backend only)</span></span>
                      <Switch checked={state.verifyTls} onChange={(v) => update({ verifyTls: v })} />
                    </label>
                    {!state.verifyTls && <Note tone="warn">Certificates are not checked: self-signed, expired and wrong-host certificates are accepted. Use this for test servers only.</Note>}
                    <div className="text-2xs text-fg-subtle">Settings apply from the next connection.</div>
                  </div>
                </div>
              )}
              {current === 'templates' && ws && (
                <div className="scroll-thin h-full overflow-auto p-3">
                  <div className="mb-3 flex max-w-2xl items-center gap-2">
                    <TextInput value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Template name" aria-label="Template name"
                      onKeyDown={(e) => { if (e.key === 'Enter') saveTemplate(); }} />
                    <Button onClick={saveTemplate} disabled={!state.draft.body.trim()} className="shrink-0"><Icon name="Save" size={12} />Save current message</Button>
                  </div>
                  {state.templates.length === 0
                    ? <div className="text-xs text-fg-subtle">No templates yet. Write a message on the Message tab, then save it here to send it again later.</div>
                    : state.templates.map((t) => (
                      <div key={t.id} className="mb-1.5 flex max-w-2xl items-center gap-2">
                        <TextInput value={t.name} onChange={(e) => patchTemplate(t.id, { name: e.target.value })} aria-label="Template name" className="w-48 shrink-0" />
                        <Badge>{t.kind}</Badge>
                        <span className="min-w-0 flex-1 truncate font-mono text-2xs text-fg-subtle">{t.body.slice(0, 200).replace(/\s+/g, ' ')}</span>
                        <Button onClick={() => { update({ draft: { kind: t.kind, body: t.body } }); setSection('message'); }}>Load</Button>
                        <IconButton label="Delete template" icon="Trash2" size={13} onClick={() => update((s) => ({ templates: s.templates.filter((x) => x.id !== t.id) }))} />
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </Panel>
        <Handle vertical />
        <Panel defaultSize={58} minSize={20}>
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
              <span className="eyebrow shrink-0">Log</span>
              <TextInput value={filterText} onChange={(e) => { setFilterText(e.target.value); setPages(1); }} placeholder="Filter" aria-label="Filter the log" className="h-6 w-44" />
              <Select value={filterDir} onChange={(v) => { setFilterDir(v); setPages(1); }} choices={DIRS} className="h-6 w-32" />
              <span className="shrink-0 text-2xs text-fg-subtle" data-testid="realtime-count">{visible.length === log.length ? `${log.length.toLocaleString('en-GB')} entries` : `${visible.length.toLocaleString('en-GB')} of ${log.length.toLocaleString('en-GB')}`}</span>
              <div className="ml-auto flex items-center gap-1">
                <label className="mr-1 flex items-center gap-1.5 text-2xs text-fg-muted"><Switch checked={autoScroll} onChange={setAutoScroll} />Auto-scroll</label>
                <IconButton label="Export log as JSON" icon="FileJson" disabled={!visible.length} onClick={() => downloadText(exportLog(visible, 'json'), `${ws ? 'websocket' : 'sse'}-log-${stamp()}.json`, 'application/json')} />
                <IconButton label="Export log as text" icon="FileText" disabled={!visible.length} onClick={() => downloadText(exportLog(visible, 'text'), `${ws ? 'websocket' : 'sse'}-log-${stamp()}.txt`)} />
                <IconButton label="Copy log" icon="Copy" disabled={!visible.length} onClick={() => copyText(exportLog(visible, 'text'))} />
                <IconButton label="Clear log" icon="Eraser" disabled={!log.length} onClick={() => { session.clearLog(); setExpanded({}); setPages(1); }} />
              </div>
            </div>
            <div ref={listRef} className="scroll-thin min-h-0 flex-1 overflow-auto" data-testid="realtime-log">
              {log.length === 0 && <Empty icon={ws ? 'Cable' : 'Radio'} title="Nothing yet" hint={ws ? 'Connect, then send a message. Everything sent and received is listed here.' : 'Connect to list each event as it arrives.'} />}
              {log.length > 0 && visible.length === 0 && <div className="p-4 text-center text-xs text-fg-subtle">No entry matches the filter.</div>}
              {session.dropped > 0 && rows.length === visible.length && <div className="border-b border-line/60 px-3 py-1 text-2xs text-fg-subtle">{`The log keeps the last ${LOG_LIMIT.toLocaleString('en-GB')} entries; ${session.dropped.toLocaleString('en-GB')} older ones were dropped.`}</div>}
              {rows.length < visible.length && (
                <div className="border-b border-line/60 px-3 py-1"><Button variant="ghost" onClick={() => { setAutoScroll(false); setPages((p) => p + 1); }}>{`Show ${Math.min(PAGE, visible.length - rows.length)} earlier entries`}</Button></div>
              )}
              {rows.map((e) => <LogRow key={e.id} entry={e} open={!!expanded[e.id]} onToggle={() => setExpanded((x) => ({ ...x, [e.id]: !x[e.id] }))} />)}
            </div>
          </div>
        </Panel>
      </PanelGroup>
    </div>
  );
}

/**
 * REST API Tester: the GraphQL body. Query and variables editors with schema-aware completion,
 * hover and validation, a schema explorer, an operation picker and a subscription runner.
 * Queries and mutations are sent by the tester's own Send button; this component only sends
 * subscriptions (over a WebSocket) and asks the parent to fetch the schema when the user says so.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import { Badge, Button, Empty, Handle, Icon, IconButton, Note, Panel, PanelGroup, Select, TextInput, cn, copyText, downloadText, editorOptions, useVars } from '@/kit';
import {
  clearCachedSchema, completionsAt, explorerModel, getCachedSchema, hoverAt, listOperations, onSchemaCacheChange, operationType,
  parseVariables, prettifyQuery, schemaFromIntrospection, schemaToSDL, searchSchema, setCachedSchema, subscribe, validateQuery,
} from '@/api/rest-graphql';

const MARKER_OWNER = 'rest-graphql';
const EXPLORER_KEY = 'devvy:rest-graphql:explorer';
const NO_OPERATION = '__none';
const MAX_EVENTS = 1000;
const COMPLETION_KINDS = { field: 'Field', argument: 'Property', type: 'Class', enum: 'EnumMember', directive: 'Function', variable: 'Variable', keyword: 'Keyword', fragment: 'Reference' };

const clock = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const stamp = (t) => { const d = new Date(t); return `${d.toLocaleTimeString('en-GB', { hour12: false })}.${String(d.getMilliseconds()).padStart(3, '0')}`; };
const readFlag = (key) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const writeFlag = (key, on) => { try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* private mode */ } };

export default function RestGraphql({ query = '', variables = '', operationName = '', onChange, endpoint = '', fetchSchema, subscriptionParams, theme }) {
  const { resolve } = useVars();
  const [, setCacheTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [schemaError, setSchemaError] = useState('');
  const [explorerOpen, setExplorerOpen] = useState(() => readFlag(EXPLORER_KEY));
  const [events, setEvents] = useState([]);
  const [running, setRunning] = useState(false);
  const [subError, setSubError] = useState('');
  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const disposables = useRef([]);
  const subscription = useRef(null);
  const live = useRef({ endpoint, query });
  live.current = { endpoint, query };

  useEffect(() => onSchemaCacheChange(() => setCacheTick((n) => n + 1)), []);
  const cached = getCachedSchema(endpoint);
  const schema = cached?.schema ?? null;
  const model = useMemo(() => (schema ? explorerModel(schema) : null), [schema]);

  /* ---- operations -------------------------------------------------------------------------- */
  const operations = useMemo(() => listOperations(query), [query]);
  const activeType = useMemo(() => operationType(query, operationName), [query, operationName]);
  // A picked operation that was renamed or deleted is no longer a choice.
  useEffect(() => {
    if (operationName && operations.length && !operations.some((o) => o.name === operationName)) onChange?.({ graphqlOperation: '' });
  }, [operations, operationName, onChange]);

  /* ---- schema ------------------------------------------------------------------------------ */
  const fetchNow = useCallback(async () => {
    if (!endpoint || !fetchSchema) return;
    const at = endpoint;
    setBusy(true); setSchemaError('');
    try { setCachedSchema(at, schemaFromIntrospection(await fetchSchema())); }
    catch (e) { setSchemaError(e?.message || 'The schema could not be fetched.'); }
    finally { setBusy(false); }
  }, [endpoint, fetchSchema]);
  useEffect(() => { setSchemaError(''); }, [endpoint]);
  const sdl = useCallback(() => (schema ? schemaToSDL(schema) : ''), [schema]);

  /* ---- editor: completion, hover, markers -------------------------------------------------- */
  const onMount = useCallback((editor, monaco) => {
    editorRef.current = editor; monacoRef.current = monaco;
    if (!monaco?.languages) return;
    if (!monaco.languages.getLanguages().some((l) => l.id === 'graphql')) monaco.languages.register({ id: 'graphql' });
    // Providers are per language, not per editor: answer only for this editor's own document.
    const mine = (m) => m === editor.getModel();
    const schemaNow = () => getCachedSchema(live.current.endpoint)?.schema ?? null;
    disposables.current.push(
      monaco.languages.registerCompletionItemProvider('graphql', {
        triggerCharacters: ['{', '(', '$', '@', '.', ':', ' '],
        provideCompletionItems(m, position, context) {
          if (!mine(m)) return { suggestions: [] };
          const before = m.getLineContent(position.lineNumber).slice(0, position.column - 1);
          // A space opens the list only where a value or a type is next, not after every word.
          if (context?.triggerCharacter === ' ' && !/(:|\bon|\.\.\.|[({,])\s$/.test(before)) return { suggestions: [] };
          const typed = /[$@]?[_A-Za-z0-9]*$/.exec(before)[0].length;
          const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: position.column - typed, endColumn: position.column };
          const kinds = monaco.languages.CompletionItemKind;
          return {
            suggestions: completionsAt(schemaNow(), m.getValue(), position.lineNumber, position.column).map((c, i) => ({
              label: c.label, kind: kinds[COMPLETION_KINDS[c.kind]] ?? kinds.Text, detail: c.detail, documentation: c.documentation || undefined,
              insertText: c.insertText, filterText: c.label, sortText: String(i).padStart(5, '0'), range,
              tags: c.deprecated ? [monaco.languages.CompletionItemTag?.Deprecated ?? 1] : undefined,
              command: c.kind === 'argument' ? { id: 'editor.action.triggerSuggest', title: 'Suggest a value' } : undefined,
            })),
          };
        },
      }),
      monaco.languages.registerHoverProvider('graphql', {
        provideHover(m, position) {
          if (!mine(m)) return null;
          const h = hoverAt(schemaNow(), m.getValue(), position.lineNumber, position.column);
          if (!h) return null;
          return {
            range: { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: h.startColumn, endColumn: h.endColumn },
            contents: [{ value: `\`\`\`graphql\n${h.signature}\n\`\`\`` }, ...(h.description ? [{ value: h.description }] : [])],
          };
        },
      }),
    );
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const monaco = monacoRef.current; const m = editorRef.current?.getModel?.();
      if (!monaco?.editor?.setModelMarkers || !m) return;
      const severity = monaco.MarkerSeverity ?? { Error: 8, Warning: 4 };
      monaco.editor.setModelMarkers(m, MARKER_OWNER, validateQuery(schema, query).map((k) => ({
        message: k.message, severity: k.severity === 'error' ? severity.Error : severity.Warning,
        startLineNumber: k.startLine, startColumn: k.startColumn, endLineNumber: k.endLine, endColumn: k.endColumn,
        tags: k.severity === 'warning' && /deprecated/i.test(k.message) ? [monaco.MarkerTag?.Deprecated ?? 2] : undefined,
      })));
    }, 250);
    return () => clearTimeout(timer);
  }, [query, schema]);

  useEffect(() => () => {
    disposables.current.forEach((d) => { try { d.dispose(); } catch { /* already gone */ } });
    disposables.current = [];
    const m = editorRef.current?.getModel?.();
    try { if (m && !m.isDisposed?.()) monacoRef.current?.editor?.setModelMarkers?.(m, MARKER_OWNER, []); } catch { /* the editor is gone */ }
    subscription.current?.stop();
    subscription.current = null;
  }, []);

  const prettify = () => {
    try { onChange?.({ graphqlQuery: prettifyQuery(query) }); }
    catch (e) { toast.error(e.message); }
  };

  const insertAtCursor = useCallback((text) => {
    const editor = editorRef.current;
    if (!editor?.executeEdits) { copyText(text, `Copied ${text}`); return; }
    editor.executeEdits(MARKER_OWNER, [{ range: editor.getSelection(), text, forceMoveMarkers: true }]);
    editor.focus();
  }, []);

  /* ---- subscriptions ----------------------------------------------------------------------- */
  const stopSubscription = useCallback(() => { subscription.current?.stop(); subscription.current = null; setRunning(false); }, []);
  const startSubscription = () => {
    setSubError('');
    try {
      if (!endpoint) throw new Error('Enter the endpoint URL first.');
      const vars = parseVariables(resolve(variables).text);
      subscription.current?.stop();
      const run = { stop: () => {} };
      subscription.current = run;
      setRunning(true);
      const handle = subscribe({
        url: endpoint, query: resolve(query).text, variables: vars, operationName: operationName || undefined,
        connectionParams: async () => (await subscriptionParams?.()) ?? {},
        onEvent: (event) => {
          setEvents((list) => (list.length >= MAX_EVENTS ? [...list.slice(list.length - MAX_EVENTS + 1), event] : [...list, event]));
          if ((event.type === 'closed' || event.type === 'error') && subscription.current === run) { subscription.current = null; setRunning(false); }
        },
      });
      run.stop = () => handle.stop();
    } catch (e) { subscription.current = null; setRunning(false); setSubError(e?.message || 'The subscription could not start.'); }
  };
  const eventsJson = useCallback(() => JSON.stringify(events.map((e) => ({ ...e, at: new Date(e.at).toISOString() })), null, 2), [events]);
  const isSubscription = activeType === 'subscription';
  const showLog = isSubscription || running || events.length > 0;
  const needsPick = operations.length > 1 && !operationName;

  const status = busy ? 'Fetching schema...' : cached ? `Schema loaded ${clock(cached.fetchedAt)}, ${cached.typeCount} types` : 'No schema';

  return (
    <div className="flex h-full min-h-0 w-full flex-col" data-testid="rest-graphql">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
        <span className={cn('min-w-0 shrink truncate text-xs', cached ? 'text-fg-muted' : 'text-fg-subtle')} data-testid="graphql-schema-status" title={endpoint ? `Schema for ${endpoint}` : 'Enter the endpoint URL to fetch its schema'}>{status}</span>
        <Button variant="ghost" className="h-6 shrink-0 px-2" disabled={busy || !endpoint || !fetchSchema} onClick={fetchNow}
          title={endpoint ? 'Sends one introspection query to the endpoint with this request\'s auth and headers' : 'Enter the endpoint URL first'}>
          <Icon name="RefreshCw" size={12} className={busy ? 'animate-spin' : undefined} />{cached ? 'Refresh schema' : 'Fetch schema'}
        </Button>
        {operations.length > 1 && (
          <div className="flex min-w-0 shrink-0 items-center gap-1.5">
            <span className="text-2xs text-fg-subtle">Operation</span>
            <Select className={cn('h-6 w-48', needsPick && 'border-warn/60')} value={operationName || NO_OPERATION} onChange={(v) => onChange?.({ graphqlOperation: v === NO_OPERATION ? '' : v })}
              choices={[{ value: NO_OPERATION, label: 'Choose an operation to send' }, ...operations.filter((o) => o.name).map((o) => ({ value: o.name, label: `${o.name} (${o.type})` }))]} />
          </div>
        )}
        <div className="min-w-0 flex-1" />
        {isSubscription && (running
          ? <Button variant="danger" className="h-6 shrink-0 px-2" onClick={stopSubscription}><Icon name="Square" size={11} />Stop</Button>
          : <Button variant="primary" className="h-6 shrink-0 px-2" disabled={!endpoint} onClick={startSubscription} title={endpoint ? 'Open a WebSocket to the endpoint and run this subscription' : 'Enter the endpoint URL first'}><Icon name="Radio" size={12} />Subscribe</Button>)}
        <div className="flex shrink-0 items-center gap-0.5">
          <IconButton label="Prettify (comments are removed)" icon="WandSparkles" disabled={!query.trim()} onClick={prettify} />
          <IconButton label={explorerOpen ? 'Hide schema explorer' : 'Show schema explorer'} icon="BookOpen" active={explorerOpen} onClick={() => { writeFlag(EXPLORER_KEY, !explorerOpen); setExplorerOpen(!explorerOpen); }} />
          <IconButton label="Copy schema as SDL" icon="Copy" disabled={!schema} onClick={() => copyText(sdl(), 'Schema copied')} />
          <IconButton label="Download schema as SDL" icon="Download" disabled={!schema} onClick={() => downloadText(sdl(), 'schema.graphql', 'application/graphql')} />
          {cached && <IconButton label="Forget this schema" icon="Trash2" onClick={() => clearCachedSchema(endpoint)} />}
        </div>
      </div>
      {schemaError && (
        <div className="shrink-0 border-b border-line p-2">
          <Note tone="danger"><div className="flex items-start gap-2"><span className="min-w-0 flex-1 break-words">Schema not loaded. {schemaError}</span>
            <button type="button" className="shrink-0 underline" onClick={() => setSchemaError('')}>Dismiss</button></div></Note>
        </div>
      )}
      {needsPick && (
        <div className="shrink-0 border-b border-line px-3 py-1 text-2xs text-warn">This document has {operations.length} operations. Choose the one to send; a server rejects the request without it.</div>
      )}
      <div className="min-h-0 flex-1">
        <PanelGroup direction="vertical">
          <Panel id="gql-editors" order={1} minSize={20}>
            <PanelGroup direction="horizontal">
              <Panel id="gql-query" order={1} defaultSize={explorerOpen ? 42 : 60} minSize={20}>
                <div className="flex h-full flex-col"><div className="eyebrow px-3 py-1.5">Query</div><div className="min-h-0 flex-1">
                  <Editor language="graphql" theme={theme} value={query} onChange={(v) => onChange?.({ graphqlQuery: v ?? '' })} onMount={onMount}
                    loading={<div className="h-full w-full bg-panel" />} options={{ ...editorOptions, quickSuggestions: { other: true, comments: false, strings: false }, suggestOnTriggerCharacters: true }} />
                </div></div>
              </Panel>
              <Handle />
              <Panel id="gql-variables" order={2} minSize={15}>
                <div className="flex h-full flex-col"><div className="eyebrow px-3 py-1.5">Variables (JSON)</div><div className="min-h-0 flex-1">
                  <Editor language="json" theme={theme} value={variables} onChange={(v) => onChange?.({ graphqlVariables: v ?? '' })} loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />
                </div></div>
              </Panel>
              {explorerOpen && <Handle />}
              {explorerOpen && (
                <Panel id="gql-explorer" order={3} defaultSize={30} minSize={18}>
                  <SchemaExplorer model={model} busy={busy} canFetch={!!endpoint && !!fetchSchema} onFetch={fetchNow} onInsert={insertAtCursor} resetKey={endpoint} />
                </Panel>
              )}
            </PanelGroup>
          </Panel>
          {showLog && <Handle vertical />}
          {showLog && (
            <Panel id="gql-events" order={2} defaultSize={38} minSize={15}>
              <EventLog events={events} running={running} error={subError} onClear={() => setEvents([])} json={eventsJson} />
            </Panel>
          )}
        </PanelGroup>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------- */
/* Subscription events                                                                        */
/* ----------------------------------------------------------------------------------------- */

const EVENT_TONE = { next: 'accent', error: 'warn', connected: 'info', connecting: 'muted', complete: 'muted', closed: 'muted' };

function EventLog({ events, running, error, onClear, json }) {
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [events.length]);
  const received = events.filter((e) => e.type === 'next').length;
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel" data-testid="graphql-events">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3">
        <span className="eyebrow">Subscription events</span>
        <span className="min-w-0 flex-1 truncate text-2xs text-fg-subtle">{running ? 'Listening' : 'Not connected'}{events.length ? `, ${received} received` : ''}</span>
        <IconButton label="Copy events as JSON" icon="Copy" disabled={!events.length} onClick={() => copyText(json(), 'Events copied')} />
        <IconButton label="Download events as JSON" icon="Download" disabled={!events.length} onClick={() => downloadText(json(), 'subscription-events.json', 'application/json')} />
        <IconButton label="Clear events" icon="Eraser" disabled={!events.length} onClick={onClear} />
      </div>
      <div className="shrink-0 border-b border-line px-3 py-1 text-2xs text-fg-subtle">
        Subscriptions use a WebSocket (graphql-transport-ws) straight from this app. A browser WebSocket cannot send headers, so this request&apos;s auth is sent as connection parameters instead of headers.
      </div>
      {error && <div className="shrink-0 p-2"><Note tone="danger">{error}</Note></div>}
      <div className="scroll-thin min-h-0 flex-1 overflow-auto">
        {!events.length ? <div className="px-3 py-3 text-xs text-fg-subtle">No events yet. Press Subscribe to connect; each message from the server is listed here, newest last.</div> : (
          <ul className="divide-y divide-line">
            {events.map((e, i) => (
              <li key={i} className="flex items-start gap-2 px-3 py-1.5 text-xs">
                <span className="shrink-0 pt-px font-mono text-2xs text-fg-subtle">{stamp(e.at)}</span>
                <span className="w-[78px] shrink-0"><Badge tone={EVENT_TONE[e.type] ?? 'muted'}>{e.type}</Badge></span>
                {e.data !== undefined && <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-[11.5px] leading-[17px] text-fg">{e.type === 'error' && e.data?.message && !e.data.errors ? e.data.message : JSON.stringify(e.data, null, 2)}</pre>}
              </li>
            ))}
          </ul>
        )}
        <div ref={end} />
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------- */
/* Schema explorer                                                                            */
/* ----------------------------------------------------------------------------------------- */

const KIND_LABEL = { object: 'type', interface: 'interface', union: 'union', enum: 'enum', input: 'input', scalar: 'scalar' };

function TypeLink({ text, name, onOpen }) {
  // "[User!]!" keeps its brackets; only the name inside is the link.
  const at = text.indexOf(name);
  if (at < 0) return <span className="font-mono text-fg-muted">{text}</span>;
  return (
    <span className="font-mono text-fg-subtle">{text.slice(0, at)}
      <button type="button" className="text-info hover:underline" onClick={() => onOpen(name)}>{name}</button>{text.slice(at + name.length)}
    </span>
  );
}

function Deprecated({ reason }) {
  if (reason == null) return null;
  return <span className="inline-flex items-center gap-1" title={reason || 'Deprecated'}><Badge tone="warn">Deprecated</Badge>{reason && <span className="text-2xs text-warn">{reason}</span>}</span>;
}

function ArgList({ args, onOpen }) {
  if (!args.length) return null;
  return (
    <ul className="mt-1 space-y-0.5 border-l border-line pl-2">
      {args.map((a) => (
        <li key={a.name} className="text-[11.5px]">
          <span className="font-mono text-fg-muted">{a.name}</span><span className="text-fg-subtle">: </span><TypeLink text={a.type} name={a.namedType} onOpen={onOpen} />
          {a.defaultValue != null && <span className="font-mono text-fg-subtle"> = {a.defaultValue}</span>}
          {a.deprecationReason != null && <> <Deprecated reason={a.deprecationReason} /></>}
          {a.description && <div className="text-2xs text-fg-subtle">{a.description}</div>}
        </li>
      ))}
    </ul>
  );
}

function SchemaExplorer({ model, busy, canFetch, onFetch, onInsert, resetKey }) {
  const [text, setText] = useState('');
  const [path, setPath] = useState([]);
  useEffect(() => { setPath([]); setText(''); }, [resetKey]);
  const hits = useMemo(() => (model && text.trim() ? searchSchema(model, text, 150) : []), [model, text]);
  const open = (name) => { if (model?.byName[name]) { setText(''); setPath((p) => (p[p.length - 1] === name ? p : [...p, name])); } };
  const current = model && path.length ? model.byName[path[path.length - 1]] : null;

  if (!model) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-panel" data-testid="graphql-explorer">
        <div className="eyebrow px-3 py-1.5">Schema</div>
        <Empty icon="BookOpen" title="No schema yet" hint="Fetch the schema to browse its types and to get completion and checks in the query editor. One introspection query is sent to the endpoint.">
          <Button disabled={!canFetch || busy} onClick={onFetch}>{busy ? 'Fetching...' : 'Fetch schema'}</Button>
        </Empty>
      </div>
    );
  }

  const roots = [['Query', model.roots.query], ['Mutation', model.roots.mutation], ['Subscription', model.roots.subscription]].filter(([, n]) => n);
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel" data-testid="graphql-explorer">
      <div className="flex shrink-0 items-center gap-1.5 px-3 py-1.5">
        <span className="eyebrow shrink-0">Schema</span>
        <TextInput className="h-6" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search types, fields, arguments" aria-label="Search the schema" />
      </div>
      {!text.trim() && path.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-y border-line px-2 py-1 text-2xs">
          <IconButton label="Back" icon="ArrowLeft" size={13} className="h-5 w-5" onClick={() => setPath((p) => p.slice(0, -1))} />
          <button type="button" className="text-fg-muted hover:text-fg" onClick={() => setPath([])}>Schema</button>
          {path.map((name, i) => (
            <React.Fragment key={`${name}-${i}`}>
              <Icon name="ChevronRight" size={11} className="text-fg-subtle" />
              <button type="button" className={cn('font-mono hover:text-fg', i === path.length - 1 ? 'text-fg' : 'text-fg-muted')} onClick={() => setPath((p) => p.slice(0, i + 1))}>{name}</button>
            </React.Fragment>
          ))}
        </div>
      )}
      <div className="scroll-thin min-h-0 flex-1 overflow-auto px-3 pb-3 text-xs">
        {text.trim() ? (
          hits.length ? (
            <ul className="space-y-0.5">
              {hits.map((h, i) => (
                <li key={i}>
                  <button type="button" className="flex w-full items-baseline gap-1.5 rounded px-1 py-0.5 text-left hover:bg-hover" onClick={() => open(h.type)}>
                    <span className={cn('font-mono', h.deprecated ? 'text-fg-subtle line-through' : 'text-fg')}>{h.kind === 'type' ? h.name : h.kind === 'argument' ? `${h.type}.${h.field}(${h.name})` : `${h.type}.${h.name}`}</span>
                    <span className="min-w-0 truncate font-mono text-2xs text-fg-subtle">{h.detail}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <div className="py-2 text-fg-subtle">Nothing in this schema matches &quot;{text.trim()}&quot;.</div>
        ) : current ? (
          <div>
            <div className="flex items-center gap-2 py-1"><span className="font-mono text-[13px] font-medium text-fg">{current.name}</span><Badge>{KIND_LABEL[current.kind]}</Badge></div>
            {current.description && <p className="whitespace-pre-wrap pb-2 text-fg-muted">{current.description}</p>}
            {current.interfaces.length > 0 && <Section title="Implements">{current.interfaces.map((n) => <NameRow key={n} name={n} onOpen={open} />)}</Section>}
            {current.fields.length > 0 && (
              <Section title={`Fields (${current.fields.length})`}>
                {current.fields.map((f) => (
                  <div key={f.name} className="py-1">
                    <div className="flex flex-wrap items-baseline gap-x-1">
                      <button type="button" className={cn('font-mono hover:underline', f.deprecationReason != null ? 'text-fg-subtle line-through' : 'text-fg')} title="Insert this field at the cursor in the query" onClick={() => onInsert(f.name)}>{f.name}</button>
                      <span className="text-fg-subtle">:</span><TypeLink text={f.type} name={f.namedType} onOpen={open} />
                      <Deprecated reason={f.deprecationReason} />
                    </div>
                    {f.description && <div className="whitespace-pre-wrap text-2xs text-fg-subtle">{f.description}</div>}
                    <ArgList args={f.args} onOpen={open} />
                  </div>
                ))}
              </Section>
            )}
            {current.inputFields.length > 0 && <Section title={`Input fields (${current.inputFields.length})`}><ArgList args={current.inputFields} onOpen={open} /></Section>}
            {current.enumValues.length > 0 && (
              <Section title={`Values (${current.enumValues.length})`}>
                {current.enumValues.map((v) => (
                  <div key={v.name} className="py-0.5">
                    <button type="button" className={cn('font-mono hover:underline', v.deprecationReason != null ? 'text-fg-subtle line-through' : 'text-fg')} title="Insert this value at the cursor in the query" onClick={() => onInsert(v.name)}>{v.name}</button>
                    {v.deprecationReason != null && <> <Deprecated reason={v.deprecationReason} /></>}
                    {v.description && <div className="text-2xs text-fg-subtle">{v.description}</div>}
                  </div>
                ))}
              </Section>
            )}
            {current.possibleTypes.length > 0 && <Section title={current.kind === 'union' ? 'Possible types' : 'Implemented by'}>{current.possibleTypes.map((n) => <NameRow key={n} name={n} onOpen={open} />)}</Section>}
            {current.kind === 'scalar' && !current.description && <div className="text-fg-subtle">A scalar value. The schema gives no description.</div>}
          </div>
        ) : (
          <div>
            <Section title="Root types">
              {roots.map(([label, name]) => (
                <div key={label} className="flex items-baseline gap-1.5 py-0.5"><span className="w-20 shrink-0 text-fg-muted">{label}</span>
                  <button type="button" className="font-mono text-info hover:underline" onClick={() => open(name)}>{name}</button></div>
              ))}
            </Section>
            <Section title={`All types (${model.typeCount})`}>
              {model.types.map((t) => (
                <button key={t.name} type="button" className="flex w-full items-baseline gap-1.5 rounded px-1 py-0.5 text-left hover:bg-hover" onClick={() => open(t.name)}>
                  <span className="font-mono text-fg">{t.name}</span><span className="text-2xs text-fg-subtle">{KIND_LABEL[t.kind]}</span>
                </button>
              ))}
            </Section>
            {model.directives.length > 0 && (
              <Section title={`Directives (${model.directives.length})`}>
                {model.directives.map((d) => (
                  <div key={d.name} className="py-1">
                    <button type="button" className="font-mono text-fg hover:underline" title="Insert this directive at the cursor in the query" onClick={() => onInsert(`@${d.name}`)}>@{d.name}</button>
                    {d.description && <div className="whitespace-pre-wrap text-2xs text-fg-subtle">{d.description}</div>}
                    <ArgList args={d.args} onOpen={open} />
                  </div>
                ))}
              </Section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return <div className="pb-2"><div className="eyebrow pb-1 pt-2">{title}</div>{children}</div>;
}
function NameRow({ name, onOpen }) {
  return <div className="py-0.5"><button type="button" className="font-mono text-info hover:underline" onClick={() => onOpen(name)}>{name}</button></div>;
}

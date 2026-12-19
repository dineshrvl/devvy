import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SERVERS } from '~/platform/servers';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import {
  BackendOffline, Badge, Button, Empty, Handle, Icon, IconButton, MissingVars, NotConnected, Note, PaneHead, Panel, PanelGroup, SecretNotice, Segmented, Select, Switch, TextInput,
  cn, copyText, downloadText, editorOptions, inputCls, readOnlyEditorOptions, useAppTheme, useBackend, useSecrets, useVars, backendBase,
} from '@/kit';
import KeyValueTable from '@/api/KeyValueTable';
import { GrpcPairs, GrpcTimeline } from '@/api/GrpcResponse';
import { emptyRow, fmtMs, isReference, isSensitiveName, rid } from '@/api/rest-model';
import { send } from '@/api/rest-send';
import { loadCollection, saveCollection } from '@/api/rest-io';
import { defaultState } from '@/api/rest-model';
import { useWebOnly } from '~/platform/localEngine';
import { ConnectLocalButton } from '~/shell/LocalEngine';
import { GRPC_CODES, WEB_NO_REQUEST_STREAM, buildCall, missingTypes, nativeTarget, parseProto, readConnect, readGrpcWeb, skeleton, unresolvedImports } from '@/api/proto';
import {
  BackendDown, KIND_LABEL, NeedsRestart, RESTART_HINT, applyEvent, cancelLive, emptyLive, engineState, kindOf, metadataProblem, nativeCall, nativeEnd, nativeSend,
  reflect, requestMessages, schemaToProtoFile, tlsPayload, tlsProblem, webCall, detailLines,
} from '@/api/grpc-native';

const session = new Map();

/** On the public web app the server does not make native gRPC calls for visitors: they come from the user's own computer. */
const WEB_NATIVE = 'Native gRPC and server reflection connect from your own computer, so they work in the desktop app, the VS Code extension, or this website once it is connected to Devvy on this computer. Or choose gRPC-Web or Connect, which call the server straight from your browser (the server must allow calls from web pages).';
/**
 * The older native route (/api/grpc/call, used only by a backend that has not been restarted since an update) still
 * checks this fixed token (backend/server.py require_desktop_token). It is not a secret and not a sign-in: every Devvy
 * backend accepts the same value, and the route is never served on the public web server.
 */
const LEGACY_GRPC_ROUTE_TOKEN = 'desktop-token';
const sessionOf = (tabId) => { if (!session.has(tabId)) session.set(tabId, { result: null, schema: null, callId: null }); return session.get(tabId); };

const TRANSPORTS = [
  { value: 'native', label: 'gRPC (through the backend)' },
  { value: 'grpc-web', label: 'gRPC-Web' },
  { value: 'connect', label: 'Connect (JSON)' },
];
const ABOUT = {
  native: 'Native gRPC over HTTP/2, called by the Devvy backend. It makes all four kinds of call: unary, server stream, client stream and bidirectional stream, and returns response headers and trailers. The deadline, TLS and client certificates are in the Settings tab. Services come from .proto files or from the server itself (reflection).',
  'grpc-web': 'For servers and proxies that speak gRPC-Web (Envoy, grpc-web, Connect, tonic-web, ASP.NET Core gRPC-Web). Unary and server-streaming calls; the replies of a stream are shown as they arrive. The gRPC-Web protocol has no client or bidirectional streaming: use native gRPC for those. Messages are encoded on this device.',
  connect: 'For Connect servers (connect-go, connect-es, connect-kotlin ...), using the JSON codec. Unary and server-streaming calls; the replies of a stream are shown as they arrive. Client and bidirectional streaming are not sent over Connect here: use native gRPC for those.',
};
const EXAMPLE = `syntax = "proto3";

package helloworld;

service Greeter {
  rpc SayHello (HelloRequest) returns (HelloReply);
  rpc SayHelloStream (HelloRequest) returns (stream HelloReply);
  rpc SayHelloToMany (stream HelloRequest) returns (HelloReply);
  rpc Chat (stream HelloRequest) returns (stream HelloReply);
}

message HelloRequest {
  string name = 1;
}

message HelloReply {
  string message = 1;
}
`;
/** A reflected schema larger than this stays in memory only: it would crowd out other tabs in local storage. */
const MAX_STORED_SCHEMA = 300000;

const rowsOf = (v) => {
  const list = Array.isArray(v) ? v.filter((r) => r && typeof r === 'object').map((r) => ({ id: r.id ?? rid(), key: String(r.key ?? ''), value: String(r.value ?? ''), enabled: r.enabled !== false })) : [];
  return list.length ? list : [emptyRow()];
};
const filesOf = (v) => (Array.isArray(v) ? v.filter((f) => f && typeof f.content === 'string').map((f) => ({ name: String(f.name || 'import.proto'), content: f.content })) : []);
const hides = (r) => !!r.value && isSensitiveName(r.key) && !isReference(r.value);
const kindSuffix = (x) => (x.clientStreaming && x.serverStreaming ? '  (bidirectional stream)' : x.clientStreaming ? '  (client stream)' : x.serverStreaming ? '  (server stream)' : '');
const areaCls = cn(inputCls, 'scroll-thin h-24 resize-y py-1.5 font-mono leading-snug');

/** Read the error the older backend route returns ("gRPC Error: StatusCode.NOT_FOUND: text") into a status. */
function legacyError(detail) {
  const m = String(detail).match(/gRPC Error:\s*StatusCode\.([A-Z_]+):\s*([\s\S]*)$/);
  if (m) { const code = GRPC_CODES.indexOf(m[1]); return { code: code < 0 ? 2 : code, codeName: m[1], message: m[2] }; }
  return null;
}
/** Let the user choose a text file (a .pem certificate or key) and hand over its text. */
function pickText(accept, onText) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = accept;
  input.onchange = async () => { const f = input.files?.[0]; if (f) onText(await f.text(), f.name); };
  input.click();
}

function PemField({ label, hint, value, onChange, secret = false }) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-2">
        <span className="text-fg">{label}</span>
        <span className="flex-1" />
        <Button size="sm" onClick={() => pickText('.pem,.crt,.cer,.key,text/plain', (text) => onChange(text))}><Icon name="Upload" size={12} />Load file</Button>
        {value && <Button size="sm" onClick={() => onChange('')}>Clear</Button>}
      </div>
      {secret && value
        ? <div className="rounded-md border border-line bg-raised px-2 py-1.5 font-mono text-fg-muted">Private key loaded ({value.length.toLocaleString()} characters). It is not shown.</div>
        : <textarea value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} className={areaCls} placeholder={secret ? '-----BEGIN PRIVATE KEY-----' : '-----BEGIN CERTIFICATE-----'} />}
      {hint && <div className="mt-1 text-fg-subtle">{hint}</div>}
    </div>
  );
}

export default function GrpcTester({ tab, setTabs, editorTheme }) {
  const { monacoTheme } = useAppTheme();
  const theme = editorTheme || monacoTheme;
  const { vars, resolve } = useVars();
  const backend = useBackend();
  const tabId = tab.tabId;
  const mem = sessionOf(tabId);
  const d = tab.data ?? {};
  const { secrets, setSecrets, keep, setKeep } = useSecrets(tab, setTabs);

  const [server, setServer] = useState(d.serverUrl || '');
  const [transport, setTransport] = useState(TRANSPORTS.some((t) => t.value === d.transport) ? d.transport : 'native');
  const [tls, setTls] = useState(d.tls === true);
  const [timeout, setTimeoutSec] = useState(Number(d.timeout) > 0 ? Number(d.timeout) : 30);
  const [source, setSource] = useState(d.source === 'reflection' ? 'reflection' : 'proto');
  const [proto, setProto] = useState(d.protoContent || '');
  const [protoName, setProtoName] = useState(d.protoName || 'service.proto');
  const [imports, setImports] = useState(() => filesOf(d.protoImports));
  const [schema, setSchema] = useState(() => mem.schema ?? d.schema ?? null);
  const [service, setService] = useState(d.service || '');
  const [method, setMethod] = useState(d.method || '');
  const [message, setMessage] = useState(d.requestData || '{}');
  const [metadata, setMetadata] = useState(() => rowsOf(d.metadata).map((r) => (r.value === '' && d.__secret?.rows?.[r.id] !== undefined ? { ...r, value: d.__secret.rows[r.id] } : r)));
  const [caCert, setCaCert] = useState(d.caCert || '');
  const [clientCert, setClientCert] = useState(d.clientCert || '');
  const [serverName, setServerName] = useState(d.serverName || '');
  const [proxy, setProxy] = useState(d.proxy || '');
  const [keepOpen, setKeepOpen] = useState(d.keepOpen === true);
  const [postScript, setPostScript] = useState(d.postScript || '');
  const [savedItem, setSavedItem] = useState(d.collectionItemId || null);
  const [delayMs, setDelayMs] = useState(Number(d.messageDelay) > 0 ? Number(d.messageDelay) : 0);
  const [section, setSection] = useState(d.protoContent || d.source === 'reflection' ? 'message' : 'proto');
  const [resTab, setResTab] = useState('messages');
  const [loading, setLoading] = useState(false);
  const [reflecting, setReflecting] = useState(false);
  const [reflectError, setReflectError] = useState('');
  /** Whether the backend has the new gRPC routes: true, false (needs a restart), null (not known). */
  const [engine, setEngine] = useState(null);
  const [, bump] = useState(0);
  const abortRef = useRef(null);
  const fileInput = useRef(null);
  const frame = useRef(0);
  const autoMessage = useRef(!d.requestData || d.requestData.trim() === '{}');
  const clientKey = secrets.clientKey ?? '';
  const native = transport === 'native';
  // On the web app, native gRPC needs Devvy on this computer (platform/localEngine.ts).
  const HOSTED = useWebOnly();

  /** Redraw at most once per frame while a stream is arriving. */
  const refresh = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => { frame.current = 0; bump((n) => n + 1); });
  }, []);
  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); }, []);
  useEffect(() => { let on = true; engineState().then((s) => { if (on) setEngine(s); }); return () => { on = false; }; }, [backend.up]);

  /* ---- storage: metadata values with sensitive names and the client key stay in memory ---- */
  const persist = useCallback((patch) => {
    setTabs((prev) => prev.map((t) => {
      if (t.tabId !== tabId) return t;
      const { response: _old, ...rest } = t.data ?? {};
      const next = { ...rest, ...patch };
      if (patch.metadata) {
        const rows = {};
        next.metadata = patch.metadata.map((r) => { if (!hides(r)) return r; rows[r.id] = r.value; return { ...r, value: '' }; });
        next.__secret = { ...(rest.__secret ?? {}), rows };
      }
      return { ...t, data: next };
    }));
  }, [setTabs, tabId]);
  /* ---- collection item: a gRPC call can be saved to the REST API Tester's collection and run by its runner ---- */
  const saveToCollection = () => {
    if (!mth || !svc) { toast.error('Choose a service and a method first.'); return; }
    if (!native) { toast.error('Only calls with the "gRPC (through the backend)" transport can be saved as collection steps.'); return; }
    const c = loadCollection();
    const existing = savedItem && c.requests.find((r) => r.id === savedItem);
    const id = existing ? existing.id : rid();
    const name = existing?.name ?? `${svc.name}/${mth.name}`;
    const payload = {
      serverUrl: server, tls, timeout, source, protoContent: source === 'proto' ? proto : '', protoName, protoImports: source === 'proto' ? imports : [], descriptorSet: source === 'reflection' ? schema?.descriptor_set : undefined,
      service: svc.fullName, method: mth.name, clientStreaming: !!mth.clientStreaming, requestData: message, caCert, serverName, proxy, postScript,
      // Metadata values with sensitive names are not stored; use {{variables}} for them.
      metadata: metadata.filter((r) => r.key).map((r) => ({ key: r.key, value: hides(r) ? '' : r.value, enabled: r.enabled })),
    };
    const entry = { id, folderId: existing?.folderId ?? null, name, kind: 'grpc', payload, request: { ...defaultState(), name, method: 'GRPC', url: `${server}/${svc.fullName}/${mth.name}`, bodyType: 'none' } };
    if (!saveCollection({ ...c, requests: existing ? c.requests.map((r) => (r.id === id ? entry : r)) : [...c.requests, entry] })) { toast.error('The collection could not be stored: browser storage is full.'); return; }
    setSavedItem(id); persist({ collectionItemId: id });
    toast.success(existing ? 'Collection step updated' : 'Saved to the API Client collection, where the Runner can run it with other steps.', { duration: 5000 });
  };
  // A gRPC step opened from the REST API Tester's collection arrives through session storage.
  useEffect(() => {
    const take = () => {
      let h = null;
      try { h = JSON.parse(sessionStorage.getItem('devvy:grpc:open') || 'null'); sessionStorage.removeItem('devvy:grpc:open'); } catch { /* ignore */ }
      const p = h?.payload;
      if (!p) return;
      setTransport('native'); setServer(p.serverUrl || ''); setTls(!!p.tls); setTimeoutSec(Number(p.timeout) > 0 ? Number(p.timeout) : 30);
      setSource(p.source === 'reflection' ? 'reflection' : 'proto'); setProto(p.protoContent || ''); setProtoName(p.protoName || 'service.proto'); setImports(filesOf(p.protoImports));
      setService(p.service || ''); setMethod(p.method || ''); setMessage(p.requestData || '{}'); setCaCert(p.caCert || ''); setServerName(p.serverName || ''); setProxy(p.proxy || ''); setPostScript(p.postScript || '');
      const rows = rowsOf(p.metadata); setMetadata(rows); setSavedItem(h.id); setSection('message');
      persist({ transport: 'native', serverUrl: p.serverUrl || '', tls: !!p.tls, timeout: p.timeout, source: p.source, protoContent: p.protoContent || '', protoName: p.protoName, protoImports: p.protoImports, service: p.service, method: p.method, requestData: p.requestData, caCert: p.caCert, serverName: p.serverName, proxy: p.proxy || '', postScript: p.postScript || '', metadata: rows, collectionItemId: h.id });
      if (p.source === 'reflection') toast('This step was saved from server reflection: choose "Server reflection" in the Definition tab to load the services again before editing.', { duration: 6000 });
    };
    take();
    window.addEventListener('devvy:grpc:open', take);
    return () => window.removeEventListener('devvy:grpc:open', take);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // v1 stored the last response and metadata values (tokens included) on disk: rewrite once without them.
  useEffect(() => { persist({ metadata }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  /* ---- the service definition: .proto files read on this device, or what the server reported ---- */
  const parsed = useMemo(() => {
    if (source === 'reflection') return { file: schema ? schemaToProtoFile(schema) : null, error: '' };
    if (!proto.trim()) return { file: null, error: '' };
    try { return { file: parseProto(proto, imports.map((f) => f.content)), error: '' }; } catch (e) { return { file: null, error: e.message }; }
  }, [source, schema, proto, imports]);
  const services = parsed.file?.services ?? [];
  const svc = services.find((s) => s.fullName === service) ?? services.find((s) => s.name === service) ?? services[0];
  const mth = svc?.methods.find((x) => x.name === method) ?? svc?.methods[0];
  const missingImports = parsed.file && source === 'proto' ? unresolvedImports(parsed.file, imports.map((f) => f.name)) : [];
  const undefinedTypes = useMemo(() => (parsed.file && mth ? [...new Set([...missingTypes(parsed.file, mth.input), ...missingTypes(parsed.file, mth.output)])] : []), [parsed.file, mth]);
  // Native gRPC and Connect take protobuf JSON (a Timestamp is a date string); the on-device gRPC-Web encoder takes plain messages.
  const exampleFor = useCallback((file, m) => {
    const one = skeleton(file, m.input, 0, [], transport !== 'grpc-web');
    return JSON.stringify(m.clientStreaming ? [one] : one, null, 2);
  }, [transport]);

  // Keep the selection valid, and offer an example message for a newly chosen method.
  useEffect(() => {
    if (!svc || !mth) return;
    const patch = {};
    if (svc.fullName !== service) { setService(svc.fullName); patch.service = svc.fullName; }
    if (mth.name !== method) { setMethod(mth.name); patch.method = mth.name; }
    if (autoMessage.current) {
      const example = exampleFor(parsed.file, mth);
      if (example !== message) { setMessage(example); patch.requestData = example; }
    }
    if (Object.keys(patch).length) persist(patch);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svc?.fullName, mth?.name, parsed.file, transport]);

  const setProtoText = (text) => { setProto(text); persist({ protoContent: text }); };
  const setImportList = (list) => { setImports(list); persist({ protoImports: list }); };
  /** The file that declares a service becomes the main file; the others are kept as its imports. */
  const loadFiles = async (fileList) => {
    const loaded = await Promise.all([...fileList].map(async (f) => ({ name: f.name, content: await f.text() })));
    if (!loaded.length) return;
    let rest = loaded;
    if (!proto.trim() || loaded.length === 1) {
      const main = loaded.find((f) => /^\s*service\s+\w+/m.test(f.content)) ?? loaded[0];
      rest = loaded.filter((f) => f !== main);
      setProto(main.content); setProtoName(main.name);
      persist({ protoContent: main.content, protoName: main.name });
    }
    if (rest.length) setImportList([...imports.filter((f) => !rest.some((r) => r.name === f.name)), ...rest]);
    autoMessage.current = true;
    if (source !== 'proto') { setSource('proto'); persist({ source: 'proto' }); }
    toast.success(loaded.length === 1 ? `${loaded[0].name} loaded` : `${loaded.length} files loaded`);
  };
  const fillExample = () => { if (!parsed.file || !mth) return; const example = exampleFor(parsed.file, mth); autoMessage.current = true; setMessage(example); persist({ requestData: example }); };

  /* ---- what would be sent ---- */
  const resolved = useMemo(() => {
    const missing = new Set();
    const r = (s) => { const x = resolve(s ?? ''); x.missing.forEach((n) => missing.add(n)); return x.text; };
    const out = { server: r(server).trim(), message: r(message), metadata: metadata.filter((x) => x.enabled && x.key.trim()).map((x) => [r(x.key).trim().toLowerCase(), r(x.value)]) };
    return { ...out, missing: [...missing] };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server, message, metadata, resolve, vars]);
  const tlsSettings = { enabled: tls, caCert, clientCert, clientKey, serverName };

  const blocked = mth?.clientStreaming && !native ? WEB_NO_REQUEST_STREAM : '';
  /** The older route can stand in for the new one only for the calls it could always make. */
  const legacyCanDo = !!mth && !mth.clientStreaming && !mth.serverStreaming && !tls && source === 'proto' && imports.length === 0;

  /* ---- reflection ---- */
  const loadReflection = async () => {
    if (reflecting) return;
    if (HOSTED) { setReflectError(WEB_NATIVE); return; }
    if (!resolved.server) { setReflectError('Enter the server address first.'); return; }
    const problem = tlsProblem(tlsSettings) || metadataProblem(resolved.metadata, true);
    if (problem) { setReflectError(problem); return; }
    setReflecting(true); setReflectError('');
    try {
      const target = nativeTarget(resolved.server);
      const got = { ...(await reflect({ target, tls: tlsPayload(tlsSettings), metadata: resolved.metadata, timeout: Math.min(timeout, 60), proxy: proxy.trim() || null })), target, loadedAt: Date.now() };
      mem.schema = got; setSchema(got); autoMessage.current = true; setEngine(true);
      persist({ schema: JSON.stringify(got).length <= MAX_STORED_SCHEMA ? got : null, source: 'reflection' });
      toast.success(`${got.services.length} ${got.services.length === 1 ? 'service' : 'services'} read from ${target}`);
    } catch (e) {
      if (e instanceof NeedsRestart) { setEngine(false); setReflectError(RESTART_HINT); }
      else if (e instanceof BackendDown) setReflectError('The Devvy backend is not running. Reflection is asked by the backend, over native gRPC.');
      else setReflectError(e.message);
    } finally { setReflecting(false); backend.check(); }
  };

  /* ---- calling ---- */
  const legacyCall = async (body, signal, t0) => {
    let res;
    try {
      res = await fetch(`${backendBase()}/api/grpc/call`, {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${LEGACY_GRPC_ROUTE_TOKEN}` },
        body: JSON.stringify({ server_url: nativeTarget(resolved.server), service: svc.name, method: mth.name, request: body, metadata: Object.fromEntries(resolved.metadata), proto_content: proto }),
      });
    } catch (e) { if (e?.name === 'AbortError') throw e; mem.result = { offline: true }; return; }
    const elapsed = performance.now() - t0;
    const j = await res.json().catch(() => ({}));
    const done = (patch) => emptyLive({ live: false, kind: 'unary', elapsed, via: 'backend', transport, legacy: true, halfClosed: true, ...patch });
    if (res.ok) mem.result = done({ code: 0, codeName: 'OK', messages: [j.response ?? {}] });
    else {
      const detail = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail ?? `${res.status} ${res.statusText}`);
      const status = legacyError(detail);
      if (status) mem.result = done(status);
      else if (/'protoc'|protoc.*No such file|No such file.*protoc/i.test(detail)) mem.result = { restart: true, noCompiler: true, detail };
      else if (res.status === 401 || res.status === 403) mem.result = { failure: `The backend refused the call (${detail}). The older route checks a fixed token that this backend did not accept. ${RESTART_HINT}` };
      else mem.result = { failure: detail.replace(/^Error making gRPC call:\s*/, '') };
    }
  };

  const invoke = async () => {
    if (loading) return;
    const fail = (message_) => { mem.result = { failure: message_ }; bump((n) => n + 1); };
    if (!parsed.file || !svc || !mth) return fail(parsed.error || (source === 'reflection' ? 'Load the services from the server first (Definition tab), then choose a service and a method.' : 'Load a .proto file and choose a service and a method first.'));
    if (!resolved.server) return fail('Enter the server address.');
    if (blocked) return fail(blocked);
    if (native && HOSTED) return fail(WEB_NATIVE);
    let msgs;
    try { msgs = requestMessages(resolved.message, mth.clientStreaming); } catch (e) { return fail(e.message); }
    const problem = metadataProblem(resolved.metadata, native) || (native ? tlsProblem(tlsSettings) : '');
    if (problem) return fail(problem);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setResTab('messages');
    const t0 = performance.now();
    const kind = kindOf(mth);
    let live = null;
    try {
      if (native) {
        const callId = globalThis.crypto?.randomUUID?.() ?? `${rid()}${rid()}`;
        const interactive = mth.clientStreaming && keepOpen;
        live = mem.result = emptyLive({ transport, kind, via: 'backend', outbox: [...msgs] });
        mem.callId = callId;
        bump((n) => n + 1);
        try {
          await nativeCall({
            target: nativeTarget(resolved.server), tls: tlsPayload(tlsSettings), proxy: proxy.trim() || null, metadata: resolved.metadata, service: svc.fullName, method: mth.name, messages: msgs, timeout,
            message_delay_ms: mth.clientStreaming ? delayMs : 0, interactive, call_id: callId,
            ...(source === 'reflection' ? { descriptor_set: schema.descriptor_set } : { proto_files: [{ name: protoName, content: proto }, ...imports] }),
          }, { signal: ctrl.signal, onEvent: (e) => { applyEvent(live, e); refresh(); } });
          setEngine(true);
        } catch (e) {
          if (e instanceof NeedsRestart) {
            setEngine(false); live = null;
            if (legacyCanDo) await legacyCall(msgs[0], ctrl.signal, t0);
            else mem.result = { restart: true, kind };
          } else if (e instanceof BackendDown) { live = null; mem.result = { offline: true }; } else throw e;
        }
      } else {
        const call = buildCall(parsed.file, { transport, server: resolved.server, tls, service: svc, method: mth, message: msgs[0], metadata: resolved.metadata, timeoutSec: timeout });
        live = mem.result = emptyLive({ transport, kind, url: call.url, outbox: [...msgs], sent: 1, halfClosed: true });
        bump((n) => n + 1);
        const run = (via) => {
          live.via = via;
          return webCall({ file: parsed.file, transport, method: mth, call, via, timeoutSec: timeout, signal: ctrl.signal,
            onMessage: (m, error) => { live.items.push({ dir: 'in', index: live.items.length, atMs: performance.now() - t0, data: m, error }); refresh(); } });
        };
        let out;
        // On the web app (not connected to Devvy on this computer) gRPC-Web and Connect calls go straight from the
        // browser: the public server never relays requests, so the message and the .proto are not sent to it.
        try { out = await run(HOSTED || backend.up === false ? 'browser' : 'backend'); } catch (e) {
          if (HOSTED) throw e;
          if (e instanceof BackendDown) out = await run('browser');
          else if (e instanceof NeedsRestart) {
            // A backend that has not been restarted only has the route that returns the whole response at once.
            setEngine(false);
            const res = await send({ method: 'POST', url: call.url, headers: call.headers, bytes: new Blob([call.bytes]), missing: [] }, 'auto', { timeout: Math.min(300, timeout + 5), follow: false, verifyTls: true, signal: ctrl.signal });
            out = { ...(transport === 'grpc-web' ? readGrpcWeb(parsed.file, mth.output, res.body, res.headers, res.status) : readConnect(res.body, res.headers, res.status, mth.serverStreaming)), httpStatus: res.status };
            live.via = res.via === 'browser' ? 'browser' : 'backend';
            if (mth.serverStreaming && live.via === 'backend') live.buffered = `The replies were shown together when the stream ended. ${RESTART_HINT.replace('this feature', 'replies shown as they arrive')}`;
          } else throw e;
        }
        if (live.items.filter((x) => !x.error).length !== out.messages.length) live.items = out.messages.map((m, i) => ({ dir: 'in', index: i, data: m }));
        Object.assign(live, { live: false, code: out.code, codeName: out.codeName, message: out.message, messages: out.messages, trailers: out.trailers, headers: out.headers, httpStatus: out.httpStatus, elapsed: performance.now() - t0 });
      }
    } catch (e) {
      const elapsed = performance.now() - t0;
      if (e?.name === 'AbortError') { if (live) cancelLive(live, elapsed); else mem.result = { failure: 'Cancelled.' }; }
      // Replies that already arrived stay on screen; the status says why the call stopped.
      else if (live && live.items.length) Object.assign(live, { live: false, code: 2, codeName: 'UNKNOWN', message: e.message, elapsed, halfClosed: true });
      else mem.result = { failure: e.message };
    } finally { mem.callId = null; setLoading(false); abortRef.current = null; bump((n) => n + 1); backend.check(); }
  };
  useEffect(() => () => abortRef.current?.abort(), []);
  const onKeyDown = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); if (canSendMore) sendMore(); else invoke(); } };

  const result = mem.result;
  const isCall = !!result && Array.isArray(result.items);
  const done = isCall && !result.live && result.code !== undefined;
  const streamView = isCall && (result.kind !== 'unary' || result.items.some((x) => x.error));
  const canSendMore = loading && isCall && result.live && result.interactive && !result.halfClosed;

  /** Interactive stream: send what is in the Message editor now (an object, or an array for several). */
  const sendMore = async () => {
    if (!canSendMore || !mem.callId) return;
    let msgs;
    try { msgs = requestMessages(resolved.message, true); } catch (e) { toast.error(e.message); return; }
    if (!msgs.length) { toast.error('The Message editor is empty.'); return; }
    for (const m of msgs) {
      const index = result.outbox.length;
      result.outbox.push(m);
      const item = { dir: 'out', index, pending: true, data: m };
      result.items.push(item);
      try { await nativeSend(mem.callId, m); } catch (e) {
        result.outbox.pop(); result.items.splice(result.items.indexOf(item), 1);
        toast.error(e.message); break;
      }
    }
    refresh();
  };
  const endStream = async () => { if (!canSendMore || !mem.callId) return; try { await nativeEnd(mem.callId); } catch (e) { toast.error(e.message); } };

  const output = isCall ? JSON.stringify(result.kind === 'unary' || result.kind === 'client_streaming' ? result.messages[0] ?? null : result.messages, null, 2) : '';
  const hasSecretMeta = metadata.some(hides);
  const maxDeadline = native ? 3600 : 295;
  const webNeedsScheme = !native && !/^https?:\/\//i.test(server.trim());

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas" data-testid="grpc-tester" onKeyDown={onKeyDown}>
      <div className="shrink-0 space-y-1.5 border-b border-line bg-panel px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Select value={transport} onChange={(v) => { setTransport(v); persist({ transport: v }); }} choices={TRANSPORTS} className="w-56 shrink-0" />
          <TextInput value={server} onChange={(e) => { setServer(e.target.value); persist({ serverUrl: e.target.value }); }} aria-label="Server address" data-testid="grpc-server-input"
            placeholder={native ? 'localhost:50051 or {{grpc_host}}' : 'localhost:8080 or https://api.example.com'} className="h-7 flex-1 font-mono" />
          {(native || webNeedsScheme) && (
            <label className="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted"><Switch checked={tls} onChange={(v) => { setTls(v); persist({ tls: v }); }} />TLS</label>
          )}
          {canSendMore && <Button variant="primary" size="md" onClick={sendMore} data-testid="grpc-send-more"><Icon name="Send" size={14} />Send message</Button>}
          {canSendMore && <Button variant="outline" size="md" onClick={endStream}><Icon name="CircleStop" size={14} />End stream</Button>}
          {loading
            ? <Button variant="outline" size="md" onClick={() => abortRef.current?.abort()}><Icon name="X" size={14} />Cancel</Button>
            : <Button variant="primary" size="md" onClick={invoke} disabled={!mth} data-testid="grpc-send-button"><Icon name="Play" size={14} />Invoke</Button>}
          <Button size="md" onClick={saveToCollection} disabled={!mth} data-testid="grpc-save-step"><Icon name="Save" size={14} />{savedItem ? 'Update step' : 'Save as collection step'}</Button>
        </div>
        <div className="flex items-center gap-1.5">
          <Select value={svc?.fullName ?? ''} onChange={(v) => { setService(v); setMethod(''); autoMessage.current = true; persist({ service: v, method: '' }); }}
            choices={services.length ? services.map((s) => ({ value: s.fullName, label: s.fullName })) : [{ value: '', label: source === 'reflection' ? 'No service: load them from the server' : 'No service: load a .proto file' }]} className="min-w-0 flex-1" />
          <Select value={mth?.name ?? ''} onChange={(v) => { setMethod(v); autoMessage.current = true; persist({ method: v }); }}
            choices={svc?.methods.length ? svc.methods.map((x) => ({ value: x.name, label: `${x.name}${kindSuffix(x)}` })) : [{ value: '', label: 'No method' }]} className="min-w-0 flex-1" />
          {mth && <span className="hidden shrink-0 font-mono text-2xs text-fg-subtle lg:inline">{mth.clientStreaming ? 'stream ' : ''}{mth.input.split('.').pop()} to {mth.serverStreaming ? 'stream ' : ''}{mth.output.split('.').pop()}</span>}
        </div>
        <div className="text-2xs text-fg-subtle">{ABOUT[transport]}</div>
        {blocked && (
          <Note tone="warn">
            {blocked}{' '}
            <button type="button" className="underline" onClick={() => { setTransport('native'); persist({ transport: 'native' }); }}>Switch to native gRPC</button>
          </Note>
        )}
        {native && HOSTED && (
          <Note tone="warn">
            {WEB_NATIVE}{' '}
            <ConnectLocalButton />
            {' · '}<button type="button" className="underline" onClick={() => { setTransport('grpc-web'); persist({ transport: 'grpc-web' }); }}>Switch to gRPC-Web</button>
            {SERVERS.downloadPage && <>{' · '}<a className="underline" href={SERVERS.downloadPage} target="_blank" rel="noreferrer">Get the desktop app</a></>}
          </Note>
        )}
        {native && !HOSTED && engine === false && (
          <Note tone="warn">
            This backend was started before the current gRPC features were added. Restart the Devvy backend to load them: reflection, streaming calls, TLS, a deadline, and response headers and trailers.
            Until then only unary calls on a plaintext channel work, through the older route (30 second deadline, one .proto file, needs the protoc compiler).
          </Note>
        )}
        {native && mth?.clientStreaming && (
          <div className="text-2xs text-fg-subtle">
            This method takes a stream of requests. Write a JSON array in the Message tab: each element is sent as one message, in order.{' '}
            {keepOpen ? 'The stream then stays open: Send message sends what is in the editor, End stream closes the request side.' : 'The stream is closed after the last one. Turn on "Keep the request stream open" in Settings to send more messages while the call runs.'}
          </div>
        )}
        {resolved.missing.length > 0 && <MissingVars names={resolved.missing} />}
      </div>

      <PanelGroup direction="horizontal" autoSaveId="devvy:grpc:layout">
        <Panel defaultSize={50} minSize={25}>
          <div className="flex h-full min-h-0 flex-col bg-panel">
            <PaneHead title="Request" right={
              <>
                {section === 'message' && <IconButton label="Fill in an example message for this method" icon="WandSparkles" onClick={fillExample} disabled={!mth} />}
                {section === 'proto' && source === 'proto' && <IconButton label="Load .proto files" icon="Upload" onClick={() => fileInput.current?.click()} />}
                {section === 'proto' && source === 'proto' && <IconButton label="Copy .proto" icon="Copy" onClick={() => copyText(proto)} disabled={!proto} />}
              </>
            }>
              <Segmented value={section} onChange={setSection} items={[{ value: 'message', label: mth?.clientStreaming ? 'Messages' : 'Message' }, { value: 'metadata', label: `Metadata${resolved.metadata.length ? ` ${resolved.metadata.length}` : ''}` }, { value: 'proto', label: parsed.error ? 'Definition (error)' : 'Definition' }, { value: 'tests', label: postScript.trim() ? 'Tests on' : 'Tests' }, { value: 'settings', label: 'Settings' }]} />
            </PaneHead>
            <input ref={fileInput} type="file" accept=".proto,text/plain" multiple className="hidden" onChange={(e) => { const list = e.target.files; if (list?.length) loadFiles(list); e.target.value = ''; }} />
            <div className="min-h-0 flex-1">
              {section === 'message' && (
                <Editor language="json" theme={theme} value={message} loading={<div className="h-full w-full bg-panel" />} options={editorOptions}
                  onChange={(v) => { autoMessage.current = false; setMessage(v ?? ''); persist({ requestData: v ?? '' }); }} />
              )}
              {section === 'metadata' && (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="min-h-0 flex-1"><KeyValueTable rows={metadata} onChange={(rows) => { setMetadata(rows); persist({ metadata: rows }); }} keyPlaceholder="Key" secretNames bulk
                    suggestions={['authorization', 'x-api-key', 'x-request-id']} emptyHint="Sent with the call as request headers. A key ending in -bin carries bytes: write its value as base64." /></div>
                  {hasSecretMeta && <div className="shrink-0 p-3 pt-0"><SecretNotice keep={keep} what="Metadata values such as authorization" onKeep={setKeep} /></div>}
                </div>
              )}
              {section === 'proto' && (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-2 py-1.5">
                    <Segmented value={source} onChange={(v) => { setSource(v); autoMessage.current = true; persist({ source: v }); }} items={[{ value: 'proto', label: '.proto files' }, { value: 'reflection', label: 'Server reflection' }]} />
                    {source === 'proto' && proto && (
                      <>
                        <Badge tone="accent">{protoName}</Badge>
                        {imports.map((f) => (
                          <span key={f.name} className="inline-flex items-center gap-1 rounded border border-line bg-raised px-1.5 text-2xs text-fg-muted">
                            {f.name}
                            <button type="button" aria-label={`Remove ${f.name}`} className="text-fg-subtle hover:text-fg" onClick={() => setImportList(imports.filter((x) => x !== f))}><Icon name="X" size={11} /></button>
                          </span>
                        ))}
                        <Button size="sm" onClick={() => fileInput.current?.click()}><Icon name="Plus" size={12} />Add imported files</Button>
                      </>
                    )}
                    {source === 'reflection' && (
                      <Button size="sm" variant="primary" onClick={loadReflection} disabled={reflecting} data-testid="grpc-reflect-button">
                        <Icon name="RefreshCw" size={12} className={reflecting ? 'animate-spin' : ''} />{schema ? 'Load again' : 'Load services from the server'}
                      </Button>
                    )}
                  </div>
                  {source === 'proto' && (
                    <>
                      {(parsed.error || missingImports.length > 0 || undefinedTypes.length > 0) && (
                        <div className="shrink-0 space-y-1.5 p-2">
                          {parsed.error && <Note tone="danger">{parsed.error}</Note>}
                          {missingImports.length > 0 && <Note tone={undefinedTypes.length ? 'warn' : 'muted'}>This file imports {missingImports.map((p) => <code key={p} className="mx-0.5 font-mono">{p}</code>)}, which {missingImports.length === 1 ? 'is' : 'are'} not loaded{undefinedTypes.length ? `, so ${undefinedTypes.join(', ')} ${undefinedTypes.length === 1 ? 'is' : 'are'} not defined` : '; the selected method does not need the imported types on this device'}. Choose "Add imported files" to load {missingImports.length === 1 ? 'it' : 'them'}{native ? ': native gRPC compiles every import' : ''}.</Note>}
                          {!missingImports.length && undefinedTypes.length > 0 && <Note tone="warn">Not defined in the loaded files: {undefinedTypes.join(', ')}.</Note>}
                        </div>
                      )}
                      <div className="min-h-0 flex-1">
                        {proto ? (
                          <Editor language="proto" theme={theme} value={proto} onChange={(v) => setProtoText(v ?? '')} loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />
                        ) : (
                          <Empty icon="FileCode" title="No .proto file" hint="Load the service definition (several files at once if it imports others), or paste it here. It is read on this device to list services and methods.">
                            <div className="flex items-center gap-2">
                              <Button variant="primary" onClick={() => fileInput.current?.click()}><Icon name="Upload" size={13} />Load .proto</Button>
                              <Button onClick={() => { autoMessage.current = true; setProtoText(EXAMPLE); }}>Use an example</Button>
                            </div>
                          </Empty>
                        )}
                      </div>
                    </>
                  )}
                  {source === 'reflection' && (
                    <div className="scroll-thin min-h-0 flex-1 space-y-2 overflow-auto p-3 text-xs">
                      <div className="text-fg-subtle">
                        Reflection asks the server which services it has, so no .proto file is needed. The server must have reflection turned on. The Devvy backend asks over native gRPC,
                        using the address, the TLS settings and the metadata of this tab. The result also works with the gRPC-Web transport.
                      </div>
                      {reflectError && <Note tone="danger">{reflectError}</Note>}
                      {engine === false && !reflectError && !HOSTED && <Note tone="warn">{RESTART_HINT}</Note>}
                      {schema && (
                        <>
                          <div className="text-fg-muted">
                            {schema.services.length} {schema.services.length === 1 ? 'service' : 'services'} and {schema.messages.length} message types from <span className="font-mono">{schema.target}</span>
                            {schema.reflection_version ? ` (reflection ${schema.reflection_version})` : ''}{schema.loadedAt ? `, read at ${new Date(schema.loadedAt).toLocaleTimeString()}` : ''}.
                            {JSON.stringify(schema).length > MAX_STORED_SCHEMA ? ' This description is large, so it is kept until the tab closes and must be loaded again afterwards.' : ''}
                          </div>
                          {(schema.warnings ?? []).length > 0 && <Note tone="warn">Not described by the server: {schema.warnings.join('; ')}.</Note>}
                          {schema.services.map((s) => (
                            <div key={s.full_name} className="rounded-lg border border-line">
                              <div className="border-b border-line px-2.5 py-1.5 font-mono font-medium text-fg">{s.full_name}</div>
                              {s.methods.map((m) => {
                                const k = kindOf({ clientStreaming: m.client_streaming, serverStreaming: m.server_streaming });
                                const on = svc?.fullName === s.full_name && mth?.name === m.name;
                                return (
                                  <button key={m.name} type="button" onClick={() => { setService(s.full_name); setMethod(m.name); autoMessage.current = true; persist({ service: s.full_name, method: m.name }); setSection('message'); }}
                                    className={cn('flex w-full items-center gap-2 border-b border-line px-2.5 py-1 text-left last:border-b-0 hover:bg-raised', on && 'bg-raised')}>
                                    <span className="font-mono text-fg">{m.name}</span>
                                    <span className="min-w-0 flex-1 truncate font-mono text-2xs text-fg-subtle">{m.input.split('.').pop()} to {m.output.split('.').pop()}</span>
                                    <Badge tone={k === 'unary' ? 'muted' : 'info'}>{KIND_LABEL[k]}</Badge>
                                  </button>
                                );
                              })}
                              {!s.methods.length && <div className="px-2.5 py-1 text-fg-subtle">No methods.</div>}
                            </div>
                          ))}
                        </>
                      )}
                      {!schema && !reflectError && <div className="text-fg-muted">Enter the server address above, then choose "Load services from the server".</div>}
                    </div>
                  )}
                </div>
              )}
              {section === 'tests' && (
                <div className="flex h-full min-h-0 flex-col" data-testid="grpc-tests">
                  <div className="shrink-0 border-b border-line px-3 py-1.5 text-2xs text-fg-muted">A script that runs after the reply when this call is run as a collection step (Save as collection step, then use the Runner in the API Client). It uses the same API as REST scripts: <code className="font-mono">pm.response.code</code> is the gRPC status code (0 is OK), <code className="font-mono">pm.response.status</code> its name, <code className="font-mono">pm.response.json()</code> the reply (an array for a stream), and trailers are read with <code className="font-mono">pm.response.headers.get(name)</code>. Every step also checks that the status is OK. Scripts do not run when you choose Invoke here.</div>
                  <div className="min-h-0 flex-1">
                    <Editor language="javascript" theme={theme} value={postScript} onChange={(v) => { setPostScript(v ?? ''); persist({ postScript: v ?? '' }); }} loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />
                  </div>
                </div>
              )}
              {section === 'settings' && (
                <div className="scroll-thin h-full space-y-4 overflow-auto p-3 text-xs">
                  <div className="max-w-xl space-y-1">
                    <label className="flex items-center justify-between gap-3 text-fg">
                      <span>Deadline (seconds)</span>
                      <TextInput type="number" min={1} max={maxDeadline} value={Math.min(timeout, maxDeadline)} className="w-24"
                        onChange={(e) => { const v = Math.min(maxDeadline, Math.max(1, Number(e.target.value) || 30)); setTimeoutSec(v); persist({ timeout: v }); }} />
                    </label>
                    <div className="text-fg-subtle">
                      {native ? 'The server is told to stop when this time is up, and the call ends with DEADLINE_EXCEEDED. It covers the whole call, including a stream: raise it for long streams (up to 3600).'
                        : 'Sent to the server as the call deadline. Up to 295 seconds.'}
                    </div>
                  </div>

                  {native && (
                    <div className="max-w-xl space-y-3">
                      <div className="eyebrow">Request streams</div>
                      <label className="flex items-center justify-between gap-3 text-fg">
                        <span>Keep the request stream open</span>
                        <Switch checked={keepOpen} onChange={(v) => { setKeepOpen(v); persist({ keepOpen: v }); }} />
                      </label>
                      <div className="text-fg-subtle">For client and bidirectional streams. Off: the messages in the editor are sent in order and the request side is closed. On: after those, the stream stays open and you send more with Send message, then close it with End stream.</div>
                      <label className="flex items-center justify-between gap-3 text-fg">
                        <span>Pause between queued messages (ms)</span>
                        <TextInput type="number" min={0} max={60000} value={delayMs} className="w-24"
                          onChange={(e) => { const v = Math.min(60000, Math.max(0, Math.round(Number(e.target.value) || 0))); setDelayMs(v); persist({ messageDelay: v }); }} />
                      </label>
                    </div>
                  )}

                  {native && (
                    <div className="max-w-xl space-y-3">
                      <div className="eyebrow">TLS</div>
                      <label className="flex items-center justify-between gap-3 text-fg">
                        <span>Use TLS</span>
                        <Switch checked={tls} onChange={(v) => { setTls(v); persist({ tls: v }); }} />
                      </label>
                      <div className="text-fg-subtle">
                        Off: a plaintext channel, as most local development servers use. On: the server certificate is checked against the public certificate authorities shipped with gRPC, or against the CA certificate below.
                        Certificate checking cannot be switched off: the gRPC library the backend uses has no such option. For a self-signed server, paste its certificate (or its CA) as the CA certificate, and set the server name if the certificate was issued for another name.
                      </div>
                      {tls && (
                        <>
                          <PemField label="CA certificate (PEM)" value={caCert} onChange={(v) => { setCaCert(v); persist({ caCert: v }); }}
                            hint="Optional. Trust servers signed by this certificate authority instead of the public ones. Several certificates can be pasted one after another." />
                          <PemField label="Client certificate (PEM)" value={clientCert} onChange={(v) => { setClientCert(v); persist({ clientCert: v }); }}
                            hint="Optional, for servers that ask the caller for a certificate (mutual TLS). Needs the private key below." />
                          <PemField label="Client private key (PEM)" value={clientKey} onChange={(v) => setSecrets({ clientKey: v })} secret
                            hint="Sent to the local Devvy backend for the call and not stored there. Keys protected by a passphrase are not supported." />
                          {clientKey && <SecretNotice keep={keep} what="The client private key and secret metadata values" onKeep={setKeep} />}
                          <label className="flex items-center justify-between gap-3 text-fg">
                            <span>Server name</span>
                            <TextInput value={serverName} onChange={(e) => { setServerName(e.target.value); persist({ serverName: e.target.value }); }} placeholder="api.example.com" className="w-64 font-mono" />
                          </label>
                          <div className="text-fg-subtle">Optional. Check the certificate against this name instead of the host in the address, for example when calling an IP address or through a tunnel.</div>
                        </>
                      )}
                    </div>
                  )}

                  {native && (
                    <div className="max-w-xl space-y-3">
                      <div className="eyebrow">Network</div>
                      <label className="flex items-center justify-between gap-3 text-fg">
                        <span>Proxy</span>
                        <TextInput value={proxy} onChange={(e) => { setProxy(e.target.value); persist({ proxy: e.target.value }); }} placeholder="Automatic" className="w-64 font-mono" />
                      </label>
                      <div className="text-fg-subtle">
                        Empty: automatic, like Postman and your browser: the HTTPS_PROXY (or grpc_proxy) and NO_PROXY settings, else the system proxy. In VS Code, the http.proxy setting is passed on too.
                        Type http://proxy.example.com:8080 (with user:password@ if the proxy asks for one) to use that proxy, or direct for none. The call goes to the proxy in plain HTTP and asks it to connect to the server, so TLS stays end to end. Local addresses never use a proxy; PAC scripts and proxies that need Windows sign-in (NTLM, Kerberos) are not supported.
                      </div>
                    </div>
                  )}

                  {!native && (
                    <div className="max-w-xl text-fg-subtle">
                      gRPC-Web and Connect calls are sent {backend.up === false ? 'from the browser, because the Devvy backend is not running: the server must allow cross-origin requests' : 'through the Devvy backend, so cross-origin rules do not apply'}.
                      {' '}The replies of a server stream are shown as they arrive{engine === false ? ', once the backend has been restarted; until then they are shown together when the stream ends' : ''}.
                      {' '}With gRPC-Web, well-known types (Timestamp, Duration, wrappers) are written as plain messages, for example {'{"seconds": 1700000000, "nanos": 0}'}. TLS certificates are checked; client certificates are available with native gRPC only.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </Panel>
        <Handle />
        <Panel minSize={25}>
          <div className="flex h-full min-h-0 flex-col bg-panel">
            <PaneHead title="Response" right={isCall && (result.messages.length > 0 || done) && (
              <>
                <IconButton label="Copy response" icon="Copy" onClick={() => copyText(output)} />
                <IconButton label="Download response" icon="Download" onClick={() => downloadText(output, `${mth?.name ?? 'response'}.json`, 'application/json')} />
              </>
            )}>
              {isCall && (
                <>
                  {done
                    ? <span className={cn('font-mono text-xs font-semibold', result.code === 0 ? 'text-ok' : 'text-danger')} data-testid="grpc-status">{result.code} {result.codeName}</span>
                    : <span className="flex items-center gap-1 text-xs text-fg-muted" data-testid="grpc-status"><Icon name="LoaderCircle" size={12} className="animate-spin" />{result.interactive && !result.halfClosed ? 'Stream open' : 'Running'}</span>}
                  {done && result.elapsed !== undefined && <span className="text-2xs text-fg-muted">{fmtMs(result.elapsed)}</span>}
                  {streamView && <Badge tone="info">{result.messages.length || result.items.filter((x) => x.dir === 'in').length} received</Badge>}
                  {streamView && result.outbox.length > 1 && <Badge tone="muted">{result.sent} of {result.outbox.length} sent</Badge>}
                  <Badge tone={result.via === 'browser' ? 'warn' : 'muted'}>{result.via === 'browser' ? 'Browser' : 'Backend'}</Badge>
                </>
              )}
            </PaneHead>
            <div className="min-h-0 flex-1">
              {!result ? (loading ? <Empty icon="LoaderCircle" title="Calling" hint={`${svc?.fullName}/${mth?.name}`} /> : <Empty icon="Network" title="No response yet" hint="Choose a method, fill in the message and choose Invoke. Ctrl or Cmd + Enter also invokes." />)
                : result.offline ? <BackendOffline feature="Native gRPC" onRetry={invoke} />
                : result.noCompiler ? (
                  <NotConnected icon="PackageX" title="Restart the Devvy backend" detail={result.detail} onRetry={invoke}
                    steps={['Restart the Devvy backend, then choose Try again. The current backend compiles .proto files itself and does not need protoc.']}
                    action={<Button onClick={() => { setTransport('grpc-web'); persist({ transport: 'grpc-web' }); mem.result = null; }}>Use gRPC-Web instead</Button>}>
                    This backend was started before the current gRPC features were added, and its older route needs the <code className="font-mono">protoc</code> compiler, which is not installed on this computer.
                  </NotConnected>
                )
                : result.restart ? (
                  <NotConnected icon="RefreshCw" title="Restart the Devvy backend to load this feature" onRetry={invoke}
                    steps={['Quit and start the Devvy backend (or the desktop app) again.', 'Then choose Try again.']}>
                    The running backend was started before {result.kind && result.kind !== 'unary' ? 'streaming calls' : tls ? 'TLS' : source === 'reflection' ? 'calls from reflection' : 'calls with imported files'} were added.
                    Until it is restarted, native gRPC can only make unary calls on a plaintext channel from one .proto file.
                  </NotConnected>
                )
                : result.failure ? <div className="p-3"><Note tone="danger"><div className="font-medium">The call was not completed</div><div className="mt-0.5 whitespace-pre-wrap break-words">{result.failure}</div></Note></div>
                : !streamView && !done ? <Empty icon="LoaderCircle" title="Calling" hint={`${svc?.fullName}/${mth?.name}`} />
                : (
                  <div className="flex h-full min-h-0 flex-col">
                    <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3">
                      <Segmented value={resTab} onChange={setResTab} items={[{ value: 'messages', label: streamView ? 'Messages' : 'Message' }, { value: 'trailers', label: `Trailers ${result.trailers.length}` }, { value: 'headers', label: `Headers ${result.headers.length}` }]} />
                    </div>
                    {(done && result.code !== 0 || result.legacy || result.buffered) && (
                      <div className="shrink-0 space-y-1.5 p-2">
                        {done && result.code !== 0 && (
                          <Note tone="danger">
                            <span className="font-medium">{result.codeName}</span>{result.message ? `: ${result.message}` : ''}
                            {detailLines(result.details).length > 0 && (
                              <ul className="mt-1 list-disc space-y-0.5 pl-4" data-testid="grpc-error-details">{detailLines(result.details).map((l, i) => <li key={i} className="whitespace-pre-wrap break-words font-mono">{l}</li>)}</ul>
                            )}
                            {result.code === 14 && result.transport === 'native' && <div className="mt-0.5">UNAVAILABLE usually means the address is wrong, the server is not running, or TLS does not match: TLS switched on for a plaintext port (or off for a TLS port), a certificate the backend does not trust, or a certificate issued for another name.</div>}
                          </Note>
                        )}
                        {result.legacy && <Note tone="warn">This call used the older backend route: unary, plaintext, a fixed 30 second deadline, no response headers or trailers. {RESTART_HINT.replace('this feature', 'the current gRPC features')}</Note>}
                        {result.buffered && <Note tone="muted">{result.buffered}</Note>}
                      </div>
                    )}
                    <div className="min-h-0 flex-1">
                      {resTab === 'messages' && (streamView
                        ? <GrpcTimeline items={result.items} live={result.live} showSent={result.kind === 'client_streaming' || result.kind === 'bidi_streaming'} />
                        : result.messages.length
                          ? <Editor language="json" theme={theme} value={output} loading={<div className="h-full w-full bg-panel" />} options={readOnlyEditorOptions} />
                          : <div className="p-4 text-xs text-fg-subtle">The server returned no message.</div>)}
                      {resTab === 'trailers' && <GrpcPairs rows={result.trailers} empty={result.legacy ? 'The older backend route does not return trailers.' : result.live ? 'Trailers arrive when the call ends.' : 'The server sent no trailers.'} />}
                      {resTab === 'headers' && <GrpcPairs rows={result.headers} empty={result.legacy ? 'The older backend route does not return response headers.' : result.live ? 'No response headers yet.' : 'The server sent no response headers.'} />}
                    </div>
                  </div>
                )}
            </div>
          </div>
        </Panel>
      </PanelGroup>
    </div>
  );
}

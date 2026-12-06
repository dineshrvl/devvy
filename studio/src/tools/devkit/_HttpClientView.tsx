import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup } from 'react-resizable-panels';
import type { ToolViewProps } from '~/core/types';
import { activeVars, useStore } from '~/state/store';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { cn, copyText, download, downloadText, formatBytes } from '~/lib/util';
import { CODE_TARGETS, parseCurl, parseHeaderLines, toCurl } from './_http';
import { asHttpRequest, BODY_LABELS, bodyKind, buildRequest, decodeBody, DEFAULT_STATE, emptyPair, emptyPart, emptyRule, exportCollections, EXT_FOR, fmtMs, forStorage, getFile, hexDump, importCollections, jsonPath,
  METHODS, oauthTokenRequest, curlImportWarnings, parseSetCookies, parseTokenResponse, prettyJson, ProxyUnavailable, pushHistory, putFile, RAW_TYPES, requestName, runExtraction, sendViaBrowser, sendViaProxy, stateFromCurl, statusTone,
  tokenStale, toPostman, uid, upsertVars,
  type BodyType, type Built, type ClientResponse, type ClientState, type Collection, type ExtractRule, type FormPart, type HistoryItem, type Pair, type SendOptions } from './_httpClient';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));
const KEY = 'devvy:http-client:request';
const KEY_HISTORY = 'devvy:http-client:history';
const KEY_COLLECTIONS = 'devvy:http-client:collections';
const KEY_UI = 'devvy:http-client:ui';
const TONE: Record<string, string> = { ok: 'text-accent border-accent/30 bg-accent/10', info: 'text-info border-info/30 bg-info/10', warn: 'text-warn border-warn/30 bg-warn/10', danger: 'text-danger border-danger/30 bg-danger/10' };
const METHOD_TONE: Record<string, string> = { GET: 'text-accent', POST: 'text-warn', PUT: 'text-info', PATCH: 'text-info', DELETE: 'text-danger' };

function read<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); if (raw) return JSON.parse(raw) as T; } catch { /* use fallback */ }
  return fallback;
}
function write(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } }
/** The request as typed, credentials included, for as long as the app is open. Only the copy without credentials goes to disk. */
let inMemory: ClientState | null = null;
let lastWritten = '';
const stored = () => { try { return localStorage.getItem(KEY) === lastWritten; } catch { return false; } };
// The in-memory copy is used only while the stored copy it belongs to is still the one on disk.
const load = (): ClientState => (inMemory && stored() ? inMemory : null) ?? { ...DEFAULT_STATE, ...read<Partial<ClientState>>(KEY, {}) };
const Field = ({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) => (
  <label className={cn('block', className)}><div className="mb-1 text-xs text-fg-muted">{label}</div>{children}</label>
);
const check = 'h-3.5 w-3.5 shrink-0 accent-[rgb(var(--accent))]';

function Pairs({ rows, onChange, keyPlaceholder, valuePlaceholder, bulk }: { rows: Pair[]; onChange: (r: Pair[]) => void; keyPlaceholder: string; valuePlaceholder: string; bulk?: ':' | '=' }) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const patch = (i: number, p: Partial<Pair>) => {
    const next = rows.map((r, j) => (j === i ? { ...r, ...p } : r));
    // Always keep one empty row at the end to type into.
    if (next[next.length - 1].key || next[next.length - 1].value) next.push(emptyPair());
    onChange(next);
  };
  const openBulk = () => { setErr(''); setText(rows.filter((r) => r.key).map((r) => `${r.on ? '' : '# '}${r.key}${bulk === ':' ? ': ' : '='}${r.value}`).join('\n')); };
  const applyBulk = () => {
    try {
      const out: Pair[] = [];
      for (const raw of (text ?? '').split('\n')) {
        const off = /^\s*#/.test(raw), line = raw.replace(/^\s*#\s?/, '').trim();
        if (!line) continue;
        if (bulk === ':') { const [[key, value]] = parseHeaderLines(line); out.push({ on: !off, key, value }); }
        else { const eq = line.indexOf('='); out.push({ on: !off, key: eq < 0 ? line : line.slice(0, eq).trim(), value: eq < 0 ? '' : line.slice(eq + 1) }); }
      }
      onChange([...out, emptyPair()]); setText(null);
    } catch (e) { setErr((e as Error).message); }
  };
  if (text !== null) return (
    <div className="space-y-2 p-3">
      <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={Math.max(6, text.split('\n').length + 1)} aria-label="Bulk edit"
        placeholder={bulk === ':' ? 'Name: value\n# Disabled-Header: value' : 'name=value\n# disabled=value'} className="w-full rounded-md border border-line bg-raised p-2 font-mono text-xs text-fg focus:border-accent/60 focus:outline-none" />
      {err && <div className="text-xs text-danger">{err}</div>}
      <div className="flex items-center gap-2"><Button variant="primary" onClick={applyBulk}>Apply</Button><Button variant="ghost" onClick={() => setText(null)}>Cancel</Button>
        <span className="text-2xs text-fg-subtle">One per line. A line starting with # is kept but switched off.</span></div>
    </div>
  );
  return (
    <div className="space-y-1.5 p-3">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <input type="checkbox" checked={r.on} onChange={(e) => patch(i, { on: e.target.checked })} aria-label="Include this row" className={check} />
          <TextInput value={r.key} onChange={(e) => patch(i, { key: e.target.value })} placeholder={keyPlaceholder} className={cn('w-[38%] font-mono', !r.on && 'opacity-50')} />
          <TextInput value={r.value} onChange={(e) => patch(i, { value: e.target.value })} placeholder={valuePlaceholder} className={cn('flex-1 font-mono', !r.on && 'opacity-50')} />
          <IconButton label="Remove row" icon="X" size={13} disabled={rows.length === 1} onClick={() => onChange(rows.length > 1 ? rows.filter((_, j) => j !== i) : [emptyPair()])} />
        </div>
      ))}
      <div className="flex items-center gap-2 pt-1 text-2xs text-fg-subtle">
        <span>Write {'{{name}}'} to use a value from Variables.</span>
        {bulk && <button type="button" onClick={openBulk} className="ml-auto text-fg-muted underline-offset-2 hover:text-fg hover:underline">Bulk edit</button>}
      </div>
    </div>
  );
}

function Parts({ rows, onChange }: { rows: FormPart[]; onChange: (r: FormPart[]) => void }) {
  const patch = (i: number, p: Partial<FormPart>) => {
    const next = rows.map((r, j) => (j === i ? { ...r, ...p } : r));
    const last = next[next.length - 1];
    if (last.key || last.value || last.fileName) next.push(emptyPart());
    onChange(next);
  };
  return (
    <div className="space-y-1.5 p-3">
      {rows.map((r, i) => {
        const file = getFile(r.fileId);
        return (
          <div key={i} className="flex items-center gap-1.5">
            <input type="checkbox" checked={r.on} onChange={(e) => patch(i, { on: e.target.checked })} aria-label="Include this field" className={check} />
            <TextInput value={r.key} onChange={(e) => patch(i, { key: e.target.value })} placeholder="field" className={cn('w-[30%] font-mono', !r.on && 'opacity-50')} />
            <Select value={r.type ?? 'text'} onChange={(v) => patch(i, { type: v as 'text' | 'file' })} choices={[{ value: 'text', label: 'Text' }, { value: 'file', label: 'File' }]} className="!w-[72px] shrink-0" />
            {r.type === 'file' ? (
              <label className={cn('flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-line bg-raised px-2 text-xs hover:border-line-strong', !file && r.fileName ? 'text-warn' : 'text-fg-muted')}>
                <Icon name="Paperclip" size={12} className="shrink-0" />
                <span className="truncate">{file ? `${file.name} (${formatBytes(file.size)})` : r.fileName ? `${r.fileName}: choose it again` : 'Choose a file'}</span>
                <input type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) patch(i, { fileId: putFile(f), fileName: f.name }); e.target.value = ''; }} />
              </label>
            ) : <TextInput value={r.value} onChange={(e) => patch(i, { value: e.target.value })} placeholder="value" className={cn('flex-1 font-mono', !r.on && 'opacity-50')} />}
            <TextInput value={r.contentType ?? ''} onChange={(e) => patch(i, { contentType: e.target.value })} placeholder="type (auto)" aria-label="Content type of this part" className="!w-[110px] shrink-0 font-mono" />
            <IconButton label="Remove field" icon="X" size={13} disabled={rows.length === 1} onClick={() => onChange(rows.length > 1 ? rows.filter((_, j) => j !== i) : [emptyPart()])} />
          </div>
        );
      })}
      <div className="pt-1 text-2xs text-fg-subtle">Sent as multipart/form-data. Files stay in memory until this page is closed; they are not stored with the request.</div>
    </div>
  );
}

function Timings({ res }: { res: ClientResponse }) {
  const t = res.timing;
  const rows = t ? ([['DNS lookup', t.dns], ['TCP connection', t.connect], ['TLS handshake', t.tls], ['Request sent', t.send], [res.via === 'proxy' ? 'Waiting for first byte' : 'Until response headers', t.wait], ['Content download', t.download]] as [string, number | null | undefined][])
    .filter((r): r is [string, number] => typeof r[1] === 'number') : [];
  const span = Math.max(1, rows.reduce((a, r) => a + r[1], 0));
  let offset = 0;
  const kv = (label: string, value: React.ReactNode) => <div className="flex gap-3 border-b border-line px-3 py-1.5 text-xs"><div className="w-[34%] min-w-[120px] shrink-0 text-fg-muted">{label}</div><div className="min-w-0 flex-1 break-all font-mono text-fg">{value}</div></div>;
  return (
    <div className="h-full overflow-auto scroll-thin">
      <div className="space-y-1.5 p-3">
        {rows.map(([label, ms]) => {
          const left = (offset / span) * 100; offset += ms;
          return (
            <div key={label} className="flex items-center gap-3 text-xs">
              <div className="w-[150px] shrink-0 text-fg-muted">{label}</div>
              <div className="relative h-3 min-w-0 flex-1 rounded bg-raised"><div className="absolute inset-y-0 rounded bg-accent/70" style={{ left: `${left}%`, width: `${Math.max(0.6, (ms / span) * 100)}%` }} /></div>
              <div className="w-[64px] shrink-0 text-right font-mono text-fg">{fmtMs(ms)}</div>
            </div>
          );
        })}
        <div className="flex items-center gap-3 border-t border-line pt-1.5 text-xs font-medium"><div className="w-[150px] shrink-0 text-fg">Total</div><div className="flex-1" /><div className="w-[64px] shrink-0 text-right font-mono text-fg">{fmtMs(t?.total ?? res.elapsed)}</div></div>
        <p className="pt-1 text-2xs text-fg-subtle">{res.via === 'proxy'
          ? `Measured by the Devvy backend for the last request in the chain. DNS is timed with a separate lookup before connecting, so the phases can add up to slightly more or less than the total.${res.redirects ? ' The total includes every redirect.' : ''}`
          : 'Browsers do not expose DNS, connection or TLS phases for other sites, so only two phases are shown. Send through the Devvy backend for the full breakdown.'}</p>
      </div>
      <div className="border-t border-line">
        {res.httpVersion && kv('Protocol', res.httpVersion)}
        {res.remote && kv('Remote address', res.remote)}
        {kv('Final URL', res.url)}
        {kv('Body size', `${res.size.toLocaleString()} bytes${res.wireSize !== undefined && res.wireSize !== res.size ? ` (${res.wireSize.toLocaleString()} on the wire, compressed)` : ''}`)}
        {res.tls && kv('TLS', `${res.tls.version ?? ''}${res.tls.cipher ? `, ${res.tls.cipher}` : ''}${res.tls.alpn ? `, ALPN ${res.tls.alpn}` : ''}`)}
        {res.tls && res.tlsVerified === false && kv('Certificate', <span className="text-warn">Not verified (verification is turned off in Settings)</span>)}
        {res.tls?.subject && kv('Certificate subject', res.tls.subject)}
        {res.tls?.issuer && kv('Issuer', res.tls.issuer)}
        {res.tls?.valid_to && kv('Valid', `${res.tls.valid_from ?? '?'} to ${res.tls.valid_to}`)}
        {!!res.tls?.alt_names?.length && kv('Names covered', res.tls.alt_names.join(', '))}
      </div>
      {!!res.chain?.length && (
        <div className="p-3">
          <div className="eyebrow mb-1.5">Redirects</div>
          {res.chain.map((h, i) => (
            <div key={i} className="flex items-start gap-2 py-1 text-xs">
              <span className={cn('inline-flex h-[18px] shrink-0 items-center rounded border px-1.5 font-mono text-[10px] font-semibold', TONE[statusTone(h.status)])}>{h.status}</span>
              <span className="min-w-0 flex-1 break-all font-mono text-fg-muted">{h.url}<span className="text-fg-subtle"> → {h.location || '(no Location header)'}</span></span>
              {typeof h.elapsed === 'number' && <span className="shrink-0 font-mono text-2xs text-fg-subtle">{fmtMs(h.elapsed)}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function HeaderRows({ rows, empty }: { rows: [string, string][]; empty: string }) {
  return (
    <div className="h-full overflow-auto scroll-thin">
      {rows.length === 0 && <div className="p-6 text-center text-xs text-fg-subtle">{empty}</div>}
      {rows.map(([k, v], i) => (
        <div key={i} className="group flex items-start gap-3 border-b border-line px-3 py-1.5 hover:bg-raised/60">
          <div className="w-[34%] min-w-[120px] shrink-0 break-all font-mono text-xs text-fg-muted">{k}</div>
          <div className="min-w-0 flex-1 break-all font-mono text-xs text-fg">{v}</div>
          <button type="button" aria-label={`Copy ${k}`} onClick={() => copyText(v)} className="rounded p-1 text-fg-subtle opacity-0 hover:bg-hover hover:text-fg focus:opacity-100 group-hover:opacity-100"><Icon name="Copy" size={12} /></button>
        </div>
      ))}
      {rows.length > 0 && <div className="p-3"><Button onClick={() => copyText(rows.map(([k, v]) => `${k}: ${v}`).join('\n'))}><Icon name="Copy" size={13} />Copy all headers</Button></div>}
    </div>
  );
}

const ago = (at: number) => { const s = Math.max(0, (Date.now() - at) / 1000); return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h` : new Date(at).toLocaleDateString(); };

type ReqTab = 'params' | 'headers' | 'body' | 'auth' | 'extract' | 'settings' | 'code';
type ResTab = 'body' | 'headers' | 'cookies' | 'timing' | 'request';
type BodyMode = 'pretty' | 'raw' | 'preview' | 'hex';
interface Ui { side: boolean; sideTab: 'collections' | 'history'; code: string; /** Store typed credentials on this device in plain text (off by default). */ keepSecrets?: boolean }

export default function HttpClientView(_: ToolViewProps) {
  const [s, setS] = useState<ClientState>(load);
  const [reqTab, setReqTab] = useState<ReqTab>('params');
  const [resTab, setResTab] = useState<ResTab>('body');
  const [mode, setMode] = useState<BodyMode>('pretty');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ClientResponse | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [curlWarn, setCurlWarn] = useState<string[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [proxyDown, setProxyDown] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>(() => read(KEY_HISTORY, []));
  const [collections, setCollections] = useState<Collection[]>(() => read(KEY_COLLECTIONS, []));
  const [ui, setUi] = useState<Ui>(() => ({ side: true, sideTab: 'collections', code: 'curl', ...read<Partial<Ui>>(KEY_UI, {}) }));
  const [cur, setCur] = useState<{ cid: string; rid: string } | null>(null);
  const [saving, setSaving] = useState<{ name: string; cid: string; newName: string } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const [confirm, setConfirm] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [filtered, setFiltered] = useState<{ text: string; error: string } | null>(null);
  const [xmlPretty, setXmlPretty] = useState('');
  const abort = useRef<AbortController | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const vars = useStore(activeVars);
  const envs = useStore((st) => st.envs);
  const activeEnvId = useStore((st) => st.activeEnvId);
  const backendUp = useStore((st) => st.backendUp);

  useEffect(() => { const t = setTimeout(() => { const v = forStorage(s, !!ui.keepSecrets); write(KEY, v); inMemory = s; lastWritten = JSON.stringify(v); }, 300); return () => clearTimeout(t); }, [s, ui.keepSecrets]);
  // Earlier versions stored typed credentials with saved requests and history: rewrite those once without them.
  useEffect(() => {
    if (ui.keepSecrets) return;
    const clean = (st: ClientState) => forStorage({ ...DEFAULT_STATE, ...st });
    setHistory((h) => h.map((x) => ({ ...x, state: clean(x.state) })));
    setCollections((cs) => cs.map((c) => ({ ...c, requests: c.requests.map((q) => ({ ...q, state: clean(q.state) })) })));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => write(KEY_HISTORY, history), [history]);
  useEffect(() => write(KEY_COLLECTIONS, collections), [collections]);
  useEffect(() => write(KEY_UI, ui), [ui]);
  useEffect(() => () => abort.current?.abort(), []);
  const set = (p: Partial<ClientState>) => setS((c) => ({ ...c, ...p }));
  const clearOutput = () => { setRes(null); setError(''); setNote(''); setMissing([]); setCurlWarn([]); };
  const loadState = (st: ClientState, ref: { cid: string; rid: string } | null) => { setS({ ...DEFAULT_STATE, ...st }); setCur(ref); clearOutput(); };

  const importCurl = (cmd: string): boolean => {
    try { const r = parseCurl(cmd); setS((c) => stateFromCurl(r, c)); setCur(null); setError(''); setNote('Imported from the curl command.'); setCurlWarn(curlImportWarnings(r)); return true; }
    catch (e) { setError((e as Error).message); return false; }
  };

  /** Backend first, the browser when the backend is not there. */
  const sendAny = async (built: Built, o: SendOptions): Promise<ClientResponse> => {
    if (backendUp === false) return sendViaBrowser(built, o);
    try { const r = await sendViaProxy(built, o); setProxyDown(false); return r; }
    catch (e) { if (!(e instanceof ProxyUnavailable)) throw e; setProxyDown(true); return sendViaBrowser(built, o); }
  };

  const fetchToken = async (state: ClientState, signal: AbortSignal): Promise<ClientState> => {
    const r = await sendAny(oauthTokenRequest(state, vars), { timeout: 30, follow: false, signal, verifyTls: state.verifyTls !== false });
    const tok = parseTokenResponse(r);
    const next = { ...state, oaToken: tok.token, oaExpires: tok.expires };
    setS((c) => ({ ...c, oaToken: tok.token, oaExpires: tok.expires }));
    return next;
  };
  const getToken = async () => {
    setError(''); setNote('');
    const ac = new AbortController(); abort.current?.abort(); abort.current = ac; setBusy(true);
    try { const n = await fetchToken(s, ac.signal); setNote(`Access token received${n.oaExpires ? `; it is valid until ${new Date(n.oaExpires).toLocaleTimeString()}` : ''}.`); }
    catch (e) { if ((e as Error)?.name !== 'AbortError') setError((e as Error).message); }
    finally { if (abort.current === ac) setBusy(false); }
  };

  const send = async () => {
    setError(''); setNote('');
    abort.current?.abort();
    const ac = new AbortController(); abort.current = ac;
    setBusy(true);
    try {
      let state = s;
      if (state.auth === 'oauth2' && tokenStale(state)) state = await fetchToken(state, ac.signal);
      let built: Built;
      try { built = buildRequest(state, vars); } catch (e) { setRes(null); setError((e as Error).message); return; }
      setMissing(built.missing);
      const o: SendOptions = { timeout: Math.max(1, Math.min(300, Number(state.timeout) || 30)), follow: state.follow, signal: ac.signal, verifyTls: state.verifyTls !== false, maxRedirects: Math.max(0, Math.min(50, Math.round(Number(state.maxRedirects ?? 20)) || 0)) };
      const r = await sendAny(built, o);
      if (ac.signal.aborted) return;
      setRes(r); setResTab('body'); setFilter('');
      setHistory((h) => pushHistory(h, state, r));
      const notes: string[] = [];
      if (r.via === 'browser' && state.verifyTls === false) notes.push('Certificate checks cannot be turned off for requests the browser sends.');
      const found = await runExtraction(state.extract, r, decodeBody(r.body, r.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? ''));
      if (found.length) {
        const good = found.filter((f) => f.value !== undefined), bad = found.filter((f) => f.error);
        const st = useStore.getState();
        if (good.length && st.activeEnvId) { st.saveEnvs(st.envs.map((e) => (e.id === st.activeEnvId ? { ...e, vars: upsertVars(e.vars, good) } : e)), st.activeEnvId); notes.push(`Set ${good.map((f) => `{{${f.name}}}`).join(', ')} in the active environment.`); }
        else if (good.length) notes.push('Values were extracted, but no environment is active to store them in. Choose one above.');
        if (bad.length) notes.push(`Not extracted: ${bad.map((f) => `${f.name} (${f.error})`).join('; ')}`);
      }
      setNote(notes.join(' '));
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') { setNote('Request cancelled.'); return; }
      setRes(null); setError((e as Error).message || 'The request failed.');
    } finally { if (abort.current === ac) setBusy(false); }
  };
  const sendRef = useRef(send); sendRef.current = send;

  /* ----- response ----- */
  const contentType = res?.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
  const kind = res ? bodyKind(contentType, res.body) : 'empty';
  const isText = kind !== 'image' && kind !== 'binary' && kind !== 'empty';
  const bodyText = useMemo(() => (res && isText ? decodeBody(res.body, contentType) : ''), [res, isText, contentType]);
  const canPreview = kind === 'html' || kind === 'image' || /svg|pdf/i.test(contentType);
  const modes: BodyMode[] = kind === 'empty' ? [] : [...(kind === 'json' || kind === 'xml' ? ['pretty' as const] : []), ...(isText ? ['raw' as const] : []), ...(canPreview ? ['preview' as const] : []), 'hex'];
  const view: BodyMode | undefined = modes.includes(mode) ? mode : modes[0];
  useEffect(() => {
    setXmlPretty('');
    if (kind !== 'xml' || !bodyText) return;
    let live = true;
    import('xml-formatter').then((m) => { if (live) { try { setXmlPretty(m.default(bodyText, { indentation: '  ', collapseContent: true, lineSeparator: '\n' })); } catch { /* not well formed: show as received */ } } }).catch(() => {});
    return () => { live = false; };
  }, [kind, bodyText]);
  useEffect(() => {
    if (kind !== 'json' || !filter.trim()) { setFiltered(null); return; }
    let live = true;
    const t = setTimeout(async () => {
      try { const hits = await jsonPath(JSON.parse(bodyText), filter); if (live) setFiltered({ text: JSON.stringify(hits.length === 1 ? hits[0] : hits, null, 2), error: hits.length ? '' : 'Nothing matches this path.' }); }
      catch (e) { if (live) setFiltered({ text: '', error: (e as Error).message }); }
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [kind, filter, bodyText]);
  const shown = useMemo(() => {
    if (!res) return '';
    if (view === 'hex') return hexDump(res.body, 64 * 1024);
    if (view === 'pretty') return kind === 'json' ? (filtered && !filtered.error ? filtered.text : prettyJson(bodyText)) : xmlPretty || bodyText;
    return bodyText;
  }, [res, view, kind, bodyText, filtered, xmlPretty]);
  const blobUrl = useMemo(() => (res && view === 'preview' && kind !== 'html' ? URL.createObjectURL(new Blob([res.body as BlobPart], { type: contentType.split(';')[0] })) : ''), [res, view, kind, contentType]);
  useEffect(() => () => { if (blobUrl) URL.revokeObjectURL(blobUrl); }, [blobUrl]);
  const cookies = useMemo(() => (res ? parseSetCookies(res.headers) : []), [res]);

  /* ----- request ----- */
  const counts = { params: s.params.filter((p) => p.on && p.key).length, headers: s.headers.filter((p) => p.on && p.key).length, extract: (s.extract ?? []).filter((r) => r.on && r.name.trim()).length };
  const noBody = ['GET', 'HEAD'].includes(s.method);
  const built = useMemo((): { req?: Built; error?: string } => { try { return { req: buildRequest(s, vars) }; } catch (e) { return { error: (e as Error).message }; } }, [s, vars]);
  const target = CODE_TARGETS.find((t) => t.id === ui.code) ?? CODE_TARGETS[0];
  const code = useMemo(() => (reqTab === 'code' && built.req ? target.make(asHttpRequest(built.req, { follow: s.follow, insecure: s.verifyTls === false })) : ''), [reqTab, built, target, s.follow, s.verifyTls]);
  const copyCurl = () => { if (built.req) copyText(toCurl(asHttpRequest(built.req, { follow: s.follow, insecure: s.verifyTls === false })), 'Copied as curl'); else setError(built.error ?? ''); };
  const saveBody = () => { if (!res) return; const name = (new URL(res.url).pathname.split('/').pop() || 'response').replace(/[^\w.-]+/g, '_'); download(new Blob([res.body as BlobPart], { type: contentType.split(';')[0] || 'application/octet-stream' }), /\.\w+$/.test(name) ? name : `${name}.${EXT_FOR[kind]}`); };
  const editorLang = s.bodyType === 'json' ? 'json' : s.bodyType === 'xml' ? 'xml' : s.rawType?.includes('html') ? 'html' : s.rawType?.includes('javascript') ? 'javascript' : s.rawType?.includes('yaml') ? 'yaml' : 'plaintext';
  const binFile = getFile(s.binId);
  const rules = s.extract?.length ? s.extract : [emptyRule()];
  const patchRule = (i: number, p: Partial<ExtractRule>) => { const next = rules.map((r, j) => (j === i ? { ...r, ...p } : r)); if (next[next.length - 1].name || next[next.length - 1].expr) next.push(emptyRule()); set({ extract: next }); };

  /* ----- collections ----- */
  const currentSaved = cur ? collections.find((c) => c.id === cur.cid)?.requests.find((q) => q.id === cur.rid) : undefined;
  const dirty = !!currentSaved && JSON.stringify(forStorage({ ...DEFAULT_STATE, ...currentSaved.state })) !== JSON.stringify(forStorage(s));
  const startSave = () => {
    if (cur && currentSaved) { setCollections((cs) => cs.map((c) => (c.id === cur.cid ? { ...c, requests: c.requests.map((q) => (q.id === cur.rid ? { ...q, state: forStorage(s, !!ui.keepSecrets) } : q)) } : c))); setNote(`Saved "${currentSaved.name}".`); return; }
    setSaving({ name: requestName(s), cid: collections[0]?.id ?? '__new', newName: 'My collection' });
  };
  const commitSave = () => {
    if (!saving) return;
    const rid = uid(), name = saving.name.trim() || requestName(s);
    let cid = saving.cid;
    if (cid === '__new') { cid = uid(); setCollections((cs) => [...cs, { id: cid, name: saving.newName.trim() || 'My collection', requests: [{ id: rid, name, state: forStorage(s, !!ui.keepSecrets) }] }]); }
    else setCollections((cs) => cs.map((c) => (c.id === cid ? { ...c, requests: [...c.requests, { id: rid, name, state: forStorage(s, !!ui.keepSecrets) }] } : c)));
    setCur({ cid, rid }); setOpen((o) => ({ ...o, [cid]: true })); setSaving(null); setUi((u) => ({ ...u, side: true, sideTab: 'collections' })); setNote(`Saved "${name}".`);
  };
  const rename = () => {
    if (!editing) return;
    const v = editing.value.trim();
    if (v) setCollections((cs) => cs.map((c) => (c.id === editing.id ? { ...c, name: v } : { ...c, requests: c.requests.map((q) => (q.id === editing.id ? { ...q, name: v } : q)) })));
    setEditing(null);
  };
  const twice = (id: string, run: () => void) => { if (confirm === id) { run(); setConfirm(''); } else { setConfirm(id); setTimeout(() => setConfirm((c) => (c === id ? '' : c)), 3000); } };
  const onImport = async (f: File | undefined) => {
    if (!f) return;
    try { const added = importCollections(await f.text()); setCollections((cs) => [...cs, ...added]); setOpen((o) => ({ ...o, ...Object.fromEntries(added.map((c) => [c.id, true])) })); setError(''); setNote(`Imported ${added.reduce((n, c) => n + c.requests.length, 0)} requests from ${f.name}.`); }
    catch (e) { setError((e as Error).message); }
  };
  const q = query.trim().toLowerCase();
  const matches = (name: string, st: ClientState) => !q || name.toLowerCase().includes(q) || st.url.toLowerCase().includes(q) || st.method.toLowerCase() === q;
  const methodChoices = (METHODS.includes(s.method) ? METHODS : [...METHODS, s.method]).map((m) => ({ value: m, label: m }));
  const rowBtn = 'rounded p-1 text-fg-subtle opacity-0 hover:bg-hover hover:text-fg focus:opacity-100 group-hover:opacity-100';

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={(e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); sendRef.current(); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); startSave(); }
    }}>
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <IconButton label={ui.side ? 'Hide collections and history' : 'Show collections and history'} icon="PanelLeft" active={ui.side} onClick={() => setUi((u) => ({ ...u, side: !u.side }))} />
        <Select value={s.method} onChange={(v) => set({ method: v })} choices={methodChoices} className="!w-[104px] shrink-0 font-mono font-semibold" />
        <TextInput value={s.url} placeholder="https://api.example.com/users   (or paste a curl command)" className="!h-7 flex-1 font-mono" aria-label="URL" title={built.req?.url}
          onChange={(e) => set({ url: e.target.value })}
          onPaste={(e) => { const t = e.clipboardData.getData('text'); if (/^\s*curl(\.exe)?\s/.test(t) && importCurl(t)) e.preventDefault(); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); sendRef.current(); } }} />
        {busy
          ? <Button variant="outline" onClick={() => abort.current?.abort()}><Icon name="Square" size={12} />Cancel</Button>
          : <Button variant="primary" onClick={send} className="px-4"><Icon name="Send" size={13} />Send</Button>}
        <IconButton label={currentSaved ? `Save changes to "${currentSaved.name}"` : 'Save to a collection'} icon="Save" active={dirty} onClick={startSave} />
        <IconButton label="Copy as curl" icon="Terminal" onClick={copyCurl} />
        <Select value={activeEnvId ?? '__none'} onChange={(v) => useStore.getState().saveEnvs(envs, v === '__none' ? null : v)} className="!w-[130px] shrink-0"
          choices={[...envs.map((e) => ({ value: e.id, label: e.name })), ...(activeEnvId ? [] : [{ value: '__none', label: 'No environment' }])]} />
        <IconButton label="New request" icon="Eraser" onClick={() => { setS(DEFAULT_STATE); setCur(null); clearOutput(); }} />
      </div>
      {saving && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-raised/50 px-3 py-2">
          <span className="text-xs text-fg-muted">Save as</span>
          <TextInput autoFocus value={saving.name} onChange={(e) => setSaving({ ...saving, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') commitSave(); if (e.key === 'Escape') setSaving(null); }} aria-label="Request name" className="!w-[240px]" />
          <span className="text-xs text-fg-muted">in</span>
          <Select value={saving.cid} onChange={(cid) => setSaving({ ...saving, cid })} className="!w-[180px]" choices={[...collections.map((c) => ({ value: c.id, label: c.name })), { value: '__new', label: 'New collection' }]} />
          {saving.cid === '__new' && <TextInput value={saving.newName} onChange={(e) => setSaving({ ...saving, newName: e.target.value })} aria-label="Collection name" className="!w-[180px]" />}
          <Button variant="primary" onClick={commitSave}>Save request</Button><Button variant="ghost" onClick={() => setSaving(null)}>Cancel</Button>
        </div>
      )}
      {(backendUp === false || proxyDown) && (
        <div className="flex shrink-0 items-center gap-2 border-b border-warn/25 bg-warn/[0.07] px-3 py-1.5 text-xs text-warn">
          <Icon name="TriangleAlert" size={13} className="shrink-0" />
          <span>The Devvy backend is not running, so requests are sent by the browser. Servers that do not allow web pages (CORS) will be blocked, and some headers cannot be set or read.</span>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <PanelGroup direction="horizontal" autoSaveId="devkit-http-client-3">
          {ui.side && <>
            <Panel id="side" order={0} defaultSize={20} minSize={12} maxSize={40}>
              <div className="flex h-full min-h-0 flex-col">
                <PaneHead title="Saved" right={ui.sideTab === 'collections' ? <>
                  <IconButton label="New collection" icon="FolderPlus" onClick={() => { const id = uid(); setCollections((cs) => [...cs, { id, name: 'New collection', requests: [] }]); setEditing({ id, value: 'New collection' }); }} />
                  <IconButton label="Import a Devvy or Postman collection (JSON)" icon="Upload" onClick={() => importRef.current?.click()} />
                  <IconButton label="Export all collections" icon="Download" disabled={!collections.length} onClick={() => downloadText(exportCollections(collections), 'devvy-http-collections.json', 'application/json')} />
                </> : <IconButton label={confirm === 'history' ? 'Click again to clear the history' : 'Clear history'} icon="Trash2" active={confirm === 'history'} disabled={!history.length} onClick={() => twice('history', () => setHistory([]))} />}>
                  <Segmented value={ui.sideTab} onChange={(sideTab) => setUi((u) => ({ ...u, sideTab }))} items={[{ value: 'collections', label: 'Collections' }, { value: 'history', label: 'History' }]} />
                </PaneHead>
                <input ref={importRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { onImport(e.target.files?.[0]); e.target.value = ''; }} />
                <div className="shrink-0 border-b border-line p-2"><TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter by name, URL or method" aria-label="Filter saved requests" /></div>
                <div className="min-h-0 flex-1 overflow-auto scroll-thin">
                  {ui.sideTab === 'collections' ? (
                    collections.length === 0 ? <div className="p-4 text-center text-xs text-fg-subtle">No collections yet. Press the save button next to Send to keep a request, or import a Postman collection.</div>
                    : collections.map((c) => {
                      const reqs = c.requests.filter((r) => matches(r.name, r.state));
                      const isOpen = q ? reqs.length > 0 : open[c.id] ?? true;
                      return (
                        <div key={c.id} className="border-b border-line">
                          <div className="group flex h-7 items-center gap-1 px-2 hover:bg-raised/60">
                            <button type="button" aria-label={isOpen ? 'Collapse' : 'Expand'} onClick={() => setOpen((o) => ({ ...o, [c.id]: !isOpen }))} className="text-fg-subtle"><Icon name={isOpen ? 'ChevronDown' : 'ChevronRight'} size={13} /></button>
                            {editing?.id === c.id
                              ? <TextInput autoFocus value={editing.value} onChange={(e) => setEditing({ id: c.id, value: e.target.value })} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setEditing(null); }} className="!h-6 flex-1" aria-label="Collection name" />
                              : <button type="button" onClick={() => setOpen((o) => ({ ...o, [c.id]: !isOpen }))} className="min-w-0 flex-1 truncate text-left text-xs font-medium text-fg">{c.name} <span className="font-normal text-fg-subtle">{c.requests.length}</span></button>}
                            <button type="button" aria-label="Export as a Postman collection" title="Export as a Postman v2.1 collection" className={rowBtn} onClick={() => downloadText(JSON.stringify(toPostman(c), null, 2), `${c.name.replace(/[^\w.-]+/g, '_')}.postman_collection.json`, 'application/json')}><Icon name="Download" size={12} /></button>
                            <button type="button" aria-label="Rename collection" title="Rename" className={rowBtn} onClick={() => setEditing({ id: c.id, value: c.name })}><Icon name="Pencil" size={12} /></button>
                            <button type="button" aria-label="Delete collection" title={confirm === c.id ? 'Click again to delete' : 'Delete'} className={cn(rowBtn, confirm === c.id && 'text-danger opacity-100')} onClick={() => twice(c.id, () => { setCollections((cs) => cs.filter((x) => x.id !== c.id)); if (cur?.cid === c.id) setCur(null); })}><Icon name="Trash2" size={12} /></button>
                          </div>
                          {isOpen && reqs.map((r) => (
                            <div key={r.id} className={cn('group flex h-7 items-center gap-1.5 pl-6 pr-2 hover:bg-raised/60', cur?.rid === r.id && 'bg-accent/10')}>
                              <span className={cn('w-9 shrink-0 font-mono text-[10px] font-semibold', METHOD_TONE[r.state.method] ?? 'text-fg-muted')}>{r.state.method.slice(0, 5)}</span>
                              {editing?.id === r.id
                                ? <TextInput autoFocus value={editing.value} onChange={(e) => setEditing({ id: r.id, value: e.target.value })} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setEditing(null); }} className="!h-6 flex-1" aria-label="Request name" />
                                : <button type="button" title={r.state.url} onClick={() => loadState(r.state, { cid: c.id, rid: r.id })} className="min-w-0 flex-1 truncate text-left text-xs text-fg">{r.name}</button>}
                              <button type="button" aria-label="Duplicate request" title="Duplicate" className={rowBtn} onClick={() => setCollections((cs) => cs.map((x) => (x.id === c.id ? { ...x, requests: x.requests.flatMap((y) => (y.id === r.id ? [y, { ...y, id: uid(), name: `${y.name} copy` }] : [y])) } : x)))}><Icon name="Copy" size={12} /></button>
                              <button type="button" aria-label="Rename request" title="Rename" className={rowBtn} onClick={() => setEditing({ id: r.id, value: r.name })}><Icon name="Pencil" size={12} /></button>
                              <button type="button" aria-label="Delete request" title={confirm === r.id ? 'Click again to delete' : 'Delete'} className={cn(rowBtn, confirm === r.id && 'text-danger opacity-100')} onClick={() => twice(r.id, () => { setCollections((cs) => cs.map((x) => (x.id === c.id ? { ...x, requests: x.requests.filter((y) => y.id !== r.id) } : x))); if (cur?.rid === r.id) setCur(null); })}><Icon name="Trash2" size={12} /></button>
                            </div>
                          ))}
                          {isOpen && c.requests.length === 0 && <div className="py-1.5 pl-6 pr-2 text-2xs text-fg-subtle">Empty. Save a request into it.</div>}
                        </div>
                      );
                    })
                  ) : history.length === 0 ? <div className="p-4 text-center text-xs text-fg-subtle">Requests you send are listed here, newest first. The last 100 are kept on this device.</div>
                    : history.filter((h) => matches(requestName(h.state), h.state)).map((h) => (
                      <div key={h.id} className="group flex h-7 items-center gap-1.5 border-b border-line px-2 hover:bg-raised/60">
                        <span className={cn('w-8 shrink-0 font-mono text-[10px] font-semibold', TONE[statusTone(h.status)].split(' ')[0])}>{h.status || 'ERR'}</span>
                        <span className={cn('w-9 shrink-0 font-mono text-[10px] font-semibold', METHOD_TONE[h.state.method] ?? 'text-fg-muted')}>{h.state.method.slice(0, 5)}</span>
                        <button type="button" title={`${h.state.url}\n${new Date(h.at).toLocaleString()}, ${fmtMs(h.elapsed)}, ${formatBytes(h.size)}`} onClick={() => loadState(h.state, null)} className="min-w-0 flex-1 truncate text-left text-xs text-fg">{requestName(h.state)}</button>
                        <span className="shrink-0 text-[10px] text-fg-subtle group-hover:hidden">{ago(h.at)}</span>
                        <button type="button" aria-label="Remove from history" className={cn(rowBtn, 'hidden group-hover:block')} onClick={() => setHistory((x) => x.filter((y) => y.id !== h.id))}><Icon name="X" size={12} /></button>
                      </div>
                    ))}
                </div>
              </div>
            </Panel>
            <Handle />
          </>}
          <Panel id="req" order={1} defaultSize={ui.side ? 36 : 44} minSize={22}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title={currentSaved ? `${currentSaved.name}${dirty ? ' •' : ''}` : 'Request'} />
              <div className="shrink-0 overflow-x-auto border-b border-line px-3 py-1.5 scroll-thin">
                <Segmented value={reqTab} onChange={setReqTab} items={[
                  { value: 'params', label: `Params${counts.params ? ` ${counts.params}` : ''}` }, { value: 'headers', label: `Headers${counts.headers ? ` ${counts.headers}` : ''}` },
                  { value: 'body', label: s.bodyType === 'none' || noBody ? 'Body' : 'Body •' }, { value: 'auth', label: s.auth === 'none' ? 'Auth' : 'Auth •' },
                  { value: 'extract', label: `Extract${counts.extract ? ` ${counts.extract}` : ''}` }, { value: 'settings', label: 'Settings' }, { value: 'code', label: 'Code' }]} />
              </div>
              <div className="min-h-0 flex-1 overflow-auto scroll-thin">
                {reqTab === 'params' && <Pairs rows={s.params} onChange={(params) => set({ params })} keyPlaceholder="name" valuePlaceholder="value" bulk="=" />}
                {reqTab === 'headers' && <Pairs rows={s.headers} onChange={(headers) => set({ headers })} keyPlaceholder="Header-Name" valuePlaceholder="value" bulk=":" />}
                {reqTab === 'body' && (
                  <div className="flex h-full min-h-0 flex-col">
                    <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
                      <Select value={s.bodyType} onChange={(v) => set({ bodyType: v as BodyType })} className="!w-[210px] shrink-0"
                        choices={(['none', 'json', 'form', 'multipart', 'text', 'xml', 'graphql', 'binary'] as BodyType[]).map((v) => ({ value: v, label: BODY_LABELS[v] }))} />
                      {s.bodyType === 'text' && <Select value={s.rawType || 'text/plain'} onChange={(rawType) => set({ rawType })} className="!w-[190px] shrink-0 font-mono" choices={[...new Set([...RAW_TYPES, s.rawType || 'text/plain'])].map((v) => ({ value: v, label: v }))} />}
                      {s.bodyType === 'json' && <Button variant="ghost" onClick={() => set({ body: prettyJson(s.body) })}>Format</Button>}
                      {s.bodyType === 'graphql' && <Button variant="ghost" onClick={() => set({ gqlVars: prettyJson(s.gqlVars ?? '') })}>Format variables</Button>}
                      {noBody && s.bodyType !== 'none' && <span className="truncate text-2xs text-warn">{s.method} requests are sent without a body.</span>}
                    </div>
                    {s.bodyType === 'none' ? <Empty icon="FileX" title="No body" hint="Choose a body type to send data with POST, PUT or PATCH." />
                      : s.bodyType === 'form' ? <Pairs rows={s.form} onChange={(form) => set({ form })} keyPlaceholder="field" valuePlaceholder="value" bulk="=" />
                      : s.bodyType === 'multipart' ? <Parts rows={s.multipart?.length ? s.multipart : [emptyPart()]} onChange={(multipart) => set({ multipart })} />
                      : s.bodyType === 'binary' ? (
                        <div className="space-y-3 p-3">
                          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line bg-raised px-3 py-4 text-xs text-fg-muted hover:border-line-strong">
                            <Icon name="Paperclip" size={14} className="shrink-0" />
                            <span className="min-w-0 flex-1 truncate">{binFile ? `${binFile.name} (${formatBytes(binFile.size)})` : s.binName ? `${s.binName}: choose it again, files are not kept between sessions` : 'Choose the file to send as the request body'}</span>
                            <input type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) set({ binId: putFile(f), binName: f.name, binType: f.type || s.binType }); e.target.value = ''; }} />
                          </label>
                          <Field label="Content-Type" className="max-w-[320px]"><TextInput value={s.binType ?? ''} onChange={(e) => set({ binType: e.target.value })} placeholder={binFile?.type || 'application/octet-stream'} className="font-mono" /></Field>
                          <p className="text-2xs text-fg-subtle">The bytes are sent exactly as they are in the file. Up to 100 MB through the backend.</p>
                        </div>
                      ) : s.bodyType === 'graphql' ? (
                        <div className="flex min-h-0 flex-1 flex-col">
                          <div className="min-h-0 flex-[3]"><Suspense fallback={null}><CodeEditor value={s.gqlQuery ?? ''} onChange={(gqlQuery) => set({ gqlQuery })} language="graphql" placeholder="query { ... }" /></Suspense></div>
                          <div className="flex h-7 shrink-0 items-center gap-2 border-y border-line bg-panel px-3"><span className="eyebrow">Variables (JSON)</span>
                            <TextInput value={s.gqlOp ?? ''} onChange={(e) => set({ gqlOp: e.target.value })} placeholder="operationName (optional)" aria-label="Operation name" className="ml-auto !h-5 !w-[200px] font-mono" /></div>
                          <div className="min-h-0 flex-[2]"><Suspense fallback={null}><CodeEditor value={s.gqlVars ?? ''} onChange={(gqlVars) => set({ gqlVars })} language="json" placeholder="{}" /></Suspense></div>
                        </div>
                      ) : <div className="min-h-0 flex-1"><Suspense fallback={null}><CodeEditor value={s.body} onChange={(body) => set({ body })} language={editorLang} placeholder="Request body" /></Suspense></div>}
                  </div>
                )}
                {reqTab === 'auth' && (
                  <div className="space-y-3 p-3">
                    <div className="flex items-center gap-2 rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs text-fg-muted" data-testid="secret-notice">
                      <span className="min-w-0 flex-1">{ui.keepSecrets
                        ? 'Tokens, passwords and keys typed here are stored on this device in plain text, with saved requests too.'
                        : 'Tokens, passwords and keys typed here, and values of headers such as Authorization or Cookie, stay in memory only: they are not written to disk, to saved requests or to history, and are gone when the app closes. A {{variable}} reference is kept.'}</span>
                      <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">Remember on this device<Switch checked={!!ui.keepSecrets} onChange={(v) => setUi((u) => ({ ...u, keepSecrets: v }))} /></span>
                    </div>
                    <Segmented value={s.auth} onChange={(v) => set({ auth: v })} items={[{ value: 'none', label: 'None' }, { value: 'bearer', label: 'Bearer token' }, { value: 'basic', label: 'Basic' }, { value: 'apikey', label: 'API key' }, { value: 'oauth2', label: 'OAuth 2' }]} />
                    {s.auth === 'bearer' && <Field label="Token"><TextInput value={s.token} onChange={(e) => set({ token: e.target.value })} placeholder="{{token}}" className="font-mono" /></Field>}
                    {s.auth === 'basic' && <div className="grid grid-cols-2 gap-3">
                      <Field label="User"><TextInput value={s.user} onChange={(e) => set({ user: e.target.value })} autoComplete="off" /></Field>
                      <Field label="Password"><TextInput type="password" value={s.pass} onChange={(e) => set({ pass: e.target.value })} autoComplete="off" /></Field></div>}
                    {s.auth === 'apikey' && <div className="grid grid-cols-2 gap-3">
                      <Field label={s.keyIn === 'query' ? 'Parameter name' : 'Header name'}><TextInput value={s.keyName} onChange={(e) => set({ keyName: e.target.value })} className="font-mono" /></Field>
                      <Field label="Key"><TextInput value={s.keyValue} onChange={(e) => set({ keyValue: e.target.value })} placeholder="{{api_key}}" className="font-mono" /></Field>
                      <Field label="Send in"><Select value={s.keyIn ?? 'header'} onChange={(v) => set({ keyIn: v as 'header' | 'query' })} choices={[{ value: 'header', label: 'Header' }, { value: 'query', label: 'Query parameter' }]} /></Field></div>}
                    {s.auth === 'oauth2' && <>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Token URL" className="col-span-2"><TextInput value={s.tokenUrl ?? ''} onChange={(e) => set({ tokenUrl: e.target.value, oaToken: '', oaExpires: 0 })} placeholder="https://auth.example.com/oauth/token" className="font-mono" /></Field>
                        <Field label="Client ID"><TextInput value={s.clientId ?? ''} onChange={(e) => set({ clientId: e.target.value, oaToken: '', oaExpires: 0 })} autoComplete="off" className="font-mono" /></Field>
                        <Field label="Client secret"><TextInput type="password" value={s.clientSecret ?? ''} onChange={(e) => set({ clientSecret: e.target.value, oaToken: '', oaExpires: 0 })} placeholder="{{client_secret}}" autoComplete="off" className="font-mono" /></Field>
                        <Field label="Scope (optional, space separated)"><TextInput value={s.scope ?? ''} onChange={(e) => set({ scope: e.target.value, oaToken: '', oaExpires: 0 })} className="font-mono" /></Field>
                        <Field label="Audience (optional)"><TextInput value={s.audience ?? ''} onChange={(e) => set({ audience: e.target.value, oaToken: '', oaExpires: 0 })} className="font-mono" /></Field>
                        <Field label="Send client credentials"><Select value={s.clientAuth ?? 'basic'} onChange={(v) => set({ clientAuth: v as 'basic' | 'body', oaToken: '', oaExpires: 0 })} choices={[{ value: 'basic', label: 'As a Basic auth header' }, { value: 'body', label: 'In the request body' }]} /></Field>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button onClick={getToken} disabled={busy}><Icon name="KeyRound" size={13} />{s.oaToken ? 'Get a new token' : 'Get token'}</Button>
                        {s.oaToken && <><Badge tone={tokenStale(s) ? 'warn' : 'accent'}>{tokenStale(s) ? 'expired' : 'token ready'}</Badge>
                          <span className="font-mono text-2xs text-fg-muted">{s.oaToken.slice(0, 12)}…{s.oaExpires ? ` until ${new Date(s.oaExpires).toLocaleTimeString()}` : ''}</span>
                          <IconButton label="Copy token" icon="Copy" size={13} onClick={() => copyText(s.oaToken ?? '')} /></>}
                      </div>
                      <p className="text-2xs text-fg-subtle">Client-credentials grant. Send fetches a token when there is none or it has expired, then adds it as a Bearer token. The token is kept in memory only.</p>
                    </>}
                    <p className="text-2xs text-fg-subtle">{s.auth === 'none' ? 'No Authorization header is added.' : 'Added when the request is sent. An Authorization header set by hand in Headers wins. Keep secrets in Variables and refer to them as {{name}}; this request is remembered on this device.'}</p>
                  </div>
                )}
                {reqTab === 'extract' && (
                  <div className="space-y-1.5 p-3">
                    {rules.map((r, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        <input type="checkbox" checked={r.on} onChange={(e) => patchRule(i, { on: e.target.checked })} aria-label="Use this rule" className={check} />
                        <TextInput value={r.name} onChange={(e) => patchRule(i, { name: e.target.value })} placeholder="variable" aria-label="Variable name" className="w-[26%] font-mono" />
                        <Select value={r.from} onChange={(v) => patchRule(i, { from: v as ExtractRule['from'] })} className="!w-[124px] shrink-0" choices={[{ value: 'json', label: 'JSON path' }, { value: 'header', label: 'Header' }, { value: 'cookie', label: 'Cookie' }, { value: 'regex', label: 'Regex on body' }, { value: 'status', label: 'Status code' }]} />
                        <TextInput value={r.expr} onChange={(e) => patchRule(i, { expr: e.target.value })} disabled={r.from === 'status'} className="flex-1 font-mono" aria-label="Expression"
                          placeholder={r.from === 'json' ? '$.data.access_token' : r.from === 'header' ? 'X-Request-Id' : r.from === 'cookie' ? 'session' : r.from === 'regex' ? '"token":"([^"]+)"' : ''} />
                        <IconButton label="Remove rule" icon="X" size={13} disabled={rules.length === 1} onClick={() => set({ extract: rules.length > 1 ? rules.filter((_, j) => j !== i) : [emptyRule()] })} />
                      </div>
                    ))}
                    <p className="pt-1 text-2xs text-fg-subtle">After each response, every rule writes its value into a variable of the active environment, so the next request can use it as {'{{variable}}'}: log in once, then reuse the token. JSON paths follow JSONPath (a plain path such as data.token also works); a regex stores its first group.</p>
                  </div>
                )}
                {reqTab === 'settings' && (
                  <div className="space-y-3 p-3">
                    <div className="grid max-w-[420px] grid-cols-2 gap-3">
                      <Field label="Timeout (seconds)"><TextInput type="number" min={1} max={300} value={s.timeout} onChange={(e) => set({ timeout: Number(e.target.value) })} className="font-mono" /></Field>
                      <Field label="Most redirects to follow"><TextInput type="number" min={0} max={50} value={s.maxRedirects ?? 20} disabled={!s.follow} onChange={(e) => set({ maxRedirects: Number(e.target.value) })} className="font-mono" /></Field>
                    </div>
                    <div className="flex items-center justify-between gap-3"><div><div className="text-xs text-fg">Follow redirects</div><div className="text-2xs text-fg-subtle">Off shows the 3xx response itself.</div></div><Switch checked={s.follow} onChange={(follow) => set({ follow })} /></div>
                    <div className="flex items-center justify-between gap-3"><div><div className="text-xs text-fg">Verify TLS certificates</div><div className="text-2xs text-fg-subtle">Turn off to reach servers with self-signed or expired certificates. Backend only; a browser always verifies.</div></div><Switch checked={s.verifyTls !== false} onChange={(verifyTls) => set({ verifyTls })} /></div>
                    <p className="text-2xs text-fg-subtle">Requests go through the Devvy backend on this machine when it is running: no CORS limits, every header can be set and read, cookies and a timing breakdown are shown. Otherwise the browser sends them directly, with its usual limits. The response shows which one was used.</p>
                  </div>
                )}
                {reqTab === 'code' && (
                  <div className="flex h-full min-h-0 flex-col">
                    <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
                      <Select value={target.id} onChange={(c) => setUi((u) => ({ ...u, code: c }))} className="!w-[190px] shrink-0" choices={CODE_TARGETS.map((t) => ({ value: t.id, label: t.label }))} />
                      <span className="min-w-0 flex-1 truncate text-2xs text-fg-subtle">Variables are filled in with their current values.</span>
                      <IconButton label="Copy code" icon="Copy" disabled={!code} onClick={() => copyText(code)} />
                      <IconButton label="Download code" icon="Download" disabled={!code} onClick={() => downloadText(code, `request.${target.ext}`)} />
                    </div>
                    {built.error ? <div className="p-3 text-xs text-danger">{built.error}</div>
                      : <div className="min-h-0 flex-1"><Suspense fallback={null}><CodeEditor value={code} readOnly language={target.language} /></Suspense></div>}
                  </div>
                )}
              </div>
            </div>
          </Panel>
          <Handle />
          <Panel id="res" order={2} defaultSize={ui.side ? 44 : 56} minSize={25}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title="Response" right={res && <>
                <IconButton label="Copy body" icon="Copy" disabled={!isText && view !== 'hex'} onClick={() => copyText(shown)} />
                <IconButton label="Download body" icon="Download" disabled={kind === 'empty'} onClick={saveBody} />
              </>}>
                {busy && <span className="flex items-center gap-1.5 text-2xs text-fg-subtle"><Icon name="LoaderCircle" size={12} className="animate-spin" />Sending</span>}
                {!busy && res && <>
                  <span className={cn('inline-flex h-[20px] items-center rounded border px-1.5 font-mono text-[11px] font-semibold', TONE[statusTone(res.status)])}>{res.status || '-'} {res.statusText}</span>
                  <span className="font-mono text-2xs text-fg-muted" title="Time until the full response arrived">{fmtMs(res.elapsed)}</span>
                  <span className="font-mono text-2xs text-fg-muted" title={`${res.size.toLocaleString()} bytes`}>{formatBytes(res.size)}</span>
                  <Badge tone={res.via === 'proxy' ? 'info' : 'warn'}>{res.via === 'proxy' ? 'via backend' : 'via browser'}</Badge>
                </>}
              </PaneHead>
              {(error || note || missing.length > 0 || res?.truncated || curlWarn.length > 0) && (
                <div className="shrink-0 space-y-1 border-b border-line px-3 py-2">
                  {error && <div className="flex gap-2 text-xs text-danger"><Icon name="CircleAlert" size={13} className="mt-0.5 shrink-0" /><span className="whitespace-pre-wrap break-words">{error}</span></div>}
                  {missing.length > 0 && <div className="text-xs text-warn">Unknown variable: {missing.map((m) => `{{${m}}}`).join(', ')}. It was sent as written. Add it in Variables.</div>}
                  {res?.truncated && <div className="text-xs text-warn">The body was larger than 25 MB and was cut off.</div>}
                  {note && <div className="text-xs text-fg-muted">{note}</div>}
                  {curlWarn.map((w) => <div key={w} role="alert" className="flex gap-2 text-xs text-warn"><Icon name="TriangleAlert" size={13} className="mt-0.5 shrink-0" /><span className="whitespace-pre-wrap break-words">{w}</span></div>)}
                </div>
              )}
              {!res ? (
                <div className="min-h-0 flex-1">{!error && <Empty icon="Send" title={busy ? 'Waiting for the response' : 'No response yet'} hint={busy ? undefined : <>Enter a URL and press <b>Send</b>, Enter or Ctrl/Cmd+Enter.</>} />}</div>
              ) : (
                <>
                  <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-line px-3 py-1.5 scroll-thin">
                    <Segmented value={resTab} onChange={setResTab} items={[{ value: 'body', label: 'Body' }, { value: 'headers', label: `Headers ${res.headers.length}` }, { value: 'cookies', label: `Cookies${cookies.length ? ` ${cookies.length}` : ''}` }, { value: 'timing', label: 'Timing' }, { value: 'request', label: 'Request' }]} />
                    <span className="min-w-0 flex-1 truncate text-right font-mono text-2xs text-fg-subtle" title={res.url}>{res.redirects ? `${res.redirects} redirect${res.redirects > 1 ? 's' : ''} → ` : ''}{contentType || 'no content type'}</span>
                  </div>
                  {resTab === 'body' && modes.length > 0 && (
                    <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
                      <Segmented value={view!} onChange={setMode} items={modes.map((m) => ({ value: m, label: m === 'pretty' ? 'Pretty' : m === 'raw' ? 'Raw' : m === 'preview' ? 'Preview' : 'Hex' }))} />
                      {kind === 'json' && view === 'pretty' && <>
                        <TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter with JSONPath, e.g. $.items[*].id" aria-label="JSONPath filter" className="min-w-0 flex-1 font-mono" />
                        {filtered?.error && <span className="shrink-0 truncate text-2xs text-warn" title={filtered.error}>{filtered.error}</span>}
                      </>}
                    </div>
                  )}
                  <div className="min-h-0 flex-1">
                    {resTab === 'headers' ? <HeaderRows rows={res.headers} empty={`No headers were returned${res.via === 'browser' ? ' (browsers hide most headers of cross-origin responses)' : ''}.`} />
                    : resTab === 'cookies' ? (
                      <div className="h-full overflow-auto scroll-thin">
                        {cookies.length === 0 ? <div className="p-6 text-center text-xs text-fg-subtle">{res.via === 'browser' ? 'Browsers never show Set-Cookie headers to a page. Send through the Devvy backend to see cookies.' : 'The response set no cookies.'}</div> : (
                          <table className="w-full text-left text-xs">
                            <thead><tr className="border-b border-line text-fg-muted">{['Name', 'Value', 'Domain', 'Path', 'Expires', 'Flags'].map((h) => <th key={h} className="px-3 py-1.5 font-medium">{h}</th>)}</tr></thead>
                            <tbody>{cookies.map((c, i) => (
                              <tr key={i} className="border-b border-line align-top font-mono">
                                <td className="px-3 py-1.5 text-fg">{c.name}</td>
                                <td className="max-w-[260px] break-all px-3 py-1.5 text-fg"><button type="button" title="Copy value" onClick={() => copyText(c.value)} className="text-left hover:text-accent">{c.value || '(empty)'}</button></td>
                                <td className="px-3 py-1.5 text-fg-muted">{c.domain || '(host only)'}</td><td className="px-3 py-1.5 text-fg-muted">{c.path || '/'}</td>
                                <td className="px-3 py-1.5 text-fg-muted">{c.maxAge ? `${c.maxAge} s` : c.expires || 'Session'}</td>
                                <td className="px-3 py-1.5 text-fg-muted">{[c.secure && 'Secure', c.httpOnly && 'HttpOnly', c.sameSite && `SameSite=${c.sameSite}`].filter(Boolean).join(', ') || '-'}</td>
                              </tr>))}</tbody>
                          </table>
                        )}
                      </div>
                    ) : resTab === 'timing' ? <Timings res={res} />
                    : resTab === 'request' ? (
                      <div className="flex h-full min-h-0 flex-col">
                        <div className="shrink-0 border-b border-line px-3 py-2 font-mono text-xs text-fg"><span className="font-semibold">{res.sent?.method ?? s.method}</span> <span className="break-all text-fg-muted">{res.sent?.url ?? res.url}</span>
                          {!!res.sent?.bodySize && <span className="text-fg-subtle"> ({formatBytes(res.sent.bodySize)} body)</span>}</div>
                        <div className="min-h-0 flex-1"><HeaderRows rows={res.sent?.headers ?? []} empty="The headers that were sent are not known." /></div>
                        <div className="shrink-0 border-t border-line px-3 py-1.5 text-2xs text-fg-subtle">{res.via === 'proxy' ? 'Exactly what the backend sent, including the headers it added.' : 'The headers this page asked for. The browser adds more of its own (User-Agent, Origin, Accept-Encoding) that a page cannot read.'}</div>
                      </div>
                    ) : kind === 'empty' ? <Empty icon="FileX" title="Empty body" hint={`The server answered ${res.status} without content.`} />
                      : view === 'preview' ? (kind === 'html' ? <iframe title="Response preview" sandbox="" srcDoc={bodyText} className="h-full w-full bg-white" />
                        : /pdf/i.test(contentType) ? <iframe title="Response preview" src={blobUrl} className="h-full w-full bg-white" />
                        : <div className="checker flex h-full items-center justify-center overflow-auto p-4"><img src={blobUrl} alt="Response" className="max-h-full max-w-full object-contain shadow-lg" /></div>)
                      : <Suspense fallback={null}><CodeEditor value={shown} readOnly wrap={view !== 'hex'} language={view === 'hex' ? 'plaintext' : kind === 'json' ? 'json' : kind === 'xml' ? 'xml' : kind === 'html' ? 'html' : 'plaintext'} /></Suspense>}
                  </div>
                </>
              )}
            </div>
          </Panel>
        </PanelGroup>
      </div>
    </div>
  );
}

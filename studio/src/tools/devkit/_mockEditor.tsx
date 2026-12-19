/**
 * Mock API: one open mock. A bar with its address and save state, a section nav (Routes, Environment,
 * Logs, Settings) on the left when there is room or as tabs above when not, and the section itself.
 */
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, FitTabs, Icon, IconButton, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { cn, copyText } from '~/lib/util';
import { engineDownHint } from '~/platform/host';
import { SERVERS } from '~/platform/servers';
import { DEFAULT_HOSTED_EXPIRY, HOSTED_EXPIRY, SHAREABLE_MOCKS, local, timeLeft, tryMock, type LogEntry, type TryResult } from './_mockApi';
import { LIMITS, basePathError, curlFor, examplePath, exampleUrl, findRoute, pathError, type MockDoc, type Problem, type Where } from './_mockModel';
import { ConfirmRow, Field, MethodTag, Note, areaCls, useWidth } from './_mockParts';
import { RoutesSection } from './_mockRoutes';

export type Section = 'routes' | 'env' | 'logs' | 'settings';
export const SECTIONS: { value: Section; label: string; icon: string }[] = [
  { value: 'routes', label: 'Routes', icon: 'Route' }, { value: 'env', label: 'Environment', icon: 'Variable' },
  { value: 'logs', label: 'Logs', icon: 'ScrollText' }, { value: 'settings', label: 'Settings', icon: 'Settings2' },
];

/** A mock in the list: where it is kept, its address and its state. */
export interface Item {
  key: string; kind: 'local' | 'hosted' | 'draft'; where: Where; name: string; doc: MockDoc; folder: string | null;
  base: string; enabled: boolean; expires_at: string | null; expired: boolean; id: string; token?: string;
}
export type SaveState = 'saved' | 'saving' | 'dirty' | 'invalid' | 'error';
export interface LogRow extends Omit<LogEntry, 'seq' | 'route_id' | 'response_id'> { seq: number; body?: string }

export interface EditorActions {
  /** Save now (a mock on this computer saves by itself shortly after each change). */
  save: () => void;
  /** Create a draft where it runs, or publish a shareable mock's changes. */
  publish: (expiry: string) => void;
  setEnabled: (v: boolean) => void;
  setExpiry: (choice: string) => void;
  setDraftWhere: (w: Where) => void;
  moveTo: (w: Where) => void;
  remove: () => void;
  exportJson: () => void;
}

export function MockEditor({ item, doc, edit, state, error, problems, section, onSection, routeId, onRoute, actions, busy, localAvailable, now, tries, addTry }: {
  item: Item; doc: MockDoc; edit: (fn: (d: MockDoc) => MockDoc) => void; state: SaveState; error: string; problems: Problem[];
  section: Section; onSection: (s: Section) => void; routeId: string | null; onRoute: (id: string | null) => void;
  actions: EditorActions; busy: boolean; localAvailable: boolean; now: number; tries: LogRow[]; addTry: (r: LogRow | null) => void;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const sideNav = width >= 640;
  const [expiry, setExpiry] = useState(DEFAULT_HOSTED_EXPIRY);
  const isDraft = item.kind === 'draft';
  const cannotCreate = isDraft && item.where === 'local' && !localAvailable;

  const status = isDraft ? (item.where === 'hosted' ? 'Not published yet' : 'Not created yet')
    : state === 'saving' ? 'Saving…' : state === 'invalid' ? `Not saved: fix ${problems.length} problem${problems.length === 1 ? '' : 's'}`
      : state === 'error' ? 'Not saved' : state === 'dirty' ? (item.kind === 'hosted' ? 'Changes not published' : 'Saving soon…') : 'Saved';

  return (
    <div ref={box} className="flex h-full min-h-0 flex-col" data-testid="mock-editor">
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-panel px-3 py-1.5">
        <Badge tone={item.where === 'local' ? 'info' : 'accent'}>{item.where === 'local' ? 'This computer' : 'Shareable'}</Badge>
        {item.base ? (
          <span className="flex min-w-0 flex-1 basis-48 items-center gap-1">
            <code className="min-w-0 truncate font-mono text-2xs text-fg" title={item.base} data-testid="mock-base">{item.base}</code>
            <IconButton label="Copy address" icon="Copy" size={13} onClick={() => copyText(item.base)} />
          </span>
        ) : <span className="min-w-0 flex-1 basis-48 text-2xs text-fg-subtle">{item.where === 'hosted' ? 'Publish it to get a link anyone can call.' : 'Create it to get its address on this computer.'}</span>}
        <span className={cn('text-2xs', state === 'invalid' || state === 'error' ? 'text-warn' : 'text-fg-subtle')} data-testid="mock-save-state">{status}</span>
        {isDraft && item.where === 'hosted' && <Select value={expiry} onChange={setExpiry} choices={HOSTED_EXPIRY.map((c) => ({ value: c.value, label: `Expires after ${c.label}` }))} className="w-auto" />}
        {isDraft && (
          <Button variant="primary" onClick={() => actions.publish(expiry)} disabled={busy || problems.length > 0 || cannotCreate} data-testid="mock-publish">
            <Icon name={item.where === 'hosted' ? 'Link' : 'Play'} size={13} />{item.where === 'hosted' ? 'Publish' : 'Create'}
          </Button>
        )}
        {item.kind === 'hosted' && (state === 'dirty' || state === 'invalid' || state === 'error') && (
          <Button variant="primary" onClick={() => actions.publish('')} disabled={busy || problems.length > 0} data-testid="mock-publish">
            <Icon name="Upload" size={13} />Publish changes
          </Button>
        )}
        {item.kind === 'local' && (state === 'error' || state === 'invalid') && <Button onClick={actions.save} disabled={busy || problems.length > 0}>Save</Button>}
      </div>
      {error && <Note tone="danger" className="m-2 mb-0">{error}</Note>}
      {cannotCreate && <Note tone="warn" className="m-2 mb-0">Mocks on this computer are served by the Devvy engine. {engineDownHint()}{SHAREABLE_MOCKS ? ' Or make it a shareable link in Settings.' : ''}</Note>}
      {item.where === 'hosted' && isDraft && <Note className="m-2 mb-0">Once published, the mock runs on {SERVERS.mockApiName} and anyone with the link can call it until it expires. Do not put real customer data, passwords or keys in it.</Note>}

      <div className={cn('flex min-h-0 flex-1', sideNav ? 'flex-row' : 'flex-col')}>
        {sideNav ? (
          <nav className="flex w-[150px] shrink-0 flex-col gap-0.5 border-r border-line p-1.5" aria-label="Sections">
            {SECTIONS.map((s) => (
              <button key={s.value} type="button" onClick={() => onSection(s.value)} aria-current={section === s.value ? 'page' : undefined}
                className={cn('flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs', section === s.value ? 'bg-accent/10 font-medium text-accent' : 'text-fg-muted hover:bg-hover hover:text-fg')}>
                <Icon name={s.icon} size={13} className="shrink-0" /><span className="truncate">{s.label}</span>
                {s.value === 'routes' && <span className="ml-auto text-2xs text-fg-subtle">{doc.routes.length}</span>}
                {s.value === 'env' && doc.env.length > 0 && <span className="ml-auto text-2xs text-fg-subtle">{doc.env.length}</span>}
              </button>
            ))}
          </nav>
        ) : (
          <div className="flex h-9 shrink-0 items-center border-b border-line px-2">
            <FitTabs className="min-w-0 flex-1" aria-label="Sections" value={section} onChange={onSection} items={SECTIONS.map(({ value, label }) => ({ value, label }))} />
          </div>
        )}
        <div className="min-h-0 min-w-0 flex-1">
          {section === 'routes' && <RoutesSection doc={doc} where={item.where} edit={edit} routeId={routeId} onRoute={onRoute} problems={problems} wide={width - (sideNav ? 132 : 0) >= 620} />}
          {section === 'env' && <EnvSection doc={doc} where={item.where} edit={edit} problems={problems} />}
          {section === 'logs' && <LogsSection item={item} doc={doc} tries={tries} addTry={addTry} onRoute={(id) => { onRoute(id); onSection('routes'); }} />}
          {section === 'settings' && <SettingsSection item={item} doc={doc} edit={edit} actions={actions} busy={busy} localAvailable={localAvailable} now={now} problems={problems} />}
        </div>
      </div>
    </div>
  );
}

function EnvSection({ doc, where, edit, problems }: { doc: MockDoc; where: Where; edit: (fn: (d: MockDoc) => MockDoc) => void; problems: Problem[] }) {
  const set = (i: number, p: Partial<{ name: string; value: string }>) => edit((d) => ({ ...d, env: d.env.map((v, j) => (j === i ? { ...v, ...p } : v)) }));
  const envProblems = problems.filter((p) => /variable/i.test(p.text));
  return (
    <div className="h-full overflow-auto p-3 scroll-thin" data-testid="mock-env">
      <div className="mx-auto flex max-w-3xl flex-col gap-2">
        <div className="flex items-center gap-2">
          <div className="eyebrow">Variables {doc.env.length}/{LIMITS[where].env}</div>
          <Button variant="ghost" className="ml-auto" onClick={() => edit((d) => ({ ...d, env: [...d.env, { name: `VAR_${d.env.length + 1}`, value: '' }] }))} disabled={doc.env.length >= LIMITS[where].env}>
            <Icon name="Plus" size={13} />Add variable
          </Button>
        </div>
        <p className="text-2xs text-fg-subtle">Use a variable in any body or header value as {'{{env.NAME}}'}: change it here and every response that uses it changes.
          {where === 'hosted' && ' On a shareable mock the values are on the server with the rest of the mock: no passwords or keys.'}</p>
        {doc.env.length === 0 && <div className="rounded-md border border-dashed border-line p-3 text-xs text-fg-subtle">No variables yet. For example BASE_URL or COMPANY.</div>}
        {doc.env.map((v, i) => (
          <div key={i} className="flex flex-wrap items-center gap-1.5" data-testid="mock-var">
            <TextInput value={v.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Variable name" placeholder="NAME" className="w-44 min-w-0 flex-1 basis-32 font-mono" maxLength={40} />
            <TextInput value={v.value} onChange={(e) => set(i, { value: e.target.value })} aria-label="Variable value" placeholder="value" className="min-w-0 flex-[2] basis-40 font-mono" />
            <IconButton label="Copy as a template" icon="Braces" onClick={() => copyText(`{{env.${v.name}}}`)} />
            <IconButton label="Remove variable" icon="X" onClick={() => edit((d) => ({ ...d, env: d.env.filter((_, j) => j !== i) }))} />
          </div>
        ))}
        {envProblems.length > 0 && <Note tone="warn"><ul className="list-disc pl-4">{envProblems.map((p) => <li key={p.text}>{p.text}</li>)}</ul></Note>}
      </div>
    </div>
  );
}

const timeOf = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString([], { hour12: false }); };
const statusTone = (s: number) => (s >= 500 ? 'text-danger' : s >= 400 ? 'text-warn' : s >= 200 ? 'text-ok' : 'text-fg-muted');

function LogsSection({ item, doc, tries, addTry, onRoute }: { item: Item; doc: MockDoc; tries: LogRow[]; addTry: (r: LogRow | null) => void; onRoute: (id: string) => void }) {
  const engine = item.kind === 'local';
  const [entries, setEntries] = useState<LogRow[]>([]);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);
  const last = useRef(0);
  useEffect(() => {
    if (!engine || paused) return;
    let stop = false;
    const poll = async () => {
      try {
        const r = await local.logs(item.id, last.current);
        if (stop) return;
        setError('');
        if (r.entries.length) {
          last.current = r.last;
          setEntries((old) => [...r.entries.slice().reverse(), ...old].slice(0, 300));
        }
      } catch (e) { if (!stop) setError((e as Error).message); }
    };
    void poll();
    const t = setInterval(poll, 1500);
    return () => { stop = true; clearInterval(t); };
  }, [engine, item.id, paused]);

  const rows = engine ? entries : tries;
  const clear = async () => {
    if (engine) { try { await local.clearLogs(item.id); } catch { /* the list is cleared here anyway */ } setEntries([]); }
    else addTry(null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="mock-logs">
      <TryIt item={item} doc={doc} onResult={(row) => { if (!engine) addTry(row); }} />
      <div className="flex h-8 shrink-0 items-center gap-2 border-y border-line px-3">
        <span className="eyebrow">Requests {rows.length ? rows.length : ''}</span>
        {engine && <Button variant="ghost" onClick={() => setPaused((p) => !p)}><Icon name={paused ? 'Play' : 'Pause'} size={13} />{paused ? 'Resume' : 'Pause'}</Button>}
        <Button variant="ghost" className="ml-auto" onClick={clear} disabled={!rows.length}><Icon name="Trash2" size={13} />Clear</Button>
      </div>
      {!engine && <div className="shrink-0 px-3 pt-2"><Note>{item.kind === 'draft' ? 'This mock does not run yet. ' : ''}A shareable mock keeps no record of who calls it. Calls made with Try it above are listed here, with which route and response answered.</Note></div>}
      {error && <div className="shrink-0 px-3 pt-2"><Note tone="danger">The log could not be read: {error}</Note></div>}
      <div className="min-h-0 flex-1 overflow-auto p-1.5 scroll-thin">
        {!rows.length && <div className="p-3 text-xs text-fg-subtle">{engine ? `No requests yet. Call ${item.base || 'the mock'} from your app, a script or Try it above; each request shows here with what answered and why. The last 300 are kept while Devvy runs.` : 'No calls yet.'}</div>}
        {rows.map((e) => {
          const route = e.route_index >= 0 ? doc.routes[e.route_index] : undefined;
          return (
            <div key={e.seq} className="border-b border-line/60 px-1.5 py-1 text-xs last:border-0" data-testid="mock-log-row">
              <div className="flex min-w-0 items-center gap-2">
                <span className="w-16 shrink-0 font-mono text-2xs text-fg-subtle">{timeOf(e.at)}</span>
                <MethodTag m={e.method} />
                <span className="min-w-0 flex-1 truncate font-mono text-2xs text-fg" title={e.path}>{e.path}</span>
                <span className={cn('shrink-0 font-mono text-2xs font-semibold', statusTone(e.status))}>{e.status}</span>
                <span className="w-14 shrink-0 text-right text-2xs text-fg-subtle">{e.ms} ms</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 pl-[72px] text-2xs text-fg-muted">
                {route ? (
                  <button type="button" className="font-mono text-accent hover:underline" onClick={() => onRoute(route.id)} title="Open this route">{e.route || `${route.method} ${route.path}`}</button>
                ) : e.route ? <span className="font-mono">{e.route}</span> : null}
                {e.response && <span>→ {e.response}</span>}
                <span className="min-w-0 break-words text-fg-subtle">{e.reason}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TryIt({ item, doc, onResult }: { item: Item; doc: MockDoc; onResult: (r: LogRow) => void }) {
  const first = doc.routes.find((r) => r.enabled && !pathError(r.path));
  const [method, setMethod] = useState<string>(first && first.method !== 'ANY' ? first.method : 'GET');
  const [path, setPath] = useState(() => `${doc.settings.base_path || ''}${first ? examplePath(first.path) : '/'}`.replace(/\/\/+/g, '/'));
  const [body, setBody] = useState('{"name": "Ann"}');
  const [out, setOut] = useState<TryResult | { error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const p = '/' + path.replace(/^\/+/, '');
  const bp = doc.settings.base_path;
  const rel = bp && (p === bp || p.startsWith(`${bp}/`)) ? p.slice(bp.length) || '/' : bp ? null : p;
  const hit = rel === null ? null : findRoute(doc.routes, method, rel.split('?')[0]);
  const withBody = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const send = async () => {
    if (!item.base) return;
    setBusy(true); setOut(null);
    try {
      const r = await tryMock(item.base + p, method, withBody ? body : '');
      setOut(r);
      const route = r.match && r.match.route >= 0 ? doc.routes[r.match.route] : undefined;
      const rep = route && r.match ? route.responses[r.match.response] : undefined;
      onResult({ seq: Date.now() + Math.random(), at: new Date().toISOString(), method, path: p, status: r.status, ms: r.ms, reason: r.match?.reason ?? '',
        route_index: r.match?.route ?? -1, route: route ? `${route.method} ${route.path}` : '', response_index: r.match?.response ?? -1,
        response: rep ? (rep.name || `Response ${(r.match?.response ?? 0) + 1}`) : '' });
    } catch (e) { setOut({ error: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <div className="shrink-0 p-3" data-testid="mock-try">
      <div className="flex flex-wrap gap-1.5">
        <Select value={method} onChange={setMethod} choices={['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => ({ value: m, label: m }))} className="w-[92px] font-mono" />
        <TextInput value={path} onChange={(e) => setPath(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} className="min-w-[160px] flex-1 font-mono" aria-label="Path to try" />
        <Button variant="primary" onClick={send} disabled={busy || !item.base}><Icon name="Send" size={13} />Try it</Button>
      </div>
      {withBody && <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} spellCheck={false} className={cn(areaCls, 'mt-1.5')} aria-label="Request body" />}
      <div className="mt-1 text-2xs text-fg-subtle">
        {!item.base ? 'Create or publish the mock to call it.'
          : rel === null ? <>This path is outside the base path {bp} (404).</>
            : hit && hit.index >= 0 ? <>Route {hit.index + 1} ({doc.routes[hit.index].method} {doc.routes[hit.index].path}) answers{Object.keys(hit.params).length ? <> with {Object.entries(hit.params).map(([k, v]) => `${k} = ${v}`).join(', ')}</> : null}.{item.kind === 'hosted' ? ' Published changes only.' : ''}</>
              : hit?.allowed.length ? <>This path only answers {hit.allowed.join(', ')} (405 otherwise).</> : <>No route matches this path (404).</>}
      </div>
      {out && ('error' in out ? <div className="mt-2 text-xs text-danger">{out.error}</div> : (
        <div className="mt-2">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
            <span className={cn('font-mono font-semibold', statusTone(out.status))}>{out.status}</span><span className="text-fg-subtle">{out.ms} ms</span>
            {out.match && <span className="min-w-0 break-words text-fg-muted">{out.match.reason}</span>}
          </div>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-raised p-2 font-mono text-2xs text-fg scroll-thin" data-testid="mock-try-body">{out.body || '(empty body)'}</pre>
        </div>
      ))}
    </div>
  );
}

function SettingsSection({ item, doc, edit, actions, busy, localAvailable, now, problems }: {
  item: Item; doc: MockDoc; edit: (fn: (d: MockDoc) => MockDoc) => void; actions: EditorActions; busy: boolean; localAvailable: boolean; now: number; problems: Problem[];
}) {
  const [asking, setAsking] = useState<'' | 'delete' | 'move'>('');
  const lim = LIMITS[item.where];
  const s = doc.settings;
  const set = (p: Partial<MockDoc['settings']>) => edit((d) => ({ ...d, settings: { ...d.settings, ...p } }));
  const be = basePathError(s.base_path);
  const first = doc.routes.find((r) => !pathError(r.path));
  const sample = item.base && first ? exampleUrl(item.base + (s.base_path && s.base_path !== '/' ? s.base_path : ''), first.path) : '';
  const other: Where = item.where === 'local' ? 'hosted' : 'local';
  const expiryChoices = item.kind === 'local'
    ? [{ value: 'keep', label: `Keep (${timeLeft(item.expires_at, now).toLowerCase()})` }, { value: 'never', label: 'Never' }, ...HOSTED_EXPIRY.map((c) => ({ value: c.value, label: `${c.label} from now` }))]
    : [{ value: 'keep', label: `Keep (${timeLeft(item.expires_at, now).toLowerCase()})` }, ...HOSTED_EXPIRY.map((c) => ({ value: c.value, label: `${c.label} from now` }))];
  const top = problems.filter((p) => !p.routeId);

  return (
    <div className="h-full overflow-auto p-3 scroll-thin" data-testid="mock-settings">
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <Field label="Name"><TextInput value={doc.name} maxLength={120} onChange={(e) => edit((d) => ({ ...d, name: e.target.value }))} aria-label="Mock name" /></Field>

        <section className="flex flex-col gap-2">
          <div className="eyebrow">Where it runs</div>
          {!SHAREABLE_MOCKS ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-fg"><Icon name="Laptop" size={13} className="text-fg-subtle" />On this computer, served by the Devvy engine</div>
          ) : item.kind === 'draft' ? (
            <Segmented as="radio" aria-label="Where it runs" value={item.where} onChange={(v) => actions.setDraftWhere(v as Where)}
              items={[{ value: 'local', label: 'This computer' }, { value: 'hosted', label: 'Shareable link' }]} />
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs text-fg">
              <Icon name={item.where === 'local' ? 'Laptop' : 'Link'} size={13} className="text-fg-subtle" />
              {item.where === 'local' ? 'On this computer, served by the Devvy engine' : `Shareable link on ${SERVERS.mockApiName}`}
              <Button className="ml-auto" onClick={() => setAsking('move')} disabled={busy || (other === 'local' && !localAvailable)}>
                <Icon name="ArrowRightLeft" size={13} />{other === 'local' ? 'Move to this computer' : 'Move to a shareable link'}
              </Button>
            </div>
          )}
          {asking === 'move' && (
            <ConfirmRow text={other === 'hosted'
              ? 'Publish it as a shareable link and delete it from this computer? Anyone with the link can call it until it expires (7 days), and its address changes.'
              : 'Make it a mock on this computer and delete the shareable link? Its address changes.'}
              confirmLabel="Move" busy={busy} onCancel={() => setAsking('')} onConfirm={() => { setAsking(''); actions.moveTo(other); }} />
          )}
          {item.where === 'local' && <div className="text-2xs text-fg-subtle">Only this computer can call it, at the engine&apos;s address and port{item.base ? ` (${new URL(item.base).port || 'default port'})` : ''}. The port can change when the app restarts; this screen always shows the current address. A port of its own for each mock is planned.</div>}
          {item.where === 'hosted' && <div className="text-2xs text-fg-subtle">Anyone with the link can call it, from anywhere. Limits: {lim.routes} routes, {lim.responses} responses per route, 64 KB per body, {lim.delay / 1000} s delay, 120 calls a minute.</div>}
        </section>

        {item.base && (
          <section className="flex flex-col gap-1">
            <div className="eyebrow">Address</div>
            <div className="flex items-center gap-1.5 rounded-md border border-accent/25 bg-accent/[0.06] p-2">
              <code className="min-w-0 flex-1 break-all font-mono text-xs text-fg">{item.base}{s.base_path}</code>
              <IconButton label="Copy address" icon="Copy" onClick={() => copyText(item.base + s.base_path)} />
              {first && sample && <IconButton label="Copy a curl command for the first route" icon="Terminal" onClick={() => copyText(curlFor(sample, first.method))} />}
            </div>
            {sample && <div className="text-2xs text-fg-subtle">For example <span className="break-all font-mono">{sample}</span></div>}
          </section>
        )}

        {item.kind !== 'draft' && (
          <section className="flex flex-wrap items-end gap-4">
            {item.kind === 'local' && <label className="flex h-7 items-center gap-2 text-xs text-fg-muted"><Switch checked={item.enabled} onChange={actions.setEnabled} />Turned on</label>}
            <Field label={item.kind === 'hosted' ? 'Expires' : 'Expires (optional)'} className="w-60">
              <Select value="keep" onChange={(v) => v !== 'keep' && actions.setExpiry(v === 'never' ? '' : v)} choices={expiryChoices} />
            </Field>
          </section>
        )}

        <section className="grid gap-3 sm:grid-cols-2">
          <Field label="Base path" hint={be || 'Put before every route, for example /api/v1. Empty for none.'}>
            <TextInput value={s.base_path} onChange={(e) => set({ base_path: e.target.value })} placeholder="/api/v1" aria-label="Base path" className={cn('font-mono', be && '!border-warn/60')} />
          </Field>
          <Field label="Delay for every answer (ms)" hint={`Added to each response's own delay; up to ${lim.delay} ms in all.`}>
            <TextInput value={String(s.delay_ms)} inputMode="numeric" aria-label="Delay for every answer" onChange={(e) => set({ delay_ms: Math.min(Number(e.target.value.replace(/\D/g, '').slice(0, 5)) || 0, 99_999) })} />
          </Field>
        </section>
        <section>
          <label className="flex items-center gap-2 text-xs text-fg">
            <Switch checked={item.where === 'hosted' ? true : s.cors} onChange={(v) => set({ cors: v })} />CORS: let web pages call it
          </label>
          <div className="mt-1 text-2xs text-fg-subtle">{item.where === 'hosted' ? 'A shareable mock always answers web pages from any site.'
            : s.cors ? 'Answers preflight requests and adds Access-Control-Allow-Origin: * to every answer, so a front end on any address can call it.'
              : 'Off: no CORS headers, and OPTIONS requests go to your routes. Programs and scripts still work; web pages (and Try it here) cannot read the answers.'}</div>
        </section>

        {top.length > 0 && <Note tone="warn"><ul className="list-disc pl-4">{top.map((p) => <li key={p.text}>{p.text}</li>)}</ul></Note>}

        <section className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <Button onClick={actions.exportJson}><Icon name="Download" size={13} />Export as JSON</Button>
          <Button variant="danger" className="ml-auto" onClick={() => setAsking('delete')} disabled={busy}><Icon name="Trash2" size={13} />Delete mock</Button>
        </section>
        {asking === 'delete' && (
          <ConfirmRow text={`Delete "${doc.name}"?${item.kind === 'draft' ? '' : ' Its address stops working.'}`} confirmLabel="Delete" busy={busy}
            onCancel={() => setAsking('')} onConfirm={() => { setAsking(''); actions.remove(); }} />
        )}
      </div>
    </div>
  );
}

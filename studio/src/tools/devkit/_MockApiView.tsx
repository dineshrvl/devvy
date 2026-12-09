import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { useStore } from '~/state/store';
import { HOSTED } from '~/platform/hosted';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, Switch, TextInput, inputCls } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyText } from '~/lib/util';
import { engineDownHint } from '~/platform/host';
import { ReportButton } from '~/components/ReportButton';
import { screenStart, useScreenState } from '~/state/screenState';
import {
  CONTENT_KINDS, DEFAULT_HOSTED_EXPIRY, EXAMPLE, HOSTED_EXPIRY, LIMITS, METHODS,
  bodyWarning, curlFor, draftProblems, exampleUrl, expiryFromChoice, findEndpoint, headersToText, hosted, isPast, loadHosted, local,
  newEndpoint, pathError, saveHosted, takePendingEndpoint, textToHeaders, timeLeft,
  type ContentKind, type HostedMock, type LocalMock, type MockDraft, type MockEndpoint, type MockMethod, type Where,
} from './_mockApi';

interface Editing {
  /** 'local:<id>' or 'hosted:<id>' for a saved mock, null for a new one. */
  key: string | null;
  where: Where;
  draft: MockDraft;
  enabled: boolean;
  /** An expiry choice in minutes, '' for never (local only), or 'keep'. */
  expiry: string;
}

const METHOD_TONE: Record<string, string> = { GET: 'text-accent', POST: 'text-warn', PUT: 'text-info', PATCH: 'text-info', DELETE: 'text-danger' };
const areaCls = cn(inputCls, 'h-auto min-h-[88px] py-1.5 font-mono leading-relaxed scroll-thin');
const blank = (where: Where): Editing => ({ key: null, where, draft: { name: 'My mock', endpoints: [newEndpoint()] }, enabled: true, expiry: where === 'hosted' ? DEFAULT_HOSTED_EXPIRY : '' });

const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/**
 * The mock a tab opened from a saved item (or a copy of a tab) starts editing: the saved definition, as a
 * new mock (Create or Publish makes it run). Undefined when there is none.
 */
function editFromSaved(raw: Record<string, unknown> | undefined, localAvailable: boolean): Editing | undefined {
  const m = raw?.mock as Record<string, unknown> | undefined;
  if (!m || typeof m !== 'object' || !Array.isArray(m.endpoints)) return undefined;
  const where: Where = m.where === 'hosted' || !localAvailable ? 'hosted' : 'local';
  const endpoints = m.endpoints.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object').map((e) => {
    const d = newEndpoint();
    const headers = e.headers && typeof e.headers === 'object' && !Array.isArray(e.headers)
      ? Object.fromEntries(Object.entries(e.headers as Record<string, unknown>).filter(([, v]) => typeof v === 'string')) as Record<string, string> : {};
    return {
      method: (METHODS as readonly string[]).includes(e.method as string) ? e.method as MockMethod : d.method,
      path: str(e.path, d.path), status: num(e.status, d.status),
      content_type: CONTENT_KINDS.some((k) => k.value === e.content_type) ? e.content_type as ContentKind : d.content_type,
      headers, body: str(e.body, ''), delay_ms: num(e.delay_ms, 0), note: str(e.note, ''),
    };
  });
  return { key: null, where, draft: { name: str(m.name, 'My mock'), endpoints }, enabled: m.enabled !== false, expiry: where === 'hosted' ? DEFAULT_HOSTED_EXPIRY : '' };
}

function Field({ label, children, className, hint }: { label: string; children: React.ReactNode; className?: string; hint?: React.ReactNode }) {
  return <label className={cn('block min-w-0', className)}><div className="mb-1 text-xs text-fg-muted">{label}</div>{children}{hint && <div className="mt-1 text-2xs text-fg-subtle">{hint}</div>}</label>;
}
function Note({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'danger'; children: React.ReactNode }) {
  const tones = { info: 'border-info/25 bg-info/[0.06] text-fg-muted', warn: 'border-warn/30 bg-warn/[0.07] text-fg-muted', danger: 'border-danger/30 bg-danger/[0.07] text-danger' };
  return <div className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-xs', tones[tone])}><Icon name={tone === 'info' ? 'Info' : 'TriangleAlert'} size={13} className="mt-px shrink-0" /><div className="min-w-0">{children}</div></div>;
}

function EndpointCard({ ep, index, open, where, onToggle, onChange, onRemove, onDuplicate }: {
  ep: MockEndpoint; index: number; open: boolean; where: Where; onToggle: () => void; onChange: (patch: Partial<MockEndpoint>) => void; onRemove: () => void; onDuplicate: () => void;
}) {
  const [headersText, setHeadersText] = useState(() => headersToText(ep.headers));
  useEffect(() => { setHeadersText(headersToText(ep.headers)); }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  const warn = bodyWarning(ep);
  return (
    <div className="rounded-lg border border-line bg-panel" data-testid="mock-endpoint">
      <div className="flex flex-wrap items-center gap-1.5 p-1.5">
        <IconButton label={open ? 'Close endpoint' : 'Open endpoint'} icon={open ? 'ChevronDown' : 'ChevronRight'} onClick={onToggle} />
        <Select value={ep.method} onChange={(v) => onChange({ method: v as MockMethod })} choices={METHODS.map((m) => ({ value: m, label: m }))} className={cn('w-24 font-mono font-semibold', METHOD_TONE[ep.method])} />
        <TextInput value={ep.path} onChange={(e) => onChange({ path: e.target.value })} placeholder="/users/:id" aria-label="Path" className="min-w-[140px] flex-1 font-mono" />
        <TextInput value={String(ep.status)} onChange={(e) => onChange({ status: Number(e.target.value.replace(/\D/g, '').slice(0, 3)) || 0 })} aria-label="Status" className="w-16 font-mono" inputMode="numeric" />
        <Select value={ep.content_type} onChange={(v) => onChange({ content_type: v as ContentKind })} choices={CONTENT_KINDS.map((c) => ({ ...c }))} className="w-28" />
        <IconButton label="Duplicate endpoint" icon="Copy" onClick={onDuplicate} />
        <IconButton label="Remove endpoint" icon="Trash2" onClick={onRemove} />
      </div>
      {open && (
        <div className="space-y-2 border-t border-line p-2.5">
          <Field label="Body" hint={warn || 'Templates such as {{params.id}}, {{query.page}} or {{body.name}} are filled in from the request.'}>
            <textarea value={ep.body} onChange={(e) => onChange({ body: e.target.value })} spellCheck={false} rows={Math.min(16, Math.max(4, ep.body.split('\n').length + 1))}
              className={cn(areaCls, warn && '!border-warn/60')} aria-label="Body" />
          </Field>
          <div className="grid gap-2 md:grid-cols-[1fr_160px]">
            <Field label="Headers" hint={where === 'hosted' ? 'One "Name: value" per line. Cookies and redirects are not allowed on a shareable mock.' : 'One "Name: value" per line.'}>
              <textarea value={headersText} spellCheck={false} rows={3} className={areaCls} aria-label="Headers" placeholder="X-Total-Count: 2"
                onChange={(e) => { setHeadersText(e.target.value); onChange({ headers: textToHeaders(e.target.value) }); }} />
            </Field>
            <div className="space-y-2">
              <Field label="Delay (ms)" hint={`Up to ${LIMITS[where].delay} ms.`}>
                <TextInput value={String(ep.delay_ms)} inputMode="numeric" aria-label="Delay in milliseconds"
                  onChange={(e) => onChange({ delay_ms: Number(e.target.value.replace(/\D/g, '').slice(0, 5)) || 0 })} />
              </Field>
              <Field label="Note"><TextInput value={ep.note} maxLength={200} onChange={(e) => onChange({ note: e.target.value })} placeholder="What this is for" /></Field>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TryIt({ base, endpoints }: { base: string; endpoints: MockEndpoint[] }) {
  const [method, setMethod] = useState('GET');
  const [path, setPath] = useState(() => (endpoints[0] ? exampleUrl('', endpoints[0]) : '/'));
  const [body, setBody] = useState('{"name": "Ann"}');
  const [out, setOut] = useState<{ status: number; text: string; ms: number } | { error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const p = '/' + path.replace(/^\/+/, '');
  const hit = findEndpoint(endpoints, method, p.split('?')[0]);
  const send = async () => {
    setBusy(true); setOut(null);
    const t0 = performance.now();
    try {
      const withBody = !['GET', 'HEAD'].includes(method);
      const r = await fetch(base + p, { method, headers: withBody ? { 'Content-Type': 'application/json' } : undefined, body: withBody ? body : undefined });
      const text = await r.text();
      setOut({ status: r.status, text: text.slice(0, 20_000), ms: Math.round(performance.now() - t0) });
    } catch (e) {
      setOut({ error: `The mock did not answer: ${(e as Error).message}` });
    } finally { setBusy(false); }
  };
  return (
    <div className="rounded-lg border border-line p-3" data-testid="mock-try">
      <div className="eyebrow mb-2">Try it</div>
      <div className="flex gap-1.5">
        <Select value={method} onChange={setMethod} choices={METHODS.filter((m) => m !== 'ANY').map((m) => ({ value: m, label: m }))} className="w-24 font-mono" />
        <TextInput value={path} onChange={(e) => setPath(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} className="font-mono" aria-label="Path to try" />
        <Button variant="primary" onClick={send} disabled={busy}><Icon name="Send" size={13} />Send</Button>
      </div>
      {!['GET', 'HEAD'].includes(method) && <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} spellCheck={false} className={cn(areaCls, 'mt-1.5 min-h-0')} aria-label="Request body" />}
      <div className="mt-1.5 text-2xs text-fg-subtle">
        {hit.index >= 0 ? <>Endpoint {hit.index + 1} answers{Object.keys(hit.params).length ? <> with {Object.entries(hit.params).map(([k, v]) => `${k} = ${v}`).join(', ')}</> : null}. Saved changes only.</>
          : hit.allowed.length ? <>This path only answers {hit.allowed.join(', ')} (405 otherwise).</> : <>No endpoint matches this path (404).</>}
      </div>
      {out && ('error' in out ? <div className="mt-2 text-xs text-danger">{out.error}</div> : (
        <div className="mt-2">
          <div className="mb-1 flex items-center gap-2 text-xs"><Badge tone={out.status < 400 ? 'accent' : 'warn'}>{out.status}</Badge><span className="text-fg-subtle">{out.ms} ms</span></div>
          <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-md bg-raised p-2 font-mono text-2xs text-fg scroll-thin">{out.text || '(empty body)'}</pre>
        </div>
      ))}
    </div>
  );
}

export default function MockApiView({ tabId }: ToolViewProps) {
  const backendUp = useStore((st) => st.backendUp);
  const localAvailable = !HOSTED && backendUp !== false;
  const [locals, setLocals] = useState<LocalMock[]>([]);
  const [localError, setLocalError] = useState('');
  const [shared, setShared] = useState<HostedMock[]>(() => loadHosted());
  const [edit, setEdit] = useState<Editing | null>(() => editFromSaved(screenStart(tabId), localAvailable) ?? null);
  const [open, setOpen] = useState<number>(() => (edit ? -1 : 0));
  // What a tab saves to a collection: the mock being edited (its definition; where it runs is set again on Create).
  useScreenState(tabId, edit ? { mock: { name: edit.draft.name, where: edit.where, enabled: edit.enabled, endpoints: edit.draft.endpoints } } : {});
  const [busy, setBusy] = useState(false);
  // Asked in the page: VS Code webviews block window.confirm (it returns false and shows nothing).
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  const refreshLocal = useCallback(async () => {
    if (!localAvailable) { setLocals([]); return; }
    try { setLocals(await local.list()); setLocalError(''); } catch (e) { setLocalError((e as Error).message); }
  }, [localAvailable]);
  useEffect(() => { void refreshLocal(); }, [refreshLocal]);

  // A response handed over from the API client ("Mock" button): start a new mock with it.
  useEffect(() => {
    const ep = takePendingEndpoint();
    if (ep) { setEdit({ ...blank(localAvailable ? 'local' : 'hosted'), draft: { name: 'Mock from a response', endpoints: [ep] } }); setOpen(0); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const updateShared = (list: HostedMock[]) => { setShared(list); saveHosted(list); };
  const liveShared = shared.filter((m) => !isPast(m.expires_at, now));
  useEffect(() => { if (liveShared.length !== shared.length) updateShared(liveShared); }, [now]); // eslint-disable-line react-hooks/exhaustive-deps

  const savedLocal = edit?.key?.startsWith('local:') ? locals.find((m) => `local:${m.id}` === edit.key) : undefined;
  const savedShared = edit?.key?.startsWith('hosted:') ? shared.find((m) => `hosted:${m.id}` === edit.key) : undefined;
  const base = savedLocal ? local.base(savedLocal) : savedShared ? savedShared.url : '';
  // The endpoint the address example and the curl command use: the first one with a path that can be called.
  const sampleEp = edit?.draft.endpoints.find((ep) => !pathError(ep.path));
  const problems = useMemo(() => (edit ? draftProblems(edit.draft, edit.where) : []), [edit]);

  const select = (key: string) => {
    setError(''); setMsg(''); setOpen(-1); setAsking(false);
    if (key.startsWith('local:')) {
      const m = locals.find((x) => `local:${x.id}` === key);
      if (m) setEdit({ key, where: 'local', draft: { name: m.name, endpoints: m.endpoints }, enabled: m.enabled, expiry: 'keep' });
    } else {
      const m = shared.find((x) => `hosted:${x.id}` === key);
      if (!m) return;
      setEdit({ key, where: 'hosted', draft: { name: m.name, endpoints: m.endpoints }, enabled: true, expiry: 'keep' });
      // Check it is still there (it may have expired or been deleted elsewhere).
      hosted.get(m).then((fresh) => {
        const next = { ...m, ...fresh };
        updateShared(loadHosted().map((x) => (x.id === m.id ? next : x)));
      }).catch((e: Error & { status?: number }) => {
        if (e.status === 404) { updateShared(loadHosted().filter((x) => x.id !== m.id)); setEdit(null); setError('That shareable mock no longer exists. It has expired or was deleted.'); }
      });
    }
  };

  const patchDraft = (patch: Partial<MockDraft>) => setEdit((e) => (e ? { ...e, draft: { ...e.draft, ...patch } } : e));
  const patchEp = (i: number, patch: Partial<MockEndpoint>) => setEdit((e) => (e ? { ...e, draft: { ...e.draft, endpoints: e.draft.endpoints.map((x, j) => (j === i ? { ...x, ...patch } : x)) } } : e));

  const save = async () => {
    if (!edit || problems.length) return;
    setBusy(true); setError(''); setMsg('');
    try {
      if (edit.where === 'local') {
        const exp = edit.expiry === 'keep' ? savedLocal?.expires_at ?? null : expiryFromChoice(edit.expiry);
        const m = savedLocal ? await local.update(savedLocal.id, edit.draft, edit.enabled, exp) : await local.create(edit.draft, edit.enabled, exp);
        await refreshLocal();
        setEdit({ ...edit, key: `local:${m.id}`, expiry: 'keep' });
        setMsg(savedLocal ? 'Saved.' : 'Created. Copy the address below.');
      } else if (savedShared) {
        const m = await hosted.update(savedShared, edit.draft, edit.expiry === 'keep' ? '' : edit.expiry);
        updateShared(shared.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
        setEdit({ ...edit, expiry: 'keep' });
        setMsg('Saved. The link stays the same.');
      } else {
        const m = await hosted.create(edit.draft, edit.expiry || DEFAULT_HOSTED_EXPIRY);
        updateShared([...shared, m]);
        setEdit({ ...edit, key: `hosted:${m.id}`, expiry: 'keep' });
        setMsg('Published. Anyone with the link can call it until it expires.');
      }
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!edit?.key) return;
    setAsking(false); setBusy(true); setError('');
    try {
      if (savedLocal) { await local.remove(savedLocal.id); await refreshLocal(); }
      if (savedShared) {
        try { await hosted.remove(savedShared); } catch (e) { if ((e as { status?: number }).status !== 404) throw e; }
        updateShared(shared.filter((x) => x.id !== savedShared.id));
      }
      setEdit(null); setMsg('');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const items = [
    ...locals.map((m) => ({ key: `local:${m.id}`, name: m.name, where: 'local' as const, n: m.endpoints.length, state: !m.enabled ? 'Off' : m.expired ? 'Expired' : timeLeft(m.expires_at, now) })),
    ...liveShared.map((m) => ({ key: `hosted:${m.id}`, name: m.name, where: 'hosted' as const, n: m.endpoints.length, state: timeLeft(m.expires_at, now) })),
  ];
  const currentExpiry = savedLocal ? savedLocal.expires_at : savedShared ? savedShared.expires_at : null;
  const expiryChoices = !edit ? [] : [
    ...(edit.key ? [{ value: 'keep', label: `Keep (${timeLeft(currentExpiry, now).toLowerCase()})` }] : []),
    ...(edit.where === 'local' ? [{ value: 'never', label: 'Never' }] : []),
    ...HOSTED_EXPIRY.map((c) => ({ value: c.value, label: edit.key ? `${c.label} from now` : c.label })),
  ];

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      <div className="flex min-h-0 w-full shrink-0 flex-col border-b border-line lg:w-[290px] lg:border-b-0 lg:border-r">
        <PaneHead title="Mocks" right={<Button variant="ghost" onClick={() => { setEdit(blank(localAvailable ? 'local' : 'hosted')); setOpen(0); setError(''); setMsg(''); }}><Icon name="Plus" size={13} />New mock</Button>} />
        <div className="min-h-0 flex-1 overflow-auto p-1.5 scroll-thin">
          {items.length === 0 ? <Empty icon="ServerCog" title="No mocks yet" hint="Choose New mock to make a fake API." /> : items.map((it) => (
            <button key={it.key} type="button" onClick={() => select(it.key)} data-testid="mock-item"
              className={cn('mb-0.5 flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-hover', edit?.key === it.key && 'bg-accent/10')}>
              <span className="flex w-full items-center gap-1.5 text-xs text-fg"><Icon name={it.where === 'local' ? 'Laptop' : 'Link'} size={12} className="shrink-0 text-fg-subtle" /><span className="truncate">{it.name}</span></span>
              <span className="text-2xs text-fg-subtle">{it.where === 'local' ? 'This computer' : 'Shareable'} · {it.n} endpoint{it.n === 1 ? '' : 's'} · {it.state}</span>
            </button>
          ))}
          {localError && <div className="m-1.5 text-2xs text-danger">Mocks on this computer could not be listed: {localError}</div>}
        </div>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PaneHead title={edit ? (edit.key ? 'Edit mock' : 'New mock') : 'Mock API'}>
          {edit?.key && <Badge tone={edit.where === 'local' ? 'info' : 'accent'}>{edit.where === 'local' ? 'This computer' : 'Shareable'}</Badge>}
        </PaneHead>
        <div className="min-h-0 flex-1 overflow-auto p-3 scroll-thin">
          {!edit ? (
            <Empty icon="ServerCog" title="Make a fake API to build or test against" hint="Pick a mock on the left, or start a new one.">
              <div className="flex gap-1.5">
                <Button variant="primary" onClick={() => { setEdit(blank(localAvailable ? 'local' : 'hosted')); setOpen(0); }}><Icon name="Plus" size={13} />New mock</Button>
                <Button onClick={() => { setEdit({ ...blank(localAvailable ? 'local' : 'hosted'), draft: structuredClone(EXAMPLE) }); setOpen(-1); }}>Start from an example</Button>
              </div>
            </Empty>
          ) : (
            <div className="mx-auto flex max-w-4xl flex-col gap-3">
              <div className="grid gap-3 md:grid-cols-[1fr_auto]">
                <Field label="Name"><TextInput value={edit.draft.name} maxLength={120} onChange={(e) => patchDraft({ name: e.target.value })} /></Field>
                <Field label="Where it runs">
                  {edit.key ? <div className="flex h-7 items-center text-xs text-fg">{edit.where === 'local' ? 'On this computer' : 'Shareable link'}</div> : (
                    <Segmented value={edit.where} onChange={(v) => setEdit({ ...edit, where: v, expiry: v === 'hosted' ? DEFAULT_HOSTED_EXPIRY : '' })}
                      items={[{ value: 'local', label: 'On this computer' }, { value: 'hosted', label: 'Shareable link' }]} />
                  )}
                </Field>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <Field label={edit.where === 'hosted' ? 'Expires after' : 'Expires (optional)'} className="w-56">
                  <Select value={edit.expiry || 'never'} onChange={(v) => setEdit({ ...edit, expiry: v === 'never' ? '' : v })} choices={expiryChoices} />
                </Field>
                {edit.where === 'local' && (
                  <label className="flex h-7 items-center gap-2 text-xs text-fg-muted"><Switch checked={edit.enabled} onChange={(v) => setEdit({ ...edit, enabled: v })} />Turned on</label>
                )}
                <div className="ml-auto flex gap-1.5">
                  {edit.key && !asking && <Button variant="danger" onClick={() => setAsking(true)} disabled={busy}><Icon name="Trash2" size={13} />Delete</Button>}
                  <Button variant="primary" onClick={save} disabled={busy || problems.length > 0 || (edit.where === 'local' && !localAvailable)} data-testid="mock-save">
                    <Icon name={edit.key ? 'Save' : edit.where === 'hosted' ? 'Link' : 'Plus'} size={13} />{edit.key ? 'Save' : edit.where === 'hosted' ? 'Publish' : 'Create'}
                  </Button>
                </div>
              </div>

              {asking && edit.key && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-danger/30 bg-danger/[0.07] px-3 py-2 text-xs" role="alertdialog" aria-label="Delete this mock">
                  <span className="min-w-0 flex-1 text-fg">Delete "{edit.draft.name}"? Its address stops working.</span>
                  <Button variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
                  <Button variant="danger" onClick={remove} disabled={busy}><Icon name="Trash2" size={13} />Delete mock</Button>
                </div>
              )}
              {edit.where === 'local' && HOSTED && <Note tone="warn">Mocks on this computer need the Devvy desktop app or the VS Code extension. On the web, use a shareable link.</Note>}
              {edit.where === 'local' && !HOSTED && backendUp === false && <Note tone="warn">Mocks on this computer are served by the Devvy engine. {engineDownHint()} Or use a shareable link.
                <div className="mt-1"><ReportButton error={`The Devvy engine is not running. ${engineDownHint()}`} /></div></Note>}
              {edit.where === 'hosted' && !edit.key && <Note>The mock runs on api.thedevvy.com and anyone with the link can call it until it expires. Do not put real customer data, passwords or keys in it. Free, no account: up to {LIMITS.hosted.endpoints} endpoints and 64 KB per body.</Note>}
              {error && <Note tone="danger">{error}</Note>}
              {msg && <div className="flex items-center gap-1.5 text-xs text-accent"><Icon name="CircleCheck" size={13} />{msg}</div>}

              {base && (
                <div className="rounded-lg border border-accent/25 bg-accent/[0.06] p-3">
                  <div className="eyebrow mb-1">Address</div>
                  <div className="flex items-center gap-1.5">
                    <code className="min-w-0 flex-1 break-all font-mono text-xs text-fg" data-testid="mock-base">{base}</code>
                    <IconButton label="Copy address" icon="Copy" onClick={() => copyText(base)} />
                    {sampleEp && <IconButton label="Copy a curl command for the first endpoint" icon="Terminal" onClick={() => copyText(curlFor(exampleUrl(base, sampleEp), sampleEp))} />}
                  </div>
                  <div className="mt-1 text-2xs text-fg-subtle">
                    Add an endpoint path, for example{' '}
                    <span className="font-mono">{sampleEp ? exampleUrl(base, sampleEp) : `${base}/hello`}</span>.
                    {edit.where === 'local' ? ' Only this computer can reach it; the port can change when the app restarts.' : ` ${timeLeft(savedShared?.expires_at ?? null, now)}.`}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                <div className="eyebrow">Endpoints ({edit.draft.endpoints.length}/{LIMITS[edit.where].endpoints})</div>
                <Button variant="ghost" className="ml-auto" disabled={edit.draft.endpoints.length >= LIMITS[edit.where].endpoints}
                  onClick={() => { patchDraft({ endpoints: [...edit.draft.endpoints, newEndpoint({ path: '/new' })] }); setOpen(edit.draft.endpoints.length); }}>
                  <Icon name="Plus" size={13} />Add endpoint
                </Button>
              </div>
              {edit.draft.endpoints.length === 0 && <div className="text-xs text-fg-subtle">No endpoints: every call answers 404.</div>}
              {edit.draft.endpoints.map((ep, i) => (
                <EndpointCard key={i} ep={ep} index={i} open={open === i} where={edit.where} onToggle={() => setOpen(open === i ? -1 : i)} onChange={(p) => patchEp(i, p)}
                  onDuplicate={() => { const list = [...edit.draft.endpoints]; list.splice(i + 1, 0, { ...ep, headers: { ...ep.headers } }); patchDraft({ endpoints: list }); setOpen(i + 1); }}
                  onRemove={() => { patchDraft({ endpoints: edit.draft.endpoints.filter((_, j) => j !== i) }); setOpen(-1); }} />
              ))}
              {problems.length > 0 && (
                <Note tone="warn"><div className="font-medium text-fg">Fix these to save</div><ul className="mt-0.5 list-disc pl-4">{problems.slice(0, 8).map((p) => <li key={p}>{p}</li>)}</ul></Note>
              )}
              <p className="text-2xs text-fg-subtle">
                Paths: /users is fixed, /users/:id matches any value there, and * at the end matches the rest. Templates in bodies and headers: {'{{params.id}} {{query.page}} {{headers.x-user}} {{body.name}} {{now}} {{uuid}}'}.
              </p>
              {base && <TryIt base={base} endpoints={edit.draft.endpoints} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

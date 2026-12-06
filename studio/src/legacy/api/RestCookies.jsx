import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge, BackendOffline, Button, Empty, Field, Icon, IconButton, NotConnected, Note, Segmented, Select, Switch, TextInput, cn, copyText } from '@/kit';
import { ConfirmDialog } from '@/lib/docfile';
import {
  CookieJarUnavailable, cookieApi, cookieHeaderPreview, cookieKey, emptyCookie, expiryLabel, filterCookies, fromLocalInput, groupByDomain,
  isExpired, normaliseDomain, toLocalInput, validateCookie,
} from './rest-cookies';

const SAME_SITE = [{ value: 'unset', label: 'Not set' }, { value: 'Lax', label: 'Lax' }, { value: 'Strict', label: 'Strict' }, { value: 'None', label: 'None' }];
const inAnHour = () => toLocalInput(new Date(Date.now() + 3600_000).toISOString());

function Check({ label, hint, checked, onChange }) {
  return (
    <label className="flex items-center gap-2 text-xs text-fg" title={hint}>
      <Switch checked={checked} onChange={onChange} />
      <span>{label}</span>
    </label>
  );
}

/** The add / edit form. `initial` is the cookie being edited, or null for a new one. */
function CookieForm({ initial, suggestDomain, busy, onSave, onCancel }) {
  const [c, setC] = useState(() => initial ?? emptyCookie(suggestDomain));
  const [kind, setKind] = useState(initial?.expires ? 'date' : 'session');
  const [when, setWhen] = useState(() => (initial?.expires ? toLocalInput(initial.expires) : inAnHour()));
  const [tried, setTried] = useState(false);
  const patch = (p) => setC((prev) => ({ ...prev, ...p }));

  const expires = kind === 'session' ? null : fromLocalInput(when);
  const candidate = { ...c, expires };
  const errors = validateCookie(candidate);
  if (kind === 'date' && !expires) errors.expires = 'Choose a date and time, or make it a session cookie.';
  const show = (f) => (tried ? errors[f] : undefined);
  const submit = (e) => {
    e?.preventDefault?.();
    setTried(true);
    if (Object.keys(errors).length) return;
    onSave({ ...candidate, name: c.name.trim(), domain: normaliseDomain(c.domain), path: c.path.trim() || '/' });
  };
  const Err = ({ f }) => (show(f) ? <span role="alert" className="text-2xs text-danger">{show(f)}</span> : null);

  return (
    <form onSubmit={submit} data-testid="cookie-form" className="shrink-0 space-y-2.5 border-b border-line bg-raised/40 p-3">
      <div className="text-xs font-medium text-fg">{initial ? `Edit ${initial.name}` : 'Add a cookie'}</div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Field label="Name"><TextInput aria-label="Name" autoFocus value={c.name} onChange={(e) => patch({ name: e.target.value })} className="font-mono" placeholder="session_id" /><Err f="name" /></Field>
        <Field label="Domain" hint="The host the cookie belongs to, without a port."><TextInput aria-label="Domain" value={c.domain} onChange={(e) => patch({ domain: e.target.value })} className="font-mono" placeholder="api.example.com" /><Err f="domain" /></Field>
      </div>
      <Field label="Value"><TextInput aria-label="Value" value={c.value} onChange={(e) => patch({ value: e.target.value })} className="font-mono" autoComplete="off" /><Err f="value" /></Field>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Field label="Path"><TextInput aria-label="Path" value={c.path} onChange={(e) => patch({ path: e.target.value })} className="font-mono" placeholder="/" /><Err f="path" /></Field>
        <Field label="SameSite" hint="Stored and shown. Requests from this tool are not limited by it.">
          <Select value={c.sameSite || 'unset'} onChange={(v) => patch({ sameSite: v === 'unset' ? '' : v })} choices={SAME_SITE} />
        </Field>
      </div>
      <Field label="Expires">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={kind} onChange={setKind} items={[{ value: 'session', label: 'Session' }, { value: 'date', label: 'At a date and time' }]} />
          {kind === 'date' && <TextInput aria-label="Expires at" type="datetime-local" step="1" value={when} onChange={(e) => setWhen(e.target.value)} className="w-56" />}
        </div>
        <span className="text-2xs text-fg-subtle">{kind === 'session' ? 'A session cookie stays until it is deleted or the backend restarts.' : 'In your local time.'}</span>
        <Err f="expires" />
      </Field>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Check label="Secure" hint="Only sent over https (and to localhost)." checked={c.secure} onChange={(v) => patch({ secure: v })} />
        <Check label="HttpOnly" hint="Kept as a flag. Page scripts cannot read such a cookie in a browser." checked={c.httpOnly} onChange={(v) => patch({ httpOnly: v })} />
        <Check label="Include subdomains" hint="Off: sent to this exact host only. On: sent to its subdomains too, as a Domain attribute does." checked={!c.hostOnly} onChange={(v) => patch({ hostOnly: !v })} />
      </div>
      <Err f="secure" />
      <div className="flex items-center gap-2 pt-0.5">
        <Button variant="primary" type="submit" disabled={busy}>{initial ? 'Save changes' : 'Add cookie'}</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function Row({ c, onEdit, onDelete }) {
  const [shown, setShown] = useState(false);
  const expired = isExpired(c);
  return (
    <div data-testid="cookie-row" className={cn('group flex min-h-8 items-center gap-2 border-b border-line/60 px-3 py-1 text-xs hover:bg-hover', expired && 'opacity-60')}>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={cn('shrink-0 font-mono font-medium text-fg', expired && 'line-through')}>{c.name}</span>
          <span className="truncate font-mono text-fg-muted" title={shown ? c.value : undefined}>{shown ? (c.value || '(empty)') : '•'.repeat(Math.min(12, Math.max(4, c.value.length)))}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-2xs text-fg-subtle">
          <span className="font-mono">{c.path}</span>
          <span aria-hidden="true">/</span>
          <span title={c.expires ? new Date(c.expires).toLocaleString() : 'No expiry: kept until deleted or the backend restarts'}>{expiryLabel(c)}</span>
          {expired && <Badge tone="warn">Expired</Badge>}
          {c.secure && <Badge>Secure</Badge>}
          {c.httpOnly && <Badge>HttpOnly</Badge>}
          {c.sameSite && <Badge>{`SameSite ${c.sameSite}`}</Badge>}
          {!c.hostOnly && <Badge tone="info">Subdomains</Badge>}
        </div>
      </div>
      <div className="flex shrink-0 items-center">
        <IconButton label={shown ? `Hide the value of ${c.name}` : `Show the value of ${c.name}`} icon={shown ? 'EyeOff' : 'Eye'} onClick={() => setShown((s) => !s)} />
        <IconButton label={`Copy the value of ${c.name}`} icon="Copy" onClick={() => copyText(c.value, 'Value copied')} />
        <IconButton label={`Edit ${c.name}`} icon="Pencil" onClick={onEdit} />
        <IconButton label={`Delete ${c.name}`} icon="Trash2" onClick={onDelete} />
      </div>
    </div>
  );
}

/**
 * The cookie jar of one environment: the cookies the REST API Tester stored from responses and
 * sends with matching requests. The jar is held by the Devvy backend in memory; this screen never
 * writes a cookie value to this device's storage.
 *
 * Props: `jar` (the jar id, see jarIdFor), `envName` (shown in the heading; '' for no environment),
 * `onClose` (optional: shows a Close button), `url` (optional: the request URL, to show which
 * cookies would be sent to it).
 */
export default function RestCookies({ jar, envName, onClose, url }) {
  const [cookies, setCookies] = useState([]);
  const [state, setState] = useState('loading'); // loading | ready | offline | old | error
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState(null); // null | { initial: cookie | null }
  const [asking, setAsking] = useState(null); // null | { kind: 'all' } | { kind: 'domain', domain, count }
  const [closed, setClosed] = useState({});
  const alive = useRef(true);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const turn = ++latest.current;
    setBusy(true);
    try {
      const list = await cookieApi.list(jar);
      if (!alive.current || turn !== latest.current) return;
      setCookies(list); setState('ready'); setError('');
    } catch (e) {
      if (!alive.current || turn !== latest.current) return;
      if (e instanceof CookieJarUnavailable) { setCookies([]); setState(e.reason); } else { setState('error'); setError(e?.message ?? String(e)); }
    } finally { if (alive.current && turn === latest.current) setBusy(false); }
  }, [jar]);
  useEffect(() => { alive.current = true; setForm(null); setState('loading'); void load(); return () => { alive.current = false; }; }, [load]);

  /** Run one change, then read the jar again so the list is what the backend holds. */
  const change = async (work, done) => {
    setBusy(true);
    try { const r = await work(); if (done) toast.success(typeof done === 'function' ? done(r) : done); return true; }
    catch (e) {
      if (e instanceof CookieJarUnavailable) setState(e.reason); else toast.error(e?.message ?? String(e));
      return false;
    } finally { if (alive.current) { setBusy(false); void load(); } }
  };
  const save = async (cookie) => {
    const old = form?.initial;
    const moved = old && cookieKey(old) !== cookieKey(cookie) ? { name: old.name, domain: old.domain, path: old.path } : undefined;
    if (await change(() => cookieApi.save(jar, cookie, moved), old ? 'Cookie saved' : 'Cookie added')) setForm(null);
  };
  const plural = (n) => `${n} cookie${n === 1 ? '' : 's'}`;
  const confirm = () => {
    const a = asking; setAsking(null);
    if (!a) return;
    if (a.kind === 'all') void change(() => cookieApi.clear(jar), (n) => `Deleted ${plural(n)}`);
    else void change(() => cookieApi.clearDomain(jar, a.domain), (n) => `Deleted ${plural(n)} of ${a.domain}`);
  };

  const groups = useMemo(() => groupByDomain(filterCookies(cookies, query)), [cookies, query]);
  const expiredCount = useMemo(() => cookies.filter((c) => isExpired(c)).length, [cookies]);
  const preview = useMemo(() => (url ? cookieHeaderPreview(cookies, url) : ''), [cookies, url]);
  const env = envName ? `the "${envName}" environment` : 'requests sent with no environment';
  let urlHost = '';
  try { if (url) urlHost = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `http://${url}`).hostname; } catch { /* not a URL yet */ }

  const head = (
    <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-1">
      <Icon name="Cookie" size={14} className="shrink-0 text-fg-subtle" />
      <div className="text-xs font-medium text-fg">Cookies</div>
      <Badge tone={envName ? 'accent' : 'muted'}>{envName || 'No environment'}</Badge>
      {state === 'ready' && <span className="text-2xs text-fg-subtle" data-testid="cookie-count">{plural(cookies.length)}{expiredCount ? `, ${expiredCount} expired` : ''}</span>}
      <div className="ml-auto flex items-center gap-1">
        {state === 'ready' && (
          <>
            <TextInput aria-label="Search cookies" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, value, domain" className="h-6 w-48" />
            <Button onClick={() => setForm({ initial: null })} disabled={!!form}><Icon name="Plus" size={13} />Add</Button>
            <IconButton label="Delete all cookies" icon="Trash2" disabled={!cookies.length || busy} onClick={() => setAsking({ kind: 'all' })} />
          </>
        )}
        <IconButton label="Refresh" icon="RefreshCw" disabled={busy} onClick={() => void load()} />
        {onClose && <IconButton label="Close" icon="X" onClick={onClose} />}
      </div>
    </div>
  );

  let body;
  if (state === 'loading') body = <div className="p-4 text-xs text-fg-subtle">Reading the cookie jar...</div>;
  else if (state === 'offline') body = <BackendOffline feature="The cookie jar" onRetry={() => void load()} />;
  else if (state === 'old') {
    body = (
      <NotConnected icon="RotateCw" title="Restart the Devvy backend to load the cookie jar" onRetry={() => void load()} retrying={busy}
        steps={['Quit and start the Devvy backend service again.', 'Then choose Try again.']}>
        The backend that is running was started before the cookie jar was added, so it cannot store cookies yet. Requests still go through; cookies are not kept between them.
      </NotConnected>
    );
  } else if (state === 'error') body = <div className="p-3"><Note tone="danger">{error} <button type="button" className="underline" onClick={() => void load()}>Try again</button></Note></div>;
  else {
    body = (
      <>
        {form && <CookieForm key={form.initial ? cookieKey(form.initial) : 'new'} initial={form.initial} suggestDomain={urlHost} busy={busy} onSave={save} onCancel={() => setForm(null)} />}
        {url && cookies.length > 0 && (
          <div className="shrink-0 border-b border-line px-3 py-1.5 text-2xs text-fg-subtle" data-testid="cookie-preview">
            {preview
              ? <>Sent to <span className="font-mono text-fg-muted">{urlHost}</span> with the next request: <span className="font-mono text-fg-muted">{preview.split('; ').map((p) => p.split('=')[0]).join(', ')}</span></>
              : <>No cookie in this jar matches <span className="font-mono text-fg-muted">{urlHost || 'the request URL'}</span>.</>}
          </div>
        )}
        <div className="scroll-thin min-h-0 flex-1 overflow-auto">
          {cookies.length === 0 ? (
            <Empty icon="Cookie" title="No cookies yet" hint={`Cookies that responses set are kept here for ${env} and sent with later requests to the same site.`}>
              {!form && <Button onClick={() => setForm({ initial: null })}><Icon name="Plus" size={13} />Add a cookie</Button>}
            </Empty>
          ) : groups.length === 0 ? (
            <div className="p-4 text-xs text-fg-subtle">No cookie matches "{query.trim()}".</div>
          ) : groups.map((g) => (
            <section key={g.domain} data-testid="cookie-domain">
              <div className="sticky top-0 z-[1] flex h-7 items-center gap-1.5 border-b border-line bg-panel px-2">
                <button type="button" aria-expanded={!closed[g.domain]} className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs" onClick={() => setClosed((s) => ({ ...s, [g.domain]: !s[g.domain] }))}>
                  <Icon name={closed[g.domain] ? 'ChevronRight' : 'ChevronDown'} size={13} className="shrink-0 text-fg-subtle" />
                  <span className="truncate font-mono font-medium text-fg">{g.domain}</span>
                  <span className="shrink-0 text-2xs text-fg-subtle">{g.cookies.length}</span>
                </button>
                <IconButton label={`Delete the cookies of ${g.domain}`} icon="Trash2" size={13} className="h-6 w-6" onClick={() => setAsking({ kind: 'domain', domain: g.domain, count: cookies.filter((c) => c.domain === g.domain).length })} />
              </div>
              {!closed[g.domain] && g.cookies.map((c) => (
                <Row key={cookieKey(c)} c={c} onEdit={() => setForm({ initial: c })}
                  onDelete={() => void change(() => cookieApi.remove(jar, c), `Deleted ${c.name}`)} />
              ))}
            </section>
          ))}
        </div>
        <div className="flex shrink-0 items-start gap-2 border-t border-line px-3 py-1.5 text-2xs text-fg-subtle">
          <Icon name="ShieldCheck" size={12} className="mt-0.5 shrink-0" />
          <span>
            Cookie values are credentials. They are kept in the Devvy backend's memory for {env} only: they are not written to this device's storage,
            not saved to collections or history, and are gone when the backend restarts. Expired cookies are removed the next time a request uses this jar.
          </span>
        </div>
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-panel" data-testid="rest-cookies">
      <ConfirmDialog open={!!asking}
        title={asking?.kind === 'domain' ? `Delete the cookies of ${asking.domain}?` : 'Delete every cookie in this jar?'}
        body={asking?.kind === 'domain'
          ? `${plural(asking.count)} will be deleted. You may be signed out of that site in ${env}.`
          : `${plural(cookies.length)} will be deleted from ${env}. Other environments keep their own cookies.`}
        confirmLabel={asking?.kind === 'domain' ? 'Delete cookies' : 'Delete all'} onCancel={() => setAsking(null)} onConfirm={confirm} />
      {head}
      {body}
    </div>
  );
}

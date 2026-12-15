/** Connections manager: accounts per provider, connect, disconnect, and "use my own client ID". */
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Icon, IconButton, Select, Switch, TextInput } from '~/components/ui';
import { copyText } from '~/lib/util';
import { connectApi } from './client';
import { OUTCOME, syncFileLink } from './fileLinks';
import { ago } from './link';
import { Modal, Note } from './mount';
import { accountLabel, connectAccount, disconnectAccount, useConnect } from './store';
import { PROVIDER_ICON, STATE_LABEL, type ProviderConfigInput, type ProviderInfo, type SyncLink } from './types';
import { askConfirm } from '~/components/ask';
import { LegacySecretsNote } from '~/components/LegacySecretsNote';

const SCOPE_HELP: Record<string, string> = {
  google: 'Per-file access: the app can open only files you pick with it or that it created. It cannot see the rest of your Drive.',
  microsoft: 'Read and write access to your OneDrive files. SharePoint sites are off unless you turn them on below.',
  dropbox: 'Read and write access to the files in your Dropbox (or only the app folder, if the Dropbox app was created that way).',
};

function ConfigForm({ p, onDone }: { p: ProviderInfo; onDone: () => void }) {
  const [v, setV] = useState<ProviderConfigInput>({ client_id: p.source === 'local' ? p.client_id ?? '' : '', scopes: p.scope_mode, sharepoint: p.sharepoint, tenant: p.tenant === 'common' ? '' : p.tenant });
  const [busy, setBusy] = useState(false);
  const field = (key: keyof ProviderConfigInput, label: string, placeholder = '', type = 'text') => (
    <label className="block"><span className="mb-1 block text-2xs text-fg-subtle">{label}</span>
      <TextInput type={type} autoComplete="off" placeholder={placeholder} value={(v[key] as string) ?? ''} onChange={(e) => setV({ ...v, [key]: e.target.value })} /></label>
  );
  const save = async () => {
    setBusy(true);
    try {
      const body: ProviderConfigInput = { client_id: v.client_id.trim(), scopes: v.scopes, sharepoint: v.sharepoint };
      for (const k of ['client_secret', 'api_key', 'app_id', 'tenant'] as const) if (v[k]?.trim()) body[k] = v[k]!.trim();
      await connectApi.setConfig(p.provider, body);
      await useConnect.getState().refresh();
      toast.success('Saved. Accounts connected with another client ID must be connected again.');
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const clear = async () => {
    setBusy(true);
    try { await connectApi.clearConfig(p.provider); await useConnect.getState().refresh(); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-lg border border-line bg-canvas p-3">
      <ol className="list-decimal space-y-1 pl-4 text-xs text-fg-muted">{p.setup.map((s) => <li key={s}>{linkify(s)}</li>)}</ol>
      <div className="flex items-center gap-2 text-xs"><span className="text-fg-subtle">Redirect URI</span>
        <code className="truncate rounded bg-raised px-1.5 py-0.5 font-mono text-2xs">{p.redirect_uri}</code>
        <IconButton label="Copy redirect URI" icon="Copy" onClick={() => void copyText(p.redirect_uri)} /></div>
      <div className="grid grid-cols-2 gap-2">
        {field('client_id', p.provider === 'dropbox' ? 'App key (client ID)' : 'Client ID')}
        {p.secret !== 'none' && field('client_secret', `Client secret${p.secret === 'optional' ? ' (optional)' : ''}${p.has_secret && p.source === 'local' ? ' · saved, leave empty to keep' : ''}`, '', 'password')}
        {p.provider === 'google' && field('api_key', 'API key (for the file picker)', 'optional')}
        {p.provider === 'google' && field('app_id', 'Project number (for the file picker)', 'optional')}
        {p.provider === 'microsoft' && field('tenant', 'Tenant', 'common')}
      </div>
      {p.provider !== 'microsoft' && (
        <label className="flex items-center justify-between gap-3 text-xs"><span>Access
          <span className="block text-2xs text-fg-subtle">{p.provider === 'google'
            ? 'Wider access adds drive.readonly and spreadsheets so the whole Drive can be browsed. Google requires verification of your OAuth app for these, except for test users.'
            : 'Wider access adds sharing.read and sharing.write so public links can be made and shared links opened.'}</span></span>
          <Select className="w-[170px] shrink-0" value={v.scopes ?? 'minimal'} onChange={(x) => setV({ ...v, scopes: x as 'minimal' | 'full' })}
            choices={[{ value: 'minimal', label: 'Least access (default)' }, { value: 'full', label: 'Wider access' }]} /></label>
      )}
      {p.provider === 'microsoft' && (
        <label className="flex items-center justify-between gap-3 text-xs"><span>SharePoint sites
          <span className="block text-2xs text-fg-subtle">Adds the permission Sites.ReadWrite.All, which most organisations require an administrator to approve.</span></span>
          <Switch checked={!!v.sharepoint} onChange={(x) => setV({ ...v, sharepoint: x })} /></label>
      )}
      <p className="text-2xs text-fg-subtle">The client ID is kept in this app's data folder on this device. A client secret is kept encrypted on this device.</p>
      <div className="flex justify-end gap-2">
        {p.source === 'local' && <Button variant="danger" disabled={busy} onClick={() => void clear()}>Remove my client ID</Button>}
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
        <Button variant="primary" disabled={busy || !v.client_id.trim()} onClick={() => void save()}>Save</Button>
      </div>
    </div>
  );
}

function ProviderCard({ p }: { p: ProviderInfo }) {
  const [config, setConfig] = useState(false);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const connect = async () => {
    abort.current = new AbortController();
    setBusy(true);
    try {
      await connectAccount(p.provider, { signal: abort.current.signal });
      toast.success(`${p.name} connected`);
    } catch (e) { if ((e as Error).name !== 'AbortError') toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const disconnect = async (id: string, label: string) => {
    if (!(await askConfirm({ title: `Disconnect ${label}?`, body: 'Files stay where they are. Documents linked to this account stop syncing until it is connected again.', confirmLabel: 'Disconnect', danger: true }))) return;
    try {
      const r = await disconnectAccount(id);
      if (r.revoked) toast.success('Disconnected. The provider has revoked this app\'s access and the saved sign-in was deleted.');
      else toast.message('Disconnected: the saved sign-in was deleted from this device.', { description: r.note, duration: 12000 });
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <section className="rounded-xl border border-line p-3" data-provider={p.provider}>
      <div className="flex items-center gap-2">
        <Icon name={PROVIDER_ICON[p.provider]} size={16} className="text-fg-muted" />
        <h3 className="text-[13px] font-semibold">{p.name}</h3>
        {p.configured ? <Badge tone={p.source === 'local' ? 'info' : 'muted'}>{p.source === 'local' ? 'Your client ID' : 'Built-in client ID'}</Badge> : <Badge tone="warn">Not set up</Badge>}
        <span className="ml-auto flex gap-1.5">
          <Button variant="ghost" onClick={() => setConfig(!config)}><Icon name="KeyRound" size={13} />{p.source === 'local' ? 'Change client ID' : 'Use my own client ID'}</Button>
          {busy ? <Button onClick={() => abort.current?.abort()}>Cancel sign-in</Button>
            : <Button variant="primary" disabled={!p.configured} onClick={() => void connect()}><Icon name="Plus" size={13} />Connect{p.accounts.length ? ' another' : ''}</Button>}
        </span>
      </div>
      <p className="mt-1 text-xs text-fg-subtle">{SCOPE_HELP[p.provider]}</p>
      {!p.configured && !config && (
        <Note tone="warn">
          {p.name} needs an OAuth client ID before anyone can sign in. Set{' '}
          {p.missing.map((m, i) => <span key={m}>{i ? ' and ' : ''}<code className="font-mono">{m}</code></span>)} before
          starting the backend, or press "Use my own client ID" and follow the steps there. Details are in docs/cloud-connections.md.
        </Note>
      )}
      {busy && <Note>Your browser has opened the {p.name} sign-in page. Approve the request there, then come back; this window updates on its own.</Note>}
      {config && <div className="mt-2"><ConfigForm p={p} onDone={() => setConfig(false)} /></div>}
      {p.accounts.length > 0 && (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
          {p.accounts.map((a) => (
            <li key={a.id} className="flex items-center gap-2 px-2.5 py-1.5 text-xs" data-account={a.id}>
              <Icon name="CircleUserRound" size={14} className="text-fg-subtle" />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{accountLabel(a)}</span>
                <span className="block truncate text-2xs text-fg-subtle">{a.name}{a.name ? ' · ' : ''}sign-in kept {a.storage === 'keychain' ? 'in the system keychain'
                  : a.storage === 'encrypted-file' ? 'encrypted on this device' : 'in memory only: connect again after a restart'}</span></span>
              {a.needs_reconnect && <Badge tone="warn">Connect again</Badge>}
              {a.scope_mode === 'full' && <Badge>Wider access</Badge>}
              {a.needs_reconnect && <Button onClick={() => void connect()}>Reconnect</Button>}
              <Button variant="danger" onClick={() => void disconnect(a.id, accountLabel(a))}>Disconnect</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LinkRow({ l }: { l: SyncLink }) {
  const s = useConnect();
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await s.refreshLinks(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <li className="flex items-center gap-2 px-2.5 py-1.5 text-xs" data-link={l.id}>
      <Icon name={l.mode === 'gsheet' ? 'Sheet' : 'File'} size={14} className="text-fg-subtle" />
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{l.local.name} <span className="font-normal text-fg-subtle">↔ {l.remote_name}</span></span>
        <span className="block truncate text-2xs text-fg-subtle">{l.local.kind === 'file' ? l.local.path : 'Open in the app'} · last synced {ago(l.last_synced)}{l.auto.interval ? ` · every ${Math.round(l.auto.interval / 60) || 1} min` : ''}</span></span>
      <Badge tone={l.state === 'in_sync' ? 'accent' : l.state === 'conflict' || l.state === 'error' || l.state === 'reconnect' ? 'warn' : 'muted'}>{STATE_LABEL[l.state] ?? l.state}</Badge>
      {l.local.kind === 'file' && <IconButton label="Sync now" icon="RefreshCw" onClick={() => void act(async () => { const r = await syncFileLink(l); toast.message(OUTCOME[r.state] ?? r.message); })} />}
      <IconButton label={l.paused ? 'Resume automatic sync' : 'Pause automatic sync'} icon={l.paused ? 'Play' : 'Pause'} onClick={() => void act(() => connectApi.linkSettings(l.id, { paused: !l.paused }))} />
      <IconButton label="Unlink (keeps both files)" icon="Unlink" onClick={() => { void askConfirm({ title: 'Stop syncing?', body: 'The local document and the cloud file both stay as they are.', confirmLabel: 'Stop syncing' }).then((ok) => { if (ok) void act(() => connectApi.linkDelete(l.id)); }); }} />
    </li>
  );
}

/** The system keychain refused or has not answered yet (where the keychain keeps the key: Windows, Linux, the macOS opt-in). */
function KeychainNote({ message }: { message: string }) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try { await connectApi.keychainRetry(); } catch { /* the refresh says what is wrong */ }
    await useConnect.getState().refresh();
    setBusy(false);
  };
  return (
    <Note tone="warn">
      <span className="flex items-start gap-2" data-testid="connect-keychain">
        <span className="flex-1">{message || 'The system keychain did not answer.'} If the system asks for your password, choose Always Allow; one answer covers every sign-in.</span>
        <Button disabled={busy} onClick={() => void retry()}>Try again</Button>
      </span>
    </Note>
  );
}

/** Unlock or Start fresh (macOS, older sign-ins in the keychain), then show what changed. */
async function legacyAction(f: () => Promise<unknown>) {
  try { await f(); } catch { /* the refresh says what is wrong */ }
  await useConnect.getState().refresh();
}

export function ConnectionsPanel() {
  const s = useConnect();
  useEffect(() => { void useConnect.getState().refresh(); }, []);
  return (
    <div className="space-y-3 p-4">
      <p className="text-xs text-fg-muted">
        Connect cloud accounts to open, save and sync documents. You sign in on the provider's own page in your browser; this app never sees your password.
        The sign-in is kept encrypted on this device and is never sent anywhere except to the provider.
      </p>
      {s.storage?.legacy
        ? <LegacySecretsNote testId="connect-legacy" legacy={{ state: s.storage.keychain ?? 'locked-legacy', message: s.storage.message ?? '' }}
            onUnlock={() => legacyAction(connectApi.legacyUnlock)} onFresh={() => legacyAction(connectApi.legacyFresh)} />
        : (s.keychainError || s.storage?.keychain === 'denied' || s.storage?.keychain === 'waiting')
        ? <KeychainNote message={s.keychainError ? s.error ?? '' : s.storage?.message ?? ''} />
        : s.error && <Note tone="danger">{s.error}</Note>}
      {s.storage && !s.storage.persistent && s.storage.keychain !== 'denied' && !s.keychainError && <Note tone="warn">No system keychain is available, so sign-ins are kept in memory only and are lost when the backend restarts. Nothing is written to disk unencrypted.</Note>}
      {!s.loaded && <div className="text-xs text-fg-subtle">Loading…</div>}
      {s.providers.map((p) => <ProviderCard key={p.provider} p={p} />)}
      {s.links.length > 0 && (
        <section>
          <div className="eyebrow mb-1.5">Synced documents</div>
          <ul className="divide-y divide-line rounded-lg border border-line">{s.links.map((l) => <LinkRow key={l.id} l={l} />)}</ul>
          <p className="mt-1.5 text-2xs text-fg-subtle">Sync is not live co-editing: changes made by other people appear at the next sync, and a conflict is always shown to you rather than resolved silently.</p>
        </section>
      )}
    </div>
  );
}

export function ConnectionsDialog({ onClose }: { onClose: () => void }) {
  return <Modal title="Connections" onClose={onClose} width="min(720px,94vw)"><ConnectionsPanel /></Modal>;
}

/** Setup steps carry plain https addresses: show each as a short link that opens in the browser. */
function linkify(text: string) {
  return text.split(/(https:\/\/\S+)/).map((part, i) => {
    if (!part.startsWith('https://')) return part;
    const url = part.replace(/[.,)]+$/, '');
    // The host, or the API's name for the three Google API pages (so they read differently).
    const last = url.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';
    const short = /googleapis\.com$/.test(last) ? last.replace('.googleapis.com', ' API') : url.replace(/^https:\/\//, '').split(/[/?#]/)[0];
    return <span key={i}><a href={url} target="_blank" rel="noreferrer" className="text-accent hover:underline" title={url}>{short} ↗</a>{part.slice(url.length)}</span>;
  });
}

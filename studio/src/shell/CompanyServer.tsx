/**
 * Settings › Where tools run: This computer or the company server (platform/companyServer.ts), the
 * server's address, signing in and out, keeping this person's data there, their secret variables on
 * the server, and per-tool choices. Loaded only when Settings opens (lazy).
 */
import { useEffect, useState } from 'react';
import { Button, Icon, Segmented, Switch, TextInput } from '~/components/ui';
import { askConfirm } from '~/components/ask';
import { activeVars, useStore } from '~/state/store';
import { valueOf } from '~/core/secretValues';
import { editionCompanyServer } from '~/platform/edition';
import {
  answerUpload, cancelSignIn, cleanUrl, companyCall, companyUrl, onCompanyWeb, removeMyData, saveSettings, setToolRunsOn, signIn,
  signOut, startCompany, syncKey, syncing, useCompany,
} from '~/platform/companyServer';

function Row({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0"><div className="text-xs font-medium text-fg">{title}</div>{hint && <div className="text-2xs text-fg-subtle">{hint}</div>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** The server's address: typed here, or the edition's. */
function ServerAddress() {
  const saved = useCompany((s) => s.url);
  const [url, setUrl] = useState(saved || editionCompanyServer() || '');
  const [error, setError] = useState<string | null>(null);
  if (onCompanyWeb()) return null;
  const save = () => {
    const clean = url.trim() ? cleanUrl(url) : '';
    if (url.trim() && !clean) { setError('Use the https:// address of the company server.'); return; }
    setError(null);
    saveSettings({ url: clean === editionCompanyServer() ? '' : clean, where: clean ? useCompany.getState().where : 'local' });
    void startCompany();
  };
  return (
    <Row title="Company server" hint={error ? <span className="text-danger">{error}</span> : editionCompanyServer() ? 'Set by your organisation; you can use another.' : 'Your company\'s Devvy server, if it has one.'}>
      <span className="flex items-center gap-1.5">
        <TextInput value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://devvy.example.com" aria-label="Company server address" className="h-7 w-56 text-xs" />
        <Button onClick={save}>Save</Button>
      </span>
    </Row>
  );
}

function Account() {
  const { status, user, code, error, access } = useCompany();
  if (!companyUrl()) return null;
  if (status === 'signing-in') {
    return (
      <Row title="Signing in" hint={<>Allow this app in the browser page that opened. It shows the code <b className="font-mono text-fg">{code ?? '…'}</b>.</>}>
        <Button onClick={cancelSignIn}>Cancel</Button>
      </Row>
    );
  }
  if (status === 'signed-in' && user) {
    return (
      <Row title={`Signed in as ${user.email || user.name}`} hint={access ? `Roles: ${access.roles.join(', ') || 'none'}${access.admin ? ' (administrator)' : ''}` : undefined}>
        <Button onClick={() => void signOut()}><Icon name="LogOut" size={13} />Sign out</Button>
      </Row>
    );
  }
  return (
    <Row title={status === 'offline' ? 'The company server does not answer' : 'Not signed in'} hint={error ?? (status === 'checking' ? 'Checking…' : 'Sign in with your work account.')}>
      <Button variant="primary" onClick={() => void signIn()}><Icon name="LogIn" size={13} />Sign in</Button>
    </Row>
  );
}

function DataOnServer() {
  const { user, sync } = useCompany();
  const [, redraw] = useState(0);
  if (!user) return null;
  const on = sync[syncKey(user)] === true && syncing();
  const toggle = async (v: boolean) => { await answerUpload(v); redraw((n) => n + 1); };
  const remove = async () => {
    const ok = await askConfirm({ title: 'Remove your data from the company server?', body: 'Your favourites, collections, settings and secret variables kept for you on the server are deleted, and you are signed out on every device. What is on this device stays.', confirmLabel: 'Remove my data', danger: true });
    if (ok) await removeMyData();
  };
  return (<>
    <Row title="Keep my data on the server" hint="Favourites, recent tools, collections and settings, on every device you sign in on.">
      <Switch checked={on} onChange={(v) => void toggle(v)} />
    </Row>
    <Row title="Remove my data from the server" hint="Saved data and secret values the server keeps for you.">
      <Button variant="danger" onClick={() => void remove()}>Remove…</Button>
    </Row>
  </>);
}

/** Secret variables kept on the server for tools that run there (never read back: names only). */
function ServerSecrets() {
  const user = useCompany((s) => s.user);
  const [names, setNames] = useState<{ user: string[]; org: string[] } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = () => companyCall<{ user: { name: string }[]; org: { name: string }[] }>('GET', '/company/secrets')
    .then((r) => setNames({ user: r.user.map((x) => x.name), org: r.org.map((x) => x.name) })).catch((e) => setNote((e as Error).message));
  useEffect(() => { if (user) void load(); }, [user]);
  if (!user) return null;
  const upload = async () => {
    const vars = activeVars(useStore.getState()).filter((v) => v.secret);
    let n = 0;
    for (const v of vars) {
      const value = valueOf(v);
      if (value === undefined || !/^[A-Za-z_][A-Za-z0-9_.-]{0,99}$/.test(v.key)) continue;
      await companyCall('PUT', `/company/secrets/${encodeURIComponent(v.key)}`, { value });
      n++;
    }
    setNote(n ? `${n} secret variable${n === 1 ? '' : 's'} saved on the server.` : 'The active environment has no secret variables.');
    void load();
  };
  const del = async (name: string) => { await companyCall('DELETE', `/company/secrets/${encodeURIComponent(name)}`); void load(); };
  return (
    <div className="space-y-1.5">
      <Row title="Secret variables on the server" hint={note ?? 'For tools that run on the company server when this device is not there (the web app). Values are encrypted and never shown again.'}>
        <Button onClick={() => void upload()}><Icon name="Upload" size={13} />Save the active environment's</Button>
      </Row>
      {!!names?.user.length && (
        <ul className="ml-1 space-y-0.5 text-2xs text-fg-muted">
          {names.user.map((n) => <li key={n} className="flex items-center gap-2"><Icon name="KeyRound" size={11} /><span className="font-mono">{n}</span>
            <button type="button" className="text-danger hover:underline" onClick={() => void del(n)}>Remove</button></li>)}
        </ul>
      )}
      {!!names?.org.length && <div className="ml-1 text-2xs text-fg-subtle">Set by your organisation: {names.org.join(', ')}</div>}
    </div>
  );
}

function PerTool() {
  const perTool = useCompany((s) => s.perTool);
  const ids = Object.keys(perTool);
  if (!ids.length || onCompanyWeb()) return null;
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-fg">Tools with their own choice</div>
      {ids.map((id) => (
        <div key={id} className="flex items-center justify-between gap-2 text-2xs text-fg-muted">
          <span className="font-mono">{id}</span>
          <span className="flex items-center gap-2">{perTool[id] === 'company' ? 'Company server' : 'This computer'}
            <button type="button" className="text-accent hover:underline" onClick={() => setToolRunsOn(id, null)}>Use the default</button></span>
        </div>
      ))}
    </div>
  );
}

export default function CompanyServerSection() {
  const where = useCompany((s) => s.where);
  useCompany((s) => s.url);
  const has = !!companyUrl();
  return (
    <div className="space-y-3 rounded-lg border border-line p-3" data-testid="company-server">
      <Row title="Where tools run" hint={onCompanyWeb() ? 'On the company server: this is its web app.' : has ? 'Tools with a program or service: on this computer, or on your company\'s server.' : 'On this computer. Add a company server to run tools there instead.'}>
        {onCompanyWeb() ? <span className="text-xs text-fg-muted">Company server</span> : (
          <Segmented value={has ? where : 'local'} onChange={(v) => has && saveSettings({ where: v })} aria-label="Where tools run"
            items={[{ value: 'local', label: 'This computer' }, { value: 'company', label: 'Company server' }]} />
        )}
      </Row>
      <ServerAddress />
      <Account />
      <DataOnServer />
      <ServerSecrets />
      <PerTool />
    </div>
  );
}

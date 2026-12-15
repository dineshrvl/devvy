/**
 * Add or edit a Database Studio connection. Everything but passwords and keys is saved with the app's
 * data; passwords and SSH keys go to the engine's secure store and are never shown again
 * (the field then reads "Saved"). Test connects with what is typed, saved or not.
 */
import { useEffect, useState } from 'react';
import { Badge, Button, Icon, Segmented, Select, Switch, TextInput, inputCls } from '~/components/ui';
import { Modal, Note, openDialog } from '~/connect/mount';
import { cn } from '~/lib/util';
import { LegacySecretsNote } from '~/components/LegacySecretsNote';
import { engineLegacy } from '~/platform/secureStore';
import * as api from './_dbApi';
import { KINDS, KIND_ORDER, SECRET_FIELDS, connectionProblems, newConnection, type DbConnection, type DbKind, type SecretField, type Secrets } from './_dbModel';

const areaCls = cn(inputCls, 'h-auto min-h-[64px] py-1.5 font-mono leading-relaxed scroll-thin');

function Field({ label, children, hint, wide }: { label: string; children: React.ReactNode; hint?: React.ReactNode; wide?: boolean }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1 text-xs', wide && 'col-span-full')}>
      <span className="text-fg-muted">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-fg-subtle">{hint}</span>}
    </label>
  );
}

function SecretInput({ label, field, has, value, cleared, onChange, onClear, multiline }: {
  label: string; field: SecretField; has: boolean; value: string; cleared: boolean; onChange: (v: string) => void; onClear: () => void; multiline?: boolean }) {
  const placeholder = has && !cleared ? 'Saved. Type to replace.' : '';
  return (
    <Field label={label} wide={multiline}>
      <div className="flex min-w-0 items-start gap-1">
        {multiline
          ? <textarea aria-label={label} className={areaCls} value={value} placeholder={placeholder || '-----BEGIN OPENSSH PRIVATE KEY-----'} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
          : <TextInput aria-label={label} type="password" autoComplete="new-password" name={`devvy-${field}`} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
        {has && !cleared && !value && <Button variant="ghost" onClick={onClear} title="Remove the saved value">Clear</Button>}
      </div>
    </Field>
  );
}

export interface DialogResult { connection: DbConnection }

function ConnectionForm({ initial, isNew, folders, close }: { initial: DbConnection; isNew: boolean; folders: string[]; close: (v: DialogResult | null) => void }) {
  const [c, setC] = useState<DbConnection>(initial);
  const [secrets, setSecrets] = useState<Secrets>({});
  const [cleared, setCleared] = useState<Set<SecretField>>(new Set());
  const [has, setHas] = useState<Record<string, boolean>>({});
  const [keychain, setKeychain] = useState<{ kind?: string; persistent?: boolean; keychain?: string; message?: string; legacy?: boolean }>({});
  const [test, setTest] = useState<{ busy: boolean; ok?: boolean; text?: string }>({ busy: false });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const info = KINDS[c.kind];
  const set = (p: Partial<DbConnection>) => { setC((v) => ({ ...v, ...p })); setTest({ busy: false }); };
  const setSsh = (p: Partial<DbConnection['ssh']>) => set({ ssh: { ...c.ssh, ...p } });

  const loadSecrets = () => api.getSecrets(initial.id).then((s) => { setHas(s.has); setKeychain(s); }).catch(() => {});
  useEffect(() => {
    if (isNew) return;
    void loadSecrets();
  }, [initial.id, isNew]); // eslint-disable-line react-hooks/exhaustive-deps
  /** macOS: Unlock or Start fresh for passwords an older version kept in the keychain, then read again. */
  const legacy = async (action: 'unlock' | 'fresh') => {
    try { await engineLegacy(action); } catch { /* the read below says what is wrong */ }
    if (!isNew) await loadSecrets();
  };

  const changeKind = (k: DbKind) => {
    const fresh = newConnection(k, { id: c.id, name: c.name, folder: c.folder, readOnly: c.readOnly, idleMinutes: c.idleMinutes });
    setC(c.name.startsWith('New ') ? { ...fresh, name: newConnection(k).name } : fresh);
    setTest({ busy: false });
  };
  const secretProps = (field: SecretField) => ({
    field, has: !!has[field], value: secrets[field] ?? '', cleared: cleared.has(field),
    onChange: (v: string) => { setSecrets((s) => ({ ...s, [field]: v })); setTest({ busy: false }); },
    onClear: () => setCleared((s) => new Set(s).add(field)),
  });
  const typed = (): Secrets => Object.fromEntries(Object.entries(secrets).filter(([, v]) => v)) as Secrets;
  const problems = connectionProblems(c);

  const runTest = async () => {
    setTest({ busy: true });
    try {
      const r = await api.testConnection(c, typed());
      setTest({ busy: false, ok: true, text: `Connected in ${Math.round(r.ms)} ms${r.tunnel ? ' through the SSH tunnel' : ''}. ${r.version}` });
    } catch (e) {
      setTest({ busy: false, ok: false, text: (e as Error).message });
    }
  };

  const save = async () => {
    if (problems.length) { setErr(problems.join(' ')); return; }
    setSaving(true);
    try {
      const put = typed();
      const remove = [...cleared].filter((f) => !put[f]);
      if (Object.keys(put).length || remove.length) await api.putSecrets(c.id, put, remove);
      close({ connection: { ...c, name: c.name.trim(), folder: c.folder.trim() } });
    } catch (e) {
      setErr(`The password could not be saved: ${(e as Error).message}`);
      setSaving(false);
    }
  };

  const network = info.network;
  return (
    <Modal title={isNew ? 'New connection' : `Edit ${initial.name}`} onClose={() => close(null)} width="min(640px,96vw)"
      footer={<>
        <Button onClick={runTest} disabled={test.busy || problems.length > 0} className="mr-auto"><Icon name={test.busy ? 'Loader' : 'PlugZap'} size={13} />{test.busy ? 'Testing...' : 'Test connection'}</Button>
        <Button variant="ghost" onClick={() => close(null)}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={saving}>Save</Button>
      </>}>
      <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <Field label="Database type" wide>
          <Select value={c.kind} onChange={(v) => changeKind(v as DbKind)} choices={KIND_ORDER.map((k) => ({ value: k, label: KINDS[k].label }))} />
        </Field>
        <Field label="Name"><TextInput aria-label="Name" value={c.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Folder" hint="Optional. Connections with the same folder are listed together.">
          <TextInput aria-label="Folder" value={c.folder} list="devvy-db-folders" onChange={(e) => set({ folder: e.target.value })} />
          <datalist id="devvy-db-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
        </Field>

        {c.kind === 'mongodb' && (
          <Field label="Connection string (optional)" wide hint="For example mongodb+srv://user@cluster0.example.net/app. Without the password: put it in the Password field. When given, it is used instead of the server and port.">
            <TextInput aria-label="Connection string" value={c.uri} placeholder="mongodb://localhost:27017" onChange={(e) => set({ uri: e.target.value })} />
          </Field>
        )}
        {network && <>
          <Field label="Server"><TextInput aria-label="Server" value={c.host} placeholder="localhost" onChange={(e) => set({ host: e.target.value })} /></Field>
          <Field label="Port"><TextInput aria-label="Port" inputMode="numeric" value={String(c.port || '')} onChange={(e) => set({ port: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Field>
          <Field label={c.kind === 'redis' ? 'User (Redis 6 ACL, optional)' : 'User'}><TextInput aria-label="User" value={c.user} autoComplete="off" onChange={(e) => set({ user: e.target.value })} /></Field>
          <SecretInput label="Password" {...secretProps('password')} />
          <Field label={c.kind === 'redis' ? 'Database number' : 'Database'} hint={c.kind === 'postgres' ? 'Empty: the database named after the user.' : c.kind === 'redis' ? '0 to 15 on most servers.' : 'Optional.'}>
            <TextInput aria-label="Database" value={c.database} onChange={(e) => set({ database: e.target.value })} />
          </Field>
          {c.kind === 'mongodb' && <Field label="Authentication database" hint="Usually admin. Empty: the default."><TextInput aria-label="Authentication database" value={c.authSource} onChange={(e) => set({ authSource: e.target.value })} /></Field>}
          {c.kind === 'redis' && <Field label="Keys listed in the tree" hint="A pattern such as user:* (SCAN MATCH)."><TextInput aria-label="Key pattern" value={c.keyPattern} onChange={(e) => set({ keyPattern: e.target.value })} /></Field>}
        </>}
        {c.kind === 'sqlite' && (
          <Field label="Database file" wide hint="The full path of the file on this computer, for example /home/me/app.db. A file that does not exist is created (unless the connection is read-only).">
            <TextInput aria-label="Database file" value={c.file} placeholder="/path/to/database.sqlite" onChange={(e) => set({ file: e.target.value })} />
          </Field>
        )}
        {c.kind === 'duckdb' && <>
          <Field label="Database file (optional)" wide hint="A .duckdb file to open. Empty: a database in memory, for querying files.">
            <TextInput aria-label="Database file" value={c.file} placeholder="/path/to/data.duckdb" onChange={(e) => set({ file: e.target.value })} />
          </Field>
          <Field label="Files to query" wide hint="CSV, TSV, JSON, Parquet or Excel files, one full path per line. Each becomes a view named after the file: SELECT * FROM sales.">
            <textarea aria-label="Files to query" className={areaCls} value={c.files.join('\n')} placeholder={'/data/sales.csv\n/data/events.parquet'}
              onChange={(e) => set({ files: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) })} spellCheck={false} />
          </Field>
        </>}

        <div className="col-span-full flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2">
          <div className="text-xs"><div className="font-medium">Read-only</div><div className="text-fg-subtle">Only queries that read are run. The database is also opened read-only where it allows.</div></div>
          <Switch checked={c.readOnly} onChange={(v) => set({ readOnly: v })} id="db-readonly" />
        </div>

        {network && info.tls && (
          <div className="col-span-full flex flex-col gap-2 rounded-lg border border-line px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-medium">TLS (encryption)</span>
              <Segmented as="radio" aria-label="TLS" value={c.tls.mode} onChange={(v) => set({ tls: { ...c.tls, mode: v } })}
                items={[{ value: 'off', label: 'Off' }, { value: 'require', label: 'Required' }, { value: 'verify', label: 'Verify certificate' }]} />
            </div>
            {c.tls.mode !== 'off' && <Field label="CA certificate file (optional)" hint={c.tls.mode === 'require' ? 'Required: the connection is encrypted, but the server certificate is not checked.' : 'The server certificate is checked against this file, or the system certificates when empty.'}>
              <TextInput aria-label="CA certificate file" value={c.tls.caFile} placeholder="/path/to/ca.pem" onChange={(e) => set({ tls: { ...c.tls, caFile: e.target.value } })} />
            </Field>}
          </div>
        )}

        {network && (
          <div className="col-span-full flex flex-col gap-2 rounded-lg border border-line px-3 py-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div><div className="font-medium">SSH tunnel</div><div className="text-fg-subtle">Reach a database server through an SSH server. Server and port above are then as seen from the SSH server.</div></div>
              <Switch checked={c.ssh.enabled} onChange={(v) => setSsh({ enabled: v })} id="db-ssh" />
            </div>
            {c.ssh.enabled && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="SSH server"><TextInput aria-label="SSH server" value={c.ssh.host} onChange={(e) => setSsh({ host: e.target.value })} /></Field>
                <Field label="SSH port"><TextInput aria-label="SSH port" inputMode="numeric" value={String(c.ssh.port || '')} onChange={(e) => setSsh({ port: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Field>
                <Field label="SSH user"><TextInput aria-label="SSH user" value={c.ssh.user} onChange={(e) => setSsh({ user: e.target.value })} /></Field>
                <Field label="Sign in with">
                  <Select value={c.ssh.auth} onChange={(v) => setSsh({ auth: v as DbConnection['ssh']['auth'] })}
                    choices={[{ value: 'agent', label: 'SSH agent or default keys' }, { value: 'keyfile', label: 'Key file' }, { value: 'key', label: 'Pasted private key' }, { value: 'password', label: 'Password' }]} />
                </Field>
                {c.ssh.auth === 'password' && <SecretInput label="SSH password" {...secretProps('sshPassword')} />}
                {c.ssh.auth === 'keyfile' && <Field label="Key file"><TextInput aria-label="Key file" value={c.ssh.keyFile} placeholder="~/.ssh/id_ed25519" onChange={(e) => setSsh({ keyFile: e.target.value })} /></Field>}
                {c.ssh.auth === 'key' && <SecretInput label="Private key" multiline {...secretProps('sshPrivateKey')} />}
                {(c.ssh.auth === 'key' || c.ssh.auth === 'keyfile') && <SecretInput label="Key passphrase (if any)" {...secretProps('sshPassphrase')} />}
                <Field label="Host key">
                  <Select value={c.ssh.knownHosts} onChange={(v) => setSsh({ knownHosts: v as 'strict' | 'accept-new' })}
                    choices={[{ value: 'accept-new', label: 'Remember new servers, refuse changed keys' }, { value: 'strict', label: 'Only servers already known' }]} />
                </Field>
              </div>
            )}
          </div>
        )}

        <Field label="Close the connection when idle for">
          <Select value={String(c.idleMinutes)} onChange={(v) => set({ idleMinutes: Number(v) })}
            choices={[5, 15, 60, 240].map((m) => ({ value: String(m), label: m < 60 ? `${m} minutes` : `${m / 60} hour${m === 60 ? '' : 's'}` }))} />
        </Field>

        <div className="col-span-full flex flex-col gap-2">
          {keychain.legacy && (
            <LegacySecretsNote testId="db-legacy" legacy={{ state: keychain.keychain ?? 'locked-legacy', message: keychain.message ?? '' }}
              onUnlock={() => legacy('unlock')} onFresh={() => legacy('fresh')} />
          )}
          {(SECRET_FIELDS.some((f) => has[f]) || keychain.kind) && (
            <div className="flex items-center gap-2 text-[11px] text-fg-subtle"><Icon name="KeyRound" size={12} />
              Passwords and keys are kept {keychain.persistent === false ? 'in memory until the engine stops (no secure storage was found)' : 'encrypted on this computer'}, never in the app's settings or in collections.
            </div>
          )}
          {test.text && <Note tone={test.ok ? 'info' : 'danger'}><span className="flex items-start gap-2">{test.ok ? <Badge tone="accent">OK</Badge> : <Badge tone="warn">Failed</Badge>}<span className="min-w-0 break-words" data-testid="db-test-result">{test.text}</span></span></Note>}
          {err && <Note tone="danger">{err}</Note>}
        </div>
      </div>
    </Modal>
  );
}

/** Open the dialog. Resolves with the connection to keep (its secrets are already stored), or null. */
export function editConnection(initial: DbConnection, isNew: boolean, folders: string[]): Promise<DialogResult | null> {
  return openDialog<DialogResult | null>((close) => <ConnectionForm initial={initial} isNew={isNew} folders={folders} close={close} />);
}

/** Ask before running statements that remove or change a lot of data. */
export function confirmStatements(items: { statement: string; reason: string }[], connection: string): Promise<boolean> {
  return openDialog<boolean>((close) => (
    <Modal title="Run these statements?" onClose={() => close(false)} width="min(560px,94vw)"
      footer={<><Button variant="ghost" onClick={() => close(false)}>Cancel</Button><Button variant="primary" className="bg-danger" onClick={() => close(true)}>Run anyway</Button></>}>
      <div className="flex flex-col gap-3 p-4 text-xs">
        <div className="text-fg-muted">On <b className="text-fg">{connection}</b>, {items.length === 1 ? 'this statement' : `these ${items.length} statements`} can remove or change a lot of data, and cannot be undone:</div>
        {items.map((it, i) => (
          <div key={i} className="rounded-lg border border-danger/30 bg-danger/5 p-2">
            <div className="mb-1 font-medium text-danger">{it.reason}</div>
            <pre className="max-h-28 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-fg-muted">{it.statement}</pre>
          </div>
        ))}
      </div>
    </Modal>
  ));
}

/** Ask for a name (saved queries). */
export function askName(title: string, initial: string): Promise<string | null> {
  return openDialog<string | null>((close) => <NameForm title={title} initial={initial} close={close} />);
}
function NameForm({ title, initial, close }: { title: string; initial: string; close: (v: string | null) => void }) {
  const [v, setV] = useState(initial);
  return (
    <Modal title={title} onClose={() => close(null)} width="min(420px,94vw)"
      footer={<><Button variant="ghost" onClick={() => close(null)}>Cancel</Button><Button variant="primary" disabled={!v.trim()} onClick={() => close(v.trim())}>Save</Button></>}>
      <form className="p-4" onSubmit={(e) => { e.preventDefault(); if (v.trim()) close(v.trim()); }}>
        <TextInput aria-label="Name" autoFocus value={v} onChange={(e) => setV(e.target.value)} />
      </form>
    </Modal>
  );
}

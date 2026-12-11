/**
 * SSH Multi-host Runner: one command on many servers at once through the local engine (/studio/ssh/exec),
 * with a concurrency limit and a time limit, results side by side, identical outputs grouped, export
 * and re-run of the failures. New servers are trusted only after their fingerprint has been confirmed.
 */
import { useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState, SCREEN_SECRET_KEY } from '~/state/screenState';
import { fitText, oneOf, seedObj, seedOver, strings } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, TextInput, inputCls } from '~/components/ui';
import { cn, copyText, downloadText, toCsv } from '~/lib/util';
import { usePersisted } from '~/tools/text/_kit';
import { useConnections } from '~/legacy/lib/connections';
import {
  confirmFingerprint, errText, groupOutputs, needsTrust, parseHostList, pool, savedHosts, sshExec, sshProbe, target, type Auth, type ExecResult, type SshHost,
} from './_sshApi';

type Status = 'waiting' | 'running' | 'ok' | 'failed' | 'error' | 'trust' | 'changed';
interface Row { host: SshHost; status: Status; result?: ExecResult; error?: string; fingerprint?: string; keyType?: string }

const STATUS: Record<Status, { label: string; cls: string }> = {
  waiting: { label: 'Waiting', cls: 'text-fg-subtle' }, running: { label: 'Running', cls: 'text-info' }, ok: { label: 'Exit 0', cls: 'text-accent' },
  failed: { label: 'Failed', cls: 'text-warn' }, error: { label: 'Error', cls: 'text-danger' }, trust: { label: 'New server', cls: 'text-warn' }, changed: { label: 'Key changed', cls: 'text-danger' },
};
const label = (h: SshHost) => `${h.user ? `${h.user}@` : ''}${h.host}${h.port !== 22 ? `:${h.port}` : ''}`;

/** The hosts, command and settings a saved item (or the tab this one is a copy of) holds; the password only in a copy. */
function savedStart(tabId: string) {
  const st = screenStart(tabId);
  if (!st) return undefined;
  const pw = seedObj(st[SCREEN_SECRET_KEY]).password;
  return {
    ...seedOver({ picked: [] as string[], hosts: '', user: '', auth: 'agent' as Auth, keyFile: '', command: 'uptime', limit: 5, timeout: 30, view: 'hosts' as 'hosts' | 'grouped' }, st,
      { picked: strings, auth: oneOf(['agent', 'keyfile', 'password', 'key']), view: oneOf(['hosts', 'grouped']) }),
    password: typeof pw === 'string' ? pw : '',
  };
}

export default function RunnerView({ tabId }: ToolViewProps) {
  useConnections('ssh_hosts', []);
  const saved = savedHosts();
  const [seed] = useState(() => savedStart(tabId));
  const [picked, setPicked] = usePersisted<string[]>('devvy:ssh-runner:picked', [], seed?.picked);
  const [adhoc, setAdhoc] = usePersisted('devvy:ssh-runner:hosts', '', seed?.hosts);
  const [defUser, setDefUser] = usePersisted('devvy:ssh-runner:user', '', seed?.user);
  const [defAuth, setDefAuth] = usePersisted<Auth>('devvy:ssh-runner:auth', 'agent', seed?.auth);
  const [defKey, setDefKey] = usePersisted('devvy:ssh-runner:keyfile', '', seed?.keyFile);
  const [password, setPassword] = useState(seed?.password ?? '');
  const [command, setCommand] = usePersisted('devvy:ssh-runner:command', 'uptime', seed?.command);
  const [limit, setLimit] = usePersisted('devvy:ssh-runner:limit', 5, seed?.limit);
  const [timeout, setTimeoutS] = usePersisted('devvy:ssh-runner:timeout', 30, seed?.timeout);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'hosts' | 'grouped'>(seed?.view ?? 'hosts');
  // Saved with the tab: the hosts (saved ones by id, the typed list as text), the command and settings; results are not kept.
  useScreenState(tabId, { picked, hosts: fitText(adhoc), user: defUser, auth: defAuth, keyFile: defKey, command: fitText(command), limit, timeout, view, [SCREEN_SECRET_KEY]: { password } });
  const [open, setOpen] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);

  const parsed = useMemo(() => parseHostList(adhoc, { user: defUser, auth: defAuth, keyFile: defKey }), [adhoc, defUser, defAuth, defKey]);
  const hosts: SshHost[] = [...saved.filter((h) => picked.includes(h.id)), ...parsed.hosts.map((h) => ({ ...h, password: h.auth === 'password' ? password : undefined }))];

  const update = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.host.id === id ? { ...r, ...patch } : r)));

  async function run(list: SshHost[]) {
    if (!list.length || !command.trim()) return;
    const ctl = new AbortController();
    stop.current = ctl;
    setBusy(true);
    setRows((rs) => {
      const keep = rs.filter((r) => !list.some((h) => h.id === r.host.id));
      return [...keep, ...list.map((host) => ({ host, status: 'waiting' as Status }))].sort((a, b) => hosts.findIndex((h) => h.id === a.host.id) - hosts.findIndex((h) => h.id === b.host.id));
    });
    await pool(list, Math.max(1, Math.min(50, Number(limit) || 5)), async (h) => {
      update(h.id, { status: 'running', error: undefined, result: undefined });
      try {
        const res = await sshExec(target(h, Number(timeout) || 30), command, ctl.signal);
        update(h.id, { status: res.exitCode === 0 ? 'ok' : res.timedOut ? 'error' : 'failed', result: res, error: res.timedOut ? 'Stopped: took longer than the time limit.' : undefined });
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') { update(h.id, { status: 'waiting', error: 'Stopped' }); return; }
        if (needsTrust(e)) {
          // Show the key so the person can decide; nothing was sent to the server.
          try {
            const p = await sshProbe(target(h, 10), false, ctl.signal);
            update(h.id, { status: p.hostKey?.known === 'changed' ? 'changed' : 'trust', fingerprint: p.hostKey?.fingerprint, keyType: p.hostKey?.type, error: p.hostKey?.known === 'changed' ? 'The host key is different from the one in known_hosts.' : 'Not a known server yet.' });
          } catch (pe) { update(h.id, { status: 'error', error: errText(pe) }); }
        } else update(h.id, { status: /has changed/.test(errText(e)) ? 'changed' : 'error', error: errText(e) });
      }
    }, ctl.signal);
    setBusy(false);
  }

  const text = (r: Row) => (r.result ? `${r.result.stdout}${r.result.stderr ? `\n[stderr]\n${r.result.stderr}` : ''}`.trimEnd() : r.error ?? '');
  const done = rows.filter((r) => r.result || r.error);
  const groups = useMemo(() => groupOutputs(done.map((r) => ({ host: label(r.host), text: text(r) }))), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const failed = rows.filter((r) => r.status === 'failed' || r.status === 'error').map((r) => r.host);
  const toTrust = rows.filter((r) => r.status === 'trust');

  const exportRows = () => rows.map((r) => ({ host: label(r.host), name: r.host.name, status: STATUS[r.status].label, exitCode: r.result?.exitCode ?? '', durationMs: r.result?.durationMs ?? '', stdout: r.result?.stdout ?? '', stderr: r.result?.stderr ?? '', error: r.error ?? '' }));

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto grid max-w-[1400px] gap-3 p-3 lg:grid-cols-[340px_minmax(0,1fr)]">
        <section aria-label="Servers" className="space-y-3 rounded-lg border border-line bg-panel p-3">
          <h2 className="text-sm font-semibold text-fg">Servers</h2>
          <div>
            <div className="mb-1 text-xs text-fg-muted">Saved in Connections</div>
            {saved.length ? (
              <div className="max-h-48 space-y-0.5 overflow-auto">
                {saved.map((h) => (
                  <label key={h.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs text-fg hover:bg-hover">
                    <input type="checkbox" checked={picked.includes(h.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, h.id] : picked.filter((x) => x !== h.id))} />
                    <span className="truncate">{h.name}</span><span className="ml-auto truncate text-fg-subtle">{label(h)}</span>
                  </label>
                ))}
                <div className="flex gap-1.5 pt-1">
                  <Button variant="ghost" onClick={() => setPicked(saved.map((h) => h.id))}>All</Button>
                  <Button variant="ghost" onClick={() => setPicked([])}>None</Button>
                </div>
              </div>
            ) : <p className="text-xs text-fg-subtle">None yet. Add SSH servers in DevOps Studio, Connections, or list them below.</p>}
          </div>
          <div>
            <label htmlFor="ssh-runner-hosts" className="mb-1 block text-xs text-fg-muted">More servers: user@host:port, one per line, or CSV with a host column</label>
            <textarea id="ssh-runner-hosts" rows={5} spellCheck={false} className={cn(inputCls, 'h-auto py-1.5 font-mono')} value={adhoc} onChange={(e) => setAdhoc(e.target.value)}
              placeholder={'web1.example.com\ndeploy@web2.example.com:2222\n\nor CSV:\nname,host,user,port\nweb1,10.0.0.11,deploy,22'} />
            {parsed.errors.map((e) => <p key={e} className="text-[11px] text-danger">{e}</p>)}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label htmlFor="ssh-runner-user" className="mb-1 block text-xs text-fg-muted">Default user</label><TextInput id="ssh-runner-user" value={defUser} onChange={(e) => setDefUser(e.target.value)} placeholder="deploy" /></div>
            <div><label htmlFor="ssh-runner-auth" className="mb-1 block text-xs text-fg-muted">Sign in with</label>
              <Select id="ssh-runner-auth" value={defAuth} onChange={(v) => setDefAuth(v as Auth)} choices={[{ value: 'agent', label: 'ssh-agent / ~/.ssh' }, { value: 'keyfile', label: 'Key file' }, { value: 'password', label: 'Password' }]} /></div>
            {defAuth === 'keyfile' && <div className="col-span-2"><label htmlFor="ssh-runner-key" className="mb-1 block text-xs text-fg-muted">Key file</label><TextInput id="ssh-runner-key" value={defKey} onChange={(e) => setDefKey(e.target.value)} placeholder="~/.ssh/id_ed25519" /></div>}
            {defAuth === 'password' && <div className="col-span-2"><label htmlFor="ssh-runner-pw" className="mb-1 block text-xs text-fg-muted">Password (kept in memory only)</label><TextInput id="ssh-runner-pw" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></div>}
          </div>
          <p className="text-[11px] text-fg-subtle">{hosts.length} server{hosts.length === 1 ? '' : 's'} selected. Saved servers use their own sign-in settings.</p>
        </section>

        <section aria-label="Command and results" className="min-w-0 space-y-3 rounded-lg border border-line bg-panel p-3">
          <div>
            <label htmlFor="ssh-runner-cmd" className="mb-1 block text-xs text-fg-muted">Command (runs in each server's login shell)</label>
            <textarea id="ssh-runner-cmd" rows={3} spellCheck={false} className={cn(inputCls, 'h-auto py-1.5 font-mono')} value={command} onChange={(e) => setCommand(e.target.value)} />
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div><label htmlFor="ssh-runner-limit" className="mb-1 block text-xs text-fg-muted">At once</label><TextInput id="ssh-runner-limit" type="number" min={1} max={50} className="w-20" value={limit} onChange={(e) => setLimit(Number(e.target.value))} /></div>
            <div><label htmlFor="ssh-runner-timeout" className="mb-1 block text-xs text-fg-muted">Time limit (s)</label><TextInput id="ssh-runner-timeout" type="number" min={1} max={600} className="w-24" value={timeout} onChange={(e) => setTimeoutS(Number(e.target.value))} /></div>
            {busy
              ? <Button variant="danger" onClick={() => stop.current?.abort()}><Icon name="Square" size={13} />Stop</Button>
              : <Button variant="primary" disabled={!hosts.length || !command.trim()} onClick={() => { setRows([]); void run(hosts); }}><Icon name="Play" size={13} />Run on {hosts.length}</Button>}
            {!busy && failed.length > 0 && <Button onClick={() => void run(failed)}><Icon name="RotateCcw" size={13} />Re-run {failed.length} failed</Button>}
            {rows.length > 0 && <div className="ml-auto flex items-center gap-1.5">
              <Segmented aria-label="Show" value={view} onChange={setView} items={[{ value: 'hosts', label: 'Per server' }, { value: 'grouped', label: `Grouped (${groups.length})` }]} />
              <Button onClick={() => { const d = exportRows(); downloadText(toCsv(Object.keys(d[0]), d.map((x) => Object.values(x) as (string | number)[])), 'ssh-results.csv', 'text/csv'); }}>CSV</Button>
              <Button onClick={() => downloadText(JSON.stringify({ command, results: exportRows() }, null, 2), 'ssh-results.json', 'application/json')}>JSON</Button>
            </div>}
          </div>

          {toTrust.length > 0 && (
            <div className="space-y-1.5 rounded-md border border-warn/40 bg-warn/10 p-2.5 text-xs">
              <p className="text-fg"><strong>New servers.</strong> Compare each fingerprint with the one the server's administrator gives you (on the server: <code>ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub</code>). Trust only the ones that match.</p>
              {toTrust.map((r) => (
                <div key={r.host.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-fg">{label(r.host)}</span><code className="break-all text-fg-muted">{r.keyType} {r.fingerprint}</code>
                  <Button className="ml-auto" onClick={() => { if (r.fingerprint) { confirmFingerprint(r.host, r.fingerprint); void run([r.host]); } }}>Trust and run</Button>
                </div>
              ))}
            </div>
          )}

          {!rows.length ? <Empty icon="Server" title="Pick servers and run a command" hint="Runs through the Devvy engine on this computer. Results appear here per server." />
            : view === 'hosts' ? (
              <table className="w-full table-fixed text-xs">
                <thead><tr className="border-b border-line text-left text-fg-muted"><th className="w-[30%] py-1 font-medium">Server</th><th className="w-[90px] font-medium">Status</th><th className="w-[70px] font-medium">Time</th><th className="font-medium">Output</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.host.id} className="cursor-pointer border-b border-line align-top hover:bg-hover" onClick={() => setOpen(open === r.host.id ? null : r.host.id)}>
                      <td className="truncate py-1 pr-2 text-fg" title={label(r.host)}>{r.host.name}</td>
                      <td className={cn('pr-2', STATUS[r.status].cls)}>{r.status === 'failed' ? `Exit ${r.result?.exitCode}` : STATUS[r.status].label}</td>
                      <td className="pr-2 text-fg-muted">{r.result ? `${(r.result.durationMs / 1000).toFixed(1)} s` : ''}</td>
                      <td className="min-w-0 py-1">
                        {open === r.host.id
                          ? <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all font-mono text-[11.5px] text-fg">{text(r) || '(no output)'}</pre>
                          : <span className="block truncate font-mono text-fg-muted">{text(r).split('\n')[0]}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="space-y-2">
                {groups.map((g, i) => (
                  <div key={i} className="rounded-md border border-line">
                    <div className="flex items-center gap-2 border-b border-line px-2 py-1 text-xs">
                      <Badge tone={i === 0 ? 'accent' : 'warn'}>{g.hosts.length} server{g.hosts.length === 1 ? '' : 's'}</Badge>
                      <span className="truncate text-fg-muted">{g.hosts.join(', ')}</span>
                      <IconButton label="Copy output" icon="Copy" className="ml-auto" onClick={() => copyText(g.text)} />
                    </div>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all p-2 font-mono text-[11.5px] text-fg">{g.text || '(no output)'}</pre>
                  </div>
                ))}
              </div>
            )}
          <p className="text-[11px] text-fg-subtle">To run this on a schedule or as part of a pipeline, use the SSH command step in Workflows.</p>
        </section>
      </div>
    </div>
  );
}

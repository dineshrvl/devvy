/** SSH Connection Test (a backend mode): /studio/ssh/probe on the local engine. */
import { Idle, ToolError, type Output, type RunContext } from '~/core/types';
import { algo, type Algo } from './_algos';
import { confirmedFingerprint, confirmFingerprint, savedHosts, target, type ProbeResult } from './_sshApi';

const VERDICT: Record<Algo['verdict'], string> = { good: 'Good', ok: 'Acceptable', weak: 'Weak', broken: 'Broken' };

export async function runProbe(ctx: RunContext): Promise<Output> {
  const o = ctx.opt;
  let raw = String(o.host ?? '').trim();
  if (!raw) throw new Idle('Enter the server to test');
  const saved = savedHosts().find((h) => h.name.toLowerCase() === raw.toLowerCase());
  let user = String(o.user ?? '').trim(), port = Math.round(Number(o.port) || 22);
  const m = /^(?:([^@\s]+)@)?(\[[^\]]+\]|[^:\s]+)(?::(\d+))?$/.exec(raw);
  if (!saved) {
    if (!m) throw new ToolError(`"${raw}" is not a host name, user@host or host:port.`);
    raw = m[2].replace(/^\[|\]$/g, '');
    if (m[1]) user = m[1];
    if (m[3]) port = Number(m[3]);
  }
  const host = saved ? saved.host : raw;
  if (saved) { port = saved.port; user = user || saved.user; }
  const typed = String(o.fingerprint ?? '').trim();
  const fp = typed || confirmedFingerprint({ host, port });
  const body = saved && saved.source === 'connection' ? { ...target(saved, Number(o.timeout) || 10) } as Record<string, unknown> : {
    host, port, user, auth: o.auth ?? 'agent', password: String(o.password ?? ''), privateKey: '', keyFile: String(o.keyFile ?? ''), passphrase: String(o.passphrase ?? ''),
    timeout: Math.min(60, Math.max(1, Number(o.timeout) || 10)),
  };
  Object.assign(body, { user, knownHosts: fp ? 'accept-new' : 'strict', expectFingerprint: fp });
  const r = await ctx.api.json<ProbeResult>('POST', '/studio/ssh/probe', { ...body, login: !!o.login }, ctx.signal);
  if (typed && r.hostKey && r.hostKey.known === 'new' && typed.replace(/^SHA256:/, '') === r.hostKey.fingerprint.replace(/^SHA256:/, '')) confirmFingerprint({ host, port }, r.hostKey.fingerprint);

  const parts: { title: string; output: Output }[] = [];
  const rows = r.steps.map((s) => [s.ok ? 'OK' : 'Failed', s.id === 'tcp' ? 'TCP' : s.id === 'ssh' ? 'SSH handshake' : s.id === 'hostkey' ? 'Host key' : 'Login methods', s.ms != null ? `${s.ms} ms` : '', s.text]);
  if (r.login) rows.push([r.login.ok ? 'OK' : 'Failed', 'Login', r.login.ms != null ? `${r.login.ms} ms` : '', r.login.text]);
  parts.push({ title: 'Checks', output: { kind: 'table', columns: ['Result', 'Check', 'Time', 'Details'], rows } });
  if (r.hints.length) parts.push({ title: 'How to fix', output: { kind: 'table', columns: ['Suggestion'], rows: r.hints.map((h) => [h]) } });
  if (r.hostKey) {
    parts.push({ title: 'Host key', output: { kind: 'kv', hero: true, rows: [
      { label: 'Fingerprint', value: r.hostKey.fingerprint, hint: r.hostKey.known === 'new' ? 'Not seen before. Compare it with what the server\'s administrator gives you (on the server: ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub). If it matches, paste it under "Trust this fingerprint" to log in.' : r.hostKey.known === 'changed' ? 'DIFFERENT from the key in known_hosts: do not log in until you know why.' : 'Matches known_hosts.' },
      { label: 'Key type', value: r.hostKey.type }, { label: 'Status', value: { new: 'New server', match: 'Known, same key', changed: 'CHANGED' }[r.hostKey.known] },
      { label: 'Server software', value: r.banner }, { label: 'Login methods', value: r.authMethods.join(', ') },
    ] } });
  }
  const offered = Object.entries(r.offered).flatMap(([kind, list]) => (list ?? []).map((name) => {
    const a = algo(name);
    const used = (r.negotiated as Record<string, string>)[kind] === name;
    return [kind === 'hostKey' ? 'host key' : kind, name, a ? VERDICT[a.verdict] : '', used ? 'used' : '', a?.note ?? ''];
  }));
  if (offered.length) parts.push({ title: 'Algorithms offered', output: { kind: 'table', columns: ['Kind', 'Algorithm', 'Verdict', 'Chosen', 'Note'], rows: offered } });
  return { kind: 'multi', parts };
}

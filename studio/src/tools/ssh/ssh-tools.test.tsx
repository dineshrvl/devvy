/** ssh_config, sshd_config, authorized_keys and known_hosts helpers, every SSH mode with its sample, the live tools' helpers and the builder screen. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Idle, type Mode, type Output, type RunContext, type Tool, type ToolViewProps } from '~/core/types';
import { lintConfig, parseConfig, patternListMatch, resolveHost, upsertHost, formatConfig } from './_config';
import { auditSshd, HARDENED_SAMPLE } from './_sshd';
import { applyRestrictions, khMatches, hashHostName, lineSelection, parseAuthorizedKeys, parseKnownHosts, removalCommands } from './_hostfiles';
import { groupOutputs, parseHostList, pool } from './_sshApi';
import sshConfig from './ssh-config';
import sshKeys from './ssh-keys';
import sshHostFiles from './ssh-host-files';
import live from './ssh-live';
import commands from './ssh-commands';

vi.setConfig({ testTimeout: 30000 });

const ED = 'AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl';

describe('ssh_config', () => {
  const cfg = `Host *
  ForwardAgent yes
  User everyone

Host bastion
  HostName bastion.example.com
  User admin

Host app-* !app-legacy
  ProxyJump bastion
  IdentityFile ~/.ssh/deploy
  StrictHostKeyChecking no

Host app-db
  HostName 10.0.2.15
  Port 2222
  Bogus yes
`;
  const blocks = parseConfig(cfg);

  it('matches patterns with wildcards and negation', () => {
    expect(patternListMatch(['app-*', '!app-legacy'], 'app-db')).toBe(true);
    expect(patternListMatch(['app-*', '!app-legacy'], 'app-legacy')).toBe(false);
    expect(patternListMatch(['web?'], 'web1')).toBe(true);
    expect(patternListMatch(['*.example.com'], 'EXAMPLE.com')).toBe(false);
  });

  it('resolves like ssh -G: the first value wins, IdentityFile adds up, defaults fill the rest', () => {
    const r = resolveHost(blocks, { host: 'app-db' });
    const get = (k: string) => r.settings.filter((s) => s.key === k).map((s) => s.value);
    expect(r.applied.map((a) => a.label)).toEqual(['Host * (line 1)', 'Host app-* !app-legacy (line 9)', 'Host app-db (line 14)']);
    expect(get('User')).toEqual(['everyone']); // Host * first: it shadows every later User
    expect(get('HostName')).toEqual(['10.0.2.15']);
    expect(get('ProxyJump')).toEqual(['bastion']);
    expect(get('Port')).toEqual(['2222']);
    expect(get('IdentityFile')).toEqual(['~/.ssh/deploy']);
    expect(r.settings.find((s) => s.key === 'StrictHostKeyChecking')?.value).toBe('no');
    const legacy = resolveHost(blocks, { host: 'app-legacy' });
    expect(legacy.settings.find((s) => s.key === 'HostName')).toMatchObject({ value: 'app-legacy', isDefault: true });
  });

  it('lints order, shadowed settings, risky options and unknown keywords', () => {
    const f = lintConfig(blocks).map((x) => `${x.line} ${x.level} ${x.text}`);
    expect(f.some((x) => /^1 warn Host \* is not the last block/.test(x))).toBe(true);
    expect(f.some((x) => /^2 danger ForwardAgent yes for every host/.test(x))).toBe(true);
    expect(f.some((x) => /^7 warn User here never takes effect: line 3/.test(x))).toBe(true);
    expect(f.some((x) => /^12 danger StrictHostKeyChecking no/.test(x))).toBe(true);
    expect(f.some((x) => /^17 error Unknown keyword "Bogus"/.test(x))).toBe(true);
    expect(lintConfig(parseConfig('Host !a\n  User x\n')).some((x) => x.text.includes('never matches'))).toBe(true);
    expect(lintConfig(parseConfig('Host a\n  Ciphers aes128-cbc,3des-cbc\n')).map((x) => x.level)).toEqual(['warn', 'danger']);
  });

  it('adds a Host block before Host *, or replaces one, keeping the rest', () => {
    const added = upsertHost(cfg, { alias: 'web', settings: [['HostName', 'web.example.com'], ['User', ''], ['Port', '2200']] });
    expect(added.replaced).toBe(false);
    expect(added.text.startsWith('Host web\n  HostName web.example.com\n  Port 2200\n\nHost *\n')).toBe(true);
    const replaced = upsertHost(cfg, { alias: 'bastion', settings: [['HostName', 'b2.example.com']] });
    expect(replaced.replaced).toBe(true);
    expect(replaced.text).toContain('Host bastion\n  HostName b2.example.com\n\nHost app-*');
    expect(replaced.text).not.toContain('User admin');
    expect(upsertHost('', { alias: 'x', settings: [['User', 'me']] }).text).toBe('Host x\n  User me\n');
    expect(() => upsertHost('', { alias: ' ', settings: [] })).toThrow(/Host name/);
    expect(formatConfig(parseConfig('host A\n\tuser=me\n'))).toBe('Host A\n  User me\n');
  });
});

describe('sshd_config audit', () => {
  it('scores the sample low and recommends fixes', () => {
    const a = auditSshd(HARDENED_SAMPLE);
    expect(a.grade).toBe('F');
    const keys = a.findings.filter((f) => f.level === 'danger').map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(['PermitRootLogin', 'PasswordAuthentication', 'Ciphers', 'KexAlgorithms', 'HostKey']));
    expect(a.snippet).toContain('PermitRootLogin no');
    expect(a.snippet).toContain('PasswordAuthentication no');
    expect(a.matchBlocks[0]).toMatchObject({ criteria: 'Address 10.0.0.0/8', settings: ['PasswordAuthentication yes'] });
    expect(a.findings.some((f) => f.key === 'Match' && /passwords back on/.test(f.text))).toBe(true);
  });

  it('a hardened config scores well, and PAM keyboard-interactive counts as passwords', () => {
    const good = auditSshd('PermitRootLogin no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nX11Forwarding no\nMaxAuthTries 3\nAllowGroups ssh\nLogLevel VERBOSE\nClientAliveInterval 300\nLoginGraceTime 30\nAllowTcpForwarding no\nAllowAgentForwarding no\n');
    expect(good.grade).toBe('A');
    const pam = auditSshd('PasswordAuthentication no\nUsePAM yes\n');
    expect(pam.findings.find((f) => f.key === 'KbdInteractiveAuthentication')?.level).toBe('danger');
    // The first value wins, as in sshd.
    expect(auditSshd('PermitRootLogin no\nPermitRootLogin yes\n').findings.find((f) => f.key === 'PermitRootLogin')?.level).toBe('good');
  });
});

describe('authorized_keys and known_hosts', () => {
  it('lists keys and finds duplicates and weak keys', async () => {
    const rows = await parseAuthorizedKeys(`ssh-ed25519 ${ED} a\ncommand="x" ssh-ed25519 ${ED} b\nno-such-option ssh-ed25519 ${ED} c\n`);
    expect(rows).toHaveLength(3);
    expect(rows[1].issues.join(' ')).toMatch(/same key as line 1/i);
    expect(rows[2].issues.join(' ')).toMatch(/no-such-option/);
    expect(rows[0].fingerprint).toMatch(/^SHA256:/);
  });

  it('puts restrict first and parses line lists', () => {
    const opts = applyRestrictions([{ name: 'pty' }], { restrict: true, from: '10.0.0.0/8', permitopen: 'localhost:5432,db:5432' });
    expect(opts.map((o) => o.name)).toEqual(['restrict', 'pty', 'from', 'permitopen', 'permitopen']);
    const sel = lineSelection('1,3-5');
    expect([1, 2, 3, 5, 6].map(sel)).toEqual([true, false, true, true, false]);
  });

  it('matches hashed, wildcard and port entries', async () => {
    const hashed = await hashHostName('db.internal');
    expect(await khMatches(hashed, 'db.internal')).toBe(true);
    expect(await khMatches(hashed, 'db.other')).toBe(false);
    expect(await khMatches('[git.example.com]:2222', 'git.example.com', 2222)).toBe(true);
    expect(await khMatches('[git.example.com]:2222', 'git.example.com')).toBe(false);
    expect(await khMatches('*.corp,!build.corp', 'build.corp')).toBe(false);
    const rows = await parseKnownHosts(`a.example ssh-ed25519 ${ED}\na.example ssh-ed25519 ${ED}\n`);
    expect(rows[1].issues.join(' ')).toMatch(/duplicate|same/i);
    const cmds = removalCommands('git.example.com', 2222, [2, 5]);
    expect(cmds[0].command).toBe('ssh-keygen -R "[git.example.com]:2222"');
    expect(cmds[1].command).toBe("sed -i.bak '2d;5d' ~/.ssh/known_hosts");
  });
});

describe('live tools helpers', () => {
  it('reads host lists and CSV, without secrets', () => {
    const plain = parseHostList('web1\ndeploy@web2:2222 root@[2001:db8::1]:22\n# comment\nbad@@host', { user: 'ops' });
    expect(plain.hosts.map((h) => `${h.user}@${h.host}:${h.port}`)).toEqual(['ops@web1:22', 'deploy@web2:2222', 'root@2001:db8::1:22']);
    expect(plain.errors).toHaveLength(1);
    const csv = parseHostList('name,host,user,port,auth,password\nweb,10.0.0.1,deploy,2200,keyfile,hunter2\n');
    expect(csv.hosts[0]).toMatchObject({ name: 'web', host: '10.0.0.1', user: 'deploy', port: 2200, auth: 'keyfile' });
    expect(JSON.stringify(csv.hosts)).not.toContain('hunter2');
  });

  it('groups identical outputs and limits concurrency', async () => {
    expect(groupOutputs([{ host: 'a', text: 'x' }, { host: 'b', text: 'y' }, { host: 'c', text: 'x' }])).toEqual([{ text: 'x', hosts: ['a', 'c'] }, { text: 'y', hosts: ['b'] }]);
    let running = 0, peak = 0;
    const seen: number[] = [];
    await pool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => { running++; peak = Math.max(peak, running); await new Promise((r) => setTimeout(r, 5)); seen.push(n); running--; });
    expect(peak).toBe(3);
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

const defaults = (m: Mode) => Object.fromEntries((m.options ?? []).map((o) => [o.id, (o as { default?: unknown }).default]));
const ctxFor = (m: Mode, over: Partial<RunContext> = {}): RunContext => ({
  input: Object.fromEntries((m.inputs ?? []).filter((i) => i.kind === 'code').map((i) => [i.id, (i as { sample?: string }).sample ?? ''])),
  files: {}, opt: defaults(m), api: {} as never, signal: new AbortController().signal, ...over,
});

describe('SSH modes run with their samples and defaults', () => {
  for (const tool of [sshConfig, sshKeys, sshHostFiles] as Tool[]) {
    for (const m of tool.modes ?? []) {
      it(`${tool.id} / ${m.id}`, async () => {
        const out = await m.run(ctxFor(m));
        expect(JSON.stringify(out)).not.toMatch(/NaN|undefined/);
        // The Host builder and the algorithm list work without input.
        if (!['ssh-config-host', 'ssh-algorithms'].includes(m.id)) await expect(m.run(ctxFor(m, { input: {} })) as Promise<Output>).rejects.toBeInstanceOf(Idle);
      });
    }
  }

  it('the config builder writes the block and the audit finds the sample\'s problems', async () => {
    const host = sshConfig.modes!.find((m) => m.id === 'ssh-config-host')!;
    const out = JSON.stringify(await host.run(ctxFor(host)));
    expect(out).toContain('Host web\\n  HostName web.example.com\\n  User deploy\\n  IdentityFile ~/.ssh/id_ed25519\\n  IdentitiesOnly yes\\n\\nHost *');
    const audit = sshConfig.modes!.find((m) => m.id === 'sshd-audit')!;
    expect(JSON.stringify(await audit.run(ctxFor(audit)))).toMatch(/\(F\)/);
  });

  it('a key alias converts with its preset, and private output needs a private key', async () => {
    const conv = sshKeys.modes!.find((m) => m.id === 'ssh-key-convert')!;
    const pub = await conv.run(ctxFor(conv, { opt: { to: 'rfc4716' } }));
    expect(JSON.stringify(pub)).toContain('BEGIN SSH2 PUBLIC KEY');
    await expect(conv.run(ctxFor(conv, { opt: { to: 'ppk3' } }))).rejects.toThrow(/public key/);
    expect(sshKeys.aliases?.find((a) => a.id === 'openssh-to-ppk')?.opt).toEqual({ to: 'ppk3' });
  });

  it('the connection test asks the engine with strict host keys until a fingerprint is given', async () => {
    const tool = live.find((t) => t.id === 'ssh-diagnostics')!;
    const m = tool.modes![0];
    const json = vi.fn(async () => ({ steps: [{ id: 'tcp', ok: true, ms: 3, text: 'open' }], hints: [], banner: 'SSH-2.0-OpenSSH_9.6', hostKey: { type: 'ssh-ed25519', fingerprint: 'SHA256:abc', known: 'new' }, authMethods: ['publickey'], offered: { cipher: ['aes128-cbc'] }, negotiated: {}, login: null }));
    const out = await m.run(ctxFor(m, { opt: { ...defaults(m), host: 'me@srv.example:2200' }, api: { json } as never }));
    expect(json).toHaveBeenCalledWith('POST', '/studio/ssh/probe', expect.objectContaining({ host: 'srv.example', port: 2200, user: 'me', knownHosts: 'strict', expectFingerprint: '', login: false }), expect.anything());
    expect(JSON.stringify(out)).toContain('Weak');
    await m.run(ctxFor(m, { opt: { ...defaults(m), host: 'srv.example', login: true, fingerprint: 'SHA256:abc' }, api: { json } as never }));
    expect(json).toHaveBeenLastCalledWith('POST', '/studio/ssh/probe', expect.objectContaining({ knownHosts: 'accept-new', expectFingerprint: 'SHA256:abc', login: true }), expect.anything());
    await expect(m.run(ctxFor(m, { opt: defaults(m) }))).rejects.toBeInstanceOf(Idle);
  });

  it('run modules and screens are loaded lazily', () => {
    for (const t of [sshConfig, sshKeys, sshHostFiles, ...live]) for (const m of t.modes ?? []) expect(String(m.run)).toMatch(/import/i);
    for (const t of [commands, ...live]) if (t.view) expect(String(t.view)).toMatch(/import/i);
    for (const t of live) expect(t.needsBackend).toBe(true);
  });
});

describe('SSH Command Builder screen', () => {
  let root: Root | null = null;
  afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; localStorage.clear(); });

  it('explains a pasted command, loads it into the tunnel form and draws the diagram', async () => {
    const { default: View } = await import('./_CommandBuilderView');
    const host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><View {...({ tabId: 't1', entry: 'explain-ssh-command', fullscreen: false } as ToolViewProps)} /></Tooltip.Provider>); });
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    const text = host.textContent ?? '';
    expect(text).toContain('Loaded into');
    expect(text).toContain('Tunnels and port forwarding');
    expect(host.querySelector('figure[aria-label="Tunnel diagram"] svg')).toBeTruthy();
    expect(host.querySelector('pre[aria-label="Built command"]')?.textContent).toContain('-L 8080:localhost:80');
  });

  it('opens a task from its alias', async () => {
    const { default: View } = await import('./_CommandBuilderView');
    const host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><View {...({ tabId: 't2', entry: 'rsync-command-generator', fullscreen: false } as ToolViewProps)} /></Tooltip.Provider>); });
    expect(host.querySelector('pre[aria-label="Built command"]')?.textContent).toMatch(/^rsync /);
  });
});

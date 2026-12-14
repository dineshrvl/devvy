/**
 * Local OpenSSH servers for the distributed test: each listens on 127.0.0.1 with its own host key, allows
 * TCP forwarding, and accepts a client key generated here (and passwords). Nodes log in as their own
 * users (created when missing, so each has its own home), which needs root; the test is skipped otherwise.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

export const SSHD = ['/usr/sbin/sshd', '/usr/bin/sshd'].find((p) => existsSync(p)) ?? '';
export const canRunSshd = () => !!SSHD && process.getuid?.() === 0 && process.platform === 'linux';

export async function freePort(): Promise<number> {
  return new Promise((resolve) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => resolve(p)); }); });
}

export function ensureUser(name: string, password: string) {
  try { execFileSync('id', [name], { stdio: 'ignore' }); } catch { execFileSync('useradd', ['-m', '-s', '/bin/sh', name]); }
  execFileSync('chpasswd', { input: `${name}:${password}\n` });
  return execFileSync('getent', ['passwd', name], { encoding: 'utf8' }).split(':')[5];
}

export interface Sshd { port: number; hostPub: string; stop(): void; proc: ChildProcess }

export function makeClientKey(dir: string): { key: string; pub: string } {
  const key = join(dir, 'client_ed25519');
  if (!existsSync(key)) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key]);
  return { key, pub: readFileSync(`${key}.pub`, 'utf8') };
}

export async function startSshd(dir: string, name: string, authorizedKeys: string): Promise<Sshd> {
  mkdirSync(dir, { recursive: true });
  chmodSync(dir, 0o755); // sshd reads authorized_keys as the user logging in
  mkdirSync('/run/sshd', { recursive: true });
  const hostKey = join(dir, `${name}_host_ed25519`);
  if (!existsSync(hostKey)) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', hostKey]);
  const port = await freePort();
  const ak = join(dir, 'authorized_keys');
  writeFileSync(ak, authorizedKeys, { mode: 0o644 });
  const cfg = join(dir, `${name}_sshd_config`);
  writeFileSync(cfg, [
    `Port ${port}`, 'ListenAddress 127.0.0.1', `HostKey ${hostKey}`, `PidFile ${join(dir, `${name}.pid`)}`, `AuthorizedKeysFile ${ak}`,
    'StrictModes no', 'UsePAM no', 'PasswordAuthentication yes', 'KbdInteractiveAuthentication no', 'PubkeyAuthentication yes', 'PermitRootLogin yes',
    'AllowTcpForwarding yes', 'Subsystem sftp internal-sftp', 'GatewayPorts no', 'X11Forwarding no', 'PrintMotd no', 'LogLevel ERROR', 'MaxSessions 50', 'MaxStartups 50:30:100',
  ].join('\n') + '\n');
  const proc = spawn(SSHD, ['-D', '-e', '-f', cfg], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  proc.stderr?.on('data', (d) => { err += d; });
  for (let i = 0; i < 50; i++) {
    const ok = await new Promise<boolean>((r) => { const s = require('node:net').connect(port, '127.0.0.1', () => { s.end(); r(true); }); s.on('error', () => r(false)); });
    if (ok) break;
    if (proc.exitCode !== null) throw new Error(`sshd exited: ${err}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  return { port, hostPub: readFileSync(`${hostKey}.pub`, 'utf8'), proc, stop: () => proc.kill() };
}

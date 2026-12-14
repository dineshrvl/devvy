/**
 * SSH to nodes with ssh2 (pure JavaScript): host keys checked against the pinned ones (unknown keys only
 * after the user accepts the fingerprint, changed keys refused), an optional jump host (local forwarding
 * through the bastion), commands, SFTP uploads, connections to a node's own ports (the k6 API) and
 * reverse tunnels (-R) from the node back to this machine.
 */
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import type { Duplex } from 'node:stream';
import { Client, type ConnectConfig } from 'ssh2';
import { checkHostKey, hostKeyId, type KnownHostsStore, type PinnedKey } from './knownHosts';
import { secretKey, type AuthMode, type NodeConfig, type SecretStore } from './nodes';

export interface ConnectHooks {
  knownHosts: KnownHostsStore;
  secrets: SecretStore;
  /** Asked when a host key is not pinned yet: true pins it and goes on. Without it, unknown keys are refused. */
  confirmHostKey?: (host: string, key: PinnedKey) => Promise<boolean>;
  readyTimeoutMs?: number;
}

export class HostKeyError extends Error {
  constructor(message: string, public host: string, public seen: PinnedKey, public pinned?: PinnedKey) { super(message); }
}

export interface ExecResult { code: number | null; signal?: string; stdout: string; stderr: string }

export class SshConn {
  private jumpConn?: SshConn;
  private tunnels: { port: number; to: { host: string; port: number } }[] = [];
  private closed = false;
  readonly closedPromise: Promise<string>;
  private resolveClosed!: (why: string) => void;
  constructor(public client: Client, public label: string) {
    this.closedPromise = new Promise((r) => { this.resolveClosed = r; });
    client.on('close', () => { this.closed = true; this.resolveClosed('the connection closed'); });
    client.on('error', (e) => { this.resolveClosed(e.message); });
    client.on('tcp connection', (info, accept, reject) => {
      const t = this.tunnels.find((x) => x.port === info.destPort);
      if (!t) { reject(); return; }
      const ch = accept();
      const sock = net.connect(t.to.port, t.to.host);
      sock.on('error', () => ch.close());
      ch.on('error', () => sock.destroy());
      ch.pipe(sock).pipe(ch);
    });
  }

  get isClosed() { return this.closed; }
  markClosed(why: string) { this.closed = true; this.resolveClosed(why); }

  /** Run a command; stdin (if given) is written and closed. */
  exec(cmd: string, o: { stdin?: string; timeoutMs?: number } = {}): Promise<ExecResult> {
    return new Promise((resolve, reject) => {
      this.client.exec(cmd, (err, ch) => {
        if (err) { reject(err); return; }
        let stdout = '', stderr = '';
        const timer = o.timeoutMs ? setTimeout(() => { ch.close(); reject(new Error(`Timed out after ${o.timeoutMs} ms: ${this.label}`)); }, o.timeoutMs) : undefined;
        ch.on('data', (d: Buffer) => { stdout += d.toString('utf8'); });
        ch.stderr.on('data', (d: Buffer) => { stderr += d.toString('utf8'); });
        ch.on('close', (code: number | null, signal?: string) => { if (timer) clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
        ch.end(o.stdin ?? '');
      });
    });
  }

  /** Start a long command and get its channel (stdout, stderr, stdin kept open). */
  spawn(cmd: string): Promise<import('ssh2').ClientChannel> {
    return new Promise((resolve, reject) => this.client.exec(cmd, (err, ch) => (err ? reject(err) : resolve(ch))));
  }

  /** Upload bytes to a path (relative to the login's home), with a file mode. */
  put(remotePath: string, data: Buffer | string, mode = 0o600): Promise<void> {
    return new Promise((resolve, reject) => {
      this.client.sftp((err, sftp) => {
        if (err) { reject(err); return; }
        sftp.writeFile(remotePath, data, { mode }, (e) => { sftp.end(); if (e) reject(e); else resolve(); });
      });
    });
  }

  /** A TCP stream to host:port as seen from the node (local forwarding). */
  forwardOut(host: string, port: number): Promise<Duplex> {
    return new Promise((resolve, reject) => this.client.forwardOut('127.0.0.1', 0, host, port, (err, ch) => (err ? reject(err) : resolve(ch))));
  }

  /** Reverse tunnel: connections to 127.0.0.1:remotePort on the node reach host:port from this machine. */
  forwardIn(remotePort: number, to: { host: string; port: number }): Promise<number> {
    return new Promise((resolve, reject) => this.client.forwardIn('127.0.0.1', remotePort, (err, port) => {
      if (err) { reject(err); return; }
      const p = port || remotePort;
      this.tunnels.push({ port: p, to });
      resolve(p);
    }));
  }

  /** A small HTTP request to the node's 127.0.0.1:port through SSH (the k6 REST API). */
  async http(port: number, method: 'GET' | 'PATCH', path: string, body?: string): Promise<{ status: number; body: string }> {
    const s = await this.forwardOut('127.0.0.1', port);
    return new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => { s.destroy(); reject(new Error('The k6 API did not answer.')); }, 10_000);
      s.on('data', (d: Buffer) => { buf += d.toString('utf8'); });
      s.on('error', (e: Error) => { clearTimeout(timer); reject(e); });
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        try { s.end(); } catch { /* closed */ }
        const m = /^HTTP\/1\.[01] (\d{3})/.exec(buf);
        if (!m) { reject(new Error('No HTTP answer from the k6 API.')); return; }
        resolve({ status: Number(m[1]), body: buf.slice(buf.indexOf('\r\n\r\n') + 4) });
      };
      s.on('end', finish);
      s.on('close', finish);
      const b = body ?? '';
      s.write(`${method} ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(b)}\r\n\r\n${b}`);
    });
  }

  close() { try { this.client.end(); } catch { /* closed */ } this.jumpConn?.close(); }
  setJump(c: SshConn) { this.jumpConn = c; }
}

async function authConfig(auth: AuthMode, keyPath: string | undefined, secrets: SecretStore, pwKey: string, phraseKey: string): Promise<Partial<ConnectConfig>> {
  if (auth === 'agent') {
    const agent = process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : process.env.SSH_AUTH_SOCK;
    if (!agent) throw new Error('No SSH agent is running (SSH_AUTH_SOCK is not set).');
    return { agent };
  }
  if (auth === 'key') {
    const p = (keyPath ?? '').replace(/^~(?=$|\/|\\)/, os.homedir());
    const privateKey = fs.readFileSync(p);
    const passphrase = await secrets.get(phraseKey);
    return { privateKey, ...(passphrase ? { passphrase } : {}) };
  }
  const password = await secrets.get(pwKey);
  if (!password) throw new Error('No password is stored for this node.');
  return { password, tryKeyboard: false };
}

function open(label: string, host: string, port: number, user: string, auth: Partial<ConnectConfig>, hooks: ConnectHooks, sock?: Duplex): Promise<SshConn> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    const id = hostKeyId(host, port);
    let keyError: Error | null = null;
    client.on('ready', () => {
      const conn = new SshConn(client, label);
      // Through a jump host the transport is a forwarded channel: when it ends, so does this connection.
      if (sock) { const gone = () => { conn.markClosed('the connection through the jump host closed'); try { client.destroy(); } catch { /* gone */ } }; sock.once('close', gone); sock.once('end', gone); }
      resolve(conn);
    });
    client.on('error', (e) => reject(keyError ?? e));
    client.connect({
      host, port, username: user, ...auth, ...(sock ? { sock } : {}), readyTimeout: hooks.readyTimeoutMs ?? 20_000, keepaliveInterval: 10_000, keepaliveCountMax: 3,
      hostVerifier: (key: Buffer, verify: (ok: boolean) => void) => {
        const c = checkHostKey(hooks.knownHosts, id, key);
        if (c.status === 'match') { verify(true); return; }
        if (c.status === 'mismatch') {
          keyError = new HostKeyError(`The host key of ${id} has CHANGED (was ${c.pinned.fingerprint}, now ${c.key.fingerprint}). Dmeter refuses to connect: the machine may have been replaced, or someone may be intercepting the connection. If the change is expected, remove the pinned key in the node's settings and connect again.`, id, c.key, c.pinned);
          verify(false);
          return;
        }
        if (!hooks.confirmHostKey) { keyError = new HostKeyError(`The host key of ${id} (${c.key.type} ${c.key.fingerprint}) is not known yet. Pin it first (Test connection in the editor, or --accept-new-host-keys on the CLI).`, id, c.key); verify(false); return; }
        hooks.confirmHostKey(id, c.key).then(async (ok) => {
          if (ok) await hooks.knownHosts.set(id, c.key);
          else keyError = new HostKeyError(`The host key of ${id} was not accepted.`, id, c.key);
          verify(ok);
        }, () => verify(false));
      },
    } as ConnectConfig);
  });
}

/** Connect to a node (through its jump host when it has one). */
export async function connectNode(node: NodeConfig, hooks: ConnectHooks): Promise<SshConn> {
  const auth = await authConfig(node.auth, node.keyPath, hooks.secrets, secretKey(node.id, 'password'), secretKey(node.id, 'passphrase'));
  if (!node.jump) return open(node.name, node.host, node.port, node.user, auth, hooks);
  const j = node.jump;
  const jauth = await authConfig(j.auth, j.keyPath, hooks.secrets, secretKey(node.id, 'jump-password'), secretKey(node.id, 'jump-passphrase'));
  const jump = await open(`${node.name} (jump host)`, j.host, j.port, j.user, jauth, hooks);
  try {
    const sock = await jump.forwardOut(node.host, node.port);
    const conn = await open(node.name, node.host, node.port, node.user, auth, hooks, sock);
    conn.setJump(jump);
    return conn;
  } catch (e) { jump.close(); throw e; }
}

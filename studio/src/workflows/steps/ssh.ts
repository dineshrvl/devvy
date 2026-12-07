/**
 * SSH steps: run a command on a server, and upload or download a file over SFTP.
 *
 * They run on the local engine (backend/studio/ssh_routes.py: POST /studio/ssh/exec, /ssh/upload,
 * /ssh/download), so they work in the desktop app and VS Code only. Passwords and private keys come
 * from secret variables ({{env.NAME}}): the fields refuse anything else, so nothing secret is stored
 * in the workflow.
 */
import type { PortSpec, Step } from '../model';
import { coerce, isFile, makeFile, toText, type WfFile } from '../values';
import { callEngine, maybeJson } from './code';
import { choice, type SettingSpec, type StepContext, type StepKind } from './types';

const AUTH = choice(['agent', 'ssh-agent and keys in ~/.ssh'], ['password', 'Password'], ['key', 'Private key (from a secret variable)'], ['keyfile', 'Key file on this computer']);
const HOST_KEYS = choice(['accept-new', 'Trust new servers, refuse changed keys'], ['strict', 'Only servers already known']);

const CONNECTION: SettingSpec[] = [
  { id: 'host', label: 'Server', kind: 'text', placeholder: 'server.example.com' },
  { id: 'port', label: 'Port', kind: 'number', default: 22 },
  { id: 'user', label: 'User', kind: 'text', placeholder: 'deploy' },
  { id: 'auth', label: 'Sign in with', kind: 'select', choices: AUTH, default: 'agent' },
  { id: 'password', label: 'Password', kind: 'text', secret: true, placeholder: '{{env.SSH_PASSWORD}}', showIf: (s) => s.auth === 'password', help: 'Write {{env.NAME}} for a secret variable. The password is never stored in the workflow.' },
  { id: 'privateKey', label: 'Private key', kind: 'text', secret: true, placeholder: '{{env.SSH_PRIVATE_KEY}}', showIf: (s) => s.auth === 'key', help: 'A secret variable holding the whole key (-----BEGIN ... KEY-----).' },
  { id: 'keyFile', label: 'Key file', kind: 'text', placeholder: '~/.ssh/id_ed25519', showIf: (s) => s.auth === 'keyfile' },
  { id: 'passphrase', label: 'Key passphrase', kind: 'text', secret: true, placeholder: '{{env.SSH_KEY_PASSPHRASE}}', showIf: (s) => s.auth === 'key' || s.auth === 'keyfile', help: 'Only if the key has one.' },
  { id: 'knownHosts', label: 'Host keys', kind: 'select', choices: HOST_KEYS, default: 'accept-new', help: 'A server seen for the first time is remembered. If its key changes later the step stops, as that can mean someone is listening in.' },
  { id: 'timeout', label: 'Time limit', kind: 'number', default: 30, help: 'Seconds, up to 600.' },
];

const SECRET_FIELDS = ['password', 'privateKey', 'passphrase'] as const;

function validateConnection(step: Step): string[] {
  const s = step.settings;
  const errs: string[] = [];
  if (!String(s.host ?? '').trim()) errs.push('Enter the server to connect to.');
  for (const f of SECRET_FIELDS) {
    const v = String(s[f] ?? '').trim();
    if (v && !v.includes('{{')) errs.push(`Do not type the ${f === 'privateKey' ? 'private key' : f} here. Save it as a secret variable and write {{env.NAME}}.`);
  }
  if (s.auth === 'password' && !String(s.password ?? '').trim()) errs.push('Fill in the password as {{env.NAME}}.');
  if (s.auth === 'key' && !String(s.privateKey ?? '').trim()) errs.push('Fill in the private key as {{env.NAME}}.');
  if (s.auth === 'keyfile' && !String(s.keyFile ?? '').trim()) errs.push('Enter the path of the key file.');
  return errs;
}

/** The connection part of a request to the engine. */
export function target(s: Record<string, any>) {
  return {
    host: String(s.host ?? '').trim(), port: Math.round(Number(s.port) || 22), user: String(s.user ?? '').trim(),
    auth: ['password', 'key', 'keyfile', 'agent'].includes(s.auth) ? s.auth : 'agent',
    password: String(s.password ?? ''), privateKey: String(s.privateKey ?? ''), keyFile: String(s.keyFile ?? '').trim(), passphrase: String(s.passphrase ?? ''),
    knownHosts: s.knownHosts === 'strict' ? 'strict' : 'accept-new',
    timeout: Math.min(600, Math.max(1, Number(s.timeout) || 30)),
  };
}

const where = (s: Record<string, any>) => `${s.user ? `${s.user}@` : ''}${s.host}${Number(s.port) && Number(s.port) !== 22 ? `:${s.port}` : ''}`;

interface SshExecResult { stdout: string; stderr: string; exitCode: number | null; durationMs: number; timedOut: boolean; truncated: boolean }

export const sshExecStep: StepKind = {
  kind: 'ssh', label: 'SSH command', group: 'remote', icon: 'Server', needsEngine: true,
  description: 'Runs a command on a server over SSH and outputs what it printed and its exit code. The input, if connected, is sent on stdin. Runs in the desktop app and VS Code.',
  settings: [
    ...CONNECTION.slice(0, -2),
    { id: 'command', label: 'Command', kind: 'textarea', placeholder: 'uptime && df -h /\nsystemctl is-active {{inputs.service}}', help: 'Runs in the user\'s login shell on the server. {{templates}} are filled in first.' },
    { id: 'parseJson', label: 'Parse output as JSON', kind: 'toggle', default: false },
    { id: 'failOnExit', label: 'Fail on a non-zero exit code', kind: 'toggle', default: true, help: 'Off: the step succeeds and the Exit code port tells you what happened.' },
    ...CONNECTION.slice(-2),
  ],
  create: () => ({ settings: { host: '', port: 22, user: '', auth: 'agent', knownHosts: 'accept-new', command: '', parseJson: false, failOnExit: true, timeout: 30 } }),
  ports: () => ({
    inputs: [{ id: 'input', label: 'Stdin', type: 'any', hint: 'Sent to the command on stdin' }],
    outputs: [
      { id: 'output', label: 'Output', type: 'any', primary: true }, { id: 'stdout', label: 'Printed output', type: 'text' },
      { id: 'stderr', label: 'Errors', type: 'text' }, { id: 'exitCode', label: 'Exit code', type: 'number' }, { id: 'ok', label: 'Exit code 0', type: 'boolean' },
    ],
  }),
  validate: (step) => [...validateConnection(step), ...(String(step.settings.command ?? '').trim() ? [] : ['Enter the command to run.'])],
  async run(ctx) {
    const s = ctx.settings;
    const command = String(s.command ?? '');
    const t = target(s);
    ctx.log(`${where(t)} $ ${command.split('\n')[0]}${command.includes('\n') ? ' ...' : ''}`);
    const stdin = ctx.inputs.input === undefined ? null : toText(ctx.inputs.input);
    const r = await callEngine<SshExecResult>(ctx, '/studio/ssh/exec', { ...t, command, stdin }, 'The SSH command step');
    r.stdout.split(/\r?\n/).filter((l, i, a) => l || i < a.length - 1).slice(0, 200).forEach((l) => ctx.log(l));
    r.stderr.trim() && r.stderr.trim().split(/\r?\n/).slice(0, 50).forEach((l) => ctx.log(`stderr: ${l}`));
    ctx.log(`Exit code ${r.exitCode ?? 'none'} in ${r.durationMs} ms.`);
    if (r.timedOut) throw new Error(`The command was stopped after ${t.timeout} s (the time limit).`);
    if (r.exitCode !== 0 && s.failOnExit !== false) {
      const why = (r.stderr.trim() || r.stdout.trim()).split(/\r?\n/).slice(-6).join('\n');
      throw new Error(`The command ended with exit code ${r.exitCode}${why ? `: ${why}` : '.'}`);
    }
    const text = r.stdout.replace(/\r?\n$/, '');
    return { output: s.parseJson ? maybeJson(text) : text, stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode, ok: r.exitCode === 0 };
  },
};

// ---------- SFTP ----------

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64 || '');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const TYPES: Record<string, string> = { txt: 'text/plain', log: 'text/plain', csv: 'text/csv', json: 'application/json', html: 'text/html', xml: 'application/xml', md: 'text/markdown', yml: 'application/yaml', yaml: 'application/yaml', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', zip: 'application/zip', gz: 'application/gzip' };
const typeOfName = (name: string) => TYPES[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

const isUpload = (s: Record<string, any>) => s.direction !== 'download';

export const sshFileStep: StepKind = {
  kind: 'ssh-file', label: 'SSH file transfer', group: 'remote', icon: 'ArrowUpDown', needsEngine: true,
  description: 'Uploads a file to a server or downloads one from it, over SFTP. Upload sends the file or text on the Content port. Runs in the desktop app and VS Code.',
  settings: [
    { id: 'direction', label: 'Direction', kind: 'select', choices: choice(['upload', 'Upload to the server'], ['download', 'Download from the server']), default: 'upload' },
    { id: 'remotePath', label: 'Path on the server', kind: 'text', placeholder: '~/reports/report-{{now}}.csv', help: 'For upload, a path ending in / keeps the file\'s own name.' },
    { id: 'mode', label: 'Permissions', kind: 'text', placeholder: '644', showIf: (s) => isUpload(s), help: 'Optional, in octal.' },
    ...CONNECTION,
  ],
  create: () => ({ settings: { direction: 'upload', remotePath: '', mode: '', host: '', port: 22, user: '', auth: 'agent', knownHosts: 'accept-new', timeout: 30 } }),
  ports: (step) => isUpload(step.settings)
    ? { inputs: [{ id: 'content', label: 'Content', type: 'any', required: true, hint: 'A file, or text to save' }], outputs: [{ id: 'output', label: 'Result', type: 'json', primary: true, hint: '{path, size}' }] }
    : { inputs: [], outputs: [{ id: 'output', label: 'File', type: 'files', primary: true }, { id: 'text', label: 'Text', type: 'text' }, { id: 'size', label: 'Size (bytes)', type: 'number' }] } as { inputs: PortSpec[]; outputs: PortSpec[] },
  validate: (step) => [...validateConnection(step), ...(String(step.settings.remotePath ?? '').trim() ? [] : ['Enter the path on the server.'])],
  async run(ctx: StepContext) {
    const s = ctx.settings;
    const t = target(s);
    let remotePath = String(s.remotePath ?? '').trim();
    if (isUpload(s)) {
      const v = ctx.inputs.content;
      let blob: Blob, name = 'upload.txt';
      if (isFile(v) || (Array.isArray(v) && v.length && isFile(v[0]))) {
        const f = (Array.isArray(v) ? v[0] : v) as WfFile;
        if (Array.isArray(v) && v.length > 1) ctx.log(`${v.length} files given; only the first (${f.name}) is uploaded. Use a For each step to upload them all.`);
        blob = f.blob; name = f.name;
      } else {
        blob = new Blob([(await coerce(v, 'text', 'content')) as string], { type: 'text/plain' });
      }
      if (remotePath.endsWith('/')) remotePath += name;
      ctx.log(`Upload ${blob.size.toLocaleString()} bytes to ${where(t)}:${remotePath}`);
      const r = await callEngine<{ path: string; size: number }>(ctx, '/studio/ssh/upload', { ...t, remotePath, contentBase64: await toBase64(blob), mode: String(s.mode ?? '').trim() }, 'The SSH file transfer step');
      return { output: r };
    }
    ctx.log(`Download ${where(t)}:${remotePath}`);
    const r = await callEngine<{ path: string; name: string; size: number; contentBase64: string }>(ctx, '/studio/ssh/download', { ...t, remotePath }, 'The SSH file transfer step');
    const bytes = fromBase64(r.contentBase64);
    const file = makeFile(new Blob([bytes as BlobPart], { type: typeOfName(r.name) }), r.name, typeOfName(r.name));
    ctx.log(`Got ${r.size.toLocaleString()} bytes.`);
    const text = r.size <= 5 * 1024 * 1024 ? new TextDecoder().decode(bytes) : '';
    return { output: [file], text, size: r.size };
  },
};

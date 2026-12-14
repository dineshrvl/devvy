/**
 * Load nodes: machines reached over SSH that run k6 for a distributed test. The list holds no secret:
 * passwords and key passphrases live in the host's secret storage under `secretKey(node, what)`.
 */

export type AuthMode = 'agent' | 'key' | 'password';

export interface JumpHost { host: string; port: number; user: string; auth: AuthMode; keyPath?: string }

export interface NodeConfig {
  id: string;
  name: string;
  host: string;
  port: number;
  user: string;
  auth: AuthMode;
  /** Private key file (auth: key). */
  keyPath?: string;
  /** Reach the node through this bastion (SSH local forwarding). */
  jump?: JumpHost;
  labels: string[];
  /** Most VUs this node should run; also its weight when the load is split. */
  maxVUs?: number;
  /** k6 on the node (default: ~/.dmeter/bin/k6, else k6 on the PATH). */
  k6Path?: string;
}

/** What a stored secret of a node is for. */
export type SecretWhat = 'password' | 'passphrase' | 'jump-password' | 'jump-passphrase';
export const secretKey = (nodeId: string, what: SecretWhat) => `dmeter.node.${nodeId}.${what}`;

/** Storage of the node list (VS Code: global state; CLI: a JSON file). */
export interface NodeStore { list(): NodeConfig[]; save(nodes: NodeConfig[]): void | Promise<void> }

/** Secret storage (VS Code: SecretStorage; CLI: environment variables). */
export interface SecretStore { get(key: string): Promise<string | undefined>; set(key: string, value: string): Promise<void>; delete(key: string): Promise<void> }

const HOST_RE = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.?$|^\d{1,3}(?:\.\d{1,3}){3}$|^\[?[0-9A-Fa-f:.]+\]?$/;
const USER_RE = /^[A-Za-z0-9._][A-Za-z0-9._-]{0,63}$/;
/** A remote path: absolute or under ~, no shell metacharacters. */
export const REMOTE_PATH_RE = /^(~\/|\/)[A-Za-z0-9._/+@-]*$/;

export function validateNode(n: Partial<NodeConfig>): string[] {
  const e: string[] = [];
  if (!n.name?.trim()) e.push('A name is needed.');
  if (!n.host || !HOST_RE.test(n.host)) e.push('The host must be a host name or an IP address.');
  if (!Number.isInteger(n.port) || n.port! < 1 || n.port! > 65535) e.push('The port must be 1 to 65535.');
  if (!n.user || !USER_RE.test(n.user)) e.push('The user name has characters that are not allowed.');
  if (!['agent', 'key', 'password'].includes(n.auth ?? '')) e.push('Choose an authentication: agent, key file or password.');
  if (n.auth === 'key' && !n.keyPath?.trim()) e.push('Choose the private key file.');
  if (n.maxVUs !== undefined && (!Number.isInteger(n.maxVUs) || n.maxVUs < 1)) e.push('Max VUs must be a whole number above 0.');
  if (n.k6Path && !REMOTE_PATH_RE.test(n.k6Path)) e.push('The k6 path must be absolute (or start with ~/) and have no spaces or shell characters.');
  if (n.jump) {
    if (!HOST_RE.test(n.jump.host)) e.push('The jump host must be a host name or an IP address.');
    if (!Number.isInteger(n.jump.port) || n.jump.port < 1 || n.jump.port > 65535) e.push('The jump host port must be 1 to 65535.');
    if (!USER_RE.test(n.jump.user)) e.push('The jump host user name has characters that are not allowed.');
    if (!['agent', 'key', 'password'].includes(n.jump.auth)) e.push('Choose the jump host authentication.');
    if (n.jump.auth === 'key' && !n.jump.keyPath?.trim()) e.push('Choose the jump host key file.');
  }
  for (const l of n.labels ?? []) if (!/^[\w.-]{1,40}$/.test(l)) e.push(`The label "${l}" has characters that are not allowed.`);
  return e;
}

export function normalizeNode(raw: Partial<NodeConfig> & { id: string }): NodeConfig {
  return {
    id: raw.id, name: String(raw.name ?? raw.host ?? '').trim(), host: String(raw.host ?? '').trim().replace(/^\[|\]$/g, ''), port: Number(raw.port) || 22, user: String(raw.user ?? '').trim(),
    auth: (['agent', 'key', 'password'] as const).includes(raw.auth as AuthMode) ? raw.auth as AuthMode : 'agent',
    ...(raw.keyPath ? { keyPath: String(raw.keyPath) } : {}),
    ...(raw.jump?.host ? { jump: { host: String(raw.jump.host).trim(), port: Number(raw.jump.port) || 22, user: String(raw.jump.user ?? '').trim(), auth: raw.jump.auth ?? 'agent', ...(raw.jump.keyPath ? { keyPath: raw.jump.keyPath } : {}) } } : {}),
    labels: Array.isArray(raw.labels) ? raw.labels.map(String).map((s) => s.trim()).filter(Boolean) : [],
    ...(raw.maxVUs ? { maxVUs: Math.round(Number(raw.maxVUs)) } : {}),
    ...(raw.k6Path ? { k6Path: String(raw.k6Path).trim() } : {}),
  };
}

/** Nodes with any of these labels (all nodes when no label is given). */
export function nodesWithLabels(nodes: NodeConfig[], labels: string[]): NodeConfig[] {
  return labels.length ? nodes.filter((n) => n.labels.some((l) => labels.includes(l))) : nodes;
}

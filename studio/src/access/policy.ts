/**
 * Tool access by role (Pro and Enterprise feature `tool-access`): which tools a role may use on
 * this device. Pure data and rules, no React or storage; the state lives in the app store
 * (state/store.ts `access`), the admin lock in access/lock.ts, signed company policies in
 * access/signed.ts and enforcement in access/runtime.ts. See docs/guide/tool-access.md.
 *
 * A role either allows every tool, allows only the categories and tools it lists, or blocks the
 * categories and tools it lists. A tool matches when its own id or its category is listed. Settings
 * is not a tool and can never be turned off; Connections and Cloud accounts can.
 *
 * The VS Code extension mirrors `roleAllows` (extension/src/access.ts); keep them in step.
 */
export type RoleMode = 'all' | 'allow' | 'block';
export interface Role { id: string; name: string; mode: RoleMode; categories: string[]; tools: string[] }
export interface AdminLock { alg: 'PBKDF2-SHA256'; iterations: number; salt: string; hash: string }
/** A company policy signed with the company pack key, as applied on this device. */
export interface SignedPolicy {
  token: string; kid: string;
  /** The public key it verified against when it was applied; a replacement must verify against the same one. */
  key: string;
  id: string; version: number; issued: string; org?: string; name?: string;
}
export interface AccessState {
  roles: Role[];
  activeRole: string;
  lock?: AdminLock;
  signed?: SignedPolicy;
}

export const EVERYONE: Role = { id: 'everyone', name: 'Everyone', mode: 'all', categories: [], tools: [] };
export const defaultAccess = (): AccessState => ({ roles: [{ ...EVERYONE }], activeRole: EVERYONE.id });

export const POLICY_FORMAT = 'devvy-tool-policy';
export const POLICY_VERSION = 1;

/** The role in force: the active one, or the first role when the active id is gone. */
export function activeRole(a: AccessState | undefined): Role {
  if (!a?.roles?.length) return EVERYONE;
  return a.roles.find((r) => r.id === a.activeRole) ?? a.roles[0];
}

/** Whether a role may use a tool (by the tool's screen id and its category). */
export function roleAllows(role: Role, tool: { id: string; category: string; roles?: string[] }): boolean {
  // An onboarded tool may name the roles it is for (devvy-tool.json access.roles); other roles never
  // see it. A device with no roles set up (the built-in Everyone role) sees it.
  if (tool.roles?.length && role.id !== EVERYONE.id && !tool.roles.some((r) => r === role.id || r.toLowerCase() === role.name.toLowerCase())) return false;
  if (role.mode === 'all') return true;
  const listed = role.tools.includes(tool.id) || role.categories.includes(tool.category);
  return role.mode === 'allow' ? listed : !listed;
}

/** The sentence a turned-off tool shows instead of itself. */
export const blockedText = (roleName: string) => `Turned off for your role (${roleName}) by your organisation's tool policy.`;

/** A short description of what a role allows, for lists. */
export function describeRole(r: Role): string {
  const n = r.categories.length + r.tools.length;
  const what = [r.categories.length ? `${r.categories.length} categor${r.categories.length === 1 ? 'y' : 'ies'}` : '', r.tools.length ? `${r.tools.length} tool${r.tools.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
  if (r.mode === 'all') return 'Every tool';
  if (r.mode === 'allow') return n ? `Only ${what}` : 'No tools';
  return n ? `Every tool except ${what}` : 'Every tool';
}

export class PolicyFileError extends Error {
  constructor(readonly issues: string[], lead = 'This is not a valid tool policy file') {
    super(issues.length ? `${lead}:\n${issues.slice(0, 12).map((i) => `• ${i}`).join('\n')}` : `${lead}.`);
  }
}

const ROLE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const ITEM = /^[\w.@-]{1,120}$/;
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Check roles (and the active role and lock) from a file or a signed body. Adds "path: problem" lines. */
export function readPolicyBody(d: Record<string, any>, issues: string[]): { roles: Role[]; activeRole: string; lock?: AdminLock; name?: string } {
  const roles: Role[] = [];
  if (!Array.isArray(d.roles) || !d.roles.length) issues.push('roles: must be a list with at least one role');
  else {
    if (d.roles.length > 100) issues.push('roles: at most 100 roles');
    const seen = new Set<string>();
    d.roles.forEach((r: unknown, i: number) => {
      const at = `roles[${i}]`;
      if (!isObj(r)) { issues.push(`${at}: must be an object`); return; }
      const before = issues.length;
      if (typeof r.id !== 'string' || !ROLE_ID.test(r.id)) issues.push(`${at}.id: must be a lowercase slug such as "support"`);
      else if (seen.has(r.id)) issues.push(`${at}.id: "${r.id}" is used twice`);
      else seen.add(r.id);
      if (typeof r.name !== 'string' || !r.name.trim() || r.name.length > 60) issues.push(`${at}.name: must be a name of 1 to 60 characters`);
      if (!['all', 'allow', 'block'].includes(r.mode)) issues.push(`${at}.mode: must be "all", "allow" (only the listed tools) or "block" (all but the listed tools)`);
      for (const k of ['categories', 'tools'] as const) {
        if (r[k] === undefined) continue;
        if (!Array.isArray(r[k]) || r[k].length > 2000 || !r[k].every((x: unknown) => typeof x === 'string' && ITEM.test(x))) issues.push(`${at}.${k}: must be a list of ${k === 'tools' ? 'tool ids such as json-formatter' : 'category ids such as developer'}`);
      }
      if (issues.length === before) roles.push({ id: r.id, name: r.name.trim(), mode: r.mode, categories: [...new Set<string>(r.categories ?? [])], tools: [...new Set<string>(r.tools ?? [])] });
    });
  }
  let active = roles[0]?.id ?? EVERYONE.id;
  if (d.activeRole !== undefined) {
    if (typeof d.activeRole !== 'string' || !roles.some((r) => r.id === d.activeRole)) issues.push('activeRole: must be the id of one of the roles');
    else active = d.activeRole;
  }
  let lock: AdminLock | undefined;
  if (d.lock !== undefined) {
    const l = d.lock;
    if (!isObj(l) || l.alg !== 'PBKDF2-SHA256' || typeof l.iterations !== 'number' || l.iterations < 100_000 || l.iterations > 10_000_000
      || typeof l.salt !== 'string' || !/^[A-Za-z0-9_-]{16,}$/.test(l.salt) || typeof l.hash !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(l.hash)) {
      issues.push('lock: must be an admin lock exported by Devvy (PBKDF2-SHA256, at least 100,000 iterations)');
    } else lock = { alg: 'PBKDF2-SHA256', iterations: l.iterations, salt: l.salt, hash: l.hash };
  }
  const name = typeof d.name === 'string' ? d.name.slice(0, 80) : undefined;
  return { roles, activeRole: active, lock, name };
}

/** Read an exported (unsigned) policy file. Throws PolicyFileError listing every problem. */
export function parsePolicyFile(json: string): { roles: Role[]; activeRole: string; lock?: AdminLock; name?: string } {
  let d: any;
  try { d = JSON.parse(json); } catch { throw new PolicyFileError([], 'This file is not valid JSON'); }
  if (!isObj(d) || d.format !== POLICY_FORMAT) throw new PolicyFileError([`format: must be "${POLICY_FORMAT}"`], 'This is not a Devvy tool policy file');
  if (d.version !== POLICY_VERSION) throw new PolicyFileError([`version: must be ${POLICY_VERSION}`]);
  const issues: string[] = [];
  const out = readPolicyBody(d, issues);
  if (issues.length) throw new PolicyFileError(issues);
  return out;
}

/**
 * The policy as a file, to keep, to give to a team or to sign (backend/scripts/sign_toolpolicy.py).
 * The admin lock is included only when asked: it is a salted PBKDF2 hash, not the PIN, but a short
 * PIN could still be guessed from it, so use a long one if you share the file.
 */
export function exportPolicy(a: AccessState, opts: { includeLock?: boolean; name?: string } = {}): string {
  return JSON.stringify({
    format: POLICY_FORMAT, version: POLICY_VERSION, ...(opts.name ? { name: opts.name } : {}),
    roles: a.roles.map((r) => ({ id: r.id, name: r.name, mode: r.mode, categories: r.categories, tools: r.tools })),
    activeRole: activeRole(a).id,
    ...(opts.includeLock && a.lock ? { lock: a.lock } : {}),
  }, null, 2);
}

/** A slug for a new role from its name, not in `taken`. */
export function roleId(name: string, taken: string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'role';
  let id = /^[a-z0-9]/.test(base) ? base : `r-${base}`;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
}

/** Keep stored state sane (it comes from storage that may be old or edited by hand). */
export function cleanAccess(v: unknown): AccessState {
  if (!isObj(v)) return defaultAccess();
  const issues: string[] = [];
  const body = readPolicyBody(v, issues);
  if (!body.roles.length) return { ...defaultAccess(), ...(isObj(v.signed) ? { signed: v.signed as SignedPolicy } : {}) };
  return { roles: body.roles, activeRole: body.activeRole, ...(body.lock ? { lock: body.lock } : {}), ...(isObj(v.signed) && typeof v.signed.token === 'string' ? { signed: v.signed as SignedPolicy } : {}) };
}

/**
 * Enforcing tool access in the running app, and changing it.
 *
 * Where it applies: the registry hides turned-off tools from every list (sidebar, search, palette,
 * Home, workflow steps); favourites and recents skip them; a turned-off tool opened anyway (a deep
 * link, a link from another tool, an old tab, a workflow step) shows blockedText instead of itself
 * (shell/ToolHost.tsx) or fails with it. Inside VS Code the app also tells the extension the active
 * role's rule (request 'setToolAccess'), which filters its tool browser, Open Tool and Run on
 * Selection (extension/src/access.ts).
 */
import { setHiddenFilter, getTool } from '~/core/registry';
import type { Tool } from '~/core/types';
import { useStore } from '~/state/store';
import { can, useLicence } from '~/platform/license';
import { inHost, isDocumentView, request } from '~/platform/host';
import { usePacks } from '~/toolpacks/store';
import { activeRole, blockedText, defaultAccess, roleAllows, type AccessState, type Role } from './policy';
import { checkPin, makeLock } from './lock';
import { assertReplaces, verifyPolicyToken, SignedPolicyError } from './signed';

/** The role in force on this device. */
export const currentRole = (): Role => activeRole(useStore.getState().access);

/** Why a tool is turned off here (the sentence to show), or null when it may be used. */
export function blockedReason(tool: Pick<Tool, 'id' | 'category' | 'roles'> | undefined, access: AccessState = useStore.getState().access): string | null {
  if (!tool) return null;
  const role = activeRole(access);
  return roleAllows(role, tool) ? null : blockedText(role.name);
}
export const blockedById = (toolId: string): string | null => blockedReason(getTool(toolId));

/** React: the sentence for a turned-off tool, or null. Re-renders when the policy changes. */
export function useBlocked(tool: Pick<Tool, 'id' | 'category' | 'roles'> | undefined): string | null {
  const access = useStore((s) => s.access);
  return blockedReason(tool, access);
}

// ---- changing it ----

export class AccessLocked extends Error { constructor() { super('Tool access is locked. Unlock it with the admin PIN first.'); } }

/** Whether the policy may be changed in this window now: no lock, or unlocked with the PIN. */
export const unlockedNow = (s = useStore.getState()) => !s.access.lock || s.accessUnlocked;
/** Whether this device's plan includes tool access (Pro and Enterprise). */
export const accessFeature = () => can(useLicence.getState().status, 'tool-access');

function guard(opts: { roles?: boolean } = {}) {
  const s = useStore.getState();
  if (!unlockedNow(s)) throw new AccessLocked();
  if (opts.roles && s.access.signed) throw new Error('Your company\'s signed policy sets the roles on this device. Only a newer signed policy can change them.');
}

/** Replace the roles (and keep the active one if it still exists). Needs the lock open and no signed policy. */
export function saveRoles(roles: Role[]) {
  guard({ roles: true });
  const a = useStore.getState().access;
  const list = roles.length ? roles : defaultAccess().roles;
  useStore.getState().set({ access: { ...a, roles: list, activeRole: list.some((r) => r.id === a.activeRole) ? a.activeRole : list[0].id } });
}

/** Switch the device's active role. Needs the lock open and no signed policy (a signed policy fixes the role). */
export function setActiveRole(id: string) {
  guard();
  const a = useStore.getState().access;
  if (a.signed) throw new Error('Your company\'s signed policy fixes the role on this device. Only a newer signed policy can change it.');
  if (!a.roles.some((r) => r.id === id)) throw new Error('There is no such role.');
  useStore.getState().set({ access: { ...a, activeRole: id } });
}

/** Set or change the admin PIN. */
export async function setPin(pin: string) {
  guard();
  if (useStore.getState().access.signed?.token && useStore.getState().access.lock) throw new Error('The admin PIN came with your company\'s signed policy and stays with it.');
  const lock = await makeLock(pin);
  const a = useStore.getState().access;
  useStore.getState().set({ access: { ...a, lock }, accessUnlocked: false });
}

/** Remove the admin lock (needs it open). */
export function clearPin() {
  guard();
  const a = useStore.getState().access;
  if (a.signed && a.lock) throw new Error('The admin lock came with your company\'s signed policy and stays with it.');
  const { lock: _l, ...rest } = a;
  useStore.getState().set({ access: rest, accessUnlocked: false });
}

/** Open the lock for this window. Returns whether the PIN was right. */
export async function unlock(pin: string): Promise<boolean> {
  const lock = useStore.getState().access.lock;
  if (!lock) return true;
  const ok = await checkPin(lock, pin);
  if (ok) useStore.getState().set({ accessUnlocked: true });
  return ok;
}
export const lockNow = () => useStore.getState().set({ accessUnlocked: false });

/** Apply an exported policy file's roles (and its lock, if the device has none). */
export function applyPolicy(p: { roles: Role[]; activeRole: string; lock?: AccessState['lock'] }) {
  guard({ roles: true });
  const a = useStore.getState().access;
  useStore.getState().set({ access: { ...a, roles: p.roles, activeRole: p.activeRole, ...(a.lock ? {} : p.lock ? { lock: p.lock } : {}) }, ...(!a.lock && p.lock ? { accessUnlocked: false } : {}) });
}

/** Back to one role, Everyone, with no lock (the way out on any plan). Needs the lock open; not with a signed policy. */
export function resetAccess() {
  guard({ roles: true });
  useStore.getState().set({ access: defaultAccess(), accessUnlocked: false });
}

/**
 * Apply a company policy signed with a company pack key added on this device (Enterprise). It is
 * applied locked; a signed policy already in force is replaced only by a newer edition signed with
 * the same key (the lock does not need to be open for that).
 */
export async function applySignedPolicy(token: string) {
  if (!can(useLicence.getState().status, 'custom-tools')) throw new SignedPolicyError('Signed company policies need Devvy Studio Enterprise.');
  const v = await verifyPolicyToken(token, usePacks.getState().orgKeys);
  const a = useStore.getState().access;
  if (a.signed) assertReplaces(a.signed, v.meta);
  else if (!unlockedNow()) throw new AccessLocked();
  useStore.getState().set({ access: { roles: v.roles, activeRole: v.activeRole, ...(v.lock ? { lock: v.lock } : a.lock ? { lock: a.lock } : {}), signed: v.meta }, accessUnlocked: false });
  return v.meta;
}

/** Take the signed policy off (needs the admin lock open; with no lock, it stays until replaced). */
export function removeSignedPolicy() {
  const a = useStore.getState().access;
  if (!a.signed) return;
  if (!a.lock) throw new Error('A company policy without an admin lock can only be replaced by a newer signed edition.');
  if (!unlockedNow()) throw new AccessLocked();
  useStore.getState().set({ access: { ...defaultAccess(), lock: a.lock } });
}

/**
 * At start: check the stored signed policy again with the key it was applied with, and take the
 * roles and the active role from the token itself, so changes made in storage do not count. If it no longer verifies, the
 * stored roles stay in force and Settings says so.
 */
export async function recheckSigned(): Promise<'none' | 'ok' | 'invalid'> {
  const a = useStore.getState().access;
  if (!a.signed) return 'none';
  try {
    const v = await verifyPolicyToken(a.signed.token, { [a.signed.kid]: a.signed.key });
    // The active role too comes from the token: a role switched in storage does not count.
    useStore.getState().set({ access: { roles: v.roles, activeRole: v.activeRole, ...(v.lock ? { lock: v.lock } : a.lock ? { lock: a.lock } : {}), signed: v.meta } });
    return 'ok';
  } catch { return 'invalid'; }
}

// ---- wiring ----

/** What the VS Code extension gets: the active role's rule (extension/src/access.ts). */
export const hostRule = (a: AccessState) => { const r = activeRole(a); return { role: { id: r.id, name: r.name, mode: r.mode, categories: r.categories, tools: r.tools } }; };

let installed = false;
/** Hide turned-off tools from lists, keep the editor extension told, and re-check a signed policy. Call once at start. */
export function installAccess() {
  if (installed) return;
  installed = true;
  setHiddenFilter((t) => !roleAllows(currentRole(), t));
  const tell = () => {
    if (!inHost() || isDocumentView()) return; // a document editor keeps no saved state of its own
    void request('setToolAccess', hostRule(useStore.getState().access)).catch(() => undefined);
  };
  let prev = useStore.getState().access;
  useStore.subscribe((s) => { if (s.access !== prev) { prev = s.access; tell(); } });
  const start = () => { tell(); void recheckSigned(); };
  if (useStore.persist?.hasHydrated?.()) start(); else useStore.persist?.onFinishHydration?.(start);
}

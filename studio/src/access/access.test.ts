/**
 * Tool access by role: evaluation, the policy file, the admin lock, signed company policies and
 * enforcement in lists and when a tool is opened anyway.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { getTool, isListed, listedTools, searchEntries, allTools } from '~/core/registry';
import { useStore } from '~/state/store';
import { useLicence, type LicenceStatus } from '~/platform/license';
import { usePacks } from '~/toolpacks/store';
import { appCatalog } from '~/workflows/host';
import { activeRole, blockedText, cleanAccess, defaultAccess, describeRole, exportPolicy, parsePolicyFile, roleAllows, roleId, type Role } from './policy';
import { checkPin, makeLock } from './lock';
import { assertReplaces, POLICY_CONTEXT, verifyPolicyToken } from './signed';
import pyFixture from './fixtures/python-signed-policy.json';
import { AccessLocked, applyPolicy, applySignedPolicy, blockedById, blockedReason, clearPin, hostRule, installAccess, recheckSigned, removeSignedPolicy, resetAccess, saveRoles, setActiveRole, setPin, unlock } from './runtime';

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function keypair() {
  const kp = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  return { priv: kp.privateKey, pub: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))) };
}
async function sign(body: object, priv: CryptoKey, context = POLICY_CONTEXT) {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const msg = new Uint8Array([...new TextEncoder().encode(context), ...bytes]);
  return `${b64u(bytes)}.${b64u(new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, priv, msg)))}`;
}
const status = (plan: 'community' | 'pro' | 'enterprise') => ({ plan, pro: plan !== 'community', enterprise: plan === 'enterprise', activated: plan !== 'community' } as unknown as LicenceStatus);
const role = (over: Partial<Role>): Role => ({ id: 'r', name: 'R', mode: 'all', categories: [], tools: [], ...over });
const support = role({ id: 'support', name: 'Support', mode: 'block', categories: ['security'], tools: ['json-tools'] });
const body = (over: Record<string, unknown> = {}) => ({ typ: 'toolpolicy', kid: 'acme-1', id: 'acme-policy', version: 1, issued: '2026-12-01', org: 'Acme', name: 'Acme tools', roles: [{ id: 'staff', name: 'Staff', mode: 'allow', categories: ['text'], tools: [] }], activeRole: 'staff', ...over });

beforeEach(() => {
  localStorage.clear();
  useStore.setState({ access: defaultAccess(), accessUnlocked: false });
  useLicence.setState({ status: status('pro') });
  usePacks.setState({ orgKeys: {} });
});

describe('evaluation', () => {
  const json = { id: 'json-tools', category: 'developer' }, hash = { id: 'hash', category: 'security' }, text = { id: 'case', category: 'text' };
  it('Everyone may use every tool', () => {
    expect([json, hash, text].every((t) => roleAllows(defaultAccess().roles[0], t))).toBe(true);
    expect(describeRole(defaultAccess().roles[0])).toBe('Every tool');
  });
  it('"block" turns off the listed categories and tools, the rest stays', () => {
    expect(roleAllows(support, json)).toBe(false);
    expect(roleAllows(support, hash)).toBe(false);
    expect(roleAllows(support, text)).toBe(true);
    expect(describeRole(support)).toBe('Every tool except 1 category and 1 tool');
  });
  it('"allow" keeps only the listed categories and tools', () => {
    const r = role({ mode: 'allow', categories: ['text'], tools: ['hash'] });
    expect(roleAllows(r, text)).toBe(true);
    expect(roleAllows(r, hash)).toBe(true);
    expect(roleAllows(r, json)).toBe(false);
    expect(describeRole(role({ mode: 'allow' }))).toBe('No tools');
  });
  it('falls back to the first role when the active one is gone', () => {
    expect(activeRole({ roles: [support], activeRole: 'gone' }).id).toBe('support');
    expect(activeRole(undefined).id).toBe('everyone');
  });
  it('makes role ids from names', () => {
    expect(roleId('Support desk', [])).toBe('support-desk');
    expect(roleId('Support desk', ['support-desk'])).toBe('support-desk-2');
    expect(roleId('***', [])).toBe('role');
  });
});

describe('policy file', () => {
  it('round-trips, with the lock only when asked', async () => {
    const lock = await makeLock('1234', 100_000);
    const a = { roles: [defaultAccess().roles[0], support], activeRole: 'support', lock };
    expect(JSON.parse(exportPolicy(a))).not.toHaveProperty('lock');
    const back = parsePolicyFile(exportPolicy(a, { includeLock: true }));
    expect(back.roles).toEqual(a.roles);
    expect(back.activeRole).toBe('support');
    expect(back.lock).toEqual(lock);
  });
  it('lists every problem', () => {
    const bad = JSON.stringify({ format: 'devvy-tool-policy', version: 1, roles: [{ id: 'A b', name: '', mode: 'some' }, { id: 'x', name: 'X', mode: 'block', tools: [1] }], activeRole: 'nobody', lock: { alg: 'md5' } });
    let issues: string[] = [];
    try { parsePolicyFile(bad); } catch (e) { issues = (e as { issues: string[] }).issues; }
    expect(issues).toEqual(expect.arrayContaining([
      'roles[0].id: must be a lowercase slug such as "support"', 'roles[0].name: must be a name of 1 to 60 characters',
      expect.stringMatching(/^roles\[0\]\.mode:/), expect.stringMatching(/^roles\[1\]\.tools:/),
      'activeRole: must be the id of one of the roles', expect.stringMatching(/^lock:/),
    ]));
    expect(() => parsePolicyFile('{"format":"x"}')).toThrow(/not a Devvy tool policy file/);
  });
  it('keeps stored state sane', () => {
    expect(cleanAccess(null)).toEqual(defaultAccess());
    expect(cleanAccess({ roles: 'x' })).toEqual(defaultAccess());
    expect(cleanAccess({ roles: [support], activeRole: 'support' })).toEqual({ roles: [support], activeRole: 'support' });
  });
});

describe('admin lock', () => {
  it('keeps only a salted PBKDF2 hash and checks the PIN', async () => {
    const a = await makeLock('correct horse', 100_000), b = await makeLock('correct horse', 100_000);
    expect(a.alg).toBe('PBKDF2-SHA256');
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(JSON.stringify(a)).not.toContain('correct horse');
    expect(await checkPin(a, 'correct horse')).toBe(true);
    expect(await checkPin(a, 'Correct horse')).toBe(false);
    expect(await checkPin(a, '')).toBe(false);
    await expect(makeLock('12')).rejects.toThrow('at least 4');
  });
  it('needs the PIN to change roles or the active role, until unlocked', async () => {
    saveRoles([defaultAccess().roles[0], support]);
    await setPin('2468');
    expect(useStore.getState().access.lock).toBeTruthy();
    expect(() => setActiveRole('support')).toThrow(AccessLocked);
    expect(() => saveRoles([support])).toThrow(AccessLocked);
    expect(() => resetAccess()).toThrow(AccessLocked);
    expect(await unlock('0000')).toBe(false);
    expect(await unlock('2468')).toBe(true);
    setActiveRole('support');
    expect(activeRole(useStore.getState().access).id).toBe('support');
    clearPin();
    expect(useStore.getState().access.lock).toBeUndefined();
  });
  it('another window\'s state never opens the lock here', async () => {
    await setPin('2468');
    await unlock('2468');
    const other = await makeLock('9999', 100_000);
    const persisted = { state: { access: { ...useStore.getState().access, lock: other } }, version: 1 };
    localStorage.setItem('devvy-studio-v2', JSON.stringify(persisted));
    await useStore.persist.rehydrate();
    expect(useStore.getState().accessUnlocked).toBe(false);
  });
});

describe('signed company policy', () => {
  it('verifies against an added company key, and refuses altered, unknown or wrong-context tokens', async () => {
    const k = await keypair(), other = await keypair();
    const token = await sign(body(), k.priv);
    const v = await verifyPolicyToken(token, { 'acme-1': k.pub });
    expect(v.meta).toMatchObject({ kid: 'acme-1', key: k.pub, id: 'acme-policy', version: 1, org: 'Acme', name: 'Acme tools' });
    expect(v.roles[0].id).toBe('staff');
    await expect(verifyPolicyToken(token, {})).rejects.toThrow(/not added on this device/);
    await expect(verifyPolicyToken(token, { 'acme-1': other.pub })).rejects.toThrow(/altered or is not genuine/);
    const [b, s] = token.split('.');
    const tampered = b64u(new TextEncoder().encode(JSON.stringify(body({ roles: [{ id: 'staff', name: 'Staff', mode: 'all' }] }))));
    await expect(verifyPolicyToken(`${tampered}.${s}`, { 'acme-1': k.pub })).rejects.toThrow(/altered/);
    await expect(verifyPolicyToken(await sign(body(), k.priv, 'devvy-studio-toolpack-v1.'), { 'acme-1': k.pub })).rejects.toThrow(/altered/);
    await expect(verifyPolicyToken(await sign(body({ typ: 'toolpack' }), k.priv), { 'acme-1': k.pub })).rejects.toThrow(/not a signed tool policy/);
    await expect(verifyPolicyToken(await sign(body({ version: 0 }), k.priv), { 'acme-1': k.pub })).rejects.toThrow(/version/);
    expect(b).toBeTruthy();
  });
  it('accepts a policy signed by backend/scripts/sign_toolpolicy.py', async () => {
    const v = await verifyPolicyToken(pyFixture.token, { [pyFixture.kid]: pyFixture.publicKey });
    expect(v.meta).toMatchObject({ id: 'acme-tools', version: 2, org: 'Acme', issued: '2026-12-08' });
    expect(v.activeRole).toBe('support');
    expect(v.roles[1]).toMatchObject({ id: 'support', mode: 'block', categories: ['security'], tools: ['jwt'] });
  });
  it('is replaced only by a newer edition of the same policy, signed with the same key', () => {
    const cur = { token: 't', kid: 'acme-1', key: 'K', id: 'p', version: 2, issued: '2026-12-01' };
    expect(() => assertReplaces(cur, { ...cur, version: 3 })).not.toThrow();
    expect(() => assertReplaces(cur, { ...cur, version: 2 })).toThrow(/not newer/);
    expect(() => assertReplaces(cur, { ...cur, version: 3, kid: 'other' })).toThrow(/same key/);
    expect(() => assertReplaces(cur, { ...cur, version: 3, key: 'K2' })).toThrow(/same key/);
    expect(() => assertReplaces(cur, { ...cur, version: 3, id: 'q' })).toThrow(/different policy/);
  });
  it('applies locked on Enterprise: roles fixed, active role fixed without a lock, replaced only by newer', async () => {
    const k = await keypair();
    usePacks.setState({ orgKeys: { 'acme-1': k.pub } });
    useLicence.setState({ status: status('pro') });
    await expect(applySignedPolicy(await sign(body(), k.priv))).rejects.toThrow(/Enterprise/);
    useLicence.setState({ status: status('enterprise') });
    await applySignedPolicy(await sign(body(), k.priv));
    const a = useStore.getState().access;
    expect(a.signed?.version).toBe(1);
    expect(activeRole(a).id).toBe('staff');
    expect(() => saveRoles([support])).toThrow(/signed policy/);
    expect(() => applyPolicy({ roles: [support], activeRole: 'support' })).toThrow(/signed policy/);
    expect(() => setActiveRole('staff')).toThrow(/fixes the role/);
    expect(() => resetAccess()).toThrow(/signed policy/);
    expect(() => removeSignedPolicy()).toThrow(/newer signed edition/);
    await expect(applySignedPolicy(await sign(body(), k.priv))).rejects.toThrow(/not newer/);
    await applySignedPolicy(await sign(body({ version: 2, roles: [{ id: 'staff', name: 'Staff', mode: 'block', tools: ['hash'] }] }), k.priv));
    expect(useStore.getState().access.signed?.version).toBe(2);
    // Roles edited in storage do not count: the token is checked again at start.
    useStore.setState({ access: { ...useStore.getState().access, roles: [{ ...defaultAccess().roles[0], id: 'staff' }] } });
    expect(await recheckSigned()).toBe('ok');
    expect(activeRole(useStore.getState().access).mode).toBe('block');
  });
  it('with a lock in the policy, the role stays fixed and the PIN can remove the policy', async () => {
    const k = await keypair();
    usePacks.setState({ orgKeys: { 'acme-1': k.pub } });
    useLicence.setState({ status: status('enterprise') });
    const lock = await makeLock('1357', 100_000);
    await applySignedPolicy(await sign(body({ lock, roles: [{ id: 'staff', name: 'Staff', mode: 'all' }, { id: 'it', name: 'IT', mode: 'all' }] }), k.priv));
    expect(() => setActiveRole('it')).toThrow(AccessLocked);
    await expect(setPin('0000')).rejects.toThrow(AccessLocked);
    await unlock('1357');
    expect(() => setActiveRole('it')).toThrow(/fixes the role/);
    // A role switched in storage is put back from the token at start.
    useStore.setState({ access: { ...useStore.getState().access, activeRole: 'it' } });
    expect(await recheckSigned()).toBe('ok');
    expect(useStore.getState().access.activeRole).toBe('staff');
    await expect(setPin('0000')).rejects.toThrow(/came with your company/);
    removeSignedPolicy();
    expect(useStore.getState().access.signed).toBeUndefined();
    expect(useStore.getState().access.lock).toEqual(lock);
  });
});

describe('enforcement', () => {
  it('hides turned-off tools from lists and search, but still finds them to say why', () => {
    installAccess();
    // Settings pages kept for old links and mobile-only screens are never listed on the desktop.
    const total = allTools().filter((t) => !t.unlisted && !t.mobileOnly).length;
    expect(listedTools()).toHaveLength(total);
    saveRoles([support]);
    expect(isListed(getTool('json-tools')!)).toBe(false);
    expect(listedTools().some((t) => t.category === 'security')).toBe(false);
    expect(listedTools().length).toBeLessThan(total);
    expect(searchEntries('json format').some((e) => e.tool.id === 'json-tools')).toBe(false);
    expect(getTool('json-tools')).toBeTruthy();
    expect(blockedById('json-tools')).toBe(blockedText('Support'));
    expect(blockedText('Support')).toBe("Turned off for your role (Support) by your organisation's tool policy.");
    expect(blockedReason(getTool('case-tools'))).toBeNull();
  });
  it('refuses a turned-off tool as a workflow step', () => {
    saveRoles([support]);
    expect(appCatalog.blocked?.('json-tools')).toMatch(/Turned off for your role \(Support\)/);
    expect(appCatalog.blocked?.('case-converter')).toBeNull();
  });
  it('gives the editor extension the active role\'s rule', () => {
    saveRoles([support]);
    expect(hostRule(useStore.getState().access)).toEqual({ role: { id: 'support', name: 'Support', mode: 'block', categories: ['security'], tools: ['json-tools'] } });
  });
});

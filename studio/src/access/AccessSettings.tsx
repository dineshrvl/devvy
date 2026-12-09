/**
 * Settings > Tool access: roles, what each may use, the device's active role, the admin lock, and
 * export or import of the policy (a signed company policy on Enterprise). Shown in VS Code's Settings
 * tab (section `access`) and in the app's Settings dialog.
 */
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { allTools } from '~/core/registry';
import type { Tool } from '~/core/types';
import { categoryList } from '~/platform/edition';
import { useStore } from '~/state/store';
import { Badge, Button, Icon, IconButton, Segmented, Select, TextInput } from '~/components/ui';
import { cn, downloadText } from '~/lib/util';
import { can, requireFeature, useLicence } from '~/platform/license';
import { activeRole, describeRole, exportPolicy, parsePolicyFile, roleAllows, roleId, type Role, type RoleMode } from './policy';
import { applyPolicy, applySignedPolicy, clearPin, lockNow, removeSignedPolicy, resetAccess, saveRoles, setActiveRole, setPin, unlock } from './runtime';
import { MIN_PIN } from './lock';
import { askConfirm } from '~/components/ask';

const MODES: { value: RoleMode; label: string }[] = [
  { value: 'all', label: 'Every tool' }, { value: 'allow', label: 'Only these' }, { value: 'block', label: 'All except these' },
];
export const LOCK_DISCLAIMER = 'The admin lock deters casual changes on this device. It is not a security boundary against someone with full control of the device, who can clear or edit the app\'s storage.';

const run = async (fn: () => unknown | Promise<unknown>, ok?: string) => {
  try { await fn(); if (ok) toast.success(ok); return true; } catch (e) { toast.error((e as Error).message); return false; }
};

export function AccessSettings() {
  const access = useStore((s) => s.access);
  const unlocked = useStore((s) => s.accessUnlocked);
  const status = useLicence((s) => s.status);
  const feature = can(status, 'tool-access');
  const enterprise = can(status, 'custom-tools');
  const open = !access.lock || unlocked;
  const signed = access.signed;
  const editable = feature && open && !signed;
  const role = activeRole(access);
  const [editing, setEditing] = useState<string | null>(null);
  const [pin, setPinText] = useState('');
  const [newPin, setNewPin] = useState('');
  const [withLock, setWithLock] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const onImport = async (f?: File) => {
    if (!f) return;
    const text = (await f.text()).trim();
    if (text.startsWith('{')) await run(() => applyPolicy(parsePolicyFile(text)), 'Tool policy imported.');
    else await run(async () => { const m = await applySignedPolicy(text); toast.success(`Company policy "${m.name ?? m.id}" version ${m.version} applied, locked.`); });
  };
  const addRole = () => {
    const id = roleId('New role', access.roles.map((r) => r.id));
    void run(() => saveRoles([...access.roles, { id, name: 'New role', mode: 'block', categories: [], tools: [] }]));
    setEditing(id);
  };
  const updateRole = (id: string, p: Partial<Role>) => void run(() => saveRoles(access.roles.map((r) => (r.id === id ? { ...r, ...p } : r))));

  return (
    <div className="space-y-4">
      {!feature && (
        <div role="note" className="rounded-lg border border-accent/30 bg-accent/10 p-3 text-xs text-fg">
          <div className="font-medium">Tool access by role is part of Pro and Enterprise</div>
          <div className="mt-1 text-2xs text-fg-muted">Turn tools off for a role on this device, lock the policy with an admin PIN, and share it as a file. Enterprise can sign it with the company key so it is applied locked.</div>
          <Button variant="primary" className="mt-2" onClick={() => requireFeature('tool-access')}><Icon name="Sparkles" size={12} />Get Pro</Button>
        </div>
      )}

      {signed && (
        <div role="status" className="rounded-lg border border-info/30 bg-info/10 p-3 text-xs text-fg">
          <div className="flex items-center gap-2 font-medium"><Icon name="BadgeCheck" size={14} className="text-info" />Company policy{signed.org ? ` from ${signed.org}` : ''}: {signed.name ?? signed.id}</div>
          <div className="mt-1 text-2xs text-fg-muted">Version {signed.version}, issued {signed.issued}, signed with the company key "{signed.kid}". Its roles cannot be changed on this device; only a newer edition signed with the same key replaces it.</div>
          {access.lock && open && <Button variant="ghost" className="mt-1.5" onClick={() => { void askConfirm({ title: 'Remove the company policy from this device?', body: 'Every tool becomes available again.', confirmLabel: 'Remove', danger: true }).then((ok) => { if (ok) void run(removeSignedPolicy, 'Company policy removed.'); }); }}>Remove company policy</Button>}
        </div>
      )}

      <section aria-label="Admin lock" className="rounded-lg border border-line p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-fg"><Icon name={access.lock ? (open ? 'LockOpen' : 'Lock') : 'LockOpen'} size={14} className={access.lock && !open ? 'text-warn' : 'text-fg-subtle'} />
              Admin lock <Badge tone={access.lock ? (open ? 'info' : 'warn') : 'muted'}>{access.lock ? (open ? 'Unlocked' : 'Locked') : 'Off'}</Badge></div>
            <div className="mt-0.5 text-2xs text-fg-subtle">{access.lock ? 'Changing the roles or the active role needs the admin PIN.' : 'Anyone using this device can change the roles and the active role.'}</div>
          </div>
          {access.lock && open && <Button onClick={lockNow}><Icon name="Lock" size={12} />Lock now</Button>}
        </div>
        {access.lock && !open && (
          <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); void unlock(pin).then((ok) => { setPinText(''); if (!ok) toast.error('That PIN is not right.'); }); }}>
            <TextInput type="password" aria-label="Admin PIN" placeholder="Admin PIN or password" value={pin} onChange={(e) => setPinText(e.target.value)} autoComplete="off" />
            <Button variant="primary" type="submit">Unlock</Button>
          </form>
        )}
        {feature && open && !(signed && access.lock) && (
          <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); void run(() => setPin(newPin), access.lock ? 'Admin PIN changed. Tool access is locked.' : 'Admin lock set. Tool access is locked.').then((ok) => { if (ok) setNewPin(''); }); }}>
            <TextInput type="password" aria-label="New admin PIN" placeholder={`${access.lock ? 'New' : 'Set an'} admin PIN or password (${MIN_PIN}+ characters)`} value={newPin} onChange={(e) => setNewPin(e.target.value)} autoComplete="new-password" />
            <Button type="submit" disabled={newPin.length < MIN_PIN}>{access.lock ? 'Change PIN' : 'Set PIN'}</Button>
            {access.lock && <Button variant="ghost" onClick={() => void run(clearPin, 'Admin lock removed.')}>Remove lock</Button>}
          </form>
        )}
        <p className="mt-2 text-2xs leading-4 text-fg-subtle">{LOCK_DISCLAIMER} The PIN is kept only as a salted hash (PBKDF2-SHA256), on this device.</p>
      </section>

      <section aria-label="Active role" className="flex items-center justify-between gap-4">
        <div className="min-w-0"><div className="text-xs font-medium text-fg">Active role on this device</div><div className="truncate text-2xs text-fg-subtle">{describeRole(role)}.</div></div>
        <div className="w-48 shrink-0">
          {feature && open && !signed
            ? <Select value={role.id} onChange={(v) => void run(() => setActiveRole(v))} choices={access.roles.map((r) => ({ value: r.id, label: r.name }))} />
            : <div className="flex h-7 items-center justify-end gap-1.5 text-xs text-fg"><Icon name="UserRound" size={13} className="text-fg-subtle" />{role.name}</div>}
        </div>
      </section>

      <section aria-label="Roles">
        <div className="mb-2 flex items-center justify-between">
          <div className="eyebrow">Roles</div>
          {editable && <Button onClick={addRole}><Icon name="Plus" size={12} />Add role</Button>}
        </div>
        <div className="space-y-1.5">
          {access.roles.map((r) => (
            <div key={r.id} className={cn('rounded-lg border', r.id === role.id ? 'border-accent/40' : 'border-line')}>
              <div className="flex items-center gap-2 px-2.5 py-2">
                <Icon name="UsersRound" size={14} className="shrink-0 text-fg-subtle" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-fg">{r.name}{r.id === role.id && <Badge tone="accent">Active</Badge>}</div>
                  <div className="truncate text-2xs text-fg-subtle">{describeRole(r)}</div>
                </div>
                {editable && <IconButton label={editing === r.id ? 'Done' : `Edit ${r.name}`} icon={editing === r.id ? 'Check' : 'Pencil'} onClick={() => setEditing(editing === r.id ? null : r.id)} />}
                {editable && access.roles.length > 1 && <IconButton label={`Delete ${r.name}`} icon="Trash2" onClick={() => { void askConfirm({ title: `Delete the role "${r.name}"?`, confirmLabel: 'Delete', danger: true }).then((ok) => { if (ok) void run(() => saveRoles(access.roles.filter((x) => x.id !== r.id))); }); }} />}
              </div>
              {editable && editing === r.id && <RoleEditor role={r} onChange={(p) => updateRole(r.id, p)} />}
            </div>
          ))}
        </div>
      </section>

      <section aria-label="Share the policy" className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
        <Button onClick={() => downloadText(exportPolicy(access, { includeLock: withLock }), 'devvy-tool-policy.json', 'application/json')}><Icon name="Download" size={13} />Export policy</Button>
        <Button disabled={!feature || (!open && !signed)} onClick={() => file.current?.click()} title={enterprise ? 'A policy file, or a company policy signed with your company pack key' : 'A policy file exported from Devvy'}><Icon name="Upload" size={13} />Import policy</Button>
        {access.lock && <label className="flex items-center gap-1.5 text-2xs text-fg-muted"><input type="checkbox" checked={withLock} onChange={(e) => setWithLock(e.target.checked)} className="accent-[rgb(var(--accent))]" />Include the admin lock (its hash, not the PIN)</label>}
        {!signed && open && (access.roles.length > 1 || access.roles[0]?.mode !== 'all' || access.lock) && <Button variant="danger" className="ml-auto" onClick={() => { void askConfirm({ title: 'Go back to one role, Everyone, with every tool and no admin lock?', confirmLabel: 'Reset', danger: true }).then((ok) => { if (ok) void run(resetAccess, 'Tool access reset.'); }); }}>Reset</Button>}
        <input ref={file} type="file" hidden aria-label="Tool policy to import" accept=".json,.devvypolicy,application/json,text/plain" onChange={(e) => { void onImport(e.target.files?.[0]); e.target.value = ''; }} />
        <p className="w-full text-2xs leading-4 text-fg-subtle">The policy is stored on this device only. To give a team the same policy, export it and import it on each device{enterprise ? ', or sign it with your company pack key (backend/scripts/sign_toolpolicy.py) so it is applied locked and only a newer signed edition can replace it' : ''}.</p>
      </section>
    </div>
  );
}

/** What one role may use: every tool, only the picked ones, or all but the picked ones. */
export function RoleEditor({ role, onChange }: { role: Role; onChange: (p: Partial<Role>) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string[]>([]);
  const tools = useMemo(() => allTools(), []);
  const byCat = useMemo(() => categoryList().map((c) => ({ c, tools: tools.filter((t) => t.category === c.id).sort((a, b) => a.name.localeCompare(b.name)) })).filter((g) => g.tools.length), [tools]);
  const needle = q.trim().toLowerCase();
  const match = (t: Tool) => !needle || t.name.toLowerCase().includes(needle) || t.id.includes(needle);
  const toggle = (list: 'categories' | 'tools', id: string, on: boolean) => onChange({ [list]: on ? [...role[list], id] : role[list].filter((x) => x !== id) });
  const verb = role.mode === 'allow' ? 'Allowed' : 'Turned off';
  return (
    <div className="space-y-2 border-t border-line p-2.5">
      <div className="flex gap-2">
        <TextInput aria-label="Role name" value={role.name} onChange={(e) => onChange({ name: e.target.value.slice(0, 60) })} />
        <Segmented value={role.mode} onChange={(v) => onChange({ mode: v })} items={MODES} />
      </div>
      {role.mode === 'all' ? <div className="text-2xs text-fg-subtle">This role may use every tool. Pick "Only these" or "All except these" to choose categories and tools.</div> : (<>
        <div className="text-2xs text-fg-subtle">{role.mode === 'allow' ? 'Tick what this role may use. Everything else is turned off.' : 'Tick what to turn off for this role. Everything else stays available.'} A ticked category covers all its tools, including new ones.</div>
        <div className="relative">
          <Icon name="Search" size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <TextInput aria-label="Search tools" className="pl-7" placeholder="Search tools" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="max-h-[320px] overflow-auto rounded-md border border-line scroll-thin" role="group" aria-label={`${verb} categories and tools`}>
          {byCat.map(({ c, tools: list }) => {
            const shown = list.filter(match);
            if (needle && !shown.length) return null;
            const catOn = role.categories.includes(c.id);
            const expanded = !!needle || open.includes(c.id);
            return (
              <div key={c.id} className="border-b border-line last:border-0">
                <div className="flex h-8 items-center gap-2 px-2">
                  <input type="checkbox" aria-label={`${c.name} (category)`} checked={catOn} onChange={(e) => toggle('categories', c.id, e.target.checked)} className="accent-[rgb(var(--accent))]" />
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs text-fg" onClick={() => setOpen((o) => (o.includes(c.id) ? o.filter((x) => x !== c.id) : [...o, c.id]))} aria-expanded={expanded}>
                    <Icon name="ChevronRight" size={12} className={cn('text-fg-subtle transition-transform', expanded && 'rotate-90')} />
                    <span className="truncate">{c.name}</span><span className="font-mono text-[10px] text-fg-subtle">{list.length}</span>
                    {role.tools.some((t) => list.some((x) => x.id === t)) && <span className="text-[10px] text-accent">{list.filter((x) => role.tools.includes(x.id)).length} picked</span>}
                  </button>
                </div>
                {expanded && <div className="pb-1 pl-7">
                  {shown.map((t) => (
                    <label key={t.id} className={cn('flex h-6 items-center gap-2 text-xs', catOn ? 'text-fg-subtle' : 'text-fg-muted')}>
                      <input type="checkbox" checked={catOn || role.tools.includes(t.id)} disabled={catOn} onChange={(e) => toggle('tools', t.id, e.target.checked)} className="accent-[rgb(var(--accent))]" />
                      <span className="truncate">{t.name}</span>
                      {!roleAllows(role, t) && <Icon name="ShieldOff" size={11} className="shrink-0 text-warn" aria-label="Turned off" />}
                    </label>
                  ))}
                </div>}
              </div>
            );
          })}
        </div>
      </>)}
    </div>
  );
}

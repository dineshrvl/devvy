import { useState } from 'react';
import { toast } from 'sonner';
import { FREE_PITCH, PLAN_NAMES, PRO_PITCH, planOf, supportEnded, useLicence, useUpgrade } from '~/platform/license';
import { useStore } from '~/state/store';
import { Badge, Button, Icon, TextInput } from '~/components/ui';
import type { Tool } from '~/core/types';
import { askConfirm } from '~/components/ask';
import { hidesDevvy, productName, shortName } from '~/platform/edition';

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');

/** Format as the user types: DVY-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX */
function tidyKey(raw: string): string {
  let s = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.startsWith('DVY')) s = s.slice(3);
  s = s.slice(0, 25);
  const groups = s.match(/.{1,5}/g) ?? [];
  return groups.length ? `DVY-${groups.join('-')}` : raw.toUpperCase().slice(0, 3);
}

/** Settings > Licence: edition, activation, device, support period. */
export function LicencePanel() {
  const { status, busy, activate, deactivate, refresh } = useLicence();
  const backendUp = useStore((s) => s.backendUp);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setError('');
    try { await fn(); toast.success(ok); } catch (e) { setError((e as Error).message); }
  };
  const lic = status?.licence;
  const ended = supportEnded(status);
  const plan = planOf(status);
  const openUpgrade = useUpgrade((x) => x.open);

  return (
    <div className="rounded-xl border border-line">
      <div className="flex items-center gap-2.5 border-b border-line px-3 py-2.5">
        <Icon name={status?.pro ? 'BadgeCheck' : 'KeyRound'} size={16} className={status?.pro ? 'text-accent' : 'text-fg-subtle'} />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-fg">{hidesDevvy() ? `${productName()} licence` : `Devvy Studio ${PLAN_NAMES[plan]}`}</div>
          <div className="truncate text-2xs text-fg-subtle">
            {status?.pro ? `Licensed to ${lic?.name} · ${lic?.email}` : hidesDevvy() ? 'Enter the company licence key to turn on every feature.' : `${FREE_PITCH} Pro adds automation, AI tool authoring and sync across devices.`}
          </div>
        </div>
        {plan === 'community' && !hidesDevvy() && <Button onClick={() => openUpgrade({ plan: 'pro' })}><Icon name="Sparkles" size={13} />About Pro</Button>}
        <Badge tone={status?.pro ? 'accent' : 'muted'}>{PLAN_NAMES[plan]}</Badge>
      </div>

      {backendUp === false && <div className="px-3 py-2.5 text-xs text-warn">The {shortName()} backend is not running, so the licence cannot be checked or activated.</div>}

      {lic && (
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-line px-3 py-2.5 text-xs">
          <Field label="Licence key" value={lic.key_hint} mono />
          <Field label="This device" value={status!.device.name} />
          <Field label="Activated" value={fmtDate(lic.activated_at)} />
          <Field label="Devices allowed" value={String(lic.max_devices)} />
          <Field label={ended ? 'Support ended' : 'Support and updates until'} value={fmtDate(lic.support_until)} tone={ended ? 'warn' : undefined} />
          <Field label="This version" value={`${status!.build.version} · released ${fmtDate(status!.build.released)}`} />
        </div>
      )}

      {status?.reason && <div className="border-b border-line bg-warn/[0.06] px-3 py-2 text-xs leading-5 text-warn">{status.reason}</div>}
      {lic && status?.pro && (
        <div className="border-b border-line px-3 py-2 text-2xs leading-4 text-fg-subtle">
          Your licence is perpetual: every version released up to {fmtDate(lic.support_until)} stays unlocked on this device forever, with or without internet.
          {ended ? ' Renewing support unlocks newer versions.' : ''}
        </div>
      )}

      {!lic ? (
        <form className="space-y-2 px-3 py-2.5" onSubmit={(e) => { e.preventDefault(); if (key.length >= 29) run(() => activate(key), hidesDevvy() ? 'Licence activated on this device' : 'Pro activated on this device'); }}>
          <label htmlFor="licence-key" className="block text-xs text-fg-muted">Have a licence key? Activation needs the internet once; after that Pro works offline.</label>
          <div className="flex gap-2">
            <TextInput id="licence-key" value={key} onChange={(e) => setKey(tidyKey(e.target.value))} placeholder="DVY-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" className="font-mono tracking-wide" autoComplete="off" />
            <Button variant="primary" type="submit" disabled={busy || key.length < 29 || backendUp === false}>{busy ? 'Activating' : 'Activate'}</Button>
          </div>
        </form>
      ) : (
        <div className="flex items-center gap-2 px-3 py-2.5">
          <Button disabled={busy} onClick={() => run(refresh, 'Licence is up to date')}><Icon name="RefreshCw" size={13} />Check for changes</Button>
          <Button variant="danger" disabled={busy} onClick={() => { void askConfirm({ title: 'Release this device?', body: 'Pro turns off here and the seat becomes free for another computer.', confirmLabel: 'Release', danger: true }).then((ok) => { if (ok) run(deactivate, 'This device was released'); }); }}>Release this device</Button>
        </div>
      )}
      {error && <div className="border-t border-line px-3 py-2 text-xs text-danger" role="alert">{error}</div>}
    </div>
  );
}

function Field({ label, value, mono, tone }: { label: string; value: string; mono?: boolean; tone?: 'warn' }) {
  return <div className="min-w-0"><div className="text-2xs text-fg-subtle">{label}</div><div className={`truncate ${mono ? 'font-mono' : ''} ${tone === 'warn' ? 'text-warn' : 'text-fg'}`}>{value}</div></div>;
}

/**
 * Shown in place of a screen the policy marks as Pro when this device has no Pro licence. The bundled
 * policy marks no tool as Pro (every tool is free); this only shows if a signed policy says otherwise.
 */
export function ProLock({ tool, what }: { tool: Tool; what?: string }) {
  const set = useStore((s) => s.set);
  const reason = useLicence((s) => s.status?.reason);
  const openUpgrade = useUpgrade((x) => x.open);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-warn/30 bg-warn/10 text-warn"><Icon name="Lock" size={20} strokeWidth={1.6} /></div>
      <div className="text-sm font-semibold text-fg">{what ?? tool.name} is part of Devvy Studio Pro</div>
      <p className="max-w-sm text-xs leading-5 text-fg-muted">{reason || PRO_PITCH}</p>
      <div className="flex gap-2">
        <Button variant="primary" size="md" onClick={() => openUpgrade({ plan: 'pro', what: what ?? tool.name })}><Icon name="Sparkles" size={14} />Get Pro</Button>
        <Button size="md" onClick={() => set({ settingsOpen: true })}><Icon name="KeyRound" size={14} />Enter a licence key</Button>
      </div>
    </div>
  );
}

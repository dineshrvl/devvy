import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Icon, TextInput } from '~/components/ui';
import { can, useLicence, useUpgrade } from '~/platform/license';
import { fmtDate, lockedLabel, packState } from './rules';
import { addOrgKey, checkForPacks, importFromUrl, installToken, removeOrgKey, removePack, usePacks } from './store';
import { askConfirm } from '~/components/ask';

/** Settings > Tool packs. */
export function ToolPacksSection() {
  const { installed, orgKeys, status, busy } = usePacks();
  const licence = useLicence((s) => s.status);
  const openUpgrade = useUpgrade((s) => s.open);
  const enterprise = can(licence, 'custom-tools');
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const attempt = async (fn: () => Promise<unknown>, ok?: string) => {
    setError('');
    try { await fn(); if (ok) toast.success(ok); } catch (e) { setError((e as Error).message); }
  };
  const gate = (fn: () => void) => () => (enterprise ? fn() : openUpgrade({ feature: 'custom-tools' }));

  return (
    <div className="rounded-xl border border-line" data-testid="tool-packs">
      <div className="flex items-center gap-2.5 border-b border-line px-3 py-2.5">
        <Icon name="PackagePlus" size={16} className="text-fg-subtle" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-fg">Tool packs</div>
          <div className="truncate text-2xs text-fg-subtle">{status || 'New tools arrive here without reinstalling.'}</div>
        </div>
        <Button disabled={busy} onClick={() => void checkForPacks({ force: true })}><Icon name="RefreshCw" size={13} className={busy ? 'animate-spin' : ''} />Check for new tools</Button>
      </div>

      <div className="divide-y divide-line">
        {!installed.length && <div className="px-3 py-2.5 text-2xs text-fg-subtle">No packs installed yet.</div>}
        {installed.map(({ pack }) => {
          const state = packState(pack, licence);
          return (
            <div key={pack.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs text-fg">
                  {pack.name}<span className="font-mono text-2xs text-fg-subtle">{pack.version}</span>
                  <Badge tone={pack.channel === 'org' ? 'info' : 'muted'}>{pack.channel === 'org' ? (pack.org || 'Company') : 'Devvy'}</Badge>
                  {state === 'active' ? <Badge tone="accent">Active</Badge> : <Badge tone="warn">Locked</Badge>}
                </div>
                <div className="truncate text-2xs text-fg-subtle">
                  {pack.tools.length} tool{pack.tools.length === 1 ? '' : 's'} · released {fmtDate(pack.released)}
                  {pack.permissions?.network ? ' · uses the network' : ''}
                  {state !== 'active' ? ` · ${lockedLabel(pack)}` : ''}
                </div>
              </div>
              {state === 'locked' && (pack.minPlan === 'enterprise'
                ? <Button onClick={() => openUpgrade({ plan: 'enterprise', what: pack.name })}>Enterprise</Button>
                : <Button variant="primary" onClick={() => openUpgrade({ feature: 'new-tools' })}>Get Pro</Button>)}
              {state === 'org-locked' && <Button onClick={() => openUpgrade({ feature: 'custom-tools' })}>Upgrade</Button>}
              {pack.channel === 'org' && <Button variant="ghost" onClick={() => { void askConfirm({ title: `Remove ${pack.name}?`, confirmLabel: 'Remove', danger: true }).then((ok) => { if (ok) removePack(pack.id); }); }}>Remove</Button>}
            </div>
          );
        })}
      </div>

      <div className="space-y-2 border-t border-line px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex-1 text-2xs text-fg-subtle">Company packs: tools built for your team, signed with your company's key.</span>
          <input ref={file} type="file" accept=".devvypack,.txt,.token" className="hidden" onChange={(e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (f) void attempt(async () => { const p = await installToken(await f.text()); toast.success(`Installed ${p.name} ${p.version}`); });
          }} />
          <Button onClick={gate(() => file.current?.click())}><Icon name="FileUp" size={13} />Import a pack file</Button>
        </div>
        {enterprise && (<>
          <div className="flex items-center gap-2">
            <TextInput className="flex-1" placeholder="https://… pack address" value={url} onChange={(e) => setUrl(e.target.value)} />
            <Button disabled={!url.trim()} onClick={() => void attempt(async () => { const p = await importFromUrl(url); setUrl(''); toast.success(`Installed ${p.name} ${p.version}`); })}>Import from URL</Button>
          </div>
          <div className="flex items-center gap-2">
            <TextInput className="flex-1 font-mono" placeholder="kid:publicKey" value={key} onChange={(e) => setKey(e.target.value)} />
            <Button disabled={!key.trim()} onClick={() => void attempt(async () => { await addOrgKey(key); setKey(''); }, 'Company pack key added')}>Add company pack key</Button>
          </div>
          {Object.keys(orgKeys).map((kid) => (
            <div key={kid} className="flex items-center gap-2 text-2xs text-fg-muted">
              <Icon name="KeyRound" size={12} /><span className="flex-1 font-mono">{kid}</span>
              <Button variant="ghost" onClick={() => { void askConfirm({ title: `Remove the key "${kid}"?`, body: 'Packs signed with it stop working.', confirmLabel: 'Remove', danger: true }).then((ok) => { if (ok) void removeOrgKey(kid); }); }}>Remove</Button>
            </div>
          ))}
        </>)}
        {!enterprise && <Button variant="ghost" onClick={() => openUpgrade({ feature: 'custom-tools' })}><Icon name="KeyRound" size={13} />Add company pack key</Button>}
        {error && <div className="text-2xs text-danger">{error}</div>}
      </div>
    </div>
  );
}

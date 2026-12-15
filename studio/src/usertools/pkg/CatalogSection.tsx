/**
 * Settings > Tool catalogs: subscribe to your company's tool catalog (usually its hosted Devvy),
 * see its tools, install them, and get new versions by themselves. Enterprise ('custom-tools').
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Icon, IconButton, Switch, TextInput } from '~/components/ui';
import { can, useLicence, useEnterpriseNote } from '~/platform/license';
import { useStore } from '~/state/store';
import { askConfirm } from '~/components/ask';
import { usePacks } from '~/toolpacks/store';
import { catalogKeys, catalogsAllowed, checkAll, installFromCatalog, plan, setAuto, subscribe, unsubscribe, useCatalogs, type Subscription } from './catalog';

function Sub({ sub }: { sub: Subscription }) {
  const userTools = useStore((s) => s.userTools);
  const [busy, setBusy] = useState('');
  const p = sub.tools ? plan(sub, { tools: sub.tools }, userTools) : null;
  const install = async (id: string) => {
    const t = sub.tools!.find((x) => x.id === id)!;
    setBusy(id);
    try { await installFromCatalog(sub, t); toast.success(`Installed ${t.name} ${t.version}`); } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };
  return (
    <div className="px-3 py-2.5">
      <div className="flex items-center gap-2">
        <Icon name="Library" size={14} className="text-fg-subtle" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-fg">{sub.name ?? 'Tool catalog'}</div>
          <div className="truncate font-mono text-2xs text-fg-subtle">{sub.url}</div>
        </div>
        <label className="flex items-center gap-1.5 text-2xs text-fg-muted" title="Install every tool the catalog adds, not only updates">New tools<Switch checked={sub.auto} onChange={(v) => setAuto(sub.url, v)} /></label>
        {sub.managed ? <Badge>Built in</Badge> : <IconButton label="Unsubscribe" icon="X" onClick={() => { void askConfirm({ title: 'Unsubscribe from this catalog?', body: 'Tools already installed from it stay; they stop getting updates.', confirmLabel: 'Unsubscribe' }).then((ok) => { if (ok) unsubscribe(sub.url); }); }} />}
      </div>
      {sub.error && <div className="mt-1 text-2xs text-danger">{sub.error}</div>}
      {p && (
        <div className="mt-2 space-y-1">
          {sub.tools!.map((t) => {
            const state = p.install.includes(t) ? 'new' : p.update.includes(t) ? 'update' : 'installed';
            return (
              <div key={t.id} className="flex items-center gap-2 text-2xs">
                <Icon name={t.icon ?? 'Package'} size={13} className="text-fg-subtle" />
                <span className="min-w-0 flex-1 truncate text-fg">{t.name} <span className="text-fg-subtle">{t.version}{t.owner ? ` · ${t.owner}` : ''} · {t.backend} backend</span></span>
                {state === 'installed' ? <Badge>Installed</Badge>
                  : <Button disabled={!!busy} onClick={() => void install(t.id)}>{busy === t.id ? 'Installing…' : state === 'update' ? 'Update' : 'Install'}</Button>}
              </div>
            );
          })}
          {!sub.tools!.length && <div className="text-2xs text-fg-subtle">The catalog has no tools yet.</div>}
        </div>
      )}
    </div>
  );
}

export default function CatalogSection() {
  const { subs, busy, status } = useCatalogs();
  const enterprise = can(useLicence((s) => s.status), 'custom-tools');
  const openNote = useEnterpriseNote((s) => s.open);
  usePacks((s) => s.orgKeys);
  const hasKeys = Object.keys(catalogKeys()).length > 0;
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const add = async () => {
    if (!catalogsAllowed()) { openNote({ feature: 'custom-tools' }); return; }
    setError('');
    try { const s = await subscribe(url); setUrl(''); toast.success(`Subscribed to ${s.name}`); void checkAll(); } catch (e) { setError((e as Error).message); }
  };
  return (
    <div className="rounded-xl border border-line" data-testid="tool-catalogs">
      <div className="flex items-center gap-2.5 border-b border-line px-3 py-2.5">
        <Icon name="Library" size={16} className="text-fg-subtle" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-fg">Tool catalogs</div>
          <div className="truncate whitespace-pre-line text-2xs text-fg-subtle">{status || 'Your company\'s own tools, in any language, with updates by themselves.'}</div>
        </div>
        {subs.length > 0 && <Button disabled={busy} onClick={() => void checkAll()}><Icon name="RefreshCw" size={13} className={busy ? 'animate-spin' : ''} />Check now</Button>}
      </div>
      <div className="divide-y divide-line">
        {subs.map((s) => <Sub key={s.url} sub={s} />)}
        <div className="space-y-1.5 px-3 py-2.5">
          <div className="flex gap-2">
            <TextInput className="flex-1" placeholder="https://devvy.your-company.com" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Catalog address" />
            <Button variant="primary" disabled={!url.trim()} onClick={() => void add()}>{enterprise ? 'Subscribe' : <><Icon name="Lock" size={12} />Subscribe</>}</Button>
          </div>
          {!hasKeys && <div className="text-2xs text-fg-subtle">Add your company's key under Tool packs first: catalogs are signed with it.</div>}
          {error && <div className="text-2xs text-danger">{error}</div>}
          <div className="text-2xs text-fg-subtle">The address of your company's hosted Devvy, or of its catalog.json. Every tool's package is checked against the signed catalog before it is installed; tools that run programs still ask for your trust before their first run.</div>
        </div>
      </div>
    </div>
  );
}

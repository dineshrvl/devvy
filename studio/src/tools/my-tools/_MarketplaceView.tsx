/**
 * The Marketplace screen: browse, a plugin's page, install with a plain-words confirmation, and the
 * Installed list. All rules live in marketplace/store.ts; this file only shows them.
 */
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CATEGORIES, type ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, Segmented, TextInput } from '~/components/ui';
import { askConfirm } from '~/components/ask';
import { cn } from '~/lib/util';
import { openExternal } from '~/platform/host';
import { can, useLicence, useEnterpriseNote } from '~/platform/license';
import { useStore } from '~/state/store';
import { CHECK_EVERY_MS } from '~/toolpacks/store';
import { addedPermissions, anyAdded, permissionLines, pluginToolId, type Permissions } from '~/marketplace/plugin.mjs';
import {
  blocker, consentNeeded, installPlugin, listings, refreshMarket, setCompanyMarketplace, stateOf, uninstallPlugin, updateFor, useMarket,
  type InstalledPlugin, type MarketPlugin,
} from '~/marketplace/store';

export const PUBLISH_GUIDE_URL = 'https://github.com/dineshrvl/devvy/blob/main/docs/guide/publish-a-plugin.md';
const categoryName = (id: string) => CATEGORIES.find((c) => c.id === id)?.name ?? id;
const count = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));
const fmtDate = (iso: string) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const STATE_LABEL = { removed: 'Removed from the marketplace', withdrawn: 'This version was withdrawn', unavailable: 'Cannot run here' } as const;

function Stats({ p }: { p: MarketPlugin }) {
  if (!p.stats) return null;
  return (
    <span className="flex items-center gap-2 text-2xs text-fg-subtle" title="From GitHub, when the list was built">
      {p.stats.stars !== undefined && <span className="flex items-center gap-0.5"><Icon name="Star" size={11} />{count(p.stats.stars)}</span>}
      {p.stats.downloads !== undefined && <span className="flex items-center gap-0.5"><Icon name="Download" size={11} />{count(p.stats.downloads)}</span>}
    </span>
  );
}

function Publisher({ p }: { p: MarketPlugin }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-2xs text-fg-subtle">
      <span className="truncate">{p.publisher.name}</span>
      {p.firstParty && <Badge tone="accent">Devvy</Badge>}
      {p.source === 'company' && <Badge tone="info">Company</Badge>}
    </span>
  );
}

function PermissionList({ permissions, kinds, added }: { permissions: Permissions; kinds: string[]; added?: Permissions }) {
  const tone = { ok: 'text-ok', note: 'text-info', warn: 'text-warn' } as const;
  const isNew = (text: string) => !!added && permissionLines(added, ['-']).some((l) => l.level !== 'ok' && l.text === text);
  return (
    <ul className="space-y-2" data-testid="permissions">
      {permissionLines(permissions, kinds).map((l) => (
        <li key={l.text} className="flex gap-2.5" data-level={l.level}>
          <Icon name={l.icon} size={15} className={cn('mt-0.5 shrink-0', tone[l.level])} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-fg">{l.text}{isNew(l.text) && <Badge tone="warn">New</Badge>}</div>
            <div className="text-2xs text-fg-subtle">{l.detail}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The question before every install or update: what the plugin can do, in plain words. */
function InstallDialog({ plugin, have, onClose }: { plugin: MarketPlugin; have?: InstalledPlugin; onClose: () => void }) {
  const needs = consentNeeded(plugin);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const added = have ? addedPermissions(have.pkg.permissions, plugin.permissions) : undefined;
  const go = async () => {
    setBusy(true); setError('');
    try {
      await installPlugin(plugin.id, { consent: agreed, source: plugin.source });
      toast.success(`${have ? 'Updated' : 'Installed'} ${plugin.name} ${plugin.version}`);
      onClose();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-canvas/80 p-4" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="mp-install-title" className="w-full max-w-md rounded-xl border border-line-strong bg-panel p-4 shadow-pop">
        <h2 id="mp-install-title" className="text-sm font-semibold text-fg">{have ? `Update ${plugin.name} to ${plugin.version}?` : `Install ${plugin.name}?`}</h2>
        <p className="mt-1 text-2xs text-fg-subtle">Published by {plugin.publisher.name} (github.com/{plugin.publisher.github}){plugin.firstParty ? ', kept in the Devvy repository' : ', not by Devvy'}. {have && added && anyAdded(added) ? 'This version can do more than the one you have.' : 'This is what it can do:'}</p>
        <div className="mt-3"><PermissionList permissions={plugin.permissions} kinds={plugin.tools.map((t) => t.kind)} added={added && anyAdded(added) ? { ...added } : undefined} /></div>
        {needs && (
          <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 p-2.5 text-xs text-fg">
            <input type="checkbox" className="mt-0.5" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} data-testid="consent" />
            <span>I have read what this plugin can do and I trust {plugin.publisher.name} with it.</span>
          </label>
        )}
        {error && <div role="alert" className="mt-3 text-2xs text-danger">{error}</div>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || (needs && !agreed)} onClick={() => void go()}>
            <Icon name={busy ? 'LoaderCircle' : 'Download'} size={13} className={busy ? 'animate-spin' : ''} />{have ? 'Update' : 'Install'}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Card({ p, have, onOpen }: { p: MarketPlugin; have?: InstalledPlugin; onOpen: () => void }) {
  const update = have && updateFor(have);
  return (
    <button type="button" onClick={onOpen} data-testid={`plugin-${p.id}`}
      className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 text-left transition-colors hover:border-line-strong hover:bg-hover focus:outline-none focus-visible:border-accent/60">
      <div className="flex items-start gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-fg-muted"><Icon name={p.icon} size={17} strokeWidth={1.6} /></div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-fg">{p.name}</div>
          <Publisher p={p} />
        </div>
        {update ? <Badge tone="warn">Update</Badge> : have ? <Badge tone="accent">Installed</Badge> : null}
      </div>
      <div className="line-clamp-2 min-h-[32px] text-xs text-fg-muted">{p.summary}</div>
      <div className="flex items-center gap-2 text-2xs text-fg-subtle">
        <span>{p.tools.length} tool{p.tools.length === 1 ? '' : 's'}</span>
        <span aria-hidden>·</span>
        <span className="truncate">{p.permissions.network.length || p.permissions.webApp ? 'Uses the network' : p.permissions.device ? 'Uses this computer' : 'Stays on your device'}</span>
        <span className="flex-1" />
        <Stats p={p} />
      </div>
    </button>
  );
}

function PluginPage({ p, have, onBack, onInstall }: { p: MarketPlugin; have?: InstalledPlugin; onBack: () => void; onInstall: () => void }) {
  const blocked = blocker(p);
  const update = have && updateFor(have);
  const st = have ? stateOf(have) : null;
  const open = (toolId: string) => useStore.getState().openEntry(pluginToolId(p.id, toolId));
  const links = ([['homepage', 'Home page'], ['repository', 'Source code'], ['issues', 'Report a problem']] as const).filter(([k]) => p.links[k]);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 p-4" data-testid="plugin-page">
      <Button variant="ghost" onClick={onBack}><Icon name="ArrowLeft" size={13} />All plugins</Button>
      <header className="flex items-start gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line bg-raised text-fg-muted"><Icon name={p.icon} size={22} strokeWidth={1.6} /></div>
        <div className="min-w-0 flex-1">
          <h1 className="text-base font-semibold text-fg">{p.name} <span className="font-mono text-2xs font-normal text-fg-subtle">{p.version}</span></h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1"><Publisher p={p} /><Stats p={p} /></div>
          <p className="mt-1.5 text-xs text-fg-muted">{p.summary}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {!have && <Button variant="primary" disabled={!!blocked} onClick={onInstall}><Icon name="Download" size={13} />Install</Button>}
          {update && <Button variant="primary" disabled={!!blocker(update)} onClick={onInstall}><Icon name="ArrowUpCircle" size={13} />Update to {update.version}</Button>}
          {have && <Button variant="ghost" onClick={() => { void askConfirm({ title: `Uninstall ${p.name}?`, body: 'Its tools leave the app. You can install it again later.', confirmLabel: 'Uninstall', danger: true }).then((ok) => { if (ok) { uninstallPlugin(p.id); toast.success(`Uninstalled ${p.name}`); } }); }}>Uninstall</Button>}
          <span className="text-2xs text-fg-subtle">Free</span>
        </div>
      </header>
      {blocked && !have && <div role="note" className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-fg" data-testid="blocked">{blocked}</div>}
      {st && st.state !== 'active' && <div role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-fg"><b>{STATE_LABEL[st.state]}.</b> {st.reason} Its tools are turned off{st.state === 'withdrawn' && update ? ' until you update.' : '.'}</div>}

      <section>
        <h2 className="eyebrow mb-2">What it can do</h2>
        <div className="rounded-xl border border-line p-3"><PermissionList permissions={p.permissions} kinds={p.tools.map((t) => t.kind)} /></div>
      </section>

      <section>
        <h2 className="eyebrow mb-2">Tools ({p.tools.length})</h2>
        <div className="divide-y divide-line rounded-xl border border-line">
          {p.tools.map((t) => (
            <div key={t.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-fg">{t.name}</div>
                {t.description && <div className="text-2xs text-fg-subtle">{t.description}</div>}
              </div>
              <Badge>{t.kind === 'http' ? 'HTTP' : t.kind === 'webapp' ? 'Web app' : 'Script'}</Badge>
              {have && st?.state === 'active' && have.pkg.tools[t.id] && <Button onClick={() => open(t.id)}>Open</Button>}
            </div>
          ))}
        </div>
        {p.skills.length > 0 && (
          <div className="mt-2 flex items-center gap-2 rounded-xl border border-dashed border-line px-3 py-2 text-2xs text-fg-subtle" data-testid="skills">
            <Icon name="Sparkles" size={13} />
            <span className="flex-1">Includes {p.skills.length} skill{p.skills.length === 1 ? '' : 's'} for AI assistants: {p.skills.map((s) => s.name).join(', ')}.</span>
            <Badge>Coming soon</Badge>
          </div>
        )}
      </section>

      {p.description && (
        <section>
          <h2 className="eyebrow mb-2">About</h2>
          <div className="space-y-2 text-xs leading-relaxed text-fg-muted">{p.description.split(/\n{2,}/).map((para, i) => <p key={i} className="whitespace-pre-line">{para}</p>)}</div>
        </section>
      )}

      <section>
        <h2 className="eyebrow mb-2">Details</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          <dt className="text-fg-subtle">Id</dt><dd className="font-mono text-fg-muted">{p.id}</dd>
          <dt className="text-fg-subtle">Version</dt><dd className="text-fg-muted">{p.version}{p.released ? `, released ${fmtDate(p.released)}` : ''}{have && have.version !== p.version ? ` (you have ${have.version})` : ''}</dd>
          <dt className="text-fg-subtle">Publisher</dt><dd className="text-fg-muted">{p.publisher.name}, github.com/{p.publisher.github}</dd>
          <dt className="text-fg-subtle">Licence</dt><dd className="text-fg-muted">{p.license}</dd>
          <dt className="text-fg-subtle">Categories</dt><dd className="text-fg-muted">{p.categories.map(categoryName).join(', ')}</dd>
          <dt className="text-fg-subtle">Checksum</dt><dd className="truncate font-mono text-fg-muted" title={p.package.sha256}>sha256 {p.package.sha256.slice(0, 16)}…</dd>
        </dl>
        {links.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{links.map(([k, label]) => <Button key={k} variant="outline" onClick={() => void openExternal(p.links[k]!)}><Icon name="ExternalLink" size={12} />{label}</Button>)}</div>}
      </section>
    </div>
  );
}

function CompanyMarketplace() {
  const companyUrl = useMarket((s) => s.companyUrl);
  const name = useMarket((s) => s.index.company?.name);
  const enterprise = can(useLicence((s) => s.status), 'custom-tools');
  const openNote = useEnterpriseNote((s) => s.open);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const set = async (value: string) => { setError(''); try { await setCompanyMarketplace(value); setUrl(''); } catch (e) { setError((e as Error).message); } };
  return (
    <div className="rounded-xl border border-line px-3 py-2.5" data-testid="company-marketplace">
      <div className="flex items-center gap-2">
        <Icon name="Building2" size={15} className="text-fg-subtle" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-fg">Company marketplace</div>
          <div className="truncate text-2xs text-fg-subtle">{companyUrl ? `${name || 'Connected'}: ${companyUrl}` : 'Your company’s own private plugins, signed with your company’s key. Enterprise.'}</div>
        </div>
        {companyUrl ? <Button variant="ghost" onClick={() => void set('')}>Disconnect</Button>
          : !enterprise ? <Button onClick={() => openNote({ feature: 'custom-tools' })}>Enterprise</Button> : null}
      </div>
      {enterprise && !companyUrl && (
        <div className="mt-2 flex items-center gap-2">
          <TextInput className="flex-1" placeholder="https://devvy.example.com" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Company marketplace address" />
          <Button disabled={!url.trim()} onClick={() => void set(url)}>Connect</Button>
        </div>
      )}
      {error && <div className="mt-1.5 text-2xs text-danger">{error}</div>}
    </div>
  );
}

function InstalledList({ onOpen, onInstall }: { onOpen: (id: string) => void; onInstall: (p: MarketPlugin) => void }) {
  const installed = useMarket((s) => s.installed);
  const index = useMarket((s) => s.index);
  const list = useMemo(() => listings(index), [index]);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-3 p-4" data-testid="installed">
      {!installed.length ? <Empty icon="Package" title="No plugins installed" hint="Install one from Browse. Its tools then show up in search and in the tools list." />
        : (
          <div className="divide-y divide-line rounded-xl border border-line">
            {installed.map((p) => {
              const st = stateOf(p, index);
              const update = updateFor(p, list);
              const m = p.pkg.manifest;
              return (
                <div key={p.id} className="flex items-center gap-3 px-3 py-2.5" data-testid={`installed-${p.id}`} data-state={st.state}>
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-fg-muted"><Icon name={m.icon ?? 'Package'} size={15} /></div>
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(p.id)}>
                    <div className="flex items-center gap-1.5 text-xs font-medium text-fg">{m.name}<span className="font-mono text-2xs font-normal text-fg-subtle">{p.version}</span>
                      {st.state === 'active' ? <Badge tone="accent">Active</Badge> : <Badge tone="warn">Off</Badge>}</div>
                    <div className="truncate text-2xs text-fg-subtle">{st.state === 'active' ? `${m.publisher.name} · ${m.tools.length} tool${m.tools.length === 1 ? '' : 's'}` : `${STATE_LABEL[st.state]}. ${st.reason ?? ''}`}</div>
                  </button>
                  {update && <Button variant="primary" onClick={() => onInstall(update)}>Update to {update.version}</Button>}
                  <Button variant="ghost" onClick={() => { void askConfirm({ title: `Uninstall ${m.name}?`, confirmLabel: 'Uninstall', danger: true }).then((ok) => { if (ok) uninstallPlugin(p.id); }); }}>Uninstall</Button>
                </div>
              );
            })}
          </div>
        )}
      <CompanyMarketplace />
    </div>
  );
}

export default function MarketplaceView(_: ToolViewProps) {
  const { index, installed, status, busy, loaded, lastCheck } = useMarket();
  const [tab, setTab] = useState<'browse' | 'installed'>('browse');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [installing, setInstalling] = useState<MarketPlugin | null>(null);

  // Opening the Marketplace fetches the list (at most every six hours; Refresh asks now).
  useEffect(() => { if (loaded && Date.now() - lastCheck >= CHECK_EVERY_MS) void refreshMarket(); }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => listings(index), [index]);
  const cats = useMemo(() => CATEGORIES.filter((c) => all.some((p) => p.categories.includes(c.id))), [all]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((p) => (category === 'all' || p.categories.includes(category))
      && (!q || [p.name, p.summary, p.publisher.name, p.id, ...p.keywords, ...p.tools.map((t) => t.name)].join(' ').toLowerCase().includes(q)));
  }, [all, query, category]);
  const haveOf = (id: string) => installed.find((x) => x.id === id);
  const opened = openId ? all.find((p) => p.id === openId) : undefined;
  const updates = installed.filter((p) => updateFor(p, all)).length;

  return (
    <div className="relative flex h-full flex-col" data-testid="marketplace">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
        <Icon name="Store" size={15} className="text-fg-subtle" />
        <span className="text-[13px] font-medium text-fg">Marketplace</span>
        <Segmented value={tab} onChange={(v) => { setTab(v); setOpenId(null); }} aria-label="Marketplace section"
          items={[{ value: 'browse', label: 'Browse' }, { value: 'installed', label: `Installed${installed.length ? ` (${installed.length})` : ''}${updates ? ' •' : ''}` }]} />
        <span className="min-w-0 flex-1 truncate text-right text-2xs text-fg-subtle" role="status">{status}</span>
        <Button variant="ghost" onClick={() => void openExternal(PUBLISH_GUIDE_URL)}><Icon name="Upload" size={13} />Publish a plugin</Button>
        <Button disabled={busy} onClick={() => void refreshMarket({ force: true })}><Icon name="RefreshCw" size={13} className={busy ? 'animate-spin' : ''} />Refresh</Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'installed' && !opened && <InstalledList onOpen={setOpenId} onInstall={setInstalling} />}
        {opened && <PluginPage p={opened} have={haveOf(opened.id)} onBack={() => setOpenId(null)} onInstall={() => setInstalling(updateFor(haveOf(opened.id) ?? ({} as InstalledPlugin), all) ?? opened)} />}
        {openId && !opened && <Empty icon="PackageX" title="This plugin is not in the marketplace any more" ><Button className="mt-2" onClick={() => setOpenId(null)}>Back</Button></Empty>}
        {tab === 'browse' && !openId && (
          <div className="mx-auto w-full max-w-5xl space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <TextInput className="w-64" placeholder="Search plugins" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search plugins" />
              <div className="flex flex-wrap gap-1" role="group" aria-label="Category">
                {[{ id: 'all', name: 'All' }, ...cats].map((c) => (
                  <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}
                    className={cn('h-7 rounded-md border px-2.5 text-xs transition-colors', category === c.id ? 'border-accent/40 bg-accent/10 text-accent' : 'border-line text-fg-muted hover:bg-hover hover:text-fg')}>{c.name}</button>
                ))}
              </div>
            </div>
            {!index.public && !index.company
              ? <Empty icon={busy ? 'LoaderCircle' : 'Store'} title={busy ? 'Loading the marketplace' : 'The marketplace could not be loaded'} hint={busy ? undefined : status || 'Check your connection, then choose Refresh.'} />
              : !shown.length ? <Empty icon="SearchX" title="No plugin matches" hint="Try another word or category." />
                : <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{shown.map((p) => <Card key={`${p.source}:${p.id}`} p={p} have={haveOf(p.id)} onOpen={() => setOpenId(p.id)} />)}</div>}
            <p className="pt-1 text-2xs text-fg-subtle">Plugins are made by their publishers, not by Devvy. Every plugin here is free. The list is signed, and each plugin is checked against it before it is installed.</p>
          </div>
        )}
      </div>
      {installing && <InstallDialog plugin={installing} have={haveOf(installing.id)} onClose={() => setInstalling(null)} />}
    </div>
  );
}

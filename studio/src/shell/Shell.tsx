import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import * as ContextMenu from '@radix-ui/react-context-menu';
import { findEntry, isListed, type Entry } from '~/core/registry';
import { CATEGORIES } from '~/core/types';
import { tabStudio, useStore, type Pane, type Tab } from '~/state/store';
import { studioById, studioView } from '~/core/nav';
import { Badge, Empty, Icon, IconButton, Kbd, Select, Tip } from '~/components/ui';
import { cn } from '~/lib/util';
import { FREE_PITCH, PLAN_NAMES, planOf, useLicence } from '~/platform/license';
import { WorkflowsPane } from '~/workflows/ui/Pane';
import { openSaveDialog, SAVE_TAB_KEYS } from '~/collections/save';
import { AccountButton } from './HostedGate';
import { localityText } from '~/core/locality';
import { HOSTED } from '~/platform/hosted';
import { useLocalEngine } from '~/platform/localEngine';
import { LocalEngineChip } from './LocalEngine';
import { CompanyChip } from './CompanyChip';
import { APP_VERSION, installLabel, useUpdate } from '~/platform/version';
import { useBrand } from '~/platform/brand';
import { inHost, openExternal } from '~/platform/host';
import { RestartEngine } from './RestartEngine';
import { crumbText, EntryRow, ToolsPane } from './ToolsPane';
import { HelpMenu } from './HelpMenu';
import { useRequestTool } from './RequestTool';
import { narrowNow, useNarrow } from '~/components/panels';
import { edition, hidesDevvy, logoAsByline, productName, shortName, shows } from '~/platform/edition';
import { switchToPhoneApp } from '~/platform/surface';

export function Logo({ size = 22 }: { size?: number }) {
  const ed = edition();
  if (ed?.logo) return <img src={ed.logo} alt="" width={size} height={size} style={{ width: size, height: size }} className="shrink-0 object-contain" />;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden>
      <rect width="24" height="24" rx="6" fill="#0F1B1F" />
      <circle cx="8.7" cy="13.5" r="3.35" stroke="#fff" strokeWidth="2.3" />
      <path d="M12.05 5.7v11.6" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" />
      <path d="M15.5 17.6l3.1-11.2" stroke="#22D3EE" strokeWidth="2.3" strokeLinecap="round" />
    </svg>
  );
}

/** "by <mark> <org>": the company's mark beside an edition's name (edition logoAs: 'byline'). */
export function Byline({ size = 14, className }: { size?: number; className?: string }) {
  const ed = edition();
  if (!ed?.config.org) return null;
  return (
    <span className={cn('flex shrink-0 items-center gap-1 text-fg-subtle', className)}>
      by{ed.logo && <img src={ed.logo} alt="" width={size} height={size} style={{ width: size, height: size }} className="object-contain" />}<span className="font-medium text-fg-muted">{ed.config.org}</span>
    </span>
  );
}

const ShareDialog = lazy(() => import('~/components/ShareDialog'));

/** Share Devvy (a link to the website, or your team's page): the dialog loads on the first click. */
function ShareDevvy() {
  const [open, setOpen] = useState(false);
  return <>
    <IconButton label="Share Devvy" icon="Share2" onClick={() => setOpen(true)} className="hidden sm:inline-flex" />
    {open && <Suspense fallback={null}><ShareDialog open={open} onOpenChange={setOpen} initial="devvy" /></Suspense>}
  </>;
}

export function TopBar() {
  const s = useStore();
  const licence = useLicence((x) => x.status);
  const brand = useBrand((x) => x.brand);
  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-canvas px-2 sm:h-11 sm:gap-3 sm:px-3" data-tauri-drag-region>
      <div className="flex min-w-0 shrink-0 items-center gap-2 max-sm:max-w-[104px] md:w-[292px]">
        {brand?.logo ? <img src={brand.logo} alt="" width={22} height={22} className="h-[22px] w-[22px] rounded-md object-contain" /> : !logoAsByline() && <Logo />}
        <span className="truncate text-[13px] font-semibold tracking-tight">{brand?.name ?? productName()}</span>
        {!brand && logoAsByline() && <Byline className="text-2xs" />}
        {!brand && !logoAsByline() && edition()?.config.tagline && <span className="hidden truncate text-2xs text-fg-subtle lg:inline">{edition()!.config.tagline}</span>}
        {!hidesDevvy() && licence?.pro && <button type="button" onClick={() => s.set({ settingsOpen: true })} title="Licence"><Badge tone="accent">{PLAN_NAMES[planOf(licence)]}</Badge></button>}
      </div>
      <button type="button" onClick={() => s.set({ paletteOpen: true })}
        className="mx-auto flex h-9 w-full min-w-0 max-w-[460px] items-center gap-2 whitespace-nowrap rounded-md border border-line bg-panel px-2 text-xs text-fg-subtle transition-colors hover:border-line-strong hover:text-fg-muted sm:h-7 sm:px-2.5">
        <Icon name="Search" size={13} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left">Search tools</span>
        <span className="hidden shrink-0 gap-0.5 sm:flex"><Kbd>⌘</Kbd><Kbd>K</Kbd></span>
      </button>
      <div className="flex shrink-0 items-center gap-1.5">
        <Tip label="Active environment for {{variables}}">
          <div className="hidden w-[130px] sm:block"><Select value={s.activeEnvId ?? ''} onChange={(v) => s.set({ activeEnvId: v })} choices={s.envs.map((e) => ({ value: e.id, label: e.name }))} /></div>
        </Tip>
        <IconButton label="Environments & variables" icon="Variable" onClick={() => s.set({ pane: 'variables', sidebarOpen: true })} className="hidden sm:inline-flex" />
        <IconButton label={s.theme === 'dark' ? 'Light theme' : 'Dark theme'} icon={s.theme === 'dark' ? 'Sun' : 'Moon'} onClick={s.toggleTheme} className="hidden sm:inline-flex" />
        <HelpMenu />
        <IconButton label="Settings" icon="Settings" onClick={() => s.set({ settingsOpen: true })} />
        {!edition() && !inHost() && !('__TAURI_INTERNALS__' in window) && <IconButton label="Use the phone layout" icon="Smartphone" onClick={switchToPhoneApp} className="lg:hidden" />}
        {!hidesDevvy() && <ShareDevvy />}
        <AccountButton />
      </div>
    </div>
  );
}

const RAIL: { id: Pane; icon: string; label: string }[] = [
  { id: 'tools', icon: 'LayoutGrid', label: 'Tools' },
  { id: 'favorites', icon: 'Star', label: 'Favourites' },
  { id: 'recent', icon: 'History', label: 'Recent' },
  { id: 'collections', icon: 'Bookmark', label: 'Collections' },
  { id: 'variables', icon: 'Variable', label: 'Variables' },
  { id: 'my-tools', icon: 'Wrench', label: 'My tools' },
  { id: 'workflows', icon: 'Workflow', label: 'Workflows' },
];

export function IconPane() {
  const s = useStore();
  return (
    <nav className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-line bg-canvas py-2" aria-label="Sections">
      {RAIL.filter((r) => (r.id !== 'workflows' || shows('workflows')) && (r.id !== 'my-tools' || shows('toolBuilder')) && (r.id !== 'collections' || shows('collections'))).map((r) => {
        const on = s.pane === r.id && s.sidebarOpen;
        return (
          <Tip key={r.id} label={r.label} side="right">
            <button type="button" aria-label={r.label} aria-pressed={on}
              onClick={() => s.set(on ? { sidebarOpen: false } : { pane: r.id, sidebarOpen: true })}
              className={cn('relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors sm:h-9 sm:w-9',
                on ? 'bg-raised text-accent' : 'text-fg-subtle hover:bg-raised hover:text-fg')}>
              {on && <span className="absolute -left-1.5 h-5 w-[3px] rounded-r bg-accent" />}
              <Icon name={r.icon} size={17} strokeWidth={1.7} />
            </button>
          </Tip>
        );
      })}
      <div className="flex-1" />
      {shows('requestTool') && (
        <Tip label="Request a tool: we build it free" side="right">
          <button type="button" aria-label="Request a tool" onClick={() => useRequestTool.getState().show()}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-accent transition-colors hover:bg-raised">
            <Icon name="Lightbulb" size={17} strokeWidth={1.7} />
          </button>
        </Tip>
      )}
      <BackendDot />
    </nav>
  );
}

function BackendDot() {
  const up = useStore((s) => s.backendUp);
  return (
    <Tip side="right" label={up ? 'Backend connected' : up === false ? 'Backend offline: backend-powered tools are unavailable' : 'Checking backend'}>
      <div className="flex h-9 w-9 items-center justify-center text-fg-subtle">
        <Icon name="Server" size={15} strokeWidth={1.6} />
        <span className={cn('absolute ml-4 mt-4 h-2 w-2 rounded-full ring-2 ring-canvas', up ? 'bg-ok' : up === false ? 'bg-fg-subtle' : 'bg-warn animate-pulse')} />
      </div>
    </Tip>
  );
}

function SlugList({ slugs, empty }: { slugs: string[]; empty: React.ReactNode }) {
  useStore((s) => s.access);
  // Favourites and recents skip tools turned off for the active role (access/runtime.ts).
  const list = (slugs.map((sl) => findEntry(sl)).filter(Boolean) as Entry[]).filter((e) => isListed(e.tool));
  if (!list.length) return <>{empty}</>;
  return <div className="min-h-0 flex-1 overflow-auto p-2 scroll-thin">{list.map((e) => <EntryRow key={e.slug} slug={e.slug} name={e.name} tool={e.tool} sub={crumbText(e.slug) ?? (e.slug !== e.tool.id ? e.tool.name : undefined)} />)}</div>;
}

export function ContentPane({ variables, myTools, collections }: { variables: React.ReactNode; myTools: React.ReactNode; collections: React.ReactNode }) {
  const s = useStore();
  const narrow = useNarrow();
  // A narrow window starts with the sidebar closed, and closes it again after a tool is opened from it.
  const tabId = s.activeTabId;
  useEffect(() => { if (narrowNow()) useStore.getState().set({ sidebarOpen: false }); }, []);
  const lastTab = useRef(tabId);
  useEffect(() => {
    if (lastTab.current !== tabId && narrowNow() && useStore.getState().pane !== 'variables') useStore.getState().set({ sidebarOpen: false });
    lastTab.current = tabId;
  }, [tabId]);
  if (!s.sidebarOpen) return null;
  const title = RAIL.find((r) => r.id === s.pane)?.label ?? '';
  return (
    <aside className={cn('flex shrink-0 flex-col border-r border-line bg-panel',
      // On a narrow window it floats over the tool instead of squeezing it.
      narrow && 'absolute bottom-0 left-12 top-0 z-40 max-w-[calc(100vw-56px)] shadow-pop',
      s.pane === 'variables' || s.pane === 'my-tools' ? 'w-[340px]' : 'w-[260px]')}>
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-line pl-3 pr-1.5">
        <span className="eyebrow">{title}</span>
        <IconButton label="Hide sidebar" keys="⌘B" icon="PanelLeftClose" onClick={() => s.set({ sidebarOpen: false })} />
      </div>
      {s.pane === 'tools' && <ToolsPane />}
      {s.pane === 'favorites' && <SlugList slugs={s.favorites} empty={<Empty icon="Star" title="No favourites yet" hint="Star a tool to keep it here." />} />}
      {s.pane === 'recent' && <SlugList slugs={s.recents} empty={<Empty icon="History" title="Nothing opened yet" />} />}
      {s.pane === 'collections' && collections}
      {s.pane === 'variables' && variables}
      {s.pane === 'my-tools' && myTools}
      {s.pane === 'workflows' && <WorkflowsPane />}
    </aside>
  );
}

/** A studio tab is named after its studio (one tab per studio), unless the studio is one screen. */
function studioLabel(t: Tab): string | undefined {
  const s = studioById(tabStudio(t));
  const v = s && studioView(s);
  return v && !v.single ? s.name : undefined;
}

export function TabBar() {
  const s = useStore();
  const [editing, setEditing] = useState<string | null>(null);
  const drag = useRef<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { strip.current?.querySelector('[data-active=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [s.activeTabId]);
  if (!s.tabs.length) return null;
  const label = (t: Tab) => { const e = t.entry ? findEntry(t.entry) : undefined; return t.title ?? studioLabel(t) ?? (e && e.tool.id === t.toolId ? e.tool.name : findEntry(t.toolId)?.name) ?? t.toolId; };
  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-line bg-canvas">
      <div ref={strip} className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist">
        {s.tabs.map((t, i) => {
          const on = t.id === s.activeTabId;
          const tool = findEntry(t.toolId)?.tool;
          return (
            <ContextMenu.Root key={t.id}>
              <ContextMenu.Trigger asChild>
                <div role="tab" aria-selected={on} data-active={on} draggable
                  onDragStart={() => { drag.current = i; }} onDragEnd={() => { drag.current = null; }} onDragOver={(e) => e.preventDefault()}
                  // Only a tab dragged from this bar moves; a file or text dropped on a tab does not.
                  onDrop={() => { if (drag.current !== null) s.moveTab(drag.current, i); drag.current = null; }}
                  onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); s.closeTab(t.id); } }}
                  onClick={() => s.activate(t.id)} onDoubleClick={() => setEditing(t.id)}
                  className={cn('group relative flex min-w-[120px] max-w-[200px] cursor-default select-none items-center gap-2 border-r border-line pl-3 pr-1.5 text-xs',
                    on ? 'bg-panel text-fg' : 'text-fg-muted hover:bg-panel/60 hover:text-fg')}>
                  {on && <span className="absolute inset-x-0 top-0 h-[2px] bg-accent" />}
                  <Icon name={(studioLabel(t) ? studioById(tabStudio(t))?.icon : undefined) ?? tool?.icon ?? CATEGORIES.find((c) => c.id === tool?.category)?.icon} size={13} className={cn('shrink-0', on ? 'text-accent' : 'text-fg-subtle')} />
                  {editing === t.id ? (
                    <input autoFocus defaultValue={label(t)} onFocus={(e) => e.target.select()}
                      onBlur={(e) => { s.renameTab(t.id, e.target.value); setEditing(null); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(null); }}
                      className="min-w-0 flex-1 rounded bg-raised px-1 text-xs text-fg outline-none ring-1 ring-accent/60" />
                  ) : <span className="min-w-0 flex-1 truncate">{label(t)}</span>}
                  <button type="button" aria-label={`Close ${label(t)}`} onClick={(e) => { e.stopPropagation(); s.closeTab(t.id); }}
                    className={cn('rounded p-0.5 text-fg-subtle hover:bg-hover hover:text-fg', !on && 'opacity-0 group-hover:opacity-100 focus:opacity-100')}>
                    <Icon name="X" size={13} />
                  </button>
                </div>
              </ContextMenu.Trigger>
              <ContextMenu.Portal>
                <ContextMenu.Content className="z-[90] min-w-[170px] rounded-lg bg-raised p-1 text-xs shadow-pop">
                  {/* Each acts on this tab (the one right-clicked), through the store, which reads the tabs as they are when chosen. */}
                  {shows('collections') && (<>
                    <ContextMenu.Item onSelect={() => { openSaveDialog(t.id); }}
                      className="flex h-7 cursor-default items-center gap-2 rounded-md px-2 text-fg outline-none data-[highlighted]:bg-hover">
                      <Icon name="BookmarkPlus" size={13} className="shrink-0 text-fg-subtle" /><span className="flex-1">Save to collection…</span><span className="text-2xs text-fg-subtle">{SAVE_TAB_KEYS}</span>
                    </ContextMenu.Item>
                    <ContextMenu.Separator className="my-1 h-px bg-line" />
                  </>)}
                  {([['Rename', () => setEditing(t.id)], ['Duplicate', () => s.duplicateTab(t.id)], ['Close', () => s.closeTab(t.id)],
                    ['Close others', () => s.closeTabs(t.id, 'others'), s.tabs.length < 2], ['Close tabs to the left', () => s.closeTabs(t.id, 'left'), i === 0],
                    ['Close tabs to the right', () => s.closeTabs(t.id, 'right'), i === s.tabs.length - 1], ['Close all', () => s.closeAll()]] as [string, () => void, boolean?][]).map(([l, fn, off]) => (
                    <ContextMenu.Item key={l} onSelect={fn} disabled={off} className="flex h-7 cursor-default items-center rounded-md px-2 text-fg outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-hover">{l}</ContextMenu.Item>
                  ))}
                </ContextMenu.Content>
              </ContextMenu.Portal>
            </ContextMenu.Root>
          );
        })}
      </div>
      <div className="flex items-center border-l border-line px-1"><IconButton label="Open a tool" keys="⌘K" icon="Plus" onClick={() => s.set({ paletteOpen: true })} /></div>
    </div>
  );
}

// The update dialog (what's new, download progress, install): loaded when first opened.
const UpdateDialog = lazy(() => import('./UpdateDialog'));

/**
 * A newer release exists. The desktop app updates in the app ("Update now": the update dialog, or a
 * company edition's own updater); otherwise "Download" opens the release. × hides it for this version.
 */
function UpdateChip() {
  const { available, dismissed, dismiss, install, phase, progress, dialogOpen, openDialog, ready } = useUpdate();
  const [installing, setInstalling] = useState(false);
  if (!available) return null;
  const downloading = phase === 'downloading';
  const pct = downloading && progress?.total ? ` ${Math.min(100, Math.round((progress.done / progress.total) * 100))}%` : '';
  const dialog = available.install === 'app' && (dialogOpen || downloading || phase === 'installing') && <Suspense fallback={null}><UpdateDialog /></Suspense>;
  // Downloaded and checked in the background (Settings, About, "Automatic"): only the restart is left.
  const have = available.install === 'app' && ready === available.version;
  if (dismissed === available.version && !downloading) return dialog || null;
  const go = () => {
    if (available.install === 'app') { openDialog(true); return; }
    if (available.install !== 'edition') { void openExternal(available.url); return; }
    // An edition's desktop app installs from the company's server and restarts.
    setInstalling(true);
    void install().catch((e) => { setInstalling(false); toast.error(`The update did not install: ${(e as Error)?.message ?? e}`); });
  };
  const busy = installing || downloading || phase === 'installing';
  return (
    <span className="flex items-center gap-1 text-accent">
      <button type="button" disabled={installing} onClick={go} className="flex items-center gap-1 rounded px-1 hover:bg-hover" title={available.notes || `${productName()} ${available.version} is available`}>
        <Icon name={busy ? 'Loader2' : available.install ? 'ArrowUpCircle' : 'Download'} size={11} className={busy ? 'animate-spin' : undefined} />
        {downloading ? `Downloading ${available.version}${pct}` : installing || phase === 'installing' ? `Installing ${available.version}…` : have ? `${installLabel(available)} · ${available.version}` : available.install ? `Update now · ${available.version}` : `Download ${available.version}`}
      </button>
      {!busy && <button type="button" onClick={dismiss} aria-label="Hide this update notice" className="rounded px-0.5 text-fg-subtle hover:bg-hover hover:text-fg"><Icon name="X" size={10} /></button>}
      {dialog}
    </span>
  );
}

/** The plan this device is on: "Always free", or the licence it has. */
function PlanChip() {
  const plan = planOf(useLicence((x) => x.status));
  const brand = useBrand((x) => x.brand);
  if (brand?.hideDevvy || hidesDevvy()) return null;
  return plan === 'community'
    ? <span title={FREE_PITCH} className="flex items-center gap-1 px-1"><Icon name="Sparkles" size={11} className="text-accent" />Always free</span>
    : <span className="flex items-center gap-1 text-accent"><Icon name="BadgeCheck" size={11} />{PLAN_NAMES[plan]}</span>;
}

/** Status-line text names the app: a company edition shows its own name. */
const named = (text: string) => text.replace(/\bDevvy\b/g, shortName());

export function StatusBar() {
  const s = useStore();
  const local = useLocalEngine((x) => x.status === 'connected');
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const e = tab ? findEntry(tab.modeId ?? tab.toolId) ?? findEntry(tab.toolId) : undefined;
  const env = s.envs.find((x) => x.id === s.activeEnvId);
  // The web app paired with Devvy on this computer: tools run there, as in the desktop app.
  const where = e ? localityText(e.tool, e.mode, { hosted: HOSTED, paired: local }) : null;
  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-line bg-canvas px-3 text-2xs text-fg-subtle">
      <span className="flex shrink-0 items-center gap-1.5">
        <span className={cn('h-1.5 w-1.5 rounded-full', s.backendUp ? 'bg-ok' : s.backendUp === false ? 'bg-fg-subtle' : 'bg-warn')} />
        Backend {s.backendUp ? 'connected' : s.backendUp === false ? 'offline' : 'checking'}
      </span>
      <RestartEngine />
      <LocalEngineChip />
      <CompanyChip />
      {where && <span className="hidden min-w-0 items-center gap-1.5 truncate md:flex" title={named(where.sentence)}><Icon name={where.icon} size={11} />{named(where.status)}</span>}
      <span className="ml-auto hidden shrink-0 items-center gap-1.5 sm:flex"><Icon name="Variable" size={11} />{env?.name ?? 'No environment'} · {env?.vars.length ?? 0} variable{env?.vars.length === 1 ? '' : 's'}</span>
      <span className="hidden shrink-0 lg:inline">{s.tabs.length} tab{s.tabs.length === 1 ? '' : 's'}</span>
      <UpdateChip />
      <PlanChip />
      <span className="ml-auto shrink-0 font-mono sm:ml-0">v{APP_VERSION}</span>
    </footer>
  );
}

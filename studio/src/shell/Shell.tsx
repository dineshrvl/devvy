import { useEffect, useMemo, useRef, useState } from 'react';
import * as ContextMenu from '@radix-ui/react-context-menu';
import { findEntry, isListed, listedTools, searchEntries, type Entry } from '~/core/registry';
import { CATEGORIES, type Tool } from '~/core/types';
import { useStore, type Pane, type Tab } from '~/state/store';
import { Badge, Empty, Icon, IconButton, Kbd, Select, TextInput, Tip } from '~/components/ui';
import { cn } from '~/lib/util';
import { FREE_PITCH, PLAN_NAMES, needsPro, planOf, useLicence, useUpgrade } from '~/platform/license';
import { WorkflowsPane } from '~/workflows/ui/Pane';
import { AccountButton } from './HostedGate';
import { desktopOnly } from '~/core/reach';
import { HOSTED } from '~/platform/hosted';
import { useLocalEngine } from '~/platform/localEngine';
import { LocalEngineChip } from './LocalEngine';
import { APP_VERSION, useUpdate } from '~/platform/version';
import { useBrand } from '~/platform/brand';
import { openExternal } from '~/platform/host';
import { RestartEngine } from './RestartEngine';
import { focusLabel, inFocus } from '~/core/functions';
import { narrowNow, useNarrow } from '~/components/panels';

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect width="24" height="24" rx="6" fill="#0F1B1F" />
      <circle cx="8.7" cy="13.5" r="3.35" stroke="#fff" strokeWidth="2.3" />
      <path d="M12.05 5.7v11.6" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" />
      <path d="M15.5 17.6l3.1-11.2" stroke="#22D3EE" strokeWidth="2.3" strokeLinecap="round" />
    </svg>
  );
}

export function TopBar() {
  const s = useStore();
  const licence = useLicence((x) => x.status);
  const brand = useBrand((x) => x.brand);
  return (
    <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-canvas px-3" data-tauri-drag-region>
      <div className="flex shrink-0 items-center gap-2 md:w-[292px]">
        {brand?.logo ? <img src={brand.logo} alt="" width={22} height={22} className="h-[22px] w-[22px] rounded-md object-contain" /> : <Logo />}
        <span className="truncate text-[13px] font-semibold tracking-tight">{brand?.name ?? 'Devvy Studio'}</span>
        <button type="button" onClick={() => s.set({ settingsOpen: true })} title="Plan and licence"><Badge tone={licence?.pro ? 'accent' : 'muted'}>{PLAN_NAMES[planOf(licence)]}</Badge></button>
      </div>
      <button type="button" onClick={() => s.set({ paletteOpen: true })}
        className="mx-auto flex h-7 w-full min-w-0 max-w-[460px] items-center gap-2 whitespace-nowrap rounded-md border border-line bg-panel px-2.5 text-xs text-fg-subtle transition-colors hover:border-line-strong hover:text-fg-muted">
        <Icon name="Search" size={13} />
        <span className="min-w-0 flex-1 truncate text-left">Search tools</span>
        <span className="hidden shrink-0 gap-0.5 sm:flex"><Kbd>⌘</Kbd><Kbd>K</Kbd></span>
      </button>
      <div className="flex shrink-0 items-center gap-1.5">
        <Tip label="Active environment for {{variables}}">
          <div className="hidden w-[130px] sm:block"><Select value={s.activeEnvId ?? ''} onChange={(v) => s.set({ activeEnvId: v })} choices={s.envs.map((e) => ({ value: e.id, label: e.name }))} /></div>
        </Tip>
        <IconButton label="Environments & variables" icon="Variable" onClick={() => s.set({ pane: 'variables', sidebarOpen: true })} />
        <IconButton label={s.theme === 'dark' ? 'Light theme' : 'Dark theme'} icon={s.theme === 'dark' ? 'Sun' : 'Moon'} onClick={s.toggleTheme} />
        <IconButton label="Settings" icon="Settings" onClick={() => s.set({ settingsOpen: true })} />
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
      {RAIL.map((r) => {
        const on = s.pane === r.id && s.sidebarOpen;
        return (
          <Tip key={r.id} label={r.label} side="right">
            <button type="button" aria-label={r.label} aria-pressed={on}
              onClick={() => s.set(on ? { sidebarOpen: false } : { pane: r.id, sidebarOpen: true })}
              className={cn('relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors',
                on ? 'bg-raised text-accent' : 'text-fg-subtle hover:bg-raised hover:text-fg')}>
              {on && <span className="absolute -left-1.5 h-5 w-[3px] rounded-r bg-accent" />}
              <Icon name={r.icon} size={17} strokeWidth={1.7} />
            </button>
          </Tip>
        );
      })}
      <div className="flex-1" />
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

function EntryRow({ slug, name, tool, sub, count, indent }: { slug: string; name: string; tool: Tool; sub?: string; count?: number; indent?: boolean }) {
  const openEntry = useStore((s) => s.openEntry);
  const toolClick = useStore((s) => s.toolClick);
  const active = useStore((s) => { const t = s.tabs.find((x) => x.id === s.activeTabId); return !!t && (t.entry === slug || (t.toolId === slug)); });
  const fav = useStore((s) => s.favorites.includes(slug));
  const toggleFavorite = useStore((s) => s.toggleFavorite);
  const isPro = useLicence((x) => needsPro(x.status?.policy, tool) && !x.status?.pro);
  return (
    <div className={cn('group flex h-7 items-center rounded-md pr-1 text-xs transition-colors', indent ? 'pl-7' : 'pl-2',
      active ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left"
        title={`${tool.description}\n${toolClick === 'new' ? 'Opens a new tab. Ctrl/Cmd-click: go to its open tab.' : 'Goes to its open tab. Ctrl/Cmd-click: new tab.'}`}
        onClick={(e) => openEntry(slug, { newTab: (toolClick !== 'reuse') !== (e.metaKey || e.ctrlKey) })}>
        {!indent && <Icon name={tool.icon ?? CATEGORIES.find((c) => c.id === tool.category)?.icon} size={13} className="shrink-0 text-fg-subtle" />}
        <span className="truncate">{name}</span>
        {sub && <span className="truncate text-2xs text-fg-subtle">{sub}</span>}
      </button>
      {isPro && <Icon name="Lock" size={11} className="mr-1 shrink-0 text-warn" aria-label="Pro" />}
      {count && count > 1 ? <span className="mr-1 font-mono text-[10px] text-fg-subtle group-hover:hidden">{count}</span> : null}
      <button type="button" aria-label={fav ? 'Remove from favourites' : 'Add to favourites'} onClick={() => toggleFavorite(slug)}
        className={cn('rounded p-0.5', fav ? 'text-warn' : 'hidden text-fg-subtle hover:text-fg group-hover:block focus:block')}>
        <Icon name="Star" size={12} className={fav ? 'fill-current' : ''} />
      </button>
    </div>
  );
}

function ToolsPane() {
  const s = useStore();
  const [q, setQ] = useState('');
  const follow = s.treeFocus && s.focus.length > 0;
  const groups = useMemo(() => CATEGORIES.map((c) => ({ c, tools: listedTools().filter((t) => t.category === c.id && (!follow || inFocus(t, s.focus))).sort((a, b) => a.name.localeCompare(b.name)) })).filter((g) => g.tools.length), [s.userTools, follow, s.focus, s.access]); // eslint-disable-line react-hooks/exhaustive-deps
  const hits = useMemo(() => searchEntries(q, 80), [q, s.access]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="p-2">
        <div className="relative">
          <Icon name="Search" size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter tools" className="pl-7" aria-label="Filter tools" />
          {q && <button type="button" aria-label="Clear filter" onClick={() => setQ('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-fg-subtle hover:text-fg"><Icon name="X" size={12} /></button>}
        </div>
        {s.focus.length > 0 && !q && (
          <div className="mt-1.5 flex h-6 items-center gap-1 px-1 text-2xs text-fg-subtle">
            <Icon name="Crosshair" size={11} className={follow ? 'text-accent' : ''} />
            {follow
              ? <><span className="min-w-0 truncate">Focus: <span className="text-fg-muted">{focusLabel(s.focus)}</span></span><span aria-hidden>·</span>
                  <button type="button" onClick={() => s.set({ treeFocus: false })} className="shrink-0 text-accent hover:underline">Show all</button></>
              : <><span className="shrink-0">All tools</span><span aria-hidden>·</span>
                  <button type="button" onClick={() => s.set({ treeFocus: true })} title="Show only the tools in your Home focus" className="min-w-0 truncate text-accent hover:underline">Focus: {focusLabel(s.focus)}</button></>}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-3 scroll-thin">
        {q ? (hits.length ? hits.map((e) => <EntryRow key={e.slug} slug={e.slug} name={e.name} tool={e.tool} sub={e.mode || e.slug !== e.tool.id ? e.tool.name : undefined} />)
          : <Empty icon="SearchX" title="No tools match" hint="Try a shorter or different word." />)
          : groups.map(({ c, tools }) => {
            const open = s.expanded.includes(c.id);
            const n = tools.reduce((k, t) => k + Math.max(1, (t.modes?.length ?? 0) + (t.aliases?.length ?? 0)), 0);
            return (
              <div key={c.id} className="mb-0.5">
                <button type="button" onClick={() => s.toggleExpanded(c.id)} aria-expanded={open}
                  className="flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-xs font-medium text-fg hover:bg-raised">
                  <span className="flex h-5 w-5 items-center justify-center rounded-md" style={{ background: `hsl(${c.hue} 70% 50% / 0.14)`, color: `hsl(${c.hue} 75% 62%)` }}>
                    <Icon name={c.icon} size={12} strokeWidth={2} />
                  </span>
                  <span className="flex-1 text-left">{c.name}</span>
                  <span className="font-mono text-[10px] font-normal text-fg-subtle">{n}</span>
                  <Icon name="ChevronRight" size={13} className={cn('text-fg-subtle transition-transform', open && 'rotate-90')} />
                </button>
                {open && <div className="mb-1.5 ml-[13px] border-l border-line pl-1">
                  {tools.map((t) => <EntryRow key={t.id} slug={t.id} name={t.name} tool={t} count={(t.modes?.length ?? 0) + (t.aliases?.length ?? 0)} />)}
                </div>}
              </div>
            );
          })}
      </div>
    </>
  );
}

function SlugList({ slugs, empty }: { slugs: string[]; empty: React.ReactNode }) {
  useStore((s) => s.access);
  // Favourites and recents skip tools turned off for the active role (access/runtime.ts).
  const list = (slugs.map((sl) => findEntry(sl)).filter(Boolean) as Entry[]).filter((e) => isListed(e.tool));
  if (!list.length) return <>{empty}</>;
  return <div className="min-h-0 flex-1 overflow-auto p-2 scroll-thin">{list.map((e) => <EntryRow key={e.slug} slug={e.slug} name={e.name} tool={e.tool} sub={e.slug !== e.tool.id ? e.tool.name : undefined} />)}</div>;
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

export function TabBar() {
  const s = useStore();
  /** Close every tab on one side of this one; this one becomes active if the active tab was closed. */
  const closeSide = (id: string, side: 'left' | 'right') => {
    const i = s.tabs.findIndex((x) => x.id === id);
    if (i < 0) return;
    const tabs = side === 'left' ? s.tabs.slice(i) : s.tabs.slice(0, i + 1);
    s.set({ tabs, activeTabId: tabs.some((x) => x.id === s.activeTabId) ? s.activeTabId : id });
  };
  const [editing, setEditing] = useState<string | null>(null);
  const drag = useRef<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { strip.current?.querySelector('[data-active=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [s.activeTabId]);
  if (!s.tabs.length) return null;
  const label = (t: Tab) => { const e = t.entry ? findEntry(t.entry) : undefined; return t.title ?? (e && e.tool.id === t.toolId ? e.tool.name : findEntry(t.toolId)?.name) ?? t.toolId; };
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
                  onDragStart={() => { drag.current = i; }} onDragOver={(e) => e.preventDefault()}
                  onDrop={() => { if (drag.current !== null) s.moveTab(drag.current, i); drag.current = null; }}
                  onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); s.closeTab(t.id); } }}
                  onClick={() => s.activate(t.id)} onDoubleClick={() => setEditing(t.id)}
                  className={cn('group relative flex min-w-[120px] max-w-[200px] cursor-default select-none items-center gap-2 border-r border-line pl-3 pr-1.5 text-xs',
                    on ? 'bg-panel text-fg' : 'text-fg-muted hover:bg-panel/60 hover:text-fg')}>
                  {on && <span className="absolute inset-x-0 top-0 h-[2px] bg-accent" />}
                  <Icon name={tool?.icon ?? CATEGORIES.find((c) => c.id === tool?.category)?.icon} size={13} className={cn('shrink-0', on ? 'text-accent' : 'text-fg-subtle')} />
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
                  {([['Rename', () => setEditing(t.id)], ['Duplicate', () => s.duplicateTab(t.id)], ['Close', () => s.closeTab(t.id)], ['Close others', () => s.closeOthers(t.id)], ['Close tabs to the left', () => closeSide(t.id, 'left')], ['Close tabs to the right', () => closeSide(t.id, 'right')], ['Close all', () => s.set({ tabs: [], activeTabId: null })]] as [string, () => void][]).map(([l, fn]) => (
                    <ContextMenu.Item key={l} onSelect={fn} className="flex h-7 cursor-default items-center rounded-md px-2 text-fg outline-none data-[highlighted]:bg-hover">{l}</ContextMenu.Item>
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

/** A newer release exists: open its download page, or hide the notice for this version. */
function UpdateChip() {
  const { available, dismissed, dismiss } = useUpdate();
  if (!available || dismissed === available.version) return null;
  return (
    <span className="flex items-center gap-1 text-accent">
      <button type="button" onClick={() => void openExternal(available.url)} className="flex items-center gap-1 rounded px-1 hover:bg-hover" title={available.notes || `Devvy Studio ${available.version} is available`}>
        <Icon name="ArrowUpCircle" size={11} />Update to {available.version}
      </button>
      <button type="button" onClick={dismiss} aria-label="Hide this update notice" className="rounded px-0.5 text-fg-subtle hover:bg-hover hover:text-fg"><Icon name="X" size={10} /></button>
    </span>
  );
}

/** The plan this device is on; on Free it opens the upgrade dialog. */
function PlanChip() {
  const plan = planOf(useLicence((x) => x.status));
  const open = useUpgrade((x) => x.open);
  const brand = useBrand((x) => x.brand);
  if (brand?.hideDevvy) return null;
  return plan === 'community'
    ? <button type="button" title={FREE_PITCH} onClick={() => open({ plan: 'pro' })} className="flex items-center gap-1 rounded px-1 hover:bg-hover hover:text-fg"><Icon name="Sparkles" size={11} className="text-accent" />Free</button>
    : <span className="flex items-center gap-1 text-accent"><Icon name="BadgeCheck" size={11} />{PLAN_NAMES[plan]}</span>;
}

export function StatusBar() {
  const s = useStore();
  const local = useLocalEngine((x) => x.status === 'connected');
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const e = tab ? findEntry(tab.modeId ?? tab.toolId) ?? findEntry(tab.toolId) : undefined;
  const env = s.envs.find((x) => x.id === s.activeEnvId);
  const runsOnBackend = e?.mode?.runsOn === 'backend' || e?.tool.needsBackend;
  const desktop = !!e && runsOnBackend && desktopOnly(e.tool);
  const optionalBackend = !runsOnBackend && (e?.mode?.usesBackendWhenAvailable || e?.tool.usesBackendWhenAvailable);
  // The web app paired with Devvy on this computer: tools run there, as in the desktop app.
  const web = HOSTED && !local;
  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-line bg-canvas px-3 text-2xs text-fg-subtle">
      <span className="flex shrink-0 items-center gap-1.5">
        <span className={cn('h-1.5 w-1.5 rounded-full', s.backendUp ? 'bg-ok' : s.backendUp === false ? 'bg-fg-subtle' : 'bg-warn')} />
        Backend {s.backendUp ? 'connected' : s.backendUp === false ? 'offline' : 'checking'}
      </span>
      <RestartEngine />
      <LocalEngineChip />
      {e && <span className="hidden min-w-0 items-center gap-1.5 truncate md:flex"><Icon name={runsOnBackend ? 'Server' : 'Lock'} size={11} />{desktop ? (web ? 'Desktop app and VS Code only: free there' : 'Runs on your computer, through your Devvy backend') : runsOnBackend ? (web ? 'Runs free in the desktop app or VS Code' : 'Runs on your computer, through your Devvy backend') : optionalBackend ? 'Runs on this device, or on your Devvy backend when it is running' : 'Runs on this device, nothing uploaded'}</span>}
      <span className="ml-auto hidden shrink-0 items-center gap-1.5 sm:flex"><Icon name="Variable" size={11} />{env?.name ?? 'No environment'} · {env?.vars.length ?? 0} variable{env?.vars.length === 1 ? '' : 's'}</span>
      <span className="hidden shrink-0 lg:inline">{s.tabs.length} tab{s.tabs.length === 1 ? '' : 's'}</span>
      <UpdateChip />
      <PlanChip />
      <span className="ml-auto shrink-0 font-mono sm:ml-0">v{APP_VERSION}</span>
    </footer>
  );
}

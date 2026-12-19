/**
 * The mobile edition's shell (docs/guide/mobile.md): a bottom tab bar (Home, Search, Saved, Files,
 * More), big touch targets, one tool at a time on a full-screen page, the phone's Back button closing
 * it, and every export going to the share sheet. Light and dark follow the phone unless picked in More.
 *
 * Tools themselves are the same components as on the desktop (ToolHost): their layouts respond to the
 * narrow screen (workbench/Workbench.tsx, workbench/ToolFrame.tsx), they are not copies. The public
 * website uses this layout automatically but keeps its full catalogue; the installable edition is curated.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { SERVERS } from '~/platform/servers';
import { Toaster, toast } from 'sonner';
import * as Tooltip from '@radix-ui/react-tooltip';
import { findEntry, listedTools, searchEntries, type Entry } from '~/core/registry';
import { CATEGORIES, type Tool } from '~/core/types';
import { MOBILE_GROUPS } from '~/core/mobile';
import { useStore } from '~/state/store';
import { Icon } from '~/components/ui';
import { cn, formatBytes } from '~/lib/util';
import { ToolHost } from '~/shell/ToolHost';
import { Logo } from '~/shell/Shell';
import { Settings } from '~/shell/Settings';
import { SaveToCollectionHost } from '~/shell/SaveToCollectionHost';
import { EnterpriseNote } from '~/shell/EnterpriseNote';
import { RequestToolDialog, useRequestTool } from '~/shell/RequestTool';
import { isMobileBuild, isMobileEdition, switchToFullApp } from '~/platform/surface';
import { PLAN_NAMES, planOf, useLicence } from '~/platform/license';
import { HOSTED, accountsAvailable, signOut, useAccount } from '~/platform/hosted';
import { shows } from '~/platform/edition';
import { watchBackend } from '~/platform/backendStatus';
import { MOBILE_PLAN } from './plan';
import { ExportSheet, BigButton, canShareFiles, offerStored, saveToDevice, shareFile } from './exportSheet';
import { Sheet } from './Sheet';
import { deleteFile, getFile, keepFile, useFiles, type StoredFile } from './files';
import { openWith, suggestionsFor } from './openWith';
import { fullToolCount } from './install';
import { keepAllOffline, promptInstall, startPwa, takeSharedFiles, usePwa } from './pwa';

const CollectionsPane = lazy(() => import('~/shell/Collections').then((m) => ({ default: m.CollectionsPane })));

type TabId = 'home' | 'search' | 'saved' | 'files' | 'more';
const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: 'home', label: 'Home', icon: 'House' },
  { id: 'search', label: 'Search', icon: 'Search' },
  { id: 'saved', label: 'Saved', icon: 'Star' },
  { id: 'files', label: 'Files', icon: 'FolderOpen' },
  { id: 'more', label: 'More', icon: 'Ellipsis' },
];

const hueOf = (t?: Tool) => CATEGORIES.find((c) => c.id === t?.category)?.hue ?? 200;

export default function MobileApp() {
  const s = useStore();
  const [tab, setTab] = useState<TabId>('home');
  const active = s.tabs.find((t) => t.id === s.activeTabId);

  // Theme: as the desktop app does, following the phone when set to "system".
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', s.theme === 'dark');
    if (s.activeTheme === 'dark' || s.activeTheme === 'light') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', s.activeTheme);
    root.style.colorScheme = s.theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', s.theme === 'dark' ? '#0f1013' : '#ffffff');
  }, [s.theme, s.activeTheme]);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const on = () => useStore.getState().applyTheme();
    on();
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, []);

  useEffect(() => { if (!isMobileEdition()) return watchBackend(); }, []);

  useEffect(() => {
    startPwa();
    void useFiles.getState().refresh();
    void takeSharedFiles().then((n) => { if (n) { setTab('files'); toast.success(n === 1 ? 'File received' : `${n} files received`); } });
  }, []);

  useEffect(() => {
    const openShared = () => { if (/[#&]play=/.test(window.location.hash)) openTool('code-playground'); };
    openShared();
    window.addEventListener('hashchange', openShared);
    return () => window.removeEventListener('hashchange', openShared);
  }, []);

  // The phone's Back button closes the tool page.
  const pushed = useRef(false);
  useEffect(() => {
    if (active && !pushed.current) {
      if (!(window.history.state as { devvyTool?: boolean } | null)?.devvyTool) window.history.pushState({ devvyTool: true }, '');
      pushed.current = true;
    }
    if (!active) pushed.current = false;
  }, [active]);
  useEffect(() => {
    const onPop = () => {
      const st = useStore.getState();
      if (st.activeTabId) { pushed.current = false; st.set({ tabs: [], activeTabId: null }); }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  return (
    <Tooltip.Provider delayDuration={600}>
      <div className="flex h-full min-w-0 flex-col bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-fg" data-testid="mobile-app">
        {active ? (
          <div className="relative min-h-0 flex-1 pt-[env(safe-area-inset-top)]" data-testid="mobile-tool">
            <ToolHost tab={active} active />
          </div>
        ) : (
          <>
            <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-[env(safe-area-inset-top)]">
              {tab === 'home' && <HomeTab onSearch={() => setTab('search')} />}
              {tab === 'search' && <SearchTab />}
              {tab === 'saved' && <SavedTab />}
              {tab === 'files' && <FilesTab />}
              {tab === 'more' && <MoreTab />}
            </main>
            <nav aria-label="Main" className="flex shrink-0 border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
              {TABS.map((t) => (
                <button key={t.id} type="button" onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}
                  className={cn('flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium', tab === t.id ? 'text-accent' : 'text-fg-subtle')}>
                  <Icon name={t.icon} size={22} strokeWidth={tab === t.id ? 2.2 : 1.8} className={tab === t.id && t.id === 'saved' ? 'fill-current' : ''} />
                  {t.label}
                </button>
              ))}
            </nav>
          </>
        )}
      </div>
      <ExportSheet />
      <Settings />
      {!isMobileEdition() && shows('collections') && <SaveToCollectionHost />}
      <EnterpriseNote />
      <RequestToolDialog />
      <Toaster theme={s.theme} position="top-center" toastOptions={{ className: '!bg-raised !text-fg !border-line-strong !text-sm' }} duration={2200} />
    </Tooltip.Provider>
  );
}

export function openTool(slug: string) { useStore.getState().openEntry(slug, { newTab: true }); }

// ---------------- Home ----------------

function HomeTab({ onSearch }: { onSearch: () => void }) {
  const favs = useStore((s) => s.favorites);
  const recents = useStore((s) => s.recents);
  const pwa = usePwa();
  const groups = useMemo(() => MOBILE_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => findEntry(i.slug)) })).filter((g) => g.items.length), []);
  const [pick, setPick] = useState(groups[0]?.id);
  const refs = useRef<Record<string, HTMLElement | null>>({});
  const quick = [...new Set([...recents, ...favs])].map((x) => findEntry(x)).filter((e): e is Entry => !!e).slice(0, 8);
  const count = useMemo(() => listedTools().reduce((n, t) => n + Math.max(1, t.modes?.length ?? 0), 0), []);
  return (
    <div className="pb-6" data-testid="mobile-home">
      <header className="flex items-center gap-3 px-4 pb-3 pt-4">
        <Logo size={34} />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">Devvy</h1>
          <p className="text-xs text-fg-muted">{count} tools. {isMobileEdition() ? 'Your files never leave this phone.' : 'Private by default, backend-powered when you need more.'}</p>
        </div>
      </header>
      <div className="px-4">
        <button type="button" onClick={onSearch} className="flex h-12 w-full items-center gap-3 rounded-2xl border border-line-strong bg-raised px-4 text-[15px] text-fg-subtle active:bg-hover">
          <Icon name="Search" size={18} /><span>What do you need to do?</span>
        </button>
      </div>
      {pwa.installable && !pwa.installed && (
        <div className="mx-4 mt-3 flex items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 p-3">
          <Icon name="Download" size={20} className="shrink-0 text-accent" />
          <div className="min-w-0 flex-1 text-sm">Install Devvy: opens like an app and works offline.</div>
          <button type="button" onClick={() => void promptInstall()} className="h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg">Install</button>
        </div>
      )}
      <div className="mt-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="tablist" aria-label="Who it is for">
        {groups.map((g) => (
          <button key={g.id} type="button" role="tab" aria-selected={pick === g.id}
            onClick={() => { setPick(g.id); refs.current[g.id]?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
            className={cn('flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium', pick === g.id ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-panel text-fg-muted')}>
            <Icon name={g.icon} size={16} />{g.name}
          </button>
        ))}
      </div>
      {quick.length > 0 && (
        <section className="mt-5">
          <h2 className="px-4 text-sm font-semibold text-fg">Jump back in</h2>
          <div className="mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {quick.map((e) => (
              <button key={e.slug} type="button" onClick={() => openTool(e.slug)}
                className="flex h-11 max-w-[220px] shrink-0 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm text-fg active:bg-hover">
                <Icon name={e.tool.icon} size={16} style={{ color: `hsl(${hueOf(e.tool)} 70% 50%)` }} /><span className="truncate">{e.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {groups.map((g) => (
        <section key={g.id} ref={(el) => { refs.current[g.id] = el; }} className="mt-6 scroll-mt-2 px-4" aria-labelledby={`grp-${g.id}`}>
          <div className="flex items-baseline gap-2">
            <h2 id={`grp-${g.id}`} className="text-base font-semibold text-fg">{g.name}</h2>
            <span className="truncate text-xs text-fg-subtle">{g.blurb}</span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 min-[400px]:grid-cols-4">
            {g.items.map((i) => {
              const e = findEntry(i.slug)!;
              const hue = hueOf(e.tool);
              return (
                <button key={i.slug} type="button" onClick={() => openTool(i.slug)} data-slug={i.slug}
                  className="flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-panel px-1.5 py-3 text-center active:bg-hover">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: `hsl(${hue} 70% 50% / 0.14)`, color: `hsl(${hue} 70% 45%)` }}>
                    <Icon name={i.icon} size={20} />
                  </span>
                  <span className="line-clamp-2 text-[12.5px] font-medium leading-tight text-fg">{i.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      <div className="mt-6 px-4">
        <button type="button" onClick={onSearch} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-line bg-panel text-sm font-medium text-fg active:bg-hover">
          <Icon name="LayoutGrid" size={18} />Browse every tool
        </button>
      </div>
    </div>
  );
}

// ---------------- Search ----------------

function ToolRow({ e, sub }: { e: Entry; sub?: string }) {
  const hue = hueOf(e.tool);
  return (
    <button type="button" onClick={() => openTool(e.slug)} data-slug={e.slug}
      className="flex min-h-[60px] w-full items-center gap-3 border-b border-line px-4 py-2 text-left active:bg-hover">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: `hsl(${hue} 70% 50% / 0.14)`, color: `hsl(${hue} 70% 45%)` }}>
        <Icon name={e.tool.icon} size={19} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-fg">{e.name}</span>
        <span className="block truncate text-xs text-fg-subtle">{sub ?? (e.mode || e.alias ? e.tool.name : e.tool.description)}</span>
      </span>
      <Icon name="ChevronRight" size={18} className="shrink-0 text-fg-subtle" />
    </button>
  );
}

function SearchTab() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const results = useMemo(() => (q.trim() ? searchEntries(q, 60) : []), [q]);
  const tools = useMemo(() => listedTools(), []);
  const cats = useMemo(() => CATEGORIES.map((c) => ({ c, list: tools.filter((t) => t.category === c.id) })).filter((x) => x.list.length), [tools]);
  const picked = cats.find((x) => x.c.id === cat);
  return (
    <div data-testid="mobile-search">
      <div className="sticky top-0 z-10 border-b border-line bg-canvas/95 px-4 py-3 backdrop-blur">
        <label className="flex h-12 items-center gap-3 rounded-2xl border border-line-strong bg-raised px-4 focus-within:border-accent">
          <Icon name="Search" size={18} className="text-fg-subtle" />
          <input autoFocus type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Merge PDF, resize photo, invoice…"
            aria-label="Search tools" className="h-full min-w-0 flex-1 bg-transparent text-base text-fg placeholder:text-fg-subtle focus:outline-none" />
          {q && <button type="button" aria-label="Clear" onClick={() => setQ('')} className="-mr-2 flex h-10 w-10 items-center justify-center text-fg-subtle"><Icon name="X" size={18} /></button>}
        </label>
      </div>
      {q.trim() ? (
        results.length ? results.map((e) => <ToolRow key={e.slug} e={e} />)
          : (
            <div className="px-4 py-10 text-center text-sm text-fg-subtle">
              <p>{isMobileEdition() ? 'No tool for that yet. Developer tools are in the desktop app.' : 'No tool for that yet. Try a shorter search, or ask us to build it.'}</p>
              <button type="button" onClick={() => useRequestTool.getState().show(q.trim())} className="mt-3 inline-flex h-11 items-center gap-2 rounded-xl bg-accent/12 px-4 font-medium text-accent"><Icon name="Lightbulb" size={16} />Request “{q.trim()}”: we build it free</button>
            </div>
          )
      ) : picked ? (
        <div>
          <button type="button" onClick={() => setCat(null)} className="flex h-12 items-center gap-2 px-4 text-sm font-medium text-accent"><Icon name="ChevronLeft" size={18} />All categories</button>
          <h2 className="px-4 pb-2 text-base font-semibold">{picked.c.name}</h2>
          {picked.list.flatMap((t) => {
            const head = findEntry(t.id);
            const modes = (t.modes ?? []).length > 1 ? (t.modes ?? []).map((m) => findEntry(m.id)).filter((x): x is Entry => !!x && x.tool.id === t.id) : [];
            return [head && <ToolRow key={t.id} e={head} sub={modes.length ? `${modes.length} tools` : undefined} />];
          })}
        </div>
      ) : (
        <div className="px-4 pt-3">
          <h2 className="pb-2 text-sm font-semibold text-fg">Categories</h2>
          <div className="grid grid-cols-2 gap-2">
            {cats.map(({ c, list }) => (
              <button key={c.id} type="button" onClick={() => setCat(c.id)}
                className="flex h-16 items-center gap-3 rounded-2xl border border-line bg-panel px-3 text-left active:bg-hover">
                <Icon name={c.icon} size={20} style={{ color: `hsl(${c.hue} 70% 45%)` }} />
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{c.name}</span><span className="text-xs text-fg-subtle">{list.length} screens</span></span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- Saved ----------------

function SavedTab() {
  const s = useStore();
  const [which, setWhich] = useState<'favorites' | 'recent'>(s.favorites.length ? 'favorites' : 'recent');
  const list = (which === 'favorites' ? s.favorites : s.recents).map((x) => findEntry(x)).filter((e): e is Entry => !!e);
  return (
    <div data-testid="mobile-saved">
      <h1 className="px-4 pb-2 pt-5 text-xl font-semibold">Saved</h1>
      <div className="mx-4 mb-2 grid grid-cols-2 rounded-xl bg-raised p-1" role="tablist">
        {(['favorites', 'recent'] as const).map((w) => (
          <button key={w} type="button" role="tab" aria-selected={which === w} onClick={() => setWhich(w)}
            className={cn('h-10 rounded-lg text-sm font-medium', which === w ? 'bg-panel text-fg shadow-sm' : 'text-fg-muted')}>
            {w === 'favorites' ? 'Favourites' : 'Recent'}
          </button>
        ))}
      </div>
      {list.length ? list.map((e) => <ToolRow key={e.slug} e={e} />) : (
        <p className="px-6 py-12 text-center text-sm text-fg-subtle">
          {which === 'favorites' ? 'Tap the star on any tool to keep it here.' : 'Tools you open appear here.'}
        </p>
      )}
    </div>
  );
}

// ---------------- Files ----------------

const ORIGIN: Record<StoredFile['origin'], string> = { made: 'Made here', shared: 'Shared with Devvy', picked: 'Opened' };

function FilesTab() {
  const { files, loaded } = useFiles();
  const [open, setOpen] = useState<{ meta: StoredFile; file: File } | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const cam = useRef<HTMLInputElement>(null);
  const take = async (list: FileList | null) => {
    const f = list?.[0];
    if (!f) return;
    const id = await keepFile(f, f.name, 'picked');
    setOpen({ meta: { id, name: f.name, type: f.type, size: f.size, added: Date.now(), origin: 'picked' }, file: f });
  };
  const show = async (meta: StoredFile) => { const file = await getFile(meta.id); if (file) setOpen({ meta, file }); else toast.error('That file is gone'); };
  return (
    <div data-testid="mobile-files">
      <h1 className="px-4 pb-1 pt-5 text-xl font-semibold">Files</h1>
      <p className="px-4 pb-3 text-xs text-fg-subtle">Files you make or share into Devvy are kept on this device. {isMobileEdition() ? 'Nothing is uploaded.' : 'Each tool says if it needs a server.'}</p>
      <div className="grid grid-cols-2 gap-2 px-4">
        <input ref={pick} type="file" hidden onChange={(e) => { void take(e.target.files); e.target.value = ''; }} />
        <input ref={cam} type="file" hidden accept="image/*" capture="environment" onChange={(e) => { void take(e.target.files); e.target.value = ''; }} />
        <BigButton icon="FolderOpen" label="Open a file" primary onClick={() => pick.current?.click()} />
        <BigButton icon="Camera" label="Take a photo" onClick={() => cam.current?.click()} />
      </div>
      <div className="mt-4">
        {loaded && !files.length && <p className="px-6 py-10 text-center text-sm text-fg-subtle">No files yet. Open one to see what you can do with it, or share a file to Devvy from another app.</p>}
        {files.map((f) => (
          <button key={f.id} type="button" onClick={() => void show(f)} className="flex min-h-[60px] w-full items-center gap-3 border-b border-line px-4 py-2 text-left active:bg-hover">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-raised text-fg-muted"><Icon name={fileIcon(f)} size={19} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{f.name}</span>
              <span className="block truncate text-xs text-fg-subtle">{formatBytes(f.size)} · {ORIGIN[f.origin]} · {new Date(f.added).toLocaleDateString()}</span>
            </span>
          </button>
        ))}
      </div>
      <Sheet open={!!open} onOpenChange={(o) => { if (!o) setOpen(null); }} title={open?.meta.name ?? ''}>
        {open && <FileActions meta={open.meta} file={open.file} onDone={() => setOpen(null)} />}
      </Sheet>
    </div>
  );
}

function fileIcon(f: { type: string }) {
  if (f.type.startsWith('image/')) return 'Image';
  if (f.type.startsWith('video/')) return 'FilePlay';
  if (f.type.startsWith('audio/')) return 'FileMusic';
  if (f.type === 'application/pdf') return 'FileText';
  return 'File';
}

function FileActions({ meta, file, onDone }: { meta: StoredFile; file: File; onDone: () => void }) {
  const next = suggestionsFor(file);
  return (
    <div className="space-y-4" data-testid="file-actions">
      <div className="grid grid-cols-2 gap-2">
        <BigButton icon="Share2" label="Share" primary disabled={!canShareFiles(file)} onClick={() => void shareFile(file)} />
        <BigButton icon="Download" label="Save" onClick={() => void saveToDevice(file)} />
      </div>
      {next.length > 0 ? (
        <div>
          <div className="eyebrow mb-2">What do you want to do?</div>
          <div className="grid grid-cols-2 gap-2">
            {next.map((s) => (
              <button key={s.slug} type="button" onClick={() => { onDone(); void openWith(s.slug, file).then((ok) => { if (!ok) toast('Choose the file again in the tool'); }); }}
                className="flex min-h-[52px] items-center gap-2 rounded-xl border border-line bg-raised px-3 text-left text-sm active:bg-hover">
                <Icon name={s.icon} size={18} className="shrink-0 text-accent" /><span className="leading-tight">{s.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : <p className="text-sm text-fg-subtle">No tool on the phone opens this kind of file directly. Search for one, or share it to another app.</p>}
      <button type="button" onClick={() => { void deleteFile(meta.id); onDone(); }} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-medium text-danger active:bg-danger/10">
        <Icon name="Trash" size={18} />Delete from Devvy
      </button>
    </div>
  );
}

// ---------------- More ----------------

function Row({ icon, title, sub, onClick, right }: { icon: string; title: string; sub?: string; onClick?: () => void; right?: React.ReactNode }) {
  const C = onClick ? 'button' : 'div';
  return (
    <C type={onClick ? 'button' : undefined} onClick={onClick} className="flex min-h-[60px] w-full items-center gap-3 border-b border-line px-4 py-2 text-left active:bg-hover">
      <Icon name={icon} size={20} className="shrink-0 text-fg-muted" />
      <span className="min-w-0 flex-1"><span className="block text-[15px] text-fg">{title}</span>{sub && <span className="block text-xs text-fg-subtle">{sub}</span>}</span>
      {right}
    </C>
  );
}

function MoreTab() {
  const s = useStore();
  const pwa = usePwa();
  const licence = useLicence((x) => x.status);
  const account = useAccount((x) => x.user);
  const plan = PLAN_NAMES[planOf(licence)];
  const [privacy, setPrivacy] = useState(false);
  const [onOff, setOnOff] = useState(false);
  const [collections, setCollections] = useState(false);
  const choice = s.appTheme === 'system' ? 'system' : s.theme;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return (
    <div data-testid="mobile-more" className="pb-6">
      <h1 className="px-4 pb-3 pt-5 text-xl font-semibold">More</h1>
      <div className="px-4 pb-3">
        <div className="eyebrow mb-2">Appearance</div>
        <div className="grid grid-cols-3 rounded-xl bg-raised p-1" role="radiogroup" aria-label="Theme">
          {(['system', 'light', 'dark'] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={choice === t} onClick={() => s.pickTheme(t)}
              className={cn('h-10 rounded-lg text-sm font-medium capitalize', choice === t ? 'bg-panel text-fg shadow-sm' : 'text-fg-muted')}>{t}</button>
          ))}
        </div>
      </div>
      {isMobileEdition() && !pwa.installed && !('__TAURI_INTERNALS__' in window) && (
        pwa.installable
          ? <Row icon="Download" title="Install Devvy" sub="Opens like an app, works offline" onClick={() => void promptInstall()} />
          : <Row icon="Download" title="Install Devvy" sub={ios ? 'In Safari: Share, then Add to Home Screen' : 'In your browser menu: Install app or Add to Home screen'} />
      )}
      {isMobileBuild() && !('__TAURI_INTERNALS__' in window) && (
        <Row icon="CloudOff" title="Keep every tool for offline use"
          sub={pwa.offline === 'working' ? `Downloading… ${Math.round(pwa.offlineProgress * 100)}%` : pwa.offline === 'done' ? 'Done: every tool works without internet' : pwa.offline === 'error' ? 'Could not finish. Try again on Wi-Fi.' : 'Tools you have opened already work offline. This fetches the rest (best on Wi-Fi).'}
          onClick={pwa.offline === 'working' ? undefined : () => void keepAllOffline()} />
      )}
      <Row icon="ShieldCheck" title="Privacy" sub={isMobileEdition() ? 'Everything runs on this phone. Files are never uploaded.' : 'Most tools run on your device. Each tool says where its input goes.'} onClick={() => setPrivacy(true)} />
      <Row icon="ListChecks" title="What is on the phone" sub={isMobileEdition() ? `${listedTools().length} of ${fullToolCount()} screens. Developer tools are in the desktop app.` : `${listedTools().length} screens. Search or browse every tool.`} onClick={() => setOnOff(true)} />
      {!isMobileEdition() && shows('collections') && <Row icon="Bookmark" title="Collections" sub="Open saved tools and their inputs" onClick={() => setCollections(true)} />}
      <Row icon="BadgeCheck" title={plan === 'Free' ? 'Always free' : `Licence: ${plan}`} sub={isMobileEdition() ? MOBILE_PLAN.free : 'Always free: every tool.'} />
      {HOSTED && (accountsAvailable || account) && <Row icon={account ? 'LogOut' : 'UserRound'} title={account ? 'Sign out' : 'Sign in'} sub={account?.email}
        onClick={account ? () => void signOut() : () => useAccount.getState().set({ dialog: 'signin' })} />}
      <Row icon="Lightbulb" title="Request a tool" sub="Need a tool we don't have? Ask, and we build it free." onClick={() => useRequestTool.getState().show()} />
      <Row icon="Settings" title="Settings" sub="Language of numbers, variables and more" onClick={() => s.set({ settingsOpen: true })} />
      {SERVERS.site && <Row icon="Globe" title="Devvy on the web" sub={`${SERVERS.homeName}: desktop app, VS Code and more`} onClick={() => window.open(SERVERS.home, '_blank', 'noopener')} />}
      {!isMobileBuild() && <Row icon="Monitor" title="Use the full app" sub={isMobileEdition() ? 'The desktop layout with every tool' : 'Switch to the desktop layout'} onClick={switchToFullApp} />}
      <p className="px-4 pt-4 text-xs text-fg-subtle">Devvy {typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''} · Open source (AGPL-3.0)</p>
      <Sheet open={privacy} onOpenChange={setPrivacy} title="Privacy">
        <div className="space-y-3 pb-2 text-sm leading-relaxed text-fg-muted">
          {isMobileEdition() ? (<>
            <p><b className="text-fg">Your files stay on your phone.</b> Every tool in this app runs inside the app on your device: PDFs, photos, videos, documents and everything you type are processed here and never sent to a server.</p>
            <p>Files you make or share into Devvy are kept in the app's own storage on this phone until you delete them (Files tab), and the oldest are removed once they pass 300 MB.</p>
            <p>The only network requests are fetching the app's own code and, if you use the Currency Converter, the day's reference exchange rates. There are no accounts, no ads and no tracking.</p>
          </>) : (<>
            <p><b className="text-fg">Most tools run on your device.</b> Each tool says where its input goes. Heavy tools may use Devvy's server, which processes the input and does not keep it; desktop-only tools are available in the desktop app or VS Code.</p>
            <p>Files you make or share into Devvy are kept in this browser's storage until you delete them (Files tab), and the oldest are removed once they pass 300 MB.</p>
          </>)}
        </div>
      </Sheet>
      <Sheet open={onOff} onOpenChange={setOnOff} title="What is on the phone">
        <div className="space-y-3 pb-2 text-sm leading-relaxed text-fg-muted">
          {isMobileEdition() ? (<>
            <p>On: documents and PDFs, Word, Excel and PowerPoint files, photos and images, video and audio for posting, writing, money and small-business tools, QR codes and everyday calculators.</p>
            <p>Off: infrastructure and DevOps tools (Docker, databases, networks, workflows) and tools that need the Devvy engine on a computer, such as OCR, PDF passwords and AI background removal. They are in the free desktop app.</p>
          </>) : (<>
            <p>Every web tool is available here. The Home groups are shortcuts for common phone tasks; Search and Categories include the full catalogue.</p>
            <p>Some tools need a server or a computer. They explain what they need and where they run; you can also switch to the desktop layout from More.</p>
          </>)}
        </div>
      </Sheet>
      <Sheet open={collections} onOpenChange={setCollections} title="Collections" full>
        {collections && <Suspense fallback={null}><CollectionsPane /></Suspense>}
      </Sheet>
    </div>
  );
}

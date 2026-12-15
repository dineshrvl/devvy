import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { Mode, Tool } from '~/core/types';
import { HelpPanel } from './Help';
import { Badge, Icon, IconButton, Select } from '~/components/ui';
import { useStore } from '~/state/store';
import { hostStudio, isSingleToolView, isToolView, onShareRequest, request, requestFullScreen, useHostFullScreen } from '~/platform/host';
import { studioById, studioCategories, studioView } from '~/core/nav';
import type { ShareResultSource } from '~/components/ShareDialog';
import { isBuiltInTool } from '~/core/registry';
import { ReportToolProvider } from '~/components/ReportButton';
import { categoryInfo, hidesDevvy, shows } from '~/platform/edition';
import { openSaveDialog, SAVE_TAB_KEYS } from '~/collections/save';
import { breadcrumb } from '~/platform/editionFunctions';
import { captureToolErrors, setToolOnScreen } from '~/platform/toolErrors';
import { isMobile, isMobileEdition } from '~/platform/surface';

// The last error each tool showed, for "Report an issue": toasts and uncaught errors count too.
captureToolErrors(toast);
const ReportIssueDialog = lazy(() => import('~/components/ReportIssueDialog'));
// Share (a tool, Devvy, or a result): its own chunk, loaded on the first click.
const ShareDialog = lazy(() => import('~/components/ShareDialog'));

/**
 * The eyebrow above the tool's name: its category, or in a company edition with business functions
 * "Function › Category" for the function it was opened from (platform/editionFunctions.ts). The
 * function goes back to that function in the tools list.
 */
function Crumbs({ toolId, fallback }: { toolId: string; fallback?: string }) {
  const via = useStore((s) => { const t = s.tabs.find((x) => x.id === s.activeTabId && x.toolId === toolId) ?? s.tabs.find((x) => x.toolId === toolId); return t?.via; });
  // A studio's editor tab in the IDE: where the tab is, as the IDE's search and tool tree say it.
  const place = useStore((s) => {
    if (!hostStudio()) return undefined;
    const t = s.tabs.find((x) => x.id === s.activeTabId && x.toolId === toolId) ?? s.tabs.find((x) => x.toolId === toolId);
    return t?.studio ? `${t.studio}/${t.section ?? ''}` : undefined;
  });
  const current = useStore((s) => s.editionFunction);
  const where = place ? studioCrumb(place.split('/')[0], place.split('/')[1]) : undefined;
  if (where) return <div data-testid="tool-breadcrumb" className="eyebrow truncate leading-3">{where}</div>;
  const crumb = breadcrumb(toolId, via, current);
  if (!crumb) return <div className="eyebrow leading-3">{fallback}</div>;
  const show = () => {
    const { expanded, set } = useStore.getState();
    const key = `fn:${crumb.fn.id}/${crumb.cat.id}`;
    set({ editionFunction: crumb.fn.id, pane: 'tools', sidebarOpen: true, expanded: expanded.includes(key) ? expanded : [...expanded, key] });
  };
  return (
    <nav aria-label="Breadcrumb" data-testid="tool-breadcrumb" className="eyebrow flex min-w-0 items-center gap-1 leading-3">
      <button type="button" onClick={show} title={`Show ${crumb.fn.name} in the tools list`} className="truncate hover:text-fg hover:underline">{crumb.fn.name}</button>
      <span aria-hidden>›</span>
      <span className="truncate">{crumb.cat.name}</span>
    </nav>
  );
}

/**
 * "Category › Studio › Section" for a studio and section: the breadcrumb the IDE's Search Everywhere
 * and tool tree show for what opens there (jetbrains/…/catalog/Catalog.kt breadcrumb).
 */
export function studioCrumb(studioId: string | undefined, sectionId?: string): string | undefined {
  const s = studioById(studioId);
  if (!s) return undefined;
  const v = studioView(s, () => true);
  const cat = v ? studioCategories(v)[0] : s.category;
  const parts = [categoryInfo(cat)?.name ?? cat, s.name];
  const sec = s.sections.find((x) => x.id === sectionId);
  if (sec && s.sections.length > 1 && sec.name !== s.name) parts.push(sec.name);
  return parts.join(' › ');
}

const NarrowHeader = createContext(false);

/** The phone's Back: through the browser history, so the system Back button and this one agree (mobile/MobileApp.tsx). */
function goBack() {
  if ((window.history.state as { devvyTool?: boolean } | null)?.devvyTool) window.history.back();
  else useStore.getState().set({ tabs: [], activeTabId: null });
}
/** True while the tool's header is narrow (a narrow editor tab or window): its actions should take less room. */
export const useNarrowHeader = () => useContext(NarrowHeader);

/** Header shared by every tool: identity, favourite, per-tool actions, fullscreen. */
export function ToolFrame({ tool, favSlug, middle, actions, children, mode, onPickMode, active = true, shareResult }: {
  tool: Tool; favSlug: string; middle?: ReactNode; actions?: ReactNode; children: ReactNode;
  /** The result on screen, for Share → A result. Called only when that is chosen. */
  shareResult?: () => ShareResultSource | null;
  /** The mode on screen, for the help panel. */
  mode?: Mode; onPickMode?: (id: string) => void; active?: boolean }) {
  const [help, setHelp] = useState(false);
  const [report, setReport] = useState(false);
  const [share, setShare] = useState(false);
  // Your own tools have no page to link to and cannot open from a link: Share offers Devvy for them.
  const builtIn = isBuiltInTool(tool.id);
  // The editor's "Devvy: Share…" while this tool is in front.
  useEffect(() => (active && !hidesDevvy() ? onShareRequest(() => setShare(true)) : undefined), [active]);
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => { if (active) setToolOnScreen(tool.id); }, [active, tool.id]);
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'F1') { e.preventDefault(); setHelp((v) => !v); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
  // Starred as this mode, or as the whole tool (the VS Code sidebar stars tools): unstarring takes out both.
  const fav = useStore((s) => s.favorites.includes(favSlug) || s.favorites.includes(tool.id));
  const toggleFavorite = (slug: string) => {
    const { favorites, set: put } = useStore.getState();
    put({ favorites: fav ? favorites.filter((f) => f !== slug && f !== tool.id) : [...favorites, slug] });
  };
  const fullscreen = useStore((s) => s.fullscreen);
  const set = useStore((s) => s.set);
  const cat = categoryInfo(tool.category);
  const head = useRef<HTMLElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = head.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setNarrow(el.clientWidth < 600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const mobile = isMobile();
  const mobileCollections = mobile && !isMobileEdition() && shows('collections');
  return (
    <ReportToolProvider tool={{ id: tool.id, name: tool.name }}>
    <div className="flex h-full min-h-0 flex-col bg-panel">
      {mobile ? (
        // The phone: Back, the tool's name, star and help; its mode picker and actions on a row of their own.
        <header ref={head} className="shrink-0 border-b border-line">
          <div className="flex h-14 items-center gap-1 px-1">
            <button type="button" aria-label="Back" data-testid="tool-back" onClick={goBack}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg active:bg-hover"><Icon name="ArrowLeft" size={22} /></button>
            <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold text-fg">{tool.name}</h1>
            <button type="button" aria-label={fav ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={fav} onClick={() => toggleFavorite(favSlug)}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-hover ${fav ? 'text-warn' : 'text-fg-muted'}`}><Icon name="Star" size={20} className={fav ? 'fill-current' : ''} /></button>
            {!hidesDevvy() && <button type="button" aria-label="Share this tool or a result" onClick={() => setShare(true)} data-share-button
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg-muted active:bg-hover"><Icon name="Share2" size={20} /></button>}
            <button type="button" aria-label="About this tool" onClick={() => setHelp(true)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg-muted active:bg-hover"><Icon name="Info" size={20} /></button>
          </div>
          {(middle || actions || mobileCollections) && (
            <div className="flex min-h-[48px] items-center gap-2 overflow-x-auto px-3 pb-2 [scrollbar-width:none]" data-testid="tool-bar">
              <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none]">{middle}</div>
              <div className="flex shrink-0 items-center gap-1"><NarrowHeader.Provider value>{actions}{mobileCollections && <IconButton label="Save to collection…" icon="BookmarkPlus" data-save-to-collection onClick={() => openSaveDialog()} />}</NarrowHeader.Provider></div>
            </div>
          )}
        </header>
      ) : (
      <header ref={head} className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-3">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
          style={{ background: `hsl(${cat?.hue ?? 160} 70% 50% / 0.14)`, color: `hsl(${cat?.hue ?? 160} 75% 62%)` }}>
          <Icon name={tool.icon ?? cat?.icon} size={15} strokeWidth={1.9} />
        </div>
        <div className="min-w-0 shrink">
          <Crumbs toolId={tool.id} fallback={cat?.name} />
          <h1 className="truncate text-[13px] font-semibold leading-4 text-fg" title={tool.description}>{tool.name}</h1>
        </div>
        <IconButton label={fav ? 'Remove from favourites' : 'Add to favourites'} icon="Star" active={fav}
          onClick={() => toggleFavorite(favSlug)} className={fav ? '[&_svg]:fill-current !text-warn !bg-transparent' : ''} />
        {shows('collections') && <IconButton label="Save to collection…" keys={SAVE_TAB_KEYS} icon="BookmarkPlus" data-save-to-collection onClick={() => { openSaveDialog(); }} />}
        <IconButton label="About this tool" keys="F1" icon="Info" active={help} onClick={() => setHelp(true)} />
        {/* Share links point at the public website and app: a company edition has neither. */}
        {!hidesDevvy() && <IconButton label="Share this tool or a result" icon="Share2" active={share} onClick={() => setShare(true)} data-share-button />}
        {tool.needsBackend && !narrow && <Badge tone="info">Backend</Badge>}
        <div className="flex min-w-0 flex-1 items-center gap-2">{middle}</div>
        <div className="flex shrink-0 items-center gap-1">
          <NarrowHeader.Provider value={narrow}>{actions}</NarrowHeader.Provider>
          {isToolView() && <EditorTabActions />}
          {isToolView() && <EditorFullScreen narrow={narrow} />}
          {!isSingleToolView() && <IconButton label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} keys={fullscreen ? 'Esc' : '⌘⇧F'} icon={fullscreen ? 'Minimize2' : 'Maximize2'}
            onClick={() => set({ fullscreen: !fullscreen })} />}
        </div>
      </header>
      )}
      <div ref={area} className="min-h-0 flex-1">{children}</div>
      {/* Its own row under the tool, so it never covers the tool's controls; not in print. */}
      {/* A company edition has no public issue tracker to report to. */}
      {!hidesDevvy() && !mobile && <div data-report-link className="flex h-5 shrink-0 items-center justify-end overflow-hidden px-2 print:hidden">
        <button type="button" onClick={() => setReport(true)} title="Tell us what went wrong in this tool. Opens a GitHub issue for you to check; nothing is sent automatically."
          className="truncate rounded px-1 text-[10.5px] leading-4 text-fg-subtle hover:text-fg hover:underline focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent">Report an issue</button>
      </div>}
      {report && <Suspense fallback={null}><ReportIssueDialog tool={{ id: tool.id, name: tool.name }} area={area} open={report} onOpenChange={setReport} /></Suspense>}
      {share && <Suspense fallback={null}><ShareDialog tool={builtIn ? { id: tool.id, name: tool.name } : undefined} getResult={builtIn ? shareResult : undefined} open={share} onOpenChange={setShare} /></Suspense>}
      <HelpPanel tool={tool} mode={mode} open={help} onOpenChange={setHelp} onPickMode={onPickMode} />
    </div>
    </ReportToolProvider>
  );
}

/**
 * Full screen in an editor tab, with words so it is found: the editor asks how (maximise the tab, full
 * screen window or Zen Mode); while on, the same place says Exit full screen.
 */
export function EditorFullScreen({ narrow }: { narrow: boolean }) {
  const mode = useHostFullScreen();
  const on = mode !== 'off';
  const click = () => { void requestFullScreen(on).catch(() => undefined); };
  const label = on ? 'Exit full screen' : 'Full screen';
  const title = on ? 'Exit full screen: back to the normal editor layout' : 'Full screen: maximise this tab, fill the screen, or Zen mode';
  // Narrow: the icon alone, its words kept for screen readers.
  return (
    <button type="button" onClick={click} title={title} aria-label={title}
      className={`flex h-7 shrink-0 items-center gap-1.5 rounded-md border text-[12px] font-medium transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent ${narrow ? 'w-7 justify-center' : 'px-2'} ${on ? 'border-accent bg-accent/15 text-accent hover:bg-accent/25' : 'border-line text-fg-muted hover:bg-hover hover:text-fg'}`}>
      <Icon name={on ? 'Minimize2' : 'Maximize2'} size={13} /><span className={narrow ? 'sr-only' : undefined}>{label}</span>
    </button>
  );
}

/**
 * In a tool's own editor tab there is no app top bar: the active environment (when there is more
 * than one), and its variables and the settings, which open in editor tabs of their own.
 */
function EditorTabActions() {
  const envs = useStore((s) => s.envs);
  const activeEnvId = useStore((s) => s.activeEnvId);
  const set = useStore((s) => s.set);
  const openPage = (panel: 'variables' | 'settings') => { void request('openPanel', { panel }).catch(() => undefined); };
  return (
    <>
      {envs.length > 1 && (
        <div className="w-[130px]" title="Active environment for {{variables}}">
          <Select value={activeEnvId ?? ''} onChange={(v) => set({ activeEnvId: v })} choices={envs.map((e) => ({ value: e.id, label: e.name }))} />
        </div>
      )}
      <IconButton label="Environments and variables" icon="Variable" onClick={() => openPage('variables')} />
      <IconButton label="Settings" icon="Settings" onClick={() => openPage('settings')} />
    </>
  );
}

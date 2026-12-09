import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CATEGORIES, type Mode, type Tool } from '~/core/types';
import { HelpPanel } from './Help';
import { needsPro, useLicence } from '~/platform/license';
import { Badge, Icon, IconButton, Select } from '~/components/ui';
import { useStore } from '~/state/store';
import { isSingleToolView, isToolView, request } from '~/platform/host';
import { ReportToolProvider } from '~/components/ReportButton';

const NarrowHeader = createContext(false);
/** True while the tool's header is narrow (a narrow editor tab or window): its actions should take less room. */
export const useNarrowHeader = () => useContext(NarrowHeader);

/** Header shared by every tool: identity, favourite, per-tool actions, fullscreen. */
export function ToolFrame({ tool, favSlug, middle, actions, children, mode, onPickMode, active = true }: {
  tool: Tool; favSlug: string; middle?: ReactNode; actions?: ReactNode; children: ReactNode;
  /** The mode on screen, for the help panel. */
  mode?: Mode; onPickMode?: (id: string) => void; active?: boolean }) {
  const [help, setHelp] = useState(false);
  const licence = useLicence((s) => s.status);
  const pro = needsPro(licence?.policy, tool, mode);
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
  const cat = CATEGORIES.find((c) => c.id === tool.category);
  const head = useRef<HTMLElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = head.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setNarrow(el.clientWidth < 600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <ReportToolProvider tool={{ id: tool.id, name: tool.name }}>
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <header ref={head} className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-3">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
          style={{ background: `hsl(${cat?.hue ?? 160} 70% 50% / 0.14)`, color: `hsl(${cat?.hue ?? 160} 75% 62%)` }}>
          <Icon name={tool.icon ?? cat?.icon} size={15} strokeWidth={1.9} />
        </div>
        <div className="min-w-0 shrink">
          <div className="eyebrow leading-3">{cat?.name}</div>
          <h1 className="truncate text-[13px] font-semibold leading-4 text-fg" title={tool.description}>{tool.name}</h1>
        </div>
        <IconButton label={fav ? 'Remove from favourites' : 'Add to favourites'} icon="Star" active={fav}
          onClick={() => toggleFavorite(favSlug)} className={fav ? '[&_svg]:fill-current !text-warn !bg-transparent' : ''} />
        <IconButton label="About this tool" keys="F1" icon="Info" active={help} onClick={() => setHelp(true)} />
        {pro && <Badge tone={licence?.pro ? 'accent' : 'warn'}>{licence?.pro ? 'Pro' : 'Pro · locked'}</Badge>}
        {tool.needsBackend && !narrow && <Badge tone="info">Backend</Badge>}
        <div className="flex min-w-0 flex-1 items-center gap-2">{middle}</div>
        <div className="flex shrink-0 items-center gap-1">
          <NarrowHeader.Provider value={narrow}>{actions}</NarrowHeader.Provider>
          {isToolView() && <EditorTabActions />}
          {isToolView() && <IconButton label="Full screen (maximise this editor; again to restore)" icon="Maximize2"
            onClick={() => { void request('fullscreen', {}).catch(() => undefined); }} />}
          {!isSingleToolView() && <IconButton label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} keys={fullscreen ? 'Esc' : '⌘⇧F'} icon={fullscreen ? 'Minimize2' : 'Maximize2'}
            onClick={() => set({ fullscreen: !fullscreen })} />}
        </div>
      </header>
      <div className="min-h-0 flex-1">{children}</div>
      <HelpPanel tool={tool} mode={mode} open={help} onOpenChange={setHelp} onPickMode={onPickMode} />
    </div>
    </ReportToolProvider>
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

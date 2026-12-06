import { useMemo } from 'react';
import { allEntries, allTools, findEntry, type Entry } from '~/core/registry';
import { CATEGORIES } from '~/core/types';
import { useStore } from '~/state/store';
import { Icon, Kbd } from '~/components/ui';
import { Logo } from './Shell';

export function Home() {
  const s = useStore();
  const cats = useMemo(() => CATEGORIES.map((c) => {
    const tools = allTools().filter((t) => t.category === c.id);
    return { c, screens: tools.length, n: tools.reduce((k, t) => k + Math.max(1, (t.modes?.length ?? 0) + (t.aliases?.length ?? 0)), 0), top: tools.slice(0, 3) };
  }).filter((x) => x.screens), [s.userTools]);
  const quick = [...new Set([...s.favorites, ...s.recents])].map((x) => findEntry(x)).filter(Boolean).slice(0, 8) as Entry[];
  return (
    <div className="h-full overflow-auto bg-panel scroll-thin">
      <div className="mx-auto max-w-[980px] px-8 py-12">
        <div className="flex items-center gap-3">
          <Logo size={34} />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Devvy Studio</h1>
            <p className="text-xs text-fg-muted">{allEntries().length.toLocaleString()} tools in {allTools().length} screens. Private by default, backend-powered when you need more.</p>
          </div>
        </div>
        <button type="button" onClick={() => s.set({ paletteOpen: true })}
          className="mt-6 flex h-11 w-full items-center gap-3 rounded-xl border border-line-strong bg-raised px-4 text-sm text-fg-subtle transition-colors hover:border-accent/50 hover:text-fg-muted">
          <Icon name="Search" size={16} /><span className="flex-1 text-left">What do you need to do?</span><Kbd>⌘</Kbd><Kbd>K</Kbd>
        </button>

        {quick.length > 0 && (<>
          <h2 className="eyebrow mb-2 mt-8">Jump back in</h2>
          <div className="flex flex-wrap gap-1.5">
            {quick.map((e) => (
              <button key={e.slug} type="button" onClick={() => s.openEntry(e.slug)}
                className="flex h-7 items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 text-xs text-fg-muted hover:border-line-strong hover:text-fg">
                {s.favorites.includes(e.slug) && <Icon name="Star" size={11} className="fill-current text-warn" />}{e.name}
              </button>
            ))}
          </div>
        </>)}

        <h2 className="eyebrow mb-2 mt-8">Categories</h2>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
          {cats.map(({ c, n, top }) => (
            <button key={c.id} type="button"
              onClick={() => s.set({ pane: 'tools', sidebarOpen: true, expanded: [...new Set([...s.expanded, c.id])] })}
              className="group rounded-xl border border-line bg-raised/50 p-3 text-left transition-colors hover:border-line-strong hover:bg-raised">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg" style={{ background: `hsl(${c.hue} 70% 50% / 0.14)`, color: `hsl(${c.hue} 75% 62%)` }}>
                  <Icon name={c.icon} size={15} strokeWidth={1.9} />
                </span>
                <span className="text-[13px] font-medium text-fg">{c.name}</span>
                <span className="ml-auto font-mono text-2xs text-fg-subtle">{n}</span>
              </div>
              <div className="mt-2 truncate text-2xs text-fg-subtle">{top.map((t) => t.name).join(' · ')}</div>
            </button>
          ))}
        </div>

        <div className="mt-8 grid grid-cols-1 gap-2.5 text-xs text-fg-muted md:grid-cols-3">
          {[['Lock', 'Private', 'Tools run on this device unless they need the backend.'],
            ['Variable', 'Variables', 'Write {{name}} in any input. Values come from the active environment.'],
            ['Maximize2', 'Focus', 'Every tool goes fullscreen with ⌘⇧F and copies with one click.']].map(([i, t, d]) => (
            <div key={t} className="flex gap-2.5 rounded-xl border border-line p-3">
              <Icon name={i} size={15} className="mt-0.5 shrink-0 text-accent" />
              <div><div className="font-medium text-fg">{t}</div><div className="text-2xs leading-4 text-fg-subtle">{d}</div></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

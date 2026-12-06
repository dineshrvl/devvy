import { useMemo, useState } from 'react';
import { Lock, Search, Server, X } from 'lucide-react';
import { SITE } from '../config';
import { TOOLS, categoryName, searchTools, type ToolEntry } from '../data/tools';
import { Container, SectionHead, cn } from './ui';

type Where = 'all' | 'browser' | 'backend';
const PAGE = 60;

function Badge({ t }: { t: ToolEntry }) {
  return t.needsBackend
    ? <span className="chip shrink-0 whitespace-nowrap border-info/30 bg-info/10 text-info" title="Runs on a server: free account on the web, or included in the desktop app"><Server size={10} />Needs account</span>
    : <span className="chip shrink-0 whitespace-nowrap border-accent/30 bg-accent/10 text-accent" title="Runs entirely in your browser; nothing is uploaded"><Lock size={10} />Runs in browser</span>;
}

/** Every tool, generated from the app's registry by scripts/tools.mjs. */
export function ToolsList() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [where, setWhere] = useState<Where>('all');
  const [shown, setShown] = useState(PAGE);

  const list = useMemo(() => {
    let l = TOOLS.tools;
    if (cat !== 'all') l = l.filter((t) => t.category === cat);
    if (where !== 'all') l = l.filter((t) => (where === 'backend' ? t.needsBackend : !t.needsBackend));
    return searchTools(l, q);
  }, [q, cat, where]);
  const reset = (fn: () => void) => { fn(); setShown(PAGE); };

  return (
    <section id="tools" className="border-t border-line bg-panel/40 py-24">
      <Container>
        <SectionHead eyebrow="Every tool" title={`All ${TOOLS.total} tools`}>
          {TOOLS.browser} run entirely in your browser. {TOOLS.backend} need a server (OCR, video frames, certificate signing, cloud files):
          on the web they come with a free account, and the desktop app runs them on your own computer.
        </SectionHead>

        <div className="mt-10 flex flex-col gap-3 lg:flex-row lg:items-center">
          <label className="flex h-11 shrink-0 items-center gap-2.5 lg:flex-1 rounded-xl border border-line-strong bg-panel px-3.5 focus-within:border-accent/70">
            <Search size={16} className="shrink-0 text-fg-subtle" />
            <input value={q} onChange={(e) => reset(() => setQ(e.target.value))} placeholder={`Search ${TOOLS.total} tools: “base64”, “merge pdf”, “loan”…`}
              aria-label="Search tools" className="h-full min-w-0 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-subtle focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => reset(() => setQ(''))} className="text-fg-subtle hover:text-fg"><X size={15} /></button>}
          </label>
          <div className="flex rounded-xl border border-line-strong bg-panel p-1 text-xs font-medium" role="group" aria-label="Where it runs">
            {([['all', 'All'], ['browser', 'Runs in browser'], ['backend', 'Needs account']] as [Where, string][]).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={where === v} onClick={() => reset(() => setWhere(v))}
                className={cn('rounded-lg px-3 py-2', where === v ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg')}>{l}</button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Category">
          <button type="button" aria-pressed={cat === 'all'} onClick={() => reset(() => setCat('all'))}
            className={cn('rounded-full border px-3 py-1 text-xs', cat === 'all' ? 'border-accent bg-accent/10 text-accent' : 'border-line text-fg-muted hover:border-line-strong hover:text-fg')}>
            All <span className="opacity-60">{TOOLS.total}</span>
          </button>
          {TOOLS.categories.map((c) => (
            <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => reset(() => setCat(c.id))}
              className={cn('rounded-full border px-3 py-1 text-xs', cat === c.id ? 'border-accent bg-accent/10 text-accent' : 'border-line text-fg-muted hover:border-line-strong hover:text-fg')}>
              {c.name} <span className="opacity-60">{c.count}</span>
            </button>
          ))}
        </div>

        <div className="mt-6 text-xs text-fg-subtle" aria-live="polite">{list.length === TOOLS.total ? `${list.length} tools` : `${list.length} of ${TOOLS.total} tools`}</div>
        <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.slice(0, shown).map((t) => (
            <li key={t.slug} className="min-w-0">
              <a href={`${SITE.appUrl}/?tool=${encodeURIComponent(t.slug)}`} className="group flex h-full flex-col rounded-xl border border-line bg-panel p-4 transition-colors hover:border-accent/50">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-fg group-hover:text-accent">{t.name}</div>
                    <div className="truncate text-2xs text-fg-subtle">{t.toolName !== t.name ? `${t.toolName} · ` : ''}{categoryName(t.category)}</div>
                  </div>
                  <Badge t={t} />
                </div>
                <p className="mt-2 line-clamp-2 text-xs leading-5 text-fg-muted">{t.description}</p>
              </a>
            </li>
          ))}
        </ul>
        {list.length === 0 && (
          <div className="card mt-3 p-10 text-center text-sm text-fg-muted">
            Nothing matches “{q}”. <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={() => reset(() => { setQ(''); setCat('all'); setWhere('all'); })}>Show every tool</button>
          </div>
        )}
        {list.length > shown && (
          <div className="mt-8 flex justify-center gap-3">
            <button type="button" className="btn-ghost" onClick={() => setShown(shown + PAGE * 2)}>Show more</button>
            <button type="button" className="btn-ghost" onClick={() => setShown(list.length)}>Show all {list.length}</button>
          </div>
        )}
      </Container>
    </section>
  );
}

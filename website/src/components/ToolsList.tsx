import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Check, Layers, Link2, Lock, Monitor, Search, Server, X } from 'lucide-react';
import { SITE } from '../config';
import { HAS_BULK, TOOLS, TOOLS_COUNT, categoryName, categoryTools, searchTools, type ToolEntry } from '../data/tools';
import { WHERE_TEXT, whereOf } from '../data/where';
import { CAT, catIcon } from './mockups/AppShell';
import { Container, SectionHead, cn } from './ui';

type Where = 'all' | 'browser' | 'desktop' | 'backend';
const PAGE = 80;
const appLink = (slug: string) => `${SITE.appUrl}/?tool=${encodeURIComponent(slug)}`;
/** The tool's static page (scripts/prerender.mjs); an alias's page points search engines at its screen. */
const pageLink = (slug: string) => `/tools/${slug}/`;

export function CatChip({ id, size = 20 }: { id: string; size?: number }) {
  const I = catIcon(id);
  const hue = CAT[id]?.hue ?? 160;
  return (
    <span className="flex shrink-0 items-center justify-center rounded-md" style={{ width: size, height: size, background: `hsl(${hue} 70% 50% / 0.14)`, color: `hsl(${hue} 75% 52%)` }}>
      <I size={Math.round(size * 0.6)} strokeWidth={2} />
    </span>
  );
}

const WHERE_ICON = { browser: Lock, 'browser-or-engine': Server, heavy: Server, desktop: Monitor } as const;
/** The "Bulk" mark: the tool runs once per row of a sheet, or once per file. */
export function BulkBadge({ className }: { className?: string }) {
  return <span title="Runs in bulk: once per row of a spreadsheet, or once per file in a folder" className={cn('inline-flex shrink-0 items-center rounded border border-line px-1 text-[9.5px] font-semibold uppercase leading-4 tracking-wide text-fg-subtle', className)}>Bulk</span>;
}

function RunsWhere({ t, long }: { t: ToolEntry; long?: boolean }) {
  const w = whereOf(t), text = WHERE_TEXT[w], I = WHERE_ICON[w];
  return <span className={cn('inline-flex items-center gap-1', w === 'browser' ? 'text-accent' : 'text-info')}><I size={11} />{long ? text.long : text.short}</span>;
}

/** Details of one tool, with its other modes. Only "Try it free" leaves the page. */
function ToolModal({ slug, onPick, onClose }: { slug: string; onPick: (slug: string) => void; onClose: () => void }) {
  const t = TOOLS.tools.find((x) => x.slug === slug)!;
  const siblings = useMemo(() => TOOLS.tools.filter((x) => x.tool === t.tool), [t.tool]);
  const [copied, setCopied] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = ''; prev?.focus?.(); };
  }, [onClose]);
  const copy = () => {
    const url = `${window.location.origin}${window.location.pathname}#tool=${t.slug}`;
    navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined);
  };
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tool-modal-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line-strong bg-panel shadow-window outline-none sm:rounded-2xl">
        {/* an editor-style tab as the title bar */}
        <div className="flex h-10 shrink-0 items-stretch border-b border-line bg-canvas">
          <div className="relative flex items-center gap-2 border-r border-line bg-panel pl-3 pr-4 text-xs text-fg">
            <span className="absolute inset-x-0 top-0 h-[2px] bg-accent" />
            <CatChip id={t.category} size={16} />{t.toolName}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="ml-auto flex w-10 items-center justify-center text-fg-subtle hover:bg-hover hover:text-fg"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-6 scroll-thin">
          <div className="flex items-start gap-4">
            <CatChip id={t.category} size={44} />
            <div className="min-w-0">
              <h3 id="tool-modal-title" className="text-xl font-semibold tracking-tight text-fg">{t.name}</h3>
              <div className="mt-0.5 text-xs text-fg-subtle">{t.toolName !== t.name ? `${t.toolName} · ` : ''}{categoryName(t.category)}</div>
            </div>
          </div>
          <p className="mt-4 text-sm leading-6 text-fg-muted">{t.description}</p>
          <div className="mt-4 rounded-lg border border-line bg-canvas px-3 py-2 text-xs"><RunsWhere t={t} long /></div>
          {t.bulk && <div className="mt-2 flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-fg-muted"><Layers size={12} className="text-accent" />Runs in bulk: once per row of a spreadsheet, or once per file in a folder, with the results in one sheet or ZIP.</div>}
          {siblings.length > 1 && (
            <div className="mt-5">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">{siblings.length} modes in {t.toolName}</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {siblings.map((x) => (
                  <button key={x.slug} type="button" onClick={() => onPick(x.slug)}
                    className={cn('rounded-md border px-2 py-1 text-xs', x.slug === t.slug ? 'border-accent/50 bg-accent/10 text-accent' : 'border-line text-fg-muted hover:border-line-strong hover:text-fg')}>{x.name}</button>
                ))}
              </div>
            </div>
          )}
          {t.keywords.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-1">
              {t.keywords.slice(0, 10).map((k) => <span key={k} className="rounded bg-raised px-1.5 py-0.5 font-mono text-[10px] text-fg-subtle">{k}</span>)}
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line bg-canvas px-6 py-4">
          <button type="button" onClick={copy} className="btn-ghost py-2 text-xs">{copied ? <Check size={14} /> : <Link2 size={14} />}{copied ? 'Link copied' : 'Copy link'}</button>
          <a href={pageLink(t.slug)} className="btn-ghost py-2 text-xs"><BookOpen size={14} />How to use it</a>
          <span className="flex-1" />
          <a href={appLink(t.slug)} className="btn-primary py-2">Try it free<ArrowRight size={15} /></a>
        </div>
      </div>
    </div>
  );
}

/** Every tool, generated from the app's registry by scripts/tools.mjs. */
export function ToolsList() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [where, setWhere] = useState<Where>('all');
  const [bulkOnly, setBulkOnly] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);

  // #tool=<slug> opens that tool's details, so a link can point at one tool.
  useEffect(() => {
    const read = () => {
      const m = window.location.hash.match(/^#tool=([\w-]+)$/);
      if (m && TOOLS.tools.some((t) => t.slug === m[1])) setOpen(m[1]);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const close = () => {
    setOpen(null);
    if (window.location.hash.startsWith('#tool=')) history.replaceState(null, '', `${window.location.pathname}${window.location.search}#tools`);
  };

  const list = useMemo(() => {
    let l = TOOLS.tools;
    if (cat !== 'all') l = l.filter((t) => t.category === cat);
    if (where !== 'all') l = l.filter((t) => (where === 'browser' ? !t.needsBackend : where === 'desktop' ? t.needsBackend && t.desktopOnly : t.needsBackend && !t.desktopOnly));
    if (bulkOnly) l = l.filter((t) => t.bulk);
    return searchTools(l, q);
  }, [q, cat, where, bulkOnly]);
  const reset = (fn: () => void) => { fn(); setShown(PAGE); };

  return (
    <section id="tools" className="border-t border-line py-24">
      <Container>
        <SectionHead eyebrow="Explorer" title={`${TOOLS_COUNT} tools and counting`}>
          {TOOLS.browser} run entirely in your browser. {TOOLS.backend} are heavy tools (OCR, media, Office to PDF, certificate signing):
          they are free and run on your own machine, in the desktop app or VS Code. {TOOLS.desktop} work with your own computer and accounts
          (Docker, a shell, cloud files): they are free in the desktop app and VS Code. Click a tool for details.
        </SectionHead>

        <div className="mt-10 overflow-hidden rounded-xl border border-line-strong bg-panel shadow-window">
          {/* toolbar */}
          <div className="flex flex-col gap-2 border-b border-line bg-canvas p-2 sm:flex-row sm:items-center">
            <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-panel px-2.5 focus-within:border-accent/60">
              <Search size={14} className="shrink-0 text-fg-subtle" />
              <input value={q} onChange={(e) => reset(() => setQ(e.target.value))} placeholder={`Filter ${TOOLS_COUNT} tools: “base64”, “merge pdf”, “loan”…`}
                aria-label="Search tools" className="h-full min-w-0 flex-1 bg-transparent text-xs text-fg placeholder:text-fg-subtle focus:outline-none" />
              {q && <button type="button" aria-label="Clear search" onClick={() => reset(() => setQ(''))} className="text-fg-subtle hover:text-fg"><X size={13} /></button>}
            </label>
            {HAS_BULK && (
              <button type="button" aria-pressed={bulkOnly} onClick={() => reset(() => setBulkOnly(!bulkOnly))} title="Only tools that run on a whole spreadsheet or folder"
                className={cn('flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-2xs font-medium', bulkOnly ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-panel text-fg-muted hover:text-fg')}>
                <Layers size={12} />Bulk tools
              </button>
            )}
            <div className="flex rounded-md border border-line bg-panel p-0.5 text-2xs font-medium" role="group" aria-label="Where it runs">
              {([['all', 'All'], ['browser', 'In browser'], ['desktop', 'Desktop app'], ['backend', 'Heavy tools']] as [Where, string][]).map(([v, l]) => (
                <button key={v} type="button" aria-pressed={where === v} onClick={() => reset(() => setWhere(v))}
                  className={cn('rounded px-2.5 py-1', where === v ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg')}>{l}</button>
              ))}
            </div>
          </div>

          <div className="flex h-[620px]">
            {/* category tree */}
            <nav className="hidden w-56 shrink-0 overflow-auto border-r border-line bg-canvas p-1.5 scroll-thin md:block" aria-label="Category">
              {[{ id: 'all', name: 'All tools', count: TOOLS.total }, ...TOOLS.categories].map((c) => (
                <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => reset(() => setCat(c.id))}
                  className={cn('flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-xs', cat === c.id ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
                  {c.id === 'all' ? <span className="flex h-5 w-5 items-center justify-center rounded-md bg-raised text-fg-subtle"><Search size={11} /></span> : <CatChip id={c.id} />}
                  <span className="flex-1 truncate text-left">{c.name}</span>
                  <span className="font-mono text-[10px] text-fg-subtle">{c.count}</span>
                </button>
              ))}
            </nav>

            {/* rows */}
            <div className="flex min-w-0 flex-1 flex-col">
              <select value={cat} onChange={(e) => reset(() => setCat(e.target.value))} aria-label="Category" className="m-2 h-8 rounded-md border border-line bg-panel px-2 text-xs text-fg md:hidden">
                <option value="all">All tools ({TOOLS.total})</option>
                {TOOLS.categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.count})</option>)}
              </select>
              <div className="flex h-7 shrink-0 items-center border-b border-line px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-fg-subtle" aria-live="polite">
                {list.length === TOOLS.total ? `${list.length} tools` : `${list.length} of ${TOOLS.total}`}
                <span className="ml-auto hidden normal-case tracking-normal sm:block">Click for details</span>
              </div>
              <ul className="min-h-0 flex-1 overflow-auto py-1 scroll-thin">
                {list.slice(0, shown).map((t) => {
                  const I = catIcon(t.category);
                  return (
                    <li key={t.slug}>
                      {/* A real link to the tool's page (crawlable, works without JavaScript); a plain click opens the details here. */}
                      <a href={pageLink(t.slug)} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); setOpen(t.slug); }}
                        className="group flex h-8 w-full items-center gap-2.5 px-3 text-left text-xs hover:bg-raised focus-visible:bg-raised">
                        <I size={13} className="shrink-0 text-fg-subtle group-hover:text-accent" />
                        <span className="w-44 shrink-0 truncate font-medium text-fg sm:w-52">{t.name}</span>
                        <span className="hidden w-36 shrink-0 truncate text-fg-subtle lg:block">{t.toolName !== t.name ? t.toolName : categoryName(t.category)}</span>
                        <span className="hidden min-w-0 flex-1 truncate text-fg-muted sm:block">{t.description}</span>
                        {t.bulk && <BulkBadge className="ml-auto" />}
                        <span className={cn('shrink-0 text-2xs', !t.bulk && 'ml-auto')}><RunsWhere t={t} /></span>
                      </a>
                    </li>
                  );
                })}
                {list.length === 0 && (
                  <li className="p-10 text-center text-xs text-fg-muted">
                    Nothing matches “{q}”. <button type="button" className="text-accent hover:underline" onClick={() => reset(() => { setQ(''); setCat('all'); setWhere('all'); setBulkOnly(false); })}>Show every tool</button>
                  </li>
                )}
                {list.length > shown && (
                  <li className="p-3 text-center">
                    <button type="button" className="rounded-md border border-line px-3 py-1.5 text-xs text-fg-muted hover:border-line-strong hover:text-fg" onClick={() => setShown(list.length)}>
                      Show all {list.length}
                    </button>
                  </li>
                )}
              </ul>
            </div>
          </div>
        </div>

        {/* Plain links to every category page, so the static tool pages are reachable without JavaScript. */}
        <nav aria-label="Tools by category" className="mt-8">
          <h3 className="text-sm font-semibold text-fg">Browse tools by category</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {TOOLS.categories.map((c) => (
              <li key={c.id}>
                <a href={`/tools/category/${c.id}/`} className="inline-flex items-center gap-2 rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-muted hover:border-line-strong hover:text-fg">
                  <CatChip id={c.id} size={16} />{categoryTools(c.id)}<span className="font-mono text-[10px] text-fg-subtle">{c.count}</span>
                </a>
              </li>
            ))}
            <li><a href="/tools/" className="inline-flex items-center rounded-md border border-accent/40 bg-accent/10 px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-accent/15">All {TOOLS_COUNT} tools</a></li>
          </ul>
        </nav>
      </Container>
      {open && <ToolModal slug={open} onPick={setOpen} onClose={close} />}
    </section>
  );
}

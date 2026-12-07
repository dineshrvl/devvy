/**
 * A working replica of the Devvy Studio window, built from the same layout, labels and colours as
 * studio/src/shell/Shell.tsx. Everything responds: the activity bar, side panes, tabs (open, close,
 * drag to reorder), favourites, recent, collections, variables, the ⌘K palette and the Google Sheets
 * sync with its conflict dialog. Only the tool views are simplified.
 *
 * Keep the wording in step with the app: if a label changes there, change it here.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Bookmark, Braces, Briefcase, Calculator, ChevronRight, Clapperboard, Cloud, Code2, Container, Copy, Eye, EyeOff, FileSpreadsheet,
  FileText, Folder, FolderArchive, History, Image, LayoutGrid, Lock, Moon, Palette, PanelLeftClose, Plus, RefreshCw, Search, Send,
  Server, Settings, Share2, ShieldCheck, Star, Sun, Table2, Type, Variable, Workflow, Wrench, X, type LucideIcon,
} from 'lucide-react';
import { TOOLS, categoryName, searchTools, type ToolEntry } from '../../data/tools';
import { SITE } from '../../config';
import { toggleTheme } from '../Nav';
import { cn } from '../ui';

// ---- the app's categories (studio/src/core/types.ts CATEGORIES) ----

export const CAT: Record<string, { icon: LucideIcon; hue: number }> = {
  developer: { icon: Code2, hue: 160 }, data: { icon: Braces, hue: 200 }, text: { icon: Type, hue: 45 }, api: { icon: Send, hue: 20 },
  devops: { icon: Container, hue: 215 }, office: { icon: Table2, hue: 140 }, security: { icon: ShieldCheck, hue: 350 },
  images: { icon: Image, hue: 265 }, pdf: { icon: FileText, hue: 5 }, media: { icon: Clapperboard, hue: 300 },
  files: { icon: FolderArchive, hue: 30 }, design: { icon: Palette, hue: 320 }, utilities: { icon: Calculator, hue: 180 },
  business: { icon: Briefcase, hue: 240 }, social: { icon: Share2, hue: 280 }, workflows: { icon: Workflow, hue: 110 }, 'my-tools': { icon: Wrench, hue: 90 },
};
export const catIcon = (c: string) => CAT[c]?.icon ?? LayoutGrid;
const bySlug = new Map(TOOLS.tools.map((t) => [t.slug, t]));
const tool = (slug: string) => bySlug.get(slug)!;

export type Pane = 'tools' | 'favorites' | 'recent' | 'collections' | 'variables' | 'my-tools' | 'workflows';
const RAIL: { id: Pane; icon: LucideIcon; label: string }[] = [
  { id: 'tools', icon: LayoutGrid, label: 'Tools' },
  { id: 'favorites', icon: Star, label: 'Favourites' },
  { id: 'recent', icon: History, label: 'Recent' },
  { id: 'collections', icon: Bookmark, label: 'Collections' },
  { id: 'variables', icon: Variable, label: 'Variables' },
  { id: 'my-tools', icon: Wrench, label: 'My tools' },
  { id: 'workflows', icon: Workflow, label: 'Workflows' },
];

interface Tab { id: number; slug: string; title?: string }
interface Env { id: string; name: string; vars: { name: string; value: string; secret?: boolean }[] }
const ENVS: Env[] = [
  { id: 'dev', name: 'Development', vars: [{ name: 'baseUrl', value: 'http://localhost:8080' }, { name: 'token', value: 'dev-7f3a91c2', secret: true }] },
  { id: 'prod', name: 'Production', vars: [{ name: 'baseUrl', value: 'https://api.example.com' }, { name: 'token', value: 'live-2b9e04d1', secret: true }, { name: 'region', value: 'eu-west-1' }] },
];

// ---- state, shared with the tour buttons outside the window ----

export function useShell() {
  const [pane, setPane] = useState<Pane | null>('tools');
  const [tabs, setTabs] = useState<Tab[]>([{ id: 1, slug: 'json-tools' }, { id: 2, slug: 'sheet-vue', title: 'Q3 sales.xlsx' }, { id: 3, slug: 'google-sheets' }]);
  const [active, setActive] = useState(1);
  const [favorites, setFavorites] = useState<string[]>(['json-tools', 'pdf-merge', 'jwt-tools']);
  const [recents, setRecents] = useState<string[]>(['json-tools', 'sheet-vue', 'google-sheets', 'camel-case']);
  const [palette, setPalette] = useState(false);
  const [envId, setEnvId] = useState('dev');
  const [expanded, setExpanded] = useState<string[]>(['data']);
  const [saved, setSaved] = useState<{ folder: string; name: string; slug: string }[]>([
    { folder: 'Requests', name: 'List orders', slug: 'api-client' },
    { folder: 'Requests', name: 'Create order', slug: 'api-client' },
    { folder: 'Fixtures', name: 'Order payload', slug: 'json-tools' },
  ]);
  const seq = useRef(10);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const open = (slug: string, opts: { newTab?: boolean; title?: string } = {}) => {
    setRecents((r) => [slug, ...r.filter((x) => x !== slug)].slice(0, 12));
    setPalette(false);
    const existing = !opts.newTab && !opts.title && tabsRef.current.find((t) => t.slug === slug);
    if (existing) { setActive(existing.id); return; }
    const id = ++seq.current;
    setTabs((ts) => [...ts, { id, slug, title: opts.title }]);
    setActive(id);
  };
  const close = (id: number) => {
    const ts = tabsRef.current;
    const i = ts.findIndex((t) => t.id === id);
    const next = ts.filter((t) => t.id !== id);
    setTabs(next);
    if (id === active && next.length) setActive(next[Math.max(0, i - 1)].id);
  };
  const move = (from: number, to: number) => setTabs((ts) => { const n = [...ts]; const [t] = n.splice(from, 1); n.splice(to, 0, t); return n; });
  const toggleFavorite = (slug: string) => setFavorites((f) => (f.includes(slug) ? f.filter((x) => x !== slug) : [...f, slug]));
  return {
    pane, setPane, tabs, active, setActive, open, close, move, favorites, toggleFavorite, recents, palette, setPalette,
    env: ENVS.find((e) => e.id === envId)!, setEnvId, expanded, setExpanded, saved, setSaved,
  };
}
export type Shell = ReturnType<typeof useShell>;

// ---- small pieces in the app's style ----

function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect width="24" height="24" rx="6" fill="#0F1B1F" />
      <circle cx="8.7" cy="13.5" r="3.35" stroke="#fff" strokeWidth="2.3" />
      <path d="M12.05 5.7v11.6" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" />
      <path d="M15.5 17.6l3.1-11.2" stroke="#22D3EE" strokeWidth="2.3" strokeLinecap="round" />
    </svg>
  );
}
const Kbd = ({ children }: { children: ReactNode }) => (
  <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border border-line-strong bg-raised px-1 font-mono text-[10px] text-fg-muted">{children}</kbd>
);
function IconBtn({ label, icon: I, onClick, on }: { label: string; icon: LucideIcon; onClick?: () => void; on?: boolean }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick}
      className={cn('flex h-7 w-7 items-center justify-center rounded-md transition-colors', on ? 'bg-raised text-accent' : 'text-fg-subtle hover:bg-raised hover:text-fg')}>
      <I size={15} strokeWidth={1.7} />
    </button>
  );
}
function Empty({ icon: I, title, hint }: { icon: LucideIcon; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-raised text-fg-subtle"><I size={18} strokeWidth={1.5} /></div>
      <div className="text-[13px] font-medium text-fg-muted">{title}</div>
      {hint && <div className="max-w-xs text-xs text-fg-subtle">{hint}</div>}
    </div>
  );
}
const Eyebrow = ({ children }: { children: ReactNode }) => <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">{children}</span>;
const Btn = ({ children, onClick, primary }: { children: ReactNode; onClick?: () => void; primary?: boolean }) => (
  <button type="button" onClick={onClick}
    className={cn('inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
      primary ? 'bg-accent text-accent-fg hover:bg-accent/90' : 'border border-line-strong bg-panel text-fg hover:bg-hover')}>{children}</button>
);

function EntryRow({ s, t, sub, count, indent }: { s: Shell; t: ToolEntry; sub?: string; count?: number; indent?: boolean }) {
  const active = s.tabs.find((x) => x.id === s.active)?.slug === t.slug;
  const fav = s.favorites.includes(t.slug);
  const I = catIcon(t.category);
  return (
    <div className={cn('group flex h-7 items-center rounded-md pr-1 text-xs transition-colors', indent ? 'pl-7' : 'pl-2',
      active ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" title={`${t.description} (Ctrl-click: new tab)`}
        onClick={(e) => s.open(t.slug, { newTab: e.metaKey || e.ctrlKey })}>
        {!indent && <I size={13} className="shrink-0 text-fg-subtle" />}
        <span className="truncate">{t.name}</span>
        {sub && <span className="truncate text-2xs text-fg-subtle">{sub}</span>}
      </button>
      {count && count > 1 ? <span className="mr-1 font-mono text-[10px] text-fg-subtle group-hover:hidden">{count}</span> : null}
      <button type="button" aria-label={fav ? 'Remove from favourites' : 'Add to favourites'} title={fav ? 'Remove from favourites' : 'Add to favourites'}
        onClick={() => s.toggleFavorite(t.slug)}
        className={cn('rounded p-0.5', fav ? 'text-warn' : 'hidden text-fg-subtle hover:text-fg group-hover:block focus:block')}>
        <Star size={12} className={fav ? 'fill-current' : ''} />
      </button>
    </div>
  );
}

// ---- side panes ----

const SCREENS = TOOLS.tools.filter((t) => t.kind === 'screen');

function ToolsPane({ s }: { s: Shell }) {
  const [q, setQ] = useState('');
  const hits = useMemo(() => (q ? searchTools(TOOLS.tools, q).slice(0, 40) : []), [q]);
  return (
    <>
      <div className="p-2">
        <label className="relative block">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter tools" aria-label="Filter tools"
            className="h-7 w-full rounded-md border border-line bg-canvas pl-7 pr-2 text-xs text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none" />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-3 scroll-thin">
        {q ? (hits.length ? hits.map((t) => <EntryRow key={t.slug} s={s} t={t} sub={t.toolName !== t.name ? t.toolName : undefined} />)
          : <Empty icon={Search} title="No tools match" hint="Try a shorter or different word." />)
          : TOOLS.categories.map((c) => {
            const isOpen = s.expanded.includes(c.id);
            const I = catIcon(c.id);
            const hue = CAT[c.id]?.hue ?? 160;
            return (
              <div key={c.id} className="mb-0.5">
                <button type="button" aria-expanded={isOpen}
                  onClick={() => s.setExpanded((x) => (x.includes(c.id) ? x.filter((y) => y !== c.id) : [...x, c.id]))}
                  className="flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-xs font-medium text-fg hover:bg-raised">
                  <span className="flex h-5 w-5 items-center justify-center rounded-md" style={{ background: `hsl(${hue} 70% 50% / 0.14)`, color: `hsl(${hue} 75% 52%)` }}>
                    <I size={12} strokeWidth={2} />
                  </span>
                  <span className="flex-1 text-left">{c.name}</span>
                  <span className="font-mono text-[10px] font-normal text-fg-subtle">{c.count}</span>
                  <ChevronRight size={13} className={cn('text-fg-subtle transition-transform', isOpen && 'rotate-90')} />
                </button>
                {isOpen && (
                  <div className="mb-1.5 ml-[13px] border-l border-line pl-1">
                    {SCREENS.filter((t) => t.category === c.id).sort((a, b) => a.name.localeCompare(b.name)).map((t) => (
                      <EntryRow key={t.slug} s={s} t={t} count={TOOLS.tools.filter((x) => x.tool === t.tool).length} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </>
  );
}

function SlugList({ s, slugs, empty }: { s: Shell; slugs: string[]; empty: ReactNode }) {
  const list = slugs.map((x) => bySlug.get(x)).filter(Boolean) as ToolEntry[];
  if (!list.length) return <>{empty}</>;
  return <div className="min-h-0 flex-1 overflow-auto p-2 scroll-thin">{list.map((t) => <EntryRow key={t.slug} s={s} t={t} sub={t.toolName !== t.name ? t.toolName : undefined} />)}</div>;
}

function CollectionsPane({ s }: { s: Shell }) {
  const [openC, setOpenC] = useState(true);
  const tab = s.tabs.find((t) => t.id === s.active);
  const label = tab ? tab.title ?? tool(tab.slug).name : '';
  const folders = ['Requests', 'Fixtures'];
  return (
    <div className="min-h-0 flex-1 overflow-auto p-2 text-xs scroll-thin">
      <div className="mb-2 flex gap-1"><Btn><Plus size={12} />New collection</Btn><IconBtn label="Refresh" icon={RefreshCw} /></div>
      <button type="button" onClick={() => setOpenC(!openC)} className="flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 font-medium text-fg hover:bg-raised">
        <ChevronRight size={13} className={cn('text-fg-subtle transition-transform', openC && 'rotate-90')} /><Bookmark size={13} className="text-accent" />Orders API
      </button>
      {openC && (
        <div className="ml-3 border-l border-line pl-1">
          {folders.map((f) => (
            <div key={f}>
              <div className="flex h-7 items-center gap-1.5 px-1.5 text-fg-muted"><Folder size={13} className="text-fg-subtle" />{f}</div>
              {s.saved.filter((x) => x.folder === f).map((x, i) => {
                const I = catIcon(tool(x.slug).category);
                return (
                  <button key={i} type="button" onClick={() => s.open(x.slug, { title: x.name })}
                    className="flex h-7 w-full items-center gap-2 rounded-md pl-6 text-left text-fg-muted hover:bg-raised hover:text-fg">
                    <I size={12} className="text-fg-subtle" /><span className="truncate">{x.name}</span>
                  </button>
                );
              })}
            </div>
          ))}
          {tab && (
            <button type="button" onClick={() => s.setSaved((v) => [...v, { folder: 'Fixtures', name: label, slug: tab.slug }])}
              className="mt-1 flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-accent hover:bg-accent/10">
              <Plus size={12} /><span className="truncate">Save “{label}” here</span>
            </button>
          )}
        </div>
      )}
      <p className="mt-3 px-1.5 text-2xs leading-4 text-fg-subtle">Collections and variables are saved on this device. Free, no account.</p>
    </div>
  );
}

function VariablesPane({ s }: { s: Shell }) {
  const [shown, setShown] = useState<string[]>([]);
  const [copied, setCopied] = useState('');
  return (
    <div className="min-h-0 flex-1 overflow-auto p-2 text-xs scroll-thin">
      <div className="mb-2 flex gap-1">
        {ENVS.map((e) => (
          <button key={e.id} type="button" onClick={() => s.setEnvId(e.id)}
            className={cn('h-7 rounded-md px-2.5', e.id === s.env.id ? 'bg-accent/10 font-medium text-accent' : 'text-fg-muted hover:bg-raised')}>{e.name}</button>
        ))}
        <Btn><Plus size={12} />New environment</Btn>
      </div>
      {s.env.vars.map((v) => {
        const key = `${s.env.id}.${v.name}`;
        const hidden = v.secret && !shown.includes(key);
        return (
          <div key={key} className="mb-1.5 grid grid-cols-[96px_1fr_auto] items-center gap-1.5">
            <span className="truncate rounded-md border border-line bg-canvas px-2 py-1 font-mono text-[11px] text-fg">{v.name}</span>
            <span className="truncate rounded-md border border-line bg-canvas px-2 py-1 font-mono text-[11px] text-fg-muted">{hidden ? '••••••••••' : v.value}</span>
            <span className="flex">
              {v.secret && <IconBtn label={hidden ? 'Show value' : 'Hide value'} icon={hidden ? Eye : EyeOff} onClick={() => setShown((x) => (x.includes(key) ? x.filter((y) => y !== key) : [...x, key]))} />}
              <IconBtn label={copied === key ? 'Copied' : `Copy {{${v.name}}}`} icon={Copy} onClick={() => { setCopied(key); setTimeout(() => setCopied(''), 1200); }} />
            </span>
          </div>
        );
      })}
      <div className="mt-1"><Btn><Plus size={12} />Add variable</Btn></div>
      <p className="mt-3 text-2xs leading-4 text-fg-subtle">Write <span className="font-mono text-fg-muted">{'{{baseUrl}}'}</span> in any tool input. Stored on this device.</p>
    </div>
  );
}

function MyToolsPane({ s }: { s: Shell }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto p-2 text-xs scroll-thin">
      <div className="mb-2 flex gap-1"><Btn primary onClick={() => s.open('tool-builder')}><Plus size={12} />New tool</Btn><Btn>Import</Btn><Btn>Export all</Btn></div>
      {[['Slugify product names', 'Text'], ['Invoice number check', 'Business']].map(([n, c]) => (
        <div key={n} className="flex h-8 items-center gap-2 rounded-md px-2 text-fg-muted hover:bg-raised">
          <Wrench size={12} className="text-fg-subtle" /><span className="flex-1 truncate">{n}</span><span className="text-2xs text-fg-subtle">{c}</span>
        </div>
      ))}
      <p className="mt-3 text-2xs leading-4 text-fg-subtle">Write a small JavaScript function and it becomes a tool with the same editor, options, search and tabs as the built-in ones. Your tools run sandboxed.</p>
    </div>
  );
}

function WorkflowsPane({ s }: { s: Shell }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto p-2 text-xs scroll-thin">
      <div className="mb-2 flex gap-1"><Btn primary onClick={() => s.open('workflow-builder')}><Plus size={12} />New workflow</Btn></div>
      <div className="px-1.5 pb-1 text-2xs font-medium uppercase tracking-wider text-fg-subtle">Templates</div>
      {['Compress and stamp PDFs', 'Resize and convert images', 'CSV to JSON to API'].map((n) => (
        <button key={n} type="button" onClick={() => s.open('workflow-builder', { title: n })}
          className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-fg-muted hover:bg-raised hover:text-fg">
          <Workflow size={12} className="text-fg-subtle" /><span className="truncate">{n}</span>
        </button>
      ))}
    </div>
  );
}

// ---- tool views (simplified) ----

function JsonView() {
  const [src, setSrc] = useState('{"order":1042,"items":[{"sku":"A-7","qty":2}],"paid":true}');
  let out = ''; let err = '';
  try { out = JSON.stringify(JSON.parse(src), null, 2); } catch (e) { err = (e as Error).message; }
  return (
    <div className="grid h-full min-h-0 grid-cols-2">
      <div className="flex min-h-0 flex-col border-r border-line">
        <div className="flex h-8 items-center px-3"><Eyebrow>Input</Eyebrow><span className="ml-auto text-2xs text-fg-subtle">edit me</span></div>
        <textarea value={src} onChange={(e) => setSrc(e.target.value)} spellCheck={false} aria-label="JSON input"
          className="min-h-0 flex-1 resize-none bg-transparent px-3 pb-3 font-mono text-[11px] leading-5 text-fg focus:outline-none" />
      </div>
      <div className="flex min-h-0 flex-col">
        <div className="flex h-8 items-center px-3"><Eyebrow>Output</Eyebrow>{!err && <span className="ml-auto flex items-center gap-1 text-2xs text-ok">● valid</span>}</div>
        <pre className={cn('min-h-0 flex-1 overflow-auto px-3 pb-3 font-mono text-[11px] leading-5 scroll-thin', err ? 'text-danger' : 'text-fg')}>{err || out}</pre>
      </div>
    </div>
  );
}

function SheetView() {
  const [rows, setRows] = useState([['North', 120, 24], ['South', 95, 24], ['East', 140, 22], ['West', 60, 26]] as [string, number, number][]);
  const set = (i: number, j: 1 | 2, v: string) => setRows((r) => r.map((x, k) => (k === i ? (Object.assign([...x], { [j]: Number(v) || 0 }) as typeof x) : x)));
  const total = rows.reduce((a, r) => a + r[1] * r[2], 0);
  const cell = 'h-7 border-b border-r border-line px-2 text-right font-mono text-[11px]';
  return (
    <div className="h-full overflow-auto p-3 scroll-thin">
      <div className="mb-2 flex items-center gap-2 text-2xs text-fg-subtle">
        <span className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono">D6</span>
        <span className="font-mono text-fg-muted">=SUM(D2:D5)</span>
      </div>
      <table className="border-l border-t border-line text-xs">
        <thead><tr className="bg-raised text-2xs text-fg-subtle">{['', 'A', 'B', 'C', 'D'].map((h) => <th key={h} className="h-6 w-16 border-b border-r border-line font-normal">{h}</th>)}</tr></thead>
        <tbody>
          <tr><td className="h-7 border-b border-r border-line bg-raised px-1.5 text-center text-2xs text-fg-subtle">1</td>
            {['Region', 'Units', 'Price', 'Revenue'].map((h) => <td key={h} className="h-7 border-b border-r border-line px-2 font-medium text-fg">{h}</td>)}</tr>
          {rows.map((r, i) => (
            <tr key={r[0]}>
              <td className="border-b border-r border-line bg-raised px-1.5 text-center text-2xs text-fg-subtle">{i + 2}</td>
              <td className="h-7 border-b border-r border-line px-2 text-fg-muted">{r[0]}</td>
              {([1, 2] as const).map((j) => (
                <td key={j} className="border-b border-r border-line p-0">
                  <input value={r[j]} onChange={(e) => set(i, j, e.target.value)} aria-label={`${r[0]} ${j === 1 ? 'units' : 'price'}`}
                    className="h-7 w-16 bg-transparent px-2 text-right font-mono text-[11px] text-fg focus:bg-accent/10 focus:outline-none" />
                </td>
              ))}
              <td className={cn(cell, 'text-fg')}>{(r[1] * r[2]).toLocaleString()}</td>
            </tr>
          ))}
          <tr><td className="border-b border-r border-line bg-raised px-1.5 text-center text-2xs text-fg-subtle">6</td><td colSpan={3} className="h-7 border-b border-r border-line px-2 text-fg-muted">Total</td>
            <td className={cn(cell, 'bg-accent/10 font-semibold text-accent')}>{total.toLocaleString()}</td></tr>
        </tbody>
      </table>
      <p className="mt-3 text-2xs text-fg-subtle">Change Units or Price: the formulas recalculate. SheetVue saves back to the same .xlsx file.</p>
    </div>
  );
}

type SyncState = 'In sync' | 'Local changes' | 'Cloud changes' | 'Conflict';
const SYNC_TONE: Record<SyncState, string> = { 'In sync': 'text-ok', 'Local changes': 'text-info', 'Cloud changes': 'text-info', Conflict: 'text-warn' };

/** The Google Sheets tool with a linked local file, and the conflict dialog (studio/src/connect). */
export function SheetsSyncView({ compact }: { compact?: boolean }) {
  const [state, setState] = useState<SyncState>('In sync');
  const [mine, setMine] = useState(140);
  const [cloud, setCloud] = useState(140);
  const [dialog, setDialog] = useState(false);
  const [note, setNote] = useState('');
  const editLocal = () => { setMine((m) => m + 10); setState((st) => (st === 'Cloud changes' || st === 'Conflict' ? 'Conflict' : 'Local changes')); setNote(''); };
  const editCloud = () => { setCloud((c) => c + 5); setState((st) => (st === 'Local changes' || st === 'Conflict' ? 'Conflict' : 'Cloud changes')); setNote(''); };
  const sync = () => {
    if (state === 'Conflict') { setDialog(true); return; }
    if (state === 'Local changes') { setCloud(mine); setNote('Sent 1 changed cell to Google Sheets.'); }
    if (state === 'Cloud changes') { setMine(cloud); setNote('Took 1 changed cell from Google Sheets.'); }
    setState('In sync');
  };
  const resolve = (v: number, msg: string) => { setMine(v); setCloud(v); setState('In sync'); setDialog(false); setNote(msg); };
  return (
    <div className={cn('relative flex h-full min-h-0 flex-col gap-3 overflow-auto p-3 text-xs scroll-thin', compact && 'p-4')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 font-medium text-fg"><FileSpreadsheet size={14} className="text-[#1e8e3e]" />Regional sales</span>
        <span className="text-2xs text-fg-subtle">Google Drive · My Drive</span>
        <span className="ml-auto flex gap-1"><Btn>Choose a sheet</Btn><Btn>Download XLSX</Btn></span>
      </div>
      <div className="rounded-lg border border-line">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <Eyebrow>Sync with a local file</Eyebrow>
          <span className={cn('ml-auto flex items-center gap-1.5 font-medium', SYNC_TONE[state])}><span className="h-1.5 w-1.5 rounded-full bg-current" />{state}</span>
        </div>
        <div className="grid grid-cols-2 divide-x divide-line">
          <div className="p-3">
            <div className="text-2xs text-fg-subtle">On this computer</div>
            <div className="mt-1 truncate font-mono text-[11px] text-fg">~/Reports/regional-sales.xlsx</div>
            <div className="mt-2 font-mono text-[11px] text-fg-muted">East · Units <span className="text-fg">{mine}</span></div>
            <button type="button" onClick={editLocal} className="mt-2 text-2xs text-accent hover:underline">Edit it in Excel →</button>
          </div>
          <div className="p-3">
            <div className="text-2xs text-fg-subtle">In Google Sheets</div>
            <div className="mt-1 truncate font-mono text-[11px] text-fg">Regional sales · Sheet1</div>
            <div className="mt-2 font-mono text-[11px] text-fg-muted">East · Units <span className="text-fg">{cloud}</span></div>
            <button type="button" onClick={editCloud} className="mt-2 text-2xs text-accent hover:underline">A colleague edits it →</button>
          </div>
        </div>
        <div className="flex items-center gap-2 border-t border-line px-3 py-2">
          <Btn primary onClick={sync}><RefreshCw size={12} />Sync</Btn>
          <span className="text-2xs text-fg-subtle">{note || 'Only the changed cells are written back. Sync can also run every few minutes, or whenever you save.'}</span>
        </div>
      </div>
      {dialog && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-canvas/70 p-3 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-xl bg-raised p-4 shadow-pop" role="dialog" aria-label="Changed in both places">
            <div className="text-[13px] font-semibold text-fg">Changed here and in the cloud</div>
            <p className="mt-1 text-2xs text-fg-subtle">Edits to different cells were merged. This cell changed on both sides. Nothing has been overwritten.</p>
            <table className="mt-3 w-full text-left text-[11px]">
              <thead><tr className="text-2xs text-fg-subtle">{['Where', 'Was', 'Mine', 'Cloud'].map((h) => <th key={h} className="pb-1 font-normal">{h}</th>)}</tr></thead>
              <tbody><tr className="font-mono"><td className="text-fg-muted">Sheet1!B4</td><td className="text-fg-subtle">140</td><td className="text-fg">{mine}</td><td className="text-fg">{cloud}</td></tr></tbody>
            </table>
            <div className="mt-4 flex flex-wrap justify-end gap-1.5">
              <Btn onClick={() => setDialog(false)}>Decide later</Btn>
              <Btn onClick={() => resolve(cloud, 'Kept the cloud version.')}>Keep cloud version</Btn>
              <Btn primary onClick={() => resolve(mine, 'Kept your version and updated Google Sheets.')}>Keep my version</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function GenericView({ t }: { t: ToolEntry }) {
  const I = catIcon(t.category);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent/10 text-accent"><I size={22} /></span>
      <div className="text-sm font-semibold text-fg">{t.name}</div>
      <p className="max-w-sm text-xs leading-5 text-fg-muted">{t.description}</p>
      <a href={`${SITE.appUrl}/?tool=${encodeURIComponent(t.slug)}`} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-semibold text-accent-fg hover:bg-accent/90">
        Try {t.name} free
      </a>
      <span className="text-2xs text-fg-subtle">{t.needsBackend ? (t.desktopOnly ? 'Free in the desktop app and VS Code: it works with your own computer.' : 'Free, heavy tool: runs on your own machine, in the desktop app or VS Code.') : 'Free, no signup, runs in your browser.'}</span>
    </div>
  );
}

function ToolView({ slug }: { slug: string }) {
  if (slug === 'json-tools') return <JsonView />;
  if (slug === 'sheet-vue') return <SheetView />;
  if (slug === 'google-sheets') return <SheetsSyncView />;
  return <GenericView t={tool(slug)} />;
}

// ---- palette ----

function CommandPalette({ s }: { s: Shell }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);
  const quick = [...new Set([...s.favorites, ...s.recents])].map((x) => bySlug.get(x)).filter(Boolean) as ToolEntry[];
  const results = q ? searchTools(TOOLS.tools, q).slice(0, 8) : quick.slice(0, 8);
  return (
    <div className="absolute inset-0 z-20 flex justify-center bg-canvas/50 pt-10" onMouseDown={(e) => { if (e.target === e.currentTarget) s.setPalette(false); }}>
      <div className="h-fit w-[min(520px,92%)] overflow-hidden rounded-xl bg-raised shadow-pop">
        <label className="flex items-center gap-2.5 border-b border-line px-3.5">
          <Search size={15} className="shrink-0 text-fg-subtle" />
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} aria-label="Search tools"
            onKeyDown={(e) => {
              if (e.key === 'Escape') s.setPalette(false);
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((x) => Math.min(x + 1, results.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel((x) => Math.max(x - 1, 0)); }
              if (e.key === 'Enter' && results[sel]) s.open(results[sel].slug);
            }}
            className="h-11 min-w-0 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-subtle focus:outline-none"
            placeholder={`Search ${TOOLS.total} tools: try "camel case", "merge pdf", "emi"`} />
        </label>
        {!q && <div className="px-3.5 pt-2 text-2xs font-medium uppercase tracking-wider text-fg-subtle">Favourites and recent</div>}
        <ul className="max-h-[260px] overflow-auto p-1.5 scroll-thin">
          {results.length === 0 && <li className="px-3 py-6 text-center text-xs text-fg-subtle">No tools match.</li>}
          {results.map((t, i) => {
            const I = catIcon(t.category);
            return (
              <li key={t.slug}>
                <button type="button" onMouseEnter={() => setSel(i)} onClick={() => s.open(t.slug)}
                  className={cn('flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left', i === sel && 'bg-hover')}>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent"><I size={13} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-fg">{t.name}</span>
                    <span className="block truncate text-2xs text-fg-subtle">{t.toolName !== t.name ? `${t.toolName} · ` : ''}{categoryName(t.category)}</span>
                  </span>
                  {t.needsBackend ? <Server size={12} className="text-fg-subtle" /> : <Lock size={12} className="text-fg-subtle" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex gap-3 border-t border-line px-3.5 py-2 text-2xs text-fg-subtle"><span>↑↓ navigate</span><span>↵ open</span><span>Esc</span></div>
      </div>
    </div>
  );
}

// ---- the window ----

/** `height`: the window's height classes (the home page fits it to the viewport). */
export function AppShell({ s, className, height = 'h-[560px]' }: { s: Shell; className?: string; height?: string }) {
  const drag = useRef<number | null>(null);
  const activeTab = s.tabs.find((t) => t.id === s.active);
  const t = activeTab ? tool(activeTab.slug) : undefined;
  const runs = t ? (t.needsBackend ? (t.desktopOnly ? 'Desktop app and VS Code only: free there' : 'Free, heavy tool: runs on your own machine, in the desktop app or VS Code')
    : t.usesBackendWhenAvailable ? 'Runs on this device, or on your Devvy backend when it is running' : 'Runs on this device, nothing uploaded') : '';
  const paneTitle = RAIL.find((r) => r.id === s.pane)?.label;

  return (
    <div className={cn('relative flex flex-col overflow-hidden rounded-xl', height, 'border border-line-strong bg-canvas text-left shadow-window', className)}
      onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); s.setPalette(true); } }}>
      {/* top bar */}
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-canvas px-3">
        <div className="flex shrink-0 items-center gap-2 lg:w-[250px]">
          <Logo /><span className="hidden text-[13px] font-semibold tracking-tight text-fg sm:inline">Devvy Studio</span>
          <span className="hidden h-[18px] items-center rounded border border-line bg-raised px-1.5 text-[10px] font-medium uppercase tracking-wide text-fg-muted sm:inline-flex">Community</span>
        </div>
        <button type="button" onClick={() => s.setPalette(true)}
          className="mx-auto flex h-7 w-full max-w-[400px] items-center gap-2 rounded-md border border-line bg-panel px-2.5 text-xs text-fg-subtle transition-colors hover:border-line-strong hover:text-fg-muted">
          <Search size={13} /><span className="flex-1 truncate text-left">Search {TOOLS.total} tools</span><Kbd>⌘</Kbd><Kbd>K</Kbd>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <select value={s.env.id} onChange={(e) => s.setEnvId(e.target.value)} title="Active environment for {{variables}}" aria-label="Active environment"
            className="hidden h-7 rounded-md border border-line bg-panel px-1.5 text-xs text-fg md:block">
            {ENVS.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          <span className="hidden md:block"><IconBtn label="Environments & variables" icon={Variable} onClick={() => s.setPane('variables')} /></span>
          <button type="button" onClick={toggleTheme} title="Switch theme" aria-label="Switch theme" className="flex h-7 w-7 items-center justify-center rounded-md text-fg-subtle hover:bg-raised hover:text-fg">
            <Sun size={15} className="hidden dark:block" /><Moon size={15} className="dark:hidden" />
          </button>
          <span className="hidden sm:block"><IconBtn label="Settings" icon={Settings} /></span>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* activity bar */}
        <nav className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-line bg-canvas py-2" aria-label="Sections">
          {RAIL.map((r) => {
            const on = s.pane === r.id;
            return (
              <button key={r.id} type="button" title={r.label} aria-label={r.label} aria-pressed={on} onClick={() => s.setPane(on ? null : r.id)}
                className={cn('relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors', on ? 'bg-raised text-accent' : 'text-fg-subtle hover:bg-raised hover:text-fg')}>
                {on && <span className="absolute -left-1.5 h-5 w-[3px] rounded-r bg-accent" />}
                <r.icon size={17} strokeWidth={1.7} />
              </button>
            );
          })}
          <div className="flex-1" />
          <div className="relative flex h-9 w-9 items-center justify-center text-fg-subtle" title="Backend connected">
            <Server size={15} strokeWidth={1.6} /><span className="absolute bottom-2 right-2 h-2 w-2 rounded-full bg-ok ring-2 ring-canvas" />
          </div>
        </nav>

        {/* side pane */}
        {s.pane && (
          <aside className={cn('hidden shrink-0 flex-col border-r border-line bg-panel sm:flex', s.pane === 'variables' || s.pane === 'my-tools' ? 'w-[300px]' : 'w-[240px]')}>
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-line pl-3 pr-1.5">
              <Eyebrow>{paneTitle}</Eyebrow>
              <IconBtn label="Hide sidebar (⌘B)" icon={PanelLeftClose} onClick={() => s.setPane(null)} />
            </div>
            {s.pane === 'tools' && <ToolsPane s={s} />}
            {s.pane === 'favorites' && <SlugList s={s} slugs={s.favorites} empty={<Empty icon={Star} title="No favourites yet" hint="Star a tool to keep it here." />} />}
            {s.pane === 'recent' && <SlugList s={s} slugs={s.recents} empty={<Empty icon={History} title="Nothing opened yet" />} />}
            {s.pane === 'collections' && <CollectionsPane s={s} />}
            {s.pane === 'variables' && <VariablesPane s={s} />}
            {s.pane === 'my-tools' && <MyToolsPane s={s} />}
            {s.pane === 'workflows' && <WorkflowsPane s={s} />}
          </aside>
        )}

        {/* tabs and the active tool */}
        <div className="flex min-w-0 flex-1 flex-col bg-panel">
          <div className="flex h-9 shrink-0 items-stretch border-b border-line bg-canvas">
            <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist">
              {s.tabs.map((tab, i) => {
                const on = tab.id === s.active;
                const tt = tool(tab.slug);
                const I = catIcon(tt.category);
                return (
                  <div key={tab.id} role="tab" aria-selected={on} draggable tabIndex={0}
                    onDragStart={() => { drag.current = i; }} onDragOver={(e) => e.preventDefault()}
                    onDrop={() => { if (drag.current !== null) s.move(drag.current, i); drag.current = null; }}
                    onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); s.close(tab.id); } }}
                    onClick={() => s.setActive(tab.id)} onKeyDown={(e) => { if (e.key === 'Enter') s.setActive(tab.id); }}
                    title="Drag to reorder · middle-click to close"
                    className={cn('group relative flex min-w-[112px] max-w-[180px] cursor-default select-none items-center gap-2 border-r border-line pl-3 pr-1.5 text-xs',
                      on ? 'bg-panel text-fg' : 'text-fg-muted hover:bg-panel/60 hover:text-fg')}>
                    {on && <span className="absolute inset-x-0 top-0 h-[2px] bg-accent" />}
                    <I size={13} className={cn('shrink-0', on ? 'text-accent' : 'text-fg-subtle')} />
                    <span className="min-w-0 flex-1 truncate">{tab.title ?? tt.name}</span>
                    <button type="button" aria-label={`Close ${tab.title ?? tt.name}`} onClick={(e) => { e.stopPropagation(); s.close(tab.id); }}
                      className={cn('rounded p-0.5 text-fg-subtle hover:bg-hover hover:text-fg', !on && 'opacity-0 group-hover:opacity-100 focus:opacity-100')}>
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center border-l border-line px-1"><IconBtn label="Open a tool (⌘K)" icon={Plus} onClick={() => s.setPalette(true)} /></div>
          </div>
          <div className="min-h-0 flex-1">
            {activeTab ? <ToolView key={activeTab.id} slug={activeTab.slug} />
              : <Empty icon={LayoutGrid} title="No tools open" hint="Press ⌘K, or pick a tool from the sidebar." />}
          </div>
        </div>
      </div>

      {/* status bar */}
      <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-line bg-canvas px-3 text-2xs text-fg-subtle">
        <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-ok" />Backend connected</span>
        {t && <span className="hidden items-center gap-1.5 truncate md:flex">{t.needsBackend ? <Server size={11} /> : <Lock size={11} />}{runs}</span>}
        <span className="ml-auto hidden items-center gap-1.5 sm:flex"><Variable size={11} />{s.env.name} · {s.env.vars.length} variables</span>
        <span>{s.tabs.length} tab{s.tabs.length === 1 ? '' : 's'}</span>
        <span className="font-mono">v2.0.0</span>
      </footer>

      {s.palette && <CommandPalette s={s} />}
    </div>
  );
}

/** Buttons under the window that show one feature each. */
export const TOUR: { label: string; icon: LucideIcon; hint: string; run: (s: Shell) => void }[] = [
  { label: 'Search all tools', icon: Search, hint: 'Press ⌘K anywhere and type what you want to do.', run: (s) => s.setPalette(true) },
  { label: 'Tabs', icon: LayoutGrid, hint: 'Open as many tools as you like. Drag tabs to reorder; Ctrl-click a tool for a second copy.', run: (s) => { s.setPane('tools'); s.open('regex-studio'); } },
  { label: 'Favourites', icon: Star, hint: 'Star any tool. Favourites also come first in ⌘K.', run: (s) => s.setPane('favorites') },
  { label: 'Recent', icon: History, hint: 'Everything you opened, newest first.', run: (s) => s.setPane('recent') },
  { label: 'Collections', icon: Bookmark, hint: 'Save a tab with its contents into a collection and folder, and reopen it later.', run: (s) => s.setPane('collections') },
  { label: 'Variables', icon: Variable, hint: 'Environments of {{variables}} you can use in any input. Secrets stay masked.', run: (s) => s.setPane('variables') },
  { label: 'Google Sheets sync', icon: Cloud, hint: 'Link an Excel file on your computer to a Google Sheet and keep them in sync.', run: (s) => s.open('google-sheets') },
  { label: 'SheetVue', icon: Table2, hint: 'A real spreadsheet: formulas, charts, pivots, saved as .xlsx.', run: (s) => s.open('sheet-vue', { title: 'Q3 sales.xlsx' }) },
  { label: 'My tools', icon: Wrench, hint: 'Turn a small JavaScript function into a tool of your own.', run: (s) => s.setPane('my-tools') },
];

import { Search, icons } from 'lucide-react';
import { TOOLS, categoryTools } from '../data/tools';
import { CatChip } from '../components/ToolsList';
import { CAT, catIcon } from '../components/mockups/AppShell';
import { Breadcrumbs, Layout, MoreStrip } from './Layout';
import { CATEGORY_BLURB, categoryPath, categoryTree, toolIconName, toolPath, type Page } from './model';

/** Words the /tools/ filter matches against (lowercase). */
const key = (p: Page) => [p.seoName, p.t.name, p.t.toolName, p.slug.replace(/-/g, ' '), p.t.category, ...p.keywords].join(' ').toLowerCase();

/** The tool's own icon (the one the app shows), on its category's colour, like an app tray. */
function ToolIcon({ p, size = 36 }: { p: Page; size?: number }) {
  const name = toolIconName(p.t.tool) ?? toolIconName(p.slug);
  const I = (name && (icons as Record<string, typeof Search>)[name]) || catIcon(p.t.category);
  const hue = CAT[p.t.category]?.hue ?? 160;
  return (
    <span className="flex shrink-0 items-center justify-center rounded-lg" style={{ width: size, height: size, background: `hsl(${hue} 70% 50% / 0.14)`, color: `hsl(${hue} 75% 52%)` }}>
      <I size={Math.round(size * 0.5)} strokeWidth={1.8} />
    </span>
  );
}

/** One screen as a small tray tile: icon, name, and how many tools it holds. Its modes' words make the filter find it. */
function TrayTile({ screen, modes }: { screen: Page; modes: Page[] }) {
  const k = [key(screen), ...modes.map(key)].join(' ');
  const title = modes.length ? `${screen.seoName}: ${modes.map((m) => m.t.name).join(', ')}` : screen.t.description;
  return (
    <li data-k={k}>
      <a href={toolPath(screen.slug)} title={title}
        className="group relative flex h-full flex-col items-center gap-2 rounded-lg border border-transparent px-1.5 py-3 text-center hover:border-line hover:bg-panel">
        <ToolIcon p={screen} />
        <span className="line-clamp-2 text-[11.5px] leading-tight text-fg-muted group-hover:text-fg">{screen.t.toolName}</span>
        {modes.length > 0 && <span className="absolute right-1.5 top-1.5 rounded bg-raised px-1 font-mono text-[9.5px] leading-4 text-fg-subtle">{modes.length}</span>}
      </a>
    </li>
  );
}

function CategoryLinks({ current }: { current?: string }) {
  return (
    <ul className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {TOOLS.categories.map((c) => (
        <li key={c.id}>
          <a href={categoryPath(c.id)} aria-current={c.id === current ? 'page' : undefined}
            className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm hover:border-line-strong ${c.id === current ? 'border-accent/50 bg-accent/10 text-fg' : 'border-line bg-panel text-fg-muted'}`}>
            <CatChip id={c.id} />
            <span className="flex-1 truncate">{c.name}</span>
            <span className="font-mono text-2xs text-fg-subtle">{c.count}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function CategoryPage({ id, name }: { id: string; name: string }) {
  const tree = categoryTree(id);
  const count = tree.reduce((n, s) => n + 1 + s.modes.length, 0);
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Tools', '/tools/'], [name, undefined]]} />
      <div className="mt-6 flex items-center gap-4">
        <CatChip id={id} size={48} />
        <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">{categoryTools(id)}</h1>
      </div>
      <p className="mt-5 max-w-3xl text-base leading-7 text-fg-muted">
        {CATEGORY_BLURB[id] ?? `${name} tools in Devvy Studio.`} {count} free {count === 1 ? 'tool' : 'tools'} in {tree.length} {tree.length === 1 ? 'screen' : 'screens'}, in your browser, the desktop app and VS Code. No signup.
      </p>
      <div className="mt-10 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {tree.map(({ screen, modes }) => (
          <section key={screen.slug} className="rounded-xl border border-line bg-panel p-4">
            <a href={toolPath(screen.slug)} className="group flex items-start gap-3">
              <ToolIcon p={screen} size={32} />
              <span className="min-w-0">
                <h2 className="text-sm font-semibold tracking-tight text-fg group-hover:text-accent">{screen.seoName}</h2>
                <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-fg-muted">{screen.t.description}</p>
              </span>
            </a>
            {modes.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {modes.map((m) => (
                  <li key={m.slug}><a href={toolPath(m.slug)} title={m.t.description}
                    className="block rounded-md border border-line bg-canvas px-2 py-0.5 text-[11.5px] text-fg-muted hover:border-accent/50 hover:text-accent">{m.t.name}</a></li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <h2 className="mt-16 text-xl font-semibold tracking-tight text-fg">Other categories</h2>
      <CategoryLinks current={id} />
      <MoreStrip />
    </Layout>
  );
}

export function ToolsIndex() {
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Tools', undefined]]} />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">All {TOOLS.total} free developer and document tools</h1>
      <p className="mt-5 max-w-3xl text-base leading-7 text-fg-muted">
        JSON, regex, PDF, spreadsheets, images, audio and video, an API client and workflows: every tool in Devvy Studio, free and open source.
        {' '}{TOOLS.browser} run entirely in your browser with nothing uploaded; the heavy ones run on your own machine in the desktop app or VS Code. Pick a tool for its guide and open it in the app with one click.
      </p>
      <form action="/tools/" method="get" role="search" className="mt-8 flex max-w-xl items-center gap-2 rounded-lg border border-line-strong bg-panel px-3 focus-within:border-accent/60">
        <Search size={16} className="shrink-0 text-fg-subtle" aria-hidden />
        <input id="tool-filter" type="search" name="q" placeholder="Filter tools: “merge pdf”, “base64”, “cron”…" aria-label="Filter tools"
          className="h-11 min-w-0 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-subtle focus:outline-none" />
        <span id="filter-count" className="text-xs text-fg-subtle" aria-live="polite" />
      </form>
      <h2 id="categories" className="mt-12 text-xl font-semibold tracking-tight text-fg">Categories</h2>
      <CategoryLinks />
      {TOOLS.categories.map((c) => {
        const tree = categoryTree(c.id);
        if (!tree.length) return null;
        return (
          <section key={c.id} data-group className="mt-10">
            <div className="flex items-center gap-2.5 border-b border-line pb-2">
              <CatChip id={c.id} />
              <h2 className="text-base font-semibold tracking-tight"><a href={categoryPath(c.id)} className="text-fg hover:text-accent">{categoryTools(c.id)}</a></h2>
              <span className="font-mono text-2xs text-fg-subtle">{c.count}</span>
              <a href={categoryPath(c.id)} className="ml-auto text-xs text-fg-subtle hover:text-accent">Details →</a>
            </div>
            <ul className="mt-2 grid grid-cols-3 gap-1 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-9">
              {tree.map(({ screen, modes }) => <TrayTile key={screen.slug} screen={screen} modes={modes} />)}
            </ul>
          </section>
        );
      })}
      <MoreStrip />
    </Layout>
  );
}

export function NotFound() {
  return (
    <Layout>
      <div className="mx-auto max-w-2xl py-16 text-center">
        <div className="eyebrow font-mono">{'// 404'}</div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">This page does not exist</h1>
        <p className="mt-4 text-base leading-7 text-fg-muted">The link may be old or mistyped. Every tool has its own page under Tools, or open the app and search for the job you need done.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <a href="/tools/" className="btn-primary px-6 py-3 text-base">Browse all {TOOLS.total} tools</a>
          <a href="/" className="btn-ghost px-6 py-3 text-base">Home page</a>
        </div>
      </div>
    </Layout>
  );
}

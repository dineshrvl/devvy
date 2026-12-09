import type { ReactNode } from 'react';
import { ArrowRight, Download, Monitor, Server } from 'lucide-react';
import { CatChip } from '../components/ToolsList';
import { categoryTools } from '../data/tools';
import { Breadcrumbs, Layout, MoreStrip } from './Layout';
import { appLink, catName, categoryPath, related, siblings, toolPath, tryAttrs, type Page } from './model';

/** Only what changes what you do: a tool that needs the desktop app or VS Code says so. */
function DesktopNote({ p }: { p: Page }) {
  const t = p.t;
  if (!t.needsBackend) return null;
  return (
    <p className="mt-5 flex items-start gap-2 text-sm text-info">
      {t.desktopOnly ? <Monitor size={16} className="mt-0.5 shrink-0" aria-hidden /> : <Server size={16} className="mt-0.5 shrink-0" aria-hidden />}
      {t.desktopOnly ? 'Works in the desktop app and VS Code: it uses your own computer and accounts.' : 'Heavy tool: runs on your own machine in the desktop app or VS Code.'}
    </p>
  );
}

const H2 = ({ children, id }: { children: ReactNode; id?: string }) => <h2 id={id} className="mt-12 text-xl font-semibold tracking-tight text-fg">{children}</h2>;

function LinkList({ items, prefix }: { items: Page[]; prefix?: string }) {
  return (
    <ul className="mt-4 grid gap-2 sm:grid-cols-2">
      {items.map((x) => (
        <li key={x.slug}>
          <a href={toolPath(x.slug)} {...tryAttrs(x)} className="block h-full rounded-lg border border-line bg-panel px-4 py-3 hover:border-line-strong">
            <span className="block text-sm font-medium text-fg">{prefix && x.seoName.startsWith(prefix) ? x.seoName.slice(prefix.length) : x.seoName}</span>
            <span className="mt-0.5 line-clamp-2 text-xs leading-5 text-fg-muted">{x.t.description}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ToolPage({ p }: { p: Page }) {
  const t = p.t;
  const h = p.help;
  const sib = siblings(p);
  const screen = sib.find((x) => x.t.kind !== 'mode');
  const modes = sib.filter((x) => x.t.kind === 'mode');
  const rel = related(p);
  const lead = h?.summary || t.description;
  return (
    <Layout>
      <article className="mx-auto max-w-3xl">
        <div data-try-skip><Breadcrumbs items={[['Devvy Studio', '/'], ['Tools', '/tools/'], [catName(t.category), categoryPath(t.category)], [p.seoName, undefined]]} /></div>
        <div className="mt-6 flex items-start gap-4">
          <span className="hidden sm:block"><CatChip id={t.category} size={48} /></span>
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">{p.seoName}</h1>
            <p className="mt-1 text-sm text-fg-subtle">{t.studio
              ? <>In Devvy Studio: {catName(t.category)} › {t.studio.name}{t.studio.sectionName !== t.studio.name ? ` › ${t.studio.sectionName}` : ''}</>
              : <>{t.kind === 'mode' ? `${t.toolName} · ` : ''}{catName(t.category)} tool in Devvy Studio</>}</p>
          </div>
        </div>
        <p className="mt-6 text-base leading-7 text-fg-muted">{lead}</p>
        {h?.summary && t.description && !h.summary.includes(t.description) && t.kind !== 'mode' && <p className="mt-3 text-base leading-7 text-fg-muted">{t.description}</p>}
        <DesktopNote p={p} />
        <div data-try-skip className="mt-6 flex flex-col gap-3 sm:flex-row">
          <a href={appLink(t.slug)} data-try-label={p.seoName} className="btn-primary px-5 py-3 text-base">Try it now<ArrowRight size={16} aria-hidden /></a>
          {t.studio && <a href={appLink(t.slug)} className="btn-ghost px-5 py-3 text-base">Open in {t.studio.name}</a>}
          {t.needsBackend && <a href="/download/" className="btn-ghost px-5 py-3 text-base"><Download size={16} aria-hidden />Get the free desktop app</a>}
        </div>

        {h?.steps && h.steps.length > 0 && (
          <section>
            <H2 id="how-to">How to use {p.seoName}</H2>
            <ol className="mt-5 space-y-3">
              {h.steps.map((s, i) => (
                <li key={i} className="flex gap-3 text-sm leading-6 text-fg-muted">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-2xs font-semibold text-accent" aria-hidden>{i + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {h?.example && (h.example.input || h.example.output) && (
          <section>
            <H2 id="example">Example</H2>
            <div className="mt-5 grid gap-3">
              {h.example.input && (
                <div>
                  <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-fg-subtle">Input</div>
                  <pre className="mt-1.5 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-panel p-4 font-mono text-xs leading-5 text-fg scroll-thin">{h.example.input}</pre>
                </div>
              )}
              {h.example.output && (
                <div>
                  <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-fg-subtle">Output</div>
                  <pre className="mt-1.5 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-panel p-4 font-mono text-xs leading-5 text-fg scroll-thin">{h.example.output}</pre>
                </div>
              )}
              {h.example.note && <p className="text-sm leading-6 text-fg-muted">{h.example.note}</p>}
            </div>
          </section>
        )}

        {h?.notes && h.notes.length > 0 && (
          <section>
            <H2 id="good-to-know">Good to know</H2>
            <ul className="mt-5 list-disc space-y-2 pl-5 text-sm leading-6 text-fg-muted marker:text-fg-subtle">
              {h.notes.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          </section>
        )}

        {(modes.length > 0 || screen) && (
          <section data-try-skip>
            <H2 id="more">{t.kind === 'mode' ? `More in ${t.toolName}` : `What ${p.seoName} can do`}</H2>
            {modes.length > 0 && <LinkList items={modes} prefix={`${t.toolName}: `} />}
            {screen && <p className="mt-4 text-sm text-fg-muted"><a href={toolPath(screen.slug)} className="font-medium text-accent hover:underline">{screen.seoName}</a>: {screen.t.description}</p>}
          </section>
        )}

        {rel.length > 0 && (
          <section data-try-skip>
            <H2 id="related">Related tools</H2>
            <LinkList items={rel} />
            <p className="mt-4 text-sm"><a href={categoryPath(t.category)} className="font-medium text-accent hover:underline">More {categoryTools(t.category)}</a></p>
          </section>
        )}

        <div data-try-skip><MoreStrip request={p.seoName} /></div>
      </article>
    </Layout>
  );
}

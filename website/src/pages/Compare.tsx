/**
 * /compare/: Devvy next to Postman, Insomnia and Bruno. Every line about another product comes from src/data/compare.json,
 * where it has the vendor's own page as its source; `checked` is the day they were all read. To change a line, read
 * the source again and move the date. Nothing goes in without a source: a cell that is missing shows as "Not compared".
 * What Devvy lacks is said in its own cells and in GAPS below: keep both true when a gap closes or a row changes.
 */
import { ArrowRight, Download, ExternalLink } from 'lucide-react';
import { SITE } from '../config';
import DATA from '../data/compare.json';
import { TOOLS_COUNT } from '../data/tools';
import { Breadcrumbs, Layout } from './Layout';
import { H2 } from './Marketplace';

interface Cell { text: string; source?: string; source2?: string }
interface Row { topic: string; cells: Record<string, Cell | undefined> }
const ROWS = DATA.rows as unknown as Row[];
const PRODUCTS = DATA.products;
const OTHERS = PRODUCTS.filter((p) => p.id !== 'devvy');
const nameOf = (id: string) => PRODUCTS.find((p) => p.id === id)?.name ?? id;
export const COMPARE_CHECKED = new Date(`${DATA.checked}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
for (const r of ROWS) for (const p of OTHERS) if (r.cells[p.id] && !r.cells[p.id]!.source) throw new Error(`compare.json: "${r.topic}" says something about ${p.name} without a source`);

const Source = ({ href, label }: { href: string; label: string }) => (
  <a href={href} rel="nofollow noopener" aria-label={label} className="inline-flex items-center gap-1 text-2xs text-accent hover:underline">Source<ExternalLink size={10} aria-hidden /></a>
);

function CellBody({ row, id }: { row: Row; id: string }) {
  const c = row.cells[id];
  if (!c) return <span className="text-fg-subtle">Not compared</span>;
  return (
    <>
      <span className="block">{c.text}</span>
      {c.source && (
        <span className="mt-1 flex flex-wrap gap-x-3">
          {[c.source, c.source2].filter((x): x is string => !!x).map((h, i) => <Source key={h} href={h} label={`Source${i ? ' 2' : ''}: ${nameOf(id)}, ${row.topic}`} />)}
        </span>
      )}
    </>
  );
}

const MORE: { title: string; body: string; href: string; link: string }[] = [
  { title: `${TOOLS_COUNT} tools in the same app`, body: 'Decode the token, compare the payloads, check the certificate, open the spreadsheet or the PDF, without leaving for another site.', href: '/tools/', link: 'All tools' },
  { title: 'Free, with no account', body: 'The API client and every built-in tool. Collections, history and variables stay on your computer.', href: '/features/#api', link: 'The API client' },
  { title: 'Tools for your sector', body: 'The jobs of logistics, finance, healthcare back office, retail and more, with the tools that do them.', href: '/sectors/', link: 'Sectors' },
  { title: 'Your own tools', body: 'Turn a script, an HTTP service or a web app into a tool beside the others, publish it, or install a free community plugin.', href: '/marketplace/', link: 'Marketplace' },
  { title: 'One row or a whole sheet', body: 'Tools marked Bulk take a spreadsheet, a pasted list or a folder of files and give the results back together.', href: '/tools/', link: 'Find a tool' },
  { title: 'Tools your AI assistant can use', body: 'Copilot, Cursor, Claude and others can run Devvy\u2019s developer tools over MCP, on your computer.', href: '/ai/', link: 'AI and MCP' },
];
const GAPS = 'Devvy has no macOS desktop app to download yet, its command line tool is built from the repository, not installed from npm, and it has no cloud monitoring, permanent hosted mocks or live co-editing. If you depend on one of those today, the table shows who has it.';

export function ComparePage() {
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Compare', undefined]]} />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Devvy, Postman, Insomnia and Bruno</h1>
      <p className="mt-5 max-w-3xl text-base leading-7 text-fg-muted">
        All four send and test API requests. Devvy also has the tools for the work around the request, in one app that keeps your data on your computer. What we say about the others comes from their own pages, linked in the table and read on {COMPARE_CHECKED}.
      </p>

      <H2 id="more">What you get with Devvy</H2>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MORE.map((m) => (
          <li key={m.href} className="flex flex-col rounded-xl border border-line bg-panel p-5">
            <h3 className="text-sm font-semibold text-fg">{m.title}</h3>
            <p className="mt-1.5 flex-1 text-[13px] leading-5 text-fg-muted">{m.body}</p>
            <a href={m.href} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">{m.link}<ArrowRight size={14} aria-hidden /></a>
          </li>
        ))}
      </ul>

      <H2 id="table">The API clients side by side</H2>
      <div role="table" aria-label="Devvy, Postman, Insomnia and Bruno compared" className="mt-5 overflow-hidden rounded-xl border border-line text-sm leading-6">
        <div role="row" className="hidden border-b border-line bg-panel font-semibold text-fg lg:grid lg:grid-cols-[150px_repeat(4,minmax(0,1fr))]">
          <span role="columnheader" className="px-4 py-3">Topic</span>
          {PRODUCTS.map((p) => <span role="columnheader" key={p.id} className={`px-4 py-3 ${p.id === 'devvy' ? 'text-accent' : ''}`}>{p.name}</span>)}
        </div>
        {ROWS.map((r) => (
          <div role="row" key={r.topic} className="border-b border-line last:border-0 lg:grid lg:grid-cols-[150px_repeat(4,minmax(0,1fr))]">
            <span role="rowheader" className="block bg-panel px-4 py-3 font-semibold text-fg lg:bg-transparent">{r.topic}</span>
            {PRODUCTS.map((p) => (
              <div role="cell" key={p.id} className={`px-4 py-3 text-[13px] leading-5 text-fg-muted ${p.id === 'devvy' ? 'bg-accent/5' : ''}`}>
                <span className="mb-0.5 block text-xs font-semibold text-fg lg:hidden" aria-hidden>{p.name}</span>
                <CellBody row={r} id={p.id} />
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs leading-5 text-fg-subtle">
        “Not compared” means we have not checked that point on the vendor’s pages; it does not mean the product lacks it. Prices are in US dollars, as listed on {COMPARE_CHECKED}. Something out of date? <a href="/contact/" className="text-accent hover:underline">Tell us</a> and we will fix it.
      </p>

      <H2 id="gaps">What Devvy does not do yet</H2>
      <p className="mt-4 max-w-3xl text-sm leading-6 text-fg-muted">{GAPS}</p>

      <H2 id="switch">Try it with your own collections</H2>
      <p className="mt-4 max-w-3xl text-sm leading-6 text-fg-muted">
        Devvy imports Postman collections and environments, Insomnia exports, OpenAPI and Swagger, HAR files and curl commands. It does not read Bruno collections directly: <a href="https://docs.usebruno.com/get-started/import-export-data/export-collections" rel="nofollow noopener" className="text-accent hover:underline">export those from Bruno</a> as a Postman collection or OpenAPI first. Secret values in a file are left out, so you enter them again as secret variables. Your files stay as they are, and you can export back to Postman or OpenAPI.
      </p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <a href="/download/" className="btn-primary px-5 py-3 text-base"><Download size={16} aria-hidden />Download for Windows or Linux</a>
        <a href={SITE.appUrl} className="btn-ghost px-5 py-3 text-base">Open in the browser<ArrowRight size={16} aria-hidden /></a>
      </div>
      <p className="mt-10 border-t border-line pt-4 text-xs leading-5 text-fg-subtle">
        Devvy is not affiliated with, endorsed by or sponsored by Postman, Kong (the maker of Insomnia) or Bruno. Their names and marks belong to their owners and are used here only to say which product is meant.
      </p>
    </Layout>
  );
}

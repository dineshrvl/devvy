import type { ReactNode } from 'react';
import { ArrowRight, BadgeCheck, CloudOff, Download, FileArchive, Globe, KeyRound, Layers, Monitor, Puzzle, QrCode, ShieldCheck, UserX } from 'lucide-react';
import { EXTENSION_LICENSE, OPEN_SOURCE_EXTENSIONS, SITE } from '../config';
import { TOOLS } from '../data/tools';
import { Hero } from './Hero';
import { ForEveryTeam } from './Solutions';
import { AiHomeSection } from './AiEditor';
import { FeatureRow, featureById } from './Features';
import { FreeGrid } from './Contribute';
import { MobileTeaser } from './SharePublish';
import { FaqList, HOME_FAQ } from './Faq';
import { Band, Container, SectionHead } from './ui';

/** The feature areas highlighted on the home page (all of them are on /features/). */
const HIGHLIGHTS = ['api', 'pdf', 'own-tools', 'workflows'];

const PLATFORMS: { icon: typeof Globe; title: string; body: string; detail: string; cta: ReactNode }[] = [
  {
    icon: Monitor, title: 'Desktop app', body: 'The full product: the API client with no CORS limits, every tool, workflows and schedules, and the MCP server. Works fully offline, heavy tools included.',
    detail: 'Windows and Linux; macOS coming soon',
    cta: <a href="/download/" className="btn-primary h-9 py-0 text-sm"><Download size={14} />Download</a>,
  },
  {
    icon: Globe, title: 'Web app', body: 'Open it in any browser. Nothing to install, no account, and browser tools never upload your files.',
    detail: 'Chrome, Edge, Firefox and Safari',
    cta: <a href={SITE.appUrl} className="btn-ghost h-9 py-0 text-sm">Open the app<ArrowRight size={14} /></a>,
  },
  {
    icon: Puzzle, title: 'VS Code extensions', body: 'Devvy Studio runs the tools on your selection and opens spreadsheets, PDFs and Office files; Dmeter load-tests your APIs on k6.',
    detail: `${EXTENSION_LICENSE} · VS Code, Cursor, Windsurf, VSCodium`,
    cta: (
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        {OPEN_SOURCE_EXTENSIONS.map((e) => (
          <a key={e.id} href={e.marketplace} data-track="download" data-platform={`vscode-marketplace:${e.id}`} className="font-medium text-accent hover:underline">{e.short}</a>
        ))}
        <a href="/download/#extensions" className="text-fg-muted hover:text-fg hover:underline">Open VSX and source</a>
      </span>
    ),
  },
];

/** Right under the hero: privacy is the reason to pick Devvy, so it is said plainly, with the one exception spelled out. */
const PRIVACY = [
  { icon: ShieldCheck, title: 'Processed on your computer', body: 'The desktop app and the editor extension do all their work on your own machine: files, requests, conversions and workflows.' },
  { icon: CloudOff, title: 'Nothing kept on our servers', body: 'No cloud copy of your files, collections, variables or workflows. Your saved work lives in a local database on your computer.' },
  { icon: KeyRound, title: 'Secrets stay put', body: 'API keys and passwords are used where you are and never sent to Devvy. Cloud sign-ins, and secret variables in the desktop app and the editor, go to the system keychain.' },
  { icon: UserX, title: 'No account, no tracking of your work', body: 'No signup. We count page visits without cookies; we never see what you paste, open or run.' },
];

function Privacy() {
  return (
    <Band inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="Private by design" title="Built so your data has nowhere to go" center className="max-w-3xl">
        Your teams’ tools see contracts, payslips, patient forms, customer files and API keys. With Devvy, none of it has to leave your computer.
      </SectionHead>
      <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PRIVACY.map(({ icon: I, title, body }) => (
          <li key={title} className="card p-5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={17} /></span>
            <div className="mt-3 text-sm font-semibold text-fg">{title}</div>
            <p className="mt-1 text-[13px] leading-5 text-fg-muted">{body}</p>
          </li>
        ))}
      </ul>
      <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-5 text-fg-subtle">
        In the web app, most tools run inside your browser tab. The heavy ones (PDF, Office, media, OCR) send the file to our server
        to be processed and do not keep it. To keep every file on your computer, use the <a href="/download/" className="text-accent hover:underline">desktop app or the extension</a>.
      </p>
    </Band>
  );
}

/** Right after the hero: who Devvy is for, by team and by industry, each a way to its page. */
function Teams() {
  return (
    <Band inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="For every team" title="One platform, the jobs of every team" center className="max-w-3xl">
        Pick your team for the jobs Devvy does for it today, the tools behind each one, and what is coming next.
      </SectionHead>
      <ForEveryTeam />
    </Band>
  );
}

function Highlights() {
  return (
    <Band inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="What sets it apart" title="An API client first, and everything around it" center className="max-w-3xl">
        Test your APIs, work on the files and data they touch, add your own tools and run it all as a workflow. Each one below is a working sketch of the real screen.
      </SectionHead>
      <div className="mt-12 space-y-16 sm:mt-14">
        {HIGHLIGHTS.map((id, i) => (
          <article key={id}><FeatureRow f={featureById(id)} flip={i % 2 === 1} compact /></article>
        ))}
      </div>
      <div className="mt-12 text-center">
        <a href="/features/" className="btn-ghost px-5">See every feature<ArrowRight size={15} /></a>
      </div>
    </Band>
  );
}

/** Bulk (studio/src/core/bulk.ts): each example opens its tool in the app, straight in Bulk. */
const BULK = [
  { icon: QrCode, slug: 'qr-generator', title: 'Generate QR codes from a spreadsheet', body: 'One code per row, as PNG or SVG, each file named from your columns ({name}-{id}.png), in one ZIP.' },
  { icon: BadgeCheck, slug: 'gstin-validator', title: 'Validate 10,000 GSTINs', body: 'Or IBANs, PANs, emails and phone numbers: the result and the reason come back as new columns of the same sheet.' },
  { icon: FileArchive, slug: 'pdf-compress', title: 'Compress 200 PDFs', body: 'Add a folder of PDFs, photos or Word files and run the tool on each one, with a summary of what happened to every file.' },
];

export function DoItInBulk() {
  return (
    <Band inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="Do it in bulk" title="One row or ten thousand: the same tool" center className="max-w-3xl">
        Tools marked <span className="font-medium text-fg">Bulk</span> take a CSV, Excel or ODS sheet, a pasted list or a folder of files.
        Map your columns, press Run, and download the sheet with new result columns or a ZIP of files. It runs on your computer, with pause, cancel and retry.
      </SectionHead>
      <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-3">
        {BULK.map(({ icon: I, slug, title, body }) => (
          <li key={slug}>
            <a href={`${SITE.appUrl}/?tool=${slug}&bulk=1`} className="card group flex h-full flex-col p-5 hover:border-accent/50">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={17} /></span>
              <div className="mt-3 text-sm font-semibold text-fg group-hover:text-accent">{title}</div>
              <p className="mt-1 flex-1 text-[13px] leading-5 text-fg-muted">{body}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-accent"><Layers size={13} />Open in bulk<ArrowRight size={13} /></span>
            </a>
          </li>
        ))}
      </ul>
      <div className="mt-6 text-center text-sm"><a href="/tools/?q=bulk" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Every tool that runs in bulk<ArrowRight size={14} /></a></div>
    </Band>
  );
}

function Everywhere() {
  return (
    <Band inner="py-14">
      <SectionHead as="h2" eyebrow="Works everywhere" title="Desktop first, and in your browser and editor too" center className="max-w-3xl">
        The desktop app is the full product. The same workbench opens in the browser with nothing to install, and the open-source VS Code extensions bring the tools and load testing into your editor.
      </SectionHead>
      <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-3">
        {PLATFORMS.map((p) => (
          <li key={p.title} className="card flex flex-col p-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><p.icon size={19} /></span>
            <h3 className="mt-4 text-lg font-semibold text-fg">{p.title}</h3>
            <div className="mt-0.5 font-mono text-2xs text-fg-subtle">{p.detail}</div>
            <p className="mt-3 flex-1 text-sm leading-6 text-fg-muted">{p.body}</p>
            <div className="mt-5">{p.cta}</div>
          </li>
        ))}
      </ul>
      <MobileTeaser className="mx-auto max-w-6xl" />
    </Band>
  );
}

function FreeTeaser() {
  return (
    <Band inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="Always free" title="Free for everyone. Enterprise on request." center className="max-w-3xl">
        Every tool, automation, the tool builder and the MCP server, with no sign-up. Need a tool we don’t have? Ask, and we build it free.
      </SectionHead>
      <FreeGrid className="mt-10" />
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
        <a href="/contribute/" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Free and open source: help make it better<ArrowRight size={14} /></a>
      </div>
    </Band>
  );
}

function HomeFaq() {
  return (
    <Band inner="py-14 sm:py-16">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
        <div>
          <SectionHead as="h2" eyebrow="FAQ" title="Questions">
            The ones we hear most. More about Enterprise and the extension on the FAQ page.
          </SectionHead>
          <a href="/faq/" className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">All questions<ArrowRight size={14} /></a>
        </div>
        <FaqList items={HOME_FAQ} idPrefix="home-faq" />
      </div>
    </Band>
  );
}

function FinalCta() {
  return (
    <section className="relative overflow-hidden border-t border-line">
      <div className="pointer-events-none absolute bottom-[-260px] left-1/2 h-[420px] w-[900px] -translate-x-1/2 rounded-full bg-accent/10 blur-3xl" aria-hidden />
      <Container className="relative py-16 text-center sm:py-20">
        <h2 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Not just an API client</h2>
        <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-fg-muted">Import your collections, send your first request, and find every other tool one search away. No account. Or <a href="/contact/?topic=enterprise" className="text-accent hover:underline">talk to us</a> about rolling it out.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <a href="/download/" className="btn-primary px-6 py-3 text-base"><Download size={17} />Download the desktop app</a>
          <a href={SITE.appUrl} className="btn-ghost px-6 py-3 text-base">Open in the browser<ArrowRight size={17} /></a>
        </div>
      </Container>
    </section>
  );
}

/** The home page: what Devvy is (an API client first, then the tools around it), its best features, the AI-in-your-editor pitch, who it is for, where it runs, always free (and how to help) and the top questions. */
export function Home() {
  return (
    <>
      <Hero />
      <Highlights />
      <AiHomeSection />
      <Privacy />
      <Teams />
      <DoItInBulk />
      <Everywhere />
      <FreeTeaser />
      <HomeFaq />
      <FinalCta />
    </>
  );
}

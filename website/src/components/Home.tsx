import type { ReactNode } from 'react';
import { ArrowRight, Download, Globe, Heart, Monitor, Puzzle } from 'lucide-react';
import { DOWNLOADS, SITE } from '../config';
import { TOOLS } from '../data/tools';
import { Hero } from './Hero';
import { FeatureRow, featureById } from './Features';
import { PlanGrid } from './Pricing';
import { FaqList, HOME_FAQ } from './Faq';
import { Band, Container, SectionHead } from './ui';

/** The feature areas highlighted on the home page (all of them are on /features/). */
const HIGHLIGHTS = ['sheetvue', 'pdf', 'api', 'workflows'];

const PLATFORMS: { icon: typeof Globe; title: string; body: string; detail: string; cta: ReactNode }[] = [
  {
    icon: Globe, title: 'Web app', body: 'Open it in any browser. Nothing to install, no account, and browser tools never upload your files.',
    detail: 'Chrome, Edge, Firefox and Safari',
    cta: <a href={SITE.appUrl} className="btn-primary h-9 py-0 text-sm">Open the app<ArrowRight size={14} /></a>,
  },
  {
    icon: Monitor, title: 'Desktop app', body: 'Works fully offline, and runs the heavy tools (media, OCR, Office to PDF, background removal) on your own computer.',
    detail: 'Windows, macOS and Linux',
    cta: <a href="/download/" className="btn-ghost h-9 py-0 text-sm"><Download size={14} />Download</a>,
  },
  {
    icon: Puzzle, title: 'Editor extension', body: 'Select text, press Ctrl+Alt+D and pick a tool. Spreadsheets, PDFs and Office files open in Devvy’s viewers.',
    detail: 'VS Code, Cursor, Windsurf and VSCodium',
    cta: DOWNLOADS.extension.listed
      ? <a href={DOWNLOADS.extension.marketplace} data-track="download" data-platform="vscode-marketplace" className="btn-ghost h-9 py-0 text-sm">Get the extension</a>
      : <a href="/download/" className="btn-ghost h-9 py-0 text-sm">Get the extension</a>,
  },
];

function Highlights() {
  return (
    <Band inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="What you get" title="The tools you open ten times a day, in one place" center className="max-w-3xl">
        Formatters and converters for the quick jobs, and full editors for the big ones. Each one below is a working sketch of the real screen.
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

function Everywhere() {
  return (
    <Band inner="py-14">
      <SectionHead as="h2" eyebrow="Works everywhere" title="Web, desktop and your editor: the same tools" center className="max-w-3xl">
        One workbench in three places. Start in the browser, take it offline on your desktop, or run tools on your selection without leaving VS Code.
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
    </Band>
  );
}

function PricingTeaser() {
  return (
    <Band inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="Pricing" title="Unlimited and free for life. Pro for power users." center className="max-w-3xl">
        Every tool is free with unlimited use and no account. Pro adds new tools first, prioritised support and automation.
      </SectionHead>
      <PlanGrid className="mt-10" />
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
        <a href="/pricing/#compare" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Compare the plans in detail<ArrowRight size={14} /></a>
        <a href="/pricing/#sponsor" className="inline-flex items-center gap-1 text-fg-muted hover:text-fg"><Heart size={13} className="text-danger" />Or sponsor Devvy</a>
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
            The ones we hear most. More about Pro, Enterprise and the extension on the FAQ page.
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
        <h2 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Every tool is one click away</h2>
        <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-fg-muted">No account, no install. Open the app and search for the job you need done.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <a href={SITE.appUrl} className="btn-primary px-6 py-3 text-base">Open the app, no signup<ArrowRight size={17} /></a>
          <a href="/download/" className="btn-ghost px-6 py-3 text-base"><Download size={17} />Download</a>
        </div>
      </Container>
    </section>
  );
}

/** The home page: what Devvy is, its best features, where it runs, pricing at a glance and the top questions. */
export function Home() {
  return (
    <>
      <Hero />
      <Highlights />
      <Everywhere />
      <PricingTeaser />
      <HomeFaq />
      <FinalCta />
    </>
  );
}

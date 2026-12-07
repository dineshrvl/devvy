import { useState } from 'react';
import { ArrowRight, Download, Lock, MonitorSmartphone, MousePointerClick, Search, Sparkles } from 'lucide-react';
import { SITE } from '../config';
import { TOOLS } from '../data/tools';
import { AppShell, TOUR, useShell } from './mockups/AppShell';
import { Container, cn } from './ui';

/** Proof points under the replica, each a way onward. */
const PROOF = [
  { icon: Lock, title: `${TOOLS.browser} tools run in your browser`, body: 'Files never leave your device.', href: '/features/#privacy' },
  { icon: Search, title: `Browse all ${TOOLS.total} tools`, body: 'JSON, regex, PDF, images, APIs and more.', href: '/tools/' },
  { icon: Sparkles, title: 'Free for life, no account', body: 'Every tool, unlimited. Pro for power users.', href: '/pricing/' },
  { icon: MonitorSmartphone, title: 'Web, desktop and VS Code', body: 'Windows, macOS, Linux; works offline.', href: '/download/' },
];

/** The top of the home page: headline, the two ways in, and the interactive app replica with its tour. */
export function Hero() {
  const shell = useShell();
  const [step, setStep] = useState<number | null>(null);
  return (
    <section className="relative overflow-hidden">
      <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />
      <div className="pointer-events-none absolute left-1/2 top-[-220px] h-[460px] w-[900px] -translate-x-1/2 rounded-full bg-accent/12 blur-3xl" aria-hidden />
      <Container className="relative pb-12 pt-12 sm:pb-14 sm:pt-16">
        <div className="mx-auto max-w-4xl text-center">
          <a href="/download/" className="chip mx-auto border-accent/30 bg-accent/10 font-mono text-accent">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />v2.0 · web · Windows · macOS · Linux · VS Code
          </a>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-fg sm:text-[56px] sm:leading-[1.05]">
            {TOOLS.total} free tools. <span className="text-accent">One workbench.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-fg-muted sm:text-lg sm:leading-8">
            JSON and regex tools, PDF editing, a real spreadsheet, an API client and workflows, in one private window
            that works like your code editor. On the web, desktop and in VS Code.
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a href={SITE.appUrl} className="btn-primary w-full px-6 py-3 text-base sm:w-auto">Open the app, no signup<ArrowRight size={17} /></a>
            <a href="/download/" className="btn-ghost w-full px-6 py-3 text-base sm:w-auto"><Download size={17} />Download</a>
          </div>
          <p className="mt-4 text-xs text-fg-subtle">Free for life. {TOOLS.browser} of {TOOLS.total} tools run entirely in your browser, and your files never leave your device.</p>
        </div>

        <div className="mx-auto mt-12 max-w-6xl">
          <div className="mb-3 hidden flex-wrap items-center justify-center gap-1.5 sm:flex" role="toolbar" aria-label="Tour">
            <span className="mr-1 inline-flex items-center gap-1.5 text-xs text-fg-subtle"><MousePointerClick size={13} className="text-accent" />The real layout. Click anything, or try:</span>
            {TOUR.slice(0, 6).map((t, i) => (
              <button key={t.label} type="button" title={t.hint} onClick={() => { t.run(shell); setStep(i); }}
                className={cn('inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
                  step === i ? 'border-accent/50 bg-accent/10 text-accent' : 'border-line bg-panel text-fg-muted hover:border-line-strong hover:text-fg')}>
                <t.icon size={12} />{t.label}
              </button>
            ))}
          </div>
          <AppShell s={shell} height="h-[440px] sm:h-[500px]" />
          <p className="mt-3 min-h-[20px] text-center text-xs text-fg-muted" aria-live="polite">{step !== null ? TOUR[step].hint : ''}</p>
        </div>

        <ul className="mx-auto mt-6 grid max-w-6xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PROOF.map((p) => (
            <li key={p.title}>
              <a href={p.href} className="group flex h-full items-start gap-3 rounded-xl border border-line bg-panel/60 p-3.5 transition-colors hover:border-accent/50">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><p.icon size={15} /></span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1 text-[13px] font-semibold leading-5 text-fg group-hover:text-accent">{p.title}<ArrowRight size={12} className="opacity-0 transition-opacity group-hover:opacity-100" /></span>
                  <span className="block text-xs leading-5 text-fg-muted">{p.body}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

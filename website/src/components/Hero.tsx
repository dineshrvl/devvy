import { useState } from 'react';
import { ArrowRight, Download, MousePointerClick } from 'lucide-react';
import { SITE } from '../config';
import { TOOLS } from '../data/tools';
import { AppShell, TOUR, useShell } from './mockups/AppShell';
import { Container, cn } from './ui';

export function Hero() {
  const shell = useShell();
  const [step, setStep] = useState<number | null>(null);
  return (
    <section id="top" className="relative overflow-hidden">
      <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />
      <div className="pointer-events-none absolute left-1/2 top-[-220px] h-[460px] w-[900px] -translate-x-1/2 rounded-full bg-accent/12 blur-3xl" aria-hidden />
      <Container className="relative pb-20 pt-14 sm:pt-20">
        <div className="mx-auto max-w-3xl text-center">
          <a href="#download" className="chip mx-auto border-accent/30 bg-accent/10 font-mono text-accent">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />v2.0 · web · Windows · macOS · Linux · VS Code
          </a>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight text-fg sm:text-6xl sm:leading-[1.05]">
            {TOOLS.total} free tools. <span className="text-accent">One workbench.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-fg-muted sm:text-lg sm:leading-8">
            A free, open-source developer and document toolkit: JSON and regex tools, PDF editing, a real spreadsheet, image tools,
            an API client and workflows, in one private window that works like your code editor. On the web, desktop and in VS Code.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a href={SITE.appUrl} className="btn-primary w-full px-6 py-3 text-base sm:w-auto">Open the app, no signup<ArrowRight size={17} /></a>
            <a href="#download" className="btn-ghost w-full px-6 py-3 text-base sm:w-auto"><Download size={17} />Download</a>
          </div>
          <p className="mt-4 text-xs text-fg-subtle">Free. {TOOLS.browser} of {TOOLS.total} tools run entirely in your browser, and your files never leave your device.</p>
        </div>

        <div className="mx-auto mt-12 max-w-6xl">
          <div className="mb-3 flex items-center justify-center gap-2 text-xs text-fg-subtle">
            <MousePointerClick size={14} className="text-accent" />This is the real layout. Click anything, or take the tour:
          </div>
          <div className="mb-4 flex flex-wrap justify-center gap-1.5" role="toolbar" aria-label="Tour">
            {TOUR.map((t, i) => (
              <button key={t.label} type="button" onClick={() => { t.run(shell); setStep(i); }}
                className={cn('inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors',
                  step === i ? 'border-accent/50 bg-accent/10 text-accent' : 'border-line bg-panel text-fg-muted hover:border-line-strong hover:text-fg')}>
                <t.icon size={13} />{t.label}
              </button>
            ))}
          </div>
          <AppShell s={shell} />
          <p className="mt-3 min-h-[20px] text-center text-xs text-fg-muted" aria-live="polite">{step !== null ? TOUR[step].hint : ' '}</p>
        </div>
      </Container>
    </section>
  );
}

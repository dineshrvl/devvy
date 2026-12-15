import { useState } from 'react';
import { ArrowRight, Download, Lock, MonitorSmartphone, MousePointerClick, Workflow, WifiOff } from 'lucide-react';
import { SITE } from '../config';
import { TOOLS, TOOLS_COUNT, categoryName } from '../data/tools';
import { AppShell, TOUR, useShell } from './mockups/AppShell';
import { Container, cn } from './ui';

/** Proof points under the replica, each a way onward. */
const PROOF = [
  { icon: Lock, title: 'Your data stays with you', body: 'Nothing you work on is stored on our servers.', href: '/features/#privacy' },
  { icon: Workflow, title: 'Workflows that run locally', body: 'Chain APIs, code, AI and SSH. Schedule them.', href: '/features/#workflows' },
  { icon: WifiOff, title: 'No account, works offline', body: 'Always free, no sign-up. Open source, so you can check.', href: '/contribute/' },
  { icon: MonitorSmartphone, title: 'Web, desktop and VS Code', body: 'Windows, Linux, VS Code and Cursor.', href: '/download/' },
];

/** Under the replica: what the selected tab's tool is and does, and a way to run it for real, in a window over this page (try.ts). */
function SelectedTool({ shell, hint }: { shell: ReturnType<typeof useShell>; hint: string }) {
  const slug = shell.tabs.find((t) => t.id === shell.active)?.slug;
  const t = slug ? TOOLS.tools.find((x) => x.slug === slug) : undefined;
  if (!t) return <p className="mt-3 min-h-[20px] text-center text-xs text-fg-muted" aria-live="polite">{hint}</p>;
  const modes = TOOLS.tools.filter((x) => x.tool === t.tool && x.kind === 'mode').length;
  const href = `${SITE.appUrl}/?tool=${encodeURIComponent(t.slug)}`;
  return (
    <div className="mt-3 flex flex-col gap-3 rounded-xl border border-line bg-panel/70 px-4 py-3 sm:flex-row sm:items-center" aria-live="polite">
      <div className="min-w-0 flex-1 text-left">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-semibold text-fg">{t.toolName}</span>
          <span className="chip text-2xs">{categoryName(t.category)}</span>
          {modes > 0 && <span className="text-2xs text-fg-subtle">{modes} tools in this screen</span>}
          <span className="text-2xs text-fg-subtle">{t.needsBackend ? 'Runs on your machine (desktop, VS Code)' : 'Runs in your browser'}</span>
        </div>
        {hint && <p className="mt-1 line-clamp-2 text-xs leading-5 text-fg-muted">{hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <a href={`/tools/${t.slug}/`} className="btn-ghost h-8 px-3 py-0 text-xs">Guide</a>
        <a href={href} data-try-label={`Devvy Studio · ${t.toolName}`} className="btn-primary h-8 px-3 py-0 text-xs">Try {t.toolName} live<ArrowRight size={13} /></a>
      </div>
    </div>
  );
}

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
          <a href="/ai/" className="chip mx-auto border-accent/30 bg-accent/10 text-accent hover:border-accent/60">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" /><span className="font-semibold">New</span> The AI in your editor can use Devvy’s tools<ArrowRight size={11} />
          </a>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-fg sm:text-[56px] sm:leading-[1.05]">
            The tool platform for <span className="text-accent">every team.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-fg-muted sm:text-lg sm:leading-8">
            Edit and sign PDFs, convert any file, test APIs, crunch spreadsheets and touch up images: {TOOLS_COUNT} tools in one app that runs on your own computer. No uploads, no sign-up. Your files never leave your machine.
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a href={SITE.appUrl} className="btn-primary w-full px-6 py-3 text-base sm:w-auto">Open the app, no signup<ArrowRight size={17} /></a>
            <a href="/download/" className="btn-ghost w-full px-6 py-3 text-base sm:w-auto"><Download size={17} />Download</a>
          </div>
          <p className="mt-4 text-xs text-fg-subtle">Always free, no sign-up. Open source under the AGPL. <a href="/teams/" className="text-accent hover:underline">Find your team</a></p>
          <p className="mt-2 text-sm text-fg-muted">Need a tool we don’t have? <a href="/request/" data-track="request-hero" className="font-medium text-accent hover:underline">Ask, and we build it free</a>.</p>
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
          <AppShell s={shell} height="h-[440px] sm:h-[560px] xl:h-[600px]" />
          <SelectedTool shell={shell} hint={step !== null ? TOUR[step].hint : ''} />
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

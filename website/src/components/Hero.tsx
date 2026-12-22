import { useState } from 'react';
import { ArrowRight, Bot, Boxes, Download, Lock, MousePointerClick, Plug, ShieldCheck } from 'lucide-react';
import { SITE } from '../config';
import { TOOLS, TOOLS_COUNT, categoryName } from '../data/tools';
import { AppShell, TOUR, useShell } from './mockups/AppShell';
import { Container, cn } from './ui';

/** What Devvy is, in the order the page tells it. */
export const PILLARS = [
  { icon: Boxes, title: `${TOOLS_COUNT} tools, ready to use`, body: 'Data, files, PDF, Office, images, APIs, network and security, instead of a different website for each.', href: '#tools' },
  { icon: Plug, title: 'Your own micro apps', body: 'Turn a script, a service or a web app into a tool with a proper screen, for the people who need it.', href: '#yours' },
  { icon: ShieldCheck, title: 'Standard and controlled', body: 'One catalogue, the same tool for every team, and a say in who may use what.', href: '#control' },
  { icon: Bot, title: 'Ready for AI', body: 'The assistant you already use can run these tools, on your computer, over MCP.', href: '#ai' },
  { icon: Lock, title: 'Offline first', body: 'In the desktop app the work happens on your own computer, with no account.', href: '#privacy' },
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

/** The top of the home page: headline, the two ways in, the five parts, and the interactive app replica with its tour. */
export function Hero() {
  const shell = useShell();
  const [step, setStep] = useState<number | null>(null);
  return (
    <section className="relative overflow-hidden">
      <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />
      <div className="pointer-events-none absolute left-1/2 top-[-220px] h-[460px] w-[900px] -translate-x-1/2 rounded-full bg-accent/12 blur-3xl" aria-hidden />
      <Container className="relative pb-12 pt-12 sm:pb-14 sm:pt-16">
        <div className="mx-auto max-w-4xl text-center">
          <a href="/compare/" className="chip mx-auto border-accent/30 bg-accent/10 text-accent hover:border-accent/60">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />Why not online tools and in-house scripts?<ArrowRight size={11} />
          </a>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-fg sm:text-[54px] sm:leading-[1.07]">
            Every tool your business runs on. <span className="text-accent">One place you control.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-fg-muted sm:text-lg sm:leading-8">
            Your people paste company data into websites nobody approved, and depend on scripts only one person understands. Devvy replaces both: ready-made tools, your own micro apps and AI, on your own computers.
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a href="/enterprise/#talk" data-track="talk-hero" className="btn-primary w-full px-6 py-3 text-base sm:w-auto">Talk to us<ArrowRight size={17} /></a>
            <a href="/download/" className="btn-ghost w-full px-6 py-3 text-base sm:w-auto"><Download size={17} />Try the desktop app</a>
          </div>
          <p className="mt-4 text-sm text-fg-muted">A perpetual licence for your company, not a fee per user. <a href="/enterprise/#licence" className="font-medium text-accent hover:underline">How it works</a></p>
          <p className="mt-2 text-xs text-fg-subtle">Free to try, no account. Windows and Linux; macOS coming soon. <a href={SITE.appUrl} className="text-accent hover:underline">Or open it in the browser</a></p>
        </div>

        <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="What Devvy is">
          {PILLARS.map((p, i) => (
            <li key={p.title}>
              <a href={p.href} className="group flex h-full items-start gap-3 rounded-xl border border-line bg-panel/60 p-3.5 transition-colors hover:border-accent/50 lg:flex-col lg:gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><p.icon size={15} /></span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1 text-[13px] font-semibold leading-5 text-fg group-hover:text-accent"><span className="font-mono text-2xs text-fg-subtle">{i + 1}</span>{p.title}<ArrowRight size={12} className="opacity-0 transition-opacity group-hover:opacity-100" /></span>
                  <span className="block text-xs leading-5 text-fg-muted">{p.body}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>

        <div className="mx-auto mt-10 max-w-6xl">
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

      </Container>
    </section>
  );
}

import { useMemo, useState } from 'react';
import { ArrowRight, Braces, Code2, Download, FileText, Image, Lock, Search, Send, Server, Table2, Clapperboard, Type, Workflow } from 'lucide-react';
import { SITE } from '../config';
import { TOOLS, categoryName, searchTools } from '../data/tools';
import { Container, cn } from './ui';

const SIDEBAR = [
  { icon: Code2, name: 'Developer' }, { icon: Braces, name: 'Data' }, { icon: Type, name: 'Text' }, { icon: Send, name: 'API' },
  { icon: Table2, name: 'Sheets & Office' }, { icon: FileText, name: 'PDF' }, { icon: Image, name: 'Images' },
  { icon: Clapperboard, name: 'Audio & Video' }, { icon: Workflow, name: 'Workflows' },
];

const SUGGESTIONS = ['merge pdf', 'camel case', 'jwt', 'csv to json', 'emi', 'remove background'];

/** The app's command palette, searching the real tool list. */
function PaletteMock() {
  const [q, setQ] = useState('merge pdf');
  const results = useMemo(() => searchTools(TOOLS.tools, q).slice(0, 6), [q]);
  return (
    <div className="absolute inset-x-3 top-6 z-10 mx-auto max-w-[520px] overflow-hidden rounded-xl bg-raised shadow-pop sm:inset-x-8 sm:top-10">
      <label className="flex items-center gap-2.5 border-b border-line px-3.5">
        <Search size={15} className="shrink-0 text-fg-subtle" />
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Try searching the tools"
          className="h-11 min-w-0 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-subtle focus:outline-none" placeholder={`Search ${TOOLS.total} tools`} />
        <kbd className="hidden rounded border border-line bg-panel px-1.5 font-mono text-[10px] text-fg-subtle sm:block">⌘K</kbd>
      </label>
      <ul className="max-h-[248px] overflow-hidden p-1.5">
        {results.length === 0 && <li className="px-3 py-6 text-center text-xs text-fg-subtle">Nothing matches. Try “{SUGGESTIONS[2]}”.</li>}
        {results.map((t, i) => (
          <li key={t.slug} className={cn('flex items-center gap-3 rounded-lg px-2.5 py-2', i === 0 && 'bg-hover')}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent">
              {t.needsBackend ? <Server size={13} /> : <Lock size={13} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium text-fg">{t.name}</span>
              <span className="block truncate text-2xs text-fg-subtle">{t.toolName !== t.name ? `${t.toolName} · ` : ''}{categoryName(t.category)}</span>
            </span>
            {i === 0 && <span className="hidden font-mono text-[10px] text-fg-subtle sm:block">↵ open</span>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-2">
        <span className="text-2xs text-fg-subtle">Try</span>
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" onClick={() => setQ(s)} className="rounded-md border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] text-fg-muted hover:border-accent/60 hover:text-fg">{s}</button>
        ))}
      </div>
    </div>
  );
}

function AppMock() {
  return (
    <div className="relative overflow-hidden rounded-xl bg-panel text-left shadow-window" aria-label="Devvy Studio, with the tool search open">
      <div className="flex h-9 items-center gap-3 border-b border-line bg-raised px-3">
        <div className="flex gap-1.5" aria-hidden><span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" /><span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" /><span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" /></div>
        <div className="flex min-w-0 gap-1 overflow-hidden text-2xs">
          {['JSON Formatter', 'Merge PDFs', 'API Client'].map((t, i) => (
            <span key={t} className={cn('truncate rounded-md px-2.5 py-1', i === 0 ? 'bg-panel text-fg shadow-sm' : 'text-fg-subtle')}>{t}</span>
          ))}
        </div>
      </div>
      <div className="flex h-[380px] sm:h-[420px]">
        <aside className="hidden w-48 shrink-0 border-r border-line bg-canvas p-2 md:block">
          {SIDEBAR.map(({ icon: I, name }, i) => (
            <div key={name} className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-xs', i === 0 ? 'bg-hover text-fg' : 'text-fg-muted')}>
              <I size={13} className={i === 0 ? 'text-accent' : ''} />{name}
            </div>
          ))}
        </aside>
        <div className="grid min-w-0 flex-1 grid-cols-2 opacity-50 blur-[1px]">
          <div className="border-r border-line p-3 font-mono text-[11px] leading-5 text-fg-muted">
            <div className="mb-2 text-[10px] uppercase tracking-wider text-fg-subtle">Input</div>
            {'{"name":"devvy","tools":856,"offline":true,"targets":["web","desktop","vscode"]}'}
          </div>
          <div className="p-3 font-mono text-[11px] leading-5">
            <div className="mb-2 text-[10px] uppercase tracking-wider text-fg-subtle">Output</div>
            <div className="text-fg-muted">{'{'}</div>
            <div className="pl-4"><span className="text-info">"name"</span>: <span className="text-accent">"devvy"</span>,</div>
            <div className="pl-4"><span className="text-info">"tools"</span>: <span className="text-warn">856</span>,</div>
            <div className="pl-4"><span className="text-info">"offline"</span>: <span className="text-warn">true</span>,</div>
            <div className="pl-4"><span className="text-info">"targets"</span>: [</div>
            <div className="pl-8 text-accent">"web", "desktop", "vscode"</div>
            <div className="pl-4">]</div>
            <div className="text-fg-muted">{'}'}</div>
          </div>
        </div>
      </div>
      <div className="flex h-6 items-center gap-3 border-t border-line bg-canvas px-3 text-[10px] text-fg-subtle">
        <span className="flex items-center gap-1.5"><Lock size={10} />Runs on this device, nothing uploaded</span>
        <span className="ml-auto font-mono">{TOOLS.total} tools</span>
      </div>
      <PaletteMock />
    </div>
  );
}

export function Hero() {
  return (
    <section id="top" className="relative overflow-hidden">
      <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />
      <div className="pointer-events-none absolute left-1/2 top-[-200px] h-[480px] w-[900px] -translate-x-1/2 rounded-full bg-accent/15 blur-3xl" aria-hidden />
      <Container className="relative pb-16 pt-16 sm:pt-24">
        <div className="mx-auto max-w-3xl text-center">
          <a href="#download" className="chip mx-auto border-accent/30 bg-accent/10 text-accent">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />Now on Windows, macOS, Linux and VS Code
          </a>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight text-fg sm:text-6xl sm:leading-[1.05]">
            {TOOLS.total} developer and document tools.<br className="hidden sm:block" /> <span className="text-accent">One workbench.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-7 text-fg-muted sm:text-lg sm:leading-8">
            JSON, regex, encoders, PDFs, spreadsheets, images, audio, video and a full API client.
            It runs in your browser with nothing to install and no account. When you want it on your own machine,
            there is a desktop app and an extension for VS Code, Cursor and Windsurf.
          </p>
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a href={SITE.appUrl} className="btn-primary w-full px-6 py-3 text-base sm:w-auto">Open the app, no signup<ArrowRight size={17} /></a>
            <a href="#download" className="btn-ghost w-full px-6 py-3 text-base sm:w-auto"><Download size={17} />Download</a>
          </div>
          <p className="mt-4 text-xs text-fg-subtle">Free. {TOOLS.browser} of {TOOLS.total} tools run entirely in your browser, and your files never leave your device.</p>
        </div>
        <div className="mx-auto mt-14 max-w-5xl"><AppMock /></div>
      </Container>
    </section>
  );
}

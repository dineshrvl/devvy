import { useState } from 'react';
import { AlertTriangle, Bot, Building2, Check, CheckCircle2, FolderTree, KeyRound, Library, PackageCheck, Palette, RotateCcw, Server, ShieldCheck, Sparkles, Undo2 } from 'lucide-react';
import { ENTERPRISE } from '../config';
import { PageSection, SectionHead, Window, cn } from './ui';
import { ContactForm } from './Contact';

/** `soon`: still being built. Only what works today goes without it. */
const PILLARS: { icon: typeof Sparkles; title: string; body: string; soon?: boolean }[] = [
  { icon: Library, title: 'Your company’s catalogue', body: 'Your tools, signed and served from your own server. Tool repositories publish to it, and every subscribed app installs new tools and updates by itself.' },
  { icon: PackageCheck, title: 'Custom tools, shipped privately', body: 'We build a tool for your workflow. It arrives as a signed private pack that only your people receive.' },
  { icon: Server, title: 'Your own server', body: 'Tools that need a runtime or an internal system can run on a server you host, so nothing extra goes on each laptop.' },
  { icon: KeyRound, title: 'Company sign-in and audit log', body: 'Sign in with your identity provider, tools by role, and a record of who ran what and when. It keeps no inputs or results.' },
  { icon: Sparkles, title: 'AI that builds and works', body: 'Describe a tool and AI writes it. Add AI steps to workflows. With your own AI key or a model on your own machines.' },
  { icon: Palette, title: 'Your own brand', body: 'Your name, logo and colours in the app, on your own domain, and in your own installers.' },
  { icon: ShieldCheck, title: 'Review and approval', body: 'A reviewer approves a tool before colleagues see it, with checks for duplicates, owners and expiry dates.', soon: true },
  { icon: FolderTree, title: 'Shared workspaces', body: 'Collections, variables and workflows shared with a team instead of copied between machines.', soon: true },
  { icon: Bot, title: 'AI tool policies', body: 'One shared MCP server for your approved tools, with rules on who and what may call them.', soon: true },
];

/** The licence, in the four things people ask about it (LICENSE-COMMERCIAL.md, docs/plans.md). */
const LICENCE: [string, string][] = [
  ['Perpetual', 'You keep using the version you have for as long as you like. It does not stop when a date passes.'],
  ['Not per user', 'One licence covers the company. The price goes by company size, so nobody counts seats.'],
  ['12 months of updates included', 'Updates and support for the first 12 months come with the licence. Renewing them after that is your choice.'],
  ['Offline first', 'Activation needs the internet once. After that the app and its tools work without it.'],
];

type Review = 'pending' | 'approved' | 'changes';

const CHECKS = [
  { ok: false, label: 'Duplicates', detail: 'Similar to “Mask PII” (87%)' },
  { ok: true, label: 'Permissions', detail: 'None: no network, no file access' },
  { ok: true, label: 'Libraries', detail: 'Approved: re2 1.1.0 (pinned), MIT, no known vulnerabilities' },
  { ok: true, label: 'Tests', detail: '4 / 4 passed' },
];

/** A tool review card from the (planned) org tool library. Approve / Request changes switch its state. */
function ReviewMock() {
  const [state, setState] = useState<Review>('pending');
  return (
    <Window title="Review — Mask customer IDs" interactive
      bar={<span className={cn('rounded px-1.5 py-0.5 font-mono text-[10px]', state === 'approved' ? 'bg-ok/15 text-ok' : state === 'changes' ? 'bg-warn/15 text-warn' : 'bg-info/15 text-info')}>
        {state === 'approved' ? 'approved' : state === 'changes' ? 'changes requested' : 'in review'}
      </span>}>
      <div className="p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent"><Sparkles size={17} /></span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-fg">Mask customer IDs</div>
            <div className="mt-0.5 text-2xs leading-4 text-fg-subtle">Submitted by Priya (Support) · written with AI · v1.0.0 · owner: Support · expires in 12 months</div>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-line bg-canvas">
          <div className="border-b border-line px-3 py-1.5 font-mono text-[10px] text-fg-subtle">{'// automatic checks'}</div>
          <ul className="divide-y divide-line">
            {CHECKS.map((c) => (
              <li key={c.label} className="flex items-start gap-2.5 px-3 py-2 text-xs">
                {c.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-ok" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" />}
                <span className="w-20 shrink-0 font-medium text-fg">{c.label}</span>
                <span className="min-w-0 flex-1 text-fg-muted">{c.detail}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-4 min-h-[76px]" aria-live="polite">
          {state === 'pending' && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={() => setState('approved')} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-accent px-3 text-xs font-semibold text-accent-fg hover:bg-accent/90"><Check size={13} />Approve and publish</button>
              <button type="button" onClick={() => setState('changes')} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-line-strong bg-panel px-3 text-xs font-semibold text-fg hover:bg-hover"><Undo2 size={13} />Request changes</button>
            </div>
          )}
          {state !== 'pending' && (
            <div className={cn('flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs leading-5', state === 'approved' ? 'border-ok/30 bg-ok/10' : 'border-warn/30 bg-warn/10')}>
              {state === 'approved' ? <Building2 size={14} className="mt-0.5 shrink-0 text-ok" /> : <Undo2 size={14} className="mt-0.5 shrink-0 text-warn" />}
              <span className="flex-1 text-fg-muted">
                {state === 'approved'
                  ? <><span className="font-semibold text-fg">Published as v1.0.0.</span> Rolling out to Support first (10%), then everyone. It appears in their sidebar as “from Acme”.</>
                  : <><span className="font-semibold text-fg">Sent back to Priya:</span> “Mask PII” already does most of this. Could you add customer IDs to it instead?</>}
              </span>
              <button type="button" onClick={() => setState('pending')} className="flex shrink-0 items-center gap-1 text-2xs text-fg-subtle hover:text-fg"><RotateCcw size={11} />Reset</button>
            </div>
          )}
        </div>
      </div>
    </Window>
  );
}

/** The /enterprise/ page: the pitch, what it includes and a preview of tool review, with the quote form alongside. */
export function Enterprise() {
  return (
    <PageSection>
      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:gap-12">
        <div>
          <span className="chip mb-2 border-accent/40 text-accent"><span className="h-1.5 w-1.5 rounded-full bg-accent" />Enterprise · early access</span>
          <SectionHead eyebrow="Enterprise" title="One governed home for your company’s tools" className="max-w-none">
            Replace the online tools and scattered scripts your teams depend on with one catalogue you own, on your own computers and server, and ready for AI.
            We set it up with each early-access company. What is still being built is marked below.
          </SectionHead>

          <h2 className="mt-10 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">What it includes</h2>
          <ul className="mt-4 grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
            {PILLARS.map((p) => (
              <li key={p.title} className="flex gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><p.icon size={15} /></span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold leading-5 text-fg">{p.title}{p.soon && <span className="ml-2 rounded-full bg-hover px-2 py-0.5 text-2xs font-semibold text-fg-subtle">Being built</span>}</div>
                  <p className="mt-1 text-[13px] leading-5 text-fg-muted">{p.body}</p>
                </div>
              </li>
            ))}
          </ul>

          <h2 id="licence" className="mt-12 scroll-mt-20 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">How it is licensed</h2>
          <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {LICENCE.map(([t, b]) => (
              <div key={t} className="rounded-xl border border-line bg-panel/60 p-4">
                <dt className="text-sm font-semibold text-fg">{t}</dt>
                <dd className="mt-1 text-[13px] leading-5 text-fg-muted">{b}</dd>
              </div>
            ))}
          </dl>

          <h2 className="mt-12 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">Bring your own tools, any stack</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-fg-muted">
            The tools your teams already have, in Python, Java, Go, Node, .NET, as a command or a container, become Devvy tools with one
            devvy-tool.json. They run on each person’s computer after they trust them, with limits and only the secrets they declare.
          </p>
          <ul className="mt-3 max-w-xl space-y-2 text-[13px] leading-5 text-fg-muted">
            {[
              ['Available now', 'The manifest, templates with contract tests, the devvy-tool CLI and a reusable CI workflow; adding tools in the app with a live test panel (free).'],
              ['Your own catalog', 'Run Devvy on your own server from your repository: it is also your signed tool catalog. Tool repositories publish to it from CI, and every subscribed app installs new tools and updates by itself. Part of Enterprise early access.'],
              ['Coming soon', 'Review and approval before a tool reaches colleagues, staged rollout, and onboarded tools in workflows and scheduled runs.'],
            ].map(([t, b]) => (
              <li key={t} className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-accent" /><span><span className="font-medium text-fg">{t}:</span> {b}</span></li>
            ))}
          </ul>

          <h2 className="mt-12 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">Preview: tool review</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-fg-muted">This part is still being built: automatic checks on every tool, and a reviewer who approves it. Try Approve or Request changes.</p>
          <div className="mt-4 max-w-xl">
            <ReviewMock />
            <p className="mt-2 text-center text-2xs text-fg-subtle">A preview of the planned review flow.</p>
          </div>
        </div>

        <div id="talk" className="scroll-mt-20 lg:sticky lg:top-16">
          <div className="mb-3 rounded-xl border border-line bg-panel/60 px-4 py-3">
            <div className="text-sm font-semibold text-fg">A perpetual licence for the company. Not per user.</div>
            <p className="mt-1 text-xs leading-5 text-fg-muted">Tell us your company’s size and the tools and scripts you would like to replace. We reply with a quote or a place in early access.</p>
            {ENTERPRISE.bookingUrl && <a href={ENTERPRISE.bookingUrl} className="mt-2 inline-block text-xs text-accent hover:underline">Or book a call</a>}
          </div>
          <ContactForm topic="enterprise" rows={4} />
        </div>
      </div>
    </PageSection>
  );
}

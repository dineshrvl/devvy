import { useState } from 'react';
import { AlertTriangle, Bot, Building2, Check, CheckCircle2, FolderTree, KeyRound, Library, PackageCheck, Palette, RotateCcw, Server, ShieldCheck, Sparkles, Undo2 } from 'lucide-react';
import { ENTERPRISE } from '../config';
import { PageSection, SectionHead, Window, cn } from './ui';
import { ContactForm } from './Contact';

const PILLARS: { icon: typeof Sparkles; title: string; body: string }[] = [
  { icon: Sparkles, title: 'AI tool authoring, with review', body: 'Anyone can describe a tool and let AI write it. Nothing reaches colleagues until a reviewer approves it.' },
  { icon: ShieldCheck, title: 'Governance against tool sprawl', body: 'Approvals, duplicate detection, approved libraries with pinned versions and licence and vulnerability checks, and an owner and expiry date on every tool.' },
  { icon: Library, title: 'Org tool library', body: 'Publish once and the tool appears in everyone’s sidebar, marked “from Acme”. Versions and staged rollout to a group first.' },
  { icon: PackageCheck, title: 'Custom tools, shipped privately', body: 'We build a tool for your workflow. It arrives as a signed private pack that only your people receive.' },
  { icon: Palette, title: 'White-labelling', body: 'Your name, logo and colours in the app, on your own domain, and in your own desktop installers and VS Code extension.' },
  { icon: FolderTree, title: 'Shared workspaces', body: 'Collections, variables and workflows shared with your team instead of copied between machines.' },
  { icon: Bot, title: 'Company-wide AI tool policies', body: 'Every editor already lets its AI use Devvy on the user’s own computer. Enterprise adds a shared MCP server for your approved tools, with policies on who and what may call them.' },
  { icon: KeyRound, title: 'SSO, SCIM, roles, audit log', body: 'Sign in with your identity provider, provision users automatically, and keep a record of who ran and published what.' },
  { icon: Server, title: 'Self-hosted or hosted', body: 'Run the workspace server yourself or let us host it. Managed desktop installs, central processing, contracted support with an SLA.' },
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
          <SectionHead eyebrow="Enterprise" title="More than a toolkit: your company’s tool platform" className="max-w-none">
            One place for your people to build, review, share and govern their tools, with the approved ones handed to your AI assistants.
            It is on our roadmap and not available yet: we are building it with early-access companies.
          </SectionHead>

          <h2 className="mt-10 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">What it includes</h2>
          <ul className="mt-4 grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
            {PILLARS.map((p) => (
              <li key={p.title} className="flex gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><p.icon size={15} /></span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold leading-5 text-fg">{p.title}</div>
                  <p className="mt-1 text-[13px] leading-5 text-fg-muted">{p.body}</p>
                </div>
              </li>
            ))}
          </ul>

          <h2 className="mt-12 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">Bring your own tools, any stack</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-fg-muted">
            The tools your teams already have, in Python, Java, Go, Node, .NET, as a command or a container, become Devvy tools with one
            devvy-tool.json. They run on each person’s computer after they trust them, with limits and only the secrets they declare.
          </p>
          <ul className="mt-3 max-w-xl space-y-2 text-[13px] leading-5 text-fg-muted">
            {[
              ['Available now', 'The manifest, templates with contract tests, the devvy-tool CLI and a reusable CI workflow (open source); adding tools in the app with a live test panel (free).'],
              ['Your own catalog', 'Run Devvy on your own server from your repository: it is also your signed tool catalog. Tool repositories publish to it from CI, and every subscribed app installs new tools and updates by itself. Part of Enterprise early access.'],
              ['Coming soon', 'Review and approval before a tool reaches colleagues, staged rollout, and onboarded tools in workflows and scheduled runs.'],
            ].map(([t, b]) => (
              <li key={t} className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-accent" /><span><span className="font-medium text-fg">{t}:</span> {b}</span></li>
            ))}
          </ul>

          <h2 className="mt-12 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">Preview: tool review</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-fg-muted">Every tool gets automatic checks, and nothing reaches colleagues until a reviewer approves it. Try Approve or Request changes.</p>
          <div className="mt-4 max-w-xl">
            <ReviewMock />
            <p className="mt-2 text-center text-2xs text-fg-subtle">A preview of the planned review flow.</p>
          </div>
        </div>

        <div id="talk" className="scroll-mt-20 lg:sticky lg:top-16">
          <div className="mb-3 rounded-xl border border-line bg-panel/60 px-4 py-3">
            <div className="text-sm font-semibold text-fg">No per-seat licences. One yearly quote by company size.</div>
            <p className="mt-1 text-xs leading-5 text-fg-muted">Priced by company size band (up to 50, 51–250, 251–1,000, 1,000+ people), not per user, so adding people costs nothing extra. Tell us your size and how your teams use tools, and we will send a quote or add you to early access.</p>
            {ENTERPRISE.bookingUrl && <a href={ENTERPRISE.bookingUrl} className="mt-2 inline-block text-xs text-accent hover:underline">Or book a call</a>}
          </div>
          <ContactForm topic="enterprise" rows={4} />
        </div>
      </div>
    </PageSection>
  );
}

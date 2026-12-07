import { useState } from 'react';
import { AlertTriangle, Bot, Building2, Check, CheckCircle2, FolderTree, KeyRound, Library, PackageCheck, Palette, RotateCcw, Server, ShieldCheck, Sparkles, Undo2 } from 'lucide-react';
import { ENTERPRISE } from '../config';
import { PageSection, SectionHead, Window, cn } from './ui';
import { ContactForm } from './Contact';

const PILLARS = [
  { icon: Sparkles, title: 'AI tool authoring, with review', body: 'Anyone can describe a tool and let AI write it. Nothing reaches colleagues until a reviewer approves it.', short: 'AI writes the tool; a reviewer approves it before anyone gets it.' },
  { icon: ShieldCheck, title: 'Governance against tool sprawl', body: 'Approvals, duplicate detection, approved libraries with pinned versions and licence and vulnerability checks, and an owner and expiry date on every tool.', short: 'Approvals, duplicate checks, approved libraries, owners and expiry.' },
  { icon: Library, title: 'Org tool library', body: 'Publish once and the tool appears in everyone’s sidebar, marked “from Acme”. Versions and staged rollout to a group first.', short: 'Publish once and it is in everyone’s sidebar. Staged rollout.' },
  { icon: PackageCheck, title: 'Custom tools, shipped privately', body: 'We build a tool for your workflow. It arrives as a signed private pack that only your people receive.', short: 'We build it; a signed private pack only your people receive.' },
  { icon: Palette, title: 'White-labelling', body: 'Your name, logo and colours in the app, on your own domain, and in your own desktop installers and VS Code extension.', short: 'Your name, logo and colours, your domain and installers.' },
  { icon: FolderTree, title: 'Shared workspaces', body: 'Collections, variables and workflows shared with your team instead of copied between machines.', short: 'Collections, variables and workflows shared with your team.' },
  { icon: Bot, title: 'MCP for Claude and other assistants', body: 'Your approved tools, available to AI assistants through an MCP server, with policies on who and what may call them.', short: 'Your approved tools for AI assistants, with policies.' },
  { icon: KeyRound, title: 'SSO, SCIM, roles, audit log', body: 'Sign in with your identity provider, provision users automatically, and keep a record of who ran and published what.', short: 'Your identity provider, auto-provisioning, a record of who did what.' },
  { icon: Server, title: 'Self-hosted or hosted', body: 'Run the workspace server yourself or let us host it. Managed desktop installs, central processing, contracted support with an SLA.', short: 'Run it yourself or let us host it. Support with an SLA.' },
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

export function Enterprise() {
  const [view, setView] = useState<'pillars' | 'review'>('pillars');
  return (
    <PageSection>
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)] lg:gap-10">
        <div>
          <span className="chip mb-2 border-accent/40 text-accent"><span className="h-1.5 w-1.5 rounded-full bg-accent" />Enterprise · early access</span>
          <SectionHead eyebrow="Enterprise" title="More than a toolkit: your company’s tool platform" className="max-w-none">
            One place for your people to build, review, share and govern their tools, with the approved ones handed to your AI assistants.
            It is on our roadmap and not available yet: we are building it with early-access companies.
          </SectionHead>
          <div className="mt-5 flex w-fit rounded-md border border-line bg-canvas p-0.5 text-xs font-medium" role="tablist" aria-label="Enterprise">
            {([['pillars', 'What it includes'], ['review', 'Preview: tool review']] as const).map(([v, l]) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={cn('rounded px-2.5 py-1', view === v ? 'bg-raised text-fg' : 'text-fg-muted hover:text-fg')}>{l}</button>
            ))}
          </div>
          {view === 'pillars' ? (
            <ul className="mt-4 grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
              {PILLARS.map((p) => (
                <li key={p.title} className="flex gap-2.5" title={p.body}>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><p.icon size={14} /></span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold leading-5 text-fg">{p.title}</div>
                    <p className="mt-0.5 text-xs leading-[18px] text-fg-muted">{p.short}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-4 max-w-xl">
              <ReviewMock />
              <p className="mt-2 text-center text-2xs text-fg-subtle">A preview of the planned review flow. Try Approve or Request changes.</p>
            </div>
          )}
        </div>

        <div>
          <div className="mb-3 rounded-xl border border-line bg-panel/60 px-4 py-3">
            <div className="text-sm font-semibold text-fg">No per-seat licences. One yearly quote by company size.</div>
            <p className="mt-1 text-xs leading-5 text-fg-muted">Priced by company size band (up to 50, 51–250, 251–1,000, 1,000+ people), not per user, so adding people costs nothing extra. Tell us your size and how your teams use tools, and we will send a quote or add you to early access.</p>
            {ENTERPRISE.bookingUrl && <a href={ENTERPRISE.bookingUrl} className="mt-2 inline-block text-xs text-accent hover:underline">Or book a call</a>}
          </div>
          <ContactForm topic="enterprise" rows={3} />
        </div>
      </div>
    </PageSection>
  );
}

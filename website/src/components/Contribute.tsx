import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowRight, Blocks, Bug, Building2, Check, Code2, Heart, Languages, Lightbulb, Megaphone, MessageCircle } from 'lucide-react';
import { COFFEE_PERKS, CONTRIBUTE, ENTERPRISE_CONTACT, ENTERPRISE_FEATURES, FREE_FEATURES, LICENSING, SITE, SPONSOR, SUPPORTERS, THIRD_PARTY } from '../config';
import { Band, GithubMark, SectionHead, cn } from './ui';
import { FaqList, type FaqItem } from './Faq';

/** Next to what is free: "Request a tool" is part of what free means. */
export function RequestBlock({ className, track = 'request-contribute' }: { className?: string; track?: string }) {
  return (
    <div className={cn('flex flex-col rounded-2xl border border-dashed border-accent/60 bg-accent/[0.05] px-5 pb-5 pt-4', className)}>
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent"><Lightbulb size={18} /></div>
      <div className="mt-3 text-base font-semibold text-fg">Need a tool we don’t have?</div>
      <p className="mt-1.5 flex-1 text-[13px] leading-5 text-fg-muted">Ask, and we build it free. Every request goes into one queue and the public roadmap, where people vote on what comes next. When it ships, it is in the app for everyone.</p>
      <a href="/request/" data-track={track} className="btn-primary mt-4">Request a tool<ArrowRight size={14} /></a>
    </div>
  );
}

/** Devvy is free because of sponsors: a one-line strip that leads to the Sponsor section. */
export function SponsorStrip({ className }: { className?: string }) {
  return (
    <div className={cn('mx-auto flex max-w-6xl flex-col items-center gap-3 rounded-2xl border border-danger/30 bg-danger/[0.06] px-5 py-4 text-center sm:flex-row sm:text-left', className)}>
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger"><Heart size={18} /></div>
      <p className="flex-1 text-sm leading-6 text-fg-muted"><span className="font-semibold text-fg">Devvy is free because of sponsors.</span> No ads, no tracking, no paywall. If it saves you time, a one-time sponsorship keeps it that way.</p>
      <a href="/contribute/#sponsor" data-track="sponsor-strip" className="btn-primary shrink-0"><Heart size={14} />Sponsor Devvy</a>
    </div>
  );
}

/** The home page's "Always free" card: what everyone gets. No price, because there is nothing to pay. */
function FreeCard() {
  return (
    <div className="relative flex flex-col rounded-2xl border border-accent bg-panel px-5 pb-5 pt-4 shadow-[0_0_0_1px_rgb(var(--accent))]">
      <span className="absolute -top-3 left-5 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-2xs font-semibold text-accent-fg"><Heart size={10} />Always free</span>
      <div className="font-mono text-sm font-semibold text-fg">Everything, for everyone</div>
      <p className="mt-2 text-[13px] leading-5 text-fg-muted">Every tool, automation, the tool builder and the MCP server. No sign-up, no time limit, no usage cap.</p>
      <ul className="mt-3 flex-1 space-y-1.5 border-t border-line pt-3">
        {FREE_FEATURES.map((f) => (
          <li key={f} className="flex gap-2 text-[13px] leading-5 text-fg-muted"><Check size={14} className="mt-0.5 shrink-0 text-accent" /><span>{f}</span></li>
        ))}
      </ul>
      <a href={SITE.appUrl} className="btn-primary mt-4">Open the app</a>
    </div>
  );
}

function EnterpriseCard() {
  return (
    <div className="flex flex-col rounded-2xl border border-line bg-panel px-5 pb-5 pt-4">
      <div className="font-mono text-sm font-semibold text-fg">Enterprise, on request</div>
      <p className="mt-2 text-[13px] leading-5 text-fg-muted">For companies that want AI features, custom tools and central control. No public price: talk to us.</p>
      <ul className="mt-3 flex-1 space-y-1.5 border-t border-line pt-3">
        {ENTERPRISE_FEATURES.map((f) => (
          <li key={f} className="flex gap-2 text-[13px] leading-5 text-fg-muted"><Check size={14} className="mt-0.5 shrink-0 text-accent" /><span>{f}</span></li>
        ))}
      </ul>
      <a href={ENTERPRISE_CONTACT} data-topic="enterprise" className="btn-ghost mt-4">Talk to us</a>
    </div>
  );
}

/** On the home page: free for everyone, "Request a tool" next to it, Enterprise on request, and the sponsor strip below. */
export function FreeGrid({ className }: { className?: string }) {
  return (
    <div className={className}>
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-3 md:gap-4">
        <FreeCard />
        <RequestBlock track="request-home" />
        <EnterpriseCard />
      </div>
      <SponsorStrip className="mt-6" />
    </div>
  );
}

/** Supporters wall: names of sponsors. Empty until the first one. */
export function SupportersWall() {
  return (
    <div id="supporters" className="flex scroll-mt-16 flex-col rounded-xl border border-line bg-canvas p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="font-mono text-2xs font-semibold text-fg-subtle">{'// supporters wall'}</div>
        <span className="chip">{SUPPORTERS.length} {SUPPORTERS.length === 1 ? 'supporter' : 'supporters'}</span>
      </div>
      {SUPPORTERS.length ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {SUPPORTERS.map((n) => <li key={n} className="chip text-fg"><Heart size={10} className="text-danger" />{n}</li>)}
        </ul>
      ) : (
        <div className="mt-3 flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-5 text-center">
          <Heart size={18} className="text-danger" />
          <div className="text-sm font-semibold text-fg">Be the first</div>
          <p className="text-xs leading-5 text-fg-muted">Sponsor Devvy and your name goes here and in the app’s About page.</p>
        </div>
      )}
    </div>
  );
}

/** Razorpay's Payment Button. React does not run <script> tags it renders, so the script is added
 * to the form after mount, exactly as Razorpay's embed snippet would. */
export function RazorpayButton({ id, track = 'sponsor' }: { id: string; track?: string }) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const f = form.current;
    if (!f || f.querySelector('script')) return;
    const s = document.createElement('script');
    s.src = THIRD_PARTY.razorpayButton;
    s.async = true;
    s.dataset.payment_button_id = id;
    f.appendChild(s);
  }, [id]);
  return <form ref={form} data-track={track} className="min-h-[44px]" />;
}

/** Sponsor Devvy, on /contribute/ (/sponsor/ and the old #sponsor links land here). One-time; nothing is locked. */
export function Sponsor() {
  return (
    <Band id="sponsor" inner="py-14 sm:py-20">
      <SectionHead as="h2" eyebrow="Sponsor" title="Sponsor Devvy ❤️" center>
        Sponsoring keeps Devvy free for everyone, with no ads and no paywall. One-time, any amount,
        no subscription, no account.
      </SectionHead>
      <div className="mx-auto mt-8 grid max-w-5xl grid-cols-1 gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="card flex flex-col gap-4 p-6 sm:flex-row">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger"><Heart size={20} /></div>
          <div className="flex-1">
            <div className="text-base font-semibold text-fg">Every sponsor gets</div>
            <ul className="mt-3 space-y-2">
              {COFFEE_PERKS.map((f) => (
                <li key={f} className="flex gap-2.5 text-sm text-fg-muted"><Heart size={14} className="mt-1 shrink-0 text-danger" /><span>{f}</span></li>
              ))}
            </ul>
            <p className="mt-4 text-xs leading-5 text-fg-subtle">Add your GitHub username when you pay, so we can thank you on the Supporters wall.</p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <RazorpayButton id={SPONSOR.razorpayButtonId} />
              <a href={SPONSOR.githubSponsors} className="btn-ghost"><GithubMark size={15} />GitHub Sponsors</a>
            </div>
          </div>
        </div>
        <SupportersWall />
      </div>
      <p className="mx-auto mt-5 max-w-5xl text-center text-xs leading-5 text-fg-muted">
        Sponsoring unlocks nothing, because nothing is locked: every tool and feature is free for everyone.
        {' '}Need a tool? <a href="/request/" className="text-accent hover:underline">Request it: we build it free</a>.
      </p>
    </Band>
  );
}

interface Way { id: string; icon: typeof Bug; title: string; body: ReactNode; links: { label: string; href: string; primary?: boolean }[] }

const A = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} className="text-accent hover:underline">{children}</a>;

/** The ways to help, after "Request a tool" (which has its own block). */
const WAYS: Way[] = [
  {
    id: 'report', icon: Bug, title: 'Report a bug or suggest an improvement',
    body: <>Something broken, slow or confusing? Open an issue on GitHub. In the app, use <b className="font-medium text-fg">Help &gt; Report a problem</b> or the <b className="font-medium text-fg">Report an issue</b> link at the bottom of every tool; in VS Code, run <b className="font-medium text-fg">Devvy: Report a Bug on GitHub</b>. Your versions are filled in for you.</>,
    links: [{ label: 'Open an issue', href: CONTRIBUTE.newIssue, primary: true }, { label: 'Ideas board', href: CONTRIBUTE.ideas }],
  },
  {
    id: 'code', icon: Code2, title: 'Contribute code',
    body: <>Devvy is open source under the <A href={LICENSING.agpl}>AGPL v3</A>. Read <A href={CONTRIBUTE.contributing}>CONTRIBUTING.md</A>, pick a good first issue, and open a pull request from your fork. New tools follow the <A href={CONTRIBUTE.toolGuide}>tool guide</A>. Each pull request needs the one-line <A href={LICENSING.cla}>CLA</A> sign-off.</>,
    links: [{ label: 'Good first issues', href: CONTRIBUTE.goodFirstIssues, primary: true }, { label: 'Source on GitHub', href: SITE.github }],
  },
  {
    id: 'build', icon: Blocks, title: 'Build and share tools',
    body: <>Make your own tools in the Tool Builder: a script, a tool backed by your own HTTP service, or a whole web app. Export them as a file to share with others, or publish a signed tool pack. Tools in any language can be onboarded with a <code className="font-mono text-[12px]">devvy-tool.json</code>.</>,
    links: [{ label: 'Custom tools guide', href: CONTRIBUTE.customTools, primary: true }, { label: 'Tool packs', href: CONTRIBUTE.toolPacks }, { label: 'Onboard a tool', href: CONTRIBUTE.onboardTool }],
  },
  {
    id: 'docs', icon: Languages, title: 'Improve docs and translations',
    body: <>Fix a typo, a missing step or a confusing example in the user guides or the tool docs: they are Markdown on GitHub, so you can edit them in the browser. Want Devvy in your language? Open an issue and say which one you can help with.</>,
    links: [{ label: 'User guides', href: CONTRIBUTE.guides, primary: true }, { label: 'Tool docs', href: CONTRIBUTE.toolDocs }],
  },
  {
    id: 'spread', icon: Megaphone, title: 'Spread the word',
    body: <>A star on GitHub, a rating for the VS Code extension or a post about a tool that saved you time helps more people find Devvy. It costs nothing and it matters.</>,
    links: [{ label: 'Star on GitHub', href: SITE.github, primary: true }, { label: 'Rate the extension', href: CONTRIBUTE.rate }, { label: 'Share on X', href: CONTRIBUTE.shareX }, { label: 'Share on LinkedIn', href: CONTRIBUTE.shareLinkedIn }],
  },
];

function WayCard({ w }: { w: Way }) {
  const Icon = w.icon;
  return (
    <li id={w.id} className="card flex scroll-mt-20 flex-col p-5">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><Icon size={18} /></div>
      <h3 className="mt-3 text-base font-semibold text-fg">{w.title}</h3>
      <p className="mt-1.5 flex-1 text-[13px] leading-5 text-fg-muted">{w.body}</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {w.links.map((l) => l.primary
          ? <a key={l.label} href={l.href} data-track={`contribute-${w.id}`} className="btn-ghost">{l.label}<ArrowRight size={14} /></a>
          : <a key={l.label} href={l.href} className="text-sm text-accent hover:underline">{l.label}</a>)}
      </div>
    </li>
  );
}

const CONTRIBUTE_FAQ: FaqItem[] = [
  { q: 'Is Devvy really free?', a: 'Yes. Every tool, including the heavy ones, batch and automation, the tool builder, sync and the MCP server, for everyone, with no sign-up, no time limit and no usage cap. It is open source under the GNU AGPL v3, and use at work is fine. There are no Pro locks and no upgrade prompts.' },
  { q: 'What is paid, then?', a: 'Only Enterprise, on request, for companies: AI tool authoring, AI steps in workflows, custom tools built for your company and shipped privately, workspaces, SSO and audit. It has no public price; talk to us. Nothing that is free today moves to Enterprise.' },
  { q: 'How is sponsorship money used?', a: 'It keeps Devvy free: it pays for running the website, the web app and the update servers, and for the time it takes to build and fix the tools people ask for. Sponsoring is one-time, any amount, and unlocks nothing, because nothing is locked. Sponsors get a Supporter badge and a mention in the release notes.' },
  { q: 'Can I get a tool built?', a: 'Yes. Request it on the Request a tool page, or from the app, VS Code or JetBrains, and we build it free. Every request goes into one queue and the public roadmap, where everyone can vote. A company that needs a private tool can ask about Enterprise.' },
];

/** The /contribute/ page: Devvy is free and open source; the ways to help, sponsoring, Enterprise for companies and a few questions. */
export function Contribute() {
  return (
    <>
      <Band ruled={false} inner="pb-12 pt-12 sm:pb-14 sm:pt-16">
        <SectionHead eyebrow="Contribute" title="Devvy is free and open source. Help make it better." center className="max-w-4xl">
          Every tool, automation, the tool builder and the MCP server are free for everyone, with no sign-up.
          Ask for the tool you need, report what is broken, send code, or sponsor the project.
        </SectionHead>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 font-semibold text-accent-fg"><Heart size={11} />Always free</span>
          <span className="chip"><GithubMark size={11} />Open source, AGPL v3</span>
          <span className="chip">No sign-up, no paywall</span>
        </div>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <a href="#ways" className="btn-primary px-5">Ways to contribute<ArrowRight size={15} /></a>
          <a href="#sponsor" className="btn-ghost px-5"><Heart size={15} className="text-danger" />Sponsor Devvy</a>
        </div>
      </Band>

      <Band id="ways" inner="py-14 sm:py-16">
        <SectionHead as="h2" eyebrow="Ways to contribute" title="Pick what suits you" center>
          Every one of these helps, and none needs an account with us.
        </SectionHead>
        <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <li id="request" className="flex scroll-mt-20"><RequestBlock className="w-full" /></li>
          {WAYS.map((w) => <WayCard key={w.id} w={w} />)}
        </ul>
      </Band>

      <Sponsor />

      <Band id="companies" inner="py-12 sm:py-14">
        <div className="card mx-auto flex max-w-5xl flex-col gap-5 p-6 md:flex-row md:items-center">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><Building2 size={20} /></div>
          <div className="flex-1">
            <h2 className="text-base font-semibold text-fg">For companies: Enterprise, on request</h2>
            <p className="mt-1.5 text-sm leading-6 text-fg-muted">
              AI tool authoring, AI steps in workflows, custom tools built for you, private tool distribution to your people, SSO and audit.
              No public price: tell us what you need.
            </p>
          </div>
          <a href={ENTERPRISE_CONTACT} data-topic="enterprise" className="btn-primary shrink-0">Talk to us<ArrowRight size={14} /></a>
        </div>
      </Band>

      <Band id="contribute-faq" inner="py-14 sm:py-16">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
          <div>
            <SectionHead as="h2" eyebrow="FAQ" title="Questions">
              Free, sponsoring, Enterprise and tool requests.
            </SectionHead>
            <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-sm lg:flex-col">
              <a href="/faq/" className="text-accent hover:underline">All questions</a>
              <a href="/contact/" className="text-accent hover:underline">Ask us something else</a>
              <a href={SITE.discord} className="inline-flex items-center gap-1 text-accent hover:underline"><MessageCircle size={13} />Join the Discord</a>
            </div>
          </div>
          <FaqList items={CONTRIBUTE_FAQ} idPrefix="contribute-faq" />
        </div>
      </Band>
    </>
  );
}

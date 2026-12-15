import { useEffect, useRef } from 'react';
import { ArrowRight, Check, HardDrive, Heart, HelpCircle, Lightbulb, Minus, Share2, Table2 } from 'lucide-react';
import { COFFEE_PERKS, COMPARISON, ENTERPRISE_CONTACT, LICENSING, PRICING, SITE, SPONSOR, SUPPORTERS, THIRD_PARTY, isPlaceholderPrice, type Plan } from '../config';
import { Band, GithubMark, SectionHead, cn } from './ui';
import { FaqList, PRICING_FAQ } from './Faq';
import { TeamsWaitlist } from './TeamsWaitlist';

function Price({ price, cadence }: { price: string; cadence: string }) {
  const tbd = isPlaceholderPrice(price);
  return (
    <>
      <div className="mt-3 flex flex-wrap items-baseline gap-2">
        <span className="text-[32px] font-semibold leading-none tracking-tight text-fg">{price}</span>
        {tbd && <span className="chip">set at launch</span>}
      </div>
      <div className="mt-1.5 text-xs font-medium text-fg-muted">{cadence}</div>
    </>
  );
}

export function PlanCard({ p }: { p: Plan }) {
  return (
    <div className={cn('relative flex flex-col rounded-2xl border bg-panel px-5 pb-5 pt-4', p.highlight ? 'border-accent shadow-[0_0_0_1px_rgb(var(--accent))]' : 'border-line')}>
      {p.id === 'free' && <span className="absolute -top-3 left-5 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-2xs font-semibold text-accent-fg"><Heart size={10} />Always free</span>}
      <div className="font-mono text-sm font-semibold text-fg">{p.name}</div>
      <Price price={p.price} cadence={p.cadence} />
      <p className="mt-3 text-[13px] leading-5 text-fg-muted">{p.blurb}</p>
      <ul className="mt-3 flex-1 space-y-1.5 border-t border-line pt-3">
        {p.features.map((f) => (
          <li key={f} className="flex gap-2 text-[13px] leading-5 text-fg-muted">
            <Check size={14} className="mt-0.5 shrink-0 text-accent" />
            <span>{f}</span>
          </li>
        ))}
      </ul>
      <a href={p.cta.href} data-topic={p.id === 'enterprise' ? 'enterprise' : undefined} className={cn('mt-4', p.highlight ? 'btn-primary' : 'btn-ghost')}>{p.cta.label}</a>
    </div>
  );
}

/** Next to the free column: "Request a tool" is part of what free means. */
export function RequestBlock({ className }: { className?: string }) {
  return (
    <div className={cn('flex flex-col rounded-2xl border border-dashed border-accent/60 bg-accent/[0.05] px-5 pb-5 pt-4', className)}>
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent"><Lightbulb size={18} /></div>
      <div className="mt-3 text-base font-semibold text-fg">Need a tool we don’t have?</div>
      <p className="mt-1.5 flex-1 text-[13px] leading-5 text-fg-muted">Ask, and we build it free. Every request goes into one queue and the public roadmap, where people vote on what comes next. When it ships, it is in the app for everyone.</p>
      <a href="/request/" data-track="request-pricing" className="btn-primary mt-4">Request a tool<ArrowRight size={14} /></a>
    </div>
  );
}

/** Directly below the plans: Devvy is free because of sponsors. */
export function SponsorStrip({ className }: { className?: string }) {
  return (
    <div className={cn('mx-auto flex max-w-6xl flex-col items-center gap-3 rounded-2xl border border-danger/30 bg-danger/[0.06] px-5 py-4 text-center sm:flex-row sm:text-left', className)}>
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger"><Heart size={18} /></div>
      <p className="flex-1 text-sm leading-6 text-fg-muted"><span className="font-semibold text-fg">Devvy is free because of sponsors.</span> No ads, no tracking, no paywall. If it saves you time, a one-time sponsorship keeps it that way.</p>
      <a href="/pricing/#sponsor" data-track="sponsor-strip" className="btn-primary shrink-0"><Heart size={14} />Sponsor Devvy</a>
    </div>
  );
}

function Mark({ v }: { v: boolean | string }) {
  if (v === true) return <Check size={15} className="mx-auto text-accent" aria-label="Included" />;
  if (v === false) return <Minus size={14} className="mx-auto text-fg-subtle/50" aria-label="Not included" />;
  return <span className="text-2xs leading-4 text-fg-muted">{v}</span>;
}

function Comparison() {
  const heads = PRICING.plans.map((p) => p.name);
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel">
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-left text-xs">
          <caption className="sr-only">What each plan includes</caption>
          <thead>
            <tr className="border-b border-line bg-canvas">
              <th scope="col" className="px-4 py-3 font-mono text-2xs font-medium text-fg-subtle">{'// compare plans'}</th>
              {heads.map((h, i) => (
                <th key={h} scope="col" className={cn('w-[24%] px-3 py-3 text-center font-mono text-xs font-semibold', i === 0 ? 'text-accent' : 'text-fg')}>{h}</th>
              ))}
            </tr>
          </thead>
          {COMPARISON.map((g) => (
            <tbody key={g.group}>
              <tr className="border-b border-line">
                <th colSpan={3} scope="colgroup" className="bg-raised/60 px-4 py-1.5 font-mono text-2xs font-semibold uppercase tracking-wider text-fg-subtle">{g.group}</th>
              </tr>
              {g.rows.map((r) => (
                <tr key={r.label} className="border-b border-line last:border-0 hover:bg-hover/40">
                  <th scope="row" className="px-4 py-2.5 font-normal leading-5 text-fg-muted">{r.label}</th>
                  {r.v.map((v, i) => <td key={i} className={cn('px-3 py-2.5 text-center', i === 0 && 'bg-accent/[0.04]')}><Mark v={v} /></td>)}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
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

/** The two plan cards, with "Request a tool" next to the free column, and the sponsor strip right below (the home page shows them too). */
export function PlanGrid({ className }: { className?: string }) {
  const [free, enterprise] = PRICING.plans;
  return (
    <div className={className}>
      <div id="plans" className="mx-auto grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-3 md:gap-4">
        <PlanCard p={free} />
        <RequestBlock />
        <PlanCard p={enterprise} />
      </div>
      <SponsorStrip className="mt-6" />
    </div>
  );
}

/** The /pricing/ page: plans, the full comparison, pricing questions and, at the end, sponsoring. */
export function Pricing() {
  return (
    <>
      <Band ruled={false} inner="pb-12 pt-12 sm:pb-14 sm:pt-16">
        <SectionHead eyebrow="Pricing" title="Always free. Enterprise for companies." center className="max-w-4xl">
          Every tool, automation, the tool builder and the MCP server are free, with unlimited use and no sign-up. Need a tool we don’t have? Ask, and we build it free. Enterprise adds AI features and company features.
        </SectionHead>

        <PlanGrid className="mt-10" />
        <div className="mx-auto mt-6 flex max-w-6xl justify-center"><TeamsWaitlist where="pricing" /></div>

        <div className="mx-auto mt-6 flex max-w-6xl flex-col items-center justify-between gap-3 text-xs text-fg-muted lg:flex-row">
          <span className="flex items-center gap-2 text-center lg:text-left">
            <HardDrive size={14} className="shrink-0 text-accent" />
            <span><span className="font-semibold text-fg">Your data stays yours, always.</span> Nothing you work on is kept on our servers.</span>
          </span>
          <span className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <a href="#compare" className="inline-flex items-center gap-1 hover:text-fg"><Table2 size={13} />Compare plans</a>
            <a href="/features/#share" className="inline-flex items-center gap-1 hover:text-fg"><Share2 size={13} />Share and publish (coming soon)</a>
            <a href="#pricing-faq" className="inline-flex items-center gap-1 hover:text-fg"><HelpCircle size={13} />Pricing FAQ</a>
            <a href="#sponsor" className="inline-flex items-center gap-1 hover:text-fg"><Heart size={13} className="text-danger" />Or sponsor Devvy</a>
            <a href={LICENSING.agpl} className="inline-flex items-center gap-1 hover:text-fg"><GithubMark size={13} />AGPL v3, open source</a>
          </span>
        </div>
      </Band>

      <Band id="compare" inner="py-14 sm:py-16">
        <div className="mx-auto max-w-6xl">
          <SectionHead as="h2" eyebrow="Compare" title="Compare the plans in detail" center>
            Everything in Free stays free. Enterprise adds AI and company features; nothing is taken away.
          </SectionHead>
          <div className="mt-8"><Comparison /></div>
          <p className="mt-4 text-center text-xs leading-5 text-fg-muted">
            Devvy is free software under the <a className="text-accent hover:underline" href={LICENSING.agpl}>GNU AGPL v3</a>, on <a className="text-accent hover:underline" href={SITE.github}>GitHub</a>.
            Enterprise features are under a separate <a className="text-accent hover:underline" href={LICENSING.commercial}>commercial licence</a>.
            {' '}<a href={ENTERPRISE_CONTACT} className="inline-flex items-center gap-0.5 text-accent hover:underline">Talk to us about Enterprise<ArrowRight size={11} /></a>
          </p>
        </div>
      </Band>

      <Band id="pricing-faq" inner="py-14 sm:py-16">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
          <div>
            <SectionHead as="h2" eyebrow="Pricing FAQ" title="Questions about plans">
              Free, sponsoring and Enterprise.
            </SectionHead>
            <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-sm lg:flex-col">
              <a href="/faq/" className="text-accent hover:underline">All questions</a>
              <a href={ENTERPRISE_CONTACT} className="text-accent hover:underline">Talk to us about Enterprise</a>
            </div>
          </div>
          <FaqList items={PRICING_FAQ} idPrefix="pricing-faq" />
        </div>
      </Band>

      <Sponsor />
    </>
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

/** Sponsor Devvy, at the end of /pricing/ (/sponsor/ and the old #sponsor links land here). One-time; everything in Free is already free. */
export function Sponsor() {
  return (
    <Band id="sponsor" inner="py-14 sm:py-20">
      <SectionHead as="h2" eyebrow="Sponsor" title="Sponsor Devvy ❤️" center>
        Devvy is free because of sponsors: always free, with no ads and no paywall. If it saves you time,
        sponsoring keeps it going: one-time, any amount, no subscription, no account.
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

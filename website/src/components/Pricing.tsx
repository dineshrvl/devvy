import { useState } from 'react';
import { useEffect, useRef } from 'react';
import { Check, HardDrive, Heart, Minus } from 'lucide-react';
import { CHECKOUT, COFFEE_PERKS, COMPARISON, LICENSING, PRICING, SITE, SPONSOR, SUPPORTERS, isPlaceholderPrice, type Plan } from '../config';
import { Container, GithubMark, SectionHead, cn } from './ui';

type Billing = 'monthly' | 'once';

function Price({ price, cadence, was, offer }: { price: string; cadence: string; was?: string; offer?: string }) {
  const tbd = isPlaceholderPrice(price);
  return (
    <>
      {offer && <div className="mt-4 inline-flex self-start rounded-full bg-warn/15 px-2 py-0.5 text-2xs font-semibold text-warn">{offer}</div>}
      <div className={cn('flex flex-wrap items-baseline gap-2', offer ? 'mt-2' : 'mt-4')}>
        {was && <s className="text-xl font-medium text-fg-subtle" aria-label={`was ${was}`}>{was}</s>}
        <span className="text-4xl font-semibold tracking-tight text-fg">{price}</span>
        {tbd && <span className="chip">set at launch</span>}
      </div>
      <div className="mt-1 text-xs text-fg-subtle">{cadence}</div>
    </>
  );
}

function PlanCard({ p }: { p: Plan }) {
  // Until monthly checkout is wired, open Pro on the one-time Founder licence, which can be bought now.
  const [billing, setBilling] = useState<Billing>(p.oneTime && !CHECKOUT.proMonthly && CHECKOUT.founderButtonId ? 'once' : 'monthly');
  const once = billing === 'once' && p.oneTime;
  return (
    <div className={cn('relative flex flex-col rounded-2xl border bg-panel p-6', p.highlight ? 'border-accent shadow-[0_0_0_1px_rgb(var(--accent))]' : 'border-line')}>
      {p.highlight && <span className="absolute -top-3 left-6 rounded-full bg-accent px-2.5 py-0.5 text-2xs font-semibold text-accent-fg">For power users</span>}
      {p.id === 'free' && <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2.5 py-0.5 text-2xs font-semibold text-fg"><Heart size={10} className="text-danger" />Built and offered with love</span>}
      <div className="flex items-center justify-between gap-3">
        <div className="font-mono text-sm font-semibold text-fg">{p.name}</div>
        {p.oneTime && CHECKOUT.proMonthly && (
          <div className="flex rounded-md border border-line bg-canvas p-0.5 text-2xs font-medium" role="group" aria-label="Pro billing">
            {([['monthly', 'Monthly'], ['once', 'One-time']] as [Billing, string][]).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={billing === v} onClick={() => setBilling(v)}
                className={cn('rounded px-2 py-0.5', billing === v ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg')}>{l}</button>
            ))}
          </div>
        )}
      </div>
      {once ? <Price price={once.price} was={once.was} offer={once.offer} cadence={once.cadence} /> : <Price price={p.price} cadence={p.cadence} />}
      <p className="mt-4 text-sm leading-6 text-fg-muted">{once ? once.detail : p.blurb}</p>
      <dl className="mt-3 space-y-1.5 rounded-lg border border-line bg-canvas/60 px-3 py-2.5 text-xs leading-5">
        <div><dt className="inline font-medium text-fg">For: </dt><dd className="inline text-fg-muted">{p.audience}</dd></div>
        <div><dt className="inline font-medium text-fg">Licence: </dt><dd className="inline text-fg-muted">{p.licence}</dd></div>
      </dl>
      <ul className="mt-5 flex-1 space-y-2.5">
        {p.features.map((f) => (
          <li key={f} className="flex gap-2.5 text-sm text-fg-muted">
            <Check size={15} className="mt-0.5 shrink-0 text-accent" />
            <span>{f}</span>
          </li>
        ))}
      </ul>
      {p.oneTime && <div className="mt-4 text-2xs leading-5 text-fg-subtle">{CHECKOUT.proMonthly ? '$5 a month, or the Founder licence: pay once, $99 early bird (was $299), a year of updates included, and the version you have keeps working forever.' : 'Pay once: a year of updates included, and the version you have keeps working forever. A $5 monthly plan is coming soon.'}</div>}
      {p.id === 'enterprise' && <div className="mt-4 text-2xs leading-5 text-fg-subtle">Enterprise is in early access. <a href="#enterprise" className="text-accent hover:underline">What it includes</a></div>}
      {once && CHECKOUT.founderButtonId
        ? <div className="mt-6"><RazorpayButton id={CHECKOUT.founderButtonId} track="buy-founder" /></div>
        : <a href={once ? once.href : p.cta.href} data-topic={p.id === 'enterprise' ? 'enterprise' : undefined} className={cn('mt-6', p.highlight ? 'btn-primary' : 'btn-ghost')}>{once ? once.label : p.cta.label}</a>}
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
    <div className="mt-6 overflow-hidden rounded-xl border border-line bg-panel">
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[620px] border-collapse text-left text-xs">
          <caption className="sr-only">What each plan includes</caption>
          <thead>
            <tr className="border-b border-line bg-canvas">
              <th scope="col" className="px-4 py-3 font-mono text-2xs font-medium text-fg-subtle">{'// compare plans'}</th>
              {heads.map((h, i) => (
                <th key={h} scope="col" className={cn('w-[17%] px-3 py-3 text-center font-mono text-xs font-semibold', i === 1 ? 'text-accent' : 'text-fg')}>{h}</th>
              ))}
            </tr>
          </thead>
          {COMPARISON.map((g) => (
            <tbody key={g.group}>
              <tr className="border-b border-line">
                <th colSpan={4} scope="colgroup" className="bg-raised/60 px-4 py-1.5 font-mono text-2xs font-semibold uppercase tracking-wider text-fg-subtle">{g.group}</th>
              </tr>
              {g.rows.map((r) => (
                <tr key={r.label} className="border-b border-line last:border-0 hover:bg-hover/40">
                  <th scope="row" className="px-4 py-2.5 font-normal leading-5 text-fg-muted">{r.label}</th>
                  {r.v.map((v, i) => <td key={i} className={cn('px-3 py-2.5 text-center', i === 1 && 'bg-accent/[0.04]')}><Mark v={v} /></td>)}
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
    <div id="supporters" className="flex flex-col rounded-xl border border-line bg-canvas p-4">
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

export function Pricing() {
  return (
    <section id="pricing" className="border-t border-line py-24">
      <Container>
        <SectionHead eyebrow="Pricing" title="Unlimited and free for life. Pro for power users." center>
          Every tool is free with unlimited use, including the heavy ones, with no account. Pro is for power users: new tools
          first, prioritised support and requests, and automation. Enterprise is for companies that need central control or custom tools.
        </SectionHead>

        <div className="mt-14 grid grid-cols-1 gap-4 md:grid-cols-3">
          {PRICING.plans.map((p) => <PlanCard key={p.id} p={p} />)}
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 text-center text-sm text-fg-muted">
          <HardDrive size={15} className="shrink-0 text-accent" />
          <span><span className="font-semibold text-fg">Everything runs on your machine, in every plan.</span> It needs no Devvy server, and your files are never sent to us.</span>
        </div>

        <Comparison />

        <div className="card mt-4 flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-raised text-fg"><GithubMark size={22} /></div>
          <div className="flex-1">
            <div className="text-sm font-semibold text-fg">Open source</div>
            <p className="mt-1 text-sm leading-6 text-fg-muted">
              Devvy is free software under the <a className="text-accent hover:underline" href={LICENSING.agpl}>GNU AGPL v3</a>, on GitHub.
              Pro and Enterprise features are under a separate <a className="text-accent hover:underline" href={LICENSING.commercial}>commercial licence</a>.
            </p>
          </div>
          <a href={SITE.github} className="btn-ghost shrink-0">View source</a>
        </div>
      </Container>
    </section>
  );
}

/** Razorpay's Payment Button. React does not run <script> tags it renders, so the script is added
 * to the form after mount, exactly as Razorpay's embed snippet would. */
function RazorpayButton({ id, track = 'sponsor' }: { id: string; track?: string }) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const f = form.current;
    if (!f || f.querySelector('script')) return;
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/payment-button.js';
    s.async = true;
    s.dataset.payment_button_id = id;
    f.appendChild(s);
  }, [id]);
  return <form ref={form} data-track={track} className="min-h-[44px]" />;
}

/** Sponsor Devvy: the way to support it. One-time; everything in Free is already free. */
export function Sponsor() {
  return (
    <section id="sponsor" className="border-t border-line py-24">
      <Container>
        <SectionHead eyebrow="Sponsor" title="Sponsor Devvy ❤️" center>
          Devvy is built and offered with love, and Free stays unlimited for life. If it saves you time,
          sponsoring keeps it going: one-time, any amount, no subscription, no account.
        </SectionHead>
        <div className="mx-auto mt-12 grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-[3fr_2fr]">
          <div className="card flex flex-col gap-4 p-6 sm:flex-row">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger"><Heart size={20} /></div>
            <div className="flex-1">
              <div className="text-base font-semibold text-fg">Every sponsor gets</div>
              <ul className="mt-3 space-y-2">
                {COFFEE_PERKS.map((f) => (
                  <li key={f} className="flex gap-2.5 text-sm text-fg-muted"><Heart size={14} className="mt-1 shrink-0 text-danger" /><span>{f}</span></li>
                ))}
              </ul>
              <p className="mt-4 text-xs leading-5 text-fg-subtle">Add your GitHub username and the link to your request or bug report when you pay, so we can find it.</p>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <RazorpayButton id={SPONSOR.razorpayButtonId} />
                <a href={SPONSOR.githubSponsors} className="btn-ghost"><GithubMark size={15} />GitHub Sponsors</a>
              </div>
            </div>
          </div>
          <SupportersWall />
        </div>
      </Container>
    </section>
  );
}

import { Check, Coffee, HardDrive, Heart, Minus } from 'lucide-react';
import { COFFEE_PERKS, COMPARISON, LICENSING, PRICING, SITE, SPONSOR, SUPPORTERS, type Plan } from '../config';
import { Container, GithubMark, SectionHead, cn } from './ui';

function PlanCard({ p }: { p: Plan }) {
  return (
    <div className={cn('relative flex flex-col rounded-2xl border bg-panel p-6', p.highlight ? 'border-accent shadow-[0_0_0_1px_rgb(var(--accent))]' : 'border-line')}>
      {p.highlight && <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-2xs font-semibold text-accent-fg"><Heart size={10} />Built and offered with love</span>}
      <div className="font-mono text-sm font-semibold text-fg">{p.name}</div>
      <div className="mt-4 text-4xl font-semibold tracking-tight text-fg">{p.price}</div>
      <div className="mt-1 text-xs text-fg-subtle">{p.cadence}</div>
      <p className="mt-4 text-sm leading-6 text-fg-muted">{p.blurb}</p>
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
      {p.id === 'enterprise' && <div className="mt-4 text-2xs leading-5 text-fg-subtle">Enterprise is in early access. <a href="#enterprise" className="text-accent hover:underline">What it includes</a></div>}
      <a href={p.cta.href} className={cn('mt-6', p.highlight ? 'btn-primary' : 'btn-ghost')}>{p.cta.label}</a>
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

/** Supporters wall: names of people who bought a coffee. Empty until the first one. */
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
          <Coffee size={18} className="text-fg-subtle" />
          <div className="text-sm font-semibold text-fg">Be the first</div>
          <p className="text-xs leading-5 text-fg-muted">Buy a coffee and your name goes here and in the app’s About page.</p>
        </div>
      )}
    </div>
  );
}

export function Pricing() {
  return (
    <section id="pricing" className="border-t border-line py-24">
      <Container>
        <SectionHead eyebrow="Pricing" title="Free, with love. Enterprise for your company." center>
          Every tool and every feature is free for everyone, with no account and no catch. Companies that need
          central control, SSO or custom tools built for their organisation talk to us.
        </SectionHead>

        <div className="mx-auto mt-14 grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
          {PRICING.plans.map((p) => <PlanCard key={p.id} p={p} />)}
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 text-center text-sm text-fg-muted">
          <HardDrive size={15} className="shrink-0 text-accent" />
          <span><span className="font-semibold text-fg">Everything runs on your machine.</span> It needs no Devvy server, and your files are never sent to us.</span>
        </div>

        <Comparison />

        <div className="card mt-4 flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-raised text-fg"><GithubMark size={22} /></div>
          <div className="flex-1">
            <div className="text-sm font-semibold text-fg">Open source</div>
            <p className="mt-1 text-sm leading-6 text-fg-muted">
              Devvy is free software under the <a className="text-accent hover:underline" href={LICENSING.agpl}>GNU AGPL v3</a>, on GitHub.
              Enterprise features are under a separate <a className="text-accent hover:underline" href={LICENSING.commercial}>commercial licence</a>.
            </p>
          </div>
          <a href={SITE.github} className="btn-ghost shrink-0">View source</a>
        </div>
      </Container>
    </section>
  );
}

/** Buy me a coffee: the way to support Devvy. One-time; everything is already free. */
export function BuyCoffee() {
  return (
    <section id="coffee" className="border-t border-line py-24">
      <Container>
        <SectionHead eyebrow="Buy me a coffee" title="Like Devvy? Buy me a coffee" center>
          Devvy is built and offered with love, and it stays free. If it saves you time, a coffee keeps it
          going: one-time, no subscription, no account.
        </SectionHead>
        <div className="mx-auto mt-12 grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-[3fr_2fr]">
          <div className="card flex flex-col gap-4 p-6 sm:flex-row">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-warn/10 text-warn"><Coffee size={20} /></div>
            <div className="flex-1">
              <div className="text-base font-semibold text-fg">Each coffee gets you</div>
              <ul className="mt-3 space-y-2">
                {COFFEE_PERKS.map((f) => (
                  <li key={f} className="flex gap-2.5 text-sm text-fg-muted"><Heart size={14} className="mt-1 shrink-0 text-danger" /><span>{f}</span></li>
                ))}
              </ul>
              <p className="mt-4 text-xs leading-5 text-fg-subtle">In the note, add your GitHub username and the link to your request or bug report, so we can find it.</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <a href={SPONSOR.buyMeACoffee} className="btn-primary"><Coffee size={16} />Buy me a coffee</a>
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

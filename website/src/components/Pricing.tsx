import { Check, Heart } from 'lucide-react';
import { LICENSING, PRICING, SITE, SPONSOR, isPlaceholderPrice } from '../config';
import { Container, GithubMark, SectionHead, cn } from './ui';

export function Pricing() {
  return (
    <section id="pricing" className="border-t border-line py-24">
      <Container>
        <SectionHead eyebrow="Pricing" title="Free to use. Pay once if you want it all offline." center>
          Every in-browser tool is free with no account and no limit. Create a free account when you need the server tools.
          Buy Pro once to run everything on your own machine.
        </SectionHead>
        <div className="mt-14 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {PRICING.plans.map((p) => (
            <div key={p.id} className={cn('relative flex flex-col rounded-2xl border bg-panel p-6', p.highlight ? 'border-accent shadow-[0_0_0_1px_rgb(var(--accent))]' : 'border-line')}>
              {p.highlight && <span className="absolute -top-3 left-6 rounded-full bg-accent px-2.5 py-0.5 text-2xs font-semibold text-accent-fg">Own it</span>}
              <div className="text-sm font-semibold text-fg">{p.name}</div>
              <div className="mt-4 flex items-baseline gap-2">
                {isPlaceholderPrice(p.price)
                  ? <span className="text-2xl font-semibold tracking-tight text-fg">Price at launch</span>
                  : <span className="text-4xl font-semibold tracking-tight text-fg">{p.price}</span>}
              </div>
              <div className="mt-1 text-xs text-fg-subtle">{p.cadence}</div>
              <p className="mt-4 text-sm leading-6 text-fg-muted">{p.blurb}</p>
              <ul className="mt-5 flex-1 space-y-2.5">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2.5 text-sm text-fg-muted">
                    <Check size={15} className="mt-0.5 shrink-0 text-accent" />
                    <span>{f.replace('Monthly allowance of server runs', `${PRICING.freeAccountMonthlyRuns} server runs a month`)}</span>
                  </li>
                ))}
              </ul>
              {p.note && <div className="mt-4 text-2xs text-fg-subtle">{isPlaceholderPrice(p.note) ? 'Optional yearly renewal for updates and support; price at launch' : p.note}</div>}
              <a href={p.cta.href} className={cn('mt-6', p.highlight ? 'btn-primary' : 'btn-ghost')}>{p.cta.label}</a>
            </div>
          ))}
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
          <div className="card flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-raised text-fg"><GithubMark size={22} /></div>
            <div className="flex-1">
              <div className="text-sm font-semibold text-fg">Open source</div>
              <p className="mt-1 text-sm leading-6 text-fg-muted">
                The Community Edition is free software under the <a className="text-accent hover:underline" href={LICENSING.agpl}>GNU AGPL v3</a>, on GitHub.
                Organisations that can’t use AGPL software can buy a <a className="text-accent hover:underline" href={LICENSING.commercial}>commercial licence</a>.
              </p>
            </div>
            <a href={SITE.github} className="btn-ghost shrink-0">View source</a>
          </div>
          <div className="card flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger"><Heart size={20} /></div>
            <div className="flex-1">
              <div className="text-sm font-semibold text-fg">Sponsor the project</div>
              <p className="mt-1 text-sm leading-6 text-fg-muted">
                Use it for free and want to help? Sponsor on <a className="text-accent hover:underline" href={SPONSOR.githubSponsors}>GitHub Sponsors</a> or <a className="text-accent hover:underline" href={SPONSOR.openCollective}>Open Collective</a>.
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}

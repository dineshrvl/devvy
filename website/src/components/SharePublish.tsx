import { ArrowRight, Building2, Check, Link2, Smartphone, UploadCloud } from 'lucide-react';
import { TeamsWaitlist } from './TeamsWaitlist';
import { cn } from './ui';

/**
 * "Share and publish" on /features/, with the mobile apps teaser. Share links (L0) have shipped; the
 * rest says "coming soon". The architecture and what the site may claim: docs/design/publish-and-mobile.md.
 */
const TIERS: { icon: typeof Link2; plan: string; title: string; items: string[]; highlight?: boolean }[] = [
  {
    icon: Link2, plan: 'Free', title: 'Share without uploading',
    items: [
      'Share links, available now: the tool and your input travel inside the link, nothing is stored on our servers',
      'Small end-to-end encrypted links for files: encrypted on your device, the key stays in the link, we keep only data we cannot read, for up to 7 days',
      'Build docs sites, mock API sites, dashboards and forms, and save them as a folder or zip',
      'Every tool, offline and unlimited, as today',
    ],
  },
  {
    icon: UploadCloud, plan: 'Free', title: 'Publish to your own hosting', highlight: true,
    items: [
      'One click to your own GitHub Pages or Gist, Netlify, Vercel, Cloudflare Pages, S3-compatible storage or your own server over SSH',
      'Docs from Markdown and OpenAPI, static mock APIs, dashboards and reports, forms that post to your own endpoint',
      'Straight from your computer, with your keys in the system keychain; Devvy’s servers are not involved',
      'Republish in one click, or add a Publish step to a workflow and schedule it',
      'Larger encrypted links that last up to 30 days',
      'Mobile apps and early access',
    ],
  },
  {
    icon: Building2, plan: 'Enterprise', title: 'Devvy Cloud, if you want it',
    items: [
      'Opt-in and separate, with its own terms: nothing goes there unless you sign up',
      'Always-on mock APIs on your own address, forms that collect responses, scheduled workflows and webhooks',
      'Team spaces, admin controls for who may share and publish, SSO',
      'Choose the region; delete everything at any time',
    ],
  },
];

export function SharePublishPanel() {
  return (
    <div>
      <div className="max-w-3xl">
        <div className="eyebrow font-mono">{'// share and publish'}</div>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-fg sm:text-[28px] sm:leading-tight">Share your work and publish it, still local-first</h2>
        <p className="mt-3 text-[15px] leading-7 text-fg-muted">
          Tools run on your computer and work offline; your files and data never leave it unless you choose to share or publish.
          When you do, links carry the data themselves or are encrypted before they leave your device, and publishing goes to hosting you own.
        </p>
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-warn/40 bg-warn/10 px-2.5 py-0.5 text-2xs font-semibold text-warn">Share links are available now; the rest is coming soon</p>
      </div>
      <ul className="mt-8 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {TIERS.map(({ icon: I, plan, title, items, highlight }) => (
          <li key={title} className={cn('card flex flex-col p-5', highlight && 'border-accent/60')}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={17} /></span>
              <span className="chip">{plan} · coming soon</span>
            </div>
            <div className="mt-3 text-base font-semibold text-fg">{title}</div>
            <ul className="mt-3 space-y-1.5">
              {items.map((t) => (
                <li key={t} className="flex gap-2 text-[13px] leading-5 text-fg-muted"><Check size={14} className="mt-0.5 shrink-0 text-accent" /><span>{t}</span></li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-center lg:justify-end"><TeamsWaitlist where="share" /></div>
      <MobileTeaser />
      <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <a href="/contribute/" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Free for everyone: ways to contribute<ArrowRight size={14} /></a>
        <a href="/faq/" className="inline-flex items-center gap-1 text-fg-muted hover:text-fg">Do you host my files when I share?</a>
      </div>
    </div>
  );
}

/** Mobile apps: announced, not available. Most tools run on the phone itself; heavy ones through the user's own desktop. */
export function MobileTeaser({ className }: { className?: string }) {
  return (
    <div id="mobile" className={cn('mt-6 flex scroll-mt-28 flex-col gap-4 rounded-xl border border-dashed border-line-strong bg-canvas p-5 sm:flex-row sm:items-center', className)}>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><Smartphone size={20} /></span>
      <div className="flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-base font-semibold text-fg">iPhone and Android apps</div>
          <span className="chip">Free · coming soon</span>
        </div>
        <p className="mt-1 text-[13px] leading-5 text-fg-muted">
          The same workbench on your phone. Most tools will run on the phone itself, offline; the heavy ones (video, OCR, Office) through Devvy on your own computer.
          Until then, you can open the free web app in your phone’s browser.
        </p>
        <MobilePilot />
      </div>
    </div>
  );
}

const pilotField = 'h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm text-fg placeholder:text-fg-subtle';

/** Mobile pilot waitlist: early builds for the first customers. Sent by waitlist.ts (topic "mobile-pilot"). */
function MobilePilot() {
  return (
    <details className="group mt-3 max-w-xl">
      <summary className="btn-ghost inline-flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden"><Smartphone size={15} />Join the mobile pilot</summary>
      <form data-waitlist="mobile" data-topic="mobile-pilot" className="card mt-3 space-y-2.5 p-4">
        <div className="text-sm font-semibold text-fg">Try the apps first</div>
        <p className="text-xs leading-5 text-fg-muted">We are picking a small group of pilot customers for the first iPhone and Android builds. Tell us what you would use it for.</p>
        <input type="email" name="email" required maxLength={200} autoComplete="email" placeholder="Email" aria-label="Email" className={pilotField} />
        <div className="grid gap-2.5 sm:grid-cols-2">
          <select name="platform" aria-label="Your phone" defaultValue="both" className={pilotField}>
            <option value="iphone">iPhone</option>
            <option value="android">Android</option>
            <option value="both">Both</option>
          </select>
          <input type="text" name="company" maxLength={160} autoComplete="organization" placeholder="Company (optional)" aria-label="Company" className={pilotField} />
        </div>
        <textarea name="message" maxLength={1000} rows={2} placeholder="What would you do with Devvy on your phone? (optional)" aria-label="What would you use it for" className={cn(pilotField, 'h-auto py-2')} />
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
        <button type="submit" className="btn-primary h-9 px-4 text-sm">Join the pilot</button>
        <p data-waitlist-note className="text-2xs leading-4 text-fg-subtle">We use these details only to invite you to the pilot and to reply to you. Nothing is sent until you press Join the pilot.</p>
      </form>
    </details>
  );
}

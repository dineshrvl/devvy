import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bug, Building2, CheckCircle2, HelpCircle, Lightbulb, Mail, MessagesSquare, Send } from 'lucide-react';
import { SITE } from '../config';
import { PageSection, SectionHead, cn } from './ui';

const API = SITE.contactApi;
const TOPICS: [string, string][] = [
  ['enterprise', 'Enterprise quote'], ['custom-tools', 'Custom tools for my company'], ['pro', 'Pro or the Founder licence'],
  ['support', 'Help with the app'], ['other', 'Something else'],
];
const SIZES: [string, string][] = [['', 'Company size (optional)'], ['1-50', 'Up to 50 people'], ['51-250', '51–250'], ['251-1000', '251–1,000'], ['1000+', '1,000+']];

declare global { interface Window { devvyTrack?: (name: string, props?: Record<string, string>) => void } }

type State = 'idle' | 'sending' | 'sent' | 'error';

const TOPIC_IDS = new Set(TOPICS.map(([v]) => v));

/**
 * "Talk to us": goes to the licence server, which stores it and emails admin@ (reply goes to the sender).
 * The topic comes from `topic`, then ?topic= in the URL (e.g. /contact/?topic=enterprise), then any clicked
 * link with data-topic on the same page (e.g. "Get a quote").
 */
export function ContactForm({ topic: initial = 'enterprise', rows = 5 }: { topic?: string; rows?: number }) {
  const [topic, setTopic] = useState(initial);
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState('');
  const opened = useRef(Date.now());

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('topic');
    if (q && TOPIC_IDS.has(q)) setTopic(q);
    const on = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-topic]');
      if (a?.dataset.topic && TOPIC_IDS.has(a.dataset.topic)) setTopic(a.dataset.topic);
    };
    document.addEventListener('click', on);
    return () => document.removeEventListener('click', on);
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = Object.fromEntries(f.entries()) as Record<string, string>;
    setState('sending'); setError('');
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, topic, elapsed_ms: Date.now() - opened.current }) });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(typeof d.detail === 'string' ? d.detail : 'Please check the fields and try again.');
      }
      setState('sent');
      window.devvyTrack?.('contact', { source: topic });
    } catch (err) {
      setState('error');
      setError(err instanceof Error && err.message !== 'Failed to fetch' ? err.message : `We could not send it. Please email ${SITE.email} instead.`);
    }
  }

  const field = 'h-10 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm text-fg placeholder:text-fg-subtle';
  if (state === 'sent') {
    return (
      <div id="contact" className="card flex items-start gap-3 p-6">
        <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-ok" />
        <div><div className="font-semibold text-fg">Thanks, we have your message.</div>
          <p className="mt-1 text-sm leading-6 text-fg-muted">We will reply to the email you gave. If it is urgent, write to <a className="text-accent hover:underline" href={`mailto:${SITE.email}`}>{SITE.email}</a>.</p></div>
      </div>
    );
  }
  return (
    <form id="contact" onSubmit={submit} className="card scroll-mt-16 space-y-3 p-5 sm:p-6">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Topic">
        {TOPICS.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={topic === v} onClick={() => setTopic(v)}
            className={cn('rounded-full border px-3 py-1 text-xs font-medium', topic === v ? 'border-accent bg-accent/10 text-accent' : 'border-line text-fg-muted hover:text-fg')}>{l}</button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <input name="name" required maxLength={120} placeholder="Your name" aria-label="Your name" className={field} />
        <input name="email" type="email" required maxLength={200} placeholder="Work email" aria-label="Email" className={field} />
        <input name="company" maxLength={160} placeholder="Company (optional)" aria-label="Company" className={field} />
        <select name="size" aria-label="Company size" className={field} defaultValue="">
          {SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <textarea name="message" required minLength={5} maxLength={5000} rows={rows} aria-label="Message"
        placeholder={topic === 'enterprise' ? 'How many people, which teams, self-hosted or hosted, and anything you need (SSO, custom tools, white-labelling)…' : 'How can we help?'}
        className="w-full rounded-md border border-line-strong bg-canvas px-3 py-2 text-sm text-fg placeholder:text-fg-subtle" />
      {/* People never see this field; bots fill it in. */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      {state === 'error' && <p className="text-sm text-danger" role="alert">{error}</p>}
      <div className="flex flex-col items-center gap-3 sm:flex-row">
        <button type="submit" disabled={state === 'sending'} className="btn-primary w-full sm:w-auto"><Send size={15} />{state === 'sending' ? 'Sending…' : 'Send message'}</button>
        <a href={`mailto:${SITE.email}`} className="inline-flex items-center gap-1.5 text-xs text-fg-subtle hover:text-fg"><Mail size={13} />or email {SITE.email}</a>
      </div>
    </form>
  );
}

const OTHER = [
  { icon: Lightbulb, title: 'Request a tool', body: 'Missing a tool? Tell us what it should do. It goes to the public roadmap.', href: '/request/', cta: 'Request a tool' },
  { icon: Building2, title: 'Enterprise', body: 'Custom tools, SSO, self-hosting. One yearly quote by company size.', href: '/enterprise/', cta: 'What it includes' },
  { icon: Bug, title: 'Found a bug?', body: 'Report it on GitHub, where you can follow the fix.', href: `${SITE.github}/issues`, cta: 'Open an issue' },
  { icon: MessagesSquare, title: 'Ask on Discord', body: 'Questions, ideas and help from other Devvy users.', href: SITE.discord, cta: 'Join the Discord' },
  { icon: HelpCircle, title: 'Quick question?', body: 'Pricing, privacy, offline use and the extension.', href: '/faq/', cta: 'Read the FAQ' },
];

/** The /contact/ page: the form, and the other ways to reach us. */
export function ContactPage() {
  return (
    <PageSection>
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,620px)] lg:gap-12">
        <div>
          <SectionHead eyebrow="Talk to us" title="Tell us what you need">
            Enterprise quotes, custom tools for your company, or anything else. A person reads every message and replies by email, usually within a working day.
          </SectionHead>
          <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {OTHER.map((o) => (
              <li key={o.title}>
                <a href={o.href} className="card group flex h-full flex-col p-4 transition-colors hover:border-accent/50">
                  <span className="flex items-center gap-2 text-sm font-semibold text-fg"><o.icon size={15} className="text-accent" />{o.title}</span>
                  <span className="mt-1 flex-1 text-xs leading-5 text-fg-muted">{o.body}</span>
                  <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent">{o.cta}<ArrowRight size={12} className="transition-transform group-hover:translate-x-0.5" /></span>
                </a>
              </li>
            ))}
          </ul>
        </div>
        <ContactForm rows={6} />
      </div>
    </PageSection>
  );
}

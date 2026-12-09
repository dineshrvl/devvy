import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Building2, CheckCircle2, FileCode2, Lightbulb, PackageCheck, Send, ThumbsUp, Zap } from 'lucide-react';
import { REQUESTS, SITE } from '../config';
import { PageSection, SectionHead, Window, cn } from './ui';

type PlanId = 'free' | 'pro' | 'enterprise';
const PLANS: { id: PlanId; label: string }[] = [{ id: 'free', label: 'Free' }, { id: 'pro', label: 'Pro' }, { id: 'enterprise', label: 'Enterprise' }];
/** The app sends `community` for the free plan. */
const PLAN_ALIASES: Record<string, PlanId> = { community: 'free', free: 'free', pro: 'pro', enterprise: 'enterprise' };
const asPlan = (v: string | null): PlanId | null => (v ? PLAN_ALIASES[v.trim().toLowerCase()] ?? null : null);
const MAX_TOOL = 120;
const MAX_DETAIL = 1500;
/** Query values are untrusted: they only ever become input values (React escapes them), capped in length. */
const clip = (v: string | null | undefined, max: number) => (v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);

/**
 * The app opens `/?tool=<name>&plan=<community|pro|enterprise>&detail=<text>#request`, which the home
 * page sends here as `/request/?tool=…`; `#request?tool=…` in the hash works too.
 */
function readPrefill(): { tool: string; detail: string; plan: PlanId | null; fromHash: boolean } {
  const q = new URLSearchParams(window.location.search);
  const hash = window.location.hash;
  const h = hash.startsWith('#request?') ? new URLSearchParams(hash.slice('#request?'.length)) : null;
  const get = (k: string) => h?.get(k) ?? q.get(k);
  return { tool: clip(get('tool'), MAX_TOOL).trim(), detail: clip(get('detail'), MAX_DETAIL).trim(), plan: asPlan(get('plan')), fromHash: hash.startsWith('#request') };
}

const WHY = [
  { icon: Lightbulb, text: 'Requirements change and new file formats appear. A toolkit that stops growing goes stale.' },
  { icon: PackageCheck, text: 'So we keep shipping tools. They arrive in the app as signed tool packs, with no reinstall.' },
  { icon: FileCode2, text: 'Missing one? Tell us what it should do. Or build it yourself with the tool builder in Pro.' },
];

const PER_PLAN = [
  { icon: ThumbsUp, plan: 'Free', text: 'Requests go to the public roadmap, where everyone can vote. Sponsors move one request to the front. New tools reach everyone for free.' },
  { icon: Zap, plan: 'Pro', text: 'All your requests go first, custom tools included, and you get new tools early.' },
  { icon: Building2, plan: 'Enterprise', text: 'We build custom tools for your workflow and ship them privately, to your company only.' },
];

const field = 'w-full rounded-md border border-line bg-canvas px-2.5 py-2 text-sm text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none';
const label = 'mb-1.5 block text-xs font-medium text-fg';

export function RequestTool() {
  const [tool, setTool] = useState('');
  const [what, setWhat] = useState('');
  const [example, setExample] = useState('');
  const [email, setEmail] = useState('');
  const [plan, setPlan] = useState<PlanId>('free');
  const [notify, setNotify] = useState(true);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const opened = useRef(Date.now());

  // Prefill after hydration, so the prerendered HTML and the first client render match.
  useEffect(() => {
    const p = readPrefill();
    if (p.tool) setTool(p.tool);
    if (p.detail) setWhat(p.detail);
    if (p.plan) setPlan(p.plan);
  }, []);

  /** The fallback when the server cannot be reached: the same request in the visitor's email app. */
  const mailto = () => {
    const planName = PLANS.find((p) => p.id === plan)!.label;
    const body = [
      `Tool: ${tool}`, `Plan: ${planName}`, ...(email.trim() ? [`Reply to: ${email}`] : []), '',
      'What it should do:', what, '',
      ...(example.trim() ? ['Example input and output:', example, ''] : []),
    ].join('\n');
    return `mailto:${REQUESTS.email}?subject=${encodeURIComponent(`Tool request: ${tool} (${planName})`)}&body=${encodeURIComponent(body)}`;
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const hp = (new FormData(e.currentTarget).get('website') as string | null) ?? '';
    setState('sending');
    try {
      const r = await fetch(SITE.requestsApi, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool, detail: what, example, email: email.trim() || null, notify: notify && !!email.trim(), plan, source: 'web', website: hp, elapsed_ms: Date.now() - opened.current }),
      });
      if (!r.ok) throw new Error(String(r.status));
      setState('sent');
      window.devvyTrack?.('request-tool', { plan });
    } catch {
      setState('error');
    }
  };

  return (
    <PageSection>
        <div id="request" className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[1fr_minmax(0,520px)] lg:gap-12">
          <div>
            <SectionHead eyebrow="Request a tool" title="Tools are never finished">
              We have built hundreds of tools, and the list will never be complete. Ask for the one you need.
            </SectionHead>
            <ul className="mt-6 space-y-4">
              {WHY.map((w) => (
                <li key={w.text} className="flex gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><w.icon size={16} /></span>
                  <p className="text-sm leading-6 text-fg-muted">{w.text}</p>
                </li>
              ))}
            </ul>
            <a href={REQUESTS.roadmap} className="btn-ghost mt-6"><ThumbsUp size={15} />Vote on the public roadmap</a>
            <ul className="mt-6 space-y-3 border-t border-line pt-5">
              {PER_PLAN.map((p) => (
                <li key={p.plan} className="flex gap-2.5 text-xs leading-5 text-fg-muted">
                  <p.icon size={14} className="mt-0.5 shrink-0 text-accent" />
                  <span><span className="font-mono font-semibold text-fg">{p.plan}</span> · {p.text}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <Window title="Request a tool" interactive>
              {state === 'sent' ? (
                <div className="flex items-start gap-3 p-5" role="status">
                  <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-ok" />
                  <div>
                    <div className="font-semibold text-fg">Thanks, we got it.</div>
                    <p className="mt-1 text-sm leading-6 text-fg-muted">
                      {email.trim() && notify ? `We will email ${email.trim()} when ${tool} is ready.` : 'We read every request. New tools arrive in the app without reinstalling.'}
                    </p>
                    <button type="button" className="mt-3 text-xs font-medium text-accent hover:underline"
                      onClick={() => { setTool(''); setWhat(''); setExample(''); setState('idle'); opened.current = Date.now(); }}>Request another tool</button>
                  </div>
                </div>
              ) : (
              <form onSubmit={submit} className="space-y-3 p-4 sm:p-5">
                <div>
                  <label htmlFor="rq-tool" className={label}>Tool name</label>
                  <input id="rq-tool" required minLength={2} maxLength={MAX_TOOL} value={tool} onChange={(e) => setTool(e.target.value)} placeholder="e.g. CSV to Parquet" className={field} />
                </div>
                <div>
                  <label htmlFor="rq-what" className={label}>What should it do?</label>
                  <textarea id="rq-what" required rows={3} maxLength={MAX_DETAIL} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="e.g. Convert a CSV file to Parquet, keeping column types." className={cn(field, 'resize-y')} />
                </div>
                <div>
                  <label htmlFor="rq-example" className={label}>Example input and output <span className="font-normal text-fg-subtle">(optional)</span></label>
                  <textarea id="rq-example" rows={2} maxLength={MAX_DETAIL} value={example} onChange={(e) => setExample(e.target.value)} placeholder={'in:  orders.csv (12 columns)\nout: orders.parquet'} className={cn(field, 'resize-y font-mono text-xs')} />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_150px]">
                  <div>
                    <label htmlFor="rq-email" className={label}>Email <span className="font-normal text-fg-subtle">(optional)</span></label>
                    <input id="rq-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={field} />
                  </div>
                  <div>
                    <label htmlFor="rq-plan" className={label}>Your plan</label>
                    <select id="rq-plan" value={plan} onChange={(e) => setPlan(e.target.value as PlanId)} className={field}>
                      {PLANS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </select>
                  </div>
                </div>
                <label className={cn('flex items-start gap-2 text-xs leading-5', email.trim() ? 'text-fg-muted' : 'text-fg-subtle')}>
                  <input type="checkbox" className="mt-1" checked={notify && !!email.trim()} disabled={!email.trim()} onChange={(e) => setNotify(e.target.checked)} />
                  <span>Email me when this tool is ready. We use your address only for this request and replies about it.</span>
                </label>
                {/* Hidden from people; bots fill it in. */}
                <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
                <button type="submit" disabled={state === 'sending'} className="btn-primary w-full"><Send size={15} />{state === 'sending' ? 'Sending…' : 'Send request'}</button>
                <p className="text-center text-2xs leading-4 text-fg-subtle" aria-live="polite">
                  {state === 'error'
                    ? <>We could not send it. <a className="text-accent hover:underline" href={mailto()}>Send it by email instead</a> ({REQUESTS.email}).</>
                    : 'Goes to the Devvy team. Nothing is sent until you press Send.'}
                </p>
              </form>
              )}
            </Window>
          </div>
        </div>
    </PageSection>
  );
}

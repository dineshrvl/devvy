import { useEffect, useState, type FormEvent } from 'react';
import { Building2, FileCode2, Lightbulb, PackageCheck, Send, ThumbsUp, Zap } from 'lucide-react';
import { REQUESTS } from '../config';
import { Container, SectionHead, Window, cn } from './ui';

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
 * The app opens `/?tool=<name>&plan=<community|pro|enterprise>&detail=<text>#request`;
 * `#request?tool=…` in the hash works too.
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
  { icon: FileCode2, text: 'Missing one? Tell us what it should do. Or write it yourself with the free tool builder.' },
];

const PER_PLAN = [
  { icon: ThumbsUp, plan: 'Free', text: 'Requests go to the public roadmap, where everyone can vote. A coffee moves one request to the front. New tools reach everyone for free.' },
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
  const [sent, setSent] = useState(false);

  // Prefill after hydration, so the prerendered HTML and the first client render match.
  useEffect(() => {
    const p = readPrefill();
    if (p.tool) setTool(p.tool);
    if (p.detail) setWhat(p.detail);
    if (p.plan) setPlan(p.plan);
    // "#request?tool=…" is not a valid element id, so the browser does not scroll there itself.
    if (p.fromHash || p.tool || p.detail || p.plan) requestAnimationFrame(() => document.getElementById('request')?.scrollIntoView());
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const planName = PLANS.find((p) => p.id === plan)!.label;
    const body = [
      `Tool: ${tool}`, `Plan: ${planName}`, `Reply to: ${email}`, '',
      'What it should do:', what, '',
      ...(example.trim() ? ['Example input and output:', example, ''] : []),
    ].join('\n');
    window.location.href = `mailto:${REQUESTS.email}?subject=${encodeURIComponent(`Tool request: ${tool} (${planName})`)}&body=${encodeURIComponent(body)}`;
    setSent(true);
  };

  return (
    <section id="request" className="scroll-mt-12 border-t border-line py-24">
      <Container>
        <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-[1fr_minmax(0,520px)]">
          <div>
            <SectionHead eyebrow="Request a tool" title="Tools are never finished">
              We have built hundreds of tools, and the list will never be complete. Ask for the one you need.
            </SectionHead>
            <ul className="mt-8 space-y-5">
              {WHY.map((w) => (
                <li key={w.text} className="flex gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><w.icon size={16} /></span>
                  <p className="text-sm leading-6 text-fg-muted">{w.text}</p>
                </li>
              ))}
            </ul>
            <a href={REQUESTS.roadmap} className="btn-ghost mt-8"><ThumbsUp size={15} />Vote on the public roadmap</a>
          </div>

          <div>
            <Window title="Request a tool" interactive>
              <form onSubmit={submit} className="space-y-4 p-4 sm:p-5">
                <div>
                  <label htmlFor="rq-tool" className={label}>Tool name</label>
                  <input id="rq-tool" required maxLength={MAX_TOOL} value={tool} onChange={(e) => setTool(e.target.value)} placeholder="e.g. CSV to Parquet" className={field} />
                </div>
                <div>
                  <label htmlFor="rq-what" className={label}>What should it do?</label>
                  <textarea id="rq-what" required rows={3} maxLength={MAX_DETAIL} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="e.g. Convert a CSV file to Parquet, keeping column types." className={cn(field, 'resize-y')} />
                </div>
                <div>
                  <label htmlFor="rq-example" className={label}>Example input and output <span className="font-normal text-fg-subtle">(optional)</span></label>
                  <textarea id="rq-example" rows={3} value={example} onChange={(e) => setExample(e.target.value)} placeholder={'in:  orders.csv (12 columns)\nout: orders.parquet'} className={cn(field, 'resize-y font-mono text-xs')} />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_150px]">
                  <div>
                    <label htmlFor="rq-email" className={label}>Email</label>
                    <input id="rq-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={field} />
                  </div>
                  <div>
                    <label htmlFor="rq-plan" className={label}>Your plan</label>
                    <select id="rq-plan" value={plan} onChange={(e) => setPlan(e.target.value as PlanId)} className={field}>
                      {PLANS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </select>
                  </div>
                </div>
                <button type="submit" className="btn-primary w-full"><Send size={15} />Send request</button>
                <p className="text-center text-2xs leading-4 text-fg-subtle" aria-live="polite">
                  {sent ? `Your email app should have opened with the request. If not, write to ${REQUESTS.email}.` : 'Opens your email app with the request filled in.'}
                </p>
              </form>
            </Window>
            <ul className="mt-5 space-y-3">
              {PER_PLAN.map((p) => (
                <li key={p.plan} className="flex gap-2.5 text-xs leading-5 text-fg-muted">
                  <p.icon size={14} className="mt-0.5 shrink-0 text-accent" />
                  <span><span className="font-mono font-semibold text-fg">{p.plan}</span> · {p.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  );
}

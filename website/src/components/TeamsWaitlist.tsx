import { Users } from 'lucide-react';
import { INDUSTRIES, TEAMS } from '../data/tools';
import { cn } from './ui';

const SIZES: [string, string][] = [['1-10', '1–10 people'], ['11-50', '11–50 people'], ['51-250', '51–250 people'], ['251-1000', '251–1,000 people'], ['1000+', '1,000+ people']];
const field = 'h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm text-fg placeholder:text-fg-subtle';

/**
 * "Get Devvy for your team": a button that opens a short waitlist form (details/summary, so it opens
 * without JavaScript too). Plain markup; waitlist.ts sends it when submitted, on React and static pages.
 * `team` / `industry` preselect the page's audience.
 */
export function TeamsWaitlist({ where, team = '', industry = '', className }: { where: string; team?: string; industry?: string; className?: string }) {
  return (
    <details className={cn('group max-w-xl', className)}>
      <summary className="btn-ghost inline-flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden"><Users size={15} />Get Devvy for your team</summary>
      <form data-waitlist={where} className="card mt-3 space-y-2.5 p-4">
        <div className="text-sm font-semibold text-fg">Join the teams waitlist</div>
        <p className="text-xs leading-5 text-fg-muted">Shared tools, settings and licences for a whole team. Tell us where to reach you.</p>
        <input type="email" name="email" required maxLength={200} autoComplete="email" placeholder="Work email" aria-label="Work email" className={field} />
        <input type="text" name="company" required maxLength={160} autoComplete="organization" placeholder="Company" aria-label="Company" className={field} />
        <div className="grid gap-2.5 sm:grid-cols-3">
          <select name="size" aria-label="Team size" defaultValue="11-50" className={field}>
            {SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select name="team" aria-label="Team" defaultValue={team} className={field}>
            <option value="">Any team</option>
            {TEAMS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select name="industry" aria-label="Industry" defaultValue={industry} className={field}>
            <option value="">Any industry</option>
            {INDUSTRIES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        {/* people leave this empty; bots fill it in */}
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
        <button type="submit" className="btn-primary h-9 px-4 text-sm">Join the waitlist</button>
        <p data-waitlist-note className="text-2xs leading-4 text-fg-subtle">We use these details only to tell you about Devvy for teams and to reply to you. Nothing is sent until you press Join the waitlist.</p>
      </form>
    </details>
  );
}

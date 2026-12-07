import { Mail } from 'lucide-react';
import { cn } from './ui';

/**
 * "New tools by email": free, no account, no card. Plain markup; updates.ts (installUpdates) sends
 * it, on React pages and static tool pages alike. `where` says which form it was, for the list.
 */
export function UpdatesForm({ where, className, center }: { where: string; className?: string; center?: boolean }) {
  return (
    <form data-updates={where} className={cn('flex flex-col gap-1.5', center && 'items-center', className)}>
      <div className={cn('flex w-full max-w-md flex-wrap items-center gap-2', center && 'justify-center')}>
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Your email</span>
          <Mail size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input type="email" name="email" required maxLength={200} autoComplete="email" placeholder="you@example.com"
            className="h-9 w-full rounded-md border border-line-strong bg-canvas pl-8 pr-3 text-sm text-fg placeholder:text-fg-subtle" />
        </label>
        {/* people leave this empty; bots fill it in */}
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
        <button type="submit" className="btn-primary h-9 px-4 text-sm">Get new tools by email</button>
      </div>
      <p data-updates-note className="text-2xs leading-4 text-fg-subtle">Free, and we mean it: no card, no account, just an email when new tools arrive. Unsubscribe in one click.</p>
    </form>
  );
}

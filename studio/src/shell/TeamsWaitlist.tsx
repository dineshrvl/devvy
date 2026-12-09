/**
 * "Get Devvy for your team": a short waitlist form (Home, next to Browse by team). Posts to the
 * licence server's contact form with topic "teams-waitlist" (backend/licensing/contact.py) only when
 * the user presses the button. Team and industry start from My team. Loaded only when opened.
 */
import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button, Icon, Select, TextInput } from '~/components/ui';
import { INDUSTRIES, TEAMS } from '~/core/audiences';
import { useStore } from '~/state/store';
import { appSource, postForm } from '~/platform/forms';

export const TEAM_SIZES: [string, string][] = [['1-10', '1–10 people'], ['11-50', '11–50'], ['51-250', '51–250'], ['251-1000', '251–1,000'], ['1000+', '1,000+']];
export const WAITLIST_CONSENT = 'We use these details only to tell you about Devvy for teams and to reply to you. Nothing is sent until you press Join the waitlist.';

export default function TeamsWaitlist({ open, onOpenChange }: { open: boolean; onOpenChange(v: boolean): void }) {
  const myTeam = useStore((s) => s.myTeam);
  const myIndustry = useStore((s) => s.myIndustry);
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [size, setSize] = useState('11-50');
  const [team, setTeam] = useState<string>(myTeam ?? '');
  const [industry, setIndustry] = useState<string>(myIndustry ?? '');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  const opened = useRef(Date.now());

  const submit = async () => {
    setState('sending'); setError('');
    try {
      await postForm('contact', { topic: 'teams-waitlist', email: email.trim(), company: company.trim(), size, team, industry, source: appSource(), elapsed_ms: Date.now() - opened.current });
      setState('sent');
    } catch (e) { setState('error'); setError((e as Error).message); }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[81] w-[min(460px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-line bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          {state === 'sent' ? (
            <div className="px-5 py-5" role="status">
              <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold text-fg"><Icon name="CircleCheck" size={16} className="text-ok" />You're on the list.</Dialog.Title>
              <Dialog.Description className="mt-1.5 text-xs leading-5 text-fg-muted">We'll email {email.trim()} about Devvy for {company.trim() || 'your team'}.</Dialog.Description>
              <div className="mt-4 flex justify-end"><Button variant="primary" size="md" onClick={() => onOpenChange(false)}>Done</Button></div>
            </div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); if (state !== 'sending') void submit(); }}>
              <div className="border-b border-line px-5 pb-4 pt-5">
                <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold text-fg"><Icon name="Users" size={16} className="text-accent" />Get Devvy for your team</Dialog.Title>
                <Dialog.Description className="mt-1.5 text-xs leading-5 text-fg-muted">Shared tools, settings and licences for a whole team. Join the waitlist and we'll be in touch.</Dialog.Description>
              </div>
              <div className="space-y-3 px-5 py-4">
                <label className="block text-xs text-fg-muted">Work email
                  <TextInput type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" className="mt-1" maxLength={200} />
                </label>
                <label className="block text-xs text-fg-muted">Company
                  <TextInput required value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company name" className="mt-1" maxLength={160} />
                </label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block text-xs text-fg-muted">Team size
                    <Select className="mt-1 w-full" aria-label="Team size" value={size} onChange={setSize} choices={TEAM_SIZES.map(([value, label]) => ({ value, label }))} />
                  </label>
                  <label className="block text-xs text-fg-muted">Team
                    <Select className="mt-1 w-full" aria-label="Team" value={team || 'none'} onChange={(v) => setTeam(v === 'none' ? '' : v)} choices={[{ value: 'none', label: 'Any' }, ...TEAMS.map((t) => ({ value: t.id, label: t.name }))]} />
                  </label>
                  <label className="block text-xs text-fg-muted">Industry
                    <Select className="mt-1 w-full" aria-label="Industry" value={industry || 'none'} onChange={(v) => setIndustry(v === 'none' ? '' : v)} choices={[{ value: 'none', label: 'Any' }, ...INDUSTRIES.map((t) => ({ value: t.id, label: t.name }))]} />
                  </label>
                </div>
                <p className="text-2xs leading-4 text-fg-subtle">{WAITLIST_CONSENT}</p>
                {state === 'error' && <p className="text-2xs text-danger" role="alert">{error}</p>}
              </div>
              <div className="flex items-center gap-2 border-t border-line bg-raised/40 px-5 py-3">
                <Button variant="primary" size="md" type="submit" disabled={!email.trim() || !company.trim() || state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Join the waitlist'}</Button>
                <Dialog.Close asChild><button type="button" className="ml-auto text-xs text-fg-subtle hover:text-fg">Cancel</button></Dialog.Close>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

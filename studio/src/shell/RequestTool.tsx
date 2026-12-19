import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { create } from 'zustand';
import { Button, Icon, TextInput } from '~/components/ui';
import { OSS, SERVERS, toolRequestIssueUrl } from '~/platform/servers';
import { APP_VERSION } from '~/platform/version';
import { openExternal } from '~/platform/host';
import { PLAN_NAMES, planOf, useLicence } from '~/platform/license';
import { appSource, postForm, requestMailto, SUPPORT_EMAIL } from '~/platform/forms';
import { edition, shortName, supportLink } from '~/platform/edition';

interface RequestState { open: boolean; tool: string; show(tool?: string): void; hide(): void }
export const useRequestTool = create<RequestState>((set) => ({
  open: false, tool: '',
  show: (tool = '') => set({ open: true, tool }),
  hide: () => set({ open: false }),
}));

/**
 * The request page, prefilled (links that ask for a tool from outside the dialog): the website's
 * form, or in the open-source line a new GitHub issue.
 */
export function requestUrl(tool: string, detail: string, plan: string): string {
  if (OSS) return toolRequestIssueUrl(tool, detail, `Devvy ${APP_VERSION}`);
  const q = new URLSearchParams({ tool: tool.trim(), plan });
  if (detail.trim()) q.set('detail', detail.trim().slice(0, 1500));
  return `${SERVERS.requestPage}?${q.toString()}#request`;
}

/** An edition's support page, with the request in the query. */
export function editionRequestUrl(tool: string, detail: string): string {
  const base = supportLink(tool) ?? '';
  if (!base || !detail.trim()) return base;
  const u = new URL(base);
  u.searchParams.set('detail', detail.trim().slice(0, 1500));
  return u.toString();
}

const WHAT_HAPPENS: Record<string, string> = {
  community: 'Ask, and we build it free: every request goes into one queue and the public roadmap, where people vote on what comes next.',
  pro: 'Ask, and we build it free: every request goes into one queue and the public roadmap, where people vote on what comes next.',
  enterprise: 'On Enterprise we can also build it for your company and ship it privately to your people.',
};

/** "Request a tool": from the palette when a search finds nothing, and from the command list. */
export function RequestToolDialog() {
  const { open, tool, hide } = useRequestTool();
  const plan = planOf(useLicence((s) => s.status));
  const [name, setName] = useState('');
  const [detail, setDetail] = useState('');
  const [email, setEmail] = useState('');
  const [notify, setNotify] = useState(true);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  const opened = useRef(0);
  useEffect(() => { if (open) { setName(tool); setDetail(''); setState('idle'); setError(''); opened.current = Date.now(); } }, [open, tool]);
  // A company edition sends requests to its own support page instead of the public website.
  const ed = edition();
  // The open-source line sends nothing itself: the request opens as a GitHub issue to submit there.
  const viaPage = !!ed || OSS;
  // Sent only when the user presses Send (backend/licensing/tool_requests.py).
  const send = async () => {
    if (ed) { void openExternal(editionRequestUrl(name, detail)); hide(); return; }
    if (OSS) { void openExternal(requestUrl(name, detail, plan)); hide(); return; }
    setState('sending'); setError('');
    try {
      await postForm('requests', { tool: name.trim(), detail: detail.trim(), email: email.trim() || null, notify: notify && !!email.trim(),
        plan, source: appSource(), elapsed_ms: Date.now() - opened.current });
      setState('sent');
    } catch (e) { setState('error'); setError((e as Error).message); }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(v) => { if (!v) hide(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[81] w-[min(460px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-line bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          {state === 'sent' ? (
            <div className="px-5 py-5" role="status">
              <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold text-fg"><Icon name="CircleCheck" size={16} className="text-ok" />Thanks, we got it.</Dialog.Title>
              <Dialog.Description className="mt-1.5 text-xs leading-5 text-fg-muted">
                {email.trim() && notify ? `We will email ${email.trim()} when ${name.trim()} is ready.` : 'We read every request. New tools arrive in the app without reinstalling.'}
              </Dialog.Description>
              <div className="mt-4 flex justify-end"><Button variant="primary" size="md" onClick={hide}>Done</Button></div>
            </div>
          ) : (
          <form onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2 && state !== 'sending') void send(); }}>
            <div className="border-b border-line px-5 pb-4 pt-5">
              <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold text-fg"><Icon name="Lightbulb" size={16} className="text-accent" />Request a tool</Dialog.Title>
              <Dialog.Description className="mt-1.5 text-xs leading-5 text-fg-muted">
                {ed ? `Missing something? Tell the ${ed.config.org ?? shortName()} team what you need.` : 'Missing something? Tell us what you need. New tools arrive in the app without reinstalling.'}
              </Dialog.Description>
            </div>
            <div className="space-y-3 px-5 py-4">
              <label className="block text-xs text-fg-muted">Tool
                <TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="For example: CSV to Parquet" className="mt-1" maxLength={120} />
              </label>
              <label className="block text-xs text-fg-muted">What should it do?
                <textarea value={detail} onChange={(e) => setDetail(e.target.value)} rows={4} maxLength={1500}
                  placeholder="What goes in, what comes out, and an example if you have one."
                  className="mt-1 w-full resize-none rounded-md border border-line bg-canvas px-2.5 py-2 text-xs text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none" />
              </label>
              {!viaPage && <>
                <label className="block text-xs text-fg-muted">Your email <span className="text-fg-subtle">(optional)</span>
                  <TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="mt-1" maxLength={200} />
                </label>
                <label className={`flex items-start gap-2 text-2xs leading-4 ${email.trim() ? 'text-fg-muted' : 'text-fg-subtle'}`}>
                  <input type="checkbox" className="mt-0.5" checked={notify && !!email.trim()} disabled={!email.trim()} onChange={(e) => setNotify(e.target.checked)} />
                  <span>Tell me when it's ready. Your address is used only for this request.</span>
                </label>
              </>}
              <p className="flex gap-2 rounded-lg border border-line bg-raised/40 px-3 py-2 text-2xs leading-4 text-fg-subtle">
                <Icon name="Info" size={13} className="mt-px shrink-0" />{ed ? <span>The request opens on your support page to send.</span> : OSS ? <span>The request opens as a new issue on GitHub, filled in with what you typed here. Nothing is sent until you submit it there, and it is public.</span> : <span><b className="text-fg-muted">Devvy {PLAN_NAMES[plan]}.</b> {WHAT_HAPPENS[plan]} Send posts what you typed here to {SERVERS.formsName}; nothing is sent before that.</span>}
              </p>
              {state === 'error' && (
                <p className="rounded-lg border border-danger/40 bg-danger/5 px-3 py-2 text-2xs leading-4 text-fg-muted" role="alert">
                  {error} <button type="button" className="font-medium text-accent hover:underline"
                    onClick={() => void openExternal(requestMailto(name.trim(), detail.trim(), PLAN_NAMES[plan], email.trim()))}>Send it by email instead</button> ({SUPPORT_EMAIL}).
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 border-t border-line bg-raised/40 px-5 py-3">
              <Button variant="primary" size="md" type="submit" disabled={name.trim().length < 2 || state === 'sending'}>{viaPage ? <>{OSS && !ed ? 'Open on GitHub' : 'Continue'}<Icon name="ArrowUpRight" size={14} /></> : <>{state === 'sending' ? 'Sending…' : 'Send request'}<Icon name="Send" size={14} /></>}</Button>
              <Dialog.Close asChild><button type="button" className="ml-auto text-xs text-fg-subtle hover:text-fg">Cancel</button></Dialog.Close>
            </div>
          </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Hosted mode (VITE_HOSTED=1) interface: the account gate shown in place of server tools, the
 * account panel, the top-bar account button and the once-a-week desktop-app nudge.
 * Nothing here renders outside hosted mode.
 */
import { useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { Mode, Tool } from '~/core/types';
import { Button, Icon, IconButton, TextInput } from '~/components/ui';
import { desktopOnly } from '~/core/reach';
import { ConnectLocalButton, LocalEngineDialog } from './LocalEngine';
import {
  DOWNLOAD_URL, HOSTED, accountsAvailable, dismissNudge, signInWithEmail, signInWithGoogle, signOut, useAccount,
} from '~/platform/hosted';
import { COMPANY_WEB, signIn as companySignIn, useCompany } from '~/platform/companyServer';

type Kind = 'signup' | 'signin';

function GoogleMark() {
  return (
    <svg width="14" height="14" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Email magic link and Google. Explains instead when accounts are not set up yet. */
export function AccountForm({ kind, onKind }: { kind: Kind; onKind?: (k: Kind) => void }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<{ busy?: boolean; sent?: string; error?: string }>({});

  if (!accountsAvailable) {
    return (
      <div className="rounded-lg border border-line bg-raised p-3 text-xs leading-5 text-fg-muted" role="status">
        <div className="font-medium text-fg">Accounts are coming soon</div>
        Free accounts for server tools are not open yet. Until then, the desktop app runs every tool on your own computer.
      </div>
    );
  }
  if (state.sent) {
    return (
      <div className="rounded-lg border border-accent/30 bg-accent/[0.07] p-3 text-xs leading-5 text-fg-muted" role="status">
        <div className="flex items-center gap-1.5 font-medium text-fg"><Icon name="MailCheck" size={14} className="text-accent" />Check your email</div>
        We sent a sign-in link to <b className="text-fg">{state.sent}</b>. Open it on this device and you will be back here, signed in.
        <button type="button" className="mt-1 block text-accent hover:underline" onClick={() => setState({})}>Use a different address</button>
      </div>
    );
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setState({ error: 'Enter your email address.' }); return; }
    setState({ busy: true });
    try { await signInWithEmail(email); setState({ sent: email.trim() }); } catch (err) { setState({ error: (err as Error).message }); }
  };
  const google = async () => {
    setState({ busy: true });
    try { await signInWithGoogle(); } catch (err) { setState({ error: (err as Error).message }); }
  };
  return (
    <div className="space-y-2.5">
      <Button variant="outline" size="md" className="w-full" disabled={state.busy} onClick={google}><GoogleMark />Continue with Google</Button>
      <div className="flex items-center gap-2 text-2xs text-fg-subtle"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
      <form onSubmit={submit} className="space-y-2">
        <TextInput type="email" autoComplete="email" placeholder="you@example.com" aria-label="Email address" value={email}
          onChange={(e) => setEmail(e.target.value)} className="h-8 text-[13px]" />
        <Button variant="primary" size="md" type="submit" className="w-full" disabled={state.busy}>
          {state.busy ? <Icon name="LoaderCircle" size={13} className="animate-spin" /> : <Icon name="Mail" size={13} />}
          {kind === 'signup' ? 'Email me a sign-up link' : 'Email me a sign-in link'}
        </Button>
      </form>
      {state.error && <div className="text-xs text-danger" role="alert">{state.error}</div>}
      {onKind && (
        <div className="text-center text-2xs text-fg-subtle">
          {kind === 'signup' ? 'Already have an account? ' : 'New here? '}
          <button type="button" className="text-accent hover:underline" onClick={() => onKind(kind === 'signup' ? 'signin' : 'signup')}>{kind === 'signup' ? 'Sign in' : 'Create a free account'}</button>
        </div>
      )}
      <p className="text-center text-2xs text-fg-subtle">No password. No card. Your in-browser tools never need an account.</p>
    </div>
  );
}

/** Shown instead of a server tool (or a server mode) when nobody is signed in. */
export function HostedGate({ tool, mode }: { tool: Tool; mode?: Mode }) {
  const [kind, setKind] = useState<Kind>('signup');
  const what = mode && tool.modes && tool.modes.length > 1 ? mode.name : tool.name;
  if (desktopOnly(tool)) return <DesktopOnlyGate what={what} />;
  if (COMPANY_WEB) return <CompanyGate what={what} />;
  return (
    <div className="flex h-full min-h-0 items-start justify-center overflow-auto p-6 scroll-thin sm:items-center">
      <div className="w-full max-w-[400px] rounded-2xl border border-line bg-panel p-5 shadow-sm" data-testid="hosted-gate" data-reach="heavy">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><Icon name="Monitor" size={18} /></div>
        <h2 className="mt-3 text-[15px] font-semibold text-fg">{what} runs free in the desktop app</h2>
        <p className="mt-1.5 text-xs leading-5 text-fg-muted">
          This is a heavy tool. It runs free, with no limits, on your own computer, in the desktop app or VS Code, and nothing is uploaded.
          {' '}Everything that runs in your browser is free here too.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-accent-fg hover:brightness-110"><Icon name="Download" size={13} />Get the desktop app</a>
        </div>
        <div className="mt-3 text-xs leading-5 text-fg-muted">Already have Devvy? <ConnectLocalButton label="Use Devvy on this computer" /> from this page.</div>
        {accountsAvailable && (
          <div className="mt-4 border-t border-line pt-4">
            <div className="mb-2 text-xs leading-5 text-fg-muted">Want to try it first? Sign in for a few free runs on our servers (your file is uploaded for those runs).</div>
            <AccountForm kind={kind} onKind={setKind} />
          </div>
        )}
      </div>
    </div>
  );
}

/** The web app on a company server: its tools run there for signed-in people. */
function CompanyGate({ what }: { what: string }) {
  const status = useCompany((s) => s.status);
  return (
    <div className="flex h-full min-h-0 items-start justify-center overflow-auto p-6 scroll-thin sm:items-center">
      <div className="w-full max-w-[400px] rounded-2xl border border-line bg-panel p-5 shadow-sm" data-testid="hosted-gate" data-reach="company">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><Icon name="Building2" size={18} /></div>
        <h2 className="mt-3 text-[15px] font-semibold text-fg">Sign in to use {what}</h2>
        <p className="mt-1.5 text-xs leading-5 text-fg-muted">
          {what} runs on your company's server. Sign in with your work account: your favourites, collections and settings are kept for you there too.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" size="md" disabled={status === 'checking'} onClick={() => void companySignIn()}><Icon name="LogIn" size={13} />Sign in</Button>
        </div>
        {status === 'offline' && <p className="mt-3 text-xs text-warn">The server did not answer. Check your network and reload.</p>}
      </div>
    </div>
  );
}

const btnPrimary = 'inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-accent-fg hover:brightness-110';

/** For tools that work with the visitor's own computer or accounts: free, but not on a web page. */
function DesktopOnlyGate({ what }: { what: string }) {
  return (
    <div className="flex h-full min-h-0 items-start justify-center overflow-auto p-6 scroll-thin sm:items-center">
      <div className="w-full max-w-[400px] rounded-2xl border border-line bg-panel p-5 shadow-sm" data-testid="hosted-gate" data-reach="desktop">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><Icon name="Monitor" size={18} /></div>
        <h2 className="mt-3 text-[15px] font-semibold text-fg">{what} runs in the desktop app</h2>
        <p className="mt-1.5 text-xs leading-5 text-fg-muted">
          It works with things on your computer and with your own accounts, which a web page cannot reach.
          {' '}It is free in the desktop app and in VS Code.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer" className={btnPrimary}><Icon name="Download" size={13} />Get the desktop app or VS Code extension</a>
        </div>
        <div className="mt-3 text-xs leading-5 text-fg-muted">Already have Devvy? <ConnectLocalButton label="Use Devvy on this computer" /> from this page.</div>
      </div>
    </div>
  );
}

/** Top-bar entry point: Sign in, or the signed-in address with Sign out. */
export function AccountButton() {
  const user = useAccount((s) => s.user);
  const set = useAccount((s) => s.set);
  // No accounts yet (and none needed: every tool here is free without one), so no Sign in button.
  if (!HOSTED || (!accountsAvailable && !user)) return null;
  if (user) {
    return (
      <span className="flex items-center gap-1">
        <span className="hidden max-w-[160px] truncate text-2xs text-fg-subtle lg:block" title={user.email}>{user.email}</span>
        <IconButton label="Sign out" icon="LogOut" onClick={() => void signOut()} />
      </span>
    );
  }
  return <Button variant="ghost" aria-label="Sign in" onClick={() => set({ dialog: 'signin' })} className="max-sm:w-7 max-sm:px-0"><Icon name="UserRound" size={13} /><span className="hidden sm:inline">Sign in</span></Button>;
}

function AccountDialog() {
  const dialog = useAccount((s) => s.dialog);
  const set = useAccount((s) => s.set);
  return (
    <Dialog.Root open={!!dialog} onOpenChange={(v) => { if (!v) set({ dialog: null }); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-[71] w-[min(400px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-panel p-5 shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="flex items-start justify-between">
            <Dialog.Title className="text-[15px] font-semibold text-fg">{dialog === 'signin' ? 'Sign in to Devvy Studio' : 'Create a free account'}</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <p className="mb-4 mt-1 text-xs leading-5 text-fg-muted">An account adds the tools that run on our servers, saved workflows and cloud sync. You never need one for in-browser tools.</p>
          {dialog && <AccountForm kind={dialog} onKind={(k) => set({ dialog: k })} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** At most once a week, after heavy use, and only right after opening a tool. Dismissible. */
function Nudge() {
  const show = useAccount((s) => s.nudge);
  if (!show) return null;
  return (
    <div role="status" className="fixed bottom-9 right-4 z-[60] w-[min(360px,calc(100vw-32px))] rounded-xl border border-line bg-panel p-4 shadow-pop animate-in fade-in-0 slide-in-from-bottom-2">
      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><Icon name="Monitor" size={16} /></div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-fg">Using Devvy a lot?</div>
          <p className="mt-1 text-xs leading-5 text-fg-muted">The desktop app runs every tool on your computer, works offline and opens instantly. Free, with every tool.</p>
          <div className="mt-2.5 flex gap-2">
            <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer" onClick={dismissNudge} className="inline-flex h-7 items-center rounded-md bg-accent px-2.5 text-xs font-medium text-accent-fg hover:brightness-110">Get the desktop app</a>
          </div>
        </div>
        <IconButton label="Dismiss" icon="X" onClick={dismissNudge} />
      </div>
    </div>
  );
}

/** Mounted beside the app in hosted builds (main.tsx). */
export function HostedChrome() {
  if (!HOSTED) return null;
  return <Tooltip.Provider delayDuration={350}><AccountDialog /><Nudge /><LocalEngineDialog /></Tooltip.Provider>;
}

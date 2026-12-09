/**
 * "Use Devvy on this computer" (platform/localEngine.ts): the hosted web app's dialog, status-bar
 * chip and connect button; and, in the desktop app and VS Code, the "Connected websites" list.
 */
import { useEffect, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button, Icon, IconButton } from '~/components/ui';
import { cn } from '~/lib/util';
import { HOSTED } from '~/platform/hosted';
import { engineInfo } from '~/platform/engine';
import {
  DOWNLOAD_PAGE, LOCAL_HELP_URL, browserGatesLoopback, browserKind, browserSupported, cancelPairing, disconnectLocal, openLocalDialog,
  startPairing, useLocalEngine, type BrowserKind,
} from '~/platform/localEngine';
import { listPaired, revokePaired, type PairedSite } from '~/platform/pairPrompt';

const site = () => (typeof window !== 'undefined' ? window.location.host : 'this website');
const linkPrimary = 'inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-accent-fg hover:brightness-110';

/** "Connect Devvy on this computer": for messages about tools that need the user's computer. */
export function ConnectLocalButton({ className, label = 'Connect Devvy on this computer' }: { className?: string; label?: string }) {
  if (!HOSTED) return null;
  return (
    <button type="button" onClick={openLocalDialog} data-testid="connect-local"
      className={cn('inline-flex items-center gap-1 font-medium text-accent underline-offset-2 hover:underline', className)}>
      <Icon name="Laptop" size={12} />{label}
    </button>
  );
}

/** Status bar (hosted only): connect, "This computer", or "not running". */
export function LocalEngineChip() {
  const status = useLocalEngine((s) => s.status);
  if (!HOSTED) return null;
  const base = 'flex shrink-0 items-center gap-1 rounded px-1 hover:bg-hover hover:text-fg';
  if (status === 'connected') {
    return <button type="button" onClick={openLocalDialog} className={cn(base, 'text-ok')} data-testid="local-chip" title="Tools run on this computer, through Devvy: nothing is uploaded"><Icon name="Laptop" size={11} />This computer</button>;
  }
  if (status === 'offline') {
    return <button type="button" onClick={openLocalDialog} className={cn(base, 'text-warn')} data-testid="local-chip" title="Heavy tools use the public server until it is back"><Icon name="Laptop" size={11} />Devvy on this computer is not running</button>;
  }
  if (status === 'checking') return <span className={base}><Icon name="LoaderCircle" size={11} className="animate-spin" />Checking this computer</span>;
  return <button type="button" onClick={openLocalDialog} className={base} data-testid="local-chip"><Icon name="Laptop" size={11} />Use Devvy on this computer</button>;
}

/** "VS Code", "the Devvy desktop app": who started the engine that answered (hello's owner). */
export function ownerName(owner: string | null): string | null {
  return owner === 'vscode' ? 'VS Code' : owner === 'desktop' ? 'the Devvy desktop app' : null;
}

/** How to let this site reach apps on this computer, in this browser (docs/guide/web-app-local.md). */
export function allowSteps(kind: BrowserKind, host: string = site()): ReactNode {
  const b = (t: string) => <b className="text-fg">{t}</b>;
  if (kind === 'brave') {
    return <>Brave blocks websites from reaching apps on this computer unless you allow it. Open {b('brave://settings/content/localhostAccess')} (copy it into the address bar), add {b(host)} under {b('Allowed')}, then choose {b('Check again')}.</>;
  }
  if (kind === 'firefox') {
    return <>Click the permissions icon at the left of the address bar, remove {b('Blocked')} next to {b('Access other apps and services on this device')} (or the local network), then choose {b('Check again')} and {b('Allow')} when Firefox asks.</>;
  }
  const name = kind === 'edge' ? 'Edge' : kind === 'opera' ? 'Opera' : 'Your browser';
  return <>{name} asks before a website may reach apps on this computer. Click the site icon at the left of the address bar, open {b('Site settings')}, set {b('Local network access')} (in newer versions {b('Apps on this device')} or {b('Loopback network')}) to {b('Allow')}, then choose {b('Check again')}.</>;
}

function Steps() {
  return (
    <ul className="mt-3 space-y-1.5 text-xs leading-5 text-fg-muted">
      <li className="flex gap-2"><Icon name="Monitor" size={13} className="mt-1 shrink-0 text-accent" />Needs the Devvy desktop app, or VS Code with the Devvy extension, running on this computer.</li>
      <li className="flex gap-2"><Icon name="ShieldCheck" size={13} className="mt-1 shrink-0 text-accent" />You allow it once, in Devvy, after checking a code. Your browser may also ask to let this site reach apps on this device: allow that too.</li>
      <li className="flex gap-2"><Icon name="Lock" size={13} className="mt-1 shrink-0 text-accent" />Requests, gRPC, SSH, Docker, scripts and heavy tools then run on this computer, and nothing is uploaded.</li>
      <li className="flex gap-2"><Icon name="Unplug" size={13} className="mt-1 shrink-0 text-accent" />Disconnect any time, here or in Devvy's Settings.</li>
    </ul>
  );
}

function Body() {
  const s = useLocalEngine();
  const [busy, setBusy] = useState(false);
  const connect = () => { void startPairing(); };

  // Tools read the backend address when they load: reload so every one of them uses this computer.
  useEffect(() => {
    if (s.phase !== 'allowed') return;
    const t = setTimeout(() => window.location.reload(), 1500);
    return () => clearTimeout(t);
  }, [s.phase]);

  if (!browserSupported()) {
    return (
      <div data-testid="local-unsupported">
        <p className="text-xs leading-5 text-fg-muted">Safari (and every browser on iPhone and iPad) does not let web pages reach apps on your computer, so this does not work here, even when Devvy is running. Open this page in Chrome, Edge or Firefox, or use Devvy in the desktop app or in VS Code.</p>
        <div className="mt-4"><a href={DOWNLOAD_PAGE} target="_blank" rel="noreferrer" className={linkPrimary}><Icon name="Download" size={13} />Get the desktop app</a></div>
      </div>
    );
  }
  if (s.phase === 'allowed') {
    return <div className="flex items-center gap-2 text-xs text-ok" role="status" data-testid="local-allowed"><Icon name="CircleCheck" size={15} />Connected. Reloading so every tool uses this computer…</div>;
  }
  if (s.phase === 'waiting' && s.code) {
    return (
      <div role="status" data-testid="local-waiting">
        {ownerName(s.owner) && <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ok" data-testid="local-owner"><Icon name="CircleCheck" size={13} />Found Devvy running in {s.owner === 'vscode' ? 'VS Code' : 'the desktop app'}</p>}
        <p className="text-xs leading-5 text-fg-muted">Devvy on this computer is asking you to allow <b className="text-fg">{site()}</b>. Check that it shows this code, then choose <b className="text-fg">Allow</b>.</p>
        <div className="my-4 rounded-xl border border-accent/30 bg-accent/[0.07] py-4 text-center font-mono text-[28px] font-semibold tracking-[0.18em] text-fg" data-testid="pair-code">{s.code}</div>
        <div className="flex items-center gap-2 text-2xs text-fg-subtle"><Icon name="LoaderCircle" size={12} className="animate-spin" />Waiting for your answer in {ownerName(s.owner) ?? 'the Devvy desktop app or VS Code'}</div>
      </div>
    );
  }
  if (s.phase === 'finding') {
    const asks = s.access === 'prompt' || (s.access === 'unknown' && browserGatesLoopback());
    return (
      <div role="status" data-testid="local-finding">
        <div className="flex items-center gap-2 text-xs text-fg-muted"><Icon name="LoaderCircle" size={14} className="animate-spin" />Looking for Devvy on this computer…</div>
        {asks && <p className="mt-2 text-xs leading-5 text-fg-muted" data-testid="local-browser-asks">If your browser asks whether <b className="text-fg">{site()}</b> may access other apps and services on this device (or your local network), choose <b className="text-fg">Allow</b>.</p>}
      </div>
    );
  }
  if (s.status === 'connected' && s.phase === 'idle') {
    return (
      <div data-testid="local-connected">
        <p className="flex items-center gap-1.5 text-xs font-medium text-ok"><Icon name="CircleCheck" size={14} />Connected to Devvy on this computer</p>
        <p className="mt-1.5 text-xs leading-5 text-fg-muted">Every tool, heavy ones included, runs on this computer through Devvy. Nothing is uploaded.</p>
        <div className="mt-4"><Button variant="outline" disabled={busy} onClick={async () => { setBusy(true); await disconnectLocal(); setBusy(false); window.location.reload(); }}><Icon name="Unplug" size={13} />Disconnect</Button></div>
      </div>
    );
  }
  const kind = browserKind();
  // Nothing answered, and this browser may have refused before anything was sent: say both.
  const maybeBlocked = s.phase === 'not-found' && s.access !== 'granted' && browserGatesLoopback(undefined, kind);
  const problem = s.phase === 'blocked'
    ? s.access === 'prompt'
      ? <span data-testid="local-blocked"><b className="text-fg">Your browser did not let {site()} reach apps on this computer</b>: its question was closed without Allow. Choose <b className="text-fg">Check again</b> and choose <b className="text-fg">Allow</b> when your browser asks (a box near the address bar). If it does not ask: {allowSteps(kind)}</span>
      : <span data-testid="local-blocked"><b className="text-fg">Your browser blocked {site()} from reaching apps on this computer</b>, so it cannot see Devvy even when it is running. {allowSteps(kind)}</span>
    : s.phase === 'not-found' && maybeBlocked
    ? <span data-testid="local-not-found">Devvy did not answer on this computer. <b className="text-fg">If the Devvy desktop app or VS Code with the Devvy extension is running</b>, your browser may be blocking this site from reaching it: {allowSteps(kind)} Not running? Start it, then choose Check again. Not installed yet? <a className="text-accent underline" href={DOWNLOAD_PAGE} target="_blank" rel="noreferrer">Download Devvy</a>.</span>
    : s.phase === 'not-found'
    ? <span data-testid="local-not-found">Devvy is not running on this computer. Start the Devvy desktop app (or VS Code with the Devvy extension), then choose Check again. Not installed yet? <a className="text-accent underline" href={DOWNLOAD_PAGE} target="_blank" rel="noreferrer">Download Devvy</a>.</span>
    : s.phase === 'denied' ? `The connection was not allowed in ${ownerName(s.owner) ?? 'Devvy'}. Choose Try again to ask again.`
    : s.phase === 'expired' ? `Nobody answered in time. Try again, and answer the question in ${ownerName(s.owner) ?? 'Devvy'}.`
    : s.phase === 'error' ? s.error
    : s.status === 'offline' ? 'Devvy on this computer is not running. Until it is, heavy tools use the public server and tools that need your computer wait for it.'
    : s.revoked ? 'This browser was disconnected from Devvy on this computer.' : null;
  return (
    <div>
      {problem && <div className="mb-3 rounded-lg border border-warn/30 bg-warn/[0.07] p-2.5 text-xs leading-5 text-fg-muted" role="alert" data-testid="local-problem">{problem}</div>}
      <p className="text-xs leading-5 text-fg-muted">Let this page use the Devvy engine on your own computer, like the desktop app does.</p>
      <Steps />
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {s.status === 'offline'
          ? <Button variant="outline" onClick={async () => { await disconnectLocal(); }}><Icon name="Unplug" size={13} />Forget this computer</Button>
          : <Button variant="primary" onClick={connect} data-testid="local-connect"><Icon name="Laptop" size={13} />{s.phase === 'idle' ? 'Connect' : s.phase === 'not-found' || s.phase === 'blocked' ? 'Check again' : 'Try again'}</Button>}
        <a href={DOWNLOAD_PAGE} target="_blank" rel="noreferrer" className="text-2xs text-fg-subtle hover:text-fg hover:underline">Get the desktop app</a>
        <a href={LOCAL_HELP_URL} target="_blank" rel="noreferrer" className="text-2xs text-fg-subtle hover:text-fg hover:underline" data-testid="local-help">Trouble connecting?</a>
      </div>
    </div>
  );
}

/** The pairing dialog (hosted only), mounted with the hosted chrome. */
export function LocalEngineDialog() {
  const open = useLocalEngine((s) => s.dialog);
  const set = useLocalEngine((s) => s.set);
  if (!HOSTED) return null;
  return (
    <Dialog.Root open={open} onOpenChange={(v) => { if (!v) { set({ dialog: false }); if (useLocalEngine.getState().phase !== 'allowed') cancelPairing(); } }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined} data-testid="local-dialog" className="fixed left-1/2 top-1/2 z-[71] w-[min(440px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-panel p-5 shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="mb-3 flex items-start justify-between">
            <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold text-fg"><Icon name="Laptop" size={16} className="text-accent" />Use Devvy on this computer</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <Body />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Settings in the hosted web app. */
export function HostedLocalRow() {
  const status = useLocalEngine((s) => s.status);
  if (!HOSTED) return null;
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="text-xs font-medium text-fg">Devvy on this computer</div>
        <div className="truncate text-2xs text-fg-subtle">{status === 'connected' ? 'Connected: tools run on this computer' : status === 'offline' ? 'Paired, but not running now' : 'Run every tool on your own computer, through the desktop app or VS Code'}</div>
      </div>
      <Button onClick={openLocalDialog}><Icon name="Laptop" size={13} />{status === 'connected' || status === 'offline' ? 'Manage' : 'Connect'}</Button>
    </div>
  );
}

const when = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** Desktop app and VS Code Settings: websites allowed to use this computer's engine. */
export function ConnectedWebsites() {
  const [list, setList] = useState<PairedSite[] | null>(null);
  const [error, setError] = useState('');
  const load = () => listPaired().then((l) => { setList(l); setError(''); }).catch((e) => setError((e as Error).message));
  useEffect(() => { if (!HOSTED && engineInfo()?.key) void load(); }, []);
  if (HOSTED || !engineInfo()?.key) return null;
  return (
    <div data-testid="connected-websites">
      <div className="text-xs font-medium text-fg">Connected websites</div>
      <div className="text-2xs text-fg-subtle">Websites you allowed to use Devvy on this computer. A connection unused for 90 days ends by itself.</div>
      {error && <div className="mt-1.5 text-2xs text-warn">{error}</div>}
      {list && list.length === 0 && <div className="mt-1.5 text-2xs text-fg-subtle">None.</div>}
      {list && list.length > 0 && (
        <ul className="mt-1.5 divide-y divide-line rounded-lg border border-line">
          {list.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 px-2.5 py-1.5">
              <div className="min-w-0">
                <div className="truncate text-xs text-fg">{t.origin.replace(/^https?:\/\//, '')} <span className="text-fg-subtle">· {t.label}</span></div>
                <div className="text-2xs text-fg-subtle">Allowed {when(t.created)} · last used {when(t.last_used)}</div>
              </div>
              <Button variant="danger" onClick={async () => { try { await revokePaired(t.id); } catch (e) { setError((e as Error).message); } void load(); }}>Disconnect</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

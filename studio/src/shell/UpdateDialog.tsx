/**
 * The update dialog of the desktop app: what's new, then "Update now" downloads this computer's
 * installer (checked against the release's sha256) and installs it (platform/version.ts,
 * src-tauri/src/appupdate.rs). A version already downloaded in the background (Settings, About,
 * "Automatic") only has to be installed: "Restart to update". Loaded only when opened.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { Button, Icon, IconButton } from '~/components/ui';
import { copyText } from '~/lib/util';
import { openExternal } from '~/platform/host';
import { productName } from '~/platform/edition';
import { APP_VERSION, installLabel, useUpdate, type Outcome } from '~/platform/version';

const MB = 1024 * 1024;
const size = (n?: number) => (n ? `${(n / MB).toFixed(n < 10 * MB ? 1 : 0)} MB` : '');

/** The notes are short Markdown (desktop/WHATSNEW.md, by way of the release feed): paragraphs, "- " bullets and **bold**. */
function Notes({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') && p.endsWith('**') ? <strong key={i} className="font-medium text-fg">{p.slice(2, -2)}</strong> : p));
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-fg-muted">
      {lines.map((l, i) => (l.startsWith('- ')
        ? <div key={i} className="flex gap-2"><span aria-hidden className="text-fg-subtle">•</span><span>{inline(l.slice(2))}</span></div>
        : <p key={i} className={i === 0 ? 'font-medium text-fg' : undefined}>{inline(l.replace(/^#+\s*/, ''))}</p>))}
    </div>
  );
}

function Done({ outcome }: { outcome: Outcome }) {
  const name = productName();
  if (outcome.kind === 'restarting') {
    return <p className="text-xs text-fg-muted">{name} closes now, installs {outcome.version} and opens again by itself. Your tabs and settings are kept.</p>;
  }
  if (outcome.platform.startsWith('macos')) {
    return (
      <div className="space-y-2 text-xs text-fg-muted">
        <p>The new version is downloaded and its disk image is open in Finder.</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Quit {name} (⌘Q).</li>
          <li>In the Finder window, drag <strong className="text-fg">{name}</strong> onto <strong className="text-fg">Applications</strong>, then choose <strong className="text-fg">Replace</strong>.</li>
          <li>Open {name} from Applications. If macOS says it cannot check the app, right-click it and choose Open (or System Settings, Privacy &amp; Security, Open Anyway).</li>
        </ol>
        <p className="break-all text-2xs text-fg-subtle">Saved at {outcome.path}</p>
      </div>
    );
  }
  const cmd = `sudo apt install '${outcome.path.replace(/'/g, `'\\''`)}'`;
  return (
    <div className="space-y-2 text-xs text-fg-muted">
      <p>The new version is downloaded and opened in your software installer: choose Install (or Update), then restart {name}.</p>
      <p>If nothing opened, install it from a terminal:</p>
      <div className="flex items-center gap-1.5 rounded-md bg-raised px-2 py-1.5 font-mono text-2xs text-fg">
        <span className="min-w-0 flex-1 break-all">{cmd}</span>
        <IconButton label="Copy" icon="Copy" onClick={() => void copyText(cmd, 'Command copied')} />
      </div>
    </div>
  );
}

export default function UpdateDialog() {
  const { available, dialogOpen, openDialog, phase, progress, error, outcome, install, cancel, ready, readyOnQuit } = useUpdate();
  if (!available) return null;
  const have = ready === available.version;
  const installing = phase === 'installing';
  const pct = progress?.total ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : null;
  const busy = phase === 'downloading';
  return (
    <Dialog.Root open={dialogOpen} onOpenChange={openDialog}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/40 animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-[81] w-[min(520px,94vw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="flex h-11 items-center justify-between border-b border-line pl-4 pr-2">
            <Dialog.Title className="text-[13px] font-semibold">{productName()} {available.version}</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <div className="max-h-[70vh] space-y-4 overflow-auto p-4 scroll-thin">
            <p className="text-2xs text-fg-subtle">You have {APP_VERSION}.{available.released ? ` Released ${available.released}.` : ''}{available.installer?.size ? ` Download ${size(available.installer.size)}.` : ''}</p>
            {outcome ? <Done outcome={outcome} /> : <>
              <div>
                <div className="eyebrow mb-2">What's new</div>
                {available.notes ? <Notes text={available.notes} /> : <p className="text-xs text-fg-muted">Fixes and improvements.</p>}
              </div>
              {busy && (
                <div className="space-y-1.5" role="status" aria-live="polite">
                  <div className="h-1.5 overflow-hidden rounded-full bg-raised">
                    <div className={pct === null ? 'h-full w-1/3 animate-pulse rounded-full bg-accent' : 'h-full rounded-full bg-accent transition-[width]'} style={pct === null ? undefined : { width: `${pct}%` }} />
                  </div>
                  <div className="text-2xs text-fg-subtle">Downloading{pct === null ? '…' : ` ${pct}%`}{progress?.done ? ` · ${size(progress.done)}${progress.total ? ` of ${size(progress.total)}` : ''}` : ''}</div>
                </div>
              )}
              {installing && <div className="flex items-center gap-1.5 text-2xs text-fg-subtle" role="status" aria-live="polite"><Icon name="Loader2" size={12} className="animate-spin" />Checking the download and starting the install…</div>}
              {have && !busy && !installing && phase !== 'error' && (
                <p className="rounded-md bg-raised px-2.5 py-2 text-xs text-fg-muted" data-testid="update-ready">
                  {available.version} is downloaded and checked.{readyOnQuit ? ` It is installed when you choose ${installLabel(available)}, or when you quit ${productName()}.` : ` Choose ${installLabel(available)} to install it.`}
                </p>
              )}
              {phase === 'error' && error && <p role="alert" className="rounded-md bg-danger/10 px-2.5 py-2 text-xs text-danger">{error}</p>}
            </>}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2.5">
            <Button variant="ghost" onClick={() => void openExternal(available.url)}><Icon name="ExternalLink" size={13} />Release page</Button>
            <span className="flex gap-1.5">
              {outcome ? <Button onClick={() => openDialog(false)}>Close</Button> : installing ? <Button disabled>Installing…</Button> : busy
                ? <Button onClick={cancel}>Cancel</Button>
                : <>
                  <Button variant="ghost" onClick={() => openDialog(false)}>Later</Button>
                  <Button variant="primary" onClick={() => void install()}><Icon name="Download" size={13} />{phase === 'error' ? 'Try again' : have ? installLabel(available) : 'Update now'}</Button>
                </>}
            </span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

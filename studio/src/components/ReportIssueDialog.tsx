/**
 * "Report an issue" for the tool on screen (ToolFrame's link, bottom right of every tool).
 *
 * A short form: what went wrong, and whether to include the tool's last error (redacted,
 * platform/toolErrors.ts) and a screenshot of the tool's area. Submitting opens a pre-filled
 * GitHub issue in the browser (platform/report.ts). GitHub cannot take an image through a link, so
 * the screenshot goes to the clipboard (and can be saved) for the user to paste. Nothing is sent
 * automatically. Loaded only when the link is clicked.
 */
import { useId, useState, type RefObject } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button, Icon, IconButton } from './ui';
import { reportLink, reportWhere } from './ReportButton';
import { describeWhere } from '~/platform/report';
import { lastToolError } from '~/platform/toolErrors';
import { openExternal } from '~/platform/host';
import { saveFileAs } from '~/platform/files';

export interface ReportTarget { id: string; name: string }

/** A PNG of `el` as it looks now (html-to-image, loaded on first use). */
export async function captureTool(el: HTMLElement): Promise<Blob> {
  const { toBlob } = await import('html-to-image');
  // The tool's area is see-through: paint it with the first background behind it (the panel's).
  let bg = '';
  for (let n: HTMLElement | null = el; n && !bg; n = n.parentElement) {
    const c = getComputedStyle(n).backgroundColor;
    if (c && c !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(c)) bg = c;
  }
  const blob = await toBlob(el, { cacheBust: false, pixelRatio: Math.min(2, window.devicePixelRatio || 1), backgroundColor: bg || undefined });
  if (!blob) throw new Error('The screenshot could not be made.');
  return blob;
}

/** Put a PNG on the clipboard. False when this browser or editor cannot (the user can save it instead). */
export async function copyImage(png: Blob): Promise<boolean> {
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    return true;
  } catch { return false; }
}

const fileName = (tool: ReportTarget) => `devvy-${tool.id.replace(/[^\w-]+/g, '-')}-issue.png`;

type Done = { shot: Blob | null; copied: boolean; shotError?: string };

export default function ReportIssueDialog({ tool, area, open, onOpenChange }: {
  tool: ReportTarget; area: RefObject<HTMLElement | null>; open: boolean; onOpenChange: (v: boolean) => void;
}) {
  const ids = useId();
  // Read when the dialog opens: the last error this tool showed (already redacted).
  const [lastError] = useState(() => lastToolError(tool.id)?.message ?? '');
  const [message, setMessage] = useState('');
  const [withError, setWithError] = useState(!!lastError);
  const [withShot, setWithShot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  const submit = async () => {
    setBusy(true);
    let shot: Blob | null = null, copied = false, shotError: string | undefined;
    if (withShot && area.current) {
      try { shot = await captureTool(area.current); copied = await copyImage(shot); }
      catch (e) { shotError = (e as Error)?.message || 'The screenshot could not be made.'; }
    }
    const url = reportLink(withError ? lastError : '', tool, { message, screenshot: !!shot });
    try { await openExternal(url); } catch { /* the editor or browser refused: the link is shown below */ }
    setBusy(false);
    if (withShot) setDone({ shot, copied, shotError });
    else onOpenChange(false);
  };

  const where = describeWhere(reportWhere());
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/40 animate-in fade-in-0" />
        <Dialog.Content aria-describedby={`${ids}-what`} data-testid="report-issue-dialog"
          className="fixed left-1/2 top-1/2 z-[81] flex max-h-[90vh] w-[min(460px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
            <Dialog.Title className="truncate text-[13px] font-semibold">Report an issue with {tool.name}</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          {done ? (
            <div className="space-y-3 overflow-auto p-4 text-xs text-fg-muted scroll-thin">
              <p className="text-fg">The new issue is open in your browser. Check it, then submit it on GitHub.</p>
              {done.shot && done.copied && <p role="status" className="flex items-start gap-1.5"><Icon name="ClipboardCheck" size={14} className="mt-px shrink-0 text-accent" />The screenshot is on your clipboard. Paste the screenshot into the issue (Ctrl+V, or Cmd+V on a Mac).</p>}
              {done.shot && !done.copied && <p role="status">The screenshot could not be copied here. Save it, then drag it into the issue.</p>}
              {!done.shot && <p role="alert">{done.shotError ?? 'The screenshot could not be made.'} You can attach one yourself.</p>}
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                {done.shot && <Button onClick={() => { void saveFileAs(fileName(tool), done.shot!, [{ description: 'PNG image', extensions: ['png'], mime: 'image/png' }]).catch(() => undefined); }}><Icon name="Download" size={13} />Save image</Button>}
                <Button variant="primary" onClick={() => onOpenChange(false)}>Done</Button>
              </div>
            </div>
          ) : (
            <form className="space-y-3 overflow-auto p-4 scroll-thin" onSubmit={(e) => { e.preventDefault(); if (!busy) void submit(); }}>
              <label className="block text-xs font-medium text-fg" htmlFor={`${ids}-msg`}>What went wrong?</label>
              <textarea id={`${ids}-msg`} value={message} onChange={(e) => setMessage(e.target.value)} rows={4} autoFocus
                placeholder="What did you do, what did you expect, and what happened instead?"
                className="block w-full resize-y rounded-md border border-line bg-raised px-2.5 py-2 text-xs text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none" />
              <label className="flex items-start gap-2 text-xs text-fg">
                <input type="checkbox" checked={withError} disabled={!lastError} onChange={(e) => setWithError(e.target.checked)} className="mt-0.5 accent-[rgb(var(--accent))]" />
                <span className="min-w-0">Include error details
                  <span className="block text-2xs text-fg-subtle">{lastError ? 'The last error this tool showed, with paths, addresses and keys taken out.' : 'This tool has shown no error.'}</span>
                </span>
              </label>
              {lastError && withError && <pre data-testid="report-error-preview" className="max-h-24 overflow-auto whitespace-pre-wrap break-words rounded-md bg-raised p-2 font-mono text-2xs text-fg-muted scroll-thin">{lastError}</pre>}
              <label className="flex items-start gap-2 text-xs text-fg">
                <input type="checkbox" checked={withShot} onChange={(e) => setWithShot(e.target.checked)} className="mt-0.5 accent-[rgb(var(--accent))]" />
                <span className="min-w-0">Include a screenshot of this tool
                  <span className="block text-2xs text-fg-subtle">It may show your data. It is copied to your clipboard for you to paste, never uploaded.</span>
                </span>
              </label>
              <p id={`${ids}-what`} className="rounded-md border border-line p-2 text-2xs text-fg-subtle">
                Opens a new GitHub issue in your browser with: the tool ({tool.name}), the Devvy version, where it runs ({where}), your message{withError && lastError ? ' and the error details' : ''}. No inputs or files. Nothing is sent until you submit it on GitHub.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Dialog.Close asChild><Button>Cancel</Button></Dialog.Close>
                <Button type="submit" variant="primary" disabled={busy}><Icon name="ExternalLink" size={13} />{busy ? 'Opening…' : 'Open GitHub issue'}</Button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

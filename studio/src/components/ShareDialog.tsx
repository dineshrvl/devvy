/**
 * Share: a tool, Devvy itself, or a result (platform/share.ts for the links and messages).
 *
 * Nothing leaves the device until the user picks where to share, and then only what the preview
 * shows: the message (editable) and the link. A result is read only when "A result" is chosen. Small
 * text results go in the message; larger ones can go as a link whose data sits in the URL fragment
 * (platform/shareLink.ts), or be saved as a file. When the content looks private (keys, emails, card
 * numbers…: platform/shareSensitive.ts) a warning says so, with "Redact first".
 *
 * Loaded only when Share is clicked (a lazy chunk, out of app-main).
 */
import { useEffect, useId, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { toast } from 'sonner';
import { Button, Icon, IconButton, Segmented } from './ui';
import type { Output } from '~/core/types';
import { audienceDef } from '~/core/audiences';
import { useStore } from '~/state/store';
import { inHost, openExternal, request } from '~/platform/host';
import { saveFileAs } from '~/platform/files';
import { noteShareOpened } from '~/platform/usage';
import { toCsv } from '~/lib/util';
import {
  byteLength, devvyLink, devvyMessage, fitsInline, INLINE_LIMIT, MAX_LINK, resultLinkMessage, resultMessage,
  shareAction, TARGETS, toolLink, toolMessage, type ShareTarget,
} from '~/platform/share';
import { packShareLink, RESULT_LINKS, type SharePayload } from '~/platform/shareLink';
import { findSensitive, redactForShare, type Sensitive } from '~/platform/shareSensitive';

export type ShareKind = 'tool' | 'devvy' | 'result';
export interface ShareTool { id: string; name: string }
/** What a tool can share as a result: its output, and the input that makes it (for a link). */
export interface ShareResultSource {
  /** The mode (or screen) slug the input belongs to. */
  slug: string;
  output?: Output;
  /** Text inputs by id. */
  input: Record<string, string>;
  /** Options by id (secret ones already left out). */
  opt: Record<string, string | number | boolean>;
  /** The input includes files, which a link cannot carry. */
  hasFiles: boolean;
}

/** The text of an output, or null when it is not text (images, media, files). */
export function outputText(o: Output | undefined): string | null {
  if (!o) return null;
  switch (o.kind) {
    case 'code': return o.value;
    case 'kv': return o.rows.map((r) => `${r.label}: ${r.value}`).join('\n');
    case 'table': return toCsv(o.columns, o.rows);
    case 'html': return o.source ?? null;
    case 'multi': {
      const parts = o.parts.map((p) => ({ title: p.title, text: outputText(p.output) })).filter((p) => p.text !== null);
      return parts.length ? parts.map((p) => (o.parts.length > 1 ? `${p.title}\n${p.text}` : p.text)).join('\n\n') : null;
    }
    default: return null;
  }
}

/** Open a share link: through the editor in VS Code (it checks the host), the desktop app's opener, or the browser. */
export async function openShareLink(url: string): Promise<void> {
  if (inHost()) { await request('openShare', { url }); return; }
  if (/^https:/i.test(url) || (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window)) { await openExternal(url); return; }
  // mailto: and slack: in a browser: the browser hands them to the app that takes them.
  window.location.href = url;
}

type ResultState =
  | { step: 'none' }
  | { step: 'inline'; text: string }
  | { step: 'large'; text: string | null; payload: SharePayload | null }
  | { step: 'link'; text: string | null; payload: SharePayload; url: string }
  | { step: 'too-big'; text: string | null; length: number };

const kb = (n: number) => `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KB`;

export default function ShareDialog({ open, onOpenChange, tool, getResult, initial }: {
  open: boolean; onOpenChange: (v: boolean) => void; tool?: ShareTool;
  /** Read only when "A result" is chosen. */
  getResult?: () => ShareResultSource | null;
  initial?: ShareKind;
}) {
  const ids = useId();
  const team = useStore((s) => s.myTeam);
  const teamName = team ? audienceDef(team)?.name : undefined;
  const [kind, setKind] = useState<ShareKind>(initial ?? (tool ? 'tool' : 'devvy'));
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<ResultState>({ step: 'none' });
  const [src, setSrc] = useState<ShareResultSource | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [qrError, setQrError] = useState('');

  // Counted locally (opt-in usage counts, as the tool "share"): only that the dialog opened.
  useEffect(() => { noteShareOpened(); }, []);

  const startResult = (s: ShareResultSource | null) => {
    setSrc(s);
    if (!s) { setResult({ step: 'none' }); return; }
    const text = outputText(s.output);
    if (text !== null && text.trim() && fitsInline(text)) { setResult({ step: 'inline', text }); setMessage(resultMessage(tool?.name ?? 'tool', text)); return; }
    const payload: SharePayload | null = RESULT_LINKS && !s.hasFiles && Object.values(s.input).some((v) => v) ? { v: 1, t: s.slug, i: s.input, ...(Object.keys(s.opt).length ? { o: s.opt } : {}) } : null;
    setResult({ step: 'large', text: text && text.trim() ? text : null, payload });
    setMessage(resultLinkMessage(tool?.name ?? 'tool'));
  };

  // The message and link for the kind on screen. A result is read only now, when it is chosen.
  useEffect(() => {
    setQr(null); setQrError('');
    if (kind === 'tool' && tool) setMessage(toolMessage(tool.name));
    if (kind === 'devvy') setMessage(devvyMessage(teamName));
    if (kind === 'result') startResult(getResult?.() ?? null);
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const link = kind === 'devvy' ? devvyLink(team) : kind === 'tool' && tool ? toolLink(tool.id)
    : result.step === 'link' ? result.url : tool ? toolLink(tool.id) : devvyLink(team);
  const subject = kind === 'devvy' ? 'Devvy: free offline tools' : kind === 'tool' ? `Devvy's ${tool?.name}` : `A result from Devvy's ${tool?.name}`;
  const ready = kind !== 'result' || result.step === 'inline' || result.step === 'link';

  // What goes out, checked for private details: the result text, or the input a link carries.
  const goingOut = result.step === 'inline' ? [result.text] : result.step === 'link' ? Object.values(result.payload.i ?? {}).concat(Object.values(result.payload.o ?? {}).map(String)) : [];
  const sensitive: Sensitive | null = useMemo(() => (kind === 'result' && goingOut.length ? findSensitive(...goingOut, message) : null), [kind, result, message]); // eslint-disable-line react-hooks/exhaustive-deps

  const redactFirst = () => {
    if (result.step === 'inline') {
      const text = redactForShare(result.text);
      setResult({ step: 'inline', text });
      setMessage(redactForShare(message));
    } else if (result.step === 'link') {
      const i = Object.fromEntries(Object.entries(result.payload.i ?? {}).map(([k, v]) => [k, redactForShare(v)]));
      const payload: SharePayload = { ...result.payload, i };
      const packed = packShareLink(payload);
      setMessage(redactForShare(message));
      setResult(packed.ok ? { step: 'link', text: result.text, payload, url: packed.url } : { step: 'too-big', text: result.text, length: packed.length });
    }
  };

  const asLink = () => {
    if (result.step !== 'large' || !result.payload) return;
    const packed = packShareLink(result.payload);
    setResult(packed.ok ? { step: 'link', text: result.text, payload: result.payload, url: packed.url } : { step: 'too-big', text: result.text, length: packed.length });
  };

  const saveAsFile = () => {
    const text = 'text' in result && result.text ? result.text : Object.values(src?.input ?? {}).join('\n\n');
    const name = `devvy-${(tool?.id ?? 'result').replace(/[^\w-]+/g, '-')}.txt`;
    void saveFileAs(name, text, [{ description: 'Text', extensions: ['txt'], mime: 'text/plain' }]).catch(() => undefined);
  };

  const go = async (target: ShareTarget) => {
    const a = shareAction(target, { text: message, url: link, subject });
    if (a.kind === 'unavailable') { toast.error(a.reason); return; }
    try {
      if (a.kind === 'open') { await openShareLink(a.url); return; }
      await navigator.clipboard.writeText(a.text);
      toast.success(a.toast);
      if (a.open) await openShareLink(a.open).catch(() => undefined);
    } catch { toast.error(a.kind === 'copy' ? 'Copy failed. Select the message and copy it yourself.' : 'The link could not be opened.'); }
  };

  const showQr = async () => {
    if (qr) { setQr(null); return; }
    setQrError('');
    try {
      const Q = (await import('qrcode')).default;
      setQr(await Q.toDataURL(link, { margin: 2, width: 280, errorCorrectionLevel: 'M' }));
    } catch { setQrError('This link is too long for a QR code. Copy it or share it another way.'); }
  };

  const canNative = !inHost() && typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const native = async () => {
    try { await navigator.share({ title: subject, text: message.split(link).join('').trim(), url: link }); }
    catch (e) { if ((e as Error)?.name !== 'AbortError') toast.error('The share sheet could not open. Use another option.'); }
  };

  const kinds = [
    ...(tool ? [{ value: 'tool' as const, label: 'This tool' }] : []),
    { value: 'devvy' as const, label: 'Devvy' },
    ...(getResult ? [{ value: 'result' as const, label: 'A result' }] : []),
  ];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/40 animate-in fade-in-0" />
        <Dialog.Content aria-describedby={`${ids}-note`} data-testid="share-dialog"
          className="fixed left-1/2 top-1/2 z-[81] flex max-h-[90dvh] w-[min(520px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
            <Dialog.Title className="truncate text-[13px] font-semibold">Share</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <div className="space-y-3 overflow-auto p-4 scroll-thin">
            {kinds.length > 1 && <Segmented value={kind} onChange={setKind} items={kinds} aria-label="What to share" />}

            {kind === 'result' && <ResultPart state={result} toolName={tool?.name ?? 'this tool'} hasFiles={!!src?.hasFiles}
              onLink={asLink} onSave={saveAsFile} />}

            {ready && (<>
              {sensitive && (
                <div role="alert" data-testid="share-sensitive" className="flex items-start gap-2 rounded-md border border-warn/30 bg-warn/[0.08] p-2 text-xs text-fg">
                  <Icon name="TriangleAlert" size={14} className="mt-0.5 shrink-0 text-warn" />
                  <span className="min-w-0 flex-1">This looks like it contains private details: {sensitive.kinds.slice(0, 4).join(', ')}{sensitive.kinds.length > 4 ? '…' : ''}. Check it before you share.</span>
                  <Button onClick={redactFirst}><Icon name="Eraser" size={13} />Redact first</Button>
                </div>
              )}
              <div>
                <label htmlFor={`${ids}-msg`} className="mb-1 block text-xs font-medium text-fg">Message <span className="font-normal text-fg-subtle">(edit it as you like)</span></label>
                <textarea id={`${ids}-msg`} data-testid="share-message" data-ui="textarea" value={message} onChange={(e) => setMessage(e.target.value)} rows={kind === 'result' && result.step === 'inline' ? 7 : 3}
                  className="block w-full resize-y rounded-md border border-line bg-raised px-2.5 py-2 font-sans text-xs text-fg focus:border-accent focus:outline-none" />
              </div>
              <div>
                <div className="mb-1 text-xs font-medium text-fg">Link</div>
                <div className="flex items-center gap-1">
                  <input readOnly value={link} data-testid="share-link" data-ui="input" aria-label="Link" onFocus={(e) => e.currentTarget.select()}
                    className="h-7 min-w-0 flex-1 rounded-md border border-line bg-raised px-2 font-mono text-2xs text-fg-muted" />
                  <IconButton label="Copy link" icon="Copy" onClick={() => { void go('copy'); }} />
                </div>
                {result.step === 'link' && kind === 'result' && (
                  <details className="mt-2 text-2xs text-fg-subtle" open>
                    <summary className="cursor-pointer">What the link holds ({kb(result.url.length)}, after the #, which the server never sees)</summary>
                    <pre data-testid="share-link-content" className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-raised p-2 font-mono text-fg-muted scroll-thin">{linkContent(result.payload)}</pre>
                  </details>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5 min-[360px]:grid-cols-3 sm:grid-cols-4" role="group" aria-label="Share to">
                {TARGETS.map((t) => {
                  const a = shareAction(t.id, { text: message, url: link, subject });
                  const off = a.kind === 'unavailable';
                  return (
                    <Button key={t.id} variant="soft" className="justify-start" disabled={off} title={off ? a.reason : targetHint(t.id)} onClick={() => { void go(t.id); }}>
                      <Icon name={t.icon} size={13} />{t.name}
                    </Button>
                  );
                })}
                <Button variant="soft" className="justify-start" onClick={() => { void showQr(); }} aria-pressed={!!qr}><Icon name="QrCode" size={13} />QR code</Button>
                {canNative && <Button variant="soft" className="justify-start" onClick={() => { void native(); }}><Icon name="Share" size={13} />More…</Button>}
              </div>
              {qr && <div className="flex justify-center"><img src={qr} alt={`QR code for ${link}`} width={200} height={200} className="rounded-md bg-white" /></div>}
              {qrError && <p role="status" className="text-2xs text-warn">{qrError}</p>}
            </>)}
            <p id={`${ids}-note`} className="rounded-md border border-line p-2 text-2xs text-fg-subtle">
              Nothing is sent until you choose where to share it, and then only the message and link above. Links are plain, with no tracking.
            </p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function targetHint(t: ShareTarget): string | undefined {
  if (t === 'slack') return 'Copies the message for Slack and opens Slack: paste it there';
  if (t === 'discord') return 'Copies the message: paste it in Discord';
  if (t === 'linkedin') return 'LinkedIn takes the link only: add your words there';
  return undefined;
}

function linkContent(p: SharePayload): string {
  const parts = Object.entries(p.i ?? {}).map(([k, v]) => `[${k}]\n${v}`);
  if (p.o && Object.keys(p.o).length) parts.push(`[options]\n${Object.entries(p.o).map(([k, v]) => `${k}: ${v}`).join('\n')}`);
  return parts.join('\n\n');
}

function ResultPart({ state, toolName, hasFiles, onLink, onSave }: { state: ResultState; toolName: string; hasFiles: boolean; onLink: () => void; onSave: () => void }) {
  if (state.step === 'none') return <p className="text-xs text-fg-muted">There is no result to share yet. Run {toolName} first.</p>;
  if (state.step === 'inline') return <p className="text-2xs text-fg-subtle">The result goes in the message below, exactly as shown.</p>;
  if (state.step === 'large') {
    const size = state.text ? byteLength(state.text) : 0;
    return (
      <div className="space-y-2 rounded-md border border-line p-3 text-xs text-fg-muted">
        <p>{state.text ? `This result is ${kb(size)}, too long for a message (up to ${kb(INLINE_LIMIT)}).` : 'This result is not text, so it cannot go in a message.'}</p>
        {state.payload
          ? <p>Share it as a link instead: the tool's input goes in the link, compressed, and whoever opens it gets the result on their own device. The link is checked before it opens anything, and nothing is stored on a server.</p>
          : <p>{!RESULT_LINKS ? 'Save it as a file and send the file instead.' : hasFiles ? 'Its input is a file, which a link cannot carry.' : 'There is no text input to put in a link.'}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {state.text && <Button onClick={onSave}><Icon name="FileDown" size={13} />Save as file</Button>}
          {state.payload && <Button variant="primary" onClick={onLink}><Icon name="Link" size={13} />Share as a link</Button>}
        </div>
      </div>
    );
  }
  if (state.step === 'too-big') {
    return (
      <div role="alert" className="space-y-2 rounded-md border border-line p-3 text-xs text-fg-muted">
        <p>Too big to share as a link: it would be {kb(state.length)}, and links over {kb(MAX_LINK)} break in many apps. Save it as a file and send the file instead.</p>
        <div className="flex justify-end"><Button variant="primary" onClick={onSave}><Icon name="FileDown" size={13} />Save as file</Button></div>
      </div>
    );
  }
  return null;
}

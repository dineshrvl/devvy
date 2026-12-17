/**
 * Mail Catcher: the inbox of the SMTP server the engine runs on this computer
 * (backend/studio/mail_routes.py). Point the product under test at it and read what it sent.
 *
 * The top bar is the address to send to and the listener's switch; the list is what arrived; a
 * message opens with its links and codes first, because the reason to catch a signup or a password
 * reset is to follow it. The HTML part is only ever shown inside SandboxFrame, with the body made
 * safe the way the .eml viewer does it (tools/security/_email.ts safeEmailHtml): no scripts, and
 * nothing loaded from the network, so a tracking pixel in a test message stays blank.
 *
 * The tab saves which message is open, the filter and the search (state/screenState.ts), so a copy
 * of the tab or a saved item comes back to the same place.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { useStore } from '~/state/store';
import { HOSTED } from '~/platform/hosted';
import { engineDownHint } from '~/platform/host';
import { Badge, Button, Empty, Icon, IconButton, Segmented, TextInput } from '~/components/ui';
import { Panel, PanelGroup, useNarrow } from '~/components/panels';
import { Handle } from '~/workbench/Workbench';
import { SandboxFrame } from '~/components/SandboxFrame';
import { cn, copyText, download, formatBytes } from '~/lib/util';
import { screenStart, useScreenState } from '~/state/screenState';
import { safeEmailHtml } from '~/tools/security/_email';
import { checkHeaders, linksAndCodes, mail, SMTP_SETTINGS, type MailAttachment, type MailMessage, type MailStatus, type MailSummary } from './_mailCatcher';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 1025;
const POLL_MS = 2000;
type Pane = 'found' | 'html' | 'text' | 'headers' | 'files' | 'source';

/** What a tab of the Mail Catcher saves to a collection. */
interface MailState { selected: string | null; to: string; search: string; pane: Pane; port: number }
const PANES: Pane[] = ['found', 'html', 'text', 'headers', 'files', 'source'];

function cleanStart(raw: Record<string, unknown> | undefined): Partial<MailState> {
  if (!raw) return {};
  const out: Partial<MailState> = {};
  if (typeof raw.selected === 'string') out.selected = raw.selected;
  if (typeof raw.to === 'string') out.to = raw.to;
  if (typeof raw.search === 'string') out.search = raw.search;
  if (typeof raw.pane === 'string' && PANES.includes(raw.pane as Pane)) out.pane = raw.pane as Pane;
  if (typeof raw.port === 'number' && raw.port > 0 && raw.port < 65536) out.port = raw.port;
  return out;
}

const bytes = (b64: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(b64 || '');
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** Attachments in the shape the .eml viewer's HTML cleaner takes, so cid: pictures show. */
const forHtml = (list: MailAttachment[]) => list.map((a) => ({
  filename: a.filename, type: a.content_type, size: a.size, data: bytes(a.data), contentId: a.content_id, inline: !!a.content_id,
}));

const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(); };
const people = (m: { to: string[]; envelope_to: string[] }) => (m.to.length ? m.to : m.envelope_to).join(', ');

export default function MailCatcherView({ tabId }: ToolViewProps) {
  const backendUp = useStore((s) => s.backendUp);
  const available = !HOSTED && backendUp !== false;
  const narrow = useNarrow();
  const [start] = useState(() => cleanStart(screenStart(tabId)));
  const [status, setStatus] = useState<MailStatus | null>(null);
  const [list, setList] = useState<MailSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(start.selected ?? null);
  const [message, setMessage] = useState<MailMessage | null>(null);
  const [source, setSource] = useState('');
  const [to, setTo] = useState(start.to ?? '');
  const [search, setSearch] = useState(start.search ?? '');
  const [pane, setPane] = useState<Pane>(start.pane ?? 'found');
  const [port, setPort] = useState(start.port ?? DEFAULT_PORT);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useScreenState(tabId, { selected, to, search, pane, port } satisfies MailState);

  const refresh = useCallback(async () => {
    if (!available) return;
    try {
      const [st, got] = await Promise.all([mail.status(), mail.list({ to, q: search })]);
      setStatus(st);
      setList(got.messages);
      setError('');
    } catch (e) { setError((e as Error).message); }
  }, [available, to, search]);

  useEffect(() => { void refresh(); }, [refresh]);
  // While it is listening, a message that arrives should appear without anyone pressing anything.
  useEffect(() => {
    if (!status?.running) return;
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [status?.running, refresh]);

  useEffect(() => {
    if (!selected) { setMessage(null); setSource(''); return; }
    let dropped = false;
    setSource('');
    mail.read(selected).then((m) => { if (!dropped) setMessage(m); }).catch((e) => { if (!dropped) setError((e as Error).message); });
    return () => { dropped = true; };
  }, [selected]);

  // The source is the whole message again: read it only when someone asks to see it.
  useEffect(() => {
    if (pane !== 'source' || !selected || source) return;
    let dropped = false;
    mail.raw(selected).then((b) => b.text()).then((t) => { if (!dropped) setSource(t); }).catch((e) => setError((e as Error).message));
    return () => { dropped = true; };
  }, [pane, selected, source]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); setError(''); } catch (e) { setError((e as Error).message); } finally { setBusy(false); await refresh(); }
  };

  const remove = (id: string) => act(async () => { await mail.remove(id); if (selected === id) setSelected(null); });
  const saveRaw = (m: { id: string; subject: string }) => act(async () => download(await mail.raw(m.id), `${(m.subject || m.id).replace(/[^\w .-]+/g, '_').slice(0, 60)}.eml`));

  const found = useMemo(() => (message ? linksAndCodes(message) : { links: [], codes: [] }), [message]);
  const running = !!status?.running;
  const shownPort = status?.port ?? port;
  // The engine decides where it binds (its DEVVY_MAIL_HOST setting); the screen reports what it says.
  const shownHost = status?.host ?? DEFAULT_HOST;
  const address = `${shownHost}:${shownPort}`;

  if (!available) {
    return (
      <Empty icon="MailSearch" title="The Mail Catcher runs in the engine on this computer"
        hint={<>It is an SMTP server that keeps every message instead of delivering it, so nothing leaves this computer. {HOSTED ? 'Install the desktop app or the VS Code extension to use it.' : engineDownHint()}</>} />
    );
  }

  const bar = (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-2 py-1.5">
      <div className="flex items-center gap-1.5">
        <span className={cn('h-2 w-2 rounded-full', running ? 'bg-ok' : 'bg-fg-subtle')} aria-hidden />
        <span className="font-mono text-[13px] text-fg" data-testid="mail-address">{address}</span>
        <IconButton label="Copy the address" icon="Copy" size={13} onClick={() => void copyText(address, 'Address copied')} />
      </div>
      {running ? (
        <Button onClick={() => void act(mail.stop)} disabled={busy}><Icon name="Square" size={13} />Stop</Button>
      ) : (
        <>
          <label className="text-xs text-fg-muted" htmlFor="mail-port">Port</label>
          <TextInput id="mail-port" type="number" min={0} max={65535} value={String(port)} aria-label="Port"
            className="w-20" onChange={(e) => setPort(Number(e.target.value) || 0)} />
          <Button variant="primary" onClick={() => void act(() => mail.start(port))} disabled={busy}><Icon name="Play" size={13} />Start</Button>
        </>
      )}
      <div className="min-w-0 flex-1" />
      <span className="text-2xs text-fg-subtle">{status ? `${status.messages} of ${status.limits.messages} kept · ${formatBytes(status.bytes)}` : ''}</span>
      <Button onClick={() => void act(mail.clear)} disabled={busy || !status?.messages}><Icon name="Trash2" size={13} />Clear inbox</Button>
    </div>
  );

  const settings = (
    <div className="flex shrink-0 flex-col gap-0.5 border-b border-line px-2 py-1 text-2xs text-fg-subtle">
      <div className="flex items-center gap-2">
        <Icon name="Settings2" size={12} />
        <span className="truncate font-mono">SMTP_HOST={shownHost} SMTP_PORT={shownPort} — no TLS and no auth needed, any sender and any recipient</span>
        <IconButton label="Copy the settings" icon="Copy" size={12} onClick={() => void copyText(SMTP_SETTINGS(shownHost, shownPort), 'Settings copied')} />
      </div>
      <div className="pl-[18px]">A client that cannot send without TLS can use STARTTLS here, with certificate checking turned off at its end: this certificate signed itself.</div>
    </div>
  );

  const inbox = (
    <div className="flex h-full min-h-0 flex-col border-r border-line bg-panel">
      <div className="flex shrink-0 gap-1 p-1.5">
        <TextInput value={to} aria-label="Filter by recipient" placeholder="To…" onChange={(e) => setTo(e.target.value)} />
        <TextInput value={search} aria-label="Search subject and body" placeholder="Search…" onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {list.length === 0 ? (
          <Empty icon="Inbox" title="Nothing caught yet"
            hint={running ? `Send a message to ${address} from the product you are testing.` : 'Start the listener, then send a message to it.'} />
        ) : list.map((m) => (
          <button key={m.id} type="button" data-testid="mail-item" onClick={() => setSelected(m.id)}
            className={cn('block w-full border-b border-line px-2 py-1.5 text-left hover:bg-hover', selected === m.id && 'bg-raised')}>
            <div className="flex items-baseline gap-1.5">
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg">{m.subject || '(no subject)'}</span>
              <span className="shrink-0 text-2xs text-fg-subtle">{when(m.received_at)}</span>
            </div>
            <div className="truncate text-2xs text-fg-muted">{m.from || m.envelope_from} → {people(m)}</div>
            <div className="flex items-center gap-1.5 truncate text-2xs text-fg-subtle">
              {m.attachments > 0 && <Badge>{m.attachments} file{m.attachments === 1 ? '' : 's'}</Badge>}
              <span className="truncate">{m.preview}</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );

  const panes: { value: Pane; label: string }[] = [
    { value: 'found', label: 'Links and codes' },
    ...(message?.html ? [{ value: 'html' as Pane, label: 'HTML' }] : []),
    { value: 'text', label: 'Text' },
    { value: 'headers', label: 'Headers' },
    ...(message?.attachments.length ? [{ value: 'files' as Pane, label: `Attachments (${message.attachments.length})` }] : []),
    { value: 'source', label: 'Source' },
  ];
  const shown = panes.some((p) => p.value === pane) ? pane : 'found';

  const reading = message && (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-line px-3 py-2">
        <div className="text-sm font-medium text-fg">{message.subject || '(no subject)'}</div>
        <div className="text-2xs text-fg-muted">{message.from || message.envelope_from} → {people(message)} · {when(message.received_at)} · {formatBytes(message.size)}</div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <Button onClick={() => checkHeaders(message.headers_text)}><Icon name="ShieldCheck" size={13} />Check the headers</Button>
          <Button onClick={() => void saveRaw(message)} disabled={busy}><Icon name="Download" size={13} />Download .eml</Button>
          <Button onClick={() => void remove(message.id)} disabled={busy}><Icon name="Trash2" size={13} />Delete this message</Button>
        </div>
      </div>
      <div className="shrink-0 px-3 py-1.5">
        <Segmented value={shown} onChange={setPane} items={panes} aria-label="Part of the message to show" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 pb-3">
        {shown === 'found' && (
          <div className="flex flex-col gap-3">
            <section>
              <h3 className="mb-1 text-2xs uppercase tracking-wide text-fg-subtle">Codes</h3>
              {found.codes.length === 0 ? <p className="text-xs text-fg-subtle">No code in this message.</p> : (
                <div className="flex flex-wrap gap-1.5">
                  {found.codes.map((c) => (
                    <button key={c} type="button" data-testid="mail-code" onClick={() => void copyText(c, 'Code copied')}
                      className="rounded-md border border-line bg-raised px-2.5 py-1 font-mono text-sm text-fg hover:bg-hover" title="Copy">{c}</button>
                  ))}
                </div>
              )}
            </section>
            <section>
              <h3 className="mb-1 text-2xs uppercase tracking-wide text-fg-subtle">Links</h3>
              {found.links.length === 0 ? <p className="text-xs text-fg-subtle">No link in this message.</p> : (
                <ul className="flex flex-col gap-1">
                  {found.links.map((l) => (
                    <li key={l} className="flex items-center gap-1.5">
                      <a href={l} target="_blank" rel="noreferrer noopener" data-testid="mail-link"
                        className="min-w-0 flex-1 truncate font-mono text-xs text-accent hover:underline">{l}</a>
                      <IconButton label={`Copy ${l}`} icon="Copy" size={12} onClick={() => void copyText(l, 'Link copied')} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <p className="text-2xs text-fg-subtle">Taken from the text and HTML parts. Nothing is opened for you: a link is followed only when you click it.</p>
          </div>
        )}
        {shown === 'html' && (
          <SandboxFrame html={safeEmailHtml(message.html, forHtml(message.attachments))} sandbox="allow-popups"
            title="The message's HTML part" className="h-full min-h-[300px] w-full rounded-md border border-line bg-white" />
        )}
        {shown === 'text' && <pre className="whitespace-pre-wrap break-words text-xs text-fg">{message.text || 'This message has no plain-text part.'}</pre>}
        {shown === 'headers' && (
          <table className="w-full text-xs">
            <tbody>
              {message.headers.map(([name, value], i) => (
                <tr key={`${name}-${i}`} className="border-b border-line align-top">
                  <th scope="row" className="w-40 py-1 pr-2 text-left font-medium text-fg-muted">{name}</th>
                  <td className="break-all py-1 font-mono text-fg">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {shown === 'files' && (
          <ul className="flex flex-col gap-1">
            {message.attachments.map((a, i) => (
              <li key={`${a.filename}-${i}`} className="flex items-center gap-2 border-b border-line py-1 text-xs">
                <Icon name="Paperclip" size={13} className="text-fg-subtle" />
                <span className="min-w-0 flex-1 truncate text-fg">{a.filename || '(unnamed)'}</span>
                <span className="shrink-0 text-2xs text-fg-subtle">{a.content_type} · {formatBytes(a.size)}</span>
                {a.data
                  ? <Button onClick={() => download(new Blob([bytes(a.data)], { type: a.content_type }), a.filename || 'attachment')}>Save</Button>
                  : <span className="text-2xs text-fg-subtle">Too large to show here; it is in the .eml</span>}
              </li>
            ))}
          </ul>
        )}
        {shown === 'source' && <pre className="whitespace-pre-wrap break-words font-mono text-2xs text-fg">{source || 'Reading the message…'}</pre>}
      </div>
    </div>
  );

  const main = reading ?? (
    <Empty icon="MailSearch" title="Open a message to read it"
      hint="Every message sent to this address is kept here and goes no further. Opening one shows the links and codes in it, so a signup or a password reset can be followed in seconds." />
  );

  const body = narrow ? (selected && message ? main : inbox) : (
    <PanelGroup direction="horizontal" autoSaveId="mail-catcher">
      <Panel id="inbox" order={1} defaultSize={32} minSize={18} maxSize={55}>{inbox}</Panel>
      <Handle />
      <Panel id="message" order={2} defaultSize={68} minSize={40}>{main}</Panel>
    </PanelGroup>
  );

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="mail-catcher">
      {bar}
      {settings}
      {error && <div className="shrink-0 border-b border-line bg-danger/10 px-2 py-1 text-xs text-danger">{error}</div>}
      {narrow && selected && message && (
        <button type="button" className="shrink-0 border-b border-line px-2 py-1 text-left text-xs text-fg-muted" onClick={() => setSelected(null)}>← Inbox</button>
      )}
      <div className="min-h-0 flex-1">{body}</div>
    </div>
  );
}

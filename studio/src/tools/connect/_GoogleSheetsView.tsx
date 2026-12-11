/** Google Sheets: read a sheet natively, preview it, download it, send a local file into it, and keep a local file in sync with it. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, TextInput } from '~/components/ui';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { seedOver } from '~/state/screenSeed';
import { download, downloadText } from '~/lib/util';
import { FILE_TYPES, isDesktop } from '~/platform/files';
import { rememberRecent } from '~/connect/CloudBrowser';
import { connectApi, isConflict } from '~/connect/client';
import { openConnections, pickCloudFile } from '~/connect/dialogs';
import { OUTCOME, createFileLink, syncFileLink } from '~/connect/fileLinks';
import { ago } from '~/connect/link';
import { Note } from '~/connect/mount';
import { accountLabel, useConnect } from '~/connect/store';
import { STATE_LABEL, type CloudFile, type SyncLink } from '~/connect/types';
import { colName, sheetToCsv, sheetToGrid, type CloudWorkbook } from '~/connect/workbook';
import { askConfirm } from '~/components/ask';

interface Loaded { account: string; file: CloudFile; workbook: CloudWorkbook }
const LAST = 'devvy:google-sheets:last';

export default function GoogleSheetsView({ tabId }: ToolViewProps) {
  // Saved: which sheet is open (account and file id) and the tab on show. The sheet itself stays in Google, and sign-ins with Connections.
  const [start] = useState(() => { const st = screenStart(tabId); return st ? seedOver({ account: '', id: '', tab: 0 }, st, { tab: (v) => Number.isInteger(v) && (v as number) >= 0 }) : null; });
  const s = useConnect();
  const accounts = useMemo(() => s.providers.find((p) => p.provider === 'google')?.accounts ?? [], [s.providers]);
  const [accountId, setAccountId] = useState('');
  const account = accounts.find((a) => a.id === accountId) ?? accounts[0];
  const [link, setLink] = useState('');
  const [doc, setDoc] = useState<Loaded | null>(null);
  const [tab, setTab] = useState(start?.tab ?? 0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [linkFormat, setLinkFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const pushInput = useRef<HTMLInputElement>(null);
  const newInput = useRef<HTMLInputElement>(null);
  const google = s.providers.find((p) => p.provider === 'google');
  useScreenState(tabId, doc ? { account: doc.account, id: doc.file.id, tab } : { account: start?.account ?? '', id: start?.id ?? '', tab });

  const load = async (acct: string, id: string) => {
    setBusy('load'); setError(null);
    try {
      const r = await connectApi.sheetsRead(acct, id);
      setDoc({ account: acct, ...r });
      setTab((t) => Math.min(t, r.workbook.sheets.length - 1));
      rememberRecent(acct, r.file);
      try { localStorage.setItem(LAST, JSON.stringify({ account: acct, id })); } catch { /* ignore */ }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  };
  useEffect(() => {
    void useConnect.getState().refresh().then(() => {
      try {
        const last = start ? start : JSON.parse(localStorage.getItem(LAST) ?? 'null');
        if (last?.account && last?.id && useConnect.getState().providers.some((p) => p.accounts.some((a) => a.id === last.account))) void load(last.account, last.id);
      } catch { /* ignore */ }
    });
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async () => {
    const pick = await pickCloudFile({ mode: 'open', types: [FILE_TYPES.excel], title: 'Choose a Google Sheet', pickerKind: 'sheets' });
    if (!pick || pick.mode !== 'open') return;
    if (pick.file.native !== 'gsheet') { toast.error('That is a spreadsheet file, not a Google Sheet. Open it from Cloud Files, or use "New Google Sheet from a file".'); return; }
    await load(pick.account.id, pick.file.id);
  };
  const openLink = async () => {
    setBusy('load'); setError(null);
    try {
      const r = await connectApi.resolveLink(link.trim(), account?.id);
      if (r.file.native !== 'gsheet') throw new Error('This link does not point to a Google Sheet.');
      setLink('');
      await load(r.account, r.file.id);
    } catch (e) { setError((e as Error).message); setBusy(''); }
  };
  const act = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    try { const msg = await fn(); if (msg) toast.success(msg); } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };

  const sheet = doc?.workbook.sheets[tab];
  const preview = useMemo(() => (sheet ? sheetToGrid(sheet, 200, 40) : null), [sheet]);
  const links = doc ? s.links.filter((l) => l.remote_id === doc.file.id) : [];

  const pushFile = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f || !doc || !sheet) return;
    const whole = /\.xlsx$/i.test(f.name);
    if (whole && !(await askConfirm({ title: `Make "${doc.file.name}" match ${f.name}?`, body: 'Sheets that are not in the file are removed from the Google Sheet. Only cells that differ are rewritten; Google keeps its version history.', confirmLabel: 'Send', danger: true }))) return;
    void act('push', async () => {
      const send = (ifRevision: string | null) => connectApi.sheetsPush(doc.account, { data: f, name: f.name }, { id: doc.file.id, sheet: whole ? undefined : sheet.name, ifRevision });
      let r;
      try { r = await send(doc.file.revision); }
      catch (e) {
        if (!isConflict(e)) throw e;
        if (!(await askConfirm({ title: 'The Google Sheet was edited after it was loaded here. Send the file anyway?', body: 'Press Cancel to reload and look first.', confirmLabel: 'Send anyway', danger: true }))) { await load(doc.account, doc.file.id); return; }
        r = await send(null);
      }
      await load(doc.account, doc.file.id);
      return `${r.cells} cell${r.cells === 1 ? '' : 's'} updated${whole ? '' : ` in "${sheet.name}"`}`;
    });
  };
  const newFromFile = (files: FileList | null) => {
    const f = files?.[0];
    if (!f || !account) return;
    void act('new', async () => {
      const r = await connectApi.sheetsPush(account.id, { data: f, name: f.name });
      await load(account.id, r.id);
      return `Created the Google Sheet "${r.file.name}"`;
    });
  };
  const linkLocal = () => doc && sheet && void act('link', async () => {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: `${doc.file.name}.${linkFormat}`, filters: [{ name: linkFormat === 'xlsx' ? 'Excel workbook' : 'CSV', extensions: [linkFormat] }] });
    if (!path) return;
    // The save dialog already asked before replacing an existing file.
    await createFileLink({ account: doc.account, local: { kind: 'file', path }, initial: 'pull', remote_id: doc.file.id, sheet: linkFormat === 'csv' ? sheet.name : undefined, overwrite_local: true });
    return 'Saved and linked. Use Sync to exchange changes.';
  });
  const sync = (l: SyncLink) => void act(`sync:${l.id}`, async () => {
    const r = await syncFileLink(l);
    if (doc && ['pushed', 'merged', 'kept_local'].includes(r.state)) await load(doc.account, doc.file.id);
    if (r.state === 'conflict' || OUTCOME[r.state] === undefined) { toast.message(OUTCOME[r.state] ?? r.message); return; }
    return OUTCOME[r.state];
  });
  const settings = (l: SyncLink, v: { paused?: boolean; interval?: number }) => void act('settings', async () => { useConnect.getState().setLink(await connectApi.linkSettings(l.id, v)); });
  const unlink = (l: SyncLink) => { void askConfirm({ title: 'Stop syncing?', body: 'The local file and the Google Sheet both stay as they are.', confirmLabel: 'Stop syncing' }).then((ok) => { if (ok) void act('unlink', async () => { await connectApi.linkDelete(l.id); useConnect.getState().removeLink(l.id); }); }); };

  if (s.loaded && !accounts.length) {
    return (
      <Empty icon="Sheet" title={s.error ? 'Cloud connections are not available' : 'No Google account is connected'}
        hint={s.error ?? (google && !google.configured ? `Google is not set up yet: ${google.missing.join(' and ')} must be set, or enter your own client ID in Connections.` : 'Connect a Google account to read and write Google Sheets.')}>
        <Button variant="primary" onClick={() => void openConnections().then(() => s.refresh())}><Icon name="Plug" size={13} />Open Connections</Button>
      </Empty>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5">
        {accounts.length > 1 && <Select className="w-[200px]" value={account?.id ?? ''} onChange={setAccountId} choices={accounts.map((a) => ({ value: a.id, label: accountLabel(a) }))} />}
        <Button variant="primary" onClick={() => void choose()}><Icon name="FolderOpen" size={13} />Choose a sheet</Button>
        <form className="flex min-w-[220px] flex-1 items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); if (link.trim()) void openLink(); }}>
          <TextInput aria-label="Google Sheets link" placeholder="or paste a Google Sheets link" value={link} onChange={(e) => setLink(e.target.value)} />
          <Button type="submit" disabled={!link.trim() || busy === 'load'}>Open</Button>
        </form>
        <input ref={newInput} type="file" hidden accept=".xlsx,.csv,.tsv" data-testid="new-from-file" onChange={(e) => { newFromFile(e.target.files); e.target.value = ''; }} />
        <Button disabled={!account || !!busy} onClick={() => newInput.current?.click()}><Icon name="FilePlus2" size={13} />{busy === 'new' ? 'Creating…' : 'New Google Sheet from a file'}</Button>
        <Button variant="ghost" onClick={() => void openConnections().then(() => s.refresh())}><Icon name="Plug" size={13} />Connections</Button>
      </div>
      {error && <div className="p-2"><Note tone="danger">{error}</Note></div>}
      {!doc ? (
        <Empty icon="Sheet" title={busy === 'load' ? 'Loading…' : 'Choose a Google Sheet'}
          hint="Pick one with the Google file picker, paste its link, or create a new one from an .xlsx or .csv file. The app can open only sheets you pick with it or that it created." />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5">
            <Icon name="Sheet" size={15} className="text-ok" />
            <span className="max-w-[260px] truncate text-[13px] font-semibold" data-testid="title">{doc.file.name}</span>
            <span className="text-2xs text-fg-subtle">changed {doc.file.modified ? new Date(doc.file.modified).toLocaleString() : ''}</span>
            <IconButton label="Reload from Google" icon="RefreshCw" disabled={!!busy} onClick={() => void load(doc.account, doc.file.id)} />
            {doc.file.web_url && <IconButton label="Open in Google Sheets" icon="ExternalLink" onClick={() => window.open(doc.file.web_url!, '_blank', 'noopener,noreferrer')} />}
            <span className="ml-auto" />
            <Button disabled={!!busy} onClick={() => void act('xlsx', async () => { download(await connectApi.download(doc.account, doc.file.id, 'xlsx'), `${doc.file.name}.xlsx`); })}><Icon name="Download" size={13} />XLSX</Button>
            <Button disabled={!sheet} onClick={() => sheet && downloadText(sheetToCsv(sheet), `${doc.file.name} - ${sheet.name}.csv`, 'text/csv')}><Icon name="Download" size={13} />CSV of this sheet</Button>
            <input ref={pushInput} type="file" hidden accept=".xlsx,.csv,.tsv" data-testid="push-file" onChange={(e) => { pushFile(e.target.files); e.target.value = ''; }} />
            <Button disabled={!!busy || !doc.file.can_edit} onClick={() => pushInput.current?.click()}><Icon name="Upload" size={13} />{busy === 'push' ? 'Sending…' : 'Send a file into this sheet'}</Button>
          </div>
          <div className="flex shrink-0 items-center gap-2 border-b border-line px-2 py-1">
            <Segmented value={String(tab)} onChange={(v) => setTab(Number(v))} items={doc.workbook.sheets.map((sh, i) => ({ value: String(i), label: sh.name }))} className="max-w-full overflow-x-auto" />
            {preview && <span className="text-2xs text-fg-subtle">{preview.rows} rows × {preview.cols} columns{preview.rows > 200 || preview.cols > 40 ? ' (first 200 × 40 shown)' : ''}{sheet?.merges?.length ? ` · ${sheet.merges.length} merged ranges` : ''}{sheet?.frozen ? ` · ${sheet.frozen.rows} frozen rows` : ''}</span>}
          </div>
          <div className="min-h-0 flex-1 overflow-auto scroll-thin">
            {preview && preview.grid.length ? (
              <table className="border-collapse text-xs" data-testid="preview">
                <thead><tr><th className="sticky left-0 top-0 z-10 border border-line bg-raised px-1.5" />{preview.grid[0].map((_c, c) => <th key={c} className="sticky top-0 border border-line bg-raised px-2 py-0.5 font-normal text-fg-subtle">{colName(c)}</th>)}</tr></thead>
                <tbody>{preview.grid.map((row, r) => (
                  <tr key={r}><th className="sticky left-0 border border-line bg-raised px-1.5 font-normal text-fg-subtle">{r + 1}</th>
                    {row.map((text, c) => { const cell = sheet!.cells[`${colName(c)}${r + 1}`]; return (
                      <td key={c} title={cell?.f} className={`max-w-[260px] truncate border border-line px-2 py-0.5 ${typeof cell?.v === 'number' ? 'text-right tabular-nums' : ''} ${cell?.s?.b ? 'font-semibold' : ''} ${cell?.s?.i ? 'italic' : ''}`}
                        style={{ background: cell?.s?.bg, color: cell?.s?.c }}>{text}</td>); })}</tr>))}</tbody>
              </table>
            ) : <Empty icon="Table2" title="This sheet is empty" />}
          </div>
          <div className="shrink-0 space-y-1.5 border-t border-line p-2" data-testid="sync">
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">Sync with a local file</span>
              {isDesktop() ? (<>
                <Select className="w-[150px]" value={linkFormat} onChange={(v) => setLinkFormat(v as 'xlsx' | 'csv')} choices={[{ value: 'xlsx', label: 'Excel workbook (.xlsx)' }, { value: 'csv', label: 'This sheet as .csv' }]} />
                <Button disabled={!!busy} onClick={linkLocal}><Icon name="Link2" size={13} />Save a linked copy…</Button>
              </>) : <span className="text-2xs text-fg-subtle">Keeping a file on disk in sync needs the desktop app. In a browser, use the download and send buttons above.</span>}
              <span className="ml-auto text-2xs text-fg-subtle">Sync is not live co-editing: other people's edits arrive at the next sync.</span>
            </div>
            {links.map((l) => (
              <div key={l.id} className="rounded-lg border border-line p-2 text-xs" data-link={l.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <Icon name="File" size={13} className="text-fg-subtle" />
                  <span className="min-w-0 flex-1 truncate font-mono text-2xs">{l.local.kind === 'file' ? l.local.path : `${l.local.name} (open in the app)`}</span>
                  <Badge tone={l.state === 'in_sync' ? 'accent' : l.state === 'conflict' || l.state === 'error' ? 'warn' : 'muted'}>{STATE_LABEL[l.state] ?? l.state}</Badge>
                  <span className="text-2xs text-fg-subtle">last synced {ago(l.last_synced)}</span>
                  <Select className="w-[140px]" value={String(l.auto.interval)} onChange={(v) => settings(l, { interval: Number(v) })}
                    choices={[{ value: '0', label: 'Manual' }, { value: '60', label: 'Every minute' }, { value: '300', label: 'Every 5 minutes' }, { value: '900', label: 'Every 15 minutes' },
                      ...([0, 60, 300, 900].includes(l.auto.interval) ? [] : [{ value: String(l.auto.interval), label: `Every ${l.auto.interval} s` }])]} />
                  <IconButton label={l.paused ? 'Resume automatic sync' : 'Pause automatic sync'} icon={l.paused ? 'Play' : 'Pause'} onClick={() => settings(l, { paused: !l.paused })} />
                  {l.local.kind === 'file' && <Button variant="primary" disabled={!!busy} onClick={() => sync(l)}><Icon name="RefreshCw" size={13} className={busy === `sync:${l.id}` ? 'animate-spin' : undefined} />Sync</Button>}
                  <IconButton label="Unlink (keeps both)" icon="Unlink" onClick={() => unlink(l)} />
                </div>
                {l.last_error && <div className="mt-1 text-danger">{l.last_error}</div>}
                {l.history.length > 0 && (
                  <details className="mt-1"><summary className="cursor-pointer text-2xs text-fg-subtle">History ({l.history.length})</summary>
                    <ul className="mt-1 space-y-0.5 text-2xs text-fg-muted">{l.history.slice(0, 12).map((h, i) => <li key={i}><span className="font-mono text-fg-subtle">{new Date(h.at).toLocaleString()}</span> · {h.detail || h.action}</li>)}</ul></details>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

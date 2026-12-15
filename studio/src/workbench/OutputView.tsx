import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { zipSync } from 'fflate';
import type { Output } from '~/core/types';
import { Button, FitTabs, Icon, IconButton } from '~/components/ui';
import { cn, copyBlob, copyHtml, copyText, download, downloadText, EXT, formatBytes, toCsv } from '~/lib/util';
import { SandboxFrame } from '~/components/SandboxFrame';
import { isMobile } from '~/platform/surface';

const CodeEditor = lazy(() => import('./CodeEditor'));

/**
 * Copy and download actions for an output, shown in the output header. Every kind can be downloaded; text, tables,
 * pictures and HTML can also be copied. Audio, video and files are downloaded only. A multi-part output has the
 * actions of the part on show in its own bar (MultiView).
 */
export function outputActions(o: Output | undefined): { copy?: () => void; save?: () => void; saveLabel?: string } {
  if (!o) return {};
  switch (o.kind) {
    case 'code': return { copy: () => copyText(o.value), save: () => downloadText(o.value, o.filename ?? `output.${EXT[o.language ?? ''] ?? 'txt'}`) };
    case 'kv': { const text = () => o.rows.map((r) => `${r.label}: ${r.value}`).join('\n'); return { copy: () => copyText(text()), save: () => downloadText(text(), 'output.txt') }; }
    case 'table': return { copy: () => copyText(toCsv(o.columns, o.rows), 'Copied as CSV'), save: () => downloadText(toCsv(o.columns, o.rows), o.filename ?? 'table.csv', 'text/csv'), saveLabel: 'CSV' };
    case 'image': return { copy: () => copyBlob(o.blob), save: () => download(o.blob, o.filename) };
    case 'media': return { save: () => download(o.blob, o.filename) };
    case 'html': return { copy: () => (o.richCopy ? copyHtml(o.source ?? o.html, htmlToText(o.source ?? o.html)) : copyText(o.source ?? o.html)), save: () => downloadText(o.source ?? o.html, o.filename ?? 'output.html', 'text/html') };
    case 'files': return o.files.length === 1 ? { save: () => download(o.files[0].blob, o.files[0].filename) } : { save: () => zipAll(o.files), saveLabel: 'ZIP' };
    default: return {};
  }
}

/** The text of an HTML fragment, line by line, for the plain-text part of a rich copy. */
function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d)>/gi, '$&\n'), 'text/html');
  return (doc.body.textContent ?? '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

async function zipAll(files: { blob: Blob; filename: string }[]) {
  const entries: Record<string, Uint8Array> = {};
  for (const f of files) {
    let name = f.filename, n = 1;
    while (entries[name]) name = f.filename.replace(/(\.[^.]*)?$/, `-${n++}$1`);
    entries[name] = new Uint8Array(await f.blob.arrayBuffer());
  }
  download(new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' }), 'devvy-output.zip');
}

export function OutputView({ output }: { output: Output }) {
  switch (output.kind) {
    // The phone: plain wrapped text (selectable with the system handles) instead of the code editor.
    case 'code': return isMobile()
      ? <pre data-testid="mobile-code-output" className="h-full overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[13px] leading-5 text-fg">{output.value}</pre>
      : <Suspense fallback={null}><CodeEditor value={output.value} language={output.language} readOnly /></Suspense>;
    case 'kv': return <KvView rows={output.rows} hero={output.hero} copyRows={output.copyRows} />;
    case 'table': return <TableView columns={output.columns} rows={output.rows} />;
    case 'image': return <ImageView blob={output.blob} filename={output.filename} />;
    case 'media': return <MediaView blob={output.blob} type={output.type} filename={output.filename} />;
    case 'files': return <FilesView files={output.files} />;
    case 'html': return <SandboxFrame title="Preview" sandbox="allow-scripts" html={output.html} className="h-full w-full bg-white" />;
    case 'multi': return <MultiView parts={output.parts} />;
  }
}

function KvView({ rows, hero, copyRows }: { rows: { label: string; value: string; hint?: string }[]; hero?: boolean; copyRows?: boolean }) {
  const [head, ...rest] = rows;
  const list = hero ? rest : rows;
  return (
    <div className="h-full overflow-auto p-3 scroll-thin">
      {hero && head && (
        <button type="button" onClick={() => copyText(head.value)} title="Click to copy"
          className="group mb-3 block w-full rounded-xl border border-accent/25 bg-accent/[0.07] p-4 text-left transition-colors hover:border-accent/50">
          <div className="flex items-center justify-between">
            <span className="eyebrow !text-accent">{head.label}</span>
            <Icon name="Copy" size={13} className="text-accent opacity-0 transition-opacity group-hover:opacity-100" />
          </div>
          <div className="mt-1 font-mono [overflow-wrap:anywhere] text-2xl font-semibold tracking-tight text-fg">{head.value}</div>
          {head.hint && <div className="mt-1 text-xs text-fg-muted">{head.hint}</div>}
        </button>
      )}
      <div className="overflow-hidden rounded-lg border border-line">
        {list.map((r, i) => (
          <div key={i} className={cn('group flex items-start gap-3 px-3 py-2', i > 0 && 'border-t border-line', 'hover:bg-raised/60', copyRows && 'cursor-pointer')}
            {...(copyRows ? { onClick: () => copyText(r.value), title: 'Click to copy' } : {})}>
            <div className="w-[38%] min-w-[110px] shrink-0 pt-px text-xs text-fg-muted">{r.label}{r.hint && <div className="text-2xs text-fg-subtle">{r.hint}</div>}</div>
            <div className="min-w-0 flex-1 whitespace-pre-wrap font-mono [overflow-wrap:anywhere] text-xs text-fg">{r.value}</div>
            <button type="button" aria-label={`Copy ${r.label}`} data-ui="row-action" onClick={(e) => { e.stopPropagation(); copyText(r.value); }}
              className="rounded p-1 text-fg-subtle opacity-0 hover:bg-hover hover:text-fg focus:opacity-100 group-hover:opacity-100"><Icon name="Copy" size={12} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

function TableView({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) {
  const shown = rows.length > 2000 ? rows.slice(0, 2000) : rows;
  return (
    <div className="h-full overflow-auto scroll-thin">
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead>
          <tr>{columns.map((c, i) => (
            <th key={i} className="sticky top-0 z-10 whitespace-nowrap border-b border-line bg-raised px-3 py-1.5 text-left text-2xs font-medium uppercase tracking-wider text-fg-muted">{c}</th>))}</tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i} className="hover:bg-raised/60">
              {r.map((c, j) => <td key={j} className={cn('border-b border-line px-3 py-1.5 font-mono', typeof c === 'number' ? 'text-right tabular-nums' : 'max-w-[420px] truncate')} title={String(c)}>{String(c)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > shown.length && <div className="p-3 text-center text-2xs text-fg-subtle">Showing the first {shown.length.toLocaleString()} of {rows.length.toLocaleString()} rows. Download the CSV for all of them.</div>}
      {!rows.length && <div className="p-6 text-center text-xs text-fg-subtle">No rows</div>}
    </div>
  );
}

function useBlobUrl(blob: Blob) {
  const url = useMemo(() => URL.createObjectURL(blob), [blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return url;
}

function ImageView({ blob, filename }: { blob: Blob; filename: string }) {
  const url = useBlobUrl(blob);
  const [dim, setDim] = useState('');
  const [fit, setFit] = useState(true);
  return (
    <div className="flex h-full flex-col">
      <div className={cn('checker min-h-0 flex-1', fit ? 'flex items-center justify-center overflow-hidden p-4' : 'overflow-auto scroll-thin')}>
        <img src={url} alt={filename} onLoad={(e) => setDim(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)}
          onClick={() => setFit(!fit)} className={cn('shadow-lg', fit ? 'max-h-full max-w-full cursor-zoom-in object-contain' : 'max-w-none cursor-zoom-out')} />
      </div>
      <div className="flex items-center gap-3 border-t border-line px-3 py-1.5 text-2xs text-fg-subtle">
        <span className="truncate font-mono text-fg-muted">{filename}</span><span className="shrink-0 whitespace-nowrap">{dim}</span><span className="shrink-0 whitespace-nowrap">{formatBytes(blob.size)}</span>
        <span className="ml-auto truncate">{fit ? 'Click image for actual size' : 'Click image to fit'}</span>
      </div>
    </div>
  );
}

function MediaView({ blob, type, filename }: { blob: Blob; type: 'audio' | 'video'; filename: string }) {
  const url = useBlobUrl(blob);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-4">
      {type === 'video' ? <video src={url} controls className="max-h-[calc(100%-40px)] max-w-full rounded-lg bg-black" /> : <audio src={url} controls className="w-full max-w-lg" />}
      <div className="text-2xs text-fg-subtle"><span className="font-mono text-fg-muted">{filename}</span> · {formatBytes(blob.size)}</div>
    </div>
  );
}

function FilesView({ files }: { files: { blob: Blob; filename: string }[] }) {
  return (
    <div className="h-full space-y-1.5 overflow-auto p-3 scroll-thin">
      {files.map((f, i) => <FileItem key={i} file={f} />)}
      {!files.length && <div className="p-6 text-center text-xs text-fg-subtle">No files produced</div>}
    </div>
  );
}
function FileItem({ file }: { file: { blob: Blob; filename: string } }) {
  const isImg = file.blob.type.startsWith('image/');
  const url = useBlobUrl(file.blob);
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-line bg-raised/60 px-2.5 py-2">
      {isImg ? <img src={url} alt="" className="h-9 w-9 rounded object-cover checker" /> : <div className="flex h-9 w-9 items-center justify-center rounded bg-panel text-fg-subtle"><Icon name="File" size={15} /></div>}
      <div className="min-w-0 flex-1"><div className="truncate font-mono text-xs text-fg">{file.filename}</div><div className="text-2xs text-fg-subtle">{formatBytes(file.blob.size)}</div></div>
      {file.blob.type === 'application/pdf' && <IconButton label="Open" icon="ExternalLink" onClick={() => window.open(url, '_blank')} />}
      <Button onClick={() => download(file.blob, file.filename)}><Icon name="Download" size={13} />Save</Button>
    </div>
  );
}

function MultiView({ parts }: { parts: { title: string; output: Output }[] }) {
  const [i, setI] = useState(0);
  const cur = parts[Math.min(i, parts.length - 1)];
  const act = outputActions(cur?.output);
  if (!cur) return null;
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-2 py-1.5">
        <FitTabs className="flex-1" value={String(Math.min(i, parts.length - 1))} onChange={(v) => setI(Number(v))} items={parts.map((p, j) => ({ value: String(j), label: p.title }))} />
        {act.copy && <IconButton label="Copy this view" icon="Copy" onClick={act.copy} />}
        {act.save && <IconButton label="Download this view" icon="Download" onClick={act.save} />}
      </div>
      <div className="min-h-0 flex-1"><OutputView output={cur.output} /></div>
    </div>
  );
}

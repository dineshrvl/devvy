import { useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, IconButton } from '~/components/ui';
import { cn, download, formatBytes } from '~/lib/util';
import { api } from '~/platform/api';
import { zipFiles } from './_ooxml';
import { BATCH_ACCEPT, batchKind, runBatch, type BatchItem } from './_officeBatch';

const KIND_ICON = { word: 'FileText', excel: 'FileSpreadsheet', powerpoint: 'Presentation' } as const;
const TONE = { queued: 'muted', working: 'info', done: 'accent', failed: 'warn', skipped: 'muted' } as const;
const LABEL = { queued: 'Waiting', working: 'Converting...', done: 'Done', failed: 'Failed', skipped: 'Skipped' } as const;

export default function OfficeBatchView(_: ToolViewProps) {
  const [items, setItems] = useState<BatchItem[]>([]);
  const [running, setRunning] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const job = useRef<AbortController | null>(null);

  const add = (files: FileList | File[] | null | undefined) => {
    const list = Array.from(files ?? []);
    if (list.length) setItems((old) => [...old, ...list.map((file): BatchItem => ({ file, status: batchKind(file.name) ? 'queued' : 'skipped', note: batchKind(file.name) ? undefined : 'Not a .docx, .xlsx or .pptx file' }))]);
  };
  const start = async () => {
    const work = items.map((i) => (i.status === 'failed' ? { ...i, status: 'queued' as const, note: undefined } : i));
    setItems(work); setRunning(true);
    const ctl = new AbortController();
    job.current = ctl;
    try { await runBatch(work, api, ctl.signal, () => setItems([...work])); }
    finally { setRunning(false); job.current = null; setItems([...work]); }
  };
  const done = items.filter((i) => i.status === 'done'), settled = items.filter((i) => i.status !== 'queued' && i.status !== 'working').length;
  const pending = items.some((i) => i.status === 'queued' || i.status === 'failed');
  const downloadAll = async () => { if (done.length === 1) download(done[0].blob!, done[0].outName!); else download(await zipFiles(done.map((d) => ({ blob: d.blob!, filename: d.outName! }))), 'office-to-pdf.zip'); };
  const drop = { onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); } };
  const picker = <input ref={input} type="file" multiple accept={BATCH_ACCEPT} className="hidden" aria-label="Add Office files" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />;

  if (!items.length) {
    return (
      <div className={cn('flex h-full flex-col items-center justify-center', over && 'bg-accent/5')} {...drop}>
        {picker}
        <Empty icon="Files" title="Convert many Office files to PDF" hint="Add Word, Excel and PowerPoint files, or drop them here. Each becomes its own PDF.">
          <Button variant="primary" onClick={() => input.current?.click()}><Icon name="Plus" size={14} />Add files</Button>
        </Empty>
      </div>
    );
  }
  return (
    <div className={cn('flex h-full min-h-0 flex-col text-xs', over && 'ring-2 ring-inset ring-accent')} {...drop}>
      {picker}
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-2 py-1">
        <Button onClick={() => input.current?.click()} disabled={running}><Icon name="Plus" size={13} />Add files</Button>
        {running ? <Button variant="danger" onClick={() => job.current?.abort()}>Stop</Button> : <Button variant="primary" onClick={start} disabled={!pending}><Icon name="Play" size={13} />Convert {items.filter((i) => i.status === 'queued' || i.status === 'failed').length || ''} to PDF</Button>}
        <Button onClick={downloadAll} disabled={!done.length || running}><Icon name="Download" size={13} />{done.length > 1 ? `Download ${done.length} PDFs (zip)` : 'Download PDF'}</Button>
        <Button variant="ghost" onClick={() => setItems([])} disabled={running}>Clear</Button>
        <span className="ml-auto tabular-nums text-fg-muted" aria-live="polite">{settled} of {items.length} finished{items.some((i) => i.status === 'failed') ? ` · ${items.filter((i) => i.status === 'failed').length} failed` : ''}</span>
      </div>
      <div className="h-1 shrink-0 bg-raised" role="progressbar" aria-label="Batch progress" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={settled}>
        <div className="h-full bg-accent transition-[width]" style={{ width: `${(settled / items.length) * 100}%` }} />
      </div>
      <ul className="scroll-thin min-h-0 flex-1 divide-y divide-line overflow-auto" aria-label="Files">
        {items.map((it, i) => {
          const kind = batchKind(it.file.name);
          return (
            <li key={i} className="flex items-center gap-3 px-3 py-2">
              <Icon name={kind ? KIND_ICON[kind] : 'FileQuestion'} size={16} className="shrink-0 text-fg-muted" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] text-fg" title={it.file.name}>{it.file.name}</div>
                <div className={cn('truncate', it.status === 'failed' ? 'text-danger' : 'text-fg-subtle')} title={it.note}>{formatBytes(it.file.size)}{it.blob ? ` -> ${formatBytes(it.blob.size)} PDF${it.ms != null ? ` in ${(it.ms / 1000).toFixed(1)} s` : ''}` : ''}{it.note ? ` · ${it.note}` : ''}</div>
              </div>
              <Badge tone={TONE[it.status]}>{LABEL[it.status]}</Badge>
              {it.blob ? <IconButton label={`Download ${it.outName}`} icon="Download" onClick={() => download(it.blob!, it.outName!)} /> : <IconButton label={`Remove ${it.file.name}`} icon="X" disabled={running} onClick={() => setItems((old) => old.filter((_, k) => k !== i))} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

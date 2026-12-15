import { useEffect, useMemo, useRef, useState } from 'react';
import type { InputSpec, Mode, Tool } from '~/core/types';
import { useLocality } from '~/core/useLocality';
import { Icon, Kbd, Button } from '~/components/ui';
import { cn, formatBytes } from '~/lib/util';
import { isMobile, isMobileEdition } from '~/platform/surface';

/** Whether a file input takes photos, so the phone offers its camera too. */
export const takesPhotos = (accept?: string): boolean => !!accept && /image\/|\.(jpe?g|png|webp|heic)\b/i.test(accept);

type FileSpec = Extract<InputSpec, { kind: 'file' }>;

function accepts(file: File, accept?: string) {
  if (!accept) return true;
  return accept.split(',').map((a) => a.trim().toLowerCase()).some((a) =>
    a.startsWith('.') ? file.name.toLowerCase().endsWith(a) : a.endsWith('/*') ? file.type.startsWith(a.slice(0, -1)) : file.type === a);
}

export function FileDrop({ spec, tool, mode, files, onFiles, active }: { spec: FileSpec; tool: Tool; mode?: Mode; files: File[]; onFiles: (f: File[]) => void; active: boolean }) {
  const where = useLocality(tool, mode);
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [rejected, setRejected] = useState('');

  const take = (list: File[]) => {
    const ok = list.filter((f) => accepts(f, spec.accept));
    setRejected(ok.length < list.length ? (spec.reject && !ok.length ? spec.reject : `${list.length - ok.length} file(s) skipped: wrong type`) : '');
    if (!ok.length) return;
    onFiles(spec.multiple ? [...files, ...ok] : [ok[0]]);
  };

  // Paste files or images from the clipboard into the visible tool.
  useEffect(() => {
    if (!active) return;
    const onPaste = (e: ClipboardEvent) => {
      const list = [...(e.clipboardData?.files ?? [])];
      if (list.length) { e.preventDefault(); take(list); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const dropProps = {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); take([...e.dataTransfer.files]); },
  };
  const camRef = useRef<HTMLInputElement>(null);
  const camera = isMobile() && takesPhotos(spec.accept);
  const input = (<>
    <input ref={ref} type="file" hidden accept={spec.accept} multiple={spec.multiple}
      onChange={(e) => { take([...(e.target.files ?? [])]); e.target.value = ''; }} />
    {/* The phone's camera, straight into the tool (a photo of a document, a receipt, a face for an ID photo). */}
    {camera && <input ref={camRef} type="file" hidden accept="image/*" capture="environment" data-testid="camera-input"
      onChange={(e) => { take([...(e.target.files ?? [])]); e.target.value = ''; }} />}
  </>);

  if (!files.length && isMobile()) {
    return (
      <div className="m-3 flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line-strong bg-raised/40 p-5 text-center">
        {input}
        <div className="text-[15px] font-medium text-fg">{spec.label ?? (spec.multiple ? 'Choose files' : 'Choose a file')}</div>
        {spec.hint && <div className="text-xs text-fg-subtle">{spec.hint}</div>}
        <div className="grid w-full grid-cols-1 gap-2 min-[360px]:grid-cols-2">
          <button type="button" onClick={() => ref.current?.click()} className={cn('flex h-12 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-accent-fg', !camera && 'min-[360px]:col-span-2')}>
            <Icon name="FolderOpen" size={18} />{spec.multiple ? 'Choose files' : 'Choose file'}
          </button>
          {camera && <button type="button" onClick={() => camRef.current?.click()} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-line-strong bg-panel text-sm font-semibold text-fg">
            <Icon name="Camera" size={18} />Camera
          </button>}
        </div>
        {rejected && <div className="text-xs text-warn">{rejected}</div>}
        <div className={cn('flex items-center gap-1.5 text-xs', where.leavesComputer ? 'text-fg-muted' : 'text-fg-subtle')}><Icon name={isMobileEdition() ? 'ShieldCheck' : where.icon} size={13} />{isMobileEdition() ? 'Stays on this phone' : where.files}</div>
      </div>
    );
  }

  if (!files.length) {
    return (
      <div {...dropProps} onClick={() => ref.current?.click()} role="button" tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && ref.current?.click()}
        className={cn('m-3 flex min-h-[180px] flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center transition-colors',
          over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40 hover:border-fg-subtle hover:bg-raised/70')}>
        {input}
        <div className={cn('flex h-11 w-11 items-center justify-center rounded-xl border bg-panel transition-colors', over ? 'border-accent text-accent' : 'border-line text-fg-muted')}>
          <Icon name="Upload" size={18} strokeWidth={1.6} />
        </div>
        <div>
          <div className="text-[13px] font-medium text-fg">{spec.label ?? (spec.multiple ? 'Drop files here' : 'Drop a file here')}</div>
          <div className="mt-1 flex items-center justify-center gap-1.5 text-xs text-fg-subtle">or click to browse, or paste <Kbd>⌘</Kbd><Kbd>V</Kbd></div>
        </div>
        {spec.hint && <div className="text-2xs text-fg-subtle">{spec.hint}</div>}
        {rejected && <div className="text-2xs text-warn">{rejected}</div>}
        <div className={cn('flex items-center gap-1.5 text-2xs', where.leavesComputer ? 'text-fg-muted' : 'text-fg-subtle')}><Icon name={where.icon} size={11} /> {where.files}</div>
      </div>
    );
  }

  return (
    <div {...dropProps} className={cn('flex min-h-0 flex-1 flex-col', over && 'bg-accent/5')}>
      {input}
      <div className="flex-1 space-y-1.5 overflow-auto p-3 scroll-thin">
        {files.map((f, i) => (
          <FileRow key={`${f.name}-${i}-${f.size}`} file={f} onRemove={() => onFiles(files.filter((_, j) => j !== i))} big={files.length === 1} />
        ))}
        {rejected && <div className="px-1 text-2xs text-warn">{rejected}</div>}
      </div>
      <div className="flex items-center gap-2 border-t border-line px-3 py-2">
        <Button onClick={() => ref.current?.click()}><Icon name={spec.multiple ? 'Plus' : 'Replace'} size={13} />{spec.multiple ? 'Add files' : 'Replace'}</Button>
        {camera && <Button onClick={() => camRef.current?.click()}><Icon name="Camera" size={13} />Camera</Button>}
        <Button variant="ghost" onClick={() => onFiles([])}>Clear</Button>
        <span className="ml-auto text-2xs text-fg-subtle">{files.length} file{files.length > 1 ? 's' : ''} · {formatBytes(files.reduce((n, f) => n + f.size, 0))}</span>
      </div>
    </div>
  );
}

function FileRow({ file, onRemove, big }: { file: File; onRemove: () => void; big: boolean }) {
  const url = useMemo(() => (file.type.startsWith('image/') ? URL.createObjectURL(file) : ''), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return (
    <div className="group overflow-hidden rounded-lg border border-line bg-raised/60">
      {big && url && <div className="checker flex max-h-[46vh] items-center justify-center border-b border-line"><img src={url} alt="" className="max-h-[46vh] max-w-full object-contain" /></div>}
      <div className="flex items-center gap-2.5 px-2.5 py-2">
        {!big && url ? <img src={url} alt="" className="h-8 w-8 rounded object-cover" />
          : <div className="flex h-8 w-8 items-center justify-center rounded bg-panel text-fg-subtle"><Icon name="File" size={15} /></div>}
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-fg">{file.name}</div>
          <div className="text-2xs text-fg-subtle">{formatBytes(file.size)}{file.type ? ` · ${file.type}` : ''}</div>
        </div>
        <button type="button" aria-label="Remove file" data-ui="row-action" onClick={onRemove} className="rounded p-1 text-fg-subtle opacity-0 hover:bg-hover hover:text-fg group-hover:opacity-100 focus:opacity-100">
          <Icon name="X" size={14} />
        </button>
      </div>
    </div>
  );
}

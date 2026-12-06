import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, IconButton, Segmented } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyText, formatBytes } from '~/lib/util';
import { decodeText, hexDump, readBytes, type ByteDiff } from './_bytes';
import { createHasher } from './_hash';
import { shiftDump } from './inspect';
import { detectType } from './_detect';

const CodeDiff = lazy(() => import('~/workbench/CodeEditor').then((m) => ({ default: m.CodeDiff })));

const TEXT_LIMIT = 3_000_000;

interface Side { name: string; size: number; hash: string; type: string; modified: number; text: string | null; file: File }
interface Result { a: Side; b: Side; diff: ByteDiff; around: number; hexA: string; hexB: string }

/** Only the start of a file is loaded for type detection, and the whole file only when it is small enough to show as text. */
async function describe(f: File, hash: string): Promise<Side> {
  const small = f.size <= TEXT_LIMIT;
  const bytes = await readBytes(small ? f : f.slice(0, 65536));
  return { name: f.name, size: f.size, hash, type: detectType(bytes)?.label ?? 'Unknown binary data', modified: f.lastModified, text: small ? decodeText(bytes) : null, file: f };
}
const dumpAt = async (f: File, around: number) => (around < f.size ? shiftDump(hexDump(await readBytes(f.slice(around, around + 256)), 0, 256), around) : '(the file ends before this offset)');

function Slot({ label, file, onFile }: { label: string; file: File | null; onFile: (f: File | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
      className={cn('flex min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-dashed px-3 py-2.5 transition-colors', over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40')}>
      <input ref={ref} type="file" hidden onChange={(e) => { onFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-panel text-fg-muted"><Icon name={file ? 'File' : 'Upload'} size={15} /></div>
      <div className="min-w-0 flex-1">
        <div className="eyebrow">{label}</div>
        {file ? <div className="truncate text-xs font-medium text-fg" title={file.name}>{file.name} <span className="font-normal text-fg-subtle">· {formatBytes(file.size)}</span></div>
          : <div className="text-xs text-fg-subtle">Drop a file here or choose one</div>}
      </div>
      <Button onClick={() => ref.current?.click()}>{file ? 'Replace' : 'Choose'}</Button>
      {file && <IconButton label="Remove" icon="X" onClick={() => onFile(null)} />}
    </div>
  );
}

function Row({ label, a, b, mono, same }: { label: string; a: string; b: string; mono?: boolean; same?: boolean }) {
  const cell = (v: string) => (
    <td className="group border-t border-line px-3 py-1.5 align-top">
      <div className="flex items-start gap-1">
        <span className={cn('min-w-0 flex-1 break-all text-xs text-fg', mono && 'font-mono')}>{v}</span>
        <button type="button" aria-label={`Copy ${label}`} onClick={() => copyText(v)} className="rounded p-0.5 text-fg-subtle opacity-0 hover:text-fg focus:opacity-100 group-hover:opacity-100"><Icon name="Copy" size={12} /></button>
      </div>
    </td>
  );
  return (
    <tr>
      <td className="w-28 border-t border-line px-3 py-1.5 align-top text-xs text-fg-muted">{label}</td>
      {cell(a)}{cell(b)}
      <td className="w-16 border-t border-line px-2 py-1.5 text-right align-top">{same !== undefined && <span className={cn('text-2xs font-medium', same ? 'text-accent' : 'text-warn')}>{same ? 'Same' : 'Differs'}</span>}</td>
    </tr>
  );
}

export default function CompareView(_: ToolViewProps) {
  const [a, setA] = useState<File | null>(null);
  const [b, setB] = useState<File | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [layout, setLayout] = useState<'split' | 'inline'>('split');

  const [progress, setProgress] = useState(0);

  useEffect(() => {
    setRes(null); setError(''); setProgress(0);
    if (!a || !b) return;
    let live = true;
    const ctl = new AbortController();
    // Both files are read in chunks in a background worker: one pass gives the byte comparison and both SHA-256 sums.
    const hasher = createHasher();
    setBusy(true);
    (async () => {
      try {
        const diff = await hasher.compare(a, b, (done, total) => { if (live) setProgress(total ? done / total : 1); }, ctl.signal);
        const [sa, sb] = [await describe(a, diff.hashA), await describe(b, diff.hashB)];
        const around = diff.identical ? 0 : Math.max(0, diff.firstDiff - (diff.firstDiff % 16) - 32);
        const [hexA, hexB] = diff.identical ? ['', ''] : [await dumpAt(a, around), await dumpAt(b, around)];
        if (live) setRes({ a: sa, b: sb, diff, around, hexA, hexB });
      } catch (e) { if (live && (e as Error).name !== 'AbortError') setError((e as Error).message); }
      finally { hasher.close(); if (live) setBusy(false); }
    })();
    return () => { live = false; ctl.abort(); };
  }, [a, b]);

  const bothText = !!res && res.a.text !== null && res.b.text !== null;
  const d = res?.diff;
  const report = res && d ? [
    `Result: ${d.identical ? 'identical' : 'different'}`,
    `A: ${res.a.name} | ${res.a.size} bytes | SHA-256 ${res.a.hash}`,
    `B: ${res.b.name} | ${res.b.size} bytes | SHA-256 ${res.b.hash}`,
    d.identical ? '' : `First difference at byte ${d.firstDiff} (0x${d.firstDiff.toString(16)})`,
  ].filter(Boolean).join('\n') : '';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b border-line bg-panel p-3 md:flex-row">
        <Slot label="File A" file={a} onFile={setA} />
        <IconButton label="Swap A and B" icon="ArrowLeftRight" className="self-center" disabled={!a && !b} onClick={() => { setA(b); setB(a); }} />
        <Slot label="File B" file={b} onFile={setB} />
      </div>
      {error ? (
        <div className="p-3"><div className="flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3 text-xs text-fg-muted"><Icon name="CircleAlert" size={15} className="shrink-0 text-danger" />{error}</div></div>
      ) : !res || !d ? (
        <Empty icon={busy ? 'LoaderCircle' : 'FileDiff'} title={busy ? `Comparing ${Math.round(progress * 100)}%` : 'Choose two files to compare'} hint="Both files are read on this device in chunks, in the background, so files of any size work. Nothing is uploaded.">
          {busy && <div className="mt-3 h-1.5 w-56 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} /></div>}
        </Empty>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-line">
            <div className="flex flex-wrap items-center gap-2.5 px-3 py-2.5">
              <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg', d.identical ? 'bg-accent/10 text-accent' : 'bg-warn/10 text-warn')}><Icon name={d.identical ? 'Equal' : 'EqualNot'} size={16} /></div>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-fg">{d.identical ? 'The files are identical' : 'The files are different'}</div>
                <div className="text-xs text-fg-muted">
                  {d.identical ? `Every one of the ${d.sizeA.toLocaleString()} bytes matches.`
                    : d.firstDiff === Math.min(d.sizeA, d.sizeB) && d.sizeA !== d.sizeB ? `The shorter file matches the start of the longer one. They part at byte ${d.firstDiff.toLocaleString()}.`
                    : `First difference at byte ${d.firstDiff.toLocaleString()} (0x${d.firstDiff.toString(16)}). ${d.differing.toLocaleString()} byte${d.differing === 1 ? '' : 's'} differ in total.`}
                </div>
              </div>
              <Badge tone={bothText ? 'accent' : 'muted'}>{bothText ? 'Text' : 'Binary'}</Badge>
              <Button onClick={() => copyText(report, 'Report copied')}><Icon name="Copy" size={13} />Copy report</Button>
            </div>
            <table className="w-full table-fixed border-collapse">
              <thead><tr className="text-left text-2xs uppercase tracking-wider text-fg-subtle"><th className="w-28 px-3 py-1 font-medium" /><th className="px-3 py-1 font-medium">File A</th><th className="px-3 py-1 font-medium">File B</th><th className="w-16" /></tr></thead>
              <tbody>
                <Row label="Size" a={`${formatBytes(res.a.size)} (${res.a.size.toLocaleString()} bytes)`} b={`${formatBytes(res.b.size)} (${res.b.size.toLocaleString()} bytes)`} same={res.a.size === res.b.size} />
                <Row label="SHA-256" a={res.a.hash} b={res.b.hash} mono same={res.a.hash === res.b.hash} />
                <Row label="Type" a={res.a.type} b={res.b.type} same={res.a.type === res.b.type} />
                <Row label="Modified" a={res.a.modified ? new Date(res.a.modified).toLocaleString() : 'Unknown'} b={res.b.modified ? new Date(res.b.modified).toLocaleString() : 'Unknown'} />
              </tbody>
            </table>
          </div>
          {bothText ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <PaneHead title="Text diff" right={<Segmented value={layout} onChange={setLayout} items={[{ value: 'split', label: 'Side by side' }, { value: 'inline', label: 'Inline' }]} />}>
                <span className="truncate font-mono text-2xs text-fg-subtle">{res.a.name} → {res.b.name}</span>
              </PaneHead>
              <div className="min-h-0 flex-1"><Suspense fallback={null}><CodeDiff original={res.a.text!} modified={res.b.text!} sideBySide={layout === 'split'} /></Suspense></div>
            </div>
          ) : d.identical ? (
            <Empty icon="Check" title="Nothing to show" hint="Binary files with the same content have no differences to list." />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <PaneHead title="Bytes around the first difference"><span className="font-mono text-2xs text-fg-subtle">offset {d.firstDiff.toLocaleString()}</span></PaneHead>
              <div className="grid min-h-0 flex-1 grid-cols-1 gap-px overflow-auto bg-line scroll-thin lg:grid-cols-2">
                {[res.hexA, res.hexB].map((hex, i) => (
                  <div key={i} className="min-w-0 bg-panel p-3">
                    <div className="mb-1.5 flex items-center justify-between"><span className="eyebrow">File {i ? 'B' : 'A'}</span><IconButton label="Copy hex" icon="Copy" onClick={() => copyText(hex)} /></div>
                    <pre className="overflow-x-auto font-mono text-[11.5px] leading-[18px] text-fg-muted scroll-thin">{hex}</pre>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

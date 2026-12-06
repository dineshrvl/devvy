import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, TextInput } from '~/components/ui';
import { cn, formatBytes } from '~/lib/util';
import { isBackendDown, ocrBackend, type OcrLanguage } from './_backend';

type Job = { state: 'sizing' } | { state: 'offer'; bytes: number } | { state: 'loading'; received: number; total: number } | { state: 'failed'; message: string };

/** Order for the list: installed first, then by name. */
export function sortLanguages(list: OcrLanguage[]): OcrLanguage[] {
  return [...list].sort((a, b) => Number(b.installed) - Number(a.installed) || a.name.localeCompare(b.name));
}
export function filterLanguages(list: OcrLanguage[], query: string): OcrLanguage[] {
  const q = query.trim().toLowerCase();
  return q ? list.filter((l) => l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q)) : list;
}

export default function OcrLanguagesView(_: ToolViewProps) {
  const [list, setList] = useState<OcrLanguage[] | null>(null);
  const [folder, setFolder] = useState('');
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const aborts = useRef(new Map<string, AbortController>());
  const setJob = (code: string, job: Job | null) => setJobs((j) => { const next = { ...j }; if (job) next[code] = job; else delete next[code]; return next; });

  const refresh = useCallback(async () => {
    try {
      const res = await ocrBackend.list();
      setList(res.languages.filter((l) => !['osd', 'snum', 'equ'].includes(l.code))); setFolder(res.folder); setAvailable(res.available); setError('');
    } catch (e) {
      setList([]);
      setError(isBackendDown(e) ? 'The Devvy backend is not running. Start it to see and download OCR languages.' : (e as Error).message);
    }
  }, []);
  useEffect(() => { void refresh(); const held = aborts.current; return () => held.forEach((a) => a.abort()); }, [refresh]);

  const offer = async (code: string) => {
    setJob(code, { state: 'sizing' });
    try { setJob(code, { state: 'offer', bytes: await ocrBackend.size(code) }); }
    catch (e) { setJob(code, { state: 'failed', message: (e as Error).message }); }
  };
  const start = async (code: string, bytes: number) => {
    const abort = new AbortController();
    aborts.current.set(code, abort);
    setJob(code, { state: 'loading', received: 0, total: bytes });
    try {
      await ocrBackend.download(code, (received, total) => setJob(code, { state: 'loading', received, total: total || bytes }), abort.signal);
      setJob(code, null);
      await refresh();
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') setJob(code, null);
      else setJob(code, { state: 'failed', message: (e as Error).message });
    }
    aborts.current.delete(code);
  };
  const remove = async (code: string) => {
    try { await ocrBackend.remove(code); await refresh(); } catch (e) { setJob(code, { state: 'failed', message: (e as Error).message }); }
  };

  const shown = useMemo(() => filterLanguages(sortLanguages(list ?? []), query), [list, query]);
  const installed = (list ?? []).filter((l) => l.installed);
  if (list === null) return <Empty icon="Languages" title="Asking the backend which languages it has" />;
  if (error && !list.length) return <Empty icon="Languages" title="OCR languages are not available" hint={<span className="text-danger">{error}</span>}><Button className="mt-2" onClick={() => void refresh()}>Try again</Button></Empty>;
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-line px-2 py-1">
        <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by language or code, for example Hindi or deu" className="w-72" />
        <span className="text-2xs text-fg-subtle">{installed.length} installed of {list.length}: {installed.map((l) => l.name).join(', ')}</span>
        <Button variant="ghost" className="ml-auto" onClick={() => void refresh()}><Icon name="RefreshCw" size={13} />Refresh</Button>
      </div>
      {!available && <div className="shrink-0 border-b border-line bg-warn/10 px-3 py-1 text-2xs text-warn">Tesseract is not installed on this computer (it is the OCR engine), so OCR cannot work yet. Install it, then try again: Windows: winget install UB-Mannheim.TesseractOCR · macOS: brew install tesseract · Linux: sudo apt install tesseract-ocr. Languages can still be downloaded.</div>}
      <div className="shrink-0 border-b border-line px-3 py-1 text-2xs text-fg-subtle">Downloaded from github.com/tesseract-ocr/tessdata_fast (Apache-2.0) by the backend, into {folder || 'its data folder'}. Each language is used by every OCR tool once installed.</div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-2">
        <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {shown.map((l) => {
            const job = jobs[l.code];
            return (
              <div key={l.code} className={cn('rounded-lg border p-2', l.installed ? 'border-accent/30 bg-accent/5' : 'border-line')}>
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg">{l.name}</span>
                  <code className="text-2xs text-fg-subtle">{l.code}</code>
                  {l.installed && <Badge tone={l.source === 'system' ? 'muted' : 'accent'}>{l.source === 'system' ? 'With Tesseract' : 'Installed'}</Badge>}
                </div>
                <div className="mt-1.5 flex min-h-7 items-center gap-2 text-2xs text-fg-muted">
                  {l.installed ? (
                    <>
                      <span>{l.bytes ? formatBytes(l.bytes) : ''}</span>
                      {l.source === 'downloaded' && <Button variant="ghost" className="ml-auto" onClick={() => void remove(l.code)}><Icon name="Trash2" size={12} />Remove</Button>}
                    </>
                  ) : job?.state === 'loading' ? (
                    <>
                      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuemin={0} aria-valuemax={job.total || 1} aria-valuenow={job.received} aria-label={`Downloading ${l.name}`}>
                        <div className="h-full bg-accent transition-[width]" style={{ width: `${job.total ? Math.min(100, (job.received / job.total) * 100) : 5}%` }} />
                      </div>
                      <span className="shrink-0 tabular-nums">{formatBytes(job.received)} of {job.total ? formatBytes(job.total) : '?'}</span>
                      <Button variant="ghost" onClick={() => aborts.current.get(l.code)?.abort()}>Cancel</Button>
                    </>
                  ) : job?.state === 'offer' ? (
                    <>
                      <span>{formatBytes(job.bytes)} to download</span>
                      <Button variant="primary" className="ml-auto" onClick={() => void start(l.code, job.bytes)}><Icon name="Download" size={12} />Download {formatBytes(job.bytes)}</Button>
                      <Button variant="ghost" onClick={() => setJob(l.code, null)}>Not now</Button>
                    </>
                  ) : job?.state === 'sizing' ? (
                    <span className="flex items-center gap-1"><Icon name="Loader" size={12} className="animate-spin" />Checking the size</span>
                  ) : (
                    <>
                      {job?.state === 'failed' ? <span className="min-w-0 flex-1 text-danger">{job.message}</span> : <span>Not installed</span>}
                      {l.downloadable && <Button className="ml-auto" onClick={() => void offer(l.code)}><Icon name="Download" size={12} />{job?.state === 'failed' ? 'Try again' : 'Download'}</Button>}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {!shown.length && <div className="p-6 text-center text-xs text-fg-subtle">No language matches "{query}".</div>}
      </div>
    </div>
  );
}

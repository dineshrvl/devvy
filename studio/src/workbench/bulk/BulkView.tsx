/**
 * Bulk: run the tool on screen once per row of a sheet or list, or once per file, with its own `run`.
 * Rows come from CSV, TSV, Excel, ODS, JSON or pasted text; columns are matched to the tool's fields; text
 * results become new columns of the same sheet and files go into a ZIP named from the columns. Nothing
 * leaves the device except what the tool itself sends to the local engine. Loaded on first use.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Panel, PanelGroup } from '~/components/panels';
import { bulkKey, bulkPlan, type BulkPlan } from '~/core/bulk';
import { withDefaults } from '~/core/runner';
import type { InputSpec, Mode, Tool } from '~/core/types';
import { api } from '~/platform/api';
import { fromHostFile } from '~/platform/files';
import { inHost, request, type HostFile } from '~/platform/host';
import { noteToolUse } from '~/platform/usage';
import { activeVars, tabFiles, useStore, type Tab } from '~/state/store';
import { Badge, Button, Empty, Icon, Segmented, Select, TextInput, inputCls } from '~/components/ui';
import { cn, download, formatBytes } from '~/lib/util';
import { Fields } from '../Fields';
import { FileDrop } from '../FileDrop';
import { Handle, PaneHead } from '../Workbench';
import {
  autoMap, Batch, defaultTemplate, fileNames, readSheet, resultColumns, resultSheet, runItem, SHEET_ACCEPT, statusText, summarySheet,
  targetsOf, templateProblems, type BulkSettings, type Item, type ItemResult, type Sheet, type Source,
} from './engine';
import { combinedPdf, csvBlob, xlsxBlob, zipBlob } from './export';

type FileSpec = Extract<InputSpec, { kind: 'file' }>;
const SHOWN = 300;

function accepts(file: File, accept?: string) {
  if (!accept) return true;
  return accept.split(',').map((a) => a.trim().toLowerCase()).some((a) =>
    a.startsWith('.') ? file.name.toLowerCase().endsWith(a) : a.endsWith('/*') ? file.type.startsWith(a.slice(0, -1)) : file.type === a);
}

export default function BulkView({ tool, mode, tab, locked }: { tool: Tool; mode: Mode; tab: Tab; locked: boolean }) {
  const plan = bulkPlan(mode) as BulkPlan;
  const store = useStore();
  const vars = useStore(activeVars);
  const key = bulkKey(mode.id);
  const settings: BulkSettings = (tab.values[key]?.opt ?? {}) as BulkSettings;
  const pasted = tab.values[key]?.input?.paste ?? '';
  const save = (patch: Partial<BulkSettings>) => store.patchValues(tab.id, key, { opt: patch });
  const source: 'rows' | 'files' = plan.input === 'both' ? settings.source ?? 'rows' : plan.input;

  // The tool's own values: the same for every row unless a column says otherwise.
  const singleKey = `${tab.id}:${mode.id}`;
  const singleFiles = useSyncExternalStore(tabFiles.subscribe, () => tabFiles.get(singleKey));
  const single = tab.values[mode.id];
  const opt = useMemo(() => withDefaults(mode, single?.opt), [mode, single?.opt]);
  const bulkFilesKey = `${tab.id}:${key}`;
  const bulkFiles = useSyncExternalStore(tabFiles.subscribe, () => tabFiles.get(bulkFilesKey));
  const dataFile = bulkFiles.sheet?.[0];
  const pickedFiles = useMemo(() => bulkFiles.items ?? [], [bulkFiles.items]);

  // ---- rows ----
  const targets = useMemo(() => targetsOf(mode), [mode]);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [readError, setReadError] = useState('');
  useEffect(() => {
    if (source !== 'rows') return;
    let stale = false;
    const src = dataFile ?? (pasted.trim() ? pasted : null);
    if (!src) { setSheet(null); setReadError(''); return; }
    const t = setTimeout(() => {
      readSheet(src, { sheet: settings.sheet, header: settings.header ?? 'auto', hints: targets.flatMap((x) => [x.id, x.label]) })
        .then((s) => { if (!stale) { setSheet(s); setReadError(''); } })
        .catch((e) => { if (!stale) { setSheet(null); setReadError((e as Error).message); } });
    }, typeof src === 'string' ? 250 : 0);
    return () => { stale = true; clearTimeout(t); };
  }, [source, dataFile, pasted, settings.sheet, settings.header, targets]);
  const columns = useMemo(() => sheet?.columns ?? [], [sheet]);
  const map = useMemo(() => (sheet ? autoMap(mode, plan, columns, settings.map ?? {}) : {}), [sheet, mode, plan.target, columns, settings.map]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- files ----
  const fileSpec = (mode.inputs ?? []).find((i) => i.id === plan.target && i.kind === 'file') as FileSpec | undefined;
  const accept = fileSpec?.accept;
  const addFiles = (list: File[]) => {
    const ok = list.filter((f) => !f.name.startsWith('.') && accepts(f, accept));
    if (ok.length < list.length) toast.message(`${list.length - ok.length} file${list.length - ok.length === 1 ? '' : 's'} left out: not a kind this tool takes`);
    if (ok.length) tabFiles.set(bulkFilesKey, 'items', [...pickedFiles, ...ok]);
  };

  // ---- items ----
  const items: Item[] = useMemo(() => (source === 'files'
    ? pickedFiles.map((file, i) => ({ n: i + 1, file }))
    : (sheet?.rows ?? []).map((row, i) => ({ n: i + 1, row }))), [source, pickedFiles, sheet]);
  const [limitOk, setLimitOk] = useState(false);
  const over = items.length > plan.max;
  const runnable = over && limitOk ? items.slice(0, plan.max) : over ? [] : items;

  // ---- run ----
  const backend = mode.runsOn === 'backend' || !!mode.usesBackendWhenAvailable || !!tool.needsBackend;
  const concurrency = backend ? 2 : source === 'files' || plan.output === 'files' ? 3 : 4;
  const keepList = settings.keep ?? plan.keep;
  const keepExplicit = settings.keep != null;
  const [, setVersion] = useState(0);
  const batch = useRef<Batch | null>(null);
  const batchItems = useRef<Item[]>([]);
  const redraw = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bump = useCallback(() => { if (!redraw.current) redraw.current = setTimeout(() => { redraw.current = null; setVersion((v) => v + 1); }, 120); }, []);
  useEffect(() => () => { batch.current?.cancel(); if (redraw.current) clearTimeout(redraw.current); }, []);
  const runOne = useCallback((item: Item, signal: AbortSignal) => runItem({ mode, plan, map, single: { input: single?.input ?? {}, opt, files: singleFiles }, item, source, vars, api, signal, keep: keepList, keepExplicit }),
    [mode, plan, map, single?.input, opt, singleFiles, source, vars, keepList, keepExplicit]);
  const nameProblems = settings.name ? templateProblems(settings.name, source === 'files' ? ['file', 'name', 'ext', 'folder'] : columns) : [];

  const start = () => {
    if (locked || !runnable.length) return;
    batch.current?.cancel();
    batchItems.current = runnable;
    const b = new Batch(runnable.length, (i, signal) => runOne(runnable[i], signal), concurrency, bump);
    batch.current = b;
    noteToolUse(tool.id);
    void b.run().then(() => {
      const c = b.counts;
      if (b.state === 'done') toast.success(`Bulk run finished: ${c.ok} done${c.error ? `, ${c.error} failed` : ''}${c.skipped ? `, ${c.skipped} skipped` : ''}.`);
    });
  };
  const b = batch.current;
  const counts = b?.counts;
  const running = b?.state === 'running' || b?.state === 'paused';

  // A preview of the first item, so the files and columns to keep can be chosen before the run.
  const [preview, setPreview] = useState<ItemResult | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const doPreview = useCallback(async () => {
    if (!items.length || locked) return;
    setPreviewing(true);
    const ac = new AbortController();
    const r = await runOne(items[0], ac.signal);
    setPreview(r);
    setPreviewing(false);
  }, [items, runOne, locked]);
  useEffect(() => {
    if (backend || !items.length) { setPreview(null); return; }
    const t = setTimeout(() => { void doPreview(); }, 400);
    return () => clearTimeout(t);
  }, [items[0], runOne]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every part and column seen, for the "Keep" choice.
  const seen = useMemo(() => {
    const all = [preview, ...(b?.results ?? []).slice(0, 50)].filter((r): r is ItemResult => !!r && r.status === 'ok');
    const parts = [...new Set(all.flatMap((r) => r.files.map((f) => f.part)))];
    const rc = resultColumns(all);
    return { parts, fields: rc.names.map((k) => rc.rename.get(k) ?? k) };
  }, [preview, b?.results, counts?.done]); // eslint-disable-line react-hooks/exhaustive-deps
  const isKept = (name: string, pool: string[]) => {
    if (!keepList) return true;
    const any = pool.some((p) => keepList.includes(p));
    return keepList.includes(name) || (!any && !keepExplicit);
  };
  const toggleKeep = (name: string) => {
    const now = [...seen.parts.filter((p) => isKept(p, seen.parts)), ...seen.fields.filter((f) => isKept(f, seen.fields))];
    save({ keep: now.includes(name) ? now.filter((x) => x !== name) : [...now, name] });
  };

  // ---- downloads ----
  const template = settings.name ?? defaultTemplate(source, columns);
  const doneItems = batchItems.current;
  const names = useMemo(() => (b ? fileNames(doneItems, b.results, template) : []), [b, counts?.done, template, doneItems]); // eslint-disable-line react-hooks/exhaustive-deps
  const allFiles = useMemo(() => (b ? doneItems.flatMap((_, i) => (b.results[i]?.status === 'ok' ? b.results[i]!.files.map((f, k) => ({ name: names[i]?.[k] ?? f.name, blob: f.blob })) : [])) : []), [b, names, doneItems, counts?.done]); // eslint-disable-line react-hooks/exhaustive-deps
  const [exporting, setExporting] = useState('');
  const base = `${mode.id}-bulk`;
  const sheetOut = () => resultSheet(doneItems, columns, b!.results, names, (f) => isKept(f, seen.fields));
  const summaryOut = () => summarySheet(doneItems, b!.results, names);
  const exportAs = async (what: 'csv' | 'xlsx' | 'zip' | 'pdf' | 'summary') => {
    if (!b) return;
    setExporting(what);
    try {
      if (what === 'csv') download(csvBlob(sheetOut()), `${base}.csv`);
      if (what === 'summary') download(csvBlob(summaryOut()), `${base}-summary.csv`);
      if (what === 'xlsx') download(await xlsxBlob([{ name: 'Results', ...sheetOut() }, { name: 'Summary', ...summaryOut() }]), `${base}.xlsx`);
      if (what === 'zip') {
        const summary = { name: 'summary.csv', blob: csvBlob(summaryOut()) };
        const sheetFile = source === 'rows' || seen.fields.length ? [{ name: 'results.csv', blob: csvBlob(sheetOut()) }] : [];
        download(await zipBlob([...allFiles, ...sheetFile, summary], (d, t) => setExporting(`zip ${d}/${t}`)), `${base}.zip`);
      }
      if (what === 'pdf') {
        const r = await combinedPdf(allFiles, (d, t) => setExporting(`pdf ${d}/${t}`));
        download(r.blob, `${base}.pdf`);
        if (r.skipped) toast.message(`${r.skipped} file${r.skipped === 1 ? ' is' : 's are'} not a PDF or a picture and ${r.skipped === 1 ? 'was' : 'were'} left out of the combined PDF.`);
      }
    } catch (e) { toast.error((e as Error).message || String(e)); } finally { setExporting(''); }
  };

  // ---- the screen ----
  const setMap = (id: string, s: Source | null) => save({ map: { ...map, [id]: s } });
  // Other files the tool takes (a logo, a watermark picture): the same for every row or file. A tool that reads its
  // text from a row or a file, with a file input as another way in (the CSV tools), does not show that input.
  const hasCode = (mode.inputs ?? []).some((i) => i.kind === 'code');
  const otherFileInputs = (mode.inputs ?? []).filter((i): i is FileSpec => i.kind === 'file' && (source === 'rows' ? !hasCode : !!fileSpec && i.id !== fileSpec.id));
  const kind = source === 'files' ? 'file' : 'row';
  const plural = (n: number, w = kind) => `${n.toLocaleString('en-GB')} ${w}${n === 1 ? '' : 's'}`;

  const inputPanel = (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="Bulk input" right={plan.input === 'both' ? <Segmented value={source} onChange={(v) => save({ source: v })} aria-label="Run on"
        items={[{ value: 'rows', label: 'Rows' }, { value: 'files', label: 'Files' }]} /> : undefined} />
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
        {source === 'rows' ? (<>
          <SheetPicker file={dataFile} onFile={(f) => tabFiles.set(bulkFilesKey, 'sheet', f ? [f] : [])} />
          {!dataFile && (
            <div>
              <label htmlFor="bulk-paste" className="mb-1 block text-xs text-fg-muted">Or paste a list: one per line, or columns copied from a spreadsheet</label>
              <textarea id="bulk-paste" value={pasted} rows={6} spellCheck={false} placeholder={'name,email\nAsha,asha@example.com\n…'}
                onChange={(e) => store.patchValues(tab.id, key, { input: { paste: e.target.value } })} className={cn(inputCls, 'h-auto resize-y py-1.5 font-mono leading-5')} />
            </div>
          )}
          {readError && <div className="text-2xs text-danger">{readError}</div>}
          {sheet && (<>
            <div className="grid grid-cols-2 gap-2">
              {sheet.sheets.length > 1 && (
                <div className="col-span-2">
                  <div className="mb-1 text-xs text-fg-muted">Sheet</div>
                  <Select value={sheet.sheet} onChange={(v) => save({ sheet: v })} choices={sheet.sheets.map((s) => ({ value: s, label: s }))} aria-label="Sheet" />
                </div>
              )}
              <div>
                <div className="mb-1 text-xs text-fg-muted">First row</div>
                <Select value={settings.header ?? 'auto'} onChange={(v) => save({ header: v as BulkSettings['header'] })} aria-label="First row"
                  choices={[{ value: 'auto', label: `Detect (${sheet.detected ? 'names' : 'data'})` }, { value: 'yes', label: 'Column names' }, { value: 'no', label: 'Data' }]} />
              </div>
              <div className="self-end pb-1.5 text-2xs text-fg-subtle">{plural(sheet.rows.length)} · {plural(columns.length, 'column')}</div>
            </div>
            <div>
              <div className="eyebrow mb-1.5">Fill each field from</div>
              <div className="overflow-hidden rounded-lg border border-line">
                {targets.filter((t) => !t.spec?.showIf || t.spec.showIf(opt) || map[t.id]).map((t, i) => {
                  const s = map[t.id];
                  const value = !s ? '' : 'col' in s ? `col:${s.col}` : 'tpl';
                  return (
                    <div key={t.id} className={cn('px-2.5 py-1.5', i > 0 && 'border-t border-line')}>
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-xs text-fg" title={t.label}>{t.label}</span>
                        <Select className="w-[48%]" aria-label={`Value for ${t.label}`} value={value}
                          onChange={(v) => setMap(t.id, !v ? null : v === 'tpl' ? { tpl: s && 'col' in s ? `{${s.col}}` : columns.map((c) => `{${c}}`).slice(0, 2).join(' ') } : { col: v.slice(4) })}
                          choices={[{ value: '', label: 'Same for every row' }, ...columns.map((c) => ({ value: `col:${c}`, label: `Column: ${c}` })), ...(t.kind === 'text' || t.kind === 'code' ? [{ value: 'tpl', label: 'Template…' }] : [])]} />
                      </div>
                      {s && 'tpl' in s && (
                        <TextInput className="mt-1 font-mono" value={s.tpl} aria-label={`Template for ${t.label}`} onChange={(e) => setMap(t.id, { tpl: e.target.value })} placeholder="{first} {last}" />
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="mt-1.5 text-2xs text-fg-subtle">Fields left as "Same for every row" take the value in Options. A template mixes columns: {'{first} {last}'}, {'{name|upper}'}, {'{n}'} for the row number.</p>
            </div>
          </>)}
        </>) : (
          <FilesPicker files={pickedFiles} accept={accept} onAdd={addFiles} onClear={() => tabFiles.set(bulkFilesKey, 'items', [])} />
        )}
        {otherFileInputs.map((spec) => (
          <div key={spec.id} className="overflow-hidden rounded-lg border border-line">
            <PaneHead title={`${spec.label ?? 'File'} (every ${kind})`} />
            <div className="flex min-h-[120px] flex-col">
              <FileDrop spec={spec} tool={tool} mode={mode} files={singleFiles[spec.id] ?? []} onFiles={(f) => tabFiles.set(singleKey, spec.id, f)} active={false} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const pct = counts ? Math.round((counts.done / Math.max(1, counts.total)) * 100) : 0;
  const elapsed = b ? ((b.state === 'done' || b.state === 'cancelled' ? b.finished : performance.now()) - b.started) / 1000 : 0;
  const resultCols = useMemo(() => (b ? resultColumns(b.results) : { names: [], rename: new Map<string, string>() }), [b, counts?.done]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownCols = resultCols.names.map((k) => [k, resultCols.rename.get(k) ?? k] as const).filter(([, n]) => isKept(n, seen.fields)).slice(0, 3);

  const runPanel = (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="Run and results" right={<>
        {b && counts && counts.done > 0 && <>
          <Button variant="ghost" onClick={() => exportAs('csv')} disabled={!!exporting} title="The sheet with the results as new columns">Sheet CSV</Button>
          <Button variant="ghost" onClick={() => exportAs('xlsx')} disabled={!!exporting} title="The sheet with the results, and a summary sheet">Excel</Button>
          {allFiles.length > 0 && <Button variant="ghost" onClick={() => exportAs('zip')} disabled={!!exporting} title="Every file, named from the template, with summary.csv">ZIP</Button>}
          {allFiles.length > 0 && plan.combine && <Button variant="ghost" onClick={() => exportAs('pdf')} disabled={!!exporting} title="The PDFs and pictures as one PDF, in row order">One PDF</Button>}
        </>}
      </>}>
        {exporting && <span className="flex items-center gap-1 text-2xs text-fg-subtle"><Icon name="LoaderCircle" size={12} className="animate-spin" />{exporting.replace(/^\w+ ?/, 'Preparing ')}</span>}
      </PaneHead>
      <div className="min-h-0 flex-1 overflow-auto p-3 scroll-thin">
        <div className="flex flex-wrap items-center gap-2">
          {!running && <Button variant="primary" onClick={start} disabled={locked || !runnable.length}><Icon name="Play" size={13} />Run {runnable.length ? plural(runnable.length) : ''}</Button>}
          {b?.state === 'running' && <Button onClick={() => b.pause()}><Icon name="Pause" size={13} />Pause</Button>}
          {b?.state === 'paused' && <Button variant="primary" onClick={() => b.resume()}><Icon name="Play" size={13} />Resume</Button>}
          {running && <Button variant="danger" onClick={() => b!.cancel()}><Icon name="Square" size={13} />Cancel</Button>}
          {!running && b && counts && counts.error > 0 && <Button onClick={() => void b.retryFailed()}><Icon name="RotateCcw" size={13} />Retry {plural(counts.error, 'failed')}</Button>}
          {!running && b?.state === 'cancelled' && counts && counts.done < counts.total && <Button onClick={() => void b.rest()}><Icon name="SkipForward" size={13} />Run the other {counts.total - counts.done}</Button>}
          {backend && <Badge tone="info">Runs in the Devvy engine, {concurrency} at a time</Badge>}
        </div>
        {backend && store.backendUp === false && <p className="mt-2 text-2xs text-warn">The Devvy engine is not running. Start it from Settings, then run.</p>}
        {over && (
          <div className="mt-2 rounded-lg border border-warn/40 bg-warn/[0.07] p-2.5 text-xs text-fg-muted">
            This {source === 'files' ? 'selection' : 'list'} has {plural(items.length)}. Bulk runs up to {plan.max.toLocaleString('en-GB')} {kind}s at a time for this tool{plan.output === 'files' ? ', since every file it makes is kept until you download it' : ''}.
            Split it, or <button type="button" className="text-accent hover:underline" onClick={() => setLimitOk(true)} disabled={limitOk}>{limitOk ? `the first ${plan.max.toLocaleString('en-GB')} will run` : `run the first ${plan.max.toLocaleString('en-GB')}`}</button>.
          </div>
        )}
        {b && counts && (
          <div className="mt-3">
            <div className="h-1.5 overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
              <div className={cn('h-full rounded-full transition-[width]', counts.error ? 'bg-warn' : 'bg-accent')} style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-2xs text-fg-subtle">
              <span>{counts.done.toLocaleString('en-GB')} of {counts.total.toLocaleString('en-GB')}</span>
              <span className="text-accent">{counts.ok.toLocaleString('en-GB')} done</span>
              {counts.error > 0 && <span className="text-danger">{counts.error.toLocaleString('en-GB')} failed</span>}
              {counts.skipped > 0 && <span>{counts.skipped.toLocaleString('en-GB')} skipped</span>}
              <span>{elapsed.toFixed(1)} s{counts.done > 1 && elapsed > 0 ? ` · ${Math.round(counts.done / elapsed).toLocaleString('en-GB')}/s` : ''}</span>
              {b.state === 'paused' && <span className="text-warn">Paused</span>}
              {b.state === 'cancelled' && <span className="text-warn">Cancelled</span>}
              {allFiles.length > 0 && <span>{plural(allFiles.length, 'file')} · {formatBytes(allFiles.reduce((n, f) => n + f.blob.size, 0))}</span>}
            </div>
          </div>
        )}

        {(seen.parts.length > 0 || allFiles.length > 0 || source === 'files' || plan.output === 'files') && (
          <div className="mt-4">
            <label htmlFor="bulk-name" className="eyebrow mb-1 block">File names</label>
            <TextInput id="bulk-name" className="font-mono" value={template} onChange={(e) => save({ name: e.target.value })} placeholder={source === 'files' ? '{file}' : '{n}-{name}'} />
            <p className={cn('mt-1 text-2xs', nameProblems.length ? 'text-danger' : 'text-fg-subtle')}>
              {nameProblems.length ? `No column named ${nameProblems.map((p) => `"${p}"`).join(', ')}. ` : ''}
              {source === 'files' ? '{file} is the file\'s name, {folder} its folder, {n} its number.' : `Use {column} for a column${columns.length ? ` (${columns.slice(0, 4).map((c) => `{${c}}`).join(', ')}${columns.length > 4 ? '…' : ''})` : ''}, {n} for the row number, / for folders.`} The extension is added, unsafe characters are replaced and repeated names get -2, -3.
            </p>
          </div>
        )}
        {(seen.parts.length + seen.fields.length > 1) && (
          <div className="mt-4">
            <div className="eyebrow mb-1">Keep {previewing && <Icon name="LoaderCircle" size={11} className="ml-1 inline animate-spin" />}</div>
            <div className="flex flex-wrap gap-1.5">
              {seen.parts.map((p) => <KeepChip key={`p:${p}`} on={isKept(p, seen.parts)} label={p} icon="File" onClick={() => toggleKeep(p)} />)}
              {seen.fields.map((f) => <KeepChip key={`f:${f}`} on={isKept(f, seen.fields)} label={f} icon="Columns3" onClick={() => toggleKeep(f)} />)}
            </div>
            <p className="mt-1 text-2xs text-fg-subtle">Files go in the ZIP; columns are added to the sheet. {b && keepExplicit ? 'Files ticked after a run are made on the next run.' : 'Found by trying the first item.'}</p>
          </div>
        )}
        {preview?.status === 'error' && !b && <p className="mt-3 text-2xs text-danger">The first {kind} gives an error: {preview.message}</p>}

        {b && doneItems.length > 0 ? (
          <div className="mt-4 overflow-auto rounded-lg border border-line">
            <table className="w-full text-left text-2xs">
              <thead className="bg-raised text-fg-muted">
                <tr><th className="px-2 py-1 font-medium">#</th><th className="px-2 py-1 font-medium">{source === 'files' ? 'File' : columns[0] ?? 'Row'}</th><th className="px-2 py-1 font-medium">Status</th>
                  {shownCols.map(([k, n]) => <th key={k} className="px-2 py-1 font-medium">{n}</th>)}<th className="px-2 py-1 font-medium">Output</th></tr>
              </thead>
              <tbody>
                {doneItems.slice(0, SHOWN).map((item, i) => {
                  const r = b.results[i];
                  const f = new Map(r?.fields ?? []);
                  return (
                    <tr key={i} className="border-t border-line align-top">
                      <td className="px-2 py-1 font-mono text-fg-subtle">{item.n}</td>
                      <td className="max-w-[160px] truncate px-2 py-1 text-fg-muted">{item.file?.name ?? String(item.row?.[columns[0]] ?? '')}</td>
                      <td className={cn('px-2 py-1', r?.status === 'error' ? 'text-danger' : r?.status === 'skipped' ? 'text-warn' : r ? 'text-accent' : 'text-fg-subtle')} title={r?.message}>
                        {statusText(r)}{r && r.status !== 'ok' && r.message ? <div className="max-w-[220px] whitespace-normal text-fg-muted">{r.message}</div> : null}
                      </td>
                      {shownCols.map(([k]) => <td key={k} className="max-w-[200px] truncate px-2 py-1 font-mono text-fg">{f.get(k) ?? ''}</td>)}
                      <td className="max-w-[200px] truncate px-2 py-1 text-fg-muted">{(names[i] ?? []).join(', ')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {doneItems.length > SHOWN && <div className="border-t border-line px-2 py-1 text-2xs text-fg-subtle">The first {SHOWN} of {plural(doneItems.length)} are shown. Downloads have them all.</div>}
          </div>
        ) : !items.length ? (
          <div className="mt-6"><Empty icon="Layers" title={source === 'files' ? 'Add the files to run on' : 'Add a sheet or paste a list'}
            hint={source === 'files' ? `Every file is run through ${mode.name} with the same options.` : `Each row is run through ${mode.name}. Text results come back as new columns; files come in a ZIP.`} /></div>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="h-full min-h-0">
      <PanelGroup direction="horizontal" autoSaveId={mode.options?.length ? 'bulk-3' : 'bulk-2'}>
        <Panel id="bulk-in" order={1} defaultSize={34} minSize={20}>{inputPanel}</Panel>
        <Handle />
        <Panel id="bulk-run" order={2} defaultSize={mode.options?.length ? 44 : 66} minSize={24}>{runPanel}</Panel>
        {!!mode.options?.length && (<>
          <Handle />
          <Panel id="bulk-opt" order={3} defaultSize={22} minSize={14} maxSize={40}>
            <div className="flex h-full min-h-0 flex-col bg-canvas/40">
              <PaneHead title="Options (every row)" />
              <div className="min-h-0 flex-1 overflow-auto p-3 scroll-thin">
                <Fields specs={mode.options} values={opt} onChange={(id, v) => store.patchValues(tab.id, mode.id, { opt: { [id]: v } })} dense />
              </div>
            </div>
          </Panel>
        </>)}
      </PanelGroup>
    </div>
  );
}

function KeepChip({ on, label, icon, onClick }: { on: boolean; label: string; icon: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn('flex h-6 max-w-[220px] items-center gap-1 rounded-full border px-2 text-2xs transition-colors', on ? 'border-accent/60 bg-accent/10 text-fg' : 'border-line text-fg-subtle line-through hover:text-fg')}>
      <Icon name={on ? 'Check' : icon} size={11} className={on ? 'text-accent' : ''} /><span className="truncate">{label}</span>
    </button>
  );
}

/** The data file: CSV, TSV, Excel, ODS or JSON. */
function SheetPicker({ file, onFile }: { file?: File; onFile: (f: File | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const pick = async () => {
    if (inHost()) {
      const f = await request<HostFile | null>('openDialog', { types: [{ description: 'Sheets and lists', extensions: ['csv', 'tsv', 'txt', 'xlsx', 'xlsm', 'xls', 'ods', 'json'] }] }).catch(() => null);
      if (f) onFile(fromHostFile(f).file);
      return;
    }
    ref.current?.click();
  };
  return (
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
      className={cn('flex items-center gap-2.5 rounded-lg border border-dashed px-3 py-2.5', over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40')}>
      <input ref={ref} type="file" hidden accept={SHEET_ACCEPT} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      <Icon name="Sheet" size={16} className="shrink-0 text-fg-subtle" />
      {file ? (<>
        <div className="min-w-0 flex-1"><div className="truncate text-xs font-medium text-fg">{file.name}</div><div className="text-2xs text-fg-subtle">{formatBytes(file.size)}</div></div>
        <Button variant="ghost" onClick={() => void pick()}>Replace</Button>
        <Button variant="ghost" onClick={() => onFile(null)}>Remove</Button>
      </>) : (<>
        <div className="min-w-0 flex-1 text-xs text-fg-muted">Drop a CSV, TSV, Excel, ODS or JSON file</div>
        <Button onClick={() => void pick()}><Icon name="FolderOpen" size={13} />Choose</Button>
      </>)}
    </div>
  );
}

/** Many files, or every file in a folder. In VS Code the editor's own file dialog picks them. */
function FilesPicker({ files, accept, onAdd, onClear }: { files: File[]; accept?: string; onAdd: (f: File[]) => void; onClear: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const dir = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const fromHost = async (folder: boolean) => {
    const list = await request<HostFile[] | null>('openFiles', { folder }).catch((e) => { toast.error((e as Error).message); return null; });
    // A folder's files keep their path inside it, for {folder} in the file names.
    if (list?.length) onAdd(list.map((f) => { const file = fromHostFile(f).file; const p = (f as HostFile & { path?: string }).path; if (p) Object.defineProperty(file, 'webkitRelativePath', { value: p }); return file; }));
  };
  const total = files.reduce((n, f) => n + f.size, 0);
  return (
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onAdd([...e.dataTransfer.files]); }}
      className={cn('rounded-lg border border-dashed p-3', over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40')}>
      <input ref={ref} type="file" hidden multiple accept={accept} onChange={(e) => { onAdd([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <input ref={dir} type="file" hidden {...{ webkitdirectory: '', directory: '' }} onChange={(e) => { onAdd([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => (inHost() ? void fromHost(false) : ref.current?.click())}><Icon name="Files" size={13} />Add files</Button>
        <Button onClick={() => (inHost() ? void fromHost(true) : dir.current?.click())}><Icon name="FolderOpen" size={13} />Add a folder</Button>
        {files.length > 0 && <Button variant="ghost" onClick={onClear}>Clear</Button>}
      </div>
      <div className="mt-2 text-2xs text-fg-subtle">{files.length ? `${files.length.toLocaleString('en-GB')} file${files.length === 1 ? '' : 's'} · ${formatBytes(total)}` : 'Or drop files here.'}</div>
      {files.length > 0 && (
        <ul className="mt-2 max-h-[220px] space-y-0.5 overflow-auto text-2xs text-fg-muted scroll-thin">
          {files.slice(0, 200).map((f, i) => <li key={`${f.name}-${i}`} className="truncate">{(f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name}</li>)}
          {files.length > 200 && <li className="text-fg-subtle">and {files.length - 200} more</li>}
        </ul>
      )}
    </div>
  );
}

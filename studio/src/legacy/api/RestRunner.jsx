import React, { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Empty, Field, Icon, IconButton, Note, Select, Switch, TextInput, cn, downloadText, fmtMsSafe } from './rest-runner-ui';
import { parseDataFile, reportOk, runCollection, toHtmlReport, toJUnit, toJsonReport } from './rest-runner';
import { commitVars, currentVars, executeItem } from '@/apitools/engine';

const KIND_LABEL = { http: '', grpc: 'gRPC', ws: 'WS', sse: 'SSE' };

/**
 * The collection runner: pick a folder (or everything), an optional data file, a delay and
 * whether to stop at the first failure, then watch each step finish and export the report.
 */
export default function RestRunner({ collection, initialFolder, envName, cookieJar, onClose }) {
  const [folder, setFolder] = useState(initialFolder ?? '');
  const [off, setOff] = useState({});
  const [iterations, setIterations] = useState(1);
  const [delayMs, setDelayMs] = useState(0);
  const [stopOnFailure, setStopOnFailure] = useState(false);
  const [keepVars, setKeepVars] = useState(true);
  const [data, setData] = useState(null); // { name, rows }
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState(null);
  const [open, setOpen] = useState({});
  const [, bump] = useState(0);
  const abortRef = useRef(null);
  const fileRef = useRef(null);

  const items = useMemo(() => collection.requests.filter((r) => (folder === '' ? true : folder === '__loose' ? !r.folderId : r.folderId === folder)), [collection, folder]);
  const chosen = items.filter((r) => !off[r.id]);
  const runName = folder === '' ? 'Whole collection' : folder === '__loose' ? 'Requests outside folders' : collection.folders.find((f) => f.id === folder)?.name ?? 'Folder';

  const loadData = async (file) => {
    try { const rows = parseDataFile(await file.text(), file.name); setData({ name: file.name, rows }); toast.success(`${rows.length} row${rows.length === 1 ? '' : 's'} read: one iteration each`); }
    catch (e) { toast.error(e.message); }
  };
  const start = async () => {
    if (!chosen.length || running) return;
    const ctrl = new AbortController(); abortRef.current = ctrl;
    setRunning(true); setReport(null); setOpen({});
    const tokenCache = new Map();
    const { report: done, changes } = await runCollection(chosen, currentVars(), (item, vars, info) => executeItem(item, vars, { iteration: info.iteration, iterationCount: info.iterationCount, signal: info.signal, cookieJar, tokenCache }), {
      name: runName, environment: envName, iterations, data: data?.rows ?? [], delayMs, stopOnFailure, keepVariables: keepVars, signal: ctrl.signal,
      onStep: (_s, r) => { setReport({ ...r, steps: [...r.steps] }); bump((n) => n + 1); },
    });
    if (keepVars) commitVars(changes);
    setReport(done); setRunning(false); abortRef.current = null;
  };
  const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const total = chosen.length * (data?.rows.length || iterations);

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-panel" data-testid="rest-runner">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <Icon name="ListChecks" size={14} className="text-fg-muted" /><span className="text-xs font-medium text-fg">Collection runner</span>
        {report && <Badge tone={reportOk(report) ? 'accent' : 'warn'}>{report.totals.passed}/{report.totals.tests} tests passed{report.totals.errors ? `, ${report.totals.errors} error${report.totals.errors > 1 ? 's' : ''}` : ''}</Badge>}
        <div className="ml-auto flex items-center gap-1">
          {report && !running && (
            <>
              <Button onClick={() => downloadText(toJsonReport(report), `run-${stamp()}.json`, 'application/json')}><Icon name="Download" size={12} />JSON</Button>
              <Button onClick={() => downloadText(toJUnit(report), `run-${stamp()}.junit.xml`, 'application/xml')}><Icon name="Download" size={12} />JUnit XML</Button>
              <Button onClick={() => downloadText(toHtmlReport(report), `run-${stamp()}.html`, 'text/html')}><Icon name="Download" size={12} />HTML</Button>
            </>
          )}
          <IconButton label="Close the runner" icon="X" onClick={() => { abortRef.current?.abort(); onClose(); }} />
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="scroll-thin w-80 shrink-0 space-y-3 overflow-auto border-r border-line p-3">
          <Field label="Run"><Select value={folder} onChange={(v) => { setFolder(v); setOff({}); }} choices={[{ value: '', label: `Whole collection (${collection.requests.length})` }, ...collection.folders.map((f) => ({ value: f.id, label: f.name })), { value: '__loose', label: 'Requests outside folders' }]} /></Field>
          <Field label="Environment" hint="Switch it in the Variables pane of the sidebar."><div className="text-xs text-fg">{envName || 'Default'}</div></Field>
          <Field label="Data file" hint="CSV with a header row, or a JSON array of objects. Each row is one iteration; its columns are {{variables}} and pm.iterationData.">
            <div className="flex items-center gap-1.5">
              <input ref={fileRef} type="file" accept=".csv,.json,.txt,text/csv,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) loadData(f); e.target.value = ''; }} />
              <Button onClick={() => fileRef.current?.click()}><Icon name="FileUp" size={12} />{data ? 'Change' : 'Choose a file'}</Button>
              {data && <><span className="min-w-0 truncate text-2xs text-fg-muted">{data.name}, {data.rows.length} rows</span><IconButton label="Remove the data file" icon="X" size={12} onClick={() => setData(null)} /></>}
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Iterations"><TextInput type="number" min={1} max={1000} value={data ? data.rows.length : iterations} disabled={!!data} onChange={(e) => setIterations(Math.min(1000, Math.max(1, Number(e.target.value) || 1)))} /></Field>
            <Field label="Delay (ms)"><TextInput type="number" min={0} max={600000} value={delayMs} onChange={(e) => setDelayMs(Math.min(600000, Math.max(0, Number(e.target.value) || 0)))} /></Field>
          </div>
          <label className="flex items-center justify-between gap-3 text-xs text-fg"><span>Stop at the first failure</span><Switch checked={stopOnFailure} onChange={setStopOnFailure} /></label>
          <label className="flex items-center justify-between gap-3 text-xs text-fg"><span>Keep variables set by scripts</span><Switch checked={keepVars} onChange={setKeepVars} /></label>
          <div>
            <div className="eyebrow mb-1">Order ({chosen.length} of {items.length})</div>
            {items.length === 0 && <div className="text-2xs text-fg-subtle">Nothing here. Save requests to the collection first.</div>}
            {items.map((r, i) => (
              <label key={r.id} className="flex h-6 items-center gap-1.5 text-xs text-fg">
                <input type="checkbox" checked={!off[r.id]} onChange={(e) => setOff((o) => ({ ...o, [r.id]: !e.target.checked }))} className="h-3.5 w-3.5 accent-[rgb(var(--accent))]" />
                <span className="w-4 shrink-0 text-right text-2xs text-fg-subtle">{i + 1}</span>
                <span className="w-10 shrink-0 font-mono text-[10px] text-fg-muted">{KIND_LABEL[r.kind ?? 'http'] || r.request.method.slice(0, 6)}</span>
                <span className="truncate">{r.name}</span>
              </label>
            ))}
          </div>
          <Note>Saved requests hold no secret values: credentials come from variables such as {'{{token}}'}. Files of multipart and file bodies are not kept, so those requests report an error. WebSocket and SSE items are skipped.</Note>
          {running
            ? <Button variant="outline" onClick={() => abortRef.current?.abort()} className="w-full justify-center"><Icon name="X" size={13} />Stop</Button>
            : <Button variant="primary" onClick={start} disabled={!chosen.length} className="w-full justify-center" data-testid="run-start"><Icon name="Play" size={13} />Run {total} request{total === 1 ? '' : 's'}</Button>}
        </div>
        <div className="scroll-thin min-w-0 flex-1 overflow-auto p-3" data-testid="run-results">
          {!report && !running && <Empty icon="ListChecks" title="No run yet" hint="Requests run in the order shown, once per iteration. Each one runs its scripts and checks; the results can be exported as JSON, JUnit XML or HTML." />}
          {report && (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                <span>{report.steps.length}{running ? ` of ${total}` : ''} step{report.steps.length === 1 ? '' : 's'}</span>
                <span>{report.totals.failed} failed test{report.totals.failed === 1 ? '' : 's'}</span>
                {!running && <span>{(report.durationMs / 1000).toFixed(2)} s</span>}
                {report.stopped && <Badge tone="warn">{{ failure: 'Stopped at the first failure', cancelled: 'Cancelled', script: 'Ended by a script', loop: 'Stopped: setNextRequest loop' }[report.stopped]}</Badge>}
              </div>
              {report.steps.map((s, i) => {
                const bad = !!s.error || s.failed > 0;
                const isOpen = open[i] ?? bad;
                return (
                  <div key={i} className="mb-1 rounded-md border border-line bg-raised text-xs">
                    <button type="button" className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left" onClick={() => setOpen((o) => ({ ...o, [i]: !isOpen }))}>
                      <Icon name={s.skipped ? 'CircleSlash' : bad ? 'CircleX' : 'CircleCheck'} size={14} className={cn('shrink-0', s.skipped ? 'text-fg-subtle' : bad ? 'text-danger' : 'text-ok')} />
                      {report.iterations > 1 && <span className="shrink-0 text-2xs text-fg-subtle">#{s.iteration + 1}</span>}
                      <span className="shrink-0 font-mono text-[10px] text-fg-muted">{s.method}</span>
                      <span className="min-w-0 flex-1 truncate text-fg">{s.name || s.url}</span>
                      <span className="shrink-0 font-mono text-2xs text-fg-muted">{s.skipped ? 'skipped' : s.status ? `${s.status}${s.kind === 'grpc' ? ` ${s.statusText}` : ''}` : 'no response'}</span>
                      <span className="w-14 shrink-0 text-right text-2xs text-fg-subtle">{fmtMsSafe(s.responseMs)}</span>
                      <span className={cn('w-10 shrink-0 text-right text-2xs', s.failed ? 'text-danger' : 'text-fg-subtle')}>{s.tests.length ? `${s.passed}/${s.tests.length}` : ''}</span>
                    </button>
                    {isOpen && (s.error || s.tests.length > 0 || s.logs.length > 0) && (
                      <div className="border-t border-line px-2.5 py-1.5">
                        <div className="mb-1 break-all font-mono text-2xs text-fg-subtle">{s.url}</div>
                        {s.error && <div className="mb-1 break-words text-danger">{s.error}</div>}
                        {s.tests.map((t) => (
                          <div key={t.id} className="flex items-start gap-1.5">
                            <Icon name={t.pass ? 'Check' : 'X'} size={12} className={cn('mt-0.5 shrink-0', t.pass ? 'text-ok' : 'text-danger')} />
                            <span className="min-w-0 break-words text-fg">{t.label}{!t.pass && <span className="text-danger"> : {t.actual}</span>}</span>
                          </div>
                        ))}
                        {s.logs.length > 0 && <pre className="mt-1 whitespace-pre-wrap break-words rounded bg-canvas p-1.5 font-mono text-2xs text-fg-muted">{s.logs.join('\n')}</pre>}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

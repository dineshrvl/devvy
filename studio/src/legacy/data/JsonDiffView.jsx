import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor, { DiffEditor } from '@monaco-editor/react';
import { toast } from 'sonner';
import {
  Badge, Button, Empty, Field, Handle, Icon, IconButton, Note, Pane, PaneHead, Panel, PanelGroup, Segmented, Select, Switch, TextInput,
  Toolbar, CopyButton, DownloadButton, cn, copyText, downloadText, editorOptions, formatBytes, readOnlyEditorOptions,
} from '@/kit';
import VirtualList from './VirtualList';
import { SAVE_TYPES, pickFile, saveOut, saveVerb } from './save';

/**
 * The comparison screen behind Smart JSON Diff (variant "records") and JSON Compare
 * (variant "document"). All parsing and diffing runs in utils/smartDiff.worker.js.
 */

/** Files above this size are not loaded into an editor; they are read by the worker. */
const EDITOR_LIMIT = 2_000_000;
/** Documents above this size are compared in full but not rendered in the result editors. */
const VIEW_CAP = 4_000_000;
/** Inputs up to this size (both sides together) are compared as you type. */
const LIVE_LIMIT = 300_000;
/** Inputs up to this size are remembered with the tab. */
const SAVE_LIMIT = 400_000;
const OUTPUT_SHOWN = 1_500_000;
const MAX_DECORATIONS = 20_000;

const PRESETS = {
  records: { arrays: 'key', align: true, view: 'aligned', list: 'fields' },
  document: { arrays: 'index', align: false, view: 'text', list: 'diffs' },
};
const BASE_OPTIONS = { key: '', keyRules: '', autoKey: true, moves: false, ignore: '', ignoreCase: false, ignoreWhitespace: false, tolerance: 0, coerce: false, nullIsMissing: false };

const SAMPLE_LEFT = JSON.stringify({
  generatedAt: '2025-03-01T10:00:00Z',
  orders: [
    { id: 1001, customer: 'Ada Lovelace', status: 'shipped', total: 129.5, items: [{ sku: 'KB-01', qty: 1 }, { sku: 'MS-02', qty: 2 }], tags: ['priority', 'gift'] },
    { id: 1002, customer: 'Alan Turing', status: 'pending', total: 54, items: [{ sku: 'CB-07', qty: 3 }], tags: [] },
    { id: 1003, customer: 'Grace Hopper', status: 'cancelled', total: 0, items: [], tags: ['refund'] },
  ],
}, null, 2);
const SAMPLE_RIGHT = JSON.stringify({
  generatedAt: '2025-03-02T08:30:00Z',
  orders: [
    { id: 1003, customer: 'Grace Hopper', status: 'cancelled', total: 0, items: [], tags: ['refund'] },
    { id: 1001, customer: 'Ada Lovelace', status: 'delivered', total: 129.5, items: [{ sku: 'MS-02', qty: 2 }, { sku: 'KB-01', qty: 1 }], tags: ['gift', 'priority'] },
    { id: 1004, customer: 'Linus Torvalds', status: 'pending', total: 310.25, items: [{ sku: 'LP-11', qty: 1 }], tags: [] },
  ],
}, null, 2);

const OPS = [
  { id: 'changed', label: 'Changed', sign: '~', tone: 'text-warn', line: 'jdv-chg' },
  { id: 'added', label: 'Added', sign: '+', tone: 'text-ok', line: 'jdv-add' },
  { id: 'removed', label: 'Removed', sign: '-', tone: 'text-danger', line: 'jdv-del' },
  { id: 'moved', label: 'Moved', sign: '>', tone: 'text-info', line: 'jdv-mov' },
];
const OP = Object.fromEntries(OPS.map((o) => [o.id, o]));

let styleInjected = false;
function injectStyle() {
  if (styleInjected || typeof document === 'undefined') return;
  styleInjected = true;
  const s = document.createElement('style');
  s.textContent = `
.jdv-add{background:rgb(var(--ok)/.16)}.jdv-del{background:rgb(var(--danger)/.16)}.jdv-chg{background:rgb(var(--warn)/.18)}.jdv-mov{background:rgb(var(--info)/.16)}
.jdv-cur{background:rgb(var(--accent)/.30);box-shadow:inset 2px 0 0 rgb(var(--accent))}`;
  document.head.appendChild(s);
}

/** "a=b" lines to an object. */
function parseKeyRules(text) {
  const out = {};
  for (const line of String(text || '').split(/[\n;]/)) {
    const i = line.lastIndexOf('=');
    if (i > 0 && line.slice(0, i).trim() && line.slice(i + 1).trim()) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}
export function toEngineOptions(o) {
  return {
    arrays: o.arrays, key: (o.key || '').trim(), keysByPath: parseKeyRules(o.keyRules), autoKey: o.autoKey !== false, moves: !!o.moves,
    ignore: String(o.ignore || '').split(/[\n,]/).map((s) => s.trim()).filter(Boolean),
    ignoreCase: !!o.ignoreCase, ignoreWhitespace: !!o.ignoreWhitespace, tolerance: Math.max(0, Number(o.tolerance) || 0),
    coerce: !!o.coerce, nullIsMissing: !!o.nullIsMissing,
  };
}

function Check({ label, checked, onChange, hint }) {
  return (
    <label className="flex items-center gap-2 text-xs text-fg-muted" title={hint}>
      <Switch checked={!!checked} onChange={onChange} />
      <span>{label}</span>
    </label>
  );
}

function SidePane({ title, side, text, file, onText, onFile, onClear, onTransform, busy, editorTheme }) {
  const [over, setOver] = useState(false);
  const pick = (f) => { if (f) onFile(f); };
  return (
    <div className={cn('relative flex h-full min-h-0 flex-col bg-panel', over && 'ring-1 ring-inset ring-accent')}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}>
      <PaneHead title={title} right={<>
        <IconButton label="Open a file" icon="FolderOpen" onClick={async () => pick(await pickFile(SAVE_TYPES.jsonAny))} />
        <IconButton label="Format" icon="Braces" disabled={busy || (!text && !file)} onClick={() => onTransform('format')} />
        <IconButton label="Minify" icon="Minimize2" disabled={busy || (!text && !file)} onClick={() => onTransform('minify')} />
        <IconButton label="Sort keys" icon="ArrowDownAZ" disabled={busy || (!text && !file)} onClick={() => onTransform('sort')} />
        <CopyButton text={() => text} disabled={!text} />
        <IconButton label="Clear" icon="X" disabled={!text && !file} onClick={onClear} />
      </>}>
        {file
          ? <span className="truncate text-2xs text-fg-subtle">{file.name} · {formatBytes(file.size)}</span>
          : text ? <span className="text-2xs text-fg-subtle">{formatBytes(text.length)}</span> : null}
      </PaneHead>
      <div className="min-h-0 flex-1">
        {file && !text ? (
          <Empty icon="FileJson" title={file.name}
            hint={`${formatBytes(file.size)}. Files over ${formatBytes(EDITOR_LIMIT)} are not opened in the editor. The file is read when you compare.`}>
            <Button onClick={onClear}>Remove file</Button>
          </Empty>
        ) : (
          <Editor value={text} language="json" theme={editorTheme} onChange={(v) => onText(v ?? '')}
            loading={<div className="h-full w-full bg-panel" />}
            options={{ ...editorOptions, placeholder: 'Paste JSON or JSON Lines, or drop a file here', largeFileOptimizations: true }} />
        )}
      </div>
    </div>
  );
}

export default function JsonDiffView({ tab, setTabs, editorTheme = 'devvy-dark', variant = 'document' }) {
  injectStyle();
  const preset = PRESETS[variant] || PRESETS.document;
  const saved = tab.data || {};
  const [left, setLeft] = useState(saved.left ?? saved.actual ?? '');
  const [right, setRight] = useState(saved.right ?? saved.expected ?? '');
  const [leftFile, setLeftFile] = useState(null);
  const [rightFile, setRightFile] = useState(null);
  const [options, setOptions] = useState({ ...BASE_OPTIONS, arrays: preset.arrays, align: preset.align, ...(saved.options || {}) });
  const [showOptions, setShowOptions] = useState(false);
  const [live, setLive] = useState(saved.live !== false);
  const [view, setView] = useState(saved.view || preset.view);
  const [listMode, setListMode] = useState(preset.list);
  const [result, setResult] = useState(null);
  const [phase, setPhase] = useState('');
  const [error, setError] = useState('');
  const [busySide, setBusySide] = useState('');
  const [opFilter, setOpFilter] = useState('all');
  const [fieldFilter, setFieldFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(-1);
  const [outputs, setOutputs] = useState({});

  const worker = useRef(null);
  const runId = useRef(0);
  const listRef = useRef(null);
  const editors = useRef({});
  const decos = useRef({});
  const monacoRef = useRef(null);

  /* ---- tab state: options always, inputs only while they are small ---------------------- */
  useEffect(() => {
    const t = setTimeout(() => {
      const small = left.length + right.length <= SAVE_LIMIT;
      setTabs((prev) => prev.map((x) => (x.tabId === tab.tabId
        ? { ...x, data: { ...x.data, left: small ? left : '', right: small ? right : '', inputsTooLargeToSave: !small, options, live, view } }
        : x)));
    }, 500);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, right, options, live, view]);

  /* ---- worker --------------------------------------------------------------------------- */
  const stopWorker = useCallback(() => { worker.current?.terminate(); worker.current = null; }, []);
  useEffect(() => stopWorker, [stopWorker]);

  const getWorker = useCallback(() => {
    if (worker.current) return worker.current;
    const w = new Worker(new URL('../utils/smartDiff.worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === 'transform') {
        setBusySide('');
        if (m.text.length > EDITOR_LIMIT) { toast.error('The result is too large for the editor.'); return; }
        if (m.side === 'left') { setLeftFile(null); setLeft(m.text); } else { setRightFile(null); setRight(m.text); }
        return;
      }
      if (m.type === 'export') { setOutputs((o) => ({ ...o, [m.format]: { text: m.text, note: m.note } })); return; }
      if (m.type === 'error' && m.for === 'transform') { setBusySide(''); toast.error(m.message); return; }
      if (m.type === 'error' && m.for === 'export') { setOutputs((o) => ({ ...o, [m.format]: { text: '', error: m.message } })); return; }
      if (m.id !== runId.current) return;
      if (m.type === 'progress') setPhase(m.phase);
      else if (m.type === 'result') { setPhase(''); setError(''); setResult(m.payload); setOutputs({}); setSelected(-1); setFieldFilter(''); }
      else if (m.type === 'error') { setPhase(''); setError(m.message); setResult(null); }
    };
    w.onerror = (e) => { setPhase(''); setBusySide(''); setError(e.message || 'The comparison stopped unexpectedly. The documents may be too large for the memory available.'); stopWorker(); };
    worker.current = w;
    return w;
  }, [stopWorker]);

  const hasLeft = !!(left.trim() || leftFile), hasRight = !!(right.trim() || rightFile);
  const compare = useCallback(() => {
    if (!hasLeft || !hasRight) return;
    const id = ++runId.current;
    setPhase('Starting'); setError('');
    getWorker().postMessage({
      type: 'compare', id, left: left.trim() ? left : leftFile, right: right.trim() ? right : rightFile,
      options: toEngineOptions(options), view: { align: !!options.align, cap: VIEW_CAP },
      names: { leftName: leftFile?.name || 'left', rightName: rightFile?.name || 'right' },
    });
  }, [hasLeft, hasRight, left, right, leftFile, rightFile, options, getWorker]);

  const cancel = useCallback(() => { runId.current++; stopWorker(); setPhase(''); setBusySide(''); }, [stopWorker]);

  const liveAllowed = !leftFile && !rightFile && left.length + right.length <= LIVE_LIMIT;
  useEffect(() => {
    if (!live || !liveAllowed || !hasLeft || !hasRight) return undefined;
    const t = setTimeout(compare, 350);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, right, options, live, liveAllowed]);

  const openFile = useCallback(async (side, file) => {
    const setText = side === 'left' ? setLeft : setRight, setFile = side === 'left' ? setLeftFile : setRightFile;
    if (file.size > EDITOR_LIMIT) { setText(''); setFile(file); return; }
    try { setText(await file.text()); setFile(null); } catch (e) { toast.error(`Could not read ${file.name}: ${e.message}`); }
  }, []);

  const transform = useCallback((side, op) => {
    const text = side === 'left' ? (left.trim() ? left : leftFile) : (right.trim() ? right : rightFile);
    if (!text) return;
    setBusySide(side);
    getWorker().postMessage({ type: 'transform', id: 0, side, op, text });
  }, [left, right, leftFile, rightFile, getWorker]);

  const swap = () => { setLeft(right); setRight(left); setLeftFile(rightFile); setRightFile(leftFile); };
  const loadSample = () => { setLeftFile(null); setRightFile(null); setLeft(SAMPLE_LEFT); setRight(SAMPLE_RIGHT); };
  const setOpt = (patch) => setOptions((o) => ({ ...o, ...patch }));

  /* ---- outputs (patches and reports are built in the worker when first shown) ------------ */
  const wantOutput = useCallback((format) => {
    if (!result || outputs[format]) return;
    setOutputs((o) => ({ ...o, [format]: { loading: true } }));
    getWorker().postMessage({ type: 'export', id: runId.current, format });
  }, [result, outputs, getWorker]);
  const outputFormat = view === 'patch' ? 'patch' : view === 'merge' ? 'merge' : view === 'report' ? 'text' : null;
  useEffect(() => { if (outputFormat) wantOutput(outputFormat); }, [outputFormat, wantOutput]);

  const pendingDownload = useRef(null);
  const downloadAs = (format, filename, type) => {
    const o = outputs[format];
    if (o && !o.loading) { void saveOut(filename, o.text, type); return; }
    pendingDownload.current = { format, filename, type };
    wantOutput(format);
  };
  useEffect(() => {
    const p = pendingDownload.current;
    if (p && outputs[p.format] && !outputs[p.format].loading) { pendingDownload.current = null; if (!outputs[p.format].error) void saveOut(p.filename, outputs[p.format].text, p.type); }
  }, [outputs]);

  /* ---- the list of differences ----------------------------------------------------------- */
  const rows = useMemo(() => {
    if (!result) return [];
    const q = search.trim().toLowerCase();
    return result.rows.filter((r) => (opFilter === 'all' || r.op === opFilter) && (!fieldFilter || r.field === fieldFilter)
      && (!q || r.label.toLowerCase().includes(q) || r.l.toLowerCase().includes(q) || r.r.toLowerCase().includes(q)));
  }, [result, opFilter, fieldFilter, search]);

  const reveal = useCallback((row) => {
    const m = monacoRef.current;
    const show = (key, editor, line) => {
      if (!editor || !line || !m) return;
      editor.revealLineInCenter(line);
      decos.current[key]?.clear();
      decos.current[key] = editor.createDecorationsCollection([{ range: new m.Range(line, 1, line, 1), options: { isWholeLine: true, className: 'jdv-cur' } }]);
    };
    const ll = row.ll || row.lp, rl = row.rl || row.rp;
    if (view === 'aligned') { show('curL', editors.current.left, ll); show('curR', editors.current.right, rl); }
    else if (view === 'text' && editors.current.diff) { show('curL', editors.current.diff.getOriginalEditor(), ll); show('curR', editors.current.diff.getModifiedEditor(), rl); }
  }, [view]);

  const select = useCallback((n) => {
    if (!rows.length) return;
    const i = ((n % rows.length) + rows.length) % rows.length;
    setSelected(i);
    listRef.current?.scrollToIndex(i);
    reveal(rows[i]);
  }, [rows, reveal]);

  const paintLines = useCallback(() => {
    const m = monacoRef.current;
    if (!m || !result || view !== 'aligned') return;
    const build = (lineKey, skip) => {
      const out = [];
      for (const r of result.rows) {
        if (out.length >= MAX_DECORATIONS) break;
        if (r.op === skip || !r[lineKey]) continue;
        out.push({ range: new m.Range(r[lineKey], 1, r[lineKey], 1), options: { isWholeLine: true, className: OP[r.op].line } });
      }
      return out;
    };
    for (const [key, ed, lineKey, skip] of [['allL', editors.current.left, 'll', 'added'], ['allR', editors.current.right, 'rl', 'removed']]) {
      if (!ed) continue;
      decos.current[key]?.clear();
      decos.current[key] = ed.createDecorationsCollection(build(lineKey, skip));
    }
  }, [result, view]);
  useEffect(() => { const t = setTimeout(paintLines, 60); return () => clearTimeout(t); }, [paintLines]);

  const busy = !!phase;
  const s = result?.summary;
  const out = outputFormat ? outputs[outputFormat] : null;
  const outText = out?.text || '';
  const outShown = outText.length > OUTPUT_SHOWN ? outText.slice(0, OUTPUT_SHOWN) : outText;
  const keyList = result ? Object.entries(result.keys) : [];
  const stem = variant === 'records' ? 'json-diff' : 'json-compare';

  const views = [
    { value: 'aligned', label: 'Side by side' }, { value: 'text', label: 'Text diff' },
    { value: 'patch', label: 'JSON Patch' }, { value: 'merge', label: 'Merge Patch' }, { value: 'report', label: 'Report' },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      <Toolbar right={<>
        <Button variant="ghost" onClick={loadSample}>Sample</Button>
        <IconButton label="Swap sides" icon="ArrowLeftRight" onClick={swap} disabled={busy} />
        <IconButton label="Options" icon="SlidersHorizontal" active={showOptions} onClick={() => setShowOptions((v) => !v)} />
      </>}>
        {busy
          ? <Button variant="outline" onClick={cancel}><Icon name="Square" size={12} />Cancel</Button>
          : <Button variant="primary" onClick={compare} disabled={!hasLeft || !hasRight}><Icon name="GitCompareArrows" size={13} />Compare</Button>}
        <Segmented value={options.arrays} onChange={(v) => setOpt({ arrays: v })}
          items={[{ value: 'index', label: 'Arrays by position' }, { value: 'unordered', label: 'Any order' }, { value: 'key', label: 'Match by key' }]} />
        <Check label="Live" checked={live && liveAllowed} onChange={setLive}
          hint={liveAllowed ? 'Compare as you type' : `Live comparison is off above ${formatBytes(LIVE_LIMIT)}. Choose Compare.`} />
        {busy && <span className="flex items-center gap-1.5 text-xs text-fg-muted"><Icon name="LoaderCircle" size={13} className="animate-spin" />{phase}</span>}
        {!busy && s && (
          <span className="flex items-center gap-2 text-xs">
            {s.total === 0 ? <span className="text-ok">No differences</span> : <>
              <span className="text-fg">{s.total.toLocaleString()}{result.truncated ? '+' : ''} differences</span>
              <span className="text-warn">~{s.changed.toLocaleString()}</span>
              <span className="text-ok">+{s.added.toLocaleString()}</span>
              <span className="text-danger">-{s.removed.toLocaleString()}</span>
              {s.moved > 0 && <span className="text-info">&gt;{s.moved.toLocaleString()}</span>}
            </>}
            <span className="text-fg-subtle">{result.elapsed} ms</span>
          </span>
        )}
      </Toolbar>

      {showOptions && (
        <div className="grid shrink-0 grid-cols-2 gap-x-4 gap-y-2 border-b border-line bg-panel px-3 py-2.5 lg:grid-cols-4">
          <Field label="Key field for arrays of objects" hint="Empty: detected (id, uuid, code ...). Used with Match by key.">
            <TextInput value={options.key} onChange={(e) => setOpt({ key: e.target.value })} placeholder="auto" className="font-mono" />
          </Field>
          <Field label="Key per array" hint="One per line: $.orders[*].items=sku">
            <TextInput value={options.keyRules} onChange={(e) => setOpt({ keyRules: e.target.value })} placeholder="$.orders[*].items=sku; $.users=email" className="font-mono" />
          </Field>
          <Field label="Ignore paths or keys" hint="Comma separated: updatedAt, $.meta.*, **.etag, $.items[*].ts">
            <TextInput value={options.ignore} onChange={(e) => setOpt({ ignore: e.target.value })} placeholder="generatedAt, **.updatedAt" className="font-mono" />
          </Field>
          <Field label="Number tolerance" hint="Numbers this close are equal. 0: exact.">
            <TextInput type="number" min="0" step="any" value={options.tolerance} onChange={(e) => setOpt({ tolerance: e.target.value })} />
          </Field>
          <Check label="Ignore case" checked={options.ignoreCase} onChange={(v) => setOpt({ ignoreCase: v })} />
          <Check label="Ignore extra whitespace" checked={options.ignoreWhitespace} onChange={(v) => setOpt({ ignoreWhitespace: v })} />
          <Check label={'Treat "1" and 1 as equal'} checked={options.coerce} onChange={(v) => setOpt({ coerce: v })} hint="Strings, numbers and booleans are compared by their text" />
          <Check label="Treat null and missing as equal" checked={options.nullIsMissing} onChange={(v) => setOpt({ nullIsMissing: v })} />
          <Check label="Detect key fields" checked={options.autoKey} onChange={(v) => setOpt({ autoKey: v })} />
          <Check label="Report moved items" checked={options.moves} onChange={(v) => setOpt({ moves: v })} hint="With Match by key: items whose relative order changed" />
          <Check label="Align the view" checked={options.align} onChange={(v) => setOpt({ align: v })} hint="Sort keys, and sort arrays when order is ignored, so equal records sit on the same lines" />
          <div className="text-2xs text-fg-subtle">JSON Patch and Merge Patch are always exact and ignore these options.</div>
        </div>
      )}

      <PanelGroup direction="vertical" className="min-h-0 flex-1">
        <Panel id="inputs" order={1} defaultSize={result || error ? 38 : 100} minSize={12}>
          <PanelGroup direction="horizontal">
            <Panel minSize={15}>
              <SidePane title="Left" side="left" text={left} file={leftFile} editorTheme={editorTheme} busy={busySide === 'left'}
                onText={(v) => { setLeft(v); if (v) setLeftFile(null); }} onFile={(f) => openFile('left', f)}
                onClear={() => { setLeft(''); setLeftFile(null); }} onTransform={(op) => transform('left', op)} />
            </Panel>
            <Handle />
            <Panel minSize={15}>
              <SidePane title="Right" side="right" text={right} file={rightFile} editorTheme={editorTheme} busy={busySide === 'right'}
                onText={(v) => { setRight(v); if (v) setRightFile(null); }} onFile={(f) => openFile('right', f)}
                onClear={() => { setRight(''); setRightFile(null); }} onTransform={(op) => transform('right', op)} />
            </Panel>
          </PanelGroup>
        </Panel>
        {(result || error) && <Handle vertical />}
        {(result || error) && (
          <Panel id="result" order={2} defaultSize={62} minSize={15}>
            {error ? (
              <div className="h-full bg-panel p-3"><Note tone="danger">{error}</Note></div>
            ) : (
              <PanelGroup direction="horizontal">
                <Panel defaultSize={36} minSize={18}>
                  <div className="flex h-full min-h-0 flex-col bg-panel">
                    <PaneHead title="Differences" right={<>
                      <IconButton label="Previous difference" icon="ChevronUp" disabled={!rows.length} onClick={() => select(selected - 1)} />
                      <IconButton label="Next difference" icon="ChevronDown" disabled={!rows.length} onClick={() => select(selected + 1)} />
                      <IconButton label={`${saveVerb()}: differences as CSV`} icon="FileSpreadsheet" disabled={!s?.total} onClick={() => downloadAs('csv', `${stem}-differences.csv`, SAVE_TYPES.csv)} />
                      <IconButton label={`${saveVerb()}: differences as JSON`} icon="Download" disabled={!s?.total} onClick={() => downloadAs('diffs', `${stem}-differences.json`, SAVE_TYPES.json)} />
                    </>}>
                      <Segmented value={listMode} onChange={setListMode} items={[{ value: 'diffs', label: 'List' }, { value: 'fields', label: 'By field' }]} />
                      {rows.length > 0 && selected >= 0 && <span className="text-2xs text-fg-subtle">{selected + 1} / {rows.length.toLocaleString()}</span>}
                    </PaneHead>
                    {listMode === 'diffs' && (
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5">
                        <Select className="w-28" value={opFilter} onChange={setOpFilter}
                          choices={[{ value: 'all', label: 'All changes' }, ...OPS.map((o) => ({ value: o.id, label: `${o.label} (${(s?.[o.id] ?? 0).toLocaleString()})` }))]} />
                        <TextInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter by path or value" className="min-w-24 flex-1" />
                        {fieldFilter && (
                          <button type="button" onClick={() => setFieldFilter('')} title="Clear the field filter"
                            className="inline-flex h-6 max-w-full items-center gap-1 rounded border border-accent/30 bg-accent/10 px-1.5 font-mono text-2xs text-accent">
                            <span className="truncate">{fieldFilter}</span><Icon name="X" size={11} />
                          </button>
                        )}
                      </div>
                    )}
                    <div className="min-h-0 flex-1">
                      {s.total === 0 ? (
                        <Empty icon="CircleCheck" title="No differences" hint="The two documents are equal under the chosen options." />
                      ) : listMode === 'fields' ? (
                        <VirtualList count={result.byField.length} rowHeight={30} render={(i) => {
                          const f = result.byField[i];
                          return (
                            <button type="button" onClick={() => { setFieldFilter(f.field); setOpFilter('all'); setListMode('diffs'); setSelected(-1); }}
                              className="flex h-full w-full items-center gap-2 border-b border-line px-2.5 text-left hover:bg-hover" title={f.field}>
                              <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg">{f.field}</span>
                              {f.changed > 0 && <span className="text-2xs text-warn">~{f.changed.toLocaleString()}</span>}
                              {f.added > 0 && <span className="text-2xs text-ok">+{f.added.toLocaleString()}</span>}
                              {f.removed > 0 && <span className="text-2xs text-danger">-{f.removed.toLocaleString()}</span>}
                              {f.moved > 0 && <span className="text-2xs text-info">&gt;{f.moved.toLocaleString()}</span>}
                            </button>
                          );
                        }} />
                      ) : rows.length === 0 ? (
                        <Empty icon="Funnel" title="Nothing matches the filter" />
                      ) : (
                        <VirtualList ref={listRef} count={rows.length} rowHeight={44} render={(i) => {
                          const r = rows[i];
                          return (
                            <div role="button" tabIndex={0} onClick={() => select(i)} onKeyDown={(e) => { if (e.key === 'Enter') select(i); }}
                              className={cn('group flex h-full cursor-default flex-col justify-center border-b border-line px-2.5 hover:bg-hover', i === selected && 'bg-accent/10')}>
                              <div className="flex items-center gap-1.5">
                                <span className={cn('w-3 shrink-0 text-center font-mono text-xs font-semibold', OP[r.op].tone)} title={OP[r.op].label}>{OP[r.op].sign}</span>
                                <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg" title={r.label}>{r.label}</span>
                                <button type="button" aria-label="Copy path" title="Copy path" onClick={(e) => { e.stopPropagation(); copyText(r.label, 'Path copied'); }}
                                  className="hidden h-5 w-5 shrink-0 items-center justify-center rounded text-fg-subtle hover:text-fg group-hover:flex"><Icon name="Copy" size={12} /></button>
                              </div>
                              <div className="flex items-center gap-1.5 pl-[18px] font-mono text-2xs" title={`${r.l}${r.l && r.r ? '  ->  ' : ''}${r.r}`}>
                                {r.l && <span className="min-w-0 truncate text-danger">{r.l}</span>}
                                {r.l && r.r && <Icon name="ArrowRight" size={10} className="shrink-0 text-fg-subtle" />}
                                {r.r && <span className="min-w-0 truncate text-ok">{r.r}</span>}
                              </div>
                            </div>
                          );
                        }} />
                      )}
                    </div>
                    {(result.rowsCapped || result.truncated || keyList.length > 0) && (
                      <div className="shrink-0 space-y-0.5 border-t border-line px-2.5 py-1.5 text-2xs text-fg-subtle">
                        {keyList.length > 0 && <div className="truncate" title={keyList.map(([p, k]) => `${p} by ${k}`).join('\n')}>Matched by key: {keyList.slice(0, 3).map(([p, k]) => `${p} by ${k}`).join(', ')}{keyList.length > 3 ? ` and ${keyList.length - 3} more` : ''}</div>}
                        {result.truncated && <div className="text-warn">Stopped after {s.total.toLocaleString()} differences. There are more.</div>}
                        {result.rowsCapped && <div>The list shows the first {result.rows.length.toLocaleString()}. The CSV and JSON downloads hold all of them.</div>}
                      </div>
                    )}
                  </div>
                </Panel>
                <Handle />
                <Panel minSize={25}>
                  <div className="flex h-full min-h-0 flex-col bg-panel">
                    <PaneHead title="Result" right={outputFormat ? <>
                      <CopyButton text={() => outText} disabled={!outText} />
                      <IconButton label={saveVerb()} icon="Download" disabled={!outText}
                        onClick={() => saveOut(view === 'patch' ? `${stem}.patch.json` : view === 'merge' ? `${stem}.merge-patch.json` : `${stem}-report.txt`, outText, view === 'report' ? SAVE_TYPES.text : SAVE_TYPES.json)} />
                    </> : null}>
                      <Segmented value={view} onChange={setView} items={views} />
                      {view === 'report' && <>
                        <Button variant="ghost" onClick={() => downloadAs('html', `${stem}-report.html`, SAVE_TYPES.html)}>HTML</Button>
                        <Button variant="ghost" onClick={() => downloadAs('csv', `${stem}-differences.csv`, SAVE_TYPES.csv)}>CSV</Button>
                      </>}
                    </PaneHead>
                    <div className="min-h-0 flex-1">
                      {outputFormat ? (
                        <div className="flex h-full min-h-0 flex-col">
                          {(out?.note || out?.error || outText.length > OUTPUT_SHOWN || view === 'patch') && (
                            <div className="shrink-0 space-y-1 border-b border-line p-2">
                              {out?.error && <Note tone="danger">{out.error}</Note>}
                              {out?.note && <Note tone="warn">{out.note}</Note>}
                              {view === 'patch' && !out?.error && <div className="text-2xs text-fg-subtle">RFC 6902. Applying this patch to the left document gives the right document exactly; array changes are positional.</div>}
                              {outText.length > OUTPUT_SHOWN && <Note>Showing the first {formatBytes(OUTPUT_SHOWN)} of {formatBytes(outText.length)}. Copy and Download give the whole text.</Note>}
                            </div>
                          )}
                          <div className="min-h-0 flex-1">
                            {out?.loading
                              ? <Empty icon="LoaderCircle" title="Building" />
                              : <Editor value={outShown} language={view === 'report' ? 'plaintext' : 'json'} theme={editorTheme} options={readOnlyEditorOptions}
                                  loading={<div className="h-full w-full bg-panel" />} />}
                          </div>
                        </div>
                      ) : result.viewSkipped ? (
                        <Empty icon="FileWarning" title="Too large to display"
                          hint={`Left ${formatBytes(result.sizes.left)}, right ${formatBytes(result.sizes.right)}. Documents over ${formatBytes(VIEW_CAP)} are compared in full but not drawn in an editor. Use the list of differences, the patches and the report.`} />
                      ) : view === 'aligned' ? (
                        <PanelGroup direction="horizontal">
                          <Panel minSize={15}>
                            <Editor value={result.leftView} language="json" theme={editorTheme} options={{ ...readOnlyEditorOptions, wordWrap: 'off' }}
                              loading={<div className="h-full w-full bg-panel" />}
                              onMount={(ed, m) => { editors.current.left = ed; monacoRef.current = m; decos.current.allL = null; decos.current.curL = null; paintLines(); }} />
                          </Panel>
                          <Handle />
                          <Panel minSize={15}>
                            <Editor value={result.rightView} language="json" theme={editorTheme} options={{ ...readOnlyEditorOptions, wordWrap: 'off' }}
                              loading={<div className="h-full w-full bg-panel" />}
                              onMount={(ed, m) => { editors.current.right = ed; monacoRef.current = m; decos.current.allR = null; decos.current.curR = null; paintLines(); }} />
                          </Panel>
                        </PanelGroup>
                      ) : (
                        <DiffEditor original={result.leftView} modified={result.rightView} language="json" theme={editorTheme}
                          keepCurrentOriginalModel keepCurrentModifiedModel
                          options={{ ...readOnlyEditorOptions, wordWrap: 'off', renderSideBySide: true, originalEditable: false, useInlineViewWhenSpaceIsLimited: false }}
                          onMount={(ed, m) => { editors.current.diff = ed; monacoRef.current = m; decos.current.curL = null; decos.current.curR = null; }} />
                      )}
                    </div>
                  </div>
                </Panel>
              </PanelGroup>
            )}
          </Panel>
        )}
      </PanelGroup>
    </div>
  );
}

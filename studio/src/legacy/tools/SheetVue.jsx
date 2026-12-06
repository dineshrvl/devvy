import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useStore } from '~/state/store';
import { openFile, saveFile, saveFileAs, saveSupport, refForDropped, FILE_TYPES } from '~/platform/files';
import { Button, Icon, IconButton, Note, Select, Switch, Tip, Toolbar, useAppTheme, cn } from '@/kit';
import { ConfirmDialog, DraftBanner, FileName, useSaveShortcut, useTabActive, useUnloadWarning } from '@/lib/docfile';
import { deleteDraft, draftId, getDraft, orphanDrafts, putDraft } from '@/lib/drafts';
import { activeSheet, emptySheet, snapshotSheet } from '@/sheet/model';
import { DELIMITERS } from '@/sheet/delimited';
import {
  FORMATS, OPEN_TYPES, UNTITLED, baseOf, compactSheets, fitsTabState, formatInfo, lossNote, openDelimitedText, openWorkbook,
  serializeWorkbook, structureKey, withExt,
} from '@/sheet/workbook';

const KIND = 'sheet';
const GRID_PREF = 'devvy:sheet:dark-grid';

/**
 * The workbook of every open SheetVue tab, in memory. The engine draws one grid per page, so
 * a tab hands its workbook to the grid when it becomes the active tab and takes it back when
 * another tab is shown. Nothing is lost by switching: several SheetVue tabs can be open.
 */
const sessions = new Map();
export const _sessions = sessions;

const newSession = (sheets = [emptySheet()], name = UNTITLED) => ({ sheets, name, ref: null, format: 'xlsx', text: null, sourceText: null, dirty: false, warnings: [] });

function Menu({ label, icon, items, disabled, testId }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <Button disabled={disabled} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} data-testid={testId}>
        {icon && <Icon name={icon} size={13} />}{label}<Icon name="ChevronDown" size={12} className="text-fg-subtle" />
      </Button>
      {open && (
        <div role="menu" className="absolute left-0 top-full z-[60] mt-1 min-w-[230px] rounded-lg bg-raised p-1 shadow-pop">
          {items.map((it) => (it.separator
            ? <div key={it.key} className="my-1 h-px bg-line" />
            : (
              <button key={it.key} type="button" role="menuitem" data-testid={it.testId}
                className="flex h-7 w-full items-center justify-between gap-4 rounded-md px-2 text-left text-xs text-fg hover:bg-hover"
                onClick={() => { setOpen(false); it.run(); }}>
                <span>{it.label}</span>{it.hint && <span className="text-2xs text-fg-subtle">{it.hint}</span>}
              </button>
            )))}
        </div>
      )}
    </div>
  );
}

/**
 * SheetVue: a spreadsheet that opens and saves real files.
 * The grid is Luckysheet (MIT), bundled with the app and loaded when the first sheet is opened.
 */
function SheetVue({ tab, setTabs }) {
  const tabId = tab.tabId;
  const containerId = `luckysheet-${String(tabId).replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const active = useTabActive(tabId);
  const { dark } = useAppTheme();
  const wrapRef = useRef(null);
  const containerRef = useRef(null);
  const engineRef = useRef(null);

  const [ready, setReady] = useState(() => sessions.has(tabId));
  const [engine, setEngine] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [gen, setGen] = useState(0);
  const [, bump] = useState(0);
  const refresh = useCallback(() => bump((n) => n + 1), []);
  const [confirm, setConfirm] = useState(null);
  const [restored, setRestored] = useState(null);
  const [orphans, setOrphans] = useState([]);
  const [busy, setBusy] = useState(null);
  const [chartsOn, setChartsOn] = useState(false);
  const [darkGrid, setDarkGrid] = useState(() => { try { return localStorage.getItem(GRID_PREF) !== '0'; } catch { return true; } });

  const session = sessions.get(tabId);
  const live = useRef(false);
  const quietUntil = useRef(0);
  const skipSnapshot = useRef(false);
  const lastKey = useRef('');

  /* ------------------------------ starting state ------------------------------ */
  useEffect(() => {
    let gone = false;
    if (sessions.has(tabId)) { setReady(true); return undefined; }
    void (async () => {
      const draft = await getDraft(draftId(KIND, tabId));
      if (gone || sessions.has(tabId)) { if (!gone) setReady(true); return; }
      const fromDraft = Array.isArray(draft?.payload?.sheets) && draft.payload.sheets.length > 0;
      const stored = Array.isArray(tab.data?.sheetData) && tab.data.sheetData.length ? tab.data.sheetData : null;
      const s = newSession();
      if (fromDraft) {
        Object.assign(s, { sheets: draft.payload.sheets, name: draft.name || UNTITLED, ref: draft.ref ?? null, format: draft.format ?? 'xlsx', text: draft.payload.text ?? null, dirty: !!draft.dirty });
        if (draft.dirty) setRestored({ name: s.name, savedAt: draft.savedAt });
      } else if (stored) {
        Object.assign(s, { sheets: stored, name: tab.data?.fileName && tab.data.fileName !== 'Untitled Spreadsheet' ? tab.data.fileName : UNTITLED });
      }
      sessions.set(tabId, s);
      setReady(true);
      const open = useStore.getState().tabs.map((t) => t.id);
      const left = await orphanDrafts(KIND, [...open, tabId]);
      if (!gone) setOrphans(left);
    })();
    return () => { gone = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId]);

  // Forget the workbook when the tab is closed (its draft stays if it had unsaved changes).
  useEffect(() => () => {
    if (useStore.getState().tabs.some((t) => t.id === tabId)) return;
    const s = sessions.get(tabId);
    sessions.delete(tabId);
    if (s && !s.dirty) void deleteDraft(draftId(KIND, tabId));
  }, [tabId]);

  /* ------------------------------ engine ------------------------------ */
  useEffect(() => {
    if (!active || engine) return undefined;
    let gone = false;
    import('@/sheet/engine')
      .then(async (mod) => { await mod.loadEngine(); if (gone) return; engineRef.current = mod; setLoadError(null); setEngine(true); })
      .catch((e) => { if (!gone) setLoadError(`The spreadsheet engine could not be started. ${e?.message ?? ''}`); });
    return () => { gone = true; };
  }, [active, engine, attempt]);

  /* ------------------------------ persistence ------------------------------ */
  const draftTimer = useRef(0);
  const snapTimer = useRef(0);

  const snapshotNow = useCallback(() => {
    const s = sessions.get(tabId);
    const mod = engineRef.current;
    if (!s || !mod || !live.current || mod.gridOwner() !== tabId) return;
    const sheets = mod.readGrid();
    if (sheets) s.sheets = sheets.map(snapshotSheet);
  }, [tabId]);

  const writeDraft = useCallback(() => {
    const s = sessions.get(tabId);
    if (!s) return;
    const sheets = compactSheets(s.sheets);
    void putDraft({ id: draftId(KIND, tabId), kind: KIND, tabId, name: s.name, savedAt: Date.now(), dirty: s.dirty, ref: s.ref, format: s.format ?? undefined, payload: { sheets, text: s.text } })
      .catch(() => { /* drafts are a safety net: never interrupt editing over them */ });
    // Small workbooks also go into the tab state, which is what "save to a collection" stores.
    const small = fitsTabState(sheets);
    setTabs((prev) => prev.map((t) => (t.tabId === tabId ? { ...t, data: { ...t.data, fileName: s.name, sheetData: small ? sheets : undefined } } : t)));
  }, [tabId, setTabs]);

  const schedule = useCallback(() => {
    clearTimeout(snapTimer.current);
    snapTimer.current = setTimeout(() => { snapshotNow(); }, 400);
    clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => { snapshotNow(); writeDraft(); }, 1200);
  }, [snapshotNow, writeDraft]);
  useEffect(() => () => { clearTimeout(snapTimer.current); clearTimeout(draftTimer.current); }, []);

  const markDirty = useCallback(() => {
    const s = sessions.get(tabId);
    if (!s || Date.now() < quietUntil.current) return;
    if (!s.dirty) { s.dirty = true; refresh(); }
    schedule();
  }, [tabId, refresh, schedule]);

  /* ------------------------------ the grid ------------------------------ */
  useEffect(() => {
    if (!ready || !engine || !active) return undefined;
    const mod = engineRef.current;
    const s = sessions.get(tabId);
    if (!mod || !s || !document.getElementById(containerId)) return undefined;
    skipSnapshot.current = false;
    mod.claimGrid(tabId, () => { snapshotNow(); live.current = false; });
    try {
      quietUntil.current = Date.now() + 900;
      mod.createGrid({ container: containerId, title: s.name, sheets: s.sheets, charts: chartsOn, hook: { updated: markDirty, cellUpdated: markDirty, sheetActivate: schedule } });
      live.current = true;
      lastKey.current = '';
    } catch (e) {
      toast.error(`The sheet could not be shown: ${e?.message ?? e}`);
    }
    // Sheets added, renamed, reordered, frozen or resized do not reach the hooks: notice them here.
    const poll = setInterval(() => {
      if (!live.current || mod.gridOwner() !== tabId || Date.now() < quietUntil.current) return;
      const key = structureKey(mod.readGrid());
      if (lastKey.current && key !== lastKey.current) markDirty();
      lastKey.current = key;
    }, 1500);
    return () => {
      clearInterval(poll);
      if (mod.gridOwner() === tabId) {
        if (!skipSnapshot.current) { mod.commitEdit(); snapshotNow(); }
        live.current = false;
        mod.releaseGrid(tabId);
      }
      live.current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, engine, active, gen, chartsOn, containerId, tabId]);

  // The grid measures its container when created: measure again when the pane changes size.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (live.current && el.offsetWidth && el.offsetHeight) engineRef.current?.resizeGrid(); });
    });
    ro.observe(el);
    return () => { cancelAnimationFrame(frame); ro.disconnect(); };
  }, []);

  // The cell editor is attached to <body>, outside this component: tell the style sheet about the grid theme there too.
  const gridTheme = dark && darkGrid ? 'dark' : 'light';
  useEffect(() => {
    if (!active) return undefined;
    document.body.dataset.sheetGrid = gridTheme;
    return () => { delete document.body.dataset.sheetGrid; };
  }, [active, gridTheme]);

  /* ------------------------------ file actions ------------------------------ */
  const current = useCallback(() => {
    engineRef.current?.commitEdit?.();
    snapshotNow();
    return sessions.get(tabId);
  }, [snapshotNow, tabId]);

  const replace = useCallback((next) => {
    skipSnapshot.current = true;
    sessions.set(tabId, { ...newSession(), ...next });
    setRestored(null);
    setGen((g) => g + 1);
    refresh();
    setTimeout(writeDraft, 0);
  }, [tabId, refresh, writeDraft]);

  /** Run `action` now, or after asking when there are unsaved changes. */
  const guard = useCallback((title, action) => {
    const s = sessions.get(tabId);
    if (!s?.dirty) { action(); return; }
    setConfirm({ title, action });
  }, [tabId]);

  const load = useCallback((bytes, name, ref) => {
    let opened;
    try { opened = openWorkbook(bytes, name); }
    catch (e) { toast.error(e.message); return; }
    guard(`Replace ${sessions.get(tabId)?.name ?? 'the workbook'} with ${name}?`, () => {
      replace({ sheets: opened.sheets, name, ref, format: opened.format, text: opened.text ?? null, sourceText: opened.sourceText ?? null, warnings: opened.warnings, dirty: false });
      toast.success(`Opened ${name}`);
    });
  }, [guard, replace, tabId]);

  const doOpen = useCallback(async () => {
    try {
      const f = await openFile(OPEN_TYPES);
      if (f) load(f.bytes, f.ref.name, f.ref);
    } catch (e) { toast.error(`Could not open the file: ${e.message}`); }
  }, [load]);

  const onDrop = useCallback(async (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    e.preventDefault();
    load(new Uint8Array(await file.arrayBuffer()), file.name, refForDropped(file));
  }, [load]);

  const doNew = useCallback(() => {
    guard('Start a new workbook?', () => replace(newSession()));
  }, [guard, replace]);

  const finishSave = useCallback((ref, format, keepText) => {
    if (!ref) return false;
    const s = sessions.get(tabId);
    if (!s) return false;
    Object.assign(s, { ref, name: ref.name, format, dirty: false, text: keepText ? s.text : null, sourceText: keepText ? s.sourceText : null });
    setRestored(null);
    refresh();
    writeDraft();
    toast.success(ref.writable ? `Saved ${ref.name}` : `Downloaded ${ref.name}`);
    return true;
  }, [tabId, refresh, writeDraft]);

  const doSaveAs = useCallback(async (format) => {
    const s = current();
    if (!s) return false;
    const fmt = format ?? s.format ?? 'xlsx';
    const info = formatInfo(fmt);
    setBusy('Saving');
    try {
      const data = serializeWorkbook(s.sheets, fmt, {});
      const ref = await saveFileAs(withExt(s.name, info.ext), data, [info.type]);
      const loss = lossNote(s.sheets, fmt);
      if (ref && loss) toast.message(loss);
      return finishSave(ref, fmt, false);
    } catch (e) { toast.error(`Could not save: ${e.message}`); return false; } finally { setBusy(null); }
  }, [current, finishSave]);

  const doSave = useCallback(async () => {
    const s = current();
    if (!s) return false;
    // A format that cannot be written back (.xls, .ods, .xlsm) is saved as a new .xlsx.
    if (!s.format) return doSaveAs('xlsx');
    setBusy('Saving');
    try {
      const info = formatInfo(s.format);
      const data = serializeWorkbook(s.sheets, s.format, { text: s.text ?? undefined });
      const ref = await saveFile(s.ref, data, [info.type], withExt(s.name, info.ext));
      return finishSave(ref, s.format, true);
    } catch (e) { toast.error(`Could not save: ${e.message}`); return false; } finally { setBusy(null); }
  }, [current, doSaveAs, finishSave]);

  const doExport = useCallback(async (kind) => {
    const s = current();
    if (!s) return;
    const name = baseOf(s.name);
    setBusy('Exporting');
    try {
      if (kind === 'pdf') {
        const { workbookToPrintHtml, sheetsToPdfOnDevice } = await import('@/sheet/export');
        const { htmlToPdf } = await import('~/tools/_shared/pdf-export');
        const { api } = await import('~/platform/api');
        const visible = s.sheets.filter((x) => !x.hide);
        const { usedSize } = await import('@/sheet/model');
        // Landscape when a sheet is wider than a portrait page holds (about 700 px of columns).
        const wide = visible.some((x) => { const { cols } = usedSize(x); let w = 0; for (let c = 0; c < cols; c++) w += Number(x.config?.columnlen?.[c] ?? 73); return w > 700; });
        const opts = { title: name, landscape: wide, pageSize: 'A4' };
        let blob = null; let engineUsed = 'backend browser engine (styles, merged cells, selectable text)';
        try { blob = await htmlToPdf(api, workbookToPrintHtml(visible, opts), { landscape: opts.landscape, pageSize: 'A4', marginMm: 10 }); } catch { blob = null; }
        if (!blob) { blob = await sheetsToPdfOnDevice(visible, opts); engineUsed = 'on-device (plain grid of the cell text; start the backend for styled output)'; }
        const ref = await saveFileAs(`${name}.pdf`, blob, [FILE_TYPES.pdf]);
        if (ref) toast.success(`PDF written with the ${engineUsed}`);
        return;
      }
      const act = activeSheet(s.sheets);
      const table = {
        xlsx: () => [serializeWorkbook(s.sheets, 'xlsx'), 'xlsx', FILE_TYPES.excel],
        csv: () => [serializeWorkbook(s.sheets, 'csv'), 'csv', FILE_TYPES.csv],
        'csv-raw': async () => { const { writeDelimited } = await import('@/sheet/delimited'); return [writeDelimited(act, { values: 'raw', bom: true }), 'csv', FILE_TYPES.csv]; },
        tsv: () => [serializeWorkbook(s.sheets, 'tsv'), 'tsv', FILE_TYPES.tsv],
        json: () => [serializeWorkbook(s.sheets, 'json', { json: { allSheets: false } }), 'json', FILE_TYPES.json],
        'json-rows': () => [serializeWorkbook(s.sheets, 'json', { json: { allSheets: false, shape: 'rows' } }), 'json', FILE_TYPES.json],
        'json-all': () => [serializeWorkbook(s.sheets, 'json', { json: { allSheets: true } }), 'json', FILE_TYPES.json],
      }[kind];
      const [data, ext, type] = await table();
      const ref = await saveFileAs(`${name}.${ext}`, data, [type]);
      if (ref) toast.success(`Exported ${ref.name}`);
    } catch (e) { toast.error(`Export failed: ${e.message}`); } finally { setBusy(null); }
  }, [current]);

  const reimport = useCallback((patch) => {
    const s = sessions.get(tabId);
    if (!s?.sourceText) return;
    guard('Read the file again with these settings? Edits made since it was opened are dropped.', () => {
      const typed = patch.typed ?? s.typed ?? true;
      const delimiter = patch.delimiter ?? s.text?.delimiter;
      const opened = openDelimitedText(s.sourceText, s.name, { delimiter, typed });
      replace({ sheets: opened.sheets, name: s.name, ref: s.ref, format: s.format, text: { ...(s.text ?? {}), ...opened.text, bom: s.text?.bom ?? opened.text.bom }, sourceText: s.sourceText, warnings: opened.warnings, typed, dirty: false });
    });
  }, [guard, replace, tabId]);

  const restoreOrphan = useCallback((d) => {
    guard(`Replace the workbook with the draft of ${d.name}?`, () => {
      replace({ sheets: d.payload.sheets, name: d.name, ref: d.ref ?? null, format: d.format ?? 'xlsx', text: d.payload.text ?? null, dirty: true });
      void deleteDraft(d.id);
      setOrphans((list) => list.filter((x) => x.id !== d.id));
    });
  }, [guard, replace]);

  const toggleCharts = useCallback(async () => {
    if (chartsOn) { current(); setChartsOn(false); return; }
    setBusy('Downloading the chart add-on');
    try { await engineRef.current.enableCharts(); current(); setChartsOn(true); toast.success('Charts are on: use the chart button in the sheet toolbar.'); }
    catch (e) { toast.error(e.message); } finally { setBusy(null); }
  }, [chartsOn, current]);

  useSaveShortcut(active, () => { void doSave(); }, () => { void doSaveAs(); });
  useUnloadWarning(!!session?.dirty);

  const canWrite = saveSupport() === 'in-place';
  const saveText = canWrite ? 'Save' : 'Download';
  const disabled = !ready || !!busy;
  const saveAsItems = useMemo(() => FORMATS.map((f) => ({ key: f.value, label: f.label, testId: `saveas-${f.value}`, run: () => { void doSaveAs(f.value); } })), [doSaveAs]);
  const exportItems = useMemo(() => [
    { key: 'xlsx', label: 'Excel workbook', hint: '.xlsx', testId: 'export-xlsx', run: () => { void doExport('xlsx'); } },
    { key: 'pdf', label: 'PDF', hint: '.pdf', testId: 'export-pdf', run: () => { void doExport('pdf'); } },
    { key: 's1', separator: true },
    { key: 'csv', label: 'CSV, as displayed', hint: 'active sheet', testId: 'export-csv', run: () => { void doExport('csv'); } },
    { key: 'csv-raw', label: 'CSV, raw values', hint: 'active sheet', testId: 'export-csv-raw', run: () => { void doExport('csv-raw'); } },
    { key: 'tsv', label: 'TSV', hint: 'active sheet', testId: 'export-tsv', run: () => { void doExport('tsv'); } },
    { key: 's2', separator: true },
    { key: 'json', label: 'JSON records', hint: 'first row is the header', testId: 'export-json', run: () => { void doExport('json'); } },
    { key: 'json-rows', label: 'JSON rows', hint: 'arrays', testId: 'export-json-rows', run: () => { void doExport('json-rows'); } },
    { key: 'json-all', label: 'JSON, all sheets', hint: 'one key per sheet', testId: 'export-json-all', run: () => { void doExport('json-all'); } },
  ], [doExport]);

  const isText = !!session?.sourceText;

  return (
    <div ref={wrapRef} className="devvy-sheet flex h-full min-h-0 flex-col bg-panel" data-grid={gridTheme}
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); }} onDrop={onDrop}>
      <Toolbar right={(
        <>
          {isText && (
            <>
              <Tip label="How the text file is split into columns. Changing it reads the file again.">
                <div className="w-[124px]"><Select value={session.text?.delimiter ?? ','} onChange={(v) => reimport({ delimiter: v })} choices={DELIMITERS} /></div>
              </Tip>
              <Tip label="On: numbers, dates and TRUE/FALSE become typed cells, as in Excel. Off: every field stays text exactly as written.">
                <label className="flex items-center gap-1.5 text-2xs text-fg-muted">Detect types<Switch checked={session.typed ?? true} onChange={(v) => reimport({ typed: v })} /></label>
              </Tip>
            </>
          )}
          {dark && (
            <Tip label="The grid is painted in fixed light colours. On: shown through a dark filter that keeps cell colours' hue. Off: shown as it prints.">
              <label className="flex items-center gap-1.5 text-2xs text-fg-muted">Dark grid
                <Switch checked={darkGrid} onChange={(v) => { setDarkGrid(v); try { localStorage.setItem(GRID_PREF, v ? '1' : '0'); } catch { /* not stored */ } }} />
              </label>
            </Tip>
          )}
          <IconButton icon="ChartColumn" active={chartsOn} disabled={!engine || !!busy} onClick={() => { void toggleCharts(); }}
            label={chartsOn ? 'Charts are on (click to turn off)' : 'Turn charts on: downloads the chart add-on (Vue, Vuex, Element UI, ECharts) from the internet'} />
        </>
      )}>
        <FileName name={session?.name ?? UNTITLED} dirty={!!session?.dirty} path={session?.ref?.path} />
        <Button onClick={doNew} disabled={disabled}><Icon name="FilePlus" size={13} />New</Button>
        <Button onClick={() => { void doOpen(); }} disabled={disabled}><Icon name="FolderOpen" size={13} />Open</Button>
        <Tip keys="Ctrl/Cmd+S" label={!canWrite ? 'This browser cannot write to files: a copy is downloaded' : session?.format ? `Write back to ${session.ref?.writable ? session.ref.name : 'a file you choose'} as ${session.format.toUpperCase()}` : 'This format cannot be written back: saves a new .xlsx'}>
          <Button variant={session?.dirty ? 'primary' : 'soft'} onClick={() => { void doSave(); }} disabled={disabled} data-testid="sheet-save"><Icon name={canWrite ? 'Save' : 'Download'} size={13} />{saveText}</Button>
        </Tip>
        <Menu label={canWrite ? 'Save As' : 'Download as'} icon="SaveAll" items={saveAsItems} disabled={disabled} testId="sheet-saveas" />
        <Menu label="Export" icon="Share" items={exportItems} disabled={disabled} testId="sheet-export" />
        {busy && <span className="flex items-center gap-1.5 text-2xs text-fg-muted"><Icon name="LoaderCircle" size={12} className="animate-spin" />{busy}…</span>}
      </Toolbar>

      {restored && (
        <div className="flex shrink-0 items-center gap-2 border-b border-warn/30 bg-warn/10 px-3 py-1 text-xs text-fg" data-testid="sheet-restored">
          <Icon name="History" size={13} className="shrink-0 text-warn" />
          <span className="min-w-0 flex-1 truncate">Unsaved changes to {restored.name} from {new Date(restored.savedAt).toLocaleString()} were restored. {canWrite ? 'Save' : 'Download'} to keep them in a file.</span>
          <Button variant="ghost" onClick={() => setRestored(null)}>Dismiss</Button>
        </div>
      )}
      {orphans.map((d) => (
        <DraftBanner key={d.id} name={d.name} savedAt={d.savedAt} onRestore={() => restoreOrphan(d)}
          onDiscard={() => { void deleteDraft(d.id); setOrphans((list) => list.filter((x) => x.id !== d.id)); }} />
      ))}
      {session?.warnings?.length > 0 && (
        <div className="flex shrink-0 items-start gap-2 border-b border-line bg-raised px-3 py-1 text-2xs text-fg-muted" data-testid="sheet-notes">
          <Icon name="Info" size={12} className="mt-0.5 shrink-0 text-fg-subtle" />
          <div className="min-w-0 flex-1">{session.warnings.map((w2, i) => <div key={i}>{w2}</div>)}</div>
          <button type="button" className="text-fg-subtle hover:text-fg" aria-label="Dismiss" onClick={() => { session.warnings = []; refresh(); }}><Icon name="X" size={12} /></button>
        </div>
      )}

      {/* `isolate`: the engine uses very large z-indexes; keep them below this screen's own menus. */}
      <div className="relative isolate z-0 min-h-0 flex-1 overflow-hidden">
        <div id={containerId} ref={containerRef} className="absolute inset-0 m-0 p-0" />
        {loadError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-panel p-6 text-center">
            <Note tone="warn" className="max-w-md text-left">{loadError}</Note>
            <Button onClick={() => { setLoadError(null); setAttempt((n) => n + 1); }}><Icon name="RefreshCw" size={13} />Try again</Button>
          </div>
        )}
        {!loadError && (!engine || !ready) && (
          <div className={cn('absolute inset-0 flex items-center justify-center bg-panel text-xs text-fg-subtle')}>
            {active ? 'Loading the spreadsheet…' : 'The sheet is drawn when this tab is shown.'}
          </div>
        )}
      </div>

      <ConfirmDialog open={!!confirm} title={confirm?.title ?? ''}
        body={`${session?.name ?? 'The workbook'} has changes that are not saved to a file.`}
        onCancel={() => setConfirm(null)}
        onConfirm={() => { const c = confirm; setConfirm(null); c?.action(); }}
        extra={<Button onClick={async () => { const c = confirm; setConfirm(null); if (await doSave()) c?.action(); }}>{saveText} first</Button>} />
    </div>
  );
}

export default SheetVue;

/**
 * SheetVue's own tools over the grid: charts (drawn with the app's ECharts), the chart and print
 * dialogs, named ranges, remove duplicates and find across sheets.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, Icon, IconButton, Switch, inputCls, cn } from '@/kit';
import { CHART_TYPES, chartData, chartOption, chartsOf, cloneChart, newChart, rangeText, themeFromDocument } from './charts';
import { chartSvg } from './chart-render';
import { MARGIN_PRESETS, PAPER, describePlan, planPages, printHtml, printSettings } from './print';
import { blockOf, findInWorkbook, removeDuplicateRows, replacement } from './data-tools';
import { validName } from './functions';
import { EXCEL } from './formula-fns';
import { cellRef, colName, isDateFormat, parseRange, usedSize } from './model';

/* ------------------------------------ small pieces ------------------------------------ */

export function Modal({ title, onClose, children, footer, wide, testId }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', esc, true);
    return () => document.removeEventListener('keydown', esc, true);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} data-testid={testId}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cn('flex max-h-[90vh] w-full flex-col rounded-xl bg-panel shadow-pop', wide ? 'max-w-[980px]' : 'max-w-[520px]')}>
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-line px-3">
          <span className="text-[13px] font-medium text-fg">{title}</span>
          <IconButton icon="X" label="Close" onClick={onClose} />
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-auto p-3">{children}</div>
        {footer && <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-3 py-2">{footer}</div>}
      </div>
    </div>
  );
}
const Field = ({ label, children, hint }) => (
  <label className="flex min-w-0 flex-col gap-1 text-2xs text-fg-muted"><span>{label}</span>{children}{hint && <span className="text-fg-subtle">{hint}</span>}</label>
);
const Pick = ({ value, onChange, options, testId, ...rest }) => (
  <select className={cn(inputCls, 'h-7 w-full')} value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId} {...rest}>
    {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>
);
const Text = ({ value, onChange, ...rest }) => <input className={cn(inputCls, 'h-7 w-full')} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />;
const Check = ({ label, checked, onChange }) => <label className="flex items-center justify-between gap-2 text-xs text-fg">{label}<Switch checked={!!checked} onChange={onChange} /></label>;
const TRI = [{ value: 'auto', label: 'Detect' }, { value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
const tri = (v) => (v === true ? 'yes' : v === false ? 'no' : 'auto');
const untri = (v) => (v === 'yes' ? true : v === 'no' ? false : 'auto');
const validRange = (text) => /^\$?[A-Za-z]{1,3}\$?\d{1,7}(:\$?[A-Za-z]{1,3}\$?\d{1,7})?$/.test(String(text ?? '').trim());

/* ------------------------------------ charts ------------------------------------ */

/** One chart drawn into a box. Redraws when its cells, its settings, its size or the theme change. */
export function ChartView({ sheet, chart, dark, tick, onReady }) {
  const box = useRef(null);
  const inst = useRef(null);
  const [error, setError] = useState(null);
  const option = useMemo(() => {
    try { return chartOption(chartData(sheet, chart), chart, themeFromDocument(dark)); } catch (e) { return { error: e?.message ?? String(e) }; }
  // `tick` changes when cells change: the sheet object itself is edited in place.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, chart, dark, tick]);
  const key = useMemo(() => JSON.stringify(option), [option]);
  useEffect(() => {
    let gone = false;
    void import('echarts').then((echarts) => {
      if (gone || !box.current) return;
      try {
        if (!inst.current) inst.current = echarts.init(box.current, null, { renderer: 'canvas' });
        if (option.error) { setError(option.error); return; }
        inst.current.setOption(option, true);
        setError(null);
        onReady?.(inst.current);
      } catch (e) { setError(e?.message ?? 'The chart could not be drawn.'); }
    }).catch(() => setError('The chart library could not be loaded.'));
    return () => { gone = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => { try { inst.current?.resize(); } catch { /* not drawn yet */ } }, [chart.width, chart.height]);
  useEffect(() => () => { try { inst.current?.dispose(); } catch { /* already gone */ } inst.current = null; }, []);
  return (
    <div className="relative h-full w-full">
      <div ref={box} className="h-full w-full" />
      {error && <div className="absolute inset-0 flex items-center justify-center p-3 text-center text-2xs text-fg-muted">{error}</div>}
    </div>
  );
}

async function saveBlob(name, data, type) {
  const { saveFileAs, FILE_TYPES } = await import('~/platform/files');
  const ft = type === 'svg' ? { description: 'SVG image', extensions: ['svg'], mime: 'image/svg+xml' } : (FILE_TYPES.png ?? { description: 'PNG image', extensions: ['png'], mime: 'image/png' });
  const ref = await saveFileAs(name, data, [ft]);
  if (ref) toast.success(`Saved ${ref.name}`);
}

/**
 * The charts of the sheet on screen, laid over the grid's cell area. A chart is placed in sheet
 * pixels, so it scrolls with the cells and follows the zoom.
 */
export function ChartLayer({ engine, dark, tick, live, onChange, onEdit, containerRef }) {
  const [, redraw] = useState(0);
  const [selected, setSelected] = useState(null);
  const [rect, setRect] = useState(null);
  const instances = useRef(new Map());
  const drag = useRef(null);
  const sheet = live ? engine.activeGridSheet() : null;
  const charts = chartsOf(sheet);
  const view = live ? engine.viewport() : { scrollLeft: 0, scrollTop: 0, zoom: 1, cells: null };

  // Follow the cell area: where it is inside the container, and where it is scrolled to.
  useEffect(() => {
    if (!live) return undefined;
    const host = containerRef.current;
    const measure = () => {
      const cells = document.getElementById('luckysheet-cell-main');
      if (!cells || !host) { setRect(null); return; }
      const a = cells.getBoundingClientRect(); const b = host.getBoundingClientRect();
      const next = { left: Math.round(a.left - b.left), top: Math.round(a.top - b.top), width: Math.round(a.width), height: Math.round(a.height) };
      setRect((prev) => (prev && prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    const onScroll = () => redraw((n) => n + 1);
    host?.addEventListener('scroll', onScroll, true);
    const timer = setInterval(() => { measure(); }, 700);
    window.addEventListener('resize', measure);
    return () => { host?.removeEventListener('scroll', onScroll, true); clearInterval(timer); window.removeEventListener('resize', measure); };
  }, [live, containerRef, tick]);

  const write = useCallback((list) => {
    const s = engine.activeGridSheet();
    if (!s) return;
    s.dvCharts = list;
    onChange();
    redraw((n) => n + 1);
  }, [engine, onChange]);
  const patch = useCallback((id, change) => write(chartsOf(engine.activeGridSheet()).map((c) => (c.id === id ? { ...c, ...change } : c))), [engine, write]);

  // Move and resize with the mouse.
  const begin = (e, chart, mode) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    setSelected(chart.id);
    const zoom = engine.viewport().zoom || 1;
    drag.current = { id: chart.id, mode, x: e.clientX, y: e.clientY, left: chart.left, top: chart.top, width: chart.width, height: chart.height };
    const move = (ev) => {
      const d = drag.current; if (!d) return;
      const dx = (ev.clientX - d.x) / zoom; const dy = (ev.clientY - d.y) / zoom;
      const s = engine.activeGridSheet(); if (!s) return;
      s.dvCharts = chartsOf(s).map((c) => (c.id !== d.id ? c : d.mode === 'move'
        ? { ...c, left: Math.max(0, Math.round(d.left + dx)), top: Math.max(0, Math.round(d.top + dy)) }
        : { ...c, width: Math.max(160, Math.round(d.width + dx)), height: Math.max(110, Math.round(d.height + dy)) }));
      redraw((n) => n + 1);
    };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); if (drag.current) { drag.current = null; onChange(); } };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  };

  // Delete removes the selected chart; clicking the grid deselects it.
  useEffect(() => {
    if (!selected) return undefined;
    const key = (e) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) && !t.closest?.('[data-chart]')) return;
      e.preventDefault(); e.stopPropagation();
      write(chartsOf(engine.activeGridSheet()).filter((c) => c.id !== selected)); setSelected(null);
    };
    const away = (e) => { if (!e.target?.closest?.('[data-chart]')) setSelected(null); };
    document.addEventListener('keydown', key, true); document.addEventListener('mousedown', away, true);
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('mousedown', away, true); };
  }, [selected, engine, write]);

  const exportChart = async (chart, kind) => {
    const s = engine.activeGridSheet(); if (!s) return;
    const name = `${(chart.title || 'chart').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'chart'}.${kind}`;
    try {
      if (kind === 'svg') { await saveBlob(name, await chartSvg(s, chart, themeFromDocument(false)), 'svg'); return; }
      const inst = instances.current.get(chart.id);
      if (!inst) throw new Error('The chart is not drawn yet.');
      const url = inst.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: themeFromDocument(dark).background });
      const bin = atob(url.split(',')[1]); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await saveBlob(name, bytes, 'png');
    } catch (e) { toast.error(`The chart could not be exported: ${e.message}`); }
  };

  if (!live || !sheet || !rect || !charts.length) return null;
  const z = view.zoom || 1;
  return (
    <div className="pointer-events-none absolute z-[5] overflow-hidden" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }} data-testid="sheet-charts">
      {charts.map((chart) => {
        const on = selected === chart.id;
        return (
          <div key={chart.id} data-chart={chart.id} data-testid="sheet-chart"
            className={cn('group pointer-events-auto absolute rounded-md border bg-panel shadow-sm', on ? 'border-accent ring-1 ring-accent' : 'border-line')}
            style={{ left: chart.left * z - view.scrollLeft, top: chart.top * z - view.scrollTop, width: chart.width * z, height: chart.height * z, cursor: 'move' }}
            onMouseDown={(e) => { if (!e.target.closest('[data-nodrag]')) begin(e, chart, 'move'); }}
            onDoubleClick={(e) => { e.stopPropagation(); onEdit(chart); }}
            onWheel={(e) => engine.scrollGrid(view.scrollLeft + e.deltaX, view.scrollTop + e.deltaY)}>
            <ChartView sheet={sheet} chart={chart} dark={dark} tick={tick} onReady={(inst) => instances.current.set(chart.id, inst)} />
            <div data-nodrag className={cn('absolute right-1 top-1 flex gap-0.5 rounded-md bg-raised p-0.5 shadow-pop', on ? 'flex' : 'hidden group-hover:flex')} style={{ cursor: 'default' }}>
              <IconButton icon="Pencil" label="Edit chart" onClick={() => onEdit(chart)} />
              <IconButton icon="Copy" label="Duplicate" onClick={() => write([...chartsOf(engine.activeGridSheet()), cloneChart(chart)])} />
              <IconButton icon="Image" label="Save as PNG" onClick={() => { void exportChart(chart, 'png'); }} />
              <IconButton icon="FileCode" label="Save as SVG" onClick={() => { void exportChart(chart, 'svg'); }} />
              <IconButton icon="Trash2" label="Delete chart" onClick={() => { write(chartsOf(engine.activeGridSheet()).filter((c) => c.id !== chart.id)); setSelected(null); }} />
            </div>
            <div data-nodrag aria-label="Resize chart" className={cn('absolute bottom-0 right-0 h-3 w-3 rounded-tl bg-accent', on ? 'block' : 'hidden group-hover:block')} style={{ cursor: 'nwse-resize' }}
              onMouseDown={(e) => begin(e, chart, 'size')} />
          </div>
        );
      })}
    </div>
  );
}

/** Insert or edit a chart. `chart` is the one being edited, or a new one made from the selection. */
export function ChartDialog({ sheet, chart, isNew, dark, onSave, onClose }) {
  const [draft, setDraft] = useState(chart);
  const set = (change) => setDraft((d) => ({ ...d, ...change }));
  const ok = validRange(draft.range);
  const type = CHART_TYPES.find((t) => t.value === draft.type);
  const data = useMemo(() => { try { return ok ? chartData(sheet, draft) : null; } catch { return null; } }, [sheet, draft, ok]);
  return (
    <Modal wide title={isNew ? 'Insert chart' : 'Edit chart'} onClose={onClose} testId="chart-dialog"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!ok} onClick={() => onSave({ ...draft, range: draft.range.trim().replace(/\$/g, '').toUpperCase() })} data-testid="chart-save">{isNew ? 'Insert' : 'Apply'}</Button></>}>
      <div className="grid gap-3 md:grid-cols-[300px_1fr]">
        <div className="flex flex-col gap-2">
          <Field label="Chart type"><Pick testId="chart-type" value={draft.type} onChange={(v) => set({ type: v, stacking: CHART_TYPES.find((t) => t.value === v)?.stacking ? draft.stacking : 'none' })} options={CHART_TYPES} /></Field>
          {type?.stacking && <Field label="Stacking"><Pick testId="chart-stacking" value={draft.stacking ?? 'none'} onChange={(v) => set({ stacking: v })} options={[{ value: 'none', label: 'Side by side' }, { value: 'stacked', label: 'Stacked' }, { value: 'percent', label: '100% stacked' }]} /></Field>}
          {draft.type === 'combo' && <Field label="Series drawn as lines" hint="Counted from the last series."><Text type="number" min={1} value={draft.comboLines ?? 1} onChange={(v) => set({ comboLines: Math.max(1, Number(v) || 1) })} /></Field>}
          <Field label="Data range" hint={ok ? (data ? `${data.series.length} series, ${data.categories.length} points, series in ${data.seriesIn}.` : '') : 'Enter a range such as A1:D6.'}><Text data-testid="chart-range" value={draft.range} onChange={(v) => set({ range: v })} spellCheck={false} /></Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Series in"><Pick value={draft.seriesIn ?? 'auto'} onChange={(v) => set({ seriesIn: v })} options={[{ value: 'auto', label: 'Detect' }, { value: 'columns', label: 'Columns' }, { value: 'rows', label: 'Rows' }]} /></Field>
            <Field label="Header row"><Pick value={tri(draft.headerRow)} onChange={(v) => set({ headerRow: untri(v) })} options={TRI} /></Field>
            <Field label="Label column"><Pick value={tri(draft.labelColumn)} onChange={(v) => set({ labelColumn: untri(v) })} options={TRI} /></Field>
          </div>
          <Field label="Title"><Text data-testid="chart-title" value={draft.title} onChange={(v) => set({ title: v })} /></Field>
          {draft.type !== 'pie' && draft.type !== 'doughnut' && (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Horizontal axis title"><Text value={draft.xTitle} onChange={(v) => set({ xTitle: v })} /></Field>
              <Field label="Vertical axis title"><Text value={draft.yTitle} onChange={(v) => set({ yTitle: v })} /></Field>
            </div>
          )}
          <Field label="Legend"><Pick value={draft.legend ?? 'bottom'} onChange={(v) => set({ legend: v })} options={[{ value: 'bottom', label: 'Bottom' }, { value: 'top', label: 'Top' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'none', label: 'None' }]} /></Field>
          <Check label="Data labels" checked={draft.dataLabels} onChange={(v) => set({ dataLabels: v })} />
        </div>
        <div className="h-[340px] min-w-0 rounded-lg border border-line bg-panel">
          {ok ? <ChartView sheet={sheet} chart={{ ...draft, width: 600, height: 340 }} dark={dark} tick={0} /> : <div className="flex h-full items-center justify-center text-xs text-fg-subtle">The preview appears when the range is valid.</div>}
        </div>
      </div>
    </Modal>
  );
}

/** A new chart for what is selected (or everything in use when one cell is selected). */
export function chartFromSelection(engine) {
  const sheet = engine.activeGridSheet();
  if (!sheet) return null;
  const sel = engine.selection()[0];
  let range;
  if (sel && (sel.row[0] !== sel.row[1] || sel.column[0] !== sel.column[1])) range = rangeText(sel);
  else { const used = usedSize(sheet); if (!used.rows || !used.cols) return null; range = `A1:${cellRef(used.rows - 1, used.cols - 1)}`; }
  const { e } = parseRange(range);
  const view = engine.viewport();
  // Beside the data when there is room on screen, otherwise where the view is.
  let left = 0; for (let c = 0; c <= e.c; c++) left += Number(sheet.config?.columnlen?.[c] ?? 73);
  const top = Math.round(view.scrollTop / (view.zoom || 1)) + 20;
  return newChart(range, 'column', { left: Math.max(left + 24, Math.round(view.scrollLeft / (view.zoom || 1)) + 24), top });
}

/* ------------------------------------ print ------------------------------------ */

export function PrintDialog({ engine, sheets, title, bordersOf, onApply, onPdf, onPrint, onClose, busy }) {
  const active = sheets.find((s) => Number(s.status) === 1) ?? sheets[0];
  const [p, setP] = useState(() => printSettings(active));
  const [scope, setScope] = useState('active');
  const set = (change) => setP((prev) => { const next = { ...prev, ...change }; onApply(next); return next; });
  const preset = Object.keys(MARGIN_PRESETS).find((k) => JSON.stringify(MARGIN_PRESETS[k]) === JSON.stringify(p.margins)) ?? 'custom';
  const scaleKind = typeof p.scale === 'number' ? 'custom' : p.scale;
  const areaOk = !p.area || validRange(p.area);
  const sheetNow = useMemo(() => ({ ...active, dvPrint: p }), [active, p]);
  const plan = useMemo(() => planPages(sheetNow, areaOk ? p : { ...p, area: '' }), [sheetNow, p, areaOk]);
  const list = useMemo(() => (scope === 'all' ? sheets.filter((s) => !s.hide).map((s) => (s === active ? sheetNow : { ...s, dvPrint: { ...printSettings(s), pageSize: p.pageSize, landscape: p.landscape, margins: p.margins } })) : [sheetNow]), [scope, sheets, active, sheetNow, p]);
  const preview = useMemo(() => printHtml(list, { title, borders: bordersOf, mode: 'screen', maxPages: 8 }), [list, title, bordersOf]);
  const sel = engine.selection()[0];
  return (
    <Modal wide title="Print and PDF" onClose={onClose} testId="print-dialog"
      footer={(
        <>
          <span className="mr-auto text-2xs text-fg-muted" data-testid="print-summary">{describePlan(plan)}</span>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button onClick={() => onPrint(list)} disabled={!!busy || !areaOk} data-testid="print-browser"><Icon name="Printer" size={13} />Print</Button>
          <Button variant="primary" onClick={() => onPdf(list)} disabled={!!busy || !areaOk} data-testid="print-pdf"><Icon name="FileDown" size={13} />Export PDF</Button>
        </>
      )}>
      <div className="grid gap-3 md:grid-cols-[290px_1fr]">
        <div className="flex flex-col gap-2">
          <Field label="Print"><Pick value={scope} onChange={setScope} options={[{ value: 'active', label: `This sheet (${active?.name ?? ''})` }, { value: 'all', label: 'All visible sheets' }]} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Paper"><Pick testId="print-paper" value={p.pageSize} onChange={(v) => set({ pageSize: v })} options={Object.keys(PAPER).map((k) => ({ value: k, label: k }))} /></Field>
            <Field label="Orientation"><Pick testId="print-orientation" value={p.landscape ? 'l' : 'p'} onChange={(v) => set({ landscape: v === 'l' })} options={[{ value: 'p', label: 'Portrait' }, { value: 'l', label: 'Landscape' }]} /></Field>
          </div>
          <Field label="Margins"><Pick value={preset} onChange={(v) => { if (v !== 'custom') set({ margins: MARGIN_PRESETS[v] }); }} options={[{ value: 'normal', label: 'Normal (19 mm)' }, { value: 'narrow', label: 'Narrow (6 mm)' }, { value: 'wide', label: 'Wide (25 mm)' }, { value: 'none', label: 'None' }, { value: 'custom', label: 'Custom' }]} /></Field>
          <div className="grid grid-cols-4 gap-1">
            {['top', 'right', 'bottom', 'left'].map((k) => <Field key={k} label={`${k[0].toUpperCase()}${k.slice(1)} mm`}><Text type="number" min={0} max={100} value={p.margins[k]} onChange={(v) => set({ margins: { ...p.margins, [k]: Math.max(0, Math.min(100, Number(v) || 0)) } })} /></Field>)}
          </div>
          <div className="grid grid-cols-[1fr_80px] gap-2">
            <Field label="Scaling"><Pick testId="print-scale" value={scaleKind} onChange={(v) => set({ scale: v === 'custom' ? 80 : v })} options={[{ value: 'none', label: 'Actual size (100%)' }, { value: 'fit-width', label: 'Fit all columns on one page' }, { value: 'fit-page', label: 'Fit sheet on one page' }, { value: 'custom', label: 'Custom percentage' }]} /></Field>
            <Field label="Percent"><Text type="number" min={10} max={400} disabled={scaleKind !== 'custom'} value={typeof p.scale === 'number' ? p.scale : Math.round(plan.scale * 100)} onChange={(v) => set({ scale: Math.max(10, Math.min(400, Number(v) || 100)) })} /></Field>
          </div>
          <Field label="Print area" hint={areaOk ? 'Empty prints every cell in use.' : 'Enter a range such as A1:F40.'}>
            <div className="flex gap-1">
              <Text data-testid="print-area" value={p.area} placeholder="Everything in use" onChange={(v) => set({ area: v.toUpperCase() })} spellCheck={false} />
              <Button onClick={() => { if (sel) set({ area: rangeText(sel) }); }} disabled={!sel}>Selection</Button>
            </div>
          </Field>
          <Field label="Rows to repeat at the top of each page" hint="Counted from the first row of the print area. 0 repeats none."><Text data-testid="print-repeat" type="number" min={0} max={50} value={p.repeatRows} onChange={(v) => set({ repeatRows: Math.max(0, Math.min(50, Math.trunc(Number(v) || 0))) })} /></Field>
          <Check label="Gridlines" checked={p.gridlines} onChange={(v) => set({ gridlines: v })} />
          <Check label="Row and column headings" checked={p.headings} onChange={(v) => set({ headings: v })} />
          <Field label="Page breaks" hint={p.breaks.length ? `Manual breaks before row ${p.breaks.map((r) => r + 1).join(', ')}.` : 'Automatic. Select a cell and add a break above its row.'}>
            <div className="flex gap-1">
              <Button onClick={() => { if (sel && sel.row[0] > 0) set({ breaks: [...new Set([...p.breaks, sel.row[0]])].sort((a, b) => a - b) }); }} disabled={!sel || sel.row[0] === 0} data-testid="print-break">Break above row {sel ? sel.row[0] + 1 : ''}</Button>
              <Button variant="ghost" onClick={() => set({ breaks: [] })} disabled={!p.breaks.length}>Clear</Button>
            </div>
          </Field>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-2xs text-fg-muted">Page-break preview{preview.pages >= 8 ? ' (first 8 pages)' : ''}. Charts print after the cells of their sheet.</span>
          <iframe title="Print preview" sandbox="" srcDoc={preview.html} className="h-[520px] w-full rounded-lg border border-line bg-white" data-testid="print-preview" />
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------ named ranges ------------------------------------ */

export function NamesDialog({ engine, names, onChange, onClose }) {
  const sheet = engine.activeGridSheet();
  const sel = engine.selection()[0];
  const quote = (n) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(n) ? n : `'${String(n).replace(/'/g, "''")}'`);
  const fromSel = sel && sheet ? `${quote(sheet.name)}!$${colName(sel.column[0])}$${sel.row[0] + 1}${sel.row[0] === sel.row[1] && sel.column[0] === sel.column[1] ? '' : `:$${colName(sel.column[1])}$${sel.row[1] + 1}`}` : '';
  const [name, setName] = useState('');
  const [ref, setRef] = useState(fromSel);
  const taken = Object.keys(names).some((k) => k.toUpperCase() === name.trim().toUpperCase());
  const refOk = /^(?:(?:'(?:[^']|'')+'|[^!']+)!)?\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?$/.test(ref.trim());
  const nameOk = validName(name.trim());
  const problem = !name.trim() ? '' : !nameOk ? 'A name starts with a letter or underscore, has no spaces and is not a cell address such as A1.' : taken ? 'This name is already defined.' : !refOk ? 'The range must look like Sheet1!$A$1:$B$5.' : '';
  return (
    <Modal title="Named ranges" onClose={onClose} testId="names-dialog" footer={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      <p className="mb-2 text-2xs text-fg-muted">A name stands for a range in formulas: with TaxRate defined as Sheet1!$B$1, type =A2*TaxRate.</p>
      <div className="mb-3 flex flex-col gap-1">
        {Object.keys(names).length === 0 && <div className="text-xs text-fg-subtle">No names yet.</div>}
        {Object.entries(names).map(([k, v]) => (
          <div key={k} className="flex items-center gap-2 rounded-md bg-raised px-2 py-1 text-xs" data-testid="name-row">
            <span className="min-w-0 flex-1 truncate font-medium text-fg">{k}</span><span className="min-w-0 flex-1 truncate font-mono text-fg-muted">{v}</span>
            <IconButton icon="Trash2" label={`Delete ${k}`} onClick={() => { const next = { ...names }; delete next[k]; onChange(next); }} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_1.4fr_auto] items-end gap-2">
        <Field label="Name"><Text data-testid="name-name" value={name} onChange={setName} spellCheck={false} placeholder="TaxRate" /></Field>
        <Field label="Refers to"><Text data-testid="name-ref" value={ref} onChange={setRef} spellCheck={false} placeholder="Sheet1!$A$1:$B$5" /></Field>
        <Button variant="primary" disabled={!nameOk || taken || !refOk} data-testid="name-add" onClick={() => { onChange({ ...names, [name.trim()]: ref.trim() }); setName(''); }}>Add</Button>
      </div>
      {problem && <div className="mt-1 text-2xs text-warn">{problem}</div>}
    </Modal>
  );
}

/* ------------------------------------ remove duplicates ------------------------------------ */

export function DedupeDialog({ engine, onDone, onClose }) {
  const sheet = engine.activeGridSheet();
  const sel = engine.selection()[0];
  const used = sheet ? usedSize(sheet) : { rows: 0, cols: 0 };
  const whole = !sel || (sel.row[0] === sel.row[1] && sel.column[0] === sel.column[1]);
  const box = whole ? { r1: 0, c1: 0, r2: Math.max(0, used.rows - 1), c2: Math.max(0, used.cols - 1) } : { r1: sel.row[0], c1: sel.column[0], r2: Math.min(sel.row[1], Math.max(sel.row[0], used.rows - 1)), c2: sel.column[1] };
  const [header, setHeader] = useState(true);
  const count = box.c2 - box.c1 + 1;
  const [cols, setCols] = useState(() => Array.from({ length: count }, () => true));
  const block = useMemo(() => (sheet ? blockOf(sheet, box.r1, box.c1, box.r2, box.c2) : []), [sheet, box.r1, box.c1, box.r2, box.c2]);
  const chosen = cols.map((on, i) => (on ? i : -1)).filter((i) => i >= 0);
  const result = useMemo(() => removeDuplicateRows(block, chosen, header), [block, chosen, header]);
  const range = `${cellRef(box.r1, box.c1)}:${cellRef(box.r2, box.c2)}`;
  const label = (i) => { const h = header ? block[0]?.[i] : null; const t = h ? String(h.m ?? h.v ?? '') : ''; return t || `Column ${colName(box.c1 + i)}`; };
  return (
    <Modal title="Remove duplicates" onClose={onClose} testId="dedupe-dialog"
      footer={(
        <>
          <span className="mr-auto text-2xs text-fg-muted" data-testid="dedupe-summary">{result.removed} duplicate row{result.removed === 1 ? '' : 's'} in {range}; {result.kept} stay.</span>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!result.removed || !chosen.length} data-testid="dedupe-apply" onClick={() => { const ok = engine.gridCall('setRangeValue', result.rows, { range }); onDone(ok !== false, result.removed); }}>Remove</Button>
        </>
      )}>
      <p className="mb-2 text-2xs text-fg-muted">Rows of {range} that repeat an earlier row in the ticked columns are removed and the rows below move up. Text is compared without regard to case. Undo (Ctrl/Cmd+Z) puts them back.</p>
      <Check label="The first row is a header" checked={header} onChange={setHeader} />
      <div className="mt-2 grid max-h-56 grid-cols-2 gap-1 overflow-auto">
        {cols.map((on, i) => (
          <label key={i} className="flex items-center gap-2 rounded-md bg-raised px-2 py-1 text-xs text-fg">
            <input type="checkbox" checked={on} onChange={(e) => setCols((prev) => prev.map((v, k) => (k === i ? e.target.checked : v)))} />{label(i)}
          </label>
        ))}
      </div>
    </Modal>
  );
}

/* ------------------------------------ custom number format ------------------------------------ */

export const FORMAT_PRESETS = [
  ['General', 'General'], ['0', 'Whole number'], ['#,##0.00', 'Thousands, two decimals'], ['0.0%', 'Percent, one decimal'], ['$#,##0.00;[Red]-$#,##0.00', 'Currency, negatives red'],
  ['#,##0.00;(#,##0.00)', 'Accounting brackets'], ['0.00E+00', 'Scientific'], ['# ?/?', 'Fraction'], ['yyyy-mm-dd', 'ISO date'], ['dd/mm/yyyy', 'Day first'], ['mmm d, yyyy', 'Long date'],
  ['dddd', 'Weekday'], ['h:mm AM/PM', 'Time'], ['[h]:mm:ss', 'Elapsed time'], ['00000', 'Leading zeros'], ['0.0,"k"', 'Thousands as k'], ['@', 'Text'],
];
/** What a format code shows for a value, or null when the code is not valid. */
export function formatSample(code, value) {
  if (!code || code === 'General') return value === null || value === undefined ? '' : String(value);
  const out = EXCEL.TEXT(value ?? 1234.5, code);
  return typeof out === 'string' && /^#(VALUE|NAME)/.test(out) ? null : String(out);
}

export function FormatDialog({ engine, onDone, onClose }) {
  const sheet = engine.activeGridSheet();
  const sel = engine.selection()[0];
  const first = sel ? sheet?.data?.[sel.row[0]]?.[sel.column[0]] : null;
  const [code, setCode] = useState(first?.ct?.fa ?? 'General');
  const value = typeof first?.v === 'number' ? first.v : 1234.5;
  const sample = formatSample(code.trim(), value);
  const range = sel ? rangeText(sel) : '';
  return (
    <Modal title="Custom number format" onClose={onClose} testId="format-dialog"
      footer={(
        <>
          <span className="mr-auto text-2xs text-fg-muted">Applies to {range || 'the selection'}.</span>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!sel || sample === null || !code.trim()} data-testid="format-apply"
            onClick={() => { const fa = code.trim(); const ok = engine.gridCall('setRangeFormat', 'ct', { fa, t: fa === '@' ? 's' : isDateFormat(fa) ? 'd' : 'n' }, { range }); onDone(ok !== false); }}>Apply</Button>
        </>
      )}>
      <Field label="Format code" hint="Excel's codes: 0 and # for digits, a comma for thousands, % for percent, d m y h s for dates and times, text in quotes, up to four sections split by ; for positive, negative, zero and text.">
        <Text autoFocus data-testid="format-code" value={code} onChange={setCode} spellCheck={false} />
      </Field>
      <div className="mt-2 rounded-md bg-raised px-2 py-1 text-xs" data-testid="format-sample">
        <span className="text-fg-muted">{typeof first?.v === 'number' ? 'This cell shows: ' : '1234.5 shows: '}</span>
        <span className={sample === null ? 'text-warn' : 'font-medium text-fg'}>{sample === null ? 'not a valid format code' : sample}</span>
      </div>
      <div className="mt-2 grid max-h-56 grid-cols-2 gap-1 overflow-auto">
        {FORMAT_PRESETS.map(([c, label]) => (
          <button key={c} type="button" onClick={() => setCode(c)} className={cn('flex items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-hover', code === c ? 'bg-raised text-fg' : 'text-fg-muted')}>
            <span className="truncate">{label}</span><span className="shrink-0 font-mono text-2xs text-fg-subtle">{c}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/* ------------------------------------ find across sheets ------------------------------------ */

export function FindAllDialog({ engine, sheets, onReplaced, onClose }) {
  const [query, setQuery] = useState('');
  const [swap, setSwap] = useState('');
  const [opts, setOpts] = useState({ matchCase: false, wholeCell: false, inFormulas: false });
  const [version, setVersion] = useState(0);
  const found = useMemo(() => findInWorkbook(engine.readGrid() ?? sheets, query, opts, 2000), [engine, sheets, query, opts, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (f) => {
    const order = [...(engine.readGrid() ?? [])].sort((a, b) => Number(a.order) - Number(b.order)).findIndex((s) => s.name === f.sheet);
    engine.gridCall('setSheetActive', order);
    setTimeout(() => engine.gridCall('setRangeShow', f.ref), 60);
  };
  const replaceAll = () => {
    const live = [...(engine.readGrid() ?? [])].sort((a, b) => Number(a.order) - Number(b.order));
    let n = 0;
    for (const f of found) {
      const order = live.findIndex((s) => s.name === f.sheet);
      const cell = live[order]?.data?.[f.r]?.[f.c];
      const next = replacement(f, cell, query, swap, opts);
      if (next === null) continue;
      if (engine.gridCall('setCellValue', f.r, f.c, next, { order }) !== false) n++;
    }
    engine.recalculate();
    setVersion((v) => v + 1);
    onReplaced(n);
  };
  const bySheet = new Map();
  for (const f of found) bySheet.set(f.sheet, (bySheet.get(f.sheet) ?? 0) + 1);
  return (
    <Modal title="Find and replace in all sheets" onClose={onClose} testId="findall-dialog"
      footer={(
        <>
          <span className="mr-auto text-2xs text-fg-muted" data-testid="findall-summary">{query ? `${found.length}${found.length >= 2000 ? '+' : ''} cell${found.length === 1 ? '' : 's'} in ${bySheet.size} sheet${bySheet.size === 1 ? '' : 's'}` : 'Type what to look for.'}</span>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button variant="primary" disabled={!found.length} onClick={replaceAll} data-testid="findall-replace">Replace all</Button>
        </>
      )}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Find"><Text autoFocus data-testid="findall-query" value={query} onChange={setQuery} spellCheck={false} /></Field>
        <Field label="Replace with"><Text data-testid="findall-swap" value={swap} onChange={setSwap} spellCheck={false} /></Field>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-3">
        <Check label="Match case" checked={opts.matchCase} onChange={(v) => setOpts((o) => ({ ...o, matchCase: v }))} />
        <Check label="Whole cell" checked={opts.wholeCell} onChange={(v) => setOpts((o) => ({ ...o, wholeCell: v }))} />
        <Check label="In formulas" checked={opts.inFormulas} onChange={(v) => setOpts((o) => ({ ...o, inFormulas: v }))} />
      </div>
      <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-line">
        {found.slice(0, 300).map((f) => (
          <button key={`${f.sheet}!${f.ref}`} type="button" className="flex w-full items-center gap-2 border-b border-line px-2 py-1 text-left text-xs last:border-0 hover:bg-hover" onClick={() => go(f)} data-testid="findall-hit">
            <span className="w-28 shrink-0 truncate text-fg-muted">{f.sheet}</span><span className="w-12 shrink-0 font-mono text-fg-subtle">{f.ref}</span>
            <span className="min-w-0 flex-1 truncate text-fg">{f.text}</span>{f.formula && <span className="max-w-[40%] truncate font-mono text-2xs text-fg-subtle">{f.formula}</span>}
          </button>
        ))}
        {query && !found.length && <div className="p-3 text-center text-xs text-fg-subtle">Nothing found.</div>}
        {found.length > 300 && <div className="p-2 text-center text-2xs text-fg-subtle">Showing the first 300 of {found.length}. Replace all changes every one.</div>}
      </div>
      <p className="mt-2 text-2xs text-fg-subtle">A cell that shows the result of a formula is changed only with "In formulas" on, which edits the formula text.</p>
    </Modal>
  );
}

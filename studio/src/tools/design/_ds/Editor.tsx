/** Design Studio's editor: state, undo, keyboard, autosave and the layout around the canvas. */
import * as React from 'react';
import { toast } from 'sonner';
import { Button, Icon, IconButton } from '~/components/ui';
import { cn } from '~/lib/util';
import {
  addEls, addPage, alignEls, cloneEls, commit, deletePage, distributeEls, duplicatePage, groupEls, history, mkImage, movePage,
  patchEls, redo, removeEls, reorder, undo, ungroupEls, updatePage, type Align, type Design, type El, type History, type Page, type ZMove,
} from './model';
import { fitText, renderPage } from './render';
import { loadFont, loadFonts } from './fonts';
import { saveDesign } from './storage';
import { applyBrand as brandApply, loadBrand, recolourTheme, saveBrand, usedColours, type Brand } from './brand';
import { cutOutAsset, filtered, readPicture, screenUrl, withAsset } from './images';
import { Canvas, type CanvasApi } from './Canvas';
import { Inspector, fontsMenu, type InspectorActions } from './Inspector';
import { PANELS, PanelBody, type PanelId, type PanelProps } from './Panels';
import { BulkDialog, ExportDialog, RenameField, ResizeDialog } from './Dialogs';
import { Thumb } from './ui';

/** Copied elements, kept across designs while the app is open. */
let clipboard: { els: El[]; assets: Design['assets'] } | null = null;
const LAYOUT_KEYS = ['text', 'font', 'size', 'weight', 'italic', 'lineHeight', 'letterSpacing', 'upper', 'curve', 'w'];

export default function Editor({ initial, onHome, narrow, onChange }: { initial: Design; onHome: (d: Design) => void; narrow: boolean; onChange?: (d: Design) => void }) {
  const [h, setH] = React.useState<History>(() => history(initial));
  const d = h.present;
  const [pageId, setPageId] = React.useState(initial.pages[0].id);
  const page = d.pages.find((p) => p.id === pageId) ?? d.pages[0];
  const [sel, setSelRaw] = React.useState<string[]>([]);
  const [zoom, setZoom] = React.useState(0.5);
  const [panel, setPanel] = React.useState<PanelId | null>(narrow ? null : 'elements');
  const [sheet, setSheet] = React.useState<'inspector' | null>(null);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [grid, setGrid] = React.useState(false);
  const [rulers, setRulers] = React.useState(!narrow);
  const [snap, setSnap] = React.useState(true);
  const [dlg, setDlg] = React.useState<'export' | 'resize' | 'bulk' | null>(null);
  const [brand, setBrandState] = React.useState<Brand | null>(() => loadBrand());
  const [extraFonts, setExtraFonts] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(true);
  const last = React.useRef<{ key: string; t: number }>({ key: '', t: 0 });
  const canvasApi = React.useRef<CanvasApi | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const pictureTarget = React.useRef<string | null>(null);

  const setSel = React.useCallback((ids: string[]) => { setSelRaw(ids); if (!ids.length) setEditing(null); }, []);
  const selEls = page.els.filter((e) => sel.includes(e.id));

  /** Record a change; the same control changed again within a moment is one undo step. */
  const apply = React.useCallback((next: Design | ((d: Design) => Design), key?: string) => {
    const now = Date.now(), merge = !!key && last.current.key === key && now - last.current.t < 1200;
    last.current = { key: key ?? '', t: now };
    setH((cur) => commit(cur, typeof next === 'function' ? next(cur.present) : next, merge));
  }, []);
  const pageOp = (fn: (p: Page) => Page, key?: string) => apply((cur) => updatePage(cur, page.id, fn), key);

  // Fonts: load what the design uses, then fit text boxes to the real fonts.
  const refit = React.useCallback(() => setH((cur) => {
    let changed = false;
    const pages = cur.present.pages.map((p) => ({ ...p, els: p.els.map((e) => { if (e.type !== 'text') return e; const f = fitText(e); if (f !== e) changed = true; return f; }) }));
    return changed ? { ...cur, present: { ...cur.present, pages } } : cur;
  }), []);
  React.useEffect(() => { loadFonts(initial).then(refit); }, [initial, refit]);

  // The tab keeps the design it shows, to save it to a collection.
  React.useEffect(() => { onChange?.(d); }, [d, onChange]);
  // Autosave on this device.
  React.useEffect(() => {
    setSaved(false);
    const t = setTimeout(() => { saveDesign(d).then(() => setSaved(true), (e) => toast.error((e as Error).message)); }, 700);
    return () => clearTimeout(t);
  }, [d]);

  const swatches = React.useMemo(() => [...new Set([...(brand?.colors ?? []), ...usedColours(d)])].slice(0, 12), [d, brand]);
  const assetUrl = React.useCallback((id: string) => screenUrl(id, d.assets[id]), [d.assets]);

  /* ---------- operations ---------- */
  const add = React.useCallback((els: El[], assets?: Design['assets']) => {
    apply((cur) => updatePage(assets ? { ...cur, assets: { ...cur.assets, ...assets } } : cur, page.id, (p) => addEls(p, els)));
    setSel(els.map((e) => e.id));
    const fonts = els.filter((e) => e.type === 'text');
    if (fonts.length) Promise.all(fonts.map((e) => e.type === 'text' && loadFont(e.font, e.weight))).then(refit);
    if (narrow) setPanel(null);
  }, [apply, page.id, setSel, refit, narrow]);

  const patch: InspectorActions['patch'] = (pt, key) => {
    let fontLoad: Promise<unknown> | null = null;
    pageOp((p) => patchEls(p, sel, (e) => {
      const change = typeof pt === 'function' ? pt(e) : pt;
      let n = { ...e, ...change } as El;
      if (n.type === 'text') {
        if (Object.keys(change).some((k) => LAYOUT_KEYS.includes(k))) n = fitText(n);
        if ('font' in change || 'weight' in change) fontLoad = loadFont(n.font, n.weight);
      }
      return n;
    }), key);
    if (fontLoad) (fontLoad as Promise<unknown>).then(refit);
  };

  const pickPictures = (target: string | null = null) => { pictureTarget.current = target; fileInput.current?.click(); };
  const placePictures = async (files: File[], at?: { x: number; y: number }, onto?: string | null) => {
    try {
      for (const [i, f] of files.entries()) {
        const a = await readPicture(f);
        const frame = i === 0 && onto ? page.els.find((e) => e.id === onto && e.type === 'image') : undefined;
        const { id } = withAsset({ ...d, assets: {} }, a);
        if (frame) {
          apply((cur) => updatePage({ ...cur, assets: { ...cur.assets, [id]: a } }, page.id, (p) => patchEls(p, [frame.id], { asset: id, nw: a.w, nh: a.h, original: undefined, filter: undefined, posX: 50, posY: 50, zoom: 1 })));
          setSel([frame.id]);
        } else {
          const k = Math.min((d.w * 0.6) / (a.w ?? 1), (d.h * 0.6) / (a.h ?? 1)), w = (a.w ?? 100) * k, hh = (a.h ?? 100) * k;
          const x = (at?.x ?? d.w / 2) - w / 2 + i * 24, y = (at?.y ?? d.h / 2) - hh / 2 + i * 24;
          add([mkImage(x, y, w, hh, { asset: id, nw: a.w, nh: a.h, name: f.name })], { [id]: a });
        }
      }
    } catch (e) { toast.error((e as Error).message); }
  };
  const addPicture = (assetId: string) => {
    const a = d.assets[assetId];
    if (!a) return;
    const frame = selEls.length === 1 && selEls[0].type === 'image' ? selEls[0] : null;
    if (frame) { pageOp((p) => patchEls(p, [frame.id], { asset: assetId, nw: a.w, nh: a.h, original: undefined, filter: undefined })); return; }
    const k = Math.min((d.w * 0.6) / (a.w ?? 1), (d.h * 0.6) / (a.h ?? 1)), w = (a.w ?? 100) * k, hh = (a.h ?? 100) * k;
    add([mkImage(d.w / 2 - w / 2, d.h / 2 - hh / 2, w, hh, { asset: assetId, nw: a.w, nh: a.h })]);
  };

  const duplicate = () => { if (!selEls.length) return; add(cloneEls(selEls)); };
  const remove = () => { if (!sel.length) return; pageOp((p) => removeEls(p, sel)); setSel([]); };
  const copy = (cut = false) => {
    if (!selEls.length) return;
    const used = new Set(selEls.flatMap((e) => (e.type === 'image' ? [e.asset, e.original].filter((x): x is string => !!x) : [])));
    clipboard = { els: JSON.parse(JSON.stringify(selEls)), assets: Object.fromEntries(Object.entries(d.assets).filter(([k]) => used.has(k))) };
    if (cut) remove();
  };
  const paste = () => { if (clipboard) add(cloneEls(clipboard.els, 24, 24), clipboard.assets); };
  const align = (a: Align) => pageOp((p) => alignEls(p, sel, a, d));
  const z = (m: ZMove) => pageOp((p) => reorder(p, sel, m));

  const actions: InspectorActions = {
    patch, duplicate, remove, align, z,
    pagePatch: (pt, key) => pageOp((p) => ({ ...p, ...pt }), key),
    group: () => pageOp((p) => groupEls(p, sel)),
    ungroup: () => pageOp((p) => ungroupEls(p, sel)),
    distribute: (axis) => pageOp((p) => distributeEls(p, sel, axis)),
    replacePicture: (id) => pickPictures(id),
    openResize: () => setDlg('resize'),
    fontsMenu: [...fontsMenu(), ...extraFonts.map((f) => ({ id: `local:${f}`, label: `${f} · this device` }))],
    filter: async (id, f) => {
      const el = page.els.find((e) => e.id === id);
      if (el?.type !== 'image' || !el.asset) return;
      const src = el.original ?? el.asset;
      setBusy('filter');
      try {
        if (f === 'none') { pageOp((p) => patchEls(p, [id], { asset: src, original: undefined, filter: undefined })); return; }
        const out = await filtered(d.assets[src], f);
        const { id: aid } = withAsset({ ...d, assets: {} }, out);
        apply((cur) => updatePage({ ...cur, assets: { ...cur.assets, [aid]: out } }, page.id, (p) => patchEls(p, [id], { asset: aid, original: src, filter: f })));
      } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
    },
    cutOut: async (id) => {
      const el = page.els.find((e) => e.id === id);
      if (el?.type !== 'image' || !el.asset) return;
      setBusy('cutout');
      try {
        const { asset, how } = await cutOutAsset(d.assets[el.asset]);
        const { id: aid } = withAsset({ ...d, assets: {} }, asset);
        apply((cur) => updatePage({ ...cur, assets: { ...cur.assets, [aid]: asset } }, page.id, (p) => patchEls(p, [id], { asset: aid, nw: asset.w, nh: asset.h, original: undefined, filter: undefined })));
        toast.success(how === 'model' ? 'Background removed.' : 'Plain background removed on this device.');
      } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
    },
    code: async (id, value, kind, color) => {
      try {
        const { codeMarkup } = await import('./elements');
        const m = await codeMarkup(kind, value, color);
        pageOp((p) => patchEls(p, [id], (e) => {
          const w = e.w, h = kind === 'qr' ? w : (w * m.vh) / m.vw;
          return { value, kind, color, ...m, h: e.type === 'code' && e.kind === kind ? e.h : h };
        }), 'code');
      } catch (e) { toast.error((e as Error).message); }
    },
  };

  const setBrand = (b: Brand) => { setBrandState(b); try { saveBrand(b); } catch (e) { toast.error((e as Error).message); } };
  const panelProps: PanelProps = {
    design: d, add, colors: d.theme ?? brand?.colors ?? swatches,
    openTemplate: (nd) => { saveDesign(d).catch(() => undefined); setH(history(nd)); setPageId(nd.pages[0].id); setSel([]); loadFonts(nd).then(refit); },
    recolour: (theme) => apply((cur) => recolourTheme(cur, theme)),
    pickPictures: () => pickPictures(null), addPicture,
    brand, setBrand, extraFonts, setExtraFonts,
    applyBrand: () => {
      if (!brand) { toast.message('Set your colours and fonts in the brand kit first.'); setBrand({ ...loadBrandOrDefault() }); return; }
      apply((cur) => brandApply(cur, brand));
      Promise.all([loadFont(brand.headFont, 700), loadFont(brand.bodyFont, 400)]).then(refit);
      toast.success('Brand applied. Undo puts the old colours and fonts back.');
    },
    insertLogo: () => {
      const l = brand?.logo;
      if (!l) return;
      const a = { mime: l.mime, data: l.data, w: l.w, h: l.h };
      const { id } = withAsset({ ...d, assets: {} }, a);
      const w = d.w * 0.25, hh = (w * l.h) / l.w;
      add([mkImage(d.w - w - d.w * 0.05, d.h * 0.05, w, hh, { asset: id, nw: l.w, nh: l.h, name: 'Logo' })], { [id]: a });
    },
  };

  /* ---------- keyboard ---------- */
  const keys = React.useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (dlg || t?.closest('input,textarea,select,[contenteditable],[role="dialog"],[role="listbox"]')) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (mod && k === 'z') { stop(); setH((c) => (e.shiftKey ? redo(c) : undo(c))); return; }
    if (mod && k === 'y') { stop(); setH(redo); return; }
    if (mod && k === 'c') { stop(); copy(); return; }
    if (mod && k === 'x') { stop(); copy(true); return; }
    if (mod && k === 'v') { if (clipboard) { stop(); paste(); } return; }
    if (mod && k === 'd') { stop(); duplicate(); return; }
    if (mod && k === 'g') { stop(); pageOp((p) => (e.shiftKey ? ungroupEls(p, sel) : groupEls(p, sel))); return; }
    if (mod && k === 'a') { stop(); setSel(page.els.filter((x) => !x.hidden && !x.locked).map((x) => x.id)); return; }
    if (mod && k === '0') { stop(); canvasApi.current?.zoomToFit(); return; }
    if (mod && (k === '=' || k === '+')) { stop(); setZoom((z0) => Math.min(6, z0 * 1.2)); return; }
    if (mod && k === '-') { stop(); setZoom((z0) => Math.max(0.05, z0 / 1.2)); return; }
    if (k === 'delete' || k === 'backspace') { if (sel.length) { stop(); remove(); } return; }
    if (k === 'escape') { setSel([]); return; }
    if (k === 'enter' && selEls.length === 1 && selEls[0].type === 'text') { stop(); setEditing(selEls[0].id); return; }
    if (k === '[' || k === ']') { stop(); z(mod ? (k === '[' ? 'back' : 'front') : (k === '[' ? 'backward' : 'forward')); return; }
    const step = e.shiftKey ? 10 : 1;
    const nudge: Record<string, [number, number]> = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };
    if (nudge[k] && sel.length) { stop(); const [dx, dy] = nudge[k]; pageOp((p) => patchEls(p, sel, (x) => (x.locked ? {} : { x: x.x + dx, y: x.y + dy })), 'nudge'); }
  };
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest('input,textarea')) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) { e.preventDefault(); placePicturesRef.current(files); }
    };
    window.addEventListener('keydown', on);
    window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', on); window.removeEventListener('paste', onPaste); };
  }, []);
  const placePicturesRef = React.useRef(placePictures);
  placePicturesRef.current = placePictures;

  const pageIndex = d.pages.indexOf(page);
  const goHome = () => { saveDesign(d).catch(() => undefined); onHome(d); };

  const inspector = <Inspector design={d} page={page} sel={selEls} a={actions} swatches={swatches} busy={busy} />;
  const canvas = <Canvas design={d} page={page} zoom={zoom} setZoom={setZoom} sel={sel} setSel={setSel}
    change={(next, merge) => setH((cur) => commit(cur, updatePage(cur.present, page.id, () => next), merge))}
    assetUrl={assetUrl} grid={grid} rulers={rulers} snap={snap} editing={editing} setEditing={setEditing}
    onDropFiles={(files, at, onto) => placePictures(files, at, onto)} narrow={narrow} apiRef={canvasApi} />;

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel" data-testid="ds-editor">
      <input ref={fileInput} type="file" accept="image/*" multiple className="sr-only" aria-hidden tabIndex={-1}
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) placePictures(f, undefined, pictureTarget.current); }} />
      <div className="flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-2 scroll-thin">
        <IconButton label="All designs" icon="House" onClick={goHome} />
        <RenameField value={d.name} onChange={(name) => apply({ ...d, name })} />
        <span className="hidden text-[10px] text-fg-subtle sm:inline" aria-live="polite">{saved ? 'Saved on this device' : 'Saving…'}</span>
        <div className="mx-1 h-5 w-px bg-line" />
        <IconButton label="Undo" keys="Ctrl+Z" icon="Undo2" disabled={!h.past.length} onClick={() => setH(undo)} />
        <IconButton label="Redo" keys="Ctrl+Shift+Z" icon="Redo2" disabled={!h.future.length} onClick={() => setH(redo)} />
        <div className="mx-1 h-5 w-px bg-line" />
        <IconButton label="Zoom out" icon="ZoomOut" onClick={() => setZoom((z0) => Math.max(0.05, z0 / 1.2))} />
        <button type="button" className="w-11 text-center text-[11px] text-fg-muted hover:text-fg" onClick={() => canvasApi.current?.zoomToFit()} title="Fit to window (Ctrl+0)">{Math.round(zoom * 100)}%</button>
        <IconButton label="Zoom in" icon="ZoomIn" onClick={() => setZoom((z0) => Math.min(6, z0 * 1.2))} />
        {!narrow && <>
          <IconButton label="Rulers" icon="Ruler" active={rulers} onClick={() => setRulers(!rulers)} />
          <IconButton label="Grid" icon="Grid3x3" active={grid} onClick={() => setGrid(!grid)} />
          <IconButton label="Snap to guides" icon="Magnet" active={snap} onClick={() => setSnap(!snap)} />
        </>}
        <div className="flex-1" />
        <Button onClick={() => setDlg('resize')} title="Magic resize: this design at another size"><span className="hidden sm:inline">Resize</span><span className="sm:hidden">Size</span></Button>
        <Button onClick={() => setDlg('bulk')} title="One design per row of a sheet">Bulk</Button>
        <Button variant="primary" onClick={() => setDlg('export')} data-testid="ds-download">Download</Button>
      </div>
      <div className="flex min-h-0 flex-1">
        {!narrow && <nav className="flex w-14 shrink-0 flex-col items-center gap-1 border-r border-line py-2" aria-label="Panels">
          {PANELS.map((x) => <button key={x.id} type="button" onClick={() => setPanel(panel === x.id ? null : x.id)} aria-pressed={panel === x.id}
            className={cn('flex w-12 flex-col items-center gap-0.5 rounded-md py-1.5 text-[10px]', panel === x.id ? 'bg-accent/10 text-accent' : 'text-fg-muted hover:bg-hover hover:text-fg')}>
            <IconFor name={x.icon} />{x.label}</button>)}
        </nav>}
        {!narrow && panel && <aside className="w-72 shrink-0 overflow-y-auto border-r border-line scroll-thin" aria-label={PANELS.find((x) => x.id === panel)?.label}><PanelBody id={panel} p={panelProps} /></aside>}
        <div className="flex min-w-0 flex-1 flex-col">
          {canvas}
          <PageStrip design={d} current={page.id} assetUrl={assetUrl} narrow={narrow}
            select={(id) => { setPageId(id); setSel([]); }}
            add={() => { const nd = addPage(d, page.id); apply(nd); setPageId(nd.pages[pageIndex + 1].id); setSel([]); }}
            duplicate={() => { const nd = duplicatePage(d, page.id); apply(nd); setPageId(nd.pages[pageIndex + 1].id); setSel([]); }}
            remove={() => { if (d.pages.length < 2) return; const i = d.pages.indexOf(page); apply((cur) => deletePage(cur, page.id)); setPageId(d.pages[i === 0 ? 1 : i - 1].id); setSel([]); }}
            move={(by) => apply((cur) => movePage(cur, page.id, by))} />
        </div>
        {!narrow && <aside className="w-64 shrink-0 overflow-y-auto border-l border-line scroll-thin" aria-label="Properties">{inspector}</aside>}
      </div>
      {narrow && <>
        <nav className="flex h-14 shrink-0 items-stretch justify-around border-t border-line bg-panel" aria-label="Panels">
          {PANELS.map((x) => <button key={x.id} type="button" onClick={() => { setSheet(null); setPanel(panel === x.id ? null : x.id); }}
            className={cn('flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px]', panel === x.id ? 'text-accent' : 'text-fg-muted')}><IconFor name={x.icon} />{x.label}</button>)}
          <button type="button" onClick={() => { setPanel(null); setSheet(sheet ? null : 'inspector'); }} className={cn('flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px]', sheet ? 'text-accent' : 'text-fg-muted')} data-testid="ds-edit-sheet">
            <IconFor name="SlidersHorizontal" />{sel.length ? 'Edit' : 'Page'}</button>
        </nav>
        {(panel || sheet) && <BottomSheet title={panel ? PANELS.find((x) => x.id === panel)!.label : sel.length ? 'Edit' : 'Page'} onClose={() => { setPanel(null); setSheet(null); }}>
          {panel ? <PanelBody id={panel} p={panelProps} /> : inspector}
        </BottomSheet>}
      </>}
      {dlg === 'export' && <ExportDialog open onOpenChange={(v) => !v && setDlg(null)} design={d} pageIndex={pageIndex} />}
      {dlg === 'resize' && <ResizeDialog open onOpenChange={(v) => !v && setDlg(null)} design={d} onResized={(nd, isCopy) => {
        if (isCopy) { saveDesign(d).catch(() => undefined); setH(history(nd)); setPageId(nd.pages[0].id); setSel([]); toast.success('Resized copy made. The original is in Recent designs.'); }
        else { apply(nd); setPageId(nd.pages[Math.max(0, pageIndex)]?.id ?? nd.pages[0].id); setSel([]); }
        loadFonts(nd).then(refit);
      }} />}
      {dlg === 'bulk' && <BulkDialog open onOpenChange={(v) => !v && setDlg(null)} design={d} />}
    </div>
  );
}

const loadBrandOrDefault = (): Brand => loadBrand() ?? { colors: ['#4f46e5', '#0f172a', '#f59e0b', '#111827', '#ffffff'], headFont: 'montserrat', bodyFont: 'inter' };

const IconFor = ({ name }: { name: string }) => <Icon name={name} size={17} strokeWidth={1.75} />;

function BottomSheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-14 z-[70] flex max-h-[58vh] flex-col rounded-t-2xl border-t border-line bg-panel shadow-pop" role="dialog" aria-label={title} data-testid="ds-sheet">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
        <span className="mx-auto h-1 w-10 rounded-full bg-line-strong" aria-hidden />
        <span className="absolute left-4 text-[13px] font-semibold">{title}</span>
        <IconButton label="Close" icon="X" onClick={onClose} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-thin">{children}</div>
    </div>
  );
}

function PageStrip({ design, current, select, add, duplicate, remove, move, assetUrl, narrow }: {
  design: Design; current: string; select: (id: string) => void; add: () => void; duplicate: () => void; remove: () => void; move: (by: number) => void;
  assetUrl: (id: string) => string | undefined; narrow: boolean }) {
  const max = narrow ? 44 : 64;
  return (
    <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-t border-line bg-panel px-2 py-1.5 scroll-thin" data-testid="ds-pages" aria-label="Pages">
      {design.pages.map((p, i) => (
        <button key={p.id} type="button" onClick={() => select(p.id)} aria-label={`Page ${i + 1}`} aria-current={p.id === current}
          className={cn('relative shrink-0 rounded p-0.5', p.id === current ? 'ring-2 ring-accent' : 'ring-1 ring-transparent hover:ring-line-strong')}>
          <PageThumb design={design} page={p} max={max} assetUrl={assetUrl} />
          <span className="absolute bottom-0.5 left-1 rounded bg-black/50 px-1 text-[9px] text-white">{i + 1}</span>
        </button>
      ))}
      <div className="flex shrink-0 items-center gap-0.5">
        <IconButton label="Add page" icon="Plus" onClick={add} />
        <IconButton label="Duplicate page" icon="CopyPlus" onClick={duplicate} />
        <IconButton label="Move page left" icon="ChevronLeft" onClick={() => move(-1)} disabled={design.pages[0]?.id === current} />
        <IconButton label="Move page right" icon="ChevronRight" onClick={() => move(1)} disabled={design.pages[design.pages.length - 1]?.id === current} />
        <IconButton label="Delete page" icon="Trash2" onClick={remove} disabled={design.pages.length < 2} />
      </div>
    </div>
  );
}

const PageThumb = React.memo(function PageThumb({ design, page, max, assetUrl }: { design: Design; page: Page; max: number; assetUrl: (id: string) => string | undefined }) {
  const svg = React.useMemo(() => renderPage(design, page, { prefix: `pg${page.id}`, frames: true, asset: assetUrl }), [page, design.w, design.h, assetUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Thumb svg={svg} w={design.w} h={design.h} max={max} />;
});


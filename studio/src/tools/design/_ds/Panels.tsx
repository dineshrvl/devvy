/** The left-hand panels: templates, elements, text, icons, pictures and the brand kit. */
import * as React from 'react';
import { toast } from 'sonner';
import { Button, Icon, Segmented, Select, TextInput } from '~/components/ui';
import { cn } from '~/lib/util';
import { mkIcon, mkImage, mkLine, mkShape, mkText, type Design, type El, type IconNode } from './model';
import { SHAPES, renderPage, shapePath } from './render';
import { FONTS, canUseDeviceFonts, deviceFonts, fontStack, loadFont } from './fonts';
import { EMOJI, ILLUSTRATIONS, loadIcons, mkChart, mkCode, mkTable, searchIcons } from './elements';
import { BRAND_SLOTS, DEFAULT_BRAND, type Brand } from './brand';
import { ColorField, Field, Thumb } from './ui';
import type { Template, Theme } from './templates';

export type PanelId = 'templates' | 'elements' | 'text' | 'icons' | 'uploads' | 'brand';
export const PANELS: { id: PanelId; label: string; icon: string }[] = [
  { id: 'templates', label: 'Templates', icon: 'LayoutTemplate' },
  { id: 'elements', label: 'Elements', icon: 'Shapes' },
  { id: 'text', label: 'Text', icon: 'Type' },
  { id: 'icons', label: 'Icons', icon: 'FaceSlightlySmiling' },
  { id: 'uploads', label: 'Pictures', icon: 'Image' },
  { id: 'brand', label: 'Brand', icon: 'Palette' },
];

export interface PanelProps {
  design: Design;
  add: (els: El[]) => void;
  colors: string[];
  openTemplate: (d: Design) => void;
  recolour: (theme: string[]) => void;
  pickPictures: () => void;
  addPicture: (assetId: string) => void;
  brand: Brand | null; setBrand: (b: Brand) => void; applyBrand: () => void; insertLogo: () => void;
  extraFonts: string[]; setExtraFonts: (f: string[]) => void;
}

export function PanelBody({ id, p }: { id: PanelId; p: PanelProps }) {
  switch (id) {
    case 'templates': return <TemplatesPanel p={p} />;
    case 'elements': return <ElementsPanel p={p} />;
    case 'text': return <TextPanel p={p} />;
    case 'icons': return <IconsPanel p={p} />;
    case 'uploads': return <PicturesPanel p={p} />;
    case 'brand': return <BrandPanel p={p} />;
  }
}

/** Centre of the page for an element of a size. */
const mid = (d: Design, w: number, h: number) => ({ x: Math.round(d.w / 2 - w / 2), y: Math.round(d.h / 2 - h / 2) });
const unit = (d: Design) => Math.min(d.w, d.h);

/* ---------- templates ---------- */

type TplMod = typeof import('./templates');
let tplMod: Promise<TplMod> | null = null;
export const templatesModule = () => (tplMod ??= import('./templates'));
const thumbs = new Map<string, { svg: string; w: number; h: number }>();
export function templateThumb(m: TplMod, t: Template) {
  let th = thumbs.get(t.id);
  if (!th) { const d = m.buildTemplate(t); th = { svg: renderPage(d, d.pages[0], { prefix: `tt-${t.id}-`, frames: true }), w: d.w, h: d.h }; thumbs.set(t.id, th); }
  return th;
}

export function TemplateGrid({ onPick, initialCat, max = 150, compact }: { onPick: (d: Design, t: Template) => void; initialCat?: string; max?: number; compact?: boolean }) {
  const [m, setM] = React.useState<TplMod | null>(null);
  const [cat, setCat] = React.useState(initialCat ?? 'All');
  const [q, setQ] = React.useState('');
  React.useEffect(() => { let on = true; templatesModule().then((x) => { if (on) setM(x); }); return () => { on = false; }; }, []);
  React.useEffect(() => { if (initialCat) setCat(initialCat); }, [initialCat]);
  // Load the template fonts so the previews show them (each file once, cached by the browser).
  React.useEffect(() => { if (m) for (const t of m.TEMPLATES) { loadFont(t.fonts[0], 700); loadFont(t.fonts[1], 400); } }, [m]);
  if (!m) return <div className="p-4 text-xs text-fg-muted">Loading templates…</div>;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = m.TEMPLATES.filter((t) => (cat === 'All' || t.cat === cat) && words.every((w) => `${t.name} ${t.cat} ${(t.tags ?? []).join(' ')}`.toLowerCase().includes(w)));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <TextInput aria-label="Search templates" placeholder="Search templates" value={q} onChange={(e) => setQ(e.target.value)} className={compact ? 'w-full' : 'w-56'} />
        {compact
          ? <Select aria-label="Template kind" value={cat} onChange={setCat} choices={['All', ...m.TEMPLATE_CATS].map((c) => ({ value: c, label: c }))} />
          : ['All', ...m.TEMPLATE_CATS].map((c) => <button key={c} type="button" onClick={() => setCat(c)} className={cn('h-6 rounded-full border px-2.5 text-[11px]', cat === c ? 'border-accent bg-accent/10 text-accent' : 'border-line text-fg-muted hover:text-fg')}>{c}</button>)}
      </div>
      <div className={cn('grid gap-3', compact ? 'grid-cols-2' : 'grid-cols-[repeat(auto-fill,minmax(150px,1fr))]')} data-testid="ds-templates">
        {list.slice(0, max).map((t) => {
          const th = templateThumb(m, t);
          return (
            <button key={t.id} type="button" onClick={() => onPick(m.buildTemplate(t), t)} title={`${t.name} · ${t.cat}`}
              className="group flex flex-col items-center gap-1 rounded-lg p-1.5 text-left hover:bg-hover">
              <div className="flex h-[130px] w-full items-center justify-center"><Thumb svg={th.svg} w={th.w} h={th.h} max={compact ? 110 : 130} className="rounded-sm transition-transform group-hover:scale-[1.02]" label={t.name} /></div>
              <span className="w-full truncate text-[11px] text-fg-muted group-hover:text-fg">{t.name}</span>
            </button>
          );
        })}
        {!list.length && <p className="col-span-full p-4 text-xs text-fg-muted">No template matches. Try another word or kind.</p>}
      </div>
    </div>
  );
}

function TemplatesPanel({ p }: { p: PanelProps }) {
  const [m, setM] = React.useState<TplMod | null>(null);
  React.useEffect(() => { templatesModule().then(setM); }, []);
  return (
    <div className="space-y-3 p-3">
      {p.design.theme && m && <div>
        <div className="eyebrow mb-1.5">Colour themes for this design</div>
        <div className="grid grid-cols-4 gap-1.5">
          {Object.entries(m.PALETTES).map(([name, t]: [string, Theme]) => (
            <button key={name} type="button" title={name} aria-label={`Use the ${name} colours`} onClick={() => p.recolour(m.themeList(t))}
              className="flex h-7 overflow-hidden rounded-md ring-1 ring-line hover:ring-accent">
              {[t.bg, t.primary, t.secondary, t.accent].map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}
            </button>
          ))}
        </div>
      </div>}
      <p className="text-[11px] text-fg-subtle">A template opens as a new design; this one stays in Recent designs.</p>
      <TemplateGrid compact onPick={(d) => p.openTemplate(d)} />
    </div>
  );
}

/* ---------- elements ---------- */

function ElementsPanel({ p }: { p: PanelProps }) {
  const d = p.design, u = unit(d), c = p.colors;
  const [code, setCode] = React.useState('https://example.com');
  const [csv, setCsv] = React.useState('Month,Sales\nJan,12\nFeb,19\nMar,15\nApr,24');
  const s = Math.round(u * 0.3);
  const addCode = async (kind: 'qr' | 'barcode') => {
    try { const at = mid(d, s, s); p.add([await mkCode(kind, code, at.x, at.y, s, c[4] ?? '#111827')]); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <div className="space-y-4 p-3">
      <Group title="Shapes">
        <div className="grid grid-cols-5 gap-1.5">
          {SHAPES.map((sh) => (
            <button key={sh.kind} type="button" title={sh.label} aria-label={`Add ${sh.label}`} onClick={() => { const at = mid(d, s, s); p.add([mkShape(sh.kind, at.x, at.y, s, s, c[1] ?? '#6366f1')]); }}
              className="flex aspect-square items-center justify-center rounded-md bg-raised hover:bg-hover">
              <svg viewBox="-2 -2 44 44" className="h-7 w-7"><path d={shapePath(sh.kind, 40, 40, 6)} fill="currentColor" fillRule="evenodd" className="text-fg-muted" /></svg>
            </button>
          ))}
        </div>
      </Group>
      <Group title="Lines and arrows">
        <div className="grid grid-cols-4 gap-1.5">
          {([['Line', 'none', 'none', 0], ['Arrow', 'none', 'arrow', 0], ['Both ends', 'arrow', 'arrow', 0], ['Dashed', 'none', 'none', 3]] as const).map(([lab, st, en, dash]) => (
            <button key={lab} type="button" onClick={() => { const w = Math.round(u * 0.4); const at = mid(d, w, 0); p.add([mkLine(at.x, at.y, w, c[4] ?? '#111827', Math.max(2, Math.round(u / 200)), { start: st, end: en, stroke: { color: c[4] ?? '#111827', width: Math.max(2, Math.round(u / 200)), ...(dash ? { dash } : {}) } })]); }}
              className="h-9 rounded-md bg-raised text-[11px] text-fg-muted hover:bg-hover hover:text-fg">{lab}</button>
          ))}
        </div>
      </Group>
      <Group title="Picture frames">
        <div className="grid grid-cols-5 gap-1.5">
          {(['rect', 'ellipse', 'arch', 'blob', 'star', 'heart', 'hexagon', 'diamond', 'triangle', 'speech'] as const).map((k) => (
            <button key={k} type="button" aria-label={`Add a ${k} picture frame`} title="Picture frame: drop a picture on it" onClick={() => { const at = mid(d, s, s); p.add([mkImage(at.x, at.y, s, s, { mask: k, name: 'Picture frame' })]); }}
              className="flex aspect-square items-center justify-center rounded-md bg-raised hover:bg-hover">
              <svg viewBox="-2 -2 44 44" className="h-7 w-7"><path d={shapePath(k, 40, 40, 6)} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" className="text-fg-muted" /></svg>
            </button>
          ))}
        </div>
      </Group>
      <Group title="Illustrations">
        <div className="grid grid-cols-4 gap-1.5">
          {ILLUSTRATIONS.map((il) => {
            const preview = il.make(0, 0, 40, c);
            const svg = renderPage({ w: 40, h: 40, assets: {} }, { id: 'x', bg: 'none', els: preview }, { prefix: `il${il.id}`, transparent: true });
            return <button key={il.id} type="button" title={il.label} aria-label={`Add ${il.label}`} onClick={() => { const at = mid(d, s, s); const g = `g${Date.now()}`; p.add(il.make(at.x, at.y, s, c).map((e) => ({ ...e, group: g }))); }}
              className="flex aspect-square items-center justify-center rounded-md bg-raised p-1.5 hover:bg-hover [&>div>svg]:h-full [&>div>svg]:w-full"><div className="h-8 w-8" dangerouslySetInnerHTML={{ __html: svg }} /></button>;
          })}
        </div>
      </Group>
      <Group title="QR code and barcode">
        <TextInput aria-label="Code content" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Link or text" />
        <div className="flex gap-1.5"><Button onClick={() => addCode('qr')}>Add QR code</Button><Button onClick={() => addCode('barcode')}>Add barcode</Button></div>
      </Group>
      <Group title="Table or chart from CSV">
        <textarea aria-label="CSV data" value={csv} onChange={(e) => setCsv(e.target.value)} rows={5} className="w-full rounded-md border border-line bg-raised p-2 font-mono text-[11px]" />
        <div className="flex flex-wrap gap-1.5">
          <Button onClick={() => { try { const w = Math.round(d.w * 0.7); const t = mkTable(csv, 0, 0, w, c[4], c[1]); const at = mid(d, t.w, t.h); p.add([{ ...t, ...at }]); } catch (e) { toast.error((e as Error).message); } }}>Add table</Button>
          {(['column', 'line', 'pie'] as const).map((k) => <Button key={k} onClick={() => { try { const w = Math.round(u * 0.7), h = Math.round(w * 0.62), at = mid(d, w, h); const ch = mkChart(csv, at.x, at.y, w, h, c.length ? c.slice(1) : ['#6366f1'], k); if (!ch.data.length) throw new Error('No numbers found: use "label,value" lines.'); p.add([ch]); } catch (e) { toast.error((e as Error).message); } }}>{k === 'column' ? 'Bar chart' : k === 'line' ? 'Line chart' : 'Pie chart'}</Button>)}
        </div>
      </Group>
      <Group title="Emoji">
        <div className="grid grid-cols-8 gap-0.5">
          {EMOJI.map((em) => <button key={em} type="button" aria-label={`Add ${em}`} onClick={() => { const sz = Math.round(u * 0.15); const at = mid(d, sz * 1.3, sz * 1.25); p.add([mkText(em, at.x, at.y, Math.round(sz * 1.3), sz, { font: 'system-sans', align: 'center', name: 'Emoji' })]); }}
            className="rounded p-0.5 text-lg hover:bg-hover">{em}</button>)}
        </div>
      </Group>
    </div>
  );
}
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><div className="eyebrow">{title}</div>{children}</div>;
}

/* ---------- text ---------- */

function TextPanel({ p }: { p: PanelProps }) {
  const d = p.design, u = unit(d), c = p.colors, dark = c[4] ?? '#111827';
  const head = p.brand?.headFont ?? 'montserrat', body = p.brand?.bodyFont ?? 'inter';
  const addText = (text: string, size: number, extra: Parameters<typeof mkText>[5] = {}) => {
    const w = Math.round(Math.min(d.w * 0.8, Math.max(size * text.length * 0.6, size * 4)));
    const at = mid(d, w, size * 1.3);
    p.add([mkText(text, at.x, at.y, w, size, { color: dark, ...extra })]);
  };
  const styles: { label: string; make: () => void; preview: React.CSSProperties }[] = [
    { label: 'Add a heading', make: () => addText('Add a heading', Math.round(u * 0.09), { font: head, weight: 700, align: 'center' }), preview: { fontFamily: fontStack(head), fontWeight: 700, fontSize: 20 } },
    { label: 'Add a subheading', make: () => addText('Add a subheading', Math.round(u * 0.055), { font: head, weight: 700, align: 'center' }), preview: { fontFamily: fontStack(head), fontWeight: 700, fontSize: 15 } },
    { label: 'Add body text', make: () => addText('Add a little bit of body text', Math.round(u * 0.035), { font: body, align: 'center', lineHeight: 1.4 }), preview: { fontFamily: fontStack(body), fontSize: 12 } },
    { label: 'OUTLINED TITLE', make: () => addText('OUTLINED', Math.round(u * 0.12), { font: 'anton', color: '#ffffff', outline: { color: dark, width: Math.round(u / 160) }, align: 'center' }), preview: { fontFamily: fontStack('anton'), fontSize: 20, color: '#fff', WebkitTextStroke: `1px ${dark}` } },
    { label: 'Highlighted label', make: () => addText('Highlighted label', Math.round(u * 0.045), { font: body, weight: 700, highlight: c[3] ?? '#fde047', align: 'center' }), preview: { fontWeight: 700, background: c[3] ?? '#fde047', padding: '0 4px' } },
    { label: 'Curved text', make: () => addText('CURVED TEXT AROUND A CIRCLE', Math.round(u * 0.05), { font: head, weight: 700, curve: 60, align: 'center', letterSpacing: 0.1 }), preview: { fontWeight: 700, letterSpacing: '0.1em' } },
    { label: 'Script accent', make: () => addText('with love', Math.round(u * 0.08), { font: 'great-vibes', color: c[1] ?? dark, align: 'center' }), preview: { fontFamily: fontStack('great-vibes'), fontSize: 22 } },
    { label: 'S P A C E D', make: () => addText('SPACED CAPS', Math.round(u * 0.035), { font: body, weight: 700, letterSpacing: 0.35, align: 'center' }), preview: { letterSpacing: '0.35em', fontWeight: 700, fontSize: 11 } },
  ];
  React.useEffect(() => { for (const f of [head, body, 'anton', 'great-vibes']) loadFont(f, 700); }, [head, body]);
  return (
    <div className="space-y-2 p-3">
      {styles.map((s) => <button key={s.label} type="button" onClick={s.make} className="flex h-12 w-full items-center justify-center overflow-hidden rounded-md bg-raised px-2 text-fg hover:bg-hover" style={s.preview}>{s.label}</button>)}
      <FontsBlock p={p} />
    </div>
  );
}

function FontsBlock({ p }: { p: PanelProps }) {
  const [busy, setBusy] = React.useState(false);
  return (
    <div className="space-y-1.5 pt-2">
      <div className="eyebrow">Fonts</div>
      <p className="text-[11px] text-fg-subtle">{FONTS.filter((f) => f.cat !== 'system').length} free fonts are built in. Pick one for a text box in the panel on the right.</p>
      {canUseDeviceFonts() && <Button disabled={busy} onClick={async () => {
        setBusy(true);
        try { const list = await deviceFonts(); p.setExtraFonts(list); toast.success(`${list.length} fonts from this device added to the font list.`); } catch { toast.error('The browser did not allow access to this device\'s fonts.'); } finally { setBusy(false); }
      }}>Use fonts on this device</Button>}
      {p.extraFonts.length > 0 && <p className="text-[11px] text-fg-subtle">{p.extraFonts.length} device fonts are in the list. They are not built into exported files, so a PDF draws them as pictures.</p>}
    </div>
  );
}

/* ---------- icons ---------- */

function IconsPanel({ p }: { p: PanelProps }) {
  const [q, setQ] = React.useState('');
  const [filled, setFilled] = React.useState(false);
  const [set, setSet] = React.useState<Record<string, IconNode[]> | null>(null);
  React.useEffect(() => { let on = true; setSet(null); loadIcons(filled).then((s) => { if (on) setSet(s); }); return () => { on = false; }; }, [filled]);
  const names = React.useMemo(() => (set ? Object.keys(set) : []), [set]);
  const hits = React.useMemo(() => searchIcons(names, q, 180), [names, q]);
  const d = p.design, s = Math.round(unit(d) * 0.2), color = p.colors[1] ?? '#111827';
  return (
    <div className="space-y-2 p-3">
      <TextInput aria-label="Search icons" placeholder="Search icons: heart, phone, cake…" value={q} onChange={(e) => setQ(e.target.value)} />
      <Segmented as="radio" aria-label="Icon style" value={filled ? 'filled' : 'outline'} onChange={(v) => setFilled(v === 'filled')} items={[{ value: 'outline', label: 'Outline' }, { value: 'filled', label: 'Filled' }]} />
      {!set ? <p className="text-xs text-fg-muted">Loading icons…</p> : (
        <div className="grid grid-cols-6 gap-1" data-testid="ds-icons">
          {hits.map((n) => (
            <button key={n} type="button" title={n} aria-label={`Add icon ${n}`} onClick={() => { const at = mid(d, s, s); p.add([mkIcon(n, set[n], at.x, at.y, s, color, filled ? { fill: true } : {})]); }}
              className="flex aspect-square items-center justify-center rounded-md text-fg-muted hover:bg-hover hover:text-fg">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                dangerouslySetInnerHTML={{ __html: set[n].map(([tag, at]) => `<${tag} ${Object.entries(at).map(([k, v]) => `${k}="${String(v).replace(/"/g, '&quot;')}"`).join(' ')}/>`).join('') }} />
            </button>
          ))}
          {!hits.length && <p className="col-span-full text-xs text-fg-muted">No icon matches.</p>}
        </div>
      )}
      <p className="text-[11px] text-fg-subtle">Tabler Icons, MIT licence: {names.length.toLocaleString()} icons.</p>
    </div>
  );
}

/* ---------- pictures ---------- */

function PicturesPanel({ p }: { p: PanelProps }) {
  const assets = Object.entries(p.design.assets).filter(([id]) => !id.startsWith('bulk-'));
  return (
    <div className="space-y-2 p-3">
      <Button variant="primary" className="w-full" onClick={p.pickPictures}><Icon name="Upload" size={13} /> Add pictures</Button>
      <p className="text-[11px] text-fg-subtle">Or drop pictures on the page. Drop one on a picture frame to fill it. Pictures stay on this device.</p>
      <div className="grid grid-cols-3 gap-1.5">
        {assets.map(([id, a]) => (
          <button key={id} type="button" aria-label="Add this picture" onClick={() => p.addPicture(id)} className="aspect-square overflow-hidden rounded-md bg-raised ring-1 ring-line hover:ring-accent">
            <img src={a.data} alt="" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- brand ---------- */

function BrandPanel({ p }: { p: PanelProps }) {
  const b = p.brand ?? DEFAULT_BRAND;
  const [base, setBase] = React.useState(b.colors[0]);
  const fontChoices = [...FONTS.map((f) => ({ value: f.id, label: f.family })), ...p.extraFonts.map((f) => ({ value: `local:${f}`, label: `${f} (this device)` }))];
  const fromColour = async (rule: 'analogous' | 'complementary' | 'triadic' | 'split') => {
    const { buildPalette } = await import('~/tools/design/colour');
    const pal = await buildPalette(base, rule, 'oklch', 5);
    p.setBrand({ ...b, colors: [pal[0].hex, pal[1]?.hex ?? b.colors[1], pal[2]?.hex ?? b.colors[2], b.colors[3], b.colors[4]] });
  };
  const fromLogo = async () => {
    if (!b.logo) return;
    const { medianCut } = await import('~/tools/design/colour');
    const bmp = await createImageBitmap(await (await fetch(b.logo.data)).blob());
    const cv = document.createElement('canvas'); cv.width = 96; cv.height = Math.max(1, Math.round((96 * bmp.height) / bmp.width));
    const ctx = cv.getContext('2d')!; ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    const data = ctx.getImageData(0, 0, cv.width, cv.height).data, opaque: number[] = [];
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) opaque.push(data[i], data[i + 1], data[i + 2], 255);
    const sw = medianCut(opaque, 6).filter((x) => { const l = (0.299 * x.r + 0.587 * x.g + 0.114 * x.b) / 255; return l > 0.08 && l < 0.92; });
    if (!sw.length) { toast.error('The logo has no clear colours to use.'); return; }
    p.setBrand({ ...b, colors: [sw[0].hex, sw[1]?.hex ?? b.colors[1], sw[2]?.hex ?? b.colors[2], b.colors[3], b.colors[4]] });
  };
  return (
    <div className="space-y-3 p-3" data-testid="ds-brand">
      <p className="text-[11px] text-fg-subtle">Your brand kit is kept on this device and used by every design.</p>
      <div className="space-y-1.5">
        {BRAND_SLOTS.map((slot, i) => <Field key={slot} label={slot}><ColorField label={`Brand ${slot.toLowerCase()} colour`} value={b.colors[i] ?? '#000000'} onChange={(c) => p.setBrand({ ...b, colors: b.colors.map((x, j) => (j === i ? c : x)) })} /></Field>)}
      </div>
      <div className="space-y-1.5 rounded-md border border-line p-2">
        <div className="text-[11px] text-fg-muted">Palette from a colour (Colour Palettes)</div>
        <div className="flex items-center gap-1.5"><input type="color" aria-label="Base colour" value={base} onChange={(e) => setBase(e.target.value)} className="h-7 w-8 rounded border border-line" />
          <Select aria-label="Harmony" value="" onChange={(v) => v && fromColour(v as 'analogous')} choices={[{ value: '', label: 'Choose a harmony…' }, { value: 'analogous', label: 'Analogous' }, { value: 'complementary', label: 'Complementary' }, { value: 'split', label: 'Split complementary' }, { value: 'triadic', label: 'Triadic' }]} /></div>
        {b.logo && <Button onClick={fromLogo}>Colours from my logo</Button>}
      </div>
      <Field label="Headings"><Select aria-label="Heading font" value={b.headFont} onChange={(v) => p.setBrand({ ...b, headFont: v })} choices={fontChoices} /></Field>
      <Field label="Body"><Select aria-label="Body font" value={b.bodyFont} onChange={(v) => p.setBrand({ ...b, bodyFont: v })} choices={fontChoices} /></Field>
      <div className="space-y-1.5">
        <div className="text-[11px] text-fg-muted">Logo</div>
        {b.logo ? <div className="flex items-center gap-2"><img src={b.logo.data} alt="Brand logo" className="h-12 w-12 rounded object-contain ring-1 ring-line" /><Button onClick={p.insertLogo}>Add to page</Button><Button variant="ghost" onClick={() => p.setBrand({ ...b, logo: undefined })}>Remove</Button></div> : null}
        <label className="inline-flex h-7 cursor-pointer items-center rounded-md border border-line bg-raised px-2.5 text-xs hover:bg-hover">
          {b.logo ? 'Change logo' : 'Upload logo'}
          <input type="file" accept="image/*" className="sr-only" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            try { const { readPicture } = await import('./images'); const a = await readPicture(f); p.setBrand({ ...b, logo: { data: a.data, mime: a.mime, w: a.w ?? 512, h: a.h ?? 512 } }); } catch (x) { toast.error((x as Error).message); }
          }} />
        </label>
      </div>
      <Button variant="primary" className="w-full" onClick={p.applyBrand} data-testid="ds-apply-brand">Apply brand to this design</Button>
      <p className="text-[11px] text-fg-subtle">Recolours the design with your colours and sets headings and body text to your fonts. Undo puts it back.</p>
    </div>
  );
}

/** The properties panel: what the selected elements look like, or the page when nothing is selected. */
import * as React from 'react';
import { Button, IconButton, Select, Switch } from '~/components/ui';
import { cn } from '~/lib/util';
import { FONTS, fontInfo } from './fonts';
import { SHAPES, solid } from './render';
import { FILTERS } from './images';
import { ColorField, Field, FillField, Num, Range, Section } from './ui';
import type { Align, ChartEl, CodeEl, Design, El, ImageEl, LineEl, Page, ShapeEl, ShapeKind, TableEl, TextEl, ZMove } from './model';

export interface InspectorActions {
  patch: (p: Partial<El> | ((e: El) => Partial<El>), key: string) => void;
  pagePatch: (p: Partial<Page>, key: string) => void;
  duplicate: () => void; remove: () => void; group: () => void; ungroup: () => void;
  align: (a: Align) => void; distribute: (axis: 'h' | 'v') => void; z: (m: ZMove) => void;
  filter: (id: string, f: string) => void; cutOut: (id: string) => void; replacePicture: (id: string) => void;
  code: (id: string, value: string, kind: CodeEl['kind'], color: string) => void;
  openResize: () => void;
  fontsMenu: { id: string; label: string }[];
}

const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
const MASKS: ShapeKind[] = ['rect', 'ellipse', 'arch', 'blob', 'star', 'heart', 'hexagon', 'diamond', 'triangle', 'pentagon', 'burst', 'speech', 'parallelogram'];

export function Inspector({ design, page, sel, a, swatches, busy }: { design: Design; page: Page; sel: El[]; a: InspectorActions; swatches: string[]; busy: string | null }) {
  if (!sel.length) return <PageProps design={design} page={page} a={a} swatches={swatches} />;
  const one = sel.length === 1 ? sel[0] : null;
  const grouped = sel.some((e) => e.group);
  const locked = sel.some((e) => e.locked);
  return (
    <div data-testid="ds-inspector">
      <Section title={one ? label(one) : `${sel.length} elements`} right={
        <div className="flex">
          <IconButton label={locked ? 'Unlock' : 'Lock'} icon={locked ? 'Lock' : 'LockOpen'} active={locked} onClick={() => a.patch({ locked: !locked }, 'lock')} />
          <IconButton label="Duplicate (Ctrl+D)" icon="Copy" onClick={a.duplicate} />
          <IconButton label="Delete (Del)" icon="Trash2" onClick={a.remove} />
        </div>}>
        <div className="flex flex-wrap gap-0.5">
          <IconButton label="Align left" icon="AlignStartVertical" onClick={() => a.align('left')} />
          <IconButton label="Align centre" icon="AlignCenterVertical" onClick={() => a.align('hcenter')} />
          <IconButton label="Align right" icon="AlignEndVertical" onClick={() => a.align('right')} />
          <IconButton label="Align top" icon="AlignStartHorizontal" onClick={() => a.align('top')} />
          <IconButton label="Align middle" icon="AlignCenterHorizontal" onClick={() => a.align('vcenter')} />
          <IconButton label="Align bottom" icon="AlignEndHorizontal" onClick={() => a.align('bottom')} />
          {sel.length >= 3 && <>
            <IconButton label="Distribute horizontally" icon="AlignHorizontalSpaceAround" onClick={() => a.distribute('h')} />
            <IconButton label="Distribute vertically" icon="AlignVerticalSpaceAround" onClick={() => a.distribute('v')} />
          </>}
        </div>
        <div className="flex flex-wrap gap-0.5">
          <IconButton label="Bring to front" icon="BringToFront" onClick={() => a.z('front')} />
          <IconButton label="Forward (])" icon="ArrowUp" onClick={() => a.z('forward')} />
          <IconButton label="Backward ([)" icon="ArrowDown" onClick={() => a.z('backward')} />
          <IconButton label="Send to back" icon="SendToBack" onClick={() => a.z('back')} />
          <IconButton label="Flip horizontally" icon="MoveHorizontal" onClick={() => a.patch((e) => ({ flipX: !e.flipX }), 'flipx')} />
          <IconButton label="Flip vertically" icon="MoveVertical" onClick={() => a.patch((e) => ({ flipY: !e.flipY }), 'flipy')} />
          {sel.length > 1 && !grouped && <Button onClick={a.group}>Group</Button>}
          {grouped && <Button onClick={a.ungroup}>Ungroup</Button>}
        </div>
      </Section>
      {one && <Section title="Position">
        <div className="grid grid-cols-2 gap-1.5">
          <Field label="X"><Num label="X" value={one.x} onChange={(v) => a.patch({ x: v }, 'x')} unit="px" /></Field>
          <Field label="Y"><Num label="Y" value={one.y} onChange={(v) => a.patch({ y: v }, 'y')} unit="px" /></Field>
          <Field label="Width"><Num label="Width" value={one.w} min={1} onChange={(v) => a.patch({ w: v }, 'w')} unit="px" /></Field>
          {one.type !== 'text' && one.type !== 'line' && <Field label="Height"><Num label="Height" value={one.h} min={1} onChange={(v) => a.patch({ h: v }, 'h')} unit="px" /></Field>}
          <Field label="Rotate"><Num label="Rotation" value={one.rot} min={-360} max={360} onChange={(v) => a.patch({ rot: ((v % 360) + 360) % 360 }, 'rot')} unit="°" /></Field>
        </div>
      </Section>}
      {one?.type === 'text' && <TextProps e={one} a={a} swatches={swatches} />}
      {one?.type === 'shape' && <ShapeProps e={one} a={a} swatches={swatches} />}
      {one?.type === 'line' && <LineProps e={one} a={a} swatches={swatches} />}
      {one?.type === 'icon' && <Section title="Icon">
        <Field label="Colour"><ColorField label="Icon colour" value={one.color} onChange={(c) => a.patch({ color: c }, 'icolor')} swatches={swatches} /></Field>
        {!one.fill && <Field label="Line width"><Range label="Icon line width" min={0.5} max={4} step={0.25} value={one.strokeWidth} onChange={(v) => a.patch({ strokeWidth: v }, 'isw')} /></Field>}
      </Section>}
      {one?.type === 'image' && <ImageProps e={one} a={a} swatches={swatches} busy={busy} />}
      {one?.type === 'code' && <CodeProps e={one} a={a} swatches={swatches} />}
      {one?.type === 'table' && <TableProps e={one} a={a} swatches={swatches} />}
      {one?.type === 'chart' && <ChartProps e={one} a={a} swatches={swatches} />}
      <Section title="Effects">
        <Field label="Opacity"><Range label="Opacity" min={0} max={100} value={Math.round((sel[0].opacity ?? 1) * 100)} onChange={(v) => a.patch({ opacity: v / 100 }, 'opacity')} /></Field>
        <Field label="Blend"><Select aria-label="Blend mode" value={sel[0].blend ?? 'normal'} onChange={(v) => a.patch({ blend: v }, 'blend')} choices={BLENDS.map((b) => ({ value: b, label: b.replace('-', ' ') }))} /></Field>
        <Field label="Shadow"><Switch checked={!!sel[0].shadow} onChange={(on) => a.patch({ shadow: on ? { x: 0, y: 8, blur: 24, color: 'rgba(0,0,0,0.35)' } : undefined }, 'shadow')} /></Field>
        {sel[0].shadow && <>
          <div className="grid grid-cols-3 gap-1.5">
            <Num label="Shadow X" value={sel[0].shadow.x} onChange={(v) => a.patch((e) => ({ shadow: { ...e.shadow!, x: v } }), 'shx')} unit="x" />
            <Num label="Shadow Y" value={sel[0].shadow.y} onChange={(v) => a.patch((e) => ({ shadow: { ...e.shadow!, y: v } }), 'shy')} unit="y" />
            <Num label="Shadow blur" value={sel[0].shadow.blur} min={0} onChange={(v) => a.patch((e) => ({ shadow: { ...e.shadow!, blur: v } }), 'shb')} unit="blur" />
          </div>
          <ColorField label="Shadow colour" value={sel[0].shadow.color} onChange={(c) => a.patch((e) => ({ shadow: { ...e.shadow!, color: c } }), 'shc')} swatches={swatches} />
        </>}
      </Section>
      {one && (one.type === 'text' || one.type === 'image' || one.type === 'code') && <Section title="Bulk create">
        <Field label="Column"><input aria-label="Fill from column" value={one.bind ?? ''} placeholder="Column name" onChange={(e) => a.patch({ bind: e.target.value || undefined }, 'bind')}
          className="h-7 w-full rounded-md border border-line bg-raised px-2 text-xs" /></Field>
        <p className="text-[11px] text-fg-subtle">{one.type === 'text' ? 'Filled from this column of the sheet, or write {{Column}} in the text.' : one.type === 'image' ? 'The cell holds a picture file name; choose the pictures when you run Bulk create.' : 'Each row\'s value is encoded.'}</p>
      </Section>}
    </div>
  );
}

const label = (e: El) => ({ text: 'Text', shape: 'Shape', line: 'Line', icon: 'Icon', image: e.type === 'image' && !e.asset ? 'Picture frame' : 'Picture', code: 'Code', table: 'Table', chart: 'Chart' })[e.type];

function TextProps({ e, a, swatches }: { e: TextEl; a: InspectorActions; swatches: string[] }) {
  const info = fontInfo(e.font);
  return (
    <Section title="Text">
      <textarea aria-label="Text" value={e.text} onChange={(ev) => a.patch({ text: ev.target.value }, 'text')} rows={3}
        className="w-full resize-y rounded-md border border-line bg-raised p-2 text-xs text-fg focus:border-accent/60 focus:outline-none" />
      <Field label="Font"><Select aria-label="Font" value={e.font} onChange={(v) => a.patch({ font: v }, 'font')} choices={a.fontsMenu.some((f) => f.id === e.font) ? a.fontsMenu.map((f) => ({ value: f.id, label: f.label })) : [{ value: e.font, label: info.family }, ...a.fontsMenu.map((f) => ({ value: f.id, label: f.label }))]} /></Field>
      <div className="grid grid-cols-2 gap-1.5">
        <Num label="Font size" value={e.size} min={4} max={2000} onChange={(v) => a.patch({ size: v }, 'size')} unit="px" />
        <Select aria-label="Weight" value={String(e.weight >= 600 ? 700 : 400)} onChange={(v) => a.patch({ weight: Number(v) }, 'weight')} choices={[{ value: '400', label: 'Regular' }, { value: '700', label: 'Bold' }]} />
      </div>
      <div className="flex flex-wrap items-center gap-0.5">
        {(['left', 'center', 'right'] as const).map((al) => <IconButton key={al} label={`Align ${al}`} icon={al === 'left' ? 'TextAlignStart' : al === 'center' ? 'TextAlignCenter' : 'TextAlignEnd'} active={e.align === al} onClick={() => a.patch({ align: al }, 'align')} />)}
        <IconButton label="Italic" icon="Italic" active={!!e.italic} onClick={() => a.patch({ italic: !e.italic }, 'italic')} />
        <IconButton label="Underline" icon="Underline" active={!!e.underline} onClick={() => a.patch({ underline: !e.underline }, 'underline')} />
        <IconButton label="Upper case" icon="CaseUpper" active={!!e.upper} onClick={() => a.patch({ upper: !e.upper }, 'upper')} />
      </div>
      <FillField label="Text colour" value={e.color} onChange={(c) => a.patch({ color: c }, 'tcolor')} swatches={swatches} />
      <Field label="Spacing"><Range label="Letter spacing" min={-0.1} max={0.6} step={0.01} value={e.letterSpacing} onChange={(v) => a.patch({ letterSpacing: v }, 'ls')} /></Field>
      <Field label="Line height"><Range label="Line height" min={0.7} max={2.5} step={0.05} value={e.lineHeight} onChange={(v) => a.patch({ lineHeight: v }, 'lh')} /></Field>
      <Field label="Curve"><Range label="Curve" min={-100} max={100} value={e.curve ?? 0} onChange={(v) => a.patch({ curve: v || undefined }, 'curve')} /></Field>
      <Field label="Outline"><Switch checked={!!e.outline} onChange={(on) => a.patch({ outline: on ? { color: '#000000', width: Math.max(1, Math.round(e.size / 20)) } : undefined }, 'outline')} /></Field>
      {e.outline && <div className="grid grid-cols-[1fr_80px] gap-1.5">
        <ColorField label="Outline colour" value={e.outline.color} onChange={(c) => a.patch({ outline: { ...e.outline!, color: c } }, 'oc')} swatches={swatches} />
        <Num label="Outline width" value={e.outline.width} min={0} onChange={(v) => a.patch({ outline: { ...e.outline!, width: v } }, 'ow')} unit="px" />
      </div>}
      <Field label="Highlight"><Switch checked={!!e.highlight} onChange={(on) => a.patch({ highlight: on ? '#fde047' : undefined }, 'hl')} /></Field>
      {e.highlight && <ColorField label="Highlight colour" value={e.highlight} onChange={(c) => a.patch({ highlight: c }, 'hlc')} swatches={swatches} />}
    </Section>
  );
}

function ShapeProps({ e, a, swatches }: { e: ShapeEl; a: InspectorActions; swatches: string[] }) {
  return (
    <Section title="Shape">
      <Field label="Shape"><Select aria-label="Shape" value={e.shape} onChange={(v) => a.patch({ shape: v as ShapeKind }, 'shape')} choices={SHAPES.map((s) => ({ value: s.kind, label: s.label }))} /></Field>
      <FillField value={e.fill === 'none' ? '#ffffff' : e.fill} onChange={(f) => a.patch({ fill: f }, 'fill')} swatches={swatches} />
      <Field label="No fill"><Switch checked={e.fill === 'none'} onChange={(on) => a.patch({ fill: on ? 'none' : solid(swatches[0] ?? '#6366f1') }, 'nofill')} /></Field>
      {e.shape === 'rect' && <Field label="Corners"><Range label="Corner radius" min={0} max={Math.round(Math.min(e.w, e.h) / 2)} value={e.radius ?? 0} onChange={(v) => a.patch({ radius: v }, 'radius')} /></Field>}
      <StrokeFields value={e.stroke} onChange={(s) => a.patch({ stroke: s }, 'stroke')} swatches={swatches} />
    </Section>
  );
}

function StrokeFields({ value, onChange, swatches }: { value?: { color: string; width: number; dash?: number }; onChange: (s: { color: string; width: number; dash?: number } | undefined) => void; swatches: string[] }) {
  return (<>
    <Field label="Border"><Switch checked={!!value} onChange={(on) => onChange(on ? { color: '#111827', width: 4 } : undefined)} /></Field>
    {value && <>
      <div className="grid grid-cols-[1fr_80px] gap-1.5">
        <ColorField label="Border colour" value={value.color} onChange={(c) => onChange({ ...value, color: c })} swatches={swatches} />
        <Num label="Border width" value={value.width} min={0} onChange={(v) => onChange({ ...value, width: v })} unit="px" />
      </div>
      <Field label="Style"><Select aria-label="Border style" value={String(value.dash ?? 0)} onChange={(v) => onChange({ ...value, dash: Number(v) || undefined })} choices={[{ value: '0', label: 'Solid' }, { value: '1', label: 'Dotted' }, { value: '3', label: 'Dashed' }]} /></Field>
    </>}
  </>);
}

function LineProps({ e, a, swatches }: { e: LineEl; a: InspectorActions; swatches: string[] }) {
  const ends = [{ value: 'none', label: 'None' }, { value: 'arrow', label: 'Arrow' }, { value: 'dot', label: 'Dot' }];
  return (
    <Section title="Line">
      <ColorField label="Line colour" value={e.stroke.color} onChange={(c) => a.patch({ stroke: { ...e.stroke, color: c } }, 'lc')} swatches={swatches} />
      <Field label="Width"><Range label="Line width" min={1} max={40} value={e.stroke.width} onChange={(v) => a.patch((x) => ({ stroke: { ...(x as LineEl).stroke, width: v }, h: Math.max(v * 3, 12), y: x.y + x.h / 2 - Math.max(v * 3, 12) / 2 }), 'lw')} /></Field>
      <Field label="Style"><Select aria-label="Line style" value={String(e.stroke.dash ?? 0)} onChange={(v) => a.patch({ stroke: { ...e.stroke, dash: Number(v) || undefined } }, 'ld')} choices={[{ value: '0', label: 'Solid' }, { value: '1', label: 'Dotted' }, { value: '3', label: 'Dashed' }]} /></Field>
      <div className="grid grid-cols-2 gap-1.5">
        <Select aria-label="Start" value={e.start ?? 'none'} onChange={(v) => a.patch({ start: v as LineEl['start'] }, 'ls')} choices={ends.map((x) => ({ ...x, label: `Start: ${x.label}` }))} />
        <Select aria-label="End" value={e.end ?? 'none'} onChange={(v) => a.patch({ end: v as LineEl['end'] }, 'le')} choices={ends.map((x) => ({ ...x, label: `End: ${x.label}` }))} />
      </div>
    </Section>
  );
}

function ImageProps({ e, a, swatches, busy }: { e: ImageEl; a: InspectorActions; swatches: string[]; busy: string | null }) {
  return (
    <Section title={e.asset ? 'Picture' : 'Picture frame'}>
      <div className="flex flex-wrap gap-1.5">
        <Button onClick={() => a.replacePicture(e.id)}>{e.asset ? 'Replace picture' : 'Choose picture'}</Button>
        {e.asset && <Button disabled={!!busy} onClick={() => a.cutOut(e.id)}>{busy === 'cutout' ? 'Removing…' : 'Remove background'}</Button>}
        {e.asset && <Button onClick={() => a.patch({ asset: undefined, original: undefined, filter: undefined }, 'clear')}>Empty frame</Button>}
      </div>
      <Field label="Mask"><Select aria-label="Mask shape" value={e.mask} onChange={(v) => a.patch({ mask: v as ShapeKind }, 'mask')} choices={MASKS.map((k) => ({ value: k, label: SHAPES.find((s) => s.kind === k)?.label ?? k }))} /></Field>
      {e.mask === 'rect' && <Field label="Corners"><Range label="Corner radius" min={0} max={Math.round(Math.min(e.w, e.h) / 2)} value={e.radius ?? 0} onChange={(v) => a.patch({ radius: v }, 'iradius')} /></Field>}
      {e.asset && <>
        <Field label="Zoom"><Range label="Crop zoom" min={1} max={4} step={0.05} value={e.zoom} onChange={(v) => a.patch({ zoom: v }, 'zoom')} /></Field>
        <Field label="Across"><Range label="Crop across" min={0} max={100} value={e.posX} onChange={(v) => a.patch({ posX: v }, 'posx')} /></Field>
        <Field label="Down"><Range label="Crop down" min={0} max={100} value={e.posY} onChange={(v) => a.patch({ posY: v }, 'posy')} /></Field>
        <div>
          <div className="mb-1 text-[11px] text-fg-muted">Filter</div>
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => <button key={f.id} type="button" disabled={!!busy} onClick={() => a.filter(e.id, f.id)}
              className={cn('rounded-md border px-2 py-0.5 text-[11px]', (e.filter ?? 'none') === f.id ? 'border-accent bg-accent/10 text-accent' : 'border-line text-fg-muted hover:text-fg')}>{f.label}</button>)}
          </div>
        </div>
      </>}
      <StrokeFields value={e.stroke} onChange={(s) => a.patch({ stroke: s }, 'istroke')} swatches={swatches} />
    </Section>
  );
}

function CodeProps({ e, a, swatches }: { e: CodeEl; a: InspectorActions; swatches: string[] }) {
  const [value, setValue] = React.useState(e.value);
  React.useEffect(() => setValue(e.value), [e.value]);
  return (
    <Section title={e.kind === 'qr' ? 'QR code' : 'Barcode'}>
      <Field label="Type"><Select aria-label="Code type" value={e.kind} onChange={(v) => a.code(e.id, value, v as CodeEl['kind'], e.color)} choices={[{ value: 'qr', label: 'QR code' }, { value: 'barcode', label: 'Barcode (Code 128)' }]} /></Field>
      <textarea aria-label="Code content" value={value} rows={2} onChange={(ev) => setValue(ev.target.value)} onBlur={() => value !== e.value && a.code(e.id, value, e.kind, e.color)}
        className="w-full rounded-md border border-line bg-raised p-2 text-xs" placeholder="https://example.com" />
      <ColorField label="Code colour" value={e.color} onChange={(c) => a.code(e.id, value, e.kind, c)} swatches={swatches} />
      <ColorField label="Code background" value={e.bg} onChange={(c) => a.patch({ bg: c }, 'cbg')} swatches={['#ffffff', ...swatches]} />
      <p className="text-[11px] text-fg-subtle">More styles, Wi-Fi and contact codes: the QR & Barcodes screen.</p>
    </Section>
  );
}

const csvOf = (rows: string[][]) => rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
function TableProps({ e, a, swatches }: { e: TableEl; a: InspectorActions; swatches: string[] }) {
  const [src, setSrc] = React.useState(csvOf(e.rows));
  React.useEffect(() => setSrc(csvOf(e.rows)), [e.rows]);
  return (
    <Section title="Table">
      <textarea aria-label="Table data (CSV)" value={src} rows={5} onChange={(ev) => setSrc(ev.target.value)}
        onBlur={async () => { const { parseCsv } = await import('./elements'); a.patch({ rows: parseCsv(src) }, 'rows'); }}
        className="w-full rounded-md border border-line bg-raised p-2 font-mono text-[11px]" />
      <Field label="Header row"><Switch checked={e.header} onChange={(v) => a.patch({ header: v }, 'theader')} /></Field>
      <Field label="Text size"><Num label="Table text size" value={e.size} min={6} onChange={(v) => a.patch({ size: v }, 'tsize')} unit="px" /></Field>
      <Field label="Text"><ColorField label="Table text colour" value={e.color} onChange={(c) => a.patch({ color: c }, 'tcol')} swatches={swatches} /></Field>
      <Field label="Header"><ColorField label="Header fill" value={e.headFill} onChange={(c) => a.patch({ headFill: c }, 'thf')} swatches={swatches} /></Field>
      <Field label="Lines"><ColorField label="Line colour" value={e.lineColor} onChange={(c) => a.patch({ lineColor: c }, 'tlc')} swatches={swatches} /></Field>
    </Section>
  );
}

function ChartProps({ e, a, swatches }: { e: ChartEl; a: InspectorActions; swatches: string[] }) {
  const [src, setSrc] = React.useState(e.data.map((d) => `${d.label},${d.value}`).join('\n'));
  const [err, setErr] = React.useState('');
  return (
    <Section title="Chart">
      <Field label="Type"><Select aria-label="Chart type" value={e.chart} onChange={(v) => a.patch({ chart: v as ChartEl['chart'] }, 'ctype')} choices={[{ value: 'column', label: 'Columns' }, { value: 'line', label: 'Line' }, { value: 'pie', label: 'Pie' }, { value: 'donut', label: 'Donut' }]} /></Field>
      <textarea aria-label="Chart data (CSV)" value={src} rows={5} onChange={(ev) => setSrc(ev.target.value)}
        onBlur={async () => { try { const { chartData } = await import('./elements'); a.patch({ data: chartData(src) }, 'cdata'); setErr(''); } catch (x) { setErr((x as Error).message); } }}
        className="w-full rounded-md border border-line bg-raised p-2 font-mono text-[11px]" placeholder={'Label,Value\nMon,12\nTue,18'} />
      {err && <p className="text-[11px] text-danger">{err}</p>}
      <Field label="Values"><Switch checked={e.showValues} onChange={(v) => a.patch({ showValues: v }, 'cvals')} /></Field>
      <Field label="Colour"><ColorField label="Chart colour" value={e.colors[0] ?? '#6366f1'} onChange={(c) => a.patch({ colors: [c, ...e.colors.slice(1)] }, 'cc')} swatches={swatches} /></Field>
      <Field label="Labels"><ColorField label="Label colour" value={e.color} onChange={(c) => a.patch({ color: c }, 'clab')} swatches={swatches} /></Field>
      {swatches.length > 1 && <Button onClick={() => a.patch({ colors: swatches.slice(0, 6) }, 'cpal')}>Use design colours</Button>}
    </Section>
  );
}

function PageProps({ design, page, a, swatches }: { design: Design; page: Page; a: InspectorActions; swatches: string[] }) {
  return (
    <div data-testid="ds-inspector">
      <Section title="Page">
        <div className="text-xs text-fg-muted">{design.w} × {design.h} px · page {design.pages.indexOf(page) + 1} of {design.pages.length}</div>
        <Button onClick={a.openResize}>Resize design…</Button>
      </Section>
      <Section title="Background">
        <FillField label="Background" value={page.bg} onChange={(f) => a.pagePatch({ bg: f }, 'bg')} swatches={swatches} />
      </Section>
      <Section title="Slideshow">
        <Field label="Show for"><Num label="Page duration" value={page.dur ?? 2} min={0.2} max={60} step={0.5} onChange={(v) => a.pagePatch({ dur: v }, 'dur')} unit="s" /></Field>
        <p className="text-[11px] text-fg-subtle">How long this page shows in a GIF or MP4 download.</p>
      </Section>
      <Section title="Tips">
        <p className="text-[11px] leading-relaxed text-fg-subtle">Click to select, Shift-click for more, or drag a box on empty space. Double-click text to type. Hold Alt while dragging to turn snapping off.</p>
      </Section>
    </div>
  );
}

export const fontsMenu = () => FONTS.map((f) => ({ id: f.id, label: `${f.family}${f.cat === 'system' ? '' : ` · ${f.cat}`}` }));

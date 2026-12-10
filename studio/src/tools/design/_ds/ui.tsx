/** Small form pieces for Design Studio's panels. */
import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { IconButton, Select, Segmented } from '~/components/ui';
import { cn } from '~/lib/util';
import type { Fill, GradientFill } from './model';

export function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="border-b border-line px-3 py-2.5">
      <div className="mb-2 flex items-center justify-between"><h3 className="eyebrow">{title}</h3>{right}</div>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  const id = React.useId();
  const child = React.isValidElement(children) ? React.cloneElement(children as React.ReactElement<{ id?: string }>, { id }) : children;
  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
      <label htmlFor={id} className="w-[72px] shrink-0 text-[11px] text-fg-muted">{label}</label>
      <div className="min-w-0 flex-1">{child}</div>
    </div>
  );
}

/** A number box that commits on change, with an optional unit. */
export function Num({ value, onChange, min, max, step = 1, unit, id, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; id?: string; label?: string }) {
  const [text, setText] = React.useState(String(round(value)));
  React.useEffect(() => { setText(String(round(value))); }, [value]);
  const commit = (s: string) => {
    const v = Number(s);
    if (!Number.isFinite(v)) { setText(String(round(value))); return; }
    onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)));
  };
  return (
    <div className="relative">
      <input id={id} aria-label={label} type="number" inputMode="decimal" value={text} step={step} min={min} max={max}
        onChange={(e) => { setText(e.target.value); if (e.target.value !== '' && e.target.value !== '-') commit(e.target.value); }}
        onBlur={(e) => commit(e.target.value)}
        className="h-7 w-full rounded-md border border-line bg-raised px-2 pr-6 text-xs text-fg hover:border-line-strong focus:border-accent/60 focus:outline-none" />
      {unit && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-fg-subtle">{unit}</span>}
    </div>
  );
}
const round = (v: number) => Math.round(v * 100) / 100;

export function Range({ value, onChange, min, max, step = 1, id, label }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; id?: string; label?: string }) {
  return (
    <div className="flex items-center gap-2">
      <input id={id} aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-1 min-w-0 flex-1 accent-[rgb(var(--accent))]" />
      <span className="w-9 text-right font-mono text-[10px] text-fg-muted">{round(value)}</span>
    </div>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;
export const toHex6 = (c: string) => {
  const s = c.trim();
  if (HEX.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return `#${[...s.slice(1)].map((x) => x + x).join('')}`.toLowerCase();
  const m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (m) { const [r, g, b] = m[1].split(/[ ,/]+/).map(Number); return `#${[r, g, b].map((v) => Math.round(v || 0).toString(16).padStart(2, '0')).join('')}`; }
  return '#000000';
};

/** A colour: a swatch that opens the system picker, the hex value, and the design's own colours to pick from. */
export function ColorField({ value, onChange, swatches = [], id, label }: { value: string; onChange: (v: string) => void; swatches?: string[]; id?: string; label?: string }) {
  const [text, setText] = React.useState(value);
  React.useEffect(() => setText(value), [value]);
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5">
        <input type="color" aria-label={label ? `${label} picker` : 'Colour picker'} value={toHex6(value)} onChange={(e) => onChange(e.target.value)}
          className="h-7 w-8 shrink-0 cursor-pointer rounded-md border border-line bg-raised p-0.5" />
        <input id={id} aria-label={label} value={text} onChange={(e) => { setText(e.target.value); if (HEX.test(e.target.value) || /^rgba?\(/.test(e.target.value)) onChange(e.target.value); }}
          className="h-7 min-w-0 flex-1 rounded-md border border-line bg-raised px-2 font-mono text-[11px] text-fg focus:border-accent/60 focus:outline-none" spellCheck={false} />
      </div>
      {swatches.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {swatches.slice(0, 12).map((c) => (
            <button key={c} type="button" title={c} aria-label={`Use ${c}`} onClick={() => onChange(c)}
              className={cn('h-4 w-4 rounded-sm border border-line-strong', toHex6(c) === toHex6(value) && 'ring-2 ring-accent')} style={{ background: c }} />
          ))}
        </div>
      )}
    </div>
  );
}

/** A fill: solid colour, or a linear or radial gradient of two colours. */
export function FillField({ value, onChange, swatches, label = 'Fill' }: { value: Fill; onChange: (f: Fill) => void; swatches?: string[]; label?: string }) {
  const kind = typeof value === 'string' ? 'solid' : value.type;
  const g: GradientFill = typeof value === 'string' ? { type: 'linear', angle: 135, stops: [{ offset: 0, color: value }, { offset: 1, color: '#ffffff' }] } : value;
  return (
    <div className="space-y-2">
      <Segmented as="radio" aria-label={`${label} type`} value={kind} items={[{ value: 'solid', label: 'Solid' }, { value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }]}
        onChange={(k) => onChange(k === 'solid' ? g.stops[0].color : { ...g, type: k as 'linear' | 'radial' })} />
      {kind === 'solid'
        ? <ColorField label={label} value={value as string} onChange={onChange} swatches={swatches} />
        : (<>
          <ColorField label={`${label} start`} value={g.stops[0].color} onChange={(c) => onChange({ ...g, stops: [{ ...g.stops[0], color: c }, ...g.stops.slice(1)] })} swatches={swatches} />
          <ColorField label={`${label} end`} value={g.stops[g.stops.length - 1].color} onChange={(c) => onChange({ ...g, stops: [...g.stops.slice(0, -1), { ...g.stops[g.stops.length - 1], color: c }] })} swatches={swatches} />
          {kind === 'linear' && <Field label="Angle"><Range label="Gradient angle" min={0} max={360} value={g.angle ?? 180} onChange={(a) => onChange({ ...g, angle: a })} /></Field>}
        </>)}
    </div>
  );
}

export function Choice<T extends string>({ value, onChange, choices, label }: { value: T; onChange: (v: T) => void; choices: { value: T; label: string }[]; label: string }) {
  return <Select aria-label={label} value={value} onChange={(v) => onChange(v as T)} choices={choices} />;
}

export function Modal({ open, onOpenChange, title, children, wide, testId }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; children: React.ReactNode; wide?: boolean; testId?: string }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/40 animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined} data-testid={testId}
          className={cn('fixed left-1/2 top-1/2 z-[81] flex max-h-[90vh] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-panel shadow-pop animate-in fade-in-0 zoom-in-95', wide ? 'w-[min(760px,96vw)]' : 'w-[min(480px,94vw)]')}>
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
            <Dialog.Title className="truncate text-[13px] font-semibold">{title}</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <div className="min-h-0 overflow-auto p-4 scroll-thin">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A small rendered page: an SVG string scaled into a box. */
export function Thumb({ svg, w, h, max = 140, className, label }: { svg: string; w: number; h: number; max?: number; className?: string; label?: string }) {
  const k = Math.min(max / w, max / h);
  return (
    <div role="img" aria-label={label} className={cn('overflow-hidden bg-white shadow-sm ring-1 ring-line [&>svg]:h-full [&>svg]:w-full', className)}
      style={{ width: Math.round(w * k), height: Math.round(h * k) }} dangerouslySetInnerHTML={{ __html: svg }} />
  );
}

import type { OptionSpec, OptValues } from '~/core/types';
import { Select, Switch, TextInput, Segmented, inputCls } from '~/components/ui';
import { cn } from '~/lib/util';

export function Fields({ specs, values, onChange, dense }: {
  specs: OptionSpec[]; values: OptValues; onChange: (id: string, v: any) => void; dense?: boolean }) {
  const visible = specs.filter((s) => !s.showIf || s.showIf(values));
  return (
    <div className={cn('grid gap-x-3 gap-y-3', dense ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2')}>
      {visible.map((s) => <Field key={s.id} spec={s} value={values[s.id]} onChange={(v) => onChange(s.id, v)} wide={!dense} />)}
    </div>
  );
}

function Field({ spec, value, onChange, wide }: { spec: OptionSpec; value: any; onChange: (v: any) => void; wide: boolean }) {
  const id = `opt-${spec.id}`;
  if (spec.kind === 'toggle') {
    return (
      <div className={cn('flex items-start justify-between gap-3', wide && 'sm:col-span-2')}>
        <label htmlFor={id} className="min-w-0 cursor-pointer select-none break-words">
          <div className="text-xs text-fg">{spec.label}</div>
          {spec.help && <div className="text-2xs text-fg-subtle">{spec.help}</div>}
        </label>
        <Switch id={id} checked={!!value} onChange={onChange} />
      </div>
    );
  }
  const span = wide && ((spec.kind === 'text' && spec.multiline) || spec.kind === 'range') ? 'sm:col-span-2' : '';
  return (
    <div className={cn('min-w-0', span)}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        {/* A long label wraps (at spaces, or anywhere in a long word) rather than being cut off. */}
        <label htmlFor={id} className="min-w-0 break-words text-xs text-fg-muted [overflow-wrap:anywhere]">{spec.label}</label>
        {spec.kind === 'range' && <span className="shrink-0 font-mono text-2xs text-fg">{value}{spec.unit ?? ''}</span>}
      </div>
      {spec.kind === 'text' && (spec.multiline
        ? <textarea id={id} value={value ?? ''} placeholder={spec.placeholder} spellCheck={false} rows={3} data-ui="textarea"
            onChange={(e) => onChange(e.target.value)} className={cn(inputCls, 'h-auto resize-y py-1.5 font-mono leading-5')} />
        : <TextInput id={id} value={value ?? ''} placeholder={spec.placeholder} onChange={(e) => onChange(e.target.value)} />)}
      {spec.kind === 'number' && (
        <div className="relative">
          <TextInput id={id} type="number" inputMode="decimal" value={value ?? ''} min={spec.min} max={spec.max} step={spec.step ?? 'any'}
            onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} className={cn('font-mono', spec.unit && 'pr-10')} />
          {spec.unit && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-2xs text-fg-subtle">{spec.unit}</span>}
        </div>
      )}
      {spec.kind === 'range' && (
        <input id={id} type="range" min={spec.min} max={spec.max} step={spec.step ?? 1} value={value ?? spec.min}
          onChange={(e) => onChange(Number(e.target.value))} className="h-7 w-full accent-[rgb(var(--accent))]" />
      )}
      {spec.kind === 'select' && (spec.choices.length <= 3 && spec.choices.every((c) => c.label.length <= 12)
        ? <Segmented id={id} as="radio" value={String(value)} onChange={onChange} items={spec.choices} className="w-full flex-wrap [&>button]:flex-1" />
        : <Select id={id} value={String(value)} onChange={onChange} choices={spec.choices} />)}
      {spec.kind === 'color' && (
        <div className="flex gap-1.5">
          <input id={id} type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)}
            className="h-7 w-9 shrink-0 cursor-pointer rounded-md border border-line bg-raised p-0.5" />
          <TextInput value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="font-mono" aria-label={`${spec.label} hex`} />
        </div>
      )}
      {spec.kind === 'date' && (
        <TextInput id={id} type={spec.withTime ? 'datetime-local' : 'date'} value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="font-mono [color-scheme:dark]" />
      )}
      {spec.help && <div className="mt-1 text-2xs text-fg-subtle">{spec.help}</div>}
    </div>
  );
}

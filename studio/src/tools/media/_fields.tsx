/** Small form fields shared by the audio and video editors. */
import { useEffect, useRef, useState } from 'react';
import { TextInput } from '~/components/ui';
import { parseStamp, stamp } from './_wave';

/** A time field that shows 1:05.250 and accepts seconds or m:ss. */
export function TimeField({ value, onChange, max, label }: { value: number; onChange: (v: number) => void; max: number; label: string }) {
  const [text, setText] = useState(stamp(value));
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(stamp(value)); }, [value]);
  const commit = () => { editing.current = false; const v = parseStamp(text); if (isFinite(v)) onChange(Math.min(max, Math.max(0, v))); else setText(stamp(value)); };
  return (
    <label className="block min-w-0 flex-1">
      <span className="mb-1 block text-xs text-fg-muted">{label}</span>
      <TextInput value={text} className="font-mono" inputMode="decimal" aria-label={label}
        onFocus={() => { editing.current = true; }} onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const step = e.shiftKey ? 1 : 0.01; const v = Math.min(max, Math.max(0, value + (e.key === 'ArrowUp' ? step : -step))); onChange(v); setText(stamp(v)); } }} />
    </label>
  );
}
export function Num({ value, onChange, label, unit, min, max, step }: { value: number; onChange: (v: number) => void; label: string; unit: string; min: number; max: number; step: number }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className="mb-1 block text-xs text-fg-muted">{label}</span>
      <span className="relative block">
        <TextInput type="number" value={Number.isFinite(value) ? value : ''} min={min} max={max} step={step} className="pr-9 font-mono" aria-label={label}
          onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== '' && isFinite(v)) onChange(Math.min(max, Math.max(min, v))); }} />
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-2xs text-fg-subtle">{unit}</span>
      </span>
    </label>
  );
}


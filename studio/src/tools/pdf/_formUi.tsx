/** The form beside the page and the field highlights on it. Shared by Fill PDF Form and PDF Studio. */
import { memo, useEffect, useRef } from 'react';
import { Badge, Select, Switch, TextInput, inputCls } from '~/components/ui';
import { cn } from '~/lib/util';
import type * as J from './_pdfjs';
import { fillable, formatDate, KIND_LABEL, parseDate, type FieldInfo, type FieldValue, type FormValues } from './_forms';

const NONE = '__none__';
export const valueFor = (f: FieldInfo, values: FormValues): FieldValue => (f.name in values ? values[f.name] : f.value);
const same = (a: FieldValue, b: FieldValue) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

function Editor({ f, value, onChange, onFocus }: { f: FieldInfo; value: FieldValue; onChange: (v: FieldValue) => void; onFocus: () => void }) {
  const off = !fillable(f);
  if (f.kind === 'checkbox') return <div onFocus={onFocus} className={cn(off && 'pointer-events-none opacity-50')}><Switch checked={value === true} onChange={(v) => { onFocus(); onChange(v); }} /></div>;
  if (f.kind === 'radio') {
    return (
      <div className="flex flex-col gap-1" onFocus={onFocus}>
        {(f.options ?? []).map((o) => (
          <label key={o} className="flex items-center gap-1.5 text-xs text-fg">
            <input type="radio" name={`radio-${f.name}`} disabled={off} checked={value === o} onChange={() => onChange(o)} className="accent-[var(--accent,#2563eb)]" />{o}
          </label>
        ))}
        {!off && value ? <button type="button" className="self-start text-2xs text-fg-subtle hover:text-fg" onClick={() => onChange('')}>Clear choice</button> : null}
      </div>
    );
  }
  if (f.kind === 'dropdown' && !f.editable) {
    return <div onFocus={onFocus} className={cn(off && 'pointer-events-none opacity-50')}><Select value={typeof value === 'string' && value ? value : NONE} onChange={(v) => { onFocus(); onChange(v === NONE ? '' : v); }}
      choices={[{ value: NONE, label: 'Nothing chosen' }, ...(f.options ?? []).map((o) => ({ value: o, label: o }))]} /></div>;
  }
  if (f.kind === 'dropdown') {
    return (<>
      <TextInput list={`opts-${f.name}`} disabled={off} value={typeof value === 'string' ? value : ''} onFocus={onFocus} onChange={(e) => onChange(e.target.value)} placeholder="Choose or type" />
      <datalist id={`opts-${f.name}`}>{(f.options ?? []).map((o) => <option key={o} value={o} />)}</datalist>
    </>);
  }
  if (f.kind === 'list') {
    const chosen = Array.isArray(value) ? value : [];
    return (
      <div className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-md border border-line p-1.5 scroll-thin" onFocus={onFocus}>
        {(f.options ?? []).map((o) => (
          <label key={o} className="flex items-center gap-1.5 text-xs text-fg">
            <input type={f.multiple ? 'checkbox' : 'radio'} name={`list-${f.name}`} disabled={off} checked={chosen.includes(o)}
              onChange={(e) => onChange(f.multiple ? (e.target.checked ? [...chosen, o] : chosen.filter((c) => c !== o)) : [o])} />{o}
          </label>
        ))}
      </div>
    );
  }
  if (f.kind !== 'text') return <div className="text-2xs text-fg-subtle">{f.kind === 'signature' ? 'A signature field. Sign it with Sign with certificate.' : 'This kind of field cannot be filled here.'}</div>;
  const text = typeof value === 'string' ? value : '';
  if (f.dateFormat) {
    const iso = parseDate(text, f.dateFormat);
    return (
      <div className="flex items-center gap-1.5">
        <TextInput type="date" disabled={off} value={iso} onFocus={onFocus} onChange={(e) => onChange(e.target.value ? formatDate(e.target.value, f.dateFormat!) : '')} className="w-[140px]" />
        <TextInput disabled={off} value={text} onFocus={onFocus} onChange={(e) => onChange(e.target.value)} placeholder={f.dateFormat} aria-label={`${f.name} as text`} />
      </div>
    );
  }
  if (f.multiline) return <textarea disabled={off} value={text} maxLength={f.maxLength} rows={3} spellCheck={false} onFocus={onFocus} onChange={(e) => onChange(e.target.value)} className={cn(inputCls, 'h-auto resize-y py-1')} />;
  return <TextInput type={f.password ? 'password' : 'text'} disabled={off} value={text} maxLength={f.maxLength} onFocus={onFocus} onChange={(e) => onChange(e.target.value)} />;
}

/** One labelled control per field, in reading order. */
export function FieldList({ fields, values, onChange, active, onActive, className }: {
  fields: FieldInfo[]; values: FormValues; onChange: (name: string, v: FieldValue) => void; active: string | null; onActive: (name: string) => void; className?: string }) {
  const rows = useRef(new Map<string, HTMLDivElement>());
  const typing = useRef(false);
  useEffect(() => { if (active && !typing.current) rows.current.get(active)?.scrollIntoView({ block: 'nearest' }); typing.current = false; }, [active]);
  let page = -1;
  return (
    <div className={cn('scroll-thin flex flex-col gap-1 overflow-y-auto p-2', className)}>
      {fields.map((f) => {
        const head = f.boxes[0]?.page ?? -1;
        const showPage = head !== page;
        page = head;
        const v = valueFor(f, values);
        return (
          <div key={f.name}>
            {showPage && <div className="eyebrow px-1 pb-1 pt-2">{head >= 0 ? `Page ${head + 1}` : 'Not shown on a page'}</div>}
            <div ref={(el) => { if (el) rows.current.set(f.name, el); else rows.current.delete(f.name); }}
              className={cn('rounded-lg border p-2', active === f.name ? 'border-accent bg-accent/5' : 'border-line')}>
              <div className="mb-1 flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg" title={f.label ? `${f.label} (${f.name})` : f.name}>{f.label || f.name}{f.required && <span className="text-danger"> *</span>}</span>
                {!same(v, f.value) && <span className="h-1.5 w-1.5 rounded-full bg-accent" title="Changed" />}
                {f.readOnly && <Badge>Read-only</Badge>}
                <span className="shrink-0 text-2xs text-fg-subtle">{f.dateFormat ? 'Date' : KIND_LABEL[f.kind]}</span>
              </div>
              <Editor f={f} value={v} onFocus={() => { typing.current = true; onActive(f.name); }} onChange={(nv) => onChange(f.name, nv)} />
              {f.maxLength !== undefined && f.kind === 'text' && <div className="mt-0.5 text-right text-2xs text-fg-subtle">{(typeof v === 'string' ? v : '').length} / {f.maxLength}</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Field outlines for one page, to be placed inside an SVG whose units are page points. Changed values are drawn in. */
export function FieldBoxes({ fields, page, values, active, onPick, scale = 1, outlines = true }: {
  fields: FieldInfo[]; page: number; values: FormValues; active?: string | null; onPick?: (name: string) => void; scale?: number; outlines?: boolean }) {
  const out: React.ReactNode[] = [];
  for (const f of fields) {
    const v = valueFor(f, values);
    const changed = !same(v, f.value);
    f.boxes.forEach((b, n) => {
      if (b.page !== page || (!outlines && !changed)) return;
      const on = active === f.name;
      const mark = f.kind === 'checkbox' ? v === true : f.kind === 'radio' ? (f.options ?? [])[n] === v && !!v : false;
      const text = f.kind === 'text' || f.kind === 'dropdown' ? (f.password ? '•'.repeat(String(v ?? '').length) : String(v ?? '')) : f.kind === 'list' && Array.isArray(v) ? v.join(', ') : '';
      const size = Math.max(5, Math.min(11, b.h * 0.6));
      const lines = f.multiline ? text.split('\n') : [text.replace(/\n/g, ' ')];
      out.push(
        <svg key={`${f.name}-${n}`} x={b.x} y={b.y} width={Math.max(1, b.w)} height={Math.max(1, b.h)} overflow="hidden" style={{ cursor: onPick ? 'pointer' : undefined, pointerEvents: onPick ? 'auto' : 'none' }}
          onPointerDown={onPick ? (e) => { e.stopPropagation(); onPick(f.name); } : undefined}>
          {changed && <rect width="100%" height="100%" fill="#fff" opacity={0.94} />}
          {outlines && <rect width="100%" height="100%" fill={on ? '#2563eb' : '#60a5fa'} opacity={on ? 0.22 : 0.13} />}
          {changed && text && lines.map((l, i) => <text key={i} x={2} y={f.multiline ? size * (1.1 + i * 1.2) : b.h / 2 + size * 0.35} fontSize={size} fill="#111827" fontFamily="Helvetica, Arial, sans-serif" style={{ userSelect: 'none' }}>{l}</text>)}
          {changed && mark && (f.kind === 'radio'
            ? <circle cx={b.w / 2} cy={b.h / 2} r={Math.min(b.w, b.h) * 0.22} fill="#111827" />
            : <path d={`M${b.w * 0.2} ${b.h * 0.55} L${b.w * 0.42} ${b.h * 0.78} L${b.w * 0.82} ${b.h * 0.24}`} fill="none" stroke="#111827" strokeWidth={Math.max(1, Math.min(b.w, b.h) * 0.12)} strokeLinecap="round" strokeLinejoin="round" />)}
          {outlines && <rect width="100%" height="100%" fill="none" stroke={on ? '#1d4ed8' : '#3b82f6'} strokeWidth={(on ? 2 : 1) / scale} />}
        </svg>,
      );
    });
  }
  return <>{out}</>;
}

/** One page drawn by pdf.js at `scale` CSS pixels per point, with room for an overlay. Drawn only once it is near the screen. */
export const PageShot = memo(function PageShot({ pdf, index, size, scale, children, boxRef }: {
  pdf: J.PDFDocumentProxy; index: number; size: { w: number; h: number }; scale: number; children?: React.ReactNode; boxRef?: (el: HTMLDivElement | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const holder = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    let dead = false, drawn = false;
    let task: { cancel(): void; promise: Promise<unknown> } | null = null;
    const draw = async () => {
      if (drawn) return;
      drawn = true;
      try {
        const page = await pdf.getPage(index + 1);
        if (dead) return;
        const k = Math.min(scale * Math.min(3, window.devicePixelRatio || 1), Math.sqrt(40_000_000 / (size.w * size.h)));
        const viewport = page.getViewport({ scale: k });
        const off = document.createElement('canvas');
        off.width = Math.max(1, Math.floor(viewport.width)); off.height = Math.max(1, Math.floor(viewport.height));
        task = page.render({ canvas: off, canvasContext: off.getContext('2d')!, viewport, background: '#ffffff' });
        await task.promise;
        const c = canvas.current;
        if (dead || !c) return;
        c.width = off.width; c.height = off.height;
        c.getContext('2d')!.drawImage(off, 0, 0);
      } catch { /* cancelled or unreadable page */ }
    };
    if (typeof IntersectionObserver === 'undefined') { void draw(); return () => { dead = true; task?.cancel(); }; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) void draw(); }, { rootMargin: '600px' });
    io.observe(el);
    return () => { dead = true; io.disconnect(); task?.cancel(); };
  }, [pdf, index, scale, size.w, size.h]);
  return (
    <div ref={(el) => { holder.current = el; boxRef?.(el); }} className="relative shrink-0 bg-white shadow-lg" style={{ width: size.w * scale, height: size.h * scale }}>
      <canvas ref={canvas} className="block h-full w-full" />
      {children}
    </div>
  );
});

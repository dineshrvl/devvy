/** Small pieces shared by the Mock API workspace (_MockApiView.tsx and its sections). */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Icon } from '~/components/ui';
import { cn } from '~/lib/util';

export const METHOD_TONE: Record<string, string> = { GET: 'text-ok', POST: 'text-warn', PUT: 'text-info', PATCH: 'text-info', DELETE: 'text-danger', ANY: 'text-accent' };
export const areaCls = 'w-full rounded-md border border-line bg-raised px-2 py-1.5 font-mono text-xs leading-relaxed text-fg placeholder:text-fg-subtle hover:border-line-strong focus:border-accent/60 focus:outline-none scroll-thin';

export function MethodTag({ m, className }: { m: string; className?: string }) {
  return <span className={cn('w-12 shrink-0 font-mono text-[10px] font-semibold', METHOD_TONE[m] ?? 'text-fg-muted', className)}>{m.slice(0, 7)}</span>;
}

export function Field({ label, children, className, hint }: { label: string; children: React.ReactNode; className?: string; hint?: React.ReactNode }) {
  return <label className={cn('block min-w-0', className)}><div className="mb-1 text-xs text-fg-muted">{label}</div>{children}{hint && <div className="mt-1 text-2xs text-fg-subtle">{hint}</div>}</label>;
}

export function Note({ tone = 'info', children, className }: { tone?: 'info' | 'warn' | 'danger' | 'ok'; children: React.ReactNode; className?: string }) {
  const tones = { info: 'border-info/25 bg-info/[0.06] text-fg-muted', warn: 'border-warn/30 bg-warn/[0.07] text-fg-muted', danger: 'border-danger/30 bg-danger/[0.07] text-danger', ok: 'border-ok/30 bg-ok/[0.07] text-fg-muted' };
  const icon = { info: 'Info', warn: 'TriangleAlert', danger: 'TriangleAlert', ok: 'CircleCheck' }[tone];
  return <div className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-xs', tones[tone], className)}><Icon name={icon} size={13} className="mt-px shrink-0" /><div className="min-w-0 flex-1 break-words">{children}</div></div>;
}

/**
 * A question asked in the page, with Cancel and a confirm button. Used instead of window.confirm, which
 * VS Code webviews block (it returns false at once and shows nothing).
 */
export function ConfirmRow({ text, confirmLabel, onConfirm, onCancel, busy }: { text: React.ReactNode; confirmLabel: string; onConfirm: () => void; onCancel: () => void; busy?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div role="alertdialog" aria-label={typeof text === 'string' ? text : confirmLabel}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}
      className="my-1 flex flex-wrap items-center gap-1.5 rounded-md border border-danger/30 bg-danger/[0.07] px-2 py-1.5 text-xs">
      <span className="min-w-0 flex-1 basis-40 break-words text-fg">{text}</span>
      <Button variant="ghost" onClick={onCancel} ref={ref}>Cancel</Button>
      <Button variant="danger" onClick={onConfirm} disabled={busy} className="border border-danger/40">{confirmLabel}</Button>
    </div>
  );
}

export interface MenuItem { label: string; icon?: string; onSelect: () => void; danger?: boolean; disabled?: boolean; heading?: boolean }

/**
 * A row's actions behind one "More" button, as in the API Client's sidebar. A plain popover (no portal),
 * so it works the same in a VS Code webview and in tests; Escape or a click elsewhere closes it.
 */
export function RowMenu({ label, items, className, always }: { label: string; items: MenuItem[]; className?: string; always?: boolean }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !box.current) return;
    const r = box.current.getBoundingClientRect();
    setUp(r.bottom + 240 > (window.innerHeight || 800) && r.top > 260);
  }, [open]);
  return (
    <div ref={box} className={cn('relative shrink-0', className)} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
      <button type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        className={cn('h-6 w-6 items-center justify-center rounded text-fg-subtle hover:bg-hover hover:text-fg focus-visible:flex group-hover:flex group-focus-within:flex',
          open || always ? 'flex' : 'hidden')}>
        <Icon name="Ellipsis" size={13} />
      </button>
      {open && (
        <div role="menu" className={cn('absolute right-0 z-[60] max-h-[60vh] min-w-[180px] max-w-[260px] overflow-auto rounded-lg border border-line bg-raised p-1 shadow-pop scroll-thin', up ? 'bottom-7' : 'top-7')}>
          {items.map((it, i) => it.heading ? (
            <div key={`h${i}`} className="mt-1 border-t border-line px-2 pb-0.5 pt-1.5 text-2xs text-fg-subtle">{it.label}</div>
          ) : (
            <button key={`${it.label}${i}`} type="button" role="menuitem" disabled={it.disabled}
              onClick={(e) => { e.stopPropagation(); setOpen(false); it.onSelect(); }}
              className={cn('flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-fg hover:bg-hover disabled:opacity-40', it.danger && 'text-danger')}>
              {it.icon && <Icon name={it.icon} size={13} className="shrink-0" />}<span className="truncate">{it.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Inline rename: Enter or leaving the box keeps it, Escape keeps the old name. */
export function Rename({ value, onDone, label = 'New name' }: { value: string; onDone: (v: string) => void; label?: string }) {
  const [v, setV] = useState(value);
  return (
    <input autoFocus value={v} aria-label={label} maxLength={120} spellCheck={false} onChange={(e) => setV(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => onDone(v.trim() || value)}
      onKeyDown={(e) => { if (e.key === 'Enter') onDone(v.trim() || value); if (e.key === 'Escape') onDone(value); }}
      className="h-6 min-w-0 flex-1 rounded border border-accent/60 bg-raised px-1.5 text-xs text-fg focus:outline-none" />
  );
}

/** The width of an element, kept up to date. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(10_000);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(el.clientWidth || 10_000);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

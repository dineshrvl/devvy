/**
 * A text field for values with {{templates}} (or bare expressions). Typing {{ (or anything in an
 * expression field) offers the fields available at this point: inputs, earlier steps' ports and,
 * after a run, the fields inside their values, env variables and now.
 */
import { useMemo, useRef, useState } from 'react';
import { checkSyntax } from '../expr';
import type { Field } from '../runlog';
import { cn } from '~/lib/util';
import { inputCls } from '~/components/ui';

export function ExprField({ value, onChange, fields, multiline, expression, placeholder, mono, label, rows = 3 }: {
  value: string; onChange: (v: string) => void; fields: Field[];
  multiline?: boolean; expression?: boolean; placeholder?: string; mono?: boolean; label?: string; rows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const before = caret === null ? '' : value.slice(0, caret);
  // The token being typed: inside {{ ... }} for templates, or the last word of an expression.
  const token = useMemo(() => {
    if (caret === null) return null;
    const m = /\{\{\s*([\w.[\]"'$-]*)$/.exec(before);
    if (m) return { text: m[1], open: true };
    if (expression && !value.includes('{{')) { const w = /([A-Za-z_$][\w.[\]"'$-]*)$/.exec(before); if (w) return { text: w[1], open: false }; }
    return null;
  }, [before, caret, expression, value]);
  const hits = useMemo(() => (token ? fields.filter((f) => f.path.toLowerCase().startsWith(token.text.toLowerCase()) && f.path !== token.text).slice(0, 12) : []), [token, fields]);
  const syntax = useMemo(() => {
    if (!value) return undefined;
    if (!expression || value.includes('{{')) return checkSyntax(value, true);
    for (const line of value.split(/\r?\n/)) { const e = line.trim() && !line.trim().startsWith('#') ? checkSyntax(line, false) : undefined; if (e) return e; }
    return undefined;
  }, [value, expression]);

  const insert = (f: Field) => {
    if (!token || caret === null) return;
    const start = caret - token.text.length;
    const after = value.slice(caret);
    const close = token.open && !/^\s*\}\}/.test(after) ? '}}' : '';
    const next = value.slice(0, start) + f.path + close + after;
    onChange(next);
    const pos = start + f.path.length + close.length;
    requestAnimationFrame(() => { ref.current?.focus(); ref.current?.setSelectionRange(pos, pos); setCaret(pos); });
  };
  const track = (e: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => setCaret(e.currentTarget.selectionStart);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!hits.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % hits.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + hits.length) % hits.length); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); insert(hits[Math.min(active, hits.length - 1)]); }
    else if (e.key === 'Escape') { e.stopPropagation(); setCaret(null); }
  };
  const common = {
    ref, value, placeholder, spellCheck: false, 'aria-label': label,
    onChange: (e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => { onChange(e.target.value); setCaret(e.target.selectionStart); setActive(0); },
    onKeyUp: track, onClick: track, onKeyDown, onBlur: () => setTimeout(() => setCaret(null), 150),
    className: cn(inputCls, (mono || expression) && 'font-mono', multiline && 'h-auto min-h-[56px] resize-y py-1.5 leading-[1.45]', syntax && 'border-danger/60'),
  };
  return (
    <div className="relative">
      {multiline ? <textarea rows={rows} {...common} /> : <input {...common} />}
      {syntax && <div className="mt-0.5 text-2xs text-danger">{syntax}</div>}
      {hits.length > 0 && (
        <div role="listbox" className="absolute left-0 right-0 top-full z-[60] mt-1 max-h-56 overflow-auto rounded-lg border border-line bg-raised p-1 shadow-pop scroll-thin">
          {hits.map((f, i) => (
            <button key={f.path} type="button" role="option" aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); insert(f); }}
              className={cn('flex w-full items-baseline gap-2 rounded-md px-2 py-1 text-left', i === active ? 'bg-hover' : 'hover:bg-hover')}>
              <span className="truncate font-mono text-xs text-fg">{f.path}</span>
              <span className="ml-auto shrink-0 truncate text-2xs text-fg-subtle">{f.detail}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

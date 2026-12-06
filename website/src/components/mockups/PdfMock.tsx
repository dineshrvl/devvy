import { useState } from 'react';
import { EyeOff, MousePointer2, PenLine, SquareCheck, Highlighter } from 'lucide-react';
import { Window, cn } from '../ui';

const TOOLS = [
  { id: 'select', label: 'Select', icon: MousePointer2 },
  { id: 'annotate', label: 'Annotate', icon: Highlighter },
  { id: 'form', label: 'Fill form', icon: SquareCheck },
  { id: 'sign', label: 'Sign', icon: PenLine },
  { id: 'redact', label: 'Redact', icon: EyeOff },
] as const;
type ToolId = typeof TOOLS[number]['id'];

const Line = ({ w, className }: { w: string; className?: string }) => <div className={cn('h-1.5 rounded-full bg-line-strong/70', className)} style={{ width: w }} />;

/** PDF Studio: pages, form fields, a signature and true redaction. Click the toolbar. */
export function PdfMock() {
  const [tool, setTool] = useState<ToolId>('redact');
  const on = (id: ToolId) => tool === id;
  return (
    <Window title="contract-2026.pdf — PDF Studio">
      <div className="flex flex-wrap items-center gap-1 border-b border-line bg-panel px-2 py-1.5">
        {TOOLS.map(({ id, label, icon: I }) => (
          <button key={id} type="button" onClick={() => setTool(id)} aria-pressed={on(id)}
            className={cn('flex items-center gap-1.5 rounded-md px-2 py-1 text-2xs font-medium', on(id) ? 'bg-accent/15 text-accent' : 'text-fg-muted hover:bg-hover')}>
            <I size={12} />{label}
          </button>
        ))}
        <span className="ml-auto hidden text-2xs text-fg-subtle sm:block">Page 2 of 6</span>
      </div>
      <div className="flex h-[330px] bg-raised">
        <div className="hidden w-20 shrink-0 space-y-2 overflow-hidden border-r border-line p-2 sm:block">
          {[1, 2, 3, 4].map((p) => (
            <div key={p} className={cn('aspect-[3/4] rounded border bg-white p-1.5 dark:bg-neutral-200', p === 2 ? 'border-accent ring-2 ring-accent/30' : 'border-line')}>
              {[80, 60, 70, 50, 65].map((w, i) => <div key={i} className="mb-1 h-0.5 rounded bg-neutral-300" style={{ width: `${w}%` }} />)}
            </div>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 justify-center overflow-hidden p-4">
          <div className="relative w-full max-w-[300px] rounded-sm bg-white p-5 shadow-lg dark:bg-neutral-100">
            <div className="text-[11px] font-semibold text-neutral-800">Services Agreement</div>
            <div className="mt-3 space-y-1.5">
              <Line w="95%" className="!bg-neutral-300" /><Line w="88%" className="!bg-neutral-300" />
              <div className="flex items-center gap-1.5">
                <Line w="30%" className="!bg-neutral-300" />
                <span className={cn('h-2.5 w-[38%] rounded-[1px] bg-neutral-900 transition-all', on('redact') && 'ring-2 ring-red-500/60 ring-offset-1')} title="Redacted" />
                <Line w="20%" className="!bg-neutral-300" />
              </div>
              <Line w="90%" className="!bg-neutral-300" />
              <div className="flex items-center gap-1.5">
                <Line w="45%" className={cn('!bg-neutral-300', on('annotate') && '!bg-yellow-300')} />
                <Line w="40%" className="!bg-neutral-300" />
              </div>
              <Line w="70%" className="!bg-neutral-300" />
            </div>
            <div className={cn('mt-4 space-y-2 rounded border p-2 transition-colors', on('form') ? 'border-info bg-info/5' : 'border-transparent')}>
              {[['Client', 'Acme Ltd'], ['Start date', '01/02/2027']].map(([k, v]) => (
                <div key={k} className="flex items-center gap-2 text-[9px] text-neutral-500">
                  <span className="w-14">{k}</span>
                  <span className="flex-1 rounded-sm border border-blue-300 bg-blue-50 px-1.5 py-0.5 font-medium text-neutral-800">{v}</span>
                </div>
              ))}
              <label className="flex items-center gap-2 text-[9px] text-neutral-500"><span className="flex h-2.5 w-2.5 items-center justify-center rounded-sm border border-blue-400 bg-blue-500 text-[7px] text-white">✓</span>I accept the terms</label>
            </div>
            <div className={cn('mt-4 flex items-end justify-between rounded border p-2 transition-colors', on('sign') ? 'border-accent bg-emerald-50' : 'border-transparent')}>
              <div>
                <svg width="96" height="28" viewBox="0 0 96 28" aria-hidden><path d="M3 20c8-14 12-16 14-8s-2 12 4 6 8-14 12-8 0 10 6 6 6-8 10-6 4 6 10 4 12-6 20-6" fill="none" stroke="#1e3a8a" strokeWidth="1.6" strokeLinecap="round" /></svg>
                <div className="h-px w-28 bg-neutral-400" />
                <div className="mt-0.5 text-[8px] text-neutral-500">Signed by J. Rivera</div>
              </div>
              <div className="rounded bg-emerald-600 px-1.5 py-0.5 text-[8px] font-semibold text-white">✓ Certificate valid</div>
            </div>
          </div>
        </div>
      </div>
      <div className="border-t border-line bg-panel px-3 py-2 text-2xs text-fg-muted">
        {tool === 'redact' && 'True redaction: the text under the box is removed from the file, not just covered.'}
        {tool === 'sign' && 'Draw, type or upload a signature, or sign with a certificate (.p12/.pfx) and verify it later.'}
        {tool === 'form' && 'Fill the fields of any PDF form, then flatten them or keep them editable.'}
        {tool === 'annotate' && 'Highlight, underline, add notes, shapes and stamps.'}
        {tool === 'select' && 'Reorder, rotate, delete and extract pages by dragging the thumbnails.'}
      </div>
    </Window>
  );
}

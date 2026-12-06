/** UI pieces shared by the DevOps screens: confirm dialog, modal, log viewer, small table parts. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Button, Icon, IconButton, TextInput, cn, copyText, downloadText } from '@/kit';
import { ansiSpans, filterLines, stripAnsi, type AnsiSpan } from './core';

/* ------------------------------------------------------------------------------------------ */
/* Confirm                                                                                     */
/* ------------------------------------------------------------------------------------------ */

export interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  /** Shown in a monospace box: the exact thing that will be affected. */
  subject?: string;
  confirmLabel?: string;
  danger?: boolean;
}
type Ask = (o: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<Ask>(async () => false);

/** `const confirm = useConfirm(); if (await confirm({ title, subject, danger: true })) ...` */
export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const ask = useCallback<Ask>((o) => new Promise<boolean>((resolve) => {
    resolver.current?.(false);
    resolver.current = resolve;
    setOpen(o);
  }), []);
  const close = (ok: boolean) => { resolver.current?.(ok); resolver.current = null; setOpen(null); };
  useEffect(() => () => { resolver.current?.(false); }, []);
  return (
    <ConfirmContext.Provider value={ask}>
      {/* The app shell provides tooltips; this nested provider keeps the screen self-contained when mounted alone. */}
      <Tooltip.Provider delayDuration={350} skipDelayDuration={200}>{children}</Tooltip.Provider>
      <AlertDialog.Root open={!!open} onOpenChange={(o) => { if (!o) close(false); }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-[80] bg-black/50" />
          <AlertDialog.Content className="fixed left-1/2 top-1/2 z-[81] w-[min(440px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line-strong bg-panel p-4 text-fg shadow-pop focus:outline-none">
            <AlertDialog.Title className="text-[13px] font-medium text-fg">{open?.title}</AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="mt-1.5 text-xs text-fg-muted">
                {open?.body}
                {open?.subject && <pre className="scroll-thin mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md border border-line bg-raised p-2 font-mono text-2xs text-fg">{open.subject}</pre>}
              </div>
            </AlertDialog.Description>
            <div className="mt-4 flex justify-end gap-2">
              <AlertDialog.Cancel asChild><Button variant="ghost">Cancel</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <Button variant="primary" className={open?.danger ? 'bg-danger text-white' : undefined} onClick={() => close(true)}>{open?.confirmLabel ?? 'Confirm'}</Button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </ConfirmContext.Provider>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Modal                                                                                       */
/* ------------------------------------------------------------------------------------------ */

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50" />
        <Dialog.Content aria-describedby={undefined}
          className={cn('fixed left-1/2 top-1/2 z-[71] flex max-h-[88vh] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-line-strong bg-panel text-fg shadow-pop focus:outline-none',
            wide ? 'w-[min(760px,94vw)]' : 'w-[min(520px,94vw)]')}>
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-line px-3">
            <Dialog.Title className="text-[13px] font-medium">{title}</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-auto p-3">{children}</div>
          {footer && <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-3 py-2">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Log viewer                                                                                  */
/* ------------------------------------------------------------------------------------------ */

const FG_CLASS: Record<string, string> = {
  red: 'text-danger', green: 'text-ok', yellow: 'text-warn', blue: 'text-info', magenta: 'text-accent', cyan: 'text-info',
  gray: 'text-fg-subtle', black: 'text-fg-subtle', white: 'text-fg',
};
function Span({ s }: { s: AnsiSpan }) {
  const cls = cn(s.fg && FG_CLASS[s.fg], s.bold && 'font-semibold', s.dim && 'opacity-60', s.italic && 'italic', s.underline && 'underline');
  return cls ? <span className={cls}>{s.text}</span> : <>{s.text}</>;
}

/** Most lines drawn at once. Beyond this the newest lines are shown and the count says so. */
export const LOG_RENDER_LIMIT = 5000;

export interface LogViewProps {
  text: string;
  /** Base name for the downloaded file. */
  filename?: string;
  /** Extra controls at the left of the bar. */
  controls?: ReactNode;
  /** Keep the newest line in view when the text grows. */
  follow?: boolean;
  empty?: ReactNode;
  tone?: 'default' | 'danger';
  showBar?: boolean;
  className?: string;
}

/** Read-only output with ANSI colours, search (text or regex), line numbers, wrap, Copy and Download. */
export function LogView({ text, filename = 'output.log', controls, follow, empty, tone = 'default', showBar = true, className }: LogViewProps) {
  const [query, setQuery] = useState('');
  const [regex, setRegex] = useState(false);
  const [wrap, setWrap] = useState(true);
  const [numbers, setNumbers] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const result = useMemo(() => filterLines(text, { query, regex }), [text, query, regex]);
  const shown = result.lines.length > LOG_RENDER_LIMIT ? result.lines.slice(-LOG_RENDER_LIMIT) : result.lines;
  const plain = () => stripAnsi(query ? result.lines.map((l) => l.text).join('\n') : text);
  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight; }, [text, follow]);
  return (
    <div className={cn('flex h-full min-h-0 flex-col', className)}>
      {showBar && (
        <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-line bg-panel px-2">
          {controls}
          <div className="relative min-w-0 flex-1">
            <Icon name="Search" size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={regex ? 'Filter lines by regular expression' : 'Filter lines'} aria-label="Filter lines" className="h-6 pl-6" />
          </div>
          <span className="shrink-0 whitespace-nowrap text-2xs text-fg-subtle">
            {result.error ?? (query ? `${result.lines.length} of ${result.total} lines` : `${result.total} lines`)}
            {result.lines.length > LOG_RENDER_LIMIT ? `, last ${LOG_RENDER_LIMIT} shown` : ''}
          </span>
          <IconButton label="Regular expression" icon="Regex" active={regex} onClick={() => setRegex((v) => !v)} />
          <IconButton label="Line numbers" icon="ListOrdered" active={numbers} onClick={() => setNumbers((v) => !v)} />
          <IconButton label="Wrap lines" icon="TextWrap" active={wrap} onClick={() => setWrap((v) => !v)} />
          <IconButton label={query ? 'Copy matching lines' : 'Copy'} icon="Copy" disabled={!text} onClick={() => copyText(plain())} />
          <IconButton label={query ? 'Download matching lines' : 'Download'} icon="Download" disabled={!text} onClick={() => downloadText(plain(), filename)} />
        </div>
      )}
      <div ref={box} className={cn('scroll-thin min-h-0 flex-1 overflow-auto bg-canvas p-2 font-mono text-[12px] leading-[18px]', tone === 'danger' ? 'text-danger' : 'text-fg')}>
        {!text ? (empty ?? <div className="p-2 font-sans text-xs text-fg-subtle">No output.</div>) : shown.length === 0 ? (
          <div className="p-2 font-sans text-xs text-fg-subtle">{result.error ?? 'No line matches the filter.'}</div>
        ) : shown.map((l) => (
          <div key={l.n} className={cn('flex', wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre')}>
            {numbers && <span className="mr-3 w-10 shrink-0 select-none text-right text-fg-subtle">{l.n}</span>}
            <span className="min-w-0 flex-1">{l.text === '' ? '​' : ansiSpans(l.text).map((s, i) => <Span key={i} s={s} />)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Small table parts                                                                           */
/* ------------------------------------------------------------------------------------------ */

export const thCls = 'sticky top-0 z-[1] h-7 whitespace-nowrap border-b border-line bg-panel px-3 text-left text-2xs font-medium uppercase tracking-wide text-fg-subtle';
export const tdCls = 'h-8 border-b border-line px-3 text-xs text-fg';
export const rowCls = 'group hover:bg-hover/60';

export function SortHead({ label, active, desc, onClick, className }: { label: string; active: boolean; desc: boolean; onClick: () => void; className?: string }) {
  return (
    <th className={cn(thCls, className)} aria-sort={active ? (desc ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={onClick} className={cn('inline-flex items-center gap-1 uppercase tracking-wide hover:text-fg', active && 'text-fg')}>
        {label}{active && <Icon name={desc ? 'ArrowDown' : 'ArrowUp'} size={11} />}
      </button>
    </th>
  );
}

export function StateDot({ tone }: { tone: 'ok' | 'warn' | 'danger' | 'muted' }) {
  const cls = { ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger', muted: 'bg-fg-subtle' }[tone];
  return <span className={cn('inline-block h-1.5 w-1.5 shrink-0 rounded-full', cls)} />;
}

export function Spinner({ size = 13 }: { size?: number }) {
  return <Icon name="LoaderCircle" size={size} className="animate-spin text-fg-subtle" />;
}

/**
 * Questions asked inside the page: askConfirm instead of window.confirm, askText instead of
 * window.prompt, tell instead of window.alert. VS Code webviews block those three (they return at once
 * and show nothing), so a Delete guarded by confirm() never ran there. These work in every host: the
 * desktop app, the web app and VS Code.
 *
 * One dialog at a time, mounted by itself the first time it is needed (no provider to add); asking
 * again while one is open answers the first with Cancel. src/components/ask.test.tsx keeps the
 * browser's own dialogs out of the app.
 */
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { Button, TextInput } from './ui';

export interface AskOptions {
  title: string;
  /** More words under the title. */
  body?: string;
  /** The button that says yes ('OK' when not given). */
  confirmLabel?: string;
  /** The yes button is red: deleting, discarding, releasing. */
  danger?: boolean;
}
export interface AskTextOptions extends AskOptions {
  value?: string;
  placeholder?: string;
}

type Question =
  | { kind: 'confirm'; o: AskOptions; done: (v: boolean) => void }
  | { kind: 'text'; o: AskTextOptions; done: (v: string | null) => void }
  | { kind: 'tell'; o: AskOptions; done: (v: boolean) => void };

let show: ((q: Question | null) => void) | null = null;
let current: Question | null = null;

function mount() {
  if (show || typeof document === 'undefined') return;
  const el = document.createElement('div');
  el.setAttribute('data-devvy-ask', '');
  document.body.appendChild(el);
  // Rendered now, so the first question has somewhere to go.
  flushSync(() => createRoot(el).render(<AskHost />));
}

function ask(q: Question) {
  mount();
  // A question still open is answered with Cancel.
  if (current) answer(current, false);
  current = q;
  show?.(q);
}

function answer(q: Question, yes: boolean, text?: string) {
  if (q.kind === 'text') q.done(yes ? (text ?? '') : null);
  else q.done(q.kind === 'tell' ? true : yes);
}

/** Yes or no, in the page: resolves true for the confirm button. `askConfirm('Delete it?')` or with options. */
export function askConfirm(o: AskOptions | string): Promise<boolean> {
  const opts = typeof o === 'string' ? { title: o } : o;
  return new Promise((done) => ask({ kind: 'confirm', o: opts, done }));
}

/** A line of text, in the page: resolves to what was typed, or null for Cancel. */
export function askText(o: AskTextOptions | string): Promise<string | null> {
  const opts = typeof o === 'string' ? { title: o } : o;
  return new Promise((done) => ask({ kind: 'text', o: opts, done }));
}

/** A message with one OK button, in the page. */
export function tell(o: AskOptions | string): Promise<void> {
  const opts = typeof o === 'string' ? { title: o } : o;
  return new Promise((done) => ask({ kind: 'tell', o: opts, done: () => done() }));
}

function AskHost() {
  const [q, setQ] = useState<Question | null>(null);
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    show = (next) => { setQ(next); setText(next?.kind === 'text' ? next.o.value ?? '' : ''); };
    return () => { show = null; };
  }, []);
  const close = (yes: boolean) => {
    const was = current;
    current = null;
    setQ(null);
    if (was) answer(was, yes, text);
  };
  const o = q?.o;
  return (
    <AlertDialog.Root open={!!q} onOpenChange={(open) => { if (!open) close(false); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[90] bg-black/50" />
        <AlertDialog.Content data-devvy-question
          onOpenAutoFocus={(e) => { if (q?.kind === 'text') { e.preventDefault(); setTimeout(() => input.current?.select(), 0); } }}
          className="fixed left-1/2 top-1/2 z-[91] w-[min(440px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line-strong bg-panel p-4 text-fg shadow-pop focus:outline-none">
          <AlertDialog.Title className="whitespace-pre-wrap text-[13px] font-medium text-fg">{o?.title}</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-1.5 whitespace-pre-wrap text-xs text-fg-muted">{o?.body}</div>
          </AlertDialog.Description>
          {q?.kind === 'text' && (
            <form className="mt-3" onSubmit={(e) => { e.preventDefault(); close(true); }}>
              <TextInput ref={input} value={text} placeholder={(o as AskTextOptions).placeholder} aria-label={o?.title}
                onChange={(e) => setText(e.target.value)} className="w-full" />
            </form>
          )}
          <div className="mt-4 flex justify-end gap-2">
            {q?.kind !== 'tell' && <AlertDialog.Cancel asChild><Button variant="ghost">Cancel</Button></AlertDialog.Cancel>}
            <AlertDialog.Action asChild>
              <Button variant={o?.danger ? 'danger' : 'primary'} className={o?.danger ? 'border border-danger/40' : undefined}
                onClick={(e) => { e.preventDefault(); close(true); }}>{o?.confirmLabel ?? 'OK'}</Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

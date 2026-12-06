/** Dialogs that any module can open with a function call, without a host component in the shell. */
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Toaster } from 'sonner';
import { IconButton } from '~/components/ui';

/** Render a dialog on top of the app and resolve with the value it closes with. */
export function openDialog<T>(render: (close: (value: T) => void) => React.ReactElement): Promise<T> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.dataset.devvyDialog = '';
    document.body.appendChild(host);
    const root = createRoot(host);
    let closed = false;
    const close = (value: T) => {
      if (closed) return;
      closed = true;
      resolve(value);
      setTimeout(() => { root.unmount(); host.remove(); }, 0);      // not during the click that closed it
    };
    root.render(<Tooltip.Provider delayDuration={300}>{render(close)}</Tooltip.Provider>);
  });
}

export function Modal({ title, onClose, children, footer, width = 'min(760px,94vw)', height }: {
  title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: string; height?: string }) {
  return (
    <Dialog.Root open onOpenChange={(v) => { if (!v) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-[2px]" />
        <Dialog.Content aria-describedby={undefined} style={{ width, height }}
          className="fixed left-1/2 top-1/2 z-[81] flex max-h-[88vh] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-panel text-fg shadow-pop">
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
            <Dialog.Title className="text-[13px] font-semibold">{title}</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-auto scroll-thin">{children}</div>
          {footer && <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-4 py-2.5">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A note box used across the connection screens. */
export function Note({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'danger'; children: React.ReactNode }) {
  const tones = { info: 'border-line bg-raised text-fg-muted', warn: 'border-warn/30 bg-warn/10 text-fg', danger: 'border-danger/30 bg-danger/10 text-fg' };
  return <div className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${tones[tone]}`}>{children}</div>;
}

export { Toaster };

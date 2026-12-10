/**
 * A bottom sheet for the phone: slides up from the bottom, a grab handle, closes on a tap outside,
 * on the close button or with Back/Escape. Built on the Radix dialog the app already uses, so focus is
 * trapped and screen readers announce it. Leaves room for the home indicator (safe-area inset).
 */
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Icon } from '~/components/ui';

export function Sheet({ open, onOpenChange, title, children, full }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; children: ReactNode;
  /** Taller sheet for long forms (options of a tool). */
  full?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/50 animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined}
          className={`fixed inset-x-0 bottom-0 z-[91] flex flex-col rounded-t-2xl border-t border-line bg-panel shadow-pop animate-in slide-in-from-bottom duration-200 ${full ? 'max-h-[88dvh]' : 'max-h-[80dvh]'}`}>
          <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-line-strong" aria-hidden />
          <div className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-2">
            <Dialog.Title className="min-w-0 flex-1 truncate text-base font-semibold text-fg">{title}</Dialog.Title>
            <Dialog.Close className="flex h-11 w-11 items-center justify-center rounded-full text-fg-muted active:bg-hover" aria-label="Close">
              <Icon name="X" size={20} />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

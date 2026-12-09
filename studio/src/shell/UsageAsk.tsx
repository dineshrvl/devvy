/**
 * The one-time question about anonymous usage counts, in the desktop and web app (platform/usage.ts).
 * VS Code asks with its own dialog (extension/src/usage.ts). Loaded only when it opens.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { Button, Icon } from '~/components/ui';
import { USAGE_EXPLANATION } from '~/core/usageCounts';
import { answerAsk, useUsageAsk } from '~/platform/usage';

export default function UsageAsk() {
  const open = useUsageAsk((s) => s.open);
  return (
    <Dialog.Root open={open} onOpenChange={(v) => { if (!v) answerAsk(false); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[81] w-[min(480px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-line bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="px-5 pb-4 pt-5">
            <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold text-fg"><Icon name="ChartColumn" size={16} className="text-accent" />Help us decide which tools to improve?</Dialog.Title>
            <Dialog.Description asChild>
              <div className="mt-2 space-y-2 text-xs leading-5 text-fg-muted">
                {USAGE_EXPLANATION.map((p) => <p key={p}>{p}</p>)}
                <p>You can change this later in Settings, where you can also see the exact message.</p>
              </div>
            </Dialog.Description>
          </div>
          <div className="flex items-center gap-2 border-t border-line bg-raised/40 px-5 py-3">
            <Button variant="primary" size="md" onClick={() => answerAsk(true)}>Yes, share counts</Button>
            <Button size="md" onClick={() => answerAsk(false)}>No thanks</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

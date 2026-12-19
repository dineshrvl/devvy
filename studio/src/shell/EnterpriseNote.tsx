import * as Dialog from '@radix-ui/react-dialog';
import { OSS } from '~/platform/servers';
import { Button, Icon } from '~/components/ui';
import { ENTERPRISE_URL } from '~/platform/hosted';
import { ENTERPRISE_PITCH, featureInfo, useEnterpriseNote, useLicence } from '~/platform/license';
import { openExternal } from '~/platform/host';
import { useStore } from '~/state/store';
import { edition, licensingOff, productName, supportLink } from '~/platform/edition';

/**
 * The calm "Enterprise feature" note, shown when an Enterprise feature (the AI features, or a company
 * feature) is used without Enterprise. Devvy is free; there is nothing to buy here, only a way to talk
 * to us or to enter a key you already have.
 */
export function EnterpriseNote() {
  const { ask, close } = useEnterpriseNote();
  const status = useLicence((s) => s.status);
  const set = useStore((s) => s.set);
  const info = ask?.feature ? featureInfo(status, ask.feature) : undefined;
  const subject = ask?.what ?? info?.name;
  const go = (url: string) => { void openExternal(url); close(); };

  // An edition without licensing has every feature: there is never anything to unlock.
  if (licensingOff()) return null;
  const company = !!edition();
  // The open-source line: the feature is in the commercial desktop edition. No link, nothing to buy or enter here.
  const open = OSS && !company;
  const support = company ? supportLink() : null;
  const title = company
    ? (subject ? `${subject} needs the company licence` : 'This needs the company licence')
    : open ? (subject ? `${subject} is part of the commercial desktop edition` : 'Part of the commercial desktop edition')
      : (subject ? `${subject} is an Enterprise feature` : 'An Enterprise feature');
  const body = company
    ? `It is included in your ${productName()} licence: enter the company licence key once on this device${support ? ', or ask support for one' : ''}.`
    : open ? 'It is not in this open-source extension. Everything else here is free and open source.'
      : `${ENTERPRISE_PITCH} Everything else in Devvy is free.`;

  return (
    <Dialog.Root open={!!ask} onOpenChange={(v) => { if (!v) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[81] w-[min(440px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-line bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="px-5 pb-4 pt-5">
            <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold text-fg"><Icon name={company ? 'KeyRound' : 'Building2'} size={16} className="text-info" />{title}</Dialog.Title>
            <Dialog.Description className="mt-1.5 text-xs leading-5 text-fg-muted">
              {info?.detail ? `${info.detail} ` : ''}{body}
            </Dialog.Description>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line bg-raised/40 px-5 py-3">
            {company ? (
              <>
                <Button variant="primary" size="md" onClick={() => { close(); set({ settingsOpen: true }); }}><Icon name="KeyRound" size={14} />Enter licence</Button>
                {support && <Button size="md" onClick={() => go(support)}>Contact support<Icon name="ArrowUpRight" size={14} /></Button>}
              </>
            ) : open ? (
              <Button variant="primary" size="md" onClick={close}>OK</Button>
            ) : (
              <>
                <Button variant="primary" size="md" onClick={() => go(ENTERPRISE_URL)}>Talk to us<Icon name="ArrowUpRight" size={14} /></Button>
                <Button size="md" onClick={() => { close(); set({ settingsOpen: true }); }}><Icon name="KeyRound" size={14} />I have a key</Button>
              </>
            )}
            {!open && <Dialog.Close asChild><button type="button" className="ml-auto text-xs text-fg-subtle hover:text-fg">Not now</button></Dialog.Close>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

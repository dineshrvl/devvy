import * as Dialog from '@radix-ui/react-dialog';
import { Button, Icon } from '~/components/ui';
import { ENTERPRISE_URL, PRICING_URL } from '~/platform/hosted';
import { PLAN_NAMES, featureInfo, planOf, useLicence, useUpgrade, type Plan } from '~/platform/license';
import { openExternal } from '~/platform/host';
import { useStore } from '~/state/store';

const PRO_POINTS = [
  'Heavy tools on your machine: video, OCR, Office to PDF, background removal',
  'Batch and automation: whole folders, watch folders, schedules (coming soon)',
  'AI tool authoring with your own AI key (coming soon)',
  'Sync across your devices through your own cloud (coming soon)',
  'Split view, pinned tabs and saved tab sets (coming soon)',
];
const ENTERPRISE_POINTS = [
  'Early access: we are building Enterprise with the first companies',
  'Team workspaces: shared collections, variables and workflows',
  "Org tool library: publish once, it appears in everyone's sidebar",
  'Governance: reviews, duplicate detection, approved libraries',
  'MCP server for Claude and other AI assistants',
  'SSO, roles, audit log, self-hosting and support',
];

/** The one upgrade dialog: says what is locked, which plan unlocks it, and how to get it. */
export function UpgradeDialog() {
  const { ask, close } = useUpgrade();
  const status = useLicence((s) => s.status);
  const set = useStore((s) => s.set);
  const info = ask?.feature ? featureInfo(status, ask.feature) : undefined;
  const plan: Plan = ask?.plan ?? info?.plan ?? 'pro';
  const enterprise = plan === 'enterprise';
  const current = planOf(status);
  const subject = ask?.what ?? info?.name;
  const title = subject ? `${subject} is part of ${PLAN_NAMES[plan]}` : `Get more with ${PLAN_NAMES[plan]}`;
  const points = enterprise ? ENTERPRISE_POINTS : PRO_POINTS;
  const go = (url: string) => { void openExternal(url); close(); };

  return (
    <Dialog.Root open={!!ask} onOpenChange={(v) => { if (!v) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[81] w-[min(440px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-line bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="border-b border-line px-5 pb-4 pt-5">
            <div className={`mb-3 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-2xs font-medium ${enterprise ? 'border-info/30 bg-info/10 text-info' : 'border-accent/30 bg-accent/10 text-accent'}`}>
              <Icon name={enterprise ? 'Building2' : 'Sparkles'} size={12} />Devvy {PLAN_NAMES[plan]}
            </div>
            <Dialog.Title className="text-[15px] font-semibold text-fg">{title}</Dialog.Title>
            <Dialog.Description className="mt-1.5 text-xs leading-5 text-fg-muted">
              {info?.detail ? `${info.detail} ` : ''}
              {enterprise
                ? 'Enterprise turns Devvy into your company’s tool platform.'
                : 'Pro runs entirely on your own machine. $5 a month, or pay once and keep it forever.'}
            </Dialog.Description>
          </div>
          <ul className="space-y-1.5 px-5 py-4">
            {points.map((p) => (
              <li key={p} className="flex gap-2 text-xs leading-5 text-fg-muted"><Icon name="Check" size={14} className={`mt-0.5 shrink-0 ${enterprise ? 'text-info' : 'text-accent'}`} />{p}</li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2 border-t border-line bg-raised/40 px-5 py-3">
            <Button variant="primary" size="md" onClick={() => go(enterprise ? ENTERPRISE_URL : PRICING_URL)}>
              {enterprise ? 'Talk to us' : 'Get Pro'}<Icon name="ArrowUpRight" size={14} />
            </Button>
            {current === 'community' && !enterprise && (
              <Button size="md" onClick={() => { close(); set({ settingsOpen: true }); }}><Icon name="KeyRound" size={14} />I have a key</Button>
            )}
            <Dialog.Close asChild><button type="button" className="ml-auto text-xs text-fg-subtle hover:text-fg">Not now</button></Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The searchable palette of step types: built-in steps and every workbench tool, by category. */
import { useMemo } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { listedTools } from '~/core/registry';
import { CATEGORIES } from '~/core/types';
import { Icon } from '~/components/ui';
import { HOSTED } from '~/platform/hosted';
import { can, requireFeature, useLicence } from '~/platform/license';
import { GROUPS, STEP_KINDS } from '../steps';

export interface PickedStep { kind: string; tool?: string; name?: string }

export function AddStep({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (v: boolean) => void; onPick: (p: PickedStep) => void }) {
  const tools = useMemo(() => {
    const list = listedTools();
    return CATEGORIES.map((c) => ({
      c,
      modes: list.filter((t) => t.category === c.id && t.modes?.length).flatMap((t) => t.modes!.map((m) => ({ t, m }))).sort((a, b) => a.m.name.localeCompare(b.m.name)),
      views: list.filter((t) => t.category === c.id && !t.modes?.length && t.view),
    })).filter((g) => g.modes.length || g.views.length);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const licence = useLicence((s) => s.status);
  const pick = (p: PickedStep) => {
    const f = STEP_KINDS.find((k) => k.kind === p.kind)?.feature;
    if (f && !requireFeature(f)) { onOpenChange(false); return; }
    onPick(p); onOpenChange(false);
  };
  const item = 'flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-xs text-fg data-[selected=true]:bg-hover data-[disabled=true]:opacity-50';
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/40" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-[12%] z-[81] w-[560px] max-w-[94vw] -translate-x-1/2 overflow-hidden rounded-xl bg-raised shadow-pop">
          <Dialog.Title className="sr-only">Add a step</Dialog.Title>
          <Command loop>
            <div className="flex items-center gap-2 border-b border-line px-3">
              <Icon name="Search" size={14} className="text-fg-subtle" />
              <Command.Input autoFocus placeholder="Search steps and tools, for example csv, request, if, resize" className="h-10 flex-1 bg-transparent text-[13px] text-fg placeholder:text-fg-subtle focus:outline-none" />
            </div>
            <Command.List className="max-h-[440px] overflow-auto p-1 scroll-thin">
              <Command.Empty className="p-5 text-center text-xs text-fg-subtle">Nothing matches</Command.Empty>
              {GROUPS.filter((g) => g.id !== 'tool').map((g) => (
                <Command.Group key={g.id} heading={g.label} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-fg-subtle">
                  {STEP_KINDS.filter((k) => k.group === g.id).map((k) => (
                    <Command.Item key={k.kind} value={`${k.label} ${k.kind} ${k.description}`} onSelect={() => pick({ kind: k.kind })} className={item}>
                      <Icon name={k.icon} size={13} className="shrink-0 text-accent" />
                      <span className="shrink-0 font-medium">{k.label}</span>
                      <span className="truncate text-fg-subtle">{k.description}</span>
                      {k.feature && !can(licence, k.feature) && <span className="ml-auto shrink-0 rounded bg-accent/15 px-1.5 text-[10px] font-semibold uppercase text-accent" title="Needs Devvy Studio Pro">Pro</span>}
                      {k.needsEngine && <span className={`ml-auto shrink-0 text-[10px] uppercase ${HOSTED ? 'text-warn' : 'text-info'}`} title="Runs in the desktop app and VS Code">desktop app</span>}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
              {tools.map(({ c, modes, views }) => (
                <Command.Group key={c.id} heading={`Tools: ${c.name}`} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-fg-subtle">
                  {modes.map(({ t, m }) => (
                    <Command.Item key={`${t.id}/${m.id}`} value={`${m.name} ${t.name} ${m.id} ${(m.keywords ?? []).join(' ')} ${c.name}`} onSelect={() => pick({ kind: 'tool', tool: m.id, name: m.name })} className={item}>
                      <Icon name={t.icon ?? c.icon} size={13} className="shrink-0 text-fg-subtle" />
                      <span className="truncate">{m.name}</span>
                      <span className="truncate text-fg-subtle">{t.name}</span>
                      {m.runsOn === 'backend' && <span className="ml-auto shrink-0 text-[10px] uppercase text-info">backend</span>}
                    </Command.Item>
                  ))}
                  {views.map((t) => (
                    <Command.Item key={t.id} disabled value={`${t.name} ${t.id} ${c.name} interactive`} className={item}>
                      <Icon name={t.icon ?? c.icon} size={13} className="shrink-0 text-fg-subtle" />
                      <span className="truncate">{t.name}</span>
                      <span className="ml-auto shrink-0 text-2xs text-fg-subtle">Interactive screen: cannot be a step</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

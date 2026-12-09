/**
 * "My team" and "My industry" (core/audiences.ts): set once, they pin a "For <team>" section at the
 * top of the tools list and preselect Home's team browse. Set on a fresh profile's Home (FirstRunTeam),
 * in Settings (MyTeamFields), or from the pinned section's menu (MyTeamMenu). Inside VS Code they are
 * the devvy.myTeam / devvy.myIndustry settings too (platform/hostTeam.ts).
 */
import { useState } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { INDUSTRIES, TEAMS, audienceDef, type IndustryId, type TeamId } from '~/core/audiences';
import { useStore } from '~/state/store';
import { Button, Icon, IconButton, Select } from '~/components/ui';
import { cn } from '~/lib/util';

/** Set or clear them (null clears; undefined leaves it). Answers the first-run cards too. */
export function setMyTeam(team: TeamId | null | undefined, industry?: IndustryId | null) {
  const s = useStore.getState();
  s.set({
    ...(team !== undefined ? { myTeam: team } : {}),
    ...(industry !== undefined ? { myIndustry: industry } : {}),
    teamAsked: true,
  });
}

/** "For Marketing & Content", "For Healthcare": the pinned section's name. */
export function myTeamTitle(team: string | null, industry: string | null): { title: string; sub?: string } {
  const t = team ? audienceDef(team)?.name : undefined;
  const i = industry ? audienceDef(industry)?.name : undefined;
  if (t) return { title: `For ${t}`, sub: i };
  return { title: i ? `For ${i}` : '' };
}

const itemCls = 'relative flex h-7 cursor-default select-none items-center gap-2 rounded-md pl-7 pr-2 text-xs text-fg outline-none data-[highlighted]:bg-hover';

/** The pinned section's "Change" button: pick another team or industry (one click to open, one to pick). */
export function MyTeamMenu() {
  const team = useStore((s) => s.myTeam);
  const industry = useStore((s) => s.myIndustry);
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild><IconButton label="Change my team" icon="ChevronsUpDown" size={13} className="h-6 w-6" /></Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={4} collisionPadding={8}
          className="z-[90] max-h-[min(460px,var(--radix-dropdown-menu-content-available-height))] min-w-[210px] overflow-auto rounded-lg bg-raised p-1 shadow-pop scroll-thin">
          <Menu.Label className="eyebrow px-2 pb-1 pt-1.5">My team</Menu.Label>
          <Menu.RadioGroup value={team ?? ''} onValueChange={(v) => setMyTeam((v || null) as TeamId | null)}>
            {TEAMS.map((t) => (
              <Menu.RadioItem key={t.id} value={t.id} className={itemCls}>
                <Menu.ItemIndicator className="absolute left-2"><Icon name="Check" size={12} className="text-accent" /></Menu.ItemIndicator>
                <Icon name={t.icon} size={12} className="text-fg-subtle" />{t.name}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
          <Menu.Separator className="my-1 h-px bg-line" />
          <Menu.Label className="eyebrow px-2 pb-1 pt-1.5">My industry <span className="normal-case tracking-normal text-fg-subtle">(optional)</span></Menu.Label>
          <Menu.RadioGroup value={industry ?? ''} onValueChange={(v) => setMyTeam(undefined, (v || null) as IndustryId | null)}>
            <Menu.RadioItem value="" className={itemCls}>
              <Menu.ItemIndicator className="absolute left-2"><Icon name="Check" size={12} className="text-accent" /></Menu.ItemIndicator>
              <span className="text-fg-muted">No industry</span>
            </Menu.RadioItem>
            {INDUSTRIES.map((t) => (
              <Menu.RadioItem key={t.id} value={t.id} className={itemCls}>
                <Menu.ItemIndicator className="absolute left-2"><Icon name="Check" size={12} className="text-accent" /></Menu.ItemIndicator>
                <Icon name={t.icon} size={12} className="text-fg-subtle" />{t.name}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** Settings: two pickers, each with "None". */
export function MyTeamFields() {
  const team = useStore((s) => s.myTeam);
  const industry = useStore((s) => s.myIndustry);
  return (
    <span className="flex gap-1.5">
      <span className="w-[150px]"><Select aria-label="My team" value={team ?? ''} onChange={(v) => setMyTeam((v || null) as TeamId | null)}
        choices={[{ value: '', label: 'No team' }, ...TEAMS.map((t) => ({ value: t.id, label: t.name }))]} /></span>
      <span className="w-[150px]"><Select aria-label="My industry" value={industry ?? ''} onChange={(v) => setMyTeam(undefined, (v || null) as IndustryId | null)}
        choices={[{ value: '', label: 'No industry' }, ...INDUSTRIES.map((t) => ({ value: t.id, label: t.name }))]} /></span>
    </span>
  );
}

/**
 * Home on a fresh profile: "What do you work on?" A team, and optionally an industry; or Skip.
 * Answering or skipping also answers the older first-run focus card, so only one card is ever asked.
 */
export function FirstRunTeam() {
  const [team, setTeam] = useState<TeamId | null>(null);
  const [industry, setIndustry] = useState<IndustryId | null>(null);
  const done = (save: boolean) => {
    if (save) setMyTeam(team, industry);
    else setMyTeam(undefined);
    useStore.getState().set({ focusAsked: true });
  };
  const chip = (on: boolean, icon: string, label: string, onClick: () => void) => (
    <button key={label} type="button" aria-pressed={on} onClick={onClick}
      className={cn('flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors',
        on ? 'border-accent/60 bg-accent/15 text-fg' : 'border-line text-fg-muted hover:border-line-strong hover:bg-raised hover:text-fg')}>
      <Icon name={on ? 'CircleCheck' : icon} size={12} className={on ? 'text-accent' : 'text-fg-subtle'} />{label}
    </button>
  );
  return (
    <section className="relative mt-5 rounded-xl border border-line bg-raised/40 p-4 pr-10" aria-labelledby="pick-team" data-testid="first-run-team">
      <IconButton label="Dismiss" icon="X" onClick={() => done(false)} className="absolute right-2 top-2" />
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="pick-team" className="text-[13px] font-semibold text-fg">What do you work on?</h2>
        <p className="text-2xs text-fg-subtle">Your team’s tools are pinned at the top of the list. Every tool stays one click away; change it any time in Settings.</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Team">
        {TEAMS.map((t) => chip(team === t.id, t.icon, t.name, () => setTeam(team === t.id ? null : t.id as TeamId)))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-2xs text-fg-subtle">Industry <span className="opacity-80">(optional)</span></span>
        <span className="w-[190px]"><Select aria-label="Industry" value={industry ?? ''} onChange={(v) => setIndustry((v || null) as IndustryId | null)}
          choices={[{ value: '', label: 'Any industry' }, ...INDUSTRIES.map((t) => ({ value: t.id, label: t.name }))]} /></span>
        <span className="ml-auto flex items-center gap-1.5">
          <Button variant="ghost" onClick={() => done(false)}>Skip for now</Button>
          <Button variant="primary" disabled={!team} onClick={() => done(true)}>Pin my team’s tools</Button>
        </span>
      </div>
    </section>
  );
}

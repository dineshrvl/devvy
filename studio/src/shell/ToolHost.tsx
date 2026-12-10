import { Component, lazy, Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { getTool } from '~/core/registry';
import type { Tool } from '~/core/types';
import { stateKey, tabStudio, useStore, type Tab } from '~/state/store';
import { studioById, studioView, type StudioView } from '~/core/nav';
import { hostStudio, isSingleToolView } from '~/platform/host';
import { isMobile } from '~/platform/surface';
import { StudioBar } from './StudioBar';
import { Button, Empty } from '~/components/ui';
import { ToolFrame } from '~/workbench/ToolFrame';
import Workbench from '~/workbench/Workbench';
import { unlocked, useLicence } from '~/platform/license';
import { ProLock } from './Licence';
import { useNeedsAccount } from '~/platform/hosted';
import { HostedGate } from './HostedGate';
import { useBlocked } from '~/access/runtime';
import { ReportButton } from '~/components/ReportButton';
import { noteToolError } from '~/platform/toolErrors';
import { noteToolUse } from '~/platform/usage';

/** What a tool turned off for the active role shows instead of itself (access/policy.ts). */
export function BlockedTool({ reason, onClose }: { reason: string; onClose?: () => void }) {
  return (
    <Empty icon="ShieldOff" title="This tool is turned off" hint={reason}>
      <div className="mt-1 max-w-xs text-2xs text-fg-subtle">Ask your administrator if you need it. Settings &gt; Tool access shows the policy on this device.</div>
      {onClose && <Button className="mt-2" onClick={onClose}>Close tab</Button>}
    </Empty>
  );
}

class Boundary extends Component<{ children: ReactNode; onClose: () => void; tool: Tool }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { noteToolError(this.props.tool.id, error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Empty icon="Bug" title="This tool hit a problem" hint={<span className="font-mono">{this.state.error.message}</span>}>
        <div className="mt-2 flex flex-wrap justify-center gap-2"><Button onClick={() => this.setState({ error: null })}>Try again</Button><Button variant="ghost" onClick={this.props.onClose}>Close tab</Button>
          <ReportButton error={this.state.error.message || String(this.state.error)} tool={{ id: this.props.tool.id, name: this.props.tool.name }} /></div>
      </Empty>
    );
  }
}

function ViewTool({ tool, tab, active }: { tool: Tool; tab: Tab; active: boolean }) {
  const View = useMemo(() => lazy(tool.view!), [tool]);
  const fullscreen = useStore((s) => s.fullscreen);
  const licence = useLicence((s) => s.status);
  const gated = useNeedsAccount(tool);
  const open = !gated && unlocked(licence, tool);
  // A screen opened and usable counts as a use (opt-in usage counts, platform/usage.ts; off by default).
  useEffect(() => { if (open) noteToolUse(tool.id); }, [open, tool.id]);
  if (gated) return <ToolFrame tool={tool} favSlug={tool.id} active={active}><HostedGate tool={tool} /></ToolFrame>;
  if (!unlocked(licence, tool)) return <ToolFrame tool={tool} favSlug={tool.id} active={active}><ProLock tool={tool} /></ToolFrame>;
  return (
    <ToolFrame tool={tool} favSlug={tool.id} active={active}>
      <Suspense fallback={<div className="p-6 text-xs text-fg-subtle">Loading…</div>}>
        <View tabId={stateKey(tab)} entry={tab.entry} fullscreen={fullscreen} />
      </Suspense>
    </ToolFrame>
  );
}

/** The studio a tab shows, when it has more than one place to go (core/nav.ts); not in a tool's own editor tab (a studio's editor tab in the IDE shows it). */
export function useTabStudio(tab: Tab): StudioView | undefined {
  useStore((s) => s.access);
  const id = tabStudio(tab);
  // A phone shows one tool at a time, without its studio's section bar.
  if (!id || (isSingleToolView() && !hostStudio()) || isMobile()) return undefined;
  const s = studioById(id);
  const v = s && studioView(s);
  return v && !v.single ? v : undefined;
}

/**
 * A tab: its screen, under its studio's sections when it is in one. The other screens opened in the
 * studio tab stay mounted (hidden) once visited, so a screen keeps its state when you come back to it.
 */
export function ToolHost({ tab, active }: { tab: Tab; active: boolean }) {
  const sv = useTabStudio(tab);
  const visited = useRef(new Set<string>());
  if (!sv) return <ScreenHost tab={tab} active={active} />;
  visited.current.add(tab.toolId);
  const screens: Tab[] = [tab];
  for (const id of visited.current) {
    const o = tab.others?.[id];
    if (id !== tab.toolId && o) screens.push({ ...tab, toolId: id, modeId: o.modeId, entry: o.entry, key: o.key, section: o.section, others: undefined });
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <StudioBar tab={tab} sv={sv} />
      <div className="relative min-h-0 flex-1">
        {screens.map((t) => (
          <div key={stateKey(t)} className={t.toolId === tab.toolId ? 'absolute inset-0' : 'absolute inset-0 hidden'}>
            <ScreenHost tab={t} active={active && t.toolId === tab.toolId} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** One screen of a tab. */
function ScreenHost({ tab, active }: { tab: Tab; active: boolean }) {
  const closeTab = useStore((s) => s.closeTab);
  useStore((s) => s.userTools);
  const tool = getTool(tab.toolId);
  const blocked = useBlocked(tool);
  if (blocked) return <div role="alert" className="h-full"><BlockedTool reason={blocked} onClose={() => closeTab(tab.id)} /></div>;
  if (!tool) return <Empty icon="PackageX" title="This tool is no longer available"><Button className="mt-2" onClick={() => closeTab(tab.id)}>Close tab</Button></Empty>;
  return (
    <Boundary onClose={() => closeTab(tab.id)} tool={tool}>
      {tool.view ? <ViewTool tool={tool} tab={tab} active={active} /> : <Workbench tool={tool} tab={tab} active={active} />}
    </Boundary>
  );
}

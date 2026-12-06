import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import * as TooltipP from '@radix-ui/react-tooltip';
import '~/workbench/monaco'; // legacy @monaco-editor/react editors load Monaco from the bundle
import './legacy.css';
import { installBackendBase } from '@/lib/http';
import { useStore } from '~/state/store';
import type { ToolViewProps } from '~/core/types';
import { liveLegacyTab, setLiveLegacyTab, startLegacySweep, writeLegacyTab, type LegacyTab } from './tabState';

export type { LegacyTab } from './tabState';

installBackendBase();

export type SetLegacyTabs = (next: LegacyTab[] | ((prev: LegacyTab[]) => LegacyTab[])) => void;
export interface LegacyToolProps {
  toolId: string;
  tab: LegacyTab;
  tabs: LegacyTab[];
  setTabs: SetLegacyTabs;
  /** Monaco theme of the app: pass it to every editor. */
  editorTheme: 'devvy-dark' | 'devvy-light';
}

function normalise(stored: LegacyTab | null, tabId: string, toolId: string, name: string): LegacyTab {
  const data = stored?.data && typeof stored.data === 'object' && !Array.isArray(stored.data) ? stored.data : {};
  return { ...(stored ?? {}), tabId, id: toolId, name, data };
}

interface AdapterProps {
  /** v2 tab id */
  tabId: string;
  /** v1 tool id, passed to the tool as `toolId` and `tab.id` */
  toolId: string;
  name: string;
  component: ComponentType<any>;
  /** Extra props for components that were not tab tools in v1. */
  extra?: Record<string, unknown>;
}

/** Renders a devvy v1 tool inside a studio tab, giving it the tab props v1's App.js provided. */
export function Adapter({ tabId, toolId, name, component: Component, extra }: AdapterProps) {
  const theme = useStore((s) => s.theme);
  const [tab, setTab] = useState<LegacyTab>(() => normalise(liveLegacyTab(tabId), tabId, toolId, name));
  const tabRef = useRef(tab);
  tabRef.current = tab;
  setLiveLegacyTab(tab);

  useEffect(() => { startLegacySweep(); }, []);

  const setTabs = useCallback<SetLegacyTabs>((next) => {
    setTab((prev) => {
      const list = typeof next === 'function' ? next([prev]) : next;
      const mine = Array.isArray(list) ? list.find((t) => t && t.tabId === tabId) : undefined;
      return mine && mine !== prev ? normalise(mine, tabId, toolId, name) : prev;
    });
  }, [tabId, toolId, name]);

  // Save shortly after the last change, and immediately when the page is closing.
  const dirty = useRef(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    dirty.current = true;
    const t = setTimeout(() => { dirty.current = false; writeLegacyTab(tabRef.current); }, 400);
    return () => clearTimeout(t);
  }, [tab]);
  useEffect(() => {
    const flush = () => {
      if (!dirty.current) return;
      dirty.current = false;
      if (useStore.getState().tabs.some((t) => t.id === tabId)) writeLegacyTab(tabRef.current);
    };
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); };
  }, [tabId]);

  const tabs = useMemo(() => [tab], [tab]);
  return (
    // kit IconButton/Tip need a provider; nesting inside the shell's own provider is fine.
    <TooltipP.Provider delayDuration={300}>
      <div className="devvy-legacy flex h-full min-h-0 w-full flex-col overflow-auto scroll-thin bg-canvas text-[13px] leading-5 text-fg">
        <div className="h-full min-h-0">
          <Component toolId={toolId} tab={tab} tabs={tabs} setTabs={setTabs}
            editorTheme={theme === 'dark' ? 'devvy-dark' : 'devvy-light'} {...extra} />
        </div>
      </div>
    </TooltipP.Provider>
  );
}

/** Builds the default export of a screen's view module. */
export function legacyView(component: ComponentType<any>, toolId: string, name: string, extra?: Record<string, unknown>) {
  function LegacyView({ tabId }: ToolViewProps) {
    return <Adapter tabId={tabId} toolId={toolId} name={name} component={component} extra={extra} />;
  }
  LegacyView.displayName = `Legacy(${toolId})`;
  return LegacyView;
}

/**
 * The app inside one editor tab (the VS Code extension's tool tabs and document editors): the tool
 * and nothing else. The editor's own tabs, splits and sidebar replace the app's icon rail, side
 * panel, tab bar, top bar and status bar. A tool tab can also show Settings instead of a tool, with
 * the environments and variables, service connections and cloud accounts as its sections: they set
 * the tools up rather than being tools.
 */
import { lazy, Suspense } from 'react';
import { Empty, Icon } from '~/components/ui';
import { useStore } from '~/state/store';
import { cn } from '~/lib/util';
import { hostPage, useSettingsSection, type SettingsSection } from '~/platform/hostApp';
import { isDocumentView } from '~/platform/host';
import { ToolHost } from './ToolHost';
import { VariablesPane } from './Variables';
import { SettingsBody } from './Settings';
import { MyToolsManager } from './MyTools';
import { AccessSettings } from '~/access/AccessSettings';
import { useBlocked } from '~/access/runtime';
import { findEntry, getTool } from '~/core/registry';
import { BlockedTool } from './ToolHost';

const ServiceConnections = lazy(() => import('~/tools/devvy/_views/Connections'));
const CloudAccounts = lazy(() => import('~/connect/Connections').then((m) => ({ default: m.ConnectionsPanel })));

const SECTIONS: { id: SettingsSection; label: string; icon: string; hint: string }[] = [
  { id: 'general', label: 'General', icon: 'SlidersHorizontal', hint: 'Theme, licence, tool packs and the backend.' },
  { id: 'variables', label: 'Variables', icon: 'Variable', hint: 'Write {{name}} in any tool input or text option to use a variable of the active environment.' },
  { id: 'connections', label: 'Connections', icon: 'PlugZap', hint: '' },
  { id: 'cloud', label: 'Cloud accounts', icon: 'Cloud', hint: 'Google Drive and Sheets, OneDrive, SharePoint and Dropbox, to open, save and sync documents.' },
  { id: 'tools', label: 'My tools', icon: 'Hammer', hint: 'Your own tools: scripts, fronts for your own HTTP services and web apps. Edit one to open it in the Tool Builder.' },
  { id: 'access', label: 'Tool access', icon: 'ShieldCheck', hint: 'Turn tools off by role on this device, with an admin lock. Pro and Enterprise.' },
];

/**
 * A section that is a tool of its own (Connections, Cloud accounts) is turned off with it. `tool` may
 * be a screen id or an alias (cloud-connections is an alias of Cloud Files): both resolve to the screen.
 */
export const guardedTool = (id: string) => getTool(id) ?? findEntry(id)?.tool;

function Guarded({ tool, children }: { tool: string; children: React.ReactNode }) {
  const off = useBlocked(guardedTool(tool));
  return off ? <BlockedTool reason={off} /> : <>{children}</>;
}

function SettingsPage() {
  const { section, set } = useSettingsSection();
  const cur = SECTIONS.find((x) => x.id === section) ?? SECTIONS[0];
  return (
    <div className="flex h-full bg-panel">
      <nav aria-label="Settings" className="w-44 shrink-0 border-r border-line p-2">
        <h1 className="px-2 pb-2 pt-2 text-[13px] font-semibold text-fg">Settings</h1>
        {SECTIONS.map((x) => (
          <button key={x.id} onClick={() => set(x.id)} aria-current={x.id === section ? 'page' : undefined}
            className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs',
              x.id === section ? 'bg-accent/10 font-medium text-fg' : 'text-fg-muted hover:bg-hover hover:text-fg')}>
            <Icon name={x.icon} size={14} />{x.label}
          </button>
        ))}
      </nav>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="border-b border-line px-5 py-3">
          <h2 className="text-[13px] font-semibold text-fg">{cur.label}</h2>
          {cur.hint && <p className="mt-0.5 text-2xs text-fg-subtle">{cur.hint}</p>}
        </header>
        <div className="min-h-0 flex-1 overflow-auto scroll-thin">
          <Suspense fallback={<div className="p-5 text-xs text-fg-subtle">Loading…</div>}>
            {section === 'general' && <div className="mx-auto max-w-[640px] space-y-5 p-5"><SettingsBody /></div>}
            {section === 'variables' && <div className="mx-auto flex h-full max-w-[760px] flex-col"><VariablesPane /></div>}
            {section === 'connections' && <Guarded tool="devvy-connections"><div className="h-full"><ServiceConnections tabId="settings-connections" fullscreen={false} /></div></Guarded>}
            {section === 'cloud' && <Guarded tool="cloud-connections"><div className="mx-auto max-w-[760px]"><CloudAccounts /></div></Guarded>}
            {section === 'tools' && <div className="mx-auto max-w-[760px] p-5"><MyToolsManager variant="settings" /></div>}
            {section === 'access' && <div className="mx-auto max-w-[760px] p-5"><AccessSettings /></div>}
          </Suspense>
        </div>
      </main>
    </div>
  );
}

export function SingleTool() {
  const page = hostPage();
  const tab = useStore((s) => s.tabs.find((t) => t.id === s.activeTabId) ?? s.tabs[0]);
  if (page === 'settings') return <SettingsPage />;
  // A document editor gets its file from the editor a moment after it starts.
  if (!tab && isDocumentView()) return <div className="p-6 text-xs text-fg-subtle">Loading…</div>;
  if (!tab) return <Empty icon="PackageX" title="This tool is not available" hint="Close this tab and open the tool again from the Devvy view." />;
  return <div className="h-full"><ToolHost tab={tab} active /></div>;
}

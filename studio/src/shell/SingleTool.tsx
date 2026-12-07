/**
 * The app inside one editor tab (the VS Code extension's tool tabs and document editors): the tool
 * and nothing else. The editor's own tabs, splits and sidebar replace the app's icon rail, side
 * panel, tab bar, top bar and status bar. A tool tab can also show a page instead of a tool: the
 * settings, or the environments and their variables.
 */
import { Empty } from '~/components/ui';
import { useStore } from '~/state/store';
import { hostPage } from '~/platform/hostApp';
import { isDocumentView } from '~/platform/host';
import { ToolHost } from './ToolHost';
import { VariablesPane } from './Variables';
import { SettingsBody } from './Settings';

export function SingleTool() {
  const page = hostPage();
  const tab = useStore((s) => s.tabs.find((t) => t.id === s.activeTabId) ?? s.tabs[0]);
  if (page === 'settings') {
    return (
      <div className="h-full overflow-auto bg-panel scroll-thin">
        <div className="mx-auto max-w-[640px] space-y-5 p-5"><h1 className="text-[13px] font-semibold text-fg">Settings</h1><SettingsBody /></div>
      </div>
    );
  }
  if (page === 'variables') {
    return (
      <div className="flex h-full flex-col bg-panel">
        <div className="mx-auto flex min-h-0 w-full max-w-[760px] flex-1 flex-col">
          <h1 className="px-3 pt-4 text-[13px] font-semibold text-fg">Environments and variables</h1>
          <p className="px-3 pb-2 text-2xs text-fg-subtle">Write <code className="font-mono">{'{{name}}'}</code> in any tool input or text option to use a variable of the active environment.</p>
          <VariablesPane />
        </div>
      </div>
    );
  }
  // A document editor gets its file from the editor a moment after it starts.
  if (!tab && isDocumentView()) return <div className="p-6 text-xs text-fg-subtle">Loading…</div>;
  if (!tab) return <Empty icon="PackageX" title="This tool is not available" hint="Close this tab and open the tool again from the Devvy view." />;
  return <div className="h-full"><ToolHost tab={tab} active /></div>;
}

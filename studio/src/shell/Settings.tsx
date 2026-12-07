import { APP_VERSION } from '~/platform/version';
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Licences } from './Licences';
import { LicencePanel } from './Licence';
import { BrandSection } from './BrandSection';
import { useBrand } from '~/platform/brand';
import { ToolPacksSection } from '~/toolpacks/ToolPacksSection';
import { useStore } from '~/state/store';
import { BACKEND_URL } from '~/platform/api';
import { Button, Icon, IconButton, Kbd, Segmented } from '~/components/ui';
import { RestartEngine } from './RestartEngine';

const KEYS: [string, string[]][] = [
  ['Search tools', ['⌘', 'K']], ['Run the current tool', ['⌘', '↵']], ['Fullscreen', ['⌘', '⇧', 'F']],
  ['Toggle sidebar', ['⌘', 'B']], ['Close tab', ['⌥', 'W']], ['Settings', ['⌘', ',']],
];

export function Settings() {
  const s = useStore();
  const [licences, setLicences] = useState(false);
  const brand = useBrand((x) => x.brand);
  return (<>
    <Licences open={licences} onOpenChange={setLicences} />
    <Dialog.Root open={s.settingsOpen} onOpenChange={(v) => s.set({ settingsOpen: v })}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-[71] w-[min(560px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="flex h-11 items-center justify-between border-b border-line pl-4 pr-2">
            <Dialog.Title className="text-[13px] font-semibold">Settings</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <div className="max-h-[70vh] space-y-5 overflow-auto p-4 scroll-thin">
            <LicencePanel />
            <ToolPacksSection />
            <BrandSection />
            <Row title="Theme" hint="Editors follow the app theme.">
              <Segmented value={s.theme} onChange={(v) => s.set({ theme: v })} items={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} />
            </Row>
            <Row title="Clicking a tool" hint="In the side panel. Ctrl/Cmd-click does the other. Duplicate a tab from its menu.">
              <Segmented value={s.toolClick ?? 'new'} onChange={(v) => s.set({ toolClick: v })} items={[{ value: 'new', label: 'New tab' }, { value: 'reuse', label: 'Its open tab' }]} />
            </Row>
            <Row title="Backend" hint={<span className="font-mono">{BACKEND_URL}</span>}>
              <span className="flex items-center gap-1.5 text-xs text-fg-muted"><span className={`h-2 w-2 rounded-full ${s.backendUp ? 'bg-ok' : 'bg-fg-subtle'}`} />{s.backendUp ? 'Connected' : 'Offline'}<RestartEngine className="ml-1 text-xs" /></span>
            </Row>
            <Row title="Environments and variables" hint="Used as {{name}} in any tool.">
              <Button onClick={() => s.set({ settingsOpen: false, pane: 'variables', sidebarOpen: true })}><Icon name="Variable" size={13} />Open</Button>
            </Row>
            <Row title="Connections" hint="Google Drive and Sheets, OneDrive, SharePoint and Dropbox accounts.">
              <Button onClick={() => { s.set({ settingsOpen: false }); void import('~/connect/dialogs').then((m) => m.openConnections()); }}><Icon name="Plug" size={13} />Manage</Button>
            </Row>
            <Row title="Saved data" hint="Open tabs, favourites, variables and your own tools are stored on this device.">
              <Button variant="danger" onClick={() => { if (confirm('Close all tabs and clear recent tools? Favourites, variables and your tools are kept.')) s.set({ tabs: [], activeTabId: null, recents: [] }); }}>Reset workspace</Button>
            </Row>
            <Row title="About" hint={`${brand?.name ? `${brand.name}, built on Devvy Studio` : 'Devvy Studio'} ${APP_VERSION} · open-source core under the GNU AGPL v3`}>
              <Button onClick={() => setLicences(true)}><Icon name="Scale" size={13} />Open-source licences</Button>
            </Row>
            <div>
              <div className="eyebrow mb-2">Keyboard</div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                {KEYS.map(([l, k]) => <div key={l} className="flex items-center justify-between text-xs text-fg-muted">{l}<span className="flex gap-1">{k.map((x) => <Kbd key={x}>{x}</Kbd>)}</span></div>)}
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </>);
}

function Row({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0"><div className="text-xs font-medium text-fg">{title}</div>{hint && <div className="truncate text-2xs text-fg-subtle">{hint}</div>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

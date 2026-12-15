import { APP_VERSION, updatesHere } from '~/platform/version';
import { lazy, Suspense, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Licences } from './Licences';
import { LicencePanel } from './Licence';
import { BrandSection } from './BrandSection';
import { useBrand } from '~/platform/brand';
import { ToolPacksSection } from '~/toolpacks/ToolPacksSection';
import { useStore } from '~/state/store';
import { backendUrl } from '~/platform/api';
import { useLocalEngine } from '~/platform/localEngine';
import { HOSTED } from '~/platform/hosted';
import { COMPANY_WEB } from '~/platform/companyState';
import { Button, Icon, IconButton, Kbd, Segmented } from '~/components/ui';
import { RestartEngine } from './RestartEngine';
import { ConnectedWebsites, HostedLocalRow } from './LocalEngine';
import { EngineSection } from './EngineSection';
import { THEMES, type ThemeDef } from '~/state/themes';
import { cn } from '~/lib/util';
import { inHost, isSingleToolView, request } from '~/platform/host';
import { MyToolsManager } from './MyTools';
import { MyTeamFields } from './MyTeam';
import { AccessSettings } from '~/access/AccessSettings';
import { activeRole } from '~/access/policy';
import { askConfirm } from '~/components/ask';
import { edition, hidesDevvy, licensingOff, productName, shortName, shows } from '~/platform/edition';
import { isMobile } from '~/platform/surface';
import { VariablesPane } from './Variables';

// Usage counts, email updates and the Discord: loaded when Settings opens (keeps app-main small).
const StayInTouch = lazy(() => import('./StayInTouch'));
// Company tool catalogs (onboarded tools from a hosted Devvy): loaded when Settings opens.
const ToolCatalogsSection = lazy(() => import('~/usertools/pkg/CatalogSection'));
// Updates of the desktop app: version, last check, "Check for updates" (platform/version.ts).
const UpdateSection = lazy(() => import('./UpdateSection'));
// Where tools run: this computer or the company server (platform/companyServer.ts).
const CompanyServerSection = lazy(() => import('./CompanyServer'));
// Two screens that are settings rather than tools. Their old ids (devvy-connections, pdf-ocr-languages) still open them as tabs.
const ServiceConnections = lazy(() => import('~/tools/devvy/_views/Connections'));
const OcrLanguages = lazy(() => import('~/tools/pdf/_OcrLanguagesView'));

const KEYS: [string, string[]][] = [
  ['Search tools', ['⌘', 'K']], ['Run the current tool', ['⌘', '↵']], ['Fullscreen', ['⌘', '⇧', 'F']],
  ['Toggle sidebar', ['⌘', 'B']], ['Close tab', ['⌥', 'W']], ['Settings', ['⌘', ',']],
];

/** A page of Settings in a dialog of its own, over the Settings dialog (My tools, Tool access). */
export function SettingsPage({ title, open, onOpenChange, children, wide }: { title: string; open: boolean; onOpenChange: (v: boolean) => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[72] bg-black/40 animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined} className={cn('fixed left-1/2 top-1/2 z-[73] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl bg-panel shadow-pop animate-in fade-in-0 zoom-in-95', wide ? 'w-[min(1100px,96vw)]' : 'w-[min(680px,94vw)]')}>
          <div className="flex h-11 items-center justify-between border-b border-line pl-4 pr-2">
            <Dialog.Title className="text-[13px] font-semibold">{title}</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <div className={wide ? 'h-[75vh] overflow-hidden' : 'max-h-[75vh] overflow-auto p-4 scroll-thin'}>{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Settings() {
  const s = useStore();
  const [licences, setLicences] = useState(false);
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
            <SettingsBody onLicences={() => setLicences(true)} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </>);
}

/**
 * What Settings shows: in the app's dialog, or as a page of its own in an editor tab (shell/SingleTool),
 * where the rows about the app's own tabs and side panel do not apply.
 */
export function SettingsBody({ onLicences }: { onLicences?: () => void }) {
  const s = useStore();
  const brand = useBrand((x) => x.brand);
  const single = isSingleToolView();
  const [licences, setLicences] = useState(false);
  const openLicences = onLicences ?? (() => setLicences(true));
  const [page, setPage] = useState<'tools' | 'access' | 'services' | 'ocr' | 'variables' | null>(null);
  const userTools = useStore((x) => x.userTools.length);
  const role = activeRole(s.access);
  // The backend in use now (the desktop app can move the engine, the web app can pair with one).
  // Read on each render; the engine's state and the pairing status re-render this.
  useLocalEngine((x) => `${x.status}:${x.port}`);
  const currentBackend = backendUrl();
  return (<>
    {!onLicences && <Licences open={licences} onOpenChange={setLicences} />}
    <ThemePicker />
    {!licensingOff() && <LicencePanel />}
    {shows('toolPacks') && <ToolPacksSection />}
    <Suspense fallback={null}><ToolCatalogsSection /></Suspense>
    {!edition() && <BrandSection />}
    <Row title="My team" hint="Its tools are pinned at the top of the tool list.">
      <MyTeamFields />
    </Row>
    {!single && <Row title="Clicking a tool" hint="In the side panel. Ctrl/Cmd-click does the other. Duplicate a tab from its menu.">
      <Segmented value={s.toolClick ?? 'new'} onChange={(v) => s.set({ toolClick: v })} items={[{ value: 'new', label: 'New tab' }, { value: 'reuse', label: 'Its open tab' }]} />
    </Row>}
    <Row title="Backend" hint={<span className="font-mono">{currentBackend}</span>}>
      <span className="flex items-center gap-1.5 text-xs text-fg-muted"><span className={`h-2 w-2 rounded-full ${s.backendUp ? 'bg-ok' : 'bg-fg-subtle'}`} />{s.backendUp ? 'Connected' : 'Offline'}<RestartEngine className="ml-1 text-xs" /></span>
    </Row>
    <EngineSection />
    {(!HOSTED || COMPANY_WEB) && <Suspense fallback={null}><CompanyServerSection /></Suspense>}
    <HostedLocalRow />
    <ConnectedWebsites />
    {/* In an editor tab these are sections of the Settings page itself (shell/SingleTool). */}
    {!single && <Row title="Environments and variables" hint="Used as {{name}} in any tool.">
      <Button onClick={() => isMobile() ? setPage('variables') : s.set({ settingsOpen: false, pane: 'variables', sidebarOpen: true })}><Icon name="Variable" size={13} />Open</Button>
    </Row>}
    {!single && <SettingsPage title="Environments and variables" open={page === 'variables'} onOpenChange={(v) => setPage(v ? 'variables' : null)}><VariablesPane /></SettingsPage>}
    {!single && <Row title="Connections" hint="Google Drive and Sheets, OneDrive, SharePoint and Dropbox accounts.">
      <Button onClick={() => { s.set({ settingsOpen: false }); void import('~/connect/dialogs').then((m) => m.openConnections()); }}><Icon name="Plug" size={13} />Manage</Button>
    </Row>}
    {!single && <Row title="Service connections" hint="Endpoints and credentials for the DevOps, data and AI screens: LLM provider, Git, Kafka, Filebeat, Vector, data sources, execution hosts and S3.">
      <Button onClick={() => setPage('services')}><Icon name="PlugZap" size={13} />Manage</Button>
    </Row>}
    {!single && <Row title="OCR languages" hint="Languages text recognition can read. Download more to the backend.">
      <Button onClick={() => setPage('ocr')}><Icon name="Languages" size={13} />Manage</Button>
    </Row>}
    {!single && <SettingsPage wide title="Service connections" open={page === 'services'} onOpenChange={(v) => setPage(v ? 'services' : null)}>
      <Suspense fallback={null}><ServiceConnections tabId="settings:devvy-connections" fullscreen={false} /></Suspense></SettingsPage>}
    {!single && <SettingsPage wide title="OCR languages" open={page === 'ocr'} onOpenChange={(v) => setPage(v ? 'ocr' : null)}>
      <Suspense fallback={null}><OcrLanguages tabId="settings:pdf-ocr-languages" fullscreen={false} /></Suspense></SettingsPage>}
    {!single && shows('toolBuilder') && <Row title="My tools" hint={`${userTools ? `${userTools} tool${userTools === 1 ? '' : 's'} of your own` : 'Scripts, your own HTTP services and web apps'}, stored on this device.`}>
      <Button onClick={() => setPage('tools')}><Icon name="Hammer" size={13} />Manage</Button>
    </Row>}
    {!single && shows('toolAccess') && <Row title="Tool access" hint={`Active role: ${role.name}${s.access.lock ? ', locked' : ''}. Turn tools off by role.`}>
      <Button onClick={() => setPage('access')}><Icon name="ShieldCheck" size={13} />Manage</Button>
    </Row>}
    {!single && <SettingsPage title="My tools" open={page === 'tools'} onOpenChange={(v) => setPage(v ? 'tools' : null)}><MyToolsManager variant="settings" /></SettingsPage>}
    {!single && <SettingsPage title="Tool access" open={page === 'access'} onOpenChange={(v) => setPage(v ? 'access' : null)}><AccessSettings /></SettingsPage>}
    {!single && <Row title="Saved data" hint="Open tabs, favourites, variables and your own tools are stored on this device.">
      <Button variant="danger" onClick={() => { void askConfirm({ title: 'Close all tabs and clear recent tools?', body: 'Favourites, variables and your tools are kept.', confirmLabel: 'Reset workspace', danger: true }).then((ok) => { if (ok) { s.closeAll(); s.set({ recents: [] }); } }); }}>Reset workspace</Button>
    </Row>}
    {inHost() && <Row title="Export and import" hint={`All your ${shortName()} data in one file: collections, favourites, recent tools, variables, settings, My Tools and each tool's state. Import adds it to what is here.`}>
      <span className="flex gap-1.5">
        <Button onClick={() => { void request('backup', { op: 'export' }); }}><Icon name="Download" size={13} />Export…</Button>
        <Button onClick={() => { void request('backup', { op: 'import' }); }}><Icon name="Upload" size={13} />Import…</Button>
      </span>
    </Row>}
    {/* Usage counts, email updates and the Discord are the public product's; a company edition has none. */}
    {!hidesDevvy() && <Suspense fallback={null}><StayInTouch /></Suspense>}
    <Row title="About" hint={`${brand?.name ? `${brand.name}, built on Devvy Studio` : edition() ? `${productName()}${edition()!.config.org ? ` for ${edition()!.config.org}` : ''}` : 'Devvy Studio'} ${APP_VERSION} · open-source core under the GNU AGPL v3`}>
      <Button onClick={openLicences}><Icon name="Scale" size={13} />Open-source licences</Button>
    </Row>
    {updatesHere() && <Suspense fallback={null}><UpdateSection /></Suspense>}
    {!single && <div>
      <div className="eyebrow mb-2">Keyboard</div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
        {KEYS.map(([l, k]) => <div key={l} className="flex items-center justify-between text-xs text-fg-muted">{l}<span className="flex gap-1">{k.map((x) => <Kbd key={x}>{x}</Kbd>)}</span></div>)}
      </div>
    </div>}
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

/** A tiny picture of the app in a theme: top bar, side panel, a line of text and the accent. */
function Swatch({ t }: { t: ThemeDef }) {
  const w = t.swatch;
  return (
    <span aria-hidden className="block h-[46px] w-full overflow-hidden rounded-md" style={{ background: w.canvas, boxShadow: `inset 0 0 0 1px ${w.line}` }}>
      <span className="flex h-full">
        <span className="h-full w-[26%]" style={{ background: w.canvas, borderRight: `1px solid ${w.line}` }}>
          <span className="mx-1.5 mt-2 block h-1 rounded-full" style={{ background: w.accent }} />
          <span className="mx-1.5 mt-1 block h-1 rounded-full" style={{ background: w.muted }} />
          <span className="mx-1.5 mt-1 block h-1 w-2/3 rounded-full" style={{ background: w.muted }} />
        </span>
        <span className="h-full flex-1 p-1.5" style={{ background: w.panel }}>
          <span className="block h-1.5 w-3/4 rounded-full" style={{ background: w.fg }} />
          <span className="mt-1 block h-1 w-1/2 rounded-full" style={{ background: w.muted }} />
          <span className="mt-1.5 flex gap-1">
            <span className="block h-2.5 w-6 rounded-sm" style={{ background: w.accent }} />
            <span className="block h-2.5 w-6 rounded-sm" style={{ background: w.raised, boxShadow: `inset 0 0 0 1px ${w.line}` }} />
          </span>
        </span>
      </span>
    </span>
  );
}

/** Theme cards with previews, and "follow system" (uses the last dark and light theme picked). */
function ThemePicker() {
  const s = useStore();
  const system = s.appTheme === 'system';
  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0"><div className="text-xs font-medium text-fg">Theme</div><div className="truncate text-2xs text-fg-subtle">Editors and charts follow it; sun/moon swaps dark and light.</div></div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-2xs text-fg-muted">
          <input type="checkbox" checked={system} onChange={(e) => s.pickTheme(e.target.checked ? 'system' : s.activeTheme)} className="accent-[rgb(var(--accent))]" />
          Follow system (light/dark)
        </label>
      </div>
      <div role="radiogroup" aria-label="Theme" className="mt-2.5 grid grid-cols-4 gap-2">
        {THEMES.map((t) => {
          const on = system ? (t.dark ? s.darkTheme : s.lightTheme) === t.id : s.appTheme === t.id;
          return (
            <button key={t.id} type="button" role="radio" aria-checked={on} title={t.blurb}
              onClick={() => { if (!system) return s.pickTheme(t.id); s.set(t.dark ? { darkTheme: t.id } : { lightTheme: t.id }); s.applyTheme(); }}
              className={cn('rounded-lg border p-1.5 text-left transition-colors', on ? 'border-accent bg-accent/10' : 'border-line hover:border-line-strong')}>
              <Swatch t={t} />
              <span className="mt-1 flex items-center gap-1 text-2xs">
                <span className={cn('truncate', on ? 'text-fg' : 'text-fg-muted')}>{t.name}</span>
                {system && on && <span className="ml-auto shrink-0 text-[10px] text-fg-subtle">{t.dark ? 'dark' : 'light'}</span>}
                {!system && on && <span className="ml-auto shrink-0 text-accent"><Icon name="Check" size={11} /></span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

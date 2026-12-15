import { lazy, Suspense, useEffect, useRef } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Toaster } from 'sonner';
import { EnterpriseNote } from '~/shell/EnterpriseNote';
import { RequestToolDialog } from '~/shell/RequestTool';
import { updatesHere, useUpdate } from '~/platform/version';
import { applyBrand, useBrand } from '~/platform/brand';
import { planOf } from '~/platform/license';
import { api } from '~/platform/api';
import { useStore } from '~/state/store';
import { ContentPane, IconPane, StatusBar, TabBar, TopBar } from '~/shell/Shell';
import { Palette } from '~/shell/Palette';
import { listenEditorPaletteKey } from '~/shell/paletteKey';
import { Home } from '~/shell/Home';
import { VariablesPane } from '~/shell/Variables';
import { ToolHost } from '~/shell/ToolHost';
import { Settings } from '~/shell/Settings';
import { MyToolsPane } from '~/shell/MyTools';
import { CollectionsPane } from '~/shell/Collections';
import { SaveToCollectionHost } from '~/shell/SaveToCollectionHost';
import { isSaveTabKey, openSaveDialog } from '~/collections/save';
import { cn } from '~/lib/util';
import { useLicence } from '~/platform/license';
import { connectHost } from '~/platform/hostApp';
import { isDocumentView, isSingleToolView, request } from '~/platform/host';
import { SingleTool } from '~/shell/SingleTool';
import { startToolPacks } from '~/toolpacks/store';
import { maybeSend as sendUsageCounts, useUsageAsk } from '~/platform/usage';

// The one-time usage counts question (desktop and web app): loaded only if it is ever shown.
const UsageAsk = lazy(() => import('~/shell/UsageAsk'));
function UsageAskHost() {
  const open = useUsageAsk((s) => s.open);
  return open ? <Suspense fallback={null}><UsageAsk /></Suspense> : null;
}
import { edition, editionCatalog, editionUpdateUrl, hidesDevvy, shows } from '~/platform/edition';
import { EditionHome, EditionOnboarding } from '~/shell/EditionHome';

export default function App() {
  const s = useStore();
  const visited = useRef(new Set<string>());
  if (s.activeTabId) visited.current.add(s.activeTabId);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', s.theme === 'dark');
    if (s.activeTheme === 'dark' || s.activeTheme === 'light') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', s.activeTheme);
    root.style.colorScheme = s.theme;
  }, [s.theme, s.activeTheme]);
  // "Follow system": re-resolve when the system switches between light and dark.
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const on = () => useStore.getState().applyTheme();
    on();
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, []);

  // Inside an editor (the VS Code extension): files, downloads and theme go through the editor.
  useEffect(() => { connectHost(); }, []);
  // White-labelling: a signed brand (built in, or imported on an Enterprise licence) replaces Devvy's name and colour.
  const enterprise = planOf(useLicence((x) => x.status)) === 'enterprise';
  const brand = useBrand((x) => x.brand);
  useEffect(() => { void useBrand.getState().load(enterprise); }, [enterprise]);
  useEffect(() => { applyBrand(brand); }, [brand]);
  useEffect(() => { startToolPacks(); }, []);
  // Company tool catalogs (usertools/pkg/catalog.ts): loaded only on a device that subscribes to one.
  useEffect(() => {
    let has = false;
    try { const v = localStorage.getItem('devvy-tool-catalogs'); has = !!v && v !== '[]'; } catch { /* storage blocked */ }
    // A company edition with its own catalog (edition.json catalogUrl) is always subscribed.
    if (editionCatalog()) has = true;
    if (!has) return;
    const t = setTimeout(() => { void import('~/usertools/pkg/catalog').then((m) => m.startCatalogs()); }, 5_000);
    return () => clearTimeout(t);
  }, []);
  // Opt-in usage counts (off by default): yesterday's counts, a little after start, at most once a day.
  useEffect(() => { const t = setTimeout(() => { void sendUsageCounts(); }, 30_000); return () => clearTimeout(t); }, []);
  // Only the desktop app updates by download; the web app is always current and VS Code updates through its marketplace.
  // A company edition checks its own update server instead (edition.json updateUrl), or none at all.
  // At start, then every few hours (each check reads the release at most once a day), for an app left open for days.
  useEffect(() => {
    if (!updatesHere()) return;
    void useUpdate.getState().check();
    const t = setInterval(() => { void useUpdate.getState().check(); }, 6 * 3600 * 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let stop = false;
    const check = async () => {
      const up = await api.health();
      if (stop) return;
      useStore.getState().set({ backendUp: up });
      if (up) useLicence.getState().load();
    };
    check();
    const t = setInterval(check, 15000);
    return () => { stop = true; clearInterval(t); };
  }, []);

  // A shared playground link (…#play=<code>) opens that screen, which reads the code itself.
  useEffect(() => {
    const openShared = () => { if (/[#&]play=/.test(window.location.hash)) useStore.getState().openEntry('code-playground'); };
    openShared();
    window.addEventListener('hashchange', openShared);
    return () => window.removeEventListener('hashchange', openShared);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState();
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      // Save to collection…: the tab in front (the one tool, in an editor tab).
      if (shows('collections') && isSaveTabKey(e)) { if (openSaveDialog()) e.preventDefault(); return; }
      // One tool in an editor tab: the editor has the tabs, sidebar and search; Settings is a tab of its own.
      if (isSingleToolView()) {
        if (mod && k === ',' && !isDocumentView()) { e.preventDefault(); void request('openPanel', { panel: 'settings' }).catch(() => undefined); }
        return;
      }
      if (mod && k === 'k') { e.preventDefault(); st.set({ paletteOpen: !st.paletteOpen }); }
      else if (mod && k === 'b') { e.preventDefault(); st.set({ sidebarOpen: !st.sidebarOpen }); }
      else if (mod && e.shiftKey && k === 'f') { e.preventDefault(); st.set({ fullscreen: !st.fullscreen }); }
      else if (mod && k === ',') { e.preventDefault(); st.set({ settingsOpen: true }); }
      else if (e.altKey && k === 'w' && st.activeTabId) { e.preventDefault(); st.closeTab(st.activeTabId); }
      // An Esc a screen used for itself (the Workflows canvas clearing its selection) is not also a way out.
      else if (e.key === 'Escape' && !e.defaultPrevented && st.fullscreen && !st.paletteOpen && !st.settingsOpen && !isDocumentView()) st.set({ fullscreen: false });
    };
    window.addEventListener('keydown', onKey);
    // Ctrl+K from inside a code editor too, which otherwise keeps the key for its own chords.
    const stopEditorKey = isSingleToolView() ? () => {} : listenEditorPaletteKey(() => { const st = useStore.getState(); st.set({ paletteOpen: !st.paletteOpen }); });
    return () => { window.removeEventListener('keydown', onKey); stopEditorKey(); };
  }, []);

  const overlays = (<>
    <Settings />
    <EnterpriseNote />
    <RequestToolDialog />
    {shows('collections') && <SaveToCollectionHost />}
    {!hidesDevvy() && <UsageAskHost />}
    {edition() && <EditionOnboarding />}
    <Toaster theme={s.theme} position="bottom-right" toastOptions={{ className: '!bg-raised !text-fg !border-line-strong !text-xs' }} duration={1800} />
  </>);
  if (isSingleToolView()) {
    return (
      <Tooltip.Provider delayDuration={350} skipDelayDuration={200}>
        <div className="flex h-full flex-col"><SingleTool /></div>
        {overlays}
      </Tooltip.Provider>
    );
  }

  const full = s.fullscreen && !!s.activeTabId;
  return (
    <Tooltip.Provider delayDuration={350} skipDelayDuration={200}>
      <div className="flex h-full flex-col">
        {!full && <TopBar />}
        <div className="relative flex min-h-0 flex-1">
          {!full && <IconPane />}
          {!full && <ContentPane variables={<VariablesPane />} myTools={<MyToolsPane />} collections={<CollectionsPane />} />}
          <main className="flex min-w-0 flex-1 flex-col">
            {!full && <TabBar />}
            <div className="relative min-h-0 flex-1">
              {!s.tabs.length && (edition() ? <EditionHome /> : <Home />)}
              {s.tabs.filter((t) => visited.current.has(t.id)).map((t) => (
                <div key={t.id} className={cn('absolute inset-0', t.id !== s.activeTabId && 'hidden')}>
                  <ToolHost tab={t} active={t.id === s.activeTabId} />
                </div>
              ))}
            </div>
          </main>
        </div>
        {!full && <StatusBar />}
      </div>
      <Palette />
      {overlays}
    </Tooltip.Provider>
  );
}

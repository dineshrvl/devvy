import { useEffect, useState } from 'react';
import { Download as DownloadIcon, Monitor, Laptop, Terminal, Package, Puzzle, ArrowRight, FolderGit2 } from 'lucide-react';
import { DOWNLOADS, EXTENSION_LICENSE, OPEN_SOURCE_EXTENSIONS, SITE } from '../config';
import { PageSection, SectionHead, cn } from './ui';

const ICONS: Record<string, typeof Monitor> = { windows: Monitor, 'mac-arm': Laptop, 'mac-intel': Laptop, 'linux-appimage': Terminal, 'linux-deb': Package };

/** Best guess at the visitor's platform, after hydration only (the prerendered page has none). */
function detectOs(): string | null {
  const ua = navigator.userAgent;
  const plat = ((navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? '').toLowerCase();
  if (/android|iphone|ipad/i.test(ua)) return null;
  if (plat.includes('win') || /windows/i.test(ua)) return 'windows';
  if (plat.includes('mac') || /mac os/i.test(ua)) return 'mac-arm'; // browsers report Intel on Apple Silicon too; most new Macs are Apple Silicon
  if (plat.includes('linux') || /linux/i.test(ua)) return 'linux-deb';
  return null;
}

export function Download() {
  const [os, setOs] = useState<string | null>(null);
  useEffect(() => setOs(detectOs()), []);
  const ext = DOWNLOADS.extension;
  return (
    <PageSection>
        <SectionHead eyebrow="Download" title="Devvy Studio for your desktop" center>
          Not just an API client: REST, GraphQL, gRPC, WebSocket and SSE, every tool around them, workflows and your own tools,
          on your computer and offline, free with no account. The open-source VS Code extensions bring the tools into your editor.
        </SectionHead>

        <div id="download" className="mx-auto mt-7 grid max-w-6xl grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="card p-5">
            <div className="flex items-center gap-3">
              <Monitor size={20} className="text-accent" />
              <h3 className="text-lg font-semibold text-fg">Desktop app</h3>
              <span className="ml-auto font-mono text-2xs text-fg-subtle">{DOWNLOADS.version}</span>
            </div>
            <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DOWNLOADS.desktop.map((d) => {
                const I = ICONS[d.os] ?? Monitor;
                const mine = os === d.os;
                if (d.soon) return (
                  <li key={d.os}>
                    <div className={cn('flex h-full items-center gap-3 rounded-xl border border-dashed px-3.5 py-2.5', mine ? 'border-accent/60' : 'border-line')}>
                      <I size={18} className="text-fg-subtle" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-fg-muted">{d.label}<span className="ml-2 rounded-full bg-hover px-2 py-0.5 text-2xs font-semibold text-fg-subtle">Coming soon</span></span>
                        <span className="block text-xs text-fg-subtle">{d.detail}</span>
                      </span>
                    </div>
                  </li>
                );
                return (
                  <li key={d.os}>
                    <a href={d.href} data-track="download" data-platform={d.os} data-asset={d.href.split('/').pop()} className={cn('flex h-full items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors', mine ? 'border-accent bg-accent/5' : 'border-line hover:border-line-strong hover:bg-hover/50')}>
                      <I size={18} className={mine ? 'text-accent' : 'text-fg-muted'} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-fg">{d.label}{mine && <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-2xs font-semibold text-accent">Your system</span>}</span>
                        <span className="block text-xs text-fg-subtle">{d.detail}{d.size && ` · ${d.size}`}</span>
                      </span>
                      <DownloadIcon size={16} className="shrink-0 text-fg-subtle" />
                    </a>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-xs leading-5 text-fg-subtle">
              Free to install, with the API client and every tool. Bring your Postman or Insomnia collections, OpenAPI, HAR or curl with one import. The heavy tools (media, OCR, Office to PDF, background removal, PDF compression) set up in one click, on your own machine.
              <a href={DOWNLOADS.releasesPage} data-track="download" data-platform="releases-page" className="ml-1 text-accent hover:underline">All releases and checksums</a>
            </p>
            <p className="mt-3 rounded-lg border border-line bg-canvas/60 px-3 py-2.5 text-xs leading-5 text-fg-muted">
              <span className="font-medium text-fg">Not code-signed yet.</span> The first time you open it, Windows shows “Windows protected your PC” (click <b>More info → Run anyway</b>) and macOS asks you to confirm in <b>System Settings → Privacy &amp; Security → Open Anyway</b>. It is the same app either way; signing is on our roadmap.
              <a href={`${SITE.github}/blob/main/docs/guide/install.md`} className="ml-1 text-accent hover:underline">Step-by-step install guide</a>
            </p>
          </div>

          <div className="flex flex-col gap-5">
            <div id="extensions" className="card scroll-mt-24 p-5">
              <div className="flex flex-wrap items-center gap-3">
                <Puzzle size={20} className="text-accent" />
                <h3 className="text-lg font-semibold text-fg">VS Code extensions</h3>
                <span className="ml-auto rounded-full border border-line px-2 py-0.5 text-2xs font-semibold text-fg-muted">{EXTENSION_LICENSE}</span>
              </div>
              <p className="mt-3 text-sm leading-6 text-fg-muted">The open-source edition of Devvy, for VS Code, Cursor, Windsurf, VSCodium and other editors built on VS Code. Install from the VS Code Marketplace, or from Open VSX in Cursor, Windsurf and VSCodium.</p>
              <ul className="mt-4 space-y-3">
                {OPEN_SOURCE_EXTENSIONS.map((e) => (
                  <li key={e.id} className="rounded-xl border border-line px-3.5 py-3">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-sm font-semibold text-fg">{e.name}</span>
                      <code className="font-mono text-2xs text-fg-subtle">{e.id}</code>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-fg-muted">{e.body}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <a href={e.marketplace} data-track="download" data-platform={`vscode-marketplace:${e.id}`} className="btn-primary h-8 px-3 py-0 text-xs">VS Code Marketplace</a>
                      <a href={e.openVsx} data-track="download" data-platform={`open-vsx:${e.id}`} className="btn-ghost h-8 px-3 py-0 text-xs">Open VSX</a>
                      <a href={e.source} className="inline-flex items-center gap-1 px-1 text-xs text-accent hover:underline"><FolderGit2 size={13} />Source (AGPL-3.0)</a>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs leading-5 text-fg-subtle">Offline install: <a href={ext.vsix} data-track="download" data-platform="vscode-vsix" data-asset="devvy.vsix" className="text-accent hover:underline">download the Devvy Studio .vsix</a> and use “Install from VSIX…” in the Extensions view’s … menu.</p>
              <p className="mt-3 border-t border-line pt-3 text-xs leading-5 text-fg-subtle">
                <span className="font-medium text-fg-muted">JetBrains IDEs (preview):</span> a plugin for IntelliJ IDEA, PyCharm, WebStorm, GoLand and the other JetBrains IDEs, with the tools in a tool tree and editor tabs. It works offline and installs from disk.{' '}
                <a href={`${SITE.github}/blob/main/docs/guide/jetbrains.md`} className="text-accent hover:underline">How to build and install it</a>
              </p>
            </div>
            <a href={SITE.appUrl} className="card group flex flex-1 items-center gap-4 p-5 transition-colors hover:border-accent/50">
              <div className="flex-1">
                <div className="text-lg font-semibold text-fg">Or don’t install anything</div>
                <p className="mt-1 text-sm leading-6 text-fg-muted">Open the web app. No account, no download, and your files stay in your browser.</p>
              </div>
              <ArrowRight size={20} className="shrink-0 text-accent transition-transform group-hover:translate-x-1" />
            </a>
          </div>
        </div>
    </PageSection>
  );
}

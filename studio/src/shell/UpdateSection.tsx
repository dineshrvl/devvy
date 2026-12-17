/**
 * Settings, About: this version, when updates were last checked, "Check for updates" and "Update now",
 * and for the public desktop app how new versions are taken: "Automatic" (downloaded in the
 * background, installed on "Restart to update") or "Ask first" (platform/version.ts).
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, Icon, Segmented } from '~/components/ui';
import { openExternal } from '~/platform/host';
import { editionUpdateUrl, productName } from '~/platform/edition';
import { isDesktop } from '~/platform/files';
import { ago, APP_VERSION, autoHint, installLabel, useUpdate } from '~/platform/version';

export default function UpdateSection() {
  const { available, latest, checkedAt, checking, check, install, openDialog, auto, setAuto, ready, phase } = useUpdate();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const have = !!available && available.install === 'app' && ready === available.version;
  const status = have ? `${available.version} is downloaded and ready to install` : available && phase === 'downloading' ? `Downloading ${available.version}`
    : available ? `${available.version} is available` : latest?.noInstaller && latest.version !== APP_VERSION
    ? `${latest.version} is out, but not yet for this computer` : 'Up to date';
  const now = () => void check(true).then((r) => {
    if (r === 'failed') toast.error('Could not check for updates. Check your internet connection and try again.');
    else if (r === 'current') toast.success(`${productName()} ${APP_VERSION} is the latest version.`);
  });
  const go = () => {
    if (!available) return;
    if (available.install === 'app') openDialog(true);
    else if (available.install === 'edition') void install().catch((e) => toast.error(`The update did not install: ${(e as Error)?.message ?? e}`));
    else void openExternal(available.url);
  };
  // The public desktop app's own updater. A company edition's updater (its own server) installs when asked.
  const choice = isDesktop() && !editionUpdateUrl();
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-xs font-medium text-fg">Updates</div>
          <div className="truncate text-2xs text-fg-subtle" data-testid="update-status">Version {APP_VERSION} · {status} · last checked {ago(checkedAt)}</div>
        </div>
        <span className="flex shrink-0 gap-1.5">
          <Button onClick={now} disabled={checking}><Icon name={checking ? 'Loader2' : 'RefreshCw'} size={13} className={checking ? 'animate-spin' : undefined} />Check for updates</Button>
          {available && <Button variant="primary" onClick={go}><Icon name="Download" size={13} />{have ? installLabel(available) : available.install ? 'Update now' : 'Download'}</Button>}
        </span>
      </div>
      {choice && (
        <div className="flex items-center justify-between gap-4" data-testid="update-auto">
          <div className="min-w-0">
            <div className="text-xs font-medium text-fg">New versions</div>
            <div className="text-2xs text-fg-subtle">{autoHint(auto, (available ?? latest)?.platform, productName())}</div>
          </div>
          <Segmented value={auto ? 'auto' : 'ask'} onChange={(v) => setAuto(v === 'auto')} aria-label="How new versions are installed" className="shrink-0"
            items={[{ value: 'auto', label: 'Automatic' }, { value: 'ask', label: 'Ask first' }]} />
        </div>
      )}
    </div>
  );
}

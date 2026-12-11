/** Settings, About: this version, when updates were last checked, "Check for updates" and "Update now" (platform/version.ts). */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, Icon } from '~/components/ui';
import { openExternal } from '~/platform/host';
import { productName } from '~/platform/edition';
import { ago, APP_VERSION, useUpdate } from '~/platform/version';

export default function UpdateSection() {
  const { available, latest, checkedAt, checking, check, install, openDialog } = useUpdate();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const status = available ? `${available.version} is available` : latest?.noInstaller && latest.version !== APP_VERSION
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
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="text-xs font-medium text-fg">Updates</div>
        <div className="truncate text-2xs text-fg-subtle">Version {APP_VERSION} · {status} · last checked {ago(checkedAt)}</div>
      </div>
      <span className="flex shrink-0 gap-1.5">
        <Button onClick={now} disabled={checking}><Icon name={checking ? 'Loader2' : 'RefreshCw'} size={13} className={checking ? 'animate-spin' : undefined} />Check for updates</Button>
        {available && <Button variant="primary" onClick={go}><Icon name="Download" size={13} />{available.install ? 'Update now' : 'Download'}</Button>}
      </span>
    </div>
  );
}

import { useState } from 'react';
import { toast } from 'sonner';
import { useStore } from '~/state/store';
import { isDesktop } from '~/platform/files';
import { restartEngine } from '~/platform/desktopEngine';
import { cn } from '~/lib/util';

/** "Restart engine", shown only in the desktop app while the backend is offline. */
export function RestartEngine({ className }: { className?: string }) {
  const up = useStore((s) => s.backendUp);
  const [busy, setBusy] = useState(false);
  if (!isDesktop() || (up !== false && !busy)) return null;
  const run = async () => {
    setBusy(true);
    try {
      const st = await restartEngine();
      if (st.state === 'missing') toast.error('The Devvy engine is not installed with this app. Reinstall the app to get it back.');
      else if (st.state === 'stopped') toast.error('The Devvy engine could not be started. Details are in logs/engine.log in the app\'s data folder.');
      else if (!useStore.getState().backendUp) toast.error('The Devvy engine was restarted but does not answer yet.');
    } catch (e) {
      toast.error(`Could not restart the engine: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" disabled={busy} onClick={() => void run()}
      className={cn('rounded px-1 text-accent hover:bg-hover hover:text-fg disabled:opacity-60', className)}>
      {busy ? 'Restarting…' : 'Restart engine'}
    </button>
  );
}

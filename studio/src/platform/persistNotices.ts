/**
 * When the engine comes up after the app has started (platform/persist.ts tries again every 15
 * seconds), newer saved data from this computer's database is copied in. The main settings and
 * the workflow list pick it up straight away; screens that are open already show it after a reload.
 */
import { toast } from 'sonner';
import { useStore } from '~/state/store';
import { useWorkflows } from '~/workflows/store';
import { onRemoteChange } from './persist';

export function startPersistenceNotices(): void {
  onRemoteChange((items, from) => {
    if (items.some((i) => i.ns === 'ls' && i.key === 'devvy-studio-v2')) void useStore.persist.rehydrate();
    if (items.some((i) => i.ns.startsWith('wf.'))) { useWorkflows.setState({ loaded: false }); void useWorkflows.getState().load(); }
    const company = from === 'company';
    toast(company ? 'Loaded your saved data from the company server' : 'Loaded your saved data from this computer', {
      description: company ? 'Collections, favourites and settings kept for you on the company server. Reload to see them in every open screen.'
        : 'Collections, workflows and settings saved by Devvy on this computer. Reload to see them in every open screen.',
      action: { label: 'Reload', onClick: () => window.location.reload() },
      duration: 10000,
    });
  });
}

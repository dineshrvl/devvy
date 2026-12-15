import { useStore } from '~/state/store';
import { api } from './api';
import { useLicence } from './license';

/** Keep the backend indicator and licence current in either shell. Stops when that shell unmounts. */
export function watchBackend(): () => void {
  let stop = false;
  const check = async () => {
    const up = await api.health();
    if (stop) return;
    useStore.getState().set({ backendUp: up });
    if (up) void useLicence.getState().load();
  };
  void check();
  const timer = setInterval(check, 15000);
  return () => { stop = true; clearInterval(timer); };
}

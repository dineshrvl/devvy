import { registerTools } from '~/core/registry';
import { useStore } from '~/state/store';
import { toTool } from './convert';

/** Keep the registry in step with the user's own tools. */
export function syncUserTools() {
  const apply = () => registerTools(useStore.getState().userTools.map(toTool));
  apply();
  let prev = useStore.getState().userTools;
  useStore.subscribe((s) => { if (s.userTools !== prev) { prev = s.userTools; apply(); } });
}

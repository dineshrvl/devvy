/** Hook: where this tool's input goes in the app as it runs now (core/locality.ts). */
import type { Mode, Tool } from './types';
import { localityText, type Place } from './locality';
import { HOSTED } from '~/platform/hosted';
import { useLocalEngine } from '~/platform/localEngine';

export function usePlace(): Place {
  const paired = useLocalEngine((s) => s.status === 'connected');
  return { hosted: HOSTED, paired };
}

export function useLocality(tool: Tool, mode?: Mode) {
  return localityText(tool, mode, usePlace());
}

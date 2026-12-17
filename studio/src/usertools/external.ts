/**
 * Tool definitions that are not the person's own (state/store.ts userTools): the tools of installed
 * marketplace plugins. A web app tool's screen (WebAppView) looks its definition up here by tool id.
 */
import type { UserToolDef } from '~/state/store';

const defs = new Map<string, UserToolDef>();

export function setExternalDefs(list: UserToolDef[]) {
  defs.clear();
  for (const d of list) defs.set(d.id, d);
}

export const externalDef = (id: string | undefined): UserToolDef | undefined => (id ? defs.get(id) : undefined);

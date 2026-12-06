import type { Tool } from '~/core/types';
import { toTool } from '~/usertools/convert';
import type { PackTool, ToolPack } from './verify';

export const packToolId = (packId: string, toolId: string) => `pack-${packId}-${toolId}`;

const NEW_DAYS = 60;
const isNew = (pack: ToolPack, now = Date.now()) => now - new Date(pack.released).getTime() < NEW_DAYS * 86400_000;

/**
 * A pack tool as a normal registry tool. It goes through toTool(), so its code runs in the same
 * sandbox as My tools (runUserCode), never in the app's own context. It never gets secrets; it gets
 * the network only when the pack declared it.
 */
export function packToTool(pack: ToolPack, def: PackTool, now = Date.now()): Tool {
  const id = packToolId(pack.id, def.id);
  const base = toTool({ ...def, id, allowSecrets: false, allowNetwork: !!(pack.permissions?.network && def.allowNetwork) });
  const badge = pack.channel === 'org' ? 'Company' : isNew(pack, now) ? 'New' : 'Pack';
  return {
    ...base,
    category: def.category ?? pack.category ?? 'utilities',
    icon: 'PackagePlus',
    description: `${badge} · ${def.description || `From the ${pack.name} pack`}`,
    keywords: ['pack', badge.toLowerCase(), pack.name, pack.id],
  };
}

export const packTools = (pack: ToolPack): Tool[] => pack.tools.map((t) => packToTool(pack, t));

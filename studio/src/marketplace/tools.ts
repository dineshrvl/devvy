/**
 * An installed plugin's tools as normal registry tools. Each goes through the same path as My tools
 * (usertools/convert.ts toTool): a script runs in the sandbox, an HTTP tool through the same sender,
 * a web app in the same locked frame. What differs is where the permissions come from: never from
 * the tool, only from what the plugin declared and the person saw before installing.
 *
 * - network: only the declared hosts (the sandbox's connect-src for a script; a check and no
 *   redirects for an HTTP tool);
 * - secret variables: HTTP tools only, and only when the plugin declared `secrets`; a script never;
 * - this computer (localhost): only when the plugin declared `device`, never on the public web app.
 */
import type { Category, Tool } from '~/core/types';
import type { UserToolDef } from '~/state/store';
import { toTool } from '~/usertools/convert';
import { parseToolFile } from '~/usertools/format';
import { pluginToolId, type PackedTool, type PluginPackage } from './plugin.mjs';

/** One tool of a package as the definition the app runs. Throws when the tool is not a valid devvy-tool. */
export function pluginToolDef(pkg: PluginPackage, toolId: string): UserToolDef {
  const packed: PackedTool = pkg.tools[toolId];
  const draft = parseToolFile(JSON.stringify({ format: 'devvy-tool', version: 1, ...packed })).tools[0];
  const p = pkg.permissions;
  const network = { hosts: p.network, local: p.device };
  const reaches = p.network.length > 0 || p.device;
  return {
    ...draft, id: pluginToolId(pkg.manifest.id, toolId), network,
    allowNetwork: draft.kind === 'script' ? reaches : true,
    allowSecrets: draft.kind === 'http' && p.secrets,
  };
}

export function pluginDefs(pkg: PluginPackage): UserToolDef[] {
  return pkg.manifest.tools.map((t) => pluginToolDef(pkg, t.id));
}

/** The plugin's tools for the registry, each marked "Plugin" with its publisher. */
export function pluginTools(pkg: PluginPackage, label = 'Plugin'): Tool[] {
  const m = pkg.manifest;
  return m.tools.map((t) => {
    const def = pluginToolDef(pkg, t.id);
    const base = toTool(def);
    return {
      ...base,
      category: (t.category ?? m.categories[0] ?? 'utilities') as Category,
      icon: m.icon ?? 'Package',
      description: `${label} by ${m.publisher.name} · ${def.description || m.summary}`,
      keywords: ['plugin', m.name, m.publisher.name, m.id, ...(m.keywords ?? [])],
      badge: { label, by: m.publisher.name },
    };
  });
}

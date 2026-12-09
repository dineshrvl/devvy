/**
 * A company edition's own tools (editions/<id>/tools/<tool-id>/devvy-tool.json) as registry tools,
 * and its hidden public tools taken out. Read with the same devvy-tool reader as an import, and run
 * through toTool, so they run exactly like tools from the Tool Builder (scripts in the sandbox).
 * Unlike an import they keep the folder name as their id and get the permissions edition.json gives
 * them: the company reviewed them in its own repository.
 */
import type { Tool } from '~/core/types';
import { setEditionCatalogue } from '~/core/registry';
import { parseToolFile } from '~/usertools/format';
import { toTool } from '~/usertools/convert';
import { edition, type EditionPayload } from './edition';
import { installFunctionTerms } from './editionFunctions';

export function editionTools(p: EditionPayload | null = edition()): Tool[] {
  if (!p) return [];
  const out: Tool[] = [];
  for (const { id, json } of p.tools) {
    try {
      const [draft] = parseToolFile(json).tools;
      const set = p.config.tools?.[id] ?? {};
      const kind = draft.kind ?? 'script';
      const tool = toTool({ ...draft, id, allowNetwork: set.network ?? kind !== 'script', allowSecrets: set.secrets ?? false });
      out.push({ ...tool, category: (set.category ?? 'utilities') as Tool['category'], icon: set.icon ?? tool.icon, keywords: [...(set.keywords ?? []), p.config.shortName ?? p.config.name] });
    } catch (e) {
      console.error(`Edition tool "${id}" could not be read:`, e);
    }
  }
  return out;
}

/** Put the edition's catalogue in the registry. Nothing changes in the public app. */
export function installEditionTools(p: EditionPayload | null = edition()) {
  if (!p) return;
  setEditionCatalogue(editionTools(p), p.config.hiddenTools ?? [], p.config.toolCategories ?? {});
  installFunctionTerms();
}

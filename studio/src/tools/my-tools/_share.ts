/**
 * Import and export for the Tool Builder. The file format and its rules live in
 * ~/usertools/format (devvy-tool format 1, shared with the sidebar's My tools pane); this adds what the builder
 * needs around them: merging an imported file into the saved tools and naming the download.
 */
import type { UserToolDef } from '~/state/store';
import { exportTools, importTools } from '~/usertools/format';

export interface ImportResult {
  /** The full list to save: the existing tools, unchanged, followed by the imported ones. */
  tools: UserToolDef[];
  /** The imported tools: new ids, no permissions. */
  added: UserToolDef[];
  /** The tool to open for review (the first imported one). */
  reviewId: string | null;
}

/**
 * Read a tools file and add its tools beside the existing ones. Imported tools never replace a
 * tool and always start with no permissions, whatever the file says. Throws a readable error
 * for a file that is not a tools export.
 */
export function importIntoBuilder(json: string, existing: UserToolDef[]): ImportResult {
  const added = importTools(json, existing.map((t) => t.id)).map((t) => ({ ...t, allowSecrets: false, allowNetwork: false }));
  if (!added.length) throw new Error('This file contains no tools.');
  return { tools: [...existing, ...added], added, reviewId: added[0].id };
}

/** The download for one tool, or for all of them. Permissions are never part of it. */
export function exportFromBuilder(defs: UserToolDef[]): { text: string; filename: string } {
  const one = defs.length === 1 ? defs[0] : null;
  const filename = one ? `${one.name.replace(/\W+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'tool'}.devvy.json` : 'devvy-tools.json';
  return { text: exportTools(defs), filename };
}

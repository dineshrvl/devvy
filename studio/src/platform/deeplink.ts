/**
 * Open a tool from the address: ?tool=<slug> (with &mode=<mode id> for one of its modes), inside its
 * studio with its section selected; or ?studio=<id>&section=<id>. ?tool= (the website's tool list links this way), and in Bulk with
 * &bulk=1 (the website's "Do it in bulk"). Any screen, mode or alias slug works. The parameters are
 * removed once the tab is open.
 */
import { findEntry } from '~/core/registry';
import { studioById } from '~/core/nav';
import { useStore } from '~/state/store';
import { setBulkOn } from '~/state/bulkTab';

export function openToolFromUrl(loc: Pick<Location, 'search' | 'pathname' | 'hash'> = window.location): string | null {
  const params = new URLSearchParams(loc.search);
  const tool = params.get('tool');
  const mode = params.get('mode');
  const studioId = params.get('studio');
  const sectionId = params.get('section');
  if (!tool && !studioId) return null;
  const bulk = params.get('bulk') === '1';
  for (const k of ['tool', 'mode', 'bulk', 'studio', 'section']) params.delete(k);
  const q = params.toString();
  try { window.history.replaceState(null, '', `${loc.pathname}${q ? `?${q}` : ''}${loc.hash}`); } catch { /* sandboxed */ }
  // ?studio=<id>&section=<id>: that studio at that section (its first item, or the tool asked for in it).
  const studio = studioById(studioId);
  const section = studio && (studio.sections.find((s) => s.id === sectionId) ?? (tool ? undefined : studio.sections[0]));
  // &mode=<id>: that mode of the tool, when the tool has it.
  const e = tool ? findEntry(tool) : undefined;
  const slug = e && mode && e.tool.modes?.some((m) => m.id === mode) ? mode : tool ?? section?.items[0].slug;
  if (!slug || !findEntry(slug)) return null;
  useStore.getState().openEntry(slug, studio ? { studio: studio.id, section: section?.id } : undefined);
  const tab = useStore.getState().activeTabId;
  if (bulk && tab) setBulkOn(tab, slug);
  return slug;
}

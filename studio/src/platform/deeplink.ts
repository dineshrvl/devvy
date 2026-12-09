/**
 * Open a tool from the address: ?tool=<slug> (the website's tool list links this way), and in Bulk with
 * &bulk=1 (the website's "Do it in bulk"). Any screen, mode or alias slug works. The parameters are
 * removed once the tab is open.
 */
import { findEntry } from '~/core/registry';
import { useStore } from '~/state/store';
import { setBulkOn } from '~/state/bulkTab';

export function openToolFromUrl(loc: Pick<Location, 'search' | 'pathname' | 'hash'> = window.location): string | null {
  const params = new URLSearchParams(loc.search);
  const slug = params.get('tool');
  if (!slug) return null;
  const bulk = params.get('bulk') === '1';
  params.delete('tool');
  params.delete('bulk');
  const q = params.toString();
  try { window.history.replaceState(null, '', `${loc.pathname}${q ? `?${q}` : ''}${loc.hash}`); } catch { /* sandboxed */ }
  if (!findEntry(slug)) return null;
  useStore.getState().openEntry(slug);
  const tab = useStore.getState().activeTabId;
  if (bulk && tab) setBulkOn(tab, slug);
  return slug;
}

/**
 * Open a tool from the address: ?tool=<slug> (the website's tool list links this way).
 * Any screen, mode or alias slug works. The parameter is removed once the tab is open.
 */
import { findEntry } from '~/core/registry';
import { useStore } from '~/state/store';

export function openToolFromUrl(loc: Pick<Location, 'search' | 'pathname' | 'hash'> = window.location): string | null {
  const params = new URLSearchParams(loc.search);
  const slug = params.get('tool');
  if (!slug) return null;
  params.delete('tool');
  const q = params.toString();
  try { window.history.replaceState(null, '', `${loc.pathname}${q ? `?${q}` : ''}${loc.hash}`); } catch { /* sandboxed */ }
  if (!findEntry(slug)) return null;
  useStore.getState().openEntry(slug);
  return slug;
}

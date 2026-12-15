import { can, type LicenceStatus } from '~/platform/license';
import type { ToolPack } from './verify';

export type PackState = 'active' | 'locked' | 'org-locked';

/** Today as YYYY-MM-DD in the user's time zone. */
export const todayIso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Whether a verified pack's tools are usable on this device.
 * - Org packs: only on Enterprise (custom-tools).
 * - Public packs: for everyone, as soon as they are released (no early-access window). A pack signed
 *   as Enterprise-only needs Enterprise (custom-tools); any other minPlan, an old "pro" included, is free.
 */
export function packState(pack: ToolPack, status: LicenceStatus | null, today = todayIso()): PackState {
  if (pack.channel === 'org') return can(status, 'custom-tools') ? 'active' : 'org-locked';
  if (pack.minPlan !== 'enterprise') return 'active';
  if (pack.freeFrom && pack.freeFrom.slice(0, 10) <= today) return 'active';
  return can(status, 'custom-tools') ? 'active' : 'locked';
}

export const fmtDate = (iso?: string) =>
  iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';

/** The line shown on a locked pack. */
export function lockedLabel(pack: ToolPack): string {
  if (pack.channel === 'org') return 'Company pack · needs Enterprise';
  return pack.freeFrom ? `Enterprise · free for everyone from ${fmtDate(pack.freeFrom)}` : 'Enterprise';
}

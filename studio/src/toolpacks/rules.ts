import { can, type LicenceStatus } from '~/platform/license';
import type { ToolPack } from './verify';

export type PackState = 'active' | 'locked' | 'org-locked';

/** Today as YYYY-MM-DD in the user's time zone. */
export const todayIso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Whether a verified pack's tools are usable on this device.
 * - Org packs: only on Enterprise (custom-tools).
 * - Public packs: on Pro and above (new-tools), or when the pack is for everyone (minPlan community),
 *   or once its freeFrom date has come. Otherwise locked: listed, but its tools are not registered.
 */
export function packState(pack: ToolPack, status: LicenceStatus | null, today = todayIso()): PackState {
  if (pack.channel === 'org') return can(status, 'custom-tools') ? 'active' : 'org-locked';
  if (pack.minPlan === 'community') return 'active';
  if (pack.freeFrom && pack.freeFrom.slice(0, 10) <= today) return 'active';
  if (pack.minPlan === 'enterprise') return can(status, 'custom-tools') ? 'active' : 'locked';
  return can(status, 'new-tools') ? 'active' : 'locked';
}

export const fmtDate = (iso?: string) =>
  iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';

/** The line shown on a locked pack. */
export function lockedLabel(pack: ToolPack): string {
  if (pack.channel === 'org') return 'Company pack · needs Enterprise';
  const plan = pack.minPlan === 'enterprise' ? 'Enterprise' : 'Pro';
  return pack.freeFrom ? `Early access in ${plan} · free for everyone from ${fmtDate(pack.freeFrom)}` : `New in ${plan}`;
}

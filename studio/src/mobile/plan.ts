/**
 * Free and Pro on the phone: the gating hooks, not wired to payments yet (docs/guide/mobile.md, "Free
 * vs Pro"). Every tool is free. The suggested Pro extras reuse the app's existing entitlements
 * (platform/license.ts DEFAULT_FEATURES), so one licence covers desktop and phone.
 *
 * TODO(owner): to charge for Pro on mobile, (1) pick the store billing route (Google Play Billing /
 * App Store in-app purchase for the store apps; the website's checkout for the PWA), (2) have it issue
 * the same licence key the desktop app takes (Settings › Licence), and (3) set MOBILE_GATING to true.
 * Until then `mobilePro()` always answers true and nothing is locked.
 */
import { can, useLicence } from '~/platform/license';

/** Off until payments are wired: nothing on the phone is locked. */
export const MOBILE_GATING = false;

/** What could be Pro on a phone, each mapped to an existing entitlement id. */
export const MOBILE_PRO_FEATURES = {
  /** Many files in one go (batch images, bulk runs of a mode). */
  batch: 'batch',
  /** Templates added after launch (résumé, cards) reach Pro first. */
  newTemplates: 'new-tools',
  /** Favourites and saved items on every device. */
  sync: 'device-sync',
} as const;
export type MobileProFeature = keyof typeof MOBILE_PRO_FEATURES;

/** Whether this device may use a Pro extra on the phone. Always true while MOBILE_GATING is off. */
export function mobilePro(feature: MobileProFeature): boolean {
  if (!MOBILE_GATING) return true;
  return can(useLicence.getState().status, MOBILE_PRO_FEATURES[feature]);
}

export const MOBILE_PLAN = {
  free: 'Every tool is free. Files never leave your phone.',
  pro: 'Free: every tool. Pro: batch jobs, new templates first and sync across devices.',
};

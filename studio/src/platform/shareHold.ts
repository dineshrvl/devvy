/**
 * Tabs opened from a share link (platform/shareReceive.ts) do not run by themselves: the person who
 * opened the link checks the input first and presses Run (a tool may reach the network). In memory
 * only; Workbench reads it. Kept tiny: it is loaded with every tool.
 */
import { useSyncExternalStore } from 'react';

const held = new Set<string>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export function holdTab(tabId: string): void { held.add(tabId); changed(); }
export function releaseTab(tabId: string): void { if (held.delete(tabId)) changed(); }
export const isHeld = (tabId: string): boolean => held.has(tabId);

/** True while this tab waits for its first Run. */
export function useHeld(tabId: string): boolean {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => held.has(tabId));
}

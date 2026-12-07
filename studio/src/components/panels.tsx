/**
 * react-resizable-panels, with one change: a side-by-side group stacks top to bottom when the window
 * is narrow (a phone, a small window, the website's try-it frame), so panes are never squeezed into
 * slivers that overlap. Everything else passes through. Import panels from here, not the library.
 */
import { useSyncExternalStore, type ComponentProps } from 'react';
import { PanelGroup as Group } from 'react-resizable-panels';

export { Panel, PanelResizeHandle } from 'react-resizable-panels';
export type { ImperativePanelHandle, ImperativePanelGroupHandle } from 'react-resizable-panels';

/** Below this window width, side-by-side panes stack. */
export const NARROW_PX = 760;

const subscribe = (f: () => void) => { window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); };
export const narrowNow = () => typeof window !== 'undefined' && window.innerWidth < NARROW_PX;

export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, narrowNow, () => false);
}

export function PanelGroup({ direction, autoSaveId, ...rest }: ComponentProps<typeof Group>) {
  const narrow = useNarrow();
  const stack = narrow && direction === 'horizontal';
  return <Group key={stack ? 'v' : 'h'} direction={stack ? 'vertical' : direction} autoSaveId={autoSaveId && stack ? `${autoSaveId}-v` : autoSaveId} {...rest} />;
}

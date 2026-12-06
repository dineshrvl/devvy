/**
 * v2 icon buttons show tooltips, which need a tooltip provider above them. The app has one at
 * its root; this adds one around a carried-over screen so it also mounts on its own (tests).
 */
import type { ComponentType } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';

export function withTips<P extends object>(Component: ComponentType<P>): ComponentType<P> {
  function WithTips(props: P) {
    return <Tooltip.Provider delayDuration={350} skipDelayDuration={200}><Component {...props} /></Tooltip.Provider>;
  }
  WithTips.displayName = `WithTips(${Component.displayName ?? Component.name ?? 'Component'})`;
  return WithTips;
}

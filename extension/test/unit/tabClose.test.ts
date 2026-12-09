import { describe, expect, it } from 'vitest';
import { panelsToClose, type DevvyPanel } from '../../src/tabClose';

const panel = (name: string, column = 1, viewType = 'devvy.tool'): DevvyPanel<string> => ({ panel: name, viewType, title: name, column });

describe('Close Other Devvy Tabs', () => {
  it('closes every Devvy tab but the kept one, in every editor group', () => {
    const panels = [panel('JSON'), panel('JWT', 2), panel('Devvy Studio', 1, 'devvy.studio')];
    expect(panelsToClose(panels, 'JSON', [])).toEqual(['JWT', 'Devvy Studio']);
    expect(panelsToClose(panels, 'Devvy Studio', [])).toEqual(['JSON', 'JWT']);
  });

  it('leaves pinned tabs open, matching each panel to its tab by view type, title and column', () => {
    const panels = [panel('JSON'), panel('JWT'), panel('JWT', 2), panel('Devvy Studio', 1, 'devvy.studio')];
    const tabs = [
      { viewType: 'mainThreadWebview-devvy.tool', label: 'JWT', column: 2, pinned: true },
      { viewType: 'mainThreadWebview-devvy.tool', label: 'JSON', column: 1, pinned: false },
      // Another extension's pinned webview with the same title is not ours.
      { viewType: 'mainThreadWebview-other.view', label: 'Devvy Studio', column: 1, pinned: true },
    ];
    expect(panelsToClose(panels, 'JSON', tabs)).toEqual(['JWT', 'Devvy Studio']);
  });
});

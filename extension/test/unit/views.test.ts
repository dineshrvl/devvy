import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createTreeView, showInformationMessage, executeCommand } = vi.hoisted(() => ({
  createTreeView: vi.fn(),
  showInformationMessage: vi.fn((..._a: unknown[]) => Promise.resolve(undefined)),
  executeCommand: vi.fn(),
}));
vi.mock('vscode', () => ({ window: { createTreeView, showInformationMessage }, commands: { executeCommand } }));

import { resetReloadOffer, treeView } from '../../src/views';

describe('sidebar views', () => {
  beforeEach(() => { createTreeView.mockReset(); showInformationMessage.mockClear(); resetReloadOffer(); });

  it('creates the view when the window knows it', () => {
    const view = { dispose: vi.fn() };
    createTreeView.mockReturnValue(view);
    expect(treeView('devvy.tools', { treeDataProvider: {} as any })).toBe(view);
    expect(showInformationMessage).not.toHaveBeenCalled();
  });

  it('does not stop the extension when an updated extension runs in a window with the old view list', () => {
    createTreeView.mockImplementation(() => { throw new Error('No view is registered with id: devvy.appCollections'); });
    const d = treeView('devvy.appCollections', { treeDataProvider: {} as any });
    expect(() => d.dispose()).not.toThrow();
    treeView('devvy.other', { treeDataProvider: {} as any });
    // one reload offer, however many views are missing
    expect(showInformationMessage).toHaveBeenCalledTimes(1);
    expect(showInformationMessage.mock.calls[0][0]).toMatch(/Reload the window/);
  });
});

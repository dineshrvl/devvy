import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerTools } from '~/core/registry';
import { useStore } from '~/state/store';
import type { Tool } from '~/core/types';
import { runtimeTools, startToolSync, type HostToolInfo } from './hostApp';

/** A tool added at run time, as Tool Builder registers one (a package added from a folder). */
const pkg = (id: string, name = 'CSV Cleaner'): Tool => ({
  id, name, category: 'my-tools', icon: 'Table', description: 'Cleans CSV exports',
  modes: [
    { id: `${id}-clean`, name: 'Clean', inputs: [{ id: 'in', kind: 'code', language: 'csv' }], run: () => ({ kind: 'text', value: '' }) },
    { id: `${id}-file`, name: 'From a file', inputs: [{ id: 'f', kind: 'file' }], run: () => ({ kind: 'text', value: '' }) },
  ],
} as unknown as Tool);

afterEach(() => { registerTools([]); vi.useRealTimers(); });

/** The JetBrains plugin's tool tree and search learn of the tools installed in the app (jetbrains/…/ui/DevvyCatalog.kt). */
describe('the run-time tools sent to the IDE', () => {
  it('lists only the tools that are not built in, with the modes that take text', () => {
    expect(runtimeTools()).toEqual([]);
    registerTools([pkg('pkg-csv-cleaner')]);
    expect(runtimeTools()).toEqual([{
      id: 'pkg-csv-cleaner', name: 'CSV Cleaner', category: 'my-tools', description: 'Cleans CSV exports', icon: 'Table',
      modes: [{ id: 'pkg-csv-cleaner-clean', name: 'Clean', language: 'csv' }],
    }]);
  });

  it('sends the list at start and again when it changes, once per change', () => {
    vi.useFakeTimers();
    const sent: HostToolInfo[][] = [];
    const stop = startToolSync((t) => sent.push(t), 10);
    vi.advanceTimersByTime(20);
    expect(sent).toEqual([[]]);
    registerTools([pkg('pkg-a')]);
    useStore.setState({});
    vi.advanceTimersByTime(20);
    expect(sent.map((l) => l.map((t) => t.id))).toEqual([[], ['pkg-a']]);
    // The store changing without the catalogue: nothing new to send.
    useStore.setState({});
    vi.advanceTimersByTime(20);
    expect(sent).toHaveLength(2);
    // The same tools registered again: the same list, not sent again.
    registerTools([pkg('pkg-a')]);
    useStore.setState({});
    vi.advanceTimersByTime(20);
    expect(sent).toHaveLength(2);
    stop();
    registerTools([pkg('pkg-b')]);
    useStore.setState({});
    vi.advanceTimersByTime(20);
    expect(sent).toHaveLength(2);
  });
});

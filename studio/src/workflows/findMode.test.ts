import { describe, expect, it, vi } from 'vitest';
import { findMode } from './findMode';
import { findMode as runnerFindMode } from '~/runner/host';
import { findMode as headlessFindMode } from '~/headless';

describe('findMode', () => {
  it('finds a mode by mode id, screen id or alias, and nothing for an empty or unknown id', () => {
    expect(findMode('')).toBeUndefined();
    expect(findMode('no-such-mode')).toBeUndefined();
    expect(findMode('base64')?.tool.id).toBeTruthy();
  });
  it('is the one helper used by the app, the runner and the headless API', () => {
    expect(runnerFindMode).toBe(findMode);
    expect(headlessFindMode).toBe(findMode);
  });
});

describe('saved API requests in the workflow catalogue', () => {
  it('reports loading, then lists the requests once the API client has loaded', async () => {
    vi.resetModules();
    vi.doMock('@/apitools/engine', () => ({
      listSavedRequests: () => [
        { id: 'r1', name: 'Get', collectionId: null, collectionName: '', kind: 'http', method: 'GET', url: 'https://x' },
        { id: 'r2', name: 'Socket', collectionId: null, collectionName: '', kind: 'ws', method: '', url: 'wss://x' },
      ],
      sendSavedRequest: async () => ({}),
    }));
    const host = await import('./host');
    expect(host.appCatalog.savedRequests!()).toEqual([]);
    expect(host.appCatalog.savedRequestsStatus!()).toMatch(/Loading/);
    expect((await host.savedRequestsLoaded()).map((r) => r.id)).toEqual(['r1']);
    expect(host.appCatalog.savedRequests!().map((r) => r.id)).toEqual(['r1']);
    expect(host.appCatalog.savedRequestsStatus!()).toBeNull();
    vi.doUnmock('@/apitools/engine');
  });
  it('says why when the API client cannot load', async () => {
    vi.resetModules();
    vi.doMock('@/apitools/engine', () => { throw new Error('chunk failed'); });
    const host = await import('./host');
    await expect(host.savedRequestsLoaded()).rejects.toThrow();
    expect(host.appCatalog.savedRequestsStatus!()).toMatch(/Could not load the API Client/);
    vi.doUnmock('@/apitools/engine');
  });
});

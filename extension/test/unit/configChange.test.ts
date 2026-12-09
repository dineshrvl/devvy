import { describe, expect, it, vi } from 'vitest';
import { applyBackendUrl } from '../../src/configChange';

/** devvy.backendUrl: changing it takes effect in open views without reopening them. */
describe('devvy.backendUrl changed', () => {
  const host = (url: string) => {
    const h = { url, reload: vi.fn(() => { h.url = 'reloaded'; }), stale: (c: { url: string }) => c.url !== h.url };
    return h;
  };

  it('looks for the backend again, then reloads the views built for another address', async () => {
    const order: string[] = [];
    const engine = {
      current: undefined as { key?: string } | undefined, url: 'http://127.0.0.1:8001',
      discover: vi.fn(async () => { order.push('discover'); engine.url = 'http://10.0.0.5:9000'; engine.current = { key: undefined }; }),
      pageBackendUrl: () => engine.url,
    };
    const old = host('http://127.0.0.1:8001');
    const same = host('http://10.0.0.5:9000');
    old.reload.mockImplementation(() => { order.push('reload'); });
    await applyBackendUrl(engine, [old, same, undefined]);
    expect(order).toEqual(['discover', 'reload']);
    expect(same.reload).not.toHaveBeenCalled();
  });

  it('still reloads when the new backend is not answering (the views then say it is down, at the new address)', async () => {
    const engine = { current: undefined, discover: vi.fn(async () => { throw new Error('down'); }), pageBackendUrl: () => 'http://10.0.0.5:9000' };
    const old = host('http://127.0.0.1:8001');
    await applyBackendUrl(engine, [old]);
    expect(old.reload).toHaveBeenCalledTimes(1);
  });
});

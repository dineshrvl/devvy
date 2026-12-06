/// <reference lib="webworker" />
// A worker for the editor extension's self-test (platform/host.ts): it must start from the app's
// files and read another of them, which is what the app's real workers (codecs, PDF, Monaco) do.
self.onmessage = async () => {
  const out: Record<string, string> = {};
  try { out['worker fetch'] = `ok ${(await fetch(new URL('../index.html', import.meta.url))).status}`; } catch (e) { out['worker fetch'] = `FAIL ${(e as Error).message}`; }
  try { const m = await import('./selftest.chunk'); out['worker import'] = m.answer() === 42 ? 'ok' : 'FAIL wrong module'; } catch (e) { out['worker import'] = `FAIL ${(e as Error).message}`; }
  (self as unknown as Worker).postMessage(out);
};

/** What a change to Devvy's settings does to what is running (extension.ts). No vscode import: unit-tested. */
/**
 * devvy.backendUrl changed: use the new backend now (or Devvy's own engine again when it was
 * cleared), and reload the panel and tool tabs that were built for another address. Document
 * editors keep theirs until they are reopened, as when the engine moves (unsaved edits).
 */
export async function applyBackendUrl(engine: { discover(): Promise<unknown>; pageBackendUrl(): string; readonly current?: { key?: string } }, hosts: ({ stale(conn: { url: string; key?: string }): boolean; reload(): void } | undefined)[]): Promise<void> {
  await engine.discover().catch(() => undefined);
  const now = { url: engine.pageBackendUrl(), key: engine.current?.key };
  for (const h of hosts) if (h?.stale(now)) h.reload();
}

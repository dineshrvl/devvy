/**
 * Collections on the company server (platform/companyServer.ts): the collections, folders and saved
 * items on this device take part in platform/persist.ts as items of their own (ns "col", key
 * "<table>/<id>"), so they reach the person's data on the server and come back on their other devices
 * with the same rules as everything else: newer wins per item, deletions are sent as tombstones.
 *
 * Why no conflict copies: each saved item, folder and collection is its own item, so two devices only
 * collide when the same saved item is changed on both while one of them is offline; then the later
 * change wins and the earlier one is replaced. New items, renames of other items and deletions on
 * either side all merge. That case is rare enough that a duplicate "(conflict copy)" in every such
 * merge would cost more than it saves; the older version is not kept.
 *
 * While this is on, the app uses this device's collections even where a local engine serves its own
 * (collections/store.ts collectionsPrefs), since those are the ones kept in step with the server.
 */
import { changed, registerAdapter } from '~/platform/persist';
import { collectionsChanged, collectionsPrefs, deviceStorage, deviceWrites, type Table } from './store';

export const NS = 'col';
const TABLES: Table[] = ['collections', 'folders', 'items'];
let registered = false;

export function registerCollectionsSync(): void {
  if (registered) return;
  registered = true;
  collectionsPrefs.preferDevice = true;
  const db = deviceStorage();
  deviceWrites.onPut = (t, v) => changed(NS, `${t}/${v.id}`, v);
  deviceWrites.onDel = (t, ids) => { for (const id of ids) changed(NS, `${t}/${id}`, null); };
  let notify: ReturnType<typeof setTimeout> | null = null;
  registerAdapter(NS, {
    async list() {
      const out: { ns: string; key: string; value: unknown }[] = [];
      for (const t of TABLES) for (const v of await db.getAll<{ id: string }>(t)) out.push({ ns: NS, key: `${t}/${v.id}`, value: v });
      return out;
    },
    async apply(_ns, key, value) {
      const [t, ...rest] = key.split('/');
      const id = rest.join('/');
      if (!TABLES.includes(t as Table) || !id) return;
      if (value === null) await db.del(t as Table, [id]);
      else if (value && typeof value === 'object' && (value as { id?: unknown }).id === id) await db.put(t as Table, value as { id: string });
      if (!notify) notify = setTimeout(() => { notify = null; collectionsChanged(); }, 50);
    },
  });
}

/** Tests only. */
export function resetCollectionsSyncForTests(): void {
  registered = false;
  collectionsPrefs.preferDevice = false;
  delete deviceWrites.onPut;
  delete deviceWrites.onDel;
}

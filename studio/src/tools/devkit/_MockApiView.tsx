/**
 * Mock API: a workspace of mock servers. The list on the left (folders, search, import, each mock's
 * actions); the mocks you open in tabs on the right, each with its own Routes, Environment, Logs and
 * Settings (_mockEditor.tsx).
 *
 * Where each mock is kept (_mockApi.ts): on this computer in the engine, which serves it and saves each
 * change by itself shortly after it is made; as a shareable link on the hosted server, where changes
 * wait on this device until you publish them (the server limits how often a mock can change); or as a
 * draft on this device, not running anywhere yet.
 *
 * The tab saves which mocks are open and the one on show (state/screenState.ts): a copy of the tab, or
 * the tab reopened, opens them again; a saved item opened where they do not exist opens the mock on
 * show as a draft.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { useStore } from '~/state/store';
import { HOSTED } from '~/platform/hosted';
import { engineDownHint } from '~/platform/host';
import { Button, Empty, Icon, IconButton } from '~/components/ui';
import { Panel, PanelGroup, useNarrow } from '~/components/panels';
import { Handle } from '~/workbench/Workbench';
import { cn, downloadText } from '~/lib/util';
import { screenStart, useScreenState } from '~/state/screenState';
import {
  DEFAULT_HOSTED_EXPIRY, SHAREABLE_MOCKS, expiryFromChoice, hosted, isPast, loadDrafts, loadFolders, loadHosted, local, routeFromEndpoint, saveDrafts, saveFolders, saveHosted,
  takePendingEndpoint, type Draft, type Folder, type HostedRecord, type LocalRecord,
} from './_mockApi';
import {
  cloneDoc, docProblems, exampleDoc, exportFile, fileName, importText, legacyEndpoints, migrateDoc, newDoc, rid, toPayload, type MockDoc, type Where,
} from './_mockModel';
import { MockEditor, type EditorActions, type Item, type LogRow, type SaveState, type Section } from './_mockEditor';
import { MockSidebar } from './_mockSidebar';
import { Note } from './_mockParts';

interface Work { doc: MockDoc; state: SaveState; error: string; section: Section; routeId: string | null }
type Hosted = HostedRecord & { pending?: MockDoc };
type Err = Error & { status?: number };

const AUTOSAVE_MS = 700;

/** Shareable mocks kept by older versions hold endpoints only: give them routes (with ids) once. */
const withRoutes = (h: Hosted): Hosted => (Array.isArray(h.routes) && h.routes.length ? h : { ...h, ...toPayload(migrateDoc(h)), name: h.name });

function uniqueName(base: string, items: Item[]) {
  const names = new Set(items.map((i) => i.name));
  if (!names.has(base)) return base;
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`)) return `${base} ${n}`;
}

export default function MockApiView({ tabId }: ToolViewProps) {
  const backendUp = useStore((st) => st.backendUp);
  const localAvailable = !HOSTED && backendUp !== false;
  const narrow = useNarrow();
  const [locals, setLocals] = useState<LocalRecord[]>([]);
  const [localLoaded, setLocalLoaded] = useState(false);
  const [localError, setLocalError] = useState('');
  const [hostedList, setHostedList] = useState<Hosted[]>(() => loadHosted().map(withRoutes));
  const [drafts, setDrafts] = useState<Draft[]>(() => loadDrafts());
  const [folders, setFolders] = useState<Folder[]>(() => loadFolders());
  const [open, setOpen] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [work, setWork] = useState<Record<string, Work>>({});
  const [tries, setTries] = useState<Record<string, LogRow[]>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'warn' | 'danger' | 'ok'; text: string } | null>(null);
  const [listOpen, setListOpen] = useState(true);
  // On a narrow screen the list is a drawer over the mock: start with it closed.
  useEffect(() => { if (narrow) setListOpen(false); }, [narrow]);
  const [now, setNow] = useState(() => Date.now());
  const start = useRef(screenStart(tabId));
  const started = useRef(false);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const checked = useRef(new Set<string>());

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  // ---- the lists ----

  const putHosted = useCallback((fn: (l: Hosted[]) => Hosted[]) => setHostedList((l) => { const next = fn(l); saveHosted(next); return next; }), []);
  const putDrafts = useCallback((fn: (l: Draft[]) => Draft[]) => setDrafts((l) => { const next = fn(l); saveDrafts(next); return next; }), []);
  const putFolders = useCallback((fn: (l: Folder[]) => Folder[]) => setFolders((l) => { const next = fn(l); saveFolders(next); return next; }), []);

  const refreshLocal = useCallback(async () => {
    if (!localAvailable) { setLocals([]); setLocalLoaded(true); return; }
    try { setLocals(await local.list()); setLocalError(''); } catch (e) { setLocalError((e as Error).message); } finally { setLocalLoaded(true); }
  }, [localAvailable]);
  useEffect(() => { void refreshLocal(); }, [refreshLocal]);

  // Expired shareable mocks are gone from the server: take them off the list.
  useEffect(() => { if (hostedList.some((m) => isPast(m.expires_at, now))) putHosted((l) => l.filter((m) => !isPast(m.expires_at, now))); }, [now]); // eslint-disable-line react-hooks/exhaustive-deps

  const items: Item[] = useMemo(() => [
    ...locals.map((r): Item => ({ key: `local:${r.id}`, kind: 'local', where: 'local', id: r.id, name: r.name, doc: migrateDoc(r), folder: r.folder ?? null,
      base: local.base(r), enabled: r.enabled, expires_at: r.expires_at, expired: r.expired })),
    ...hostedList.filter((h) => !isPast(h.expires_at, now)).map((h): Item => ({ key: `hosted:${h.id}`, kind: 'hosted', where: 'hosted', id: h.id, token: h.token,
      name: h.name, doc: migrateDoc(h), folder: h.folder ?? null, base: h.url, enabled: true, expires_at: h.expires_at, expired: false })),
    ...drafts.map((d): Item => ({ key: `draft:${d.id}`, kind: 'draft', where: d.where, id: d.id, name: d.doc.name, doc: d.doc, folder: d.folder,
      base: '', enabled: true, expires_at: null, expired: false })),
  ], [locals, hostedList, drafts, now]);
  const itemsRef = useRef(items); itemsRef.current = items;
  const workRef = useRef(work); workRef.current = work;
  const byKey = (key: string) => itemsRef.current.find((i) => i.key === key);
  const hostedRec = (id: string) => hostedList.find((h) => h.id === id);

  /** The mock as it is being edited: unsaved changes first (and a shareable mock's unpublished ones). */
  const docOf = (key: string): MockDoc | undefined => {
    const w = workRef.current[key];
    if (w) return w.doc;
    const it = byKey(key);
    if (!it) return undefined;
    return it.kind === 'hosted' ? hostedList.find((h) => `hosted:${h.id}` === key)?.pending ?? it.doc : it.doc;
  };

  const setWorkOf = (key: string, patch: Partial<Work>) => setWork((w) => (w[key] ? { ...w, [key]: { ...w[key], ...patch } } : w));
  const ensureWork = (key: string, w: Record<string, Work>): Work | undefined => {
    if (w[key]) return w[key];
    const doc = docOf(key);
    if (!doc) return undefined;
    const pending = key.startsWith('hosted:') && !!hostedList.find((h) => `hosted:${h.id}` === key)?.pending;
    return { doc, state: pending ? 'dirty' : 'saved', error: '', section: 'routes', routeId: doc.routes[0]?.id ?? null };
  };

  // ---- opening and closing ----

  const openKey = (key: string) => {
    setWork((w) => { const x = ensureWork(key, w); return x && !w[key] ? { ...w, [key]: x } : w; });
    setOpen((o) => (o.includes(key) ? o : [...o, key]));
    setActive(key);
    if (narrow) setListOpen(false);
    const it = byKey(key);
    // A shareable mock may have expired or been deleted elsewhere since this device last saw it.
    if (it?.kind === 'hosted' && it.token && !checked.current.has(key)) {
      checked.current.add(key);
      hosted.get({ id: it.id, token: it.token }).then((fresh) => {
        putHosted((l) => l.map((h) => (h.id === it.id ? withRoutes({ ...h, ...fresh, token: h.token, folder: h.folder, pending: h.pending }) : h)));
      }).catch((e: Err) => {
        if (e.status === 404) { dropKey(key); setNotice({ tone: 'warn', text: `"${it.name}" no longer exists on the server: it expired or was deleted.` }); }
      });
    }
  };

  // A tab opened before its mock was in the list (just created or imported) gets its working copy here.
  useEffect(() => {
    if (open.every((k) => work[k])) return;
    setWork((w) => {
      let next = w;
      for (const k of open) {
        if (next[k]) continue;
        const x = ensureWork(k, next);
        if (x) next = { ...next, [k]: x };
      }
      return next;
    });
  }, [open, items]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Close a tab. A mock on this computer saves what is waiting first. */
  const closeKey = (key: string) => {
    if (timers.current[key]) { clearTimeout(timers.current[key]); delete timers.current[key]; void saveLocal(key); }
    setOpen((o) => {
      const i = o.indexOf(key);
      const next = o.filter((k) => k !== key);
      setActive((a) => (a === key ? next[Math.min(i, next.length - 1)] ?? null : a));
      return next;
    });
  };

  /** Forget a mock that is gone: its tab, its unsaved changes, its calls. */
  const dropKey = (key: string) => {
    if (timers.current[key]) { clearTimeout(timers.current[key]); delete timers.current[key]; }
    setOpen((o) => {
      const i = o.indexOf(key);
      const next = o.filter((k) => k !== key);
      setActive((a) => (a === key ? next[Math.min(i, next.length - 1)] ?? null : a));
      return next;
    });
    setWork((w) => { const { [key]: _gone, ...rest } = w; return rest; });
    setTries((t) => { const { [key]: _gone, ...rest } = t; return rest; });
    const [kind, id] = key.split(':');
    if (kind === 'local') setLocals((l) => l.filter((m) => m.id !== id));
    if (kind === 'hosted') putHosted((l) => l.filter((m) => m.id !== id));
    if (kind === 'draft') putDrafts((l) => l.filter((m) => m.id !== id));
  };

  /** A draft became a running mock (or a mock moved): its tab and changes follow it. */
  const rekey = (from: string, to: string, doc: MockDoc) => {
    setOpen((o) => (o.includes(from) ? o.map((k) => (k === from ? to : k)) : [...o, to]));
    setActive(to);
    setWork((w) => { const { [from]: old, ...rest } = w; return { ...rest, [to]: { ...(old ?? { section: 'routes' as Section, routeId: doc.routes[0]?.id ?? null }), doc, state: 'saved', error: '' } }; });
    setTries((t) => { const { [from]: old, ...rest } = t; return old ? { ...rest, [to]: old } : rest; });
  };

  // ---- saving ----

  const metaOf = (it: Item, patch: Partial<{ enabled: boolean; expires_at: string | null; folder: string | null }> = {}) =>
    ({ enabled: it.enabled, expires_at: it.expires_at, folder: it.folder, ...patch });

  const saveLocal = async (key: string, metaPatch: Parameters<typeof metaOf>[1] = {}) => {
    const it = byKey(key);
    const doc = docOf(key);
    if (!it || it.kind !== 'local' || !doc) return;
    if (docProblems(doc, 'local').length) { setWorkOf(key, { state: 'invalid' }); return; }
    setWorkOf(key, { state: 'saving' });
    try {
      const rec = await local.update(it.id, doc, metaOf(it, metaPatch));
      setLocals((l) => l.map((m) => (m.id === rec.id ? rec : m)));
      setWork((w) => (w[key] ? { ...w, [key]: { ...w[key], state: w[key].doc === doc ? 'saved' : w[key].state, error: '' } } : w));
    } catch (e) {
      if ((e as Err).status === 404 || /No such mock/.test((e as Error).message)) {
        dropKey(key); setNotice({ tone: 'warn', text: `"${it.name}" was deleted (in another window, or the other app on this computer).` });
      } else setWorkOf(key, { state: 'error', error: `Not saved: ${(e as Error).message}` });
    }
  };

  const edit = (key: string) => (fn: (d: MockDoc) => MockDoc) => {
    const it = byKey(key);
    if (!it) return;
    setWork((w) => {
      const cur = ensureWork(key, w);
      if (!cur) return w;
      const doc = fn(cur.doc);
      const state: SaveState = it.kind === 'draft' ? 'saved' : it.kind === 'hosted' ? 'dirty' : docProblems(doc, 'local').length ? 'invalid' : 'dirty';
      if (it.kind === 'draft') putDrafts((l) => l.map((d) => (d.id === it.id ? { ...d, doc } : d)));
      if (it.kind === 'hosted') {
        clearTimeout(timers.current[key]);
        timers.current[key] = setTimeout(() => { delete timers.current[key]; putHosted((l) => l.map((h) => (h.id === it.id ? { ...h, pending: workRef.current[key]?.doc ?? doc } : h))); }, 300);
      }
      if (it.kind === 'local' && state === 'dirty') {
        clearTimeout(timers.current[key]);
        timers.current[key] = setTimeout(() => { delete timers.current[key]; void saveLocal(key); }, AUTOSAVE_MS);
      }
      return { ...w, [key]: { ...cur, doc, state, error: '' } };
    });
  };

  // Leaving the screen: save what is waiting.
  useEffect(() => () => {
    for (const [key, t] of Object.entries(timers.current)) {
      clearTimeout(t);
      if (key.startsWith('local:')) void saveLocal(key);
      if (key.startsWith('hosted:')) { const doc = workRef.current[key]?.doc; const id = key.slice(7); if (doc) saveHosted(loadHosted().map((h) => (h.id === id ? { ...h, pending: doc } as Hosted : h))); }
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- making mocks ----

  const makeMock = async (doc: MockDoc, folder: string | null = null, where?: Where): Promise<string | null> => {
    const w: Where = !SHAREABLE_MOCKS ? 'local' : where ?? (localAvailable ? 'local' : 'hosted');
    if (w === 'local' && localAvailable) {
      try {
        const rec = await local.create(doc, { enabled: true, expires_at: null, folder });
        setLocals((l) => [...l.filter((m) => m.id !== rec.id), rec]);
        return `local:${rec.id}`;
      } catch (e) {
        setNotice({ tone: 'warn', text: `The engine did not take it (${(e as Error).message}). It is kept as a draft on this device.` });
      }
    }
    const d: Draft = { id: rid(), where: w, folder, doc, created_at: new Date().toISOString() };
    putDrafts((l) => [...l, d]);
    return `draft:${d.id}`;
  };
  const createAndOpen = async (doc: MockDoc, folder: string | null = null, where?: Where) => {
    setBusy(true);
    try {
      const key = await makeMock(doc, folder, where);
      if (key) setTimeout(() => openKey(key), 0);
      return key;
    } finally { setBusy(false); }
  };

  // ---- start: a response from the API client, the tab's own state, or a saved item ----

  useEffect(() => {
    if (started.current || !localLoaded) return;
    started.current = true;
    const ep = takePendingEndpoint();
    if (ep) { void createAndOpen(newDoc(uniqueName('Mock from a response', itemsRef.current), [routeFromEndpoint(ep)])); return; }
    const st = start.current as { open?: unknown; active?: unknown; mock?: Record<string, unknown> } | undefined;
    if (!st) return;
    const keys = Array.isArray(st.open) ? st.open.filter((k): k is string => typeof k === 'string' && !!byKey(k)) : [];
    if (keys.length) {
      for (const k of keys) openKey(k);
      if (typeof st.active === 'string' && keys.includes(st.active)) setActive(st.active);
      return;
    }
    if (st.mock && typeof st.mock === 'object') {
      const where: Where = SHAREABLE_MOCKS && (st.mock.where === 'hosted' || !localAvailable) ? 'hosted' : 'local';
      const d: Draft = { id: rid(), where, folder: null, doc: migrateDoc(st.mock), created_at: new Date().toISOString() };
      putDrafts((l) => [...l, d]);
      setTimeout(() => openKey(`draft:${d.id}`), 0);
    }
  }, [localLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // What a saved tab keeps: the open mocks and the one on show (a draft elsewhere; no tokens).
  const activeDoc = active ? work[active]?.doc ?? items.find((i) => i.key === active)?.doc : undefined;
  const activeItem = active ? items.find((i) => i.key === active) : undefined;
  useScreenState(tabId, {
    version: 2, open, active,
    ...(activeDoc && activeItem ? { mock: { ...toPayload(activeDoc), where: activeItem.where, endpoints: legacyEndpoints(activeDoc) } } : {}),
  });

  // ---- actions on one mock ----

  const remove = async (key: string) => {
    const it = byKey(key);
    if (!it) return;
    setNotice(null);
    if (it.kind === 'local') {
      try { await local.remove(it.id); } catch (e) {
        if (!((e as Err).status === 404 || /No such mock/.test((e as Error).message))) { setNotice({ tone: 'danger', text: `Not deleted: ${(e as Error).message}` }); return; }
      }
      dropKey(key);
      void refreshLocal();
    } else if (it.kind === 'hosted') {
      try { await hosted.remove({ id: it.id, token: it.token ?? '' }); } catch (e) {
        const s = (e as Err).status;
        if (s === 403) setNotice({ tone: 'warn', text: `"${it.name}" was taken off this list, but the server did not accept this device's token for it, so its link keeps answering until it expires (${new Date(it.expires_at ?? '').toLocaleString()}).` });
        else if (s !== 404) { setNotice({ tone: 'danger', text: `Not deleted: ${(e as Error).message}` }); return; }
      }
      dropKey(key);
    } else dropKey(key);
  };

  const duplicate = async (key: string) => {
    const it = byKey(key), doc = docOf(key);
    if (!it || !doc) return;
    const copy = cloneDoc(doc, uniqueName(`${doc.name} copy`, itemsRef.current));
    // A copy of a shareable mock starts as a draft: publishing makes a new link.
    await createAndOpen(copy, it.folder, it.kind === 'local' ? 'local' : it.where);
    if (it.kind !== 'local') setNotice({ tone: 'info', text: 'The copy is a draft on this device. Publish it to get its own link.' });
  };

  const setFolderOf = (key: string, folder: string | null) => {
    const it = byKey(key);
    if (!it) return;
    if (it.kind === 'local') void saveLocal(key, { folder });
    if (it.kind === 'hosted') putHosted((l) => l.map((h) => (h.id === it.id ? { ...h, folder } : h)));
    if (it.kind === 'draft') putDrafts((l) => l.map((d) => (d.id === it.id ? { ...d, folder } : d)));
  };

  const exportKey = (key: string) => { const doc = docOf(key); if (doc) downloadText(exportFile(doc), fileName(doc), 'application/json'); };

  const actionsFor = (key: string, it: Item): EditorActions => ({
    save: () => { clearTimeout(timers.current[key]); delete timers.current[key]; void saveLocal(key); },
    publish: async (expiry) => {
      const doc = docOf(key);
      if (!doc) return;
      setBusy(true); setNotice(null);
      try {
        if (it.kind === 'draft' && it.where === 'local') {
          const rec = await local.create(doc, { enabled: true, expires_at: null, folder: it.folder });
          setLocals((l) => [...l, rec]);
          putDrafts((l) => l.filter((d) => d.id !== it.id));
          rekey(key, `local:${rec.id}`, doc);
          setNotice({ tone: 'ok', text: 'Created. Copy its address from the bar above.' });
        } else if (it.kind === 'draft') {
          const rec = await hosted.create(doc, expiry || DEFAULT_HOSTED_EXPIRY);
          putHosted((l) => [...l, withRoutes({ ...rec, folder: it.folder })]);
          putDrafts((l) => l.filter((d) => d.id !== it.id));
          checked.current.add(`hosted:${rec.id}`);
          rekey(key, `hosted:${rec.id}`, doc);
          setNotice({ tone: 'ok', text: 'Published. Anyone with the link can call it until it expires.' });
        } else if (it.kind === 'hosted') {
          clearTimeout(timers.current[key]); delete timers.current[key];
          const rec = await hosted.update({ id: it.id, token: it.token ?? '' }, doc, expiry);
          putHosted((l) => l.map((h) => (h.id === it.id ? withRoutes({ ...h, ...rec, token: h.token, folder: h.folder, pending: undefined }) : h)));
          setWork((w) => (w[key] ? { ...w, [key]: { ...w[key], state: w[key].doc === doc ? 'saved' : 'dirty', error: '' } } : w));
          setNotice({ tone: 'ok', text: expiry ? 'Published, with the new expiry. The link stays the same.' : 'Published. The link stays the same.' });
        }
      } catch (e) {
        const s = (e as Err).status;
        if (it.kind === 'hosted' && s === 404) { dropKey(key); setNotice({ tone: 'warn', text: `"${it.name}" no longer exists on the server: it expired or was deleted.` }); }
        else if (key.startsWith('draft:')) setNotice({ tone: 'danger', text: (e as Error).message });
        else setWorkOf(key, { state: 'error', error: (e as Error).message });
      } finally { setBusy(false); }
    },
    setEnabled: (v) => void saveLocal(key, { enabled: v }),
    setExpiry: (choice) => {
      if (it.kind === 'local') void saveLocal(key, { expires_at: expiryFromChoice(choice) });
      else if (it.kind === 'hosted') void actionsFor(key, it).publish(choice);
    },
    setDraftWhere: (w) => putDrafts((l) => l.map((d) => (d.id === it.id ? { ...d, where: w } : d))),
    moveTo: async (w) => {
      const doc = docOf(key);
      if (!doc || it.kind === 'draft') return;
      setBusy(true); setNotice(null);
      try {
        if (w === 'hosted' && it.kind === 'local') {
          const rec = await hosted.create(doc, DEFAULT_HOSTED_EXPIRY);
          putHosted((l) => [...l, withRoutes({ ...rec, folder: it.folder })]);
          checked.current.add(`hosted:${rec.id}`);
          try { await local.remove(it.id); } catch { /* already gone */ }
          setLocals((l) => l.filter((m) => m.id !== it.id));
          rekey(key, `hosted:${rec.id}`, doc);
          setNotice({ tone: 'ok', text: 'Moved: it is now a shareable link, for 7 days.' });
        } else if (w === 'local' && it.kind === 'hosted') {
          const rec = await local.create(doc, { enabled: true, expires_at: null, folder: it.folder });
          setLocals((l) => [...l, rec]);
          let left = '';
          try { await hosted.remove({ id: it.id, token: it.token ?? '' }); } catch (e) { if ((e as Err).status !== 404) left = ' The old link could not be deleted and answers until it expires.'; }
          putHosted((l) => l.filter((h) => h.id !== it.id));
          rekey(key, `local:${rec.id}`, doc);
          setNotice({ tone: left ? 'warn' : 'ok', text: `Moved to this computer.${left}` });
        }
      } catch (e) { setNotice({ tone: 'danger', text: `Not moved: ${(e as Error).message}` }); } finally { setBusy(false); }
    },
    remove: () => void remove(key),
    exportJson: () => exportKey(key),
  });

  // ---- the list's actions ----

  const sidebarActions = {
    open: openKey,
    create: () => void createAndOpen(newDoc(uniqueName('My mock', itemsRef.current))),
    example: () => void createAndOpen({ ...exampleDoc(), name: uniqueName('Users API', itemsRef.current) }),
    importFile: async (text: string, name: string) => {
      setNotice(null);
      try {
        const got = importText(text);
        let first: string | null = null;
        for (const d of got.docs) {
          const key = await makeMock({ ...d, name: uniqueName(d.name, itemsRef.current) });
          first ??= key;
        }
        if (first) { const k = first; setTimeout(() => openKey(k), 0); }
        const routes = got.docs.reduce((n, d) => n + d.routes.length, 0);
        setNotice({ tone: 'ok', text: `${got.format}: imported ${got.docs.length === 1 ? `"${got.docs[0].name}"` : `${got.docs.length} mocks`} with ${routes} route${routes === 1 ? '' : 's'} from ${name}.${got.notes.length ? ` ${got.notes.join(' ')}` : ''}` });
      } catch (e) { setNotice({ tone: 'danger', text: `${name}: ${(e as Error).message}` }); }
    },
    newFolder: () => { const f = { id: rid(), name: 'New folder' }; putFolders((l) => [...l, f]); return f.id; },
    renameFolder: (id: string, name: string) => putFolders((l) => l.map((f) => (f.id === id ? { ...f, name } : f))),
    deleteFolder: (id: string) => {
      for (const it of itemsRef.current.filter((i) => i.folder === id)) setFolderOf(it.key, null);
      putFolders((l) => l.filter((f) => f.id !== id));
    },
    rename: (key: string, name: string) => {
      const it = byKey(key);
      if (!it) return;
      edit(key)((d) => ({ ...d, name }));
      if (it.kind === 'hosted') setNotice({ tone: 'info', text: 'Renamed here. Choose Publish changes to rename it on the server too.' });
    },
    duplicate: (key: string) => void duplicate(key),
    move: setFolderOf,
    exportJson: exportKey,
    remove,
  };

  // ---- layout ----

  const dirty = new Set(Object.entries(work).filter(([, w]) => w.state !== 'saved').map(([k]) => k));
  const localNote = HOSTED ? <div className="m-1.5 text-2xs text-fg-subtle">Mocks on this computer need the Devvy desktop app or the VS Code extension. Here, mocks are shareable links.</div>
    : backendUp === false ? <div className="m-1.5 text-2xs text-warn">Mocks on this computer are not listed: the Devvy engine is not running. {engineDownHint()}</div>
      : localError ? <div className="m-1.5 text-2xs text-danger">Mocks on this computer could not be listed: {localError}</div> : null;

  const sidebar = (
    <MockSidebar items={items} folders={folders} activeKey={active} dirty={dirty} localNote={localNote} now={now}
      actions={{ ...sidebarActions, hide: open.length ? () => setListOpen(false) : undefined }} />
  );

  const tabs = (
    <div className="flex h-8 shrink-0 items-stretch border-b border-line bg-panel" data-testid="mock-tabs">
      {(!listOpen || narrow) && <IconButton label="Show the list of mocks" icon="PanelLeftOpen" className="m-0.5" onClick={() => setListOpen(true)} />}
      <div role="tablist" aria-label="Open mocks" className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none]">
        {open.map((key) => {
          const it = items.find((i) => i.key === key);
          if (!it) return null;
          const name = work[key]?.doc.name ?? it.name;
          return (
            <div key={key} role="tab" aria-selected={key === active} className={cn('group flex max-w-[200px] shrink-0 items-center border-r border-line pl-2 pr-0.5 text-xs', key === active ? 'bg-canvas text-fg shadow-[inset_0_-2px_0] shadow-accent' : 'text-fg-muted hover:bg-hover')}>
              <button type="button" className="flex min-w-0 items-center gap-1.5" onClick={() => setActive(key)} title={name} data-testid="mock-tab">
                <Icon name={it.kind === 'draft' ? 'FilePen' : it.where === 'local' ? 'Laptop' : 'Link'} size={12} className="shrink-0 text-fg-subtle" />
                <span className="truncate">{name}</span>
                {dirty.has(key) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" aria-label="Changes not saved" />}
              </button>
              <IconButton label={`Close ${name}`} icon="X" size={12} className="h-6 w-6" onClick={() => closeKey(key)} />
            </div>
          );
        })}
      </div>
      <IconButton label="New mock" icon="Plus" className="m-0.5" onClick={sidebarActions.create} disabled={busy} />
    </div>
  );

  const activeWork = active ? work[active] : undefined;
  const main = (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      {tabs}
      {notice && (
        <div className="shrink-0 px-2 pt-2" data-testid="mock-notice">
          <Note tone={notice.tone}><div className="flex items-start gap-2"><span className="min-w-0 flex-1">{notice.text}</span>
            <button type="button" aria-label="Dismiss" className="shrink-0 text-fg-subtle hover:text-fg" onClick={() => setNotice(null)}><Icon name="X" size={12} /></button></div></Note>
        </div>
      )}
      <div className="min-h-0 flex-1">
        {activeItem && activeWork ? (
          <MockEditor key={active!} item={activeItem} doc={activeWork.doc} edit={edit(active!)} state={activeWork.state} error={activeWork.error}
            problems={docProblems(activeWork.doc, activeItem.where)} section={activeWork.section} onSection={(s) => setWorkOf(active!, { section: s })}
            routeId={activeWork.routeId} onRoute={(id) => setWorkOf(active!, { routeId: id })} actions={actionsFor(active!, activeItem)} busy={busy}
            localAvailable={localAvailable} now={now} tries={tries[active!] ?? []}
            addTry={(r) => setTries((t) => ({ ...t, [active!]: r ? [r, ...(t[active!] ?? [])].slice(0, 100) : [] }))} />
        ) : (
          <Empty icon="ServerCog" title="Make a fake API to build or test against" hint="Open a mock from the list, or start a new one. Each mock has routes, each route one or more responses chosen by rules.">
            <div className="flex flex-wrap justify-center gap-1.5">
              <Button variant="primary" onClick={sidebarActions.create} disabled={busy}><Icon name="Plus" size={13} />New mock</Button>
              <Button onClick={sidebarActions.example} disabled={busy}>Start from an example</Button>
            </div>
          </Empty>
        )}
      </div>
    </div>
  );

  if (narrow) {
    const showList = listOpen || !open.length;
    return (
      <div className="relative flex h-full min-h-0 flex-col overflow-hidden" data-testid="mock-workspace">
        {open.length ? main : sidebar}
        {open.length > 0 && showList && (
          <>
            <button type="button" aria-label="Hide the list" className="absolute inset-0 z-20 bg-black/30" onClick={() => setListOpen(false)} />
            <div className="absolute inset-y-0 left-0 z-30 w-[min(300px,85%)] border-r border-line shadow-pop">{sidebar}</div>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-0" data-testid="mock-workspace">
      {listOpen || !open.length ? (
        <PanelGroup direction="horizontal" autoSaveId="mock-api-workspace">
          <Panel id="list" order={1} defaultSize={24} minSize={14} maxSize={45}>{sidebar}</Panel>
          <Handle />
          <Panel id="main" order={2} defaultSize={76} minSize={40}>{main}</Panel>
        </PanelGroup>
      ) : main}
    </div>
  );
}

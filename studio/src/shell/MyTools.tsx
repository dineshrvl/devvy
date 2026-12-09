/**
 * Managing custom tools: the list, New tool, Import, Export all, the format and Delete. Shown in the
 * sidebar's My tools pane, in Settings > My tools (the app's dialog and VS Code's Settings tab), and
 * editing happens in the Tool Builder. Making, editing and importing need Pro (tool-builder); the
 * tools themselves keep working on every plan.
 */
import { useRef } from 'react';
import { toast } from 'sonner';
import { useStore, type UserToolKind } from '~/state/store';
import { Badge, Button, Empty, Icon, IconButton } from '~/components/ui';
import { downloadText } from '~/lib/util';
import { cn } from '~/lib/util';
import { KIND_INFO, newUserTool } from '~/usertools/convert';
import { exportTools, FORMAT_DOCS_URL, isManifestV2 } from '~/usertools/format';
import { can, requireFeature, useLicence } from '~/platform/license';
import { openExternal } from '~/platform/host';
import { importIntoBuilder } from '~/tools/my-tools/_share';
import { NEW_TOOL, STORAGE_NOTE } from '~/tools/my-tools/_BuilderView';
import { askConfirm } from '~/components/ask';
import { hidesDevvy } from '~/platform/edition';

export const TOOL_PACKS_DOCS_URL = 'https://github.com/dineshrvl/devvy/blob/main/docs/tool-packs.md';
const fileName = (name: string) => `${name.replace(/\W+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'tool'}.devvy.json`;

/** Open the Tool Builder on a new tool of a kind, or on its kind picker. Needs the tool-builder feature. */
export function startNewTool(kind?: UserToolKind) {
  if (!requireFeature('tool-builder')) return;
  const s = useStore.getState();
  const edit = (id: string) => { s.set({ editingUserTool: id, settingsOpen: false }); s.openEntry('tool-builder'); };
  if (!kind) { edit(NEW_TOOL); return; }
  const t = newUserTool(kind); s.saveUserTools([...s.userTools, t]); edit(t.id);
}

/** Import a devvy-tool file into My tools and open the first tool for review. */
export async function importToolFile(f?: File) {
  if (!f || !requireFeature('tool-builder')) return;
  const s = useStore.getState();
  try {
    const r = importIntoBuilder(await f.text(), s.userTools);
    s.saveUserTools(r.tools);
    toast.success(`Imported ${r.added.length} tool${r.added.length === 1 ? '' : 's'} with no permissions. Review each one in the Tool Builder before running it.`);
    if (r.reviewId) { s.set({ editingUserTool: r.reviewId, settingsOpen: false }); s.openEntry('tool-builder'); }
  } catch (e) { toast.error((e as Error).message); }
}

export function MyToolsManager({ variant = 'pane' }: { variant?: 'pane' | 'settings' }) {
  const s = useStore();
  const canBuild = can(useLicence((x) => x.status), 'tool-builder');
  const file = useRef<HTMLInputElement>(null);
  const edit = (id: string | null) => { s.set({ editingUserTool: id, settingsOpen: false }); s.openEntry('tool-builder'); };
  // New tool opens the builder on its kind picker (no tool is made until a kind is chosen).
  const create = (kind?: UserToolKind) => {
    if (!requireFeature('tool-builder')) return;
    if (!kind) { edit(NEW_TOOL); return; }
    const t = newUserTool(kind); s.saveUserTools([...s.userTools, t]); edit(t.id);
  };
  const onImport = async (f?: File) => {
    if (!f || !requireFeature('tool-builder')) return;
    try {
      const text = await f.text();
      if (isManifestV2(text)) {
        const { addFromManifest } = await import('~/usertools/pkg/install');
        const r = await addFromManifest(text);
        toast.success(`${r.replaced ? 'Updated' : 'Added'} ${r.def.name}. It asks for your trust before it first runs anything outside the sandbox.`);
        edit(r.def.id);
        return;
      }
      const r = importIntoBuilder(text, s.userTools);
      s.saveUserTools(r.tools);
      toast.success(`Imported ${r.added.length} tool${r.added.length === 1 ? '' : 's'} with no permissions. Review each one in the Tool Builder before running it.`);
      if (r.reviewId) edit(r.reviewId);
    } catch (e) { toast.error((e as Error).message); }
  };
  const remove = (id: string, name: string) => { void askConfirm({ title: `Delete "${name || 'Untitled tool'}"?`, body: 'This cannot be undone.', confirmLabel: 'Delete', danger: true }).then((ok) => { if (ok) s.saveUserTools(useStore.getState().userTools.filter((t) => t.id !== id)); }); };
  const settings = variant === 'settings';
  return (
    <div className={cn('flex min-h-0 flex-col', !settings && 'flex-1')}>
      <div className={cn('flex flex-wrap items-center gap-1.5', settings ? 'pb-3' : 'border-b border-line p-2')}>
        <Button variant="primary" onClick={() => create()}><Icon name="Plus" size={13} />New tool</Button>
        <Button onClick={() => { if (requireFeature('tool-builder')) file.current?.click(); }}><Icon name="Upload" size={13} />Import</Button>
        <Button disabled={!s.userTools.length} onClick={() => downloadText(exportTools(s.userTools), s.userTools.length === 1 ? fileName(s.userTools[0].name) : 'devvy-tools.json', 'application/json')}><Icon name="Download" size={13} />Export all</Button>
        <Button variant="ghost" onClick={() => void openExternal(FORMAT_DOCS_URL)} title="The devvy-tool file format"><Icon name="FileJson" size={13} />Format</Button>
        <input ref={file} type="file" accept=".json,application/json" hidden aria-label="Tools file to import" onChange={(e) => { void onImport(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {!canBuild && (
        <div role="note" className={cn('rounded-lg border border-accent/30 bg-accent/10 p-2.5 text-2xs text-fg-muted', settings ? 'mb-3' : 'm-2')}>
          <span className="font-medium text-fg">Making, editing and importing tools is part of Pro.</span> Your tools keep working on Free, and you can always export or delete them.
        </div>
      )}
      <div className={cn('min-h-0 flex-1 overflow-auto scroll-thin', !settings && 'p-2')} role="list" aria-label="Your tools">
        {!s.userTools.length && <Empty icon="Wrench" title="No tools of your own yet" hint="Make a script, a front for your own HTTP service, or a tab for a web app of yours. It gets the same editor, options, search and tabs as the built-in tools." />}
        {s.userTools.map((t) => {
          const kind = t.kind ?? 'script';
          return (
            <div key={t.id} role="listitem" className="group mb-1 flex items-center gap-2 rounded-lg border border-line bg-raised/40 px-2.5 py-2 hover:border-line-strong">
              <Icon name={KIND_INFO[kind].icon} size={14} className="shrink-0 text-fg-subtle" />
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { s.set({ settingsOpen: false }); s.openEntry(t.id); }}>
                <div className="flex items-center gap-1.5"><span className="truncate text-xs font-medium text-fg">{t.name || 'Untitled tool'}</span><Badge>{KIND_INFO[kind].label}</Badge></div>
                <div className="truncate text-2xs text-fg-subtle">{t.description || 'No description'}</div>
              </button>
              {(t.allowNetwork || t.allowSecrets) && <Icon name="ShieldAlert" size={13} className="shrink-0 text-warn" aria-label="Has extra permissions" />}
              <IconButton label="Edit" icon="Pencil" onClick={() => edit(t.id)} />
              <IconButton label="Export" icon="Share" onClick={() => downloadText(exportTools([t]), t.kind === 'package' ? 'devvy-tool.json' : fileName(t.name), 'application/json')} />
              {settings && <IconButton label="Delete" icon="Trash2" onClick={() => remove(t.id, t.name)} />}
            </div>
          );
        })}
      </div>
      <div className={cn('text-2xs leading-4 text-fg-subtle', settings ? 'pt-3' : 'border-t border-line p-2')}>
        {settings ? <>{STORAGE_NOTE} <button type="button" className="text-accent hover:underline" onClick={() => void openExternal(TOOL_PACKS_DOCS_URL)}>About company tool packs</button>.</>
          : `Stored on this device, never on ${hidesDevvy() ? 'a server' : 'Devvy\'s servers'}. Scripts run sandboxed: no network, files or secret variables unless you allow it per tool.`}
      </div>
    </div>
  );
}

export function MyToolsPane() {
  return <MyToolsManager variant="pane" />;
}

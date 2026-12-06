import { useRef } from 'react';
import { toast } from 'sonner';
import { useStore } from '~/state/store';
import { Button, Empty, Icon, IconButton } from '~/components/ui';
import { downloadText } from '~/lib/util';
import { exportTools, importTools, newUserTool } from '~/usertools/convert';

export function MyToolsPane() {
  const s = useStore();
  const file = useRef<HTMLInputElement>(null);
  const edit = (id: string) => { s.set({ editingUserTool: id }); s.openEntry('tool-builder'); };
  const create = () => { const t = newUserTool(); s.saveUserTools([...s.userTools, t]); edit(t.id); };
  const onImport = async (f?: File) => {
    if (!f) return;
    try {
      const added = importTools(await f.text(), s.userTools.map((t) => t.id));
      s.saveUserTools([...s.userTools, ...added]);
      toast.success(`Imported ${added.length} tool${added.length === 1 ? '' : 's'}. Review the code before running.`);
      if (added[0]) edit(added[0].id);
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1.5 border-b border-line p-2">
        <Button variant="primary" onClick={create}><Icon name="Plus" size={13} />New tool</Button>
        <Button onClick={() => file.current?.click()}><Icon name="Upload" size={13} />Import</Button>
        <Button disabled={!s.userTools.length} onClick={() => downloadText(exportTools(s.userTools), 'devvy-tools.json', 'application/json')}><Icon name="Download" size={13} />Export all</Button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { onImport(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2 scroll-thin">
        {!s.userTools.length && <Empty icon="Wrench" title="No tools of your own yet" hint="Write a small JavaScript function and it becomes a tool with the same editor, options, search and tabs as the built-in ones. Use {{variables}} from your environments." />}
        {s.userTools.map((t) => (
          <div key={t.id} className="group mb-1 flex items-center gap-2 rounded-lg border border-line bg-raised/40 px-2.5 py-2 hover:border-line-strong">
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => s.openEntry(t.id)}>
              <div className="truncate text-xs font-medium text-fg">{t.name || 'Untitled tool'}</div>
              <div className="truncate text-2xs text-fg-subtle">{t.description || 'No description'}</div>
            </button>
            {(t.allowNetwork || t.allowSecrets) && <Icon name="ShieldAlert" size={13} className="shrink-0 text-warn" aria-label="Has extra permissions" />}
            <IconButton label="Edit" icon="Pencil" onClick={() => edit(t.id)} />
            <IconButton label="Export" icon="Share" onClick={() => downloadText(exportTools([t]), `${t.name.replace(/\W+/g, '-').toLowerCase() || 'tool'}.devvy.json`, 'application/json')} />
          </div>
        ))}
      </div>
      <div className="border-t border-line p-2 text-2xs text-fg-subtle">Your tools run sandboxed: no network, files or secret variables unless you allow it per tool.</div>
    </div>
  );
}

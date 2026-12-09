/**
 * The list of saved workflows: open, new, import, rename, duplicate, export, delete, and the templates.
 *
 * In the full app it is the left sidebar's Workflows pane (shell/Shell.tsx), like Collections and My
 * tools, and the Workflows screen shows only the editor. Where the app shows one tool and none of its
 * own chrome (a VS Code tool tab, platform/host.ts `isSingleToolView`) there is no sidebar, so the screen
 * shows this list itself, at its left (`WorkflowList` with `onHide`).
 */
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useStore } from '~/state/store';
import { Icon, IconButton, TextInput } from '~/components/ui';
import { cn, downloadText } from '~/lib/util';
import { askConfirm } from '~/components/ask';
import { newWorkflow, type Workflow } from '../model';
import { useWorkflows } from '../store';
import { fromTemplate, TEMPLATES } from '../templates';

/** Open the sidebar's Workflows pane (the full app's list of workflows). */
export const showWorkflowsPane = () => useStore.getState().set({ pane: 'workflows', sidebarOpen: true });

/** The sidebar's Workflows pane: opening a workflow opens (or brings forward) the Workflows screen with it. */
export function WorkflowsPane() {
  const openEntry = useStore((s) => s.openEntry);
  const requestOpen = useWorkflows((s) => s.requestOpen);
  const shown = useWorkflows((s) => s.shown);
  const open = (id: string) => { openEntry('workflows'); requestOpen(id); };
  return <WorkflowList currentId={shown} onOpen={open} />;
}

/**
 * The list itself. `onOpen` shows a workflow; `onHide`, when given, adds a button that hides the list
 * (the screen's own list) and gives it a heading of its own, which the sidebar already has.
 */
export function WorkflowList({ currentId, onOpen, onHide }: { currentId: string | null; onOpen(id: string): void; onHide?: () => void }) {
  const { list, loaded, load, upsert, remove } = useWorkflows();
  const [q, setQ] = useState('');
  // Templates start open while there is no workflow yet, folded away once there is.
  const [templatesOpen, setShowTemplates] = useState<boolean | null>(null);
  const showTemplates = templatesOpen ?? (loaded && !list.length);
  const [renaming, setRenaming] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  useEffect(() => { load(); }, [load]);

  // The sidebar is part of the app's first load: the code that reads, writes and copies workflow files
  // (and the tool catalog an export names steps from) loads when one of those is used.
  const files = () => Promise.all([import('../format'), import('../host')]);
  const create = (w: Workflow) => { upsert(w, { version: true, now: true }); onOpen(w.id); };
  const onImport = async (file: File) => {
    try {
      const [{ importWorkflows }] = await files();
      const wfs = importWorkflows(await file.text());
      wfs.forEach((w) => upsert(w, { version: true, now: true }));
      onOpen(wfs[0].id);
      toast.success(`Imported ${wfs.length} workflow${wfs.length === 1 ? '' : 's'}. Review the steps before running; secret variables are off.`);
    } catch (e) { toast.error((e as Error).message); }
  };
  const onDelete = async (w: Workflow) => {
    if (!(await askConfirm({ title: `Delete "${w.name}" and its run history?`, body: 'This cannot be undone. Export it first if you may want it back.', confirmLabel: 'Delete', danger: true }))) return;
    await remove(w.id);
  };
  const onExport = async (w: Workflow) => {
    const [{ exportWorkflows, exportFileName }, { appCatalog }] = await files();
    downloadText(exportWorkflows([w], appCatalog), exportFileName([w]), 'application/json');
  };
  const onDuplicate = async (w: Workflow) => { const { duplicateWorkflow } = await import('../ops'); create(duplicateWorkflow(w)); };
  const rename = (w: Workflow, name: string) => { const n = name.trim(); if (n && n !== w.name) upsert({ ...w, name: n }, { version: true }); setRenaming(null); };

  const shown = list.filter((w) => !q || `${w.name} ${w.description ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const actions = (
    <>
      <IconButton label="New workflow" icon="Plus" onClick={() => create(newWorkflow())} />
      <IconButton label="Import a workflow file" icon="Upload" onClick={() => importRef.current?.click()} />
    </>
  );
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', onHide && 'w-[230px] shrink-0 border-r border-line bg-panel')}
      role={onHide ? 'complementary' : undefined} aria-label={onHide ? 'Workflows' : undefined} data-testid="workflow-list">
      <input ref={importRef} type="file" accept=".json,application/json" hidden aria-label="Workflow file"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImport(f); e.target.value = ''; }} />
      {onHide ? (
        <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line pl-3 pr-1">
          <span className="eyebrow flex-1">Workflows</span>
          {actions}
          <IconButton label="Hide list" icon="PanelLeftClose" onClick={onHide} />
        </div>
      ) : null}
      <div className="flex items-center gap-1 p-2">
        <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter workflows" aria-label="Filter workflows" />
        {!onHide && actions}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-2 scroll-thin">
        {shown.map((w) => (
          <div key={w.id} className={cn('group mb-0.5 flex items-center rounded-md pr-1 text-xs', w.id === currentId ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
            {renaming === w.id ? (
              <input autoFocus defaultValue={w.name} aria-label="Workflow name" onFocus={(e) => e.target.select()}
                onBlur={(e) => rename(w, e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
                className="my-0.5 h-6 min-w-0 flex-1 rounded bg-raised px-1.5 text-xs text-fg outline-none ring-1 ring-accent/60" />
            ) : (
              <button type="button" onClick={() => onOpen(w.id)} onDoubleClick={() => setRenaming(w.id)} title={w.description || w.name}
                aria-current={w.id === currentId ? 'true' : undefined}
                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 text-left">
                <Icon name="Workflow" size={13} className="shrink-0 text-fg-subtle" />
                <span className="truncate">{w.name}</span>
                {w.needsReview && <Icon name="ShieldAlert" size={12} className="shrink-0 text-warn" aria-label="Needs review" />}
              </button>
            )}
            {renaming !== w.id && (
              <div className="hidden items-center group-focus-within:flex group-hover:flex">
                <IconButton label="Rename" icon="Pencil" size={12} onClick={() => setRenaming(w.id)} />
                <IconButton label="Duplicate" icon="Copy" size={12} onClick={() => void onDuplicate(w)} />
                <IconButton label="Export" icon="Download" size={12} onClick={() => void onExport(w)} />
                <IconButton label="Delete" icon="Trash2" size={12} onClick={() => void onDelete(w)} />
              </div>
            )}
          </div>
        ))}
        {loaded && !list.length && <div className="px-2 py-2 text-2xs leading-relaxed text-fg-subtle">No workflows yet. Start from a template below, or press +.</div>}
        <button type="button" onClick={() => setShowTemplates(!showTemplates)} aria-expanded={showTemplates}
          className="mt-2 flex w-full items-center gap-1.5 px-1 py-1 text-2xs font-medium uppercase tracking-wider text-fg-subtle hover:text-fg">
          <Icon name="ChevronRight" size={12} className={cn('transition-transform', showTemplates && 'rotate-90')} />Templates ({TEMPLATES.length})
        </button>
        {showTemplates && TEMPLATES.map((t) => (
          <button key={t.id} type="button" title={t.description} onClick={() => create(fromTemplate(t))}
            className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs text-fg-muted hover:bg-raised hover:text-fg">
            <Icon name="LayoutTemplate" size={13} className="mt-0.5 shrink-0 text-fg-subtle" /><span>{t.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The Workflows pane in the left sidebar: saved workflows and templates, opening the Workflows screen. */
import { useEffect, useState } from 'react';
import { useStore } from '~/state/store';
import { Empty, Icon, IconButton, TextInput } from '~/components/ui';
import { cn } from '~/lib/util';
import { newWorkflow, type Workflow } from '../model';
import { useWorkflows } from '../store';
import { fromTemplate, TEMPLATES } from '../templates';

export function WorkflowsPane() {
  const { list, loaded, load, upsert, requestOpen } = useWorkflows();
  const openEntry = useStore((s) => s.openEntry);
  const [q, setQ] = useState('');
  useEffect(() => { load(); }, [load]);
  const open = (id: string) => { openEntry('workflows'); requestOpen(id); };
  const create = (w: Workflow) => { upsert(w, { version: true, now: true }); open(w.id); };
  const shown = list.filter((w) => !q || w.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="flex items-center gap-1 p-2">
        <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter workflows" aria-label="Filter workflows" />
        <IconButton label="New workflow" icon="Plus" onClick={() => create(newWorkflow())} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-3 scroll-thin">
        {shown.map((w) => (
          <button key={w.id} type="button" onClick={() => open(w.id)} title={w.description || w.name}
            className={cn('flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-fg-muted hover:bg-raised hover:text-fg')}>
            <Icon name="Workflow" size={13} className="shrink-0 text-fg-subtle" />
            <span className="truncate">{w.name}</span>
            <span className="ml-auto font-mono text-[10px] text-fg-subtle">{w.steps.length}</span>
          </button>
        ))}
        {loaded && !list.length && <Empty icon="Workflow" title="No workflows yet" hint="Start from a template below, or press +." />}
        <div className="eyebrow mt-3 px-2 pb-1">Templates</div>
        {TEMPLATES.map((t) => (
          <button key={t.id} type="button" onClick={() => create(fromTemplate(t))} title={t.description}
            className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs text-fg-muted hover:bg-raised hover:text-fg">
            <Icon name="LayoutTemplate" size={13} className="mt-0.5 shrink-0 text-fg-subtle" /><span>{t.name}</span>
          </button>
        ))}
      </div>
    </>
  );
}

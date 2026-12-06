import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Badge, Empty, Icon, IconButton, TextInput } from '~/components/ui';
import { cn, copyText } from '~/lib/util';

interface Item { name: string; version: string; licence: string; url?: string; note?: string; where?: string; text: number }
interface Data { generated: string; groups: { title: string; items: Item[] }[]; texts: string[] }

/** Settings > Open-source licences: every third-party component, its licence and licence text. */
export function Licences({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Item | null>(null);

  useEffect(() => {
    if (!open || data) return;
    fetch(`${import.meta.env.BASE_URL}licenses.json`)
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then(setData)
      .catch(() => setError('The licence list could not be loaded. It is also in THIRD_PARTY_NOTICES.md in the source.'));
  }, [open, data]);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.groups ?? []).map((g) => ({ ...g, items: needle ? g.items.filter((i) => `${i.name} ${i.licence}`.toLowerCase().includes(needle)) : g.items })).filter((g) => g.items.length);
  }, [data, q]);
  const total = data?.groups.reduce((n, g) => n + g.items.length, 0) ?? 0;
  const text = sel && data ? data.texts[sel.text] : '';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[72] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[73] flex h-[min(680px,88vh)] w-[min(960px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line pl-4 pr-2">
            <Dialog.Title className="text-[13px] font-semibold">Open-source licences</Dialog.Title>
            {data && <span className="text-2xs text-fg-subtle">{total} components · updated {data.generated}</span>}
            <div className="ml-auto w-56"><TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name or licence" aria-label="Filter components" /></div>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <div className="border-b border-line bg-canvas px-4 py-2 text-xs text-fg-muted">
            Devvy Studio Community Edition is free software under the GNU Affero General Public License v3. It includes the components below, each under its own licence.
          </div>
          {error ? <Empty icon="FileWarning" title="Not available" hint={error} /> : !data ? <div className="p-6 text-xs text-fg-subtle">Loading…</div> : (
            <div className="flex min-h-0 flex-1">
              <div className="w-[44%] min-w-[280px] overflow-auto border-r border-line scroll-thin">
                {groups.map((g) => (
                  <div key={g.title}>
                    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-raised px-3 py-1.5"><span className="eyebrow">{g.title}</span><span className="font-mono text-2xs text-fg-subtle">{g.items.length}</span></div>
                    {g.items.map((i) => (
                      <button key={`${g.title}:${i.name}@${i.version}`} type="button" onClick={() => setSel(i)}
                        className={cn('flex w-full items-center gap-2 border-b border-line px-3 py-1.5 text-left text-xs hover:bg-raised', sel === i && 'bg-accent/10')}>
                        <span className="min-w-0 flex-1 truncate font-mono text-fg">{i.name}</span>
                        <span className="shrink-0 font-mono text-2xs text-fg-subtle">{i.version}</span>
                        <Badge>{i.licence.length > 18 ? `${i.licence.slice(0, 17)}…` : i.licence}</Badge>
                      </button>
                    ))}
                  </div>
                ))}
                {!groups.length && <Empty icon="SearchX" title="Nothing matches" />}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                {!sel ? <Empty icon="Scale" title="Choose a component" hint="Its licence text appears here." /> : (<>
                  <div className="flex items-start gap-2 border-b border-line px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[13px] font-medium text-fg">{sel.name} <span className="text-fg-subtle">{sel.version}</span></div>
                      <div className="mt-0.5 text-xs text-fg-muted">{sel.licence}{sel.where ? ` · ${sel.where}` : ''}</div>
                      {sel.url && <div className="mt-0.5 truncate font-mono text-2xs text-fg-subtle">{sel.url}</div>}
                      {sel.note && <div className="mt-1 text-xs text-fg-muted">{sel.note}</div>}
                    </div>
                    {text && <IconButton label="Copy licence text" icon="Copy" onClick={() => copyText(text)} />}
                  </div>
                  <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap p-4 font-mono text-2xs leading-[17px] text-fg-muted scroll-thin">
                    {text || 'This component does not ship a separate licence file. Its licence is the one named above; see the link for the full text.'}
                  </pre>
                </>)}
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

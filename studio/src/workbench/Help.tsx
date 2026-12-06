import * as Dialog from '@radix-ui/react-dialog';
import { CATEGORIES, type HelpDoc, type InputSpec, type Mode, type OptionSpec, type Tool } from '~/core/types';
import { Badge, Icon, IconButton, Kbd } from '~/components/ui';
import { cn } from '~/lib/util';

export function describeInput(i: InputSpec): string {
  if (i.kind === 'code') return `${i.label ?? 'Input'}: text${i.language && i.language !== 'plaintext' ? ` (${i.language})` : ''}. Type, paste, drop a file or open one.`;
  return `${i.label ?? 'File'}: ${i.multiple ? 'one or more files' : 'one file'}${i.accept ? ` (${i.accept.replace(/,/g, ', ')})` : ''}. Drop, browse or paste.`;
}
export function describeDefault(o: OptionSpec): string {
  if (o.kind === 'toggle') return o.default ? 'On' : 'Off';
  if (o.kind === 'select') return o.choices.find((c) => c.value === (o.default ?? o.choices[0]?.value))?.label ?? '';
  if (o.default === undefined || o.default === '') return '';
  return `${o.default}${'unit' in o && o.unit ? ` ${o.unit}` : ''}`;
}
export function describeKind(o: OptionSpec): string {
  switch (o.kind) {
    case 'toggle': return 'On or off';
    case 'select': return `One of: ${o.choices.map((c) => c.label).join(', ')}`;
    case 'number': return `Number${o.min !== undefined ? `, from ${o.min}` : ''}${o.max !== undefined ? ` to ${o.max}` : ''}${o.unit ? ` (${o.unit})` : ''}`;
    case 'range': return `Slider from ${o.min} to ${o.max}${o.unit ? ` ${o.unit}` : ''}`;
    case 'color': return 'Colour';
    case 'date': return o.withTime ? 'Date and time' : 'Date';
    default: return 'Text. Accepts {{variables}}.';
  }
}

function Doc({ doc }: { doc?: HelpDoc }) {
  if (!doc) return null;
  return (
    <div className="space-y-3">
      {doc.summary && <p className="text-[13px] leading-5 text-fg">{doc.summary}</p>}
      {!!doc.steps?.length && (
        <ol className="space-y-1.5">
          {doc.steps.map((s, i) => (
            <li key={i} className="flex gap-2.5 text-xs leading-5 text-fg-muted">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-[10px] font-semibold text-accent">{i + 1}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      )}
      {doc.example && (doc.example.input || doc.example.output) && (
        <div className="overflow-hidden rounded-lg border border-line">
          <div className="eyebrow border-b border-line bg-raised px-2.5 py-1">Example</div>
          {doc.example.input && <pre className="overflow-x-auto whitespace-pre-wrap break-words border-b border-line px-2.5 py-2 font-mono text-2xs leading-4 text-fg-muted scroll-thin"><span className="select-none text-fg-subtle">in   </span>{doc.example.input}</pre>}
          {doc.example.output && <pre className="overflow-x-auto whitespace-pre-wrap break-words px-2.5 py-2 font-mono text-2xs leading-4 text-fg scroll-thin"><span className="select-none text-fg-subtle">out  </span>{doc.example.output}</pre>}
          {doc.example.note && <div className="border-t border-line px-2.5 py-1.5 text-2xs text-fg-subtle">{doc.example.note}</div>}
        </div>
      )}
      {!!doc.notes?.length && (
        <ul className="space-y-1">
          {doc.notes.map((n, i) => <li key={i} className="flex gap-2 text-xs leading-5 text-fg-muted"><Icon name="Info" size={12} className="mt-1 shrink-0 text-fg-subtle" /><span>{n}</span></li>)}
        </ul>
      )}
    </div>
  );
}

const H = ({ children }: { children: React.ReactNode }) => <h3 className="eyebrow mb-2 mt-5 first:mt-0">{children}</h3>;

/** The help panel behind every tool's info icon. Built from the tool's own definition, so it cannot drift. */
export function HelpPanel({ tool, mode, open, onOpenChange, onPickMode }: {
  tool: Tool; mode?: Mode; open: boolean; onOpenChange: (v: boolean) => void; onPickMode?: (id: string) => void }) {
  const cat = CATEGORIES.find((c) => c.id === tool.category);
  const modes = tool.modes ?? [];
  const backend = mode ? mode.runsOn === 'backend' : !!tool.needsBackend;
  const live = mode ? (mode.live ?? mode.runsOn !== 'backend') : false;
  const optional = !backend && !!(mode?.usesBackendWhenAvailable || tool.usesBackendWhenAvailable);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/30 animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-[61] flex w-[min(440px,94vw)] flex-col border-l border-line-strong bg-panel shadow-pop animate-in slide-in-from-right duration-200">
          <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line pl-4 pr-2">
            <Icon name="Info" size={15} className="text-accent" />
            <div className="min-w-0 flex-1">
              <div className="eyebrow leading-3">{cat?.name} · Help</div>
              <Dialog.Title className="truncate text-[13px] font-semibold leading-4">{tool.name}{mode && modes.length > 1 ? ` · ${mode.name}` : ''}</Dialog.Title>
            </div>
            <Dialog.Close asChild><IconButton label="Close help" keys="Esc" icon="X" /></Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-4 scroll-thin">
            <p className="text-[13px] leading-5 text-fg-muted">{tool.description}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Badge tone={backend || optional ? 'info' : 'accent'}>{backend ? 'Runs on the backend' : optional ? 'Device, or backend when running' : 'Runs on this device'}</Badge>
              {tool.tier === 'premium' && <Badge tone="warn">Pro</Badge>}
              {mode && <Badge>{live ? 'Updates as you type' : 'Press Run'}</Badge>}
            </div>
            {tool.help && <div className="mt-4"><Doc doc={tool.help} /></div>}

            {mode && (<>
              <H>{modes.length > 1 ? mode.name : 'What it does'}</H>
              {mode.description && !mode.help?.summary && <p className="mb-3 text-[13px] leading-5 text-fg">{mode.description}</p>}
              <Doc doc={mode.help} />

              {!!mode.inputs?.length && (<><H>What you give it</H>
                <ul className="space-y-1">{mode.inputs.map((i) => <li key={i.id} className="text-xs leading-5 text-fg-muted">{describeInput(i)}{i.kind === 'file' && i.hint ? ` ${i.hint}` : ''}</li>)}</ul></>)}

              {!!mode.options?.length && (<><H>Options</H>
                <div className="overflow-hidden rounded-lg border border-line">
                  {mode.options.map((o, i) => (
                    <div key={o.id} className={cn('px-2.5 py-2', i > 0 && 'border-t border-line')}>
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-xs font-medium text-fg">{o.label}</span>
                        {describeDefault(o) && <span className="shrink-0 font-mono text-2xs text-fg-subtle">default {describeDefault(o)}</span>}
                      </div>
                      <div className="mt-0.5 text-2xs leading-4 text-fg-subtle">{o.help ? `${o.help} ` : ''}{describeKind(o)}{o.showIf ? ' Shown only when it applies.' : ''}</div>
                    </div>
                  ))}
                </div></>)}
            </>)}

            {modes.length > 1 && (<><H>All {modes.length} tools on this screen</H>
              <div className="overflow-hidden rounded-lg border border-line">
                {modes.map((m, i) => (
                  <button key={m.id} type="button" onClick={() => onPickMode?.(m.id)}
                    className={cn('block w-full px-2.5 py-1.5 text-left hover:bg-raised', i > 0 && 'border-t border-line', m.id === mode?.id && 'bg-accent/10')}>
                    <div className="text-xs font-medium text-fg">{m.name}</div>
                    {(m.help?.summary || m.description) && <div className="line-clamp-2 text-2xs leading-4 text-fg-subtle">{m.help?.summary ?? m.description}</div>}
                  </button>
                ))}
              </div></>)}

            {!!tool.aliases?.length && (<><H>Also found by searching for</H>
              <div className="flex flex-wrap gap-1.5">{tool.aliases.map((a) => <span key={a.id} className="rounded-md border border-line bg-raised px-2 py-0.5 text-2xs text-fg-muted">{a.name}</span>)}</div></>)}

            <H>Good to know</H>
            <ul className="space-y-1.5 text-xs leading-5 text-fg-muted">
              {backend
                ? <li>This tool sends its input to your Devvy backend to do the work. Nothing goes anywhere else.</li>
                : optional
                  ? <li>This tool works on this device. When your Devvy backend is running it sends the input there for a better result. Nothing goes anywhere else.</li>
                  : <li>Everything happens on this device. Nothing is uploaded.</li>}
              <li>Write <code className="font-mono text-fg">{'{{name}}'}</code> in any text input or text option to insert a variable from the active environment.</li>
              <li className="flex flex-wrap items-center gap-1.5">Shortcuts: <Kbd>⌘</Kbd><Kbd>↵</Kbd> run · <Kbd>⌘</Kbd><Kbd>⇧</Kbd><Kbd>F</Kbd> fullscreen · <Kbd>⌘</Kbd><Kbd>K</Kbd> search · <Kbd>F1</Kbd> this help</li>
              <li>Every output has Copy and Download in its header. The star adds this tool to your favourites.</li>
            </ul>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

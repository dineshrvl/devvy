import * as React from 'react';
import * as TooltipP from '@radix-ui/react-tooltip';
import * as SwitchP from '@radix-ui/react-switch';
import * as SelectP from '@radix-ui/react-select';
import { icons, Check, ChevronDown, type LucideProps } from 'lucide-react';
import { cn } from '~/lib/util';
import { editionIcon } from '~/platform/iconSet';

const ICONS = icons as Record<string, React.ComponentType<LucideProps>>;
const ICON_ALIAS: Record<string, string> = { History: 'RotateCcwClock', Fingerprint: 'FingerprintPattern', TerminalSquare: 'SquareTerminal', Code2: 'CodeXml' };
/** Look an icon up by name, tolerating names from older lucide releases. */
export function resolveIcon(name?: string): React.ComponentType<LucideProps> {
  // A company edition with its own icon set (edition.json "icons") draws from it first; lucide otherwise.
  const own = editionIcon(name ?? 'Box');
  if (own) return own;
  if (!name) return ICONS.Box;
  return ICONS[name] ?? ICONS[ICON_ALIAS[name] ?? ''] ?? ICONS[name.replace('Alert', 'ExclamationPoint')] ?? ICONS[name.replace(/2$/, '')] ?? ICONS.Box;
}
export function Icon({ name, ...p }: { name?: string } & LucideProps) {
  const C = resolveIcon(name);
  return <C {...p} />;
}

type BtnVariant = 'primary' | 'soft' | 'ghost' | 'outline' | 'danger';
const btnVariants: Record<BtnVariant, string> = {
  primary: 'bg-accent text-accent-fg hover:brightness-110 font-medium shadow-sm',
  soft: 'bg-raised text-fg hover:bg-hover border border-line',
  outline: 'border border-line-strong text-fg hover:bg-hover',
  ghost: 'text-fg-muted hover:text-fg hover:bg-hover',
  danger: 'text-danger hover:bg-danger/10',
};
export const Button = React.forwardRef<HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' }>(
  ({ className, variant = 'soft', size = 'sm', ...p }, ref) => (
    <button ref={ref} type="button" data-ui="button"
      className={cn('inline-flex items-center justify-center gap-1.5 rounded-md whitespace-nowrap transition-colors select-none',
        'disabled:opacity-40 disabled:pointer-events-none',
        size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-[13px]', btnVariants[variant], className)}
      {...p} />
  ));
Button.displayName = 'Button';

export function Tip({ label, children, side = 'bottom', keys }: { label: React.ReactNode; children: React.ReactElement; side?: 'top' | 'bottom' | 'left' | 'right'; keys?: string }) {
  return (
    <TooltipP.Root>
      <TooltipP.Trigger asChild>{children}</TooltipP.Trigger>
      <TooltipP.Portal>
        <TooltipP.Content side={side} sideOffset={6}
          className="z-[100] flex items-center gap-2 rounded-md bg-fg px-2 py-1 text-2xs font-medium text-canvas shadow-lg animate-in fade-in-0 zoom-in-95">
          {label}{keys && <span className="opacity-60 font-mono">{keys}</span>}
        </TooltipP.Content>
      </TooltipP.Portal>
    </TooltipP.Root>
  );
}

export const IconButton = React.forwardRef<HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: string; keys?: string; active?: boolean; side?: 'top' | 'bottom' | 'left' | 'right'; size?: number }>(
  ({ label, icon, keys, active, side, size = 15, className, ...p }, ref) => (
    <Tip label={label} keys={keys} side={side}>
      <button ref={ref} type="button" data-ui="icon-button" aria-label={label}
        className={cn('inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors',
          'text-fg-muted hover:text-fg hover:bg-hover disabled:opacity-40 disabled:pointer-events-none',
          active && 'text-accent bg-accent/10 hover:text-accent', className)}
        {...p}>
        <Icon name={icon} size={size} strokeWidth={1.75} />
      </button>
    </Tip>
  ));
IconButton.displayName = 'IconButton';

/**
 * A row of mutually exclusive buttons. `as="radio"` (a choice of value, as in option fields) is a radiogroup;
 * the default is a tablist (switching between views). Either way one button is in the Tab order and the arrow
 * keys, Home and End move between them. Give `id` to label the group with <label htmlFor={id}>: the label names
 * the group, and clicking it focuses the chosen button. Or give `aria-label`.
 */
export function Segmented<T extends string>({ value, onChange, items, className, id, as = 'tabs', 'aria-label': ariaLabel }: {
  value: T; onChange: (v: T) => void; items: { value: T; label: string }[]; className?: string; id?: string;
  as?: 'tabs' | 'radio'; 'aria-label'?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [labelledBy, setLabelledBy] = React.useState<string | undefined>();
  const radio = as === 'radio';
  const current = items.findIndex((it) => it.value === value);
  const focusable = current >= 0 ? current : 0;

  // <label htmlFor> does not label a div: find the label, name the group by it and let a click on it focus the choice.
  React.useEffect(() => {
    if (!id || typeof document === 'undefined') return;
    const label = [...document.querySelectorAll('label')].find((l) => l.htmlFor === id);
    if (!label) return;
    if (!label.id) label.id = `${id}-label`;
    setLabelledBy(label.id);
    const onClick = (e: MouseEvent) => {
      e.preventDefault();
      ref.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
    };
    label.addEventListener('click', onClick);
    return () => label.removeEventListener('click', onClick);
  }, [id]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : step ? (focusable + step + items.length) % items.length : -1;
    if (to < 0 || !items.length) return;
    e.preventDefault();
    onChange(items[to].value);
    (ref.current?.querySelectorAll<HTMLButtonElement>('button')[to])?.focus();
  };

  return (
    <div ref={ref} id={id} role={radio ? 'radiogroup' : 'tablist'} aria-label={labelledBy ? undefined : ariaLabel} aria-labelledby={labelledBy}
      onKeyDown={onKeyDown} data-ui="segmented" className={cn('inline-flex rounded-md bg-raised p-0.5 border border-line', className)}>
      {items.map((it, i) => (
        <button key={it.value} role={radio ? 'radio' : 'tab'} type="button" tabIndex={i === focusable ? 0 : -1}
          {...(radio ? { 'aria-checked': value === it.value } : { 'aria-selected': value === it.value })} onClick={() => onChange(it.value)}
          className={cn('h-6 px-2.5 rounded-[5px] text-xs whitespace-nowrap transition-colors',
            value === it.value ? 'bg-panel text-fg shadow-sm font-medium ring-1 ring-line-strong' : 'text-fg-muted hover:text-fg')}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Tabs that become a dropdown when their row has no room for all of them (a narrow editor tab), so no tab is ever
 * out of reach off the edge. Takes the free width of the row it sits in: give it `min-w-0 flex-1` there.
 */
export function FitTabs<T extends string>({ value, onChange, items, className, tabsClassName, 'aria-label': ariaLabel }: {
  value: T; onChange: (v: T) => void; items: { value: T; label: string }[]; className?: string; tabsClassName?: string; 'aria-label'?: string }) {
  const box = React.useRef<HTMLDivElement>(null);
  const [need, setNeed] = React.useState(0);
  const [room, setRoom] = React.useState(Infinity);
  const labels = items.map((it) => it.label).join('\u0000');
  const tabs = !need || room >= need;
  // Measure the tabs' own width whenever they are shown (and again when their labels change).
  React.useLayoutEffect(() => { setNeed(0); }, [labels]);
  React.useLayoutEffect(() => {
    const seg = box.current?.firstElementChild as HTMLElement | null;
    if (tabs && seg && seg.getAttribute('role') === 'tablist') setNeed(seg.offsetWidth);
  }, [tabs, labels]);
  React.useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className={cn('flex min-w-0 items-center', tabs && 'overflow-hidden', className)}>
      {tabs
        ? <Segmented value={value} onChange={onChange} items={items} aria-label={ariaLabel} className={cn('shrink-0', tabsClassName)} />
        : <Select value={value} onChange={(v) => onChange(v as T)} choices={items} className="w-auto max-w-[240px]" />}
    </div>
  );
}

export function Switch({ checked, onChange, id }: { checked: boolean; onChange: (v: boolean) => void; id?: string }) {
  return (
    <SwitchP.Root id={id} checked={checked} onCheckedChange={onChange}
      className="relative h-[18px] w-8 shrink-0 rounded-full bg-line-strong transition-colors data-[state=checked]:bg-accent">
      <SwitchP.Thumb className="block h-3.5 w-3.5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[16px]" />
    </SwitchP.Root>
  );
}

/** Radix reads an empty value as "nothing chosen" and shows a blank box, so a choice with the value '' goes by this name inside. */
const EMPTY_CHOICE = '\u0000empty';
export function Select({ value, onChange, choices, className, id, 'aria-label': ariaLabel }: {
  value: string; onChange: (v: string) => void; choices: { value: string; label: string }[]; className?: string; id?: string; 'aria-label'?: string }) {
  const hasEmpty = choices.some((c) => c.value === '');
  return (
    <SelectP.Root value={value === '' && hasEmpty ? EMPTY_CHOICE : value} onValueChange={(v) => onChange(v === EMPTY_CHOICE ? '' : v)}>
      <SelectP.Trigger id={id} aria-label={ariaLabel} data-ui="select"
        className={cn('flex h-7 w-full items-center justify-between gap-2 rounded-md border border-line bg-raised px-2 text-xs text-fg',
          'hover:border-line-strong data-[state=open]:border-accent/60', className)}>
        <span className="min-w-0 truncate"><SelectP.Value /></span>
        <SelectP.Icon><ChevronDown size={13} className="text-fg-subtle" /></SelectP.Icon>
      </SelectP.Trigger>
      <SelectP.Portal>
        <SelectP.Content position="popper" sideOffset={4}
          className="z-[90] max-h-[320px] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg bg-raised shadow-pop animate-in fade-in-0 zoom-in-95">
          <SelectP.Viewport className="p-1">
            {choices.map((c) => (
              <SelectP.Item key={c.value} value={c.value === '' ? EMPTY_CHOICE : c.value} data-ui="select-item"
                className="relative flex h-7 cursor-default select-none items-center rounded-md pl-7 pr-3 text-xs text-fg outline-none data-[highlighted]:bg-hover">
                <SelectP.ItemIndicator className="absolute left-2"><Check size={13} className="text-accent" /></SelectP.ItemIndicator>
                <SelectP.ItemText>{c.label}</SelectP.ItemText>
              </SelectP.Item>
            ))}
          </SelectP.Viewport>
        </SelectP.Content>
      </SelectP.Portal>
    </SelectP.Root>
  );
}

export const inputCls =
  'h-7 w-full rounded-md border border-line bg-raised px-2 text-xs text-fg placeholder:text-fg-subtle hover:border-line-strong focus:border-accent/60 focus:outline-none transition-colors';

export const TextInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...p }, ref) => <input ref={ref} data-ui="input" className={cn(inputCls, className)} spellCheck={false} {...p} />);
TextInput.displayName = 'TextInput';

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border border-line-strong bg-raised px-1 font-mono text-[10px] text-fg-muted">{children}</kbd>;
}

export function Badge({ children, tone = 'muted' }: { children: React.ReactNode; tone?: 'muted' | 'accent' | 'warn' | 'info' }) {
  const tones = { muted: 'bg-raised text-fg-muted border-line', accent: 'bg-accent/10 text-accent border-accent/20', warn: 'bg-warn/10 text-warn border-warn/25', info: 'bg-info/10 text-info border-info/25' };
  return <span className={cn('inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded border px-1.5 text-[10px] font-medium uppercase tracking-wide', tones[tone])}>{children}</span>;
}

export function Empty({ icon, title, hint, children }: { icon: string; title: string; hint?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-[140px] flex-col items-center justify-center gap-2 p-6 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-raised text-fg-subtle"><Icon name={icon} size={18} strokeWidth={1.5} /></div>
      <div className="text-[13px] font-medium text-fg-muted">{title}</div>
      {hint && <div className="max-w-xs text-xs text-fg-subtle">{hint}</div>}
      {children}
    </div>
  );
}

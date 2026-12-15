import type { ReactNode } from 'react';

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mx-auto w-full max-w-site px-5 sm:px-8', className)}>{children}</div>;
}

/** A page's heading: eyebrow, title (the page's h1 unless `as` says otherwise) and an optional lead. */
export function SectionHead({ eyebrow, title, children, center, as: H = 'h1', className }: { eyebrow: string; title: ReactNode; children?: ReactNode; center?: boolean; as?: 'h1' | 'h2'; className?: string }) {
  return (
    <div className={cn('max-w-2xl', center && 'mx-auto text-center', className)}>
      <div className="eyebrow font-mono">{'// '}{eyebrow.toLowerCase()}</div>
      <H className="mt-2 text-[28px] font-semibold leading-tight tracking-tight text-fg sm:text-[34px]">{title}</H>
      {children && <p className="mt-3 text-[15px] leading-6 text-fg-muted">{children}</p>}
    </div>
  );
}

/** The main block of a short page (a form, the FAQ): container and the shared vertical rhythm. */
export function PageSection({ children, className, inner }: { children: ReactNode; className?: string; inner?: string }) {
  return (
    <section className={cn('relative', className)}>
      <Container className={cn('py-12 sm:py-16', inner)}>{children}</Container>
    </section>
  );
}

/** One section of a longer, scrolling page (home, features, contribute): a rule above it and generous spacing. */
export function Band({ id, children, className, inner, ruled = true }: { id?: string; children: ReactNode; className?: string; inner?: string; ruled?: boolean }) {
  return (
    <section id={id} className={cn('relative', ruled && 'border-t border-line', className)}>
      <Container className={cn('py-14 sm:py-20', inner)}>{children}</Container>
    </section>
  );
}

/** A frame for the mockups in the app's own style: an editor tab strip on top, like Devvy and VS Code. */
export function Window({ title, children, className, bar, interactive }: { title: string; children: ReactNode; className?: string; bar?: ReactNode; interactive?: boolean }) {
  const label = interactive ? { role: 'group', 'aria-label': `Example: ${title}` } : { role: 'img', 'aria-label': `Illustration: ${title}` };
  return (
    <div className={cn('overflow-hidden rounded-xl border border-line-strong bg-panel shadow-window', className)} {...label}>
      <div className="flex h-9 items-stretch border-b border-line bg-canvas">
        <div className="relative flex min-w-0 max-w-[70%] items-center gap-2 border-r border-line bg-panel pl-3 pr-3 text-xs text-fg">
          <span className="absolute inset-x-0 top-0 h-[2px] bg-accent" />
          <span className="h-2 w-2 shrink-0 rounded-sm bg-accent/80" aria-hidden />
          <span className="truncate">{title}</span>
        </div>
        <div className="ml-auto flex items-center pr-2">{bar}</div>
      </div>
      {children}
    </div>
  );
}

export function Steps({ steps, className }: { steps: string[]; className?: string }) {
  return (
    <ol className={className ?? 'mt-6 space-y-3'}>
      {steps.map((s, i) => (
        <li key={i} className="flex gap-3 text-sm leading-6 text-fg-muted">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-2xs font-semibold text-accent">{i + 1}</span>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  );
}

/** Small brand-neutral glyph for GitHub (lucide no longer ships brand icons). */
export function GithubMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

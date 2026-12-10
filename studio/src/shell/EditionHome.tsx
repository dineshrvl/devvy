/**
 * A company edition's start screen and its one-time licence question (platform/edition.ts). Built
 * from edition.json's `home`: title, subtitle and the sections in its order. The public app keeps
 * shell/Home.tsx.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { toast } from 'sonner';
import { allEntries, findEntry, isListed, listedTools, screenAliases, type Entry } from '~/core/registry';
import type { Tool } from '~/core/types';
import { useStore, type UserToolKind } from '~/state/store';
import { Button, Icon, Kbd, TextInput } from '~/components/ui';
import { cn } from '~/lib/util';
import { can, featureInfo, planOf, useLicence } from '~/platform/license';
import { openExternal } from '~/platform/host';
import { edition, groupList, licensingOff, logoAsByline, productName, shows, supportLink, type HomeSection } from '~/platform/edition';
import { KIND_INFO } from '~/usertools/convert';
import { hasFunctions, resolveFunctions } from '~/platform/editionFunctions';
import { Byline, Logo } from './Shell';
import { importToolFile, startNewTool } from './MyTools';

const DEFAULT_SECTIONS: HomeSection[] = ['licence', 'addTool', 'pinned', 'recent', 'groups', 'links'];
const toolCount = (t: Tool) => Math.max(1, (t.modes?.length ?? 0) + screenAliases(t).length);

export function EditionHome() {
  const ed = edition()!;
  const { config } = ed;
  const s = useStore();
  const tools = useMemo(() => listedTools(), [s.userTools, s.access]); // eslint-disable-line react-hooks/exhaustive-deps
  const sections = (config.home?.sections ?? DEFAULT_SECTIONS).filter((x) => (x !== 'addTool' || shows('toolBuilder')) && (x !== 'licence' || !licensingOff()));
  const count = allEntries().filter((e) => isListed(e.tool)).length;
  return (
    <div className="h-full overflow-auto bg-panel scroll-thin" data-testid="edition-home">
      <div className="mx-auto max-w-[1040px] px-8 py-9">
        <div className="flex items-center gap-4">
          {!logoAsByline() && <Logo size={44} />}
          <div className="min-w-0 flex-1">
            <h1 className="flex items-baseline gap-2 text-xl font-semibold tracking-tight">{config.home?.title ?? productName()}
              {logoAsByline() ? <Byline size={16} className="self-center text-xs font-normal" /> : config.tagline && <span className="text-xs font-normal text-fg-subtle">{config.tagline}</span>}</h1>
            {logoAsByline() && config.tagline && <p className="text-xs text-fg-subtle">{config.tagline}</p>}
            <p className="text-xs text-fg-muted">{config.home?.subtitle ?? (hasFunctions() ? `${count.toLocaleString()} tools, in ${config.functions!.length} functions.` : `${count.toLocaleString()} tools, in ${groupList().length} groups.`)}</p>
          </div>
        </div>
        <button type="button" onClick={() => s.set({ paletteOpen: true })}
          className="mt-6 flex h-12 w-full items-center gap-3 rounded-lg border border-line-strong bg-raised px-4 text-sm text-fg-subtle transition-colors hover:border-accent/60 hover:text-fg-muted">
          <Icon name="Search" size={16} /><span className="flex-1 text-left">Find a tool</span><Kbd>⌘</Kbd><Kbd>K</Kbd>
        </button>
        {sections.map((x) => {
          if (x === 'licence') return <LicenceCard key={x} />;
          if (x === 'addTool') return <AddTool key={x} />;
          if (x === 'pinned') return <Pinned key={x} slugs={config.pinnedTools ?? []} />;
          if (x === 'recent') return <Recent key={x} />;
          if (x === 'groups') return hasFunctions() ? <Functions key={x} tools={tools} /> : <Groups key={x} tools={tools} />;
          if (x === 'links') return <Links key={x} />;
          return null;
        })}
      </div>
    </div>
  );
}

function Heading({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return <div className="mb-2.5 mt-8 flex items-baseline gap-2"><h2 className="eyebrow">{children}</h2>{right && <span className="ml-auto text-2xs text-fg-subtle">{right}</span>}</div>;
}

/** The company licence, until it is active: the features it turns on and a key field. */
function LicenceCard() {
  const status = useLicence((x) => x.status);
  if (planOf(status) === 'enterprise') return null;
  return (
    <section className="mt-6 rounded-lg border border-accent/40 bg-accent/[0.06] p-4" aria-labelledby="edition-licence">
      <h2 id="edition-licence" className="flex items-center gap-2 text-[13px] font-semibold text-fg"><Icon name="KeyRound" size={15} className="text-accent" />Activate the company licence</h2>
      <p className="mt-1 text-xs text-fg-muted">Enter it once on this device to turn on everything below. Every tool works without it.</p>
      <IncludedFeatures className="mt-3" />
      <LicenceForm className="mt-3" />
    </section>
  );
}

function IncludedFeatures({ className }: { className?: string }) {
  const status = useLicence((x) => x.status);
  const feats = (edition()?.config.features ?? []).filter((f) => (f !== 'mcp' || shows('mcp')) && (!/^(ai-|workflow-ai)/.test(f) || shows('ai')) && (f !== 'tool-builder' || shows('toolBuilder')));
  if (!feats.length) return null;
  return (
    <ul className={cn('grid gap-1.5 sm:grid-cols-2', className)}>
      {feats.map((f) => {
        const info = featureInfo(status, f);
        const on = can(status, f);
        return (
          <li key={f} className="flex items-start gap-2 text-xs text-fg-muted" title={info?.detail}>
            <Icon name={on ? 'CircleCheck' : 'Circle'} size={13} className={cn('mt-0.5 shrink-0', on ? 'text-ok' : 'text-fg-subtle')} />
            <span>{info?.name ?? f}</span>
          </li>
        );
      })}
    </ul>
  );
}

function LicenceForm({ className, onDone }: { className?: string; onDone?: () => void }) {
  const { activate, busy } = useLicence();
  const backendUp = useStore((x) => x.backendUp);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const submit = async () => {
    setError('');
    try { await activate(key.trim()); toast.success('Licence activated on this device'); onDone?.(); } catch (e) { setError((e as Error).message); }
  };
  return (
    <form className={className} onSubmit={(e) => { e.preventDefault(); if (key.trim()) void submit(); }}>
      <div className="flex gap-2">
        <TextInput value={key} onChange={(e) => setKey(e.target.value.toUpperCase())} placeholder="Company licence key" aria-label="Company licence key" className="font-mono tracking-wide" autoComplete="off" />
        <Button variant="primary" type="submit" disabled={busy || !key.trim() || backendUp === false}>{busy ? 'Activating' : 'Activate'}</Button>
      </div>
      {backendUp === false && <p className="mt-1.5 text-2xs text-warn">The licence is checked by the app's engine, which is not running here. Activate it in the desktop app or VS Code.</p>}
      {error && <p className="mt-1.5 text-2xs text-danger" role="alert">{error}</p>}
    </form>
  );
}

/** "Add a tool": the Tool Builder, from a script, an HTTP service or a web app, or a shared file. */
function AddTool() {
  const file = useRef<HTMLInputElement>(null);
  const kinds: Exclude<UserToolKind, 'package'>[] = ['script', 'http', 'webapp'];
  const from: Record<typeof kinds[number], string> = { script: 'From a script', http: 'From an HTTP service', webapp: 'From a web app' };
  return (
    <section aria-labelledby="edition-add-tool">
      <Heading right="Test it as you build it; export it to share or to ship it to everyone">
        <span id="edition-add-tool">Add a tool</span>
      </Heading>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {kinds.map((k) => (
          <button key={k} type="button" onClick={() => startNewTool(k)}
            className="group rounded-lg border border-line bg-raised/50 p-3 text-left transition-colors hover:border-accent/60 hover:bg-raised">
            <span className="flex items-center gap-2 text-[13px] font-medium text-fg"><span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/15 text-accent"><Icon name={KIND_INFO[k].icon} size={14} /></span>{from[k]}</span>
            <span className="mt-1.5 block text-2xs leading-4 text-fg-subtle">{KIND_INFO[k].blurb}</span>
          </button>
        ))}
        <button type="button" onClick={() => startNewTool()}
          className="group rounded-lg border border-line bg-raised/50 p-3 text-left transition-colors hover:border-accent/60 hover:bg-raised">
          <span className="flex items-center gap-2 text-[13px] font-medium text-fg"><span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/15 text-accent"><Icon name="FolderOpen" size={14} /></span>From a folder or repo</span>
          <span className="mt-1.5 block text-2xs leading-4 text-fg-subtle">A tool in any stack (Python, Java, Node, Go or a command) with its devvy-tool.json.</span>
        </button>
        <button type="button" onClick={() => file.current?.click()}
          className="rounded-lg border border-dashed border-line-strong p-3 text-left transition-colors hover:border-accent/60 hover:bg-raised">
          <span className="flex items-center gap-2 text-[13px] font-medium text-fg"><span className="flex h-7 w-7 items-center justify-center rounded-md bg-raised text-fg-muted"><Icon name="FileJson" size={14} /></span>Import a tool file</span>
          <span className="mt-1.5 block text-2xs leading-4 text-fg-subtle">A devvy-tool .json a teammate shared. It opens for review before it runs.</span>
        </button>
        <input ref={file} type="file" accept=".json,application/json" hidden aria-label="Tool file to import" onChange={(e) => { void importToolFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
    </section>
  );
}

function Tile({ e }: { e: Entry }) {
  const open = useStore((x) => x.openEntry);
  return (
    <button type="button" onClick={() => open(e.slug)} title={e.tool.description}
      className="flex h-10 w-full items-center gap-2.5 rounded-lg border border-line bg-raised/40 px-2.5 text-left text-xs text-fg-muted transition-colors hover:border-line-strong hover:bg-raised hover:text-fg">
      <Icon name={e.tool.icon} size={14} className="shrink-0 text-accent" /><span className="truncate">{e.name}</span>
      {e.slug !== e.tool.id && <span className="ml-auto truncate text-2xs text-fg-subtle">{e.tool.name}</span>}
    </button>
  );
}

function Pinned({ slugs }: { slugs: string[] }) {
  useStore((x) => x.access);
  const list = slugs.map((x) => findEntry(x)).filter((e): e is Entry => !!e && isListed(e.tool));
  if (!list.length) return null;
  return (<><Heading>Pinned</Heading><div className="grid gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(190px,1fr))]">{list.map((e) => <Tile key={e.slug} e={e} />)}</div></>);
}

function Recent() {
  const s = useStore();
  const list = [...new Set([...s.favorites, ...s.recents])].map((x) => findEntry(x)).filter((e): e is Entry => !!e && isListed(e.tool)).slice(0, 8);
  if (!list.length) return null;
  return (<><Heading>Favourites and recent</Heading><div className="grid gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(190px,1fr))]">{list.map((e) => <Tile key={e.slug} e={e} />)}</div></>);
}

function Groups({ tools }: { tools: Tool[] }) {
  const s = useStore();
  const groups = groupList().map((g) => ({
    ...g,
    cats: g.categories.map((c) => { const list = tools.filter((t) => t.category === c.id); return { c, n: list.reduce((k, t) => k + toolCount(t), 0) }; }).filter((x) => x.n),
  })).filter((g) => g.cats.length);
  const openCats = (ids: string[]) => s.set({ pane: 'tools', sidebarOpen: true, expanded: [...new Set([...s.expanded, ...ids])] });
  return (<>
    <Heading>Browse</Heading>
    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
      {groups.map((g) => (
        <section key={g.id} className="rounded-lg border border-line bg-raised/30 p-3.5">
          <button type="button" onClick={() => openCats(g.cats.map((x) => x.c.id))} className="flex w-full items-center gap-2 text-left">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-accent/15 text-accent"><Icon name={g.icon ?? 'Folder'} size={16} /></span>
            <span className="text-sm font-semibold text-fg">{g.name}</span>
            <span className="ml-auto font-mono text-2xs text-fg-subtle">{g.cats.reduce((k, x) => k + x.n, 0)}</span>
          </button>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {g.cats.map(({ c, n }) => (
              <button key={c.id} type="button" onClick={() => openCats([c.id])}
                className="flex h-7 items-center gap-1.5 rounded-md border border-line bg-panel px-2 text-2xs text-fg-muted hover:border-line-strong hover:text-fg">
                <Icon name={c.icon} size={12} className="text-fg-subtle" />{c.name}<span className="font-mono text-[10px] text-fg-subtle">{n}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  </>);
}

/**
 * "Browse" in an edition with business functions: a tile per function with its categories. The
 * function opens in the tools list (remembered there); a category opens that function with the
 * category expanded.
 */
function Functions({ tools }: { tools: Tool[] }) {
  const fns = useMemo(() => resolveFunctions(tools), [tools]);
  const show = (fn: string, cats: string[]) => {
    const { expanded, set } = useStore.getState();
    set({ editionFunction: fn, pane: 'tools', sidebarOpen: true, expanded: [...new Set([...expanded, ...cats.map((c) => `fn:${fn}/${c}`)])] });
  };
  return (<>
    <Heading>Browse by function</Heading>
    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3" data-testid="edition-functions">
      {fns.map((f) => {
        const n = [...new Set(f.categories.flatMap((c) => c.tools))].reduce((k, t) => k + toolCount(t), 0);
        return (
          <section key={f.id} className="rounded-lg border border-line bg-raised/30 p-3.5" aria-label={f.name}>
            <button type="button" onClick={() => show(f.id, f.categories.slice(0, 1).map((c) => c.id))} className="flex w-full items-center gap-2 text-left">
              <span className="flex h-8 w-8 items-center justify-center rounded-md bg-accent/15 text-accent"><Icon name={f.icon} size={16} /></span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-fg">{f.name}</span>
                {f.description && <span className="block truncate text-2xs text-fg-subtle">{f.description}</span>}
              </span>
              <span className="ml-auto font-mono text-2xs text-fg-subtle">{n}</span>
            </button>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {f.categories.map((c) => (
                <button key={c.id} type="button" onClick={() => show(f.id, [c.id])}
                  className="flex h-7 items-center gap-1.5 rounded-md border border-line bg-panel px-2 text-2xs text-fg-muted hover:border-line-strong hover:text-fg">
                  <Icon name={c.icon} size={12} className="text-fg-subtle" />{c.name}<span className="font-mono text-[10px] text-fg-subtle">{c.tools.reduce((k, t) => k + toolCount(t), 0)}</span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  </>);
}

function Links() {
  const ed = edition()!;
  const links = [...(ed.config.home?.links ?? [])];
  const support = supportLink();
  if (support && !links.some((l) => l.url === support)) links.push({ label: 'Help and requests', url: support });
  if (!links.length) return null;
  return (
    <div className="mt-8 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-line pt-4 text-2xs">
      {links.map((l) => <button key={l.url} type="button" onClick={() => void openExternal(l.url)} className="flex items-center gap-1 text-fg-muted hover:text-accent"><Icon name="ArrowUpRight" size={12} />{l.label}</button>)}
    </div>
  );
}

/** Ask for the company licence once, when the engine says it is not active. */
export function EditionOnboarding() {
  const ed = edition();
  const status = useLicence((x) => x.status);
  const off = licensingOff();
  const key = ed ? `devvy.edition.${ed.config.id}.licenceAsked` : '';
  const [asked, setAsked] = useState(() => { try { return !!localStorage.getItem(key); } catch { return true; } });
  const open = !!ed && !off && !!status && planOf(status) !== 'enterprise' && !asked;
  const done = () => { try { localStorage.setItem(key, '1'); } catch { /* storage blocked */ } setAsked(true); };
  useEffect(() => { if (status && planOf(status) === 'enterprise' && !asked) done(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ed) return null;
  return (
    <Dialog.Root open={open} onOpenChange={(v) => { if (!v) done(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[81] w-[min(480px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl border border-line bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="flex items-center gap-3 border-b border-line px-5 py-4">
            {!logoAsByline() && <Logo size={36} />}
            <div className="min-w-0">
              <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold text-fg">Welcome to {ed.config.name}{logoAsByline() && <Byline className="text-2xs font-normal" />}</Dialog.Title>
              {ed.config.tagline && <div className="text-2xs text-fg-subtle">{ed.config.tagline}</div>}
            </div>
          </div>
          <div className="space-y-3 px-5 py-4">
            <Dialog.Description className="text-xs leading-5 text-fg-muted">Enter the company licence key once on this device. It turns on:</Dialog.Description>
            <IncludedFeatures />
            <LicenceForm onDone={done} />
          </div>
          <div className="flex items-center border-t border-line bg-raised/40 px-5 py-3">
            {supportLink() && <button type="button" onClick={() => void openExternal(supportLink()!)} className="text-xs text-fg-subtle hover:text-fg">I don't have a key</button>}
            <Dialog.Close asChild><button type="button" className="ml-auto text-xs text-fg-subtle hover:text-fg">Later (Settings has it)</button></Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

# Writing tools for Devvy Studio v2

A **screen** is one file that default-exports `defineTool({...})`. A screen has
one or more **modes**. Search indexes every mode, so a user who types
"camel case" lands on the Case Converter screen with that mode selected.
Consolidate related tools into one screen with several modes; never make one
screen per trivial variation.

- Location: `src/tools/<category>/<screen>.ts` (or `.tsx` for a custom view).
- Files or folders starting with `_` are helpers, not screens.
- Tests: `src/tools/<category>/<screen>.test.ts` (Vitest, jsdom).
- Types: `src/core/types.ts`. Read it first. Imports use the `~/` alias.
- Shared helpers: `src/tools/_shared/files.ts` (`oneFile`, `manyFiles`, `text`,
  `rename`, `num`, `fmt`, `fixed`) and `src/tools/_shared/image.ts`
  (`loadBitmap`, `makeCanvas`, `fileToCanvas`, `canvasBlob`, `mapPixels`).

## Rules

1. **Mode ids are the catalogue slugs.** Every slug you were assigned must be
   the `id` of exactly one mode, or an entry in a view tool's `aliases`. The
   screen `id` must not equal any catalogue slug unless that screen has a single
   mode with the same id. Do not reuse a slug another category owns.
2. **Client first.** If the browser can do it, do it in `run`. Use
   `runsOn: 'backend'` and `ctx.api` only for what a browser cannot do.
3. **Empty input is not an error.** Throw `new Idle()` (or use `text(ctx)`,
   `oneFile(ctx)`) when there is nothing to do yet. Throw `new Error('plain
   message')` for bad input; the workbench shows it in an error card.
4. **Heavy libraries are imported inside `run`** with `await import('lib')` so
   the app starts fast. Light helpers can be imported at the top.
5. **No new npm packages.** Everything allowed is already installed (see
   `package.json`). If something is truly missing, do the best possible
   without it and say so in your report.
6. **Licences:** never copy code or text from Jellykit or any GPL/AGPL source.
7. **Quality bar:** correct results, sensible defaults that produce output
   immediately, a `sample` on code inputs, clear option labels, units on
   numbers. Outputs must be copyable or downloadable (the workbench provides
   Copy, Download and Fullscreen for every output kind automatically).
8. Write plain, specific UI text. No marketing words, no emoji.

## Output kinds

`code` (read-only editor, set `language`), `kv` (label/value rows; set
`hero: true` to show the first row as the headline number), `table`
(columns + rows, CSV export built in), `image` (Blob), `media` (audio/video
Blob), `files` (list of Blobs, zip-all built in), `html` (sandboxed preview),
`multi` (tabs of the above).

## Patterns

Text transform with options:

```ts
import { defineTool } from '~/core/types';
import { text } from '~/tools/_shared/files';

export default defineTool({
  id: 'line-tools', name: 'Line Tools', category: 'text', icon: 'ListOrdered',
  description: 'Sort, reverse, shuffle and de-duplicate lines.',
  modes: [
    { id: 'sort-lines', name: 'Sort lines',
      inputs: [{ id: 'src', kind: 'code', sample: 'pear\napple\nfig' }],
      options: [{ id: 'desc', label: 'Descending', kind: 'toggle' }],
      run: (ctx) => {
        const lines = text(ctx).split('\n').sort((a, b) => a.localeCompare(b));
        return { kind: 'code', value: (ctx.opt.desc ? lines.reverse() : lines).join('\n') };
      } },
  ],
});
```

Calculator (no inputs, options only, headline result):

```ts
{ id: 'tip-calculator', name: 'Tip',
  options: [
    { id: 'bill', label: 'Bill', kind: 'number', default: 80, min: 0 },
    { id: 'pct', label: 'Tip', kind: 'range', default: 15, min: 0, max: 40, unit: '%' },
  ],
  run: ({ opt }) => ({ kind: 'kv', hero: true, rows: [
    { label: 'Total', value: fixed(opt.bill * (1 + opt.pct / 100)) },
    { label: 'Tip', value: fixed(opt.bill * opt.pct / 100) },
  ] }) }
```

File in, file out:

```ts
{ id: 'grayscale-image', name: 'Grayscale',
  inputs: [{ id: 'file', kind: 'file', accept: 'image/*' }],
  run: async (ctx) => {
    const f = oneFile(ctx);
    const canvas = await mapPixels(f, (d) => { for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; });
    return { kind: 'image', blob: await canvasBlob(canvas, extOf(f)), filename: rename(f.name, '-gray') };
  } }
```

Backend mode:

```ts
{ id: 'video-trim', name: 'Trim video', runsOn: 'backend',
  inputs: [{ id: 'file', kind: 'file', accept: 'video/*' }],
  options: [{ id: 'start', label: 'Start', kind: 'number', unit: 's', default: 0 }],
  run: async (ctx) => {
    const f = oneFile(ctx);
    const form = new FormData(); form.append('file', f); form.append('start', String(ctx.opt.start));
    return { kind: 'media', type: 'video', blob: await ctx.api.blob('/studio/media/trim', form, ctx.signal), filename: rename(f.name, '-trim') };
  } }
```

Custom view (interactive tools such as timers, editors, studios):

```ts
export default defineTool({
  id: 'timers', name: 'Timers', category: 'utilities', icon: 'Timer',
  description: 'Stopwatch, countdown and pomodoro.',
  view: () => import('./_TimersView'),          // default-exports a React component taking ToolViewProps
  aliases: [{ id: 'stopwatch', name: 'Stopwatch' }, { id: 'pomodoro-timer', name: 'Pomodoro timer' }],
});
```

A view receives `{ tabId, entry, fullscreen }`; use `entry` (the alias slug the
user searched for) to pick the starting sub-view. Views are rendered inside
the shared tool header (favourite, fullscreen). Build view UI with the
primitives in `src/components/ui.tsx` (`Button`, `IconButton`, `Segmented`,
`Select`, `Switch`, `TextInput`, `Empty`, `Icon`, `Badge`), `PaneHead` and
`Handle` from `src/workbench/Workbench.tsx`, the lazy
`src/workbench/CodeEditor.tsx` (`CodeEditor`, `CodeDiff`) for any code, and
the Tailwind tokens (`bg-panel`, `bg-raised`, `bg-canvas`, `border-line`,
`text-fg`, `text-fg-muted`, `text-fg-subtle`, `text-accent`, `bg-accent`,
`text-danger`, `text-warn`, `.eyebrow`, `.scroll-thin`, `.checker`). Match the
workbench look: 32px pane headers, 12-13px text, 1px `border-line` dividers,
rounded-lg cards, Copy buttons (`copyText` from `~/lib/util`) next to every
value a user would want to take away. Keep view state in React state; persist
small things with `localStorage` under a `devvy:<tool>:` key.

## Checking your work

```
cd studio
npx tsc --noEmit 2>&1 | grep "src/tools/<category>/"    # must print nothing
npx vitest run src/tools/<category>
```

Other people are editing other categories at the same time, so ignore type
errors outside your folder and never edit files outside it (except where your
brief says so). Do not run `npm install`, do not start or stop servers, do
not use a browser, and do not run git commands.

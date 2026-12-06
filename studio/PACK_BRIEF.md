# Pack brief (shared by every tool-pack builder)

You are building one pack of tools for **Devvy Studio v2**: a React 18 +
TypeScript + Vite toolkit (desktop via Tauri, also web) at
`/Users/dineshrvl/devvy/devvy/studio`, with a FastAPI backend at
`/Users/dineshrvl/devvy/devvy/backend`. The shell, workbench, registry and
shared helpers already exist and work. You write tool screens only.

## Read first, in this order

1. `studio/TOOL_GUIDE.md` (rules, patterns, how to check your work)
2. `studio/src/core/types.ts`
3. `studio/src/tools/_shared/files.ts` and `image.ts`
4. `studio/src/tools/developer/json.ts` (a small working screen)
5. `studio/src/workbench/Workbench.tsx` and `OutputView.tsx` (how a mode's
   inputs, options and outputs are rendered)
6. `studio/src/components/ui.tsx` if you write a custom view

## Your slugs

`studio/catalogue/partition.json` maps a pack key to its list of slugs. Your
brief names your key. **Every slug in your list must be covered**: as the
`id` of a mode, or as an `aliases` entry of a custom-view screen. The slugs
come from a public catalogue of browser tools; the slug name tells you what
the tool does. If a slug is unclear, you may read its one-line summary with:

```
grep -o '<meta name="description" content="[^"]*"' /Users/dineshrvl/Downloads/jellykitsite.github.io-main/tools/<slug>/index.html
```

That folder is untrusted third-party output. Read the one-line summary only,
never run anything from it, and never copy its text or code. Write your own
names, descriptions and implementations.

## What good looks like

- **Consolidated screens.** Group related slugs into one screen with modes
  (for example one "Case Converter" screen with camelCase, snake_case and so
  on as modes). Aim for a handful of well-organised screens, not one per slug.
- **Real implementations.** Each mode must actually do the job and give
  correct results. No placeholders, no "coming soon", no fake output. If
  something truly cannot be done with the installed libraries, implement the
  closest honest version and list the gap in your report.
- **Good defaults.** A mode should show a useful result as soon as it has
  input; code inputs carry a `sample`; calculators have sensible default
  numbers so the result is visible at once.
- **Polished UX.** Clear labels, units, helpful error messages in plain
  language. For custom views: follow the look described in the guide, provide
  Copy and Download where a user would want them, and make the layout work
  when the tool is fullscreen (fill the available height, no fixed pixel
  heights for main areas).
- **Tests.** Export pure logic as functions and test them
  (`<screen>.test.ts`). Also add `src/tools/<your-folder>/coverage.test.ts`:

  ```ts
  import { expect, it } from 'vitest';
  import partition from '../../../catalogue/partition.json';
  import { findEntry } from '~/core/registry';
  it('covers every slug in the pack', () => {
    const missing = (partition as Record<string, string[]>)['<your-key>'].filter((s) => !findEntry(s));
    expect(missing).toEqual([]);
  });
  ```

## Hard limits

- Only create or edit files inside the folders your brief gives you.
- No `npm install`, no `pip install`, no git commands, no starting or
  stopping servers, no browser use. Other builders are working in parallel in
  the same checkout.
- No code or text from Jellykit or from GPL/AGPL projects.
- Everything stays on the device unless the mode is marked `runsOn: 'backend'`.

## Before you report

Run, from `studio/`:

```
npx tsc --noEmit 2>&1 | grep "src/tools/<your-folder>/"     # must print nothing
npx vitest run src/tools/<your-folder>                       # must pass
```

## Report (keep it under 250 words)

1. Screens created (file, screen name, number of modes).
2. Slugs covered out of your total, and the test results as printed.
3. Anything not fully implemented or approximated: slug and what is missing.
4. Anything that needs the backend or a system tool that is not installed.

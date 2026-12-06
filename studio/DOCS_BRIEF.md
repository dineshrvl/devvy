# Documentation brief: help text for every tool

Devvy Studio v2 (`/Users/dineshrvl/devvy/devvy/studio`). Every tool has an info
icon that opens a help panel, and the same content is generated into
`docs/tools/*.md` in the repo. Both read a `help` field on the tool
definitions. Most tools do not have one yet. Your job is to write it for the
folders in your brief.

## Read first

- `src/core/types.ts`: `HelpDoc`, `Mode.help`, `Tool.help`.
- `src/workbench/Help.tsx`: how the panel shows it. Inputs, options (label,
  kind, default, each option's own `help` text) and "runs on device/backend"
  are listed automatically, so do not repeat them in prose.
- One finished category file in `docs/tools/` to see the generated output.

## What to write

For **every mode** of every workbench screen, add:

```ts
help: {
  summary: '...',          // 1 to 3 sentences: what it does and when you would use it
  steps: ['...', '...'],   // how to use it, 2 to 5 short steps, only where not obvious
  example: { input: '...', output: '...', note: '...' },   // a real worked example where one helps
  notes: ['...'],          // limits, caveats, surprising behaviour, accuracy, privacy
}
```

For **every custom-view screen** (a tool with `view`), add `help` on the tool:
a summary of the whole screen, steps for the main workflow, and notes. Where
the screen covers several catalogue tools (its `aliases`), make sure each one
is explained in the summary, steps or notes so a person who searched for that
alias learns how to do that job here.

Also add an `help: '...'` string to any **option** whose label alone does not
explain what it does or what value to choose. Leave self-explanatory options
alone.

## Standard

- **Accurate.** Read the mode's `run` function (and the view's code) before
  writing. Describe what the code actually does, including its real limits.
  Examples must be what the code produces: for pure functions, run or reason
  through them carefully; if you are not certain of an output, leave the
  example out.
- **Written for someone who has never used this kind of tool.** Explain the
  job, not the implementation. Define a term the first time if a general
  user would not know it (for example "JWT", "CRC", "LUFS", "DPI").
- **Plain and specific.** Short sentences. No marketing words, no emoji, no
  "simply" or "just", no filler. Say exactly what happens to the user's data
  only when it is notable (for example a mode that uploads to the backend, or
  one that downloads a model on first use).
- **Useful notes.** Include the things a user would otherwise learn the hard
  way: size limits, lossy steps, formats not supported, what needs the
  backend, what needs Pro is NOT your concern (that is policy-driven and shown
  automatically).
- Summary is required for every mode. Steps, example and notes only where
  they add something; do not pad.

## Limits

- Edit only files in your folders, and only to add `help` (and option
  `help`) text. Do not change behaviour, ids, names, defaults or tests.
- No installs, no git, no servers, no browser.
- British English spelling, matching the rest of the app.

## Before you report

```
cd studio
npx tsc --noEmit 2>&1 | grep -E "src/tools/(<your folders>)/"    # prints nothing
npx vitest run src/tools/<each folder>                            # still passes
```

State how many modes and view screens you documented out of how many exist in your folders.

## Report (under 150 words)

Modes and view screens documented out of the total in your folders, test
results as printed, and any tool whose behaviour you found to be wrong or
misleading while reading its code (file and what is wrong). Do not fix those;
list them.

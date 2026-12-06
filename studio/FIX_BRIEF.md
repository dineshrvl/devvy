# Fix brief

Devvy Studio v2 (`/Users/dineshrvl/devvy/devvy/studio`, backend in `../backend`).
A reviewer reading the code found the defects listed in your brief. Fix each
one properly.

Rules:
- Read `studio/TOOL_GUIDE.md` for conventions. Stay inside the folders your
  brief names. No installs, no git, no servers, no browser.
- For each defect: fix the behaviour, add or extend a unit test that would
  have caught it, and correct any `help` text (summary, notes, option help)
  that describes the old wrong behaviour as if it were intended.
- A new field exists on `Mode` and `Tool` in `src/core/types.ts`:
  `usesBackendWhenAvailable?: boolean`. Set it on every mode or custom-view
  screen in your folders that is not `runsOn: 'backend'` / `needsBackend` but
  does send the user's input to the backend when the backend is running (for
  example anything calling `htmlToPdf`, the OCR route, or a proxy). The help
  panel then says so, instead of claiming nothing is uploaded. Search your
  folders for every such case, not only the ones listed.
- Do not change tool ids, mode ids or names.

Before reporting, from `studio/`:
`npx tsc --noEmit 2>&1 | grep -E "src/(<your folders>)/"` prints nothing, and
`npx vitest run <your folders>` passes.

Report (under 120 words): each defect, fixed or not, and the test results as
printed. If a defect turned out not to be one, say why.

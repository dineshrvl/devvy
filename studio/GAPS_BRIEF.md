# Gap-closing brief

Devvy Studio v2 (`/Users/dineshrvl/devvy/devvy/studio`, backend in `../backend`).
The owner's standard: every tool must match what the best current tool of its
kind offers. A review listed where we are still short; your brief names the
gaps in your area. Close them.

Read `studio/TOOL_GUIDE.md`, `studio/UPGRADE_BRIEF.md` (how to work, shared
helpers, backend rules) and `studio/DOCS_BRIEF.md` (the `help` text every mode
and screen must carry). All their rules apply.

Additional rules for this pass:
- Everything needed is already installed; your brief names the libraries. No
  `npm install`, no `pip install`, no git, no servers, no browser.
- Stay inside the folders and files your brief gives you.
- Every new mode or screen needs: a real implementation, tests, complete
  `help`, and `usesBackendWhenAvailable: true` (or `runsOn: 'backend'`) when
  it sends input to the backend.
- New WASM or worker assets must load from the app bundle (Vite `?url` or
  `new URL(..., import.meta.url)`), never from a CDN: the app must work
  offline.
- Document tools that edit a file a user keeps use the file service in
  `src/platform/files.ts` for Open / Save / Save As.
- Do not restart the running backend. Test routes with `fastapi.testclient`
  against an app that includes only your router.
- Do not change existing tool ids or mode ids. New ids must not collide:
  check with `grep -rn "id: '<new-id>'" src/tools`.

Before you report, from `studio/`:
`npx tsc --noEmit 2>&1 | grep -E "src/(<your paths>)"` prints nothing, and
`npx vitest run <your folders>` passes.

Report (under 250 words): each gap, closed or not, with what a user can now
do; test results as printed; and anything still short of the best tools with
exactly what it would take.

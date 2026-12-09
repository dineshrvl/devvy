# Testing spreadsheets and cloud connections

The manual checklist for every tool is generated into [docs/TESTING.md](docs/TESTING.md). The VS Code
extension has its own [extension/TESTING.md](extension/TESTING.md). This page covers the automated tests for
spreadsheets (SheetVue, the Excel tools) and for cloud connections (Google Sheets, Google Drive,
OneDrive/SharePoint, Dropbox), and what only a real account can check.

## The usual suites

```sh
cd studio  && npx tsc --noEmit && npx tsc --noEmit -p tsconfig.legacy.json && npx vitest run --testTimeout=60000
cd backend && python3 -m pytest -q tests
```

Spreadsheet tests in vitest (the real grid engine runs in jsdom through `src/tools/devvy/_sheet-harness.ts`):

| File | What it covers |
| --- | --- |
| `studio/src/tools/devvy/sheet-roundtrip.test.ts` | Files written by other programs: an openpyxl workbook (formulas without cached results, emoji as character references, formats, merges, widths, panes, links, validation, conditional formats), a LibreOffice `.xls`, CSV/TSV/pipe files in UTF-8 with BOM and UTF-16. Each is opened, passed through the grid, edited, saved and read back with SheetJS. Also covers renaming a sheet that formulas point at. |
| `studio/src/tools/devvy/sheetvue.test.tsx` | The SheetVue screen: open, edit, save, Save As, drafts. |
| `studio/src/tools/office/excel-files.test.ts` | The Excel tools on real files: xlsx to CSV, merging UTF-16, cp1252 and xlsx inputs, compare. |
| `studio/src/platform/files.picker.test.ts` | Save inside a frame from another site: falls back to a download, and "Open in a full window" opens the same tool. |

Cloud tests in pytest (`backend/tests/connect/`):

| File | What it covers |
| --- | --- |
| `test_fake_http.py` | Whole flows through `/api/connect` with the providers on a real HTTP server: connect through the consent page, list, open, edit, push, pull again, a conflict, an expired token (refreshed), a revoked one (asks to connect again), 429 with Retry-After, a connection dropped before and after the provider applied a write, a save too large for one call that only partly arrives, CSV into one tab. The same paths are covered for OneDrive and Dropbox. |
| `test_google_sheets.py`, `test_sync.py`, `test_routes.py`, `test_oauth.py`, `test_microsoft.py`, `test_dropbox.py` | The same code at unit level, through `httpx.MockTransport`. |

## The fake cloud

`backend/tests/connect/fake_http.py` puts the fake Google (OAuth, Drive v3, Sheets v4), Microsoft Graph and
Dropbox APIs from `fakes.py` behind a real HTTP server on 127.0.0.1. `ToFakeCloud` is an httpx transport that
sends provider requests there and refuses any address that is not on this computer. The app has no setting
that points it at another host: the fake is reached only by handing this transport to
`connectors.routes.Services`, which only the tests and the launcher below do. Production builds do not ship
`tests/`.

To try the app against it by hand, or to drive it from a browser:

```sh
cd backend && python3 scripts/connect_fake_cloud.py --port 8001
```

This serves the cloud routes where the studio expects the backend, with a Google Sheet "Budget" (two tabs, a
formula), "Big sheet" (20,000 rows), and Budget.xlsx in OneDrive and in Dropbox. Connect approves at once.
`POST /fake/fail`, `/fake/drop`, `/fake/expire`, `/fake/revoke` and `/fake/edit` make the fake misbehave or
edit the sheet as someone else would. The script's docstring describes them.

## Browser end to end (Playwright)

Both scripts run on the built app. Playwright can be installed globally (`npm i -g playwright`), and the
scripts fall back to the system Chrome when Playwright's own Chromium is missing. Python needs openpyxl and
the backend's requirements.

```sh
cd studio && npx vite build
node scripts/e2e/sheetvue.mjs --shots /tmp/e2e-sheets [--big 50000]
node scripts/e2e/google-sheets.mjs --shots /tmp/e2e-sheets
```

`sheetvue.mjs` builds its fixtures with openpyxl (`scripts/e2e/make_fixtures.py`) and checks:

- opening them;
- typed text visible in light, dark, and dark with a light grid (measured from the screenshot's pixels);
- typing values and formulas, copy and paste, undo and redo, inserting and deleting rows;
- sort, filter, and adding, renaming and deleting sheets;
- Save back to the opened file, and Save As xlsx, csv and tsv;
- five delimited-text variants round-tripped;
- a large workbook (open, edit and save timings, and the longest frame the page was frozen);
- the download fallback without the File System Access API, and inside a cross-origin frame, with the
  "Open in a full window ↗" notice.

The file pickers are replaced by stand-ins that hand over a file and capture what is written. Every saved
file is read back with openpyxl (`scripts/e2e/xlsx_dump.py`).

`google-sheets.mjs` starts `connect_fake_cloud.py` and runs these checks on the Google Sheets screen:

- connect from the app;
- open a sheet by link;
- send a CSV into one tab;
- a conflict (declined, so nothing is overwritten);
- 429 then success;
- a dropped connection, then a clear error and success on retry;
- a lost answer, after which the retry is not a conflict;
- an expired sign-in, renewed quietly;
- a revoked sign-in, with a "Connect the account again" message and Reconnect in Connections.

## Every tool, before each release

`studio/scripts/e2e/all-tools.mjs` opens every tool (the 548 catalogue slugs and every other screen, listed
by `src/core/tool-list.test.ts`) in the built app at 760x800, loads its sample or a small real file of the
kind it takes (`make_all_tools_fixtures.py`), presses its main button, and records page and console errors,
failed requests to the app's origin and to the backend, a blank panel, an empty output, the tool's own error
box or crash screen, and the time to first render. Each tool gets a screenshot.

```sh
cd studio && npx vite build
npx vite build --base ./ --outDir /tmp/devvy-webview-app        # only for the webview run
node scripts/e2e/all-tools.mjs --runs web,backend,webview --webview-dist /tmp/devvy-webview-app --out /tmp/all-tools
```

`web` runs with no backend, `backend` starts one (`--backend-port 8105`, or `--backend <url>` for one already
running), and `webview` emulates the VS Code extension's tool tab. `--only <slug,slug>` checks a few tools,
`--jobs` sets how many run at once (4). It takes about 15 minutes per run on a quiet machine. The table is in
`<out>/results.md` with the screenshots under `<out>/shots/`; it exits 1 when anything is flagged. Not every
flag is a bug (a backend tool says so when the backend is off; a validation message after an empty Send):
look at the screenshot first.

## What only a real Google account can check

These take about five minutes. They need a Google account, the desktop app or `backend/scripts/dev_backend.sh`
with `DEVVY_GOOGLE_CLIENT_ID` and `DEVVY_GOOGLE_CLIENT_SECRET` set, and the studio.

1. **Connections → Google → Connect.** Google's consent screen shows the app name and asks only for "See,
   edit, create and delete only the specific Google Drive files you use with this app". Approve, and the
   account appears with your email.
2. **Google Sheets → New Google Sheet from a file.** Choose an .xlsx with two sheets, a formula, a date and a
   merged cell. Open the new sheet in Google ("Open in Google Sheets"). Values, the formula (it calculates in
   Google), the date format, the merge and both tabs are there.
3. **Edit in Google.** Change a cell in the second tab. Press "Reload from Google" in the app and the preview
   shows the change. Then send a CSV into the first tab: the second tab keeps your Google edit.
4. **Conflict.** Load the sheet in the app. Change a cell in Google. In the app, send a file into the sheet:
   the app asks first. Cancel, and the Google edit is still there.
5. **Picker** (needs `DEVVY_GOOGLE_API_KEY` and `DEVVY_GOOGLE_APP_ID`). Press "Choose a sheet", then
   "Pick from Google Drive", and pick a sheet that the app did not create. It opens in the preview.
6. **Revoke.** At https://myaccount.google.com/permissions remove the app's access. In the app press "Reload
   from Google": the message says to connect the account again, and Connections shows Reconnect. Reconnect
   works without removing the account first.
7. **Rate limit** (optional). Send a sheet of about 20,000 rows. It completes, perhaps after a short wait,
   with no error.

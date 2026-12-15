# Cloud connections

Devvy Studio can connect to Google Drive and Google Sheets, Microsoft OneDrive and SharePoint
(including Excel workbooks stored there), and Dropbox. Connected accounts can be browsed, files
can be opened, saved, uploaded, downloaded, renamed, deleted and shared, Google Sheets can be read
and written cell by cell, and a local document can be linked to a cloud file and kept in sync.

**Status.** Everything described here is implemented and covered by automated tests that run
against stand-ins for the three providers. **Nothing has been run against a real Google, Microsoft
or Dropbox account yet**, because no OAuth client IDs exist for this project. The section
"Before launch" lists what the owner must provide and what must then be tried by hand.

**Sync is not live co-editing.** A linked document exchanges changes when it is synced (by the Sync
button, on an interval, or on save). Changes other people make appear at the next sync.

- Backend: `backend/connectors/` (routes under `/api/connect`).
- App: `studio/src/connect/`, the screens in `studio/src/tools/connect/`, and
  `openFromCloud` / `saveToCloud` in `studio/src/platform/files.ts`.
- The backend must be restarted once after this code is installed so the new routes are loaded.

## How sign-in works

OAuth 2.0 Authorization Code with PKCE, done by the backend:

1. The app asks the backend to start (`POST /api/connect/<provider>/start`). The backend creates a
   random `state` and a PKCE verifier, and opens the provider's consent page in the **system
   browser**. There is no embedded web view and the app never sees a password.
2. The user approves on the provider's own page. The provider redirects the browser to the
   backend's loopback address: `http://127.0.0.1:8001/api/connect/<provider>/callback`.
3. The backend checks `state` (single use, 10 minute lifetime, bound to the provider), exchanges
   the code together with the PKCE verifier for tokens, reads the account's name and email, and
   stores the refresh token. The browser tab shows "Connected" or a plain error.
4. The app polls `GET /api/connect/flows/<state>` and shows the new account.

Several accounts per provider are supported. Connecting the same account again replaces its entry.

## Configuration

A provider works when it has a client ID. The backend looks in two places, in this order:

1. **The user's own client ID** ("Use my own client ID" in Settings, Connections). Stored in
   `<app data>/connect/config.json`; a client secret, if any, goes to the engine's encrypted vault.
   This is how the open-source edition is used: people register their own OAuth app.
2. **Environment variables** read when the backend starts (what an official build ships with):

| Variable | Meaning |
|---|---|
| `DEVVY_GOOGLE_CLIENT_ID`, `DEVVY_GOOGLE_CLIENT_SECRET` | Google OAuth client of type "Desktop app". Google issues a secret for desktop clients and requires it in the token request; Google does not treat it as confidential for installed apps. |
| `DEVVY_GOOGLE_API_KEY`, `DEVVY_GOOGLE_APP_ID` | For the Google file picker: an API key and the Cloud project number. |
| `DEVVY_GOOGLE_SCOPES` | `full` to request wider access (see Scopes). Default: least access. |
| `DEVVY_MICROSOFT_CLIENT_ID` | Application (client) ID. No secret: it is a public client. |
| `DEVVY_MICROSOFT_TENANT` | Default `common` (work, school and personal accounts). |
| `DEVVY_MICROSOFT_SHAREPOINT` | `1` to also request `Sites.ReadWrite.All` and show SharePoint sites. |
| `DEVVY_DROPBOX_CLIENT_ID` | Dropbox app key. `DEVVY_DROPBOX_CLIENT_SECRET` is optional and not needed with PKCE. |
| `DEVVY_DROPBOX_SCOPES` | `full` to add `sharing.read` and `sharing.write`. |
| `DEVVY_CONNECT_REDIRECT_BASE` | Default `http://127.0.0.1:8001`. Change it only if the backend listens elsewhere; every redirect URI registered with a provider must match. |
| `DEVVY_CONNECT_ORIGINS` | Extra web origins allowed to call `/api/connect`, comma separated. Not normally needed. |
| `DEVVY_DATA_DIR` | Overrides the app data directory (shared with the rest of the app). |

When a provider is not configured, the Connections screen names the missing variables, shows the
registration steps and the exact redirect URI, and the Connect button is disabled.

## Scopes (least privilege)

| Provider | Default scopes | What that allows |
|---|---|---|
| Google | `https://www.googleapis.com/auth/drive.file` | Only files the user picked with this app or that this app created. It cannot list or read the rest of the Drive. The same scope is accepted by the Sheets API for those files. |
| Microsoft | `Files.ReadWrite`, `offline_access`, `User.Read` | The signed-in user's OneDrive files, a refresh token, and their name and email. |
| Dropbox | `account_info.read`, `files.metadata.read`, `files.content.read`, `files.content.write` | Files in the user's Dropbox, or only the app's folder if the Dropbox app was created as "App folder". |

Opt-in wider access:

- **Google `full`**: adds `drive.readonly` and `spreadsheets`. The whole Drive can then be browsed
  and any link opened, and any Google Sheet edited. `drive.readonly` is a *restricted* scope: a
  public app needs Google's restricted-scope verification including a yearly third-party security
  assessment (CASA). `spreadsheets` is a *sensitive* scope and needs sensitive-scope verification.
  Without verification these work only for up to 100 test users listed on the consent screen, who
  see an "unverified app" warning. This is why `drive.file` is the default.
- **Microsoft SharePoint**: `Sites.ReadWrite.All`. In most organisations an administrator must
  grant it.
- **Dropbox `full`**: `sharing.read` (open pasted shared links) and `sharing.write` (create public
  links). Tick them on the Dropbox app's Permissions tab as well.

### Picking existing Google files

With `drive.file`, a file that already exists in Drive becomes available to the app only when the
user chooses it in **Google's own file picker**. Pasting a link is not enough: Google answers "not
found" for a file the app was never given, and the app says so.

The picker is implemented as a small page served by the backend
(`/api/connect/google/picker/<one-time id>`), opened in the system browser. It loads Google's
picker script, the user selects files, and the page reports the chosen file ids back to the
backend. It needs `DEVVY_GOOGLE_API_KEY` and `DEVVY_GOOGLE_APP_ID`. **This page has not been
exercised in a real browser against Google**; the backend half (one-time session, expiry, result,
status) is tested. Until it is verified, what is known to work under test is: files the app
created (uploads, new Google Sheets) are listed and can be opened, and links to those files work.

## Setting up each provider

### Google

1. In Google Cloud Console create a project. Under "APIs & Services", enable **Google Drive API**,
   **Google Sheets API** and **Google Picker API**.
2. Configure the OAuth consent screen (Google Auth Platform): user type External, app name,
   support email, and under data access add the scope `.../auth/drive.file`.
3. Create credentials, OAuth client ID, application type **Desktop app**. Desktop clients may
   redirect to any `http://127.0.0.1:<port>` address, so no redirect URI is entered. Copy the client
   ID and client secret.
4. For the picker: create an **API key**, restrict it to the Picker API, and note the project
   number (IAM & Admin, Settings). If you restrict the key by HTTP referrer, allow
   `http://127.0.0.1:8001/*`.
5. Set the four `DEVVY_GOOGLE_*` variables, or enter the values under "Use my own client ID".

Verification notes: `drive.file` is a non-sensitive scope, so no restricted-scope assessment is
needed. While the consent screen's publishing status is "Testing", only listed test users can
sign in and Google expires their refresh tokens after 7 days; publish the app ("In production")
before release. Showing the app's name and logo on the consent screen requires brand
verification (a verified domain, a home page and a privacy policy).

### Microsoft (OneDrive, SharePoint, Excel)

1. In the Microsoft Entra admin centre, App registrations, New registration. Supported account
   types: "Accounts in any organizational directory and personal Microsoft accounts".
2. Authentication, Add a platform, **Mobile and desktop applications**. The redirect URI is
   `http://127.0.0.1:8001/api/connect/microsoft/callback`. The portal's form may refuse an
   `http://127.0.0.1` address; in that case add it in the app's **Manifest** (the redirect URI
   list, type `InstalledClient`). Alternatively register
   `http://localhost:8001/api/connect/microsoft/callback` and start the backend with
   `DEVVY_CONNECT_REDIRECT_BASE=http://localhost:8001` (the backend must then answer on
   `localhost`, and the other providers' redirect URIs change to match).
3. API permissions, Microsoft Graph, Delegated: `Files.ReadWrite`, `offline_access`, `User.Read`.
   Add `Sites.ReadWrite.All` only if SharePoint sites are wanted.
4. Set `DEVVY_MICROSOFT_CLIENT_ID`. There is no client secret.

Verification notes: for people with work or school accounts in other organisations to consent by
themselves, Microsoft expects the app's publisher to be verified (a Microsoft partner account
linked to the app registration); otherwise their administrator has to approve the app. Personal
accounts are not affected. Microsoft offers no way for an app to revoke its own refresh token:
Disconnect deletes the tokens locally and tells the user where to remove the app
(`https://account.live.com/consent/Manage` or `https://myapps.microsoft.com`).

Excel workbooks are handled as `.xlsx` files (download, upload with an `If-Match` precondition,
cell-level merge). The Graph workbook API for editing ranges in place is not used.

### Dropbox

1. In the Dropbox App Console, Create app, **Scoped access**, then "Full Dropbox" (or "App folder"
   to confine the app to one folder).
2. Permissions tab: tick `files.metadata.read`, `files.content.read`, `files.content.write`
   (`account_info.read` is already on) and press Submit.
3. Settings tab: add the redirect URI `http://127.0.0.1:8001/api/connect/dropbox/callback`, and
   set "Allow public clients (Implicit Grant & PKCE)" to Allow.
4. Set `DEVVY_DROPBOX_CLIENT_ID` to the App key.

Verification notes: a new Dropbox app is in development status with a limit on how many users can
link it; apply for production status on the Settings tab before release.

## Before launch (for the owner)

1. Register the three OAuth apps above and put their IDs into the environment of the released
   backend. Restart the backend.
2. Google: publish the consent screen to production, complete brand verification, create the
   picker API key.
3. Microsoft: complete publisher verification if business users are expected.
4. Dropbox: apply for production status.
5. Try by hand, with real accounts, at least: sign-in and disconnect for each provider; the Google
   picker page in Chrome, Safari, Firefox and Edge; open and save a file in each provider; a
   conflict on each provider; a Google Sheet round trip with formulas, dates, currency formats and
   merged cells; a large upload (over 5 MB to Google, 4 MB to OneDrive, 32 MB to Dropbox); token
   refresh after an hour; the Windows and Linux keychains.
6. Cloud connections are free, like everything outside Enterprise.
7. Regenerate the tool reference (`npm run docs` in `studio/`) so the two new screens appear in
   `docs/tools/office.md`.

## What the sync engine does

A **link** binds a local document to a remote file. The local side is either a file on disk (the
backend reads and writes it) or a document open in a tool (the tool sends and receives its bytes).
The link records the remote revision at the last sync and keeps a copy of the content as it was
then (the *base*).

| Local since last sync | Remote since last sync | Sync does |
|---|---|---|
| unchanged | unchanged | nothing |
| changed | unchanged | **push**, with a precondition on the remote revision |
| unchanged | changed | **pull** |
| changed | changed, same content | nothing (records the new revision) |
| changed | changed | spreadsheet: **merge**; anything else: **conflict** |

Change detection compares content, not bytes: re-saving an `.xlsx` without changing a cell is not
a change, and a rename or a sharing change in the cloud is not a content change.

**Preconditions.** OneDrive (`If-Match`, answered with 412) and Dropbox (`update` mode with the
revision, answered with 409) refuse a write when the file has changed, in the same request.
Google Drive v3 and the Sheets API have no such header: the revision is checked immediately before
writing, which leaves a window of a fraction of a second. For Google Sheets the engine re-reads
after writing; if anything else changed in that moment the write is marked unconfirmed and the
next sync reads the sheet again and merges.

**Conflicts are never resolved silently.** The choices are:

- **Keep my version**: replaces the cloud copy (the providers keep their own version history).
- **Keep cloud version**: replaces the local document; a backup of the local version is kept.
- **Take cloud, save mine as a copy**: the local version is written next to the file as
  "name (conflicted copy date).ext", or handed to the tool for a document open in the app.
- **Merge** (for `.xlsx`, `.csv`, `.tsv` and Google Sheets): a three-way merge against the base.
  Edits to different cells are merged automatically, as are identical edits. A cell (its content
  or its format, separately) changed on both sides to different things is listed with the base,
  local and cloud values, and the user chooses for each one. Added and removed sheets are merged;
  a sheet deleted on one side and edited on the other is a conflict. When both sides changed
  merged cells, frozen panes or column widths, the cloud layout is kept and a note says so.

If the cloud file changes again while the user is deciding, the decision is not applied; the new
situation is shown instead.

**Automatic sync** per link: an interval (never shorter than 30 seconds) and/or on save, with a
pause switch and a visible last-synced time. It runs while the app is open. It pushes, pulls and
makes clean merges; a conflict stops it for that link until the user has decided.

**Google Sheets links** read and write through the Sheets API. Only cells that differ are sent, so
charts, data validation, conditional formatting, comments and protected ranges in the sheet are
not touched. Carried both ways: values, formulas, number formats, bold, italic, underline,
strikethrough, text and fill colours, alignment, wrapping, merged cells, frozen rows and columns,
column widths. A linked `.csv` follows one tab; its changed cells are entered as if typed.

**Limits.** A linked `.xlsx` is rewritten from the Google Sheet on pull, so charts, images and
pivot tables that exist only in the local file are lost on that file (the Google Sheet is the
document of record). A merged `.xlsx` stored on OneDrive, Dropbox or Drive is written with
openpyxl, which keeps styles, names, validation and comments but drops charts and images; the
pre-merge local version is in the link's backup folder. Google Docs and Slides can be downloaded
and converted but not linked. Files are held in memory while they move; very large files are slow.
Google limits converted downloads to 10 MB.

## Security model

- **No passwords.** Sign-in happens on the provider's page in the user's browser.
- **PKCE and state.** Every sign-in uses a fresh S256 code challenge and a random single-use
  `state` that expires after 10 minutes. A callback with an unknown, reused or mismatched state is
  refused before any token request is made.
- **Refresh tokens** are stored encrypted (Fernet) in the connections folder, with a random key
  shared with secret variables and database passwords. On macOS the key is a file in the user's
  folder (`<app data>/keys/vault.key`, mode 0600) and the vault is `local-vault.enc`: the engine
  never calls the keychain on its own, so the (not yet notarised) engine raises no password prompt,
  not even after an update. Secrets an older version left in the keychain are read only when the
  person presses Unlock (or left with Start fresh); see `backend/connectors/secrets_store.py`. On
  Windows and Linux (and on macOS with `DEVVY_SECRETS_BACKEND=keychain`) the vault is `vault.enc` and
  the key is ONE operating system keychain item through `keyring` (Windows Credential Manager,
  Secret Service on Linux; service "Devvy Studio", account "vault-key"; on macOS kept through
  `/usr/bin/security`). The key is read on first use, never at start, and kept in memory; a prompt that is not answered within a minute fails the request
  with a plain message instead of hanging it, and a refusal is not asked again until the app's
  "Try again". Entries of older versions (one keychain item per secret, split in parts, and
  `secrets.enc` with a key of its own) are moved in on first use, then deleted. If there is no
  usable keychain at all, tokens stay in memory and the user reconnects after a
  restart; the app says so. Tokens are never written in plain text, never logged, never put in
  `localStorage` and never returned by any route.
- **Access tokens** live in the backend's memory and are refreshed automatically. One exception:
  the Google picker page needs a short-lived access token in the browser, as Google's picker
  requires. That page is served once per one-time id, with `Cache-Control: no-store` and a
  content security policy.
- **Disconnect** revokes the token at Google and Dropbox and deletes it locally. Microsoft has no
  revoke endpoint; the token is deleted locally and the user is told where to remove the app.
- **Only the app may call `/api/connect`.** The backend listens on the loopback address and its
  other routes allow any web origin. These routes are stricter: a request must be addressed to
  this machine (which also blocks DNS rebinding and any hosted deployment), and a request from a
  web page is accepted only from the desktop app's origin (`tauri://localhost`,
  `http(s)://tauri.localhost`) or from a page served from `localhost` / `127.0.0.1`. Other
  origins, and cross-site requests without an origin, get 403. The sign-in callback and the picker
  page are ordinary page loads and are protected by their one-time values instead.
- **Links from users are never fetched.** A pasted link is only parsed for a file id, or handed
  to the provider's own API. Paging links from Microsoft Graph are followed only on
  `graph.microsoft.com`. Pre-authorised download and upload addresses never receive the token.
- **Least privilege** by default, as described under Scopes. Public share links are created only
  on request and after a confirmation; "Copy link" never changes who has access.
- **Deleting** moves files to the provider's bin.

Known limits of this model:

- Any program running as the same user on the same computer can call the backend on the loopback
  address, as it could read the app's data directory. To close this, the desktop shell could pass
  a per-launch secret to the backend and send it with each request; that needs changes outside
  this package.
- The link folders under `<app data>/connect/links/` hold copies of linked documents (the base of
  the last sync and up to 10 backups per link). They are readable only by the user (mode 0600)
  but are not encrypted. Unlinking deletes them.
- This feature is for the backend that runs beside the desktop app (or a developer's local
  backend). It is refused on a hosted, multi-user deployment by the host check.

## For tool authors

Any tool that uses the file service gains cloud files with two calls:

```ts
import { openFromCloud, saveToCloud, saveFile } from '~/platform/files';

const opened = await openFromCloud([FILE_TYPES.excel]);     // { ref, bytes, file } or null
const ref = await saveToCloud(currentRef, bytes, [FILE_TYPES.excel], 'Budget.xlsx');   // "Save to cloud"
await saveFile(ref, bytes);   // Save: writes back to the cloud file. If it changed there since it was
                              // opened, the user is asked (replace / save a copy / cancel -> null).
```

A document tool that wants continuous sync links itself (this is what SheetVue should use):

```ts
import { DocumentLink } from '~/connect/link';
import { SyncChip } from '~/connect/SyncChip';
import { pickCloudFile } from '~/connect/dialogs';

const binding = {
  name: 'Budget.xlsx', doc: tabId,
  getContent: () => writeXlsx(workbook),                 // current bytes
  applyContent: (bytes) => loadXlsx(bytes),              // replace what is open; throw to refuse
};
// Open a cloud file (a Google Sheet arrives as .xlsx content) and stay linked to it:
const pick = await pickCloudFile({ mode: 'open', types: [FILE_TYPES.excel], pickerKind: 'sheets' });
const link = await DocumentLink.fromCloud(binding, { account: pick.account.id, remoteId: pick.file.id });
// Or put the open workbook in the cloud:
const link2 = await DocumentLink.toCloud(binding, { account, parent, asGoogleSheet: true });
// After a restart: DocumentLink.attach(savedLinkId, binding). On save: link.saved().
<SyncChip link={link} />      // status, Sync button, last-synced time, auto-sync settings, conflict dialog
```

The neutral workbook model (`studio/src/connect/workbook.ts`, same shape as
`backend/connectors/workbook.py`) converts to and from SheetJS with `toSheetJS` and `fromSheetJS`,
and `connectApi.sheetsRead` / `connectApi.sheetsWrite` read and write a Google Sheet in that model.

## Tests

- Backend: `cd backend && venv/bin/python -m pytest tests/connect` (connectors against
  `httpx.MockTransport` stand-ins for the documented provider responses; the OAuth flow against a
  fake authorisation server; token storage with a fake keyring; the workbook codecs and merge; the
  sync engine; the routes).
- App: `cd studio && npx vitest run src/connect src/tools/connect`.

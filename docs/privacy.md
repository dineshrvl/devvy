# Privacy and the offline promise

What the desktop app, the VS Code extension and the web app send over the network, and when. The
public version is `website/public/privacy.html`; keep the two in step. The website's numbers (visits,
downloads) are a separate thing: [stats.md](stats.md).

## The promise, in the words we use everywhere

> Tools run on your computer and work offline. Your files and data never leave it. The only optional
> network use is anonymous daily usage counts, off unless you turn them on. The apps also check for
> updates (new versions, tool packs and, in VS Code, the engine).

This holds for the desktop app and the VS Code extension. In the web app, browser tools run in the
tab, and a few heavy tools send a file to our server, which processes it and does not keep it (each
tool says so where you drop the file).

## What the apps send on their own

| What | When | Where | What it carries |
|---|---|---|---|
| App update check (desktop app) | At start, then at most once a day, and when you click Check for updates; the installer download only when you click Update now | `GET github.com/dineshrvl/devvy/releases/latest/download/update.json` and that release's installer (`studio/src-tauri/src/appupdate.rs`); versions that said 2.0.0 read `thedevvy.com/releases/latest.json` (served from the same release by `backend/releases_feed.py`) | Nothing but the request |
| Tool pack check (all apps) | At start, then at most every 6 hours | `GET thedevvy.com/packs/index.json`, then any new pack (`studio/src/toolpacks/store.ts`) | Nothing but the request |
| Marketplace list (all apps) | When you open the Marketplace screen; and, only if a plugin is installed, at start and then at most every 6 hours (to learn of updates and of plugins taken out) | `GET thedevvy.com/marketplace/index.json` (`studio/src/marketplace/store.ts`), sent without cookies or referrer | Nothing but the request. Not which plugins you have |
| Marketplace plugin download (all apps) | Only when you click Install or Update | `GET thedevvy.com/marketplace/packages/<publisher>/<name>-<version>.devvyplugin` | Nothing but the request. The path names the plugin, so the web server's access log sees which plugin an IP address fetched, like any download; nothing else is recorded and there is no account |
| Engine release list (VS Code, once the engine is set up) | At most once a day; the engine download when you set it up or an update exists | `GET thedevvy.com/releases/engine.json`, which points at the GitHub release (`extension/src/engine.ts`) | Nothing but the request |
| Enterprise (or older Pro) licence | When you activate, then a refresh at most once a day | `api.thedevvy.com/api/licensing` (`backend/licensing/client.py`) | Licence key, a random device id, the computer's name |
| **Anonymous usage counts (optional, off by default)** | At most once a day, only if you turned them on | `POST app.thedevvy.com/api/usage` (`backend/stats/usage.py`) | See below |

Offline, each of these fails quietly and the tools keep working. Nothing is queued to send later.

Things that reach the network only when you ask: tools that are about the network (the API client,
mock APIs you publish, exchange rates), cloud accounts you connect, add-ons a tool downloads the first
time with your go-ahead (`backend/addons.py`), Marketplace plugins that declare network hosts (each
plugin's page lists the hosts its tools send your input to, before you install it;
[design/marketplace-security.md](design/marketplace-security.md)), and the forms below. An Enterprise device with a company
marketplace added asks that address for its list on the same schedule.

## Anonymous usage counts

- **Off by default.** Setting `devvy.usageCounts` in VS Code; Settings → Privacy and updates in the
  app. Turning it off deletes the counts kept so far.
- **Asked once**, after tools were used on 3 different days (never on the first run), in one dialog
  with "Yes, share counts" and "No thanks". Closing it counts as no.
- **Never in VS Code while its telemetry is off** (`vscode.env.isTelemetryEnabled` false, or
  `telemetry.telemetryLevel` "off"): no question, nothing counted, nothing sent, whatever the setting
  says. In a browser, Do Not Track or Global Privacy Control has the same effect.
- **What is sent**, at most once a day, for the days that have ended (UTC):

  ```json
  {"v": 1, "product": "vscode", "version": "2.3.1", "os": "windows",
   "counts": {"2026-12-08": {"json-formatter": 3, "pdf-merge": 1}}}
  ```

  The day, built-in tool ids and how many times each was used (opened, or a run that gave a result),
  the app (`vscode`, `desktop` or `web`), its version and the OS family. Your own tools are never
  named. No file names, contents, paths, inputs, outputs, user or machine ids, and no cookies.
- **See it:** "Devvy: Show What Usage Counts Send" in VS Code, or "Show what is sent" in Settings,
  shows the exact next message and today's counts so far.
- **Offline:** the day's counts are dropped. At most the last 3 days are kept on the device.
- **On the server** (`backend/stats/usage.py`): strict validation (only those keys, tool ids
  `^[a-z0-9][a-z0-9-]{1,47}$`, counts 1 to 10,000, days from the last 3, at most 150 tools, 4 KB),
  6 batches per address per minute, daily totals only (`usage` table). The address is used in memory
  for the rate limit and never stored. Shown on the stats dashboard under "Tools used in the apps
  (opt-in)".

## Share (nothing is sent by Devvy)

Share (a tool's header, the app's top bar, "Devvy: Share…" in VS Code; `studio/src/components/ShareDialog.tsx`,
`studio/src/platform/share.ts`) sends nothing itself. It opens the share page the user picks (WhatsApp,
Teams, Telegram, LinkedIn, X, Reddit), a `mailto:` link, or copies the message (Slack, Discord). The
links are plain: no `utm_` or other tracking parameters. A result is read only when "A result" is
chosen, and the preview shows exactly what goes out. A result shared as a link carries the tool's
input, compressed, in the URL fragment of `app.thedevvy.com/open#d=…` (`platform/shareLink.ts`):
browsers never send the fragment, so the server never sees it, and nothing is stored. Opening one
checks the size and the tool, fills in the input and never runs it by itself. In VS Code, links open
through the extension only for those share sites, `mailto:` and `slack://open` (`extension/src/share.ts`).
The only count is "share" in the optional usage counts above (that the dialog opened, nothing else).

## Forms (sent only when you press the button)

| Form | Where | Endpoint |
|---|---|---|
| Request a tool | Website, app, VS Code (Devvy: Request a Tool…) | `POST api.thedevvy.com/api/licensing/requests` (`backend/licensing/tool_requests.py`); if it fails, the same request by email |
| Get new-tool updates by email | Website, app Settings, VS Code (Devvy: Get New-Tool Updates by Email…, What's new, Get Help) | `POST /api/licensing/updates/subscribe` with `source` `website`/`vscode`/`desktop`/`web` |
| Get Devvy for your team (waitlist) | Website team and industry pages; app Home | `POST /api/licensing/contact` with topic `teams-waitlist` |
| Talk to us | Website | `POST /api/licensing/contact` |

These four paths answer CORS for any origin (no credentials), so the apps can post to them
(`backend/licensing/app.py`, `OPEN_FORM_PATHS`). The other licence routes accept the website only.

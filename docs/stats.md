# Usage stats

Visits, downloads, tools opened, and GitHub and marketplace numbers, in one place: **https://thedevvy.com/stats.html**.

Everything is counted by our own backend. There are no third-party scripts and no cookies.

| Part | Where |
|---|---|
| Counter and dashboard API | `backend/stats/` (`router.py`, `track.py`, `store.py`), mounted in public mode by one line in `backend/server.py` |
| Daily collector (GitHub, VS Code Marketplace, Open VSX) | `backend/stats/collector.py`, runs inside the public backend |
| Browser script (under 1.5 KB) | `website/public/s.js`, served at `/s.js` on both the website and the app |
| Dashboard | `website/public/stats.html` (`noindex`, also sent with `X-Robots-Tag: noindex`) |
| Storage | `/data/stats.db` (SQLite) on the backend's `data` volume, so it survives redeploys |
| Public-mode rules | `backend/public_guard.py`: these 5 exact paths only (`/api/hit`, `/api/hit.gif`, `/api/usage`, `/api/stats`, `/api/stats.csv`), 4 KB bodies, and they do not use up the upload allowance |
| Opt-in usage counts from the apps | `backend/stats/usage.py` (`POST /api/usage`), table `usage`; see [privacy.md](privacy.md) |

## What is counted, and what is not

- **Page views:** site (`web` = thedevvy.com, `app` = app.thedevvy.com), path (no query string, no fragment), referrer **host only** (or `?ref=` / `?utm_source=`), and screen class (mobile, tablet or desktop). Country is recorded only if a `CF-IPCountry` header is present. Today none is, because Caddy does not add one.
- **Events:** a name (`download`, `open-tool`, `request-tool`, `outbound`, ...) and up to 4 props. Only these prop keys are kept: `platform`, `asset`, `tool`, `to`, `source`, `plan`. Each value is at most 80 plain characters. Anything else is dropped.
- **Unique visitors:** `sha256(today's random salt | IP | User-Agent)`, kept for the current UTC day only. When the day changes, the salt and the hashes are deleted, and only the day's count remains. IP addresses and User-Agent strings are never stored.
- **Dropped without counting:** bots (User-Agent patterns, and anything that does not say `Mozilla/`), `DNT: 1`, `Sec-GPC: 1`, more than 60 hits a minute from one address (`DEVVY_STATS_HITS_PER_MIN`), and malformed hits. `s.js` also sends nothing on `localhost`, under automation (`navigator.webdriver`), or when DNT or GPC is on.
- **Storage limits:** only daily totals are stored. Each day can hold at most 1000 paths, 500 referrers and 50 event names per site. Anything past that is counted as `(other)`, so junk cannot grow the database.

## What you add to the website and the app (you wire these)

### 1. Website: one tag in `website/index.html`, inside `<head>`

```html
<script defer src="/s.js"></script>
```

The website's Caddy passes `/api/hit` to the backend (`deploy/staging/Caddyfile`), so the same-origin default works and ad blockers that block third-party hosts do not interfere. The tag you proposed also works, because `sendBeacon` with a text body needs no CORS:

```html
<script defer src="/s.js" data-api="https://app.thedevvy.com/api/hit"></script>
```

Optional attributes: `data-site="web|app"` (otherwise `app.` hosts count as `app` and every other host as `web`), and `data-local` to count on localhost while testing.

For pages without JavaScript, add this pixel (one per page, with that page's path):

```html
<noscript><img src="/api/hit.gif?s=web&p=/" alt="" width="1" height="1"></noscript>
```

### 2. Website: annotate the download links

`s.js` already counts any click on a `.../releases/download/...` or `.../releases/latest/download/...` link as `download`, using the file name as `asset`. Add these attributes so the dashboard can also show clicks by platform:

- `website/src/components/Download.tsx`, desktop list (the `<a href={d.href}>` at about line 44):
  `data-track="download" data-platform={d.os} data-asset={d.href.split('/').pop()}`
- The same file, extension links:
  - Marketplace `<a>`: `data-track="download" data-platform="vscode-marketplace"`
  - Open VSX `<a>`: `data-track="download" data-platform="open-vsx"`
  - `.vsix` `<a>`: `data-track="download" data-platform="vscode-vsix" data-asset="devvy.vsix"`
- "All releases and checksums" (`DOWNLOADS.releasesPage`): `data-track="download" data-platform="releases-page"`
- The hero or other "Download" buttons that point at a file or the releases page: the same pattern.

Clicks on any other `github.com` link (the GitHub icon in `Nav.tsx`, footer, licence links, Fork and Star) are counted automatically as `outbound`, with `to = github.com/<owner>/<repo>/<section>`. You do not need to annotate them.

If you want to count requests: in `website/src/components/RequestTool.tsx` `submit()`, before the `mailto:` line, add `window.devvyTrack?.('request-tool', { plan: planName });`. The tool name is free text the visitor typed, so keep it in the email rather than in stats.

### 3. Web app: load the script in hosted builds only

`studio/index.html` is also used by the desktop app and the extension, and those must not count anything. Add the script in `studio/src/main.tsx` instead:

```ts
import { HOSTED } from './platform/hosted';
if (HOSTED) { const s = document.createElement('script'); s.defer = true; s.src = '/s.js'; s.dataset.site = 'app'; document.head.appendChild(s); }
```

The app's Caddy serves `/s.js` from the website's files (`deploy/staging/Caddyfile`), and `/api/hit` is already the app's own backend.

### 4. Web app: count opened tools (3 lines)

In `studio/src/state/store.ts`, in `openEntry(slug, opts)`, add this right after `if (!e) return;`:

```ts
// Usage stats (hosted app only: devvyTrack exists only where s.js is loaded). docs/stats.md
(window as unknown as { devvyTrack?: (e: string, p?: Record<string, string>) => void })
  .devvyTrack?.('open-tool', { tool: e.tool.id });
```

`openEntry` runs for every way of opening a tool (sidebar, palette, `?tool=` links, recents), so this one place covers them all.

## Settings (backend environment)

| Variable | Needed | What |
|---|---|---|
| `DEVVY_STATS_TOKEN` | yes, for the dashboard | Bearer token for `/api/stats` and `/api/stats.csv`, at least 16 characters (`openssl rand -hex 24`). If it is missing, those endpoints answer 503. Compared in constant time; 10 wrong tries per address per 15 minutes, then 429. |
| `GITHUB_STATS_TOKEN` | for views, clones, referrers and paths | See below. Without it, stars, forks, watchers, issues and release downloads are still collected through the public API. |
| `DEVVY_STATS_GITHUB_REPO` | no | Default `dineshrvl/devvy`. |
| `DEVVY_STATS_VSCODE_ID` | no | `publisher.extension` on the VS Code Marketplace, for example `devvy.devvy`. Unset: skipped. |
| `DEVVY_STATS_OPENVSX_ID` | no | `namespace.name` on Open VSX. Unset: skipped. |
| `DEVVY_STATS_COLLECT` | no | `1` or `0` turns the daily collector on or off (default: on in public mode). |
| `DEVVY_STATS_DB` | no | Database file (default `$DEVVY_DATA_DIR/stats.db`, which is `/data/stats.db` in the container). |
| `DEVVY_STATS_HITS_PER_MIN` | no | Hits per address per minute (default 60). |
| `DEVVY_STATS_USAGE_PER_MIN` | no | Usage-count batches per address per minute (default 6). |
| `DEVVY_STATS_OWN_HOSTS` | no | Hosts never listed as referrers (compose sets the site, www. and app hosts). |

### The GitHub token

GitHub only serves traffic data (views, clones, popular referrers and paths) to people with push access. A fine-grained token needs the **Administration** repository permission (read) for these endpoints.

1. Go to github.com → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token.
2. Resource owner: `dineshrvl`. Repository access: **Only select repositories** → `dineshrvl/devvy`.
3. Repository permissions: **Administration: Read-only**. (Metadata: Read-only is added automatically. Contents: Read-only is optional, because releases of a public repository are readable anyway.)
4. Set an expiry, and put a reminder in your calendar. When the token expires, the dashboard footer shows "GitHub traffic refused (401)".

A classic token would need the full `repo` scope, which is far wider. Use the fine-grained token.

## The daily collector

The collector runs inside the public backend; there is no separate container to deploy and no extra cron. On startup it takes a file lock (`/data/stats.db.collector.lock`), so only one process collects even with several workers. Every hour it checks whether today's UTC collection has succeeded. If not, it runs (retrying hourly after a failure).

It stores:

- stars, forks, watchers and open issues;
- each release asset's `download_count` (GitHub keeps a running total; the dashboard shows the daily change and the all-time total per platform);
- views and clones per day, stored under the day they happened, so the history goes past GitHub's 14-day window;
- the 14-day top referrers and paths;
- Marketplace installs and Open VSX downloads, once configured.

To run it once by hand: `docker compose -p devvy-staging exec backend python -m stats`.

What GitHub cannot tell us: who downloaded the "Download ZIP" source archive (GitHub does not count these; they show up only partly as clones), and who forked. The fork *count* is recorded daily.

## API

- `POST /api/hit`: body (JSON, sent as `text/plain` by `sendBeacon`, max 2 KB): `{"site":"web","path":"/download","referrer":"reddit.com","screen":"desktop","event":"download","props":{"platform":"windows","asset":"Devvy-Studio_x64-setup.exe"}}`. Always answers 204.
- `GET /api/hit.gif?s=web&p=/path&r=ref&e=event&platform=...`: the same, for pages without JavaScript.
- `POST /api/usage`: opt-in anonymous usage counts from the VS Code extension, the desktop app and the web app, at most once a day per app, only after the user turned them on (off by default; never while VS Code telemetry is off). Body (text/plain JSON, max 4 KB): `{"v":1,"product":"vscode|desktop|web","version":"2.3.1","os":"windows|macos|linux|other","counts":{"2026-12-08":{"json-formatter":3}}}`. Strict: no other keys, tool ids `^[a-z0-9][a-z0-9-]{1,47}$`, counts 1 to 10,000, days from the last 3 (UTC), at most 150 tools. Answers 204 (stored), 400 (refused), 413 (too large) or 429 (more than `DEVVY_STATS_USAGE_PER_MIN`, default 6, per address per minute). Only daily totals per day, app, tool, version and OS family are stored; the address is never stored. The dashboard shows them under **Tools used in the apps (opt-in)**, split by app, and the CSV has them as `usage` rows.
- `GET /api/stats?from=YYYY-MM-DD&to=YYYY-MM-DD` (default: the last 30 days; at most 2 years) with `Authorization: Bearer <DEVVY_STATS_TOKEN>`: everything the dashboard shows, as JSON.
- `GET /api/stats.csv?from=&to=`: every stored row in the range: `table,day,site_or_source,dimension_or_metric,key,value`.

The dashboard reads the API on its own origin. To point it at another backend, add `?api=`, for example `stats.html?api=http://localhost:8000`. The token is kept in `sessionStorage` (this tab only).

## Deploy

1. On the VM, create `/etc/devvy/secrets.env` with `DEVVY_STATS_TOKEN` and `GITHUB_STATS_TOKEN` (see `deploy/staging/README.md`, step 3). `deploy.sh` passes the file to Docker Compose when it exists. Optionally add `DEVVY_STATS_VSCODE_ID` and `DEVVY_STATS_OPENVSX_ID` to `/etc/devvy/staging.env`.
2. Push to `main` (or run **Actions → Staging → Run workflow**). The backend tests run in the image, the containers restart, and `deploy/smoke.py` checks that `/api/hit.gif` answers and that `/api/stats` needs the token on both hosts.
3. Add the tags from "What you add" above and deploy again.
4. Open https://thedevvy.com/stats.html and enter the token. The first GitHub numbers appear about a minute after the backend starts.

Local try-out: run the backend with `DEVVY_PUBLIC=1 DEVVY_STATS_TOKEN=<16+ chars> DEVVY_STATS_COLLECT=0 CORS_ORIGINS=http://localhost:8090`, serve `website/public` on port 8090, and open `http://localhost:8090/stats.html?api=http://localhost:8000`.

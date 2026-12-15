# Hosting the website and the web app

> **Current set-up: everything on one VM.** The website, the app and the backend run on the Contabo
> VM and deploy from GitHub on every push to `main`: see [`deploy/staging/README.md`](../deploy/staging/README.md).
> The Cloudflare Pages set-up below is an alternative for the website and the app. To get
> Cloudflare's caching while keeping the VM, use its DNS proxy instead (end of that README).

Two **Cloudflare Pages** projects from this one repository. Pages is free for commercial use, with no
bandwidth charge, which suits two static sites.

| Project | Folder | Domain | What it is |
|---|---|---|---|
| **devvy-website** | `website/` | `thedevvy.com` (apex) and `www.` | The marketing site: static, prerendered |
| **devvy-app** | `studio/` | `app.thedevvy.com` | The studio build in hosted mode (`VITE_HOSTED=1`) |

`thedevvy.com` is used as the example domain throughout. Use your own.

The in-browser tools need no server: both projects are static files on Cloudflare's network.
The FastAPI backend is a separate, optional service (see the last section).

Free plan limits that matter here (check Cloudflare's current terms):
- 500 builds a month: each push to the repository rebuilds both projects.
- 20,000 files per deploy: the app has about 870.
- 25 MB per file: the largest is 7 MB. `npm run build:hosted` checks both of these and stops with an
  error when either is exceeded.

## 1. Before the first deploy

1. **Fill in the placeholders** in `website/src/config.ts` (search for `PLACEHOLDER`): domain, app URL,
   contact email, download links, Marketplace and Open VSX listings, sponsor links, prices, the free
   account allowance and the checkout link.
2. **Regenerate the tool list** whenever tools change, and commit the result:
   ```bash
   cd studio && npm install          # once (studio/.npmrc sets legacy-peer-deps)
   cd ../website && npm install && npm run tools   # writes src/data/tools.json
   ```
   Pages does not run this step (it would need the studio's dependencies installed too), so the
   committed `tools.json` is what gets deployed.
3. Check both builds locally, the way Pages will serve them:
   ```bash
   cd website && npm run build && npx wrangler pages dev dist         # http://localhost:8788
   cd studio && npm run build:hosted && npx wrangler pages dev dist
   ```

## 2. The website project (apex domain)

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → choose the GitHub
   repository (Cloudflare asks to install its GitHub app the first time).
2. Project name `devvy-website`. Production branch: `main`.
3. Build settings:
   - Framework preset: *None*
   - **Root directory**: `website`
   - Build command: `npm run build`
   - Build output directory: `dist`
4. Node: `website/.node-version` pins Node 22, which Vite 8 needs. If the build log shows an older
   Node, add the environment variable `NODE_VERSION` = `22`.
5. Save and deploy. Headers come from `website/public/_headers`: hashed assets are cached for a year,
   the page revalidates, and it cannot be framed.
6. **Custom domains** → add `thedevvy.com` and `www.thedevvy.com`.
   - Easiest: move the domain's nameservers to Cloudflare (free). Pages then adds the DNS records itself.
   - Otherwise, follow the CNAME records Pages shows.
   - Redirect `www` to the apex with a Bulk Redirect, or a Redirect Rule on the zone.

## 3. The app project (`app.` subdomain)

1. **Create → Pages → Connect to Git** → the same repository again. Project name `devvy-app`.
2. Build settings:
   - Framework preset: *None*
   - **Root directory**: `studio`
   - Build command: `npm run build:hosted`. This runs `VITE_HOSTED=1 vite build`, then
     `scripts/cloudflare-pages.mjs`, which writes `dist/_headers` and checks the Pages limits. The type
     check is left to CI because it doubles the build time.
   - Build output directory: `dist`
3. Install: Pages runs `npm clean-install`. `studio/.npmrc` sets `legacy-peer-deps`, which the studio
   needs. `studio/.node-version` pins Node 22.
4. Routing needs no setting. With no `404.html`, Pages serves `index.html` for any path that is not a
   file, so deep links (`?tool=…`) and refreshes work.
   - A tab left open across a deploy can ask for code files the new deploy no longer has. The app then
     reloads once to pick up the new version (`vite:preloadError` in `src/main.tsx`).
5. **Environment variables** (Settings → Variables and Secrets, for Production and Preview). They are
   read at build time, so redeploy after changing any of them.

   | Variable | Required | Value |
   |---|---|---|
   | `VITE_SITE_URL` | recommended | `https://thedevvy.com`. Where "Download the desktop app", Contribute and Enterprise link to. |
   | `VITE_SUPABASE_URL` | for accounts | Your Supabase project URL, `https://<ref>.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | for accounts | The project's anon (public) key. It is meant to be public. |
   | `VITE_BACKEND_URL` | for server tools | The hosted backend, e.g. `https://api.thedevvy.com`. Leave unset until you run one. |

   Without the Supabase variables, the app still works.
   - Server tools show "Accounts are coming soon" and point to the desktop app.
   - Without `VITE_BACKEND_URL`, the app never contacts any backend. It deliberately does not probe
     `127.0.0.1`, which would make browsers ask the visitor for local network access.
6. **Custom domains** → add `app.thedevvy.com`.

Every push to `main` deploys both projects. Pushes to other branches get preview URLs
(`<branch>.devvy-app.pages.dev`), which are handy for checking a change before it goes live.

### What hosted mode changes

- In-browser tools work exactly as in the desktop app, with no account and no prompts.
- A tool that runs on a server (`needsBackend`, or a mode with `runsOn: 'backend'`) shows a panel
  instead of "Backend not connected": *runs on our servers, create a free account*, with Google and
  email sign-in, and *or download the desktop app*. Code: `studio/src/platform/hosted.ts`,
  `studio/src/shell/HostedGate.tsx`.
- A **Sign in** button in the top bar. `?signup=1` or `?signin=1` (used by the website's buttons) opens
  the account panel; `?tool=<slug>` opens a tool (used by the website's tool list).
- After 25 opened tools, at most once a week, a small dismissible card suggests the desktop app.
  Nothing appears on page load.
- When signed in and `VITE_BACKEND_URL` is set, requests to that backend carry
  `Authorization: Bearer <Supabase access token>`.

### Cross-origin isolation (COOP/COEP)

Not set, on purpose. Nothing needs it: the image codecs use their single-threaded builds, and
nothing else uses `SharedArrayBuffer`. Turning it on would break things that do work today: the
OAuth pop-up for cloud connections (`Cross-Origin-Opener-Policy` cuts the link to the opener),
remote images and scripts loaded by URL in some tools, and embedded previews. If you later want the
multithreaded AVIF/JPEG XL encoders, try `Cross-Origin-Embedder-Policy: credentialless` with
`Cross-Origin-Opener-Policy: same-origin-allow-popups` on a preview deployment first.

### Caching

Hashed files under `/assets/` are cached for a year (`immutable`). `index.html` is revalidated on every
load, so a new deploy reaches visitors on their next page load.

## 4. Supabase (accounts)

You create the project; nothing in this repository creates it.

1. supabase.com → New project. Copy **Project URL** and **anon public key** into the app project's
   variables above.
2. **Authentication → URL Configuration**: Site URL `https://app.thedevvy.com`; add
   `https://app.thedevvy.com/**` and `https://*.devvy-app.pages.dev/**` (previews) to **Redirect URLs**.
3. **Authentication → Providers → Email**: enabled (magic link). Set up custom SMTP before launch;
   Supabase's built-in mailer is rate-limited and meant for testing.
4. **Authentication → Providers → Google**: enable, with a Google OAuth client (type *Web
   application*) whose authorised redirect URI is `https://<ref>.supabase.co/auth/v1/callback`.
   This is a different client from the desktop one used for cloud connections.
5. The monthly allowance of server runs is not enforced anywhere yet: the hosted backend has to count
   runs per user (for example in a Supabase table keyed by the user id from the token).

## 5. The backend runs on its own server

Cloudflare Pages (like Vercel) only serves static files and short functions. The FastAPI backend
shells out to FFmpeg, Tesseract, Tectonic and headless Chrome, keeps jobs and files on disk, and runs
long requests (video, OCR). It needs a server that runs a Docker container all the time.

Media jobs are kept in the server's memory (`_JOBS` in `backend/studio/media_routes.py`), and
`DEVVY_MEDIA_MAX_JOBS` (default 4) caps how many encode at once. So:

- **Run exactly one always-on instance.** A host that scales to zero, or runs several copies behind a
  load balancer, would lose jobs or send a status check to the wrong copy.
- **Grow by moving to a bigger server**, not by adding servers. Several servers would first need the
  jobs moved into a shared store (Redis or Postgres).

| Host | About | Notes |
|---|---|---|
| **Hetzner Cloud** (recommended) | €8–15 a month for 4 vCPU / 8 GB | Cheapest. 20 TB traffic included. You run Docker Compose and update the server yourself. |
| Fly.io | $40–60 a month | Container deploys from the repo. Set one machine and turn off auto-stop. |
| DigitalOcean / Vultr | $40–50 a month | A plain VPS like Hetzner, with a friendlier console. |
| Railway | $60–100 a month | Easiest dashboard. Billed by use. |
| Oracle Cloud Always Free | $0 | 4 Arm cores / 24 GB free, but sign-up capacity is patchy and idle free machines can be reclaimed. Fine for testing, risky for production. |
| Google Cloud Run | pay per use | **Poor fit as is**: it scales to zero and throttles CPU between requests, which stops background encodes. |

Point `api.thedevvy.com` at the server, and put Cloudflare's proxy (the orange cloud, free) in front of
it for TLS and protection.
- Cloudflare's free proxy cuts off requests after 100 seconds. Uploads and job polling are short
  requests, so the job API is fine.
- Raise that limit or bypass the proxy only if a route ever needs one long request.

The existing `docker/Dockerfile.backend` is for an older web mode and does not install the engines.
A hosted image needs at least: `ffmpeg`, `tesseract-ocr` (plus language packs), Chromium, and the
Tectonic binary from `backend/scripts/fetch_tectonic.py`.

**Before exposing the backend to the internet, it must be hardened.** Today it is written for one
person on their own machine (see "Known risks" in `PROGRESS.md`):

- Verify the Supabase JWT on every route (`Authorization: Bearer …`, signed with the project's JWT
  secret) and reject anonymous requests.
- Restrict CORS to `https://app.thedevvy.com` (it is `*` now).
- Turn off routes that must never be public: shell executor, Docker UI, S3, the HTTP proxy (it would be
  an open proxy and an SSRF hole), local file access, and the licence server.
- Count runs per user for the free allowance; limit upload size and job time; delete job files after
  the result is fetched.
- Then set `VITE_BACKEND_URL=https://api.thedevvy.com` on the app project and redeploy.

Until then, leave `VITE_BACKEND_URL` unset: server tools show the sign-up panel and the desktop app
link, and everything else works.

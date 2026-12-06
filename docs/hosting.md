# Hosting the website and the web app

Two Vercel projects from this one repository:

| Project | Folder | Domain | What it is |
|---|---|---|---|
| **devvy-website** | `website/` | `thedevvy.com` (apex) and `www.` | The marketing site: static, prerendered |
| **devvy-app** | `studio/` | `app.thedevvy.com` | The studio build in hosted mode (`VITE_HOSTED=1`) |

`thedevvy.com` is used as the example domain throughout. Use your own.

Nothing here needs a server for the in-browser tools: both projects are static files on Vercel's CDN.
The FastAPI backend is a separate, optional service (see the last section).

## 1. Before the first deploy

1. **Fill in the placeholders** in `website/src/config.ts` (search for `PLACEHOLDER`): domain, app URL,
   contact email, download links, Marketplace and Open VSX listings, sponsor links, prices, the free
   account allowance and the checkout link.
2. **Regenerate the tool list** whenever tools change, and commit the result:
   ```bash
   cd studio && npm install --legacy-peer-deps   # once
   cd ../website && npm install && npm run tools # writes src/data/tools.json
   ```
   Vercel does not run this step (it would need the studio's dependencies installed too), so the
   committed `tools.json` is what gets deployed.
3. Check both builds locally:
   ```bash
   cd website && npm run build && npm run preview          # http://localhost:4173
   cd studio && VITE_HOSTED=1 npx vite build && npx vite preview
   ```

## 2. The website project (apex domain)

1. Vercel dashboard → **Add New… → Project** → import the GitHub repository.
2. **Root Directory**: `website`. Framework preset: Vite (also set in `website/vercel.json`).
3. Build settings come from `website/vercel.json`: `npm install`, `npm run build`, output `dist`.
   `npm run build` type-checks, builds, then prerenders the page into `dist/index.html`.
4. No environment variables are needed.
5. Deploy. Then **Settings → Domains**: add `thedevvy.com` and `www.thedevvy.com`, and choose to redirect
   `www` to the apex (or the other way round).
6. DNS at your registrar, as Vercel shows it: an `A` record for the apex pointing to Vercel
   (`76.76.21.21` at the time of writing) and a `CNAME` for `www` to `cname.vercel-dns.com`.
   Or move the domain's nameservers to Vercel and it does this for you.

## 3. The app project (`app.` subdomain)

1. **Add New… → Project** → the same repository again.
2. **Root Directory**: `studio`.
3. Build settings come from `studio/vercel.json`:
   - install: `npm install --legacy-peer-deps` (the studio needs it),
   - build: `VITE_HOSTED=1 npx vite build` (hosted mode is forced for this project; the type check is
     left to CI because it doubles the build time),
   - output: `dist`, with every path that is not a file rewritten to `index.html`.
4. **Environment variables** (Settings → Environment Variables, for Production and Preview). They are
   read at build time, so redeploy after changing any of them.

   | Variable | Required | Value |
   |---|---|---|
   | `VITE_SITE_URL` | recommended | `https://thedevvy.com`. Where "Download the desktop app" and "See Pro" link to. |
   | `VITE_SUPABASE_URL` | for accounts | Your Supabase project URL, `https://<ref>.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | for accounts | The project's anon (public) key. It is meant to be public. |
   | `VITE_BACKEND_URL` | for server tools | The hosted backend, e.g. `https://api.thedevvy.com`. Leave unset until you run one. |

   Without the Supabase variables, the app still works: server tools show "Accounts are coming soon"
   and point to the desktop app. Without `VITE_BACKEND_URL`, the app never contacts any backend (it
   deliberately does not probe `127.0.0.1`, which would make browsers ask the visitor for local network
   access).
5. **Settings → Domains**: add `app.thedevvy.com`. DNS: a `CNAME` for `app` to `cname.vercel-dns.com`.

### What hosted mode changes

- In-browser tools work exactly as in the desktop app, with no account and no prompts.
- A tool that runs on a server (`needsBackend`, or a mode with `runsOn: 'backend'`) shows a panel
  instead of "Backend not connected": *runs on our servers, create a free account*, with Google and
  email sign-in, and *or download the desktop app*. Code: `studio/src/platform/hosted.ts`,
  `studio/src/shell/HostedGate.tsx`.
- A **Sign in** button in the top bar. `?signup=1` or `?signin=1` (used by the website's buttons) opens
  the account panel; `?tool=<slug>` opens a tool (used by the website's tool list).
- After 25 opened tools, at most once a week, a small dismissible card suggests the desktop app and Pro.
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

Hashed files under `/assets/` are cached for a year (`immutable`); `index.html` is revalidated on every
load, so a new deploy reaches visitors on their next page load.

## 4. Supabase (accounts)

You create the project; nothing in this repository creates it.

1. supabase.com → New project. Copy **Project URL** and **anon public key** into the Vercel variables
   above.
2. **Authentication → URL Configuration**: Site URL `https://app.thedevvy.com`; add
   `https://app.thedevvy.com/**` and your Vercel preview URL pattern to **Redirect URLs**.
3. **Authentication → Providers → Email**: enabled (magic link). Set up custom SMTP before launch;
   Supabase's built-in mailer is rate-limited and meant for testing.
4. **Authentication → Providers → Google**: enable, with a Google OAuth client (type *Web
   application*) whose authorised redirect URI is `https://<ref>.supabase.co/auth/v1/callback`.
   This is a different client from the desktop one used for cloud connections.
5. The monthly allowance of server runs is not enforced anywhere yet: the hosted backend has to count
   runs per user (for example in a Supabase table keyed by the user id from the token).

## 5. The backend cannot run on Vercel

The FastAPI backend shells out to FFmpeg, Tesseract, Tectonic and headless Chrome, keeps jobs and
files on disk, and runs long requests (video, OCR). Vercel functions have none of those binaries,
a read-only filesystem, size limits and short timeouts. Run it as a container somewhere else.

**Recommendation: Fly.io** (or Railway if you prefer a simpler dashboard; a small VPS such as Hetzner
with Docker Compose is cheapest at steady load). Fly runs a Docker image close to users, scales to
zero between bursts, and gives you `api.thedevvy.com` with TLS. Start with one machine with 2 shared
CPUs and 2 GB of RAM; video and OCR are CPU-bound, so scale up rather than out at first.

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

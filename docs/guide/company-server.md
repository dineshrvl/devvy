# Company server

A **company server** is your organisation's own Devvy backend on a server you run (a VM in your
network or cloud). People sign in with your identity provider. Then:

- **Tools run there for them.** Each person chooses, per device and per tool, *Where tools run*:
  **This computer** or **Company server**. That helps people who cannot install a runtime (Java,
  Python, a vendor CLI) on their laptop, and tools that must reach internal systems.
- **Their data follows them.** Favourites, recents, settings and collections are kept per person
  and synced to each device where they sign in, including the web app. Secret variables can be kept
  there too, encrypted.
- **Admins see who ran which tool, and when.** The audit log records no inputs, outputs or secrets.

It is a separate mode of the backend (`DEVVY_COMPANY_SERVER=1`). It is never turned on on the public
Devvy servers: the backend refuses to start in company mode together with public mode
(`DEVVY_PUBLIC=1`) or the licence service. It also refuses to start without sign-in.

```
 laptop app / VS Code ──bearer token──┐
                                      ▼
 browser ──cookie──▶ Caddy (TLS) ──▶ backend (DEVVY_COMPANY_SERVER=1) ──▶ /data/company/company.db
                                      │  sign-in: OIDC (code + PKCE) or a sign-in proxy
                                      │  roles → tools and areas; per-user runs, data, secrets; audit
                                      └─▶ your identity provider (Google, Entra, Okta, Keycloak…)
```

## Contents

1. [Set up](#1-set-up)
2. [Sign-in with OIDC: Google Workspace, Microsoft Entra, others](#2-sign-in-with-oidc)
3. [Sign-in through a reverse proxy](#3-sign-in-through-a-reverse-proxy)
4. [Roles](#4-roles)
5. [Tools on the server](#5-tools-on-the-server)
6. [The apps](#6-the-apps)
7. [Per-user data and secrets](#7-per-user-data-and-secrets)
8. [Backups](#8-backups)
9. [Security model](#9-security-model)
10. [Settings reference](#10-settings-reference)
11. [Known limits](#11-known-limits)

## 1. Set up

The company server is the org-hosted deployment ([deploy/org-hosted](../../deploy/org-hosted/README.md))
with company mode turned on: Caddy for TLS in front, the backend container behind it, and a `data`
volume.

1. **Register Devvy with your identity provider** (section 2). The redirect URI is
   `https://devvy.example.com/api/company/auth/callback`.
2. **Make a server key**: `openssl rand -base64 48`. It encrypts the stored secrets and protects
   sign-in state. Keep a copy somewhere safe, apart from the backups (section 8). Without it,
   the stored secrets cannot be read.
3. **Write `/etc/devvy/org.env`** on the host (mode 600; never commit it):
   ```bash
   DEVVY_HOST=devvy.example.com
   DEVVY_CATALOG_KEY_ID=…  DEVVY_CATALOG_PRIVATE_KEY=…  DEVVY_CATALOG_PUBLISH_TOKEN=…   # the catalog, as before
   DEVVY_PUBLIC=0
   DEVVY_COMPANY_SERVER=1
   DEVVY_COMPANY_NAME="Example Corp Devvy"
   DEVVY_COMPANY_SECRET_KEY=<from step 2>
   DEVVY_COMPANY_AUTH=oidc
   DEVVY_OIDC_ISSUER=https://accounts.google.com
   DEVVY_OIDC_CLIENT_ID=…
   DEVVY_OIDC_CLIENT_SECRET=…
   DEVVY_COMPANY_ALLOWED_DOMAINS=example.com
   DEVVY_COMPANY_ADMINS=it-team@example.com
   ```
   `DEVVY_COMPANY_URL` is set from `DEVVY_HOST` by the compose file.
4. **Build the web app for the company server.** Set `VITE_COMPANY_SERVER=1` next to `VITE_HOSTED=1`.
   The web app then asks people to sign in, and its tools run on the server:
   ```bash
   (cd studio && npm ci && VITE_HOSTED=1 VITE_COMPANY_SERVER=1 VITE_BACKEND_URL=https://devvy.example.com npx vite build)
   mkdir -p deploy/org-hosted/web && rm -rf deploy/org-hosted/web/app && cp -r studio/dist deploy/org-hosted/web/app
   docker compose -f deploy/org-hosted/compose.yml --env-file /etc/devvy/org.env up -d --build
   ```
   With CI, set the repository variable `DEVVY_COMPANY_SERVER=1` and the variables and secrets listed
   at the top of [ci-deploy.yml](../../deploy/org-hosted/ci-deploy.yml).
5. **Check it.**
   - `curl https://devvy.example.com/api/company/info` answers `{"company": true, …}`.
   - `curl -i https://devvy.example.com/api/company/me` answers `401`.
   - Open `https://devvy.example.com` and sign in.
6. **Point the desktop apps and the VS Code extension at it.** Use one of these:
   - Set `companyServer` in your [company edition](company-edition.md): every app of the edition
     knows the server with no set-up.
   - Or each person sets *Settings > Company server > Server address*.

If something is missing, the backend refuses to start and the log says what is wrong:
`docker compose -f deploy/org-hosted/compose.yml logs backend`.

## 2. Sign-in with OIDC

The server uses the authorization-code flow with PKCE (S256), a `state` bound to the browser, and a
`nonce`. It reads the provider's discovery document (`<issuer>/.well-known/openid-configuration`) and
checks the ID token's signature (RS256 or ES256, from the provider's JWKS), issuer, audience, expiry
and nonce. A token with `email_verified: false` is refused. The person's groups come from the
`groups` claim (`DEVVY_OIDC_GROUPS_CLAIM`).

### Google Workspace

1. Google Cloud console > APIs & Services > Credentials > **Create credentials > OAuth client ID**.
   Choose the **Web application** type.
2. **Authorised redirect URI**: `https://devvy.example.com/api/company/auth/callback`.
3. OAuth consent screen: **Internal**, so only your Workspace accounts can sign in.
4. Env:
   ```bash
   DEVVY_COMPANY_AUTH=oidc
   DEVVY_OIDC_ISSUER=https://accounts.google.com
   DEVVY_OIDC_CLIENT_ID=1234-abc.apps.googleusercontent.com
   DEVVY_OIDC_CLIENT_SECRET=…
   DEVVY_COMPANY_ALLOWED_DOMAINS=example.com
   ```

Google's ID tokens carry no groups. The Workspace domain (the `hd` claim) becomes the group
`domain:example.com`. Use it in roles, and give other roles by e-mail (`users`) or
`DEVVY_COMPANY_ADMINS`. If you need Google Groups, put a sign-in proxy in front that adds them
(section 3).

### Microsoft Entra ID

1. Entra admin centre > App registrations > **New registration**.
   - Supported account types: *this organisational directory only*.
   - Redirect URI: platform **Web**, `https://devvy.example.com/api/company/auth/callback`.
2. Certificates & secrets > **New client secret**.
3. Token configuration > **Add groups claim**: *Security groups*. In the ID token, choose *Group ID*,
   or *sAMAccountName* for groups synced from AD.
   - Entra leaves out the groups when a person is in more than 200 of them. If that happens, assign
     the groups to the application and pick *Groups assigned to the application*.
4. Optional: Enterprise applications > *Devvy* > Properties > **Assignment required = Yes**, then
   assign the people or groups allowed in.
5. Env:
   ```bash
   DEVVY_COMPANY_AUTH=oidc
   DEVVY_OIDC_ISSUER=https://login.microsoftonline.com/<tenant-id>/v2.0
   DEVVY_OIDC_CLIENT_ID=<application (client) id>
   DEVVY_OIDC_CLIENT_SECRET=…
   DEVVY_OIDC_SCOPES="openid email profile"
   ```

In roles, the groups are the IDs (or names) that Entra puts in the token.

### Okta, Keycloak and others

Any OpenID Connect provider works.

- **Okta**: create an OIDC *Web Application*.
  - Issuer: `https://<your-org>.okta.com/oauth2/default`.
  - Add a `groups` claim to the ID token on the authorization server.
- **Keycloak**: create a confidential client with *Standard flow*.
  - Issuer: `https://keycloak.example.com/realms/<realm>`.
  - Add a *Group Membership* mapper with the token claim name `groups` and *Full group path* off.

## 3. Sign-in through a reverse proxy

If a sign-in proxy already protects your internal sites (oauth2-proxy, Pomerium, Authelia, a
corporate gateway), the backend can take the person from the proxy's headers instead:

```bash
DEVVY_COMPANY_AUTH=proxy
DEVVY_COMPANY_PROXY_USER_HEADER=X-Forwarded-User      # defaults
DEVVY_COMPANY_PROXY_EMAIL_HEADER=X-Forwarded-Email
DEVVY_COMPANY_PROXY_GROUPS_HEADER=X-Forwarded-Groups  # comma-separated
DEVVY_COMPANY_TRUSTED_PROXIES=172.30.0.2              # the proxy's address (compose sets Caddy's)
```

The backend believes these headers **only from the addresses in `DEVVY_COMPANY_TRUSTED_PROXIES`**
(default `127.0.0.1,::1`). From any other peer, the headers are ignored and the request counts as
not signed in. In OIDC mode the headers are always ignored. In company mode, uvicorn is started with
`--no-proxy-headers`, so the peer address the backend checks is the real one. The proxy must also
remove these headers from incoming requests. Otherwise, anyone who can reach the proxy could set them.

Desktop apps and VS Code still sign in with a code (section 6). In proxy mode, the approval page is
behind the proxy, and they get a bearer token that the backend checks itself. So the proxy must let
these through without its own sign-in:

- `/api/company/info`, `/api/company/auth/device` and `/api/company/auth/token`
- requests that carry `Authorization: Bearer …`

With Caddy and oauth2-proxy (`--set-xauthrequest`, `--reverse-proxy`, `--upstream static://202`),
the Caddyfile's `/api/*` block becomes:

```caddyfile
	handle /oauth2/* {
		reverse_proxy oauth2-proxy:4180
	}
	handle /api/* {
		route {
			# First, drop whatever the client sent; only forward_auth may set these.
			request_header -X-Forwarded-User
			request_header -X-Forwarded-Email
			request_header -X-Forwarded-Groups
			@signin {
				not path /api /api/ /api/company/info /api/company/auth/device /api/company/auth/token /api/catalog/*
				not header Authorization "Bearer *"
			}
			forward_auth @signin oauth2-proxy:4180 {
				uri /oauth2/auth
				copy_headers X-Auth-Request-User>X-Forwarded-User X-Auth-Request-Email>X-Forwarded-Email X-Auth-Request-Groups>X-Forwarded-Groups
				@unauth status 401
				handle_response @unauth {
					redir * /oauth2/start?rd={http.request.uri}
				}
			}
			reverse_proxy backend:8000
		}
	}
```

`route` keeps the directives in the written order: Caddy would otherwise run `request_header` after
`forward_auth` and remove the headers it copied. Check the result from a machine other than the
proxy. `curl -H 'X-Forwarded-User: someone' https://devvy.example.com/api/company/me` must answer
`401` or redirect to the sign-in page, never someone's account.

## 4. Roles

Without a roles file, everyone who signs in:

- may see and run every onboarded tool and use the file tools;
- may not use the engine areas listed below.

The people in `DEVVY_COMPANY_ADMINS` (e-mails, or `group:<name>`) are admins with every area.

For more control, write a roles file and set `DEVVY_COMPANY_ROLES` to its path. With the org-hosted
compose file, put it at `deploy/org-hosted/company/roles.json` and set
`DEVVY_COMPANY_ROLES=/config/roles.json`. Start from
[roles.example.json](../../deploy/org-hosted/company/roles.example.json):

```json
{
  "roles": [
    { "id": "admin", "admin": true, "groups": ["devvy-admins"], "tools": ["*"], "areas": ["*"] },
    { "id": "network", "groups": ["network-team"], "tools": ["*"], "areas": ["http", "net", "ssh"] },
    { "id": "everyone", "default": true, "tools": ["*"], "areas": ["http"] }
  ]
}
```

A person has every role whose `groups` include one of their groups or whose `users` list their
e-mail, plus every `default` role. Their rights are the union of those roles:

| Field | What it grants |
|---|---|
| `tools` | Onboarded tools they may see and run, by id (`"*"`: all). A tool's `devvy-tool.json` can narrow this with `access.roles`: only people with one of those roles. |
| `areas` | Engine features beyond the file tools: `http` (HTTP client), `net` (network checks), `html`, `latex`, `exec` (Python and shell steps, which is a shell on the server: give it only to people you would give a login), `ssh`. `"*"` is all of them. |
| `admin` | Add, trust and remove tools on the server, set organisation secrets, read the audit log. |

No sign-in gives `401`. Signed in without the right role gives `403`. Roles are worked out on every
request, from the groups the provider gave at sign-in (in proxy mode: from the request's header).
So a change to someone's groups applies at their next sign-in, and a change to the roles file applies
when the backend restarts.

## 5. Tools on the server

Admins onboard tools on the server as on a desktop: in the web app's *Add tool* flow, or published to
the server's own [tool catalog](onboard-a-tool.md#your-organisations-catalog). A tool only runs for
others once an admin has **trusted** it. Everyone else gets a clear "an admin has to trust this tool
first".

For each run:

- The run gets its own temporary folder, which is also its `HOME` and `TMPDIR`. The folder is deleted
  afterwards.
- The run's environment is cleaned. It never sees the server's keys or sign-in settings.
- Caps apply to everyone:
  - at most `DEVVY_COMPANY_MAX_RUNS_PER_USER` runs at once per person (default 2) and
    `DEVVY_COMPANY_MAX_RUNS` in total (16);
  - `DEVVY_COMPANY_RUNS_PER_MINUTE` runs per minute;
  - the tool's own timeout and memory limit, capped by `DEVVY_COMPANY_MAX_TIMEOUT_S` (300) and
    `DEVVY_COMPANY_MAX_MEMORY_MB` (1024).
- Secrets for the run come first from the request (the person's device), then from the person's
  secrets on the server, then from the organisation's.
- A tool's shared service (a long-running backend that all users share) starts only with
  **organisation** secrets, never with one person's.
- Each run is written to the audit log: who, which tool, when, how long, the outcome and the address.
  It never records inputs, outputs or secret values.

The runtimes a tool needs (Java, Python packages, a CLI) must be installed in the backend image:
extend `backend/Dockerfile` or build your own image `FROM` it. Tools with a container backend need
Docker on the host. Expose it to the backend only if you accept that a tool's container then runs
next to the server.

The HTTP client may reach internal addresses on a company server
(`DEVVY_COMPANY_PRIVATE_NETWORK=1`, the default). It never reaches loopback, link-local (including
cloud metadata at 169.254.169.254) or reserved addresses. Set the variable to `0` to allow public
addresses only.

## 6. The apps

**Where tools run.** *Settings > Company server* (and the status bar) shows *Where tools run: This
computer | Company server*:

- The choice is for this device, and each tool can override it (*Per tool*).
- The server address comes from the edition's `companyServer`, or from the address typed here.
- The web app on the company server always runs tools there.
- When a tool cannot run on a device because its runtime is missing (no Java, no Python), the app
  offers to run it on the company server.
- The status bar shows where tools run and who is signed in.

**Signing in.**

- **The web app** uses the server's own sign-in page. That gives a session cookie, `HttpOnly`,
  `Secure`, `SameSite=Lax`, valid for `DEVVY_COMPANY_SESSION_HOURS` (12).
- **The desktop app and VS Code** use a device code:
  1. The app opens the server's approval page in the browser and shows a code.
  2. The person checks the code and clicks *Allow*.
  3. The app gets a short-lived bearer token, valid `DEVVY_COMPANY_TOKEN_MINUTES` (60).
  4. The token is kept in the OS keychain, like the app's other secrets.
  5. The app refreshes the token before it expires, for at most `DEVVY_COMPANY_TOKEN_MAX_DAYS` (7);
     after that, the person signs in again.

**Signing out** ends the session or token on the server. *Remove my data from the server* deletes the
person's saved data and secrets there. Their copy on the device stays.

## 7. Per-user data and secrets

**What syncs.**

- The app's own settings, favourites, recents and open tabs: the same data the desktop app keeps in
  its local `devvy.db`.
- Collections (saved requests, folders, environments).
- Secret variables, only if the person stores them on the server (*Settings > Company server >
  Secrets on the server*). They then also work in the web app and in runs on the server.

**How.**

- The protocol is the one the app already uses to sync with its local engine (`/api/studio/store`),
  scoped to the signed-in person.
- Each item is a key with a value and the time it last changed. The newer change wins. A deletion is
  kept as a tombstone, so it reaches other devices.
- The device keeps its own copy: the app works offline and when signed out (local-first), and
  catches up on the next sign-in.
- **The first time** a person signs in on a device that already has data, the app asks whether to
  upload it. If they say no, that device's data stays on the device, and the device does not sync
  until they turn on *Sync my data* in Settings.

**Why no conflict copies.** Newer-wins is per item: a single collection request, folder or environment,
not a whole collection. Two devices only lose an edit when the same saved item was changed on both
while one of them was offline. Then the later save wins. That is the same outcome as saving the same
file twice, and both versions were saved by the same person. Adding requests, or editing different
items, on two devices never loses anything. Conflict copies would add duplicates to resolve by hand
for this rare case, so the server does not make them.

**Limits.**

- One item can be at most 2 MB.
- A person's stored data can be at most `DEVVY_COMPANY_USER_QUOTA_MB` (50). When it is full, the app
  says so and keeps the data on the device.

**Secrets.**

- Secrets are encrypted at rest with AES-256-GCM, under a key derived from
  `DEVVY_COMPANY_SECRET_KEY`.
- Each one is bound to its owner and name: a value copied to another person's row does not decrypt.
- The API never returns a secret value. People see the names of their own secrets and of the
  organisation's.
- Organisation secrets are set by admins (`PUT /api/company/org-secrets/{name}`).

## 8. Backups

Everything the company server keeps is in one SQLite file, `/data/company/company.db` (WAL mode), in
the `data` volume:

- people
- sessions (only digests of the tokens)
- synced data
- encrypted secrets
- the audit log

Schema changes are applied by numbered migrations at start (`PRAGMA user_version`). Back up before
upgrading.

Back it up while it runs with SQLite's online backup, not by copying the file:

```bash
docker compose -f deploy/org-hosted/compose.yml exec backend \
  python -c "import sqlite3; s=sqlite3.connect('/data/company/company.db'); d=sqlite3.connect('/data/company/backup.db'); s.backup(d); d.close()"
docker compose -f deploy/org-hosted/compose.yml cp backend:/data/company/backup.db ./company-$(date +%F).db
```

Or, with the sqlite3 CLI on the host: `sqlite3 <volume path>/company/company.db ".backup company-$(date +%F).db"`.
Run it daily from cron and keep several copies off the host.

- **Keep `DEVVY_COMPANY_SECRET_KEY` with your backups, but not in the same place.**
  - Without the key, the stored secrets cannot be read.
  - With the backup and the key together, anyone can read them.
- **To restore:**
  1. Stop the backend.
  2. Put the file back as `/data/company/company.db`.
  3. Delete any `company.db-wal` and `company.db-shm` next to it.
  4. Start the backend with the same key.

  Sessions and tokens from the backup may still be valid. To sign everyone out, delete them:
  `sqlite3 company.db "DELETE FROM sessions"`.
- The audit log keeps `DEVVY_COMPANY_AUDIT_DAYS` (180) days. Admins read it at
  `GET /api/company/admin/audit`.
- The tools added to the server (the tool host folder) and the catalog are also in the volumes.
  Back them up with the volume, or re-add them from your catalog.

## 9. Security model

**Who is trusted.**

- The identity provider decides who someone is.
- Roles decide what they may do.
- The server runs programs for the people it lets in, so:
  - it refuses to start without sign-in;
  - it refuses to start next to public mode, the licence service, or an engine remote key;
  - it answers nothing but sign-in, health and the catalog until a person is identified.

**Routes.** The backend allows a fixed list of routes (`backend/company/guard.py`), like public mode:

- sign-in steps;
- the person's data, secrets and tool runs;
- the file tools;
- the engine areas their roles grant.

Everything else is `404`: Docker, the local engine's own routes, the keychain, AI and MCP tools,
pairing, API docs. WebSockets are closed.

**Sessions and tokens.**

- Session cookies are `HttpOnly`, `Secure` and `SameSite=Lax`, named with the `__Host-` prefix.
- The server stores only HMAC digests of cookies and tokens, so a stolen database holds no usable
  session.
- Sessions and tokens expire, and signing out ends them on the server.

**CSRF.**

- Every change made with the cookie (or the proxy header) must carry the session's CSRF token in the
  `X-Devvy-CSRF` header.
- An `Origin` header, when present, must be an allowed origin.
- Bearer tokens are never sent by a browser on its own, so they need neither.
- The device-approval page has its own form token and cannot be framed.

**CORS.** CORS allows only:

- the server's own origin, plus any in `DEVVY_COMPANY_ORIGINS`;
- the desktop app (`tauri://localhost`);
- VS Code webviews (`vscode-webview://…`).

**Sign-in hardening.**

- PKCE, with the `state` bound to the browser by a short-lived cookie and usable once.
- Nonce, signature, issuer, audience and expiry checks on the ID token.
- `email_verified` is required.
- The allowed e-mail domains (`DEVVY_COMPANY_ALLOWED_DOMAINS`) are checked.
- The return address after sign-in can only be a path on this server (no open redirects).

**Rate limits.**

- Sign-in steps are limited per address.
- Requests (`DEVVY_COMPANY_REQUESTS_PER_MINUTE`) and runs are limited per person.
- Request bodies are limited (`DEVVY_COMPANY_MAX_UPLOAD_MB`).

**Proxy headers.** The headers are believed only from `DEVVY_COMPANY_TRUSTED_PROXIES`, and only in
proxy mode. `X-Forwarded-For` (for the audit log and rate limits) is read only from those addresses
too.

**Runs.** Each run is isolated as described in section 5. The existing protections stay in place:

- path-traversal checks on tool files;
- the SSRF policy of the HTTP client;
- tool trust.

**Not covered.** The server does not sandbox tools from one another beyond what is described above.
A trusted tool runs as the backend's user inside its container. Trust only tools you would run on
that server yourself, and grant `exec` only to people you would give a shell.

## 10. Settings reference

| Variable | Default | |
|---|---|---|
| `DEVVY_COMPANY_SERVER` | | `1` turns company mode on (with `DEVVY_PUBLIC=0`). |
| `DEVVY_COMPANY_URL` | | The address people open (`https://…`; `http://localhost` for trying it out). |
| `DEVVY_COMPANY_SECRET_KEY` | | At least 32 bytes (base64 or text). Encrypts secrets; signs sign-in state. |
| `DEVVY_COMPANY_AUTH` | | `oidc` or `proxy`. |
| `DEVVY_COMPANY_NAME` | `Devvy` | Shown on the sign-in pages and in the apps. |
| `DEVVY_OIDC_ISSUER`, `DEVVY_OIDC_CLIENT_ID`, `DEVVY_OIDC_CLIENT_SECRET` | | OIDC (section 2). |
| `DEVVY_OIDC_SCOPES` | `openid email profile` | Must include `openid`. |
| `DEVVY_OIDC_GROUPS_CLAIM` | `groups` | The ID token claim with the person's groups. |
| `DEVVY_COMPANY_PROXY_USER_HEADER` / `_EMAIL_HEADER` / `_GROUPS_HEADER` | `X-Forwarded-User` / `-Email` / `-Groups` | Proxy mode (section 3). |
| `DEVVY_COMPANY_TRUSTED_PROXIES` | `127.0.0.1,::1` | Addresses or CIDR networks. |
| `DEVVY_COMPANY_ALLOWED_DOMAINS` | any | E-mail domains allowed to sign in. |
| `DEVVY_COMPANY_ADMINS` | | E-mails or `group:<name>`. |
| `DEVVY_COMPANY_ROLES` | | Path to roles.json (section 4). |
| `DEVVY_COMPANY_SESSION_HOURS` | `12` | Browser sessions. |
| `DEVVY_COMPANY_TOKEN_MINUTES` / `_TOKEN_MAX_DAYS` | `60` / `7` | App tokens and how long they can be refreshed. |
| `DEVVY_COMPANY_MAX_RUNS_PER_USER` / `_MAX_RUNS` | `2` / `16` | Runs at once. |
| `DEVVY_COMPANY_RUNS_PER_MINUTE` / `_REQUESTS_PER_MINUTE` | `30` / `600` | Per person. |
| `DEVVY_COMPANY_MAX_TIMEOUT_S` / `_MAX_MEMORY_MB` | `300` / `1024` | Caps on each run. |
| `DEVVY_COMPANY_MAX_UPLOAD_MB` | `100` | Request body limit. |
| `DEVVY_COMPANY_USER_QUOTA_MB` | `50` | Synced data per person. |
| `DEVVY_COMPANY_FILE_AREAS` | `media,pdf,office,ocr,image` | File tools served to signed-in people. |
| `DEVVY_COMPANY_PRIVATE_NETWORK` | `1` | HTTP client may reach internal addresses. |
| `DEVVY_COMPANY_ORIGINS` | | More allowed browser origins. |
| `DEVVY_COMPANY_DATA` | `<data dir>/company` | Where company.db lives. |
| `DEVVY_COMPANY_AUDIT_DAYS` | `180` | Audit log retention. |

Web app build: `VITE_COMPANY_SERVER=1` (with `VITE_HOSTED=1`). Edition: `companyServer`.

## 11. Known limits

- In VS Code, collections are kept in the editor's own storage and are not synced to the company
  server. Settings, favourites and recents are.
- Pinned and hidden tools are edition settings, not per person.
- The runtimes tools need must be in the backend image. Container backends need Docker on the host.
- One backend process. The limits are counted in that process, so do not run several replicas
  behind a load balancer.

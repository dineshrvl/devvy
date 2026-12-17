# Staging on the Contabo VM: website, app and backend

Everything runs on one VM, with free HTTPS certificates:

| Address | What |
|---|---|
| https://thedevvy.com | The website (`www.` redirects here) |
| https://app.thedevvy.com | The app. Its server tools call `/api` on the same address, so no cross-site set-up is needed. |
| https://api.thedevvy.com | The licence server only (`/api/licensing/*`): activation from the apps, the Razorpay webhook, the thank-you page. See `docs/payments.md`. |
| https://mcp.thedevvy.com/mcp | The hosted Claude connector (`backend/mcp_public.py`): Devvy's text tools for claude.ai, Claude Desktop and mobile. See `docs/design/claude-connector.md`. |

### DNS (Namecheap → Domain List → thedevvy.com → Advanced DNS)

1. Delete the existing parking records and the URL Redirect records for `@` and `www`.
2. Add these records. TTL can stay Automatic.

| Type | Host | Value |
|---|---|---|
| A Record | `@` | `169.58.149.42` |
| A Record | `www` | `169.58.149.42` |
| A Record | `app` | `169.58.149.42` |
| A Record | `api` | `169.58.149.42` |
| A Record | `mcp` | `169.58.149.42` |

Caddy requests the certificates by itself once these resolve, usually within minutes. Until then, browsers show a certificate error.

The `mcp` name also has to be in the VM's own Caddy (step 1b, `host-caddy.snippet`). Until its record exists, the deploy's check of the Claude connector is skipped with a note, so deploys keep working; once it resolves, the check runs and must pass. Do not put a WAF, bot or rate rule in front of `mcp.thedevvy.com`: every Claude user arrives from Anthropic's addresses, and the server sets its own limits.

Do not use free wildcard names such as sslip.io for HTTPS. Everyone shares their Let's Encrypt quota, which is usually used up.

Each push to `main` that changes `backend/`, `studio/`, `website/`, `marketplace/` or `deploy/` runs `.github/workflows/staging.yml` on the VM's own runner. Nothing runs on GitHub's machines, so it costs no Actions minutes and works even while the account has a billing lock. The runner runs `deploy/staging/deploy.sh`, which:
1. builds the website and the app in a Node container;
2. builds the backend image and runs the backend tests inside it, stopping here if any fail;
3. restarts the containers;
4. checks both public addresses: pages, real conversions, blocked routes.

To start it by hand: **Actions → Staging → Run workflow**. To check that the runner picks up jobs: **Actions → Runner check → Run workflow**.

What runs on the VM (`compose.yml`):
- **caddy** (`web.Dockerfile`): Caddy with the website and the app built in. It passes `/api/*` on the app's address to the backend.
  - It listens only on `127.0.0.1:8180`.
  - The VM's own Caddy, which also serves Tharam staging, handles HTTPS and passes our names to it (step 1b).
  - On a VM with nothing else on ports 80 and 443, add `-f deploy/staging/compose.standalone.yml` and it handles HTTPS itself.
- **mcp**: the hosted Claude connector (`backend/mcp_public.py`): the backend image plus Node.js and the runner (`mcp.Dockerfile`), with a different command.
  - Only Devvy's text tools, run with no network (its only network is internal, shared with Caddy), no file writes and no child processes; 30 s and 1 MB in, 150,000 characters out per call.
  - Limits per conversation (60 calls a minute, 1,000 a day) and for the whole server (4 runs at once, a queue of 32); change them with `DEVVY_MCP_*` in `/etc/devvy/staging.env`.
  - No arguments or results are logged; no access log.
- **backend**: the file tools only (`DEVVY_PUBLIC=1`, see `backend/public_guard.py`).
  - Every other route answers 404.
  - Uploads are limited to 100 MB and to 60 per address per hour.
  - It runs as a non-root user with a read-only filesystem, and is not reachable from outside except through Caddy.

## One-time set-up (about 15 minutes)

Your SSH key stays on your computer. Every step below runs on the VM, over your own SSH session.

### 1. Docker and the firewall

```bash
ssh root@169.58.149.42
```

```bash
apt-get update && apt-get -y upgrade
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp && ufw --force enable
```

### 1b. Add the Devvy names to the VM's Caddy

The VM's Caddy, installed directly on the machine, keeps serving `staging.tharam.store` unchanged. Add the block from `deploy/staging/host-caddy.snippet` to the end of its Caddyfile, then reload:

```bash
cat >> /etc/caddy/Caddyfile <<'EOF'

thedevvy.com, www.thedevvy.com, app.thedevvy.com, api.thedevvy.com, mcp.thedevvy.com {
	reverse_proxy 127.0.0.1:8180 {
		flush_interval -1
		transport http {
			read_timeout 15m
			write_timeout 15m
		}
	}
}
EOF
```

```bash
caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy
```

Set up before the Claude connector? Add `, mcp.thedevvy.com` to the end of that block's first line in `/etc/caddy/Caddyfile` (before the `{`), then validate and reload as above.

`reload` swaps the configuration without dropping Tharam's connections. Until the first deploy, the Devvy names answer *502 Bad Gateway*: that is normal.

Ubuntu and Debian already have `python3`, which the checks use. If `python3 --version` fails, install it with `apt-get install -y python3`.

### 2. A user for the runner

The runner must not run as root. It does need Docker, and anyone in the `docker` group can control the machine. That is fine on a VM used only for this, but do not put anything else on it.

```bash
adduser --disabled-password --gecos "" runner
usermod -aG docker runner
```

### 3. Settings (optional)

Leave this out to use the defaults. To change them, create the file:

```bash
mkdir -p /etc/devvy
cat > /etc/devvy/staging.env <<'EOF'
DEVVY_PUBLIC_MAX_UPLOAD_MB=100
DEVVY_PUBLIC_UPLOADS_PER_HOUR=60
# Limits for the backend container. Raise them on a bigger VM.
BACKEND_MEMORY=3g
BACKEND_CPUS=2
EOF
```

None of these are secret. Do not put passwords or keys in this file. The addresses are not set here; they are repository variables (see "Your own domain").

Usage stats (the dashboard at `https://thedevvy.com/stats.html` and the daily GitHub collector) need two secrets. They go in a separate file that only root and the runner can read; `deploy.sh` passes it to Docker Compose when it exists. See `docs/stats.md` for how to create the GitHub token.

```bash
cat > /etc/devvy/secrets.env <<'END'
DEVVY_STATS_TOKEN=<a long random value: openssl rand -hex 24>
GITHUB_STATS_TOKEN=<fine-grained token, this repository only, Administration: Read-only>
END
chown root:runner /etc/devvy/secrets.env && chmod 640 /etc/devvy/secrets.env
```

### 3b. Licence server and payments (secret, optional)

The `license` container serves `https://api.thedevvy.com/api/licensing/*` from the same image, running only
`backend/licensing/app.py`. Its secrets (licence signing key, Razorpay keys, SMTP password) go in a separate
file that only root can read, never in `staging.env` or the repository:

```bash
install -m 600 -o root -g root /dev/null /etc/devvy/license.env
nano /etc/devvy/license.env    # the variables are listed in docs/payments.md
```

Without the file the container still starts and answers 503. After editing it, run the deploy again
(**Actions → Staging → Run workflow**, or `deploy.sh --no-pull` on the VM): Compose sees the changed settings and
recreates only the `license` container. (`restart` alone does not reload the file.) Its data (licences, payments,
supporters) is in the `license_data` volume: back it up.

### 3c. Marketplace signing key (secret, optional)

The apps accept the list of marketplace plugins only when it is signed
([docs/design/marketplace-security.md](../../docs/design/marketplace-security.md#the-signing-key)). Make a key once, anywhere with Node.js:

```bash
node marketplace/build-index.mjs --keygen m1
```

Add the **public** key it prints to `studio/src/marketplace/keys.json` (`{"keys": {"m1": "..."}}`) and commit that. Put
the two secret lines in a file the runner can read, never in `staging.env` or the repository:

```bash
install -m 640 -o root -g runner /dev/null /etc/devvy/marketplace.env
nano /etc/devvy/marketplace.env    # DEVVY_MARKETPLACE_KEY_ID=m1 and DEVVY_MARKETPLACE_PRIVATE_KEY=...
```

Each deploy that rebuilds the website then checks the registry, signs the list and writes
`/marketplace/index.json` and `/marketplace/packages/` into the site. Without the file the deploy goes on and says so;
the Marketplace screen then shows that no list is available. Keep a copy of the key offline: losing it means a new key
and an app release before plugins can be listed again.

### 4. Register the runner with GitHub

1. Open **github.com/dineshrvl/devvy → Settings → Actions → Runners → New self-hosted runner**.
2. Pick **Linux** and the VM's architecture, usually x64. GitHub shows commands that contain a registration token, which is valid for one hour.
3. Run them as the `runner` user. The only change to GitHub's commands is the `config.sh` line, which gets a label and a name:

```bash
su - runner
mkdir actions-runner && cd actions-runner
# The two lines from GitHub's page: curl -o actions-runner-linux-x64-<version>.tar.gz -L <url>, then tar xzf ...
./config.sh --url https://github.com/dineshrvl/devvy --token <TOKEN FROM THE PAGE> \
  --labels devvy-staging --name contabo-staging --unattended
exit
```

4. Back as root, install it as a service so it survives reboots:

```bash
cd /home/runner/actions-runner
./svc.sh install runner
./svc.sh start
```

The runner then appears under **Settings → Actions → Runners** as *Idle*, with the label `devvy-staging`.

### 5. Protect the runner from pull requests

The repository is public, and a self-hosted runner runs whatever a workflow asks it to. This workflow never runs on pull requests. However, a pull request from a fork could add its own workflow that does.

Open **Settings → Actions → General → Fork pull request workflows from outside collaborators** and choose **Require approval for all outside collaborators**. Then approve only pull requests whose workflows you have read.

### 6. First deploy

The workflow starts from `main`, so it runs once these files reach `main`:
- this folder;
- `backend/Dockerfile`;
- `.github/workflows/staging.yml`.

After that, every merge deploys. **Actions → Staging → Run workflow** redeploys without a change.

The first deploy takes about 10 to 15 minutes, because the backend image installs LibreOffice and ffmpeg. Later deploys reuse those layers.

Check it yourself from anywhere:

```bash
python3 deploy/smoke.py https://app.thedevvy.com --site https://thedevvy.com
```

### 7. Accounts (optional)

Set the repository variables `SUPABASE_URL` and `SUPABASE_ANON_KEY` (both public values) and run the workflow. Without them, the app's sign-up explains that accounts are coming soon. The in-browser tools work either way.

## Deploying without GitHub Actions

`deploy/staging/deploy.sh` is what the workflow runs. You can also run it by hand on the VM:
1. Pulls `main`.
2. Builds the website and app in a Node container.
3. Restarts the containers.
4. Runs the checks.

Use it to deploy without GitHub, for example if the runner is down. Run it as root:

```bash
git clone https://github.com/dineshrvl/devvy.git /opt/devvy
```

```bash
/opt/devvy/deploy/staging/deploy.sh
```

Run the second command again for each later deploy.

## Pinned versions

Nothing upgrades by itself. Every version is fixed in the repository and changes only by a commit:

| What | Pinned in | To upgrade |
|---|---|---|
| Python | `backend/Dockerfile` (`python:3.11.18-slim-bookworm`) | Change the tag, then regenerate the lock |
| Python packages | `backend/requirements.lock` (exact `==` versions) | Raise the minimum in `requirements.txt`, run `backend/scripts/lock_requirements.sh`, deploy |
| Website and app packages | `studio/package-lock.json`, `website/package-lock.json` (installed with `npm ci`) | `npm install <pkg>@<version>` in that folder |
| Node | `deploy/staging/deploy.sh` (`node:22.23.5-bookworm`) | Change the tag |
| Caddy | `deploy/staging/web.Dockerfile` (`caddy:2.11.9-alpine`) | Change the tag |
| Workflow actions | `.github/workflows/*.yml` (`actions/checkout@v4.2.2`) | Change the version |
| System programs (ffmpeg, LibreOffice, qpdf, Tesseract) | Debian bookworm, from the pinned Python image | Only Debian's security fixes, and only when the backend image is rebuilt |

Deploys rebuild only what changed. If the website, app and backend are all unchanged, a deploy just restarts nothing and runs the checks. `FORCE=1 deploy/staging/deploy.sh` rebuilds everything.

## Day to day

| What | Command (on the VM) |
|---|---|
| Status | `docker compose -p devvy-staging ps` |
| Logs | `docker compose -p devvy-staging logs -f --tail 100 backend` |
| Restart | `docker compose -p devvy-staging restart backend` |
| Runner status | `systemctl status 'actions.runner.*'` |
| Disk used by Docker | `docker system df` |

## Other names

To serve other names, for example a separate staging domain:
1. Point their A records at the VM.
2. Set the repository variables `SITE_HOST`, `APP_HOST` (and `MCP_HOST` for the Claude connector) under **Settings → Secrets and variables → Actions → Variables**.
3. Run the workflow.

**Later, if you want Cloudflare in front:** host your DNS on Cloudflare and turn on its proxy (the orange cloud) for both names. Visitors then get the website and app from Cloudflare's cache near them, attack traffic stops at Cloudflare, and everything still deploys to this VM. Its free plan limits uploads through it to 100 MB, which matches the backend's limit.

## What is deliberately off

These are off in public mode, whatever the defaults are:
- **HTML to PDF and LaTeX:** both can make the server read its own files.
- **The HTTP proxy, scripts, Docker, cloud accounts, sign-in and the API docs.**

Turn on HTML to PDF and LaTeX only after they run in their own sandbox. Uploaded media still goes through ffmpeg, so keep the VM free of anything secret.

Media jobs are kept in memory, so the backend runs one process. A restart (every deploy) cancels conversions in progress.


## Claude connector (off by default)

The hosted Claude connector is not built or started until `DEVVY_MCP=1` is in `/etc/devvy/staging.env`. Turn it on only after the `mcp` DNS record exists and the VM's Caddy serves `mcp.thedevvy.com`. With it on, every deploy builds its image, tests it, and checks `https://$MCP_HOST/mcp`.

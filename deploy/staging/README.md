# Staging backend on the Contabo VM

Each push to `main` that changes `backend/` or `deploy/` runs `.github/workflows/backend-staging.yml`:

1. **test**: the backend tests run on GitHub's machines.
2. **deploy**: the runner on the VM builds the image and restarts the containers, then checks the public URL.
3. **public-check**: the same checks run again from GitHub's network, which is what a user on the internet sees.

You can also start it by hand: **Actions → Backend staging → Run workflow**.

What runs on the VM (`compose.yml`):
- **backend**: the file tools only (`DEVVY_PUBLIC=1`, see `backend/public_guard.py`).
  - Every other route answers 404.
  - Uploads are limited to 100 MB and to 60 per address per hour.
  - Runs as a non-root user with a read-only filesystem.
- **caddy**: HTTPS with a free Let's Encrypt certificate, on ports 80 and 443.

The public address is **https://169-58-149-42.sslip.io**. sslip.io turns that name into the IP address, so no DNS set-up is needed.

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
# Sites allowed to call the backend from a browser (comma-separated, no spaces).
CORS_ORIGINS=https://app.thedevvy.com,https://devvy-app.pages.dev
# The name Caddy gets a certificate for. Change it once api.thedevvy.com points here.
PUBLIC_HOST=169-58-149-42.sslip.io
DEVVY_PUBLIC_MAX_UPLOAD_MB=100
DEVVY_PUBLIC_UPLOADS_PER_HOUR=60
# Limits for the backend container. Raise them on a bigger VM.
BACKEND_MEMORY=3g
BACKEND_CPUS=2
EOF
```

None of these are secret. Do not put passwords or keys in this file.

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
- `.github/workflows/backend-staging.yml`.

After that, every merge deploys. **Actions → Backend staging → Run workflow** redeploys without a change.

The first build takes about 5 to 10 minutes, because it installs LibreOffice and ffmpeg. Later builds reuse those layers.

Check it yourself from anywhere:

```bash
python3 deploy/smoke.py https://169-58-149-42.sslip.io
```

### 7. Point the app at it

In the Cloudflare Pages project for the app, set `VITE_BACKEND_URL=https://169-58-149-42.sslip.io` and redeploy. The app's origin must be listed in `CORS_ORIGINS`.

## Day to day

| What | Command (on the VM) |
|---|---|
| Status | `docker compose -p devvy-staging ps` |
| Logs | `docker compose -p devvy-staging logs -f --tail 100 backend` |
| Restart | `docker compose -p devvy-staging restart backend` |
| Runner status | `systemctl status 'actions.runner.*'` |
| Disk used by Docker | `docker system df` |

**Using your own domain:**
1. Add an `A` record for `api.thedevvy.com` pointing to `169.58.149.42`.
2. Set `PUBLIC_HOST=api.thedevvy.com` in `/etc/devvy/staging.env`.
3. Set the repository variable `STAGING_URL=https://api.thedevvy.com` under **Settings → Secrets and variables → Actions → Variables**.
4. Run the workflow.

## What is deliberately off

These are off in public mode, whatever the defaults are:
- **HTML to PDF and LaTeX:** both can make the server read its own files.
- **The HTTP proxy, scripts, Docker, cloud accounts, sign-in and the API docs.**

Turn on HTML to PDF and LaTeX only after they run in their own sandbox. Uploaded media still goes through ffmpeg, so keep the VM free of anything secret.

Media jobs are kept in memory, so the backend runs one process. A restart (every deploy) cancels conversions in progress.

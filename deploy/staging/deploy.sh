#!/usr/bin/env bash
# Deploy staging straight from the VM, without GitHub Actions:
#   /opt/devvy/deploy/staging/deploy.sh            pull main, build, restart, check
#   /opt/devvy/deploy/staging/deploy.sh --no-pull  deploy the checkout as it is
# Builds the website and app inside a Node container, so the VM needs only Docker, git and python3.
# Addresses and limits: /etc/devvy/staging.env (SITE_HOST, APP_HOST, SUPABASE_URL, ...), all optional.
set -euo pipefail
cd "$(dirname "$0")/../.."
ENV_FILE=/etc/devvy/staging.env
if [ -f "$ENV_FILE" ]; then set -a; . "$ENV_FILE"; set +a; fi
export SITE_HOST="${SITE_HOST:-thedevvy.com}" APP_HOST="${APP_HOST:-app.thedevvy.com}"

if [ "${1:-}" != "--no-pull" ]; then
  git fetch --quiet origin main && git checkout --quiet main && git reset --quiet --hard origin/main
fi
echo "==> Deploying $(git log --oneline -1)"

echo "==> Building the website and the app"
docker run --rm -v "$PWD":/src -w /src \
  -e SITE_URL="https://$SITE_HOST" -e APP_URL="https://$APP_HOST" \
  -e SUPABASE_URL="${SUPABASE_URL:-}" -e SUPABASE_ANON_KEY="${SUPABASE_ANON_KEY:-}" \
  node:22-bookworm bash deploy/staging/build-web.sh

echo "==> Building and starting the containers"
ARGS=(-f deploy/staging/compose.yml)
[ -f "$ENV_FILE" ] && ARGS+=(--env-file "$ENV_FILE")
docker compose "${ARGS[@]}" build --pull
docker compose "${ARGS[@]}" up -d --remove-orphans
docker image prune -f >/dev/null

echo "==> Checking https://$APP_HOST and https://$SITE_HOST"
python3 deploy/smoke.py "https://$APP_HOST" --site "https://$SITE_HOST" --wait 240

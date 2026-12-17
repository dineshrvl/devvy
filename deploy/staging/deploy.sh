#!/usr/bin/env bash
# Deploy staging on the VM. The Staging workflow runs this on the self-hosted runner; it also works by hand:
#   /opt/devvy/deploy/staging/deploy.sh            pull main, build what changed, restart, check
#   /opt/devvy/deploy/staging/deploy.sh --no-pull  deploy the checkout as it is
#   FORCE=1 .../deploy.sh                          rebuild everything
#   CHECK=0 .../deploy.sh                          skip the public check at the end
# Needs only Docker, git and python3 on the VM: the website and app build in a Node container.
# Addresses and limits: /etc/devvy/staging.env (SITE_HOST, APP_HOST, MCP_HOST, SUPABASE_URL, ...), all optional.
#
# Only what changed is rebuilt. Each image is labelled with the git tree of the files it is made
# from; when the label matches, its build (and for the backend, its tests) is skipped.
# The web build (build-web.sh) runs the gates first: app type check and unit tests, licence check,
# and the VS Code extension's type check; a failure stops the deploy before anything is replaced.
set -euo pipefail
cd "$(dirname "$0")/../.."
ENV_FILE=/etc/devvy/staging.env
if [ -f "$ENV_FILE" ]; then set -a; . "$ENV_FILE"; set +a; fi
export SITE_HOST="${SITE_HOST:-thedevvy.com}" APP_HOST="${APP_HOST:-app.thedevvy.com}" MCP_HOST="${MCP_HOST:-mcp.thedevvy.com}"
NODE_IMAGE=node:22.23.5-bookworm
WEB_IMAGE=devvy-web:staging
BACKEND_IMAGE=devvy-backend:staging
BACKEND_NEXT=devvy-backend:staging-next
MCP_IMAGE=devvy-mcp:staging

if [ "${1:-}" != "--no-pull" ]; then
  git fetch --quiet origin main && git checkout --quiet main && git reset --quiet --hard origin/main
fi
echo "==> Deploying $(git log --oneline -1)"

# What each image is made from. Settings baked into the web build count too.
tree() { git rev-parse "HEAD:$1"; }
# The marketplace's signing key (docs/design/marketplace-security.md): made once with
#   node marketplace/build-index.mjs --keygen m1
# and kept here as DEVVY_MARKETPLACE_KEY_ID and DEVVY_MARKETPLACE_PRIVATE_KEY (root:runner, 640). Only its fingerprint is used below.
MARKET_FILE=/etc/devvy/marketplace.env
# No key yet: make one here, once, in the runner's own folder (mode 600). The private key never leaves this
# machine and is never printed; only the public key is shown, to be added to studio/src/marketplace/keys.json.
# A failure here only means the marketplace stays unsigned; the deploy goes on.
if [ ! -r "$MARKET_FILE" ]; then
  MARKET_FILE="$HOME/.devvy/marketplace.env"
  if [ ! -s "$MARKET_FILE" ]; then
    market_out=$(docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/src:ro -w /src "$NODE_IMAGE" node marketplace/build-index.mjs --keygen m1 2>/dev/null) || market_out=
    market_keys=$(printf '%s\n' "$market_out" | sed -n 's/^ *\(DEVVY_MARKETPLACE_\(KEY_ID\|PRIVATE_KEY\)=.*\)$/\1/p')
    if [ "$(printf '%s\n' "$market_keys" | grep -c .)" = 2 ]; then
      mkdir -p "$HOME/.devvy" && chmod 700 "$HOME/.devvy"
      ( umask 077; printf '%s\n' "$market_keys" > "$MARKET_FILE" )
      echo "==> Made a marketplace signing key (kept in $MARKET_FILE). Public key for studio/src/marketplace/keys.json, id m1:"
      printf '%s\n' "$market_out" | awk 'f && NF { print "    " $1; exit } /^Public key/ { f = 1 }'
    else
      echo "!! Could not make a marketplace signing key; the marketplace stays unsigned"
    fi
    unset market_out market_keys
  fi
fi
market_rev=none; [ -r "$MARKET_FILE" ] && market_rev=$(sha256sum "$MARKET_FILE" | cut -c1-16)
web_rev=$(printf '%s ' "$(tree marketplace)" "$market_rev" "$(tree studio)" "$(tree website)" "$(tree extension)" "$(tree deploy/staging/Caddyfile)" "$(tree deploy/staging/web.Dockerfile)" "$(tree deploy/staging/build-web.sh)" "$SITE_HOST" "$APP_HOST" "${SUPABASE_URL:-}" "${SUPABASE_ANON_KEY:-}" | sha256sum | cut -c1-16)
backend_rev=$(tree backend)
# The Claude connector's image is the backend image plus Node.js and the runner built from studio/.
mcp_rev=$(printf '%s ' "$backend_rev" "$(tree studio)" "$(tree deploy/staging/mcp.Dockerfile)" "$(tree deploy/staging/mcp.Dockerfile.dockerignore)" | sha256sum | cut -c1-16)
label() { docker image inspect "$1" --format '{{index .Config.Labels "devvy.rev"}}' 2>/dev/null || true; }
started=$SECONDS

if [ "${FORCE:-}" != 1 ] && [ "$(label $WEB_IMAGE)" = "$web_rev" ]; then
  echo "==> Website and app unchanged: skipping their build"
else
  echo "==> Gates, then building the website and the app"
  # npm's download cache lives on the VM between deploys, so npm ci does not fetch everything again.
  NPM_CACHE="${XDG_CACHE_HOME:-${HOME:-/tmp}/.cache}/devvy-npm"
  mkdir -p "$NPM_CACHE"
  # As the calling user, so the files it writes can be cleaned up by that user (the runner's checkout).
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/npm-cache \
    -v "$NPM_CACHE":/npm-cache -v "$PWD":/src -w /src \
    -e SITE_URL="https://$SITE_HOST" -e APP_URL="https://$APP_HOST" \
    -e SUPABASE_URL="${SUPABASE_URL:-}" -e SUPABASE_ANON_KEY="${SUPABASE_ANON_KEY:-}" \
    "$NODE_IMAGE" bash deploy/staging/build-web.sh
  # The marketplace: check the registry again, sign the list of plugins and put it, with the packages, on the
  # website. The key is given to this one container only, never to the build above (which runs npm packages).
  # Without a key the website has no list and the app says the marketplace is not available; the deploy goes on.
  if [ -r "$MARKET_FILE" ]; then
    echo "==> Signing the marketplace index"
    docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp --env-file "$MARKET_FILE" -v "$PWD":/src -w /src \
      "$NODE_IMAGE" node marketplace/build-index.mjs --out deploy/staging/web/site/marketplace --stats
  else
    echo "!! $MARKET_FILE missing or unreadable: the marketplace index is not signed, so the app shows no plugins (docs/design/marketplace-security.md)"
  fi
  docker build -q -f deploy/staging/web.Dockerfile --label "devvy.rev=$web_rev" -t "$WEB_IMAGE-next" deploy/staging >/dev/null
  echo "==> Checking the Caddyfile in the new image (a bad one stops here; the live site keeps running)"
  docker run --rm -e SITE_PREFIX="${SITE_PREFIX-http://}" -e SITE_HOST="$SITE_HOST" -e APP_HOST="$APP_HOST" -e MCP_HOST="$MCP_HOST" \
    -e MAX_BODY="${DEVVY_PUBLIC_MAX_UPLOAD_MB:-100}MB" "$WEB_IMAGE-next" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  docker tag "$WEB_IMAGE-next" "$WEB_IMAGE" && docker rmi -f "$WEB_IMAGE-next" >/dev/null
fi

if [ "${FORCE:-}" != 1 ] && [ "$(label $BACKEND_IMAGE)" = "$backend_rev" ]; then
  echo "==> Backend unchanged: skipping its build and tests"
else
  echo "==> Building the backend (unchanged layers come from Docker's cache)"
  docker build -q --label "devvy.rev=$backend_rev" -t "$BACKEND_NEXT" backend >/dev/null
  echo "==> Backend tests, in the image about to be deployed"
  docker run --rm --entrypoint python -e HOME=/tmp -e TMPDIR=/tmp -e DEVVY_PUBLIC=0 \
    -v "$PWD/backend/tests":/app/tests:ro \
    -v "$PWD/studio/src/toolpacks/fixtures":/studio/src/toolpacks/fixtures:ro \
    -v "$PWD/studio/src/access/fixtures":/studio/src/access/fixtures:ro "$BACKEND_NEXT" -m pytest -q -p no:cacheprovider tests
  docker tag "$BACKEND_NEXT" "$BACKEND_IMAGE" && docker rmi -f "$BACKEND_NEXT" >/dev/null
fi

# The Claude connector is off until the owner sets DEVVY_MCP=1 in /etc/devvy/staging.env (after the DNS record).
if [ "${DEVVY_MCP:-0}" != 1 ]; then
  echo "==> Claude connector off (DEVVY_MCP is not 1): not built or started"
elif [ "${FORCE:-}" != 1 ] && [ "$(label $MCP_IMAGE)" = "$mcp_rev" ]; then
  echo "==> Claude connector unchanged: skipping its build and tests"
else
  echo "==> Building the Claude connector (the backend image, Node.js and the runner)"
  docker build -q -f deploy/staging/mcp.Dockerfile --build-arg BACKEND_IMAGE="$BACKEND_IMAGE" --build-arg NODE_IMAGE="$NODE_IMAGE" \
    --label "devvy.rev=$mcp_rev" -t "$MCP_IMAGE-next" . >/dev/null
  echo "==> Claude connector tests, in the image about to be deployed (with the real runner)"
  docker run --rm --entrypoint python -e HOME=/tmp -e TMPDIR=/tmp -e DEVVY_PUBLIC=0 \
    -v "$PWD/backend/tests":/app/tests:ro "$MCP_IMAGE-next" -m pytest -q -p no:cacheprovider tests/test_mcp_public.py
  docker tag "$MCP_IMAGE-next" "$MCP_IMAGE" && docker rmi -f "$MCP_IMAGE-next" >/dev/null
fi

echo "==> Starting the containers (only changed ones restart)"
ARGS=(-f deploy/staging/compose.yml)
[ -f "$ENV_FILE" ] && ARGS+=(--env-file "$ENV_FILE")
[ "${DEVVY_MCP:-0}" = 1 ] && ARGS+=(--profile mcp)
# Secrets (the stats tokens, docs/stats.md) live apart from the settings, readable only by root and the runner.
SECRETS_FILE=/etc/devvy/secrets.env
[ -f "$SECRETS_FILE" ] && ARGS+=(--env-file "$SECRETS_FILE")
# The licence server's Razorpay keys (docs/payments.md). The runner must be able to read the file
# (root:runner, 640); if it cannot, deploy without it rather than fail.
LICENSE_FILE=/etc/devvy/license.env
if [ -e "$LICENSE_FILE" ] && [ ! -r "$LICENSE_FILE" ]; then
  echo "!! $LICENSE_FILE is not readable by $(id -un): the licence server starts without it. Fix: sudo chown root:$(id -gn) $LICENSE_FILE && sudo chmod 640 $LICENSE_FILE"
  export LICENSE_ENV_FILE=/dev/null
fi
# Compose does not notice a change inside an env file: pass a fingerprint of it, so new settings
# (setup-license.sh) restart the licence server. The fingerprint reveals nothing of the values.
if [ -r "$LICENSE_FILE" ]; then
  export LICENSE_ENV_REV=$(sha256sum "$LICENSE_FILE" | cut -c1-16)
  echo "==> Licence settings: $(grep -cE '^[A-Z_]+=.' "$LICENSE_FILE") set ($(grep -oE '^[A-Z_]+=.' "$LICENSE_FILE" | cut -d= -f1 | tr '\n' ' '))"
else echo "==> Licence settings: $LICENSE_FILE missing or unreadable"; fi
docker compose "${ARGS[@]}" up -d --no-build --remove-orphans
docker image prune -f >/dev/null

if [ "${CHECK:-1}" = 0 ]; then echo "==> Done in $((SECONDS - started)) s (public check skipped)"; exit 0; fi
echo "==> Checking https://$APP_HOST, https://$SITE_HOST and https://$MCP_HOST/mcp"
# The connector's check is skipped, with a note, until DNS for MCP_HOST exists (deploy/staging/README.md).
MCP_ARGS=(); [ "${DEVVY_MCP:-0}" = 1 ] && MCP_ARGS=(--mcp "https://$MCP_HOST/mcp")
python3 deploy/smoke.py "https://$APP_HOST" --site "https://$SITE_HOST" "${MCP_ARGS[@]}" --wait 240
echo "==> Done in $((SECONDS - started)) s"

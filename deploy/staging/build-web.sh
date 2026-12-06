#!/usr/bin/env bash
# Build the website and the hosted app into deploy/staging/web/{site,app}, ready for web.Dockerfile.
#   SITE_URL=https://169-58-149-42.sslip.io APP_URL=https://app.169-58-149-42.sslip.io deploy/staging/build-web.sh
# The app calls the backend on its own address (APP_URL/api), which Caddy passes to the backend.
# Optional: SUPABASE_URL and SUPABASE_ANON_KEY (public values) turn on accounts.
set -euo pipefail
: "${SITE_URL:?set SITE_URL}" "${APP_URL:?set APP_URL}"
root=$(cd "$(dirname "$0")/../.." && pwd)
out="$root/deploy/staging/web"
rm -rf "$out" && mkdir -p "$out"

(cd "$root/website" && npm ci --no-audit --no-fund && VITE_SITE_URL="$SITE_URL" VITE_APP_URL="$APP_URL" npm run build)
cp -r "$root/website/dist" "$out/site"

(cd "$root/studio" && npm ci --no-audit --no-fund && \
  VITE_HOSTED=1 VITE_SITE_URL="$SITE_URL" VITE_BACKEND_URL="$APP_URL" \
  VITE_SUPABASE_URL="${SUPABASE_URL:-}" VITE_SUPABASE_ANON_KEY="${SUPABASE_ANON_KEY:-}" npx vite build)
cp -r "$root/studio/dist" "$out/app"
rm -f "$out/site/_headers" "$out/app/_headers"   # Cloudflare's format; Caddy sets the headers instead
echo "Built: $(du -sh "$out/site" | cut -f1) website, $(du -sh "$out/app" | cut -f1) app in $out"

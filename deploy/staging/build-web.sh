#!/usr/bin/env bash
# Build the website and the hosted app into deploy/staging/web/{site,app}, ready for web.Dockerfile.
#   SITE_URL=https://thedevvy.com APP_URL=https://app.thedevvy.com deploy/staging/build-web.sh
# The app calls the backend on its own address (APP_URL/api), which Caddy passes to the backend.
# Optional: SUPABASE_URL and SUPABASE_ANON_KEY (public values) turn on accounts.
# Before the app is built, the gates run and stop the build on any failure: the app's type check
# (also src/legacy), its unit tests, the licence check of its dependencies (scripts/notices.mjs
# --check) and the VS Code extension's type check. GATES=0 skips them (a hand-run build only).
set -euo pipefail
: "${SITE_URL:?set SITE_URL}" "${APP_URL:?set APP_URL}"
root=$(cd "$(dirname "$0")/../.." && pwd)
out="$root/deploy/staging/web"
rm -rf "$out" && mkdir -p "$out"

(cd "$root/website" && npm ci --no-audit --no-fund && VITE_SITE_URL="$SITE_URL" VITE_APP_URL="$APP_URL" npm run build)
cp -r "$root/website/dist" "$out/site"

(cd "$root/studio" && npm ci --no-audit --no-fund)
if [ "${GATES:-1}" != 0 ]; then
  echo "==> Gates: type check, unit tests, licences (app); type check (VS Code extension)"
  (cd "$root/studio" && npx tsc --noEmit && npx tsc --noEmit -p tsconfig.legacy.json \
    && PERF_SLACK=4 npx vitest run --reporter=dot --testTimeout=60000 --hookTimeout=60000 --retry=2 && node scripts/notices.mjs --check)
  (cd "$root/extension" && npm ci --no-audit --no-fund && npx tsc --noEmit -p .)
fi
(cd "$root/studio" && \
  VITE_HOSTED=1 VITE_SITE_URL="$SITE_URL" VITE_BACKEND_URL="$APP_URL" \
  VITE_SUPABASE_URL="${SUPABASE_URL:-}" VITE_SUPABASE_ANON_KEY="${SUPABASE_ANON_KEY:-}" npx vite build)
(cd "$root/studio" && node scripts/perf/budget.mjs dist)  # the same load budget the extension publish checks
cp -r "$root/studio/dist" "$out/app"
rm -f "$out/site/_headers" "$out/app/_headers"   # Cloudflare's format; Caddy sets the headers instead
echo "Built: $(du -sh "$out/site" | cut -f1) website, $(du -sh "$out/app" | cut -f1) app in $out"

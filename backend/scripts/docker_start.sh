#!/bin/sh
# Container start: folders on the data volume, then one server process.
# One process on purpose: media jobs are kept in memory, so a second worker would not see them.
set -e
# Public mode is not baked into the image (the licence service shares it): the deployment says
# which it is. Refuse to start without an explicit choice rather than serve every route.
if [ -z "${DEVVY_PUBLIC+set}" ]; then
  echo "DEVVY_PUBLIC is not set. Set DEVVY_PUBLIC=1 for the public file-tool server (deploy/staging/compose.yml)," >&2
  echo "or DEVVY_PUBLIC=0 to serve every route (only where nobody else can reach it)." >&2
  exit 64
fi
mkdir -p "$HOME" "$TMPDIR" "$U2NET_HOME"
if [ "${DEVVY_COMPANY_SERVER:-}" = "1" ]; then
  # Company server: the real peer address must reach the app, because the reverse-proxy sign-in
  # header is believed only from DEVVY_COMPANY_TRUSTED_PROXIES (company/guard.py reads
  # X-Forwarded-For itself, from those addresses only). So uvicorn must not rewrite it.
  exec uvicorn server:app --host 0.0.0.0 --port 8000 --workers 1 --no-proxy-headers --timeout-keep-alive 75
fi
exec uvicorn server:app --host 0.0.0.0 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips='*' --timeout-keep-alive 75

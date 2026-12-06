#!/bin/sh
# Container start: folders on the data volume, a throwaway sign-in key, then one server process.
# One process on purpose: media jobs are kept in memory, so a second worker would not see them.
set -e
mkdir -p "$HOME" "$TMPDIR" "$U2NET_HOME"
# Nothing reachable in public mode signs tokens, but auth.py needs a key to start. Make one per
# start rather than store a secret in the image or the compose file.
if [ -z "$JWT_SECRET_KEY" ]; then
  JWT_SECRET_KEY=$(python -c 'import secrets; print(secrets.token_urlsafe(48))')
  export JWT_SECRET_KEY
fi
exec uvicorn server:app --host 0.0.0.0 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips='*' --timeout-keep-alive 75

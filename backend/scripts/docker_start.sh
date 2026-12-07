#!/bin/sh
# Container start: folders on the data volume, then one server process.
# One process on purpose: media jobs are kept in memory, so a second worker would not see them.
set -e
mkdir -p "$HOME" "$TMPDIR" "$U2NET_HOME"
exec uvicorn server:app --host 0.0.0.0 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips='*' --timeout-keep-alive 75

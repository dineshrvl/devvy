#!/bin/sh
# Start the backend for local development, with a local licence server so activation can
# be tried without the hosted one. Uses the development signing key in .license-dev.env.
# Not for production: the real private key lives only on the hosted licence server.
cd "$(dirname "$0")/.."
set -a
[ -f .license-dev.env ] && . ./.license-dev.env
set +a
export DEVVY_LICENSE_SERVER=1
export DEVVY_LICENSE_SERVER_URL=http://127.0.0.1:8001
export DEVVY_LICENSE_DB="$PWD/.dev-data/licenses.db"
export DEVVY_DATA_DIR="$PWD/.dev-data/app"
mkdir -p .dev-data/app
exec venv/bin/python launcher_desktop.py

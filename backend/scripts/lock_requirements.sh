#!/usr/bin/env bash
# Regenerate backend/requirements.lock after changing requirements.txt: installs requirements.txt in
# the same Python image the backend uses and records the exact versions that resolved.
# Upgrade a package on purpose by raising its minimum in requirements.txt and running this.
set -euo pipefail
cd "$(dirname "$0")/.."
IMAGE=$(sed -n 's/^FROM \(python:[^ ]*\).*/\1/p' Dockerfile)
{
  echo "# Exact versions the backend image installs (pip freeze of a working build)."
  echo "# Change requirements.txt, then regenerate this with backend/scripts/lock_requirements.sh."
  echo "# $IMAGE, $(uname -m)."
  docker run --rm -v "$PWD/requirements.txt":/r.txt:ro "$IMAGE" \
    sh -c 'pip install -q --root-user-action=ignore --disable-pip-version-check -r /r.txt && pip freeze'
} > requirements.lock.new
mv requirements.lock.new requirements.lock
echo "Wrote requirements.lock ($(grep -c '==' requirements.lock) packages). Build and test before committing."

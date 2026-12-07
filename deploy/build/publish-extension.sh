#!/usr/bin/env bash
# Publish out/devvy.vsix to the VS Code Marketplace (VSCE_PAT) and Open VSX (OVSX_PAT).
# Either token missing: that store is skipped with a notice. Runs the tools in the build image,
# where the extension's node_modules (vsce, ovsx) were installed by desktop.sh.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f out/devvy.vsix ] || { echo "No out/devvy.vsix to publish."; exit 1; }
run() { docker run --rm -v "$PWD":/src -e VSCE_PAT -e OVSX_PAT -w /src/extension devvy-desktop-builder bash -c "$1"; }
if [ -n "${VSCE_PAT:-}" ] && [ "${STORES:-both}" != openvsx ]; then
  echo "==> VS Code Marketplace"; run 'npx vsce publish --packagePath /src/out/devvy.vsix'
else echo "::notice::VSCE_PAT not set: skipped the VS Code Marketplace."; fi
if [ -n "${OVSX_PAT:-}" ] && [ "${STORES:-both}" != marketplace ]; then
  echo "==> Open VSX"
  # The namespace (the publisher name) must exist first. "Already exists" is fine; anything else is shown.
  run 'ns=$(node -p "require(\"./package.json\").publisher"); out=$(npx ovsx create-namespace "$ns" 2>&1) || echo "$out" | grep -qi "already" || { echo "$out"; exit 1; }; npx ovsx publish /src/out/devvy.vsix'
else echo "::notice::OVSX_PAT not set: skipped Open VSX."; fi

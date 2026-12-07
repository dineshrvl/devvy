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
elif [ "${STORES:-both}" = openvsx ]; then echo "Marketplace not asked for this run."
else echo "::notice::VSCE_PAT not set: skipped the VS Code Marketplace."; fi
if [ -n "${OVSX_PAT:-}" ] && [ "${STORES:-both}" != marketplace ]; then
  echo "==> Open VSX"
  # A token pasted with a space or line break is refused as invalid: drop whitespace. The length
  # (never the token) is printed, to spot a paste of the wrong thing or a cut-off one.
  OVSX_PAT=$(printf %s "$OVSX_PAT" | tr -d '[:space:]'); export OVSX_PAT
  echo "Token length: ${#OVSX_PAT}"
  # The namespace (the publisher name) must exist first. "Already exists" is fine; anything else is shown.
  run 'ns=$(node -p "require(\"./package.json\").publisher"); npx ovsx verify-pat "$ns" || true; out=$(npx ovsx create-namespace "$ns" 2>&1) || echo "$out" | grep -qi "already" || { echo "$out"; exit 1; }; npx ovsx publish /src/out/devvy.vsix'
elif [ "${STORES:-both}" = marketplace ]; then echo "Open VSX not asked for this run."
elif [ -n "${ACTIONS_ID_TOKEN_REQUEST_URL:-}" ] && [ "${OVSX_TRUSTED:-}" = 1 ]; then
  # Trusted publishing: no stored token; the job's short-lived GitHub OIDC token is exchanged at
  # publish time. Needs the extension already on Open VSX and this workflow registered for it at
  # open-vsx.org/user-settings/trusted-publishers, and ovsx 1.1 or later.
  echo "==> Open VSX (trusted publishing)"
  docker run --rm -v "$PWD":/src -e ACTIONS_ID_TOKEN_REQUEST_URL -e ACTIONS_ID_TOKEN_REQUEST_TOKEN -w /src/extension devvy-desktop-builder \
    bash -c 'npx --yes ovsx@^1.4 publish /src/out/devvy.vsix --trusted-publishing'
else echo "::notice::OVSX_PAT not set: skipped Open VSX."; fi

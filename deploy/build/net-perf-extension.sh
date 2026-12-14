#!/usr/bin/env bash
# The second VS Code extension, Dmeter (extension-net-perf/; formerly Devvy Perf): build it, and publish it to the
# VS Code Marketplace (VSCE_PAT) and Open VSX (OVSX_PAT, or trusted publishing) at the version in its
# package.json. A store that already has that version is skipped, so a run that does not bump the
# version publishes nothing and still succeeds. Runs the tools in the build image, like
# publish-extension.sh.
#   net-perf-extension.sh build     -> out/devvy-net-perf.vsix
#   net-perf-extension.sh publish   (STORES: both, marketplace or openvsx)
set -euo pipefail
cd "$(dirname "$0")/../.."
DIR=extension-net-perf
VSIX=out/devvy-net-perf.vsix
IMAGE=devvy-desktop-builder
uid=$(id -u); gid=$(id -g)
run() { docker run --rm -v "$PWD":/src -e VSCE_PAT -e OVSX_PAT -w /src/$DIR "$IMAGE" bash -c "$1"; }

field() { python3 -c "import json,sys;print(json.load(open('$DIR/package.json'))[sys.argv[1]])" "$1"; }
publisher=$(field publisher); name=$(field name); version=$(field version)
id="$publisher.$name"

case "${1:-}" in
  build)
    echo "==> $id $version (.vsix)"
    run "set -e; npm ci --no-audit --no-fund --loglevel=error; npm test; npm run package; chown -R $uid:$gid /src/$DIR"
    mkdir -p out && cp "$DIR/devvy-net-perf.vsix" "$VSIX"
    ls -l "$VSIX"
    ;;
  publish)
    [ -f "$VSIX" ] || { echo "No $VSIX to publish."; exit 1; }
    stores=${STORES:-both}
    # The Marketplace: is this version listed already? (vsce show fails for an extension it does not know yet.)
    if [ "$stores" != openvsx ]; then
      if run "npx vsce show $id --json 2>/dev/null" | python3 -c "import json,sys
try: sys.exit(0 if any(v.get('version') == sys.argv[1] for v in json.load(sys.stdin).get('versions', [])) else 1)
except Exception: sys.exit(1)" "$version"; then
        echo "::notice::$id $version is already on the Marketplace: skipped."
      elif [ -n "${VSCE_PAT:-}" ]; then
        echo "==> VS Code Marketplace: $id $version"; run "npx vsce publish --packagePath /src/$VSIX"
      else echo "::notice::VSCE_PAT not set: skipped the VS Code Marketplace for $id."; fi
    fi
    if [ "$stores" != marketplace ]; then
      if curl -sf -o /dev/null "https://open-vsx.org/api/$publisher/$name/$version"; then
        echo "::notice::$id $version is already on Open VSX: skipped."
      elif [ -n "${OVSX_PAT:-}" ]; then
        echo "==> Open VSX: $id $version"
        OVSX_PAT=$(printf %s "$OVSX_PAT" | tr -d '[:space:]'); export OVSX_PAT
        run "npx ovsx publish /src/$VSIX"
      elif [ -n "${ACTIONS_ID_TOKEN_REQUEST_URL:-}" ] && [ "${OVSX_TRUSTED:-}" = 1 ]; then
        # Trusted publishing: needs this extension registered for this workflow at open-vsx.org.
        echo "==> Open VSX (trusted publishing): $id $version"
        docker run --rm -v "$PWD":/src -e ACTIONS_ID_TOKEN_REQUEST_URL -e ACTIONS_ID_TOKEN_REQUEST_TOKEN -w /src/$DIR "$IMAGE" \
          bash -c "npx --yes ovsx@^1.4 publish /src/$VSIX --trusted-publishing"
      else echo "::notice::OVSX_PAT not set: skipped Open VSX for $id."; fi
    fi
    ;;
  *) echo "usage: $0 build|publish"; exit 2 ;;
esac

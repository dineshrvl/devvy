#!/usr/bin/env bash
# Build the macOS desktop app (.dmg) with its engine, on a Mac. Releases are built by
# .github/workflows/desktop.yml on GitHub's Macs; this is for testing on your own Mac. One command:
#
#   deploy/build/build-mac.sh
#
# Only the engine (what the VS Code extension downloads), published so the extension can set it up
# on Macs:
#
#   deploy/build/build-mac.sh --engine --upload
#
# --upload needs the GitHub CLI signed in with write access to the repository (gh auth login). It puts
# the engine zip and engine-macos.json in the "engine-macos" release (a prerelease, never "latest");
# every release built on the VM (desktop-vm.yml) lists that engine in its engine.json.
#
# Needs: Xcode Command Line Tools (the script asks for them) and Homebrew (https://brew.sh).
# Installs if missing: Python 3.13, Node 22, Rust. Takes 10-20 minutes the first time.
# Result: out/Devvy-Studio_<arch>.dmg and out/devvy-engine-<version>-macos-<arch>.zip
#
# The app is not signed yet. To install the .dmg the way a user would, see docs/testing-desktop.md.
set -euo pipefail
cd "$(dirname "$0")/../.."
ENGINE_ONLY=0 UPLOAD=0
for a in "$@"; do
  case "$a" in
    --engine) ENGINE_ONLY=1 ;;
    --upload) UPLOAD=1 ;;
    *) echo "Unknown option: $a (use --engine and/or --upload)"; exit 2 ;;
  esac
done
ROOT=$PWD
say() { printf '\n==> %s\n' "$*"; }

[ "$(uname)" = Darwin ] || { echo "This script is for macOS."; exit 1; }
xcode-select -p >/dev/null 2>&1 || { echo "Installing the Xcode Command Line Tools: finish the dialog, then run this again."; xcode-select --install; exit 1; }
command -v brew >/dev/null || { echo "Homebrew is needed: https://brew.sh (one command), then run this again."; exit 1; }

say "Tools"
# The engine is built on a standalone Python from uv, not Homebrew's: Homebrew's Python links
# Homebrew libraries (libintl) that users' Macs do not have, and the engine then fails to start.
command -v uv >/dev/null || brew install uv
command -v node >/dev/null || brew install node@22
# pikepdf (PDF tools) ships wheels only for recent macOS; on older versions pip builds it from
# source, which needs the qpdf library and its headers.
brew list qpdf >/dev/null 2>&1 || brew install qpdf
command -v pkg-config >/dev/null || brew install pkg-config
BREW=$(brew --prefix)
export CPATH="$BREW/include${CPATH:+:$CPATH}" LIBRARY_PATH="$BREW/lib${LIBRARY_PATH:+:$LIBRARY_PATH}"
export PKG_CONFIG_PATH="$BREW/lib/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
if [ "$ENGINE_ONLY" = 0 ] && ! command -v cargo >/dev/null; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
  . "$HOME/.cargo/env"
fi
ARCH=$(uname -m); [ "$ARCH" = arm64 ] && PLAT=macos-arm64 DMG=aarch64 || PLAT=macos-x64 DMG=x64
VERSION=$(python3 -c "import json;print(json.load(open('studio/src-tauri/tauri.conf.json'))['version'])")
mkdir -p out

say "Engine ($PLAT)"
cd backend
rm -rf .venv-build
uv venv --seed --python 3.13 --python-preference only-managed .venv-build
. .venv-build/bin/activate
python -c "import sys; print('Python', sys.version.split()[0], sys.prefix)"
pip install -q --upgrade pip
pip install -q -r requirements-engine.lock
rm -rf dist build
pyinstaller engine.spec --noconfirm
# Nothing in the engine may link Homebrew: it would start here and fail on users' Macs.
bad=$(find dist/devvy-engine -type f \( -name '*.dylib' -o -name '*.so' -o -perm -u+x \) -exec otool -L {} + 2>/dev/null | grep -E '/opt/homebrew|/usr/local/(opt|Cellar)' || true)
[ -z "$bad" ] || { echo "The engine links Homebrew libraries:"; echo "$bad"; exit 1; }
python scripts/engine_smoke.py dist/devvy-engine/devvy-engine
deactivate
# The workflow runner for scheduled workflows sits next to the engine (docs/workflows-scheduling.md).
(cd "$ROOT/studio" && npm ci --no-audit --no-fund --loglevel=error && npm run build:runner)
cp "$ROOT/studio/dist-runner/runner.mjs" dist/devvy-engine/runner.mjs
(cd dist && rm -f "$ROOT/out/devvy-engine-$VERSION-$PLAT.zip" && ditto -c -k --keepParent devvy-engine "$ROOT/out/devvy-engine-$VERSION-$PLAT.zip")
cd "$ROOT"

if [ "$UPLOAD" = 1 ]; then
  say "Upload the engine to the engine-macos release"
  command -v gh >/dev/null || brew install gh
  gh auth status >/dev/null 2>&1 || { echo "Sign in first: gh auth login"; exit 1; }
  REPO=dineshrvl/devvy TAG=engine-macos ZIP="out/devvy-engine-$VERSION-$PLAT.zip"
  if ! gh release view "$TAG" -R "$REPO" >/dev/null 2>&1; then
    gh release create "$TAG" -R "$REPO" --prerelease --latest=false --target main \
      --title "Devvy engine for macOS" \
      --notes "The macOS engines the VS Code extension downloads, built on a Mac (deploy/build/build-mac.sh --engine --upload). Every release built on the VM lists them in its engine.json."
  fi
  gh release upload "$TAG" -R "$REPO" --clobber "$ZIP"
  # The list of engines in this release: every macOS zip it holds, with its checksum.
  rm -rf out/engine-macos && mkdir -p out/engine-macos
  gh release download "$TAG" -R "$REPO" -p 'devvy-engine-*-macos-*.zip' -D out/engine-macos
  python3.13 deploy/build/engine_macos_list.py "$REPO" "$TAG" out/engine-macos
  gh release upload "$TAG" -R "$REPO" --clobber out/engine-macos/engine-macos.json
  echo "Uploaded. The next release built on the VM lists it (Actions > Desktop (VM) > Run workflow publishes one now)."
fi
[ "$ENGINE_ONLY" = 1 ] && { say "Done"; ls -lh out; exit 0; }

say "App"
rm -rf studio/src-tauri/engine/devvy-engine
cp -R backend/dist/devvy-engine studio/src-tauri/engine/devvy-engine
cd studio
npx tauri build --bundles dmg
cd "$ROOT"
rm -rf studio/src-tauri/engine/devvy-engine
cp "$(ls -t studio/src-tauri/target/release/bundle/dmg/*.dmg | head -1)" "out/Devvy-Studio_$DMG.dmg"

say "Done"
ls -lh out
echo
echo "Open out/Devvy-Studio_$DMG.dmg to install. Test steps: docs/testing-desktop.md"

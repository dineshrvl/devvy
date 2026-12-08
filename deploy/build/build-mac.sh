#!/usr/bin/env bash
# Build the macOS desktop app (.dmg) with its engine, on a Mac. Releases are built by
# .github/workflows/desktop.yml on GitHub's Macs; this is for testing on your own Mac. One command:
#
#   deploy/build/build-mac.sh
#
# Needs: Xcode Command Line Tools (the script asks for them) and Homebrew (https://brew.sh).
# Installs if missing: Python 3.13, Node 22, Rust. Takes 10-20 minutes the first time.
# Result: out/Devvy-Studio_<arch>.dmg and out/devvy-engine-<version>-macos-<arch>.zip
#
# The app is not signed yet. To install the .dmg the way a user would, see docs/testing-desktop.md.
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT=$PWD
say() { printf '\n==> %s\n' "$*"; }

[ "$(uname)" = Darwin ] || { echo "This script is for macOS."; exit 1; }
xcode-select -p >/dev/null 2>&1 || { echo "Installing the Xcode Command Line Tools: finish the dialog, then run this again."; xcode-select --install; exit 1; }
command -v brew >/dev/null || { echo "Homebrew is needed: https://brew.sh (one command), then run this again."; exit 1; }

say "Tools"
command -v python3.13 >/dev/null || brew install python@3.13
command -v node >/dev/null || brew install node@22
# pikepdf (PDF tools) ships wheels only for recent macOS; on older versions pip builds it from
# source, which needs the qpdf library and its headers.
brew list qpdf >/dev/null 2>&1 || brew install qpdf
command -v pkg-config >/dev/null || brew install pkg-config
BREW=$(brew --prefix)
export CPATH="$BREW/include${CPATH:+:$CPATH}" LIBRARY_PATH="$BREW/lib${LIBRARY_PATH:+:$LIBRARY_PATH}"
export PKG_CONFIG_PATH="$BREW/lib/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
if ! command -v cargo >/dev/null; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
  . "$HOME/.cargo/env"
fi
ARCH=$(uname -m); [ "$ARCH" = arm64 ] && PLAT=macos-arm64 DMG=aarch64 || PLAT=macos-x64 DMG=x64
VERSION=$(python3.13 -c "import json;print(json.load(open('studio/src-tauri/tauri.conf.json'))['version'])")
mkdir -p out

say "Engine ($PLAT)"
cd backend
python3.13 -m venv .venv-build
. .venv-build/bin/activate
pip install -q --upgrade pip
pip install -q -r requirements-engine.lock
rm -rf dist build
pyinstaller engine.spec --noconfirm
python scripts/engine_smoke.py dist/devvy-engine/devvy-engine
deactivate
# The workflow runner for scheduled workflows sits next to the engine (docs/workflows-scheduling.md).
(cd "$ROOT/studio" && npm ci --no-audit --no-fund --loglevel=error && npm run build:runner)
cp "$ROOT/studio/dist-runner/runner.mjs" dist/devvy-engine/runner.mjs
(cd dist && rm -f "$ROOT/out/devvy-engine-$VERSION-$PLAT.zip" && ditto -c -k --keepParent devvy-engine "$ROOT/out/devvy-engine-$VERSION-$PLAT.zip")
cd "$ROOT"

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

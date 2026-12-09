#!/usr/bin/env bash
# Build the desktop app and the engine on a Linux machine with Docker. A fallback: releases are built
# on GitHub's machines (.github/workflows/desktop.yml), which is faster and also builds macOS.
#   - engine for Linux (python:3.13 on Debian bullseye, so it runs on older glibc too)
#   - engine for Windows (Windows Python under Wine, tobix/pywine)
#   - the Windows installer (.exe, cross-compiled) and the Linux package (.deb), each with
#     its engine inside
# Results go to out/ with stable names, plus engine.json (the manifest the VS Code extension reads).
# macOS needs a Mac: scripts/build-mac.sh.
#
#   deploy/build/desktop.sh            build all
#   ONLY=windows deploy/build/desktop.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT=$PWD
OUT=$ROOT/out
CACHE=${XDG_CACHE_HOME:-${HOME:-/tmp}/.cache}/devvy-build
mkdir -p "$OUT" "$CACHE"/{pip-linux,pip-win,cargo-registry,xwin,npm,target}
VERSION=$(python3 -c "import json;print(json.load(open('studio/src-tauri/tauri.conf.json'))['version'])")
ONLY=${ONLY:-all}
want() { [ "$ONLY" = all ] || [ "$ONLY" = "$1" ]; }
uid=$(id -u); gid=$(id -g)
t0=$SECONDS
# Containers write as root: hand everything back to this user however the build ends.
trap 'docker run --rm -v "$ROOT":/w alpine:3.20 chown -R "$uid:$gid" /w >/dev/null 2>&1 || true' EXIT

engine_linux() {
  echo "==> Engine for Linux"
  rm -rf backend/dist-linux
  docker run --rm -v "$ROOT/backend":/src -v "$CACHE/pip-linux":/root/.cache/pip -w /src python:3.13.6-bullseye bash -c '
    set -e
    python -m pip install -q -r requirements-engine.lock
    pyinstaller engine.spec --noconfirm --distpath dist-linux --workpath /tmp/build
    python scripts/engine_smoke.py dist-linux/devvy-engine/devvy-engine
    chown -R '"$uid:$gid"' dist-linux'
}

# A built engine is kept per version of what goes into it (the same files as desktop.yml's engine
# cache), so a rebuild that changes only the app, the website or the licence server's other parts
# skips the slow Wine step.
engine_inputs() {
  git ls-files -s backend/requirements-engine.lock backend/engine.spec backend/version.json backend/scripts/engine_smoke.py \
    backend/studio backend/connectors backend/licensing backend/services backend/scheduling \
    $(git ls-files 'backend/*.py' | grep -v '^backend/.*/') | sha256sum | cut -c1-16
}
engine_cached() { # dist-dir platform builder
  local key; key=$(engine_inputs 2>/dev/null || echo none)
  local keep="$CACHE/engine/$2-$key"
  if [ "$key" != none ] && [ -d "$keep/devvy-engine" ]; then
    echo "==> Engine for $2: reusing the build of backend $key"
    rm -rf "backend/$1"; mkdir -p "backend/$1"; cp -a "$keep/devvy-engine" "backend/$1/"
    return
  fi
  "$3"
  if [ "$key" != none ]; then
    rm -rf "$CACHE/engine/$2-"*; mkdir -p "$keep"; cp -a "backend/$1/devvy-engine" "$keep/"
  fi
}

# Windows Python with the engine's packages already installed, as a local image named after the
# package list: installing them under Wine is most of the build, so it happens only when the list
# (requirements-engine.lock) or the base image changes. PyInstaller's work folder is kept too.
win_deps_image() {
  local tag; tag=$(cat backend/requirements-engine.lock | sha256sum | cut -c1-12)
  WIN_IMAGE="devvy-pywine-deps:$tag"
  docker image inspect "$WIN_IMAGE" >/dev/null 2>&1 && return
  echo "==> Windows Python packages (once per package list)"
  local c="devvy-pywine-deps-$$"
  docker rm -f "$c" >/dev/null 2>&1 || true
  docker run --name "$c" -v "$ROOT/backend/requirements-engine.lock":/req.txt:ro -v "$CACHE/pip-win":/root/.cache/pip tobix/pywine:3.13 bash -c '
    set -e; export WINEDEBUG=-all
    wine python -m pip install -q -r /req.txt'
  docker commit "$c" "$WIN_IMAGE" >/dev/null && docker rm "$c" >/dev/null
  # Older package lists are not needed any more.
  docker images --format '{{.Repository}}:{{.Tag}}' devvy-pywine-deps | grep -v ":$tag$" | xargs -r docker rmi >/dev/null 2>&1 || true
}

engine_windows() {
  echo "==> Engine for Windows (Windows Python under Wine)"
  rm -rf backend/dist-win
  win_deps_image
  mkdir -p "$CACHE/pyi-win"
  docker run --rm -v "$ROOT/backend":/src -v "$CACHE/pyi-win":/pyiwork -w /src "$WIN_IMAGE" bash -c '
    set -e
    export WINEDEBUG=-all
    wine pyinstaller engine.spec --noconfirm --distpath dist-win --workpath Z:/pyiwork
    test -f dist-win/devvy-engine/devvy-engine.exe
    wine dist-win/devvy-engine/devvy-engine.exe --version
    chown -R '"$uid:$gid"' dist-win'
}

# The workflow runner (studio: npm run build:runner), one file that scheduled workflows run with
# Node. It ships inside the engine folder, so both the app and the engine zip (VS Code) have it.
runner_js() {
  [ -f studio/dist-runner/runner.mjs ] && [ -n "${RUNNER_BUILT:-}" ] && return
  echo "==> Workflow runner (runner.mjs)"
  docker build -q -t devvy-desktop-builder -f deploy/build/Dockerfile.desktop deploy/build >/dev/null
  docker run --rm -v "$ROOT":/src -v "$CACHE/npm":/root/.npm -w /src/studio devvy-desktop-builder bash -c "
    set -e
    npm ci --no-audit --no-fund --loglevel=error
    npm run build:runner
    chown -R $uid:$gid /src/studio/node_modules /src/studio/dist-runner"
  RUNNER_BUILT=1
}
add_runner() { # dist-dir
  runner_js
  cp studio/dist-runner/runner.mjs "backend/$1/devvy-engine/runner.mjs"
}

zip_engine() { # dir platform
  local name="devvy-engine-$VERSION-$2.zip"
  rm -f "$OUT/$name"
  # Python's zipfile, not zip(1): the VM may not have zip. Keeps the executable bit.
  python3 - "backend/$1" "$OUT/$name" <<'PY'
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for root, _, files in os.walk(os.path.join(src, "devvy-engine")):
        for f in files:
            p = os.path.join(root, f)
            z.write(p, os.path.relpath(p, src))
PY
  echo "$name"
}

app() { # platform engine-dir
  echo "==> Desktop app for $1"
  docker build -q -t devvy-desktop-builder -f deploy/build/Dockerfile.desktop deploy/build >/dev/null
  rm -rf studio/src-tauri/engine/devvy-engine
  cp -r "backend/$2/devvy-engine" studio/src-tauri/engine/devvy-engine
  local args
  if [ "$1" = windows-x64 ]; then
    args="--runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis"
  else
    args="--bundles deb"  # AppImage: linuxdeploy fails in Docker; later
  fi
  docker run --rm -v "$ROOT":/src -v "$CACHE/cargo-registry":/usr/local/cargo/registry -v "$CACHE/xwin":/cache/xwin \
    -v "$CACHE/npm":/root/.npm -v "$CACHE/target":/src/studio/src-tauri/target -w /src/studio \
    -e APPIMAGE_EXTRACT_AND_RUN=1 devvy-desktop-builder bash -c "
      set -e
      npm ci --no-audit --no-fund --loglevel=error
      npx tauri build $args
      chown -R $uid:$gid /src/studio/node_modules /src/studio/dist /src/studio/src-tauri/engine"
  rm -rf studio/src-tauri/engine/devvy-engine
  local b=$CACHE/target
  if [ "$1" = windows-x64 ]; then
    cp "$(ls -t $b/x86_64-pc-windows-msvc/release/bundle/nsis/*.exe | head -1)" "$OUT/Devvy-Studio_x64-setup.exe"
  else
    cp "$(ls -t $b/release/bundle/deb/*.deb | head -1)" "$OUT/Devvy-Studio_amd64.deb"
  fi
}

vsix() {
  echo "==> VS Code extension (.vsix)"
  docker build -q -t devvy-desktop-builder -f deploy/build/Dockerfile.desktop deploy/build >/dev/null
  # EXT_VERSION (set by the release workflow) gives each published build its own extension version.
  docker run --rm -v "$ROOT":/src -v "$CACHE/npm":/root/.npm -e EXT_VERSION="${EXT_VERSION:-}" -w /src devvy-desktop-builder bash -c '
    set -e
    (cd studio && npm ci --no-audit --no-fund --loglevel=error)
    cd extension && npm ci --no-audit --no-fund --loglevel=error
    if [ -n "$EXT_VERSION" ]; then npm pkg set version="$EXT_VERSION"; fi
    npm run package'"
    chown -R $uid:$gid /src/studio/node_modules /src/extension
    if [ -d /src/studio/dist ]; then chown -R $uid:$gid /src/studio/dist; fi"
  cp extension/devvy.vsix "$OUT/devvy.vsix"
}

manifest() {
  echo "==> Checksums and engine.json"
  python3 - "$OUT" "$VERSION" "${RELEASE_BASE:-https://github.com/dineshrvl/devvy/releases/latest/download}" <<'PY'
import glob, hashlib, json, os, sys
out, version, base = sys.argv[1:4]
sums, assets = [], {}
for f in sorted(glob.glob(os.path.join(out, "*"))):
    n = os.path.basename(f)
    if n in ("engine.json", "SHA256SUMS.txt"):
        continue
    h = hashlib.sha256(open(f, "rb").read()).hexdigest()
    sums.append(f"{h}  {n}")
    if n.startswith("devvy-engine-") and n.endswith(".zip"):
        platform = n[:-4].split("-", 3)[3]
        assets[platform] = {"url": f"{base}/{n}", "sha256": h, "size": os.path.getsize(f)}
# macOS engines are built on a Mac (build-mac.sh --engine --upload) into the engine-macos release.
# List them too, unless this build made its own, when they are of this version.
try:
    import urllib.request
    mac = "https://github.com/dineshrvl/devvy/releases/download/engine-macos/"
    with urllib.request.urlopen(mac + "engine-macos.json", timeout=30) as r:
        for platform, a in json.load(r).get("assets", {}).items():
            if platform.startswith("macos-") and platform not in assets and a.get("version") == version \
                    and str(a.get("url", "")).startswith(mac):
                assets[platform] = {"url": a["url"], "sha256": a["sha256"], "size": a.get("size")}
                print(f"listing the macOS engine for {platform} from the engine-macos release")
except Exception as e:
    print(f"no macOS engines listed ({e})")
open(os.path.join(out, "SHA256SUMS.txt"), "w").write("\n".join(sums) + "\n")
json.dump({"version": version, "assets": assets}, open(os.path.join(out, "engine.json"), "w"), indent=2)
print("\n".join(sums))
PY
}

# Windows first: it is what most people download.
if want windows; then engine_cached dist-win windows-x64 engine_windows; add_runner dist-win; zip_engine dist-win windows-x64; app windows-x64 dist-win; fi
if want linux; then engine_cached dist-linux linux-x64 engine_linux; add_runner dist-linux; zip_engine dist-linux linux-x64; app linux-x64 dist-linux; fi
if want vsix || [ "$ONLY" = all ]; then vsix; fi
manifest
echo "==> Done in $((SECONDS - t0)) s"; ls -la "$OUT"

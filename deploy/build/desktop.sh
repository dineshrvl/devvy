#!/usr/bin/env bash
# Build the desktop app and the engine on a Linux machine with Docker. A fallback: releases are built
# on GitHub's machines (.github/workflows/desktop.yml), which is faster and also builds macOS.
#   - engine for Linux (python:3.13 on Debian bullseye, so it runs on older glibc too)
#   - engine for Windows (Windows Python under Wine, tobix/pywine)
#   - the Windows installer (.exe, cross-compiled) and the Linux package (.deb), each with
#     its engine inside
#   - the VS Code extension (.vsix), and for Claude: devvy.mcpb (the Claude Desktop extension) and
#     devvy-skills.zip (the skills for claude.ai), both a few seconds (integrations/)
# Results go to out/ with stable names, plus engine.json (the manifest the VS Code extension reads).
# macOS needs a Mac: scripts/build-mac.sh.
#
#   deploy/build/desktop.sh            build all
#   ONLY=windows deploy/build/desktop.sh
#
# Speed (a release that changes backend or studio code, not the package lists: about 10-12 min):
#   - The engine is two layers (docs/engine.md, "Layers"). The base (Python and the packages, the
#     slow PyInstaller step, most of an hour under Wine) is kept per key: the package list, the
#     base's build files and the modules our code imports. Our own code is the app layer, copied in
#     every build (seconds), then the engine is checked (scripts/engine_smoke.py, under Wine too).
#   - The web app is built once (npm ci, npm run build, the workflow runner) for both apps; Tauri
#     builds with it instead of building it again. The extension builds its own copy (relative
#     paths, for webviews) from the same node_modules.
#   - Two lanes at a time, no more: the VM also serves the website. Build containers get half the
#     usual CPU weight (--cpu-shares 512), so the website wins when both need the CPU.
#       lane 1: web app                     then Windows engine zip, Windows installer
#       lane 2: Windows engine, Linux engine then Linux engine zip, Linux package, .vsix, Claude
#   - Each step's time is printed at the end.
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT=$PWD
OUT=$ROOT/out
CACHE=${XDG_CACHE_HOME:-${HOME:-/tmp}/.cache}/devvy-build
mkdir -p "$OUT" "$CACHE"/{pip-linux,pip-win,cargo-registry,xwin,npm,target,engine}
VERSION=$(python3 -c "import json;print(json.load(open('studio/src-tauri/tauri.conf.json'))['version'])")
ONLY=${ONLY:-all}
# SMOKE_WINDOWS=0 checks the Windows engine with --version only, if the full check misbehaves under Wine.
SMOKE_WINDOWS=${SMOKE_WINDOWS:-1}
want() { [ "$ONLY" = all ] || [ "$ONLY" = "$1" ]; }
uid=$(id -u); gid=$(id -g)
t0=$SECONDS
PY_IMAGE=python:3.13.6-bullseye
LOW=(--cpu-shares 512)
TIMES=$(mktemp); LOGS=$(mktemp -d)
# Containers write as root: hand everything back to this user however the build ends.
trap 'docker run --rm -v "$ROOT":/w alpine:3.20 chown -R "$uid:$gid" /w >/dev/null 2>&1 || true; rm -rf "$TIMES" "$LOGS"' EXIT

# timed <name> <command...>: run it and note how long it took.
timed() {
  local name=$1 s=$SECONDS; shift
  "$@"
  echo "$name|$((s - t0))|$((SECONDS - s))" >> "$TIMES"
}

builder_image() { docker build -q -t devvy-desktop-builder -f deploy/build/Dockerfile.desktop deploy/build >/dev/null; }

# Python 3.13 for the build's own scripts (the host's Python may be older), as this user.
pyrun() { docker run --rm "${LOW[@]}" -u "$uid:$gid" -e HOME=/tmp -v "$ROOT/backend":/src -w /src "$PY_IMAGE" python "$@"; }

# --- the web app: once for both apps; also the workflow runner -----------------------------------

web() {
  echo "==> Web app (npm ci, npm run build) and the workflow runner (runner.mjs)"
  docker run --rm "${LOW[@]}" -v "$ROOT":/src -v "$CACHE/npm":/root/.npm -w /src/studio devvy-desktop-builder bash -c "
    set -e
    npm ci --no-audit --no-fund --loglevel=error
    npm run build
    npm run build:runner
    chown -R $uid:$gid /src/studio/node_modules /src/studio/dist /src/studio/dist-runner"
}

# --- the engine -------------------------------------------------------------------------------

# The base and app for Linux, from scratch (the spec puts the app layer in too).
engine_linux_full() {
  docker run --rm "${LOW[@]}" -v "$ROOT/backend":/src -v "$CACHE/pip-linux":/root/.cache/pip -w /src "$PY_IMAGE" bash -c '
    set -e
    python -m pip install -q -r requirements-engine.lock
    pyinstaller engine.spec --noconfirm --distpath dist-linux --workpath /tmp/build
    chown -R '"$uid:$gid"' dist-linux'
}
engine_linux_check() {
  docker run --rm "${LOW[@]}" -u "$uid:$gid" -e HOME=/tmp -v "$ROOT/backend":/src -w /src "$PY_IMAGE" \
    python scripts/engine_smoke.py dist-linux/devvy-engine/devvy-engine
}

# Windows Python with the engine's packages already installed, as a local image named after the
# package list: installing them under Wine is slow, so it happens only when the list
# (requirements-engine.lock) or the base image changes. PyInstaller's work folder is kept too.
win_deps_image() {
  local tag; tag=$(sha256sum < backend/requirements-engine.lock | cut -c1-12)
  WIN_IMAGE="devvy-pywine-deps:$tag"
  docker image inspect "$WIN_IMAGE" >/dev/null 2>&1 && return
  echo "==> Windows Python packages (once per package list)"
  local c="devvy-pywine-deps-$$"
  docker rm -f "$c" >/dev/null 2>&1 || true
  docker run --name "$c" "${LOW[@]}" -v "$ROOT/backend/requirements-engine.lock":/req.txt:ro -v "$CACHE/pip-win":/root/.cache/pip tobix/pywine:3.13 bash -c '
    set -e; export WINEDEBUG=-all
    wine python -m pip install -q -r /req.txt'
  docker commit "$c" "$WIN_IMAGE" >/dev/null && docker rm "$c" >/dev/null
  # Older package lists are not needed any more.
  docker images --format '{{.Repository}}:{{.Tag}}' devvy-pywine-deps | grep -v ":$tag$" | xargs -r docker rmi >/dev/null 2>&1 || true
}
engine_windows_full() {
  win_deps_image
  mkdir -p "$CACHE/pyi-win"
  docker run --rm "${LOW[@]}" -v "$ROOT/backend":/src -v "$CACHE/pyi-win":/pyiwork -w /src "$WIN_IMAGE" bash -c '
    set -e
    export WINEDEBUG=-all
    wine pyinstaller engine.spec --noconfirm --distpath dist-win --workpath Z:/pyiwork
    chown -R '"$uid:$gid"' dist-win'
}
engine_windows_check() {
  win_deps_image
  docker run --rm "${LOW[@]}" -v "$ROOT/backend":/src -w /src -e SMOKE_WINDOWS="$SMOKE_WINDOWS" "$WIN_IMAGE" bash -c '
    set -e
    export WINEDEBUG=-all
    test -f dist-win/devvy-engine/devvy-engine.exe
    wine dist-win/devvy-engine/devvy-engine.exe --version
    if [ "$SMOKE_WINDOWS" = 1 ]; then wine python scripts/engine_smoke.py dist-win/devvy-engine/devvy-engine.exe; fi'
}

# engine <platform> <dist-dir>: the engine in backend/<dist-dir>/devvy-engine. A kept base whose key
# matches gets this code as its app layer (a copy); otherwise the base is built, then kept.
engine() {
  local plat=$1 dist=$2 short=${1%%-*} key keep s=$SECONDS
  key=$(pyrun scripts/engine_layers.py key)
  keep="$CACHE/engine/$plat-base-$key"
  rm -rf "backend/$dist"
  if [ -f "$keep/devvy-engine.base.json" ]; then
    mkdir -p "backend/$dist"; cp -a "$keep/devvy-engine" "$keep/devvy-engine.base.json" "backend/$dist/"
    # Exit 3: the kept base lacks a module the code now imports (scripts/engine_layers.py stale()).
    if pyrun scripts/engine_layers.py assemble "$dist/devvy-engine" --base "$dist/devvy-engine.base.json"; then
      echo "==> Engine for $plat: base $key kept, app layer copied in"
      echo "engine $plat: app layer|$((s - t0))|$((SECONDS - s))" >> "$TIMES"
      timed "engine $plat: check" "engine_${short}_check"
      return
    fi
    rm -rf "$keep" "backend/$dist"
  fi
  echo "==> Engine for $plat: building the base ($key)"
  timed "engine $plat: base build" "engine_${short}_full"
  timed "engine $plat: check" "engine_${short}_check"
  rm -rf "$CACHE/engine/$plat-"*; mkdir -p "$keep"
  cp -a "backend/$dist/devvy-engine" "backend/$dist/devvy-engine.base.json" "$keep/"
}

add_runner() { # dist-dir
  cp studio/dist-runner/runner.mjs "backend/$1/devvy-engine/runner.mjs"
}

zip_engine() { # dist-dir platform
  rm -f "$OUT/devvy-engine-$VERSION-$2.zip"
  # Python's zipfile, not zip(1): the VM may not have zip. Keeps the executable bit.
  python3 deploy/build/zip_engine.py "backend/$1" "$OUT" "$2"
}

# --- the apps -------------------------------------------------------------------------------------

app() { # platform engine-dir
  echo "==> Desktop app for $1"
  local target=$CACHE/target args
  # Each app its own Cargo target folder, engine folder and generated schemas (mounted over
  # studio/src-tauri/engine and gen), so the two can build at the same time.
  if [ "$1" = windows-x64 ]; then
    args="--runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis"
    target=$CACHE/target-win
    # First run: start from the shared folder's compiled Windows dependencies. Only a head start:
    # files the copy cannot read (e.g. left by an old AppImage attempt) are skipped, not fatal.
    if [ ! -d "$target/x86_64-pc-windows-msvc" ] && [ -d "$CACHE/target/x86_64-pc-windows-msvc" ]; then
      mkdir -p "$target"
      cp -a "$CACHE/target/x86_64-pc-windows-msvc" "$target/" 2>/dev/null || echo "(some cached build files could not be copied; Cargo rebuilds them)"
    fi
    mkdir -p "$target"
  else
    args="--bundles deb"  # AppImage: linuxdeploy fails in Docker; later
  fi
  local stage=$CACHE/stage-$1
  rm -rf "$stage"; mkdir -p "$stage" "$CACHE/gen-$1"
  cp -a studio/src-tauri/engine/README.md "backend/$2/devvy-engine" "$stage/"
  # The web app is in studio/dist already (web): no beforeBuildCommand.
  docker run --rm "${LOW[@]}" -v "$ROOT":/src -v "$stage":/src/studio/src-tauri/engine:ro -v "$CACHE/gen-$1":/src/studio/src-tauri/gen \
    -v "$CACHE/cargo-registry":/usr/local/cargo/registry -v "$CACHE/xwin":/cache/xwin \
    -v "$target":/src/studio/src-tauri/target -w /src/studio \
    -e APPIMAGE_EXTRACT_AND_RUN=1 devvy-desktop-builder bash -c "
      set -e
      npx tauri build $args --config '{\"build\":{\"beforeBuildCommand\":\"\"}}'"
  rm -rf "$stage"
  if [ "$1" = windows-x64 ]; then
    cp "$(ls -t "$target"/x86_64-pc-windows-msvc/release/bundle/nsis/*.exe | head -1)" "$OUT/Devvy-Studio_x64-setup.exe"
  else
    cp "$(ls -t "$target"/release/bundle/deb/*.deb | head -1)" "$OUT/Devvy-Studio_amd64.deb"
  fi
}

vsix() {
  echo "==> VS Code extension (.vsix)"
  # studio/node_modules is there already (web). EXT_VERSION (set by the release workflow) gives each
  # published build its own extension version.
  # The published extension is the open-source line (VITE_LINE=oss: GitHub addresses only; the app
  # inside it is built again for that line). `npm run package` ends with extension/scripts/oss-check.mjs,
  # which fails the build if a commercial address is left in what the VSIX carries.
  docker run --rm "${LOW[@]}" -v "$ROOT":/src -v "$CACHE/npm":/root/.npm -e EXT_VERSION="${EXT_VERSION:-}" -e VITE_LINE=oss -w /src devvy-desktop-builder bash -c '
    set -e
    cd extension && npm ci --no-audit --no-fund --loglevel=error
    if [ -n "$EXT_VERSION" ]; then npm pkg set version="$EXT_VERSION"; fi
    npm run package'"
    chown -R $uid:$gid /src/extension"
  cp extension/devvy.vsix "$OUT/devvy.vsix"
}

claude() {
  echo "==> Claude: devvy.mcpb and devvy-skills.zip"
  # Node's standard library and the pinned MCPB CLI (fetched by npx), nothing installed in the repo.
  docker run --rm "${LOW[@]}" -v "$ROOT":/src -v "$CACHE/npm":/root/.npm -w /src devvy-desktop-builder bash -c "
    set -e
    node integrations/claude-desktop/build.mjs out/devvy.mcpb --version '$VERSION'
    node integrations/claude-ai/build.mjs out/devvy-skills.zip
    chown $uid:$gid out/devvy.mcpb out/devvy-skills.zip"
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
# List them too, unless this build made its own, when they are of this major.minor version (each
# build has its own last number, deploy/build/version.py; the Mac's engines are built less often).
try:
    import urllib.request
    mac = "https://github.com/dineshrvl/devvy/releases/download/engine-macos/"
    with urllib.request.urlopen(mac + "engine-macos.json", timeout=30) as r:
        for platform, a in json.load(r).get("assets", {}).items():
            if platform.startswith("macos-") and platform not in assets and str(a.get("version", "")).split(".")[:2] == version.split(".")[:2] \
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

# --- order ----------------------------------------------------------------------------------------

WIN=; LIN=; EXT=; CLA=
if want windows; then WIN=1; fi
if want linux; then LIN=1; fi
if want vsix; then EXT=1; fi
if want claude; then CLA=1; fi

# lane <name> <function>: run in the background, each output line marked with the lane's name.
lane() {
  local name=$1; shift
  { ( set -euo pipefail; "$@" ) 2>&1 | sed -u "s/^/[$name] /"; } &
  LANE_PID=$!
}
join() { # pids...: wait for all, fail if any failed
  local bad=0 p
  for p in "$@"; do wait "$p" || bad=1; done
  [ "$bad" = 0 ] || { echo "A build lane failed (see the marked lines above)."; exit 1; }
}

timed "builder image" builder_image

# Phase 1: the web app | the engines.
web_lane() { timed "web app + runner" web; }
engines_lane() {
  if [ -n "$WIN" ]; then engine windows-x64 dist-win; fi
  if [ -n "$LIN" ]; then engine linux-x64 dist-linux; fi
}
lane web web_lane; p1=$LANE_PID
lane engine engines_lane; p2=$LANE_PID
join "$p1" "$p2"

# The engine phase can run for half an hour; if another job on this machine cleared Docker images
# meanwhile, make the builder image again (a no-op when it is still there).
docker image inspect devvy-desktop-builder >/dev/null 2>&1 || { echo "Builder image is gone; building it again"; builder_image; }

# Phase 2: Windows engine zip and installer | Linux engine zip and package, then the .vsix and Claude.
windows_lane() {
  add_runner dist-win
  timed "engine windows-x64: zip" zip_engine dist-win windows-x64
  timed "app windows-x64 (cargo, NSIS)" app windows-x64 dist-win
}
linux_lane() {
  if [ -n "$LIN" ]; then
    add_runner dist-linux
    timed "engine linux-x64: zip" zip_engine dist-linux linux-x64
    timed "app linux-x64 (cargo, deb)" app linux-x64 dist-linux
  fi
  if [ -n "$EXT" ]; then timed "vsix" vsix; fi
  if [ -n "$CLA" ]; then timed "claude (mcpb, skills)" claude; fi
}
pids=()
if [ -n "$WIN" ]; then lane windows windows_lane; pids+=("$LANE_PID"); fi
if [ -n "$LIN$EXT$CLA" ]; then lane linux linux_lane; pids+=("$LANE_PID"); fi
join "${pids[@]}"

timed "checksums, engine.json" manifest
ls -la "$OUT"

echo "==> Time per step (seconds; steps in different lanes overlap)"
sort -t'|' -k2 -n "$TIMES" | awk -F'|' '{ printf "  %-34s start +%5d  took %5d\n", $1, $2, $3 }'
echo "==> Done in $((SECONDS - t0)) s"

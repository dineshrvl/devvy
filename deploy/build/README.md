# Desktop builds

| Where | How | Builds | Time |
|---|---|---|---|
| GitHub's machines (main way) | Actions → **Desktop** → Run workflow | Windows .exe, macOS .dmg (Apple Silicon and Intel), Linux .deb, engine zips, .vsix, devvy.mcpb and devvy-skills.zip (Claude), all in parallel | about 25 min the first time, then about 10 |
| The VM (fallback) | Actions → **Desktop (VM)** → Run workflow | Windows .exe (cross-compiled, engine under Wine), Linux .deb, engine zips, .vsix, devvy.mcpb, devvy-skills.zip | about 10–12 min; about 45 when the engine base is rebuilt (a new package or a new import in the backend) |
| A Mac (for testing) | `deploy/build/build-mac.sh` | macOS .dmg for that Mac | 10–20 min |

GitHub's machines are free for this public repository, but they refuse every job while the
account has a billing problem ("The job was not started because your account is locked due to a
billing issue"). Fix it in GitHub → Settings → Billing and licensing; until then use **Desktop (VM)**.

## Versions and updates

Every build has its own version, `<major>.<minor>.<build>` (`version.py next`: major and minor from
`studio/src-tauri/tauri.conf.json`, build one more than the highest released, counting the older
`v2.0.0-build.N` tags too). Both workflows stamp it into the app before building (`version.py
stamp`), so the app, the installers and the release tag `v<version>` agree. To move to 2.1, change
the version in tauri.conf.json to 2.1.0; the build number keeps counting.

`publish.py` adds `update.json` to the release: the version, what's new (the newest section of
`desktop/WHATSNEW.md`, the desktop app's release notes; the VS Code extension's are `extension/WHATSNEW.md`), the date and each platform's installer with its sha256. The desktop app
reads it to update in the app (`studio/src-tauri/src/appupdate.rs`); the website's
`/releases/latest.json` serves the same from the backend (`backend/releases_feed.py`) for apps from
before. Try it without publishing: `python3 deploy/build/publish.py out --dry-run`. Tests:
`python3 -m unittest deploy/build/test_release.py`.

## Pinned versions

Every build uses the same versions until someone changes them on purpose:

| What | Pinned in |
|---|---|
| Python packages of the engine (all platforms) | `backend/requirements-engine.lock` (made from `requirements-engine.txt` and `requirements-build.txt`; the command is at the top of the file) |
| Python | 3.13.9 (GitHub, Mac via Homebrew is 3.13.x); Linux engine: `python:3.13.6-bullseye` |
| Rust | `studio/src-tauri/rust-toolchain.toml` (1.97.0) and `Cargo.lock`; VM image `rust:1.97.0-bookworm` |
| Tauri | Rust crates in `Cargo.lock`; npm packages exact in `studio/package.json`, same major.minor as the crates (Tauri refuses mismatches) |
| Node | `studio/.nvmrc` and `package-lock.json` |
| GitHub Actions | exact versions in the workflow files |

To upgrade something, change the pin, run **Desktop** without "publish", install the result, then publish.

## Why it is fast now

- The engine (Python + PyInstaller, the slow part) is reused while its inputs are unchanged: most
  builds change only the app. Its inputs are the backend code it bundles and the lock file.
  On the VM the engine is two layers (docs/engine.md, "Layers"): the base is rebuilt only when the
  package list or the modules the backend imports change; backend code is copied in as the app layer.
- On the VM the web app is built once for both apps and the steps run in two lanes; `desktop.sh`
  prints the time of each step at the end.
- pip, npm and Rust downloads and compiles are cached between runs.
- Each platform builds on its own machine at the same time, natively (no Wine).

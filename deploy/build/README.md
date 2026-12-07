# Desktop builds

| Where | How | Builds | Time |
|---|---|---|---|
| GitHub's machines (main way) | Actions → **Desktop** → Run workflow | Windows .exe, macOS .dmg (Apple Silicon and Intel), Linux .deb, engine zips, .vsix, all in parallel | about 25 min the first time, then about 10 |
| The VM (fallback) | Actions → **Desktop (VM)** → Run workflow | Windows .exe (cross-compiled, engine under Wine), Linux .deb, engine zips, .vsix | about 60 min if the backend changed, about 20 if not |
| A Mac (for testing) | `deploy/build/build-mac.sh` | macOS .dmg for that Mac | 10–20 min |

GitHub's machines are free for this public repository, but they refuse every job while the
account has a billing problem ("The job was not started because your account is locked due to a
billing issue"). Fix it in GitHub → Settings → Billing and licensing; until then use **Desktop (VM)**.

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
- pip, npm and Rust downloads and compiles are cached between runs.
- Each platform builds on its own machine at the same time, natively (no Wine).

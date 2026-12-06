# Bundled engine

The desktop app's build puts the Devvy engine here (see docs/engine.md): the unpacked
`devvy-engine-<version>-<platform>.zip`, so the binary is `engine/devvy-engine/devvy-engine`
(`.exe` on Windows). A lone `engine/devvy-engine` binary is accepted too.

The folder is bundled as the app's `engine/` resource. This file keeps it present, so the app still
builds without an engine; the app then looks in `<data dir>/engine/` and otherwise runs without one.
For development, point `DEVVY_ENGINE_BIN` at a built engine instead.

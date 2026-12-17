// The app's own commands (src/lib.rs, invoke_handler). Declaring them makes Tauri check every one of
// them against the capabilities (capabilities/default.json grants them to the main window), instead
// of letting any page with IPC call them. That matters since the UI recorder opens remote web pages
// in windows of their own (src/recorder.rs): those may call `recorder_event` and nothing else.
// Keep this list in step with invoke_handler, or the command is refused.
const COMMANDS: &[&str] = &[
  "engine_connection",
  "engine_status",
  "engine_restart",
  "engine_stop",
  "background_settings",
  "set_background_settings",
  "edition_update_check",
  "edition_update_install",
  "app_update_check",
  "app_update_install",
  "app_update_download",
  "app_update_auto",
  "app_update_cancel",
  "recorder_open",
  "recorder_event",
  "recorder_close",
  "open_external",
  "save_download",
];

fn main() {
  tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
    .expect("failed to run the Tauri build script");
}

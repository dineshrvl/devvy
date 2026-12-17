// The desktop app runs the local engine, a tray icon and an updater (src/appupdate.rs; a company
// edition's own server: src/updater.rs). The mobile app (Android and iOS, docs/guide/mobile.md) has
// none of them: its tools run in the WebView, and its window is the one the system gives it.
#[cfg(desktop)]
mod appupdate;
#[cfg(desktop)]
mod downloads;
#[cfg(desktop)]
mod engine;
#[cfg(desktop)]
mod recorder;
mod opener;
#[cfg(desktop)]
mod tray;
#[cfg(desktop)]
mod updater;

#[cfg(desktop)]
use std::sync::Arc;

#[cfg(desktop)]
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// Android and iOS: the mobile edition (built with VITE_SURFACE=mobile into dist-mobile). Saving goes
/// through the dialog plugin's save picker and the fs plugin; sharing uses the WebView's share sheet.
#[cfg(mobile)]
#[tauri::mobile_entry_point]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running the Devvy mobile app");
}

#[cfg(desktop)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    // After the fs plugin: restores the file-system scope (the files picked in the dialogs) saved
    // in an earlier session, and saves it again whenever a dialog adds a file.
    .plugin(tauri_plugin_persisted_scope::init())
    .invoke_handler(tauri::generate_handler![
      engine::engine_connection, engine::engine_status, engine::engine_restart, engine::engine_stop,
      tray::background_settings, tray::set_background_settings,
      updater::edition_update_check, updater::edition_update_install,
      appupdate::app_update_check, appupdate::app_update_install, appupdate::app_update_cancel,
      appupdate::app_update_download, appupdate::app_update_auto,
      recorder::recorder_open, recorder::recorder_event, recorder::recorder_close,
      opener::open_external,
      downloads::save_download
    ])
    .manage(appupdate::UpdateState::default())
    .setup(|app| {
      // A company edition's own update server (src/updater.rs); its endpoint and key are in the config.
      #[cfg(feature = "updater")]
      app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      // The local engine first, so the page is handed its address and key before it loads. This
      // does not wait for a newly started engine: the page checks the backend and shows "checking".
      let engine = Arc::new(engine::Engine::new(engine::data_dir(), app.path().resource_dir().ok()));
      engine.start();

      // The window is named after the product: a company edition's build sets it (tauri.edition.conf.json).
      let title = app.config().product_name.clone().unwrap_or_else(|| "Devvy Studio".to_string());
      let mut window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title(title)
        .inner_size(1400.0, 900.0)
        .min_inner_size(1000.0, 600.0)
        .resizable(true)
        .fullscreen(false);
      if let Some((url, key)) = engine.connection() {
        window = window.initialization_script(engine::init_script(&url, &key));
      }
      window.build()?;

      engine::spawn_watcher(Arc::clone(&engine), app.handle().clone());
      app.manage(engine);

      // Keep running in the background for scheduled workflows (tray icon), if the user chose it.
      let bg = Arc::new(tray::Background::new(engine::data_dir()));
      if bg.keep_running() {
        if let Err(e) = tray::install_safely(app.handle(), true) {
          log::warn!("{e}");
        }
      }
      app.manage(bg);
      Ok(())
    })
    .on_window_event(|window, event| {
      if let WindowEvent::CloseRequested { api, .. } = event {
        if window.label() == "main" && tray::should_hide_on_close(window.app_handle()) {
          api.prevent_close();
          let _ = window.hide();
        }
      }
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      match event {
        RunEvent::Exit => {
          // A downloaded update the user chose to take automatically (macOS): in place for the next start.
          appupdate::install_on_exit(app);
          if let Some(engine) = app.try_state::<Arc<engine::Engine>>() {
            engine.shutdown();
          }
        }
        // macOS: clicking the Dock icon brings back a window hidden to the menu bar.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => tray::show_main(app),
        _ => {}
      }
    });
}

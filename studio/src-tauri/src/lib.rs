mod engine;

use std::sync::Arc;

use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .invoke_handler(tauri::generate_handler![engine::engine_connection, engine::engine_status, engine::engine_restart])
    .setup(|app| {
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

      let mut window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title("Devvy Studio")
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
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      if let RunEvent::Exit = event {
        if let Some(engine) = app.try_state::<Arc<engine::Engine>>() {
          engine.shutdown();
        }
      }
    });
}

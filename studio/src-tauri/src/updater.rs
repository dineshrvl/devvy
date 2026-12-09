//! In-app updates for a company edition, from the company's own server (its hosted instance serves
//! a Tauri updater `latest.json` and the signed bundles). Compiled in only with `--features updater`
//! (studio/scripts/edition-tauri.mjs adds the endpoint and public key to the edition's config); without
//! it both commands answer that this build has no updater, and the page falls back to a download link.

use serde::Serialize;

#[derive(Serialize)]
pub struct UpdateInfo {
  version: String,
  notes: Option<String>,
  date: Option<String>,
}

#[cfg(feature = "updater")]
mod imp {
  use super::UpdateInfo;
  use tauri_plugin_updater::UpdaterExt;

  pub async fn check(app: &tauri::AppHandle) -> Result<Option<UpdateInfo>, String> {
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| UpdateInfo { version: u.version.clone(), notes: u.body.clone(), date: u.date.map(|d| d.to_string()) }))
  }

  /// Download, check the signature against the public key in the config, install, restart.
  pub async fn install(app: &tauri::AppHandle) -> Result<(), String> {
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let Some(update) = update else { return Err("This is already the latest version.".into()) };
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart();
  }
}

#[cfg(not(feature = "updater"))]
mod imp {
  use super::UpdateInfo;
  const NONE: &str = "This build has no in-app updater.";
  pub async fn check(_: &tauri::AppHandle) -> Result<Option<UpdateInfo>, String> { Err(NONE.into()) }
  pub async fn install(_: &tauri::AppHandle) -> Result<(), String> { Err(NONE.into()) }
}

/// The newer version on the company's update server, or None when this one is current.
#[tauri::command]
pub async fn edition_update_check(app: tauri::AppHandle) -> Result<Option<UpdateInfo>, String> {
  imp::check(&app).await
}

/// Install the newer version and restart the app (the engine stops with it).
#[tauri::command]
pub async fn edition_update_install(app: tauri::AppHandle) -> Result<(), String> {
  imp::install(&app).await
}

//! Keep running in the background for scheduled workflows (docs/workflows-scheduling.md).
//!
//! Schedules fire only while the engine runs, and the engine lives as long as this app. With
//! "Keep running in the background" on, closing the main window hides it instead of quitting, as
//! long as at least one schedule is on, and a system tray (menu bar) icon offers Open and Quit.
//! The setting is kept in `<data dir>/desktop.json`. "Start at login" is a follow-up (not in this
//! build): the page is told it is unavailable.

use std::fs;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::engine::{local_addr, Engine};

pub const TRAY_ID: &str = "devvy-tray";
const SETTINGS_FILE: &str = "desktop.json";

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
  #[serde(default)]
  pub keep_running: bool,
  #[serde(default)]
  pub start_at_login: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
  pub keep_running: bool,
  pub start_at_login: bool,
  pub start_at_login_available: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Patch {
  pub keep_running: Option<bool>,
  pub start_at_login: Option<bool>,
}

pub fn settings_path(data_dir: &Path) -> PathBuf {
  data_dir.join(SETTINGS_FILE)
}

pub fn load(data_dir: &Path) -> Settings {
  fs::read_to_string(settings_path(data_dir)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

pub fn save(data_dir: &Path, s: &Settings) -> std::io::Result<()> {
  fs::create_dir_all(data_dir)?;
  fs::write(settings_path(data_dir), serde_json::to_vec_pretty(s).unwrap_or_default())
}

/// Shared state: the settings, and whether the user chose Quit (then the window really closes).
pub struct Background {
  pub data_dir: PathBuf,
  pub settings: Mutex<Settings>,
  pub quitting: AtomicBool,
}

impl Background {
  pub fn new(data_dir: PathBuf) -> Background {
    let settings = load(&data_dir);
    Background { data_dir, settings: Mutex::new(settings), quitting: AtomicBool::new(false) }
  }
  pub fn keep_running(&self) -> bool {
    self.settings.lock().map(|s| s.keep_running).unwrap_or(false)
  }
  fn view(&self) -> SettingsView {
    let s = self.settings.lock().map(|s| s.clone()).unwrap_or_default();
    SettingsView { keep_running: s.keep_running, start_at_login: false, start_at_login_available: false }
  }
}

/// `"enabled": N` from the engine's GET /api/cron/status body, if N > 0.
pub fn any_enabled(body: &str) -> bool {
  let json = body.split("\r\n\r\n").last().unwrap_or(body);
  serde_json::from_str::<serde_json::Value>(json)
    .ok()
    .and_then(|v| v.get("enabled").and_then(|e| e.as_u64()))
    .map(|n| n > 0)
    .unwrap_or(false)
}

/// Whether the engine has at least one schedule on. Plain HTTP/1.1 to 127.0.0.1 with the key.
pub fn schedules_on(url: &str, key: &str) -> bool {
  let Some((host, port)) = local_addr(url) else { return false };
  let timeout = Duration::from_millis(1500);
  let Ok(mut s) = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), timeout) else { return false };
  let _ = s.set_read_timeout(Some(timeout));
  let _ = s.set_write_timeout(Some(timeout));
  let req = format!(
    "GET /api/cron/status HTTP/1.1\r\nHost: {host}\r\nX-Devvy-Key: {key}\r\nAccept: application/json\r\nConnection: close\r\n\r\n"
  );
  if s.write_all(req.as_bytes()).is_err() {
    return false;
  }
  let mut buf = Vec::new();
  let _ = s.take(256 * 1024).read_to_end(&mut buf);
  let text = String::from_utf8_lossy(&buf);
  crate::engine::status_ok(text.as_bytes()) && any_enabled(&text)
}

pub fn show_main(app: &AppHandle) {
  if let Some(w) = app.get_webview_window("main") {
    let _ = w.show();
    let _ = w.unminimize();
    let _ = w.set_focus();
  }
}

/// The tray icon with Open and Quit. Shown while "keep running" is on.
pub fn install(app: &AppHandle, visible: bool) -> tauri::Result<()> {
  if app.tray_by_id(TRAY_ID).is_some() {
    return set_visible(app, visible);
  }
  let product = app.config().product_name.clone().unwrap_or_else(|| "Devvy Studio".to_string());
  let open = MenuItem::with_id(app, "open", format!("Open {product}"), true, None::<&str>)?;
  let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
  let menu = Menu::with_items(app, &[&open, &quit])?;
  let mut b = TrayIconBuilder::with_id(TRAY_ID)
    .tooltip(format!("{product}: scheduled workflows keep running"))
    .menu(&menu)
    .show_menu_on_left_click(false)
    .on_menu_event(|app, e| match e.id.as_ref() {
      "open" => show_main(app),
      "quit" => {
        if let Some(bg) = app.try_state::<Arc<Background>>() {
          bg.quitting.store(true, Ordering::SeqCst);
        }
        app.exit(0);
      }
      _ => {}
    })
    .on_tray_icon_event(|tray, e| {
      if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
        show_main(tray.app_handle());
      }
    });
  if let Some(icon) = app.default_window_icon() {
    b = b.icon(icon.clone());
  }
  let tray = b.build(app)?;
  tray.set_visible(visible)?;
  Ok(())
}

/// The tray needs a system library on Linux (libayatana-appindicator3); without it the tray crate
/// panics. Turn that into an error the page can show instead of a crash.
pub fn install_safely(app: &AppHandle, visible: bool) -> Result<(), String> {
  let app2 = app.clone();
  match std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || install(&app2, visible))) {
    Ok(Ok(())) => Ok(()),
    Ok(Err(e)) => Err(format!("The tray icon could not be shown: {e}")),
    Err(_) => Err("The tray icon could not be shown. On Linux, install libayatana-appindicator3-1.".into()),
  }
}

fn set_visible(app: &AppHandle, visible: bool) -> tauri::Result<()> {
  if let Some(t) = app.tray_by_id(TRAY_ID) {
    t.set_visible(visible)?;
  }
  Ok(())
}

/// Closing the main window: hide it instead when "keep running" is on and a schedule is on.
pub fn should_hide_on_close(app: &AppHandle) -> bool {
  let Some(bg) = app.try_state::<Arc<Background>>() else { return false };
  if bg.quitting.load(Ordering::SeqCst) || !bg.keep_running() {
    return false;
  }
  let Some(engine) = app.try_state::<Arc<Engine>>() else { return false };
  match engine.connection() {
    Some((url, key)) => schedules_on(&url, &key),
    None => false,
  }
}

#[tauri::command]
pub fn background_settings(bg: tauri::State<'_, Arc<Background>>) -> SettingsView {
  bg.view()
}

#[tauri::command]
pub fn set_background_settings(app: AppHandle, bg: tauri::State<'_, Arc<Background>>, patch: Patch) -> Result<SettingsView, String> {
  let next = {
    let mut s = bg.settings.lock().map_err(|e| e.to_string())?;
    if let Some(v) = patch.keep_running {
      s.keep_running = v;
    }
    // Start at login is not available in this build; the value is ignored.
    let _ = patch.start_at_login;
    s.clone()
  };
  save(&bg.data_dir, &next).map_err(|e| format!("Cannot save the setting: {e}"))?;
  install_safely(&app, next.keep_running)?;
  Ok(bg.view())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn settings_round_trip_and_default_off() {
    let dir = std::env::temp_dir().join(format!("devvy-tray-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    assert_eq!(load(&dir), Settings::default());
    save(&dir, &Settings { keep_running: true, start_at_login: false }).unwrap();
    assert!(load(&dir).keep_running);
    fs::write(settings_path(&dir), "not json").unwrap();
    assert!(!load(&dir).keep_running);
    let _ = fs::remove_dir_all(&dir);
  }

  #[test]
  fn reads_enabled_schedules_from_status() {
    assert!(any_enabled("HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n\r\n{\"executes\":true,\"enabled\":2}"));
    assert!(!any_enabled("HTTP/1.1 200 OK\r\n\r\n{\"enabled\":0}"));
    assert!(!any_enabled("HTTP/1.1 200 OK\r\n\r\nnot json"));
  }
}

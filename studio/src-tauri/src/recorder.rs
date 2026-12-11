// UI recorder windows (API Studio > UI Recorder, docs/guide/api-studio.md).
//
// The main window asks for a page to be recorded (`recorder_open`). This opens it in a window of its
// own, labelled `ui-recorder-<n>`, with the recorder as an initialization script: the webview runs it
// at the start of every page load in that window, before the page's own scripts and whatever the
// page's content security policy says, so recording survives navigation, redirects and logins.
//
// The recorded page talks back through exactly one command, `recorder_event`. The window gets a
// capability of its own at run time that lets remote pages in that window, and nothing else, call
// that one command. The app also declares an ACL manifest for its own commands (build.rs), so no
// other command (the engine's key, updates, settings) is reachable from a remote page: Tauri checks
// every app command against the capabilities once a manifest exists. Events are passed on to the
// main window only, which decides what to keep.
use std::sync::atomic::{AtomicU32, Ordering};

use serde::Serialize;
use tauri::ipc::CapabilityBuilder;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// Every recorder window's label starts with this.
pub const LABEL_PREFIX: &str = "ui-recorder-";
/// The one command a recorded page may call.
pub const EVENT_PERMISSION: &str = "allow-recorder-event";
/// The largest event a recorded page may send (a step is a few hundred bytes).
pub const MAX_EVENT_BYTES: usize = 64 * 1024;
/// Remote pages the recorder window may load (and that may send events): any http or https page.
/// The capability is scoped to the recorder window's label, so this never widens any other window.
pub const REMOTE_URLS: [&str; 4] = ["https://*", "https://*:*", "http://*", "http://*:*"];
/// The largest initialization script the main window may hand over.
const MAX_SCRIPT_BYTES: usize = 512 * 1024;

static NEXT: AtomicU32 = AtomicU32::new(1);

/// Only http and https pages with a host can be recorded.
pub fn validate_url(raw: &str) -> Result<Url, String> {
  let raw = raw.trim();
  if raw.is_empty() {
    return Err("Give the address of the page to record.".into());
  }
  let url = Url::parse(raw).map_err(|_| format!("{raw} is not a web address."))?;
  match url.scheme() {
    "http" | "https" => {}
    other => return Err(format!("Only http and https pages can be recorded, not {other}: addresses.")),
  }
  if url.host_str().map(str::is_empty).unwrap_or(true) {
    return Err(format!("{raw} has no host."));
  }
  if !url.username().is_empty() || url.password().is_some() {
    return Err("Leave the user name and password out of the address; sign in on the page instead.".into());
  }
  Ok(url)
}

/// Whether the recorder window may go to this address (links, redirects, form posts): web pages,
/// but never the app's own pages, its IPC or asset hosts (Windows serves the app from http://tauri.localhost).
pub fn may_navigate(url: &Url) -> bool {
  matches!(url.scheme(), "http" | "https")
    && !matches!(url.host_str(), Some("tauri.localhost" | "ipc.localhost" | "asset.localhost"))
}

pub fn is_recorder_label(label: &str) -> bool {
  label
    .strip_prefix(LABEL_PREFIX)
    .map(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()))
    .unwrap_or(false)
}

/// The capability a recorder window gets: remote pages in that one window may call `recorder_event`.
pub fn capability(label: &str) -> CapabilityBuilder {
  let mut c = CapabilityBuilder::new(format!("recorder-{label}"))
    .window(label.to_string())
    .local(false)
    .permission(EVENT_PERMISSION);
  for u in REMOTE_URLS {
    c = c.remote(u.to_string());
  }
  c
}

#[derive(Clone, Serialize)]
struct Forwarded {
  label: String,
  event: serde_json::Value,
}

/// Open `url` in a new recorder window running `script` on every page load. Only the main window may ask.
#[tauri::command]
pub fn recorder_open(app: AppHandle, webview: tauri::Webview, url: String, script: String) -> Result<String, String> {
  if webview.label() != "main" {
    return Err("Only the app's main window can open a recorder window.".into());
  }
  let url = validate_url(&url)?;
  if !may_navigate(&url) {
    return Err("The app's own pages cannot be recorded in a recorder window.".into());
  }
  if script.len() > MAX_SCRIPT_BYTES {
    return Err("The recorder script is too large.".into());
  }
  let label = format!("{LABEL_PREFIX}{}", NEXT.fetch_add(1, Ordering::SeqCst));
  app.add_capability(capability(&label)).map_err(|e| e.to_string())?;
  let title = format!("Recording: {}", url.host_str().unwrap_or_default());
  let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(url))
    .title(title)
    .inner_size(1200.0, 820.0)
    .min_inner_size(480.0, 360.0)
    .initialization_script(script)
    .on_navigation(may_navigate)
    .build()
    .map_err(|e| format!("Could not open the recorder window: {e}"))?;
  let handle = app.clone();
  let closed = label.clone();
  window.on_window_event(move |event| {
    if let WindowEvent::Destroyed = event {
      let _ = handle.emit_to("main", "recorder://closed", closed.clone());
    }
  });
  let _ = window.set_focus();
  Ok(label)
}

/// A step, or Stop or Pause, from the page being recorded. Passed on to the main window only.
#[tauri::command]
pub fn recorder_event(app: AppHandle, webview: tauri::Webview, event: serde_json::Value) -> Result<(), String> {
  let label = webview.label().to_string();
  if !is_recorder_label(&label) {
    return Err("Not a recorder window.".into());
  }
  if !event.is_object() || serde_json::to_vec(&event).map(|b| b.len()).unwrap_or(usize::MAX) > MAX_EVENT_BYTES {
    return Err("The event was not accepted.".into());
  }
  let stop = event.get("kind").and_then(|k| k.as_str()) == Some("stop");
  app
    .emit_to("main", "recorder://event", Forwarded { label: label.clone(), event })
    .map_err(|e| e.to_string())?;
  if stop {
    if let Some(w) = app.get_webview_window(&label) {
      let _ = w.close();
    }
  }
  Ok(())
}

/// Close a recorder window (Stop in the app). Only the main window may ask, and only for recorder windows.
#[tauri::command]
pub fn recorder_close(app: AppHandle, webview: tauri::Webview, label: String) -> Result<(), String> {
  if webview.label() != "main" || !is_recorder_label(&label) {
    return Err("Not a recorder window.".into());
  }
  if let Some(w) = app.get_webview_window(&label) {
    w.close().map_err(|e| e.to_string())?;
  }
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;
  use tauri::ipc::RuntimeCapability;
  use tauri::utils::acl::capability::CapabilityFile;
  use tauri::utils::acl::RemoteUrlPattern;

  #[test]
  fn only_http_and_https_pages() {
    assert_eq!(validate_url(" https://example.com/login ").unwrap().as_str(), "https://example.com/login");
    assert!(validate_url("http://localhost:3000/").is_ok());
    for bad in [
      "",
      "example.com",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "data:text/html,hi",
      "tauri://localhost",
      "ftp://example.com",
      "https://user:pw@example.com/",
    ] {
      assert!(validate_url(bad).is_err(), "{bad}");
    }
  }

  #[test]
  fn navigation_stays_on_the_web() {
    assert!(may_navigate(&Url::parse("https://example.com/next").unwrap()));
    assert!(may_navigate(&Url::parse("http://127.0.0.1:8080/").unwrap()));
    assert!(!may_navigate(&Url::parse("file:///tmp/x.html").unwrap()));
    assert!(!may_navigate(&Url::parse("devvy://open").unwrap()));
    assert!(!may_navigate(&Url::parse("http://tauri.localhost/").unwrap()));
    assert!(!may_navigate(&Url::parse("http://ipc.localhost/recorder_event").unwrap()));
  }

  #[test]
  fn recorder_labels() {
    assert!(is_recorder_label("ui-recorder-1"));
    assert!(is_recorder_label("ui-recorder-42"));
    for bad in ["main", "ui-recorder-", "ui-recorder-x", "ui-recorder-1-main", "xui-recorder-1"] {
      assert!(!is_recorder_label(bad), "{bad}");
    }
  }

  #[test]
  fn capability_is_one_window_one_command_remote_only() {
    let CapabilityFile::Capability(c) = capability("ui-recorder-7").build() else {
      panic!("one capability expected")
    };
    assert_eq!(c.identifier, "recorder-ui-recorder-7");
    assert_eq!(c.windows, vec!["ui-recorder-7".to_string()]);
    assert!(c.webviews.is_empty());
    assert!(!c.local, "the app's own pages get nothing from this capability");
    let perms: Vec<String> = c.permissions.iter().map(|p| p.identifier().get().to_string()).collect();
    assert_eq!(perms, vec![EVENT_PERMISSION.to_string()]);
    let urls: Vec<String> = c.remote.expect("remote urls").urls;
    assert_eq!(urls, REMOTE_URLS.iter().map(|s| s.to_string()).collect::<Vec<_>>());
  }

  #[test]
  fn remote_patterns_cover_web_pages_only() {
    let patterns: Vec<RemoteUrlPattern> = REMOTE_URLS.iter().map(|p| p.parse().unwrap()).collect();
    let any = |u: &str| patterns.iter().any(|p| p.test(&Url::parse(u).unwrap()));
    assert!(any("https://example.com/"));
    assert!(any("https://app.example.com/a/b?q=1#x"));
    assert!(any("http://localhost:3000/login"));
    assert!(any("https://example.com:8443/"));
    assert!(!any("tauri://localhost/"));
    assert!(!any("file:///tmp/x.html"));
    assert!(!any("ipc://localhost/"));
  }

  /// Every command in invoke_handler is declared in build.rs (so Tauri checks it), the main window is
  /// granted each one except `recorder_event`, and only `recorder_event` is left for recorder windows.
  #[test]
  fn app_commands_are_all_under_the_acl() {
    let lib = include_str!("lib.rs");
    let start = lib.find("generate_handler![").expect("invoke_handler");
    let end = start + lib[start..].find(']').unwrap();
    let handled: Vec<String> = lib[start + "generate_handler![".len()..end]
      .split(',')
      .map(|s| s.trim().rsplit("::").next().unwrap().to_string())
      .filter(|s| !s.is_empty())
      .collect();
    assert!(handled.contains(&"recorder_event".to_string()));
    let build = include_str!("../build.rs");
    let default: serde_json::Value = serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
    assert_eq!(default["windows"], serde_json::json!(["main"]));
    let granted: Vec<String> = default["permissions"]
      .as_array()
      .unwrap()
      .iter()
      .map(|p| p.as_str().unwrap().to_string())
      .collect();
    for cmd in &handled {
      assert!(build.contains(&format!("\"{cmd}\"")), "{cmd} is not declared in build.rs");
      let perm = format!("allow-{}", cmd.replace('_', "-"));
      if cmd == "recorder_event" {
        assert!(!granted.contains(&perm), "the main window does not send recorder events");
      } else {
        assert!(granted.contains(&perm), "{perm} missing from capabilities/default.json");
      }
    }
    assert!(include_str!("../permissions/autogenerated/recorder_event.toml").contains(EVENT_PERMISSION));
  }
}

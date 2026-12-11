//! Opens a web page or an e-mail link in the user's default browser or mail app. The app's own
//! window cannot (window.open does nothing in a webview), so the page asks here. Only http, https
//! and mailto links; the link is passed as one argument, never through a shell.
use std::process::Command;

/// The link, if it may be opened: http(s) or mailto, no spaces or control characters, at most 8 KB.
pub fn checked(url: &str) -> Result<&str, String> {
  let u = url.trim();
  let lower = u.to_ascii_lowercase();
  if !(lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")) {
    return Err("Only http, https and mailto links can be opened".into());
  }
  if u.len() > 8192 || u.chars().any(|c| c.is_control() || c.is_whitespace()) {
    return Err("This link cannot be opened".into());
  }
  Ok(u)
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
  let u = checked(&url)?;
  #[cfg(target_os = "macos")]
  let mut cmd = { let mut c = Command::new("/usr/bin/open"); c.arg(u); c };
  #[cfg(target_os = "windows")]
  let mut cmd = { let mut c = Command::new("rundll32.exe"); c.arg("url.dll,FileProtocolHandler").arg(u); c };
  #[cfg(all(unix, not(target_os = "macos")))]
  let mut cmd = { let mut c = Command::new("xdg-open"); c.arg(u); c };
  cmd.spawn().map(|_| ()).map_err(|e| format!("Could not open the link: {e}"))
}

#[cfg(test)]
mod tests {
  use super::checked;
  #[test]
  fn only_web_and_mail_links() {
    assert!(checked("https://example.com/a?b=1").is_ok());
    assert!(checked("http://localhost:3000").is_ok());
    assert!(checked("mailto:someone@example.com").is_ok());
    assert!(checked("file:///etc/passwd").is_err());
    assert!(checked("javascript:alert(1)").is_err());
    assert!(checked("https://example.com/a b").is_err());
    assert!(checked("https://example.com/\n--x").is_err());
    assert!(checked("-a https://example.com").is_err());
  }
}

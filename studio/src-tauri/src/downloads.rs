//! Files the page offers as a download (a workflow's result, a tool's "Download" button).
//!
//! In a browser such a file goes to the Downloads folder. The desktop app's system webview does not
//! do that by itself: on macOS a click on a download link is cancelled unless the app takes the
//! download over, so nothing happened and nothing was said. The page (src/lib/util.ts `download`)
//! therefore hands the bytes to `save_download`, which writes them into the user's Downloads folder,
//! as a browser would, and answers with the path for the "Saved" notice.

use std::path::{Path, PathBuf};

use tauri::ipc::{InvokeBody, Request};
use tauri::Manager;

/// The header that carries the file name, as the hex of its UTF-8 bytes (headers are ASCII only).
const NAME_HEADER: &str = "x-file-name";

/// The file name alone: the page chooses it, so no folder in it may steer the file elsewhere.
pub fn safe_name(name: &str) -> String {
  let last = name.rsplit(['/', '\\']).next().unwrap_or("").trim();
  let clean: String = last.chars().filter(|c| !c.is_control() && *c != ':').collect();
  let clean = clean.trim_matches('.').trim().to_string();
  if clean.is_empty() { "download".to_string() } else { clean }
}

/// A path in `dir` that is not taken: "report.csv", then "report (1).csv", as browsers name them.
pub fn free_path(dir: &Path, name: &str, taken: &dyn Fn(&Path) -> bool) -> PathBuf {
  let first = dir.join(name);
  if !taken(&first) {
    return first;
  }
  let (stem, ext) = match name.rfind('.') {
    Some(dot) if dot > 0 => (&name[..dot], &name[dot..]),
    _ => (name, ""),
  };
  (1u32..).map(|n| dir.join(format!("{stem} ({n}){ext}"))).find(|p| !taken(p)).expect("some number is free")
}

fn from_hex(hex: &str) -> Option<String> {
  if hex.len() % 2 != 0 {
    return None;
  }
  let bytes: Option<Vec<u8>> = (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(hex.get(i..i + 2)?, 16).ok()).collect();
  String::from_utf8(bytes?).ok()
}

/// Write the bytes the page sends into the Downloads folder and return where they went.
#[tauri::command]
pub fn save_download(app: tauri::AppHandle, request: Request<'_>) -> Result<String, String> {
  let InvokeBody::Raw(bytes) = request.body() else { return Err("The file was not sent as bytes.".into()) };
  let name = request.headers().get(NAME_HEADER).and_then(|v| v.to_str().ok()).and_then(from_hex).unwrap_or_default();
  let dir = app.path().download_dir().map_err(|e| format!("The Downloads folder was not found: {e}"))?;
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let path = free_path(&dir, &safe_name(&name), &|p| p.exists());
  std::fs::write(&path, bytes).map_err(|e| format!("{} could not be written: {e}", path.display()))?;
  Ok(path.display().to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn keeps_only_the_file_name() {
    assert_eq!(safe_name("report.csv"), "report.csv");
    assert_eq!(safe_name("../../.ssh/authorized_keys"), "authorized_keys");
    assert_eq!(safe_name("C:\\Users\\me\\x.txt"), "x.txt");
    assert_eq!(safe_name("a/b/"), "download");
    assert_eq!(safe_name(".."), "download");
    assert_eq!(safe_name("  résumé final.pdf "), "résumé final.pdf");
    assert_eq!(safe_name("bad\u{0}name\n.txt"), "badname.txt");
  }

  #[test]
  fn numbers_a_name_that_is_taken() {
    let dir = Path::new("/d");
    let taken = |names: &'static [&'static str]| move |p: &Path| names.iter().any(|n| dir.join(n) == p);
    assert_eq!(free_path(dir, "a.csv", &taken(&[])), dir.join("a.csv"));
    assert_eq!(free_path(dir, "a.csv", &taken(&["a.csv"])), dir.join("a (1).csv"));
    assert_eq!(free_path(dir, "a.csv", &taken(&["a.csv", "a (1).csv"])), dir.join("a (2).csv"));
    assert_eq!(free_path(dir, "archive.tar.gz", &taken(&["archive.tar.gz"])), dir.join("archive.tar (1).gz"));
    assert_eq!(free_path(dir, "notes", &taken(&["notes"])), dir.join("notes (1)"));
    assert_eq!(free_path(dir, ".env", &taken(&[".env"])), dir.join(".env (1)"));
  }

  #[test]
  fn reads_the_name_from_hex() {
    assert_eq!(from_hex("722e637376").as_deref(), Some("r.csv"));
    assert_eq!(from_hex("72c3a9").as_deref(), Some("ré"));
    assert_eq!(from_hex("7"), None);
    assert_eq!(from_hex("zz"), None);
  }
}

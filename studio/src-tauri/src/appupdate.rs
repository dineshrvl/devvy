//! In-app updates for the public desktop app, without signing keys (docs/guide/install.md, "Updates").
//!
//! Each release carries update.json (deploy/build/publish.py): the version, what's new, and each
//! platform's installer with its sha256. The page cannot read it itself (GitHub's download redirects
//! have no CORS header), so the app reads it here. Installing downloads this computer's installer
//! into the Downloads folder, checks its sha256 against update.json (fetched over HTTPS from the
//! same release), and then:
//!   - Windows: runs the NSIS installer in its update mode (/P passive, /R start the app again,
//!     /UPDATE keep the user's shortcuts), and the app exits so the installer can replace it.
//!   - macOS: copies the new app out of the .dmg next to the running one, checks its signature (an
//!     ad-hoc one checks the files are intact), and after the app exits swaps the two and opens the
//!     new one. When that cannot be done (the app runs from a read-only place, or macOS moved it to
//!     a random path because it was never moved to Applications), it opens the .dmg instead and the
//!     page tells the user to drag the app to Applications.
//!   - Linux: opens the .deb with the system's software installer.
//!
//! The download and the install are two steps (as in a company edition's updater): the page fetches a
//! new version in the background when the user chose "Automatic" (`app_update_download`), and the
//! checked installer is kept as `Pending` until "Restart to update" (`app_update_install`), which
//! checks its sha256 once more before running it. An install that fails keeps the download, and so
//! does a restart of the app: an installer already in the Downloads folder with the right sha256 is
//! not fetched again. Nothing restarts by itself.
//!
//! Quitting with a downloaded update installs it only on macOS, and only when the new app could be
//! put next to the running one: the swap then happens after the app has exited, and nothing is
//! opened. Not on Windows, where installing means running the installer: it shows its own window
//! (and may ask for permission) after the user has quit, and its update mode opens the app again.
//! Not on Linux, where the system's software installer asks for the password.
//!
//! A company edition updates from its own server with the Tauri updater instead (src/updater.rs).
//! Files the app writes itself get no quarantine flag from macOS in a non-sandboxed app, but this
//! does not rely on it: a copy that is flagged only means macOS asks once more before it opens.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering as AtomicOrdering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// The latest release's update.json.
pub const FEED_URL: &str = "https://github.com/dineshrvl/devvy/releases/latest/download/update.json";
/// Installers are only ever downloaded from this repository's releases.
const ASSET_PREFIX: &str = "https://github.com/dineshrvl/devvy/releases/download/";
const RELEASE_PREFIX: &str = "https://github.com/dineshrvl/devvy/releases/";
const PROGRESS_EVENT: &str = "app-update-progress";
const CANCELLED: &str = "The download was cancelled.";

#[derive(Deserialize, Clone, Debug)]
pub struct Asset {
  pub file: String,
  pub url: String,
  pub sha256: String,
  #[serde(default)]
  pub size: Option<u64>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Feed {
  pub version: String,
  #[serde(default)]
  pub released: Option<String>,
  #[serde(default)]
  pub notes: Option<String>,
  pub url: String,
  #[serde(default)]
  pub platforms: HashMap<String, Asset>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Installer {
  file: String,
  size: Option<u64>,
  /// nsis, dmg or deb: what installing does on this computer.
  kind: &'static str,
}

/// What the page shows: the latest release, and the installer for this computer if it has one.
#[derive(Serialize, Clone, Debug)]
pub struct Offer {
  version: String,
  released: Option<String>,
  notes: Option<String>,
  url: String,
  current: String,
  newer: bool,
  platform: Option<&'static str>,
  installer: Option<Installer>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(tag = "kind", rename_all = "lowercase")]
#[cfg_attr(target_os = "linux", allow(dead_code))]
pub enum Outcome {
  /// The installer runs (Windows) or the new app is in place (macOS): the app is closing.
  Restarting { version: String },
  /// The installer is open for the user to finish (macOS .dmg, Linux .deb).
  Opened { version: String, path: String, platform: String },
}

#[derive(Serialize, Clone)]
struct Progress {
  done: u64,
  total: Option<u64>,
}

/// A downloaded installer whose sha256 matched the release's, waiting to be installed.
#[derive(Clone, Debug)]
pub struct Pending {
  version: String,
  path: PathBuf,
  sha256: String,
  #[cfg_attr(target_os = "windows", allow(dead_code))]
  platform: &'static str,
  /// macOS: (the running app, the new app copied next to it and checked), ready to be swapped.
  staged: Option<(PathBuf, PathBuf)>,
}

/// What the page hears when a download is kept: the version, and whether quitting installs it.
#[derive(Serialize, Clone, Debug)]
pub struct Ready {
  version: String,
  file: String,
  on_quit: bool,
}

/// One download or install at a time, the cancel button's flag, the kept download, and whether
/// quitting may install it (the user's "Automatic" choice; off until the page says so).
#[derive(Default)]
pub struct UpdateState {
  busy: AtomicBool,
  cancel: AtomicBool,
  auto: AtomicBool,
  pending: Mutex<Option<Pending>>,
}

// ---------------------------------------------------------------- pure parts (unit tested)

/// The update.json key for an OS and architecture (std::env::consts::OS and ARCH).
pub fn platform_key(os: &str, arch: &str) -> Option<&'static str> {
  match (os, arch) {
    ("windows", "x86_64") => Some("windows-x64"),
    ("macos", "aarch64") => Some("macos-arm64"),
    ("macos", "x86_64") => Some("macos-x64"),
    ("linux", "x86_64") => Some("linux-x64"),
    _ => None,
  }
}

/// (file extension, kind) of the installer a platform uses.
fn installer_kind(platform: &str) -> Option<(&'static str, &'static str)> {
  if platform.starts_with("windows-") {
    Some((".exe", "nsis"))
  } else if platform.starts_with("macos-") {
    Some((".dmg", "dmg"))
  } else if platform.starts_with("linux-") {
    Some((".deb", "deb"))
  } else {
    None
  }
}

fn numeric_version(v: &str) -> bool {
  let parts: Vec<&str> = v.split('.').collect();
  parts.len() == 3 && parts.iter().all(|p| !p.is_empty() && p.len() <= 9 && p.bytes().all(|b| b.is_ascii_digit()))
}

/// -1, 0 or 1 as Ordering, comparing dotted numeric versions; a leading v and anything after '-' are ignored.
pub fn compare_versions(a: &str, b: &str) -> Ordering {
  let parts = |v: &str| -> Vec<u64> {
    v.trim_start_matches('v').split('-').next().unwrap_or("").split('.').map(|n| n.parse().unwrap_or(0)).collect()
  };
  let (x, y) = (parts(a), parts(b));
  for i in 0..x.len().max(y.len()) {
    let d = x.get(i).copied().unwrap_or(0).cmp(&y.get(i).copied().unwrap_or(0));
    if d != Ordering::Equal {
      return d;
    }
  }
  Ordering::Equal
}

/// update.json, checked: a plain version and a page on this repository's releases.
pub fn parse_feed(text: &str) -> Result<Feed, String> {
  let feed: Feed = serde_json::from_str(text).map_err(|_| "The update information could not be read.".to_string())?;
  if !numeric_version(&feed.version) {
    return Err("The update information has no valid version.".into());
  }
  if !feed.url.starts_with(RELEASE_PREFIX) {
    return Err("The update information points somewhere unexpected.".into());
  }
  Ok(feed)
}

fn safe_file_name(name: &str) -> bool {
  !name.is_empty() && name.len() <= 100 && !name.starts_with('.') && name.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
}

/// This platform's installer from update.json, if it is one this app may download and run.
pub fn pick(feed: &Feed, platform: &str) -> Option<Asset> {
  let (ext, _) = installer_kind(platform)?;
  let a = feed.platforms.get(platform)?;
  let ok = a.url.starts_with(ASSET_PREFIX)
    && !a.url.contains("..")
    && a.url.ends_with(&format!("/{}", a.file))
    && safe_file_name(&a.file)
    && a.file.to_ascii_lowercase().ends_with(ext)
    && a.sha256.len() == 64
    && a.sha256.bytes().all(|b| b.is_ascii_hexdigit());
  ok.then(|| Asset { sha256: a.sha256.to_ascii_lowercase(), ..a.clone() })
}

pub fn offer(feed: &Feed, current: &str, platform: Option<&'static str>) -> Offer {
  let installer = platform.and_then(|p| pick(feed, p).map(|a| Installer { file: a.file, size: a.size, kind: installer_kind(p).map(|k| k.1).unwrap_or("") }));
  Offer {
    version: feed.version.clone(),
    released: feed.released.clone(),
    notes: feed.notes.clone(),
    url: feed.url.clone(),
    current: current.to_string(),
    newer: compare_versions(&feed.version, current) == Ordering::Greater,
    platform,
    installer,
  }
}

pub fn hex(bytes: &[u8]) -> String {
  bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn sha_matches(actual_hex: &str, expected_hex: &str) -> bool {
  actual_hex.len() == 64 && actual_hex.eq_ignore_ascii_case(expected_hex)
}

/// The name the download is saved under: Devvy-Studio_x64-setup.exe -> Devvy-Studio_2.0.24_x64-setup.exe.
pub fn saved_name(file: &str, version: &str) -> String {
  match file.strip_prefix("Devvy-Studio_") {
    Some(rest) => format!("Devvy-Studio_{version}_{rest}"),
    None => format!("{version}-{file}"),
  }
}

/// The sha256 of a file, as hex.
pub fn file_sha256(path: &Path) -> std::io::Result<String> {
  let mut file = std::fs::File::open(path)?;
  let mut hasher = Sha256::new();
  std::io::copy(&mut file, &mut hasher)?;
  Ok(hex(&hasher.finalize()))
}

/// Whether a kept download is still the one to install: the version the release has now, and newer than this app.
pub fn still_wanted(kept: &str, latest: &str, current: &str) -> bool {
  compare_versions(kept, latest) == Ordering::Equal && compare_versions(kept, current) == Ordering::Greater
}

/// Whether quitting installs a kept download: the user chose automatic updates, and the new app is
/// already next to the running one (macOS only; see the top of this file for Windows and Linux).
pub fn installs_on_quit(os: &str, auto: bool, staged: bool) -> bool {
  os == "macos" && auto && staged
}

// ---------------------------------------------------------------- network

fn client() -> Result<reqwest::Client, String> {
  reqwest::Client::builder()
    .user_agent(concat!("Devvy-Studio/", env!("CARGO_PKG_VERSION")))
    .connect_timeout(Duration::from_secs(20))
    .read_timeout(Duration::from_secs(60))
    .build()
    .map_err(|e| format!("Could not start the download: {e}"))
}

fn net_error(e: reqwest::Error) -> String {
  if e.is_timeout() {
    "The connection timed out. Check your internet connection and try again.".into()
  } else if e.is_connect() {
    "Could not reach github.com. Check your internet connection (or proxy) and try again.".into()
  } else {
    format!("The download failed: {e}")
  }
}

/// Why the release could not be read: GitHub was not reached (offline, a proxy), or it answered something unusable.
#[derive(Debug, PartialEq)]
pub enum FeedError {
  Unreachable(String),
  Bad(String),
}

impl From<FeedError> for String {
  fn from(e: FeedError) -> String {
    match e {
      FeedError::Unreachable(m) | FeedError::Bad(m) => m,
    }
  }
}

/// The latest release's update.json, or None when that release has none (built before this updater).
async fn fetch_feed() -> Result<Option<Feed>, FeedError> {
  let unreachable = |e: reqwest::Error| FeedError::Unreachable(net_error(e));
  let r = client().map_err(FeedError::Bad)?.get(FEED_URL).timeout(Duration::from_secs(30)).send().await.map_err(unreachable)?;
  if r.status() == reqwest::StatusCode::NOT_FOUND {
    return Ok(None);
  }
  if !r.status().is_success() {
    return Err(FeedError::Bad(format!("The update information could not be read (HTTP {}).", r.status().as_u16())));
  }
  let text = r.text().await.map_err(unreachable)?;
  parse_feed(&text).map(Some).map_err(FeedError::Bad)
}

/// Download to `<dir>/<name>`, checking the sha256; a cancelled or bad download leaves nothing behind.
async fn download(app: &AppHandle, state: &UpdateState, asset: &Asset, dir: &Path, name: &str) -> Result<PathBuf, String> {
  let mut resp = client()?.get(&asset.url).send().await.map_err(net_error)?;
  if !resp.status().is_success() {
    return Err(format!("The installer could not be downloaded (HTTP {}).", resp.status().as_u16()));
  }
  let total = resp.content_length().or(asset.size);
  let part = dir.join(format!("{name}.part"));
  let result = async {
    let mut file = std::fs::File::create(&part).map_err(|e| format!("Could not save the download in {}: {e}", dir.display()))?;
    let mut hasher = Sha256::new();
    let mut done = 0u64;
    let mut shown = Instant::now() - Duration::from_secs(1);
    while let Some(chunk) = resp.chunk().await.map_err(net_error)? {
      if state.cancel.load(AtomicOrdering::SeqCst) {
        return Err(CANCELLED.to_string());
      }
      file.write_all(&chunk).map_err(|e| format!("Could not save the download: {e}"))?;
      hasher.update(&chunk);
      done += chunk.len() as u64;
      if shown.elapsed() >= Duration::from_millis(150) {
        shown = Instant::now();
        let _ = app.emit(PROGRESS_EVENT, Progress { done, total });
      }
    }
    file.flush().and_then(|_| file.sync_all()).map_err(|e| format!("Could not save the download: {e}"))?;
    let _ = app.emit(PROGRESS_EVENT, Progress { done, total: Some(done) });
    if !sha_matches(&hex(&hasher.finalize()), &asset.sha256) {
      return Err("The downloaded installer does not match the release's checksum, so it was deleted and nothing was installed. Try again later.".into());
    }
    Ok(())
  }
  .await;
  if let Err(e) = result {
    let _ = std::fs::remove_file(&part);
    return Err(e);
  }
  let dest = dir.join(name);
  let _ = std::fs::remove_file(&dest);
  std::fs::rename(&part, &dest).map_err(|e| format!("Could not save the download: {e}"))?;
  Ok(dest)
}

fn download_dir(app: &AppHandle) -> PathBuf {
  app.path().download_dir().ok().filter(|d| d.is_dir()).unwrap_or_else(std::env::temp_dir)
}

/// Close the app a moment after answering the page, so the installer or the swap can go ahead.
#[cfg_attr(target_os = "linux", allow(dead_code))]
fn exit_soon(app: &AppHandle) {
  let app = app.clone();
  std::thread::spawn(move || {
    std::thread::sleep(Duration::from_millis(600));
    app.exit(0);
  });
}

// ---------------------------------------------------------------- installing, per system

#[cfg(target_os = "windows")]
fn run_installer(app: &AppHandle, pending: &Pending) -> Result<Outcome, String> {
  let (path, version) = (pending.path.as_path(), pending.version.as_str());
  // The Tauri NSIS installer's update mode, as the Tauri updater runs it: /P passive (progress only),
  // /R start the app when done, /UPDATE keep the user's shortcut choices. It waits for the app to close.
  std::process::Command::new(path)
    .args(["/P", "/R", "/UPDATE"])
    .spawn()
    .map_err(|e| format!("The installer could not be started: {e}. It is saved at {}; run it yourself.", path.display()))?;
  exit_soon(app);
  Ok(Outcome::Restarting { version: version.into() })
}

#[cfg(target_os = "macos")]
fn run_installer(app: &AppHandle, pending: &Pending) -> Result<Outcome, String> {
  let (path, version, platform) = (pending.path.as_path(), pending.version.as_str(), pending.platform);
  // The copy made when the download finished, if it is still there; else it is made now.
  let staged = match &pending.staged {
    Some((bundle, staged)) if staged.is_dir() => Ok((bundle.clone(), staged.clone())),
    _ => mac::stage_bundle(path),
  };
  match staged {
    Ok((bundle, staged)) => {
      mac::swap_after_exit(&bundle, &staged, true)?;
      exit_soon(app);
      Ok(Outcome::Restarting { version: version.into() })
    }
    Err(why) => {
      log::warn!("update: replacing the app in place is not possible ({why}); opening the disk image");
      open_file(path)?;
      Ok(Outcome::Opened { version: version.into(), path: path.display().to_string(), platform: platform.into() })
    }
  }
}

#[cfg(target_os = "linux")]
fn run_installer(_app: &AppHandle, pending: &Pending) -> Result<Outcome, String> {
  let (path, version, platform) = (pending.path.as_path(), pending.version.as_str(), pending.platform);
  // The system's software installer (GNOME Software, App Center, Discover, GDebi) installs the .deb
  // over the current version after asking for the password. Without one, the page shows the command.
  let _ = open_file(path);
  Ok(Outcome::Opened { version: version.into(), path: path.display().to_string(), platform: platform.into() })
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
fn run_installer(_app: &AppHandle, pending: &Pending) -> Result<Outcome, String> {
  let (path, version, platform) = (pending.path.as_path(), pending.version.as_str(), pending.platform);
  Ok(Outcome::Opened { version: version.into(), path: path.display().to_string(), platform: platform.into() })
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn open_file(path: &Path) -> Result<(), String> {
  let opener = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
  std::process::Command::new(opener)
    .arg(path)
    .stdin(std::process::Stdio::null())
    .stdout(std::process::Stdio::null())
    .stderr(std::process::Stdio::null())
    .spawn()
    .map(|_| ())
    .map_err(|e| format!("Could not open {}: {e}", path.display()))
}

#[cfg(target_os = "macos")]
mod mac {
  use std::path::{Path, PathBuf};
  use std::process::{Command, Stdio};

  fn run(cmd: &str, args: &[&std::ffi::OsStr]) -> Result<(), String> {
    let out = Command::new(cmd).args(args).stdin(Stdio::null()).output().map_err(|e| format!("{cmd}: {e}"))?;
    if out.status.success() {
      Ok(())
    } else {
      Err(format!("{cmd} failed: {}", String::from_utf8_lossy(&out.stderr).trim()))
    }
  }

  /// The running app's bundle (…/Devvy Studio.app), if it is one this can replace.
  fn running_bundle() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let bundle = exe
      .ancestors()
      .find(|p| p.extension().is_some_and(|e| e == "app"))
      .ok_or("not running from an app bundle")?
      .to_path_buf();
    let text = bundle.to_string_lossy();
    if text.contains("/AppTranslocation/") || text.starts_with("/Volumes/") {
      return Err("the app runs from a temporary or read-only place".into());
    }
    Ok(bundle)
  }

  /// Copy the new app out of the disk image next to the running one, and check it. (bundle, staged copy)
  pub fn stage_bundle(dmg: &Path) -> Result<(PathBuf, PathBuf), String> {
    let bundle = running_bundle()?;
    let parent = bundle.parent().ok_or("no folder above the app")?;
    let name = bundle.file_name().ok_or("no app name")?.to_string_lossy().to_string();
    let staged = parent.join(format!(".{name}.update"));
    let mount = std::env::temp_dir().join(format!("devvy-update-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&staged);
    std::fs::create_dir_all(&mount).map_err(|e| e.to_string())?;
    run("hdiutil", &["attach".as_ref(), "-nobrowse".as_ref(), "-noautoopen".as_ref(), "-readonly".as_ref(), "-mountpoint".as_ref(), mount.as_os_str(), dmg.as_os_str()])?;
    let copied = (|| {
      let src = std::fs::read_dir(&mount)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .find(|p| p.extension().is_some_and(|e| e == "app"))
        .ok_or("no app in the disk image")?;
      run("ditto", &[src.as_os_str(), staged.as_os_str()])?;
      // Checks every file against the bundle's (ad-hoc) signature: a damaged copy is not installed.
      run("codesign", &["--verify".as_ref(), "--deep".as_ref(), staged.as_os_str()])
    })();
    let _ = run("hdiutil", &["detach".as_ref(), mount.as_os_str(), "-force".as_ref()]);
    let _ = std::fs::remove_dir(&mount);
    if let Err(e) = copied {
      let _ = std::fs::remove_dir_all(&staged);
      return Err(e);
    }
    Ok((bundle, staged))
  }

  /// Once this app has exited: move it aside, move the new one in (or put the old one back), and
  /// open it when `reopen` (an update the user restarted for; not when the app was quit).
  pub fn swap_after_exit(bundle: &Path, staged: &Path, reopen: bool) -> Result<(), String> {
    let old = bundle.with_file_name(format!(".{}.old", bundle.file_name().unwrap_or_default().to_string_lossy()));
    const SCRIPT: &str = r#"pid="$1"; cur="$2"; new="$3"; old="$4"; reopen="$5"
i=0; while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 600 ]; do sleep 0.1; i=$((i+1)); done
rm -rf "$old"
if mv "$cur" "$old"; then
  if mv "$new" "$cur"; then rm -rf "$old"; else mv "$old" "$cur"; fi
fi
if [ "$reopen" = 1 ]; then open "$cur"; fi"#;
    Command::new("/bin/sh")
      .arg("-c")
      .arg(SCRIPT)
      .arg("sh")
      .arg(std::process::id().to_string())
      .arg(bundle)
      .arg(staged)
      .arg(&old)
      .arg(if reopen { "1" } else { "0" })
      .stdin(Stdio::null())
      .stdout(Stdio::null())
      .stderr(Stdio::null())
      .spawn()
      .map(|_| ())
      .map_err(|e| format!("Could not start the update: {e}"))
  }
}

// ---------------------------------------------------------------- commands

fn this_platform() -> Option<&'static str> {
  platform_key(std::env::consts::OS, std::env::consts::ARCH)
}

/// The latest release and this computer's installer, or None when the latest release has no update.json.
#[tauri::command]
pub async fn app_update_check(app: AppHandle) -> Result<Option<Offer>, String> {
  let current = app.package_info().version.to_string();
  Ok(fetch_feed().await.map_err(String::from)?.map(|f| offer(&f, &current, this_platform())))
}

/// One download or install at a time: the flag is given back when this is dropped.
struct Busy<'a>(&'a UpdateState);

impl<'a> Busy<'a> {
  fn take(state: &'a UpdateState) -> Result<Self, String> {
    if state.busy.swap(true, AtomicOrdering::SeqCst) {
      return Err("An update is already being downloaded.".into());
    }
    state.cancel.store(false, AtomicOrdering::SeqCst);
    Ok(Busy(state))
  }
}

impl Drop for Busy<'_> {
  fn drop(&mut self) {
    self.0.busy.store(false, AtomicOrdering::SeqCst);
  }
}

fn kept(state: &UpdateState) -> Option<Pending> {
  state.pending.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

fn keep(state: &UpdateState, pending: Option<Pending>) {
  *state.pending.lock().unwrap_or_else(|e| e.into_inner()) = pending;
}

fn ready(state: &UpdateState, p: &Pending) -> Ready {
  Ready {
    version: p.version.clone(),
    file: p.path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
    on_quit: installs_on_quit(std::env::consts::OS, state.auto.load(AtomicOrdering::SeqCst), p.staged.is_some()),
  }
}

async fn sha_of(path: PathBuf) -> Option<String> {
  tauri::async_runtime::spawn_blocking(move || file_sha256(&path).ok()).await.ok().flatten()
}

/// macOS: copy the new app out of the disk image next to the running one, so that "Restart to
/// update" and quitting only have to swap the two. None when that cannot be done here.
#[cfg(target_os = "macos")]
async fn stage(dmg: PathBuf) -> Option<(PathBuf, PathBuf)> {
  match tauri::async_runtime::spawn_blocking(move || mac::stage_bundle(&dmg)).await {
    Ok(Ok(pair)) => Some(pair),
    Ok(Err(why)) => {
      log::warn!("update: the new app could not be put next to this one ({why})");
      None
    }
    Err(_) => None,
  }
}

#[cfg(not(target_os = "macos"))]
async fn stage(_installer: PathBuf) -> Option<(PathBuf, PathBuf)> {
  None
}

/// The latest release's installer for this computer, downloaded and checked (or the one kept from
/// before, when it is still that release's), kept in `state` for the install.
async fn fetch(app: &AppHandle, state: &UpdateState) -> Result<Pending, String> {
  let current = app.package_info().version.to_string();
  let before = kept(state);
  let feed = match fetch_feed().await {
    Ok(feed) => feed.ok_or("There is no update to install.")?,
    // Offline now, with a checked download of a newer version kept from before: that one installs.
    Err(FeedError::Unreachable(why)) => {
      return before.filter(|p| compare_versions(&p.version, &current) == Ordering::Greater && p.path.is_file()).ok_or(why);
    }
    Err(e) => return Err(e.into()),
  };
  if compare_versions(&feed.version, &current) != Ordering::Greater {
    return Err(format!("This is already the latest version ({current})."));
  }
  let platform = this_platform().ok_or("There is no installer for this kind of computer.")?;
  let asset = pick(&feed, platform).ok_or_else(|| format!("Version {} has no installer for this computer yet.", feed.version))?;
  if let Some(p) = &before {
    if still_wanted(&p.version, &feed.version, &current) && p.sha256 == asset.sha256 && p.path.is_file() {
      return Ok(p.clone());
    }
  }
  let dir = download_dir(app);
  let name = saved_name(&asset.file, &feed.version);
  let dest = dir.join(&name);
  // Downloaded before (an earlier run of the app, or an install that failed): not fetched again.
  let have = dest.is_file() && sha_of(dest.clone()).await.is_some_and(|h| sha_matches(&h, &asset.sha256));
  let path = if have { dest } else { download(app, state, &asset, &dir, &name).await? };
  let staged = stage(path.clone()).await;
  let pending = Pending { version: feed.version.clone(), path, sha256: asset.sha256.clone(), platform, staged };
  // An older version's download that was never installed is not left behind.
  if let Some(old) = before {
    if old.path != pending.path {
      let _ = std::fs::remove_file(&old.path);
    }
  }
  keep(state, Some(pending.clone()));
  Ok(pending)
}

/// Download and check the latest release's installer (newer than this app only) and keep it for
/// `app_update_install`. `auto`: the user's choice, when the page sends it (see `app_update_auto`).
#[tauri::command]
pub async fn app_update_download(app: AppHandle, auto: Option<bool>) -> Result<Ready, String> {
  let state = app.state::<UpdateState>();
  if let Some(on) = auto {
    state.auto.store(on, AtomicOrdering::SeqCst);
  }
  let _busy = Busy::take(&state)?;
  let pending = fetch(&app, &state).await?;
  Ok(ready(&state, &pending))
}

/// Start installing the latest release: the kept download, or downloading it first.
#[tauri::command]
pub async fn app_update_install(app: AppHandle) -> Result<Outcome, String> {
  let state = app.state::<UpdateState>();
  let _busy = Busy::take(&state)?;
  // Asks the release again: a kept download of a version that is no longer the latest is replaced.
  let pending = fetch(&app, &state).await?;
  // The file has been in the Downloads folder since it was checked: check it again before running it.
  if !sha_of(pending.path.clone()).await.is_some_and(|h| sha_matches(&h, &pending.sha256)) {
    keep(&state, None);
    let _ = std::fs::remove_file(&pending.path);
    return Err("The downloaded installer has changed since it was checked, so it was deleted and nothing was installed. Try again.".into());
  }
  // A failed install keeps the download (it stays in `state`): the next try does not fetch it again.
  let outcome = run_installer(&app, &pending)?;
  if matches!(outcome, Outcome::Restarting { .. }) {
    // The app is closing for this install: quitting must not start a second one.
    keep(&state, None);
  }
  Ok(outcome)
}

/// The user's choice in Settings: "Automatic" lets quitting install a downloaded update (macOS).
/// Answers whether quitting installs the download kept now.
#[tauri::command]
pub fn app_update_auto(app: AppHandle, on: bool) -> bool {
  let state = app.state::<UpdateState>();
  state.auto.store(on, AtomicOrdering::SeqCst);
  kept(&state).is_some_and(|p| installs_on_quit(std::env::consts::OS, on, p.staged.is_some()))
}

/// The app is quitting. With "Automatic" chosen and a checked update already next to the app
/// (macOS), swap the two once this process has exited, so the next start is the new version.
pub fn install_on_exit(app: &AppHandle) {
  let Some(state) = app.try_state::<UpdateState>() else { return };
  let Some(pending) = kept(&state) else { return };
  if !installs_on_quit(std::env::consts::OS, state.auto.load(AtomicOrdering::SeqCst), pending.staged.is_some()) {
    return;
  }
  #[cfg(target_os = "macos")]
  {
    let Some((bundle, staged)) = &pending.staged else { return };
    if !staged.is_dir() {
      return;
    }
    match mac::swap_after_exit(bundle, staged, false) {
      Ok(()) => {
        keep(&state, None);
        log::info!("update {} is installed as the app quits", pending.version);
      }
      Err(e) => log::warn!("update {} was not installed on quit: {e}", pending.version),
    }
  }
}

/// Stop a download in progress (it is deleted).
#[tauri::command]
pub fn app_update_cancel(app: AppHandle) {
  app.state::<UpdateState>().cancel.store(true, AtomicOrdering::SeqCst);
}

#[cfg(test)]
mod tests {
  use super::*;

  fn feed() -> Feed {
    parse_feed(
      r#"{"version":"2.0.24","tag":"v2.0.24","released":"2026-12-11","notes":"New","url":"https://github.com/dineshrvl/devvy/releases/tag/v2.0.24",
      "platforms":{
        "windows-x64":{"file":"Devvy-Studio_x64-setup.exe","url":"https://github.com/dineshrvl/devvy/releases/download/v2.0.24/Devvy-Studio_x64-setup.exe","sha256":"ABCDEF0123456789abcdef0123456789abcdef0123456789abcdef0123456789","size":5},
        "macos-arm64":{"file":"Devvy-Studio_aarch64.dmg","url":"https://github.com/dineshrvl/devvy/releases/download/v2.0.24/Devvy-Studio_aarch64.dmg","sha256":"0000000000000000000000000000000000000000000000000000000000000000"},
        "macos-x64":{"file":"Devvy-Studio_x64.dmg","url":"https://evil.example/releases/download/v2.0.24/Devvy-Studio_x64.dmg","sha256":"0000000000000000000000000000000000000000000000000000000000000000"},
        "linux-x64":{"file":"Devvy-Studio_amd64.exe","url":"https://github.com/dineshrvl/devvy/releases/download/v2.0.24/Devvy-Studio_amd64.exe","sha256":"0000000000000000000000000000000000000000000000000000000000000000"}
      }}"#,
    )
    .unwrap()
  }

  #[test]
  fn platform_keys() {
    assert_eq!(platform_key("windows", "x86_64"), Some("windows-x64"));
    assert_eq!(platform_key("macos", "aarch64"), Some("macos-arm64"));
    assert_eq!(platform_key("macos", "x86_64"), Some("macos-x64"));
    assert_eq!(platform_key("linux", "x86_64"), Some("linux-x64"));
    assert_eq!(platform_key("linux", "aarch64"), None);
    assert_eq!(platform_key("windows", "aarch64"), None);
  }

  #[test]
  fn picks_only_safe_installers() {
    let f = feed();
    let w = pick(&f, "windows-x64").unwrap();
    assert_eq!(w.file, "Devvy-Studio_x64-setup.exe");
    assert_eq!(w.sha256, "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789");
    assert!(pick(&f, "macos-arm64").is_some());
    assert!(pick(&f, "macos-x64").is_none(), "another host");
    assert!(pick(&f, "linux-x64").is_none(), "wrong kind of file for Linux");
    assert!(pick(&f, "freebsd-x64").is_none());
    let mut bad = f.clone();
    bad.platforms.get_mut("windows-x64").unwrap().sha256 = "abc".into();
    assert!(pick(&bad, "windows-x64").is_none(), "no valid checksum");
    let mut bad = f.clone();
    bad.platforms.get_mut("windows-x64").unwrap().url = "https://github.com/dineshrvl/devvy/releases/download/v2.0.24/../../x/Devvy-Studio_x64-setup.exe".into();
    assert!(pick(&bad, "windows-x64").is_none(), "path tricks");
    let mut bad = f;
    bad.platforms.get_mut("windows-x64").unwrap().file = "../x.exe".into();
    assert!(pick(&bad, "windows-x64").is_none(), "unsafe file name");
  }

  #[test]
  fn offers_newer_versions_with_this_computers_installer() {
    let f = feed();
    let o = offer(&f, "2.0.0", Some("windows-x64"));
    assert!(o.newer);
    assert_eq!(o.installer, Some(Installer { file: "Devvy-Studio_x64-setup.exe".into(), size: Some(5), kind: "nsis" }));
    assert!(!offer(&f, "2.0.24", Some("windows-x64")).newer);
    assert!(!offer(&f, "2.1.0", Some("windows-x64")).newer);
    assert_eq!(offer(&f, "2.0.0", Some("macos-arm64")).installer.unwrap().kind, "dmg");
    assert!(offer(&f, "2.0.0", None).installer.is_none());
  }

  #[test]
  fn refuses_bad_feeds() {
    assert!(parse_feed("not json").is_err());
    assert!(parse_feed(r#"{"version":"2.0","url":"https://github.com/dineshrvl/devvy/releases/tag/x"}"#).is_err());
    assert!(parse_feed(r#"{"version":"2.0.1-beta","url":"https://github.com/dineshrvl/devvy/releases/tag/x"}"#).is_err());
    assert!(parse_feed(r#"{"version":"2.0.1","url":"https://example.com/"}"#).is_err());
    assert!(parse_feed(r#"{"version":"2.0.1","url":"https://github.com/dineshrvl/devvy/releases/tag/v2.0.1"}"#).unwrap().platforms.is_empty());
  }

  #[test]
  fn compares_versions() {
    assert_eq!(compare_versions("2.0.24", "2.0.0"), Ordering::Greater);
    assert_eq!(compare_versions("2.0.9", "2.0.10"), Ordering::Less);
    assert_eq!(compare_versions("v2.0.0", "2.0"), Ordering::Equal);
    assert_eq!(compare_versions("2.1.0", "2.0.99"), Ordering::Greater);
  }

  #[test]
  fn checks_sha256() {
    let digest = hex(&Sha256::digest(b"hello"));
    assert_eq!(digest, "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
    assert!(sha_matches(&digest, &digest.to_uppercase()));
    assert!(!sha_matches(&digest, &hex(&Sha256::digest(b"hello!"))));
    assert!(!sha_matches("", ""));
  }

  #[test]
  fn hashes_a_file_as_the_download_was_hashed() {
    let path = std::env::temp_dir().join(format!("devvy-update-test-{}", std::process::id()));
    std::fs::write(&path, b"hello").unwrap();
    let digest = file_sha256(&path).unwrap();
    assert!(sha_matches(&digest, "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"));
    std::fs::write(&path, b"hello!").unwrap();
    assert!(!sha_matches(&file_sha256(&path).unwrap(), &digest), "a file changed after the check is not installed");
    std::fs::remove_file(&path).unwrap();
    assert!(file_sha256(&path).is_err());
  }

  #[test]
  fn a_kept_download_is_used_only_for_the_latest_newer_version() {
    assert!(still_wanted("2.0.24", "2.0.24", "2.0.23"));
    assert!(!still_wanted("2.0.24", "2.0.25", "2.0.23"), "a newer release replaces it");
    assert!(!still_wanted("2.0.24", "2.0.24", "2.0.24"), "already installed");
    assert!(!still_wanted("2.0.24", "2.0.24", "2.1.0"), "never a downgrade");
  }

  #[test]
  fn quitting_installs_only_on_macos_with_automatic_updates_and_the_app_in_place() {
    assert!(installs_on_quit("macos", true, true));
    assert!(!installs_on_quit("macos", false, true), "Ask first: only when the user restarts for it");
    assert!(!installs_on_quit("macos", true, false), "the disk image has to be opened by the user");
    assert!(!installs_on_quit("windows", true, true), "the installer would open the app again");
    assert!(!installs_on_quit("linux", true, true), "the software installer asks for the password");
  }

  #[test]
  fn names_the_download_with_its_version() {
    assert_eq!(saved_name("Devvy-Studio_x64-setup.exe", "2.0.24"), "Devvy-Studio_2.0.24_x64-setup.exe");
    assert_eq!(saved_name("other.deb", "2.0.24"), "2.0.24-other.deb");
  }
}

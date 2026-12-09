//! The local engine (backend/engine.py, contract in docs/engine.md), started by the desktop app so
//! the user never runs a server.
//!
//! At start, before the main window exists:
//! - reuse a running engine named by `<data dir>/engine.json` if its process is alive and
//!   `GET <url>/api/` answers;
//! - otherwise find the engine binary (DEVVY_ENGINE_BIN, the copy bundled in the app's resources,
//!   or one downloaded into `<data dir>/engine/`) and start it on a free 127.0.0.1 port with a fresh
//!   key in DEVVY_ENGINE_KEY.
//!
//! The window gets `window.__DEVVY_ENGINE__ = {url, key}` in an initialization script. A watcher
//! thread restarts an engine we started (same port and key, so the page needs nothing new) up to
//! 3 times in 5 minutes. If the engine changes address (an engine we did not start went away and
//! we started our own), the page is told with the `devvy:engine` event.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

pub const KEY_ENV: &str = "DEVVY_ENGINE_KEY";
pub const BIN_ENV: &str = "DEVVY_ENGINE_BIN";
pub const DATA_DIR_ENV: &str = "DEVVY_DATA_DIR";
/// Sent to the page when the engine's address or key changes.
pub const EVENT: &str = "devvy:engine";
/// "One engine per user": the engine exits with this code when engine.json names a live engine.
pub const EXIT_ALREADY_RUNNING: i32 = 3;
/// The engine was asked to restart (POST /api/engine/restart by this app): start it again.
pub const EXIT_RESTART: i32 = 75;
/// The engine was stopped at this app's request (POST /api/engine/stop): do not start it again.
pub const EXIT_STOPPED: i32 = 76;
/// How long the engine gets to finish and clean up (its helpers, its temp folder) before it is killed.
const STOP_GRACE: Duration = Duration::from_secs(8);

const MAX_RESTARTS: usize = 3;
const RESTART_WINDOW: Duration = Duration::from_secs(5 * 60);
const REUSE_TIMEOUT: Duration = Duration::from_millis(1000);
const TICK: Duration = Duration::from_millis(500);
/// How often an engine we did not start is health-checked, and how many misses mean it is gone.
const FOREIGN_CHECK_EVERY: Duration = Duration::from_secs(5);
const FOREIGN_MISSES: u32 = 2;
const LOG_MAX_BYTES: u64 = 5 * 1024 * 1024;

#[cfg(windows)]
pub const BIN_NAME: &str = "devvy-engine.exe";
#[cfg(not(windows))]
pub const BIN_NAME: &str = "devvy-engine";

// ---------------------------------------------------------------------------------------------
// Pure parts (unit-tested)
// ---------------------------------------------------------------------------------------------

/// `<data dir>/engine.json`, as the engine writes it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct EngineFile {
  pub url: String,
  pub key: String,
  #[serde(default)]
  pub pid: i64,
  #[serde(default)]
  pub port: Option<u16>,
  #[serde(default)]
  pub version: Option<String>,
  #[serde(default)]
  pub owner: Option<String>,
  #[serde(default)]
  pub started: Option<i64>,
}

/// engine.json, if it is well formed and points at this computer only.
pub fn parse_engine_file(text: &str) -> Option<EngineFile> {
  let mut f: EngineFile = serde_json::from_str(text).ok()?;
  if f.key.is_empty() || f.pid <= 0 || f.pid > u32::MAX as i64 {
    return None;
  }
  local_addr(&f.url)?;
  f.url = f.url.trim_end_matches('/').to_string();
  Some(f)
}

/// `(Host header, port)` for an `http://127.0.0.1:<port>` or `http://localhost:<port>` URL. Any
/// other URL is refused: the key must never be sent anywhere else.
pub fn local_addr(url: &str) -> Option<(String, u16)> {
  let rest = url.strip_prefix("http://")?;
  let authority = rest.split('/').next()?;
  let (host, port) = authority.rsplit_once(':')?;
  if host != "127.0.0.1" && host != "localhost" {
    return None;
  }
  let port: u16 = port.parse().ok()?;
  if port == 0 {
    return None;
  }
  Some((authority.to_string(), port))
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Os {
  Mac,
  Windows,
  Other,
}

impl Os {
  pub fn current() -> Os {
    if cfg!(target_os = "macos") {
      Os::Mac
    } else if cfg!(windows) {
      Os::Windows
    } else {
      Os::Other
    }
  }
}

/// Same rules as `data_dir()` in backend/engine.py.
pub fn data_dir_for(os: Os, env: &dyn Fn(&str) -> Option<String>, home: &Path) -> PathBuf {
  let var = |k: &str| env(k).filter(|v| !v.is_empty());
  if let Some(d) = var(DATA_DIR_ENV) {
    return PathBuf::from(d);
  }
  match os {
    Os::Mac => home.join("Library").join("Application Support").join("Devvy Studio"),
    Os::Windows => var("APPDATA").map(PathBuf::from).unwrap_or_else(|| home.to_path_buf()).join("Devvy Studio"),
    Os::Other => var("XDG_DATA_HOME")
      .map(PathBuf::from)
      .unwrap_or_else(|| home.join(".local").join("share"))
      .join("devvy-studio"),
  }
}

fn home_dir() -> PathBuf {
  let var = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty());
  let home = if cfg!(windows) { var("USERPROFILE").or_else(|| var("HOME")) } else { var("HOME") };
  home.map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."))
}

pub fn data_dir() -> PathBuf {
  data_dir_for(Os::current(), &|k| std::env::var(k).ok(), &home_dir())
}

/// 32 random bytes from the OS, base64url without padding (43 characters).
pub fn generate_key() -> io::Result<String> {
  let mut buf = [0u8; 32];
  getrandom::getrandom(&mut buf).map_err(|e| io::Error::other(e.to_string()))?;
  Ok(base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(buf))
}

/// A free port on 127.0.0.1: bind port 0, read it, let it go.
pub fn pick_port() -> io::Result<u16> {
  let l = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
  Ok(l.local_addr()?.port())
}

/// A JSON value written so it is safe inside a JavaScript program (JSON is not quite a subset of
/// older JavaScript: U+2028 and U+2029 end a line there). `<` is escaped too, harmlessly.
pub fn js_value(v: &serde_json::Value) -> String {
  serde_json::to_string(v)
    .unwrap_or_else(|_| "null".into())
    .replace('\u{2028}', "\\u2028")
    .replace('\u{2029}', "\\u2029")
    .replace('<', "\\u003c")
}

/// The initialization script that hands the engine to the page before it loads.
pub fn init_script(url: &str, key: &str) -> String {
  let v = serde_json::json!({ "url": url, "key": key });
  format!("window.__DEVVY_ENGINE__ = {};", js_value(&v))
}

/// Up to `MAX_RESTARTS` within `RESTART_WINDOW`. Records the restart when it is allowed.
pub fn allow_restart(history: &mut Vec<Instant>, now: Instant) -> bool {
  history.retain(|t| now.saturating_duration_since(*t) < RESTART_WINDOW);
  if history.len() >= MAX_RESTARTS {
    return false;
  }
  history.push(now);
  true
}

/// Where the engine may be, in order. A PyInstaller folder holds `devvy-engine/devvy-engine`, so
/// both `engine/devvy-engine/devvy-engine` and a lone `engine/devvy-engine` are accepted.
pub fn binary_candidates(env_bin: Option<PathBuf>, resource_dir: Option<&Path>, data_dir: &Path) -> Vec<PathBuf> {
  let mut out = Vec::new();
  if let Some(b) = env_bin {
    out.push(b);
  }
  for base in resource_dir.into_iter().chain(std::iter::once(data_dir)) {
    let dir = base.join("engine");
    out.push(dir.join("devvy-engine").join(BIN_NAME));
    out.push(dir.join(BIN_NAME));
  }
  out
}

pub fn find_binary(resource_dir: Option<&Path>, data_dir: &Path) -> Option<PathBuf> {
  let env_bin = std::env::var_os(BIN_ENV).filter(|v| !v.is_empty()).map(PathBuf::from);
  binary_candidates(env_bin, resource_dir, data_dir).into_iter().find(|p| p.is_file())
}

// ---------------------------------------------------------------------------------------------
// The operating system
// ---------------------------------------------------------------------------------------------

#[cfg(unix)]
pub fn pid_alive(pid: i64) -> bool {
  if pid <= 0 || pid > i32::MAX as i64 {
    return false;
  }
  // Signal 0 checks the process exists without touching it.
  let r = unsafe { libc::kill(pid as libc::pid_t, 0) };
  r == 0 || io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

#[cfg(windows)]
pub fn pid_alive(pid: i64) -> bool {
  use windows_sys::Win32::Foundation::CloseHandle;
  use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
  const STILL_ACTIVE: u32 = 259;
  if pid <= 0 || pid > u32::MAX as i64 {
    return false;
  }
  unsafe {
    let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid as u32);
    if h.is_null() {
      return false;
    }
    let mut code: u32 = 0;
    let ok = GetExitCodeProcess(h, &mut code);
    CloseHandle(h);
    ok != 0 && code == STILL_ACTIVE
  }
}

/// `GET <url>/api/` answers 200 within `timeout`. Plain HTTP/1.1 over a socket to 127.0.0.1.
pub fn health(url: &str, timeout: Duration) -> bool {
  let Some((host, port)) = local_addr(url) else { return false };
  let deadline = Instant::now() + timeout;
  let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
  let Ok(mut s) = TcpStream::connect_timeout(&addr, timeout) else { return false };
  let left = deadline.saturating_duration_since(Instant::now()).max(Duration::from_millis(50));
  let _ = s.set_read_timeout(Some(left));
  let _ = s.set_write_timeout(Some(left));
  let req = format!("GET /api/ HTTP/1.1\r\nHost: {host}\r\nAccept: application/json\r\nConnection: close\r\n\r\n");
  if s.write_all(req.as_bytes()).is_err() {
    return false;
  }
  let mut buf = [0u8; 64];
  let mut got = 0;
  while got < buf.len() {
    match s.read(&mut buf[got..]) {
      Ok(0) => break,
      Ok(n) => {
        got += n;
        if buf[..got].contains(&b'\n') {
          break;
        }
      }
      Err(_) => break,
    }
  }
  status_ok(&buf[..got])
}

/// The first line of an HTTP response says 200.
pub fn status_ok(head: &[u8]) -> bool {
  let line = String::from_utf8_lossy(head);
  let mut parts = line.lines().next().unwrap_or("").split_whitespace();
  matches!((parts.next(), parts.next()), (Some(v), Some("200")) if v.starts_with("HTTP/1."))
}

/// engine.json of a live engine, or None.
pub fn read_live_info(data_dir: &Path) -> Option<EngineFile> {
  let text = fs::read_to_string(data_dir.join("engine.json")).ok()?;
  let f = parse_engine_file(&text)?;
  pid_alive(f.pid).then_some(f)
}

fn open_log(data_dir: &Path) -> io::Result<File> {
  let dir = data_dir.join("logs");
  fs::create_dir_all(&dir)?;
  let path = dir.join("engine.log");
  if fs::metadata(&path).map(|m| m.len() > LOG_MAX_BYTES).unwrap_or(false) {
    let _ = fs::rename(&path, dir.join("engine.log.1"));
  }
  let mut f = OpenOptions::new().create(true).append(true).open(&path)?;
  let _ = writeln!(f, "--- devvy studio: starting the engine (unix time {}) ---", unix_now());
  Ok(f)
}

fn unix_now() -> u64 {
  std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn spawn(bin: &Path, port: u16, key: &str, data_dir: &Path) -> io::Result<Child> {
  let mut cmd = Command::new(bin);
  cmd
    .arg("--port")
    .arg(port.to_string())
    .arg("--owner")
    .arg("desktop")
    .arg("--parent-pid")
    .arg(std::process::id().to_string())
    // The key goes in the environment, never in the arguments (the process list shows those).
    .env(KEY_ENV, key)
    .stdin(Stdio::null());
  // A company edition built without licensing (DEVVY_EDITION_UNLOCKED=1 when the app is compiled,
  // docs/guide/company-edition.md) starts its engine unlocked. Fixed at build time: any other build
  // never passes the switch on, even if it is set in the environment the app was started from.
  if option_env!("DEVVY_EDITION_UNLOCKED") == Some("1") {
    cmd.env("DEVVY_EDITION_UNLOCKED", "1");
  } else {
    cmd.env_remove("DEVVY_EDITION_UNLOCKED");
  }
  if let Some(dir) = bin.parent() {
    cmd.current_dir(dir);
  }
  match open_log(data_dir) {
    Ok(log) => {
      let err = log.try_clone()?;
      cmd.stdout(Stdio::from(log)).stderr(Stdio::from(err));
    }
    Err(e) => {
      log::warn!("engine log unavailable: {e}");
      cmd.stdout(Stdio::null()).stderr(Stdio::null());
    }
  }
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
  }
  cmd.spawn()
}

// ---------------------------------------------------------------------------------------------
// The engine as the app sees it
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
  Running,
  Starting,
  Stopped,
  Missing,
}

#[derive(Debug, Clone, Serialize)]
pub struct Status {
  pub state: State,
  pub url: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub version: Option<String>,
  pub owner: Option<String>,
  pub restarts: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct Connection {
  url: String,
  key: String,
}

struct Inner {
  data_dir: PathBuf,
  resource_dir: Option<PathBuf>,
  state: State,
  url: Option<String>,
  key: Option<String>,
  port: u16,
  version: Option<String>,
  owner: Option<String>,
  /// The engine in use is one we started (its port and key are ours to reuse).
  ours: bool,
  /// Its process, while it runs.
  child: Option<Child>,
  bin: Option<PathBuf>,
  history: Vec<Instant>,
  restarts: u32,
  foreign_misses: u32,
  shutting_down: bool,
}

pub struct Engine {
  inner: Mutex<Inner>,
}

impl Engine {
  pub fn new(data_dir: PathBuf, resource_dir: Option<PathBuf>) -> Engine {
    Engine {
      inner: Mutex::new(Inner {
        data_dir,
        resource_dir,
        state: State::Missing,
        url: None,
        key: None,
        port: 0,
        version: None,
        owner: None,
        ours: false,
        child: None,
        bin: None,
        history: Vec::new(),
        restarts: 0,
        foreign_misses: 0,
        shutting_down: false,
      }),
    }
  }

  fn lock(&self) -> MutexGuard<'_, Inner> {
    self.inner.lock().unwrap_or_else(|e| e.into_inner())
  }

  /// Find or start the engine. Does not wait for a started engine to be ready.
  pub fn start(&self) {
    let (data_dir, resource_dir) = {
      let g = self.lock();
      (g.data_dir.clone(), g.resource_dir.clone())
    };
    // Checked without the lock: it can take up to a second.
    if let Some(f) = read_live_info(&data_dir) {
      if health(&f.url, REUSE_TIMEOUT) {
        log::info!("engine: using the running engine at {} (owner {:?})", f.url, f.owner);
        self.lock().adopt(f);
        return;
      }
    }
    let mut g = self.lock();
    g.bin = find_binary(resource_dir.as_deref(), &data_dir);
    if g.bin.is_none() {
      log::info!("engine: no engine binary found");
      g.state = State::Missing;
      return;
    }
    let started = pick_port().and_then(|port| Ok((port, generate_key()?)));
    match started {
      Ok((port, key)) => {
        g.port = port;
        g.url = Some(format!("http://127.0.0.1:{port}"));
        g.key = Some(key);
        g.launch();
      }
      Err(e) => {
        log::warn!("engine: cannot choose a port or key: {e}");
        g.state = State::Stopped;
      }
    }
  }

  /// `(url, key)` of the engine in use, for the window's initialization script.
  pub fn connection(&self) -> Option<(String, String)> {
    let g = self.lock();
    Some((g.url.clone()?, g.key.clone()?))
  }

  pub fn status(&self) -> Status {
    let g = self.lock();
    Status {
      state: g.state,
      url: g.url.clone(),
      version: g.version.clone(),
      owner: g.owner.clone(),
      restarts: g.restarts,
    }
  }

  /// Stop our engine, if we started it, and start it again. An engine another app started is not
  /// touched: if it is gone, we look again and start our own.
  pub fn restart(&self, notify: &dyn Fn(&str, &str)) -> Status {
    let before = self.snapshot();
    let (child, ours) = {
      let mut g = self.lock();
      g.history.clear();
      g.restarts = 0;
      (g.child.take(), g.ours)
    };
    if let Some(child) = child {
      stop_child(child);
    }
    if ours {
      let mut g = self.lock();
      // Same port and key: the page needs nothing new. Look for the binary again in case it moved.
      let resource_dir = g.resource_dir.clone();
      g.bin = find_binary(resource_dir.as_deref(), &g.data_dir).or(g.bin.take());
      g.launch();
    } else {
      self.lock().forget();
      self.start();
    }
    self.announce(notify, before);
    self.status()
  }

  /// Kill the engine on app exit, only if we started it.
  pub fn shutdown(&self) {
    let child = {
      let mut g = self.lock();
      g.shutting_down = true;
      g.child.take()
    };
    if let Some(child) = child {
      log::info!("engine: stopping the engine we started");
      stop_child(child);
    }
  }

  /// Stop our engine (Settings → Engine) and leave it stopped until `restart`. An engine another
  /// app started is not touched (the status says it still runs).
  pub fn stop(&self) -> Status {
    let child = {
      let mut g = self.lock();
      if !g.ours {
        drop(g);
        return self.status();
      }
      g.history.clear();
      g.state = State::Stopped;
      g.child.take()
    };
    if let Some(child) = child {
      log::info!("engine: stopping the engine (asked in Settings)");
      stop_child(child);
    }
    self.status()
  }

  fn snapshot(&self) -> (Option<(String, String)>, bool) {
    let g = self.lock();
    let conn = g.url.clone().zip(g.key.clone());
    (conn, g.state == State::Running)
  }

  /// Tell the page when the engine's address or key changed, or it has just become ready (so the
  /// page can check the backend again at once instead of at its next poll).
  fn announce(&self, notify: &dyn Fn(&str, &str), before: (Option<(String, String)>, bool)) {
    let now = self.snapshot();
    let changed = now.0 != before.0 || (now.1 && !before.1);
    if let (true, Some((url, key))) = (changed, now.0) {
      notify(&url, &key);
    }
  }

  /// One pass of the watcher. Blocking checks run without the lock.
  fn tick(&self, notify: &dyn Fn(&str, &str), last_foreign_check: &mut Instant) {
    let before = self.snapshot();
    let mut exited: Option<std::process::ExitStatus> = None;
    let mut check_url: Option<String> = None;
    let mut foreign = false;
    {
      let mut g = self.lock();
      if g.shutting_down {
        return;
      }
      if let Some(child) = g.child.as_mut() {
        match child.try_wait() {
          Ok(Some(st)) => exited = Some(st),
          Ok(None) if g.state == State::Starting => check_url = g.url.clone(),
          Ok(None) => {}
          Err(e) => log::warn!("engine: cannot check the engine process: {e}"),
        }
        if exited.is_some() {
          g.child = None;
        }
      } else if !g.ours && g.state == State::Running && g.url.is_some() && last_foreign_check.elapsed() >= FOREIGN_CHECK_EVERY {
        *last_foreign_check = Instant::now();
        check_url = g.url.clone();
        foreign = true;
      }
    }

    if let Some(st) = exited {
      self.on_exit(st);
    } else if let Some(url) = check_url {
      let ok = health(&url, Duration::from_millis(1500));
      let mut g = self.lock();
      if g.url.as_deref() != Some(url.as_str()) || g.shutting_down {
        // Changed while we were checking.
      } else if foreign {
        if ok {
          g.foreign_misses = 0;
        } else {
          g.foreign_misses += 1;
          if g.foreign_misses >= FOREIGN_MISSES {
            log::info!("engine: the engine at {url} went away; starting our own");
            g.forget();
            drop(g);
            self.start();
          }
        }
      } else if ok && g.state == State::Starting {
        g.state = State::Running;
        let pid = g.child.as_ref().map(|c| c.id() as i64);
        let info = read_live_info(&g.data_dir);
        if let (Some(pid), Some(f)) = (pid, info) {
          if f.pid == pid {
            g.version = f.version;
          }
        }
        log::info!("engine: ready at {url}");
      }
    }
    self.announce(notify, before);
  }

  fn on_exit(&self, st: std::process::ExitStatus) {
    let data_dir = self.lock().data_dir.clone();
    if st.code() == Some(EXIT_STOPPED) {
      log::info!("engine: stopped at this app's request");
      self.lock().state = State::Stopped;
      return;
    }
    if st.code() == Some(EXIT_RESTART) {
      let mut g = self.lock();
      if !g.shutting_down {
        log::info!("engine: restarting at this app's request");
        g.launch();
      }
      return;
    }
    if st.code() == Some(EXIT_ALREADY_RUNNING) {
      // Another app started an engine first: use that one if it answers.
      if let Some(f) = read_live_info(&data_dir) {
        if health(&f.url, Duration::from_secs(2)) {
          log::info!("engine: another engine is running at {}; using it", f.url);
          self.lock().adopt(f);
          return;
        }
      }
      log::warn!("engine: refused to start (already running) but the running engine does not answer");
    } else {
      log::warn!("engine: the engine exited ({st})");
    }
    let mut g = self.lock();
    if g.shutting_down {
      return;
    }
    if allow_restart(&mut g.history, Instant::now()) {
      g.restarts += 1;
      log::info!("engine: restarting ({} in the last 5 minutes)", g.history.len());
      g.launch();
    } else {
      log::warn!("engine: stopped after {MAX_RESTARTS} restarts in 5 minutes");
      g.state = State::Stopped;
    }
  }
}

impl Inner {
  /// Drop an engine we did not start, before looking again.
  fn forget(&mut self) {
    self.url = None;
    self.key = None;
    self.port = 0;
    self.version = None;
    self.owner = None;
    self.ours = false;
    self.foreign_misses = 0;
    self.state = State::Stopped;
  }

  fn adopt(&mut self, f: EngineFile) {
    self.url = Some(f.url);
    self.key = Some(f.key);
    self.port = f.port.unwrap_or(0);
    self.version = f.version;
    self.owner = f.owner;
    self.ours = false;
    self.child = None;
    self.foreign_misses = 0;
    self.state = State::Running;
  }

  /// Start the binary on the chosen port and key.
  fn launch(&mut self) {
    let (Some(bin), Some(key)) = (self.bin.clone(), self.key.clone()) else {
      self.state = State::Missing;
      return;
    };
    match spawn(&bin, self.port, &key, &self.data_dir) {
      Ok(child) => {
        log::info!("engine: started {} on port {} (pid {})", bin.display(), self.port, child.id());
        self.child = Some(child);
        self.ours = true;
        self.owner = Some("desktop".into());
        self.version = None;
        self.state = State::Starting;
      }
      Err(e) => {
        log::warn!("engine: cannot start {}: {e}", bin.display());
        self.child = None;
        self.ours = true;
        self.state = State::Stopped;
      }
    }
  }
}

/// Ask the engine to stop (SIGTERM on macOS and Linux: it ends its helpers and removes its temp
/// folder), and end it outright if it has not exited after STOP_GRACE. Windows has no polite signal
/// for a console program without a window: it is ended at once, and the next start cleans up.
fn stop_child(mut child: Child) {
  #[cfg(unix)]
  {
    // SAFETY: a plain signal to our own child's pid, which is not reaped before try_wait below.
    unsafe { libc::kill(child.id() as i32, libc::SIGTERM) };
    let deadline = Instant::now() + STOP_GRACE;
    while Instant::now() < deadline {
      if let Ok(Some(_)) = child.try_wait() {
        return;
      }
      thread::sleep(Duration::from_millis(100));
    }
    log::warn!("engine: did not stop within {}s; ending it", STOP_GRACE.as_secs());
  }
  let _ = child.kill();
  let _ = child.wait();
}

/// Tells the page about a new engine address or key, or that the engine is now ready.
fn notifier(app: AppHandle) -> impl Fn(&str, &str) {
  move |url: &str, key: &str| {
    let _ = app.emit(EVENT, Connection { url: url.into(), key: key.into() });
  }
}

/// Watch the engine for the life of the app.
pub fn spawn_watcher(engine: Arc<Engine>, app: AppHandle) {
  thread::Builder::new()
    .name("devvy-engine-watcher".into())
    .spawn(move || {
      let notify = notifier(app);
      let mut last_foreign_check = Instant::now();
      loop {
        thread::sleep(TICK);
        if engine.lock().shutting_down {
          return;
        }
        engine.tick(&notify, &mut last_foreign_check);
      }
    })
    .expect("cannot start the engine watcher thread");
}

/// The engine in use now, for a page that reloaded after the engine moved (its initialization
/// script still holds the address it was created with).
#[tauri::command]
pub fn engine_connection(engine: tauri::State<'_, Arc<Engine>>) -> Option<Connection> {
  engine.connection().map(|(url, key)| Connection { url, key })
}

#[tauri::command]
pub fn engine_status(engine: tauri::State<'_, Arc<Engine>>) -> Status {
  engine.status()
}

#[tauri::command]
pub async fn engine_stop(engine: tauri::State<'_, Arc<Engine>>) -> Result<Status, String> {
  let engine = Arc::clone(&engine);
  tauri::async_runtime::spawn_blocking(move || engine.stop()).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn engine_restart(app: AppHandle, engine: tauri::State<'_, Arc<Engine>>) -> Result<Status, String> {
  let engine = Arc::clone(&engine);
  tauri::async_runtime::spawn_blocking(move || engine.restart(&notifier(app))).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::collections::HashMap;

  fn env_of(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
    let m: HashMap<String, String> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
    move |k| m.get(k).cloned()
  }

  #[test]
  fn parses_engine_json() {
    let text = r#"{"url": "http://127.0.0.1:40221/", "port": 40221, "key": "abc", "pid": 1234,
      "version": "2.0.0", "owner": "vscode", "started": 1700000000}"#;
    let f = parse_engine_file(text).unwrap();
    assert_eq!(f.url, "http://127.0.0.1:40221");
    assert_eq!(f.port, Some(40221));
    assert_eq!(f.key, "abc");
    assert_eq!(f.pid, 1234);
    assert_eq!(f.version.as_deref(), Some("2.0.0"));
    assert_eq!(f.owner.as_deref(), Some("vscode"));
    // Unknown fields are fine; optional ones may be missing.
    assert!(parse_engine_file(r#"{"url":"http://localhost:5","key":"k","pid":2,"extra":true}"#).is_some());
  }

  #[test]
  fn refuses_bad_engine_json() {
    for text in [
      "",
      "not json",
      r#"{"url":"http://127.0.0.1:1","key":"","pid":1}"#,
      r#"{"url":"http://127.0.0.1:1","key":"k","pid":0}"#,
      r#"{"url":"http://127.0.0.1:1","key":"k"}"#,
      r#"{"url":"http://evil.example:80","key":"k","pid":1}"#,
      r#"{"url":"https://127.0.0.1:1","key":"k","pid":1}"#,
      r#"{"url":"http://127.0.0.1.evil.example:1","key":"k","pid":1}"#,
      r#"{"url":"http://127.0.0.1:0","key":"k","pid":1}"#,
      r#"{"url":"http://127.0.0.1","key":"k","pid":1}"#,
      r#"{"key":"k","pid":1}"#,
    ] {
      assert!(parse_engine_file(text).is_none(), "accepted {text}");
    }
  }

  #[test]
  fn local_addr_only_for_this_computer() {
    assert_eq!(local_addr("http://127.0.0.1:8001"), Some(("127.0.0.1:8001".into(), 8001)));
    assert_eq!(local_addr("http://localhost:9/api/"), Some(("localhost:9".into(), 9)));
    assert_eq!(local_addr("http://10.0.0.1:9"), None);
    assert_eq!(local_addr("http://user@127.0.0.1:9"), None);
  }

  #[test]
  fn data_dir_per_os() {
    let home = Path::new("/home/u");
    let none = env_of(&[]);
    assert_eq!(data_dir_for(Os::Mac, &none, home), home.join("Library/Application Support/Devvy Studio"));
    assert_eq!(data_dir_for(Os::Other, &none, home), home.join(".local/share/devvy-studio"));
    assert_eq!(data_dir_for(Os::Windows, &none, home), home.join("Devvy Studio"));
    let win = env_of(&[("APPDATA", "/appdata")]);
    assert_eq!(data_dir_for(Os::Windows, &win, home), PathBuf::from("/appdata/Devvy Studio"));
    let xdg = env_of(&[("XDG_DATA_HOME", "/xdg")]);
    assert_eq!(data_dir_for(Os::Other, &xdg, home), PathBuf::from("/xdg/devvy-studio"));
    // XDG_DATA_HOME means nothing on macOS, as in engine.py.
    assert_eq!(data_dir_for(Os::Mac, &xdg, home), home.join("Library/Application Support/Devvy Studio"));
    let over = env_of(&[("DEVVY_DATA_DIR", "/d"), ("XDG_DATA_HOME", "/xdg"), ("APPDATA", "/a")]);
    for os in [Os::Mac, Os::Windows, Os::Other] {
      assert_eq!(data_dir_for(os, &over, home), PathBuf::from("/d"));
    }
  }

  #[test]
  fn keys_are_random_base64url() {
    let a = generate_key().unwrap();
    let b = generate_key().unwrap();
    assert_ne!(a, b);
    assert_eq!(a.len(), 43);
    assert!(a.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'), "{a}");
    assert_eq!(base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(&a).unwrap().len(), 32);
  }

  #[test]
  fn picks_a_free_port() {
    let p = pick_port().unwrap();
    assert!(p > 0);
    // Released again: it can be bound.
    TcpListener::bind((Ipv4Addr::LOCALHOST, p)).unwrap();
  }

  #[test]
  fn init_script_escapes() {
    let s = init_script("http://127.0.0.1:1", "a\"b\\c</script>\u{2028}\u{2029}'");
    assert!(s.starts_with("window.__DEVVY_ENGINE__ = {"));
    assert!(s.ends_with("};"));
    assert!(!s.contains('\u{2028}') && !s.contains('\u{2029}') && !s.contains("</"));
    let json = s.trim_start_matches("window.__DEVVY_ENGINE__ = ").trim_end_matches(';');
    let v: serde_json::Value = serde_json::from_str(json).unwrap();
    assert_eq!(v["url"], "http://127.0.0.1:1");
    assert_eq!(v["key"], "a\"b\\c</script>\u{2028}\u{2029}'");
  }

  #[test]
  fn restarts_limited_to_three_in_five_minutes() {
    let t0 = Instant::now();
    let mut h = Vec::new();
    assert!(allow_restart(&mut h, t0));
    assert!(allow_restart(&mut h, t0 + Duration::from_secs(10)));
    assert!(allow_restart(&mut h, t0 + Duration::from_secs(20)));
    assert!(!allow_restart(&mut h, t0 + Duration::from_secs(30)));
    assert!(!allow_restart(&mut h, t0 + Duration::from_secs(299)));
    // The first restart has left the window.
    assert!(allow_restart(&mut h, t0 + Duration::from_secs(301)));
    assert!(!allow_restart(&mut h, t0 + Duration::from_secs(302)));
  }

  #[test]
  fn binary_candidates_in_order() {
    let c = binary_candidates(Some("/x/eng".into()), Some(Path::new("/res")), Path::new("/data"));
    assert_eq!(
      c,
      vec![
        PathBuf::from("/x/eng"),
        Path::new("/res/engine/devvy-engine").join(BIN_NAME),
        Path::new("/res/engine").join(BIN_NAME),
        Path::new("/data/engine/devvy-engine").join(BIN_NAME),
        Path::new("/data/engine").join(BIN_NAME),
      ]
    );
    // A folder named devvy-engine is not the binary.
    let tmp = std::env::temp_dir().join(format!("devvy-engine-test-{}", std::process::id()));
    fs::create_dir_all(tmp.join("engine").join("devvy-engine")).unwrap();
    assert_eq!(find_binary(Some(&tmp), &tmp), None);
    let bin = tmp.join("engine").join("devvy-engine").join(BIN_NAME);
    fs::write(&bin, b"").unwrap();
    assert_eq!(find_binary(Some(&tmp), &tmp), Some(bin));
    let _ = fs::remove_dir_all(&tmp);
  }

  #[test]
  fn http_status_line() {
    assert!(status_ok(b"HTTP/1.1 200 OK\r\ncontent-type: x\r\n"));
    assert!(!status_ok(b"HTTP/1.1 401 Unauthorized\r\n"));
    assert!(!status_ok(b""));
    assert!(!status_ok(b"SSH-2.0-OpenSSH 200"));
  }

  #[test]
  fn health_check_against_a_local_server() {
    let l = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = l.local_addr().unwrap().port();
    let t = thread::spawn(move || {
      let (mut s, _) = l.accept().unwrap();
      let mut buf = [0u8; 512];
      let n = s.read(&mut buf).unwrap();
      let req = String::from_utf8_lossy(&buf[..n]).to_string();
      s.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\n{}").unwrap();
      req
    });
    assert!(health(&format!("http://127.0.0.1:{port}"), Duration::from_secs(2)));
    let req = t.join().unwrap();
    assert!(req.starts_with("GET /api/ HTTP/1.1\r\n"));
    assert!(req.contains(&format!("Host: 127.0.0.1:{port}\r\n")));
    // Nothing listening.
    let dead = pick_port().unwrap();
    assert!(!health(&format!("http://127.0.0.1:{dead}"), Duration::from_millis(300)));
  }

  #[test]
  fn own_pid_is_alive() {
    assert!(pid_alive(std::process::id() as i64));
    assert!(!pid_alive(0));
    assert!(!pid_alive(-5));
  }

  /// A stand-in for backend/engine.py (stdlib only) that follows the contract in docs/engine.md:
  /// the key from DEVVY_ENGINE_KEY, engine.json in the data dir (two folders up), 401 without the
  /// key, exit code 3 when engine.json names a live engine.
  #[cfg(unix)]
  const FAKE_ENGINE: &str = r#"#!/usr/bin/env python3
import argparse, json, os, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
data = Path(__file__).resolve().parent.parent
info_path = data / "engine.json"
ap = argparse.ArgumentParser()
ap.add_argument("--port", type=int); ap.add_argument("--owner"); ap.add_argument("--parent-pid", type=int)
a = ap.parse_args()
try:
    old = json.loads(info_path.read_text()); os.kill(old["pid"], 0)
    print(json.dumps({"already_running": True, **old}), flush=True); sys.exit(3)
except Exception:
    pass
key = os.environ["DEVVY_ENGINE_KEY"]
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        ok = self.path == "/api/" or self.headers.get("X-Devvy-Key") == key
        self.send_response(200 if ok else 401); self.end_headers(); self.wfile.write(b"{}")
    def log_message(self, *x): pass
srv = ThreadingHTTPServer(("127.0.0.1", a.port), H)
info = {"url": f"http://127.0.0.1:{a.port}", "port": a.port, "key": key, "pid": os.getpid(),
        "version": "9.9.9", "owner": a.owner, "started": int(time.time())}
info_path.write_text(json.dumps(info))
print(json.dumps({"ready": True, "url": info["url"]}), flush=True)
def parent():
    while True:
        time.sleep(0.5)
        try: os.kill(a.parent_pid, 0)
        except ProcessLookupError: srv.shutdown(); return
threading.Thread(target=parent, daemon=True).start()
try: srv.serve_forever()
finally:
    try:
        if json.loads(info_path.read_text())["pid"] == os.getpid(): info_path.unlink()
    except Exception: pass
"#;

  #[cfg(unix)]
  fn wait_for(engine: &Engine, notify: &dyn Fn(&str, &str), want: State) -> Status {
    let mut last = Instant::now();
    let deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < deadline {
      engine.tick(notify, &mut last);
      let st = engine.status();
      if st.state == want {
        return st;
      }
      thread::sleep(Duration::from_millis(100));
    }
    panic!("engine never became {want:?}: {:?}", engine.status());
  }

  #[cfg(unix)]
  #[test]
  fn lifecycle_with_a_fake_engine() {
    use std::os::unix::fs::PermissionsExt;
    use std::sync::atomic::{AtomicUsize, Ordering};
    if Command::new("python3").arg("--version").output().is_err() {
      eprintln!("python3 not found: skipped");
      return;
    }
    let dir = std::env::temp_dir().join(format!("devvy-engine-life-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(dir.join("engine")).unwrap();
    let bin = dir.join("engine").join(BIN_NAME);
    fs::write(&bin, FAKE_ENGINE).unwrap();
    fs::set_permissions(&bin, fs::Permissions::from_mode(0o755)).unwrap();

    let told = Arc::new(AtomicUsize::new(0));
    let t2 = Arc::clone(&told);
    let notify = move |_: &str, _: &str| {
      t2.fetch_add(1, Ordering::SeqCst);
    };

    // No engine running: ours starts, and is ready a moment later.
    let engine = Engine::new(dir.clone(), None);
    engine.start();
    assert_eq!(engine.status().state, State::Starting);
    let (url, key) = engine.connection().unwrap();
    let st = wait_for(&engine, &notify, State::Running);
    assert_eq!(st.owner.as_deref(), Some("desktop"));
    assert_eq!(st.version.as_deref(), Some("9.9.9"));
    assert_eq!(told.load(Ordering::SeqCst), 1, "the page is told when the engine is ready");
    let file = read_live_info(&dir).unwrap();
    assert_eq!((file.url.as_str(), file.key.as_str()), (url.as_str(), key.as_str()));
    assert!(fs::read_to_string(dir.join("logs").join("engine.log")).unwrap().contains("\"ready\": true"));

    // A second app finds it through engine.json instead of starting another one.
    let other = Engine::new(dir.clone(), None);
    other.start();
    assert_eq!(other.status().state, State::Running);
    assert_eq!(other.connection(), Some((url.clone(), key.clone())));
    assert!(!other.lock().ours);
    other.shutdown(); // not ours: left running
    assert!(pid_alive(file.pid));

    // It crashes: restarted on the same port with the same key.
    unsafe { libc::kill(file.pid as i32, libc::SIGKILL) };
    let _ = fs::remove_file(dir.join("engine.json")); // a killed engine cannot remove it
    wait_for(&engine, &notify, State::Starting);
    let st = wait_for(&engine, &notify, State::Running);
    assert_eq!(st.restarts, 1);
    assert_eq!(engine.connection(), Some((url.clone(), key.clone())));

    // Restart from the page: same address, counter reset.
    let st = engine.restart(&notify);
    assert_eq!(st.state, State::Starting);
    assert_eq!(st.restarts, 0);
    assert_eq!(engine.connection(), Some((url.clone(), key.clone())));
    wait_for(&engine, &notify, State::Running);
    let pid = read_live_info(&dir).unwrap().pid;

    // Stop from Settings: it stays stopped (the watcher does not start it again) until Restart.
    let st = engine.stop();
    assert_eq!(st.state, State::Stopped);
    assert!(!pid_alive(pid));
    for _ in 0..8 {
      let mut last = Instant::now();
      engine.tick(&notify, &mut last);
      thread::sleep(Duration::from_millis(100));
    }
    assert_eq!(engine.status().state, State::Stopped);
    engine.restart(&notify);
    wait_for(&engine, &notify, State::Running);
    assert_eq!(engine.connection(), Some((url.clone(), key.clone())));
    let pid = engine.lock().child.as_ref().map(|c| c.id() as i64).unwrap();

    // App exit: our engine is stopped.
    engine.shutdown();
    thread::sleep(Duration::from_millis(200));
    assert!(!pid_alive(pid)); // shutdown() waits, so it is reaped, not a zombie
    assert!(!health(&url, Duration::from_millis(300)));
    let _ = fs::remove_dir_all(&dir);
  }

  #[test]
  fn missing_binary_means_no_engine() {
    let dir = std::env::temp_dir().join(format!("devvy-engine-none-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    if std::env::var_os(BIN_ENV).is_none() {
      let engine = Engine::new(dir.clone(), Some(dir.join("res")));
      engine.start();
      assert_eq!(engine.status().state, State::Missing);
      assert_eq!(engine.connection(), None);
    }
    let _ = fs::remove_dir_all(&dir);
  }
}

//! Devvy tool helper for Rust: write one function, Devvy does the rest. Standard library and
//! serde_json only (Cargo.toml: `serde_json = "1"`).
//!
//! ```ignore
//! mod devvy;
//! use serde_json::Value;
//!
//! fn main() {
//!     devvy::run(|inputs: &Value, _options: &Value| Ok(Value::from(devvy::text(inputs, "text").to_uppercase())));
//! }
//! ```
//!
//! What the function returns becomes the reply: a string is the output "result", an object is the
//! outputs by id (or a full reply when it has "outputs", "files" or "error"). Return Err for an error.
//! `devvy::output_dir()` is the folder for output files; list them as {"files": [{"name", "path"}]}.
//!
//! It speaks both Devvy contracts. Started as a command (the default): one JSON request on stdin,
//! one JSON reply on stdout. Started as a service (DEVVY_PORT set, backend type "http"): GET /health
//! and POST /run on 127.0.0.1, refusing requests without the DEVVY_TOOL_TOKEN. Bulk requests
//! ({"items": [...]}) are answered item by item.
//!
//! Vendored by devvy-tool (tools/devvy-tool/sdk/rust/devvy.rs); copy it into src/ next to main.rs.
#![allow(dead_code)]

use serde_json::{json, Map, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;

/// What the tool's function returns: a value, or an error to show the person.
pub type Result = std::result::Result<Value, Box<dyn std::error::Error>>;

/// The folder to write output files into (a fresh temporary folder for each run).
pub fn output_dir() -> String {
    std::env::var("DEVVY_OUTPUT_DIR").ok().filter(|d| !d.is_empty()).unwrap_or_else(|| ".".into())
}

/// A value as text ("" when it is missing).
pub fn text(m: &Value, key: &str) -> String {
    match m.get(key) {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(v) => v.to_string(),
    }
}

/// A value as a number, or the default when it is missing or not a number.
pub fn number(m: &Value, key: &str, default: f64) -> f64 {
    match m.get(key) {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(default),
        Some(Value::String(s)) => s.trim().parse().unwrap_or(default),
        _ => default,
    }
}

/// A value as true or false, or the default when it is missing.
pub fn flag(m: &Value, key: &str, default: bool) -> bool {
    match m.get(key) {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => s == "true",
        _ => default,
    }
}

fn to_reply(value: Value) -> Value {
    const REPLY: [&str; 4] = ["outputs", "files", "error", "logs"];
    match value {
        Value::Object(m) => {
            let full = !m.is_empty()
                && m.keys().all(|k| REPLY.contains(&k.as_str()))
                && (m.contains_key("outputs") || m.contains_key("files") || m.contains_key("error"));
            if full { Value::Object(m) } else { json!({ "outputs": m }) }
        }
        Value::Null => json!({ "outputs": {} }),
        Value::String(s) => json!({ "outputs": { "result": s } }),
        Value::Array(_) => json!({ "outputs": { "result": serde_json::to_string_pretty(&value).unwrap_or_default() } }),
        other => json!({ "outputs": { "result": other.to_string() } }),
    }
}

fn one<F: Fn(&Value, &Value) -> Result>(f: &F, req: &Value) -> Value {
    let empty = Value::Object(Map::new());
    let inputs = req.get("inputs").filter(|v| v.is_object()).unwrap_or(&empty);
    let options = req.get("options").filter(|v| v.is_object()).unwrap_or(&empty);
    match f(inputs, options) {
        Ok(v) => to_reply(v),
        Err(e) => json!({ "error": e.to_string() }),
    }
}

/// The reply for one request ({inputs, options} or {items: [...]}).
pub fn handle<F: Fn(&Value, &Value) -> Result>(request: &Value, f: &F) -> Value {
    if !request.is_object() {
        return json!({ "error": "The request is not a JSON object." });
    }
    if let Some(Value::Array(items)) = request.get("items") {
        return json!({ "items": items.iter().map(|it| one(f, it)).collect::<Vec<_>>() });
    }
    one(f, request)
}

/// Answer Devvy with f: as a service when DEVVY_PORT is set, else one request on stdin.
pub fn run<F: Fn(&Value, &Value) -> Result>(f: F) {
    match std::env::var("DEVVY_PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
        Some(port) => serve_http(&f, port),
        None => {
            let mut text = String::new();
            let _ = std::io::stdin().read_to_string(&mut text);
            let reply = if text.trim().is_empty() {
                handle(&json!({}), &f)
            } else {
                match serde_json::from_str::<Value>(&text) {
                    Ok(req) => handle(&req, &f),
                    Err(e) => json!({ "error": format!("The request is not JSON: {e}") }),
                }
            };
            println!("{reply}");
        }
    }
}

fn serve_http<F: Fn(&Value, &Value) -> Result>(f: &F, port: u16) {
    let token = std::env::var("DEVVY_TOOL_TOKEN").unwrap_or_default();
    let listener = TcpListener::bind(("127.0.0.1", port)).expect("devvy: cannot listen on DEVVY_PORT");
    for stream in listener.incoming().flatten() {
        let mut reader = BufReader::new(stream);
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() {
            continue;
        }
        let mut parts = line.split_whitespace();
        let (method, path) = (parts.next().unwrap_or("").to_string(), parts.next().unwrap_or("").to_string());
        let (mut length, mut given) = (0usize, String::new());
        loop {
            let mut h = String::new();
            if reader.read_line(&mut h).is_err() || h.trim().is_empty() {
                break;
            }
            if let Some((k, v)) = h.split_once(':') {
                match k.trim().to_ascii_lowercase().as_str() {
                    "content-length" => length = v.trim().parse().unwrap_or(0),
                    "x-devvy-tool-token" => given = v.trim().to_string(),
                    _ => {}
                }
            }
        }
        let mut body = vec![0u8; length];
        let _ = reader.read_exact(&mut body);
        let (status, reply) = match (method.as_str(), path.as_str()) {
            ("GET", "/health") => (200, json!({ "ok": true })),
            ("POST", "/run") if !token.is_empty() && given != token => (401, json!({ "error": "This service only answers Devvy." })),
            ("POST", "/run") => match serde_json::from_slice::<Value>(if body.is_empty() { b"{}" } else { &body }) {
                Ok(req) => (200, handle(&req, f)),
                Err(_) => (400, json!({ "error": "The request is not JSON." })),
            },
            _ => (404, json!({ "error": "not found" })),
        };
        let data = reply.to_string();
        let mut stream = reader.into_inner();
        let _ = write!(stream, "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{data}", data.len());
    }
}

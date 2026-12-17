---
lang: rust
docs: The Rust book | https://doc.rust-lang.org/book/
docs: Rust by example | https://doc.rust-lang.org/rust-by-example/
docs: Standard library | https://doc.rust-lang.org/std/
---
Rust 2024 edition. Complete programs (marked Run) run on the Devvy engine with rustc installed on this computer; snippets are for copying.

## Basics

### A complete program
```run=rust
fn main() {
    let name = "Ferris";
    let mut total = 0;
    for n in 1..=5 {
        total += n;
    }
    println!("Hello, {name}! 1..=5 adds up to {total}");
    println!("{:>8.2} | {:#x} | {:?}", 3.14159, 255, vec![1, 2]);
}
```

### Variables and types
```
let x = 5;                 // immutable
let mut y: i64 = 10;       // mutable, explicit type
let (a, b) = (1, 2.0);
const MAX: u32 = 100;
let s: &str = "slice";     // borrowed string
let owned: String = String::from("owned");
let n = "42".parse::<i32>().unwrap();
let as_float = n as f64;
```

### Control flow is an expression
```
let kind = if n % 2 == 0 { "even" } else { "odd" };
let label = match n {
    0 => "zero",
    1..=9 => "small",
    _ if n < 0 => "negative",
    _ => "big",
};
let found = loop { break 42; };
for (i, c) in "abc".chars().enumerate() { println!("{i} {c}"); }
```

## Ownership

### Move, clone and borrow
```
let a = String::from("hi");
let b = a;                 // a is moved; using a now is an error
let c = b.clone();         // deep copy
fn len(s: &str) -> usize { s.len() }        // borrow
fn push(v: &mut Vec<i32>) { v.push(1); }    // mutable borrow
let mut v = vec![];
push(&mut v);
println!("{} {}", len(&c), v.len());
```

### Lifetimes
```
fn longest<'a>(x: &'a str, y: &'a str) -> &'a str {
    if x.len() > y.len() { x } else { y }
}
struct Parser<'a> { input: &'a str }
```

## Types

### Structs and impl
```
#[derive(Debug, Clone, PartialEq, Default)]
struct User { id: u32, name: String, active: bool }

impl User {
    fn new(id: u32, name: &str) -> Self { Self { id, name: name.into(), active: true } }
    fn rename(&mut self, n: &str) { self.name = n.to_string(); }
}
let mut u = User::new(1, "Ada");
let u2 = User { id: 2, ..u.clone() };   // struct update
```

### Enums and match
```run=rust
#[derive(Debug)]
enum Shape {
    Circle { r: f64 },
    Rect(f64, f64),
    Empty,
}

fn area(s: &Shape) -> f64 {
    match s {
        Shape::Circle { r } => std::f64::consts::PI * r * r,
        Shape::Rect(w, h) => w * h,
        Shape::Empty => 0.0,
    }
}

fn main() {
    for s in [Shape::Circle { r: 1.0 }, Shape::Rect(2.0, 3.0), Shape::Empty] {
        println!("{s:?} -> {:.2}", area(&s));
    }
}
```

### Option and Result
```
fn find(id: u32) -> Option<&'static str> { if id == 1 { Some("Ada") } else { None } }
let name = find(2).unwrap_or("nobody");
if let Some(n) = find(1) { println!("{n}"); }
let Some(n) = find(1) else { return; };      // let-else
let len = find(1).map(|s| s.len()).unwrap_or_default();

fn parse(s: &str) -> Result<i32, std::num::ParseIntError> { s.trim().parse() }
match parse("x") { Ok(v) => println!("{v}"), Err(e) => println!("error: {e}") }
```

### The ? operator and error types
```
use std::{fs, io};
fn read_port(path: &str) -> Result<u16, Box<dyn std::error::Error>> {
    let text = fs::read_to_string(path)?;   // returns early on error
    Ok(text.trim().parse()?)
}
// In applications, anyhow::Result and .context("...") are common;
// in libraries, define an error enum (thiserror helps).
```

### Traits and generics
```
trait Describe { fn describe(&self) -> String { "thing".into() } }
impl Describe for User { fn describe(&self) -> String { format!("user {}", self.name) } }

fn show<T: Describe>(x: &T) -> String { x.describe() }
fn show_all(items: &[Box<dyn Describe>]) { for i in items { println!("{}", i.describe()); } }
fn largest<T: PartialOrd + Copy>(xs: &[T]) -> T { xs.iter().copied().fold(xs[0], |a, b| if b > a { b } else { a }) }
```

## Collections and iterators

### Vec, HashMap, HashSet
```
use std::collections::{HashMap, HashSet};
let mut v = vec![3, 1, 2];
v.sort();
v.retain(|&x| x != 2);
let mut counts: HashMap<&str, i32> = HashMap::new();
for w in "a b a".split_whitespace() { *counts.entry(w).or_insert(0) += 1; }
let set: HashSet<i32> = [1, 2, 2].into_iter().collect();
```

### Iterator chains
```run=rust
fn main() {
    let words = ["apple", "kiwi", "banana", "fig"];
    let long: Vec<String> = words.iter()
        .filter(|w| w.len() > 3)
        .map(|w| w.to_uppercase())
        .collect();
    let total: usize = words.iter().map(|w| w.len()).sum();
    let first_k = words.iter().position(|w| w.starts_with('k'));
    println!("{long:?} {total} {first_k:?}");
    for (i, pair) in words.chunks(2).enumerate() {
        println!("{i}: {pair:?}");
    }
}
```

### Strings
```
let mut s = String::new();
s.push_str("hello");
s += " world";
let upper = s.to_uppercase();
let parts: Vec<&str> = "a,b,c".split(',').collect();
let joined = parts.join("-");
let formatted = format!("{s} has {} chars", s.chars().count());
let first_word = s.split_whitespace().next();
```

## Concurrency

### Threads and channels
```
use std::{sync::mpsc, thread};
let (tx, rx) = mpsc::channel();
for id in 0..3 {
    let tx = tx.clone();
    thread::spawn(move || tx.send(id * 10).unwrap());
}
drop(tx);
let total: i32 = rx.iter().sum();
```

### Shared state with Arc and Mutex
```
use std::sync::{Arc, Mutex};
let counter = Arc::new(Mutex::new(0));
let handles: Vec<_> = (0..4).map(|_| {
    let c = Arc::clone(&counter);
    std::thread::spawn(move || *c.lock().unwrap() += 1)
}).collect();
for h in handles { h.join().unwrap(); }
```

### async with tokio
```
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let body = reqwest::get("https://example.com").await?.text().await?;
    let (a, b) = tokio::join!(task_a(), task_b());
    Ok(())
}
```

## Cargo

### Commands
```shell
cargo new app && cd app
cargo add serde --features derive
cargo run --release
cargo build --release
cargo test
cargo clippy -- -D warnings
cargo fmt
cargo doc --open
cargo update
```

### serde JSON
```
use serde::{Deserialize, Serialize};
#[derive(Serialize, Deserialize, Debug)]
struct Item { id: u32, #[serde(default)] tags: Vec<String> }
let item: Item = serde_json::from_str(r#"{"id":1}"#)?;
let text = serde_json::to_string_pretty(&item)?;
```

### Tests
```
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn adds() { assert_eq!(2 + 2, 4); }
    #[test]
    #[should_panic(expected = "divide")]
    fn panics() { panic!("divide by zero"); }
}
```

## Errors in depth

### A custom error enum with From and ?
What thiserror generates for you, written by hand.
```run=rust
use std::fmt;
use std::num::ParseIntError;

#[derive(Debug)]
enum ConfigError {
    Missing(String),
    BadNumber { key: String, source: ParseIntError },
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            ConfigError::Missing(k) => write!(f, "missing key {k}"),
            ConfigError::BadNumber { key, source } => write!(f, "{key} is not a number: {source}"),
        }
    }
}

impl std::error::Error for ConfigError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            ConfigError::BadNumber { source, .. } => Some(source),
            _ => None,
        }
    }
}

fn get_port(pairs: &[(&str, &str)]) -> Result<u16, ConfigError> {
    let raw = pairs.iter().find(|(k, _)| *k == "port").map(|(_, v)| *v)
        .ok_or_else(|| ConfigError::Missing("port".into()))?;
    let n: u16 = raw.parse().map_err(|e| ConfigError::BadNumber { key: "port".into(), source: e })?;
    Ok(n)
}

fn main() {
    println!("{:?}", get_port(&[("port", "8080")]));
    for bad in [vec![], vec![("port", "eighty")]] {
        match get_port(&bad) {
            Ok(p) => println!("{p}"),
            Err(e) => println!("error: {e}"),
        }
    }
}
```

### thiserror and anyhow
thiserror for library error types; anyhow for applications that just report errors.
```
#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("item {0} not found")]
    NotFound(u64),
    #[error("database error")]
    Db(#[from] sqlx::Error),          // enables ? on sqlx errors
}

use anyhow::{bail, Context, Result};
fn load(path: &str) -> Result<Config> {
    let text = std::fs::read_to_string(path).with_context(|| format!("reading {path}"))?;
    if text.is_empty() { bail!("{path} is empty"); }
    Ok(toml::from_str(&text)?)
}
```

### Option and Result combinators
```run=rust
fn main() {
    let maybe: Option<i32> = Some(4);
    println!("{:?} {:?} {:?}", maybe.map(|x| x * 2), maybe.filter(|x| *x > 10), maybe.and_then(|x| x.checked_sub(5)));
    println!("{} {:?} {:?}", maybe.is_some_and(|x| x % 2 == 0), maybe.ok_or("none"), None::<i32>.or(Some(1)));
    let r: Result<i32, String> = "42".parse::<i32>().map_err(|e| e.to_string());
    println!("{:?} {:?} {}", r, r.as_ref().ok(), r.clone().unwrap_or_else(|_| 0));
    let all: Result<Vec<i32>, _> = ["1", "2", "x"].iter().map(|s| s.parse::<i32>()).collect();
    let good: Vec<i32> = ["1", "2", "x"].iter().filter_map(|s| s.parse().ok()).collect();
    println!("{} {:?}", all.is_err(), good);
    let mut slot: Option<String> = None;
    let v = slot.get_or_insert_with(|| "default".to_string()).clone();
    println!("{v} {:?}", slot.take());
}
```

## Traits in depth

### Deriving and implementing standard traits
```run=rust
use std::collections::HashMap;
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Default)]
struct Point { x: i32, y: i32 }

impl fmt::Display for Point {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result { write!(f, "({}, {})", self.x, self.y) }
}

impl std::ops::Add for Point {
    type Output = Point;
    fn add(self, o: Point) -> Point { Point { x: self.x + o.x, y: self.y + o.y } }
}

impl From<(i32, i32)> for Point {
    fn from((x, y): (i32, i32)) -> Self { Point { x, y } }
}

fn main() {
    let a = Point { x: 1, y: 2 };
    let b: Point = (3, 4).into();
    let mut seen = HashMap::new();
    seen.insert(a, "a");
    let mut pts = vec![b, a, Point::default()];
    pts.sort();
    println!("{} {:?} {} {:?} {}", a + b, pts, a == a.clone(), seen.get(&a), Point::default());
}
```

### impl Trait, dyn Trait and associated types
```
fn evens(limit: u32) -> impl Iterator<Item = u32> { (0..limit).filter(|n| n % 2 == 0) }  // static dispatch
fn make(kind: &str) -> Box<dyn Shape> { if kind == "c" { Box::new(Circle(1.0)) } else { Box::new(Sq(2.0)) } }
fn print_all(items: &[&dyn std::fmt::Display]) { for i in items { println!("{i}"); } }

trait Repository {
    type Item;                                   // associated type
    fn get(&self, id: u64) -> Option<Self::Item>;
}
fn apply<F>(f: F) -> i32 where F: Fn(i32) -> i32 { f(1) }   // where clause
```

### Closures: Fn, FnMut, FnOnce and move
```
let factor = 3;
let times = |x: i32| x * factor;                 // Fn: borrows
let mut total = 0;
let mut add = |x: i32| total += x;               // FnMut: mutates captured state
add(5);
let name = String::from("ada");
let greet = move || format!("hi {name}");        // moves name into the closure (needed for threads)
fn make_adder(n: i32) -> impl Fn(i32) -> i32 { move |x| x + n }
```

## Smart pointers and lifetimes

### Box, Rc, RefCell, Arc and Cow
```
let b: Box<dyn Fn()> = Box::new(|| println!("heap"));      // owned heap value, trait objects
use std::rc::Rc; use std::cell::RefCell;
let shared = Rc::new(RefCell::new(vec![1]));               // single thread, shared + mutable
shared.borrow_mut().push(2);
let other = Rc::clone(&shared); println!("{}", Rc::strong_count(&other));
use std::sync::{Arc, RwLock};                              // multi-thread versions
let cfg = Arc::new(RwLock::new(String::from("v1")));
*cfg.write().unwrap() = "v2".into();
use std::borrow::Cow;
fn clean(s: &str) -> Cow<str> { if s.contains(' ') { Cow::Owned(s.replace(' ', "_")) } else { Cow::Borrowed(s) } }
```

### Common borrow-checker fixes
```
// "cannot borrow as mutable because it is also borrowed as immutable":
let first = v[0];            // copy the value out (or .clone()) before mutating
v.push(first);
// "borrowed value does not live long enough": return an owned String, not &str
fn name() -> String { format!("user-{}", 1) }
// Moving out of a Vec in a loop: iterate by reference
for item in &items { println!("{item}"); }
// Struct holding a reference needs a lifetime
struct Parser<'a> { input: &'a str }
// Mutating a map entry in place
*map.entry(key).or_default() += 1;
// Take a value out of an Option field
let old = self.slot.take();
```

## Iterators and collections in depth

### More iterator adapters
```run=rust
use std::collections::{BTreeMap, HashMap};

fn main() {
    let nums = vec![5, 3, 8, 1, 9, 2];
    let (even, odd): (Vec<i32>, Vec<i32>) = nums.iter().partition(|&&n| n % 2 == 0);
    let max = nums.iter().max().unwrap();
    let min_by = ["kiwi", "fig", "banana"].iter().min_by_key(|s| s.len()).unwrap();
    let pairs: Vec<(i32, char)> = nums.iter().copied().zip("abc".chars()).collect();
    let windows: Vec<i32> = nums.windows(2).map(|w| w[1] - w[0]).collect();
    let flat: Vec<i32> = vec![vec![1, 2], vec![3]].into_iter().flatten().collect();
    let running: Vec<i32> = nums.iter().scan(0, |acc, &x| { *acc += x; Some(*acc) }).collect();
    let skipped: Vec<_> = nums.iter().skip_while(|&&n| n != 8).take(2).collect();
    println!("{even:?} {odd:?} {max} {min_by} {pairs:?}");
    println!("{windows:?} {flat:?} {running:?} {skipped:?} {}", nums.iter().any(|&n| n > 8));

    let words = ["apple", "avocado", "banana", "blueberry", "cherry"];
    let mut by_letter: BTreeMap<char, Vec<&str>> = BTreeMap::new();
    for w in words { by_letter.entry(w.chars().next().unwrap()).or_default().push(w); }
    let lens: HashMap<&str, usize> = words.iter().map(|w| (*w, w.len())).collect();
    let mut sorted = words.to_vec();
    sorted.sort_by(|a, b| b.len().cmp(&a.len()).then(a.cmp(b)));
    sorted.dedup();
    println!("{by_letter:?} {} {sorted:?}", lens["cherry"]);
    let s: String = vec!["a", "b", "c"].join("/");
    let rev: String = "hello".chars().rev().collect();
    println!("{s} {rev} {:?}", (1..=4).rev().step_by(2).collect::<Vec<_>>());
}
```

### Implementing Iterator
```
struct Countdown(u32);
impl Iterator for Countdown {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        if self.0 == 0 { None } else { self.0 -= 1; Some(self.0 + 1) }
    }
}
let v: Vec<u32> = Countdown(3).collect();          // [3, 2, 1]
let total: u32 = Countdown(4).filter(|n| n % 2 == 0).sum();
```

### Strings: &str, String, bytes and chars
```
let s: &str = "héllo";                  // borrowed UTF-8 slice
let owned: String = s.to_string();      // or String::from(s), s.to_owned()
let n_bytes = s.len();                  // 6 bytes, not 5 chars
let n_chars = s.chars().count();
let sub = &s[0..1];                     // byte range: panics if not on a char boundary
let safe = s.get(0..2);                 // None instead of panic
let num: i64 = "42".parse().unwrap();
let (k, v) = "key=value".split_once('=').unwrap();
let trimmed = "  x  ".trim();
let is_num = "123".chars().all(|c| c.is_ascii_digit());
fn takes(s: impl AsRef<str>) { println!("{}", s.as_ref()); }   // accepts String and &str
```

## Modules and project layout

### Modules and visibility
```
// src/main.rs or src/lib.rs
mod config;                 // loads src/config.rs (or src/config/mod.rs)
pub mod api {
    pub fn handler() {}
    pub(crate) fn internal() {}      // visible in this crate only
    fn private() {}
}
use crate::config::Settings;
use std::collections::{HashMap, HashSet};
pub use api::handler;                 // re-export
```

### Cargo.toml
```toml
[package]
name = "app"
version = "0.1.0"
edition = "2024"            # needs Rust 1.85+; older projects use "2021"

[dependencies]
serde = { version = "1", features = ["derive"] }
tokio = { version = "1", features = ["full"] }
anyhow = "1"

[dev-dependencies]
pretty_assertions = "1"

[profile.release]
lto = true
strip = true
```

## Async with tokio

### Spawn, join, select and timeout
```
use tokio::time::{sleep, timeout, Duration};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let h = tokio::spawn(async { sleep(Duration::from_millis(50)).await; 42 });
    let v = h.await?;                                         // JoinError if the task panicked

    let (a, b) = tokio::try_join!(fetch("a"), fetch("b"))?;   // stop at the first error

    match timeout(Duration::from_secs(2), fetch("slow")).await {
        Ok(res) => println!("{:?}", res),
        Err(_) => println!("timed out"),
    }

    tokio::select! {
        r = fetch("x") => println!("x first: {r:?}"),
        _ = tokio::signal::ctrl_c() => println!("interrupted"),
    }

    let mut set = tokio::task::JoinSet::new();
    for i in 0..5 { set.spawn(async move { i * 2 }); }
    while let Some(res) = set.join_next().await { println!("{}", res?); }

    let blocking = tokio::task::spawn_blocking(|| expensive_cpu_work()).await?;
    Ok(())
}
```

### Channels and shared state in async code
```
let (tx, mut rx) = tokio::sync::mpsc::channel::<String>(100);   // bounded: back-pressure
tokio::spawn(async move { tx.send("job".into()).await.unwrap(); });
while let Some(msg) = rx.recv().await { println!("{msg}"); }

let state = Arc::new(tokio::sync::Mutex::new(Vec::new()));  // hold across .await
state.lock().await.push(1);
// std::sync::Mutex is fine (and faster) when the lock is never held across .await
let sem = Arc::new(tokio::sync::Semaphore::new(10));
let _permit = sem.acquire().await?;
```

## Testing and tooling

### Unit, integration and doc tests
```
/// Adds one.
///
/// ```
/// assert_eq!(mylib::inc(1), 2);
/// ```
pub fn inc(x: i32) -> i32 { x + 1 }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn returns_result() -> Result<(), String> {
        assert!(inc(1) > 1, "inc should grow, got {}", inc(1));
        assert_ne!(inc(1), 1);
        Ok(())
    }
    #[test]
    #[ignore]                      // run with cargo test -- --ignored
    fn slow() {}
    #[tokio::test]
    async fn async_works() { assert_eq!(async { 1 }.await, 1); }
}
// tests/api.rs: integration tests use the crate like an outside user
```

### More cargo commands
```shell
cargo test parse -- --nocapture            # tests whose name contains "parse", show println!
cargo test --test api                      # one integration test file
cargo check                                # type-check fast, no binary
cargo tree -d                              # duplicate dependency versions
cargo build --target x86_64-unknown-linux-musl
cargo install cargo-watch && cargo watch -x test
cargo bench                                # benchmarks (criterion is popular)
cargo audit                                # known vulnerabilities (cargo install cargo-audit)
RUST_BACKTRACE=1 cargo run                 # stack trace on panic
RUST_LOG=debug cargo run                   # with env_logger or tracing-subscriber
```

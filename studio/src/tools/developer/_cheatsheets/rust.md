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

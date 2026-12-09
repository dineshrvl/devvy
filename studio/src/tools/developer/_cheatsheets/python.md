---
lang: python
run: python
docs: Python documentation | https://docs.python.org/3/
docs: Standard library | https://docs.python.org/3/library/index.html
---
Python 3.12+. Run uses Python compiled to WebAssembly (Pyodide) in a worker inside the app; the first run downloads it (about 10 MB) and the browser keeps it.

## Basics

### Variables, f-strings and numbers
```
name, score = "Ada", 0.8765
print(f"{name} scored {score:.1%}")
print(f"{1234567.891:,.2f}", f"{42:08b}", f"{name!r:>8}")
print(7 // 2, 7 % 2, 2 ** 10, round(2.675, 2), abs(-3))
x = 5
print(f"{x = }")          # debug form prints the expression too
```

### Truthiness and conditional expressions
```
items = []
print("empty" if not items else "has items")
value = None
print(value or "default", value is None)
print(0 < 5 <= 10)        # chained comparison
```

### Loops
```
for i, fruit in enumerate(["apple", "pear"], start=1):
    print(i, fruit)
for a, b in zip([1, 2, 3], "abc"):
    print(a, b)
n = 3
while n:
    n -= 1
else:
    print("loop ended without break")
```

### match statement
```
def handle(cmd):
    match cmd.split():
        case ["go", direction]:
            return f"going {direction}"
        case ["take", *things] if things:
            return f"taking {', '.join(things)}"
        case ["quit" | "exit"]:
            return "bye"
        case _:
            return "unknown"
print(handle("go north"), handle("take key lamp"), handle("exit"))
```

## Collections

### Lists
```
nums = [5, 3, 8]
nums.append(1); nums.extend([9, 2]); nums.insert(0, 7)
print(nums[0], nums[-1], nums[1:3], nums[::-1])
print(sorted(nums), sorted(nums, reverse=True), len(nums), sum(nums), max(nums))
nums.remove(8); last = nums.pop()
print(nums, last)
```

### Dictionaries
```
user = {"name": "Ada", "langs": ["py"]}
user["age"] = 36
print(user.get("email", "none"), "age" in user)
for key, value in user.items():
    print(key, value)
merged = user | {"age": 37, "city": "London"}
print(merged)
print({k: v for k, v in merged.items() if k != "langs"})
```

### Sets and tuples
```
a, b = {1, 2, 3}, {2, 3, 4}
print(a | b, a & b, a - b, a ^ b)
point = (3, 4)
x, y = point
first, *rest = [1, 2, 3]
print(x, y, first, rest)
```

### Comprehensions and generators
```
squares = [n * n for n in range(10) if n % 2 == 0]
lengths = {w: len(w) for w in ["hi", "there"]}
unique = {c for c in "banana"}
total = sum(n * n for n in range(1_000_000))   # generator: no list in memory
print(squares, lengths, unique, total)
```

### collections: Counter, defaultdict, deque
```
from collections import Counter, defaultdict, deque
words = "the cat and the hat".split()
print(Counter(words).most_common(2))
groups = defaultdict(list)
for w in words:
    groups[len(w)].append(w)
print(dict(groups))
q = deque(maxlen=3)
for i in range(5):
    q.append(i)
print(q)
```

### Sort by key
```
people = [{"name": "Bo", "age": 31}, {"name": "Al", "age": 25}, {"name": "Cy", "age": 31}]
print(sorted(people, key=lambda p: (-p["age"], p["name"])))
from operator import itemgetter
print(max(people, key=itemgetter("age"))["name"])
```

## Strings

### String methods
```
s = "  Hello, World  "
print(s.strip().lower(), s.split(","), "-".join(["a", "b"]))
print("data.csv".endswith(".csv"), "abc".upper(), "a,b,,c".split(","))
print("hello world".title(), "x".center(5, "*"), "42".zfill(5))
print("Hello"[1:4], "Hello"[::-1], "lo" in "Hello")
```

### Regular expressions
```
import re
text = "Orders: #42 on 2026-03-14, #7 on 2026-04-01"
print(re.findall(r"#(\d+)", text))
m = re.search(r"(?P<y>\d{4})-(?P<m>\d{2})-(?P<d>\d{2})", text)
print(m.group("y"), m.groupdict())
print(re.sub(r"(\d{4})-(\d{2})-(\d{2})", r"\3/\2/\1", text))
```

## Functions

### Arguments, defaults and kwargs
```
def connect(host, port=5432, *args, timeout=10, **options):
    return host, port, args, timeout, options

print(connect("db"))
print(connect("db", 6543, "x", timeout=3, ssl=True))
def only_kw(*, verbose=False): return verbose
print(only_kw(verbose=True))
```

### Type hints
```
from typing import TypedDict

def mean(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None

class Movie(TypedDict):
    title: str
    year: int

type Pair[T] = tuple[T, T]          # Python 3.12 type alias
def swap[T](p: Pair[T]) -> Pair[T]:  # Python 3.12 generic function
    return p[1], p[0]

print(mean([1, 2, 3]), swap((1, 2)), Movie(title="Up", year=2009))
```

### Decorators
```
import functools, time

def timed(fn):
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        start = time.perf_counter()
        result = fn(*args, **kwargs)
        print(f"{fn.__name__} took {time.perf_counter() - start:.4f}s")
        return result
    return wrapper

@functools.cache
def fib(n): return n if n < 2 else fib(n - 1) + fib(n - 2)

@timed
def run(): return fib(80)
print(run())
```

## Classes

### Dataclasses
```
from dataclasses import dataclass, field, asdict

@dataclass(frozen=True, slots=True)
class Point:
    x: float
    y: float = 0.0
    tags: list[str] = field(default_factory=list)

    def dist(self) -> float:
        return (self.x ** 2 + self.y ** 2) ** 0.5

p = Point(3, 4)
print(p, p.dist(), asdict(p), p == Point(3, 4))
```

### Classes and properties
```
class Account:
    rate = 0.02                      # class attribute
    def __init__(self, owner: str, balance: float = 0):
        self.owner, self._balance = owner, balance
    @property
    def balance(self): return self._balance
    def deposit(self, amount):
        if amount <= 0: raise ValueError("amount must be positive")
        self._balance += amount
        return self
    def __repr__(self): return f"Account({self.owner!r}, {self._balance})"
    @classmethod
    def empty(cls, owner): return cls(owner)

print(Account.empty("Ada").deposit(50), Account("Bo", 10).balance)
```

### Enums
```
from enum import Enum, auto
class Status(Enum):
    ACTIVE = auto()
    BLOCKED = auto()
print(Status.ACTIVE, Status["BLOCKED"].value, [s.name for s in Status])
```

## Errors and files

### Exceptions
```
class AppError(Exception): pass

try:
    int("x")
except ValueError as e:
    print("bad number:", e)
else:
    print("no error")
finally:
    print("always runs")

try:
    raise AppError("config missing") from KeyError("db")
except AppError as e:
    print(e, "caused by", repr(e.__cause__))
```

### Read and write files
```
from pathlib import Path
p = Path("notes.txt")
p.write_text("line 1\nline 2\n", encoding="utf-8")
with p.open(encoding="utf-8") as f:
    for line in f:
        print(line.rstrip())
print(p.exists(), p.suffix, p.stem, p.resolve().parent)
print([x.name for x in Path(".").glob("*.txt")])
```

### JSON and CSV
```
import csv, io, json
data = {"users": [{"name": "Ada", "age": 36}]}
text = json.dumps(data, indent=2)
print(json.loads(text)["users"][0]["name"])
buf = io.StringIO()
writer = csv.DictWriter(buf, fieldnames=["name", "age"])
writer.writeheader(); writer.writerows(data["users"])
print(buf.getvalue())
print(list(csv.DictReader(io.StringIO(buf.getvalue()))))
```

### Dates and times
```
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
now = datetime(2026, 3, 14, 9, 30, tzinfo=timezone.utc)
print(now.isoformat(), now + timedelta(days=7, hours=2))
print(now.astimezone(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m-%d %H:%M %Z"))
print(datetime.fromisoformat("2026-03-14T09:30:00+00:00") == now)
```

## Async and tools

### asyncio
Top-level await works here and in notebooks; in a script, call asyncio.run(main()) instead.
```
import asyncio

async def fetch(n):
    await asyncio.sleep(0.05)
    return n * 2

async def main():
    results = await asyncio.gather(*(fetch(i) for i in range(5)))
    print(results)
    try:
        async with asyncio.timeout(0.01):
            await asyncio.sleep(1)
    except TimeoutError:
        print("timed out")

await main()   # in a script: asyncio.run(main())
```

### itertools
```
from itertools import batched, chain, groupby, islice, pairwise, product
print(list(batched(range(7), 3)))                # Python 3.12
print(list(pairwise([1, 2, 4])), list(chain([1], [2, 3])))
print(list(product("ab", [0, 1])), list(islice(range(100), 3)))
for key, grp in groupby(sorted("aabccc")):
    print(key, len(list(grp)))
```

### Virtual environments and running
```shell norun
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
python -m pip install requests
python -m http.server 8000          # serve this folder
python -m json.tool data.json       # pretty-print JSON
python -c "import sys; print(sys.version)"
```

### if __name__ == "__main__"
```norun
import argparse

def main() -> None:
    parser = argparse.ArgumentParser(description="Greet someone")
    parser.add_argument("name")
    parser.add_argument("-n", "--times", type=int, default=1)
    args = parser.parse_args()
    for _ in range(args.times):
        print(f"Hello, {args.name}")

if __name__ == "__main__":
    main()
```

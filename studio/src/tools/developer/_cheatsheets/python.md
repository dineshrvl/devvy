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

## Typing

### Optional, unions, Literal and Final
```
from typing import Final, Literal

MAX_RETRIES: Final = 3
Mode = Literal["r", "w", "a"]

def open_log(path: str, mode: Mode = "r", encoding: str | None = None) -> str:
    return f"{path} {mode} {encoding or 'utf-8'}"

print(open_log("app.log", "a"), MAX_RETRIES)
```

### Protocols (structural typing)
A class matches a Protocol by having the methods; it does not need to inherit from it.
```
from typing import Protocol, runtime_checkable

@runtime_checkable
class Closeable(Protocol):
    def close(self) -> None: ...

class Conn:
    def close(self) -> None:
        print("closed")

def shutdown(items: list[Closeable]) -> None:
    for item in items:
        item.close()

shutdown([Conn()])
print(isinstance(Conn(), Closeable))
```

### Callable, TypeVar bounds, Self and overload
```
from collections.abc import Callable, Iterable
from typing import Self, overload

def apply[T, R](fn: Callable[[T], R], items: Iterable[T]) -> list[R]:
    return [fn(x) for x in items]

def biggest[N: (int, float)](a: N, b: N) -> N:     # constrained type parameter
    return a if a > b else b

class Builder:
    def __init__(self) -> None: self.parts: list[str] = []
    def add(self, p: str) -> Self:
        self.parts.append(p); return self

@overload
def parse(v: str) -> int: ...
@overload
def parse(v: bytes) -> str: ...
def parse(v: str | bytes) -> int | str:
    return int(v) if isinstance(v, str) else v.decode()

print(apply(str.upper, ["a", "b"]), biggest(2, 5), Builder().add("x").add("y").parts, parse("7"), parse(b"hi"))
```

### TypedDict, NamedTuple and NotRequired
```
from typing import NamedTuple, NotRequired, TypedDict

class Event(TypedDict):
    id: int
    kind: str
    tags: NotRequired[list[str]]

class Range(NamedTuple):
    start: int
    end: int
    def size(self) -> int: return self.end - self.start

e: Event = {"id": 1, "kind": "click"}
r = Range(3, 10)
print(e.get("tags", []), r.size(), r._replace(end=20), r._asdict())
```

### Checking types
```shell norun
pip install mypy pyright
mypy src/                       # or: mypy --strict src/
pyright src/
python -X dev app.py            # extra runtime warnings while developing
```

## Data classes in depth

### Ordering, post-init and replace
```
from dataclasses import dataclass, field, replace, fields
import dataclasses

@dataclass(order=True)
class Version:
    major: int
    minor: int = 0
    patch: int = 0
    label: str = field(default="", compare=False)

    def __post_init__(self):
        if self.major < 0:
            raise ValueError("major must be >= 0")

    @classmethod
    def parse(cls, s: str) -> "Version":
        return cls(*map(int, s.split(".")))

vs = sorted([Version.parse("1.10.0"), Version.parse("1.2.3")])
print(vs, max(vs), replace(vs[0], patch=9))
print([f.name for f in fields(Version)], dataclasses.astuple(vs[0]))
```

### kw_only, InitVar and computed fields
```
from dataclasses import InitVar, dataclass, field

@dataclass(kw_only=True)
class User:
    name: str
    email: str
    password: InitVar[str]
    password_len: int = field(init=False)

    def __post_init__(self, password: str):
        self.password_len = len(password)       # keep a derived value, not the secret

u = User(name="Ada", email="ada@example.com", password="s3cret!")
print(u)
```

## Standard library essentials

### pathlib recipes
```
from pathlib import Path
import tempfile

root = Path(tempfile.mkdtemp())
(root / "src" / "pkg").mkdir(parents=True, exist_ok=True)
for name in ["a.py", "b.py", "notes.md"]:
    (root / "src" / "pkg" / name).write_text(f"# {name}\n")

print(sorted(p.name for p in root.rglob("*.py")))
f = root / "src" / "pkg" / "notes.md"
print(f.name, f.stem, f.suffix, f.with_suffix(".txt").name, f.relative_to(root))
print(f.parent.name, f.stat().st_size, f.is_file(), (root / "missing").exists())
print(Path("~/data").expanduser().is_absolute(), Path("/a/b/../c").resolve())
```

### logging
Configure once at the entry point; modules call logging.getLogger(__name__).
```
import logging, sys

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    datefmt="%H:%M:%S",
    stream=sys.stdout,
    force=True,
)
log = logging.getLogger("orders")
log.debug("hidden at INFO level")
log.info("processing %d orders", 3)          # lazy %-formatting, not f-strings
try:
    1 / 0
except ZeroDivisionError:
    log.exception("failed")                  # logs the traceback too
logging.getLogger("noisy.lib").setLevel(logging.WARNING)
```

### argparse with subcommands
```
import argparse

parser = argparse.ArgumentParser(prog="tool", description="Manage jobs")
parser.add_argument("-v", "--verbose", action="store_true")
sub = parser.add_subparsers(dest="cmd", required=True)
run = sub.add_parser("run", help="run a job")
run.add_argument("job")
run.add_argument("--retries", type=int, default=3)
run.add_argument("--env", choices=["dev", "prod"], default="dev")
ls = sub.add_parser("list")
ls.add_argument("--tag", action="append", default=[])

print(parser.parse_args(["-v", "run", "nightly", "--retries", "5"]))
print(parser.parse_args(["list", "--tag", "a", "--tag", "b"]))
```

### subprocess
Pass a list, not a string, so no shell parses it; check=True raises on a non-zero exit.
```norun
import subprocess

r = subprocess.run(["git", "status", "--short"], capture_output=True, text=True, check=True, timeout=30)
print(r.stdout)

try:
    subprocess.run(["ls", "/nope"], capture_output=True, text=True, check=True)
except subprocess.CalledProcessError as e:
    print(e.returncode, e.stderr)

with subprocess.Popen(["tail", "-f", "app.log"], stdout=subprocess.PIPE, text=True) as p:
    for line in p.stdout:
        if "ERROR" in line:
            p.terminate(); break
```

### Environment variables and config
```
import os

os.environ.setdefault("APP_ENV", "dev")
port = int(os.environ.get("PORT", "8080"))
debug = os.getenv("DEBUG", "false").lower() in {"1", "true", "yes"}
print(os.environ["APP_ENV"], port, debug)
```

### datetime and zoneinfo recipes
Store and compare in UTC; convert to a zone only for display. Naive datetimes have no zone.
```
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

utc_now = datetime.now(timezone.utc)
ts = datetime(2026, 3, 29, 0, 30, tzinfo=timezone.utc)
london = ts.astimezone(ZoneInfo("Europe/London"))
print(london, london.utcoffset())                            # clocks changed that day
print(int(ts.timestamp()), datetime.fromtimestamp(1774744200, tz=timezone.utc))
print(datetime.strptime("14/03/2026 09:30", "%d/%m/%Y %H:%M").isoformat())
d = date(2026, 3, 14)
print(d.isoweekday(), d.isocalendar().week, (date(2026, 12, 25) - d).days)
start_of_month = d.replace(day=1)
next_month = (start_of_month + timedelta(days=32)).replace(day=1)
print(start_of_month, next_month - timedelta(days=1))          # last day of the month
```

### Context managers
```
from contextlib import contextmanager, suppress, ExitStack
import time

@contextmanager
def timer(label):
    start = time.perf_counter()
    try:
        yield
    finally:
        print(f"{label}: {time.perf_counter() - start:.3f}s")

with timer("work"):
    sum(range(100_000))

with suppress(FileNotFoundError):
    open("does-not-exist.txt")

class Resource:
    def __init__(self, name): self.name = name
    def __enter__(self): print("open", self.name); return self
    def __exit__(self, exc_type, exc, tb): print("close", self.name); return False

with ExitStack() as stack:
    rs = [stack.enter_context(Resource(n)) for n in "ab"]
```

### hashlib, secrets, uuid and base64
```
import base64, hashlib, hmac, secrets, uuid

print(hashlib.sha256(b"hello").hexdigest()[:16])
print(hmac.new(b"key", b"message", hashlib.sha256).hexdigest()[:16])
print(secrets.token_urlsafe(16), secrets.choice("abc"))
print(uuid.uuid4(), uuid.UUID("12345678-1234-5678-1234-567812345678").hex)
print(base64.b64encode(b"user:pass").decode(), base64.urlsafe_b64decode("aGk="))
```

## functools and itertools recipes

### functools
```
from functools import cache, lru_cache, partial, reduce, cached_property, singledispatch
import operator

@lru_cache(maxsize=256)
def slow_square(n): return n * n
print(slow_square(9), slow_square.cache_info())

int_from_hex = partial(int, base=16)
print(int_from_hex("ff"), reduce(operator.mul, [1, 2, 3, 4]))

class Report:
    def __init__(self, rows): self.rows = rows
    @cached_property
    def total(self):
        print("computing once")
        return sum(self.rows)
r = Report([1, 2, 3]); print(r.total, r.total)

@singledispatch
def show(x): return f"object {x!r}"
@show.register
def _(x: int): return f"int {x}"
@show.register
def _(x: list): return f"list of {len(x)}"
print(show(1), show([1, 2]), show("s"))
```

### itertools recipes
```
from itertools import accumulate, chain, combinations, count, cycle, islice, permutations, starmap, takewhile, zip_longest

print(list(accumulate([1, 2, 3, 4])))                         # running total
print(list(accumulate([3, 1, 4, 1, 5], max)))                 # running max
print(list(combinations("abc", 2)), len(list(permutations(range(4), 2))))
print(list(zip_longest("ab", [1, 2, 3], fillvalue="-")))
print(list(takewhile(lambda x: x < 10, count(1, 3))))
print(list(islice(cycle("RGB"), 7)), list(starmap(pow, [(2, 3), (10, 2)])))
flatten = list(chain.from_iterable([[1, 2], [3], []]))
print(flatten)
```

### Sliding window, chunks and dedupe keeping order
```
from collections import deque
from itertools import batched, islice

def window(it, n):
    it = iter(it)
    d = deque(islice(it, n), maxlen=n)
    if len(d) == n: yield tuple(d)
    for x in it:
        d.append(x); yield tuple(d)

print(list(window(range(6), 3)))
print([list(b) for b in batched("abcdefg", 3)])
print(list(dict.fromkeys([3, 1, 3, 2, 1])))                    # unique, order kept
```

## Concurrency

### Which tool to use
I/O-bound with many waits: asyncio or a thread pool. CPU-bound: a process pool (the GIL lets only one thread run Python at a time, unless you use the free-threaded 3.13+ build).
```norun
# I/O-bound, blocking libraries (requests, DB drivers)  -> ThreadPoolExecutor
# I/O-bound, async libraries (httpx, aiohttp, asyncpg)  -> asyncio
# CPU-bound pure Python                                 -> ProcessPoolExecutor
# Heavy numeric work                                    -> numpy / pandas (release the GIL)
```

### concurrent.futures
Threads do not start in the browser build of Python, so copy this one.
```norun
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor, as_completed
import urllib.request

def fetch(url: str) -> int:
    with urllib.request.urlopen(url, timeout=10) as r:
        return len(r.read())

urls = ["https://example.com", "https://python.org"]
with ThreadPoolExecutor(max_workers=8) as pool:
    futures = {pool.submit(fetch, u): u for u in urls}
    for fut in as_completed(futures):
        try:
            print(futures[fut], fut.result())
        except Exception as e:
            print(futures[fut], "failed:", e)

if __name__ == "__main__":                       # needed for process pools
    with ProcessPoolExecutor() as pool:
        print(list(pool.map(pow, [2, 3], [10, 10])))
```

### threading with a lock and a queue
```norun
import threading, queue

counter, lock = 0, threading.Lock()
jobs: queue.Queue[int | None] = queue.Queue()

def worker():
    global counter
    while (n := jobs.get()) is not None:
        with lock:
            counter += n
        jobs.task_done()

threads = [threading.Thread(target=worker, daemon=True) for _ in range(4)]
for t in threads: t.start()
for n in range(100): jobs.put(n)
for _ in threads: jobs.put(None)
for t in threads: t.join()
print(counter)   # 4950
```

### asyncio: TaskGroup, semaphores and queues
TaskGroup (3.11+) cancels the other tasks when one fails; a Semaphore caps how many run at once.
```
import asyncio

async def download(i: int, sem: asyncio.Semaphore) -> int:
    async with sem:
        await asyncio.sleep(0.01)
        return i * 10

async def main():
    sem = asyncio.Semaphore(3)
    async with asyncio.TaskGroup() as tg:
        tasks = [tg.create_task(download(i, sem)) for i in range(6)]
    print([t.result() for t in tasks])

    q: asyncio.Queue[int] = asyncio.Queue()
    async def consumer(name):
        while True:
            item = await q.get()
            print(name, "got", item)
            q.task_done()
    workers = [asyncio.create_task(consumer(f"w{i}")) for i in range(2)]
    for item in range(4): await q.put(item)
    await q.join()
    for w in workers: w.cancel()
    # blocking call from async code (in a normal Python): await asyncio.to_thread(slow_fn, arg)

await main()
```

## Testing

### pytest basics
Files named test_*.py, functions named test_*; plain assert gives detailed failure messages.
```norun
import pytest
from myapp.calc import divide

def test_divide():
    assert divide(6, 3) == 2

def test_divide_by_zero():
    with pytest.raises(ZeroDivisionError, match="division"):
        divide(1, 0)

@pytest.mark.parametrize("a,b,expected", [(4, 2, 2), (9, 3, 3), (1, 4, 0.25)])
def test_many(a, b, expected):
    assert divide(a, b) == pytest.approx(expected)
```

### Fixtures, tmp_path and monkeypatch
```norun
import pytest

@pytest.fixture
def db():
    conn = make_test_db()
    yield conn                 # the test runs here
    conn.close()               # teardown

def test_save(db, tmp_path, monkeypatch):
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setattr("myapp.clock.now", lambda: FIXED_TIME)
    out = tmp_path / "report.csv"
    save_report(db, out)
    assert out.read_text().startswith("id,")
```

### unittest.mock
```
from unittest.mock import MagicMock, patch
import json

api = MagicMock()
api.get_user.return_value = {"id": 1, "name": "Ada"}
print(api.get_user(1)["name"])
api.get_user.assert_called_once_with(1)

with patch("json.dumps", return_value="{}") as fake:
    print(json.dumps({"a": 1}), fake.call_count)

failing = MagicMock(side_effect=TimeoutError("slow"))
try:
    failing()
except TimeoutError as e:
    print("raised", e)
```

### pytest commands
```shell norun
pytest -q                         # quiet
pytest tests/test_api.py::test_login -x   # one test, stop at first failure
pytest -k "login and not slow"    # select by name
pytest --lf                       # rerun last failures
pytest -s                         # show print output
pytest --cov=myapp --cov-report=term-missing   # needs pytest-cov
pytest -n auto                    # parallel, needs pytest-xdist
```

## Packaging and projects

### uv (fast project and package manager)
```shell norun
uv init myapp && cd myapp        # pyproject.toml, .python-version, main.py
uv add requests 'pydantic>=2'    # add a dependency and update uv.lock
uv add --dev pytest ruff
uv run pytest                    # run inside the project's environment
uv sync                          # install exactly what uv.lock says
uv python install 3.12           # install a Python version
uvx ruff check .                 # run a tool without installing it
uv pip install -r requirements.txt   # pip-compatible interface
```

### pyproject.toml
```toml norun
[project]
name = "myapp"
version = "0.1.0"
requires-python = ">=3.12"
dependencies = ["requests>=2.32", "pydantic>=2"]

[project.optional-dependencies]
dev = ["pytest", "ruff", "mypy"]

[project.scripts]
myapp = "myapp.cli:main"          # installs a 'myapp' command

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[tool.ruff]
line-length = 100

[tool.pytest.ini_options]
testpaths = ["tests"]
```

### pip and requirements
```shell norun
python -m pip install -e .               # editable install of the current project
python -m pip install -r requirements.txt
python -m pip freeze > requirements.txt
python -m pip list --outdated
python -m pip show requests              # version and location
ruff check --fix . && ruff format .       # lint and format
```

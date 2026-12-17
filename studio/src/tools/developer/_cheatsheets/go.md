---
lang: go
docs: Go documentation | https://go.dev/doc/
docs: Effective Go | https://go.dev/doc/effective_go
docs: Standard library | https://pkg.go.dev/std
---
Go 1.23+. Complete programs (marked Run) run on the Devvy engine with the Go toolchain installed on this computer; snippets are for copying.

## Basics

### A complete program
```run=go
package main

import (
	"fmt"
	"strings"
)

func main() {
	name := "gopher"
	fmt.Printf("Hello, %s! (%d letters)\n", strings.ToUpper(name), len(name))
	for i := range 3 { // Go 1.22: range over an int
		fmt.Println(i)
	}
}
```

### Variables and constants
```
var count int            // zero value: 0
name := "Ada"            // short declaration (inside functions)
x, y := 1, 2
const Pi = 3.14159
const (
	KB = 1 << (10 * (iota + 1))
	MB
)
```

### Basic types and conversion
```
var i int = 42
f := float64(i) / 3
s := strconv.Itoa(i)           // int to string
n, err := strconv.Atoi("123")  // string to int
b := []byte("hi")
r := []rune("héllo")           // Unicode code points
```

### if, for and switch
```
if v, err := strconv.Atoi(s); err == nil && v > 0 { fmt.Println(v) }
for i := 0; i < 10; i++ { }
for cond { }            // while
for { break }           // forever
switch day {
case "sat", "sun":
	fmt.Println("weekend")
default:
	fmt.Println("weekday")
}
switch { case x > 10: fmt.Println("big") }   // switch true
```

## Collections

### Slices
```
nums := []int{3, 1, 2}
nums = append(nums, 4, 5)
part := nums[1:3]                 // shares memory with nums
buf := make([]string, 0, 10)      // length 0, capacity 10
slices.Sort(nums)
idx := slices.Index(nums, 4)
has := slices.Contains(nums, 9)
for i, v := range nums { fmt.Println(i, v) }
```

### Maps
```
ages := map[string]int{"ada": 36}
ages["lin"] = 29
age, ok := ages["bob"]            // ok is false when missing
delete(ages, "lin")
keys := slices.Sorted(maps.Keys(ages))   // Go 1.23
for k, v := range ages { fmt.Println(k, v) }   // random order
```

### Structs and methods
```
type User struct {
	ID    int    `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email,omitempty"`
}

func (u User) Greeting() string { return "Hi " + u.Name }   // value receiver
func (u *User) Rename(n string) { u.Name = n }              // pointer receiver changes u

u := User{ID: 1, Name: "Ada"}
u.Rename("Ada L.")
```

## Errors

### Return and wrap errors
```
var ErrNotFound = errors.New("not found")

func find(id int) (*User, error) {
	if id <= 0 {
		return nil, fmt.Errorf("find %d: %w", id, ErrNotFound)
	}
	return &User{ID: id}, nil
}

u, err := find(0)
if errors.Is(err, ErrNotFound) { /* handle */ }
var pe *fs.PathError
if errors.As(err, &pe) { fmt.Println(pe.Path) }
```

### defer, panic and recover
```
f, err := os.Open("data.txt")
if err != nil { return err }
defer f.Close()               // runs when the function returns

defer func() {
	if r := recover(); r != nil { log.Println("recovered:", r) }
}()
```

## Interfaces and generics

### Interfaces
```
type Shape interface { Area() float64 }
type Rect struct{ W, H float64 }
func (r Rect) Area() float64 { return r.W * r.H }

var s Shape = Rect{2, 3}       // satisfied implicitly
if r, ok := s.(Rect); ok { fmt.Println(r.W) }
switch v := s.(type) {
case Rect: fmt.Println("rect", v.H)
}
```

### Generics
```run=go
package main

import "fmt"

type Number interface{ ~int | ~int64 | ~float64 }

func Sum[T Number](xs []T) T {
	var total T
	for _, x := range xs {
		total += x
	}
	return total
}

func Map[T, U any](xs []T, f func(T) U) []U {
	out := make([]U, 0, len(xs))
	for _, x := range xs {
		out = append(out, f(x))
	}
	return out
}

func main() {
	fmt.Println(Sum([]float64{1.5, 2.5}), Map([]int{1, 2}, func(n int) string { return fmt.Sprint(n * 10) }))
}
```

## Concurrency

### Goroutines, channels and WaitGroup
```run=go
package main

import (
	"fmt"
	"sync"
)

func main() {
	results := make(chan int, 3)
	var wg sync.WaitGroup
	for i := 1; i <= 3; i++ {
		wg.Add(1)
		go func() { // Go 1.22: each iteration has its own i
			defer wg.Done()
			results <- i * i
		}()
	}
	wg.Wait()
	close(results)
	sum := 0
	for r := range results {
		sum += r
	}
	fmt.Println("sum of squares:", sum)
}
```

### select with timeout and context
```
ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
defer cancel()
select {
case res := <-ch:
	fmt.Println(res)
case <-ctx.Done():
	fmt.Println("timeout:", ctx.Err())
}
```

### Mutex
```
type Counter struct {
	mu sync.Mutex
	n  map[string]int
}
func (c *Counter) Inc(k string) { c.mu.Lock(); defer c.mu.Unlock(); c.n[k]++ }
```

## Standard library

### JSON
```
data, err := json.Marshal(u)                   // struct to JSON
var out User
err = json.Unmarshal([]byte(`{"id":2,"name":"Lin"}`), &out)
enc := json.NewEncoder(os.Stdout); enc.SetIndent("", "  "); enc.Encode(u)
```

### HTTP server (Go 1.22 routing)
```
mux := http.NewServeMux()
mux.HandleFunc("GET /users/{id}", func(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"id": id})
})
log.Fatal(http.ListenAndServe(":8080", mux))
```

### HTTP client
```
client := &http.Client{Timeout: 10 * time.Second}
resp, err := client.Get("https://api.example.com/items")
if err != nil { return err }
defer resp.Body.Close()
body, err := io.ReadAll(resp.Body)
```

## Tooling

### go command
```shell
go mod init example.com/app     # new module
go get github.com/google/uuid@latest
go mod tidy                     # add missing, drop unused
go run .                        # build and run
go build -o bin/app ./cmd/app
go test ./... -race -cover
go vet ./... && gofmt -l .
GOOS=linux GOARCH=arm64 go build   # cross-compile
```

### Tests
```
// sum_test.go
func TestSum(t *testing.T) {
	cases := []struct{ in []int; want int }{{[]int{1, 2}, 3}, {nil, 0}}
	for _, c := range cases {
		if got := Sum(c.in); got != c.want {
			t.Errorf("Sum(%v) = %d, want %d", c.in, got, c.want)
		}
	}
}
```

## Strings and formatting

### fmt verbs
```
fmt.Printf("%v %+v %#v\n", u, u, u)    // value, with field names, Go syntax
fmt.Printf("%T %q %x %08.3f %-6s|%6s|\n", u, "hi", 255, 3.14159, "l", "r")
fmt.Printf("%5d %b %o %e %t %p\n", 42, 5, 8, 1234.5, true, &u)
s := fmt.Sprintf("%s=%d", "n", 3)
err := fmt.Errorf("load %q: %w", path, err)
```

### strings, strconv and Builder
```run=go
package main

import (
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"
)

func main() {
	s := "  Hello, World  "
	t := strings.TrimSpace(s)
	fmt.Println(strings.ToLower(t), strings.Contains(t, "World"), strings.Split(t, ", "), strings.Fields(" a  b c "))
	fmt.Println(strings.HasPrefix(t, "He"), strings.ReplaceAll("a-b-c", "-", "/"), strings.Repeat("ab", 3), strings.Index(t, "o"))
	before, after, found := strings.Cut("key=value", "=")
	fmt.Println(before, after, found, strings.EqualFold("Go", "GO"), strings.Join([]string{"x", "y"}, ","))

	var b strings.Builder
	for i := range 3 {
		fmt.Fprintf(&b, "[%d]", i)
	}
	fmt.Println(b.String())

	f, _ := strconv.ParseFloat("3.25", 64)
	ok, _ := strconv.ParseBool("true")
	n, err := strconv.Atoi("12x")
	fmt.Println(f, ok, n, err, strconv.Quote("a\"b"), strconv.FormatInt(255, 2))
	fmt.Println(len("héllo"), utf8.RuneCountInString("héllo"))
	for i, r := range "hé" {
		fmt.Println(i, string(r))
	}
}
```

## Errors in depth

### Custom error types, errors.Is/As and Join
```run=go
package main

import (
	"errors"
	"fmt"
)

var ErrNotFound = errors.New("not found")

type ValidationError struct {
	Field string
	Msg   string
}

func (e *ValidationError) Error() string { return e.Field + ": " + e.Msg }

func load(id int) error {
	if id == 0 {
		return &ValidationError{Field: "id", Msg: "must not be zero"}
	}
	return fmt.Errorf("load user %d: %w", id, ErrNotFound)
}

func main() {
	err := load(7)
	fmt.Println(err, errors.Is(err, ErrNotFound), errors.Unwrap(err) == ErrNotFound)

	var ve *ValidationError
	if err := load(0); errors.As(err, &ve) {
		fmt.Println("bad field:", ve.Field)
	}

	joined := errors.Join(errors.New("disk full"), ErrNotFound) // Go 1.20
	fmt.Println(joined, "|", errors.Is(joined, ErrNotFound))
}
```

### Error handling style
```
// Add context once per layer, lower case, no trailing punctuation:
if err != nil {
	return fmt.Errorf("parse config %s: %w", path, err)
}
// %w keeps the chain for errors.Is/As; %v hides it (use at API boundaries).
// Handle an error once: either log it or return it, not both.
// Sentinel errors: var ErrX = errors.New(...); types when callers need fields.
```

## Context

### Cancellation, deadlines and values
Pass ctx as the first parameter; never store it in a struct.
```run=go
package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

type ctxKey string

func work(ctx context.Context, d time.Duration) error {
	select {
	case <-time.After(d):
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	err := work(ctx, time.Second)
	fmt.Println(err, errors.Is(err, context.DeadlineExceeded))

	ctx2, cancel2 := context.WithCancelCause(context.Background()) // Go 1.20
	cancel2(errors.New("user left"))
	fmt.Println(ctx2.Err(), context.Cause(ctx2))

	ctx3 := context.WithValue(context.Background(), ctxKey("requestID"), "abc-123")
	fmt.Println(ctx3.Value(ctxKey("requestID")))

	// Go 1.21: keep values but drop the parent's cancellation, e.g. for background cleanup
	detached := context.WithoutCancel(ctx)
	fmt.Println(detached.Err())
}
```

### Context in HTTP handlers and clients
```
func handler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()                                    // cancelled when the client goes away
	rows, err := db.QueryContext(ctx, "SELECT ...")
	...
}
req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
resp, err := http.DefaultClient.Do(req)
```

## Concurrency patterns

### Worker pool
```run=go
package main

import (
	"fmt"
	"sync"
)

func main() {
	jobs := make(chan int)
	results := make(chan string)
	var wg sync.WaitGroup
	for w := 1; w <= 3; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := range jobs {
				results <- fmt.Sprintf("worker %d did job %d", w, j)
			}
		}()
	}
	go func() {
		for j := 1; j <= 6; j++ {
			jobs <- j
		}
		close(jobs)
	}()
	go func() { wg.Wait(); close(results) }()
	count := 0
	for range results {
		count++
	}
	fmt.Println("done:", count)
}
```

### errgroup: run tasks, stop at the first error
golang.org/x/sync/errgroup. SetLimit caps how many goroutines run at once.
```
g, ctx := errgroup.WithContext(ctx)
g.SetLimit(8)
for _, url := range urls {
	g.Go(func() error {
		return fetch(ctx, url)       // ctx is cancelled when any task fails
	})
}
if err := g.Wait(); err != nil {
	return err
}
```

### sync.Once, atomic, RWMutex and ticker
```
var once sync.Once
once.Do(func() { cfg = loadConfig() })
getCfg := sync.OnceValue(loadConfig)          // Go 1.21

var hits atomic.Int64
hits.Add(1); n := hits.Load()

var mu sync.RWMutex
mu.RLock(); v := cache[k]; mu.RUnlock()       // many readers
mu.Lock(); cache[k] = v; mu.Unlock()          // one writer

ticker := time.NewTicker(10 * time.Second)
defer ticker.Stop()
for {
	select {
	case <-ticker.C:
		poll()
	case <-ctx.Done():
		return
	}
}
```

### Pipeline with generators
```run=go
package main

import "fmt"

func gen(nums ...int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for _, n := range nums {
			out <- n
		}
	}()
	return out
}

func square(in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for n := range in {
			out <- n * n
		}
	}()
	return out
}

func main() {
	for v := range square(square(gen(1, 2, 3))) {
		fmt.Println(v)
	}
}
```

## Generics and iterators

### Constraints, generic types and the cmp package
```run=go
package main

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
)

type Stack[T any] struct{ items []T }

func (s *Stack[T]) Push(v T) { s.items = append(s.items, v) }
func (s *Stack[T]) Pop() (T, bool) {
	var zero T
	if len(s.items) == 0 {
		return zero, false
	}
	v := s.items[len(s.items)-1]
	s.items = s.items[:len(s.items)-1]
	return v, true
}

func MaxBy[T any, K cmp.Ordered](xs []T, key func(T) K) T {
	best := xs[0]
	for _, x := range xs[1:] {
		if key(x) > key(best) {
			best = x
		}
	}
	return best
}

type User struct {
	Name string
	Age  int
}

func main() {
	var s Stack[string]
	s.Push("a")
	s.Push("b")
	v, _ := s.Pop()
	users := []User{{"Bo", 31}, {"Al", 25}, {"Cy", 31}}
	fmt.Println(v, MaxBy(users, func(u User) int { return u.Age }).Name, min(3, 1, 2), max(2.5, 1.0))

	slices.SortFunc(users, func(a, b User) int {
		return cmp.Or(cmp.Compare(b.Age, a.Age), strings.Compare(a.Name, b.Name)) // age desc, then name
	})
	fmt.Println(users)
	i, found := slices.BinarySearchFunc(users, "Cy", func(u User, name string) int { return strings.Compare(u.Name, name) })
	fmt.Println(i, found, slices.IndexFunc(users, func(u User) bool { return u.Age < 30 }))
}
```

### Range over functions (Go 1.23 iterators)
```run=go
package main

import (
	"fmt"
	"iter"
	"maps"
	"slices"
)

func Countdown(n int) iter.Seq[int] {
	return func(yield func(int) bool) {
		for i := n; i > 0; i-- {
			if !yield(i) {
				return
			}
		}
	}
}

func main() {
	for v := range Countdown(3) {
		fmt.Println(v)
	}
	m := map[string]int{"b": 2, "a": 1}
	fmt.Println(slices.Sorted(maps.Keys(m)), slices.Collect(Countdown(4)))
	for i, v := range slices.Backward([]string{"x", "y"}) {
		fmt.Println(i, v)
	}
}
```

### Slices and maps helpers
```
slices.Equal(a, b); slices.Reverse(s); slices.Max(s); slices.Compact(s)   // drop adjacent duplicates
slices.Insert(s, 1, x); slices.Delete(s, 1, 3); slices.Clone(s); slices.Chunk(s, 100)
maps.Clone(m); maps.DeleteFunc(m, func(k string, v int) bool { return v == 0 })
clear(m)                                   // Go 1.21: empty a map or zero a slice
copy(dst, src)
```

## Standard library in depth

### Files, bufio and os
```
data, err := os.ReadFile("config.json")
err = os.WriteFile("out.txt", []byte("hi\n"), 0o644)
err = os.MkdirAll("logs/2026", 0o755)
f, err := os.OpenFile("app.log", os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
sc := bufio.NewScanner(f)
sc.Buffer(make([]byte, 1024*1024), 1024*1024)   // allow long lines
for sc.Scan() { line := sc.Text(); _ = line }
w := bufio.NewWriter(f); defer w.Flush()
filepath.WalkDir(".", func(p string, d fs.DirEntry, err error) error { fmt.Println(p); return nil })
matches, _ := filepath.Glob("*.go")
port := cmp.Or(os.Getenv("PORT"), "8080")
```

### Time
```
start := time.Now()
elapsed := time.Since(start)
t, err := time.Parse(time.RFC3339, "2026-03-14T09:30:00Z")
fmt.Println(t.Format("2006-01-02 15:04:05"))   // layout uses the reference time Mon Jan 2 15:04:05 MST 2006
loc, _ := time.LoadLocation("Asia/Kolkata")
fmt.Println(t.In(loc), t.Add(90*time.Minute), t.Truncate(time.Hour), t.Unix())
d, _ := time.ParseDuration("1h30m")
```

### Structured logging with slog (Go 1.21)
```
logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelDebug}))
slog.SetDefault(logger)
slog.Info("order created", "id", 42, "total", 99.5)
slog.Error("payment failed", "err", err, slog.String("user", "ada"))
reqLog := logger.With("request_id", rid)          // fields on every line
reqLog.Debug("cache miss", "key", k)
```

### os/exec
```
cmd := exec.CommandContext(ctx, "git", "rev-parse", "HEAD")
out, err := cmd.Output()                          // stdout; *exec.ExitError on failure
var ee *exec.ExitError
if errors.As(err, &ee) { fmt.Println(string(ee.Stderr)) }
combined, err := exec.Command("ls", "-la").CombinedOutput()
```

### HTTP server with middleware and graceful shutdown
```
func logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		slog.Info("request", "method", r.Method, "path", r.URL.Path, "took", time.Since(start))
	})
}

srv := &http.Server{Addr: ":8080", Handler: logging(mux), ReadHeaderTimeout: 5 * time.Second}
go func() {
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) { log.Fatal(err) }
}()
ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
defer stop()
<-ctx.Done()
shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
defer cancel()
srv.Shutdown(shutdownCtx)                         // finish in-flight requests
```

### embed files into the binary
```
import "embed"

//go:embed templates/*.html static
var assets embed.FS

//go:embed version.txt
var version string
```

## Testing in depth

### Subtests, helpers and parallel tests
```
func TestParse(t *testing.T) {
	tests := map[string]struct {
		in   string
		want int
		err  bool
	}{
		"simple":   {in: "42", want: 42},
		"negative": {in: "-1", want: -1},
		"bad":      {in: "x", err: true},
	}
	for name, tc := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			got, err := Parse(tc.in)
			if (err != nil) != tc.err {
				t.Fatalf("err = %v, want error %v", err, tc.err)
			}
			if got != tc.want {
				t.Errorf("got %d, want %d", got, tc.want)
			}
		})
	}
}

func newTestDB(t *testing.T) *DB {
	t.Helper()                               // failures point at the caller
	db := openDB(t.TempDir())
	t.Cleanup(func() { db.Close() })
	return db
}
```

### httptest, benchmarks and fuzzing
```
func TestHandler(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/users/7", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK { t.Fatal(rec.Code, rec.Body.String()) }
}

func BenchmarkSum(b *testing.B) {
	xs := make([]int, 1000)
	for b.Loop() {                 // Go 1.24; before: for i := 0; i < b.N; i++
		Sum(xs)
	}
}

func FuzzParse(f *testing.F) {
	f.Add("42")
	f.Fuzz(func(t *testing.T, s string) { Parse(s) })   // must not panic
}
```

### go test commands
```shell
go test ./...                              # all packages
go test -run 'TestParse/bad' -v ./pkg/...  # one subtest, verbose
go test -count=1 ./...                     # skip the test cache
go test -race -cover -coverprofile=c.out ./... && go tool cover -html=c.out
go test -bench=. -benchmem ./...
go test -fuzz=FuzzParse -fuzztime=30s
golangci-lint run                          # popular linter bundle
go install golang.org/x/tools/cmd/goimports@latest
```

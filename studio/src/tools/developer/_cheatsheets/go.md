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

---
lang: cpp
docs: cppreference (C and C++) | https://en.cppreference.com/
docs: C++ Core Guidelines | https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines
docs: GCC command options | https://gcc.gnu.org/onlinedocs/gcc/Invoking-GCC.html
docs: CMake tutorial | https://cmake.org/cmake/help/latest/guide/tutorial/index.html
---
C (C17/C23) and modern C++ (C++20/23) with GCC 14+ or Clang 18+. Examples are for copying into a file and compiling; the compile commands are at the top. In C++ prefer standard containers and smart pointers over raw new/delete and C arrays.

## Compile and run

### GCC and Clang
-Wall -Wextra catch many bugs; -g adds debug info; -O2 optimises. Swap gcc/g++ for clang/clang++.
```shell
gcc -std=c17 -Wall -Wextra -g main.c -o app && ./app
g++ -std=c++20 -Wall -Wextra -Wpedantic -g main.cpp -o app && ./app
g++ -std=c++23 -O2 main.cpp util.cpp -o app
g++ -c util.cpp -o util.o && g++ main.cpp util.o -o app     # compile separately, then link
gcc main.c -lm -lpthread -o app                               # link the math and thread libraries
g++ -I include -L lib -lmylib main.cpp -o app                 # headers and libraries elsewhere
```

### Sanitizers and debugging
Sanitizers find memory errors and undefined behaviour at run time; use them in tests, not release builds.
```shell
g++ -std=c++20 -g -fsanitize=address,undefined main.cpp -o app && ./app
g++ -std=c++20 -g -fsanitize=thread main.cpp -o app          # data races
valgrind --leak-check=full ./app
gdb ./app            # run, bt (backtrace), break main.cpp:42, next, step, print x, continue
lldb ./app           # the same on macOS
```

### CMake project
```cmake
cmake_minimum_required(VERSION 3.20)
project(app LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
add_executable(app src/main.cpp src/util.cpp)
target_include_directories(app PRIVATE include)
target_compile_options(app PRIVATE -Wall -Wextra)
```

### Build with CMake
```shell
cmake -S . -B build -DCMAKE_BUILD_TYPE=Debug
cmake --build build -j
./build/app
ctest --test-dir build
cmake -S . -B build -G Ninja -DCMAKE_EXPORT_COMPILE_COMMANDS=ON    # for clangd and IDEs
```

## C basics

### Hello, types and printf
```c
#include <stdio.h>
#include <stdint.h>
#include <stdbool.h>

int main(void) {
    int count = 42;
    double ratio = 0.75;
    char grade = 'A';
    uint32_t id = 4000000000u;          // fixed-width types from stdint.h
    bool ok = true;
    printf("%d %.2f %c %u %s\n", count, ratio, grade, id, ok ? "yes" : "no");
    printf("%zu bytes\n", sizeof(double));   // %zu for size_t
    printf("%5d|%-5d|%05d\n", 7, 7, 7);
    return 0;
}
```

### Strings in C
A C string is a char array ending in '\0'. Always leave room for it and prefer bounded functions.
```c
#include <string.h>
#include <stdio.h>

char name[16] = "edge";
strncat(name, "-01", sizeof name - strlen(name) - 1);
size_t n = strlen(name);                 // 7, not counting '\0'
int same = strcmp(name, "edge-01") == 0;
char buf[64];
snprintf(buf, sizeof buf, "%s has %zu chars", name, n);   // safe formatting
char *dash = strchr(name, '-');          // pointer to the first '-' or NULL
```

### Arrays, structs and enums
```c
int scores[5] = {90, 85, 70};            // rest are 0
size_t len = sizeof scores / sizeof scores[0];

typedef struct {
    char tail[8];
    double lat, lon;
} Aircraft;

Aircraft a = { .tail = "N123", .lat = 51.47, .lon = -0.45 };
Aircraft *p = &a;
p->lat = 52.0;                           // same as (*p).lat

enum State { DOWN, UP, DEGRADED };
enum State s = UP;
```

## Pointers and memory

### Pointer basics
& takes an address, * follows it. A pointer to an array element can move with + and -.
```c
int x = 10;
int *p = &x;          // p holds the address of x
*p = 20;              // x is now 20
int arr[3] = {1, 2, 3};
int *q = arr;         // the array decays to a pointer to its first element
printf("%d %d\n", *(q + 1), q[2]);    // 2 3
int *nothing = NULL;  // check before dereferencing

void swap(int *a, int *b) { int t = *a; *a = *b; *b = t; }
swap(&arr[0], &arr[2]);
```

### Heap memory in C
Every malloc needs exactly one free. Using memory after free, or freeing twice, is undefined behaviour.
```c
#include <stdlib.h>

int *nums = malloc(100 * sizeof *nums);
if (!nums) { perror("malloc"); exit(1); }
for (int i = 0; i < 100; i++) nums[i] = i;
int *bigger = realloc(nums, 200 * sizeof *nums);   // may move the block
if (bigger) nums = bigger;
int *zeros = calloc(50, sizeof(int));              // zero-filled
free(nums);
free(zeros);
nums = NULL;                                       // avoid a dangling pointer
```

### Smart pointers (C++)
unique_ptr has one owner and frees itself; shared_ptr counts owners. Almost never write new and delete yourself.
```
#include <memory>

auto engine = std::make_unique<Engine>(42);        // sole owner
engine->start();
auto moved = std::move(engine);                    // ownership moves; engine is now null

auto cfg = std::make_shared<Config>();             // shared owner, reference counted
std::shared_ptr<Config> other = cfg;               // use_count() == 2
std::weak_ptr<Config> watcher = cfg;               // does not keep it alive
if (auto c = watcher.lock()) { /* still alive */ }
```

### References and const
```
void print(const std::string& s);      // read without copying
void grow(std::vector<int>& v);        // modify the caller's vector
void take(std::string s);              // a copy (or a move from a temporary)
int x = 5;
int& r = x;                             // r is another name for x
const int* p1 = &x;                     // can't change *p1
int* const p2 = &x;                     // can't change p2 itself
constexpr int kMax = 64;                // compile-time constant
```

## C++ language

### Modern C++ essentials
```
#include <iostream>
#include <string>
#include <vector>
#include <format>

int main() {
    auto n = 42;                                  // type deduced
    std::string name = "edge-01";
    std::vector<int> v{3, 1, 4};
    for (const auto& x : v) std::cout << x << ' ';
    if (auto it = name.find('-'); it != std::string::npos)   // if with initializer
        std::cout << "\nprefix " << name.substr(0, it) << '\n';
    auto [lo, hi] = std::pair{1, 9};              // structured bindings
    std::cout << std::format("{} has {} items, range {}-{}\n", name, v.size(), lo, hi);   // C++20
}
```

### Classes
Rule of zero: if members manage themselves (string, vector, unique_ptr), you need no destructor or copy code.
```
class Flight {
public:
    Flight(std::string tail, int seats) : tail_(std::move(tail)), seats_(seats) {}
    const std::string& tail() const { return tail_; }
    int seats() const { return seats_; }
    void book(int n) {
        if (n > seats_) throw std::invalid_argument("not enough seats");
        seats_ -= n;
    }
    bool operator==(const Flight&) const = default;    // C++20
private:
    std::string tail_;
    int seats_;
};
```

### Inheritance and virtual functions
```
struct Shape {
    virtual ~Shape() = default;                // virtual destructor in a base class
    virtual double area() const = 0;           // pure virtual: Shape is abstract
};
struct Circle : Shape {
    double r;
    explicit Circle(double r) : r(r) {}
    double area() const override { return 3.14159 * r * r; }
};
std::vector<std::unique_ptr<Shape>> shapes;
shapes.push_back(std::make_unique<Circle>(2.0));
for (const auto& s : shapes) std::cout << s->area() << '\n';
```

### Templates, lambdas and concepts
```
template <typename T>
T biggest(const std::vector<T>& v) { return *std::max_element(v.begin(), v.end()); }

template <std::integral T>                     // C++20 concept
T half(T x) { return x / 2; }

int limit = 10;
auto over = [limit](int x) { return x > limit; };          // capture by value
auto add = [&total = limit](int x) { total += x; };        // capture by reference
auto generic = [](auto a, auto b) { return a + b; };
```

### Errors: exceptions and optional
```
#include <optional>
#include <stdexcept>

std::optional<int> parse_port(const std::string& s) {
    try { int p = std::stoi(s); return (p > 0 && p < 65536) ? std::optional{p} : std::nullopt; }
    catch (const std::exception&) { return std::nullopt; }
}
if (auto p = parse_port("8080")) std::cout << *p << '\n';
std::cout << parse_port("x").value_or(80) << '\n';
// C++23: std::expected<int, std::string> returns a value or an error
```

## STL containers

### vector, array, string
```
std::vector<int> v = {5, 2, 8};
v.push_back(1); v.emplace_back(7); v.pop_back();
v.insert(v.begin(), 0); v.erase(v.begin() + 1);
v.size(); v.empty(); v.front(); v.back(); v.at(1);   // at() checks bounds
v.reserve(1000);                                     // avoid reallocations
std::array<int, 3> a{1, 2, 3};                       // fixed size, on the stack
std::string s = "hello";
s += " world"; s.substr(0, 5); s.find("lo"); s.starts_with("he");   // starts_with: C++20
std::to_string(42); std::stoi("42"); std::stod("3.14");
```

### map, unordered_map, set
map and set are sorted (O(log n)); the unordered versions are hash tables (O(1) average).
```
std::unordered_map<std::string, int> count;
count["a"]++;                                  // inserts 0 first if missing
if (count.contains("a")) { }                   // C++20 (else: count.find("a") != count.end())
for (const auto& [key, value] : count) std::cout << key << '=' << value << '\n';
count.erase("a");

std::map<int, std::string> byId{{2, "b"}, {1, "a"}};   // iterates in key order
auto it = byId.lower_bound(2);                          // first key >= 2

std::set<int> seen{3, 1, 2};
seen.insert(5); seen.count(3);
std::unordered_set<std::string> names;
```

### Stack, queue, deque, priority_queue
priority_queue is a max-heap by default; pass std::greater for a min-heap.
```
std::stack<int> st; st.push(1); st.top(); st.pop();
std::queue<int> q; q.push(1); q.front(); q.pop();
std::deque<int> d; d.push_front(1); d.push_back(2);
std::priority_queue<int> maxHeap; maxHeap.push(5); maxHeap.top();
std::priority_queue<int, std::vector<int>, std::greater<int>> minHeap;
using Item = std::pair<int, std::string>;                  // (priority, name)
std::priority_queue<Item, std::vector<Item>, std::greater<Item>> tasks;
```

### Which container?
```text
vector          default choice: contiguous, fast iteration, O(1) push_back
deque           push and pop at both ends
list            stable iterators, splicing (rarely the fastest)
unordered_map   key -> value lookups, no order
map             key -> value, sorted, range queries (lower_bound)
set / unordered_set   unique values
priority_queue  repeatedly take the smallest or largest
array           fixed size known at compile time
span            a view over contiguous data (C++20), no ownership
string_view     a read-only view of a string, no copy
```

## STL algorithms

### Sort, search and count
Ranges versions (std::ranges::sort(v)) take the whole container (C++20).
```
#include <algorithm>
#include <numeric>

std::sort(v.begin(), v.end());                          // ascending
std::sort(v.begin(), v.end(), std::greater<>());        // descending
std::ranges::sort(people, {}, &Person::age);            // by a member (C++20 projection)
std::stable_sort(v.begin(), v.end(), [](int a, int b) { return a % 10 < b % 10; });
bool has = std::binary_search(v.begin(), v.end(), 7);   // v must be sorted
auto it = std::lower_bound(v.begin(), v.end(), 7);
auto pos = std::find(v.begin(), v.end(), 7);            // == v.end() when missing
auto n = std::count_if(v.begin(), v.end(), [](int x) { return x > 3; });
auto [mn, mx] = std::minmax_element(v.begin(), v.end());
```

### Transform, accumulate, remove
```
int sum = std::accumulate(v.begin(), v.end(), 0);
long long big = std::accumulate(v.begin(), v.end(), 0LL);           // avoid int overflow
std::transform(v.begin(), v.end(), v.begin(), [](int x) { return x * 2; });
std::erase_if(v, [](int x) { return x < 0; });                    // C++20, replaces erase-remove
v.erase(std::unique(v.begin(), v.end()), v.end());                // dedupe a sorted vector
std::reverse(v.begin(), v.end());
std::iota(v.begin(), v.end(), 1);                                 // 1, 2, 3, ...
bool all = std::all_of(v.begin(), v.end(), [](int x) { return x > 0; });
```

### Ranges and views (C++20/23)
Views are lazy: nothing is computed until you iterate.
```
#include <ranges>
namespace views = std::views;

for (int x : v | views::filter([](int x) { return x % 2 == 0; })
               | views::transform([](int x) { return x * x; })
               | views::take(3))
    std::cout << x << ' ';
for (int i : views::iota(0, 5)) { }                               // 0..4
for (auto [i, x] : views::enumerate(v)) { }                       // C++23
auto words = std::string("a,b,c") | views::split(',');
auto evens = v | views::filter([](int x) { return x % 2 == 0; }) | std::ranges::to<std::vector>();   // C++23
```

## Common pitfalls

### Bugs the compiler may not catch
```text
Reading an uninitialised variable           always initialise: int x = 0;
Off-by-one: i <= n on an array of size n    use i < n, or range-for
Returning a pointer/reference to a local     the local dies at return
Iterator invalidated after push_back/erase   re-acquire it, or use indexes
Signed overflow (INT_MAX + 1)               undefined behaviour: use long long or check
Comparing signed and unsigned (i < v.size()) use size_t or std::ssize(v)
= instead of == in a condition               -Wall warns; write if (x == 5)
Missing virtual destructor in a base class   derived part never destroyed
Integer division 5 / 2 == 2                  5 / 2.0 == 2.5
```

### Fast input and output for contests
```
#include <bits/stdc++.h>          // GCC only: includes everything (fine for contests, not projects)
using namespace std;
int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n; cin >> n;
    vector<long long> a(n);
    for (auto& x : a) cin >> x;
    cout << accumulate(a.begin(), a.end(), 0LL) << '\n';   // '\n', not endl (endl flushes)
}
```

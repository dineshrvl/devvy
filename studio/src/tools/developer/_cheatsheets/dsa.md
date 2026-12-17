---
lang: python
run: python
docs: Python time complexity (wiki) | https://wiki.python.org/moin/TimeComplexity
docs: heapq | https://docs.python.org/3/library/heapq.html
docs: bisect | https://docs.python.org/3/library/bisect.html
docs: collections | https://docs.python.org/3/library/collections.html
---
Data structures and algorithms for interviews and coursework: costs first, then the patterns that solve most problems, each as a short Python template you can run here and change. Big-O tables are copy only. n is the input size; "amortized" means averaged over many operations.

## Big-O at a glance

### Growth rates
From fastest to slowest. For n = 1,000,000 a computer does roughly 10^8 simple steps per second (less in Python).
```text norun
O(1)          constant       hash lookup, array index
O(log n)      logarithmic    binary search, balanced tree, heap push/pop   (~20 steps)
O(n)          linear         one pass                                      (~10^6)
O(n log n)    linearithmic   good sorting                                  (~2x10^7)
O(n^2)        quadratic      all pairs: fine for n <= ~10^4
O(2^n)        exponential    all subsets: n <= ~20-25
O(n!)         factorial      all orderings: n <= ~10
```

### Data structure operations
Average case; worst case in brackets where it differs.
```text norun
Structure             Access   Search   Insert          Delete          Python
Array / list          O(1)     O(n)     O(1)* end, O(n) O(1) end, O(n)  list
Linked list           O(n)     O(n)     O(1) at node    O(1) at node    (deque ends)
Hash table            -        O(1)     O(1)  [O(n)]    O(1)  [O(n)]    dict, set
Balanced BST          O(log n) O(log n) O(log n)        O(log n)        sortedcontainers
Binary heap           O(1) min -        O(log n)        O(log n) pop    heapq
Stack                 O(1) top -        O(1)            O(1)            list append/pop
Queue / deque         O(1) end -        O(1)            O(1)            collections.deque
Trie                  -        O(k)     O(k)            O(k)            dict of dicts (k = key length)
Union-find            -        ~O(1)    ~O(1) union     -               list (see below)
* amortized
```

### Sorting algorithms
Python's sorted() and list.sort() use Timsort (powersort since 3.11): stable, O(n log n), O(n) on nearly sorted data.
```text norun
Algorithm        Best        Average     Worst       Space     Stable
Bubble           O(n)        O(n^2)      O(n^2)      O(1)      yes
Insertion        O(n)        O(n^2)      O(n^2)      O(1)      yes     good for tiny or nearly sorted
Selection        O(n^2)      O(n^2)      O(n^2)      O(1)      no
Merge            O(n log n)  O(n log n)  O(n log n)  O(n)      yes
Quick            O(n log n)  O(n log n)  O(n^2)      O(log n)  no      fast in practice
Heap             O(n log n)  O(n log n)  O(n log n)  O(1)      no
Counting         O(n + k)    O(n + k)    O(n + k)    O(k)      yes     small integer keys
Radix            O(d(n + k)) O(d(n + k)) O(d(n + k)) O(n + k)  yes
Timsort          O(n)        O(n log n)  O(n log n)  O(n)      yes
```

### Graph and other algorithm costs
V vertices, E edges.
```text norun
BFS / DFS                     O(V + E)
Dijkstra (binary heap)        O((V + E) log V)     no negative edges
Bellman-Ford                  O(V * E)             negative edges, detects negative cycles
Floyd-Warshall                O(V^3)               all pairs
Topological sort (Kahn)       O(V + E)
Kruskal / Prim (heap)         O(E log E) / O(E log V)
Union-find with path compression + rank   ~O(α(n)) per operation
Binary search                 O(log n)
```

## Python tools for DSA

### Built-ins worth knowing
```
from collections import Counter, defaultdict, deque
import heapq, bisect

counts = Counter("mississippi")
print(counts.most_common(2))            # [('i', 4), ('s', 4)]
graph = defaultdict(list); graph["a"].append("b")
q = deque([1, 2]); q.appendleft(0); q.append(3); print(q.popleft(), q.pop())
nums = [5, 1, 4]; heapq.heapify(nums); heapq.heappush(nums, 2); print(heapq.heappop(nums))
sorted_list = [1, 3, 5, 7]; print(bisect.bisect_left(sorted_list, 5), bisect.bisect_right(sorted_list, 5))
print(sorted(["bb", "a", "ccc"], key=len, reverse=True))
print(float("inf") > 10**18)
```

### Merge sort and quicksort
```
def merge_sort(a):
    if len(a) <= 1:
        return a
    mid = len(a) // 2
    left, right = merge_sort(a[:mid]), merge_sort(a[mid:])
    out, i, j = [], 0, 0
    while i < len(left) and j < len(right):
        if left[i] <= right[j]:
            out.append(left[i]); i += 1
        else:
            out.append(right[j]); j += 1
    return out + left[i:] + right[j:]

def quick_sort(a):
    if len(a) <= 1:
        return a
    pivot = a[len(a) // 2]
    return quick_sort([x for x in a if x < pivot]) + [x for x in a if x == pivot] + quick_sort([x for x in a if x > pivot])

print(merge_sort([5, 2, 9, 1, 5, 6]), quick_sort([3, 7, 1, 8, 2]))
```

## Arrays and strings

### Two pointers
Sorted input, pairs, or reversing in place: move one pointer from each end, or a slow and a fast pointer. O(n).
```
def pair_with_sum(nums, target):      # nums sorted
    lo, hi = 0, len(nums) - 1
    while lo < hi:
        s = nums[lo] + nums[hi]
        if s == target:
            return lo, hi
        if s < target:
            lo += 1
        else:
            hi -= 1
    return None

def remove_duplicates(nums):          # sorted, in place; returns the new length
    k = 0
    for x in nums:
        if k == 0 or x != nums[k - 1]:
            nums[k] = x; k += 1
    return k

print(pair_with_sum([1, 2, 4, 7, 11], 15), remove_duplicates([1, 1, 2, 3, 3]))
```

### Sliding window
Longest or shortest subarray or substring with a property: grow the right edge, shrink the left while the window is invalid. O(n).
```
def longest_unique(s):
    seen, left, best = {}, 0, 0
    for right, ch in enumerate(s):
        if ch in seen and seen[ch] >= left:
            left = seen[ch] + 1
        seen[ch] = right
        best = max(best, right - left + 1)
    return best

def min_len_sum_at_least(nums, target):   # positive numbers
    left, total, best = 0, 0, float("inf")
    for right, x in enumerate(nums):
        total += x
        while total >= target:
            best = min(best, right - left + 1)
            total -= nums[left]; left += 1
    return 0 if best == float("inf") else best

print(longest_unique("abcabcbb"), min_len_sum_at_least([2, 3, 1, 2, 4, 3], 7))
```

### Prefix sums and hash maps
Range sums in O(1) after O(n) setup; count subarrays with a given sum using a map of prefix counts.
```
from itertools import accumulate
from collections import defaultdict

nums = [3, 1, 4, 1, 5, 9]
prefix = [0, *accumulate(nums)]
print("sum of nums[1:4] =", prefix[4] - prefix[1])

def count_subarrays_with_sum(nums, k):
    seen, total, count = defaultdict(int, {0: 1}), 0, 0
    for x in nums:
        total += x
        count += seen[total - k]
        seen[total] += 1
    return count

def two_sum(nums, target):            # unsorted, O(n)
    index = {}
    for i, x in enumerate(nums):
        if target - x in index:
            return index[target - x], i
        index[x] = i

print(count_subarrays_with_sum([1, 1, 1], 2), two_sum([2, 7, 11, 15], 9))
```

### Monotonic stack
Next greater or smaller element, histogram areas, stock spans: keep a stack in increasing or decreasing order. O(n).
```
def next_greater(nums):
    out, stack = [-1] * len(nums), []      # stack holds indexes, values decreasing
    for i, x in enumerate(nums):
        while stack and nums[stack[-1]] < x:
            out[stack.pop()] = x
        stack.append(i)
    return out

def valid_brackets(s):
    pairs, stack = {")": "(", "]": "[", "}": "{"}, []
    for ch in s:
        if ch in "([{":
            stack.append(ch)
        elif not stack or stack.pop() != pairs[ch]:
            return False
    return not stack

print(next_greater([2, 1, 2, 4, 3]), valid_brackets("{[()]}"), valid_brackets("(]"))
```

## Binary search

### On a sorted array
Keep the invariant clear: here the answer is always in [lo, hi). O(log n).
```
def lower_bound(a, target):      # first index with a[i] >= target
    lo, hi = 0, len(a)
    while lo < hi:
        mid = (lo + hi) // 2
        if a[mid] < target:
            lo = mid + 1
        else:
            hi = mid
    return lo

a = [1, 3, 3, 5, 8]
i = lower_bound(a, 3)
print(i, i < len(a) and a[i] == 3)   # found at 1
print(lower_bound(a, 4))             # 3: where 4 would go
```

### On the answer
"Smallest x that works" when works(x) is false, false, ..., true, true. Common for capacity, speed and time limits.
```
def ship_within_days(weights, days):
    def works(cap):
        need, load = 1, 0
        for w in weights:
            if load + w > cap:
                need, load = need + 1, 0
            load += w
        return need <= days
    lo, hi = max(weights), sum(weights)
    while lo < hi:
        mid = (lo + hi) // 2
        if works(mid):
            hi = mid
        else:
            lo = mid + 1
    return lo

print(ship_within_days([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5))   # 15
```

## Linked lists and trees

### Linked list: reverse and find the middle
```
class Node:
    def __init__(self, val, next=None):
        self.val, self.next = val, next

def reverse(head):
    prev = None
    while head:
        head.next, prev, head = prev, head, head.next
    return prev

def middle(head):                  # slow and fast pointers; also detects cycles
    slow = fast = head
    while fast and fast.next:
        slow, fast = slow.next, fast.next.next
    return slow

def to_list(head):
    out = []
    while head:
        out.append(head.val); head = head.next
    return out

head = Node(1, Node(2, Node(3, Node(4, Node(5)))))
print(middle(head).val, to_list(reverse(head)))
```

### Binary tree traversals
```
class Tree:
    def __init__(self, val, left=None, right=None):
        self.val, self.left, self.right = val, left, right

def inorder(t):
    return inorder(t.left) + [t.val] + inorder(t.right) if t else []

def depth(t):
    return 1 + max(depth(t.left), depth(t.right)) if t else 0

def level_order(t):
    from collections import deque
    out, q = [], deque([t] if t else [])
    while q:
        level = []
        for _ in range(len(q)):
            n = q.popleft(); level.append(n.val)
            q.extend(c for c in (n.left, n.right) if c)
        out.append(level)
    return out

root = Tree(4, Tree(2, Tree(1), Tree(3)), Tree(6, None, Tree(7)))
print(inorder(root), depth(root), level_order(root))
```

### Binary search tree checks
```
def is_bst(t, lo=float("-inf"), hi=float("inf")):
    if not t:
        return True
    return lo < t.val < hi and is_bst(t.left, lo, t.val) and is_bst(t.right, t.val, hi)

def lca(t, a, b):                  # lowest common ancestor in a BST
    while t:
        if a < t.val and b < t.val:
            t = t.left
        elif a > t.val and b > t.val:
            t = t.right
        else:
            return t.val

class T:
    def __init__(self, v, l=None, r=None): self.val, self.left, self.right = v, l, r
root = T(6, T(2, T(0), T(4)), T(8, T(7), T(9)))
print(is_bst(root), lca(root, 0, 4), lca(root, 2, 8))
```

## Graphs

### BFS: shortest path in an unweighted graph
Queue, and mark nodes visited when you add them. O(V + E).
```
from collections import deque

def shortest_path(graph, start, goal):
    prev, q = {start: None}, deque([start])
    while q:
        node = q.popleft()
        if node == goal:
            path = []
            while node is not None:
                path.append(node); node = prev[node]
            return path[::-1]
        for nxt in graph[node]:
            if nxt not in prev:
                prev[nxt] = node; q.append(nxt)
    return None

g = {"A": ["B", "C"], "B": ["D"], "C": ["D", "E"], "D": ["F"], "E": ["F"], "F": []}
print(shortest_path(g, "A", "F"))
```

### DFS: count islands on a grid
Recursion or an explicit stack. The grid version is the classic "connected components" problem.
```
def islands(grid):
    rows, cols, seen, count = len(grid), len(grid[0]), set(), 0
    def dfs(r, c):
        stack = [(r, c)]
        while stack:
            r, c = stack.pop()
            if (r, c) in seen or not (0 <= r < rows and 0 <= c < cols) or grid[r][c] == "0":
                continue
            seen.add((r, c))
            stack += [(r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)]
    for r in range(rows):
        for c in range(cols):
            if grid[r][c] == "1" and (r, c) not in seen:
                count += 1; dfs(r, c)
    return count

print(islands(["11000", "11000", "00100", "00011"]))   # 3
```

### Topological sort (Kahn's algorithm)
Order tasks so each comes after its prerequisites; if not every node is output, there is a cycle.
```
from collections import deque, defaultdict

def topo_order(n, edges):          # edges: (before, after)
    graph, indeg = defaultdict(list), [0] * n
    for a, b in edges:
        graph[a].append(b); indeg[b] += 1
    q = deque(i for i in range(n) if indeg[i] == 0)
    order = []
    while q:
        node = q.popleft(); order.append(node)
        for nxt in graph[node]:
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                q.append(nxt)
    return order if len(order) == n else None   # None: cycle

print(topo_order(4, [(0, 1), (0, 2), (1, 3), (2, 3)]), topo_order(2, [(0, 1), (1, 0)]))
```

### Dijkstra: shortest paths with weights
Non-negative weights only. Skip stale heap entries.
```
import heapq

def dijkstra(graph, src):
    dist, heap = {src: 0}, [(0, src)]
    while heap:
        d, node = heapq.heappop(heap)
        if d > dist.get(node, float("inf")):
            continue
        for nxt, w in graph[node]:
            nd = d + w
            if nd < dist.get(nxt, float("inf")):
                dist[nxt] = nd; heapq.heappush(heap, (nd, nxt))
    return dist

g = {"A": [("B", 4), ("C", 1)], "B": [("D", 1)], "C": [("B", 2), ("D", 5)], "D": []}
print(dijkstra(g, "A"))   # {'A': 0, 'B': 3, 'C': 1, 'D': 4}
```

### Union-find (disjoint set)
Merge groups and ask "same group?" almost in O(1). Used for connected components, Kruskal and cycle detection.
```
class DSU:
    def __init__(self, n):
        self.parent, self.size = list(range(n)), [1] * n
    def find(self, x):
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]   # path halving
            x = self.parent[x]
        return x
    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return False                                   # already joined: a cycle
        if self.size[ra] < self.size[rb]:
            ra, rb = rb, ra
        self.parent[rb] = ra; self.size[ra] += self.size[rb]
        return True

d = DSU(5)
print(d.union(0, 1), d.union(1, 2), d.union(0, 2), d.find(2) == d.find(0), d.find(3) == d.find(0))
```

## Heaps, tries and backtracking

### Heap: top k and merging
heapq is a min-heap; push negatives for a max-heap. Top k of n in O(n log k).
```
import heapq

nums = [5, 1, 9, 3, 7, 2]
print(heapq.nlargest(3, nums), heapq.nsmallest(2, nums))

def top_k_frequent(words, k):
    from collections import Counter
    return [w for w, _ in Counter(words).most_common(k)]

def kth_largest(nums, k):
    heap = []
    for x in nums:
        heapq.heappush(heap, x)
        if len(heap) > k:
            heapq.heappop(heap)
    return heap[0]

print(top_k_frequent(["a", "b", "a", "c", "b", "a"], 2), kth_largest(nums, 2))
print(list(heapq.merge([1, 4, 7], [2, 5, 8], [3, 6])))
```

### Trie (prefix tree)
Word lookup and autocomplete in O(length of the word).
```
class Trie:
    def __init__(self):
        self.root = {}
    def insert(self, word):
        node = self.root
        for ch in word:
            node = node.setdefault(ch, {})
        node["$"] = True
    def contains(self, word):
        node = self._walk(word)
        return bool(node and "$" in node)
    def starts_with(self, prefix):
        node, out = self._walk(prefix), []
        def collect(n, path):
            if "$" in n:
                out.append(prefix + path)
            for ch, child in n.items():
                if ch != "$":
                    collect(child, path + ch)
        if node:
            collect(node, "")
        return out
    def _walk(self, s):
        node = self.root
        for ch in s:
            if ch not in node:
                return None
            node = node[ch]
        return node

t = Trie()
for w in ["car", "cart", "care", "dog"]:
    t.insert(w)
print(t.contains("car"), t.contains("ca"), sorted(t.starts_with("car")))
```

### Backtracking: subsets, permutations, combinations
Choose, explore, un-choose. Prune early when a partial answer cannot work.
```
def subsets(nums):
    out, path = [], []
    def go(i):
        if i == len(nums):
            out.append(path[:]); return
        path.append(nums[i]); go(i + 1); path.pop()   # take it
        go(i + 1)                                      # skip it
    go(0)
    return out

def permutations(nums):
    out = []
    def go(path, left):
        if not left:
            out.append(path); return
        for i in range(len(left)):
            go(path + [left[i]], left[:i] + left[i + 1:])
    go([], nums)
    return out

def combination_sum(cands, target):
    out = []
    def go(start, path, remain):
        if remain == 0:
            out.append(path); return
        for i in range(start, len(cands)):
            if cands[i] <= remain:
                go(i, path + [cands[i]], remain - cands[i])
    go(0, [], target)
    return out

print(subsets([1, 2, 3]))
print(permutations([1, 2, 3]))
print(combination_sum([2, 3, 6, 7], 7))
```

## Dynamic programming

### Memoised recursion (top-down)
Write the recursion, then cache it. Works when sub-problems repeat.
```
from functools import cache

@cache
def fib(n):
    return n if n < 2 else fib(n - 1) + fib(n - 2)

@cache
def climb(n):                 # ways to climb n stairs taking 1 or 2 steps
    return 1 if n <= 1 else climb(n - 1) + climb(n - 2)

def coin_change(coins, amount):
    @cache
    def best(a):
        if a == 0:
            return 0
        options = [best(a - c) for c in coins if c <= a]
        return min(options, default=float("inf")) + 1
    r = best(amount)
    return -1 if r == float("inf") else r

print(fib(80), climb(10), coin_change([1, 2, 5], 11), coin_change([2], 3))
```

### Table (bottom-up): knapsack and LIS
Define dp[i] in words first, then the transition, then the base case and the order to fill it.
```
def knapsack(weights, values, cap):        # 0/1 knapsack, O(n * cap)
    dp = [0] * (cap + 1)                   # dp[c] = best value with capacity c
    for w, v in zip(weights, values):
        for c in range(cap, w - 1, -1):    # backwards so each item is used once
            dp[c] = max(dp[c], dp[c - w] + v)
    return dp[cap]

def lis(nums):                             # longest increasing subsequence, O(n log n)
    import bisect
    tails = []
    for x in nums:
        i = bisect.bisect_left(tails, x)
        tails[i:i + 1] = [x]
    return len(tails)

print(knapsack([1, 3, 4, 5], [1, 4, 5, 7], 7), lis([10, 9, 2, 5, 3, 7, 101, 18]))
```

### 2D DP: edit distance and longest common subsequence
```
def edit_distance(a, b):
    dp = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(len(a) + 1):
        for j in range(len(b) + 1):
            if i == 0 or j == 0:
                dp[i][j] = i + j
            elif a[i - 1] == b[j - 1]:
                dp[i][j] = dp[i - 1][j - 1]
            else:
                dp[i][j] = 1 + min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1])
    return dp[-1][-1]

def lcs(a, b):
    dp = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(1, len(a) + 1):
        for j in range(1, len(b) + 1):
            dp[i][j] = dp[i - 1][j - 1] + 1 if a[i - 1] == b[j - 1] else max(dp[i - 1][j], dp[i][j - 1])
    return dp[-1][-1]

print(edit_distance("kitten", "sitting"), lcs("abcde", "ace"))
```

### Which pattern?
```text norun
Sorted array, pair or triple with a sum        two pointers
Longest/shortest substring or subarray          sliding window
Subarray sums, many range queries              prefix sums + hash map
"Minimum x such that ..." with a yes/no test    binary search on the answer
Shortest path, unweighted / levels             BFS
All paths, connected regions, cycles           DFS
Weighted shortest path                         Dijkstra (heap)
Order with prerequisites                       topological sort
Groups that merge, "are these connected?"      union-find
Top k, k-th largest, merge sorted lists        heap
Prefix search, autocomplete                    trie
All combinations / permutations / boards       backtracking
Count ways, min/max cost, overlapping choices  dynamic programming
Next greater/smaller, brackets                 monotonic stack
```

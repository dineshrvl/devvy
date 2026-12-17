---
num: 295
slug: find-median-from-data-stream
title: Find Median from Data Stream
difficulty: Hard
topics: Two Pointers, Design, Sorting, Heap (Priority Queue), Data Stream
pattern: Heap
signature: MedianFinder()
design: MedianFinder
compare: float
---
Build a class `MedianFinder` that receives numbers one at a time and can report the **median** of everything received so far. The median is the middle value of the sorted numbers; when there is an even count, it is the average of the two middle values (so it can be a fraction, like `2.5`).

- `MedianFinder()` starts with no numbers.
- `addNum(num)` adds a number (returns nothing).
- `findMedian()` returns the current median. It is only called after at least one `addNum`.

In the tests, `ops` lists the calls in order and `in` their arguments; the expected output has `null` for calls that return nothing. Answers within 10⁻⁵ of the true median are accepted.

## Constraints
- −10⁵ ≤ `num` ≤ 10⁵
- Up to 5 × 10⁴ calls.

## Hints
- Keeping a sorted list makes `findMedian` instant, but each insert shifts up to n items. Do you really need the whole order?
- You only need the largest value of the lower half and the smallest value of the upper half.
- Use two heaps: a max-heap for the lower half and a min-heap for the upper half, and keep their sizes equal or off by one.

## Approach
Sorting on every `findMedian` costs O(n log n) per call; keeping a sorted array with binary-search insertion costs O(n) per `addNum` because of shifting. Both are too slow for many calls.

Split the numbers into two halves:

- `low`: a **max-heap** with the smaller half,
- `high`: a **min-heap** with the larger half,

with every value in `low` ≤ every value in `high`, and `low` holding the same number of values as `high` or one more.

To add `num`: push it into `low`, then move `low`'s largest into `high` (this keeps the ordering rule even if `num` belonged in the upper half). If `high` is now bigger than `low`, move `high`'s smallest back to `low`. Each add is a few O(log n) heap operations.

The median is then the top of `low` when the count is odd, or the average of both tops when it is even, which is O(1).

Python's `heapq` is a min-heap only, so `low` stores negated values. JavaScript has no heap, so the solution has a small one that takes a comparison function.

## Complexity
O(log n) per `addNum`, O(1) per `findMedian`, O(n) space.

```python
import heapq

class MedianFinder:
    def __init__(self):
        self.low = []   # max-heap via negated values
        self.high = []  # min-heap

    def addNum(self, num):
        heapq.heappush(self.low, -num)
        heapq.heappush(self.high, -heapq.heappop(self.low))
        if len(self.high) > len(self.low):
            heapq.heappush(self.low, -heapq.heappop(self.high))

    def findMedian(self):
        if len(self.low) > len(self.high):
            return float(-self.low[0])
        return (-self.low[0] + self.high[0]) / 2
```

```javascript
class Heap {
  constructor(before) { this.a = []; this.before = before; }
  get size() { return this.a.length; }
  peek() { return this.a[0]; }
  push(x) {
    const a = this.a;
    a.push(x);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.before(a[i], a[p])) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.before(a[l], a[m])) m = l;
        if (r < a.length && this.before(a[r], a[m])) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

class MedianFinder {
  constructor() {
    this.low = new Heap((x, y) => x > y);  // max-heap
    this.high = new Heap((x, y) => x < y); // min-heap
  }
  addNum(num) {
    this.low.push(num);
    this.high.push(this.low.pop());
    if (this.high.size > this.low.size) this.low.push(this.high.pop());
  }
  findMedian() {
    if (this.low.size > this.high.size) return this.low.peek();
    return (this.low.peek() + this.high.peek()) / 2;
  }
}
```

```tests
[
  { "ops": ["MedianFinder", "addNum", "findMedian", "addNum", "findMedian", "addNum", "findMedian"], "in": [[], [4], [], [1], [], [9], []], "out": [null, null, 4.0, null, 2.5, null, 4.0], "show": true },
  { "ops": ["MedianFinder", "addNum", "addNum", "addNum", "addNum", "findMedian", "addNum", "findMedian"], "in": [[], [10], [20], [30], [40], [], [25], []], "out": [null, null, null, null, null, 25.0, null, 25.0], "show": true },
  { "ops": ["MedianFinder", "addNum", "findMedian", "addNum", "findMedian", "addNum", "findMedian", "addNum", "findMedian"], "in": [[], [-1], [], [-2], [], [-3], [], [-4], []], "out": [null, null, -1.0, null, -1.5, null, -2.0, null, -2.5] },
  { "ops": ["MedianFinder", "addNum", "addNum", "addNum", "findMedian", "addNum", "findMedian"], "in": [[], [5], [5], [5], [], [1], []], "out": [null, null, null, null, 5.0, null, 5.0] },
  { "ops": ["MedianFinder", "addNum", "addNum", "findMedian", "addNum", "addNum", "findMedian"], "in": [[], [100000], [-100000], [], [0], [3], []], "out": [null, null, null, 0.0, null, null, 1.5] }
]
```

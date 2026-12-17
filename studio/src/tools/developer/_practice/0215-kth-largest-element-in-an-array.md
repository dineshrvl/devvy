---
num: 215
slug: kth-largest-element-in-an-array
title: Kth Largest Element in an Array
difficulty: Medium
topics: Array, Divide and Conquer, Sorting, Heap (Priority Queue), Quickselect
pattern: Heap
signature: findKthLargest(nums: int[], k: int) -> int
---
You are given a list of numbers `nums` and a number `k`. Return the `k`-th largest value: the value that would be at position `k` (counting from 1) if the list were sorted from largest to smallest. Repeated values count separately, so in `[5,5,1]` the 2nd largest is `5`.

Can you do better than sorting the whole list?

## Constraints
- 1 ≤ `k` ≤ length of `nums` ≤ 10⁵
- −10⁴ ≤ `nums[i]` ≤ 10⁴

## Hints
- Sorting and picking position `n − k` works in O(n log n). You only care about the top `k` values though.
- Keep the `k` largest values seen so far. Among them, which one do you need to look at and possibly throw away?
- A min-heap of size `k` keeps its smallest at the top, and that smallest is exactly the `k`-th largest.

## Approach
**Sorting**: sort and return `nums[n − k]`. O(n log n), simple and often fine.

**Min-heap of size k**: walk through the numbers, pushing each into a min-heap. Whenever the heap grows past `k` items, pop its smallest. The heap then always holds the `k` largest values seen so far, and its top (the smallest of those) is the `k`-th largest. At the end, return the top. Each step costs O(log k).

**Quickselect** is the other classic: partition around a pivot like quicksort, but only recurse into the side that contains position `n − k`. It is O(n) on average (with a random pivot) but O(n²) in the worst case, and it reorders the input.

The heap version is a pattern worth knowing: "top k" problems usually mean a heap of size k with the opposite ordering (min-heap for the largest, max-heap for the smallest). JavaScript has no built-in heap, so the solution includes a small one.

## Complexity
O(n log k) time, O(k) extra space for the heap.

```python
import heapq

def findKthLargest(nums, k):
    heap = []
    for x in nums:
        heapq.heappush(heap, x)
        if len(heap) > k:
            heapq.heappop(heap)
    return heap[0]
```

```javascript
function findKthLargest(nums, k) {
  const heap = [];
  const push = (x) => {
    heap.push(x);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p] <= heap[i]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const last = heap.pop();
    if (!heap.length) return;
    heap[0] = last;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < heap.length && heap[l] < heap[m]) m = l;
      if (r < heap.length && heap[r] < heap[m]) m = r;
      if (m === i) break;
      [heap[m], heap[i]] = [heap[i], heap[m]];
      i = m;
    }
  };
  for (const x of nums) {
    push(x);
    if (heap.length > k) pop();
  }
  return heap[0];
}
```

```tests
[
  { "in": [[7, 2, 9, 4, 1], 2], "out": 7, "show": true },
  { "in": [[5, 5, 1], 2], "out": 5, "show": true },
  { "in": [[3], 1], "out": 3 },
  { "in": [[4, 8, 1, 6], 4], "out": 1 },
  { "in": [[4, 8, 1, 6], 1], "out": 8 },
  { "in": [[-3, -1, -2, -5], 2], "out": -2 },
  { "in": [[2, 2, 2, 3, 3, 1], 3], "out": 2 },
  { "in": [[10, 9, 8, 7, 6, 5, 4, 3, 2, 1], 7], "out": 4 }
]
```

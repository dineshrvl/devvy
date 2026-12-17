---
num: 347
slug: top-k-frequent-elements
title: Top K Frequent Elements
difficulty: Medium
topics: Array, Hash Table, Divide and Conquer, Sorting, Heap (Priority Queue), Bucket Sort, Counting, Quickselect
pattern: Bucket sort
signature: topKFrequent(nums: int[], k: int) -> int[]
compare: unordered
---
Given a list of whole numbers `nums` and a number `k`, return the `k` values that appear most often. You may return them in any order. The input is chosen so that the answer is unique (there are no ties at the cut-off).

Try to do better than O(n log n).

## Constraints
- 1 ≤ length of `nums` ≤ 10⁵
- −10⁴ ≤ `nums[i]` ≤ 10⁴
- 1 ≤ `k` ≤ number of distinct values

## Hints
- Start by counting how often each value appears.
- Sorting the distinct values by count works in O(n log n). A heap of size `k` gets O(n log k).
- A count can be at most `n`. Put each value into a bucket indexed by its count, then read the buckets from the top.

## Approach
First **count** each value with a dictionary.

Then use **bucket sort** on the counts: make a list of `n + 1` buckets, where bucket `c` holds every value that appears exactly `c` times. Walk the buckets from `n` down to `1`, collecting values until you have `k` of them.

This is linear because counts are whole numbers between 1 and `n`, so no comparison sort is needed.

Other good answers: sort the `(count, value)` pairs (O(n log n)), or keep a min-heap of size `k` while scanning the counts (O(n log k)); in Python, `Counter(nums).most_common(k)` does the heap version for you.

## Complexity
O(n) time, O(n) extra space.

```python
from collections import Counter

def topKFrequent(nums, k):
    count = Counter(nums)
    buckets = [[] for _ in range(len(nums) + 1)]
    for v, c in count.items():
        buckets[c].append(v)
    out = []
    for c in range(len(buckets) - 1, 0, -1):
        for v in buckets[c]:
            out.append(v)
            if len(out) == k:
                return out
    return out
```

```javascript
function topKFrequent(nums, k) {
  const count = new Map();
  for (const x of nums) count.set(x, (count.get(x) ?? 0) + 1);
  const buckets = Array.from({ length: nums.length + 1 }, () => []);
  for (const [v, c] of count) buckets[c].push(v);
  const out = [];
  for (let c = buckets.length - 1; c > 0; c--) {
    for (const v of buckets[c]) {
      out.push(v);
      if (out.length === k) return out;
    }
  }
  return out;
}
```

```tests
[
  { "in": [[4, 4, 4, 6, 6, 9], 2], "out": [4, 6], "show": true },
  { "in": [[7], 1], "out": [7], "show": true },
  { "in": [[1, 2, 2, 3, 3, 3], 3], "out": [1, 2, 3] },
  { "in": [[-1, -1, 5, 5, 5, 0], 1], "out": [5] },
  { "in": [[8, 8, 2, 2, 2, 3, 3, 3, 3, 1], 3], "out": [3, 2, 8] },
  { "in": [[10, 20], 2], "out": [10, 20] },
  { "in": [[0, 0, 0, 1, 1, 2, 2, 2, 2], 2], "out": [2, 0] }
]
```

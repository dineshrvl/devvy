---
num: 35
slug: search-insert-position
title: Search Insert Position
difficulty: Easy
topics: Array, Binary Search
pattern: Binary search
signature: searchInsert(nums: int[], target: int) -> int
---
You are given a list `nums` of distinct numbers sorted from smallest to largest, and a number `target`. If `target` is in the list, return its index. If not, return the index where it would have to be inserted to keep the list sorted.

Aim for O(log n) time.

## Constraints
- 1 ≤ length of `nums` ≤ 10⁴
- −10⁴ ≤ `nums[i]`, `target` ≤ 10⁴
- The values in `nums` are distinct and sorted ascending.

## Hints
- Both cases ask the same question: what is the first index whose value is **at least** `target`?
- That question has a yes/no answer that flips exactly once along the list, which is what binary search needs.
- Search over the range `[0, n]` (one past the end is a valid answer) and keep the half that still contains the first "yes".

## Approach
Scanning left to right until you meet a value `≥ target` is correct but O(n).

Notice that "is `nums[i] ≥ target`?" is false for a prefix of the list and true for the rest. The answer is the first true position, or `n` if there is none. Binary search finds that boundary:

- Keep `lo = 0`, `hi = n` (the answer is always in `[lo, hi]`).
- Look at `mid = (lo + hi) // 2`. If `nums[mid] < target`, the boundary is to the right: `lo = mid + 1`. Otherwise `mid` could be the answer: `hi = mid`.
- When `lo == hi`, that is the answer.

This "lower bound" shape is worth memorising: it never needs a separate "found it" branch, and it handles targets smaller than everything (answer `0`) and larger than everything (answer `n`) without special cases.

## Complexity
O(log n) time, O(1) extra space.

```python
def searchInsert(nums, target):
    lo, hi = 0, len(nums)
    while lo < hi:
        mid = (lo + hi) // 2
        if nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid
    return lo
```

```javascript
function searchInsert(nums, target) {
  let lo = 0, hi = nums.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (nums[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
```

```tests
[
  { "in": [[2, 4, 6, 8], 6], "out": 2, "show": true },
  { "in": [[2, 4, 6, 8], 5], "out": 2, "show": true },
  { "in": [[2, 4, 6, 8], 9], "out": 4, "show": true },
  { "in": [[2, 4, 6, 8], 1], "out": 0 },
  { "in": [[7], 7], "out": 0 },
  { "in": [[7], 10], "out": 1 },
  { "in": [[-9, -3, 0, 4], -4], "out": 1 },
  { "in": [[1, 3, 5, 7, 9, 11], 11], "out": 5 }
]
```

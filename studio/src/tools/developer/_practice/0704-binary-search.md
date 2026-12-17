---
num: 704
slug: binary-search
title: Binary Search
difficulty: Easy
topics: Array, Binary Search
pattern: Binary search
signature: search(nums: int[], target: int) -> int
---
You are given a list `nums` of distinct numbers sorted from smallest to largest, and a number `target`. Return the index of `target` in the list, or `-1` if it is not there.

Your solution should run in O(log n) time.

## Constraints
- 1 ≤ length of `nums` ≤ 10⁴
- −10⁴ ≤ `nums[i]`, `target` ≤ 10⁴
- The values are distinct and sorted ascending.

## Hints
- Looking at the middle value tells you which half cannot contain `target`.
- Keep two indexes, `lo` and `hi`, for the part of the list still worth searching.
- Stop when the range is empty (`lo > hi`): the target is not there.

## Approach
A linear scan works but takes O(n) and ignores the sorting.

Keep a search window `[lo, hi]`, starting with the whole list. Look at `mid = (lo + hi) // 2`:

- If `nums[mid] == target`, you are done.
- If `nums[mid] < target`, everything at or left of `mid` is too small: `lo = mid + 1`.
- Otherwise everything at or right of `mid` is too big: `hi = mid − 1`.

Each step halves the window, so after about log₂ n steps it is either found or the window is empty, in which case return `-1`.

Two classic mistakes: using `lo < hi` with this inclusive window (it skips the last candidate) and setting `lo = mid` instead of `mid + 1` (it can loop forever). In languages with fixed-size integers, `lo + (hi − lo) // 2` avoids overflow.

## Complexity
O(log n) time, O(1) extra space.

```python
def search(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1
```

```javascript
function search(nums, target) {
  let lo = 0, hi = nums.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}
```

```tests
[
  { "in": [[-4, 0, 2, 5, 9, 13], 5], "out": 3, "show": true },
  { "in": [[-4, 0, 2, 5, 9, 13], 4], "out": -1, "show": true },
  { "in": [[6], 6], "out": 0 },
  { "in": [[6], 2], "out": -1 },
  { "in": [[1, 2, 3, 4, 5, 6, 7], 1], "out": 0 },
  { "in": [[1, 2, 3, 4, 5, 6, 7], 7], "out": 6 },
  { "in": [[-10, -5, -1], -5], "out": 1 },
  { "in": [[2, 4, 6, 8], 100], "out": -1 }
]
```

---
num: 153
slug: find-minimum-in-rotated-sorted-array
title: Find Minimum in Rotated Sorted Array
difficulty: Medium
topics: Array, Binary Search
pattern: Binary search
signature: findMin(nums: int[]) -> int
---
A list of **distinct** numbers was sorted ascending and then rotated some number of times (possibly zero), meaning items were moved, in order, from the front to the back. For example `[2,4,6,8,10]` might have become `[8,10,2,4,6]`.

Given the rotated list, return its smallest value. Your solution must run in O(log n) time.

## Constraints
- 1 ≤ length of `nums` ≤ 5000
- −5000 ≤ `nums[i]` ≤ 5000
- All values are distinct.

## Hints
- The minimum is the only place where a value is smaller than the one before it.
- Compare the middle value with the **last** value of the window. What does it tell you about where the drop is?
- If `nums[mid] > nums[hi]`, the drop is to the right of `mid`; otherwise the minimum is at `mid` or to its left.

## Approach
`min(nums)` is O(n). For O(log n), binary search for the rotation point.

Keep a window `[lo, hi]` that always contains the minimum, starting with the whole list. Look at `mid`:

- If `nums[mid] > nums[hi]`, the values go up from `mid` and then drop somewhere before `hi`, so the minimum is strictly right of `mid`: `lo = mid + 1`.
- Otherwise `nums[mid] < nums[hi]` (values are distinct), so `mid..hi` is sorted and the minimum is `mid` or something left of it: `hi = mid`.

Stop when `lo == hi`; that index holds the minimum.

Comparing with `nums[hi]` instead of `nums[lo]` is what makes this clean: it also works for a list that is not rotated at all, where the answer is simply index 0.

## Complexity
O(log n) time, O(1) extra space.

```python
def findMin(nums):
    lo, hi = 0, len(nums) - 1
    while lo < hi:
        mid = (lo + hi) // 2
        if nums[mid] > nums[hi]:
            lo = mid + 1
        else:
            hi = mid
    return nums[lo]
```

```javascript
function findMin(nums) {
  let lo = 0, hi = nums.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (nums[mid] > nums[hi]) lo = mid + 1;
    else hi = mid;
  }
  return nums[lo];
}
```

```tests
[
  { "in": [[8, 10, 2, 4, 6]], "out": 2, "show": true },
  { "in": [[2, 4, 6, 8, 10]], "out": 2, "show": true },
  { "in": [[42]], "out": 42 },
  { "in": [[2, 1]], "out": 1 },
  { "in": [[1, 2]], "out": 1 },
  { "in": [[5, 6, 7, 8, 9, 1]], "out": 1 },
  { "in": [[9, 1, 2, 3, 4, 5]], "out": 1 },
  { "in": [[-1, 0, 3, -7, -5, -3]], "out": -7 }
]
```

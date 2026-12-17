---
num: 33
slug: search-in-rotated-sorted-array
title: Search in Rotated Sorted Array
difficulty: Medium
topics: Array, Binary Search
pattern: Binary search
signature: search(nums: int[], target: int) -> int
---
A list of **distinct** numbers was sorted ascending and then possibly **rotated**: some number of items were moved, in order, from the front to the back. For example `[1,3,5,7,9]` rotated by 2 is `[5,7,9,1,3]`.

Given the rotated list `nums` and a `target`, return the index of `target`, or `-1` if it is not in the list. Your solution must run in O(log n) time.

## Constraints
- 1 ≤ length of `nums` ≤ 5000
- −10⁴ ≤ `nums[i]`, `target` ≤ 10⁴
- All values are distinct; the rotation may be by 0 (not rotated at all).

## Hints
- Cut a rotated list anywhere in two. At least one of the two halves is in normal sorted order.
- You can tell which half is sorted by comparing `nums[lo]` with `nums[mid]`.
- In the sorted half, a simple range check tells you whether the target can be there. If not, it must be in the other half.

## Approach
A linear scan is O(n). To get O(log n), adapt binary search.

With window `[lo, hi]` and middle `mid`, the rotation point (where values drop) is in at most one of the halves `[lo, mid]` and `[mid, hi]`, so the other half is sorted:

- If `nums[lo] ≤ nums[mid]`, the **left** half is sorted. If `nums[lo] ≤ target < nums[mid]`, search left (`hi = mid − 1`), otherwise go right (`lo = mid + 1`).
- Otherwise the **right** half is sorted. If `nums[mid] < target ≤ nums[hi]`, search right, otherwise go left.

Check `nums[mid] == target` first. Each step throws away half the window, and the range checks only ever look at a sorted half, where they are trustworthy.

The `≤` in `nums[lo] ≤ nums[mid]` matters when `lo == mid` (a window of one or two items). An alternative is two binary searches: first find the rotation point (the minimum), then do a normal binary search on the correct side.

## Complexity
O(log n) time, O(1) extra space.

```python
def search(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if nums[mid] == target:
            return mid
        if nums[lo] <= nums[mid]:
            if nums[lo] <= target < nums[mid]:
                hi = mid - 1
            else:
                lo = mid + 1
        else:
            if nums[mid] < target <= nums[hi]:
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
    if (nums[lo] <= nums[mid]) {
      if (nums[lo] <= target && target < nums[mid]) hi = mid - 1;
      else lo = mid + 1;
    } else {
      if (nums[mid] < target && target <= nums[hi]) lo = mid + 1;
      else hi = mid - 1;
    }
  }
  return -1;
}
```

```tests
[
  { "in": [[5, 7, 9, 1, 3], 1], "out": 3, "show": true },
  { "in": [[5, 7, 9, 1, 3], 6], "out": -1, "show": true },
  { "in": [[8], 8], "out": 0 },
  { "in": [[8], 2], "out": -1 },
  { "in": [[2, 1], 1], "out": 1 },
  { "in": [[1, 2, 3, 4, 5, 6], 5], "out": 4 },
  { "in": [[30, 40, 50, 10, 20], 40], "out": 1 },
  { "in": [[6, 7, 8, 9, 10, 1, 2], 2], "out": 6 },
  { "in": [[3, 4, 5, 6, 7, 8, 1], 3], "out": 0 }
]
```

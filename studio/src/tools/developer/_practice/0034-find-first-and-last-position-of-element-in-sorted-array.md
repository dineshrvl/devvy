---
num: 34
slug: find-first-and-last-position-of-element-in-sorted-array
title: Find First and Last Position of Element in Sorted Array
difficulty: Medium
topics: Array, Binary Search
pattern: Binary search
signature: searchRange(nums: int[], target: int) -> int[]
---
You are given a list `nums` sorted in non-decreasing order (values may repeat) and a number `target`. Return `[first, last]`: the indexes of the first and last occurrence of `target`. If `target` is not in the list, return `[-1, -1]`.

Your solution must run in O(log n) time.

## Constraints
- 0 ≤ length of `nums` ≤ 10⁵
- −10⁹ ≤ `nums[i]`, `target` ≤ 10⁹

## Hints
- Finding any one copy of `target` and then walking outwards is O(n) when there are many copies.
- Ask two separate binary-search questions: where is the first value `≥ target`, and where is the first value `> target`?
- The second answer minus one is the last occurrence. Check the first answer really holds `target` before trusting either.

## Approach
Walking left and right from one found copy can touch every element (think of a list that is all `target`), so it is O(n) in the worst case.

Instead, use a **lower bound** binary search twice. `lower(x)` returns the first index whose value is `≥ x` (or `n` if none), using the half-open window `[0, n)`: if `nums[mid] < x` move `lo = mid + 1`, else `hi = mid`.

- `first = lower(target)`. If `first == n` or `nums[first] != target`, the target is absent: return `[-1, -1]`.
- `last = lower(target + 1) − 1`. This works because the values are whole numbers: the first value `≥ target + 1` is the first value bigger than `target`.

(For non-integer values, write an `upper` bound with `≤` in place of `<` instead.) In Python, `bisect_left` and `bisect_right` do exactly these two searches.

## Complexity
O(log n) time, O(1) extra space.

```python
def searchRange(nums, target):
    def lower(x):
        lo, hi = 0, len(nums)
        while lo < hi:
            mid = (lo + hi) // 2
            if nums[mid] < x:
                lo = mid + 1
            else:
                hi = mid
        return lo

    first = lower(target)
    if first == len(nums) or nums[first] != target:
        return [-1, -1]
    return [first, lower(target + 1) - 1]
```

```javascript
function searchRange(nums, target) {
  const lower = (x) => {
    let lo = 0, hi = nums.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (nums[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const first = lower(target);
  if (first === nums.length || nums[first] !== target) return [-1, -1];
  return [first, lower(target + 1) - 1];
}
```

```tests
[
  { "in": [[1, 3, 3, 3, 6, 9], 3], "out": [1, 3], "show": true },
  { "in": [[1, 3, 3, 3, 6, 9], 4], "out": [-1, -1], "show": true },
  { "in": [[], 0], "out": [-1, -1], "show": true },
  { "in": [[5], 5], "out": [0, 0] },
  { "in": [[2, 2, 2, 2], 2], "out": [0, 3] },
  { "in": [[1, 2, 3], 3], "out": [2, 2] },
  { "in": [[1, 2, 3], 0], "out": [-1, -1] },
  { "in": [[-4, -4, -1, 0, 0, 0, 7], 0], "out": [3, 5] },
  { "in": [[1, 2, 3], 10], "out": [-1, -1] }
]
```

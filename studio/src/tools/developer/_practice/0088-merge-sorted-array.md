---
num: 88
slug: merge-sorted-array
title: Merge Sorted Array
difficulty: Easy
topics: Array, Two Pointers, Sorting
pattern: Two pointers
signature: merge(nums1: int[], m: int, nums2: int[], n: int) -> void
inplace: 0
---
You have two sorted lists of numbers, `nums1` and `nums2`. Only the first `m` entries of `nums1` are real values; it has room for `m + n` entries in total, and the last `n` slots are padding zeros. `nums2` holds `n` real values.

Copy everything from `nums2` into `nums1` so that the first `m + n` entries of `nums1` are all the values in sorted order. Change `nums1` itself; return nothing.

## Constraints
- `nums1` has length `m + n`; `nums2` has length `n`
- 0 ≤ `m`, `n` ≤ 200, and `m + n` ≥ 1
- −10⁹ ≤ values ≤ 10⁹; both inputs are sorted in non-decreasing order.

## Hints
- Merging from the front means shifting values in `nums1` out of the way. Is there an end of the array where the space is already free?
- The largest value of all goes in the very last slot. Which two numbers could it be?
- Fill `nums1` from the back with three indexes: the end of the real part of `nums1`, the end of `nums2`, and the slot to write.

## Approach
The simple way is to put `nums2` into the padding and sort the whole array: correct, but O((m+n) log(m+n)) and it throws away the fact that both halves are already sorted.

The better way is to merge **from the back**. Keep `i = m − 1` (last real value in `nums1`), `j = n − 1` (last value in `nums2`) and `k = m + n − 1` (the slot to fill). While `j ≥ 0`, put the larger of `nums1[i]` and `nums2[j]` at `k` and step the one you used back by one.

Writing from the back is safe: `k` is always at or beyond `i`, so you never overwrite a value of `nums1` you have not looked at yet. You can stop as soon as `nums2` is used up, because whatever remains at the front of `nums1` is already in place. If `nums1` runs out first (`i < 0`), the rest of `nums2` is copied in.

## Complexity
O(m + n) time, O(1) extra space.

```python
def merge(nums1, m, nums2, n):
    i, j, k = m - 1, n - 1, m + n - 1
    while j >= 0:
        if i >= 0 and nums1[i] > nums2[j]:
            nums1[k] = nums1[i]
            i -= 1
        else:
            nums1[k] = nums2[j]
            j -= 1
        k -= 1
```

```javascript
function merge(nums1, m, nums2, n) {
  let i = m - 1, j = n - 1, k = m + n - 1;
  while (j >= 0) {
    if (i >= 0 && nums1[i] > nums2[j]) nums1[k--] = nums1[i--];
    else nums1[k--] = nums2[j--];
  }
}
```

```tests
[
  { "in": [[1, 4, 7, 0, 0, 0], 3, [2, 5, 6], 3], "out": [1, 2, 4, 5, 6, 7], "show": true },
  { "in": [[3], 1, [], 0], "out": [3], "show": true },
  { "in": [[0], 0, [8], 1], "out": [8], "show": true },
  { "in": [[4, 5, 6, 0, 0, 0], 3, [1, 2, 3], 3], "out": [1, 2, 3, 4, 5, 6] },
  { "in": [[1, 2, 3, 0, 0], 3, [7, 9], 2], "out": [1, 2, 3, 7, 9] },
  { "in": [[2, 2, 0, 0], 2, [2, 2], 2], "out": [2, 2, 2, 2] },
  { "in": [[-5, 0, 10, 0, 0, 0, 0], 3, [-7, -5, 3, 20], 4], "out": [-7, -5, -5, 0, 3, 10, 20] },
  { "in": [[0, 0, 0], 0, [-1, 0, 1], 3], "out": [-1, 0, 1] }
]
```

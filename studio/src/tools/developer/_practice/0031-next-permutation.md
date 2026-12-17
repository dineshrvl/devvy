---
num: 31
slug: next-permutation
title: Next Permutation
difficulty: Medium
topics: Array, Two Pointers
pattern: Array manipulation
signature: nextPermutation(nums: int[]) -> void
inplace: 0
---
Imagine listing every ordering of the numbers in `nums` in dictionary (lexicographic) order: `[1,2,3]`, `[1,3,2]`, `[2,1,3]`, `[2,3,1]`, `[3,1,2]`, `[3,2,1]`. Rearrange `nums` into the ordering that comes **right after** its current one.

If `nums` is already the last ordering (fully descending), wrap around to the first one: sorted ascending.

Change `nums` **in place** using O(1) extra memory and return nothing. The tests check `nums` after your function runs.

## Constraints
- 1 ≤ length of `nums` ≤ 100
- 0 ≤ `nums[i]` ≤ 100 (values may repeat)

## Hints
- To get the very next ordering you want to change positions as far to the right as possible. Look at the list from the end.
- Find the longest descending run at the end. That part is already at its "largest" arrangement and cannot be increased on its own.
- Let `i` be the position just before that run. Swap `nums[i]` with the smallest value in the run that is bigger than it, then reverse the run.

## Approach
Generating all orderings and picking the next is O(n!), far too slow.

Read the list from the right:

1. **Find the pivot.** Move `i` left from `n − 2` while `nums[i] ≥ nums[i + 1]`. Everything after `i` is now a non-increasing run, already its largest arrangement. If `i` falls off the left end, the whole list is descending: just reverse it to get the smallest ordering.
2. **Find the successor.** Move `j` left from the end until `nums[j] > nums[i]`. Because the run is non-increasing, this is the smallest value in the run that is larger than `nums[i]`.
3. **Swap** `nums[i]` and `nums[j]`. The run after `i` is still non-increasing.
4. **Reverse** the run after `i`, so it becomes ascending, the smallest arrangement of those values.

Example: `[1, 5, 8, 4, 7, 6, 5, 3, 1]`. The tail `7, 6, 5, 3, 1` is descending, so the pivot is the `4`. The smallest tail value bigger than 4 is `5`; swap to get `[1, 5, 8, 5, 7, 6, 4, 3, 1]`, then reverse the tail: `[1, 5, 8, 5, 1, 3, 4, 6, 7]`.

## Complexity
O(n) time, O(1) extra space.

```python
def nextPermutation(nums):
    i = len(nums) - 2
    while i >= 0 and nums[i] >= nums[i + 1]:
        i -= 1
    if i >= 0:
        j = len(nums) - 1
        while nums[j] <= nums[i]:
            j -= 1
        nums[i], nums[j] = nums[j], nums[i]
    lo, hi = i + 1, len(nums) - 1
    while lo < hi:
        nums[lo], nums[hi] = nums[hi], nums[lo]
        lo += 1
        hi -= 1
```

```javascript
function nextPermutation(nums) {
  let i = nums.length - 2;
  while (i >= 0 && nums[i] >= nums[i + 1]) i--;
  if (i >= 0) {
    let j = nums.length - 1;
    while (nums[j] <= nums[i]) j--;
    [nums[i], nums[j]] = [nums[j], nums[i]];
  }
  for (let lo = i + 1, hi = nums.length - 1; lo < hi; lo++, hi--) {
    [nums[lo], nums[hi]] = [nums[hi], nums[lo]];
  }
}
```

```tests
[
  { "in": [[1, 3, 2]], "out": [2, 1, 3], "show": true },
  { "in": [[4, 3, 2, 1]], "out": [1, 2, 3, 4], "show": true },
  { "in": [[1, 5, 8, 4, 7, 6, 5, 3, 1]], "out": [1, 5, 8, 5, 1, 3, 4, 6, 7] },
  { "in": [[1]], "out": [1] },
  { "in": [[2, 2, 7]], "out": [2, 7, 2] },
  { "in": [[2, 3, 1]], "out": [3, 1, 2] },
  { "in": [[1, 2]], "out": [2, 1] },
  { "in": [[5, 1, 1]], "out": [1, 1, 5] },
  { "in": [[1, 3, 3, 2]], "out": [2, 1, 3, 3] }
]
```

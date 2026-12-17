---
num: 78
slug: subsets
title: Subsets
difficulty: Medium
topics: Array, Backtracking, Bit Manipulation
pattern: Backtracking
signature: subsets(nums: int[]) -> int[][]
compare: unordered-deep
---
You are given a list `nums` of distinct whole numbers. Return every possible **subset** (the power set): every selection of some of the numbers, including the empty selection and the whole list. No subset may appear twice. The subsets, and the numbers inside each subset, may be in any order.

## Constraints
- 1 ≤ length of `nums` ≤ 10
- −10 ≤ `nums[i]` ≤ 10, all different

## Hints
- Each number is either in a subset or not — two choices per number, so 2ⁿ subsets.
- Backtracking: at index `i`, decide "take `nums[i]`" or "skip it", then move to `i + 1`.
- Or build iteratively: start with `[[]]`, and for each number add a copy of every existing subset with that number appended.

## Approach
**Include / exclude.** Walk through the numbers with a helper `go(i)` and a current `path`. When `i == n`, record a copy of `path`. Otherwise explore both branches: append `nums[i]` and call `go(i + 1)`, pop it, then call `go(i + 1)` without it. Every leaf is a distinct subset.

**Start-index backtracking.** Record `path` at every call (not only at the leaves), then for each `j` from `start` to `n − 1`, append `nums[j]`, recurse with `start = j + 1`, and pop. Because later calls only pick numbers after `j`, each subset is produced once, in increasing index order.

**Iterative.** Begin with `[[]]`; for each number `x`, extend the list with `s + [x]` for every subset `s` already there. The list doubles with each number. A bitmask from `0` to `2ⁿ − 1` (bit `i` set = include `nums[i]`) gives the same result.

## Complexity
O(n · 2ⁿ) time and output size; O(n) extra space besides the output.

```python
def subsets(nums):
    out, path = [], []
    def go(start):
        out.append(path[:])
        for j in range(start, len(nums)):
            path.append(nums[j])
            go(j + 1)
            path.pop()
    go(0)
    return out
```

```javascript
function subsets(nums) {
  let out = [[]];
  for (const x of nums) out = out.concat(out.map((s) => [...s, x]));
  return out;
}
```

```tests
[
  { "in": [[1, 2, 3]], "out": [[], [1], [2], [3], [1, 2], [1, 3], [2, 3], [1, 2, 3]], "show": true },
  { "in": [[0]], "out": [[], [0]], "show": true },
  { "in": [[4, -1]], "out": [[], [4], [-1], [4, -1]] },
  { "in": [[5, 0, 9]], "out": [[], [5], [0], [9], [5, 0], [5, 9], [0, 9], [5, 0, 9]] },
  { "in": [[1, 2, 3, 4]], "out": [[], [1], [2], [3], [4], [1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4], [1, 2, 3], [1, 2, 4], [1, 3, 4], [2, 3, 4], [1, 2, 3, 4]] },
  { "in": [[-10]], "out": [[], [-10]] }
]
```

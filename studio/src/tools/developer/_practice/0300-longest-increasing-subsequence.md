---
num: 300
slug: longest-increasing-subsequence
title: Longest Increasing Subsequence
difficulty: Medium
topics: Array, Binary Search, Dynamic Programming
pattern: 1-D dynamic programming
signature: lengthOfLIS(nums: int[]) -> int
---
Given a list of whole numbers `nums`, return the length of the longest **strictly increasing subsequence**.

A subsequence keeps some of the numbers in their original order but may skip any of them. For example, `[2, 5, 9]` is a subsequence of `[2, 7, 5, 1, 9]`. Strictly increasing means each number is larger than the one before it (equal numbers do not count).

## Constraints
- 1 ≤ length of `nums` ≤ 2500
- −10⁴ ≤ `nums[i]` ≤ 10⁴

## Hints
- Let `L(i)` be the longest increasing subsequence that **ends** at index `i`. Which earlier positions can it extend?
- `L(i) = 1 + max(L(j))` over `j < i` with `nums[j] < nums[i]`. That is O(n²).
- For O(n log n): keep, for each length, the smallest possible last number of an increasing subsequence of that length. That list is sorted, so you can binary search it.

## Approach
**O(n²) dynamic programming.** Let `L(i)` be the length of the longest strictly increasing subsequence ending exactly at `nums[i]`. It either is `nums[i]` alone, or extends one ending at an earlier, smaller number:

`L(i) = 1 + max(L(j) for j < i if nums[j] < nums[i])`, or `1` if there is no such `j`.

The answer is the largest `L(i)`. (The brute force checks all 2ⁿ subsequences.)

**O(n log n) with "tails".** Keep a list `tails` where `tails[k]` is the smallest last number of any increasing subsequence of length `k + 1` seen so far. It is always sorted. For each `x`:
- find the first position in `tails` holding a value `≥ x` (binary search);
- if there is none, append `x` (a longer subsequence now exists);
- otherwise replace that value with `x` (same length, smaller ending, which is better for the future).

The length of `tails` at the end is the answer. Note `tails` is not itself a valid subsequence; only its length matters.

## Complexity
O(n log n) time, O(n) space (O(n²) time for the simpler table).

```python
from bisect import bisect_left

def lengthOfLIS(nums):
    tails = []
    for x in nums:
        k = bisect_left(tails, x)
        if k == len(tails):
            tails.append(x)
        else:
            tails[k] = x
    return len(tails)
```

```javascript
function lengthOfLIS(nums) {
  const tails = [];
  for (const x of nums) {
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = x;
  }
  return tails.length;
}
```

```tests
[
  { "in": [[3, 1, 4, 1, 5, 9, 2, 6]], "out": 4, "show": true },
  { "in": [[7, 7, 7]], "out": 1, "show": true },
  { "in": [[5]], "out": 1 },
  { "in": [[1, 2, 3, 4, 5]], "out": 5 },
  { "in": [[5, 4, 3, 2, 1]], "out": 1 },
  { "in": [[0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15]], "out": 6 },
  { "in": [[2, 2, 3, 3, 4]], "out": 3 },
  { "in": [[-5, -3, -4, 0, -1, 2]], "out": 4 }
]
```

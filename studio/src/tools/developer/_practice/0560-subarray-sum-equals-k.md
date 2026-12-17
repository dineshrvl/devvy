---
num: 560
slug: subarray-sum-equals-k
title: Subarray Sum Equals K
difficulty: Medium
topics: Array, Hash Table, Prefix Sum
pattern: Prefix sum
signature: subarraySum(nums: int[], k: int) -> int
---
Given a list of whole numbers `nums` (which may include negatives and zeros) and a number `k`, count how many **contiguous**, non-empty slices of the list add up to exactly `k`.

## Constraints
- 1 ≤ length of `nums` ≤ 2 × 10⁴
- −1000 ≤ `nums[i]` ≤ 1000
- −10⁷ ≤ `k` ≤ 10⁷

## Hints
- Summing every slice from scratch is O(n³); extending each start with a running sum is O(n²).
- A sliding window does not work here, because negative numbers mean a longer window can have a smaller sum.
- Let `P` be the running (prefix) sum. A slice ending here sums to `k` exactly when some earlier prefix sum equals `P − k`. Count prefix sums in a dictionary.

## Approach
Let `prefix[j]` be the sum of the first `j` values. The slice from index `i` to `j − 1` sums to `prefix[j] − prefix[i]`. So the number of good slices ending just before `j` is the number of earlier prefix sums equal to `prefix[j] − k`.

Walk the list once, keeping the running sum and a dictionary `seen` from each prefix sum to how many times it has occurred. Start with `seen[0] = 1` for the empty prefix, so slices starting at index 0 are counted. At each value: add it to the running sum, add `seen[sum − k]` to the answer, then record the current sum.

Look up before recording, so a slice is never empty (this matters when `k = 0`).

## Complexity
O(n) time, O(n) extra space.

```python
from collections import defaultdict

def subarraySum(nums, k):
    seen = defaultdict(int)
    seen[0] = 1
    total = count = 0
    for x in nums:
        total += x
        count += seen[total - k]
        seen[total] += 1
    return count
```

```javascript
function subarraySum(nums, k) {
  const seen = new Map([[0, 1]]);
  let total = 0, count = 0;
  for (const x of nums) {
    total += x;
    count += seen.get(total - k) ?? 0;
    seen.set(total, (seen.get(total) ?? 0) + 1);
  }
  return count;
}
```

```tests
[
  { "in": [[1, 2, 1, 2], 3], "out": 3, "show": true },
  { "in": [[2, -1, 1, 2], 2], "out": 4, "show": true },
  { "in": [[5], 5], "out": 1 },
  { "in": [[5], 3], "out": 0 },
  { "in": [[0, 0, 0], 0], "out": 6 },
  { "in": [[1, -1, 1, -1], 0], "out": 4 },
  { "in": [[-3, -2, 5], 0], "out": 1 },
  { "in": [[3, 4, 7, 2, -3, 1, 4, 2], 7], "out": 4 }
]
```

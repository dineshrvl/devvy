---
num: 41
slug: first-missing-positive
title: First Missing Positive
difficulty: Hard
topics: Array, Hash Table
pattern: Cyclic sort / index marking
signature: firstMissingPositive(nums: int[]) -> int
---
Given an unsorted list of whole numbers `nums`, return the smallest positive whole number (1, 2, 3, …) that does **not** appear in it.

The challenge: O(n) time and O(1) extra space (you may rearrange `nums`).

## Constraints
- 1 ≤ length of `nums` ≤ 10⁵
- −2³¹ ≤ `nums[i]` ≤ 2³¹ − 1

## Hints
- With a set this is easy: try 1, 2, 3, … until one is missing. But that uses O(n) space.
- If the list has `n` values, the answer is somewhere in `1..n+1`. Values outside `1..n` do not matter.
- Try to put each value `v` in `1..n` at index `v − 1` by swapping. Then the first index `i` with `nums[i] != i + 1` gives the answer.

## Approach
Key observation: with `n` values, at most all of `1..n` can be present, so the answer is between `1` and `n + 1`. That means the list's own indexes can serve as the "seen" table.

**Cyclic sort**: for each index `i`, while `nums[i]` is a value `v` in `1..n` and the slot `v − 1` does not already hold `v`, swap `nums[i]` into slot `v − 1`. Each swap puts one value in its final place, so there are at most `n` swaps in total, even though there is a loop inside a loop.

Afterwards, scan for the first index `i` where `nums[i] != i + 1`; the answer is `i + 1`. If every slot is correct, the answer is `n + 1`.

The check "slot `v − 1` does not already hold `v`" is what stops an endless loop on duplicates. Negatives, zeros and large values are simply left where they are.

(An alternative marks presence by making `nums[v − 1]` negative, after first replacing non-positive values with `n + 1`.)

## Complexity
O(n) time, O(1) extra space.

```python
def firstMissingPositive(nums):
    n = len(nums)
    for i in range(n):
        while 1 <= nums[i] <= n and nums[nums[i] - 1] != nums[i]:
            j = nums[i] - 1
            nums[i], nums[j] = nums[j], nums[i]
    for i in range(n):
        if nums[i] != i + 1:
            return i + 1
    return n + 1
```

```javascript
function firstMissingPositive(nums) {
  const n = nums.length;
  for (let i = 0; i < n; i++) {
    while (nums[i] >= 1 && nums[i] <= n && nums[nums[i] - 1] !== nums[i]) {
      const j = nums[i] - 1;
      [nums[i], nums[j]] = [nums[j], nums[i]];
    }
  }
  for (let i = 0; i < n; i++) if (nums[i] !== i + 1) return i + 1;
  return n + 1;
}
```

```tests
[
  { "in": [[2, -7, 1, 5]], "out": 3, "show": true },
  { "in": [[1, 2, 3]], "out": 4, "show": true },
  { "in": [[8, 9, 10]], "out": 1, "show": true },
  { "in": [[1]], "out": 2 },
  { "in": [[-1]], "out": 1 },
  { "in": [[0, 0, 2, 2]], "out": 1 },
  { "in": [[1, 1, 2, 2, 4]], "out": 3 },
  { "in": [[4, 3, 2, 1, 6]], "out": 5 },
  { "in": [[2147483647, 1]], "out": 2 }
]
```

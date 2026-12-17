---
num: 128
slug: longest-consecutive-sequence
title: Longest Consecutive Sequence
difficulty: Medium
topics: Array, Hash Table, Union Find
pattern: Hash set
signature: longestConsecutive(nums: int[]) -> int
---
Given an unsorted list of whole numbers `nums`, return the length of the longest run of consecutive values (like 4, 5, 6, 7) that can be made from the numbers in the list. The values may appear anywhere in the list; duplicates count once.

Aim for O(n) time.

## Constraints
- 0 ≤ length of `nums` ≤ 10⁵
- −10⁹ ≤ `nums[i]` ≤ 10⁹

## Hints
- Sorting and scanning works, but it is O(n log n).
- Put all values in a set so you can ask "is x + 1 there?" in O(1).
- Only start counting from a value `x` when `x − 1` is **not** in the set; that value starts a run.

## Approach
Put every value in a **set**. Then for each value `x` in the set:

- If `x − 1` is in the set, skip it: `x` is in the middle of a run that will be counted from its start.
- Otherwise `x` starts a run. Count upwards (`x + 1`, `x + 2`, …) while the values are in the set, and update the best length.

Each value is visited once by the outer loop and at most once by an upward count (only from the start of its own run), so the total work is linear. Without the "only start at the beginning" check, you could count the same long run again from every one of its members, which is O(n²).

Edge cases: an empty list gives 0; duplicates are removed by the set; negative values work the same.

## Complexity
O(n) time, O(n) extra space.

```python
def longestConsecutive(nums):
    values = set(nums)
    best = 0
    for x in values:
        if x - 1 in values:
            continue
        y = x
        while y + 1 in values:
            y += 1
        best = max(best, y - x + 1)
    return best
```

```javascript
function longestConsecutive(nums) {
  const values = new Set(nums);
  let best = 0;
  for (const x of values) {
    if (values.has(x - 1)) continue;
    let y = x;
    while (values.has(y + 1)) y++;
    best = Math.max(best, y - x + 1);
  }
  return best;
}
```

```tests
[
  { "in": [[50, 4, 200, 1, 3, 2]], "out": 4, "show": true },
  { "in": [[0, 3, 7, 2, 5, 8, 4, 6, 0, 1]], "out": 9, "show": true },
  { "in": [[]], "out": 0 },
  { "in": [[7]], "out": 1 },
  { "in": [[1, 2, 2, 3]], "out": 3 },
  { "in": [[-2, -1, 0, 1, 10, 11]], "out": 4 },
  { "in": [[10, 30, 20]], "out": 1 },
  { "in": [[1000000000, -1000000000, 999999999]], "out": 2 }
]
```

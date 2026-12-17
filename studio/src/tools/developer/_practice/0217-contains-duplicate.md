---
num: 217
slug: contains-duplicate
title: Contains Duplicate
difficulty: Easy
topics: Array, Hash Table, Sorting
pattern: Hash map
signature: containsDuplicate(nums: int[]) -> bool
---
Given a list of whole numbers `nums`, return `true` if some value appears at least twice, and `false` if every value is different.

## Constraints
- 1 ≤ length of `nums` ≤ 10⁵
- −10⁹ ≤ `nums[i]` ≤ 10⁹

## Hints
- Comparing every pair is O(n²). Can you remember what you have already seen?
- A set answers "have I seen this before?" in O(1).
- Alternatively, after sorting, equal values sit next to each other.

## Approach
Walk through the list with a **set** of values seen so far. If the current value is already in the set, you have found a duplicate and can stop. Otherwise add it. If the loop ends, all values were distinct.

A one-line version compares the size of the set of all values with the length of the list, but the loop can stop early.

Sorting and checking neighbours also works, with O(1) extra space if you may sort in place, but takes O(n log n) time.

## Complexity
O(n) time, O(n) extra space for the set.

```python
def containsDuplicate(nums):
    seen = set()
    for x in nums:
        if x in seen:
            return True
        seen.add(x)
    return False
```

```javascript
function containsDuplicate(nums) {
  const seen = new Set();
  for (const x of nums) {
    if (seen.has(x)) return true;
    seen.add(x);
  }
  return false;
}
```

```tests
[
  { "in": [[4, 1, 7, 4]], "out": true, "show": true },
  { "in": [[5, 6, 7, 8]], "out": false, "show": true },
  { "in": [[9]], "out": false },
  { "in": [[0, 0]], "out": true },
  { "in": [[-3, 3, -3]], "out": true },
  { "in": [[1000000000, -1000000000]], "out": false },
  { "in": [[2, 2, 2, 2, 2]], "out": true }
]
```

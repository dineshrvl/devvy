---
num: 287
slug: find-the-duplicate-number
title: Find the Duplicate Number
difficulty: Medium
topics: Array, Two Pointers, Binary Search, Bit Manipulation
pattern: Fast and slow pointers
signature: findDuplicate(nums: int[]) -> int
---
The list `nums` has `n + 1` numbers, and every number is between `1` and `n` (inclusive). That forces at least one value to appear more than once; in fact exactly one value is repeated (possibly several times). Return that value.

The challenge: do it **without changing** `nums` and using only O(1) extra space.

## Constraints
- 1 ≤ `n` ≤ 10⁵, and `nums` has `n + 1` numbers
- 1 ≤ `nums[i]` ≤ `n`
- Exactly one value appears two or more times.

## Hints
- A set or sorting finds it easily, but uses extra space or modifies the list.
- Treat each index `i` as a node with an arrow to index `nums[i]`. Starting from index 0, what shape does the path make?
- Two indexes point at the duplicate value, so the path runs into a cycle, and the cycle starts at the duplicate. Floyd's tortoise and hare finds that start.

## Approach
Simple answers: keep a set of seen values (O(n) space), or sort and look for equal neighbours (modifies the list, O(n log n)). Comparing every pair is O(n²).

**Floyd's cycle detection.** Think of the list as a function `f(i) = nums[i]`. Start at index 0 and keep following `i → nums[i]`. No value is 0, so nothing points back to index 0, and all values are valid indexes, so the walk never ends. With finitely many indexes it must eventually loop. The node where the loop begins has two arrows coming into it, and two arrows into the same index means two positions hold the same value: the duplicate.

1. Move `slow` one step and `fast` two steps (`fast = nums[nums[fast]]`) until they meet inside the cycle.
2. Put one pointer back at the start (index 0) and move both one step at a time. They meet exactly at the cycle's entrance, which is the duplicate.

Step 2 works because the distance from the start to the entrance equals the distance from the meeting point onwards to the entrance (modulo the cycle length).

A binary search on the value range also works in O(1) space: count how many numbers are `≤ mid`; if that count is more than `mid`, the duplicate is `≤ mid`. That costs O(n log n).

## Complexity
O(n) time, O(1) extra space.

```python
def findDuplicate(nums):
    slow = fast = nums[0]
    while True:
        slow = nums[slow]
        fast = nums[nums[fast]]
        if slow == fast:
            break
    slow = nums[0]
    while slow != fast:
        slow = nums[slow]
        fast = nums[fast]
    return slow
```

```javascript
function findDuplicate(nums) {
  let slow = nums[0], fast = nums[0];
  do {
    slow = nums[slow];
    fast = nums[nums[fast]];
  } while (slow !== fast);
  slow = nums[0];
  while (slow !== fast) {
    slow = nums[slow];
    fast = nums[fast];
  }
  return slow;
}
```

```tests
[
  { "in": [[2, 4, 1, 3, 4]], "out": 4, "show": true },
  { "in": [[1, 1]], "out": 1, "show": true },
  { "in": [[2, 2, 2, 2]], "out": 2 },
  { "in": [[1, 4, 4, 2, 4]], "out": 4 },
  { "in": [[5, 2, 1, 3, 5, 4]], "out": 5 },
  { "in": [[1, 2, 3, 4, 5, 6, 7, 8, 9, 6]], "out": 6 },
  { "in": [[3, 1, 2, 1]], "out": 1 },
  { "in": [[2, 5, 9, 6, 9, 3, 8, 9, 7, 1]], "out": 9 }
]
```

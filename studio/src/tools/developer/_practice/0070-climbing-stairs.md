---
num: 70
slug: climbing-stairs
title: Climbing Stairs
difficulty: Easy
topics: Math, Dynamic Programming, Memoization
pattern: 1-D dynamic programming
signature: climbStairs(n: int) -> int
---
A staircase has `n` steps. Each move takes you up either **1** step or **2** steps. In how many different orders of moves can you get from the bottom to the top?

Two ways are different if their sequences of 1s and 2s differ, so `1+2` and `2+1` count separately.

## Constraints
- 1 ≤ `n` ≤ 45

## Hints
- Think about the very last move onto step `n`. Where could you have been standing just before it?
- The ways to reach step `n` are the ways to reach step `n − 1` plus the ways to reach step `n − 2`.
- That is the Fibonacci recurrence. You only ever need the previous two values.

## Approach
Let `ways(i)` be the number of move sequences that end exactly on step `i`.

The last move onto step `i` was either a 1-step (from `i − 1`) or a 2-step (from `i − 2`), and those two groups never overlap, so

`ways(i) = ways(i − 1) + ways(i − 2)`

with base cases `ways(0) = 1` (standing at the bottom is one way: do nothing) and `ways(1) = 1`.

The brute force tries every sequence recursively, calling `ways(i − 1)` and `ways(i − 2)` without remembering results. The same values get recomputed again and again, so it takes about O(1.6ⁿ) time. Storing results (memoization) or filling a table from the bottom up makes it O(n).

Since each value depends only on the two before it, keep just two variables `a` and `b` and slide them forward `n` times. That brings space down to O(1).

## Complexity
O(n) time, O(1) extra space.

```python
def climbStairs(n):
    a, b = 1, 1  # ways(0), ways(1)
    for _ in range(n - 1):
        a, b = b, a + b
    return b
```

```javascript
function climbStairs(n) {
  let a = 1, b = 1; // ways(0), ways(1)
  for (let i = 1; i < n; i++) [a, b] = [b, a + b];
  return b;
}
```

```tests
[
  { "in": [2], "out": 2, "show": true },
  { "in": [4], "out": 5, "show": true },
  { "in": [1], "out": 1 },
  { "in": [3], "out": 3 },
  { "in": [5], "out": 8 },
  { "in": [10], "out": 89 },
  { "in": [20], "out": 10946 },
  { "in": [45], "out": 1836311903 }
]
```

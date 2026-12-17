---
num: 279
slug: perfect-squares
title: Perfect Squares
difficulty: Medium
topics: Math, Dynamic Programming, Breadth-First Search
pattern: Knapsack
signature: numSquares(n: int) -> int
---
A perfect square is a number that is some whole number times itself: 1, 4, 9, 16, and so on.

Given a positive whole number `n`, return the **fewest** perfect squares that add up to `n`. You may use the same square more than once.

## Constraints
- 1 ≤ `n` ≤ 10⁴

## Hints
- This is Coin Change where the coins are 1, 4, 9, 16, … up to `n`.
- Let `fewest(k)` be the answer for `k`. If the last square used is `j²`, what is left?
- `fewest(k) = 1 + min(fewest(k − j²))` over all `j` with `j² ≤ k`.

## Approach
Treat the squares `1, 4, 9, …` (up to `n`) as coins you can reuse as often as you like. That makes it an unbounded knapsack.

Let `fewest(k)` be the fewest squares that sum to `k`. One of them is the last square `j²`, and the rest form an optimal sum for `k − j²`:

`fewest(k) = 1 + min(fewest(k − j²))` for `1 ≤ j² ≤ k`

Base case: `fewest(0) = 0`. Every `k ≥ 1` can be reached (at worst using all 1s), so there is no "impossible" case.

Plain recursion without remembering results tries the same `k` many times and is exponential. The table has `n + 1` entries, each trying about √n squares.

Faster options exist from number theory (every number is a sum of at most four squares, and Legendre's three-square theorem says exactly when four are needed), but the DP is the technique to learn here.

## Complexity
O(n · √n) time, O(n) space.

```python
def numSquares(n):
    squares = [j * j for j in range(1, int(n ** 0.5) + 1)]
    fewest = [0] + [n] * n
    for k in range(1, n + 1):
        for sq in squares:
            if sq > k:
                break
            if fewest[k - sq] + 1 < fewest[k]:
                fewest[k] = fewest[k - sq] + 1
    return fewest[n]
```

```javascript
function numSquares(n) {
  const fewest = new Array(n + 1).fill(n);
  fewest[0] = 0;
  for (let k = 1; k <= n; k++) {
    for (let j = 1; j * j <= k; j++) {
      const v = fewest[k - j * j] + 1;
      if (v < fewest[k]) fewest[k] = v;
    }
  }
  return fewest[n];
}
```

```tests
[
  { "in": [7], "out": 4, "show": true },
  { "in": [18], "out": 2, "show": true },
  { "in": [1], "out": 1 },
  { "in": [2], "out": 2 },
  { "in": [6], "out": 3 },
  { "in": [25], "out": 1 },
  { "in": [43], "out": 3 },
  { "in": [99], "out": 3 },
  { "in": [9999], "out": 4 }
]
```

---
num: 322
slug: coin-change
title: Coin Change
difficulty: Medium
topics: Array, Dynamic Programming, Breadth-First Search
pattern: Knapsack
signature: coinChange(coins: int[], amount: int) -> int
---
You have coins of the values listed in `coins`, and an unlimited supply of each. Return the **smallest number of coins** that add up to exactly `amount`. If no combination makes that amount, return `-1`.

An `amount` of 0 needs 0 coins.

## Constraints
- 1 ≤ length of `coins` ≤ 12
- 1 ≤ `coins[i]` ≤ 2³¹ − 1
- 0 ≤ `amount` ≤ 10⁴

## Hints
- Always taking the biggest coin that fits does not work: with coins 1, 5, 6, 9 and amount 11, greedy uses 9+1+1 but 5+6 is better.
- Let `fewest(a)` be the answer for amount `a`. If the last coin used is `c`, the rest is `fewest(a − c)`.
- Fill a table from 0 up to `amount`; use "infinity" for amounts that cannot be made.

## Approach
This is an unbounded knapsack: each coin can be used any number of times.

Let `fewest(a)` be the fewest coins that sum to `a`. Whatever the coins are, one of them is the last coin `c`, and the rest must be an optimal way to make `a − c`:

`fewest(a) = 1 + min(fewest(a − c))` over every coin `c ≤ a`

Base case: `fewest(0) = 0`. Amounts that cannot be made stay at infinity; at the end return `-1` if `fewest(amount)` is still infinity.

The brute force recursion tries every coin at every step, which is exponential in `amount`. The table has only `amount + 1` entries and each looks at every coin, so it is O(amount · number of coins). The table is already 1-D; it cannot shrink further because `fewest(a)` may look back as far as the largest coin.

Breadth-first search over amounts (each edge adds one coin) gives the same answer, since the first time you reach `amount` uses the fewest coins.

## Complexity
O(amount · k) time for k coins, O(amount) space.

```python
def coinChange(coins, amount):
    INF = amount + 1
    fewest = [0] + [INF] * amount
    for a in range(1, amount + 1):
        for c in coins:
            if c <= a and fewest[a - c] + 1 < fewest[a]:
                fewest[a] = fewest[a - c] + 1
    return fewest[amount] if fewest[amount] != INF else -1
```

```javascript
function coinChange(coins, amount) {
  const INF = amount + 1;
  const fewest = new Array(amount + 1).fill(INF);
  fewest[0] = 0;
  for (let a = 1; a <= amount; a++) {
    for (const c of coins) {
      if (c <= a && fewest[a - c] + 1 < fewest[a]) fewest[a] = fewest[a - c] + 1;
    }
  }
  return fewest[amount] === INF ? -1 : fewest[amount];
}
```

```tests
[
  { "in": [[1, 3, 4], 6], "out": 2, "show": true },
  { "in": [[2], 3], "out": -1, "show": true },
  { "in": [[1], 0], "out": 0 },
  { "in": [[5, 10], 3], "out": -1 },
  { "in": [[2, 5, 10, 1], 27], "out": 4 },
  { "in": [[3, 7], 100], "out": 16 },
  { "in": [[1, 5, 6, 9], 11], "out": 2 },
  { "in": [[7], 7], "out": 1 },
  { "in": [[2, 4], 7], "out": -1 }
]
```

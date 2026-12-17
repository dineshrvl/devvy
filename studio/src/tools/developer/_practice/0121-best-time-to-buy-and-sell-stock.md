---
num: 121
slug: best-time-to-buy-and-sell-stock
title: Best Time to Buy and Sell Stock
difficulty: Easy
topics: Array, Dynamic Programming
pattern: Greedy
signature: maxProfit(prices: int[]) -> int
---
`prices[i]` is the price of a share on day `i`. You may buy one share on one day and sell it on a **later** day. Return the largest profit you can make. If no trade makes money, return `0`.

## Constraints
- 1 ≤ length of `prices` ≤ 10⁵
- 0 ≤ `prices[i]` ≤ 10⁴

## Hints
- Trying every buy day with every later sell day is O(n²).
- If you sell on day `i`, the best buy day is the cheapest day before it.
- Keep the lowest price seen so far as you walk forward.

## Approach
Walk through the days once, keeping `lowest`, the cheapest price seen **so far**, and `best`, the best profit so far.

On each day, selling today would earn `price − lowest`; update `best` if that is bigger. Then update `lowest` if today is cheaper.

This works because the best sale on any given day always pairs with the cheapest earlier day, so you only need to remember one number about the past. Because the buy must come first, a price that drops all the way (for example `[5, 4, 3]`) gives 0.

## Complexity
O(n) time, O(1) extra space.

```python
def maxProfit(prices):
    lowest = float('inf')
    best = 0
    for p in prices:
        best = max(best, p - lowest)
        lowest = min(lowest, p)
    return best
```

```javascript
function maxProfit(prices) {
  let lowest = Infinity, best = 0;
  for (const p of prices) {
    best = Math.max(best, p - lowest);
    lowest = Math.min(lowest, p);
  }
  return best;
}
```

```tests
[
  { "in": [[8, 2, 6, 1, 4]], "out": 4, "show": true },
  { "in": [[9, 7, 5, 3]], "out": 0, "show": true },
  { "in": [[5]], "out": 0 },
  { "in": [[1, 2]], "out": 1 },
  { "in": [[3, 3, 3]], "out": 0 },
  { "in": [[2, 9, 1, 5]], "out": 7 },
  { "in": [[0, 10000]], "out": 10000 },
  { "in": [[4, 1, 2, 8, 0, 6]], "out": 7 }
]
```

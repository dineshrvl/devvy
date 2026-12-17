---
num: 46
slug: permutations
title: Permutations
difficulty: Medium
topics: Array, Backtracking
pattern: Backtracking
signature: permute(nums: int[]) -> int[][]
compare: unordered
---
You are given a list `nums` of distinct whole numbers. Return every possible ordering (**permutation**) of them. The permutations may be listed in any order, but each one is a specific order of all the numbers.

## Constraints
- 1 ≤ length of `nums` ≤ 6
- −10 ≤ `nums[i]` ≤ 10, all different

## Hints
- A permutation is built by choosing the first number, then the second from those left, and so on.
- Keep track of which numbers are already used in the current partial permutation.
- After exploring with a number placed, undo that choice (backtrack) so the next option starts from the same state.

## Approach
Backtracking over positions. Keep `path` (the permutation built so far) and a `used` flag per index.

- If `path` has all `n` numbers, add a **copy** of it to the answer.
- Otherwise, for every index `i` not yet used: mark it used, append `nums[i]`, recurse, then pop it and unmark it.

Each leaf of this search tree is one permutation, and every permutation is a unique path of choices, so there are exactly `n!` leaves and no duplicates (the values are distinct).

A common in-place variant swaps instead of using flags: at depth `k`, swap each `nums[i]` (for `i ≥ k`) into position `k`, recurse on `k + 1`, then swap back. Either way, remember to copy the current path when recording it — otherwise every stored answer is the same list that later gets emptied.

## Complexity
O(n · n!) time (n! permutations, each copied in O(n)); O(n) extra space besides the output.

```python
def permute(nums):
    out, path = [], []
    used = [False] * len(nums)
    def go():
        if len(path) == len(nums):
            out.append(path[:])
            return
        for i, x in enumerate(nums):
            if used[i]:
                continue
            used[i] = True
            path.append(x)
            go()
            path.pop()
            used[i] = False
    go()
    return out
```

```javascript
function permute(nums) {
  const out = [];
  const go = (k) => {
    if (k === nums.length) {
      out.push([...nums]);
      return;
    }
    for (let i = k; i < nums.length; i++) {
      [nums[k], nums[i]] = [nums[i], nums[k]];
      go(k + 1);
      [nums[k], nums[i]] = [nums[i], nums[k]];
    }
  };
  go(0);
  return out;
}
```

```tests
[
  { "in": [[1, 2, 3]], "out": [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]], "show": true },
  { "in": [[0, 1]], "out": [[0, 1], [1, 0]], "show": true },
  { "in": [[1]], "out": [[1]] },
  { "in": [[-1, 2]], "out": [[-1, 2], [2, -1]] },
  { "in": [[5, -3, 0]], "out": [[5, -3, 0], [5, 0, -3], [-3, 5, 0], [-3, 0, 5], [0, 5, -3], [0, -3, 5]] },
  { "in": [[1, 2, 3, 4]], "out": [[1, 2, 3, 4], [1, 2, 4, 3], [1, 3, 2, 4], [1, 3, 4, 2], [1, 4, 2, 3], [1, 4, 3, 2], [2, 1, 3, 4], [2, 1, 4, 3], [2, 3, 1, 4], [2, 3, 4, 1], [2, 4, 1, 3], [2, 4, 3, 1], [3, 1, 2, 4], [3, 1, 4, 2], [3, 2, 1, 4], [3, 2, 4, 1], [3, 4, 1, 2], [3, 4, 2, 1], [4, 1, 2, 3], [4, 1, 3, 2], [4, 2, 1, 3], [4, 2, 3, 1], [4, 3, 1, 2], [4, 3, 2, 1]] }
]
```

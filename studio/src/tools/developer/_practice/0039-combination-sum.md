---
num: 39
slug: combination-sum
title: Combination Sum
difficulty: Medium
topics: Array, Backtracking
pattern: Backtracking
signature: combinationSum(candidates: int[], target: int) -> int[][]
compare: unordered-deep
---
You are given a list `candidates` of distinct positive whole numbers and a positive `target`. Return every combination of candidates that adds up to `target`. The same candidate may be used **any number of times**. Two combinations are the same if they use each number the same number of times, so list each combination only once; the combinations, and the numbers inside each, may be in any order. If no combination works, return an empty list.

## Constraints
- 1 ≤ length of `candidates` ≤ 30
- 2 ≤ `candidates[i]` ≤ 40, all different (the tests also include `1`)
- 1 ≤ `target` ≤ 40

## Hints
- Choose numbers one at a time and subtract each from what is left of the target.
- To avoid producing `[2,3]` and `[3,2]` as separate answers, only ever choose candidates at or after the index you chose last.
- Passing the **same** index again (not the next one) is what lets a number be reused. Sort first so you can stop as soon as a candidate is larger than what remains.

## Approach
Backtracking with a start index. A helper `go(start, remain)` with a current `path`:

- If `remain == 0`, record a copy of `path`.
- Otherwise, for each `j` from `start` onward: if `candidates[j] > remain`, stop (with the list sorted, every later one is larger too). Else append it, call `go(j, remain − candidates[j])`, and pop.

Calling with `j` rather than `j + 1` allows the same number again; never going back below `start` means each combination is built in a single, non-decreasing order, so it appears exactly once. Because all candidates are positive, `remain` strictly shrinks and the search always ends.

The answer can be empty (for example `[2]` with target `1`): then nothing is ever recorded and the empty list is returned.

## Complexity
Exponential in the worst case — roughly O(n^(T/m)) where T is the target and m the smallest candidate — plus the cost of copying each answer. O(T/m) extra space for the recursion.

```python
def combinationSum(candidates, target):
    nums = sorted(candidates)
    out, path = [], []
    def go(start, remain):
        if remain == 0:
            out.append(path[:])
            return
        for j in range(start, len(nums)):
            if nums[j] > remain:
                break
            path.append(nums[j])
            go(j, remain - nums[j])
            path.pop()
    go(0, target)
    return out
```

```javascript
function combinationSum(candidates, target) {
  const nums = [...candidates].sort((a, b) => a - b);
  const out = [], path = [];
  const go = (start, remain) => {
    if (remain === 0) {
      out.push([...path]);
      return;
    }
    for (let j = start; j < nums.length && nums[j] <= remain; j++) {
      path.push(nums[j]);
      go(j, remain - nums[j]);
      path.pop();
    }
  };
  go(0, target);
  return out;
}
```

```tests
[
  { "in": [[2, 3, 6, 7], 7], "out": [[2, 2, 3], [7]], "show": true },
  { "in": [[2, 3, 5], 8], "out": [[2, 2, 2, 2], [2, 3, 3], [3, 5]], "show": true },
  { "in": [[2], 1], "out": [] },
  { "in": [[1], 2], "out": [[1, 1]] },
  { "in": [[3, 4, 5], 11], "out": [[3, 3, 5], [3, 4, 4]] },
  { "in": [[8, 7, 4, 3], 11], "out": [[3, 4, 4], [3, 8], [4, 7]] },
  { "in": [[7, 3, 2], 18], "out": [[2, 2, 2, 2, 2, 2, 2, 2, 2], [2, 2, 2, 2, 2, 2, 3, 3], [2, 2, 2, 2, 3, 7], [2, 2, 2, 3, 3, 3, 3], [2, 2, 7, 7], [2, 3, 3, 3, 7], [3, 3, 3, 3, 3, 3]] },
  { "in": [[5], 5], "out": [[5]] }
]
```

---
num: 437
slug: path-sum-iii
title: Path Sum III
difficulty: Medium
topics: Tree, Depth-First Search, Binary Tree
pattern: Prefix sum
signature: pathSum(root: TreeNode, targetSum: int) -> int
---
You are given the root of a binary tree and a number `targetSum`. Count the **downward paths** whose values add up to `targetSum`. A path may start at any node and end at any node below it (or at the same node), but it must always go from parent to child — it never goes back up.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[1,2,3]` is a root `1` with children `2` and `3`; with `targetSum = 3` it has two such paths, `1 → 2` and `3` on its own. An empty tree is `[]`.

## Constraints
- 0 ≤ number of nodes ≤ 1000
- −10⁹ ≤ `val` ≤ 10⁹
- −1000 ≤ `targetSum` ≤ 1000

## Hints
- Trying every start node and walking down from it works, but is O(n²) on a skewed tree.
- On the path from the root to the current node, a downward path ending here is a "suffix" of that path. Its sum is (running sum here) − (running sum at some ancestor).
- This is "subarray sum equals k" on the root-to-node path: count, in a dictionary, how often each running sum has appeared on the way down. Remove the current sum when you go back up.

## Approach
Walk the tree depth-first, carrying `run`, the sum of values from the root to the current node. Any downward path ending at the current node starts just below some ancestor (or at the root), and its sum is `run − prefix`, where `prefix` is the running sum at that ancestor. So the number of good paths ending here is the number of earlier prefixes equal to `run − targetSum`.

Keep a dictionary `seen` from running sum to how many times it occurs on the **current root-to-node path**. Start with `seen[0] = 1` (the empty prefix, so paths that start at the root count). At each node:

1. `run += node.val`; add `seen[run − targetSum]` to the answer.
2. `seen[run] += 1`, recurse into both children, then `seen[run] -= 1` — backtrack, because sums from this branch must not be visible in a sibling branch.

Negative values are why you cannot stop a path early when it exceeds the target. Sums can reach about 10¹² here, which Python handles exactly and JavaScript numbers hold exactly (below 2⁵³).

## Complexity
O(n) time, O(h) extra space for the dictionary and the recursion.

```python
from collections import defaultdict

def pathSum(root, targetSum):
    seen = defaultdict(int)
    seen[0] = 1
    def dfs(node, run):
        if node is None:
            return 0
        run += node.val
        count = seen[run - targetSum]
        seen[run] += 1
        count += dfs(node.left, run) + dfs(node.right, run)
        seen[run] -= 1
        return count
    return dfs(root, 0)
```

```javascript
function pathSum(root, targetSum) {
  const seen = new Map([[0, 1]]);
  const dfs = (node, run) => {
    if (!node) return 0;
    run += node.val;
    let count = seen.get(run - targetSum) ?? 0;
    seen.set(run, (seen.get(run) ?? 0) + 1);
    count += dfs(node.left, run) + dfs(node.right, run);
    seen.set(run, seen.get(run) - 1);
    return count;
  };
  return dfs(root, 0);
}
```

```tests
[
  { "in": [[1, 2, 3], 3], "out": 2, "show": true },
  { "in": [[2, 1, 3, -1, 4, null, -2], 3], "out": 3, "show": true },
  { "in": [[], 0], "out": 0 },
  { "in": [[1], 1], "out": 1 },
  { "in": [[1, -1, 0], 0], "out": 2 },
  { "in": [[0, 0, 0], 0], "out": 5 },
  { "in": [[1, -2, -3, 1, 3, -2, null, -1], -1], "out": 4 },
  { "in": [[1000000000, 1000000000, null, 294967296, null, 1000000000, null, 1000000000, null, 1000000000], 0], "out": 0 },
  { "in": [[5, 4, 8, 11, null, 13, 4, 7, 2, null, null, 5, 1], 22], "out": 3 }
]
```

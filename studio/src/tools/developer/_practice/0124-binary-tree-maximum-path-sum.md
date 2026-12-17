---
num: 124
slug: binary-tree-maximum-path-sum
title: Binary Tree Maximum Path Sum
difficulty: Hard
topics: Dynamic Programming, Tree, Depth-First Search, Binary Tree
pattern: Tree DFS
signature: maxPathSum(root: TreeNode) -> int
---
You are given the root of a non-empty binary tree. A **path** is a sequence of nodes where each neighbouring pair is joined by an edge, and no node is used twice; it has at least one node and need not pass through the root. Return the largest possible sum of the values on a path.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[1,-2,3]` is a root `1` with children `-2` and `3`; its best path is `1 → 3`, with sum 4.

## Constraints
- 1 ≤ number of nodes ≤ 3 · 10⁴
- −1000 ≤ `val` ≤ 1000

## Hints
- Every path has one highest node where it bends. If the bend is at `x`, the path is: best downward chain into `x.left`, then `x`, then best downward chain into `x.right`.
- A chain that adds up to something negative only hurts — leave it out (count it as 0).
- In one post-order walk, return to the parent the best **one-sided** chain starting at each node, and update a global best with the **two-sided** value.

## Approach
Define `gain(node)` = the largest sum of a downward chain that starts at `node` and goes down one side (or stops at `node`). Then:

`gain(node) = node.val + max(0, gain(node.left), gain(node.right))`

using `max(0, …)` so that a negative child chain is simply not taken.

The best path that bends at `node` uses **both** sides: `node.val + max(0, gain(left)) + max(0, gain(right))`. Compute it at every node and keep the maximum in `best`.

The helper returns the one-sided `gain` because a parent can only continue a path through one of its child's sides — a path that used both would have to visit the child twice. Start `best` at minus infinity (not 0), since if every value is negative the answer is the single largest value.

## Complexity
O(n) time, O(h) extra space for the recursion.

```python
def maxPathSum(root):
    best = float("-inf")
    def gain(node):
        nonlocal best
        if node is None:
            return 0
        left = max(gain(node.left), 0)
        right = max(gain(node.right), 0)
        best = max(best, node.val + left + right)
        return node.val + max(left, right)
    gain(root)
    return best
```

```javascript
function maxPathSum(root) {
  let best = -Infinity;
  const gain = (node) => {
    if (!node) return 0;
    const left = Math.max(gain(node.left), 0);
    const right = Math.max(gain(node.right), 0);
    best = Math.max(best, node.val + left + right);
    return node.val + Math.max(left, right);
  };
  gain(root);
  return best;
}
```

```tests
[
  { "in": [[1, 2, 3]], "out": 6, "show": true },
  { "in": [[-5, 4, 10, null, null, 6, 3]], "out": 19, "show": true },
  { "in": [[-3]], "out": -3 },
  { "in": [[2, -1]], "out": 2 },
  { "in": [[-2, -1]], "out": -1 },
  { "in": [[1, -2, 3]], "out": 4 },
  { "in": [[5, 4, 8, 11, null, 13, 4, 7, 2, null, null, null, 1]], "out": 48 },
  { "in": [[-1, 5, null, 4, null, null, 2, -4]], "out": 11 }
]
```

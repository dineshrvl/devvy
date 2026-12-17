---
num: 543
slug: diameter-of-binary-tree
title: Diameter of Binary Tree
difficulty: Easy
topics: Tree, Depth-First Search, Binary Tree
pattern: Tree DFS
signature: diameterOfBinaryTree(root: TreeNode) -> int
---
You are given the root of a binary tree. Return its **diameter**: the number of edges on the longest path between any two nodes. The path may or may not go through the root.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[1,2,3,4,5]` is a root `1` with children `2` and `3`, where `2` has children `4` and `5`. Its longest path, `4 → 2 → 1 → 3`, has 3 edges.

## Constraints
- 1 ≤ number of nodes ≤ 10⁴
- −100 ≤ `val` ≤ 100

## Hints
- Every path has one highest node, where it turns from going up to going down.
- If a path turns at node `x`, its longest version is (deepest reach into `x`'s left) + (deepest reach into `x`'s right).
- One post-order walk can return each subtree's depth while also updating a best-so-far answer.

## Approach
Picture any path: it climbs up to some node `x` and then goes down the other side. The longest path that turns at `x` has length `depth(x.left) + depth(x.right)`, where `depth` counts nodes on the deepest downward path (0 for empty) — that is the same as counting edges from `x`.

So do one DFS. A helper returns the depth of each subtree (`1 + max(left, right)`), and at every node it also updates `best = max(best, left + right)`. After the walk `best` is the diameter.

The common mistake is returning `left + right` from the helper — the parent can only extend **one** side of a path, so the helper must return the longer side, while the two-sided value goes only into `best`. Also note the answer need not pass through the root: a deep left subtree with a short right side can hide the longest path below the root.

## Complexity
O(n) time, O(h) extra space for the recursion.

```python
def diameterOfBinaryTree(root):
    best = 0
    def depth(node):
        nonlocal best
        if node is None:
            return 0
        left, right = depth(node.left), depth(node.right)
        best = max(best, left + right)
        return 1 + max(left, right)
    depth(root)
    return best
```

```javascript
function diameterOfBinaryTree(root) {
  let best = 0;
  const depth = (node) => {
    if (!node) return 0;
    const left = depth(node.left), right = depth(node.right);
    best = Math.max(best, left + right);
    return 1 + Math.max(left, right);
  };
  depth(root);
  return best;
}
```

```tests
[
  { "in": [[1, 2, 3, 4, 5]], "out": 3, "show": true },
  { "in": [[1, 2]], "out": 1, "show": true },
  { "in": [[1]], "out": 0 },
  { "in": [[1, 2, null, 3, 4, 5, null, null, 6, 7, null, null, 8]], "out": 6, "show": true },
  { "in": [[1, 2, 3, 4, 5, null, null, 6, null, null, 7]], "out": 4 },
  { "in": [[1, null, 2, null, 3, null, 4]], "out": 3 },
  { "in": [[-1, -2, -3, -4, -5, -6, -7]], "out": 4 }
]
```

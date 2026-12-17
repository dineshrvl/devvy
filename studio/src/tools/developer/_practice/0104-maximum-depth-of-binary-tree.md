---
num: 104
slug: maximum-depth-of-binary-tree
title: Maximum Depth of Binary Tree
difficulty: Easy
topics: Tree, Depth-First Search, Breadth-First Search, Binary Tree
pattern: Tree DFS
signature: maxDepth(root: TreeNode) -> int
---
You are given the root of a binary tree. Return its **maximum depth**: the number of nodes on the longest path from the root down to a leaf. An empty tree has depth 0; a single node has depth 1.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[3,9,20,null,null,15,7]` is a root `3` with children `9` and `20`, where `20` has children `15` and `7`. An empty tree is `[]`.

## Constraints
- 0 ≤ number of nodes ≤ 10⁴
- −100 ≤ `val` ≤ 100

## Hints
- If you knew the depths of the two subtrees, what would the depth of the whole tree be?
- Depth of a tree = 1 + the larger of its two subtree depths; an empty tree is 0.
- Alternatively, walk level by level with a queue and count the levels.

## Approach
**Recursive (DFS).** `maxDepth(empty) = 0`, and for any node `maxDepth(node) = 1 + max(maxDepth(node.left), maxDepth(node.right))`. Each node is visited once, and the answer is built from the bottom up.

**Level by level (BFS).** Put the root in a queue. Repeatedly take every node currently in the queue (one whole level), add their children, and add 1 to a counter. When the queue is empty the counter is the depth.

The BFS version avoids deep recursion on a long, skewed tree; the DFS version is shorter. Both look at each node once.

## Complexity
O(n) time. O(h) extra space for DFS (h = height), O(w) for BFS (w = widest level).

```python
def maxDepth(root):
    if root is None:
        return 0
    return 1 + max(maxDepth(root.left), maxDepth(root.right))
```

```javascript
function maxDepth(root) {
  if (!root) return 0;
  return 1 + Math.max(maxDepth(root.left), maxDepth(root.right));
}
```

```tests
[
  { "in": [[3, 9, 20, null, null, 15, 7]], "out": 3, "show": true },
  { "in": [[1, null, 2]], "out": 2, "show": true },
  { "in": [[]], "out": 0 },
  { "in": [[1]], "out": 1 },
  { "in": [[1, 2, null, 3, null, 4, null, 5]], "out": 5 },
  { "in": [[1, 2, 3, 4, 5, 6, 7]], "out": 3 },
  { "in": [[0, -1, null, null, -2, -3]], "out": 4 }
]
```

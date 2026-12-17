---
num: 100
slug: same-tree
title: Same Tree
difficulty: Easy
topics: Tree, Depth-First Search, Breadth-First Search, Binary Tree
pattern: Tree DFS
signature: isSameTree(p: TreeNode, q: TreeNode) -> bool
---
You are given the roots of two binary trees, `p` and `q`. Return `true` if they are identical: the same shape, with equal values in matching positions. Otherwise return `false`.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[1,2,3]` is a root `1` with children `2` and `3`, and `[1,null,2]` is a root `1` with only a right child `2`. An empty tree is `[]`.

## Constraints
- 0 ≤ number of nodes in each tree ≤ 100
- −10⁴ ≤ `val` ≤ 10⁴

## Hints
- Compare the two roots first. What are the cases where you can answer straight away?
- If both are empty they match; if only one is empty, or the values differ, they do not.
- Otherwise the trees match exactly when the left subtrees match and the right subtrees match.

## Approach
Walk both trees together, one pair of nodes at a time.

- Both nodes empty: this part matches.
- One empty and the other not: different shape, so `false`.
- Values differ: `false`.
- Otherwise recurse on `(p.left, q.left)` and `(p.right, q.right)`; both must match.

Checking for emptiness before reading `val` is the key detail — it handles empty trees and missing children in one place. The `and` stops early at the first difference. An iterative version pushes pairs of nodes onto a stack or queue and applies the same checks to each pair.

## Complexity
O(n) time, where n is the size of the smaller tree; O(h) extra space for the recursion.

```python
def isSameTree(p, q):
    if p is None and q is None:
        return True
    if p is None or q is None or p.val != q.val:
        return False
    return isSameTree(p.left, q.left) and isSameTree(p.right, q.right)
```

```javascript
function isSameTree(p, q) {
  if (!p && !q) return true;
  if (!p || !q || p.val !== q.val) return false;
  return isSameTree(p.left, q.left) && isSameTree(p.right, q.right);
}
```

```tests
[
  { "in": [[1, 2, 3], [1, 2, 3]], "out": true, "show": true },
  { "in": [[1, 2], [1, null, 2]], "out": false, "show": true },
  { "in": [[1, 2, 1], [1, 1, 2]], "out": false },
  { "in": [[], []], "out": true },
  { "in": [[0], []], "out": false },
  { "in": [[5, 4, 8, 11, null, 13, 4], [5, 4, 8, 11, null, 13, 4]], "out": true },
  { "in": [[1, 2, 3], [1, 2, 4]], "out": false },
  { "in": [[-1, null, -2], [-1, null, -2]], "out": true }
]
```

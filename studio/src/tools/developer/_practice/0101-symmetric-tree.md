---
num: 101
slug: symmetric-tree
title: Symmetric Tree
difficulty: Easy
topics: Tree, Depth-First Search, Breadth-First Search, Binary Tree
pattern: Tree DFS
signature: isSymmetric(root: TreeNode) -> bool
---
You are given the root of a binary tree. Return `true` if the tree is a mirror image of itself around its centre line (its left half, flipped, is exactly its right half), otherwise `false`.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[1,2,2,null,3,null,3]` is a root `1` with two children `2`, each of which has only a right child `3`. An empty tree is `[]`.

## Constraints
- 0 ≤ number of nodes ≤ 1000
- −100 ≤ `val` ≤ 100

## Hints
- Symmetry is a question about two subtrees at once: the root's left and the root's right.
- Two subtrees are mirrors when their roots have equal values and each one's outside child mirrors the other's outside child.
- Compare `a.left` with `b.right` and `a.right` with `b.left`.

## Approach
Write a helper `mirror(a, b)` that says whether subtree `a` is the mirror of subtree `b`:

- both empty → `true`; exactly one empty → `false`;
- values differ → `false`;
- otherwise `mirror(a.left, b.right) and mirror(a.right, b.left)` — the outer pair and the inner pair.

The tree is symmetric when `mirror(root.left, root.right)` holds (an empty tree is symmetric).

This is the "same tree" check with the children crossed over. Iteratively, put the pair `(root.left, root.right)` in a queue and, for each pair you take out, apply the same checks and add the outer and inner pairs.

## Complexity
O(n) time, O(h) extra space for the recursion (h = tree height).

```python
def isSymmetric(root):
    def mirror(a, b):
        if a is None and b is None:
            return True
        if a is None or b is None or a.val != b.val:
            return False
        return mirror(a.left, b.right) and mirror(a.right, b.left)
    return root is None or mirror(root.left, root.right)
```

```javascript
function isSymmetric(root) {
  const mirror = (a, b) => {
    if (!a && !b) return true;
    if (!a || !b || a.val !== b.val) return false;
    return mirror(a.left, b.right) && mirror(a.right, b.left);
  };
  return !root || mirror(root.left, root.right);
}
```

```tests
[
  { "in": [[1, 2, 2, 3, 4, 4, 3]], "out": true, "show": true },
  { "in": [[1, 2, 2, null, 3, null, 3]], "out": false, "show": true },
  { "in": [[1]], "out": true },
  { "in": [[]], "out": true },
  { "in": [[1, 2, 3]], "out": false },
  { "in": [[1, 2, 2, 2, null, 2]], "out": false },
  { "in": [[-4, -1, -1, 0, 5, 5, 0]], "out": true },
  { "in": [[1, 2, 2, null, 3, 3]], "out": true }
]
```

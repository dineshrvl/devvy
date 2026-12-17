---
num: 572
slug: subtree-of-another-tree
title: Subtree of Another Tree
difficulty: Easy
topics: Tree, Depth-First Search, String Matching, Binary Tree, Hash Function
pattern: Tree DFS
signature: isSubtree(root: TreeNode, subRoot: TreeNode) -> bool
---
You are given the roots of two binary trees, `root` and `subRoot`. Return `true` if `root` contains a node whose whole subtree — that node and **all** of its descendants — is identical to `subRoot` in shape and values. A tree counts as a subtree of itself.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[3,4,5,1,2]` is a root `3` with children `4` and `5`, where `4` has children `1` and `2`.

## Constraints
- 1 ≤ nodes in `root` ≤ 2000
- 1 ≤ nodes in `subRoot` ≤ 1000
- −10⁴ ≤ `val` ≤ 10⁴

## Hints
- First write a helper that tells whether two trees are exactly the same.
- Then try every node of `root` as a possible starting point.
- "All descendants" matters: if the matching node has extra children below where `subRoot` ends, it is not a match.

## Approach
Split the problem in two:

1. `same(a, b)`: both empty → `true`; one empty or values differ → `false`; otherwise the left pair and the right pair must both be the same.
2. `isSubtree(root, subRoot)`: if `root` is empty there is nothing to match, so `false`. If `same(root, subRoot)`, `true`. Otherwise look in `root.left` or `root.right`.

Because `same` demands that both trees end at exactly the same places, a node in `root` with extra children below the matching part is correctly rejected.

This is O(m·n) in the worst case, which is fine for these sizes. For very large trees you can serialise both trees (with markers for empty children and separators around values, so `12` is never confused with `2`) and search for one string in the other with KMP, or compare subtree hashes, for O(m + n).

## Complexity
O(m · n) time in the worst case (m, n = node counts), O(h) extra space for the recursion.

```python
def isSubtree(root, subRoot):
    def same(a, b):
        if a is None and b is None:
            return True
        if a is None or b is None or a.val != b.val:
            return False
        return same(a.left, b.left) and same(a.right, b.right)
    if root is None:
        return False
    return same(root, subRoot) or isSubtree(root.left, subRoot) or isSubtree(root.right, subRoot)
```

```javascript
function isSubtree(root, subRoot) {
  const same = (a, b) => {
    if (!a && !b) return true;
    if (!a || !b || a.val !== b.val) return false;
    return same(a.left, b.left) && same(a.right, b.right);
  };
  if (!root) return false;
  return same(root, subRoot) || isSubtree(root.left, subRoot) || isSubtree(root.right, subRoot);
}
```

```tests
[
  { "in": [[3, 4, 5, 1, 2], [4, 1, 2]], "out": true, "show": true },
  { "in": [[3, 4, 5, 1, 2, null, null, null, null, 0], [4, 1, 2]], "out": false, "show": true },
  { "in": [[1, 1], [1]], "out": true },
  { "in": [[1], [2]], "out": false },
  { "in": [[1, 2, 3], [1, 2]], "out": false },
  { "in": [[1, 2, 3, null, null, 4, 5], [3, 4, 5]], "out": true },
  { "in": [[12], [2]], "out": false },
  { "in": [[-1, -2, -3], [-1, -2, -3]], "out": true }
]
```

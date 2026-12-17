---
num: 98
slug: validate-binary-search-tree
title: Validate Binary Search Tree
difficulty: Medium
topics: Tree, Depth-First Search, Binary Search Tree, Binary Tree
pattern: BST property
signature: isValidBST(root: TreeNode) -> bool
---
You are given the root of a binary tree. Return `true` if it is a valid **binary search tree**:

- every value in a node's left subtree is strictly smaller than the node's value;
- every value in its right subtree is strictly larger;
- and both subtrees are themselves valid binary search trees.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[2,1,3]` is a root `2` with a left child `1` and a right child `3`.

## Constraints
- 1 ≤ number of nodes ≤ 10⁴
- −2³¹ ≤ `val` ≤ 2³¹ − 1

## Hints
- Comparing each node only with its two children is not enough. Why?
- Every node has a range of allowed values set by **all** its ancestors, not just its parent.
- Pass a (low, high) range down: going left tightens the upper bound, going right tightens the lower bound. Or: an inorder walk of a BST must be strictly increasing.

## Approach
The trap: in `[5,4,6,null,null,3,7]` every parent–child pair looks fine, yet `3` sits in the right subtree of `5` and is smaller than it.

**Ranges.** Each node must lie strictly inside an open interval `(low, high)` given by its ancestors. Start the root with `(−∞, +∞)`. When you go to the left child, the current value becomes the new `high`; when you go right, it becomes the new `low`. If any node falls outside its interval, return `false`. Using real infinities (not the int limits) avoids problems with values equal to −2³¹ or 2³¹ − 1.

**Inorder.** An inorder walk (left, node, right) of a valid BST visits values in strictly increasing order. Walk it — iteratively with a stack, or recursively — keeping the previous value, and fail as soon as a value is not larger than the one before. "Strictly" matters: duplicates make the tree invalid.

## Complexity
O(n) time, O(h) extra space.

```python
def isValidBST(root):
    def ok(node, low, high):
        if node is None:
            return True
        if not (low < node.val < high):
            return False
        return ok(node.left, low, node.val) and ok(node.right, node.val, high)
    return ok(root, float("-inf"), float("inf"))
```

```javascript
function isValidBST(root) {
  const stack = [];
  let cur = root, prev = -Infinity;
  while (cur || stack.length) {
    while (cur) {
      stack.push(cur);
      cur = cur.left;
    }
    cur = stack.pop();
    if (cur.val <= prev) return false;
    prev = cur.val;
    cur = cur.right;
  }
  return true;
}
```

```tests
[
  { "in": [[2, 1, 3]], "out": true, "show": true },
  { "in": [[5, 4, 6, null, null, 3, 7]], "out": false, "show": true },
  { "in": [[5, 1, 4, null, null, 3, 6]], "out": false },
  { "in": [[1]], "out": true },
  { "in": [[2, 2, 2]], "out": false },
  { "in": [[-2147483648]], "out": true },
  { "in": [[2147483647, 2147483647]], "out": false },
  { "in": [[10, 5, 15, null, null, 12, 20]], "out": true },
  { "in": [[-2147483648, null, 2147483647]], "out": true }
]
```

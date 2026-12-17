---
num: 110
slug: balanced-binary-tree
title: Balanced Binary Tree
difficulty: Easy
topics: Tree, Depth-First Search, Binary Tree
pattern: Tree DFS
signature: isBalanced(root: TreeNode) -> bool
---
You are given the root of a binary tree. Return `true` if it is **height-balanced**: at every node, the heights of the left and right subtrees differ by at most 1. An empty tree is balanced.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[1,2,null,3]` is a root `1` whose left child `2` has a left child `3` (and nothing on the right). An empty tree is `[]`.

## Constraints
- 0 ≤ number of nodes ≤ 5000
- −10⁴ ≤ `val` ≤ 10⁴

## Hints
- Checking only the root is not enough — every node must be balanced.
- Computing the height separately at each node repeats work (O(n²) on a skewed tree). Can one walk give you both the height and the verdict?
- Have the helper return the height, or a special value such as −1 meaning "already unbalanced below here".

## Approach
Do a single bottom-up pass. A helper `height(node)` returns:

- `0` for an empty node;
- `−1` if anything inside this subtree is unbalanced;
- otherwise `1 + max(leftHeight, rightHeight)`.

At each node, compute the left height; if it is `−1`, pass `−1` straight up. Do the same for the right. If the two heights differ by more than 1, return `−1`. The tree is balanced exactly when `height(root) != −1`.

The naive approach — a separate height function called at every node — is correct but recomputes heights again and again. Returning heights upward and using a sentinel for "unbalanced" means each node is looked at once.

## Complexity
O(n) time, O(h) extra space for the recursion.

```python
def isBalanced(root):
    def height(node):
        if node is None:
            return 0
        left = height(node.left)
        if left < 0:
            return -1
        right = height(node.right)
        if right < 0 or abs(left - right) > 1:
            return -1
        return 1 + max(left, right)
    return height(root) >= 0
```

```javascript
function isBalanced(root) {
  const height = (node) => {
    if (!node) return 0;
    const left = height(node.left);
    if (left < 0) return -1;
    const right = height(node.right);
    if (right < 0 || Math.abs(left - right) > 1) return -1;
    return 1 + Math.max(left, right);
  };
  return height(root) >= 0;
}
```

```tests
[
  { "in": [[3, 9, 20, null, null, 15, 7]], "out": true, "show": true },
  { "in": [[1, 2, 2, 3, 3, null, null, 4, 4]], "out": false, "show": true },
  { "in": [[]], "out": true },
  { "in": [[1]], "out": true },
  { "in": [[1, 2, null, 3]], "out": false },
  { "in": [[1, 2, 3, 4, null, null, 5]], "out": true },
  { "in": [[1, 2, 2, 3, null, null, 3, 4, null, null, 4]], "out": false, "show": true },
  { "in": [[-1, -2, -3, -4, -5, -6]], "out": true }
]
```

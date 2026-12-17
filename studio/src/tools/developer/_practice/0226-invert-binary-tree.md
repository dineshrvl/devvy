---
num: 226
slug: invert-binary-tree
title: Invert Binary Tree
difficulty: Easy
topics: Tree, Depth-First Search, Breadth-First Search, Binary Tree
pattern: Tree DFS
signature: invertTree(root: TreeNode) -> TreeNode
---
You are given the root of a binary tree. Turn it into its mirror image — at every node, swap the left and right children — and return the root.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[1,2]` is a root `1` with a left child `2`, and its mirror is `[1,null,2]`. An empty tree is `[]`.

## Constraints
- 0 ≤ number of nodes ≤ 100
- −100 ≤ `val` ≤ 100

## Hints
- Swapping only the root's two children is not enough: the subtrees themselves must be mirrored too.
- Do it for every node: swap its children, then do the same inside each child.
- The order does not matter — swap then recurse, or recurse then swap. A queue (BFS) works as well.

## Approach
Visit every node and swap its `left` and `right` pointers. Recursively:

1. If the node is empty, return it.
2. Swap `node.left` and `node.right`.
3. Invert both children (they are now in their new places), and return the node.

Because every node's children are swapped, every subtree ends up mirrored, and so does the whole tree. The same work can be done iteratively: put the root in a queue, and for each node taken out swap its children and add the non-empty ones.

## Complexity
O(n) time, O(h) extra space for the recursion (or O(w) for a queue).

```python
def invertTree(root):
    if root is None:
        return None
    root.left, root.right = invertTree(root.right), invertTree(root.left)
    return root
```

```javascript
function invertTree(root) {
  if (!root) return null;
  [root.left, root.right] = [invertTree(root.right), invertTree(root.left)];
  return root;
}
```

```tests
[
  { "in": [[4, 2, 7, 1, 3, 6, 9]], "out": [4, 7, 2, 9, 6, 3, 1], "show": true },
  { "in": [[1, 2]], "out": [1, null, 2], "show": true },
  { "in": [[]], "out": [] },
  { "in": [[1]], "out": [1] },
  { "in": [[2, 1, 3]], "out": [2, 3, 1] },
  { "in": [[1, 2, 3, 4, null, null, 5]], "out": [1, 3, 2, 5, null, null, 4] },
  { "in": [[-1, -2, -3]], "out": [-1, -3, -2] }
]
```

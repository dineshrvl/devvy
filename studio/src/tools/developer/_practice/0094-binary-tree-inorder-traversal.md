---
num: 94
slug: binary-tree-inorder-traversal
title: Binary Tree Inorder Traversal
difficulty: Easy
topics: Stack, Tree, Depth-First Search, Binary Tree
pattern: Tree DFS
signature: inorderTraversal(root: TreeNode) -> int[]
---
You are given the root of a binary tree. Return the values of its nodes in **inorder**: for every node, first everything in its left subtree, then the node itself, then everything in its right subtree.

Each node has a value `val` and two children, `left` and `right` (`None` / `null` when missing). In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[1,null,2,3]` is a root `1` with no left child, a right child `2`, and `3` as the left child of `2`. An empty tree is `[]`.

## Constraints
- 0 ≤ number of nodes ≤ 100
- −100 ≤ `val` ≤ 100

## Hints
- The definition is recursive: inorder of a tree = inorder of the left subtree, the root, inorder of the right subtree.
- To do it without recursion, use your own stack to remember the nodes whose left side you are still exploring.
- Iteratively: keep going left and pushing nodes; when you cannot go left any more, pop a node, record it, then move to its right child.

## Approach
**Recursive.** A helper visits a node: if it is empty, return; otherwise visit `left`, append `val`, visit `right`. This follows the definition directly.

**Iterative.** The recursion's call stack can be replaced by an explicit stack. Start with `cur = root`:

1. While `cur` exists, push it and step to `cur.left` — these nodes are waiting for their left side to finish.
2. Pop the top node: its whole left subtree is done, so record its value.
3. Set `cur` to its right child and repeat until both `cur` is empty and the stack is empty.

The iterative form matters for very deep (skewed) trees, where recursion can run out of stack. Either way, every node is pushed and popped once.

## Complexity
O(n) time, O(h) extra space where h is the tree height (O(n) for a skewed tree).

```python
def inorderTraversal(root):
    out, stack, cur = [], [], root
    while cur or stack:
        while cur:
            stack.append(cur)
            cur = cur.left
        cur = stack.pop()
        out.append(cur.val)
        cur = cur.right
    return out
```

```javascript
function inorderTraversal(root) {
  const out = [], stack = [];
  let cur = root;
  while (cur || stack.length) {
    while (cur) {
      stack.push(cur);
      cur = cur.left;
    }
    cur = stack.pop();
    out.push(cur.val);
    cur = cur.right;
  }
  return out;
}
```

```tests
[
  { "in": [[1, null, 2, 3]], "out": [1, 3, 2], "show": true },
  { "in": [[4, 2, 6, 1, 3, 5, 7]], "out": [1, 2, 3, 4, 5, 6, 7], "show": true },
  { "in": [[]], "out": [] },
  { "in": [[1]], "out": [1] },
  { "in": [[5, 4, null, 3, null, 2]], "out": [2, 3, 4, 5] },
  { "in": [[1, 2, 3, 4, 5, null, 8, null, null, 6, 7, 9]], "out": [4, 2, 6, 5, 7, 1, 3, 9, 8], "show": true },
  { "in": [[-3, -5, 0]], "out": [-5, -3, 0] }
]
```

---
num: 114
slug: flatten-binary-tree-to-linked-list
title: Flatten Binary Tree to Linked List
difficulty: Medium
topics: Linked List, Stack, Tree, Depth-First Search, Binary Tree
pattern: Tree DFS
signature: flatten(root: TreeNode) -> void
inplace: 0
---
You are given the root of a binary tree. Rearrange it **in place** into a chain that goes only to the right: every node's `left` becomes empty, and following `right` pointers from the root visits the nodes in **preorder** (node, then its left subtree, then its right subtree). Return nothing; the tests look at the tree after your function runs.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing. So `[1,2,3]` (root `1` with children `2` and `3`) must become `[1,null,2,null,3]` — `1`, whose right child is `2`, whose right child is `3`. An empty tree is `[]`.

## Constraints
- 0 ≤ number of nodes ≤ 2000
- −100 ≤ `val` ≤ 100

## Hints
- In the result, a node's left subtree must come straight after the node, and its old right subtree after that.
- For a node with a left child: the last node of the left subtree in preorder is its rightmost node. That is where the old right subtree should be attached.
- Walk down the chain: at each node with a left child, find that rightmost node, hang the right subtree on it, move the left subtree to the right, clear `left`, then step right.

## Approach
**O(1) extra space (Morris-style).** Walk `cur` from the root down the `right` pointers. At each `cur` that has a left child:

1. Find `pre`, the rightmost node of `cur.left` (go right from `cur.left` until there is no right child). In preorder, `pre` is the last node of the left subtree.
2. Set `pre.right = cur.right` — the old right subtree now follows the left subtree.
3. Set `cur.right = cur.left` and `cur.left = None`.

Then move `cur = cur.right`. Each splice keeps the preorder sequence intact, and every node is passed over a constant number of times overall.

**Recursive.** Visit nodes in reverse preorder (right, left, node), keeping `prev` = the node handled just before. At each node set `node.right = prev`, `node.left = None`, `prev = node`. Since you build the chain from its tail, nothing is overwritten before it is used. This uses O(h) stack.

Remember to clear every `left` pointer, and to return nothing — the tree itself is the answer.

## Complexity
O(n) time, O(1) extra space (the recursive version uses O(h)).

```python
def flatten(root):
    cur = root
    while cur:
        if cur.left:
            pre = cur.left
            while pre.right:
                pre = pre.right
            pre.right = cur.right
            cur.right = cur.left
            cur.left = None
        cur = cur.right
```

```javascript
function flatten(root) {
  let prev = null;
  const visit = (node) => {
    if (!node) return;
    visit(node.right);
    visit(node.left);
    node.right = prev;
    node.left = null;
    prev = node;
  };
  visit(root);
}
```

```tests
[
  { "in": [[1, 2, 5, 3, 4, null, 6]], "out": [1, null, 2, null, 3, null, 4, null, 5, null, 6], "show": true },
  { "in": [[1, 2, 3]], "out": [1, null, 2, null, 3], "show": true },
  { "in": [[]], "out": [] },
  { "in": [[0]], "out": [0] },
  { "in": [[1, null, 2, 3]], "out": [1, null, 2, null, 3] },
  { "in": [[-1, -2, null, -3]], "out": [-1, null, -2, null, -3] },
  { "in": [[4, 2, 6, 1, 3, 5, 7]], "out": [4, null, 2, null, 1, null, 3, null, 6, null, 5, null, 7] }
]
```

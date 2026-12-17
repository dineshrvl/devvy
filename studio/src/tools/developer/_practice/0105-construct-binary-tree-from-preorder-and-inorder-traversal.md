---
num: 105
slug: construct-binary-tree-from-preorder-and-inorder-traversal
title: Construct Binary Tree from Preorder and Inorder Traversal
difficulty: Medium
topics: Array, Hash Table, Divide and Conquer, Tree, Binary Tree
pattern: Divide and conquer
signature: buildTree(preorder: int[], inorder: int[]) -> TreeNode
---
You are given two lists describing the same binary tree, whose values are all different:

- `preorder`: the values in preorder (node, then left subtree, then right subtree);
- `inorder`: the values in inorder (left subtree, then node, then right subtree).

Rebuild the tree and return its root.

Each node has a value `val` and two children, `left` and `right`. In the tests the returned tree is written level by level, left to right, with `null` where a child is missing: `[1,null,2]` is a root `1` with only a right child `2`.

## Constraints
- 1 ≤ length of `preorder` = length of `inorder` ≤ 3000
- −3000 ≤ `val` ≤ 3000, all values different
- Both lists describe the same tree.

## Hints
- The first value of `preorder` is always the root.
- Find the root in `inorder`: everything to its left is the left subtree, everything to its right is the right subtree.
- The size of the left part tells you how many of the next preorder values belong to the left subtree. Use a dictionary from value to inorder index so finding the root is O(1).

## Approach
Preorder starts with the root; inorder has the root somewhere in the middle with the left subtree's values before it and the right subtree's after it. So:

1. Take the next value from `preorder` — that is the root of the current subtree.
2. Look up its position `m` in `inorder` (via a precomputed dictionary).
3. The inorder range left of `m` is the left subtree; right of `m` is the right subtree.
4. Build the left subtree first, then the right, recursively.

A neat trick: keep a single index into `preorder` that advances each time a node is made. Because preorder lists the whole left subtree before the right subtree, building left first consumes exactly the right values in the right order. Recursion only needs the inorder bounds `(lo, hi)`; an empty range means no node.

Avoid slicing lists in each call and searching `inorder` with `index()` — both make it O(n²) on skewed trees.

## Complexity
O(n) time, O(n) extra space for the dictionary and the recursion.

```python
def buildTree(preorder, inorder):
    where = {v: i for i, v in enumerate(inorder)}
    nxt = 0
    def build(lo, hi):
        nonlocal nxt
        if lo > hi:
            return None
        val = preorder[nxt]
        nxt += 1
        node = TreeNode(val)
        m = where[val]
        node.left = build(lo, m - 1)
        node.right = build(m + 1, hi)
        return node
    return build(0, len(inorder) - 1)
```

```javascript
function buildTree(preorder, inorder) {
  const where = new Map(inorder.map((v, i) => [v, i]));
  let next = 0;
  const build = (lo, hi) => {
    if (lo > hi) return null;
    const val = preorder[next++];
    const node = new TreeNode(val);
    const m = where.get(val);
    node.left = build(lo, m - 1);
    node.right = build(m + 1, hi);
    return node;
  };
  return build(0, inorder.length - 1);
}
```

```tests
[
  { "in": [[3, 9, 20, 15, 7], [9, 3, 15, 20, 7]], "out": [3, 9, 20, null, null, 15, 7], "show": true },
  { "in": [[1, 2], [1, 2]], "out": [1, null, 2], "show": true },
  { "in": [[-1], [-1]], "out": [-1] },
  { "in": [[1, 2], [2, 1]], "out": [1, 2] },
  { "in": [[1, 2, 4, 5, 3, 6, 7], [4, 2, 5, 1, 6, 3, 7]], "out": [1, 2, 3, 4, 5, 6, 7] },
  { "in": [[1, 2, 3, 4], [4, 3, 2, 1]], "out": [1, 2, null, 3, null, 4] },
  { "in": [[3, 1, 2, 4], [1, 2, 3, 4]], "out": [3, 1, 4, null, 2] }
]
```

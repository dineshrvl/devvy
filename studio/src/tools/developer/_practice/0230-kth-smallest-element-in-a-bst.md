---
num: 230
slug: kth-smallest-element-in-a-bst
title: Kth Smallest Element in a BST
difficulty: Medium
topics: Tree, Depth-First Search, Binary Search Tree, Binary Tree
pattern: BST property
signature: kthSmallest(root: TreeNode, k: int) -> int
---
You are given the root of a binary search tree (every left subtree holds smaller values and every right subtree larger ones) and a number `k`. Return the `k`-th smallest value in the tree, counting from 1.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[3,1,4,null,2]` is a root `3` with children `1` and `4`, where `1` has a right child `2`.

## Constraints
- 1 ≤ `k` ≤ number of nodes ≤ 10⁴
- 0 ≤ `val` ≤ 10⁴

## Hints
- In which traversal order does a BST give its values sorted?
- An inorder walk visits the values from smallest to largest.
- You do not need the whole list — count as you go and stop at the `k`-th node.

## Approach
An inorder walk (left subtree, node, right subtree) of a BST visits values in increasing order, so the `k`-th node it visits holds the answer.

Use the iterative inorder walk with a stack: go left as far as possible pushing nodes, pop one (the next smallest value), count it, and if the count reaches `k` return its value; otherwise move to its right child and repeat. Stopping early means you only touch about `h + k` nodes instead of the whole tree.

Follow-up worth knowing: if the tree changes often and you ask many such questions, store in each node the size of its left subtree. Then you can steer straight down — go left if `k ≤ leftSize`, return the node if `k == leftSize + 1`, otherwise go right with `k − leftSize − 1` — in O(h) per question.

## Complexity
O(h + k) time, O(h) extra space for the stack.

```python
def kthSmallest(root, k):
    stack, cur = [], root
    while True:
        while cur:
            stack.append(cur)
            cur = cur.left
        cur = stack.pop()
        k -= 1
        if k == 0:
            return cur.val
        cur = cur.right
```

```javascript
function kthSmallest(root, k) {
  const stack = [];
  let cur = root;
  while (true) {
    while (cur) {
      stack.push(cur);
      cur = cur.left;
    }
    cur = stack.pop();
    if (--k === 0) return cur.val;
    cur = cur.right;
  }
}
```

```tests
[
  { "in": [[3, 1, 4, null, 2], 1], "out": 1, "show": true },
  { "in": [[5, 3, 6, 2, 4, null, null, 1], 3], "out": 3, "show": true },
  { "in": [[1], 1], "out": 1 },
  { "in": [[5, 3, 6, 2, 4, null, null, 1], 6], "out": 6 },
  { "in": [[2, 1, 3], 2], "out": 2 },
  { "in": [[4, 2, 6, 1, 3, 5, 7], 5], "out": 5 },
  { "in": [[1, null, 2, null, 3, null, 4], 4], "out": 4 }
]
```

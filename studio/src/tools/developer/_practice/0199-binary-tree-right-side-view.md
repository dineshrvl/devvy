---
num: 199
slug: binary-tree-right-side-view
title: Binary Tree Right Side View
difficulty: Medium
topics: Tree, Depth-First Search, Breadth-First Search, Binary Tree
pattern: Tree BFS
signature: rightSideView(root: TreeNode) -> int[]
---
You are given the root of a binary tree. Imagine standing to its right and looking at it: on each level you see only the rightmost node. Return the values you see, from the top level down.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[1,2,3,4]` is a root `1` with children `2` and `3`, where `2` has a left child `4`. From the right you see `1`, `3`, then `4` — a left-side node is visible when nothing on its level is further right. An empty tree is `[]`.

## Constraints
- 0 ≤ number of nodes ≤ 100
- −100 ≤ `val` ≤ 100

## Hints
- "Only the rightmost child" is wrong: a deeper left subtree can stick out below a short right subtree.
- You need one value per level — the last node on that level.
- With a level-by-level BFS, record the last node of each round. With DFS, visit right before left and record the first node you meet at each new depth.

## Approach
**BFS.** Do a level order traversal; for each level (the `k` nodes in the queue at the start of a round), the last node taken out is the one visible from the right. Append its value.

**DFS.** Walk the tree visiting the **right** child before the left, passing the depth along. The first node reached at any depth is that level's rightmost node, so append it when `depth == len(answer)`. Nodes reached later at the same depth are hidden behind it.

Both handle the tricky case where the left subtree is deeper than the right: on those lower levels the left subtree's nodes are the rightmost ones.

## Complexity
O(n) time. O(w) extra space for BFS, or O(h) for DFS.

```python
def rightSideView(root):
    out = []
    def dfs(node, depth):
        if node is None:
            return
        if depth == len(out):
            out.append(node.val)
        dfs(node.right, depth + 1)
        dfs(node.left, depth + 1)
    dfs(root, 0)
    return out
```

```javascript
function rightSideView(root) {
  const out = [];
  if (!root) return out;
  let level = [root];
  while (level.length) {
    out.push(level[level.length - 1].val);
    const next = [];
    for (const n of level) {
      if (n.left) next.push(n.left);
      if (n.right) next.push(n.right);
    }
    level = next;
  }
  return out;
}
```

```tests
[
  { "in": [[1, 2, 3, null, 5, null, 4]], "out": [1, 3, 4], "show": true },
  { "in": [[1, 2, 3, 4]], "out": [1, 3, 4], "show": true },
  { "in": [[1, null, 3]], "out": [1, 3] },
  { "in": [[]], "out": [] },
  { "in": [[1, 2]], "out": [1, 2] },
  { "in": [[1, 2, 3, null, 5, 6, null, 7]], "out": [1, 3, 6, 7] },
  { "in": [[-5]], "out": [-5] }
]
```

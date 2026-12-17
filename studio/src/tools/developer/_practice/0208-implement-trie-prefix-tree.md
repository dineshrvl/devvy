---
num: 208
slug: implement-trie-prefix-tree
title: Implement Trie (Prefix Tree)
difficulty: Medium
topics: Hash Table, String, Design, Trie
pattern: Trie
signature: Trie()
design: Trie
---
Build a class `Trie` (a prefix tree) that stores words and answers questions about them:

- `Trie()` creates an empty trie.
- `insert(word)` adds `word`.
- `search(word)` returns `true` if `word` itself was inserted, otherwise `false`.
- `startsWith(prefix)` returns `true` if any inserted word begins with `prefix` (a whole word counts as its own prefix), otherwise `false`.

In the tests, `ops` lists the calls in order and `in` their arguments; the expected output has `null` for calls that return nothing.

## Constraints
- 1 ≤ length of `word`, `prefix` ≤ 2000
- Words contain lowercase English letters only.
- Up to 3 · 10⁴ calls in total.

## Hints
- Words that share a beginning can share storage: one path from the root per word, with common prefixes merged.
- Each node maps a letter to a child node.
- Reaching the end of a path is not enough for `search` — mark the nodes where a whole word ends.

## Approach
Each trie node holds a dictionary `children` (letter → node) and a flag `end` meaning "a word stops here".

- `insert(word)`: start at the root; for each letter, step into that child, creating it if missing. At the last node set `end = true`.
- A helper `walk(s)` follows the letters of `s` from the root and returns the node reached, or nothing if some letter is missing.
- `search(word)`: `walk(word)` exists **and** has `end` set. Inserting `"card"` alone does not make `"car"` a word.
- `startsWith(prefix)`: `walk(prefix)` exists. Any node on a path lies on the way to at least one inserted word.

Every operation costs time proportional to the length of its string, whatever the number of stored words. A fixed array of 26 children per node is a common alternative to a dictionary — faster lookup, more memory.

## Complexity
O(L) time per call (L = length of the string); O(total letters inserted) space.

```python
class Trie:
    def __init__(self):
        self.root = {}

    def insert(self, word):
        node = self.root
        for ch in word:
            node = node.setdefault(ch, {})
        node["$"] = True

    def _walk(self, s):
        node = self.root
        for ch in s:
            node = node.get(ch)
            if node is None:
                return None
        return node

    def search(self, word):
        node = self._walk(word)
        return node is not None and "$" in node

    def startsWith(self, prefix):
        return self._walk(prefix) is not None
```

```javascript
class Trie {
  constructor() {
    this.root = { children: new Map(), end: false };
  }
  insert(word) {
    let node = this.root;
    for (const ch of word) {
      if (!node.children.has(ch)) node.children.set(ch, { children: new Map(), end: false });
      node = node.children.get(ch);
    }
    node.end = true;
  }
  walk(s) {
    let node = this.root;
    for (const ch of s) {
      node = node.children.get(ch);
      if (!node) return null;
    }
    return node;
  }
  search(word) {
    const node = this.walk(word);
    return node !== null && node.end;
  }
  startsWith(prefix) {
    return this.walk(prefix) !== null;
  }
}
```

```tests
[
  { "ops": ["Trie", "insert", "search", "search", "startsWith", "insert", "search"], "in": [[], ["cat"], ["cat"], ["ca"], ["ca"], ["ca"], ["ca"]], "out": [null, null, true, false, true, null, true], "show": true },
  { "ops": ["Trie", "search", "startsWith", "insert", "startsWith", "startsWith", "search"], "in": [[], ["a"], ["a"], ["a"], ["a"], ["b"], ["a"]], "out": [null, false, false, null, true, false, true] },
  { "ops": ["Trie", "insert", "insert", "search", "search", "startsWith", "startsWith", "search"], "in": [[], ["car"], ["card"], ["card"], ["cards"], ["card"], ["cart"], ["ca"]], "out": [null, null, null, true, false, true, false, false] },
  { "ops": ["Trie", "insert", "insert", "search", "search", "startsWith", "startsWith"], "in": [[], ["dog"], ["dove"], ["do"], ["dove"], ["dov"], ["dox"]], "out": [null, null, null, false, true, true, false] }
]
```

---
num: 146
slug: lru-cache
title: LRU Cache
difficulty: Medium
topics: Hash Table, Linked List, Design
pattern: Design
signature: LRUCache(capacity: int)
design: LRUCache
---
Build a class `LRUCache` that holds at most `capacity` key–value pairs and throws out the **least recently used** one when it is full.

- `LRUCache(capacity)` creates an empty cache.
- `get(key)` returns the value for `key`, or `-1` if it is not there. Reading a key counts as using it.
- `put(key, value)` stores or updates the value. Writing counts as using it. If this adds a new key and the cache is now over capacity, remove the key that was used longest ago.

Both `get` and `put` should take O(1) time on average.

In the tests, `ops` lists the calls in order and `in` their arguments; the expected output has `null` for calls that return nothing.

## Constraints
- 1 ≤ `capacity` ≤ 3000
- Up to 2 × 10⁵ calls.

## Hints
- A dictionary gives O(1) lookup, but it does not tell you which key is oldest.
- You need an order you can update in O(1): moving a key to "most recent" and removing the oldest.
- A doubly linked list (or an ordered dictionary) keeps that order; the dictionary points at its nodes.

## Approach
Keep a dictionary from key to value **plus** a record of use order.

In Python, `collections.OrderedDict` is exactly that: `move_to_end(key)` marks a key as newest, and `popitem(last=False)` removes the oldest. In JavaScript, a `Map` remembers insertion order, so deleting a key and setting it again moves it to the end, and `map.keys().next().value` is the oldest key.

Without those helpers, build it yourself: a doubly linked list with dummy head and tail nodes, plus a dictionary from key to node. `get` unlinks the node and re-inserts it at the front; `put` does the same, and when over capacity removes the node before the tail.

## Complexity
O(1) average time per call, O(capacity) space.

```python
from collections import OrderedDict

class LRUCache:
    def __init__(self, capacity):
        self.cap = capacity
        self.data = OrderedDict()

    def get(self, key):
        if key not in self.data:
            return -1
        self.data.move_to_end(key)
        return self.data[key]

    def put(self, key, value):
        self.data[key] = value
        self.data.move_to_end(key)
        if len(self.data) > self.cap:
            self.data.popitem(last=False)
```

```javascript
class LRUCache {
  constructor(capacity) {
    this.cap = capacity;
    this.data = new Map();
  }
  get(key) {
    if (!this.data.has(key)) return -1;
    const v = this.data.get(key);
    this.data.delete(key);
    this.data.set(key, v);
    return v;
  }
  put(key, value) {
    this.data.delete(key);
    this.data.set(key, value);
    if (this.data.size > this.cap) this.data.delete(this.data.keys().next().value);
  }
}
```

```tests
[
  { "ops": ["LRUCache", "put", "put", "get", "put", "get", "put", "get", "get", "get"], "in": [[2], [1, 1], [2, 2], [1], [3, 3], [2], [4, 4], [1], [3], [4]], "out": [null, null, null, 1, null, -1, null, -1, 3, 4], "show": true },
  { "ops": ["LRUCache", "put", "get", "put", "get", "get"], "in": [[1], [2, 1], [2], [3, 2], [2], [3]], "out": [null, null, 1, null, -1, 2] },
  { "ops": ["LRUCache", "put", "put", "put", "get", "get"], "in": [[2], [1, 1], [1, 10], [2, 2], [1], [2]], "out": [null, null, null, null, 10, 2] }
]
```

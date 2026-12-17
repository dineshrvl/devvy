---
num: 49
slug: group-anagrams
title: Group Anagrams
difficulty: Medium
topics: Array, Hash Table, String, Sorting
pattern: Hash map
signature: groupAnagrams(strs: str[]) -> str[][]
compare: unordered-deep
---
Given a list of strings `strs`, put together the strings that are anagrams of each other (same letters, same counts, any order). Return the groups. The groups, and the strings inside each group, may be in any order.

## Constraints
- 1 ≤ length of `strs` ≤ 10⁴
- 0 ≤ length of each string ≤ 100
- Strings contain lowercase English letters only.

## Hints
- Comparing every pair of strings is O(n²) comparisons.
- Anagrams look different, but is there some form that is identical for all of them?
- Use that form as a dictionary key: the sorted letters, or a tuple of 26 letter counts.

## Approach
Give each string a **key** that is the same for all its anagrams and different for everything else, then group by that key in a dictionary.

- **Sorted letters**: `"tea"`, `"eat"` and `"ate"` all sort to `"aet"`. Costs O(k log k) per string of length k.
- **Letter counts**: a tuple of 26 counts (or a string made from them) costs O(k) per string. Better for long strings.

The dictionary maps each key to the list of strings with that key; its values are the answer.

Edge cases: the empty string is its own group (its key is empty), and repeated identical strings stay in the same group.

## Complexity
O(n · k log k) time with sorted keys (O(n · k) with counts), O(n · k) space, for n strings of length up to k.

```python
from collections import defaultdict

def groupAnagrams(strs):
    groups = defaultdict(list)
    for s in strs:
        groups[''.join(sorted(s))].append(s)
    return list(groups.values())
```

```javascript
function groupAnagrams(strs) {
  const groups = new Map();
  for (const s of strs) {
    const key = [...s].sort().join('');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  return [...groups.values()];
}
```

```tests
[
  { "in": [["tea", "pan", "eat", "nap", "ate", "bat"]], "out": [["tea", "eat", "ate"], ["pan", "nap"], ["bat"]], "show": true },
  { "in": [[""]], "out": [[""]], "show": true },
  { "in": [["z"]], "out": [["z"]] },
  { "in": [["ab", "ba", "ab"]], "out": [["ab", "ba", "ab"]] },
  { "in": [["abc", "def", "ghi"]], "out": [["abc"], ["def"], ["ghi"]] },
  { "in": [["", "a", "", "a"]], "out": [["", ""], ["a", "a"]] },
  { "in": [["listen", "silent", "enlist", "google", "gogole"]], "out": [["listen", "silent", "enlist"], ["google", "gogole"]] }
]
```

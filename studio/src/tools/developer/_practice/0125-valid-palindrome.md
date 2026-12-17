---
num: 125
slug: valid-palindrome
title: Valid Palindrome
difficulty: Easy
topics: Two Pointers, String
pattern: Two pointers
signature: isPalindrome(s: str) -> bool
---
You are given a string `s` that may contain letters, digits, spaces and punctuation. Ignore everything that is not a letter or a digit, and treat upper and lower case as the same. Return `true` if what remains reads the same forwards and backwards.

A string with no letters or digits at all counts as a palindrome.

## Constraints
- 1 ≤ length of `s` ≤ 2 × 10⁵
- `s` contains printable ASCII characters.

## Hints
- The simplest version: build a cleaned, lower-cased copy and compare it with its reverse. That costs O(n) extra space.
- Can you compare without building a copy? Look at the two ends at once.
- Move a left pointer and a right pointer inward, skipping characters that are not letters or digits.

## Approach
Use **two pointers**, `i` at the start and `j` at the end.

- Move `i` right while it points at something that is not a letter or digit; move `j` left the same way.
- Compare the two characters in lower case. If they differ, it is not a palindrome.
- Otherwise step both inward and repeat until they meet.

The cleaned-copy approach (`t == t[::-1]`) is also O(n) time and perfectly fine in an interview, but the two-pointer version shows you can do it in O(1) extra space and stop at the first mismatch.

Edge cases: a string of only punctuation or spaces is a palindrome (the pointers meet without comparing anything); digits count, so `"0P"` is not a palindrome.

## Complexity
O(n) time, O(1) extra space.

```python
def isPalindrome(s):
    i, j = 0, len(s) - 1
    while i < j:
        if not s[i].isalnum():
            i += 1
        elif not s[j].isalnum():
            j -= 1
        else:
            if s[i].lower() != s[j].lower():
                return False
            i += 1
            j -= 1
    return True
```

```javascript
function isPalindrome(s) {
  const ok = (c) => /[a-z0-9]/i.test(c);
  let i = 0, j = s.length - 1;
  while (i < j) {
    if (!ok(s[i])) i++;
    else if (!ok(s[j])) j--;
    else {
      if (s[i].toLowerCase() !== s[j].toLowerCase()) return false;
      i++;
      j--;
    }
  }
  return true;
}
```

```tests
[
  { "in": ["Was it a car or a cat I saw?"], "out": true, "show": true },
  { "in": ["hello, world"], "out": false, "show": true },
  { "in": [" .,! "], "out": true, "show": true },
  { "in": ["a"], "out": true },
  { "in": ["0P"], "out": false },
  { "in": ["No 'x' in Nixon"], "out": true },
  { "in": ["12321"], "out": true },
  { "in": ["ab"], "out": false }
]
```

/** Join kinds for CSV Join's options; the join itself stays in _join.ts and loads on first use. */
export type JoinKind = 'inner' | 'left' | 'right' | 'full' | 'left-anti' | 'right-anti';
export const JOIN_KINDS: { value: JoinKind; label: string }[] = [
  { value: 'left', label: 'Left: every row of A, with B’s columns where the key matches (VLOOKUP)' },
  { value: 'inner', label: 'Inner: only rows whose key is in both files' },
  { value: 'full', label: 'Full: every row of both files' },
  { value: 'right', label: 'Right: every row of B, with A’s columns where the key matches' },
  { value: 'left-anti', label: 'Only in A: rows of A whose key is not in B' },
  { value: 'right-anti', label: 'Only in B: rows of B whose key is not in A' },
];

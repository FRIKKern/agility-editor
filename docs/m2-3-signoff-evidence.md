# M2.3 owner sign-off

On 2026-12-15, @FRIKKern approved the functional behaviour of [C01, C02 and C03](CAPTURES.md)
on `a8691a556bf6e8c9498411c55d6fab7b2a2b2ccf`, the head of PR #611 before the squash merge.

**The current visual UI design has no approval.** Visual redesign proceeds separately.

## Reviewed captures

- **C01** — Shift-click selected the heading and paragraph together without changing the draft or Undo history.
- **C02** — Pointer and keyboard moves kept the pair together. One Undo restored both blocks (UNDO-1).
- **C03** — At 390 px in light and dark modes, inline heading editing rejected a blank heading.
  One Undo restored the previous text after typing and committing the replacement (UNDO-1).

## Evidence

The reviewed `tests.log` records a real Chrome run in TAP version 13. All 4 tests passed in 13.76 s,
with 0 failures and 0 skips.

| Test | Duration |
| --- | ---: |
| C01 + C02, pointer | 7387 ms |
| C01 + C02, keyboard | 2030 ms |
| C03, light | 2299 ms |
| C03, dark | 1867 ms |

SHA-256 verification covered 22 PNGs, `commit.txt`, `tests.log`, `checks.md` and `review.md`.

PR #611 was later squash-merged to `main` as `f3a7f33c0e17e55cd54007072282416692ece5be`.
The approval applies only to the reviewed branch head.

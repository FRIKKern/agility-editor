# M2.3 owner captures

Run `node --test scripts/m2-captures.mjs` with Chrome installed. The PR and main matrices run the same command.
Each test opens a fresh standalone page on the dev server. A missing browser fails the run.

For review, point `AGILITY_EVIDENCE_DIR` at a new directory outside the checkout. Keep the PNGs and test log
together with the output of `git rev-parse HEAD` from a clean tree. File names end in the width and colour scheme.
Only use evidence from a complete passing run. Keep generated results out of Git.

The repository owner reviews each sequence below and replaces its whole signer line with
`Signed: @FRIKKern | YYYY-MM-DD | commit SHA | evidence`. Use the review date, the full 40-digit commit SHA
and an HTTPS link to the evidence or a relative path within the proof bundle, such as `proof/C02/index.md`.

Run `node scripts/m2-signoff.mjs` for readiness, or pass `-` to check a ledger on stdin. It exits nonzero
until each capture has one complete owner entry. It checks recorded metadata. Reviewers verify authorship,
the named commit and the evidence. The browser job cannot grant approval. Leave M2.3 open until owner review.

## C01: Multi-select

At 1280 px click the heading, then Shift-click the paragraph. Check both blocks in `C01-selected` in light
and dark. The editor selection and the blocks with `aria-selected="true"` must agree. The draft and Undo
history stay unchanged.

Signed: @FRIKKern | 2026-12-15 | a8691a556bf6e8c9498411c55d6fab7b2a2b2ccf | docs/m2-3-signoff-evidence.md

## C02: Group move

Start both runs with C01. In light mode drag the heading two columns right. In dark mode lift with Space,
press Right twice and drop with Enter. Compare the `C02-pointer` and `C02-keyboard` sequences from preview
through commit, Undo and Redo. The pair moves together, keeping its size and spacing. The figure and action
stay put. One Undo restores both blocks and exhausts Undo. One Redo restores the move and exhausts Redo.
The test compares the canvas boxes, editor section and saved draft, including the untouched compact frame.

Signed: @FRIKKern | 2026-12-15 | a8691a556bf6e8c9498411c55d6fab7b2a2b2ccf | docs/m2-3-signoff-evidence.md

## C03: Typing undo

At 390 px in light and dark, click the heading and press Enter. Replace its text with a space and press Enter.
The inline editor flags the blank heading. Select all and type “New home”. Compare `C03-before`, `C03-blank`
and `C03-typing`. The draft still has its original words. Press Enter and compare `C03-commit`, `C03-undo`
and `C03-redo`. Enter opens the first paragraph below with the caret at its start. One Undo restores the
exact previous text and returns focus to the heading. One Redo restores the entire edit and focuses the
paragraph.

Signed: @FRIKKern | 2026-12-15 | a8691a556bf6e8c9498411c55d6fab7b2a2b2ccf | docs/m2-3-signoff-evidence.md

# Journeys

A journey is a short run a person or an agent makes through the editor, written so that both can follow it. Steps
address chrome the way seam 5, point 3 says: role, plus the part's `ui-*` name, plus its accessible name, plus a state
attribute UI SDK sets on the slot (`data-checked`, `data-disabled`, `data-pressed` and the rest). No step names a CSS
class, a DOM path or a pixel position. Canvas blocks are addressed by their accessible role and name, and by the
`aria-selected` and `aria-grabbed` states the canvas sets on them.

Every journey names its source: `FE:<id>` for a Fluid Editor journey in `fe/index.json` (adapted here, nothing of its
text or recordings copied) or `agility` for this repository's own. A journey counts once a non-builder has run it by
hand on a named commit and signed it; until then its signer line reads unsigned.

After a manual run, replace the journey's entire signer line using this format on one line.

`Signed: builder | signer | YYYY-MM-DD | commit SHA | evidence`

Use distinct account handles for the builder and signer, the full 40-digit commit SHA and an evidence link or
path. Run `node scripts/journey-signoff.mjs` to check M2.4. It exits with an error until J01–J04 and A01 each have
one complete sign-off. The check compares the recorded handles. Reviewers still verify the evidence.

All five journeys start with the M1 page, a draft `page` document open in the `wide` reference frame. Its one section,
`s1`, has `wide` and `compact` frames. Canvas blocks include their type in the accessible name. The hero
group is named "Heading: Hero" and its heading reads "Welcome". The figure group is named "Image: Figure".

---

## J01: select and move the hero by pointer

Source: FE:J01

Preconditions: the M1 page is open in the `wide` frame; nothing is selected; the `ui-button` "Undo" in the
`ui-toolbar` "Edit" has `data-disabled` on its button slot (nothing to undo yet).

Steps:

1. Press the pointer on the block with role `group` and name "Heading: Hero", and release without moving. It gets
   `aria-selected="true"`; no other block is selected.
2. Press on the hero again and drag it one column track to the right, then release.
3. Read the `ui-button` "Undo" in the `ui-toolbar` "Edit": its button slot no longer has `data-disabled`.

Expected end state: the hero's place in the `wide` frame has moved one column right (its `area` column lines are
each one higher, its rows unchanged); it is still selected; the `compact` frame is untouched; the move is one undo
step (UNDO-1).

Signed: FRIKKern | astra-verifier | 2026-12-15 | b121097b18eef16740238f93f942a27eb1e46603 | docs/journeys-m2-4-evidence.md

---

## J02: select and move the hero by keyboard

Source: FE:J02

Preconditions: as J01, and focus is on the canvas.

Steps:

1. Press Tab until the block with role `group` and name "Heading: Hero" has focus, and it gets `aria-selected="true"`.
2. Press Space. The hero is lifted: it gets `aria-grabbed="true"`.
3. Press ArrowRight once. The hero's ghost moves one column track right; nothing is written yet.
4. Press Space. The hero is dropped: `aria-grabbed` is gone and `aria-selected="true"` stays.
5. Read the `ui-button` "Undo" in the `ui-toolbar` "Edit": its button slot no longer has `data-disabled`.

Expected end state: the same after state as J01 from the same before state (KEY-1, the keyboard twin), recorded as
one undo step. Pressing Escape instead of step 4 drops nothing and leaves the hero where it started.

Signed: FRIKKern | astra-verifier | 2026-12-15 | b121097b18eef16740238f93f942a27eb1e46603 | docs/journeys-m2-4-evidence.md

---

## J03: resize a figure and undo it as one step

Source: FE:J03

Preconditions: the M1 page is open in the `wide` frame; nothing to undo yet.

Steps:

1. Press the pointer on the block with role `group` and name "Image: Figure" and release. It gets
   `aria-selected="true"`.
2. Drag the figure's right edge handle (role `slider`, name "Figure width") two column tracks to the right, through
   several intermediate tracks' worth of pointer moves, and release.
3. Press the `ui-button` "Undo" in the `ui-toolbar` "Edit" once (or press Cmd+Z, Ctrl+Z off macOS).
4. Read the `ui-button` "Redo" in the `ui-toolbar` "Edit": its button slot no longer has `data-disabled`.

Expected end state: after step 2 the figure's `area` ends two column lines later; after step 3 the figure is back at
its starting `area` exactly, in one Undo, with no intermediate width left behind; the `ui-button` "Undo" has
`data-disabled` again. Redo returns the after state of step 2 (UNDO-1).

Signed: FRIKKern | astra-verifier | 2026-12-15 | b121097b18eef16740238f93f942a27eb1e46603 | docs/journeys-m2-4-evidence.md

---

## J04: switch the frame to compact and back

Source: FE:J04

Preconditions: the M1 page is open in the `wide` frame; the `ui-segmented-control` "Screen size" has item "Wide" with
`data-checked`.

Steps:

1. Find the control with role `radiogroup` that is the `ui-segmented-control` "Screen size".
2. Press its item "Compact" (role `radio`). Item "Compact" gets `data-checked`; item "Wide" loses it.
3. Read the canvas: the blocks show at the `compact` frame's places (8 columns), not the `wide` ones.
4. Press item "Wide". Item "Wide" gets `data-checked` again; item "Compact" loses it.

Expected end state: the canvas is back in the `wide` frame, every block at the place it had before step 2. Switching
the frame is a view change: it writes nothing to the draft and adds no undo step (the `ui-button` "Undo" keeps the
`data-disabled` state it had).

Signed: FRIKKern | astra-verifier | 2026-12-15 | b121097b18eef16740238f93f942a27eb1e46603 | docs/journeys-m2-4-evidence.md

---

## A01: an agent drives the open canvas through the contract

Source: agility (seam 5, M1 done-when, points 1 to 4; point 5 joins when the separate publish scope lands)

Preconditions: the M1 page is open; the agent has only the open canvas, `docs/SEAMS.md` seam 5 and its own named
write token. No screenshot. It operates controls with real input (pointer or keys), never by calling the element.

Steps:

1. Find the `ui-segmented-control` "Screen size" by role `radiogroup` and name, press its item "Compact", and confirm
   that item now has `data-checked`.
2. Find the `ui-button` "Publish request" and read its button slot: `data-disabled` is set while the proof is not
   clean.
3. Edit the hero heading from "Welcome" to "Hello" through `@barkpark/core` on `drafts.<id>`, fenced on `_rev`. The
   canvas shows the new heading, and the `ui-button` "Undo" in the `ui-toolbar` "Edit" is enabled for exactly one
   step, labelled with the agent's token name.
4. Press Cmd+Z (Ctrl+Z off macOS) on the canvas, then check through the same handles that the hero's heading reads
   "Welcome" again and the step is gone.

Expected end state: the frame is `compact`, the hero heading is "Welcome", the draft holds no edit by the agent that
was not undone, and nothing was published.

Signed: FRIKKern | astra-verifier | 2026-12-15 | b121097b18eef16740238f93f942a27eb1e46603 | docs/journeys-m2-4-evidence.md

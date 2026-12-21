# 0009 Interim plain text box on the canvas

Status: accepted, 2026-12-09 (lead decision). Supersedes one line of seam 4 in `docs/SEAMS.md` ("Text editing mounts
`<bp-paper-editor>` in place; the element adds no text editor") for two fields only, until `<bp-paper-editor>` ships.
Superseded for unbound paragraphs by [0011](0011-formatted-paragraphs-in-place.md), 2026-12-22. The box stays for
headings and the other plain fields, and for a paragraph when the shared editor is not there.

**Decision.** Until `<bp-paper-editor>` can be mounted in place, the canvas edits the words of an unbound heading
block's `heading` and an unbound paragraph block's `text` in one native text box (a `textarea`, made in
`src/canvas/text-edit.js`). Only those two fields, and only while they are plain strings. The box opens on the stored
field, never on what the block happens to show (a label or a `content` fallback), and its words land as one
`patch-block` op through the element's own apply, so they are one undo step. A block with a field binding stays
read-only on the canvas. Rich text, marks, links and every other field wait for `<bp-paper-editor>`.

**Why.** Editing words in place is the first thing a person tries on a page, and the paper editor is not ready to
mount. A native text box carries no format of its own: it reads and writes the same plain string the field already
holds, so swapping it for `<bp-paper-editor>` later changes no stored data and no op.

**Consequences.** A ratchet keeps the interim from growing. The `renderer-count` check counts each
`createElement('textarea')` under `src/canvas` as a text editor beside any module that sets `contenteditable`, and
`ratchet.json` stores `textEditors: 1`, so the count can only go down: a second box, or any contenteditable, fails
the check (its plant proves it). When `<bp-paper-editor>` mounts in place, the box goes, the stored count returns
to 0, and this decision is superseded in turn.

**Held by.** The `renderer-count` check and its plant; `src/element/canvas-text-edit.test.mjs` for the box's
behaviour.

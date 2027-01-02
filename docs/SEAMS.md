# The five seams

Status: **v1, signed by the lead 2026-12-06.** Frozen and additive-only: a change to a seam is a new minor version
that only adds; a field is never renamed or re-meant. Each seam names the check that holds it.

Working name: "Agility" is a working name until a trademark check.

Rulings applied: placement lives on the section; derived frames are suggestions and pins are the truth (the M0
number); agents never publish.

---

## Seam 1: the `place` layout (on the section)

Owner: the PortableDoc spec in Barkpark (`Spec.Fields`, generated `blocks.schema.json`).

```jsonc
{ "type": "section", "id": "s1", "role": "banner", "variant": "wide",
  "layout": {
    "mode": "place",                                   // old readers: grid/1 -> nil -> stack, block order
    "grid": { "row": "token:row.m", "gap": "token:gap.m" },   // token names, never values
    "frames": {
      "wide":    { "cols": 24, "ref": true,
                   "places": { "h1":  { "area": [1,2,5,16], "z": 1 },
                               "img": { "area": [1,14,12,25], "z": 0, "focal": [0.4,0.3] } } },
      "compact": { "cols": 8,
                   "pin": { "by": "owner", "reason": "image first on phones" },
                   "places": { "img": { "area": [1,1,6,9] }, "h1": { "area": [6,1,9,9] } } } },
    "relations": [ { "rel": "lead",  "block": "h1" },
                   { "rel": "align", "edge": "top", "blocks": ["h1","img"] } ] },
  "blocks": [ /* children; their order IS the reading order */ ] }
```

Rules that are part of the seam:

1. `area` is `[rowStart, colStart, rowEnd, colEnd]`, CSS grid lines, 1-based, content columns only (no gutter
   track). `cols + 1` is the last column line. A full-bleed block is a frame-level concern added later (additive).
2. Rows are minimums: compiled to `minmax(row, auto)`. Content pushes rows; it never clips.
3. Exactly one frame has `ref: true`. A frame with `places` is **pinned** and always wins. A frame with no `places`
   is **derived** from the reference plus relations. Default (set by the lead at v1, from the M0 number below): a new
   compact frame starts **pinned**, its places filled from the derived suggestion, and the author edits it. The owner
   may change the cut-offs later; that changes the default, not the schema.
4. A place keyed by an id that is not a child is a Validate finding, not a silent drop. A child with no place in a
   pinned frame is stacked after the placed ones in block order.
5. `focal` is per frame (media arrangement belongs to arrangement).
6. Frame names now: `wide`, `compact`. Reserved: `page` (print), `mail`, `cell` (terminal).
7. Relation vocabulary v1: `lead` (one block), `align` (2+ blocks, edge `top|bottom|left|right`). The system never
   infers a relation silently; it may only offer one for the author to accept.
8. Block order equals reading order on every surface. Moving a box never reorders children unless the author says so
   (a `move-block` op).

**M0 number for rule 3 (risk 1).** The kill-test scored a compact-from-wide deriver against the human phone
layouts (the M0 scoreboard): box agreement **56.7%** for the tuned deriver on the held-out split, **59.9%** for a plain
"stack full width in reading order" baseline. Both sit in the plan's 50-80 band, so the recommendation is:
**derived frames are a suggestion; a new compact frame starts pinned from the suggestion and the author edits it.**
Relations stay author-stated repair rules. The lead set this as the M0 default at v1 (rule 3); the owner may change
the cut-offs later.

Held by: `place_layout_spec_test.exs` (step 1), `place_goldens_test.exs` (step 2: 10 goldens, today's reader stacks
them, a 1.19-shaped patch batch keeps the layout).

## Seam 2: the op verbs

Owner: Barkpark's pure `Patch` (`api/lib/barkpark/portable_doc/patch.ex`). Hands, keys and agents send the same ops.

Existing nine, unchanged (goldens in `goldens/ops/`): `append-block`, `insert-after`, `move-block`, `patch-block`,
`patch-card-body`, `patch-table-cells`, `patch-table-structure`, `remove-block`, `replace-block`.

Five new (the plan's four plus `unrelate`, so a relation can be taken back), each carrying `ifRev`:

```jsonc
{ "op": "place",      "section": "s1", "frame": "compact", "id": "h1", "area": [6,1,9,9], "z": 2, "ifRev": "7" }
{ "op": "relate",     "section": "s1", "relation": { "rel": "align", "edge": "top", "blocks": ["h1","img"] }, "ifRev": "7" }
{ "op": "unrelate",   "section": "s1", "index": 1, "ifRev": "7" }
{ "op": "pin-frame",  "section": "s1", "frame": "compact", "pin": { "by": "owner", "reason": "…" } | null, "ifRev": "7" }
{ "op": "turn-into",  "id": "b9", "type": "cards", "map": { "title": "slots.title" }, "drops": ["subtitle"], "ifRev": "7" }
```

Rules:

1. `place` writes one place in one frame. It pins that frame if it was derived (the derived boxes are written as
   places first, in the same op, so nothing jumps).
2. `pin-frame` with `pin: null` unpins: places are removed and the frame is derived again.
3. `turn-into` must list `drops` (the loss ledger) before it applies; an op whose `drops` disagrees with what the
   type contract would drop is refused. It is one undo step.
4. Ops on arrangement commute per (frame, block); text merges with `text_rebase.ex`. A losing arrangement op is kept
   as a one-click restore, never silently dropped.
5. Agents may send ops only to `drafts.<id>`, through Barkpark's SDK and CLI (seam 5, point 5). No op publishes.
   Publish is a door (seam 3), never an op.
6. One user gesture is one op batch and one undo step (law UNDO-1).

Held by: one golden per new verb in `goldens/ops/` (M1, first canvas task), and law UNDO-1 / KEY-1.

### Article order extension to Seam 2 — v1.1, signed by the lead (O1)

`{ "op": "set-compact-order", "section": "s1", "order": "separate", "ifRev": "7" }` sets `layout.compactOrder`.
`separate` preserves Compact placements even when the two orders agree. `article` follows document moves.
Omission defaults to `article` unless saved boxes differ in order. Automatic rows never imply a separate order.
`order: null` restores omission. Follow batches the choice with placements. Unpinning Compact resets it to
article order unless the op names `compactOrder` explicitly. The inverse carries the previous choice with the
saved places so one Undo restores both.

## Seam 3: the proof bundle

Owner: the judge (`judge/` in this repository). Read by the publish wall in core.

```jsonc
{ "doc_id": "page-home", "rev": "8f3a…", "judge_version": "0.1.0", "judged_at": "2026-12-06T14:00:00Z",
  "status": "pass" | "fail",
  "laws":    [ { "id": "STRESS-1", "status": "pass" | "fail" | "accepted", "measured": 0, "threshold": 0,
                 "accepted_by": "<named human, only when accepted>" } ],
  "boxes":   { "wide": { "1280": [ { "block": "h1", "x": 0, "y": 0, "w": 0, "h": 0 } ] } },
  "outline": [ { "level": 1, "text": "Home" } ],
  "reading_order": [ "h1", "img" ],
  "contrast": [ { "fg": "#…", "bg": "#…", "ratio": 7.4, "min": 7, "where": "h1 over img plate" } ],
  "stress":  [ { "case": "text+40%", "status": "pass" } ],
  "diffs":   [ { "frame": "wide", "width": 1280, "changed_px": 0 } ] }
```

Rules:

1. A bundle proves **one exact `rev`**. The publish wall (core, beside `AuthoringWall`, fail-closed) refuses a
   publish whose rev has no bundle with `status: pass`, or only `accepted` laws accepted by a named human.
2. `accepted` always names a human; an agent can never accept a fault.
3. The judge is built and changed by a different slot from the deriver and compiler, and must catch every seeded
   fault in `mutations/` (ten in M0). An empty mutation folder fails.
4. Boxes are measured in a real headless browser for pixel surfaces only; other surfaces carry outline, reading
   order and completeness only.

5. `contrast[].fg` and `contrast[].bg` hold measured colour values. That is fine: a bundle is evidence of what was
   painted, not chrome, so the `no-colour` check stays scoped to `src/` and never reads bundles or the judge.

Held by: the judge's mutation suite (ten seeded faults; an empty folder fails).

The dev server's `/live` keeps the Web canvas's grid placement and reading order. Its published stylesheet drops
editor frames, outlines and resize handles, and sizes rows to their content. The dev proof compares the canvas
renderer's block types, order and measured words with `/live`, then checks pixel parity using the published
stylesheet for both.

## Seam 4: the element's embed contract

Owner: this repository (`src/element/`), served by Barkpark under `/v1/embed/agility` from M1. The frozen `bp-paper-*` names and `/v1/embed/canvas` are not
touched.

```html
<bp-agility doc-id="page-home" dataset="production" frame="wide" skin="neutral" scheme="light"
            contract="0.1" readonly></bp-agility>
```

- **Attributes:** `doc-id` (always edited as `drafts.<id>`), `dataset`, `frame` (`wide|compact`), `skin`, `scheme`
  (`light|dark|system`), `contract` (the host's expected contract; a newer element serves older contracts' events),
  `readonly`. `skin` takes the names of BarkUI's final theme set (its theme overhaul waits on the owner's choice).
  Adding a skin is additive; renaming or removing one is not.
- **While the host saves by itself** it sets `draft-saving="save"` on the element, and removes it after the answer: the
  author writes on meanwhile. It never uses `readonly` for that, which is a lock. With an acceptor neither is needed.
- **No `frame`:** the element takes the layout that fits the width it is given: `compact` below 768 px, `wide`
  from 768 px, and it follows a resize across 768. A `frame` the host sets (attribute or property) or the author
  picks under Screen size holds through any resize; removing the attribute hands the choice back to the width.
  The `frame` property always reads the layout shown.
- **Changed default:** until 2026-12-11, no `frame` always meant `wide`, even on a phone, where blocks spilled out
  of their boxes. The lead approved the change as the fix of a broken default. A host that wants the old behaviour
  sets `frame="wide"`.
- **Events (CustomEvent, `detail` is JSON):** `bp-agility:ready {contract}`, `bp-agility:select {ids}`,
  `bp-agility:ops {ops, rev, history?}` (seam 2 ops, after the server accepted them; `history` is `undo` or `redo`
  when Undo or Redo made the batch, additive), `bp-agility:proof {bundle}` (seam 3),
  `bp-agility:error {code, message}` in 0.1. Contract 0.2 adds conflict details below. In both, an app that decides
  about each step (`accept`) gets one each time it says no, also when the same words are asked for again.
- **Each letter:** `bp-agility:text {id, field, text, after?, content?}` comes for each change in a text that is open on
  the canvas, before any of it is in the section. `text` is all that stands there now, as it is written: spaces and line
  breaks aren't tidied yet. A new paragraph has no block until it is finished: its `id` is `null` and `after` is the
  block it stands below. "Edit paragraph" also gives `content`, the same words with italics and links, and speaks when
  only those change. A letter that is being composed (accents, Japanese, dictation) is told once it is finished, so a
  change can hold more than one letter. While your `accept` has a step to answer, lines below the words you were sent
  are the next paragraph. The words are stored when `bp-agility:ops` comes, not before.
  A text that is closed without a change, as with Cancel, tells nothing, so show the letters as not saved yet.
- **Undo and Redo by the app:** with the attribute `app-undo` Agility takes no step of its own for the keys or the
  buttons. It emits `bp-agility:undo-request {history}`, `undo` or `redo`, and the buttons stay on while the page isn't
  locked. Words in an open text or form go into the page first, as `bp-agility:ops`, and if they can't, nothing is asked.
  While your `accept` has a step to answer, each press waits for it, in order, and goes with it if you say no.
  Words written meanwhile, before the press, are sent next after a yes, and with contract 0.2 also after a no. The
  presses then follow that answer instead. Letters written after the press are not waited for: they can still stand
  unsent in the open text when you are asked, or when the press is dropped. Show another page, and the presses that wait
  are dropped.
  Inside an open text the keys are the browser's own once something is written there, with the attribute and without;
  before that they ask the app, as the buttons always do. Without the attribute nothing is changed. `undo()` and
  `redo()` always take Agility's own step, so don't call them to answer the request unless you want that one.
- **No reset event:** Reset, Undo reset and Redo of Reset are the standalone page's, not the element's, so a host
  never gets one. The page sends the dev server the `rev` it last saw, `POST /api/reset {rev}` as `PUT /api/draft`
  does, and the server refuses a stale one with 409, so the page shows its save conflict.
- **Host-local ops:** `set-block-binding` and `clear-block-binding` change a block's page-local field binding.
  `restore-removed-block` lets Undo put back a block at its original index and restore its frame placements.
  The element refuses these ops (`unsupported-op`) whenever an acceptor is set or a `doc-id`/`dataset` needs
  one, so they reach `bp-agility:ops` only on a host that applies its own edits, such as the standalone page.
- **Methods:** `apply(ops, label?)` (`label` names the undo step, "Edit" when left out; additive, so 0.1 hosts
  that pass ops alone are unchanged), `undo()`, `redo()`, `proof()` (asks the judge for the current rev; returns the
  bundle), `focusBlock(id)`, `receive(edit)` ([below](#taking-somebody-elses-change)).
- **Block-list ops:** the element edits one section, so it takes the subset of Patch that means the same there, and
  refuses the rest rather than diverge. It refuses `append-block` (Patch appends to the document's top level, outside
  the section; to add at a section's end, send `insert-after` its last block). With an acceptor or a
  `doc-id`/`dataset`, it also refuses to remove the first block or one with a place in a pinned frame because
  Patch cannot restore them. The element protects the section's only block and requires authors to unbind
  a field-bound block before deleting it. Undo can still take back an insertion that included a binding.
  It refuses a stale batch whole where Patch would make a `remove-block` of a missing block a no-op and apply
  the rest, since an undo step must take back exactly what it did.
- **Never:** the element never publishes, never stores HTML, never paints the host's own frontend (`host-paint` is
  not a pass). Text editing mounts `<bp-paper-editor>` in place; the element adds no text editor and no renderer.
  Until it ships, plain-string `heading` and `text` use one interim text box on the canvas
  ([0009](decisions/0009-interim-plain-text-box.md)); `renderer-count` holds it at one.
- **Chrome** is BarkUI parts only; colour comes from tokens, never values.

### Taking somebody else's change

`editor.receive({ prevRev, rev, actor, patch })` puts in a change that is saved already. `patch` is one op or a list, as
`bp-agility:ops` gave them to the one who made it. `prevRev` is the revision it was made on, `rev` the one it made, and
`actor` names it in Agility's own Undo. It answers at once: `{ ok: true, rev }` when the change is in the page, or
`{ ok: false, reason, next, rev }` when none of it is. Then it is still yours: Agility keeps nothing for later. `rev` is
the one the page has now. No `bp-agility:ops` comes for it, so an app that saves on that event doesn't save it again.

| `reason` | `next` | Why |
| --- | --- | --- |
| `saving` | `later` | `accept` hasn't answered, or `draft-saving` is set. Without `accept`: the author has made a step since you last set `rev`. Save it, then set `rev`, also when it is the same. In both: you asked in a listener of `bp-agility:select`, `bp-agility:ops`, `bp-agility:undo-request` or `bp-agility:error`, and the editor isn't done with the step. Ask right after the listener, in a turn of its own. |
| `locked` | `later` | The page is locked (`readonly`). |
| `moving` | `later` | The author is pressing on the page, or has a block in the hand. |
| `writing` | `later` | A text or form is open on a block that the change names, written in or not, or your own editor is open on the canvas. |
| `revision` | `reload` | The page isn't at `prevRev`: a change is missing, or this one is here already. Compare `rev`. |
| `no-page` | `reload` | No section is set. |
| `invalid` | `reload` | The change doesn't fit the page. `message` says why. |
| `stored-page` | `reload` | `mountAgilityEditor` saves this page in Barkpark itself. Use `app.reopen()`. |

`later`: hand over the same change again in a moment, before any newer one. `reload`: save the author's own edits, then
set `section` and `rev` anew, and `fields` and `values` if the page has them. With `mountAgilityEditor`, call
`app.destroy()` and mount the page again: the panel beside the page doesn't see a new `fields`. Either way an open text
is closed, so wait while somebody writes.

A new field comes along with the change only when it was made from a paragraph. Made from another block, or added back,
it isn't in the ops, and `receive` answers `invalid` when the page's `fields` lack it. Undo of those doesn't tell that
the field is gone, so save and load `fields` and `values` together with the page.

A text that is open on another block stays as it is, caret and all. In contract 0.2, set `fieldRevs` after a change that
was taken.

Agility's own Undo takes the newest step on the page, also when it is another person's, and a change that was taken empties
Redo, as on Agility's own page. An app that wants it otherwise has `app-undo`. The Undo of a deletion can't be passed on:
its `restore-removed-block` is for the page it was made on, and `receive` answers `invalid` and `reload`.

### Selecting the embed version

Omitting `contract` selects `0.1`. An explicit `0.1` keeps the same `element.accept(ops, ifRev)` string fence,
local `patch-block.set` operations and two-field errors. An unbound 0.1 editor can still edit locally.
Only `0.1` and `0.2` are supported. Other strings, including the empty string, make the element read-only
and emit `unsupported-contract` instead of `ready`. Changing the contract invalidates pending submissions.
The standalone draft and reset endpoints belong exclusively to the 0.1 development page.

### Accepting edits in 0.2

The element emits `bp-agility:ready` with `{contract: "0.2"}`. Install a host acceptor even for an unbound
element. Set the section first, then supply the matching document revision and field revision map.

```js
editor.section = section;
editor.rev = rev;
editor.fieldRevs = field_revs;
editor.acceptor = async (ops, { ifRev, ifFieldRev }) => {
  const saved = await saveDraft(ops, { ifRev, ifFieldRev });
  return { rev: saved.rev, field_revs: saved.field_revs };
};
```

- `accept` and `acceptor` refer to the same handler. The section's `_rev` and `field_revs` can seed the
  fences directly. The field map defaults to `{}` and maps paths to revision strings or nonnegative integers.
  The host receives a copy. Each success replaces both fences for the next edit, including Undo and Redo.
- In an app that mounts with [`mountAgilityEditor`](SDK.md), a save or a publish that ends gives the element the new
  `rev` and empties the field map. It does so only when nothing else is left to save.
- If a move or a new size made on the canvas still waits for an answer then, or when the host sets `rev` or
  `fieldRevs`, both stay as they were until the answer comes, and `editor.rev` reads the old one. After a success the
  step is in the page, and both are the ones it was answered with. If a save had ended meanwhile, the step isn't yet
  saved. After a rejection the element has the revisions that came last, the block is where it was, and the author is
  told. Any other step that waits is dropped, also a number applied under Layout, and the author isn't told.
- Without an answer 10 seconds after the first of these new revisions, the block is shown where it was, the author is
  told that no answer came, and the element has the revisions that came last. The answer is still heard. A success puts
  the step in then too. It brings its own revisions, unless the element has got others in the meantime: then those
  stay. If a step since has changed the layout, this one stays out, and the author isn't always told, for example when
  a block it was moved past has been deleted. A rejection that late changes nothing. Another `section`, `doc-id`,
  `dataset` or `contract` ends the waiting.
- An answer that comes while an editor of the app's own (`data-agility-unsaved`) stands on the canvas isn't taken, in
  time or later. After a success the author is told what is true when the page is opened again. A host stores each step
  it accepts: the block is moved, but this page can't show it now. In an app that mounts with `mountAgilityEditor`, and
  where a save or a publish ended while the step waited, it isn't stored: the block could not be moved. If none ended,
  the editor can't know, and says only that no answer came.
- If somebody else saved after the move was stored, the answer brings the older revision. The next step is then refused
  as too old, and its words stay with the author, until the host sets `rev` and `fieldRevs` again.
- `apply`, `undo` and `redo` return whether submission started. The section, history and `bp-agility:ops`
  advance only after a valid result. The host should reject with the parsed Core error on failure.
  The element also checks HTTP status when supplied and accepts a JSON fetch Response only on 2xx.
- Rejection emits `bp-agility:error {code, message, fields, rev, current, path, retryable}`. For a 422
  `field_revision_conflict`, `fields` contains the conflicting `{path, current}` entries. The first entry
  supplies missing top-level `path` and `current`. The reported server revision and values are for comparison.
  They never replace the local draft or its fences. Inline text stays available to retry.
- The acceptor and the accepted event use Core's `patch-block.patch` for edits and inverses. The adapter
  preserves nested values and metadata. Core's shallow merge cannot express deletion by omitting a key, so
  an edit whose inverse needs a key deletion is refused before submission. So is a patch with both spellings.
  The first words of a text have no key to go back to. They are allowed in these blocks only, and the inverse
  writes the words that showed there: a picture's `caption` when it has no words for one anywhere
  (`{"caption": ""}`, drawn as none), and a heading's `heading` or a paragraph's `text` when the block's only words are its
  `name`. The older words must be plain text. After Undo they are stored under both keys, so Email shows them,
  where it didn't before. A patch can change a heading's or a paragraph's `name` only together with its `heading` or
  `text`, the words that take its place; alone it is refused. A `title` and a `label` can be changed alone, which is
  one reason why first words over them are refused: with the title changed first, two Undos would leave the changed
  words in the text.
  The first picture is allowed in an image block (`figure` or `image`) that has no `src`, or an empty one, and no words
  or older picture but a plain `caption` and an `alt`. The inverse writes an empty address (`{"src": ""}`), which is
  drawn as a missing one. A host must accept it. A first `alt` or `caption` can come in the same patch as that picture,
  and the inverse then writes it empty too (`{"src": "", "alt": ""}`).
  The first `alt` of a picture is allowed when the block has a `src`, and no `child`, `content` or `binding`, which can
  hold an older one. The inverse writes an empty one (`{"alt": ""}`), which is drawn as a missing one. A host must
  accept it.
  All three host-local verbs above are refused, including during history replay.
- An inner `move-block` must name its section explicitly. The adapter resolves the local `to` index to the
  preceding sibling's `after` id, or `null` at the front. Hosts must reject section moves when their Core
  only supports top-level moves.

Held by: an embed-contract test in M1 (events and methods per contract version), and the editor/renderer count check
that may only go down.

---

## Seam 5: the chrome contract agents drive

Owner direction, 2026-12-06: the editor is built on UI SDK, through BarkUI, so agents can use it as well as people
can. Decision page: `docs/decisions/0007-ui-sdk-is-the-agent-contract.md`. It builds on BarkUI's decisions 0001 ("UI
SDK's own names are the contract") and 0005 ("UI SDK sits behind a seam, at a pinned version").

1. **The whole chrome is UI SDK elements, through BarkUI.** Every control is one of BarkUI's parts: `ui-button`,
   `ui-menu`, `ui-select`, `ui-segmented-control`, `ui-tabs`, `ui-dialog`, `ui-toolbar`, `ui-switch`, `ui-slider` and
   the rest. Each is imported from `@barkpark/barkui` only, never from UI SDK directly (`no-ui-sdk`) and never
   rebuilt by hand.
2. **Their names, states and roles are the contract.** An agent reads and drives the chrome by:
   - the element's stable `ui-*` name and UI SDK's `data-slot` part names;
   - the state attributes UI SDK sets: `data-disabled`, `data-pending`, `data-checked`, `data-selected`,
     `data-open`, `data-pressed`, `data-highlighted`, `data-invalid`, `data-orientation`;
   - the real accessible role and accessible name each element exposes.
   BarkUI parts are light-DOM wrappers: `<ui-button><button data-slot="button">`. The host carries attributes such
   as `disabled`, and UI SDK sets the `data-*` states on the slot element inside it. With these, an agent can find,
   operate and check every control by name and state, with no screenshots and no guessing. It operates a control with
   real input (pointer or keys, the same events a person makes), never by calling into the element. The element's
   host methods in seam 4 (`apply`, `undo`, `proof`) are for the app that embeds it, not an agent handle.
3. **Tests and the judge use the same handle.** Journeys, the judge and any agent address chrome as role plus `ui-*`
   name plus state. None of them depends on a CSS class, a DOM path or a pixel position. A change to the look can
   never break a journey, and a journey that passes is a journey an agent can run.
4. **A check holds it.** `chrome-elements` reads the chrome source (`src/chrome`, `src/element`; the canvas may keep
   native elements of its own, such as a hidden text box for typing) and fails on:
   - an `onclick` handler, or an element given `role="button"`;
   - a native `button`, `input`, `select` or `textarea` that is not a UI SDK slot inside a `ui-*` part, or one made
     with `createElement`;
   - an interactive `ui-*` part with no accessible name: no `aria-label` or `aria-labelledby` on the host or inside
     it, no text, and no `ui-field-label` in its field.
   Its plant has each of these, and a test shows real BarkUI markup passing. Chrome reacts to a `ui-button` press
   through the slot's native `click`, as BarkUI's own parts do. Parts that have their own events (`openchange`,
   `itemselect`) use those. The judge checks the rendered page the same way in M1, reading the accessibility tree
   rather than the source.
5. **Content edits are the smaller half.** The page's content is a Barkpark document of type `page`, edited on
   `drafts.<id>` through the same `@barkpark/core` and `bp` that Barkdown's agents use, on the document-ops route
   (`applyDocOp`, `bp doc op`; Papers use the paper-ops route of the same library), fenced on `_rev`. There is no
   agent API of our own. One agent edit is one attributed step (the revision records its actor). Its Undo is
   revision-checked, as in Barkdown's D28: it is refused when a person has edited since. Agility adds one thing
   Barkdown does not: the refused step may be offered as a restore of the revision before it. That restore is
   fenced on the current revision and shows first what the person's later edit would lose.
   Dependencies this rests on, not yet provided by the SDK:
   - (a) A separate publish scope, enforced on every publish path, with no publish by default for write tokens
     (a Barkpark security task the lead is filing). Today a write token can publish, so "agents never publish"
     depends on it.
   - (b) One named token per agent, because the actor label is the token's name. `listen` frames carry no actor
     yet (a Barkpark feature task the lead is filing); until then the canvas reads the label from `doc history`.
   - (c) A published `@barkpark/barkui`; until then, the tarball (decision 0002).

Held by: `chrome-elements` (every CI run) and the M1 done-when below.

**M1 done-when (added for this seam):** an agent, given only the open canvas and this contract (no screenshot),
does five things:
1. finds the frame switch by role and `ui-segmented-control` name, and turns it to `compact`, confirming
   `data-checked` on that option;
2. finds the Publish request `ui-button` and reads its button slot's `data-disabled` while the proof is not clean;
3. edits the hero heading through `@barkpark/core`, and the canvas shows the edit as exactly one undoable step,
   labelled with the agent;
4. checks, through the same handles, that Cmd+Z returned the hero.
5. tries to publish with its own plain agent token, and is refused (this step lands with dependency (a), the
   separate publish scope the lead is adding to Barkpark).

## Open items

1. Signed as v1 by the lead, 2026-12-06. M1 fans out once Barkpark's `place` spec step lands.
2. Rule 3 of seam 1: pins first, derived as a suggestion, set at v1; the owner may change the cut-offs.

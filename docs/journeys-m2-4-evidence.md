# M2.4 independent journey evidence

On 2026-12-15, `astra-verifier` ran [J01–J04 and A01](JOURNEYS.md) on Agility Editor
`b121097b18eef16740238f93f942a27eb1e46603`. The builder was `FRIKKern`.

## Accessible names and sign-off

Chrome and the DOM exposed the groups as `Heading: Hero` and `Image: Figure`. Exact lookups for the shorter
names `Hero` and `Figure` found no groups. The verifier recorded those misses, used the full names for the
interactions below and initially withheld sign-off over the wording of the shared setup and J01–J03.

The [browser judge](../judge/browser/m1-journeys.test.mjs#L9-L13) identifies a block by its words and permits a
type prefix. The [canvas test](../src/canvas/block-said.test.mjs#L18-L23) expects both full names. Once the
journeys were clarified to use those names, `astra-verifier` expressly signed off all five journeys for this
same run. The behavioral requirements were unchanged.

## Starting state

Each run used a fresh standalone server and tab in headless Chrome 159.0.8154.59 at 1920 × 1080. The verifier
seeded `createM1Page()` over HTTP and checked the draft through Core. The `page` document `drafts.m1-page`
was at revision 2 with one section, `s1`. Wide was checked, the grid had 24 columns and the heading read
“Welcome”. No block was selected or grabbed. History was empty and Undo and Redo were disabled.

The verifier used real pointer and keyboard input, measuring drags in grid tracks and locating controls by
part, role, name and slot state. The run used no screenshots, mocks or direct calls to editor methods.
Areas below give the starting row and column lines followed by the ending row and column lines.

## J01 — pointer move

A stationary click selected only `Heading: Hero`. A second press and 12 pointer moves one track right changed
its Wide area from `[1,2,4,12]` to `[1,3,4,13]`. Selection stayed on the heading and Compact was unchanged.
History showed one move. Undo lost `data-disabled`. One toolbar Undo restored the entire starting section
and disabled Undo.

## J02 — keyboard move and cancellation

From Canvas, one Tab focused and selected the heading. Space set `aria-grabbed="true"`. ArrowRight previewed
`[1,3,4,13]` while the draft stayed at revision 2 and history stayed empty. Space cleared the grab and kept
the selection. The section at revision 3 matched J01’s moved section exactly. One Undo reversed the single
keyboard move and disabled Undo.

In a fresh run, Tab, Space, ArrowRight and Escape cleared the grab, kept the selection and restored
`[1,2,4,12]`. The original draft, including its revision, was unchanged and history was empty.

## J03 — resize, Undo and Redo

A click selected only `Image: Figure`. Dragging the `Figure width` slider two tracks right in 24 pointer moves
changed the area from `[4,14,8,22]` to `[4,14,8,24]`, increasing the width from 8 to 10. One Undo restored
the original section and width 8, disabled Undo and enabled Redo. One Redo restored the resized section and
width 10.

## J04 — frame switch

The Screen size radiogroup moved its sole `data-checked` state from Wide to Compact and back. Each computed
area matched its saved placement.

| Frame | Columns | Heading | Paragraph | Figure | Action |
| --- | ---: | --- | --- | --- | --- |
| Wide before and after | 24 | `[1,2,4,12]` | `[4,2,7,12]` | `[4,14,8,22]` | `[8,2,10,8]` |
| Compact | 8 | `[1,1,3,9]` | `[3,1,6,9]` | `[6,1,12,9]` | `[12,1,14,9]` |

Both switches preserved the entire draft at revision 2. History stayed empty and Undo retained `data-disabled`.

## A01 — edit through Core and undo on the canvas

The verifier used a fresh local named token and the unmodified Core SDK built from Barkpark commit
`a783fe59ce6e0bdd34ef0c6e1231f424e6424998` because the npm preview lacked `applyDocOp`. Only Compact had
`data-checked`. Publish request had `data-disabled` and said “Run Check page first”.

Core read the raw draft and submitted a `patch-block` operation for `h1`, setting the heading to “Hello”
with revision 2 as the precondition. The canvas and SDK showed “Hello” at revision 3. History had one
current row and the enabled Undo button read `Undo: astra-verifier` in its title.

Six Tabs reached the canvas. Cmd+Z restored “Welcome” at revision 4, disabled Undo and marked the row
Undone. Only the revision and update time differed from the original draft. Compact stayed checked.
A separate stale revision 2 attempt returned HTTP 412 `precondition_failed` and left the draft unchanged.

A repeat with passive request logging showed only two writes after setup, the Core operation and the
draft save for Undo. Nothing was published.

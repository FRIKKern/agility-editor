# Type contracts and loss ledgers

M5's first criterion: contracts exist for the 30 most-used types, with signed loss ledgers. This page says what is in
the code, and what is still the owner's to sign. The criterion stays unmet in `docs/roadmap.json` until then.

```
src/model/type-contracts.js   30 contracts: role, fields, binding modes, suggested targets
        │
        ├─► src/model/contracts.js     planTurnInto plans any pair of types. The palette offers eight.
        │      └─► src/ops/turn-into.js   drops must match the plan. Undo restores any catalog type.
        │
        └─► src/model/loss-ledger.js   one ledger per declared conversion, and one per previewed block
               └─► src/core/shell-commands.js   the turn-into preview carries the block's ledger before confirming
```

## What a ledger says

For a conversion from one type to another, copying each field to the same path:

- `kept`: declared fields both types have. They come back on a round trip.
- `dropped`: declared fields the target does not have.
- `bindingModes.kept` and `bindingModes.dropped`: the same for a field binding's mode.
- `roundTrip.exact`: true only when nothing, binding modes included, is dropped.
- `signoff`: `{ status: 'unsigned', signer: 'owner' }`, the same frozen value as the type's own ledger.

## What the preview shows

A stored block can hold more than its contract declares, and a `map` can carry a field to a different path, so the
declared ledger is the contracts' promise, not what one block loses. The turn-into preview carries the block's ledger:

- `mapped`: each `{ from, to }` pair of the map, sorted by `from`.
- `kept`: every stored path that survives: each mapped source and `binding` when its mode carries.
- `dropped`: the exact sorted list `planTurnInto` gives, the same list the op must state as `drops`.
- `declared`: the two contracts' ledger above.
- `signoff`: unsigned, as above.

Turning `{ heading: 'Welcome', level: 2 }` into a paragraph with `map: { heading: 'text' }` keeps `heading` (as `text`)
and drops only `level`, though the declared ledger lists `heading`, `label` and `level` as dropped.

## Before Turn into is connected

Turn into is built, not connected. An author can't reach it in the editor: the two parts that offer it,
`src/chrome/layers-panel.js` and `src/chrome/command-palette.js`, are imported only by tests (checked on `15db1816`).

Before it is connected, two things must work in the editor itself, and be tested there in a browser:

- the notice of what will be lost, shown before the author confirms;
- Undo, which brings the block back as it was.

## How the 30 were chosen

No usage numbers exist yet, so "most-used" is not measured. The list is:

- the 21 types the editor already reads or names: action, button, callout, card, cards, divider, embed, figure,
  form, heading, hero, image, link, list, media, paragraph, quote, rich-text, table, text, video;
- gallery and code, which the coverage table names for M5;
- 7 PortableDoc block types: columns, eyebrow, expandable, pullquote, steps, tabs, toc.

Fields follow the editor's own blocks and PortableDoc's `spec/blocks.schema.json`. The eight palette types keep their
M1 fields unchanged.

## How the canvas and site pages draw catalog blocks

`src/canvas/page-render-catalog.js` draws them for `blockHtml` (page-render.js), which stays the one block renderer.
The seven dedicated types and the structured alternatives below share the same tree on the canvas and on the page.
For card, columns, media and table, existing reader text (including titles and labels) takes precedence.
The structured form replaces only an empty paragraph. Card slots use the same reader bindings as nested blocks.

| Type | Markup |
|---|---|
| eyebrow | a small `p` |
| pullquote | a `blockquote` |
| toc | a `nav` of lists nested by level, each entry a `#anchor` link; entries past `depth` are left out |
| steps | an `ol`, a step's title in `strong` above its nested blocks |
| expandable | a `details`, open when `open` is true |
| tabs | one `details` per tab, grouped by block position. One opens at a time, starting with the first. |
| gallery | a `figure` holding a list of figures, then its caption |
| card | an `article` with title, body, media and action in reading order |
| columns | a responsive grid of groups of nested blocks in authored order |
| media | a figure using the image source, alt and caption, or a standalone caption |
| table | a native table with column and row header scopes where specified |

A nested block is drawn by `blockHtml` too, marked `data-agility-child`, never `data-block`, and nesting stops at six
levels. A part with no words and nothing nested is left out; a block left with nothing draws an empty cell.

## Waiting for the owner

Every ledger, each conversion's and each preview's included, reports `signoff: { status: 'unsigned', signer: 'owner' }`,
and `ledgerSignoff()` reports 0 of 30 signed. No code signs for the owner. To meet the criterion, the owner:

1. confirms or swaps the 30 types;
2. reads each type's ledger (`typeLedger(type)`) and accepts its drops;
3. records the sign-off, after which a lead marks the criterion met.

Turn-into between catalog types also needs Barkpark's `Patch` to accept the same contracts (seam 2). Until it does,
the server may refuse a conversion this editor plans.

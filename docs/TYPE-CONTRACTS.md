# Type contracts and loss ledgers

M5's first criterion: contracts exist for the 30 most-used types, with signed loss ledgers. This page says what is in
the code, and what is still the owner's to sign. The criterion stays unmet in `docs/roadmap.json` until then.

```
src/model/type-contracts.js   30 contracts: role, fields, binding modes, suggested targets
        │
        ├─► src/model/contracts.js     planTurnInto plans any two catalog types; the editor's turn-into palette is 8 of them
        │      └─► src/ops/turn-into.js   the op is refused unless its drops match the plan; its undo restores any catalog type
        │
        └─► src/model/loss-ledger.js   one ledger per declared conversion
               └─► src/core/shell-commands.js   the turn-into preview carries the ledger before the author confirms
```

## What a ledger says

For a conversion from one type to another, copying each field to the same path:

- `kept`: declared fields both types have. They come back on a round trip.
- `dropped`: declared fields the target does not have.
- `bindingModes.kept` and `bindingModes.dropped`: the same for a field binding's mode.
- `roundTrip.exact`: true only when nothing, binding modes included, is dropped.

A stored block can hold more than its contract declares. `planTurnInto` lists every such field in the op's `drops`, so
the ledger is the contract's promise and `drops` is the exact list for one block.

## How the 30 were chosen

No usage numbers exist yet, so "most-used" is not measured. The list is:

- the 21 types the editor already reads or names: action, button, callout, card, cards, divider, embed, figure,
  form, heading, hero, image, link, list, media, paragraph, quote, rich-text, table, text, video;
- gallery and code, which the coverage table names for M5;
- 7 PortableDoc block types: columns, eyebrow, expandable, pullquote, steps, tabs, toc.

Fields follow the editor's own blocks and PortableDoc's `spec/blocks.schema.json`. The eight palette types keep their
M1 fields unchanged.

## Waiting for the owner

Every ledger reports `signoff: { status: 'unsigned', signer: 'owner' }`, and `ledgerSignoff()` reports 0 of 30
signed. No code signs for the owner. To meet the criterion, the owner:

1. confirms or swaps the 30 types;
2. reads each type's ledger (`typeLedger(type)`) and accepts its drops;
3. records the sign-off, after which a lead marks the criterion met.

Turn-into between catalog types also needs Barkpark's `Patch` to accept the same contracts (seam 2). Until it does,
the server may refuse a conversion this editor plans.

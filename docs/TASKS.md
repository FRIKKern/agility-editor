# Task map

## Editor and surfaces

- In `src/`, import leftwards only. The order is model ← ops ← history ← geometry ← core ← canvas ← chrome ← element. Keep model through core DOM-free.
- For Web, Email or TUI, [decision 0008](decisions/0008-universal-block-and-graceful-surface-translation.md) requires a deterministic, reversible checkpoint that preserves reading order and field bindings before creative refinement. Follow the same block and field binding from Web through [shared display](../src/model/bound-display.js) to [Email](../src/ops/mail-render.js) and [TUI](../src/ops/tui-transform.js).
- Rule 7 requires a separate PR for independent grader changes in `judge/`. Keep them out of any `src/` PR.
- [SEAMS](SEAMS.md) governs layout, edits, proof, embedding and agent controls. Changes are additive only. For chrome, use [roles, names and state](decisions/0007-ui-sdk-is-the-agent-contract.md). See [journeys](JOURNEYS.md) and [decisions](decisions/). Generated pages identify themselves at the top.

## Proof and ports

- See [TYPE-1 line length](TYPE-1.md) for the measured text, the method and the limits of the 80-grapheme rule.
- `feel/` holds laws, plants, corpus and signed captures. Check [owner sign-off](m2-3-signoff-evidence.md) for the limits of approval. The independent grader in `judge/` owns proof bundles, replays and mutations.
- [The runner](../scripts/check.mjs) discovers [checks](../scripts/checks/) and runs each on the tree and its plant. For Rule 7, supply the PR diff as CI does in [the plan job](../.github/workflows/pr.yml). Without a diff, only the plant exercises that rule.

  ```sh
  paths=$(mktemp) && git diff --no-renames --name-only -z origin/main...HEAD > "$paths" &&
    AGILITY_PR_PATHS="$paths" node scripts/check.mjs pr-scope
  ```

- `fe/` indexes Fluid Editor ids at a pinned SHA. Use [the index](../fe/index.json) for ports. One [NOTICE](../NOTICE) clause covers all ports. See checks `no-third-party`, `provenance` and `pins`.
- Follow [review and proof rules](../CONTRIBUTING.md). Report security problems [privately](../SECURITY.md).

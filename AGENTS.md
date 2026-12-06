# Agents: where things live

| Path | What |
|---|---|
| `src/` | the editor, layered: model ← ops ← history ← geometry ← core ← canvas ← chrome ← element (imports go leftwards only) |
| `feel/` | the feel laws, their planted defects, corpus and signed captures |
| `judge/` | the separate grader: proof bundle, replays, mutation suite |
| `fe/` | Fluid Editor ids at a pinned sha (ids only, no recorded content) |
| `scripts/check.mjs` | runs every check in `scripts/checks/`, each against the tree and its plant |
| `docs/` | seams, embed contract, journeys, decisions (generated pages say so at the top) |

## Rules

1. One behaviour per PR. `node scripts/check.mjs` and `node --test` pass before you push; CI's `gate` is the proof.
2. Every check has a plant in `scripts/checks/<name>/plant/` that it must fail. A check that cannot fail does not merge.
3. An empty input fails. A check that may legitimately read nothing declares `emptyOk` with its reason.
4. No third-party material: no recorded ids, captured markup or CSS, traces or findings from Fluid Editor's oracle.
   Cite them by id (`FE:T0009`). `no-third-party` enforces this.
5. A file ported from Fluid Editor starts with `// Ported from fluid-editor@<sha> <path>` and the path is in
   `fe/index.json`. NOTICE's one clause covers every port; never edit NOTICE. `provenance` enforces this.
6. Pins only: exact versions or hashed tarballs (`pins`).
7. The judge is graded separately: a PR does not touch both `judge/` and `src/`.
8. Never commit a result file. Counts are recomputed in CI; browser results live in proof bundles.
9. Laws, known misses, coverage rows, ratchet ceilings and decisions are changed by the lead only.
10. Public text: no personal names, emails, hosts, local paths or spend numbers.

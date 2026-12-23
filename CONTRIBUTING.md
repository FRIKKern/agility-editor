# Contributing

Agility is built by people and coding agents together, under one rule: **a change is done when it is proven, and someone who did not make it has checked the proof.**

```
pick a task ─► write the check first ─► plant its defect: the check must fail ─► make it pass
                                                                                   │
    merged ◄── a separate reviewer reads the diff and the proof ◄── PR with proof ◄┘
```

## Words we use

- **Law:** a numbered rule for how the editor must behave or look, with a metric, a threshold, a check and a planted defect.
- **Judge:** the separate grader that renders a page and decides whether it may publish. It returns a **proof bundle** for one exact revision.
- **Publish wall** (planned): a fail-closed gate in Barkpark's core that will refuse to publish without that proof.
- **Journey:** a task a person does in the editor, from start to finish, signed off by someone who did not build it.
- **Seams:** the five shapes other work depends on (the layout format, the edit operations, the proof bundle, the editor's embed contract and the chrome contract agents drive). They change only by adding.
- **Known-miss row:** a written, measured exception that lets a number drop on purpose, with its size.

## The verification core

Five rules hold every change, from a typo fix to the judge itself.

1. **Proven.** A change names what it proves and how: the check that ran, its output, a screenshot for anything visible. "It should work" is not proof. Numbers name their method, their corpus and what they do not prove.
2. **Proof survives the user.** Prefer making a wrong state impossible to author over warning about it. A slot refuses the wrong type; a colour picker refuses a pair below the contrast bar.
3. **A separate grader.** The person or agent who wrote a change does not approve it. The judge is built by someone other than the people who build the layout code it grades, and journeys are signed by someone other than their builder.
4. **One-way doors wait for a person.** Publishing, deleting, sending and anything else that cannot be taken back goes through a fail-closed gate. Agents never open one.
5. **Corrections become checks.** When the owner corrects something, it becomes a written row, then a law or a signed trace, then a gate, so the same mistake cannot come back quietly.

## Planted defects

Every law and every check ships with a *planted defect*: a small, deliberate break, such as a clipped heading, a text colour just under the contrast bar, a skipped heading level or a cropped focal point. The pull request shows the check failing on its plant and passing without it. **A check that cannot fail on its own plant does not merge**, because a check that never fails proves nothing.

An empty input must fail too. A check that passes on zero cases is treated as broken.

## A pull request

- **One idea per pull request.** Small changes are reviewed well; large ones are skimmed.
- **Proof in the body.** Fill in the template: what changed, what proves it, the plant you ran, and what is still not proven.
- **Honest numbers.** If a number got worse, say so in the title. A number that drops does not merge unless a known-miss row with its measured size goes in with it.
- **Predictions first.** When you measure something new, commit your prediction before the run. Report the result with its method and corpus even when the prediction was wrong; a lost bet, written down, is still proof.
- **A fresh reviewer.** Every pull request is reviewed by someone who did not write it, human or agent, before it merges.
- **One gate.** Every pull request runs the same jobs as `main`: checks, tests and typecheck, listed once in `scripts/ci-list.mjs`, each within 15 minutes (a longer job is sharded). A draft runs the checks, the typecheck and the tests near its change, or everything when those can't be told, and can't merge on that: the full run starts when you mark it ready. `gate` is the one required check ([0004](docs/decisions/0004-one-gate.md)). When a pull request's green run tested exactly the files `main` gets, `main` leans on that run instead of running them again ([0011](docs/decisions/0011-main-leans-on-the-same-tree.md)).
- **Merged size.** `gate` measures the pull request merged onto `main` as `main` stood at its last push, and `main` does not have to be up to date to merge. If `main` has moved since and both touch a file near the `size` cap, measure what will land before merging (#409 passed on its own base and landed at 12291 bytes, over 12288):

  ```sh
  t=$(git merge-tree --write-tree origin/main origin/<branch>) && d=$(mktemp -d) && git archive "$t" | tar -x -C "$d" \
    && AGILITY_ROOT="$d" node scripts/check.mjs size
  ```

## Browser tests

CI runs Chrome on Ubuntu, whose sans-serif font is wider than a Mac's, so a layout test can fail on CI only. To see CI's geometry on a Mac, run the test with `CI_FONT=1`: the Chrome harnesses (`openTab` in `src/element/chrome-harness.mjs`, `openChrome` in `src/chrome/chrome-test.mjs`) then give every element but monospace text (`pre`, `code`, `kbd`, `samp`) Verdana once the page's DOM is parsed (`ciFont` in `test-support/chrome-env.mjs`). In #413, Verdana on the page matched CI's 888.75 px exactly. It styles the page's own document. A sandboxed frame, such as the Email preview's, runs as its own target and keeps its fonts.

```sh
CI_FONT=1 node --test src/chrome/mail-frame-layout.test.mjs
```

### Fluid section box law

`node --test scripts/dev-m2-fluid.mjs` runs as its own job on every PR and on `main`, outside the regular test
shards. It shallow-fetches the public commit in `fe/fluid-pin.json` into a temporary directory. For offline runs,
set `FLUID_EDITOR_DIR` to a clean checkout at that exact commit. Never add captures or generated results here.

Like Fluid's `scripts/place-import.mjs`, the proof counts each `fixtures/index.json` row (including repeated files)
and each `DEMO.sections` entry in `app/src/demo-data.js`. Both grids lose their outer gutter tracks before import.
CSS-only boxes and demo shapes use visible placeholders; text and buttons use their words. A grid with no block
placements imports as a blank section and must measure the reader fallback. The proof compares Agility's canvas
and `/live` under the published stylesheet at five widths, not pixels on the original sites or unrelated page laws.

## For coding agents

- Work in your own branch, propose through pull requests, and never push to `main`.
- Agents propose; people decide. Never merge your own pull request, never change a law's threshold to make it pass, and never mark a journey signed.
- Keep public text clean: no personal names, email addresses, hostnames, local paths, machine names or cost figures in code, commits or pull requests.
- If a task turns out bigger than it looked, stop and say so in the pull request instead of widening it.

## Decisions

A decision that changes the format, the five seams or a law gets its own page, numbered and dated. A decision is superseded by a new page, never edited.

## Reporting problems

- **A bug or a gap:** open an issue with the template; it asks for what you did, what you expected and what you saw.
- **Something feels off:** that counts. Say what you did and what felt wrong; a feel report can become a law.
- **A security problem:** do not open an issue. See [SECURITY.md](SECURITY.md).

By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md).

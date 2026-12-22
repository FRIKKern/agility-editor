# Handover: #978, and #958 after it

Written 22 December 2026. #978's head is `77fc95524bcd8da906b2b889175b511df366c855`; its full CI run is 51023558014.

| Branch | Holds |
|---|---|
| `typing-during-save` | #978. Every push starts the full run. |
| `typing-during-save-wip` | The same commit. A push starts nothing: save here often. |
| `rich-canvas-trial` | #978's files, a small trial workflow and this page. **Every push starts the trial**, unless the commit message has `[skip ci]`. |
| `feat/rich-canvas-italic-link` | #958 at `ef9238c7`, untouched. "Typing during a save" is still in it. |

## The rule, and where it lives

**During a save of this page the author's steps are taken at once and in order, and the next save takes them.** No queue. The full rules are in `docs/TEXT-OWNER.md`, the faults that are left in `docs/FAULTS.md`.

- `src/chrome/save-lock.js`: two marks. `readonly` is only the host's. `draft-saving` is the page's own: `save` while an edit is stored, `load` while the page is replaced. `el.readOnly` is true for both. `locked(el)` asks whether steps are refused; use it, not `readOnly`, before you refuse one.
- `src/chrome/standalone-shell.js`, `save()`: `more` is the page after the last step taken during the save, and the next save sends exactly that. `history.page()` is a number that changes when the page is replaced; an answer to an older one is dropped.
- `src/chrome/standalone-history.js`: Undo is kept as it was when the save was sent. Someone else's edit waits while the author writes on the canvas or in a panel field.
- `src/canvas/composing.js`: a redraw waits until a composed letter is finished.
- `src/element/controller.js` and `canvas-input.js`: an answer doesn't cancel a move by key, and opening a text finishes the move first.

## Traps

- **The bar is redrawn when an attribute changes.** With `readonly` no longer switched by a save, Undo stayed off after a reload. `el.readOnly = false` must stay after `history.load`. Only Chrome found it; a test without a browser holds it now.
- Don't store `el.section` when an answer comes: it can hold a move that isn't dropped yet. Store `more.section`.
- Don't say "Saved." while a text is open.
- In the tests without a browser, a page that failed keeps its leave warning and can fail the cases after it. On main's code, run the app cases alone (`--test-name-pattern="an app"`): 3 of 36 fail, not the 24 that a whole run shows.
- Several files are close to 12,288 bytes, and 12 imports is the most. `npm run check` says so.

## Running the tests in CI

- **All of it:** push `typing-during-save`. The shared cases are the job `who owns the words`.
- **A part:** put #978's files and `.github/workflows/rich-canvas-trial.yml` in one commit on `rich-canvas-trial`, and push. It runs this branch and main's `src/` side by side, and the neighbouring Chrome tests. To add the shared cases: `node scripts/text-owner.mjs --known`, with `--only "<pattern>"` for some of them.
- At most 4 hosted jobs at once. Never rerun a red job to get it green.

## Measured, in Chrome in hosted CI

| Where | What | Main | Here |
|---|---|---|---|
| Run 51015939927 | Letters lost of 34, own page, six speeds | 21, 17, 0, 27, 23, 22 | 0 in all six |
| Run 51020468694 | The slow-save cases on the own page | 14 of 19 red | 0 of 19 red |
| The same | The slow-save cases in an app | 0 of 19 red | 0 of 19 red |
| The same | 69 neighbouring cases | not run | 4 red, all the Undo fault above, fixed after that run |
| The lead's run, on `6a8e84c9` | The shared cases, 51 | 19 red | 0 red |

Not measured before run 51023558014: the Undo fix in Chrome, the four shared cases for a move by key, and the full suite.

## Left for #978

1. Read run 51023558014. Fix a real fault with a red test first.
2. The independent review. Answer each finding as confirmed, partly or rejected, with proof.
3. Nothing more is added to #978. The author doesn't merge it.
4. The shared tests' own branch still has the two move cases in `text-owner-boxes.mjs`. Here they are in `text-owner-moves.mjs`. Take them out of the first when the branches meet, or the runner stops because two cases share a name.

Not checked: Retry pressed in the middle of a move by key, other browsers, a real phone, a real Barkpark server, a real input method.

## #958, when #978 is in main

1. **Out:** revert `ef9238c7`, `097fe18f` and `eb88542f`, in that order. Tried without a checkout: no conflicts. `src/element/write-on.js` goes with them. No rebase, no force-push.
2. **Merge main.** After those reverts, three files conflict:
   - `scripts/ci-list.mjs`: keep both sides' jobs.
   - `src/chrome/paragraph-editor.js`: keep both imports.
   - `src/element/canvas-input.js`: finish the move first, as #978 does, and then call `open` with #958's extra arguments.
   After it, `standalone-shell.js` (12,318) and `controller.js` (12,305) are over the size limit.
3. **Look at by hand, since git won't tell:** the rich box must follow the same rules. It uses `locked`, not `readOnly`. An answer or a redraw doesn't close it, also in the middle of a composed letter (`markComposing` is only called for the plain box, in `src/canvas/text-edit.js`; the rich box is `src/canvas/rich-text.js`). Someone else's edit waits for it (`WRITING` in `standalone-history.js` finds it by its slot, `agility-text`; not tried with this box). Then run the shared cases with the rich box open.
4. **PR text:** take out "Typing during a save" and its table. It no longer waits for #956, which won't be merged. Then one review, of the rest and of the merge.
5. **Waits for the published Barkpark package and its owner's yes:** pin the package in place of the temporary file. Remove the fetching script and the temporary CI jobs, and move their cases into the ordinary tests. Make the TODO case (no box over a link) an ordinary one, and drop the line that hides that box if it isn't needed. #958 stays a draft until then. Never switch off a red case, and never count a waiting one as passed.
6. **Afterwards, each on its own:** the new editor in `mountAgilityEditor`, bold, and the link field under 640 px.

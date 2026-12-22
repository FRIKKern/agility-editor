# Handover: #978, and #958 after it

Written 22 December 2026. #978's head is `86338b808ca390447c1e20a0565d1cb2ce3a171f`, with main at `27caa4ef` merged in. Its full run is 51029874020. The run before, 51023558014, was on `77fc9552`. It was red only in 11 older tests. The 11 tests expected steps to wait for a save or used a stand-in without the new mark, and are corrected in this head. Review 1's one fault, "Saved." said while a box held changes, is fixed here too.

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
- Don't say "Saved." while anything holds changes. There is one answer, `HOLDS_CHANGES`, which `src/element/standalone-leave.js` gives and `standalone-save-state.js` asks.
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
| Run 51023558014, on `77fc9552` | The shared cases, 55 | not run | 0 red |

Not in Chrome before the full run on this head: the fix for "Saved.".

## Left for #978

1. Read the full run on this head. Fix a real fault with a red test first.
2. Both reviews are done. The second says merge after CI. The merge is set for exactly this head and happens by itself when the run is green, so don't push to `typing-during-save`.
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

## Two faults in #958 to fix before it is merged

An ordinary author's trial hit both, 5 of 5 times. Neither is on main. Nothing has been built for them. What follows is read from the code at `ef9238c7`, not tried. Write a red Chrome test first for each.

**A. After several paragraphs are pasted into a paragraph that was there, the next block lands after the first of them.**
- Where: `src/element/canvas-writing.js:131`. When the box is left without Enter, `applyText(ops, step)` runs without `after`, so the first paragraph stays chosen. `:148-149` do choose `next`, but only after Enter or in a new paragraph.
- Likely fix: when paragraphs were added (`more.length`) and this block is still the only one chosen, pass `after: [next], focus: false` there too. If the author has pressed another block, that choice must stand.
- Test: paste three paragraphs, leave the box by "+ Block" itself, by Escape and by a press outside, and add a block each time. "+ Block" may read the choice before the box has closed: `finish` runs in a microtask after the blur (`rich-text.js:214-221`), and `palette-mount.js:153` reads `selected`. Also: one Undo takes back the whole paste, and the same during a slow save.

**B. Words are chosen, the author copies something in another tab, comes back and pastes: the old words stay at the end instead of being replaced.**
- The cause isn't known. Pasted text in front of the old words suggests that the choice had shrunk to its start before the paste.
- Look first at what is there on the way out and back. Log `document.hasFocus()`, `box.isConnected`, `box.state().selection` and the page's own selection at `blur`, `focusout`, `visibilitychange`, `focus` and just before `paste`. That tells these apart:
  1. The box was closed or made anew. `left` (`rich-text.js:214-221`) keeps it only if `document.hasFocus()` is already false in the microtask after the blur. A redraw while the author was away can also remake it.
  2. The box is the same, but its choice is gone. Then something set it again on the way back: `focusSelection` and `placeCaret` (`:229-231`), or the shared editor's own focus handling.
- Try the same steps with the shared editor alone, without Agility. If it fails there too, it is Barkpark's fault to fix: no workaround here.
- Test: with the page really in the background (a second tab brought to the front), not only a `blur` event. Paste over chosen words in the middle of a paragraph, over all of it, and over words in italic and in a link.

## For part D, with fault 20

- **Two pictures read at the same time:** the first that finishes takes the mark away while the second is still being read, so leaving doesn't ask and "Saved." can be said (`src/chrome/block-inspector-image.js:64-68`, the `data-agility-unsaved` mark). Count the readings, and take the mark away with the last. Solve it together with fault 20 in `docs/FAULTS.md`. Test: choose two pictures, let the first finish, and check the leave warning and "Saved." before the second does.

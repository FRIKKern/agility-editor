# Where the code breaks the rules for the author's words

Beside [TEXT-OWNER.md](TEXT-OWNER.md), which says what must be true. The list only shrinks: a fault goes when it is fixed and its case is green.

Main is `ab6524df`. "Typing branch" is `typing-during-save-wip` at `8fb0116c`, unless something else is said. The lines are read from the code; the tests show which faults are real (`test-support/text-owner-today/`). The letter shows the order for building: **A** #978, **B** size and "Edit paragraph", **C** kept Undo, **D** "Saved", leaving, Copy and Load, **E** a lost answer.

| # | | What happens | Rule | Main | Typing branch |
|---|---|---|---|---|---|
| 1 | A | Letters typed during a save are dropped when the next Enter comes before the answer. | 1 | `text-edit.js:123-126`, `canvas-writing.js:104-107`, `standalone-shell.js:171` | fixed |
| 2 | A | Undo during a save waits, and can then take back something newer. | 1, 6 | `move-writes.js:30-34, 130` | fixed for saves |
| 3 | B | The "Edit paragraph" form stands inside the canvas, and **every** redraw wipes it with its words: a new window size, Wide/Compact, Undo in the bar, any other step. The email preview leaves the form open, unapplied. | 3 | `paragraph-editor.js:117, 139`, `grid.js:173`, `viewport-mount.js:94-97`, `fit-frame.js:26` | same |
| 4 | B | Choosing another block closes that form and throws its words away without a word. | 3 | `paragraph-editor.js:140` | same |
| 5 | B | A new window size closes an open canvas text in the middle of a word. With a panel field open the words stay, but the layout doesn't wait. | 3 | `viewport-mount.js:94-97`, `grid.js:98-107` | same |
| 6 | C | Undo steps kept for a reload are matched by revision number alone, so Undo can write another page's words into this one. | 4, 6 | `standalone-history-store.js:95, 108, 138` | same |
| 7 | C | Steps are also set aside for Reset, Load and saves that were refused. After a reload the page can then say it was changed elsewhere when it wasn't. | 5 | `standalone-history.js:48`, `standalone-history-store.js:143-147` | same |
| 8 | D | Unapplied Layout numbers: an invalid one stops counting when the field is left. In an app they never count. | 5 | `standalone-leave.js:22-23, 42`, `place-inspector.js:103-117`, `open-words.js:9-11` | same |
| 9 | D | After a save that was surely not stored (422, 413, too large) and Undo back to the server's version, or after a 409 and Undo back to the version the author last had confirmed, leaving still asks. | 5 | `standalone-save-state.js:131` | same |
| 10 | D | In the Paper app, Undo after someone else's version (412) says "Saved" for the old one. | 5 | `examples/paper-consumer/app.js:89-92` | same |
| 11 | D | In an app, a save that was stored but stopped just after can count as nothing to save. | 5 | `sdk.js:134, 142` | same |
| 12 | D | A box counts as unsaved after it is typed back to what it was. | 5 | `open-words.js:41-45` | same |
| 13 | E | When the answer is lost after the server stored the page, the next save meets the author's own version, and the page blames someone else. | 7 | `standalone-shell.js:141-157`, `standalone-save-state.js:30, 138-141`, `barkpark-draft.js:76-89`, `sdk.js:132-143` | same |
| 14 | A, B | An agent's step closes an open box, and its words are dropped with only a spoken note. | 3 | `controller.js:188-195`, `canvas-writing.js:90, 101`, `text-edit.js:132-144` | fixed for canvas text, not for the form or panel fields (`standalone-history.js:81`) |
| 15 | D | Copy my edit leaves out every formatted paragraph and all open boxes. Load doesn't ask when only a box is unsaved. Together they lose the words. | 4, 7 | `standalone-conflict.js:21-33, 89, 104, 120-125` | same |
| 16 | B | Someone else's version moves the caret out of the "Edit paragraph" form or a panel field. | 2, 3 | `standalone-conflict.js:153`, out of a canvas text too | canvas text fixed, the rest the same (`:151, 154`) |
| 17 | D | The Paper app goes on sending saves after a 412. | 7 | `examples/paper-consumer/app.js:135-136, 157, 166-169` | same |
| 18 | B | Escape while a letter is being composed in the "Edit paragraph" form closes it and drops all its words. A redraw can also end a canvas text in the middle of a letter. | 3 | `paragraph-editor.js:103-107`, `text-edit.js:215-221` | same |
| 19 | B | Undo writes over words in an open panel field, and kept words for a block that Undo changed come back later. | 6 | `block-inspector.js:165-167, 183, 223-229` | same |
| 20 | D | A picture that is still being read is dropped without a word when another block is chosen, and can land in a block with the same id in a new page. Both are seen in Chrome. | 4 | `block-inspector-image.js:61-71` | same |
| 21 | B | When a save's answer changes a field's name or title, the canvas is redrawn, and that can close an open box. | 2, 3 | `host-attrs.js:17`, `history-view.js:87-88` | same, when nothing newer waits |
| 22 | A | A `readOnly` set during a save is ignored until the answer, and lifted by it. Only where Agility's own page does the saving; an app that saves by itself is not affected. | host's row | lifted (`standalone-shell.js:87`) | ignored and lifted (`save-lock.js:5`, `standalone-shell.js:89-90`) |
| 23 | D | `readOnly` from a host is announced only when the author tries to finish the box, and in panel fields the leave warning goes. Seen in Chrome, for a text on Agility's own page and in an app, and for a panel field. | host's row, 5 | `bp-agility.js:110-120`, `paragraph-editor.js:98-99`, `standalone-leave.js:9, 22` | same |
| 24 | D | If the page can't be drawn after a step, the step is in the page, but nobody is told to save it. Seen in Chrome, on Agility's own page and in an app. | 7 | `controller.js:114-126` | same |
| 25 | A | A save starting or ending cancels a move by key that is under way. Seen in Chrome: a held move sideways in an app, and a block lifted with Space on Agility's own page. | 2 | `bp-agility.js:110-116` (start), `controller.js:219-224` (end) | start: same; end: fixed on the page |
| 26 | B | Compact, a width or Undo in the bar, pressed with a text or a panel field open, does nothing on Agility's own page. The press applies the words, the save that starts removes a line above the bar, the bar moves about 48 px, and the release lands beside the button. | 3 | seen in Chrome; `standalone-save-state.js:107-110` shows the line | same |

These are in open work, not in main: queued Undo or a move landing on newer words (#958 at `ef9238c7`), queued keys landing in the wrong block or page (#966), and queued field words that survive Load and Undo (#971). Rules 1, 4 and 6 forbid all three. **With rule 1 in place, none of them needs a queue.**

`save-findings.js:84-88` (Go to a block where the field can't be edited) and `viewport-mount.js:90, 213` (a host's `frame` is overwritten) are real, but they are not about who owns the words. They get a case in the tests, not a rule here.

## Wanted, not a fault

| | What is wanted |
|---|---|
| D, after the leave warning | "Saving…" that never ends says after a while that the save isn't confirmed, and that the words are still on the page. |

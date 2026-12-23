# Where the code breaks the rules for the author's words

Beside [TEXT-OWNER.md](TEXT-OWNER.md), which says what must be true. The list only shrinks: a fault goes when it is fixed and its case is green.

The places are in `ab6524df`, unless something else is said. The places are read from the code; the tests show which faults are real, and `test-support/text-owner-today/` lists them. The letter shows the order for building: **B** size and "Edit paragraph", **C** kept Undo, **D** "Saved", leaving, Copy and Load, **E** a lost answer.

| # | | What happens | Rule | Where |
|---|---|---|---|---|
| 3 | B | The "Edit paragraph" form stands inside the canvas, and **every** redraw wipes it with its words: a new window size, Wide/Compact, Undo in the bar, any other step. The email preview and Test text leave the form open, unapplied; under Test text it is out of reach. | 3 | `paragraph-editor.js:117, 139`, `grid.js:173`, `viewport-mount.js:94-97`, `fit-frame.js:26` |
| 4 | B | Choosing another block closes that form and throws its words away without a word. | 3 | `paragraph-editor.js:140` |
| 5 | B | A new window size with a panel field open keeps the words, but the layout doesn't wait for the field. | 3 | `viewport-mount.js:94-97` |
| 6 | C | Undo steps kept for a reload are matched by revision number alone, so Undo can write another page's words into this one. | 4, 6 | `standalone-history-store.js:95, 108, 138` |
| 7 | C | Steps are also set aside for Reset, Load and saves that were refused. After a reload the page can then say it was changed elsewhere when it wasn't. | 5 | `standalone-history.js:48`, `standalone-history-store.js:143-147` |
| 8 | D | Unapplied Layout numbers: an invalid one stops counting when the field is left. In an app they never count. | 5 | `standalone-leave.js:22-23, 42`, `place-inspector.js:103-117`, `open-words.js:9-11` |
| 9 | D | After a save that was surely not stored (422, 413, too large) and Undo back to the server's version, or after a 409 and Undo back to the version the author last had confirmed, leaving still asks. | 5 | `standalone-save-state.js:131` |
| 10 | D | In the Paper app, Undo after someone else's version (412) says "Saved" for the old one. | 5 | `examples/paper-consumer/app.js:89-92` |
| 12 | D | A box counts as unsaved after it is typed back to what it was. | 5 | `open-words.js:41-45` |
| 13 | E | When the answer is lost after the server stored the page, the next save meets the author's own version, and the page blames someone else. On Agility's own page Reset and Undo reset know the author's own save again; the next save doesn't. | 7 | `standalone-shell.js:141-157`, `standalone-save-state.js:30, 138-141`, `barkpark-draft.js:76-89`, `sdk.js:132-143` |
| 14 | B | An agent's step closes an open "Edit paragraph" form, and its words are dropped with only a spoken note. | 3 | `controller.js:188-195`, `standalone-history.js` |
| 15 | D | Copy my edit leaves out an open "Edit paragraph" form and fields that can't be applied, and says so. | 4, 7 | `standalone-conflict.js` |
| 16 | B | Someone else's version moves the caret out of the "Edit paragraph" form or a panel field. | 2, 3 | `standalone-conflict.js:151, 154` |
| 17 | D | The Paper app goes on sending saves after a 412. | 7 | `examples/paper-consumer/app.js:135-136, 157, 166-169` |
| 18 | B | Escape while a letter is being composed in the "Edit paragraph" form closes it and drops all its words. | 3 | `paragraph-editor.js:103-107` |
| 19 | B | Undo writes over words in an open panel field, and kept words for a block that Undo changed come back later. | 6 | `block-inspector.js:165-167, 183, 223-229` |
| 23 | D | `readOnly` from a host is announced only when the author tries to finish the box, and for words in a panel field the leave warning goes once the author has left the field. Seen in Chrome. | host's row, 5 | `bp-agility.js:110-120`, `paragraph-editor.js:98-99`, `standalone-leave.js:9, 22` |
| 24 | D | If the page can't be drawn after a step, the step is in the page, but nobody is told to save it. Seen in Chrome, on Agility's own page and in an app. | 7 | `controller.js:114-126` |
| 27 | E | In the Paper app, a save’s answer is lost before the page is stored, and somebody else then publishes the page. Press Save, and undo everything while the page is being read. The message still says “Save again to go on in a new draft”, and leaving asks, although nothing is left to save. Nothing is lost: Save then only reads the page, and says “No changes”. Tried in `9be8bd82` with a stand-in for Barkpark; it has no case in the tests yet. | 5 | `examples/paper-consumer/app.js:158`, `sdk.js:156` |
| 28 | E | On Agility's own page, a Reset or Undo reset gets no answer. You write on, and the page is read before the save is sent. If the Reset is stored just then, between the two, the page blames someone else. The words stay, leaving asks, and Copy is offered. Tried in `fb2713bd` with a stand-in server; it has no case in the tests yet. | 7 | `standalone-request.js`, `send` |
| 29 | B | In an app that takes its time to say yes to a step (`accept`), the author changes a text and presses Enter, Cmd+Enter or Escape. The text stays open until the answer comes, but takes no letters: what is typed meanwhile goes nowhere, and nobody says so. | 1, 3 | `text-edit.js`, `finish` |
| 30 | B | Somebody else puts in a paragraph, and the author opens it. Undo then takes the paragraph away, and the next letter goes nowhere without a word. | 6 | `back-to-text.js`, `places` |
| 31 | B | Somebody else deletes the text the author is writing in. The words that were dropped are named, but the next letter goes nowhere without a word. | 3 | `text-edit.js`, `finish` |
| 32 | B | An app that takes its time to say yes to a step (`accept`) has an Undo on its way just as the author begins a composed letter. The text closes, and that one letter goes without a word. | 3, 6 | `end-text.js`, `kept-text.js` |

These are in open work, not in main: queued Undo or a move landing on newer words (#958 at `ef9238c7`), queued keys landing in the wrong block or page (#966), and queued field words that survive Load and Undo (#971). Rules 1, 4 and 6 forbid all three. **With rule 1 in place, none of them needs a queue.**

`save-findings.js:84-88` (Go to a block where the field can't be edited) and `viewport-mount.js:90, 213` (a host's `frame` is overwritten) are real, but they are not about who owns the words. They get a case in the tests, not a rule here.

## Wanted, not a fault

| | What is wanted |
|---|---|
| D, after the leave warning | "Saving…" that never ends says after a while that the save isn't confirmed, and that the words are still on the page. |

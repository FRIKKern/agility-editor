# Where the code breaks the rules for the author's words

Beside [TEXT-OWNER.md](TEXT-OWNER.md), which says what must be true. The list only shrinks: a fault goes when it is fixed and its case is green.

The places are in `ab6524df`, unless something else is said. The places are read from the code; the tests show which faults are real, and `test-support/text-owner-today/` lists them. The letter shows the order for building: **B** size and "Edit paragraph", **D** "Saved", leaving, Copy and Load, **E** a lost answer.

| # | | What happens | Rule | Where |
|---|---|---|---|---|
| 5 | B | A new window size with a panel field open keeps the words, but the layout doesn't wait for the field. | 3 | `viewport-mount.js:94-97` |
| 8 | D | Unapplied Layout numbers: an invalid one stops counting when the field is left. In an app they never count. | 5 | `standalone-leave.js:22-23, 42`, `place-inspector.js:103-117`, `open-words.js:9-11` |
| 9 | D | After a save that was surely not stored (422, 413, too large) and Undo back to the server's version, or after a 409 and Undo back to the version the author last had confirmed, leaving still asks. | 5 | `standalone-save-state.js:131` |
| 10 | D | In the Paper app, Undo after someone else's version (412) says "Saved" for the old one. | 5 | `examples/paper-consumer/app.js:89-92` |
| 12 | D | A box counts as unsaved after it is typed back to what it was. | 5 | `open-words.js:41-45` |
| 13 | E | When the answer is lost after the server stored the page, the next save meets the author's own version, and the page blames someone else. On Agility's own page Reset and Undo reset know the author's own save again; the next save doesn't. | 7 | `standalone-shell.js:141-157`, `standalone-save-state.js:30, 138-141`, `barkpark-draft.js:76-89`, `sdk.js:132-143` |
| 15 | D | Copy my edit leaves out an open "Edit paragraph" form and fields that can't be applied, and says so. | 4, 7 | `standalone-conflict.js` |
| 17 | D | The Paper app goes on sending saves after a 412. | 7 | `examples/paper-consumer/app.js:135-136, 157, 166-169` |
| 19 | B | A half-written “Field name” in Details goes without a word when the author presses Undo. What the panel's other fields still lose is in 31, 32 and 33. | 6 | `binding-panel.js` |
| 31 | B | Words in a panel field that can't be applied yet, because another field of the block has a mistake, go without a word when the author changes the same words in the text on the page. One case: a bad Link target, new words in Heading, and then a letter in the heading itself. The words in Heading are gone. The same goes for a button's label and a picture's caption. Seen in Chrome. | 3 | `block-inspector.js`, `sync` |
| 32 | B | An agent or the app changes a block while words in the panel's fields for it aren't applied. A new value for the same field takes the place of the author's words. In a list or a form the rows are made anew, and the author's words in them go, also if another block was chosen meanwhile. Nobody says so, and for a list leaving doesn't ask. | 3, 5 | `block-inspector.js`, `sync`; `list-inspector.js`; `form-inspector.js` |
| 33 | B | The host sets `readOnly` while words in a list or a form in the panel aren't applied, and the author chooses another block. When the page is open again and the author comes back, the words are gone, and nobody says so. | host's row, 3 | `list-inspector.js` and `form-inspector.js`, `read` |
| 23 | D | `readOnly` from a host is announced only when the author tries to finish the box, and for words in a panel field the leave warning goes once the author has left the field. Seen in Chrome. | host's row, 5 | `bp-agility.js:110-120`, `paragraph-editor.js:98-99`, `standalone-leave.js:9, 22` |
| 24 | D | If the page can't be drawn after a step, the step is in the page, but nobody is told to save it. Seen in Chrome, on Agility's own page and in an app. | 7 | `controller.js:114-126` |
| 27 | E | In the Paper app, a save’s answer is lost before the page is stored, and somebody else then publishes the page. Press Save, and undo everything while the page is being read. The message still says “Save again to go on in a new draft”, and leaving asks, although nothing is left to save. Nothing is lost: Save then only reads the page, and says “No changes”. Tried in `9be8bd82` with a stand-in for Barkpark; it has no case in the tests yet. | 5 | `examples/paper-consumer/app.js:158`, `sdk.js:156` |
| 28 | E | On Agility's own page, a Reset or Undo reset gets no answer. You write on, and the page is read before the save is sent. If the Reset is stored just then, between the two, the page blames someone else. The words stay, leaving asks, and Copy is offered. Tried in `fb2713bd` with a stand-in server; it has no case in the tests yet. | 7 | `standalone-request.js`, `send` |
| 29 | B | In an app that takes its time to say yes to a step (`accept`), the author changes a text and presses Enter, Cmd+Enter or Escape. The text stays open until the answer comes, but takes no letters: what is typed meanwhile goes nowhere, and nobody says so. | 1, 3 | `text-edit.js`, `finish` |
| 30 | B | On a phone with text at 200 %, the editor's bar can be out of sight: the Email preview pushes it below the edge of the window, and a page that is scrolled leaves it above. What the bar says is read out, but not seen: for one, that words from "Edit paragraph" replaced somebody else's change. Undo still brings that change back. Seen in Chrome. | 3 | `viewport-mount.js`, `preview-dock.js` |
| 34 | B | Somebody else puts in a paragraph, and the author opens it. Undo then takes the paragraph away, and the next letter goes nowhere without a word. | 6 | `back-to-text.js`, `places` |
| 35 | B | Somebody else deletes the text the author is writing in. The words that were dropped are named, but the next letter goes nowhere without a word. | 3 | `text-edit.js`, `finish` |
| 36 | B | An app that takes its time to say yes to a step (`accept`) has an Undo on its way just as the author begins a composed letter. When the letter is done the text closes, and the letter is stored together with the words the Undo took back, so the Undo is gone again without a word. | 3, 6 | `end-text.js`, `kept-text.js` |
| 37 | D | Somebody else formats the text the author is writing in, so that it can't be written on the canvas any more. Finishing it is refused, and the author is told to press Esc to retry, which can't succeed. The words stay in the box, and can be copied. | the open text's own row | `others-words.js`, `commit` |

These are in open work, not in main: queued Undo or a move landing on newer words (#958 at `ef9238c7`), queued keys landing in the wrong block or page (#966), and queued field words that survive Load and Undo (#971). Rules 1, 4 and 6 forbid all three. **With rule 1 in place, none of them needs a queue.**

`save-findings.js:84-88` (Go to a block where the field can't be edited) and `viewport-mount.js:90, 213` (a host's `frame` is overwritten) are real, but they are not about who owns the words. They get a case in the tests, not a rule here.

## Wanted, not a fault

| | What is wanted |
|---|---|
| D, after the leave warning | "Saving…" that never ends says after a while that the save isn't confirmed, and that the words are still on the page. |

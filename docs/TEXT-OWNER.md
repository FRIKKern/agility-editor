# Who owns the author's words

This page says what must be true, whatever the code looks like. It covers Agility's own page and apps that use `mountAgilityEditor`. "Keep" means that main already does it right.

The words move one way: **box → page → server.** They are owned by the last of these the author finished them in.

- **Box:** an open text on the canvas, the "Edit paragraph" form, or a field in the panel. The words are not in the page yet.
- **Page:** the document in the editor. Each finished step is in it, and in Undo.
- **Server:** the stored version. An answer confirms what was sent, and nothing else.

Fields that the host shows around the editor, such as title and slug, belong to the host.

## The rules

1. **During a save of this page, the author's steps are taken at once and in order, and the next save takes them.** "+ Block" may wait for the save, as long as it says so. A host's own `readOnly` is something else: see its row.
2. **Words have one owner at a time.** A save takes a copy of the page, and its answer never changes the page, a box or the caret.
3. **Only the author closes a box.** An answer, a timer, a window that changes size or someone else's step waits until the box is closed. When the author turns to something else, the box is applied as one step first; only Cancel and Escape in the form throw its words away. Nothing closes or applies a box in the middle of a composed letter.
4. **When a page is replaced, everything that belonged to the old one goes with it:** open boxes, kept field words, waiting steps and keys, Undo, and what is still on its way, such as a save's answer or a picture being read. None of it may touch the new page or what is said about it. The author is asked first if words will be lost, and told if something of theirs was dropped.
5. **Leaving asks when the author has something the server hasn't confirmed, and only then.** That is changes in a box, a changed page, a save without an answer, and a save nobody confirmed. **"Saved" is said only when the page on the screen is the confirmed version on the server, and no box holds changes.** So a page can be free to leave without being "Saved".
6. **Undo takes back the last step on this page, whoever made it, and names it.** It never takes a step made after it was pressed, never uses steps from another page, and never writes over words in an open box.
7. **A save that fails loses nothing and overwrites nobody.** The words stay where they are, and the next save sends all of them, unless saving has stopped because of another version. That version is only replaced when the author chooses it.

## Each moment

| Moment | The words are in | Who may change the page | What the author is told | Undo takes back | Caret |
|---|---|---|---|---|---|
| **Writing in a box** | the box | the author, in the page when the box is finished | Nothing about saving. Leaving asks once the box differs from what it opened with. | what was typed in the box, and in a fresh box the last step on the page | where the author put it |
| **A letter is being composed** (Japanese, an accent) | the box | nobody closes or applies the box; Escape and Enter belong to the letter | nothing | as in the box | stays |
| **Saving, no answer yet** | the page. The save has a copy. | the author, at once | "Saving…". Leaving asks. | the last step, at once | does not move |
| **Writing on during a save** | the box, then the page. The next save takes them. | the author | Never "Saved" between two saves that follow each other. | as above, one step for each paragraph | does not move when an answer comes |
| **Surely not stored** (422, 413, 400, 401, 403, 429, too large to send) | the page, and the box if one is open | the author | "Not saved", why, and that the words are still here. Leaving asks. | As normal. Back at the server's version, leaving is free. If the page starts a new save then, it is "not saved" until that one succeeds. | does not move |
| **Not known if it was stored** (5xx, a broken connection, an answer nobody can read) | the page, and the box if one is open | the author | That the save isn't confirmed. Leaving asks until an answer settles it, **also after Undo.** | as normal | does not move |
| **Saving again after that** | the page | the author | If the server has what the lost save sent, the author's own save was stored: nobody else is blamed, and the page as it is now is saved on top. | as normal | does not move |
| **Refused: someone else's version** | the page. The other version is on the server. | the author. Nothing more is sent. | That the page changed elsewhere, until a load, also after Undo; never "Saved". Copy takes everything unsaved: formatted paragraphs, field words and open boxes. Leaving asks while the author has something unsaved. | the last step | Stays in an open box, whichever kind. Otherwise it may go to the message. |
| **No answer at all** | the page | the author | "Saving…" and leaving asks, for as long as it takes | as normal | does not move |
| **Reload** | the server. What was only in a box or the page is gone, and the browser asked first. | nobody until it has loaded | If the kept Undo steps don't belong to this exact page: that Undo starts over. | steps kept for exactly this page, checked by content and not by number alone | the page opens fresh |
| **Load newer version, Reset, Undo reset, another page** | the version the author chose | nobody while it is fetched (keep) | Before: what will be lost, open boxes included. After: what happened. A late answer for the old page says nothing here. | Load: nothing from before. Reset: the reset itself, all of it. | first block, or the same block if it is still there (keep) |
| **Undo and Redo** | the page | the author | the name of the step, and whose it is if it isn't the author's | Exactly one step, at once, also during a save. **In the bar, with changed words in a box:** the box is finished as one step, and that step is taken back, so Redo brings the words again. If it can't be finished, nothing is undone, and the page says why. Kept words for a block that Undo changed are dropped, with a sentence. | at the block the step was in |
| **Another block chosen** | the page: choosing finishes the box, the "Edit paragraph" form too. Words that can't be applied stay kept for that block. | the author | If something couldn't be applied: which block, and why. Leaving asks. | the finished box is one step | in the new block |
| **The window changes size** | where they were | nobody | Nothing. With a box open, the layout waits until it is closed. | not a step | stays, in the same box |
| **The author presses Wide or Compact, a width, or a preview** | the page: an open box is applied first | the author | If the box can't be applied, the view stays, and the page says why. | the applied box is one step; the view is none | on the same block |
| **Leaving the page** | nowhere, if the author says yes | | The browser asks exactly when rule 5 says so. | | |
| **Host sets `readOnly`,** also during a save | the box and the page, as they were | Nobody, from that moment. A save that is under way may be confirmed, and **its end doesn't lift the host's lock.** | that the page can't be edited now, and that the words are still here. They still count as unsaved. | nothing | stays in the box |
| **Host removes the editor** | the host's. It asks `unsaved` first; `destroy()` lets go of everything. | | `unsaved` is true whenever rule 5 says that leaving asks | | |
| **"Edit paragraph", Layout and panel fields** | the form or field until Apply, Enter or Tab. Then the page. | the author | Unapplied changes count as unsaved, valid or not, on Agility's own page and in an app. | each apply is one step | in the form or field |
| **A picture is being read** | the picture belongs to the block and page it was chosen for | the author | It counts as unsaved until it is in. If another block or page is there when it is ready, it isn't put in, and the page says so. | the picture is one step | does not move |
| **Someone else's step arrives by itself** (an agent) | the box, if one is open | It waits until the box is closed. If the author wrote nothing, it goes in then. If they did, their words are sent first, the server refuses them as another version, and the author gets Load and Copy. | that the page changed, when the box closes | the last step, with the name of the one who made it | does not move |
| **The page can't be drawn** | the page. The step is kept, and still saved. | the author | that something went wrong; never "Saved" for a step that wasn't sent | as normal | |

Back and Forward: a page the browser brings back from memory must check its version before anything is saved. A laptop that slept in the middle of a save is "no answer at all"; Copy must still work.

## Where the code breaks this today

Main is `ab6524df`. "Typing branch" is `typing-during-save-wip` at `8fb0116c`, unless something else is said. All of this is read from the code; the tests show which are real. The letter shows the order for building: **A** #978, **B** size and "Edit paragraph", **C** kept Undo, **D** "Saved", leaving, Copy and Load, **E** a lost answer.

| # | | What happens | Rule | Main | Typing branch |
|---|---|---|---|---|---|
| 1 | A | Letters typed during a save are dropped when the next Enter comes before the answer. | 1 | `text-edit.js:123-126`, `canvas-writing.js:104-107`, `standalone-shell.js:171` | fixed |
| 2 | A | Undo during a save waits, and can then take back something newer. | 1, 6 | `move-writes.js:30-34, 130` | fixed for saves |
| 3 | B | The "Edit paragraph" form stands inside the canvas, and **every** redraw wipes it with its words: a new window size, Wide/Compact, Undo in the bar, any other step. | 3 | `paragraph-editor.js:117, 139`, `grid.js:173`, `viewport-mount.js:94-97`, `fit-frame.js:26` | same |
| 4 | B | Choosing another block closes that form and throws its words away without a word. | 3 | `paragraph-editor.js:140` | same |
| 5 | B | A new window size closes an open canvas text in the middle of a word. | 3 | `viewport-mount.js:94-97`, `grid.js:98-107` | same |
| 6 | C | Undo steps kept for a reload are matched by revision number alone, so Undo can write another page's words into this one. | 4, 6 | `standalone-history-store.js:95, 108, 138` | same |
| 7 | C | Steps are also set aside for Reset, Load and saves that were refused. After a reload the page can then say it was changed elsewhere when it wasn't. | 5 | `standalone-history.js:48`, `standalone-history-store.js:143-147` | same |
| 8 | D | Unapplied Layout numbers: an invalid one stops counting when the field is left. In an app they never count. | 5 | `standalone-leave.js:22-23, 42`, `place-inspector.js:103-117`, `open-words.js:9-11` | same |
| 9 | D | After a save that was surely not stored (409, 422, 413, too large) and Undo back to the server's version, leaving still asks. | 5 | `standalone-save-state.js:131` | same |
| 10 | D | In the Paper app, Undo after someone else's version (412) says "Saved" for the old one. | 5 | `examples/paper-consumer/app.js:89-92` | same |
| 11 | D | In an app, a save that was stored but stopped just after can count as nothing to save. | 5 | `sdk.js:134, 142` | same |
| 12 | D | A box counts as unsaved after it is typed back to what it was. | 5 | `open-words.js:41-45` | same |
| 13 | E | When the answer is lost after the server stored the page, the next save meets the author's own version, and the page blames someone else. | 7 | `standalone-shell.js:141-157`, `standalone-save-state.js:30, 138-141`, `barkpark-draft.js:76-89`, `sdk.js:132-143` | same |
| 14 | A, B | An agent's step closes an open box, and its words are dropped with only a spoken note. | 3 | `controller.js:188-195`, `canvas-writing.js:90, 101`, `text-edit.js:132-144` | fixed for canvas text, not for the form or panel fields (`standalone-history.js:81`) |
| 15 | D | Copy my edit leaves out every formatted paragraph and all open boxes. Load doesn't ask when only a box is unsaved. Together they lose the words. | 4, 7 | `standalone-conflict.js:21-33, 89, 103, 117-125` | same |
| 16 | B | Someone else's version moves the caret out of the "Edit paragraph" form or a panel field. | 2, 3 | `standalone-conflict.js:151` | canvas text fixed, the rest the same (`:152`) |
| 17 | D | The Paper app goes on sending saves after a 412. | 7 | `examples/paper-consumer/app.js:154, 157, 166-169` | same |
| 18 | B | Escape while a letter is being composed in the "Edit paragraph" form closes it and drops all its words. A redraw can also end a canvas text in the middle of a letter. | 3 | `paragraph-editor.js:103-107`, `text-edit.js:215-221` | same |
| 19 | B | Undo writes over words in an open panel field, and kept words for a block that Undo changed come back later. | 6 | `block-inspector.js:167, 178, 211-216` | same |
| 20 | D | A picture that is still being read is dropped without a word when another block is chosen, and can land in a block with the same id in a new page. | 4 | `block-inspector-image.js:61-71` | same |
| 21 | B | When a save's answer changes a field's name or title, the canvas is redrawn, and that can close an open box. | 2, 3 | `host-attrs.js:17`, `history-view.js:87-88` | same, when nothing newer waits |
| 22 | A | A `readOnly` set during a save is ignored until the answer, and lifted by it. Only where Agility's own page does the saving; an app that saves by itself is not affected. | host's row | lifted (`standalone-shell.js:87`) | ignored and lifted (`save-lock.js:5`, `standalone-shell.js:90-91`) |
| 23 | D | `readOnly` from a host is announced only when the author tries to finish the box, and in panel fields the leave warning goes. | host's row, 5 | `bp-agility.js:110-120`, `paragraph-editor.js:97`, `standalone-leave.js:22` | same |
| 24 | D | If the page can't be drawn after a step, the step is in the page, but nobody is told to save it. | 7 | `controller.js:114-126` | same |
| 25 | A | A save starting or ending cancels a move by key that is under way. | 2 | `bp-agility.js:111-116` | same |

These are in open work, not in main: queued Undo or a move landing on newer words (#958 at `ef9238c7`), queued keys landing in the wrong block or page (#966), and queued field words that survive Load and Undo (#971). Rules 1, 4 and 6 forbid all three. **With rule 1 in place, none of them needs a queue.**

`save-findings.js:84-88` (Go to a block where the field can't be edited) and `viewport-mount.js:90, 213` (a host's `frame` is overwritten) are real, but they are not about who owns the words. They get a case in the tests, not a rule here.

## Chosen, and what was chosen against

| Question | Chosen | Not chosen |
|---|---|---|
| The window changes size while a box is open | The layout waits until the box is closed. | Changing at once and moving the box along: the caret, the selection and the browser's own Undo are easily lost. |
| Wide, Compact or a preview while a box is open | The box is applied first. | Refusing until the author applies or cancels. |
| Another block chosen while the form is open | The form is applied. | Holding the focus in the form. |
| No answer at all | "Saving…" for as long as it takes. | Giving up after a while and calling it "not saved". |
| Saving again after a lost answer | The server's content is compared with what the lost save sent. | Comparing with the page as it is now, or "may have been saved". |
| Undo when an agent made the last step | It is taken back, by name. | Skipping it to reach the author's own step. |

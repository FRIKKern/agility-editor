# Who owns the author's words

This page says what must be true, whatever the code looks like. It covers Agility's own page and apps that use `mountAgilityEditor`. "Keep" means that main already does it right.

The words move one way: **box → page → server.** They are owned by the last of these the author finished them in.

- **Box:** an open text on the canvas, the "Edit paragraph" form, or a field in the panel. The words are not in the page yet.
- **Page:** the document in the editor. Each finished step is in it, and in Undo.
- **Server:** the stored version. An answer confirms what was sent, and nothing else.

## The rules

1. **During a text save the author's steps are taken at once and in order, and the next save takes them.**
2. **Words have one owner at a time.** A save takes a copy of the page, and its answer never changes the page, a box or the caret.
3. **Only the author closes a box.** An answer, a timer, a new window size or someone else's change waits until the box is closed, or leaves it alone.
4. **When a page is replaced, everything that belonged to the old one goes with it:** open boxes, waiting steps, waiting keys, kept field words and Undo. None of it may land in the new page, and the author is asked first if words will be lost.
5. **"Saved" is said, and leaving is free, exactly when the server has confirmed this page and no box holds changes.** Otherwise the page says what is not saved, and leaving asks first.
6. **Undo takes back the author's last finished step in this page.** It never touches a step made after it was pressed, and never uses steps from another page.
7. **A save that fails loses nothing and overwrites nobody.** The words stay where they are, the next save sends all of them, and another version is only replaced when the author chooses it.

## Each moment

| Moment | The words are in | Who may change the page | What the author is told | Undo takes back | Caret |
|---|---|---|---|---|---|
| **Writing in a box** | the box | the author, in the page when the box is finished | Nothing about saving. Leaving asks first once the box differs from what it opened with. | what was typed in the box, and in a fresh box the step before | where the author put it |
| **Saving, no answer yet** | the page. The save has a copy. | the author, at once (rule 1) | "Saving…". Leaving asks. | the last finished step, at once | does not move |
| **Writing on during a save** | the box, then the page. The next save takes them. | the author | Never "Saved" between two saves that follow each other. | as above, one step for each paragraph | does not move when an answer comes |
| **Save failed** (500, 422, no connection) | the page, and the box if one is open | the author | "Not saved", why, and that the words are still here. Leaving asks. | as normal. If it brings back exactly what the server has, nothing is unsaved. | does not move |
| **Refused: someone else's version** | the page. The other version is on the server. | the author. Nothing is sent. | That the page changed elsewhere, with Load and Copy. It stays until a load, also after Undo. Leaving asks only while the author has something unsaved. | the author's own steps | stays in an open text; otherwise it may go to the message (keep) |
| **Answer lost,** it may have been stored | the page | the author | "Not saved", and leaving asks until an answer settles it, also after Undo | as normal | does not move |
| **No answer at all** | the page | the author | "Saving…" and leaving asks, for as long as it takes | as normal | does not move |
| **Reload** | the server. What was only in a box or the page is gone, and the browser asked first. | nobody until it has loaded | If the Undo steps don't belong to this exact page: that Undo starts over. | steps kept for exactly this page, checked by content and not by number alone | the page opens fresh |
| **Load newer version, Reset, Undo reset** | the version the author chose | nobody while it is fetched (keep) | Before: what will be lost, open boxes included. After: what happened. | Load: nothing from before. Reset: the reset itself, all of it. | first block, or the same block if it is still there (keep) |
| **Undo and Redo** | the page. In a box, the box first. | the author | the name of the step | exactly one step, at once, also during a save | at the block the step was in |
| **Another block chosen** | the page: choosing finishes the box. Words that can't be applied stay kept for that block, and are said to be. | the author | If something couldn't be applied: which block, and why. Leaving asks. | the finished box is one step | in the new block |
| **New window size, Wide/Compact, width, preview** | where they were | nobody: this changes only what is drawn | nothing | not a step in Undo | stays, in the same box |
| **Leaving the page** | nowhere, if the author says yes | | The browser asks exactly when words would be lost (rule 5). | | |
| **Host sets `readOnly`** | the box, if one is open | nobody | that the page can't be edited now, and that the words are still in the box (keep) | nothing | stays in the box |
| **Host removes the editor** | the host's. It asks `unsaved` first; `destroy()` lets go of everything. | | `unsaved` is true whenever rule 5 says so | | |
| **"Edit paragraph", Layout and panel fields** | the form or field until Apply, Enter or Tab. Then the page. | the author | Unapplied changes count as unsaved, valid or not, on Agility's own page and in an app. | each apply is one step | in the form or field |
| **Someone else's step arrives by itself** (an agent) | the box, if one is open | the server's step waits until the box is closed | that the page changed | the author's own last step; theirs has their name | does not move |

## Where the code breaks this today

Main is `ab6524df`. "Typing branch" is `typing-during-save-wip` at `8fb0116c`. All of this is read from the code. Only the lost letters in row 1 are measured in Chrome.

| # | What happens | Rule | Main | Typing branch |
|---|---|---|---|---|
| 1 | Letters typed during a save are dropped when the next Enter comes before the answer. | 1 | `text-edit.js:123-126`, `canvas-writing.js:104-107`, `standalone-shell.js:171` | fixed |
| 2 | Undo during a save waits, and can then take back something newer. | 1, 6 | `move-writes.js:30-34, 130` | fixed for saves: Undo is taken at once |
| 3 | The "Edit paragraph" form stands inside the canvas, and **every** redraw wipes it with its words: a new window size, Wide/Compact, Undo in the bar, any other step. | 3 | `paragraph-editor.js:117, 139`, `grid.js:173`, `viewport-mount.js:94-97`, `fit-frame.js:26` | same |
| 4 | Choosing another block closes that form and throws its words away without a word. | 2, 3 | `paragraph-editor.js:140` | same |
| 5 | A new window size closes an open canvas text in the middle of a word. | 3 | `viewport-mount.js:94-97`, `grid.js:98-107` | same |
| 6 | Undo steps kept for a reload are matched by revision number alone, so Undo can write another page's words into this one. | 4, 6 | `standalone-history-store.js:95, 110, 138` | same |
| 7 | Steps are also set aside for Reset, Load and saves that were refused. After a reload the page can then say it was changed elsewhere when it wasn't. | 5 | `standalone-history.js:48`, `standalone-history-store.js:143-147` | same |
| 8 | Unapplied Layout numbers: an invalid one stops counting when the field is left. In an app they never count. | 5 | `standalone-leave.js:22-23, 42`, `place-inspector.js:103-117`, `open-words.js:9-11` | same |
| 9 | After a 409 and Undo back to the stored page, leaving still asks. | 5 | `standalone-save-state.js:131` | same |
| 10 | In the Paper app, Undo after a refused save says "Saved" for an old version. | 5 | `examples/paper-consumer/app.js:89-92` | same |
| 11 | In an app, a save that was stored but stopped just after can count as nothing to save. | 5 | `sdk.js:134, 142` | same |
| 12 | A box counts as unsaved after it is typed back to what it was. | 5 | `open-words.js:41-45` | same |
| 13 | When the answer is lost after the server stored the page, Retry gets a 409, and the page blames someone else for the author's own save. | 5 | `standalone-shell.js:141-157`, `standalone-save-state.js:30, 138-141` | same |
| 14 | An agent's step closes an open text, and its words are dropped with only a spoken note. | 3 | `controller.js:188-195`, `canvas-writing.js:90, 101`, `text-edit.js:132-144` | fixed for canvas text, not for the form (`standalone-history.js:79`) |

These are not in main, but in open work: queued Undo or a move landing on newer words (#958 at `ef9238c7`), queued keys landing in the wrong block or page (#966), and queued field words that survive Load and Undo (#971). Rules 1, 4 and 6 forbid all three. **With rule 1 in place, none of them needs a queue.**

`save-findings.js:84-88` (Go to a block where the field can't be edited) and `viewport-mount.js:90, 213` (a host's `frame` is overwritten) are real, but they are not about who owns the words. They get a case in the tests, not a rule here.

## Where two answers are reasonable

| Question | Advice | The other answer |
|---|---|---|
| The window changes size while a box is open. | **Keep the layout until the box is closed, then change it.** Nothing moves under the author. | Change at once and move the box along. Nicer when a phone is turned, but the caret, selection and the browser's own Undo are easily lost. |
| The author presses Wide or Compact while "Edit paragraph" is open. | **Change at once, and apply the form as one step first,** as a canvas text already does. If it can't be applied, keep the layout and say why. | Refuse until the form is applied or cancelled. |
| Another block is chosen while "Edit paragraph" is open. | **Apply it,** like every other box. Cancel and Escape still throw it away. | Keep the form open and hold the focus there. |
| A save gets no answer at all. | **Keep waiting and keep saying "Saving…".** That is true, and nothing is lost. | Give up after 30 seconds and call it "not saved". That needs a safe way to find out whether it was stored. |
| Retry after a lost answer meets the author's own save (row 13). | **Compare the content.** If the server has exactly what was sent, it is saved. | Say "may have been saved" and let the author load. |

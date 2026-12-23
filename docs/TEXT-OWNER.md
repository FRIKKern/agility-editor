# Who owns the author's words

This page says what must be true, whatever the code looks like. It covers Agility's own page and apps that use `mountAgilityEditor`. "Keep" means that main already does it right.

The words move one way: **box → page → server.** They are owned by the last of these the author finished them in.

- **Box:** an open text on the canvas, the "Edit paragraph" form, or a field in the panel. The words are not in the page yet.
- **Page:** the document in the editor. Each finished step is in it, and in Undo.
- **Server:** the stored version. An answer confirms what was sent, and nothing else.

Fields that the host shows around the editor, such as title and slug, belong to the host.

## The rules

1. **During a save of this page, the author's steps are taken at once and in order, and the next save takes them.** That goes for "+ Block" too. A host's own `readOnly` is something else: see its row.
2. **Words have one owner at a time.** A save takes a copy of the page, and its answer never changes the page, a box or the caret.
3. **Only the author closes a box.** An answer, a timer, a window that changes size or someone else's step waits until the box is closed. (A text with nothing but a sample word in it lets the step in, and the cursor comes back.) When the author turns to something else, the box is applied as one step first; only Cancel, and Escape in the panel's fields and the “Edit paragraph” form, throw its words away. In every text on the canvas Escape keeps them: they go only when the author deletes them. A text that was emptied and is left with Escape gets back the words it had; only a caption, an article's title, and the text below the title when the page has nothing else can be stored without words. Nothing closes or applies a box in the middle of a composed letter.
4. **When a page is replaced, everything that belonged to the old one goes with it:** open boxes, kept field words, waiting steps and keys, Undo, and what is still on its way, such as a save's answer or a picture being read. None of it may touch the new page or what is said about it. The author is asked first if words will be lost, and told if something of theirs was dropped.
5. **Leaving asks when the author has something the server hasn't confirmed, and only then.** That is changes in a box, a picture being read, a changed page, a save without an answer, and a save nobody confirmed. **"Saved" is said only when the page on the screen is the confirmed version on the server, no box holds changes, and no picture is being read.** So a page can be free to leave without being "Saved".
6. **Undo takes back the last step on this page, whoever made it, and names it.** It never takes a step made after it was pressed, never uses steps from another page, and never writes over words in an open box.
7. **A save that fails loses nothing and overwrites nobody.** The words stay where they are, and the next save sends all of them, unless saving has stopped because of another version. That version is only replaced when the author chooses it.

## Each moment

| Moment | The words are in | Who may change the page | What the author is told | Undo takes back | Caret |
|---|---|---|---|---|---|
| **Writing in a box** | the box | the author, in the page when the box is finished | Nothing about saving. Leaving asks once the box differs from what it opened with. | what was typed in the box, and in a fresh box the last step on the page | where the author put it |
| **A letter is being composed** (Japanese, an accent) | the box | nobody closes or applies the box; Escape and Enter belong to the letter | nothing | as in the box | stays |
| **Saving, no answer yet** | the page. The save has a copy. | the author, at once | "Saving…". Leaving asks. | the last step, at once | does not move |
| **Writing on during a save** | the box, then the page. The next save takes them. | the author | Never "Saved" between two saves that follow each other. | as above, one step for each paragraph | does not move when an answer comes |
| **The page is drawn again under an open text:** a save's answer with another name for a field, a new value in a field, a step from the app or an agent in it | where they were. The text's own block is never taken out of the page, so a letter that is being composed is safe too. | as before | nothing | not a step of the author's | Stays, with what is marked. What comes or goes over the text doesn't move it in the window. |
| **The open text itself is changed by the app or an agent in it** | Where they were, if the author has written. If not, the new words are in the text. The two are never mixed, also when the change comes while a letter is being composed. | the author | That somebody else changed the text. Finishing it is refused once, with the reason; finished again, the author's words take the place of the others'. | Before the author's own step: the others' words | Stays. In new words it stands at the same place among them, and never marks more than the author did. |
| **The block above a new paragraph is deleted** by the app or an agent in it | where they were: the new paragraph goes on below the block that stood above that one | as before | Nothing. If none stood above it, which words were dropped. | not a step of the author's | stays |
| **Surely not stored** (422, 413, 400, 401, 403, 429, too large to send, a page that can't have a draft) | the page, and the box if one is open | the author | "Not saved", why, and that the words are still here. Leaving asks. | As normal. Back at the server's version, leaving is free if no save is running. If the page starts a new save then, the row "Saving, no answer yet" holds. | does not move |
| **Not known if it was stored** (5xx, a broken connection, an answer nobody can read) | the page, and the box if one is open | the author | That the save isn't confirmed. Leaving asks until an answer settles it, **also after Undo.** | as normal | does not move |
| **Saving again after that** | the page | the author | If the server has what the lost save sent, the author's own save was stored: nobody else is blamed. If the page has changed since, it is saved on top; if not, nothing more is written, and it is saved. | as normal | does not move |
| **Refused: someone else's version** | the page. The other version is on the server. | the author. Nothing more is sent. | That the page changed elsewhere, until a load, also after Undo; never "Saved". Copy takes everything unsaved: formatted paragraphs, field words and open boxes. Leaving asks while the author has something unsaved. | the last step | Stays in an open box, whichever kind. Otherwise it may go to the message. |
| **No answer at all** | the page | the author | "Saving…" and leaving asks, for as long as it takes | as normal | does not move |
| **Reload** | the server. What was only in a box or the page is gone, and the browser asked first. | nobody until it has loaded | If the kept Undo steps don't belong to this exact page: that Undo starts over. | steps kept for exactly this page, checked by content and not by number alone | the page opens fresh |
| **Load newer version, Reset, Undo reset, another page** | the version the author chose | nobody while it is fetched (keep) | Before: what will be lost, open boxes and the page Undo reset still has included. After: what happened. Without an answer: that it isn't clear, and leaving asks. A late answer for the old page says nothing here. | Load: nothing from before. Reset: the reset itself, all of it, until the next Reset, Load or reload. After an edit it is in More, and asks first. | first block, or the same block if it is still there (keep) |
| **Undo and Redo** | the page | the author | the name of the step, and whose it is if it isn't the author's | Exactly one step, at once, also during a save. **In the bar, or by key anywhere outside the box, with changed words in it:** the box is finished as one step, and that step is taken back, so Redo brings the words again. If it can't be finished, nothing is undone, and the page says why. Kept words for a block that Undo changed are dropped, with a sentence. | From an open text: in a text again, the one whose words the step changed, else the one the author was in, but only when it is certain which text and which place. Otherwise at the block the step was in. |
| **Another block chosen** | the page: choosing finishes the box, the "Edit paragraph" form too. Words that can't be applied stay kept for that block. | the author | If something couldn't be applied: which block, and why. Leaving asks. | the finished box is one step | in the new block |
| **One click in another text** (with the mouse) | the page: the open text is finished first, as one step. A refused one stays open with its words and its reason, and the new one opens all the same. | the author, at once. In an app that is asked about each step (`accept`), what is typed before it answers is kept, and goes into the new text when it opens. | If the new text can't be opened then: which words were not written. | in a text just opened, the last step on the page | where the button went down, found before the page is drawn again |
| **The window changes size** | where they were | nobody | Nothing. With a box open, the layout waits until it is closed. | not a step | stays, in the same box |
| **The author presses Wide or Compact, a width, or a preview** | the page: an open box is applied first | the author | If the box can't be applied, the view stays, and the page says why. | the applied box is one step; the view is none | on the same block |
| **Leaving the page** | nowhere, if the author says yes | | The browser asks exactly when rule 5 says so. | | |
| **Host sets `readOnly`,** also during a save | the box and the page, as they were | Nobody, from that moment. A save that is under way may be confirmed, and **its end doesn't lift the host's lock.** A step that was finished before the lock is still sent. | that the page can't be edited now, and that the words are still here. They still count as unsaved. | nothing | stays in the box |
| **Host removes the editor** | the host's. It asks `unsaved` first; `destroy()` lets go of everything. | | `unsaved` is true whenever rule 5 says that leaving asks | | |
| **"Edit paragraph", Layout and panel fields** | the form or field until Apply, Enter or Tab. Then the page. | the author | Unapplied changes count as unsaved, valid or not, on Agility's own page and in an app. | each apply is one step | in the form or field |
| **A picture is being read** | the picture belongs to the block and page it was chosen for | the author | It counts as unsaved until it is in. It goes into the block it was chosen for, whichever block is chosen when it is ready. If the page has been replaced meanwhile, it isn't put in, and the page says so. | the picture is one step | to the picture's description, if the author hasn't moved on; otherwise it does not move |
| **Someone else's step arrives by itself** (an agent) | the box, if one is open | It waits until the box is closed. Only a text with a sample word in it ("Title" or "Start writing") and nothing written gives way at once, and the cursor comes back. If the author wrote nothing, it goes in as the box closes. If they did, their words are sent first, the server refuses them as another version, and the author gets Load and Copy. | that the page changed, when the box closes | the last step, with the name of the one who made it | does not move |
| **The step before publishing, and Publish now** | The page and the server. They must be there first: an open "Edit paragraph" form, or changed words in an open box, stops it. | the author. Nothing closes the box. | what to do first | as normal | stays, unless the author pressed in the panel |
| **Publishing, no answer yet** | The server has the version that is being published. The box and the page have what is written since. | The author, at once. A save waits for the publish. | "Publishing…" | the last step, at once, on the page only | does not move |
| **Published** | As above. The page on the screen isn't replaced. | the author | That it is public. Newer words are said not to be. They become a new draft when they are saved. | as normal. It never changes what is public | does not move |
| **Not published: refused** | where they were | the author | Why. "Nothing was published" is said only when that is known, so never while an earlier publish has no answer. | as normal | stays in an open box |
| **Not known if it was published** | The server has them either way. Leaving is free if nothing else is unsaved. | the author | That it isn't clear, and what to do first. Barkpark is asked before the next publish or save. If the page has changed since, it stays unclear. | as normal | does not move |
| **The page can't be drawn** | the page. The step is kept, and still saved. | the author | that something went wrong; never "Saved" for a step that wasn't sent | as normal | |

Back and Forward: a page the browser brings back from memory must check its version before anything is saved. A laptop that slept in the middle of a save is "no answer at all"; Copy must still work.

Where the code breaks this today is in [FAULTS.md](FAULTS.md), a list that only shrinks.

## Chosen, and what was chosen against

| Question | Chosen | Not chosen |
|---|---|---|
| The window changes size while a box is open | The layout waits until the box is closed. | Changing at once and moving the box along: the caret, the selection and the browser's own Undo are easily lost. |
| Wide, Compact or a preview while a box is open | The box is applied first. | Refusing until the author applies or cancels. |
| Another block chosen while the form is open | The form is applied. | Holding the focus in the form. |
| No answer at all | "Saving…" for as long as it takes. | Giving up after a while and calling it "not saved". |
| Saving again after a lost answer | The server's content is compared with what the lost save sent. | Comparing with the page as it is now, or "may have been saved". |
| Undo when an agent made the last step | It is taken back, by name. | Skipping it to reach the author's own step. |

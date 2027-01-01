# 0018 Bold, italic and links are written right on the page

Status: accepted, 2027-01-01 (lead decision). Supersedes [0009](0009-interim-plain-text-box.md), and in
[0016](0016-the-box-opens-on-the-words-you-see.md) the clause that a list with marks and links never opens, for one
case: a paragraph whose marks are only bold, italic and links.

**Decision.** An author writes bold, italic and links in the paragraph itself. Two kinds of box stand for an open text,
and never both at once for the same one:

- **A textarea**, as before, for every text that is plain words: headings, captions, quotes, buttons, and a paragraph
  until its first mark.
- **One contenteditable element** (`src/canvas/formatted-box.js`) for a paragraph that has marks, or gets one. It stands
  in the same place, with the same name, and has the members of a textarea that the code round it reads.

The runs are the truth, never the DOM's markup. The browser says what it is about to do (`beforeinput`), and it is done
in the runs, which are then drawn with `a`, `em`, `strong`, `br` and text. Only while a letter is being composed does
the browser write itself; the words are read once the letter is done. Undo and Redo in this box are its own, one step
at a time, and reach back to what was typed in the textarea before it.

Bold is stored as `{ type: 'bold' }`. `{ type: 'strong' }` is read as the same, and is written back as it was. A plain
paragraph that gets a mark is stored as the document `portableParagraph` makes. If all its marks are taken off before it
closes, it is the plain string again. One that was a document stays one. With any other mark in it a paragraph isn't
opened for writing, so nothing is flattened.

**Why.** 0009 waited for `<bp-paper-editor>`, and until then a paragraph with one italic word could not be written in
where it stands. A textarea can't show a mark. But it gives plain words the browser's own caret, spelling, Undo and
input methods for nothing, on every device, so it stays wherever it is enough, and nothing changes there.

**Consequences.** `renderer-count` allows one `contenteditable`, in that one file, beside the one textarea
(`textEditors: 1`). Another one anywhere, or a second in that file, fails (its plant proves both). Code that reads an
open text finds it by `data-slot="agility-text"`, not by its tag. Keys: Cmd/Ctrl+B, Cmd/Ctrl+I, and Cmd/Ctrl+K, which
asks the line by the selected words for an address (`src/canvas/format-line.js`).

**Limits.** An app that is asked about each step can't take a key away from a block, so a paragraph that is a plain
string can't get its first mark there, and the author is told. The form "Edit paragraph" stays, and keeps bold, but
can't put it on. The terminal view shows neither bold nor italic, as before.

**Held by.** `test/write-formatted.test.mjs`, `scripts/dev-write-formatted.test.mjs`, and the `renderer-count` check and
its plant.

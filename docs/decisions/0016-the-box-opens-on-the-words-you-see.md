# 0016 The box opens on the words you see

Status: accepted, 2026-12-24 (lead decision). Supersedes one clause of 0009: "The box opens on the stored field, never
on what the block happens to show (a label or a `content` fallback)". The rest of 0009 stands.

**Decision.** A text on the canvas and its field in the panel open on the words the block shows, wherever they are
stored: in its own field, or in an older one such as `text`, `content`, `label`, `title` or `name`. What the author
writes always goes to the block's own field, as before, and also to any older place, already there with words, that
some reader takes first, so that every reader who had the words has the new ones. A picture's name, which is drawn as
its caption when it has none, stays: only `caption` is written. If the words aren't stored as plain text (a list,
which can hold marks and links, a number or an object), the box doesn't open, and the panel says that they can only be
read there.

**Why.** Older pages keep a heading's words in `text` or `content`. The box opened empty on them, and the first letter
replaced the whole heading. Nobody who sees words expects an empty box.

**Consequences.** One step may write more than one field; it is still one `patch-block` and one Undo. Words the page
doesn't show, in a `text` under a heading, a `label` under a button's `text` or a list in `content`, are replaced when
the author writes. When they differ from the words in the box, or have marks or links, the bar says once: "This text
also had other words or formatting that the page didn't show. They were replaced. Undo brings them back." It says so as
the edit is stored, or not at all: never over what was said since the edit, or over a note about the author's words
that were not written, not applied or are gone. Undo, another edit, another page and the first letter in the next text
take it away. In an embedded editor, where each text that opens shows its help, that help takes its place. An older
place no reader takes first keeps what it has. A paragraph's `title` that was drawn as its words is emptied, since the
email would show it above the new ones. A block nobody edits is not rewritten. `src/model/word-keys.js` is the one
place that knows where each kind of block keeps its words; `src/ops/old-words.js` says which older fields an edit may
write, and only in a block that has them.

**Limits.** Barkpark's own page reads only a heading's `text` or a list in its `content`. A heading whose words were
in `heading`, a `content` string, `title`, `label` or `name` shows neither the old nor the new words there, as before.
An app on contract 0.2 can't delete a key, so Undo couldn't take a new field away: an edit that adds one is refused
there, as before, and the words stay in the box. The few first words that are let through are in
`src/element/words-back.js`.

**Held by.** `test/old-words.test.mjs` and `scripts/dev-old-words.test.mjs`.

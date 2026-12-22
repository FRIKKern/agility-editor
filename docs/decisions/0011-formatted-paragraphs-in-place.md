# 0011 Formatted paragraphs are written in place

Status: proposed, 2026-12-22. Supersedes [0009](0009-interim-plain-text-box.md) for unbound paragraphs.

**Decision.** An unbound paragraph opens in Barkpark's `<bp-paper-canvas>`, where it stands on the page. Cmd/Ctrl+I
makes the selected words italic and Cmd/Ctrl+K gives them a link. Agility keeps the keys around the text: Enter splits
or goes on, Escape saves, Backspace takes an empty paragraph away. Leaving the text is one step in the page's history;
while it is open, undo is the editor's own. After several pasted paragraphs the last one is chosen, so the next block
goes after all of them. Bold is left out: what Agility stores has no bold, so it is its own choice.

**Who owns the words.** The same rules as for the plain box: [TEXT-OWNER.md](../TEXT-OWNER.md). Its shared cases run
with this box open too, `node scripts/text-owner.mjs --box rich`.

**What is stored.** Only what Agility already understands: the plain string when nothing is formatted, else its own
paragraph with words, italic and safe links. The editor's own format and ids are never stored, so changing or going
back to an older editor never touches a document. A document changes only when a paragraph is edited, and then what the
author did not change is stored exactly as it was: keys Agility does not know, on the document, its paragraph, a piece
of text or a mark, stay where they were (`src/model/kept-runs.js`). A new paragraph from a split starts without the
first one's own keys. A paragraph with formatting Agility cannot hold does not open, and a note says so. One that holds
both `text` and `content` takes plain words only, in the box from 0009, so neither is lost. A new address follows
the link field's rule however it came in; one stored earlier stays.

**When the editor is not there.** It is fetched after the page is ready, from an address that holds its hash. Until it
arrives, or if it is refused or broken, plain paragraphs open in the box from 0009 and formatted ones stay readable
with a note. A host that takes the ops itself also keeps that box until it accepts `paragraph-content`.

**What stays apart.** Headings, quotes, captions, action labels and bound fields work as before. "Edit paragraph" in
the panel stays for bound fields, for windows under 640 px, where the link field has no place on the page yet, and for
when the editor is not there.

**One place each.** `src/canvas/paper-editor.js` is the only file that knows the editor: what is switched off, which
shortcuts are kept from it, how its words are read and that it opens no address by itself. `src/model/editor-runs.js`
turns those words into Agility's, and `src/model/kept-runs.js` puts them into what was stored.
`src/canvas/open-changes.js` alone says whether open words are unsaved.

**Consequences.** `textEditors` stays 1. The box from 0009 cannot go while headings use it.

**Held by.** `scripts/dev-rich-*.test.mjs` and `scripts/dev-link-field.test.mjs` in a real Chrome;
`src/element/rich-paragraph*.test.mjs` and `src/element/paper-editor-missing.test.mjs` with the real editor and no
layout; `renderer-count` and its plant.

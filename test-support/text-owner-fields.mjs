// The cases about words in "Edit paragraph" and the panel's fields when Undo is pressed or somebody else's version
// comes: one changed line for each, and what the case then says (scripts/text-owner-proof.mjs).
import { each, line, twice } from './text-owner-breaks.mjs';

const CARET = line('standalone-conflict.js', "const WRITES = 'input, textarea, ", "const WRITES = '");
/** @type {[string, object, RegExp][]} */
export const FIELDS = [
  ['someone else’s version is told of while the form is open, page', CARET, /letters are lost/],
  ['someone else’s version is told of while a panel field is open, page', CARET, /letters are lost/],
  ['Undo in the bar with words in a panel field that can’t be applied, page',
    line('words-gone.js', 'if (left) return false;', ''), /goes on without the words/],
  ['words kept for a block that Undo changes, page',
    line('block-inspector-kept.js', 'for (const [id] of all) drafts.delete(id);', ''), /old words come back/],
  ...each(line('block-inspector-place.js', 'if (author) leave();', ''), /the number is gone/,
    ...twice('Layout numbers that are typed when another block is chosen')),
];

// The cases about words in "Edit paragraph" and the panel's fields when Undo is pressed or somebody else's version
// comes: one changed line for each, and what the case then says (scripts/text-owner-proof.mjs).
import { each, FORM_DROPPED, line, twice } from './text-owner-breaks.mjs';

const CARET = line('standalone-conflict.js', "const WRITES = 'input, textarea, ", "const WRITES = '");
const FORM_LEFT = line('paragraph-editor.js', 'else finish();', 'else close();');
/** @type {[string, object, RegExp][]} */
export const FIELDS = [
  ...each(FORM_LEFT, /the page/, ...twice('Escape in the form puts its words in the page')),
  ...each(FORM_DROPPED, /letters are lost/, ...twice('Compact is pressed with the form open')),
  // Nothing draws the page then: the words are seen on it, and are nowhere else.
  ...each(FORM_DROPPED, /what is stored/, ...twice('another block is chosen with the form open')),
  ...each(line('back-to-text.js', 'endForm(canvas) && ctrl[side]()', 'ctrl[side]()'), /Undo takes something else/,
    ...twice('Undo in the bar with the form open')),
  ...each(line('composing.js', 'hasForm(canvas) || ', ''), /does not wait/,
    ...twice('the window goes from 1440 to 700 with the form open')),
  ...each(line('field-open.js', 'if (!at) return false;', 'return false;'), /does not wait/,
    'the window goes from 1440 to 700 with a panel field open, page',
    'a phone is turned upright with a panel field open, page'),
  ['a phone is turned upright with a panel field open, page',
    line('field-open.js', 'waits.at === field()', 'field()'), /waits for the next field too/],
  ['a phone is turned upright with a panel field open, page',
    line('standalone-header.js', "zIndex: '3',", "zIndex: '3', translate: '0 -200px',"),
    /the row with Undo is out of sight.*after Tab the row with Undo is out of sight/],
  ['the layout follows the window once the panel field is left, page',
    line('field-open.js', 'if (waits) win.setTimeout(over);', ''), /never follows/],
  ['the layout follows the window once the panel field is left, page',
    line('field-open.js', 'at.select();', ';'), /does not take the number’s place/],
  ...each(line('fit-frame.js', 'if (!endForm(host)) return false;', ''), /view changes anyway/,
    ...twice('Compact is pressed with an empty form')),
  // The key is the letter's, and the form isn't applied in the middle of one: each alone keeps the form open.
  ...each({ files: [['paragraph-form.js', 'if (event.isComposing || event.keyCode === 229) return;', ''],
    ['paragraph-editor.js', 'if (composing(form)) why =', 'if (false) why =']] }, /form is closed/,
    ...twice('a letter is being composed in the form, and Escape gives it up')),
  ...each(line('canvas-input.js', '  putForm(canvas);\n', ''), /letters are lost/,
    ...twice('the canvas is drawn again with the form open')),
  ['someone else’s version is told of while the form is open, page', CARET, /letters are lost/],
  ['someone else’s version is told of while a panel field is open, page', CARET, /letters are lost/],
  ['Undo in the bar with words in a panel field that can’t be applied, page',
    line('words-gone.js', 'if (left) return false;', ''), /goes on without the words/],
  ['words kept for a block that Undo changes, page',
    line('block-inspector-kept.js', 'for (const [id] of all) drafts.delete(id);', ''), /old words come back/],
  ...each(line('block-inspector-place.js', 'leave();', ''), /the number is gone/,
    ...twice('Layout numbers that are typed when another block is chosen')),
];

// One changed line for each case of an open box, and what the case then says (scripts/text-owner-proof.mjs).
import { each, line, twice } from './text-owner-breaks.mjs';

const both = (/** @type {string[]} */ ...names) => names.flatMap(twice);
const page = (/** @type {string[]} */ ...names) => names.map((name) => `${name}, page`);
/** The form throws its words away when the author turns to something else. */
export const THROWN = line('paragraph-editor.js', '!pressed) was.close(); };', '!pressed) was.finish(); };');
/** Nobody asks an open form. */
const NOT_ASKED = line('paragraph-editor.js', 'editing?.close(true) ?? true', 'true');
/** The form stays open, wherever the author goes. */
export const LEFT = { files: [['paragraph-editor.js', '!pressed) was.close(); };', '!pressed) return; };'],
  ['paragraph-editor.js', 'editing?.close(true) ?? true', 'true']] };
/** Nothing waits for an open box. */
const NO_WAIT = line('open-box.js', "if (!win?.setInterval || !", 'if (win?.setInterval || !');
/** An agent's step doesn't wait for the form. */
export const FORM_LEFT = line('standalone-history.js',
  'doc.activeElement?.closest?.(WRITING) ?? el.querySelector?.(FORM);',
  "doc.activeElement?.closest?.('[data-slot=agility-text]');");
const ESCAPE = line('paragraph-editor.js', 'if (event.isComposing || event.keyCode === 229) return;', '');

/** @type {[string, object, RegExp][]} */
export const BOX_BREAKS = [
  ...each(THROWN, /letters are lost|the page/, ...both('Compact is pressed with the form open',
    'a width is pressed with the form open', 'another block is chosen with the form open',
    'Canvas text shows longer words with the form open'),
  ...page('the email preview is pressed with the form open')),
  ...each(THROWN, /Undo takes something else/, ...both('Undo in the bar with the form open')),
  ...each(NOT_ASKED, /the view changes anyway/, ...both('Compact is pressed with an empty form')),
  ...each(NO_WAIT, /the layout does not wait/, ...both('the window goes from 1440 to 700 with the form open',
    'the window goes from 1440 to 700 with a text open', 'the window goes from 390 to 800 with a text open')),
  ...each(FORM_LEFT, /letters are lost|not told/,
    ...page('an agent changes another paragraph while the form is open')),
  ...each(line('open-box.js', '\n  || editor.ownerDocument.activeElement?.closest?.(FIELD));', ');'),
    /the layout does not wait/, ...page('the window goes from 1440 to 700 with a panel field open')),
  ...each(line('standalone-conflict.js', 'doc.activeElement?.closest?.(WRITING)', 'false'), /letters are lost/,
    ...page('someone else’s version is told of while a panel field is open',
      'someone else’s version is told of while the form is open')),
  ...each(line('block-inspector-row.js', 'sync(false, Boolean(back) && undone.includes(chosen), undone);', 'sync();'),
    /old words come back/, ...page('words kept for a block that Undo changes')),
  ...each(line('block-inspector-row.js', 'return !wrong;', 'return true;'), /Undo goes on without the words/,
    ...page('Undo in the bar with words in a panel field that can’t be applied')),
  ...each(line('host-attrs.js', 'whenClosed(this, this.#showTitles)', 'this.refreshValues()'), /the text is closed/,
    ...page('a field gets another title while a text is open')),
  ...each(ESCAPE, /the form is closed/, ...both('a letter is being composed in the form, and Escape gives it up')),
];

// What a key does while words are marked over several texts (select-across.js), and what the author is told.
import { named } from './join-plan.js';

/** All the words, and few for little room. @typedef {[string, { short: string, beside: boolean }]} Said */
/** A letter that is composed has no name until it is done, and keys can't mark more. @type {Said} */
export const NOTHING = ['Nothing was changed. Press Backspace to delete what is selected, or Esc to write.',
  { short: 'Nothing was changed. Press Esc to write.', beside: true }];
/** What a copy leaves out. @type {Record<'text' | 'picture', Said>} */
export const LEFT_OUT = {
  picture: ['Only the words were copied, not the pictures.', { short: 'Only the words were copied.', beside: true }],
  text: ['Copied, but without the words of a text that isn’t saved yet.',
    { short: 'Copied, without a text that isn’t saved.', beside: true }],
};

/** Why what is marked stays as it is, and in fewer words. @type {Record<string, [string, string]>} */
export const STAYS = {
  picture: ['there is a picture in what is selected', 'a picture is selected too'],
  button: ['there is a button in what is selected', 'a button is selected too'],
  other: ['not everything that is selected is a text that can be written in here', 'not all of it is text'],
  filled: ['a text that is selected is filled from a field. See Details', 'a text is filled from a field'],
  marked: ['the text it ends in has formatting or links', 'a text has formatting or links'],
  hidden: ['a text that is selected has words or formatting that the page doesn’t show', 'hidden words would be lost'],
  more: ['a text that is selected has more than its words, and that would be lost', 'a text has more than words'],
  title: ['the page would lose its title', 'the title would be lost'],
  column: ['the texts don’t stand in one column', 'not in one column'],
  unsaved: ['a text that is selected has words that aren’t saved yet', 'a text isn’t saved yet'],
  changed: ['somebody else has changed what is selected. Look at it, and do it once more',
    'others changed it. Try again'],
  rule: ['a text that is selected is used by a layout rule', 'a layout rule uses a text'],
  clipboard: ['the words couldn’t be copied', 'the words couldn’t be copied'],
};
/** @param {string} why a key of `STAYS`, or the reason itself @param {string} [letters] what was written or pasted
 * @returns {[string, string]} */
export function notChanged(why, letters = '') {
  const [reason, short] = STAYS[why] ?? [why, why.split(',')[0]];
  const not = letters.trim() && `Not written: “${named(letters)}”. `;
  // Where there is little room, why matters more than which letters.
  return [`${not}Nothing was changed: ${reason}.`, `Nothing was changed: ${short}.`];
}

const CARET = /^(Arrow\w+|Home|End)$/;

/** `ends`: the editor lets go, and the key does as ever. `no`: nothing, and the author is told. `clip`: the browser
 * sends `cut` or `paste`. '': as ever, and the marking stands. A list: what is marked goes, and these lines stand in
 * its place, each a paragraph. @param {KeyboardEvent} ev @param {boolean} mac @returns {string | string[]} */
export function does(ev, mac) {
  const { key } = ev, third = ev.getModifierState?.('AltGraph'), command = ev.metaKey || (ev.ctrlKey && !third);
  if (ev.isComposing || ev.keyCode === 229 || key === 'Dead' || key === 'Process') return 'no';
  // Shift and Insert pastes, and Shift and Delete cuts, but not on a Mac.
  if (key === 'Cut' || key === 'Paste' || (ev.shiftKey && (key === 'Insert' || (key === 'Delete' && !mac)))) {
    return 'clip';
  }
  if (key === 'Backspace' || key === 'Delete') return [''];
  // With a command it ends a text, and here there are several.
  if (key === 'Enter') return command || ev.altKey ? 'no' : ev.shiftKey ? ['\n'] : ['', ''];
  // With Shift the others would mark more.
  if (ev.shiftKey && CARET.test(key)) return 'no';
  if (key === 'Tab' || CARET.test(key)) return 'ends';
  if (command) return /^[ayz]$/i.test(key) ? 'ends' : /^[vx]$/i.test(key) ? 'clip' : '';
  // Alt and a letter is a command, as for a menu. On a Mac it writes a sign.
  return [...key].length === 1 && (!ev.altKey || third || mac) ? [key] : '';
}

// What a key does while words are marked over several texts (select-across.js), and what the author is told.

/** All the words, and few for little room. @typedef {[string, { short: string, beside: boolean }]} Said */
/** @type {Said} */
export const ONLY_COPIED = ['Nothing was changed. Words selected over several paragraphs can only be copied. '
  + 'Press Esc to write.', { short: 'Nothing was changed. Press Esc to write.', beside: true }];
/** What a copy leaves out. @type {Record<'text' | 'picture', Said>} */
export const LEFT_OUT = {
  picture: ['Only the words were copied, not the pictures.', { short: 'Only the words were copied.', beside: true }],
  text: ['Copied, but without the words of a text that isn’t saved yet.',
    { short: 'Copied, without a text that isn’t saved.', beside: true }],
};

const CARET = /^(Arrow\w+|Home|End)$/, CHANGES = /^(Backspace|Delete|Enter|Cut|Paste|Dead|Process)$/;

/** `ends`: the editor lets go, and the key does as ever. `no`: nothing, and the author is told. '': as ever, and the
 * marking stands. @param {KeyboardEvent} ev @param {boolean} mac */
export function does(ev, mac) {
  const { key } = ev, third = ev.getModifierState?.('AltGraph'), command = ev.metaKey || (ev.ctrlKey && !third);
  if (ev.isComposing || ev.keyCode === 229 || CHANGES.test(key)) return 'no';
  // Shift and Insert pastes. With Shift the others would mark more.
  if (ev.shiftKey && (key === 'Insert' || CARET.test(key))) return 'no';
  if (key === 'Tab' || CARET.test(key)) return 'ends';
  if (command) return /^[ayz]$/i.test(key) ? 'ends' : /^[vx]$/i.test(key) ? 'no' : '';
  // Alt and a letter is a command, as for a menu. On a Mac it writes a sign.
  return [...key].length === 1 && (!ev.altKey || third || mac) ? 'no' : '';
}

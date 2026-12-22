// What a key means in a text box of the canvas (text-edit.js).

/** Undo, alone. @param {KeyboardEvent} ev */
export const undoKey = (ev) => (ev.metaKey || ev.ctrlKey) && !ev.altKey && !ev.shiftKey && ev.key.toLowerCase() === 'z';

/** Backspace, alone and not held down. @param {KeyboardEvent} ev */
export const deleteKey = (ev) => ev.key === 'Backspace' && !ev.repeat && !ev.altKey && !ev.ctrlKey && !ev.metaKey
  && !ev.shiftKey;

/** Enter in a box that doesn't wait: where it splits the words, 0 to finish all of them, -1 to leave it to the browser.
 * @param {KeyboardEvent} ev @param {import('./text-box.js').TextEdit} edit @param {HTMLTextAreaElement} box */
export function splitAt(ev, { multiline, paragraph, empty }, { value, selectionStart: at, selectionEnd: to }) {
  if (!multiline || ev.metaKey || ev.ctrlKey) return 0;
  if (!paragraph || ev.shiftKey || at !== to) return -1;
  if (at === value.length || (empty === 'commit' && !value.trim())) return 0;
  return value.slice(0, at).trim() && value.slice(at).trim() ? at : -1;
}

/** What a key does in a box that waits: '' leaves it to the browser. @param {KeyboardEvent} ev
 * @param {import('./text-box.js').TextEdit} edit @returns {'' | 'enter' | 'leave'} */
export function waitingKey(ev, { multiline, paragraph, title }) {
  const enter = ev.key === 'Enter' && !ev.altKey;
  if (ev.key === 'Escape' || (enter && (ev.metaKey || ev.ctrlKey))) return 'leave';
  if (!enter || ev.shiftKey || (multiline && !paragraph)) return '';
  return paragraph || title ? 'enter' : 'leave';
}

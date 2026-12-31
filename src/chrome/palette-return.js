// Escape in "+ Block" gives the caret back to an author who was writing. The press on + Block ends the open text and
// puts its words in the page, as a press anywhere else does. Escape then opens the same text again, as Enter on its
// block does, with the caret where it was. Only when it is certain which text and place; else focus is on the button.

const TEXT = '[data-slot=agility-text]';
/** @typedef {{ id: string, words: string, from: number, to: number }} Place */

/** Where the author is writing now, or null. A new line with no block yet has nothing to go back to.
 * @param {Document} doc @returns {Place | null} */
export function writingAt(doc) {
  const box = /** @type {HTMLTextAreaElement | null} */ (doc.activeElement);
  if (!box?.matches?.(TEXT) || 'draft' in box.dataset) return null;
  const id = box.closest('[data-block-id]')?.getAttribute('data-block-id');
  return id ? { id, words: box.value, from: box.selectionStart, to: box.selectionEnd } : null;
}

/** Opens the text again, and says whether the caret is back in it.
 * @param {Document} doc @param {{ focusBlock: (id: string) => boolean }} editor @param {Place} was */
export function backToWriting(doc, editor, { id, words, from, to }) {
  if (!editor.focusBlock(id)) return false;
  const { KeyboardEvent } = /** @type {typeof globalThis} */ (/** @type {unknown} */ (doc.defaultView));
  doc.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const box = /** @type {HTMLTextAreaElement | null} */ (doc.activeElement);
  if (!box?.matches(TEXT)) return false;
  // A block has one text, and the page keeps its words without the spaces round them.
  const start = words.indexOf(box.value);
  if (start < 0 || box.closest('[data-block-id]')?.getAttribute('data-block-id') !== id) {
    box.blur();
    return false;
  }
  box.setSelectionRange(Math.max(0, from - start), Math.max(0, to - start));
  return true;
}

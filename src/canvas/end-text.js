// Undo and Redo while a text is open on the canvas (docs/TEXT-OWNER.md, "Undo and Redo"): its changed words are put in
// the page first, as one step. Undo then takes back that step, and Redo brings the words again. When they can't be put
// in the page nothing is undone, and the text says why, as it does when it is left.

/** Ends the text and says whether it could: at once, or when the host has answered. A text without new words needs
 * nothing: it closes as the canvas is drawn. Null: all that was changed is taken back already, so nothing else is.
 * @typedef {() => boolean | null | Promise<boolean>} End */
/** @type {WeakMap<Element, End>} */ const ends = new WeakMap();
export const endsBy = (/** @type {Element} */ box, /** @type {End} */ end) => { ends.set(box, end); };

/** What a text does when Undo or Redo is pressed (text-edit.js).
 * @param {{ open: boolean, asIs: boolean, refused: boolean, blank: boolean, composing: boolean }} text
 * @param {{ say: (words: string) => string, giveUp: () => void, finish: () => Promise<unknown>,
 *   ended: () => { asked: boolean, well: boolean } }} how @returns {ReturnType<End>} */
export function endText({ open, asIs, refused, blank, composing }, { say, giveUp, finish, ended }) {
  if (!open || asIs) return true;
  if (refused) return false; // It says why. Undo doesn't send it again.
  // Only a caption can be stored without words. Any other text gets back those it had.
  if (blank) {
    giveUp();
    return null;
  }
  if (composing) return !say('Finish the letter you are writing first.');
  const end = finish();
  return ended().asked ? end.then(() => ended().well) : ended().well;
}

/** @param {Element} canvas @param {() => boolean} step
 * @returns {boolean} whether it was taken, or will be once the host has answered */
export function afterText(canvas, step) {
  const [box] = canvas.querySelectorAll('[data-slot="agility-text"]');
  const end = box && ends.get(box), ended = end ? end() : true;
  if (ended === null) return true;
  if (typeof ended === 'boolean') return ended && step();
  void ended.then((well) => { if (well) step(); });
  return true;
}

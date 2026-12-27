// What the author has to do before a page is published or opened again, when they have typed something that isn't in it
// (docs/TEXT-OWNER.md). A save doesn't help: only the author can apply it, or take it back.

export const NUMBERS_FIRST = 'Apply the numbers you typed under Layout, or put the old ones back.';
/** The same when one of them can't be used. */
export const NUMBERS_WRONG = 'Correct and apply the numbers you typed under Layout, or put the old ones back.';
export const FIELD_FIRST = 'Add the new field you began under “Fill from a field”, or empty its name and title.';
export const WORDS_FIRST = 'Apply what you have typed, or put the old words back.';
export const thenPublish = (/** @type {string} */ first) => `${first} Then publish.`;

/** Publish request on Agility's own page: `answer` is told what to do first, or '' when the page has all the author
 * typed. Nothing is said of a version that isn't checked, or isn't the stored one.
 * @param {import('./standalone-shell.js').ShellEditor} el @param {() => string | undefined} stored its version
 * @param {() => import('./lost-words.js').Held} holds @param {(first: string) => void} answer */
export function answerPublish(el, stored, holds, answer) {
  el.addEventListener('bp-agility:publish-request', (event) => {
    const rev = /** @type {CustomEvent} */ (event).detail?.rev;
    if (event.target !== el || el.readOnly || rev !== stored() || rev !== el.rev || !el.isProofClean()) return;
    const { first } = holds();
    answer(first ? thenPublish(first) : '');
  });
}

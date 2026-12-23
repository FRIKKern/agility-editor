// What an author is told before the page is replaced: exactly which of their words will be lost, and how to keep them.
// Load the newer version, Reset and Undo reset ask with these words, and only when there is something to lose.

/** What the author has begun and the page hasn't got: words in a form or a field, a picture (HOLDS_WHAT in
 * standalone-save-state.js). @typedef {{ words?: boolean, picture?: boolean }} Held */

const FOR_GOOD = 'This can’t be undone.';
export const LOST = `Your unsaved edit will be lost. ${FOR_GOOD} Copy my edit keeps its words first.`;
const WORDS = 'words in a form or field you haven’t applied', COMING = 'the picture that is still on its way';
const say = (/** @type {(string | false)[]} */ ...lines) => lines.filter(Boolean).join(' ');
/** What isn't in the page yet, so neither a copy nor the next page has it. @param {Held} held @returns {string[]} */
export const outside = ({ words, picture }) => [...words ? [WORDS] : [], ...picture ? [COMING] : []];
/** @param {Held} held */
const heldLost = (held) => {
  const what = outside(held).join(', and ');
  return what && `The ${what.replace(/^the /, '')} will be lost.`;
};

/** Before Load. '' when nothing is lost. @param {boolean} mine whether the page holds what the server hasn't got
 * @param {Held} held @param {boolean} kept whether Undo reset has a page */
export function loadLoses(mine, held, kept) {
  const left = outside(held).map((each) => each === WORDS ? 'what you haven’t applied in a form or field' : each);
  if (mine) return say(LOST, left.length > 0 && `It can’t take ${left.join(', or ')}.`,
    kept && 'The page from before Reset will be lost too.');
  const lost = say(heldLost(held), kept && 'The page from before Reset will be lost.');
  return lost && `${lost} ${FOR_GOOD}`;
}

/** Before Reset. @param {string} yours what Undo reset brings back, or '' for a page without blocks
 * @param {Held} held @param {boolean} kept whether Undo reset has a page already */
export const resetLoses = (yours, held, kept) => say(
  yours ? `Your ${yours} will be removed. Undo reset brings them back until you reload the page.`
    : 'The page has no blocks, so none are removed. Undo reset empties it again.',
  kept && 'The page from before the last Reset will be lost.', heldLost(held),
  Boolean(held.words) && `Apply ${held.picture ? 'the words' : 'them'} first to keep them.`);

/** Before Undo reset, when something has been written since the Reset. @param {Held} held */
export const undoLoses = ({ words, picture }) => say('The page from before Reset comes back.',
  `What you have written since will be lost${words ? ', also in an open form or field' : ''}.`,
  Boolean(picture) && `So will ${COMING}.`, FOR_GOOD);

/** @type {WeakMap<object, Set<(typed: boolean) => void>>} */ const listeners = new WeakMap();
/** Hears each time the author has begun something that isn't in the page. `typed`: with a key, just now.
 * @param {object} editor @param {(typed: boolean) => void} run */
export function onNewWords(editor, run) {
  listeners.set(editor, (listeners.get(editor) ?? new Set()).add(run));
}
export const tellNewWords = (/** @type {object} */ editor, /** @type {boolean} */ typed) => {
  for (const run of listeners.get(editor) ?? []) run(typed);
};

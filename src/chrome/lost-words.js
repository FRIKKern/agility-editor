// What an author is told before the page is replaced: exactly which of their words will be lost, and how to keep them.
// Load the newer version, Reset and Undo reset ask with these words, and only when there is something to lose.

const FOR_GOOD = 'This can’t be undone.';
export const LOST = `Your unsaved edit will be lost. ${FOR_GOOD} Copy my edit keeps its words first.`;
const NOT_APPLIED = 'The words in a form or field you haven’t applied will be lost.';
const say = (/** @type {(string | false)[]} */ ...lines) => lines.filter(Boolean).join(' ');

/** Before Load. '' when nothing is lost. @param {boolean} mine whether the page holds what the server hasn't got
 * @param {boolean} open whether a form or a field holds words that aren't in the page
 * @param {boolean} kept whether Undo reset has a page */
export function loadLoses(mine, open, kept) {
  if (mine) return say(LOST, open && 'It can’t take what you haven’t applied in a form or field.',
    kept && 'The page from before Reset will be lost too.');
  const lost = say(open && NOT_APPLIED, kept && 'The page from before Reset will be lost.');
  return lost && `${lost} ${FOR_GOOD}`;
}

/** Before Reset. @param {string} yours what Undo reset brings back, or '' for a page without blocks
 * @param {boolean} open @param {boolean} kept whether Undo reset has a page already */
export const resetLoses = (yours, open, kept) => say(
  yours ? `Your ${yours} will be removed. Undo reset brings them back until you reload the page.`
    : 'The page has no blocks, so none are removed. Undo reset empties it again.',
  kept && 'The page from before the last Reset will be lost.',
  open && `${NOT_APPLIED} Apply them first to keep them.`);

/** Before Undo reset, when something has been written since the Reset. @param {boolean} open */
export const undoLoses = (open) => say('The page from before Reset comes back.',
  `What you have written since will be lost${open ? ', also in an open form or field' : ''}.`, FOR_GOOD);

/** @type {WeakMap<object, Set<(typed: boolean) => void>>} */ const listeners = new WeakMap();
/** Hears each time the author has begun something that isn't in the page. `typed`: with a key, just now.
 * @param {object} editor @param {(typed: boolean) => void} run */
export function onNewWords(editor, run) {
  listeners.set(editor, (listeners.get(editor) ?? new Set()).add(run));
}
export const tellNewWords = (/** @type {object} */ editor, /** @type {boolean} */ typed) => {
  for (const run of listeners.get(editor) ?? []) run(typed);
};

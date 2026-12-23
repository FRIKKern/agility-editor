// What an author is told before the page is replaced: exactly which of their words will be lost, and how to keep them.
// Load the newer version, Reset and Undo reset ask with these words, and only when there is something to lose.

/** What the author has begun and the page hasn't got: words in a form or a field, a picture (HOLDS_WHAT in
 * standalone-save-state.js). @typedef {{ words?: boolean, picture?: boolean }} Held */

const FOR_GOOD = 'This can’t be undone.';
const say = (/** @type {(string | false)[]} */ ...lines) => lines.filter(Boolean).join(' ');
/** What isn't in the page yet, so a copy of its words doesn't have it. @param {Held} held @returns {string[]} */
export const outside = ({ words, picture }) => [...words ? ['words in a form or field you haven’t applied'] : [],
  ...picture ? ['the picture that is still on its way'] : []];

// Both answers are in sight on a phone with 200 % text, so the questions say it in few words.
const OLDER = 'the page from before Reset';
/** The same in fewer words, and `page` too where there is one. @param {Held} held @param {string | false} page */
const lost = ({ words, picture }, page) => [words && 'words you haven’t applied', picture && 'the picture on its way',
  page].filter(Boolean);
/** @param {(string | false | undefined)[]} all @param {'and' | 'or'} joined */
const list = (all, joined) => all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} ${joined} ${all.at(-1)}`;

const willBeLost = (/** @type {(string | false | undefined)[]} */ all) => {
  const [first = '', ...rest] = list(all, 'and');
  return first && `${first.toUpperCase()}${rest.join('')} will be lost.`;
};

/** Before Load. '' when nothing is lost. @param {boolean} mine whether the page holds what the server hasn't got
 * @param {Held} held @param {boolean} kept whether Undo reset has a page */
export function loadLoses(mine, held, kept) {
  if (!mine) {
    const all = willBeLost(lost(held, kept && OLDER));
    return all && `${all} ${FOR_GOOD}`;
  }
  const not = list(lost(held, false), 'or');
  return `Your unsaved edit${kept ? ` and ${OLDER}` : ''} will be lost. Copy my edit keeps its words${
    not && `, but not ${not}`}.`;
}

/** Before Reset. @param {string} yours what Undo reset brings back, or '' for a page without blocks
 * @param {Held} held @param {boolean} kept whether Undo reset has a page already */
export function resetLoses(yours, held, kept) {
  const all = lost(held, kept && 'the page before the last Reset'), not = list(all, 'or');
  if (!yours) return say('The page has no blocks, so none are removed. Undo reset empties it again.', willBeLost(all));
  return `Your ${yours} will be removed. Undo reset brings them back until you reload${not && `, but not ${not}`}.`;
}

/** Before Undo reset, when something has been written since the Reset. @param {Held} held */
export const undoLoses = ({ words, picture }) => say('The page from before Reset comes back.',
  `What you have written since will be lost${words ? ', also in an open form or field' : ''}.`,
  Boolean(picture) && 'So will the picture on its way.', FOR_GOOD);

/** @type {WeakMap<object, Set<(typed: boolean) => void>>} */ const listeners = new WeakMap();
/** Hears each time the author has begun something that isn't in the page. `typed`: with a key, just now.
 * @param {object} editor @param {(typed: boolean) => void} run */
export function onNewWords(editor, run) {
  listeners.set(editor, (listeners.get(editor) ?? new Set()).add(run));
}
export const tellNewWords = (/** @type {object} */ editor, /** @type {boolean} */ typed) => {
  for (const run of listeners.get(editor) ?? []) run(typed);
};

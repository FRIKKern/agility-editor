// What the author is told of letters typed while an app decides, before the text they are for is open (one-click.js).
/** @typedef {import('../chrome/said-fit.js').Fewer} Fewer */

/** All the words, and few for little room. `lost`: they are the author's, and stand nowhere now. `now`: all the words
 * as they are true later. @typedef {[string, Fewer & { short: string, lost?: boolean, now?: () => string }]} Said */

export const NOT_YET = 'The page waits for an answer.';
/** These stand beside lost words. @param {boolean} waiting @param {boolean} [words] @returns {Said} */
export function heldKey(waiting, words = false) {
  const start = waiting ? `${NOT_YET} ` : '';
  return words ? [`${start}Letters are kept, but that did nothing to the words above.`,
    { short: waiting ? 'Waiting. Letters kept, words above are unchanged.'
      : 'Letters kept. The words above are unchanged.', beside: true }]
    : [`${start}Letters are kept, but that key did nothing.`,
      { short: 'Letters are kept. That key did nothing.', beside: true }];
}
export const KEY_WAITS = heldKey(true), WORDS_WAIT = heldKey(true, true);
/** The current note alone follows the editor's requests. @type {WeakMap<object, () => void>} */
const following = new WeakMap();
/** Let a write finish unlocking the page before checking it. @param {object} host */
export function syncHeld(host) {
  const update = following.get(host);
  if (update) queueMicrotask(update);
}

/** @param {HTMLElement | null} host @param {import('../canvas/text-edit.js').TextEdit} edit
 * @param {boolean | undefined} words @param {() => boolean} owns
 * @param {(text: string, how: Fewer & { quiet?: boolean }) => void} show */
export function followHeld(host, edit, words, owns, show) {
  if (!host) return;
  let waiting = edit.asks();
  const update = () => {
    if (following.get(host) !== update) return;
    if (!owns()) { following.delete(host); return; }
    const now = edit.asks();
    if (waiting === now) return;
    waiting = now;
    const [text, how] = heldKey(now, words);
    show(text, { ...how, quiet: true });
  };
  following.set(host, update);
  const [text, how] = heldKey(waiting, words);
  show(text, { ...how, current: true });
  return () => {
    if (following.get(host) !== update) return;
    following.delete(host);
    if (owns()) show('', {});
  };
}

/** @type {Said} */
export const WRITE_AGAIN = ['A letter was not written, because the page waited for an answer. Write it again.',
  { short: 'A letter was not written. Write it again.', beside: true }];
/** @param {string} letters @param {string} why @returns {Said} */
export const notWritten = (letters, why) => [`Not written: “${letters}”. ${why}`,
  { short: `Not written: “${letters}”.`, lost: true }];
export const GONE = 'The text it was for is gone.', NOT_NOW = 'This text can’t be edited now.';
/** A field fills the text, so nothing is written there. */
export const FILLED = 'The text is filled from a field. See Details.';
export const CLOSED = 'The text was no longer open.';
/** The words there are others now, or the page has moved, so nobody can tell where the click was.
 * @param {string} letters @returns {Said} */
export const writtenLast = (letters) => [
  `Written last in its text: “${letters}”. The place that was clicked wasn’t found.`,
  { short: `Written last in its text: “${letters}”.` }];
/** Several at once: one said after another would take its place. @param {Said[]} said @returns {Said} */
export function together(said) {
  const now = () => said.map(([text, how]) => how.now?.() ?? text).join(' ');
  return [now(), { short: said.map(([, { short }]) => short).join(' '), now }];
}

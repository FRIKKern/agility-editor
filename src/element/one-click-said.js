// What the author is told of letters typed while an app decides, before the text they are for is open (one-click.js).
/** @typedef {import('../chrome/said-fit.js').Fewer} Fewer */

/** All the words, and few for little room. `lost`: they are the author's, and stand nowhere now. `now`: all the words
 * as they are true later. @typedef {[string, Fewer & { short: string, lost?: boolean, now?: () => string }]} Said */

/** These stand beside lost words. @type {Said} */
export const KEY_WAITS = ['The page waits for an answer. Letters are kept, but that key did nothing.',
  { short: 'Letters are kept. That key did nothing.', beside: true }];
/** @type {Said} */
export const WORDS_WAIT = ['The page waits for an answer. Letters are kept, but that did nothing to the words above.',
  { short: 'Letters kept. The words above are unchanged.', beside: true }];
/** @type {Said} */
export const WRITE_AGAIN = ['A letter was not written, because the page waited for an answer. Write it again.',
  { short: 'A letter was not written. Write it again.', beside: true }];
/** @param {string} letters @param {string} why @returns {Said} */
export const notWritten = (letters, why) => [`Not written: “${letters}”. ${why}`,
  { short: `Not written: “${letters}”.`, lost: true }];
export const GONE = 'The text it was for is gone.', NOT_NOW = 'This text can’t be edited now.';
/** A field fills the text, so nothing is written there. */
export const FILLED = 'The text is filled from a field. See Details.';
export const CLOSED = 'The text was no longer open.', NOT_YET = 'The page waits for an answer.';
/** Whether a text that was gone is there again, as after Undo. Asked each time, from when it went.
 * @param {() => boolean} there */
export function isBack(there) {
  let went = false;
  return () => there() ? went : !(went = true);
}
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

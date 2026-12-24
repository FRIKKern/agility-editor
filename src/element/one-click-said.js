// What the author is told of letters typed while an app decides, before the text they are for is open (one-click.js).
/** @typedef {import('../chrome/said-fit.js').Fewer} Fewer */

/** All the words, and few for little room. They stand beside lost words. @type {[string, Fewer]} */
export const KEY_WAITS = ['The page waits for an answer. Letters are kept, but that key did nothing.',
  { short: 'Letters are kept. That key did nothing.', beside: true }];
/** @type {[string, Fewer]} */
export const WORDS_WAIT = ['The page waits for an answer. Letters are kept, but that did nothing to the words above.',
  { short: 'Letters are kept. That did nothing to the words above.', beside: true }];
/** @type {[string, Fewer]} */
export const WRITE_AGAIN = ['A letter was not written, because the page waited for an answer. Write it again.',
  { short: 'A letter was not written. Write it again.', beside: true }];
/** @param {string} letters @param {string} why @returns {[string, { short: string }]} */
export const notWritten = (letters, why) => [`Not written: “${letters}”. ${why}`,
  { short: `Not written: “${letters}”.` }];

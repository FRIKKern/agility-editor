// What the page says of letters that are typed while an app decides on a step (one-click.js).
/** `short`: in few words, where there is little room. */
export const KEY_WAITS = { text: 'The page waits for an answer. Letters are kept, but that key did nothing.',
  short: 'Waiting for an answer. That key did nothing.' };
export const WRITE_AGAIN = {
  text: 'A letter was not written, because the page waited for an answer. Write it again.',
  short: 'Letter not written. Write it again.' };
/** Why letters couldn't be written, and the same in few words. @typedef {[string, string]} Why */
/** @type {Why} */ export const GONE = ['The text it was for is gone.', 'Its text is gone.'];
/** @type {Why} */ export const LOCKED = ['This text can’t be edited now.', 'It can’t be edited now.'];
/** @type {Why} */ export const NOT_OPEN = ['The text was no longer open.', 'Its text was closed.'];
/** @param {string} letters @param {Why} why */
export const notWritten = (letters, [why, short]) =>
  ({ text: `Not written: “${letters}”. ${why}`, short: `Not written: “${letters}”. ${short}` });

// Opens the pictures an author chose, dropped or pasted, one at a time in the whole window: a large photo takes
// hundreds of MB to open. Each gets an answer in the end, also from a browser that never gives one.
import { readImageFile } from './image-file.js';
import { TOO_SLOW } from './picture-said.js';

/** @typedef {import('./image-file.js').Chosen} Chosen */

/** The longest one file may take to be read and made smaller, in ms. A large photo takes a few seconds. A browser that
 * never answers must not leave the author waiting, or asked about unsaved work, for ever. */
const MOST_TIME = 60000;
/** The photos before the next one. @type {WeakMap<Window, Promise<unknown>>} */
const lines = new WeakMap();

/** Reads the file and makes it smaller, or says that it took too long.
 * @param {Window & typeof globalThis} win @param {File} chosen
 * @param {(src: string) => boolean} fits @param {AbortSignal} [given] @returns {Promise<Chosen>} */
async function read(win, chosen, fits, given) {
  let timer = 0;
  const over = new Promise((done) => { given?.addEventListener('abort', () => done({}), { once: true }); });
  const late = new Promise((done) => { timer = win.setTimeout(() => done({ issue: TOO_SLOW }), MOST_TIME); });
  try {
    return await Promise.race([readImageFile(win, chosen, fits, given), late, over]);
  } finally {
    win.clearTimeout(timer);
  }
}

/** Waits for its turn, unless it is no longer wanted by then. One given up lets the next one in at once.
 * @param {Window & typeof globalThis} win @param {File} chosen @param {(src: string) => boolean} fits whether the page
 * has room for it @param {() => boolean} wanted @param {AbortSignal} [given] gives it up @returns {Promise<Chosen>} */
export function readInTurn(win, chosen, fits, wanted, given) {
  const mine = (lines.get(win) ?? Promise.resolve()).then(() => wanted() ? read(win, chosen, fits, given) : {});
  lines.set(win, mine.then(() => {}, () => {})); // not the photo itself, which would be kept until the next one
  return mine;
}

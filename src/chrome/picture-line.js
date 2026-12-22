// The line the photos of one page wait in, whether they were chosen in the panel or dropped on the page: a large one
// takes hundreds of MB to open, so they are opened one at a time.
import { withShort } from './said-fit.js';
import { MAIL_HIDES, mailHides, PAGE_TIGHT, readImageFile, sizeWords } from './image-file.js';

/** @typedef {import('./image-file.js').Chosen} Chosen */

export const TOO_SLOW = withShort(
  'The image was not added: it took too long to open. Try again, or choose another file.',
  'Not added: it took too long to open.');
/** The longest one file may take to be read and made smaller, in ms. A large photo takes a few seconds. A browser that
 * never answers must not leave the author waiting, or asked about unsaved work, for ever. */
const MOST_TIME = 60000;
/** @type {WeakMap<Window, Promise<unknown>>} */ const lines = new WeakMap();

/** Reads the file and makes it smaller, or says that it took too long. @param {Window & typeof globalThis} win
 * @param {File} file @param {(src: string) => boolean} fits @param {AbortSignal} given @returns {Promise<Chosen>} */
async function read(win, file, fits, given) {
  let timer = 0;
  const over = new Promise((done) => { given.addEventListener('abort', () => done({}), { once: true }); });
  const late = new Promise((done) => { timer = win.setTimeout(() => done({ issue: TOO_SLOW }), MOST_TIME); });
  try {
    return await Promise.race([readImageFile(win, file, fits, given), late, over]);
  } finally {
    win.clearTimeout(timer);
  }
}

/** Waits for its turn, unless it is no longer `wanted` by then. One given up lets the next one in at once.
 * @param {Window & typeof globalThis} win @param {File} file
 * @param {(src: string) => boolean} fits whether the page can be saved with it
 * @param {AbortSignal} given aborts when it is given up @param {() => boolean} wanted @returns {Promise<Chosen>} */
export function readInTurn(win, file, fits, given, wanted) {
  const mine = (lines.get(win) ?? Promise.resolve()).then(() => wanted() ? read(win, file, fits, given) : {});
  lines.set(win, mine.then(() => {}, () => {})); // not the photo itself, which would be kept until the next one
  return mine;
}

/** What there is to know about a picture that is in: how small it became, and who can't see it. @param {Chosen} made */
export function landedWords({ src = '', from = 0, to = 0, worse }) {
  const hides = mailHides(src), smaller = Boolean(to && to < from);
  const words = [smaller ? `Added to the page as a smaller copy: ${sizeWords(from)} is now ${sizeWords(to)}.` : '',
    worse ? PAGE_TIGHT : '', hides ? MAIL_HIDES : ''].filter(Boolean).join(' ');
  // What the author may want to do something about goes first.
  return words && withShort(words, worse ? 'Added with less detail: the page is full.'
    : hides ? 'Added. Some mail programs won’t show it.' : `Added as a smaller copy: ${sizeWords(to)}.`);
}

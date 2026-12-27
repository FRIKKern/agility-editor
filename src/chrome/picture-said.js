// What is said of a chosen picture on its way into the page (picture-jobs.js): in the panel, and in the bar while the
// panel's form is closed. Each has a form that fits the line the bar keeps free.
import { MAIL_HIDES, mailHides, PAGE_TIGHT, sizeWords } from './image-file.js';
import { withShort } from './said-fit.js';

export const REFUSED = withShort('The image was not added: the editor is busy or read-only. Try again.',
  'The image was not added. Try again.');
/** Contract 0.2 can't take the step back, now or later (../element/core-ops.js). A new block takes any picture. */
export const NEVER = withShort('The image was not added: this block can’t be changed that way here. '
  + 'Add a new Image block, and choose the file there.', 'Not added here. Add a new Image block for it.');
/** The page's own rules or an app said no. */
export const SAID_NO = withShort('The image was not added: the editor refused it. Choose it again.',
  'Not added: the editor refused it.');
export const CHANGED = withShort(
  'The image was not added: the picture here changed while it was made ready. Choose it again.',
  'Not added: the picture here changed.');
export const STOPPED = withShort('The chosen image was not added, since you began to write an address.',
  'Not added: you began an address.');
export const TOO_SLOW = withShort(
  'The image was not added: it took too long to open. Try again, or choose another file.',
  'Not added: it took too long to open.');
export const FAILED = withShort('The image was not added: something went wrong on the way. Choose it again.',
  'The image was not added. Choose it again.');
export const undoneWords = (/** @type {string} */ name) =>
  withShort(`“${name}” was not added, since you pressed Undo.`, 'Not added: you pressed Undo.');
export const SAME = 'This picture is already here.';
export const READY = withShort('The image is ready. It goes in when you have finished the text you are writing.',
  'Ready. It goes in after the open text.');
export const comingWords = (/** @type {string} */ name) =>
  withShort(`Getting “${name}” ready for the page…`, 'Getting the picture ready…');

/** What there is to know about a picture that is in: how small it became, and who can't see it.
 * @param {import('./image-file.js').Chosen} made */
export function landedWords({ src = '', from = 0, to = 0, worse }) {
  const hides = mailHides(src), smaller = Boolean(to && to < from);
  const words = [smaller ? `Added to the page as a smaller copy: ${sizeWords(from)} is now ${sizeWords(to)}.` : '',
    worse ? PAGE_TIGHT : '', hides ? MAIL_HIDES : ''].filter(Boolean).join(' ');
  // What the author may want to do something about goes first.
  return words && withShort(words, worse ? 'Added with less detail: the page is full.'
    : hides ? 'Added. Some mail programs won’t show it.' : `Added as a smaller copy: ${sizeWords(to)}.`);
}
